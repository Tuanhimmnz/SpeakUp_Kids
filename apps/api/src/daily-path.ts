import { createHash, randomUUID } from 'node:crypto';
import {
  CANONICAL_PHONEME_GROUPS_10,
  CompleteDailyTurnInput,
  CompleteDailyTurnResponse,
  DEFAULT_ARTICULATORY_CUES_BY_PAIR,
  DailyPathExerciseItem,
  DailyPathResponse,
  DailyPathTurn,
  DailyPathUnit,
  DailyStreakSummary,
  EthnicMinorityBreakdown,
  LearnerProfile,
  analyzeVietnameseSyllable,
  analyzeVietnameseText,
  canonicalizePublicAssetPath,
  canonicalizeVietnameseTextOrthography,
  deriveCodaMinimalFoil,
  deriveLnMinimalFoil,
  detectPhonologicalPairGroup,
  normalizeVietnameseText,
  type AgeBandType,
  type CompleteDailyTurnInputType,
  type CompleteDailyTurnResponseType,
  type DailyMasteryLevelType,
  type DailyPathExerciseItemType,
  type DailyPathResponseType,
  type DailyPathTurnType,
  type DailyPathUnitType,
  type DailyStreakSummaryType,
  type DailyTurnKindType,
  type DailyTurnSourceBucketType,
  type EthnicMinorityBreakdownType,
  type LearnerProfileType,
  type PhonemeContrastGroup10Type,
} from '@speakup/contracts';
import { derivePhonologicalMinimalFoil10Group } from './ln-contrast-fusion.js';
import { matchesExercisePhonemeGroup10 } from './progress.js';
import {
  clampLeitnerBox,
  computeNextLeitnerState,
  upsertChildReviewItem,
  type ReviewItemDbDelegate,
  type ReviewItemRowLike,
} from './review.js';

const DAY_MS = 86_400_000;
const LESSON_TURN_COUNT = 8;

export function normalizeLearnerProfile(raw: unknown): LearnerProfileType {
  const parsed = LearnerProfile.safeParse(raw);
  return parsed.success ? parsed.data : 'NORTH_STANDARD';
}

export function normalizeDailyGoalMinutes(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 5;
  return Math.min(30, Math.max(3, Math.trunc(raw)));
}

export function formatVnDay(date: Date = new Date(), timeZone = 'Asia/Ho_Chi_Minh'): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function parseUtcDayDate(dayStr: string): Date {
  return new Date(`${dayStr}T00:00:00.000Z`);
}

export function formatUtcDayDate(val: Date | string | null | undefined): string | null {
  if (!val) return null;
  if (typeof val === 'string') {
    const m = /^(\d{4}-\d{2}-\d{2})/.exec(val.trim());
    if (m) return m[1]!;
    const parsed = new Date(val);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
    return null;
  }
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString().slice(0, 10);
  }
  return null;
}

export function diffCalendarDays(fromDayStr: string, toDayStr: string): number {
  const fromMs = parseUtcDayDate(fromDayStr).getTime();
  const toMs = parseUtcDayDate(toDayStr).getTime();
  return Math.round((toMs - fromMs) / DAY_MS);
}

export function getIsoYearWeek(dayStr: string): string {
  const d = parseUtcDayDate(dayStr);
  const dayNum = d.getUTCDay() || 7; // Mon=1 .. Sun=7
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / DAY_MS + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function replenishWeeklyStreakFreeze(params: {
  streakFreezes: number;
  lastStreakDate: string | null;
  todayDayStr: string;
}): number {
  const current = Math.max(0, Math.trunc(params.streakFreezes));
  if (!params.lastStreakDate) return Math.max(1, current);
  if (getIsoYearWeek(params.lastStreakDate) !== getIsoYearWeek(params.todayDayStr)) {
    return Math.max(1, current);
  }
  return current;
}

export interface HumaneStreakTransitionResult {
  readonly streakDays: number;
  readonly streakFreezes: number;
  readonly lastStreakDate: string;
  readonly freezeConsumed: boolean;
}

/**
 * Humane Child Streak transition when `goalMet` is reached for `todayDayStr`:
 * - `lastStreakDate === todayDayStr`: idempotent (no double increment).
 * - `lastStreakDate === yesterday` (`diff === 1`): `streakDays += 1`.
 * - `lastStreakDate === 2 days ago` (`diff === 2`, 1 missed day) AND `availableFreezes >= 1`:
 *   consumes 1 `streakFreeze` and preserves/increments `streakDays += 1`.
 * - New ISO week replenishes `streakFreezes` back to `1` (1 forgiven rest day per week).
 * - Zero punitive hearts/lives, zero leaderboards.
 */
export function evaluateHumaneStreakOnGoalMet(params: {
  currentStreakDays: number;
  currentStreakFreezes: number;
  lastStreakDate: string | null;
  todayDayStr: string;
}): HumaneStreakTransitionResult {
  const curStreak = Math.max(0, Math.trunc(params.currentStreakDays));
  const curFreezes = Math.max(0, Math.trunc(params.currentStreakFreezes));

  if (!params.lastStreakDate) {
    return {
      streakDays: 1,
      streakFreezes: Math.max(1, curFreezes),
      lastStreakDate: params.todayDayStr,
      freezeConsumed: false,
    };
  }

  const diff = diffCalendarDays(params.lastStreakDate, params.todayDayStr);
  if (diff <= 0) {
    return {
      streakDays: Math.max(1, curStreak),
      streakFreezes: curFreezes,
      lastStreakDate: params.lastStreakDate,
      freezeConsumed: false,
    };
  }

  const availableFreezes = replenishWeeklyStreakFreeze({
    streakFreezes: curFreezes,
    lastStreakDate: params.lastStreakDate,
    todayDayStr: params.todayDayStr,
  });

  if (diff === 1) {
    return {
      streakDays: curStreak + 1,
      streakFreezes: availableFreezes,
      lastStreakDate: params.todayDayStr,
      freezeConsumed: false,
    };
  }

  if (diff === 2 && availableFreezes >= 1) {
    return {
      streakDays: Math.max(1, curStreak) + 1,
      streakFreezes: availableFreezes - 1,
      lastStreakDate: params.todayDayStr,
      freezeConsumed: true,
    };
  }

  return {
    streakDays: 1,
    streakFreezes: diff === 2 ? 0 : availableFreezes,
    lastStreakDate: params.todayDayStr,
    freezeConsumed: false,
  };
}

export function resolveDisplayedStreakState(params: {
  streakDays: number;
  streakFreezes: number;
  lastStreakDate: string | null;
  todayDayStr: string;
  recentGoalDays?: readonly string[];
}): {
  streakDays: number;
  streakFreezes: number;
  freezeUsedRecently: boolean;
} {
  const curStreak = Math.max(0, Math.trunc(params.streakDays));
  const curFreezes = Math.max(0, Math.trunc(params.streakFreezes));
  const availableFreezes = replenishWeeklyStreakFreeze({
    streakFreezes: curFreezes,
    lastStreakDate: params.lastStreakDate,
    todayDayStr: params.todayDayStr,
  });

  let effectiveStreak = 0;
  if (params.lastStreakDate) {
    const diff = diffCalendarDays(params.lastStreakDate, params.todayDayStr);
    if (diff <= 1 || (diff === 2 && availableFreezes >= 1)) {
      effectiveStreak = curStreak;
    }
  }

  let freezeUsedRecently = false;
  if (
    params.lastStreakDate &&
    getIsoYearWeek(params.lastStreakDate) === getIsoYearWeek(params.todayDayStr) &&
    curFreezes === 0 &&
    curStreak >= 2
  ) {
    freezeUsedRecently = true;
  }
  const recentGoalDaySet = new Set<string>(params.recentGoalDays ?? []);
  if (params.lastStreakDate && curStreak >= 1) {
    recentGoalDaySet.add(params.lastStreakDate);
  }
  if (!freezeUsedRecently && recentGoalDaySet.size >= 2) {
    const sorted = [...recentGoalDaySet].sort();
    for (let i = 1; i < sorted.length; i += 1) {
      const gap = diffCalendarDays(sorted[i - 1]!, sorted[i]!);
      const recency = diffCalendarDays(sorted[i]!, params.todayDayStr);
      if (gap === 2 && recency >= 0 && recency <= 7) {
        freezeUsedRecently = true;
        break;
      }
    }
  }

  return {
    streakDays: effectiveStreak,
    streakFreezes: availableFreezes,
    freezeUsedRecently,
  };
}

// ============================================================================
// Skill Tree Units (NORTH_STANDARD vs ETHNIC_MINORITY)
// ============================================================================

export type SkillUnitKind = 'ln' | 'sx' | 'trch' | 'final_coda' | 'tone_hoinga' | 'tone_all6';

export const ALL_SKILL_UNIT_KINDS: readonly SkillUnitKind[] = [
  'ln',
  'sx',
  'trch',
  'final_coda',
  'tone_hoinga',
  'tone_all6',
];

interface SkillUnitSpec {
  readonly unitId: string;
  readonly pairGroup: string;
  readonly title: string;
  readonly subtitle: string;
  readonly kind: SkillUnitKind;
  readonly lessonsTotal: number;
}

export const NORTH_STANDARD_UNIT_SPECS: readonly SkillUnitSpec[] = [
  {
    unitId: 'unit-north-1-ln',
    pairGroup: 'l/n',
    title: 'Đầu lưỡi L & N',
    subtitle: 'Bật nhẹ đầu lưỡi cho tiếng L và ngân êm qua mũi cho tiếng N',
    kind: 'ln',
    lessonsTotal: 5,
  },
  {
    unitId: 'unit-north-2-sx',
    pairGroup: 's/x',
    title: 'Gió nhẹ S & X',
    subtitle: 'Cảm nhận luồng hơi cong lưỡi S và mỉm môi nhẹ X',
    kind: 'sx',
    lessonsTotal: 5,
  },
  {
    unitId: 'unit-north-3-trch',
    pairGroup: 'tr/ch',
    title: 'Uốn lưỡi TR & CH',
    subtitle: 'Tập uốn đầu lưỡi TR đối chiếu mặt lưỡi êm CH',
    kind: 'trch',
    lessonsTotal: 5,
  },
  {
    unitId: 'unit-north-4-coda',
    pairGroup: 'n/ng,t/c,m/p',
    title: 'Âm cuối khép gọn',
    subtitle: 'Giữ trọn nhịp khép âm cuối -n/-ng, -t/-c, -m/-p',
    kind: 'final_coda',
    lessonsTotal: 5,
  },
  {
    unitId: 'unit-north-5-tone',
    pairGroup: 'hỏi/ngã',
    title: 'Dấu thanh trầm bổng',
    subtitle: 'Luyện đường lượn cao độ thanh hỏi và thanh ngã',
    kind: 'tone_hoinga',
    lessonsTotal: 5,
  },
];

export const ETHNIC_MINORITY_UNIT_SPECS: readonly SkillUnitSpec[] = [
  {
    unitId: 'unit-ethnic-1-tones',
    pairGroup: 'tone',
    title: '6 Thanh điệu tiếng Việt',
    subtitle: 'Nghe chọn chậm rãi và giữ rõ đường nét 6 dấu thanh tiếng Việt',
    kind: 'tone_all6',
    lessonsTotal: 5,
  },
  {
    unitId: 'unit-ethnic-2-coda',
    pairGroup: 'final_coda',
    title: 'Âm cuối -p, -t, -c, -ng, -nh',
    subtitle: 'Lắng nghe và khép gọn âm cuối không bị rơi cuối từ',
    kind: 'final_coda',
    lessonsTotal: 5,
  },
  {
    unitId: 'unit-ethnic-3-ln',
    pairGroup: 'l/n',
    title: 'Đầu lưỡi L & N',
    subtitle: 'Nghe chọn trước rồi bật rõ đầu lưỡi L, ngân mũi N',
    kind: 'ln',
    lessonsTotal: 5,
  },
  {
    unitId: 'unit-ethnic-4-sx',
    pairGroup: 's/x',
    title: 'Gió nhẹ S & X',
    subtitle: 'Nghe chọn trước rồi thổi hơi nhẹ cho S và X',
    kind: 'sx',
    lessonsTotal: 5,
  },
  {
    unitId: 'unit-ethnic-5-trch',
    pairGroup: 'tr/ch',
    title: 'Uốn lưỡi TR & CH',
    subtitle: 'Nghe chọn trước rồi uốn lưỡi TR và hạ mặt lưỡi CH',
    kind: 'trch',
    lessonsTotal: 5,
  },
];

export interface PrecomputedExerciseTraits {
  readonly unitKinds: ReadonlySet<SkillUnitKind>;
  readonly phonemeGroups10: ReadonlySet<PhonemeContrastGroup10Type>;
  readonly isToneFocused: boolean;
  readonly isFinalCodaFocused: boolean;
  readonly hasMarkedTone: boolean;
  readonly normTargetLower: string;
  readonly canonicalTargetLower: string;
}

export interface CatalogExerciseCandidate {
  id: string;
  slug?: string | null;
  title: string;
  targetText: string;
  acceptedAnswers?: unknown;
  contentUnit: string;
  interactionMode: string;
  modelAudio: string | null;
  promptImage: string | null;
  phonologicalPair?: string | null;
  minimalPairText?: string | null;
  minimalPairAudio?: string | null;
  minimalPairImage?: string | null;
  tones?: string[] | null;
  articulatoryCue?: unknown;
  precomputed?: PrecomputedExerciseTraits;
}

const CONSONANT_CODA_RHYME_RE = /^([aăâeêioôơuưy]{1,3})(ch|ng|nh|c|m|n|p|t)$/u;

export function hasConsonantCodaInPhrase(text: string): boolean {
  const analysis = analyzeVietnameseText(text);
  if (!analysis.valid) return false;
  return analysis.syllables.some(syl => CONSONANT_CODA_RHYME_RE.test(syl.rhyme));
}

export function hasMarkedToneInPhrase(text: string): boolean {
  const analysis = analyzeVietnameseText(text);
  if (!analysis.valid) return false;
  return analysis.tones.some(t => t !== 'ngang');
}

export function isToneFocusedExercise(ex: {
  targetText: string;
  phonologicalPair?: string | null;
  minimalPairText?: string | null;
}): boolean {
  const explicit = (ex.phonologicalPair ?? '').trim().toLowerCase();
  if (explicit === 'hỏi/ngã' || explicit === 'tone' || explicit === 'tones-6') return true;
  if (matchesExercisePhonemeGroup10(ex, 'hỏi/ngã')) return true;
  if (ex.minimalPairText) {
    const a = analyzeVietnameseText(ex.targetText);
    const b = analyzeVietnameseText(ex.minimalPairText);
    if (
      a.valid &&
      b.valid &&
      a.syllables.length === b.syllables.length &&
      a.syllables.some(
        (sa, idx) =>
          sa.initial === b.syllables[idx]!.initial &&
          sa.rhyme === b.syllables[idx]!.rhyme &&
          sa.tone !== b.syllables[idx]!.tone,
      )
    ) {
      return true;
    }
  }
  return false;
}

export function isFinalConsonantFocusedExercise(ex: {
  targetText: string;
  phonologicalPair?: string | null;
  minimalPairText?: string | null;
}): boolean {
  const explicit = (ex.phonologicalPair ?? '').trim().toLowerCase();
  if (
    explicit === 'n/ng' ||
    explicit === 't/c' ||
    explicit === 'm/p' ||
    explicit === 'final_coda'
  ) {
    return true;
  }
  if (
    matchesExercisePhonemeGroup10(ex, 'n/ng') ||
    matchesExercisePhonemeGroup10(ex, 't/c') ||
    matchesExercisePhonemeGroup10(ex, 'm/p')
  ) {
    return true;
  }
  return hasConsonantCodaInPhrase(ex.targetText);
}

function matchesUnitKind(ex: CatalogExerciseCandidate, kind: SkillUnitKind): boolean {
  if (ex.precomputed) {
    return ex.precomputed.unitKinds.has(kind);
  }
  switch (kind) {
    case 'ln':
      return matchesExercisePhonemeGroup10(ex, 'l/n');
    case 'sx':
      return matchesExercisePhonemeGroup10(ex, 's/x');
    case 'trch':
      return matchesExercisePhonemeGroup10(ex, 'tr/ch');
    case 'final_coda':
      return isFinalConsonantFocusedExercise(ex);
    case 'tone_hoinga':
      return isToneFocusedExercise(ex);
    case 'tone_all6':
      return isToneFocusedExercise(ex) || hasMarkedToneInPhrase(ex.targetText);
  }
}

export function precomputeExerciseTraits(
  ex: Pick<CatalogExerciseCandidate, 'targetText' | 'phonologicalPair' | 'minimalPairText'>,
): PrecomputedExerciseTraits {
  const phonemeGroups10 = new Set<PhonemeContrastGroup10Type>();
  for (const grp of CANONICAL_PHONEME_GROUPS_10) {
    if (matchesExercisePhonemeGroup10(ex, grp)) {
      phonemeGroups10.add(grp);
    }
  }
  const toneFocused = isToneFocusedExercise(ex);
  const markedTone = hasMarkedToneInPhrase(ex.targetText);
  const finalCodaFocused =
    phonemeGroups10.has('n/ng') ||
    phonemeGroups10.has('t/c') ||
    phonemeGroups10.has('m/p') ||
    (ex.phonologicalPair ?? '').trim().toLowerCase() === 'final_coda' ||
    hasConsonantCodaInPhrase(ex.targetText);

  const unitKinds = new Set<SkillUnitKind>();
  if (phonemeGroups10.has('l/n')) unitKinds.add('ln');
  if (phonemeGroups10.has('s/x')) unitKinds.add('sx');
  if (phonemeGroups10.has('tr/ch')) unitKinds.add('trch');
  if (finalCodaFocused) unitKinds.add('final_coda');
  if (toneFocused) unitKinds.add('tone_hoinga');
  if (toneFocused || markedTone) unitKinds.add('tone_all6');

  const normTargetLower = normalizeVietnameseText(ex.targetText).toLocaleLowerCase('vi-VN');
  const canonicalTargetLower = normTargetLower
    ? canonicalizeVietnameseTextOrthography(normTargetLower)
    : '';

  return {
    unitKinds,
    phonemeGroups10,
    isToneFocused: toneFocused,
    isFinalCodaFocused: finalCodaFocused,
    hasMarkedTone: markedTone,
    normTargetLower,
    canonicalTargetLower,
  };
}

function computeDomainMastery(stats: {
  evaluatedCount: number;
  steadyCount: number;
  confusedCount: number;
}): DailyMasteryLevelType {
  if (stats.evaluatedCount <= 0) return 'UNEXPLORED';
  if (stats.confusedCount > stats.steadyCount && stats.confusedCount >= 1) {
    return 'NEEDS_REVIEW';
  }
  if (
    stats.steadyCount >= 3 ||
    (stats.steadyCount >= 2 && stats.confusedCount === 0 && stats.steadyCount >= stats.evaluatedCount)
  ) {
    return 'STEADY';
  }
  return 'GROWING';
}

export function buildEthnicMinorityBreakdown(params: {
  exercisesById: ReadonlyMap<string, CatalogExerciseCandidate>;
  reviewItems: readonly ReviewItemRowLike[];
}): EthnicMinorityBreakdownType {
  let toneEvaluated = 0;
  let toneSteady = 0;
  let toneConfused = 0;

  let codaEvaluated = 0;
  let codaSteady = 0;
  let codaConfused = 0;

  for (const item of params.reviewItems) {
    const ex =
      params.exercisesById.get(item.exerciseId) ??
      (item.exercise
        ? {
            id: item.exercise.id,
            title: item.exercise.targetText,
            targetText: item.exercise.targetText,
            contentUnit: 'WORD',
            interactionMode: 'LISTEN_REPEAT',
            modelAudio: null,
            promptImage: null,
            phonologicalPair: item.exercise.phonologicalPair ?? null,
            minimalPairText: item.exercise.minimalPairText ?? null,
          }
        : null);
    if (!ex) continue;

    const explicitPair = (ex.phonologicalPair ?? '').trim().toLowerCase();
    const explicitCoda =
      explicitPair === 'n/ng' ||
      explicitPair === 't/c' ||
      explicitPair === 'm/p' ||
      explicitPair === 'final_coda';
    const explicitTone =
      explicitPair === 'hỏi/ngã' || explicitPair === 'tone' || explicitPair === 'tones-6';

    const countsAsTone =
      explicitTone ||
      (!explicitCoda &&
        (ex.precomputed
          ? ex.precomputed.isToneFocused || ex.precomputed.hasMarkedTone
          : isToneFocusedExercise(ex) || hasMarkedToneInPhrase(ex.targetText)));
    const countsAsCoda =
      explicitCoda ||
      (!explicitTone &&
        (ex.precomputed
          ? ex.precomputed.isFinalCodaFocused
          : isFinalConsonantFocusedExercise(ex)));

    const box = clampLeitnerBox(item.box);
    const isSteady = box >= 3 && item.lastVerdict !== 'CONFUSED';
    const isConfused = item.lastVerdict === 'CONFUSED' || (box === 1 && item.reviewCount >= 2 && item.lastVerdict !== 'CORRECT');

    if (countsAsTone) {
      toneEvaluated += 1;
      if (isSteady) toneSteady += 1;
      if (isConfused) toneConfused += 1;
    }
    if (countsAsCoda) {
      codaEvaluated += 1;
      if (isSteady) codaSteady += 1;
      if (isConfused) codaConfused += 1;
    }
  }

  return EthnicMinorityBreakdown.parse({
    toneMastery: computeDomainMastery({
      evaluatedCount: toneEvaluated,
      steadyCount: toneSteady,
      confusedCount: toneConfused,
    }),
    finalConsonantMastery: computeDomainMastery({
      evaluatedCount: codaEvaluated,
      steadyCount: codaSteady,
      confusedCount: codaConfused,
    }),
    toneSteadyCount: toneSteady,
    finalConsonantSteadyCount: codaSteady,
    toneEvaluatedCount: toneEvaluated,
    finalConsonantEvaluatedCount: codaEvaluated,
  });
}

function mapFocusGroupToUnitKinds(rawGroup: string): SkillUnitKind[] {
  const g = rawGroup.trim().toLowerCase();
  if (!g) return [];
  if (g === 'l/n' || g === 'l_n') return ['ln'];
  if (g === 's/x' || g === 's_x') return ['sx'];
  if (g === 'tr/ch' || g === 'tr_ch') return ['trch'];
  if (
    g === 'n/ng' ||
    g === 't/c' ||
    g === 'm/p' ||
    g === 'final_coda' ||
    g === 'n/ng,t/c,m/p' ||
    g === 'âm cuối'
  ) {
    return ['final_coda'];
  }
  if (g === 'hỏi/ngã' || g === 'tone' || g === 'tones-6' || g === 'thanh điệu') {
    return ['tone_hoinga', 'tone_all6'];
  }
  return [];
}

export function normalizeFocusPhonemePairs(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const cleaned = item.trim();
    if (!cleaned || cleaned.length > 32) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= 8) break;
  }
  return out;
}

function isUntouchedDefaultFocusPairs(pairs: readonly string[]): boolean {
  if (pairs.length === 0) return true;
  if (pairs.length === 1 && pairs[0]!.toLowerCase() === 'l/n') return true;
  if (
    pairs.length === 2 &&
    pairs[0]!.toLowerCase() === 'l/n' &&
    pairs[1]!.toLowerCase() === 'tr/ch'
  ) {
    return true;
  }
  return false;
}

export function buildSkillTreeUnits(params: {
  learnerProfile: LearnerProfileType;
  catalog: readonly CatalogExerciseCandidate[];
  reviewItems: readonly ReviewItemRowLike[];
  requestedUnitId?: string | null;
  focusPhonemePairs?: readonly string[] | null;
}): { units: DailyPathUnitType[]; activeSpec: SkillUnitSpec; focusedOnRequestedUnit: boolean } {
  const specs =
    params.learnerProfile === 'ETHNIC_MINORITY'
      ? ETHNIC_MINORITY_UNIT_SPECS
      : NORTH_STANDARD_UNIT_SPECS;

  const cleanFocusPairs = normalizeFocusPhonemePairs(params.focusPhonemePairs);
  const applyFocusUnitPin =
    cleanFocusPairs.length > 0 &&
    (params.learnerProfile !== 'ETHNIC_MINORITY' || !isUntouchedDefaultFocusPairs(cleanFocusPairs));
  const pinnedKindPriority: SkillUnitKind[] = [];
  if (applyFocusUnitPin) {
    for (const grp of cleanFocusPairs) {
      for (const k of mapFocusGroupToUnitKinds(grp)) {
        if (!pinnedKindPriority.includes(k)) pinnedKindPriority.push(k);
      }
    }
  }
  const primaryPinnedKind = pinnedKindPriority[0] ?? null;

  const reviewByExerciseId = new Map<string, ReviewItemRowLike>();
  for (const r of params.reviewItems) {
    reviewByExerciseId.set(r.exerciseId, r);
  }

  const rawUnits: Array<{ spec: SkillUnitSpec; masteryLevel: DailyMasteryLevelType; lessonsCompleted: number }> = [];

  for (const spec of specs) {
    const unitExercises = params.catalog.filter(ex => matchesUnitKind(ex, spec.kind));
    let evaluatedCount = 0;
    let steadyCount = 0;
    let confusedCount = 0;
    let progressedItems = 0;

    for (const ex of unitExercises) {
      const rev = reviewByExerciseId.get(ex.id);
      if (!rev) continue;
      evaluatedCount += 1;
      const box = clampLeitnerBox(rev.box);
      if (box >= 2) progressedItems += 1;
      if (box >= 3 && rev.lastVerdict !== 'CONFUSED') steadyCount += 1;
      if (rev.lastVerdict === 'CONFUSED') confusedCount += 1;
    }

    const masteryLevel = computeDomainMastery({
      evaluatedCount,
      steadyCount,
      confusedCount,
    });
    const lessonsCompleted = Math.min(
      spec.lessonsTotal,
      masteryLevel === 'STEADY'
        ? spec.lessonsTotal
        : Math.floor(progressedItems / 2) + (evaluatedCount >= 4 && progressedItems === 0 ? 1 : 0),
    );
    rawUnits.push({ spec, masteryLevel, lessonsCompleted });
  }

  const units: DailyPathUnitType[] = rawUnits.map((entry, idx) => {
    const prev = idx > 0 ? rawUnits[idx - 1] : null;
    const isParentPinnedUnit =
      (primaryPinnedKind !== null && entry.spec.kind === primaryPinnedKind) ||
      (applyFocusUnitPin &&
        !isUntouchedDefaultFocusPairs(cleanFocusPairs) &&
        pinnedKindPriority.includes(entry.spec.kind));
    const unlocked =
      idx === 0 ||
      isParentPinnedUnit ||
      entry.masteryLevel !== 'UNEXPLORED' ||
      Boolean(prev && (prev.lessonsCompleted >= 1 || prev.masteryLevel === 'GROWING' || prev.masteryLevel === 'STEADY'));
    return DailyPathUnit.parse({
      unitId: entry.spec.unitId,
      pairGroup: entry.spec.pairGroup,
      title: entry.spec.title,
      subtitle: entry.spec.subtitle,
      lessonsTotal: entry.spec.lessonsTotal,
      lessonsCompleted: entry.lessonsCompleted,
      masteryLevel: entry.masteryLevel,
      unlocked,
    });
  });

  const cleanReqUnitId = params.requestedUnitId?.trim() ?? '';
  if (cleanReqUnitId) {
    const requestedIdx = units.findIndex(u => u.unitId === cleanReqUnitId && u.unlocked);
    if (requestedIdx >= 0 && specs[requestedIdx]) {
      return {
        units,
        activeSpec: specs[requestedIdx]!,
        focusedOnRequestedUnit: true,
      };
    }
  }

  if (pinnedKindPriority.length > 0) {
    for (const pinnedKind of pinnedKindPriority) {
      const pinnedIdx = specs.findIndex(
        (sp, idx) =>
          sp.kind === pinnedKind &&
          Boolean(units[idx]?.unlocked) &&
          units[idx]?.masteryLevel !== 'STEADY',
      );
      if (pinnedIdx >= 0) {
        return {
          units,
          activeSpec: specs[pinnedIdx]!,
          focusedOnRequestedUnit: false,
        };
      }
    }
    for (const pinnedKind of pinnedKindPriority) {
      const anyPinnedIdx = specs.findIndex(
        (sp, idx) => sp.kind === pinnedKind && Boolean(units[idx]?.unlocked),
      );
      if (anyPinnedIdx >= 0 && !isUntouchedDefaultFocusPairs(cleanFocusPairs)) {
        return {
          units,
          activeSpec: specs[anyPinnedIdx]!,
          focusedOnRequestedUnit: false,
        };
      }
    }
  }

  const activeIdx = units.findIndex(u => u.unlocked && u.masteryLevel !== 'STEADY');
  const chosenIdx = activeIdx >= 0 ? activeIdx : 0;
  return {
    units,
    activeSpec: specs[chosenIdx]!,
    focusedOnRequestedUnit: false,
  };
}

function deterministicOrderKey(seed: string, id: string): string {
  return createHash('sha256').update(`${seed}:${id}`, 'utf8').digest('hex').slice(0, 16);
}

function matchesConfusedGroupKey(ex: CatalogExerciseCandidate, rawGroup: string): boolean {
  const g = rawGroup.trim().toLowerCase();
  if (!g) return false;
  const pre = ex.precomputed;
  if (g === 'final_coda' || g === 'âm cuối') {
    return pre ? pre.isFinalCodaFocused : isFinalConsonantFocusedExercise(ex);
  }
  if (g === 'tone' || g === 'thanh điệu' || g === 'tones-6') {
    return pre
      ? pre.isToneFocused || pre.hasMarkedTone
      : isToneFocusedExercise(ex) || hasMarkedToneInPhrase(ex.targetText);
  }
  if (g === 'l_n') {
    return pre ? pre.phonemeGroups10.has('l/n') : matchesExercisePhonemeGroup10(ex, 'l/n');
  }
  if (g === 's_x') {
    return pre ? pre.phonemeGroups10.has('s/x') : matchesExercisePhonemeGroup10(ex, 's/x');
  }
  if (g === 'tr_ch') {
    return pre ? pre.phonemeGroups10.has('tr/ch') : matchesExercisePhonemeGroup10(ex, 'tr/ch');
  }
  if ((CANONICAL_PHONEME_GROUPS_10 as readonly string[]).includes(g)) {
    const canonGrp = g as PhonemeContrastGroup10Type;
    return pre ? pre.phonemeGroups10.has(canonGrp) : matchesExercisePhonemeGroup10(ex, canonGrp);
  }
  return (ex.phonologicalPair ?? '').trim().toLowerCase() === g;
}

export function detectMostConfusedPhonemeGroup(params: {
  reviewItems: readonly ReviewItemRowLike[];
  exercisesById: ReadonlyMap<string, CatalogExerciseCandidate>;
  recentAttemptConfusions?: ReadonlyMap<string, number>;
}): string | null {
  const counts = new Map<string, number>();
  const bump = (group: string, weight = 1) => {
    if (!group || group === 'other') return;
    counts.set(group, (counts.get(group) ?? 0) + weight);
  };

  if (params.recentAttemptConfusions) {
    for (const [grp, cnt] of params.recentAttemptConfusions.entries()) {
      if (cnt > 0) bump(grp, cnt);
    }
  }

  for (const rev of params.reviewItems) {
    if (rev.lastVerdict !== 'CONFUSED') continue;
    const ex =
      params.exercisesById.get(rev.exerciseId) ??
      (rev.exercise
        ? {
            id: rev.exercise.id,
            title: rev.exercise.targetText,
            targetText: rev.exercise.targetText,
            contentUnit: 'WORD',
            interactionMode: 'LISTEN_REPEAT',
            modelAudio: null,
            promptImage: null,
            phonologicalPair: rev.exercise.phonologicalPair ?? null,
            minimalPairText: rev.exercise.minimalPairText ?? null,
          }
        : null);
    if (!ex) continue;
    const explicit = (ex.phonologicalPair ?? '').trim();
    if (explicit && explicit !== 'other') {
      bump(explicit, 2);
      continue;
    }
    for (const grp of CANONICAL_PHONEME_GROUPS_10) {
      if (matchesExercisePhonemeGroup10(ex, grp)) {
        bump(grp, 2);
        break;
      }
    }
  }

  let bestGroup: string | null = null;
  let bestScore = 0;
  for (const [grp, score] of counts.entries()) {
    if (score > bestScore) {
      bestScore = score;
      bestGroup = grp;
    }
  }
  return bestGroup;
}

function buildLessonExerciseItem(
  row: CatalogExerciseCandidate,
  learnerProfile: LearnerProfileType,
  partnerByNormText: ReadonlyMap<string, CatalogExerciseCandidate>,
  hasAsset?: (assetPath: string | null | undefined) => boolean,
): DailyPathExerciseItemType {
  const checkAsset = (p: string | null | undefined): string | null => {
    if (!p || !p.trim()) return null;
    if (hasAsset && !hasAsset(p)) return null;
    return canonicalizePublicAssetPath(p) ?? p.trim();
  };

  const resolvedPair =
    row.phonologicalPair && row.phonologicalPair !== 'other'
      ? row.phonologicalPair
      : detectPhonologicalPairGroup(row.targetText);

  const rawMinimal = row.minimalPairText?.trim() || null;
  const derivedMinimal =
    rawMinimal ||
    deriveLnMinimalFoil(row.targetText, null)?.foilText ||
    deriveCodaMinimalFoil(row.targetText)?.foilText ||
    derivePhonologicalMinimalFoil10Group(row.targetText, null) ||
    null;

  const partner = (() => {
    if (!derivedMinimal) return undefined;
    const normMin = normalizeVietnameseText(derivedMinimal).toLocaleLowerCase('vi-VN');
    if (!normMin) return undefined;
    return (
      partnerByNormText.get(normMin) ??
      partnerByNormText.get(canonicalizeVietnameseTextOrthography(normMin))
    );
  })();

  const minimalPairAudio = checkAsset(row.minimalPairAudio ?? partner?.modelAudio ?? null);
  const minimalPairImage = checkAsset(row.minimalPairImage ?? partner?.promptImage ?? null);
  const modelAudio = checkAsset(row.modelAudio);
  const promptImage = checkAsset(row.promptImage);

  const analysis = analyzeVietnameseText(row.targetText);
  const tones =
    Array.isArray(row.tones) && row.tones.length > 0
      ? row.tones
      : analysis.valid
        ? analysis.tones
        : [];

  const cueMeta =
    DEFAULT_ARTICULATORY_CUES_BY_PAIR[resolvedPair] ?? DEFAULT_ARTICULATORY_CUES_BY_PAIR.other!;
  const cueRecord =
    row.articulatoryCue && typeof row.articulatoryCue === 'object' && !Array.isArray(row.articulatoryCue)
      ? (row.articulatoryCue as Record<string, unknown>)
      : null;
  const customHint =
    typeof cueRecord?.hint === 'string' && cueRecord.hint.trim()
      ? cueRecord.hint.trim()
      : typeof cueRecord?.tonguePlacement === 'string' && cueRecord.tonguePlacement.trim()
        ? cueRecord.tonguePlacement.trim()
        : null;
  const articulatoryHint = customHint ?? `${cueMeta.tonguePlacement} ${cueMeta.airflowGuide}`;

  const accepted =
    Array.isArray(row.acceptedAnswers) &&
    row.acceptedAnswers.every(a => typeof a === 'string' && a.trim().length > 0)
      ? (row.acceptedAnswers as string[])
      : [row.targetText];

  const unit =
    row.contentUnit === 'SENTENCE'
      ? ('SENTENCE' as const)
      : row.contentUnit === 'PHRASE'
        ? ('PHRASE' as const)
        : ('WORD' as const);
  const mode =
    row.interactionMode === 'PICTURE_NAMING'
      ? ('PICTURE_NAMING' as const)
      : row.interactionMode === 'CHOICE_SPEAK'
        ? ('CHOICE_SPEAK' as const)
        : ('LISTEN_REPEAT' as const);

  return DailyPathExerciseItem.parse({
    id: row.id,
    title: row.title || row.targetText,
    targetText: row.targetText,
    acceptedAnswers: accepted,
    contentUnit: unit,
    interactionMode: mode,
    minimalPairText: derivedMinimal,
    minimalPairImage,
    minimalPairAudio,
    modelAudio,
    promptImage,
    phonologicalPair: resolvedPair || 'other',
    tones,
    articulatoryHint,
    mouthAsset4d: cueMeta.mouthAsset4d,
    slowPlaybackDefault: learnerProfile === 'ETHNIC_MINORITY',
  });
}

function chooseSpeakingTurnKind(params: {
  ageBand: AgeBandType;
  exercise: DailyPathExerciseItemType;
  speakingSlotIndex: number;
}): DailyTurnKindType {
  if (params.ageBand === '4-6') {
    if (params.exercise.promptImage && params.speakingSlotIndex % 2 === 1) {
      return 'PICTURE_NAMING';
    }
    return 'LISTEN_REPEAT';
  }
  const mod = params.speakingSlotIndex % 3;
  if (mod === 1 && params.exercise.promptImage) return 'PICTURE_NAMING';
  if (mod === 2 || (mod === 1 && !params.exercise.promptImage)) return 'READ_WORD';
  return 'LISTEN_REPEAT';
}

/**
 * Mixes Today's 8-Turn Daily Lesson:
 * - 70% NEW exercises (5 of 8 turns when due reviews & confused focus exist)
 * - 20% due ReviewItems (`dueAt <= now`, 2 of 8 turns)
 * - 10% child's most-confused phoneme group (1 of 8 turns)
 * - Ethnic Minority Rule ("nghe chọn trước, nói sau"):
 *   When `learnerProfile === 'ETHNIC_MINORITY'`, EVERY speaking turn on a minimal-pair item
 *   is immediately preceded by a `LISTEN_SELECT` turn on that exact item, and `slowPlaybackDefault = true`.
 * - Age-band rule:
 *   `4-6`: `LISTEN_SELECT`, `LISTEN_REPEAT`, `PICTURE_NAMING` (never `READ_WORD`).
 *   `7-8`: includes `READ_WORD`.
 */
export function buildDailyLessonTurns(params: {
  childId: string;
  dayStr: string;
  ageBand: AgeBandType;
  learnerProfile: LearnerProfileType;
  activeSpec: SkillUnitSpec;
  catalog: readonly CatalogExerciseCandidate[];
  reviewItems: readonly ReviewItemRowLike[];
  mostConfusedGroup: string | null;
  focusPhonemePairs?: readonly string[] | null;
  focusActiveUnit?: boolean;
  now?: Date;
  hasAsset?: (assetPath: string | null | undefined) => boolean;
}): DailyPathTurnType[] {
  if (params.catalog.length === 0) return [];
  const now = params.now ?? new Date();
  const nowMs = now.getTime();
  const seed = `${params.childId}:${params.dayStr}:${params.activeSpec.unitId}:${params.learnerProfile}`;
  const cleanFocusPairs = normalizeFocusPhonemePairs(params.focusPhonemePairs);
  const pinnedFocusRank = (ex: CatalogExerciseCandidate): number => {
    for (let i = 0; i < cleanFocusPairs.length; i += 1) {
      if (matchesConfusedGroupKey(ex, cleanFocusPairs[i]!)) return i;
    }
    return 999;
  };

  const catalogById = new Map<string, CatalogExerciseCandidate>();
  const partnerByNormText = new Map<string, CatalogExerciseCandidate>();
  for (const ex of params.catalog) {
    catalogById.set(ex.id, ex);
    const norm = ex.precomputed
      ? ex.precomputed.normTargetLower
      : normalizeVietnameseText(ex.targetText).toLocaleLowerCase('vi-VN');
    if (norm && !partnerByNormText.has(norm)) {
      partnerByNormText.set(norm, ex);
    }
    const canon = ex.precomputed
      ? ex.precomputed.canonicalTargetLower
      : norm
        ? canonicalizeVietnameseTextOrthography(norm)
        : '';
    if (canon && !partnerByNormText.has(canon)) {
      partnerByNormText.set(canon, ex);
    }
  }

  const seenExerciseIds = new Set(params.reviewItems.map(r => r.exerciseId));
  const rankCache = new Map<string, number>();
  const getRank = (ex: CatalogExerciseCandidate): number => {
    let r = rankCache.get(ex.id);
    if (r === undefined) {
      r = pinnedFocusRank(ex);
      rankCache.set(ex.id, r);
    }
    return r;
  };
  const sortPoolDeterministically = (
    pool: readonly CatalogExerciseCandidate[],
    poolSeed: string,
  ): CatalogExerciseCandidate[] => {
    if (pool.length <= 1) return [...pool];
    const decorated = pool.map(ex => ({
      ex,
      rank: getRank(ex),
      key: deterministicOrderKey(poolSeed, ex.id),
    }));
    decorated.sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank;
      return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
    });
    return decorated.map(d => d.ex);
  };

  const activeUnitUnseen = sortPoolDeterministically(
    params.catalog.filter(
      ex => !seenExerciseIds.has(ex.id) && matchesUnitKind(ex, params.activeSpec.kind),
    ),
    seed,
  );
  const activeUnitSeen = sortPoolDeterministically(
    params.catalog.filter(
      ex => seenExerciseIds.has(ex.id) && matchesUnitKind(ex, params.activeSpec.kind),
    ),
    seed,
  );
  const activeUnitPool = [...activeUnitUnseen, ...activeUnitSeen];
  const strictUnitFocus = Boolean(params.focusActiveUnit && activeUnitPool.length > 0);
  const dueReviews = params.reviewItems
    .filter(r => {
      const dueMs = (r.dueAt instanceof Date ? r.dueAt : new Date(r.dueAt)).getTime();
      if (dueMs > nowMs) return false;
      const ex = catalogById.get(r.exerciseId);
      if (!ex) return false;
      return strictUnitFocus ? matchesUnitKind(ex, params.activeSpec.kind) : true;
    })
    .sort((a, b) => {
      const da = (a.dueAt instanceof Date ? a.dueAt : new Date(a.dueAt)).getTime();
      const db = (b.dueAt instanceof Date ? b.dueAt : new Date(b.dueAt)).getTime();
      return clampLeitnerBox(a.box) - clampLeitnerBox(b.box) || da - db;
    });

  const otherUnseen = sortPoolDeterministically(
    params.catalog.filter(
      ex => !seenExerciseIds.has(ex.id) && !matchesUnitKind(ex, params.activeSpec.kind),
    ),
    seed,
  );
  const fallbackSeenPool = sortPoolDeterministically(
    params.catalog.filter(ex => seenExerciseIds.has(ex.id)),
    seed,
  );

  // When parent explicitly pinned focus pairs (including pairs without a dedicated unit like r/d/gi),
  // ensure unseen exercises matching the pinned focus pairs lead `newCandidatesPool` (unless strictUnitFocus).
  const hasExplicitCustomFocus =
    cleanFocusPairs.length > 0 && !isUntouchedDefaultFocusPairs(cleanFocusPairs);
  const prioritizedNewUnseen = hasExplicitCustomFocus
    ? [
        ...activeUnitUnseen.filter(ex => getRank(ex) < 999),
        ...otherUnseen.filter(ex => getRank(ex) < 999),
        ...activeUnitUnseen.filter(ex => getRank(ex) >= 999),
        ...otherUnseen.filter(ex => getRank(ex) >= 999),
      ]
    : [...activeUnitUnseen, ...otherUnseen];

  const newCandidatesPool = strictUnitFocus
    ? activeUnitPool
    : [...prioritizedNewUnseen, ...fallbackSeenPool];
  const fallbackPaddingPool = strictUnitFocus
    ? activeUnitPool
    : hasExplicitCustomFocus
      ? sortPoolDeterministically(params.catalog, seed)
      : params.catalog;

  const secondaryPinnedGroup =
    cleanFocusPairs.find(fp => !mapFocusGroupToUnitKinds(fp).includes(params.activeSpec.kind)) ??
    cleanFocusPairs[0] ??
    null;
  const effectiveConfusedTarget =
    params.mostConfusedGroup ??
    (cleanFocusPairs.length > 0 &&
    (params.learnerProfile !== 'ETHNIC_MINORITY' || hasExplicitCustomFocus)
      ? secondaryPinnedGroup
      : null);

  let confusedPool = effectiveConfusedTarget
    ? sortPoolDeterministically(
        params.catalog.filter(
          ex =>
            matchesConfusedGroupKey(ex, effectiveConfusedTarget) &&
            (!strictUnitFocus || matchesUnitKind(ex, params.activeSpec.kind)),
        ),
        `${seed}:confused`,
      )
    : [];
  if (confusedPool.length === 0 && !strictUnitFocus && cleanFocusPairs.length > 0) {
    confusedPool = sortPoolDeterministically(
      params.catalog.filter(ex => getRank(ex) < 999),
      `${seed}:confused`,
    );
  }

  const toItem = (row: CatalogExerciseCandidate) =>
    buildLessonExerciseItem(row, params.learnerProfile, partnerByNormText, params.hasAsset);

  if (params.learnerProfile === 'ETHNIC_MINORITY') {
    const usedIds = new Set<string>();
    const rawTurns: Array<{
      turnKind: DailyTurnKindType;
      sourceBucket: DailyTurnSourceBucketType;
      exercise: DailyPathExerciseItemType;
    }> = [];
    let speakSlot = 0;

    let recycleCursor = 0;
    const pickUnused = (pool: readonly CatalogExerciseCandidate[]): CatalogExerciseCandidate | null => {
      const fresh = pool.find(ex => !usedIds.has(ex.id));
      if (fresh) {
        usedIds.add(fresh.id);
        return fresh;
      }
      if (pool.length === 0) return null;
      const picked = pool[recycleCursor % pool.length] ?? null;
      recycleCursor += 1;
      return picked;
    };

    const appendBucketTurns = (
      pool: readonly CatalogExerciseCandidate[],
      bucket: DailyTurnSourceBucketType,
      quota: number,
    ) => {
      let remaining = quota;
      while (remaining > 0) {
        const picked = pickUnused(pool);
        if (!picked) break;
        const item = toItem(picked);
        const hasMinimalPair = Boolean(item.minimalPairText);
        if (hasMinimalPair) {
          if (remaining >= 2) {
            const speakKind = chooseSpeakingTurnKind({
              ageBand: params.ageBand,
              exercise: item,
              speakingSlotIndex: speakSlot,
            });
            speakSlot += 1;
            rawTurns.push({ turnKind: 'LISTEN_SELECT', sourceBucket: bucket, exercise: item });
            rawTurns.push({ turnKind: speakKind, sourceBucket: bucket, exercise: item });
            remaining -= 2;
          } else {
            // Only 1 slot remains in this bucket: emit a 2-card LISTEN_SELECT discrimination turn
            // so a minimal-pair speaking turn NEVER appears without an immediately preceding LISTEN_SELECT.
            rawTurns.push({ turnKind: 'LISTEN_SELECT', sourceBucket: bucket, exercise: item });
            remaining -= 1;
          }
        } else {
          const speakKind = chooseSpeakingTurnKind({
            ageBand: params.ageBand,
            exercise: item,
            speakingSlotIndex: speakSlot,
          });
          speakSlot += 1;
          rawTurns.push({ turnKind: speakKind, sourceBucket: bucket, exercise: item });
          remaining -= 1;
        }
      }
    };

    const dueExerciseRows = dueReviews
      .map(r => catalogById.get(r.exerciseId))
      .filter((r): r is CatalogExerciseCandidate => Boolean(r));

    const targetReviewTurns = dueExerciseRows.length > 0 ? 2 : 0;
    const targetConfusedTurns = confusedPool.length > 0 ? 1 : 0;
    const targetNewTurns = LESSON_TURN_COUNT - targetReviewTurns - targetConfusedTurns;

    appendBucketTurns(newCandidatesPool, 'NEW', targetNewTurns);
    if (targetReviewTurns > 0) {
      appendBucketTurns(dueExerciseRows, 'REVIEW', targetReviewTurns);
    }
    if (targetConfusedTurns > 0) {
      appendBucketTurns(confusedPool, 'CONFUSED_FOCUS', targetConfusedTurns);
    }
    if (rawTurns.length < LESSON_TURN_COUNT) {
      appendBucketTurns(fallbackPaddingPool, 'NEW', LESSON_TURN_COUNT - rawTurns.length);
    }

    // For 7-8 ageBand, guarantee at least one READ_WORD speaking turn when speaking turns exist
    if (
      params.ageBand === '7-8' &&
      !rawTurns.some(t => t.turnKind === 'READ_WORD')
    ) {
      const speakIdx = rawTurns.findIndex(t => t.turnKind !== 'LISTEN_SELECT');
      if (speakIdx >= 0) {
        rawTurns[speakIdx] = { ...rawTurns[speakIdx]!, turnKind: 'READ_WORD' };
      }
    }

    return rawTurns.slice(0, LESSON_TURN_COUNT).map((t, idx) =>
      DailyPathTurn.parse({
        turnIndex: idx,
        turnKind: t.turnKind,
        sourceBucket: t.sourceBucket,
        exercise: t.exercise,
      }),
    );
  }

  // NORTH_STANDARD 8-turn mixer: 70% NEW (5), 20% REVIEW (up to 2), 10% CONFUSED_FOCUS (1)
  const usedIds = new Set<string>();
  const pickedEntries: Array<{
    row: CatalogExerciseCandidate;
    bucket: DailyTurnSourceBucketType;
  }> = [];

  const targetConfused = confusedPool.length > 0 ? 1 : 0;
  const targetReview = Math.min(2, dueReviews.length);

  for (const rev of dueReviews) {
    if (pickedEntries.filter(e => e.bucket === 'REVIEW').length >= targetReview) break;
    const row = catalogById.get(rev.exerciseId);
    if (row && !usedIds.has(row.id)) {
      usedIds.add(row.id);
      pickedEntries.push({ row, bucket: 'REVIEW' });
    }
  }

  if (targetConfused > 0) {
    const confRow = confusedPool.find(r => !usedIds.has(r.id)) ?? confusedPool[0];
    if (confRow) {
      usedIds.add(confRow.id);
      pickedEntries.push({ row: confRow, bucket: 'CONFUSED_FOCUS' });
    }
  }

  for (const cand of newCandidatesPool) {
    if (pickedEntries.length >= LESSON_TURN_COUNT) break;
    if (!usedIds.has(cand.id)) {
      usedIds.add(cand.id);
      pickedEntries.push({ row: cand, bucket: 'NEW' });
    }
  }

  while (pickedEntries.length < LESSON_TURN_COUNT && fallbackPaddingPool.length > 0) {
    const fallback = fallbackPaddingPool[pickedEntries.length % fallbackPaddingPool.length]!;
    pickedEntries.push({ row: fallback, bucket: 'NEW' });
  }

  // Order turns pedagogically: warm-up NEW -> REVIEW -> NEW -> CONFUSED_FOCUS -> wrap-up NEW
  const newBucket = pickedEntries.filter(e => e.bucket === 'NEW');
  const revBucket = pickedEntries.filter(e => e.bucket === 'REVIEW');
  const confBucket = pickedEntries.filter(e => e.bucket === 'CONFUSED_FOCUS');
  const ordered = [
    ...newBucket.slice(0, 2),
    ...revBucket.slice(0, 1),
    ...newBucket.slice(2, 4),
    ...revBucket.slice(1),
    ...confBucket,
    ...newBucket.slice(4),
  ].slice(0, LESSON_TURN_COUNT);

  let speakSlot = 0;
  const builtTurns = ordered.map((entry, idx) => {
    const item = toItem(entry.row);
    let turnKind: DailyTurnKindType;
    if (idx === 0 && item.minimalPairText) {
      turnKind = 'LISTEN_SELECT';
    } else {
      turnKind = chooseSpeakingTurnKind({
        ageBand: params.ageBand,
        exercise: item,
        speakingSlotIndex: speakSlot,
      });
      speakSlot += 1;
    }
    return {
      turnIndex: idx,
      turnKind,
      sourceBucket: entry.bucket,
      exercise: item,
    };
  });

  if (params.ageBand === '7-8' && !builtTurns.some(t => t.turnKind === 'READ_WORD')) {
    const targetIdx = builtTurns.findIndex(t => t.turnKind !== 'LISTEN_SELECT');
    if (targetIdx >= 0) {
      builtTurns[targetIdx] = { ...builtTurns[targetIdx]!, turnKind: 'READ_WORD' };
    }
  }

  return builtTurns.map(t => DailyPathTurn.parse(t));
}

// ============================================================================
// DB / Transaction Helpers for DailyProgress + DailyPath + CompleteDailyTurn
// ============================================================================

export interface DailyProgressRowLike {
  id: string;
  childId: string;
  day: Date | string;
  xp: number;
  minutes: number;
  lessonsCompleted: number;
  goalMet: boolean;
  updatedAt: Date | string;
}

export interface DailyProgressDbDelegate {
  findUnique?: (args: {
    where: { childId_day: { childId: string; day: Date } };
  }) => Promise<DailyProgressRowLike | null>;
  findFirst?: (args: {
    where: { childId: string; day?: Date };
  }) => Promise<DailyProgressRowLike | null>;
  findMany?: (args: {
    where: { childId: string; goalMet?: boolean };
    orderBy?: unknown;
    take?: number;
  }) => Promise<DailyProgressRowLike[]>;
  upsert?: (args: {
    where: { childId_day: { childId: string; day: Date } };
    create: {
      id?: string;
      childId: string;
      day: Date;
      xp: number;
      minutes: number;
      lessonsCompleted: number;
      goalMet: boolean;
      updatedAt: Date;
    };
    update: {
      xp: number;
      minutes: number;
      lessonsCompleted: number;
      goalMet: boolean;
      updatedAt: Date;
    };
  }) => Promise<DailyProgressRowLike>;
  create?: (args: {
    data: {
      id?: string;
      childId: string;
      day: Date;
      xp: number;
      minutes: number;
      lessonsCompleted: number;
      goalMet: boolean;
      updatedAt: Date;
    };
  }) => Promise<DailyProgressRowLike>;
  update?: (args: {
    where: { id: string };
    data: {
      xp: number;
      minutes: number;
      lessonsCompleted: number;
      goalMet: boolean;
      updatedAt: Date;
    };
  }) => Promise<DailyProgressRowLike>;
  deleteMany?: (args: { where: { childId: string } }) => Promise<{ count: number }>;
}

const subMinuteRemainderCache = new Map<string, number>();
let lastActiveRemainderVnDayStr: string | null = null;
export const GAME_DAILY_TURN_MAX_XP_PER_TURN = 15;
export const GAME_DAILY_TURN_MAX_SECONDS_PER_TURN = 30;
export const GAME_DAILY_TURN_MAX_XP_PER_SOURCE_DAY = 150;
export const GAME_DAILY_TURN_MAX_SECONDS_PER_SOURCE_DAY = 20 * 60;
const gameSourceDailyAllowanceCache = new Map<
  string,
  { xpCredited: number; secondsCredited: number }
>();
let lastActiveAllowanceVnDayStr: string | null = null;
const DAILY_TURN_IDEMPOTENCY_MAX = 4096;
const DAILY_TURN_IDEMPOTENCY_TTL_MS = 24 * 3_600_000;
const dailyTurnIdempotencyCache = new Map<
  string,
  { response: CompleteDailyTurnResponseType; expiresAtMs: number }
>();

export function getDailyTurnIdempotencyEntry(
  cacheKey: string,
  nowMs = Date.now(),
): CompleteDailyTurnResponseType | null {
  const found = dailyTurnIdempotencyCache.get(cacheKey);
  if (!found) return null;
  if (found.expiresAtMs <= nowMs) {
    dailyTurnIdempotencyCache.delete(cacheKey);
    return null;
  }
  dailyTurnIdempotencyCache.delete(cacheKey);
  dailyTurnIdempotencyCache.set(cacheKey, found);
  return found.response;
}

export function setDailyTurnIdempotencyEntry(
  cacheKey: string,
  response: CompleteDailyTurnResponseType,
  nowMs = Date.now(),
): void {
  if (dailyTurnIdempotencyCache.has(cacheKey)) {
    dailyTurnIdempotencyCache.delete(cacheKey);
  } else if (dailyTurnIdempotencyCache.size >= DAILY_TURN_IDEMPOTENCY_MAX) {
    for (const [k, entry] of dailyTurnIdempotencyCache.entries()) {
      if (entry.expiresAtMs <= nowMs) {
        dailyTurnIdempotencyCache.delete(k);
      }
      if (dailyTurnIdempotencyCache.size < DAILY_TURN_IDEMPOTENCY_MAX) break;
    }
    if (dailyTurnIdempotencyCache.size >= DAILY_TURN_IDEMPOTENCY_MAX) {
      const oldestKey = dailyTurnIdempotencyCache.keys().next().value;
      if (oldestKey !== undefined) dailyTurnIdempotencyCache.delete(oldestKey);
    }
  }
  dailyTurnIdempotencyCache.set(cacheKey, {
    response,
    expiresAtMs: nowMs + DAILY_TURN_IDEMPOTENCY_TTL_MS,
  });
}

export function clearChildDailyPathCaches(childId: string): void {
  const prefix = `${childId}:`;
  for (const k of subMinuteRemainderCache.keys()) {
    if (k.startsWith(prefix)) subMinuteRemainderCache.delete(k);
  }
  for (const k of dailyTurnIdempotencyCache.keys()) {
    if (k.startsWith(prefix)) dailyTurnIdempotencyCache.delete(k);
  }
  for (const k of gameSourceDailyAllowanceCache.keys()) {
    if (k.startsWith(prefix)) gameSourceDailyAllowanceCache.delete(k);
  }
}

export function sweepStaleVnDayDailyPathCaches(activeVnDayStr: string): {
  evictedAllowanceKeys: number;
  evictedRemainderKeys: number;
} {
  let evictedAllowanceKeys = 0;
  const todaySegment = `:${activeVnDayStr}:`;
  for (const existingKey of [...gameSourceDailyAllowanceCache.keys()]) {
    if (!existingKey.includes(todaySegment)) {
      gameSourceDailyAllowanceCache.delete(existingKey);
      evictedAllowanceKeys += 1;
    }
  }
  lastActiveAllowanceVnDayStr = activeVnDayStr;

  let evictedRemainderKeys = 0;
  const todaySuffix = `:${activeVnDayStr}`;
  for (const existingKey of [...subMinuteRemainderCache.keys()]) {
    if (!existingKey.endsWith(todaySuffix)) {
      subMinuteRemainderCache.delete(existingKey);
      evictedRemainderKeys += 1;
    }
  }
  lastActiveRemainderVnDayStr = activeVnDayStr;

  return { evictedAllowanceKeys, evictedRemainderKeys };
}

export function getGameSourceDailyUsageForKey(key: string): {
  xpCredited: number;
  secondsCredited: number;
} {
  return gameSourceDailyAllowanceCache.get(key) ?? { xpCredited: 0, secondsCredited: 0 };
}

export function getGameSourceDailyAllowanceCacheSize(): number {
  return gameSourceDailyAllowanceCache.size;
}

export function commitGameSourceDailyUsage(
  key: string,
  usage: { xpCredited: number; secondsCredited: number },
  todayStr: string,
): void {
  if (
    (lastActiveAllowanceVnDayStr !== null && lastActiveAllowanceVnDayStr !== todayStr) ||
    gameSourceDailyAllowanceCache.size > 2048
  ) {
    const todaySegment = `:${todayStr}:`;
    for (const existingKey of [...gameSourceDailyAllowanceCache.keys()]) {
      if (!existingKey.includes(todaySegment)) {
        gameSourceDailyAllowanceCache.delete(existingKey);
      }
    }
  }
  lastActiveAllowanceVnDayStr = todayStr;
  gameSourceDailyAllowanceCache.set(key, {
    xpCredited: Math.max(0, Math.trunc(usage.xpCredited)),
    secondsCredited: Math.max(0, Math.trunc(usage.secondsCredited)),
  });
  while (gameSourceDailyAllowanceCache.size > 8192) {
    const firstKey = gameSourceDailyAllowanceCache.keys().next().value;
    if (firstKey === undefined || firstKey === key) break;
    gameSourceDailyAllowanceCache.delete(firstKey);
  }
}

export function previewSubMinuteRemainder(
  key: string,
  durationSeconds: number,
): { addedMinutes: number; nextRemainder: number } {
  const cleanSec = Math.max(0, Number.isFinite(durationSeconds) ? durationSeconds : 0);
  const prevRem = subMinuteRemainderCache.get(key) ?? 0;
  const totalSec = prevRem + cleanSec;
  const addedMinutes = Math.floor(totalSec / 60);
  const nextRemainder = totalSec - addedMinutes * 60;
  return { addedMinutes, nextRemainder };
}

export function commitSubMinuteRemainder(
  key: string,
  nextRemainder: number,
  todayStr: string,
): void {
  if (
    (lastActiveRemainderVnDayStr !== null && lastActiveRemainderVnDayStr !== todayStr) ||
    subMinuteRemainderCache.size > 2048
  ) {
    const todaySuffix = `:${todayStr}`;
    for (const existingKey of [...subMinuteRemainderCache.keys()]) {
      if (!existingKey.endsWith(todaySuffix)) {
        subMinuteRemainderCache.delete(existingKey);
      }
    }
  }
  lastActiveRemainderVnDayStr = todayStr;
  subMinuteRemainderCache.set(key, Math.max(0, nextRemainder));
  while (subMinuteRemainderCache.size > 8192) {
    const firstKey = subMinuteRemainderCache.keys().next().value;
    if (firstKey === undefined || firstKey === key) break;
    subMinuteRemainderCache.delete(firstKey);
  }
}

export function getSubMinuteRemainderForKey(key: string): number {
  return subMinuteRemainderCache.get(key) ?? 0;
}

export function getSubMinuteRemainderCacheSize(): number {
  return subMinuteRemainderCache.size;
}

export async function findDailyProgressForDay(
  delegate: DailyProgressDbDelegate | undefined,
  childId: string,
  dayDate: Date,
  dayStr: string,
): Promise<DailyProgressRowLike | null> {
  if (!delegate) return null;
  if (delegate.findUnique) {
    return delegate.findUnique({ where: { childId_day: { childId, day: dayDate } } });
  }
  if (delegate.findFirst) {
    return delegate.findFirst({ where: { childId, day: dayDate } });
  }
  if (delegate.findMany) {
    const rows = await delegate.findMany({ where: { childId } });
    return rows.find(r => formatUtcDayDate(r.day) === dayStr) ?? null;
  }
  return null;
}

export async function buildChildDailyPathResponse(params: {
  child: {
    id: string;
    ageBand: string;
    focusPhonemePairs?: unknown;
    learnerProfile?: unknown;
    dailyGoalMinutes?: unknown;
    streakDays?: unknown;
    streakFreezes?: unknown;
    lastStreakDate?: Date | string | null;
  };
  catalog: readonly CatalogExerciseCandidate[];
  reviewItems: readonly ReviewItemRowLike[];
  todayProgress: DailyProgressRowLike | null;
  recentGoalDays?: readonly string[];
  recentAttemptConfusions?: ReadonlyMap<string, number>;
  unitId?: string | null;
  now?: Date;
  hasAsset?: (assetPath: string | null | undefined) => boolean;
}): Promise<DailyPathResponseType> {
  const now = params.now ?? new Date();
  const dayStr = formatVnDay(now);
  if (
    (lastActiveAllowanceVnDayStr !== null && dayStr > lastActiveAllowanceVnDayStr) ||
    (lastActiveRemainderVnDayStr !== null && dayStr > lastActiveRemainderVnDayStr)
  ) {
    sweepStaleVnDayDailyPathCaches(dayStr);
  }
  const learnerProfile = normalizeLearnerProfile(params.child.learnerProfile);
  const dailyGoalMinutes = normalizeDailyGoalMinutes(params.child.dailyGoalMinutes);
  const ageBand: AgeBandType = params.child.ageBand === '7-8' ? '7-8' : '4-6';
  const focusPhonemePairs = normalizeFocusPhonemePairs(params.child.focusPhonemePairs);

  const lastStreakDayStr = formatUtcDayDate(params.child.lastStreakDate);
  const streakView = resolveDisplayedStreakState({
    streakDays: typeof params.child.streakDays === 'number' ? params.child.streakDays : 0,
    streakFreezes: typeof params.child.streakFreezes === 'number' ? params.child.streakFreezes : 1,
    lastStreakDate: lastStreakDayStr,
    todayDayStr: dayStr,
    recentGoalDays: params.recentGoalDays,
  });

  const exercisesById = new Map<string, CatalogExerciseCandidate>();
  for (const ex of params.catalog) {
    exercisesById.set(ex.id, ex);
  }

  const { units, activeSpec, focusedOnRequestedUnit } = buildSkillTreeUnits({
    learnerProfile,
    catalog: params.catalog,
    reviewItems: params.reviewItems,
    requestedUnitId: params.unitId ?? null,
    focusPhonemePairs,
  });

  const mostConfusedGroup = detectMostConfusedPhonemeGroup({
    reviewItems: params.reviewItems,
    exercisesById,
    recentAttemptConfusions: params.recentAttemptConfusions,
  });

  const turns = buildDailyLessonTurns({
    childId: params.child.id,
    dayStr,
    ageBand,
    learnerProfile,
    activeSpec,
    catalog: params.catalog,
    reviewItems: params.reviewItems,
    mostConfusedGroup,
    focusPhonemePairs,
    focusActiveUnit: focusedOnRequestedUnit,
    now,
    hasAsset: params.hasAsset,
  });

  const nowMs = now.getTime();
  const dueReviewCount = params.reviewItems.filter(r => {
    const d = r.dueAt instanceof Date ? r.dueAt : new Date(r.dueAt);
    return d.getTime() <= nowMs;
  }).length;

  const todayMinutes = Math.max(0, Math.trunc(params.todayProgress?.minutes ?? 0));
  const todayXp = Math.max(0, Math.trunc(params.todayProgress?.xp ?? 0));
  const goalMet = Boolean(params.todayProgress?.goalMet) || todayMinutes >= dailyGoalMinutes;

  const ethnicMinorityBreakdown =
    learnerProfile === 'ETHNIC_MINORITY'
      ? buildEthnicMinorityBreakdown({
          exercisesById,
          reviewItems: params.reviewItems,
        })
      : null;

  return DailyPathResponse.parse({
    childId: params.child.id,
    learnerProfile,
    day: dayStr,
    dailyGoalMinutes,
    todayMinutes,
    todayXp,
    goalMet,
    streakDays: streakView.streakDays,
    streakFreezes: streakView.streakFreezes,
    freezeUsedRecently: streakView.freezeUsedRecently,
    dueReviewCount,
    units,
    todayLesson: {
      unitId: activeSpec.unitId,
      lessonTitle: activeSpec.title,
      turns,
    },
    ethnicMinorityBreakdown,
  });
}

export function buildChildDailyStreakSummary(params: {
  child: {
    learnerProfile?: unknown;
    dailyGoalMinutes?: unknown;
    streakDays?: unknown;
    streakFreezes?: unknown;
    lastStreakDate?: Date | string | null;
  };
  reviewItems: readonly ReviewItemRowLike[];
  todayProgress: DailyProgressRowLike | null;
  recentGoalDays?: readonly string[];
  now?: Date;
}): DailyStreakSummaryType {
  const now = params.now ?? new Date();
  const dayStr = formatVnDay(now);
  if (
    (lastActiveAllowanceVnDayStr !== null && dayStr > lastActiveAllowanceVnDayStr) ||
    (lastActiveRemainderVnDayStr !== null && dayStr > lastActiveRemainderVnDayStr)
  ) {
    sweepStaleVnDayDailyPathCaches(dayStr);
  }
  const learnerProfile = normalizeLearnerProfile(params.child.learnerProfile);
  const dailyGoalMinutes = normalizeDailyGoalMinutes(params.child.dailyGoalMinutes);
  const lastStreakDayStr = formatUtcDayDate(params.child.lastStreakDate);
  const streakView = resolveDisplayedStreakState({
    streakDays: typeof params.child.streakDays === 'number' ? params.child.streakDays : 0,
    streakFreezes: typeof params.child.streakFreezes === 'number' ? params.child.streakFreezes : 1,
    lastStreakDate: lastStreakDayStr,
    todayDayStr: dayStr,
    recentGoalDays: params.recentGoalDays,
  });
  const nowMs = now.getTime();
  const dueReviewCount = params.reviewItems.filter(r => {
    const d = r.dueAt instanceof Date ? r.dueAt : new Date(r.dueAt);
    return d.getTime() <= nowMs;
  }).length;
  const masteredBox5Count = params.reviewItems.filter(r => clampLeitnerBox(r.box) === 5).length;
  const todayMinutes = Math.max(0, Math.trunc(params.todayProgress?.minutes ?? 0));
  const todayXp = Math.max(0, Math.trunc(params.todayProgress?.xp ?? 0));
  const goalMetToday = Boolean(params.todayProgress?.goalMet) || todayMinutes >= dailyGoalMinutes;

  return DailyStreakSummary.parse({
    learnerProfile,
    dailyGoalMinutes,
    todayMinutes,
    todayXp,
    goalMetToday,
    streakDays: streakView.streakDays,
    streakFreezes: streakView.streakFreezes,
    freezeUsedRecently: streakView.freezeUsedRecently,
    dueReviewCount,
    masteredBox5Count,
  });
}

export async function recordChildDailyTurn(params: {
  tx: {
    dailyProgress?: DailyProgressDbDelegate;
    reviewItem?: ReviewItemDbDelegate;
    childProfile?: {
      update?: (args: {
        where: { id: string };
        data: {
          streakDays: number;
          streakFreezes: number;
          lastStreakDate: Date;
        };
      }) => Promise<unknown>;
    };
  };
  child: {
    id: string;
    dailyGoalMinutes?: unknown;
    streakDays?: unknown;
    streakFreezes?: unknown;
    lastStreakDate?: Date | string | null;
  };
  rawInput: unknown;
  skipReviewItem?: boolean;
  deferRemainderCommit?: boolean;
  onRemainderReady?: (commitFn: () => void) => void;
  now?: Date;
}): Promise<CompleteDailyTurnResponseType> {
  const input: CompleteDailyTurnInputType = CompleteDailyTurnInput.parse(params.rawInput);
  const now = params.now ?? new Date();
  const dayStr = formatVnDay(now);
  if (
    (lastActiveAllowanceVnDayStr !== null && dayStr > lastActiveAllowanceVnDayStr) ||
    (lastActiveRemainderVnDayStr !== null && dayStr > lastActiveRemainderVnDayStr)
  ) {
    sweepStaleVnDayDailyPathCaches(dayStr);
  }
  const dayDate = parseUtcDayDate(dayStr);

  const dailyGoalMinutes = normalizeDailyGoalMinutes(params.child.dailyGoalMinutes);
  const isGameTurnSource =
    input.source === 'WORD_RAIN' ||
    input.source === 'SPEECH_GAME' ||
    input.source === 'NON_LA_JUMP';
  const defaultXp =
    input.verdict === 'CORRECT' ? 15 : input.verdict === 'CONFUSED' ? 10 : 5;
  const rawXpDelta = Math.max(0, Math.trunc(input.xpEarned ?? defaultXp));
  const defaultSec = isGameTurnSource ? 15 : 45;
  const rawDurationSeconds = Math.max(0, Math.trunc(input.durationSeconds ?? defaultSec));

  // R5 P1-2: Prevent XP / streak farming from game sources (WORD_RAIN / SPEECH_GAME / NON_LA_JUMP):
  // - Force lessonCompleted = false so game turns cannot bypass dailyGoalMinutes
  // - Clamp per-turn xpEarned <= 15 and durationSeconds <= 30
  // - Enforce per-child, per-VN-day, per-game-source ceiling (<= 150 XP and <= 20 minutes / 1200s);
  //   beyond the ceiling, still record the turn / advance ReviewItem, but credit 0 XP / 0 duration.
  const effectiveLessonCompleted = isGameTurnSource ? false : Boolean(input.lessonCompleted);
  let xpDelta = rawXpDelta;
  let durationSeconds = rawDurationSeconds;
  let sourceDayKey: string | null = null;
  let nextSourceDayUsage: { xpCredited: number; secondsCredited: number } | null = null;

  if (isGameTurnSource) {
    const clampedTurnXp = Math.min(GAME_DAILY_TURN_MAX_XP_PER_TURN, rawXpDelta);
    const clampedTurnSec = Math.min(GAME_DAILY_TURN_MAX_SECONDS_PER_TURN, rawDurationSeconds);
    sourceDayKey = `${params.child.id}:${dayStr}:${input.source}`;
    const used = gameSourceDailyAllowanceCache.get(sourceDayKey) ?? {
      xpCredited: 0,
      secondsCredited: 0,
    };
    const remainingXp = Math.max(0, GAME_DAILY_TURN_MAX_XP_PER_SOURCE_DAY - used.xpCredited);
    const remainingSec = Math.max(
      0,
      GAME_DAILY_TURN_MAX_SECONDS_PER_SOURCE_DAY - used.secondsCredited,
    );
    xpDelta = Math.min(clampedTurnXp, remainingXp);
    durationSeconds = Math.min(clampedTurnSec, remainingSec);
    nextSourceDayUsage = {
      xpCredited: used.xpCredited + xpDelta,
      secondsCredited: used.secondsCredited + durationSeconds,
    };
  }

  const remKey = `${params.child.id}:${dayStr}`;
  const { addedMinutes: minutesDelta, nextRemainder } = previewSubMinuteRemainder(
    remKey,
    durationSeconds,
  );

  const existingProgress = await findDailyProgressForDay(
    params.tx.dailyProgress,
    params.child.id,
    dayDate,
    dayStr,
  );

  const prevXp = Math.max(0, Math.trunc(existingProgress?.xp ?? 0));
  const prevMinutes = Math.max(0, Math.trunc(existingProgress?.minutes ?? 0));
  const prevLessons = Math.max(0, Math.trunc(existingProgress?.lessonsCompleted ?? 0));
  const prevGoalMet = Boolean(existingProgress?.goalMet);

  const todayXp = prevXp + xpDelta;
  const todayMinutes = prevMinutes + minutesDelta;
  const lessonsCompleted = prevLessons + (effectiveLessonCompleted ? 1 : 0);
  const goalMet = prevGoalMet || effectiveLessonCompleted || todayMinutes >= dailyGoalMinutes;

  const dpDelegate = params.tx.dailyProgress;
  if (dpDelegate?.upsert) {
    await dpDelegate.upsert({
      where: { childId_day: { childId: params.child.id, day: dayDate } },
      create: {
        childId: params.child.id,
        day: dayDate,
        xp: todayXp,
        minutes: todayMinutes,
        lessonsCompleted,
        goalMet,
        updatedAt: now,
      },
      update: {
        xp: todayXp,
        minutes: todayMinutes,
        lessonsCompleted,
        goalMet,
        updatedAt: now,
      },
    });
  } else if (existingProgress && dpDelegate?.update) {
    await dpDelegate.update({
      where: { id: existingProgress.id },
      data: {
        xp: todayXp,
        minutes: todayMinutes,
        lessonsCompleted,
        goalMet,
        updatedAt: now,
      },
    });
  } else if (!existingProgress && dpDelegate?.create) {
    await dpDelegate.create({
      data: {
        id: randomUUID(),
        childId: params.child.id,
        day: dayDate,
        xp: todayXp,
        minutes: todayMinutes,
        lessonsCompleted,
        goalMet,
        updatedAt: now,
      },
    });
  }

  const leitner =
    params.skipReviewItem || !input.exerciseId
      ? (() => {
          const computed = computeNextLeitnerState({
            currentBox: 1,
            verdict: input.verdict,
            now,
          });
          return { box: computed.box, dueAt: computed.dueAt, reviewCount: 0 };
        })()
      : await upsertChildReviewItem(params.tx, {
          childId: params.child.id,
          exerciseId: input.exerciseId,
          verdict: input.verdict,
          now,
        });

  const curStreakDays =
    typeof params.child.streakDays === 'number' ? Math.max(0, Math.trunc(params.child.streakDays)) : 0;
  const curStreakFreezes =
    typeof params.child.streakFreezes === 'number'
      ? Math.max(0, Math.trunc(params.child.streakFreezes))
      : 1;
  const lastStreakDayStr = formatUtcDayDate(params.child.lastStreakDate);

  let nextStreakDays = curStreakDays;
  let nextStreakFreezes = replenishWeeklyStreakFreeze({
    streakFreezes: curStreakFreezes,
    lastStreakDate: lastStreakDayStr,
    todayDayStr: dayStr,
  });

  if (goalMet) {
    const transitioned = evaluateHumaneStreakOnGoalMet({
      currentStreakDays: curStreakDays,
      currentStreakFreezes: curStreakFreezes,
      lastStreakDate: lastStreakDayStr,
      todayDayStr: dayStr,
    });
    nextStreakDays = transitioned.streakDays;
    nextStreakFreezes = transitioned.streakFreezes;
    if (
      lastStreakDayStr !== transitioned.lastStreakDate ||
      nextStreakDays !== curStreakDays ||
      nextStreakFreezes !== curStreakFreezes
    ) {
      if (typeof params.tx.childProfile?.update === 'function') {
        await params.tx.childProfile.update({
          where: { id: params.child.id },
          data: {
            streakDays: nextStreakDays,
            streakFreezes: nextStreakFreezes,
            lastStreakDate: parseUtcDayDate(transitioned.lastStreakDate),
          },
        });
      }
    }
  } else {
    const displayed = resolveDisplayedStreakState({
      streakDays: curStreakDays,
      streakFreezes: curStreakFreezes,
      lastStreakDate: lastStreakDayStr,
      todayDayStr: dayStr,
    });
    nextStreakDays = displayed.streakDays;
    nextStreakFreezes = displayed.streakFreezes;
  }

  const commitRemainder = () => {
    commitSubMinuteRemainder(remKey, nextRemainder, dayStr);
    if (isGameTurnSource && sourceDayKey && nextSourceDayUsage) {
      commitGameSourceDailyUsage(sourceDayKey, nextSourceDayUsage, dayStr);
    }
  };
  if (params.deferRemainderCommit) {
    params.onRemainderReady?.(commitRemainder);
  } else {
    commitRemainder();
  }

  return CompleteDailyTurnResponse.parse({
    todayXp,
    todayMinutes,
    goalMet,
    streakDays: nextStreakDays,
    streakFreezes: nextStreakFreezes,
    leitnerBox: leitner.box,
    nextDueAt: leitner.dueAt.toISOString(),
  });
}
