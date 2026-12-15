import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { buildDeterministicWav16kMono } from '../src/content-media.js';
import { ApiError } from '../src/errors.js';
import { Platform } from '../src/platform.js';
import { LoginRateLimiter } from '../src/security.js';
import {
  buildVoiceSampleListResponse,
  tryInspectWavDurationSeconds,
  type VoiceSampleRowLike,
} from '../src/voice-samples.js';

function createTempPublicCatalogDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'v23-public-'));
  const audioDir = join(dir, 'audio', 'curated-vi');
  mkdirSync(audioDir, { recursive: true });
  const wav = buildDeterministicWav16kMono(400, 330);
  for (const name of ['la.wav', 'lua.wav', 'sao.wav', 'xoi.wav', 'tre.wav', 'cho.wav', 'ban.wav', 'bang.wav']) {
    writeFileSync(join(audioDir, name), wav);
  }
  return dir;
}

function makeEligibleCatalogFixtures() {
  const baseRows = [
    { id: '00000000-0000-4000-8000-000000000301', title: 'Nón lá', targetText: 'nón lá', pair: 'l/n', audio: '/audio/curated-vi/la.wav' },
    { id: '00000000-0000-4000-8000-000000000302', title: 'Bông lúa', targetText: 'lúa', pair: 'l/n', audio: '/audio/curated-vi/lua.wav' },
    { id: '00000000-0000-4000-8000-000000000303', title: 'Tàu hỏa', targetText: 'tàu hỏa', pair: 'tone', audio: '/audio/curated-vi/la.wav' },
    { id: '00000000-0000-4000-8000-000000000304', title: 'Hoà bình', targetText: 'hoà bình', pair: 'tone', audio: '/audio/curated-vi/lua.wav' },
    { id: '00000000-0000-4000-8000-000000000305', title: 'Ngôi sao', targetText: 'ngôi sao', pair: 's/x', audio: '/audio/curated-vi/sao.wav' },
    { id: '00000000-0000-4000-8000-000000000306', title: 'Gói xôi', targetText: 'xôi', pair: 's/x', audio: '/audio/curated-vi/xoi.wav' },
    { id: '00000000-0000-4000-8000-000000000307', title: 'Cây tre', targetText: 'cây tre', pair: 'tr/ch', audio: '/audio/curated-vi/tre.wav' },
    { id: '00000000-0000-4000-8000-000000000308', title: 'Con chó', targetText: 'con chó', pair: 'tr/ch', audio: '/audio/curated-vi/cho.wav' },
    { id: '00000000-0000-4000-8000-000000000309', title: 'Cái bàn', targetText: 'bàn', pair: 'n/ng', audio: '/audio/curated-vi/ban.wav' },
    { id: '00000000-0000-4000-8000-000000000310', title: 'Cây bàng', targetText: 'bàng', pair: 'n/ng', audio: '/audio/curated-vi/bang.wav' },
  ];
  return baseRows.map((item, idx) => ({
    id: item.id,
    slug: `v23-ex-${idx + 1}`,
    title: item.title,
    targetText: item.targetText,
    acceptedAnswers: [item.targetText],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    version: 1,
    maxAttempts: 3,
    modelAudio: item.audio,
    promptImage: null,
    ageBands: ['4-6', '7-8'],
    approved: true,
    enabled: true,
    status: 'APPROVED',
    approvalTier: 'REVIEWED',
    difficulty: 1,
    mediaSource: 'CURATED_CC0',
    mediaLicense: 'CC0-1.0',
    mediaMimeType: 'audio/wav',
    approvedById: null,
    approvedAt: new Date('2026-10-01T00:00:00.000Z'),
    phonologicalPair: item.pair,
    minimalPairText: null,
    minimalPairAudio: null,
    minimalPairImage: null,
    tones: ['sắc'],
    articulatoryCue: null,
  }));
}

test('V23-API-01: 30s-TTL projected eligible catalog cache eliminates repeated 1,500-row dailyPath scans, stays isolated per Platform instance, and invalidates immediately on mutations', async () => {
  const tempPublicDir = createTempPublicCatalogDir();
  const parentId = randomUUID();
  const child46Id = randomUUID();
  const child78Id = randomUUID();
  const adminId = randomUUID();

  let nowMs = Date.parse('2026-11-10T08:00:00.000Z');
  let topLevelFindManyCalls = 0;
  let txFindManyCalls = 0;
  const exercises = new Map(makeEligibleCatalogFixtures().map(r => [r.id, { ...r }]));

  const makePlatformOnExercises = () => {
    const fakeTx = {
      $queryRaw: async () => [{ id: child46Id }],
      user: {
        findUnique: async ({ where }: { where: { id: string } }) =>
          where.id === adminId
            ? { id: adminId, email: 'admin@speakup.local', role: 'ADMIN', status: 'ACTIVE', tokenVersion: 0 }
            : { id: parentId, email: 'parent@speakup.local', role: 'PARENT', status: 'ACTIVE', tokenVersion: 0 },
      },
      childProfile: {
        findUnique: async ({ where }: { where: { id: string } }) =>
          where.id === child78Id
            ? {
                id: child78Id,
                guardianId: parentId,
                nickname: 'Bé Lớn',
                ageBand: '7-8',
                assentGrantedAt: new Date('2026-10-01T00:00:00.000Z'),
                learnerProfile: 'NORTH_STANDARD',
                dailyGoalMinutes: 5,
                consentActive: true,
                dataEpoch: 1,
                deletedAt: null,
                streakDays: 2,
                streakFreezes: 1,
                lastStreakDate: '2026-11-09',
              }
            : {
                id: child46Id,
                guardianId: parentId,
                nickname: 'Bé Nhỏ',
                ageBand: '4-6',
                learnerProfile: 'ETHNIC_MINORITY',
                dailyGoalMinutes: 5,
                consentActive: true,
                dataEpoch: 1,
                deletedAt: null,
                streakDays: 3,
                streakFreezes: 1,
                lastStreakDate: '2026-11-09',
              },
      },
      specialistAssignment: { findFirst: async () => null },
      exercise: {
        findMany: async () => {
          txFindManyCalls += 1;
          return [...exercises.values()];
        },
        findUnique: async ({ where }: { where: { id: string } }) => exercises.get(where.id) ?? null,
        update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const cur = exercises.get(where.id)!;
          const next = { ...cur, ...data };
          exercises.set(where.id, next);
          return next;
        },
      },
      reviewItem: { findMany: async () => [] },
      dailyProgress: { findMany: async () => [], findUnique: async () => null },
      practiceAttempt: { findMany: async () => [] },
      systemAuditEvent: { create: async () => ({ id: randomUUID() }) },
    };

    const pf = Object.create(Platform.prototype) as Platform;
    Object.assign(pf, {
      webPublicDir: tempPublicDir,
      clock: () => new Date(nowMs),
      db: {
        exercise: {
          findMany: async () => {
            topLevelFindManyCalls += 1;
            return [...exercises.values()];
          },
        },
        $transaction: async <T>(fn: (tx: typeof fakeTx) => Promise<T>) => fn(fakeTx),
      },
    });
    return pf;
  };

  try {
    const pf1 = makePlatformOnExercises();

    // 1st call (cold) loads projected catalog once; 2nd & 3rd calls within 30s reuse cache with 0 DB scans
    const path1 = await pf1.dailyPath(child46Id, parentId, new Date(nowMs));
    assert.equal(path1.todayLesson.turns.length, 8);
    assert.equal(topLevelFindManyCalls, 1);
    assert.equal(txFindManyCalls, 0);

    nowMs += 15_000;
    const path2 = await pf1.dailyPath(child78Id, parentId, new Date(nowMs));
    assert.equal(path2.todayLesson.turns.length, 8);
    assert.equal(topLevelFindManyCalls, 1, 'Expected 0 extra exercise.findMany scans within 30s TTL');

    nowMs += 14_999; // 29,999 ms since initial load -> still warm
    await pf1.dailyPath(child46Id, parentId, new Date(nowMs));
    assert.equal(topLevelFindManyCalls, 1);

    // Separate Platform instance never shares mutable cache state across instances
    const pf2 = makePlatformOnExercises();
    await pf2.dailyPath(child46Id, parentId, new Date(nowMs));
    assert.equal(topLevelFindManyCalls, 2, 'Separate Platform instance must maintain isolated catalog cache');

    // Advancing clock past 30,000 ms expires pf1 cache cleanly
    nowMs += 5; // > 30,000 ms from pf1's initial snapshot
    await pf1.dailyPath(child46Id, parentId, new Date(nowMs));
    assert.equal(topLevelFindManyCalls, 3, 'Expected cache refresh after 30s TTL expiry');

    // Immediate invalidation via setAdminExerciseStatus, bulkSetAdminExerciseStatus, and reviewContentItem
    const firstExId = '00000000-0000-4000-8000-000000000301';
    await pf1.setAdminExerciseStatus(adminId, firstExId, { status: 'DISABLED' });
    const afterSetCallsBeforeDaily = topLevelFindManyCalls;
    await pf1.dailyPath(child46Id, parentId, new Date(nowMs));
    assert.equal(
      topLevelFindManyCalls,
      afterSetCallsBeforeDaily + 1,
      'setAdminExerciseStatus must invalidate catalog cache immediately',
    );

    await pf1.bulkSetAdminExerciseStatus(adminId, {
      exerciseIds: [firstExId],
      status: 'APPROVED',
    });
    const afterBulkCallsBeforeDaily = topLevelFindManyCalls;
    await pf1.dailyPath(child46Id, parentId, new Date(nowMs));
    assert.equal(
      topLevelFindManyCalls,
      afterBulkCallsBeforeDaily + 1,
      'bulkSetAdminExerciseStatus must invalidate catalog cache immediately',
    );

    await pf1.reviewContentItem(adminId, firstExId, { decision: 'APPROVE' });
    const afterReviewCallsBeforeDaily = topLevelFindManyCalls;
    await pf1.dailyPath(child46Id, parentId, new Date(nowMs));
    assert.equal(
      topLevelFindManyCalls,
      afterReviewCallsBeforeDaily + 1,
      'reviewContentItem must invalidate catalog cache immediately',
    );
  } finally {
    rmSync(tempPublicDir, { recursive: true, force: true });
  }
});

test('V23-API-02: O(1) canonical word index resolves WORD_RAIN / SPEECH_GAME / NON_LA_JUMP orthography variants outside FOR UPDATE transaction with 0 tx exercise scans', async () => {
  const parentId = randomUUID();
  const childId = randomUUID();
  const tauHoaId = '00000000-0000-4000-8000-000000000303';
  const hoaBinhId = '00000000-0000-4000-8000-000000000304';

  let topLevelFindManyCalls = 0;
  let txExerciseFindFirstCalls = 0;
  let txExerciseFindManyCalls = 0;
  const recordedReviewExerciseIds: string[] = [];
  const exercises = new Map(makeEligibleCatalogFixtures().map(r => [r.id, { ...r }]));

  const childRow = {
    id: childId,
    guardianId: parentId,
    nickname: 'Bé Chích',
    ageBand: '4-6',
    dialectMode: 'STANDARD_SCHOOL',
    learnerProfile: 'NORTH_STANDARD',
    dailyGoalMinutes: 5,
    consentActive: true,
    dataEpoch: 1,
    deletedAt: null,
    streakDays: 1,
    streakFreezes: 1,
    lastStreakDate: null,
  };

  const fakeTx = {
    $queryRaw: async () => [{ id: childId }],
    user: {
      findUnique: async () => ({ id: parentId, role: 'PARENT', status: 'ACTIVE', tokenVersion: 0 }),
    },
    childProfile: {
      findUnique: async () => ({ ...childRow }),
      update: async ({ data }: { data: Record<string, unknown> }) => ({ ...childRow, ...data }),
    },
    specialistAssignment: { findFirst: async () => null },
    exercise: {
      findUnique: async ({ where }: { where: { id: string } }) => exercises.get(where.id) ?? null,
      findFirst: async () => {
        txExerciseFindFirstCalls += 1;
        return null;
      },
      findMany: async () => {
        txExerciseFindManyCalls += 1;
        return [...exercises.values()];
      },
    },
    dailyProgress: {
      findMany: async () => [],
      findUnique: async () => null,
      create: async ({ data }: { data: Record<string, unknown> }) => ({ id: randomUUID(), ...data }),
      update: async ({ data }: { data: Record<string, unknown> }) => ({ id: randomUUID(), ...data }),
    },
    reviewItem: {
      findUnique: async () => null,
      create: async ({ data }: { data: { exerciseId: string } }) => {
        recordedReviewExerciseIds.push(data.exerciseId);
        return {
          id: randomUUID(),
          ...data,
          box: 2,
          easeFactor: 2.5,
          dueAt: new Date(),
          lastReviewedAt: new Date(),
          correctStreak: 1,
          lapseCount: 0,
        };
      },
    },
    auditEvent: { findFirst: async () => null, create: async () => ({ id: randomUUID() }) },
    systemAuditEvent: { findFirst: async () => null, create: async () => ({ id: randomUUID() }) },
  };

  const pf = Object.create(Platform.prototype) as Platform;
  Object.assign(pf, {
    webPublicDir: resolve(process.cwd(), 'apps/web/public'),
    clock: () => new Date('2026-11-10T09:00:00.000Z'),
    db: {
      exercise: {
        findMany: async () => {
          topLevelFindManyCalls += 1;
          return [...exercises.values()];
        },
      },
      $transaction: async <T>(fn: (tx: typeof fakeTx) => Promise<T>) => fn(fakeTx),
    },
  });

  await pf.completeDailyTurn(childId, parentId, {
    source: 'WORD_RAIN',
    targetText: 'tàu hoả',
    verdict: 'CORRECT',
    xpEarned: 10,
  });
  await pf.completeDailyTurn(childId, parentId, {
    source: 'SPEECH_GAME',
    targetText: 'hòa bình',
    verdict: 'CONFUSED',
    phonemeGroup: 'tone',
    xpEarned: 5,
  });
  await pf.completeDailyTurn(childId, parentId, {
    source: 'NON_LA_JUMP',
    targetText: 'từ ngoài danh mục mẫu',
    verdict: 'CORRECT',
    xpEarned: 8,
  });

  assert.equal(txExerciseFindFirstCalls, 0, 'Expected 0 exercise.findFirst calls inside FOR UPDATE tx');
  assert.equal(txExerciseFindManyCalls, 0, 'Expected 0 2,000-row exercise.findMany scans inside FOR UPDATE tx');
  assert.equal(topLevelFindManyCalls, 1, 'Expected single cached top-level index build across all 3 turns');
  assert.deepEqual(recordedReviewExerciseIds, [tauHoaId, hoaBinhId]);
});

test('V23-API-03: Per-actor consumeQuota bounds (90 quick, 60 score, 60 studio upload, 20 export) enforce 429 RATE_LIMITED and guard undefined loginLimiter on Object.create(Platform.prototype)', async () => {
  const userA = randomUUID();
  const userB = randomUUID();
  const childId = randomUUID();
  const wav = buildDeterministicWav16kMono(450, 320);
  const tmpVoiceDir = mkdtempSync(join(tmpdir(), 'v23-quota-studio-'));

  const mockSpeech = createServer((req, res) => {
    const body =
      req.url?.startsWith('/pronunciation/quick')
        ? {
            modelId: 'onnx-test',
            calibrated: true,
            overallVerdict: 'CORRECT',
            matchedTarget: 'nón',
            matchedIndex: 0,
            syllables: [],
            coachingHint: 'Tốt lắm',
            latencyMs: 12,
          }
        : {
            modelId: 'onnx-test',
            calibrated: true,
            overallVerdict: 'CORRECT',
            targetText: 'nón',
            syllables: [],
            coachingHint: 'Tốt lắm',
            latencyMs: 14,
          };
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  });
  await new Promise<void>(r => mockSpeech.listen(0, '127.0.0.1', r));
  const prevSpeechUrl = process.env.SPEECH_URL;
  process.env.SPEECH_URL = `http://127.0.0.1:${(mockSpeech.address() as AddressInfo).port}`;

  try {
    let nowMs = Date.parse('2026-11-10T10:00:00.000Z');
    const samples = new Map<string, VoiceSampleRowLike>();
    for (let i = 0; i < 65; i += 1) {
      const id = randomUUID();
      samples.set(id, {
        id,
        speakerId: 'nguoidoc_01',
        word: 'nón',
        pairGroup: 'l/n',
        kind: 'dung',
        objectKey: null,
        byteSize: null,
        durationSeconds: null,
        consentAt: new Date(nowMs),
        recordedById: userA,
        createdAt: new Date(nowMs),
      });
    }

    const fakeTx = {
      $queryRaw: async () => [{ id: childId }],
      user: {
        findUnique: async ({ where }: { where: { id: string } }) => ({
          id: where.id,
          role: 'ADMIN',
          status: 'ACTIVE',
          tokenVersion: 0,
        }),
      },
      childProfile: {
        findUnique: async () => ({
          id: childId,
          guardianId: userA,
          ageBand: '4-6',
          learnerProfile: 'NORTH_STANDARD',
          consentActive: true,
          dataEpoch: 1,
          deletedAt: null,
        }),
      },
      specialistAssignment: { findFirst: async () => null },
      voiceSample: {
        findUnique: async ({ where }: { where: { id: string } }) => samples.get(where.id) ?? null,
        updateMany: async ({
          where,
          data,
        }: {
          where: { id: string; objectKey: null };
          data: { objectKey: string; byteSize: number; durationSeconds: number };
        }) => {
          const cur = samples.get(where.id);
          if (!cur || cur.objectKey !== null) return { count: 0 };
          samples.set(where.id, { ...cur, ...data });
          return { count: 1 };
        },
        findMany: async () => [...samples.values()].filter(s => Boolean(s.objectKey)),
      },
      systemAuditEvent: { create: async () => ({ id: randomUUID() }) },
    };

    // 1. Guard safety when Object.create(Platform.prototype) has NO loginLimiter / loginRateLimiter
    const unguardedPf = Object.create(Platform.prototype) as Platform;
    Object.assign(unguardedPf, {
      activeGameVoiceTurns: 0,
      voiceSamplesDir: tmpVoiceDir,
      clock: () => new Date(nowMs),
      db: {
        ...fakeTx,
        $transaction: async <T>(fn: (tx: typeof fakeTx) => Promise<T>) => fn(fakeTx),
      },
    });
    const unguardedQuick = await unguardedPf.pronunciationQuick(childId, userA, wav, 'audio/wav', {
      candidates: 'nón,lón',
    });
    assert.equal(unguardedQuick.overallVerdict, 'CORRECT');

    // 2. Enforce exact per-actor limits via loginLimiter
    const pf = Object.create(Platform.prototype) as Platform;
    Object.assign(pf, {
      activeGameVoiceTurns: 0,
      voiceSamplesDir: tmpVoiceDir,
      loginLimiter: new LoginRateLimiter(),
      clock: () => new Date(nowMs),
      db: {
        ...fakeTx,
        $transaction: async <T>(fn: (tx: typeof fakeTx) => Promise<T>) => fn(fakeTx),
      },
    });

    // pronunciationQuick: 90 req/min
    for (let i = 0; i < 90; i += 1) {
      await pf.pronunciationQuick(childId, userA, wav, 'audio/wav', { candidates: 'nón,lón' });
    }
    await assert.rejects(
      () => pf.pronunciationQuick(childId, userA, wav, 'audio/wav', { candidates: 'nón,lón' }),
      (err: unknown) => err instanceof ApiError && err.status === 429 && err.code === 'RATE_LIMITED',
    );
    // Isolated per userId: userB is unaffected
    const userBQuick = await pf.pronunciationQuick(childId, userB, wav, 'audio/wav', {
      candidates: 'nón,lón',
    });
    assert.equal(userBQuick.overallVerdict, 'CORRECT');

    // pronunciationScore: 60 req/min
    for (let i = 0; i < 60; i += 1) {
      await pf.pronunciationScore(childId, userA, wav, 'audio/wav', { targetText: 'nón' });
    }
    await assert.rejects(
      () => pf.pronunciationScore(childId, userA, wav, 'audio/wav', { targetText: 'nón' }),
      (err: unknown) => err instanceof ApiError && err.status === 429 && err.code === 'RATE_LIMITED',
    );

    // adminUploadVoiceSampleAudio: 60 req/min
    const draftIds = [...samples.keys()];
    for (let i = 0; i < 60; i += 1) {
      await pf.adminUploadVoiceSampleAudio(userA, draftIds[i]!, wav, 'audio/wav');
    }
    await assert.rejects(
      () => pf.adminUploadVoiceSampleAudio(userA, draftIds[60]!, wav, 'audio/wav'),
      (err: unknown) => err instanceof ApiError && err.status === 429 && err.code === 'RATE_LIMITED',
    );

    // adminExportVoiceSamplesManifest: 20 req/min
    for (let i = 0; i < 20; i += 1) {
      await pf.adminExportVoiceSamplesManifest(userA);
    }
    await assert.rejects(
      () => pf.adminExportVoiceSamplesManifest(userA),
      (err: unknown) => err instanceof ApiError && err.status === 429 && err.code === 'RATE_LIMITED',
    );

    // Window resets cleanly after 60,001 ms
    nowMs += 60_001;
    const afterReset = await pf.adminExportVoiceSamplesManifest(userA);
    assert.equal(afterReset.totalUploadedSamples, 60);
  } finally {
    if (prevSpeechUrl === undefined) delete process.env.SPEECH_URL;
    else process.env.SPEECH_URL = prevSpeechUrl;
    await new Promise<void>(r => mockSpeech.close(() => r()));
    rmSync(tmpVoiceDir, { recursive: true, force: true });
  }
});

test('V23-API-04: 5,000-row studio aggregation preserves all 100 distinct pairs & speaker breakdowns at maxItems=200 and 500, and tryInspectWavDurationSeconds preserves RIFF containerEnd rule', async () => {
  const speakers = ['nguoidoc_01', 'nguoidoc_02', 'nguoidoc_03', 'nguoidoc_04', 'nguoidoc_05'] as const;
  const groups = ['l/n', 's/x', 'tr/ch', 'final_coda', 'tone'] as const;
  const kinds = ['dung', 'ngong:l', 'sai_thanh', 'mat_am_cuoi'] as const;

  const baseTime = Date.parse('2026-11-10T00:00:00.000Z');
  const allRows: VoiceSampleRowLike[] = [];

  // 300 newest rows all repeat pair #1 ("nón_001", "l/n") to stress truncation beyond 200
  for (let i = 0; i < 300; i += 1) {
    const id = randomUUID();
    allRows.push({
      id,
      speakerId: speakers[i % speakers.length]!,
      word: 'nón_001',
      pairGroup: 'l/n',
      kind: 'dung',
      objectKey: `.local/voice-samples/sp/${id}.wav`,
      byteSize: 8192,
      durationSeconds: 0.6,
      consentAt: new Date(baseTime + (2000 - i) * 1000),
      recordedById: null,
      createdAt: new Date(baseTime + (2000 - i) * 1000),
    });
  }

  // Older rows cover pairs #2..#100 across 5 speakers (990 more rows -> 1,290 total rows > 500)
  for (let p = 2; p <= 100; p += 1) {
    const pg = groups[p % groups.length]!;
    const word = `tu_muc_tieu_${String(p).padStart(3, '0')}`;
    for (let s = 0; s < 10; s += 1) {
      const id = randomUUID();
      allRows.push({
        id,
        speakerId: speakers[s % speakers.length]!,
        word,
        pairGroup: pg,
        kind: kinds[s % kinds.length]!,
        objectKey: `.local/voice-samples/sp/${id}.wav`,
        byteSize: 8192,
        durationSeconds: 0.65,
        consentAt: new Date(baseTime - (p * 20 + s) * 1000),
        recordedById: null,
        createdAt: new Date(baseTime - (p * 20 + s) * 1000),
      });
    }
  }

  assert.equal(allRows.length, 1290);

  // 1. Direct buildVoiceSampleListResponse with maxItems: 200
  const capped200 = buildVoiceSampleListResponse(allRows, { maxItems: 200 });
  assert.equal(capped200.items.length, 200);
  assert.equal(capped200.totalCount, 1290);
  assert.equal(capped200.uploadedAudioCount, 1290);
  assert.equal(capped200.speakerCount, 5);
  const sumBySpeaker = Object.values(capped200.bySpeaker).reduce((a, b) => a + b, 0);
  assert.equal(sumBySpeaker, 1290, 'bySpeaker must aggregate across all <= 5,000 rows, not just maxItems');
  const distinctPairsIn200 = new Set(
    capped200.items.map(it => `${it.pairGroup.toLowerCase()}::${it.word.toLowerCase()}`),
  );
  assert.equal(distinctPairsIn200.size, 100, 'All 100 distinct pairs must be represented inside maxItems=200');

  // 2. Platform.adminListVoiceSamples passes take: 5000 and aggregates full dataset
  const editorId = randomUUID();
  let observedTake: number | undefined;
  const fakeTx = {
    user: {
      findUnique: async () => ({ id: editorId, role: 'CONTENT_EDITOR', status: 'ACTIVE', tokenVersion: 0 }),
    },
    voiceSample: {
      findMany: async (args?: { take?: number }) => {
        observedTake = args?.take;
        return allRows.slice(0, args?.take ?? 5000);
      },
      count: async () => allRows.length,
    },
  };
  const pf = Object.create(Platform.prototype) as Platform;
  Object.assign(pf, {
    db: {
      $transaction: async <T>(fn: (tx: typeof fakeTx) => Promise<T>) => fn(fakeTx),
    },
  });

  const listed = await pf.adminListVoiceSamples(editorId);
  assert.equal(observedTake, 5000, 'adminListVoiceSamples must query up to take: 5000 rows');
  assert.equal(listed.items.length, 500);
  assert.equal(listed.totalCount, 1290);
  assert.equal(listed.uploadedAudioCount, 1290);
  assert.equal(listed.speakerCount, 5);
  const distinctPairsInListed = new Set(
    listed.items.map(it => `${it.pairGroup.toLowerCase()}::${it.word.toLowerCase()}`),
  );
  assert.equal(distinctPairsInListed.size, 100);

  // 3. Preserve tryInspectWavDurationSeconds containerEnd rule (<= 8 trailing bytes vs > 8)
  const cleanWav = buildDeterministicWav16kMono(500, 440);
  assert.equal(tryInspectWavDurationSeconds(cleanWav), 0.5);
  const trailing4 = Buffer.concat([cleanWav, Buffer.alloc(4)]);
  assert.equal(tryInspectWavDurationSeconds(trailing4), null, '<= 8 trailing zero bytes expand containerEnd and reject incomplete subchunk');
  const trailing16Zeros = Buffer.concat([cleanWav, Buffer.alloc(16)]);
  assert.equal(tryInspectWavDurationSeconds(trailing16Zeros), 0.5, '9..64 trailing bytes after riffEnd clamp containerEnd to riffEnd');
});
