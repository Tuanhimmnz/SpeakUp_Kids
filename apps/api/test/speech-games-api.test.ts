import 'reflect-metadata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ApiController, SafeErrorFilter } from '../src/http.js';
import { configureHttpSurface } from '../src/http-surface.js';
import { Platform } from '../src/platform.js';
import { issueAccessToken } from '../src/security.js';
import { buildDeterministicWav16kMono } from '../src/content-media.js';
import { fuseHybridLnVerdict } from '../src/ln-contrast-fusion.js';

const TEST_JWT_SECRET = 'test-secret-for-speech-games-api-32-chars-min';

function createFakePlatformWithInMemoryDb(tempPublicDir: string) {
  mkdirSync(resolve(tempPublicDir, 'audio'), { recursive: true });
  writeFileSync(
    resolve(tempPublicDir, 'audio', 'human-sample-fixture.wav'),
    buildDeterministicWav16kMono(600, 320),
  );
  writeFileSync(
    resolve(tempPublicDir, 'model-cat.wav'),
    buildDeterministicWav16kMono(600, 320),
  );
  writeFileSync(
    resolve(tempPublicDir, 'cat.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>',
  );

  const users = new Map<string, { id: string; email: string; role: string; status: string; tokenVersion: number }>();
  const children = new Map<
    string,
    {
      id: string;
      guardianId: string;
      nickname: string;
      ageBand: string;
      consentActive: boolean;
      dataEpoch: number;
      deletedAt: Date | null;
      createdAt: Date;
    }
  >();
  const assignments = new Map<string, { id: string; childId: string; specialistId: string; active: boolean }>();
  const exercises = new Map<
    string,
    {
      id: string;
      slug: string | null;
      title: string;
      targetText: string;
      acceptedAnswers: unknown;
      contentUnit: string;
      interactionMode: string;
      version: number;
      maxAttempts: number;
      modelAudio: string | null;
      promptImage: string | null;
      ageBands: string[];
      topic: string;
      difficulty: number;
      status: string;
      approvalTier: string;
      approved: boolean;
      enabled: boolean;
      mediaLicense: string | null;
      mediaSource: string | null;
      mediaMimeType: string | null;
      approvedById: string | null;
      approvedAt: Date | null;
      createdAt: Date;
      updatedAt: Date;
    }
  >();
  const plans = new Map<
    string,
    Array<{
      childId: string;
      dataEpoch: number;
      revision: number;
      exerciseIds: string[];
      pinnedExerciseId: string | null;
    }>
  >();
  const gameSessions = new Map<
    string,
    {
      id: string;
      childId: string;
      dataEpoch: number;
      clientSessionKey: string;
      gameType: string;
      mode: string;
      targetsSeen: number;
      targetsCompleted: number;
      starsEarned: number;
      soloVoiceTriggers: number;
      adultExactCount: number;
      adultCloseCount: number;
      adultRetryCount: number;
      techIssueCount: number;
      durationSec: number;
      completed: boolean;
      startedAt: Date;
      completedAt: Date | null;
    }
  >();

  let forUpdateLockCalls = 0;

  const tx = {
    $queryRaw: async () => {
      forUpdateLockCalls += 1;
      return [{ id: 'locked' }];
    },
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => users.get(where.id) ?? null,
    },
    childProfile: {
      findUnique: async ({ where }: { where: { id: string } }) => children.get(where.id) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const cur = children.get(where.id)!;
        const next = { ...cur, ...data };
        children.set(where.id, next);
        return next;
      },
    },
    consentEvent: {
      create: async ({ data }: { data: unknown }) => data,
    },
    specialistAssignment: {
      findFirst: async ({
        where,
      }: {
        where: { childId: string; specialistId: string; active: boolean; specialist?: { role?: { in: string[] } } };
      }) => {
        for (const a of assignments.values()) {
          if (a.childId === where.childId && a.specialistId === where.specialistId && a.active === where.active) {
            const specUser = users.get(a.specialistId);
            const allowedRoles = where.specialist?.role?.in ?? ['SPECIALIST', 'SUPERVISOR', 'THERAPIST', 'TEACHER'];
            if (specUser && allowedRoles.includes(specUser.role)) {
              return a;
            }
          }
        }
        return null;
      },
      updateMany: async ({ where, data }: { where: { childId: string }; data: { active: boolean } }) => {
        for (const [k, a] of assignments.entries()) {
          if (a.childId === where.childId) assignments.set(k, { ...a, active: data.active });
        }
      },
    },
    reviewRevision: { deleteMany: async () => ({ count: 0 }) },
    practicePlanRevision: {
      findFirst: async ({ where }: { where: { childId: string; dataEpoch: number } }) => {
        const list = (plans.get(where.childId) ?? []).filter(p => p.dataEpoch === where.dataEpoch);
        return list.sort((a, b) => b.revision - a.revision)[0] ?? null;
      },
      deleteMany: async ({ where }: { where: { childId: string } }) => {
        plans.delete(where.childId);
      },
    },
    practiceSchedule: { deleteMany: async () => ({ count: 0 }) },
    stickerUnlock: { deleteMany: async () => ({ count: 0 }) },
    practiceAttempt: {
      findMany: async () => [],
      updateMany: async () => ({ count: 0 }),
    },
    practiceSession: { updateMany: async () => ({ count: 0 }) },
    exercise: {
      findUnique: async ({ where }: { where: { id: string } }) => exercises.get(where.id) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const id = (data.id as string) ?? randomUUID();
        const row = {
          id,
          slug: (data.slug as string | null) ?? null,
          title: data.title as string,
          targetText: data.targetText as string,
          acceptedAnswers: data.acceptedAnswers,
          contentUnit: data.contentUnit as string,
          interactionMode: data.interactionMode as string,
          version: (data.version as number) ?? 1,
          maxAttempts: (data.maxAttempts as number) ?? 3,
          modelAudio: (data.modelAudio as string | null) ?? null,
          promptImage: (data.promptImage as string | null) ?? null,
          ageBands: (data.ageBands as string[]) ?? ['4-6', '7-8'],
          topic: (data.topic as string) ?? 'general',
          difficulty: (data.difficulty as number) ?? 1,
          status: (data.status as string) ?? 'DRAFT',
          // Default matches schema.prisma after V-15 fix ('DRAFT')
          approvalTier: (data.approvalTier as string) ?? 'DRAFT',
          approved: Boolean(data.approved),
          enabled: Boolean(data.enabled),
          mediaLicense: (data.mediaLicense as string | null) ?? null,
          mediaSource: (data.mediaSource as string | null) ?? null,
          mediaMimeType: (data.mediaMimeType as string | null) ?? null,
          approvedById: (data.approvedById as string | null) ?? null,
          approvedAt: (data.approvedAt as Date | null) ?? null,
          curriculumStage: (data.curriculumStage as string | null) ?? null,
          phonologicalPair: (data.phonologicalPair as string | null) ?? null,
          minimalPairText: (data.minimalPairText as string | null) ?? null,
          dialoguePrompt: (data.dialoguePrompt as string | null) ?? null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        exercises.set(id, row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const cur = exercises.get(where.id)!;
        const next = { ...cur, ...data };
        exercises.set(where.id, next);
        return next;
      },
      findMany: async ({
        where,
        take,
      }: {
        where: Record<string, unknown>;
        take?: number;
      }) => {
        let list = [...exercises.values()];
        if (where.approved !== undefined) list = list.filter(r => r.approved === where.approved);
        if (where.enabled !== undefined) list = list.filter(r => r.enabled === where.enabled);
        if (where.approvalTier && typeof where.approvalTier === 'object' && 'in' in where.approvalTier) {
          const tiers = (where.approvalTier as { in: string[] }).in;
          list = list.filter(r => tiers.includes(r.approvalTier));
        }
        if (where.ageBands && typeof where.ageBands === 'object' && 'has' in where.ageBands) {
          const band = (where.ageBands as { has: string }).has;
          list = list.filter(r => r.ageBands.includes(band));
        }
        if (where.modelAudio && typeof where.modelAudio === 'object' && 'not' in where.modelAudio) {
          list = list.filter(r => r.modelAudio !== null);
        }
        if (typeof where.contentUnit === 'string') {
          list = list.filter(r => r.contentUnit === where.contentUnit);
        } else if (where.contentUnit && typeof where.contentUnit === 'object' && 'in' in where.contentUnit) {
          const units = (where.contentUnit as { in: string[] }).in;
          list = list.filter(r => units.includes(r.contentUnit));
        }
        if (where.id && typeof where.id === 'object') {
          if ('in' in where.id) {
            const ids = (where.id as { in: string[] }).in;
            list = list.filter(r => ids.includes(r.id));
          }
          if ('notIn' in where.id) {
            const notIds = (where.id as { notIn: string[] }).notIn;
            list = list.filter(r => !notIds.includes(r.id));
          }
        }
        list.sort(
          (a, b) =>
            a.approvalTier.localeCompare(b.approvalTier) ||
            a.difficulty - b.difficulty ||
            a.id.localeCompare(b.id),
        );
        return typeof take === 'number' ? list.slice(0, take) : list;
      },
    },
    gameSession: {
      findUnique: async ({
        where,
      }: {
        where: { childId_clientSessionKey: { childId: string; clientSessionKey: string } };
      }) => {
        const key = `${where.childId_clientSessionKey.childId}:${where.childId_clientSessionKey.clientSessionKey}`;
        return gameSessions.get(key) ?? null;
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = {
          id: randomUUID(),
          childId: data.childId as string,
          dataEpoch: data.dataEpoch as number,
          clientSessionKey: data.clientSessionKey as string,
          gameType: data.gameType as string,
          mode: data.mode as string,
          targetsSeen: data.targetsSeen as number,
          targetsCompleted: data.targetsCompleted as number,
          starsEarned: data.starsEarned as number,
          soloVoiceTriggers: data.soloVoiceTriggers as number,
          adultExactCount: data.adultExactCount as number,
          adultCloseCount: data.adultCloseCount as number,
          adultRetryCount: data.adultRetryCount as number,
          techIssueCount: data.techIssueCount as number,
          durationSec: data.durationSec as number,
          completed: Boolean(data.completed),
          startedAt: new Date(),
          completedAt: (data.completedAt as Date | null) ?? null,
        };
        gameSessions.set(`${row.childId}:${row.clientSessionKey}`, row);
        return row;
      },
      findMany: async ({
        where,
      }: {
        where: { childId: string; dataEpoch: number; startedAt: { gte: Date } };
      }) => {
        return [...gameSessions.values()].filter(
          s =>
            s.childId === where.childId &&
            s.dataEpoch === where.dataEpoch &&
            s.startedAt >= where.startedAt.gte
        );
      },
      deleteMany: async ({ where }: { where: { childId: string } }) => {
        for (const [k, s] of gameSessions.entries()) {
          if (s.childId === where.childId) gameSessions.delete(k);
        }
      },
    },
  };

  const platform = Object.create(Platform.prototype) as Platform;
  Object.assign(platform, {
    jwtSecret: TEST_JWT_SECRET,
    webPublicDir: tempPublicDir,
    db: {
      ...tx,
      $transaction: async <T>(fn: (transaction: typeof tx) => Promise<T>) => fn(tx),
    },
  });

  return {
    platform,
    users,
    children,
    assignments,
    exercises,
    plans,
    gameSessions,
    getForUpdateLockCalls: () => forUpdateLockCalls,
  };
}

test('G9-04 B08, B09, B11, B12, B14, B15: In-memory fake-DB HTTP surface test for Speech Games endpoints', async () => {
  const tempPublicDir = resolve('.local', `tmp-speech-games-test-${randomUUID()}`);
  const ctx = createFakePlatformWithInMemoryDb(tempPublicDir);

  const guardianAId = randomUUID();
  const guardianBId = randomUUID();
  const specialistActiveId = randomUUID();
  const specialistRevokedId = randomUUID();
  const contentAdminId = randomUUID();
  const supportOpsId = randomUUID();
  const securityAuditorId = randomUUID();
  const adminId = randomUUID();

  ctx.users.set(guardianAId, { id: guardianAId, email: 'ga@test.local', role: 'PARENT', status: 'ACTIVE', tokenVersion: 1 });
  ctx.users.set(guardianBId, { id: guardianBId, email: 'gb@test.local', role: 'PARENT', status: 'ACTIVE', tokenVersion: 1 });
  ctx.users.set(specialistActiveId, { id: specialistActiveId, email: 'spec1@test.local', role: 'THERAPIST', status: 'ACTIVE', tokenVersion: 1 });
  ctx.users.set(specialistRevokedId, { id: specialistRevokedId, email: 'spec2@test.local', role: 'SPECIALIST', status: 'ACTIVE', tokenVersion: 1 });
  ctx.users.set(contentAdminId, { id: contentAdminId, email: 'ca@test.local', role: 'CONTENT_ADMIN', status: 'ACTIVE', tokenVersion: 1 });
  ctx.users.set(supportOpsId, { id: supportOpsId, email: 'ops@test.local', role: 'SUPPORT_OPS', status: 'ACTIVE', tokenVersion: 1 });
  ctx.users.set(securityAuditorId, { id: securityAuditorId, email: 'aud@test.local', role: 'SECURITY_AUDITOR', status: 'ACTIVE', tokenVersion: 1 });
  ctx.users.set(adminId, { id: adminId, email: 'adm@test.local', role: 'ADMIN', status: 'ACTIVE', tokenVersion: 1 });

  const childId = randomUUID();
  const noConsentChildId = randomUUID();
  const deletedChildId = randomUUID();

  ctx.children.set(childId, {
    id: childId,
    guardianId: guardianAId,
    nickname: 'Bé An',
    ageBand: '4-6',
    consentActive: true,
    dataEpoch: 1,
    deletedAt: null,
    createdAt: new Date(),
  });
  ctx.children.set(noConsentChildId, {
    id: noConsentChildId,
    guardianId: guardianAId,
    nickname: 'Bé Bình',
    ageBand: '4-6',
    consentActive: false,
    dataEpoch: 0,
    deletedAt: null,
    createdAt: new Date(),
  });
  ctx.children.set(deletedChildId, {
    id: deletedChildId,
    guardianId: guardianAId,
    nickname: 'deleted',
    ageBand: 'removed',
    consentActive: false,
    dataEpoch: 2,
    deletedAt: new Date(),
    createdAt: new Date(),
  });

  ctx.assignments.set('a1', { id: randomUUID(), childId, specialistId: specialistActiveId, active: true });
  ctx.assignments.set('a2', { id: randomUUID(), childId, specialistId: specialistRevokedId, active: false });

  @Module({
    controllers: [ApiController],
    providers: [{ provide: Platform, useValue: ctx.platform }],
  })
  class TestGameApiModule {}

  const app = await NestFactory.create(TestGameApiModule, { logger: false });
  configureHttpSurface(app);
  app.useGlobalFilters(new SafeErrorFilter());
  await app.listen(0, '127.0.0.1');

  const tokenFor = (userId: string) => {
    const u = ctx.users.get(userId)!;
    return issueAccessToken(u.id, TEST_JWT_SECRET, { role: u.role, tokenVersion: u.tokenVersion });
  };

  try {
    const address = app.getHttpServer().address();
    const baseUrl = `http://127.0.0.1:${address.port}/v1`;

    // 2. V-15 runtime check: creating a draft exercise via POST /v1/admin/exercises sets approvalTier = 'DRAFT'
    const draftRes = await fetch(`${baseUrl}/admin/exercises`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenFor(contentAdminId)}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: 'Bài nháp kiểm tra V-15',
        targetText: 'con gà',
        acceptedAnswers: ['con gà'],
        contentUnit: 'WORD',
        interactionMode: 'LISTEN_REPEAT',
        maxAttempts: 3,
        ageBands: ['4-6'],
        modelAudio: '/model-cat.wav',
        promptImage: '/cat.svg',
        mediaLicense: 'CC0-1.0',
        mediaSource: 'internal',
      }),
    });
    assert.equal(draftRes.status, 201);
    const createdDraft = (await draftRes.json()) as { id: string; status: string; approved: boolean };
    assert.equal(createdDraft.status, 'DRAFT');
    assert.equal(createdDraft.approved, false);
    assert.equal(ctx.exercises.get(createdDraft.id)?.approvalTier, 'DRAFT');

    // 3. B08: < 5 approved exercises -> 200 with available: false
    const emptyContentRes = await fetch(`${baseUrl}/children/${childId}/game-content?game=G1`, {
      headers: { Authorization: `Bearer ${tokenFor(guardianAId)}` },
    });
    assert.equal(emptyContentRes.status, 200);
    const emptyContent = (await emptyContentRes.json()) as { available: boolean; items: unknown[]; reason: string };
    assert.equal(emptyContent.available, false);
    assert.equal(emptyContent.items.length, 0);
    assert.ok(emptyContent.reason.length > 5);

    // 4. Seed 6 approved WORD exercises + 2 approved PHRASE exercises + 1 VALIDATED (unapproved) + 1 missing audio
    const wordIds: string[] = [];
    const wordTexts = ['mèo', 'cá', 'gà', 'chó', 'vịt', 'thỏ'];
    for (let i = 0; i < wordTexts.length; i++) {
      const id = randomUUID();
      wordIds.push(id);
      ctx.exercises.set(id, {
        id,
        slug: `word-${i}`,
        title: `Từ ${wordTexts[i]}`,
        targetText: wordTexts[i],
        acceptedAnswers: [wordTexts[i]],
        contentUnit: 'WORD',
        interactionMode: 'LISTEN_REPEAT',
        version: 1,
        maxAttempts: 3,
        modelAudio: '/audio/human-sample-fixture.wav',
        promptImage: '/cat.svg',
        ageBands: ['4-6', '7-8'],
        topic: 'animals',
        difficulty: 1,
        status: 'APPROVED',
        approvalTier: i < 3 ? 'REVIEWED' : 'SAMPLED',
        approved: true,
        enabled: true,
        mediaLicense: 'CC0-1.0',
        mediaSource: 'HUMAN_RECORDED',
        mediaMimeType: 'audio/wav',
        approvedById: adminId,
        approvedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    }

    const phraseId1 = randomUUID();
    ctx.exercises.set(phraseId1, {
      id: phraseId1,
      slug: 'phrase-1',
      title: 'Cụm từ con mèo trắng',
      targetText: 'con mèo trắng',
      acceptedAnswers: ['con mèo trắng'],
      contentUnit: 'PHRASE',
      interactionMode: 'LISTEN_REPEAT',
      version: 1,
      maxAttempts: 3,
      modelAudio: '/audio/human-sample-fixture.wav',
      promptImage: '/cat.svg',
      ageBands: ['4-6'],
      topic: 'animals',
      difficulty: 2,
      status: 'APPROVED',
      approvalTier: 'REVIEWED',
      approved: true,
      enabled: true,
      mediaLicense: 'CC0-1.0',
      mediaSource: 'HUMAN_RECORDED',
      mediaMimeType: 'audio/wav',
      approvedById: adminId,
      approvedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // SP-02: /model-cat.wav sine tone fixture must be excluded even if legacy row is marked APPROVED
    const sineToneLegacyId = randomUUID();
    ctx.exercises.set(sineToneLegacyId, {
      id: sineToneLegacyId,
      slug: 'legacy-sine-tone',
      title: 'Âm sine giả lập cũ',
      targetText: 'bò',
      acceptedAnswers: ['bò'],
      contentUnit: 'WORD',
      interactionMode: 'LISTEN_REPEAT',
      version: 1,
      maxAttempts: 3,
      modelAudio: '/model-cat.wav',
      promptImage: '/cat.svg',
      ageBands: ['4-6'],
      topic: 'animals',
      difficulty: 1,
      status: 'APPROVED',
      approvalTier: 'REVIEWED',
      approved: true,
      enabled: true,
      mediaLicense: 'CC0-1.0',
      mediaSource: 'HUMAN_RECORDED',
      mediaMimeType: 'audio/wav',
      approvedById: adminId,
      approvedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // Unapproved VALIDATED item and missing-audio item must never appear
    const validatedId = randomUUID();
    ctx.exercises.set(validatedId, {
      id: validatedId,
      slug: 'unapproved-validated',
      title: 'Chưa duyệt',
      targetText: 'voi',
      acceptedAnswers: ['voi'],
      contentUnit: 'WORD',
      interactionMode: 'LISTEN_REPEAT',
      version: 1,
      maxAttempts: 3,
      modelAudio: '/model-cat.wav',
      promptImage: '/cat.svg',
      ageBands: ['4-6'],
      topic: 'animals',
      difficulty: 1,
      status: 'VALIDATED',
      approvalTier: 'VALIDATED',
      approved: false,
      enabled: true,
      mediaLicense: 'CC0-1.0',
      mediaSource: 'internal',
      mediaMimeType: 'audio/wav',
      approvedById: null,
      approvedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const missingAudioId = randomUUID();
    ctx.exercises.set(missingAudioId, {
      id: missingAudioId,
      slug: 'missing-audio',
      title: 'Thiếu file âm thanh',
      targetText: 'hổ',
      acceptedAnswers: ['hổ'],
      contentUnit: 'WORD',
      interactionMode: 'LISTEN_REPEAT',
      version: 1,
      maxAttempts: 3,
      modelAudio: '/does-not-exist-anywhere.wav',
      promptImage: '/cat.svg',
      ageBands: ['4-6'],
      topic: 'animals',
      difficulty: 1,
      status: 'APPROVED',
      approvalTier: 'REVIEWED',
      approved: true,
      enabled: true,
      mediaLicense: 'CC0-1.0',
      mediaSource: 'internal',
      mediaMimeType: 'audio/wav',
      approvedById: adminId,
      approvedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    // Add active PracticePlanRevision with 2 exercises
    ctx.plans.set(childId, [
      {
        childId,
        dataEpoch: 1,
        revision: 1,
        exerciseIds: [wordIds[0], phraseId1],
        pinnedExerciseId: wordIds[0],
      },
    ]);

    // 5. B08 & B09: G1 returns available: true with PLAN items first + RANDOM items (WORD and PHRASE <= 4 syllables)
    const g1Res = await fetch(`${baseUrl}/children/${childId}/game-content?game=G1`, {
      headers: { Authorization: `Bearer ${tokenFor(guardianAId)}` },
    });
    assert.equal(g1Res.status, 200);
    const g1Body = (await g1Res.json()) as {
      available: boolean;
      items: Array<{ exerciseId: string; contentUnit: string; source: string }>;
    };
    assert.equal(g1Body.available, true);
    assert.equal(g1Body.items.length, 7); // 6 WORD + 1 PHRASE (validated & missing-audio excluded!)
    assert.equal(g1Body.items[0]?.exerciseId, wordIds[0]);
    assert.equal(g1Body.items[0]?.source, 'PLAN');
    assert.equal(g1Body.items[1]?.exerciseId, phraseId1);
    assert.equal(g1Body.items[1]?.source, 'PLAN');
    assert.equal(g1Body.items.some(i => i.exerciseId === validatedId), false);
    assert.equal(g1Body.items.some(i => i.exerciseId === missingAudioId), false);
    assert.equal(g1Body.items.some(i => i.exerciseId === sineToneLegacyId), false);

    // G2 returns ONLY WORD items
    const g2Res = await fetch(`${baseUrl}/children/${childId}/game-content?game=G2`, {
      headers: { Authorization: `Bearer ${tokenFor(specialistActiveId)}` },
    });
    assert.equal(g2Res.status, 200);
    const g2Body = (await g2Res.json()) as {
      available: boolean;
      items: Array<{ exerciseId: string; contentUnit: string }>;
    };
    assert.equal(g2Body.available, true);
    assert.equal(g2Body.items.length, 6);
    assert.equal(g2Body.items.every(i => i.contentUnit === 'WORD'), true);

    // 6. B11: POST /v1/children/:id/game-sessions idempotency (201 on first, 200 on duplicate clientSessionKey)
    const clientSessionKey = randomUUID();
    const sessionPayload = {
      clientSessionKey,
      gameType: 'G1',
      mode: 'ADULT_CONFIRM',
      targetsSeen: 7,
      targetsCompleted: 7,
      starsEarned: 7,
      soloVoiceTriggers: 0,
      adultExactCount: 5,
      adultCloseCount: 1,
      adultRetryCount: 1,
      techIssueCount: 0,
      durationSec: 140,
      completed: true,
    };

    const post1 = await fetch(`${baseUrl}/children/${childId}/game-sessions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenFor(guardianAId)}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(sessionPayload),
    });
    assert.equal(post1.status, 201);
    const createdSession = (await post1.json()) as { id: string; starsEarned: number };
    assert.equal(createdSession.starsEarned, 7);

    const post2 = await fetch(`${baseUrl}/children/${childId}/game-sessions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenFor(guardianAId)}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(sessionPayload),
    });
    assert.equal(post2.status, 200);
    const replayedSession = (await post2.json()) as { id: string };
    assert.equal(replayedSession.id, createdSession.id);
    assert.equal(ctx.gameSessions.size, 1);

    // Conflicting gameType with same clientSessionKey -> 409 IDEMPOTENCY_CONFLICT
    const conflictPost = await fetch(`${baseUrl}/children/${childId}/game-sessions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenFor(guardianAId)}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ...sessionPayload, gameType: 'G2' }),
    });
    assert.equal(conflictPost.status, 409);

    // 7. B12: Boundary validation (targetsCompleted > targetsSeen, durationSec < 0 or > 900, targetsSeen > 20 -> 400)
    for (const badPayload of [
      { ...sessionPayload, clientSessionKey: randomUUID(), targetsSeen: 4, targetsCompleted: 5 },
      { ...sessionPayload, clientSessionKey: randomUUID(), durationSec: -5 },
      { ...sessionPayload, clientSessionKey: randomUUID(), durationSec: 901 },
      { ...sessionPayload, clientSessionKey: randomUUID(), targetsSeen: 21 },
    ]) {
      const badRes = await fetch(`${baseUrl}/children/${childId}/game-sessions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenFor(guardianAId)}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(badPayload),
      });
      assert.equal(badRes.status, 400);
    }

    // 8. GET /v1/children/:id/game-summary returns exact aggregated counts and 0 '%'
    const summaryRes = await fetch(`${baseUrl}/children/${childId}/game-summary?days=7`, {
      headers: { Authorization: `Bearer ${tokenFor(specialistActiveId)}` },
    });
    assert.equal(summaryRes.status, 200);
    const summaryBody = (await summaryRes.json()) as {
      totalSessions: number;
      completedSessions: number;
      totalStarsEarned: number;
      byGame: { G1: { sessions: number; starsEarned: number } };
      byMode: { ADULT_CONFIRM: { adultExactCount: number; adultCloseCount: number } };
    };
    assert.equal(summaryBody.totalSessions, 1);
    assert.equal(summaryBody.completedSessions, 1);
    assert.equal(summaryBody.totalStarsEarned, 7);
    assert.equal(summaryBody.byGame.G1.sessions, 1);
    assert.equal(summaryBody.byMode.ADULT_CONFIRM.adultExactCount, 5);
    assert.equal(summaryBody.byMode.ADULT_CONFIRM.adultCloseCount, 1);
    assert.equal(JSON.stringify(summaryBody).includes('%'), false);

    // 9. B15: Role & ownership matrix across all 3 endpoints
    const forbiddenActors = [
      guardianBId,
      specialistRevokedId,
      contentAdminId,
      supportOpsId,
      securityAuditorId,
      adminId,
    ];
    for (const actorId of forbiddenActors) {
      const tok = tokenFor(actorId);
      const r1 = await fetch(`${baseUrl}/children/${childId}/game-content?game=G1`, {
        headers: { Authorization: `Bearer ${tok}` },
      });
      assert.equal(r1.status, 404, `Actor ${actorId} must get 404 on game-content`);

      const r2 = await fetch(`${baseUrl}/children/${childId}/game-sessions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...sessionPayload, clientSessionKey: randomUUID() }),
      });
      assert.equal(r2.status, 404, `Actor ${actorId} must get 404 on game-sessions`);

      const r3 = await fetch(`${baseUrl}/children/${childId}/game-summary?days=7`, {
        headers: { Authorization: `Bearer ${tok}` },
      });
      assert.equal(r3.status, 404, `Actor ${actorId} must get 404 on game-summary`);
    }

    // 10. B14: Consent required (409) & Deleted child (404) & Consent revocation wipes gameSessions
    const noConsentRes = await fetch(`${baseUrl}/children/${noConsentChildId}/game-content?game=G1`, {
      headers: { Authorization: `Bearer ${tokenFor(guardianAId)}` },
    });
    assert.equal(noConsentRes.status, 409);

    const deletedRes = await fetch(`${baseUrl}/children/${deletedChildId}/game-content?game=G1`, {
      headers: { Authorization: `Bearer ${tokenFor(guardianAId)}` },
    });
    assert.equal(deletedRes.status, 404);

    // Revoke consent on childId -> wipes gameSessions and increments dataEpoch
    const locksBeforeRevoke = ctx.getForUpdateLockCalls();
    const revokeRes = await fetch(`${baseUrl}/children/${childId}/consent`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${tokenFor(guardianAId)}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ granted: false, version: 'audio-practice-v1' }),
    });
    assert.equal(revokeRes.status, 200);
    assert.equal(ctx.gameSessions.size, 0);

    // Confirm FOR UPDATE lock was called on mutating child operations (POST /game-sessions, PUT /consent)
    // while read-only GETs skip FOR UPDATE (B-01)
    assert.ok(ctx.getForUpdateLockCalls() > locksBeforeRevoke);
    assert.ok(ctx.getForUpdateLockCalls() >= 5);
  } finally {
    await app.close();
    rmSync(tempPublicDir, { recursive: true, force: true });
  }
});

test('V32 [P1-01 & P2-01]: gameContent take=650 reaches STAGE_5_DIALOGUE_STORY beyond 450 lower-difficulty rows and preserves explicit ?exerciseIds= ahead of plan.exerciseIds', async () => {
  const tempPublicDir = resolve('.local', 'tmp-v32-game-stage5-test-' + randomUUID());
  try {
    const ctx = createFakePlatformWithInMemoryDb(tempPublicDir);
    const dbEx = (ctx.platform as unknown as { db: { exercise: { create: (arg: { data: Record<string, unknown> }) => Promise<unknown> } } }).db.exercise;
    const guardianId = randomUUID();
    const childId = randomUUID();
    ctx.users.set(guardianId, {
      id: guardianId,
      email: 'v32.parent@example.com',
      role: 'PARENT',
      status: 'ACTIVE',
      tokenVersion: 0,
    });
    ctx.children.set(childId, {
      id: childId,
      guardianId,
      nickname: 'Bé V32',
      ageBand: '4-6',
      consentActive: true,
      dataEpoch: 1,
      deletedAt: null,
      createdAt: new Date(),
    });

    // Seed 450 difficulty=1..3 WORD rows so take:400 would have starved difficulty=5 STAGE_5 rows
    let explicitWordId = '';
    let planMinimalPairId = '';
    for (let i = 0; i < 450; i++) {
      const id = `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`;
      if (i === 0) explicitWordId = id;
      if (i === 1) planMinimalPairId = id;
      await dbEx.create({
        data: {
          id,
          slug: `w-${i + 1}`,
          title: `Từ ${i + 1}`,
          targetText: i === 1 ? 'nón lá' : 'quả cam',
          acceptedAnswers: [i === 1 ? 'nón lá' : 'quả cam'],
          contentUnit: 'WORD',
          interactionMode: 'LISTEN_REPEAT',
          modelAudio: '/audio/human-sample-fixture.wav',
          promptImage: '/cat.svg',
          ageBands: ['4-6', '7-8'],
          topic: 'trái cây',
          difficulty: (i % 3) + 1,
          status: 'APPROVED',
          approvalTier: 'REVIEWED',
          approved: true,
          enabled: true,
          mediaLicense: 'CC0-1.0',
          mediaSource: 'HUMAN_RECORDED',
          mediaMimeType: 'audio/wav',
          curriculumStage: 'STAGE_1_ARTICULATION',
          minimalPairText: i === 1 ? 'lá non' : null,
        },
      });
    }

    // Seed 6 STAGE_5_DIALOGUE_STORY rows at difficulty=5 (positions 451..456)
    for (let k = 0; k < 6; k++) {
      const id = `00000000-0000-4000-8000-${String(500 + k).padStart(12, '0')}`;
      await dbEx.create({
        data: {
          id,
          slug: `s5-${k + 1}`,
          title: `Truyện ${k + 1}`,
          targetText: 'con chào ông bà đi học về ạ',
          acceptedAnswers: ['con chào ông bà đi học về ạ'],
          contentUnit: 'SENTENCE',
          interactionMode: 'LISTEN_REPEAT',
          modelAudio: '/audio/human-sample-fixture.wav',
          promptImage: '/cat.svg',
          ageBands: ['4-6', '7-8'],
          topic: 'gia đình',
          difficulty: 5,
          status: 'APPROVED',
          approvalTier: 'REVIEWED',
          approved: true,
          enabled: true,
          mediaLicense: 'CC0-1.0',
          mediaSource: 'HUMAN_RECORDED',
          mediaMimeType: 'audio/wav',
          curriculumStage: 'STAGE_5_DIALOGUE_STORY',
          dialoguePrompt: 'Khi đi học về gặp ông bà, con nói thế nào?',
        },
      });
    }

    // 1. [P1-01] G3 with stage=STAGE_5_DIALOGUE_STORY reaches all 6 STAGE_5 rows past index 450
    const g3Stage5 = await ctx.platform.gameContent(childId, guardianId, {
      game: 'G3',
      stage: 'STAGE_5_DIALOGUE_STORY',
    });
    assert.equal(g3Stage5.available, true);
    assert.equal(g3Stage5.items[0]?.curriculumStage, 'STAGE_5_DIALOGUE_STORY');
    assert.equal(
      g3Stage5.items.filter(it => it.curriculumStage === 'STAGE_5_DIALOGUE_STORY').length,
      6,
    );

    // 2. [P2-01] Explicit ?exerciseIds= stays at index 0 even when plan.exerciseIds has minimalPairText (+2)
    ctx.plans.set(childId, [
      {
        childId,
        dataEpoch: 1,
        revision: 1,
        exerciseIds: [planMinimalPairId],
        pinnedExerciseId: null,
      },
    ]);
    const g1Explicit = await ctx.platform.gameContent(childId, guardianId, {
      game: 'G1',
      exerciseIds: explicitWordId,
    });
    assert.equal(g1Explicit.available, true);
    assert.equal(g1Explicit.items[0]?.exerciseId, explicitWordId);
  } finally {
    rmSync(tempPublicDir, { recursive: true, force: true });
  }
});

test('V35 [P0-LN]: Hybrid contrastive fusion catches ASR LM autocorrect, abstains in UNSURE band, and returns 0 stars on NO_SPEECH', async () => {
  const { fuseHybridLnVerdict } = await import('../src/ln-contrast-fusion.js');

  const caughtAutocorrect = fuseHybridLnVerdict({
    targetText: 'nửa',
    acceptedAnswers: ['nửa'],
    explicitFoilText: 'lửa',
    rawTranscript: 'nửa',
    speechDetected: true,
    ageBand: '4-6',
    targetLogProb: -2.12,
    foilLogProb: -0.7,
    contrastMargin: -1.42,
  });
  assert.equal(caughtAutocorrect.focusVerdict, 'FOIL_HEARD');
  assert.equal(caughtAutocorrect.errorDirection, 'N_TO_L');
  assert.equal(caughtAutocorrect.starsDelta, 0);
  assert.equal(caughtAutocorrect.outcome, 'EFFORT_RETRY');
  assert.equal(caughtAutocorrect.evidence, 'ASR_CONTRAST');

  const unsureTurn = fuseHybridLnVerdict({
    targetText: 'nồi',
    acceptedAnswers: ['nồi'],
    explicitFoilText: 'lồi',
    rawTranscript: 'nồi',
    speechDetected: true,
    ageBand: '4-6',
    targetLogProb: -0.91,
    foilLogProb: -1.0,
    contrastMargin: 0.09,
  });
  assert.equal(unsureTurn.focusVerdict, 'UNSURE');
  assert.equal(unsureTurn.requiresAdultConfirm, true);
  assert.equal(unsureTurn.starsDelta, 0);

  const weakEvidenceTurn = fuseHybridLnVerdict({
    targetText: 'nón',
    acceptedAnswers: ['nón'],
    rawTranscript: 'nón',
    speechDetected: true,
    ageBand: '4-6',
    targetLogProb: -0.25,
    foilLogProb: -2.15,
    contrastMargin: 1.9,
  });
  assert.equal(weakEvidenceTurn.focusVerdict, 'TARGET_HEARD');
  assert.equal(weakEvidenceTurn.evidence, 'ASR_WEAK');
  assert.equal(weakEvidenceTurn.starsDelta, 2);

  const silentTurn = fuseHybridLnVerdict({
    targetText: 'nón',
    acceptedAnswers: ['nón'],
    rawTranscript: '',
    speechDetected: false,
    ageBand: '4-6',
    targetLogProb: null,
    foilLogProb: null,
    contrastMargin: null,
  });
  assert.equal(silentTurn.focusVerdict, 'NO_SPEECH');
  assert.equal(silentTurn.starsDelta, 0);
});

test('V38: Non-L/N 2AFC contrast fusion catches LM autocorrect on TR/CH, S/X & Hỏi/Ngã minimal pairs while preserving standard alignment without contrast', () => {
  const trChTargetHeard = fuseHybridLnVerdict({
    targetText: 'cây tre',
    acceptedAnswers: ['cây tre'],
    explicitFoilText: 'cây che',
    rawTranscript: 'cây tre',
    speechDetected: true,
    ageBand: '4-6',
    targetLogProb: -0.32,
    foilLogProb: -1.85,
    contrastMargin: 1.53,
  });
  assert.equal(trChTargetHeard.focusVerdict, 'TARGET_HEARD');
  assert.equal(trChTargetHeard.outcome, 'BULLSEYE');
  assert.equal(trChTargetHeard.starsDelta, 2);
  assert.equal(trChTargetHeard.evidence, 'ASR_CONTRAST');

  const trChAutocorrectCaught = fuseHybridLnVerdict({
    targetText: 'cây tre',
    acceptedAnswers: ['cây tre'],
    explicitFoilText: 'cây che',
    rawTranscript: 'cây tre',
    speechDetected: true,
    ageBand: '4-6',
    targetLogProb: -2.1,
    foilLogProb: -0.38,
    contrastMargin: -1.72,
  });
  assert.equal(trChAutocorrectCaught.focusVerdict, 'FOIL_HEARD');
  assert.equal(trChAutocorrectCaught.outcome, 'EFFORT_RETRY');
  assert.equal(trChAutocorrectCaught.starsDelta, 0);

  const sxUnsureAbstain = fuseHybridLnVerdict({
    targetText: 'hoa sen',
    acceptedAnswers: ['hoa sen'],
    explicitFoilText: 'hoa xen',
    rawTranscript: 'hoa sen',
    speechDetected: true,
    ageBand: '7-8',
    targetLogProb: -0.88,
    foilLogProb: -0.96,
    contrastMargin: 0.08,
  });
  assert.equal(sxUnsureAbstain.focusVerdict, 'UNSURE');
  assert.equal(sxUnsureAbstain.requiresAdultConfirm, true);
  assert.equal(sxUnsureAbstain.starsDelta, 0);

  const plainNonContrast = fuseHybridLnVerdict({
    targetText: 'cây tre',
    acceptedAnswers: ['cây tre'],
    rawTranscript: 'cây tre',
    speechDetected: true,
    ageBand: '4-6',
    targetLogProb: null,
    foilLogProb: null,
    contrastMargin: null,
  });
  assert.equal(plainNonContrast.outcome, 'BULLSEYE');
  assert.equal(plainNonContrast.starsDelta, 2);
  assert.equal(plainNonContrast.requiresAdultConfirm, false);
});
