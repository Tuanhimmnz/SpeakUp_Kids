import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import jwt from 'jsonwebtoken';
import { CURRICULUM_STAGES } from '@speakup/contracts';
import {
  buildChildDailyPathResponse,
  precomputeExerciseTraits,
  type CatalogExerciseCandidate,
} from '../src/daily-path.js';
import {
  ApiController,
  COOKIE_REFRESH_LOGOUT_SENTINEL,
  COOKIE_REFRESH_RESTORE_SENTINEL,
  REFRESH_COOKIE_NAME,
  SafeErrorFilter,
  parseCookieValue,
} from '../src/http.js';
import { configureHttpSurface } from '../src/http-surface.js';
import { FakeTransport } from '../src/mail-service.js';
import {
  DEFAULT_DEVICE_LABEL,
  OtpAuthService,
  PLACEHOLDER_OTP_HMAC_SECRET,
  createInMemoryOtpAuthDb,
  resolveOtpHmacSecret,
} from '../src/otp-auth-service.js';
import { Platform } from '../src/platform.js';
import { hashPassword, issueAccessToken } from '../src/security.js';
import { proxyPronunciationQuick } from '../src/voice-samples.js';

const TEST_JWT_SECRET = 'v30-lo1-test-jwt-secret-key-at-least-32-characters-long';

function makeSilentWav16kMono(durationSec: number): Buffer {
  const sampleCount = Math.max(160, Math.round(durationSec * 16_000));
  const dataBytes = sampleCount * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(16_000, 24);
  buf.writeUInt32LE(32_000, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataBytes, 40);
  return buf;
}

test('B-01: precomputed catalog traits keep warm dailyPath < 30ms over 2,000 items, skip FOR UPDATE on read-only GETs, retry P2028 once, and map Prisma errors cleanly in SafeErrorFilter', async () => {
  const samplePhrases = [
    { targetText: 'lá cờ', pair: 'l/n', minimal: 'ná cờ', unit: 'WORD' },
    { targetText: 'sóc nâu', pair: 's/x', minimal: 'xóc nâu', unit: 'WORD' },
    { targetText: 'tre xanh', pair: 'tr/ch', minimal: 'che xanh', unit: 'WORD' },
    { targetText: 'rổ cá', pair: 'r/d/gi', minimal: 'dổ cá', unit: 'WORD' },
    { targetText: 'cái bàn', pair: 'n/ng', minimal: 'cái bàng', unit: 'WORD' },
    { targetText: 'quả nhãn', pair: 'tone', minimal: 'quả nhản', unit: 'WORD' },
    { targetText: 'bé đọc sách rõ ràng', pair: 's/x', minimal: null, unit: 'SENTENCE' },
  ];
  const rawRows = Array.from({ length: 2_000 }, (_, idx) => {
    const base = samplePhrases[idx % samplePhrases.length]!;
    return {
      id: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, '0')}`,
      slug: `ex-v30-${idx}`,
      title: `${base.targetText} ${idx}`,
      targetText: base.targetText,
      acceptedAnswers: [base.targetText],
      contentUnit: base.unit,
      interactionMode: 'MODEL_IMITATION',
      modelAudio: '/audio/curated-vi/sample.wav',
      promptImage: '/cat.svg',
      ageBands: ['4-6', '7-8'],
      approved: true,
      enabled: true,
      status: 'APPROVED',
      approvalTier: 'REVIEWED',
      mediaSource: 'STUDIO_RECORDED',
      phonologicalPair: base.pair,
      minimalPairText: base.minimal,
      minimalPairAudio: null,
      minimalPairImage: null,
      tones: null,
      articulatoryCue: null,
    };
  });

  // Precompute traits once (matching getProjectedEligibleCatalogSnapshot)
  const precomputedCatalog: CatalogExerciseCandidate[] = rawRows.map(r => ({
    ...r,
    precomputed: precomputeExerciseTraits({
      targetText: r.targetText,
      phonologicalPair: r.phonologicalPair,
      minimalPairText: r.minimalPairText,
    }),
  }));

  // Verify warm buildChildDailyPathResponse latency < 30ms over 2,000 items
  const childId = randomUUID();
  const guardianId = randomUUID();
  const now = new Date('2026-10-23T08:00:00.000Z');
  await buildChildDailyPathResponse({
    child: {
      id: childId,
      ageBand: '4-6',
      learnerProfile: 'ETHNIC_MINORITY',
      dailyGoalMinutes: 5,
      streakDays: 3,
      streakFreezes: 1,
      lastStreakDate: '2026-10-22',
      focusPhonemePairs: ['l/n'],
    },
    catalog: precomputedCatalog,
    reviewItems: [],
    todayProgress: null,
    recentGoalDays: ['2026-10-21', '2026-10-22'],
    now,
    hasAsset: () => true,
  });

  const durationsMs: number[] = [];
  for (let i = 0; i < 10; i++) {
    const t0 = performance.now();
    const res = await buildChildDailyPathResponse({
      child: {
        id: childId,
        ageBand: '4-6',
        learnerProfile: 'NORTH_STANDARD',
        dailyGoalMinutes: 5,
        streakDays: 3,
        streakFreezes: 1,
        lastStreakDate: '2026-10-22',
        focusPhonemePairs: ['l/n'],
      },
      catalog: precomputedCatalog,
      reviewItems: [],
      todayProgress: null,
      recentGoalDays: ['2026-10-21', '2026-10-22'],
      now,
      hasAsset: () => true,
    });
    durationsMs.push(performance.now() - t0);
    assert.ok(res.units.length >= 4);
    assert.ok(res.todayLesson.turns.length > 0);
    // Child subtitle jargon check (B-05)
    for (const unit of res.units) {
      assert.ok(!unit.subtitle.includes('âm bên'), `Unexpected jargon in subtitle: ${unit.subtitle}`);
      assert.ok(!unit.subtitle.includes('âm mũi'), `Unexpected jargon in subtitle: ${unit.subtitle}`);
      assert.ok(!unit.subtitle.includes('0.8×'), `Unexpected jargon in subtitle: ${unit.subtitle}`);
    }
  }
  durationsMs.sort((a, b) => a - b);
  const medianMs = durationsMs[Math.floor(durationsMs.length / 2)]!;
  assert.ok(medianMs < 30, `Expected warm daily-path computation < 30ms, got median ${medianMs.toFixed(2)}ms`);

  // Verify Platform.dailyPath skips SELECT ... FOR UPDATE on read-only GETs and retries P2028 once
  const pf = Object.create(Platform.prototype) as Platform;
  const rawQueries: string[] = [];
  let txAttempts = 0;
  Object.assign(pf, {
    jwtSecret: TEST_JWT_SECRET,
    hasPublicAsset: () => true,
    isChildEligibleExercise: () => true,
    db: {
      exercise: {
        findMany: async () => rawRows.slice(0, 40),
      },
      $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => {
        txAttempts += 1;
        if (txAttempts === 1) {
          throw Object.assign(new Error('Transaction already closed'), { code: 'P2028' });
        }
        const tx = {
          $queryRaw: async (strings: TemplateStringsArray) => {
            rawQueries.push(strings.join('?'));
            return [];
          },
          user: {
            findUnique: async () => ({ id: guardianId, role: 'PARENT', status: 'ACTIVE' }),
          },
          childProfile: {
            findUnique: async () => ({
              id: childId,
              guardianId,
              ageBand: '4-6',
              consentActive: true,
              deletedAt: null,
              dataEpoch: 1,
              learnerProfile: 'ETHNIC_MINORITY',
              dailyGoalMinutes: 5,
              streakDays: 2,
              streakFreezes: 1,
              lastStreakDate: null,
              focusPhonemePairs: ['l/n'],
            }),
          },
          reviewItem: { findMany: async () => [] },
          dailyProgress: { findMany: async () => [], findUnique: async () => null },
          practiceAttempt: { findMany: async () => [] },
        };
        return fn(tx);
      },
    },
  });

  const dpResponse = await pf.dailyPath(childId, guardianId, now);
  assert.equal(txAttempts, 2, 'Expected 1 automatic retry after transient P2028');
  assert.equal(
    rawQueries.some(q => q.includes('FOR UPDATE')),
    false,
    'Read-only GET /daily-path must NOT execute SELECT ... FOR UPDATE',
  );
  for (const unit of dpResponse.units) {
    assert.ok(!unit.subtitle.includes('0.8×'));
  }

  // Verify requireViewer with lockForUpdate: true STILL executes SELECT ... FOR UPDATE
  const writeTxQueries: string[] = [];
  await pf.requireViewer(
    {
      $queryRaw: async (strings: TemplateStringsArray) => {
        writeTxQueries.push(strings.join('?'));
        return [];
      },
      user: {
        findUnique: async () => ({ id: guardianId, role: 'PARENT', status: 'ACTIVE' }),
      },
      childProfile: {
        findUnique: async () => ({
          id: childId,
          guardianId,
          ageBand: '4-6',
          consentActive: true,
          deletedAt: null,
          dataEpoch: 1,
        }),
      },
    } as never,
    childId,
    guardianId,
    { lockForUpdate: true },
  );
  assert.equal(
    writeTxQueries.some(q => q.includes('FOR UPDATE')),
    true,
    'Mutating requireViewer({ lockForUpdate: true }) must execute SELECT ... FOR UPDATE',
  );

  // Verify SafeErrorFilter Prisma code mappings
  const filter = new SafeErrorFilter();
  const invokeFilter = (err: unknown) => {
    let status = 0;
    let payload: Record<string, unknown> | null = null;
    filter.catch(err, {
      switchToHttp: () => ({
        getRequest: () => ({ correlationId: '11111111-1111-4111-8111-111111111111' }),
        getResponse: () => ({
          headersSent: false,
          status(code: number) {
            status = code;
            return this;
          },
          json(body: Record<string, unknown>) {
            payload = body;
            return this;
          },
        }),
      }),
    } as never);
    return { status, payload: payload! };
  };

  assert.deepEqual(invokeFilter({ name: 'PrismaClientKnownRequestError', code: 'P2025' }), {
    status: 404,
    payload: {
      code: 'NOT_FOUND',
      message: 'NOT_FOUND',
      correlationId: '11111111-1111-4111-8111-111111111111',
    },
  });
  assert.deepEqual(invokeFilter({ name: 'PrismaClientKnownRequestError', code: 'P2002' }), {
    status: 409,
    payload: {
      code: 'CONFLICT',
      message: 'CONFLICT',
      correlationId: '11111111-1111-4111-8111-111111111111',
    },
  });
  assert.deepEqual(invokeFilter({ name: 'PrismaClientKnownRequestError', code: 'P2028' }), {
    status: 503,
    payload: {
      code: 'QUEUE_BUSY',
      message: 'QUEUE_BUSY',
      reasonCode: 'DATABASE_BUSY',
      correlationId: '11111111-1111-4111-8111-111111111111',
    },
  });
});

test('B-02: adminExercises prioritizes editor-authored DRAFT items and returns stratified coverage across all 5 CURRICULUM_STAGES', async () => {
  const adminId = randomUUID();
  const baseDate = new Date('2026-10-20T08:00:00.000Z');
  const allRows: Array<Record<string, unknown>> = [];

  // 250 STAGE_1_ARTICULATION approved items that previously crowded out stages 2..5 and drafts
  for (let i = 0; i < 250; i++) {
    allRows.push({
      id: randomUUID(),
      slug: `stage1-item-${String(i).padStart(4, '0')}`,
      title: `Bài bậc 1 số ${i}`,
      targetText: 'lá cờ',
      acceptedAnswers: ['lá cờ'],
      contentUnit: 'WORD',
      interactionMode: 'LISTEN_REPEAT',
      version: 1,
      curriculumStage: 'STAGE_1_ARTICULATION',
      phonologicalPair: 'l/n',
      minimalPairText: 'ná cờ',
      minimalPairAudio: null,
      minimalPairImage: null,
      southernModelAudio: null,
      storyBranches: null,
      dialoguePrompt: null,
      topic: 'nature',
      difficulty: 1,
      tones: ['sắc', 'huyền'],
      articulatoryCue: null,
      maxAttempts: 3,
      ageBands: ['4-6', '7-8'],
      modelAudio: '/audio/curated-vi/s.wav',
      promptImage: '/cat.svg',
      approved: true,
      enabled: true,
      status: 'APPROVED',
      approvalTier: 'SAMPLED',
      mediaLicense: 'CC0-1.0',
      mediaSource: 'STUDIO_RECORDED',
      mediaMimeType: 'audio/wav',
      approvedById: adminId,
      approvedAt: baseDate,
      createdAt: baseDate,
      updatedAt: baseDate,
    });
  }

  for (const stage of CURRICULUM_STAGES.slice(1)) {
    for (let j = 0; j < 10; j++) {
      allRows.push({
        ...allRows[0]!,
        id: randomUUID(),
        slug: `${stage.toLowerCase()}-${j}`,
        title: `Bài ${stage} ${j}`,
        curriculumStage: stage,
      });
    }
  }

  const freshDraftId = randomUUID();
  allRows.push({
    ...allRows[0]!,
    id: freshDraftId,
    slug: null,
    title: 'Bài nháp mới ở bậc 4',
    curriculumStage: 'STAGE_4_PHRASE',
    approved: false,
    enabled: false,
    status: 'DRAFT',
    approvalTier: 'DRAFT',
    approvedById: null,
    approvedAt: null,
    createdAt: new Date('2026-10-23T10:00:00.000Z'),
    updatedAt: new Date('2026-10-23T10:00:00.000Z'),
  });

  const pf = Object.create(Platform.prototype) as Platform;
  Object.assign(pf, {
    db: {
      $transaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
        fn({
          user: {
            findUnique: async () => ({ id: adminId, role: 'ADMIN', status: 'ACTIVE' }),
          },
          exercise: {
            findMany: async ({
              where,
              take,
            }: {
              where?: Record<string, unknown>;
              take?: number;
            }) => {
              let filtered = allRows.filter(
                r => !String(r.title).startsWith('Synthetic plan fixture'),
              );
              if (where && typeof where.curriculumStage === 'string') {
                filtered = filtered.filter(r => r.curriculumStage === where.curriculumStage);
              }
              if (where && Array.isArray(where.OR)) {
                filtered = filtered.filter(
                  r => r.slug === null || r.status !== 'APPROVED' || r.approvalTier === 'REVIEWED',
                );
              }
              return filtered.slice(0, take ?? 200);
            },
          },
        }),
    },
  });

  const items = await pf.adminExercises(adminId);
  assert.ok(items.some(it => it.id === freshDraftId), 'Newly created Stage 4 DRAFT item must appear in adminExercises');
  assert.equal(items[0]?.id, freshDraftId, 'Editor DRAFT item must be prioritized ahead of bulk sampled catalog');
  const stagesReturned = new Set(items.map(it => it.curriculumStage));
  for (const stage of CURRICULUM_STAGES) {
    assert.ok(stagesReturned.has(stage), `Expected stage ${stage} to be represented in adminExercises`);
  }
});

test('B-03 + B-04 + B-05: 2h accessToken TTL, OTP_HMAC_SECRET guard, Admin cooldown MFA recovery (#183), email trim, HttpOnly speakup_rt cookie restore/204/logout (#181/#184), and clean 401 audio upload drain', async () => {
  // 1. Access token default TTL = 2h (7200s)
  const userId = randomUUID();
  const tok = issueAccessToken(userId, TEST_JWT_SECRET, { role: 'PARENT', tokenVersion: 0 });
  const decoded = jwt.decode(tok) as { iat: number; exp: number };
  assert.equal(decoded.exp - decoded.iat, 7_200);

  // 2. OTP_HMAC_SECRET production rejection & local distinct derivation (B-04)
  assert.throws(
    () =>
      resolveOtpHmacSecret({
        envSecret: PLACEHOLDER_OTP_HMAC_SECRET,
        jwtSecret: TEST_JWT_SECRET,
        appEnv: 'production',
      }),
    /OTP_HMAC_SECRET/,
  );
  assert.throws(
    () =>
      resolveOtpHmacSecret({
        envSecret: 'too-short',
        jwtSecret: TEST_JWT_SECRET,
        appEnv: 'demo',
      }),
    /OTP_HMAC_SECRET/,
  );
  const localDerived = resolveOtpHmacSecret({
    envSecret: PLACEHOLDER_OTP_HMAC_SECRET,
    jwtSecret: TEST_JWT_SECRET,
    appEnv: 'local',
  });
  assert.equal(localDerived.length, 64);
  assert.notEqual(localDerived, TEST_JWT_SECRET);
  assert.notEqual(localDerived, PLACEHOLDER_OTP_HMAC_SECRET);

  // 3. OtpAuthService NAT-safe IP default (300/h), Vietnamese device label, and Admin cooldown MFA recovery (#183)
  const db = createInMemoryOtpAuthDb();
  const transport = new FakeTransport();
  let nowMs = Date.parse('2026-10-23T09:00:00.000Z');
  const otpService = new OtpAuthService({
    db,
    transport,
    jwtSecret: TEST_JWT_SECRET,
    now: () => new Date(nowMs),
  });
  assert.equal(otpService.ipHourlyLimit, 300);

  const adminUser = await db.user.create({
    data: {
      email: 'quantri@speakup.local',
      passwordHash: hashPassword('StrongAdminPass!2026'),
      role: 'ADMIN',
      status: 'ACTIVE',
      emailVerifiedAt: new Date(nowMs),
      emailOtpEnabled: true,
    },
  });
  const parentUser = await db.user.create({
    data: {
      email: 'phuhuynh@speakup.local',
      passwordHash: hashPassword('StrongParentPass!2026'),
      role: 'PARENT',
      status: 'ACTIVE',
      emailVerifiedAt: new Date(nowMs),
      emailOtpEnabled: false,
    },
  });

  const adminStep1 = await otpService.loginWithOtpPolicy(
    'quantri@speakup.local',
    'StrongAdminPass!2026',
    '127.0.0.1',
  );
  assert.equal(adminStep1.status, 'MFA_REQUIRED');
  assert.equal(transport.sentMessages.length, 1);
  const firstOtpMatch = transport.sentMessages[0]!.text.match(/\b(\d{6})\b/);
  assert.ok(firstOtpMatch?.[1]);

  // Simulate Admin hitting F5 15 seconds later and logging in again within 60s cooldown (#183)
  nowMs += 15_000;
  const adminStep1AfterF5 = await otpService.loginWithOtpPolicy(
    'quantri@speakup.local',
    'StrongAdminPass!2026',
    '127.0.0.1',
  );
  assert.equal(adminStep1AfterF5.status, 'MFA_REQUIRED');
  assert.equal(transport.sentMessages.length, 1, 'Must reuse active LOGIN_2FA challenge without sending duplicate email');

  // Verify the original OTP code succeeds with the recovered mfaPendingToken!
  if (adminStep1AfterF5.status === 'MFA_REQUIRED') {
    const verifiedAdmin = await otpService.verifyLoginOtp(
      adminStep1AfterF5.mfaPendingToken,
      firstOtpMatch[1],
      undefined,
      '127.0.0.1',
    );
    assert.equal(verifiedAdmin.status, 'AUTHENTICATED');
  }
  const adminSessions = await db.refreshSession.findMany({ where: { userId: adminUser.id } });
  assert.equal(adminSessions[0]?.deviceLabel, DEFAULT_DEVICE_LABEL);

  // 4. Full HTTP cookie lifecycle + CORS credentials + email .trim() + 30x /auth/refresh burst + clean 401 audio upload
  const fakePlatform = Object.create(Platform.prototype) as Platform;
  Object.assign(fakePlatform, {
    db,
    jwtSecret: TEST_JWT_SECRET,
    otpAuth: otpService,
    now: () => new Date(nowMs),
    isGameVoiceTurnBusy: () => false,
    verifyAuthenticatedActor: async (uid: string) => uid,
  });

  @Module({
    controllers: [ApiController],
    providers: [{ provide: Platform, useValue: fakePlatform }],
  })
  class CookieTestModule {}

  const app = await NestFactory.create(CookieTestModule, { logger: false });
  configureHttpSurface(app);
  await app.listen(0, '127.0.0.1');
  try {
    const port = (app.getHttpServer().address() as AddressInfo).port;
    const base = `http://127.0.0.1:${port}/v1`;

    // Guest F5 restore without cookie -> 204 No Content (#181) + CORS credentials header
    const guestRestore = await fetch(`${base}/auth/refresh`, {
      method: 'POST',
      headers: {
        Origin: 'http://localhost:3100',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ refreshToken: COOKIE_REFRESH_RESTORE_SENTINEL }),
    });
    assert.equal(guestRestore.status, 204);
    assert.equal(guestRestore.headers.get('access-control-allow-credentials'), 'true');
    assert.equal(guestRestore.headers.get('access-control-allow-origin'), 'http://localhost:3100');

    // 30 rapid guest F5 restores do NOT trigger 429 RATE_LIMITED
    for (let i = 0; i < 25; i++) {
      const r = await fetch(`${base}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: COOKIE_REFRESH_RESTORE_SENTINEL }),
      });
      assert.equal(r.status, 204);
    }

    // Login with untrimmed email -> trims cleanly and sets HttpOnly speakup_rt cookie!
    const loginRes = await fetch(`${base}/auth/otp/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: '  PhuHuynh@speakup.local  ',
        password: 'StrongParentPass!2026',
      }),
    });
    assert.equal(loginRes.status, 201);
    const setCookie1 = loginRes.headers.get('set-cookie') ?? '';
    assert.match(setCookie1, /speakup_rt=[^;]+/);
    assert.match(setCookie1, /HttpOnly/i);
    assert.match(setCookie1, /Path=\/v1\/auth/i);
    assert.match(setCookie1, /SameSite=Lax/i);
    const cookieVal1 = parseCookieValue(setCookie1.split(';')[0], REFRESH_COOKIE_NAME);
    assert.ok(cookieVal1 && cookieVal1.length >= 20);

    // Parent F5 restore with speakup_rt cookie -> rotates refresh token and issues new cookie + accessToken
    const restoreRes = await fetch(`${base}/auth/refresh`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${REFRESH_COOKIE_NAME}=${encodeURIComponent(cookieVal1)}`,
      },
      body: JSON.stringify({ refreshToken: COOKIE_REFRESH_RESTORE_SENTINEL }),
    });
    assert.equal(restoreRes.status, 201);
    const restoredJson = (await restoreRes.json()) as {
      userId: string;
      accessToken: string;
      refreshToken: string;
    };
    assert.equal(restoredJson.userId, parentUser.id);
    assert.ok(restoredJson.accessToken.length > 20);
    const setCookie2 = restoreRes.headers.get('set-cookie') ?? '';
    const cookieVal2 = parseCookieValue(setCookie2.split(';')[0], REFRESH_COOKIE_NAME);
    assert.ok(cookieVal2 && cookieVal2 !== cookieVal1);

    // Logout sentinel (#184) -> revokes session in DB, clears cookie (Max-Age=0), returns 204
    const logoutRes = await fetch(`${base}/auth/refresh`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${REFRESH_COOKIE_NAME}=${encodeURIComponent(cookieVal2)}`,
      },
      body: JSON.stringify({ refreshToken: COOKIE_REFRESH_LOGOUT_SENTINEL }),
    });
    assert.equal(logoutRes.status, 204);
    assert.match(logoutRes.headers.get('set-cookie') ?? '', /Max-Age=0/i);

    // Subsequent F5 restore with the revoked cookie -> clears cookie and returns 204 (not 401!)
    const afterLogoutRestore = await fetch(`${base}/auth/refresh`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: `${REFRESH_COOKIE_NAME}=${encodeURIComponent(cookieVal2)}`,
      },
      body: JSON.stringify({ refreshToken: COOKIE_REFRESH_RESTORE_SENTINEL }),
    });
    assert.equal(afterLogoutRestore.status, 204);

    // Early 401 on binary audio upload drains 24 KB payload cleanly without ECONNRESET (B-04)
    const wavPayload = makeSilentWav16kMono(0.8);
    const early401 = await fetch(`${base}/children/${randomUUID()}/pronunciation-quick?targetText=la`, {
      method: 'POST',
      headers: {
        'Content-Type': 'audio/wav',
        Authorization: 'Bearer invalid.jwt.value',
      },
      body: new Uint8Array(wavPayload),
    });
    assert.equal(early401.status, 401);
    assert.equal(((await early401.json()) as { code: string }).code, 'UNAUTHENTICATED');
  } finally {
    await app.close();
  }
});

test('B-04 + B-05: Platform.init retries transient HeadBucket errors and proxyPronunciationQuick defaults to 3.0s duration cap', async () => {
  // 1. Platform.init retries HeadBucketCommand on transient ECONNREFUSED
  const pf = Object.create(Platform.prototype) as Platform;
  let headCalls = 0;
  let warmedCatalog = false;
  Object.assign(pf, {
    jwtSecret: TEST_JWT_SECRET,
    bucket: 'speakup-audio',
    db: { $connect: async () => undefined },
    storage: {
      send: async () => {
        headCalls += 1;
        if (headCalls < 3) {
          throw Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:4569'), {
            code: 'ECONNREFUSED',
          });
        }
        return {};
      },
    },
    queue: { waitUntilReady: async () => undefined },
    getProjectedEligibleCatalogSnapshot: async () => {
      warmedCatalog = true;
      return null;
    },
  });
  await pf.init();
  assert.equal(headCalls, 3);
  assert.equal(warmedCatalog, true);

  // 2. proxyPronunciationQuick accepts 2.4s WAV by default (forwarding max_duration_seconds=3) and rejects 3.2s WAV
  let observedMaxDurationField = '';
  const stubSpeech = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const bodyStr = Buffer.concat(chunks).toString('utf8');
      const m = bodyStr.match(/name="max_duration_seconds"\r\n\r\n([^\r\n]+)/);
      observedMaxDurationField = m?.[1] ?? '';
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          schemaVersion: 2,
          matchedText: 'lá cờ',
          matchedIndex: 0,
          targetText: 'lá cờ',
          verdict: 'CORRECT',
          overallVerdict: 'CORRECT',
          syllables: [],
          coachingHint: 'Con phát âm rất rõ!',
          calibrated: true,
          modelId: 'wav2vec2-vi-north-pron-v2',
          latencyMs: 18,
        }),
      );
    });
  });
  await new Promise<void>(resolveListen => stubSpeech.listen(0, '127.0.0.1', () => resolveListen()));
  try {
    const speechPort = (stubSpeech.address() as AddressInfo).port;
    const speechBase = `http://127.0.0.1:${speechPort}`;

    const ok24s = await proxyPronunciationQuick({
      speechBase,
      audioBytes: makeSilentWav16kMono(2.4),
      mimeType: 'audio/wav',
      candidates: ['lá cờ', 'ná cờ'],
      targetText: 'lá cờ',
      learnerProfile: 'NORTH_STANDARD',
      ageBand: '4-6',
      correlationId: randomUUID(),
      timeoutMs: 3_000,
    });
    assert.equal(ok24s.overallVerdict, 'CORRECT');
    assert.equal(observedMaxDurationField, '3');

    await assert.rejects(
      () =>
        proxyPronunciationQuick({
          speechBase,
          audioBytes: makeSilentWav16kMono(3.2),
          mimeType: 'audio/wav',
          candidates: ['lá cờ'],
          targetText: 'lá cờ',
          learnerProfile: 'NORTH_STANDARD',
          ageBand: '4-6',
          correlationId: randomUUID(),
          timeoutMs: 3_000,
        }),
      (err: { code?: string; status?: number }) =>
        err.code === 'AUDIO_TOO_LONG' && err.status === 422,
    );
  } finally {
    await new Promise<void>(resolveClose => stubSpeech.close(() => resolveClose()));
  }
});
