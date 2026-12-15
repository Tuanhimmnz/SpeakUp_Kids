import 'reflect-metadata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  ChildResponse,
  CompleteDailyTurnResponse,
  GameContentResponse,
  GameSummaryResponse,
  ProgressReportResponse,
  type CompleteDailyTurnResponseType,
} from '@speakup/contracts';
import { buildDeterministicWav16kMono } from '../src/content-media.js';
import {
  clearChildDailyPathCaches,
  commitSubMinuteRemainder,
  evaluateHumaneStreakOnGoalMet,
  formatUtcDayDate,
  formatVnDay,
  getSubMinuteRemainderCacheSize,
  getSubMinuteRemainderForKey,
  recordChildDailyTurn,
  resolveDisplayedStreakState,
  type DailyProgressDbDelegate,
  type DailyProgressRowLike,
} from '../src/daily-path.js';
import { ApiController } from '../src/http.js';
import { configureHttpSurface } from '../src/http-surface.js';
import { scanLogTextForSensitiveData } from '../src/log-scanner.js';
import { Platform } from '../src/platform.js';
import {
  buildPhonemeGroupMastery,
  buildProgressReport,
  buildReportDailyStreakSummary,
  toReportReviewRowInput,
  type ReportReviewRowInput,
  type ReportSession,
} from '../src/progress.js';
import type { ReviewItemRowLike } from '../src/review.js';
import { issueAccessToken } from '../src/security.js';

const TEST_JWT_SECRET = 'v21-backend-report-streak-and-game-turn-secret-32c!!';

interface FixtureEx {
  id: string;
  slug: string;
  title: string;
  targetText: string;
  phonologicalPair: string;
  minimalPairText: string;
  modelAudio: string;
  promptImage: string;
}

function buildV21Catalog(): FixtureEx[] {
  const mk = (
    idx: number,
    slug: string,
    title: string,
    targetText: string,
    phonologicalPair: string,
    minimalPairText: string,
  ): FixtureEx => ({
    id: `21000000-0000-4000-8000-${String(idx).padStart(12, '0')}`,
    slug,
    title,
    targetText,
    phonologicalPair,
    minimalPairText,
    modelAudio: `/audio/curated-vi/${slug}.wav`,
    promptImage: `/illustrations/items/${slug}.svg`,
  });
  return [
    mk(1, 'non', 'Chiếc nón lá', 'nón', 'l/n', 'lón'),
    mk(2, 'lua', 'Bông lúa vàng', 'lúa', 'l/n', 'núa'),
    mk(3, 'sao', 'Ngôi sao sáng', 'sao', 's/x', 'xao'),
    mk(4, 'chim', 'Chim chích bông', 'chim', 'tr/ch', 'trim'),
    mk(5, 'rung', 'Rừng cây xanh', 'rừng', 'r/d/gi', 'dừng'),
    mk(6, 'nghe', 'Chú nghé ọ', 'nghé', 'ng/ngh', 'ngé'),
    mk(7, 'kien', 'Đàn kiến nhỏ', 'kiến', 'c/k/q', 'cuốn'),
    mk(8, 'co', 'Chuyện cổ tích', 'cổ', 'hỏi/ngã', 'cỗ'),
    mk(9, 'ban', 'Cái bàn gỗ', 'bàn', 'n/ng', 'bàng'),
    mk(10, 'lang', 'Ngôi làng nhỏ', 'làng', 'n/ng', 'làn'),
    mk(11, 'thoc', 'Hạt thóc vàng', 'thóc', 't/c', 'thót'),
    mk(12, 'mat', 'Đôi mắt sáng', 'mắt', 't/c', 'mắc'),
    mk(13, 'hop', 'Cái hộp nhỏ', 'hộp', 'm/p', 'hộm'),
    mk(14, 'cam', 'Quả cam ngọt', 'cam', 'm/p', 'cap'),
  ];
}

test('V21-B1: buildReportDailyStreakSummary populates ascending recentDays (max 31), resolveDisplayedStreakState tracks 2 -> 1 freeze consumption, and buildPhonemeGroupMastery merges ReviewItem turns with Math.max deduplication', () => {
  // 1. Freeze 2 -> 1 transition across a 1-day gap must set freezeUsedRecently = true
  const afterDay1 = { streakDays: 1, streakFreezes: 2, lastStreakDate: '2026-12-10' };
  const afterGapDay = evaluateHumaneStreakOnGoalMet({
    currentStreakDays: afterDay1.streakDays,
    currentStreakFreezes: afterDay1.streakFreezes,
    lastStreakDate: afterDay1.lastStreakDate,
    todayDayStr: '2026-12-12',
  });
  assert.equal(afterGapDay.streakDays, 2);
  assert.equal(afterGapDay.streakFreezes, 1);
  assert.equal(afterGapDay.freezeConsumed, true);

  const displayed2to1 = resolveDisplayedStreakState({
    streakDays: afterGapDay.streakDays,
    streakFreezes: afterGapDay.streakFreezes,
    lastStreakDate: afterGapDay.lastStreakDate,
    todayDayStr: '2026-12-12',
    recentGoalDays: ['2026-12-10', '2026-12-12'],
  });
  assert.equal(displayed2to1.streakDays, 2);
  assert.equal(displayed2to1.streakFreezes, 1);
  assert.equal(
    displayed2to1.freezeUsedRecently,
    true,
    'Profiles consuming 1 freeze from 2 -> 1 must report freezeUsedRecently = true',
  );

  // 2. buildReportDailyStreakSummary sorts descending rows into ascending recentDays & caps at 31
  const thirtyFiveRows = Array.from({ length: 35 }, (_, idx) => {
    const dayOffset = 34 - idx; // intentionally descending
    const d = new Date(Date.UTC(2026, 10, 10 + dayOffset)); // 2026-11-10 .. 2026-12-14
    return {
      day: d,
      minutes: (dayOffset % 6) + 2,
      xp: ((dayOffset % 6) + 1) * 15,
      lessonsCompleted: dayOffset % 2,
      goalMet: (dayOffset % 6) + 2 >= 5,
    };
  });

  const summary = buildReportDailyStreakSummary({
    child: {
      learnerProfile: 'NORTH_STANDARD',
      dailyGoalMinutes: 5,
      streakDays: 2,
      streakFreezes: 1,
      lastStreakDate: '2026-12-12',
    },
    reviewItems: [
      { box: 5, dueAt: new Date('2026-12-25T00:00:00.000Z') },
      { box: 2, dueAt: new Date('2026-12-13T00:00:00.000Z') },
    ],
    progressRows: thirtyFiveRows,
    recentGoalDays: ['2026-12-10', '2026-12-12'],
    now: new Date('2026-12-14T08:00:00.000Z'),
  });

  assert.ok(summary.recentDays);
  assert.equal(summary.recentDays.length, 31, 'recentDays must cap at max 31 items');
  for (let i = 1; i < summary.recentDays.length; i += 1) {
    assert.ok(
      summary.recentDays[i - 1]!.date < summary.recentDays[i]!.date,
      'recentDays must be strictly sorted ascending by YYYY-MM-DD',
    );
  }
  assert.equal(summary.recentDays.at(-1)?.date, '2026-12-14');
  assert.equal(summary.freezeUsedRecently, true);
  assert.equal(summary.masteredBox5Count, 1);
  assert.equal(summary.dueReviewCount, 1);

  // 2b. R5 P2-5: buildReportDailyStreakSummary ALWAYS uses Asia/Ho_Chi_Minh day boundaries
  // regardless of query.timeZone (2026-12-14T20:30:00Z is 2026-12-15 03:30 in VN, still 2026-12-14 in New York/UTC)
  const vnEarlyMorningSummary = buildReportDailyStreakSummary({
    child: {
      learnerProfile: 'NORTH_STANDARD',
      dailyGoalMinutes: 5,
      streakDays: 3,
      streakFreezes: 1,
      lastStreakDate: '2026-12-15',
    },
    progressRows: [
      {
        day: new Date('2026-12-14T00:00:00.000Z'),
        minutes: 2,
        xp: 15,
        lessonsCompleted: 0,
        goalMet: false,
      },
      {
        day: new Date('2026-12-15T00:00:00.000Z'),
        minutes: 6,
        xp: 50,
        lessonsCompleted: 1,
        goalMet: true,
      },
    ],
    timeZone: 'America/New_York',
    now: new Date('2026-12-14T20:30:00.000Z'),
  });
  assert.equal(vnEarlyMorningSummary.todayMinutes, 6);
  assert.equal(vnEarlyMorningSummary.todayXp, 50);
  assert.equal(vnEarlyMorningSummary.goalMetToday, true);
  assert.equal(vnEarlyMorningSummary.streakDays, 3);

  // 3. R5 P1-5 Mastery Honesty: NEVER synthesize matchedTurns from Leitner box (box - 1);
  // report.phonemeGroupMastery reflects real window PracticeSession observations only.
  const sharedExId = '21000000-0000-4000-8000-000000000001';
  const codaNngExId = '21000000-0000-4000-8000-000000000009';

  const rawPrismaLikeReview = toReportReviewRowInput({
    exerciseId: codaNngExId,
    box: 5,
    reviewCount: 9,
    lastVerdict: 'CORRECT',
    exercise: {
      id: codaNngExId,
      phonologicalPair: 'n/ng',
      targetText: 'bàn',
    },
  });
  assert.ok(rawPrismaLikeReview);
  assert.equal(
    rawPrismaLikeReview.correctReps,
    null,
    'toReportReviewRowInput must NOT synthesize correctReps = box - 1 from Leitner box',
  );
  assert.equal(rawPrismaLikeReview.totalReps, 0);

  const makeAttempt = (id: string, matched: boolean) => ({
    id,
    status: 'COMPLETED',
    createdAt: new Date('2026-12-13T09:00:00.000Z'),
    dataEpoch: 1,
    reviews: [],
    evaluation: {
      ruleVersion: 'transcript-exact-v1',
      calibrated: false,
      transcript: matched ? 'nón' : 'lón',
      normalizedTranscript: matched ? 'nón' : 'lón',
      recognitionConfidence: 0.9,
      feedbackCode: matched ? 'TARGET_MATCHED' : 'NEEDS_REVIEW',
      eligible: matched,
    },
    speech: {
      schemaVersion: 1,
      transcript: matched ? 'nón' : 'lón',
      recognitionConfidence: 0.9,
      confidenceKind: 'RECOGNITION_ONLY_NOT_PRONUNCIATION',
      quality: {
        durationSeconds: 0.9,
        rms: 0.08,
        clippingRatio: 0,
        speechDetected: true,
        code: 'OK',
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
      latencyMs: 60,
      rawSignals: {},
    },
  });

  const sessions: ReportSession[] = [
    {
      id: randomUUID(),
      state: 'COMPLETED',
      createdAt: new Date('2026-12-13T09:00:00.000Z'),
      snapshot: {
        id: sharedExId,
        title: 'Chiếc nón lá',
        targetText: 'nón',
        acceptedAnswers: ['nón'],
        contentUnit: 'WORD',
        interactionMode: 'LISTEN_REPEAT',
        version: 1,
        maxAttempts: 3,
        modelAudio: '/audio/curated-vi/non.wav',
        promptImage: null,
        phonologicalPair: 'l/n',
      },
      // 2 real practice attempts on sharedExId (1 matched, 1 retry)
      attempts: [makeAttempt(randomUUID(), true), makeAttempt(randomUUID(), false)],
    },
  ];

  const unbackedReviewRows: ReportReviewRowInput[] = [
    {
      // Raw Leitner Box 5 row without explicit correctReps MUST NOT inflate matchedTurns
      box: 5,
      reviewCount: 12,
      lastVerdict: 'CORRECT',
      exercise: {
        id: codaNngExId,
        phonologicalPair: 'n/ng',
        targetText: 'bàn',
      },
    },
  ];

  const report = buildProgressReport(
    sessions,
    {
      from: '2026-12-01',
      to: '2026-12-15',
      startUtc: '2026-12-01T00:00:00.000Z',
      endUtc: '2026-12-15T00:00:00.000Z',
      timeZone: 'Asia/Ho_Chi_Minh',
      days: 14,
      cohort: 'sessions-started-in-window',
      dataEpoch: 1,
    },
    new Date('2026-12-14T10:00:00.000Z'),
    null,
    {
      dailyStreakSummary: summary,
      reviewRows: unbackedReviewRows,
    },
  );

  const byGroup = new Map((report.phonemeGroupMastery ?? []).map(g => [g.group, g]));
  assert.equal(
    byGroup.get('l/n')?.evaluatedTurns,
    2,
    'Report phonemeGroupMastery must reflect the 2 real window observations honestly',
  );
  assert.equal(byGroup.get('l/n')?.matchedTurns, 1);
  assert.equal(byGroup.get('l/n')?.gentleRetryTurns, 1);
  assert.equal(
    byGroup.get('m/p')?.evaluatedTurns,
    0,
    'Groups with zero window observations stay UNEXPLORED (0 evaluatedTurns)',
  );

  // Even direct buildPhonemeGroupMastery(observations, unbackedReviewRows) ignores box-only rows
  const directMastery = buildPhonemeGroupMastery(
    [{ snapshot: { id: sharedExId, targetText: 'nón', phonologicalPair: 'l/n' }, decision: 'TARGET_MATCHED' }],
    unbackedReviewRows,
  );
  assert.equal(directMastery.find(g => g.group === 'l/n')?.evaluatedTurns, 1);
  assert.equal(directMastery.find(g => g.group === 'l/n')?.matchedTurns, 1);
});

test('V21-B2: subMinuteRemainderCache does not mutate on failed DB validation/writes and evicts stale non-today keys when size > 2048', async () => {
  const childId = randomUUID();
  const now = new Date('2026-12-14T08:00:00.000Z');
  const todayStr = formatVnDay(now);
  const remKey = `${childId}:${todayStr}`;
  clearChildDailyPathCaches(childId);

  assert.equal(getSubMinuteRemainderForKey(remKey), 0);

  // 1. Failing DB write in dailyProgress.upsert MUST NOT mutate subMinuteRemainderCache!
  await assert.rejects(
    () =>
      recordChildDailyTurn({
        tx: {
          dailyProgress: {
            findUnique: async () => null,
            upsert: async () => {
              throw new Error('SIMULATED_DAILY_PROGRESS_WRITE_FAILURE');
            },
          },
        },
        child: { id: childId, dailyGoalMinutes: 5, streakDays: 0, streakFreezes: 1 },
        rawInput: {
          word: 'nón',
          verdict: 'CORRECT',
          durationSeconds: 35,
          source: 'SPEECH_GAME',
        },
        skipReviewItem: true,
        now,
      }),
    /SIMULATED_DAILY_PROGRESS_WRITE_FAILURE/,
  );
  assert.equal(
    getSubMinuteRemainderForKey(remKey),
    0,
    'subMinuteRemainderCache must stay 0 when DB upsert fails',
  );

  // 2. Failing DB write in reviewItem.upsert MUST NOT mutate subMinuteRemainderCache!
  await assert.rejects(
    () =>
      recordChildDailyTurn({
        tx: {
          dailyProgress: {
            findUnique: async () => null,
            upsert: async ({ create }) => ({ ...create, id: randomUUID() }),
          },
          reviewItem: {
            findUnique: async () => null,
            upsert: async () => {
              throw new Error('SIMULATED_REVIEW_ITEM_WRITE_FAILURE');
            },
          },
        },
        child: { id: childId, dailyGoalMinutes: 5, streakDays: 0, streakFreezes: 1 },
        rawInput: {
          exerciseId: '21000000-0000-4000-8000-000000000001',
          verdict: 'CORRECT',
          durationSeconds: 40,
          source: 'SPEECH_GAME',
        },
        now,
      }),
    /SIMULATED_REVIEW_ITEM_WRITE_FAILURE/,
  );
  assert.equal(
    getSubMinuteRemainderForKey(remKey),
    0,
    'subMinuteRemainderCache must stay 0 when reviewItem DB write fails',
  );

  // 3. Succeeding DAILY_LESSON 35s + 30s turns commit remainder (35s -> 0m rem 35s; +30s = 65s -> +1m rem 5s)
  let savedMinutes = 0;
  let savedXp = 0;
  let savedLessons = 0;
  let savedGoalMet = false;
  const okTx: { dailyProgress: DailyProgressDbDelegate } = {
    dailyProgress: {
      findUnique: async () =>
        savedMinutes > 0 || savedXp > 0
          ? {
              id: 'dp-1',
              childId,
              day: new Date(`${todayStr}T00:00:00.000Z`),
              xp: savedXp,
              minutes: savedMinutes,
              lessonsCompleted: savedLessons,
              goalMet: savedGoalMet,
              updatedAt: now,
            }
          : null,
      upsert: async ({ create, update }) => {
        savedMinutes = update.minutes ?? create.minutes;
        savedXp = update.xp ?? create.xp;
        savedLessons = update.lessonsCompleted ?? create.lessonsCompleted;
        savedGoalMet = update.goalMet ?? create.goalMet;
        return { ...create, ...update, id: 'dp-1' };
      },
    },
  };

  const turnA = await recordChildDailyTurn({
    tx: okTx,
    child: { id: childId, dailyGoalMinutes: 5 },
    rawInput: {
      exerciseId: '21000000-0000-4000-8000-000000000001',
      verdict: 'CORRECT',
      durationSeconds: 35,
      source: 'DAILY_LESSON',
    },
    skipReviewItem: true,
    now,
  });
  assert.equal(turnA.todayMinutes, 0);
  assert.equal(getSubMinuteRemainderForKey(remKey), 35);

  const turnB = await recordChildDailyTurn({
    tx: okTx,
    child: { id: childId, dailyGoalMinutes: 5 },
    rawInput: { word: 'lúa', verdict: 'CORRECT', durationSeconds: 30, source: 'SPEECH_GAME' },
    skipReviewItem: true,
    now,
  });
  assert.equal(turnB.todayMinutes, 1);
  assert.equal(getSubMinuteRemainderForKey(remKey), 5);

  // 3b. R5 P1-2: Game sources force lessonCompleted = false, clamp xpEarned <= 15 & durationSeconds <= 30,
  // and enforce <= 150 XP and <= 20 minutes per source/day while still recording ReviewItem turns!
  const farmChildId = randomUUID();
  clearChildDailyPathCaches(farmChildId);
  let farmXp = 0;
  let farmMinutes = 0;
  let farmLessons = 0;
  let farmGoalMet = false;
  let farmBox = 1;
  let farmReviews = 0;
  const farmTx: Parameters<typeof recordChildDailyTurn>[0]['tx'] = {
    dailyProgress: {
      findUnique: async () =>
        farmXp > 0 || farmMinutes > 0
          ? {
              id: 'dp-farm',
              childId: farmChildId,
              day: new Date(`${todayStr}T00:00:00.000Z`),
              xp: farmXp,
              minutes: farmMinutes,
              lessonsCompleted: farmLessons,
              goalMet: farmGoalMet,
              updatedAt: now,
            }
          : null,
      upsert: async ({ create, update }) => {
        farmXp = update.xp ?? create.xp;
        farmMinutes = update.minutes ?? create.minutes;
        farmLessons = update.lessonsCompleted ?? create.lessonsCompleted;
        farmGoalMet = update.goalMet ?? create.goalMet;
        return { ...create, ...update, id: 'dp-farm' };
      },
    },
    reviewItem: {
      findUnique: async () =>
        farmReviews > 0
          ? {
              id: 'rev-farm',
              childId: farmChildId,
              exerciseId: '21000000-0000-4000-8000-000000000001',
              box: farmBox,
              dueAt: now,
              lastVerdict: 'CORRECT',
              reviewCount: farmReviews,
              updatedAt: now,
            }
          : null,
      upsert: async ({ create, update }) => {
        farmBox = update.box ?? create.box;
        farmReviews = update.reviewCount ?? create.reviewCount;
        return { ...create, ...update, id: 'rev-farm' };
      },
    },
  };

  for (let i = 0; i < 42; i += 1) {
    const farmRes = await recordChildDailyTurn({
      tx: farmTx,
      child: { id: farmChildId, dailyGoalMinutes: 25 },
      rawInput: {
        exerciseId: '21000000-0000-4000-8000-000000000001',
        verdict: 'CORRECT',
        xpEarned: 100, // must clamp to <= 15 per turn and <= 150 total for WORD_RAIN
        durationSeconds: 180, // must clamp to <= 30s per turn and <= 1200s (20 min) total for WORD_RAIN
        lessonCompleted: true, // must force false for WORD_RAIN!
        source: 'WORD_RAIN',
      },
      now,
    });
    if (i === 0) {
      assert.equal(farmRes.todayXp, 15, 'Single game turn XP must clamp to <= 15');
      assert.equal(farmRes.todayMinutes, 0, 'Single game turn duration must clamp to <= 30s');
      assert.equal(
        farmRes.goalMet,
        false,
        'lessonCompleted=true on game source must be ignored (forced false)',
      );
    }
  }
  assert.equal(farmLessons, 0, 'Game turns must never increment lessonsCompleted');
  assert.equal(farmXp, 150, 'Per-source daily XP ceiling must cap WORD_RAIN at 150 XP');
  assert.equal(farmMinutes, 20, 'Per-source daily duration ceiling must cap WORD_RAIN at 20 min');
  assert.equal(farmGoalMet, false, '20 capped minutes < 25 dailyGoalMinutes must keep goalMet=false');
  assert.equal(
    farmReviews,
    42,
    'Turns beyond XP/minute ceiling must still record and update ReviewItem',
  );
  assert.equal(farmBox, 5);
  clearChildDailyPathCaches(farmChildId);

  // 4. Stale date eviction when subMinuteRemainderCache.size > 2048
  for (let i = 0; i < 2060; i += 1) {
    commitSubMinuteRemainder(`stale-child-${i}:2026-12-01`, 15, '2026-12-01');
  }
  assert.ok(getSubMinuteRemainderCacheSize() > 2048);

  commitSubMinuteRemainder(`${childId}:${todayStr}`, 12, todayStr);
  assert.equal(getSubMinuteRemainderForKey('stale-child-0:2026-12-01'), 0);
  assert.equal(getSubMinuteRemainderForKey(`${childId}:${todayStr}`), 12);
  assert.ok(
    getSubMinuteRemainderCacheSize() <= 10,
    `Expected stale keys (!== ${todayStr}) evicted once size > 2048, got ${getSubMinuteRemainderCacheSize()}`,
  );
  clearChildDailyPathCaches(childId);
});

test('V21-B3: Live HTTP surface for SPEECH_GAME/NON_LA_JUMP daily-turn, extended GamePairFocus (n/ng, t/c, m/p, final_coda, tone), SHA-256 hashed DAILY_TURN_IDEMPOTENT targetId, report recentDays + mastery, and gameSummary VN UTC+7 boundary', async () => {
  const tempPublicDir = resolve('.local', `tmp-v21-http-${randomUUID()}`);
  mkdirSync(resolve(tempPublicDir, 'audio', 'curated-vi'), { recursive: true });
  mkdirSync(resolve(tempPublicDir, 'illustrations', 'items'), { recursive: true });

  const wavBytes = buildDeterministicWav16kMono(600, 320);
  const svgMarkup =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>';
  const catalog = buildV21Catalog();
  for (const ex of catalog) {
    writeFileSync(resolve(tempPublicDir, 'audio', 'curated-vi', `${ex.slug}.wav`), wavBytes);
    writeFileSync(resolve(tempPublicDir, 'illustrations', 'items', `${ex.slug}.svg`), svgMarkup, 'utf8');
  }

  const parentId = randomUUID();
  const users = new Map<string, Record<string, unknown>>([
    [
      parentId,
      {
        id: parentId,
        email: 'parent.v21@university.edu.vn',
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
        contentUnit: 'WORD',
        interactionMode: 'LISTEN_REPEAT',
        version: 1,
        maxAttempts: 3,
        approved: true,
        enabled: true,
        status: 'APPROVED',
        approvalTier: 'REVIEWED',
        ageBands: ['4-6', '7-8'],
        topic: 'làng quê',
        difficulty: 1,
      },
    ]),
  );
  const dailyProgresses = new Map<string, DailyProgressRowLike>();
  const reviewItems = new Map<string, ReviewItemRowLike>();
  const systemAudits: Array<Record<string, unknown>> = [];
  const gameSessions: Array<Record<string, unknown>> = [];
  let failNextAuditCreate = false;

  const tx = {
    $queryRaw: async (strings: TemplateStringsArray) => {
      const sql = strings.join(' ');
      if (sql.includes('local_window')) {
        return [
          {
            startUtc: new Date('2026-12-01T17:00:00.000Z'),
            endUtc: new Date('2026-12-15T17:00:00.000Z'),
            from: '2026-12-02',
            to: '2026-12-16',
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
    exercise: {
      findFirst: async ({
        where,
      }: {
        where: { OR?: Array<{ targetText?: { equals?: string }; title?: { equals?: string } }> };
      }) => {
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
    systemAuditEvent: {
      findFirst: async ({ where }: { where: { action?: string; targetId?: string } }) =>
        [...systemAudits]
          .reverse()
          .find(a => a.action === where.action && a.targetId === where.targetId) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        if (failNextAuditCreate) {
          failNextAuditCreate = false;
          throw new Error('SIMULATED_AUDIT_TX_FAILURE');
        }
        const row = { id: randomUUID(), createdAt: new Date(), ...data };
        systemAudits.push(row);
        return row;
      },
    },
    gameSession: {
      findMany: async ({
        where,
      }: {
        where: { childId: string; dataEpoch: number; startedAt?: { gte: Date } };
      }) =>
        gameSessions.filter(
          s =>
            s.childId === where.childId &&
            s.dataEpoch === where.dataEpoch &&
            (!where.startedAt?.gte || (s.startedAt as Date) >= where.startedAt.gte),
        ),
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
  class V21HttpTestModule {}

  const app = await NestFactory.create(V21HttpTestModule, { logger: false });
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

    const createRes = await fetch(`${base}/children`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        nickname: 'Bé Chích Bông',
        ageBand: '4-6',
        learnerProfile: 'NORTH_STANDARD',
        dailyGoalMinutes: 3,
      }),
    });
    assert.equal(createRes.status, 201);
    const child = ChildResponse.parse(await createRes.json());

    // 1. Extended GamePairFocus in GET /children/:id/game-content: n/ng, t/c, m/p, final_coda, tone
    for (const focusPair of ['n/ng', 't/c', 'm/p', 'final_coda', 'tone'] as const) {
      const gcRes = await fetch(
        `${base}/children/${child.id}/game-content?game=G1&pair=${encodeURIComponent(focusPair)}`,
        { headers: authHeaders },
      );
      assert.equal(gcRes.status, 200, `game-content must return 200 for pair=${focusPair}`);
      const gc = GameContentResponse.parse(await gcRes.json());
      assert.equal(gc.available, true);
      assert.ok(gc.items.length >= 5, `Expected >= 5 items with curated fallback for pair=${focusPair}`);
    }

    // Verify sparse coda focus ('m/p' has 2 explicit items in fixture: 'hộp', 'cam') ranks explicit m/p items ahead of incidental 'chim'!
    const mpRes = await fetch(
      `${base}/children/${child.id}/game-content?game=G1&pair=${encodeURIComponent('m/p')}`,
      { headers: authHeaders },
    );
    const mpContent = GameContentResponse.parse(await mpRes.json());
    const top2Targets = mpContent.items.slice(0, 2).map(it => it.targetText);
    assert.equal(top2Targets.includes('hộp'), true);
    assert.equal(top2Targets.includes('cam'), true);

    // R5 P2-6: pair=tone matches ONLY explicit tone-focused exercises ('cổ' / 'cỗ', hỏi/ngã),
    // placing 'cổ' first ahead of arbitrary marked-tone non-tone-pair words ('nón', 'lúa', 'nghé')!
    const toneRes = await fetch(
      `${base}/children/${child.id}/game-content?game=G1&pair=tone`,
      { headers: authHeaders },
    );
    const toneContent = GameContentResponse.parse(await toneRes.json());
    assert.equal(
      toneContent.items[0]?.targetText,
      'cổ',
      'pair=tone must rank explicit tone-focused exercise first and not treat all marked-tone words as tone pairs',
    );

    // 2. Transaction failure after recordChildDailyTurn (e.g. systemAuditEvent.create throws) does NOT mutate subMinuteRemainderCache
    const todayStr = formatVnDay(new Date(), 'Asia/Ho_Chi_Minh');
    failNextAuditCreate = true;
    await assert.rejects(() =>
      platform.completeDailyTurn(child.id, parentId, {
        word: 'thóc',
        verdict: 'CORRECT',
        durationSeconds: 25,
        source: 'SPEECH_GAME',
        idempotencyKey: 'tx-rollback-probe',
      }),
    );
    assert.equal(
      getSubMinuteRemainderForKey(`${child.id}:${todayStr}`),
      0,
      'Transaction rollback in completeDailyTurn must leave subMinuteRemainderCache untouched',
    );
    // Clean up fake in-memory map rows written before the simulated throw
    dailyProgresses.clear();
    reviewItems.clear();

    // 3. SPEECH_GAME & NON_LA_JUMP daily-turn (clamped <= 15 XP, <= 30s) + SHA-256 opaque SystemAuditEvent.targetId (VNL-CYB-03) + R5 P0-1 24h window & legacy raw-key fallback
    const piiLikeClientIdemKey = 'turn-be-chich-parent.probe@gmail.com-0912345678';
    const expectedHashPrefix = createHash('sha256')
      .update(piiLikeClientIdemKey)
      .digest('hex')
      .slice(0, 32);

    const sgTurn1 = await fetch(`${base}/children/${child.id}/daily-turn`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        exerciseId: catalog[10]!.id, // 'thóc' (t/c)
        verdict: 'CORRECT',
        durationSeconds: 90, // clamps to 30s (0 min, 30s remainder)
        xpEarned: 20, // clamps to 15 XP
        lessonCompleted: true, // forced false for SPEECH_GAME
        source: 'SPEECH_GAME',
        idempotencyKey: piiLikeClientIdemKey,
      }),
    });
    assert.equal(sgTurn1.status, 201);
    const sgParsed1 = CompleteDailyTurnResponse.parse(await sgTurn1.json());
    assert.equal(sgParsed1.todayXp, 15, 'SPEECH_GAME xpEarned=20 must clamp to 15');
    assert.equal(sgParsed1.todayMinutes, 0, 'SPEECH_GAME durationSeconds=90 must clamp to 30s');
    assert.equal(sgParsed1.goalMet, false, 'SPEECH_GAME lessonCompleted=true must be forced false');
    assert.equal(sgParsed1.leitnerBox, 2);

    assert.equal(systemAudits.length, 1);
    const auditTargetId = String(systemAudits[0]?.targetId ?? '');
    assert.equal(auditTargetId, `${child.id}:1:${expectedHashPrefix}`);
    assert.equal(auditTargetId.includes('gmail.com'), false);
    assert.equal(auditTargetId.includes('0912345678'), false);
    assert.deepEqual(
      scanLogTextForSensitiveData(JSON.stringify(systemAudits)),
      [],
      'Hashed DAILY_TURN_IDEMPOTENT targetId must never leak PII into SystemAuditEvent',
    );

    // Clear in-memory idempotency cache to verify DB audit fallback lookup ALSO uses SHA-256 hashed targetId within 24h!
    clearChildDailyPathCaches(child.id);
    const sgTurnReplay = await fetch(`${base}/children/${child.id}/daily-turn`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        exerciseId: catalog[10]!.id,
        verdict: 'CORRECT',
        durationSeconds: 90,
        xpEarned: 20,
        source: 'SPEECH_GAME',
        idempotencyKey: piiLikeClientIdemKey,
      }),
    });
    assert.equal(sgTurnReplay.status, 201);
    const sgParsedReplay = CompleteDailyTurnResponse.parse(await sgTurnReplay.json());
    assert.deepEqual(sgParsedReplay, sgParsed1);
    assert.equal(reviewItems.get(`${child.id}:${catalog[10]!.id}`)?.box, 2);

    // R5 P0-1a: Legacy raw-key targetId within 24h replays safely during rolling deploy
    const legacyRawKey = 'legacy-deploy-retry-key-1';
    const legacyCachedPayload: CompleteDailyTurnResponseType = {
      todayXp: 15,
      todayMinutes: 0,
      goalMet: false,
      streakDays: 0,
      streakFreezes: 1,
      leitnerBox: 2,
      nextDueAt: sgParsed1.nextDueAt,
    };
    systemAudits.push({
      id: randomUUID(),
      createdAt: new Date(Date.now() - 2 * 3_600_000), // 2h ago (within 24h)
      actorId: parentId,
      action: 'DAILY_TURN_IDEMPOTENT',
      targetType: 'ChildProfile',
      targetId: `${child.id}:1:${legacyRawKey}`,
      reason: JSON.stringify(legacyCachedPayload),
    });
    const legacyReplayRes = await fetch(`${base}/children/${child.id}/daily-turn`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        exerciseId: catalog[10]!.id,
        verdict: 'CORRECT',
        xpEarned: 15,
        durationSeconds: 15,
        source: 'SPEECH_GAME',
        idempotencyKey: legacyRawKey,
      }),
    });
    assert.equal(legacyReplayRes.status, 201);
    assert.deepEqual(await legacyReplayRes.json(), legacyCachedPayload);
    assert.equal(
      reviewItems.get(`${child.id}:${catalog[10]!.id}`)?.box,
      2,
      'Legacy raw-key within 24h must replay without re-executing the turn',
    );

    // R5 P0-1b: Audit entry older than 24h MUST NOT replay stale response forever!
    const expiredKey = 'expired-25h-idem-key';
    const expiredHash = createHash('sha256').update(expiredKey).digest('hex').slice(0, 32);
    systemAudits.push({
      id: randomUUID(),
      createdAt: new Date(Date.now() - 25 * 3_600_000), // 25h ago (> 24h!)
      actorId: parentId,
      action: 'DAILY_TURN_IDEMPOTENT',
      targetType: 'ChildProfile',
      targetId: `${child.id}:1:${expiredHash}`,
      reason: JSON.stringify({
        todayXp: 999,
        todayMinutes: 99,
        goalMet: true,
        streakDays: 99,
        streakFreezes: 1,
        leitnerBox: 5,
        nextDueAt: sgParsed1.nextDueAt,
      }),
    });
    const expiredFreshRes = await fetch(`${base}/children/${child.id}/daily-turn`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        exerciseId: catalog[10]!.id,
        verdict: 'CORRECT',
        xpEarned: 10,
        durationSeconds: 15,
        source: 'SPEECH_GAME',
        idempotencyKey: expiredKey,
      }),
    });
    assert.equal(expiredFreshRes.status, 201);
    const expiredFreshParsed = CompleteDailyTurnResponse.parse(await expiredFreshRes.json());
    assert.equal(
      expiredFreshParsed.todayXp,
      25,
      'Stale >24h idempotency audit row must not replay; fresh turn must add +10 XP (15 -> 25)',
    );
    assert.equal(reviewItems.get(`${child.id}:${catalog[10]!.id}`)?.box, 3);

    // NON_LA_JUMP turn matched by targetText/word ('bàn' -> catalog[8], n/ng) advances ReviewItem to Box 2 -> 3 -> 4
    for (let rep = 0; rep < 3; rep += 1) {
      const nljRes = await fetch(`${base}/children/${child.id}/daily-turn`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          targetText: 'bàn',
          verdict: 'CORRECT',
          durationSeconds: 20,
          xpEarned: 15,
          source: 'NON_LA_JUMP',
        }),
      });
      assert.equal(nljRes.status, 201);
    }
    assert.equal(reviewItems.get(`${child.id}:${catalog[8]!.id}`)?.box, 4);
    assert.equal(reviewItems.get(`${child.id}:${catalog[8]!.id}`)?.reviewCount, 3);

    // Seed an earlier DailyProgress day so report.dailyStreakSummary.recentDays has multiple ascending days
    dailyProgresses.set(`${child.id}:2026-12-10`, {
      id: randomUUID(),
      childId: child.id,
      day: new Date('2026-12-10T00:00:00.000Z'),
      xp: 30,
      minutes: 4,
      lessonsCompleted: 1,
      goalMet: true,
      updatedAt: new Date('2026-12-10T10:00:00.000Z'),
    });

    // 4. GET /children/:id/report?timeZone=UTC reflects recentDays (locked to Asia/Ho_Chi_Minh, R5 P2-5)
    // and honest window-observation-only phonemeGroupMastery (zero synthetic box - 1 matchedTurns, R5 P1-5)!
    const repRes = await fetch(`${base}/children/${child.id}/report?timeZone=UTC`, {
      headers: authHeaders,
    });
    assert.equal(repRes.status, 200);
    const report = ProgressReportResponse.parse(await repRes.json());
    assert.ok(report.dailyStreakSummary?.recentDays);
    assert.equal(report.dailyStreakSummary.recentDays.length, 2);
    assert.equal(report.dailyStreakSummary.recentDays[0]?.date, '2026-12-10');
    assert.equal(report.dailyStreakSummary.recentDays[1]?.date, todayStr);
    assert.equal(report.dailyStreakSummary.recentDays[1]?.xp, 70);
    assert.equal(report.dailyStreakSummary.todayXp, 70);

    const masteryMap = new Map((report.phonemeGroupMastery ?? []).map(m => [m.group, m]));
    assert.equal(
      masteryMap.get('t/c')?.matchedTurns,
      0,
      'R5 P1-5: Leitner ReviewItem box without PracticeSession observations must NOT synthesize matchedTurns',
    );
    assert.equal(masteryMap.get('n/ng')?.matchedTurns, 0);

    // 5. gameSummary aligns sinceUtc to Asia/Ho_Chi_Minh (UTC+7) start-of-day boundary!
    // Suppose now is 2026-12-14 22:30:00 +07:00 (2026-12-14T15:30:00.000Z).
    // Today VN start-of-day (2026-12-14 00:00:00 +07:00) = 2026-12-13T17:00:00.000Z.
    // A session at 2026-12-13 23:40:00 +07:00 (2026-12-13T16:40:00.000Z, only 22h50m ago!) is YESTERDAY in VN,
    // so days=1 MUST place it in prevSessions, while a session at 2026-12-14 00:10:00 +07:00 (2026-12-13T17:10:00.000Z) is TODAY in VN!
    gameSessions.push(
      {
        id: randomUUID(),
        childId: child.id,
        dataEpoch: 1,
        clientSessionKey: randomUUID(),
        gameType: 'G1',
        mode: 'VOICE_AI_LIVE',
        targetsSeen: 5,
        targetsCompleted: 5,
        starsEarned: 10,
        soloVoiceTriggers: 0,
        aiExactCount: 5,
        aiCloseCount: 0,
        aiRetryCount: 0,
        adultExactCount: 0,
        adultCloseCount: 0,
        adultRetryCount: 0,
        techIssueCount: 0,
        lnTargetHeardCount: 4,
        durationSec: 120,
        completed: true,
        startedAt: new Date('2026-12-13T16:40:00.000Z'), // 2026-12-13 23:40 +07:00 (yesterday VN!)
        completedAt: new Date('2026-12-13T16:42:00.000Z'),
      },
      {
        id: randomUUID(),
        childId: child.id,
        dataEpoch: 1,
        clientSessionKey: randomUUID(),
        gameType: 'G2',
        mode: 'VOICE_AI_LIVE',
        targetsSeen: 6,
        targetsCompleted: 6,
        starsEarned: 15,
        soloVoiceTriggers: 0,
        aiExactCount: 6,
        aiCloseCount: 0,
        aiRetryCount: 0,
        adultExactCount: 0,
        adultCloseCount: 0,
        adultRetryCount: 0,
        techIssueCount: 0,
        lnTargetHeardCount: 2,
        durationSec: 150,
        completed: true,
        startedAt: new Date('2026-12-13T17:10:00.000Z'), // 2026-12-14 00:10 +07:00 (today VN!)
        completedAt: new Date('2026-12-13T17:13:00.000Z'),
      },
    );

    const summary1d = GameSummaryResponse.parse(
      await platform.gameSummary(
        child.id,
        parentId,
        { days: 1 },
        new Date('2026-12-14T15:30:00.000Z'),
      ),
    );
    assert.equal(summary1d.totalSessions, 1, 'days=1 must only include sessions from today in Asia/Ho_Chi_Minh');
    assert.equal(summary1d.byGame.G2.sessions, 1);
    assert.equal(summary1d.byGame.G1.sessions, 0);
    assert.equal(summary1d.lnSummary?.targetHeardCount, 2);
    assert.equal(
      summary1d.lnSummary?.prevWindowTargetHeardCount,
      4,
      'Yesterday VN session must fall cleanly into prevWindow',
    );

    // 6. R5 P1-2: Per-user 60/min rate limit on POST /v1/children/:id/daily-turn returns 429 RATE_LIMITED on request #61
    const rlParentId = randomUUID();
    users.set(rlParentId, {
      id: rlParentId,
      email: 'parent.ratelimit.v21@university.edu.vn',
      role: 'PARENT',
      status: 'ACTIVE',
      tokenVersion: 0,
    });
    const rlToken = issueAccessToken(rlParentId, TEST_JWT_SECRET, {
      role: 'PARENT',
      tokenVersion: 0,
    });
    const rlHeaders = {
      Authorization: `Bearer ${rlToken}`,
      'Content-Type': 'application/json',
    };
    const rlChildRes = await fetch(`${base}/children`, {
      method: 'POST',
      headers: rlHeaders,
      body: JSON.stringify({
        nickname: 'Bé Kiểm Nhịp',
        ageBand: '4-6',
        learnerProfile: 'NORTH_STANDARD',
        dailyGoalMinutes: 5,
      }),
    });
    assert.equal(rlChildRes.status, 201);
    const rlChild = ChildResponse.parse(await rlChildRes.json());

    for (let reqIdx = 0; reqIdx < 60; reqIdx += 1) {
      const okRes = await fetch(`${base}/children/${rlChild.id}/daily-turn`, {
        method: 'POST',
        headers: rlHeaders,
        body: JSON.stringify({
          word: 'nón',
          verdict: 'CORRECT',
          xpEarned: 5,
          durationSeconds: 5,
          source: 'WORD_RAIN',
        }),
      });
      assert.equal(okRes.status, 201, `Expected 201 on daily-turn #${reqIdx + 1}`);
    }
    const limitedRes = await fetch(`${base}/children/${rlChild.id}/daily-turn`, {
      method: 'POST',
      headers: rlHeaders,
      body: JSON.stringify({
        word: 'nón',
        verdict: 'CORRECT',
        xpEarned: 5,
        durationSeconds: 5,
        source: 'WORD_RAIN',
      }),
    });
    assert.equal(limitedRes.status, 429, '61st POST /daily-turn within 1 minute must return 429');
    const limitedBody = (await limitedRes.json()) as { code?: string };
    assert.equal(limitedBody.code, 'RATE_LIMITED');
  } finally {
    clearChildDailyPathCaches('');
    await app.close();
    rmSync(tempPublicDir, { recursive: true, force: true });
  }
});
