import 'reflect-metadata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  PronunciationScoreResponse,
  VoiceSampleCreateInput,
  VoiceSampleExportManifestResponse,
  VoiceSampleListResponse,
  VoiceSampleResponse,
} from '@speakup/contracts';
import { ApiController } from '../src/http.js';
import { configureHttpSurface } from '../src/http-surface.js';
import { Platform } from '../src/platform.js';
import { issueAccessToken } from '../src/security.js';
import type { VoiceSampleRowLike } from '../src/voice-samples.js';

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

test('M6-3: Pronunciation Scorer Proxy (/pronunciation-score & /pronunciation-quick) forwards learnerProfile, detects minimal-pair confusion in WordRain, enforces <=1.5s quick limit, and falls back to /v1/contrast-scores', async () => {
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
    const tooLongRes = await fetch(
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
