import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { Platform } from '../apps/api/src/platform.js';
import { PracticePlanResponse, RecommendationResponse, SpeechResponse } from '@speakup/contracts';

const platform = new Platform();
const base = process.env.TEST_API_URL ?? 'http://127.0.0.1:4000/v1';
const checks: string[] = [];
const exerciseIds: string[] = [];
let childId = '';
let guardianToken = '';
async function call(path: string, token: string, method = 'GET', body?: unknown) {
  const binary = Buffer.isBuffer(body);
  const response = await fetch(base + path, { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': binary ? 'audio/wav' : 'application/json', 'Idempotency-Key': randomUUID() }, body: body === undefined ? undefined : binary ? new Uint8Array(body) : JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  return { status: response.status, data: await response.json(), cache: response.headers.get('Cache-Control') };
}
try {
  const seed = randomUUID();
  const guardian = await call('/auth/register', '', 'POST', { email: 'plan-parent-' + seed + '@example.test', password: 'test-password-' + seed });
  const outsider = await call('/auth/register', '', 'POST', { email: 'plan-outsider-' + seed + '@example.test', password: 'test-password-' + seed });
  const specialist = await call('/auth/register', '', 'POST', { email: 'plan-specialist-' + seed + '@example.test', password: 'test-password-' + seed });
  assert.equal(guardian.status, 201); assert.equal(outsider.status, 201); assert.equal(specialist.status, 201);
  guardianToken = guardian.data.accessToken;
  await platform.db.user.update({ where: { id: specialist.data.userId }, data: { role: 'SPECIALIST' } });
  const child = await call('/children', guardianToken, 'POST', { nickname: 'Bé An Mẫu', ageBand: '4-6' });
  assert.equal(child.status, 201); childId = child.data.id;
  const path = '/children/' + childId;
  assert.equal((await call(path + '/recommendations', '')).status, 401);
  assert.equal((await call(path + '/recommendations', guardianToken)).data.code, 'CONSENT_REQUIRED');
  assert.equal((await call(path + '/plan', outsider.data.accessToken)).status, 404);
  assert.equal((await call(path + '/recommendations', specialist.data.accessToken)).status, 404);
  const grant = await call(path + '/consent', guardianToken, 'PUT', { granted: true, version: 'audio-practice-v1' });
  const epoch = grant.data.dataEpoch;
  checks.push('anonymous-outsider-unassigned-and-no-consent-denied');

  for (const extra of [{}, {}, { ageBands: ['7-8'] }, { approved: false }, { enabled: false }, { promptImage: null }]) {
    const exercise = await platform.db.exercise.create({ data: { title: 'Synthetic plan fixture', targetText: 'con mèo', acceptedAnswers: ['con mèo'], contentUnit: 'PHRASE', interactionMode: 'PICTURE_NAMING', approved: true, promptImage: '/cat.svg', ...extra } });
    exerciseIds.push(exercise.id);
  }
  const cold = await call(path + '/recommendations', guardianToken);
  assert.equal(cold.status, 200); assert.equal(cold.cache, 'no-store');
  const recommendations = RecommendationResponse.parse(cold.data);
  assert.ok(recommendations.items.filter(item => exerciseIds.includes(item.exercise.id)).every(item => item.reasonCode === 'COLD_START'));
  assert.ok(exerciseIds.slice(0, 2).every(id => recommendations.items.some(item => item.exercise.id === id)));
  assert.ok(exerciseIds.slice(2).every(id => !recommendations.items.some(item => item.exercise.id === id)));
  assert.equal((await call(path + '/recommendations?interactionMode=LISTEN_REPEAT', guardianToken)).data.items.length, 0);
  assert.equal((await call(path + '/recommendations?interactionMode=unknown', guardianToken)).status, 400);
  checks.push('cold-start-age-media-approval-mode-and-no-store');

  const input = { dataEpoch: epoch, exerciseIds: [exerciseIds[1], exerciseIds[0]], pinnedExerciseId: null, reason: 'Synthetic ordered practice plan.' };
  assert.equal((await call(path + '/plan/revisions/1', outsider.data.accessToken, 'PUT', input)).status, 404);
  const first = await call(path + '/plan/revisions/1', guardianToken, 'PUT', input);
  assert.equal(first.status, 200); PracticePlanResponse.parse(first.data);
  const replay = await call(path + '/plan/revisions/1', guardianToken, 'PUT', input);
  assert.deepEqual(replay.data, first.data);
  assert.equal((await call(path + '/recommendations', guardianToken)).data.items[0].exercise.id, exerciseIds[1]);
  assert.equal((await call(path + '/plan/revisions/1', guardianToken, 'PUT', { ...input, reason: 'Different synthetic reason.' })).data.code, 'PLAN_CONFLICT');
  assert.equal((await call(path + '/plan/revisions/2', guardianToken, 'PUT', { ...input, actorId: outsider.data.userId })).status, 400);
  assert.equal((await call(path + '/plan/revisions/2', guardianToken, 'PUT', { ...input, pinnedExerciseId: randomUUID() })).status, 400);
  checks.push('ordered-plan-idempotent-replay-actor-and-pin-validation');

  const assignment = path + '/assignments/' + specialist.data.userId;
  assert.equal((await call(assignment, guardianToken, 'PUT', { active: true })).status, 200);
  const pinned = { ...input, pinnedExerciseId: exerciseIds[0], reason: 'Synthetic specialist pinned exercise.' };
  const second = await call(path + '/plan/revisions/2', specialist.data.accessToken, 'PUT', pinned);
  assert.equal(second.status, 200); assert.equal(second.data.revisions[1].actorId, specialist.data.userId);
  const recommendation = RecommendationResponse.parse((await call(path + '/recommendations', specialist.data.accessToken)).data);
  assert.equal(recommendation.items[0].exercise.id, exerciseIds[0]); assert.equal(recommendation.items[0].reasonCode, 'PINNED');
  const race = await Promise.all([call(path + '/plan/revisions/3', guardianToken, 'PUT', input), call(path + '/plan/revisions/3', specialist.data.accessToken, 'PUT', pinned)]);
  assert.deepEqual(race.map(result => result.status).sort(), [200, 409]);
  assert.equal((await call(path + '/plan', guardianToken)).data.revisions.length, 3);
  checks.push('specialist-pin-audit-and-concurrent-revision-conflict');

  await call(assignment, guardianToken, 'PUT', { active: false });
  assert.equal((await call(path + '/plan', specialist.data.accessToken)).status, 404);
  assert.equal((await call(path + '/plan/revisions/4', specialist.data.accessToken, 'PUT', input)).status, 404);
  assert.equal((await call(path + '/recommendations', specialist.data.accessToken)).status, 404);
  await call(assignment, guardianToken, 'PUT', { active: true });
  checks.push('unassignment-fences-plan-reads-writes-and-recommendations');

  for (const id of exerciseIds.slice(2)) {
    assert.equal((await call(path + '/plan/revisions/4', guardianToken, 'PUT', { ...input, exerciseIds: [id] })).data.code, 'EXERCISE_UNAVAILABLE');
    assert.equal((await call('/sessions', guardianToken, 'POST', { childId, exerciseId: id })).data.code, 'EXERCISE_UNAVAILABLE');
  }
  await platform.db.exercise.update({ where: { id: exerciseIds[0] }, data: { enabled: false } });
  assert.ok(!(await call(path + '/recommendations', guardianToken)).data.items.some((item: { exercise: { id: string } }) => item.exercise.id === exerciseIds[0]));
  await platform.db.exercise.update({ where: { id: exerciseIds[0] }, data: { enabled: true } });
  assert.equal((await call(path + '/plan/revisions/4', guardianToken, 'PUT', input)).status, 200);
  checks.push('unavailable-content-cannot-be-pinned-started-or-restored-by-stale-plan');

  const attemptIds: string[] = [];
  for (let index = 0; index < 2; index++) {
    const session = await call('/sessions', guardianToken, 'POST', { childId, exerciseId: exerciseIds[0] });
    const reserved = await call('/attempts', guardianToken, 'POST', { sessionId: session.data.id });
    const attemptId = reserved.data.attemptId; attemptIds.push(attemptId);
    const audio = Buffer.alloc(32044);
    audio.write('RIFF'); audio.writeUInt32LE(32036, 4); audio.write('WAVEfmt ', 8); audio.writeUInt32LE(16, 16); audio.writeUInt16LE(1, 20); audio.writeUInt16LE(1, 22); audio.writeUInt32LE(16000, 24); audio.writeUInt32LE(32000, 28); audio.writeUInt16LE(2, 32); audio.writeUInt16LE(16, 34); audio.write('data', 36); audio.writeUInt32LE(32000, 40);
    assert.equal((await call('/attempts/' + attemptId + '/audio', guardianToken, 'PUT', audio)).status, 200);
    const claimed = await platform.claim({ schemaVersion: 1, attemptId, childId, dataEpoch: epoch, correlationId: randomUUID() });
    assert.ok(claimed?.leaseToken);
    const speech = SpeechResponse.parse({ schemaVersion: 1, transcript: 'synthetic fixture', recognitionConfidence: null, confidenceKind: null, quality: { code: 'OK', speechDetected: true, durationSeconds: 1, rms: 0.1, clippingRatio: 0 }, provenance: { provider: 'fake-plan-test', model: 'fake', revision: 'test', engine: 'fake', preprocessingVersion: 'test', language: 'vi', promptUsed: false }, latencyMs: 0, rawSignals: {} });
    assert.equal(await platform.finalize(attemptId, claimed.leaseToken, speech), true);
    assert.equal((await call('/attempts/' + attemptId + '/reviews/1', specialist.data.accessToken, 'PUT', { decision: 'NOT_MATCHED', reason: 'Synthetic review fixture only.' })).status, 200);
  }
  const again = RecommendationResponse.parse((await call(path + '/recommendations', guardianToken)).data);
  assert.equal(again.items[0].exercise.id, exerciseIds[0]); assert.equal(again.items[0].reasonCode, 'PRACTICE_AGAIN'); assert.equal(again.items[0].notMatchedObservations, 2);
  assert.equal((await call('/attempts/' + attemptIds[1] + '/reviews/2', specialist.data.accessToken, 'PUT', { decision: 'TARGET_MATCHED', reason: 'Synthetic revised fixture only.' })).status, 200);
  const revised = RecommendationResponse.parse((await call(path + '/recommendations', guardianToken)).data).items.find(item => item.exercise.id === exerciseIds[0]);
  assert.equal(revised?.eligibleObservations, 2); assert.equal(revised?.notMatchedObservations, 1); assert.equal(revised?.reasonCode, 'PLAN');
  checks.push('real-upload-db-effective-review-changes-ranking-without-double-count');

  const revoked = await Promise.all([call(path + '/consent', guardianToken, 'PUT', { granted: false, version: 'audio-practice-v1' }), call(path + '/plan/revisions/5', guardianToken, 'PUT', input)]);
  assert.equal(revoked[0].status, 200); assert.ok([200, 409].includes(revoked[1].status));
  assert.equal((await call(path + '/plan', guardianToken)).data.code, 'CONSENT_REQUIRED');
  assert.equal(await platform.db.practicePlanRevision.count({ where: { childId } }), 0);
  await call(path + '/consent', guardianToken, 'PUT', { granted: true, version: 'audio-practice-v1' });
  assert.equal((await call(path + '/plan/revisions/1', guardianToken, 'PUT', input)).data.code, 'CONSENT_REQUIRED');
  assert.equal((await call(path + '/plan', guardianToken)).data.revisions.length, 0);
  assert.ok((await call(path + '/recommendations', guardianToken)).data.items.every((item: { eligibleObservations: number }) => item.eligibleObservations === 0));
  assert.equal((await call(path + '/plan', specialist.data.accessToken)).status, 404);
  checks.push('revoke-race-purges-plan-and-regrant-rejects-old-epoch-and-observations');
  await call(path, guardianToken, 'DELETE');
  assert.equal((await call(path + '/recommendations', guardianToken)).status, 404);
  assert.equal((await call(path + '/plan/revisions/1', guardianToken, 'PUT', { ...input, dataEpoch: epoch + 2 })).status, 404);
  checks.push('deleted-profile-fences-read-and-write');
  await writeFile('docs/evidence/recommendations.json', JSON.stringify({ at: new Date().toISOString(), timeZone: 'Asia/Ho_Chi_Minh', status: 'PASS', checks, data: 'synthetic profiles and generated silent WAV only', provider: 'FAKE_PROVIDER_NO_ACCURACY_EVIDENCE', transport: 'real HTTP PostgreSQL private S3', childBenchmark: 'NOT_VERIFIED', independentReview: false }, null, 2));
  console.log('Recommendation HTTP scenarios PASS: ' + checks.length);
} catch (error) {
  await writeFile('docs/evidence/recommendations.json', JSON.stringify({ at: new Date().toISOString(), status: 'FAIL', checks, errorType: error instanceof Error ? error.name : 'UNKNOWN' }, null, 2));
  console.error('RECOMMENDATION_SMOKE_FAILED_AFTER_' + checks.length); process.exitCode = 1;
} finally {
  if (childId && guardianToken) await call('/children/' + childId, guardianToken, 'DELETE').catch(() => undefined);
  if (exerciseIds.length) await platform.db.exercise.updateMany({ where: { id: { in: exerciseIds } }, data: { enabled: false } });
  await platform.close();
}
