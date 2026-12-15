import {
  CANONICAL_PHONEME_GROUPS_10,
  CompleteDailyTurnInput,
  UpdateChildProfileInput,
  deriveCodaMinimalFoil,
  deriveLnMinimalFoil,
  normalizeVietnameseText,
  type CompleteDailyTurnInputType,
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
  ETHNIC_MINORITY: 'Tăng cường Tiếng Việt (dân tộc thiểu số)',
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
