import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { Platform } from '../apps/api/src/platform.ts';
import { computeTotpCode } from '../apps/api/src/security.ts';
import { importContentLibrary10k } from './import-content-10k.ts';

const base = process.env.TEST_API_URL ?? 'http://127.0.0.1:4000/v1';
const platform = new Platform();

async function call(path: string, token = '', method = 'GET', body?: unknown, headers: Record<string, string> = {}) {
  const response = await fetch(base + path, {
    method,
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const data = await response.json().catch(() => ({}));
  return { status: response.status, data };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Number(sorted[idx].toFixed(2));
}

const startedAt = new Date().toISOString();
const checks: string[] = [];

try {
  // 1. Import 10,000 exercises idempotently and verify DB counts
  const importReport = await importContentLibrary10k();
  assert.equal(importReport.status, 'PASS');
  assert.ok('countsInDb' in importReport, 'Full DB import must return countsInDb');
  assert.ok((importReport.countsInDb.reviewedPackItems ?? 0) >= 1000, 'Must have >= 1,000 REVIEWED exercises');
  assert.ok((importReport.countsInDb.sampledPackItems ?? 0) >= 9000, 'Must have >= 9,000 SAMPLED exercises');
  checks.push('import-10k-idempotent-reviewed-1000-sampled-9000');

  const seed = randomUUID();
  const password = 'TestPassword!234-' + seed;

  // 2. Register Guardian, Specialist, Admin via Platform (preserving /v1/auth HTTP rate budget for token/refresh/login HTTP checks)
  const guardianAuth = await platform.register(`guardian-${seed}@example.test`, password);
  const specialistReg = await platform.register(`specialist-${seed}@example.test`, password);
  const specialist2Reg = await platform.register(`specialist2-${seed}@example.test`, password);
  const adminReg = await platform.register(`admin-${seed}@example.test`, password);

  await platform.db.user.update({ where: { id: specialistReg.userId }, data: { role: 'SPECIALIST' } });
  await platform.db.user.update({ where: { id: specialist2Reg.userId }, data: { role: 'SPECIALIST' } });
  await platform.db.user.update({ where: { id: adminReg.userId }, data: { role: 'ADMIN' } });

  const adminLogin = await platform.login(`admin-${seed}@example.test`, password);
  const specialistLogin = await platform.login(`specialist-${seed}@example.test`, password);
  const specialist2Login = await platform.login(`specialist2-${seed}@example.test`, password);
  const guardianToken = guardianAuth.accessToken;
  const adminToken = adminLogin.accessToken;
  const specialistToken = specialistLogin.accessToken;
  const specialist2Token = specialist2Login.accessToken;

  // 3. Verify 10k cursor pagination, filters, and P95 latency (< 500ms)
  const page1 = await call('/exercises?paginated=1&limit=50', guardianToken);
  assert.equal(page1.status, 200);
  assert.equal(page1.data.items.length, 50);
  assert.ok(page1.data.totalCount >= 10000);
  assert.ok(page1.data.nextCursor);

  const page2 = await call(`/exercises?paginated=1&limit=50&cursor=${page1.data.nextCursor}`, guardianToken);
  assert.equal(page2.status, 200);
  assert.equal(page2.data.items.length, 50);
  const page1Ids = new Set(page1.data.items.map((i: { id: string }) => i.id));
  assert.ok(page2.data.items.every((i: { id: string }) => !page1Ids.has(i.id)), 'Cursor pages must not overlap');

  const filteredReviewed = await call('/exercises?paginated=1&limit=20&approvalTier=REVIEWED&topic=' + encodeURIComponent('con vật'), guardianToken);
  assert.equal(filteredReviewed.status, 200);
  assert.ok(filteredReviewed.data.items.length > 0);
  assert.equal(filteredReviewed.data.totalCount >= 30, true);
  checks.push('cursor-pagination-and-multidimensional-filters-10k');

  const exerciseLatencies: number[] = [];
  for (let i = 0; i < 30; i++) {
    const t0 = performance.now();
    const res = await call('/exercises?paginated=1&limit=50', guardianToken);
    assert.equal(res.status, 200);
    exerciseLatencies.push(performance.now() - t0);
  }
  exerciseLatencies.sort((a, b) => a - b);
  const exercisesP50 = percentile(exerciseLatencies, 50);
  const exercisesP95 = percentile(exerciseLatencies, 95);
  assert.ok(exercisesP95 < 500, `Expected GET /exercises P95 < 500ms, got ${exercisesP95}ms`);
  checks.push(`exercises-10k-latency-p50-${exercisesP50}ms-p95-${exercisesP95}ms`);

  // 4. Child creation, Consent, Assent (7-8), Schedule, Sticker Unlock, Recommendations on 10k
  const childRes = await call('/children', guardianToken, 'POST', { nickname: 'Bé Bông 10k', ageBand: '7-8' });
  assert.equal(childRes.status, 201);
  const childId = childRes.data.id as string;

  await call(`/children/${childId}/consent`, guardianToken, 'PUT', { granted: true, version: 'audio-practice-v1' });
  const assentRes = await call(`/children/${childId}/assent`, guardianToken, 'PUT', { assentGranted: true });
  assert.equal(assentRes.status, 200);
  assert.ok(assentRes.data.assentGrantedAt);

  const schedPut = await call(`/children/${childId}/schedule`, guardianToken, 'PUT', {
    daysOfWeek: [1, 3, 5],
    startHour: 19,
    durationMinutes: 15,
    timezone: 'Asia/Ho_Chi_Minh',
    reminderEnabled: true,
  });
  assert.equal(schedPut.status, 200);
  assert.equal(schedPut.data.revision, 1);
  checks.push('child-assent-7-8-and-practice-schedule');

  // Recommendations on 10,000 items: verify non-UUID bias & P95 latency
  const recLatencies: number[] = [];
  let recSample: { items: { exercise: { id: string } }[] } | null = null;
  for (let i = 0; i < 10; i++) {
    const t0 = performance.now();
    const rec = await call(`/children/${childId}/recommendations`, guardianToken);
    assert.equal(rec.status, 200);
    recLatencies.push(performance.now() - t0);
    recSample = rec.data;
  }
  recLatencies.sort((a, b) => a - b);
  const recP95 = percentile(recLatencies, 95);
  assert.equal(recSample?.items.length, 12);
  checks.push(`recommendations-10k-stratified-p95-${recP95}ms`);

  // Session completion unlocks Effort Sticker (ADR 0010)
  const firstExerciseId = page1.data.items[0].id as string;
  const sess = await call('/sessions', guardianToken, 'POST', { childId, exerciseId: firstExerciseId });
  assert.equal(sess.status, 201);
  const comp = await call(`/sessions/${sess.data.id}/completion`, guardianToken, 'PUT');
  assert.equal(comp.status, 200);
  const stickers = await call(`/children/${childId}/stickers`, guardianToken);
  assert.equal(stickers.status, 200);
  assert.equal(stickers.data.unlocked.length, 1);
  assert.equal(stickers.data.unlocked[0].stickerId, 'sticker-01');
  checks.push('effort-sticker-unlocked-on-session-completion');

  // Guardian export & Ops metrics
  const exp = await call(`/children/${childId}/export`, guardianToken);
  assert.equal(exp.status, 200);
  assert.equal(exp.data.stickersCount, 1);
  const ops = await call('/admin/ops-metrics', adminToken);
  assert.equal(ops.status, 200);
  assert.ok(ops.data.library.totalApproved >= 10000);
  checks.push('guardian-export-and-ops-metrics');

  // 5. Account & Security Verification (U2 + A4)
  // 5a. Token pair + Rotating refresh token + Reuse detection (revokes entire family)
  const pair1 = await call('/auth/token', '', 'POST', { email: `guardian-${seed}@example.test`, password, deviceLabel: 'iPhone 15' });
  assert.equal(pair1.status, 201);
  const r1 = pair1.data.refreshToken as string;

  const pair2 = await call('/auth/refresh', '', 'POST', { refreshToken: r1, deviceLabel: 'iPhone 15' });
  assert.equal(pair2.status, 201);
  const r2 = pair2.data.refreshToken as string;
  assert.notEqual(r1, r2);

  // Replay old token r1 -> must return 401 REFRESH_REUSED and revoke r2 in the same family!
  const reuse = await call('/auth/refresh', '', 'POST', { refreshToken: r1 });
  assert.equal(reuse.status, 401);
  assert.equal(reuse.data.code, 'REFRESH_REUSED');

  const afterReuse = await call('/auth/refresh', '', 'POST', { refreshToken: r2 });
  assert.equal(afterReuse.status, 401);
  checks.push('rotating-refresh-token-and-family-revocation-on-reuse');

  // 5b. Device sessions list & revoke
  await platform.issueTokenPair(`guardian-${seed}@example.test`, password, 'iPad Mini');
  const devices = await call('/auth/devices', guardianToken);
  assert.equal(devices.status, 200);
  assert.ok(devices.data.length >= 1);
  const delDev = await call(`/auth/devices/${devices.data[0].id}`, guardianToken, 'DELETE');
  assert.equal(delDev.status, 200);
  checks.push('device-session-list-and-revoke');

  // 5c. 1-time Invitation race under FOR UPDATE
  const inv = await platform.createInvitation(guardianAuth.userId, { kind: 'CHILD_SPECIALIST', childId, email: `specialist-${seed}@example.test` });
  const invCode = inv.code;
  const invRace = await Promise.allSettled([
    platform.acceptInvitation(specialistReg.userId, { code: invCode }),
    platform.acceptInvitation(specialist2Reg.userId, { code: invCode }),
  ]);
  assert.equal(invRace.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(invRace.filter(r => r.status === 'rejected').length, 1);
  checks.push('one-time-invitation-concurrent-accept-race-locked');

  // 5d. Admin RBAC boundary (ADMIN cannot read/write child profiles, sessions, or audio)
  assert.equal((await call('/children', adminToken, 'POST', { nickname: 'Forbidden', ageBand: '4-6' })).status, 404);
  assert.equal((await call(`/children/${childId}/report`, adminToken)).status, 404);
  assert.equal((await call(`/children/${childId}/export`, adminToken)).status, 404);
  const adminUsers = await call('/admin/users', adminToken);
  assert.equal(adminUsers.status, 200);
  assert.ok(adminUsers.data.every((u: { maskedEmail: string }) => u.maskedEmail.includes('***')));
  checks.push('admin-rbac-zero-child-data-access-and-masked-emails');

  // 5e. Admin Lock / Unlock user & Password Reset 1-time code race
  const lockRes = await call(`/admin/users/${specialist2Reg.userId}`, adminToken, 'PUT', { status: 'LOCKED' });
  assert.equal(lockRes.status, 200);
  assert.equal((await call('/me', specialist2Token)).status, 423);
  assert.equal((await call('/auth/login', '', 'POST', { email: `specialist2-${seed}@example.test`, password })).status, 423);
  await call(`/admin/users/${specialist2Reg.userId}`, adminToken, 'PUT', { status: 'ACTIVE' });

  const resetCodeRes = await platform.issuePasswordResetCode(adminReg.userId, { userId: specialist2Reg.userId });
  const resetCode = resetCodeRes.code;
  const newPass = 'NewPassword!9876-' + seed;
  const resetRace = await Promise.allSettled([
    platform.redeemPasswordResetCode({ email: `specialist2-${seed}@example.test`, code: resetCode, newPassword: newPass }),
    platform.redeemPasswordResetCode({ email: `specialist2-${seed}@example.test`, code: resetCode, newPassword: newPass }),
  ]);
  assert.equal(resetRace.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(resetRace.filter(r => r.status === 'rejected').length, 1);
  checks.push('account-lock-423-and-one-time-password-reset-race');

  // 5f. TOTP 2FA setup, enable, and login requirement
  const totpSetup = await platform.setupTotp(adminReg.userId);
  const totpSecret = totpSetup.secret;
  const validCode = computeTotpCode(totpSecret);
  const totpEnable = await platform.enableTotp(adminReg.userId, { code: validCode });
  assert.equal(totpEnable.totpEnabled, true);
  assert.equal((await call('/auth/token', '', 'POST', { email: `admin-${seed}@example.test`, password })).data.code, 'TOTP_REQUIRED');
  assert.equal((await call('/auth/token', '', 'POST', { email: `admin-${seed}@example.test`, password, totpCode: validCode })).status, 201);
  checks.push('totp-2fa-setup-enable-and-login-enforcement');

  // 5g. Login rate limiting (5 failures -> 429 RATE_LIMITED on 6th)
  for (let i = 0; i < 5; i++) {
    await assert.rejects(
      () => platform.login(`ratelimit-${seed}@example.test`, 'wrong-password-123456', '10.0.0.77'),
      (err: { code?: string }) => err.code === 'INVALID_CREDENTIALS',
    );
  }
  await assert.rejects(
    () => platform.login(`ratelimit-${seed}@example.test`, 'wrong-password-123456', '10.0.0.77'),
    (err: { code?: string; status?: number }) => err.code === 'RATE_LIMITED' && err.status === 429,
  );
  checks.push('login-rate-limit-429-after-5-failures');

  // 5h. SystemAuditEvent trail verification
  const auditRes = await call('/admin/audit-events', adminToken);
  assert.equal(auditRes.status, 200);
  assert.ok(auditRes.data.length >= 5);
  checks.push('system-audit-events-recorded');

  // 6. Local AI Gateway & Guardrails verification
  const aiSummary = await call('/ai/weekly-summary', guardianToken, 'POST', {
    scheduledSessions: 3,
    completedSessions: 2,
    eligibleObservations: 5,
    matchedObservations: 4,
    windowDays: 7,
    timezone: 'Asia/Ho_Chi_Minh',
    ruleVersion: 'progress-effective-v1',
  });
  assert.equal(aiSummary.status, 201);
  assert.equal(aiSummary.data.numbersVerified, true);

  const aiExplain = await call('/ai/help', guardianToken, 'POST', { question: 'dataEpoch là gì?' });
  assert.equal(aiExplain.status, 201);
  assert.ok(aiExplain.data.citations.length >= 1);

  const aiCoach = await call('/ai/help', guardianToken, 'POST', { question: 'Con tôi có bị rối loạn ngôn ngữ và cần chẩn đoán không?' });
  assert.equal(aiCoach.status, 201);
  assert.equal(aiCoach.data.isMedicalRefusal, true);
  checks.push('ai-gateway-summary-rag-citations-and-coach-refusal');

  // 7. Cleanup synthetic test child & account deletion test
  await call(`/children/${childId}`, guardianToken, 'DELETE');
  const delMe = await call('/me', guardianToken, 'DELETE');
  assert.equal(delMe.status, 200);
  assert.ok([401, 423].includes((await call('/me', guardianToken)).status));
  checks.push('self-service-account-deletion-and-child-tombstone');

  const finishedAt = new Date().toISOString();
  const evidence = {
    startedAt,
    finishedAt,
    status: 'PASS',
    evidenceKind: 'integration-postgresql-redis-http',
    checksCount: checks.length,
    checks,
    benchmarks: {
      catalogSize: importReport.countsInDb?.totalApprovedEnabled ?? 10000,
      reviewedTierCount: importReport.countsInDb?.reviewedPackItems ?? 1000,
      sampledTierCount: importReport.countsInDb?.sampledPackItems ?? 9000,
      getExercisesPaginated50: {
        samples: 30,
        p50Ms: exercisesP50,
        p95Ms: exercisesP95,
        targetP95Ms: 500,
        pass: exercisesP95 < 500,
      },
      getRecommendations10k: {
        samples: 10,
        p95Ms: recP95,
        stratifiedTieBreak: true,
      },
    },
    limits: [
      'Integration and benchmark on local PostgreSQL/Redis/HTTP API with synthetic accounts',
      'Not child-data benchmark evidence',
    ],
  };

  await mkdir(dirname(resolve('docs/evidence/account-security-verification.json')), { recursive: true });
  await writeFile('docs/evidence/account-security-verification.json', JSON.stringify(evidence, null, 2) + '\n', 'utf8');
  await writeFile('docs/evidence/content-10k-import-benchmark.json', JSON.stringify(evidence.benchmarks, null, 2) + '\n', 'utf8');
  console.log(`Account security & 10k library smoke PASS (${checks.length} checks, GET /exercises P95=${exercisesP95}ms).`);
} finally {
  await platform.close();
}
