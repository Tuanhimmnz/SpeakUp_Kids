import 'reflect-metadata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { sniffMediaMime } from '../src/content-media.js';
import { ApiError } from '../src/errors.js';
import { ApiController } from '../src/http.js';
import { configureHttpSurface } from '../src/http-surface.js';
import { Platform } from '../src/platform.js';
import { issueAccessToken } from '../src/security.js';
import {
  proxyPronunciationQuick,
  proxyPronunciationScore,
  resolveUploadedSpeechAudioMeta,
  sniffAudioContainerAndExtension,
  storeVoiceSampleAudio,
  tryCallCalibratedPronunciationQuick,
  type VoiceSampleDbDelegate,
  type VoiceSampleRowLike,
} from '../src/voice-samples.js';

function buildCustomPcm16Wav(params: {
  sampleRate: number;
  channels: number;
  durationSeconds: number;
  freqHz?: number;
}): Buffer {
  const { sampleRate, channels, durationSeconds, freqHz = 320 } = params;
  const frameCount = Math.max(1, Math.round(sampleRate * durationSeconds));
  const blockAlign = channels * 2;
  const byteRate = sampleRate * blockAlign;
  const dataBytes = frameCount * blockAlign;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(byteRate, 28);
  buf.writeUInt16LE(blockAlign, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataBytes, 40);
  for (let frame = 0; frame < frameCount; frame += 1) {
    // Envelope leading/trailing silence >= 25ms for studio QC checks
    const t = frame / sampleRate;
    const isEdgeSilence = durationSeconds >= 0.4 && (t < 0.03 || t > durationSeconds - 0.03);
    const sample = isEdgeSilence
      ? 0
      : Math.round(Math.sin((2 * Math.PI * freqHz * frame) / sampleRate) * 9000);
    for (let ch = 0; ch < channels; ch += 1) {
      buf.writeInt16LE(sample, 44 + frame * blockAlign + ch * 2);
    }
  }
  return buf;
}

function buildIsoMp4Stub(fourcc: 'ftyp' | 'styp' | 'moof' = 'ftyp'): Buffer {
  const buf = Buffer.alloc(32);
  buf.writeUInt32BE(32, 0);
  buf.write(fourcc, 4, 'ascii');
  buf.write('mp42', 8, 'ascii');
  return buf;
}

function buildAdtsAacStub(mpeg2 = false): Buffer {
  // 7-byte ADTS header: syncword 0xFFF, ID (0=MPEG-4, 1=MPEG-2), layer=00, protection_absent=1
  // profile=01 (AAC-LC), sampling_frequency_index=4 (44.1kHz), channel_configuration=1
  const b1 = mpeg2 ? 0xf9 : 0xf1;
  return Buffer.from([0xff, b1, 0x50, 0x40, 0x01, 0x7f, 0xfc, 0x21, 0x10, 0x04, 0x60, 0x8c]);
}

function buildCafStub(): Buffer {
  const buf = Buffer.alloc(16);
  buf.write('caff', 0, 'ascii');
  buf.writeUInt16BE(1, 4);
  buf.writeUInt16BE(0, 6);
  buf.write('desc', 8, 'ascii');
  return buf;
}

function postRawWithoutContentType(
  port: number,
  path: string,
  payload: Buffer,
  headers: Record<string, string>,
): Promise<{ status: number; text: string }> {
  return new Promise((resolveRes, rejectErr) => {
    const req = httpRequest(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method: path.startsWith('/v1/attempts/') ? 'PUT' : 'POST',
        headers: {
          ...headers,
          'Content-Length': String(payload.byteLength),
        },
      },
      res => {
        const chunks: Buffer[] = [];
        res.on('data', ch => chunks.push(ch as Buffer));
        res.on('end', () => {
          resolveRes({
            status: res.statusCode ?? 0,
            text: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('error', rejectErr);
    req.end(payload);
  });
}

test('V32-M02-T1: magic-byte sniffing & iOS Safari/WebKit MIME normalization handle WAV, fMP4, ADTS AAC, CAF, and empty Content-Type', () => {
  const wav48kStereo = buildCustomPcm16Wav({
    sampleRate: 48000,
    channels: 2,
    durationSeconds: 0.4,
  });
  const fmp4Ftyp = buildIsoMp4Stub('ftyp');
  const fmp4Moof = buildIsoMp4Stub('moof');
  const adtsMpeg4 = buildAdtsAacStub(false);
  const adtsMpeg2 = buildAdtsAacStub(true);
  const cafBytes = buildCafStub();

  assert.deepEqual(resolveUploadedSpeechAudioMeta(wav48kStereo, 'audio/wave'), {
    mimeType: 'audio/wav',
    extension: '.wav',
    magicMatched: true,
  });
  assert.deepEqual(resolveUploadedSpeechAudioMeta(wav48kStereo, 'audio/vnd.wave'), {
    mimeType: 'audio/wav',
    extension: '.wav',
    magicMatched: true,
  });
  assert.deepEqual(resolveUploadedSpeechAudioMeta(wav48kStereo, ''), {
    mimeType: 'audio/wav',
    extension: '.wav',
    magicMatched: true,
  });

  assert.deepEqual(
    resolveUploadedSpeechAudioMeta(fmp4Ftyp, 'audio/mp4; codecs="mp4a.40.2"'),
    {
      mimeType: 'audio/mp4',
      extension: '.m4a',
      magicMatched: true,
    },
  );
  assert.deepEqual(resolveUploadedSpeechAudioMeta(fmp4Moof, 'video/mp4'), {
    mimeType: 'audio/mp4',
    extension: '.m4a',
    magicMatched: true,
  });
  assert.deepEqual(resolveUploadedSpeechAudioMeta(fmp4Moof, 'application/octet-stream'), {
    mimeType: 'audio/mp4',
    extension: '.m4a',
    magicMatched: true,
  });
  assert.deepEqual(resolveUploadedSpeechAudioMeta(fmp4Ftyp, ''), {
    mimeType: 'audio/mp4',
    extension: '.m4a',
    magicMatched: true,
  });

  assert.deepEqual(resolveUploadedSpeechAudioMeta(adtsMpeg4, 'audio/aac'), {
    mimeType: 'audio/aac',
    extension: '.aac',
    magicMatched: true,
  });
  assert.deepEqual(resolveUploadedSpeechAudioMeta(adtsMpeg2, 'audio/x-aac'), {
    mimeType: 'audio/aac',
    extension: '.aac',
    magicMatched: true,
  });
  assert.deepEqual(resolveUploadedSpeechAudioMeta(adtsMpeg4, ''), {
    mimeType: 'audio/aac',
    extension: '.aac',
    magicMatched: true,
  });

  assert.deepEqual(resolveUploadedSpeechAudioMeta(cafBytes, 'audio/x-caf'), {
    mimeType: 'audio/x-caf',
    extension: '.caf',
    magicMatched: true,
  });
  assert.deepEqual(resolveUploadedSpeechAudioMeta(cafBytes, 'audio/caf'), {
    mimeType: 'audio/x-caf',
    extension: '.caf',
    magicMatched: true,
  });

  assert.equal(sniffMediaMime(fmp4Moof), 'audio/mp4');
  assert.equal(sniffMediaMime(adtsMpeg4), 'audio/aac');
  assert.equal(sniffMediaMime(cafBytes), 'audio/x-caf');

  for (const rejectedMime of ['text/plain', 'application/json', 'image/png', 'text/html']) {
    assert.throws(
      () => resolveUploadedSpeechAudioMeta(fmp4Ftyp, rejectedMime),
      (err: unknown) =>
        err instanceof ApiError && err.code === 'UNSUPPORTED_MEDIA' && err.status === 415,
    );
  }

  assert.equal(
    sniffAudioContainerAndExtension(Buffer.from('opaque-stream'), 'audio/3gpp').extension,
    '.3gp',
  );
  assert.equal(
    sniffAudioContainerAndExtension(Buffer.from('opaque-stream'), 'audio/mp3').extension,
    '.mp3',
  );
});

test('V32-M02-T2: HTTP surface accepts iOS MP4/AAC/CAF/WAV48k/empty Content-Type across Voice Lab & attempt upload and degrades stale Bearer for public Guest', async () => {
  const observedUpstreamFiles: Array<{ url: string; fileName: string; contentType: string }> = [];

  const mockSpeech = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', ch => chunks.push(ch as Buffer));
    req.on('end', () => {
      const rawText = Buffer.concat(chunks).toString('latin1');
      const fnMatch = /filename="([^"]+)"/.exec(rawText);
      const ctMatch = /filename="[^"]+"\r\nContent-Type:\s*([^\r\n]+)/i.exec(rawText);
      observedUpstreamFiles.push({
        url: req.url ?? '',
        fileName: fnMatch?.[1] ?? '',
        contentType: (ctMatch?.[1] ?? '').trim(),
      });

      if (req.url?.startsWith('/pronunciation/quick') || req.url?.startsWith('/pronunciation/score')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            schemaVersion: 2,
            targetText: 'nón lá',
            matchedTarget: 'nón lá',
            learnerProfile: 'NORTH_STANDARD',
            overallVerdict: 'CORRECT',
            coachingHint: 'Bé đọc rõ từng tiếng rồi!',
            syllables: [
              {
                text: 'nón',
                initial: { expected: 'n', heard: 'n', gop: -0.08, margin: 1.4, ok: true },
                rime: { expected: 'on', heard: 'on', gop: -0.07, margin: 1.5, ok: true },
                tone: { expected: 'sắc', heard: 'sắc', gop: -0.06, margin: 1.5, ok: true },
                verdict: 'CORRECT',
                hint: 'Âm đầu n rõ nét!',
                startMs: 20,
                endMs: 320,
              },
              {
                text: 'lá',
                initial: { expected: 'l', heard: 'l', gop: -0.09, margin: 1.3, ok: true },
                rime: { expected: 'a', heard: 'a', gop: -0.08, margin: 1.4, ok: true },
                tone: { expected: 'sắc', heard: 'sắc', gop: -0.07, margin: 1.4, ok: true },
                verdict: 'CORRECT',
                hint: 'Âm đầu l rõ nét!',
                startMs: 330,
                endMs: 620,
              },
            ],
            latencyMs: 22.5,
            modelId: 'wav2vec2-vi-north-pron-v2',
            calibrated: true,
          }),
        );
        return;
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          schemaVersion: 1,
          transcript: 'nón lá',
          recognitionConfidence: null,
          confidenceKind: null,
          calibrated: false,
          candidates: [
            { text: 'nón lá', meanLogProb: -0.15, minTokenProb: 0.88, tokenCount: 2 },
            { text: 'lón lá', meanLogProb: -1.85, minTokenProb: 0.14, tokenCount: 2 },
          ],
          quality: {
            durationSeconds: 0.7,
            rms: 0.08,
            clippingRatio: 0,
            speechDetected: true,
            code: 'OK',
          },
          provenance: {
            provider: 'local-faster-whisper',
            model: 'phowhisper-tiny',
            revision: '0123456789abcdef0123456789abcdef01234567',
            engine: 'faster-whisper-ct2',
            preprocessingVersion: 'vi-vad-v2',
            language: 'vi',
            promptUsed: false,
          },
          asrOutcome: 'TRANSCRIBED',
          latencyMs: 35.0,
          rawSignals: {},
        }),
      );
    });
  });

  await new Promise<void>(resolveListen => mockSpeech.listen(0, '127.0.0.1', () => resolveListen()));
  const speechPort = (mockSpeech.address() as AddressInfo).port;
  const speechBase = `http://127.0.0.1:${speechPort}`;
  const prevSpeechUrl = process.env.SPEECH_URL;
  process.env.SPEECH_URL = speechBase;

  const jwtSecret = 'v32-ios-mime-unit-test-secret-key-32chars!';
  const guardianId = '11111111-1111-4111-8111-111111111111';
  const attemptId = '22222222-2222-4222-8222-222222222222';
  const validBearer = issueAccessToken(guardianId, jwtSecret, { role: 'PARENT', tokenVersion: 0 });
  const recordedUploads: Array<{ byteLength: number; resolvedMime: string }> = [];

  const fakePlatform = {
    jwtSecret,
    isGameVoiceTurnBusy: () => false,
    verifyAuthenticatedActor: async (uid: string, tv?: number) => {
      if (uid !== guardianId || (tv ?? 0) !== 0) {
        throw new ApiError('UNAUTHENTICATED', 401);
      }
      return uid;
    },
    upload: async (_attId: string, _uid: string, bytes: Buffer, rawMime: string) => {
      const meta = resolveUploadedSpeechAudioMeta(bytes, rawMime);
      recordedUploads.push({ byteLength: bytes.byteLength, resolvedMime: meta.mimeType });
      return {
        attemptId,
        sessionId: '33333333-3333-4333-8333-333333333333',
        jobStatus: 'QUEUED',
        errorCode: null,
        feedbackCode: null,
        evaluation: null,
        speech: null,
        createdAt: new Date().toISOString(),
        completedAt: null,
      };
    },
  };

  @Module({
    controllers: [ApiController],
    providers: [{ provide: Platform, useValue: fakePlatform }],
  })
  class V32TestModule {}

  const app = await NestFactory.create(V32TestModule, { logger: false });
  configureHttpSurface(app);
  await app.listen(0, '127.0.0.1');
  const apiPort = (app.getHttpServer().address() as AddressInfo).port;
  const apiRoot = `http://127.0.0.1:${apiPort}`;

  const prevAppEnv = process.env.APP_ENV;
  const prevAllowPublic = process.env.ALLOW_PUBLIC_VOICE_LAB;

  try {
    // 1. iOS Safari fMP4 (`audio/mp4;codecs=mp4a.40.2`), `video/mp4`, and ADTS `audio/aac` on /voice-lab/transcribe
    for (const sample of [
      {
        headerMime: 'audio/mp4;codecs=mp4a.40.2',
        bytes: buildIsoMp4Stub('ftyp'),
        expectedExt: '.m4a',
        expectedMime: 'audio/mp4',
      },
      {
        headerMime: 'video/mp4',
        bytes: buildIsoMp4Stub('moof'),
        expectedExt: '.m4a',
        expectedMime: 'audio/mp4',
      },
      {
        headerMime: 'audio/aac',
        bytes: buildAdtsAacStub(false),
        expectedExt: '.aac',
        expectedMime: 'audio/aac',
      },
      {
        headerMime: 'audio/x-caf',
        bytes: buildCafStub(),
        expectedExt: '.caf',
        expectedMime: 'audio/x-caf',
      },
    ]) {
      observedUpstreamFiles.length = 0;
      const res = await fetch(`${apiRoot}/voice-lab/transcribe`, {
        method: 'POST',
        headers: {
          'Content-Type': sample.headerMime,
          'X-Adult-Voice-Consent': 'confirmed',
          'X-Target-Text': encodeURIComponent('nón lá'),
          'X-Candidates': JSON.stringify(['nón lá', 'lón lá']),
        },
        body: new Uint8Array(sample.bytes),
      });
      assert.equal(res.status, 200, `Expected 200 for ${sample.headerMime}, got ${res.status}`);
      assert.ok(observedUpstreamFiles.length >= 1);
      assert.equal(
        observedUpstreamFiles[0]!.fileName,
        `pronunciation-quick${sample.expectedExt}`,
      );
      assert.equal(observedUpstreamFiles[0]!.contentType, sample.expectedMime);
    }

    // 2. Empty Content-Type ("") with 48 kHz stereo WAV on /voice-lab/transcribe
    observedUpstreamFiles.length = 0;
    const wav48k = buildCustomPcm16Wav({ sampleRate: 48000, channels: 2, durationSeconds: 0.5 });
    const noCtVoiceLab = await postRawWithoutContentType(
      apiPort,
      '/voice-lab/transcribe',
      wav48k,
      {
        'X-Adult-Voice-Consent': 'confirmed',
        'X-Target-Text': encodeURIComponent('nón lá'),
        'X-Candidates': JSON.stringify(['nón lá', 'lón lá']),
      },
    );
    assert.equal(noCtVoiceLab.status, 200);
    assert.equal(observedUpstreamFiles[0]!.fileName, 'pronunciation-quick.wav');
    assert.equal(observedUpstreamFiles[0]!.contentType, 'audio/wav');

    // 3. Public Voice Lab under APP_ENV=production + ALLOW_PUBLIC_VOICE_LAB=true degrades stale Bearer gracefully to Guest (200)
    process.env.APP_ENV = 'production';
    process.env.ALLOW_PUBLIC_VOICE_LAB = 'true';
    const staleTokenGuestRes = await fetch(`${apiRoot}/voice-lab/transcribe`, {
      method: 'POST',
      headers: {
        'Content-Type': 'audio/aac',
        'X-Adult-Voice-Consent': 'confirmed',
        'X-Target-Text': encodeURIComponent('nón lá'),
        'X-Candidates': JSON.stringify(['nón lá', 'lón lá']),
        Authorization: 'Bearer expired.or.revoked.token',
      },
      body: new Uint8Array(buildAdtsAacStub(false)),
    });
    assert.equal(staleTokenGuestRes.status, 200);

    // 4. PUT /v1/attempts/:id/audio accepts video/mp4, audio/aac, audio/wave, application/octet-stream, and omitted Content-Type
    for (const uploadCase of [
      { mime: 'video/mp4', bytes: buildIsoMp4Stub('moof'), expected: 'audio/mp4' },
      { mime: 'audio/aac', bytes: buildAdtsAacStub(false), expected: 'audio/aac' },
      { mime: 'audio/wave', bytes: wav48k, expected: 'audio/wav' },
      {
        mime: 'application/octet-stream',
        bytes: buildIsoMp4Stub('ftyp'),
        expected: 'audio/mp4',
      },
    ]) {
      const upRes = await fetch(`${apiRoot}/v1/attempts/${attemptId}/audio`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${validBearer}`,
          'Content-Type': uploadCase.mime,
        },
        body: new Uint8Array(uploadCase.bytes),
      });
      assert.equal(upRes.status, 200, `Expected 200 for attempt upload ${uploadCase.mime}`);
      assert.equal(recordedUploads.at(-1)?.resolvedMime, uploadCase.expected);
    }

    const noCtAttempt = await postRawWithoutContentType(
      apiPort,
      `/v1/attempts/${attemptId}/audio`,
      buildIsoMp4Stub('ftyp'),
      { Authorization: `Bearer ${validBearer}` },
    );
    assert.equal(noCtAttempt.status, 200);
    assert.equal(recordedUploads.at(-1)?.resolvedMime, 'audio/mp4');

    const badTextAttempt = await fetch(`${apiRoot}/v1/attempts/${attemptId}/audio`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${validBearer}`,
        'Content-Type': 'text/plain',
      },
      body: 'not-binary-audio',
    });
    assert.equal(badTextAttempt.status, 415);

    // 5. proxyPronunciationScore forwards exact .aac / .m4a filename extension
    observedUpstreamFiles.length = 0;
    await proxyPronunciationScore({
      speechBase,
      audioBytes: buildAdtsAacStub(false),
      mimeType: 'audio/aac',
      targetText: 'nón lá',
      learnerProfile: 'NORTH_STANDARD',
      ageBand: '4-6',
      correlationId: randomUUID(),
      timeoutMs: 3000,
    });
    assert.equal(observedUpstreamFiles[0]!.fileName, 'pronunciation-score.aac');
    assert.equal(observedUpstreamFiles[0]!.contentType, 'audio/aac');

    // 6. +0.15s AAC encoder priming duration tolerance on quick pronunciation (3.08s passes, 3.20s rejects 422)
    const wav308s = buildCustomPcm16Wav({
      sampleRate: 48000,
      channels: 1,
      durationSeconds: 3.08,
    });
    const quickOk = await proxyPronunciationQuick({
      speechBase,
      audioBytes: wav308s,
      mimeType: 'audio/wave',
      candidates: ['nón lá', 'lón lá'],
      targetText: 'nón lá',
      learnerProfile: 'NORTH_STANDARD',
      ageBand: '4-6',
      correlationId: randomUUID(),
      timeoutMs: 3000,
      maxDurationSeconds: 3.0,
    });
    assert.equal(quickOk.overallVerdict, 'CORRECT');

    const calOk = await tryCallCalibratedPronunciationQuick({
      speechBase,
      audioBytes: wav308s,
      mimeType: 'audio/wave',
      candidates: ['nón lá', 'lón lá'],
      targetText: 'nón lá',
      learnerProfile: 'NORTH_STANDARD',
      correlationId: randomUUID(),
      timeoutMs: 3000,
      maxDurationSeconds: 3.0,
    });
    assert.equal(calOk.kind, 'CALIBRATED');

    const wav320s = buildCustomPcm16Wav({
      sampleRate: 48000,
      channels: 1,
      durationSeconds: 3.2,
    });
    await assert.rejects(
      () =>
        proxyPronunciationQuick({
          speechBase,
          audioBytes: wav320s,
          mimeType: 'audio/wave',
          candidates: ['nón lá'],
          targetText: 'nón lá',
          learnerProfile: 'NORTH_STANDARD',
          ageBand: '4-6',
          correlationId: randomUUID(),
          timeoutMs: 3000,
          maxDurationSeconds: 3.0,
        }),
      (err: unknown) =>
        err instanceof ApiError && err.code === 'AUDIO_TOO_LONG' && err.status === 422,
    );
  } finally {
    if (prevAppEnv === undefined) delete process.env.APP_ENV;
    else process.env.APP_ENV = prevAppEnv;
    if (prevAllowPublic === undefined) delete process.env.ALLOW_PUBLIC_VOICE_LAB;
    else process.env.ALLOW_PUBLIC_VOICE_LAB = prevAllowPublic;
    if (prevSpeechUrl === undefined) delete process.env.SPEECH_URL;
    else process.env.SPEECH_URL = prevSpeechUrl;
    await app.close();
    await new Promise<void>(resolveClose => mockSpeech.close(() => resolveClose()));
  }
});

test('V32-M02-T3: /quan-tri/thu-mau accepts audio/wave, audio/vnd.wave, and empty Content-Type for valid 16 kHz PCM16 WAV while enforcing strict archival QC', async () => {
  const scratchDir = await mkdtemp(join(tmpdir(), 'speakup-v32-studio-'));
  try {
    const rows = new Map<string, VoiceSampleRowLike>();
    const makeRow = (id: string): VoiceSampleRowLike => ({
      id,
      speakerId: 'nguoidoc_bac_01',
      word: 'nón lá',
      pairGroup: 'l/n',
      kind: 'dung',
      objectKey: null,
      byteSize: null,
      durationSeconds: null,
      consentAt: new Date(),
      recordedById: '11111111-1111-4111-8111-111111111111',
      createdAt: new Date(),
    });

    const delegate: VoiceSampleDbDelegate = {
      findUnique: async ({ where }) => rows.get(where.id) ?? null,
      updateMany: async ({ where, data }) => {
        const cur = rows.get(String(where.id));
        if (!cur || cur.objectKey !== null) return { count: 0 };
        rows.set(cur.id, { ...cur, ...data });
        return { count: 1 };
      },
    };

    const valid16k = buildCustomPcm16Wav({
      sampleRate: 16000,
      channels: 1,
      durationSeconds: 0.6,
    });

    for (const acceptedMime of ['audio/wave', 'audio/vnd.wave', '']) {
      const sampleId = randomUUID();
      rows.set(sampleId, makeRow(sampleId));
      const saved = await storeVoiceSampleAudio({
        delegate,
        sampleId,
        bytes: valid16k,
        mimeType: acceptedMime,
        storageDir: scratchDir,
      });
      assert.equal(saved.hasAudio, true);
    }

    const rejectedId = randomUUID();
    rows.set(rejectedId, makeRow(rejectedId));
    await assert.rejects(
      () =>
        storeVoiceSampleAudio({
          delegate,
          sampleId: rejectedId,
          bytes: buildIsoMp4Stub('ftyp'),
          mimeType: '',
          storageDir: scratchDir,
        }),
      (err: unknown) =>
        err instanceof ApiError && err.code === 'UNSUPPORTED_MEDIA' && err.status === 415,
    );
  } finally {
    await rm(scratchDir, { recursive: true, force: true });
  }
});

test('V32-M02-T4: VPS Caddyfile CSP allows data: media-src alongside microphone=(self) and .env.production.example enables public Voice Lab', () => {
  for (const relPath of ['infra/vps/Caddyfile', 'infra/vps/Caddyfile.shared-snippet']) {
    const content = readFileSync(resolve(process.cwd(), relPath), 'utf8');
    assert.match(content, /Permissions-Policy\s+"[^"]*microphone=\(self\)/);
    assert.match(content, /media-src 'self' data: blob:/);
  }
  const prodEnvExample = readFileSync(
    resolve(process.cwd(), 'infra/vps/.env.production.example'),
    'utf8',
  );
  assert.match(prodEnvExample, /^ALLOW_PUBLIC_VOICE_LAB=true$/m);
});
