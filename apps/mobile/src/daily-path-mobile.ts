import {
  CANONICAL_PHONEME_GROUPS_10,
  CompleteDailyTurnInput,
  CompleteDailyTurnResponse,
  PronunciationScoreResponse,
  UpdateChildProfileInput,
  analyzeVietnameseText,
  canonicalizeVietnameseTextOrthography,
  deriveCodaMinimalFoil,
  deriveLnMinimalFoil,
  normalizeVietnameseText,
  scanChildSurfaceTextForForbiddenTerms,
  type CompleteDailyTurnInputType,
  type CompleteDailyTurnResponseType,
  type DailyMasteryLevelType,
  type DailyPathResponseType,
  type DailyPathTurnType,
  type DailyTurnKindType,
  type LearnerProfileType,
  type PhonemeContrastGroup10Type,
  type PronunciationVerdictType,
} from '@speakup/contracts';

export const MOBILE_LEARNER_PROFILE_LABELS: Readonly<Record<LearnerProfileType, string>> = {
  NORTH_STANDARD: 'Chuẩn Tiếng Việt miền Bắc',
  ETHNIC_MINORITY: 'Tăng cường Tiếng Việt vùng đa ngữ',
};

export const MOBILE_DAILY_GOAL_MINUTES_OPTIONS: readonly {
  readonly minutes: 3 | 5 | 10 | 15;
  readonly labelVi: string;
}[] = [
  { minutes: 3, labelVi: '3 phút / ngày' },
  { minutes: 5, labelVi: '5 phút / ngày' },
  { minutes: 10, labelVi: '10 phút / ngày' },
  { minutes: 15, labelVi: '15 phút / ngày' },
];

export const MOBILE_DAILY_MASTERY_LABELS: Readonly<Record<DailyMasteryLevelType, string>> = {
  UNEXPLORED: 'Chưa mở bài',
  GROWING: 'Đang vào guồng',
  NEEDS_REVIEW: 'Cần ôn nhẹ nhàng',
  STEADY: 'Vững nhịp',
};

export const MOBILE_DAILY_TURN_KIND_LABELS: Readonly<Record<DailyTurnKindType, string>> = {
  LISTEN_SELECT: 'Nghe mẫu và chọn thẻ từ khớp âm',
  LISTEN_REPEAT: 'Nghe mẫu rồi nói theo cùng Chim Chích',
  PICTURE_NAMING: 'Nhìn tranh và gọi tên bằng giọng của bé',
  READ_WORD: 'Đọc rõ ràng từng tiếng trên thẻ',
};

export interface MobileStreakAndGoalSummaryInput {
  readonly learnerProfile?: LearnerProfileType | string | null;
  readonly dailyGoalMinutes: number;
  readonly todayMinutes: number;
  readonly todayXp: number;
  readonly goalMet?: boolean;
  readonly goalMetToday?: boolean;
  readonly streakDays: number;
  readonly streakFreezes: number;
  readonly freezeUsedRecently?: boolean;
  readonly dueReviewCount?: number;
}

export interface MobileStreakAndGoalSummaryView {
  readonly learnerProfile: LearnerProfileType;
  readonly profileLabelVi: string;
  readonly streakBadgeVi: string;
  readonly freezeBadgeVi: string;
  readonly goalProgressVi: string;
  readonly xpBadgeVi: string;
  readonly reviewBadgeVi: string;
  readonly headlineVi: string;
  readonly goalMet: boolean;
}

export function formatMobileStreakAndGoalSummary(
  input: MobileStreakAndGoalSummaryInput,
): MobileStreakAndGoalSummaryView {
  const learnerProfile: LearnerProfileType =
    input.learnerProfile === 'ETHNIC_MINORITY' ? 'ETHNIC_MINORITY' : 'NORTH_STANDARD';
  const dailyGoal = Math.min(30, Math.max(3, Math.trunc(input.dailyGoalMinutes || 5)));
  const todayMinutes = Math.max(0, Math.trunc(input.todayMinutes || 0));
  const todayXp = Math.max(0, Math.trunc(input.todayXp || 0));
  const streakDays = Math.max(0, Math.trunc(input.streakDays || 0));
  const streakFreezes = Math.max(0, Math.trunc(input.streakFreezes || 0));
  const dueReviewCount = Math.max(0, Math.trunc(input.dueReviewCount ?? 0));
  const goalMet =
    Boolean(input.goalMet) || Boolean(input.goalMetToday) || todayMinutes >= dailyGoal;

  const profileLabelVi = MOBILE_LEARNER_PROFILE_LABELS[learnerProfile];
  const streakBadgeVi =
    streakDays > 0
      ? `Chuỗi ${streakDays} ngày đồng hành`
      : 'Khởi động ngày luyện đầu tiên';
  const freezeBadgeVi = input.freezeUsedRecently
    ? `Đã bảo vệ chuỗi ngày · Còn ${streakFreezes} lá chắn tuần`
    : `Lá chắn nghỉ ngơi tuần: ${streakFreezes}`;
  const goalProgressVi = goalMet
    ? `Đã hoàn thành mục tiêu hôm nay (${todayMinutes}/${dailyGoal} phút)`
    : `Mục tiêu hôm nay: ${todayMinutes}/${dailyGoal} phút`;
  const xpBadgeVi = `Hạt nắng tích lũy hôm nay: ${todayXp}`;
  const reviewBadgeVi =
    dueReviewCount > 0
      ? `Có ${dueReviewCount} thẻ đến lịch ôn nhẹ nhàng`
      : 'Hàng đợi ôn tập đang thông thoáng';

  return {
    learnerProfile,
    profileLabelVi,
    streakBadgeVi,
    freezeBadgeVi,
    goalProgressVi,
    xpBadgeVi,
    reviewBadgeVi,
    headlineVi: `${streakBadgeVi} · ${goalProgressVi}`,
    goalMet,
  };
}

export interface BuildMobileDailyTurnPayloadOptions {
  readonly exerciseId?: string | null;
  readonly entryId?: string | null;
  readonly word?: string | null;
  readonly targetText?: string | null;
  readonly phonemeGroup?: string | null;
  readonly verdict: PronunciationVerdictType;
  readonly durationSeconds?: number;
  readonly xpEarned?: number;
  readonly confusedGroup?: string | null;
  readonly source?: 'DAILY_LESSON' | 'WORD_RAIN' | 'SPEECH_GAME' | 'NON_LA_JUMP';
  readonly lessonCompleted?: boolean;
  readonly idempotencyKey?: string | null;
  readonly unitId?: string | null;
}

export function buildMobileDailyTurnPayload(
  options: BuildMobileDailyTurnPayloadOptions,
): CompleteDailyTurnInputType {
  const source = options.source ?? 'DAILY_LESSON';
  const defaultDuration = source === 'DAILY_LESSON' ? 40 : 15;
  const rawDuration =
    typeof options.durationSeconds === 'number' && Number.isFinite(options.durationSeconds)
      ? options.durationSeconds
      : defaultDuration;
  const durationSeconds = Math.min(600, Math.max(1, Math.round(rawDuration)));

  const defaultXp =
    options.verdict === 'CORRECT' ? 15 : options.verdict === 'CONFUSED' ? 10 : 5;
  const rawXp =
    typeof options.xpEarned === 'number' && Number.isFinite(options.xpEarned)
      ? options.xpEarned
      : defaultXp;
  const xpEarned = Math.min(200, Math.max(0, Math.trunc(rawXp)));

  const cleanExerciseId =
    typeof options.exerciseId === 'string' && options.exerciseId.trim().length > 0
      ? options.exerciseId.trim()
      : undefined;
  const cleanWord =
    typeof options.word === 'string' && options.word.trim().length > 0
      ? normalizeVietnameseText(options.word)
      : undefined;
  const cleanTargetText =
    typeof options.targetText === 'string' && options.targetText.trim().length > 0
      ? normalizeVietnameseText(options.targetText)
      : undefined;
  const cleanEntryId =
    typeof options.entryId === 'string' && options.entryId.trim().length > 0
      ? options.entryId.trim().slice(0, 80)
      : undefined;
  const cleanPhonemeGroup =
    typeof options.phonemeGroup === 'string' && options.phonemeGroup.trim().length > 0
      ? options.phonemeGroup.trim().slice(0, 40)
      : undefined;
  const cleanConfusedGroup =
    typeof options.confusedGroup === 'string' && options.confusedGroup.trim().length > 0
      ? options.confusedGroup.trim().slice(0, 40)
      : undefined;
  const cleanIdempotencyKey =
    typeof options.idempotencyKey === 'string' && options.idempotencyKey.trim().length > 0
      ? options.idempotencyKey.trim().slice(0, 128)
      : undefined;
  const cleanUnitId =
    typeof options.unitId === 'string' && options.unitId.trim().length > 0
      ? options.unitId.trim().slice(0, 80)
      : undefined;

  return CompleteDailyTurnInput.parse({
    ...(cleanExerciseId ? { exerciseId: cleanExerciseId } : {}),
    ...(cleanEntryId ? { entryId: cleanEntryId } : {}),
    ...(cleanWord ? { word: cleanWord } : {}),
    ...(cleanTargetText ? { targetText: cleanTargetText } : {}),
    ...(cleanPhonemeGroup ? { phonemeGroup: cleanPhonemeGroup } : {}),
    verdict: options.verdict,
    durationSeconds,
    xpEarned,
    ...(cleanConfusedGroup ? { confusedGroup: cleanConfusedGroup } : {}),
    source,
    ...(options.lessonCompleted !== undefined ? { lessonCompleted: options.lessonCompleted } : {}),
    ...(cleanIdempotencyKey ? { idempotencyKey: cleanIdempotencyKey } : {}),
    ...(cleanUnitId ? { unitId: cleanUnitId } : {}),
  });
}

export function buildMobileLessonTurnIdempotencyKey(runId: string, turnIndex: number): string {
  const cleanRunId = runId.trim().replace(/[^a-zA-Z0-9_-]/g, '') || 'mob_lesson';
  const cleanIdx = Math.max(0, Math.trunc(turnIndex));
  return `${cleanRunId}_${cleanIdx}`.slice(0, 128);
}

export function formatMobileLessonTurnCountTabLabel(turnCount: number): string {
  const clean = Math.max(0, Math.trunc(turnCount));
  return clean > 0 ? `Bài học ${clean} lượt` : 'Bài học hôm nay';
}

export function formatMobileLessonIntroBanner(turnCount: number): string {
  const clean = Math.max(0, Math.trunc(turnCount));
  return clean > 0
    ? `Cùng Chim Chích khám phá lộ trình ${clean} lượt luyện nói hôm nay nhé!`
    : 'Cùng Chim Chích khám phá lộ trình luyện nói hôm nay nhé!';
}

export function formatMobileLessonCompletionBanner(turnCount: number): string {
  const clean = Math.max(0, Math.trunc(turnCount));
  return clean > 0
    ? `Hoàn thành trọn vẹn bài học ${clean} lượt hôm nay! Chim Chích tặng bé hạt nắng ấm áp!`
    : 'Hoàn thành trọn vẹn bài học hôm nay! Chim Chích tặng bé hạt nắng ấm áp!';
}

export type MobileAudioPlaybackRate = 0.8 | 1.0;

export function resolveMobileDefaultPlaybackRate(params: {
  readonly learnerProfile?: LearnerProfileType | string | null;
  readonly childAgeBand?: string | null;
  readonly slowPlaybackDefault?: boolean | null;
}): MobileAudioPlaybackRate {
  const isEthnic = params.learnerProfile === 'ETHNIC_MINORITY';
  const isPreReader = params.childAgeBand === '4-6';
  return isEthnic || isPreReader || Boolean(params.slowPlaybackDefault) ? 0.8 : 1.0;
}

export function toggleMobilePlaybackRate(
  current: MobileAudioPlaybackRate,
): MobileAudioPlaybackRate {
  return current === 0.8 ? 1.0 : 0.8;
}

export const MOBILE_MISTAKE_REPAIR_MAX_TURNS = 2;
export const MOBILE_MISTAKE_REPAIR_BONUS_XP = 5;

export function appendUniqueMobileMissedTurn(
  existing: readonly DailyPathTurnType[],
  turn: DailyPathTurnType,
  maxItems = MOBILE_MISTAKE_REPAIR_MAX_TURNS,
): DailyPathTurnType[] {
  const cap = Math.max(1, Math.trunc(maxItems));
  if (existing.some(item => item.exercise.id === turn.exercise.id)) {
    return existing.slice(0, cap);
  }
  if (existing.length >= cap) {
    return existing.slice(0, cap);
  }
  return [...existing, turn];
}

export interface BuildMobileMistakeRepairTurnPayloadOptions {
  readonly repairRunId: string;
  readonly repairIndex: number;
  readonly turn: DailyPathTurnType;
  readonly verdict: PronunciationVerdictType;
  readonly unitId?: string | null;
  readonly durationSeconds?: number;
}

export function buildMobileMistakeRepairTurnPayload(
  options: BuildMobileMistakeRepairTurnPayloadOptions,
): CompleteDailyTurnInputType {
  const cleanRunId = options.repairRunId.trim().replace(/[^a-zA-Z0-9_-]/g, '') || 'mob_repair';
  const cleanIdx = Math.max(0, Math.trunc(options.repairIndex));
  const idempotencyKey = `${cleanRunId}_repair_${cleanIdx}`.slice(0, 128);
  const rawSec =
    typeof options.durationSeconds === 'number' && Number.isFinite(options.durationSeconds)
      ? options.durationSeconds
      : 12;
  const durationSeconds = Math.min(90, Math.max(1, Math.round(rawSec)));
  const xpEarned = options.verdict === 'CORRECT' ? MOBILE_MISTAKE_REPAIR_BONUS_XP : 0;

  return buildMobileDailyTurnPayload({
    exerciseId: options.turn.exercise.id,
    targetText: options.turn.exercise.targetText,
    verdict: options.verdict,
    xpEarned,
    durationSeconds,
    source: 'DAILY_LESSON',
    lessonCompleted: false,
    idempotencyKey,
    unitId: options.unitId,
    ...(options.verdict === 'CONFUSED'
      ? { confusedGroup: options.turn.exercise.phonologicalPair }
      : {}),
  });
}

export interface BuildMobileWordRainTapTurnPayloadOptions {
  readonly runId: string;
  readonly roundIndex: number;
  readonly targetExerciseId?: string | null;
  readonly targetWord: string;
  readonly phonemeGroup: string;
  readonly isTarget: boolean;
  readonly foilHeard?: boolean;
  readonly elapsedSeconds: number;
}

export function buildMobileWordRainTapTurnPayload(
  options: BuildMobileWordRainTapTurnPayloadOptions,
): CompleteDailyTurnInputType {
  const cleanRunId = options.runId.trim().replace(/[^a-zA-Z0-9_-]/g, '') || 'wr_run';
  const cleanRoundIdx = Math.max(0, Math.trunc(options.roundIndex));
  const idempotencyKey = `${cleanRunId}_wr_${cleanRoundIdx}`.slice(0, 128);
  const rawElapsed =
    typeof options.elapsedSeconds === 'number' && Number.isFinite(options.elapsedSeconds)
      ? options.elapsedSeconds
      : 1;
  const durationSeconds = Math.min(30, Math.max(1, Math.round(rawElapsed)));

  if (options.isTarget) {
    return buildMobileDailyTurnPayload({
      ...(options.targetExerciseId ? { exerciseId: options.targetExerciseId } : {}),
      word: options.targetWord,
      targetText: options.targetWord,
      phonemeGroup: options.phonemeGroup,
      verdict: 'CORRECT',
      durationSeconds,
      xpEarned: 10,
      source: 'WORD_RAIN',
      lessonCompleted: false,
      idempotencyKey,
    });
  }

  // R5 P1-3: Foil taps award 0 XP and only send CONFUSED when an explicit foil-heard signal is present;
  // mere wrong taps without a foil-heard signal send UNCLEAR with 0 XP.
  const foilVerdict: PronunciationVerdictType = options.foilHeard ? 'CONFUSED' : 'UNCLEAR';
  return buildMobileDailyTurnPayload({
    ...(options.targetExerciseId ? { exerciseId: options.targetExerciseId } : {}),
    word: options.targetWord,
    targetText: options.targetWord,
    phonemeGroup: options.phonemeGroup,
    ...(foilVerdict === 'CONFUSED' ? { confusedGroup: options.phonemeGroup } : {}),
    verdict: foilVerdict,
    durationSeconds,
    xpEarned: 0,
    source: 'WORD_RAIN',
    lessonCompleted: false,
    idempotencyKey,
  });
}

export interface MobileWordRainCardItem {
  readonly cardId: string;
  readonly lane: 0 | 1 | 2;
  readonly word: string;
  readonly isTarget: boolean;
  readonly exerciseId?: string;
}

export interface MobileWordRainRound {
  readonly roundIndex: number;
  readonly targetExerciseId?: string;
  readonly targetWord: string;
  readonly primaryFoilWord: string;
  readonly phonemeGroup: string;
  readonly modelAudio: string | null;
  readonly promptImage: string | null;
  readonly articulatoryHint: string;
  readonly slowPlaybackDefault: boolean;
  readonly cards: readonly [
    MobileWordRainCardItem,
    MobileWordRainCardItem,
    MobileWordRainCardItem,
  ];
}

interface WordRainSeedCandidate {
  readonly exerciseId?: string;
  readonly targetWord: string;
  readonly foilWord: string;
  readonly extraDistractor: string;
  readonly phonemeGroup: string;
  readonly modelAudio: string | null;
  readonly promptImage: string | null;
  readonly articulatoryHint: string;
  readonly slowPlaybackDefault: boolean;
}

const FALLBACK_MOBILE_WORD_RAIN_SEEDS: readonly WordRainSeedCandidate[] = [
  {
    targetWord: 'nón',
    foilWord: 'lón',
    extraDistractor: 'lá',
    phonemeGroup: 'l/n',
    modelAudio: '/audio/curated-vi/non.wav',
    promptImage: '/illustrations/ln-v1/ln-cai-non.svg',
    articulatoryHint: 'Đặt đầu lưỡi chạm lợi trên và ngân êm qua mũi cho âm N: nón.',
    slowPlaybackDefault: false,
  },
  {
    targetWord: 'sao',
    foilWord: 'xao',
    extraDistractor: 'sông',
    phonemeGroup: 's/x',
    modelAudio: '/audio/curated-vi/sao.wav',
    promptImage: null,
    articulatoryHint: 'Cong nhẹ đầu lưỡi thổi luồng hơi ấm cho âm S: sao.',
    slowPlaybackDefault: false,
  },
  {
    targetWord: 'chim',
    foilWord: 'trim',
    extraDistractor: 'trăng',
    phonemeGroup: 'tr/ch',
    modelAudio: '/audio/curated-vi/chim.wav',
    promptImage: null,
    articulatoryHint: 'Hạ mặt lưỡi êm nhẹ sau răng cửa cho âm CH: chim.',
    slowPlaybackDefault: false,
  },
  {
    targetWord: 'bàn',
    foilWord: 'bàng',
    extraDistractor: 'bạn',
    phonemeGroup: 'n/ng',
    modelAudio: '/audio/curated-vi/ban.wav',
    promptImage: null,
    articulatoryHint: 'Khép nhẹ đầu lưỡi chạm lợi trên ở cuối tiếng cho âm -n: bàn.',
    slowPlaybackDefault: true,
  },
  {
    targetWord: 'thóc',
    foilWord: 'thót',
    extraDistractor: 'hộp',
    phonemeGroup: 't/c',
    modelAudio: '/audio/curated-vi/thoc.wav',
    promptImage: null,
    articulatoryHint: 'Khép gọn gốc lưỡi cuối tiếng cho âm cuối -c: thóc.',
    slowPlaybackDefault: true,
  },
  {
    targetWord: 'cổ',
    foilWord: 'cỗ',
    extraDistractor: 'cỏ',
    phonemeGroup: 'hỏi/ngã',
    modelAudio: '/audio/curated-vi/co.wav',
    promptImage: null,
    articulatoryHint: 'Hạ giọng mềm rồi lượn lên nhẹ nhàng cho thanh hỏi: cổ.',
    slowPlaybackDefault: true,
  },
];

function resolveDistinctFoilWord(
  targetWord: string,
  explicitMinimalPair?: string | null,
  fallbackAlt?: string,
): string {
  const normTarget = normalizeVietnameseText(targetWord).toLocaleLowerCase('vi-VN');
  const candidates = [
    explicitMinimalPair,
    deriveLnMinimalFoil(targetWord, null)?.foilText,
    deriveCodaMinimalFoil(targetWord)?.foilText,
    fallbackAlt,
    'lá non',
    'ngôi sao',
    'vầng trăng',
  ];
  for (const cand of candidates) {
    if (!cand) continue;
    const clean = normalizeVietnameseText(cand);
    if (clean && clean.toLocaleLowerCase('vi-VN') !== normTarget) {
      return clean;
    }
  }
  return `${targetWord} nhỏ`;
}

function wrapIndex(index: number, length: number): number {
  if (length <= 0) return 0;
  const quotient = Math.floor(index / length);
  return index - quotient * length;
}

export function buildMobileWordRainRound(params?: {
  readonly turns?: readonly DailyPathTurnType[] | null;
  readonly dailyPath?: Pick<DailyPathResponseType, 'learnerProfile' | 'todayLesson'> | null;
  readonly learnerProfile?: LearnerProfileType | string | null;
  readonly roundIndex?: number;
}): MobileWordRainRound {
  const roundIndex = Math.max(0, Math.trunc(params?.roundIndex ?? 0));
  const learnerProfile: LearnerProfileType =
    params?.learnerProfile === 'ETHNIC_MINORITY' ||
    params?.dailyPath?.learnerProfile === 'ETHNIC_MINORITY'
      ? 'ETHNIC_MINORITY'
      : 'NORTH_STANDARD';
  const rawTurns = params?.turns ?? params?.dailyPath?.todayLesson.turns ?? [];

  const pool: WordRainSeedCandidate[] =
    rawTurns.length > 0
      ? rawTurns.map((turn, idx) => {
          const ex = turn.exercise;
          const nextTurnIdx = wrapIndex(idx + 1, rawTurns.length);
          const fallbackIdxA = wrapIndex(idx, FALLBACK_MOBILE_WORD_RAIN_SEEDS.length);
          const fallbackIdxB = wrapIndex(idx + 2, FALLBACK_MOBILE_WORD_RAIN_SEEDS.length);
          const neighborTarget =
            rawTurns[nextTurnIdx]?.exercise.targetText ??
            FALLBACK_MOBILE_WORD_RAIN_SEEDS[fallbackIdxA]!.extraDistractor;
          const foilWord = resolveDistinctFoilWord(
            ex.targetText,
            ex.minimalPairText,
            neighborTarget,
          );
          const extraDistractor = resolveDistinctFoilWord(
            foilWord,
            neighborTarget !== ex.targetText ? neighborTarget : null,
            FALLBACK_MOBILE_WORD_RAIN_SEEDS[fallbackIdxB]!.targetWord,
          );
          return {
            exerciseId: ex.id,
            targetWord: normalizeVietnameseText(ex.targetText),
            foilWord,
            extraDistractor:
              extraDistractor.toLocaleLowerCase('vi-VN') ===
              normalizeVietnameseText(ex.targetText).toLocaleLowerCase('vi-VN')
                ? FALLBACK_MOBILE_WORD_RAIN_SEEDS[0]!.extraDistractor
                : extraDistractor,
            phonemeGroup: ex.phonologicalPair || 'l/n',
            modelAudio: ex.modelAudio,
            promptImage: ex.promptImage,
            articulatoryHint: ex.articulatoryHint,
            slowPlaybackDefault:
              learnerProfile === 'ETHNIC_MINORITY' || Boolean(ex.slowPlaybackDefault),
          };
        })
      : learnerProfile === 'ETHNIC_MINORITY'
        ? [
            ...FALLBACK_MOBILE_WORD_RAIN_SEEDS.filter(s => s.slowPlaybackDefault),
            ...FALLBACK_MOBILE_WORD_RAIN_SEEDS.filter(s => !s.slowPlaybackDefault),
          ]
        : [...FALLBACK_MOBILE_WORD_RAIN_SEEDS];

  const chosen =
    pool[wrapIndex(roundIndex, pool.length)] ?? FALLBACK_MOBILE_WORD_RAIN_SEEDS[0]!;
  const targetLane = wrapIndex(roundIndex, 3) as 0 | 1 | 2;
  const wordsByLane: Array<{ word: string; isTarget: boolean; exerciseId?: string }> = [
    { word: chosen.foilWord, isTarget: false },
    { word: chosen.foilWord, isTarget: false },
    { word: chosen.foilWord, isTarget: false },
  ];
  wordsByLane[targetLane] = {
    word: chosen.targetWord,
    isTarget: true,
    ...(chosen.exerciseId ? { exerciseId: chosen.exerciseId } : {}),
  };
  let filledPrimaryFoil = false;
  for (let lane = 0; lane < 3; lane += 1) {
    if (lane === targetLane) continue;
    if (!filledPrimaryFoil) {
      wordsByLane[lane] = { word: chosen.foilWord, isTarget: false };
      filledPrimaryFoil = true;
    } else {
      wordsByLane[lane] = { word: chosen.extraDistractor, isTarget: false };
    }
  }

  const cards: [MobileWordRainCardItem, MobileWordRainCardItem, MobileWordRainCardItem] = [
    {
      cardId: `wr-r${roundIndex}-lane0`,
      lane: 0,
      word: wordsByLane[0]!.word,
      isTarget: wordsByLane[0]!.isTarget,
      ...(wordsByLane[0]!.exerciseId ? { exerciseId: wordsByLane[0]!.exerciseId } : {}),
    },
    {
      cardId: `wr-r${roundIndex}-lane1`,
      lane: 1,
      word: wordsByLane[1]!.word,
      isTarget: wordsByLane[1]!.isTarget,
      ...(wordsByLane[1]!.exerciseId ? { exerciseId: wordsByLane[1]!.exerciseId } : {}),
    },
    {
      cardId: `wr-r${roundIndex}-lane2`,
      lane: 2,
      word: wordsByLane[2]!.word,
      isTarget: wordsByLane[2]!.isTarget,
      ...(wordsByLane[2]!.exerciseId ? { exerciseId: wordsByLane[2]!.exerciseId } : {}),
    },
  ];

  return {
    roundIndex,
    ...(chosen.exerciseId ? { targetExerciseId: chosen.exerciseId } : {}),
    targetWord: chosen.targetWord,
    primaryFoilWord: chosen.foilWord,
    phonemeGroup: chosen.phonemeGroup,
    modelAudio: chosen.modelAudio,
    promptImage: chosen.promptImage,
    articulatoryHint: chosen.articulatoryHint,
    slowPlaybackDefault: chosen.slowPlaybackDefault,
    cards,
  };
}

function canonicalWordKey(rawWord: string): string {
  const clean = normalizeVietnameseText(rawWord).toLocaleLowerCase('vi-VN');
  return canonicalizeVietnameseTextOrthography(clean) || clean;
}

function sanitizeWordRainCoachBanner(rawHint: string | null | undefined, fallback: string): string {
  const cleaned = (rawHint ?? '')
    .replace(/-?\d+(?:\.\d+)?/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) {
    return fallback;
  }
  if (scanChildSurfaceTextForForbiddenTerms(cleaned).length > 0) {
    return fallback;
  }
  return cleaned;
}

export function buildMobileWordRainQuickEndpoint(
  childId: string,
  round: Pick<MobileWordRainRound, 'targetWord' | 'cards'>,
): string {
  const rawWords = [round.targetWord, ...round.cards.map(card => card.word)];
  const candidates: string[] = [];
  for (const raw of rawWords) {
    const norm = normalizeVietnameseText(raw);
    if (!norm || norm.length > 160 || !analyzeVietnameseText(norm).valid) {
      continue;
    }
    if (!candidates.includes(norm)) {
      candidates.push(norm);
    }
    if (candidates.length >= 12) {
      break;
    }
  }
  const cleanTarget = normalizeVietnameseText(round.targetWord);
  if (candidates.length === 0 && cleanTarget) {
    candidates.push(cleanTarget);
  }
  const cleanChildId = encodeURIComponent(childId.trim());
  const candidatesQuery = encodeURIComponent(JSON.stringify(candidates));
  const targetQuery = cleanTarget ? `&targetText=${encodeURIComponent(cleanTarget)}` : '';
  return `/children/${cleanChildId}/pronunciation-quick?candidates=${candidatesQuery}${targetQuery}`;
}

export interface MobileWordRainQuickVoiceOutcome {
  readonly verdict: PronunciationVerdictType;
  readonly caughtTarget: boolean;
  readonly foilHeard: boolean;
  readonly matchedTarget: string | null;
  readonly bannerVi: string;
}

export function resolveMobileWordRainQuickVoiceOutcome(
  rawResponse: unknown,
  round: Pick<MobileWordRainRound, 'targetWord' | 'primaryFoilWord' | 'articulatoryHint' | 'cards'>,
): MobileWordRainQuickVoiceOutcome {
  const targetKey = canonicalWordKey(round.targetWord);
  const parsed = PronunciationScoreResponse.safeParse(rawResponse);
  const rec =
    rawResponse && typeof rawResponse === 'object'
      ? (rawResponse as Record<string, unknown>)
      : null;

  const overallVerdict: PronunciationVerdictType = parsed.success
    ? parsed.data.overallVerdict
    : rec?.overallVerdict === 'CORRECT' || rec?.overallVerdict === 'CONFUSED'
      ? rec.overallVerdict
      : 'UNCLEAR';

  const matchedTarget: string | null = parsed.success
    ? parsed.data.matchedTarget
    : typeof rec?.matchedTarget === 'string'
      ? rec.matchedTarget
      : null;

  const rawCoachHint: string | null = parsed.success
    ? parsed.data.coachingHint
    : typeof rec?.coachingHint === 'string'
      ? rec.coachingHint
      : null;

  const matchedKey = matchedTarget ? canonicalWordKey(matchedTarget) : '';
  const caughtTarget =
    overallVerdict === 'CORRECT' && (!matchedKey || matchedKey === targetKey);
  const foilHeard =
    !caughtTarget &&
    (overallVerdict === 'CONFUSED' || (Boolean(matchedKey) && matchedKey !== targetKey));

  if (caughtTarget) {
    return {
      verdict: 'CORRECT',
      caughtTarget: true,
      foilHeard: false,
      matchedTarget: matchedTarget ?? round.targetWord,
      bannerVi: `Giọng bé sáng rõ! Đã đón trúng giọt chữ “${round.targetWord}”!`,
    };
  }

  if (foilHeard) {
    const fallbackBanner = `Gần trúng rồi! Mình nghe lại từ “${round.targetWord}” nhé: ${round.articulatoryHint}`;
    return {
      verdict: 'CONFUSED',
      caughtTarget: false,
      foilHeard: true,
      matchedTarget,
      bannerVi: sanitizeWordRainCoachBanner(rawCoachHint, fallbackBanner),
    };
  }

  return {
    verdict: 'UNCLEAR',
    caughtTarget: false,
    foilHeard: false,
    matchedTarget: null,
    bannerVi: `Chích chưa nghe trọn tiếng “${round.targetWord}” — mình nói vang gần micro hơn nhé!`,
  };
}

export async function scoreMobileWordRainVoiceRecording(params: {
  readonly api: MobileDailyTurnApi;
  readonly childId: string;
  readonly recordedUri: string;
  readonly round: Pick<
    MobileWordRainRound,
    'targetWord' | 'primaryFoilWord' | 'articulatoryHint' | 'cards'
  >;
  readonly removeRecordingFn: (uri: string) => void;
}): Promise<MobileWordRainQuickVoiceOutcome> {
  try {
    const endpoint = buildMobileWordRainQuickEndpoint(params.childId, params.round);
    const raw = await params.api.request(endpoint, 'POST', {
      recordingUri: params.recordedUri,
    });
    return resolveMobileWordRainQuickVoiceOutcome(raw, params.round);
  } finally {
    if (params.recordedUri) {
      try {
        params.removeRecordingFn(params.recordedUri);
      } catch {}
    }
  }
}

export type MobileNonLaJumpAction = 'JUMP' | 'DUCK';
export type MobileNonLaObstacleVariant =
  | 'coc_tre'
  | 'day_den_long'
  | 'ganh_hang_rong'
  | 'cong_lang';

export interface MobileNonLaJumpRound {
  readonly roundIndex: number;
  readonly targetExerciseId?: string;
  readonly obstacleVariant: MobileNonLaObstacleVariant;
  readonly obstacleLabelVi: string;
  readonly actionVerbVi: string;
  readonly requiredAction: MobileNonLaJumpAction;
  readonly requiredPhrase: string;
  readonly foilPhrase: string;
  readonly jumpPhrase: string;
  readonly duckPhrase: string;
  readonly phonemeGroup: string;
  readonly modelAudio: string | null;
  readonly promptImage: string | null;
  readonly articulatoryHint: string;
  readonly slowPlaybackDefault: boolean;
}

const MOBILE_NON_LA_OBSTACLE_ROTATION: readonly {
  readonly variant: MobileNonLaObstacleVariant;
  readonly action: MobileNonLaJumpAction;
  readonly obstacleLabelVi: string;
  readonly actionVerbVi: string;
}[] = [
  {
    variant: 'coc_tre',
    action: 'JUMP',
    obstacleLabelVi: 'Cọc tre bờ ruộng',
    actionVerbVi: 'Nhảy vượt cọc tre',
  },
  {
    variant: 'day_den_long',
    action: 'DUCK',
    obstacleLabelVi: 'Dây đèn lồng hội làng',
    actionVerbVi: 'Cúi luồn dưới dây đèn',
  },
  {
    variant: 'ganh_hang_rong',
    action: 'JUMP',
    obstacleLabelVi: 'Đòn gánh tre đầu ngõ',
    actionVerbVi: 'Nhảy qua đòn gánh',
  },
  {
    variant: 'cong_lang',
    action: 'DUCK',
    obstacleLabelVi: 'Mái ngói cổng làng',
    actionVerbVi: 'Cúi nhẹ qua cổng làng',
  },
];

interface NonLaJumpSeedCandidate {
  readonly exerciseId?: string;
  readonly requiredPhrase: string;
  readonly foilPhrase: string;
  readonly phonemeGroup: string;
  readonly modelAudio: string | null;
  readonly promptImage: string | null;
  readonly articulatoryHint: string;
  readonly slowPlaybackDefault: boolean;
}

const FALLBACK_MOBILE_NON_LA_JUMP_SEEDS: readonly NonLaJumpSeedCandidate[] = [
  {
    requiredPhrase: 'nón lá',
    foilPhrase: 'lón lá',
    phonemeGroup: 'l/n',
    modelAudio: '/audio/curriculum-v30/v30-s2-l-n-non-la.wav',
    promptImage: '/illustrations/ln-v1/ln-cai-non.svg',
    articulatoryHint: 'Đặt đầu lưỡi chạm lợi trên và ngân nhẹ qua mũi cho tiếng nón.',
    slowPlaybackDefault: false,
  },
  {
    requiredPhrase: 'làng xóm',
    foilPhrase: 'nàng xóm',
    phonemeGroup: 'l/n',
    modelAudio: '/audio/curriculum-v30/v30-s2-l-n-lang-xom.wav',
    promptImage: '/illustrations/ln-v1/ln-lang-que.svg',
    articulatoryHint: 'Bật nhẹ đầu lưỡi cho hơi thoát qua hai bên lưỡi ở tiếng làng.',
    slowPlaybackDefault: false,
  },
  {
    requiredPhrase: 'ngôi sao',
    foilPhrase: 'ngôi xao',
    phonemeGroup: 's/x',
    modelAudio: '/audio/v37-diverse/v37-mp-sx-ngoi-sao.wav',
    promptImage: null,
    articulatoryHint: 'Cong nhẹ đầu lưỡi thổi luồng hơi ấm cho âm S ở tiếng sao.',
    slowPlaybackDefault: false,
  },
  {
    requiredPhrase: 'cây tre',
    foilPhrase: 'ô che',
    phonemeGroup: 'tr/ch',
    modelAudio: '/audio/v37-diverse/v37-mp-trch-cay-tre.wav',
    promptImage: null,
    articulatoryHint: 'Uốn nhẹ đầu lưỡi hướng vòm trên cho tiếng tre.',
    slowPlaybackDefault: false,
  },
  {
    requiredPhrase: 'cái bàn',
    foilPhrase: 'cây bàng',
    phonemeGroup: 'n/ng',
    modelAudio: '/audio/v39-expanded/v39-mp-001-cai-ban.wav',
    promptImage: null,
    articulatoryHint: 'Khép nhẹ đầu lưỡi chạm lợi trên ở cuối tiếng bàn (-n).',
    slowPlaybackDefault: true,
  },
  {
    requiredPhrase: 'cổ áo',
    foilPhrase: 'cỗ Tết',
    phonemeGroup: 'hỏi/ngã',
    modelAudio: '/audio/v40-mega/v40-mp-162-co-ao.wav',
    promptImage: null,
    articulatoryHint: 'Hạ giọng trầm mềm rồi nâng nhẹ cuối âm cho thanh hỏi: cổ áo.',
    slowPlaybackDefault: true,
  },
];

export function buildMobileNonLaJumpRound(params?: {
  readonly turns?: readonly DailyPathTurnType[] | null;
  readonly dailyPath?: Pick<DailyPathResponseType, 'learnerProfile' | 'todayLesson'> | null;
  readonly learnerProfile?: LearnerProfileType | string | null;
  readonly roundIndex?: number;
}): MobileNonLaJumpRound {
  const roundIndex = Math.max(0, Math.trunc(params?.roundIndex ?? 0));
  const learnerProfile: LearnerProfileType =
    params?.learnerProfile === 'ETHNIC_MINORITY' ||
    params?.dailyPath?.learnerProfile === 'ETHNIC_MINORITY'
      ? 'ETHNIC_MINORITY'
      : 'NORTH_STANDARD';
  const rawTurns = params?.turns ?? params?.dailyPath?.todayLesson.turns ?? [];

  const pool: NonLaJumpSeedCandidate[] =
    rawTurns.length > 0
      ? rawTurns.map((turn, idx) => {
          const ex = turn.exercise;
          const nextTurnIdx = wrapIndex(idx + 1, rawTurns.length);
          const fallbackIdx = wrapIndex(idx, FALLBACK_MOBILE_NON_LA_JUMP_SEEDS.length);
          const neighborTarget =
            rawTurns[nextTurnIdx]?.exercise.targetText ??
            FALLBACK_MOBILE_NON_LA_JUMP_SEEDS[fallbackIdx]!.foilPhrase;
          const foilPhrase = resolveDistinctFoilWord(
            ex.targetText,
            ex.minimalPairText,
            neighborTarget,
          );
          return {
            exerciseId: ex.id,
            requiredPhrase: normalizeVietnameseText(ex.targetText),
            foilPhrase,
            phonemeGroup: ex.phonologicalPair || 'l/n',
            modelAudio: ex.modelAudio,
            promptImage: ex.promptImage,
            articulatoryHint: ex.articulatoryHint,
            slowPlaybackDefault:
              learnerProfile === 'ETHNIC_MINORITY' || Boolean(ex.slowPlaybackDefault),
          };
        })
      : learnerProfile === 'ETHNIC_MINORITY'
        ? [
            ...FALLBACK_MOBILE_NON_LA_JUMP_SEEDS.filter(s => s.slowPlaybackDefault),
            ...FALLBACK_MOBILE_NON_LA_JUMP_SEEDS.filter(s => !s.slowPlaybackDefault),
          ]
        : [...FALLBACK_MOBILE_NON_LA_JUMP_SEEDS];

  const chosen =
    pool[wrapIndex(roundIndex, pool.length)] ?? FALLBACK_MOBILE_NON_LA_JUMP_SEEDS[0]!;
  const obstacleSpec =
    MOBILE_NON_LA_OBSTACLE_ROTATION[
      wrapIndex(roundIndex, MOBILE_NON_LA_OBSTACLE_ROTATION.length)
    ] ?? MOBILE_NON_LA_OBSTACLE_ROTATION[0]!;

  const jumpPhrase =
    obstacleSpec.action === 'JUMP' ? chosen.requiredPhrase : chosen.foilPhrase;
  const duckPhrase =
    obstacleSpec.action === 'DUCK' ? chosen.requiredPhrase : chosen.foilPhrase;

  return {
    roundIndex,
    ...(chosen.exerciseId ? { targetExerciseId: chosen.exerciseId } : {}),
    obstacleVariant: obstacleSpec.variant,
    obstacleLabelVi: obstacleSpec.obstacleLabelVi,
    actionVerbVi: obstacleSpec.actionVerbVi,
    requiredAction: obstacleSpec.action,
    requiredPhrase: chosen.requiredPhrase,
    foilPhrase: chosen.foilPhrase,
    jumpPhrase,
    duckPhrase,
    phonemeGroup: chosen.phonemeGroup,
    modelAudio: chosen.modelAudio,
    promptImage: chosen.promptImage,
    articulatoryHint: chosen.articulatoryHint,
    slowPlaybackDefault: chosen.slowPlaybackDefault,
  };
}

export interface BuildMobileNonLaJumpTurnPayloadOptions {
  readonly runId: string;
  readonly roundIndex: number;
  readonly targetExerciseId?: string | null;
  readonly requiredPhrase: string;
  readonly phonemeGroup: string;
  readonly clearedObstacle: boolean;
  readonly foilHeard?: boolean;
  readonly elapsedSeconds: number;
}

export function buildMobileNonLaJumpTurnPayload(
  options: BuildMobileNonLaJumpTurnPayloadOptions,
): CompleteDailyTurnInputType {
  const cleanRunId = options.runId.trim().replace(/[^a-zA-Z0-9_-]/g, '') || 'nlj_run';
  const cleanRoundIdx = Math.max(0, Math.trunc(options.roundIndex));
  const idempotencyKey = `${cleanRunId}_nlj_${cleanRoundIdx}`.slice(0, 128);
  const rawElapsed =
    typeof options.elapsedSeconds === 'number' && Number.isFinite(options.elapsedSeconds)
      ? options.elapsedSeconds
      : 2;
  const durationSeconds = Math.min(30, Math.max(1, Math.round(rawElapsed)));

  if (options.clearedObstacle) {
    return buildMobileDailyTurnPayload({
      ...(options.targetExerciseId ? { exerciseId: options.targetExerciseId } : {}),
      word: options.requiredPhrase,
      targetText: options.requiredPhrase,
      phonemeGroup: options.phonemeGroup,
      verdict: 'CORRECT',
      durationSeconds,
      xpEarned: 10,
      source: 'NON_LA_JUMP',
      lessonCompleted: false,
      idempotencyKey,
    });
  }

  const missVerdict: PronunciationVerdictType = options.foilHeard ? 'CONFUSED' : 'UNCLEAR';
  return buildMobileDailyTurnPayload({
    ...(options.targetExerciseId ? { exerciseId: options.targetExerciseId } : {}),
    word: options.requiredPhrase,
    targetText: options.requiredPhrase,
    phonemeGroup: options.phonemeGroup,
    ...(missVerdict === 'CONFUSED' ? { confusedGroup: options.phonemeGroup } : {}),
    verdict: missVerdict,
    durationSeconds,
    xpEarned: 0,
    source: 'NON_LA_JUMP',
    lessonCompleted: false,
    idempotencyKey,
  });
}

export function buildMobileNonLaJumpQuickEndpoint(
  childId: string,
  round: Pick<MobileNonLaJumpRound, 'requiredPhrase' | 'foilPhrase'>,
): string {
  const rawPhrases = [round.requiredPhrase, round.foilPhrase];
  const candidates: string[] = [];
  for (const raw of rawPhrases) {
    const norm = normalizeVietnameseText(raw);
    if (!norm || norm.length > 160 || !analyzeVietnameseText(norm).valid) {
      continue;
    }
    if (!candidates.includes(norm)) {
      candidates.push(norm);
    }
  }
  const cleanRequired = normalizeVietnameseText(round.requiredPhrase);
  if (candidates.length === 0 && cleanRequired) {
    candidates.push(cleanRequired);
  }
  const cleanChildId = encodeURIComponent(childId.trim());
  const candidatesQuery = encodeURIComponent(JSON.stringify(candidates));
  const targetQuery = cleanRequired ? `&targetText=${encodeURIComponent(cleanRequired)}` : '';
  return `/children/${cleanChildId}/pronunciation-quick?candidates=${candidatesQuery}${targetQuery}`;
}

export interface MobileNonLaJumpQuickVoiceOutcome {
  readonly verdict: PronunciationVerdictType;
  readonly clearedObstacle: boolean;
  readonly foilHeard: boolean;
  readonly matchedTarget: string | null;
  readonly bannerVi: string;
}

export function resolveMobileNonLaJumpQuickVoiceOutcome(
  rawResponse: unknown,
  round: Pick<
    MobileNonLaJumpRound,
    'requiredPhrase' | 'foilPhrase' | 'actionVerbVi' | 'obstacleLabelVi' | 'articulatoryHint'
  >,
): MobileNonLaJumpQuickVoiceOutcome {
  const requiredKey = canonicalWordKey(round.requiredPhrase);
  const parsed = PronunciationScoreResponse.safeParse(rawResponse);
  const rec =
    rawResponse && typeof rawResponse === 'object'
      ? (rawResponse as Record<string, unknown>)
      : null;

  const overallVerdict: PronunciationVerdictType = parsed.success
    ? parsed.data.overallVerdict
    : rec?.overallVerdict === 'CORRECT' || rec?.overallVerdict === 'CONFUSED'
      ? rec.overallVerdict
      : 'UNCLEAR';

  const matchedTarget: string | null = parsed.success
    ? parsed.data.matchedTarget
    : typeof rec?.matchedTarget === 'string'
      ? rec.matchedTarget
      : null;

  const rawCoachHint: string | null = parsed.success
    ? parsed.data.coachingHint
    : typeof rec?.coachingHint === 'string'
      ? rec.coachingHint
      : null;

  const matchedKey = matchedTarget ? canonicalWordKey(matchedTarget) : '';
  const clearedObstacle =
    overallVerdict === 'CORRECT' && (!matchedKey || matchedKey === requiredKey);
  const foilHeard =
    !clearedObstacle &&
    (overallVerdict === 'CONFUSED' || (Boolean(matchedKey) && matchedKey !== requiredKey));

  if (clearedObstacle) {
    return {
      verdict: 'CORRECT',
      clearedObstacle: true,
      foilHeard: false,
      matchedTarget: matchedTarget ?? round.requiredPhrase,
      bannerVi: `${round.actionVerbVi} mượt mà! Bé đọc “${round.requiredPhrase}” rất sáng rõ!`,
    };
  }

  if (foilHeard) {
    const fallbackBanner = `Sắp qua được ${round.obstacleLabelVi.toLocaleLowerCase('vi-VN')} rồi! Mình đọc rõ “${round.requiredPhrase}”: ${round.articulatoryHint}`;
    return {
      verdict: 'CONFUSED',
      clearedObstacle: false,
      foilHeard: true,
      matchedTarget,
      bannerVi: sanitizeWordRainCoachBanner(rawCoachHint, fallbackBanner),
    };
  }

  return {
    verdict: 'UNCLEAR',
    clearedObstacle: false,
    foilHeard: false,
    matchedTarget: null,
    bannerVi: `Chích chưa nghe trọn “${round.requiredPhrase}” — bé ghé gần micro hoặc chạm nút vượt chướng ngại nhé!`,
  };
}

export async function scoreMobileNonLaJumpVoiceRecording(params: {
  readonly api: MobileDailyTurnApi;
  readonly childId: string;
  readonly recordedUri: string;
  readonly round: Pick<
    MobileNonLaJumpRound,
    'requiredPhrase' | 'foilPhrase' | 'actionVerbVi' | 'obstacleLabelVi' | 'articulatoryHint'
  >;
  readonly removeRecordingFn: (uri: string) => void;
}): Promise<MobileNonLaJumpQuickVoiceOutcome> {
  try {
    const endpoint = buildMobileNonLaJumpQuickEndpoint(params.childId, params.round);
    const raw = await params.api.request(endpoint, 'POST', {
      recordingUri: params.recordedUri,
    });
    return resolveMobileNonLaJumpQuickVoiceOutcome(raw, params.round);
  } finally {
    if (params.recordedUri) {
      try {
        params.removeRecordingFn(params.recordedUri);
      } catch {}
    }
  }
}

export function toggleMobileFocusPhonemePair(
  currentPairs: readonly string[] | null | undefined,
  pair: PhonemeContrastGroup10Type,
  maxPairs = 4,
): PhonemeContrastGroup10Type[] {
  const validSet = new Set<string>(CANONICAL_PHONEME_GROUPS_10);
  const existing: PhonemeContrastGroup10Type[] = [];
  for (const raw of currentPairs ?? []) {
    const cleaned = raw.trim();
    if (
      validSet.has(cleaned) &&
      !existing.includes(cleaned as PhonemeContrastGroup10Type)
    ) {
      existing.push(cleaned as PhonemeContrastGroup10Type);
    }
  }
  if (existing.includes(pair)) {
    const next = existing.filter(item => item !== pair);
    return next.length > 0 ? next : [pair];
  }
  const appended = [...existing, pair];
  return appended.slice(-Math.max(1, maxPairs));
}

export function buildMobileChildProfileUpdatePayload(params: {
  readonly learnerProfile: LearnerProfileType;
  readonly dailyGoalMinutes: number;
  readonly focusPhonemePairs: readonly string[];
}) {
  const validSet = new Set<string>(CANONICAL_PHONEME_GROUPS_10);
  const cleanPairs = params.focusPhonemePairs
    .map(p => p.trim())
    .filter(p => validSet.has(p))
    .slice(0, 8);
  return UpdateChildProfileInput.parse({
    learnerProfile: params.learnerProfile,
    dailyGoalMinutes: Math.min(30, Math.max(3, Math.trunc(params.dailyGoalMinutes))),
    focusPhonemePairs: cleanPairs.length > 0 ? cleanPairs : ['l/n'],
  });
}

export const MOBILE_DAILY_TURN_ATTEMPT_TIMEOUT_MS = 4500;
export const MOBILE_PENDING_TURN_MAX_QUEUE = 64;
export const MOBILE_PENDING_TURN_TTL_MS = 2 * 3_600_000;
export const MOBILE_PENDING_TURN_BACKOFF_MS: readonly [number, number, number, number, number] = [
  2000,
  4000,
  8000,
  16000,
  30000,
];

const MOBILE_TERMINAL_PURGE_ERROR_CODES: ReadonlySet<string> = new Set([
  'CONSENT_REQUIRED',
  'UNAUTHORIZED',
  'FORBIDDEN',
]);

const MOBILE_NON_RETRYABLE_4XX_ERROR_CODES: ReadonlySet<string> = new Set([
  'INVALID_INPUT',
  'VALIDATION_ERROR',
  'NOT_FOUND',
  'CHILD_NOT_FOUND',
  'EXERCISE_UNAVAILABLE',
  'PAYLOAD_TOO_LARGE',
  'SPECIALIST_USE_WEB',
]);

export interface MobileDailyTurnApi {
  request(
    path: string,
    method?: string,
    body?: unknown,
    headers?: Record<string, string>,
    signal?: AbortSignal,
  ): Promise<unknown>;
}

export function extractMobileDailyTurnErrorCode(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === 'ZodError') {
      return 'INVALID_SERVER_RESPONSE';
    }
    if (error.name === 'AbortError' || error.name === 'TimeoutError') {
      return 'NETWORK_UNAVAILABLE';
    }
    const trimmed = error.message.trim();
    if (/^[A-Z0-9_]+$/.test(trimmed)) {
      return trimmed;
    }
    return 'NETWORK_UNAVAILABLE';
  }
  if (typeof error === 'string' && /^[A-Z0-9_]+$/.test(error.trim())) {
    return error.trim();
  }
  return 'NETWORK_UNAVAILABLE';
}

export function isRetryableMobileDailyTurnError(error: unknown): boolean {
  if (error instanceof Error && error.name === 'ZodError') {
    return false;
  }
  const code = extractMobileDailyTurnErrorCode(error);
  if (MOBILE_TERMINAL_PURGE_ERROR_CODES.has(code)) {
    return false;
  }
  if (MOBILE_NON_RETRYABLE_4XX_ERROR_CODES.has(code)) {
    return false;
  }
  return true;
}

export function computeMobilePendingTurnBackoffMs(failedAttemptCount: number): number {
  const idx = Math.min(
    Math.max(0, Math.trunc(failedAttemptCount) - 1),
    MOBILE_PENDING_TURN_BACKOFF_MS.length - 1,
  );
  return MOBILE_PENDING_TURN_BACKOFF_MS[idx] ?? 30000;
}

export interface MobilePendingDailyTurnEntry {
  readonly dedupeKey: string;
  readonly childId: string;
  readonly dataEpoch: number;
  readonly payload: CompleteDailyTurnInputType;
  readonly enqueuedAtMs: number;
  readonly lastAttemptAtMs: number;
  readonly nextRetryAtMs: number;
  readonly attempts: number;
}

export interface MobileSubmitDailyTurnParams {
  readonly api: MobileDailyTurnApi;
  readonly childId: string;
  readonly dataEpoch?: number | null;
  readonly payload: CompleteDailyTurnInputType;
  readonly timeoutMs?: number;
  readonly nowMs?: number;
  readonly onBackgroundSynced?: (
    response: CompleteDailyTurnResponseType,
    entry: MobilePendingDailyTurnEntry,
  ) => void;
}

export type MobileSubmitDailyTurnResult =
  | {
      readonly status: 'SYNCED';
      readonly response: CompleteDailyTurnResponseType;
      readonly pendingCount: number;
    }
  | {
      readonly status: 'QUEUED';
      readonly pendingCount: number;
      readonly errorCode: string;
    }
  | {
      readonly status: 'DROPPED_TERMINAL';
      readonly code: string;
      readonly pendingCount: number;
    };

export interface MobileFlushDailyTurnsParams {
  readonly api: MobileDailyTurnApi;
  readonly childId?: string;
  readonly dataEpoch?: number | null;
  readonly force?: boolean;
  readonly nowMs?: number;
  readonly timeoutMs?: number;
  readonly onSynced?: (
    response: CompleteDailyTurnResponseType,
    entry: MobilePendingDailyTurnEntry,
  ) => void;
}

export interface MobilePendingTurnFlushResult {
  readonly syncedCount: number;
  readonly remainingCount: number;
  readonly droppedCount: number;
  readonly lastResponse: CompleteDailyTurnResponseType | null;
  readonly stoppedByBackoff: boolean;
  readonly lastErrorCode: string | null;
}

function normalizeQueueDataEpoch(dataEpoch: number | null | undefined): number {
  return typeof dataEpoch === 'number' && Number.isFinite(dataEpoch)
    ? Math.max(0, Math.trunc(dataEpoch))
    : 0;
}

export class MobilePendingDailyTurnQueue {
  private readonly entries: MobilePendingDailyTurnEntry[] = [];
  private readonly listeners = new Set<() => void>();
  private flushingPromise: Promise<MobilePendingTurnFlushResult> | null = null;
  private activeFlushChildId: string | undefined = undefined;
  private activeFlushForce = false;
  private activeFlushCallbacks: Array<{
    readonly childId?: string;
    readonly onSynced?: (
      response: CompleteDailyTurnResponseType,
      entry: MobilePendingDailyTurnEntry,
    ) => void;
  }> = [];
  private pendingFollowUpFlush: MobileFlushDailyTurnsParams | null = null;
  private clearAllGen = 0;
  private readonly childClearGen = new Map<string, number>();
  private readonly minValidEpochByChild = new Map<string, number>();
  private readonly inFlight = new Set<{
    readonly childId: string;
    readonly dataEpoch: number;
    readonly ctrl: AbortController;
  }>();
  private autoKeySeq = 0;
  private readonly maxQueueSize: number;
  private readonly ttlMs: number;

  constructor(options?: { readonly maxQueueSize?: number; readonly ttlMs?: number }) {
    this.maxQueueSize = Math.max(1, Math.trunc(options?.maxQueueSize ?? MOBILE_PENDING_TURN_MAX_QUEUE));
    this.ttlMs = Math.max(1000, Math.trunc(options?.ttlMs ?? MOBILE_PENDING_TURN_TTL_MS));
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    this.listeners.forEach(fn => {
      try {
        fn();
      } catch {
        // Keep queue notifications isolated from subscriber exceptions
      }
    });
  }

  snapshot(childId?: string): readonly MobilePendingDailyTurnEntry[] {
    if (!childId) {
      return this.entries.map(item => ({ ...item }));
    }
    return this.entries.filter(item => item.childId === childId).map(item => ({ ...item }));
  }

  getPendingCount(childId?: string, dataEpoch?: number | null): number {
    if (!childId) {
      return this.entries.length;
    }
    const filterEpoch =
      typeof dataEpoch === 'number' && Number.isFinite(dataEpoch)
        ? normalizeQueueDataEpoch(dataEpoch)
        : null;
    let count = 0;
    for (const entry of this.entries) {
      if (entry.childId !== childId) continue;
      if (filterEpoch !== null && entry.dataEpoch !== filterEpoch) continue;
      count += 1;
    }
    return count;
  }

  getNextRetryDelayMs(childId?: string, nowMs?: number): number | null {
    const head = this.entries.find(item => !childId || item.childId === childId);
    if (!head) return null;
    const currentNow = typeof nowMs === 'number' ? nowMs : Date.now();
    return Math.max(0, head.nextRetryAtMs - currentNow);
  }

  clearChild(childId: string): number {
    if (!childId) return 0;
    this.childClearGen.set(childId, (this.childClearGen.get(childId) ?? 0) + 1);
    for (const active of [...this.inFlight]) {
      if (active.childId === childId) {
        active.ctrl.abort();
        this.inFlight.delete(active);
      }
    }
    let removed = 0;
    for (let i = this.entries.length - 1; i >= 0; i -= 1) {
      if (this.entries[i]?.childId === childId) {
        this.entries.splice(i, 1);
        removed += 1;
      }
    }
    if (removed > 0) {
      this.notify();
    }
    return removed;
  }

  clearAll(): number {
    this.clearAllGen += 1;
    this.childClearGen.clear();
    this.minValidEpochByChild.clear();
    this.pendingFollowUpFlush = null;
    for (const active of [...this.inFlight]) {
      active.ctrl.abort();
    }
    this.inFlight.clear();
    const removed = this.entries.length;
    if (removed > 0) {
      this.entries.length = 0;
      this.notify();
    }
    return removed;
  }

  purgeStaleEpoch(childId: string, activeDataEpoch: number): number {
    if (!childId) return 0;
    const cleanEpoch = normalizeQueueDataEpoch(activeDataEpoch);
    const prevMin = this.minValidEpochByChild.get(childId) ?? 0;
    if (cleanEpoch > prevMin) {
      this.minValidEpochByChild.set(childId, cleanEpoch);
    }
    for (const active of [...this.inFlight]) {
      if (active.childId === childId && active.dataEpoch !== cleanEpoch) {
        active.ctrl.abort();
        this.inFlight.delete(active);
      }
    }
    let removed = 0;
    for (let i = this.entries.length - 1; i >= 0; i -= 1) {
      const item = this.entries[i];
      if (item && item.childId === childId && item.dataEpoch !== cleanEpoch) {
        this.entries.splice(i, 1);
        removed += 1;
      }
    }
    if (removed > 0) {
      this.notify();
    }
    return removed;
  }

  pruneExpired(nowMs: number = Date.now()): number {
    let removed = 0;
    for (let i = this.entries.length - 1; i >= 0; i -= 1) {
      const item = this.entries[i];
      if (item && nowMs - item.enqueuedAtMs >= this.ttlMs) {
        this.entries.splice(i, 1);
        removed += 1;
      }
    }
    if (removed > 0) {
      this.notify();
    }
    return removed;
  }

  private removeByDedupeKey(dedupeKey: string): boolean {
    const idx = this.entries.findIndex(item => item.dedupeKey === dedupeKey);
    if (idx === -1) return false;
    this.entries.splice(idx, 1);
    this.notify();
    return true;
  }

  private upsertEntry(params: {
    readonly dedupeKey: string;
    readonly childId: string;
    readonly dataEpoch: number;
    readonly payload: CompleteDailyTurnInputType;
    readonly nowMs: number;
  }): void {
    this.pruneExpired(params.nowMs);
    const existingIdx = this.entries.findIndex(item => item.dedupeKey === params.dedupeKey);
    if (existingIdx !== -1) {
      const prev = this.entries[existingIdx]!;
      const attempts = prev.attempts + 1;
      this.entries[existingIdx] = {
        ...prev,
        payload: params.payload,
        lastAttemptAtMs: params.nowMs,
        attempts,
        nextRetryAtMs: params.nowMs + computeMobilePendingTurnBackoffMs(attempts),
      };
      this.notify();
      return;
    }

    while (this.entries.length >= this.maxQueueSize) {
      this.entries.shift();
    }
    this.entries.push({
      dedupeKey: params.dedupeKey,
      childId: params.childId,
      dataEpoch: params.dataEpoch,
      payload: params.payload,
      enqueuedAtMs: params.nowMs,
      lastAttemptAtMs: params.nowMs,
      nextRetryAtMs: params.nowMs + computeMobilePendingTurnBackoffMs(1),
      attempts: 1,
    });
    this.notify();
  }

  private isTurnInvalidated(params: {
    readonly childId: string;
    readonly epoch: number;
    readonly hasExplicitEpoch: boolean;
    readonly snapClearAllGen: number;
    readonly snapChildGen: number;
    readonly snapMinEpoch: number;
  }): boolean {
    if (this.clearAllGen !== params.snapClearAllGen) return true;
    if ((this.childClearGen.get(params.childId) ?? 0) !== params.snapChildGen) return true;
    const liveMinEpoch = this.minValidEpochByChild.get(params.childId) ?? 0;
    if (liveMinEpoch !== params.snapMinEpoch && params.epoch < liveMinEpoch) return true;
    if (params.hasExplicitEpoch && params.epoch < liveMinEpoch) return true;
    return false;
  }

  private async sendTurnAttempt(params: {
    readonly api: MobileDailyTurnApi;
    readonly childId: string;
    readonly dataEpoch: number;
    readonly payload: CompleteDailyTurnInputType;
    readonly timeoutMs?: number;
  }): Promise<CompleteDailyTurnResponseType> {
    const effectiveTimeoutMs = Math.max(
      50,
      Math.trunc(params.timeoutMs ?? MOBILE_DAILY_TURN_ATTEMPT_TIMEOUT_MS),
    );
    const ctrl = new AbortController();
    const flightRecord = {
      childId: params.childId,
      dataEpoch: params.dataEpoch,
      ctrl,
    };
    this.inFlight.add(flightRecord);
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        ctrl.abort();
        reject(new Error('NETWORK_UNAVAILABLE'));
      }, effectiveTimeoutMs);
    });
    try {
      const raw = await Promise.race([
        params.api.request(
          `/children/${params.childId}/daily-turn`,
          'POST',
          params.payload,
          undefined,
          ctrl.signal,
        ),
        timeoutPromise,
      ]);
      return CompleteDailyTurnResponse.parse(raw);
    } catch (err) {
      if (timedOut) {
        throw new Error('NETWORK_UNAVAILABLE');
      }
      throw err;
    } finally {
      this.inFlight.delete(flightRecord);
      if (timer !== null) {
        clearTimeout(timer);
      }
    }
  }

  async submitOrEnqueue(params: MobileSubmitDailyTurnParams): Promise<MobileSubmitDailyTurnResult> {
    const startNow = typeof params.nowMs === 'number' ? params.nowMs : Date.now();
    const hasExplicitEpoch =
      typeof params.dataEpoch === 'number' && Number.isFinite(params.dataEpoch);
    const epoch = normalizeQueueDataEpoch(params.dataEpoch);

    this.pruneExpired(startNow);
    if (hasExplicitEpoch) {
      const liveMinEpoch = this.minValidEpochByChild.get(params.childId) ?? 0;
      if (epoch < liveMinEpoch) {
        return {
          status: 'DROPPED_TERMINAL',
          code: 'CONSENT_REQUIRED',
          pendingCount: 0,
        };
      }
      this.purgeStaleEpoch(params.childId, epoch);
    }

    const snapClearAllGen = this.clearAllGen;
    const snapChildGen = this.childClearGen.get(params.childId) ?? 0;
    const snapMinEpoch = this.minValidEpochByChild.get(params.childId) ?? 0;

    const idemKey =
      typeof params.payload.idempotencyKey === 'string' &&
      params.payload.idempotencyKey.trim().length > 0
        ? params.payload.idempotencyKey.trim()
        : `auto_${++this.autoKeySeq}`;
    const dedupeKey = `${params.childId}:${epoch}:${idemKey}`;

    try {
      const response = await this.sendTurnAttempt({
        api: params.api,
        childId: params.childId,
        dataEpoch: epoch,
        payload: params.payload,
        timeoutMs: params.timeoutMs,
      });
      if (
        this.isTurnInvalidated({
          childId: params.childId,
          epoch,
          hasExplicitEpoch,
          snapClearAllGen,
          snapChildGen,
          snapMinEpoch,
        })
      ) {
        this.removeByDedupeKey(dedupeKey);
        return {
          status: 'DROPPED_TERMINAL',
          code: 'CONSENT_REQUIRED',
          pendingCount: 0,
        };
      }
      this.removeByDedupeKey(dedupeKey);
      const remaining = this.getPendingCount(params.childId, hasExplicitEpoch ? epoch : undefined);
      if (remaining > 0) {
        void this.flush({
          api: params.api,
          childId: params.childId,
          dataEpoch: params.dataEpoch,
          force: true,
          nowMs: params.nowMs,
          timeoutMs: params.timeoutMs,
          onSynced: params.onBackgroundSynced,
        }).catch(() => undefined);
      }
      return {
        status: 'SYNCED',
        response,
        pendingCount: this.getPendingCount(params.childId, hasExplicitEpoch ? epoch : undefined),
      };
    } catch (err) {
      if (
        this.isTurnInvalidated({
          childId: params.childId,
          epoch,
          hasExplicitEpoch,
          snapClearAllGen,
          snapChildGen,
          snapMinEpoch,
        })
      ) {
        this.removeByDedupeKey(dedupeKey);
        return {
          status: 'DROPPED_TERMINAL',
          code: 'CONSENT_REQUIRED',
          pendingCount: 0,
        };
      }
      const failNow = typeof params.nowMs === 'number' ? params.nowMs : Date.now();
      const code = extractMobileDailyTurnErrorCode(err);
      if (MOBILE_TERMINAL_PURGE_ERROR_CODES.has(code)) {
        this.clearChild(params.childId);
        return {
          status: 'DROPPED_TERMINAL',
          code,
          pendingCount: 0,
        };
      }
      if (!isRetryableMobileDailyTurnError(err)) {
        this.removeByDedupeKey(dedupeKey);
        return {
          status: 'DROPPED_TERMINAL',
          code,
          pendingCount: this.getPendingCount(params.childId, hasExplicitEpoch ? epoch : undefined),
        };
      }
      this.upsertEntry({
        dedupeKey,
        childId: params.childId,
        dataEpoch: epoch,
        payload: params.payload,
        nowMs: failNow,
      });
      return {
        status: 'QUEUED',
        pendingCount: this.getPendingCount(params.childId, hasExplicitEpoch ? epoch : undefined),
        errorCode: code,
      };
    }
  }

  private notifyFlushSynced(
    response: CompleteDailyTurnResponseType,
    entry: MobilePendingDailyTurnEntry,
  ): void {
    for (const listener of [...this.activeFlushCallbacks]) {
      if (listener.childId && listener.childId !== entry.childId) continue;
      try {
        listener.onSynced?.(response, entry);
      } catch {
        // Isolate subscriber exceptions so flush continues cleanly
      }
    }
  }

  async flush(params: MobileFlushDailyTurnsParams): Promise<MobilePendingTurnFlushResult> {
    const initNow = typeof params.nowMs === 'number' ? params.nowMs : Date.now();
    const hasExplicitEpoch =
      typeof params.dataEpoch === 'number' && Number.isFinite(params.dataEpoch);
    const activeEpoch = normalizeQueueDataEpoch(params.dataEpoch);

    this.pruneExpired(initNow);
    if (params.childId && hasExplicitEpoch) {
      this.purgeStaleEpoch(params.childId, activeEpoch);
    }

    if (this.flushingPromise !== null) {
      if (params.onSynced) {
        this.activeFlushCallbacks.push({
          childId: params.childId,
          onSynced: params.onSynced,
        });
      }
      const needsFollowUp =
        (Boolean(params.force) && !this.activeFlushForce) ||
        (Boolean(this.activeFlushChildId) &&
          (!params.childId || params.childId !== this.activeFlushChildId));
      if (needsFollowUp) {
        const prev = this.pendingFollowUpFlush;
        const mergedChildId =
          prev === null
            ? params.childId && this.activeFlushChildId && params.childId !== this.activeFlushChildId
              ? undefined
              : params.childId
            : !prev.childId || !params.childId || prev.childId !== params.childId
              ? undefined
              : params.childId;
        this.pendingFollowUpFlush = {
          api: params.api,
          childId: mergedChildId,
          dataEpoch: mergedChildId ? params.dataEpoch ?? prev?.dataEpoch : undefined,
          force: Boolean(prev?.force || params.force),
          nowMs: params.nowMs ?? prev?.nowMs,
          timeoutMs: params.timeoutMs ?? prev?.timeoutMs,
        };
      }
      return this.flushingPromise;
    }

    this.activeFlushChildId = params.childId;
    this.activeFlushForce = Boolean(params.force);
    this.activeFlushCallbacks = params.onSynced
      ? [{ childId: params.childId, onSynced: params.onSynced }]
      : [];
    this.pendingFollowUpFlush = null;

    const runPromise = (async (): Promise<MobilePendingTurnFlushResult> => {
      let aggregate = await this.executeFlushLoop(params, hasExplicitEpoch, activeEpoch);
      while (this.pendingFollowUpFlush !== null) {
        const nextParams = this.pendingFollowUpFlush;
        this.pendingFollowUpFlush = null;
        this.activeFlushChildId = nextParams.childId;
        this.activeFlushForce = Boolean(nextParams.force);
        const nextHasEpoch =
          typeof nextParams.dataEpoch === 'number' && Number.isFinite(nextParams.dataEpoch);
        const nextEpoch = normalizeQueueDataEpoch(nextParams.dataEpoch);
        const nextRes = await this.executeFlushLoop(nextParams, nextHasEpoch, nextEpoch);
        aggregate = {
          syncedCount: aggregate.syncedCount + nextRes.syncedCount,
          remainingCount: nextRes.remainingCount,
          droppedCount: aggregate.droppedCount + nextRes.droppedCount,
          lastResponse: nextRes.lastResponse ?? aggregate.lastResponse,
          stoppedByBackoff: nextRes.stoppedByBackoff,
          lastErrorCode: nextRes.lastErrorCode ?? aggregate.lastErrorCode,
        };
      }
      return aggregate;
    })();

    const tracked = runPromise.finally(() => {
      if (this.flushingPromise === tracked) {
        this.flushingPromise = null;
        this.activeFlushChildId = undefined;
        this.activeFlushForce = false;
        this.activeFlushCallbacks = [];
        this.pendingFollowUpFlush = null;
      }
    });
    this.flushingPromise = tracked;
    return tracked;
  }

  private async executeFlushLoop(
    params: MobileFlushDailyTurnsParams,
    hasExplicitEpoch: boolean,
    activeEpoch: number,
  ): Promise<MobilePendingTurnFlushResult> {
    let syncedCount = 0;
    let droppedCount = 0;
    let lastResponse: CompleteDailyTurnResponseType | null = null;
    let stoppedByBackoff = false;
    let lastErrorCode: string | null = null;

    while (true) {
      const stepNow = typeof params.nowMs === 'number' ? params.nowMs : Date.now();
      this.pruneExpired(stepNow);
      if (params.childId && hasExplicitEpoch) {
        this.purgeStaleEpoch(params.childId, activeEpoch);
      }

      const head = this.entries.find(
        item => !params.childId || item.childId === params.childId,
      );
      if (!head) {
        break;
      }

      if (!params.force && syncedCount === 0 && stepNow < head.nextRetryAtMs) {
        stoppedByBackoff = true;
        break;
      }

      const snapClearAllGen = this.clearAllGen;
      const snapChildGen = this.childClearGen.get(head.childId) ?? 0;
      const snapMinEpoch = this.minValidEpochByChild.get(head.childId) ?? 0;

      try {
        const response = await this.sendTurnAttempt({
          api: params.api,
          childId: head.childId,
          dataEpoch: head.dataEpoch,
          payload: head.payload,
          timeoutMs: params.timeoutMs,
        });
        if (
          this.isTurnInvalidated({
            childId: head.childId,
            epoch: head.dataEpoch,
            hasExplicitEpoch: true,
            snapClearAllGen,
            snapChildGen,
            snapMinEpoch,
          })
        ) {
          this.removeByDedupeKey(head.dedupeKey);
          continue;
        }
        const liveIdx = this.entries.findIndex(
          item => item.dedupeKey === head.dedupeKey && item.dataEpoch === head.dataEpoch,
        );
        if (liveIdx !== -1) {
          this.entries.splice(liveIdx, 1);
          this.notify();
          syncedCount += 1;
          lastResponse = response;
          this.notifyFlushSynced(response, head);
        }
      } catch (err) {
        if (
          this.isTurnInvalidated({
            childId: head.childId,
            epoch: head.dataEpoch,
            hasExplicitEpoch: true,
            snapClearAllGen,
            snapChildGen,
            snapMinEpoch,
          })
        ) {
          this.removeByDedupeKey(head.dedupeKey);
          continue;
        }
        const failNow = typeof params.nowMs === 'number' ? params.nowMs : Date.now();
        const code = extractMobileDailyTurnErrorCode(err);
        lastErrorCode = code;

        if (MOBILE_TERMINAL_PURGE_ERROR_CODES.has(code)) {
          droppedCount += this.clearChild(head.childId);
          if (params.childId) {
            break;
          }
          continue;
        }

        if (!isRetryableMobileDailyTurnError(err)) {
          if (this.removeByDedupeKey(head.dedupeKey)) {
            droppedCount += 1;
          }
          continue;
        }

        const liveIdx = this.entries.findIndex(
          item => item.dedupeKey === head.dedupeKey && item.dataEpoch === head.dataEpoch,
        );
        if (liveIdx !== -1) {
          const currentEntry = this.entries[liveIdx]!;
          const nextAttempts = currentEntry.attempts + 1;
          this.entries[liveIdx] = {
            ...currentEntry,
            attempts: nextAttempts,
            lastAttemptAtMs: failNow,
            nextRetryAtMs: failNow + computeMobilePendingTurnBackoffMs(nextAttempts),
          };
          this.notify();
        }
        stoppedByBackoff = true;
        break;
      }
    }

    return {
      syncedCount,
      remainingCount: this.getPendingCount(
        params.childId,
        hasExplicitEpoch ? activeEpoch : undefined,
      ),
      droppedCount,
      lastResponse,
      stoppedByBackoff,
      lastErrorCode,
    };
  }
}

export const sharedMobilePendingTurnQueue = new MobilePendingDailyTurnQueue();

export const MOBILE_DAILY_VOICE_MAX_DURATION_MS = 14_000;

export type MobileDailyRecordingTarget = 'LESSON' | 'REPAIR' | 'WORD_RAIN' | 'NON_LA_JUMP';

export function shouldAutoStopMobileDailyRecording(
  elapsedMs: number,
  maxDurationMs: number = MOBILE_DAILY_VOICE_MAX_DURATION_MS,
): boolean {
  const safeMax = Number.isFinite(maxDurationMs) && maxDurationMs > 0 ? maxDurationMs : MOBILE_DAILY_VOICE_MAX_DURATION_MS;
  return Number.isFinite(elapsedMs) && elapsedMs >= safeMax;
}

export function isUnexpectedMobileRecorderHalt(
  status: { readonly hasError?: boolean | null; readonly isFinished?: boolean | null } | null | undefined,
  activeTarget: MobileDailyRecordingTarget | null,
  isStoppingIntentionally: boolean,
): boolean {
  if (!activeTarget || isStoppingIntentionally || !status) {
    return false;
  }
  return Boolean(status.hasError || status.isFinished);
}
