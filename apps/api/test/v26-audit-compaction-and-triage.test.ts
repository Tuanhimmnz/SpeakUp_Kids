import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import test from 'node:test';
import { Controller, Get, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { PrismaClient } from '@prisma/client';
import { configureHttpSurface } from '../src/http-surface.js';
import { FakeTransport } from '../src/mail-service.js';
import {
  AUTH_COMPACTION_BATCH_LIMIT,
  AUTH_COMPACTION_MIN_INTERVAL_MS,
  createInMemoryOtpAuthDb,
  EMAIL_DELIVERY_LOG_RETENTION_DAYS,
  OTP_CHALLENGE_RETENTION_DAYS,
  OtpAuthService,
  REFRESH_SESSION_RETENTION_DAYS,
} from '../src/otp-auth-service.js';
import { Platform } from '../src/platform.js';

const DAY_MS = 24 * 60 * 60_000;
const TEST_JWT_SECRET = 'v26-test-jwt-secret-key-at-least-32-bytes-long';

test('V26-API-01: pruneExpiredAuthArtifacts compacts >7d OTPs, >30d sessions, and >90d email logs while preserving systemAuditEvent forensics intact', async () => {
  assert.equal(AUTH_COMPACTION_MIN_INTERVAL_MS, 15 * 60_000);
  assert.equal(AUTH_COMPACTION_BATCH_LIMIT, 500);
  assert.equal(OTP_CHALLENGE_RETENTION_DAYS, 7);
  assert.equal(REFRESH_SESSION_RETENTION_DAYS, 30);
  assert.equal(EMAIL_DELIVERY_LOG_RETENTION_DAYS, 90);

  const db = createInMemoryOtpAuthDb();
  const fakeTransport = new FakeTransport();
  const baseMs = Date.parse('2026-12-16T00:00:00.000Z');
  const authService = new OtpAuthService({
    db,
    transport: fakeTransport,
    jwtSecret: TEST_JWT_SECRET,
    now: () => new Date(baseMs),
  });

  const user = await db.user.create({
    data: {
      email: 'compaction.parent@speakup.vn',
      passwordHash: 'hash',
      role: 'PARENT',
      status: 'ACTIVE',
    },
  });

  // 1. OTP Challenges: 2 older than 7d (1 expired, 1 consumed) + 1 recent (2d old) + 1 active unexpired
  await db.otpChallenge.create({
    data: {
      userId: user.id,
      emailHash: 'hash-1',
      recipientMasked: 'co***@speakup.vn',
      purpose: 'LOGIN_2FA',
      codeHmac: 'hmac-old-exp',
      salt: 'salt-1',
      expiresAt: new Date(baseMs - 8 * DAY_MS),
      createdAt: new Date(baseMs - 8 * DAY_MS - 300_000),
    },
  });
  await db.otpChallenge.create({
    data: {
      userId: user.id,
      emailHash: 'hash-1',
      recipientMasked: 'co***@speakup.vn',
      purpose: 'PASSWORD_RESET',
      codeHmac: 'hmac-old-consumed',
      salt: 'salt-2',
      expiresAt: new Date(baseMs - 6 * DAY_MS),
      consumedAt: new Date(baseMs - 8 * DAY_MS),
      createdAt: new Date(baseMs - 9 * DAY_MS),
    },
  });
  const recentConsumedOtp = await db.otpChallenge.create({
    data: {
      userId: user.id,
      emailHash: 'hash-1',
      recipientMasked: 'co***@speakup.vn',
      purpose: 'LOGIN_2FA',
      codeHmac: 'hmac-recent',
      salt: 'salt-3',
      expiresAt: new Date(baseMs - 2 * DAY_MS),
      consumedAt: new Date(baseMs - 2 * DAY_MS),
      createdAt: new Date(baseMs - 2 * DAY_MS - 60_000),
    },
  });
  const liveOtp = await db.otpChallenge.create({
    data: {
      userId: user.id,
      emailHash: 'hash-1',
      recipientMasked: 'co***@speakup.vn',
      purpose: 'LOGIN_2FA',
      codeHmac: 'hmac-live',
      salt: 'salt-4',
      expiresAt: new Date(baseMs + 300_000),
      createdAt: new Date(baseMs - 30_000),
    },
  });

  // 2. Refresh Sessions: 2 older than 30d (1 expired, 1 revoked) + 1 active session + 1 recently revoked (5d ago)
  await db.refreshSession.create({
    data: {
      userId: user.id,
      tokenHash: 'tok-expired-35d',
      familyId: randomUUID(),
      expiresAt: new Date(baseMs - 35 * DAY_MS),
      createdAt: new Date(baseMs - 65 * DAY_MS),
    },
  });
  await db.refreshSession.create({
    data: {
      userId: user.id,
      tokenHash: 'tok-revoked-31d',
      familyId: randomUUID(),
      revokedAt: new Date(baseMs - 31 * DAY_MS),
      expiresAt: new Date(baseMs + 5 * DAY_MS),
      createdAt: new Date(baseMs - 40 * DAY_MS),
    },
  });
  const recentRevokedSession = await db.refreshSession.create({
    data: {
      userId: user.id,
      tokenHash: 'tok-revoked-5d',
      familyId: randomUUID(),
      revokedAt: new Date(baseMs - 5 * DAY_MS),
      expiresAt: new Date(baseMs + 20 * DAY_MS),
      createdAt: new Date(baseMs - 10 * DAY_MS),
    },
  });
  const activeSession = await db.refreshSession.create({
    data: {
      userId: user.id,
      tokenHash: 'tok-active',
      familyId: randomUUID(),
      revokedAt: null,
      expiresAt: new Date(baseMs + 14 * DAY_MS),
      createdAt: new Date(baseMs - 1 * DAY_MS),
    },
  });

  // 3. Email Delivery Logs: 2 older than 90d + 1 at 45d
  await db.emailDeliveryLog.create({
    data: {
      purpose: 'LOGIN_2FA',
      recipientMasked: 'co***@speakup.vn',
      recipientHash: 'hash-1',
      status: 'SENT',
      createdAt: new Date(baseMs - 95 * DAY_MS),
    },
  });
  await db.emailDeliveryLog.create({
    data: {
      purpose: 'REGISTER_VERIFY',
      recipientMasked: 'co***@speakup.vn',
      recipientHash: 'hash-1',
      status: 'FAILED',
      createdAt: new Date(baseMs - 120 * DAY_MS),
    },
  });
  const recentEmailLog = await db.emailDeliveryLog.create({
    data: {
      purpose: 'NEW_DEVICE_LOGIN',
      recipientMasked: 'co***@speakup.vn',
      recipientHash: 'hash-1',
      status: 'SENT',
      createdAt: new Date(baseMs - 45 * DAY_MS),
    },
  });

  // 4. SystemAuditEvent forensics (even 400 days old) MUST NEVER be deleted!
  await db.systemAuditEvent.create({
    data: {
      actorId: user.id,
      action: 'USER_ROLE_CHANGED',
      targetType: 'User',
      targetId: user.id,
      reason: 'Forensic audit record 400d old',
      createdAt: new Date(baseMs - 400 * DAY_MS),
    },
  });
  await db.systemAuditEvent.create({
    data: {
      actorId: user.id,
      action: 'AUTH_MFA_LOGIN_VERIFIED',
      targetType: 'User',
      targetId: user.id,
      createdAt: new Date(baseMs - 1 * DAY_MS),
    },
  });

  const result = await authService.pruneExpiredAuthArtifacts();
  assert.equal(result.skippedByThrottle, false);
  assert.equal(result.prunedOtpChallenges, 2);
  assert.equal(result.prunedRefreshSessions, 2);
  assert.equal(result.prunedEmailDeliveryLogs, 2);

  const remainingOtps = await db.otpChallenge.findMany();
  assert.deepEqual(
    remainingOtps.map(r => r.id).sort(),
    [recentConsumedOtp.id, liveOtp.id].sort(),
  );

  const remainingSessions = await db.refreshSession.findMany();
  assert.deepEqual(
    remainingSessions.map(s => s.id).sort(),
    [recentRevokedSession.id, activeSession.id].sort(),
  );

  const remainingEmailLogs = await db.emailDeliveryLog.findMany();
  assert.equal(remainingEmailLogs.length, 1);
  assert.equal(remainingEmailLogs[0]?.id, recentEmailLog.id);

  const remainingAuditEvents = await db.systemAuditEvent.findMany();
  assert.equal(remainingAuditEvents.length, 2, 'systemAuditEvent forensics must remain 100% intact');
});

test('V26-API-02: pruneExpiredAuthArtifacts enforces take: 500 batch cap, 15-minute throttle, and partial Prisma stub safety', async () => {
  const db = createInMemoryOtpAuthDb();
  let clockMs = Date.parse('2026-12-16T02:00:00.000Z');
  const authService = new OtpAuthService({
    db,
    transport: new FakeTransport(),
    jwtSecret: TEST_JWT_SECRET,
    now: () => new Date(clockMs),
  });

  // Insert 530 expired (>90d) email logs
  for (let i = 0; i < 530; i += 1) {
    await db.emailDeliveryLog.create({
      data: {
        id: `90000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
        purpose: 'LOGIN_2FA',
        recipientMasked: 'ba***@speakup.vn',
        recipientHash: 'hash-batch',
        status: 'SENT',
        createdAt: new Date(clockMs - 95 * DAY_MS + i * 1_000),
      },
    });
  }

  // First sweep compacts strictly 500 oldest rows (take: 500)
  const sweep1 = await authService.pruneExpiredAuthArtifacts();
  assert.equal(sweep1.skippedByThrottle, false);
  assert.equal(sweep1.prunedEmailDeliveryLogs, 500);
  assert.equal(await db.emailDeliveryLog.count(), 30);

  // Immediate sweep (+5 minutes < 15 minutes) is throttled with 0 DB deletes
  clockMs += 5 * 60_000;
  const throttledSweep = await authService.pruneExpiredAuthArtifacts();
  assert.equal(throttledSweep.skippedByThrottle, true);
  assert.equal(throttledSweep.prunedEmailDeliveryLogs, 0);
  assert.equal(await db.emailDeliveryLog.count(), 30);

  // Advancing past 15 minutes (+10m 1s -> total +15m 1s) runs second batch and clears remaining 30 rows
  clockMs += 10 * 60_000 + 1_000;
  const sweep2 = await authService.pruneExpiredAuthArtifacts();
  assert.equal(sweep2.skippedByThrottle, false);
  assert.equal(sweep2.prunedEmailDeliveryLogs, 30);
  assert.equal(await db.emailDeliveryLog.count(), 0);

  // Partial Prisma stub safety: missing models or missing deleteMany/findMany never throw
  const partialStubDb = {
    otpChallenge: {},
    refreshSession: { deleteMany: async () => ({ count: 3 }) },
  } as unknown as PrismaClient;
  const stubService = new OtpAuthService({
    db: partialStubDb,
    transport: new FakeTransport(),
    jwtSecret: TEST_JWT_SECRET,
  });
  const stubResult = await stubService.pruneExpiredAuthArtifacts({ force: true });
  assert.equal(stubResult.skippedByThrottle, false);
  assert.equal(stubResult.prunedOtpChallenges, 0);
  assert.equal(stubResult.prunedRefreshSessions, 3);
  assert.equal(stubResult.prunedEmailDeliveryLogs, 0);
});

@Controller()
class CompactionSurfaceProbeController {
  @Get('health')
  health() {
    return { status: 'ok', schemaVersion: 1 };
  }
}

test('V26-API-03: configureHttpSurface triggers throttled background compaction cleanly and keeps 98 OpenAPI operations unchanged', async () => {
  let pruneInvocations = 0;
  const fakePlatform = {
    jwtSecret: TEST_JWT_SECRET,
    isGameVoiceTurnBusy: () => false,
    otpAuth: {
      pruneExpiredAuthArtifacts: async () => {
        pruneInvocations += 1;
        return {
          skippedByThrottle: pruneInvocations > 1,
          prunedOtpChallenges: 0,
          prunedRefreshSessions: 0,
          prunedEmailDeliveryLogs: 0,
          checkedAt: new Date().toISOString(),
        };
      },
    },
  };

  @Module({
    controllers: [CompactionSurfaceProbeController],
    providers: [{ provide: Platform, useValue: fakePlatform }],
  })
  class CompactionProbeModule {}

  const app = await NestFactory.create(CompactionProbeModule, { logger: false });
  configureHttpSurface(app);
  await app.listen(0, '127.0.0.1');
  try {
    const port = (app.getHttpServer().address() as AddressInfo).port;
    const r1 = await fetch(`http://127.0.0.1:${port}/v1/health`);
    assert.equal(r1.status, 200);
    const r2 = await fetch(`http://127.0.0.1:${port}/v1/health`);
    assert.equal(r2.status, 200);
    assert.equal(pruneInvocations, 2);
  } finally {
    await app.close();
  }

  // Confirm 98 OpenAPI operations invariant remains untouched
  const openApiRaw = await readFile(
    resolve('docs/contracts/generated/openapi.json'),
    'utf8',
  );
  const openApiJson = JSON.parse(openApiRaw) as {
    paths: Record<string, Record<string, unknown>>;
  };
  let opCount = 0;
  for (const pathItem of Object.values(openApiJson.paths)) {
    for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
      if (method in pathItem) opCount += 1;
    }
  }
  assert.equal(opCount, 98, 'OpenAPI operation count must remain strictly 98');
});

test('V26-WEB-04: Content Studio keyboard triage (J/K/Space/X), admin.queue-keyboard-hint, and deterministic HTMLAudioElement cleanup across AdminConsole & AdultWorkspaceView', async () => {
  const adminConsoleModuleUrl = new URL(
    '../../web/app/_ui/admin-console.tsx',
    import.meta.url,
  ).href;
  const adultWorkspacePath = resolve('apps/web/app/_ui/adult-workspace-view.tsx');
  const reactModuleName = 'react';
  const reactDomServerModuleName = 'react-dom/server';

  const adminMod = (await import(adminConsoleModuleUrl)) as Record<string, any>;
  const ReactMod = (await import(reactModuleName)) as {
    default: { createElement: (...args: any[]) => any };
  };
  const ReactDomServer = (await import(reactDomServerModuleName)) as {
    renderToStaticMarkup: (el: any) => string;
  };

  // 1. Keyboard triage mapping & strict form/modifier exclusion
  assert.equal(
    adminMod.resolveStudioQueueTriageShortcut({ key: 'j', target: { tagName: 'DIV' } }),
    'NEXT_ITEM',
  );
  assert.equal(
    adminMod.resolveStudioQueueTriageShortcut({ key: 'J', target: { tagName: 'ARTICLE' } }),
    'NEXT_ITEM',
  );
  assert.equal(
    adminMod.resolveStudioQueueTriageShortcut({ key: 'k', target: { tagName: 'DIV' } }),
    'PREV_ITEM',
  );
  assert.equal(
    adminMod.resolveStudioQueueTriageShortcut({ key: ' ', target: { tagName: 'DIV' } }),
    'TOGGLE_PREVIEW_AUDIO',
  );
  assert.equal(
    adminMod.resolveStudioQueueTriageShortcut({ key: 'x', target: { tagName: 'BUTTON' } }),
    'TOGGLE_MISSING_MEDIA_FILTER',
  );

  // Ignored inside <input>, <textarea>, <select>, [contenteditable], or with modifier keys
  for (const ignoredTarget of [
    { tagName: 'INPUT' },
    { tagName: 'TEXTAREA' },
    { tagName: 'SELECT' },
    { tagName: 'DIV', isContentEditable: true },
    { tagName: 'SPAN', getAttribute: (name: string) => (name === 'contenteditable' ? 'true' : null) },
  ]) {
    for (const k of ['j', 'k', ' ', 'x']) {
      assert.equal(
        adminMod.resolveStudioQueueTriageShortcut({ key: k, target: ignoredTarget }),
        null,
      );
    }
  }
  assert.equal(
    adminMod.resolveStudioQueueTriageShortcut({
      key: 'j',
      ctrlKey: true,
      target: { tagName: 'DIV' },
    }),
    null,
  );
  assert.equal(
    adminMod.resolveStudioQueueTriageShortcut({
      key: 'x',
      metaKey: true,
      target: { tagName: 'DIV' },
    }),
    null,
  );
  assert.equal(
    adminMod.resolveStudioQueueTriageShortcut({
      key: 'k',
      altKey: true,
      target: { tagName: 'DIV' },
    }),
    null,
  );
  // Space on <button> yields to native button activation
  assert.equal(
    adminMod.resolveStudioQueueTriageShortcut({
      key: ' ',
      target: { tagName: 'BUTTON' },
    }),
    null,
  );

  // 2. Deterministic HTMLAudioElement pause & currentTime reset
  let pausedA = 0;
  let pausedB = 0;
  const fakeAudioA = {
    currentTime: 4.25,
    pause: () => {
      pausedA += 1;
    },
  };
  const fakeAudioB = {
    currentTime: 1.8,
    pause: () => {
      pausedB += 1;
    },
  };
  const fakeRoot = {
    querySelectorAll: (sel: string) => (sel === 'audio' ? [fakeAudioA, fakeAudioB] : []),
  };
  const resetCount = adminMod.pauseAndResetWorkspaceAudioElements(fakeRoot);
  assert.equal(resetCount, 2);
  assert.equal(pausedA, 1);
  assert.equal(pausedB, 1);
  assert.equal(fakeAudioA.currentTime, 0);
  assert.equal(fakeAudioB.currentTime, 0);

  // Verify AdultWorkspaceView wires pauseAndResetWorkspaceAudioElements on tab change & unmount/visibilitychange
  const adultWorkspaceSource = await readFile(adultWorkspacePath, 'utf8');
  assert.match(adultWorkspaceSource, /pauseAndResetWorkspaceAudioElements/);
  assert.equal(/\p{Extended_Pictographic}/u.test(adultWorkspaceSource), false);

  // 3. SSR check for data-testid="admin.queue-keyboard-hint" & data-triage-active="true"
  const queueItem1 = {
    id: '50000000-0000-4000-8000-000000000001',
    title: 'Nón lá',
    targetText: 'nón lá',
    topic: 'đồ vật',
    interactionMode: 'LISTEN_REPEAT',
    approvalTier: 'VALIDATED',
    status: 'DRAFT',
    promptImage: '/assets/4d/island-stage3-words-4d.png',
    modelAudio: '/audio/curated-vi/non-la.wav',
    mediaSource: 'HUMAN_RECORDED',
    mediaLicense: 'CC0-1.0',
    approvable: true,
    approvalBlockReason: null,
    reviewedById: null,
  };
  const queueItem2 = {
    ...queueItem1,
    id: '50000000-0000-4000-8000-000000000002',
    title: 'Con cá',
    targetText: 'con cá',
  };

  const html = ReactDomServer.renderToStaticMarkup(
    ReactMod.default.createElement(adminMod.AdminConsole, {
      userRole: 'ADMIN',
      busy: false,
      contentQueue: [queueItem1, queueItem2],
      contentTotalCount: 2,
      sampleBatches: [],
      adminExercises: [],
      emailLogs: [],
      adminUsers: [],
      opsMetrics: null,
      auditEvents: [],
      onFilterQueue: () => {},
      onDecideContentItem: () => {},
      onBulkDecideContentItems: () => {},
      onSubmitSampleBatch: () => {},
      onChangeExerciseStatus: () => {},
      onCreateAdminExercise: () => {},
    }),
  );

  assert.equal(html.includes('data-testid="admin.queue-keyboard-hint"'), true);
  assert.equal(html.includes('Phím tắt: J/K chuyển bài'), true);
  assert.equal(html.includes('data-triage-active="true"'), true);
  assert.equal(/\p{Extended_Pictographic}/u.test(html), false);
});
