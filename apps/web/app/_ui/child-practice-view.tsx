'use client';

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AttemptResponse,
  CURRICULUM_STAGES,
  CURRICULUM_STAGE_META,
  DEFAULT_ARTICULATORY_CUES_BY_PAIR,
  TERMINAL_STATES,
  VN_DATA_PROTECTION_COMPLIANCE,
  analyzeVietnameseUtteranceAlignment,
  assessMicPreflightLevel,
  buildVietnamesePhonologicalCompanionHint,
  computeEncouragingAiScore,
  deriveCodaMinimalFoil,
  inferCurriculumStage,
  mapFeedbackToChildView,
  matchesPhonologicalPairGroup,
  sanitizeObservedTranscriptForCompanion,
  selectCompanionDisplayTips,
  shuffleDeckDeterministic,
  stepDeckExercise,
  type ChildFeedbackInputCode,
  type ContentUnitType,
  type CurriculumStageType,
  type EncouragingAiScoreResult,
  type ExerciseSnapshot,
  type InteractionModeType,
  type MicPreflightAssessment,
  type PhonologicalPairGroup,
  type ProgressResponse,
} from '@speakup/contracts';
import {
  ChildPracticeGuardNotice,
  MascotBadge,
  shouldHideTargetTextInChildMode,
  useParentGateController,
} from '../components/ui-kit';
import { friendlyStageLabel } from './error-messages';
import { preloadAudioUrls } from './audio-preloader';
import { PopIcon } from './icons';
import {
  acquireIosSafeMicStream,
  attachIosInterruptionAutoResume,
  createUnlockedAudioContextInGesture,
  ensureAudioContextRunning,
  isAudioContextPausedOrInterrupted,
  safeCloseAudioContext,
  stopMediaStreamTracks,
} from './ios-safe-audio';
import { MascotChichSvg } from './mascot-chich-svg';
import { resolveMediaHref } from './media-url';
import { MouthGymWarmup } from './mouth-gym-warmup';
import { SagittalVocalTractCoach } from './sagittal-vocal-tract-coach';
import { SyllableTrainMicroDrill } from './syllable-train-drill';
import { OneShotConfetti, Sheet, runWithViewTransition } from './pop-primitives';
import { CONTENT_UNIT_SHORT_LABELS, getExerciseTopicMeta } from './vietnamese-voice-catalog';
import { ChimChichVoiceHelper, LiveAudioSpectrum } from './voice-visualizer';
import {
  buildThreeBeatPhraseRhythmPlan,
  resolveActivePhraseRhythmBeat,
} from './child-practice-rhythm';

const CHILD_EDITORIAL_TITLE_PREFIX_RX =
  /^\s*(?:Âm\s*(?:cuối|đầu)[^:]*|Luyện\s+(?:nói|từ(?:\s+đơn|\s+ghép)?|cụm\s+từ|câu(?:\s+ngắn)?|âm|thanh)[^:]*|Cặp\s+(?:đối\s+lập|tối\s+thiểu|âm|thanh)[^:]*|Truyện\s+(?:kể|nhánh)[^:]*|Nhóm\s+âm[^:]*|Thanh\s+(?:hỏi|ngã|điệu)[^:]*|Đối\s+âm[^:]*|Từ\s+(?:vựng\s+chủ\s+đề|đơn|ghép)[^:]*|Khởi\s+động(?:\s+âm)?[^:]*|Câu\s+(?:vần\s+giao\s+tiếp|mẫu)[^:]*|Hội\s+thoại(?:\s+lễ\s+phép)?[^:]*|Song\s+(?:ngữ|giọng)[^:]*|Bài\s+luyện[^:]*|Đố\s+tranh[^:]*|Nghe\s*(?:&|và)?\s*nhắc\s+lại|Nghe\s+mẫu|Gọi\s+tên(?:\s+(?:tranh|qua\s+tranh))?|Chọn\s+từ(?:\s+nói)?):\s*/iu;
const CHILD_EDITORIAL_TITLE_SUFFIX_RX = /\s*\((?:đối\s+chiếu|cặp\s+[^)]*)[^)]*\)/giu;

function stripChildEditorialTitle(rawTitle: string): string {
  let cleaned = rawTitle.trim();
  for (let pass = 0; pass < 2; pass += 1) {
    const next = cleaned.replace(CHILD_EDITORIAL_TITLE_PREFIX_RX, '').trim();
    if (next === cleaned) break;
    cleaned = next;
  }
  cleaned = cleaned.replace(CHILD_EDITORIAL_TITLE_SUFFIX_RX, '').trim();
  return cleaned.length > 0 ? cleaned : rawTitle.trim();
}

export function cleanChildDisplayTitle(rawTitle: string): string {
  const cleaned = stripChildEditorialTitle(rawTitle);
  if (!cleaned) return rawTitle;
  return cleaned.charAt(0).toLocaleUpperCase('vi-VN') + cleaned.slice(1);
}

export function childSafeExerciseLabel(item: ExerciseSnapshot, _index: number): string {
  if (shouldHideTargetTextInChildMode(item.interactionMode)) {
    return 'Đố tranh vui';
  }
  return stripChildEditorialTitle(item.title);
}

const FOCUS_PHONEME_GROUPS_10: ReadonlySet<string> = new Set([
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

const CODA_FOCUS_GROUPS: ReadonlySet<string> = new Set(['n/ng', 't/c', 'm/p']);

export function normalizeFocusPhonemeGroupKey(rawPair: string): string | null {
  const norm = rawPair.trim().toLocaleLowerCase('vi-VN').replace(/^-/, '').replace(/\/-/g, '/');
  return FOCUS_PHONEME_GROUPS_10.has(norm) ? norm : null;
}

export function matchesFocusPhonemeGroups10(
  item: Pick<ExerciseSnapshot, 'targetText' | 'phonologicalPair'>,
  activeFocusGroups: readonly string[],
): boolean {
  if (activeFocusGroups.length === 0) return false;
  const normItemPair = item.phonologicalPair
    ? normalizeFocusPhonemeGroupKey(item.phonologicalPair)
    : null;
  let cachedCodaPair: string | null | undefined;
  for (const rawGroup of activeFocusGroups) {
    const group = FOCUS_PHONEME_GROUPS_10.has(rawGroup)
      ? rawGroup
      : normalizeFocusPhonemeGroupKey(rawGroup);
    if (!group) continue;
    if (normItemPair === group) return true;
    if (CODA_FOCUS_GROUPS.has(group)) {
      if (cachedCodaPair === undefined) {
        cachedCodaPair = deriveCodaMinimalFoil(item.targetText)?.codaPair ?? null;
      }
      if (cachedCodaPair === group) return true;
    } else if (matchesPhonologicalPairGroup(item.targetText, group as PhonologicalPairGroup)) {
      return true;
    }
  }
  return false;
}

export function computeChildPracticeVadThresholds(
  contentUnit?: ContentUnitType | null,
  targetText?: string | null,
): { minVoicedMs: number; silenceHoldMs: number } {
  const syllableCount = (targetText ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  if (contentUnit === 'SENTENCE' || syllableCount >= 4) {
    return { minVoicedMs: 420, silenceHoldMs: 840 };
  }
  if (contentUnit === 'PHRASE' || syllableCount >= 2) {
    return { minVoicedMs: 280, silenceHoldMs: 560 };
  }
  return { minVoicedMs: 210, silenceHoldMs: 350 };
}

export function buildChildFocusedPracticeDeck(
  allExercises: readonly ExerciseSnapshot[],
  focusPairs?: readonly string[] | null,
  selectedExerciseId?: string,
): ExerciseSnapshot[] {
  if (!focusPairs || focusPairs.length === 0 || allExercises.length === 0) {
    return [...allExercises];
  }
  const activeGroups = Array.from(
    new Set(
      focusPairs
        .map(pair => normalizeFocusPhonemeGroupKey(pair))
        .filter((pair): pair is string => pair !== null),
    ),
  );
  if (activeGroups.length === 0) {
    return [...allExercises];
  }
  const focusedItems = allExercises.filter(item =>
    matchesFocusPhonemeGroups10(item, activeGroups),
  );
  if (focusedItems.length === 0) {
    return [...allExercises];
  }
  const focusedIdSet = new Set(focusedItems.map(item => item.id));
  const otherItems = allExercises.filter(item => !focusedIdSet.has(item.id));
  const maxOtherCount = Math.max(0, Math.floor(focusedItems.length * 0.2));
  const selectedNonFocused =
    maxOtherCount > 0 && selectedExerciseId && !focusedIdSet.has(selectedExerciseId)
      ? otherItems.find(item => item.id === selectedExerciseId)
      : undefined;
  const keptOther = selectedNonFocused
    ? [
        selectedNonFocused,
        ...otherItems
          .filter(item => item.id !== selectedNonFocused.id)
          .slice(0, Math.max(0, maxOtherCount - 1)),
      ]
    : otherItems.slice(0, maxOtherCount);
  return [...focusedItems, ...keptOther];
}

type Attempt = (typeof AttemptResponse)['_output'];
type Progress = (typeof ProgressResponse)['_output'];

const JOB_STATUS_LABELS: Record<string, string> = {
  PENDING_UPLOAD: 'Đang chuẩn bị tải âm thanh',
  UPLOAD_FAILED: 'Chưa tải lên được · có thể thử lại',
  QUEUED: 'Đang xếp hàng xử lý',
  PROCESSING: 'Đang nhận dạng giọng nói',
  COMPLETED: 'Đã hoàn tất xử lý',
  REJECTED: 'Âm thanh chưa rõ · không tính là bé làm chưa đúng',
  FAILED: 'Trục trặc kỹ thuật máy chủ',
  TIMED_OUT: 'Quá thời gian xử lý kỹ thuật',
  CANCELLED: 'Đã hủy theo yêu cầu',
  EXPIRED: 'Phiên đã hết hạn',
};

const SPEECH_QUALITY_CODE_LABELS: Record<string, string> = {
  OK: 'Âm thanh rõ',
  TOO_QUIET: 'Âm hơi nhỏ',
  TOO_SHORT: 'Bản thu ngắn',
  NO_SPEECH: 'Chưa rõ tiếng nói',
  CLIPPING: 'Âm hơi lớn',
};

function adultRuleDecisionLabel(attempt: Attempt): string {
  if (
    attempt.jobStatus === 'FAILED' ||
    attempt.jobStatus === 'TIMED_OUT' ||
    attempt.jobStatus === 'CANCELLED' ||
    attempt.jobStatus === 'EXPIRED' ||
    attempt.jobStatus === 'UPLOAD_FAILED' ||
    attempt.feedbackCode === 'TECHNICAL_ERROR' ||
    attempt.feedbackCode === 'CANCELLED'
  ) {
    return 'Tạm dừng kỹ thuật (giữ nguyên lượt)';
  }
  const code = attempt.evaluation?.feedbackCode ?? attempt.feedbackCode;
  if (code === 'TARGET_MATCHED') return 'Khớp mục tiêu';
  if (code === 'RECORD_AGAIN' || attempt.jobStatus === 'REJECTED') return 'Mời thu lại';
  if (code === 'NEEDS_REVIEW' || code === 'NOT_MATCHED') return 'Cần người lớn nghe lại';
  return 'Đang chờ đối sánh';
}

function sanitizeObservedTranscriptForDisplay(raw: string | null | undefined): string | null {
  return sanitizeObservedTranscriptForCompanion(raw);
}

export type ChildShowableAiScore = EncouragingAiScoreResult;

export function computeChildShowableAiScore(
  exercise: ExerciseSnapshot | undefined,
  attempt: Attempt | null,
  selectedChoiceOption?: string | null,
): ChildShowableAiScore {
  if (!attempt) {
    return computeEncouragingAiScore({ hasAttempt: false });
  }
  const effectiveTargetText =
    exercise?.interactionMode === 'CHOICE_SPEAK' && selectedChoiceOption
      ? selectedChoiceOption
      : (exercise?.targetText ?? '');
  return computeEncouragingAiScore({
    targetText: effectiveTargetText || null,
    acceptedAnswers: exercise?.acceptedAnswers ?? null,
    jobStatus: attempt.jobStatus,
    feedbackCode: attempt.evaluation?.feedbackCode ?? attempt.feedbackCode,
    transcript: attempt.speech?.transcript ?? null,
    speechDetected: attempt.speech?.quality?.speechDetected ?? null,
    hasAttempt: true,
  });
}

function combineAbortSignals(signal: AbortSignal, timeoutMs: number): AbortSignal {
  if (
    typeof AbortSignal !== 'undefined' &&
    typeof AbortSignal.any === 'function' &&
    typeof AbortSignal.timeout === 'function'
  ) {
    return AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]);
  }
  const fallback = new AbortController();
  const timer = setTimeout(() => fallback.abort(), timeoutMs);
  if (signal.aborted) {
    clearTimeout(timer);
    fallback.abort();
  } else {
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        fallback.abort();
      },
      { once: true },
    );
  }
  return fallback.signal;
}

export interface SessionRecordedClip {
  id: string;
  exerciseTitle: string;
  targetText: string;
  interactionMode?: InteractionModeType;
  audioUrl: string;
  recordedAt: string;
  transcript?: string | null;
  decisionLabel?: string | null;
  matched?: boolean;
}

function resolveMouthStudioAsset(pair?: string | null, targetText?: string | null): string {
  const normalized = (targetText ?? '').trim().toLowerCase().normalize('NFC');
  if (normalized.startsWith('n')) {
    return '/assets/4d/mouth-n-nasal-4d.png';
  }
  if (normalized.startsWith('l')) {
    return '/assets/4d/mouth-l-alveolar-4d.png';
  }
  if (normalized.startsWith('ch') || normalized.startsWith('x')) {
    return '/assets/4d/mouth-dental-ch-x-4d.png';
  }
  if (
    normalized.startsWith('tr') ||
    normalized.startsWith('s') ||
    normalized.startsWith('r')
  ) {
    return '/assets/4d/mouth-retroflex-tr-s-4d.png';
  }
  switch (pair) {
    case 'n':
    case 'ng/ngh':
      return '/assets/4d/mouth-n-nasal-4d.png';
    case 'tr/ch':
    case 's/x':
    case 'r/d/gi':
      return '/assets/4d/mouth-retroflex-tr-s-4d.png';
    case 'c/k/q':
    case 'hỏi/ngã':
      return '/assets/4d/mouth-dental-ch-x-4d.png';
    case 'l/n':
    default:
      return '/assets/4d/mouth-l-alveolar-4d.png';
  }
}

function resolveExerciseCurriculumStage(item?: ExerciseSnapshot): CurriculumStageType {
  if (!item) return 'STAGE_1_ARTICULATION';
  if (
    typeof item.curriculumStage === 'string' &&
    Object.prototype.hasOwnProperty.call(CURRICULUM_STAGE_META, item.curriculumStage)
  ) {
    return item.curriculumStage as CurriculumStageType;
  }
  return inferCurriculumStage({
    targetText: item.targetText,
    contentUnit: item.contentUnit,
    minimalPairText: item.minimalPairText,
    dialoguePrompt: item.dialoguePrompt,
    curriculumStage: item.curriculumStage,
  });
}

export function ChildPracticeView({
  childId,
  childAgeBand,
  childAssentGrantedAt,
  childAssentDeclined = false,
  exercises,
  exerciseId,
  exercise,
  stage,
  seconds: _seconds,
  busy,
  consentActive,
  consentBusy,
  playingModelAudio,
  speakerTailCooldown = false,
  hasActiveSession,
  canRecover,
  sessionNotice,
  attempt,
  progress,
  gateSeed,
  focusMode = false,
  guardianUnlocked = false,
  supervisingAdultMode = false,
  defaultParentGradeOpen = false,
  localRecordedAudioUrl = null,
  recentRecordings = [],
  playbackRate = 1,
  reducedMotion,
  modelAudioElement = null,
  recordingStream = null,
  apiUrl,
  authToken,
  onChangePlaybackRate,
  onOpenLibrary,
  onLaunchGameWithCurrentDeck,
  onSelectExercise,
  onPlayModelPrompt,
  onStopModelAudio,
  onToggleRecord,
  onRecover,
  onCloseSession,
  onUpdateChildAssent,
  onEnableChildConsentNow,
}: {
  childId?: string;
  childAgeBand?: string;
  childAssentGrantedAt?: string | null;
  childAssentDeclined?: boolean;
  exercises: ExerciseSnapshot[];
  exerciseId: string;
  exercise?: ExerciseSnapshot;
  stage: string;
  seconds: number;
  busy: boolean;
  consentActive: boolean;
  consentBusy: boolean;
  playingModelAudio: boolean;
  speakerTailCooldown?: boolean;
  hasActiveSession: boolean;
  canRecover: boolean;
  sessionNotice: string;
  attempt: Attempt | null;
  progress: Progress | null;
  gateSeed?: number;
  focusMode?: boolean;
  guardianUnlocked?: boolean;
  supervisingAdultMode?: boolean;
  defaultParentGradeOpen?: boolean;
  localRecordedAudioUrl?: string | null;
  recentRecordings?: readonly SessionRecordedClip[];
  playbackRate?: 0.8 | 1;
  reducedMotion?: boolean;
  modelAudioElement?: HTMLAudioElement | null;
  recordingStream?: MediaStream | null;
  apiUrl?: string;
  authToken?: string;
  onChangePlaybackRate?: (rate: 0.8 | 1) => void;
  onOpenLibrary?: () => void;
  onLaunchGameWithCurrentDeck?: (context: {
    stage: CurriculumStageType;
    pairFocus?: string | null;
    exerciseIds: string[];
  }) => void;
  onSelectExercise: (id: string) => void;
  onPlayModelPrompt: () => void;
  onStopModelAudio?: () => void;
  onToggleRecord: () => void;
  onRecover: () => void;
  onCloseSession: (action: 'completion' | 'cancellation') => void;
  onUpdateChildAssent?: (granted: boolean) => Promise<boolean | void> | boolean | void;
  onEnableChildConsentNow?: () => void;
}) {
  const [modeFilter, setModeFilter] = useState<
    'ALL' | 'PICTURE_NAMING' | 'LISTEN_REPEAT' | 'CHOICE_SPEAK'
  >('ALL');
  const [deckUnitFilter, setDeckUnitFilter] = useState<'ALL' | ContentUnitType>('ALL');
  const [deckStageFilter, setDeckStageFilter] = useState<'ALL' | CurriculumStageType>('ALL');
  const [mirrorActive, setMirrorActive] = useState(false);
  const [mirrorError, setMirrorError] = useState('');
  const [mouthGymSheetOpen, setMouthGymSheetOpen] = useState(false);
  const mirrorStreamRef = useRef<MediaStream | null>(null);
  const mirrorVideoRef = useRef<HTMLVideoElement | null>(null);
  const cameraEpochRef = useRef(0);
  const cameraPendingRef = useRef(false);
  const isMountedRef = useRef(true);
  const [deckShuffleSeed, setDeckShuffleSeed] = useState(0);
  const [showAllLessons, setShowAllLessons] = useState(false);
  const [adultEvidenceUnlocked, setAdultEvidenceUnlocked] = useState<boolean>(() =>
    Boolean(supervisingAdultMode),
  );
  const [parentGradeOpen, setParentGradeOpen] = useState<boolean>(() =>
    Boolean(defaultParentGradeOpen),
  );
  const [selectedChoiceOption, setSelectedChoiceOption] = useState<string | null>(null);
  const [localAssentState, setLocalAssentState] = useState<'PENDING' | 'GRANTED' | 'DECLINED'>(() =>
    childAssentDeclined
      ? 'DECLINED'
      : childAssentGrantedAt || supervisingAdultMode
        ? 'GRANTED'
        : 'PENDING',
  );
  const [assentBusy, setAssentBusy] = useState(false);

  useEffect(() => {
    setLocalAssentState(
      childAssentDeclined
        ? 'DECLINED'
        : childAssentGrantedAt || supervisingAdultMode
          ? 'GRANTED'
          : 'PENDING',
    );
  }, [childId, childAssentGrantedAt, childAssentDeclined, supervisingAdultMode]);

  // Adult AI Speech Inspector state (populated ONLY after inline ParentGate unlock)
  const [adultAttemptDetail, setAdultAttemptDetail] = useState<Attempt | null>(null);
  const recordingStartedAtMsRef = useRef<number>(0);
  const autoStoppedForRecordingRef = useRef<boolean>(false);
  const autoAdvancedAttemptIdRef = useRef<string | null>(null);
  const [adultInspectorLoading, setAdultInspectorLoading] = useState(false);
  const [replayBlobUrl, setReplayBlobUrl] = useState<string>('');
  const [replayLoading, setReplayLoading] = useState(false);
  const [replayError, setReplayError] = useState('');
  const replayBlobRef = useRef<string>('');
  const replayEpochRef = useRef(0);
  const replayAbortRef = useRef<AbortController | null>(null);
  const inspectorAbortRef = useRef<AbortController | null>(null);
  const adultEvidenceUnlockedRef = useRef(false);
  const evidenceDetailsRef = useRef<HTMLDetailsElement | null>(null);

  const [preflightActive, setPreflightActive] = useState(false);
  const [preflightStarting, setPreflightStarting] = useState(false);
  const [preflightError, setPreflightError] = useState('');
  const [preflightMeterStep, setPreflightMeterStep] = useState<0 | 1 | 2 | 3 | 4>(0);
  const [preflightAssessment, setPreflightAssessment] = useState<MicPreflightAssessment>(() =>
    assessMicPreflightLevel(0, 0),
  );
  const preflightStreamRef = useRef<MediaStream | null>(null);
  const preflightAudioCtxRef = useRef<AudioContext | null>(null);
  const preflightIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const preflightEpochRef = useRef(0);
  const preflightPendingRef = useRef(false);
  const mountedRef = useRef(true);
  const evidenceInputId = useId();
  const consentActiveRef = useRef(consentActive);
  const stageRef = useRef(stage);
  const playingModelAudioRef = useRef(playingModelAudio);

  consentActiveRef.current = consentActive;
  stageRef.current = stage;
  playingModelAudioRef.current = playingModelAudio;
  adultEvidenceUnlockedRef.current = adultEvidenceUnlocked;

  const revokeReplayBlob = useCallback(() => {
    replayEpochRef.current += 1;
    replayAbortRef.current?.abort();
    replayAbortRef.current = null;
    if (replayBlobRef.current) {
      URL.revokeObjectURL(replayBlobRef.current);
      replayBlobRef.current = '';
    }
    if (mountedRef.current) {
      setReplayBlobUrl('');
      setReplayError('');
      setReplayLoading(false);
    }
  }, []);

  const stopMicPreflight = useCallback(() => {
    preflightEpochRef.current += 1;
    preflightPendingRef.current = false;
    if (mountedRef.current) {
      setPreflightStarting(false);
    }
    if (preflightIntervalRef.current) {
      clearInterval(preflightIntervalRef.current);
      preflightIntervalRef.current = null;
    }
    if (preflightStreamRef.current) {
      preflightStreamRef.current.getTracks().forEach(track => track.stop());
      preflightStreamRef.current = null;
    }
    if (preflightAudioCtxRef.current) {
      const ctx = preflightAudioCtxRef.current;
      preflightAudioCtxRef.current = null;
      void ctx.close().catch(() => undefined);
    }
    if (mountedRef.current) {
      setPreflightActive(false);
      setPreflightMeterStep(0);
      setPreflightAssessment(assessMicPreflightLevel(0, 0));
    }
  }, []);

  const toggleMicPreflight = useCallback(async () => {
    if (preflightPendingRef.current || preflightActive) {
      stopMicPreflight();
      return;
    }
    if (!consentActive || (childAgeBand === '7-8' && localAssentState !== 'GRANTED') || busy) return;
    setPreflightError('');
    playingModelAudioRef.current = false;
    onStopModelAudio?.();
    stopMicPreflight();

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setPreflightError('Trình duyệt hiện tại chưa hỗ trợ kiểm tra tín hiệu micro trực tiếp.');
      return;
    }

    const epoch = ++preflightEpochRef.current;
    preflightPendingRef.current = true;
    setPreflightStarting(true);
    const gestureAudioCtx = createUnlockedAudioContextInGesture();

    try {
      const stream = await acquireIosSafeMicStream(true);
      preflightPendingRef.current = false;
      if (mountedRef.current) {
        setPreflightStarting(false);
      }

      if (
        !mountedRef.current ||
        preflightEpochRef.current !== epoch ||
        (typeof document !== 'undefined' && document.hidden) ||
        !consentActiveRef.current ||
        stageRef.current === 'PERMISSION_REQUEST' ||
        stageRef.current === 'RECORDING' ||
        playingModelAudioRef.current
      ) {
        safeCloseAudioContext(gestureAudioCtx);
        stopMediaStreamTracks(stream);
        return;
      }

      const AudioContextCtor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!gestureAudioCtx && !AudioContextCtor) {
        stopMediaStreamTracks(stream);
        setPreflightError('Thiết bị chưa hỗ trợ bộ phân tích tín hiệu âm thanh nội bộ.');
        return;
      }

      const audioCtx = gestureAudioCtx ?? new AudioContextCtor!();
      if (isAudioContextPausedOrInterrupted(audioCtx)) {
        await ensureAudioContextRunning(audioCtx);
      }
      if (
        !mountedRef.current ||
        preflightEpochRef.current !== epoch ||
        (typeof document !== 'undefined' && document.hidden) ||
        !consentActiveRef.current ||
        stageRef.current === 'PERMISSION_REQUEST' ||
        stageRef.current === 'RECORDING' ||
        playingModelAudioRef.current
      ) {
        stopMediaStreamTracks(stream);
        safeCloseAudioContext(audioCtx);
        return;
      }
      attachIosInterruptionAutoResume(audioCtx);
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      source.connect(analyser);

      preflightStreamRef.current = stream;
      preflightAudioCtxRef.current = audioCtx;
      setPreflightActive(true);
      setPreflightAssessment(assessMicPreflightLevel(0, 0));

      const primaryTrack = stream.getAudioTracks()[0];
      primaryTrack?.addEventListener(
        'ended',
        () => {
          stopMicPreflight();
          if (mountedRef.current) {
            setPreflightError('Micro vừa ngắt kết nối. Vui lòng kiểm tra lại thiết bị thu âm.');
          }
        },
        { once: true },
      );

      const floatBuffer = new Float32Array(analyser.fftSize);
      const byteBuffer = new Uint8Array(analyser.fftSize);

      preflightIntervalRef.current = setInterval(() => {
        if (typeof analyser.getFloatTimeDomainData === 'function') {
          analyser.getFloatTimeDomainData(floatBuffer);
        } else {
          analyser.getByteTimeDomainData(byteBuffer);
          for (let i = 0; i < byteBuffer.length; i++) {
            floatBuffer[i] = ((byteBuffer[i] ?? 128) - 128) / 128;
          }
        }
        let sumSq = 0;
        let clipped = 0;
        for (let i = 0; i < floatBuffer.length; i++) {
          const sample = floatBuffer[i] ?? 0;
          sumSq += sample * sample;
          if (Math.abs(sample) >= 0.98) clipped += 1;
        }
        const rms = Math.sqrt(sumSq / floatBuffer.length);
        const clippingRatio = clipped / floatBuffer.length;
        const nextAssessment = assessMicPreflightLevel(rms, clippingRatio);
        const step: 0 | 1 | 2 | 3 | 4 =
          nextAssessment.state === 'IDLE'
            ? 0
            : nextAssessment.state === 'TOO_QUIET'
              ? 1
              : nextAssessment.state === 'TOO_LOUD'
                ? 4
                : rms >= 0.08
                  ? 3
                  : 2;
        setPreflightAssessment(nextAssessment);
        setPreflightMeterStep(step);
      }, 90);
    } catch {
      safeCloseAudioContext(gestureAudioCtx);
      const stillRelevant = mountedRef.current && preflightEpochRef.current === epoch;
      if (stillRelevant) {
        stopMicPreflight();
        setPreflightError(
          'Trình duyệt chưa cấp quyền micro. Người lớn mở biểu tượng ổ khóa trên thanh địa chỉ để cho phép micro nhé.',
        );
      }
    }
  }, [preflightActive, stopMicPreflight, consentActive, childAgeBand, localAssentState, busy, onStopModelAudio]);

  const evidenceResetKey = `${childId ?? ''}:${exercise?.id ?? exerciseId}:${attempt?.attemptId ?? ''}:${Boolean(authToken)}`;

  const evidenceGate = useParentGateController({
    active: Boolean(attempt) && !adultEvidenceUnlocked,
    seed: gateSeed,
    resetKey: evidenceResetKey,
    onVerified: () => {
      adultEvidenceUnlockedRef.current = true;
      setAdultEvidenceUnlocked(true);
    },
  });

  const lockAdultInspector = useCallback(() => {
    inspectorAbortRef.current?.abort();
    inspectorAbortRef.current = null;
    revokeReplayBlob();
    if (supervisingAdultMode) {
      adultEvidenceUnlockedRef.current = true;
      return;
    }
    adultEvidenceUnlockedRef.current = false;
    if (mountedRef.current) {
      setAdultEvidenceUnlocked(false);
      setAdultAttemptDetail(null);
      setAdultInspectorLoading(false);
    }
    evidenceGate.reset();
  }, [evidenceGate.reset, revokeReplayBlob, supervisingAdultMode]);

  const stopMouthMirror = useCallback(() => {
    cameraEpochRef.current += 1;
    cameraPendingRef.current = false;
    if (mirrorStreamRef.current) {
      mirrorStreamRef.current.getTracks().forEach(track => track.stop());
      mirrorStreamRef.current = null;
    }
    if (mirrorVideoRef.current) {
      mirrorVideoRef.current.srcObject = null;
    }
    if (isMountedRef.current && mountedRef.current) {
      setMirrorActive(false);
    }
  }, []);

  const toggleMouthMirror = useCallback(async () => {
    if (cameraPendingRef.current || mirrorActive || mirrorStreamRef.current) {
      stopMouthMirror();
      return;
    }
    setMirrorError('');
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setMirrorError('Trình duyệt hiện tại chưa hỗ trợ bật gương camera cục bộ.');
      return;
    }
    const epoch = ++cameraEpochRef.current;
    cameraPendingRef.current = true;
    try {
      const camStream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 320 }, height: { ideal: 240 }, facingMode: 'user' },
        audio: false,
      });
      cameraPendingRef.current = false;
      if (
        !isMountedRef.current ||
        !mountedRef.current ||
        cameraEpochRef.current !== epoch ||
        !consentActiveRef.current ||
        (typeof document !== 'undefined' &&
          (document.hidden || document.visibilityState === 'hidden'))
      ) {
        camStream.getTracks().forEach(track => track.stop());
        return;
      }
      mirrorStreamRef.current = camStream;
      setMirrorActive(true);
      if (mirrorVideoRef.current) {
        mirrorVideoRef.current.srcObject = camStream;
        void mirrorVideoRef.current.play().catch(() => undefined);
      }
    } catch {
      if (cameraEpochRef.current === epoch) {
        cameraPendingRef.current = false;
        if (isMountedRef.current && mountedRef.current) {
          setMirrorError(
            'Chưa bật được camera gương soi (chỉ hiển thị trên máy bé, không lưu ảnh).',
          );
        }
      }
    }
  }, [mirrorActive, stopMouthMirror]);

  useEffect(() => {
    if (mirrorActive && mirrorVideoRef.current && mirrorStreamRef.current) {
      mirrorVideoRef.current.srcObject = mirrorStreamRef.current;
      void mirrorVideoRef.current.play().catch(() => undefined);
    }
  }, [mirrorActive]);

  useEffect(() => {
    mountedRef.current = true;
    isMountedRef.current = true;
    const onVisibility = () => {
      if (document.hidden || document.visibilityState === 'hidden') {
        stopMicPreflight();
        stopMouthMirror();
        lockAdultInspector();
        if (evidenceDetailsRef.current) {
          evidenceDetailsRef.current.open = false;
        }
      }
    };
    const onPageHide = () => {
      stopMicPreflight();
      stopMouthMirror();
      lockAdultInspector();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      mountedRef.current = false;
      isMountedRef.current = false;
      stopMicPreflight();
      stopMouthMirror();
      inspectorAbortRef.current?.abort();
      inspectorAbortRef.current = null;
      revokeReplayBlob();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [lockAdultInspector, revokeReplayBlob, stopMicPreflight, stopMouthMirror]);

  useEffect(() => {
    stopMicPreflight();
    stopMouthMirror();
    setMirrorError('');
    setPreflightError('');
    setSelectedChoiceOption(null);
  }, [childId, exerciseId, consentActive, stopMicPreflight, stopMouthMirror]);

  useEffect(() => {
    if (
      playingModelAudio ||
      (stage !== 'IDLE' && stage !== 'FEEDBACK' && stage !== 'ERROR' && stage !== 'INTERRUPTED')
    ) {
      stopMicPreflight();
    }
  }, [playingModelAudio, stage, stopMicPreflight]);

  useEffect(() => {
    if (stage === 'RECORDING') {
      setParentGradeOpen(false);
      setMouthGymSheetOpen(false);
    }
  }, [stage]);

  useEffect(() => {
    inspectorAbortRef.current?.abort();
    inspectorAbortRef.current = null;
    adultEvidenceUnlockedRef.current = Boolean(supervisingAdultMode);
    setAdultEvidenceUnlocked(Boolean(supervisingAdultMode));
    setParentGradeOpen(Boolean(defaultParentGradeOpen));
    setAdultAttemptDetail(null);
    setAdultInspectorLoading(false);
    revokeReplayBlob();
    if (!supervisingAdultMode && evidenceDetailsRef.current) {
      evidenceDetailsRef.current.open = false;
    }
  }, [defaultParentGradeOpen, evidenceResetKey, revokeReplayBlob, supervisingAdultMode]);

  // Fetch unredacted adult attempt payload (transcript + evaluation) only once attempt reaches a terminal state and lacks inline speech/evaluation
  const attemptIsTerminal = Boolean(attempt?.jobStatus && TERMINAL_STATES.has(attempt.jobStatus));
  const attemptAlreadyUnredacted = Boolean(
    attempt && (attempt.speech != null || attempt.evaluation != null),
  );
  useEffect(() => {
    if (
      !adultEvidenceUnlocked ||
      !authToken ||
      !apiUrl ||
      !attempt?.attemptId ||
      !attemptIsTerminal ||
      attemptAlreadyUnredacted
    ) {
      return;
    }
    inspectorAbortRef.current?.abort();
    const controller = new AbortController();
    inspectorAbortRef.current = controller;
    let cancelled = false;
    setAdultInspectorLoading(true);
    fetch(`${apiUrl}/attempts/${attempt.attemptId}`, {
      headers: { Authorization: `Bearer ${authToken}` },
      cache: 'no-store',
      signal: combineAbortSignals(controller.signal, 12000),
    })
      .then(async res => {
        if (!res.ok) return null;
        const raw = await res.json().catch(() => null);
        const parsed = AttemptResponse.safeParse(raw);
        return parsed.success ? parsed.data : null;
      })
      .then(detail => {
        if (
          !cancelled &&
          mountedRef.current &&
          !document.hidden &&
          adultEvidenceUnlockedRef.current &&
          detail
        ) {
          setAdultAttemptDetail(detail);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled && mountedRef.current) setAdultInspectorLoading(false);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [
    adultEvidenceUnlocked,
    apiUrl,
    attempt?.attemptId,
    attemptAlreadyUnredacted,
    attemptIsTerminal,
    authToken,
  ]);

  async function handleReplayRecordedAttempt() {
    if (!apiUrl || !authToken || !attempt?.attemptId || replayLoading) return;
    const targetAttemptId = attempt.attemptId;
    revokeReplayBlob();
    const myEpoch = ++replayEpochRef.current;
    const controller = new AbortController();
    replayAbortRef.current = controller;
    let timedOut = false;
    const timeoutId = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 15000);
    setReplayLoading(true);
    setReplayError('');
    try {
      const response = await fetch(`${apiUrl}/attempts/${targetAttemptId}/audio`, {
        headers: { Authorization: `Bearer ${authToken}` },
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error('AUDIO_UNAVAILABLE');
      }
      const blob = await response.blob();
      if (
        !mountedRef.current ||
        document.hidden ||
        !adultEvidenceUnlockedRef.current ||
        replayEpochRef.current !== myEpoch ||
        targetAttemptId !== attempt.attemptId
      ) {
        return;
      }
      const nextUrl = URL.createObjectURL(blob);
      replayBlobRef.current = nextUrl;
      setReplayBlobUrl(nextUrl);
    } catch (err) {
      if (replayEpochRef.current !== myEpoch) {
        return;
      }
      if ((err as Error)?.name === 'AbortError' && !timedOut) {
        return;
      }
      if (mountedRef.current && adultEvidenceUnlockedRef.current) {
        setReplayError(
          timedOut
            ? 'Quá thời gian tải bản thu (15 giây). Vui lòng bấm thử lại.'
            : 'Không tải được bản thu vừa nói (có thể quyền đã thay đổi hoặc bản thu đã hết hạn).',
        );
      }
    } finally {
      clearTimeout(timeoutId);
      if (replayEpochRef.current === myEpoch && mountedRef.current) {
        setReplayLoading(false);
      }
    }
  }

  const exerciseIndexById = useMemo(() => {
    const map = new Map<string, number>();
    exercises.forEach((item, index) => {
      map.set(item.id, index);
    });
    return map;
  }, [exercises]);

  const filteredExercises = useMemo(() => {
    return exercises.filter(item => {
      if (modeFilter !== 'ALL' && item.interactionMode !== modeFilter) return false;
      if (deckUnitFilter !== 'ALL' && item.contentUnit !== deckUnitFilter) return false;
      if (deckStageFilter !== 'ALL' && resolveExerciseCurriculumStage(item) !== deckStageFilter) {
        return false;
      }
      return true;
    });
  }, [deckStageFilter, deckUnitFilter, exercises, modeFilter]);

  const orderedDeckExercises = useMemo(() => {
    if (deckShuffleSeed === 0) return filteredExercises;
    return shuffleDeckDeterministic(filteredExercises, deckShuffleSeed);
  }, [deckShuffleSeed, filteredExercises]);

  const activeDeckPosition = useMemo(() => {
    const idx = orderedDeckExercises.findIndex(item => item.id === exerciseId);
    return idx >= 0 ? idx + 1 : orderedDeckExercises.length > 0 ? 1 : 0;
  }, [exerciseId, orderedDeckExercises]);

  const displayedExercises = useMemo(() => {
    if (modeFilter !== 'ALL' || deckStageFilter !== 'ALL' || showAllLessons) {
      return filteredExercises;
    }
    const topEight = filteredExercises.slice(0, 8);
    if (exerciseId && !topEight.some(item => item.id === exerciseId)) {
      const currentItem = filteredExercises.find(item => item.id === exerciseId);
      if (currentItem) {
        return [...topEight.slice(0, 7), currentItem];
      }
    }
    return topEight;
  }, [deckStageFilter, exerciseId, filteredExercises, modeFilter, showAllLessons]);

  const isTechnicalAttempt = Boolean(
    attempt &&
    (attempt.jobStatus === 'FAILED' ||
      attempt.jobStatus === 'TIMED_OUT' ||
      attempt.feedbackCode === 'TECHNICAL_ERROR'),
  );

  const isCancelledOrInterruptedAttempt = Boolean(
    attempt &&
    (attempt.jobStatus === 'CANCELLED' ||
      attempt.jobStatus === 'EXPIRED' ||
      attempt.jobStatus === 'UPLOAD_FAILED' ||
      attempt.feedbackCode === 'CANCELLED'),
  );

  const isInFlightAttempt = Boolean(
    attempt &&
    !TERMINAL_STATES.has(attempt.jobStatus) &&
    attempt.jobStatus !== 'UPLOAD_FAILED',
  );

  const isLessonSwitchLocked =
    busy ||
    isInFlightAttempt ||
    stage === 'RECORDING' ||
    stage === 'WAITING' ||
    stage === 'UPLOADING' ||
    playingModelAudio;

  const deckSwitchLocked = isLessonSwitchLocked || orderedDeckExercises.length <= 1;

  function applyDeckFilterAndSync(
    nextMode: 'ALL' | InteractionModeType,
    nextUnit: 'ALL' | ContentUnitType,
    nextStage: 'ALL' | CurriculumStageType = deckStageFilter,
  ) {
    if (isLessonSwitchLocked) return;
    setModeFilter(nextMode);
    setDeckUnitFilter(nextUnit);
    setDeckStageFilter(nextStage);
    const matching = exercises.filter(item => {
      if (nextMode !== 'ALL' && item.interactionMode !== nextMode) return false;
      if (nextUnit !== 'ALL' && item.contentUnit !== nextUnit) return false;
      if (nextStage !== 'ALL' && resolveExerciseCurriculumStage(item) !== nextStage) return false;
      return true;
    });
    if (matching.length > 0 && !matching.some(item => item.id === exerciseId)) {
      onStopModelAudio?.();
      onSelectExercise(matching[0].id);
    }
  }

  function handleStepChildDeck(delta: -1 | 1) {
    if (deckSwitchLocked) return;
    const nextItem = stepDeckExercise(orderedDeckExercises, exerciseId, delta, true);
    if (!nextItem || nextItem.id === exerciseId) return;
    onStopModelAudio?.();
    runWithViewTransition(() => {
      onSelectExercise(nextItem.id);
    });
  }

  // Zero-Cloud local Web Audio VAD auto-stop when child finishes speaking in Hôm nay practice
  useEffect(() => {
    if (stage !== 'RECORDING' || !recordingStream || typeof window === 'undefined') {
      autoStoppedForRecordingRef.current = false;
      return;
    }
    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    recordingStartedAtMsRef.current = typeof performance !== 'undefined' ? performance.now() : Date.now();
    autoStoppedForRecordingRef.current = false;

    const { minVoicedMs, silenceHoldMs } = computeChildPracticeVadThresholds(
      exercise?.contentUnit,
      exercise?.targetText,
    );

    let ctx: AudioContext | null = null;
    let timerId: ReturnType<typeof setInterval> | null = null;
    try {
      ctx = new AudioCtx();
      if (isAudioContextPausedOrInterrupted(ctx)) {
        void ensureAudioContextRunning(ctx);
      }
      const src = ctx.createMediaStreamSource(recordingStream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      src.connect(analyser);
      const buf = new Float32Array(analyser.fftSize);
      let voicedMs = 0;
      let trailingSilenceMs = 0;

      timerId = setInterval(() => {
        if (!mountedRef.current || autoStoppedForRecordingRef.current) return;
        if (isAudioContextPausedOrInterrupted(ctx)) {
          void ensureAudioContextRunning(ctx);
        }
        analyser.getFloatTimeDomainData(buf);
        let sq = 0;
        for (let i = 0; i < buf.length; i++) {
          const v = buf[i] ?? 0;
          sq += v * v;
        }
        const rms = Math.sqrt(sq / buf.length);
        if (rms >= 0.016) {
          voicedMs += 70;
          trailingSilenceMs = 0;
        } else if (voicedMs >= minVoicedMs) {
          trailingSilenceMs += 70;
          if (trailingSilenceMs >= silenceHoldMs) {
            autoStoppedForRecordingRef.current = true;
            onToggleRecord();
          }
        }
      }, 70);
    } catch {
      // Ignore if synthetic stream in headless tests cannot attach AudioContext
    }

    return () => {
      if (timerId !== null) clearInterval(timerId);
      if (ctx) {
        void ctx.close().catch(() => undefined);
      }
    };
  }, [exercise?.contentUnit, exercise?.targetText, onToggleRecord, recordingStream, stage]);

  useEffect(() => {
    if (
      stage !== 'FEEDBACK' ||
      !attempt ||
      !TERMINAL_STATES.has(attempt.jobStatus) ||
      attempt.evaluation?.feedbackCode !== 'TARGET_MATCHED' ||
      deckSwitchLocked ||
      orderedDeckExercises.length <= 1
    ) {
      return;
    }
    if (autoAdvancedAttemptIdRef.current === attempt.attemptId) {
      return;
    }
    const timer = setTimeout(() => {
      if (!mountedRef.current) return;
      autoAdvancedAttemptIdRef.current = attempt.attemptId;
      const nextItem = stepDeckExercise(orderedDeckExercises, exerciseId, 1, true);
      if (nextItem && nextItem.id !== exerciseId) {
        onStopModelAudio?.();
        runWithViewTransition(() => {
          onSelectExercise(nextItem.id);
        });
      }
    }, 480);
    return () => clearTimeout(timer);
  }, [
    attempt,
    deckSwitchLocked,
    exerciseId,
    onSelectExercise,
    onStopModelAudio,
    orderedDeckExercises,
    stage,
  ]);

  function handleShuffleChildDeck() {
    if (deckSwitchLocked) return;
    const nextSeed = deckShuffleSeed === 0 ? 701 : deckShuffleSeed + 31;
    let nextShuffled = shuffleDeckDeterministic(filteredExercises, nextSeed);
    if (nextShuffled.length > 1 && nextShuffled[0].id === exerciseId) {
      nextShuffled = [...nextShuffled.slice(1), nextShuffled[0]];
    }
    const nextTarget = nextShuffled[0];
    onStopModelAudio?.();
    runWithViewTransition(() => {
      setDeckShuffleSeed(nextSeed);
      if (nextTarget) {
        onSelectExercise(nextTarget.id);
      }
    });
  }

  const mappedChildFeedback = useMemo(() => {
    if (
      !attempt ||
      isTechnicalAttempt ||
      isCancelledOrInterruptedAttempt ||
      !TERMINAL_STATES.has(attempt.jobStatus)
    ) {
      return null;
    }
    const code = attempt.feedbackCode;
    if (
      code === 'TARGET_MATCHED' ||
      code === 'NOT_MATCHED' ||
      code === 'NEEDS_REVIEW' ||
      code === 'RECORD_AGAIN'
    ) {
      return mapFeedbackToChildView(code as ChildFeedbackInputCode);
    }
    if (attempt.jobStatus === 'REJECTED') {
      return mapFeedbackToChildView('RECORD_AGAIN');
    }
    return mapFeedbackToChildView('NEEDS_REVIEW');
  }, [attempt, isTechnicalAttempt, isCancelledOrInterruptedAttempt]);

  const feedback = isTechnicalAttempt
    ? 'Hệ thống cần kiểm tra lại âm thanh, mình cùng thử lại sau ít phút nhé.'
    : isCancelledOrInterruptedAttempt
      ? 'Lượt nói đã tạm dừng. Khi nào sẵn sàng, mình bấm thu âm lại nhé.'
      : isInFlightAttempt || stage === 'WAITING' || stage === 'UPLOADING'
        ? 'Chim Chích đang lắng nghe lượt vừa rồi…'
        : mappedChildFeedback
          ? mappedChildFeedback.text
          : exercise?.interactionMode === 'LISTEN_REPEAT'
            ? 'Bấm nút thu âm để nói cùng Chim Chích!'
            : exercise?.interactionMode === 'CHOICE_SPEAK'
              ? 'Chọn từ rồi bấm nút thu âm nói nhé!'
              : 'Đây là gì nhỉ? Mình nhìn hình và gọi tên nhé.';

  const [playbackWatchdogCleared, setPlaybackWatchdogCleared] = useState(false);
  const [cooldownWatchdogCleared, setCooldownWatchdogCleared] = useState(false);

  useEffect(() => {
    if (!playingModelAudio) {
      setPlaybackWatchdogCleared(false);
      return;
    }
    const stalledTimer = setTimeout(() => {
      if (
        !modelAudioElement ||
        modelAudioElement.ended ||
        Boolean(modelAudioElement.error) ||
        (modelAudioElement.paused && modelAudioElement.currentTime === 0)
      ) {
        setPlaybackWatchdogCleared(true);
        onStopModelAudio?.();
      }
    }, 900);
    const maxPlaybackTimer = setTimeout(() => {
      setPlaybackWatchdogCleared(true);
      onStopModelAudio?.();
    }, 4500);
    return () => {
      clearTimeout(stalledTimer);
      clearTimeout(maxPlaybackTimer);
    };
  }, [exerciseId, modelAudioElement, onStopModelAudio, playingModelAudio]);

  useEffect(() => {
    if (!speakerTailCooldown) {
      setCooldownWatchdogCleared(false);
      return;
    }
    const cooldownTimer = setTimeout(() => {
      setCooldownWatchdogCleared(true);
    }, 400);
    return () => clearTimeout(cooldownTimer);
  }, [speakerTailCooldown]);

  const effectivePlayingModelAudio = playingModelAudio && !playbackWatchdogCleared;
  const effectiveSpeakerTailCooldown = speakerTailCooldown && !cooldownWatchdogCleared;

  const mascotState =
    effectivePlayingModelAudio || stage === 'RECORDING'
      ? 'listening'
      : isInFlightAttempt || stage === 'WAITING' || stage === 'UPLOADING'
        ? 'thinking'
        : isTechnicalAttempt
          ? 'sleepy'
          : isCancelledOrInterruptedAttempt
            ? 'hello'
            : stage === 'FEEDBACK' && mappedChildFeedback
              ? mappedChildFeedback.mascotState
              : stage === 'FEEDBACK'
                ? 'happy'
                : 'hello';

  const mascotCompanionGreeting =
    effectivePlayingModelAudio
      ? 'Bé lắng nghe giọng đọc mẫu nhé!'
      : stage === 'RECORDING'
        ? 'Chích đang nghiêng tai nghe trực tiếp từng tiếng của bé…'
        : isInFlightAttempt || stage === 'WAITING' || stage === 'UPLOADING'
          ? 'Chích đang lắng nghe kỹ lượt vừa rồi…'
          : stage === 'FEEDBACK' && attempt?.jobStatus === 'REJECTED'
            ? 'Chích chưa nghe rõ, mình nói to hơn một chút nhé!'
            : stage === 'FEEDBACK' && mappedChildFeedback
              ? 'Tuyệt vời! Bé vừa cất giọng thật rõ ràng!'
              : 'Cùng nói vui với Chim Chích nhé!';

  const activeTurnStep = effectivePlayingModelAudio
    ? 1
    : stage === 'RECORDING' ||
      stage === 'PERMISSION_REQUEST' ||
      stage === 'UPLOADING' ||
      stage === 'WAITING' ||
      isInFlightAttempt
      ? 3
      : stage === 'FEEDBACK' && (!attempt || TERMINAL_STATES.has(attempt.jobStatus))
        ? 4
        : 2;

  const safeChimChichPrompt = useMemo(() => {
    if (!exercise || shouldHideTargetTextInChildMode(exercise.interactionMode)) {
      return 'Đây là gì nhỉ? Mình nhìn hình và gọi tên nhé.';
    }
    if (exercise.interactionMode === 'CHOICE_SPEAK') {
      return 'Chọn từ bé thích rồi nói to nhé!';
    }
    return `Nghe mẫu rồi nói ${exercise.targetText} nhé!`;
  }, [exercise]);

  const showCelebrationBurst = Boolean(
    stage === 'FEEDBACK' &&
    !isInFlightAttempt &&
    !isTechnicalAttempt &&
    !isCancelledOrInterruptedAttempt &&
    attempt?.jobStatus !== 'REJECTED',
  );

  const [lessonDrawerOpen, setLessonDrawerOpen] = useState<boolean>(false);

  useEffect(() => {
    if (focusMode || stage === 'RECORDING' || stage === 'UPLOADING' || stage === 'WAITING') {
      setLessonDrawerOpen(false);
    }
  }, [focusMode, stage]);

  const resolvedStagePromptImg = resolveMediaHref(apiUrl ?? '', exercise?.promptImage);
  const resolvedModelAudioUrl = resolveMediaHref(apiUrl ?? '', exercise?.modelAudio);
  const resolvedSouthernModelAudioUrl = resolveMediaHref(
    apiUrl ?? '',
    exercise?.southernModelAudio,
  );
  const resolvedMinimalPairAudioUrl = resolveMediaHref(apiUrl ?? '', exercise?.minimalPairAudio);
  const resolvedDialoguePromptAudioUrl = resolveMediaHref(
    apiUrl ?? '',
    exercise?.dialoguePromptAudio,
  );

  useEffect(() => {
    if (stage === 'RECORDING' || stage === 'UPLOADING' || stage === 'WAITING') {
      return;
    }
    const activeDeck = orderedDeckExercises.length > 0 ? orderedDeckExercises : exercises;
    const nextExercise = stepDeckExercise(activeDeck, exerciseId, 1, true);
    const hasNext = Boolean(nextExercise && nextExercise.id !== exercise?.id);
    const nextModelUrl = hasNext ? resolveMediaHref(apiUrl ?? '', nextExercise?.modelAudio) : '';
    const nextSouthernUrl = hasNext
      ? resolveMediaHref(apiUrl ?? '', nextExercise?.southernModelAudio)
      : '';
    const nextMinimalPairUrl = hasNext
      ? resolveMediaHref(apiUrl ?? '', nextExercise?.minimalPairAudio)
      : '';
    const nextDialoguePromptUrl = hasNext
      ? resolveMediaHref(apiUrl ?? '', nextExercise?.dialoguePromptAudio)
      : '';
    preloadAudioUrls([
      resolvedModelAudioUrl,
      resolvedSouthernModelAudioUrl,
      resolvedMinimalPairAudioUrl,
      resolvedDialoguePromptAudioUrl,
      nextModelUrl,
      nextSouthernUrl,
      nextMinimalPairUrl,
      nextDialoguePromptUrl,
    ]);
  }, [
    apiUrl,
    exercise?.id,
    exerciseId,
    exercises,
    orderedDeckExercises,
    resolvedDialoguePromptAudioUrl,
    resolvedMinimalPairAudioUrl,
    resolvedModelAudioUrl,
    resolvedSouthernModelAudioUrl,
    stage,
  ]);
  const effectiveAdultAttempt =
    attempt && (attempt.speech != null || attempt.evaluation != null)
      ? attempt
      : (adultAttemptDetail ?? attempt);
  const safeObservedTranscript = useMemo(
    () => sanitizeObservedTranscriptForDisplay(effectiveAdultAttempt?.speech?.transcript),
    [effectiveAdultAttempt?.speech?.transcript],
  );
  const effectiveTargetText =
    exercise?.interactionMode === 'CHOICE_SPEAK' && selectedChoiceOption
      ? selectedChoiceOption
      : (exercise?.targetText ?? '');

  const childShowableScore = useMemo(() => {
    if (!effectiveAdultAttempt) {
      return computeEncouragingAiScore({ hasAttempt: false });
    }
    return computeEncouragingAiScore({
      targetText: effectiveTargetText || null,
      acceptedAnswers: exercise?.acceptedAnswers ?? null,
      jobStatus: effectiveAdultAttempt.jobStatus,
      feedbackCode:
        effectiveAdultAttempt.evaluation?.feedbackCode ?? effectiveAdultAttempt.feedbackCode,
      transcript: effectiveAdultAttempt.speech?.transcript ?? null,
      speechDetected: effectiveAdultAttempt.speech?.quality?.speechDetected ?? null,
      hasAttempt: true,
    });
  }, [effectiveAdultAttempt, effectiveTargetText, exercise?.acceptedAnswers]);

  const instantCompanionHint = useMemo(() => {
    if (!supervisingAdultMode || !exercise) return null;
    const observed = effectiveAdultAttempt?.speech?.transcript?.trim();
    if (!observed) return null;
    try {
      return buildVietnamesePhonologicalCompanionHint({
        targetText: effectiveTargetText,
        acceptedAnswers: exercise.acceptedAnswers,
        observedTranscript: observed,
      });
    } catch {
      return null;
    }
  }, [
    effectiveAdultAttempt?.speech?.transcript,
    effectiveTargetText,
    exercise,
    supervisingAdultMode,
  ]);
  const syllableAlignment = useMemo(() => {
    if (!supervisingAdultMode || !exercise) return null;
    const observed = effectiveAdultAttempt?.speech?.transcript?.trim();
    if (!observed) return null;
    try {
      return analyzeVietnameseUtteranceAlignment(
        effectiveTargetText,
        observed,
        childAgeBand === '7-8' ? '7-8' : '4-6',
        exercise.acceptedAnswers,
      );
    } catch {
      return null;
    }
  }, [
    childAgeBand,
    effectiveAdultAttempt?.speech?.transcript,
    effectiveTargetText,
    exercise,
    supervisingAdultMode,
  ]);

  const activeStageKey = resolveExerciseCurriculumStage(exercise);
  const activeStageMeta = CURRICULUM_STAGE_META[activeStageKey];
  const hideChildAnswer = Boolean(exercise && shouldHideTargetTextInChildMode(exercise.interactionMode));
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const [rhythmElapsedMs, setRhythmElapsedMs] = useState(0);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const syncMotion = () => {
      const docAttr =
        typeof document !== 'undefined' &&
        document.documentElement?.getAttribute('data-reduced-motion') === 'reduce';
      setPrefersReducedMotion(Boolean(docAttr || mq?.matches));
    };
    syncMotion();
    mq?.addEventListener?.('change', syncMotion);
    return () => {
      mq?.removeEventListener?.('change', syncMotion);
    };
  }, []);

  const effectiveReducedMotion = reducedMotion ?? prefersReducedMotion;
  const phraseRhythmPlan = useMemo(
    () =>
      buildThreeBeatPhraseRhythmPlan({
        targetText: effectiveTargetText,
        contentUnit: exercise?.contentUnit ?? null,
        hideTargetText: hideChildAnswer,
        playbackRate,
      }),
    [effectiveTargetText, exercise?.contentUnit, hideChildAnswer, playbackRate],
  );
  const isRhythmCadenceActive = Boolean(
    phraseRhythmPlan && (playingModelAudio || stage === 'RECORDING'),
  );

  useEffect(() => {
    if (!isRhythmCadenceActive || effectiveReducedMotion || !phraseRhythmPlan) {
      setRhythmElapsedMs(0);
      return;
    }
    const startedAt = typeof performance !== 'undefined' ? performance.now() : Date.now();
    setRhythmElapsedMs(0);
    const intervalId = setInterval(() => {
      if (!mountedRef.current) return;
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      setRhythmElapsedMs(Math.max(0, now - startedAt));
    }, 180);
    return () => clearInterval(intervalId);
  }, [effectiveReducedMotion, exercise?.id, isRhythmCadenceActive, phraseRhythmPlan]);

  const activeRhythmBeat = useMemo(
    () =>
      phraseRhythmPlan
        ? resolveActivePhraseRhythmBeat({
            isPlayingOrRecording: isRhythmCadenceActive,
            reducedMotion: effectiveReducedMotion,
            elapsedMs: rhythmElapsedMs,
            beatIntervalMs: phraseRhythmPlan.beatIntervalMs,
          })
        : null,
    [effectiveReducedMotion, isRhythmCadenceActive, phraseRhythmPlan, rhythmElapsedMs],
  );
  const resolvedArticulatoryCue = useMemo(() => {
    if (!exercise || hideChildAnswer) return null;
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
        tonguePlacement: customCue.tonguePlacement ?? customCue.tongueVi ?? '',
        lipShape: customCue.lipShape ?? customCue.lipsVi ?? '',
        airflowGuide: customCue.airflowGuide ?? customCue.airflowVi ?? '',
        mouthAsset4d:
          customCue.mouthAsset4d ??
          resolveMouthStudioAsset(exercise.phonologicalPair, exercise.targetText),
      };
    }
    if (exercise.phonologicalPair && DEFAULT_ARTICULATORY_CUES_BY_PAIR[exercise.phonologicalPair]) {
      const def = DEFAULT_ARTICULATORY_CUES_BY_PAIR[exercise.phonologicalPair]!;
      return {
        tonguePlacement: def.tonguePlacement,
        lipShape: def.lipShape,
        airflowGuide: def.airflowGuide,
        mouthAsset4d: resolveMouthStudioAsset(exercise.phonologicalPair, exercise.targetText),
      };
    }
    return null;
  }, [exercise, hideChildAnswer]);

  const effectiveReplaySrc = localRecordedAudioUrl || replayBlobUrl || '';
  const activeLessonSafeTitle = exercise
    ? childSafeExerciseLabel(exercise, exerciseIndexById.get(exercise.id) ?? 0)
    : 'Chọn bài học';

  return (
    <div className="child-practice-column child-practice-shell" id="practice-section">
      <section className="panel practice" data-testid="child.practice.card">
        <div className="practice-head">
          <span className="eyebrow">
            {exercise?.interactionMode === 'LISTEN_REPEAT'
              ? 'NGHE MẪU · NHẮC LẠI'
              : exercise?.interactionMode === 'CHOICE_SPEAK'
                ? 'CHỌN TỪ · NÓI CÙNG MÌNH'
                : 'NHÌN HÌNH · GỌI TÊN'}
          </span>
          <span className="status" role="status" data-stage={stage}>
            {stage === 'IDLE' && !playingModelAudio
              ? 'Sẵn sàng cùng bé'
              : friendlyStageLabel(stage, playingModelAudio)}
          </span>
        </div>

        {/* Main 2-Column Stage Grid: Left (Lesson Drawer + Prompt Card + Mascot) | Right (4-Step + Listen + Record Orb + Adult Tools) */}
        <div className="practice-stage-card child-stage-grid">
          <OneShotConfetti active={showCelebrationBurst} />

          <div className="child-stage-left">
            <details
              className="lesson-drawer-details"
              data-testid="child.practice.lesson-drawer"
              open={lessonDrawerOpen}
              onToggle={event => setLessonDrawerOpen(event.currentTarget.open)}
              onKeyDown={event => {
                if (event.key === 'Escape' && event.currentTarget.open) {
                  event.preventDefault();
                  event.stopPropagation();
                  event.currentTarget.open = false;
                  setLessonDrawerOpen(false);
                  const summary = event.currentTarget.querySelector('summary');
                  if (summary instanceof HTMLElement) summary.focus();
                }
              }}
            >
              <summary className="lesson-drawer-summary">
                <span className="lesson-drawer-summary-label">
                  <PopIcon name="book" size={16} />
                  <span>
                    <strong>{activeLessonSafeTitle}</strong> · Đổi bài
                  </span>
                </span>
              </summary>
              <div className="lesson-selector-block" data-testid="child.practice.lesson-selector">
                <div className="lesson-selector-header">
                  {!focusMode && (
                    <div className="lesson-mode-chips" role="group" aria-label="Lọc theo cách luyện">
                      <button
                        type="button"
                        className={modeFilter === 'ALL' ? 'chip-btn active' : 'chip-btn'}
                        aria-pressed={modeFilter === 'ALL'}
                        disabled={isLessonSwitchLocked}
                        onClick={() => applyDeckFilterAndSync('ALL', deckUnitFilter)}
                      >
                        Tất cả ({exercises.length})
                      </button>
                      <button
                        type="button"
                        className={modeFilter === 'PICTURE_NAMING' ? 'chip-btn active' : 'chip-btn'}
                        aria-pressed={modeFilter === 'PICTURE_NAMING'}
                        disabled={isLessonSwitchLocked}
                        onClick={() => applyDeckFilterAndSync('PICTURE_NAMING', deckUnitFilter)}
                      >
                        <PopIcon name="image" size={16} />
                        <span>Nhìn hình gọi tên</span>
                      </button>
                      <button
                        type="button"
                        className={modeFilter === 'LISTEN_REPEAT' ? 'chip-btn active' : 'chip-btn'}
                        aria-pressed={modeFilter === 'LISTEN_REPEAT'}
                        disabled={isLessonSwitchLocked}
                        onClick={() => applyDeckFilterAndSync('LISTEN_REPEAT', deckUnitFilter)}
                      >
                        <PopIcon name="volume" size={16} />
                        <span>Nghe mẫu nhắc lại</span>
                      </button>
                      <button
                        type="button"
                        className={modeFilter === 'CHOICE_SPEAK' ? 'chip-btn active' : 'chip-btn'}
                        aria-pressed={modeFilter === 'CHOICE_SPEAK'}
                        disabled={isLessonSwitchLocked}
                        onClick={() => applyDeckFilterAndSync('CHOICE_SPEAK', deckUnitFilter)}
                      >
                        <PopIcon name="chat" size={16} />
                        <span>Chọn từ nói</span>
                      </button>
                    </div>
                  )}

                  {!focusMode && (
                    <div className="lesson-unit-chips" role="group" aria-label="Lọc theo đơn vị từ">
                      {(
                        [
                          ['ALL', 'Mọi cấp'],
                          ['WORD', 'Từ đơn'],
                          ['PHRASE', 'Cụm từ'],
                          ['SENTENCE', 'Câu ngắn'],
                        ] as const
                      ).map(([unitKey, label]) => (
                        <button
                          key={unitKey}
                          type="button"
                          className={deckUnitFilter === unitKey ? 'chip-btn active' : 'chip-btn'}
                          aria-pressed={deckUnitFilter === unitKey}
                          disabled={isLessonSwitchLocked}
                          onClick={() => applyDeckFilterAndSync(modeFilter, unitKey)}
                          data-testid={`child.practice.unit.${unitKey.toLowerCase()}`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  )}

                  {!focusMode && (
                    <div className="lesson-stage-chips" role="group" aria-label="Lọc theo 5 chặng ngôn ngữ">
                      <button
                        type="button"
                        className={deckStageFilter === 'ALL' ? 'chip-btn active' : 'chip-btn'}
                        aria-pressed={deckStageFilter === 'ALL'}
                        disabled={isLessonSwitchLocked}
                        onClick={() => applyDeckFilterAndSync(modeFilter, deckUnitFilter, 'ALL')}
                        data-testid="child.practice.stage.all"
                      >
                        Mọi bậc
                      </button>
                      {CURRICULUM_STAGES.map(stKey => {
                        const meta = CURRICULUM_STAGE_META[stKey];
                        return (
                          <button
                            key={stKey}
                            type="button"
                            className={deckStageFilter === stKey ? 'chip-btn active' : 'chip-btn'}
                            aria-pressed={deckStageFilter === stKey}
                            disabled={isLessonSwitchLocked}
                            onClick={() => applyDeckFilterAndSync(modeFilter, deckUnitFilter, stKey)}
                            data-testid={`child.practice.stage.${meta.levelNumber}`}
                          >
                            Bậc {meta.levelNumber}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <label className="lesson-select-inline">
                    Bài luyện
                    <select
                      name="exerciseId"
                      value={exerciseId}
                      disabled={isLessonSwitchLocked}
                      onChange={event => {
                        onSelectExercise(event.target.value);
                        setLessonDrawerOpen(false);
                      }}
                    >
                      {(filteredExercises.length > 0 ? filteredExercises : exercises).map(item => {
                        const canonicalIdx = exerciseIndexById.get(item.id) ?? 0;
                        return (
                          <option
                            key={item.id}
                            value={item.id}
                            data-slot-label={
                              shouldHideTargetTextInChildMode(item.interactionMode)
                                ? `Hình đố vui #${canonicalIdx + 1}`
                                : undefined
                            }
                          >
                            {childSafeExerciseLabel(item, canonicalIdx)}
                          </option>
                        );
                      })}
                    </select>
                  </label>
                </div>

                {!focusMode && (
                  <>
                    {filteredExercises.length === 0 ? (
                      <div className="empty-state-box">
                        <p className="muted no-margin">
                          Chưa có bài thuộc bộ lọc này. Hãy đặt lại bộ lọc để xem toàn bộ bài tập.
                        </p>
                        <button
                          type="button"
                          className="secondary"
                          disabled={isLessonSwitchLocked}
                          onClick={() => applyDeckFilterAndSync('ALL', 'ALL', 'ALL')}
                          data-testid="child.practice.reset-filters"
                        >
                          Hiện tất cả bài
                        </button>
                      </div>
                    ) : (
                      <div className="lesson-cards-grid" role="list" aria-label="Danh sách thẻ tranh bài học">
                        {displayedExercises.map((item, idx) => {
                          const selected = item.id === exerciseId;
                          const canonicalIdx = exerciseIndexById.get(item.id) ?? idx;
                          const safeCardTitle = childSafeExerciseLabel(item, canonicalIdx);
                          const topicMeta = getExerciseTopicMeta(item);
                          void topicMeta;
                          const resolvedCardImg = resolveMediaHref(apiUrl ?? '', item.promptImage);
                          const modeBadge =
                            item.interactionMode === 'LISTEN_REPEAT'
                              ? { iconName: 'volume' as const, short: 'Nghe mẫu' }
                              : item.interactionMode === 'CHOICE_SPEAK'
                                ? { iconName: 'chat' as const, short: 'Chọn từ' }
                                : { iconName: 'image' as const, short: 'Nhìn hình' };
                          const unitLabel = CONTENT_UNIT_SHORT_LABELS[item.contentUnit];
                          return (
                            <div key={item.id} role="listitem" className="adventure-map-listitem">
                              <button
                                type="button"
                                disabled={isLessonSwitchLocked}
                                aria-current={selected ? 'step' : undefined}
                                data-testid={`child.lesson-card.${item.id}`}
                                data-content-illustration="true"
                                className={selected ? 'lesson-pic-card selected' : 'lesson-pic-card'}
                                onClick={() => {
                                  onSelectExercise(item.id);
                                  setLessonDrawerOpen(false);
                                }}
                              >
                                {resolvedCardImg ? (
                                  <img
                                    src={resolvedCardImg}
                                    alt=""
                                    width={72}
                                    height={72}
                                    className="lesson-pic-thumb"
                                  />
                                ) : (
                                  <span className="lesson-pic-fallback-icon" aria-hidden="true">
                                    <PopIcon name="sparkles" size={24} />
                                  </span>
                                )}
                                <span className="lesson-pic-title">{safeCardTitle}</span>
                                <small className="lesson-pic-mode">
                                  <span className="lesson-meta-chip">
                                    <PopIcon name={modeBadge.iconName} size={13} /> {modeBadge.short} ·{' '}
                                    {unitLabel}
                                  </span>
                                </small>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {modeFilter === 'ALL' && filteredExercises.length > 8 && (
                      <div className="lesson-selector-footer">
                        <button
                          type="button"
                          className="secondary"
                          disabled={isLessonSwitchLocked}
                          aria-expanded={showAllLessons}
                          onClick={() => setShowAllLessons(prev => !prev)}
                          data-testid="child.practice.toggle-all-lessons"
                        >
                          {showAllLessons
                            ? 'Thu gọn kho bài trên màn chính'
                            : `Xem toàn bộ kho bài (${filteredExercises.length})`}
                        </button>
                        {onOpenLibrary && (
                          <button
                            type="button"
                            className="text-button"
                            onClick={onOpenLibrary}
                            data-testid="child.practice.open-library"
                          >
                            <PopIcon name="book" size={16} />
                            <span>Mở Kho giọng mẫu 30 chủ đề →</span>
                          </button>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            </details>

            <div className="prompt-card">
              {!hideChildAnswer && exercise?.dialoguePrompt && (
                <div className="dialogue-prompt-bubble" data-testid="child.practice.dialogue-prompt">
                  <PopIcon name="chat" size={16} />
                  <span>
                    <strong>Chim Chích hỏi:</strong> “{exercise.dialoguePrompt}”
                  </span>
                </div>
              )}

              <div className="prompt-visual-split">
                <div className="prompt-visual-primary">
                  {resolvedStagePromptImg ? (
                    <img
                      className="animal"
                      src={resolvedStagePromptImg}
                      alt={
                        exercise && shouldHideTargetTextInChildMode(exercise.interactionMode)
                          ? 'Đố tranh vui — Đây là gì nhỉ?'
                          : exercise?.title ?? ''
                      }
                      width={156}
                      height={156}
                    />
                  ) : (
                    <div className="animal lesson-stage-mascot-fallback" aria-hidden="true">
                      <MascotChichSvg state="listening" size={128} />
                    </div>
                  )}
                </div>
              </div>

              <ChildPracticeGuardNotice
                interactionMode={exercise?.interactionMode ?? 'PICTURE_NAMING'}
                targetText={exercise?.targetText}
                exerciseId={exercise?.id ?? exerciseId}
                acceptedAnswers={exercise?.acceptedAnswers}
                ageBand={childAgeBand}
                hasPromptImage={Boolean(resolvedStagePromptImg)}
                selectedChoiceOption={selectedChoiceOption}
                onSelectChoiceOption={setSelectedChoiceOption}
              />

              <MascotBadge state={mascotState} message={mascotCompanionGreeting} />
            </div>
          </div>

          <div className="child-stage-right">
            {/* 4-Step Visual Turn Stepper (UI-04: Nghe mẫu -> Đến lượt bé -> Đang nghe -> Xong) */}
            <div className="turn-stepper" aria-label="Các bước lượt nói của bé" data-testid="child.practice.stepper">
              <div className={activeTurnStep === 1 ? 'turn-step active' : activeTurnStep > 1 ? 'turn-step done' : 'turn-step'}>
                <span className="turn-dot">1</span>
                <span>Nghe mẫu</span>
              </div>
              <div className={activeTurnStep === 2 ? 'turn-step active' : activeTurnStep > 2 ? 'turn-step done' : 'turn-step'}>
                <span className="turn-dot">2</span>
                <span>Đến lượt bé</span>
              </div>
              <div className={activeTurnStep === 3 ? 'turn-step active' : activeTurnStep > 3 ? 'turn-step done' : 'turn-step'}>
                <span className="turn-dot">3</span>
                <span>Đang nghe</span>
              </div>
              <div className={activeTurnStep === 4 ? 'turn-step active' : 'turn-step'}>
                <span className="turn-dot">4</span>
                <span>Xong</span>
              </div>
            </div>

            {/* VN-Law 91/2025/QH15 Điều 24 & Luật Trẻ em 102/2016/QH13 Điều 54: Child Assent for ageBand 7-8 */}
            {childAgeBand === '7-8' && consentActive && (
              <div
                className="mic-preflight-panel child-assent-compact"
                role="region"
                aria-label="Ý kiến đồng thuận của bé từ 7 tuổi"
                data-testid="child.assent-card"
                data-assent-state={
                  Boolean(childAssentGrantedAt) && localAssentState === 'GRANTED'
                    ? 'GRANTED'
                    : localAssentState === 'DECLINED'
                      ? 'DECLINED'
                      : 'PENDING'
                }
              >
                <p className="field-hint">
                  <strong>{VN_DATA_PROTECTION_COMPLIANCE.childAssentPromptVi}</strong>{' '}
                  {Boolean(childAssentGrantedAt) && localAssentState === 'GRANTED'
                    ? 'Con đã sẵn sàng luyện nói cùng Chim Chích. Con có thể tạm nghỉ bất cứ lúc nào.'
                    : localAssentState === 'DECLINED'
                      ? 'Không sao cả! Khi nào con sẵn sàng thì bấm "Con sẵn sàng!" để bắt đầu nhé.'
                      : 'Con bấm "Con sẵn sàng!" nếu muốn cùng chơi và luyện nói với Chim Chích nhé.'}
                </p>
                <div className="actions">
                  <button
                    type="button"
                    className={
                      Boolean(childAssentGrantedAt) && localAssentState === 'GRANTED'
                        ? 'pop-btn pop-btn-primary'
                        : 'secondary'
                    }
                    aria-pressed={Boolean(childAssentGrantedAt) && localAssentState === 'GRANTED'}
                    disabled={assentBusy || busy}
                    data-testid="child.assent-grant"
                    onClick={() => {
                      if (onUpdateChildAssent) {
                        setAssentBusy(true);
                        void Promise.resolve(onUpdateChildAssent(true))
                          .then(ok => {
                            if (mountedRef.current && ok !== false) {
                              setLocalAssentState('GRANTED');
                            }
                          })
                          .catch(() => undefined)
                          .finally(() => {
                            if (mountedRef.current) setAssentBusy(false);
                          });
                      } else if (apiUrl && authToken && childId) {
                        setAssentBusy(true);
                        void fetch(`${apiUrl}/children/${childId}/assent`, {
                          method: 'PUT',
                          headers: {
                            'content-type': 'application/json',
                            authorization: `Bearer ${authToken}`,
                          },
                          body: JSON.stringify({ assentGranted: true }),
                        })
                          .then(res => {
                            if (mountedRef.current && res.ok) {
                              setLocalAssentState('GRANTED');
                            }
                          })
                          .catch(() => undefined)
                          .finally(() => {
                            if (mountedRef.current) setAssentBusy(false);
                          });
                      } else {
                        setLocalAssentState('GRANTED');
                      }
                    }}
                  >
                    <PopIcon name="check" size={16} />
                    <span>Con sẵn sàng!</span>
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    aria-pressed={localAssentState === 'DECLINED'}
                    disabled={assentBusy || busy}
                    data-testid="child.assent-decline"
                    onClick={() => {
                      stopMicPreflight();
                      onStopModelAudio?.();
                      setLocalAssentState('DECLINED');
                      if (onUpdateChildAssent) {
                        setAssentBusy(true);
                        void Promise.resolve(onUpdateChildAssent(false)).finally(() => {
                          if (mountedRef.current) setAssentBusy(false);
                        });
                      } else if (apiUrl && authToken && childId) {
                        setAssentBusy(true);
                        void fetch(`${apiUrl}/children/${childId}/assent`, {
                          method: 'PUT',
                          headers: {
                            'content-type': 'application/json',
                            authorization: `Bearer ${authToken}`,
                          },
                          body: JSON.stringify({ assentGranted: false }),
                        })
                          .catch(() => undefined)
                          .finally(() => {
                            if (mountedRef.current) setAssentBusy(false);
                          });
                      }
                    }}
                  >
                    <span>Để lúc khác nhé</span>
                  </button>
                </div>
              </div>
            )}

            {exercise && !shouldHideTargetTextInChildMode(exercise.interactionMode) && exercise.modelAudio && (
              <div className="practice-listen-controls">
                <button
                  type="button"
                  className="secondary tactile-listen-btn"
                  disabled={
                    busy ||
                    stage === 'RECORDING' ||
                    (effectivePlayingModelAudio && !onStopModelAudio)
                  }
                  onClick={() => {
                    stopMicPreflight();
                    if (effectivePlayingModelAudio && onStopModelAudio) {
                      setPlaybackWatchdogCleared(true);
                      onStopModelAudio();
                      return;
                    }
                    setPlaybackWatchdogCleared(false);
                    onPlayModelPrompt();
                  }}
                  data-testid="child.practice.play-sample"
                >
                  <PopIcon name={effectivePlayingModelAudio ? 'stop' : 'volume'} size={18} />
                  <span>{effectivePlayingModelAudio ? 'Dừng phát mẫu' : 'Nghe mẫu'}</span>
                </button>
                {onChangePlaybackRate && (
                  <div className="practice-rate-pills" role="group" aria-label="Tốc độ giọng mẫu">
                    <button
                      type="button"
                      className={playbackRate === 0.8 ? 'chip-btn active' : 'chip-btn'}
                      aria-pressed={playbackRate === 0.8}
                      disabled={effectivePlayingModelAudio}
                      onClick={() => onChangePlaybackRate(0.8)}
                      data-testid="child.practice.rate-slow"
                    >
                      <PopIcon name="turtle" size={16} />
                      <span>0,8×</span>
                    </button>
                    <button
                      type="button"
                      className={playbackRate === 1 ? 'chip-btn active' : 'chip-btn'}
                      aria-pressed={playbackRate === 1}
                      disabled={effectivePlayingModelAudio}
                      onClick={() => onChangePlaybackRate(1)}
                      data-testid="child.practice.rate-normal"
                    >
                      <PopIcon name="play" size={16} />
                      <span>1,0×</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {exercise?.interactionMode === 'PICTURE_NAMING' && (
              <p className="muted" data-testid="child.practice.picture-naming-hint">
                Bài đố tranh: mình nhìn hình và tự gọi tên nhé!
              </p>
            )}

            <div className="record-stage-group">
              <div
                className={
                  stage === 'RECORDING' ? 'record-pulse-shell is-recording' : 'record-pulse-shell'
                }
              >
                <span className="record-pulse-ring ring-1" aria-hidden="true" />
                <span className="record-pulse-ring ring-2" aria-hidden="true" />
                <span className="record-pulse-ring ring-3" aria-hidden="true" />
                <button
                  type="button"
                  className={
                    stage === 'RECORDING'
                      ? 'record record-orb record-recording'
                      : stage === 'FEEDBACK'
                        ? 'record record-orb record-done'
                        : 'record record-orb'
                  }
                  disabled={
                    !consentActive ||
                    (effectivePlayingModelAudio && !onStopModelAudio) ||
                    (busy && stage !== 'RECORDING')
                  }
                  onClick={() => {
                    onToggleRecord();
                    stopMicPreflight();
                    if (childAgeBand === '7-8' && localAssentState !== 'GRANTED') {
                      setLocalAssentState('GRANTED');
                      if (onUpdateChildAssent) {
                        setTimeout(() => {
                          void Promise.resolve(onUpdateChildAssent(true)).catch(() => undefined);
                        }, 0);
                      }
                    }
                  }}
                  aria-pressed={stage === 'RECORDING'}
                  aria-label={stage === 'RECORDING' ? 'Dừng ghi âm' : 'Ghi âm giọng của bé'}
                  data-testid="child.practice.record-btn"
                >
                  <PopIcon
                    name={
                      stage === 'RECORDING'
                        ? 'stop'
                        : effectivePlayingModelAudio
                          ? 'volume-wave'
                          : 'mic'
                    }
                    size={64}
                    className="record-orb-icon"
                  />
                  <span className="sr-only">
                    {stage === 'RECORDING'
                      ? 'Dừng ghi âm'
                      : playingModelAudio
                        ? 'Đang phát mẫu…'
                        : speakerTailCooldown
                          ? 'Chuẩn bị thu âm…'
                          : busy
                            ? 'Đang xử lý…'
                            : 'Bắt đầu ghi âm'}
                  </span>
                </button>
              </div>
              <span className="record-stage-caption" aria-hidden="true">
                {stage === 'RECORDING'
                  ? 'Chạm để dừng'
                  : playingModelAudio
                    ? 'Chạm để nói ngay'
                    : busy
                      ? 'Đang xử lý…'
                      : 'Chạm để nói'}
              </span>
              {!consentActive && onEnableChildConsentNow && (
                <div className="child-one-tap-consent-box" data-testid="child.practice.consent-prompt">
                  <button
                    type="button"
                    className="pop-btn pop-btn-primary"
                    disabled={consentBusy}
                    onClick={onEnableChildConsentNow}
                    data-testid="child.practice.enable-consent-btn"
                  >
                    <PopIcon name="shield" size={16} />
                    <span>Bố mẹ bật cho phép Micro cho bé</span>
                  </button>
                </div>
              )}
            </div>

            {exercise && !shouldHideTargetTextInChildMode(exercise.interactionMode) && (
              <details className="child-assist-tools-drawer" data-testid="child.practice.assist-drawer">
                <summary className="child-assist-tools-summary">
                  <span>Nhịp đọc &amp; Khởi động môi lưỡi</span>
                  <PopIcon name="sparkles" size={15} />
                </summary>
                <div className="child-assist-tools-body">
                  {phraseRhythmPlan && (
                    <div
                      className="practice-rate-pills"
                      role="group"
                      aria-label="Nhịp ba phách đọc cụm từ"
                      data-testid="child-practice.phrase-rhythm-cue"
                      data-reduced-motion={effectiveReducedMotion ? 'reduce' : 'no-preference'}
                    >
                      {phraseRhythmPlan.beats.map(beat => {
                        const isBeatActive = activeRhythmBeat === beat.beatIndex;
                        return (
                          <span
                            key={beat.beatKey}
                            className={isBeatActive ? 'badge badge-done' : 'lesson-meta-chip'}
                            data-testid={`child-practice.phrase-rhythm-beat-${beat.beatKey}`}
                            data-active={isBeatActive ? 'true' : 'false'}
                          >
                            {beat.beatLabel} · {beat.syllableChunk}
                          </span>
                        );
                      })}
                    </div>
                  )}
                  <button
                    type="button"
                    className="chip-btn mouth-gym-open-pill"
                    disabled={busy || stage === 'RECORDING'}
                    onClick={() => {
                      stopMicPreflight();
                      onStopModelAudio?.();
                      setMouthGymSheetOpen(true);
                    }}
                    data-testid="child.practice.mouth-gym-trigger"
                  >
                    <PopIcon name="sparkles" size={15} />
                    <span>Khởi động môi lưỡi</span>
                  </button>
                  <SyllableTrainMicroDrill
                    targetText={effectiveTargetText}
                    interactionMode={exercise.interactionMode}
                    phonologicalPair={exercise.phonologicalPair ?? null}
                    observedTranscript={effectiveAdultAttempt?.speech?.transcript ?? null}
                    modelAudioUrl={resolvedModelAudioUrl || null}
                    stage={stage}
                    feedbackCode={
                      effectiveAdultAttempt?.evaluation?.feedbackCode ??
                      effectiveAdultAttempt?.feedbackCode ??
                      attempt?.evaluation?.feedbackCode ??
                      attempt?.feedbackCode ??
                      null
                    }
                    disabled={busy || stage === 'RECORDING'}
                    onBeforeOpen={() => {
                      stopMicPreflight();
                      onStopModelAudio?.();
                    }}
                  />
                </div>
              </details>
            )}

            <LiveAudioSpectrum
              audioElement={playingModelAudio ? modelAudioElement : null}
              mediaStream={stage === 'RECORDING' ? recordingStream : null}
              active={playingModelAudio || stage === 'RECORDING'}
              barCount={24}
              variant="child"
            />

            <h2 className="practice-feedback-heading">{feedback}</h2>

            {stage === 'ERROR' && canRecover && (
              <button type="button" className="secondary" onClick={onRecover}>
                Kiểm tra lại cùng lần luyện
              </button>
            )}

            {hasActiveSession && (
              <div className="actions center-actions">
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={() => onCloseSession('completion')}
                >
                  Kết thúc phiên
                </button>
                <button
                  type="button"
                  className="secondary"
                  disabled={consentBusy || stage === 'CLOSING'}
                  onClick={() => onCloseSession('cancellation')}
                >
                  Hủy phiên
                </button>
              </div>
            )}
          </div>

          {/* Quiet secondary row: deck navigation + collapsed disclosures (khẩu hình, người lớn) */}
          <div className="child-stage-footer">
            {orderedDeckExercises.length > 0 && (
              <div
                className={
                  onLaunchGameWithCurrentDeck
                    ? 'child-deck-strip has-game-bridge'
                    : 'child-deck-strip'
                }
                data-testid="child.practice.deck-strip"
                role="group"
                aria-label="Điều khiển chuyển bài nhanh"
              >
                <button
                  type="button"
                  className="secondary child-deck-btn"
                  disabled={deckSwitchLocked}
                  onClick={() => handleStepChildDeck(-1)}
                  data-testid="child.practice.deck-prev"
                >
                  <PopIcon name="arrow-left" size={18} />
                  <span>Bài trước</span>
                </button>
                <button
                  type="button"
                  className="secondary child-deck-btn child-deck-shuffle-btn"
                  disabled={deckSwitchLocked}
                  onClick={handleShuffleChildDeck}
                  aria-label={`Xáo bài (đang ở bài ${activeDeckPosition} trên ${orderedDeckExercises.length})`}
                  data-testid="child.practice.deck-shuffle"
                >
                  <PopIcon name="shuffle" size={16} />
                  <span>Xáo bài</span>
                </button>
                <button
                  type="button"
                  className="secondary child-deck-btn"
                  disabled={deckSwitchLocked}
                  onClick={() => handleStepChildDeck(1)}
                  data-testid="child.practice.deck-next"
                >
                  <span>Bài tiếp</span>
                  <PopIcon name="arrow-right" size={18} />
                </button>
                {onLaunchGameWithCurrentDeck && (
                  <button
                    type="button"
                    className="secondary practice-game-bridge-btn"
                    disabled={isLessonSwitchLocked}
                    onClick={() =>
                      onLaunchGameWithCurrentDeck({
                        stage: activeStageKey,
                        pairFocus: exercise?.phonologicalPair ?? null,
                        exerciseIds: orderedDeckExercises.slice(0, 8).map(item => item.id),
                      })
                    }
                    data-testid="child.practice.launch-game-with-deck"
                  >
                    <PopIcon name="gamepad" size={16} />
                    <span>Trò chơi</span>
                  </button>
                )}
              </div>
            )}
            <div className="child-stage-disclosures">
              {!hideChildAnswer && (resolvedArticulatoryCue || exercise) && (
                <details
                  className="mouth-studio-box mouth-studio-disclosure"
                  data-testid="child.practice.mouth-studio"
                  onToggle={event => {
                    if (!event.currentTarget.open) {
                      stopMouthMirror();
                    }
                  }}
                >
                  <summary className="mouth-studio-head">
                    <PopIcon name="sparkles" size={16} />
                    <span>Gợi ý cho bố mẹ</span>
                  </summary>
                  {exercise && (
                    <div className="prompt-visual-coach">
                      <SagittalVocalTractCoach
                        targetText={exercise.targetText}
                        contrastText={exercise.minimalPairText ?? undefined}
                        phonologicalPair={exercise.phonologicalPair}
                        isAnimating={playingModelAudio || stage === 'RECORDING'}
                        compact
                        onPlayTargetSample={onPlayModelPrompt}
                      />
                    </div>
                  )}
                  {resolvedArticulatoryCue && (
                  <div className="mouth-studio-grid">
                    <div className="mouth-studio-visual-card">
                      <img
                        src={
                          resolvedArticulatoryCue.mouthAsset4d ||
                          resolveMouthStudioAsset(exercise?.phonologicalPair, exercise?.targetText)
                        }
                        alt=""
                        aria-hidden="true"
                        width={112}
                        height={112}
                        className="mouth-studio-4d-img"
                      />
                      {mirrorActive && (
                        <video
                          ref={mirrorVideoRef}
                          muted
                          playsInline
                          autoPlay
                          className="mouth-mirror-video"
                          aria-label="Gương soi miệng trực tiếp trên thiết bị của bé"
                          data-testid="child.practice.mouth-mirror-video"
                        />
                      )}
                    </div>
                    <div className="mouth-studio-cues">
                      <p className="muted no-margin">
                        <strong>{activeStageMeta.shortLabel}</strong>
                        {exercise?.phonologicalPair ? ` · Âm ${exercise.phonologicalPair}` : ''}
                      </p>
                      {resolvedArticulatoryCue.tonguePlacement && (
                        <p className="muted no-margin">
                          <strong>Đầu lưỡi:</strong> {resolvedArticulatoryCue.tonguePlacement}
                        </p>
                      )}
                      {resolvedArticulatoryCue.lipShape && (
                        <p className="muted no-margin">
                          <strong>Môi &amp; Hàm:</strong> {resolvedArticulatoryCue.lipShape}
                        </p>
                      )}
                      {resolvedArticulatoryCue.airflowGuide && (
                        <p className="muted no-margin">
                          <strong>Luồng hơi:</strong> {resolvedArticulatoryCue.airflowGuide}
                        </p>
                      )}
                      <div className="actions mt-8">
                        <button
                          type="button"
                          className="secondary btn-sm"
                          onClick={() => void toggleMouthMirror()}
                          data-testid="child.practice.mouth-mirror-toggle"
                        >
                          <PopIcon name={mirrorActive ? 'close' : 'image'} size={15} />
                          <span>
                            {mirrorActive
                              ? 'Tắt gương soi miệng'
                              : 'Bật gương soi miệng trực tiếp (chỉ trên máy bé)'}
                          </span>
                        </button>
                      </div>
                      {mirrorError && (
                        <small className="muted" role="status">
                          {mirrorError}
                        </small>
                      )}
                    </div>
                  </div>
                  )}
                </details>
              )}
              <details
                className="child-adult-tools-drawer"
                data-testid="child.practice.adult-tools"
                onKeyDown={event => {
                  if (event.key === 'Escape' && event.currentTarget.open) {
                    event.preventDefault();
                    event.stopPropagation();
                    event.currentTarget.open = false;
                    const summary = event.currentTarget.querySelector('summary');
                    if (summary instanceof HTMLElement) summary.focus();
                  }
                }}
              >
                <summary className="child-adult-tools-summary">
                  <PopIcon name="sliders" size={16} />
                  <span>Dành cho người lớn</span>
                </summary>
                <div className="child-adult-tools-body">
                  {(!exercise || shouldHideTargetTextInChildMode(exercise.interactionMode)) && (
                    <button
                      type="button"
                      className="chip-btn mouth-gym-open-pill"
                      disabled={busy || stage === 'RECORDING'}
                      onClick={() => {
                        stopMicPreflight();
                        onStopModelAudio?.();
                        setMouthGymSheetOpen(true);
                      }}
                      data-testid="child.practice.mouth-gym-trigger"
                    >
                      <PopIcon name="sparkles" size={15} />
                      <span>Khởi động môi lưỡi</span>
                    </button>
                  )}
                  {/* In-memory Mic Preflight (I-01): strictly local device signal check, zero API/storage */}
                  <div className="mic-preflight-panel" data-testid="child.practice.mic-preflight">
                    <div className="mic-preflight-header">
                      <button
                        type="button"
                        className="secondary"
                        aria-pressed={preflightActive}
                        disabled={
                          !consentActive ||
                          (childAgeBand === '7-8' && localAssentState !== 'GRANTED') ||
                          busy ||
                          stage === 'RECORDING' ||
                          preflightStarting
                        }
                        onClick={() => void toggleMicPreflight()}
                        data-testid="child.practice.mic-preflight.toggle"
                      >
                        <PopIcon name={preflightActive ? 'stop' : 'mic'} size={18} />
                        <span>
                          {preflightStarting
                            ? 'Đang kết nối micro…'
                            : preflightActive
                              ? 'Dừng thử tín hiệu micro'
                              : 'Thử tín hiệu micro trước khi nói'}
                        </span>
                      </button>
                    </div>

                    {preflightError && (
                      <p role="alert" className="error" data-testid="child.practice.mic-preflight.error">
                        {preflightError}
                      </p>
                    )}

                    {preflightActive && (
                      <div
                        className={`mic-preflight-status state-${preflightAssessment.state.toLowerCase()}`}
                        role="status"
                        aria-live="polite"
                        data-testid="child.practice.mic-preflight.status"
                        data-mic-state={preflightAssessment.state}
                      >
                        <div className="mic-preflight-bars" aria-hidden="true">
                          {[1, 2, 3, 4].map(bar => (
                            <span
                              key={bar}
                              className={
                                preflightMeterStep >= bar
                                  ? preflightAssessment.state === 'TOO_LOUD'
                                    ? 'mic-preflight-bar active loud'
                                    : preflightAssessment.state === 'TOO_QUIET'
                                      ? 'mic-preflight-bar active quiet'
                                      : 'mic-preflight-bar active'
                                  : 'mic-preflight-bar'
                              }
                            />
                          ))}
                        </div>
                        <div>
                          <strong data-testid="child.practice.mic-preflight.label">
                            {preflightAssessment.label}
                          </strong>
                          <small>{preflightAssessment.hint}</small>
                        </div>
                      </div>
                    )}
                  </div>

                  <ChimChichVoiceHelper promptText={safeChimChichPrompt} compact />

                  <div className="child-parent-note">
                    <p className="muted">
                      Một lần ghi âm tối đa 14 giây. Im lặng hoặc trục trặc thiết bị không bao giờ tính vào lượt
                      luyện của bé. Kiểm tra tín hiệu thiết bị ngay trên thiết bị — không ghi lưu âm thanh.
                    </p>
                  </div>
                </div>
              </details>
            </div>
          </div>
        </div>

        {/* Session Complete Celebration Banner */}
        {(sessionNotice || (stage === 'FEEDBACK' && !isInFlightAttempt)) && (
          <div
            className={
              showCelebrationBurst
                ? 'session-complete-banner is-celebrating'
                : 'session-complete-banner'
            }
            role="status"
            data-testid="child.practice.session-complete"
          >
            <div className="session-complete-icon" aria-hidden="true">
              {showCelebrationBurst ? (
                <MascotChichSvg state="happy" size={52} />
              ) : (
                <PopIcon
                  name={
                    attempt?.jobStatus === 'REJECTED' ||
                      isTechnicalAttempt ||
                      isCancelledOrInterruptedAttempt
                      ? 'sparkles'
                      : 'star'
                  }
                  size={28}
                />
              )}
            </div>
            <div>
              <strong>
                {sessionNotice ||
                  (attempt?.jobStatus === 'REJECTED'
                    ? 'Chưa nghe rõ âm thanh.'
                    : isTechnicalAttempt
                      ? 'Máy đang nghỉ một chút.'
                      : isCancelledOrInterruptedAttempt
                        ? 'Lượt nói đã tạm dừng.'
                        : 'Tuyệt lắm, bé vừa luyện xong!')}
              </strong>
              <p className="muted">
                {attempt?.errorCode === 'TOO_SHORT'
                  ? 'Bé nói 1–2 giây rồi bấm Dừng nhé.'
                  : attempt?.errorCode === 'TOO_QUIET' || attempt?.errorCode === 'NO_SPEECH'
                    ? 'Bé nói to hơn gần micro nhé.'
                    : attempt?.errorCode === 'ASR_NO_TRANSCRIPT'
                      ? 'Máy chưa nghe kịp, bé nói lại nhé.'
                      : 'Mình sang từ mới cùng Chim Chích nhé!'}
              </p>
            </div>
            {showCelebrationBurst && !deckSwitchLocked && (
              <button
                type="button"
                className="pop-btn pop-btn-primary session-next-cta"
                onClick={() => handleStepChildDeck(1)}
              >
                <span>Bài tiếp theo</span>
                <PopIcon name="arrow-right" size={18} />
              </button>
            )}
          </div>
        )}

        {supervisingAdultMode &&
          stage !== 'RECORDING' &&
          (stage === 'UPLOADING' ||
            stage === 'WAITING' ||
            Boolean(attempt) ||
            Boolean(localRecordedAudioUrl) ||
            recentRecordings.length > 0) && (
            <>
              <div className="parent-ai-grade-trigger-row">
                <button
                  type="button"
                  className="secondary parent-ai-grade-toggle-btn"
                  aria-expanded={parentGradeOpen}
                  onClick={() => setParentGradeOpen(prev => !prev)}
                  data-testid="child.practice.toggle-ai-grade"
                >
                  <PopIcon name={parentGradeOpen ? 'close' : 'star'} size={18} />
                  <span>
                    {parentGradeOpen
                      ? 'Ẩn phần kết quả lượt nói (để bé luyện tiếp)'
                      : stage === 'UPLOADING' || stage === 'WAITING' || isInFlightAttempt
                        ? 'Đang nhận diện… (Phụ huynh bấm mở kết quả)'
                        : 'Phụ huynh bấm xem kết quả & Nghe lại'}
                  </span>
                </button>
              </div>

              {parentGradeOpen && (
                <div
                  className="adult-ai-inspector-wrap mt-12"
                  data-testid="child.practice.instant-grading-card"
                >
                  <div
                    className="adult-ai-inspector-card"
                    data-testid="child.practice.adult-ai-inspector"
                  >
                    <div
                      className="ai-child-score-banner"
                      data-testid="child.practice.ai-score-banner"
                    >
                      {stage === 'UPLOADING' || stage === 'WAITING' || isInFlightAttempt ? (
                        <>
                          <strong
                            className="ai-child-score-points"
                            data-testid="child.practice.ai-score-value"
                          >
                            Đang nghe và đối chiếu…
                          </strong>
                          <p className="ai-child-score-cheer">
                            Chờ một nhịp để xem bé đạt mấy điểm và mấy ngôi sao nhé!
                          </p>
                        </>
                      ) : (
                        <>
                          <div className="ai-child-score-main">
                            <strong
                              className="ai-child-score-points"
                              data-testid="child.practice.ai-score-value"
                            >
                              {childShowableScore.scoreLabel}
                            </strong>
                            <span
                              className="ai-child-score-stars"
                              aria-label={`${childShowableScore.starsOutOf5} trên 5 ngôi sao`}
                            >
                              {[1, 2, 3, 4, 5].map(starIdx => (
                                <span
                                  key={starIdx}
                                  className={
                                    starIdx <= childShowableScore.starsOutOf5
                                      ? 'ai-child-star-filled'
                                      : 'ai-child-star-dim'
                                  }
                                  aria-hidden="true"
                                >
                                  <PopIcon name="star" size={22} />
                                </span>
                              ))}
                            </span>
                          </div>
                          <p className="ai-child-score-cheer">
                            {childShowableScore.cheerMessage}
                          </p>
                        </>
                      )}
                    </div>

                    <div className="adult-ai-inspector-head">
                      <strong>
                        Chi Tiết Nhận Dạng Giọng Nói &amp; Bản Thu Cho Phụ Huynh
                      </strong>
                      {stage === 'UPLOADING' || stage === 'WAITING' || isInFlightAttempt ? (
                        <span className="badge badge-info" data-testid="child.practice.instant-verdict">
                          Đang nhận diện &amp; chấm ngay…
                        </span>
                      ) : isTechnicalAttempt || isCancelledOrInterruptedAttempt ? (
                        <span className="badge badge-tech" data-testid="child.practice.instant-verdict">
                          Tạm dừng kỹ thuật — Lượt này giữ nguyên, mời bấm thu lại
                        </span>
                      ) : effectiveAdultAttempt ? (
                        <span
                          className={
                            (effectiveAdultAttempt.evaluation?.feedbackCode ??
                              effectiveAdultAttempt.feedbackCode) === 'TARGET_MATCHED'
                              ? 'badge badge-done'
                              : 'badge badge-review'
                          }
                          data-testid="child.practice.instant-verdict"
                        >
                          {(effectiveAdultAttempt.evaluation?.feedbackCode ??
                            effectiveAdultAttempt.feedbackCode) === 'TARGET_MATCHED'
                            ? 'Đạt mục tiêu — Phát âm khớp mẫu!'
                            : effectiveAdultAttempt.jobStatus === 'REJECTED' ||
                                !effectiveAdultAttempt.speech?.transcript
                              ? 'Chưa thu rõ giọng — Hãy nói to hơn gần micro'
                              : 'Chưa khớp mục tiêu — Cùng nghe lại & nói thử lần nữa'}
                        </span>
                      ) : (
                        <span className="badge badge-info">Đã lưu bản ghi âm tạm thời</span>
                      )}
                    </div>

                {(effectiveAdultAttempt || stage === 'UPLOADING' || stage === 'WAITING') && (
                  <div className="adult-ai-inspector-grid">
                    <div className="adult-ai-metric-cell">
                      <span className="adult-ai-metric-label">Từ / Cụm mục tiêu cần nói</span>
                      <strong>
                        {exercise?.interactionMode === 'PICTURE_NAMING' &&
                        (!attemptIsTerminal || stage === 'UPLOADING' || stage === 'WAITING')
                          ? 'Đang đối chiếu với hình…'
                          : (effectiveTargetText || '—')}
                      </strong>
                      {!(
                        exercise?.interactionMode === 'PICTURE_NAMING' &&
                        (!attemptIsTerminal || stage === 'UPLOADING' || stage === 'WAITING')
                      ) &&
                        exercise?.acceptedAnswers &&
                        exercise.acceptedAnswers.length > 0 && (
                          <small className="muted">
                            Chấp nhận: {exercise.acceptedAnswers.join(', ')}
                          </small>
                        )}
                    </div>

                    <div className="adult-ai-metric-cell">
                      <span className="adult-ai-metric-label">
                        Lời nói hệ thống ghi nhận
                      </span>
                      <strong data-testid="child.practice.adult-transcript">
                        {stage === 'UPLOADING' || stage === 'WAITING' || isInFlightAttempt
                          ? 'Đang phân tích giọng thu…'
                          : safeObservedTranscript
                            ? `“${safeObservedTranscript}”`
                            : 'Chưa ghi nhận lời nói rõ ràng'}
                      </strong>
                      <small className="muted">Nhận diện trực tiếp nội bộ</small>
                    </div>

                    <div className="adult-ai-metric-cell">
                      <span className="adult-ai-metric-label">Kết quả chấm đối sánh</span>
                      <strong>
                        {stage === 'UPLOADING' || stage === 'WAITING' || isInFlightAttempt
                          ? 'Đang chấm…'
                          : effectiveAdultAttempt
                            ? adultRuleDecisionLabel(effectiveAdultAttempt)
                            : '—'}
                      </strong>
                      <small className="muted">
                        Đối sánh toàn từ, vần và 6 thanh điệu tiếng Việt
                      </small>
                    </div>

                    <div className="adult-ai-metric-cell">
                      <span className="adult-ai-metric-label">Thông số âm thanh thu được</span>
                      <strong>
                        {effectiveAdultAttempt?.speech
                          ? `${effectiveAdultAttempt.speech.quality.durationSeconds.toFixed(1)} giây · ${SPEECH_QUALITY_CODE_LABELS[effectiveAdultAttempt.speech.quality.code] ?? 'Đã kiểm tra âm thanh'}`
                          : 'Đang xử lý…'}
                      </strong>
                      <small className="muted">Tự động lọc khoảng lặng đầu cuối</small>
                    </div>
                  </div>
                )}

                {syllableAlignment &&
                  syllableAlignment.syllables.length > 0 &&
                  !(
                    exercise?.interactionMode === 'PICTURE_NAMING' &&
                    (!attemptIsTerminal || stage === 'UPLOADING' || stage === 'WAITING')
                  ) && (
                    <div className="syllable-alignment-box mt-10" data-testid="child.practice.syllable-alignment">
                      <strong>Phân tích từng âm tiết tiếng Việt:</strong>
                      <div className="syllable-alignment-chips">
                        {syllableAlignment.syllables.map(syl => (
                          <span
                            key={`${syl.index}-${syl.targetSyllable}`}
                            className={
                              syl.status === 'EXACT'
                                ? 'syllable-chip syllable-chip-exact'
                                : syl.status === 'TONE_SHIFT' ||
                                    syl.status === 'INITIAL_SHIFT' ||
                                    syl.status === 'RHYME_NEAR'
                                  ? 'syllable-chip syllable-chip-near'
                                  : 'syllable-chip syllable-chip-retry'
                            }
                          >
                            <strong>{syl.targetSyllable}</strong>
                            <small>
                              {syl.status === 'EXACT'
                                ? 'Rõ tiếng'
                                : syl.observedSyllable
                                  ? `Nghe: ${syl.observedSyllable}`
                                  : 'Chưa thu kịp'}
                            </small>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                {instantCompanionHint &&
                  !(
                    exercise?.interactionMode === 'PICTURE_NAMING' &&
                    (!attemptIsTerminal || stage === 'UPLOADING' || stage === 'WAITING')
                  ) &&
                  !isTechnicalAttempt &&
                  !isCancelledOrInterruptedAttempt &&
                  (effectiveAdultAttempt?.evaluation?.feedbackCode ??
                    effectiveAdultAttempt?.feedbackCode) !== 'TARGET_MATCHED' && (
                    <div className="companion-hint-card mt-10" data-testid="child.practice.instant-hint">
                      <div className="companion-hint-head">
                        <strong>Gợi ý chỉnh phát âm ngay cho phụ huynh &amp; bé</strong>
                      </div>
                      <ul className="companion-hint-list">
                        {selectCompanionDisplayTips(instantCompanionHint, 3).map((tip, idx) => (
                          <li key={idx}>{tip}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                <div className="adult-ai-replay-row mt-10" data-testid="child.practice.parent-replay-box">
                  <strong>Bản ghi âm cho Phụ huynh nghe lại:</strong>
                  {effectiveReplaySrc ? (
                    <audio
                      controls
                      src={effectiveReplaySrc}
                      className="adult-ai-replay-audio"
                      aria-label="Bản thu âm vừa nói cho phụ huynh nghe lại"
                      data-testid="child.practice.parent-replay-audio"
                    />
                  ) : (
                    authToken &&
                    apiUrl &&
                    attempt?.attemptId && (
                      <button
                        type="button"
                        className="secondary"
                        disabled={replayLoading}
                        onClick={() => void handleReplayRecordedAttempt()}
                        data-testid="child.practice.replay-attempt-audio"
                      >
                        <PopIcon name="headphones" size={18} />
                        <span>
                          {replayLoading ? 'Đang tải bản thu…' : 'Tải & Nghe lại bản thu vừa nói'}
                        </span>
                      </button>
                    )
                  )}
                  {exercise?.modelAudio &&
                    (exercise.interactionMode !== 'PICTURE_NAMING' ||
                      (attemptIsTerminal && stage !== 'UPLOADING' && stage !== 'WAITING')) && (
                      <button
                        type="button"
                        className="secondary"
                        disabled={playingModelAudio}
                        onClick={() => onPlayModelPrompt()}
                      >
                        <PopIcon name="volume-wave" size={18} />
                        <span>Nghe giọng mẫu đối chiếu</span>
                      </button>
                    )}
                  {replayError && (
                    <small className="error" role="alert">
                      {replayError}
                    </small>
                  )}
                </div>

                {recentRecordings.length > 1 && (
                  <details className="mt-10">
                    <summary className="lesson-drawer-summary">
                      <PopIcon name="headphones" size={16} />
                      <span>
                        Lịch sử bản ghi âm trong buổi tập ({recentRecordings.length} bản thu — Phụ huynh nghe lại)
                      </span>
                    </summary>
                    <div className="mt-10">
                      {recentRecordings.map(clip => {
                        const safeClipTranscript = sanitizeObservedTranscriptForDisplay(
                          clip.transcript,
                        );
                        const isClipPictureSecret =
                          (clip.interactionMode === 'PICTURE_NAMING' ||
                            (exercise?.interactionMode === 'PICTURE_NAMING' &&
                              clip.targetText === exercise.targetText)) &&
                          (clip.decisionLabel === 'Đang nhận diện & chấm…' ||
                            (clip.id === attempt?.attemptId && !attemptIsTerminal) ||
                            ((stage === 'UPLOADING' || stage === 'WAITING' || !attemptIsTerminal) &&
                              clip.targetText === exercise?.targetText));
                        const displayClipTarget = isClipPictureSecret
                          ? 'Đố tranh vui (đang đối chiếu…)'
                          : clip.targetText;
                        return (
                          <div className="adult-history-row" key={clip.id}>
                            <div>
                              <strong>
                                Mục tiêu: “{displayClipTarget}” · AI nghe:{' '}
                                {safeClipTranscript ? `“${safeClipTranscript}”` : 'Chưa rõ lời'}
                              </strong>
                              <p className="muted">
                                {clip.decisionLabel ?? 'Đã ghi âm'} ·{' '}
                                {new Date(clip.recordedAt).toLocaleTimeString('vi-VN')}
                              </p>
                            </div>
                            <audio
                              controls
                              src={clip.audioUrl}
                              className="adult-ai-replay-audio"
                              aria-label={
                                isClipPictureSecret
                                  ? 'Bản ghi âm đố tranh vui'
                                  : `Bản ghi âm ${clip.targetText}`
                              }
                            />
                          </div>
                        );
                      })}
                    </div>
                    </details>
                  )}
                </div>
              </div>
              )}
            </>
          )}

        {!supervisingAdultMode && attempt && (
          <details
            ref={evidenceDetailsRef}
            className="evidence"
            data-testid="child.practice.evidence"
            onToggle={event => {
              if (!event.currentTarget.open) {
                lockAdultInspector();
              }
            }}
          >
            <summary>Thông tin để người lớn kiểm tra</summary>
            {!adultEvidenceUnlocked ? (
              <form
                className="evidence-parent-gate"
                onSubmit={evidenceGate.submitForm}
                data-testid="child.practice.evidence-gate"
              >
                <p className="muted">
                  Chi tiết trạng thái kỹ thuật được khóa sau cổng xác nhận người lớn (nhập kết quả
                  phép tính và nhấn giữ nút 3 giây) để giữ không gian của bé trung tính.
                </p>
                {evidenceGate.isLocked ? (
                  <p role="alert" className="error" data-testid="child.practice.evidence-gate.lockout">
                    Đã nhập chưa khớp 3 lần liên tiếp. Vui lòng đợi {evidenceGate.lockRemainingSeconds} giây trước khi thử lại.
                  </p>
                ) : (
                  <div>
                    <label htmlFor={evidenceInputId}>
                      <span data-testid="child.practice.evidence-gate.word-prompt">
                        {evidenceGate.challenge.wordPrompt}
                      </span>
                    </label>
                    <div className="studio-search-row">
                      <input
                        id={evidenceInputId}
                        name="parentGateAnswer"
                        type="number"
                        inputMode="numeric"
                        value={evidenceGate.inputValue}
                        onChange={event => evidenceGate.setInputValue(event.target.value)}
                        placeholder="Nhập kết quả phép tính"
                        data-testid="child.practice.evidence-gate.input"
                      />
                      <button
                        type="button"
                        className={
                          evidenceGate.holding
                            ? 'parent-gate-hold-btn holding'
                            : 'parent-gate-hold-btn'
                        }
                        data-testid="child.practice.evidence-gate.hold"
                        {...evidenceGate.holdButtonProps}
                      >
                        {evidenceGate.holding
                          ? 'Đang giữ nút 3 giây…'
                          : 'Nhấn giữ 3 giây để mở khóa'}
                      </button>
                    </div>
                  </div>
                )}
                {evidenceGate.feedbackMessage && !evidenceGate.isLocked && (
                  <p
                    role="status"
                    className="parent-gate-feedback"
                    data-testid="child.practice.evidence-gate.feedback"
                  >
                    {evidenceGate.feedbackMessage}
                  </p>
                )}
              </form>
            ) : (
              <div className="adult-ai-inspector-wrap" data-testid="child.practice.evidence-unlocked">
                <p>
                  Trạng thái xử lý: <strong>{JOB_STATUS_LABELS[attempt.jobStatus] ?? 'Đang cập nhật'}</strong>
                </p>

                <div
                  className="adult-ai-inspector-card"
                  data-testid="child.practice.adult-ai-inspector"
                >
                  <div className="adult-ai-inspector-head">
                    <strong>Chi Tiết Lượt Nói Của Bé (Dành cho Người Lớn)</strong>
                    <span className="badge badge-review">Do AI tạo · Chỉ dành cho người lớn</span>
                  </div>

                  {adultInspectorLoading && !adultAttemptDetail ? (
                    <p className="muted">Đang tải lời nói ghi nhận và chi tiết đối sánh cho người lớn…</p>
                  ) : (
                    <div className="adult-ai-inspector-grid">
                      <div className="adult-ai-metric-cell">
                        <span className="adult-ai-metric-label">Từ / Cụm mục tiêu</span>
                        <strong>
                          {exercise?.interactionMode === 'PICTURE_NAMING' && !attemptIsTerminal
                            ? 'Đang đối chiếu với hình…'
                            : (effectiveTargetText || '—')}
                        </strong>
                        {!(exercise?.interactionMode === 'PICTURE_NAMING' && !attemptIsTerminal) &&
                          exercise?.acceptedAnswers &&
                          exercise.acceptedAnswers.length > 0 && (
                            <small className="muted">
                              Chấp nhận: {exercise.acceptedAnswers.join(', ')}
                            </small>
                          )}
                      </div>

                      <div className="adult-ai-metric-cell">
                        <span className="adult-ai-metric-label">
                          Lời nói ghi nhận được
                        </span>
                        <strong data-testid="child.practice.adult-transcript">
                          {(() => {
                            const cleanedInspectorTranscript = sanitizeObservedTranscriptForDisplay(
                              effectiveAdultAttempt?.speech?.transcript,
                            );
                            return cleanedInspectorTranscript
                              ? `“${cleanedInspectorTranscript}”`
                              : 'Chưa ghi nhận lời nói rõ ràng';
                          })()}
                        </strong>
                        <small className="muted">Chuẩn hóa dấu thanh tiếng Việt</small>
                      </div>

                      <div className="adult-ai-metric-cell">
                        <span className="adult-ai-metric-label">Tín hiệu âm thanh thu được</span>
                        <strong>
                          {effectiveAdultAttempt?.speech
                            ? `${SPEECH_QUALITY_CODE_LABELS[effectiveAdultAttempt.speech.quality.code] ?? 'Đã kiểm tra âm thanh'} · ${effectiveAdultAttempt.speech.quality.durationSeconds.toFixed(1)} giây`
                            : 'Chưa có'}
                        </strong>
                        <small className="muted">
                          {effectiveAdultAttempt?.speech
                            ? 'Đã tách khoảng lặng đầu cuối'
                            : 'Chưa có thông số sóng âm'}
                        </small>
                      </div>

                      <div className="adult-ai-metric-cell">
                        <span className="adult-ai-metric-label">
                          Kết quả đối chiếu bài mẫu
                        </span>
                        <strong>
                          {effectiveAdultAttempt
                            ? adultRuleDecisionLabel(effectiveAdultAttempt)
                            : '—'}
                        </strong>
                        <small className="muted">
                          Quan sát hỗ trợ tại nhà, không chấm thang phát âm
                        </small>
                      </div>
                    </div>
                  )}

                  {authToken && apiUrl && (
                    <div className="adult-ai-replay-row">
                      <button
                        type="button"
                        className="secondary"
                        disabled={replayLoading}
                        onClick={() => void handleReplayRecordedAttempt()}
                        data-testid="child.practice.replay-attempt-audio"
                      >
                        <PopIcon name="headphones" size={18} />
                        <span>
                          {replayLoading
                            ? 'Đang tải bản thu bảo vệ…'
                            : 'Nghe lại bản thu vừa nói'}
                        </span>
                      </button>
                      {replayBlobUrl && (
                        <audio
                          controls
                          src={replayBlobUrl}
                          className="adult-ai-replay-audio"
                          aria-label="Bản thu âm vừa nói cho người lớn nghe lại"
                        />
                      )}
                      {replayError && (
                        <small className="error" role="alert">
                          {replayError}
                        </small>
                      )}
                    </div>
                  )}
                </div>

                <small>
                  Quy tắc nhận dạng chỉ hỗ trợ quan sát tại nhà, chưa hiệu chuẩn trên giọng trẻ.
                </small>
                <div className="actions">
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => {
                      lockAdultInspector();
                      if (evidenceDetailsRef.current) {
                        evidenceDetailsRef.current.open = false;
                      }
                    }}
                  >
                    Ẩn lại thông tin kỹ thuật
                  </button>
                </div>
              </div>
            )}
          </details>
        )}
      </section>

      {progress && (guardianUnlocked || (!supervisingAdultMode && adultEvidenceUnlocked)) && (
        <section className="panel progress" data-testid="child.practice.progress-summary">
          <h2>Tóm tắt buổi tập của bé</h2>
          <div>
            <strong>{progress.observedAttempts}</strong>
            <span>Tổng lượt bé đã nói</span>
          </div>
          <div>
            <strong>{progress.eligibleObservations}</strong>
            <span>Lượt nghe rõ hợp lệ</span>
          </div>
          <div>
            <strong>{progress.excludedObservations}</strong>
            <span>Lượt âm nhỏ hoặc ồn (không tính)</span>
          </div>
        </section>
      )}

      <Sheet
        open={mouthGymSheetOpen}
        onClose={() => setMouthGymSheetOpen(false)}
        title="Khởi động môi lưỡi 30 giây"
        subtitle="Chong chóng tre · Chuông mũi ngân êm · Đồi sóng sáu thanh"
        side="right"
        testId="child.practice.mouth-gym-sheet"
      >
        <div className="mouth-gym-inline-studio">
          <MouthGymWarmup active={mouthGymSheetOpen} hideTitle childFriendlyBadge />
        </div>
      </Sheet>
    </div>
  );
}
