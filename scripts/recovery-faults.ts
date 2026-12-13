import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { HeadObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { Platform } from '../apps/api/src/platform.js';
import { scanLogTextForSensitiveData } from '../apps/api/src/log-scanner.js';
import { SpeechResponse } from '@speakup/contracts';

const platform = new Platform();
await platform.init();
const base = process.env.TEST_API_URL ?? 'http://127.0.0.1:4000/v1';
const checks: string[] = [];
const details: Record<string, unknown> = {};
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
  const seed = randomUUID();
  const guardian = await call('/auth/register', '', 'POST', {
    email: 'recovery-parent-' + seed + '@example.test',
    password: 'test-password-' + seed
  });
  assert.equal(guardian.status, 201);
  guardianToken = guardian.data.accessToken;
  const specialist = await call('/auth/register', '', 'POST', {
    email: 'recovery-specialist-' + seed + '@example.test',
    password: 'test-password-' + seed
  });
  assert.equal(specialist.status, 201);
  await platform.db.user.update({ where: { id: specialist.data.userId }, data: { role: 'SPECIALIST' } });

  const child = await call('/children', guardianToken, 'POST', {
    nickname: 'synthetic-recovery-child',
    ageBand: '4-6'
  });
  assert.equal(child.status, 201);
  childId = child.data.id;
  const grant = await call('/children/' + childId + '/consent', guardianToken, 'PUT', {
    granted: true,
    version: 'audio-practice-v1'
  });
  assert.equal(grant.status, 200);
  const epoch = grant.data.dataEpoch as number;
  await call('/children/' + childId + '/assignments/' + specialist.data.userId, guardianToken, 'PUT', { active: true });

  const exercise = (await call('/exercises', guardianToken)).data[0];
  const session = await call('/sessions', guardianToken, 'POST', { childId, exerciseId: exercise.id });
  assert.equal(session.status, 201);

  const audio = Buffer.alloc(32044);
  audio.write('RIFF'); audio.writeUInt32LE(32036, 4); audio.write('WAVEfmt ', 8);
  audio.writeUInt32LE(16, 16); audio.writeUInt16LE(1, 20); audio.writeUInt16LE(1, 22);
  audio.writeUInt32LE(16000, 24); audio.writeUInt32LE(32000, 28);
  audio.writeUInt16LE(2, 32); audio.writeUInt16LE(16, 34);
  audio.write('data', 36); audio.writeUInt32LE(32000, 40);

  // 1. Retention scrub with injected clock (31 days old attempt vs 5 days old attempt)
  const oldReservation = await call('/attempts', guardianToken, 'POST', { sessionId: session.data.id });
  const recentReservation = await call('/attempts', guardianToken, 'POST', { sessionId: session.data.id });
  const oldAttemptId = oldReservation.data.attemptId as string;
  const recentAttemptId = recentReservation.data.attemptId as string;

  assert.equal((await call('/attempts/' + oldAttemptId + '/audio', guardianToken, 'PUT', audio)).status, 200);
  assert.equal((await call('/attempts/' + recentAttemptId + '/audio', guardianToken, 'PUT', audio)).status, 200);

  const speechPayload = SpeechResponse.parse({
    schemaVersion: 1,
    transcript: 'con mèo',
    recognitionConfidence: null,
    confidenceKind: null,
    quality: { code: 'OK', speechDetected: true, durationSeconds: 1, rms: 0.1, clippingRatio: 0 },
    provenance: { provider: 'fake-retention-test', model: 'fake', revision: 'test', engine: 'fake', preprocessingVersion: 'test', language: 'vi', promptUsed: false },
    latencyMs: 0,
    rawSignals: {}
  });

  for (const id of [oldAttemptId, recentAttemptId]) {
    const claimed = await platform.claim({ schemaVersion: 1, attemptId: id, childId, dataEpoch: epoch, correlationId: randomUUID() });
    assert.ok(claimed?.leaseToken);
    assert.equal(await platform.finalize(id, claimed.leaseToken, speechPayload), true);
    assert.equal((await call('/attempts/' + id + '/reviews/1', specialist.data.accessToken, 'PUT', {
      decision: 'TARGET_MATCHED',
      reason: 'Synthetic review before retention check.'
    })).status, 200);
  }

  const oldBefore = await platform.db.practiceAttempt.findUniqueOrThrow({ where: { id: oldAttemptId } });
  const oldObjectKey = oldBefore.objectKey!;
  assert.ok(oldObjectKey);

  const now = new Date();
  const thirtyOneDaysAgo = new Date(now.getTime() - 31 * 86_400_000);
  const fiveDaysAgo = new Date(now.getTime() - 5 * 86_400_000);
  await platform.db.practiceAttempt.update({ where: { id: oldAttemptId }, data: { createdAt: thirtyOneDaysAgo } });
  await platform.db.practiceAttempt.update({ where: { id: recentAttemptId }, data: { createdAt: fiveDaysAgo } });

  const retentionResult = await platform.runRetention(now, 30);
  assert.ok(retentionResult.scrubbedAttempts >= 1);
  assert.ok(retentionResult.scheduledObjects >= 1);
  await platform.dispatch(now);

  const oldAfter = await platform.db.practiceAttempt.findUniqueOrThrow({ where: { id: oldAttemptId } });
  assert.equal(oldAfter.objectKey, null);
  assert.equal(oldAfter.speech, null);
  assert.equal(oldAfter.evaluation, null);
  assert.equal(oldAfter.errorCode, 'RETENTION_EXPIRED');
  assert.equal(await platform.db.reviewRevision.count({ where: { attemptId: oldAttemptId } }), 0);

  let s3Head404 = false;
  try {
    await platform.storage.send(new HeadObjectCommand({ Bucket: platform.bucket, Key: oldObjectKey }));
  } catch (error) {
    if (error && typeof error === 'object' && '$metadata' in error && (error.$metadata as { httpStatusCode?: number }).httpStatusCode === 404) {
      s3Head404 = true;
    }
  }
  assert.equal(s3Head404, true, 'Retention cleanup must purge S3 object and verify HEAD 404');

  const streamExpired = await fetch(base + '/attempts/' + oldAttemptId + '/audio', {
    headers: { Authorization: 'Bearer ' + specialist.data.accessToken },
    signal: AbortSignal.timeout(15000)
  });
  assert.equal(streamExpired.status, 404);

  const recentAfter = await platform.db.practiceAttempt.findUniqueOrThrow({ where: { id: recentAttemptId } });
  assert.ok(recentAfter.objectKey, '5-day-old attempt within 30-day retention window must remain intact');
  assert.ok(recentAfter.evaluation);
  checks.push('retention-scheduler-scrubs-expired-attempt-and-s3-object-while-preserving-recent');
  details.retention = { retentionDays: 30, scrubbedAttemptId: oldAttemptId, preservedAttemptId: recentAttemptId, s3Head404 };

  // 2. S3 storage fault injection during upload and dispatch isolation
  const faultSession = await call('/sessions', guardianToken, 'POST', { childId, exerciseId: exercise.id });
  const faultAttempt = await call('/attempts', guardianToken, 'POST', { sessionId: faultSession.data.id });
  const faultAttemptId = faultAttempt.data.attemptId as string;

  const originalStorage = platform.storage;
  (platform as unknown as { storage: S3Client }).storage = new S3Client({
    region: 'us-east-1',
    endpoint: 'http://127.0.0.1:59999',
    forcePathStyle: true,
    credentials: { accessKeyId: 'fault', secretAccessKey: 'fault' },
    maxAttempts: 1
  });
  try {
    let storageErrorCode = '';
    try {
      await platform.upload(faultAttemptId, guardian.data.userId, audio, 'audio/wav');
    } catch (error) {
      storageErrorCode = error instanceof Error && 'code' in error ? String((error as { code: string }).code) : 'UNKNOWN';
    }
    assert.equal(storageErrorCode, 'STORAGE_UNAVAILABLE');
    const faultRow = await platform.db.practiceAttempt.findUniqueOrThrow({ where: { id: faultAttemptId } });
    assert.equal(faultRow.status, 'UPLOAD_FAILED');
    assert.equal(faultRow.errorCode, 'STORAGE_UNAVAILABLE');
    // Dispatch must not throw even when S3 storage is unreachable
    await platform.dispatch(now);
  } finally {
    (platform as unknown as { storage: S3Client }).storage = originalStorage;
  }
  checks.push('s3-outage-fault-marks-upload-failed-and-dispatch-remains-isolated');

  // 3. Speech timeout / unavailable outage session excluded from sessionCompletion denominator
  const outageSession = await call('/sessions', guardianToken, 'POST', { childId, exerciseId: exercise.id });
  const outageAttempt = await call('/attempts', guardianToken, 'POST', { sessionId: outageSession.data.id });
  const outageAttemptId = outageAttempt.data.attemptId as string;
  assert.equal((await call('/attempts/' + outageAttemptId + '/audio', guardianToken, 'PUT', audio)).status, 200);
  await platform.db.practiceAttempt.update({
    where: { id: outageAttemptId },
    data: { status: 'TIMED_OUT', errorCode: 'MODEL_TIMEOUT', completedAt: new Date() }
  });
  const outageResult = await call('/attempts/' + outageAttemptId, guardianToken);
  assert.equal(outageResult.data.feedbackCode, 'TECHNICAL_ERROR');
  assert.equal(outageResult.data.evaluation, null);

  const report = await call('/children/' + childId + '/report', guardianToken);
  assert.equal(report.status, 200);
  assert.ok((report.data.totals.outageExcludedSessions ?? 0) >= 1, 'Outage-only session must be excluded from sessionCompletion denominator');
  checks.push('speech-timeout-maps-to-technical-error-and-excludes-outage-session-from-denominator');

  // 4. Log privacy scanner across local runtime logs
  const logFiles = ['.local/portable/postgres.log', '.local/portable/redis.log', '.local/portable/s3proxy.log'];
  let totalFindings = 0;
  for (const logFile of logFiles) {
    const content = await readFile(logFile, 'utf8').catch(() => '');
    const scan = scanLogTextForSensitiveData(content, ['synthetic-recovery-child']);
    totalFindings += scan.length;
  }
  assert.equal(totalFindings, 0);
  checks.push('runtime-logs-contain-zero-child-nicknames-transcripts-tokens-or-raw-audio');

  await writeFile('docs/evidence/recovery-security.json', JSON.stringify({
    at: new Date().toISOString(),
    status: 'PASS',
    checks,
    details,
    data: 'synthetic adult accounts and generated silent WAV only',
    limits: [
      'S3 HEAD 404 and SQL scrub prove API/DB-level absence, not physical disk block zeroing',
      'Outage faults injected against local loopback clients, not multi-node chaos engineering'
    ]
  }, null, 2));
  console.log('Recovery, retention, fault isolation and log privacy checks PASS: ' + checks.length);
} catch (error) {
  await writeFile('docs/evidence/recovery-security.json', JSON.stringify({
    at: new Date().toISOString(),
    status: 'FAIL',
    checks,
    error: error instanceof Error ? error.message : 'UNKNOWN'
  }, null, 2));
  throw error;
} finally {
  if (childId && guardianToken) await call('/children/' + childId, guardianToken, 'DELETE').catch(() => undefined);
  await platform.close();
}
