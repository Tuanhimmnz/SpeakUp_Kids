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
import { canRolePerform, issueAccessToken } from '../src/security.js';
import { buildDeterministicWav16kMono } from '../src/content-media.js';

const TEST_JWT_SECRET = 'test-secret-for-v30-admin-cms-360-and-voice-games-32c';

test('V30 RBAC: CHILD_ADMIN_ALL is granted strictly to ADMIN while CHILD_READ_OWNED remains isolated', () => {
  assert.equal(canRolePerform('ADMIN', 'CHILD_ADMIN_ALL'), true);
  assert.equal(canRolePerform('PARENT', 'CHILD_ADMIN_ALL'), false);
  assert.equal(canRolePerform('CO_GUARDIAN', 'CHILD_ADMIN_ALL'), false);
  assert.equal(canRolePerform('CONTENT_EDITOR', 'CHILD_ADMIN_ALL'), false);
  assert.equal(canRolePerform('SPECIALIST', 'CHILD_ADMIN_ALL'), false);
  assert.equal(canRolePerform('AUDITOR', 'CHILD_ADMIN_ALL'), false);

  assert.equal(canRolePerform('ADMIN', 'CHILD_READ_OWNED'), false);
  assert.equal(canRolePerform('PARENT', 'CHILD_READ_OWNED'), true);
});

test('V30 Master Admin CMS 360° & Live Game Voice Turn HTTP Surface', async () => {
  const tempPublicDir = resolve('.local', `tmp-v30-admin-360-${randomUUID()}`);
  mkdirSync(resolve(tempPublicDir, 'audio', 'curriculum-v30'), { recursive: true });
  mkdirSync(resolve(tempPublicDir, 'assets', '4d'), { recursive: true });

  const sampleWavBytes = buildDeterministicWav16kMono(700, 360);
  writeFileSync(resolve(tempPublicDir, 'audio', 'curriculum-v30', 'stage1-la.wav'), sampleWavBytes);
  writeFileSync(
    resolve(tempPublicDir, 'assets', '4d', 'mouth-l-alveolar-4d.png'),
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]),
  );
  writeFileSync(
    resolve(tempPublicDir, 'cat.svg'),
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>',
  );

  const users = new Map<string, Record<string, unknown>>();
  const children = new Map<string, Record<string, unknown>>();
  const exercises = new Map<string, Record<string, unknown>>();
  const attempts = new Map<string, Record<string, unknown>>();
  const gameSessions = new Map<string, Record<string, unknown>>();
  const stickers = new Map<string, Array<Record<string, unknown>>>();
  const plans = new Map<string, Array<Record<string, unknown>>>();
  const auditEvents: Array<Record<string, unknown>> = [];

  const adminId = randomUUID();
  const editorId = randomUUID();
  const parentAId = randomUUID();
  const parentBId = randomUUID();

  users.set(adminId, {
    id: adminId,
    email: 'admin@speakup.local',
    displayName: 'Admin Tổng',
    role: 'ADMIN',
    status: 'ACTIVE',
    tokenVersion: 1,
  });
  users.set(editorId, {
    id: editorId,
    email: 'editor@speakup.local',
    displayName: 'Biên tập viên',
    role: 'CONTENT_EDITOR',
    status: 'ACTIVE',
    tokenVersion: 1,
  });
  users.set(parentAId, {
    id: parentAId,
    email: 'parent.a@speakup.local',
    displayName: 'Phụ huynh A',
    role: 'PARENT',
    status: 'ACTIVE',
    tokenVersion: 1,
  });
  users.set(parentBId, {
    id: parentBId,
    email: 'parent.b@speakup.local',
    displayName: 'Phụ huynh B',
    role: 'PARENT',
    status: 'ACTIVE',
    tokenVersion: 1,
  });

  const childAId = randomUUID();
  children.set(childAId, {
    id: childAId,
    guardianId: parentAId,
    nickname: 'Bé Chích Bông',
    ageBand: '4-6',
    currentStage: 'STAGE_2_SYLLABLE_TONE',
    focusPhonemePairs: ['l/n', 'tr/ch'],
    guardianNotes: 'Bé thích nghe giọng đọc chậm 0.8x',
    assentGrantedAt: null,
    consentActive: true,
    dataEpoch: 1,
    deletedAt: null,
    createdAt: new Date(),
  });

  const exStage2Id = randomUUID();
  const exStage4Id = randomUUID();
  exercises.set(exStage2Id, {
    id: exStage2Id,
    slug: 'v30-stage2-la-na',
    title: 'Cặp tối thiểu: lá - ná',
    targetText: 'chiếc lá',
    acceptedAnswers: ['chiếc lá', 'lá'],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    curriculumStage: 'STAGE_2_SYLLABLE_TONE',
    phonologicalPair: 'l/n',
    minimalPairText: 'ná',
    articulatoryCue: {
      tonguePlacement: 'Chạm nhẹ đầu lưỡi lên gờ lợi trên rồi bật xuống.',
      lipShape: 'Miệng mở tự nhiên.',
      airflowGuide: 'Hơi thoát qua hai bên lưỡi.',
      mouthAsset4d: '/assets/4d/mouth-l-alveolar-4d.png',
    },
    dialoguePrompt: null,
    version: 1,
    maxAttempts: 5,
    modelAudio: '/audio/curriculum-v30/stage1-la.wav',
    promptImage: '/assets/4d/mouth-l-alveolar-4d.png',
    ageBands: ['4-6', '7-8'],
    topic: 'thiên nhiên',
    difficulty: 1,
    status: 'VALIDATED',
    approvalTier: 'VALIDATED',
    approved: false,
    enabled: true,
    mediaLicense: 'PROJECT-STUDIO-V30-1.0',
    mediaSource: 'VERIFIED_VI_STUDIO_V30',
    mediaMimeType: 'audio/wav',
    approvedById: null,
    approvedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  exercises.set(exStage4Id, {
    id: exStage4Id,
    slug: 'v30-stage4-con-chao-me',
    title: 'Câu khung lễ phép: con chào mẹ ạ',
    targetText: 'con chào mẹ ạ',
    acceptedAnswers: ['con chào mẹ ạ', 'con chào mẹ'],
    contentUnit: 'SENTENCE',
    interactionMode: 'LISTEN_REPEAT',
    curriculumStage: 'STAGE_4_PHRASE_CARRIER',
    phonologicalPair: 'tr/ch',
    minimalPairText: null,
    articulatoryCue: null,
    dialoguePrompt: 'Khi đi học về gặp mẹ, con nói thế nào nhỉ?',
    version: 1,
    maxAttempts: 5,
    modelAudio: '/audio/curriculum-v30/stage1-la.wav',
    promptImage: '/assets/4d/mouth-l-alveolar-4d.png',
    ageBands: ['4-6', '7-8'],
    topic: 'chào hỏi',
    difficulty: 2,
    status: 'APPROVED',
    approvalTier: 'REVIEWED',
    approved: true,
    enabled: true,
    mediaLicense: 'PROJECT-STUDIO-V30-1.0',
    mediaSource: 'VERIFIED_VI_STUDIO_V30',
    mediaMimeType: 'audio/wav',
    approvedById: adminId,
    approvedAt: new Date(),
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  const attempt1Id = randomUUID();
  attempts.set(attempt1Id, {
    id: attempt1Id,
    childId: childAId,
    sessionId: randomUUID(),
    session: { exerciseId: exStage4Id },
    dataEpoch: 1,
    status: 'COMPLETED',
    objectKey: 'recordings/child-a/att-1.wav',
    mimeType: 'audio/wav',
    snapshot: {
      id: exStage4Id,
      title: 'Câu khung lễ phép: con chào mẹ ạ',
      targetText: 'con chào mẹ ạ',
      acceptedAnswers: ['con chào mẹ ạ'],
      contentUnit: 'SENTENCE',
      interactionMode: 'LISTEN_REPEAT',
      version: 1,
      maxAttempts: 5,
      modelAudio: '/audio/curriculum-v30/stage1-la.wav',
      promptImage: null,
    },
    speech: {
      transcript: 'con chào mẹ ạ',
      quality: { durationSeconds: 1.64, rms: 0.09, clippingRatio: 0, speechDetected: true, code: 'OK' },
      provenance: { model: 'phowhisper-base-vi-short-v2' },
      latencyMs: 312,
    },
    evaluation: {
      feedbackCode: 'TARGET_MATCHED',
      ruleVersion: 'transcript-exact-v1',
    },
    createdAt: new Date(),
    completedAt: new Date(),
  });

  let simulatedAsrTranscript = 'con chào mẹ ạ';

  const tx = {
    $queryRaw: async () => [{ id: childAId, dataEpoch: 1, consentActive: true, deletedAt: null }],
    user: {
      findUnique: async ({ where }: { where: { id?: string; email?: string } }) => {
        if (where.id) return users.get(where.id) ?? null;
        if (where.email) {
          return [...users.values()].find(u => u.email === where.email) ?? null;
        }
        return null;
      },
    },
    childProfile: {
      findMany: async ({ where }: { where?: Record<string, unknown> }) => {
        let rows = [...children.values()];
        if (where && 'deletedAt' in where && where.deletedAt === null) {
          rows = rows.filter(r => r.deletedAt === null);
        }
        return rows.map(r => ({
          ...r,
          guardian: users.get(r.guardianId as string) ?? {
            email: 'unknown@speakup.local',
            displayName: null,
          },
        }));
      },
      findUnique: async ({ where }: { where: { id: string } }) => {
        const c = children.get(where.id);
        if (!c) return null;
        return {
          ...c,
          guardian: users.get(c.guardianId as string) ?? {
            email: 'unknown@speakup.local',
            displayName: null,
          },
        };
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const id = (data.id as string) ?? randomUUID();
        const created = {
          id,
          guardianId: data.guardianId as string,
          nickname: data.nickname as string,
          ageBand: data.ageBand as string,
          currentStage: (data.currentStage as string) ?? 'STAGE_1_ARTICULATION',
          focusPhonemePairs: (data.focusPhonemePairs as string[]) ?? ['l/n'],
          guardianNotes: (data.guardianNotes as string | null) ?? null,
          assentGrantedAt: (data.assentGrantedAt as Date | null) ?? null,
          consentActive: Boolean(data.consentActive),
          dataEpoch: (data.dataEpoch as number) ?? 0,
          deletedAt: null,
          createdAt: new Date(),
        };
        children.set(id, created);
        return {
          ...created,
          guardian: users.get(created.guardianId) ?? {
            email: 'unknown@speakup.local',
            displayName: null,
          },
        };
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const cur = children.get(where.id)!;
        const next: Record<string, unknown> = { ...cur };
        for (const [k, v] of Object.entries(data)) {
          if (v && typeof v === 'object' && 'increment' in (v as Record<string, unknown>)) {
            next[k] = Number(cur[k] ?? 0) + Number((v as { increment: number }).increment);
          } else if (v !== undefined) {
            next[k] = v;
          }
        }
        children.set(where.id, next);
        return {
          ...next,
          guardian: users.get(next.guardianId as string) ?? {
            email: 'unknown@speakup.local',
            displayName: null,
          },
        };
      },
    },
    consentEvent: { create: async ({ data }: { data: unknown }) => data },
    specialistAssignment: {
      findFirst: async () => null,
      updateMany: async () => ({ count: 0 }),
    },
    practiceAttempt: {
      findMany: async ({ where }: { where?: { childId?: string; dataEpoch?: number } }) =>
        [...attempts.values()].filter(
          a =>
            (!where?.childId || a.childId === where.childId) &&
            (where?.dataEpoch === undefined || a.dataEpoch === where.dataEpoch),
        ),
      findUnique: async ({ where }: { where: { id: string } }) => attempts.get(where.id) ?? null,
      findFirst: async ({ where }: { where: { id: string; childId: string } }) => {
        const found = attempts.get(where.id);
        return found && found.childId === where.childId ? found : null;
      },
      updateMany: async () => ({ count: 0 }),
    },
    practiceSession: {
      count: async () => 2,
      updateMany: async () => ({ count: 0 }),
    },
    reviewRevision: { deleteMany: async () => ({ count: 0 }) },
    practiceSchedule: { deleteMany: async () => ({ count: 0 }) },
    gameSession: {
      findMany: async ({ where }: { where?: { childId?: string; dataEpoch?: number } }) =>
        [...gameSessions.values()].filter(
          g =>
            (!where?.childId || g.childId === where.childId) &&
            (where?.dataEpoch === undefined || g.dataEpoch === where.dataEpoch),
        ),
      deleteMany: async () => ({ count: 0 }),
    },
    stickerUnlock: {
      findMany: async ({ where }: { where: { childId: string } }) => stickers.get(where.childId) ?? [],
      deleteMany: async () => ({ count: 0 }),
    },
    practicePlanRevision: {
      findFirst: async ({ where }: { where: { childId: string; dataEpoch: number } }) => {
        const list = (plans.get(where.childId) ?? []).filter(p => p.dataEpoch === where.dataEpoch);
        return list.sort((a, b) => Number(b.revision) - Number(a.revision))[0] ?? null;
      },
      findMany: async ({ where }: { where: { childId: string; dataEpoch: number } }) => {
        return (plans.get(where.childId) ?? [])
          .filter(p => p.dataEpoch === where.dataEpoch)
          .sort((a, b) => Number(a.revision) - Number(b.revision));
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const list = plans.get(data.childId as string) ?? [];
        const created = { id: randomUUID(), createdAt: new Date(), ...data };
        list.push(created);
        plans.set(data.childId as string, list);
        return created;
      },
      deleteMany: async ({ where }: { where: { childId: string } }) => {
        plans.delete(where.childId);
      },
    },
    exercise: {
      findUnique: async ({ where }: { where: { id: string } }) => exercises.get(where.id) ?? null,
      findMany: async ({ where }: { where?: Record<string, unknown> }) => {
        let list = [...exercises.values()];
        if (where?.id && typeof where.id === 'object' && 'in' in (where.id as Record<string, unknown>)) {
          const ids = (where.id as { in: string[] }).in;
          list = list.filter(item => ids.includes(item.id as string));
        }
        return list;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const cur = exercises.get(where.id)!;
        const next: Record<string, unknown> = { ...cur };
        for (const [k, v] of Object.entries(data)) {
          if (v && typeof v === 'object' && 'increment' in (v as Record<string, unknown>)) {
            next[k] = Number(cur[k] ?? 1) + Number((v as { increment: number }).increment);
          } else if (v !== undefined) {
            next[k] = v;
          }
        }
        exercises.set(where.id, next);
        return next;
      },
    },
    auditEvent: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        auditEvents.push(data);
        return data;
      },
    },
    systemAuditEvent: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        auditEvents.push(data);
        return data;
      },
    },
  };

  // Start lightweight mock Speech ASR server for POST /v1/children/:id/game-voice-turn
  const httpMod = await import('node:http');
  const mockAsrServer = httpMod.createServer((req, res) => {
    if (req.method === 'POST' && req.url === '/v1/transcriptions') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          schemaVersion: 1,
          transcript: simulatedAsrTranscript,
          recognitionConfidence: null,
          confidenceKind: 'none',
          quality: {
            durationSeconds: 1.4,
            rms: 0.08,
            clippingRatio: 0,
            speechDetected: Boolean(simulatedAsrTranscript.trim()),
            code: simulatedAsrTranscript.trim() ? 'OK' : 'NO_SPEECH',
          },
          provenance: {
            provider: 'local-faster-whisper',
            model: 'phowhisper-base-vi-short-v2',
            revision: '0123456789abcdef0123456789abcdef01234567',
            engine: 'faster-whisper-ct2',
            preprocessingVersion: 'vi-vad-v2',
            language: 'vi',
            promptUsed: false,
          },
          asrOutcome: simulatedAsrTranscript.trim() ? 'TRANSCRIBED' : 'NO_SPEECH',
          latencyMs: 142,
          rawSignals: {},
        }),
      );
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>(resolveListen => mockAsrServer.listen(0, '127.0.0.1', () => resolveListen()));
  const asrPort = (mockAsrServer.address() as { port: number }).port;
  const prevSpeechUrl = process.env.SPEECH_URL;
  process.env.SPEECH_URL = `http://127.0.0.1:${asrPort}`;

  const platform = Object.create(Platform.prototype) as Platform;
  Object.assign(platform, {
    jwtSecret: TEST_JWT_SECRET,
    webPublicDir: tempPublicDir,
    bucket: 'speakup-test',
    storage: {
      send: async () => ({
        Body: {
          transformToByteArray: async () => new Uint8Array(sampleWavBytes),
        },
      }),
    },
    db: {
      ...tx,
      $transaction: async <T>(fn: (transaction: typeof tx) => Promise<T>) => fn(tx),
    },
  });

  @Module({
    controllers: [ApiController],
    providers: [{ provide: Platform, useValue: platform }],
  })
  class TestV30AdminModule {}

  const app = await NestFactory.create(TestV30AdminModule, { logger: false });
  configureHttpSurface(app);
  app.useGlobalFilters(new SafeErrorFilter());
  await app.listen(0, '127.0.0.1');

  const tokenFor = (userId: string) => {
    const u = users.get(userId)!;
    return issueAccessToken(u.id as string, TEST_JWT_SECRET, {
      role: u.role as string,
      tokenVersion: u.tokenVersion as number,
    });
  };

  try {
    const port = (app.getHttpServer().address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}/v1`;
    const originUrl = `http://127.0.0.1:${port}`;

    // 1. Verify /audio/curriculum-v30/:file and /assets/4d/:file static routes
    const audioStaticRes = await fetch(`${originUrl}/audio/curriculum-v30/stage1-la.wav`);
    assert.equal(audioStaticRes.status, 200);
    const asset4dRes = await fetch(`${originUrl}/assets/4d/mouth-l-alveolar-4d.png`);
    assert.equal(asset4dRes.status, 200);

    // 2. Non-ADMIN roles are strictly blocked (403) from /v1/admin/children
    for (const deniedId of [parentAId, editorId]) {
      const deniedRes = await fetch(`${baseUrl}/admin/children`, {
        headers: { Authorization: `Bearer ${tokenFor(deniedId)}` },
      });
      assert.equal(deniedRes.status, 403);
    }

    // 3. ADMIN lists all child profiles with 5-stage metadata
    const listRes = await fetch(`${baseUrl}/admin/children`, {
      headers: { Authorization: `Bearer ${tokenFor(adminId)}` },
    });
    assert.equal(listRes.status, 200);
    const listBody = (await listRes.json()) as Array<Record<string, unknown>>;
    assert.equal(listBody.length, 1);
    assert.equal(listBody[0]?.nickname, 'Bé Chích Bông');
    assert.equal(listBody[0]?.currentStage, 'STAGE_2_SYLLABLE_TONE');

    // 4. ADMIN creates a new child profile under parentBId with STAGE_3_WORD_POSITION
    const createChildRes = await fetch(`${baseUrl}/admin/children`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenFor(adminId)}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        guardianId: parentBId,
        nickname: 'Bé Sao Mai',
        ageBand: '7-8',
        currentStage: 'STAGE_3_WORD_POSITION',
        focusPhonemePairs: ['s/x', 'hỏi/ngã'],
        guardianNotes: 'Tạo từ Master Admin CMS Tổng 360°',
        consentActive: true,
      }),
    });
    assert.equal(createChildRes.status, 201);
    const createdChild = (await createChildRes.json()) as {
      id: string;
      currentStage: string;
      consentActive: boolean;
    };
    assert.equal(createdChild.currentStage, 'STAGE_3_WORD_POSITION');
    assert.equal(createdChild.consentActive, true);

    // 5. ADMIN fetches 360° profile detail for childAId (attempts, transcripts, plans)
    const detailRes = await fetch(`${baseUrl}/admin/children/${childAId}`, {
      headers: { Authorization: `Bearer ${tokenFor(adminId)}` },
    });
    assert.equal(detailRes.status, 200);
    const detailBody = (await detailRes.json()) as {
      child: { nickname: string; currentStage: string };
      recentAttempts: Array<{ attemptId: string; transcript: string | null; hasAudio: boolean }>;
    };
    assert.equal(detailBody.child.nickname, 'Bé Chích Bông');
    assert.equal(detailBody.recentAttempts.length, 1);
    assert.equal(detailBody.recentAttempts[0]?.transcript, 'con chào mẹ ạ');
    assert.equal(detailBody.recentAttempts[0]?.hasAudio, true);

    // 6. ADMIN updates child stage & focusPhonemePairs and pins PracticePlan
    const putChildRes = await fetch(`${baseUrl}/admin/children/${childAId}`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${tokenFor(adminId)}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        currentStage: 'STAGE_4_PHRASE_CARRIER',
        focusPhonemePairs: ['tr/ch'],
        guardianNotes: 'Đã nâng lên Bậc 4 Câu giao tiếp',
      }),
    });
    assert.equal(putChildRes.status, 200);
    const updatedChild = (await putChildRes.json()) as { currentStage: string };
    assert.equal(updatedChild.currentStage, 'STAGE_4_PHRASE_CARRIER');

    const bulkApproveRes = await fetch(`${baseUrl}/admin/exercises/bulk-status`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenFor(adminId)}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        exerciseIds: [exStage2Id],
        status: 'APPROVED',
      }),
    });
    assert.equal(bulkApproveRes.status, 201);
    const bulkBody = (await bulkApproveRes.json()) as { updatedCount: number };
    assert.equal(bulkBody.updatedCount, 1);

    const setPlanRes = await fetch(`${baseUrl}/admin/children/${childAId}/plan`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${tokenFor(adminId)}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        exerciseIds: [exStage2Id, exStage4Id],
        pinnedExerciseId: exStage4Id,
        targetSessionsPerWeek: 5,
        reason: 'Ghim lộ trình Bậc 2–4 từ Master Admin CMS',
      }),
    });
    assert.equal(setPlanRes.status, 200);

    // 7. ADMIN streams child attempt recording via /v1/admin/children/:id/attempts/:attemptId/audio
    const streamAudioRes = await fetch(
      `${baseUrl}/admin/children/${childAId}/attempts/${attempt1Id}/audio`,
      {
        headers: { Authorization: `Bearer ${tokenFor(adminId)}` },
      },
    );
    assert.equal(streamAudioRes.status, 200);
    const streamedBuf = Buffer.from(await streamAudioRes.arrayBuffer());
    assert.equal(streamedBuf.subarray(0, 4).toString('ascii'), 'RIFF');

    // 8. Live Game Voice Turn (`POST /v1/children/:id/game-voice-turn`): BULLSEYE & CLOSE_HIT
    simulatedAsrTranscript = 'con chào mẹ ạ';
    const bullseyeRes = await fetch(
      `${baseUrl}/children/${childAId}/game-voice-turn?exerciseId=${exStage4Id}&game=G3`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenFor(parentAId)}`,
          'Content-Type': 'audio/wav',
        },
        body: new Uint8Array(sampleWavBytes),
      },
    );
    assert.equal(bullseyeRes.status, 201);
    const bullseyeBody = (await bullseyeRes.json()) as {
      outcome: string;
      starsDelta: number;
      pointsOutOf10: number;
      matchedSyllableCount: number;
      totalSyllableCount: number;
    };
    assert.equal(bullseyeBody.outcome, 'BULLSEYE');
    assert.equal(bullseyeBody.starsDelta, 3);
    assert.equal(bullseyeBody.pointsOutOf10, 10);
    assert.equal(bullseyeBody.matchedSyllableCount, 4);
    assert.equal(bullseyeBody.totalSyllableCount, 4);

    // Test P0 phonological initial shift (`chiếc ná` instead of `chiếc lá` -> FOIL_HEARD + EFFORT_RETRY + 0 stars + directional l/n cue!)
    simulatedAsrTranscript = 'chiếc ná';
    const closeRes = await fetch(
      `${baseUrl}/children/${childAId}/game-voice-turn?exerciseId=${exStage2Id}&game=G1`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenFor(parentAId)}`,
          'Content-Type': 'audio/wav',
        },
        body: new Uint8Array(sampleWavBytes),
      },
    );
    assert.equal(closeRes.status, 201);
    const closeBody = (await closeRes.json()) as {
      outcome: string;
      starsDelta: number;
      focusVerdict?: string;
      errorDirection?: string | null;
      detectedConfusionPair: string | null;
      mouthAsset4d: string;
    };
    assert.equal(closeBody.outcome, 'EFFORT_RETRY');
    assert.equal(closeBody.starsDelta, 0);
    assert.equal(closeBody.focusVerdict, 'FOIL_HEARD');
    assert.equal(closeBody.errorDirection, 'L_TO_N');
    assert.equal(closeBody.detectedConfusionPair, 'l/n');
    assert.equal(closeBody.mouthAsset4d, '/assets/4d/mouth-l-alveolar-4d.png');

    // Non-owning guardian parentBId gets 404 on childAId's game-voice-turn
    const wrongParentTurnRes = await fetch(
      `${baseUrl}/children/${childAId}/game-voice-turn?exerciseId=${exStage2Id}&game=G1`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenFor(parentBId)}`,
          'Content-Type': 'audio/wav',
        },
        body: new Uint8Array(sampleWavBytes),
      },
    );
    assert.equal(wrongParentTurnRes.status, 404);
  } finally {
    if (prevSpeechUrl === undefined) delete process.env.SPEECH_URL;
    else process.env.SPEECH_URL = prevSpeechUrl;
    await app.close();
    await new Promise<void>(r => mockAsrServer.close(() => r()));
    rmSync(tempPublicDir, { recursive: true, force: true });
  }
});
