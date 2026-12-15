import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { ApiError } from '../src/errors.js';
import { scanLogTextForSensitiveData } from '../src/log-scanner.js';
import { LoginRateLimiter } from '../src/security.js';
import {
  MAX_SPEECH_RESPONSE_BYTES,
  captureWorkerMemorySnapshot,
  createSpeechWorkerProcessor,
  formatWorkerJobTelemetryEvent,
  sanitizeCorrelationIdForTelemetry,
} from '../src/worker.js';

test('V24-API-01: LoginRateLimiter enforces O(1) amortized expired-bucket eviction, hard maxKeys bound, and never evicts active lockouts under 20,000-key spray', () => {
  const t0 = 1_700_000_000_000;

  // 1. Small maxKeys=64 deterministic invariants
  const bounded = new LoginRateLimiter(3, 60_000, 120_000, 64);
  for (let lockedIdx = 0; lockedIdx < 10; lockedIdx += 1) {
    for (let f = 0; f < 3; f += 1) {
      bounded.recordFailure(`locked-${lockedIdx}@speakup.local`, '10.0.0.1', t0);
    }
  }
  assert.equal(bounded.getStats().activeLockouts, 10);

  // Spray 500 single-failure keys -> totalAuthBuckets never exceeds 64, and all 10 lockouts survive
  for (let i = 0; i < 500; i += 1) {
    bounded.recordFailure(`spray-${i}@speakup.local`, '10.0.0.2', t0 + 100);
    assert.ok(bounded.getStats().totalAuthBuckets <= 64);
  }
  assert.equal(bounded.getStats().activeLockouts, 10);
  for (let lockedIdx = 0; lockedIdx < 10; lockedIdx += 1) {
    assert.throws(
      () => bounded.check(`locked-${lockedIdx}@speakup.local`, '10.0.0.1', t0 + 500),
      (err: unknown) => err instanceof ApiError && err.status === 429 && err.code === 'RATE_LIMITED',
    );
  }

  // Advance past windowMs (61s) -> unlocked failure buckets sweep out incrementally in O(1), while 120s lockouts remain
  for (let step = 0; step < 16; step += 1) {
    bounded.check('probe@speakup.local', '10.0.0.9', t0 + 61_000);
  }
  assert.equal(bounded.getStats().failureBuckets, 0);
  assert.equal(bounded.getStats().activeLockouts, 10);

  // Advance past lockDurationMs (121s) -> expired lockouts sweep out incrementally in O(1)
  for (let step = 0; step < 5; step += 1) {
    bounded.check('probe@speakup.local', '10.0.0.9', t0 + 121_000);
  }
  assert.equal(bounded.getStats().activeLockouts, 0);

  // When all maxKeys slots are active lockouts, new failure fails closed with 429 RATE_LIMITED
  const tiny = new LoginRateLimiter(2, 60_000, 120_000, 4);
  for (let k = 0; k < 4; k += 1) {
    tiny.recordFailure(`full-${k}@speakup.local`, '10.0.0.1', t0);
    tiny.recordFailure(`full-${k}@speakup.local`, '10.0.0.1', t0);
  }
  assert.equal(tiny.getStats().activeLockouts, 4);
  assert.throws(
    () => tiny.recordFailure('overflow@speakup.local', '10.0.0.1', t0),
    (err: unknown) => err instanceof ApiError && err.status === 429 && err.code === 'RATE_LIMITED',
  );

  // 2. O(1) throughput proof: 20,000 sprayed keys at default maxKeys=10,000 completes rapidly with hard bound
  const large = new LoginRateLimiter();
  const startHr = performance.now();
  for (let i = 0; i < 20_000; i += 1) {
    large.recordFailure(`LoadTest-${i}@speakup.local`, '198.51.100.7', t0 + i);
  }
  const elapsedMs = performance.now() - startHr;
  assert.equal(large.getStats().totalAuthBuckets, 10_000);
  assert.ok(elapsedMs < 1500, `Expected O(1) 20k failure spray < 1500ms, got ${elapsedMs.toFixed(1)}ms`);
});

test('V24-API-02: LoginRateLimiter.consumeQuota enforces O(1) eviction across mixed 15m/60s windows, pins saturated 429 buckets, and caps quotaWindows <= maxKeys', () => {
  const t0 = 1_700_000_000_000;
  const limiter = new LoginRateLimiter(5, 900_000, 900_000, 32);

  // Insert one 15-minute bucket at the head, followed by 20 short 60-second buckets
  limiter.consumeQuota('password-reset-redeem:10.0.0.1', '10.0.0.1', 5, 15 * 60_000, t0);
  for (let i = 0; i < 20; i += 1) {
    limiter.consumeQuota('pronunciation-quick', `actor-${i}`, 10, 60_000, t0 + 10);
  }
  assert.equal(limiter.getStats().quotaBuckets, 21);

  // At t0 + 65s, the 20 short 60s buckets are expired while the 15m bucket is still active:
  // rotating O(1) sweep evicts the expired 60s buckets without evicting the active 15m bucket!
  for (let step = 0; step < 10; step += 1) {
    limiter.consumeQuota('fresh-probe', `fresh-${step}`, 10, 60_000, t0 + 65_000);
  }
  assert.equal(
    limiter.getStats().quotaBuckets,
    11,
    'Expected 1 active 15m bucket + 10 fresh 60s buckets after sweeping 20 expired 60s buckets',
  );

  // Pin 4 saturated quota buckets (maxRequests = 2) and spray 200 single-hit open keys -> saturated buckets stay throttled
  const satLimiter = new LoginRateLimiter(5, 60_000, 60_000, 16);
  for (let s = 0; s < 4; s += 1) {
    satLimiter.consumeQuota('export', `sat-user-${s}`, 2, 60_000, t0);
    satLimiter.consumeQuota('export', `sat-user-${s}`, 2, 60_000, t0 + 1);
    assert.throws(
      () => satLimiter.consumeQuota('export', `sat-user-${s}`, 2, 60_000, t0 + 2),
      (err: unknown) => err instanceof ApiError && err.status === 429,
    );
  }
  for (let i = 0; i < 200; i += 1) {
    satLimiter.consumeQuota('quick', `transient-${i}`, 90, 60_000, t0 + 5);
    assert.ok(satLimiter.getStats().quotaBuckets <= 16);
  }
  for (let s = 0; s < 4; s += 1) {
    assert.throws(
      () => satLimiter.consumeQuota('export', `sat-user-${s}`, 2, 60_000, t0 + 10),
      (err: unknown) => err instanceof ApiError && err.status === 429,
      `Saturated user sat-user-${s} must remain rate-limited after open-key spray`,
    );
  }
});

test('V24-API-03: Worker correlation-safe memory/timeout telemetry captures stage timings, RSS/heap MiB, MODEL_TIMEOUT & >512 KiB stream bounds with 0 PII leaks', async () => {
  // 1. Correlation sanitizer & memory snapshot unit checks
  assert.equal(sanitizeCorrelationIdForTelemetry('corr-2026_12:abc.01'), 'corr-2026_12:abc.01');
  assert.equal(sanitizeCorrelationIdForTelemetry('parent.real@gmail.com'), undefined);
  assert.equal(sanitizeCorrelationIdForTelemetry('bé đọc nón lá'), undefined);
  assert.equal(sanitizeCorrelationIdForTelemetry(''), undefined);

  const mem = captureWorkerMemorySnapshot(() => ({
    rss: 128 * 1024 * 1024,
    heapTotal: 64 * 1024 * 1024,
    heapUsed: 42.5 * 1024 * 1024,
    external: 4 * 1024 * 1024,
    arrayBuffers: 1 * 1024 * 1024,
  }));
  assert.deepEqual(mem, { rssMb: 128, heapUsedMb: 42.5, heapTotalMb: 64, externalMb: 4 });

  const childId = randomUUID();
  const attemptId = randomUUID();
  const sessionId = randomUUID();
  const secretLeaseToken = 'lease-secret-token-xyz-987654321';
  const sensitiveCanaries = [
    childId,
    attemptId,
    sessionId,
    secretLeaseToken,
    'Bé Minh Khôi',
    'con mèo trắng',
    'parent.real@gmail.com',
  ];

  const directLine = formatWorkerJobTelemetryEvent({
    event: 'worker.job.completed',
    correlationId: 'corr-safe-001',
    stage: 'db',
    durationMs: 84.4,
    effectiveTimeoutMs: 12_000,
    remainingLeaseMs: 79_000,
    audioBytes: 16_044,
    timedOut: false,
    memory: mem,
  });
  assert.deepEqual(scanLogTextForSensitiveData(directLine, sensitiveCanaries), []);
  const parsedDirect = JSON.parse(directLine) as Record<string, unknown>;
  assert.equal(parsedDirect.event, 'worker.job.completed');
  assert.equal(parsedDirect.correlationId, 'corr-safe-001');
  assert.equal(parsedDirect.durationMs, 84);
  assert.equal(parsedDirect.rssMb, 128);
  assert.equal(parsedDirect.heapUsedMb, 42.5);

  // 2. Execute createSpeechWorkerProcessor across completion, MODEL_TIMEOUT, and >512 KiB stream cutoff
  let clockMs = 1_700_000_000_000;
  const telemetryLines: string[] = [];
  const attemptUpdates: Array<Record<string, unknown>> = [];
  let reconciledCount = 0;
  let rejectedInvalidCount = 0;

  let nextFetchBehavior: 'ok' | 'timeout' | 'oversized_stream' | 'invalid_422' = 'ok';

  const makeMockPlatform = (leaseOffsetMs = 60_000) => ({
    bucket: 'speakup-audio-test',
    storage: {
      send: async () => ({
        ContentLength: 8_044,
        Body: {
          transformToByteArray: async () => new Uint8Array(8_044).fill(7),
        },
      }),
    },
    db: {
      practiceAttempt: {
        updateMany: async (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
          attemptUpdates.push(args.data);
          return { count: 1 };
        },
      },
    },
    claim: async () => ({
      id: attemptId,
      sessionId,
      leaseToken: secretLeaseToken,
      leaseUntil: new Date(clockMs + leaseOffsetMs),
      objectKey: `children/${childId}/attempts/${attemptId}.wav`,
      mimeType: 'audio/wav',
    }),
    rejectInvalidAudio: async () => {
      rejectedInvalidCount += 1;
      return true;
    },
    finalize: async () => true,
    reconcileAttemptSession: async () => {
      reconciledCount += 1;
    },
  });

  const mockFetch: typeof fetch = (async () => {
    clockMs += 45;
    if (nextFetchBehavior === 'timeout') {
      const err = new Error('The operation was aborted due to timeout');
      err.name = 'TimeoutError';
      throw err;
    }
    if (nextFetchBehavior === 'invalid_422') {
      return new Response(JSON.stringify({ code: 'SILENT_AUDIO' }), { status: 422 });
    }
    if (nextFetchBehavior === 'oversized_stream') {
      const bigChunk = new Uint8Array(MAX_SPEECH_RESPONSE_BYTES + 1024).fill(65);
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(bigChunk);
          controller.close();
        },
      });
      return new Response(stream, { status: 200 });
    }
    return new Response(
      JSON.stringify({
        schemaVersion: 1,
        transcript: 'con mèo trắng',
        recognitionConfidence: 0.94,
        confidenceKind: 'whisper_avg_logprob_exp',
        quality: {
          durationSeconds: 0.8,
          rms: 0.09,
          clippingRatio: 0,
          speechDetected: true,
          code: 'OK',
        },
        provenance: {
          provider: 'local',
          model: 'phowhisper-small',
          revision: 'v1',
          engine: 'ctranslate2',
          preprocessingVersion: 'v1',
          language: 'vi',
          promptUsed: false,
        },
        latencyMs: 38,
        rawSignals: {},
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  const correlationUuid = randomUUID();
  const jobPayload = {
    schemaVersion: 1 as const,
    attemptId,
    childId,
    dataEpoch: 1,
    correlationId: correlationUuid,
  };

  // 2a. Normal 200 OK completion
  const procOk = createSpeechWorkerProcessor({
    platform: makeMockPlatform(60_000),
    fetchImpl: mockFetch,
    now: () => clockMs,
    memoryUsageFn: () => ({
      rss: 150 * 1024 * 1024,
      heapTotal: 80 * 1024 * 1024,
      heapUsed: 52 * 1024 * 1024,
      external: 3 * 1024 * 1024,
      arrayBuffers: 0,
    }),
    onTelemetry: line => telemetryLines.push(line),
    speechUrl: 'http://127.0.0.1:8001',
  });
  const okRes = await procOk({ data: jobPayload, attemptsMade: 0, opts: { attempts: 2 } });
  assert.deepEqual(okRes, { persisted: true });

  // 2b. Upstream TimeoutError on final retry -> status: TIMED_OUT, MODEL_TIMEOUT telemetry
  nextFetchBehavior = 'timeout';
  await assert.rejects(
    () => procOk({ data: jobPayload, attemptsMade: 1, opts: { attempts: 2 } }),
    /MODEL_TIMEOUT/,
  );
  assert.equal(attemptUpdates.at(-1)?.status, 'TIMED_OUT');
  assert.equal(attemptUpdates.at(-1)?.errorCode, 'MODEL_TIMEOUT');
  assert.equal(reconciledCount, 1);

  // 2c. > 512 KiB streaming response aborts cleanly with SPEECH_UNAVAILABLE
  nextFetchBehavior = 'oversized_stream';
  await assert.rejects(
    () => procOk({ data: jobPayload, attemptsMade: 0, opts: { attempts: 2 } }),
    /SPEECH_UNAVAILABLE/,
  );
  assert.equal(attemptUpdates.at(-1)?.status, 'QUEUED');
  assert.equal(attemptUpdates.at(-1)?.errorCode, 'SPEECH_UNAVAILABLE');

  // 2d. 422 invalid audio records invalid_audio telemetry
  nextFetchBehavior = 'invalid_422';
  const invRes = await procOk({ data: jobPayload, attemptsMade: 0, opts: { attempts: 2 } });
  assert.deepEqual(invRes, { persisted: true });
  assert.equal(rejectedInvalidCount, 1);

  // 3. Every single emitted telemetry line contains correlationId & memory MiB and ZERO sensitive canary leaks
  assert.equal(telemetryLines.length, 4);
  for (const line of telemetryLines) {
    assert.deepEqual(scanLogTextForSensitiveData(line, sensitiveCanaries), []);
    const parsed = JSON.parse(line) as Record<string, unknown>;
    assert.equal(parsed.correlationId, correlationUuid);
    assert.equal(parsed.rssMb, 150);
    assert.equal(parsed.heapUsedMb, 52);
  }
  const timeoutEvent = JSON.parse(telemetryLines[1]!) as Record<string, unknown>;
  assert.equal(timeoutEvent.event, 'worker.job.failed');
  assert.equal(timeoutEvent.timedOut, true);
  assert.equal(timeoutEvent.exhausted, true);
  assert.equal(timeoutEvent.errorCode, 'MODEL_TIMEOUT');
});
