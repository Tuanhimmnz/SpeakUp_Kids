import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { AttemptResponse, AuthResponse, ChildResponse, ConsentResponse, CreateAttemptResponse, Exercise, HealthResponse, ProgressResponse, SessionResponse } from '@speakup/contracts';

const url = 'http://127.0.0.1:4000/v1';
const started = new Date().toISOString();
async function call(path: string, token: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}) {
  const binary = body instanceof Buffer;
  const response = await fetch(url + path, { method, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body === undefined || binary ? {} : { 'Content-Type': 'application/json' }), ...headers }, body: body === undefined ? undefined : binary ? new Uint8Array(body as Buffer) : JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  return { status: response.status, data: await response.json() };
}
try {
  const health = await call('/health', ''); assert.equal(health.status, 200); HealthResponse.parse(health.data);
  const runId = randomUUID();
  const auth = await call('/auth/register', '', 'POST', { email: 'smoke-' + runId + '@example.test', password: 'test-only-password-' + runId });
  const other = await call('/auth/register', '', 'POST', { email: 'other-' + runId + '@example.test', password: 'test-only-password-' + runId });
  assert.equal(auth.status, 201);
  AuthResponse.parse(auth.data); AuthResponse.parse(other.data);
  const token = auth.data.accessToken as string;
  const child = await call('/children', token, 'POST', { nickname: 'adult-smoke-not-child', ageBand: '4-6' });
  ChildResponse.parse(child.data);
  const exercise = (await call('/exercises', token)).data[0];
  Exercise.parse(exercise);
  const missing = await call('/sessions', token, 'POST', { childId: child.data.id, exerciseId: exercise.id });
  assert.equal(missing.data.code, 'CONSENT_REQUIRED');
  assert.equal((await call('/children/' + child.data.id + '/consent', other.data.accessToken, 'PUT', { granted: true, version: 'audio-practice-v1' })).status, 404);
  ConsentResponse.parse((await call('/children/' + child.data.id + '/consent', token, 'PUT', { granted: true, version: 'audio-practice-v1' })).data);
  const session = await call('/sessions', token, 'POST', { childId: child.data.id, exerciseId: exercise.id });
  SessionResponse.parse(session.data);
  const key = randomUUID();
  const created = await call('/attempts', token, 'POST', { sessionId: session.data.id }, { 'Idempotency-Key': key });
  CreateAttemptResponse.parse(created.data);
  const replay = await call('/attempts', token, 'POST', { sessionId: session.data.id }, { 'Idempotency-Key': key });
  assert.equal(created.data.attemptId, replay.data.attemptId);
  const bytes = await readFile('.cache/fixtures/jfk.wav');
  const uploaded = await call('/attempts/' + created.data.attemptId + '/audio', token, 'PUT', bytes, { 'Content-Type': 'audio/wav' });
  assert.equal(uploaded.status, 200);
  let result = uploaded.data;
  for (let iteration = 0; iteration < 90 && !['COMPLETED', 'REJECTED', 'FAILED', 'TIMED_OUT'].includes(result.jobStatus); iteration++) {
    await new Promise(resolve => setTimeout(resolve, 1000));
    result = (await call('/attempts/' + created.data.attemptId, token)).data;
  }
  assert.equal(result.jobStatus, 'COMPLETED');
  AttemptResponse.parse(result);
  assert.equal(result.speech.provenance.provider, 'faster-whisper');
  assert.equal(result.speech.provenance.promptUsed, false);
  const initialProgress = (await call('/children/' + child.data.id + '/progress', token)).data;
  ProgressResponse.parse(initialProgress);
  await call('/attempts/' + created.data.attemptId + '/audio', token, 'PUT', bytes, { 'Content-Type': 'audio/wav' });
  assert.equal((await call('/children/' + child.data.id + '/progress', token)).data.observedAttempts, initialProgress.observedAttempts);
  await call('/children/' + child.data.id + '/consent', token, 'PUT', { granted: false, version: 'audio-practice-v1' });
  assert.equal((await call('/attempts/' + created.data.attemptId, token)).data.code, 'CONSENT_REQUIRED');
  await call('/children/' + child.data.id, token, 'DELETE');
  await writeFile('docs/evidence/live-integration.json', JSON.stringify({ started, status: 'PASS', profile: 'Windows portable real PostgreSQL/Redis/S3Proxy; not Docker runtime validation', source: 'upstream adult English smoke, not child benchmark', checks: ['missing consent', 'parent scope', 'idempotent create/upload', 'real Redis/model/PostgreSQL', 'revoke read denial', 'canonical wire response schemas'], model: result.speech.provenance, limits: ['not browser microphone/device evidence; separate web-audio.json', 'not Vietnamese accuracy', 'privacy race/purge proof recorded separately in privacy-races.json'] }, null, 2));
  console.log('Actual integration checks passed in recorded scope.');
} catch (error) {
  const unavailable = error instanceof TypeError && error.message === 'fetch failed';
  await writeFile('docs/evidence/live-integration.json', JSON.stringify({ started, status: unavailable ? 'BLOCKED_ENVIRONMENT' : 'FAIL', reason: unavailable ? 'Local API/services not reachable' : (error as Error).message, noFakeSubstitute: true }, null, 2));
  console.error(unavailable ? 'BLOCKED: local services/API unavailable, no live-gate PASS.' : 'Live check failed, inspect evidence.');
  process.exitCode = 1;
}
