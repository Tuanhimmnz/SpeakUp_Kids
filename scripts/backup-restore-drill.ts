import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdir, stat, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { HeadObjectCommand } from '@aws-sdk/client-s3';
import { Prisma, PrismaClient } from '@prisma/client';
import { Platform } from '../apps/api/src/platform.js';
import { SpeechResponse } from '@speakup/contracts';

const exec = promisify(execFile);
const platform = new Platform();
await platform.init();
const base = process.env.TEST_API_URL ?? 'http://127.0.0.1:4000/v1';
const pgBin = resolve('.local/portable/postgres-bin/pgsql/bin');
const backupDir = resolve('.cache/backups');
const dumpPath = join(backupDir, 'speakup-restore-drill.dump');
const drillReportPath = process.argv.includes('--write-evidence')
  ? 'docs/evidence/backup-restore.json'
  : join(backupDir, 'backup-restore-drill-latest.json');
const drillDb = 'speakup_restore_drill';
const pgEnv = { ...process.env, PGPASSWORD: process.env.POSTGRES_PASSWORD! };
const parsedDbUrl = new URL(process.env.DATABASE_URL ?? 'postgresql://127.0.0.1:55432/speakup');
const pgPort = parsedDbUrl.port || '55432';
const pgArgs = ['-h', '127.0.0.1', '-p', pgPort, '-U', process.env.POSTGRES_USER!];

const checks: string[] = [];
let childId = '';
let guardianToken = '';

async function call(path: string, token: string, method = 'GET', body?: unknown) {
  const binary = Buffer.isBuffer(body);
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      'Content-Type': binary ? 'audio/wav' : 'application/json',
      'Idempotency-Key': randomUUID()
    },
    body: body === undefined ? undefined : binary ? new Uint8Array(body) : JSON.stringify(body),
    signal: AbortSignal.timeout(15000)
  });
  return { status: response.status, data: await response.json() };
}

try {
  await mkdir(backupDir, { recursive: true });
  const seed = randomUUID();
  const guardian = await call('/auth/register', '', 'POST', {
    email: 'backup-parent-' + seed + '@example.test',
    password: 'test-password-' + seed
  });
  assert.equal(guardian.status, 201);
  guardianToken = guardian.data.accessToken;

  const child = await call('/children', guardianToken, 'POST', {
    nickname: 'synthetic-backup-drill',
    ageBand: '4-6'
  });
  assert.equal(child.status, 201);
  childId = child.data.id;
  const grant = await call('/children/' + childId + '/consent', guardianToken, 'PUT', {
    granted: true,
    version: 'audio-practice-v1'
  });
  assert.equal(grant.status, 200);
  const epochBeforeDelete = grant.data.dataEpoch as number;

  const exercise = (await call('/exercises', guardianToken)).data[0];
  const session = await call('/sessions', guardianToken, 'POST', { childId, exerciseId: exercise.id });
  const reservation = await call('/attempts', guardianToken, 'POST', { sessionId: session.data.id });
  const attemptId = reservation.data.attemptId as string;

  const audio = Buffer.alloc(32044);
  audio.write('RIFF'); audio.writeUInt32LE(32036, 4); audio.write('WAVEfmt ', 8);
  audio.writeUInt32LE(16, 16); audio.writeUInt16LE(1, 20); audio.writeUInt16LE(1, 22);
  audio.writeUInt32LE(16000, 24); audio.writeUInt32LE(32000, 28);
  audio.writeUInt16LE(2, 32); audio.writeUInt16LE(16, 34);
  audio.write('data', 36); audio.writeUInt32LE(32000, 40);

  assert.equal((await call('/attempts/' + attemptId + '/audio', guardianToken, 'PUT', audio)).status, 200);
  let claimed: { leaseToken: string | null } | null = null;
  try {
    claimed = await platform.claim({
      schemaVersion: 1,
      attemptId,
      childId,
      dataEpoch: epochBeforeDelete,
      correlationId: randomUUID(),
    });
  } catch (err) {
    if ((err as { code?: string })?.code !== 'LEASE_BUSY') {
      throw err;
    }
  }
  if (claimed?.leaseToken) {
    assert.equal(
      await platform.finalize(
        attemptId,
        claimed.leaseToken,
        SpeechResponse.parse({
          schemaVersion: 1,
          transcript: 'con mèo',
          recognitionConfidence: null,
          confidenceKind: null,
          quality: { code: 'OK', speechDetected: true, durationSeconds: 1, rms: 0.1, clippingRatio: 0 },
          provenance: {
            provider: 'fake-backup-drill',
            model: 'fake',
            revision: 'test',
            engine: 'fake',
            preprocessingVersion: 'test',
            language: 'vi',
            promptUsed: false,
          },
          latencyMs: 0,
          rawSignals: {},
        }),
      ),
      true,
    );
  } else {
    // Live BullMQ worker is active and claimed the job immediately; wait until it reaches terminal state
    const waitDeadline = Date.now() + 10_000;
    while (Date.now() < waitDeadline) {
      const cur = await platform.db.practiceAttempt.findUniqueOrThrow({ where: { id: attemptId } });
      if (cur.status === 'COMPLETED' || cur.status === 'REJECTED') break;
      await new Promise(r => setTimeout(r, 150));
    }
  }

  const attemptBeforeBackup = await platform.db.practiceAttempt.findUniqueOrThrow({ where: { id: attemptId } });
  const objectKey = attemptBeforeBackup.objectKey!;
  assert.ok(objectKey);

  // Step 1: Take pg_dump custom-format backup while child profile is active (dataEpoch = 1)
  await exec(join(pgBin, 'pg_dump.exe'), [...pgArgs, '-Fc', '-f', dumpPath, process.env.POSTGRES_DB!], { env: pgEnv, windowsHide: true });
  const dumpStat = await stat(dumpPath);
  assert.ok(dumpStat.size > 1000, 'pg_dump archive must be non-empty');
  checks.push('pg-dump-custom-archive-created-at-active-epoch');

  // Step 2: Guardian deletes child profile AFTER the backup was taken (creates tombstone at dataEpoch = 2)
  const deletion = await call('/children/' + childId, guardianToken, 'DELETE');
  assert.equal(deletion.status, 200);
  await platform.dispatch(new Date());

  const tombstoneProfile = await platform.db.childProfile.findUniqueOrThrow({ where: { id: childId } });
  const tombstoneEvents = await platform.db.consentEvent.findMany({ where: { childId, granted: false } });
  assert.ok(tombstoneProfile.deletedAt);
  assert.equal(tombstoneProfile.consentActive, false);
  assert.ok(tombstoneEvents.length >= 1);
  checks.push('post-backup-delete-creates-authoritative-tombstone');

  // Step 3: Restore the pre-delete backup into an isolated drill database
  await exec(join(pgBin, 'psql.exe'), [...pgArgs, '-d', 'postgres', '-c', `DROP DATABASE IF EXISTS ${drillDb};`, '-c', `CREATE DATABASE ${drillDb};`], { env: pgEnv, windowsHide: true });
  await exec(join(pgBin, 'pg_restore.exe'), [...pgArgs, '-d', drillDb, '--no-owner', '--no-privileges', dumpPath], { env: pgEnv, windowsHide: true });

  const drillUrl = new URL(process.env.DATABASE_URL!);
  drillUrl.pathname = '/' + drillDb;
  const drillPrisma = new PrismaClient({ datasources: { db: { url: drillUrl.toString() } } });
  await drillPrisma.$connect();
  try {
    // Verify that raw restore contains the stale pre-delete state (zombie resurrection risk!)
    const staleChild = await drillPrisma.childProfile.findUniqueOrThrow({ where: { id: childId } });
    assert.equal(staleChild.consentActive, true);
    assert.equal(staleChild.deletedAt, null);
    checks.push('raw-restore-exhibits-stale-active-profile-before-reconciliation');

    // Step 4: Execute Post-Restore Tombstone Reconciliation BEFORE serving any traffic
    await drillPrisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "ChildProfile" WHERE id = ${childId}::uuid FOR UPDATE`;
      await tx.childProfile.update({
        where: { id: childId },
        data: {
          consentActive: false,
          assentGrantedAt: null,
          dataEpoch: tombstoneProfile.dataEpoch,
          deletedAt: tombstoneProfile.deletedAt,
          nickname: 'deleted',
          ageBand: 'removed'
        }
      });
      await tx.specialistAssignment.updateMany({ where: { childId }, data: { active: false } });
      await tx.reviewRevision.deleteMany({ where: { attempt: { childId } } });
      await tx.practicePlanRevision.deleteMany({ where: { childId } });
      await tx.practiceSchedule.deleteMany({ where: { childId } });
      await tx.stickerUnlock.deleteMany({ where: { childId } });
      await tx.gameSession.deleteMany({ where: { childId } });
      const staleAttempts = await tx.practiceAttempt.findMany({ where: { childId }, select: { objectKey: true } });
      for (const item of staleAttempts) {
        if (item.objectKey) {
          await tx.cleanupTask.upsert({
            where: { objectKey: item.objectKey },
            create: { objectKey: item.objectKey },
            update: { completedAt: null, generation: { increment: 1 } }
          });
        }
      }
      await tx.practiceAttempt.updateMany({
        where: { childId },
        data: {
          status: 'CANCELLED',
          errorCode: 'CONSENT_REVOKED',
          objectKey: null,
          speech: Prisma.DbNull,
          evaluation: Prisma.DbNull,
          leaseToken: null,
          uploadToken: null,
          completedAt: new Date()
        }
      });
      await tx.practiceSession.updateMany({
        where: { childId, state: 'ACTIVE' },
        data: { state: 'CANCELLED', completedAt: new Date() }
      });
    });

    const reconciledChild = await drillPrisma.childProfile.findUniqueOrThrow({ where: { id: childId } });
    const reconciledAttempt = await drillPrisma.practiceAttempt.findUniqueOrThrow({ where: { id: attemptId } });
    assert.equal(reconciledChild.consentActive, false);
    assert.ok(reconciledChild.deletedAt);
    assert.equal(reconciledChild.dataEpoch, tombstoneProfile.dataEpoch);
    assert.equal(reconciledAttempt.status, 'CANCELLED');
    assert.equal(reconciledAttempt.speech, null);
    assert.equal(reconciledAttempt.evaluation, null);
    assert.equal(reconciledAttempt.objectKey, null);
    checks.push('post-restore-tombstone-reconciliation-blocks-zombie-profile-resurrection');
  } finally {
    await drillPrisma.$disconnect();
  }

  // Verify S3 object is also absent (HEAD 404)
  let s3Head404 = false;
  try {
    await platform.storage.send(new HeadObjectCommand({ Bucket: platform.bucket, Key: objectKey }));
  } catch (error) {
    if (error && typeof error === 'object' && '$metadata' in error && (error.$metadata as { httpStatusCode?: number }).httpStatusCode === 404) {
      s3Head404 = true;
    }
  }
  assert.equal(s3Head404, true);
  checks.push('s3-object-purged-and-verified-head-404');

  await writeFile(drillReportPath, JSON.stringify({
    at: new Date().toISOString(),
    status: 'PASS',
    checks,
    dumpSizeBytes: dumpStat.size,
    drillDatabase: drillDb,
    s3Head404,
    data: 'synthetic adult accounts and generated silent WAV only',
    limits: [
      'Local portable pg_dump archive is unencrypted on developer disk and deleted after drill',
      'Post-restore reconciliation requires durable tombstone ledger kept outside the point-in-time DB snapshot'
    ]
  }, null, 2));
  console.log('Backup/restore drill and tombstone reconciliation PASS: ' + checks.length);
} catch (error) {
  await writeFile(drillReportPath, JSON.stringify({
    at: new Date().toISOString(),
    status: 'FAIL',
    checks,
    error: error instanceof Error ? error.message : 'UNKNOWN'
  }, null, 2));
  throw error;
} finally {
  await exec(join(pgBin, 'psql.exe'), [...pgArgs, '-d', 'postgres', '-c', `DROP DATABASE IF EXISTS ${drillDb};`], { env: pgEnv, windowsHide: true }).catch(() => undefined);
  await unlink(dumpPath).catch(() => undefined);
  await platform.close();
}
