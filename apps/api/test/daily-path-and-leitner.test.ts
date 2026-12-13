import 'reflect-metadata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  ChildResponse,
  CompleteDailyTurnResponse,
  DailyPathResponse,
  ProgressReportResponse,
  ReviewQueueResponse,
} from '@speakup/contracts';
import { ApiController } from '../src/http.js';
import { configureHttpSurface } from '../src/http-surface.js';
import { Platform } from '../src/platform.js';
import { issueAccessToken } from '../src/security.js';
import { buildDeterministicWav16kMono } from '../src/content-media.js';
import {
  LEITNER_BOX_INTERVAL_DAYS,
  buildChildReviewQueue,
  computeNextLeitnerState,
  type ReviewItemRowLike,
} from '../src/review.js';
import {
  buildChildDailyPathResponse,
  buildDailyLessonTurns,
  buildEthnicMinorityBreakdown,
  buildSkillTreeUnits,
  evaluateHumaneStreakOnGoalMet,
  formatUtcDayDate,
  type CatalogExerciseCandidate,
  type DailyProgressRowLike,
} from '../src/daily-path.js';

const TEST_JWT_SECRET = 'test-secret-for-m4-daily-path-and-leitner-engine-32c';

function buildFixtureCatalog(): CatalogExerciseCandidate[] {
  const mk = (
    num: number,
    slug: string,
    title: string,
    targetText: string,
    interactionMode: 'LISTEN_REPEAT' | 'PICTURE_NAMING',
    phonologicalPair: string,
    minimalPairText: string,
  ): CatalogExerciseCandidate => ({
    id: `11111111-1111-4111-8111-${String(num).padStart(12, '0')}`,
    title,
    targetText,
    contentUnit: 'WORD',
    interactionMode,
    modelAudio: `/audio/curated-vi/${slug}.wav`,
    promptImage: `/illustrations/items/${slug}.svg`,
    phonologicalPair,
    minimalPairText,
  });
  return [
    mk(1, 'non', 'Chiếc nón lá', 'nón', 'LISTEN_REPEAT', 'l/n', 'lúa'),
    mk(2, 'lua', 'Bông lúa vàng', 'lúa', 'PICTURE_NAMING', 'l/n', 'nón'),
    mk(3, 'la', 'Chiếc lá xanh', 'lá', 'LISTEN_REPEAT', 'l/n', 'ná'),
    mk(4, 'noi', 'Nồi cơm thơm', 'nồi', 'LISTEN_REPEAT', 'l/n', 'lồi'),
    mk(5, 'sao', 'Ngôi sao sáng', 'sao', 'PICTURE_NAMING', 's/x', 'xao'),
    mk(6, 'song', 'Dòng sông xanh', 'sông', 'LISTEN_REPEAT', 's/x', 'xông'),
    mk(7, 'chim', 'Chim chích bông', 'chim', 'PICTURE_NAMING', 'tr/ch', 'trim'),
    mk(8, 'trang', 'Vầng trăng tròn', 'trăng', 'LISTEN_REPEAT', 'tr/ch', 'chăng'),
    mk(9, 'thoc', 'Hạt thóc vàng', 'thóc', 'LISTEN_REPEAT', 't/c', 'thót'),
    mk(10, 'ban', 'Bàn học gỗ', 'bàn', 'LISTEN_REPEAT', 'n/ng', 'bàng'),
    mk(11, 'hop', 'Cái hộp nhỏ', 'hộp', 'PICTURE_NAMING', 'm/p', 'hộm'),
    mk(12, 'co', 'Chuyện cổ tích', 'cổ', 'LISTEN_REPEAT', 'hỏi/ngã', 'cỗ'),
    mk(13, 'man', 'Quả mận chín', 'mận', 'LISTEN_REPEAT', 'hỏi/ngã', 'mẫn'),
    mk(14, 'go', 'Con ngựa gỗ', 'gỗ', 'PICTURE_NAMING', 'hỏi/ngã', 'gổ'),
  ];
}

test('M4-1: 5-Box Leitner walks 1 -> 2 -> 3 -> 4 -> 5 (1/2/4/7/14d), resets to Box 1 on CONFUSED, and preserves box on UNCLEAR', () => {
  assert.deepEqual(LEITNER_BOX_INTERVAL_DAYS, { 1: 1, 2: 2, 3: 4, 4: 7, 5: 14 });
  const t0 = new Date('2026-12-13T08:00:00.000Z');

  // Walk 1 -> 2 -> 3 -> 4 -> 5 -> 5
  const step1 = computeNextLeitnerState({ currentBox: 1, verdict: 'CORRECT', now: t0 });
  assert.equal(step1.box, 2);
  assert.equal(step1.intervalDays, 2);
  assert.equal(step1.dueAt.getTime() - t0.getTime(), 2 * 86_400_000);

  const step2 = computeNextLeitnerState({ currentBox: step1.box, verdict: 'CORRECT', now: t0 });
  assert.equal(step2.box, 3);
  assert.equal(step2.intervalDays, 4);

  const step3 = computeNextLeitnerState({ currentBox: step2.box, verdict: 'CORRECT', now: t0 });
  assert.equal(step3.box, 4);
  assert.equal(step3.intervalDays, 7);

  const step4 = computeNextLeitnerState({ currentBox: step3.box, verdict: 'CORRECT', now: t0 });
  assert.equal(step4.box, 5);
  assert.equal(step4.intervalDays, 14);
  assert.equal(step4.dueAt.getTime() - t0.getTime(), 14 * 86_400_000);

  // Box 5 caps at 5
  const step5 = computeNextLeitnerState({ currentBox: step4.box, verdict: 'CORRECT', now: t0 });
  assert.equal(step5.box, 5);
  assert.equal(step5.intervalDays, 14);

  // UNCLEAR at Box 4 keeps Box 4 and schedules retry in 1 day
  const unclearAt4 = computeNextLeitnerState({ currentBox: 4, verdict: 'UNCLEAR', now: t0 });
  assert.equal(unclearAt4.box, 4);
  assert.equal(unclearAt4.intervalDays, 1);
  assert.equal(unclearAt4.dueAt.getTime() - t0.getTime(), 1 * 86_400_000);

  // CONFUSED at Box 5 resets immediately to Box 1 (+1 day)
  const confusedAt5 = computeNextLeitnerState({ currentBox: 5, verdict: 'CONFUSED', now: t0 });
  assert.equal(confusedAt5.box, 1);
  assert.equal(confusedAt5.intervalDays, 1);
  assert.equal(confusedAt5.dueAt.getTime() - t0.getTime(), 1 * 86_400_000);
});

test('M4-2: Daily Lesson Mixer builds 8 turns with 70/20/10 (5 NEW / 2 REVIEW / 1 CONFUSED_FOCUS) and enforces age-band turn kinds', () => {
  const catalog = buildFixtureCatalog();
  const childId = randomUUID();
  const now = new Date('2026-12-13T08:00:00.000Z');
  const duePast = new Date('2026-12-13T06:00:00.000Z');
  const futureNotDue = new Date('2026-12-16T08:00:00.000Z');

  const reviewItems: ReviewItemRowLike[] = [
    {
      id: randomUUID(),
      childId,
      exerciseId: catalog[0]!.id,
      box: 1,
      dueAt: duePast,
      lastVerdict: 'CORRECT',
      reviewCount: 1,
      updatedAt: duePast,
    },
    {
      id: randomUUID(),
      childId,
      exerciseId: catalog[1]!.id,
      box: 2,
      dueAt: duePast,
      lastVerdict: 'CORRECT',
      reviewCount: 2,
      updatedAt: duePast,
    },
    {
      id: randomUUID(),
      childId,
      exerciseId: catalog[6]!.id,
      box: 4,
      dueAt: futureNotDue,
      lastVerdict: 'CORRECT',
      reviewCount: 3,
      updatedAt: duePast,
    },
  ];

  const { units: northUnits, activeSpec } = buildSkillTreeUnits({
    learnerProfile: 'NORTH_STANDARD',
    catalog,
    reviewItems,
  });
  // NORTH_STANDARD orders l/n -> s/x -> tr/ch -> âm cuối -> thanh điệu
  assert.deepEqual(
    northUnits.map(u => u.pairGroup),
    ['l/n', 's/x', 'tr/ch', 'n/ng,t/c,m/p', 'hỏi/ngã'],
  );

  // Age 4-6: 5 NEW, 2 REVIEW, 1 CONFUSED_FOCUS, zero READ_WORD
  const turns4to6 = buildDailyLessonTurns({
    childId,
    dayStr: '2026-12-13',
    ageBand: '4-6',
    learnerProfile: 'NORTH_STANDARD',
    activeSpec,
    catalog,
    reviewItems,
    mostConfusedGroup: 's/x',
    now,
  });

  assert.equal(turns4to6.length, 8);
  const newCount = turns4to6.filter(t => t.sourceBucket === 'NEW').length;
  const revCount = turns4to6.filter(t => t.sourceBucket === 'REVIEW').length;
  const confCount = turns4to6.filter(t => t.sourceBucket === 'CONFUSED_FOCUS').length;
  assert.equal(newCount, 5);
  assert.equal(revCount, 2);
  assert.equal(confCount, 1);
  assert.equal(turns4to6.some(t => t.turnKind === 'READ_WORD'), false);
  assert.equal(turns4to6.every(t => t.exercise.slowPlaybackDefault === false), true);
  const confTurn = turns4to6.find(t => t.sourceBucket === 'CONFUSED_FOCUS')!;
  assert.equal(confTurn.exercise.phonologicalPair, 's/x');

  // Age 7-8: includes READ_WORD
  const turns7to8 = buildDailyLessonTurns({
    childId,
    dayStr: '2026-12-13',
    ageBand: '7-8',
    learnerProfile: 'NORTH_STANDARD',
    activeSpec,
    catalog,
    reviewItems,
    mostConfusedGroup: 's/x',
    now,
  });
  assert.equal(turns7to8.length, 8);
  assert.equal(turns7to8.some(t => t.turnKind === 'READ_WORD'), true);
});

test('M4-3: ETHNIC_MINORITY prioritizes Tones & Final Consonants, enforces LISTEN_SELECT before every minimal-pair speaking turn, sets slowPlaybackDefault=true, and splits Tone vs Coda mastery', async () => {
  const catalog = buildFixtureCatalog();
  const childId = randomUUID();
  const now = new Date('2026-12-13T08:00:00.000Z');
  const duePast = new Date('2026-12-13T05:00:00.000Z');

  // Child is STEADY on 3 tone items (Box 3/4) while CONFUSED on 2 final-consonant items (Box 1)
  const reviewItems: ReviewItemRowLike[] = [
    {
      id: randomUUID(),
      childId,
      exerciseId: catalog[11]!.id, // cổ (hỏi/ngã)
      box: 4,
      dueAt: new Date('2026-12-20T08:00:00.000Z'),
      lastVerdict: 'CORRECT',
      reviewCount: 4,
      updatedAt: now,
    },
    {
      id: randomUUID(),
      childId,
      exerciseId: catalog[12]!.id, // mận (hỏi/ngã)
      box: 3,
      dueAt: new Date('2026-12-17T08:00:00.000Z'),
      lastVerdict: 'CORRECT',
      reviewCount: 3,
      updatedAt: now,
    },
    {
      id: randomUUID(),
      childId,
      exerciseId: catalog[13]!.id, // gỗ (hỏi/ngã)
      box: 3,
      dueAt: new Date('2026-12-17T08:00:00.000Z'),
      lastVerdict: 'CORRECT',
      reviewCount: 3,
      updatedAt: now,
    },
    {
      id: randomUUID(),
      childId,
      exerciseId: catalog[8]!.id, // thóc (t/c coda)
      box: 1,
      dueAt: duePast,
      lastVerdict: 'CONFUSED',
      reviewCount: 2,
      updatedAt: duePast,
    },
    {
      id: randomUUID(),
      childId,
      exerciseId: catalog[10]!.id, // hộp (m/p coda)
      box: 1,
      dueAt: duePast,
      lastVerdict: 'CONFUSED',
      reviewCount: 2,
      updatedAt: duePast,
    },
  ];

  const path = await buildChildDailyPathResponse({
    child: {
      id: childId,
      ageBand: '4-6',
      learnerProfile: 'ETHNIC_MINORITY',
      dailyGoalMinutes: 5,
      streakDays: 2,
      streakFreezes: 1,
      lastStreakDate: '2026-12-12',
    },
    catalog,
    reviewItems,
    todayProgress: null,
    now,
  });

  // 1. Unit ordering prioritizes 6 Tones (Unit 1) & Final Consonants (Unit 2), then l/n, s/x, tr/ch
  assert.equal(path.units[0]?.title, '6 Thanh điệu tiếng Việt');
  assert.equal(path.units[1]?.title, 'Âm cuối -p, -t, -c, -ng, -nh');
  assert.deepEqual(
    path.units.slice(2).map(u => u.pairGroup),
    ['l/n', 's/x', 'tr/ch'],
  );

  // 2. Ethnic minority breakdown separates Tone mastery (STEADY) vs Final-Consonant mastery (NEEDS_REVIEW)
  assert.ok(path.ethnicMinorityBreakdown);
  assert.equal(path.ethnicMinorityBreakdown.toneMastery, 'STEADY');
  assert.equal(path.ethnicMinorityBreakdown.toneSteadyCount, 3);
  assert.equal(path.ethnicMinorityBreakdown.finalConsonantMastery, 'NEEDS_REVIEW');
  assert.equal(path.ethnicMinorityBreakdown.finalConsonantSteadyCount, 0);

  // 3. Every speaking turn on a minimal-pair item is immediately preceded by LISTEN_SELECT, and slowPlaybackDefault is true
  const turns = path.todayLesson.turns;
  assert.equal(turns.length, 8);
  assert.equal(turns.every(t => t.exercise.slowPlaybackDefault === true), true);
  assert.equal(turns.some(t => t.turnKind === 'READ_WORD'), false);

  let speakingTurnsChecked = 0;
  for (let i = 0; i < turns.length; i += 1) {
    const turn = turns[i]!;
    if (turn.turnKind !== 'LISTEN_SELECT' && turn.exercise.minimalPairText) {
      speakingTurnsChecked += 1;
      assert.ok(i > 0, 'Speaking turn on minimal pair must not appear at index 0 without LISTEN_SELECT');
      const prev = turns[i - 1]!;
      assert.equal(prev.turnKind, 'LISTEN_SELECT');
      assert.equal(prev.exercise.id, turn.exercise.id);
    }
  }
  assert.ok(speakingTurnsChecked >= 2);
});

test('M4-4: Humane Child Streak increments consecutive days, consumes 1 weekly streak freeze on 1 missed day, and replenishes freeze on new ISO week', () => {
  // Monday 2026-12-07 (ISO 2026-W50): first goal met -> streak 1, freezes 1
  const mon = evaluateHumaneStreakOnGoalMet({
    currentStreakDays: 0,
    currentStreakFreezes: 1,
    lastStreakDate: null,
    todayDayStr: '2026-12-07',
  });
  assert.equal(mon.streakDays, 1);
  assert.equal(mon.streakFreezes, 1);
  assert.equal(mon.freezeConsumed, false);

  // Same-day replay is idempotent
  const monReplay = evaluateHumaneStreakOnGoalMet({
    currentStreakDays: mon.streakDays,
    currentStreakFreezes: mon.streakFreezes,
    lastStreakDate: mon.lastStreakDate,
    todayDayStr: '2026-12-07',
  });
  assert.equal(monReplay.streakDays, 1);
  assert.equal(monReplay.streakFreezes, 1);

  // Tuesday 2026-12-08: consecutive yesterday -> streak 2, freezes 1
  const tue = evaluateHumaneStreakOnGoalMet({
    currentStreakDays: mon.streakDays,
    currentStreakFreezes: mon.streakFreezes,
    lastStreakDate: mon.lastStreakDate,
    todayDayStr: '2026-12-08',
  });
  assert.equal(tue.streakDays, 2);
  assert.equal(tue.streakFreezes, 1);

  // Skip Wednesday 2026-12-09, practice Thursday 2026-12-10 (still W50, 1 missed day) -> consumes freeze (1 -> 0) & increments streak (2 -> 3)!
  const thu = evaluateHumaneStreakOnGoalMet({
    currentStreakDays: tue.streakDays,
    currentStreakFreezes: tue.streakFreezes,
    lastStreakDate: tue.lastStreakDate,
    todayDayStr: '2026-12-10',
  });
  assert.equal(thu.streakDays, 3);
  assert.equal(thu.streakFreezes, 0);
  assert.equal(thu.freezeConsumed, true);

  // Skip Friday 2026-12-11, practice Saturday 2026-12-12 (still W50, 0 freezes left) -> resets cleanly to 1
  const sat = evaluateHumaneStreakOnGoalMet({
    currentStreakDays: thu.streakDays,
    currentStreakFreezes: thu.streakFreezes,
    lastStreakDate: thu.lastStreakDate,
    todayDayStr: '2026-12-12',
  });
  assert.equal(sat.streakDays, 1);
  assert.equal(sat.streakFreezes, 0);

  // Practice Sunday 2026-12-13 (W50) -> streak 2, freezes 0
  const sun = evaluateHumaneStreakOnGoalMet({
    currentStreakDays: sat.streakDays,
    currentStreakFreezes: sat.streakFreezes,
    lastStreakDate: sat.lastStreakDate,
    todayDayStr: '2026-12-13',
  });
  assert.equal(sun.streakDays, 2);
  assert.equal(sun.streakFreezes, 0);

  // Practice Monday 2026-12-14 (NEW ISO week 2026-W51!) -> streak 3 AND streakFreezes replenished back to 1!
  const nextMon = evaluateHumaneStreakOnGoalMet({
    currentStreakDays: sun.streakDays,
    currentStreakFreezes: sun.streakFreezes,
    lastStreakDate: sun.lastStreakDate,
    todayDayStr: '2026-12-14',
  });
  assert.equal(nextMon.streakDays, 3);
  assert.equal(nextMon.streakFreezes, 1);
  assert.equal(nextMon.freezeConsumed, false);
});

test('M4-5: Live HTTP surface for /daily-path, /daily-turn, /review-queue, /profile & /report ethnicMinorityBreakdown', async () => {
  const tempPublicDir = resolve('.local', `tmp-m4-daily-http-${randomUUID()}`);
  mkdirSync(resolve(tempPublicDir, 'audio', 'curated-vi'), { recursive: true });
  mkdirSync(resolve(tempPublicDir, 'illustrations', 'items'), { recursive: true });
  const wavBytes = buildDeterministicWav16kMono(600, 340);
  const cleanSvg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>';
  const catalog = buildFixtureCatalog();
  for (const ex of catalog) {
    if (ex.modelAudio) {
      const fileName = ex.modelAudio.split('/').at(-1)!;
      writeFileSync(resolve(tempPublicDir, 'audio', 'curated-vi', fileName), wavBytes);
    }
    if (ex.promptImage) {
      const imgFile = ex.promptImage.split('/').at(-1)!;
      writeFileSync(resolve(tempPublicDir, 'illustrations', 'items', imgFile), cleanSvg, 'utf8');
    }
  }

  const parentId = randomUUID();
  const users = new Map<string, Record<string, unknown>>([
    [
      parentId,
      {
        id: parentId,
        email: 'parent.m4@university.edu.vn',
        role: 'PARENT',
        status: 'ACTIVE',
        tokenVersion: 0,
      },
    ],
  ]);
  const children = new Map<string, Record<string, unknown>>();
  const exercises = new Map<string, Record<string, unknown>>(
    catalog.map(c => [
      c.id,
      {
        ...c,
        acceptedAnswers: [c.targetText],
        version: 1,
        maxAttempts: 3,
        approved: true,
        enabled: true,
        status: 'APPROVED',
        approvalTier: 'REVIEWED',
        ageBands: ['4-6', '7-8'],
        difficulty: 1,
      },
    ]),
  );
  const dailyProgresses = new Map<string, DailyProgressRowLike>();
  const reviewItems = new Map<string, ReviewItemRowLike>();

  const tx = {
    $queryRaw: async (strings: TemplateStringsArray) => {
      const sql = strings.join(' ');
      if (sql.includes('local_window')) {
        return [
          {
            startUtc: new Date('2026-12-01T00:00:00.000Z'),
            endUtc: new Date('2026-12-15T00:00:00.000Z'),
            from: '2026-12-01',
            to: '2026-12-15',
            days: 14,
          },
        ];
      }
      return [];
    },
    user: {
      findUnique: async ({ where }: { where: { id: string } }) => users.get(where.id) ?? null,
    },
    childProfile: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const id = randomUUID();
        const row = {
          id,
          guardianId: data.guardianId,
          nickname: data.nickname,
          ageBand: data.ageBand,
          currentStage: data.currentStage ?? 'STAGE_1_ARTICULATION',
          focusPhonemePairs: data.focusPhonemePairs ?? ['l/n'],
          dialectMode: data.dialectMode ?? 'STANDARD_SCHOOL',
          learnerProfile: data.learnerProfile ?? 'NORTH_STANDARD',
          dailyGoalMinutes: data.dailyGoalMinutes ?? 5,
          streakDays: 0,
          streakFreezes: 1,
          lastStreakDate: null,
          consentActive: true,
          dataEpoch: 1,
          assentGrantedAt: new Date(),
          deletedAt: null,
          guardianNotes: null,
          createdAt: new Date(),
        };
        children.set(id, row);
        return row;
      },
      findUnique: async ({ where }: { where: { id: string } }) => children.get(where.id) ?? null,
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const cur = children.get(where.id)!;
        const next = { ...cur, ...data };
        children.set(where.id, next);
        return next;
      },
    },
    exercise: {
      findMany: async () => [...exercises.values()],
      findUnique: async ({ where }: { where: { id: string } }) => exercises.get(where.id) ?? null,
    },
    dailyProgress: {
      findUnique: async ({
        where,
      }: {
        where: { childId_day: { childId: string; day: Date } };
      }) => {
        const key = `${where.childId_day.childId}:${formatUtcDayDate(where.childId_day.day)}`;
        return dailyProgresses.get(key) ?? null;
      },
      findMany: async ({ where }: { where: { childId: string } }) =>
        [...dailyProgresses.values()].filter(r => r.childId === where.childId),
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { childId_day: { childId: string; day: Date } };
        create: DailyProgressRowLike;
        update: Partial<DailyProgressRowLike>;
      }) => {
        const key = `${where.childId_day.childId}:${formatUtcDayDate(where.childId_day.day)}`;
        const prev = dailyProgresses.get(key);
        const row: DailyProgressRowLike = prev
          ? { ...prev, ...update }
          : { ...create, id: randomUUID() };
        dailyProgresses.set(key, row);
        return row;
      },
    },
    reviewItem: {
      findUnique: async ({
        where,
      }: {
        where: { childId_exerciseId: { childId: string; exerciseId: string } };
      }) => {
        const key = `${where.childId_exerciseId.childId}:${where.childId_exerciseId.exerciseId}`;
        return reviewItems.get(key) ?? null;
      },
      findMany: async ({ where }: { where: { childId: string } }) =>
        [...reviewItems.values()]
          .filter(r => r.childId === where.childId)
          .map(r => {
            const ex = exercises.get(r.exerciseId);
            return {
              ...r,
              exercise: ex
                ? {
                    id: String(ex.id),
                    targetText: String(ex.targetText),
                    minimalPairText: (ex.minimalPairText as string | null) ?? null,
                    phonologicalPair: (ex.phonologicalPair as string | null) ?? null,
                  }
                : null,
            };
          }),
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { childId_exerciseId: { childId: string; exerciseId: string } };
        create: ReviewItemRowLike;
        update: Partial<ReviewItemRowLike>;
      }) => {
        const key = `${where.childId_exerciseId.childId}:${where.childId_exerciseId.exerciseId}`;
        const prev = reviewItems.get(key);
        const row: ReviewItemRowLike = prev
          ? { ...prev, ...update }
          : { ...create, id: randomUUID() };
        reviewItems.set(key, row);
        return row;
      },
    },
    practiceAttempt: { findMany: async () => [] },
    practiceSession: { findMany: async () => [] },
    consentEvent: { findFirst: async () => null },
    practicePlanRevision: { findFirst: async () => null },
    practiceSchedule: { findFirst: async () => null },
  };
  const fakeDb = {
    ...tx,
    $transaction: async <T>(fn: (t: typeof tx) => Promise<T>) => fn(tx),
  };

  const platform = Object.create(Platform.prototype) as Platform;
  Object.assign(platform, {
    db: fakeDb,
    jwtSecret: TEST_JWT_SECRET,
    webPublicDir: tempPublicDir,
  });

  @Module({
    controllers: [ApiController],
    providers: [{ provide: Platform, useValue: platform }],
  })
  class DailyPathHttpTestModule {}

  const app = await NestFactory.create(DailyPathHttpTestModule, { logger: false });
  configureHttpSurface(app, { webPublicDir: tempPublicDir });
  await app.listen(0, '127.0.0.1');

  try {
    const port = (app.getHttpServer().address() as { port: number }).port;
    const base = `http://127.0.0.1:${port}/v1`;
    const token = issueAccessToken(parentId, TEST_JWT_SECRET, { role: 'PARENT', tokenVersion: 0 });
    const authHeaders = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };

    // 1. Create child with ETHNIC_MINORITY learnerProfile & 3-minute dailyGoalMinutes
    const createRes = await fetch(`${base}/children`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        nickname: 'Bé Bản Cao',
        ageBand: '4-6',
        learnerProfile: 'ETHNIC_MINORITY',
        dailyGoalMinutes: 3,
      }),
    });
    assert.equal(createRes.status, 201);
    const createdChild = ChildResponse.parse(await createRes.json());
    assert.equal(createdChild.learnerProfile, 'ETHNIC_MINORITY');
    assert.equal(createdChild.dailyGoalMinutes, 3);

    // 2. Fetch GET /children/:id/daily-path
    const dpRes = await fetch(`${base}/children/${createdChild.id}/daily-path`, {
      headers: authHeaders,
    });
    assert.equal(dpRes.status, 200);
    const dailyPath = DailyPathResponse.parse(await dpRes.json());
    assert.equal(dailyPath.learnerProfile, 'ETHNIC_MINORITY');
    assert.equal(dailyPath.todayLesson.turns.length, 8);
    assert.ok(dailyPath.ethnicMinorityBreakdown);

    // 3. Submit daily turns + WordRain missed card via POST /children/:id/daily-turn
    const toneExId = catalog[11]!.id;
    const codaExId = catalog[8]!.id;

    // 2 CORRECT reviews on toneExId -> Box 1 -> 2 -> 3
    const t1 = await fetch(`${base}/children/${createdChild.id}/daily-turn`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        exerciseId: toneExId,
        verdict: 'CORRECT',
        durationSeconds: 120,
        xpEarned: 20,
        source: 'DAILY_LESSON',
      }),
    });
    assert.equal(t1.status, 201);
    const turnRes1 = CompleteDailyTurnResponse.parse(await t1.json());
    assert.equal(turnRes1.leitnerBox, 2);
    assert.equal(turnRes1.todayMinutes, 2);
    assert.equal(turnRes1.goalMet, false);

    const t2 = await fetch(`${base}/children/${createdChild.id}/daily-turn`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        exerciseId: toneExId,
        verdict: 'CORRECT',
        durationSeconds: 90,
        xpEarned: 20,
        source: 'DAILY_LESSON',
      }),
    });
    assert.equal(t2.status, 201);
    const turnRes2 = CompleteDailyTurnResponse.parse(await t2.json());
    assert.equal(turnRes2.leitnerBox, 3);
    assert.equal(turnRes2.todayMinutes, 3);
    assert.equal(turnRes2.goalMet, true);
    assert.equal(turnRes2.streakDays, 1);

    // WordRain missed card on codaExId -> resets to Box 1
    const t3 = await fetch(`${base}/children/${createdChild.id}/daily-turn`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        exerciseId: codaExId,
        verdict: 'CONFUSED',
        durationSeconds: 15,
        source: 'WORD_RAIN',
      }),
    });
    assert.equal(t3.status, 201);
    const turnRes3 = CompleteDailyTurnResponse.parse(await t3.json());
    assert.equal(turnRes3.leitnerBox, 1);

    // 4. GET /children/:id/review-queue lists upcoming items in Box 3 and Box 1
    const rqRes = await fetch(`${base}/children/${createdChild.id}/review-queue`, {
      headers: authHeaders,
    });
    assert.equal(rqRes.status, 200);
    const rq = ReviewQueueResponse.parse(await rqRes.json());
    assert.equal(rq.upcomingCount, 2);
    assert.equal(rq.boxCounts['3'], 1);
    assert.equal(rq.boxCounts['1'], 1);

    // 5. GET /children/:id/report returns separate ethnicMinorityBreakdown + dailyStreakSummary
    const repRes = await fetch(`${base}/children/${createdChild.id}/report`, {
      headers: authHeaders,
    });
    assert.equal(repRes.status, 200);
    const report = ProgressReportResponse.parse(await repRes.json());
    assert.ok(report.ethnicMinorityBreakdown);
    assert.equal(report.ethnicMinorityBreakdown.toneSteadyCount, 1);
    assert.equal(report.ethnicMinorityBreakdown.finalConsonantMastery, 'NEEDS_REVIEW');
    assert.ok(report.dailyStreakSummary);
    assert.equal(report.dailyStreakSummary.goalMetToday, true);
    assert.equal(report.dailyStreakSummary.streakDays, 1);

    // 6. PUT /children/:id/profile updates learnerProfile & dailyGoalMinutes cleanly
    const profRes = await fetch(`${base}/children/${createdChild.id}/profile`, {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({
        learnerProfile: 'NORTH_STANDARD',
        dailyGoalMinutes: 10,
      }),
    });
    assert.equal(profRes.status, 200);
    const updatedChild = ChildResponse.parse(await profRes.json());
    assert.equal(updatedChild.learnerProfile, 'NORTH_STANDARD');
    assert.equal(updatedChild.dailyGoalMinutes, 10);
  } finally {
    await app.close();
    rmSync(tempPublicDir, { recursive: true, force: true });
  }
});
