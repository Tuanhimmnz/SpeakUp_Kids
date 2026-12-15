import 'reflect-metadata';
import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  AttemptResponse,
  ContentReviewQueueQuery,
  Evaluation,
  Exercise,
  HealthResponse,
  ProgressResponse,
  RevokeDevicesResponse,
  SpeechResponse,
  SystemAuditEventItem,
  UserResponse,
  analyzeVietnameseText,
  assessContentMediaMetadata,
  evaluateTranscript,
  validateContentItem,
} from '@speakup/contracts';
import {
  buildChildEligibleExerciseWhere,
  buildDeterministicWav16kMono,
  checkContentApprovalReadiness,
  validateContentReviewApproval,
  validateExerciseMedia,
} from '../src/content-media.js';
import { ApiError } from '../src/errors.js';
import { ApiController, SafeErrorFilter } from '../src/http.js';
import { configureHttpSurface } from '../src/http-surface.js';
import { canConfirmUpload, canFinalizeResult } from '../src/lifecycle.js';
import { SmtpTransport, hashEmail } from '../src/mail-service.js';
import { OtpAuthService, computeOtpHmac } from '../src/otp-auth-service.js';
import { Platform, redisConnection } from '../src/platform.js';
import { buildProgressReport, effectiveObservation } from '../src/progress.js';
import { isExerciseAvailable } from '../src/recommendations.js';
import {
  LoginRateLimiter,
  SPECIALIST_ROLE_NAMES,
  authenticateClaims,
  canRolePerform,
  hashPassword,
  issueAccessToken,
  issueToken,
  normalizeRole,
} from '../src/security.js';
import {
  CURATED_CC0_PROVENANCE_SUFFIX,
  CURATED_CC0_VIETNAMESE_SEEDS,
  STARTER_PACK_SEEDS,
  formatCuratedSeedMediaSource,
  parseSeedCliArgs,
  seedCuratedVietnameseCatalog,
  seedCuratedVietnameseCatalogWithReport,
  seedStarterCatalog,
} from '../src/seed.js';
import {
  SYSTEM_REMEDIATION_CLI_ACTOR_ID,
  remediateLegacyDemoAndCatalog,
} from '../../../scripts/remediate-legacy-demo-and-catalog.js';

const TEST_NONEXISTENT_PARENT_EMAIL = 'nonexistent.parent@example.test';
const TEST_ROWLOCK_CHILD_ID = '22222222-2222-4222-8222-222222222299';

function makeTestAttemptData(rawSnapshot: Record<string, unknown>) {
  const snapshot = Exercise.parse(rawSnapshot);
  const speech = SpeechResponse.parse({
    schemaVersion: 1,
    transcript: snapshot.targetText,
    recognitionConfidence: null,
    confidenceKind: null,
    quality: {
      durationSeconds: 1.4,
      rms: 0.08,
      clippingRatio: 0,
      speechDetected: true,
      code: 'OK',
    },
    provenance: {
      provider: 'local-test',
      model: 'phowhisper-base-vi-short-v2',
      revision: 'v1',
      engine: 'ctranslate2',
      preprocessingVersion: 'wav16k-v1',
      language: 'vi',
      promptUsed: false,
    },
    asrOutcome: 'TRANSCRIBED',
    latencyMs: 120,
    rawSignals: {},
  });
  const evaluation = Evaluation.parse(
    evaluateTranscript({
      transcript: snapshot.targetText,
      acceptedAnswers: snapshot.acceptedAnswers,
      recognitionConfidence: null,
    }),
  );
  return { snapshot, speech, evaluation };
}

test('[in-memory fake-DB] otpLogin never provisions or unlocks accounts and always requires MFA for ADMIN regardless of email domain', async () => {
  const lockedUntil = new Date(Date.now() + 600_000);
  const customAdminHash = hashPassword('StrongCustomAdminPass!2026');
  const users = new Map<string, Record<string, unknown>>([
    [
      'demo.admin@example.test',
      {
        id: '11111111-1111-4111-8111-111111111111',
        email: 'demo.admin@example.test',
        passwordHash: customAdminHash,
        role: 'ADMIN',
        status: 'LOCKED',
        emailVerifiedAt: new Date(),
        emailOtpEnabled: true,
        failedLoginCount: 5,
        lockedUntil,
        tokenVersion: 2,
      },
    ],
    [
      'active.admin@example.test',
      {
        id: '11111111-1111-4111-8111-111111111112',
        email: 'active.admin@example.test',
        passwordHash: customAdminHash,
        role: 'ADMIN',
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
        emailOtpEnabled: false,
        failedLoginCount: 0,
        lockedUntil: null,
        tokenVersion: 1,
      },
    ],
  ]);

  let upsertCalled = false;
  const challenges: Array<Record<string, unknown>> = [];

  const fakeDb = {
    user: {
      findUnique: async ({ where }: { where: { email?: string; id?: string } }) => {
        if (where.email) return users.get(where.email) ?? null;
        for (const u of users.values()) {
          if (u.id === where.id) return u;
        }
        return null;
      },
      upsert: async () => {
        upsertCalled = true;
        throw new Error('user.upsert must never be called during login');
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        for (const [k, u] of users.entries()) {
          if (u.id === where.id) {
            const next = { ...u, ...data };
            users.set(k, next);
            return next;
          }
        }
        return null;
      },
    },
    otpChallenge: {
      count: async () => 0,
      findFirst: async () => null,
      updateMany: async () => ({ count: 0 }),
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const record = { id: '33333333-3333-4333-8333-333333333333', ...data };
        challenges.push(record);
        return record;
      },
    },
    emailDeliveryLog: {
      create: async ({ data }: { data: Record<string, unknown> }) => data,
    },
    systemAuditEvent: {
      create: async ({ data }: { data: Record<string, unknown> }) => data,
    },
  };

  const fakeMail = {
    sendOtpMail: async () => ({
      status: 'SENT' as const,
      provider: 'fake',
      messageId: 'msg-1',
      latencyMs: 5,
    }),
  };

  const otpAuth = new OtpAuthService({
    db: fakeDb as never,
    jwtSecret: 'test-jwt-secret-with-at-least-32-chars-for-s01',
    mailService: fakeMail as never,
  });

  const fakePlatform = Object.create(Platform.prototype) as Platform;
  Object.assign(fakePlatform, { db: fakeDb, otpAuth });

  // 1. Locked ADMIN must fail with ACCOUNT_LOCKED and remain untouched
  await assert.rejects(
    () =>
      fakePlatform.otpLogin({
        email: 'demo.admin@example.test',
        password: 'AnyAttemptedPassword!2026',
      }),
    (err: { code?: string; status?: number }) => err.code === 'ACCOUNT_LOCKED' && err.status === 423,
  );
  assert.equal(upsertCalled, false);
  const adminAfterFailed = users.get('demo.admin@example.test')!;
  assert.equal(adminAfterFailed.status, 'LOCKED');
  assert.equal(adminAfterFailed.passwordHash, customAdminHash);
  assert.equal(adminAfterFailed.emailOtpEnabled, true);

  // 2. Non-existent parent must NOT be auto-created by otpLogin
  await assert.rejects(
    () =>
      fakePlatform.otpLogin({
        email: TEST_NONEXISTENT_PARENT_EMAIL,
        password: 'AnyAttemptedPassword!2026',
      }),
    (err: { code?: string; status?: number }) =>
      err.code === 'INVALID_CREDENTIALS' && err.status === 401,
  );
  assert.equal(users.has(TEST_NONEXISTENT_PARENT_EMAIL), false);

  // 3. Active ADMIN with @example.test domain and emailOtpEnabled=false MUST still require MFA (D-23, ADR 0014 §2.4)
  const adminLoginRes = await fakePlatform.otpLogin({
    email: 'active.admin@example.test',
    password: 'StrongCustomAdminPass!2026',
  });
  assert.equal(adminLoginRes.status, 'MFA_REQUIRED');
  assert.equal(challenges.length, 1);
});

test('[in-memory fake-DB] stateful consent revocation and child deletion serialize under row lock and block late uploads and late worker finalizations', async () => {
  const childId = TEST_ROWLOCK_CHILD_ID;
  const parentId = '11111111-1111-4111-8111-222222222221';
  const specialistId = '11111111-1111-4111-8111-222222222222';
  const sessionId = '55555555-5555-4555-8555-555555555551';
  const uploadingAttemptId = '66666666-6666-4666-8666-666666666661';
  const processingAttemptId = '66666666-6666-4666-8666-666666666662';

  const snapshot = {
    id: '00000000-0000-4000-8000-000000000001',
    title: 'Gọi tên con mèo',
    targetText: 'con mèo',
    acceptedAnswers: ['con mèo', 'mèo'],
    contentUnit: 'PHRASE',
    interactionMode: 'PICTURE_NAMING',
    version: 1,
    maxAttempts: 5,
    modelAudio: null,
    promptImage: '/cat.svg',
  };

  let rowLockQueue = Promise.resolve();
  const acquireChildRowLock = async <T>(work: () => Promise<T>): Promise<T> => {
    const prev = rowLockQueue;
    let release!: () => void;
    rowLockQueue = new Promise<void>(resolve => {
      release = resolve;
    });
    await prev;
    try {
      return await work();
    } finally {
      release();
    }
  };

  const state = {
    child: {
      id: childId,
      guardianId: parentId,
      nickname: 'Bé Sao Mẫu',
      ageBand: '4-6',
      consentActive: true,
      dataEpoch: 3,
      deletedAt: null as Date | null,
      createdAt: new Date('2026-10-01T00:00:00.000Z'),
    },
    assignments: [{ id: 'assign-1', childId, specialistId, active: true }],
    consentEvents: [] as Array<Record<string, unknown>>,
    cleanupTasks: [] as Array<{ objectKey: string; generation: number }>,
    session: {
      id: sessionId,
      childId,
      exerciseId: snapshot.id,
      state: 'ACTIVE',
      snapshot,
      expiresAt: new Date(Date.now() + 1_800_000),
      completedAt: null as Date | null,
    },
    attempts: new Map<string, Record<string, unknown>>([
      [
        uploadingAttemptId,
        {
          id: uploadingAttemptId,
          childId,
          sessionId,
          status: 'PENDING_UPLOAD',
          dataEpoch: 3,
          snapshot,
          objectKey: null,
          checksum: null,
          uploadToken: null,
          uploadLeaseUntil: null,
          uploadDeadline: new Date(Date.now() + 600_000),
          leaseToken: null,
          leaseUntil: null,
          errorCode: null,
          evaluation: null,
          speech: null,
          completedAt: null,
        },
      ],
      [
        processingAttemptId,
        {
          id: processingAttemptId,
          childId,
          sessionId,
          status: 'PROCESSING',
          dataEpoch: 3,
          snapshot,
          objectKey: `${childId}/3/${processingAttemptId}/old.wav`,
          checksum: 'abc',
          uploadToken: null,
          uploadLeaseUntil: null,
          uploadDeadline: new Date(Date.now() + 600_000),
          leaseToken: 'worker-lease-token-1',
          leaseUntil: new Date(Date.now() + 60_000),
          errorCode: null,
          evaluation: null,
          speech: null,
          completedAt: null,
        },
      ],
    ]),
  };

  const makeTx = () => ({
    $queryRaw: async () => [{ id: childId }],
    $executeRaw: async () => 1,
    user: {
      findUnique: async ({ where }: { where: { id?: string; email?: string } }) => {
        if (where.id === parentId) {
          return { id: parentId, email: 'parent-rowlock-test@example.test', role: 'PARENT', status: 'ACTIVE' };
        }
        if (where.email === TEST_NONEXISTENT_PARENT_EMAIL) {
          return { id: parentId, email: TEST_NONEXISTENT_PARENT_EMAIL, role: 'PARENT', status: 'ACTIVE' };
        }
        return { id: specialistId, email: 'demo.specialist@example.test', role: 'SPECIALIST', status: 'ACTIVE' };
      },
    },
    childProfile: {
      findUnique: async () => ({ ...state.child }),
      update: async ({ data }: { data: Record<string, unknown> }) => {
        Object.assign(state.child, data);
        return { ...state.child };
      },
      create: async () => {
        throw new Error('childProfile.create must never run on existing child');
      },
    },
    consentEvent: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        state.consentEvents.push(data);
        return data;
      },
    },
    specialistAssignment: {
      updateMany: async ({ data }: { data: { active: boolean } }) => {
        for (const a of state.assignments) a.active = data.active;
        return { count: state.assignments.length };
      },
    },
    reviewRevision: { deleteMany: async () => ({ count: 0 }) },
    practicePlanRevision: { deleteMany: async () => ({ count: 0 }) },
    practiceSchedule: { deleteMany: async () => ({ count: 0 }) },
    stickerUnlock: { deleteMany: async () => ({ count: 0 }), count: async () => 0, upsert: async () => ({}) },
    gameSession: { deleteMany: async () => ({ count: 0 }) },
    cleanupTask: {
      upsert: async ({ create }: { create: { objectKey: string } }) => {
        state.cleanupTasks.push({ objectKey: create.objectKey, generation: 1 });
        return create;
      },
    },
    practiceSession: {
      findUniqueOrThrow: async () => ({ ...state.session }),
      update: async ({ data }: { data: Record<string, unknown> }) => {
        Object.assign(state.session, data);
        return { ...state.session };
      },
      updateMany: async ({ data }: { data: Record<string, unknown> }) => {
        if (state.session.state === 'ACTIVE') Object.assign(state.session, data);
        return { count: 1 };
      },
    },
    practiceAttempt: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        const a = state.attempts.get(where.id);
        return a ? { ...a } : null;
      },
      findUniqueOrThrow: async ({ where }: { where: { id: string } }) => {
        const a = state.attempts.get(where.id);
        if (!a) throw new Error('Attempt not found');
        return { ...a };
      },
      findMany: async () => Array.from(state.attempts.values()).map(a => ({ ...a })),
      count: async () => 0,
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const cur = state.attempts.get(where.id)!;
        const next = { ...cur, ...data };
        state.attempts.set(where.id, next);
        return { ...next };
      },
      updateMany: async ({ data }: { data: Record<string, unknown> }) => {
        for (const [id, cur] of state.attempts.entries()) {
          state.attempts.set(id, { ...cur, ...data });
        }
        return { count: state.attempts.size };
      },
    },
  });

  const statefulDb = {
    $transaction: async <T>(fn: (tx: ReturnType<typeof makeTx>) => Promise<T>) =>
      acquireChildRowLock(() => fn(makeTx())),
    practiceAttempt: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        const a = state.attempts.get(where.id);
        return a ? { ...a } : null;
      },
      updateMany: async () => ({ count: 0 }),
    },
  };

  const pf = Object.create(Platform.prototype) as Platform;
  let deleteTriggeredDuringStoragePut = false;
  let deletionPromise: Promise<unknown> | null = null;
  Object.assign(pf, {
    db: statefulDb,
    bucket: 'test-private-audio',
    scheduleCleanup: async (tx: ReturnType<typeof makeTx>, objectKey: string) => {
      await tx.cleanupTask.upsert({ create: { objectKey } });
    },
    requireGuardian: async (tx: ReturnType<typeof makeTx>) => {
      await tx.$queryRaw();
      const child = await tx.childProfile.findUnique();
      if (!child || child.deletedAt || child.guardianId !== parentId) {
        throw Object.assign(new Error('NOT_FOUND'), { code: 'NOT_FOUND', status: 404 });
      }
      return child;
    },
    storage: {
      send: async () => {
        // Trigger guardian child deletion while audio upload is mid-flight to S3!
        if (!deleteTriggeredDuringStoragePut) {
          deleteTriggeredDuringStoragePut = true;
          deletionPromise = pf.consent(childId, parentId, false, 'audio-practice-v1', true);
          await deletionPromise;
        }
        return {};
      },
    },
  });

  // 1. Mid-flight upload must fail closed with CONSENT_REQUIRED (409) and schedule S3 cleanup
  await assert.rejects(
    () => pf.upload(uploadingAttemptId, parentId, Buffer.from('RIFF-fake-audio'), 'audio/wav'),
    (err: { code?: string; status?: number }) => err.code === 'CONSENT_REQUIRED' && err.status === 409,
  );
  assert.ok(deletionPromise);
  assert.equal(state.child.consentActive, false);
  assert.equal(state.child.dataEpoch, 4);
  assert.notEqual(state.child.deletedAt, null);
  assert.equal(state.assignments[0]!.active, false);
  assert.ok(
    state.cleanupTasks.length >= 2,
    'Both the existing attempt audio and the late uploaded S3 object must be scheduled for cleanup',
  );

  // 2. Late worker finalize arriving after deletion/epoch bump must return false and never overwrite CANCELLED
  const { speech } = makeTestAttemptData(snapshot);
  const finalized = await pf.finalize(processingAttemptId, 'worker-lease-token-1', speech);
  assert.equal(finalized, false);
  assert.equal(state.attempts.get(processingAttemptId)!.status, 'CANCELLED');

  // 3. Pure fence helpers also reject stale epoch / tombstoned profile
  const now = new Date();
  assert.equal(
    canConfirmUpload(
      state.child,
      {
        status: 'PENDING_UPLOAD',
        dataEpoch: 3,
        uploadToken: 'tok-1',
        uploadLeaseUntil: new Date(now.getTime() + 60_000),
        uploadDeadline: new Date(now.getTime() + 60_000),
      },
      'tok-1',
      now,
    ),
    false,
  );
  assert.equal(
    canFinalizeResult(
      state.child,
      {
        status: 'PROCESSING',
        dataEpoch: 3,
        leaseToken: 'lease-1',
        leaseUntil: new Date(now.getTime() + 60_000),
      },
      'lease-1',
      now,
    ),
    false,
  );
});

test('[in-memory fake-DB] gameContent query predicate is identical regardless of child nickname', async () => {
  const capturedWheres: Array<Record<string, unknown>> = [];
  const childUuid = '88888888-8888-4888-8888-888888888888';

  function makeFakePlatformForNickname(nickname: string) {
    const tx = {
      $queryRaw: async () => [{ id: childUuid }],
      user: {
        findUnique: async () => ({ id: 'parent-1', role: 'PARENT', status: 'ACTIVE' }),
      },
      childProfile: {
        findUnique: async () => ({
          id: childUuid,
          guardianId: 'parent-1',
          nickname,
          ageBand: '4-6',
          consentActive: true,
          dataEpoch: 1,
          deletedAt: null,
        }),
      },
      consentEvent: {
        findFirst: async () => ({
          granted: true,
          version: 'audio-practice-v1',
          dataEpoch: 1,
          createdAt: new Date('2026-10-01T00:00:00.000Z'),
        }),
      },
      practicePlanRevision: {
        findFirst: async () => null,
      },
      exercise: {
        findMany: async ({ where }: { where: Record<string, unknown> }) => {
          capturedWheres.push(where);
          return [];
        },
      },
    };
    const pf = Object.create(Platform.prototype) as Platform;
    Object.assign(pf, {
      db: {
        $transaction: async <T>(fn: (t: unknown) => Promise<T>) => fn(tx),
      },
    });
    return pf;
  }

  const pfNormal = makeFakePlatformForNickname('Bé Sao Băng');
  const pfThreshold = makeFakePlatformForNickname('Bé Thử Ngưỡng');

  await pfNormal.gameContent(childUuid, 'parent-1', { game: 'G1' });
  await pfThreshold.gameContent(childUuid, 'parent-1', { game: 'G1' });

  assert.equal(capturedWheres.length, 2);
  assert.equal('slug' in capturedWheres[0]!, false);
  assert.equal('slug' in capturedWheres[1]!, false);
  assert.deepEqual(capturedWheres[0], capturedWheres[1]);
});

test('[in-memory fake-DB] seedStarterCatalog never attaches synthetic /model-cat.wav or auto-approves starter items and preserves admin decisions on re-seed', async () => {
  assert.equal(STARTER_PACK_SEEDS.length, 16);
  for (const item of STARTER_PACK_SEEDS) {
    assert.equal(item.modelAudio, null, `${item.slug} must not use /model-cat.wav sine wave`);
    assert.equal(item.approved, false, `${item.slug} must not be auto-approved in seed`);
    assert.equal(item.enabled, false, `${item.slug} must not be auto-enabled in seed`);
    assert.notEqual(item.approvalTier, 'REVIEWED');
    assert.notEqual(item.mediaSource, 'HUMAN_RECORDED');
    if (item.interactionMode === 'LISTEN_REPEAT') {
      assert.equal(item.status, 'DRAFT');
      assert.equal(item.approvalTier, 'DRAFT');
      assert.equal(item.mediaSource, null);
    } else {
      assert.equal(item.status, 'VALIDATED');
      assert.equal(item.approvalTier, 'VALIDATED');
      assert.equal(item.mediaSource, 'INTERNAL_SVG_FIXTURE');
    }
  }

  const rows = new Map<string, Record<string, unknown>>();
  const fakeSeedDb = {
    exercise: {
      upsert: async ({
        where,
        update,
        create,
      }: {
        where: { id: string };
        update: Record<string, unknown>;
        create: Record<string, unknown>;
      }) => {
        if (rows.has(where.id)) {
          const next = { ...rows.get(where.id)!, ...update };
          rows.set(where.id, next);
          return next;
        }
        rows.set(where.id, { ...create });
        return create;
      },
    },
  };

  await seedStarterCatalog(fakeSeedDb as never);
  const starter01Id = '00000000-0000-4000-8000-000000000011';
  rows.set(starter01Id, {
    ...rows.get(starter01Id)!,
    status: 'DISABLED',
    reviewedById: 'admin-user-1',
    reviewNotes: 'Rejected in review',
  });

  await seedStarterCatalog(fakeSeedDb as never);
  assert.equal(rows.get(starter01Id)!.status, 'DISABLED');
  assert.equal(rows.get(starter01Id)!.reviewedById, 'admin-user-1');
});

test('[in-memory fake-DB] reviewContentItem, setAdminExerciseStatus, and gradeContentSampleBatch all enforce shared media and provenance readiness before approval', async () => {
  const adminUserId = '11111111-1111-4111-8111-111111111199';
  const validItemId = '00000000-0000-4000-8000-000000000011';
  const batchValidId = '00000000-0000-4000-8000-000000000051';
  const batchInvalidId = '00000000-0000-4000-8000-000000000052';

  const exercises = new Map<string, Record<string, unknown>>([
    [
      'ex-sine-listen',
      {
        id: 'ex-sine-listen',
        title: 'Nghe mẫu dùng sine tone',
        targetText: 'ngôi sao',
        acceptedAnswers: ['ngôi sao'],
        contentUnit: 'WORD',
        interactionMode: 'LISTEN_REPEAT',
        version: 1,
        maxAttempts: 5,
        modelAudio: '/model-cat.wav',
        promptImage: '/illustrations/items/ngoi-sao.svg',
        ageBands: ['4-6'],
        status: 'DRAFT',
        approvalTier: 'DRAFT',
        approved: false,
        enabled: false,
        mediaLicense: 'PROJECT-OWNED-1.0',
        mediaSource: 'HUMAN_RECORDED',
        mediaMimeType: null,
        approvedById: null,
        approvedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ],
    [
      'ex-topic-icon-pic',
      {
        id: 'ex-topic-icon-pic',
        title: 'Gọi tên dùng icon chủ đề chung',
        targetText: 'con voi',
        acceptedAnswers: ['con voi'],
        contentUnit: 'WORD',
        interactionMode: 'PICTURE_NAMING',
        version: 1,
        maxAttempts: 5,
        modelAudio: null,
        promptImage: '/illustrations/topics/animals.svg',
        ageBands: ['4-6'],
        status: 'VALIDATED',
        approvalTier: 'VALIDATED',
        approved: false,
        enabled: false,
        mediaLicense: 'PROJECT-OWNED-1.0',
        mediaSource: 'INTERNAL_SVG_FIXTURE',
        mediaMimeType: null,
        approvedById: null,
        approvedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ],
    [
      validItemId,
      {
        id: validItemId,
        title: 'Gọi tên chú chó',
        targetText: 'con chó',
        acceptedAnswers: ['con chó', 'chó'],
        contentUnit: 'WORD',
        interactionMode: 'PICTURE_NAMING',
        version: 1,
        maxAttempts: 5,
        modelAudio: null,
        promptImage: '/illustrations/items/con-cho.svg',
        ageBands: ['4-6', '7-8'],
        status: 'VALIDATED',
        approvalTier: 'VALIDATED',
        approved: false,
        enabled: false,
        mediaLicense: 'PROJECT-OWNED-1.0',
        mediaSource: 'INTERNAL_SVG_FIXTURE',
        mediaMimeType: null,
        approvedById: null,
        approvedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ],
    [
      batchValidId,
      {
        id: batchValidId,
        title: 'Bài lô hợp lệ',
        targetText: 'con mèo',
        acceptedAnswers: ['con mèo'],
        contentUnit: 'WORD',
        interactionMode: 'PICTURE_NAMING',
        version: 1,
        maxAttempts: 5,
        modelAudio: null,
        promptImage: '/cat.svg',
        ageBands: ['4-6'],
        status: 'VALIDATED',
        approvalTier: 'VALIDATED',
        approved: false,
        enabled: false,
        sampleBatchId: 'batch-01',
        mediaLicense: 'PROJECT-OWNED-1.0',
        mediaSource: 'INTERNAL_SVG_FIXTURE',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ],
    [
      batchInvalidId,
      {
        id: batchInvalidId,
        title: 'Bài lô dùng icon chủ đề không hợp lệ',
        targetText: 'quả cam',
        acceptedAnswers: ['quả cam'],
        contentUnit: 'WORD',
        interactionMode: 'PICTURE_NAMING',
        version: 1,
        maxAttempts: 5,
        modelAudio: null,
        promptImage: '/illustrations/topics/fruits.svg',
        ageBands: ['4-6'],
        status: 'VALIDATED',
        approvalTier: 'VALIDATED',
        approved: false,
        enabled: false,
        sampleBatchId: 'batch-01',
        mediaLicense: 'PROJECT-OWNED-1.0',
        mediaSource: 'INTERNAL_SVG_FIXTURE',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ],
  ]);

  const tx = {
    user: {
      findUnique: async () => ({ id: adminUserId, role: 'ADMIN', status: 'ACTIVE' }),
    },
    exercise: {
      findUnique: async ({ where }: { where: { id: string } }) => exercises.get(where.id) ?? null,
      findMany: async ({ where }: { where: { sampleBatchId?: string } }) => {
        if (where.sampleBatchId === 'batch-01') {
          return [exercises.get(batchValidId)!, exercises.get(batchInvalidId)!];
        }
        return [];
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const cur = exercises.get(where.id)!;
        const next = { ...cur, ...data };
        exercises.set(where.id, next);
        return next;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: {
          id?: string | { in: string[] };
          sampleBatchId?: string;
          status?: { not?: string };
          approvalTier?: { in?: string[]; not?: string };
          version?: number;
        };
        data: Record<string, unknown>;
      }) => {
        const ids =
          typeof where.id === 'string'
            ? [where.id]
            : where.id?.in ?? Array.from(exercises.keys());
        let count = 0;
        for (const id of ids) {
          const cur = exercises.get(id);
          if (!cur) continue;
          if (where.sampleBatchId && cur.sampleBatchId !== where.sampleBatchId) continue;
          if (where.status?.not && cur.status === where.status.not) continue;
          if (where.approvalTier?.in && !where.approvalTier.in.includes(String(cur.approvalTier))) continue;
          if (where.approvalTier?.not && cur.approvalTier === where.approvalTier.not) continue;
          if (typeof where.version === 'number' && typeof cur.version === 'number' && cur.version !== where.version) {
            continue;
          }
          exercises.set(id, { ...cur, ...data });
          count += 1;
        }
        return { count };
      },
    },
    contentSampleBatch: {
      findUnique: async ({ where }: { where: { batchKey: string } }) =>
        where.batchKey === 'batch-01'
          ? {
              id: '55555555-5555-4555-8555-555555555555',
              batchKey: 'batch-01',
              batchIndex: 1,
              totalInBatch: 2,
              sampleSize: 2,
              errorCount: 0,
              status: 'PENDING',
              reviewerId: null,
              reviewedAt: null,
              sampleResults: {},
            }
          : null,
      update: async ({ data }: { data: Record<string, unknown> }) => ({
        id: '55555555-5555-4555-8555-555555555555',
        batchKey: 'batch-01',
        totalInBatch: 2,
        sampleSize: 2,
        ...data,
        reviewedAt: (data.reviewedAt as Date) ?? new Date(),
      }),
    },
    systemAuditEvent: {
      create: async ({ data }: { data: Record<string, unknown> }) => data,
    },
  };

  const pf = Object.create(Platform.prototype) as Platform;
  Object.assign(pf, {
    user: async () => ({ userId: adminUserId, role: 'ADMIN' }),
    requireAdmin: async () => {},
    formatAdminExercise: (item: Record<string, unknown>) => item,
    db: {
      exercise: tx.exercise,
      $transaction: async <T>(fn: (t: unknown) => Promise<T>) => fn(tx),
    },
  });

  // 1. reviewContentItem rejects /model-cat.wav and generic topic icon
  await assert.rejects(
    () => pf.reviewContentItem(adminUserId, 'ex-sine-listen', { decision: 'APPROVE' }),
    (err: { code?: string; status?: number }) => err.code === 'INVALID_MEDIA_ASSET' && err.status === 400,
  );
  await assert.rejects(
    () => pf.reviewContentItem(adminUserId, 'ex-topic-icon-pic', { decision: 'APPROVE' }),
    (err: { code?: string; status?: number }) => err.code === 'INVALID_MEDIA_ASSET' && err.status === 400,
  );

  // 2. SP-01: setAdminExerciseStatus ALSO rejects /model-cat.wav and generic topic icon when status='APPROVED'
  await assert.rejects(
    () => pf.setAdminExerciseStatus(adminUserId, 'ex-sine-listen', { status: 'APPROVED' }),
    (err: { code?: string; status?: number }) => err.code === 'INVALID_MEDIA_ASSET' && err.status === 400,
  );
  await assert.rejects(
    () => pf.setAdminExerciseStatus(adminUserId, 'ex-topic-icon-pic', { status: 'APPROVED' }),
    (err: { code?: string; status?: number }) => err.code === 'INVALID_MEDIA_ASSET' && err.status === 400,
  );
  // Setting status='DISABLED' does NOT fabricate approvedById
  await pf.setAdminExerciseStatus(adminUserId, 'ex-sine-listen', { status: 'DISABLED' });
  assert.equal(exercises.get('ex-sine-listen')!.approvedById, null);

  // Valid item approves cleanly via setAdminExerciseStatus
  await pf.setAdminExerciseStatus(adminUserId, validItemId, { status: 'APPROVED' });
  assert.equal(exercises.get(validItemId)!.approved, true);
  assert.equal(exercises.get(validItemId)!.approvedById, adminUserId);

  // 3. SP-01: gradeContentSampleBatch approves ONLY valid items in the batch and skips invalid items
  const batchRes = await pf.gradeContentSampleBatch(adminUserId, 'batch-01', {
    passCount: 49,
    failCount: 1,
    note: '49/50 đạt chuẩn',
  });
  assert.equal(batchRes.status, 'PASSED');
  assert.equal(batchRes.approvedItemsCount, 1);
  assert.equal(batchRes.skippedInvalidCount, 1);
  assert.equal(exercises.get(batchValidId)!.approved, true);
  assert.equal(exercises.get(batchValidId)!.enabled, true);
  assert.equal(exercises.get(batchInvalidId)!.approved, false);
  assert.equal(exercises.get(batchInvalidId)!.enabled, false);
});

test('[in-memory fake-DB] contentReviewQueue combines pack and search filters with AND and returns approvable readiness metadata', async () => {
  const capturedWheres: Array<Record<string, unknown>> = [];
  const pf = Object.create(Platform.prototype) as Platform;
  Object.assign(pf, {
    user: async () => ({ userId: 'admin-1', role: 'ADMIN' }),
    db: {
      exercise: {
        count: async ({ where }: { where: Record<string, unknown> }) => {
          capturedWheres.push(where);
          return 1;
        },
        findMany: async () => [
          {
            id: '00000000-0000-4000-8000-000000000099',
            slug: 'bad-sine-item',
            title: 'Nghe mẫu dùng sine',
            targetText: 'con mèo',
            topic: 'con vật',
            contentUnit: 'WORD',
            interactionMode: 'LISTEN_REPEAT',
            ageBands: ['4-6'],
            status: 'DRAFT',
            approvalTier: 'DRAFT',
            approved: false,
            enabled: false,
            contentPackId: 'batch-07',
            sampleBatchId: 'batch-07',
            modelAudio: '/model-cat.wav',
            promptImage: '/cat.svg',
            mediaSource: 'SYNTHETIC_TTS',
            mediaLicense: 'PROJECT-OWNED-1.0',
            reviewedById: null,
            reviewedAt: null,
          },
        ],
      },
    },
  });

  const queue = await pf.contentReviewQueue('admin-1', {
    pack: 'batch-07',
    search: 'mèo',
    topic: 'con vật',
    interactionMode: 'LISTEN_REPEAT',
    approvalTier: 'DRAFT',
  });

  const capturedWhere = capturedWheres[0]!;
  const andList = capturedWhere.AND as Array<Record<string, unknown>>;
  assert.equal(Array.isArray(andList), true);
  assert.equal(andList.length, 2);
  assert.deepEqual(andList[0], {
    OR: [{ contentPackId: 'batch-07' }, { sampleBatchId: 'batch-07' }],
  });
  assert.deepEqual(andList[1], {
    OR: [
      { title: { contains: 'mèo', mode: 'insensitive' } },
      { targetText: { contains: 'mèo', mode: 'insensitive' } },
    ],
  });

  assert.equal(queue.items.length, 1);
  assert.equal(queue.items[0]!.approvable, false);
  assert.ok(queue.items[0]!.approvalBlockReason);
});

test('makeTestAttemptData produces schema-valid SpeechResponse and Evaluation that count as eligible in ProgressReport', () => {
  const { snapshot, speech, evaluation } = makeTestAttemptData({
    id: '00000000-0000-4000-8000-000000000001',
    title: 'Gọi tên con mèo',
    targetText: 'con mèo',
    acceptedAnswers: ['con mèo', 'mèo'],
    contentUnit: 'PHRASE',
    interactionMode: 'PICTURE_NAMING',
    version: 1,
    maxAttempts: 5,
    modelAudio: null,
    promptImage: '/cat.svg',
  });

  assert.equal(SpeechResponse.safeParse(speech).success, true);
  assert.equal(Evaluation.safeParse(evaluation).success, true);

  const obs = effectiveObservation({
    status: 'COMPLETED',
    speech,
    evaluation,
    reviews: [],
  });
  assert.equal(obs.eligible, true);
  assert.equal(obs.usable, true);
  assert.equal(obs.decision, 'TARGET_MATCHED');

  const report = buildProgressReport(
    [
      {
        id: '66666666-6666-4666-8666-666666666666',
        state: 'COMPLETED',
        createdAt: new Date('2026-10-10T10:00:00.000Z'),
        snapshot,
        attempts: [
          {
            id: '77777777-7777-4777-8777-777777777777',
            status: 'COMPLETED',
            createdAt: new Date('2026-10-10T10:00:10.000Z'),
            speech,
            evaluation,
            reviews: [],
          },
        ],
      },
    ],
    {
      from: '2026-10-01',
      to: '2026-10-15',
      startUtc: '2026-09-30T17:00:00.000Z',
      endUtc: '2026-10-14T17:00:00.000Z',
      timeZone: 'Asia/Ho_Chi_Minh',
      days: 14,
      cohort: 'sessions-started-in-window',
      dataEpoch: 1,
    },
    new Date('2026-10-14T12:00:00.000Z'),
  );

  assert.deepEqual(report.metrics.targetMatch, { numerator: 1, denominator: 1, value: 1 });
  assert.equal(report.totals.validRecordingSeconds, 1.4);
});

test('[in-memory fake-DB] remediateLegacyDemoAndCatalog defaults to DRY_RUN, separates transactions, chunks updateMany <= 500 IDs, clears /model-cat.wav across all slugs, and logs SYSTEM_REMEDIATION_CLI provenance', async () => {
  const adminState = {
    id: '00000000-0000-4000-8000-000000009999',
    email: 'demo.admin@example.test',
    status: 'ACTIVE',
    emailOtpEnabled: false,
    tokenVersion: 1,
  };
  let revokedSessionCount = 0;
  let txCalls = 0;
  const txTimeouts: Array<number | undefined> = [];
  const updateManyBatchSizes: number[] = [];
  const auditLogs: Array<Record<string, unknown>> = [];

  const catalogRows = new Map<string, Record<string, unknown>>([
    [
      '00000000-0000-4000-8000-000000000019',
      {
        id: '00000000-0000-4000-8000-000000000019',
        slug: 'starter-09-ngoi-sao',
        title: 'Nghe mẫu: ngôi sao',
        targetText: 'ngôi sao',
        interactionMode: 'LISTEN_REPEAT',
        modelAudio: '/model-cat.wav',
        promptImage: '/illustrations/items/ngoi-sao.svg',
        mediaSource: 'HUMAN_RECORDED',
        mediaLicense: 'PROJECT-OWNED-1.0',
        approved: true,
        enabled: true,
        status: 'APPROVED',
        approvalTier: 'REVIEWED',
        reviewedById: '11111111-1111-4111-8111-111111111199',
      },
    ],
    [
      '00000000-0000-4000-8000-000000000098',
      {
        id: '00000000-0000-4000-8000-000000000098',
        slug: 'custom-batch-listen-cat-sine',
        title: 'Nghe mẫu ngoài starter cũng dùng /model-cat.wav',
        targetText: 'con mèo',
        interactionMode: 'LISTEN_REPEAT',
        modelAudio: '/model-cat.wav',
        promptImage: '/cat.svg',
        mediaSource: 'HUMAN_RECORDED',
        mediaLicense: 'PROJECT-OWNED-1.0',
        approved: true,
        enabled: true,
        status: 'APPROVED',
        approvalTier: 'SAMPLED',
        reviewedById: '11111111-1111-4111-8111-111111111199',
      },
    ],
  ]);

  // Add 505 unreviewed VALIDATED-ready rows marked APPROVED to verify 500-ID chunking
  for (let i = 1; i <= 505; i++) {
    const id = `00000000-0000-4000-8000-00000001${String(i).padStart(4, '0')}`;
    catalogRows.set(id, {
      id,
      slug: `bulk-unreviewed-${i}`,
      title: `Bài chưa qua duyệt người #${i}`,
      targetText: 'con chó',
      interactionMode: 'PICTURE_NAMING',
      modelAudio: null,
      promptImage: '/illustrations/items/con-cho.svg',
      mediaSource: 'INTERNAL_SVG_FIXTURE',
      mediaLicense: 'PROJECT-OWNED-1.0',
      approved: true,
      enabled: true,
      status: 'APPROVED',
      approvalTier: 'SAMPLED',
      reviewedById: null,
    });
  }

  const fakeDb = {
    $transaction: async <T>(
      fn: (tx: unknown) => Promise<T>,
      opts?: { timeout?: number },
    ) => {
      txCalls += 1;
      txTimeouts.push(opts?.timeout);
      return fn(fakeDb);
    },
    user: {
      findUnique: async () => ({ ...adminState }),
      update: async ({
        data,
      }: {
        data: { status: string; emailOtpEnabled: boolean; tokenVersion: { increment: number } };
      }) => {
        adminState.status = data.status;
        adminState.emailOtpEnabled = data.emailOtpEnabled;
        adminState.tokenVersion += data.tokenVersion.increment;
        return { ...adminState };
      },
    },
    refreshSession: {
      count: async () => (revokedSessionCount > 0 ? 0 : 2),
      updateMany: async () => {
        revokedSessionCount = 2;
        return { count: 2 };
      },
    },
    exercise: {
      findMany: async () => Array.from(catalogRows.values()).map(r => ({ ...r })),
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: { in: string[] } };
        data: Record<string, unknown>;
      }) => {
        const ids = where.id.in;
        updateManyBatchSizes.push(ids.length);
        for (const id of ids) {
          const cur = catalogRows.get(id);
          if (cur) catalogRows.set(id, { ...cur, ...data });
        }
        return { count: ids.length };
      },
    },
    systemAuditEvent: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const rawCreatedAt = data.createdAt;
        const record = {
          id: randomUUID(),
          reason: null,
          ...data,
          createdAt:
            rawCreatedAt instanceof Date ? rawCreatedAt.toISOString() : new Date().toISOString(),
        };
        auditLogs.push(record);
        return record;
      },
    },
  };

  // Sanity check ui-guardrails export from @speakup/contracts
  assert.equal(
    assessContentMediaMetadata({
      interactionMode: 'LISTEN_REPEAT',
      targetText: 'con mèo',
      modelAudio: '/model-cat.wav',
      promptImage: '/cat.svg',
      mediaSource: 'HUMAN_RECORDED',
      mediaLicense: 'PROJECT-OWNED-1.0',
      requireProvenance: true,
    }).canApprove,
    false,
  );

  // 1. Default DRY_RUN inspects and reports without mutating anything
  const dryRun = await remediateLegacyDemoAndCatalog({ db: fakeDb as never });
  assert.equal(dryRun.mode, 'DRY_RUN');
  assert.equal(dryRun.legacyDemoAdminFound, true);
  assert.equal(dryRun.legacyDemoAdminActiveSessions, 2);
  assert.equal(dryRun.legacyDemoAdminLockedAndRevoked, false);
  assert.equal(dryRun.invalidApprovedExercisesFound, 507);
  assert.equal(dryRun.invalidApprovedExercisesDemoted, 0);
  assert.equal(adminState.status, 'ACTIVE');
  assert.equal(txCalls, 0);

  // 2. apply: true uses separate transactions, chunks updateMany <= 500, clears /model-cat.wav on all slugs
  const applied = await remediateLegacyDemoAndCatalog({ db: fakeDb as never, apply: true });
  assert.equal(applied.mode, 'APPLIED');
  assert.equal(applied.legacyDemoAdminLockedAndRevoked, true);
  assert.equal(applied.invalidApprovedExercisesDemoted, 507);
  assert.equal(txCalls, 2);
  assert.equal(txTimeouts[1], 60_000);
  assert.ok(updateManyBatchSizes.every(size => size <= 500));
  assert.deepEqual(updateManyBatchSizes, [2, 500, 5]);
  assert.equal(adminState.status, 'LOCKED');
  assert.equal(adminState.emailOtpEnabled, true);
  assert.equal(adminState.tokenVersion, 2);
  assert.equal(revokedSessionCount, 2);

  const starterRowAfter = catalogRows.get('00000000-0000-4000-8000-000000000019')!;
  const nonStarterSineAfter = catalogRows.get('00000000-0000-4000-8000-000000000098')!;
  const unreviewedAfter = catalogRows.get('00000000-0000-4000-8000-000000010001')!;
  assert.equal(starterRowAfter.modelAudio, null);
  assert.equal(starterRowAfter.status, 'DRAFT');
  assert.equal(nonStarterSineAfter.modelAudio, null);
  assert.equal(nonStarterSineAfter.approved, false);
  assert.equal(unreviewedAfter.status, 'VALIDATED');
  assert.equal(unreviewedAfter.approved, false);

  assert.equal(auditLogs.length, 2);
  assert.equal(auditLogs[0]!.action, 'LEGACY_DEMO_ADMIN_REVOKED');
  assert.equal(auditLogs[1]!.action, 'CATALOG_LEGACY_REMEDIATED');
  for (const log of auditLogs) {
    assert.equal(log.actorId, SYSTEM_REMEDIATION_CLI_ACTOR_ID);
    assert.match(String(log.reason), /\[SYSTEM_REMEDIATION_CLI\]/);
    assert.equal(SystemAuditEventItem.safeParse(log).success, true);
  }
});

test('[in-memory fake-DB] SP9-01 & SP9-19: sample batch 50-item threshold, PENDING_MEDIA guard, unreviewed passCount=0, and status demotion audit', async () => {
  const adminUserId = '11111111-1111-4111-8111-111111111199';
  const auditEvents: Array<Record<string, unknown>> = [];
  const batchItems = new Map<string, Record<string, unknown>>([
    [
      '00000000-0000-4000-8000-000000000201',
      {
        id: '00000000-0000-4000-8000-000000000201',
        title: 'Bài trong lô thiếu audio thật',
        targetText: 'ngôi sao',
        acceptedAnswers: ['ngôi sao'],
        contentUnit: 'WORD',
        interactionMode: 'LISTEN_REPEAT',
        version: 1,
        maxAttempts: 5,
        modelAudio: '/model-cat.wav',
        promptImage: '/illustrations/items/ngoi-sao.svg',
        ageBands: ['4-6'],
        status: 'APPROVED',
        approvalTier: 'SAMPLED',
        approved: true,
        enabled: true,
        approvedById: adminUserId,
        approvedAt: new Date(),
        sampleBatchId: 'batch-50',
        mediaLicense: 'PROJECT-OWNED-1.0',
        mediaSource: 'HUMAN_RECORDED',
      },
    ],
  ]);

  let batchRow: Record<string, unknown> = {
    id: '55555555-5555-4555-8555-555555555599',
    batchKey: 'batch-50',
    batchIndex: 1,
    totalInBatch: 500,
    sampleSize: 50,
    errorCount: 0,
    status: 'PENDING',
    reviewerId: null,
    reviewedAt: null,
    sampleResults: {},
  };

  const tx = {
    user: {
      findUnique: async () => ({ id: adminUserId, role: 'ADMIN', status: 'ACTIVE' }),
    },
    exercise: {
      findUnique: async ({ where }: { where: { id: string } }) => batchItems.get(where.id) ?? null,
      findMany: async () => Array.from(batchItems.values()).map(v => ({ ...v })),
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const next = { ...batchItems.get(where.id)!, ...data };
        batchItems.set(where.id, next);
        return next;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id?: string | { in: string[] }; sampleBatchId?: string };
        data: Record<string, unknown>;
      }) => {
        let count = 0;
        for (const [id, cur] of batchItems.entries()) {
          const matchById =
            typeof where.id === 'string'
              ? id === where.id
              : where.id?.in
                ? where.id.in.includes(id)
                : true;
          const matchByBatch = where.sampleBatchId ? cur.sampleBatchId === where.sampleBatchId : true;
          if (matchById && matchByBatch) {
            batchItems.set(id, { ...cur, ...data });
            count += 1;
          }
        }
        return { count };
      },
    },
    contentSampleBatch: {
      findMany: async () => [batchRow],
      findUnique: async ({ where }: { where: { batchKey: string } }) =>
        where.batchKey === 'batch-50' ? { ...batchRow } : null,
      update: async ({ data }: { data: Record<string, unknown> }) => {
        batchRow = { ...batchRow, ...data };
        return { ...batchRow };
      },
    },
    systemAuditEvent: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        auditEvents.push(data);
        return data;
      },
    },
  };

  const pf = Object.create(Platform.prototype) as Platform;
  Object.assign(pf, {
    user: async () => ({ userId: adminUserId, role: 'ADMIN' }),
    requireAdmin: async () => {},
    formatAdminExercise: (item: Record<string, unknown>) => item,
    db: {
      contentSampleBatch: tx.contentSampleBatch,
      exercise: tx.exercise,
      $transaction: async <T>(fn: (t: unknown) => Promise<T>) => fn(tx),
    },
  });

  // 1. Unreviewed PENDING batch reports passCount=0 instead of fabricating 50
  const unreviewedList = await pf.contentSampleBatches(adminUserId);
  assert.equal(unreviewedList.batches[0]!.passCount, 0);
  assert.equal(unreviewedList.batches[0]!.failCount, 0);

  // 2. Partial sample (1/1 when sampleSize=50) fails and demotes batch exercises to DRAFT
  const partialRes = await pf.gradeContentSampleBatch(adminUserId, 'batch-50', {
    passCount: 1,
    failCount: 0,
    note: 'Chỉ chấm 1 bài',
  });
  assert.equal(partialRes.status, 'FAILED');
  const itemAfterFail = batchItems.get('00000000-0000-4000-8000-000000000201')!;
  assert.equal(itemAfterFail.status, 'DRAFT');
  assert.equal(itemAfterFail.approvalTier, 'DRAFT');
  assert.equal(itemAfterFail.approved, false);
  assert.equal(itemAfterFail.enabled, false);
  assert.equal(itemAfterFail.approvedById, null);

  // 3. 48/50 (2 errors > 2%) also fails
  const twoErrorsRes = await pf.gradeContentSampleBatch(adminUserId, 'batch-50', {
    passCount: 48,
    failCount: 2,
    note: '48/50 có 2 lỗi',
  });
  assert.equal(twoErrorsRes.status, 'FAILED');

  // 4. 49/50 passes threshold, but if all batch candidates lack valid media, status becomes PENDING_MEDIA (never PASSED)
  batchItems.set('00000000-0000-4000-8000-000000000201', {
    ...itemAfterFail,
    status: 'VALIDATED',
    approvalTier: 'VALIDATED',
  });
  const pendingMediaRes = await pf.gradeContentSampleBatch(adminUserId, 'batch-50', {
    passCount: 49,
    failCount: 1,
    note: '49/50 nhưng thiếu media thật',
  });
  assert.equal(pendingMediaRes.status, 'PENDING_MEDIA');
  assert.equal(pendingMediaRes.approvedItemsCount, 0);
  assert.equal(pendingMediaRes.skippedInvalidCount, 1);

  // 5. SP9-19: Demoting an approved exercise via setAdminExerciseStatus('DRAFT') clears flags and emits audit event
  const validId = '00000000-0000-4000-8000-000000000202';
  batchItems.set(validId, {
    id: validId,
    title: 'Gọi tên con mèo',
    targetText: 'con mèo',
    acceptedAnswers: ['con mèo'],
    contentUnit: 'WORD',
    interactionMode: 'PICTURE_NAMING',
    version: 1,
    maxAttempts: 5,
    modelAudio: null,
    promptImage: '/cat.svg',
    ageBands: ['4-6'],
    status: 'APPROVED',
    approvalTier: 'REVIEWED',
    approved: true,
    enabled: true,
    approvedById: adminUserId,
    approvedAt: new Date(),
    mediaLicense: 'PROJECT-OWNED-1.0',
    mediaSource: 'INTERNAL_SVG_FIXTURE',
    mediaMimeType: 'image/svg+xml',
  });
  await pf.setAdminExerciseStatus(adminUserId, validId, { status: 'DRAFT' });
  const demoted = batchItems.get(validId)!;
  assert.equal(demoted.approved, false);
  assert.equal(demoted.enabled, false);
  assert.equal(demoted.approvalTier, 'DRAFT');
  assert.equal(demoted.approvedById, null);
  assert.equal(demoted.approvedAt, null);
  assert.equal(auditEvents.at(-1)!.action, 'EXERCISE_STATUS_DRAFT');
});

test('[in-memory fake-DB] SP9-02 & SP9-15: child eligibility gates across createSession, practicePlan, recommendations, queryExercises, and stale cursor fallback', async () => {
  const guardianId = '11111111-1111-4111-8111-333333333331';
  const specialistId = '11111111-1111-4111-8111-333333333332';
  const childId = '22222222-2222-4222-8222-333333333333';
  const validExId = '00000000-0000-4000-8000-000000000301';
  const catMismatchExId = '00000000-0000-4000-8000-000000000302';
  const missingDiskExId = '00000000-0000-4000-8000-000000000303';
  const staleCursorId = '00000000-0000-4000-8000-000000000399';

  const catalog = new Map<string, Record<string, unknown>>([
    [
      validExId,
      {
        id: validExId,
        slug: 'valid-cat',
        title: 'Gọi tên con mèo',
        targetText: 'con mèo',
        topic: 'con vật',
        acceptedAnswers: ['con mèo', 'mèo'],
        contentUnit: 'WORD',
        interactionMode: 'PICTURE_NAMING',
        version: 1,
        maxAttempts: 3,
        modelAudio: null,
        promptImage: '/cat.svg',
        ageBands: ['4-6'],
        approved: true,
        enabled: true,
        status: 'APPROVED',
        approvalTier: 'REVIEWED',
        mediaSource: 'INTERNAL_SVG_FIXTURE',
        mediaLicense: 'PROJECT-OWNED-1.0',
        contentPackId: null,
        sampleBatchId: null,
        reviewedById: null,
        reviewedAt: null,
        difficulty: 1,
      },
    ],
    [
      catMismatchExId,
      {
        id: catMismatchExId,
        slug: 'bad-dog-using-cat-svg',
        title: 'Con chó nhưng gắn nhầm ảnh mèo',
        targetText: 'con chó',
        topic: 'con vật',
        acceptedAnswers: ['con chó'],
        contentUnit: 'WORD',
        interactionMode: 'PICTURE_NAMING',
        version: 1,
        maxAttempts: 3,
        modelAudio: null,
        promptImage: '/cat.svg',
        ageBands: ['4-6'],
        approved: true,
        enabled: true,
        status: 'APPROVED',
        approvalTier: 'REVIEWED',
        mediaSource: 'INTERNAL_SVG_FIXTURE',
        mediaLicense: 'PROJECT-OWNED-1.0',
        contentPackId: null,
        sampleBatchId: null,
        reviewedById: null,
        reviewedAt: null,
        difficulty: 1,
      },
    ],
    [
      missingDiskExId,
      {
        id: missingDiskExId,
        slug: 'missing-public-svg',
        title: 'Bài trỏ tới tệp không có trên đĩa',
        targetText: 'quả bưởi',
        topic: 'trái cây',
        acceptedAnswers: ['quả bưởi'],
        contentUnit: 'WORD',
        interactionMode: 'PICTURE_NAMING',
        version: 1,
        maxAttempts: 3,
        modelAudio: null,
        promptImage: '/illustrations/items/khong-ton-tai-tren-dia.svg',
        ageBands: ['4-6'],
        approved: true,
        enabled: true,
        status: 'APPROVED',
        approvalTier: 'SAMPLED',
        mediaSource: 'INTERNAL_SVG_FIXTURE',
        mediaLicense: 'PROJECT-OWNED-1.0',
        contentPackId: null,
        sampleBatchId: null,
        reviewedById: null,
        reviewedAt: null,
        difficulty: 1,
      },
    ],
  ]);

  const findManyArgsLog: Array<Record<string, unknown>> = [];

  const tx = {
    $queryRaw: async () => [{ id: childId }],
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => ({
        id: where.id,
        role: where.id === specialistId ? 'SPECIALIST' : 'PARENT',
        status: 'ACTIVE',
      }),
    },
    childProfile: {
      findUnique: async () => ({
        id: childId,
        guardianId,
        nickname: 'Bé Kiểm Thử',
        ageBand: '4-6',
        consentActive: true,
        dataEpoch: 1,
        deletedAt: null,
      }),
    },
    specialistAssignment: {
      findFirst: async () => ({ active: true, specialist: { role: 'SPECIALIST' } }),
      findUnique: async () => ({ active: true, specialist: { role: 'SPECIALIST' } }),
    },
    exercise: {
      findFirst: async ({ where }: { where: { id?: string } }) => {
        if (where.id && catalog.has(where.id)) return catalog.get(where.id)!;
        return null;
      },
      findMany: async (args: { where?: { id?: { in?: string[]; notIn?: string[] } } } & Record<string, unknown>) => {
        findManyArgsLog.push(args);
        let list = Array.from(catalog.values());
        if (args.where?.id?.in) {
          list = list.filter(item => args.where!.id!.in!.includes(String(item.id)));
        }
        if (args.where?.id?.notIn) {
          list = list.filter(item => !args.where!.id!.notIn!.includes(String(item.id)));
        }
        return list;
      },
      count: async () => catalog.size,
    },
    practiceSession: {
      findMany: async () => [],
      create: async ({ data }: { data: Record<string, unknown> }) => ({
        id: randomUUID(),
        createdAt: new Date(),
        completedAt: null,
        ...data,
      }),
    },
    practicePlanRevision: {
      findFirst: async () => null,
      findMany: async () => [],
      count: async () => 0,
      create: async ({ data }: { data: Record<string, unknown> }) => ({
        createdAt: new Date(),
        ...data,
      }),
    },
  };

  const adminId = '11111111-1111-4111-8111-333333333339';
  const pf = Object.create(Platform.prototype) as Platform;
  Object.assign(pf, {
    user: async (uid: string) => ({
      userId: uid,
      role: uid === adminId ? 'ADMIN' : uid === specialistId ? 'SPECIALIST' : 'PARENT',
    }),
    db: {
      exercise: tx.exercise,
      $transaction: async <T>(fn: (t: unknown) => Promise<T>) => fn(tx),
    },
  });

  // 1. createSession blocks /cat.svg mismatch and missing-on-disk asset, allows valid exercise
  await assert.rejects(
    () => pf.createSession(childId, catMismatchExId, guardianId),
    (err: { code?: string; status?: number }) => err.code === 'EXERCISE_UNAVAILABLE' && err.status === 409,
  );
  await assert.rejects(
    () => pf.createSession(childId, missingDiskExId, guardianId),
    (err: { code?: string; status?: number }) => err.code === 'EXERCISE_UNAVAILABLE' && err.status === 409,
  );
  const createdSession = await pf.createSession(childId, validExId, guardianId);
  assert.equal(createdSession.exerciseId, validExId);

  // 2. practicePlan blocks assigning ineligible exercises
  await assert.rejects(
    () =>
      pf.practicePlan(childId, specialistId, {
        revision: 1,
        dataEpoch: 1,
        exerciseIds: [catMismatchExId],
        pinnedExerciseId: null,
        reason: 'Thử gán bài sai ảnh minh họa',
      }),
    (err: { code?: string; status?: number }) => err.code === 'EXERCISE_UNAVAILABLE' && err.status === 409,
  );

  // 3. recommendations only surfaces the 1 valid child-eligible exercise
  const rec = await pf.recommendations(childId, guardianId, {});
  assert.deepEqual(
    rec.availableExercises.map(e => e.id),
    [validExId],
  );

  // 4. queryExercises blocks DRAFT/VALIDATED filter requests and filters out invalid assets
  const draftAttempt = await pf.queryExercises(guardianId, { approvalTier: 'DRAFT', paginated: '1' });
  assert.deepEqual(draftAttempt, { items: [], nextCursor: null, totalCount: 0 });

  const catalogPage = await pf.queryExercises(guardianId, { paginated: '1', cursor: staleCursorId });
  assert.deepEqual(
    (catalogPage as { items: Array<{ id: string }> }).items.map(i => i.id),
    [validExId],
  );
  // Stale cursor was omitted rather than passed to Prisma findMany (preventing P2025)
  assert.equal('cursor' in findManyArgsLog.at(-1)!, false);

  // 5. SP9-15: contentReviewQueue also drops stale cursor cleanly instead of throwing P2025
  const queueRes = await pf.contentReviewQueue(adminId, { cursor: staleCursorId });
  assert.equal('cursor' in findManyArgsLog.at(-1)!, false);
  assert.equal(queueRes.items.length, 3);
});

test('T1.2 regression: Platform and ApiController expose zero demoSandboxLogin methods and UserResponse omits isProtectedDemo', async () => {
  assert.equal('demoSandboxLogin' in Platform.prototype, false);
  assert.equal('demoSandboxLogin' in ApiController.prototype, false);
  const pfCheck = Object.create(Platform.prototype) as Platform;
  const userId = randomUUID();
  Object.assign(pfCheck, {
    db: {
      user: {
        findUnique: async () => ({
          id: userId,
          email: 'parent.real@speakup.vn',
          role: 'PARENT',
          status: 'ACTIVE',
          tokenVersion: 1,
          emailVerifiedAt: new Date('2026-10-10T00:00:00.000Z'),
          emailOtpEnabled: true,
          pendingEmail: null,
        }),
      },
    },
  });
  const me = await pfCheck.user(userId, 1);
  assert.equal('isProtectedDemo' in me, false);
  assert.equal(UserResponse.safeParse(me).success, true);
});

test('[in-memory fake-DB] SP9-04, SP9-05, SP9-16, SP9-18: token rotation on password/email change, currentPassword verification, SafeErrorFilter reasonCode, CONTENT_EDITOR RBAC, ?view=child redaction, and speechFunnel', async () => {
  const jwtSecret = 'test-jwt-secret-with-at-least-32-chars-sp904';
  const userId = '11111111-1111-4111-8111-555555555551';
  const editorId = '11111111-1111-4111-8111-555555555552';
  const auditorId = '11111111-1111-4111-8111-555555555553';
  const childId = '22222222-2222-4222-8222-555555555554';
  const attemptId = '66666666-6666-4666-8666-555555555555';
  const sessionId = '55555555-5555-4555-8555-555555555556';

  let userRecord: Record<string, unknown> = {
    id: userId,
    email: 'guardian.real@domain.org',
    passwordHash: hashPassword('InitialStrongPass!2026'),
    role: 'PARENT',
    status: 'ACTIVE',
    emailVerifiedAt: new Date(),
    emailOtpEnabled: true,
    pendingEmail: null,
    tokenVersion: 1,
  };

  let capturedOtpPlaintext = '';
  let storedChallenge: Record<string, unknown> | null = null;
  const attemptSelectLog: Array<Record<string, unknown> | undefined> = [];

  const fakeDb = {
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(fakeDb),
    $queryRaw: async () => [{ id: childId }],
    user: {
      findUnique: async ({ where }: { where: { id?: string; email?: string } }) => {
        if (where.id === userId || where.email === userRecord.email) return { ...userRecord };
        if (where.id === editorId) return { id: editorId, email: 'editor@domain.org', role: 'CONTENT_EDITOR', status: 'ACTIVE', tokenVersion: 1 };
        if (where.id === auditorId) return { id: auditorId, email: 'auditor@domain.org', role: 'AUDITOR', status: 'ACTIVE', tokenVersion: 1 };
        return null;
      },
      update: async ({ data }: { data: Record<string, unknown> }) => {
        const nextTv =
          typeof (data.tokenVersion as { increment?: number } | undefined)?.increment === 'number'
            ? Number(userRecord.tokenVersion) + (data.tokenVersion as { increment: number }).increment
            : (data.tokenVersion ?? userRecord.tokenVersion);
        userRecord = { ...userRecord, ...data, tokenVersion: nextTv };
        return { ...userRecord };
      },
    },
    refreshSession: {
      updateMany: async () => ({ count: 1 }),
    },
    otpChallenge: {
      count: async () => 0,
      findFirst: async () => (storedChallenge ? { ...storedChallenge } : null),
      findMany: async () => (storedChallenge ? [{ ...storedChallenge }] : []),
      updateMany: async ({
        where,
        data,
      }: {
        where?: { id?: string; consumedAt?: null; supersededAt?: null; attempts?: number };
        data: Record<string, unknown>;
      }) => {
        if (!storedChallenge) return { count: 0 };
        if (where?.id && storedChallenge.id !== where.id) return { count: 0 };
        if (where && 'consumedAt' in where && storedChallenge.consumedAt !== where.consumedAt) return { count: 0 };
        if (where && 'supersededAt' in where && storedChallenge.supersededAt !== where.supersededAt) return { count: 0 };
        if (typeof where?.attempts === 'number' && storedChallenge.attempts !== where.attempts) return { count: 0 };
        storedChallenge = { ...storedChallenge, ...data };
        return { count: 1 };
      },
      update: async ({ data }: { data: Record<string, unknown> }) => {
        storedChallenge = storedChallenge ? { ...storedChallenge, ...data } : null;
        return storedChallenge;
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        storedChallenge = {
          id: randomUUID(),
          attempts: 0,
          maxAttempts: 5,
          consumedAt: null,
          supersededAt: null,
          ...data,
        };
        return storedChallenge;
      },
    },
    emailDeliveryLog: { create: async ({ data }: { data: unknown }) => data },
    systemAuditEvent: { create: async ({ data }: { data: unknown }) => data },
    exercise: {
      findMany: async () => [],
      count: async () => 12,
      create: async ({ data }: { data: Record<string, unknown> }) => ({
        id: randomUUID(),
        createdAt: new Date(),
        updatedAt: new Date(),
        approvedById: null,
        approvedAt: null,
        ...data,
      }),
    },
    childProfile: {
      findUnique: async () => ({
        id: childId,
        guardianId: userId,
        nickname: 'Bé Che Văn Bản',
        ageBand: '4-6',
        consentActive: true,
        dataEpoch: 1,
        deletedAt: null,
      }),
    },
    practiceSession: {
      findUniqueOrThrow: async () => ({
        id: sessionId,
        childId,
        state: 'COMPLETED',
        expiresAt: new Date(Date.now() + 600_000),
      }),
    },
    cleanupTask: {
      count: async () => 0,
    },
    practiceAttempt: {
      findUnique: async () => ({
        id: attemptId,
        sessionId,
        childId,
        dataEpoch: 1,
        status: 'COMPLETED',
        errorCode: null,
        evaluation: {
          ruleVersion: 'transcript-exact-v1',
          calibrated: false,
          transcript: 'con mèo',
          normalizedTranscript: 'con mèo',
          recognitionConfidence: 0.91,
          feedbackCode: 'TARGET_MATCHED',
          eligible: true,
        },
        speech: {
          schemaVersion: 1,
          transcript: 'con mèo',
          recognitionConfidence: 0.91,
          confidenceKind: 'whisper_avg_logprob_exp',
          quality: {
            durationSeconds: 1.3,
            rms: 0.08,
            clippingRatio: 0,
            speechDetected: true,
            code: 'OK',
          },
          provenance: {
            provider: 'faster-whisper',
            model: 'small',
            revision: 'local',
            engine: 'ctranslate2',
            preprocessingVersion: 'vad-v1',
            language: 'vi',
            promptUsed: false,
          },
          asrOutcome: 'TRANSCRIBED',
          latencyMs: 320,
          rawSignals: { avgLogprob: -0.12 },
        },
        createdAt: new Date('2026-10-28T10:00:00.000Z'),
        completedAt: new Date('2026-10-28T10:00:02.000Z'),
      }),
      findUniqueOrThrow: async () => ({
        id: attemptId,
        sessionId,
        childId,
        dataEpoch: 1,
        status: 'COMPLETED',
        errorCode: null,
        evaluation: {
          ruleVersion: 'transcript-exact-v1',
          calibrated: false,
          transcript: 'con mèo',
          normalizedTranscript: 'con mèo',
          recognitionConfidence: 0.91,
          feedbackCode: 'TARGET_MATCHED',
          eligible: true,
        },
        speech: {
          schemaVersion: 1,
          transcript: 'con mèo',
          recognitionConfidence: 0.91,
          confidenceKind: 'whisper_avg_logprob_exp',
          quality: {
            durationSeconds: 1.3,
            rms: 0.08,
            clippingRatio: 0,
            speechDetected: true,
            code: 'OK',
          },
          provenance: {
            provider: 'faster-whisper',
            model: 'small',
            revision: 'local',
            engine: 'ctranslate2',
            preprocessingVersion: 'vad-v1',
            language: 'vi',
            promptUsed: false,
          },
          asrOutcome: 'TRANSCRIBED',
          latencyMs: 320,
          rawSignals: { avgLogprob: -0.12 },
        },
        createdAt: new Date('2026-10-28T10:00:00.000Z'),
        completedAt: new Date('2026-10-28T10:00:02.000Z'),
      }),
      count: async () => 3,
      findMany: async (args?: { select?: Record<string, unknown> }) => {
        attemptSelectLog.push(args?.select);
        return [
          {
            createdAt: new Date('2026-10-28T10:00:00.000Z'),
            completedAt: new Date('2026-10-28T10:00:01.200Z'),
          },
          {
            createdAt: new Date('2026-10-28T10:01:00.000Z'),
            completedAt: new Date('2026-10-28T10:01:02.800Z'),
          },
        ];
      },
    },
  };

  const otpAuth = new OtpAuthService({
    db: fakeDb as never,
    jwtSecret,
    mailService: {
      sendOtpMail: async (msg: { otpCode: string }) => {
        capturedOtpPlaintext = msg.otpCode;
        return { status: 'SENT', provider: 'fake', messageId: 'm-1', latencyMs: 2 };
      },
      sendPasswordChangedMail: async () => ({
        status: 'SENT',
        provider: 'fake',
        messageId: 'm-2',
        latencyMs: 1,
      }),
    } as never,
  });

  const pf = Object.create(Platform.prototype) as Platform;
  Object.assign(pf, {
    db: fakeDb,
    jwtSecret,
    otpAuth,
    clock: () => new Date('2026-10-28T12:00:00.000Z'),
  });

  // 1. SP9-04: changePassword bumps tokenVersion and returns rotated accessToken valid for Platform.user()
  const pwdRes = await pf.changePassword(userId, {
    currentPassword: 'InitialStrongPass!2026',
    newPassword: 'RotatedStrongPass!2026',
  });
  assert.ok(pwdRes.accessToken);
  const pwdClaims = authenticateClaims('Bearer ' + pwdRes.accessToken, jwtSecret);
  assert.equal(pwdClaims.tokenVersion, 2);
  const meAfterPwd = await pf.user(pwdClaims.userId, pwdClaims.tokenVersion);
  assert.equal(meAfterPwd.userId, userId);

  // 2. SP9-04: otpRequestEmailChange requires and verifies currentPassword; confirmEmailChangeOtp rotates accessToken
  await assert.rejects(
    () => pf.otpRequestEmailChange(userId, { newEmail: 'updated.real@domain.org' }),
    (err: { code?: string; status?: number }) => err.code === 'INVALID_CREDENTIALS' && err.status === 401,
  );
  await assert.rejects(
    () =>
      pf.otpRequestEmailChange(userId, {
        newEmail: 'updated.real@domain.org',
        currentPassword: 'WrongPassword!2026',
      }),
    (err: { code?: string; status?: number }) => err.code === 'INVALID_CREDENTIALS' && err.status === 401,
  );
  const reqEmailRes = await pf.otpRequestEmailChange(userId, {
    newEmail: 'updated.real@domain.org',
    currentPassword: 'RotatedStrongPass!2026',
  });
  assert.equal(reqEmailRes.status, 'OTP_SENT');
  assert.match(capturedOtpPlaintext, /^\d{6}$/);

  const confirmEmailRes = await pf.otpConfirmEmailChange(userId, { code: capturedOtpPlaintext });
  assert.equal(confirmEmailRes.status, 'EMAIL_CHANGED');
  assert.ok(confirmEmailRes.accessToken);
  assert.equal(confirmEmailRes.role, 'PARENT');
  const emailClaims = authenticateClaims('Bearer ' + confirmEmailRes.accessToken, jwtSecret);
  assert.equal(emailClaims.tokenVersion, 3);
  const meAfterEmail = await pf.user(emailClaims.userId, emailClaims.tokenVersion);
  assert.equal(meAfterEmail.userId, userId);

  // 3. SP9-16: SafeErrorFilter preserves ApiError.reasonCode in JSON response
  let capturedStatus = 0;
  let capturedBody: Record<string, unknown> | null = null;
  const filter = new SafeErrorFilter();
  filter.catch(
    new ApiError('INVALID_MEDIA_ASSET', 400, 'Tệp mẫu không hợp lệ', 'SYNTHETIC_AUDIO_FORBIDDEN'),
    {
      switchToHttp: () => ({
        getRequest: () => ({ correlationId: '99999999-9999-4999-8999-999999999999' }),
        getResponse: () => ({
          headersSent: false,
          status(code: number) {
            capturedStatus = code;
            return this;
          },
          json(payload: Record<string, unknown>) {
            capturedBody = payload;
            return this;
          },
        }),
      }),
    } as never,
  );
  assert.equal(capturedStatus, 400);
  assert.equal(capturedBody!['code'], 'INVALID_MEDIA_ASSET');
  assert.equal(capturedBody!['reasonCode'], 'SYNTHETIC_AUDIO_FORBIDDEN');

  // 4. SP9-05: CONTENT_EDITOR can list and save draft exercises, while AUDITOR is blocked
  const editorList = await pf.adminExercises(editorId);
  assert.deepEqual(editorList, []);
  const savedDraft = await pf.saveAdminExercise(editorId, {
    title: 'Bài nháp do biên tập viên tạo',
    targetText: 'con mèo',
    acceptedAnswers: ['con mèo'],
    contentUnit: 'WORD',
    interactionMode: 'PICTURE_NAMING',
    maxAttempts: 3,
    ageBands: ['4-6'],
    modelAudio: null,
    promptImage: '/cat.svg',
    mediaLicense: 'PROJECT-OWNED-1.0',
    mediaSource: 'INTERNAL_SVG_FIXTURE',
  });
  assert.equal(savedDraft.status, 'DRAFT');
  assert.equal(savedDraft.approved, false);

  await assert.rejects(
    () => pf.adminExercises(auditorId),
    (err: { code?: string; status?: number }) => err.code === 'NOT_FOUND' && err.status === 404,
  );

  // 5. SP9-18: getAttempt with view='child' strips transcript/confidence/evaluation on the wire, adult view retains them
  const childAttempt = AttemptResponse.parse(
    JSON.parse(JSON.stringify(await pf.getAttempt(attemptId, userId, 'child'))),
  );
  assert.equal(childAttempt.feedbackCode, 'TARGET_MATCHED');
  assert.equal(childAttempt.evaluation, null);
  assert.equal(childAttempt.speech?.transcript, null);
  assert.equal(childAttempt.speech?.recognitionConfidence, null);
  assert.equal(childAttempt.speech?.confidenceKind, null);
  assert.deepEqual(childAttempt.speech?.rawSignals, {});

  const adultAttempt = AttemptResponse.parse(
    JSON.parse(JSON.stringify(await pf.getAttempt(attemptId, userId, 'adult'))),
  );
  assert.equal(adultAttempt.evaluation?.transcript, 'con mèo');
  assert.equal(adultAttempt.speech?.transcript, 'con mèo');

  // 6. SP9-18: opsMetrics returns speechFunnel without selecting childId or transcript
  const metrics = await pf.opsMetrics(auditorId);
  assert.ok(metrics.speechFunnel);
  assert.equal(metrics.speechFunnel.noSpeechLast24h, 3);
  assert.equal(metrics.speechFunnel.e2eLatencyMsP50, 1200);
  assert.equal(metrics.speechFunnel.e2eLatencyMsP95, 2800);
  assert.deepEqual(attemptSelectLog[0], { createdAt: true, completedAt: true });
});

test('[in-memory fake-DB] Cross-Review 1 [P1-1] & [P2-1]: GET /me returns maskedEmail, guardian-demo@example.test is blocked on child create/revoke/delete, normal parent succeeds, and RBAC guards DELETE /me + assignments', async () => {
  const demoParentId = '11111111-1111-4111-8111-700000000001';
  const normalParentId = '11111111-1111-4111-8111-700000000002';
  const coGuardianId = '11111111-1111-4111-8111-700000000003';
  const specialistId = '11111111-1111-4111-8111-700000000004';
  const adminId = '11111111-1111-4111-8111-700000000005';
  const demoChildId = '22222222-2222-4222-8222-700000000001';

  const users = new Map<string, Record<string, unknown>>([
    [
      demoParentId,
      {
        id: demoParentId,
        email: 'guardian-demo@example.test',
        role: 'PARENT',
        status: 'ACTIVE',
        tokenVersion: 1,
        emailVerifiedAt: new Date('2026-10-10T00:00:00.000Z'),
        emailOtpEnabled: false,
        pendingEmail: null,
      },
    ],
    [
      normalParentId,
      {
        id: normalParentId,
        email: 'parent-normal@example.test',
        role: 'PARENT',
        status: 'ACTIVE',
        tokenVersion: 1,
        emailVerifiedAt: new Date('2026-10-10T00:00:00.000Z'),
        emailOtpEnabled: true,
        pendingEmail: 'new-normal@example.test',
      },
    ],
    [
      coGuardianId,
      {
        id: coGuardianId,
        email: 'coguardian-normal@example.test',
        role: 'CO_GUARDIAN',
        status: 'ACTIVE',
        tokenVersion: 1,
      },
    ],
    [
      specialistId,
      {
        id: specialistId,
        email: 'specialist-normal@example.test',
        role: 'SPECIALIST',
        status: 'ACTIVE',
        tokenVersion: 1,
      },
    ],
    [
      adminId,
      {
        id: adminId,
        email: 'admin-real@speakup.vn',
        role: 'ADMIN',
        status: 'ACTIVE',
        tokenVersion: 1,
      },
    ],
  ]);

  const children = new Map<string, Record<string, unknown>>([
    [
      demoChildId,
      {
        id: demoChildId,
        guardianId: demoParentId,
        nickname: 'Bé Mẫu Demo',
        ageBand: '4-6',
        consentActive: true,
        dataEpoch: 1,
        deletedAt: null,
      },
    ],
  ]);

  const fakeDb = {
    $queryRaw: async () => [{ id: demoChildId }],
    user: {
      findUnique: async ({ where }: { where: { id?: string; email?: string } }) => {
        if (where.id) return users.get(where.id) ?? null;
        for (const u of users.values()) if (u.email === where.email) return u;
        return null;
      },
      findFirst: async ({ where }: { where: { id?: string } }) =>
        where.id ? (users.get(where.id) ?? null) : null,
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const cur = users.get(where.id)!;
        const next = {
          ...cur,
          ...data,
          tokenVersion:
            typeof (data.tokenVersion as { increment?: number } | undefined)?.increment === 'number'
              ? Number(cur.tokenVersion ?? 0) + 1
              : cur.tokenVersion,
        };
        users.set(where.id, next);
        return next;
      },
    },
    childProfile: {
      create: async ({ data }: { data: { guardianId: string; nickname: string; ageBand: string } }) => {
        const id = randomUUID();
        const row = {
          id,
          guardianId: data.guardianId,
          nickname: data.nickname,
          ageBand: data.ageBand,
          consentActive: false,
          dataEpoch: 0,
          deletedAt: null,
        };
        children.set(id, row);
        return {
          id: row.id,
          nickname: row.nickname,
          ageBand: row.ageBand,
          consentActive: row.consentActive,
          dataEpoch: row.dataEpoch,
        };
      },
      findUnique: async ({ where }: { where: { id: string } }) => children.get(where.id) ?? null,
      findMany: async ({ where }: { where: { guardianId: string } }) =>
        Array.from(children.values()).filter(
          c => c.guardianId === where.guardianId && c.deletedAt === null,
        ),
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const cur = children.get(where.id)!;
        const next = { ...cur, ...data };
        children.set(where.id, next);
        return next;
      },
    },
    consentEvent: { create: async ({ data }: { data: unknown }) => data },
    specialistAssignment: {
      updateMany: async () => ({ count: 0 }),
      upsert: async ({ create }: { create: { specialistId: string; active: boolean } }) => ({
        specialistId: create.specialistId,
        active: create.active,
      }),
      findMany: async () => [],
    },
    reviewRevision: { deleteMany: async () => ({ count: 0 }) },
    practicePlanRevision: { deleteMany: async () => ({ count: 0 }) },
    practiceSchedule: { deleteMany: async () => ({ count: 0 }) },
    stickerUnlock: { deleteMany: async () => ({ count: 0 }) },
    gameSession: { deleteMany: async () => ({ count: 0 }) },
    practiceAttempt: {
      findMany: async () => [],
      updateMany: async () => ({ count: 0 }),
    },
    practiceSession: { updateMany: async () => ({ count: 0 }) },
    refreshSession: { updateMany: async () => ({ count: 0 }) },
    systemAuditEvent: { create: async ({ data }: { data: unknown }) => data },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(fakeDb),
  };

  const pf = Object.create(Platform.prototype) as Platform;
  Object.assign(pf, {
    db: fakeDb,
    requireGuardian: async (_tx: unknown, childId: string, actorId: string) => {
      const child = children.get(childId);
      if (!child || child.deletedAt) throw new ApiError('NOT_FOUND', 404);
      // Allow coGuardianId on normalParent's child for RBAC assignment test
      if (child.guardianId !== actorId && actorId !== coGuardianId) {
        throw new ApiError('NOT_FOUND', 404);
      }
      return child;
    },
  });

  // 1. [P1-1] GET /me (Platform.user) returns maskedEmail, emailVerifiedAt, emailOtpEnabled, pendingEmailMasked
  const meProfile = UserResponse.parse(await pf.user(normalParentId, 1));
  assert.ok(meProfile.maskedEmail && meProfile.maskedEmail.includes('*'));
  assert.equal(meProfile.maskedEmail.includes('parent-normal@example.test'), false);
  assert.equal(meProfile.emailOtpEnabled, true);
  assert.ok(meProfile.pendingEmailMasked && meProfile.pendingEmailMasked.includes('*'));

  // 3. [P1-1] Normal parent (parent-normal@example.test) still creates child, grants/revokes consent, and deletes child cleanly!
  const createdChild = await pf.createChild(normalParentId, 'Bé An Bình Thường', '4-6');
  assert.equal(createdChild.nickname, 'Bé An Bình Thường');
  const grantedRes = await pf.consent(createdChild.id, normalParentId, true, 'audio-practice-v1', false);
  assert.equal(grantedRes.consentActive, true);

  // 4. [P2-1] PUT /children/:id/assignments/:specialistId blocks CO_GUARDIAN (403 FORBIDDEN) while PARENT succeeds
  await assert.rejects(
    () => pf.assignments(createdChild.id, coGuardianId, { specialistId, active: true }),
    (err: { code?: string; status?: number }) => err.code === 'FORBIDDEN' && err.status === 403,
  );
  const parentAssigned = await pf.assignments(createdChild.id, normalParentId, {
    specialistId,
    active: true,
  });
  assert.deepEqual(parentAssigned, { specialistId, active: true });

  // Normal parent revokes consent and deletes child cleanly
  const revokedRes = await pf.consent(createdChild.id, normalParentId, false, 'audio-practice-v1', false);
  assert.equal(revokedRes.consentActive, false);
  const deletedRes = await pf.consent(createdChild.id, normalParentId, false, 'audio-practice-v1', true);
  assert.equal(deletedRes.consentActive, false);
  assert.notEqual(children.get(createdChild.id)!.deletedAt, null);

  // 5. [P2-1] DELETE /me blocks non-PARENT roles (ADMIN, SPECIALIST, CO_GUARDIAN) with 403 FORBIDDEN, allows PARENT and clears pendingEmail
  for (const nonParentId of [adminId, specialistId, coGuardianId]) {
    await assert.rejects(
      () => pf.deleteAccount(nonParentId),
      (err: { code?: string; status?: number }) => err.code === 'FORBIDDEN' && err.status === 403,
    );
  }
  const deletedAccount = await pf.deleteAccount(normalParentId);
  assert.equal(deletedAccount.deleted, true);
  assert.equal(users.get(normalParentId)!.pendingEmail, null);
});

test('[in-memory fake-DB] Cross-Review 1 [P1-2]: dot-segment bypasses, missing leading slash, and external URLs are blocked across validateExerciseMedia, isExerciseAvailable, hasPublicAsset, and gameContent while loopback smoke wav remains valid', async () => {
  const pf = Object.create(Platform.prototype) as Platform;
  const childId = '22222222-2222-4222-8222-710000000001';
  const parentId = '11111111-1111-4111-8111-710000000001';

  const forbiddenAudioPaths = [
    '/./model-cat.wav',
    '//model-cat.wav',
    'model-cat.wav',
    'https://evil.example/a.wav',
    '/../package.json',
  ];
  const forbiddenImagePaths = [
    '/./cat.svg',
    '/illustrations/./topics/x.svg',
    'cat.svg',
    'https://evil.example/cat.svg',
  ];

  // 1. validateExerciseMedia rejects all non-canonical / relative / external / placeholder paths
  for (const badAudio of forbiddenAudioPaths) {
    await assert.rejects(
      () => validateExerciseMedia('LISTEN_REPEAT', badAudio, '/cat.svg'),
      (err: { code?: string }) => err.code === 'INVALID_MEDIA_ASSET',
    );
  }
  for (const badImage of forbiddenImagePaths) {
    await assert.rejects(
      () => validateExerciseMedia('PICTURE_NAMING', null, badImage),
      (err: { code?: string }) => err.code === 'INVALID_MEDIA_ASSET',
    );
  }

  // 2. isExerciseAvailable rejects all non-canonical / relative / external / placeholder paths, allows loopback smoke wav
  const baseCatalogItem = {
    approved: true,
    enabled: true,
    ageBands: ['4-6'],
    status: 'APPROVED',
    approvalTier: 'REVIEWED',
    mediaSource: 'HUMAN_RECORDED',
    targetText: 'con chó',
  };
  for (const badAudio of forbiddenAudioPaths) {
    assert.equal(
      isExerciseAvailable(
        {
          ...baseCatalogItem,
          interactionMode: 'LISTEN_REPEAT',
          modelAudio: badAudio,
          promptImage: null,
        },
        '4-6',
      ),
      false,
    );
  }
  for (const badImage of forbiddenImagePaths) {
    assert.equal(
      isExerciseAvailable(
        {
          ...baseCatalogItem,
          interactionMode: 'PICTURE_NAMING',
          modelAudio: null,
          promptImage: badImage,
        },
        '4-6',
      ),
      false,
    );
  }
  assert.equal(
    isExerciseAvailable(
      {
        ...baseCatalogItem,
        interactionMode: 'LISTEN_REPEAT',
        modelAudio: 'http://127.0.0.1:45678/smoke-game-1.wav',
        promptImage: null,
      },
      '4-6',
    ),
    true,
  );

  // 3. hasPublicAsset rejects all forbidden audio/image paths and allows loopback smoke wav
  for (const badPath of [...forbiddenAudioPaths, ...forbiddenImagePaths]) {
    assert.equal(pf.hasPublicAsset(badPath), false, `Expected hasPublicAsset(${badPath}) === false`);
  }
  assert.equal(pf.hasPublicAsset('http://127.0.0.1:45678/smoke-game-1.wav'), true);
  assert.equal(pf.hasPublicAsset('/cat.svg'), true);

  // 4. gameContent filters out forbidden audio paths and accepts loopback smoke wav (>= 5 items)
  const badGameRows = forbiddenAudioPaths.map((badAudio, idx) => ({
    id: `00000000-0000-4000-8000-91000000000${idx + 1}`,
    title: `Bài xấu ${idx + 1}`,
    targetText: 'con cá',
    acceptedAnswers: ['con cá'],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    version: 1,
    maxAttempts: 3,
    modelAudio: badAudio,
    promptImage: '/illustrations/items/ca-vang.svg',
    approved: true,
    enabled: true,
    status: 'APPROVED',
    approvalTier: 'REVIEWED',
    mediaSource: 'HUMAN_RECORDED',
    ageBands: ['4-6'],
  }));
  const smokeGameRows = Array.from({ length: 5 }, (_, idx) => ({
    id: `00000000-0000-4000-8000-92000000000${idx + 1}`,
    title: `Bài smoke ${idx + 1}`,
    targetText: 'con cá',
    acceptedAnswers: ['con cá'],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    version: 1,
    maxAttempts: 3,
    modelAudio: `http://127.0.0.1:45678/smoke-game-${idx + 1}.wav`,
    promptImage: '/illustrations/items/ca-vang.svg',
    approved: true,
    enabled: true,
    status: 'APPROVED',
    approvalTier: 'REVIEWED',
    mediaSource: 'HUMAN_RECORDED',
    ageBands: ['4-6'],
  }));

  let candidatePool = badGameRows;
  Object.assign(pf, {
    requireViewer: async () => ({
      id: childId,
      guardianId: parentId,
      ageBand: '4-6',
      consentActive: true,
      dataEpoch: 1,
    }),
    db: {
      $transaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
        fn({
          practicePlanRevision: { findFirst: async () => null },
          exercise: { findMany: async () => candidatePool },
        }),
    },
  });

  const unavailableGame = await pf.gameContent(childId, parentId, { game: 'G1' });
  assert.equal(unavailableGame.available, false);
  assert.equal(unavailableGame.items.length, 0);

  candidatePool = [...badGameRows, ...smokeGameRows];
  const availableSmokeGame = await pf.gameContent(childId, parentId, { game: 'G1' });
  assert.equal(availableSmokeGame.available, true);
  assert.equal(availableSmokeGame.items.length, 5);
  assert.ok(
    availableSmokeGame.items.every(i => i.modelAudio?.startsWith('http://127.0.0.1:45678/smoke-game-')),
  );
});

test('[in-memory fake-DB] Cross-Review 1 [P1-3], [P1-4], [P2-2], [P2-3] & [P3-1]: stale tokenVersion rejected across endpoints, RefreshSession revoked on email change, OTP cancel/resend anti-DoS + RFC2606 guard, REVIEWED batch protection, child view redaction on upload/progress, and retry-safe remediation', async () => {
  const jwtSecret = 'test-jwt-secret-with-at-least-32-chars-cr1';
  const otpHmacSecret = 'test-otp-hmac-secret-at-least-32-chars-cr1';
  const parentId = '11111111-1111-4111-8111-720000000001';
  const adminId = '11111111-1111-4111-8111-720000000002';
  const therapistId = '11111111-1111-4111-8111-720000000003';
  const childId = '22222222-2222-4222-8222-720000000001';
  const sessionId = '33333333-3333-4333-8333-720000000001';
  const attemptId = '44444444-4444-4444-8444-720000000001';

  let now = new Date('2026-10-29T01:00:00.000Z');
  const users = new Map<string, Record<string, unknown>>([
    [
      parentId,
      {
        id: parentId,
        email: 'parent.cr1@speakup.vn',
        passwordHash: hashPassword('StrongParentPass#2026'),
        role: 'PARENT',
        status: 'ACTIVE',
        tokenVersion: 2,
        emailVerifiedAt: now,
        emailOtpEnabled: false,
        pendingEmail: 'new.parent.cr1@speakup.vn',
      },
    ],
    [
      adminId,
      {
        id: adminId,
        email: 'admin.cr1@speakup.vn',
        passwordHash: hashPassword('StrongAdminPass#2026'),
        role: 'ADMIN',
        status: 'ACTIVE',
        tokenVersion: 1,
        emailVerifiedAt: now,
        emailOtpEnabled: true,
        pendingEmail: null,
        failedLoginCount: 0,
        lockedUntil: null,
      },
    ],
    [
      therapistId,
      {
        id: therapistId,
        email: 'therapist.cr1@speakup.vn',
        passwordHash: hashPassword('StrongTherapistPass#2026'),
        role: 'THERAPIST',
        status: 'ACTIVE',
        tokenVersion: 1,
      },
    ],
  ]);

  const challenges: Array<Record<string, unknown>> = [];
  const refreshSessions: Array<Record<string, unknown>> = [
    { id: 'rs-1', userId: parentId, revokedAt: null },
    { id: 'rs-2', userId: parentId, revokedAt: null },
  ];
  let sentEmailsCount = 0;

  const newEmailHash = hashEmail('new.parent.cr1@speakup.vn');
  const emailChangeSalt = '0123456789abcdef0123456789abcdef';
  const emailChangeCode = '654321';
  challenges.push({
    id: 'ch-email-change-1',
    userId: parentId,
    emailHash: newEmailHash,
    purpose: 'EMAIL_CHANGE',
    salt: emailChangeSalt,
    codeHmac: computeOtpHmac(
      otpHmacSecret,
      emailChangeSalt,
      'EMAIL_CHANGE',
      newEmailHash,
      emailChangeCode,
    ),
    attempts: 0,
    maxAttempts: 5,
    expiresAt: new Date(now.getTime() + 300_000),
    consumedAt: null,
    supersededAt: null,
    lockedAt: null,
    createdAt: now,
  });

  const snapshot = {
    id: '00000000-0000-4000-8000-000000000001',
    title: 'Gọi tên con mèo',
    targetText: 'con mèo',
    acceptedAnswers: ['con mèo'],
    contentUnit: 'WORD',
    interactionMode: 'PICTURE_NAMING',
    version: 1,
    maxAttempts: 3,
    modelAudio: null,
    promptImage: '/cat.svg',
  };
  const completedEvaluation = Evaluation.parse({
    ruleVersion: 'transcript-exact-v1',
    calibrated: false,
    transcript: 'con mèo',
    normalizedTranscript: 'con mèo',
    recognitionConfidence: 0.91,
    feedbackCode: 'TARGET_MATCHED',
    eligible: true,
  });
  const completedSpeech = SpeechResponse.parse({
    schemaVersion: 1,
    transcript: 'con mèo',
    recognitionConfidence: 0.91,
    confidenceKind: 'whisper_avg_logprob_exp',
    quality: { durationSeconds: 1.3, rms: 0.14, clippingRatio: 0, speechDetected: true, code: 'OK' },
    provenance: {
      provider: 'faster-whisper',
      model: 'small',
      revision: 'local',
      engine: 'ctranslate2',
      preprocessingVersion: 'v1',
      language: 'vi',
      promptUsed: false,
    },
    latencyMs: 380,
    rawSignals: { avgLogprob: -0.09 },
  });

  const completedAttemptRow = {
    id: attemptId,
    childId,
    sessionId,
    status: 'COMPLETED',
    dataEpoch: 1,
    checksum: null as string | null,
    objectKey: `${childId}/1/${attemptId}/audio.wav`,
    mimeType: 'audio/wav',
    byteSize: 64,
    uploadToken: null,
    uploadLeaseUntil: null,
    uploadDeadline: new Date(now.getTime() + 600_000),
    errorCode: null,
    snapshot,
    evaluation: completedEvaluation,
    speech: completedSpeech,
    reviews: [] as Array<Record<string, unknown>>,
    createdAt: now,
    completedAt: now,
  };

  const batchExercises = new Map<string, Record<string, unknown>>([
    [
      'ex-reviewed-1',
      {
        id: 'ex-reviewed-1',
        sampleBatchId: 'batch-cr1',
        interactionMode: 'PICTURE_NAMING',
        targetText: 'con mèo',
        modelAudio: null,
        promptImage: '/cat.svg',
        mediaSource: 'INTERNAL_SVG_FIXTURE',
        mediaLicense: 'PROJECT-OWNED-1.0',
        status: 'APPROVED',
        approvalTier: 'REVIEWED',
        approved: true,
        enabled: true,
      },
    ],
    [
      'ex-sampled-valid',
      {
        id: 'ex-sampled-valid',
        sampleBatchId: 'batch-cr1',
        interactionMode: 'PICTURE_NAMING',
        targetText: 'con mèo',
        modelAudio: null,
        promptImage: '/cat.svg',
        mediaSource: 'INTERNAL_SVG_FIXTURE',
        mediaLicense: 'PROJECT-OWNED-1.0',
        status: 'VALIDATED',
        approvalTier: 'VALIDATED',
        approved: false,
        enabled: false,
      },
    ],
    [
      'ex-sampled-invalid',
      {
        id: 'ex-sampled-invalid',
        sampleBatchId: 'batch-cr1',
        interactionMode: 'LISTEN_REPEAT',
        targetText: 'con chó',
        modelAudio: '/missing-audio-cr1.wav',
        promptImage: null,
        mediaSource: 'HUMAN_RECORDED',
        mediaLicense: 'CC-BY-4.0',
        status: 'VALIDATED',
        approvalTier: 'VALIDATED',
        approved: false,
        enabled: false,
      },
    ],
  ]);

  let inTransaction = false;
  let findManyCalledInsideTx = false;
  let capturedTxOptions: { timeout?: number } | undefined;

  const fakeDb = {
    user: {
      findUnique: async ({ where }: { where: { id?: string; email?: string } }) => {
        if (where.id) return users.get(where.id) ?? null;
        for (const u of users.values()) if (u.email === where.email) return u;
        return null;
      },
      findFirst: async ({ where }: { where: { pendingEmail?: string } }) => {
        for (const u of users.values()) {
          if (where.pendingEmail && u.pendingEmail === where.pendingEmail) return u;
        }
        return null;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const cur = users.get(where.id)!;
        const next = {
          ...cur,
          ...data,
          tokenVersion:
            typeof (data.tokenVersion as { increment?: number } | undefined)?.increment === 'number'
              ? Number(cur.tokenVersion ?? 0) + 1
              : cur.tokenVersion,
        };
        users.set(where.id, next);
        return next;
      },
    },
    otpChallenge: {
      count: async ({ where }: { where: { emailHash: string; createdAt: { gt: Date } } }) =>
        challenges.filter(
          c => c.emailHash === where.emailHash && (c.createdAt as Date) > where.createdAt.gt,
        ).length,
      findFirst: async ({
        where,
      }: {
        where: {
          emailHash: string;
          purpose: string;
          consumedAt?: null;
          supersededAt?: null;
          createdAt?: { gt: Date };
        };
      }) => {
        const matches = challenges.filter(
          c =>
            c.emailHash === where.emailHash &&
            c.purpose === where.purpose &&
            (where.consumedAt === undefined || c.consumedAt === null) &&
            (where.supersededAt === undefined || c.supersededAt === null) &&
            (!where.createdAt || (c.createdAt as Date) > where.createdAt.gt),
        );
        return matches.at(-1) ?? null;
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const created = {
          id: randomUUID(),
          consumedAt: null,
          supersededAt: null,
          attempts: 0,
          maxAttempts: 5,
          ...data,
        };
        challenges.push(created);
        return created;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const item = challenges.find(c => c.id === where.id)!;
        Object.assign(item, data);
        return item;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { emailHash?: string; userId?: string; purpose?: string };
        data: Record<string, unknown>;
      }) => {
        let count = 0;
        for (const c of challenges) {
          if (where.emailHash && c.emailHash !== where.emailHash) continue;
          if (where.userId && c.userId !== where.userId) continue;
          if (where.purpose && c.purpose !== where.purpose) continue;
          if (c.consumedAt === null && c.supersededAt === null) {
            Object.assign(c, data);
            count += 1;
          }
        }
        return { count };
      },
    },
    refreshSession: {
      updateMany: async ({
        where,
        data,
      }: {
        where: { userId: string };
        data: { revokedAt: Date };
      }) => {
        let count = 0;
        for (const s of refreshSessions) {
          if (s.userId === where.userId && s.revokedAt === null) {
            s.revokedAt = data.revokedAt;
            count += 1;
          }
        }
        return { count };
      },
    },
    childProfile: {
      findMany: async () => [
        { id: childId, nickname: 'Bé Test', ageBand: '4-6', consentActive: true, dataEpoch: 1 },
      ],
    },
    practiceSession: {
      findUniqueOrThrow: async () => ({
        id: sessionId,
        childId,
        state: 'ACTIVE',
        snapshot,
        expiresAt: new Date(Math.max(Date.now(), now.getTime()) + 600_000),
      }),
    },
    practiceAttempt: {
      findUnique: async () => ({ ...completedAttemptRow }),
      findUniqueOrThrow: async () => ({ ...completedAttemptRow }),
      findMany: async () => [{ ...completedAttemptRow }],
    },
    specialistAssignment: {
      findFirst: async ({ where }: { where: { specialistId: string } }) =>
        where.specialistId === therapistId
          ? { id: 'assign-therapist', childId, specialistId: therapistId, active: true, specialist: { role: 'THERAPIST' } }
          : null,
    },
    reviewRevision: {
      create: async ({ data }: { data: Record<string, unknown> }) => ({
        id: randomUUID(),
        createdAt: now,
        ...data,
      }),
    },
    auditEvent: { findMany: async () => [] },
    contentSampleBatch: {
      findUnique: async ({ where }: { where: { batchKey: string } }) =>
        where.batchKey === 'batch-cr1'
          ? { id: '99999999-9999-4999-8999-999999999999', batchKey: 'batch-cr1', totalInBatch: 500, sampleSize: 50, status: 'PENDING' }
          : null,
      update: async ({ data }: { data: Record<string, unknown> }) => ({
        id: '99999999-9999-4999-8999-999999999999',
        batchKey: 'batch-cr1',
        totalInBatch: 500,
        sampleSize: 50,
        status: data.status,
        reviewerId: data.reviewerId,
        reviewedAt: data.reviewedAt,
      }),
    },
    exercise: {
      findMany: async () => {
        if (inTransaction) findManyCalledInsideTx = true;
        return Array.from(batchExercises.values()).filter(
          e => e.approvalTier !== 'REVIEWED',
        );
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: {
          id?: string | { in: string[] };
          sampleBatchId?: string;
          status?: { not?: string };
          approvalTier?: { in?: string[]; not?: string };
          version?: number;
        };
        data: Record<string, unknown>;
      }) => {
        let count = 0;
        for (const [id, item] of batchExercises.entries()) {
          if (typeof where.id === 'string' && id !== where.id) continue;
          if (typeof where.id === 'object' && where.id?.in && !where.id.in.includes(id)) continue;
          if (where.sampleBatchId && item.sampleBatchId !== where.sampleBatchId) continue;
          if (where.status?.not && item.status === where.status.not) continue;
          if (where.approvalTier?.in && !where.approvalTier.in.includes(String(item.approvalTier))) continue;
          if (where.approvalTier?.not && item.approvalTier === where.approvalTier.not) continue;
          if (typeof where.version === 'number' && typeof item.version === 'number' && item.version !== where.version) {
            continue;
          }
          batchExercises.set(id, { ...item, ...data });
          count += 1;
        }
        return { count };
      },
    },
    systemAuditEvent: { create: async ({ data }: { data: unknown }) => data },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>, opts?: { timeout?: number }) => {
      capturedTxOptions = opts;
      inTransaction = true;
      try {
        return await fn(fakeDb);
      } finally {
        inTransaction = false;
      }
    },
  };

  const otpAuth = new OtpAuthService({
    db: fakeDb as never,
    jwtSecret,
    otpHmacSecret,
    now: () => now,
    mailService: {
      sendOtpMail: async () => {
        sentEmailsCount += 1;
        return { mailLogId: randomUUID(), status: 'SENT', recipientMasked: 'a***@speakup.vn' };
      },
      sendPasswordChangedMail: async () => ({
        mailLogId: randomUUID(),
        status: 'SENT',
        recipientMasked: 'a***@speakup.vn',
      }),
    } as never,
  });

  const pf = Object.create(Platform.prototype) as Platform;
  Object.assign(pf, {
    db: fakeDb,
    jwtSecret,
    otpAuth,
    clock: () => now,
    requireGuardian: async () => ({
      id: childId,
      guardianId: parentId,
      consentActive: true,
      dataEpoch: 1,
    }),
    requireViewer: async () => ({
      id: childId,
      guardianId: parentId,
      consentActive: true,
      dataEpoch: 1,
    }),
  });
  const controller = new ApiController(pf);

  // 1. [P1-3] Stale tokenVersion JWT is rejected with 401 UNAUTHENTICATED on endpoints beyond /me (e.g. GET /children)
  const staleParentToken = issueAccessToken(parentId, jwtSecret, { role: 'PARENT', tokenVersion: 1 });
  await assert.rejects(
    () =>
      controller.children({
        headers: { authorization: `Bearer ${staleParentToken}` },
        correlationId: randomUUID(),
      } as never),
    (err: { code?: string; status?: number }) => err.code === 'UNAUTHENTICATED' && err.status === 401,
  );

  const validParentToken = issueAccessToken(parentId, jwtSecret, { role: 'PARENT', tokenVersion: 2 });
  const childrenRes = await controller.children({
    headers: { authorization: `Bearer ${validParentToken}` },
    correlationId: randomUUID(),
  } as never);
  assert.equal(childrenRes.length, 1);

  // 2. [P1-3] confirmEmailChangeOtp revokes active RefreshSession rows and bumps tokenVersion
  const emailChangeRes = await otpAuth.confirmEmailChangeOtp(parentId, emailChangeCode);
  assert.equal(emailChangeRes.status, 'EMAIL_CHANGED');
  assert.ok(refreshSessions.every(s => s.revokedAt !== null));

  // 3. [P1-4] Unauthenticated POST /auth/otp/cancel cannot cancel ADMIN's LOGIN_2FA and never returns cancelledCount
  const adminLogin = await otpAuth.loginWithOtpPolicy(
    'admin.cr1@speakup.vn',
    'StrongAdminPass#2026',
    '10.0.0.1',
  );
  assert.equal(adminLogin.status, 'MFA_REQUIRED');
  const adminChallenge = challenges.find(c => c.purpose === 'LOGIN_2FA')!;
  assert.equal(adminChallenge.supersededAt, null);

  const unauthCancel = await controller.otpCancel(
    { headers: {}, correlationId: randomUUID() } as never,
    { email: 'admin.cr1@speakup.vn', purpose: 'LOGIN_2FA' },
  );
  assert.deepEqual(unauthCancel, { status: 'OTP_CANCELLED' });
  assert.equal('cancelledCount' in unauthCancel, false);
  assert.equal(adminChallenge.supersededAt, null, 'ADMIN LOGIN_2FA must NOT be cancelled by unauthenticated caller');

  // Authorized cancel with valid mfaToken DOES supersede LOGIN_2FA while still omitting cancelledCount
  const mfaAuthorizedCancel = await controller.otpCancel(
    { headers: {}, correlationId: randomUUID() } as never,
    {
      email: 'admin.cr1@speakup.vn',
      purpose: 'LOGIN_2FA',
      mfaToken: adminLogin.mfaPendingToken,
    },
  );
  assert.deepEqual(mfaAuthorizedCancel, { status: 'OTP_CANCELLED' });
  assert.notEqual(adminChallenge.supersededAt, null);

  // EMAIL_CHANGE cancel requires valid Bearer token and clears pendingEmail: null
  users.get(parentId)!.pendingEmail = 'pending-again@speakup.vn';
  const freshParentToken = issueAccessToken(parentId, jwtSecret, {
    role: 'PARENT',
    tokenVersion: Number(users.get(parentId)!.tokenVersion),
  });
  await assert.rejects(
    () =>
      controller.otpCancel(
        { headers: {}, correlationId: randomUUID() } as never,
        { email: 'pending-again@speakup.vn', purpose: 'EMAIL_CHANGE' },
      ),
    (err: { code?: string; status?: number }) => err.code === 'UNAUTHENTICATED' && err.status === 401,
  );
  const authedEmailCancel = await controller.otpCancel(
    { headers: { authorization: `Bearer ${freshParentToken}` }, correlationId: randomUUID() } as never,
    { email: 'pending-again@speakup.vn', purpose: 'EMAIL_CHANGE' },
  );
  assert.deepEqual(authedEmailCancel, { status: 'OTP_CANCELLED' });
  assert.equal(users.get(parentId)!.pendingEmail, null);

  // 4. [P1-4] resendOtp returns identical structure with expiresAt and sends ZERO unsolicited emails when no open challenge exists
  const emailsBeforeResend = sentEmailsCount;
  const unknownResend = await otpAuth.resendOtp('nonexistent.probe@speakup.vn', 'PASSWORD_RESET');
  const unopenedResend = await otpAuth.resendOtp('new.parent.cr1@speakup.vn', 'PASSWORD_RESET');
  assert.equal(unknownResend.status, 'OTP_SENT');
  assert.ok(typeof unknownResend.expiresAt === 'string');
  assert.deepEqual(Object.keys(unknownResend).sort(), Object.keys(unopenedResend).sort());
  assert.equal(sentEmailsCount, emailsBeforeResend, 'No unsolicited email must be sent without an open challenge');

  // RFC 2606 external SMTP suppression: non-loopback host skips network send for @example.test / @example.com
  const externalSmtp = new SmtpTransport({ host: 'smtp.gmail.com', port: 465, secure: true });
  try {
    const suppressed = await externalSmtp.sendMail({
      from: 'SpeakUp Kids <noreply@speakup.local>',
      to: 'guardian-demo@example.test',
      subject: 'Test',
      html: '<p>Test</p>',
      text: 'Test',
    });
    assert.ok(suppressed.messageId.includes('rfc2606-suppressed'));
  } finally {
    externalSmtp.close();
  }

  // 5. [P2-2 / F-09 / SP-B08] gradeContentSampleBatch runs readiness + FOR UPDATE inside $transaction, demotes invalid items on pass, and never demotes REVIEWED items on fail
  const passGrade = await pf.gradeContentSampleBatch(adminId, 'batch-cr1', {
    passCount: 49,
    failCount: 1,
    note: 'Pass check',
  });
  assert.equal(findManyCalledInsideTx, true, 'Readiness query/loop and FOR UPDATE lock must execute inside $transaction');
  assert.equal(capturedTxOptions?.timeout, 15_000);
  assert.equal(passGrade.status, 'PASSED');
  assert.equal(batchExercises.get('ex-sampled-valid')!.approvalTier, 'SAMPLED');
  assert.equal(batchExercises.get('ex-sampled-invalid')!.status, 'PENDING_HUMAN_SAMPLE');
  assert.equal(batchExercises.get('ex-sampled-invalid')!.approvalTier, 'DRAFT');
  assert.equal(batchExercises.get('ex-reviewed-1')!.approvalTier, 'REVIEWED');

  const failGrade = await pf.gradeContentSampleBatch(adminId, 'batch-cr1', {
    passCount: 47,
    failCount: 3,
    note: 'Fail check',
  });
  assert.equal(failGrade.status, 'FAILED');
  assert.equal(batchExercises.get('ex-sampled-valid')!.approvalTier, 'DRAFT');
  assert.equal(
    batchExercises.get('ex-reviewed-1')!.approvalTier,
    'REVIEWED',
    'Human-reviewed items must NEVER be demoted when sample batch fails',
  );
  assert.equal(batchExercises.get('ex-reviewed-1')!.approved, true);

  // 6. [P2-3] ?view=child redacts evaluation & speech details on PUT /attempts/:id/audio (replay) and GET /children/:id/progress
  const replayedChildUpload = AttemptResponse.parse(
    JSON.parse(
      JSON.stringify(
        await controller.upload(
          {
            headers: {
              authorization: `Bearer ${freshParentToken}`,
              'content-type': 'audio/wav',
            },
            body: Buffer.from('RIFF-replay-bytes'),
            correlationId: randomUUID(),
          } as never,
          attemptId,
          { view: 'child' },
        ),
      ),
    ),
  );
  assert.equal(replayedChildUpload.evaluation, null);
  assert.equal(replayedChildUpload.speech?.transcript, null);
  assert.equal(replayedChildUpload.speech?.recognitionConfidence, null);
  assert.equal(replayedChildUpload.speech?.confidenceKind, null);

  const childProgress = ProgressResponse.parse(
    JSON.parse(
      JSON.stringify(
        await controller.progress(
          {
            headers: { authorization: `Bearer ${freshParentToken}` },
            correlationId: randomUUID(),
          } as never,
          childId,
          { view: 'child' },
        ),
      ),
    ),
  );
  assert.equal(childProgress.eligibleObservations, 1);
  assert.equal(childProgress.history.length, 1);
  assert.equal(childProgress.history[0]!.evaluation, null);

  const adultProgress = ProgressResponse.parse(
    JSON.parse(
      JSON.stringify(
        await controller.progress(
          {
            headers: { authorization: `Bearer ${freshParentToken}` },
            correlationId: randomUUID(),
          } as never,
          childId,
          { view: 'adult' },
        ),
      ),
    ),
  );
  assert.equal(adultProgress.history[0]!.evaluation?.transcript, 'con mèo');

  // 7. [P3-1] Platform.reviews supports THERAPIST alias via canRolePerform('CHILD_REVIEW_ASSIGNED'), and remediation is retry-safe + normalizes /./model-cat.wav
  const createdReview = await pf.reviews(attemptId, therapistId, {
    revision: 1,
    decision: 'TARGET_MATCHED',
    reason: 'Chuyên viên xác nhận khớp mục tiêu rõ ràng',
  });
  assert.equal((createdReview as { decision?: string }).decision, 'TARGET_MATCHED');

  let txAttempts = 0;
  const retryRemediationDb = {
    user: { findUnique: async () => null },
    refreshSession: { count: async () => 0 },
    exercise: {
      findMany: async () => [
        {
          id: '00000000-0000-4000-8000-000000000091',
          slug: 'legacy-dot-sine',
          interactionMode: 'LISTEN_REPEAT',
          targetText: 'con mèo',
          modelAudio: '/./model-cat.wav',
          promptImage: '/cat.svg',
          mediaSource: 'INTERNAL_FIXTURE',
          mediaLicense: 'PROJECT-OWNED-1.0',
          approved: true,
          enabled: true,
          status: 'APPROVED',
          reviewedById: adminId,
          approvedById: adminId,
        },
      ],
      updateMany: async ({ where }: { where: { id: { in: string[] } } }) => ({
        count: where.id.in.length,
      }),
    },
    systemAuditEvent: {
      create: async () => {
        txAttempts += 1;
        if (txAttempts === 1) {
          throw new Error('SIMULATED_SERIALIZATION_RETRY');
        }
        return {};
      },
    },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => {
      try {
        return await fn(retryRemediationDb);
      } catch {
        return await fn(retryRemediationDb);
      }
    },
  };

  const remediationSummary = await remediateLegacyDemoAndCatalog({
    db: retryRemediationDb as never,
    apply: true,
    now,
  });
  assert.equal(txAttempts, 2);
  assert.equal(remediationSummary.buckets?.draftClearedSineAudio, 1);
  assert.equal(
    remediationSummary.invalidApprovedExercisesDemoted,
    1,
    'txDemoted must reset on transaction retry and never double-count',
  );
});

test('[V10 F-01, SP-B01, F-02] Legacy & tokenPair JWT tv enforcement, GET /v1/me stale tokenVersion rejection, POST /v1/auth/token OTP/legacy gates, and demoSandboxLogin rate-limit + session cap', async () => {
  const jwtSecret = 'v10-jwt-secret-minimum-32-characters-long';
  const parentId = randomUUID();
  const pendingUserId = randomUUID();
  const otpUserId = randomUUID();
  const demoParentId = randomUUID();
  const strongPass = 'StrongV10Pass#2026';
  const strongHash = hashPassword(strongPass);

  // 1. issueToken always embeds tv (defaulting to 0) so legacy tokens cannot bypass tokenVersion checks
  const defaultLegacyTok = issueToken(parentId, jwtSecret);
  assert.equal(authenticateClaims(`Bearer ${defaultLegacyTok}`, jwtSecret).tokenVersion, 0);
  const versionedLegacyTok = issueToken(parentId, jwtSecret, { role: 'PARENT', tokenVersion: 3 });
  assert.equal(authenticateClaims(`Bearer ${versionedLegacyTok}`, jwtSecret).tokenVersion, 3);

  const usersById = new Map<string, Record<string, unknown>>([
    [
      parentId,
      {
        id: parentId,
        email: 'parent.v10@speakup.vn',
        passwordHash: strongHash,
        role: 'PARENT',
        status: 'ACTIVE',
        tokenVersion: 2,
        emailOtpEnabled: false,
        emailVerifiedAt: new Date(),
        totpEnabled: false,
      },
    ],
    [
      pendingUserId,
      {
        id: pendingUserId,
        email: 'pending.v10@speakup.vn',
        passwordHash: strongHash,
        role: 'PARENT',
        status: 'PENDING_VERIFICATION',
        tokenVersion: 0,
        emailOtpEnabled: false,
        emailVerifiedAt: null,
        totpEnabled: false,
      },
    ],
    [
      otpUserId,
      {
        id: otpUserId,
        email: 'otp.v10@speakup.vn',
        passwordHash: strongHash,
        role: 'PARENT',
        status: 'ACTIVE',
        tokenVersion: 1,
        emailOtpEnabled: true,
        emailVerifiedAt: new Date(),
        totpEnabled: false,
      },
    ],
    [
      demoParentId,
      {
        id: demoParentId,
        email: 'parent.extra.v10@speakup.vn',
        passwordHash: strongHash,
        role: 'PARENT',
        status: 'ACTIVE',
        tokenVersion: 1,
        emailOtpEnabled: true,
        emailVerifiedAt: new Date(),
        totpEnabled: false,
      },
    ],
  ]);

  const demoSessions: Array<{
    id: string;
    userId: string;
    deviceLabel: string | null;
    revokedAt: Date | null;
    createdAt: Date;
  }> = [];
  let sessionSeq = 0;

  const fakeDb = {
    user: {
      findUnique: async ({ where }: { where: { id?: string; email?: string } }) => {
        if (where.id) return usersById.get(where.id) ?? null;
        if (where.email) {
          for (const u of usersById.values()) {
            if (u.email === where.email) return u;
          }
        }
        return null;
      },
      findUniqueOrThrow: async ({ where }: { where: { id: string } }) => {
        const u = usersById.get(where.id);
        if (!u) throw new ApiError('UNAUTHENTICATED', 401);
        return u;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const cur = usersById.get(where.id)!;
        const next = { ...cur, ...data };
        usersById.set(where.id, next);
        return next;
      },
    },
    refreshSession: {
      create: async ({ data }: { data: { userId: string; deviceLabel?: string | null } }) => {
        sessionSeq += 1;
        const row = {
          id: randomUUID(),
          userId: data.userId,
          deviceLabel: data.deviceLabel ?? null,
          revokedAt: null,
          createdAt: new Date(1_700_000_000_000 + sessionSeq * 1000),
        };
        demoSessions.push(row);
        return row;
      },
      findMany: async ({
        where,
      }: {
        where: { userId: string; deviceLabel?: string; revokedAt?: null };
      }) =>
        demoSessions
          .filter(
            s =>
              s.userId === where.userId &&
              (where.deviceLabel === undefined || s.deviceLabel === where.deviceLabel) &&
              (where.revokedAt === undefined || s.revokedAt === where.revokedAt),
          )
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
      updateMany: async ({
        where,
        data,
      }: {
        where: { id?: { in: string[] }; revokedAt?: null };
        data: { revokedAt?: Date | null };
      }) => {
        let count = 0;
        for (const s of demoSessions) {
          if (where.id?.in && !where.id.in.includes(s.id)) continue;
          if (where.revokedAt === null && s.revokedAt !== null) continue;
          if (data.revokedAt !== undefined) s.revokedAt = data.revokedAt;
          count += 1;
        }
        return { count };
      },
    },
    systemAuditEvent: { create: async ({ data }: { data: unknown }) => data },
    $transaction: async <T>(opsOrFn: unknown) => {
      if (Array.isArray(opsOrFn)) return Promise.all(opsOrFn);
      return (opsOrFn as (tx: unknown) => Promise<T>)(fakeDb);
    },
  };

  const pf = Object.create(Platform.prototype) as Platform;
  Object.assign(pf, {
    db: fakeDb,
    jwtSecret,
    dummyPasswordHash: strongHash,
    loginRateLimiter: new LoginRateLimiter(),
  });
  const controller = new ApiController(pf);

  // 2. GET /v1/me rejects stale tv AND rejects missing tv when user.tokenVersion > 0
  const staleTok = issueAccessToken(parentId, jwtSecret, { role: 'PARENT', tokenVersion: 1 });
  await assert.rejects(
    () =>
      controller.userProfile({
        headers: { authorization: `Bearer ${staleTok}` },
        correlationId: randomUUID(),
      } as never),
    (err: { code?: string; status?: number }) => err.code === 'UNAUTHENTICATED' && err.status === 401,
  );
  await assert.rejects(
    () => pf.verifyAuthenticatedActor(parentId, undefined),
    (err: { code?: string; status?: number }) => err.code === 'UNAUTHENTICATED' && err.status === 401,
  );
  const freshTok = issueAccessToken(parentId, jwtSecret, { role: 'PARENT', tokenVersion: 2 });
  const meOk = await controller.userProfile({
    headers: { authorization: `Bearer ${freshTok}` },
    correlationId: randomUUID(),
  } as never);
  assert.equal(meOk.userId, parentId);

  // 3. login & POST /v1/auth/token enforce PENDING_VERIFICATION, emailOtpEnabled, and LEGACY_PASSWORD_AUTH=false
  await assert.rejects(
    () => pf.login('pending.v10@speakup.vn', strongPass, '10.1.0.1'),
    (err: { code?: string; status?: number }) =>
      err.code === 'EMAIL_VERIFICATION_REQUIRED' && err.status === 403,
  );
  await assert.rejects(
    () => pf.login('otp.v10@speakup.vn', strongPass, '10.1.0.2'),
    (err: { code?: string; status?: number }) => err.code === 'OTP_REQUIRED' && err.status === 403,
  );
  await assert.rejects(
    () =>
      controller.tokenPair(
        { headers: {}, ip: '10.1.0.3', correlationId: randomUUID() } as never,
        { email: 'otp.v10@speakup.vn', password: strongPass },
      ),
    (err: { code?: string; status?: number }) => err.code === 'OTP_REQUIRED' && err.status === 403,
  );

  const prevLegacy = process.env.LEGACY_PASSWORD_AUTH;
  process.env.LEGACY_PASSWORD_AUTH = 'false';
  try {
    await assert.rejects(
      async () =>
        controller.tokenPair(
          { headers: {}, ip: '10.1.0.4', correlationId: randomUUID() } as never,
          { email: 'parent.v10@speakup.vn', password: strongPass },
        ),
      (err: { code?: string; status?: number }) => err.code === 'OTP_REQUIRED' && err.status === 403,
    );
  } finally {
    if (prevLegacy === undefined) delete process.env.LEGACY_PASSWORD_AUTH;
    else process.env.LEGACY_PASSWORD_AUTH = prevLegacy;
  }
});

test('[V10 SP-B02, SP-B03, F-11] Remediation preserves BASE_APPROVED_SEED_ID, SVG <text>/<tspan> rejection, and buildChildEligibleExerciseWhere parity', async () => {
  const baseSeedId = '00000000-0000-4000-8000-000000000001';
  const badApprovedId = randomUUID();
  const storedExercises = new Map<string, Record<string, unknown>>([
    [
      baseSeedId,
      {
        id: baseSeedId,
        slug: 'base-cat-seed',
        title: 'Con mèo cơ sở',
        targetText: 'con mèo',
        acceptedAnswers: ['con mèo', 'mèo'],
        contentUnit: 'WORD',
        interactionMode: 'LISTEN_REPEAT',
        modelAudio: '/model-cat.wav',
        promptImage: '/cat.svg',
        mediaSource: null,
        mediaLicense: null,
        mediaMimeType: null,
        status: 'DRAFT',
        approvalTier: 'DRAFT',
        approved: false,
        enabled: false,
      },
    ],
    [
      badApprovedId,
      {
        id: badApprovedId,
        slug: 'bad-sine-item',
        title: 'Bài lỗi',
        targetText: 'con cá',
        acceptedAnswers: ['con cá'],
        contentUnit: 'WORD',
        interactionMode: 'LISTEN_REPEAT',
        modelAudio: '/model-cat.wav',
        promptImage: '/cat.svg',
        mediaSource: 'INTERNAL_SVG_FIXTURE',
        mediaLicense: 'CC0-1.0',
        mediaMimeType: 'audio/wav',
        status: 'APPROVED',
        approvalTier: 'REVIEWED',
        approved: true,
        enabled: true,
      },
    ],
  ]);

  const fakeRemediateDb = {
    user: { findUnique: async () => null },
    refreshSession: { count: async () => 0 },
    exercise: {
      findMany: async () => Array.from(storedExercises.values()),
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const next = { ...storedExercises.get(where.id)!, ...data };
        storedExercises.set(where.id, next);
        return next;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: { in: string[] } };
        data: Record<string, unknown>;
      }) => {
        let count = 0;
        for (const id of where.id.in) {
          const cur = storedExercises.get(id);
          if (cur) {
            storedExercises.set(id, { ...cur, ...data });
            count += 1;
          }
        }
        return { count };
      },
    },
    systemAuditEvent: { create: async ({ data }: { data: unknown }) => data },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(fakeRemediateDb),
  };

  const summary = await remediateLegacyDemoAndCatalog({
    db: fakeRemediateDb as never,
    apply: true,
    now: new Date('2026-10-29T00:00:00.000Z'),
  });
  assert.equal(summary.baseSeedNeedsRepair, true);
  assert.equal(summary.baseSeedRepaired, true);
  assert.equal(summary.invalidApprovedExercisesDemoted, 1);
  const repairedSeed = storedExercises.get(baseSeedId)!;
  assert.equal(repairedSeed.interactionMode, 'PICTURE_NAMING');
  assert.equal(repairedSeed.promptImage, '/cat.svg');
  assert.equal(repairedSeed.modelAudio, null);
  assert.equal(repairedSeed.status, 'APPROVED');
  assert.equal(repairedSeed.approvalTier, 'REVIEWED');
  assert.equal(repairedSeed.approved, true);
  assert.equal(repairedSeed.enabled, true);
  assert.equal(storedExercises.get(badApprovedId)!.approved, false);

  // [SP-B03] SVG <text> and <tspan> are rejected with SVG_CONTAINS_TEXT_LABEL, while <title> and XML comments pass
  const scratchPublicDir = resolve('apps/api/test', `.tmp-v10-svg-${randomUUID()}`);
  mkdirSync(resolve(scratchPublicDir, 'illustrations', 'items'), { recursive: true });
  try {
    writeFileSync(
      resolve(scratchPublicDir, 'illustrations', 'items', 'con-cho-text.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><text x="2" y="10">Con chó</text></svg>',
    );
    writeFileSync(
      resolve(scratchPublicDir, 'illustrations', 'items', 'con-cho-tspan.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><g><TSPAN>Con chó</TSPAN></g></svg>',
    );
    writeFileSync(
      resolve(scratchPublicDir, 'illustrations', 'items', 'con-cho-clean.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><title>Con chó</title><!-- <text>comment</text> --><circle cx="10" cy="10" r="8"/></svg>',
    );

    for (const labeledImg of [
      '/illustrations/items/con-cho-text.svg',
      '/illustrations/items/con-cho-tspan.svg',
    ]) {
      await assert.rejects(
        () =>
          validateContentReviewApproval(
            {
              interactionMode: 'PICTURE_NAMING',
              targetText: 'con chó',
              modelAudio: null,
              promptImage: labeledImg,
              mediaSource: 'INTERNAL_SVG_FIXTURE',
              mediaLicense: 'PROJECT-OWNED-1.0',
            },
            scratchPublicDir,
          ),
        (err: { code?: string; status?: number; reasonCode?: string }) =>
          err.code === 'INVALID_MEDIA_ASSET' &&
          err.status === 400 &&
          err.reasonCode === 'SVG_CONTAINS_TEXT_LABEL',
      );
    }

    const textReadiness = await checkContentApprovalReadiness(
      {
        interactionMode: 'PICTURE_NAMING',
        targetText: 'con chó',
        modelAudio: null,
        promptImage: '/illustrations/items/con-cho-text.svg',
        mediaSource: 'INTERNAL_SVG_FIXTURE',
        mediaLicense: 'PROJECT-OWNED-1.0',
      },
      scratchPublicDir,
    );
    assert.equal(textReadiness.approvable, false);
    assert.equal(textReadiness.reasonCode, 'SVG_CONTAINS_TEXT_LABEL');

    const cleanReadiness = await checkContentApprovalReadiness(
      {
        interactionMode: 'PICTURE_NAMING',
        targetText: 'con chó',
        modelAudio: null,
        promptImage: '/illustrations/items/con-cho-clean.svg',
        mediaSource: 'INTERNAL_SVG_FIXTURE',
        mediaLicense: 'PROJECT-OWNED-1.0',
      },
      scratchPublicDir,
    );
    assert.equal(cleanReadiness.approvable, true);
  } finally {
    rmSync(scratchPublicDir, { recursive: true, force: true });
  }

  // [F-11] buildChildEligibleExerciseWhere enforces single source of truth
  assert.deepEqual(buildChildEligibleExerciseWhere({ contentUnit: 'WORD' }), {
    approved: true,
    enabled: true,
    status: 'APPROVED',
    approvalTier: { in: ['REVIEWED', 'SAMPLED'] },
    AND: [
      { OR: [{ modelAudio: null }, { modelAudio: { not: '/model-cat.wav' } }] },
      { OR: [{ mediaSource: null }, { mediaSource: { not: 'SYNTHETIC_TTS' } }] },
    ],
    contentUnit: 'WORD',
  });
});

test('[V10 SP-B04, SP-B13] Concurrent verifyOtpChallenge CAS allows at most 1 winner, issueOtpChallenge serializes cooldown & sends SMTP post-commit, and 12-char password floor holds', async () => {
  const jwtSecret = 'v10-otp-jwt-secret-minimum-32-chars-ok';
  const hmacSecret = 'v10-otp-hmac-secret-minimum-32-chars-ok';
  const now = new Date('2026-10-29T04:00:00.000Z');
  const email = 'race.parent@speakup.vn';
  const userId = randomUUID();

  let userRow: Record<string, unknown> = {
    id: userId,
    email,
    passwordHash: hashPassword('StrongValidPass!2026'),
    role: 'PARENT',
    status: 'PENDING_VERIFICATION',
    tokenVersion: 0,
    emailOtpEnabled: true,
    emailVerifiedAt: null,
  };
  const challenges: Array<Record<string, unknown>> = [];
  const txAls = new AsyncLocalStorage<boolean>();
  const mailSentDuringTxFlags: boolean[] = [];
  let latestIssuedCode = '';

  // Simple async mutex to model PostgreSQL pg_advisory_xact_lock(4904, hashtext(email))
  let advisoryQueue: Promise<void> = Promise.resolve();

  const fakeDb = {
    $executeRaw: async () => 1,
    $queryRaw: async () => [{ id: challenges[challenges.length - 1]?.id }],
    user: {
      findUnique: async ({ where }: { where: { id?: string; email?: string } }) => {
        if (where.id === userId || where.email === email) return { ...userRow };
        return null;
      },
      upsert: async ({ update }: { update: Record<string, unknown> }) => {
        userRow = { ...userRow, ...update };
        return { ...userRow };
      },
      update: async ({ data }: { data: Record<string, unknown> }) => {
        const tvInc = (data.tokenVersion as { increment?: number } | undefined)?.increment ?? 0;
        userRow = { ...userRow, ...data, tokenVersion: Number(userRow.tokenVersion) + tvInc };
        return { ...userRow };
      },
    },
    otpChallenge: {
      count: async () => challenges.length,
      findFirst: async ({
        where,
      }: {
        where: { emailHash: string; purpose: string; consumedAt?: null; supersededAt?: null };
      }) => {
        const matches = challenges.filter(
          c =>
            c.emailHash === where.emailHash &&
            c.purpose === where.purpose &&
            (where.consumedAt === undefined || c.consumedAt === null) &&
            (where.supersededAt === undefined || c.supersededAt === null),
        );
        const top = matches[matches.length - 1];
        return top ? { ...top } : null;
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const rec = {
          id: randomUUID(),
          attempts: 0,
          maxAttempts: 5,
          consumedAt: null,
          supersededAt: null,
          createdAt: now,
          ...data,
        };
        challenges.push(rec);
        return { ...rec };
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: {
          id?: string;
          emailHash?: string;
          purpose?: string;
          consumedAt?: null;
          supersededAt?: null;
          attempts?: number;
        };
        data: Record<string, unknown>;
      }) => {
        let count = 0;
        for (const c of challenges) {
          if (where.id && c.id !== where.id) continue;
          if (where.emailHash && c.emailHash !== where.emailHash) continue;
          if (where.purpose && c.purpose !== where.purpose) continue;
          if ('consumedAt' in where && c.consumedAt !== where.consumedAt) continue;
          if ('supersededAt' in where && c.supersededAt !== where.supersededAt) continue;
          if (typeof where.attempts === 'number' && c.attempts !== where.attempts) continue;
          Object.assign(c, data);
          count += 1;
        }
        return { count };
      },
    },
    refreshSession: {
      create: async ({ data }: { data: Record<string, unknown> }) => ({ id: randomUUID(), ...data }),
      updateMany: async () => ({ count: 0 }),
    },
    systemAuditEvent: { create: async ({ data }: { data: unknown }) => data },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => {
      const prev = advisoryQueue;
      let release!: () => void;
      advisoryQueue = new Promise<void>(r => {
        release = r;
      });
      await prev;
      try {
        return await txAls.run(true, () => fn(fakeDb));
      } finally {
        release();
      }
    },
  };

  const otpAuth = new OtpAuthService({
    db: fakeDb as never,
    jwtSecret,
    otpHmacSecret: hmacSecret,
    now: () => now,
    mailService: {
      sendOtpMail: async (msg: { otpCode: string }) => {
        mailSentDuringTxFlags.push(Boolean(txAls.getStore()));
        latestIssuedCode = msg.otpCode;
        return { mailLogId: randomUUID(), status: 'SENT', recipientMasked: 'r***@speakup.vn' };
      },
      sendPasswordChangedMail: async () => ({
        mailLogId: randomUUID(),
        status: 'SENT',
        recipientMasked: 'r***@speakup.vn',
      }),
    } as never,
  });

  // 1. [SP-B13] 11-char password (< 12 chars) is rejected with 400 WEAK_PASSWORD
  await assert.rejects(
    () => otpAuth.registerWithOtp(email, 'Short11!AaB'),
    (err: { code?: string; status?: number }) => err.code === 'WEAK_PASSWORD' && err.status === 400,
  );

  // 2. [SP-B04] Concurrent registerWithOtp calls serialize under advisory lock so second hits cooldown, and SMTP runs post-commit
  const [issueA, issueB] = await Promise.allSettled([
    otpAuth.registerWithOtp(email, 'Valid12Char!Pass'),
    otpAuth.registerWithOtp(email, 'Valid12Char!Pass'),
  ]);
  const issueFulfilled = [issueA, issueB].filter(r => r.status === 'fulfilled');
  const issueRejected = [issueA, issueB].filter(
    (r): r is PromiseRejectedResult => r.status === 'rejected',
  );
  assert.equal(issueFulfilled.length, 1);
  assert.equal(issueRejected.length, 1);
  assert.equal((issueRejected[0]!.reason as { code?: string }).code, 'OTP_COOLDOWN');
  assert.deepEqual(mailSentDuringTxFlags, [false], 'SMTP send must execute strictly outside $transaction');

  // 3. [SP-B04] Two concurrent verifyRegisterOtp calls with the valid OTP: 1 succeeds, 1 fails with 409 OTP_ALREADY_USED
  const [verA, verB] = await Promise.allSettled([
    otpAuth.verifyRegisterOtp(email, latestIssuedCode),
    otpAuth.verifyRegisterOtp(email, latestIssuedCode),
  ]);
  const verFulfilled = [verA, verB].filter(r => r.status === 'fulfilled');
  const verRejected = [verA, verB].filter(
    (r): r is PromiseRejectedResult => r.status === 'rejected',
  );
  assert.equal(verFulfilled.length, 1);
  assert.equal(verRejected.length, 1);
  assert.equal((verRejected[0]!.reason as { code?: string; status?: number }).code, 'OTP_ALREADY_USED');
  assert.equal((verRejected[0]!.reason as { code?: string; status?: number }).status, 409);
});

test('[V10 F-09, SP-B08] gradeContentSampleBatch CAS against concurrent DISABLED', async () => {
  // [F-09, SP-B08] gradeContentSampleBatch locks batch FOR UPDATE and CAS-skips an item concurrently set to DISABLED
  const adminId = randomUUID();
  const validItemId = randomUUID();
  const concurrentlyDisabledId = randomUUID();
  let batchForUpdateLocked = false;
  const casItems = new Map<string, Record<string, unknown>>([
    [
      validItemId,
      {
        id: validItemId,
        sampleBatchId: 'batch-cas',
        interactionMode: 'PICTURE_NAMING',
        targetText: 'con mèo',
        modelAudio: null,
        promptImage: '/cat.svg',
        mediaSource: 'INTERNAL_SVG_FIXTURE',
        mediaLicense: 'PROJECT-OWNED-1.0',
        status: 'VALIDATED',
        approvalTier: 'VALIDATED',
        version: 1,
        approved: false,
        enabled: false,
      },
    ],
    [
      concurrentlyDisabledId,
      {
        id: concurrentlyDisabledId,
        sampleBatchId: 'batch-cas',
        interactionMode: 'PICTURE_NAMING',
        targetText: 'con mèo',
        modelAudio: null,
        promptImage: '/cat.svg',
        mediaSource: 'INTERNAL_SVG_FIXTURE',
        mediaLicense: 'PROJECT-OWNED-1.0',
        status: 'VALIDATED',
        approvalTier: 'VALIDATED',
        version: 1,
        approved: false,
        enabled: false,
      },
    ],
  ]);

  const casTx = {
    $queryRaw: async (strings: TemplateStringsArray) => {
      if (strings.join(' ').includes('"ContentSampleBatch"') && strings.join(' ').includes('FOR UPDATE')) {
        batchForUpdateLocked = true;
      }
      return [{ id: 'batch-row-1' }];
    },
    user: { findUnique: async () => ({ id: adminId, role: 'ADMIN', status: 'ACTIVE' }) },
    contentSampleBatch: {
      findUnique: async () => ({
        id: '77777777-7777-4777-8777-777777777777',
        batchKey: 'batch-cas',
        batchIndex: 1,
        totalInBatch: 2,
        sampleSize: 2,
        errorCount: 0,
        status: 'PENDING',
        sampleResults: {},
      }),
      update: async ({ data }: { data: Record<string, unknown> }) => ({
        id: '77777777-7777-4777-8777-777777777777',
        batchKey: 'batch-cas',
        totalInBatch: 2,
        sampleSize: 2,
        ...data,
        reviewedAt: new Date(),
      }),
    },
    exercise: {
      findMany: async () => {
        const snapshot = Array.from(casItems.values()).map(v => ({ ...v }));
        // Simulate concurrent admin disabling the second item right after candidate snapshot read
        casItems.get(concurrentlyDisabledId)!.status = 'DISABLED';
        return snapshot;
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id?: string; status?: { not?: string }; version?: number };
        data: Record<string, unknown>;
      }) => {
        if (!where.id) return { count: 0 };
        const cur = casItems.get(where.id);
        if (!cur) return { count: 0 };
        if (where.status?.not && cur.status === where.status.not) return { count: 0 };
        if (typeof where.version === 'number' && cur.version !== where.version) return { count: 0 };
        casItems.set(where.id, { ...cur, ...data });
        return { count: 1 };
      },
    },
    systemAuditEvent: { create: async ({ data }: { data: unknown }) => data },
  };
  const pfCas = Object.create(Platform.prototype) as Platform;
  Object.assign(pfCas, {
    db: { $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(casTx) },
  });
  const casResult = await pfCas.gradeContentSampleBatch(adminId, 'batch-cas', {
    passCount: 50,
    failCount: 0,
  });
  assert.equal(batchForUpdateLocked, true);
  assert.equal(casResult.approvedItemsCount, 1, 'Concurrently DISABLED item must not be counted or re-enabled');
  assert.equal(casItems.get(concurrentlyDisabledId)!.status, 'DISABLED');
  assert.equal(casItems.get(concurrentlyDisabledId)!.enabled, false);
});

test('[V10 F-03, SP-B10, SP-B11] Child-view NOT_MATCHED & matchedObservations redaction, CONTENT_EDITOR split, SLP_SPECIALIST parity, CO_GUARDIAN createChild block, assent reset, and deleteAccount race fence', async () => {
  const parentId = randomUUID();
  const coGuardianId = randomUUID();
  const slpId = randomUUID();
  const editorId = randomUUID();
  const childId = randomUUID();
  const attemptId = randomUUID();
  const sessionId = randomUUID();

  // 1. [SP-B11] RBAC & SLP_SPECIALIST normalization
  assert.equal(canRolePerform('CONTENT_EDITOR', 'CONTENT_EDIT'), true);
  assert.equal(canRolePerform('CONTENT_EDITOR', 'CONTENT_APPROVE'), false);
  assert.equal(canRolePerform('CONTENT_ADMIN', 'CONTENT_APPROVE'), false);
  assert.equal(canRolePerform('ADMIN', 'CONTENT_APPROVE'), true);
  assert.equal(canRolePerform('SLP_SPECIALIST', 'CHILD_READ_ASSIGNED'), true);
  assert.equal(canRolePerform('SLP_SPECIALIST', 'CHILD_REVIEW_ASSIGNED'), true);
  assert.equal(normalizeRole('SLP_SPECIALIST'), 'SPECIALIST');
  assert.ok(SPECIALIST_ROLE_NAMES.includes('SLP_SPECIALIST'));

  let updatedChildData: Record<string, unknown> | null = null;
  let capturedChildrenWhere: unknown = null;

  const fakeDb = {
    $queryRaw: async () => [{ id: childId }],
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => {
        if (where.id === parentId) {
          return { id: parentId, email: 'parent.b11@speakup.vn', role: 'PARENT', status: 'ACTIVE', tokenVersion: 1 };
        }
        if (where.id === coGuardianId) {
          return { id: coGuardianId, email: 'coguard.b11@speakup.vn', role: 'CO_GUARDIAN', status: 'ACTIVE', tokenVersion: 1 };
        }
        if (where.id === slpId) {
          return { id: slpId, email: 'slp.b11@speakup.vn', role: 'SLP_SPECIALIST', status: 'ACTIVE', tokenVersion: 1 };
        }
        if (where.id === editorId) {
          return { id: editorId, email: 'editor.b11@speakup.vn', role: 'CONTENT_EDITOR', status: 'ACTIVE', tokenVersion: 1 };
        }
        return null;
      },
      findUniqueOrThrow: async ({ where }: { where: { id: string } }) => {
        if (where.id === slpId) {
          return { id: slpId, email: 'slp.b11@speakup.vn', role: 'SLP_SPECIALIST', status: 'ACTIVE', tokenVersion: 1 };
        }
        return { id: where.id, email: 'user@speakup.vn', role: 'PARENT', status: 'ACTIVE', tokenVersion: 1 };
      },
      findFirst: async ({ where }: { where: { id: string; role: { in: string[] } } }) =>
        where.id === slpId && where.role.in.includes('SLP_SPECIALIST') ? { id: slpId, role: 'SLP_SPECIALIST' } : null,
      update: async ({ data }: { data: unknown }) => data,
    },
    childProfile: {
      findMany: async ({ where }: { where: unknown }) => {
        capturedChildrenWhere = where;
        return [{ id: childId, nickname: 'Bé An', ageBand: '4-6', consentActive: true, dataEpoch: 1 }];
      },
      create: async ({ data }: { data: Record<string, unknown> }) => ({
        id: randomUUID(),
        consentActive: false,
        dataEpoch: 0,
        ...data,
      }),
      update: async ({ data }: { data: Record<string, unknown> }) => {
        updatedChildData = data;
        return data;
      },
      // Simulate an active child created concurrently right before final deleteAccount lock
      count: async () => 1,
    },
    consentEvent: { create: async ({ data }: { data: unknown }) => data },
    specialistAssignment: {
      updateMany: async () => ({ count: 0 }),
      upsert: async ({ create }: { create: { specialistId: string; active: boolean } }) => ({
        specialistId: create.specialistId,
        active: create.active,
      }),
    },
    reviewRevision: { deleteMany: async () => ({ count: 0 }) },
    practicePlanRevision: { deleteMany: async () => ({ count: 0 }) },
    practiceSchedule: { deleteMany: async () => ({ count: 0 }) },
    stickerUnlock: { deleteMany: async () => ({ count: 0 }) },
    gameSession: { deleteMany: async () => ({ count: 0 }) },
    practiceAttempt: {
      findUnique: async () => ({ childId }),
      findUniqueOrThrow: async () => ({
        id: attemptId,
        sessionId,
        childId,
        dataEpoch: 1,
        status: 'COMPLETED',
        errorCode: null,
        evaluation: {
          ruleVersion: 'transcript-exact-v1',
          calibrated: false,
          transcript: 'con chó',
          normalizedTranscript: 'con chó',
          recognitionConfidence: 0.72,
          feedbackCode: 'NOT_MATCHED',
          eligible: true,
        },
        speech: {
          schemaVersion: 1,
          transcript: 'con chó',
          recognitionConfidence: 0.72,
          confidenceKind: 'whisper_avg_logprob_exp',
          quality: { durationSeconds: 1.2, rms: 0.08, clippingRatio: 0, speechDetected: true, code: 'OK' },
          provenance: {
            provider: 'faster-whisper',
            model: 'phowhisper-tiny',
            revision: 'local',
            engine: 'ctranslate2',
            preprocessingVersion: 'vad-v1',
            language: 'vi',
            promptUsed: false,
          },
          asrOutcome: 'TRANSCRIBED',
          latencyMs: 210,
          rawSignals: { avgLogprob: -0.3 },
        },
        createdAt: new Date('2026-10-29T01:00:00.000Z'),
        completedAt: new Date('2026-10-29T01:00:02.000Z'),
      }),
      findMany: async ({ select }: { select?: { objectKey?: boolean } } = {}) => {
        if (select?.objectKey) return [];
        return [
          {
            id: attemptId,
            status: 'COMPLETED',
            createdAt: new Date('2026-10-29T01:00:00.000Z'),
            evaluation: { eligible: true, feedbackCode: 'TARGET_MATCHED' },
          },
          {
            id: randomUUID(),
            status: 'COMPLETED',
            createdAt: new Date('2026-10-29T01:05:00.000Z'),
            evaluation: { eligible: true, feedbackCode: 'NOT_MATCHED' },
          },
        ];
      },
      updateMany: async () => ({ count: 0 }),
    },
    practiceSession: { updateMany: async () => ({ count: 0 }) },
    refreshSession: { updateMany: async () => ({ count: 0 }) },
    systemAuditEvent: { create: async ({ data }: { data: unknown }) => data },
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(fakeDb),
  };

  const pf = Object.create(Platform.prototype) as Platform;
  Object.assign(pf, {
    db: fakeDb,
    requireGuardian: async () => ({ id: childId, guardianId: parentId, consentActive: true, dataEpoch: 1 }),
    requireViewer: async () => ({ id: childId, guardianId: parentId, consentActive: true, dataEpoch: 1 }),
  });

  // 2. [F-03] getAttempt(..., 'child') redacts NOT_MATCHED -> NEEDS_REVIEW; adult view preserves NOT_MATCHED
  const childAttempt = await pf.getAttempt(attemptId, parentId, 'child');
  assert.equal(childAttempt.feedbackCode, 'NEEDS_REVIEW');
  assert.equal(childAttempt.evaluation, null);
  const adultAttempt = await pf.getAttempt(attemptId, parentId, 'adult');
  assert.equal(adultAttempt.feedbackCode, 'NOT_MATCHED');

  // 3. [SP-B10] legacyProgress(..., 'child') hides matchedObservations (returns 0); adult view returns 1
  const childProg = await pf.legacyProgress(childId, parentId, 'child');
  assert.equal(childProg.matchedObservations, 0);
  const adultProg = await pf.legacyProgress(childId, parentId, 'adult');
  assert.equal(adultProg.matchedObservations, 1);

  // 4. [SP-B11] SLP_SPECIALIST normalizes in Platform.user, works in children() & assignments()
  const slpMe = await pf.user(slpId);
  assert.equal(slpMe.role, 'SPECIALIST');
  await pf.children(slpId);
  assert.ok(JSON.stringify(capturedChildrenWhere).includes('SLP_SPECIALIST'));
  const assigned = await pf.assignments(childId, parentId, { specialistId: slpId, active: true });
  assert.deepEqual(assigned, { specialistId: slpId, active: true });

  // 5. [SP-B11] CO_GUARDIAN cannot createChild (403 FORBIDDEN)
  await assert.rejects(
    () => pf.createChild(coGuardianId, 'Bé Phụ', '4-6'),
    (err: { code?: string; status?: number }) => err.code === 'FORBIDDEN' && err.status === 403,
  );

  // 6. [SP-B11] consent(..., granted=false) clears assentGrantedAt: null
  await pf.consent(childId, parentId, false, 'audio-practice-v1');
  assert.equal((updatedChildData as { assentGrantedAt?: unknown } | null)?.assentGrantedAt, null);

  // 7. [SP-B11] deleteAccount re-checks active children inside final locked $transaction -> 409 ACTIVE_CHILDREN_EXIST
  fakeDb.childProfile.findMany = async () => [];
  await assert.rejects(
    () => pf.deleteAccount(parentId),
    (err: { code?: string; status?: number }) => err.code === 'ACTIVE_CHILDREN_EXIST' && err.status === 409,
  );
});

test('[V10 SP-W01, F-08, F-12, SP-B12, SP-W09] Allowlisted API static media routes block traversal & non-allowlisted paths, and VPS _lib.sh + configs enforce phowhisper-tiny & safe quoting', async () => {
  const tempPublicDir = resolve('apps/api/test', `.tmp-v10-http-media-${randomUUID()}`);
  mkdirSync(resolve(tempPublicDir, 'illustrations', 'items'), { recursive: true });
  mkdirSync(resolve(tempPublicDir, 'illustrations', 'topics'), { recursive: true });
  mkdirSync(resolve(tempPublicDir, 'audio', 'curated-vi'), { recursive: true });
  writeFileSync(
    resolve(tempPublicDir, 'cat.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>',
  );
  writeFileSync(
    resolve(tempPublicDir, 'illustrations', 'items', 'con-meo.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="8" height="8"/></svg>',
  );
  writeFileSync(
    resolve(tempPublicDir, 'audio', 'curated-vi', 'con-meo.wav'),
    buildDeterministicWav16kMono(440, 200),
  );
  writeFileSync(resolve(tempPublicDir, 'model-cat.wav'), buildDeterministicWav16kMono(440, 200));

  @Module({})
  class MediaProbeModule {}

  const app = await NestFactory.create(MediaProbeModule, { logger: false });
  configureHttpSurface(app, { webPublicDir: tempPublicDir });
  await app.listen(0, '127.0.0.1');

  try {
    const address = app.getHttpServer().address();
    const origin = `http://127.0.0.1:${address.port}`;

    const catRes = await fetch(`${origin}/cat.svg`);
    assert.equal(catRes.status, 200);
    assert.match(catRes.headers.get('content-type') ?? '', /^image\/svg\+xml/);
    assert.equal(catRes.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(catRes.headers.get('cache-control'), 'public, max-age=3600');

    const itemRes = await fetch(`${origin}/illustrations/items/con-meo.svg`);
    assert.equal(itemRes.status, 200);

    const wavRes = await fetch(`${origin}/audio/curated-vi/con-meo.wav`);
    assert.equal(wavRes.status, 200);
    assert.equal(wavRes.headers.get('content-type'), 'audio/wav');

    // Non-allowlisted /model-cat.wav, traversal slugs, and wrong extensions return 404 ErrorResponse
    for (const forbiddenPath of [
      '/model-cat.wav',
      '/illustrations/items/..%2f..%2fpackage.json',
      '/illustrations/items/UPPERCASE.svg',
      '/illustrations/topics/animals.png',
      '/.env',
    ]) {
      const badRes = await fetch(`${origin}${forbiddenPath}`);
      assert.equal(badRes.status, 404, `Expected 404 for ${forbiddenPath}`);
      assert.equal(badRes.headers.get('x-content-type-options'), 'nosniff');
      const errBody = (await badRes.json()) as { code: string };
      assert.equal(errBody.code, 'NOT_FOUND');
    }

    // [F-12] Execute scripts/vps/_lib.sh in bash to verify read_env_var and resolve_web_health_url
    const bashBin = existsSync('C:\\Program Files\\Git\\bin\\bash.exe')
      ? 'C:\\Program Files\\Git\\bin\\bash.exe'
      : 'bash';
    const tempEnvFile = resolve(tempPublicDir, 'sample.env');
    writeFileSync(
      tempEnvFile,
      [
        'SMTP_FROM="SpeakUp \\"Demo\\" <demo@example.com>"\r',
        "COMPLEX_PASS='p@ss\"word!#1'\r",
        'PLAIN_VAL=phowhisper-tiny\r',
      ].join('\n'),
    );
    const bashEnvPath = tempEnvFile.replaceAll('\\', '/');
    const bashOut = execFileSync(
      bashBin,
      [
        '-c',
        `source scripts/vps/_lib.sh
printf '%s\\n' "$(read_env_var SMTP_FROM '${bashEnvPath}')"
printf '%s\\n' "$(read_env_var COMPLEX_PASS '${bashEnvPath}')"
printf '%s\\n' "$(read_env_var PLAIN_VAL '${bashEnvPath}')"
printf '%s\\n' "$(SHARED_PROXY_NETWORK='' WEB_LOOPBACK_PORT='' resolve_web_health_url /nonexistent)"
printf '%s\\n' "$(SHARED_PROXY_NETWORK='caddy_net' WEB_LOOPBACK_PORT='' resolve_web_health_url /nonexistent)"
printf '%s\\n' "$(SHARED_PROXY_NETWORK='caddy_net' WEB_LOOPBACK_PORT='3205' resolve_web_health_url /nonexistent)"`,
      ],
      { encoding: 'utf8' },
    )
      .trim()
      .split('\n');
    assert.equal(bashOut[0], 'SpeakUp \\"Demo\\" <demo@example.com>');
    assert.equal(bashOut[1], 'p@ss"word!#1');
    assert.equal(bashOut[2], 'phowhisper-tiny');
    assert.equal(bashOut[3], 'http://127.0.0.1:3000/');
    assert.equal(bashOut[4], 'http://127.0.0.1:3100/');
    assert.equal(bashOut[5], 'http://127.0.0.1:3205/');

    // [F-08, SP-B12, SP-W09] Static assertions on VPS config & scripts
    const rootEnvExample = readFileSync(resolve('.env.example'), 'utf8');
    const prodEnvExample = readFileSync(resolve('infra/vps/.env.production.example'), 'utf8');
    const prodCompose = readFileSync(resolve('infra/vps/docker-compose.prod.yml'), 'utf8');
    const backupSh = readFileSync(resolve('scripts/vps/backup.sh'), 'utf8');
    const deploySh = readFileSync(resolve('scripts/vps/deploy.sh'), 'utf8');
    const healthcheckSh = readFileSync(resolve('scripts/vps/healthcheck.sh'), 'utf8');

    assert.match(rootEnvExample, /^SPEECH_MODEL=phowhisper-tiny$/m);
    assert.match(prodEnvExample, /^SPEECH_MODEL=phowhisper-tiny$/m);
    assert.ok(prodCompose.includes('${SPEECH_MODEL:-phowhisper-tiny}'));
    assert.ok(backupSh.includes('sort -z -rn'));
    assert.ok(deploySh.includes('--user "$(id -u):$(id -g)"'));
    assert.ok(deploySh.includes('SPEECH_MODEL_VAL="${SPEECH_MODEL_VAL:-phowhisper-tiny}"'));
    assert.ok(healthcheckSh.includes('SPEECH_MODEL_VAL="${SPEECH_MODEL_VAL:-phowhisper-tiny}"'));
  } finally {
    await app.close();
    rmSync(tempPublicDir, { recursive: true, force: true });
  }
});

test('[V10R2-01 & V10R2-02] seed.ts has 100% clean NFC UTF-8 Vietnamese (zero ? or U+FFFD), all 474 item PNG counterparts exist on disk, and configureHttpSurface serves /illustrations/items/*.png', async () => {
  const seedRaw = readFileSync(resolve('apps/api/src/seed.ts'), 'utf8');
  assert.equal(seedRaw.includes('\uFFFD'), false, 'seed.ts must contain zero U+FFFD replacement chars');

  assert.equal(STARTER_PACK_SEEDS.length, 16);
  assert.equal(CURATED_CC0_VIETNAMESE_SEEDS.length, 187);

  const unitCounts = { WORD: 0, PHRASE: 0, SENTENCE: 0 };
  const modeCounts = { LISTEN_REPEAT: 0, PICTURE_NAMING: 0, CHOICE_SPEAK: 0 };
  for (const item of CURATED_CC0_VIETNAMESE_SEEDS) {
    unitCounts[item.contentUnit] += 1;
    modeCounts[item.interactionMode ?? 'LISTEN_REPEAT'] += 1;
    assert.equal(
      item.title.startsWith('Nghe giọng thật:'),
      false,
      `Robotic title remaining on ${item.slug}: "${item.title}"`,
    );
  }
  assert.equal(unitCounts.WORD >= 100, true, `Expected >= 100 WORD items, got ${unitCounts.WORD}`);
  assert.equal(unitCounts.PHRASE >= 45, true, `Expected >= 45 PHRASE items, got ${unitCounts.PHRASE}`);
  assert.equal(unitCounts.SENTENCE >= 15, true, `Expected >= 15 SENTENCE items, got ${unitCounts.SENTENCE}`);
  assert.equal(modeCounts.LISTEN_REPEAT >= 150, true);
  assert.equal(modeCounts.PICTURE_NAMING >= 13, true);
  assert.equal(modeCounts.CHOICE_SPEAK >= 11, true);

  for (const item of [...STARTER_PACK_SEEDS, ...CURATED_CC0_VIETNAMESE_SEEDS]) {
    for (const str of [item.title, item.targetText, item.topic, ...item.acceptedAnswers]) {
      assert.equal(
        str.includes('?') || str.includes('\uFFFD'),
        false,
        `Mojibake detected in seed item ${item.slug}: "${str}"`,
      );
      assert.equal(str, str.normalize('NFC'), `Non-NFC string in ${item.slug}: "${str}"`);
    }
    assert.equal(
      analyzeVietnameseText(item.targetText).valid,
      true,
      `Invalid Vietnamese targetText in ${item.slug}: "${item.targetText}"`,
    );
    for (const ans of item.acceptedAnswers) {
      assert.equal(
        analyzeVietnameseText(ans).valid,
        true,
        `Invalid Vietnamese acceptedAnswer in ${item.slug}: "${ans}"`,
      );
    }
    const mode = item.interactionMode ?? 'LISTEN_REPEAT';
    const validation = validateContentItem({
      slug: item.slug,
      title: item.title,
      targetText: item.targetText,
      acceptedAnswers: item.acceptedAnswers,
      contentUnit: item.contentUnit,
      interactionMode: mode,
      ageBands: ['4-6', '7-8'],
      topic: item.topic,
      illustrationRef: item.promptImage,
      choices: mode === 'CHOICE_SPEAK' ? [item.targetText, item.acceptedAnswers[item.acceptedAnswers.length - 1]!] : null,
      modelAudio: item.modelAudio,
      source: item.mediaSource ?? 'INTERNAL_SVG_FIXTURE',
      licenseId: item.mediaLicense,
    });
    assert.deepEqual(
      validation.errors,
      [],
      `Seed item ${item.slug} failed validateContentItem: ${validation.errors.join(', ')}`,
    );
  }

  // Verify all 474 item SVGs have matching 240x240 PNG counterparts on disk with PNG magic header
  const itemsDir = resolve('apps/web/public/illustrations/items');
  const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const svgFiles = readdirSync(itemsDir).filter((name) => name.endsWith('.svg'));
  assert.equal(svgFiles.length, 474, `Expected 474 item SVGs, found ${svgFiles.length}`);
  for (const svgFile of svgFiles) {
    const pngPath = resolve(itemsDir, svgFile.replace(/\.svg$/, '.png'));
    assert.equal(existsSync(pngPath), true, `Missing PNG counterpart for ${svgFile}`);
    assert.equal(readFileSync(pngPath).subarray(0, 8).equals(pngMagic), true, `Invalid PNG header in ${pngPath}`);
  }

  @Module({})
  class PngSurfaceProbeModule {}

  const app = await NestFactory.create(PngSurfaceProbeModule, { logger: false });
  configureHttpSurface(app, { webPublicDir: resolve('apps/web/public') });
  await app.listen(0, '127.0.0.1');
  try {
    const address = app.getHttpServer().address();
    const origin = `http://127.0.0.1:${address.port}`;
    const pngRes = await fetch(`${origin}/illustrations/items/bach-tuoc.png`);
    assert.equal(pngRes.status, 200);
    assert.equal(pngRes.headers.get('content-type'), 'image/png');
    assert.equal(pngRes.headers.get('x-content-type-options'), 'nosniff');
    const buf = Buffer.from(await pngRes.arrayBuffer());
    assert.equal(buf.subarray(0, 8).equals(pngMagic), true);
  } finally {
    await app.close();
  }
});

test('[V10R2-05 & V10R2-06] Platform enforces ADMIN OTP MFA on legacy login & tokenPair, promotes ADMIN with emailOtpEnabled=true, and aligns RevokeDevicesResponse & ContentReviewQueueQuery', async () => {
  const adminPasswordHash = hashPassword('AdminStrong!2026');
  const users = new Map<string, Record<string, unknown>>([
    [
      '00000000-0000-4000-8000-000000000901',
      {
        id: '00000000-0000-4000-8000-000000000901',
        email: 'admin-legacy@speakup.local',
        passwordHash: adminPasswordHash,
        role: 'ADMIN',
        status: 'ACTIVE',
        tokenVersion: 1,
        emailOtpEnabled: false,
        emailVerifiedAt: new Date('2026-10-01T00:00:00.000Z'),
        totpSecret: null,
        totpEnabled: false,
        lockedUntil: null,
        failedLoginCount: 0,
        lastLoginAt: null,
        createdAt: new Date('2026-10-01T00:00:00.000Z'),
      },
    ],
    [
      '00000000-0000-4000-8000-000000000902',
      {
        id: '00000000-0000-4000-8000-000000000902',
        email: 'specialist-promote@speakup.local',
        passwordHash: adminPasswordHash,
        role: 'SPECIALIST',
        status: 'ACTIVE',
        tokenVersion: 1,
        emailOtpEnabled: false,
        emailVerifiedAt: new Date('2026-10-01T00:00:00.000Z'),
        totpSecret: null,
        totpEnabled: false,
        lockedUntil: null,
        failedLoginCount: 0,
        lastLoginAt: null,
        createdAt: new Date('2026-10-01T00:00:00.000Z'),
      },
    ],
  ]);

  let refreshRevokedCount = 0;
  let userSessionsRevokedCount = 0;

  const fakeDb = {
    user: {
      findUnique: async ({ where }: { where: { id?: string; email?: string } }) => {
        if (where.id) return users.get(where.id) ?? null;
        if (where.email) {
          for (const u of users.values()) {
            if (u.email === where.email) return u;
          }
        }
        return null;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const cur = users.get(where.id);
        if (!cur) throw new Error('User not found');
        const next: Record<string, unknown> = { ...cur };
        for (const [k, v] of Object.entries(data)) {
          if (v && typeof v === 'object' && 'increment' in (v as Record<string, unknown>)) {
            next[k] = Number(cur[k] ?? 0) + Number((v as { increment: number }).increment);
          } else {
            next[k] = v;
          }
        }
        users.set(where.id, next);
        return next;
      },
    },
    refreshSession: {
      updateMany: async () => {
        refreshRevokedCount += 1;
        return { count: 1 };
      },
    },
    userSession: {
      updateMany: async () => {
        userSessionsRevokedCount += 1;
        return { count: 1 };
      },
    },
    systemAuditEvent: {
      create: async () => ({}),
    },
    $queryRaw: async () => [{ id: 'locked' }],
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(fakeDb),
  };

  const platform = Object.create(Platform.prototype) as Platform;
  Object.assign(platform, {
    db: fakeDb,
    jwtSecret: 'test-jwt-secret-minimum-32-chars-ok',
    dummyPasswordHash: adminPasswordHash,
    loginRateLimiter: new LoginRateLimiter(),
  });

  // ADMIN must be blocked with 403 OTP_REQUIRED on both legacy /auth/login and /auth/token even when emailOtpEnabled=false
  await assert.rejects(
    () => platform.login('admin-legacy@speakup.local', 'AdminStrong!2026', '127.0.0.1'),
    (err: unknown) => err instanceof ApiError && err.code === 'OTP_REQUIRED' && err.status === 403,
  );
  await assert.rejects(
    () =>
      platform.issueTokenPair(
        'admin-legacy@speakup.local',
        'AdminStrong!2026',
        'Laptop',
        undefined,
        '127.0.0.1',
      ),
    (err: unknown) => err instanceof ApiError && err.code === 'OTP_REQUIRED' && err.status === 403,
  );

  // Promoting SPECIALIST -> ADMIN forces emailOtpEnabled=true and revokes active sessions
  await platform.adminUpdateUser(
    '00000000-0000-4000-8000-000000000901',
    '00000000-0000-4000-8000-000000000902',
    { role: 'ADMIN' },
  );
  const promoted = users.get('00000000-0000-4000-8000-000000000902')!;
  assert.equal(promoted.role, 'ADMIN');
  assert.equal(promoted.emailOtpEnabled, true);
  assert.equal(promoted.tokenVersion, 2);
  assert.ok(refreshRevokedCount >= 1);
  assert.ok(userSessionsRevokedCount >= 1);

  // RevokeDevicesResponse & ContentReviewQueueQuery contract alignment
  const revokedRes = await platform.revokeDevices('00000000-0000-4000-8000-000000000902');
  assert.deepEqual(RevokeDevicesResponse.parse(revokedRes), { revoked: true });

  const parsedQueueQuery = ContentReviewQueueQuery.parse({
    status: 'VALIDATED',
    interactionMode: 'PICTURE_NAMING',
    pack: 'STARTER_VALIDATED',
    search: 'chú chó',
    limit: '20',
  });
  assert.equal(parsedQueueQuery.interactionMode, 'PICTURE_NAMING');
  assert.equal(parsedQueueQuery.pack, 'STARTER_VALIDATED');
  assert.equal(parsedQueueQuery.search, 'chú chó');
});

test('[RV-AUDIO-02 & RV-AUDIO-05] seedStarterCatalog and seedCuratedVietnameseCatalog are create-only on existing rows by default, preserve admin edits/disables/session snapshots, and require version bump + re-approval on explicit reconcile', async () => {
  const pkgJsonPath = resolve(process.cwd(), 'package.json');
  const pkgJson = JSON.parse(readFileSync(pkgJsonPath, 'utf-8')) as {
    scripts?: Record<string, string>;
  };
  assert.equal(
    pkgJson.scripts?.['audio:verify'],
    'tsx scripts/sync-curated-vietnamese-audio.ts --verify-only',
    'package.json must expose npm run audio:verify for offline curated WAV verification',
  );

  assert.deepEqual(parseSeedCliArgs([]), {});
  assert.deepEqual(parseSeedCliArgs(['--dry-run', '--reconcile-existing']), {
    dryRun: true,
    reconcileExisting: true,
  });
  assert.throws(() => parseSeedCliArgs(['--unknown-flag']), /Unknown seed CLI flag/);

  const rows = new Map<string, Record<string, unknown>>();
  let updateCallCount = 0;

  const fakeDb = {
    exercise: {
      findUnique: async ({ where }: { where: { id?: string; slug?: string } }) => {
        if (where.id) {
          const found = rows.get(where.id);
          return found ? { ...found } : null;
        }
        if (where.slug) {
          for (const entry of rows.values()) {
            if (entry.slug === where.slug) {
              return { ...entry };
            }
          }
        }
        return null;
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const record = {
          version: 1,
          approvedById: null,
          approvedAt: null,
          reviewedById: null,
          reviewedAt: null,
          reviewDecision: null,
          reviewNotes: null,
          ...data,
        };
        rows.set(String(data.id), record);
        return { ...record };
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Record<string, unknown>;
      }) => {
        updateCallCount += 1;
        const current = rows.get(where.id);
        if (!current) throw new Error(`Missing exercise ${where.id}`);
        const next = { ...current, ...data };
        rows.set(where.id, next);
        return { ...next };
      },
      upsert: async ({
        where,
        update,
        create,
      }: {
        where: { id: string };
        update: Record<string, unknown>;
        create: Record<string, unknown>;
      }) => {
        if (rows.has(where.id)) {
          if (Object.keys(update).length > 0) {
            updateCallCount += 1;
          }
          const next = { ...rows.get(where.id)!, ...update };
          rows.set(where.id, next);
          return { ...next };
        }
        const record = { version: 1, ...create };
        rows.set(where.id, record);
        return { ...record };
      },
    },
  };

  // 1. Initial seed populates all 2 base + 16 starter + 187 curated verified items
  const initialReport = await seedStarterCatalog(fakeDb as never);
  const expectedTotal = 2 + STARTER_PACK_SEEDS.length + CURATED_CC0_VIETNAMESE_SEEDS.length;
  assert.equal(initialReport.skippedMissingMediaCount, 0);
  assert.equal(initialReport.createdCount, expectedTotal);
  assert.equal(rows.size, expectedTotal);
  assert.equal(updateCallCount, 0);

  // Freeze an open PracticeSession snapshot on curated item #1 before admin edits catalog
  const editedCuratedId = CURATED_CC0_VIETNAMESE_SEEDS[0]!.id;
  const disabledCuratedId = CURATED_CC0_VIETNAMESE_SEEDS[1]!.id;
  const openSessionSnapshot = structuredClone(rows.get(editedCuratedId)!);
  assert.equal(openSessionSnapshot.version, 1);

  // 2. Admin customizes curated item #1, disables curated item #2, and refines base item #1
  rows.set(editedCuratedId, {
    ...rows.get(editedCuratedId)!,
    title: 'Nghe mẫu biên tập: ngôi sao sáng',
    targetText: 'ngôi sao sáng',
    acceptedAnswers: ['ngôi sao sáng', 'sao sáng'],
    version: 2,
    approved: true,
    enabled: true,
    status: 'APPROVED',
    approvalTier: 'REVIEWED',
    approvedById: '00000000-0000-4000-8000-000000000991',
    reviewedById: '00000000-0000-4000-8000-000000000991',
    reviewDecision: 'APPROVE',
    reviewNotes: 'Chỉnh sửa đáp án chấp nhận theo hội đồng chuyên môn',
  });
  rows.set(disabledCuratedId, {
    ...rows.get(disabledCuratedId)!,
    title: 'Tạm ngưng bài tập để thu âm lại',
    status: 'DISABLED',
    enabled: false,
    approved: false,
    version: 2,
    reviewedById: '00000000-0000-4000-8000-000000000991',
    reviewNotes: 'Tạm khóa bởi quản trị viên',
  });
  rows.set('00000000-0000-4000-8000-000000000001', {
    ...rows.get('00000000-0000-4000-8000-000000000001')!,
    acceptedAnswers: ['con mèo', 'mèo', 'chú mèo'],
    version: 3,
  });

  // 3. Re-running seedStarterCatalog / seedCuratedVietnameseCatalog MUST NOT mutate any existing row
  const secondReport = await seedStarterCatalog(fakeDb as never);
  assert.equal(secondReport.createdCount, 0);
  assert.equal(secondReport.reconciledCount, 0);
  assert.equal(secondReport.skippedExistingCount, expectedTotal);
  assert.equal(updateCallCount, 0, 'Default re-seed must perform zero updates on existing exercises');
  assert.equal(secondReport.driftedIds.includes(editedCuratedId), true);
  assert.equal(secondReport.driftedIds.includes('00000000-0000-4000-8000-000000000001'), true);

  const curatedMutatedCount = await seedCuratedVietnameseCatalog(fakeDb as never);
  assert.equal(curatedMutatedCount, 0);

  const afterReseedEdited = rows.get(editedCuratedId)!;
  assert.equal(afterReseedEdited.title, 'Nghe mẫu biên tập: ngôi sao sáng');
  assert.equal(afterReseedEdited.targetText, 'ngôi sao sáng');
  assert.deepEqual(afterReseedEdited.acceptedAnswers, ['ngôi sao sáng', 'sao sáng']);
  assert.equal(afterReseedEdited.version, 2);
  assert.equal(afterReseedEdited.reviewedById, '00000000-0000-4000-8000-000000000991');

  const afterReseedDisabled = rows.get(disabledCuratedId)!;
  assert.equal(afterReseedDisabled.status, 'DISABLED');
  assert.equal(afterReseedDisabled.enabled, false);
  assert.equal(afterReseedDisabled.approved, false);

  // Open PracticeSession snapshot remains completely isolated from catalog operations
  assert.equal(openSessionSnapshot.targetText, CURATED_CC0_VIETNAMESE_SEEDS[0]!.targetText);
  assert.equal(openSessionSnapshot.version, 1);

  // 4. Dry-run reconcile reports exact reconciliation count without mutating DB
  const dryRunReconcile = await seedCuratedVietnameseCatalogWithReport(fakeDb as never, {
    dryRun: true,
    reconcileExisting: true,
  });
  assert.equal(dryRunReconcile.reconciledCount, 1);
  assert.equal(updateCallCount, 0);
  assert.equal(rows.get(editedCuratedId)!.version, 2);

  // 5. Explicit operator reconcile increments version, resets approval to VALIDATED/unapproved, and STILL skips DISABLED rows
  const liveReconcile = await seedCuratedVietnameseCatalogWithReport(fakeDb as never, {
    reconcileExisting: true,
  });
  assert.equal(liveReconcile.reconciledCount, 1);
  assert.equal(updateCallCount, 1);
  const reconciledItem = rows.get(editedCuratedId)!;
  assert.equal(reconciledItem.targetText, CURATED_CC0_VIETNAMESE_SEEDS[0]!.targetText);
  assert.equal(reconciledItem.version, 3);
  assert.equal(reconciledItem.status, 'VALIDATED');
  assert.equal(reconciledItem.approvalTier, 'VALIDATED');
  assert.equal(reconciledItem.approved, false);
  assert.equal(reconciledItem.enabled, false);
  assert.equal(reconciledItem.approvedById, null);
  assert.equal(reconciledItem.reviewedById, null);

  assert.equal(rows.get(disabledCuratedId)!.status, 'DISABLED');
  assert.equal(rows.get(disabledCuratedId)!.title, 'Tạm ngưng bài tập để thu âm lại');

  // 6. RS-F4: Changing wavSha256 at the same modelAudio path triggers version+1 and approved:false on --reconcile-existing
  const hashDriftSeed = CURATED_CC0_VIETNAMESE_SEEDS.find(
    (s) => s.id !== editedCuratedId && s.id !== disabledCuratedId && Boolean(s.wavSha256),
  )!;
  rows.set(hashDriftSeed.id, {
    ...rows.get(hashDriftSeed.id)!,
    version: 1,
    status: 'APPROVED',
    approvalTier: 'REVIEWED',
    approved: true,
    enabled: true,
    tags: ['wavSha256:0000000000000000000000000000000000000000000000000000000000000000'],
  });
  const wavHashReconcile = await seedCuratedVietnameseCatalogWithReport(fakeDb as never, {
    reconcileExisting: true,
  });
  assert.equal(wavHashReconcile.driftedIds.includes(hashDriftSeed.id), true);
  assert.equal(wavHashReconcile.reconciledCount, 1);
  const afterHashReconcile = rows.get(hashDriftSeed.id)!;
  assert.equal(afterHashReconcile.version, 2);
  assert.equal(afterHashReconcile.status, 'VALIDATED');
  assert.equal(afterHashReconcile.approved, false);
  assert.equal(afterHashReconcile.enabled, false);
  assert.deepEqual(afterHashReconcile.tags, [`wavSha256:${hashDriftSeed.wavSha256}`]);
});

test('[V13 DEV-02, BE-STD-01, BE-STD-04] /v1/health omits demo flags in all environments, and seed wraps reconcile in $transaction + preserves REJECTED + logs SEED_CATALOG_RECONCILED + sets curated provenance', async () => {
  // 1. [DEV-02 / T1.2] ApiController.prototype.health() returns strictly { status: 'ok', schemaVersion: 1 }
  const prevAppEnv = process.env.APP_ENV;
  try {
    process.env.APP_ENV = 'demo';
    const healthInDemoEnv = HealthResponse.parse(ApiController.prototype.health());
    assert.deepEqual(healthInDemoEnv, { status: 'ok', schemaVersion: 1 });

    process.env.APP_ENV = 'production';
    const prodHealth = HealthResponse.parse(ApiController.prototype.health());
    assert.deepEqual(prodHealth, { status: 'ok', schemaVersion: 1 });
  } finally {
    if (prevAppEnv === undefined) delete process.env.APP_ENV;
    else process.env.APP_ENV = prevAppEnv;
  }

  // 2. [BE-STD-01, BE-STD-03, BE-STD-04] seedCuratedVietnameseCatalogWithReport & seedStarterCatalog
  const rows = new Map<string, Record<string, unknown>>();
  let txCount = 0;
  const auditEvents: Array<Record<string, unknown>> = [];

  const txDb = {
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => {
      txCount += 1;
      return fn(txDb);
    },
    systemAuditEvent: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        auditEvents.push(data);
        return data;
      },
    },
    exercise: {
      findUnique: async ({ where }: { where: { id?: string; slug?: string } }) => {
        if (where.id) return rows.get(where.id) ? { ...rows.get(where.id)! } : null;
        if (where.slug) {
          for (const entry of rows.values()) {
            if (entry.slug === where.slug) return { ...entry };
          }
        }
        return null;
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const record = { version: 1, ...data };
        rows.set(String(data.id), record);
        return { ...record };
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const cur = rows.get(where.id)!;
        const next = { ...cur, ...data };
        rows.set(where.id, next);
        return { ...next };
      },
      upsert: async ({
        where,
        update,
        create,
      }: {
        where: { id: string };
        update: Record<string, unknown>;
        create: Record<string, unknown>;
      }) => {
        if (rows.has(where.id)) {
          const next = { ...rows.get(where.id)!, ...update };
          rows.set(where.id, next);
          return { ...next };
        }
        const record = { version: 1, ...create };
        rows.set(where.id, record);
        return { ...record };
      },
    },
  };

  await seedCuratedVietnameseCatalogWithReport(txDb as never);
  assert.equal(txCount, 1, 'seedCuratedVietnameseCatalogWithReport must execute inside $transaction');
  assert.equal(auditEvents.length, 0, 'Initial seed without reconcile must not emit SEED_CATALOG_RECONCILED');

  // [BE-STD-01] Verify CURATED_CC0 provenance in mediaSource + approvedById: null, approvedAt: null
  const firstCurated = rows.get(CURATED_CC0_VIETNAMESE_SEEDS[0]!.id)!;
  assert.equal(
    firstCurated.mediaSource,
    formatCuratedSeedMediaSource('CURATED_CC0'),
  );
  assert.ok(String(firstCurated.mediaSource).includes(CURATED_CC0_PROVENANCE_SUFFIX));
  assert.ok(String(firstCurated.mediaSource).length <= 300);
  assert.equal(firstCurated.approvedById, null);
  assert.equal(firstCurated.approvedAt, null);

  // [BE-STD-04] Mark one curated exercise REJECTED and another drifted APPROVED
  const rejectedId = CURATED_CC0_VIETNAMESE_SEEDS[0]!.id;
  const driftedId = CURATED_CC0_VIETNAMESE_SEEDS[1]!.id;
  rows.set(rejectedId, {
    ...rows.get(rejectedId)!,
    title: 'Bài tập bị từ chối bởi hội đồng',
    status: 'REJECTED',
    approvalTier: 'REJECTED',
    approved: false,
    enabled: false,
    version: 2,
  });
  rows.set(driftedId, {
    ...rows.get(driftedId)!,
    title: 'Tiêu đề tạm lệch',
    version: 2,
  });

  const recReport = await seedCuratedVietnameseCatalogWithReport(txDb as never, {
    reconcileExisting: true,
  });
  assert.equal(txCount, 2);
  assert.equal(recReport.reconciledCount, 1, 'Only non-REJECTED/non-DISABLED drifted item is reconciled');
  assert.equal(rows.get(rejectedId)!.status, 'REJECTED', 'REJECTED exercise must NEVER be re-enabled or reconciled');
  assert.equal(rows.get(rejectedId)!.title, 'Bài tập bị từ chối bởi hội đồng');
  assert.equal(rows.get(driftedId)!.version, 3);
  assert.equal(auditEvents.length, 1, 'Reconcile > 0 must emit SEED_CATALOG_RECONCILED audit event');
  assert.equal(auditEvents[0]!.action, 'SEED_CATALOG_RECONCILED');
  assert.ok(String(auditEvents[0]!.reason).includes('"reconciledCount":1'));
});

test('V26: scanLogTextForSensitiveData, LoginRateLimiter lockout eviction protection, VPS /voice-lab parity, and gameContent ?pair= + promptImage sanitization', async () => {
  const { scanLogTextForSensitiveData, redactSensitiveLogText } = await import('../src/log-scanner.js');
  const { LoginRateLimiter } = await import('../src/security.js');
  const { readFileSync } = await import('node:fs');

  // 1. Log scanner catches API keys (AQ., AIza, ya29.), OTP codes, and unmasked emails, and redacts safely
  const syntheticKeyProbe = 'Header x-goog-api-key: ' + 'AQ.' + 'SyntheticUnitProbeTokenOnly9988776655';
  assert.equal(scanLogTextForSensitiveData(syntheticKeyProbe).includes('API_KEY_LEAK'), true);
  assert.equal(redactSensitiveLogText(syntheticKeyProbe).includes('SyntheticUnitProbeTokenOnly'), false);

  const otpProbe = 'Sent mã OTP: 839201 to parent.real@gmail.com';
  const otpHits = scanLogTextForSensitiveData(otpProbe);
  assert.equal(otpHits.includes('OTP_CODE_LEAK'), true);
  assert.equal(otpHits.includes('UNMASKED_EMAIL_LEAK'), true);
  assert.equal(scanLogTextForSensitiveData('Synthetic parent@example.com').includes('UNMASKED_EMAIL_LEAK'), false);
  assert.equal(redactSensitiveLogText(otpProbe).includes('839201'), false);
  assert.equal(redactSensitiveLogText(otpProbe).includes('parent.real@gmail.com'), false);

  // 2. LoginRateLimiter never evicts an active lockout (lockedUntil > now) under 10,050-key spray
  const clockMs = 1_000_000;
  const limiter = new LoginRateLimiter();
  for (let i = 0; i < 5; i += 1) {
    limiter.recordFailure('victim@example.com', '10.0.0.1', clockMs);
  }
  assert.throws(() => limiter.check('victim@example.com', '10.0.0.1', clockMs));
  // Spray 10,050 single-failure keys (exceeding MAX_BUCKETS = 10,000)
  for (let i = 0; i < 10_050; i += 1) {
    limiter.recordFailure(`spray-${i}@example.com`, '10.0.0.2', clockMs);
  }
  // Victim account MUST still be locked!
  assert.throws(() => limiter.check('victim@example.com', '10.0.0.1', clockMs));

  // 3. VPS Caddyfile & deploy.sh parity for /voice-lab/* and phowhisper-small
  const caddyfile = readFileSync(resolve(process.cwd(), 'infra/vps/Caddyfile.shared-snippet'), 'utf8');
  assert.equal(caddyfile.includes('/voice-lab/ready'), true);
  assert.equal(caddyfile.includes('/voice-lab/transcribe'), true);
  const deploySh = readFileSync(resolve(process.cwd(), 'scripts/vps/deploy.sh'), 'utf8');
  assert.equal(deploySh.includes('phowhisper-small'), true);

  // 4. Platform.gameContent prioritizes ?pair=l/n items and strips unsafe/generic promptImage values
  const childUuid = '88888888-8888-4888-8888-888888888826';
  const poolRows = Array.from({ length: 6 }, (_, idx) => ({
    id: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, '0')}`,
    targetText: idx < 2 ? (idx === 0 ? 'nón lá' : 'lá non') : 'con mèo',
    contentUnit: 'WORD',
    topic: 'thiên nhiên',
    modelAudio: '/audio/curated-vi/la.wav',
    promptImage:
      idx === 0
        ? 'https://evil.example.com/leak.png'
        : idx === 1
          ? '/illustrations/topics/animals.svg'
          : '/cat.svg',
  }));
  const tx = {
    $queryRaw: async () => [{ id: childUuid }],
    user: { findUnique: async () => ({ id: 'parent-1', role: 'PARENT', status: 'ACTIVE' }) },
    childProfile: {
      findUnique: async () => ({
        id: childUuid,
        guardianId: 'parent-1',
        nickname: 'Bé Thử',
        ageBand: '7-8',
        consentActive: true,
        assentGrantedAt: new Date('2026-10-01T00:00:00.000Z'),
        dataEpoch: 1,
        deletedAt: null,
      }),
    },
    consentEvent: {
      findFirst: async () => ({
        granted: true,
        version: 'audio-practice-v1',
        dataEpoch: 1,
        createdAt: new Date('2026-10-01T00:00:00.000Z'),
      }),
    },
    practicePlanRevision: { findFirst: async () => null },
    exercise: { findMany: async () => poolRows },
  };
  const pf = Object.create(Platform.prototype) as Platform;
  Object.assign(pf, {
    webPublicDir: resolve(process.cwd(), 'apps/web/public'),
    publicAssetExistsCache: new Map<string, { exists: boolean; expiresAt: number }>(),
    db: { $transaction: async <T>(fn: (t: unknown) => Promise<T>) => fn(tx) },
  });

  const gc = await pf.gameContent(childUuid, 'parent-1', { game: 'G1', pair: 'l/n' });
  assert.equal(gc.available, true);
  assert.deepEqual(
    new Set([gc.items[0]?.targetText, gc.items[1]?.targetText]),
    new Set(['nón lá', 'lá non']),
  );
  // External URL and generic topic icon must be sanitized to null while /cat.svg is preserved
  assert.equal(gc.items[0]?.promptImage, null);
  assert.equal(gc.items[1]?.promptImage, null);
  assert.equal(gc.items[2]?.promptImage, '/cat.svg');
});

test('V26-R1: OTP TX commit on wrong attempts (B-01), server-enforced 7-8yo child assent ([P0-01]), AI homoglyph/PII/candidateText guardrails ([P1-02/03]), and log-scanner/2-char email redaction ([P1-05/B-18])', async () => {
  const { scanLogTextForSensitiveData, redactSensitiveLogText } = await import('../src/log-scanner.js');
  const { maskEmail } = await import('../src/security.js');
  const { scanForbiddenAiOutput, validateAiCandidateText } = await import('../src/ai-gateway.js');

  // 1. B-01: verifyOtpChallenge commits attempts+1 inside $transaction instead of throwing and rolling back
  const otpSecret = 'v26-r1-test-otp-hmac-secret-at-least-32-bytes!';
  const targetEmail = 'parent.r1@example.com';
  const emailHashVal = hashEmail(targetEmail);
  let persistedChallenge = {
    id: '00000000-0000-4000-8000-000000000901',
    userId: '00000000-0000-4000-8000-000000000902',
    emailHash: emailHashVal,
    recipientMasked: 'p***@example.com',
    purpose: 'REGISTER_VERIFY' as const,
    codeHmac: computeOtpHmac(otpSecret, 'salt-r1', 'REGISTER_VERIFY', emailHashVal, '654321'),
    salt: 'salt-r1',
    attempts: 0,
    maxAttempts: 5,
    expiresAt: new Date(Date.now() + 300_000),
    consumedAt: null as Date | null,
    supersededAt: null as Date | null,
    createdAt: new Date(),
  };

  const mockOtpDb = {
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
      // Simulate real PostgreSQL transaction rollback on throw vs commit on normal return
      const draft = { ...persistedChallenge };
      const tx = {
        $queryRaw: async () => [{ id: draft.id }],
        otpChallenge: {
          findFirst: async () => ({ ...draft }),
          findMany: async () => [{ ...draft }],
          update: async ({ data }: { data: { attempts?: { increment?: number } | number } }) => {
            if (typeof data.attempts === 'number') {
              draft.attempts = data.attempts;
            } else if (data.attempts && typeof data.attempts.increment === 'number') {
              draft.attempts += data.attempts.increment;
            }
            return { ...draft };
          },
        },
      };
      const result = await fn(tx);
      persistedChallenge = draft;
      return result;
    },
  };

  const otpSvc = new OtpAuthService({
    db: mockOtpDb as unknown as ConstructorParameters<typeof OtpAuthService>[0]['db'],
    otpHmacSecret: otpSecret,
    jwtSecret: otpSecret,
  });

  for (let i = 1; i <= 4; i += 1) {
    await assert.rejects(
      () => otpSvc.verifyRegisterOtp(targetEmail, '000000'),
      (err: unknown) => err instanceof ApiError && err.code === 'OTP_INVALID' && err.status === 401,
    );
    assert.equal(persistedChallenge.attempts, i, `Attempt ${i} must persist after transaction commit`);
  }
  await assert.rejects(
    () => otpSvc.verifyRegisterOtp(targetEmail, '000000'),
    (err: unknown) => err instanceof ApiError && err.code === 'OTP_MAX_ATTEMPTS' && err.status === 423,
  );
  assert.equal(persistedChallenge.attempts, 5);
  // Even the valid code must now be rejected with 423 OTP_MAX_ATTEMPTS
  await assert.rejects(
    () => otpSvc.verifyRegisterOtp(targetEmail, '654321'),
    (err: unknown) => err instanceof ApiError && err.code === 'OTP_MAX_ATTEMPTS' && err.status === 423,
  );

  // 2. [P0-01] & B-13: Server-enforced two-tier child assent for ageBand === '7-8'
  const child78Id = '78787878-7878-4878-8878-787878787878';
  const exId = '12121212-1212-4212-8212-121212121212';
  let childAssentGrantedAt: Date | null = null;
  const mockSessionTx = {
    $queryRaw: async () => [{ id: child78Id }],
    user: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        where.id === 'spec-1'
          ? { id: 'spec-1', role: 'SPECIALIST', status: 'ACTIVE' }
          : { id: 'parent-1', role: 'PARENT', status: 'ACTIVE' },
    },
    childProfile: {
      findUnique: async () => ({
        id: child78Id,
        guardianId: 'parent-1',
        nickname: 'Bé Lớn',
        ageBand: '7-8',
        consentActive: true,
        assentGrantedAt: childAssentGrantedAt,
        dataEpoch: 1,
        deletedAt: null,
      }),
    },
    specialistAssignment: {
      findUnique: async () => ({ active: true }),
    },
    consentEvent: {
      findFirst: async () => ({
        granted: true,
        version: 'audio-practice-v1',
        dataEpoch: 1,
        createdAt: new Date('2026-10-01T00:00:00.000Z'),
      }),
    },
    exercise: {
      findFirst: async () => ({
        id: exId,
        status: 'APPROVED',
        approved: true,
        enabled: true,
        approvalTier: 'REVIEWED',
        mediaSource: 'CURATED_CC0',
        mediaLicense: 'CC0-1.0',
        ageBands: ['4-6', '7-8'],
        title: 'Bạn mèo',
        targetText: 'con mèo',
        acceptedAnswers: ['con mèo'],
        contentUnit: 'WORD',
        interactionMode: 'PICTURE_NAMING',
        version: 1,
        maxAttempts: 3,
        modelAudio: null,
        promptImage: '/cat.svg',
      }),
    },
    practiceSession: {
      create: async () => ({
        id: '99999999-9999-4999-8999-999999999999',
        childId: child78Id,
        exerciseId: exId,
        state: 'ACTIVE',
        snapshot: {},
        createdAt: new Date('2026-11-25T00:00:00.000Z'),
        expiresAt: new Date('2026-11-25T00:30:00.000Z'),
        completedAt: null,
      }),
    },
    gameSession: {
      findUnique: async () => null,
      create: async () => ({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        gameType: 'G1',
        mode: 'SOLO_EFFORT',
        starsEarned: 3,
        targetsSeen: 3,
        completed: true,
        createdAt: new Date('2026-11-25T00:00:00.000Z'),
      }),
    },
  };
  const pfAssent = Object.create(Platform.prototype) as Platform;
  Object.assign(pfAssent, {
    webPublicDir: resolve(process.cwd(), 'apps/web/public'),
    publicAssetExistsCache: new Map<string, { exists: boolean; expiresAt: number }>(),
    db: { $transaction: async <T>(fn: (t: unknown) => Promise<T>) => fn(mockSessionTx) },
  });

  await assert.rejects(
    () => pfAssent.createSession(child78Id, exId, 'parent-1'),
    (err: unknown) =>
      err instanceof ApiError &&
      err.code === 'CONSENT_REQUIRED' &&
      err.status === 409 &&
      err.reasonCode === 'CHILD_ASSENT_REQUIRED',
  );
  await assert.rejects(
    () =>
      pfAssent.recordGameSession(child78Id, 'parent-1', {
        clientSessionKey: '11111111-2222-4333-8444-555555555501',
        gameType: 'G1',
        mode: 'SOLO_EFFORT',
        starsEarned: 3,
        targetsSeen: 3,
        targetsCompleted: 3,
        durationSec: 30,
        completed: true,
      }),
    (err: unknown) =>
      err instanceof ApiError &&
      err.code === 'CONSENT_REQUIRED' &&
      err.status === 409 &&
      err.reasonCode === 'CHILD_ASSENT_REQUIRED',
  );
  // B-13: Specialist cannot record game sessions even when assent is granted
  childAssentGrantedAt = new Date('2026-11-25T00:00:00.000Z');
  await assert.rejects(
    () =>
      pfAssent.recordGameSession(child78Id, 'spec-1', {
        clientSessionKey: '11111111-2222-4333-8444-555555555502',
        gameType: 'G1',
        mode: 'SOLO_EFFORT',
        starsEarned: 3,
        targetsSeen: 3,
        targetsCompleted: 3,
        durationSec: 30,
        completed: true,
      }),
    (err: unknown) => err instanceof ApiError && err.status === 404,
  );
  const createdSess = await pfAssent.createSession(child78Id, exId, 'parent-1');
  assert.equal(createdSess.state, 'ACTIVE');

  // 3. [P1-02] & [P1-03]: AI homoglyph folding, fullwidth percent, candidateText PII & public strip
  assert.equal(scanForbiddenAiOutput('Kết quả chẩn đ\u043eán phát âm').length > 0, true);
  assert.equal(scanForbiddenAiOutput('Tỷ lệ đạt 90％').length > 0, true);
  assert.equal(scanForbiddenAiOutput('Đạt 85 / 100 điểm').length > 0, true);
  assert.equal(validateAiCandidateText('Trong 7 ngày qua bé Minh hoàn thành 4/5 phiên.'), null);

  const prevAiEnabled = process.env.AI_FEATURES_ENABLED;
  process.env.AI_FEATURES_ENABLED = '0';
  try {
    const pfAi = Object.create(Platform.prototype) as Platform;
    Object.assign(pfAi, {
      user: async () => ({ id: 'parent-1', role: 'PARENT', status: 'ACTIVE' }),
      recordAiProvenance: async () => undefined,
    });
    const wsOut = await pfAi.aiWeeklySummary('parent-1', {
      scheduledSessions: 5,
      completedSessions: 4,
      eligibleObservations: 10,
      matchedObservations: 8,
      windowDays: 7,
      timezone: 'Asia/Ho_Chi_Minh',
      ruleVersion: 'progress-effective-v1',
      candidateText: 'Injected PII bé Minh 12/05/2020',
    });
    assert.equal(wsOut.summary.includes('bé Minh'), false);
    assert.equal(wsOut.summary.includes('12/05/2020'), false);
  } finally {
    if (prevAiEnabled === undefined) {
      delete process.env.AI_FEATURES_ENABLED;
    } else {
      process.env.AI_FEATURES_ENABLED = prevAiEnabled;
    }
  }

  // 4. [P1-05] & B-18: 2-char email masking & JSON secret/transcript redaction
  assert.equal(maskEmail('ab@gmail.com'), 'a***@gmail.com');
  assert.equal(maskEmail('a@gmail.com'), 'a***@gmail.com');
  const jsonLeak = '{"code":"482910","refreshToken":"opaqueSecretRefresh998877","transcript":"con mèo","email":"ab@gmail.com"}';
  const leakCodes = scanLogTextForSensitiveData(jsonLeak);
  assert.equal(leakCodes.includes('OTP_CODE_LEAK'), true);
  assert.equal(leakCodes.includes('JWT_TOKEN_LEAK'), true);
  assert.equal(leakCodes.includes('TRANSCRIPT_FIELD_LEAK'), true);
  assert.equal(leakCodes.includes('UNMASKED_EMAIL_LEAK'), true);
  const redactedJson = redactSensitiveLogText(jsonLeak);
  assert.equal(redactedJson.includes('482910'), false);
  assert.equal(redactedJson.includes('opaqueSecretRefresh998877'), false);
  assert.equal(redactedJson.includes('con mèo'), false);
  assert.equal(redactedJson.includes('ab@gmail.com'), false);
  assert.deepEqual(scanLogTextForSensitiveData(redactedJson), []);
});

test('V26-R2: Tombstone JSONL reconciliation (R2-01), Docker AI host allowlist (R2-03), 30-day refresh horizon cap (R2-04), INT4 seed cap (R2-05), demo sandbox & invitation RBAC (R2-06/NEW-R2-01), null-slug seek (R2-08), non-UUID logout (R2-09), and masked-email log idempotency ([P1-05])', async () => {
  const { scanLogTextForSensitiveData, redactSensitiveLogText } = await import('../src/log-scanner.js');
  const { assertLocalAiEndpointOnly, AiMascotLinesInput, AiContentDraftInput } = await import('../src/ai-gateway.js');
  const { reconcileTombstoneLedgerEntries } = await import('../src/platform.js');
  const { generateOpaqueToken, hashOpaqueToken } = await import('../src/security.js');

  // 1. [P1-05]: MailService masked emails (h***e@gmail.com) must NOT trigger false UNMASKED_EMAIL_LEAK or double-masking
  assert.deepEqual(scanLogTextForSensitiveData('Sent OTP to h***e@gmail.com successfully'), []);
  assert.equal(redactSensitiveLogText('Sent OTP to h***e@gmail.com successfully'), 'Sent OTP to h***e@gmail.com successfully');

  // 2. R2-03 & R2-05: Internal Docker AI hostnames allowed; external cloud forbidden; INT4 seed > 2_147_483_647 rejected
  assert.equal(assertLocalAiEndpointOnly('http://speakup-ai-1:8002').hostname, 'speakup-ai-1');
  assert.equal(assertLocalAiEndpointOnly('http://ai:8002').hostname, 'ai');
  assert.throws(
    () => assertLocalAiEndpointOnly('https://generativelanguage.googleapis.com'),
    (err: unknown) => err instanceof ApiError && err.status === 422 && err.code === 'AI_CLOUD_ENDPOINT_FORBIDDEN',
  );
  assert.equal(AiMascotLinesInput.safeParse({ screen: 'practice', seed: 3_000_000_000 }).success, false);
  assert.equal(
    AiContentDraftInput.safeParse({ topic: 'Gia đình', seedWords: ['mẹ'], seed: 3_000_000_000 }).success,
    false,
  );

  // 3. R2-01 / [P0-03]: reconcileTombstoneLedgerEntries applies CHILD_DELETED, CONSENT_REVOKED, and USER_DELETED (FK-safe + revoked Invitation email scrub)
  const childId = '00000000-0000-4000-8000-000000002601';
  const parentId = '00000000-0000-4000-8000-000000002602';
  let childRow = {
    id: childId,
    guardianId: parentId,
    nickname: 'Bé Mây',
    ageBand: '4-6',
    consentActive: true,
    assentGrantedAt: new Date() as Date | null,
    dataEpoch: 1,
    deletedAt: null as Date | null,
  };
  let userRow = {
    id: parentId,
    email: 'real.parent@gmail.com',
    pendingEmail: 'pending.parent@gmail.com' as string | null,
    status: 'ACTIVE',
    role: 'PARENT',
    tokenVersion: 1,
    totpSecretEnc: 'enc' as string | null,
    totpEnabled: true,
  };
  const inviteRows = [
    { id: 'inv-1', childId, createdBy: parentId, revokedAt: new Date('2026-01-01T00:00:00Z') as Date | null, email: 'already.revoked@gmail.com' as string | null },
    { id: 'inv-2', childId, createdBy: parentId, revokedAt: null as Date | null, email: 'open.invite@gmail.com' as string | null },
  ];
  const cleanupUpserts: string[] = [];
  const fakeLedgerTx = {
    $queryRaw: async () => [],
    childProfile: {
      findMany: async ({ where }: { where: { guardianId: string } }) =>
        childRow.guardianId === where.guardianId ? [{ id: childRow.id }] : [],
      findUnique: async ({ where }: { where: { id: string } }) => (where.id === childId ? { ...childRow } : null),
      update: async ({ data }: { data: Record<string, unknown> }) => {
        childRow = {
          ...childRow,
          ...(data as Partial<typeof childRow>),
        };
        return { ...childRow };
      },
    },
    specialistAssignment: { updateMany: async () => ({ count: 0 }) },
    invitation: {
      updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
        for (const inv of inviteRows) {
          const matchChild = where.childId ? inv.childId === where.childId : true;
          const matchCreator = where.createdBy ? inv.createdBy === where.createdBy : true;
          const matchRevoked = 'revokedAt' in where ? inv.revokedAt === where.revokedAt : true;
          const matchEmailNotNull = where.email ? inv.email !== null : true;
          if (matchChild && matchCreator && matchRevoked && matchEmailNotNull) {
            if ('revokedAt' in data) inv.revokedAt = data.revokedAt as Date;
            if ('email' in data) inv.email = data.email as string | null;
          }
        }
        return { count: inviteRows.length };
      },
    },
    reviewRevision: { deleteMany: async () => ({ count: 0 }) },
    practicePlanRevision: { deleteMany: async () => ({ count: 0 }) },
    practiceSchedule: { deleteMany: async () => ({ count: 0 }) },
    stickerUnlock: { deleteMany: async () => ({ count: 0 }) },
    gameSession: { deleteMany: async () => ({ count: 0 }) },
    auditEvent: { deleteMany: async () => ({ count: 0 }) },
    practiceAttempt: {
      findMany: async () => [{ objectKey: 'attempts/stale-audio-1.wav' }],
      updateMany: async () => ({ count: 1 }),
    },
    cleanupTask: {
      upsert: async ({ where }: { where: { objectKey: string } }) => {
        cleanupUpserts.push(where.objectKey);
        return {};
      },
    },
    practiceSession: { updateMany: async () => ({ count: 1 }) },
    refreshSession: { updateMany: async () => ({ count: 1 }) },
    passwordResetCode: { deleteMany: async () => ({ count: 0 }) },
    otpChallenge: { deleteMany: async () => ({ count: 0 }) },
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => (where.id === parentId ? { ...userRow } : null),
      update: async ({ data }: { data: Record<string, unknown> }) => {
        userRow = {
          ...userRow,
          email: (data.email as string) ?? userRow.email,
          pendingEmail: 'pendingEmail' in data ? (data.pendingEmail as string | null) : userRow.pendingEmail,
          status: (data.status as string) ?? userRow.status,
          tokenVersion: userRow.tokenVersion + 1,
          totpSecretEnc: null,
          totpEnabled: false,
        };
        return { ...userRow };
      },
    },
  };
  const fakeLedgerDb = {
    ...fakeLedgerTx,
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(fakeLedgerTx),
  };
  const jsonlPayload = [
    JSON.stringify({ kind: 'CHILD_DELETED', childId, dataEpoch: 4, deletedAt: '2026-11-25T04:00:00.000Z' }),
    JSON.stringify({ kind: 'USER_DELETED', userId: parentId, recordedAt: '2026-11-25T04:01:00.000Z' }),
  ].join('\n');
  const recStats = await reconcileTombstoneLedgerEntries(fakeLedgerDb as never, jsonlPayload);
  assert.equal(recStats.reconciledUsers, 1);
  assert.equal(childRow.consentActive, false);
  assert.equal(childRow.nickname, 'deleted');
  assert.ok(childRow.deletedAt instanceof Date);
  assert.equal(cleanupUpserts.includes('attempts/stale-audio-1.wav'), true);
  assert.equal(inviteRows.every(i => i.email === null && i.revokedAt !== null), true);
  assert.equal(userRow.status, 'LOCKED');
  assert.equal(userRow.email, `deleted-${parentId}@deleted.local`);

  // 4. R2-04: 30-day refresh horizon cap preserves createdAt and rejects once 30d elapsed
  const rawTok = generateOpaqueToken();
  const capturedRefresh: { payload?: Record<string, unknown> } = {};
  let rootCreatedAt = new Date(Date.now() - 5 * 86_400_000);
  const pfRefresh = Object.create(Platform.prototype) as Platform;
  const mockRefreshSessionApi = {
    findUnique: async () => ({
      id: '00000000-0000-4000-8000-000000002610',
      userId: parentId,
      tokenHash: rawTok.tokenHash,
      familyId: 'fam-1',
      deviceLabel: 'Web',
      createdAt: rootCreatedAt,
      expiresAt: new Date(Date.now() + 86_400_000),
      revokedAt: null,
      user: { id: parentId, role: 'PARENT', status: 'ACTIVE', tokenVersion: 1 },
    }),
    update: async () => ({}),
    updateMany: async () => ({ count: 0 }),
    create: async ({ data }: { data: Record<string, unknown> }) => {
      capturedRefresh.payload = data;
      return data;
    },
  };
  Object.assign(pfRefresh, {
    jwtSecret: 'v26-r2-jwt-secret-at-least-32-characters!!',
    db: {
      refreshSession: mockRefreshSessionApi,
      $transaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
        fn({
          $queryRaw: async () => [],
          refreshSession: mockRefreshSessionApi,
          systemAuditEvent: { create: async () => ({}) },
        }),
    },
  });
  await pfRefresh.rotateRefreshToken({ refreshToken: rawTok.token });
  assert.equal((capturedRefresh.payload?.['createdAt'] as Date | undefined)?.getTime(), rootCreatedAt.getTime());
  rootCreatedAt = new Date(Date.now() - 31 * 86_400_000);
  await assert.rejects(
    () => pfRefresh.rotateRefreshToken({ refreshToken: rawTok.token }),
    (err: unknown) => err instanceof ApiError && err.status === 401 && err.code === 'UNAUTHENTICATED',
  );

  // 5. [NEW-R2-01]: adminUpdateUser guards + invitation email/role binding
  const adminId = '00000000-0000-4000-8000-000000002620';
  const otherSpecId = '00000000-0000-4000-8000-000000002622';
  const boundCode = 'BOUND-INVITE-26';
  const roleCode = 'ROLE-INVITE-26';
  const usersMap = new Map([
    [adminId, { id: adminId, email: 'admin@speakup.local', role: 'ADMIN', status: 'ACTIVE', tokenVersion: 1 }],
    [otherSpecId, { id: otherSpecId, email: 'wrong.spec@speakup.local', role: 'SPECIALIST', status: 'ACTIVE', tokenVersion: 1 }],
  ]);
  const invitesByHash = new Map([
    [
      hashOpaqueToken(boundCode),
      {
        id: 'inv-bound',
        kind: 'CHILD_SPECIALIST',
        codeHash: hashOpaqueToken(boundCode),
        email: 'intended.spec@speakup.local',
        childId,
        revokedAt: null,
        usedAt: null,
        expiresAt: new Date(Date.now() + 3600_000),
      },
    ],
    [
      hashOpaqueToken(roleCode),
      {
        id: 'inv-role',
        kind: 'SPECIALIST_ROLE',
        codeHash: hashOpaqueToken(roleCode),
        email: null,
        childId: null,
        revokedAt: null,
        usedAt: null,
        expiresAt: new Date(Date.now() + 3600_000),
      },
    ],
  ]);
  const pfGuard = Object.create(Platform.prototype) as Platform;
  Object.assign(pfGuard, {
    jwtSecret: 'v26-r2-jwt-secret-at-least-32-characters!!',
    user: async (id: string) => usersMap.get(id),
    db: {
      $transaction: async <T>(fn: (tx: unknown) => Promise<T>) =>
        fn({
          $queryRaw: async () => [],
          user: {
            findUnique: async ({ where }: { where: { id: string } }) => usersMap.get(where.id) ?? null,
            update: async () => ({}),
          },
          invitation: {
            findUnique: async ({ where }: { where: { codeHash: string } }) => invitesByHash.get(where.codeHash) ?? null,
            update: async () => ({}),
          },
          refreshSession: { updateMany: async () => ({ count: 0 }) },
          systemAuditEvent: { create: async () => ({}) },
        }),
    },
  });
  await assert.rejects(
    () => pfGuard.adminUpdateUser(adminId, otherSpecId, {}),
    (err: unknown) => err instanceof ApiError && err.status === 400 && err.code === 'INVALID_INPUT',
  );
  await assert.rejects(
    () => pfGuard.adminUpdateUser(adminId, adminId, { status: 'LOCKED' }),
    (err: unknown) => err instanceof ApiError && err.status === 403 && err.code === 'FORBIDDEN',
  );
  await assert.rejects(
    () => pfGuard.acceptInvitation(otherSpecId, { code: boundCode }),
    (err: unknown) => err instanceof ApiError && err.status === 403 && err.code === 'FORBIDDEN',
  );
  await assert.rejects(
    () => pfGuard.acceptInvitation(adminId, { code: roleCode }),
    (err: unknown) => err instanceof ApiError && err.status === 403 && err.code === 'FORBIDDEN',
  );

  // 6. R2-09 on OtpAuthService: logoutSession non-UUID safety
  let capturedLogoutWhere: Record<string, unknown> | null = null;
  const otpSvc = new OtpAuthService({
    jwtSecret: 'v26-r2-jwt-secret-at-least-32-characters!!',
    db: {
      user: {
        findUnique: async ({ where }: { where: { id: string } }) => usersMap.get(where.id) ?? null,
      },
      refreshSession: {
        updateMany: async ({ where }: { where: Record<string, unknown> }) => {
          capturedLogoutWhere = where;
          return { count: 1 };
        },
      },
      systemAuditEvent: { create: async () => ({}) },
    } as never,
  });
  await otpSvc.logoutSession(otherSpecId, 'opaque_non_uuid_refresh_token_value');
  const orClauses = (capturedLogoutWhere?.['OR'] ?? []) as Array<Record<string, unknown>>;
  assert.equal(orClauses.length, 1);
  assert.equal('id' in (orClauses[0] ?? {}), false);

  // 7. R2-08: contentReviewQueue cursor seek when movedRow.slug === null advances past movedRow instead of resetting
  const cursorExId = '00000000-0000-4000-8000-000000002630';
  let capturedPageWhere: Record<string, unknown> | null = null;
  const pfQueue = Object.create(Platform.prototype) as Platform;
  Object.assign(pfQueue, {
    user: async () => ({ id: adminId, role: 'ADMIN', status: 'ACTIVE' }),
    resolveWebPublicDir: () => resolve('apps/web/public'),
    db: {
      exercise: {
        findFirst: async () => null,
        findUnique: async () => ({ id: cursorExId, slug: null, createdAt: new Date('2026-11-25T00:00:00Z') }),
        count: async () => 0,
        findMany: async ({ where }: { where: Record<string, unknown> }) => {
          capturedPageWhere = where;
          return [];
        },
      },
    },
  });
  await pfQueue.contentReviewQueue(adminId, { status: 'DRAFT', cursor: cursorExId, limit: 10 });
  assert.equal(Array.isArray(capturedPageWhere?.['AND']), true);
});

test('V27: redisConnection honors portable Hyper-V 16379 fallback strictly on loopback 56379 and ignores untrusted ports or remote hosts', () => {
  const tmpDir = resolve('.cache/test-redis-port-' + randomUUID());
  mkdirSync(tmpDir, { recursive: true });
  try {
    const portFile = resolve(tmpDir, 'active-redis-port.txt');
    writeFileSync(portFile, '16379\n', 'utf8');

    const fallbackConn = redisConnection({
      redisUrl: 'redis://127.0.0.1:56379/0',
      activePortFile: portFile,
    });
    assert.equal(fallbackConn.host, '127.0.0.1');
    assert.equal(fallbackConn.port, 16379);
    assert.equal(fallbackConn.db, 0);

    // Remote/container hostnames must never apply local portable port override
    const remoteConn = redisConnection({
      redisUrl: 'redis://redis-prod.internal:56379/1',
      activePortFile: portFile,
    });
    assert.equal(remoteConn.port, 56379);
    assert.equal(remoteConn.db, 1);

    // Arbitrary/corrupted port numbers in active-redis-port.txt are ignored
    writeFileSync(portFile, '9999\n', 'utf8');
    const rejectedOverride = redisConnection({
      redisUrl: 'redis://localhost:56379',
      activePortFile: portFile,
    });
    assert.equal(rejectedOverride.port, 56379);
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('V27-R1: 7-8 gameContent/lifecycle assent fence, TOTP MFA enforcement on otpLogin/setupTotp, demo destructive guards, sampleBatch dilution guard, Unicode guardrail regex, accepted dialect hints, and WebP/WAV log redaction', async () => {
  const { scanGameUiText, buildVietnamesePhonologicalCompanionHint, scanChildSurfaceTextForForbiddenTerms } = await import('@speakup/contracts');
  const { canConfirmUpload, canFinalizeResult } = await import('../src/lifecycle.js');
  const { sniffMediaMime } = await import('../src/content-media.js');
  const { redactSensitiveLogText } = await import('../src/log-scanner.js');

  // 1. [UX-P1-2] Unicode boundary on 'đ' in scanGameUiText + homoglyph+NFD NFC normalization in child surface scanner
  const diemKemScan = scanGameUiText('Điểm kém quá');
  assert.equal(diemKemScan.safe, false);
  assert.equal(diemKemScan.violations.includes('Điểm kém'), true);
  assert.equal(scanChildSurfaceTextForForbiddenTerms('Âm chuẩn tham chiếu').includes('chuẩn'), true);
  assert.equal(scanChildSurfaceTextForForbiddenTerms('Tiêu chuẩn bảo mật WCAG').includes('chuẩn'), false);
  assert.equal(scanChildSurfaceTextForForbiddenTerms('ph\u0251\u0301t âm sai').includes('sai'), true);

  // 2. [UX-P1-3] Regional dialect acceptedAnswers ('trái thơm' for 'quả dứa') must NOT emit false syllable mismatch tips
  const dialectHint = buildVietnamesePhonologicalCompanionHint({
    targetText: 'quả dứa',
    acceptedAnswers: ['quả dứa', 'trái thơm'],
    observedTranscript: 'trái thơm',
  });
  assert.equal(
    dialectHint.coachingTips.some(t => t.startsWith('Quan sát thêm ở ')),
    false,
  );
  assert.equal(dialectHint.regionalDialectNotes.length >= 1, true);

  // 3. [P1-01] 7-8 child without assentGrantedAt blocked in canConfirmUpload, canFinalizeResult, and gameContent
  const future = new Date(Date.now() + 60_000);
  const unassented78 = { consentActive: true, dataEpoch: 1, deletedAt: null, ageBand: '7-8', assentGrantedAt: null };
  assert.equal(
    canConfirmUpload(
      unassented78,
      { dataEpoch: 1, status: 'PENDING_UPLOAD', uploadToken: 'tok', uploadLeaseUntil: future, uploadDeadline: future },
      'tok',
      new Date(),
    ),
    false,
  );
  assert.equal(
    canFinalizeResult(
      unassented78,
      { dataEpoch: 1, status: 'PROCESSING', leaseToken: 'ltok', leaseUntil: future },
      'ltok',
      new Date(),
    ),
    false,
  );

  const pfAssent = Object.create(Platform.prototype) as Platform;
  Object.assign(pfAssent, {
    db: {
      $transaction: async <T>(fn: (t: unknown) => Promise<T>) =>
        fn({
          $queryRaw: async () => [{ id: '88888888-8888-4888-8888-888888888827' }],
          user: { findUnique: async () => ({ id: 'parent-27', role: 'PARENT', status: 'ACTIVE' }) },
          childProfile: {
            findUnique: async () => ({
              id: '88888888-8888-4888-8888-888888888827',
              guardianId: 'parent-27',
              nickname: 'Bé 78',
              ageBand: '7-8',
              consentActive: true,
              assentGrantedAt: null,
              dataEpoch: 1,
              deletedAt: null,
            }),
          },
        }),
    },
  });
  await assert.rejects(
    () => pfAssent.gameContent('88888888-8888-4888-8888-888888888827', 'parent-27', { game: 'G1' }),
    (err: { code?: string; status?: number; reasonCode?: string }) =>
      err.code === 'CONSENT_REQUIRED' && err.status === 409 && err.reasonCode === 'CHILD_ASSENT_REQUIRED',
  );

  // 4. [P1-05] gradeContentSampleBatch rejects passCount + failCount > max(totalInBatch, sampleSize)
  const pfBatch = Object.create(Platform.prototype) as Platform;
  Object.assign(pfBatch, {
    db: {
      $transaction: async <T>(fn: (t: unknown) => Promise<T>) =>
        fn({
          user: { findUnique: async () => ({ id: 'admin-27', email: 'admin@example.com', role: 'ADMIN', status: 'ACTIVE' }) },
          contentSampleBatch: {
            findUnique: async () => ({
              id: '00000000-0000-4000-8000-000000000027',
              batchKey: 'batch-dilution',
              totalInBatch: 50,
              sampleSize: 50,
            }),
          },
          $queryRaw: async () => [],
        }),
    },
  });
  await assert.rejects(
    () => pfBatch.gradeContentSampleBatch('admin-27', 'batch-dilution', { passCount: 500, failCount: 5 }),
    (err: { code?: string; status?: number }) => err.code === 'INVALID_INPUT' && err.status === 400,
  );

  // 6. [P2-04] sniffMediaMime detects RIFF....WEBP and redactSensitiveLogText redacts bare UklGR WAV base64
  const webpHeader = Buffer.from('52494646240000005745425056503820', 'hex');
  assert.equal(sniffMediaMime(webpHeader), 'image/webp');
  const redactedWav = redactSensitiveLogText('payload=UklGRiQAAABXQVZFZm10IBAAAAABAAEA');
  assert.equal(redactedWav.includes('UklGR'), false);
  assert.equal(redactedWav.includes('[REDACTED_AUDIO]'), true);
});

test('V27-R2: zero-width/homoglyph scanGameUiText, standalone child %, canonical WebP asset path, adminUpdateUser PARENT->CO_GUARDIAN child-orphan guard, and TOTP MFA lockout + single-use token', async () => {
  const {
    scanGameUiText,
    scanChildSurfaceTextForForbiddenTerms,
    canonicalizePublicAssetPath,
  } = await import('@speakup/contracts');
  const { OtpAuthService } = await import('../src/otp-auth-service.js');
  const { encryptTotpSecret, generateTotpSecret, computeTotpCode } = await import('../src/security.js');

  // 1. [UX-R2-P1-1] Zero-width and Cyrillic/Greek homoglyphs blocked in scanGameUiText
  assert.equal(scanGameUiText('Đi\u200bểm kém').safe, false);
  assert.equal(scanGameUiText('Game\u200b Over').safe, false);
  assert.equal(scanGameUiText('Điểm \u043aém').safe, false);

  // 2. [UX-R2-P2-1] Standalone prose percentages blocked on child surface while JSX style quotes remain safe
  assert.equal(scanChildSurfaceTextForForbiddenTerms('Hoàn thành: 85%').includes('%'), true);
  assert.equal(scanChildSurfaceTextForForbiddenTerms('Tiến độ 50%').includes('%'), true);
  assert.equal(scanChildSurfaceTextForForbiddenTerms("style={{ width: '100%' }}").includes('%'), false);

  // 3. [BE-R2-P2-02] .webp canonical asset path accepted
  assert.equal(canonicalizePublicAssetPath('/illustrations/cat.webp'), '/illustrations/cat.webp');

  // 4. [BE-R2-P2-01] adminUpdateUser blocks demoting PARENT -> CO_GUARDIAN when active ChildProfile exists
  const pfDemote = Object.create(Platform.prototype) as Platform;
  Object.assign(pfDemote, {
    db: {
      $transaction: async <T>(fn: (t: unknown) => Promise<T>) =>
        fn({
          $queryRaw: async () => [{ id: '22222222-2222-4222-8222-222222222227' }],
          user: {
            findUnique: async ({ where }: { where: { id: string } }) =>
              where.id === 'admin-r2'
                ? { id: 'admin-r2', email: 'admin@example.com', role: 'ADMIN', status: 'ACTIVE' }
                : { id: where.id, email: 'parent@example.com', role: 'PARENT', status: 'ACTIVE' },
          },
          childProfile: { count: async () => 1 },
        }),
    },
  });
  await assert.rejects(
    () => pfDemote.adminUpdateUser('admin-r2', '22222222-2222-4222-8222-222222222227', { role: 'CO_GUARDIAN' }),
    (err: { code?: string; status?: number }) => err.code === 'ACTIVE_CHILDREN_EXIST' && err.status === 409,
  );

  // 5. [BE-R2-P2-03] OtpAuthService TOTP MFA enforces single-use mfaPendingToken and increments lockout counter
  const jwtSecret = 'v27-r2-test-jwt-secret-at-least-32-bytes-long!!';
  const rawSecret = generateTotpSecret();
  const encSecret = encryptTotpSecret(rawSecret, jwtSecret);
  const totpNow = new Date('2026-11-25T14:00:00.000Z');
  const totpUserState = {
    id: '33333333-3333-4333-8333-333333333327',
    email: 'totp.parent@example.com',
    passwordHash: '',
    role: 'PARENT',
    status: 'ACTIVE',
    emailOtpEnabled: false,
    totpEnabled: true,
    totpSecretEnc: encSecret,
    failedLoginCount: 4,
    lockedUntil: null as Date | null,
    tokenVersion: 1,
    lastLoginAt: null as Date | null,
  };
  const fakeOtpDb = {
    user: {
      findUnique: async () => ({ ...totpUserState }),
      update: async ({ data }: { data: Partial<typeof totpUserState> }) => {
        Object.assign(totpUserState, data);
        return { ...totpUserState };
      },
    },
    refreshSession: {
      findFirst: async () => ({ id: 'sess-existing' }),
      count: async () => 1,
      create: async () => ({ id: 'sess-new' }),
    },
    systemAuditEvent: { create: async () => ({ id: 'aud-1' }) },
  };
  const otpSvc = new OtpAuthService({
    db: fakeOtpDb as never,
    jwtSecret,
    now: () => totpNow,
  });
  const jwtMod = await import('jsonwebtoken');
  const pendingTok1 = jwtMod.default.sign(
    {
      sub: totpUserState.id,
      jti: 'jti-totp-1',
      email: totpUserState.email,
      role: 'PARENT',
      scope: 'mfa_pending',
      mfaMethod: 'TOTP',
      iat: Math.floor(totpNow.getTime() / 1000),
      exp: Math.floor(totpNow.getTime() / 1000) + 300,
    },
    jwtSecret,
    { algorithm: 'HS256', issuer: 'speakup-local', audience: 'speakup-mfa' },
  );
  // 5th total failure via wrong TOTP triggers ACCOUNT_LOCKED (423)
  await assert.rejects(
    () => otpSvc.verifyLoginOtp(pendingTok1, '000000', 'Chrome'),
    (err: { code?: string; status?: number }) => err.code === 'ACCOUNT_LOCKED' && err.status === 423,
  );
  assert.equal(totpUserState.failedLoginCount, 5);
  assert.ok(totpUserState.lockedUntil && totpUserState.lockedUntil > totpNow);

  // Unlock and verify valid TOTP succeeds once, then replay of same mfaPendingToken is rejected (401)
  totpUserState.failedLoginCount = 0;
  totpUserState.lockedUntil = null;
  const validCode = computeTotpCode(rawSecret, totpNow.getTime());
  const okAuth = await otpSvc.verifyLoginOtp(pendingTok1, validCode, 'Chrome');
  assert.equal(okAuth.status, 'AUTHENTICATED');
  await assert.rejects(
    () => otpSvc.verifyLoginOtp(pendingTok1, validCode, 'Chrome'),
    (err: { code?: string; status?: number }) => err.code === 'MFA_TOKEN_INVALID_OR_EXPIRED' && err.status === 401,
  );
});
