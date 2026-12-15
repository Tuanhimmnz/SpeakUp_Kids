import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import test from 'node:test';
import { Controller, Get, Module, Param, Post, Put } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import jwt from 'jsonwebtoken';
import { evaluateTranscript, SpeechResponse } from '@speakup/contracts';
import { ApiError } from '../src/errors.js';
import { configureHttpSurface, resolveAuthenticatedRateLimitKey } from '../src/http-surface.js';
import { closeServer, DEFAULT_SERVER_DRAIN_TIMEOUT_MS } from '../src/lifecycle.js';
import { FakeTransport } from '../src/mail-service.js';
import {
  createInMemoryOtpAuthDb,
  MAX_CONSUMED_MFA_TOKENS,
  OtpAuthService,
} from '../src/otp-auth-service.js';
import { Platform } from '../src/platform.js';
import { buildProgressReport, type ReportSession } from '../src/progress.js';
import {
  computeTotpCode,
  encryptTotpSecret,
  generateTotpSecret,
  hashPassword,
  issueAccessToken,
} from '../src/security.js';

const TEST_JWT_SECRET = 'v25-test-jwt-secret-key-at-least-32-bytes-long';

@Controller()
class RateLimitAndHeadersProbeController {
  @Get('health')
  health() {
    return { status: 'ok', schemaVersion: 1 };
  }

  @Post('children/:childId/game-voice-turn')
  gameVoiceTurn(@Param('childId') childId: string) {
    return { ok: true, childId };
  }

  @Put('attempts/:attemptId/audio')
  uploadAttemptAudio(@Param('attemptId') attemptId: string) {
    return { ok: true, attemptId };
  }

  @Put('admin/voice-samples/:sampleId/audio')
  uploadVoiceSampleAudio(@Param('sampleId') sampleId: string) {
    return { ok: true, sampleId };
  }
}

function createFakePlatformForHttpSurface() {
  return {
    jwtSecret: TEST_JWT_SECRET,
    isGameVoiceTurnBusy: () => false,
  };
}

@Module({
  controllers: [RateLimitAndHeadersProbeController],
  providers: [{ provide: Platform, useFactory: createFakePlatformForHttpSurface }],
})
class RateLimitProbeModule {}

function extractSixDigitOtp(text: string): string {
  const match = text.match(/Mã OTP:\s*(\d{6})/) ?? text.match(/\b(\d{6})\b/);
  assert.ok(match?.[1], 'Expected 6-digit OTP in email body');
  return match[1];
}

test('V25-API-01: Per-account rate-limit key isolation prevents shared-NAT false-429s across attempt uploads, voice samples, and game voice turns', async () => {
  const userAId = '10000000-0000-4000-8000-000000000001';
  const userBId = '10000000-0000-4000-8000-000000000002';
  const tokenA = issueAccessToken(userAId, TEST_JWT_SECRET, { role: 'PARENT' });
  const tokenB = issueAccessToken(userBId, TEST_JWT_SECRET, { role: 'ADMIN' });

  // Unit check on resolveAuthenticatedRateLimitKey: same NAT IP -> distinct user:<uuid> keys; bad/missing token -> ip:<addr>
  assert.equal(
    resolveAuthenticatedRateLimitKey(
      { headers: { authorization: `Bearer ${tokenA}` }, ip: '203.113.10.25' },
      TEST_JWT_SECRET,
    ),
    `user:${userAId}`,
  );
  assert.equal(
    resolveAuthenticatedRateLimitKey(
      { headers: { authorization: `Bearer ${tokenB}` }, ip: '203.113.10.25' },
      TEST_JWT_SECRET,
    ),
    `user:${userBId}`,
  );
  assert.match(
    resolveAuthenticatedRateLimitKey(
      { headers: { authorization: 'Bearer invalid.jwt.value' }, ip: '203.113.10.25' },
      TEST_JWT_SECRET,
    ),
    /^ip:/,
  );

  const app = await NestFactory.create(RateLimitProbeModule, { logger: false });
  configureHttpSurface(app);
  await app.listen(0, '127.0.0.1');
  try {
    const port = (app.getHttpServer().address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;
    const audioPayload = Buffer.from('RIFF0000WAVEfmt ');

    // User A hits attemptAudioUploadLimiter 60 times -> 61st is 429 RATE_LIMITED
    for (let i = 0; i < 60; i += 1) {
      const res = await fetch(`${base}/v1/attempts/${randomUUID()}/audio`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${tokenA}`,
          'Content-Type': 'audio/wav',
        },
        body: audioPayload,
      });
      assert.equal(res.status, 200);
      await res.arrayBuffer();
    }
    const throttledA = await fetch(`${base}/v1/attempts/${randomUUID()}/audio`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'audio/wav',
      },
      body: audioPayload,
    });
    assert.equal(throttledA.status, 429);
    assert.equal(((await throttledA.json()) as { code: string }).code, 'RATE_LIMITED');

    // User B sharing the EXACT SAME 127.0.0.1 IP is NOT throttled on attempts, voice-samples, or game-voice-turn
    const allowedBAttempt = await fetch(`${base}/v1/attempts/${randomUUID()}/audio`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${tokenB}`,
        'Content-Type': 'audio/wav',
      },
      body: audioPayload,
    });
    assert.equal(allowedBAttempt.status, 200);

    // Exhaust voiceSampleAudioUploadLimiter (60/min) for User A while User B still succeeds
    for (let i = 0; i < 60; i += 1) {
      const res = await fetch(`${base}/v1/admin/voice-samples/${randomUUID()}/audio`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${tokenA}`,
          'Content-Type': 'audio/wav',
        },
        body: audioPayload,
      });
      assert.equal(res.status, 200);
      await res.arrayBuffer();
    }
    const throttledSampleA = await fetch(`${base}/v1/admin/voice-samples/${randomUUID()}/audio`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'audio/wav',
      },
      body: audioPayload,
    });
    assert.equal(throttledSampleA.status, 429);

    const allowedBSample = await fetch(`${base}/v1/admin/voice-samples/${randomUUID()}/audio`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${tokenB}`,
        'Content-Type': 'audio/wav',
      },
      body: audioPayload,
    });
    assert.equal(allowedBSample.status, 200);

    const allowedBGameTurn = await fetch(`${base}/v1/children/${randomUUID()}/game-voice-turn`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenB}`,
        'Content-Type': 'audio/wav',
      },
      body: audioPayload,
    });
    assert.equal(allowedBGameTurn.status, 201);
  } finally {
    await app.close();
  }
});

test('V25-API-02 & V25-API-03: Defensive headers, :3100/:3000 CORS compatibility, weak ETag 304, and bounded FileHandle Range 206/416 streaming', async () => {
  const app = await NestFactory.create(RateLimitProbeModule, { logger: false });
  configureHttpSurface(app);
  await app.listen(0, '127.0.0.1');
  try {
    const port = (app.getHttpServer().address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}`;

    // 1. JSON API defensive headers + CORS from :3100
    const healthRes = await fetch(`${base}/v1/health`, {
      headers: { Origin: 'http://localhost:3100' },
    });
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(healthRes.headers.get('x-frame-options'), 'DENY');
    assert.equal(
      healthRes.headers.get('permissions-policy'),
      'camera=(), microphone=(), geolocation=()',
    );
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(healthRes.headers.get('access-control-allow-origin'), 'http://localhost:3100');

    // 2. Public WAV ETag + If-None-Match 304 + cross-origin <audio>/<img> headers
    const diskWav = await readFile(resolve('apps/web/public/audio/curated-vi/la.wav'));
    const headRes = await fetch(`${base}/audio/curated-vi/la.wav`, {
      method: 'HEAD',
      headers: { Origin: 'http://localhost:3100' },
    });
    assert.equal(headRes.status, 200);
    const etag = headRes.headers.get('etag');
    assert.ok(etag && etag.startsWith('W/"'), `Expected weak ETag header, received ${etag}`);
    assert.equal(headRes.headers.get('accept-ranges'), 'bytes');
    assert.equal(headRes.headers.get('cross-origin-resource-policy'), 'cross-origin');
    assert.equal(headRes.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(headRes.headers.get('x-frame-options'), 'DENY');
    assert.equal(Number(headRes.headers.get('content-length')), diskWav.byteLength);

    const notModifiedGet = await fetch(`${base}/audio/curated-vi/la.wav`, {
      headers: { 'If-None-Match': etag },
    });
    assert.equal(notModifiedGet.status, 304);
    assert.equal((await notModifiedGet.arrayBuffer()).byteLength, 0);

    const notModifiedWildcard = await fetch(`${base}/audio/curated-vi/la.wav`, {
      method: 'HEAD',
      headers: { 'If-None-Match': '*' },
    });
    assert.equal(notModifiedWildcard.status, 304);

    // 3. Bounded FileHandle.read slice exact byte verification (middle slice + open-ended slice + suffix slice + 416)
    const sliceRes = await fetch(`${base}/audio/curated-vi/la.wav`, {
      headers: { Range: 'bytes=44-171' },
    });
    assert.equal(sliceRes.status, 206);
    assert.equal(sliceRes.headers.get('content-range'), `bytes 44-171/${diskWav.byteLength}`);
    const sliceBytes = Buffer.from(await sliceRes.arrayBuffer());
    assert.equal(sliceBytes.byteLength, 128);
    assert.equal(sliceBytes.equals(diskWav.subarray(44, 172)), true);

    const openEndStart = Math.max(0, diskWav.byteLength - 200);
    const openEndRes = await fetch(`${base}/audio/curated-vi/la.wav`, {
      headers: { Range: `bytes=${openEndStart}-` },
    });
    assert.equal(openEndRes.status, 206);
    const openEndBytes = Buffer.from(await openEndRes.arrayBuffer());
    assert.equal(openEndBytes.equals(diskWav.subarray(openEndStart)), true);

    const headRangeRes = await fetch(`${base}/audio/curated-vi/la.wav`, {
      method: 'HEAD',
      headers: { Range: 'bytes=0-99' },
    });
    assert.equal(headRangeRes.status, 206);
    assert.equal(headRangeRes.headers.get('content-length'), '100');

    const invalidZeroSuffix = await fetch(`${base}/audio/curated-vi/la.wav`, {
      headers: { Range: 'bytes=-0' },
    });
    assert.equal(invalidZeroSuffix.status, 416);
    assert.equal(invalidZeroSuffix.headers.get('content-range'), `bytes */${diskWav.byteLength}`);
  } finally {
    await app.close();
  }
});

test('V25-API-04: Single-pass O(N) buildProgressReport preserves 100% deterministic tie-break parity and scales to 1,000 sessions swiftly', () => {
  const window14 = {
    from: '2026-10-01',
    to: '2026-10-15',
    startUtc: '2026-09-30T17:00:00.000Z',
    endUtc: '2026-10-14T17:00:00.000Z',
    timeZone: 'Asia/Ho_Chi_Minh',
    days: 14,
    cohort: 'sessions-started-in-window' as const,
    dataEpoch: 1,
  };
  const generatedAt = new Date('2026-10-15T00:00:00.000Z');
  const makeSpeech = (transcript: string) =>
    SpeechResponse.parse({
      schemaVersion: 1,
      transcript,
      recognitionConfidence: null,
      confidenceKind: null,
      quality: {
        durationSeconds: 1.5,
        rms: 0.11,
        clippingRatio: 0,
        speechDetected: true,
        code: 'OK',
      },
      provenance: {
        provider: 'fake-unit-test',
        model: 'fake',
        revision: 'test',
        engine: 'fake',
        preprocessingVersion: 'test',
        language: 'vi',
        promptUsed: false,
      },
      latencyMs: 12,
      rawSignals: {},
    });

  // 1. Tie-break determinism when two attempts in one session have the exact same timestamp
  const tieSnapshot = {
    id: '00000000-0000-4000-8000-000000000101',
    title: 'Nón lá',
    targetText: 'nón lá',
    acceptedAnswers: ['nón lá'],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    version: 1,
    maxAttempts: 5,
    modelAudio: '/audio/curated-vi/non-la.wav',
    promptImage: '/cat.svg',
  };
  const sameTs = new Date('2026-10-05T08:00:00.000Z');
  const tieSession: ReportSession = {
    id: '00000000-0000-4000-8000-000000000201',
    state: 'COMPLETED',
    createdAt: sameTs,
    snapshot: tieSnapshot,
    attempts: [
      // Out-of-order IDs at identical timestamp: "000...00b" (NOT_MATCHED) vs "000...00a" (TARGET_MATCHED)
      {
        id: '00000000-0000-4000-8000-00000000000b',
        status: 'COMPLETED',
        createdAt: sameTs,
        evaluation: evaluateTranscript({
          transcript: 'lón lá',
          acceptedAnswers: ['nón lá'],
          recognitionConfidence: null,
        }),
        speech: makeSpeech('lón lá'),
        reviews: [{ revision: 1, decision: 'NOT_MATCHED' }],
      },
      {
        id: '00000000-0000-4000-8000-00000000000a',
        status: 'COMPLETED',
        createdAt: sameTs,
        evaluation: evaluateTranscript({
          transcript: 'nón lá',
          acceptedAnswers: ['nón lá'],
          recognitionConfidence: null,
        }),
        speech: makeSpeech('nón lá'),
        reviews: [],
      },
    ],
  };
  const tieReport = buildProgressReport([tieSession], window14, generatedAt);
  // Attempt "000...00a" sorts before "000...00b", so firstAttemptMatch MUST be 1/1!
  assert.deepEqual(tieReport.metrics.firstAttemptMatch, {
    numerator: 1,
    denominator: 1,
    value: 1,
  });

  // 2. 1,000-session (2,500-attempt) scale benchmark
  const exercises = Array.from({ length: 20 }, (_, idx) => ({
    id: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, '0')}`,
    title: `Bài luyện ${idx + 1}`,
    targetText: idx % 2 === 0 ? 'nón lá' : 'con cá',
    acceptedAnswers: [idx % 2 === 0 ? 'nón lá' : 'con cá'],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    version: 1,
    maxAttempts: 5,
    modelAudio: '/audio/curated-vi/la.wav',
    promptImage: '/cat.svg',
  }));
  const matchedSpeechEven = makeSpeech('nón lá');
  const matchedSpeechOdd = makeSpeech('con cá');
  const matchedEvalEven = evaluateTranscript({
    transcript: 'nón lá',
    acceptedAnswers: ['nón lá'],
    recognitionConfidence: null,
  });
  const matchedEvalOdd = evaluateTranscript({
    transcript: 'con cá',
    acceptedAnswers: ['con cá'],
    recognitionConfidence: null,
  });
  const missedEval = evaluateTranscript({
    transcript: 'khác âm',
    acceptedAnswers: ['nón lá'],
    recognitionConfidence: null,
  });

  const baseMs = Date.parse('2026-10-01T01:00:00.000Z');
  const sessions1000: ReportSession[] = Array.from({ length: 1_000 }, (_, sIdx) => {
    const ex = exercises[sIdx % exercises.length]!;
    const dayOffsetMs = (sIdx % 14) * 86_400_000 + (sIdx % 60) * 1_000;
    const sessionCreated = new Date(baseMs + dayOffsetMs);
    const isEven = sIdx % 2 === 0;
    const attemptsCount = sIdx % 2 === 0 ? 3 : 2;
    return {
      id: `20000000-0000-4000-8000-${String(sIdx + 1).padStart(12, '0')}`,
      state: sIdx % 10 === 0 ? 'CANCELLED' : 'COMPLETED',
      createdAt: sessionCreated,
      snapshot: ex,
      attempts: Array.from({ length: attemptsCount }, (__, aIdx) => {
        const isFirstMiss = aIdx === 0 && sIdx % 5 === 0;
        return {
          id: `30000000-0000-4000-8000-${String(sIdx * 10 + aIdx + 1).padStart(12, '0')}`,
          status: 'COMPLETED',
          createdAt: new Date(sessionCreated.getTime() + aIdx * 500),
          evaluation: isFirstMiss ? missedEval : isEven ? matchedEvalEven : matchedEvalOdd,
          speech: isEven ? matchedSpeechEven : matchedSpeechOdd,
          reviews: isFirstMiss ? [{ revision: 1, decision: 'NOT_MATCHED' }] : [],
        };
      }),
    };
  });

  const t0 = performance.now();
  const largeReport = buildProgressReport(sessions1000, window14, generatedAt, {
    exerciseIds: [exercises[0]!.id, exercises[1]!.id],
    targetSessionsPerWeek: 7,
  });
  const elapsedMs = performance.now() - t0;

  assert.equal(largeReport.totals.sessions, 1_000);
  assert.equal(largeReport.totals.observedAttempts, 2_500);
  assert.equal(largeReport.totals.eligibleObservations, 2_500);
  assert.equal(largeReport.targets.length, 20);
  assert.equal(largeReport.daily.length, 14);
  assert.equal(largeReport.history.length, 100);
  assert.ok(
    elapsedMs < 600,
    `Expected single-pass O(N) buildProgressReport on 1,000 sessions in < 600ms, took ${elapsedMs.toFixed(1)}ms`,
  );
});

test('V25-API-05: OtpAuthService caps consumedMfaTokens (default 10,000), sweeps expired first, evicts oldest FIFO, and blocks MFA replay on TOTP and Email-OTP', async () => {
  assert.equal(MAX_CONSUMED_MFA_TOKENS, 10_000);

  const db = createInMemoryOtpAuthDb();
  const fakeTransport = new FakeTransport();
  let clockMs = Date.parse('2026-11-01T08:00:00.000Z');
  const authService = new OtpAuthService({
    db,
    transport: fakeTransport,
    jwtSecret: TEST_JWT_SECRET,
    otpHmacSecret: 'v25-test-otp-hmac-secret-at-least-32-chars',
    maxConsumedMfaTokens: 4,
    cooldownSeconds: 1,
    hourlyLimit: 100,
    ipHourlyLimit: 100,
    now: () => new Date(clockMs),
  });
  assert.equal(authService.maxConsumedMfaTokens, 4);

  const defaultCapService = new OtpAuthService({
    db,
    transport: fakeTransport,
    jwtSecret: TEST_JWT_SECRET,
  });
  assert.equal(defaultCapService.maxConsumedMfaTokens, 10_000);

  const password = 'MatKhauManh#2026!AnToan';
  const passwordHash = hashPassword(password);
  const totpSecret = generateTotpSecret();
  const totpUser = await db.user.create({
    data: {
      email: 'totp.parent.v25@speakup.vn',
      passwordHash,
      role: 'PARENT',
      status: 'ACTIVE',
      emailVerifiedAt: new Date(clockMs),
      emailOtpEnabled: false,
      totpEnabled: true,
      totpSecretEnc: encryptTotpSecret(totpSecret, TEST_JWT_SECRET),
    },
  });
  const emailMfaUser = await db.user.create({
    data: {
      email: 'email.admin.v25@speakup.vn',
      passwordHash,
      role: 'ADMIN',
      status: 'ACTIVE',
      emailVerifiedAt: new Date(clockMs),
      emailOtpEnabled: true,
      totpEnabled: false,
    },
  });

  // 1. Consume 3 TOTP MFA tokens and verify immediate replay rejection
  let firstTotpPendingToken = '';
  for (let i = 0; i < 3; i += 1) {
    clockMs += 2_000;
    const step1 = await authService.loginWithOtpPolicy(
      totpUser.email,
      password,
      '10.25.0.1',
      'Totp-Browser',
    );
    assert.equal(step1.status, 'MFA_REQUIRED');
    if (i === 0) firstTotpPendingToken = step1.mfaPendingToken;
    const code = computeTotpCode(totpSecret, clockMs);
    const verified = await authService.verifyLoginOtp(
      step1.mfaPendingToken,
      code,
      'Totp-Browser',
    );
    assert.equal(verified.status, 'AUTHENTICATED');
  }
  assert.equal(authService.getConsumedMfaTokenCount(), 3);

  // Replay of consumed TOTP mfaPendingToken must fail 401
  await assert.rejects(
    () =>
      authService.verifyLoginOtp(
        firstTotpPendingToken,
        computeTotpCode(totpSecret, clockMs),
        'Totp-Browser',
      ),
    (err: unknown) =>
      err instanceof ApiError && err.code === 'MFA_TOKEN_INVALID_OR_EXPIRED' && err.status === 401,
  );

  // 2. Consume 3 Email-OTP MFA tokens within the same 5-minute window -> cap stays strictly <= 4 via FIFO eviction!
  let latestEmailMfaToken = '';
  let latestEmailOtp = '';
  for (let i = 0; i < 3; i += 1) {
    clockMs += 2_000;
    const step1 = await authService.loginWithOtpPolicy(
      emailMfaUser.email,
      password,
      '10.25.0.2',
      'Email-Browser',
    );
    assert.equal(step1.status, 'MFA_REQUIRED');
    const otp = extractSixDigitOtp(fakeTransport.lastMessage()!.text);
    const verified = await authService.verifyLoginOtp(
      step1.mfaPendingToken,
      otp,
      'Email-Browser',
    );
    assert.equal(verified.status, 'AUTHENTICATED');
    latestEmailMfaToken = step1.mfaPendingToken;
    latestEmailOtp = otp;
    assert.ok(
      authService.getConsumedMfaTokenCount() <= 4,
      `Expected consumedMfaTokens <= 4, got ${authService.getConsumedMfaTokenCount()}`,
    );
  }
  assert.equal(authService.getConsumedMfaTokenCount(), 4);

  // Most recent Email-OTP mfaPendingToken is still retained in the bounded set -> replay blocked 401
  await assert.rejects(
    () => authService.verifyLoginOtp(latestEmailMfaToken, latestEmailOtp, 'Email-Browser'),
    (err: unknown) =>
      err instanceof ApiError && err.code === 'MFA_TOKEN_INVALID_OR_EXPIRED' && err.status === 401,
  );

  // 3. Advance past expiry (> 365s) and verify expired tokens are swept before inserting new one
  clockMs += 400_000;
  const afterExpiryStep1 = await authService.loginWithOtpPolicy(
    totpUser.email,
    password,
    '10.25.0.1',
    'Totp-Browser',
  );
  assert.equal(afterExpiryStep1.status, 'MFA_REQUIRED');
  await authService.verifyLoginOtp(
    afterExpiryStep1.mfaPendingToken,
    computeTotpCode(totpSecret, clockMs),
    'Totp-Browser',
  );
  assert.equal(authService.getConsumedMfaTokenCount(), 1);

  //Verify JWT signature helper wasn't altered
  assert.ok(jwt.decode(afterExpiryStep1.mfaPendingToken));
});

test('V25-API-06: closeServer drains idle sockets immediately and enforces bounded drain timeout on stalled connections', async () => {
  assert.equal(DEFAULT_SERVER_DRAIN_TIMEOUT_MS, 5_000);
  assert.deepEqual(await closeServer(null), { timedOut: false });

  // 1. Clean drain on normal server
  let idleClosedCalls = 0;
  const cleanServer = createServer((_req, res) => {
    res.writeHead(200);
    res.end('ok');
  });
  const origCloseIdle = cleanServer.closeIdleConnections.bind(cleanServer);
  cleanServer.closeIdleConnections = () => {
    idleClosedCalls += 1;
    origCloseIdle();
  };
  await new Promise<void>(r => cleanServer.listen(0, '127.0.0.1', () => r()));
  const cleanResult = await closeServer(cleanServer, 500);
  assert.deepEqual(cleanResult, { timedOut: false });
  assert.ok(idleClosedCalls >= 1);
  // Idempotent second call
  assert.deepEqual(await closeServer(cleanServer, 500), { timedOut: false });

  // 2. Bounded drain timeout when an in-flight response hangs indefinitely
  let requestArrived!: () => void;
  const arrivedPromise = new Promise<void>(r => {
    requestArrived = r;
  });
  const stalledServer = createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.write('partial...');
    requestArrived();
    // Intentionally never call res.end() to simulate stalled upstream stream
  });
  await new Promise<void>(r => stalledServer.listen(0, '127.0.0.1', () => r()));
  const stalledPort = (stalledServer.address() as AddressInfo).port;

  const clientReq = httpRequest(`http://127.0.0.1:${stalledPort}/hang`);
  clientReq.on('error', () => {
    // Expected socket reset when closeAllConnections fires
  });
  clientReq.end();
  await arrivedPromise;

  const t0 = performance.now();
  const stalledResult = await closeServer(stalledServer, { drainTimeoutMs: 80 });
  const elapsed = performance.now() - t0;
  assert.equal(stalledResult.timedOut, true);
  assert.ok(elapsed < 1_000, `Expected bounded drain < 1000ms, took ${elapsed.toFixed(1)}ms`);
  clientReq.destroy();
});

test('V25-WEB-07: AdminConsole exports formula-injection-safe UTF-8 BOM CSV without raw PII, filters missing media, and renders compact CONTENT_EDITOR banner', async () => {
  const adminConsoleModuleUrl = new URL(
    '../../web/app/_ui/admin-console.tsx',
    import.meta.url,
  ).href;
  const reactModuleName = 'react';
  const reactDomServerModuleName = 'react-dom/server';

  const adminMod = (await import(adminConsoleModuleUrl)) as Record<string, any>;
  const ReactMod = (await import(reactModuleName)) as { default: { createElement: (...args: any[]) => any } };
  const ReactDomServer = (await import(reactDomServerModuleName)) as {
    renderToStaticMarkup: (el: any) => string;
  };

  // 1. Formula-injection-safe CSV escaping & UTF-8 BOM & PII masking
  assert.equal(adminMod.UTF8_CSV_BOM, '\uFEFF');
  for (const dangerous of [
    '=CMD("calc")',
    '+SUM(A1:A2)',
    '-2+3+cmd',
    '@IMPORTXML("http://evil")',
    '\t=1+1',
    '\r=1+1',
    '  =HYPERLINK("http://evil")',
  ]) {
    const escaped = adminMod.escapeCsvFormulaSafeCell(dangerous) as string;
    assert.equal(
      escaped.startsWith('"\''),
      true,
      `Formula payload ${JSON.stringify(dangerous)} must be neutralized with leading single quote inside quotes, got ${escaped}`,
    );
  }

  const emailCsv = adminMod.buildMaskedEmailLogsCsv([
    {
      id: '20000000-0000-4000-8000-000000000001',
      purpose: 'LOGIN_2FA',
      recipientMasked: 'phuhuynh.that@gmail.com',
      status: 'SENT',
      errorCode: '=BAD_FORMULA',
      attempt: 1,
      createdAt: '2026-11-01T00:00:00.000Z',
      sentAt: '2026-11-01T00:00:01.000Z',
    },
  ]) as string;
  assert.equal(emailCsv.startsWith('\uFEFF'), true);
  assert.equal(emailCsv.includes('phuhuynh.that@gmail.com'), false);
  assert.equal(emailCsv.includes('ph***@gmail.com'), true);
  assert.equal(emailCsv.includes('"\'=BAD_FORMULA"'), true);

  const auditCsv = adminMod.buildMaskedAuditEventsCsv([
    {
      id: '30000000-0000-4000-8000-000000000099',
      actorId: '99999999-1111-4000-8000-abcdef123456',
      action: 'USER_ROLE_CHANGED',
      targetType: 'User',
      targetId: '88888888-2222-4000-8000-fedcba654321',
      reason: '@SUM(1,2) đổi quyền cho nguyenvana@school.edu.vn',
      createdAt: '2026-11-01T00:00:00.000Z',
    },
  ]) as string;
  assert.equal(auditCsv.startsWith('\uFEFF'), true);
  assert.equal(auditCsv.includes('nguyenvana@school.edu.vn'), false);
  assert.equal(auditCsv.includes('ng***@school.edu.vn'), true);
  assert.equal(auditCsv.includes('fedcba654321'), false);
  assert.equal(auditCsv.includes('99999999-1111'), false);
  assert.equal(auditCsv.includes('"\'@SUM(1,2)'), true);

  // 2. filterQueueMissingMedia
  const validItem = {
    id: '40000000-0000-4000-8000-000000000001',
    title: 'Nón lá',
    targetText: 'nón lá',
    topic: 'đồ vật',
    interactionMode: 'LISTEN_REPEAT',
    approvalTier: 'VALIDATED',
    status: 'DRAFT',
    promptImage: '/assets/4d/island-stage3-words-4d.png',
    modelAudio: '/audio/curated-vi/non-la.wav',
    mediaSource: 'HUMAN_RECORDED',
    mediaLicense: 'CC0-1.0',
    approvable: true,
    approvalBlockReason: null,
    reviewedById: null,
  };
  const missingAudioItem = {
    ...validItem,
    id: '40000000-0000-4000-8000-000000000002',
    title: 'Con mèo thiếu âm',
    modelAudio: null,
    approvable: false,
    approvalBlockReason: 'Thiếu tệp âm thanh mẫu',
  };
  assert.equal(adminMod.filterQueueMissingMedia([validItem, missingAudioItem], false).length, 2);
  const onlyMissing = adminMod.filterQueueMissingMedia([validItem, missingAudioItem], true);
  assert.equal(onlyMissing.length, 1);
  assert.equal(onlyMissing[0].id, missingAudioItem.id);

  // 3. SSR markup check for CONTENT_EDITOR vs ADMIN
  const baseProps = {
    busy: false,
    contentQueue: [validItem, missingAudioItem],
    contentTotalCount: 2,
    sampleBatches: [],
    adminExercises: [],
    emailLogs: [
      {
        id: '20000000-0000-4000-8000-000000000001',
        purpose: 'LOGIN_2FA',
        recipientMasked: 'ph***@gmail.com',
        status: 'SENT',
        errorCode: null,
        attempt: 1,
        createdAt: '2026-11-01T00:00:00.000Z',
        sentAt: '2026-11-01T00:00:01.000Z',
      },
    ],
    adminUsers: [],
    opsMetrics: null,
    auditEvents: [
      {
        id: '30000000-0000-4000-8000-000000000099',
        actorId: null,
        action: 'EXERCISE_BULK_STATUS',
        targetType: 'Exercise',
        targetId: '88888888-2222-4000-8000-fedcba654321',
        reason: 'Kiểm duyệt lô mẫu',
        createdAt: '2026-11-01T00:00:00.000Z',
      },
    ],
    onFilterQueue: () => {},
    onDecideContentItem: () => {},
    onBulkDecideContentItems: () => {},
    onSubmitSampleBatch: () => {},
    onChangeExerciseStatus: () => {},
    onCreateAdminExercise: () => {},
  };

  const editorHtml = ReactDomServer.renderToStaticMarkup(
    ReactMod.default.createElement(adminMod.AdminConsole, {
      ...baseProps,
      userRole: 'CONTENT_EDITOR',
    }),
  );
  assert.equal(editorHtml.includes('data-testid="admin.filter-missing-media"'), true);
  assert.equal(editorHtml.includes('Chỉ bài thiếu tranh / âm thanh (1)'), true);
  assert.equal(editorHtml.includes('data-testid="admin.editor-readonly-banner"'), true);
  assert.equal(editorHtml.includes(`studio.item.approve.${validItem.id}`), false);
  assert.equal(editorHtml.includes(`studio.item.reject.${validItem.id}`), false);

  const adminHtml = ReactDomServer.renderToStaticMarkup(
    ReactMod.default.createElement(adminMod.AdminConsole, {
      ...baseProps,
      userRole: 'ADMIN',
      showFullFlow: true,
    }),
  );
  assert.equal(adminHtml.includes('data-testid="admin.filter-missing-media"'), true);
  assert.equal(adminHtml.includes('data-testid="admin.editor-readonly-banner"'), false);
  assert.equal(adminHtml.includes(`studio.item.approve.${validItem.id}`), true);
  assert.equal(adminHtml.includes('data-testid="admin.email-logs.export-csv"'), true);
  assert.equal(adminHtml.includes('data-testid="admin.audit-events.export-csv"'), true);
  assert.equal(/\p{Extended_Pictographic}/u.test(adminHtml), false);
});
