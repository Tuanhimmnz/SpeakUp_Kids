import { createHash } from 'node:crypto';
import {
  CANONICAL_AUDIO_ASSET_PATH,
  CANONICAL_IMAGE_ASSET_PATH,
  RecommendationResponse,
  analyzeVietnameseText,
  canonicalizePublicAssetPath,
  deriveCodaMinimalFoil,
  inferCurriculumStage,
  isMismatchedSingleConceptFixture,
  matchesPhonologicalPairGroup,
  type DialectModeType,
  type ExerciseSnapshot,
  type PhonologicalPairGroup,
  type VietnameseCodaPair,
} from '@speakup/contracts';
import { effectiveObservation, safeParseExerciseSnapshot, type ReportSession } from './progress.js';

export type CatalogExercise = ExerciseSnapshot & {
  approved: boolean;
  enabled: boolean;
  ageBands: string[];
  topic?: string;
  status?: string;
  approvalTier?: string;
  mediaSource?: string | null;
  slug?: string | null;
};
export type RecommendationPlan = { revision: number; exerciseIds: string[]; pinnedExerciseId: string | null };

export const LOOPBACK_SMOKE_AUDIO_RE = /^http:\/\/127\.0\.0\.1:\d+\/[A-Za-z0-9._-]+\.wav$/;

export function canonicalizeLocalPublicPath(raw: string): string | null {
  if (!raw || raw !== raw.trim()) return null;
  return canonicalizePublicAssetPath(raw);
}

export type ExerciseAvailabilityInput = Pick<
  CatalogExercise,
  'approved' | 'enabled' | 'ageBands' | 'interactionMode' | 'modelAudio' | 'promptImage'
> & {
  targetText?: string;
  status?: string | null;
  approvalTier?: string | null;
  mediaSource?: string | null;
};

export function isExerciseAvailable(
  exercise: ExerciseAvailabilityInput,
  ageBand: string,
  mode?: string,
) {
  if (!exercise.approved || !exercise.enabled || !exercise.ageBands.includes(ageBand)) {
    return false;
  }
  if (mode && exercise.interactionMode !== mode) {
    return false;
  }
  if (exercise.status !== undefined && exercise.status !== null && exercise.status !== 'APPROVED') {
    return false;
  }
  if (
    exercise.approvalTier !== undefined &&
    exercise.approvalTier !== null &&
    exercise.approvalTier !== 'REVIEWED' &&
    exercise.approvalTier !== 'SAMPLED'
  ) {
    return false;
  }
  if (exercise.mediaSource === 'SYNTHETIC_TTS') {
    return false;
  }

  const trimmedAudio = exercise.modelAudio?.trim() ?? '';
  let normalizedAudio: string | null = null;
  if (trimmedAudio) {
    if (LOOPBACK_SMOKE_AUDIO_RE.test(trimmedAudio)) {
      normalizedAudio = trimmedAudio;
    } else {
      normalizedAudio = CANONICAL_AUDIO_ASSET_PATH.test(trimmedAudio)
        ? canonicalizePublicAssetPath(trimmedAudio)
        : null;
      if (!normalizedAudio || normalizedAudio === '/model-cat.wav') {
        return false;
      }
    }
  }

  const trimmedImage = exercise.promptImage?.trim() ?? '';
  let normalizedImage: string | null = null;
  if (trimmedImage) {
    normalizedImage = CANONICAL_IMAGE_ASSET_PATH.test(trimmedImage)
      ? canonicalizePublicAssetPath(trimmedImage)
      : null;
    if (!normalizedImage || normalizedImage.startsWith('/illustrations/topics/')) {
      return false;
    }
    if (
      exercise.targetText !== undefined &&
      isMismatchedSingleConceptFixture(normalizedImage, exercise.targetText)
    ) {
      return false;
    }
  }

  if (exercise.interactionMode === 'PICTURE_NAMING' || exercise.interactionMode === 'CHOICE_SPEAK') {
    return Boolean(normalizedImage);
  }
  if (exercise.interactionMode === 'LISTEN_REPEAT') {
    return Boolean(normalizedAudio) && normalizedAudio !== '/model-cat.wav';
  }
  return false;
}

export function deterministicCandidateKey(seedKey: string, exerciseKey: string): string {
  return createHash('sha256').update(`${seedKey}:${exerciseKey}`).digest('hex');
}

export interface AdaptiveLnGameTelemetry {
  lnDirectionLtoN: number;
  lnDirectionNtoL: number;
  lnTargetNCorrect: number;
  lnTargetNTotal: number;
  lnTargetLCorrect: number;
  lnTargetLTotal: number;
}

export interface RecommendationChildContext {
  id?: string;
  ageBand: string;
  dataEpoch: number;
  focusPhonemePairs?: string[] | null;
  currentStage?: string | null;
  dialectMode?: DialectModeType | null;
  lnGameTelemetry?: AdaptiveLnGameTelemetry | null;
}

const STAGE_NUMBER_MAP: Readonly<Record<string, number>> = {
  STAGE_1_ARTICULATION: 1,
  STAGE_2_SYLLABLE_TONE: 2,
  STAGE_3_WORD_POSITION: 3,
  STAGE_4_PHRASE_CARRIER: 4,
  STAGE_5_DIALOGUE_STORY: 5,
};

const ADAPTIVE_12_SLOT_SCHEDULE = [
  'FOCUS',
  'FOCUS',
  'MAINTAIN',
  'FOCUS',
  'DISCOVERY',
  'FOCUS',
  'MAINTAIN',
  'FOCUS',
  'DISCOVERY',
  'MAINTAIN',
  'FOCUS',
  'MAINTAIN',
] as const;

type PreferredLnSelection = 'l' | 'n' | 'both' | null;
type FocusPairGroup = Exclude<PhonologicalPairGroup, 'other'> | VietnameseCodaPair;

const CODA_FOCUS_PAIR_SET: ReadonlySet<string> = new Set(['n/ng', 't/c', 'm/p']);

function resolvePreferredLnInitial(
  telemetry?: AdaptiveLnGameTelemetry | null,
): PreferredLnSelection {
  if (!telemetry) return null;
  const lToN = Number(telemetry.lnDirectionLtoN || 0);
  const nToL = Number(telemetry.lnDirectionNtoL || 0);
  if (lToN > nToL) return 'l';
  if (nToL > lToN) return 'n';
  if (lToN === nToL && lToN > 0) {
    const lAcc =
      Number(telemetry.lnTargetLCorrect || 0) / Math.max(1, Number(telemetry.lnTargetLTotal || 0));
    const nAcc =
      Number(telemetry.lnTargetNCorrect || 0) / Math.max(1, Number(telemetry.lnTargetNTotal || 0));
    if (lAcc < nAcc) return 'l';
    if (nAcc < lAcc) return 'n';
    return 'both';
  }
  return null;
}

function extractExerciseInitials(exercise: {
  targetText: string;
  initials?: string[];
}): string[] {
  if (Array.isArray(exercise.initials) && exercise.initials.length > 0) {
    return exercise.initials.map(init => init.trim().toLowerCase()).filter(Boolean);
  }
  const analysis = analyzeVietnameseText(exercise.targetText);
  if (analysis.valid && analysis.initials.length > 0) {
    return analysis.initials.map(init => init.toLowerCase());
  }
  const tokens = exercise.targetText
    .normalize('NFC')
    .toLocaleLowerCase('vi-VN')
    .replace(/[^\p{L}\p{M}\s]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return tokens.map(tok => (tok.startsWith('l') ? 'l' : tok.startsWith('n') ? 'n' : ''));
}

function computeLnDirectionRank(
  exercise: { targetText: string; initials?: string[] },
  preferredInitial: PreferredLnSelection,
): number {
  if (!preferredInitial) return 0;
  const initials = extractExerciseInitials(exercise);
  const hasL = initials.includes('l');
  const hasN = initials.includes('n');

  if (preferredInitial === 'both') {
    const startsSingleLn = (initials[0] === 'l' || initials[0] === 'n') && hasL !== hasN;
    if (startsSingleLn) return 0;
    if (hasL !== hasN) return 1;
    if (hasL && hasN) return 3;
    return 5;
  }

  const oppositeInitial = preferredInitial === 'l' ? 'n' : 'l';
  const startsPreferred = initials[0] === preferredInitial;
  const hasPreferred = initials.includes(preferredInitial);
  const hasOpposite = initials.includes(oppositeInitial);

  // Pure single-initial words (only l- OR only n-) always rank ahead of mixed l+n tongue-twisters
  if (startsPreferred && !hasOpposite) return 0;
  if (hasPreferred && !hasOpposite) return 1;
  if (!hasPreferred && hasOpposite) return 2;
  if (startsPreferred && hasOpposite) return 3;
  if (hasPreferred && hasOpposite) return 4;
  return 5;
}

function computeStageProximityRank(
  exercise: Pick<
    ExerciseSnapshot,
    'contentUnit' | 'targetText' | 'minimalPairText' | 'dialoguePrompt' | 'curriculumStage'
  >,
  currentStage?: string | null,
): number {
  const cleanTargetStage = currentStage?.trim() ?? '';
  const targetNum = STAGE_NUMBER_MAP[cleanTargetStage];
  if (!targetNum) return 0;
  const resolvedItemStage = inferCurriculumStage({
    contentUnit: exercise.contentUnit,
    targetText: exercise.targetText,
    minimalPairText: exercise.minimalPairText ?? null,
    dialoguePrompt: exercise.dialoguePrompt ?? null,
    curriculumStage: exercise.curriculumStage ?? null,
  });
  const itemNum = STAGE_NUMBER_MAP[resolvedItemStage] ?? 3;
  return Math.abs(itemNum - targetNum);
}

function resolveTopicKey(entry: Pick<CatalogExercise, 'topic' | 'slug'>): string {
  const cleanTopic = entry.topic?.trim();
  if (cleanTopic && cleanTopic.toLowerCase() !== 'general') {
    return cleanTopic.toLocaleLowerCase('vi-VN');
  }
  if (entry.slug && entry.slug.includes('.')) {
    const prefix = entry.slug.split('.')[0]?.trim();
    if (prefix) return prefix.toLowerCase();
  }
  return cleanTopic ? cleanTopic.toLocaleLowerCase('vi-VN') : 'general';
}

export function buildRecommendations(
  catalog: CatalogExercise[],
  sessions: ReportSession[],
  plan: RecommendationPlan | null,
  child: RecommendationChildContext,
  generatedAt: Date,
  mode?: string,
) {
  const fromUtc = new Date(generatedAt.getTime() - 14 * 86400000);
  const availablePool = catalog.filter(exercise => isExerciseAvailable(exercise, child.ageBand, mode));
  const hasExplicitStage = Boolean(
    child.currentStage && STAGE_NUMBER_MAP[child.currentStage.trim()],
  );
  const preferredLnInitial = resolvePreferredLnInitial(child.lnGameTelemetry);
  const hasLnTelemetry = Boolean(child.lnGameTelemetry);
  const useStratifiedTieBreak =
    availablePool.length > 20 || hasExplicitStage || hasLnTelemetry;

  const VALID_FOCUS_PAIRS = new Set<FocusPairGroup>([
    'l/n',
    'tr/ch',
    's/x',
    'r/d/gi',
    'ng/ngh',
    'c/k/q',
    'hỏi/ngã',
    'n/ng',
    't/c',
    'm/p',
  ]);
  const activeFocusPairs = Array.isArray(child.focusPhonemePairs)
    ? child.focusPhonemePairs
        .map(p => p.trim() as FocusPairGroup)
        .filter(p => VALID_FOCUS_PAIRS.has(p))
    : [];
  const hasActiveCodaFocus = activeFocusPairs.some(p => CODA_FOCUS_PAIR_SET.has(p));

  type PreindexedEligibleObservation = ReturnType<typeof effectiveObservation> & {
    sessionId: string;
    createdAt: Date;
  };
  const eligibleObservationsByExerciseVersion = new Map<string, PreindexedEligibleObservation[]>();
  const fromUtcMs = fromUtc.getTime();
  const toUtcMs = generatedAt.getTime();

  for (const session of sessions) {
    const snapshot = safeParseExerciseSnapshot(session.snapshot);
    if (!snapshot) continue;
    const key = `${snapshot.id}:${snapshot.version}`;
    for (const attempt of session.attempts) {
      const attemptMs = attempt.createdAt.getTime();
      if (!Number.isFinite(attemptMs) || attemptMs < fromUtcMs || attemptMs > toUtcMs) {
        continue;
      }
      const observation = effectiveObservation(attempt);
      if (!observation.eligible) continue;
      let bucket = eligibleObservationsByExerciseVersion.get(key);
      if (!bucket) {
        bucket = [];
        eligibleObservationsByExerciseVersion.set(key, bucket);
      }
      bucket.push({
        ...observation,
        sessionId: session.id,
        createdAt: attempt.createdAt,
      });
    }
  }

  for (const bucket of eligibleObservationsByExerciseVersion.values()) {
    bucket.sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime());
  }

  const sortedItems = availablePool
    .flatMap(entry => {
      const exercise = safeParseExerciseSnapshot(entry);
      if (!exercise) return [];
      const { approvalTier, slug } = entry;
      const observations =
        eligibleObservationsByExerciseVersion.get(`${exercise.id}:${exercise.version}`) ?? [];
      const misses = observations.filter(observation => observation.decision === 'NOT_MATCHED');
      const planIndex = plan?.exerciseIds.indexOf(exercise.id) ?? -1;
      const pinned = plan?.pinnedExerciseId === exercise.id;
      const repeatedMisses =
        misses.length >= 2 && new Set(misses.map(observation => observation.sessionId)).size >= 2;
      const reasonCode = pinned
        ? ('PINNED' as const)
        : repeatedMisses
          ? ('PRACTICE_AGAIN' as const)
          : planIndex >= 0
            ? ('PLAN' as const)
            : observations.length === 0
              ? ('COLD_START' as const)
              : ('MAINTAIN' as const);
      const reason = pinned
        ? 'Người lớn đã ghim bài này trong kế hoạch hiện hành.'
        : repeatedMisses
          ? 'Có ' +
            misses.length +
            ' / ' +
            observations.length +
            ' quan sát chưa khớp nội dung trong ít nhất 2 phiên; gợi ý luyện lại, không kết luận về phát âm.'
          : planIndex >= 0
            ? 'Bài số ' +
              (planIndex + 1) +
              ' trong kế hoạch hiện hành; chưa có đủ quan sát để ưu tiên luyện lại.'
            : observations.length === 0
              ? 'Chưa có quan sát hợp lệ cho phiên bản bài này trong 14 ngày. Gợi ý từ nội dung đã duyệt phù hợp nhóm tuổi.'
              : 'Tiếp tục làm quen với bài đã luyện; có ' +
                observations.length +
                ' quan sát hợp lệ trong 14 ngày, không suy diễn điểm yếu.';

      const tierOrder = approvalTier === 'SAMPLED' ? 1 : 0;
      const derivedCodaPair = hasActiveCodaFocus
        ? (deriveCodaMinimalFoil(exercise.targetText)?.codaPair ?? null)
        : null;
      const matchesChildFocus =
        activeFocusPairs.length > 0 &&
        activeFocusPairs.some(pair =>
          CODA_FOCUS_PAIR_SET.has(pair)
            ? entry.phonologicalPair === pair ||
              exercise.phonologicalPair === pair ||
              derivedCodaPair === pair
            : entry.phonologicalPair === pair ||
              matchesPhonologicalPairGroup(exercise.targetText, pair as PhonologicalPairGroup),
        );
      const focusRank = activeFocusPairs.length > 0 ? (matchesChildFocus ? 0 : 1) : 0;
      const lnDirectionRank = computeLnDirectionRank(exercise, preferredLnInitial);
      const stageDistance = computeStageProximityRank(exercise, child.currentStage);
      const topicKey = resolveTopicKey(entry);
      const hashKey = deterministicCandidateKey(
        child.id ?? child.ageBand,
        slug ?? exercise.targetText,
      );
      const focusPrefix = activeFocusPairs.length > 0 ? `${focusRank}:` : '';
      const tieKey = useStratifiedTieBreak
        ? `${focusRank}:${lnDirectionRank}:${stageDistance}:${tierOrder}:${hashKey}`
        : `${focusPrefix}${exercise.id}`;
      return [
        {
          exercise,
          reasonCode,
          reason,
          eligibleObservations: observations.length,
          matchedObservations: observations.length - misses.length,
          notMatchedObservations: misses.length,
          lastPracticedAt: observations.at(-1)?.createdAt.toISOString() ?? null,
          priority: pinned ? 0 : repeatedMisses ? 1 : planIndex >= 0 ? 2 : observations.length === 0 ? 3 : 4,
          planIndex: planIndex >= 0 ? planIndex : Number.MAX_SAFE_INTEGER,
          tieKey,
          focusRank,
          lnDirectionRank,
          stageDistance,
          tierOrder,
          matchesChildFocus,
          topicKey,
          hashKey,
        },
      ];
    })
    .sort(
      (left, right) =>
        left.priority - right.priority ||
        left.planIndex - right.planIndex ||
        (left.lastPracticedAt ?? '').localeCompare(right.lastPracticedAt ?? '') ||
        left.tieKey.localeCompare(right.tieKey),
    );

  let finalItems = sortedItems;
  if (availablePool.length > 20) {
    const fixedHead = sortedItems.filter(item => item.priority <= 2);
    const adaptiveTail = sortedItems.filter(item => item.priority >= 3);
    const neededDeckSlots = Math.max(0, 12 - fixedHead.length);

    if (neededDeckSlots > 0 && adaptiveTail.length > 0) {
      const practicedTopics = new Set<string>();
      for (const item of sortedItems) {
        if (item.eligibleObservations > 0 || item.priority <= 2) {
          practicedTopics.add(item.topicKey);
        }
      }

      const coldStartPool = adaptiveTail.filter(item => item.reasonCode === 'COLD_START');
      const maintainPool = adaptiveTail.filter(item => item.reasonCode === 'MAINTAIN');
      const discoveryPool = [...coldStartPool].sort((a, b) => {
        if (a.tierOrder !== b.tierOrder) return a.tierOrder - b.tierOrder;
        const freshA = practicedTopics.has(a.topicKey) ? 1 : 0;
        const freshB = practicedTopics.has(b.topicKey) ? 1 : 0;
        if (freshA !== freshB) return freshA - freshB;
        const nearStageA = a.stageDistance <= 1 ? 0 : a.stageDistance;
        const nearStageB = b.stageDistance <= 1 ? 0 : b.stageDistance;
        if (nearStageA !== nearStageB) return nearStageA - nearStageB;
        if (activeFocusPairs.length > 0 && a.matchesChildFocus !== b.matchesChildFocus) {
          return a.matchesChildFocus ? 1 : -1;
        }
        return a.hashKey.localeCompare(b.hashKey);
      });

      const pickedIds = new Set<string>(fixedHead.map(item => item.exercise.id));
      const deckTopics = new Set<string>(fixedHead.map(item => item.topicKey));
      let lastTopicKey = fixedHead.at(-1)?.topicKey ?? '';
      const interleavedTop: typeof sortedItems = [];

      const pickFocus = (): (typeof sortedItems)[number] | undefined => {
        const firstUnpicked = coldStartPool.find(c => !pickedIds.has(c.exercise.id));
        if (!firstUnpicked) return undefined;
        const bandKey = `${firstUnpicked.focusRank}:${firstUnpicked.lnDirectionRank}:${firstUnpicked.stageDistance}:${firstUnpicked.tierOrder}`;
        const unseenTopicInBand = coldStartPool.find(
          c =>
            !pickedIds.has(c.exercise.id) &&
            `${c.focusRank}:${c.lnDirectionRank}:${c.stageDistance}:${c.tierOrder}` === bandKey &&
            !deckTopics.has(c.topicKey),
        );
        if (unseenTopicInBand) return unseenTopicInBand;
        const nonAdjacentTopicInBand = coldStartPool.find(
          c =>
            !pickedIds.has(c.exercise.id) &&
            `${c.focusRank}:${c.lnDirectionRank}:${c.stageDistance}:${c.tierOrder}` === bandKey &&
            c.topicKey !== lastTopicKey,
        );
        return nonAdjacentTopicInBand ?? firstUnpicked;
      };

      const pickMaintain = (): (typeof sortedItems)[number] | undefined => {
        const firstMaintain = maintainPool.find(c => !pickedIds.has(c.exercise.id));
        if (!firstMaintain) return undefined;
        const nonAdjacentMaintain = maintainPool.find(
          c =>
            !pickedIds.has(c.exercise.id) &&
            c.lastPracticedAt === firstMaintain.lastPracticedAt &&
            c.topicKey !== lastTopicKey,
        );
        return nonAdjacentMaintain ?? firstMaintain;
      };

      const pickDiscovery = (): (typeof sortedItems)[number] | undefined => {
        const firstDiscovery = discoveryPool.find(c => !pickedIds.has(c.exercise.id));
        if (!firstDiscovery) return undefined;
        const bestTier = firstDiscovery.tierOrder;
        const trulyFresh = discoveryPool.find(
          c =>
            !pickedIds.has(c.exercise.id) &&
            c.tierOrder === bestTier &&
            !practicedTopics.has(c.topicKey) &&
            !deckTopics.has(c.topicKey),
        );
        if (trulyFresh) return trulyFresh;
        const unseenInDeck = discoveryPool.find(
          c => !pickedIds.has(c.exercise.id) && c.tierOrder === bestTier && !deckTopics.has(c.topicKey),
        );
        return unseenInDeck ?? firstDiscovery;
      };

      const targetCount = Math.min(neededDeckSlots, adaptiveTail.length);
      for (let slotIdx = 0; slotIdx < targetCount; slotIdx += 1) {
        const role = ADAPTIVE_12_SLOT_SCHEDULE[slotIdx % ADAPTIVE_12_SLOT_SCHEDULE.length];
        let chosen: (typeof sortedItems)[number] | undefined;
        if (role === 'MAINTAIN') {
          chosen = pickMaintain() ?? pickFocus() ?? pickDiscovery();
        } else if (role === 'DISCOVERY') {
          chosen = pickDiscovery() ?? pickFocus() ?? pickMaintain();
        } else {
          chosen = pickFocus() ?? pickMaintain() ?? pickDiscovery();
        }
        if (!chosen) break;
        pickedIds.add(chosen.exercise.id);
        deckTopics.add(chosen.topicKey);
        lastTopicKey = chosen.topicKey;
        interleavedTop.push(chosen);
      }

      const remainingTail = adaptiveTail.filter(item => !pickedIds.has(item.exercise.id));
      finalItems = [...fixedHead, ...interleavedTop, ...remainingTail];
    }
  }

  return RecommendationResponse.parse({
    generatedAt: generatedAt.toISOString(),
    ruleVersion: 'practice-recommendation-v1',
    calibrated: false,
    dataEpoch: child.dataEpoch,
    planRevision: plan?.revision ?? 0,
    availableExercises: finalItems.slice(0, 200).map(item => item.exercise),
    window: { fromUtc: fromUtc.toISOString(), toUtc: generatedAt.toISOString(), days: 14 },
    items: finalItems
      .slice(0, 12)
      .map(
        (
          {
            priority,
            planIndex,
            tieKey,
            focusRank,
            lnDirectionRank,
            stageDistance,
            tierOrder,
            matchesChildFocus,
            topicKey,
            hashKey,
            ...item
          },
          index,
        ) => ({ ...item, rank: index + 1 }),
      ),
  });
}
