import 'reflect-metadata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  ChildResponse,
  CompleteDailyTurnInput,
  DailyPathResponse,
  GameVoiceTurnResponse,
  ProgressReportResponse,
  VoiceSampleResponse,
} from '@speakup/contracts';
import { ApiController } from '../src/http.js';
import { configureHttpSurface } from '../src/http-surface.js';
import { SmtpTransport } from '../src/mail-service.js';
import { Platform } from '../src/platform.js';
import { buildProgressReport, type ReportSession } from '../src/progress.js';
import { issueAccessToken } from '../src/security.js';
import {
  storeVoiceSampleAudio,
  validateVoiceSampleWav16kMono,
  type VoiceSampleDbDelegate,
  type VoiceSampleRowLike,
} from '../src/voice-samples.js';

const TEST_JWT_SECRET = 'wave4-test-jwt-secret-key-at-least-32-chars!!';

function buildMono16kWavFromSamples(samplesFloat: Float32Array, sampleRate = 16_000): Buffer {
  const frameCount = samplesFloat.length;
  const dataSize = frameCount * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataSize, 40);

  let offset = 44;
  for (let i = 0; i < frameCount; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samplesFloat[i]!));
    const intVal = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
    buf.writeInt16LE(Math.max(-32768, Math.min(32767, intVal)), offset);
    offset += 2;
  }
  return buf;
}

function buildSineWav16kMono(params: {
  frequencyHz: number;
  amplitude: number;
  durationSeconds: number;
}): Buffer {
  const sampleRate = 16_000;
  const frames = Math.floor(sampleRate * params.durationSeconds);
  const samples = new Float32Array(frames);
  for (let i = 0; i < frames; i += 1) {
    samples[i] = Math.sin((2 * Math.PI * params.frequencyHz * i) / sampleRate) * params.amplitude;
  }
  return buildMono16kWavFromSamples(samples, sampleRate);
}

function buildSpeechEnvelopeWav16kMono(params: {
  leadingSilenceMs: number;
  voicedMs: number;
  trailingSilenceMs: number;
  amplitude: number;
  frequencyHz?: number;
}): Buffer {
  const sampleRate = 16_000;
  const leadFrames = Math.floor((params.leadingSilenceMs / 1000) * sampleRate);
  const voicedFrames = Math.floor((params.voicedMs / 1000) * sampleRate);
  const trailFrames = Math.floor((params.trailingSilenceMs / 1000) * sampleRate);
  const total = leadFrames + voicedFrames + trailFrames;
  const samples = new Float32Array(total);
  const freq = params.frequencyHz ?? 240;
  for (let i = 0; i < total; i += 1) {
    if (i < leadFrames || i >= leadFrames + voicedFrames) {
      // Very quiet room floor (-62 dBFS)
      samples[i] = Math.sin((2 * Math.PI * 90 * i) / sampleRate) * 0.0008;
    } else {
      const local = i - leadFrames;
      const env = 0.75 + 0.25 * Math.sin((2 * Math.PI * 4 * local) / sampleRate);
      samples[i] = Math.sin((2 * Math.PI * freq * local) / sampleRate) * params.amplitude * env;
    }
  }
  return buildMono16kWavFromSamples(samples, sampleRate);
}

test('W4-1: Concurrent storeVoiceSampleAudio race preserves winner WAV on 409 CONFLICT, cleans up S3 on DB failure, and Studio Auto-QC computes acoustic telemetry', async () => {
  // 1a. Constant-amplitude synthetic sine wave (220Hz, 0.35 amp, 0.55s) MUST pass 100% with low-SNR/edge warnings
  const syntheticSine = buildSineWav16kMono({
    frequencyHz: 220,
    amplitude: 0.35,
    durationSeconds: 0.55,
  });
  const sineVerified = validateVoiceSampleWav16kMono(syntheticSine);
  assert.equal(sineVerified.sampleRate, 16_000);
  assert.ok(sineVerified.qc.warnings.includes('WARN_LOW_SNR'));
  assert.ok(sineVerified.qc.warnings.includes('WARN_EDGE_TRUNCATED'));
  assert.equal(sineVerified.qc.clippingRatio, 0);
  assert.ok(sineVerified.qc.activeSpeechMs >= 500);

  // 1b. Speech-like envelope with clean silence margins produces high SNR and 0 warnings
  const cleanSpeechWav = buildSpeechEnvelopeWav16kMono({
    leadingSilenceMs: 100,
    voicedMs: 420,
    trailingSilenceMs: 120,
    amplitude: 0.45,
    frequencyHz: 260,
  });
  const speechVerified = validateVoiceSampleWav16kMono(cleanSpeechWav);
  assert.ok(speechVerified.qc.snrDb >= 25, `Expected high SNR, got ${speechVerified.qc.snrDb}`);
  assert.ok(speechVerified.qc.leadingSilenceMs >= 80);
  assert.ok(speechVerified.qc.trailingSilenceMs >= 80);
  assert.ok(speechVerified.qc.activeSpeechMs >= 380);
  assert.deepEqual(speechVerified.qc.warnings, []);

  // 1c. Extreme clipping (>12% of frames |x| >= 0.99) is rejected with 422 INVALID_AUDIO
  const clippedSamples = new Float32Array(16_000 * 0.5);
  for (let i = 0; i < clippedSamples.length; i += 1) {
    clippedSamples[i] = i % 40 < 20 ? 1.0 : -1.0;
  }
  const clippedWav = buildMono16kWavFromSamples(clippedSamples);
  await assert.rejects(
    async () => validateVoiceSampleWav16kMono(clippedWav),
    (err: { code?: string; status?: number }) =>
      err.code === 'INVALID_AUDIO' && err.status === 422,
  );

  // 1d. Short transient click (<80ms active speech in 0.55s buffer) is rejected with 422 INVALID_AUDIO
  const clickWav = buildSpeechEnvelopeWav16kMono({
    leadingSilenceMs: 250,
    voicedMs: 35,
    trailingSilenceMs: 265,
    amplitude: 0.4,
  });
  await assert.rejects(
    async () => validateVoiceSampleWav16kMono(clickWav),
    (err: { code?: string; status?: number }) =>
      err.code === 'INVALID_AUDIO' && err.status === 422,
  );

  // 1e. Concurrent upload race: 2 simultaneous uploads to the same draft VoiceSample
  const tempDir = resolve('.local', `tmp-w4-voice-race-${randomUUID()}`);
  mkdirSync(tempDir, { recursive: true });
  try {
    const sampleId = randomUUID();
    let currentRow: VoiceSampleRowLike = {
      id: sampleId,
      speakerId: 'spk_race_01',
      word: 'nón',
      pairGroup: 'l/n',
      kind: 'dung',
      objectKey: null,
      byteSize: null,
      durationSeconds: null,
      consentAt: new Date(),
      recordedById: randomUUID(),
      createdAt: new Date(),
    };

    // Barrier so both concurrent uploads pass the initial findUnique(objectKey === null) check
    // before either executes the conditional updateMany({ where: { id, objectKey: null } })!
    let findCount = 0;
    let releaseBarrier!: () => void;
    const bothEnteredBarrier = new Promise<void>(res => {
      releaseBarrier = res;
    });

    const raceDelegate: VoiceSampleDbDelegate = {
      findUnique: async ({ where }) => {
        if (where.id !== sampleId) return null;
        findCount += 1;
        if (findCount === 2) {
          releaseBarrier();
        }
        if (findCount <= 2) {
          await bothEnteredBarrier;
        }
        return { ...currentRow };
      },
      updateMany: async ({ where, data }) => {
        if (where.id === sampleId && where.objectKey === null && currentRow.objectKey === null) {
          currentRow = {
            ...currentRow,
            objectKey: data.objectKey,
            byteSize: data.byteSize,
            durationSeconds: data.durationSeconds,
          };
          return { count: 1 };
        }
        return { count: 0 };
      },
    };

    const uploadA = cleanSpeechWav;
    const uploadB = buildSpeechEnvelopeWav16kMono({
      leadingSilenceMs: 90,
      voicedMs: 520,
      trailingSilenceMs: 110,
      amplitude: 0.38,
      frequencyHz: 330,
    });
    assert.notEqual(uploadA.byteLength, uploadB.byteLength);

    const settled = await Promise.allSettled([
      storeVoiceSampleAudio({
        delegate: raceDelegate,
        sampleId,
        bytes: uploadA,
        mimeType: 'audio/wav',
        storageDir: tempDir,
      }),
      storeVoiceSampleAudio({
        delegate: raceDelegate,
        sampleId,
        bytes: uploadB,
        mimeType: 'audio/wav',
        storageDir: tempDir,
      }),
    ]);

    const fulfilled = settled.filter(
      (r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof storeVoiceSampleAudio>>> =>
        r.status === 'fulfilled',
    );
    const rejected = settled.filter(
      (r): r is PromiseRejectedResult => r.status === 'rejected',
    );
    assert.equal(fulfilled.length, 1, 'Exactly one concurrent upload must win');
    assert.equal(rejected.length, 1, 'Exactly one concurrent upload must lose with 409 CONFLICT');
    assert.equal((rejected[0]!.reason as { status?: number }).status, 409);
    assert.equal((rejected[0]!.reason as { code?: string }).code, 'CONFLICT');

    const winnerRes = VoiceSampleResponse.parse(fulfilled[0]!.value);
    assert.ok(winnerRes.qc, 'Winner response must include Studio Auto-QC metrics');
    const finalWavPath = resolve(tempDir, 'spk_race_01', `${sampleId}.wav`);
    assert.equal(
      existsSync(finalWavPath),
      true,
      'Loser 409 cleanup MUST NEVER unlink winner committed .wav file on disk!',
    );
    const diskBytes = readFileSync(finalWavPath);
    const expectedBytes = winnerRes.byteSize === uploadA.byteLength ? uploadA : uploadB;
    assert.equal(Buffer.compare(diskBytes, expectedBytes), 0, 'Disk bytes must match winning upload');

    const leftoverTmp = readdirSync(resolve(tempDir, 'spk_race_01')).filter(f =>
      f.endsWith('.tmp'),
    );
    assert.deepEqual(leftoverTmp, [], 'All temporary .tmp upload files must be cleaned up');

    // 1f. Non-conflict DB failure after putS3Object triggers best-effort deleteS3Object cleanup
    const s3PutKeys: string[] = [];
    const s3DeletedKeys: string[] = [];
    const failingSampleId = randomUUID();
    const failingDelegate: VoiceSampleDbDelegate = {
      findUnique: async () => ({
        id: failingSampleId,
        speakerId: 'spk_s3_01',
        word: 'lá',
        pairGroup: 'l/n',
        kind: 'dung',
        objectKey: null,
        byteSize: null,
        durationSeconds: null,
        consentAt: new Date(),
        recordedById: null,
        createdAt: new Date(),
      }),
      update: async () => {
        throw new Error('SIMULATED_DB_WRITE_CRASH');
      },
    };
    await assert.rejects(
      () =>
        storeVoiceSampleAudio({
          delegate: failingDelegate,
          sampleId: failingSampleId,
          bytes: cleanSpeechWav,
          mimeType: 'audio/wav',
          storageDir: tempDir,
          putS3Object: async key => {
            s3PutKeys.push(key);
          },
          deleteS3Object: async key => {
            s3DeletedKeys.push(key);
          },
        }),
      /SIMULATED_DB_WRITE_CRASH/,
    );
    assert.equal(s3PutKeys.length, 1);
    assert.deepEqual(s3DeletedKeys, s3PutKeys);
    assert.equal(existsSync(resolve(tempDir, 'spk_s3_01', `${failingSampleId}.wav`)), false);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
});

test('W4-2: Primary ONNX scoring across G1/G2/G3/partial=1 & /voice-lab/transcribe X-Candidates with 100% 404 Whisper fallback', async () => {
  let onnxEnabled = true;
  let scoreCalls = 0;
  let quickCalls = 0;
  let whisperCalls = 0;
  let lastQuickMaxDuration = '';
  let lastQuickCandidates: string[] = [];
  let mockOnnxHandler: (params: {
    endpoint: 'score' | 'quick';
    targetText: string;
    candidates: string[];
  }) => Record<string, unknown> = ({ targetText }) => ({
    syllables: [
      {
        text: targetText,
        initial: { expected: 'n', heard: 'n', gop: -0.15, margin: 2.1, ok: true },
        rime: { expected: 'on', heard: 'on', gop: -0.2, margin: 1.9, ok: true },
        tone: { expected: 'sắc', heard: 'sắc', gop: -0.1, margin: 1.8, ok: true },
        verdict: 'CORRECT',
        hint: 'Phát âm chuẩn!',
      },
    ],
    overallVerdict: 'CORRECT',
    coachingHint: 'Con phát âm rất rõ!',
    latencyMs: 36.4,
    modelId: 'wav2vec2-vi-north-pron-v2',
    matchedTarget: targetText,
    calibrated: true,
  });

  const readFormTextFields = (rawBody: Buffer, contentType: string): Record<string, string> => {
    const out: Record<string, string> = {};
    const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);
    if (!m) return out;
    const boundary = `--${(m[1] ?? m[2] ?? '').trim()}`;
    const text = rawBody.toString('utf8');
    for (const part of text.split(boundary)) {
      const nameMatch = /name="([^"]+)"/.exec(part);
      if (!nameMatch) continue;
      const fieldName = nameMatch[1]!;
      if (fieldName === 'file') continue;
      const splitIdx = part.indexOf('\r\n\r\n');
      if (splitIdx < 0) continue;
      const val = part.slice(splitIdx + 4).replace(/\r\n--\s*$/, '').replace(/\r\n$/, '');
      out[fieldName] = val;
    }
    return out;
  };

  const mockSpeechServer = createServer((req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      const ct = String(req.headers['content-type'] ?? '');
      const url = req.url ?? '';

      if (url.startsWith('/pronunciation/score') || url.startsWith('/pronunciation/quick')) {
        if (!onnxEnabled) {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ code: 'NOT_FOUND' }));
          return;
        }
        const fields = readFormTextFields(body, ct);
        const endpoint = url.startsWith('/pronunciation/quick') ? 'quick' : 'score';
        const cands = fields.candidates ? (JSON.parse(fields.candidates) as string[]) : [];
        if (endpoint === 'quick') {
          quickCalls += 1;
          lastQuickMaxDuration = fields.max_duration_seconds ?? '';
          lastQuickCandidates = cands;
        } else {
          scoreCalls += 1;
        }
        const payload = mockOnnxHandler({
          endpoint,
          targetText: fields.target_text ?? cands[0] ?? 'nón',
          candidates: cands,
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(payload));
        return;
      }

      if (
        url.startsWith('/v1/contrast-scores') ||
        url.startsWith('/v1/transcriptions') ||
        url.startsWith('/transcriptions')
      ) {
        whisperCalls += 1;
        const quality = {
          code: 'OK',
          speechDetected: true,
          durationSeconds: 0.55,
          rms: 0.08,
          clippingRatio: 0,
        };
        const provenance = {
          provider: 'local-faster-whisper',
          model: 'small',
          revision: 'v1',
          engine: 'faster-whisper',
          preprocessingVersion: '16k-mono-v1',
          language: 'vi',
          promptUsed: false,
        };
        if (url.startsWith('/v1/contrast-scores') || url.startsWith('/transcriptions/contrast')) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              schemaVersion: 1,
              transcript: 'nón',
              recognitionConfidence: null,
              confidenceKind: null,
              calibrated: false,
              candidates: [
                { text: 'nón', meanLogProb: -0.18, tokenCount: 2, wordLogProbs: [-0.18] },
                { text: 'lón', meanLogProb: -2.45, tokenCount: 2, wordLogProbs: [-2.45] },
              ],
              quality,
              provenance,
              rawSignals: {},
              latencyMs: 310,
            }),
          );
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            schemaVersion: 1,
            transcript: 'nón',
            recognitionConfidence: 0.91,
            confidenceKind: 'RECOGNITION_ONLY_NOT_PRONUNCIATION',
            quality,
            provenance,
            rawSignals: {},
            latencyMs: 310,
          }),
        );
        return;
      }

      res.writeHead(404).end();
    });
  });

  await new Promise<void>(res => mockSpeechServer.listen(0, '127.0.0.1', () => res()));
  const speechPort = (mockSpeechServer.address() as { port: number }).port;
  const prevSpeechUrl = process.env.SPEECH_URL;
  process.env.SPEECH_URL = `http://127.0.0.1:${speechPort}`;

  const parentId = randomUUID();
  const childId = randomUUID();
  const childState: Record<string, unknown> = {
    id: childId,
    guardianId: parentId,
    nickname: 'Bé Chích',
    ageBand: '4-6',
    consentActive: true,
    dataEpoch: 1,
    deletedAt: null,
    assentGrantedAt: null,
    dialectMode: 'SOUTH_HOME',
    learnerProfile: 'NORTH_STANDARD',
  };

  const tx = {
    $queryRaw: async () => [{ id: childId }],
    user: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        where.id === parentId
          ? { id: parentId, role: 'PARENT', status: 'ACTIVE', tokenVersion: 0 }
          : null,
    },
    childProfile: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        where.id === childId ? { ...childState } : null,
    },
    specialistAssignment: { findFirst: async () => null },
    exercise: { findUnique: async () => null },
  };
  const fakeDb = {
    ...tx,
    $transaction: async <T>(fn: (t: typeof tx) => Promise<T>) => fn(tx),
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
  class Wave4OnnxHttpModule {}

  const app = await NestFactory.create(Wave4OnnxHttpModule, { logger: false });
  configureHttpSurface(app);
  await app.listen(0, '127.0.0.1');

  try {
    const apiPort = (app.getHttpServer().address() as { port: number }).port;
    const base = `http://127.0.0.1:${apiPort}`;
    const token = issueAccessToken(parentId, TEST_JWT_SECRET, { role: 'PARENT', tokenVersion: 0 });
    const wavBuf = buildSineWav16kMono({ frequencyHz: 240, amplitude: 0.35, durationSeconds: 0.55 });

    // 2a. G1 L/N P0 0-star foil guard MUST hold even in SOUTH_HOME dialectMode!
    mockOnnxHandler = () => ({
      syllables: [
        {
          text: 'nón',
          initial: { expected: 'n', heard: 'l', gop: -2.4, margin: -1.8, ok: false },
          rime: { expected: 'on', heard: 'on', gop: -0.2, margin: 1.9, ok: true },
          tone: { expected: 'sắc', heard: 'sắc', gop: -0.1, margin: 2.0, ok: true },
          verdict: 'CONFUSED',
          hint: 'Chạm đầu lưỡi lên lợi trên để ngân âm N nhé!',
        },
      ],
      overallVerdict: 'CONFUSED',
      coachingHint: 'Chạm đầu lưỡi lên lợi trên để ngân âm N nhé!',
      latencyMs: 39.2,
      modelId: 'wav2vec2-vi-north-pron-v2',
      matchedTarget: null,
      calibrated: true,
    });
    const g1LnRes = await fetch(
      `${base}/v1/children/${childId}/game-voice-turn?game=G1&targetText=${encodeURIComponent('nón')}&foilText=${encodeURIComponent('lón')}`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'audio/wav' },
        body: new Uint8Array(wavBuf),
      },
    );
    assert.equal(g1LnRes.status, 201);
    const g1Turn = GameVoiceTurnResponse.parse(await g1LnRes.json());
    assert.equal(g1Turn.focusVerdict, 'FOIL_HEARD');
    assert.equal(g1Turn.starsDelta, 0, 'P0 L/N foil MUST award 0 stars across ALL dialectModes');
    assert.equal(g1Turn.outcome, 'EFFORT_RETRY');
    assert.equal(g1Turn.errorDirection, 'N_TO_L');
    assert.equal(g1Turn.calibrated, true);
    assert.equal(g1Turn.pronunciationModel, 'wav2vec2-vi-north-pron-v2');
    assert.equal(scoreCalls, 1);
    assert.equal(whisperCalls, 0, 'Whisper must not be invoked when calibrated ONNX succeeds');

    // 2b. G2 tone check: !tone.ok prevents BULLSEYE on G2
    mockOnnxHandler = () => ({
      syllables: [
        {
          text: 'mũ',
          initial: { expected: 'm', heard: 'm', gop: -0.1, margin: 2.2, ok: true },
          rime: { expected: 'u', heard: 'u', gop: -0.15, margin: 2.0, ok: true },
          tone: { expected: 'ngã', heard: 'hỏi', gop: -1.9, margin: -0.8, ok: false },
          verdict: 'CONFUSED',
          hint: 'Nhấn cao giọng cuối chữ cho dấu ngã nhé!',
        },
      ],
      overallVerdict: 'CONFUSED',
      coachingHint: 'Nhấn cao giọng cuối chữ cho dấu ngã nhé!',
      latencyMs: 34.1,
      modelId: 'wav2vec2-vi-north-pron-v2',
      matchedTarget: null,
      calibrated: true,
    });
    const g2ToneShiftRes = await fetch(
      `${base}/v1/children/${childId}/game-voice-turn?game=G2&targetText=${encodeURIComponent('mũ')}`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'audio/wav' },
        body: new Uint8Array(wavBuf),
      },
    );
    assert.equal(g2ToneShiftRes.status, 201);
    const g2Turn = GameVoiceTurnResponse.parse(await g2ToneShiftRes.json());
    assert.notEqual(g2Turn.outcome, 'BULLSEYE');
    assert.equal(g2Turn.syllables[0]?.status, 'TONE_SHIFT');

    // 2c. G3 multi-syllable ageBand 4-6 >= 0.75 tolerance (3/4 exact -> BULLSEYE)
    mockOnnxHandler = () => ({
      syllables: [
        {
          text: 'bé',
          initial: { expected: 'b', heard: 'b', gop: -0.1, margin: 2.0, ok: true },
          rime: { expected: 'e', heard: 'e', gop: -0.1, margin: 2.0, ok: true },
          tone: { expected: 'sắc', heard: 'sắc', gop: -0.1, margin: 2.0, ok: true },
          verdict: 'CORRECT',
          hint: 'Tốt!',
        },
        {
          text: 'đi',
          initial: { expected: 'đ', heard: 'đ', gop: -0.1, margin: 2.0, ok: true },
          rime: { expected: 'i', heard: 'i', gop: -0.1, margin: 2.0, ok: true },
          tone: { expected: 'ngang', heard: 'ngang', gop: -0.1, margin: 2.0, ok: true },
          verdict: 'CORRECT',
          hint: 'Tốt!',
        },
        {
          text: 'học',
          initial: { expected: 'h', heard: 'h', gop: -0.1, margin: 2.0, ok: true },
          rime: { expected: 'oc', heard: 'oc', gop: -0.1, margin: 2.0, ok: true },
          tone: { expected: 'nặng', heard: 'nặng', gop: -0.1, margin: 2.0, ok: true },
          verdict: 'CORRECT',
          hint: 'Tốt!',
        },
        {
          text: 'vui',
          initial: { expected: 'v', heard: 'd', gop: -0.9, margin: -0.3, ok: false },
          rime: { expected: 'ui', heard: 'ui', gop: -0.1, margin: 1.9, ok: true },
          tone: { expected: 'ngang', heard: 'ngang', gop: -0.1, margin: 1.9, ok: true },
          verdict: 'CONFUSED',
          hint: 'Chạm nhẹ răng trên vào môi dưới cho âm V nhé!',
        },
      ],
      overallVerdict: 'CONFUSED',
      coachingHint: 'Con đọc rất cố gắng!',
      latencyMs: 52.0,
      modelId: 'wav2vec2-vi-north-pron-v2',
      matchedTarget: null,
      calibrated: true,
    });
    const g3Res = await fetch(
      `${base}/v1/children/${childId}/game-voice-turn?game=G3&targetText=${encodeURIComponent('bé đi học vui')}`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'audio/wav' },
        body: new Uint8Array(wavBuf),
      },
    );
    assert.equal(g3Res.status, 201);
    const g3Turn = GameVoiceTurnResponse.parse(await g3Res.json());
    assert.equal(g3Turn.outcome, 'BULLSEYE');
    assert.equal(g3Turn.matchedSyllableCount, 3);
    assert.equal(g3Turn.totalSyllableCount, 4);

    // 2d. partial=1 calls /pronunciation/quick with max_duration_seconds=4.5 and populates prefixSpokenCount
    mockOnnxHandler = () => ({
      syllables: [
        {
          text: 'nón',
          initial: { expected: 'n', heard: 'n', gop: -0.1, margin: 2.1, ok: true },
          rime: { expected: 'on', heard: 'on', gop: -0.1, margin: 2.0, ok: true },
          tone: { expected: 'sắc', heard: 'sắc', gop: -0.1, margin: 2.0, ok: true },
          verdict: 'CORRECT',
          hint: 'Tốt!',
        },
        {
          text: 'lá',
          initial: { expected: 'l', heard: '∅', gop: -4.0, margin: -3.0, ok: false },
          rime: { expected: 'a', heard: '∅', gop: -4.0, margin: -3.0, ok: false },
          tone: { expected: 'sắc', heard: 'ngang', gop: -3.0, margin: -2.0, ok: false },
          verdict: 'UNCLEAR',
          hint: 'Đọc tiếp chữ lá nhé!',
        },
      ],
      overallVerdict: 'UNCLEAR',
      coachingHint: 'Đọc tiếp chữ lá nhé!',
      latencyMs: 28.5,
      modelId: 'wav2vec2-vi-north-pron-v2',
      matchedTarget: null,
      calibrated: true,
    });
    const partialRes = await fetch(
      `${base}/v1/children/${childId}/game-voice-turn?game=G1&partial=1&targetText=${encodeURIComponent('nón lá')}&foilText=${encodeURIComponent('lón ná')}`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'audio/wav' },
        body: new Uint8Array(wavBuf),
      },
    );
    assert.equal(partialRes.status, 201);
    const partialTurn = GameVoiceTurnResponse.parse(await partialRes.json());
    assert.equal(lastQuickMaxDuration, '4.5');
    assert.deepEqual(lastQuickCandidates, ['nón lá', 'lón lá']);
    assert.equal(partialTurn.prefixSpokenCount, 1);
    assert.equal(partialTurn.requiresAdultConfirm, true);
    assert.equal(partialTurn.starsDelta, 0);

    // 2e. POST /voice-lab/transcribe with X-Candidates uses ONNX /pronunciation/quick (~38ms)
    const beforeQuick = quickCalls;
    mockOnnxHandler = () => ({
      syllables: [
        {
          text: 'nón',
          initial: { expected: 'n', heard: 'n', gop: -0.12, margin: 2.3, ok: true },
          rime: { expected: 'on', heard: 'on', gop: -0.15, margin: 2.1, ok: true },
          tone: { expected: 'sắc', heard: 'sắc', gop: -0.1, margin: 2.0, ok: true },
          verdict: 'CORRECT',
          hint: 'Chuẩn!',
        },
      ],
      overallVerdict: 'CORRECT',
      coachingHint: 'Chuẩn!',
      latencyMs: 31.2,
      modelId: 'wav2vec2-vi-north-pron-v2',
      matchedTarget: 'nón',
      candidateScores: [
        { text: 'nón', acousticScore: -0.15, verdict: 'CORRECT' },
        { text: 'sông', acousticScore: -4.2, verdict: 'UNCLEAR' },
      ],
      calibrated: true,
    });
    const vlOnnxRes = await fetch(`${base}/voice-lab/transcribe`, {
      method: 'POST',
      headers: {
        'Content-Type': 'audio/wav',
        'X-Adult-Voice-Consent': 'confirmed',
        'X-Target-Text': encodeURIComponent('sông'),
        'X-Candidates': JSON.stringify(['sông', 'nón']).replace(
          /[\u0100-\uffff]/g,
          ch => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`,
        ),
      },
      body: new Uint8Array(wavBuf),
    });
    assert.equal(vlOnnxRes.status, 200);
    const vlJson = (await vlOnnxRes.json()) as Record<string, unknown>;
    assert.equal(quickCalls, beforeQuick + 1);
    assert.equal(vlJson.calibrated, true);
    assert.equal(vlJson.overallVerdict, 'CORRECT');
    assert.equal(vlJson.matchedTarget, 'nón');
    assert.equal(vlJson.focusVerdict, 'TARGET_HEARD');
    assert.equal(whisperCalls, 0);

    // 2f. 404 from /pronunciation/* falls back 100% seamlessly to Whisper
    onnxEnabled = false;
    const fallbackRes = await fetch(
      `${base}/v1/children/${childId}/game-voice-turn?game=G1&targetText=${encodeURIComponent('nón')}&foilText=${encodeURIComponent('lón')}`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'audio/wav' },
        body: new Uint8Array(wavBuf),
      },
    );
    assert.equal(fallbackRes.status, 201);
    const fallbackTurn = GameVoiceTurnResponse.parse(await fallbackRes.json());
    assert.equal(fallbackTurn.outcome, 'BULLSEYE');
    assert.equal(fallbackTurn.focusVerdict, 'TARGET_HEARD');
    assert.equal(whisperCalls, 1);
  } finally {
    if (prevSpeechUrl === undefined) delete process.env.SPEECH_URL;
    else process.env.SPEECH_URL = prevSpeechUrl;
    await app.close();
    await new Promise<void>(res => mockSpeechServer.close(() => res()));
  }
});

test('W4-3: PUT /v1/children/:id/profile updates focusPhonemePairs -> dailyPath prioritization, enforces VNL-PDP-03 on 4-6 -> 7-8 transition, and buildProgressReport retains unresolved NEEDS_REVIEW items beyond 100', async () => {
  const tempPublicDir = resolve('.local', `tmp-w4-public-${randomUUID()}`);
  mkdirSync(resolve(tempPublicDir, 'audio', 'curated-vi'), { recursive: true });
  const dummyWav = buildSineWav16kMono({ frequencyHz: 260, amplitude: 0.3, durationSeconds: 0.4 });
  writeFileSync(resolve(tempPublicDir, 'audio', 'curated-vi', 'sample.wav'), dummyWav);

  const parentId = randomUUID();
  const childId = randomUUID();
  const children = new Map<string, Record<string, unknown>>([
    [
      childId,
      {
        id: childId,
        guardianId: parentId,
        nickname: 'Bé Mầm',
        ageBand: '4-6',
        consentActive: true,
        dataEpoch: 1,
        deletedAt: null,
        assentGrantedAt: null,
        currentStage: 'STAGE_1_ARTICULATION',
        focusPhonemePairs: ['l/n'],
        dialectMode: 'STANDARD_SCHOOL',
        learnerProfile: 'NORTH_STANDARD',
        dailyGoalMinutes: 5,
        streakDays: 2,
        streakFreezes: 1,
        lastStreakDate: null,
        guardianNotes: null,
      },
    ],
  ]);

  const makeExercise = (idx: number, targetText: string, pair: string, foil: string) => ({
    id: `00000000-0000-4000-8000-${String(idx).padStart(12, '0')}`,
    slug: `ex-w4-${idx}`,
    title: targetText,
    targetText,
    acceptedAnswers: [targetText],
    topic: 'nature',
    ageBands: ['4-6', '7-8'],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    difficulty: 1,
    maxAttempts: 3,
    version: 1,
    approved: true,
    enabled: true,
    status: 'APPROVED',
    approvalTier: 'REVIEWED',
    mediaSource: 'HUMAN_RECORDED',
    modelAudio: '/audio/curated-vi/sample.wav',
    promptImage: null,
    phonologicalPair: pair,
    minimalPairText: foil,
    minimalPairAudio: null,
    minimalPairImage: null,
    tones: ['ngang'],
    initials: [],
    articulatoryCue: null,
  });

  const catalog = [
    makeExercise(1, 'nón', 'l/n', 'lón'),
    makeExercise(2, 'lá', 'l/n', 'ná'),
    makeExercise(3, 'lúa', 'l/n', 'núa'),
    makeExercise(4, 'sông', 's/x', 'xông'),
    makeExercise(5, 'sao', 's/x', 'xao'),
    makeExercise(6, 'sen', 's/x', 'xen'),
    makeExercise(7, 'sữa', 's/x', 'xữa'),
    makeExercise(8, 'sóc', 's/x', 'xóc'),
    makeExercise(9, 'tre', 'tr/ch', 'che'),
    makeExercise(10, 'trăng', 'tr/ch', 'chăng'),
    makeExercise(11, 'trâu', 'tr/ch', 'châu'),
    makeExercise(12, 'trứng', 'tr/ch', 'chứng'),
  ];

  const tx = {
    $queryRaw: async () => [{ id: childId }],
    user: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        where.id === parentId
          ? { id: parentId, role: 'PARENT', status: 'ACTIVE', tokenVersion: 0 }
          : null,
    },
    childProfile: {
      findUnique: async ({ where }: { where: { id: string } }) => children.get(where.id) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const prev = children.get(where.id)!;
        const next = { ...prev, ...data };
        children.set(where.id, next);
        return next;
      },
    },
    specialistAssignment: { findFirst: async () => null },
    exercise: {
      findMany: async () => catalog,
      findUnique: async ({ where }: { where: { id: string } }) =>
        catalog.find(c => c.id === where.id) ?? null,
    },
    reviewItem: { findMany: async () => [] },
    dailyProgress: { findMany: async () => [], findUnique: async () => null },
    practiceAttempt: { findMany: async () => [] },
  };
  const fakeDb = {
    ...tx,
    $transaction: async <T>(fn: (t: typeof tx) => Promise<T>) => fn(tx),
  };

  const platform = Object.create(Platform.prototype) as Platform;
  Object.assign(platform, {
    db: fakeDb,
    jwtSecret: TEST_JWT_SECRET,
    webPublicDir: tempPublicDir,
  });

  @Module({
    controllers: [ApiController],
    providers: [{ provide: Platform, useValue: platform }],
  })
  class Wave4ProfileHttpModule {}

  const app = await NestFactory.create(Wave4ProfileHttpModule, { logger: false });
  configureHttpSurface(app, { webPublicDir: tempPublicDir });
  await app.listen(0, '127.0.0.1');

  try {
    const port = (app.getHttpServer().address() as { port: number }).port;
    const base = `http://127.0.0.1:${port}/v1`;
    const token = issueAccessToken(parentId, TEST_JWT_SECRET, { role: 'PARENT', tokenVersion: 0 });
    const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

    // 3a. Pin focusPhonemePairs = ['s/x', 'tr/ch'] via PUT /children/:id/profile
    const putRes = await fetch(`${base}/children/${childId}/profile`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        focusPhonemePairs: ['s/x', 'tr/ch'],
        dailyGoalMinutes: 10,
      }),
    });
    assert.equal(putRes.status, 200);
    const updatedProfile = ChildResponse.parse(await putRes.json());
    assert.deepEqual(updatedProfile.focusPhonemePairs, ['s/x', 'tr/ch']);
    assert.equal(updatedProfile.dailyGoalMinutes, 10);

    // 3b. GET /children/:id/daily-path defaults active unit & turns to parent's pinned ['s/x', 'tr/ch']
    const dpRes = await fetch(`${base}/children/${childId}/daily-path`, { headers });
    assert.equal(dpRes.status, 200);
    const dp = DailyPathResponse.parse(await dpRes.json());
    assert.equal(dp.todayLesson.unitId, 'unit-north-2-sx');
    assert.equal(dp.units.find(u => u.unitId === 'unit-north-2-sx')?.unlocked, true);
    assert.equal(dp.units.find(u => u.unitId === 'unit-north-3-trch')?.unlocked, true);
    const pinnedTurnCount = dp.todayLesson.turns.filter(
      t => t.exercise.phonologicalPair === 's/x' || t.exercise.phonologicalPair === 'tr/ch',
    ).length;
    assert.equal(pinnedTurnCount, 8, 'All 8 turns should prioritize parent-pinned phoneme pairs');

    // 3c. Update ageBand 4-6 -> 7-8 keeps assentGrantedAt null -> VNL-PDP-03 enforced (409 CHILD_ASSENT_REQUIRED)
    const ageUpdateRes = await fetch(`${base}/children/${childId}/profile`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ ageBand: '7-8' }),
    });
    assert.equal(ageUpdateRes.status, 200);
    const ageUpdated = ChildResponse.parse(await ageUpdateRes.json());
    assert.equal(ageUpdated.ageBand, '7-8');
    assert.equal(ageUpdated.assentGrantedAt, null);

    const blockedDpRes = await fetch(`${base}/children/${childId}/daily-path`, { headers });
    assert.equal(blockedDpRes.status, 409);
    const blockedErr = (await blockedDpRes.json()) as { code?: string; reasonCode?: string };
    assert.equal(blockedErr.code, 'CONSENT_REQUIRED');
    assert.equal(blockedErr.reasonCode, 'CHILD_ASSENT_REQUIRED');
  } finally {
    await app.close();
    rmSync(tempPublicDir, { recursive: true, force: true });
  }

  // 3d. buildProgressReport retains unresolved NEEDS_REVIEW attempts even beyond the latest 100 attempts!
  const baseMs = Date.parse('2026-11-01T08:00:00.000Z');
  const sessions: ReportSession[] = [];
  const oldUnresolvedIds: string[] = [];
  for (let i = 0; i < 115; i += 1) {
    const isOldUnresolved = i < 5;
    const attId = `00000000-0000-4000-9000-${String(i + 1).padStart(12, '0')}`;
    if (isOldUnresolved) oldUnresolvedIds.push(attId);
    const createdAt = new Date(baseMs + i * 60_000);
    sessions.push({
      id: `10000000-0000-4000-9000-${String(i + 1).padStart(12, '0')}`,
      state: 'COMPLETED',
      createdAt,
      snapshot: {
        id: '00000000-0000-4000-8000-000000000001',
        title: isOldUnresolved ? 'nón lá' : 'con cá',
        targetText: isOldUnresolved ? 'nón lá' : 'con cá',
        acceptedAnswers: [isOldUnresolved ? 'nón lá' : 'con cá'],
        contentUnit: 'WORD',
        interactionMode: 'LISTEN_REPEAT',
        maxAttempts: 3,
        version: 1,
        modelAudio: '/audio/curated-vi/sample.wav',
        promptImage: null,
      },
      attempts: [
        {
          id: attId,
          status: 'COMPLETED',
          createdAt,
          objectKey: isOldUnresolved ? `child/1/${attId}/audio.wav` : null,
          evaluation: {
            ruleVersion: 'transcript-exact-v1',
            calibrated: false,
            transcript: isOldUnresolved ? 'lón ná' : 'con cá',
            normalizedTranscript: isOldUnresolved ? 'lón ná' : 'con cá',
            recognitionConfidence: 0.85,
            feedbackCode: isOldUnresolved ? 'NEEDS_REVIEW' : 'TARGET_MATCHED',
            eligible: true,
          },
          speech: {
            schemaVersion: 1,
            transcript: isOldUnresolved ? 'lón ná' : 'con cá',
            recognitionConfidence: 0.85,
            confidenceKind: 'RECOGNITION_ONLY_NOT_PRONUNCIATION',
            quality: {
              durationSeconds: 0.6,
              rms: 0.05,
              clippingRatio: 0,
              speechDetected: true,
              code: 'OK',
            },
            provenance: {
              provider: 'local-faster-whisper',
              model: 'small',
              revision: 'v1',
              engine: 'faster-whisper',
              preprocessingVersion: '16k-mono-v1',
              language: 'vi',
              promptUsed: false,
            },
            latencyMs: 220,
            rawSignals: {},
          },
          reviews: [],
        },
      ],
    });
  }

  const report = ProgressReportResponse.parse(
    buildProgressReport(
      sessions,
      {
        from: '2026-10-25',
        to: '2026-11-08',
        startUtc: '2026-10-24T17:00:00.000Z',
        endUtc: '2026-11-07T17:00:00.000Z',
        timeZone: 'Asia/Ho_Chi_Minh',
        days: 14,
        cohort: 'sessions-started-in-window',
        dataEpoch: 1,
      },
      new Date('2026-11-07T12:00:00.000Z'),
      null,
    ),
  );
  assert.equal(report.totals.unresolvedReviews, 5);
  assert.ok(report.history.length <= 120);
  const historyIds = new Set(report.history.map(h => h.attemptId));
  for (const oldId of oldUnresolvedIds) {
    assert.equal(
      historyIds.has(oldId),
      true,
      `Unresolved NEEDS_REVIEW attempt ${oldId} outside latest 100 MUST be retained in history`,
    );
    const item = report.history.find(h => h.attemptId === oldId)!;
    assert.equal(item.hasAudio, true);
    assert.equal(item.targetText, 'nón lá');
  }
});

test('W4-4: Platform.dispatch throttles background runRetention to 5 minutes while executing explicit nowOverride immediately, SmtpTransport lazy-inits, and OpenAPI parity holds at 98 ops', async () => {
  // 4a. Background runRetention 5-minute throttle vs explicit nowOverride
  let retentionCalls = 0;
  const platform = Object.create(Platform.prototype) as Platform & {
    runRetention: (now?: Date) => Promise<{ scrubbedAttempts: number; scheduledObjects: number }>;
  };
  Object.assign(platform, {
    db: {
      practiceSession: { findMany: async () => [] },
      practiceAttempt: { findMany: async () => [] },
      cleanupTask: { findMany: async () => [] },
    },
    queue: { getJob: async () => null, add: async () => null },
    storage: { send: async () => ({}) },
    bucket: 'test-bucket',
    runRetention: async () => {
      retentionCalls += 1;
      return { scrubbedAttempts: 0, scheduledObjects: 0 };
    },
  });

  await platform.dispatch();
  assert.equal(retentionCalls, 1, 'First background dispatch() runs retention immediately');

  await platform.dispatch();
  assert.equal(retentionCalls, 1, 'Second background dispatch() within 5 minutes is throttled');

  await platform.dispatch(new Date(Date.now() + 1_000));
  assert.equal(
    retentionCalls,
    2,
    'Explicit dispatch(nowOverride) MUST execute runRetention immediately without throttling',
  );

  // 4b. SmtpTransport lazy-initializes nodemailer transporter only on real outbound send
  const smtp = new SmtpTransport({ host: 'smtp.nonloopback.test', port: 587 });
  assert.equal(
    (smtp as unknown as { transporter: unknown }).transporter,
    null,
    'SmtpTransport constructor must not open an idle SMTP connection pool',
  );
  // RFC 2606 suppressed send also avoids creating the SMTP pool
  const suppressed = await smtp.sendMail({
    from: 'noreply@speakup.local',
    to: 'parent@example.com',
    subject: 'OTP',
    text: '123456',
    html: '<p>123456</p>',
  });
  assert.match(suppressed.messageId, /rfc2606-suppressed/);
  assert.equal((smtp as unknown as { transporter: unknown }).transporter, null);
  smtp.close();

  // 4c. CompleteDailyTurnInput accepts WORD_RAIN turns without exerciseId
  const wrParsed = CompleteDailyTurnInput.parse({
    idempotencyKey: 'wr-turn-01',
    entryId: 'wr-ln-non',
    word: 'nón',
    phonemeGroup: 'l/n',
    verdict: 'CORRECT',
    xpEarned: 10,
    durationSeconds: 15,
    source: 'WORD_RAIN',
  });
  assert.equal(wrParsed.source, 'WORD_RAIN');
  assert.equal(wrParsed.word, 'nón');
  assert.equal(wrParsed.exerciseId, undefined);

  assert.equal(
    CompleteDailyTurnInput.safeParse({
      verdict: 'CORRECT',
      source: 'DAILY_LESSON',
    }).success,
    false,
    'DAILY_LESSON turns must still require exerciseId UUID',
  );

  // 4d. OpenAPI 3.0.3 parity assertions (exact 98 operations + all 8 drifts resolved)
  const openapiPath = resolve(import.meta.dirname, '../../../docs/contracts/generated/openapi.json');
  const openapi = JSON.parse(readFileSync(openapiPath, 'utf8')) as {
    paths: Record<
      string,
      Record<
        string,
        {
          parameters?: Array<{ in: string; name: string; schema?: Record<string, unknown> }>;
          requestBody?: { content?: Record<string, unknown> };
        }
      >
    >;
  };

  const opCount = Object.values(openapi.paths).reduce(
    (sum, methods) =>
      sum + Object.keys(methods).filter(m => ['get', 'post', 'put', 'delete'].includes(m)).length,
    0,
  );
  assert.equal(opCount, 98, 'Total OpenAPI operation count MUST stay exact 98');

  const paramNames = (p: string, m: string) =>
    (openapi.paths[p]?.[m]?.parameters ?? []).map(x => `${x.in}:${x.name}`);

  assert.ok(
    paramNames('/admin/children/{id}/attempts/{attemptId}/audio', 'get').includes('path:attemptId'),
  );
  assert.ok(paramNames('/children/{id}/daily-path', 'get').includes('query:unitId'));
  assert.ok(paramNames('/exercises', 'get').includes('query:stage'));
  assert.ok(paramNames('/exercises', 'get').includes('query:pair'));
  assert.ok(paramNames('/children/{id}/game-content', 'get').includes('query:lnTier'));
  assert.ok(paramNames('/children/{id}/game-content', 'get').includes('query:stage'));
  assert.ok(paramNames('/children/{id}/game-content', 'get').includes('query:exerciseIds'));
  const gameEnum = openapi.paths['/children/{id}/game-content']?.get?.parameters?.find(
    x => x.name === 'game',
  )?.schema?.enum;
  assert.deepEqual(gameEnum, ['G1', 'G2', 'G3']);

  for (const q of ['exerciseId', 'targetText', 'foilText', 'game', 'partial']) {
    assert.ok(paramNames('/children/{id}/game-voice-turn', 'post').includes(`query:${q}`));
  }
  for (const q of ['search', 'ageBand', 'stage', 'guardianId']) {
    assert.ok(paramNames('/admin/children', 'get').includes(`query:${q}`));
  }
  const voiceSamplePutMimes = Object.keys(
    openapi.paths['/admin/voice-samples/{id}/audio']?.put?.requestBody?.content ?? {},
  ).sort();
  assert.deepEqual(voiceSamplePutMimes, ['audio/wav', 'audio/x-wav']);
});
