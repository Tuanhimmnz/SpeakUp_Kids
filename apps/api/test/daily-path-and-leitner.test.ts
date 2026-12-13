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
  GuardianDataExportResponse,
  ProgressReportResponse,
  ReviewDetailResponse,
  ReviewQueueResponse,
  ReviewResponse,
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

test('M4-1: 5-Box Leitner walks 1 -> 2 -> 3 -> 4 -> 5 (1/2/4/7/14d anchored to 00:00 Asia/Ho_Chi_Minh), resets to Box 1 on CONFUSED, and preserves box on UNCLEAR', () => {
  assert.deepEqual(LEITNER_BOX_INTERVAL_DAYS, { 1: 1, 2: 2, 3: 4, 4: 7, 5: 14 });
  // 2026-12-13T08:00:00.000Z is 2026-12-13 15:00:00 +07:00 (VN day 2026-12-13, VN midnight = 2026-12-12T17:00:00.000Z)
  const t0 = new Date('2026-12-13T08:00:00.000Z');

  // Walk 1 -> 2 -> 3 -> 4 -> 5 -> 5
  const step1 = computeNextLeitnerState({ currentBox: 1, verdict: 'CORRECT', now: t0 });
  assert.equal(step1.box, 2);
  assert.equal(step1.intervalDays, 2);
  assert.equal(step1.dueAt.toISOString(), '2026-12-14T17:00:00.000Z'); // 2026-12-15 00:00:00.000 +07:00
  assert.ok(step1.dueAt.getTime() > t0.getTime());

  const step2 = computeNextLeitnerState({ currentBox: step1.box, verdict: 'CORRECT', now: t0 });
  assert.equal(step2.box, 3);
  assert.equal(step2.intervalDays, 4);
  assert.equal(step2.dueAt.toISOString(), '2026-12-16T17:00:00.000Z'); // 2026-12-17 00:00:00.000 +07:00

  const step3 = computeNextLeitnerState({ currentBox: step2.box, verdict: 'CORRECT', now: t0 });
  assert.equal(step3.box, 4);
  assert.equal(step3.intervalDays, 7);
  assert.equal(step3.dueAt.toISOString(), '2026-12-19T17:00:00.000Z'); // 2026-12-20 00:00:00.000 +07:00

  const step4 = computeNextLeitnerState({ currentBox: step3.box, verdict: 'CORRECT', now: t0 });
  assert.equal(step4.box, 5);
  assert.equal(step4.intervalDays, 14);
  assert.equal(step4.dueAt.toISOString(), '2026-12-26T17:00:00.000Z'); // 2026-12-27 00:00:00.000 +07:00

  // Box 5 caps at 5
  const step5 = computeNextLeitnerState({ currentBox: step4.box, verdict: 'CORRECT', now: t0 });
  assert.equal(step5.box, 5);
  assert.equal(step5.intervalDays, 14);
  assert.equal(step5.dueAt.toISOString(), '2026-12-26T17:00:00.000Z');

  // UNCLEAR at Box 4 keeps Box 4 and schedules retry in 1 day (preserves existing behavior)
  const unclearAt4 = computeNextLeitnerState({ currentBox: 4, verdict: 'UNCLEAR', now: t0 });
  assert.equal(unclearAt4.box, 4);
  assert.equal(unclearAt4.intervalDays, 1);
  assert.equal(unclearAt4.dueAt.getTime() - t0.getTime(), 1 * 86_400_000);

  // CONFUSED at Box 5 resets immediately to Box 1 (+1 VN calendar day -> 2026-12-14 00:00 +07:00)
  const confusedAt5 = computeNextLeitnerState({ currentBox: 5, verdict: 'CONFUSED', now: t0 });
  assert.equal(confusedAt5.box, 1);
  assert.equal(confusedAt5.intervalDays, 1);
  assert.equal(confusedAt5.dueAt.toISOString(), '2026-12-13T17:00:00.000Z');
  assert.ok(confusedAt5.dueAt.getTime() > t0.getTime());

  // Late-evening VN check: 2026-12-13 23:30 +07:00 (16:30Z) -> next day 00:00 +07:00 (17:00Z)
  const lateEveningVn = new Date('2026-12-13T16:30:00.000Z');
  const nextMorningDue = computeNextLeitnerState({
    currentBox: 5,
    verdict: 'CONFUSED',
    now: lateEveningVn,
  });
  assert.equal(nextMorningDue.dueAt.toISOString(), '2026-12-13T17:00:00.000Z');
  assert.ok(nextMorningDue.dueAt.getTime() > lateEveningVn.getTime());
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

    // 7. Concurrent daily-turn submissions serialize without losing XP updates
    const xpBeforeConcurrent = turnRes3.todayXp;
    const [concA, concB] = await Promise.all([
      fetch(`${base}/children/${createdChild.id}/daily-turn`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          idempotencyKey: 'conc-wr-1',
          word: 'nón',
          verdict: 'CORRECT',
          xpEarned: 10,
          durationSeconds: 10,
          source: 'WORD_RAIN',
        }),
      }),
      fetch(`${base}/children/${createdChild.id}/daily-turn`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          idempotencyKey: 'conc-wr-2',
          word: 'lúa',
          verdict: 'CORRECT',
          xpEarned: 15,
          durationSeconds: 10,
          source: 'WORD_RAIN',
        }),
      }),
    ]);
    assert.equal(concA.status, 201);
    assert.equal(concB.status, 201);
    const parsedConcA = CompleteDailyTurnResponse.parse(await concA.json());
    const parsedConcB = CompleteDailyTurnResponse.parse(await concB.json());
    assert.equal(
      Math.max(parsedConcA.todayXp, parsedConcB.todayXp),
      xpBeforeConcurrent + 25,
      'Concurrent daily-turn calls must preserve both +10 XP and +15 XP updates without lost update race',
    );
  } finally {
    await app.close();
    rmSync(tempPublicDir, { recursive: true, force: true });
  }
});

test('Wave2-P0/P1: Owning PARENT confirms unclear (speechDetected=false) attempt idempotently via PUT /attempts/:id/reviews/2, ?unitId= focuses lesson unit, completeDailyTurn deduplicates idempotencyKey + exact WORD_RAIN lookup, and consent revocation erases DailyProgress/ReviewItem & resets streak', async () => {
  const tempPublicDir = resolve('.local', `tmp-w2-guardian-leitner-${randomUUID()}`);
  mkdirSync(resolve(tempPublicDir, 'audio', 'curated-vi'), { recursive: true });
  mkdirSync(resolve(tempPublicDir, 'illustrations', 'items'), { recursive: true });

  const wavBytes = buildDeterministicWav16kMono(600, 340);
  const cleanSvg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>';
  const catalog = buildFixtureCatalog();
  for (const ex of catalog) {
    if (ex.modelAudio) {
      writeFileSync(resolve(tempPublicDir, 'audio', 'curated-vi', ex.modelAudio.split('/').at(-1)!), wavBytes);
    }
    if (ex.promptImage) {
      writeFileSync(resolve(tempPublicDir, 'illustrations', 'items', ex.promptImage.split('/').at(-1)!), cleanSvg, 'utf8');
    }
  }

  const parentId = randomUUID();
  const specialistId = randomUUID();
  const otherParentId = randomUUID();
  const users = new Map<string, Record<string, unknown>>([
    [parentId, { id: parentId, email: 'parent.w2@university.edu.vn', role: 'PARENT', status: 'ACTIVE', tokenVersion: 0 }],
    [specialistId, { id: specialistId, email: 'slp.w2@university.edu.vn', role: 'SPECIALIST', status: 'ACTIVE', tokenVersion: 0 }],
    [otherParentId, { id: otherParentId, email: 'other.w2@university.edu.vn', role: 'PARENT', status: 'ACTIVE', tokenVersion: 0 }],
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
  const reviewRevisions: Array<{
    id: string;
    attemptId: string;
    revision: number;
    actorId: string;
    decision: string;
    reason: string;
    createdAt: Date;
  }> = [];
  const consentEvents: Array<Record<string, unknown>> = [];
  const systemAudits: Array<Record<string, unknown>> = [];
  let exerciseFindFirstCalls = 0;

  const targetEx = catalog[4]!; // 'sao' (s/x)
  const firstCatalogEx = catalog[0]!; // 'nón' (l/n) — rows[0]!
  const sessionId = randomUUID();
  const unclearAttemptId = randomUUID();
  const attempts = new Map<string, Record<string, unknown>>();
  const sessions = new Map<string, Record<string, unknown>>();

  const tx = {
    $queryRaw: async () => [],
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
          dailyGoalMinutes: data.dailyGoalMinutes ?? 3,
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
    specialistAssignment: {
      findFirst: async ({ where }: { where: { childId: string; specialistId: string } }) =>
        where.specialistId === specialistId
          ? { id: 'asgn-w2', childId: where.childId, specialistId, active: true, specialist: { role: 'SPECIALIST' } }
          : null,
      updateMany: async () => ({ count: 1 }),
    },
    exercise: {
      findFirst: async ({ where }: { where: { OR?: Array<{ targetText?: { equals?: string }; title?: { equals?: string } }> } }) => {
        exerciseFindFirstCalls += 1;
        const eqWord =
          where.OR?.[0]?.targetText?.equals?.toLocaleLowerCase('vi-VN') ??
          where.OR?.[1]?.title?.equals?.toLocaleLowerCase('vi-VN') ??
          '';
        for (const ex of exercises.values()) {
          if (
            String(ex.targetText).toLocaleLowerCase('vi-VN') === eqWord ||
            String(ex.title).toLocaleLowerCase('vi-VN') === eqWord
          ) {
            return ex;
          }
        }
        return null;
      },
      findMany: async () => [...exercises.values()],
      findUnique: async ({ where }: { where: { id: string } }) => exercises.get(where.id) ?? null,
    },
    dailyProgress: {
      findUnique: async ({ where }: { where: { childId_day: { childId: string; day: Date } } }) => {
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
        const row: DailyProgressRowLike = prev ? { ...prev, ...update } : { ...create, id: randomUUID() };
        dailyProgresses.set(key, row);
        return row;
      },
      deleteMany: async ({ where }: { where: { childId: string } }) => {
        let count = 0;
        for (const [k, v] of dailyProgresses.entries()) {
          if (v.childId === where.childId) {
            dailyProgresses.delete(k);
            count += 1;
          }
        }
        return { count };
      },
    },
    reviewItem: {
      findUnique: async ({ where }: { where: { childId_exerciseId: { childId: string; exerciseId: string } } }) => {
        const key = `${where.childId_exerciseId.childId}:${where.childId_exerciseId.exerciseId}`;
        return reviewItems.get(key) ?? null;
      },
      findMany: async ({ where }: { where: { childId: string } }) =>
        [...reviewItems.values()].filter(r => r.childId === where.childId),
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
        const row: ReviewItemRowLike = prev ? { ...prev, ...update } : { ...create, id: randomUUID() };
        reviewItems.set(key, row);
        return row;
      },
      deleteMany: async ({ where }: { where: { childId: string } }) => {
        let count = 0;
        for (const [k, v] of reviewItems.entries()) {
          if (v.childId === where.childId) {
            reviewItems.delete(k);
            count += 1;
          }
        }
        return { count };
      },
    },
    practiceSession: {
      findUnique: async ({ where }: { where: { id: string } }) => sessions.get(where.id) ?? null,
      findMany: async () => [],
      updateMany: async () => ({ count: 0 }),
      count: async () => sessions.size,
    },
    practiceAttempt: {
      findUnique: async ({ where }: { where: { id: string } }) => attempts.get(where.id) ?? null,
      findUniqueOrThrow: async ({ where }: { where: { id: string } }) => {
        const found = attempts.get(where.id);
        if (!found) throw new Error('Attempt not found');
        return {
          ...found,
          reviews: reviewRevisions
            .filter(r => r.attemptId === where.id)
            .sort((a, b) => a.revision - b.revision),
        };
      },
      findMany: async () => [],
      updateMany: async () => ({ count: 0 }),
      count: async () => attempts.size,
    },
    reviewRevision: {
      create: async ({ data }: { data: { attemptId: string; revision: number; actorId: string; decision: string; reason: string } }) => {
        const row = {
          id: randomUUID(),
          attemptId: data.attemptId,
          revision: data.revision,
          actorId: data.actorId,
          decision: data.decision,
          reason: data.reason,
          createdAt: new Date(),
        };
        reviewRevisions.push(row);
        return row;
      },
      deleteMany: async ({ where }: { where: { attempt: { childId: string } } }) => {
        const before = reviewRevisions.length;
        for (let i = reviewRevisions.length - 1; i >= 0; i -= 1) {
          const att = attempts.get(reviewRevisions[i]!.attemptId);
          if (att?.childId === where.attempt.childId) {
            reviewRevisions.splice(i, 1);
          }
        }
        return { count: before - reviewRevisions.length };
      },
    },
    auditEvent: { findMany: async () => [] },
    consentEvent: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: randomUUID(), createdAt: new Date(), ...data };
        consentEvents.push(row);
        return row;
      },
      findMany: async ({ where }: { where: { childId: string } }) =>
        consentEvents.filter(e => e.childId === where.childId),
    },
    practicePlanRevision: { deleteMany: async () => ({ count: 0 }) },
    practiceSchedule: { deleteMany: async () => ({ count: 0 }) },
    stickerUnlock: { deleteMany: async () => ({ count: 0 }), count: async () => 0 },
    gameSession: { deleteMany: async () => ({ count: 0 }) },
    cleanupTask: { upsert: async () => ({}) },
    invitation: { updateMany: async () => ({ count: 0 }) },
    systemAuditEvent: {
      findFirst: async ({ where }: { where: { action?: string; targetId?: string } }) =>
        [...systemAudits]
          .reverse()
          .find(a => a.action === where.action && a.targetId === where.targetId) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const row = { id: randomUUID(), createdAt: new Date(), ...data };
        systemAudits.push(row);
        return row;
      },
    },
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
  class Wave2DailyAndGuardianTestModule {}

  const app = await NestFactory.create(Wave2DailyAndGuardianTestModule, { logger: false });
  configureHttpSurface(app, { webPublicDir: tempPublicDir });
  await app.listen(0, '127.0.0.1');

  try {
    const port = (app.getHttpServer().address() as { port: number }).port;
    const base = `http://127.0.0.1:${port}/v1`;
    const parentToken = issueAccessToken(parentId, TEST_JWT_SECRET, { role: 'PARENT', tokenVersion: 0 });
    const specialistToken = issueAccessToken(specialistId, TEST_JWT_SECRET, { role: 'SPECIALIST', tokenVersion: 0 });
    const otherParentToken = issueAccessToken(otherParentId, TEST_JWT_SECRET, { role: 'PARENT', tokenVersion: 0 });
    const parentHeaders = {
      Authorization: `Bearer ${parentToken}`,
      'Content-Type': 'application/json',
    };

    const createRes = await fetch(`${base}/children`, {
      method: 'POST',
      headers: parentHeaders,
      body: JSON.stringify({
        nickname: 'Bé Minh An',
        ageBand: '4-6',
        learnerProfile: 'NORTH_STANDARD',
        dailyGoalMinutes: 3,
      }),
    });
    assert.equal(createRes.status, 201);
    const child = ChildResponse.parse(await createRes.json());

    // Seed an unclear attempt (`speechDetected = false`) with existing revision=1 so guardian confirms revision=2
    const snapshot = {
      id: targetEx.id,
      title: targetEx.title,
      targetText: targetEx.targetText,
      acceptedAnswers: [targetEx.targetText],
      contentUnit: 'WORD',
      interactionMode: targetEx.interactionMode,
      version: 1,
      maxAttempts: 3,
      modelAudio: targetEx.modelAudio,
      promptImage: targetEx.promptImage,
    };
    sessions.set(sessionId, {
      id: sessionId,
      childId: child.id,
      exerciseId: targetEx.id,
      snapshot,
      state: 'COMPLETED',
    });
    attempts.set(unclearAttemptId, {
      id: unclearAttemptId,
      childId: child.id,
      sessionId,
      dataEpoch: 1,
      status: 'COMPLETED',
      snapshot,
      speech: {
        schemaVersion: 1,
        transcript: '',
        recognitionConfidence: null,
        confidenceKind: null,
        quality: {
          durationSeconds: 0.9,
          rms: 0.002,
          clippingRatio: 0,
          speechDetected: false,
          code: 'NO_SPEECH',
        },
        provenance: {
          provider: 'local',
          model: 'phowhisper-base-vi',
          revision: 'v1',
          engine: 'ctranslate2',
          preprocessingVersion: 'v1',
          language: 'vi',
          promptUsed: false,
        },
        latencyMs: 85,
        rawSignals: {},
      },
      evaluation: {
        ruleVersion: 'transcript-exact-v1',
        calibrated: false,
        transcript: '',
        normalizedTranscript: '',
        recognitionConfidence: null,
        feedbackCode: 'NEEDS_REVIEW',
        eligible: false,
      },
    });
    reviewRevisions.push({
      id: randomUUID(),
      attemptId: unclearAttemptId,
      revision: 1,
      actorId: parentId,
      decision: 'NEEDS_REVIEW',
      reason: 'Bản thu nhỏ tiếng cần phụ huynh nghe lại trực tiếp.',
      createdAt: new Date(),
    });

    // 1a. Non-owning PARENT gets 404; assigned SPECIALIST still gets 409 REVIEW_NOT_ALLOWED on speechDetected=false
    const strangerPut = await fetch(`${base}/attempts/${unclearAttemptId}/reviews/2`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${otherParentToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        decision: 'TARGET_MATCHED',
        reason: 'Người lạ không được phép xác nhận bản thu của bé.',
      }),
    });
    assert.equal(strangerPut.status, 404);

    const slpPut = await fetch(`${base}/attempts/${unclearAttemptId}/reviews/2`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${specialistToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        decision: 'TARGET_MATCHED',
        reason: 'Chuyên viên không được đánh giá bản thu không có giọng nói.',
      }),
    });
    assert.equal(slpPut.status, 409);
    assert.equal((await slpPut.json()).code, 'REVIEW_NOT_ALLOWED');

    // 1b. Owning PARENT reads GET /attempts/:id/reviews (200) and confirms PUT /attempts/:id/reviews/2 idempotently!
    const getRevBefore = await fetch(`${base}/attempts/${unclearAttemptId}/reviews`, {
      headers: { Authorization: `Bearer ${parentToken}` },
    });
    assert.equal(getRevBefore.status, 200);
    const parsedDetailBefore = ReviewDetailResponse.parse(await getRevBefore.json());
    assert.equal(parsedDetailBefore.effectiveRevision, 1);

    const parentConfirm1 = await fetch(`${base}/attempts/${unclearAttemptId}/reviews/2`, {
      method: 'PUT',
      headers: parentHeaders,
      body: JSON.stringify({
        decision: 'TARGET_MATCHED',
        reason: 'Phụ huynh đã nghe lại bản thu tại nhà và xác nhận con đọc rõ từ mục tiêu.',
      }),
    });
    assert.equal(parentConfirm1.status, 200);
    const rev2 = ReviewResponse.parse(await parentConfirm1.json());
    assert.equal(rev2.revision, 2);
    assert.equal(rev2.decision, 'TARGET_MATCHED');

    // ReviewItem promoted once to Box 2, and ZERO fabricated todayMinutes / todayXp
    const revItemAfter1 = reviewItems.get(`${child.id}:${targetEx.id}`);
    assert.ok(revItemAfter1);
    assert.equal(revItemAfter1.box, 2);
    assert.equal(revItemAfter1.reviewCount, 1);
    assert.equal(dailyProgresses.size, 0);

    // Retry same PUT /attempts/:id/reviews/2 -> idempotent 200, box stays 2 (NOT 3!)
    const parentConfirmReplay = await fetch(`${base}/attempts/${unclearAttemptId}/reviews/2`, {
      method: 'PUT',
      headers: parentHeaders,
      body: JSON.stringify({
        decision: 'TARGET_MATCHED',
        reason: 'Phụ huynh nhấn xác nhận lần 2 do mạng chậm.',
      }),
    });
    assert.equal(parentConfirmReplay.status, 200);
    assert.equal(reviewItems.get(`${child.id}:${targetEx.id}`)?.box, 2);
    assert.equal(reviewItems.get(`${child.id}:${targetEx.id}`)?.reviewCount, 1);
    assert.equal(reviewRevisions.filter(r => r.attemptId === unclearAttemptId).length, 2);

    const getRevAfter = await fetch(`${base}/attempts/${unclearAttemptId}/reviews`, {
      headers: { Authorization: `Bearer ${parentToken}` },
    });
    assert.equal(getRevAfter.status, 200);
    const parsedDetailAfter = ReviewDetailResponse.parse(await getRevAfter.json());
    assert.equal(parsedDetailAfter.effectiveDecision, 'TARGET_MATCHED');
    assert.equal(parsedDetailAfter.effectiveRevision, 2);
    assert.equal(parsedDetailAfter.eligible, true);

    // 2. completeDailyTurn idempotencyKey deduplication + exact WORD_RAIN target lookup + custom word safety
    const idemKey = `turn-idem-${randomUUID()}`;
    const turnBody = {
      exerciseId: catalog[0]!.id, // 'nón' (l/n) -> unlocks Unit 2 (s/x) once 2 l/n items reach Box >= 2
      verdict: 'CORRECT',
      durationSeconds: 180,
      xpEarned: 25,
      lessonCompleted: true,
      idempotencyKey: idemKey,
      unitId: 'unit-north-1-ln',
    };
    const idemRes1 = await fetch(`${base}/children/${child.id}/daily-turn`, {
      method: 'POST',
      headers: parentHeaders,
      body: JSON.stringify(turnBody),
    });
    assert.equal(idemRes1.status, 201);
    const idemData1 = CompleteDailyTurnResponse.parse(await idemRes1.json());
    assert.equal(idemData1.todayXp, 25);
    assert.equal(idemData1.todayMinutes, 3);
    assert.equal(idemData1.leitnerBox, 2);
    assert.equal(idemData1.streakDays, 1);

    // Replay with identical idempotencyKey -> returns exact cached response without double XP/minutes/box!
    const idemRes2 = await fetch(`${base}/children/${child.id}/daily-turn`, {
      method: 'POST',
      headers: parentHeaders,
      body: JSON.stringify(turnBody),
    });
    assert.equal(idemRes2.status, 201);
    const idemData2 = CompleteDailyTurnResponse.parse(await idemRes2.json());
    assert.deepEqual(idemData2, idemData1);
    assert.equal(reviewItems.get(`${child.id}:${catalog[0]!.id}`)?.box, 2);

    // Promote second l/n item so Unit 2 (`unit-north-2-sx`) unlocks
    await fetch(`${base}/children/${child.id}/daily-turn`, {
      method: 'POST',
      headers: parentHeaders,
      body: JSON.stringify({
        exerciseId: catalog[1]!.id,
        verdict: 'CORRECT',
        durationSeconds: 30,
        xpEarned: 15,
      }),
    });

    // Exact WORD_RAIN lookup hits exercise.findFirst for 'trăng' (`catalog[7]`)
    const beforeFindFirst = exerciseFindFirstCalls;
    const wrExactRes = await fetch(`${base}/children/${child.id}/daily-turn`, {
      method: 'POST',
      headers: parentHeaders,
      body: JSON.stringify({
        word: 'trăng',
        verdict: 'CORRECT',
        xpEarned: 15,
        durationSeconds: 15,
        source: 'WORD_RAIN',
      }),
    });
    assert.equal(wrExactRes.status, 201);
    assert.ok(exerciseFindFirstCalls > beforeFindFirst);
    assert.equal(reviewItems.get(`${child.id}:${catalog[7]!.id}`)?.box, 2);

    // Custom WORD_RAIN word NOT in Exercise records XP but NEVER corrupts rows[0] (`firstCatalogEx`, which is at Box 2!)
    const wrCustomRes = await fetch(`${base}/children/${child.id}/daily-turn`, {
      method: 'POST',
      headers: parentHeaders,
      body: JSON.stringify({
        word: 'khủng long vũ trụ',
        verdict: 'CONFUSED',
        xpEarned: 10,
        durationSeconds: 15,
        source: 'WORD_RAIN',
      }),
    });
    assert.equal(wrCustomRes.status, 201);
    assert.equal(
      reviewItems.get(`${child.id}:${firstCatalogEx.id}`)?.box,
      2,
      'rows[0] ReviewItem must NOT be reset to Box 1 by an unrelated custom WORD_RAIN word',
    );

    // 3. GET /children/:id/daily-path?unitId=unit-north-2-sx builds todayLesson focused on unlocked Unit 2 (s/x)!
    const unit2PathRes = await fetch(
      `${base}/children/${child.id}/daily-path?unitId=unit-north-2-sx`,
      { headers: parentHeaders },
    );
    assert.equal(unit2PathRes.status, 200);
    const unit2Path = DailyPathResponse.parse(await unit2PathRes.json());
    const unit2Entry = unit2Path.units.find(u => u.unitId === 'unit-north-2-sx');
    assert.equal(unit2Entry?.unlocked, true);
    assert.equal(unit2Path.todayLesson.unitId, 'unit-north-2-sx');
    assert.equal(unit2Path.todayLesson.lessonTitle, 'Gió nhẹ S & X');
    assert.equal(
      unit2Path.todayLesson.turns.every(t => t.exercise.phonologicalPair === 's/x'),
      true,
    );

    // 4. Consent revocation erases DailyProgress & ReviewItem, resets streakDays=0, and keeps /export contract-valid
    assert.ok(dailyProgresses.size > 0);
    assert.ok(reviewItems.size > 0);
    assert.equal(children.get(child.id)?.streakDays, 1);

    const revokeRes = await fetch(`${base}/children/${child.id}/consent`, {
      method: 'PUT',
      headers: parentHeaders,
      body: JSON.stringify({ granted: false, version: 'audio-practice-v1' }),
    });
    assert.equal(revokeRes.status, 200);
    assert.equal(dailyProgresses.size, 0);
    assert.equal(reviewItems.size, 0);
    assert.equal(children.get(child.id)?.streakDays, 0);
    assert.equal(children.get(child.id)?.streakFreezes, 1);
    assert.equal(children.get(child.id)?.lastStreakDate, null);

    const exportRes = await fetch(`${base}/children/${child.id}/export`, {
      headers: parentHeaders,
    });
    assert.equal(exportRes.status, 200);
    const exported = GuardianDataExportResponse.parse(await exportRes.json());
    assert.equal(exported.child.consentActive, false);
  } finally {
    await app.close();
    rmSync(tempPublicDir, { recursive: true, force: true });
  }
});
