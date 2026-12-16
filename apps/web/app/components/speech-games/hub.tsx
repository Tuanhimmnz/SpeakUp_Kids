'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ADULT_HOLD_MS,
  CURRICULUM_STAGES,
  CURRICULUM_STAGE_META,
  GAME_MESSAGES,
  GamePairFocus,
  POST_PLAYBACK_MUTE_MS,
  SpeechActivityDetector,
  analyzeVietnameseSyllable,
  createGameTurnMachine,
  createMeteringController,
  deriveLnMinimalFoil,
  findLnFocusSyllableIndices,
  mapErrorCodeToVietnameseMessage,
  normalizeVietnameseText,
  reduceGameTurn,
  type AdultGameDecisionValue,
  type CurriculumStageType,
  type ExerciseSnapshot,
  type GameContentItemType,
  type GameContentResponseType,
  type GameLnTierValue,
  type GameModeValue,
  type GamePairFocusType,
  type GamePairFocusValue,
  type GameTargetItem,
  type GameTypeValue,
  type LearnerProfileType,
} from '@speakup/contracts';
import {
  createGameRunNonce,
  mapGameOutcomeToDailyVerdict,
  submitGameDailyTurn,
} from '../../_ui/game-daily-turn-bridge';
import { preloadAudioUrls } from '../../_ui/audio-preloader';
import {
  isAutoplayGestureBlockedError,
  isPlaybackAbortError,
} from '../../_ui/sample-playback-guard';
import { resolveMediaHref } from '../../_ui/media-url';
import { PopIcon, type PopIconName } from '../../_ui/icons';
import {
  acquireIosSafeMicStream,
  attachIosInterruptionAutoResume,
  createUnlockedAudioContextInGesture,
  ensureAudioContextRunning,
  ensureChild7To8Assent,
  isAudioContextPausedOrInterrupted,
  safeCloseAudioContext,
  stopMediaStreamTracks,
} from '../../_ui/ios-safe-audio';
import { resumeSharedMediaAudioContext } from '../../_ui/voice-visualizer';
import { LnListeningRound } from './ln-listening-round';
import { NonLaRunnerArcade, type RunnerSessionTelemetry } from './nonla-runner-arcade';
import { SpeechGameStage, type LatestVoiceTurnSnapshot } from './stage';
import { readAllowClosePreference, type LnSessionTelemetrySnapshot } from './summary';
import {
  ANTI_ECHO_MUTE_MS,
  VoiceTurnRecorder,
  type VoiceInterimSnapshot,
  type VoiceRecorderPhase,
  type VoiceTelemetryFrame,
} from './voice-turn-recorder';

export const CHILD_COMPACT_PAIR_FOCUS_OPTIONS: ReadonlyArray<{
  value: GamePairFocusType;
  label: string;
}> = [
  { value: 'ALL', label: 'Tất cả' },
  { value: 'l/n', label: 'Cặp L / N · Nón Lá' },
  { value: 's/x', label: 'S / X' },
  { value: 'tr/ch', label: 'TR / CH' },
  { value: 'final_coda', label: 'Âm cuối' },
  { value: 'hỏi/ngã', label: 'Hỏi / Ngã' },
];

export const ADULT_DEEP_PAIR_FOCUS_OPTIONS: ReadonlyArray<{
  value: GamePairFocusType;
  label: string;
}> = [
  { value: 'n/ng', label: 'Âm cuối -N / -NG' },
  { value: 't/c', label: 'Âm cuối -T / -C' },
  { value: 'm/p', label: 'Âm cuối -M / -P' },
  { value: 'tone', label: 'Thanh Hỏi / Ngã (Mở rộng)' },
  { value: 'r/d/gi', label: 'Cặp R / D / GI' },
  { value: 'ng/ngh', label: 'Cặp NG / NGH' },
  { value: 'c/k/q', label: 'Cặp C / K / QU' },
];

export const GAME_PAIR_FOCUS_OPTIONS: ReadonlyArray<{ value: GamePairFocusType; label: string }> = [
  ...CHILD_COMPACT_PAIR_FOCUS_OPTIONS,
  ...ADULT_DEEP_PAIR_FOCUS_OPTIONS,
];

export function resolveHubPromptPlaybackRate(params: {
  readonly learnerProfile?: LearnerProfileType | null;
  readonly childAgeBand?: string | null;
  readonly mode: GameModeValue;
  readonly currentTargetIndex: number;
}): number {
  if (params.learnerProfile === 'ETHNIC_MINORITY') {
    return 0.8;
  }
  if (params.childAgeBand === '4-6') {
    return 0.9;
  }
  return 1.0;
}

export function collectHubUpcomingTargetAudioUrls(
  apiUrl: string,
  targets: readonly GameTargetItem[],
  currentTargetIndex: number,
): string[] {
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const idx of [currentTargetIndex, currentTargetIndex + 1]) {
    const item = targets[idx];
    if (!item) continue;
    for (const raw of [item.modelAudio, item.minimalPairAudio]) {
      const resolved = resolveMediaHref(apiUrl, raw);
      if (resolved && !seen.has(resolved)) {
        seen.add(resolved);
        urls.push(resolved);
      }
    }
  }
  return urls;
}

const G1_LN_TIER_OPTIONS: ReadonlyArray<{
  value: GameLnTierValue;
  label: string;
  icon: PopIconName;
}> = [
  { value: 'L0_DISCRIMINATION', label: 'Mức 1 · Đôi tai Nón Lá', icon: 'headphones' },
  { value: 'L1_WORD', label: 'Mức 2 · Gọi tên bảo vật', icon: 'star' },
  { value: 'L2_MINIMAL_PAIR', label: 'Mức 3 · Cổng đôi N / L', icon: 'shuffle' },
  { value: 'L3_PHRASE', label: 'Mức 4 · Câu bay', icon: 'rocket' },
];

type StageFilterValue = 'ALL' | CurriculumStageType;

const GAME_STAGE_FILTER_OPTIONS: ReadonlyArray<{ value: StageFilterValue; label: string }> = [
  { value: 'ALL', label: 'Tất cả bậc' },
  ...CURRICULUM_STAGES.map(stageId => ({
    value: stageId,
    label: CURRICULUM_STAGE_META[stageId].shortLabel,
  })),
];

function normalizeInitialStage(rawStage?: string): StageFilterValue {
  if (rawStage && (CURRICULUM_STAGES as readonly string[]).includes(rawStage)) {
    return rawStage as CurriculumStageType;
  }
  return 'ALL';
}

function normalizeInitialPair(rawPair?: GamePairFocusValue): GamePairFocusType {
  if (rawPair) {
    const parsed = GamePairFocus.safeParse(rawPair);
    if (parsed.success) return parsed.data;
  }
  return 'l/n';
}

function createEmptyLnTelemetry(lnLevel: string | null = null): LnSessionTelemetrySnapshot {
  return {
    lnLevel,
    lnTargetHeardCount: 0,
    lnFoilHeardCount: 0,
    lnUnsureCount: 0,
    lnParentConfirmedCount: 0,
    lnDirectionLtoN: 0,
    lnDirectionNtoL: 0,
    lnListeningCorrect: 0,
    lnListeningTotal: 0,
    lnTargetNCorrect: 0,
    lnTargetNTotal: 0,
    lnTargetLCorrect: 0,
    lnTargetLTotal: 0,
  };
}

function resolveTargetPrimaryLnInitial(
  targetText: string,
  foilText?: string | null
): 'n' | 'l' | null {
  const foil = deriveLnMinimalFoil(targetText, foilText);
  if (foil) {
    return foil.targetInitial;
  }
  const clean = normalizeVietnameseText(targetText).toLocaleLowerCase('vi-VN');
  const tokens = clean.split(/\s+/).filter(Boolean);
  const focusIdx = findLnFocusSyllableIndices(clean);
  if (focusIdx.length > 0 && tokens[focusIdx[0]!]) {
    const parsed = analyzeVietnameseSyllable(tokens[focusIdx[0]!]);
    if (parsed.initial === 'n' || parsed.initial === 'l') {
      return parsed.initial;
    }
  }
  return null;
}

declare global {
  interface Window {
    __SPEAKUP_TEST_SYNTH_DB_STREAM__?: {
      currentDb: number;
      closedCount?: number;
    };
  }
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const handler = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);
  return reduced;
}

export interface SpeechGamesHubProps {
  apiUrl: string;
  token: string;
  childId: string;
  childNickname?: string;
  childAgeBand?: string;
  learnerProfile?: LearnerProfileType;
  consentActive?: boolean;
  focusPhonemePairs?: readonly string[] | null;
  initialStage?: string;
  initialPairFocus?: GamePairFocusValue;
  initialExerciseIds?: string[];
  fallbackExercises?: readonly ExerciseSnapshot[];
  autoStartGame?: GameTypeValue | null;
}

export function SpeechGamesHub({
  apiUrl,
  token,
  childId,
  childNickname,
  childAgeBand,
  learnerProfile,
  consentActive = true,
  focusPhonemePairs,
  initialStage,
  initialPairFocus,
  initialExerciseIds,
  fallbackExercises = [],
  autoStartGame = null,
}: SpeechGamesHubProps) {
  const reducedMotion = usePrefersReducedMotion();
  const [selectedMode, setSelectedMode] = useState<GameModeValue>(() =>
    consentActive ? 'VOICE_AI_LIVE' : 'ADULT_CONFIRM'
  );
  const [selectedStage, setSelectedStage] = useState<StageFilterValue>(() =>
    normalizeInitialStage(initialStage)
  );
  const [pairFocus, setPairFocus] = useState<GamePairFocusType>(() => {
    if (initialPairFocus) return normalizeInitialPair(initialPairFocus);
    for (const candidate of focusPhonemePairs ?? []) {
      const parsed = GamePairFocus.safeParse(candidate.trim().toLocaleLowerCase('vi-VN'));
      if (parsed.success) return parsed.data;
    }
    return 'l/n';
  });
  const [lnTier, setLnTier] = useState<GameLnTierValue>('L0_DISCRIMINATION');
  const [pinnedExerciseIds, setPinnedExerciseIds] = useState<string[]>(() =>
    Array.isArray(initialExerciseIds) ? initialExerciseIds.filter(Boolean).slice(0, 12) : []
  );

  const [activeGame, setActiveGame] = useState<GameTypeValue | null>(null);
  const [listeningRoundItems, setListeningRoundItems] = useState<GameContentItemType[] | null>(
    null
  );
  const [runnerArcadeItems, setRunnerArcadeItems] = useState<GameContentItemType[] | null>(null);
  const [voiceInterim, setVoiceInterim] = useState<VoiceInterimSnapshot | null>(null);
  const [lastL0Completion, setLastL0Completion] = useState<{
    lnListeningCorrect: number;
    lnListeningTotal: number;
    durationSec: number;
  } | null>(null);
  const [loadingContent, setLoadingContent] = useState(false);
  const [unavailableReason, setUnavailableReason] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [machineState, setMachineState] = useState<ReturnType<typeof createGameTurnMachine> | null>(
    null
  );
  const [detectorEvent, setDetectorEvent] = useState<string>('IDLE');
  const [currentDbLevel, setCurrentDbLevel] = useState<number>(-60);
  const [undoRemainingMs, setUndoRemainingMs] = useState<number>(0);
  const [sessionSaved, setSessionSaved] = useState<boolean>(false);
  const [sessionSaveError, setSessionSaveError] = useState<boolean>(false);

  // Real-time Voice telemetry, turn feedback & per-session L/N counters
  const [voiceTelemetry, setVoiceTelemetry] = useState<VoiceTelemetryFrame | null>(null);
  const [voiceAnalyzing, setVoiceAnalyzing] = useState<boolean>(false);
  const [lastRecordedBlobUrl, setLastRecordedBlobUrl] = useState<string | null>(null);
  const [lastVoiceResult, setLastVoiceResult] = useState<LatestVoiceTurnSnapshot | null>(null);
  const [awaitingParentUnsure, setAwaitingParentUnsure] = useState<boolean>(false);
  const [celebrationSeq, setCelebrationSeq] = useState<number>(0);
  const [foilDriftSeq, setFoilDriftSeq] = useState<number>(0);
  const [selectedStoryBranchText, setSelectedStoryBranchText] = useState<string | null>(null);
  const selectedStoryBranchOwnerRef = useRef<string | null>(null);
  const [lnSessionStats, setLnSessionStats] = useState<LnSessionTelemetrySnapshot>(() =>
    createEmptyLnTelemetry('L0_DISCRIMINATION')
  );

  const lnStatsRef = useRef<LnSessionTelemetrySnapshot>(createEmptyLnTelemetry('L0_DISCRIMINATION'));
  const undoLnStatsRef = useRef<LnSessionTelemetrySnapshot | null>(null);
  const childAgeBandRef = useRef<string | undefined>(childAgeBand);
  childAgeBandRef.current = childAgeBand;
  const activeGameRef = useRef<GameTypeValue | null>(activeGame);
  activeGameRef.current = activeGame;
  const lnTierRef = useRef<GameLnTierValue>(lnTier);
  lnTierRef.current = lnTier;
  const pairFocusRef = useRef<GamePairFocusType>(pairFocus);
  pairFocusRef.current = pairFocus;
  const consentActiveRef = useRef<boolean>(consentActive);
  consentActiveRef.current = consentActive;
  const learnerProfileRef = useRef<LearnerProfileType | undefined>(learnerProfile);
  learnerProfileRef.current = learnerProfile;

  const clientSessionKeyRef = useRef<string>('');
  const hubRunNonceRef = useRef<string>(createGameRunNonce('sg'));
  const hubVoiceTurnSeqRef = useRef<number>(0);
  const activeSessionChildIdRef = useRef<string>(childId);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const childReplayAudioRef = useRef<HTMLAudioElement | null>(null);
  const slowPromptAudioRef = useRef<HTMLAudioElement | null>(null);
  const detectorRef = useRef<SpeechActivityDetector | null>(null);
  const voiceRecorderRef = useRef<VoiceTurnRecorder | null>(null);
  const soloGestureCtxRef = useRef<AudioContext | null>(null);
  const promptGestureAudioRef = useRef<HTMLAudioElement | null>(null);
  const armedSignatureRef = useRef<string>('');
  const autoStartedKeyRef = useRef<string>('');
  const lastStartAttemptRef = useRef<{
    gameType: GameTypeValue;
    overrideLnTier?: GameLnTierValue;
  } | null>(null);
  const contentFetchAbortRef = useRef<AbortController | null>(null);
  const userCancelledLoadRef = useRef<boolean>(false);
  const postedKeysRef = useRef<Set<string>>(new Set());
  const inFlightKeysRef = useRef<Set<string>>(new Set());

  const syncLnStats = useCallback((next: LnSessionTelemetrySnapshot) => {
    lnStatsRef.current = next;
    setLnSessionStats(next);
  }, []);

  useEffect(() => {
    if (initialStage !== undefined) {
      setSelectedStage(normalizeInitialStage(initialStage));
    }
  }, [initialStage]);

  useEffect(() => {
    if (initialPairFocus !== undefined) {
      setPairFocus(normalizeInitialPair(initialPairFocus));
    }
  }, [initialPairFocus]);

  useEffect(() => {
    if (Array.isArray(initialExerciseIds)) {
      setPinnedExerciseIds(initialExerciseIds.filter(Boolean).slice(0, 12));
    }
  }, [initialExerciseIds]);

  const meteringController = useMemo(
    () =>
      createMeteringController({
        openStream: async () => {
          if (typeof window !== 'undefined' && window.__SPEAKUP_TEST_SYNTH_DB_STREAM__) {
            const synth = window.__SPEAKUP_TEST_SYNTH_DB_STREAM__;
            return {
              readDb: () => synth.currentDb,
              close: () => {
                synth.closedCount = (synth.closedCount ?? 0) + 1;
              },
            };
          }
          if (!navigator.mediaDevices?.getUserMedia) {
            throw new Error('MIC_UNAVAILABLE');
          }
          const preCtx =
            soloGestureCtxRef.current && soloGestureCtxRef.current.state !== 'closed'
              ? soloGestureCtxRef.current
              : createUnlockedAudioContextInGesture();
          soloGestureCtxRef.current = null;
          const mediaStream = await acquireIosSafeMicStream({
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          });
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          const audioCtx = preCtx ?? new AudioCtx();
          if (isAudioContextPausedOrInterrupted(audioCtx)) {
            await ensureAudioContextRunning(audioCtx);
          }
          const detachResume = attachIosInterruptionAutoResume(audioCtx);
          const source = audioCtx.createMediaStreamSource(mediaStream);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 512;
          source.connect(analyser);
          const buffer = new Float32Array(analyser.fftSize);

          return {
            readDb: () => {
              if (isAudioContextPausedOrInterrupted(audioCtx)) {
                void ensureAudioContextRunning(audioCtx);
              }
              analyser.getFloatTimeDomainData(buffer);
              let sumSquares = 0;
              for (let i = 0; i < buffer.length; i++) {
                const sample = buffer[i] ?? 0;
                sumSquares += sample * sample;
              }
              const rms = Math.sqrt(sumSquares / buffer.length);
              if (rms <= 0.00001) return -100;
              return Math.max(-100, Math.min(0, 20 * Math.log10(rms) + 10));
            },
            close: () => {
              detachResume();
              stopMediaStreamTracks(mediaStream);
              safeCloseAudioContext(audioCtx);
            },
          };
        },
      }),
    []
  );

  const disposeVoiceRecorder = useCallback(() => {
    armedSignatureRef.current = '';
    if (voiceRecorderRef.current) {
      voiceRecorderRef.current.dispose();
      voiceRecorderRef.current = null;
    }
    setVoiceTelemetry(null);
    setVoiceInterim(null);
    setVoiceAnalyzing(false);
    setLastRecordedBlobUrl(null);
  }, []);

  const stopChildReplayAudio = useCallback(() => {
    const replayAudio = childReplayAudioRef.current;
    if (replayAudio) {
      replayAudio.onended = null;
      replayAudio.onerror = null;
      replayAudio.pause();
      childReplayAudioRef.current = null;
    }
    const slowAudio = slowPromptAudioRef.current;
    if (slowAudio) {
      slowAudio.onended = null;
      slowAudio.onerror = null;
      slowAudio.pause();
      slowPromptAudioRef.current = null;
    }
  }, []);

  const stopAudioAndMetering = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.onloadedmetadata = null;
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      try {
        audio.currentTime = 0;
      } catch {
        // Ignore seek reset when media metadata is unavailable.
      }
      if (audioRef.current === audio) {
        audioRef.current = null;
      }
    }
    stopChildReplayAudio();
    meteringController.stop();
    voiceRecorderRef.current?.disarmTurn();
  }, [meteringController, stopChildReplayAudio]);

  useEffect(() => {
    return () => {
      contentFetchAbortRef.current?.abort();
      contentFetchAbortRef.current = null;
      stopAudioAndMetering();
      disposeVoiceRecorder();
    };
  }, [disposeVoiceRecorder, stopAudioAndMetering]);

  useEffect(() => {
    if (!consentActive) {
      stopAudioAndMetering();
      disposeVoiceRecorder();
      setSelectedMode('ADULT_CONFIRM');
      setMachineState(prev =>
        prev && (prev.mode === 'VOICE_AI_LIVE' || prev.mode === 'SOLO_EFFORT')
          ? reduceGameTurn(prev, { type: 'MIC_UNAVAILABLE', nowMs: Date.now() })
          : prev
      );
    }
  }, [consentActive, disposeVoiceRecorder, stopAudioAndMetering]);

  const ensureVoiceAiRecorder = useCallback(() => {
    if (voiceRecorderRef.current) {
      voiceRecorderRef.current.updateCredentials(apiUrl, token, childId);
      return voiceRecorderRef.current;
    }
    let lastTelemetryPushMs = 0;
    let lastPhase: VoiceRecorderPhase | null = null;
    let lastIsSpeaking: boolean | null = null;
    let lastPushedDb = -90;
    let lastPushedEnergy = 0;
    const rec = new VoiceTurnRecorder({
      apiUrl,
      token,
      childId,
      callbacks: {
        onTelemetry: frame => {
          const now = performance.now();
          let shouldPush = false;
          if (frame.phase !== lastPhase || frame.isSpeaking !== lastIsSpeaking) {
            shouldPush = true;
          } else if (
            frame.phase === 'PAUSED' ||
            frame.phase === 'ANALYZING_AI' ||
            frame.phase === 'MUTED_ECHO_GUARD'
          ) {
            shouldPush = false;
          } else if (frame.isSpeaking || frame.normalizedEnergy > 0.035) {
            const activePushIntervalMs = activeGameRef.current === 'G2' ? 40 : 64;
            shouldPush = now - lastTelemetryPushMs >= activePushIntervalMs;
          } else {
            shouldPush =
              now - lastTelemetryPushMs >= 240 &&
              (Math.abs(frame.dbLevel - lastPushedDb) >= 1.5 || lastPushedEnergy > 0.035);
          }
          if (shouldPush) {
            lastTelemetryPushMs = now;
            lastPhase = frame.phase;
            lastIsSpeaking = frame.isSpeaking;
            lastPushedDb = frame.dbLevel;
            lastPushedEnergy = frame.normalizedEnergy;
            setVoiceTelemetry(frame);
            setCurrentDbLevel(frame.dbLevel);
          }
        },
        onAnalyzingChange: analyzing => {
          setVoiceAnalyzing(analyzing);
        },
        onRecordedAudioUrl: blobUrl => {
          setLastRecordedBlobUrl(blobUrl);
        },
        onInterimTranscript: snap => {
          setVoiceInterim(snap);
        },
        onTurnResult: (result, target) => {
          setVoiceInterim(null);
          armedSignatureRef.current = '';
          setLastVoiceResult({
            targetExerciseId: target.exerciseId,
            targetText: target.targetText,
            response: result,
          });

          const isFoil = result.focusVerdict === 'FOIL_HEARD';
          const isUnsure =
            result.focusVerdict === 'UNSURE' || Boolean(result.requiresAdultConfirm);
          const targetInitial = resolveTargetPrimaryLnInitial(target.targetText, target.foilText);

          if (targetInitial !== null) {
            const cur = { ...lnStatsRef.current };
            if (isUnsure) {
              cur.lnUnsureCount += 1;
            } else if (isFoil) {
              cur.lnFoilHeardCount += 1;
              if (
                result.errorDirection === 'L_TO_N' ||
                (!result.errorDirection && targetInitial === 'l')
              ) {
                cur.lnDirectionLtoN += 1;
              } else if (
                result.errorDirection === 'N_TO_L' ||
                (!result.errorDirection && targetInitial === 'n')
              ) {
                cur.lnDirectionNtoL += 1;
              }
              if (targetInitial === 'n') cur.lnTargetNTotal += 1;
              else cur.lnTargetLTotal += 1;
            } else if (
              result.focusVerdict === 'TARGET_HEARD' ||
              (!result.focusVerdict && result.outcome === 'BULLSEYE')
            ) {
              cur.lnTargetHeardCount += 1;
              if (targetInitial === 'n') {
                cur.lnTargetNTotal += 1;
                cur.lnTargetNCorrect += 1;
              } else {
                cur.lnTargetLTotal += 1;
                cur.lnTargetLCorrect += 1;
              }
            } else if (result.focusVerdict !== 'NO_SPEECH') {
              if (targetInitial === 'n') cur.lnTargetNTotal += 1;
              else cur.lnTargetLTotal += 1;
            }
            syncLnStats(cur);
          }

          if (isFoil) {
            setFoilDriftSeq(prev => prev + 1);
          } else if (
            !isUnsure &&
            (result.focusVerdict === 'TARGET_HEARD' ||
              result.outcome === 'BULLSEYE' ||
              result.outcome === 'CLOSE_HIT')
          ) {
            setCelebrationSeq(prev => prev + 1);
          }

          if (isUnsure) {
            // Keep target in WAIT_SPEECH and surface AdultConfirmDock immediately for parent confirmation
            setAwaitingParentUnsure(true);
            voiceRecorderRef.current?.disarmTurn();
            setMachineState(prev =>
              prev && prev.phase === 'WAIT_SPEECH'
                ? {
                    ...prev,
                    lastEffect: 'NONE',
                    lastBannerMessage: 'Chích chưa chắc lắm, bố mẹ nghe giúp nhé!',
                  }
                : prev
            );
            return;
          }

          setAwaitingParentUnsure(false);
          if (result.focusVerdict !== 'NO_SPEECH') {
            const dailyVerdict = mapGameOutcomeToDailyVerdict(
              result.outcome,
              result.focusVerdict,
            );
            const activePair =
              pairFocusRef.current !== 'ALL'
                ? pairFocusRef.current
                : (result.detectedConfusionPair ?? 'l/n');
            void submitGameDailyTurn({
              apiUrl,
              token,
              childId: activeSessionChildIdRef.current,
              consentActive: consentActiveRef.current,
              source: 'SPEECH_GAME',
              verdict: dailyVerdict,
              targetText: target.targetText,
              exerciseId: target.exerciseId,
              phonemeGroup: activePair,
              ...(dailyVerdict === 'CONFUSED'
                ? { confusedGroup: result.detectedConfusionPair ?? activePair }
                : {}),
              xpEarned: dailyVerdict === 'CORRECT' ? 10 : 5,
              durationSeconds: 10,
              idempotencyKey: `sg_${clientSessionKeyRef.current || hubRunNonceRef.current}_${target.exerciseId}_${++hubVoiceTurnSeqRef.current}`,
            });
          }
          const capTriesAtTwo =
            activeGameRef.current === 'G1' ||
            targetInitial !== null ||
            (activeGameRef.current === 'G3' && childAgeBandRef.current === '4-6');

          setMachineState(prev => {
            if (!prev) return prev;
            const allowCloseEnabled =
              prev.allowCloseOption ?? readAllowClosePreference(activeSessionChildIdRef.current);
            const promoteCloseToBullseye =
              prev.mode === 'VOICE_AI_LIVE' &&
              Boolean(allowCloseEnabled) &&
              result.outcome === 'CLOSE_HIT' &&
              result.focusVerdict !== 'FOIL_HEARD';
            return reduceGameTurn(prev, {
              type: 'VOICE_AI_RESULT',
              outcome: promoteCloseToBullseye ? 'BULLSEYE' : result.outcome,
              focusVerdict: result.focusVerdict,
              childPrompt: promoteCloseToBullseye ? null : (result.childPrompt ?? null),
              maxTriesForTarget: capTriesAtTwo ? 2 : undefined,
              transcript: result.sanitizedTranscript,
              articulatoryTip: result.articulatoryTip,
              starsDelta: promoteCloseToBullseye
                ? Math.max(2, result.starsDelta)
                : result.starsDelta,
              nowMs: Date.now(),
            });
          });
        },
        onMicUnavailable: () => {
          setSelectedMode('ADULT_CONFIRM');
          setMachineState(prev =>
            prev ? reduceGameTurn(prev, { type: 'MIC_UNAVAILABLE', nowMs: Date.now() }) : prev
          );
        },
        onTurnNetworkError: msg => {
          setErrorBanner(msg);
        },
      },
    });
    voiceRecorderRef.current = rec;
    return rec;
  }, [apiUrl, childId, syncLnStats, token]);

  useEffect(() => {
    if (activeSessionChildIdRef.current !== childId) {
      stopAudioAndMetering();
      disposeVoiceRecorder();
      activeSessionChildIdRef.current = childId;
      clientSessionKeyRef.current = '';
      postedKeysRef.current.clear();
      inFlightKeysRef.current.clear();
      setActiveGame(null);
      setListeningRoundItems(null);
      setLastL0Completion(null);
      setMachineState(null);
      setUnavailableReason(null);
      setErrorBanner(null);
      setUndoRemainingMs(0);
      setSessionSaved(false);
      setSessionSaveError(false);
      setLastVoiceResult(null);
      setAwaitingParentUnsure(false);
      selectedStoryBranchOwnerRef.current = null;
      setSelectedStoryBranchText(null);
      syncLnStats(createEmptyLnTelemetry(lnTierRef.current));
    }
  }, [childId, disposeVoiceRecorder, stopAudioAndMetering, syncLnStats]);

  useEffect(() => {
    const lockAndPauseActiveGame = () => {
      if (machineState && machineState.phase !== 'SESSION_COMPLETE') {
        stopAudioAndMetering();
        voiceRecorderRef.current?.setPaused(true);
        setMachineState(prev =>
          prev ? reduceGameTurn(prev, { type: 'PAUSE', nowMs: Date.now() }) : prev
        );
      }
    };
    const onVisChange = () => {
      if (document.hidden) {
        lockAndPauseActiveGame();
      }
    };
    document.addEventListener('visibilitychange', onVisChange);
    window.addEventListener('pagehide', lockAndPauseActiveGame);
    return () => {
      document.removeEventListener('visibilitychange', onVisChange);
      window.removeEventListener('pagehide', lockAndPauseActiveGame);
    };
  }, [machineState, stopAudioAndMetering]);

  const submitListeningRoundSession = useCallback(
    async (
      result: { lnListeningCorrect: number; lnListeningTotal: number; durationSec: number },
      explicitSessionKey?: string
    ) => {
      const sessionKey = explicitSessionKey || clientSessionKeyRef.current;
      if (
        !token ||
        !childId ||
        activeSessionChildIdRef.current !== childId ||
        !sessionKey ||
        postedKeysRef.current.has(sessionKey) ||
        inFlightKeysRef.current.has(sessionKey)
      ) {
        return;
      }
      inFlightKeysRef.current.add(sessionKey);
      if (clientSessionKeyRef.current === sessionKey) {
        setSessionSaveError(false);
      }
      try {
        const safeTotal = Math.min(20, Math.max(1, result.lnListeningTotal));
        const safeCorrect = Math.min(safeTotal, Math.max(0, result.lnListeningCorrect));
        const resolvedStage = selectedStage !== 'ALL' ? selectedStage : 'STAGE_1_ARTICULATION';
        const res = await fetch(`${apiUrl}/children/${childId}/game-sessions`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            clientSessionKey: sessionKey,
            gameType: 'G1',
            mode: selectedMode,
            targetsSeen: safeTotal,
            targetsCompleted: safeCorrect,
            starsEarned: Math.min(60, Math.max(1, safeCorrect)),
            soloVoiceTriggers: 0,
            aiExactCount: 0,
            aiCloseCount: 0,
            aiRetryCount: 0,
            curriculumStage: resolvedStage,
            adultExactCount: 0,
            adultCloseCount: 0,
            adultRetryCount: 0,
            techIssueCount: 0,
            lnLevel: 'L0_DISCRIMINATION',
            lnTargetHeardCount: 0,
            lnFoilHeardCount: 0,
            lnUnsureCount: 0,
            lnParentConfirmedCount: 0,
            lnDirectionLtoN: 0,
            lnDirectionNtoL: 0,
            lnListeningCorrect: Math.min(60, safeCorrect),
            lnListeningTotal: Math.min(60, safeTotal),
            lnTargetNCorrect: 0,
            lnTargetNTotal: 0,
            lnTargetLCorrect: 0,
            lnTargetLTotal: 0,
            durationSec: Math.min(900, Math.max(1, result.durationSec)),
            completed: true,
          }),
        });
        if (res.ok) {
          postedKeysRef.current.add(sessionKey);
          if (clientSessionKeyRef.current === sessionKey) {
            setSessionSaved(true);
            setSessionSaveError(false);
          }
        } else if (clientSessionKeyRef.current === sessionKey) {
          setSessionSaveError(true);
        }
      } catch {
        if (clientSessionKeyRef.current === sessionKey) {
          setSessionSaveError(true);
        }
      } finally {
        inFlightKeysRef.current.delete(sessionKey);
      }
    },
    [apiUrl, childId, selectedMode, selectedStage, token]
  );

  const submitRunnerArcadeSession = useCallback(
    async (telemetry: RunnerSessionTelemetry) => {
      const sessionKey = clientSessionKeyRef.current || crypto.randomUUID();
      if (
        !token ||
        !childId ||
        activeSessionChildIdRef.current !== childId ||
        postedKeysRef.current.has(sessionKey) ||
        inFlightKeysRef.current.has(sessionKey) ||
        (telemetry.jumpsCleared === 0 && telemetry.lnFoilHeardCount === 0)
      ) {
        return;
      }
      inFlightKeysRef.current.add(sessionKey);
      try {
        const clamp60 = (n: number) => Math.min(60, Math.max(0, Math.trunc(n)));
        const resolvedStage = selectedStage !== 'ALL' ? selectedStage : 'STAGE_3_WORD_POSITION';
        const seen = Math.max(1, clamp60(telemetry.jumpsCleared + telemetry.lnFoilHeardCount));
        const res = await fetch(`${apiUrl}/children/${childId}/game-sessions`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            clientSessionKey: sessionKey,
            gameType: 'G1',
            mode: 'VOICE_AI_LIVE',
            targetsSeen: seen,
            targetsCompleted: clamp60(telemetry.jumpsCleared),
            starsEarned: Math.min(60, Math.max(1, telemetry.jumpsCleared)),
            soloVoiceTriggers: 0,
            aiExactCount: clamp60(telemetry.lnTargetHeardCount),
            aiCloseCount: 0,
            aiRetryCount: clamp60(telemetry.lnFoilHeardCount),
            curriculumStage: resolvedStage,
            adultExactCount: 0,
            adultCloseCount: 0,
            adultRetryCount: 0,
            techIssueCount: 0,
            lnLevel: 'L3_PHRASE',
            lnTargetHeardCount: clamp60(telemetry.lnTargetHeardCount),
            lnFoilHeardCount: clamp60(telemetry.lnFoilHeardCount),
            lnUnsureCount: 0,
            lnParentConfirmedCount: 0,
            lnDirectionLtoN: clamp60(telemetry.lnDirectionLtoN),
            lnDirectionNtoL: clamp60(telemetry.lnDirectionNtoL),
            lnListeningCorrect: 0,
            lnListeningTotal: 0,
            lnTargetNCorrect: Math.min(clamp60(telemetry.lnTargetNTotal), clamp60(telemetry.lnTargetNCorrect)),
            lnTargetNTotal: clamp60(telemetry.lnTargetNTotal),
            lnTargetLCorrect: Math.min(clamp60(telemetry.lnTargetLTotal), clamp60(telemetry.lnTargetLCorrect)),
            lnTargetLTotal: clamp60(telemetry.lnTargetLTotal),
            durationSec: Math.min(900, Math.max(1, telemetry.durationSec)),
            completed: telemetry.jumpsCleared > 0,
          }),
        });
        if (res.ok) {
          postedKeysRef.current.add(sessionKey);
          setSessionSaved(true);
        }
      } catch {
        // ignore network save error on exit
      } finally {
        inFlightKeysRef.current.delete(sessionKey);
      }
    },
    [apiUrl, childId, selectedStage, token],
  );

  const startNonLaRunnerArcade = useCallback(async () => {
    resumeSharedMediaAudioContext();
    stopAudioAndMetering();
    disposeVoiceRecorder();
    if (consentActiveRef.current && childAgeBandRef.current === '7-8' && token && childId) {
      void ensureChild7To8Assent({
        apiUrl,
        authToken: token,
        childId,
        ageBand: '7-8',
        consentActive: true,
      });
    }
    setErrorBanner(null);
    setUnavailableReason(null);
    setListeningRoundItems(null);
    setMachineState(null);
    clientSessionKeyRef.current = crypto.randomUUID();
    setActiveGame('G1');
    setRunnerArcadeItems([]);
    const runnerPair = pairFocus === 'ALL' ? 'l/n' : pairFocus;
    try {
      const res = await fetch(
        `${apiUrl}/children/${childId}/game-content?game=G1&pair=${encodeURIComponent(runnerPair)}&lnTier=L3_PHRASE`,
        {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(6000),
        },
      );
      if (res.ok) {
        const data = (await res.json()) as GameContentResponseType;
        if (Array.isArray(data.items) && data.items.length > 0) {
          setRunnerArcadeItems(data.items);
        }
      }
    } catch {
      // Curated built-in focus phrases still run immediately with 0 delay!
    }
  }, [apiUrl, childId, disposeVoiceRecorder, pairFocus, stopAudioAndMetering, token]);

  const submitGameSession = useCallback(
    async (finalState: ReturnType<typeof createGameTurnMachine>, explicitSessionKey?: string) => {
      const sessionKey = explicitSessionKey || clientSessionKeyRef.current;
      if (
        !token ||
        !childId ||
        activeSessionChildIdRef.current !== childId ||
        !sessionKey ||
        postedKeysRef.current.has(sessionKey) ||
        inFlightKeysRef.current.has(sessionKey)
      ) {
        return;
      }
      inFlightKeysRef.current.add(sessionKey);
      if (clientSessionKeyRef.current === sessionKey) {
        setSessionSaveError(false);
      }
      try {
        const durationSec = Math.min(
          900,
          Math.max(1, Math.round(finalState.elapsedActiveMs / 1000))
        );
        const resolvedStage =
          selectedStage !== 'ALL'
            ? selectedStage
            : (finalState.targets[0]?.curriculumStage ?? null);
        const lnSnap = lnStatsRef.current;
        const clamp60 = (n: number) => Math.min(60, Math.max(0, Math.trunc(n)));
        const safeNTotal = clamp60(lnSnap.lnTargetNTotal);
        const safeNCorrect = Math.min(safeNTotal, clamp60(lnSnap.lnTargetNCorrect));
        const safeLTotal = clamp60(lnSnap.lnTargetLTotal);
        const safeLCorrect = Math.min(safeLTotal, clamp60(lnSnap.lnTargetLCorrect));

        const res = await fetch(`${apiUrl}/children/${childId}/game-sessions`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            clientSessionKey: sessionKey,
            gameType: finalState.gameType,
            mode: finalState.mode,
            targetsSeen: finalState.targetsSeen,
            targetsCompleted: finalState.targetsCompleted,
            starsEarned: Math.min(60, finalState.starsEarned),
            soloVoiceTriggers: Math.min(60, finalState.soloVoiceTriggers),
            aiExactCount: Math.min(60, finalState.aiExactCount ?? 0),
            aiCloseCount: Math.min(60, finalState.aiCloseCount ?? 0),
            aiRetryCount: Math.min(60, finalState.aiRetryCount ?? 0),
            curriculumStage: resolvedStage,
            adultExactCount: Math.min(60, finalState.adultExactCount),
            adultCloseCount: Math.min(60, finalState.adultCloseCount),
            adultRetryCount: Math.min(60, finalState.adultRetryCount),
            techIssueCount: Math.min(60, finalState.techIssueCount),
            lnLevel: finalState.gameType === 'G1' ? lnSnap.lnLevel ?? lnTierRef.current : null,
            lnTargetHeardCount: clamp60(lnSnap.lnTargetHeardCount),
            lnFoilHeardCount: clamp60(lnSnap.lnFoilHeardCount),
            lnUnsureCount: clamp60(lnSnap.lnUnsureCount),
            lnParentConfirmedCount: clamp60(lnSnap.lnParentConfirmedCount),
            lnDirectionLtoN: clamp60(lnSnap.lnDirectionLtoN),
            lnDirectionNtoL: clamp60(lnSnap.lnDirectionNtoL),
            lnListeningCorrect: clamp60(lnSnap.lnListeningCorrect),
            lnListeningTotal: clamp60(lnSnap.lnListeningTotal),
            lnTargetNCorrect: safeNCorrect,
            lnTargetNTotal: safeNTotal,
            lnTargetLCorrect: safeLCorrect,
            lnTargetLTotal: safeLTotal,
            durationSec,
            completed: finalState.completed,
          }),
        });
        if (res.ok) {
          postedKeysRef.current.add(sessionKey);
          if (clientSessionKeyRef.current === sessionKey) {
            setSessionSaved(true);
            setSessionSaveError(false);
          }
        } else if (clientSessionKeyRef.current === sessionKey) {
          setSessionSaveError(true);
        }
      } catch {
        if (clientSessionKeyRef.current === sessionKey) {
          setSessionSaveError(true);
        }
      } finally {
        inFlightKeysRef.current.delete(sessionKey);
      }
    },
    [apiUrl, childId, selectedStage, token]
  );

  useEffect(() => {
    if (machineState?.phase === 'SESSION_COMPLETE') {
      stopAudioAndMetering();
      disposeVoiceRecorder();
      void submitGameSession(machineState);
    }
  }, [disposeVoiceRecorder, machineState, stopAudioAndMetering, submitGameSession]);

  // Reset selectedStoryBranchText whenever activeGame or current target exercise changes
  const activeTargetExerciseId =
    machineState?.targets[machineState.currentTargetIndex]?.exerciseId ?? null;
  useEffect(() => {
    if (
      activeGame !== 'G3' ||
      !activeTargetExerciseId ||
      selectedStoryBranchOwnerRef.current !== activeTargetExerciseId
    ) {
      selectedStoryBranchOwnerRef.current = null;
      setSelectedStoryBranchText(null);
    }
  }, [activeGame, activeTargetExerciseId]);

  // Manage VoiceTurnRecorder lifecycle & turn arming when mode === 'VOICE_AI_LIVE' (strictly disabled in L0 or without consent!)
  useEffect(() => {
    if (!consentActive) {
      voiceRecorderRef.current?.disarmTurn();
      disposeVoiceRecorder();
      return;
    }
    if (listeningRoundItems !== null || runnerArcadeItems !== null) {
      voiceRecorderRef.current?.disarmTurn();
      return;
    }
    if (!machineState || machineState.mode !== 'VOICE_AI_LIVE') {
      voiceRecorderRef.current?.disarmTurn();
      return;
    }
    if (machineState.phase === 'SESSION_COMPLETE') {
      disposeVoiceRecorder();
      return;
    }
    const rec = ensureVoiceAiRecorder();
    if (machineState.phase === 'PAUSED') {
      rec.setPaused(true);
      armedSignatureRef.current = '';
      return;
    }
    rec.setPaused(false);
    void rec.ensureOpen();

    const currentTarget = machineState.targets[machineState.currentTargetIndex];
    if (!currentTarget) return;

    if (machineState.phase === 'LISTEN_PROMPT' || awaitingParentUnsure) {
      armedSignatureRef.current = '';
      rec.disarmTurn();
      return;
    }

    if (machineState.phase === 'WAIT_SPEECH') {
      const effectiveTargetText =
        activeGame === 'G3' &&
        selectedStoryBranchText &&
        selectedStoryBranchOwnerRef.current === currentTarget.exerciseId
          ? selectedStoryBranchText
          : currentTarget.targetText;
      const sig = `${currentTarget.exerciseId}:${machineState.currentTargetIndex}:${machineState.tryIndex}:${effectiveTargetText}`;
      if (armedSignatureRef.current !== sig) {
        armedSignatureRef.current = sig;
        rec.armTurn({
          exerciseId: currentTarget.exerciseId,
          targetText: effectiveTargetText,
          contentUnit: currentTarget.contentUnit,
          foilText:
            activeGame === 'G3' && effectiveTargetText !== currentTarget.targetText
              ? null
              : (currentTarget.minimalPairText ?? null),
          game: machineState.gameType,
          muteLeadInMs: ANTI_ECHO_MUTE_MS,
        });
      }
    }
  }, [
    activeGame,
    awaitingParentUnsure,
    consentActive,
    disposeVoiceRecorder,
    ensureVoiceAiRecorder,
    listeningRoundItems,
    runnerArcadeItems,
    selectedStoryBranchText,
    machineState?.currentTargetIndex,
    machineState?.gameType,
    machineState?.mode,
    machineState?.phase,
    machineState?.targets,
    machineState?.tryIndex,
  ]);

  useEffect(() => {
    if (!machineState || machineState.phase === 'SESSION_COMPLETE') return;
    preloadAudioUrls(
      collectHubUpcomingTargetAudioUrls(
        apiUrl,
        machineState.targets,
        machineState.currentTargetIndex,
      ),
    );
  }, [apiUrl, machineState?.currentTargetIndex, machineState?.phase, machineState?.targets]);

  useEffect(() => {
    if (!machineState || machineState.phase !== 'LISTEN_PROMPT') return;
    const currentTarget = machineState.targets[machineState.currentTargetIndex];
    if (!currentTarget) return;

    const now = Date.now();
    const initialEstimateMs = currentTarget.modelAudioDurationMs ?? 1500;
    if (!detectorRef.current) {
      detectorRef.current = new SpeechActivityDetector({
        contentUnit: currentTarget.contentUnit,
        modelAudioDurationMs: initialEstimateMs,
        startTimeMs: now,
      });
    } else {
      detectorRef.current.resetForNewTarget(
        currentTarget.contentUnit,
        initialEstimateMs,
        now
      );
    }
    detectorRef.current.muteUntil(now + initialEstimateMs + POST_PLAYBACK_MUTE_MS);

    let cancelled = false;
    let finished = false;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    const clearFallback = () => {
      if (fallbackTimer !== null) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
    };

    const prevAudio = audioRef.current;
    if (prevAudio) {
      prevAudio.onloadedmetadata = null;
      prevAudio.onended = null;
      prevAudio.onerror = null;
      prevAudio.pause();
      audioRef.current = null;
    }

    const audio = promptGestureAudioRef.current ?? new Audio();
    promptGestureAudioRef.current = audio;

    const failPromptAudio = () => {
      clearFallback();
      if (cancelled || finished) return;
      finished = true;
      audio.onloadedmetadata = null;
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      if (audioRef.current === audio) {
        audioRef.current = null;
      }
      setMachineState(prev =>
        prev ? reduceGameTurn(prev, { type: 'PROMPT_AUDIO_ERROR', nowMs: Date.now() }) : prev
      );
    };

    const resolvedAudioUrl = resolveMediaHref(apiUrl, currentTarget.modelAudio);
    if (!resolvedAudioUrl) {
      failPromptAudio();
      return () => {
        cancelled = true;
        clearFallback();
      };
    }

    if (typeof window !== 'undefined' && /^https?:\/\//i.test(resolvedAudioUrl)) {
      try {
        if (new URL(resolvedAudioUrl).origin !== window.location.origin) {
          audio.crossOrigin = 'anonymous';
        }
      } catch {
        // Ignore malformed URL; audio.onerror / play().catch will handle it.
      }
    }
    audio.src = resolvedAudioUrl;
    const promptRate = resolveHubPromptPlaybackRate({
      learnerProfile: learnerProfileRef.current,
      childAgeBand: childAgeBandRef.current,
      mode: machineState.mode,
      currentTargetIndex: machineState.currentTargetIndex,
    });
    audio.defaultPlaybackRate = promptRate;
    audio.playbackRate = promptRate;
    audioRef.current = audio;

    const finishPrompt = () => {
      if (cancelled || finished) return;
      finished = true;
      clearFallback();
      audio.onloadedmetadata = null;
      audio.onended = null;
      audio.onerror = null;
      if (!audio.paused && !audio.ended) {
        audio.pause();
      }
      if (audioRef.current === audio) {
        audioRef.current = null;
      }
      const endedMs = Date.now();
      const muteTail = machineState.mode === 'VOICE_AI_LIVE' ? 95 : POST_PLAYBACK_MUTE_MS;
      detectorRef.current?.muteUntil(endedMs + muteTail);
      setVoiceInterim(null);
      setMachineState(prev =>
        prev && prev.phase === 'LISTEN_PROMPT'
          ? reduceGameTurn(prev, { type: 'PROMPT_AUDIO_ENDED', nowMs: endedMs })
          : prev
      );
    };

    const safePromptRate = Math.max(0.5, promptRate);

    const scheduleFallback = (delayMs: number) => {
      clearFallback();
      fallbackTimer = setTimeout(() => {
        if (cancelled || finished) return;
        if (
          !audio.paused &&
          !audio.ended &&
          Number.isFinite(audio.duration) &&
          audio.duration > 0 &&
          audio.currentTime < audio.duration
        ) {
          const remainingMs = Math.max(
            200,
            Math.ceil(((audio.duration - audio.currentTime) / safePromptRate) * 1000) + 400
          );
          scheduleFallback(remainingMs);
          return;
        }
        finishPrompt();
      }, delayMs);
    };

    scheduleFallback(1250);

    audio.onloadedmetadata = () => {
      if (cancelled || finished) return;
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        const actualDurationMs = Math.ceil((audio.duration / safePromptRate) * 1000);
        const metaNow = Date.now();
        detectorRef.current?.resetForNewTarget(
          currentTarget.contentUnit,
          actualDurationMs,
          metaNow
        );
        detectorRef.current?.muteUntil(metaNow + actualDurationMs + POST_PLAYBACK_MUTE_MS);
        scheduleFallback(actualDurationMs + 400);
      }
    };

    audio.onended = () => {
      clearFallback();
      finishPrompt();
    };

    audio.onerror = () => {
      failPromptAudio();
    };

    void audio.play().catch((err: unknown) => {
      if (cancelled || finished || isPlaybackAbortError(err)) return;
      if (isAutoplayGestureBlockedError(err) && audio.paused) {
        scheduleFallback(500);
        return;
      }
      failPromptAudio();
    });

    return () => {
      cancelled = true;
      clearFallback();
      audio.onloadedmetadata = null;
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      if (audioRef.current === audio) {
        audioRef.current = null;
      }
    };
  }, [
    apiUrl,
    machineState?.phase,
    machineState?.currentTargetIndex,
    machineState?.tryIndex,
    machineState?.silencePromptCount,
  ]);

  useEffect(() => {
    if (
      listeningRoundItems !== null ||
      !machineState ||
      machineState.phase === 'SESSION_COMPLETE' ||
      machineState.phase === 'PAUSED'
    ) {
      meteringController.stop();
      return;
    }

    let active = true;
    if (machineState.mode === 'SOLO_EFFORT') {
      if (!consentActive) {
        meteringController.stop();
        setMachineState(prev =>
          prev ? reduceGameTurn(prev, { type: 'MIC_UNAVAILABLE', nowMs: Date.now() }) : prev
        );
      } else {
        meteringController.start().catch(() => {
          if (!active) return;
          setMachineState(prev =>
            prev ? reduceGameTurn(prev, { type: 'MIC_UNAVAILABLE', nowMs: Date.now() }) : prev
          );
        });
      }
    } else {
      meteringController.stop();
    }

    const interval = setInterval(() => {
      const now = Date.now();
      let nextRawUndoMs = 0;
      setMachineState(prev => {
        if (!prev) return prev;
        nextRawUndoMs = prev.undoSnapshot ? Math.max(0, prev.undoSnapshot.expiresAtMs - now) : 0;
        const next = reduceGameTurn(prev, { type: 'TICK', nowMs: now });
        if (
          next.phase === prev.phase &&
          next.currentTargetIndex === prev.currentTargetIndex &&
          next.undoSnapshot === prev.undoSnapshot &&
          next.targetsCompleted === prev.targetsCompleted &&
          next.starsEarned === prev.starsEarned &&
          next.lastEffect === prev.lastEffect
        ) {
          return prev;
        }
        return next;
      });
      const nextUndoSec = nextRawUndoMs > 0 ? Math.ceil(nextRawUndoMs / 1000) : 0;
      setUndoRemainingMs(prevMs => {
        const prevSec = prevMs > 0 ? Math.ceil(prevMs / 1000) : 0;
        return prevSec === nextUndoSec ? prevMs : nextRawUndoMs;
      });

      if (machineState.mode === 'SOLO_EFFORT' && detectorRef.current) {
        const db = meteringController.readCurrentDb();
        setCurrentDbLevel(prevDb => (Math.abs(db - prevDb) >= 2 ? db : prevDb));
        const frame = detectorRef.current.pushFrame(now, db);
        setDetectorEvent(prevEvent => (prevEvent === frame.event ? prevEvent : frame.event));

        if (frame.event === 'VALID_SPEECH' && machineState.phase === 'WAIT_SPEECH') {
          setCelebrationSeq(prev => prev + 1);
          setMachineState(prev =>
            prev ? reduceGameTurn(prev, { type: 'SOLO_VOICE_VALID', nowMs: now }) : prev
          );
        } else if (frame.event === 'TOO_SHORT' && machineState.phase === 'WAIT_SPEECH') {
          setMachineState(prev =>
            prev ? reduceGameTurn(prev, { type: 'SOLO_VOICE_TOO_SHORT', nowMs: now }) : prev
          );
        } else if (frame.event === 'TOO_LONG' && machineState.phase === 'WAIT_SPEECH') {
          setMachineState(prev =>
            prev ? reduceGameTurn(prev, { type: 'SOLO_VOICE_TOO_LONG', nowMs: now }) : prev
          );
        } else if (frame.event === 'REPLAY_PROMPT' && machineState.phase === 'WAIT_SPEECH') {
          setMachineState(prev =>
            prev ? reduceGameTurn(prev, { type: 'SOLO_SILENCE_8S', nowMs: now }) : prev
          );
        } else if (frame.event === 'SILENCE_SKIP' && machineState.phase === 'WAIT_SPEECH') {
          setMachineState(prev =>
            prev ? reduceGameTurn(prev, { type: 'SOLO_SILENCE_8S', nowMs: now }) : prev
          );
        }
      }
    }, 50);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [consentActive, listeningRoundItems, machineState?.mode, machineState?.phase, meteringController]);

  const cancelPendingGameLoadAndReturnToHub = useCallback(() => {
    userCancelledLoadRef.current = true;
    contentFetchAbortRef.current?.abort();
    contentFetchAbortRef.current = null;
    stopAudioAndMetering();
    disposeVoiceRecorder();
    setLoadingContent(false);
    setActiveGame(null);
    setListeningRoundItems(null);
    setRunnerArcadeItems(null);
    setMachineState(null);
    setUnavailableReason(null);
    setErrorBanner(null);
  }, [disposeVoiceRecorder, stopAudioAndMetering]);

  const startGame = useCallback(
    async (gameType: GameTypeValue, overrideLnTier?: GameLnTierValue) => {
      lastStartAttemptRef.current = { gameType, overrideLnTier };
      userCancelledLoadRef.current = false;
      contentFetchAbortRef.current?.abort();
      const fetchCtrl = new AbortController();
      contentFetchAbortRef.current = fetchCtrl;
      const timeoutId = setTimeout(() => fetchCtrl.abort(), 10000);

      const effectiveLnTier = overrideLnTier ?? lnTier;
      if (overrideLnTier && overrideLnTier !== lnTier) {
        setLnTier(overrideLnTier);
      }

      const effectiveMode: GameModeValue =
        !consentActive && (selectedMode === 'VOICE_AI_LIVE' || selectedMode === 'SOLO_EFFORT')
          ? 'ADULT_CONFIRM'
          : selectedMode;
      if (effectiveMode !== selectedMode) {
        setSelectedMode('ADULT_CONFIRM');
      }

      const isL0Round =
        gameType === 'G1' &&
        effectiveLnTier === 'L0_DISCRIMINATION' &&
        (overrideLnTier === 'L0_DISCRIMINATION' ||
          (effectiveMode === 'VOICE_AI_LIVE' && pinnedExerciseIds.length === 0));
      if (isL0Round || !consentActive || (effectiveMode !== 'VOICE_AI_LIVE' && effectiveMode !== 'SOLO_EFFORT')) {
        // Strictly keep microphone OFF in L0_DISCRIMINATION or when consentActive is false!
        stopAudioAndMetering();
        disposeVoiceRecorder();
      } else if (effectiveMode === 'VOICE_AI_LIVE') {
        // Dòng đồng bộ số 1: gọi ensureOpen() -> getUserMedia TRƯỚC mọi AudioContext và fetch!
        const rec = ensureVoiceAiRecorder();
        void rec.ensureOpen();
        rec.unlockInUserGesture();
      } else if (effectiveMode === 'SOLO_EFFORT') {
        disposeVoiceRecorder();
        void meteringController.start().catch(() => undefined);
        if (!soloGestureCtxRef.current || soloGestureCtxRef.current.state === 'closed') {
          soloGestureCtxRef.current = createUnlockedAudioContextInGesture();
        }
      }
      resumeSharedMediaAudioContext();
      if (typeof Audio !== 'undefined' && !promptGestureAudioRef.current) {
        promptGestureAudioRef.current = new Audio();
      }
      if (consentActive && childAgeBandRef.current === '7-8' && token && childId) {
        setTimeout(() => {
          void ensureChild7To8Assent({
            apiUrl,
            authToken: token,
            childId,
            ageBand: '7-8',
            consentActive: true,
          });
        }, 0);
      }

      const startedForChildId = childId;
      activeSessionChildIdRef.current = startedForChildId;
      setErrorBanner(null);
      setUnavailableReason(null);
      setSessionSaved(false);
      setSessionSaveError(false);
      setLastVoiceResult(null);
      setVoiceInterim(null);
      setAwaitingParentUnsure(false);
      selectedStoryBranchOwnerRef.current = null;
      setSelectedStoryBranchText(null);
      setListeningRoundItems(null);
      setRunnerArcadeItems(null);
      setMachineState(null);
      setLastL0Completion(null);
      undoLnStatsRef.current = null;
      syncLnStats(createEmptyLnTelemetry(gameType === 'G1' ? effectiveLnTier : null));
      armedSignatureRef.current = '';
      clientSessionKeyRef.current = crypto.randomUUID();
      const allowClose = readAllowClosePreference(startedForChildId);

      setActiveGame(gameType);
      setLoadingContent(true);
      try {
        const params = new URLSearchParams();
        params.set('game', gameType);
        if (gameType === 'G1') {
          const g1Pair = pairFocus === 'ALL' ? 'l/n' : pairFocus;
          params.set('pair', g1Pair);
          params.set('lnTier', effectiveLnTier);
        } else if (pairFocus !== 'ALL') {
          params.set('pair', pairFocus);
        }
        if (selectedStage !== 'ALL') {
          params.set('stage', selectedStage);
        }
        if (pinnedExerciseIds.length > 0) {
          params.set('exerciseIds', pinnedExerciseIds.join(','));
        }
        let data: GameContentResponseType & { code?: string };
        if (!startedForChildId) {
          let pool: readonly ExerciseSnapshot[] = fallbackExercises;
          if (pool.length < 5) {
            const pubRes = await fetch(`${apiUrl}/exercises`, { signal: fetchCtrl.signal });
            if (pubRes.ok) {
              const pubJson = (await pubRes.json()) as unknown;
              if (Array.isArray(pubJson)) {
                pool = pubJson as ExerciseSnapshot[];
              } else if (pubJson && typeof pubJson === 'object' && Array.isArray((pubJson as { items?: unknown }).items)) {
                pool = (pubJson as { items: ExerciseSnapshot[] }).items;
              }
            }
          }
          const filtered =
            pairFocus === 'ALL'
              ? pool
              : pool.filter(ex => (ex.phonologicalPair ?? '').toLowerCase() === pairFocus.toLowerCase());
          const chosen = (filtered.length >= 5 ? filtered : pool).slice(0, 8);
          data = {
            gameType,
            childId: '00000000-0000-4000-8000-000000000000',
            dataEpoch: 1,
            available: chosen.length >= 5,
            reason: null,
            items: chosen.map(ex => ({
              exerciseId: ex.id,
              targetText: ex.targetText,
              contentUnit: ex.contentUnit,
              topic: ex.topic ?? 'general',
              modelAudio: ex.modelAudio || '/audio/curated-vi/hoa.wav',
              promptImage: ex.promptImage ?? null,
              source: 'RANDOM' as const,
              curriculumStage: ex.curriculumStage,
              phonologicalPair: ex.phonologicalPair ?? undefined,
              minimalPairText: ex.minimalPairText ?? null,
              minimalPairAudio: ex.minimalPairAudio ?? null,
              minimalPairImage: ex.minimalPairImage ?? null,
              southernModelAudio: ex.southernModelAudio ?? null,
              storyBranches: ex.storyBranches,
            })),
          };
        } else {
          const res = await fetch(
            `${apiUrl}/children/${startedForChildId}/game-content?${params.toString()}`,
            {
              headers: { Authorization: `Bearer ${token}` },
              signal: fetchCtrl.signal,
            }
          );
          if (
            userCancelledLoadRef.current ||
            contentFetchAbortRef.current !== fetchCtrl ||
            activeSessionChildIdRef.current !== startedForChildId
          ) {
            return;
          }
          data = (await res.json()) as GameContentResponseType & { code?: string };
          if (
            userCancelledLoadRef.current ||
            contentFetchAbortRef.current !== fetchCtrl ||
            activeSessionChildIdRef.current !== startedForChildId
          ) {
            return;
          }
          if (!res.ok) {
            stopAudioAndMetering();
            disposeVoiceRecorder();
            setErrorBanner(
              data.code
                ? mapErrorCodeToVietnameseMessage(data.code)
                : 'Không tải được danh sách thử thách cho trò chơi.'
            );
            return;
          }
        }
        if (!data.available || data.items.length < 5) {
          stopAudioAndMetering();
          disposeVoiceRecorder();
          setActiveGame(gameType);
          setUnavailableReason(data.reason ?? GAME_MESSAGES.unavailableDefaultReason);
          setMachineState(null);
          return;
        }

        if (isL0Round) {
          stopAudioAndMetering();
          disposeVoiceRecorder();
          setActiveGame('G1');
          setMachineState(null);
          setListeningRoundItems(data.items);
          return;
        }

        const targets: GameTargetItem[] = data.items.map(item => ({
          ...item,
          modelAudioDurationMs: 1500,
        }));
        detectorRef.current = new SpeechActivityDetector({
          contentUnit: targets[0]?.contentUnit ?? 'WORD',
          modelAudioDurationMs: 1500,
          startTimeMs: Date.now(),
        });
        if (consentActive && effectiveMode === 'VOICE_AI_LIVE') {
          const rec = ensureVoiceAiRecorder();
          void rec.ensureOpen();
        }
        setActiveGame(gameType);
        setMachineState(
          createGameTurnMachine({
            gameType,
            mode: effectiveMode,
            targets,
            nowMs: Date.now(),
            allowCloseOption: allowClose,
          })
        );
      } catch {
        stopAudioAndMetering();
        disposeVoiceRecorder();
        if (
          !userCancelledLoadRef.current &&
          contentFetchAbortRef.current === fetchCtrl &&
          activeSessionChildIdRef.current === startedForChildId
        ) {
          setErrorBanner('Mạng đang chậm, mình thử lại nhé.');
        }
      } finally {
        clearTimeout(timeoutId);
        if (contentFetchAbortRef.current === fetchCtrl) {
          contentFetchAbortRef.current = null;
        }
        if (activeSessionChildIdRef.current === startedForChildId) {
          setLoadingContent(false);
        }
      }
    },
    [
      apiUrl,
      childId,
      consentActive,
      disposeVoiceRecorder,
      ensureVoiceAiRecorder,
      fallbackExercises,
      lnTier,
      meteringController,
      pairFocus,
      pinnedExerciseIds,
      selectedMode,
      selectedStage,
      stopAudioAndMetering,
      syncLnStats,
      token,
    ]
  );

  useEffect(() => {
    if (!autoStartGame || !token || !childId) return;
    const autoKey = `${childId}:${autoStartGame}:${(initialExerciseIds ?? []).join(',')}`;
    if (autoStartedKeyRef.current === autoKey) return;
    autoStartedKeyRef.current = autoKey;
    void startGame(autoStartGame);
  }, [autoStartGame, childId, initialExerciseIds, startGame, token]);

  const handleAdultDecision = (decision: AdultGameDecisionValue, holdDurationMs: number) => {
    if (!machineState || machineState.phase !== 'WAIT_SPEECH' || holdDurationMs < ADULT_HOLD_MS) {
      return;
    }
    const currentTarget = machineState.targets[machineState.currentTargetIndex];
    const targetInitial = currentTarget
      ? resolveTargetPrimaryLnInitial(currentTarget.targetText, currentTarget.minimalPairText)
      : null;

    undoLnStatsRef.current = { ...lnStatsRef.current };
    if (targetInitial !== null) {
      const nextLn = { ...lnStatsRef.current };
      nextLn.lnParentConfirmedCount += 1;
      if (decision === 'EXACT') {
        nextLn.lnTargetHeardCount += 1;
        if (targetInitial === 'n') {
          nextLn.lnTargetNTotal += 1;
          nextLn.lnTargetNCorrect += 1;
        } else {
          nextLn.lnTargetLTotal += 1;
          nextLn.lnTargetLCorrect += 1;
        }
      } else {
        if (targetInitial === 'n') nextLn.lnTargetNTotal += 1;
        else nextLn.lnTargetLTotal += 1;
      }
      syncLnStats(nextLn);
    }

    setAwaitingParentUnsure(false);
    setLastVoiceResult(null);

    if (decision === 'EXACT') {
      setCelebrationSeq(prev => prev + 1);
    }
    setMachineState(prev =>
      prev
        ? reduceGameTurn(prev, {
            type: 'ADULT_CONFIRM_HOLD',
            decision,
            holdDurationMs,
            nowMs: Date.now(),
          })
        : prev
    );
  };

  const handleUndo = () => {
    if (undoLnStatsRef.current) {
      syncLnStats(undoLnStatsRef.current);
      undoLnStatsRef.current = null;
    }
    setMachineState(prev =>
      prev ? reduceGameTurn(prev, { type: 'UNDO_ADULT_DECISION', nowMs: Date.now() }) : prev
    );
  };

  const handleReplayPrompt = () => {
    resumeSharedMediaAudioContext();
    stopChildReplayAudio();
    setAwaitingParentUnsure(false);
    armedSignatureRef.current = '';
    voiceRecorderRef.current?.disarmTurn();
    setMachineState(prev =>
      prev ? reduceGameTurn(prev, { type: 'REPLAY_PROMPT_REQUESTED', nowMs: Date.now() }) : prev
    );
  };

  const handleReplaySlowPrompt = () => {
    if (!machineState) return;
    const currentTarget = machineState.targets[machineState.currentTargetIndex];
    const resolvedUrl = resolveMediaHref(apiUrl, currentTarget?.modelAudio);
    if (!resolvedUrl || typeof Audio === 'undefined') return;
    resumeSharedMediaAudioContext();
    stopChildReplayAudio();
    voiceRecorderRef.current?.muteForMs(8500);
    detectorRef.current?.muteUntil(Date.now() + 8500);
    const slowClip = new Audio(resolvedUrl);
    slowClip.defaultPlaybackRate = 0.78;
    slowClip.playbackRate = 0.78;
    slowPromptAudioRef.current = slowClip;
    const finishSlow = () => {
      if (slowPromptAudioRef.current === slowClip) {
        slowClip.onended = null;
        slowClip.onerror = null;
        slowPromptAudioRef.current = null;
        voiceRecorderRef.current?.releasePlaybackMute(POST_PLAYBACK_MUTE_MS);
        detectorRef.current?.muteUntil(Date.now() + POST_PLAYBACK_MUTE_MS);
      }
    };
    slowClip.onended = finishSlow;
    slowClip.onerror = finishSlow;
    void slowClip.play().catch(() => {
      finishSlow();
    });
  };

  const handleSendVoiceNow = () => {
    resumeSharedMediaAudioContext();
    stopChildReplayAudio();
    setErrorBanner(null);
    voiceRecorderRef.current?.flushUtteranceNow();
  };

  const handlePlayRecordedChildVoice = () => {
    if (!lastRecordedBlobUrl) return;
    resumeSharedMediaAudioContext();
    stopChildReplayAudio();
    voiceRecorderRef.current?.muteForMs(8500);
    const replay = new Audio(lastRecordedBlobUrl);
    childReplayAudioRef.current = replay;
    const finishReplay = () => {
      if (childReplayAudioRef.current === replay) {
        replay.onended = null;
        replay.onerror = null;
        childReplayAudioRef.current = null;
        voiceRecorderRef.current?.releasePlaybackMute(260);
      }
    };
    replay.onended = finishReplay;
    replay.onerror = finishReplay;
    void replay.play().catch(() => {
      finishReplay();
    });
  };

  const handleEarlyExit = () => {
    stopAudioAndMetering();
    disposeVoiceRecorder();
    if (machineState && machineState.phase !== 'SESSION_COMPLETE') {
      const exitingKey = clientSessionKeyRef.current;
      const exited = reduceGameTurn(machineState, { type: 'EARLY_EXIT', nowMs: Date.now() });
      setMachineState(exited);
      void submitGameSession(exited, exitingKey);
    }
    setActiveGame(null);
    setListeningRoundItems(null);
    setLastL0Completion(null);
    setMachineState(null);
    setUnavailableReason(null);
    setAwaitingParentUnsure(false);
    selectedStoryBranchOwnerRef.current = null;
    setSelectedStoryBranchText(null);
  };

  const renderG1TierSelector = (inActiveStage: boolean) => {
    const activeTierLabel =
      G1_LN_TIER_OPTIONS.find(opt => opt.value === lnTier)?.label ?? 'Mức 2 · Gọi tên bảo vật';
    const grid = (
      <div
        data-testid="g1-ln-tier-selector"
        className="sg-tier-selector"
        role="group"
        aria-label="Chọn 4 mức luyện cặp âm N và L cho Phi Đội Nón Lá"
      >
        {G1_LN_TIER_OPTIONS.map(tierOpt => {
          const isSelected = lnTier === tierOpt.value;
          return (
            <button
              key={tierOpt.value}
              type="button"
              data-testid={`g1-tier-${tierOpt.value}`}
              aria-pressed={isSelected}
              disabled={loadingContent}
              className={isSelected ? 'sg-tier-btn sg-tier-btn-active' : 'sg-tier-btn'}
              onClick={() => {
                setLnTier(tierOpt.value);
                if (inActiveStage) {
                  void startGame('G1', tierOpt.value);
                }
              }}
            >
              <PopIcon name={tierOpt.icon} size={15} />
              <span>{tierOpt.label}</span>
            </button>
          );
        })}
      </div>
    );
    if (inActiveStage) {
      return grid;
    }
    return (
      <details className="sg-adult-diagnostics">
        <summary className="sg-adult-diagnostics-summary">
          <PopIcon name="sliders" size={15} />
          <span>{`Đổi mức N / L (${activeTierLabel})`}</span>
        </summary>
        <div className="sg-adult-diagnostics-body">{grid}</div>
      </details>
    );
  };

  const modeHintText =
    selectedMode === 'VOICE_AI_LIVE'
      ? GAME_MESSAGES.modeVoiceAiHint
      : selectedMode === 'ADULT_CONFIRM'
        ? GAME_MESSAGES.modeAdultHint
        : GAME_MESSAGES.modeSoloHint;

  const modeHintIcon =
    selectedMode === 'VOICE_AI_LIVE'
      ? 'sparkles'
      : selectedMode === 'ADULT_CONFIRM'
        ? 'shield'
        : 'volume-wave';

  return (
    <section
      className="panel sg-hub-section speech-games-hub"
      data-testid="game-hub-section"
      data-active-game={activeGame ? 'true' : 'false'}
    >
      {!activeGame && (
        <>
          <div className="sg-hub-header">
            <div className="sg-hub-title-block">
              <p className="sg-hub-eyebrow">
                <PopIcon name="gamepad" size={15} />
                <span>SÂN CHƠI GIỌNG NÓI · CÙNG CHIM CHÍCH</span>
              </p>
              <h2 className="sg-hub-title">
                <PopIcon name="sparkles" size={24} />
                <span>
                  {GAME_MESSAGES.hubTitle}{' '}
                  {childNickname
                    ? `cùng ${childNickname.replace(/\s*\(Mẫu Demo\)\s*/giu, '').trim()}`
                    : ''}
                </span>
              </h2>
              <p className="sg-hub-subtitle">{GAME_MESSAGES.hubSubtitle}</p>
            </div>

            <div data-testid="game-mode-selector" className="sg-mode-selector">
              <button
                type="button"
                data-testid="mode-btn-VOICE_AI_LIVE"
                aria-pressed={selectedMode === 'VOICE_AI_LIVE'}
                disabled={!consentActive}
                className={
                  selectedMode === 'VOICE_AI_LIVE'
                    ? 'sg-mode-btn active-voice-ai'
                    : 'sg-mode-btn'
                }
                onClick={() => {
                  if (!consentActive) {
                    setSelectedMode('ADULT_CONFIRM');
                    return;
                  }
                  setSelectedMode('VOICE_AI_LIVE');
                }}
              >
                <PopIcon name="sparkles" size={18} />
                <span>{GAME_MESSAGES.modeVoiceAiLabel}</span>
              </button>
              <button
                type="button"
                data-testid="mode-btn-ADULT_CONFIRM"
                aria-pressed={selectedMode === 'ADULT_CONFIRM'}
                className={
                  selectedMode === 'ADULT_CONFIRM' ? 'sg-mode-btn active-adult' : 'sg-mode-btn'
                }
                onClick={() => setSelectedMode('ADULT_CONFIRM')}
              >
                <PopIcon name="users" size={18} />
                <span>{GAME_MESSAGES.modeAdultLabel}</span>
              </button>
              <button
                type="button"
                data-testid="mode-btn-SOLO_EFFORT"
                aria-pressed={selectedMode === 'SOLO_EFFORT'}
                disabled={!consentActive}
                className={
                  selectedMode === 'SOLO_EFFORT' ? 'sg-mode-btn active-solo' : 'sg-mode-btn'
                }
                onClick={() => {
                  if (!consentActive) {
                    setSelectedMode('ADULT_CONFIRM');
                    return;
                  }
                  setSelectedMode('SOLO_EFFORT');
                }}
              >
                <PopIcon name="mic" size={18} />
                <span>{GAME_MESSAGES.modeSoloLabel}</span>
              </button>
            </div>
          </div>

          {!consentActive && (
            <div
              className="nlr-consent-banner"
              role="status"
              data-testid="game-hub-consent-banner"
            >
              <span>
                Hồ sơ bé chưa bật đồng thuận thu âm micro. Micro được giữ tắt và trò chơi chạy ở chế
                độ Chơi cùng bố mẹ — ba mẹ mở Góc Phụ huynh để bật đồng thuận trước khi thu giọng
                nhé.
              </span>
              <Link
                href="/phu-huynh"
                className="secondary nlr-mini-btn"
                data-testid="game-hub-consent-link"
              >
                <PopIcon name="shield" size={16} />
                <span>Mở Góc Phụ huynh</span>
              </Link>
            </div>
          )}

          {pinnedExerciseIds.length > 0 && (
            <div className="sg-pinned-deck-banner" data-testid="game-pinned-deck-banner">
              <div className="sg-pinned-deck-text">
                <PopIcon name="target" size={16} />
                <span>
                  Đang nạp bộ {pinnedExerciseIds.length} bài vừa luyện từ Phòng Luyện cho trò chơi!
                </span>
              </div>
              <button
                type="button"
                className="sg-pinned-clear-btn"
                onClick={() => setPinnedExerciseIds([])}
              >
                <PopIcon name="refresh" size={15} />
                <span>Chơi toàn bộ kho bài</span>
              </button>
            </div>
          )}

          <div className="sg-filter-bars-stack sg-hub-meta-row">
            <p className="sg-mode-hint">
              <PopIcon name={modeHintIcon} size={16} />
              <span>{modeHintText}</span>
            </p>

            <details
              className="sg-pair-focus-bar sg-pair-filter-disclosure sg-hub-filter-details"
              data-testid="game-pair-focus-bar"
            >
              <summary className="sg-pair-focus-summary">
                <PopIcon name="filter" size={16} />
                <span>
                  {`Bộ lọc bậc & cặp âm: ${
                    GAME_STAGE_FILTER_OPTIONS.find(s => s.value === selectedStage)?.label ??
                    'Tất cả bậc'
                  } · ${
                    GAME_PAIR_FOCUS_OPTIONS.find(o => o.value === pairFocus)?.label ??
                    'Cặp L / N · Nón Lá'
                  }`}
                </span>
              </summary>
              <div className="sg-pair-filter-body">
                <div
                  className="sg-stage-filter-bar"
                  data-testid="game-stage-filter-bar"
                  role="group"
                  aria-label="Chọn bậc học lộ trình 5 bậc cho trò chơi"
                >
                  {GAME_STAGE_FILTER_OPTIONS.map(stageOpt => (
                    <button
                      key={stageOpt.value}
                      type="button"
                      aria-pressed={selectedStage === stageOpt.value}
                      data-testid={`game-stage-chip-${stageOpt.value}`}
                      className={
                        selectedStage === stageOpt.value
                          ? 'sg-stage-chip sg-stage-chip-active'
                          : 'sg-stage-chip'
                      }
                      onClick={() => setSelectedStage(stageOpt.value)}
                    >
                      <PopIcon name={stageOpt.value === 'ALL' ? 'layers' : 'compass'} size={15} />
                      <span>{stageOpt.label}</span>
                    </button>
                  ))}
                </div>

                <div
                  className="sg-pair-focus-chips"
                  data-testid="game-child-pair-chips"
                  role="group"
                  aria-label="Ưu tiên cặp âm tiếng Việt cho trò chơi"
                >
                  {CHILD_COMPACT_PAIR_FOCUS_OPTIONS.map(option => (
                    <button
                      key={option.value}
                      type="button"
                      aria-pressed={pairFocus === option.value}
                      data-testid={`game-pair-chip-${option.value}`}
                      className={
                        pairFocus === option.value
                          ? 'sg-pair-chip sg-pair-chip-active'
                          : 'sg-pair-chip'
                      }
                      onClick={() => setPairFocus(option.value)}
                    >
                      <span>{option.label}</span>
                    </button>
                  ))}
                </div>

                <details className="sg-adult-diagnostics" data-testid="game-adult-deep-pairs">
                  <summary className="sg-adult-diagnostics-summary">
                    <PopIcon name="sliders" size={14} />
                    <span>Nhóm âm chuyên sâu (dành cho phụ huynh)</span>
                  </summary>
                  <div className="sg-adult-diagnostics-body">
                    <div
                      className="sg-pair-focus-chips"
                      role="group"
                      aria-label="Nhóm âm chuyên sâu dành cho phụ huynh"
                    >
                      {ADULT_DEEP_PAIR_FOCUS_OPTIONS.map(option => (
                        <button
                          key={option.value}
                          type="button"
                          aria-pressed={pairFocus === option.value}
                          data-testid={`game-pair-chip-${option.value}`}
                          className={
                            pairFocus === option.value
                              ? 'sg-pair-chip sg-pair-chip-active'
                              : 'sg-pair-chip'
                          }
                          onClick={() => setPairFocus(option.value)}
                        >
                          <span>{option.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </details>
              </div>
            </details>
          </div>
        </>
      )}

      {errorBanner &&
        (!activeGame ||
          Boolean(machineState) ||
          listeningRoundItems !== null ||
          runnerArcadeItems !== null) && (
          <p role="alert" className="sg-error-banner">
            {errorBanner}
          </p>
        )}

      {!activeGame && (
        <div className="sg-cards-grid sg-games-grid">
          <div data-testid="game-card-G1" className="sg-game-card sg-game-card-g1">
            <div className="sg-card-world-preview sg-card-world-g1" aria-hidden="true">
              <img
                src="/assets/4d/game-g1-sky-4d.png"
                alt=""
                className="sg-card-world-img"
                loading="lazy"
              />
              <svg viewBox="0 0 280 64" fill="none" className="sg-card-world-svg">
                <path
                  d="M42 46 C104 34, 168 22, 224 14"
                  stroke="#fde047"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeDasharray="8 6"
                />
                <polygon
                  points="232,6 236,13 244,15 237,20 236,28 230,22 222,22 228,15"
                  fill="#facc15"
                />
              </svg>
            </div>
            <div className="sg-game-card-body">
              <span className="sg-game-tag-g1 sg-arcade-sticker">
                <PopIcon name="rocket" size={14} />
                <span>TRÒ CHƠI 1 · CẶP ÂM N / L · BẬC 1–3</span>
              </span>
              <h3 className="sg-game-card-title">
                <PopIcon name="star" size={22} />
                <span>{GAME_MESSAGES.game1Title}</span>
              </h3>
              <p>{GAME_MESSAGES.game1Subtitle}</p>
              {renderG1TierSelector(false)}
            </div>
            <div className="sg-g1-btn-row">
              <button
                type="button"
                data-testid="start-game-G1"
                className="sg-start-btn-g1"
                disabled={loadingContent}
                onClick={() => void startGame('G1')}
              >
                <PopIcon name="play" size={18} />
                <span>{loadingContent ? 'Đang mở…' : 'Bắn Sao Băng'}</span>
              </button>
              <button
                type="button"
                data-testid="start-game-G1-runner"
                className="sg-start-btn-g1 sg-start-btn-g1-alt"
                disabled={loadingContent}
                onClick={() => void startNonLaRunnerArcade()}
              >
                <PopIcon name="rocket" size={18} />
                <span>Nói &amp; Nhảy Vượt Cọc</span>
              </button>
            </div>
          </div>

          <div data-testid="game-card-G2" className="sg-game-card sg-game-card-g2">
            <div className="sg-card-world-preview sg-card-world-g2" aria-hidden="true">
              <img
                src="/assets/4d/game-g2-crystal-garden-4d.png"
                alt=""
                className="sg-card-world-img"
                loading="lazy"
              />
              <svg viewBox="0 0 280 64" fill="none" className="sg-card-world-svg">
                <circle
                  cx="144"
                  cy="24"
                  r="10"
                  fill="rgba(251, 207, 232, 0.45)"
                  stroke="#fbcfe8"
                  strokeWidth="2"
                />
                <circle
                  cx="196"
                  cy="36"
                  r="11"
                  fill="rgba(167, 243, 208, 0.45)"
                  stroke="#6ee7b7"
                  strokeWidth="2"
                />
                <circle
                  cx="242"
                  cy="20"
                  r="9"
                  fill="rgba(253, 224, 71, 0.45)"
                  stroke="#fde047"
                  strokeWidth="2"
                />
              </svg>
            </div>
            <div className="sg-game-card-body">
              <span className="sg-game-tag-g2 sg-arcade-sticker">
                <PopIcon name="music" size={14} />
                <span>TRÒ CHƠI 2 · VƯỜN PHA LÊ 6 THANH · BẬC 2–3</span>
              </span>
              <h3 className="sg-game-card-title">
                <PopIcon name="sparkles" size={22} />
                <span>{GAME_MESSAGES.game2Title}</span>
              </h3>
              <p>{GAME_MESSAGES.game2Subtitle}</p>
            </div>
            <button
              type="button"
              data-testid="start-game-G2"
              className="sg-start-btn-g2"
              disabled={loadingContent}
              onClick={() => void startGame('G2')}
            >
              <PopIcon name="play" size={20} />
              <span>{loadingContent ? 'Đang chuẩn bị…' : 'Chơi Vườn Pha Lê Sáu Thanh'}</span>
            </button>
          </div>

          <div data-testid="game-card-G3" className="sg-game-card sg-game-card-g3">
            <div className="sg-card-world-preview sg-card-world-g3" aria-hidden="true">
              <img
                src="/assets/4d/game-g3-story-stage-4d.png"
                alt=""
                className="sg-card-world-img"
                loading="lazy"
              />
              <svg viewBox="0 0 280 64" fill="none" className="sg-card-world-svg">
                <path
                  d="M24 46 Q92 18 164 38 T264 20"
                  stroke="#fbbf24"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                />
                <circle cx="92" cy="26" r="5" fill="#fde047" />
                <circle cx="192" cy="30" r="6" fill="#a7f3d0" />
              </svg>
            </div>
            <div className="sg-game-card-body">
              <span className="sg-game-tag-g3 sg-arcade-sticker">
                <PopIcon name="book" size={14} />
                <span>TRÒ CHƠI 3 · CÂU NGẮN &amp; TRUYỆN KỂ · BẬC 4–5</span>
              </span>
              <h3 className="sg-game-card-title">
                <PopIcon name="chat" size={22} />
                <span>{GAME_MESSAGES.game3Title}</span>
              </h3>
              <p>{GAME_MESSAGES.game3Subtitle}</p>
            </div>
            <button
              type="button"
              data-testid="start-game-G3"
              className="sg-start-btn-g3"
              disabled={loadingContent}
              onClick={() => void startGame('G3')}
            >
              <PopIcon name="play" size={20} />
              <span>{loadingContent ? 'Đang chuẩn bị…' : 'Chơi Truyện Kể Làng Quê'}</span>
            </button>
          </div>

          <div data-testid="game-card-WORD_RAIN" className="sg-game-card sg-game-card-g2">
            <div className="sg-card-world-preview sg-card-world-g2" aria-hidden="true">
              <img
                src="/assets/4d/game-g2-crystal-garden-4d.png"
                alt=""
                className="sg-card-world-img"
                loading="lazy"
              />
              <svg viewBox="0 0 280 64" fill="none" className="sg-card-world-svg">
                <circle
                  cx="128"
                  cy="22"
                  r="9"
                  fill="rgba(167, 243, 208, 0.45)"
                  stroke="#6ee7b7"
                  strokeWidth="2"
                />
                <circle
                  cx="188"
                  cy="34"
                  r="11"
                  fill="rgba(253, 224, 71, 0.45)"
                  stroke="#fde047"
                  strokeWidth="2"
                />
                <circle
                  cx="238"
                  cy="22"
                  r="8"
                  fill="rgba(251, 207, 232, 0.45)"
                  stroke="#fbcfe8"
                  strokeWidth="2"
                />
              </svg>
            </div>
            <div className="sg-game-card-body">
              <span className="sg-game-tag-g2 sg-arcade-sticker">
                <PopIcon name="sparkles" size={14} />
                <span>TRÒ CHƠI 4 · MƯA CHỮ RƠI · ĐỌC ĐÚNG NỞ SAO</span>
              </span>
              <h3 className="sg-game-card-title">
                <PopIcon name="sparkles" size={22} />
                <span>Mưa Chữ Tiếng Việt</span>
              </h3>
              <p>
                Các đám mây từ vựng rơi nhẹ theo 3 mức tốc độ — bé đọc đúng âm đầu, vần cuối và thanh
                điệu trước khi chạm mặt hồ.
              </p>
            </div>
            <Link
              href="/mua-chu"
              data-testid="start-game-WORD_RAIN"
              className="sg-start-btn-g2"
            >
              <PopIcon name="play" size={20} />
              <span>Chơi Mưa Chữ</span>
            </Link>
          </div>

          <div data-testid="game-card-NONLA_JUMP" className="sg-game-card sg-game-card-g1">
            <div className="sg-card-world-preview sg-card-world-g1" aria-hidden="true">
              <img
                src="/assets/4d/game-g1-sky-4d.png"
                alt=""
                className="sg-card-world-img"
                loading="lazy"
              />
              <svg viewBox="0 0 280 64" fill="none" className="sg-card-world-svg">
                <path
                  d="M36 48 Q112 12 184 44 T256 20"
                  stroke="#fde047"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeDasharray="7 6"
                />
                <circle cx="184" cy="24" r="6" fill="#facc15" />
              </svg>
            </div>
            <div className="sg-game-card-body">
              <span className="sg-game-tag-g1 sg-arcade-sticker">
                <PopIcon name="rocket" size={14} />
                <span>TRÒ CHƠI 5 · NHẢY BẰNG GIỌNG NÓI · PHẢN XẠ NHANH</span>
              </span>
              <h3 className="sg-game-card-title">
                <PopIcon name="star" size={22} />
                <span>Nón Lá Vượt Đồng Lúa</span>
              </h3>
              <p>
                Bé cất giọng đọc rõ từ mục tiêu để Nón Lá bật nhảy qua bờ ruộng và thu thập sao khích
                lệ.
              </p>
            </div>
            <Link
              href="/non-la-jump"
              data-testid="start-game-NONLA_JUMP"
              className="sg-start-btn-g1"
            >
              <PopIcon name="rocket" size={18} />
              <span>Chơi Nón Lá Vượt Đồng</span>
            </Link>
          </div>
        </div>
      )}

      {activeGame &&
        loadingContent &&
        !unavailableReason &&
        !machineState &&
        listeningRoundItems === null &&
        runnerArcadeItems === null && (
          <div
            data-testid="game-stage-loading"
            className="sg-unavailable-box"
            role="status"
            aria-live="polite"
          >
            <h3>
              <PopIcon name="sparkles" size={20} />
              <span>Đang chuẩn bị thử thách trò chơi cho bé…</span>
            </h3>
            <p>Chim Chích đang mở bộ thẻ bài tập phù hợp, bé chờ một nhịp nhé.</p>
            <button
              type="button"
              data-testid="game-loading-cancel-btn"
              className="sg-unavailable-btn"
              onClick={cancelPendingGameLoadAndReturnToHub}
            >
              <PopIcon name="arrow-left" size={18} />
              <span>Quay lại Góc trò chơi</span>
            </button>
          </div>
        )}

      {activeGame &&
        !loadingContent &&
        Boolean(errorBanner) &&
        !unavailableReason &&
        !machineState &&
        listeningRoundItems === null &&
        runnerArcadeItems === null && (
          <div
            data-testid="game-stage-load-error"
            className="sg-unavailable-box"
            role="alert"
          >
            <h3>
              <PopIcon name="alert" size={20} />
              <span>Chưa mở được vòng chơi lúc này</span>
            </h3>
            <p>{errorBanner}</p>
            <div className="sg-complete-actions">
              <button
                type="button"
                data-testid="game-stage-retry-btn"
                className="sg-btn-play-again"
                onClick={() => {
                  const lastAttempt = lastStartAttemptRef.current;
                  void startGame(
                    lastAttempt?.gameType ?? activeGame,
                    lastAttempt?.overrideLnTier
                  );
                }}
              >
                <PopIcon name="refresh" size={18} />
                <span>Thử lại</span>
              </button>
              <button
                type="button"
                data-testid="game-stage-back-hub-btn"
                className="sg-btn-back-hub"
                onClick={cancelPendingGameLoadAndReturnToHub}
              >
                <PopIcon name="arrow-left" size={18} />
                <span>Quay lại Góc trò chơi</span>
              </button>
            </div>
          </div>
        )}

      {activeGame && unavailableReason && (
        <div data-testid="game-unavailable-notice" className="sg-unavailable-box">
          <h3>
            <PopIcon name="alert" size={20} />
            <span>Chưa đủ bài tập đã duyệt cho trò chơi</span>
          </h3>
          <p>{unavailableReason}</p>
          <button
            type="button"
            className="sg-unavailable-btn"
            onClick={() => {
              setActiveGame(null);
              setListeningRoundItems(null);
              setUnavailableReason(null);
            }}
          >
            <PopIcon name="arrow-left" size={18} />
            <span>Quay lại Góc trò chơi</span>
          </button>
        </div>
      )}

      {activeGame === 'G1' && runnerArcadeItems !== null && (
        <NonLaRunnerArcade
          apiUrl={apiUrl}
          authToken={token}
          childId={childId}
          consentActive={consentActive}
          allowAdultTrial={!childId}
          learnerProfile={learnerProfile}
          pairFocus={pairFocus}
          focusPhonemePairs={focusPhonemePairs}
          items={runnerArcadeItems}
          reducedMotion={reducedMotion}
          embeddedInChildHub
          onSwitchToListeningL0={() => {
            setRunnerArcadeItems(null);
            void startGame('G1', 'L0_DISCRIMINATION');
          }}
          onFinishSession={telemetry => {
            void submitRunnerArcadeSession(telemetry);
            setRunnerArcadeItems(null);
            setActiveGame(null);
          }}
          onExit={telemetry => {
            void submitRunnerArcadeSession(telemetry);
            setRunnerArcadeItems(null);
            setActiveGame(null);
          }}
        />
      )}

      {activeGame === 'G1' && listeningRoundItems !== null && (
        <LnListeningRound
          apiUrl={apiUrl}
          items={listeningRoundItems}
          reducedMotion={reducedMotion}
          sessionSaved={sessionSaved}
          sessionSaveError={sessionSaveError}
          tierSelectorSlot={renderG1TierSelector(true)}
          onCompleteRound={result => {
            setLastL0Completion(result);
            void submitListeningRoundSession(result);
          }}
          onAdvanceToSpeaking={() => {
            void startGame('G1', 'L2_MINIMAL_PAIR');
          }}
          onExit={handleEarlyExit}
          onRetrySave={() => {
            if (lastL0Completion) {
              void submitListeningRoundSession(lastL0Completion);
            }
          }}
        />
      )}

      {activeGame && machineState && (
        <SpeechGameStage
          activeGame={activeGame}
          machineState={machineState}
          reducedMotion={reducedMotion}
          childAgeBand={childAgeBand}
          apiUrl={apiUrl}
          sessionSaved={sessionSaved}
          sessionSaveError={sessionSaveError}
          undoRemainingMs={undoRemainingMs}
          detectorEvent={detectorEvent}
          currentDbLevel={currentDbLevel}
          voiceTelemetry={voiceTelemetry}
          voiceInterim={voiceInterim}
          voiceAnalyzing={voiceAnalyzing}
          lastRecordedBlobUrl={lastRecordedBlobUrl}
          lastVoiceResult={lastVoiceResult}
          celebrationSeq={celebrationSeq}
          foilDriftSeq={foilDriftSeq}
          lnSessionStats={lnSessionStats}
          tierSelectorSlot={activeGame === 'G1' ? renderG1TierSelector(true) : undefined}
          onOpenRunnerArcade={
            activeGame === 'G1' ? () => void startNonLaRunnerArcade() : undefined
          }
          onTogglePause={() => {
            if (machineState.phase !== 'PAUSED') {
              stopAudioAndMetering();
              voiceRecorderRef.current?.setPaused(true);
            } else {
              voiceRecorderRef.current?.setPaused(false);
            }
            setMachineState(prev =>
              prev
                ? reduceGameTurn(prev, {
                    type: prev.phase === 'PAUSED' ? 'RESUME' : 'PAUSE',
                    nowMs: Date.now(),
                  })
                : prev
            );
          }}
          onEarlyExit={handleEarlyExit}
          onPlayAgain={() => void startGame(activeGame)}
          onBackToHub={() => {
            stopAudioAndMetering();
            disposeVoiceRecorder();
            setActiveGame(null);
            setListeningRoundItems(null);
            setMachineState(null);
            selectedStoryBranchOwnerRef.current = null;
            setSelectedStoryBranchText(null);
          }}
          onSelectStoryBranch={branchTargetText => {
            const curExId =
              machineState.targets[machineState.currentTargetIndex]?.exerciseId ?? null;
            selectedStoryBranchOwnerRef.current =
              branchTargetText && curExId ? curExId : null;
            setSelectedStoryBranchText(branchTargetText && curExId ? branchTargetText : null);
            setVoiceInterim(null);
          }}
          onRetrySaveSession={() => void submitGameSession(machineState)}
          onAdultDecision={handleAdultDecision}
          onUndo={handleUndo}
          onReplayPrompt={handleReplayPrompt}
          onReplaySlowPrompt={handleReplaySlowPrompt}
          onSwitchToListeningTier={() => void startGame('G1', 'L0_DISCRIMINATION')}
          onSendVoiceNow={handleSendVoiceNow}
          onPlayRecordedChildVoice={handlePlayRecordedChildVoice}
          onMuteMicForPlayback={ms => {
            stopChildReplayAudio();
            voiceRecorderRef.current?.muteForMs(ms);
            detectorRef.current?.muteUntil(Date.now() + ms);
          }}
          onReleaseMicPlaybackMute={tailMs => {
            const safeTail = tailMs ?? POST_PLAYBACK_MUTE_MS;
            voiceRecorderRef.current?.releasePlaybackMute(safeTail);
            detectorRef.current?.muteUntil(Date.now() + safeTail);
          }}
        />
      )}
    </section>
  );
}
