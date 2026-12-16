import 'reflect-metadata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import jwt from 'jsonwebtoken';
import {
  PronunciationScoreResponse,
  VoiceSampleCreateInput,
  VoiceSampleExportManifestResponse,
  VoiceSampleListResponse,
  VoiceSampleResponse,
} from '@speakup/contracts';
import { ApiController } from '../src/http.js';
import { configureHttpSurface } from '../src/http-surface.js';
import { OtpAuthService, computeOtpHmac } from '../src/otp-auth-service.js';
import { hashEmail } from '../src/mail-service.js';
import { Platform } from '../src/platform.js';
import {
  computeTotpCode,
  encryptTotpSecret,
  generateTotpSecret,
  hashPassword,
  issueAccessToken,
} from '../src/security.js';
import {
  mapPairGroupToEvalGroup,
  type VoiceSampleRowLike,
} from '../src/voice-samples.js';

const TEST_JWT_SECRET = 'test-secret-for-m6-voice-samples-and-pron-proxy-32c';

function buildCustomWavBuffer(params: {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  durationSeconds: number;
  amplitude: number;
}): Buffer {
  const bytesPerSample = params.bitsPerSample / 8;
  const frameCount = Math.floor(params.sampleRate * params.durationSeconds);
  const dataSize = frameCount * params.channels * bytesPerSample;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(params.channels, 22);
  buf.writeUInt32LE(params.sampleRate, 24);
  buf.writeUInt32LE(params.sampleRate * params.channels * bytesPerSample, 28);
  buf.writeUInt16LE(params.channels * bytesPerSample, 32);
  buf.writeUInt16LE(params.bitsPerSample, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataSize, 40);

  if (params.bitsPerSample === 16) {
    let offset = 44;
    for (let i = 0; i < frameCount; i += 1) {
      const val = Math.round(
        Math.sin((2 * Math.PI * 360 * i) / params.sampleRate) * params.amplitude * 32767,
      );
      for (let ch = 0; ch < params.channels; ch += 1) {
        buf.writeInt16LE(val, offset);
        offset += 2;
      }
    }
  }
  return buf;
}

test('M6-1: VoiceSampleCreateInput rejects PII speakerIds (emails, email handles, phones), requires consentConfirmed=true, and normalizes NFC Vietnamese words', () => {
  const clean = VoiceSampleCreateInput.parse({
    speakerId: 'spk_north_01',
    word: '  nón lá  '.normalize('NFD'),
    pairGroup: 'l/n',
    kind: 'ngong:l',
    consentConfirmed: true,
  });
  assert.equal(clean.speakerId, 'spk_north_01');
  assert.equal(clean.word, 'nón lá'.normalize('NFC'));
  assert.equal(clean.kind, 'ngong:l');

  // Reject real emails, email handles, Vietnamese phone numbers, uppercase, and short/long IDs
  for (const badSpeaker of [
    'parent@example.com',
    'nguyenvana_gmail_com',
    '0912345678',
    '84912345678',
    'spk_0912345678',
    'ab',
    'UPPERCASE_SPK',
    'a'.repeat(33),
  ]) {
    assert.equal(
      VoiceSampleCreateInput.safeParse({
        speakerId: badSpeaker,
        word: 'nón',
        pairGroup: 'l/n',
        kind: 'dung',
        consentConfirmed: true,
      }).success,
      false,
      `Expected speakerId "${badSpeaker}" to be rejected`,
    );
  }

  // Reject missing or false consentConfirmed
  assert.equal(
    VoiceSampleCreateInput.safeParse({
      speakerId: 'spk_north_02',
      word: 'nón',
      pairGroup: 'l/n',
      kind: 'dung',
      consentConfirmed: false,
    }).success,
    false,
  );
  assert.equal(
    VoiceSampleCreateInput.safeParse({
      speakerId: 'spk_north_02',
      word: 'nón',
      pairGroup: 'l/n',
      kind: 'dung',
    }).success,
    false,
  );
});

test('M6-2: Admin Voice Sample Studio HTTP surface enforces RBAC, RIFF 16kHz mono WAV validation, and speaker-disjoint 60/20/20 manifest export', async () => {
  const tempSamplesDir = resolve('.local', `tmp-m6-voice-samples-${randomUUID()}`);
  mkdirSync(tempSamplesDir, { recursive: true });

  const adminId = randomUUID();
  const editorId = randomUUID();
  const parentId = randomUUID();

  const users = new Map<string, Record<string, unknown>>([
    [adminId, { id: adminId, role: 'ADMIN', status: 'ACTIVE', tokenVersion: 0 }],
    [editorId, { id: editorId, role: 'CONTENT_EDITOR', status: 'ACTIVE', tokenVersion: 0 }],
    [parentId, { id: parentId, role: 'PARENT', status: 'ACTIVE', tokenVersion: 0 }],
  ]);
  const samples = new Map<string, VoiceSampleRowLike>();
  const systemAudits: Array<Record<string, unknown>> = [];

  const txSamples = {
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => users.get(where.id) ?? null,
    },
    voiceSample: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const id = randomUUID();
        const row: VoiceSampleRowLike = {
          id,
          speakerId: String(data.speakerId),
          word: String(data.word),
          pairGroup: String(data.pairGroup ?? 'l/n'),
          kind: String(data.kind),
          objectKey: null,
          byteSize: null,
          durationSeconds: null,
          consentAt: (data.consentAt as Date) ?? new Date(),
          recordedById: (data.recordedById as string | null) ?? null,
          createdAt: new Date(),
        };
        samples.set(id, row);
        return row;
      },
      findUnique: async ({ where }: { where: { id: string } }) => samples.get(where.id) ?? null,
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<VoiceSampleRowLike>;
      }) => {
        const prev = samples.get(where.id)!;
        const next: VoiceSampleRowLike = { ...prev, ...data };
        samples.set(where.id, next);
        return next;
      },
      findMany: async () => [...samples.values()],
    },
    systemAuditEvent: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        systemAudits.push(data);
        return data;
      },
    },
  };
  const fakeDb = {
    ...txSamples,
    $transaction: async <T>(fn: (t: typeof txSamples) => Promise<T>) => fn(txSamples),
  };

  const platform = Object.create(Platform.prototype) as Platform;
  Object.assign(platform, {
    db: fakeDb,
    jwtSecret: TEST_JWT_SECRET,
    voiceSamplesDir: tempSamplesDir,
  });

  @Module({
    controllers: [ApiController],
    providers: [{ provide: Platform, useValue: platform }],
  })
  class VoiceSamplesHttpTestModule {}

  const app = await NestFactory.create(VoiceSamplesHttpTestModule, { logger: false });
  configureHttpSurface(app);
  await app.listen(0, '127.0.0.1');

  try {
    const port = (app.getHttpServer().address() as { port: number }).port;
    const base = `http://127.0.0.1:${port}/v1`;
    const adminToken = issueAccessToken(adminId, TEST_JWT_SECRET, { role: 'ADMIN', tokenVersion: 0 });
    const editorToken = issueAccessToken(editorId, TEST_JWT_SECRET, {
      role: 'CONTENT_EDITOR',
      tokenVersion: 0,
    });
    const parentToken = issueAccessToken(parentId, TEST_JWT_SECRET, {
      role: 'PARENT',
      tokenVersion: 0,
    });

    // 1. PARENT role is strictly blocked (403 FORBIDDEN)
    const forbiddenRes = await fetch(`${base}/admin/voice-samples`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${parentToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        speakerId: 'spk_anon_01',
        word: 'nón',
        pairGroup: 'l/n',
        kind: 'dung',
        consentConfirmed: true,
      }),
    });
    assert.equal(forbiddenRes.status, 403);

    // 2. Reject invalid WAV formats (8kHz, stereo, silent, wrong MIME)
    const metaRes = await fetch(`${base}/admin/voice-samples`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${editorToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        speakerId: 'spk_anon_01',
        word: 'nón',
        pairGroup: 'l/n',
        kind: 'ngong:l',
        consentConfirmed: true,
      }),
    });
    assert.equal(metaRes.status, 201);
    const firstSample = VoiceSampleResponse.parse(await metaRes.json());
    assert.equal(firstSample.hasAudio, false);

    // Wrong MIME -> 415
    const wrongMime = await fetch(`${base}/admin/voice-samples/${firstSample.id}/audio`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${editorToken}`,
        'Content-Type': 'audio/mpeg',
      },
      body: new Uint8Array(Buffer.from('not-a-wav')),
    });
    assert.equal(wrongMime.status, 415);

    // 8 kHz WAV -> 422
    const wav8k = buildCustomWavBuffer({
      sampleRate: 8000,
      channels: 1,
      bitsPerSample: 16,
      durationSeconds: 0.5,
      amplitude: 0.3,
    });
    const bad8kRes = await fetch(`${base}/admin/voice-samples/${firstSample.id}/audio`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${editorToken}`,
        'Content-Type': 'audio/wav',
      },
      body: new Uint8Array(wav8k),
    });
    assert.equal(bad8kRes.status, 422);

    // Stereo 2-channel 16kHz WAV -> 422
    const wavStereo = buildCustomWavBuffer({
      sampleRate: 16000,
      channels: 2,
      bitsPerSample: 16,
      durationSeconds: 0.5,
      amplitude: 0.3,
    });
    const badStereoRes = await fetch(`${base}/admin/voice-samples/${firstSample.id}/audio`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${editorToken}`,
        'Content-Type': 'audio/wav',
      },
      body: new Uint8Array(wavStereo),
    });
    assert.equal(badStereoRes.status, 422);

    // Valid 16 kHz mono PCM16 WAV -> 200 OK!
    const validWav16k = buildCustomWavBuffer({
      sampleRate: 16000,
      channels: 1,
      bitsPerSample: 16,
      durationSeconds: 0.6,
      amplitude: 0.3,
    });
    const okUpload1 = await fetch(`${base}/admin/voice-samples/${firstSample.id}/audio`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${editorToken}`,
        'Content-Type': 'audio/wav',
      },
      body: new Uint8Array(validWav16k),
    });
    assert.equal(okUpload1.status, 200);
    const uploaded1 = VoiceSampleResponse.parse(await okUpload1.json());
    assert.equal(uploaded1.hasAudio, true);
    assert.equal(uploaded1.durationSeconds, 0.6);

    // 3. Record 9 more samples across 5 speakers total (2 samples per speaker = 10 uploaded samples)
    const remainingSpecs = [
      { speakerId: 'spk_anon_01', word: 'lúa', pairGroup: 'l/n', kind: 'dung' },
      { speakerId: 'spk_anon_02', word: 'sông', pairGroup: 's/x', kind: 'ngong:x' },
      { speakerId: 'spk_anon_02', word: 'sao', pairGroup: 's/x', kind: 'dung' },
      { speakerId: 'spk_anon_03', word: 'thóc', pairGroup: 't/c', kind: 'mat_am_cuoi' },
      { speakerId: 'spk_anon_03', word: 'hộp', pairGroup: 'm/p', kind: 'dung' },
      { speakerId: 'spk_anon_04', word: 'ngã', pairGroup: 'hỏi/ngã', kind: 'sai_thanh:nga->nang' },
      { speakerId: 'spk_anon_04', word: 'cổ', pairGroup: 'hỏi/ngã', kind: 'dung' },
      { speakerId: 'spk_anon_05', word: 'trăng', pairGroup: 'tr/ch', kind: 'ngong:ch' },
      { speakerId: 'spk_anon_05', word: 'chim', pairGroup: 'tr/ch', kind: 'dung' },
    ];

    for (const spec of remainingSpecs) {
      const cRes = await fetch(`${base}/admin/voice-samples`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ...spec, consentConfirmed: true }),
      });
      assert.equal(cRes.status, 201);
      const created = VoiceSampleResponse.parse(await cRes.json());
      const uRes = await fetch(`${base}/admin/voice-samples/${created.id}/audio`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'audio/wav',
        },
        body: new Uint8Array(validWav16k),
      });
      assert.equal(uRes.status, 200);
    }

    // 4. GET /admin/voice-samples aggregates speaker & group counts
    const listRes = await fetch(`${base}/admin/voice-samples`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(listRes.status, 200);
    const listData = VoiceSampleListResponse.parse(await listRes.json());
    assert.equal(listData.totalCount, 10);
    assert.equal(listData.uploadedAudioCount, 10);
    assert.equal(listData.speakerCount, 5);
    assert.equal(listData.byPairGroup['l/n'], 2);

    // 5. GET /admin/voice-samples/export produces exact 60% train / 20% val / 20% test speaker-disjoint manifest
    const expRes = await fetch(`${base}/admin/voice-samples/export`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal(expRes.status, 200);
    const manifest = VoiceSampleExportManifestResponse.parse(await expRes.json());
    assert.equal(manifest.speakerDisjointVerified, true);
    assert.equal(manifest.totalUploadedSamples, 10);
    assert.equal(manifest.totalSpeakers, 5);
    assert.equal(manifest.countsBySplit.train, 6);
    assert.equal(manifest.countsBySplit.val, 2);
    assert.equal(manifest.countsBySplit.test, 2);

    const trainSet = new Set(manifest.speakersBySplit.train);
    const valSet = new Set(manifest.speakersBySplit.val);
    const testSet = new Set(manifest.speakersBySplit.test);
    assert.equal(trainSet.size, 3);
    assert.equal(valSet.size, 1);
    assert.equal(testSet.size, 1);
    for (const s of trainSet) {
      assert.equal(valSet.has(s), false);
      assert.equal(testSet.has(s), false);
    }
    for (const s of valSet) {
      assert.equal(testSet.has(s), false);
    }
  } finally {
    await app.close();
    rmSync(tempSamplesDir, { recursive: true, force: true });
  }
});

test('M6-3: Pronunciation Scorer Proxy (/pronunciation-score & /pronunciation-quick) forwards learnerProfile, detects minimal-pair confusion in WordRain, enforces <=3.0s quick limit (accepting 1.9s two-syllable clips), and falls back to /v1/contrast-scores', async () => {
  let mockMode: 'PRON_V2' | 'CONTRAST_FALLBACK' = 'PRON_V2';
  let lastUpstreamBodyStr = '';
  let lastUpstreamPath = '';

  const speechMock = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const ch of req) chunks.push(Buffer.from(ch));
    const bodyBuf = Buffer.concat(chunks);
    lastUpstreamBodyStr = bodyBuf.toString('utf8');
    lastUpstreamPath = req.url ?? '';

    if (req.url === '/pronunciation/score') {
      if (mockMode === 'CONTRAST_FALLBACK') {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ code: 'NOT_FOUND' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          schemaVersion: 2,
          targetText: 'thóc',
          learnerProfile: 'ETHNIC_MINORITY',
          overallVerdict: 'CONFUSED',
          coachingHint: 'Con chú ý khép gọn âm cuối -c của tiếng "thóc" nhé!',
          syllables: [
            {
              text: 'thóc',
              initial: { expected: 'th', heard: 'th', gop: -0.1, margin: 1.4, ok: true },
              rime: { expected: 'oc', heard: 'o', gop: -2.8, margin: -0.9, ok: false },
              tone: { expected: 'sắc', heard: 'sắc', gop: -0.1, margin: 1.2, ok: true },
              verdict: 'CONFUSED',
              hint: 'Con chú ý khép gọn âm cuối -c của tiếng "thóc" nhé!',
              startMs: 40,
              endMs: 380,
            },
          ],
          latencyMs: 52.4,
          modelId: 'wav2vec2-vi-north-pron-v2',
          calibrated: true,
        }),
      );
      return;
    }

    if (req.url === '/pronunciation/quick') {
      const confusedSim = lastUpstreamBodyStr.includes('lón');
      if (confusedSim) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            schemaVersion: 2,
            matchedText: null,
            matchedIndex: -1,
            targetText: 'nón',
            verdict: 'CONFUSED',
            syllables: [
              {
                text: 'nón',
                initial: { expected: 'n', heard: 'l', gop: -2.5, margin: -0.85, ok: false },
                rime: { expected: 'on', heard: 'on', gop: -0.1, margin: 1.5, ok: true },
                tone: { expected: 'sắc', heard: 'sắc', gop: -0.1, margin: 1.3, ok: true },
                verdict: 'CONFUSED',
                hint: 'Nghe giống "lón", con giữ đầu lưỡi ngân mũi cho âm N trong "nón" nhé!',
              },
            ],
            coachingHint: 'Nghe giống "lón", con giữ đầu lưỡi ngân mũi cho âm N trong "nón" nhé!',
            latencyMs: 48.1,
            modelId: 'wav2vec2-vi-north-pron-v2',
            calibrated: true,
          }),
        );
        return;
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          schemaVersion: 2,
          matchedText: 'nón',
          matchedIndex: 0,
          targetText: 'nón',
          verdict: 'CORRECT',
          syllables: [
            {
              text: 'nón',
              initial: { expected: 'n', heard: 'n', gop: -0.05, margin: 1.8, ok: true },
              rime: { expected: 'on', heard: 'on', gop: -0.08, margin: 1.6, ok: true },
              tone: { expected: 'sắc', heard: 'sắc', gop: -0.06, margin: 1.5, ok: true },
              verdict: 'CORRECT',
              hint: 'Tuyệt vời!',
            },
          ],
          coachingHint: 'Tuyệt vời!',
          latencyMs: 44.2,
          modelId: 'wav2vec2-vi-north-pron-v2',
          calibrated: true,
        }),
      );
      return;
    }

    if (req.url === '/v1/contrast-scores') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          schemaVersion: 1,
          transcript: 'nón',
          recognitionConfidence: null,
          confidenceKind: null,
          calibrated: false,
          candidates: [
            { text: 'nón', meanLogProb: -0.18, minTokenProb: 0.85, tokenCount: 2 },
            { text: 'lón', meanLogProb: -1.95, minTokenProb: 0.12, tokenCount: 2 },
          ],
          quality: {
            durationSeconds: 0.7,
            rms: 0.12,
            clippingRatio: 0,
            speechDetected: true,
            code: 'OK',
          },
          provenance: {
            provider: 'local',
            model: 'phowhisper-base-vi-5stage-v4',
            revision: 'rev1',
            engine: 'ctranslate2',
            preprocessingVersion: 'v1',
            language: 'vi',
            promptUsed: false,
          },
          latencyMs: 112.5,
          rawSignals: {},
        }),
      );
      return;
    }

    res.writeHead(404);
    res.end();
  });

  await new Promise<void>(resolveListen => speechMock.listen(0, '127.0.0.1', resolveListen));
  const speechPort = (speechMock.address() as { port: number }).port;
  const prevSpeechUrl = process.env.SPEECH_URL;
  process.env.SPEECH_URL = `http://127.0.0.1:${speechPort}`;

  const parentId = randomUUID();
  const childId = randomUUID();
  const txPron = {
    $queryRaw: async () => [],
    user: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        where.id === parentId
          ? { id: parentId, role: 'PARENT', status: 'ACTIVE', tokenVersion: 0 }
          : null,
    },
    childProfile: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        where.id === childId
          ? {
              id: childId,
              guardianId: parentId,
              nickname: 'Bé Tày',
              ageBand: '4-6',
              learnerProfile: 'ETHNIC_MINORITY',
              consentActive: true,
              dataEpoch: 1,
              deletedAt: null,
            }
          : null,
    },
    exercise: { findUnique: async () => null },
  };
  const fakeDb = {
    ...txPron,
    $transaction: async <T>(fn: (t: typeof txPron) => Promise<T>) => fn(txPron),
  };

  const platform = Object.create(Platform.prototype) as Platform;
  Object.assign(platform, {
    db: fakeDb,
    jwtSecret: TEST_JWT_SECRET,
    activeGameVoiceTurns: 0,
  });

  @Module({
    controllers: [ApiController],
    providers: [{ provide: Platform, useValue: platform }],
  })
  class PronProxyHttpTestModule {}

  const app = await NestFactory.create(PronProxyHttpTestModule, { logger: false });
  configureHttpSurface(app);
  await app.listen(0, '127.0.0.1');

  try {
    const port = (app.getHttpServer().address() as { port: number }).port;
    const base = `http://127.0.0.1:${port}/v1`;
    const token = issueAccessToken(parentId, TEST_JWT_SECRET, { role: 'PARENT', tokenVersion: 0 });
    const shortWav = buildCustomWavBuffer({
      sampleRate: 16000,
      channels: 1,
      bitsPerSample: 16,
      durationSeconds: 0.7,
      amplitude: 0.25,
    });

    // 1. POST /children/:id/pronunciation-score forwards ETHNIC_MINORITY learner_profile and returns syllable breakdown
    const scoreRes = await fetch(
      `${base}/children/${childId}/pronunciation-score?targetText=${encodeURIComponent('thóc')}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'audio/wav',
        },
        body: new Uint8Array(shortWav),
      },
    );
    assert.equal(scoreRes.status, 201);
    assert.equal(lastUpstreamPath, '/pronunciation/score');
    assert.match(lastUpstreamBodyStr, /ETHNIC_MINORITY/);
    const scored = PronunciationScoreResponse.parse(await scoreRes.json());
    assert.equal(scored.overallVerdict, 'CONFUSED');
    assert.equal(scored.matchedTarget, null);
    assert.equal(scored.syllables[0]?.rime.ok, false);

    // 2. POST /children/:id/pronunciation-quick matches spoken WordRain candidate ("nón")
    const quickMatchRes = await fetch(
      `${base}/children/${childId}/pronunciation-quick?candidates=${encodeURIComponent('nón,lửa,cá')}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'audio/wav',
        },
        body: new Uint8Array(shortWav),
      },
    );
    assert.equal(quickMatchRes.status, 201);
    const quickMatched = PronunciationScoreResponse.parse(await quickMatchRes.json());
    assert.equal(quickMatched.overallVerdict, 'CORRECT');
    assert.equal(quickMatched.matchedTarget, 'nón');

    // 3. POST /children/:id/pronunciation-quick detects minimal-pair confusion ("lón" vs "nón")
    const quickConfRes = await fetch(
      `${base}/children/${childId}/pronunciation-quick?candidates=${encodeURIComponent(JSON.stringify(['nón', 'cá']))}&targetText=${encodeURIComponent('lón')}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'audio/wav',
        },
        body: new Uint8Array(shortWav),
      },
    );
    assert.equal(quickConfRes.status, 201);
    const quickConf = PronunciationScoreResponse.parse(await quickConfRes.json());
    assert.equal(quickConf.overallVerdict, 'CONFUSED');
    assert.equal(quickConf.matchedTarget, null);
    assert.equal(quickConf.syllables[0]?.initial.expected, 'n');
    assert.equal(quickConf.syllables[0]?.initial.heard, 'l');

    // 4. Rejects >1.5s WAV clip on /pronunciation-quick with 422 INVALID_AUDIO
    const tooLongWav = buildCustomWavBuffer({
      sampleRate: 16000,
      channels: 1,
      bitsPerSample: 16,
      durationSeconds: 1.9,
      amplitude: 0.25,
    });
    const twoSylQuickRes = await fetch(
      `${base}/children/${childId}/pronunciation-quick?candidates=${encodeURIComponent('nón,cá')}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'audio/wav',
        },
        body: new Uint8Array(tooLongWav),
      },
    );
    assert.equal(twoSylQuickRes.status, 201);

    const over3sWav = buildCustomWavBuffer({
      sampleRate: 16000,
      channels: 1,
      bitsPerSample: 16,
      durationSeconds: 3.2,
      amplitude: 0.25,
    });
    const tooLongRes = await fetch(
      `${base}/children/${childId}/pronunciation-quick?candidates=${encodeURIComponent('nón,cá')}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'audio/wav',
        },
        body: new Uint8Array(over3sWav),
      },
    );
    assert.equal(tooLongRes.status, 422);

    // 5. Graceful fallback to /v1/contrast-scores when upstream returns 404 on /pronunciation/score
    mockMode = 'CONTRAST_FALLBACK';
    const fallbackRes = await fetch(
      `${base}/children/${childId}/pronunciation-score?targetText=${encodeURIComponent('nón')}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'audio/wav',
        },
        body: new Uint8Array(shortWav),
      },
    );
    assert.equal(fallbackRes.status, 201);
    assert.equal(lastUpstreamPath, '/v1/contrast-scores');
    const fallbackScored = PronunciationScoreResponse.parse(await fallbackRes.json());
    assert.equal(fallbackScored.overallVerdict, 'CORRECT');
    assert.equal(fallbackScored.matchedTarget, 'nón');
    assert.match(fallbackScored.modelId, /^contrast-fallback:/);
  } finally {
    if (prevSpeechUrl === undefined) delete process.env.SPEECH_URL;
    else process.env.SPEECH_URL = prevSpeechUrl;
    await app.close();
    await new Promise<void>(resolveClose => speechMock.close(() => resolveClose()));
  }
});

test('Wave2-P0/P1: 503 SPEECH_UNAVAILABLE (MODEL_BUSY) pre-parser guard, /voice-lab/ready pronCalibrated + production JWT guard, non-WAV AUDIO_TOO_LONG + multi-card fastPartial fallback, VoiceSample draft/overwrite/unlink/count hygiene, and OtpAuthService 423 ACCOUNT_LOCKED + concurrent TOTP replay lock', async () => {
  let receivedContrastCandidates: string[] = [];

  const speechMock = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const ch of req) chunks.push(Buffer.from(ch));
    const rawBody = Buffer.concat(chunks).toString('utf8');

    if (req.url === '/ready') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: 'ready',
          model: 'phowhisper-base-vi',
          revision: 'v2',
          warm: true,
          pronReady: true,
          pronModel: 'wav2vec2-vi-north-pron-v2',
          pronCalibrated: true,
        }),
      );
      return;
    }

    if (req.url === '/pronunciation/quick') {
      if (rawBody.includes('webm-too-long')) {
        res.writeHead(422, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ code: 'AUDIO_TOO_LONG', message: 'AUDIO_TOO_LONG' }));
        return;
      }
      // Return 404 to trigger multi-card /v1/contrast-scores fallback
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ code: 'NOT_FOUND' }));
      return;
    }

    if (req.url === '/v1/contrast-scores') {
      const m = /name="candidates"\r\n\r\n(\[[^\r\n]+\])/.exec(rawBody);
      const parsedCands = m ? (JSON.parse(m[1]!) as string[]) : [];
      receivedContrastCandidates = parsedCands;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          schemaVersion: 1,
          transcript: '', // Empty under fast_partial=1!
          recognitionConfidence: null,
          confidenceKind: null,
          calibrated: false,
          candidates: parsedCands.map(text => ({
            text,
            meanLogProb: text === 'trăng' ? -0.19 : -2.15,
            minTokenProb: text === 'trăng' ? 0.86 : 0.11,
            tokenCount: 2,
          })),
          quality: {
            durationSeconds: 0.65,
            rms: 0.14,
            clippingRatio: 0,
            speechDetected: true,
            code: 'OK',
          },
          provenance: {
            provider: 'local',
            model: 'phowhisper-base-vi',
            revision: 'v2',
            engine: 'ctranslate2',
            preprocessingVersion: 'v1',
            language: 'vi',
            promptUsed: false,
          },
          latencyMs: 68.4,
          rawSignals: {},
        }),
      );
      return;
    }

    res.writeHead(404);
    res.end();
  });

  await new Promise<void>(r => speechMock.listen(0, '127.0.0.1', r));
  const speechPort = (speechMock.address() as { port: number }).port;
  const prevSpeechUrl = process.env.SPEECH_URL;
  const prevAppEnv = process.env.APP_ENV;
  process.env.SPEECH_URL = `http://127.0.0.1:${speechPort}`;

  const tempSamplesDir = resolve('.local', `tmp-w2-samples-${randomUUID()}`);
  mkdirSync(tempSamplesDir, { recursive: true });

  const parentId = randomUUID();
  const editorId = randomUUID();
  const childId = randomUUID();
  const samples = new Map<string, VoiceSampleRowLike>();
  let failNextSampleUpdate = false;

  const txW2 = {
    $queryRaw: async () => [],
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        if (where.id === parentId) {
          return { id: parentId, role: 'PARENT', status: 'ACTIVE', tokenVersion: 0 };
        }
        if (where.id === editorId) {
          return { id: editorId, role: 'CONTENT_EDITOR', status: 'ACTIVE', tokenVersion: 0 };
        }
        return null;
      },
    },
    childProfile: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        where.id === childId
          ? {
              id: childId,
              guardianId: parentId,
              nickname: 'Bé Chích Bông',
              ageBand: '4-6',
              learnerProfile: 'NORTH_STANDARD',
              consentActive: true,
              dataEpoch: 1,
              deletedAt: null,
            }
          : null,
    },
    voiceSample: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const id = randomUUID();
        const row: VoiceSampleRowLike = {
          id,
          speakerId: String(data.speakerId),
          word: String(data.word),
          pairGroup: String(data.pairGroup ?? 'l/n'),
          kind: String(data.kind),
          objectKey: null,
          byteSize: null,
          durationSeconds: null,
          consentAt: (data.consentAt as Date) ?? new Date(),
          recordedById: (data.recordedById as string | null) ?? null,
          createdAt: new Date(),
        };
        samples.set(id, row);
        return row;
      },
      findUnique: async ({ where }: { where: { id: string } }) => samples.get(where.id) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: Partial<VoiceSampleRowLike> }) => {
        if (failNextSampleUpdate) {
          failNextSampleUpdate = false;
          throw new Error('SIMULATED_DB_UPDATE_FAILURE');
        }
        const cur = samples.get(where.id)!;
        const next: VoiceSampleRowLike = { ...cur, ...data };
        samples.set(where.id, next);
        return next;
      },
      findMany: async () => [...samples.values()],
    },
    systemAuditEvent: { create: async ({ data }: { data: unknown }) => data },
  };
  const fakeDb = {
    ...txW2,
    $transaction: async <T>(fn: (t: typeof txW2) => Promise<T>) => fn(txW2),
  };

  const platform = Object.create(Platform.prototype) as Platform;
  Object.assign(platform, {
    db: fakeDb,
    jwtSecret: TEST_JWT_SECRET,
    activeGameVoiceTurns: 0,
    voiceSamplesDir: tempSamplesDir,
  });

  @Module({
    controllers: [ApiController],
    providers: [{ provide: Platform, useValue: platform }],
  })
  class Wave2SpeechAndSamplesModule {}

  const app = await NestFactory.create(Wave2SpeechAndSamplesModule, { logger: false });
  configureHttpSurface(app);
  await app.listen(0, '127.0.0.1');

  try {
    const port = (app.getHttpServer().address() as { port: number }).port;
    const rootUrl = `http://127.0.0.1:${port}`;
    const base = `${rootUrl}/v1`;
    const parentToken = issueAccessToken(parentId, TEST_JWT_SECRET, { role: 'PARENT', tokenVersion: 0 });
    const editorToken = issueAccessToken(editorId, TEST_JWT_SECRET, { role: 'CONTENT_EDITOR', tokenVersion: 0 });
    const shortWav = buildCustomWavBuffer({
      sampleRate: 16000,
      channels: 1,
      bitsPerSample: 16,
      durationSeconds: 0.55,
      amplitude: 0.28,
    });

    // 1. /voice-lab/ready forwards pronReady, pronModel, and calibrated: Boolean(pronCalibrated)
    const readyRes = await fetch(`${rootUrl}/voice-lab/ready`);
    assert.equal(readyRes.status, 200);
    const readyBody = (await readyRes.json()) as Record<string, unknown>;
    assert.equal(readyBody.pronReady, true);
    assert.equal(readyBody.pronModel, 'wav2vec2-vi-north-pron-v2');
    assert.equal(readyBody.calibrated, true);

    // 2. /voice-lab/transcribe strictly requires JWT under APP_ENV=production unless ALLOW_PUBLIC_VOICE_LAB=true
    assert.equal(mapPairGroupToEvalGroup('s/x', 'ngong:l'), 's_x');
    assert.equal(mapPairGroupToEvalGroup('tr/ch', 'ngong:n'), 'tr_ch');
    assert.equal(mapPairGroupToEvalGroup('l/n', 'ngong:s'), 'l_n');
    assert.equal(mapPairGroupToEvalGroup('final_coda', 'ngong:l'), 'final_coda');
    assert.equal(mapPairGroupToEvalGroup('tone', 'ngong:l'), 'tone');

    const prevAllowPublicLab = process.env.ALLOW_PUBLIC_VOICE_LAB;
    delete process.env.ALLOW_PUBLIC_VOICE_LAB;
    process.env.APP_ENV = 'production';
    const prodUnauth = await fetch(`${rootUrl}/voice-lab/transcribe`, {
      method: 'POST',
      headers: {
        'Content-Type': 'audio/wav',
        'X-Adult-Voice-Consent': 'confirmed',
      },
      body: new Uint8Array(shortWav),
    });
    assert.equal(prodUnauth.status, 401);
    assert.equal((await prodUnauth.json()).code, 'UNAUTHENTICATED');

    process.env.ALLOW_PUBLIC_VOICE_LAB = 'true';
    const prodExplicitPublic = await fetch(`${rootUrl}/voice-lab/transcribe`, {
      method: 'POST',
      headers: {
        'Content-Type': 'audio/wav',
        'X-Adult-Voice-Consent': 'confirmed',
        'X-Target-Text': encodeURIComponent('trăng'),
      },
      body: new Uint8Array(shortWav),
    });
    assert.equal(prodExplicitPublic.status, 200);
    if (prevAllowPublicLab === undefined) delete process.env.ALLOW_PUBLIC_VOICE_LAB;
    else process.env.ALLOW_PUBLIC_VOICE_LAB = prevAllowPublicLab;
    if (prevAppEnv === undefined) delete process.env.APP_ENV;
    else process.env.APP_ENV = prevAppEnv;

    // 3. When voice turn slots are full (activeGameVoiceTurns >= 4), pre-parser returns 503 SPEECH_UNAVAILABLE (MODEL_BUSY), NOT 429!
    (platform as unknown as { activeGameVoiceTurns: number }).activeGameVoiceTurns = 4;
    const busyRes = await fetch(
      `${base}/children/${childId}/pronunciation-quick?candidates=${encodeURIComponent('nón,trăng')}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${parentToken}`,
          'Content-Type': 'audio/wav',
        },
        body: new Uint8Array(shortWav),
      },
    );
    assert.equal(busyRes.status, 503);
    const busyBody = (await busyRes.json()) as { code: string; reasonCode?: string };
    assert.equal(busyBody.code, 'SPEECH_UNAVAILABLE');
    assert.equal(busyBody.reasonCode, 'MODEL_BUSY');
    (platform as unknown as { activeGameVoiceTurns: number }).activeGameVoiceTurns = 0;

    // 4. Non-WAV 422 from services/speech preserves AUDIO_TOO_LONG, and multi-card fallback scores all 4 candidates with empty transcript!
    const nonWavTooLong = await fetch(
      `${base}/children/${childId}/pronunciation-quick?candidates=${encodeURIComponent('nón,cá')}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${parentToken}`,
          'Content-Type': 'audio/webm',
        },
        body: Buffer.from('webm-too-long-payload'),
      },
    );
    assert.equal(nonWavTooLong.status, 422);
    const tooLongJson = (await nonWavTooLong.json()) as { code: string; reasonCode?: string };
    assert.equal(tooLongJson.code, 'AUDIO_TOO_LONG');
    assert.equal(tooLongJson.reasonCode, 'AUDIO_TOO_LONG');

    const multiQuickRes = await fetch(
      `${base}/children/${childId}/pronunciation-quick?candidates=${encodeURIComponent(JSON.stringify(['cá', 'lửa', 'trăng', 'sao']))}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${parentToken}`,
          'Content-Type': 'audio/wav',
        },
        body: new Uint8Array(shortWav),
      },
    );
    assert.equal(multiQuickRes.status, 201);
    assert.equal(receivedContrastCandidates.length, 4);
    const multiQuick = PronunciationScoreResponse.parse(await multiQuickRes.json());
    assert.equal(multiQuick.overallVerdict, 'CORRECT');
    assert.equal(multiQuick.matchedTarget, 'trăng');
    assert.equal(multiQuick.matchedIndex, 2);

    // 5. VoiceSample storage hygiene: draft reuse within 1h, unlink on DB update failure, 409 CONFLICT on duplicate upload, and accurate >500 counts
    const draft1Res = await fetch(`${base}/admin/voice-samples`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${editorToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        speakerId: 'spk_hygiene_01',
        word: 'nón',
        pairGroup: 'l/n',
        kind: 'dung',
        consentConfirmed: true,
      }),
    });
    assert.equal(draft1Res.status, 201);
    const draft1 = VoiceSampleResponse.parse(await draft1Res.json());

    const draft2Res = await fetch(`${base}/admin/voice-samples`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${editorToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        speakerId: 'spk_hygiene_01',
        word: 'nón',
        pairGroup: 'l/n',
        kind: 'dung',
        consentConfirmed: true,
      }),
    });
    assert.equal(draft2Res.status, 201);
    const draft2 = VoiceSampleResponse.parse(await draft2Res.json());
    assert.equal(draft2.id, draft1.id, 'Un-uploaded draft within 1h must be reused instead of orphaned');
    assert.equal(samples.size, 1);

    // Simulate DB update failure after writeFile -> WAV file on disk MUST be unlinked!
    failNextSampleUpdate = true;
    const failedDbUpload = await fetch(`${base}/admin/voice-samples/${draft1.id}/audio`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${editorToken}`, 'Content-Type': 'audio/wav' },
      body: new Uint8Array(shortWav),
    });
    assert.equal(failedDbUpload.status, 500);
    const speakerDir = resolve(tempSamplesDir, 'spk_hygiene_01');
    const leakedFiles = existsSync(speakerDir) ? readdirSync(speakerDir) : [];
    assert.deepEqual(leakedFiles, [], 'Failed DB update must unlink newly written WAV file');

    // Upload succeeds once, then second upload to same sampleId is rejected with 409 CONFLICT
    const okUpload = await fetch(`${base}/admin/voice-samples/${draft1.id}/audio`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${editorToken}`, 'Content-Type': 'audio/wav' },
      body: new Uint8Array(shortWav),
    });
    assert.equal(okUpload.status, 200);

    const overwriteAttempt = await fetch(`${base}/admin/voice-samples/${draft1.id}/audio`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${editorToken}`, 'Content-Type': 'audio/wav' },
      body: new Uint8Array(shortWav),
    });
    assert.equal(overwriteAttempt.status, 409);
    assert.equal((await overwriteAttempt.json()).code, 'CONFLICT');

    // Seed 520 samples total -> adminListVoiceSamples returns 500 items but accurate totalCount=521!
    for (let i = 0; i < 520; i += 1) {
      const id = randomUUID();
      samples.set(id, {
        id,
        speakerId: 'spk_bulk_02',
        word: 'lúa',
        pairGroup: 'l/n',
        kind: 'dung',
        objectKey: `.local/voice-samples/spk_bulk_02/${id}.wav`,
        byteSize: 4096,
        durationSeconds: 0.5,
        consentAt: new Date(),
        recordedById: editorId,
        createdAt: new Date(),
      });
    }
    const bulkListRes = await fetch(`${base}/admin/voice-samples`, {
      headers: { Authorization: `Bearer ${editorToken}` },
    });
    assert.equal(bulkListRes.status, 200);
    const bulkList = VoiceSampleListResponse.parse(await bulkListRes.json());
    assert.equal(bulkList.items.length, 500);
    assert.equal(bulkList.totalCount, 521);
    assert.equal(bulkList.uploadedAudioCount, 521);

    // 6. OtpAuthService: 423 ACCOUNT_LOCKED on confirmPasswordResetOtp + atomic FOR UPDATE lock on concurrent verifyLoginOtp TOTP replay
    const otpNow = new Date('2026-12-13T10:00:00.000Z');
    const lockedEmail = 'locked.parent@university.edu.vn';
    const totpUserId = randomUUID();
    const rawTotpSecret = generateTotpSecret();
    const encTotpSecret = encryptTotpSecret(rawTotpSecret, TEST_JWT_SECRET);
    const otpCode = '654321';
    const salt = 'fixedsalt12345678';
    const lockedEmailHash = hashEmail(lockedEmail);

    const otpUsers = new Map<string, Record<string, unknown>>([
      [
        lockedEmail,
        {
          id: randomUUID(),
          email: lockedEmail,
          passwordHash: hashPassword('OldStrongPassword#2026'),
          role: 'PARENT',
          status: 'LOCKED',
          tokenVersion: 1,
          failedLoginCount: 0,
          lockedUntil: null,
        },
      ],
      [
        'totp.concurrent@university.edu.vn',
        {
          id: totpUserId,
          email: 'totp.concurrent@university.edu.vn',
          passwordHash: hashPassword('TotpStrongPassword#2026'),
          role: 'PARENT',
          status: 'ACTIVE',
          totpEnabled: true,
          totpSecretEnc: encTotpSecret,
          tokenVersion: 1,
          failedLoginCount: 0,
          lockedUntil: null,
        },
      ],
    ]);
    let challengeConsumedAt: Date | null = null;
    let userRowForUpdateLocks = 0;
    let mintedRefreshSessions = 0;

    const otpTx = {
      $queryRaw: async (strings: TemplateStringsArray) => {
        const sql = strings.join(' ');
        if (sql.includes('FROM "User"') && sql.includes('FOR UPDATE')) {
          userRowForUpdateLocks += 1;
        }
        return [];
      },
      user: {
        findUnique: async ({ where }: { where: { email?: string; id?: string } }) => {
          if (where.email) return otpUsers.get(where.email) ?? null;
          for (const u of otpUsers.values()) {
            if (u.id === where.id) return u;
          }
          return null;
        },
        update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          for (const [k, u] of otpUsers.entries()) {
            if (u.id === where.id) {
              const next = { ...u, ...data };
              otpUsers.set(k, next);
              return next;
            }
          }
          return null;
        },
      },
      otpChallenge: {
        findFirst: async () => ({
          id: randomUUID(),
          emailHash: lockedEmailHash,
          purpose: 'PASSWORD_RESET',
          salt,
          codeHmac: computeOtpHmac(TEST_JWT_SECRET, salt, 'PASSWORD_RESET', lockedEmailHash, otpCode),
          attempts: 0,
          maxAttempts: 5,
          expiresAt: new Date(otpNow.getTime() + 300_000),
          consumedAt: challengeConsumedAt,
          supersededAt: null,
        }),
        update: async () => {
          challengeConsumedAt = otpNow;
          return {};
        },
      },
      refreshSession: {
        findFirst: async () => ({ id: 'existing-device' }),
        count: async () => 1,
        create: async () => {
          mintedRefreshSessions += 1;
          return { id: randomUUID() };
        },
        updateMany: async () => ({ count: 0 }),
      },
      systemAuditEvent: { create: async () => ({}) },
      emailDeliveryLog: { create: async () => ({}) },
    };
    const otpDb = {
      ...otpTx,
      $transaction: async <T>(fn: (t: typeof otpTx) => Promise<T>) => fn(otpTx),
    };
    const otpSvc = new OtpAuthService({
      db: otpDb as never,
      jwtSecret: TEST_JWT_SECRET,
      now: () => otpNow,
    });

    await assert.rejects(
      () => otpSvc.confirmPasswordResetOtp(lockedEmail, otpCode, 'NewStrongPassword#2027'),
      (err: { code?: string; status?: number }) =>
        err.code === 'ACCOUNT_LOCKED' && err.status === 423,
    );

    const mfaTok = jwt.sign(
      {
        sub: totpUserId,
        jti: `jti-race-${randomUUID()}`,
        email: 'totp.concurrent@university.edu.vn',
        role: 'PARENT',
        scope: 'mfa_pending',
        mfaMethod: 'TOTP',
        iat: Math.floor(otpNow.getTime() / 1000),
        exp: Math.floor(otpNow.getTime() / 1000) + 300,
      },
      TEST_JWT_SECRET,
      { algorithm: 'HS256', issuer: 'speakup-local', audience: 'speakup-mfa' },
    );
    const validTotp = computeTotpCode(rawTotpSecret, otpNow.getTime());
    const raceResults = await Promise.allSettled([
      otpSvc.verifyLoginOtp(mfaTok, validTotp, 'Chrome'),
      otpSvc.verifyLoginOtp(mfaTok, validTotp, 'Chrome'),
    ]);
    const raceWins = raceResults.filter(r => r.status === 'fulfilled');
    const raceLosses = raceResults.filter(r => r.status === 'rejected') as PromiseRejectedResult[];
    assert.equal(raceWins.length, 1, 'Exactly 1 concurrent TOTP verification may mint a session');
    assert.equal(raceLosses.length, 1);
    assert.equal((raceLosses[0]!.reason as { status?: number }).status, 401);
    assert.equal(mintedRefreshSessions, 1);
    assert.equal(userRowForUpdateLocks, 2);
  } finally {
    if (prevSpeechUrl === undefined) delete process.env.SPEECH_URL;
    else process.env.SPEECH_URL = prevSpeechUrl;
    if (prevAppEnv === undefined) delete process.env.APP_ENV;
    else process.env.APP_ENV = prevAppEnv;
    await app.close();
    rmSync(tempSamplesDir, { recursive: true, force: true });
    await new Promise<void>(r => speechMock.close(() => r()));
  }
});
