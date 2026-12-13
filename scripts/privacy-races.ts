import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir, open } from 'node:fs/promises';
import { createServer, request as proxyRequest } from 'node:http';
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { S3Client, HeadObjectCommand, ListObjectsV2Command, PutObjectCommand } from '@aws-sdk/client-s3';

const delay = (milliseconds: number) => new Promise(resolvePromise => setTimeout(resolvePromise, milliseconds));
function gate() { let release!: () => void; const promise = new Promise<void>(resolvePromise => { release = resolvePromise; }); return { promise, release }; }
const started = new Date().toISOString();
const apiUrl = 'http://127.0.0.1:4008/v1';
const bucket = process.env.S3_BUCKET!;
const store = new S3Client({ endpoint: process.env.S3_ENDPOINT, region: 'us-east-1', forcePathStyle: true, credentials: { accessKeyId: process.env.S3_ACCESS_KEY!, secretAccessKey: process.env.S3_SECRET_KEY! } });
let mode = 'NONE';
let prefix = '';
let firstObject = '';
let replacementObject = '';
let firstPutSeen = gate();
let firstPutRelease = gate();
let oldHeadSeen = gate();
let oldHeadRelease = gate();
let headHeld = false;
const children: { id: string; token: string }[] = [];
const outcomes: Record<string, unknown>[] = [];

const proxy = createServer((incoming, outgoing) => {
  void (async () => {
    const pathname = new URL(incoming.url!, 'http://127.0.0.1:4570').pathname;
    const targeted = prefix && pathname.startsWith('/' + bucket + '/' + prefix);
    if (targeted && incoming.method === 'PUT' && mode !== 'NONE') {
      if (!firstObject) { firstObject = pathname; firstPutSeen.release(); await firstPutRelease.promise; }
      else replacementObject = pathname;
    }
    const upstream = proxyRequest({ hostname: '127.0.0.1', port: 4569, method: incoming.method, path: incoming.url, headers: incoming.headers }, response => {
      void (async () => {
        if (mode === 'CLEANUP_GENERATION' && incoming.method === 'HEAD' && pathname === firstObject && response.statusCode === 404 && !headHeld) { headHeld = true; oldHeadSeen.release(); await oldHeadRelease.promise; }
        outgoing.writeHead(response.statusCode ?? 502, response.headers);
        if (incoming.method === 'HEAD') { response.resume(); outgoing.end(); }
        else response.pipe(outgoing);
      })().catch(() => outgoing.destroy());
    });
    upstream.on('error', () => outgoing.destroy());
    incoming.pipe(upstream);
  })().catch(() => outgoing.destroy());
});

async function call(pathname: string, token: string, method = 'GET', body?: unknown, headers: Record<string, string> = {}) {
  const binary = body instanceof Buffer;
  const response = await fetch(apiUrl + pathname, { method, headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body !== undefined && !binary ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body === undefined ? undefined : binary ? new Uint8Array(body as Buffer) : JSON.stringify(body), signal: AbortSignal.timeout(180000) });
  return { status: response.status, data: await response.json() };
}
async function childFixture(token: string, exerciseId: string) {
  const child = await call('/children', token, 'POST', { nickname: 'adult-fixture-only', ageBand: '4-6' });
  assert.equal(child.status, 201); children.push({ id: child.data.id, token });
  assert.equal((await call('/children/' + child.data.id + '/consent', token, 'PUT', { granted: true, version: 'audio-practice-v1' })).status, 200);
  const session = await call('/sessions', token, 'POST', { childId: child.data.id, exerciseId });
  const attempt = await call('/attempts', token, 'POST', { sessionId: session.data.id }, { 'Idempotency-Key': randomUUID() });
  assert.equal(attempt.status, 201);
  return { childId: child.data.id as string, attemptId: attempt.data.attemptId as string };
}
async function absent(pathname: string) {
  try { await store.send(new HeadObjectCommand({ Bucket: bucket, Key: decodeURIComponent(pathname.slice(bucket.length + 2)) })); return false; }
  catch (error) { if (error && typeof error === 'object' && '$metadata' in error && (error.$metadata as { httpStatusCode: number }).httpStatusCode === 404) return true; throw error; }
}
async function waitAbsent(pathname: string) { for (let iteration = 0; iteration < 60; iteration++) { if (await absent(pathname)) return; await delay(250); } throw new Error('OBJECT_PURGE_NOT_VERIFIED'); }
async function waitGate(value: ReturnType<typeof gate>) { await Promise.race([value.promise, delay(15000).then(() => { throw new Error('FAULT_BARRIER_NOT_REACHED'); })]); }
function scenario(nextMode: string, childId: string) { mode = nextMode; prefix = childId + '/'; firstObject = ''; replacementObject = ''; headHeld = false; firstPutSeen = gate(); firstPutRelease = gate(); oldHeadSeen = gate(); oldHeadRelease = gate(); }

const concurrentDispatcher = await fetch('http://127.0.0.1:4000/v1/health', { signal: AbortSignal.timeout(1000) }).then(response => response.ok).catch(() => false);
if (concurrentDispatcher) throw new Error('STOP_MAIN_API_BEFORE_ISOLATED_PRIVACY_TEST');
await new Promise<void>(resolvePromise => proxy.listen(4570, '127.0.0.1', resolvePromise));
const apiLog = await open('.cache/privacy-api-startup.log', 'w');
const api = spawn(process.execPath, ['--import', 'tsx', 'apps/api/src/main.ts'], { cwd: process.cwd(), env: { ...process.env, PORT: '4008', S3_ENDPOINT: 'http://127.0.0.1:4570', QA_CONTROL: '1', TSX_TSCONFIG_PATH: resolve('apps/api/tsconfig.json') }, windowsHide: true, stdio: ['pipe', apiLog.fd, apiLog.fd] });
try {
  let ready = false;
  for (let iteration = 0; iteration < 40; iteration++) { try { if ((await call('/health', '')).status === 200) { ready = true; break; } } catch {} await delay(250); }
  assert.equal(ready, true, 'QA API must connect to actual private services');
  const runId = randomUUID();
  const auth = await call('/auth/register', '', 'POST', { email: 'privacy-' + runId + '@example.test', password: 'fixture-password-' + runId });
  const outsider = await call('/auth/register', '', 'POST', { email: 'outsider-' + runId + '@example.test', password: 'fixture-password-' + runId });
  assert.equal(auth.status, 201); assert.equal(outsider.status, 201);
  const token = auth.data.accessToken as string;
  const exercise = (await call('/exercises', token)).data[0];
  const audio = await readFile('.cache/fixtures/jfk.wav');

  const cleanup = await childFixture(token, exercise.id);
  scenario('CLEANUP_GENERATION', cleanup.childId);
  const latePut = call('/attempts/' + cleanup.attemptId + '/audio', token, 'PUT', audio, { 'Content-Type': 'audio/wav' });
  await waitGate(firstPutSeen);
  assert.equal((await call('/children/' + cleanup.childId + '/consent', token, 'PUT', { granted: false, version: 'audio-practice-v1' })).status, 200);
  await waitGate(oldHeadSeen);
  firstPutRelease.release();
  assert.equal((await latePut).data.code, 'CONSENT_REQUIRED');
  assert.equal(await absent(firstObject), false, 'Late upload really creates an object after the old HEAD observed 404');
  oldHeadRelease.release();
  await waitAbsent(firstObject);
  outcomes.push({ case: 'cleanup-generation-rearm', status: 'PASS', proof: 'Real S3 HEAD404 response held; late PUT then rearmed cleanup; object purged on next generation', fakeProvider: false, networkFaultInjected: true });
  console.log('Verified late-upload/rearmed-cleanup race against actual S3.');
  const orphanRecheckPath = firstObject;
  await store.send(new PutObjectCommand({ Bucket: bucket, Key: decodeURIComponent(orphanRecheckPath.slice(bucket.length + 2)), Body: audio, ContentType: 'audio/wav' }));
  assert.equal(await absent(orphanRecheckPath), false);

  const replacement = await childFixture(token, exercise.id);
  scenario('REPLACEMENT', replacement.childId);
  const superseded = call('/attempts/' + replacement.attemptId + '/audio', token, 'PUT', audio, { 'Content-Type': 'audio/wav' });
  await waitGate(firstPutSeen);
  console.log('Waiting for the real 90-second upload lease; no test-only clock override.');
  await delay(91000);
  await waitAbsent(orphanRecheckPath);
  outcomes.push({ case: 'completed-tombstone-reconciliation', status: 'PASS', proof: 'Real S3 object reintroduced after completed cleanup; periodic tombstone reconciliation removed it', fault: 'Late storage commit surrogate, not an actual process-crash run' });
  const accepted = await call('/attempts/' + replacement.attemptId + '/audio', token, 'PUT', audio, { 'Content-Type': 'audio/wav' });
  assert.equal(accepted.status, 200);
  assert.notEqual(firstObject, replacementObject, 'Distinct leases must own distinct private objects');
  firstPutRelease.release();
  assert.equal((await superseded).data.code, 'UPLOAD_SUPERSEDED');
  await waitAbsent(firstObject);
  assert.equal(await absent(replacementObject), false, 'Cleaning the old upload must preserve the accepted replacement');
  assert.equal((await call('/attempts/' + replacement.attemptId, outsider.data.accessToken)).status, 404);
  const changed = Buffer.from(audio); changed[changed.length - 1] ^= 1;
  assert.equal((await call('/attempts/' + replacement.attemptId + '/audio', token, 'PUT', changed, { 'Content-Type': 'audio/wav' })).data.code, 'IDEMPOTENCY_CONFLICT');
  let result = accepted.data;
  for (let iteration = 0; iteration < 60 && !['COMPLETED', 'FAILED', 'REJECTED', 'TIMED_OUT'].includes(result.jobStatus); iteration++) { await delay(500); result = (await call('/attempts/' + replacement.attemptId, token)).data; }
  assert.equal(result.jobStatus, 'COMPLETED'); assert.equal(result.speech.provenance.provider, 'faster-whisper');
  assert.equal((await call('/children/' + replacement.childId + '/progress', token)).data.observedAttempts, 1);
  outcomes.push({ case: 'superseded-upload-object-ownership', status: 'PASS', waitedLeaseMs: 91000, checks: ['replacement object retained', 'old object purged', 'parent scope', 'checksum conflict', 'one persisted real-ASR attempt'], fakeProvider: false });

  const revocation = await childFixture(token, exercise.id);
  scenario('NONE', revocation.childId);
  const uploaded = await call('/attempts/' + revocation.attemptId + '/audio', token, 'PUT', audio, { 'Content-Type': 'audio/wav' });
  assert.equal(uploaded.status, 200);
  let processingObserved = false;
  for (let iteration = 0; iteration < 60; iteration++) { const value = (await call('/attempts/' + revocation.attemptId, token)).data; if (value.jobStatus === 'PROCESSING') { processingObserved = true; break; } if (value.jobStatus === 'COMPLETED') break; await delay(100); }
  await call('/children/' + revocation.childId + '/consent', token, 'PUT', { granted: false, version: 'audio-practice-v1' });
  await call('/children/' + revocation.childId + '/consent', token, 'PUT', { granted: true, version: 'audio-practice-v1' });
  assert.equal((await call('/attempts/' + revocation.attemptId, token)).data.code, 'CONSENT_REQUIRED');
  const progress = (await call('/children/' + revocation.childId + '/progress', token)).data;
  assert.equal(progress.observedAttempts, 0); assert.equal(progress.targetMatchRate, null);
  await delay(3000);
  assert.equal((await call('/attempts/' + revocation.attemptId, token)).data.code, 'CONSENT_REQUIRED');
  const objects = await store.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: revocation.childId + '/' }));
  assert.equal(objects.KeyCount ?? 0, 0);
  assert.equal(objects.Contents?.length ?? 0, 0);
  outcomes.push({ case: 'revoke-regrant-old-epoch', status: 'PASS', processingObserved, limit: 'PROCESSING includes storage fetch/decode/inference; not an instrumented proof of the exact CPU-inference interval' });

  await mkdir('docs/evidence', { recursive: true });
  await writeFile('docs/evidence/privacy-races.json', JSON.stringify({ started, finished: new Date().toISOString(), status: 'PASS', profile: 'Windows portable PostgreSQL/Redis/S3Proxy; actual FastAPI/faster-whisper worker', fixture: 'upstream adult English JFK audio; no child recording', outcomes, limits: ['not Docker validation', 'HEAD absence does not prove disk/backup erasure', 'not child ASR accuracy', 'not independent reviewer evidence'] }, null, 2));
  console.log('Actual privacy/storage race checks passed in their recorded scope.');
} catch (error) {
  await writeFile('docs/evidence/privacy-races.json', JSON.stringify({ started, finished: new Date().toISOString(), status: 'FAIL', reason: error instanceof Error ? error.message : 'UNKNOWN_TEST_FAILURE', outcomes, noFakeSubstitute: true }, null, 2));
  console.error('Privacy race check failed; inspect evidence.'); process.exitCode = 1;
} finally {
  mode = 'NONE'; firstPutRelease.release(); oldHeadRelease.release();
  for (const child of children) { try { await call('/children/' + child.id, child.token, 'DELETE'); } catch {} }
  await delay(2500);
  api.stdin?.write('stop\n');
  await Promise.race([new Promise(resolvePromise => api.once('exit', resolvePromise)), delay(15000)]);
  if (api.exitCode === null) api.kill();
  await apiLog.close();
  store.destroy(); proxy.closeAllConnections(); await new Promise<void>(resolvePromise => proxy.close(() => resolvePromise()));
}
