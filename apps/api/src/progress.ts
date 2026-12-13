import {
  CANONICAL_PHONEME_GROUPS_10,
  DailyStreakSummary,
  EthnicMinorityBreakdown,
  Evaluation,
  Exercise,
  PHONEME_GROUP_MASTERY_META,
  PhonemeGroupMasteryItem,
  ProgressReportResponse,
  ProgressResponse,
  PublicAssetPath,
  ReviewDecision,
  SpeechResponse,
  StoryBranchOption,
  analyzeVietnameseSyllable,
  canonicalizePublicAssetPath,
  computePhonemeMasteryTier,
  deriveCodaMinimalFoil,
  matchesPhonologicalPairGroup,
  normalizeVietnameseText,
  sortExercisesPedagogically,
  type ExerciseSortModeType,
  type PhonemeContrastGroup10Type,
  type PhonemeGroupMasteryItemType,
  type PhonologicalPairGroup,
  type ReportWindow,
  type SortableCurriculumExercise,
  type StoryBranchOptionType,
} from '@speakup/contracts';
import { z } from 'zod';

export type ReportAttempt = {
  id: string;
  status: string;
  createdAt: Date;
  objectKey?: string | null;
  evaluation: unknown;
  speech: unknown;
  reviews: { revision: number; decision: string }[];
  dataEpoch?: number;
};
export type ReportSession = { id: string; state: string; createdAt: Date; snapshot: unknown; attempts: ReportAttempt[] };
export type ReportPlan = { exerciseIds: string[]; targetSessionsPerWeek?: number | null } | null;
const ratio = (numerator: number, denominator: number) => ({ numerator, denominator, value: denominator ? numerator / denominator : null });

function isOutageOnlySession(session: ReportSession): boolean {
  if (session.state === 'COMPLETED') return false;
  if (session.attempts.length === 0) return false;
  return session.attempts.every(attempt => ['FAILED', 'TIMED_OUT', 'UPLOAD_FAILED'].includes(attempt.status));
}

export function effectiveObservation(attempt: Pick<ReportAttempt, 'status' | 'evaluation' | 'speech' | 'reviews'>) {
  const evaluation = Evaluation.safeParse(attempt.evaluation);
  const speech = SpeechResponse.safeParse(attempt.speech);
  const usable = attempt.status === 'COMPLETED' && evaluation.success && speech.success && speech.data.quality.code === 'OK' && speech.data.quality.speechDetected;
  const latest = [...attempt.reviews].sort((left, right) => right.revision - left.revision)[0];
  const hasExplicitReview =
    Boolean(latest) && (attempt.status === 'COMPLETED' || attempt.status === 'FAILED');
  const parsed = ReviewDecision.safeParse(latest?.decision ?? (evaluation.success ? evaluation.data.feedbackCode : null));
  const decision = (usable || hasExplicitReview) && parsed.success ? parsed.data : null;
  return { usable, decision, revision: latest?.revision ?? 0, automaticEvaluation: evaluation.success ? evaluation.data : null, eligible: decision === 'TARGET_MATCHED' || decision === 'NOT_MATCHED', duration: usable && speech.success ? speech.data.quality.durationSeconds : 0 };
}

type ParsedSnapshot = z.infer<typeof Exercise>;

const StoryBranchesArraySchema = z.array(StoryBranchOption).min(2).max(3);

export function sanitizeOptionalPublicAssetPath(raw: unknown): string | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const canonical = canonicalizePublicAssetPath(trimmed);
  if (!canonical) return null;
  return PublicAssetPath.safeParse(canonical).success ? canonical : null;
}

export function sanitizeOptionalStoryBranches(
  raw: unknown,
  assetValidator?: (assetPath: string) => boolean,
): StoryBranchOptionType[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const normalized = raw.flatMap(entry => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return [];
    const rec = entry as Record<string, unknown>;
    let branchImage: string | null | undefined;
    if (rec.promptImage === null) {
      branchImage = null;
    } else if (typeof rec.promptImage === 'string' && rec.promptImage.trim().length > 0) {
      const cleanImg = sanitizeOptionalPublicAssetPath(rec.promptImage);
      branchImage =
        cleanImg && (!assetValidator || assetValidator(cleanImg)) ? cleanImg : null;
    }
    return [
      {
        id: rec.id,
        label: rec.label,
        targetText: rec.targetText,
        ...(branchImage !== undefined ? { promptImage: branchImage } : {}),
        outcomeText: rec.outcomeText,
      },
    ];
  });
  const parsed = StoryBranchesArraySchema.safeParse(normalized);
  return parsed.success ? parsed.data : undefined;
}

export function safeParseExerciseSnapshot(raw: unknown): ParsedSnapshot | null {
  const direct = Exercise.safeParse(raw);
  if (direct.success) return direct.data;
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const core = {
    id: r.id,
    title: r.title,
    targetText: r.targetText,
    acceptedAnswers: r.acceptedAnswers,
    contentUnit: r.contentUnit,
    interactionMode: r.interactionMode,
    version: r.version,
    maxAttempts: r.maxAttempts,
    modelAudio: r.modelAudio ?? null,
    promptImage: r.promptImage ?? null,
  };
  const coreParsed = Exercise.safeParse(core);
  if (!coreParsed.success) return null;

  const cleanPairAudio = sanitizeOptionalPublicAssetPath(r.minimalPairAudio);
  const cleanPairImage = sanitizeOptionalPublicAssetPath(r.minimalPairImage);
  const cleanSouthernAudio = sanitizeOptionalPublicAssetPath(r.southernModelAudio);
  const cleanStoryBranches = sanitizeOptionalStoryBranches(r.storyBranches);
  const cleanCue =
    r.articulatoryCue === null
      ? null
      : r.articulatoryCue &&
          typeof r.articulatoryCue === 'object' &&
          !Array.isArray(r.articulatoryCue)
        ? (() => {
            const entries = Object.entries(r.articulatoryCue as Record<string, unknown>).filter(
              (pair): pair is [string, string] => typeof pair[1] === 'string',
            );
            return entries.length > 0 || Object.keys(r.articulatoryCue as object).length === 0
              ? Object.fromEntries(entries)
              : undefined;
          })()
        : undefined;
  const cleanTones =
    Array.isArray(r.tones) && z.array(z.string().max(20)).safeParse(r.tones).success
      ? (r.tones as string[])
      : undefined;
  const cleanInitials =
    Array.isArray(r.initials) && z.array(z.string().max(10)).safeParse(r.initials).success
      ? (r.initials as string[])
      : undefined;

  const withOptionals = Exercise.safeParse({
    ...core,
    ...(typeof r.curriculumStage === 'string' && r.curriculumStage.length <= 40
      ? { curriculumStage: r.curriculumStage }
      : {}),
    ...(typeof r.phonologicalPair === 'string' && r.phonologicalPair.length <= 20
      ? { phonologicalPair: r.phonologicalPair }
      : {}),
    ...(r.minimalPairText === null ||
    (typeof r.minimalPairText === 'string' && r.minimalPairText.length <= 120)
      ? { minimalPairText: r.minimalPairText }
      : {}),
    ...(cleanPairAudio !== undefined ? { minimalPairAudio: cleanPairAudio } : {}),
    ...(cleanPairImage !== undefined ? { minimalPairImage: cleanPairImage } : {}),
    ...(cleanSouthernAudio !== undefined ? { southernModelAudio: cleanSouthernAudio } : {}),
    ...(cleanStoryBranches !== undefined ? { storyBranches: cleanStoryBranches } : {}),
    ...(cleanCue !== undefined ? { articulatoryCue: cleanCue } : {}),
    ...(r.dialoguePrompt === null ||
    (typeof r.dialoguePrompt === 'string' && r.dialoguePrompt.length <= 240)
      ? { dialoguePrompt: r.dialoguePrompt }
      : {}),
    ...(r.dialoguePromptAudio === null ||
    (typeof r.dialoguePromptAudio === 'string' && r.dialoguePromptAudio.length <= 260)
      ? { dialoguePromptAudio: r.dialoguePromptAudio }
      : {}),
    ...(typeof r.topic === 'string' && r.topic.length <= 80 ? { topic: r.topic } : {}),
    ...(typeof r.syllableCount === 'number' &&
    Number.isInteger(r.syllableCount) &&
    r.syllableCount > 0
      ? { syllableCount: r.syllableCount }
      : {}),
    ...(cleanTones !== undefined ? { tones: cleanTones } : {}),
    ...(cleanInitials !== undefined ? { initials: cleanInitials } : {}),
  });
  if (withOptionals.success) return withOptionals.data;
  return coreParsed.data;
}

export type FeaturedSortableV39Exercise = SortableCurriculumExercise & {
  readonly storyBranches?: ReadonlyArray<{ readonly label?: string }> | null;
};

/**
 * V39 featured catalog sorter: elevates `/illustrations/v39-expanded/` on par with
 * `/illustrations/v37-diverse/` (bespoke tier 0) and accounts for `southernModelAudio`
 * and `storyBranches` richness while preserving 100% of original exercise fields.
 */
export function sortExercisesWithV39Featured<T extends FeaturedSortableV39Exercise>(
  items: readonly T[],
  mode: ExerciseSortModeType = 'featured',
): T[] {
  if (items.length <= 1 || mode !== 'featured') {
    return sortExercisesPedagogically(items, mode);
  }
  type Carrier = SortableCurriculumExercise & { readonly __origIdx: number };
  const carriers: Carrier[] = items.map((item, idx) => {
    const rawImg = item.promptImage?.trim() ?? '';
    const effectiveImg = rawImg.startsWith('/illustrations/v39-expanded/')
      ? `/illustrations/v37-diverse/${rawImg.slice('/illustrations/v39-expanded/'.length)}`
      : item.promptImage;
    const effectivePairAudio =
      item.minimalPairAudio && item.minimalPairAudio.trim().length > 0
        ? item.minimalPairAudio
        : (item.southernModelAudio ?? item.minimalPairAudio);
    const hasBranches = Array.isArray(item.storyBranches) && item.storyBranches.length >= 2;
    const effectiveDialogue =
      item.dialoguePrompt && item.dialoguePrompt.trim().length > 0
        ? item.dialoguePrompt
        : hasBranches
          ? (item.storyBranches?.[0]?.label ?? 'story-branch')
          : item.dialoguePrompt;
    return {
      ...item,
      promptImage: effectiveImg,
      minimalPairAudio: effectivePairAudio,
      dialoguePrompt: effectiveDialogue,
      __origIdx: idx,
    };
  });
  const sortedCarriers = sortExercisesPedagogically(carriers, 'featured');
  return sortedCarriers.map(carrier => items[carrier.__origIdx]!);
}

const CODA_GROUP_SET: ReadonlySet<PhonemeContrastGroup10Type> = new Set([
  'n/ng',
  't/c',
  'm/p',
]);

function normalizeExplicitPairGroup10(raw?: string | null): PhonemeContrastGroup10Type | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase().replace(/^-/, '').replace(/\/-/g, '/');
  return (CANONICAL_PHONEME_GROUPS_10 as readonly string[]).includes(cleaned)
    ? (cleaned as PhonemeContrastGroup10Type)
    : null;
}

function detectExplicitCodaSwapPair(
  targetText: string,
  minimalPairText?: string | null,
): 'n/ng' | 't/c' | 'm/p' | null {
  if (!minimalPairText || !minimalPairText.trim()) return null;
  const parseCodas = (phrase: string) =>
    phrase
      .trim()
      .split(/\s+/)
      .map(tok => {
        const cleaned = normalizeVietnameseText(tok)
          .toLocaleLowerCase('vi-VN')
          .replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
        const syl = analyzeVietnameseSyllable(cleaned);
        if (!syl.valid) return null;
        const m = /^([aăâeêioôơuưy]{1,3})(ch|ng|nh|c|m|n|p|t|)$/u.exec(syl.rhyme);
        return { initial: syl.initial, vowel: m?.[1] ?? syl.rhyme, coda: m?.[2] ?? '' };
      })
      .filter((x): x is { initial: string; vowel: string; coda: string } => x !== null);

  const aList = parseCodas(targetText);
  const bList = parseCodas(minimalPairText);
  for (const a of aList) {
    for (const b of bList) {
      if (a.initial === b.initial && a.vowel === b.vowel && a.coda !== b.coda) {
        if ((a.coda === 'n' && b.coda === 'ng') || (a.coda === 'ng' && b.coda === 'n')) {
          return 'n/ng';
        }
        if ((a.coda === 't' && b.coda === 'c') || (a.coda === 'c' && b.coda === 't')) {
          return 't/c';
        }
        if ((a.coda === 'm' && b.coda === 'p') || (a.coda === 'p' && b.coda === 'm')) {
          return 'm/p';
        }
      }
    }
  }
  return null;
}

export function matchesExercisePhonemeGroup10(
  exercise: {
    targetText: string;
    phonologicalPair?: string | null;
    minimalPairText?: string | null;
  },
  group: PhonemeContrastGroup10Type,
): boolean {
  const explicitGroup = normalizeExplicitPairGroup10(exercise.phonologicalPair);
  const codaSwapFromMinimalPair = detectExplicitCodaSwapPair(
    exercise.targetText,
    exercise.minimalPairText,
  );
  if (CODA_GROUP_SET.has(group)) {
    if (explicitGroup === group || codaSwapFromMinimalPair === group) return true;
    return deriveCodaMinimalFoil(exercise.targetText)?.codaPair === group;
  }
  if (matchesPhonologicalPairGroup(exercise.targetText, group as PhonologicalPairGroup)) {
    return true;
  }
  if (explicitGroup === group && !codaSwapFromMinimalPair) {
    return true;
  }
  return false;
}

function resolveEvaluatedDecision(
  attempt: Pick<ReportAttempt, 'status' | 'evaluation'> & {
    speech?: unknown;
    reviews?: { revision: number; decision: string }[];
  },
): 'TARGET_MATCHED' | 'NOT_MATCHED' | 'NEEDS_REVIEW' | null {
  if (attempt.speech !== undefined) {
    const obs = effectiveObservation({
      status: attempt.status,
      evaluation: attempt.evaluation,
      speech: attempt.speech,
      reviews: attempt.reviews ?? [],
    });
    return obs.decision;
  }
  if (attempt.status !== 'COMPLETED') return null;
  const evaluation = Evaluation.safeParse(attempt.evaluation);
  const latest = [...(attempt.reviews ?? [])].sort((a, b) => b.revision - a.revision)[0];
  const parsed = ReviewDecision.safeParse(
    latest?.decision ?? (evaluation.success ? evaluation.data.feedbackCode : null),
  );
  return parsed.success ? parsed.data : null;
}

function extractSnapshotPhonemeTarget(raw: unknown): {
  targetText: string;
  phonologicalPair?: string | null;
  minimalPairText?: string | null;
} | null {
  const parsed = safeParseExerciseSnapshot(raw);
  if (parsed) return parsed;
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  if (typeof rec.targetText !== 'string' || !rec.targetText.trim()) return null;
  return {
    targetText: rec.targetText,
    phonologicalPair: typeof rec.phonologicalPair === 'string' ? rec.phonologicalPair : null,
    minimalPairText: typeof rec.minimalPairText === 'string' ? rec.minimalPairText : null,
  };
}

export function buildPhonemeGroupMastery(
  sessions: ReportSession[],
  currentDataEpoch?: number,
): PhonemeGroupMasteryItemType[] {
  const counters = new Map<
    PhonemeContrastGroup10Type,
    { evaluatedTurns: number; matchedTurns: number; gentleRetryTurns: number }
  >(
    CANONICAL_PHONEME_GROUPS_10.map(group => [
      group,
      { evaluatedTurns: 0, matchedTurns: 0, gentleRetryTurns: 0 },
    ]),
  );

  for (const session of sessions) {
    const target = extractSnapshotPhonemeTarget(session.snapshot);
    if (!target) continue;
    for (const attempt of session.attempts) {
      if (
        currentDataEpoch !== undefined &&
        attempt.dataEpoch !== undefined &&
        attempt.dataEpoch !== currentDataEpoch
      ) {
        continue;
      }
      const decision = resolveEvaluatedDecision(attempt);
      if (!decision) continue;
      for (const group of CANONICAL_PHONEME_GROUPS_10) {
        if (!matchesExercisePhonemeGroup10(target, group)) continue;
        const stat = counters.get(group)!;
        stat.evaluatedTurns += 1;
        if (decision === 'TARGET_MATCHED') {
          stat.matchedTurns += 1;
        } else {
          stat.gentleRetryTurns += 1;
        }
      }
    }
  }

  return PHONEME_GROUP_MASTERY_META.map(meta => {
    const stat = counters.get(meta.group)!;
    return PhonemeGroupMasteryItem.parse({
      group: meta.group,
      labelVi: meta.labelVi,
      evaluatedTurns: stat.evaluatedTurns,
      matchedTurns: stat.matchedTurns,
      gentleRetryTurns: stat.gentleRetryTurns,
      masteryTier: computePhonemeMasteryTier(stat.evaluatedTurns, stat.matchedTurns),
      homeTipVi: meta.homeTipVi,
    });
  });
}

export type SummaryAttemptInput = {
  id: string;
  status: string;
  createdAt: Date | string;
  dataEpoch?: number;
  evaluation: unknown;
  speech?: unknown;
  snapshot?: unknown;
  reviews?: { revision: number; decision: string }[];
};

export function buildProgressSummary(input: {
  attempts: readonly SummaryAttemptInput[];
  currentDataEpoch: number;
  view?: 'child' | 'adult';
}): z.infer<typeof ProgressResponse> {
  const epochAttempts = input.attempts
    .filter(a => a.dataEpoch === undefined || a.dataEpoch === input.currentDataEpoch)
    .map(a => ({
      ...a,
      createdAtDate: a.createdAt instanceof Date ? a.createdAt : new Date(a.createdAt),
    }))
    .sort((a, b) => b.createdAtDate.getTime() - a.createdAtDate.getTime())
    .slice(0, 100);

  const eligible = epochAttempts.filter(
    a => (a.evaluation as { eligible?: boolean } | null)?.eligible === true,
  );
  const matched = eligible.filter(
    a => (a.evaluation as { feedbackCode?: string } | null)?.feedbackCode === 'TARGET_MATCHED',
  ).length;

  const syntheticSessions: ReportSession[] = epochAttempts.flatMap(a => {
    if (!a.snapshot) return [];
    return [
      {
        id: a.id,
        state: a.status === 'COMPLETED' ? 'COMPLETED' : 'ACTIVE',
        createdAt: a.createdAtDate,
        snapshot: a.snapshot,
        attempts: [
          {
            id: a.id,
            status: a.status,
            createdAt: a.createdAtDate,
            evaluation: a.evaluation,
            speech: a.speech,
            reviews: a.reviews ?? [],
            dataEpoch: a.dataEpoch,
          } as ReportAttempt,
        ],
      },
    ];
  });

  return ProgressResponse.parse({
    window: 'latest-100-current-epoch',
    observedAttempts: epochAttempts.length,
    eligibleObservations: eligible.length,
    matchedObservations: input.view === 'child' ? 0 : matched,
    excludedObservations: epochAttempts.length - eligible.length,
    targetMatchRate: null,
    metricStatus: 'PENDING_REVIEWED_DENOMINATORS_G4',
    calibrated: false,
    ruleVersion: 'transcript-exact-v1',
    mastery: 'NOT_IMPLEMENTED',
    history: epochAttempts.map(attempt => ({
      attemptId: attempt.id,
      jobStatus: attempt.status,
      createdAt: attempt.createdAtDate.toISOString(),
      evaluation:
        input.view === 'child'
          ? null
          : Evaluation.safeParse(attempt.evaluation).success
            ? Evaluation.parse(attempt.evaluation)
            : null,
    })),
    ...(input.view === 'child'
      ? {}
      : {
          phonemeGroupMastery: buildPhonemeGroupMastery(
            syntheticSessions,
            input.currentDataEpoch,
          ),
        }),
  });
}

export const computeProgress = buildProgressSummary;

export function buildProgressReport(
  sessions: ReportSession[],
  window: z.infer<typeof ReportWindow>,
  generatedAt: Date,
  plan: ReportPlan = null,
  extra?: {
    ethnicMinorityBreakdown?: z.infer<typeof EthnicMinorityBreakdown> | null;
    dailyStreakSummary?: z.infer<typeof DailyStreakSummary>;
  },
) {
  const format = new Intl.DateTimeFormat('en-CA', { timeZone: window.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const epochFilteredSessions: ReportSession[] = sessions.map(session => ({
    ...session,
    attempts: session.attempts.filter(
      attempt => attempt.dataEpoch === undefined || attempt.dataEpoch === window.dataEpoch,
    ),
  }));
  const parsedSessions = epochFilteredSessions.flatMap(session => {
    const snapshot = safeParseExerciseSnapshot(session.snapshot);
    return snapshot ? [{ session, snapshot }] : [];
  });
  const observations = parsedSessions.flatMap(({ session, snapshot }) => session.attempts.map(attempt => {
    const effective = effectiveObservation(attempt);
    return { attempt, session, snapshot, date: format.format(session.createdAt), ...effective, automatic: effective.automaticEvaluation?.feedbackCode ?? null };
  })).sort((left, right) => left.attempt.createdAt.getTime() - right.attempt.createdAt.getTime() || left.attempt.id.localeCompare(right.attempt.id));
  const eligible = observations.filter(item => item.eligible);
  const groups = new Map<string, typeof eligible>();
  for (const item of eligible) groups.set(item.session.id, [...(groups.get(item.session.id) ?? []), item]);
  const sessionGroups = [...groups.values()];
  const matched = eligible.filter(item => item.decision === 'TARGET_MATCHED').length;
  const firstMatched = sessionGroups.filter(items => items[0].decision === 'TARGET_MATCHED').length;
  const technicalExcluded = observations.filter(item => ['FAILED', 'TIMED_OUT', 'UPLOAD_FAILED', 'REJECTED', 'EXPIRED'].includes(item.attempt.status)).length;
  const unresolved = observations.filter(item => item.decision === 'NEEDS_REVIEW').length;
  const outageExcludedSessions = parsedSessions.filter(({ session }) => isOutageOnlySession(session)).length;
  const completionEligibleSessions = parsedSessions.filter(({ session }) => !isOutageOnlySession(session));
  const sessionCompletion = ratio(completionEligibleSessions.filter(({ session }) => session.state === 'COMPLETED').length, completionEligibleSessions.length);
  const adherence = plan && plan.targetSessionsPerWeek
    ? (() => {
        const plannedSet = new Set(plan.exerciseIds);
        const denominator = Math.max(1, Math.round((plan.targetSessionsPerWeek * window.days) / 7));
        const numerator = sessionGroups.filter(items => items[0].session.state === 'COMPLETED' && plannedSet.has(items[0].snapshot.id)).length;
        return { numerator, denominator, value: numerator / denominator, reason: 'SCHEDULED_PLAN_SESSIONS' as const };
      })()
    : { value: null, reason: 'NO_SCHEDULE_IMPLEMENTED' as const };
  const targets = new Map<string, ParsedSnapshot>();
  for (const { snapshot } of parsedSessions) { targets.set(snapshot.id + ':' + snapshot.version, snapshot); }
  const dates = [...new Set(parsedSessions.map(({ session }) => format.format(session.createdAt)))].sort();
  const phonemeGroupMastery = buildPhonemeGroupMastery(epochFilteredSessions, window.dataEpoch);
  return ProgressReportResponse.parse({
    generatedAt: generatedAt.toISOString(), window, ruleVersion: 'progress-effective-v1', evaluationRuleVersion: 'transcript-exact-v1', calibrated: false,
    totals: { sessions: parsedSessions.length, observedAttempts: observations.length, eligibleObservations: eligible.length, matchedObservations: matched, unresolvedReviews: unresolved, technicalExcluded, otherExcluded: observations.length - eligible.length - unresolved - technicalExcluded, outageExcludedSessions, validRecordingSeconds: observations.reduce((total, item) => total + item.duration, 0) },
    metrics: { targetMatch: ratio(matched, eligible.length), firstAttemptMatch: ratio(firstMatched, groups.size), retryRate: ratio(eligible.length - groups.size, groups.size), retryIncidence: ratio(sessionGroups.filter(items => items.length > 1).length, groups.size), completedPracticedSessions: ratio(sessionGroups.filter(items => items[0].session.state === 'COMPLETED').length, groups.size), sessionCompletion },
    adherence,
    targets: [...targets.values()].map(snapshot => {
      const target = eligible.filter(item => item.snapshot.id === snapshot.id && item.snapshot.version === snapshot.version);
      const targetGroups = sessionGroups.filter(items => items[0].snapshot.id === snapshot.id && items[0].snapshot.version === snapshot.version);
      const targetMatch = ratio(target.filter(item => item.decision === 'TARGET_MATCHED').length, target.length);
      const firstAttemptMatch = ratio(targetGroups.filter(items => items[0].decision === 'TARGET_MATCHED').length, targetGroups.length);
      const recentMisses = target.slice(-2).length === 2 && target.slice(-2).every(item => item.decision === 'NOT_MATCHED');
      const practiceCriteria = window.days !== 14 ? 'NOT_EVALUATED_WINDOW' : target.length < 5 || targetGroups.length < 3 ? 'INSUFFICIENT_DATA' : (targetMatch.value ?? 0) >= 0.8 && (firstAttemptMatch.value ?? 0) >= 0.7 && !recentMisses ? 'PRACTICE_CRITERIA_MET' : 'CRITERIA_NOT_MET';
      return { exerciseId: snapshot.id, version: snapshot.version, title: snapshot.title, eligibleObservations: target.length, eligibleSessions: targetGroups.length, targetMatch, firstAttemptMatch, practiceCriteria };
    }),
    daily: dates.map(date => { const items = observations.filter(item => item.date === date); return { date, observedAttempts: items.length, eligibleObservations: items.filter(item => item.eligible).length, matchedObservations: items.filter(item => item.decision === 'TARGET_MATCHED').length }; }),
    history: (() => {
      let selected = observations.slice(-100);
      if (observations.length > 100) {
        const olderUnresolved = observations
          .slice(0, -100)
          .filter(item => item.decision === 'NEEDS_REVIEW');
        if (olderUnresolved.length > 0) {
          const allUnresolvedNewestFirst = [...observations]
            .reverse()
            .filter(item => item.decision === 'NEEDS_REVIEW')
            .slice(0, 120);
          const includedIds = new Set(allUnresolvedNewestFirst.map(item => item.attempt.id));
          const targetCap = Math.min(120, 100 + olderUnresolved.length);
          const remainingSlots = Math.max(0, targetCap - includedIds.size);
          const recentOthers: typeof observations = [];
          for (let idx = observations.length - 1; idx >= 0 && recentOthers.length < remainingSlots; idx -= 1) {
            const cand = observations[idx]!;
            if (!includedIds.has(cand.attempt.id)) {
              recentOthers.push(cand);
              includedIds.add(cand.attempt.id);
            }
          }
          selected = observations.filter(item => includedIds.has(item.attempt.id));
        }
      }
      return selected.reverse().map(item => ({
        attemptId: item.attempt.id,
        sessionId: item.session.id,
        exerciseTitle: item.snapshot.title,
        targetText: item.snapshot.targetText,
        hasAudio: Boolean(item.attempt.objectKey),
        createdAt: item.attempt.createdAt.toISOString(),
        jobStatus: item.attempt.status,
        automaticFeedback: item.automatic,
        effectiveDecision: item.decision,
        effectiveRevision: item.revision,
      }));
    })(),
    phonemeGroupMastery,
    ...(extra?.ethnicMinorityBreakdown !== undefined
      ? { ethnicMinorityBreakdown: extra.ethnicMinorityBreakdown }
      : {}),
    ...(extra?.dailyStreakSummary !== undefined
      ? { dailyStreakSummary: extra.dailyStreakSummary }
      : {}),
  });
}
