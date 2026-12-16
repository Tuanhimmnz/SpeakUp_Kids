import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppState,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import {
  AudioModule,
  RecordingPresets,
  createAudioPlayer,
  setAudioModeAsync,
  useAudioRecorder,
  type AudioPlayer,
} from 'expo-audio';
import * as Crypto from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import {
  ADULT_HOLD_MS,
  GAME_MESSAGES,
  GameContentResponse,
  GameVoiceTurnResponse,
  POST_PLAYBACK_MUTE_MS,
  SpeechActivityDetector,
  createGameTurnMachine,
  mapErrorCodeToVietnameseMessage,
  reduceGameTurn,
  sanitizeObservedTranscriptForCompanion,
  type AdultGameDecisionValue,
  type GameModeValue,
  type GameSummaryResponseType,
  type GameTargetItem,
  type GameTypeValue,
  type GameVoiceTurnResponseType,
} from '@speakup/contracts';
import { API_BASE, removeRecording } from '../api';
import { sharedMobilePendingTurnQueue } from '../daily-path-mobile';
import { hasMobileMessage, message as mobileMessage, resolveMobileErrorMessageVi } from '../messages';
import {
  applyMobileAudioPlayerRate,
  bindDefaultExpoFileSystemCache,
  isOfflineCatalogFallbackEligibleError,
  resolveMobileGamePromptPlaybackRate,
  sharedMobileOfflineCatalogCache,
} from '../offline-catalog-cache';
import {
  MOBILE_PHONOLOGICAL_PAIR_CHIPS,
  MOBILE_STAGE_CHIPS,
  matchMobileSpokenStoryBranch,
  normalizeMobileStoryBranchMatchText,
  resolveMobileAssetUrl,
  resolveMobileEffectiveStoryBranches,
  type ExercisePairFilter,
  type ExerciseStageFilter,
  type Gateway,
  type MobileStoryBranchChoice,
} from '../practice';
import { isSafeRecordingUri } from '../recording-uri';
import { tokens } from '../theme/tokens';
import {
  MOBILE_GAME_V31_TITLES,
  buildMobileGameSessionSavePayload,
  buildMobileSpeechGameDailyTurnPayload,
  buildMobileThreePartSyllableFeedback,
  computeMobilePromptFallbackMs,
  createMobileGameSessionKey,
  dispatchSoloDetectorFrame,
  formatMobileAdultGameSummaryLines,
  formatMobileGameSyllableStatus,
  formatMobileVoiceAiOutcomeCheer,
  isMobileMeteringSupported,
  mapMobileGameOutcomeToDailyTurn,
  shouldDisableMobileAdultDecisionButtons,
  shouldHideMobileGameTargetText,
  type MobileGameSessionSavePayload,
  type MobileThreePartSyllableFeedback,
} from './speech-games-logic';
import { MOBILE_AA_COLORS, MascotBanner, ParentGatePrompt } from './ui-kit';

export {
  MOBILE_GAME_V31_TITLES,
  buildMobileGameSessionSavePayload,
  buildMobileSpeechGameDailyTurnPayload,
  buildMobileThreePartSyllableFeedback,
  mapMobileGameOutcomeToDailyTurn,
  computeMobilePromptFallbackMs,
  createMobileGameSessionKey,
  dispatchSoloDetectorFrame,
  formatMobileAdultGameSummaryLines,
  formatMobileGameSyllableStatus,
  formatMobileVoiceAiOutcomeCheer,
  isMobileMeteringSupported,
  matchMobileSpokenStoryBranch,
  normalizeMobileStoryBranchMatchText,
  resolveMobileEffectiveStoryBranches,
  shouldDisableMobileAdultDecisionButtons,
  shouldHideMobileGameTargetText,
  type MobileGameSessionSavePayload,
  type MobileStoryBranchChoice,
  type MobileThreePartSyllableFeedback,
};

const CAT_BUNDLED_ASSET = require('../../assets/cat.png');

try {
  bindDefaultExpoFileSystemCache({
    File,
    cacheDirectory: Paths.cache,
  });
} catch {
  // Non-native test environments fall back automatically to in-memory storage
}

function safeDeleteLocalMeteringFile(uri: string | null | undefined): void {
  if (!uri) return;
  try {
    removeRecording(uri);
    return;
  } catch {
    try {
      const f = new File(uri);
      if (isSafeRecordingUri(Paths.cache.uri, f.uri) && f.exists) {
        f.delete();
      }
    } catch {
      // Ignore cleanup race when temp file was already deleted by OS
    }
  }
}

function MobileAdultHoldButton({
  label,
  sublabel,
  testID,
  disabled,
  accentColor,
  onHoldComplete,
}: {
  label: string;
  sublabel: string;
  testID: string;
  disabled: boolean;
  accentColor: string;
  onHoldComplete: (holdDurationMs: number) => void;
}) {
  const [holding, setHolding] = useState(false);
  const startMsRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const completedRef = useRef(false);

  const clearHold = useCallback(() => {
    if (timerRef.current !== null) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    startMsRef.current = null;
    setHolding(false);
  }, []);

  useEffect(() => () => clearHold(), [clearHold]);

  const beginHold = () => {
    if (disabled) return;
    clearHold();
    completedRef.current = false;
    const start = Date.now();
    startMsRef.current = start;
    setHolding(true);
    timerRef.current = setInterval(() => {
      if (startMsRef.current === null) return;
      const elapsed = Date.now() - startMsRef.current;
      if (elapsed >= ADULT_HOLD_MS && !completedRef.current) {
        completedRef.current = true;
        clearHold();
        onHoldComplete(elapsed);
      }
    }, 30);
  };

  const endHold = () => {
    if (startMsRef.current !== null && !completedRef.current) {
      const elapsed = Date.now() - startMsRef.current;
      clearHold();
      if (!disabled && elapsed >= ADULT_HOLD_MS) {
        completedRef.current = true;
        onHoldComplete(elapsed);
        return;
      }
    }
    clearHold();
  };

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={`${label} — ${sublabel}`}
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPressIn={beginHold}
      onPressOut={endHold}
      style={{
        minHeight: 52,
        paddingVertical: 10,
        paddingHorizontal: 14,
        borderRadius: tokens.radius.md,
        borderWidth: 1.5,
        borderColor: accentColor,
        backgroundColor: holding ? accentColor : tokens.hsl(tokens.themes.adultLight.surface),
        opacity: disabled ? 0.45 : 1,
        justifyContent: 'center',
        alignItems: 'center',
        flexGrow: 1,
      }}
    >
      <Text
        style={{
          fontFamily: tokens.typography.fonts.ui,
          fontWeight: '700',
          color: holding ? '#FFFFFF' : tokens.hsl(tokens.themes.adultLight.text),
        }}
      >
        {label}
      </Text>
      <Text
        style={{
          fontFamily: tokens.typography.fonts.ui,
          fontSize: 12,
          color: holding ? '#FFFFFF' : tokens.hsl(tokens.themes.adultLight.textMuted),
        }}
      >
        {holding ? 'Đang giữ…' : sublabel}
      </Text>
    </Pressable>
  );
}

export interface MobileSpeechGamesHubProps {
  targetsG1: GameTargetItem[];
  targetsG2: GameTargetItem[];
  targetsG3?: GameTargetItem[];
  unavailableReasonG1?: string | null;
  unavailableReasonG2?: string | null;
  unavailableReasonG3?: string | null;
  selectedStage?: string | null;
  api?: Gateway;
  childId?: string;
  childDataEpoch?: number;
  childNickname?: string;
  childAgeBand?: string;
  apiBaseUrl?: string;
  meteringSupported?: boolean;
  reducedMotion?: boolean;
  allowCloseOption?: boolean;
  adultUnlocked?: boolean;
  onSaveSession?: (payload: MobileGameSessionSavePayload) => Promise<void> | void;
  onActiveGameChange?: (active: boolean) => void;
  style?: StyleProp<ViewStyle>;
}

export function MobileSpeechGamesHub({
  targetsG1,
  targetsG2,
  targetsG3 = [],
  unavailableReasonG1,
  unavailableReasonG2,
  unavailableReasonG3,
  selectedStage = null,
  api,
  childId,
  childDataEpoch,
  childNickname,
  childAgeBand,
  apiBaseUrl,
  meteringSupported = true,
  reducedMotion = false,
  allowCloseOption = true,
  adultUnlocked = false,
  onSaveSession,
  onActiveGameChange,
  style,
}: MobileSpeechGamesHubProps) {
  const [mode, setMode] = useState<GameModeValue>('VOICE_AI_LIVE');
  const [adultGateVerified, setAdultGateVerified] = useState(true);
  const [pendingGateTarget, setPendingGateTarget] = useState<
    | { kind: 'MODE'; nextMode: GameModeValue }
    | { kind: 'EXIT' }
    | null
  >(null);
  const [activeGame, setActiveGame] = useState<GameTypeValue | null>(null);
  const [machineState, setMachineState] = useState<ReturnType<typeof createGameTurnMachine> | null>(
    null,
  );
  const [detectorEvent, setDetectorEvent] = useState<string>('IDLE');
  const [currentDbLevel, setCurrentDbLevel] = useState<number>(-60);
  const [undoRemainingMs, setUndoRemainingMs] = useState<number>(0);
  const [sessionSaved, setSessionSaved] = useState<boolean>(false);
  const [sessionSaveError, setSessionSaveError] = useState<boolean>(false);
  const [failedImageKey, setFailedImageKey] = useState<string | null>(null);
  const [voiceRecording, setVoiceRecording] = useState<boolean>(false);
  const [voiceAnalyzing, setVoiceAnalyzing] = useState<boolean>(false);
  const [voiceTurnNotice, setVoiceTurnNotice] = useState<string>('');
  const [lastVoiceTurn, setLastVoiceTurn] = useState<{
    exerciseId: string;
    response: GameVoiceTurnResponseType;
  } | null>(null);
  const [replaySeq, setReplaySeq] = useState<number>(0);
  const [isSlowPromptPlaying, setIsSlowPromptPlaying] = useState<boolean>(false);
  const [selectedBranchByKey, setSelectedBranchByKey] = useState<Record<string, string>>({});

  const machineStateRef = useRef(machineState);
  useEffect(() => {
    machineStateRef.current = machineState;
  }, [machineState]);

  const activeGameRef = useRef(activeGame);
  useEffect(() => {
    activeGameRef.current = activeGame;
    onActiveGameChange?.(activeGame !== null);
  }, [activeGame, onActiveGameChange]);

  const clientKeyRef = useRef<string>('');
  const postedKeysRef = useRef<Set<string>>(new Set());
  const inFlightKeysRef = useRef<Set<string>>(new Set());
  const detectorRef = useRef<SpeechActivityDetector | null>(null);
  const playerRef = useRef<AudioPlayer | null>(null);
  const meteringActiveRef = useRef<boolean>(false);
  const meteringStartedAtRef = useRef<number>(0);
  const meteringStopChainRef = useRef<Promise<void>>(Promise.resolve());
  const voiceAbortRef = useRef<AbortController | null>(null);
  const voiceSubmittingRef = useRef<boolean>(false);
  const voiceTurnSeqRef = useRef<number>(0);
  const slowReplayOverrideRef = useRef<boolean>(false);
  const unmountedRef = useRef<boolean>(false);

  const soloRecorder = useAudioRecorder({
    ...RecordingPresets.HIGH_QUALITY,
    numberOfChannels: 1,
    sampleRate: 16000,
    bitRate: 64000,
    isMeteringEnabled: true,
    directory: 'cache',
  });

  const effectiveMode: GameModeValue =
    mode === 'SOLO_EFFORT' && !meteringSupported ? 'ADULT_CONFIRM' : mode;

  const stopPromptPlayer = useCallback(() => {
    if (playerRef.current) {
      try {
        playerRef.current.pause();
      } catch {}
      try {
        playerRef.current.remove();
      } catch {}
      playerRef.current = null;
    }
  }, []);

  const stopSoloMetering = useCallback((): Promise<void> => {
    meteringActiveRef.current = false;
    meteringStartedAtRef.current = 0;
    const next = meteringStopChainRef.current.then(async () => {
      let pendingUri: string | null | undefined;
      try {
        const status = soloRecorder.getStatus();
        pendingUri = soloRecorder.uri ?? status.url;
        if (status.isRecording || status.canRecord) {
          await soloRecorder.stop();
        }
      } catch {
        // Recorder already stopped
      }
      const lastUri = soloRecorder.uri ?? soloRecorder.getStatus().url ?? pendingUri;
      safeDeleteLocalMeteringFile(lastUri);
      if (!unmountedRef.current) {
        setVoiceRecording(false);
      }
      try {
        await setAudioModeAsync({ allowsRecording: false });
      } catch {}
    });
    meteringStopChainRef.current = next.catch(() => undefined);
    return meteringStopChainRef.current;
  }, [soloRecorder]);

  const stopAllMedia = useCallback(() => {
    voiceTurnSeqRef.current += 1;
    voiceAbortRef.current?.abort();
    voiceAbortRef.current = null;
    voiceSubmittingRef.current = false;
    slowReplayOverrideRef.current = false;
    if (!unmountedRef.current) {
      setVoiceRecording(false);
      setVoiceAnalyzing(false);
      setIsSlowPromptPlaying(false);
    }
    stopPromptPlayer();
    void stopSoloMetering();
  }, [stopPromptPlayer, stopSoloMetering]);

  const requestPromptReplay = useCallback(
    (slow: boolean) => {
      const snap = machineStateRef.current;
      if (!snap || snap.phase === 'PAUSED' || voiceSubmittingRef.current) {
        return;
      }
      stopAllMedia();
      slowReplayOverrideRef.current = slow;
      if (!unmountedRef.current) {
        setIsSlowPromptPlaying(slow);
        setReplaySeq(prev => prev + 1);
      }
      setMachineState(prev =>
        prev && prev.phase !== 'PAUSED'
          ? reduceGameTurn(prev, {
              type: 'REPLAY_PROMPT_REQUESTED',
              nowMs: Date.now(),
            })
          : prev,
      );
    },
    [stopAllMedia],
  );

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      stopAllMedia();
    };
  }, [stopAllMedia]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', nextState => {
      if (nextState !== 'active') {
        stopAllMedia();
        setAdultGateVerified(false);
        setPendingGateTarget(null);
        setMachineState(prev =>
          prev && prev.phase !== 'SESSION_COMPLETE'
            ? reduceGameTurn(prev, { type: 'PAUSE', nowMs: Date.now() })
            : prev,
        );
      } else if (api && childId) {
        void sharedMobilePendingTurnQueue
          .flush({
            api,
            childId,
            dataEpoch: childDataEpoch,
            force: true,
          })
          .catch(() => undefined);
      }
    });
    return () => sub.remove();
  }, [api, childDataEpoch, childId, stopAllMedia]);

  const persistSession = useCallback(
    async (finalState: ReturnType<typeof createGameTurnMachine>, explicitKey?: string) => {
      const sessionKey = explicitKey || clientKeyRef.current;
      if (
        !onSaveSession ||
        !sessionKey ||
        postedKeysRef.current.has(sessionKey) ||
        inFlightKeysRef.current.has(sessionKey)
      ) {
        return;
      }
      inFlightKeysRef.current.add(sessionKey);
      const payload = buildMobileGameSessionSavePayload(sessionKey, finalState, selectedStage);
      await Promise.resolve();
      if (clientKeyRef.current === sessionKey) {
        setSessionSaveError(false);
      }
      try {
        await onSaveSession(payload);
        if (api && childId) {
          await sharedMobilePendingTurnQueue
            .flush({
              api,
              childId,
              dataEpoch: childDataEpoch,
              force: true,
            })
            .catch(() => undefined);
        }
        postedKeysRef.current.add(sessionKey);
        if (clientKeyRef.current === sessionKey) {
          setSessionSaved(true);
          setSessionSaveError(false);
        }
      } catch {
        if (clientKeyRef.current === sessionKey) {
          setSessionSaveError(true);
        }
      } finally {
        inFlightKeysRef.current.delete(sessionKey);
      }
    },
    [api, childDataEpoch, childId, onSaveSession, selectedStage],
  );

  useEffect(() => {
    if (machineState?.phase !== 'SESSION_COMPLETE') return;
    stopAllMedia();
    const timer = setTimeout(() => {
      void persistSession(machineState);
    }, 0);
    return () => clearTimeout(timer);
  }, [machineState, persistSession, stopAllMedia]);

  const submitVoiceAiTurn = useCallback(async () => {
    if (voiceSubmittingRef.current) return;
    const snap = machineStateRef.current;
    const game = activeGameRef.current;
    const target = snap?.targets[snap.currentTargetIndex];
    if (!snap || snap.mode !== 'VOICE_AI_LIVE' || snap.phase !== 'WAIT_SPEECH' || !target || !game) {
      return;
    }
    const myTurnSeq = ++voiceTurnSeqRef.current;
    const recStartedMs = meteringStartedAtRef.current;
    const turnTargetIndex = snap.currentTargetIndex;
    const turnTryIndex = snap.tryIndex;
    voiceSubmittingRef.current = true;
    meteringActiveRef.current = false;
    meteringStartedAtRef.current = 0;
    if (!unmountedRef.current) {
      setVoiceRecording(false);
      setVoiceAnalyzing(true);
      setVoiceTurnNotice('');
    }

    let recordedUri: string | null | undefined = null;
    const sessionSnapshotKey = clientKeyRef.current;
    const ctrl = new AbortController();
    voiceAbortRef.current?.abort();
    voiceAbortRef.current = ctrl;

    try {
      const status = soloRecorder.getStatus();
      if (status.isRecording || status.canRecord) {
        await soloRecorder.stop();
      }
      recordedUri = soloRecorder.uri ?? soloRecorder.getStatus().url ?? null;
      await setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);

      if (ctrl.signal.aborted || unmountedRef.current || clientKeyRef.current !== sessionSnapshotKey) {
        return;
      }

      if (!recordedUri || !api || !childId) {
        if (!unmountedRef.current) {
          setVoiceTurnNotice('Micro chưa thu kịp lời nói — bé bấm thử nói lại cùng Chích nhé!');
        }
        return;
      }

      const raw = await api.request(
        `/children/${childId}/game-voice-turn?exerciseId=${encodeURIComponent(target.exerciseId)}&game=${encodeURIComponent(game)}`,
        'POST',
        { recordingUri: recordedUri },
        undefined,
        ctrl.signal,
      );

      if (ctrl.signal.aborted || unmountedRef.current || clientKeyRef.current !== sessionSnapshotKey) {
        return;
      }

      const parsed = GameVoiceTurnResponse.parse(raw);
      if (game === 'G3') {
        const candidateBranches = resolveMobileEffectiveStoryBranches(target, selectedStage, false);
        const matchedBranch = matchMobileSpokenStoryBranch(
          candidateBranches,
          parsed.sanitizedTranscript,
          parsed.rawTranscript,
        );
        if (matchedBranch) {
          const branchKey = `${target.exerciseId}:${turnTargetIndex}`;
          setSelectedBranchByKey(prev => ({ ...prev, [branchKey]: matchedBranch.id }));
        }
      }
      const elapsedTurnSec =
        recStartedMs > 0
          ? Math.min(30, Math.max(1, Math.round((Date.now() - recStartedMs) / 1000)))
          : 8;
      const dailyTurnPayload = buildMobileSpeechGameDailyTurnPayload({
        sessionKey: sessionSnapshotKey,
        targetIndex: turnTargetIndex,
        tryIndex: turnTryIndex,
        exerciseId: target.exerciseId,
        targetText: target.targetText,
        outcome: parsed.outcome,
        focusVerdict: parsed.focusVerdict ?? null,
        detectedConfusionPair: parsed.detectedConfusionPair,
        durationSeconds: elapsedTurnSec,
      });
      void sharedMobilePendingTurnQueue
        .submitOrEnqueue({
          api,
          childId,
          dataEpoch: childDataEpoch,
          payload: dailyTurnPayload,
        })
        .catch(() => undefined);
      setLastVoiceTurn({
        exerciseId: target.exerciseId,
        response: parsed,
      });
      setMachineState(prev =>
        prev
          ? reduceGameTurn(prev, {
              type: 'VOICE_AI_RESULT',
              outcome: parsed.outcome,
              transcript: sanitizeObservedTranscriptForCompanion(parsed.sanitizedTranscript),
              articulatoryTip: parsed.articulatoryTip,
              starsDelta: parsed.starsDelta,
              nowMs: Date.now(),
            })
          : prev,
      );
    } catch (err) {
      if (!ctrl.signal.aborted && !unmountedRef.current && clientKeyRef.current === sessionSnapshotKey) {
        const code = err instanceof Error ? err.message : 'NETWORK_UNAVAILABLE';
        setVoiceTurnNotice(
          hasMobileMessage(code)
            ? mobileMessage(code)
            : resolveMobileErrorMessageVi(code) || mapErrorCodeToVietnameseMessage(code),
        );
      }
    } finally {
      safeDeleteLocalMeteringFile(recordedUri);
      if (voiceTurnSeqRef.current === myTurnSeq) {
        safeDeleteLocalMeteringFile(soloRecorder.uri ?? soloRecorder.getStatus().url);
        if (voiceAbortRef.current === ctrl) {
          voiceAbortRef.current = null;
        }
        voiceSubmittingRef.current = false;
        if (!unmountedRef.current) {
          setVoiceAnalyzing(false);
        }
      }
    }
  }, [api, childDataEpoch, childId, soloRecorder]);

  const startVoiceAiRecording = useCallback(async () => {
    if (voiceSubmittingRef.current || meteringActiveRef.current) return;
    const snap = machineStateRef.current;
    if (!snap || snap.mode !== 'VOICE_AI_LIVE' || snap.phase !== 'WAIT_SPEECH') return;
    try {
      await meteringStopChainRef.current;
      if (unmountedRef.current || machineStateRef.current?.phase !== 'WAIT_SPEECH') return;
      const perm = await AudioModule.getRecordingPermissionsAsync();
      const granted =
        perm.granted || (await AudioModule.requestRecordingPermissionsAsync()).granted;
      if (unmountedRef.current || machineStateRef.current?.phase !== 'WAIT_SPEECH') return;
      if (!granted) {
        setMode('ADULT_CONFIRM');
        setMachineState(prev =>
          prev ? reduceGameTurn(prev, { type: 'MIC_UNAVAILABLE', nowMs: Date.now() }) : prev,
        );
        return;
      }
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
        shouldPlayInBackground: false,
        interruptionMode: 'doNotMix',
      });
      if (unmountedRef.current || machineStateRef.current?.phase !== 'WAIT_SPEECH') {
        await stopSoloMetering();
        return;
      }
      await soloRecorder.prepareToRecordAsync();
      if (unmountedRef.current || machineStateRef.current?.phase !== 'WAIT_SPEECH') {
        await stopSoloMetering();
        return;
      }
      soloRecorder.record();
      meteringActiveRef.current = true;
      meteringStartedAtRef.current = Date.now();
      setVoiceTurnNotice('');
      setVoiceRecording(true);
    } catch {
      void stopSoloMetering();
      if (unmountedRef.current) return;
      setMode('ADULT_CONFIRM');
      setMachineState(prev =>
        prev ? reduceGameTurn(prev, { type: 'MIC_UNAVAILABLE', nowMs: Date.now() }) : prev,
      );
    }
  }, [soloRecorder, stopSoloMetering]);

  const listenPhase = machineState?.phase;
  const listenTargetIndex = machineState?.currentTargetIndex;
  const listenSilencePromptCount = machineState?.silencePromptCount;
  const listenTryIndex = machineState?.tryIndex;
  const listenTarget =
    listenPhase === 'LISTEN_PROMPT' && typeof listenTargetIndex === 'number'
      ? machineState?.targets[listenTargetIndex]
      : undefined;
  const listenContentUnit = listenTarget?.contentUnit;
  const listenModelAudio = listenTarget?.modelAudio;
  const listenModelAudioDurationMs = listenTarget?.modelAudioDurationMs;

  useEffect(() => {
    if (listenPhase !== 'LISTEN_PROMPT' || !listenContentUnit) return;

    const useSlowOverride = slowReplayOverrideRef.current;
    slowReplayOverrideRef.current = false;
    const promptRate = resolveMobileGamePromptPlaybackRate({
      childAgeBand,
      slowReplayOverride: useSlowOverride,
    });
    setIsSlowPromptPlaying(useSlowOverride);

    const now = Date.now();
    const initialEstimateMs = listenModelAudioDurationMs ?? 1500;
    const scaledEstimateMs = Math.ceil(initialEstimateMs / promptRate);
    if (!detectorRef.current) {
      detectorRef.current = new SpeechActivityDetector({
        contentUnit: listenContentUnit,
        modelAudioDurationMs: scaledEstimateMs,
        startTimeMs: now,
      });
    } else {
      detectorRef.current.resetForNewTarget(listenContentUnit, scaledEstimateMs, now);
    }
    detectorRef.current.muteUntil(now + scaledEstimateMs + POST_PLAYBACK_MUTE_MS);

    let cancelled = false;
    let finished = false;
    let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
    const clearFallback = () => {
      if (fallbackTimer !== null) {
        clearTimeout(fallbackTimer);
        fallbackTimer = null;
      }
    };

    stopPromptPlayer();
    const resolvedAudioUrl = resolveMobileAssetUrl(
      listenModelAudio,
      apiBaseUrl ?? API_BASE,
      Platform.OS,
    );

    const finishPrompt = () => {
      if (cancelled || finished) return;
      finished = true;
      clearFallback();
      stopPromptPlayer();
      if (!unmountedRef.current) {
        setIsSlowPromptPlaying(false);
      }
      const endedMs = Date.now();
      detectorRef.current?.muteUntil(endedMs + POST_PLAYBACK_MUTE_MS);
      setMachineState(prev =>
        prev && prev.phase === 'LISTEN_PROMPT'
          ? reduceGameTurn(prev, { type: 'PROMPT_AUDIO_ENDED', nowMs: endedMs })
          : prev,
      );
    };

    const scheduleFallback = (delayMs: number) => {
      clearFallback();
      fallbackTimer = setTimeout(() => {
        if (cancelled || finished) return;
        const activePlayer = playerRef.current;
        if (
          activePlayer &&
          activePlayer.playing &&
          Number.isFinite(activePlayer.duration) &&
          activePlayer.duration > 0 &&
          activePlayer.currentTime < activePlayer.duration
        ) {
          const remainingMs = Math.max(
            200,
            Math.ceil(((activePlayer.duration - activePlayer.currentTime) / promptRate) * 1000) +
              400,
          );
          scheduleFallback(remainingMs);
          return;
        }
        finishPrompt();
      }, delayMs);
    };

    if (!resolvedAudioUrl) {
      scheduleFallback(500);
      return () => {
        cancelled = true;
        clearFallback();
      };
    }

    scheduleFallback(computeMobilePromptFallbackMs(null, scaledEstimateMs));

    let sub: { remove(): void } | null = null;
    try {
      const player = createAudioPlayer({ uri: resolvedAudioUrl }, { updateInterval: 100 });
      playerRef.current = player;
      applyMobileAudioPlayerRate(player, promptRate);
      try {
        player.setPlaybackRate(promptRate, 'high');
      } catch {}
      sub = player.addListener('playbackStatusUpdate', status => {
        if (cancelled || finished) return;
        if (status.error) {
          clearFallback();
          finished = true;
          stopPromptPlayer();
          if (!unmountedRef.current) {
            setIsSlowPromptPlaying(false);
          }
          setMachineState(prev =>
            prev ? reduceGameTurn(prev, { type: 'PROMPT_AUDIO_ERROR', nowMs: Date.now() }) : prev,
          );
          return;
        }
        if (status.duration > 0 && Number.isFinite(status.duration)) {
          const scaledDurationSec = status.duration / promptRate;
          const actualMs = Math.ceil(scaledDurationSec * 1000);
          const metaNow = Date.now();
          detectorRef.current?.muteUntil(metaNow + actualMs + POST_PLAYBACK_MUTE_MS);
          scheduleFallback(computeMobilePromptFallbackMs(scaledDurationSec, scaledEstimateMs));
        }
        if (status.didJustFinish) {
          finishPrompt();
        }
      });
      void meteringStopChainRef.current
        .catch(() => undefined)
        .then(() =>
          setAudioModeAsync({
            allowsRecording: false,
            playsInSilentMode: true,
            shouldPlayInBackground: false,
          }),
        )
        .then(() => {
          if (!cancelled && !finished && playerRef.current === player) {
            player.play();
            applyMobileAudioPlayerRate(player, promptRate);
            try {
              player.setPlaybackRate(promptRate, 'high');
            } catch {}
          }
        })
        .catch(() => {
          if (!cancelled && !finished) {
            scheduleFallback(500);
          }
        });
    } catch {
      clearFallback();
      fallbackTimer = setTimeout(() => {
        if (!cancelled && !finished) {
          finished = true;
          if (!unmountedRef.current) {
            setIsSlowPromptPlaying(false);
          }
          setMachineState(prev =>
            prev ? reduceGameTurn(prev, { type: 'PROMPT_AUDIO_ERROR', nowMs: Date.now() }) : prev,
          );
        }
      }, 0);
    }

    return () => {
      cancelled = true;
      clearFallback();
      sub?.remove();
      stopPromptPlayer();
    };
  }, [
    apiBaseUrl,
    childAgeBand,
    listenContentUnit,
    listenModelAudio,
    listenModelAudioDurationMs,
    listenPhase,
    listenSilencePromptCount,
    listenTargetIndex,
    listenTryIndex,
    replaySeq,
    stopPromptPlayer,
  ]);

  const currentMode = machineState?.mode;
  const currentPhase = machineState?.phase;
  const currentTargetIdx = machineState?.currentTargetIndex;
  const currentTryIdx = machineState?.tryIndex;

  useEffect(() => {
    if (!currentPhase || currentPhase === 'SESSION_COMPLETE' || currentPhase === 'PAUSED') {
      if (!voiceSubmittingRef.current) {
        void stopSoloMetering();
      }
      return;
    }

    let active = true;
    let voiceAutoStartTimer: ReturnType<typeof setTimeout> | null = null;

    if (currentMode === 'VOICE_AI_LIVE' && currentPhase === 'WAIT_SPEECH') {
      voiceAutoStartTimer = setTimeout(() => {
        if (active) {
          void startVoiceAiRecording();
        }
      }, 0);
    } else if (currentMode === 'SOLO_EFFORT' && currentPhase === 'WAIT_SPEECH') {
      void (async () => {
        try {
          await meteringStopChainRef.current;
          if (!active) return;
          const perm = await AudioModule.getRecordingPermissionsAsync();
          const granted =
            perm.granted || (await AudioModule.requestRecordingPermissionsAsync()).granted;
          if (!active) return;
          if (!granted) {
            setMachineState(prev =>
              prev ? reduceGameTurn(prev, { type: 'MIC_UNAVAILABLE', nowMs: Date.now() }) : prev,
            );
            return;
          }
          await setAudioModeAsync({
            allowsRecording: true,
            playsInSilentMode: true,
            shouldPlayInBackground: false,
            interruptionMode: 'doNotMix',
          });
          if (!active) return;
          await soloRecorder.prepareToRecordAsync();
          if (!active) {
            await stopSoloMetering();
            return;
          }
          soloRecorder.record();
          meteringActiveRef.current = true;
          meteringStartedAtRef.current = Date.now();
        } catch {
          void stopSoloMetering();
          if (!active) return;
          setMachineState(prev =>
            prev ? reduceGameTurn(prev, { type: 'MIC_UNAVAILABLE', nowMs: Date.now() }) : prev,
          );
        }
      })();
    } else if (!voiceSubmittingRef.current) {
      void stopSoloMetering();
    }

    const interval = setInterval(() => {
      const now = Date.now();
      const snap = machineStateRef.current;
      const nextUndoMs = snap?.undoSnapshot ? Math.max(0, snap.undoSnapshot.expiresAtMs - now) : 0;
      setMachineState(prev => {
        if (!prev) return prev;
        const ticked = reduceGameTurn(prev, { type: 'TICK', nowMs: now });
        if (
          ticked.phase === prev.phase &&
          ticked.currentTargetIndex === prev.currentTargetIndex &&
          Boolean(ticked.undoSnapshot) === Boolean(prev.undoSnapshot) &&
          ticked.completed === prev.completed
        ) {
          return prev;
        }
        return ticked;
      });
      setUndoRemainingMs(prevMs =>
        Math.ceil(prevMs / 250) === Math.ceil(nextUndoMs / 250) ? prevMs : nextUndoMs,
      );

      if (
        currentMode === 'VOICE_AI_LIVE' &&
        currentPhase === 'WAIT_SPEECH' &&
        meteringActiveRef.current &&
        !voiceSubmittingRef.current
      ) {
        const status = soloRecorder.getStatus();
        if (isMobileMeteringSupported(status) && typeof status.metering === 'number') {
          const nextMetering = status.metering;
          setCurrentDbLevel(prevDb => (Math.abs(prevDb - nextMetering) >= 2 ? nextMetering : prevDb));
          if (detectorRef.current) {
            const frame = detectorRef.current.pushFrame(now, nextMetering);
            setDetectorEvent(prevEvt => (prevEvt === frame.event ? prevEvt : frame.event));
            if (frame.event === 'VALID_SPEECH') {
              void submitVoiceAiTurn();
              return;
            }
          }
        }
        if (
          meteringStartedAtRef.current > 0 &&
          now - meteringStartedAtRef.current >= 9000
        ) {
          void submitVoiceAiTurn();
        }
      } else if (
        currentMode === 'SOLO_EFFORT' &&
        currentPhase === 'WAIT_SPEECH' &&
        meteringActiveRef.current &&
        detectorRef.current
      ) {
        const status = soloRecorder.getStatus();
        if (isMobileMeteringSupported(status) && typeof status.metering === 'number') {
          const nextMetering = status.metering;
          setCurrentDbLevel(prevDb => (Math.abs(prevDb - nextMetering) >= 2 ? nextMetering : prevDb));
          const frame = detectorRef.current.pushFrame(now, nextMetering);
          setDetectorEvent(prevEvt => (prevEvt === frame.event ? prevEvt : frame.event));
          if (
            frame.event === 'VALID_SPEECH' ||
            frame.event === 'TOO_SHORT' ||
            frame.event === 'TOO_LONG' ||
            frame.event === 'REPLAY_PROMPT' ||
            frame.event === 'SILENCE_SKIP'
          ) {
            setMachineState(prev =>
              prev ? dispatchSoloDetectorFrame(prev, frame.event, now) : prev,
            );
          }
        } else if (
          meteringStartedAtRef.current > 0 &&
          now - meteringStartedAtRef.current >= 1200
        ) {
          meteringActiveRef.current = false;
          void stopSoloMetering();
          setMachineState(prev =>
            prev ? reduceGameTurn(prev, { type: 'MIC_UNAVAILABLE', nowMs: now }) : prev,
          );
        }
      }
    }, 60);

    return () => {
      active = false;
      if (voiceAutoStartTimer !== null) {
        clearTimeout(voiceAutoStartTimer);
      }
      clearInterval(interval);
      if ((currentMode === 'SOLO_EFFORT' || currentMode === 'VOICE_AI_LIVE') && !voiceSubmittingRef.current) {
        void stopSoloMetering();
      }
    };
  }, [
    currentMode,
    currentPhase,
    currentTargetIdx,
    currentTryIdx,
    soloRecorder,
    startVoiceAiRecording,
    stopSoloMetering,
    submitVoiceAiTurn,
  ]);

  const startMobileGame = (gameType: GameTypeValue) => {
    stopAllMedia();
    setSessionSaved(false);
    setSessionSaveError(false);
    setVoiceTurnNotice('');
    setLastVoiceTurn(null);
    setSelectedBranchByKey({});
    clientKeyRef.current = createMobileGameSessionKey(Crypto);

    const pool =
      gameType === 'G2' ? targetsG2 : gameType === 'G3' ? targetsG3 : targetsG1;
    setActiveGame(gameType);
    if (pool.length < 5) {
      setMachineState(null);
      return;
    }
    const now = Date.now();
    const normalizedTargets = pool.map(item => ({
      ...item,
      modelAudioDurationMs: item.modelAudioDurationMs ?? 1500,
    }));
    detectorRef.current = new SpeechActivityDetector({
      contentUnit: normalizedTargets[0]?.contentUnit ?? 'WORD',
      modelAudioDurationMs: normalizedTargets[0]?.modelAudioDurationMs ?? 1500,
      startTimeMs: now,
    });
    detectorRef.current.muteUntil(now + 1500 + POST_PLAYBACK_MUTE_MS);
    setMachineState(
      createGameTurnMachine({
        gameType,
        mode: effectiveMode,
        targets: normalizedTargets,
        nowMs: now,
        allowCloseOption,
      }),
    );
  };

  const confirmAdultHold = (decision: AdultGameDecisionValue, holdDurationMs: number) => {
    setMachineState(prev =>
      prev
        ? reduceGameTurn(prev, {
            type: 'ADULT_CONFIRM_HOLD',
            decision,
            holdDurationMs: Math.max(ADULT_HOLD_MS, holdDurationMs),
            nowMs: Date.now(),
          })
        : prev,
    );
  };

  const handleEarlyExitConfirmed = () => {
    stopAllMedia();
    if (machineState && machineState.phase !== 'SESSION_COMPLETE') {
      const exitingKey = clientKeyRef.current;
      const exited = reduceGameTurn(machineState, { type: 'EARLY_EXIT', nowMs: Date.now() });
      setMachineState(exited);
      void persistSession(exited, exitingKey);
    }
    setActiveGame(null);
    setMachineState(null);
  };

  const currentTarget = machineState?.targets[machineState.currentTargetIndex];
  const targetImageKey = `${activeGame ?? 'NONE'}:${machineState?.currentTargetIndex ?? -1}:${currentTarget?.promptImage ?? ''}`;
  const imageLoadFailed = failedImageKey === targetImageKey;
  const resolvedPromptImageUrl = resolveMobileAssetUrl(
    currentTarget?.promptImage,
    apiBaseUrl ?? API_BASE,
    Platform.OS,
  );
  const isSvgOnNative =
    Platform.OS !== 'web' && Boolean(resolvedPromptImageUrl?.toLowerCase().endsWith('.svg'));
  const canRenderGamePromptImage =
    currentTarget?.promptImage === '/cat.svg' ||
    Boolean(resolvedPromptImageUrl && !isSvgOnNative && !imageLoadFailed);
  const hideTargetText = shouldHideMobileGameTargetText(
    childAgeBand,
    canRenderGamePromptImage ? currentTarget?.promptImage : null,
  );
  const adultButtonsDisabled = machineState
    ? shouldDisableMobileAdultDecisionButtons(machineState.phase)
    : true;

  const unavailableReason =
    activeGame === 'G2'
      ? (unavailableReasonG2 ?? GAME_MESSAGES.unavailableDefaultReason)
      : activeGame === 'G3'
        ? (unavailableReasonG3 ?? GAME_MESSAGES.unavailableDefaultReason)
        : (unavailableReasonG1 ?? GAME_MESSAGES.unavailableDefaultReason);

  const currentVoiceResponse =
    currentTarget && lastVoiceTurn?.exerciseId === currentTarget.exerciseId
      ? lastVoiceTurn.response
      : null;
  const threePartFeedback = buildMobileThreePartSyllableFeedback(
    currentVoiceResponse?.pronunciationScore ?? null,
    { hideTargetText },
  );
  const g3StoryBranches =
    activeGame === 'G3' && currentTarget
      ? resolveMobileEffectiveStoryBranches(currentTarget, selectedStage, hideTargetText)
      : [];
  const currentBranchStateKey =
    currentTarget && machineState
      ? `${currentTarget.exerciseId}:${machineState.currentTargetIndex}`
      : '';
  const spokenMatchedStoryBranch =
    activeGame === 'G3' && g3StoryBranches.length >= 2 && currentVoiceResponse
      ? matchMobileSpokenStoryBranch(
          g3StoryBranches,
          currentVoiceResponse.sanitizedTranscript,
          currentVoiceResponse.rawTranscript,
        )
      : null;
  const manualSelectedBranchId = currentBranchStateKey
    ? selectedBranchByKey[currentBranchStateKey]
    : undefined;
  const activeStoryBranch =
    g3StoryBranches.find(branch => branch.id === manualSelectedBranchId) ??
    spokenMatchedStoryBranch ??
    null;

  return (
    <View
      testID="mobile.game.hub"
      style={[
        {
          padding: tokens.spacing[4],
          borderRadius: tokens.radius.xl,
          backgroundColor: tokens.hsl(tokens.themes.child.surface),
          borderWidth: 1,
          borderColor: tokens.hsl(tokens.themes.child.border),
          gap: tokens.spacing[3],
        },
        style,
      ]}
    >
      <View>
        <Text
          style={{
            fontFamily: tokens.typography.fonts.ui,
            fontSize: 14,
            letterSpacing: 0.8,
            color: tokens.hsl(tokens.themes.child.textMuted),
          }}
        >
          GÓC TRÒ CHƠI GIỌNG NÓI · KHÍCH LỆ NỖ LỰC
        </Text>
        <Text
          maxFontSizeMultiplier={tokens.typography.maxFontScale.child}
          style={{
            fontFamily: tokens.typography.fonts.ui,
            fontSize: tokens.typography.child.title.fontSize,
            color: tokens.hsl(tokens.themes.child.text),
            fontWeight: '700',
            marginTop: 4,
          }}
        >
          {GAME_MESSAGES.hubTitle} {childNickname ? `cùng ${childNickname}` : ''}
        </Text>
        <Text
          style={{
            fontFamily: tokens.typography.fonts.ui,
            fontSize: tokens.typography.child.body.fontSize,
            color: tokens.hsl(tokens.themes.child.textMuted),
            marginTop: 4,
          }}
        >
          {GAME_MESSAGES.hubSubtitle}
        </Text>
      </View>

      {!activeGame && (
        <View
          testID="mobile.game.modeSelector"
          style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}
        >
          <Pressable
            testID="mobile.game.mode.VOICE_AI_LIVE"
            accessibilityRole="button"
            accessibilityState={{ selected: effectiveMode === 'VOICE_AI_LIVE' }}
            onPress={() => {
              setMode('VOICE_AI_LIVE');
            }}
            style={{
              minHeight: 48,
              paddingHorizontal: 14,
              justifyContent: 'center',
              borderRadius: tokens.radius.md,
              backgroundColor:
                effectiveMode === 'VOICE_AI_LIVE'
                  ? '#B43413'
                  : tokens.hsl(tokens.themes.child.surfaceRaised),
            }}
          >
            <Text
              style={{
                fontWeight: '700',
                color:
                  effectiveMode === 'VOICE_AI_LIVE'
                    ? '#FFFFFF'
                    : tokens.hsl(tokens.themes.child.text),
              }}
            >
              {GAME_MESSAGES.modeVoiceAiLabel}
            </Text>
          </Pressable>

          <Pressable
            testID="mobile.game.mode.ADULT_CONFIRM"
            accessibilityRole="button"
            accessibilityState={{ selected: effectiveMode === 'ADULT_CONFIRM' }}
            onPress={() => {
              if (effectiveMode !== 'ADULT_CONFIRM') {
                if (adultGateVerified) {
                  setMode('ADULT_CONFIRM');
                } else {
                  setPendingGateTarget({ kind: 'MODE', nextMode: 'ADULT_CONFIRM' });
                }
              }
            }}
            style={{
              minHeight: 48,
              paddingHorizontal: 14,
              justifyContent: 'center',
              borderRadius: tokens.radius.md,
              backgroundColor:
                effectiveMode === 'ADULT_CONFIRM'
                  ? MOBILE_AA_COLORS.brandSkySolid
                  : tokens.hsl(tokens.themes.child.surfaceRaised),
            }}
          >
            <Text
              style={{
                fontWeight: '700',
                color:
                  effectiveMode === 'ADULT_CONFIRM'
                    ? '#FFFFFF'
                    : tokens.hsl(tokens.themes.child.text),
              }}
            >
              {GAME_MESSAGES.modeAdultLabel}
            </Text>
          </Pressable>

          {meteringSupported && (
            <Pressable
              testID="mobile.game.mode.SOLO_EFFORT"
              accessibilityRole="button"
              accessibilityState={{ selected: effectiveMode === 'SOLO_EFFORT' }}
              onPress={() => {
                if (effectiveMode !== 'SOLO_EFFORT') {
                  setMode('SOLO_EFFORT');
                }
              }}
              style={{
                minHeight: 48,
                paddingHorizontal: 14,
                justifyContent: 'center',
                borderRadius: tokens.radius.md,
                backgroundColor:
                  effectiveMode === 'SOLO_EFFORT'
                    ? MOBILE_AA_COLORS.brandTealSolid
                    : tokens.hsl(tokens.themes.child.surfaceRaised),
              }}
            >
              <Text
                style={{
                  fontWeight: '700',
                  color:
                    effectiveMode === 'SOLO_EFFORT'
                      ? '#FFFFFF'
                      : tokens.hsl(tokens.themes.child.text),
                }}
              >
                {GAME_MESSAGES.modeSoloLabel}
              </Text>
            </Pressable>
          )}
        </View>
      )}

      <Modal
        transparent
        visible={pendingGateTarget !== null}
        animationType="fade"
        onRequestClose={() => setPendingGateTarget(null)}
      >
        <View
          accessibilityViewIsModal
          style={{
            flex: 1,
            backgroundColor: 'rgba(15, 23, 42, 0.52)',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          {pendingGateTarget && (
            <ParentGatePrompt
              onVerified={() => {
                setAdultGateVerified(true);
                const targetAction = pendingGateTarget;
                setPendingGateTarget(null);
                if (targetAction.kind === 'MODE') {
                  setMode(targetAction.nextMode);
                  setMachineState(prev =>
                    prev
                      ? reduceGameTurn(prev, {
                          type: 'SWITCH_MODE',
                          mode: targetAction.nextMode,
                          nowMs: Date.now(),
                        })
                      : prev,
                  );
                } else if (targetAction.kind === 'EXIT') {
                  handleEarlyExitConfirmed();
                }
              }}
              onCancel={() => setPendingGateTarget(null)}
            />
          )}
        </View>
      </Modal>

      {!activeGame && !pendingGateTarget && (
        <View style={{ gap: 12 }}>
          <Pressable
            testID="mobile.game.card.G1"
            accessibilityRole="button"
            onPress={() => startMobileGame('G1')}
            style={{
              minHeight: 96,
              padding: 16,
              borderRadius: tokens.radius.lg,
              backgroundColor: '#1E1B4B',
            }}
          >
            <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 20 }}>
              {MOBILE_GAME_V31_TITLES.G1}
            </Text>
            <Text style={{ color: '#E2E8F0', marginTop: 4 }}>{GAME_MESSAGES.game1Subtitle}</Text>
          </Pressable>

          <Pressable
            testID="mobile.game.card.G2"
            accessibilityRole="button"
            onPress={() => startMobileGame('G2')}
            style={{
              minHeight: 96,
              padding: 16,
              borderRadius: tokens.radius.lg,
              backgroundColor: '#064E3B',
            }}
          >
            <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 20 }}>
              {MOBILE_GAME_V31_TITLES.G2}
            </Text>
            <Text style={{ color: '#ECFDF5', marginTop: 4 }}>{GAME_MESSAGES.game2Subtitle}</Text>
          </Pressable>

          <Pressable
            testID="mobile.game.card.G3"
            accessibilityRole="button"
            onPress={() => startMobileGame('G3')}
            style={{
              minHeight: 96,
              padding: 16,
              borderRadius: tokens.radius.lg,
              backgroundColor: '#3B0764',
            }}
          >
            <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 20 }}>
              {MOBILE_GAME_V31_TITLES.G3}
            </Text>
            <Text style={{ color: '#F3E8FF', marginTop: 4 }}>{GAME_MESSAGES.game3Subtitle}</Text>
          </Pressable>
        </View>
      )}

      {activeGame && !machineState && (
        <View testID="mobile.game.unavailable" style={{ padding: 14, gap: 10 }}>
          <Text style={{ fontWeight: '700', fontSize: 17 }}>
            Chưa đủ bài tập đã duyệt cho trò chơi
          </Text>
          <Text>{unavailableReason}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => setActiveGame(null)}
            style={{
              minHeight: 48,
              borderRadius: tokens.radius.md,
              backgroundColor: '#177875',
              justifyContent: 'center',
              alignItems: 'center',
              paddingHorizontal: 16,
            }}
          >
            <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Quay lại Góc trò chơi</Text>
          </Pressable>
        </View>
      )}

      {activeGame && machineState && (
        <View
          testID={`mobile.game.stage.${activeGame}`}
          accessibilityHint={reducedMotion ? 'reduced-motion' : 'standard-motion'}
          style={{ gap: 12 }}
        >
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 8,
            }}
          >
            <Text style={{ fontWeight: '700', color: tokens.hsl(tokens.themes.child.text) }}>
              Sao thưởng: {machineState.starsEarned} · Thử thách{' '}
              {Math.min(machineState.currentTargetIndex + 1, machineState.targets.length)}/
              {machineState.targets.length}
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {machineState.phase !== 'SESSION_COMPLETE' && (
                <Pressable
                  testID="mobile.game.pauseToggle"
                  accessibilityRole="button"
                  onPress={() => {
                    if (machineState.phase !== 'PAUSED') {
                      stopAllMedia();
                    }
                    setMachineState(prev =>
                      prev
                        ? reduceGameTurn(prev, {
                            type: prev.phase === 'PAUSED' ? 'RESUME' : 'PAUSE',
                            nowMs: Date.now(),
                          })
                        : prev,
                    );
                  }}
                  style={{
                    minHeight: 48,
                    paddingHorizontal: 12,
                    borderRadius: tokens.radius.md,
                    backgroundColor: tokens.hsl(tokens.themes.child.surfaceRaised),
                    borderWidth: 1,
                    borderColor: tokens.hsl(tokens.themes.child.border),
                    justifyContent: 'center',
                  }}
                >
                  <Text style={{ fontWeight: '700' }}>
                    {machineState.phase === 'PAUSED' ? 'Tiếp tục' : 'Tạm dừng'}
                  </Text>
                </Pressable>
              )}
              <Pressable
                testID="mobile.game.exitBtn"
                accessibilityRole="button"
                onPress={() => {
                  if (
                    machineState.phase === 'SESSION_COMPLETE' ||
                    machineState.mode === 'VOICE_AI_LIVE' ||
                    adultGateVerified
                  ) {
                    handleEarlyExitConfirmed();
                  } else {
                    stopAllMedia();
                    setMachineState(prev =>
                      prev && prev.phase !== 'PAUSED' && prev.phase !== 'SESSION_COMPLETE'
                        ? reduceGameTurn(prev, { type: 'PAUSE', nowMs: Date.now() })
                        : prev,
                    );
                    setPendingGateTarget({ kind: 'EXIT' });
                  }
                }}
                style={{
                  minHeight: 48,
                  paddingHorizontal: 12,
                  borderRadius: tokens.radius.md,
                  backgroundColor: tokens.hsl(tokens.themes.child.surfaceRaised),
                  borderWidth: 1,
                  borderColor: tokens.hsl(tokens.themes.child.border),
                  justifyContent: 'center',
                }}
              >
                <Text style={{ fontWeight: '700' }}>Thoát góc chơi</Text>
              </Pressable>
            </View>
          </View>

          <MascotBanner
            state={
              machineState.phase === 'SESSION_COMPLETE'
                ? 'happy'
                : machineState.phase === 'PAUSED'
                  ? 'sleepy'
                  : machineState.phase === 'WAIT_SPEECH'
                    ? 'listening'
                    : 'hello'
            }
            customMessage={machineState.lastBannerMessage}
          />

          {machineState.phase === 'SESSION_COMPLETE' ? (
            <View
              testID="mobile.game.sessionComplete"
              style={{
                padding: 18,
                borderRadius: tokens.radius.lg,
                backgroundColor: tokens.hsl(tokens.themes.child.surfaceRaised),
                borderWidth: 1,
                borderColor: tokens.hsl(tokens.themes.child.border),
                gap: 10,
                alignItems: 'center',
              }}
            >
              <Text style={{ fontSize: 22, fontWeight: '800', textAlign: 'center' }}>
                {GAME_MESSAGES.sessionCompleteTitle}
              </Text>
              <Text style={{ textAlign: 'center' }}>{GAME_MESSAGES.sessionCompleteBody}</Text>
              <Text style={{ fontWeight: '700', fontSize: 17 }}>
                {machineState.starsEarned} ngôi sao khích lệ · {machineState.targetsSeen} lượt thử
                thách đã khám phá cùng Chích
              </Text>
              {machineState.mode === 'VOICE_AI_LIVE' && (
                <Text testID="mobile.game.voiceAiSummaryCount" style={{ fontWeight: '700', fontSize: 18, color: '#177875' }}>
                  Lượt phát âm tỏa sáng:{' '}
                  {(machineState.aiExactCount ?? 0) + (machineState.aiCloseCount ?? 0)}
                </Text>
              )}
              {sessionSaved && (
                <Text testID="mobile.game.sessionSaved" style={{ color: '#166534' }}>
                  Đã lưu kết quả lượt chơi vào nhật ký của bé.
                </Text>
              )}
              {!sessionSaved && sessionSaveError && (
                <View style={{ gap: 8, width: '100%' }}>
                  <Text accessibilityRole="alert" style={{ color: '#9A3412', textAlign: 'center' }}>
                    Chưa lưu được nhật ký lượt chơi do mạng chậm. Người lớn có thể bấm lưu lại.
                  </Text>
                  <Pressable
                    testID="mobile.game.retrySaveBtn"
                    accessibilityRole="button"
                    onPress={() => void persistSession(machineState)}
                    style={{
                      minHeight: 48,
                      borderRadius: tokens.radius.md,
                      backgroundColor: '#177875',
                      justifyContent: 'center',
                      alignItems: 'center',
                      paddingHorizontal: 16,
                    }}
                  >
                    <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>
                      Lưu lại kết quả lượt chơi
                    </Text>
                  </Pressable>
                </View>
              )}
              <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap', marginTop: 4 }}>
                <Pressable
                  testID="mobile.game.playAgainBtn"
                  accessibilityRole="button"
                  onPress={() => startMobileGame(activeGame)}
                  style={{
                    minHeight: 52,
                    paddingHorizontal: 16,
                    borderRadius: tokens.radius.md,
                    backgroundColor: '#0369A1',
                    justifyContent: 'center',
                    alignItems: 'center',
                  }}
                >
                  <Text style={{ fontWeight: '800', color: '#FFFFFF' }}>Chơi thêm lượt mới</Text>
                </Pressable>
                <Pressable
                  testID="mobile.game.backToHubBtn"
                  accessibilityRole="button"
                  onPress={() => {
                    setActiveGame(null);
                    setMachineState(null);
                  }}
                  style={{
                    minHeight: 52,
                    paddingHorizontal: 16,
                    borderRadius: tokens.radius.md,
                    borderWidth: 1,
                    borderColor: tokens.hsl(tokens.themes.child.border),
                    justifyContent: 'center',
                    alignItems: 'center',
                  }}
                >
                  <Text style={{ fontWeight: '700', color: tokens.hsl(tokens.themes.child.text) }}>
                    Về danh sách trò chơi
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : (
            currentTarget && (
              <View style={{ gap: 12 }}>
                {machineState.mode === 'ADULT_CONFIRM' && (
                  <View
                    testID="mobile.game.adultDock"
                    style={{
                      padding: 12,
                      borderRadius: tokens.radius.lg,
                      backgroundColor: tokens.hsl(tokens.themes.adultLight.surfaceRaised),
                      borderWidth: 1,
                      borderColor: tokens.hsl(tokens.themes.adultLight.border),
                      gap: 10,
                    }}
                  >
                    <Text style={{ fontSize: 16, lineHeight: 24, color: tokens.hsl(tokens.themes.adultLight.text) }}>
                      Người lớn đồng hành: Giữ nút 0,6 giây để xác nhận lượt đọc của bé
                      {hideTargetText ? ` · Từ mục tiêu: “${currentTarget.targetText}”` : ''}
                    </Text>
                    <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                      <MobileAdultHoldButton
                        label="Đạt"
                        sublabel="Giữ 0,6 giây"
                        testID="mobile.game.btn.EXACT"
                        disabled={adultButtonsDisabled}
                        accentColor={MOBILE_AA_COLORS.brandTealSolid}
                        onHoldComplete={ms => confirmAdultHold('EXACT', ms)}
                      />
                      {machineState.allowCloseOption && (
                        <MobileAdultHoldButton
                          label="Gần đạt"
                          sublabel="Giữ 0,6 giây"
                          testID="mobile.game.btn.CLOSE"
                          disabled={adultButtonsDisabled}
                          accentColor={MOBILE_AA_COLORS.brandSkySolid}
                          onHoldComplete={ms => confirmAdultHold('CLOSE', ms)}
                        />
                      )}
                      <MobileAdultHoldButton
                        label="Nói lại nhé"
                        sublabel="Giữ 0,6 giây"
                        testID="mobile.game.btn.RETRY"
                        disabled={adultButtonsDisabled}
                        accentColor="#9A3412"
                        onHoldComplete={ms => confirmAdultHold('RETRY', ms)}
                      />
                    </View>
                    {Boolean(machineState.undoSnapshot) && undoRemainingMs > 0 && (
                      <Pressable
                        testID="mobile.game.btn.UNDO"
                        accessibilityRole="button"
                        onPress={() =>
                          setMachineState(prev =>
                            prev
                              ? reduceGameTurn(prev, {
                                  type: 'UNDO_ADULT_DECISION',
                                  nowMs: Date.now(),
                                })
                              : prev,
                          )
                        }
                        style={{
                          minHeight: 48,
                          borderRadius: tokens.radius.md,
                          borderWidth: 1,
                          borderColor: tokens.hsl(tokens.themes.adultLight.border),
                          justifyContent: 'center',
                          alignItems: 'center',
                        }}
                      >
                        <Text style={{ fontWeight: '700' }}>
                          Hoàn tác lựa chọn vừa rồi ({Math.ceil(undoRemainingMs / 1000)} giây)
                        </Text>
                      </Pressable>
                    )}
                  </View>
                )}

                {(activeGame === 'G3' || Boolean(currentTarget.dialoguePrompt)) && !hideTargetText && (
                  <View
                    testID="mobile.game.g3DialogueBubble"
                    style={{
                      padding: 14,
                      borderRadius: tokens.radius.lg,
                      backgroundColor: '#F3E8FF',
                      borderWidth: 1,
                      borderColor: '#C084FC',
                      gap: 4,
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '800', color: '#581C87' }}>
                      TÌNH HUỐNG HỘI THOẠI CÙNG CHIM CHÍCH
                    </Text>
                    <Text style={{ fontSize: 16, fontWeight: '700', color: '#3B0764' }}>
                      {currentTarget.dialoguePrompt && currentTarget.dialoguePrompt.trim().length > 0
                        ? `“${currentTarget.dialoguePrompt.trim()}”`
                        : `Chủ đề ${currentTarget.topic}: Con hãy nói trọn câu cùng Chim Chích để mở cổng thần kỳ nhé!`}
                    </Text>
                  </View>
                )}

                <View
                  testID="mobile.game.targetCard"
                  style={{
                    padding: 18,
                    borderRadius: tokens.radius.lg,
                    backgroundColor: tokens.hsl(tokens.themes.child.surfaceRaised),
                    borderWidth: 1,
                    borderColor: tokens.hsl(tokens.themes.child.border),
                    alignItems: 'center',
                    gap: 12,
                  }}
                >
                  <Text style={{ fontSize: 13, color: tokens.hsl(tokens.themes.child.textMuted) }}>
                    {MOBILE_GAME_V31_TITLES[activeGame].toLocaleUpperCase('vi-VN')} · Lần thử{' '}
                    {machineState.tryIndex}/3
                  </Text>

                  {currentTarget.promptImage && (
                    currentTarget.promptImage === '/cat.svg' ? (
                      <Image
                        source={CAT_BUNDLED_ASSET}
                        accessibilityLabel="Hình minh họa cho từ đang chơi"
                        resizeMode="contain"
                        style={{ width: 160, height: 120 }}
                      />
                    ) : resolvedPromptImageUrl && !isSvgOnNative && !imageLoadFailed ? (
                      <Image
                        source={{ uri: resolvedPromptImageUrl }}
                        accessibilityLabel="Hình minh họa cho từ đang chơi"
                        resizeMode="contain"
                        onError={() => setFailedImageKey(targetImageKey)}
                        style={{ width: 160, height: 120 }}
                      />
                    ) : (
                      <View
                        accessibilityLabel="Hình minh họa trò chơi"
                        style={{
                          width: 160,
                          height: 110,
                          borderRadius: tokens.radius.lg,
                          backgroundColor: '#FEF3C7',
                          justifyContent: 'center',
                          alignItems: 'center',
                        }}
                      >
                        <Text style={{ fontSize: 14, fontWeight: '700' }}>Tranh minh họa</Text>
                      </View>
                    )
                  )}

                  {!hideTargetText && (
                    <Text
                      testID="mobile.game.targetText"
                      maxFontSizeMultiplier={tokens.typography.maxFontScale.child}
                      style={{
                        fontSize: 30,
                        fontWeight: '800',
                        color: tokens.hsl(tokens.themes.child.text),
                        textAlign: 'center',
                      }}
                    >
                      {currentTarget.targetText}
                    </Text>
                  )}

                  {!hideTargetText && currentTarget.minimalPairText && (
                    <View
                      testID="mobile.game.minimalPairPill"
                      style={{
                        paddingVertical: 6,
                        paddingHorizontal: 12,
                        borderRadius: tokens.radius.pill,
                        backgroundColor: '#E0F2FE',
                      }}
                    >
                      <Text style={{ fontWeight: '700', color: '#0369A1' }}>
                        Đối lập tối thiểu: {currentTarget.minimalPairText}
                      </Text>
                    </View>
                  )}

                  {activeGame === 'G3' && !hideTargetText && (
                    <View
                      testID="mobile.game.g3KaraokeStrip"
                      style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center' }}
                    >
                      {(activeStoryBranch?.targetText ?? currentTarget.targetText)
                        .trim()
                        .split(/\s+/)
                        .filter(Boolean)
                        .map((syllable, idx) => {
                          const aligned = currentVoiceResponse?.syllables[idx];
                          return (
                            <View
                              key={`${idx}-${syllable}`}
                              style={{
                                paddingVertical: 6,
                                paddingHorizontal: 10,
                                borderRadius: tokens.radius.md,
                                borderWidth: 1,
                                borderColor:
                                  aligned?.status === 'EXACT'
                                    ? '#166534'
                                    : tokens.hsl(tokens.themes.child.border),
                                backgroundColor:
                                  aligned?.status === 'EXACT' ? '#DCFCE7' : '#FFFFFF',
                                alignItems: 'center',
                              }}
                            >
                              <Text style={{ fontWeight: '800', color: '#1E293B' }}>
                                {syllable}
                              </Text>
                              {aligned && (
                                <Text style={{ fontSize: 11, color: '#177875' }}>
                                  {formatMobileGameSyllableStatus(aligned.status)}
                                </Text>
                              )}
                            </View>
                          );
                        })}
                    </View>
                  )}

                  {activeGame === 'G3' && g3StoryBranches.length >= 2 && (
                    <View
                      testID="mobile.g3.branchChoices"
                      style={{ alignSelf: 'stretch', gap: 8 }}
                    >
                      <Text
                        style={{
                          fontSize: 13,
                          fontWeight: '800',
                          color: '#115E59',
                          textAlign: 'center',
                        }}
                      >
                        Chọn nhánh chuyện để kể tiếp:
                      </Text>
                      {g3StoryBranches.map((branch, idx) => {
                        const isSelected = activeStoryBranch?.id === branch.id;
                        const branchDisabled = machineState.phase === 'PAUSED';
                        return (
                          <Pressable
                            key={branch.id}
                            testID={'mobile.g3.branchChoice.' + idx}
                            accessibilityRole="button"
                            accessibilityLabel={`${branch.label}: ${branch.targetText}`}
                            accessibilityState={{
                              selected: isSelected,
                              disabled: branchDisabled,
                            }}
                            disabled={branchDisabled}
                            onPress={() => {
                              if (!currentBranchStateKey) return;
                              setSelectedBranchByKey(prev => ({
                                ...prev,
                                [currentBranchStateKey]: branch.id,
                              }));
                            }}
                            style={{
                              minHeight: 52,
                              paddingVertical: 10,
                              paddingHorizontal: 14,
                              borderRadius: tokens.radius.lg,
                              borderWidth: 1.5,
                              borderColor: isSelected
                                ? MOBILE_AA_COLORS.brandTealSolid
                                : tokens.hsl(tokens.themes.child.border),
                              backgroundColor: isSelected ? '#CCFBF1' : '#FFFFFF',
                              opacity: branchDisabled ? 0.5 : 1,
                              justifyContent: 'center',
                            }}
                          >
                            <View testID={'mobile.g3.branchCard.' + branch.id} style={{ gap: 2 }}>
                              <Text
                                style={{
                                  fontWeight: '800',
                                  fontSize: 14,
                                  color: isSelected
                                    ? '#115E59'
                                    : tokens.hsl(tokens.themes.child.text),
                                }}
                              >
                                {branch.label}
                              </Text>
                              <Text
                                style={{
                                  fontWeight: '700',
                                  fontSize: 16,
                                  color: tokens.hsl(tokens.themes.child.text),
                                }}
                              >
                                “{branch.targetText}”
                              </Text>
                            </View>
                          </Pressable>
                        );
                      })}
                      {activeStoryBranch && (
                        <View
                          testID="mobile.g3.branchOutcome"
                          style={{
                            padding: 12,
                            borderRadius: tokens.radius.md,
                            backgroundColor: '#FEF3C7',
                            borderWidth: 1,
                            borderColor: '#F59E0B',
                          }}
                        >
                          <Text style={{ fontWeight: '700', color: '#78350F' }}>
                            {activeStoryBranch.outcomeText}
                          </Text>
                        </View>
                      )}
                    </View>
                  )}

                  {machineState.lastEffect !== 'NONE' && (
                    <Text
                      testID="mobile.game.lastEffect"
                      style={{ fontWeight: '700', color: '#177875' }}
                    >
                      {machineState.lastEffect === 'ACTION_MAIN'
                        ? activeGame === 'G1'
                          ? 'Chích đội Nón Lá bay vút qua sao băng!'
                          : activeGame === 'G2'
                            ? 'Trọn chùm pha lê thanh điệu lung linh!'
                            : 'Mở khóa cảnh truyện thần kỳ!'
                        : machineState.lastEffect === 'ACTION_ENCOURAGE'
                          ? 'Tia khích lệ lấp lánh!'
                          : machineState.lastEffect === 'ACTION_NEUTRAL_SKIP'
                            ? 'Mình chuyển sang từ mới nhẹ nhàng nhé!'
                            : 'Ngôi sao nỗ lực!'}
                    </Text>
                  )}

                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
                    <Pressable
                      testID="mobile.game.replayBtn"
                      accessibilityRole="button"
                      accessibilityState={{
                        disabled: machineState.phase === 'PAUSED' || voiceAnalyzing,
                      }}
                      disabled={machineState.phase === 'PAUSED' || voiceAnalyzing}
                      onPress={() => requestPromptReplay(false)}
                      style={{
                        minHeight: 56,
                        paddingHorizontal: 18,
                        borderRadius: tokens.radius.lg,
                        backgroundColor: '#0369A1',
                        opacity: machineState.phase === 'PAUSED' || voiceAnalyzing ? 0.5 : 1,
                        justifyContent: 'center',
                        alignItems: 'center',
                        flexGrow: 1,
                      }}
                    >
                      <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 17 }}>
                        Nghe lại từ mẫu
                      </Text>
                    </Pressable>
                    <Pressable
                      testID="mobile.game.slowReplayBtn"
                      accessibilityRole="button"
                      accessibilityLabel="Nghe chậm 0,78×"
                      accessibilityState={{
                        disabled: machineState.phase === 'PAUSED' || voiceAnalyzing,
                        selected: isSlowPromptPlaying && machineState.phase === 'LISTEN_PROMPT',
                      }}
                      disabled={machineState.phase === 'PAUSED' || voiceAnalyzing}
                      onPress={() => requestPromptReplay(true)}
                      style={{
                        minHeight: 52,
                        paddingHorizontal: 16,
                        borderRadius: tokens.radius.lg,
                        borderWidth: 1.5,
                        borderColor: MOBILE_AA_COLORS.brandTealSolid,
                        backgroundColor:
                          isSlowPromptPlaying && machineState.phase === 'LISTEN_PROMPT'
                            ? MOBILE_AA_COLORS.brandTealSolid
                            : '#FFFFFF',
                        opacity: machineState.phase === 'PAUSED' || voiceAnalyzing ? 0.5 : 1,
                        justifyContent: 'center',
                        alignItems: 'center',
                        flexGrow: 1,
                      }}
                    >
                      <Text
                        style={{
                          color:
                            isSlowPromptPlaying && machineState.phase === 'LISTEN_PROMPT'
                              ? '#FFFFFF'
                              : MOBILE_AA_COLORS.brandTealSolid,
                          fontWeight: '800',
                          fontSize: 16,
                        }}
                      >
                        {isSlowPromptPlaying && machineState.phase === 'LISTEN_PROMPT'
                          ? 'Đang phát chậm 0,78×…'
                          : 'Nghe chậm 0,78×'}
                      </Text>
                    </Pressable>
                  </View>
                </View>

                {machineState.mode === 'VOICE_AI_LIVE' && (
                  <View
                    testID="mobile.game.voiceAiDock"
                    style={{
                      padding: 14,
                      borderRadius: tokens.radius.lg,
                      backgroundColor: tokens.hsl(tokens.themes.child.surfaceRaised),
                      borderWidth: 1,
                      borderColor: tokens.hsl(tokens.themes.child.border),
                      gap: 10,
                    }}
                  >
                    <Text style={{ fontWeight: '700', fontSize: 18, lineHeight: 26, color: tokens.hsl(tokens.themes.child.text) }}>
                      {machineState.phase === 'PAUSED'
                        ? 'Micro đã tạm dừng — bấm Tiếp tục để chơi tiếp.'
                        : voiceAnalyzing
                          ? 'Chim Chích đang lắng nghe từng âm tiết của bé…'
                          : machineState.phase === 'LISTEN_PROMPT'
                            ? 'Đang phát giọng mẫu — micro tự mở ngay khi mẫu dứt!'
                            : voiceRecording
                              ? 'Micro đang thu giọng bé — nói xong bấm Gửi giọng nhé!'
                              : 'Sẵn sàng mở micro cho lượt nói của bé!'}
                    </Text>

                    {voiceTurnNotice !== '' && (
                      <Text accessibilityRole="alert" style={{ color: '#895106', fontWeight: '600', fontSize: 16, lineHeight: 24 }}>
                        {voiceTurnNotice}
                      </Text>
                    )}

                    <Pressable
                      testID="mobile.game.voiceAiSendBtn"
                      accessibilityRole="button"
                      accessibilityState={{
                        disabled: machineState.phase !== 'WAIT_SPEECH' || voiceAnalyzing,
                      }}
                      disabled={machineState.phase !== 'WAIT_SPEECH' || voiceAnalyzing}
                      onPress={() => {
                        if (voiceRecording) {
                          void submitVoiceAiTurn();
                        } else {
                          void startVoiceAiRecording();
                        }
                      }}
                      style={{
                        minHeight: 64,
                        paddingHorizontal: 20,
                        borderRadius: tokens.radius.lg,
                        backgroundColor: '#B43413',
                        opacity: machineState.phase !== 'WAIT_SPEECH' || voiceAnalyzing ? 0.5 : 1,
                        justifyContent: 'center',
                        alignItems: 'center',
                      }}
                    >
                      <Text maxFontSizeMultiplier={tokens.typography.maxFontScale.child} style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 18 }}>
                        {voiceAnalyzing
                          ? 'Đang gửi giọng của bé…'
                          : voiceRecording
                            ? 'Gửi giọng / Phóng tia sáng!'
                            : 'Mở micro nói cùng Chích'}
                      </Text>
                    </Pressable>

                    {currentVoiceResponse && (
                      <View
                        testID="mobile.game.voiceAiFeedback"
                        style={{
                          padding: 12,
                          borderRadius: tokens.radius.md,
                          backgroundColor: '#FFFFFF',
                          borderWidth: 1,
                          borderColor: tokens.hsl(tokens.themes.child.border),
                          gap: 6,
                        }}
                      >
                        <Text style={{ fontWeight: '800', color: '#177875' }}>
                          {formatMobileVoiceAiOutcomeCheer(currentVoiceResponse.outcome, activeGame)}
                        </Text>
                        {Boolean(adultUnlocked) && (
                          <>
                            <Text style={{ fontWeight: '700', color: '#0369A1' }}>
                              Mức khích lệ: {currentVoiceResponse.pointsOutOf10}/10
                            </Text>
                            {!hideTargetText &&
                              sanitizeObservedTranscriptForCompanion(
                                currentVoiceResponse.sanitizedTranscript,
                              ) && (
                                <Text style={{ color: tokens.hsl(tokens.themes.child.text) }}>
                                  Giọng bé vừa thu: “
                                  {sanitizeObservedTranscriptForCompanion(
                                    currentVoiceResponse.sanitizedTranscript,
                                  )}
                                  ”
                                </Text>
                              )}
                          </>
                        )}
                        {threePartFeedback && (
                          <View testID="mobile.game.pronunciation3Part" style={{ gap: 6 }}>
                            {threePartFeedback.syllables.map(syl => (
                              <View
                                key={`pron3-${syl.index}-${syl.syllableLabel}`}
                                style={{
                                  paddingVertical: 6,
                                  paddingHorizontal: 10,
                                  borderRadius: tokens.radius.sm,
                                  backgroundColor: '#F8FAFC',
                                  borderWidth: 1,
                                  borderColor: tokens.hsl(tokens.themes.child.border),
                                  gap: 4,
                                }}
                              >
                                <Text style={{ fontWeight: '800', fontSize: 13, color: '#1E293B' }}>
                                  {syl.syllableLabel}
                                </Text>
                                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                                  {syl.chips.map(chip => (
                                    <View
                                      key={`${syl.index}-${chip.part}`}
                                      style={{
                                        paddingVertical: 4,
                                        paddingHorizontal: 8,
                                        borderRadius: tokens.radius.sm,
                                        backgroundColor: chip.ok ? '#DCFCE7' : '#FEF3C7',
                                      }}
                                    >
                                      <Text
                                        style={{ fontWeight: '700', fontSize: 12, color: '#1E293B' }}
                                      >
                                        {chip.chipTextVi}
                                      </Text>
                                    </View>
                                  ))}
                                </View>
                              </View>
                            ))}
                          </View>
                        )}
                        {!threePartFeedback && currentVoiceResponse.syllables.length > 0 && (
                          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                            {currentVoiceResponse.syllables.map(syl => (
                              <View
                                key={`${syl.index}-${syl.targetSyllable}`}
                                style={{
                                  paddingVertical: 4,
                                  paddingHorizontal: 8,
                                  borderRadius: tokens.radius.sm,
                                  backgroundColor:
                                    syl.status === 'EXACT' ? '#DCFCE7' : '#FEF3C7',
                                }}
                              >
                                <Text style={{ fontWeight: '700', fontSize: 13, color: '#1E293B' }}>
                                  {hideTargetText ? `Tiếng ${syl.index + 1}` : syl.targetSyllable} ·{' '}
                                  {formatMobileGameSyllableStatus(syl.status)}
                                </Text>
                              </View>
                            ))}
                          </View>
                        )}
                        <Text style={{ fontSize: 13, color: tokens.hsl(tokens.themes.child.textMuted) }}>
                          {currentVoiceResponse.articulatoryTip}
                        </Text>
                      </View>
                    )}
                  </View>
                )}

                {machineState.mode === 'SOLO_EFFORT' && (
                  <View
                    testID="mobile.game.soloMeter"
                    style={{
                      padding: 12,
                      borderRadius: tokens.radius.md,
                      backgroundColor: tokens.hsl(tokens.themes.child.surfaceRaised),
                      borderWidth: 1,
                      borderColor: tokens.hsl(tokens.themes.child.border),
                      gap: 6,
                    }}
                  >
                    <Text style={{ fontWeight: '600' }}>
                      {machineState.phase === 'PAUSED'
                        ? 'Micro đã tạm dừng — bấm Tiếp tục để chơi tiếp.'
                        : detectorEvent === 'CALIBRATING'
                          ? 'Đang đo âm nền phòng (1 giây)…'
                          : detectorEvent === 'MUTED'
                            ? 'Đang phát từ mẫu (tạm ngắt thu)…'
                            : detectorEvent === 'SPEAKING'
                              ? 'Đang nghe giọng của bé!'
                              : 'Hãy nói to cùng mình nhé!'}
                    </Text>
                    <View
                      style={{
                        height: 10,
                        borderRadius: 5,
                        backgroundColor: '#E2E8F0',
                        overflow: 'hidden',
                      }}
                    >
                      <View
                        style={{
                          height: 10,
                          width:
                            machineState.phase === 'PAUSED'
                              ? '8%'
                              : `${Math.max(8, Math.min(100, Math.round((currentDbLevel + 80) * 1.4)))}%`,
                          backgroundColor:
                            machineState.phase === 'PAUSED'
                              ? '#94A3B8'
                              : detectorEvent === 'SPEAKING'
                                ? '#34D399'
                                : '#38BDF8',
                        }}
                      />
                    </View>
                  </View>
                )}
              </View>
            )
          )}
        </View>
      )}
    </View>
  );
}

export function MobileSpeechGamesPanel({
  api,
  childId,
  childDataEpoch,
  childNickname,
  childAgeBand,
  apiBaseUrl,
  allowCloseOption = true,
  adultUnlocked = false,
  onSessionSaved,
}: {
  api: Gateway;
  childId: string;
  childDataEpoch?: number;
  childNickname?: string;
  childAgeBand?: string;
  apiBaseUrl?: string;
  allowCloseOption?: boolean;
  adultUnlocked?: boolean;
  onSessionSaved?: () => void;
}) {
  const [stageFilter, setStageFilter] = useState<ExerciseStageFilter>('ALL');
  const [pairFocus, setPairFocus] = useState<ExercisePairFilter>('ALL');
  const [gameInProgress, setGameInProgress] = useState<boolean>(false);
  const [targetsG1, setTargetsG1] = useState<GameTargetItem[]>([]);
  const [targetsG2, setTargetsG2] = useState<GameTargetItem[]>([]);
  const [targetsG3, setTargetsG3] = useState<GameTargetItem[]>([]);
  const [reasonG1, setReasonG1] = useState<string | null>(null);
  const [reasonG2, setReasonG2] = useState<string | null>(null);
  const [reasonG3, setReasonG3] = useState<string | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [hasLoadedOnce, setHasLoadedOnce] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string>('');
  const [usingOfflineCatalog, setUsingOfflineCatalog] = useState<boolean>(false);
  const loadGenRef = useRef<number>(0);

  const loadPool = useCallback(async () => {
    if (!childId) return;
    const myGen = ++loadGenRef.current;
    await Promise.resolve();
    if (loadGenRef.current !== myGen) return;
    setLoading(true);
    setLoadError('');
    try {
      const pairParam = pairFocus !== 'ALL' ? `&pair=${encodeURIComponent(pairFocus)}` : '';
      const stageParam =
        stageFilter !== 'ALL' ? `&stage=${encodeURIComponent(stageFilter)}` : '';
      const [rawG1, rawG2, rawG3] = await Promise.all([
        api.request(`/children/${childId}/game-content?game=G1${pairParam}${stageParam}`),
        api.request(`/children/${childId}/game-content?game=G2${pairParam}${stageParam}`),
        api.request(`/children/${childId}/game-content?game=G3${pairParam}${stageParam}`),
      ]);
      if (loadGenRef.current !== myGen) return;
      const parsedG1 = GameContentResponse.parse(rawG1);
      const parsedG2 = GameContentResponse.parse(rawG2);
      const parsedG3 = GameContentResponse.parse(rawG3);
      setTargetsG1(
        parsedG1.available
          ? parsedG1.items.map(item => ({ ...item, modelAudioDurationMs: 1500 }))
          : [],
      );
      setReasonG1(parsedG1.reason ?? null);
      setTargetsG2(
        parsedG2.available
          ? parsedG2.items.map(item => ({ ...item, modelAudioDurationMs: 1500 }))
          : [],
      );
      setReasonG2(parsedG2.reason ?? null);
      setTargetsG3(
        parsedG3.available
          ? parsedG3.items.map(item => ({ ...item, modelAudioDurationMs: 1800 }))
          : [],
      );
      setReasonG3(parsedG3.reason ?? null);
      setUsingOfflineCatalog(false);
      setHasLoadedOnce(true);
      void sharedMobileOfflineCatalogCache
        .saveTripleGameDeck(
          { stage: stageFilter, pair: pairFocus, ageBand: childAgeBand },
          [parsedG1, parsedG2, parsedG3],
        )
        .catch(() => undefined);
    } catch (err) {
      if (loadGenRef.current !== myGen) return;
      if (isOfflineCatalogFallbackEligibleError(err)) {
        try {
          const cachedDeck = await sharedMobileOfflineCatalogCache.readTripleGameDeck({
            stage: stageFilter,
            pair: pairFocus,
            ageBand: childAgeBand,
          });
          if (loadGenRef.current !== myGen) return;
          if (cachedDeck.hasUsableTargets) {
            setTargetsG1(cachedDeck.g1.targets);
            setReasonG1(cachedDeck.g1.reason);
            setTargetsG2(cachedDeck.g2.targets);
            setReasonG2(cachedDeck.g2.reason);
            setTargetsG3(cachedDeck.g3.targets);
            setReasonG3(cachedDeck.g3.reason);
            setUsingOfflineCatalog(true);
            setHasLoadedOnce(true);
            setLoadError('');
            return;
          }
        } catch {
          // Fall through to standard error message when cache snapshot is unavailable
        }
      }
      setUsingOfflineCatalog(false);
      const code = err instanceof Error ? err.message : 'NETWORK_UNAVAILABLE';
      setLoadError(
        hasMobileMessage(code)
          ? mobileMessage(code)
          : resolveMobileErrorMessageVi(code) || mapErrorCodeToVietnameseMessage(code),
      );
    } finally {
      if (loadGenRef.current === myGen) {
        setLoading(false);
      }
    }
  }, [api, childAgeBand, childId, pairFocus, stageFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadPool();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadPool]);

  return (
    <View style={{ gap: 10 }}>
      {!gameInProgress && (
        <>
          <View
            testID="mobile.game.stageFilterBar"
            style={{
              padding: 12,
              borderRadius: tokens.radius.lg,
              backgroundColor: tokens.hsl(tokens.themes.adultLight.surface),
              borderWidth: 1,
              borderColor: tokens.hsl(tokens.themes.adultLight.border),
              gap: 8,
            }}
          >
            <Text style={{ fontWeight: '700', fontSize: 16, color: tokens.hsl(tokens.themes.adultLight.text) }}>
              Bậc tháp luyện nói 5 bậc:
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {MOBILE_STAGE_CHIPS.map(chip => {
                  const selected = stageFilter === chip.id;
                  return (
                    <Pressable
                      key={chip.id}
                      testID={`mobile.game.stage.${chip.id}`}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      onPress={() => setStageFilter(chip.id)}
                      style={{
                        minHeight: 48,
                        minWidth: 48,
                        paddingHorizontal: 12,
                        borderRadius: tokens.radius.md,
                        borderWidth: 1,
                        borderColor: selected ? '#0F766E' : tokens.hsl(tokens.themes.adultLight.border),
                        backgroundColor: selected
                          ? '#CCFBF1'
                          : tokens.hsl(tokens.themes.adultLight.surfaceRaised),
                        justifyContent: 'center',
                      }}
                    >
                      <Text
                        style={{
                          fontWeight: '700',
                          color: selected ? '#115E59' : tokens.hsl(tokens.themes.adultLight.text),
                        }}
                      >
                        {chip.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </ScrollView>
          </View>

          <View
            testID="mobile.game.pairFocusBar"
            style={{
              padding: 12,
              borderRadius: tokens.radius.lg,
              backgroundColor: tokens.hsl(tokens.themes.adultLight.surface),
              borderWidth: 1,
              borderColor: tokens.hsl(tokens.themes.adultLight.border),
              gap: 8,
            }}
          >
            <Text style={{ fontWeight: '700', fontSize: 16, color: tokens.hsl(tokens.themes.adultLight.text) }}>
              Cặp âm ưu tiên trong lượt chơi:
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {MOBILE_PHONOLOGICAL_PAIR_CHIPS.map(chip => {
                const selected = pairFocus === chip.id;
                return (
                  <Pressable
                    key={chip.id}
                    testID={`mobile.game.pair.${chip.id}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => setPairFocus(chip.id)}
                    style={{
                      minHeight: 48,
                      minWidth: 48,
                      paddingHorizontal: 12,
                      borderRadius: tokens.radius.md,
                      borderWidth: 1,
                      borderColor: selected ? '#0F766E' : tokens.hsl(tokens.themes.adultLight.border),
                      backgroundColor: selected
                        ? '#CCFBF1'
                        : tokens.hsl(tokens.themes.adultLight.surfaceRaised),
                      justifyContent: 'center',
                    }}
                  >
                    <Text
                      style={{
                        fontWeight: '700',
                        color: selected ? '#115E59' : tokens.hsl(tokens.themes.adultLight.text),
                      }}
                    >
                      {chip.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </>
      )}

      {usingOfflineCatalog && (
        <Text
          testID="mobile.game.offlineCatalogBanner"
          style={{
            paddingVertical: 10,
            paddingHorizontal: 12,
            borderRadius: tokens.radius.md,
            backgroundColor: '#CCFBF1',
            color: '#115E59',
            fontWeight: '700',
          }}
        >
          Đang mở bộ thẻ trò chơi lưu sẵn khi mạng chập chờn.
        </Text>
      )}
      {loadError !== '' && (
        <View style={{ gap: 8 }}>
          <Text
            accessibilityRole="alert"
            style={{
              padding: 12,
              borderRadius: tokens.radius.md,
              backgroundColor: '#FBE7D8',
              color: '#8E341D',
            }}
          >
            {loadError}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => void loadPool()}
            style={{
              minHeight: 48,
              borderRadius: tokens.radius.md,
              backgroundColor: '#177875',
              justifyContent: 'center',
              alignItems: 'center',
            }}
          >
            <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>Tải lại danh sách trò chơi</Text>
          </Pressable>
        </View>
      )}
      {loading && !hasLoadedOnce ? (
        <Text style={{ padding: 12, fontSize: 18 }}>Đang chuẩn bị góc trò chơi giọng nói…</Text>
      ) : (
        <MobileSpeechGamesHub
          targetsG1={targetsG1}
          targetsG2={targetsG2}
          targetsG3={targetsG3}
          unavailableReasonG1={reasonG1}
          unavailableReasonG2={reasonG2}
          unavailableReasonG3={reasonG3}
          selectedStage={stageFilter}
          api={api}
          childId={childId}
          childDataEpoch={childDataEpoch}
          childNickname={childNickname}
          childAgeBand={childAgeBand}
          apiBaseUrl={apiBaseUrl}
          allowCloseOption={allowCloseOption}
          adultUnlocked={adultUnlocked}
          meteringSupported
          onActiveGameChange={setGameInProgress}
          onSaveSession={async payload => {
            await api.request(`/children/${childId}/game-sessions`, 'POST', payload);
            await sharedMobilePendingTurnQueue
              .flush({
                api,
                childId,
                dataEpoch: childDataEpoch,
                force: true,
              })
              .catch(() => undefined);
            onSessionSaved?.();
          }}
        />
      )}
    </View>
  );
}

export function MobileAdultGameSummary({
  summary,
  allowCloseOption,
  onToggleAllowClose,
}: {
  summary: GameSummaryResponseType;
  allowCloseOption: boolean;
  onToggleAllowClose: (next: boolean) => void;
}) {
  const { byGameLines, byModeLines } = formatMobileAdultGameSummaryLines(summary);
  return (
    <View testID="mobile.adult.gameSummary" style={{ padding: 16, gap: 8 }}>
      <Text style={{ fontWeight: '800', fontSize: 18 }}>
        Tóm tắt góc trò chơi giọng nói ({summary.windowDays} ngày)
      </Text>
      <Text style={{ fontSize: 16, lineHeight: 24 }}>
        Tổng phiên chơi: {summary.totalSessions} ({summary.completedSessions} phiên hoàn tất)
      </Text>
      <Text style={{ fontSize: 16, lineHeight: 24 }}>
        Thử thách đã hoàn thành: {summary.totalTargetsCompleted}/{summary.totalTargetsSeen} · Sao
        thưởng: {summary.totalStarsEarned}
      </Text>
      <View style={{ gap: 4, marginTop: 4 }}>
        <Text style={{ fontWeight: '700', fontSize: 16 }}>Theo 3 trò chơi giọng nói:</Text>
        {byGameLines.map(line => (
          <Text key={line} style={{ fontSize: 16, lineHeight: 24 }}>• {line}</Text>
        ))}
      </View>
      <View style={{ gap: 4, marginTop: 4 }}>
        <Text style={{ fontWeight: '700', fontSize: 16 }}>Theo chế độ giọng nói:</Text>
        {byModeLines.map(line => (
          <Text key={line} style={{ fontSize: 16, lineHeight: 24 }}>• {line}</Text>
        ))}
      </View>
      <Pressable
        testID="mobile.adult.toggleAllowClose"
        accessibilityRole="button"
        accessibilityState={{ selected: allowCloseOption }}
        onPress={() => onToggleAllowClose(!allowCloseOption)}
        style={{ minHeight: 48, justifyContent: 'center' }}
      >
        <Text>{allowCloseOption ? 'Đang bật nút Gần đạt' : 'Đang ẩn nút Gần đạt'}</Text>
      </Pressable>
      <Text>{summary.disclaimer}</Text>
    </View>
  );
}
