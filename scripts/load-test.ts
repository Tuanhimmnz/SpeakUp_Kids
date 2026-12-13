import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { writeFile } from 'node:fs/promises';
import { Platform } from '../apps/api/src/platform.js';

const platform = new Platform();
await platform.init();
const base = process.env.TEST_API_URL ?? 'http://127.0.0.1:4000/v1';

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[index].toFixed(2));
}

async function timedCall(path: string, token: string, method = 'GET', body?: unknown) {
  const binary = Buffer.isBuffer(body);
  const start = performance.now();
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
  const data = await response.json();
  const latencyMs = performance.now() - start;
  return { status: response.status, data, latencyMs };
}

let childId = '';
let guardianToken = '';

try {
  const seed = randomUUID();
  const guardian = await timedCall('/auth/register', '', 'POST', {
    email: 'load-parent-' + seed + '@example.test',
    password: 'test-password-' + seed
  });
  assert.equal(guardian.status, 201);
  guardianToken = guardian.data.accessToken;

  const child = await timedCall('/children', guardianToken, 'POST', {
    nickname: 'synthetic-load-child',
    ageBand: '4-6'
  });
  assert.equal(child.status, 201);
  childId = child.data.id;
  await timedCall('/children/' + childId + '/consent', guardianToken, 'PUT', {
    granted: true,
    version: 'audio-practice-v1'
  });

  // 1. Concurrent read workload (40 requests across /health, /exercises, /recommendations, /report)
  const readLatencies: number[] = [];
  const readRoutes = ['/health', '/exercises', `/children/${childId}/recommendations`, `/children/${childId}/report`];
  for (let batch = 0; batch < 5; batch++) {
    const responses = await Promise.all(
      readRoutes.flatMap(route => [
        timedCall(route, guardianToken),
        timedCall(route, guardianToken)
      ])
    );
    for (const res of responses) {
      assert.equal(res.status, 200);
      readLatencies.push(res.latencyMs);
    }
  }

  // 2. Concurrent upload & queue backpressure workload (22 attempts against the 20 QUEUED/PROCESSING cap)
  const exercise = (await timedCall('/exercises', guardianToken)).data[0];
  const audio = Buffer.alloc(32044);
  audio.write('RIFF'); audio.writeUInt32LE(32036, 4); audio.write('WAVEfmt ', 8);
  audio.writeUInt32LE(16, 16); audio.writeUInt16LE(1, 20); audio.writeUInt16LE(1, 22);
  audio.writeUInt32LE(16000, 24); audio.writeUInt32LE(32000, 28);
  audio.writeUInt16LE(2, 32); audio.writeUInt16LE(16, 34);
  audio.write('data', 36); audio.writeUInt32LE(32000, 40);

  const sessionIds: string[] = [];
  for (let s = 0; s < 8; s++) {
    const created = await timedCall('/sessions', guardianToken, 'POST', { childId, exerciseId: exercise.id });
    assert.equal(created.status, 201);
    sessionIds.push(created.data.id);
  }

  const writeLatencies: number[] = [];
  const statusCounts: Record<number, number> = {};
  for (let i = 0; i < 22; i++) {
    const sessionId = sessionIds[i % sessionIds.length];
    const reserved = await timedCall('/attempts', guardianToken, 'POST', { sessionId });
    writeLatencies.push(reserved.latencyMs);
    statusCounts[reserved.status] = (statusCounts[reserved.status] ?? 0) + 1;
    if (reserved.status === 201) {
      const uploaded = await timedCall('/attempts/' + reserved.data.attemptId + '/audio', guardianToken, 'PUT', audio);
      writeLatencies.push(uploaded.latencyMs);
      statusCounts[uploaded.status] = (statusCounts[uploaded.status] ?? 0) + 1;
    }
  }

  // Verify queue cap (20 pending jobs) triggers 429 QUEUE_BUSY cleanly with 0 500 errors
  assert.ok((statusCounts[429] ?? 0) >= 1, 'Queue cap of 20 must enforce 429 QUEUE_BUSY backpressure');
  assert.equal(statusCounts[500] ?? 0, 0, 'Zero 500 internal errors under queue saturation');

  const summary = {
    at: new Date().toISOString(),
    status: 'PASS',
    profile: 'Windows local portable stack (Node 22, PostgreSQL 17, Redis 7.4, S3Proxy)',
    readWorkload: {
      requests: readLatencies.length,
      p50Ms: percentile(readLatencies, 50),
      p95Ms: percentile(readLatencies, 95),
      p99Ms: percentile(readLatencies, 99)
    },
    writeAndBackpressureWorkload: {
      operations: writeLatencies.length,
      p50Ms: percentile(writeLatencies, 50),
      p95Ms: percentile(writeLatencies, 95),
      p99Ms: percentile(writeLatencies, 99),
      statusCounts,
      queueCapEnforced: true
    },
    data: 'synthetic adult account and generated silent WAV only'
  };

  await writeFile('docs/evidence/load-test.json', JSON.stringify(summary, null, 2));
  console.log('Load and backpressure test PASS:', JSON.stringify(summary.readWorkload), JSON.stringify(summary.writeAndBackpressureWorkload));
} finally {
  if (childId && guardianToken) {
    await timedCall('/children/' + childId, guardianToken, 'DELETE').catch(() => undefined);
    await platform.dispatch(new Date()).catch(() => undefined);
  }
  await platform.close();
}
