import 'reflect-metadata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ApiError } from '../src/errors.js';
import { ApiController } from '../src/http.js';
import {
  configureHttpSurface,
  resolveAuthenticatedRateLimitKey,
} from '../src/http-surface.js';
import { Platform } from '../src/platform.js';
import { issueAccessToken } from '../src/security.js';

function buildPcm16Wav(durationSeconds: number, sampleRate = 16000): Buffer {
  const frameCount = Math.max(1, Math.round(sampleRate * durationSeconds));
  const dataBytes = frameCount * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataBytes, 4);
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
  buf.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < frameCount; i += 1) {
    const sample = Math.round(Math.sin((2 * Math.PI * 280 * i) / sampleRate) * 8000);
    buf.writeInt16LE(sample, 44 + i * 2);
  }
  return buf;
}

function buildIsoMp4AudioStub(): Buffer {
  const buf = Buffer.alloc(32);
  buf.writeUInt32BE(32, 0);
  buf.write('ftyp', 4, 'ascii');
  buf.write('mp42', 8, 'ascii');
  return buf;
}

function escapeAsciiJsonCandidates(items: readonly string[]): string {
  return JSON.stringify(items).replace(
    /[\u0100-\uffff]/g,
    ch => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

test('V33-I04-T1: resolveAuthenticatedRateLimitKey isolates ADMIN, SPECIALIST, and childless PARENT into per-account buckets while Guest and stale tokens fall back to IP', () => {
  const jwtSecret = 'v33-rate-limit-bucket-secret-key-32chars!';
  const adminId = '11111111-1111-4111-8111-aaaaaaaaaaaa';
  const specialistId = '22222222-2222-4222-8222-bbbbbbbbbbbb';
  const parentId = '33333333-3333-4333-8333-cccccccccccc';

  const adminToken = issueAccessToken(adminId, jwtSecret, { role: 'ADMIN', tokenVersion: 0 });
  const specialistToken = issueAccessToken(specialistId, jwtSecret, {
    role: 'SPECIALIST',
    tokenVersion: 0,
  });
  const parentToken = issueAccessToken(parentId, jwtSecret, { role: 'PARENT', tokenVersion: 0 });

  const sharedIp = '203.0.113.42';
  const adminKey = resolveAuthenticatedRateLimitKey(
    { headers: { authorization: `Bearer ${adminToken}` }, ip: sharedIp },
    jwtSecret,
  );
  const specialistKey = resolveAuthenticatedRateLimitKey(
    { headers: { authorization: `Bearer ${specialistToken}` }, ip: sharedIp },
    jwtSecret,
  );
  const parentKey = resolveAuthenticatedRateLimitKey(
    { headers: { authorization: `Bearer ${parentToken}` }, ip: sharedIp },
    jwtSecret,
  );
  const guestKey = resolveAuthenticatedRateLimitKey({ headers: {}, ip: sharedIp }, jwtSecret);
  const staleKey = resolveAuthenticatedRateLimitKey(
    { headers: { authorization: 'Bearer malformed.or.expired.jwt' }, ip: sharedIp },
    jwtSecret,
  );

  assert.equal(adminKey, `user:${adminId}`);
  assert.equal(specialistKey, `user:${specialistId}`);
  assert.equal(parentKey, `user:${parentId}`);
  assert.notEqual(adminKey, guestKey);
  assert.equal(guestKey, `ip:${sharedIp}`);
  assert.equal(staleKey, `ip:${sharedIp}`);
});

test('V33-I04-T2: POST /voice-lab/transcribe supports fast calibrated ONNX path via X-Prefer-Calibrated-Onnx and X-Candidates for ADMIN, SPECIALIST, childless PARENT, and Guest while preserving contrast foil safety and default Wave A behavior', async () => {
  let quickCalls = 0;
  let scoreCalls = 0;
  let whisperContrastCalls = 0;
  let lastQuickFormText = '';
  let quickMode: 'TARGET_CORRECT' | 'FOIL_MATCHED' | 'WORD_RAIN_SECOND_CARD' | 'HTTP_404' =
    'TARGET_CORRECT';

  const mockSpeech = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', ch => chunks.push(ch as Buffer));
    req.on('end', () => {
      const bodyStr = Buffer.concat(chunks).toString('utf8');

      if (req.url?.startsWith('/pronunciation/quick')) {
        quickCalls += 1;
        lastQuickFormText = bodyStr;
        if (quickMode === 'HTTP_404') {
          res.writeHead(404, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ code: 'NOT_FOUND', message: 'NOT_FOUND' }));
          return;
        }

        const isFoil = quickMode === 'FOIL_MATCHED';
        const isSecondCard = quickMode === 'WORD_RAIN_SECOND_CARD';
        const matched = isSecondCard ? 'nón' : isFoil ? 'lón lá' : 'nón lá';
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            schemaVersion: 2,
            targetText: matched,
            matchedTarget: matched,
            learnerProfile: 'NORTH_STANDARD',
            overallVerdict: 'CORRECT',
            coachingHint: isFoil
              ? 'Âm đầu n đang nghiêng sang l, mình ngân nhẹ mũi nhé!'
              : 'Phát âm sáng rõ từng tiếng!',
            candidateScores: isSecondCard
              ? [
                  { text: 'nón', acousticScore: -0.14, verdict: 'CORRECT' },
                  { text: 'sông', acousticScore: -3.8, verdict: 'UNCLEAR' },
                ]
              : [
                  {
                    text: 'nón lá',
                    acousticScore: isFoil ? -2.1 : -0.12,
                    verdict: isFoil ? 'CONFUSED' : 'CORRECT',
                  },
                  {
                    text: 'lón lá',
                    acousticScore: isFoil ? -0.16 : -2.2,
                    verdict: isFoil ? 'CORRECT' : 'CONFUSED',
                  },
                ],
            syllables: isSecondCard
              ? [
                  {
                    text: 'nón',
                    initial: { expected: 'n', heard: 'n', gop: -0.09, margin: 1.8, ok: true },
                    rime: { expected: 'on', heard: 'on', gop: -0.08, margin: 1.7, ok: true },
                    tone: { expected: 'sắc', heard: 'sắc', gop: -0.07, margin: 1.9, ok: true },
                    verdict: 'CORRECT',
                    hint: 'Âm đầu n rõ nét!',
                    startMs: 20,
                    endMs: 310,
                  },
                ]
              : [
                  {
                    text: isFoil ? 'lón' : 'nón',
                    initial: {
                      expected: isFoil ? 'l' : 'n',
                      heard: isFoil ? 'l' : 'n',
                      gop: -0.09,
                      margin: 1.5,
                      ok: true,
                    },
                    rime: { expected: 'on', heard: 'on', gop: -0.08, margin: 1.5, ok: true },
                    tone: { expected: 'sắc', heard: 'sắc', gop: -0.07, margin: 1.6, ok: true },
                    verdict: 'CORRECT',
                    hint: 'Rõ nét!',
                    startMs: 20,
                    endMs: 320,
                  },
                  {
                    text: 'lá',
                    initial: { expected: 'l', heard: 'l', gop: -0.08, margin: 1.4, ok: true },
                    rime: { expected: 'a', heard: 'a', gop: -0.07, margin: 1.4, ok: true },
                    tone: { expected: 'sắc', heard: 'sắc', gop: -0.06, margin: 1.5, ok: true },
                    verdict: 'CORRECT',
                    hint: 'Rõ nét!',
                    startMs: 330,
                    endMs: 620,
                  },
                ],
            latencyMs: 24.6,
            modelId: 'wav2vec2-vi-north-pron-v2',
            calibrated: true,
          }),
        );
        return;
      }

      if (req.url?.startsWith('/pronunciation/score')) {
        scoreCalls += 1;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            schemaVersion: 2,
            targetText: 'nón lá',
            learnerProfile: 'NORTH_STANDARD',
            overallVerdict: 'CORRECT',
            coachingHint: 'Phát âm rõ!',
            syllables: [
              {
                text: 'nón',
                initial: { expected: 'n', heard: 'n', gop: -0.1, margin: 1.2, ok: true },
                rime: { expected: 'on', heard: 'on', gop: -0.09, margin: 1.3, ok: true },
                tone: { expected: 'sắc', heard: 'sắc', gop: -0.08, margin: 1.4, ok: true },
                verdict: 'CORRECT',
                hint: 'Rõ!',
                startMs: 20,
                endMs: 310,
              },
              {
                text: 'lá',
                initial: { expected: 'l', heard: 'l', gop: -0.1, margin: 1.2, ok: true },
                rime: { expected: 'a', heard: 'a', gop: -0.09, margin: 1.3, ok: true },
                tone: { expected: 'sắc', heard: 'sắc', gop: -0.08, margin: 1.4, ok: true },
                verdict: 'CORRECT',
                hint: 'Rõ!',
                startMs: 320,
                endMs: 610,
              },
            ],
            latencyMs: 27.1,
            modelId: 'wav2vec2-vi-north-pron-v2',
            calibrated: true,
          }),
        );
        return;
      }

      if (req.url?.startsWith('/v1/contrast-scores')) {
        whisperContrastCalls += 1;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            schemaVersion: 1,
            transcript: 'nón lá',
            recognitionConfidence: null,
            confidenceKind: null,
            calibrated: false,
            candidates: [
              { text: 'nón lá', meanLogProb: -0.18, minTokenProb: 0.85, tokenCount: 2 },
              { text: 'lón lá', meanLogProb: -1.75, minTokenProb: 0.16, tokenCount: 2 },
            ],
            quality: {
              durationSeconds: 0.8,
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
            latencyMs: 68.0,
            rawSignals: {},
          }),
        );
        return;
      }

      res.writeHead(404);
      res.end();
    });
  });

  await new Promise<void>(resolveListen =>
    mockSpeech.listen(0, '127.0.0.1', () => resolveListen()),
  );
  const speechPort = (mockSpeech.address() as AddressInfo).port;
  const prevSpeechUrl = process.env.SPEECH_URL;
  const prevAppEnv = process.env.APP_ENV;
  const prevAllowPublic = process.env.ALLOW_PUBLIC_VOICE_LAB;
  process.env.SPEECH_URL = `http://127.0.0.1:${speechPort}`;

  const jwtSecret = 'v33-voice-lab-role-trial-secret-32chars!';
  const activeUsers = new Map<string, number>([
    ['aaaaaaaa-1111-4111-8111-111111111111', 0], // ADMIN (no childId)
    ['bbbbbbbb-2222-4222-8222-222222222222', 0], // SPECIALIST (no childId)
    ['cccccccc-3333-4333-8333-333333333333', 0], // PARENT (no childId)
    ['dddddddd-4444-4444-8444-444444444444', 0], // CONTENT_EDITOR (no childId)
  ]);

  const adminBearer = issueAccessToken('aaaaaaaa-1111-4111-8111-111111111111', jwtSecret, {
    role: 'ADMIN',
    tokenVersion: 0,
  });
  const specialistBearer = issueAccessToken('bbbbbbbb-2222-4222-8222-222222222222', jwtSecret, {
    role: 'SPECIALIST',
    tokenVersion: 0,
  });
  const parentNoChildBearer = issueAccessToken(
    'cccccccc-3333-4333-8333-333333333333',
    jwtSecret,
    {
      role: 'PARENT',
      tokenVersion: 0,
    },
  );
  const editorBearer = issueAccessToken('dddddddd-4444-4444-8444-444444444444', jwtSecret, {
    role: 'CONTENT_EDITOR',
    tokenVersion: 0,
  });

  const fakePlatform = {
    jwtSecret,
    verifyAuthenticatedActor: async (uid: string, tv?: number) => {
      const expectedTv = activeUsers.get(uid);
      if (expectedTv === undefined || (tv ?? 0) !== expectedTv) {
        throw new ApiError('UNAUTHENTICATED', 401);
      }
      return uid;
    },
  };

  @Module({
    controllers: [ApiController],
    providers: [{ provide: Platform, useValue: fakePlatform }],
  })
  class V33VoiceLabSurfaceModule {}

  const app = await NestFactory.create(V33VoiceLabSurfaceModule, { logger: false });
  configureHttpSurface(app);
  await app.listen(0, '127.0.0.1');
  const apiPort = (app.getHttpServer().address() as AddressInfo).port;
  const apiRoot = `http://127.0.0.1:${apiPort}`;

  try {
    // 1. CORS preflight from local web origin (:3100 -> :4000) allows X-Prefer-Calibrated-Onnx & X-Candidates
    const preflightRes = await fetch(`${apiRoot}/voice-lab/transcribe`, {
      method: 'OPTIONS',
      headers: {
        Origin: 'http://localhost:3100',
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers':
          'authorization,content-type,x-adult-voice-consent,x-candidates,x-prefer-calibrated-onnx,x-target-text',
      },
    });
    assert.ok(
      preflightRes.status === 200 || preflightRes.status === 204,
      `Expected preflight 200/204, got ${preflightRes.status}`,
    );
    const allowHeaders = (
      preflightRes.headers.get('access-control-allow-headers') ?? ''
    ).toLowerCase();
    assert.match(allowHeaders, /x-prefer-calibrated-onnx/);
    assert.match(allowHeaders, /x-candidates/);

    // 2. ADMIN, SPECIALIST, CONTENT_EDITOR, childless PARENT, and Guest all score via ~40ms ONNX path
    //    when X-Prefer-Calibrated-Onnx: 1 is sent (even WITHOUT X-Candidates and even with 5.6s WAV or iOS fMP4)
    process.env.APP_ENV = 'production';
    process.env.ALLOW_PUBLIC_VOICE_LAB = 'true';
    const wav56s = buildPcm16Wav(5.6);
    const iosMp4 = buildIsoMp4AudioStub();

    for (const actor of [
      { label: 'ADMIN (!childId)', bearer: adminBearer, mime: 'audio/mp4;codecs=mp4a.40.2', body: iosMp4 },
      { label: 'SPECIALIST (!childId)', bearer: specialistBearer, mime: 'audio/wav', body: wav56s },
      { label: 'PARENT (!childId)', bearer: parentNoChildBearer, mime: 'audio/mp4', body: iosMp4 },
      { label: 'CONTENT_EDITOR (!childId)', bearer: editorBearer, mime: 'audio/wav', body: wav56s },
      { label: 'Guest', bearer: null, mime: 'audio/mp4;codecs=mp4a.40.2', body: iosMp4 },
    ]) {
      const prevQuick = quickCalls;
      const prevWhisper = whisperContrastCalls;
      quickMode = 'TARGET_CORRECT';

      const headers: Record<string, string> = {
        'Content-Type': actor.mime,
        'X-Adult-Voice-Consent': 'confirmed',
        'X-Target-Text': encodeURIComponent('nón lá'),
        'X-Prefer-Calibrated-Onnx': '1',
      };
      if (actor.bearer) {
        headers.Authorization = `Bearer ${actor.bearer}`;
      }

      const res = await fetch(`${apiRoot}/voice-lab/transcribe`, {
        method: 'POST',
        headers,
        body: new Uint8Array(actor.body),
      });
      assert.equal(res.status, 200, `Expected 200 for ${actor.label}, got ${res.status}`);
      const json = (await res.json()) as Record<string, any>;
      assert.equal(quickCalls, prevQuick + 1, `${actor.label} must use fast ONNX /pronunciation/quick`);
      assert.equal(whisperContrastCalls, prevWhisper, `${actor.label} must skip slow Whisper decode`);
      assert.match(lastQuickFormText, /name="max_duration_seconds"\r\n\r\n12/);
      assert.equal(json.calibrated, true);
      assert.equal(json.overallVerdict, 'CORRECT');
      assert.equal(json.focusVerdict, 'TARGET_HEARD');
      assert.equal(json.matchedSide, 'PRIMARY');
      assert.equal(json.pronunciationScore?.syllables?.length, 2);
    }

    // 3. Under strict production auth (ALLOW_PUBLIC_VOICE_LAB=false), ADMIN & childless PARENT still pass (200)
    process.env.ALLOW_PUBLIC_VOICE_LAB = 'false';
    for (const bearer of [adminBearer, specialistBearer, parentNoChildBearer]) {
      const authRes = await fetch(`${apiRoot}/voice-lab/transcribe`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${bearer}`,
          'Content-Type': 'audio/mp4',
          'X-Adult-Voice-Consent': 'confirmed',
          'X-Target-Text': encodeURIComponent('nón lá'),
          'X-Prefer-Calibrated-Onnx': '1',
        },
        body: new Uint8Array(iosMp4),
      });
      assert.equal(authRes.status, 200);
    }
    const unauthStrictRes = await fetch(`${apiRoot}/voice-lab/transcribe`, {
      method: 'POST',
      headers: {
        'Content-Type': 'audio/mp4',
        'X-Adult-Voice-Consent': 'confirmed',
        'X-Target-Text': encodeURIComponent('nón lá'),
        'X-Prefer-Calibrated-Onnx': '1',
      },
      body: new Uint8Array(iosMp4),
    });
    assert.equal(unauthStrictRes.status, 401);
    process.env.ALLOW_PUBLIC_VOICE_LAB = 'true';

    // 4. Explicit [target, foil] X-Candidates (ASCII-escaped & percent-encoded) never false-praises foil speech!
    quickMode = 'FOIL_MATCHED';
    for (const encodedCandidates of [
      escapeAsciiJsonCandidates(['nón lá', 'lón lá']),
      JSON.stringify(['nón lá', 'lón lá'].map(encodeURIComponent)),
    ]) {
      const foilRes = await fetch(`${apiRoot}/voice-lab/transcribe`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminBearer}`,
          'Content-Type': 'audio/wav',
          'X-Adult-Voice-Consent': 'confirmed',
          'X-Target-Text': encodeURIComponent('nón lá'),
          'X-Contrast-Text': encodeURIComponent('lón lá'),
          'X-Candidates': encodedCandidates,
          'X-Prefer-Calibrated-Onnx': '1',
        },
        body: new Uint8Array(buildPcm16Wav(0.8)),
      });
      assert.equal(foilRes.status, 200);
      const foilJson = (await foilRes.json()) as Record<string, any>;
      assert.equal(foilJson.focusVerdict, 'FOIL_HEARD');
      assert.equal(foilJson.matchedSide, 'CONTRAST');
      assert.equal(foilJson.overallVerdict, 'CONFUSED');
      assert.equal(foilJson.evaluation.targetMatched, false);
      assert.equal(foilJson.evaluation.contrastMatched, true);
    }

    // 5. Multi-card Word Rain X-Candidates (without X-Contrast-Text) still matches any active card in pool
    quickMode = 'WORD_RAIN_SECOND_CARD';
    const rainRes = await fetch(`${apiRoot}/voice-lab/transcribe`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminBearer}`,
        'Content-Type': 'audio/wav',
        'X-Adult-Voice-Consent': 'confirmed',
        'X-Target-Text': encodeURIComponent('sông'),
        'X-Candidates': escapeAsciiJsonCandidates(['sông', 'nón']),
        'X-Prefer-Calibrated-Onnx': '1',
      },
      body: new Uint8Array(buildPcm16Wav(0.7)),
    });
    assert.equal(rainRes.status, 200);
    const rainJson = (await rainRes.json()) as Record<string, any>;
    assert.equal(rainJson.focusVerdict, 'TARGET_HEARD');
    assert.equal(rainJson.matchedTarget, 'nón');
    assert.equal(rainJson.overallVerdict, 'CORRECT');

    // 6. When ONNX /pronunciation/quick returns 404, X-Prefer-Calibrated-Onnx falls back cleanly to Whisper
    quickMode = 'HTTP_404';
    const beforeFallbackWhisper = whisperContrastCalls;
    const fallbackRes = await fetch(`${apiRoot}/voice-lab/transcribe`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminBearer}`,
        'Content-Type': 'audio/wav',
        'X-Adult-Voice-Consent': 'confirmed',
        'X-Target-Text': encodeURIComponent('nón lá'),
        'X-Prefer-Calibrated-Onnx': '1',
      },
      body: new Uint8Array(buildPcm16Wav(0.8)),
    });
    assert.equal(fallbackRes.status, 200);
    assert.equal(whisperContrastCalls, beforeFallbackWhisper + 1);

    // 7. Default request without X-Prefer-Calibrated-Onnx and without X-Candidates preserves Wave A dual path
    quickMode = 'TARGET_CORRECT';
    const beforeDefaultQuick = quickCalls;
    const beforeDefaultWhisper = whisperContrastCalls;
    const beforeDefaultScore = scoreCalls;
    const defaultRes = await fetch(`${apiRoot}/voice-lab/transcribe`, {
      method: 'POST',
      headers: {
        'Content-Type': 'audio/wav',
        'X-Adult-Voice-Consent': 'confirmed',
        'X-Target-Text': encodeURIComponent('nón lá'),
        'X-Contrast-Text': encodeURIComponent('lón lá'),
      },
      body: new Uint8Array(buildPcm16Wav(0.8)),
    });
    assert.equal(defaultRes.status, 200);
    assert.equal(quickCalls, beforeDefaultQuick, 'Default Wave A path must not jump to /pronunciation/quick');
    assert.equal(whisperContrastCalls, beforeDefaultWhisper + 1);
    assert.equal(scoreCalls, beforeDefaultScore + 1);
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

test('V33-I04-T3: VPS Caddyfiles allow self-hosted static .woff2 fonts, blob/data audio media, and microphone=(self) without intercepting /_next/static or /fonts on @api', () => {
  for (const relPath of ['infra/vps/Caddyfile', 'infra/vps/Caddyfile.shared-snippet']) {
    const content = readFileSync(resolve(process.cwd(), relPath), 'utf8');
    assert.match(content, /Permissions-Policy\s+"[^"]*microphone=\(self\)/);
    assert.match(content, /font-src 'self' data:/);
    assert.match(content, /media-src 'self' data: blob:/);
    const apiMatcherLine = content
      .split(/\r?\n/)
      .find(line => line.trim().startsWith('@api path '));
    assert.ok(apiMatcherLine, `Missing @api path matcher in ${relPath}`);
    assert.doesNotMatch(apiMatcherLine, /\/_next\b/);
    assert.doesNotMatch(apiMatcherLine, /\/fonts\b/);
    assert.doesNotMatch(apiMatcherLine, /\.woff2\b/);
  }
});
