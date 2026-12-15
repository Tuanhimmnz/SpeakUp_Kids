import {
  AttemptResponse,
  AuthResponse,
  CANONICAL_PHONEME_GROUPS_10,
  CURRICULUM_STAGES,
  CURRICULUM_STAGE_META,
  CreateAttemptResponse,
  DEFAULT_ARTICULATORY_CUES_BY_PAIR,
  DialectMode,
  Exercise,
  HealthResponse,
  OtpAuthResultResponse,
  SessionResponse,
  TERMINAL_STATES,
  analyzeVietnameseText,
  analyzeVietnameseUtteranceAlignment,
  assessMicPreflightLevel,
  buildVietnamesePhonologicalCompanionHint,
  canonicalizeVietnameseTextOrthography,
  computeEncouragingAiScore,
  deriveCodaMinimalFoil,
  detectPhonologicalPairGroup,
  inferCurriculumStage,
  mapFeedbackToChildView,
  matchesPhonologicalPairGroup,
  normalizeVietnameseText,
  sanitizeObservedTranscriptForCompanion,
  selectCompanionDisplayTips,
  shuffleDeckDeterministic,
  sortExercisesPedagogically,
  type AgeBandType,
  type ArticulatoryCueInfo,
  type ChildFeedbackInputCode,
  type ContentUnitType,
  type CurriculumStageMeta,
  type CurriculumStageType,
  type DialectModeType,
  type EncouragingAiScoreResult,
  type ExerciseSortModeType,
  type GameTargetItem,
  type InteractionModeType,
  type MicPreflightAssessment,
  type PhonemeContrastGroup10Type,
  type PhonologicalPairGroup,
  type SortableCurriculumExercise,
  type SyllableAlignmentStatus,
  type UtteranceAlignmentResult,
  type VietnamesePhonologicalCompanionHint,
} from '@speakup/contracts';
import type { z } from 'zod';
import { DEFAULT_API_BASE, normalizeMobileCatalogRequestPath } from './api-base';
import { shouldHideTargetTextInChildMode } from './components/ui-kit-logic';
import {
  isOfflineCatalogFallbackEligibleError,
  sanitizePublicChildExercises,
  sharedMobileOfflineCatalogCache,
  type MobileOfflinePublicCatalogCache,
} from './offline-catalog-cache';

export { normalizeMobileCatalogRequestPath };

export type ExerciseModeFilter = 'ALL' | InteractionModeType;
export type ExerciseUnitFilter = 'ALL' | ContentUnitType;
export type ExercisePairFilter = 'ALL' | PhonemeContrastGroup10Type;
export type ExerciseStageFilter = 'ALL' | CurriculumStageType;

export const MOBILE_STAGE_CHIPS: readonly {
  id: ExerciseStageFilter;
  label: string;
  shortLabel: string;
}[] = [
  { id: 'ALL', label: 'Mọi bậc tháp', shortLabel: 'Mọi bậc' },
  ...CURRICULUM_STAGES.map(stageId => ({
    id: stageId,
    label: CURRICULUM_STAGE_META[stageId].shortLabel,
    shortLabel: `Bậc ${CURRICULUM_STAGE_META[stageId].levelNumber}`,
  })),
];

export function isMobileAdminOrStudioRole(
  role?: string | null,
): role is 'ADMIN' | 'CONTENT_EDITOR' {
  return role === 'ADMIN' || role === 'CONTENT_EDITOR';
}

export function resolveMobileChildStageBadge(currentStage?: string | null): string | null {
  if (!currentStage) return null;
  if ((CURRICULUM_STAGES as readonly string[]).includes(currentStage)) {
    return CURRICULUM_STAGE_META[currentStage as CurriculumStageType].shortLabel;
  }
  return null;
}

export const MOBILE_PHONOLOGICAL_PAIR_CHIPS: readonly {
  id: ExercisePairFilter;
  label: string;
}[] = [
  { id: 'ALL', label: 'Mọi cặp âm' },
  { id: 'l/n', label: 'l / n' },
  { id: 'tr/ch', label: 'tr / ch' },
  { id: 's/x', label: 's / x' },
  { id: 'r/d/gi', label: 'r / d / gi' },
  { id: 'ng/ngh', label: 'ng / ngh' },
  { id: 'c/k/q', label: 'c / k / q' },
  { id: 'hỏi/ngã', label: 'Hỏi / Ngã' },
  { id: 'n/ng', label: '-n / -ng' },
  { id: 't/c', label: '-t / -c' },
  { id: 'm/p', label: '-m / -p' },
];

export const DEFAULT_PAIR_CUES: Readonly<Record<string, ArticulatoryCueInfo>> = {
  ...DEFAULT_ARTICULATORY_CUES_BY_PAIR,
  'n/ng': {
    pairKey: 'n/ng',
    title: 'Phân biệt Âm cuối -N và -NG',
    tonguePlacement:
      'Âm cuối -N: đầu lưỡi nâng nhẹ chạm lợi trên khi khép tiếng. Âm cuối -NG: đầu lưỡi hạ thấp, gốc lưỡi nâng nhẹ chạm vòm mềm.',
    lipShape: 'Môi giữ mở tự nhiên đến cuối vần, không khép chặt hai môi.',
    airflowGuide: 'Giữ tiếng ngân mũi êm và gọn ở cuối từ.',
    mouthAsset4d: '/assets/4d/mouth-n-nasal-4d.png',
    parentCoachTip:
      'Làm mẫu chậm đôi từ bàn và bàng để bé quan sát đầu lưỡi chạm lợi trên ở -n và mở thoáng khoang miệng ở -ng.',
  },
  't/c': {
    pairKey: 't/c',
    title: 'Phân biệt Âm cuối -T và -C',
    tonguePlacement:
      'Âm cuối -T: đầu lưỡi chạm nhanh lên lợi trên để khép âm gọn. Âm cuối -C: gốc lưỡi khép nhẹ ở vòm mềm phía trong.',
    lipShape:
      'Môi mở vừa theo nguyên âm, với o, ô, u ở -C hai môi hơi tròn nhẹ khi khép tiếng.',
    airflowGuide: 'Dứt hơi gọn ở cuối tiếng, không bật thêm hơi thừa sau khi khép.',
    mouthAsset4d: '/assets/4d/mouth-dental-ch-x-4d.png',
    parentCoachTip:
      'Đọc đối chiếu chậm hạt mít và hạt thóc ở tốc độ 0.8x để bé nghe rõ nhịp khép đầu lưỡi (-t) và gốc lưỡi (-c).',
  },
  'm/p': {
    pairKey: 'm/p',
    title: 'Phân biệt Âm cuối -M và -P',
    tonguePlacement: 'Lưỡi thả lỏng tự nhiên trong khoang miệng theo nguyên âm đứng trước.',
    lipShape:
      'Cả hai âm đều khép hai môi ở cuối từ: -M khép môi mềm mại, -P khép môi gọn và dứt nhanh.',
    airflowGuide:
      'Âm -M giữ tiếng ngân nhẹ qua mũi khi môi khép; âm -P ngắt luồng hơi gọn ngay khi hai môi chạm nhau.',
    mouthAsset4d: '/assets/4d/mouth-l-alveolar-4d.png',
    parentCoachTip:
      'Cho bé nhìn gương khi đọc quả cam (-m ngân êm) và cái hộp (-p dứt gọn) để thấy rõ nhịp khép hai môi.',
  },
};

export const MOBILE_DEFAULT_EXERCISE_SORT_MODE: ExerciseSortModeType = 'featured';

export const MOBILE_DIALECT_MODE_LABELS: Readonly<Record<DialectModeType, string>> = {
  STANDARD_SCHOOL: 'Phổ thông học đường',
  NORTH_HOME: 'Phương ngữ Bắc',
  CENTRAL_HOME: 'Phương ngữ Trung',
  SOUTH_HOME: 'Phương ngữ Nam',
};

export function resolveMobileChildDialectBadge(dialectMode?: string | null): string | null {
  if (!dialectMode) return null;
  const parsed = DialectMode.safeParse(dialectMode);
  return parsed.success ? MOBILE_DIALECT_MODE_LABELS[parsed.data] : null;
}

export function buildMobileExerciseCatalogPath(options?: {
  sort?: ExerciseSortModeType | null;
  ageBand?: AgeBandType | null;
  stage?: ExerciseStageFilter | null;
  pair?: ExercisePairFilter | null;
  search?: string | null;
}): string {
  const params = new URLSearchParams();
  params.set('sort', options?.sort ?? MOBILE_DEFAULT_EXERCISE_SORT_MODE);
  if (options?.ageBand) params.set('ageBand', options.ageBand);
  if (options?.stage && options.stage !== 'ALL') params.set('stage', options.stage);
  if (options?.pair && options.pair !== 'ALL') params.set('pair', options.pair);
  if (options?.search && options.search.trim().length > 0) {
    params.set('search', options.search.trim());
  }
  return `/exercises?${params.toString()}`;
}

export type MobileFeaturedSortableExercise = SortableCurriculumExercise & {
  readonly storyBranches?: readonly { readonly label?: string }[] | null;
};

export function sortMobileExercisesFeaturedV39<T extends MobileFeaturedSortableExercise>(
  items: readonly T[],
  sortMode: ExerciseSortModeType = MOBILE_DEFAULT_EXERCISE_SORT_MODE,
): T[] {
  if (items.length <= 1 || sortMode !== 'featured') {
    return sortExercisesPedagogically(items, sortMode);
  }
  type Carrier = SortableCurriculumExercise & { readonly __origIdx: number };
  const carriers: Carrier[] = items.map((item, idx) => {
    const img = item.promptImage?.trim() ?? '';
    const effectiveImg = img.startsWith('/illustrations/v39-expanded/')
      ? `/illustrations/v37-diverse/${img.slice('/illustrations/v39-expanded/'.length)}`
      : img.startsWith('/illustrations/v40-mega/')
        ? `/illustrations/v37-diverse/${img.slice('/illustrations/v40-mega/'.length)}`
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

const MOBILE_CODA_RHYME_RE = /^([aăâeêioôơuưy]{1,3})(ch|ng|nh|c|m|n|p|t|)$/u;

export function matchesMobilePhonemePairFilter(
  entry: { targetText: string; phonologicalPair?: string | null },
  pair: ExercisePairFilter,
): boolean {
  if (pair === 'ALL') return true;
  const explicit = (entry.phonologicalPair ?? '').trim().toLowerCase();
  if (explicit === pair) return true;
  if (pair === 'n/ng' || pair === 't/c' || pair === 'm/p') {
    if (deriveCodaMinimalFoil(entry.targetText)?.codaPair === pair) return true;
    const analysis = analyzeVietnameseText(entry.targetText);
    if (!analysis.valid) return false;
    return analysis.syllables.some(syl => {
      const m = MOBILE_CODA_RHYME_RE.exec(syl.rhyme);
      const coda = m?.[2] ?? '';
      if (pair === 'n/ng') return coda === 'n' || coda === 'ng';
      if (pair === 't/c') return coda === 't' || coda === 'c';
      return coda === 'm' || coda === 'p';
    });
  }
  return matchesPhonologicalPairGroup(entry.targetText, pair as PhonologicalPairGroup);
}

export function buildFilteredMobileDeck(
  pool: readonly z.infer<typeof Exercise>[],
  mode: ExerciseModeFilter,
  unit: ExerciseUnitFilter,
  seed: number | null,
  pair: ExercisePairFilter = 'ALL',
  stage: ExerciseStageFilter = 'ALL',
  sortMode: ExerciseSortModeType = MOBILE_DEFAULT_EXERCISE_SORT_MODE,
): z.infer<typeof Exercise>[] {
  const filtered = pool.filter(
    entry =>
      (mode === 'ALL' || entry.interactionMode === mode) &&
      (unit === 'ALL' || entry.contentUnit === unit) &&
      matchesMobilePhonemePairFilter(entry, pair) &&
      (stage === 'ALL' || inferCurriculumStage(entry) === stage),
  );
  const sorted = sortMobileExercisesFeaturedV39(filtered, sortMode);
  return seed === null ? sorted : shuffleDeckDeterministic(sorted, seed);
}

export function buildMobileCompanionHintForAdult(params: {
  targetText: string;
  acceptedAnswers?: readonly string[];
  adultSectionUnlocked: boolean;
  childConsentActive?: boolean;
}): {
  hint: VietnamesePhonologicalCompanionHint;
  displayTips: string[];
} | null {
  if (!params.adultSectionUnlocked || !params.childConsentActive) {
    return null;
  }
  if (!params.targetText.trim()) {
    return null;
  }
  const hint = buildVietnamesePhonologicalCompanionHint({
    targetText: params.targetText,
    acceptedAnswers: params.acceptedAnswers,
    audience: 'ADULT_COMPANION_ONLY',
  });
  return {
    hint,
    displayTips: selectCompanionDisplayTips(hint, 4),
  };
}

export function computeMobileShowableAiScore(
  exercise: z.infer<typeof Exercise> | undefined,
  attempt: z.infer<typeof AttemptResponse> | null,
): EncouragingAiScoreResult {
  if (!attempt) {
    return computeEncouragingAiScore({ hasAttempt: false });
  }
  return computeEncouragingAiScore({
    targetText: exercise?.targetText ?? null,
    acceptedAnswers: exercise?.acceptedAnswers ?? null,
    jobStatus: attempt.jobStatus,
    feedbackCode: attempt.evaluation?.feedbackCode ?? attempt.feedbackCode,
    transcript: attempt.speech?.transcript ?? null,
    speechDetected: attempt.speech?.quality?.speechDetected ?? null,
    hasAttempt: true,
  });
}

export function resolveMobileExerciseStageMeta(
  exercise: Pick<
    z.infer<typeof Exercise>,
    'targetText' | 'contentUnit' | 'minimalPairText' | 'dialoguePrompt' | 'curriculumStage'
  >,
): CurriculumStageMeta {
  return CURRICULUM_STAGE_META[inferCurriculumStage(exercise)];
}

export interface MobileArticulatoryCueView {
  pairKey: string;
  title: string;
  tonguePlacement: string;
  lipShape: string;
  airflowGuide: string;
  parentCoachTip: string;
}

export function resolveMobileArticulatoryCue(
  exercise: Pick<
    z.infer<typeof Exercise>,
    'interactionMode' | 'targetText' | 'phonologicalPair' | 'articulatoryCue'
  >,
): MobileArticulatoryCueView | null {
  if (shouldHideTargetTextInChildMode(exercise.interactionMode)) {
    return null;
  }
  const detectedInitialOrTone = detectPhonologicalPairGroup(exercise.targetText);
  const derivedCodaPair = deriveCodaMinimalFoil(exercise.targetText)?.codaPair ?? null;
  const pairKey =
    exercise.phonologicalPair &&
    (CANONICAL_PHONEME_GROUPS_10 as readonly string[]).includes(exercise.phonologicalPair) &&
    DEFAULT_PAIR_CUES[exercise.phonologicalPair]
      ? exercise.phonologicalPair
      : exercise.phonologicalPair && DEFAULT_PAIR_CUES[exercise.phonologicalPair]
        ? exercise.phonologicalPair
        : detectedInitialOrTone !== 'other'
          ? detectedInitialOrTone
          : (derivedCodaPair ?? 'other');
  const fallback = DEFAULT_PAIR_CUES[pairKey] ?? DEFAULT_PAIR_CUES.other!;
  const customCue = exercise.articulatoryCue;
  if (
    customCue &&
    (customCue.tonguePlacement ||
      customCue.lipShape ||
      customCue.airflowGuide ||
      customCue.tongueVi ||
      customCue.lipsVi ||
      customCue.airflowVi)
  ) {
    return {
      pairKey,
      title: customCue.title ?? fallback.title,
      tonguePlacement: customCue.tonguePlacement ?? customCue.tongueVi ?? fallback.tonguePlacement,
      lipShape: customCue.lipShape ?? customCue.lipsVi ?? fallback.lipShape,
      airflowGuide: customCue.airflowGuide ?? customCue.airflowVi ?? fallback.airflowGuide,
      parentCoachTip: customCue.parentCoachTip ?? fallback.parentCoachTip,
    };
  }
  return {
    pairKey: fallback.pairKey,
    title: fallback.title,
    tonguePlacement: fallback.tonguePlacement,
    lipShape: fallback.lipShape,
    airflowGuide: fallback.airflowGuide,
    parentCoachTip: fallback.parentCoachTip,
  };
}

export const MOBILE_SYLLABLE_STATUS_LABELS: Readonly<Record<SyllableAlignmentStatus, string>> = {
  EXACT: 'Khớp rõ',
  TONE_SHIFT: 'Lưu ý dấu thanh',
  INITIAL_SHIFT: 'Lưu ý âm đầu',
  RHYME_NEAR: 'Gần khớp vần',
  MISSED: 'Chưa thu kịp',
};

export interface MobilePracticeSyllableChip {
  index: number;
  targetSyllable: string;
  observedSyllable: string | null;
  status: SyllableAlignmentStatus;
  statusLabel: string;
}

export interface MobilePracticeAlignmentView {
  overallOutcome: UtteranceAlignmentResult['overallOutcome'];
  articulatoryTip: string;
  detectedConfusionPair: string | null;
  chips: MobilePracticeSyllableChip[];
}

export function buildMobilePracticeAlignmentView(params: {
  exercise: Pick<z.infer<typeof Exercise>, 'interactionMode' | 'targetText' | 'acceptedAnswers'>;
  attempt: z.infer<typeof AttemptResponse> | null;
  childAgeBand?: string;
}): MobilePracticeAlignmentView | null {
  const { exercise, attempt, childAgeBand } = params;
  if (!attempt) return null;
  const isTechnicalOrCancelled =
    attempt.jobStatus === 'FAILED' ||
    attempt.jobStatus === 'TIMED_OUT' ||
    attempt.jobStatus === 'CANCELLED' ||
    attempt.jobStatus === 'EXPIRED' ||
    attempt.feedbackCode === 'TECHNICAL_ERROR' ||
    attempt.feedbackCode === 'CANCELLED';
  if (isTechnicalOrCancelled) return null;
  if (exercise.interactionMode === 'PICTURE_NAMING' && attempt.jobStatus !== 'COMPLETED') {
    return null;
  }
  const cleanObserved = sanitizeObservedTranscriptForCompanion(attempt.speech?.transcript);
  const ageBand: AgeBandType = childAgeBand === '7-8' ? '7-8' : '4-6';
  const alignment = analyzeVietnameseUtteranceAlignment(
    exercise.targetText,
    cleanObserved,
    ageBand,
    exercise.acceptedAnswers,
  );
  if (alignment.syllables.length === 0) return null;
  return {
    overallOutcome: alignment.overallOutcome,
    articulatoryTip: alignment.articulatoryTip,
    detectedConfusionPair: alignment.detectedConfusionPair,
    chips: alignment.syllables.map(syl => ({
      index: syl.index,
      targetSyllable: syl.targetSyllable,
      observedSyllable: sanitizeObservedTranscriptForCompanion(syl.observedSyllable),
      status: syl.status,
      statusLabel: MOBILE_SYLLABLE_STATUS_LABELS[syl.status],
    })),
  };
}

export type Gateway = {
  request(
    path: string,
    method?: string,
    body?: unknown,
    headers?: Record<string, string>,
    signal?: AbortSignal,
  ): Promise<unknown>;
};

export type Capture = {
  permission(): Promise<boolean>;
  prepare(): Promise<void>;
  record(): void;
  stop(): Promise<string>;
  discard(): Promise<void>;
  remove(uri: string): Promise<void>;
};

export type PracticePhase =
  | 'IDLE'
  | 'PREPARING'
  | 'RECORDING'
  | 'UPLOADING'
  | 'WAITING'
  | 'FEEDBACK'
  | 'ERROR'
  | 'INTERRUPTED'
  | 'CLOSED';

type Phase = PracticePhase;
type AttemptResult = z.infer<typeof AttemptResponse>;
type ExerciseItem = z.infer<typeof Exercise>;
type View = { phase: Phase; error: string; result: AttemptResult | null };

export class Practice {
  private view: View = { phase: 'IDLE', error: '', result: null };
  private listeners = new Set<() => void>();
  private epoch = 0;
  private sessionId: string | null = null;
  private key: string | null = null;
  private attemptId: string | null = null;
  private uri: string | null = null;
  private cleanupFailed = false;
  private pendingWork = false;
  private closing = false;
  private closingSeq = 0;
  private activeAbortController: AbortController | null = null;
  private flowAbortController: AbortController | null = null;

  private resetFlowSignal(): AbortSignal {
    this.flowAbortController?.abort();
    const ctrl = new AbortController();
    this.flowAbortController = ctrl;
    return ctrl.signal;
  }

  constructor(
    private api: Gateway,
    private capture: Capture,
    private context: { childId: string; exerciseId: string },
    private uuid: () => string,
  ) { }
  snapshot = () => this.view;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private show(phase: Phase, error = '', result = this.view.result) {
    this.view = { phase, error, result };
    this.listeners.forEach(listener => listener());
  }
  private fail(error: unknown) {
    this.show(
      'ERROR',
      error instanceof Error && /^[A-Z_]+$/.test(error.message)
        ? error.message
        : error instanceof Error && error.name === 'ZodError'
          ? 'INVALID_SERVER_RESPONSE'
          : 'RECORDER_ERROR',
    );
  }

  async start(): Promise<void> {
    if (
      this.pendingWork ||
      this.closing ||
      this.cleanupFailed ||
      !['IDLE', 'FEEDBACK', 'INTERRUPTED', 'ERROR'].includes(this.view.phase)
    )
      return;
    if (this.uri) return this.retry();
    const epoch = ++this.epoch;
    const flowSignal = this.resetFlowSignal();
    this.pendingWork = true;
    this.show('PREPARING', '', null);
    try {
      const granted = await this.capture.permission();
      if (!granted && epoch !== this.epoch && this.view.phase === 'INTERRUPTED') {
        this.show('ERROR', 'MIC_PERMISSION_DENIED');
        return;
      }
      if (epoch !== this.epoch) return;
      if (!granted) throw new Error('MIC_PERMISSION_DENIED');
      if (!this.sessionId) {
        const session = SessionResponse.parse(
          await this.api.request('/sessions', 'POST', this.context, undefined, flowSignal),
        );
        if (epoch !== this.epoch) {
          try {
            await this.api.request('/sessions/' + session.id + '/cancellation', 'PUT');
          } catch { }
          return;
        }
        this.sessionId = session.id;
      }
      this.key ??= this.uuid();
      const reservation = CreateAttemptResponse.parse(
        await this.api.request(
          '/attempts',
          'POST',
          { sessionId: this.sessionId },
          { 'Idempotency-Key': this.key },
          flowSignal,
        ),
      );
      if (epoch !== this.epoch) return;
      this.attemptId = reservation.attemptId;
      if (!['PENDING_UPLOAD', 'UPLOAD_FAILED'].includes(reservation.jobStatus)) {
        this.key = null;
        this.show('ERROR', 'RESERVATION_CLOSED');
        return;
      }
      await this.capture.prepare();
      if (epoch !== this.epoch) {
        await this.capture.discard();
        return;
      }
      this.capture.record();
      this.show('RECORDING');
    } catch (error) {
      if (epoch === this.epoch) {
        try {
          await this.capture.discard();
        } catch {
          this.cleanupFailed = true;
          if (epoch === this.epoch) this.show('ERROR', 'LOCAL_CLEANUP_FAILED');
          return;
        }
        if (epoch !== this.epoch) return;
        if (error instanceof Error && error.message === 'SESSION_CLOSED') {
          this.sessionId = null;
          this.key = null;
          this.attemptId = null;
        }
        this.fail(error);
      }
    } finally {
      if (epoch === this.epoch) this.pendingWork = false;
    }
  }

  async stop() {
    if (this.view.phase !== 'RECORDING' || this.pendingWork) return;
    this.pendingWork = true;
    const epoch = this.epoch;
    this.show('UPLOADING');
    try {
      const uri = await this.capture.stop();
      if (epoch !== this.epoch) {
        await this.capture.remove(uri);
        return;
      }
      this.uri = uri;
      await this.sendAndPoll(epoch);
    } catch (error) {
      if (epoch === this.epoch) this.fail(error);
    } finally {
      if (epoch === this.epoch) this.pendingWork = false;
    }
  }

  private async sendAndPoll(epoch: number) {
    if (!this.attemptId) throw new Error('NO_RESERVATION');
    const flowSignal = this.flowAbortController?.signal;
    let result = AttemptResponse.parse(
      await this.api.request('/attempts/' + this.attemptId + '?view=child', 'GET', undefined, undefined, flowSignal),
    );
    if (epoch !== this.epoch) return;
    if (['PENDING_UPLOAD', 'UPLOAD_FAILED'].includes(result.jobStatus)) {
      if (!this.uri) throw new Error('RECORDING_DISCARDED');
      this.show('UPLOADING');
      this.activeAbortController?.abort();
      const uploadAbort = new AbortController();
      this.activeAbortController = uploadAbort;
      try {
        result = AttemptResponse.parse(
          await this.api.request(
            '/attempts/' + this.attemptId + '/audio?view=child',
            'PUT',
            { recordingUri: this.uri },
            undefined,
            uploadAbort.signal,
          ),
        );
      } finally {
        if (this.activeAbortController === uploadAbort) {
          this.activeAbortController = null;
        }
      }
    }
    for (let iteration = 0; iteration < 45 && epoch === this.epoch; iteration++) {
      if (TERMINAL_STATES.has(result.jobStatus)) {
        if (this.uri) {
          try {
            await this.capture.remove(this.uri);
          } catch { }
        }
        this.uri = null;
        this.key = null;
        this.attemptId = null;
        if (epoch === this.epoch) this.show('FEEDBACK', '', result);
        return;
      }
      this.show('WAITING');
      await new Promise<void>(resolve => {
        const delayMs = Math.min(1000 + iteration * 200, 3000);
        const timer = setTimeout(resolve, delayMs);
        if (flowSignal) {
          if (flowSignal.aborted) {
            clearTimeout(timer);
            resolve();
          } else {
            flowSignal.addEventListener(
              'abort',
              () => {
                clearTimeout(timer);
                resolve();
              },
              { once: true },
            );
          }
        }
      });
      if (epoch !== this.epoch) return;
      result = AttemptResponse.parse(
        await this.api.request('/attempts/' + this.attemptId + '?view=child', 'GET', undefined, undefined, flowSignal),
      );
    }
    if (epoch === this.epoch) throw new Error('RESULT_PENDING');
  }

  async retry(): Promise<void> {
    if (this.pendingWork || this.closing || this.cleanupFailed) return;
    if (!this.attemptId) return this.start();
    this.pendingWork = true;
    const epoch = this.epoch;
    try {
      await this.sendAndPoll(epoch);
    } catch (error) {
      if (epoch === this.epoch) this.fail(error);
    } finally {
      if (epoch === this.epoch) this.pendingWork = false;
    }
  }

  async close(action: 'completion' | 'cancellation') {
    if (this.pendingWork || this.closing || this.view.phase === 'RECORDING') return;
    this.closing = true;
    const seq = ++this.closingSeq;
    const epoch = this.epoch;
    try {
      if (this.sessionId)
        await this.api.request('/sessions/' + this.sessionId + '/' + action, 'PUT');
      if (epoch !== this.epoch || seq !== this.closingSeq) return;
      await this.capture.discard();
      if (epoch !== this.epoch || seq !== this.closingSeq) return;
      this.sessionId = null;
      this.key = null;
      this.attemptId = null;
      this.uri = null;
      this.show('CLOSED');
    } catch (error) {
      if (epoch === this.epoch && seq === this.closingSeq) this.fail(error);
    } finally {
      if (seq === this.closingSeq) this.closing = false;
    }
  }

  async interrupt(reason = 'RECORDING_DISCARDED') {
    this.epoch++;
    this.activeAbortController?.abort();
    this.activeAbortController = null;
    this.flowAbortController?.abort();
    this.flowAbortController = null;
    this.pendingWork = false;
    this.closing = true;
    const seq = ++this.closingSeq;
    const sessionId = this.sessionId;
    const staleUri = this.uri;
    this.sessionId = null;
    this.key = null;
    this.attemptId = null;
    this.uri = null;
    this.show('INTERRUPTED', reason, null);
    try {
      try {
        await this.capture.discard();
        if (staleUri) {
          try {
            await this.capture.remove(staleUri);
          } catch {}
        }
      } catch {
        if (seq === this.closingSeq) {
          this.cleanupFailed = true;
          this.show('ERROR', 'LOCAL_CLEANUP_FAILED', null);
        }
      }
      if (sessionId)
        try {
          await this.api.request('/sessions/' + sessionId + '/cancellation', 'PUT');
        } catch { }
    } finally {
      if (seq === this.closingSeq) this.closing = false;
    }
  }

  async recoverAfterAudioInterruption(rearmStart = true): Promise<boolean> {
    if (
      this.pendingWork ||
      this.closing ||
      this.cleanupFailed ||
      !isRecoverableMobileAudioInterruption({
        phase: this.view.phase,
        error: this.view.error,
      })
    ) {
      return false;
    }
    const staleUri = this.uri;
    this.uri = null;
    this.key = null;
    this.attemptId = null;
    try {
      await this.capture.discard();
      if (staleUri) {
        try {
          await this.capture.remove(staleUri);
        } catch {}
      }
    } catch {
      this.cleanupFailed = true;
      this.show('ERROR', 'LOCAL_CLEANUP_FAILED', null);
      return false;
    }
    this.show('IDLE', '', null);
    if (rearmStart) {
      await this.start();
    }
    return true;
  }
}

export function generateClientUUID(
  cryptoSource: {
    randomUUID?: () => string;
    getRandomValues?: (array: Uint8Array<ArrayBuffer>) => Uint8Array<ArrayBuffer>;
  } | null = typeof globalThis.crypto !== 'undefined' ? globalThis.crypto : null,
): string {
  if (typeof cryptoSource?.randomUUID === 'function') {
    return cryptoSource.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof cryptoSource?.getRandomValues === 'function') {
    cryptoSource.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

const NATIVE_ITEM_ILLUSTRATION_SVG_RE = /(\/illustrations\/items\/[a-z0-9-]+)\.svg$/i;

export function resolveMobileAssetUrl(
  assetPath: string | null | undefined,
  apiBaseUrl?: string,
  platformOs: string = 'native',
): string | null {
  if (typeof assetPath !== 'string' || !assetPath.trim()) return null;
  const trimmed = assetPath.trim();
  const maybeRewritten =
    platformOs !== 'web'
      ? trimmed.replace(NATIVE_ITEM_ILLUSTRATION_SVG_RE, '$1.png')
      : trimmed;
  if (/^https?:\/\//i.test(maybeRewritten)) return maybeRewritten;
  const rawBase = (apiBaseUrl ?? DEFAULT_API_BASE).trim();
  const originBase = rawBase.replace(/\/v1\/?$/, '').replace(/\/+$/, '');
  const normalizedPath = maybeRewritten.startsWith('/') ? maybeRewritten : `/${maybeRewritten}`;
  return `${originBase}${normalizedPath}`;
}

export interface MobileMinimalPairContrastView {
  targetText: string;
  foilText: string | null;
  minimalPairAudioUrl: string | null;
  minimalPairImageUrl: string | null;
  southernModelAudioUrl: string | null;
  standardModelAudioUrl: string | null;
  primaryModelAudioUrl: string | null;
  preferSouthernPrimary: boolean;
  contrastHeaderLabel: string;
  foilHintLabel: string | null;
  playContrastAudioLabel: string;
  playSouthernAudioLabel: string;
}

export function resolveMobilePrimaryModelAudioUrl(
  exercise: Pick<z.infer<typeof Exercise>, 'modelAudio' | 'southernModelAudio'>,
  options?: {
    dialectMode?: string | null;
    apiBaseUrl?: string;
    platformOs?: string;
  },
): string | null {
  const southernUrl = resolveMobileAssetUrl(
    exercise.southernModelAudio,
    options?.apiBaseUrl,
    options?.platformOs,
  );
  const standardUrl = resolveMobileAssetUrl(
    exercise.modelAudio,
    options?.apiBaseUrl,
    options?.platformOs,
  );
  if (options?.dialectMode === 'SOUTH_HOME' && southernUrl) {
    return southernUrl;
  }
  return standardUrl ?? southernUrl;
}

export function resolveMobileMinimalPairContrast(
  exercise: Pick<
    z.infer<typeof Exercise>,
    | 'interactionMode'
    | 'targetText'
    | 'modelAudio'
    | 'minimalPairText'
    | 'minimalPairAudio'
    | 'minimalPairImage'
    | 'southernModelAudio'
  >,
  options?: {
    dialectMode?: string | null;
    apiBaseUrl?: string;
    platformOs?: string;
  },
): MobileMinimalPairContrastView | null {
  if (shouldHideTargetTextInChildMode(exercise.interactionMode)) {
    return null;
  }
  const targetText = exercise.targetText.trim();
  const foilText = exercise.minimalPairText?.trim() || null;
  const minimalPairAudioUrl = resolveMobileAssetUrl(
    exercise.minimalPairAudio,
    options?.apiBaseUrl,
    options?.platformOs,
  );
  const minimalPairImageUrl = resolveMobileAssetUrl(
    exercise.minimalPairImage,
    options?.apiBaseUrl,
    options?.platformOs,
  );
  const southernModelAudioUrl = resolveMobileAssetUrl(
    exercise.southernModelAudio,
    options?.apiBaseUrl,
    options?.platformOs,
  );
  const standardModelAudioUrl = resolveMobileAssetUrl(
    exercise.modelAudio,
    options?.apiBaseUrl,
    options?.platformOs,
  );
  if (!foilText && !minimalPairAudioUrl && !southernModelAudioUrl) {
    return null;
  }
  const preferSouthernPrimary =
    options?.dialectMode === 'SOUTH_HOME' && Boolean(southernModelAudioUrl);
  const primaryModelAudioUrl = preferSouthernPrimary
    ? southernModelAudioUrl
    : (standardModelAudioUrl ?? southernModelAudioUrl);
  return {
    targetText,
    foilText,
    minimalPairAudioUrl,
    minimalPairImageUrl,
    southernModelAudioUrl,
    standardModelAudioUrl,
    primaryModelAudioUrl,
    preferSouthernPrimary,
    contrastHeaderLabel: foilText
      ? `Đối chiếu cặp âm: ${targetText} · ${foilText}`
      : 'Đối chiếu giọng mẫu miền Nam',
    foilHintLabel: foilText ? `Đối âm: ${foilText}` : null,
    playContrastAudioLabel: 'Nghe đối âm',
    playSouthernAudioLabel: 'Nghe mẫu miền Nam',
  };
}

const PHASE_LABELS: Record<PracticePhase, string> = {
  IDLE: 'Đến lượt bé',
  PREPARING: 'Đang mở micro',
  RECORDING: 'Đang nghe bé nói',
  UPLOADING: 'Đang gửi lời nói',
  WAITING: 'Chim Chích đang nghe',
  FEEDBACK: 'Đã hoàn tất lượt nói',
  ERROR: 'Cần kiểm tra thiết bị',
  INTERRUPTED: 'Lượt nói tạm dừng',
  CLOSED: 'Phiên đã khép lại',
};

export function friendlyPracticePhaseLabel(phase: PracticePhase): string {
  return PHASE_LABELS[phase] ?? 'Đến lượt bé';
}

export function resolvePracticeHeaderTitle(exercise: ExerciseItem): string {
  if (shouldHideTargetTextInChildMode(exercise.interactionMode)) {
    return 'Hình đố vui';
  }
  if (exercise.interactionMode === 'CHOICE_SPEAK') {
    return 'Chọn từ và nói cùng mình';
  }
  return exercise.title;
}

const VIETNAMESE_LEADING_CLASSIFIERS = new Set([
  'con',
  'quả',
  'trái',
  'cái',
  'chiếc',
  'bông',
  'ngôi',
  'cốc',
  'ly',
  'ổ',
  'chú',
  'bạn',
  'củ',
  'tờ',
  'quyển',
  'cuốn',
  'đôi',
]);

function extractChoiceCoreTokens(phrase: string): string[] {
  const tokens = phrase
    .normalize('NFC')
    .toLocaleLowerCase('vi-VN')
    .split(/[^\p{L}\p{N}\p{M}]+/u)
    .filter(Boolean);
  if (tokens.length > 1 && VIETNAMESE_LEADING_CLASSIFIERS.has(tokens[0]!)) {
    return tokens.slice(1);
  }
  return tokens;
}

function sharesChoiceCoreTokens(left: string, right: string): boolean {
  const leftTokens = extractChoiceCoreTokens(left);
  const rightSet = new Set(extractChoiceCoreTokens(right));
  return leftTokens.some(token => rightSet.has(token));
}

export function buildMobileChoiceSpeakOptions(
  exercise: Pick<ExerciseItem, 'id' | 'targetText' | 'acceptedAnswers'>,
): string[] {
  const primary = exercise.targetText.trim();
  const distinctGroups = new Map<string, string>();
  for (const rawAnswer of exercise.acceptedAnswers ?? []) {
    const candidate = rawAnswer.trim();
    if (!candidate) continue;
    if (sharesChoiceCoreTokens(candidate, primary)) continue;
    const coreKey = extractChoiceCoreTokens(candidate).join(' ');
    if (!coreKey) continue;
    const existing = distinctGroups.get(coreKey);
    if (!existing || candidate.length > existing.length) {
      distinctGroups.set(coreKey, candidate);
    }
  }

  const extraOptions = Array.from(distinctGroups.values()).slice(0, 2);
  if (extraOptions.length > 0) {
    const combined = [primary, ...extraOptions];
    const hashChar = exercise.id.charCodeAt(exercise.id.length - 1) || 0;
    if (combined.length === 2 && hashChar % 2 !== 0) {
      return [combined[1]!, combined[0]!];
    }
    return combined;
  }

  return primary ? [primary] : [];
}

export function resolvePracticeChildPrompt(
  exercise: ExerciseItem,
  phase: PracticePhase,
  result: AttemptResult | null,
): string {
  if (phase === 'PREPARING') {
    return 'Đang chuẩn bị micro, đợi một chút nhé…';
  }
  if (phase === 'RECORDING') {
    return 'Mình đang lắng nghe đây, bé cứ nói tự nhiên nhé!';
  }
  if (phase === 'UPLOADING') {
    return 'Đang gửi lượt nói vừa rồi…';
  }
  if (phase === 'WAITING') {
    return 'Chim Chích đang lắng nghe lượt vừa rồi, đợi một chút nhé…';
  }
  if (phase === 'INTERRUPTED') {
    return 'Lượt nói đã tạm dừng. Khi nào sẵn sàng, mình bấm ghi âm lại nhé.';
  }
  if (phase === 'ERROR') {
    return 'Hệ thống cần kiểm tra lại thiết bị, không tính là bé làm chưa đúng.';
  }

  if (!result || phase === 'IDLE' || phase === 'CLOSED') {
    if (exercise.interactionMode === 'LISTEN_REPEAT') {
      return 'Nghe mẫu trước rồi nói lại cùng mình nhé';
    }
    if (exercise.interactionMode === 'CHOICE_SPEAK') {
      return 'Chọn hình và nói cùng mình nhé!';
    }
    return 'Nhìn hình và gọi tên nhé!';
  }

  if (
    result.jobStatus === 'FAILED' ||
    result.jobStatus === 'TIMED_OUT' ||
    result.feedbackCode === 'TECHNICAL_ERROR'
  ) {
    return 'Hệ thống đang bận kỹ thuật một chút, không tính là bé làm chưa đúng. Mình thử lại nhé.';
  }

  if (
    result.jobStatus === 'CANCELLED' ||
    result.jobStatus === 'EXPIRED' ||
    result.feedbackCode === 'CANCELLED'
  ) {
    return 'Lượt nói đã tạm dừng. Khi nào sẵn sàng, mình bấm ghi âm lại nhé.';
  }

  if (result.errorCode === 'NO_SPEECH') {
    return 'Chưa nghe thấy tiếng nói từ micro — không tính là bé làm chưa đúng. Mình giữ thiết bị gần hơn nhé.';
  }
  if (result.errorCode === 'ASR_NO_TRANSCRIPT') {
    return 'Máy chưa nghe rõ lời trong lượt này — không tính là bé làm chưa đúng. Mình thử nói lại gần micro nhé.';
  }
  if (result.errorCode === 'TOO_QUIET') {
    return `${mapFeedbackToChildView('RECORD_AGAIN').text}. Giữ thiết bị gần hơn một chút nhé.`;
  }
  if (result.errorCode === 'CLIPPED') {
    return 'Âm thanh vào micro hơi lớn. Mình để thiết bị xa hơn một chút rồi nói lại nhé.';
  }
  if (result.errorCode === 'TOO_SHORT') {
    return 'Bản ghi hơi ngắn. Mình nói trọn lời rồi bấm dừng ghi âm nhé.';
  }
  if (result.errorCode === 'TOO_LONG' || result.errorCode === 'INVALID_AUDIO') {
    return 'Thiết bị cần ghi lại âm thanh rõ hơn. Mình bấm ghi âm lại khi sẵn sàng nhé.';
  }

  if (
    result.feedbackCode === 'TARGET_MATCHED' ||
    result.feedbackCode === 'NOT_MATCHED' ||
    result.feedbackCode === 'NEEDS_REVIEW' ||
    result.feedbackCode === 'RECORD_AGAIN'
  ) {
    return mapFeedbackToChildView(result.feedbackCode as ChildFeedbackInputCode).text;
  }

  if (result.jobStatus === 'REJECTED') {
    return mapFeedbackToChildView('RECORD_AGAIN').text;
  }

  return mapFeedbackToChildView('NEEDS_REVIEW').text;
}

export function canStartPracticeRecording(params: {
  phase: PracticePhase;
  consentActive: boolean;
  assentDeclined?: boolean;
  isPlayingModelAudio: boolean;
  isSpeakerCooldown?: boolean;
  isPreflightActive?: boolean;
}): boolean {
  if (!params.consentActive || params.assentDeclined) return false;
  if (params.isPlayingModelAudio || params.isSpeakerCooldown || params.isPreflightActive) {
    return false;
  }
  return ['IDLE', 'FEEDBACK', 'INTERRUPTED'].includes(params.phase);
}

export function isMobileRecordButtonDisabled(params: {
  phase: PracticePhase;
  consentActive: boolean;
  assentDeclined?: boolean;
  isPlayingModelAudio: boolean;
  isSpeakerCooldown?: boolean;
  isPreflightActive?: boolean;
}): boolean {
  if (params.phase === 'RECORDING') return false;
  return !canStartPracticeRecording(params);
}

export function resolveMobileRecordButtonLabel(
  phase: PracticePhase,
  isPlayingModelAudio = false,
  isSpeakerCooldown = false,
): string {
  if (phase === 'RECORDING') {
    return 'Đang nghe · Bấm để dừng';
  }
  if (phase === 'PREPARING' || phase === 'UPLOADING' || phase === 'WAITING') {
    return 'Đang xử lý…';
  }
  if (isPlayingModelAudio || isSpeakerCooldown) {
    return 'Đang phát mẫu…';
  }
  return 'Bắt đầu ghi âm';
}

export function dbfsSamplesToMicPreflight(dbSamples: readonly number[]): MicPreflightAssessment {
  const valid = dbSamples.filter(
    db => typeof db === 'number' && Number.isFinite(db) && db >= -160 && db <= 0,
  );
  if (valid.length === 0) {
    return assessMicPreflightLevel(0, 0);
  }
  let sumSquares = 0;
  let clippedCount = 0;
  for (const db of valid) {
    const linearAmp = 10 ** (db / 20);
    sumSquares += linearAmp * linearAmp;
    if (db >= -1.0) {
      clippedCount += 1;
    }
  }
  const rms = Math.sqrt(sumSquares / valid.length);
  const clippingRatio = clippedCount / valid.length;
  return assessMicPreflightLevel(rms, clippingRatio);
}

export const MOBILE_SAMPLE_PLAYBACK_ERROR_MESSAGE =
  'Chưa mở được giọng mẫu lúc này. Mình bấm nghe lại hoặc nhờ người lớn kiểm tra loa nhé.';

export interface MobileAudioPlaybackStatusLike {
  duration?: number;
  didJustFinish?: boolean;
  error?: unknown;
}

export interface MobileAudioPlayerLike {
  play(): void;
  pause(): void;
  remove(): void;
  addListener(
    eventName: 'playbackStatusUpdate',
    listener: (status: MobileAudioPlaybackStatusLike) => void,
  ): { remove(): void };
}

export interface MobileSamplePlaybackSnapshot {
  generation: number;
  isPlayingModelAudio: boolean;
  playingItemKey: string | null;
  isSpeakerCooldown: boolean;
  errorCode: string;
}

export interface MobileSamplePlaybackControllerOptions {
  speakerCooldownMs?: number;
  defaultFallbackMs?: number;
  configureAudioMode: () => Promise<void>;
  createPlayer: (uri: string) => MobileAudioPlayerLike;
  scheduleTimeout?: (cb: () => void, ms: number) => ReturnType<typeof setTimeout>;
  cancelTimeout?: (handle: ReturnType<typeof setTimeout>) => void;
  onStateChange?: (snapshot: MobileSamplePlaybackSnapshot) => void;
  onError?: (errorCode: string, cause: unknown) => void;
}

export interface MobileSamplePlaybackController {
  snapshot(): MobileSamplePlaybackSnapshot;
  isCurrent(token: number): boolean;
  stop(options?: { silent?: boolean }): number;
  play(input: { uri: string; itemKey?: string; silentAutoplay?: boolean }): number;
}

export function createMobileSamplePlaybackController(
  options: MobileSamplePlaybackControllerOptions,
): MobileSamplePlaybackController {
  const speakerCooldownMs = Math.max(0, options.speakerCooldownMs ?? 250);
  const defaultFallbackMs = Math.max(500, options.defaultFallbackMs ?? 4000);
  const scheduleTimeoutFn = options.scheduleTimeout ?? ((cb, ms) => setTimeout(cb, ms));
  const cancelTimeoutFn = options.cancelTimeout ?? (handle => clearTimeout(handle));

  let generation = 0;
  let isPlayingModelAudio = false;
  let playingItemKey: string | null = null;
  let isSpeakerCooldown = false;
  let errorCode = '';

  let activePlayer: MobileAudioPlayerLike | null = null;
  let activeSub: { remove(): void } | null = null;
  let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  let cooldownTimer: ReturnType<typeof setTimeout> | null = null;

  const clearFallbackTimer = () => {
    if (fallbackTimer !== null) {
      cancelTimeoutFn(fallbackTimer);
      fallbackTimer = null;
    }
  };

  const clearCooldownTimer = () => {
    if (cooldownTimer !== null) {
      cancelTimeoutFn(cooldownTimer);
      cooldownTimer = null;
    }
  };

  const disposePlayerResources = () => {
    clearFallbackTimer();
    if (activeSub) {
      try {
        activeSub.remove();
      } catch {
        // Ignore listener removal errors on already released native players.
      }
      activeSub = null;
    }
    if (activePlayer) {
      const player = activePlayer;
      activePlayer = null;
      try {
        player.pause();
      } catch {
        // Ignore pause errors on disposed players.
      }
      try {
        player.remove();
      } catch {
        // Ignore remove errors on disposed players.
      }
    }
  };

  const snapshot = (): MobileSamplePlaybackSnapshot => ({
    generation,
    isPlayingModelAudio,
    playingItemKey,
    isSpeakerCooldown,
    errorCode,
  });

  const emitState = () => {
    options.onStateChange?.(snapshot());
  };

  const isCurrent = (token: number): boolean => token > 0 && generation === token;

  const stop = (stopOptions?: { silent?: boolean }): number => {
    clearCooldownTimer();
    generation += 1;
    disposePlayerResources();
    isPlayingModelAudio = false;
    playingItemKey = null;
    isSpeakerCooldown = false;
    errorCode = '';
    if (!stopOptions?.silent) {
      emitState();
    }
    return generation;
  };

  const finishPlayback = (token: number) => {
    if (!isCurrent(token) || !isPlayingModelAudio) return;
    disposePlayerResources();
    isPlayingModelAudio = false;
    playingItemKey = null;

    if (speakerCooldownMs > 0) {
      isSpeakerCooldown = true;
      emitState();
      cooldownTimer = scheduleTimeoutFn(() => {
        if (!isCurrent(token)) return;
        cooldownTimer = null;
        isSpeakerCooldown = false;
        emitState();
      }, speakerCooldownMs);
    } else {
      isSpeakerCooldown = false;
      emitState();
    }
  };

  const failPlayback = (token: number, cause: unknown, silentAutoplay?: boolean) => {
    if (!isCurrent(token)) return;
    clearCooldownTimer();
    generation += 1;
    disposePlayerResources();
    isPlayingModelAudio = false;
    playingItemKey = null;
    isSpeakerCooldown = false;
    errorCode = silentAutoplay ? '' : 'AUDIO_PLAYBACK_FAILED';
    emitState();
    if (!silentAutoplay) {
      options.onError?.('AUDIO_PLAYBACK_FAILED', cause);
    }
  };

  const play = (input: { uri: string; itemKey?: string; silentAutoplay?: boolean }): number => {
    clearCooldownTimer();
    generation += 1;
    const token = generation;
    let durationAdjusted = false;
    disposePlayerResources();

    isPlayingModelAudio = true;
    playingItemKey = input.itemKey ?? input.uri;
    isSpeakerCooldown = false;
    errorCode = '';
    emitState();
    if (!isCurrent(token)) {
      return token;
    }

    void (async () => {
      try {
        await options.configureAudioMode();
        if (!isCurrent(token) || !isPlayingModelAudio) return;

        const player = options.createPlayer(input.uri);
        if (!isCurrent(token) || !isPlayingModelAudio) {
          try {
            player.pause();
          } catch { }
          try {
            player.remove();
          } catch { }
          return;
        }
        activePlayer = player;

        fallbackTimer = scheduleTimeoutFn(() => {
          finishPlayback(token);
        }, defaultFallbackMs);

        activeSub = player.addListener('playbackStatusUpdate', status => {
          if (!isCurrent(token) || !isPlayingModelAudio) return;
          if (status.error) {
            failPlayback(token, status.error, input.silentAutoplay);
            return;
          }
          if (
            !durationAdjusted &&
            typeof status.duration === 'number' &&
            status.duration > 0 &&
            Number.isFinite(status.duration)
          ) {
            durationAdjusted = true;
            clearFallbackTimer();
            fallbackTimer = scheduleTimeoutFn(
              () => finishPlayback(token),
              Math.ceil(status.duration * 1000) + 400,
            );
          }
          if (status.didJustFinish) {
            finishPlayback(token);
          }
        });

        if (!isCurrent(token) || !isPlayingModelAudio) {
          disposePlayerResources();
          return;
        }

        player.play();
      } catch (cause) {
        failPlayback(token, cause, input.silentAutoplay);
      }
    })();

    return token;
  };

  return {
    snapshot,
    isCurrent,
    stop,
    play,
  };
}

export interface MobileMicPreflightSnapshot {
  epoch: number;
  isActive: boolean;
}

export interface MobileMicPreflightControllerOptions {
  durationMs?: number;
  meterIntervalMs?: number;
  checkPermission(): Promise<boolean>;
  enableRecordingMode(): Promise<void>;
  disableRecordingMode(): Promise<void>;
  prepareRecorder(): Promise<void>;
  startRecorder(): void;
  stopRecorderIfActive(): Promise<void>;
  readMeteringDb(): number | null;
  cleanupTempAudio(): void;
  scheduleInterval?: (cb: () => void, ms: number) => ReturnType<typeof setInterval>;
  cancelInterval?: (handle: ReturnType<typeof setInterval>) => void;
  scheduleTimeout?: (cb: () => void, ms: number) => ReturnType<typeof setTimeout>;
  cancelTimeout?: (handle: ReturnType<typeof setTimeout>) => void;
  onStateChange?: (snapshot: MobileMicPreflightSnapshot) => void;
  onComplete?: (assessment: MicPreflightAssessment) => void;
  onError?: (code: 'MIC_PERMISSION_DENIED' | 'RECORDER_ERROR') => void;
}

export interface MobileMicPreflightController {
  snapshot(): MobileMicPreflightSnapshot;
  isCurrent(token: number): boolean;
  stop(options?: { silent?: boolean }): Promise<void>;
  start(): Promise<number>;
}

export function createMobileMicPreflightController(
  options: MobileMicPreflightControllerOptions,
): MobileMicPreflightController {
  const durationMs = Math.max(200, options.durationMs ?? 1500);
  const meterIntervalMs = Math.max(25, options.meterIntervalMs ?? 100);
  const scheduleIntervalFn = options.scheduleInterval ?? ((cb, ms) => setInterval(cb, ms));
  const cancelIntervalFn = options.cancelInterval ?? (handle => clearInterval(handle));
  const scheduleTimeoutFn = options.scheduleTimeout ?? ((cb, ms) => setTimeout(cb, ms));
  const cancelTimeoutFn = options.cancelTimeout ?? (handle => clearTimeout(handle));

  let epoch = 0;
  let isActive = false;
  let meterTimer: ReturnType<typeof setInterval> | null = null;
  let stopTimeout: ReturnType<typeof setTimeout> | null = null;
  let releasingPromise: Promise<void> | null = null;

  const clearTimers = () => {
    if (meterTimer !== null) {
      cancelIntervalFn(meterTimer);
      meterTimer = null;
    }
    if (stopTimeout !== null) {
      cancelTimeoutFn(stopTimeout);
      stopTimeout = null;
    }
  };

  const snapshot = (): MobileMicPreflightSnapshot => ({
    epoch,
    isActive,
  });

  const emitState = () => {
    options.onStateChange?.(snapshot());
  };

  const isCurrent = (token: number): boolean => token > 0 && isActive && epoch === token;

  const releaseRecorderAndMode = (): Promise<void> => {
    const prev = releasingPromise;
    let tracked!: Promise<void>;
    const runRelease = async () => {
      if (prev) {
        try {
          await prev;
        } catch { }
      }
      try {
        try {
          await options.stopRecorderIfActive();
        } catch {
          // Ignore already stopped recorder errors.
        }
        try {
          options.cleanupTempAudio();
        } catch {
          // Ignore temp audio cleanup errors.
        }
        try {
          await options.disableRecordingMode();
        } catch {
          // Ignore audio session teardown errors.
        }
      } finally {
        if (releasingPromise === tracked) {
          releasingPromise = null;
        }
      }
    };
    tracked = runRelease();
    releasingPromise = tracked;
    return tracked;
  };

  const releaseIfOrphaned = async () => {
    if (!isActive) {
      await releaseRecorderAndMode();
    }
  };

  const stop = async (stopOptions?: { silent?: boolean }): Promise<void> => {
    clearTimers();
    if (!isActive) {
      if (releasingPromise) {
        await releasingPromise;
      }
      return;
    }
    epoch += 1;
    isActive = false;
    if (!stopOptions?.silent) {
      emitState();
    }
    await releaseRecorderAndMode();
  };

  const start = async (): Promise<number> => {
    if (isActive) {
      return epoch;
    }
    clearTimers();
    epoch += 1;
    const token = epoch;
    isActive = true;
    emitState();

    try {
      if (releasingPromise) {
        await releasingPromise;
        if (!isCurrent(token)) {
          return token;
        }
      }

      const granted = await options.checkPermission();
      if (!isCurrent(token)) {
        return token;
      }
      if (!granted) {
        epoch += 1;
        isActive = false;
        emitState();
        options.onError?.('MIC_PERMISSION_DENIED');
        return token;
      }

      await options.enableRecordingMode();
      if (!isCurrent(token)) {
        await releaseIfOrphaned();
        return token;
      }

      const prepStartMs = Date.now();
      await options.prepareRecorder();
      if (!isCurrent(token)) {
        await releaseIfOrphaned();
        return token;
      }

      options.startRecorder();

      const dbSamples: number[] = [];
      meterTimer = scheduleIntervalFn(() => {
        if (!isCurrent(token)) return;
        const db = options.readMeteringDb();
        if (typeof db === 'number' && Number.isFinite(db)) {
          dbSamples.push(db);
        }
      }, meterIntervalMs);

      const remainingMs = Math.max(25, durationMs - (Date.now() - prepStartMs));
      stopTimeout = scheduleTimeoutFn(() => {
        void (async () => {
          if (!isCurrent(token)) return;
          clearTimers();
          epoch += 1;
          isActive = false;
          emitState();
          await releaseRecorderAndMode();
          if (epoch === token + 1) {
            options.onComplete?.(dbfsSamplesToMicPreflight(dbSamples));
          }
        })();
      }, remainingMs);
    } catch {
      if (!isCurrent(token)) {
        await releaseIfOrphaned();
        return token;
      }
      clearTimers();
      epoch += 1;
      const failEpoch = epoch;
      isActive = false;
      emitState();
      await releaseRecorderAndMode();
      if (epoch === failEpoch) {
        options.onError?.('RECORDER_ERROR');
      }
    }

    return token;
  };

  return {
    snapshot,
    isCurrent,
    stop,
    start,
  };
}

// ============================================================================
// Mobile Guardian Unclear-Attempt Review Playback & 0.8x Slow-Listening Helpers
// ============================================================================

export type MobileUnclearReviewPlaybackRate = 0.8 | 1.0;

export interface MobileUnclearAttemptHistoryEntry {
  readonly attemptId: string;
  readonly sessionId: string;
  readonly exerciseTitle: string;
  readonly targetText?: string | undefined;
  readonly hasAudio?: boolean | undefined;
  readonly createdAt: string;
  readonly jobStatus: string;
  readonly automaticFeedback: string | null;
  readonly effectiveDecision: string | null;
  readonly effectiveRevision: number;
}

export function extractMobileGuardianUnclearAttempts(
  history: readonly MobileUnclearAttemptHistoryEntry[] | null | undefined,
  resolvedIds: ReadonlySet<string> = new Set(),
): MobileUnclearAttemptHistoryEntry[] {
  if (!Array.isArray(history) || history.length === 0) {
    return [];
  }
  return history.filter(item => {
    if (!item || !item.attemptId || resolvedIds.has(item.attemptId)) {
      return false;
    }
    if (item.jobStatus !== 'COMPLETED') {
      return false;
    }
    return (item.effectiveDecision ?? item.automaticFeedback) === 'NEEDS_REVIEW';
  });
}

export function resolveMobileUnclearDefaultPlaybackRate(
  learnerProfile?: string | null,
): MobileUnclearReviewPlaybackRate {
  return learnerProfile === 'ETHNIC_MINORITY' ? 0.8 : 1.0;
}

export function toggleMobileUnclearPlaybackRate(
  current: MobileUnclearReviewPlaybackRate,
): MobileUnclearReviewPlaybackRate {
  return current === 0.8 ? 1.0 : 0.8;
}

export function applyMobileUnclearPlayerPlaybackRate(
  player:
    | {
        setPlaybackRate?: (rate: number, quality?: 'low' | 'medium' | 'high') => void;
        playbackRate?: number;
      }
    | null
    | undefined,
  rate: MobileUnclearReviewPlaybackRate,
): MobileUnclearReviewPlaybackRate {
  if (player) {
    try {
      if (typeof player.setPlaybackRate === 'function') {
        player.setPlaybackRate(rate, 'high');
      } else {
        player.playbackRate = rate;
      }
    } catch {
      try {
        player.playbackRate = rate;
      } catch {}
    }
  }
  return rate;
}

export function buildMobileAttemptAudioStreamSource(
  attemptId: string | null | undefined,
  token: string | null | undefined,
  apiBaseUrl: string = DEFAULT_API_BASE,
): { readonly uri: string; readonly headers: Record<string, string> } | null {
  const cleanAttemptId = (attemptId ?? '').trim();
  const cleanToken = (token ?? '').trim();
  if (!cleanAttemptId || !cleanToken) {
    return null;
  }
  const cleanBase = (apiBaseUrl || DEFAULT_API_BASE).trim().replace(/\/+$/, '');
  return {
    uri: `${cleanBase}/attempts/${encodeURIComponent(cleanAttemptId)}/audio`,
    headers: {
      Authorization: `Bearer ${cleanToken}`,
    },
  };
}

export function buildMobileUnclearReviewPutPayload(
  decision: 'TARGET_MATCHED' | 'NOT_MATCHED',
): { readonly decision: 'TARGET_MATCHED' | 'NOT_MATCHED'; readonly reason: string } {
  return {
    decision,
    reason:
      decision === 'TARGET_MATCHED'
        ? 'Phụ huynh đã nghe lại bản thu tại nhà và xác nhận con đọc rõ từ mục tiêu.'
        : 'Phụ huynh đã nghe lại bản thu tại nhà và đưa từ này vào danh sách cần ôn lại.',
  };
}

// ============================================================================
// v2.6.0: Post-Interruption Recovery, Zero-PII Child Deck Cache & G3 Branching
// ============================================================================

export const MOBILE_RECOVERABLE_AUDIO_INTERRUPTION_CODES = new Set<string>([
  'AUDIO_INTERRUPTED',
  'AUDIO_FOCUS_LOST',
  'RECORDER_ERROR',
]);

export function isRecoverableMobileAudioInterruption(params: {
  readonly phase: PracticePhase;
  readonly error: string;
  readonly consentActive?: boolean;
  readonly assentDeclined?: boolean;
}): boolean {
  if (params.consentActive === false || params.assentDeclined) {
    return false;
  }
  const code = (params.error ?? '').trim();
  if (!MOBILE_RECOVERABLE_AUDIO_INTERRUPTION_CODES.has(code)) {
    return false;
  }
  return params.phase === 'INTERRUPTED' || params.phase === 'ERROR';
}

export function buildMobileChildExerciseCatalogPath(options?: {
  readonly sort?: ExerciseSortModeType | null;
  readonly ageBand?: AgeBandType | null;
  readonly stage?: ExerciseStageFilter | null;
  readonly pair?: ExercisePairFilter | null;
}): string {
  const params = new URLSearchParams();
  params.set('view', 'child');
  params.set('sort', options?.sort ?? MOBILE_DEFAULT_EXERCISE_SORT_MODE);
  if (options?.ageBand) params.set('ageBand', options.ageBand);
  if (options?.stage && options.stage !== 'ALL') params.set('stage', options.stage);
  if (options?.pair && options.pair !== 'ALL') params.set('pair', options.pair);
  return `/exercises?${params.toString()}`;
}

export async function fetchMobileChildExerciseDeckWithOfflineCache(params: {
  readonly api: Gateway;
  readonly ageBand?: AgeBandType | null;
  readonly stage?: ExerciseStageFilter | null;
  readonly pair?: ExercisePairFilter | null;
  readonly sort?: ExerciseSortModeType | null;
  readonly cache?: MobileOfflinePublicCatalogCache;
  readonly nowMs?: number;
}): Promise<{
  readonly items: z.infer<typeof Exercise>[];
  readonly fromOfflineCache: boolean;
}> {
  const activeCache = params.cache ?? sharedMobileOfflineCatalogCache;
  const effectiveNow = typeof params.nowMs === 'number' ? params.nowMs : Date.now();
  const filter = {
    stage: params.stage ?? 'ALL',
    pair: params.pair ?? 'ALL',
    ageBand: params.ageBand ?? 'ALL',
  };
  try {
    const requestPath = buildMobileChildExerciseCatalogPath({
      sort: params.sort,
      ageBand: params.ageBand,
      stage: params.stage,
      pair: params.pair,
    });
    const raw = await params.api.request(requestPath, 'GET');
    const parsed = Exercise.array().parse(raw);
    const playable = sanitizePublicChildExercises(parsed);
    if (playable.length > 0) {
      await activeCache.saveChildExerciseDeck(filter, playable, effectiveNow);
    }
    return {
      items: playable,
      fromOfflineCache: false,
    };
  } catch (err) {
    if (isOfflineCatalogFallbackEligibleError(err)) {
      const cached = await activeCache.readChildExerciseDeck(filter, effectiveNow);
      if (cached && cached.length > 0) {
        return {
          items: cached,
          fromOfflineCache: true,
        };
      }
    }
    throw err;
  }
}

export interface MobileStoryBranchChoice {
  readonly id: string;
  readonly label: string;
  readonly targetText: string;
  readonly promptImage?: string | null | undefined;
  readonly outcomeText: string;
}

export function normalizeMobileStoryBranchMatchText(raw: string | null | undefined): string {
  if (!raw) return '';
  const cleaned = normalizeVietnameseText(raw)
    .toLocaleLowerCase('vi-VN')
    .replace(/[^\p{L}\p{N}\p{M}\s]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
  return canonicalizeVietnameseTextOrthography(cleaned);
}

export function resolveMobileEffectiveStoryBranches(
  target: Pick<
    GameTargetItem,
    | 'targetText'
    | 'minimalPairText'
    | 'promptImage'
    | 'minimalPairImage'
    | 'curriculumStage'
    | 'storyBranches'
  >,
  selectedStage?: string | null,
  hideTargetText = false,
): readonly MobileStoryBranchChoice[] {
  if (hideTargetText) {
    return [];
  }
  if (target.storyBranches && target.storyBranches.length >= 2) {
    return target.storyBranches.slice(0, 3);
  }
  const effectiveStage = selectedStage && selectedStage !== 'ALL' ? selectedStage : target.curriculumStage;
  if (effectiveStage === 'STAGE_5_DIALOGUE_STORY') {
    const altTarget =
      target.minimalPairText && target.minimalPairText.trim().length > 0
        ? target.minimalPairText.trim()
        : 'em nhỏ đội nón lá nhé';
    return [
      {
        id: 'branch-a',
        label: 'Nhánh A · Qua cầu sen',
        targetText: target.targetText,
        promptImage: target.promptImage ?? null,
        outcomeText:
          'Chim Chích nhảy qua cầu lá sen hồng, mở cổng làng đón ánh trăng vàng!',
      },
      {
        id: 'branch-b',
        label: 'Nhánh B · Ghé bến tre',
        targetText: altTarget,
        promptImage: target.minimalPairImage ?? target.promptImage ?? null,
        outcomeText:
          'Chim Chích ghé bến tre xanh rì, thắp đèn đom đóm sáng rực dòng suối!',
      },
    ];
  }
  return [];
}

export function matchMobileSpokenStoryBranch(
  branches: readonly MobileStoryBranchChoice[],
  ...spokenCandidates: readonly (string | null | undefined)[]
): MobileStoryBranchChoice | null {
  if (branches.length < 2) return null;
  const candidateTexts = spokenCandidates
    .map(text => normalizeMobileStoryBranchMatchText(text))
    .filter(Boolean);
  if (candidateTexts.length === 0) return null;

  for (const spoken of candidateTexts) {
    const spokenTokens = spoken.split(' ').filter(Boolean);
    let bestBranch: MobileStoryBranchChoice | null = null;
    let bestScore = 0;
    let tie = false;

    for (const branch of branches) {
      const normTarget = normalizeMobileStoryBranchMatchText(branch.targetText);
      if (!normTarget) continue;
      if (spoken === normTarget || spoken.includes(normTarget)) {
        return branch;
      }
      const targetTokens = normTarget.split(' ').filter(Boolean);
      if (targetTokens.length === 0) continue;
      let hits = 0;
      for (const tok of targetTokens) {
        if (spokenTokens.includes(tok)) {
          hits += 1;
        }
      }
      const score = hits / targetTokens.length;
      if (hits >= 1 && score >= 0.5) {
        if (score > bestScore) {
          bestScore = score;
          bestBranch = branch;
          tie = false;
        } else if (score === bestScore) {
          tie = true;
        }
      }
    }

    if (bestBranch && !tie) {
      return bestBranch;
    }
  }
  return null;
}
