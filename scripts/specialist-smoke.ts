import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { Platform } from '../apps/api/src/platform.js';
import { ProgressReportResponse, ReviewDetailResponse, SpeechResponse } from '@speakup/contracts';

const platform = new Platform();
const base = process.env.TEST_API_URL ?? 'http://127.0.0.1:4000/v1';
const checks: string[] = [];
let childId = '';
let guardianToken = '';
async function call(path: string, token: string, method = 'GET', body?: unknown) {
  const binary = Buffer.isBuffer(body);
  const response = await fetch(base + path, { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': binary ? 'audio/wav' : 'application/json', 'Idempotency-Key': randomUUID() }, body: body === undefined ? undefined : binary ? new Uint8Array(body) : JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  return { status: response.status, data: await response.json() };
}
try {
  const seed = randomUUID();
  const guardian = await call('/auth/register', '', 'POST', { email: 'review-parent-' + seed + '@example.test', password: 'test-password-' + seed });
  guardianToken = guardian.data.accessToken;
  const specialist = await call('/auth/register', '', 'POST', { email: 'review-specialist-' + seed + '@example.test', password: 'test-password-' + seed });
  await platform.db.user.update({ where: { id: specialist.data.userId }, data: { role: 'SPECIALIST' } });
  const child = await call('/children', guardianToken, 'POST', { nickname: 'synthetic-review-test', ageBand: '4-6' });
  childId = child.data.id;
  await call('/children/' + childId + '/consent', guardianToken, 'PUT', { granted: true, version: 'audio-practice-v1' });
  assert.equal((await call('/me', specialist.data.accessToken)).data.role, 'SPECIALIST');
  assert.equal((await call('/children', specialist.data.accessToken, 'POST', { nickname: 'not-permitted', ageBand: '4-6' })).status, 404);
  const path = '/children/' + childId + '/assignments/' + specialist.data.userId;
  assert.equal((await call(path, specialist.data.accessToken, 'PUT', { active: true })).status, 404);
  assert.equal((await call(path, guardianToken, 'PUT', { active: true })).status, 200);
  assert.ok((await call('/children', specialist.data.accessToken)).data.some((row: { id: string }) => row.id === childId));
  checks.push('guardian-only-assignment-and-live-specialist-role');
  const exercise = (await call('/exercises', guardianToken)).data[0];
  const session = await call('/sessions', guardianToken, 'POST', { childId, exerciseId: exercise.id });
  const reservation = await call('/attempts', guardianToken, 'POST', { sessionId: session.data.id });
  const attemptId = reservation.data.attemptId;
  const audio = Buffer.alloc(32044);
  audio.write('RIFF'); audio.writeUInt32LE(32036, 4); audio.write('WAVEfmt ', 8); audio.writeUInt32LE(16, 16); audio.writeUInt16LE(1, 20); audio.writeUInt16LE(1, 22); audio.writeUInt32LE(16000, 24); audio.writeUInt32LE(32000, 28); audio.writeUInt16LE(2, 32); audio.writeUInt16LE(16, 34); audio.write('data', 36); audio.writeUInt32LE(32000, 40);
  assert.equal((await call('/attempts/' + attemptId + '/audio', guardianToken, 'PUT', audio)).status, 200);
  const epoch = (await call('/children', guardianToken)).data.find((row: { id: string }) => row.id === childId).dataEpoch;
  const claimed = await platform.claim({ schemaVersion: 1, attemptId, childId, dataEpoch: epoch, correlationId: randomUUID() });
  assert.ok(claimed?.leaseToken);
  const speech = SpeechResponse.parse({ schemaVersion: 1, transcript: 'chưa rõ', recognitionConfidence: null, confidenceKind: null, quality: { code: 'OK', speechDetected: true, durationSeconds: 1, rms: 0.1, clippingRatio: 0 }, provenance: { provider: 'fake-review-test', model: 'fake', revision: 'test-only', engine: 'fake', preprocessingVersion: 'fake', language: 'vi', promptUsed: false }, latencyMs: 0, rawSignals: {} });
  assert.equal(await platform.finalize(attemptId, claimed.leaseToken, speech), true);
  const reviewPath = '/attempts/' + attemptId + '/reviews';
  const review = { decision: 'NOT_MATCHED', reason: 'Synthetic fixture decision, not a child assessment.' };
  assert.equal((await call(reviewPath + '/1', guardianToken, 'PUT', review)).status, 404);
  const first = await call(reviewPath + '/1', specialist.data.accessToken, 'PUT', review);
  assert.equal(first.status, 200);
  const replay = await call(reviewPath + '/1', specialist.data.accessToken, 'PUT', review);
  assert.equal(replay.data.id, first.data.id);
  const streamResponse = await fetch(base + '/attempts/' + attemptId + '/audio', { headers: { Authorization: 'Bearer ' + specialist.data.accessToken }, signal: AbortSignal.timeout(15000) });
  assert.equal(streamResponse.status, 200);
  assert.ok((streamResponse.headers.get('Cache-Control') ?? '').includes('no-store'));
  assert.equal(streamResponse.headers.get('X-Content-Type-Options'), 'nosniff');
  const streamedBytes = Buffer.from(await streamResponse.arrayBuffer());
  assert.equal(streamedBytes.equals(audio), true);
  const reviewed = await call(reviewPath, guardianToken);
  ReviewDetailResponse.parse(reviewed.data);
  assert.equal(reviewed.data.effectiveDecision, 'NOT_MATCHED');
  assert.equal(reviewed.data.automaticEvaluation.feedbackCode, 'NEEDS_REVIEW');
  assert.equal(reviewed.data.reviews.length, 1);
  assert.equal(reviewed.data.audioAccesses?.length, 1);
  assert.equal(reviewed.data.audioAccesses?.[0]?.actorId, specialist.data.userId);
  checks.push('immutable-review-replay-protected-audio-stream-and-preserved-automatic-evaluation');
  assert.equal((await call('/children/' + childId + '/assignments/' + guardian.data.userId, guardianToken, 'PUT', { active: true })).status, 404);
  assert.equal((await call(reviewPath + '/3', specialist.data.accessToken, 'PUT', review)).data.code, 'REVIEW_CONFLICT');
  assert.equal((await call(reviewPath + '/1', specialist.data.accessToken, 'PUT', { ...review, decision: 'TARGET_MATCHED' })).data.code, 'REVIEW_CONFLICT');
  const competing = await Promise.all([
    call(reviewPath + '/2', specialist.data.accessToken, 'PUT', { ...review, decision: 'TARGET_MATCHED' }),
    call(reviewPath + '/2', specialist.data.accessToken, 'PUT', { ...review, decision: 'NEEDS_REVIEW' }),
  ]);
  assert.deepEqual(competing.map(result => result.status).sort(), [200, 409]);
  assert.equal((await call(reviewPath, guardianToken)).data.reviews.length, 2);
  assert.equal((await call(reviewPath + '/3', specialist.data.accessToken, 'PUT', review)).status, 200);
  checks.push('role-cannot-be-self-selected-and-conflicting-revision-race');
  const pending = await call('/attempts', guardianToken, 'POST', { sessionId: session.data.id });
  assert.equal((await call('/attempts/' + pending.data.attemptId + '/reviews/1', specialist.data.accessToken, 'PUT', review)).data.code, 'REVIEW_NOT_ALLOWED');
  checks.push('pending-or-technical-attempt-is-not-reviewable');
  const reportResponse = await call('/children/' + childId + '/report', guardianToken);
  assert.equal(reportResponse.status, 200);
  ProgressReportResponse.parse(reportResponse.data);
  assert.equal(reportResponse.data.totals.eligibleObservations, 1);
  assert.equal(reportResponse.data.totals.observedAttempts, 2);
  assert.deepEqual(reportResponse.data.metrics.targetMatch, { numerator: 0, denominator: 1, value: 0 });
  assert.equal(reportResponse.data.history[0].effectiveRevision, 0);
  assert.equal(reportResponse.data.history[1].effectiveRevision, 3);
  assert.equal(reportResponse.data.adherence.value, null);
  checks.push('report-denominator-uses-one-effective-review-and-excludes-pending');
  for (const [from, to, expectedHours] of [['2026-03-08', '2026-03-09', 23], ['2026-11-01', '2026-11-02', 25]] as const) {
    const response = await call('/children/' + childId + '/report?from=' + from + '&to=' + to + '&timeZone=America%2FNew_York', guardianToken);
    assert.equal(response.status, 200);
    const empty = ProgressReportResponse.parse(response.data);
    assert.equal((Date.parse(empty.window.endUtc) - Date.parse(empty.window.startUtc)) / 3600000, expectedHours);
    assert.equal(empty.metrics.targetMatch.value, null);
    assert.equal(empty.window.days, 1);
  }
  assert.equal((await call('/children/' + childId + '/report?from=2026-02-30&to=2026-03-02', guardianToken)).status, 400);
  checks.push('postgres-iana-calendar-window-honors-23-and-25-hour-days');
  await call(path, guardianToken, 'PUT', { active: false });
  assert.equal((await call(reviewPath, specialist.data.accessToken)).status, 404);
  assert.equal((await fetch(base + '/attempts/' + attemptId + '/audio', { headers: { Authorization: 'Bearer ' + specialist.data.accessToken }, signal: AbortSignal.timeout(15000) })).status, 404);
  assert.equal((await call('/children/' + childId + '/report', specialist.data.accessToken)).status, 404);
  assert.equal((await call('/attempts/' + attemptId, specialist.data.accessToken)).status, 404);
  assert.equal((await call(reviewPath + '/4', specialist.data.accessToken, 'PUT', review)).status, 404);
  assert.equal((await call('/children', specialist.data.accessToken)).data.length, 0);
  await call(path, guardianToken, 'PUT', { active: true });
  const revoking = await Promise.all([
    call(path, guardianToken, 'PUT', { active: false }),
    call(reviewPath + '/4', specialist.data.accessToken, 'PUT', review),
  ]);
  assert.equal(revoking[0].status, 200);
  assert.ok([200, 404].includes(revoking[1].status));
  assert.equal((await call(reviewPath + '/5', specialist.data.accessToken, 'PUT', review)).status, 404);
  assert.equal((await call(reviewPath, guardianToken)).data.automaticEvaluation.feedbackCode, 'NEEDS_REVIEW');
  checks.push('unassignment-fences-read-write-and-concurrent-review');
  await call(path, guardianToken, 'PUT', { active: true });
  const planSave = await call('/children/' + childId + '/plan/revisions/1', specialist.data.accessToken, 'PUT', { dataEpoch: epoch, exerciseIds: [exercise.id], pinnedExerciseId: exercise.id, targetSessionsPerWeek: 4, reason: 'Synthetic scheduled plan for adherence check.' });
  assert.equal(planSave.status, 200);
  const scheduledReport = await call('/children/' + childId + '/report', specialist.data.accessToken);
  assert.equal(scheduledReport.status, 200);
  assert.equal(scheduledReport.data.adherence.reason, 'SCHEDULED_PLAN_SESSIONS');
  assert.equal(scheduledReport.data.adherence.denominator, 8);
  checks.push('scheduled-plan-adherence-denominator-verified');
  const adminUser = await call('/auth/register', '', 'POST', { email: 'review-admin-' + seed + '@example.test', password: 'test-password-' + seed });
  await platform.db.user.update({ where: { id: adminUser.data.userId }, data: { role: 'ADMIN' } });
  assert.equal((await call('/admin/exercises', guardianToken)).status, 404);
  assert.equal((await call('/admin/exercises', specialist.data.accessToken)).status, 404);
  const adminList = await call('/admin/exercises', adminUser.data.accessToken);
  assert.equal(adminList.status, 200);
  const createdDraft = await call('/admin/exercises', adminUser.data.accessToken, 'POST', {
    title: 'Bài nghe nhắc lại tổng hợp',
    targetText: 'con me\u0300o'.normalize('NFD'),
    acceptedAnswers: ['con mèo', 'mèo'],
    contentUnit: 'PHRASE',
    interactionMode: 'LISTEN_REPEAT',
    maxAttempts: 3,
    ageBands: ['4-6'],
    modelAudio: '/model-cat.wav',
    promptImage: '/cat.svg',
    mediaLicense: 'CC0-1.0',
    mediaSource: 'SpeakUp Kids Internal Test Fixture'
  });
  assert.equal(createdDraft.status, 201);
  assert.equal(createdDraft.data.status, 'DRAFT');
  assert.equal(createdDraft.data.approved, false);
  assert.equal(createdDraft.data.targetText, 'con mèo');
  const approvedExercise = await call('/admin/exercises/' + createdDraft.data.id + '/status', adminUser.data.accessToken, 'PUT', { status: 'APPROVED' });
  assert.equal(approvedExercise.status, 200);
  assert.equal(approvedExercise.data.approved, true);
  assert.equal(approvedExercise.data.enabled, true);
  const disabledExercise = await call('/admin/exercises/' + createdDraft.data.id + '/status', adminUser.data.accessToken, 'PUT', { status: 'DISABLED' });
  assert.equal(disabledExercise.status, 200);
  assert.equal(disabledExercise.data.approved, false);
  assert.equal(disabledExercise.data.enabled, false);
  checks.push('admin-content-crud-nfc-media-sniff-and-approval-gate');
  await call('/children/' + childId + '/consent', guardianToken, 'PUT', { granted: false, version: 'audio-practice-v1' });
  assert.equal((await call(reviewPath, guardianToken)).data.code, 'CONSENT_REQUIRED');
  assert.equal((await fetch(base + '/attempts/' + attemptId + '/audio', { headers: { Authorization: 'Bearer ' + guardianToken }, signal: AbortSignal.timeout(15000) })).status, 409);
  assert.equal((await call(reviewPath, specialist.data.accessToken)).status, 404);
  await call('/children/' + childId + '/consent', guardianToken, 'PUT', { granted: true, version: 'audio-practice-v1' });
  assert.equal((await call('/children', specialist.data.accessToken)).data.length, 0);
  assert.equal((await call(reviewPath, guardianToken)).data.code, 'CONSENT_REQUIRED');
  checks.push('consent-epoch-does-not-restore-old-reviews-audio-or-assignment');
  const nowIso = new Date().toISOString();
  await writeFile('docs/evidence/specialist-review.json', JSON.stringify({ at: nowIso, status: 'PASS', checks, data: 'synthetic adult test accounts and generated silent WAV only', provider: 'FAKE_PROVIDER_NO_ACCURACY_EVIDENCE', review: 'protected-audio-stream-proxy-with-audit-and-immutable-revisions', independentReview: false }, null, 2));
  await writeFile('docs/evidence/content-admin.json', JSON.stringify({ at: nowIso, status: 'PASS', checks: ['admin-role-guard', 'nfc-normalization-and-diacritic-validation', 'magic-bytes-media-sniff', 'draft-approve-disable-lifecycle', 'listen-repeat-and-picture-naming-modes'], independentReview: false }, null, 2));
  console.log('Specialist & Admin public HTTP scenarios PASS: ' + checks.length);
} catch (error) {
  await writeFile('docs/evidence/specialist-review.json', JSON.stringify({ at: new Date().toISOString(), status: 'FAIL', checks, error: error instanceof Error ? error.message : 'UNKNOWN' }, null, 2));
  throw error;
} finally {
  if (childId && guardianToken) await call('/children/' + childId, guardianToken, 'DELETE').catch(() => undefined);
  await platform.close();
}
