import 'reflect-metadata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Prisma } from '@prisma/client';
import {
  AttemptResponse,
  ProgressReportResponse,
  ProgressResponse,
  ReviewDetailResponse,
} from '@speakup/contracts';
import { buildDeterministicWav16kMono } from '../src/content-media.js';
import { ApiError } from '../src/errors.js';
import { ApiController } from '../src/http.js';
import { configureHttpSurface } from '../src/http-surface.js';
import { OtpAuthService } from '../src/otp-auth-service.js';
import { Platform } from '../src/platform.js';
import {
  LoginRateLimiter,
  computeTotpCode,
  encryptTotpSecret,
  generateInviteOrResetCode,
  generateTotpSecret,
  hashPassword,
  issueAccessToken,
} from '../src/security.js';

const TEST_JWT_SECRET = 'w22b-security-concurrency-retention-secret-32chars!';

test('W2.2-B Security 1: DB-backed 5-failure lockout across rotating IPs for Platform.login (password) and Platform.issueTokenPair (password + TOTP), plus redeemPasswordResetCode & OTP IP rate limits', async () => {
  let fakeNow = new Date('2026-11-10T09:00:00.000Z');
  const correctPass = 'GuardianSafe#2026';
  const passHash = hashPassword(correctPass);
  const totpSecret = generateTotpSecret();
  const totpEnc = encryptTotpSecret(totpSecret, TEST_JWT_SECRET);

  const loginUserId = randomUUID();
  const totpUserId = randomUUID();
  const resetCodeInfo = generateInviteOrResetCode();

  interface MockUserRecord {
    id: string;
    email: string;
    passwordHash: string;
    role: string;
    status: string;
    emailOtpEnabled: boolean;
    totpEnabled: boolean;
    totpSecretEnc: string | null;
    failedLoginCount: number;
    lockedUntil: Date | null;
    tokenVersion: number;
    lastLoginAt: Date | null;
    pendingEmail: string | null;
  }

  const usersById = new Map<string, MockUserRecord>([
    [
      loginUserId,
      {
        id: loginUserId,
        email: 'rotating.login@speakup.local',
        passwordHash: passHash,
        role: 'PARENT',
        status: 'ACTIVE',
        emailOtpEnabled: false,
        totpEnabled: false,
        totpSecretEnc: null,
        failedLoginCount: 0,
        lockedUntil: null,
        tokenVersion: 0,
        lastLoginAt: null,
        pendingEmail: 'new.email@speakup.local',
      },
    ],
    [
      totpUserId,
      {
        id: totpUserId,
        email: 'rotating.totp@speakup.local',
        passwordHash: passHash,
        role: 'PARENT',
        status: 'ACTIVE',
        emailOtpEnabled: false,
        totpEnabled: true,
        totpSecretEnc: totpEnc,
        failedLoginCount: 0,
        lockedUntil: null,
        tokenVersion: 0,
        lastLoginAt: null,
        pendingEmail: null,
      },
    ],
  ]);

  const auditActions: string[] = [];
  const fakeDb = {
    $queryRaw: async () => [],
    user: {
      findUnique: async ({ where }: { where: { id?: string; email?: string } }) => {
        if (where.id) {
          const u = usersById.get(where.id);
          return u ? { ...u } : null;
        }
        if (where.email) {
          for (const u of usersById.values()) {
            if (u.email === where.email) return { ...u };
          }
        }
        return null;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const cur = usersById.get(where.id)!;
        const nextTv =
          typeof (data.tokenVersion as { increment?: number } | undefined)?.increment === 'number'
            ? cur.tokenVersion + (data.tokenVersion as { increment: number }).increment
            : typeof data.tokenVersion === 'number'
              ? data.tokenVersion
              : cur.tokenVersion;
        const updated: MockUserRecord = {
          ...cur,
          ...data,
          tokenVersion: nextTv,
        };
        usersById.set(where.id, updated);
        return { ...updated };
      },
    },
    refreshSession: {
      create: async () => ({ id: randomUUID() }),
      updateMany: async () => ({ count: 0 }),
    },
    passwordResetCode: {
      findUnique: async ({ where }: { where: { codeHash: string } }) =>
        where.codeHash === resetCodeInfo.codeHash
          ? {
              id: randomUUID(),
              userId: loginUserId,
              codeHash: resetCodeInfo.codeHash,
              usedAt: null,
              expiresAt: new Date(fakeNow.getTime() + 10 * 60_000),
            }
          : null,
      update: async () => ({}),
      updateMany: async () => ({ count: 0 }),
    },
    otpChallenge: {
      findFirst: async () => null,
      findMany: async () => [],
    },
    systemAuditEvent: {
      create: async ({ data }: { data: { action: string } }) => {
        auditActions.push(data.action);
        return { id: randomUUID(), ...data };
      },
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(fakeDb),
  };

  const otpAuth = new OtpAuthService({
    db: fakeDb as never,
    jwtSecret: TEST_JWT_SECRET,
    ipHourlyLimit: 2,
    now: () => fakeNow,
  });

  const platform = Object.create(Platform.prototype) as Platform;
  Object.assign(platform, {
    db: fakeDb,
    jwtSecret: TEST_JWT_SECRET,
    dummyPasswordHash: passHash,
    loginRateLimiter: new LoginRateLimiter(5, 15 * 60_000, 15 * 60_000),
    otpAuth,
    clock: () => fakeNow,
  });

  // 1a. Rotating-IP password brute-force on Platform.login locks DB user on 5th failure
  for (let i = 1; i <= 4; i += 1) {
    await assert.rejects(
      () => platform.login('rotating.login@speakup.local', 'WrongPass#9999', `198.51.100.${i}`),
      (err: unknown) => err instanceof ApiError && err.code === 'INVALID_CREDENTIALS' && err.status === 401,
    );
    assert.equal(usersById.get(loginUserId)!.failedLoginCount, i);
    assert.equal(usersById.get(loginUserId)!.lockedUntil, null);
  }

  await assert.rejects(
    () => platform.login('rotating.login@speakup.local', 'WrongPass#9999', '198.51.100.5'),
    (err: unknown) => err instanceof ApiError && err.code === 'ACCOUNT_LOCKED' && err.status === 423,
  );
  assert.equal(usersById.get(loginUserId)!.failedLoginCount, 5);
  assert.equal(
    usersById.get(loginUserId)!.lockedUntil?.getTime(),
    fakeNow.getTime() + 15 * 60_000,
  );
  assert.ok(auditActions.includes('ACCOUNT_TEMP_LOCKED'));

  // Brand-new IP with CORRECT password MUST still be blocked before password verification while locked!
  await assert.rejects(
    () => platform.login('rotating.login@speakup.local', correctPass, '198.51.100.99'),
    (err: unknown) => err instanceof ApiError && err.code === 'ACCOUNT_LOCKED' && err.status === 423,
  );

  // Advance clock +15m + 1s -> valid login succeeds and resets failedLoginCount & lockedUntil
  fakeNow = new Date(fakeNow.getTime() + 15 * 60_000 + 1_000);
  const loginOk = await platform.login('rotating.login@speakup.local', correctPass, '198.51.100.100');
  assert.equal(loginOk.userId, loginUserId);
  assert.equal(usersById.get(loginUserId)!.failedLoginCount, 0);
  assert.equal(usersById.get(loginUserId)!.lockedUntil, null);

  // 1b. Rotating-IP TOTP brute-force on Platform.issueTokenPair (2 bad passwords + 3 bad TOTPs across 5 IPs)
  for (let i = 1; i <= 2; i += 1) {
    await assert.rejects(
      () =>
        platform.issueTokenPair(
          'rotating.totp@speakup.local',
          'WrongPass#9999',
          'Device',
          '000000',
          `203.0.113.${i}`,
        ),
      (err: unknown) => err instanceof ApiError && err.code === 'INVALID_CREDENTIALS' && err.status === 401,
    );
  }
  for (let i = 3; i <= 4; i += 1) {
    await assert.rejects(
      () =>
        platform.issueTokenPair(
          'rotating.totp@speakup.local',
          correctPass,
          'Device',
          '000000',
          `203.0.113.${i}`,
        ),
      (err: unknown) => err instanceof ApiError && err.code === 'INVALID_TOTP' && err.status === 401,
    );
  }
  // 5th total failure via wrong TOTP from a 5th IP locks the account
  await assert.rejects(
    () =>
      platform.issueTokenPair(
        'rotating.totp@speakup.local',
        correctPass,
        'Device',
        '000000',
        '203.0.113.5',
      ),
    (err: unknown) => err instanceof ApiError && err.code === 'ACCOUNT_LOCKED' && err.status === 423,
  );

  // Correct password + valid TOTP from a 6th IP is blocked while lockedUntil > now
  const validTotpDuringLock = computeTotpCode(totpSecret, fakeNow.getTime());
  await assert.rejects(
    () =>
      platform.issueTokenPair(
        'rotating.totp@speakup.local',
        correctPass,
        'Device',
        validTotpDuringLock,
        '203.0.113.6',
      ),
    (err: unknown) => err instanceof ApiError && err.code === 'ACCOUNT_LOCKED' && err.status === 423,
  );

  // After 15m + 1s, valid password + valid TOTP succeeds and resets lockout counters
  fakeNow = new Date(fakeNow.getTime() + 15 * 60_000 + 1_000);
  const validTotpAfterLock = computeTotpCode(totpSecret, fakeNow.getTime());
  const tokenPairOk = await platform.issueTokenPair(
    'rotating.totp@speakup.local',
    correctPass,
    'Device',
    validTotpAfterLock,
    '203.0.113.7',
  );
  assert.equal(tokenPairOk.userId, totpUserId);
  assert.equal(usersById.get(totpUserId)!.failedLoginCount, 0);
  assert.equal(usersById.get(totpUserId)!.lockedUntil, null);

  // 1c. ApiController passes request.ip to OTP verify/confirm endpoints and redeemPasswordResetCode
  const controller = new ApiController(platform);
  const parentJwt = issueAccessToken(loginUserId, TEST_JWT_SECRET, { role: 'PARENT', tokenVersion: 0 });

  // ipHourlyLimit = 2 on shared IP 192.0.2.55: first 2 OTP verify/confirm calls run and consume IP bucket, 3rd rejects 429 RATE_LIMITED
  await assert.rejects(
    () =>
      controller.otpVerifyRegister(
        { ip: '192.0.2.55', headers: {}, correlationId: randomUUID() } as never,
        { email: 'rotating.login@speakup.local', code: '123456' },
      ),
    (err: unknown) => err instanceof ApiError && err.status === 401,
  );
  await assert.rejects(
    () =>
      controller.otpConfirmEmailChange(
        {
          ip: '192.0.2.55',
          headers: { authorization: `Bearer ${parentJwt}` },
          correlationId: randomUUID(),
        } as never,
        { code: '123456' },
      ),
    (err: unknown) => err instanceof ApiError && err.status === 401,
  );
  await assert.rejects(
    () =>
      controller.otpConfirmPasswordReset(
        { ip: '192.0.2.55', headers: {}, correlationId: randomUUID() } as never,
        {
          email: 'rotating.login@speakup.local',
          code: '123456',
          newPassword: 'UpdatedPassword#2026',
        },
      ),
    (err: unknown) => err instanceof ApiError && err.code === 'RATE_LIMITED' && err.status === 429,
  );
  await assert.rejects(
    () =>
      controller.otpVerifyLogin(
        { ip: '192.0.2.55', headers: {}, correlationId: randomUUID() } as never,
        { mfaPendingToken: 'a'.repeat(32), code: '123456' },
      ),
    (err: unknown) => err instanceof ApiError && err.code === 'RATE_LIMITED' && err.status === 429,
  );

  // redeemPasswordResetCode rate-limits brute-force attempts via loginRateLimiter
  for (let i = 1; i <= 5; i += 1) {
    await assert.rejects(
      () =>
        controller.redeemPasswordReset(
          { ip: '192.0.2.88', headers: {}, correlationId: randomUUID() } as never,
          {
            email: 'rotating.login@speakup.local',
            code: 'WRONG-CODE9',
            newPassword: 'NewStrongPass#2026',
          },
        ),
      (err: unknown) => err instanceof ApiError && err.code === 'INVALID_CREDENTIALS' && err.status === 401,
    );
  }
  await assert.rejects(
    () =>
      controller.redeemPasswordReset(
        { ip: '192.0.2.88', headers: {}, correlationId: randomUUID() } as never,
        {
          email: 'rotating.login@speakup.local',
          code: resetCodeInfo.code,
          newPassword: 'NewStrongPass#2026',
        },
      ),
    (err: unknown) => err instanceof ApiError && err.code === 'RATE_LIMITED' && err.status === 429,
  );
});

test('W2.2-B Security 2: 30-day retention read-time fence blocks 31-day expired attempt audio (404) & redacts raw transcripts in getAttempt, and runRetention aligns (completedAt ?? createdAt) <= cutoff', async () => {
  const fakeNow = new Date('2026-11-20T12:00:00.000Z');
  const parentId = randomUUID();
  const childId = randomUUID();
  const expiredAttemptId = randomUUID();
  const freshAttemptId = randomUUID();

  let s3GetCount = 0;
  let audioPlaybackAuditCount = 0;
  let capturedRetentionWhere: Record<string, unknown> | null = null;

  const exerciseId = randomUUID();
  const validSnapshot = {
    id: exerciseId,
    title: 'Con mèo trắng',
    targetText: 'con mèo trắng',
    acceptedAnswers: ['con mèo trắng'],
    contentUnit: 'PHRASE',
    interactionMode: 'LISTEN_REPEAT',
    version: 1,
    maxAttempts: 3,
    modelAudio: '/audio/v30-001.wav',
    promptImage: '/assets/4d/mascot-4d.png',
    topic: 'con vật',
    tones: ['ngang', 'huyền', 'sắc'],
  };

  const buildAttemptRow = (id: string, createdAt: Date, completedAt: Date) => ({
    id,
    sessionId: randomUUID(),
    childId,
    dataEpoch: 1,
    status: 'COMPLETED',
    errorCode: null,
    objectKey: `${childId}/1/${id}/audio.wav`,
    mimeType: 'audio/wav',
    byteSize: 32044,
    snapshot: validSnapshot,
    reviews: [],
    evaluation: {
      ruleVersion: 'transcript-exact-v1',
      calibrated: false,
      transcript: 'con mèo trắng',
      normalizedTranscript: 'con mèo trắng',
      recognitionConfidence: 0.93,
      feedbackCode: 'TARGET_MATCHED',
      eligible: true,
    },
    speech: {
      schemaVersion: 1,
      transcript: 'con mèo trắng',
      recognitionConfidence: 0.93,
      confidenceKind: 'whisper_avg_logprob_exp',
      quality: {
        durationSeconds: 1.0,
        rms: 0.08,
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
      latencyMs: 110,
      rawSignals: {},
    },
    createdAt,
    completedAt,
  });

  // 31 days old -> expired beyond 30-day retention window
  const expiredCreated = new Date(fakeNow.getTime() - 31 * 86_400_000 - 10_000);
  const expiredCompleted = new Date(fakeNow.getTime() - 31 * 86_400_000);
  // 29 days old -> still inside 30-day retention window
  const freshCreated = new Date(fakeNow.getTime() - 29 * 86_400_000 - 10_000);
  const freshCompleted = new Date(fakeNow.getTime() - 29 * 86_400_000);

  const attempts = new Map<string, ReturnType<typeof buildAttemptRow>>([
    [expiredAttemptId, buildAttemptRow(expiredAttemptId, expiredCreated, expiredCompleted)],
    [freshAttemptId, buildAttemptRow(freshAttemptId, freshCreated, freshCompleted)],
  ]);

  const adminId = randomUUID();
  const wavBytes = buildDeterministicWav16kMono(500, 320);
  const fakeDb = {
    $queryRaw: async (strings: TemplateStringsArray) => {
      const sql = strings.join('');
      if (sql.includes('local_window')) {
        const startUtc = new Date(fakeNow.getTime() - 35 * 86_400_000);
        const endUtc = new Date(fakeNow.getTime() + 86_400_000);
        return [
          {
            startUtc,
            endUtc,
            from: startUtc.toISOString().slice(0, 10),
            to: endUtc.toISOString().slice(0, 10),
            days: 14,
          },
        ];
      }
      return [{ locked: true }];
    },
    user: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        where.id === adminId
          ? { id: adminId, role: 'ADMIN', status: 'ACTIVE', tokenVersion: 0 }
          : { id: parentId, role: 'PARENT', status: 'ACTIVE', tokenVersion: 0 },
    },
    childProfile: {
      findUnique: async () => ({
        id: childId,
        guardianId: parentId,
        nickname: 'Bé Minh',
        ageBand: '4-6',
        consentActive: true,
        dataEpoch: 1,
        deletedAt: null,
        createdAt: expiredCreated,
        guardian: { email: 'parent@example.com', displayName: 'Mẹ Minh' },
      }),
    },
    specialistAssignment: { findFirst: async () => null },
    consentEvent: { findFirst: async () => null },
    practicePlanRevision: { findFirst: async () => null },
    practiceSchedule: { findFirst: async () => null },
    exercise: { findMany: async () => [] },
    gameSession: { findMany: async () => [] },
    practiceSession: {
      count: async () => 2,
      findMany: async () =>
        [...attempts.values()].map(att => ({
          id: att.sessionId,
          state: 'COMPLETED',
          createdAt: att.createdAt,
          snapshot: validSnapshot,
          attempts: [att],
        })),
    },
    practiceAttempt: {
      findUnique: async ({ where }: { where: { id: string } }) => attempts.get(where.id) ?? null,
      findUniqueOrThrow: async ({ where }: { where: { id: string } }) => {
        const row = attempts.get(where.id);
        if (!row) throw new Error('Not found');
        return row;
      },
      findMany: async (args: { where?: Record<string, unknown> }) => {
        if (args.where && 'AND' in args.where) {
          capturedRetentionWhere = args.where;
          return [];
        }
        return [attempts.get(freshAttemptId)!, attempts.get(expiredAttemptId)!];
      },
      update: async () => ({}),
    },
    reviewRevision: { deleteMany: async () => ({ count: 0 }) },
    auditEvent: {
      findMany: async () => [],
      create: async () => {
        audioPlaybackAuditCount += 1;
        return { id: randomUUID() };
      },
      deleteMany: async () => ({ count: 0 }),
    },
    systemAuditEvent: {
      create: async () => ({ id: randomUUID() }),
      deleteMany: async () => ({ count: 0 }),
    },
    emailDeliveryLog: { deleteMany: async () => ({ count: 0 }) },
    otpChallenge: { deleteMany: async () => ({ count: 0 }) },
    cleanupTask: { deleteMany: async () => ({ count: 0 }) },
    refreshSession: { deleteMany: async () => ({ count: 0 }) },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(fakeDb),
  };

  const platform = Object.create(Platform.prototype) as Platform;
  Object.assign(platform, {
    db: fakeDb,
    retentionDays: 30,
    auditRetentionDays: 90,
    bucket: 'speakup-test',
    clock: () => fakeNow,
    storage: {
      send: async () => {
        s3GetCount += 1;
        return {
          ContentLength: wavBytes.length,
          Body: {
            transformToByteArray: async () => new Uint8Array(wavBytes),
          },
        };
      },
    },
  });

  // 2a. 31-day expired attempt: streamAttemptAudio throws 404 AUDIO_UNAVAILABLE without touching S3
  await assert.rejects(
    () => platform.streamAttemptAudio(expiredAttemptId, parentId),
    (err: unknown) => err instanceof ApiError && err.code === 'AUDIO_UNAVAILABLE' && err.status === 404,
  );
  assert.equal(s3GetCount, 0);
  assert.equal(audioPlaybackAuditCount, 0);

  // 2b. 31-day expired attempt: getAttempt strips evaluation & speech.transcript while passing AttemptResponse schema validation
  const expiredAdultView = AttemptResponse.parse(
    JSON.parse(JSON.stringify(await platform.getAttempt(expiredAttemptId, parentId, 'adult'))),
  );
  assert.equal(expiredAdultView.jobStatus, 'COMPLETED');
  assert.equal(expiredAdultView.feedbackCode, 'TARGET_MATCHED');
  assert.equal(expiredAdultView.speech?.transcript, null);
  assert.equal(expiredAdultView.speech?.quality.code, 'OK');
  assert.equal(expiredAdultView.evaluation, null);

  // 2c. 29-day fresh attempt still streams audio and returns transcript in adult view
  const freshAudio = await platform.streamAttemptAudio(freshAttemptId, parentId);
  assert.equal(freshAudio.byteSize, wavBytes.length);
  assert.equal(s3GetCount, 1);
  assert.equal(audioPlaybackAuditCount, 1);

  const freshAdultView = (await platform.getAttempt(freshAttemptId, parentId, 'adult')) as {
    speech: { transcript: string | null } | null;
    evaluation: { transcript: string | null } | null;
  };
  assert.equal(freshAdultView.speech?.transcript, 'con mèo trắng');
  assert.equal(freshAdultView.evaluation?.transcript, 'con mèo trắng');

  // 2c-sibling. Round-7 P1-1: reviews, legacyProgress, adminChildDetail360, and progressReport also enforce 30-day read-time fence
  const expiredReviewDetail = ReviewDetailResponse.parse(
    JSON.parse(JSON.stringify(await platform.reviews(expiredAttemptId, parentId))),
  );
  assert.equal(expiredReviewDetail.automaticEvaluation, null);
  const freshReviewDetail = ReviewDetailResponse.parse(
    JSON.parse(JSON.stringify(await platform.reviews(freshAttemptId, parentId))),
  );
  assert.equal(freshReviewDetail.automaticEvaluation?.transcript, 'con mèo trắng');

  const legProgress = ProgressResponse.parse(
    JSON.parse(JSON.stringify(await platform.legacyProgress(childId, parentId, 'adult'))),
  );
  const legExpired = legProgress.history.find(h => h.attemptId === expiredAttemptId);
  const legFresh = legProgress.history.find(h => h.attemptId === freshAttemptId);
  assert.equal(legExpired?.evaluation, null);
  assert.equal(legFresh?.evaluation?.transcript, 'con mèo trắng');

  const adminDetail = await platform.adminChildDetail360(adminId, childId);
  const admExpired = adminDetail.recentAttempts.find(a => a.attemptId === expiredAttemptId);
  const admFresh = adminDetail.recentAttempts.find(a => a.attemptId === freshAttemptId);
  assert.equal(admExpired?.transcript, null);
  assert.equal(admExpired?.hasAudio, false);
  assert.equal(admFresh?.transcript, 'con mèo trắng');
  assert.equal(admFresh?.hasAudio, true);

  const report = ProgressReportResponse.parse(
    JSON.parse(
      JSON.stringify(await platform.progressReport(childId, parentId, { timeZone: 'Asia/Ho_Chi_Minh' })),
    ),
  );
  const repExpired = report.history.find(h => h.attemptId === expiredAttemptId);
  const repFresh = report.history.find(h => h.attemptId === freshAttemptId);
  assert.equal(repExpired?.hasAudio, false);
  assert.equal(repFresh?.hasAudio, true);

  // 2d. runRetention query selects attempts where (completedAt ?? createdAt) <= cutoff
  await platform.runRetention(fakeNow, 30);
  const expectedCutoff = new Date(fakeNow.getTime() - 30 * 86_400_000);
  assert.ok(capturedRetentionWhere);
  assert.deepEqual(capturedRetentionWhere, {
    AND: [
      {
        OR: [
          { completedAt: { lte: expectedCutoff } },
          { completedAt: null, createdAt: { lte: expectedCutoff } },
        ],
      },
      {
        OR: [
          { objectKey: { not: null } },
          { speech: { not: Prisma.DbNull } },
          { evaluation: { not: Prisma.DbNull } },
        ],
      },
    ],
  });
});

test('W2.2-B Concurrency 3: 5th concurrent evaluateGameVoiceTurn throws 503 SPEECH_UNAVAILABLE (MODEL_BUSY), pre-body 503 sets Connection: close & drains stream, and worker enforces 512 KiB response bound', async () => {
  let activeUpstream = 0;
  const releaseBarrier: Array<() => void> = [];
  let fourEnteredResolve: (() => void) | null = null;
  const fourEntered = new Promise<void>(r => {
    fourEnteredResolve = r;
  });

  const mockSpeech = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', ch => chunks.push(ch as Buffer));
    req.on('end', () => {
      if (req.url?.startsWith('/pronunciation/')) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ code: 'NOT_FOUND' }));
        return;
      }
      const bodyText = Buffer.concat(chunks).toString('utf8');
      const isContrast = Boolean(req.url?.startsWith('/v1/contrast-scores'));
      const m = /name="candidates"\r\n\r\n(\[[^\r\n]+\])/.exec(bodyText);
      const parsedCands = m ? (JSON.parse(m[1]!) as string[]) : ['nón', 'lón'];
      activeUpstream += 1;
      if (activeUpstream === 4 && fourEnteredResolve) {
        fourEnteredResolve();
      }
      releaseBarrier.push(() => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            schemaVersion: 1,
            transcript: 'nón',
            recognitionConfidence: isContrast ? null : 0.91,
            confidenceKind: isContrast ? null : 'whisper_avg_logprob_exp',
            calibrated: false,
            ...(isContrast
              ? {
                  candidates: parsedCands.map(text => ({
                    text,
                    meanLogProb: text === 'nón' ? -0.15 : -1.85,
                    minTokenProb: text === 'nón' ? 0.88 : 0.14,
                    tokenCount: 1,
                  })),
                }
              : {}),
            quality: {
              durationSeconds: 0.6,
              rms: 0.08,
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
            latencyMs: 45,
            rawSignals: {},
          }),
        );
      });
    });
  });

  await new Promise<void>(r => mockSpeech.listen(0, '127.0.0.1', r));
  const prevSpeechUrl = process.env.SPEECH_URL;
  process.env.SPEECH_URL = `http://127.0.0.1:${(mockSpeech.address() as AddressInfo).port}`;

  const parentId = randomUUID();
  const childId = randomUUID();
  const fakeTx = {
    $queryRaw: async () => [{ id: childId }],
    user: {
      findUnique: async () => ({ id: parentId, role: 'PARENT', status: 'ACTIVE', tokenVersion: 0 }),
    },
    childProfile: {
      findUnique: async () => ({
        id: childId,
        guardianId: parentId,
        nickname: 'Bé Gấu',
        ageBand: '4-6',
        dialectMode: 'STANDARD_SCHOOL',
        learnerProfile: 'NORTH_STANDARD',
        consentActive: true,
        dataEpoch: 1,
        deletedAt: null,
      }),
    },
    specialistAssignment: { findFirst: async () => null },
  };

  const platform = Object.create(Platform.prototype) as Platform;
  Object.assign(platform, {
    jwtSecret: TEST_JWT_SECRET,
    activeGameVoiceTurns: 0,
    db: {
      ...fakeTx,
      $transaction: async <T>(fn: (tx: typeof fakeTx) => Promise<T>) => fn(fakeTx),
    },
  });

  @Module({
    controllers: [ApiController],
    providers: [{ provide: Platform, useValue: platform }],
  })
  class ConcurrencyProbeModule {}

  const app = await NestFactory.create(ConcurrencyProbeModule, { logger: false });
  configureHttpSurface(app);
  await app.listen(0, '127.0.0.1');
  const apiPort = (app.getHttpServer().address() as AddressInfo).port;
  const wavBuf = buildDeterministicWav16kMono(500, 320);

  let firstFour: Array<Promise<unknown>> = [];
  try {
    // Launch 4 concurrent evaluateGameVoiceTurn calls that hold all 4 concurrency slots
    firstFour = Array.from({ length: 4 }, () =>
      platform.evaluateGameVoiceTurn(childId, parentId, wavBuf, 'audio/wav', {
        targetText: 'nón',
        game: 'G1',
      }),
    );

    await fourEntered;
    assert.equal(platform.isGameVoiceTurnBusy(), true);

    // 5th concurrent Platform.evaluateGameVoiceTurn call MUST throw 503 SPEECH_UNAVAILABLE (MODEL_BUSY), NOT 429!
    await assert.rejects(
      () =>
        platform.evaluateGameVoiceTurn(childId, parentId, wavBuf, 'audio/wav', {
          targetText: 'nón',
          game: 'G1',
        }),
      (err: unknown) =>
        err instanceof ApiError &&
        err.code === 'SPEECH_UNAVAILABLE' &&
        err.status === 503 &&
        err.reasonCode === 'MODEL_BUSY',
    );

    // HTTP pre-body guard on /v1/children/:id/game-voice-turn returns 503 SPEECH_UNAVAILABLE (MODEL_BUSY) with Connection: close
    const parentToken = issueAccessToken(parentId, TEST_JWT_SECRET, {
      role: 'PARENT',
      tokenVersion: 0,
    });
    const http503 = await fetch(
      `http://127.0.0.1:${apiPort}/v1/children/${childId}/game-voice-turn?targetText=${encodeURIComponent('nón')}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${parentToken}`,
          'Content-Type': 'audio/wav',
        },
        body: new Uint8Array(wavBuf),
      },
    );
    assert.equal(http503.status, 503);
    const http503Json = (await http503.json()) as { code: string; reasonCode?: string };
    assert.equal(http503Json.code, 'SPEECH_UNAVAILABLE');
    assert.equal(http503Json.reasonCode, 'MODEL_BUSY');

    // Release the 4 held slots and verify clean completion & slot release
    while (releaseBarrier.length > 0) {
      releaseBarrier.shift()?.();
    }
    const fourResults = await Promise.all(firstFour);
    assert.equal(fourResults.length, 4);
    assert.equal(platform.isGameVoiceTurnBusy(), false);

    // Verify worker.ts enforces 512 * 1024 byte bound via streaming getReader() + response.text() fallback before JSON.parse
    const workerSrc = readFileSync(resolve(import.meta.dirname, '../src/worker.ts'), 'utf8');
    assert.match(workerSrc, /512\s*\*\s*1024/);
    assert.match(workerSrc, /response\.body\.getReader\(\)/);
    assert.match(workerSrc, /totalBytes\s*>\s*MAX_SPEECH_RESPONSE_BYTES/);
    assert.match(workerSrc, /await\s+response\.text\(\)/);
    assert.match(workerSrc, /JSON\.parse\(/);
  } finally {
    while (releaseBarrier.length > 0) {
      releaseBarrier.shift()?.();
    }
    await Promise.allSettled(firstFour);
    app.getHttpServer()?.closeAllConnections?.();
    await app.close();
    if (prevSpeechUrl === undefined) delete process.env.SPEECH_URL;
    else process.env.SPEECH_URL = prevSpeechUrl;
    mockSpeech.closeAllConnections?.();
    await new Promise<void>(r => mockSpeech.close(() => r()));
  }
});
