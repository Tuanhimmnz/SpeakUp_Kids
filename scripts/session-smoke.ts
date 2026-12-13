import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { SessionResponse, SpeechResponse } from '@speakup/contracts';
import { Platform } from '../apps/api/src/platform.js';

const base = 'http://127.0.0.1:4000/v1';
const checks: string[] = [];
let token = '';
let childId = '';
const platform = new Platform();
async function call(path: string, method = 'GET', body?: unknown, extra: Record<string, string> = {}, credential = token) {
  const binary = body instanceof Buffer;
  const response = await fetch(base + path, { method, headers: { Authorization: 'Bearer ' + credential, 'Content-Type': binary ? 'audio/wav' : 'application/json', ...extra }, body: body === undefined ? undefined : binary ? new Uint8Array(body as Buffer) : JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  return { status: response.status, data: await response.json() };
}
try {
  const seed = randomUUID();
  const auth = await call('/auth/register', 'POST', { email: 'session-' + seed + '@example.test', password: 'test-password-' + seed });
  token = auth.data.accessToken;
  const child = await call('/children', 'POST', { nickname: 'synthetic-session-test', ageBand: '4-6' });
  childId = child.data.id;
  const consent = await call('/children/' + childId + '/consent', 'PUT', { granted: true, version: 'audio-practice-v1' });
  const exercise = (await call('/exercises')).data[0];
  const session = SessionResponse.parse((await call('/sessions', 'POST', { childId, exerciseId: exercise.id })).data);
  const completed = await call('/sessions/' + session.id + '/completion', 'PUT');
  assert.equal(completed.status, 200);
  assert.equal(SessionResponse.parse(completed.data).state, 'COMPLETED');
  assert.ok(completed.data.completedAt);
  const replay = await call('/sessions/' + session.id + '/completion', 'PUT');
  assert.equal(replay.data.completedAt, completed.data.completedAt);
  assert.equal((await call('/sessions/' + session.id)).data.state, 'COMPLETED');
  assert.equal((await call('/attempts', 'POST', { sessionId: session.id }, { 'Idempotency-Key': randomUUID() })).data.code, 'SESSION_CLOSED');
  checks.push('finish-read-replay-and-closed-reservation');
  const pendingSession = SessionResponse.parse((await call('/sessions', 'POST', { childId, exerciseId: exercise.id })).data);
  const key = randomUUID();
  const reserved = await call('/attempts', 'POST', { sessionId: pendingSession.id }, { 'Idempotency-Key': key });
  assert.equal((await call('/sessions/' + pendingSession.id + '/completion', 'PUT')).data.code, 'SESSION_BUSY');
  const cancelled = await call('/sessions/' + pendingSession.id + '/cancellation', 'PUT');
  assert.equal(cancelled.status, 200);
  assert.equal(SessionResponse.parse(cancelled.data).state, 'CANCELLED');
  assert.equal((await call('/attempts/' + reserved.data.attemptId)).data.jobStatus, 'CANCELLED');
  assert.equal((await call('/attempts', 'POST', { sessionId: pendingSession.id }, { 'Idempotency-Key': key })).data.attemptId, reserved.data.attemptId);
  const outsider = await call('/auth/register', 'POST', { email: 'outside-' + seed + '@example.test', password: 'test-password-' + seed });
  assert.equal((await call('/sessions/' + pendingSession.id, 'GET', undefined, {}, outsider.data.accessToken)).status, 404);
  assert.equal((await call('/sessions/' + pendingSession.id + '/cancellation', 'PUT', undefined, {}, outsider.data.accessToken)).status, 404);
  checks.push('busy-finish-cancel-pending-replay-ownership');
  const bytes = await readFile('.cache/fixtures/jfk.wav');
  const fakeSpeech = SpeechResponse.parse({ schemaVersion: 1, transcript: exercise.acceptedAnswers[0], recognitionConfidence: null, confidenceKind: null, quality: { durationSeconds: 4, rms: 0.1, clippingRatio: 0, speechDetected: true, code: 'OK' }, provenance: { provider: 'fake-session-test', model: 'fake', revision: 'test-only', engine: 'fake', preprocessingVersion: 'fake', language: 'vi', promptUsed: false }, latencyMs: 0, rawSignals: {} });
  const newSession = async () => SessionResponse.parse((await call('/sessions', 'POST', { childId, exerciseId: exercise.id })).data);
  async function processing(sessionId: string) {
    const attempt = await call('/attempts', 'POST', { sessionId }, { 'Idempotency-Key': randomUUID() });
    assert.equal(attempt.status, 201);
    assert.equal((await call('/attempts/' + attempt.data.attemptId + '/audio', 'PUT', bytes)).status, 200);
    const claimed = await platform.claim({ schemaVersion: 1, attemptId: attempt.data.attemptId, childId, dataEpoch: consent.data.dataEpoch, correlationId: randomUUID() });
    assert.ok(claimed?.leaseToken);
    return claimed;
  }
  const preserveSession = await newSession();
  const preserved = await processing(preserveSession.id);
  assert.equal(await platform.finalize(preserved.id, preserved.leaseToken!, fakeSpeech), true);
  const late = await processing(preserveSession.id);
  assert.equal((await call('/sessions/' + preserveSession.id + '/cancellation', 'PUT')).data.state, 'CANCELLED');
  assert.equal(await platform.finalize(late.id, late.leaseToken!, fakeSpeech), false);
  assert.equal((await call('/attempts/' + preserved.id)).data.jobStatus, 'COMPLETED');
  assert.equal((await call('/attempts/' + late.id)).data.evaluation, null);
  checks.push('cancel-preserves-completed-and-fences-late-worker-fake-provider');
  const expiredSession = await newSession();
  const expiring = await processing(expiredSession.id);
  await platform.db.practiceSession.update({ where: { id: expiredSession.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  assert.equal(await platform.finalize(expiring.id, expiring.leaseToken!, fakeSpeech), false);
  assert.equal((await call('/sessions/' + expiredSession.id)).data.state, 'EXPIRED');
  assert.equal((await call('/attempts/' + expiring.id)).data.jobStatus, 'EXPIRED');
  assert.equal((await call('/attempts', 'POST', { sessionId: expiredSession.id }, { 'Idempotency-Key': randomUUID() })).data.code, 'SESSION_CLOSED');
  checks.push('persisted-expiry-fences-late-worker-synthetic-db-clock-fixture');
  const quotaSession = await newSession();
  for (let index = 0; index < exercise.maxAttempts; index++) {
    const completedAttempt = await processing(quotaSession.id);
    assert.equal(await platform.finalize(completedAttempt.id, completedAttempt.leaseToken!, fakeSpeech), true);
  }
  assert.equal((await call('/sessions/' + quotaSession.id)).data.state, 'COMPLETED');
  assert.equal((await call('/attempts', 'POST', { sessionId: quotaSession.id }, { 'Idempotency-Key': randomUUID() })).data.code, 'SESSION_CLOSED');
  checks.push('eligible-quota-closes-session-fake-provider-not-child-accuracy');
  const reservedSession = await newSession();
  for (let index = 0; index < exercise.maxAttempts; index++) assert.equal((await call('/attempts', 'POST', { sessionId: reservedSession.id }, { 'Idempotency-Key': randomUUID() })).status, 201);
  assert.equal((await call('/attempts', 'POST', { sessionId: reservedSession.id }, { 'Idempotency-Key': randomUUID() })).data.code, 'ATTEMPTS_EXHAUSTED');
  assert.equal((await call('/sessions/' + reservedSession.id)).data.state, 'ACTIVE');
  await call('/sessions/' + reservedSession.id + '/cancellation', 'PUT');
  checks.push('pending-reservations-block-extra-slot-without-premature-completion');
  const technicalSession = await newSession();
  for (let index = 0; index < 20; index++) {
    const rejected = await processing(technicalSession.id);
    assert.equal(await platform.rejectInvalidAudio(rejected.id, rejected.leaseToken!), true);
  }
  assert.equal((await call('/sessions/' + technicalSession.id)).data.state, 'COMPLETED');
  const progress = (await call('/children/' + childId + '/progress')).data;
  assert.equal(progress.eligibleObservations, exercise.maxAttempts + 1);
  assert.equal(progress.targetMatchRate, null);
  checks.push('twenty-technical-attempts-close-without-counting-as-child-failure');
  await writeFile('docs/evidence/session-lifecycle.json', JSON.stringify({ at: new Date().toISOString(), status: 'PASS', profile: 'real HTTP/PostgreSQL, synthetic profiles, no ASR evidence', checks }, null, 2));
  console.log('Session lifecycle PASS: ' + checks.join(', '));
} finally {
  try { if (childId && token) await call('/children/' + childId, 'DELETE'); }
  finally { await platform.close(); }
}
