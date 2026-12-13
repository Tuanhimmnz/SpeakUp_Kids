import 'dotenv/config';
import 'reflect-metadata';
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { access, readFile } from 'node:fs/promises';
import { createConnection } from 'node:net';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { promisify } from 'node:util';
import { PrismaClient } from '@prisma/client';
import type { Transcription } from '@speakup/contracts';
import { buildDeterministicWav16kMono } from '../src/content-media.js';
import { ApiError } from '../src/errors.js';
import { Platform } from '../src/platform.js';
import { LoginRateLimiter, hashPassword } from '../src/security.js';

const execFileAsync = promisify(execFile);
const workspaceRoot = resolve('.');
const localPortableDir = join(workspaceRoot, '.local', 'portable');
const pgDataDir = join(localPortableDir, 'pgdata');
const pgBinDir = join(localPortableDir, 'postgres-bin', 'pgsql', 'bin');
const pgLogFile = join(localPortableDir, 'postgres.log');
const clusterOwnerFile = join(localPortableDir, 'cluster-owner.json');

const sleep = (ms: number) => new Promise<void>(resolveTimer => setTimeout(resolveTimer, ms));

function createDeferred<T = void>() {
  let resolveDeferred!: (value: T | PromiseLike<T>) => void;
  let rejectDeferred!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolveDeferred = res;
    rejectDeferred = rej;
  });
  return { promise, resolve: resolveDeferred, reject: rejectDeferred };
}

function normalizeWorkspacePath(rawPath: string): string {
  const resolved = resolve(rawPath);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

async function fileExists(targetPath: string): Promise<boolean> {
  try {
    await access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function isPortListening(host: string, port: number): Promise<boolean> {
  return new Promise<boolean>(resolvePort => {
    const socket = createConnection({ host, port });
    socket.once('connect', () => {
      socket.destroy();
      resolvePort(true);
    });
    socket.once('error', () => {
      socket.destroy();
      resolvePort(false);
    });
    socket.setTimeout(1_000, () => {
      socket.destroy();
      resolvePort(false);
    });
  });
}

function withConnectionPoolLimit(rawUrl: string, limit: number): string {
  const parsed = new URL(rawUrl);
  parsed.searchParams.set('connection_limit', String(limit));
  parsed.searchParams.set('pool_timeout', '15');
  return parsed.toString();
}

function createPostgresBackedPlatform(
  db: PrismaClient,
  storageSend: (command: unknown) => Promise<unknown> = async () => ({}),
): Platform {
  const jwtSecret = 'test-postgres-17-concurrency-secret-32-chars-minimum';
  const platform = Object.create(Platform.prototype) as Platform;
  Object.assign(platform, {
    db,
    jwtSecret,
    dummyPasswordHash: hashPassword('dummy-password-not-for-any-user'),
    bucket: 'speakup-private',
    retentionDays: 30,
    auditRetentionDays: 90,
    loginRateLimiter: new LoginRateLimiter(5, 15 * 60_000, 15 * 60_000),
    webPublicDir: resolve(workspaceRoot, 'apps', 'web', 'public'),
    storage: { send: storageSend },
    queue: {
      waitUntilReady: async () => undefined,
      close: async () => undefined,
      add: async () => undefined,
    },
  });
  return platform;
}

function buildUsableSpeechFixture(transcript: string): Transcription {
  return {
    schemaVersion: 1,
    transcript,
    recognitionConfidence: null,
    confidenceKind: null,
    quality: {
      durationSeconds: 1.2,
      rms: 0.08,
      clippingRatio: 0,
      speechDetected: true,
      code: 'OK',
      speech: {
        detector: 'silero-vad',
        regions: 1,
        paddedSpeechSeconds: 0.9,
      },
    },
    provenance: {
      provider: 'faster-whisper',
      model: 'tiny',
      revision: 'd90ca5fe260221311c53c58e660288d3deb8d356',
      engine: 'faster-whisper/1.1.0',
      preprocessingVersion: 'decode-mono16k-quality-v2;gain=peak-limited;vad-gate=silero-v1;fallback=off;cfg=test00000001',
      language: 'vi',
      promptUsed: false,
    },
    asrOutcome: 'TRANSCRIBED',
    latencyMs: 42,
    rawSignals: { rawQualityCode: 'OK' },
  };
}

let db: PrismaClient | null = null;
let startedPostgresByTest = false;
let targetDbHost = '127.0.0.1';
let targetDbPort = 55432;

const createdUserIds = new Set<string>();
const createdChildIds = new Set<string>();
const createdExerciseIds = new Set<string>();
const createdObjectKeys = new Set<string>();

async function stopOwnedPostgresIfStarted(): Promise<void> {
  if (!startedPostgresByTest) return;
  startedPostgresByTest = false;
  const pgCtlExe = join(pgBinDir, 'pg_ctl.exe');
  await execFileAsync(pgCtlExe, ['-D', pgDataDir, 'stop', '-m', 'fast', '-w'], {
    cwd: workspaceRoot,
    windowsHide: true,
    timeout: 30_000,
  });
}

async function cleanupTestEntities(client: PrismaClient): Promise<void> {
  const childIds = [...createdChildIds];
  const exerciseIds = [...createdExerciseIds];
  const userIds = [...createdUserIds];
  const objectKeys = [...createdObjectKeys];

  if (childIds.length > 0) {
    const childAttempts = await client.practiceAttempt.findMany({
      where: { childId: { in: childIds } },
      select: { id: true, objectKey: true },
    });
    for (const row of childAttempts) {
      if (row.objectKey) objectKeys.push(row.objectKey);
    }
    const attemptIds = childAttempts.map(row => row.id);
    if (attemptIds.length > 0) {
      await client.reviewRevision.deleteMany({ where: { attemptId: { in: attemptIds } } });
      await client.auditEvent.deleteMany({ where: { attemptId: { in: attemptIds } } });
    }
    await client.auditEvent.deleteMany({ where: { childId: { in: childIds } } });
    await client.stickerUnlock.deleteMany({ where: { childId: { in: childIds } } });
    await client.practiceAttempt.deleteMany({ where: { childId: { in: childIds } } });
    await client.practiceSession.deleteMany({ where: { childId: { in: childIds } } });
    await client.practicePlanRevision.deleteMany({ where: { childId: { in: childIds } } });
    await client.practiceSchedule.deleteMany({ where: { childId: { in: childIds } } });
    await client.gameSession.deleteMany({ where: { childId: { in: childIds } } });
    await client.specialistAssignment.deleteMany({ where: { childId: { in: childIds } } });
    await client.consentEvent.deleteMany({ where: { childId: { in: childIds } } });
    await client.systemAuditEvent.deleteMany({ where: { targetId: { in: childIds } } });
    await client.childProfile.deleteMany({ where: { id: { in: childIds } } });
  }

  if (objectKeys.length > 0) {
    await client.cleanupTask.deleteMany({ where: { objectKey: { in: [...new Set(objectKeys)] } } });
  }

  if (exerciseIds.length > 0) {
    await client.practiceAttempt.deleteMany({ where: { session: { exerciseId: { in: exerciseIds } } } });
    await client.practiceSession.deleteMany({ where: { exerciseId: { in: exerciseIds } } });
    await client.exercise.deleteMany({ where: { id: { in: exerciseIds } } });
  }

  if (userIds.length > 0) {
    await client.specialistAssignment.deleteMany({ where: { specialistId: { in: userIds } } });
    await client.refreshSession.deleteMany({ where: { userId: { in: userIds } } });
    await client.notification.deleteMany({ where: { userId: { in: userIds } } });
    await client.systemAuditEvent.deleteMany({ where: { actorId: { in: userIds } } });
    await client.user.deleteMany({ where: { id: { in: userIds } } });
  }
}

before(async () => {
  const configuredUrl = process.env.DATABASE_URL;
  if (!configuredUrl || configuredUrl.includes('CHANGE_ME')) {
    throw new Error('DATABASE_URL must be configured in .env or environment for PostgreSQL 17 concurrency test');
  }
  let effectiveUrl = configuredUrl;
  const parsedUrl = new URL(configuredUrl);
  targetDbHost = parsedUrl.hostname;
  targetDbPort = Number(parsedUrl.port || 5432);
  if (!['127.0.0.1', 'localhost'].includes(targetDbHost)) {
    throw new Error('Refusing to run concurrency test against non-loopback PostgreSQL host');
  }

  let alreadyListening = await isPortListening(targetDbHost, targetDbPort);
  if (!alreadyListening && targetDbPort !== 15432 && (await isPortListening(targetDbHost, 15432))) {
    targetDbPort = 15432;
    parsedUrl.port = '15432';
    effectiveUrl = parsedUrl.toString();
    alreadyListening = true;
  }
  if (!alreadyListening) {
    const pgCtlExe = join(pgBinDir, 'pg_ctl.exe');
    if (!(await fileExists(pgCtlExe)) || !(await fileExists(join(pgDataDir, 'PG_VERSION')))) {
      throw new Error('PostgreSQL is not listening and portable cluster is unavailable at .local/portable');
    }
    if (!(await fileExists(clusterOwnerFile))) {
      throw new Error('Refusing to start unowned portable PostgreSQL cluster');
    }
    const owner = JSON.parse(await readFile(clusterOwnerFile, 'utf8')) as { workspace?: string };
    if (!owner.workspace || normalizeWorkspacePath(owner.workspace) !== normalizeWorkspacePath(workspaceRoot)) {
      throw new Error('Portable PostgreSQL cluster owner mismatch');
    }

    const startClusterOnPort = (portToTry: number) =>
      new Promise<void>((resolveStart, rejectStart) => {
        const child = spawn(
          pgCtlExe,
          ['-D', pgDataDir, '-l', pgLogFile, '-o', `-h 127.0.0.1 -p ${portToTry}`, 'start', '-w'],
          { cwd: workspaceRoot, windowsHide: true, stdio: 'ignore' },
        );
        const timer = setTimeout(() => {
          child.kill();
          rejectStart(new Error('POSTGRES_START_TIMEOUT'));
        }, 60_000);
        child.once('error', err => {
          clearTimeout(timer);
          rejectStart(err);
        });
        child.once('exit', code => {
          clearTimeout(timer);
          if (code === 0) {
            startedPostgresByTest = true;
            resolveStart();
          } else {
            rejectStart(new Error(`POSTGRES_START_FAILED_${String(code)}`));
          }
        });
      });

    try {
      await startClusterOnPort(targetDbPort);
    } catch (firstErr) {
      if (targetDbPort !== 15432) {
        targetDbPort = 15432;
        parsedUrl.port = '15432';
        effectiveUrl = parsedUrl.toString();
        await startClusterOnPort(targetDbPort);
      } else {
        throw firstErr;
      }
    }
  }

  db = new PrismaClient({
    datasources: {
      db: {
        url: withConnectionPoolLimit(effectiveUrl, 8),
      },
    },
  });
  await db.$connect();

  const schemaCheck = await db.$queryRaw<{ reg: string | null; voice_reg: string | null }[]>`
    SELECT
      to_regclass('public."ChildProfile"')::text AS reg,
      to_regclass('public."VoiceSample"')::text AS voice_reg
  `;
  if (!schemaCheck[0]?.reg || !schemaCheck[0]?.voice_reg) {
    const prismaCli = resolve(workspaceRoot, 'node_modules', 'prisma', 'build', 'index.js');
    await execFileAsync(
      process.execPath,
      [prismaCli, 'migrate', 'deploy', '--schema', 'apps/api/prisma/schema.prisma'],
      { cwd: workspaceRoot, windowsHide: true, timeout: 60_000, env: { ...process.env, DATABASE_URL: effectiveUrl } },
    );
  }
});

after(async () => {
  try {
    if (db) {
      try {
        await cleanupTestEntities(db);
      } finally {
        await db.$disconnect();
        db = null;
      }
    }
  } finally {
    await stopOwnedPostgresIfStarted();
  }
});

process.once('SIGINT', () => {
  void stopOwnedPostgresIfStarted().finally(() => process.exit(130));
});
process.once('SIGTERM', () => {
  void stopOwnedPostgresIfStarted().finally(() => process.exit(143));
});

async function seedGuardianChildAndExercise(client: PrismaClient, platform: Platform) {
  const runTag = randomUUID();
  const guardian = await client.user.create({
    data: {
      email: `guardian-${runTag}@concurrency-test.speakup.local`,
      passwordHash: platform.dummyPasswordHash,
      role: 'PARENT',
      status: 'ACTIVE',
      emailVerifiedAt: new Date(),
    },
  });
  createdUserIds.add(guardian.id);

  const child = await platform.createChild(guardian.id, 'AdultFixture', '4-6');
  createdChildIds.add(child.id);

  const granted = await platform.consent(child.id, guardian.id, true, 'audio-practice-v1');
  assert.equal(granted.consentActive, true);
  assert.equal(granted.dataEpoch, 1);

  const exercise = await client.exercise.create({
    data: {
      slug: `pg-lock-fixture-${runTag}`,
      title: 'Synthetic concurrency fixture',
      targetText: 'con mèo',
      acceptedAnswers: ['con mèo', 'bạn mèo'],
      contentUnit: 'WORD',
      interactionMode: 'PICTURE_NAMING',
      version: 1,
      maxAttempts: 5,
      promptImage: '/cat.svg',
      status: 'APPROVED',
      approvalTier: 'REVIEWED',
      approved: true,
      enabled: true,
      ageBands: ['4-6', '7-8'],
      mediaLicense: 'CC0-1.0',
      mediaSource: 'CURATED_CORE',
      mediaMimeType: 'image/svg+xml',
    },
  });
  createdExerciseIds.add(exercise.id);

  return { guardian, childId: child.id, exercise };
}

test('PostgreSQL 17 runtime check: connected to real PostgreSQL 17+ server', async () => {
  assert.ok(db, 'PrismaClient must be initialized');
  const rows = await db.$queryRaw<{ version: string; versionNum: number }[]>`
    SELECT version() AS version, current_setting('server_version_num')::int AS "versionNum"
  `;
  assert.equal(rows.length, 1);
  assert.ok(rows[0].versionNum >= 170000, `Expected PostgreSQL 17+, got ${rows[0].version}`);
});

test('Scenario 1A: Consent revocation holding SELECT ... FOR UPDATE blocks concurrent upload & finalize, then rejects stale dataEpoch with 0 leaked evaluations', async () => {
  assert.ok(db, 'PrismaClient must be initialized');
  const uploadedKeys: string[] = [];
  const platform = createPostgresBackedPlatform(db, async command => {
    const maybeKey = (command as { input?: { Key?: string } })?.input?.Key;
    if (maybeKey) {
      uploadedKeys.push(maybeKey);
      createdObjectKeys.add(maybeKey);
    }
    return {};
  });

  const { guardian, childId, exercise } = await seedGuardianChildAndExercise(db, platform);
  const session = await platform.createSession(childId, exercise.id, guardian.id);

  // Prepare Attempt #1 in PROCESSING state at dataEpoch=1 (ready for worker finalize)
  const createdFinalizeAttempt = await platform.createAttempt(
    session.id,
    randomUUID(),
    randomUUID(),
    guardian.id,
  );
  const wavBytes = buildDeterministicWav16kMono(700, 320);
  await platform.upload(createdFinalizeAttempt.attemptId, guardian.id, wavBytes, 'audio/wav');
  const claimed = await platform.claim({
    schemaVersion: 1,
    attemptId: createdFinalizeAttempt.attemptId,
    childId,
    dataEpoch: 1,
    correlationId: randomUUID(),
  });
  assert.ok(claimed?.leaseToken, 'Claimed attempt must hold an active leaseToken in dataEpoch=1');

  // Prepare Attempt #2 in PENDING_UPLOAD state at dataEpoch=1 (ready for concurrent upload)
  const createdUploadAttempt = await platform.createAttempt(
    session.id,
    randomUUID(),
    randomUUID(),
    guardian.id,
  );

  // Dedicated platform instance for Transaction 1 that holds ChildProfile FOR UPDATE lock
  // until deterministic pg_stat_activity barrier observes both upload & finalize blocked on Lock, then +250ms
  const lockAcquiredGate = createDeferred<void>();
  const revokingPlatform = createPostgresBackedPlatform(db);
  let observedPgLockWaiters = 0;

  revokingPlatform.lockChild = async (transaction, lockedChildId) => {
    const lockedRows = await transaction.$queryRaw<{ id: string; dataEpoch: number }[]>`
      SELECT id, "dataEpoch" FROM "ChildProfile" WHERE id = ${lockedChildId}::uuid FOR UPDATE
    `;
    assert.equal(lockedRows.length, 1);
    assert.equal(lockedRows[0].dataEpoch, 1);
    lockAcquiredGate.resolve();

    const barrierDeadline = performance.now() + 5_000;
    while (performance.now() < barrierDeadline) {
      const rows = await db!.$queryRaw<{ waiting: number }[]>`
        SELECT count(*)::int AS waiting
        FROM pg_stat_activity
        WHERE datname = current_database()
          AND pid <> pg_backend_pid()
          AND state = 'active'
          AND wait_event_type = 'Lock'
          AND query LIKE '%ChildProfile%FOR UPDATE%'
      `;
      const waiting = rows[0]?.waiting ?? 0;
      observedPgLockWaiters = Math.max(observedPgLockWaiters, waiting);
      if (waiting >= 2) break;
      await sleep(25);
    }
    await sleep(250);

    const child = await transaction.childProfile.findUnique({ where: { id: lockedChildId } });
    if (!child || child.deletedAt) throw new ApiError('NOT_FOUND', 404);
    return child;
  };

  let uploadElapsedMs = 0;
  let finalizeElapsedMs = 0;

  const [revokeResult, uploadOutcome, finalizeOutcome] = await Promise.all([
    revokingPlatform.consent(childId, guardian.id, false, 'audio-practice-v1'),
    (async () => {
      await lockAcquiredGate.promise;
      const startedAt = performance.now();
      try {
        const value = await platform.upload(
          createdUploadAttempt.attemptId,
          guardian.id,
          wavBytes,
          'audio/wav',
        );
        uploadElapsedMs = performance.now() - startedAt;
        return { ok: true as const, value };
      } catch (error) {
        uploadElapsedMs = performance.now() - startedAt;
        return { ok: false as const, error };
      }
    })(),
    (async () => {
      await lockAcquiredGate.promise;
      const startedAt = performance.now();
      const finalized = await platform.finalize(
        createdFinalizeAttempt.attemptId,
        claimed.leaseToken!,
        buildUsableSpeechFixture('con mèo'),
      );
      finalizeElapsedMs = performance.now() - startedAt;
      return finalized;
    })(),
  ]);

  // 1. Consent revocation bumped dataEpoch 1 -> 2
  assert.equal(revokeResult.consentActive, false);
  assert.equal(revokeResult.dataEpoch, 2);

  // 2. Real PostgreSQL tuple lock contention proven via both pg_stat_activity AND wall-clock wait
  assert.ok(
    observedPgLockWaiters >= 2,
    `Expected >= 2 PostgreSQL backends waiting on row Lock, observed ${observedPgLockWaiters}`,
  );
  assert.ok(
    uploadElapsedMs >= 200,
    `Expected concurrent Platform.upload to block >= 200ms on ChildProfile FOR UPDATE lock, got ${uploadElapsedMs.toFixed(1)}ms`,
  );
  assert.ok(
    finalizeElapsedMs >= 200,
    `Expected concurrent Platform.finalize to block >= 200ms on ChildProfile FOR UPDATE lock, got ${finalizeElapsedMs.toFixed(1)}ms`,
  );

  // 3. Stale-epoch upload & finalize cleanly fenced out after lock release
  assert.equal(uploadOutcome.ok, false);
  assert.ok(uploadOutcome.error instanceof ApiError);
  assert.equal(uploadOutcome.error.status, 409);
  assert.equal(uploadOutcome.error.code, 'CONSENT_REQUIRED');
  assert.equal(finalizeOutcome, false);

  // 4. Zero leaked evaluations or speech transcripts in PostgreSQL
  const persistedChild = await db.childProfile.findUniqueOrThrow({ where: { id: childId } });
  assert.equal(persistedChild.consentActive, false);
  assert.equal(persistedChild.dataEpoch, 2);

  const persistedAttempts = await db.practiceAttempt.findMany({
    where: { childId },
    orderBy: { createdAt: 'asc' },
  });
  assert.equal(persistedAttempts.length, 2);
  for (const attempt of persistedAttempts) {
    assert.equal(attempt.status, 'CANCELLED');
    assert.equal(attempt.errorCode, 'CONSENT_REVOKED');
    assert.equal(attempt.evaluation, null, 'Must never persist evaluation after consent revocation');
    assert.equal(attempt.speech, null, 'Must never persist speech transcript after consent revocation');
    assert.equal(attempt.leaseToken, null);
    assert.equal(attempt.uploadToken, null);
  }
});

test('Scenario 1B: Mid-flight upload (S3 PutObject completes while consent revocation holds FOR UPDATE) blocks at Phase-2 fence and schedules S3 cleanup', async () => {
  assert.ok(db, 'PrismaClient must be initialized');
  const s3EnteredGate = createDeferred<void>();
  const releaseS3PutGate = createDeferred<void>();
  let putObjectKey: string | null = null;

  const platform = createPostgresBackedPlatform(db, async command => {
    const maybeKey = (command as { input?: { Key?: string } })?.input?.Key;
    if (maybeKey) {
      putObjectKey = maybeKey;
      createdObjectKeys.add(maybeKey);
      s3EnteredGate.resolve();
      await releaseS3PutGate.promise;
    }
    return {};
  });

  const { guardian, childId, exercise } = await seedGuardianChildAndExercise(db, platform);
  const session = await platform.createSession(childId, exercise.id, guardian.id);
  const attempt = await platform.createAttempt(session.id, randomUUID(), randomUUID(), guardian.id);
  const wavBytes = buildDeterministicWav16kMono(650, 320);

  const revokingPlatform = createPostgresBackedPlatform(db);
  revokingPlatform.lockChild = async (transaction, lockedChildId) => {
    await transaction.$queryRaw`
      SELECT id, "dataEpoch" FROM "ChildProfile" WHERE id = ${lockedChildId}::uuid FOR UPDATE
    `;
    // S3 PutObject finishes right after consent revocation grabs ChildProfile FOR UPDATE lock
    releaseS3PutGate.resolve();
    const barrierDeadline = performance.now() + 5_000;
    while (performance.now() < barrierDeadline) {
      const rows = await db!.$queryRaw<{ waiting: number }[]>`
        SELECT count(*)::int AS waiting
        FROM pg_stat_activity
        WHERE datname = current_database()
          AND pid <> pg_backend_pid()
          AND state = 'active'
          AND wait_event_type = 'Lock'
          AND query LIKE '%ChildProfile%FOR UPDATE%'
      `;
      if ((rows[0]?.waiting ?? 0) >= 1) break;
      await sleep(25);
    }
    await sleep(250);
    const child = await transaction.childProfile.findUnique({ where: { id: lockedChildId } });
    if (!child || child.deletedAt) throw new ApiError('NOT_FOUND', 404);
    return child;
  };

  let phase2WaitMs = 0;
  const uploadPromise = (async () => {
    let s3DoneAt = 0;
    releaseS3PutGate.promise.then(() => {
      s3DoneAt = performance.now();
    });
    try {
      await platform.upload(attempt.attemptId, guardian.id, wavBytes, 'audio/wav');
      assert.fail('Mid-flight upload must be rejected after consent revocation');
    } catch (error) {
      phase2WaitMs = performance.now() - s3DoneAt;
      return error;
    }
  })();

  await s3EnteredGate.promise;
  const [revokeResult, uploadError] = await Promise.all([
    revokingPlatform.consent(childId, guardian.id, false, 'audio-practice-v1'),
    uploadPromise,
  ]);

  assert.equal(revokeResult.dataEpoch, 2);
  assert.ok(
    phase2WaitMs >= 200,
    `Expected Phase-2 upload confirmation to wait >= 200ms on FOR UPDATE lock, got ${phase2WaitMs.toFixed(1)}ms`,
  );
  assert.ok(uploadError instanceof ApiError);
  assert.equal(uploadError.status, 409);
  assert.equal(uploadError.code, 'CONSENT_REQUIRED');
  assert.ok(putObjectKey, 'PutObject key must be captured');

  const cleanupRow = await db.cleanupTask.findUnique({ where: { objectKey: putObjectKey } });
  assert.ok(cleanupRow, 'Orphaned S3 object uploaded during consent revocation must be queued in CleanupTask');

  const persistedAttempt = await db.practiceAttempt.findUniqueOrThrow({ where: { id: attempt.attemptId } });
  assert.equal(persistedAttempt.status, 'CANCELLED');
  assert.equal(persistedAttempt.evaluation, null);
});

test('Scenario 2: Concurrent Specialist Review revision=1 race serializes via FOR UPDATE so exactly 1 wins (200) and 1 fails with 409 REVIEW_CONFLICT', async () => {
  assert.ok(db, 'PrismaClient must be initialized');
  const platform = createPostgresBackedPlatform(db, async command => {
    const maybeKey = (command as { input?: { Key?: string } })?.input?.Key;
    if (maybeKey) createdObjectKeys.add(maybeKey);
    return {};
  });

  const { guardian, childId, exercise } = await seedGuardianChildAndExercise(db, platform);

  const runTag = randomUUID();
  const [specialistA, specialistB] = await Promise.all([
    db.user.create({
      data: {
        email: `spec-a-${runTag}@concurrency-test.speakup.local`,
        passwordHash: platform.dummyPasswordHash,
        role: 'SPECIALIST',
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
      },
    }),
    db.user.create({
      data: {
        email: `spec-b-${runTag}@concurrency-test.speakup.local`,
        passwordHash: platform.dummyPasswordHash,
        role: 'SPECIALIST',
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
      },
    }),
  ]);
  createdUserIds.add(specialistA.id);
  createdUserIds.add(specialistB.id);

  await db.specialistAssignment.createMany({
    data: [
      { childId, specialistId: specialistA.id, active: true },
      { childId, specialistId: specialistB.id, active: true },
    ],
  });

  // Create and finalize a usable PracticeAttempt ready for specialist review
  const session = await platform.createSession(childId, exercise.id, guardian.id);
  const createdAttempt = await platform.createAttempt(
    session.id,
    randomUUID(),
    randomUUID(),
    guardian.id,
  );
  const wavBytes = buildDeterministicWav16kMono(700, 320);
  await platform.upload(createdAttempt.attemptId, guardian.id, wavBytes, 'audio/wav');
  const claimed = await platform.claim({
    schemaVersion: 1,
    attemptId: createdAttempt.attemptId,
    childId,
    dataEpoch: 1,
    correlationId: randomUUID(),
  });
  assert.ok(claimed?.leaseToken);
  const finalized = await platform.finalize(
    createdAttempt.attemptId,
    claimed.leaseToken!,
    buildUsableSpeechFixture('con mèo'),
  );
  assert.equal(finalized, true);

  // Fire two concurrent revision=1 reviews on the exact same attemptId
  const outcomes = await Promise.allSettled([
    platform.reviews(createdAttempt.attemptId, specialistA.id, {
      revision: 1,
      decision: 'TARGET_MATCHED',
      reason: 'Chuyên viên A xác nhận âm mục tiêu rõ ràng',
    }),
    platform.reviews(createdAttempt.attemptId, specialistB.id, {
      revision: 1,
      decision: 'NOT_MATCHED',
      reason: 'Chuyên viên B đề nghị nghe lại phụ âm đầu',
    }),
  ]);

  const fulfilled = outcomes.filter(
    (entry): entry is PromiseFulfilledResult<Awaited<ReturnType<Platform['reviews']>>> =>
      entry.status === 'fulfilled',
  );
  const rejected = outcomes.filter(
    (entry): entry is PromiseRejectedResult => entry.status === 'rejected',
  );

  assert.equal(fulfilled.length, 1, 'Exactly one concurrent revision=1 review must succeed');
  assert.equal(rejected.length, 1, 'Exactly one concurrent revision=1 review must be rejected');

  const winner = fulfilled[0].value as { revision: number; attemptId: string };
  assert.equal(winner.attemptId, createdAttempt.attemptId);
  assert.equal(winner.revision, 1);

  const loserError = rejected[0].reason;
  assert.ok(loserError instanceof ApiError, 'Loser must fail with serialized ApiError, never unhandled P2002 500');
  assert.equal(loserError.status, 409);
  assert.equal(loserError.code, 'REVIEW_CONFLICT');

  const dbRevisions = await db.reviewRevision.findMany({
    where: { attemptId: createdAttempt.attemptId },
    orderBy: { revision: 'asc' },
  });
  assert.equal(dbRevisions.length, 1, 'Database must contain exactly 1 ReviewRevision row');
  assert.equal(dbRevisions[0].revision, 1);
});
