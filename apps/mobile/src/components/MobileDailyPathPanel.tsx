import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  Image,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import {
  AudioModule,
  RecordingPresets,
  createAudioPlayer,
  setAudioModeAsync,
  useAudioRecorder,
  type AudioPlayer,
} from 'expo-audio';
import {
  DailyPathResponse,
  GameVoiceTurnResponse,
  mapErrorCodeToVietnameseMessage,
  type CompleteDailyTurnResponseType,
  type DailyPathResponseType,
  type DailyPathTurnType,
  type PronunciationScoreResponseType,
  type PronunciationVerdictType,
} from '@speakup/contracts';
import { API_BASE, removeRecording } from '../api';
import {
  MOBILE_DAILY_MASTERY_LABELS,
  MOBILE_DAILY_TURN_KIND_LABELS,
  MOBILE_DAILY_VOICE_MAX_DURATION_MS,
  MOBILE_MISTAKE_REPAIR_BONUS_XP,
  appendUniqueMobileMissedTurn,
  buildMobileDailyTurnPayload,
  buildMobileLessonTurnIdempotencyKey,
  buildMobileMistakeRepairTurnPayload,
  buildMobileNonLaJumpQuickEndpoint,
  buildMobileNonLaJumpRound,
  buildMobileNonLaJumpTurnPayload,
  buildMobileWordRainQuickEndpoint,
  buildMobileWordRainRound,
  buildMobileWordRainTapTurnPayload,
  formatMobileLessonCompletionBanner,
  formatMobileLessonIntroBanner,
  formatMobileLessonTurnCountTabLabel,
  formatMobileStreakAndGoalSummary,
  isUnexpectedMobileRecorderHalt,
  resolveMobileDefaultPlaybackRate,
  resolveMobileNonLaJumpQuickVoiceOutcome,
  resolveMobileWordRainQuickVoiceOutcome,
  sharedMobilePendingTurnQueue,
  toggleMobilePlaybackRate,
  type MobileAudioPlaybackRate,
  type MobileDailyRecordingTarget,
  type MobileNonLaJumpAction,
} from '../daily-path-mobile';
import {
  hasMobileMessage,
  message as mobileMessage,
  resolveMobileErrorMessageVi,
} from '../messages';
import {
  generateClientUUID,
  resolveMobileAssetUrl,
  type Gateway,
} from '../practice';
import { tokens } from '../theme/tokens';
import {
  buildMobileThreePartSyllableFeedback,
  mapMobileGameOutcomeToDailyTurn,
} from './speech-games-logic';
import { MOBILE_AA_COLORS, MascotBanner } from './ui-kit';

type DailyPathSubMode = 'LESSON' | 'WORD_RAIN' | 'NON_LA_JUMP';

export interface MobileDailyPathPanelProps {
  api: Gateway;
  childId: string;
  childDataEpoch?: number;
  childNickname?: string;
  childAgeBand?: string;
  apiBaseUrl?: string;
  onTurnRecorded?: () => void;
}

export function MobileDailyPathPanel({
  api,
  childId,
  childDataEpoch,
  childNickname,
  childAgeBand,
  apiBaseUrl,
  onTurnRecorded,
}: MobileDailyPathPanelProps) {
  const [subMode, setSubMode] = useState<DailyPathSubMode>('LESSON');
  const [dailyPath, setDailyPath] = useState<DailyPathResponseType | null>(null);
  const [selectedUnitId, setSelectedUnitId] = useState<string | null>(null);
  const [turnIndex, setTurnIndex] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [bannerNotice, setBannerNotice] = useState<string>(() =>
    formatMobileLessonIntroBanner(0),
  );
  const [lastPronunciation, setLastPronunciation] =
    useState<PronunciationScoreResponseType | null>(null);
  const [asrVerdict, setAsrVerdict] = useState<PronunciationVerdictType | null>(null);
  const [asrTurnPersisted, setAsrTurnPersisted] = useState<boolean>(false);
  const [isRecordingVoice, setIsRecordingVoice] = useState<boolean>(false);
  const [isRecordingRepairVoice, setIsRecordingRepairVoice] = useState<boolean>(false);
  const [isRecordingWordRainVoice, setIsRecordingWordRainVoice] = useState<boolean>(false);
  const [isRecordingNonLaVoice, setIsRecordingNonLaVoice] = useState<boolean>(false);
  const [playbackRate, setPlaybackRate] = useState<MobileAudioPlaybackRate>(() =>
    resolveMobileDefaultPlaybackRate({ childAgeBand }),
  );
  const [repairQueue, setRepairQueue] = useState<DailyPathTurnType[]>([]);
  const [repairIndex, setRepairIndex] = useState<number>(0);
  const [wordRainRoundIdx, setWordRainRoundIdx] = useState<number>(0);
  const [wordRainCaughtCount, setWordRainCaughtCount] = useState<number>(0);
  const [wordRainBanner, setWordRainBanner] = useState<string>(
    'Lắng nghe giọng mẫu rồi chạm hoặc mở micro đọc đón giọt chữ đang rơi nhé!',
  );
  const [nonLaJumpRoundIdx, setNonLaJumpRoundIdx] = useState<number>(0);
  const [nonLaJumpClearedCount, setNonLaJumpClearedCount] = useState<number>(0);
  const [nonLaJumpStreak, setNonLaJumpStreak] = useState<number>(0);
  const [nonLaJumpBanner, setNonLaJumpBanner] = useState<string>(
    'Nghe giọng mẫu rồi mở micro đọc to từ mục tiêu hoặc chạm Nhảy / Cúi vượt đường làng nhé!',
  );
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(() =>
    sharedMobilePendingTurnQueue.getPendingCount(childId, childDataEpoch),
  );
  const [queueRev, setQueueRev] = useState<number>(0);
  const [flushingSync, setFlushingSync] = useState<boolean>(false);

  const loadSeqRef = useRef<number>(0);
  const unmountedRef = useRef<boolean>(false);
  const playerRef = useRef<AudioPlayer | null>(null);
  const playbackRateRef = useRef<MobileAudioPlaybackRate>(playbackRate);
  playbackRateRef.current = playbackRate;
  const missedTurnsRef = useRef<DailyPathTurnType[]>([]);
  const lessonRunIdRef = useRef<string>(
    `run_${generateClientUUID().replace(/-/g, '').slice(0, 16)}`,
  );
  const repairRunIdRef = useRef<string>(
    `rep_${generateClientUUID().replace(/-/g, '').slice(0, 16)}`,
  );
  const wordRainRunIdRef = useRef<string>(
    `wr_${generateClientUUID().replace(/-/g, '').slice(0, 16)}`,
  );
  const nonLaJumpRunIdRef = useRef<string>(
    `nlj_${generateClientUUID().replace(/-/g, '').slice(0, 16)}`,
  );
  const turnStartedAtRef = useRef<number>(Date.now());
  const repairTurnStartedAtRef = useRef<number>(Date.now());
  const wordRainRoundStartedAtRef = useRef<number>(Date.now());
  const nonLaJumpRoundStartedAtRef = useRef<number>(Date.now());
  const lastTappedWordRainRoundRef = useRef<number>(-1);
  const lastActedNonLaJumpRoundRef = useRef<number>(-1);
  const activeRecordingTargetRef = useRef<MobileDailyRecordingTarget | null>(null);
  const intentionalStopRef = useRef<boolean>(false);
  const recordCapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoStopCallbackRef = useRef<((target: MobileDailyRecordingTarget) => void) | null>(null);

  const clearRecordingCapTimer = useCallback(() => {
    if (recordCapTimerRef.current !== null) {
      clearTimeout(recordCapTimerRef.current);
      recordCapTimerRef.current = null;
    }
  }, []);

  const safeDeleteDailyTempRecording = useCallback((uri: string | null | undefined) => {
    if (!uri) return;
    try {
      removeRecording(uri);
    } catch {}
  }, []);

  const recorder = useAudioRecorder(
    {
      ...RecordingPresets.HIGH_QUALITY,
      numberOfChannels: 1,
      sampleRate: 16000,
      bitRate: 64000,
      isMeteringEnabled: true,
      directory: 'cache',
    },
    status => {
      if (
        isUnexpectedMobileRecorderHalt(
          status,
          activeRecordingTargetRef.current,
          intentionalStopRef.current,
        )
      ) {
        clearRecordingCapTimer();
        activeRecordingTargetRef.current = null;
        safeDeleteDailyTempRecording(recorder.uri ?? status.url);
        if (!unmountedRef.current) {
          setIsRecordingVoice(false);
          setIsRecordingRepairVoice(false);
          setIsRecordingWordRainVoice(false);
          setIsRecordingNonLaVoice(false);
          setErrorMsg(resolveMobileErrorMessageVi('AUDIO_INTERRUPTED'));
        }
        void setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
      }
    },
  );

  const armRecordingCapTimer = useCallback(
    (target: MobileDailyRecordingTarget) => {
      clearRecordingCapTimer();
      intentionalStopRef.current = false;
      activeRecordingTargetRef.current = target;
      recordCapTimerRef.current = setTimeout(() => {
        recordCapTimerRef.current = null;
        if (
          !unmountedRef.current &&
          activeRecordingTargetRef.current === target &&
          !intentionalStopRef.current
        ) {
          autoStopCallbackRef.current?.(target);
        }
      }, MOBILE_DAILY_VOICE_MAX_DURATION_MS);
    },
    [clearRecordingCapTimer],
  );

  const stopAudio = useCallback(() => {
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

  const stopRecorderCleanly = useCallback(async () => {
    clearRecordingCapTimer();
    activeRecordingTargetRef.current = null;
    intentionalStopRef.current = true;
    try {
      const status = recorder.getStatus();
      const pendingUri = recorder.uri ?? status.url;
      if (status.isRecording || status.canRecord) {
        await recorder.stop();
      }
      const finalUri = recorder.uri ?? recorder.getStatus().url ?? pendingUri;
      safeDeleteDailyTempRecording(finalUri);
    } catch {
    } finally {
      intentionalStopRef.current = false;
    }
    if (!unmountedRef.current) {
      setIsRecordingVoice(false);
      setIsRecordingRepairVoice(false);
      setIsRecordingWordRainVoice(false);
      setIsRecordingNonLaVoice(false);
    }
    await setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
  }, [clearRecordingCapTimer, recorder, safeDeleteDailyTempRecording]);

  const applySyncedTurnStats = useCallback(
    (parsedRes: CompleteDailyTurnResponseType) => {
      if (unmountedRef.current) return;
      setDailyPath(prev =>
        prev
          ? {
              ...prev,
              todayXp: parsedRes.todayXp,
              todayMinutes: parsedRes.todayMinutes,
              goalMet: parsedRes.goalMet,
              streakDays: parsedRes.streakDays,
              streakFreezes: parsedRes.streakFreezes,
            }
          : prev,
      );
      onTurnRecorded?.();
    },
    [onTurnRecorded],
  );

  const flushPendingTurns = useCallback(
    async (force: boolean) => {
      if (!childId) return;
      if (sharedMobilePendingTurnQueue.getPendingCount(childId, childDataEpoch) === 0) return;
      if (!unmountedRef.current) {
        setFlushingSync(true);
      }
      try {
        await sharedMobilePendingTurnQueue.flush({
          api,
          childId,
          dataEpoch: childDataEpoch,
          force,
          onSynced: applySyncedTurnStats,
        });
      } finally {
        if (!unmountedRef.current) {
          setFlushingSync(false);
          setPendingSyncCount(
            sharedMobilePendingTurnQueue.getPendingCount(childId, childDataEpoch),
          );
        }
      }
    },
    [api, applySyncedTurnStats, childDataEpoch, childId],
  );

  useEffect(() => {
    if (typeof childDataEpoch === 'number') {
      sharedMobilePendingTurnQueue.purgeStaleEpoch(childId, childDataEpoch);
    }
    setPendingSyncCount(sharedMobilePendingTurnQueue.getPendingCount(childId, childDataEpoch));
    return sharedMobilePendingTurnQueue.subscribe(() => {
      if (!unmountedRef.current) {
        setPendingSyncCount(
          sharedMobilePendingTurnQueue.getPendingCount(childId, childDataEpoch),
        );
        setQueueRev(prev => prev + 1);
      }
    });
  }, [childDataEpoch, childId]);

  useEffect(() => {
    if (pendingSyncCount <= 0) return;
    const delayMs = sharedMobilePendingTurnQueue.getNextRetryDelayMs(childId) ?? 2000;
    const timer = setTimeout(() => {
      void flushPendingTurns(false);
    }, Math.max(250, delayMs));
    return () => clearTimeout(timer);
  }, [childId, flushPendingTurns, pendingSyncCount, queueRev]);

  useEffect(() => {
    unmountedRef.current = false;
    const sub = AppState.addEventListener('change', nextState => {
      if (nextState !== 'active') {
        stopAudio();
        void stopRecorderCleanly();
      } else {
        void flushPendingTurns(true);
      }
    });
    return () => {
      unmountedRef.current = true;
      clearRecordingCapTimer();
      sub.remove();
      stopAudio();
      void stopRecorderCleanly();
    };
  }, [clearRecordingCapTimer, flushPendingTurns, stopAudio, stopRecorderCleanly]);

  const loadDailyPath = useCallback(
    async (unitOverride?: string | null) => {
      if (!childId) return;
      const mySeq = ++loadSeqRef.current;
      setLoading(true);
      setErrorMsg('');
      try {
        const unitQuery = unitOverride ? `?unitId=${encodeURIComponent(unitOverride)}` : '';
        const raw = await api.request(`/children/${childId}/daily-path${unitQuery}`);
        if (unmountedRef.current || loadSeqRef.current !== mySeq) return;
        const parsed = DailyPathResponse.parse(raw);
        lessonRunIdRef.current = `run_${generateClientUUID().replace(/-/g, '').slice(0, 16)}`;
        missedTurnsRef.current = [];
        turnStartedAtRef.current = Date.now();
        repairTurnStartedAtRef.current = Date.now();
        wordRainRoundStartedAtRef.current = Date.now();
        nonLaJumpRoundStartedAtRef.current = Date.now();
        lastTappedWordRainRoundRef.current = -1;
        lastActedNonLaJumpRoundRef.current = -1;
        setDailyPath(parsed);
        setTurnIndex(0);
        setRepairQueue([]);
        setRepairIndex(0);
        setLastPronunciation(null);
        setAsrVerdict(null);
        setAsrTurnPersisted(false);
        setBannerNotice(formatMobileLessonIntroBanner(parsed.todayLesson.turns.length));
      } catch (err) {
        if (unmountedRef.current || loadSeqRef.current !== mySeq) return;
        const code = err instanceof Error ? err.message : 'NETWORK_UNAVAILABLE';
        setErrorMsg(
          hasMobileMessage(code)
            ? mobileMessage(code)
            : resolveMobileErrorMessageVi(code) || mapErrorCodeToVietnameseMessage(code),
        );
      } finally {
        if (!unmountedRef.current && loadSeqRef.current === mySeq) {
          setLoading(false);
        }
      }
    },
    [api, childId],
  );

  useEffect(() => {
    void loadDailyPath(selectedUnitId);
  }, [loadDailyPath, selectedUnitId]);

  const playModelAudioPath = useCallback(
    async (
      audioPath: string | null | undefined,
      rateOverride?: MobileAudioPlaybackRate,
    ) => {
      const resolvedUrl = resolveMobileAssetUrl(
        audioPath,
        apiBaseUrl ?? API_BASE,
        Platform.OS,
      );
      if (!resolvedUrl) return;
      stopAudio();
      await stopRecorderCleanly();
      try {
        await setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
          shouldPlayInBackground: false,
        });
        if (unmountedRef.current) return;
        const player = createAudioPlayer({ uri: resolvedUrl }, { updateInterval: 200 });
        playerRef.current = player;
        const rate: MobileAudioPlaybackRate = rateOverride ?? playbackRateRef.current;
        try {
          player.setPlaybackRate(rate, 'high');
        } catch {
          // Keep audio playback smooth on runtimes without pitch-corrected rate support
        }
        player.play();
      } catch {
        stopAudio();
      }
    },
    [apiBaseUrl, stopAudio, stopRecorderCleanly],
  );

  const handleTogglePlaybackRate = useCallback(() => {
    setPlaybackRate(prev => {
      const rate = toggleMobilePlaybackRate(prev);
      playbackRateRef.current = rate;
      if (playerRef.current) {
        try {
          playerRef.current.setPlaybackRate(rate, 'high');
        } catch {}
      }
      return rate;
    });
  }, []);

  const summaryView = useMemo(
    () => (dailyPath ? formatMobileStreakAndGoalSummary(dailyPath) : null),
    [dailyPath],
  );

  const turns = dailyPath?.todayLesson.turns ?? [];
  const activeTurn = turns[turnIndex] ?? null;
  const activeRepairTurn = repairQueue[repairIndex] ?? null;

  useEffect(() => {
    const defaultRate: MobileAudioPlaybackRate =
      repairQueue.length > 0
        ? 0.8
        : resolveMobileDefaultPlaybackRate({
            learnerProfile: dailyPath?.learnerProfile,
            childAgeBand,
            slowPlaybackDefault:
              subMode === 'WORD_RAIN' || subMode === 'NON_LA_JUMP'
                ? dailyPath?.learnerProfile === 'ETHNIC_MINORITY'
                : activeTurn?.exercise.slowPlaybackDefault,
          });
    playbackRateRef.current = defaultRate;
    setPlaybackRate(defaultRate);
  }, [
    activeTurn?.exercise.id,
    activeTurn?.exercise.slowPlaybackDefault,
    childAgeBand,
    dailyPath?.learnerProfile,
    repairQueue.length,
    subMode,
  ]);

  const hideLessonTargetText =
    activeTurn?.turnKind === 'PICTURE_NAMING' ||
    (childAgeBand === '4-6' &&
      activeTurn?.turnKind === 'LISTEN_REPEAT' &&
      Boolean(activeTurn.exercise.promptImage));

  const lessonThreePart = useMemo(
    () =>
      buildMobileThreePartSyllableFeedback(lastPronunciation, {
        hideTargetText: Boolean(hideLessonTargetText),
        showOrthographyUnits: true,
      }),
    [hideLessonTargetText, lastPronunciation],
  );

  const wordRainRound = useMemo(
    () =>
      buildMobileWordRainRound({
        dailyPath,
        roundIndex: wordRainRoundIdx,
      }),
    [dailyPath, wordRainRoundIdx],
  );

  const nonLaJumpRound = useMemo(
    () =>
      buildMobileNonLaJumpRound({
        dailyPath,
        roundIndex: nonLaJumpRoundIdx,
      }),
    [dailyPath, nonLaJumpRoundIdx],
  );

  const finishLessonCycleToTurnZero = useCallback(() => {
    missedTurnsRef.current = [];
    setRepairQueue([]);
    setRepairIndex(0);
    setLastPronunciation(null);
    setAsrVerdict(null);
    setAsrTurnPersisted(false);
    turnStartedAtRef.current = Date.now();
    lessonRunIdRef.current = `run_${generateClientUUID().replace(/-/g, '').slice(0, 16)}`;
    setBannerNotice(formatMobileLessonCompletionBanner(turns.length));
    setTurnIndex(0);
  }, [turns.length]);

  const advanceToNextLessonTurn = useCallback(
    (verdictForBanner: PronunciationVerdictType) => {
      if (verdictForBanner !== 'CORRECT' && activeTurn) {
        missedTurnsRef.current = appendUniqueMobileMissedTurn(
          missedTurnsRef.current,
          activeTurn,
          2,
        );
      }
      const isLastTurn = turnIndex + 1 >= turns.length;
      setLastPronunciation(null);
      setAsrVerdict(null);
      setAsrTurnPersisted(false);
      turnStartedAtRef.current = Date.now();
      if (isLastTurn) {
        const pendingRepairs = missedTurnsRef.current.slice(0, 2);
        if (pendingRepairs.length > 0) {
          repairRunIdRef.current = `rep_${generateClientUUID().replace(/-/g, '').slice(0, 16)}`;
          repairTurnStartedAtRef.current = Date.now();
          playbackRateRef.current = 0.8;
          setPlaybackRate(0.8);
          setRepairQueue(pendingRepairs);
          setRepairIndex(0);
          setBannerNotice(
            `Mình cùng ôn lại từ chưa tròn (${pendingRepairs.length} từ) ở nhịp chậm 0,8× để nhận thêm +${MOBILE_MISTAKE_REPAIR_BONUS_XP} hạt nắng nhé!`,
          );
          return;
        }
        finishLessonCycleToTurnZero();
      } else {
        setBannerNotice(
          verdictForBanner === 'CORRECT'
            ? 'Âm tiết sáng rõ lắm! Mình bước sang lượt tiếp theo nhé!'
            : 'Con đã rất cố gắng! Thẻ này sẽ quay lại ôn nhẹ nhàng cùng con.',
        );
        setTurnIndex(prev => prev + 1);
      }
    },
    [activeTurn, finishLessonCycleToTurnZero, turnIndex, turns.length],
  );

  const persistLessonTurn = useCallback(
    async (
      verdict: PronunciationVerdictType,
      options?: { advanceOnSuccess?: boolean; durationOverrideSec?: number },
    ): Promise<boolean> => {
      if (!dailyPath || !activeTurn) return false;
      const isLastTurn = turnIndex + 1 >= turns.length;
      const elapsedTurnSec =
        options?.durationOverrideSec ??
        Math.min(180, Math.max(1, Math.round((Date.now() - turnStartedAtRef.current) / 1000)));
      const idempotencyKey = buildMobileLessonTurnIdempotencyKey(
        lessonRunIdRef.current,
        turnIndex,
      );
      const payload = buildMobileDailyTurnPayload({
        exerciseId: activeTurn.exercise.id,
        targetText: activeTurn.exercise.targetText,
        verdict,
        durationSeconds: elapsedTurnSec,
        source: 'DAILY_LESSON',
        lessonCompleted: isLastTurn,
        idempotencyKey,
        unitId: dailyPath.todayLesson.unitId,
        ...(verdict === 'CONFUSED'
          ? { confusedGroup: activeTurn.exercise.phonologicalPair }
          : {}),
      });
      const outcome = await sharedMobilePendingTurnQueue.submitOrEnqueue({
        api,
        childId,
        dataEpoch: childDataEpoch,
        payload,
        onBackgroundSynced: applySyncedTurnStats,
      });
      if (unmountedRef.current) return false;
      if (outcome.status === 'SYNCED') {
        applySyncedTurnStats(outcome.response);
        if (options?.advanceOnSuccess !== false) {
          advanceToNextLessonTurn(verdict);
        }
        return true;
      }
      if (outcome.status === 'QUEUED') {
        if (options?.advanceOnSuccess !== false) {
          advanceToNextLessonTurn(verdict);
        }
        return true;
      }
      setErrorMsg(resolveMobileErrorMessageVi(outcome.code));
      return false;
    },
    [
      activeTurn,
      advanceToNextLessonTurn,
      api,
      applySyncedTurnStats,
      childDataEpoch,
      childId,
      dailyPath,
      turnIndex,
      turns.length,
    ],
  );

  const submitLessonTurnVerdict = useCallback(
    async (verdict: PronunciationVerdictType) => {
      if (!dailyPath || !activeTurn || submitting) return;
      // R5 P2-3: Never allow manual button taps to overwrite an already-evaluated ASR verdict;
      // always persist/advance using the ASR verdict when available.
      const effectiveVerdict = asrVerdict ?? verdict;
      if (asrVerdict && asrTurnPersisted) {
        advanceToNextLessonTurn(asrVerdict);
        return;
      }
      setSubmitting(true);
      setErrorMsg('');
      try {
        await persistLessonTurn(effectiveVerdict, { advanceOnSuccess: true });
      } catch (err) {
        if (!unmountedRef.current) {
          const code = err instanceof Error ? err.message : 'NETWORK_UNAVAILABLE';
          setErrorMsg(resolveMobileErrorMessageVi(code));
        }
      } finally {
        if (!unmountedRef.current) {
          setSubmitting(false);
        }
      }
    },
    [
      activeTurn,
      advanceToNextLessonTurn,
      asrTurnPersisted,
      asrVerdict,
      dailyPath,
      persistLessonTurn,
      submitting,
    ],
  );

  const toggleVoiceRecordingForTurn = useCallback(async () => {
    if (!activeTurn || submitting) return;
    if (isRecordingVoice) {
      clearRecordingCapTimer();
      activeRecordingTargetRef.current = null;
      intentionalStopRef.current = true;
      setSubmitting(true);
      let recordedUri: string | null = null;
      try {
        const status = recorder.getStatus();
        if (status.isRecording || status.canRecord) {
          await recorder.stop();
        }
        intentionalStopRef.current = false;
        recordedUri = recorder.uri ?? recorder.getStatus().url ?? null;
        setIsRecordingVoice(false);
        await setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
        if (!recordedUri) {
          setBannerNotice('Micro chưa thu kịp tiếng nói — mình bấm thu lại gần micro hơn nhé!');
          return;
        }
        const rawVoice = await api.request(
          `/children/${childId}/game-voice-turn?exerciseId=${encodeURIComponent(activeTurn.exercise.id)}&game=G1`,
          'POST',
          { recordingUri: recordedUri },
        );
        if (unmountedRef.current) return;
        const parsedVoice = GameVoiceTurnResponse.parse(rawVoice);
        setLastPronunciation(parsedVoice.pronunciationScore ?? null);
        const mappedVerdict: PronunciationVerdictType =
          parsedVoice.pronunciationScore?.overallVerdict ??
          mapMobileGameOutcomeToDailyTurn(
            parsedVoice.outcome,
            parsedVoice.focusVerdict ?? null,
          ).verdict;
        setAsrVerdict(mappedVerdict);
        setBannerNotice(
          mappedVerdict === 'CORRECT'
            ? 'Chim Chích nghe rất rõ giọng của con! Bấm Tiếp tục sang lượt mới nhé!'
            : parsedVoice.articulatoryTip,
        );
        try {
          const saved = await persistLessonTurn(mappedVerdict, { advanceOnSuccess: false });
          if (!unmountedRef.current) {
            setAsrTurnPersisted(saved);
          }
        } catch {
          if (!unmountedRef.current) {
            setAsrTurnPersisted(false);
          }
        }
      } catch (err) {
        if (!unmountedRef.current) {
          const code = err instanceof Error ? err.message : 'NETWORK_UNAVAILABLE';
          setErrorMsg(resolveMobileErrorMessageVi(code));
        }
      } finally {
        intentionalStopRef.current = false;
        if (recordedUri) {
          try {
            removeRecording(recordedUri);
          } catch {}
        }
        if (!unmountedRef.current) {
          setSubmitting(false);
        }
      }
      return;
    }

    stopAudio();
    setErrorMsg('');
    try {
      const perm = await AudioModule.getRecordingPermissionsAsync();
      const granted =
        perm.granted || (await AudioModule.requestRecordingPermissionsAsync()).granted;
      if (!granted) {
        setErrorMsg(resolveMobileErrorMessageVi('MIC_PERMISSION_DENIED'));
        return;
      }
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
        shouldPlayInBackground: false,
        interruptionMode: 'doNotMix',
      });
      await recorder.prepareToRecordAsync();
      recorder.record();
      armRecordingCapTimer('LESSON');
      setIsRecordingVoice(true);
      setBannerNotice('Micro đang lắng nghe (tối đa 14 giây) — nói xong bé bấm Gửi giọng nhé!');
    } catch {
      await stopRecorderCleanly();
      setErrorMsg(resolveMobileErrorMessageVi('RECORDER_ERROR'));
    }
  }, [
    activeTurn,
    api,
    armRecordingCapTimer,
    childId,
    clearRecordingCapTimer,
    isRecordingVoice,
    persistLessonTurn,
    recorder,
    stopAudio,
    stopRecorderCleanly,
    submitting,
  ]);

  const handleWordRainCardTap = useCallback(
    (card: (typeof wordRainRound.cards)[number]) => {
      const roundIdxSnapshot = wordRainRoundIdx;
      if (lastTappedWordRainRoundRef.current === roundIdxSnapshot) return;
      lastTappedWordRainRoundRef.current = roundIdxSnapshot;
      const elapsedSeconds = Math.min(
        30,
        Math.max(1, Math.round((Date.now() - wordRainRoundStartedAtRef.current) / 1000)),
      );
      if (card.isTarget) {
        setWordRainCaughtCount(prev => prev + 1);
        setWordRainBanner(`Đón trúng giọt chữ “${wordRainRound.targetWord}” sáng rõ!`);
      } else {
        setWordRainBanner(
          `Mình nghe lại từ “${wordRainRound.targetWord}” (khác với “${card.word}”) ở giọt mưa tiếp theo nhé!`,
        );
      }
      const payload = buildMobileWordRainTapTurnPayload({
        runId: wordRainRunIdRef.current,
        roundIndex: roundIdxSnapshot,
        targetExerciseId: wordRainRound.targetExerciseId,
        targetWord: wordRainRound.targetWord,
        phonemeGroup: wordRainRound.phonemeGroup,
        isTarget: card.isTarget,
        foilHeard: false,
        elapsedSeconds,
      });
      wordRainRoundStartedAtRef.current = Date.now();
      setWordRainRoundIdx(prev => prev + 1);
      void sharedMobilePendingTurnQueue
        .submitOrEnqueue({
          api,
          childId,
          dataEpoch: childDataEpoch,
          payload,
          onBackgroundSynced: applySyncedTurnStats,
        })
        .then(outcome => {
          if (!unmountedRef.current && outcome.status === 'SYNCED') {
            applySyncedTurnStats(outcome.response);
          }
        })
        .catch(() => undefined);
    },
    [api, applySyncedTurnStats, childDataEpoch, childId, wordRainRound, wordRainRoundIdx],
  );

  const advanceOrFinishMistakeRepair = useCallback(() => {
    repairTurnStartedAtRef.current = Date.now();
    if (repairIndex + 1 >= repairQueue.length) {
      finishLessonCycleToTurnZero();
    } else {
      setRepairIndex(prev => prev + 1);
      setBannerNotice(
        `Rất cố gắng! Mình ôn tiếp từ tiếp theo ở nhịp chậm 0,8× để nhận +${MOBILE_MISTAKE_REPAIR_BONUS_XP} hạt nắng nhé!`,
      );
    }
  }, [finishLessonCycleToTurnZero, repairIndex, repairQueue.length]);

  const submitMistakeRepairVerdict = useCallback(
    async (verdict: PronunciationVerdictType) => {
      if (!dailyPath || !activeRepairTurn || submitting) return;
      setSubmitting(true);
      setErrorMsg('');
      try {
        const elapsedSec = Math.min(
          90,
          Math.max(1, Math.round((Date.now() - repairTurnStartedAtRef.current) / 1000)),
        );
        const payload = buildMobileMistakeRepairTurnPayload({
          repairRunId: repairRunIdRef.current,
          repairIndex,
          turn: activeRepairTurn,
          verdict,
          unitId: dailyPath.todayLesson.unitId,
          durationSeconds: elapsedSec,
        });
        const outcome = await sharedMobilePendingTurnQueue.submitOrEnqueue({
          api,
          childId,
          dataEpoch: childDataEpoch,
          payload,
          onBackgroundSynced: applySyncedTurnStats,
        });
        if (unmountedRef.current) return;
        if (outcome.status === 'SYNCED') {
          applySyncedTurnStats(outcome.response);
          advanceOrFinishMistakeRepair();
          return;
        }
        if (outcome.status === 'QUEUED') {
          advanceOrFinishMistakeRepair();
          return;
        }
        setErrorMsg(resolveMobileErrorMessageVi(outcome.code));
      } catch (err) {
        if (!unmountedRef.current) {
          const code = err instanceof Error ? err.message : 'NETWORK_UNAVAILABLE';
          setErrorMsg(resolveMobileErrorMessageVi(code));
        }
      } finally {
        if (!unmountedRef.current) {
          setSubmitting(false);
        }
      }
    },
    [
      activeRepairTurn,
      advanceOrFinishMistakeRepair,
      api,
      applySyncedTurnStats,
      childDataEpoch,
      childId,
      dailyPath,
      repairIndex,
      submitting,
    ],
  );

  const toggleRepairVoiceRecording = useCallback(async () => {
    if (!activeRepairTurn || !dailyPath || submitting) return;
    if (isRecordingRepairVoice) {
      clearRecordingCapTimer();
      activeRecordingTargetRef.current = null;
      intentionalStopRef.current = true;
      setSubmitting(true);
      let recordedUri: string | null = null;
      try {
        const status = recorder.getStatus();
        if (status.isRecording || status.canRecord) {
          await recorder.stop();
        }
        intentionalStopRef.current = false;
        recordedUri = recorder.uri ?? recorder.getStatus().url ?? null;
        setIsRecordingRepairVoice(false);
        await setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
        if (!recordedUri) {
          setBannerNotice('Micro chưa thu kịp tiếng nói — mình bấm thu lại gần micro hơn nhé!');
          return;
        }
        const rawVoice = await api.request(
          `/children/${childId}/game-voice-turn?exerciseId=${encodeURIComponent(activeRepairTurn.exercise.id)}&game=G1`,
          'POST',
          { recordingUri: recordedUri },
        );
        if (unmountedRef.current) return;
        const parsedVoice = GameVoiceTurnResponse.parse(rawVoice);
        const mappedVerdict: PronunciationVerdictType =
          parsedVoice.pronunciationScore?.overallVerdict ??
          mapMobileGameOutcomeToDailyTurn(
            parsedVoice.outcome,
            parsedVoice.focusVerdict ?? null,
          ).verdict;
        const elapsedSec = Math.min(
          90,
          Math.max(1, Math.round((Date.now() - repairTurnStartedAtRef.current) / 1000)),
        );
        const payload = buildMobileMistakeRepairTurnPayload({
          repairRunId: repairRunIdRef.current,
          repairIndex,
          turn: activeRepairTurn,
          verdict: mappedVerdict,
          unitId: dailyPath.todayLesson.unitId,
          durationSeconds: elapsedSec,
        });
        const outcome = await sharedMobilePendingTurnQueue.submitOrEnqueue({
          api,
          childId,
          dataEpoch: childDataEpoch,
          payload,
          onBackgroundSynced: applySyncedTurnStats,
        });
        if (!unmountedRef.current && outcome.status === 'SYNCED') {
          applySyncedTurnStats(outcome.response);
        }
        if (!unmountedRef.current) {
          advanceOrFinishMistakeRepair();
        }
      } catch (err) {
        if (!unmountedRef.current) {
          const code = err instanceof Error ? err.message : 'NETWORK_UNAVAILABLE';
          setErrorMsg(resolveMobileErrorMessageVi(code));
        }
      } finally {
        intentionalStopRef.current = false;
        if (recordedUri) {
          try {
            removeRecording(recordedUri);
          } catch {}
        }
        if (!unmountedRef.current) {
          setSubmitting(false);
        }
      }
      return;
    }

    stopAudio();
    setErrorMsg('');
    try {
      const perm = await AudioModule.getRecordingPermissionsAsync();
      const granted =
        perm.granted || (await AudioModule.requestRecordingPermissionsAsync()).granted;
      if (!granted) {
        setErrorMsg(resolveMobileErrorMessageVi('MIC_PERMISSION_DENIED'));
        return;
      }
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
        shouldPlayInBackground: false,
        interruptionMode: 'doNotMix',
      });
      await recorder.prepareToRecordAsync();
      recorder.record();
      armRecordingCapTimer('REPAIR');
      setIsRecordingRepairVoice(true);
      setBannerNotice('Micro đang lắng nghe (tối đa 14 giây) — đọc xong từ ôn bé bấm Gửi giọng nhé!');
    } catch {
      await stopRecorderCleanly();
      setErrorMsg(resolveMobileErrorMessageVi('RECORDER_ERROR'));
    }
  }, [
    activeRepairTurn,
    advanceOrFinishMistakeRepair,
    api,
    applySyncedTurnStats,
    armRecordingCapTimer,
    childDataEpoch,
    childId,
    clearRecordingCapTimer,
    dailyPath,
    isRecordingRepairVoice,
    recorder,
    repairIndex,
    stopAudio,
    stopRecorderCleanly,
    submitting,
  ]);

  const toggleWordRainVoiceRecording = useCallback(async () => {
    if (submitting) return;
    if (isRecordingWordRainVoice) {
      clearRecordingCapTimer();
      activeRecordingTargetRef.current = null;
      intentionalStopRef.current = true;
      setSubmitting(true);
      setErrorMsg('');
      const roundSnapshot = wordRainRound;
      const roundIdxSnapshot = wordRainRoundIdx;
      let recordedUri: string | null = null;
      try {
        const status = recorder.getStatus();
        if (status.isRecording || status.canRecord) {
          await recorder.stop();
        }
        intentionalStopRef.current = false;
        recordedUri = recorder.uri ?? recorder.getStatus().url ?? null;
        setIsRecordingWordRainVoice(false);
        await setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
        if (!recordedUri) {
          setWordRainBanner('Micro chưa nghe kịp — bé bấm mở micro và đọc to giọt chữ nhé!');
          return;
        }
        const quickEndpoint = buildMobileWordRainQuickEndpoint(childId, roundSnapshot);
        const rawQuick = await api.request(quickEndpoint, 'POST', {
          recordingUri: recordedUri,
        });
        if (unmountedRef.current) return;
        const voiceOutcome = resolveMobileWordRainQuickVoiceOutcome(rawQuick, roundSnapshot);
        if (lastTappedWordRainRoundRef.current !== roundIdxSnapshot) {
          lastTappedWordRainRoundRef.current = roundIdxSnapshot;
          const elapsedSeconds = Math.min(
            30,
            Math.max(1, Math.round((Date.now() - wordRainRoundStartedAtRef.current) / 1000)),
          );
          if (voiceOutcome.caughtTarget) {
            setWordRainCaughtCount(prev => prev + 1);
          }
          setWordRainBanner(voiceOutcome.bannerVi);
          const payload = buildMobileWordRainTapTurnPayload({
            runId: wordRainRunIdRef.current,
            roundIndex: roundIdxSnapshot,
            targetExerciseId: roundSnapshot.targetExerciseId,
            targetWord: roundSnapshot.targetWord,
            phonemeGroup: roundSnapshot.phonemeGroup,
            isTarget: voiceOutcome.caughtTarget,
            foilHeard: voiceOutcome.foilHeard,
            elapsedSeconds,
          });
          wordRainRoundStartedAtRef.current = Date.now();
          setWordRainRoundIdx(prev => prev + 1);
          void sharedMobilePendingTurnQueue
            .submitOrEnqueue({
              api,
              childId,
              dataEpoch: childDataEpoch,
              payload,
              onBackgroundSynced: applySyncedTurnStats,
            })
            .then(outcome => {
              if (!unmountedRef.current && outcome.status === 'SYNCED') {
                applySyncedTurnStats(outcome.response);
              }
            })
            .catch(() => undefined);
        }
      } catch (err) {
        if (!unmountedRef.current) {
          const code = err instanceof Error ? err.message : 'NETWORK_UNAVAILABLE';
          setErrorMsg(resolveMobileErrorMessageVi(code));
        }
      } finally {
        intentionalStopRef.current = false;
        if (recordedUri) {
          try {
            removeRecording(recordedUri);
          } catch {}
        }
        if (!unmountedRef.current) {
          setSubmitting(false);
        }
      }
      return;
    }

    stopAudio();
    setErrorMsg('');
    try {
      const perm = await AudioModule.getRecordingPermissionsAsync();
      const granted =
        perm.granted || (await AudioModule.requestRecordingPermissionsAsync()).granted;
      if (!granted) {
        setErrorMsg(resolveMobileErrorMessageVi('MIC_PERMISSION_DENIED'));
        return;
      }
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
        shouldPlayInBackground: false,
        interruptionMode: 'doNotMix',
      });
      await recorder.prepareToRecordAsync();
      recorder.record();
      armRecordingCapTimer('WORD_RAIN');
      setIsRecordingWordRainVoice(true);
      setWordRainBanner('Micro đang lắng nghe (tối đa 14 giây) — đọc xong giọt chữ bé bấm Gửi giọng nhé!');
    } catch {
      await stopRecorderCleanly();
      setErrorMsg(resolveMobileErrorMessageVi('RECORDER_ERROR'));
    }
  }, [
    api,
    applySyncedTurnStats,
    armRecordingCapTimer,
    childDataEpoch,
    childId,
    clearRecordingCapTimer,
    isRecordingWordRainVoice,
    recorder,
    stopAudio,
    stopRecorderCleanly,
    submitting,
    wordRainRound,
    wordRainRoundIdx,
  ]);

  const handleNonLaJumpActionTap = useCallback(
    (chosenAction: MobileNonLaJumpAction) => {
      const roundIdxSnapshot = nonLaJumpRoundIdx;
      if (lastActedNonLaJumpRoundRef.current === roundIdxSnapshot) return;
      lastActedNonLaJumpRoundRef.current = roundIdxSnapshot;
      const cleared = chosenAction === nonLaJumpRound.requiredAction;
      const elapsedSeconds = Math.min(
        30,
        Math.max(1, Math.round((Date.now() - nonLaJumpRoundStartedAtRef.current) / 1000)),
      );
      if (cleared) {
        setNonLaJumpClearedCount(prev => prev + 1);
        setNonLaJumpStreak(prev => prev + 1);
        setNonLaJumpBanner(
          `${nonLaJumpRound.actionVerbVi} gọn gàng! Từ mục tiêu: “${nonLaJumpRound.requiredPhrase}”.`,
        );
      } else {
        setNonLaJumpStreak(0);
        setNonLaJumpBanner(
          `Mình nhớ ${nonLaJumpRound.actionVerbVi.toLocaleLowerCase('vi-VN')} với tiếng “${nonLaJumpRound.requiredPhrase}” ở chặng tiếp theo nhé!`,
        );
      }
      const payload = buildMobileNonLaJumpTurnPayload({
        runId: nonLaJumpRunIdRef.current,
        roundIndex: roundIdxSnapshot,
        targetExerciseId: nonLaJumpRound.targetExerciseId,
        requiredPhrase: nonLaJumpRound.requiredPhrase,
        phonemeGroup: nonLaJumpRound.phonemeGroup,
        clearedObstacle: cleared,
        foilHeard: false,
        elapsedSeconds,
      });
      nonLaJumpRoundStartedAtRef.current = Date.now();
      setNonLaJumpRoundIdx(prev => prev + 1);
      void sharedMobilePendingTurnQueue
        .submitOrEnqueue({
          api,
          childId,
          dataEpoch: childDataEpoch,
          payload,
          onBackgroundSynced: applySyncedTurnStats,
        })
        .then(outcome => {
          if (!unmountedRef.current && outcome.status === 'SYNCED') {
            applySyncedTurnStats(outcome.response);
          }
        })
        .catch(() => undefined);
    },
    [api, applySyncedTurnStats, childDataEpoch, childId, nonLaJumpRound, nonLaJumpRoundIdx],
  );

  const toggleNonLaJumpVoiceRecording = useCallback(async () => {
    if (submitting) return;
    if (isRecordingNonLaVoice) {
      clearRecordingCapTimer();
      activeRecordingTargetRef.current = null;
      intentionalStopRef.current = true;
      setSubmitting(true);
      setErrorMsg('');
      const roundSnapshot = nonLaJumpRound;
      const roundIdxSnapshot = nonLaJumpRoundIdx;
      let recordedUri: string | null = null;
      try {
        const status = recorder.getStatus();
        if (status.isRecording || status.canRecord) {
          await recorder.stop();
        }
        intentionalStopRef.current = false;
        recordedUri = recorder.uri ?? recorder.getStatus().url ?? null;
        setIsRecordingNonLaVoice(false);
        await setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
        if (!recordedUri) {
          setNonLaJumpBanner('Micro chưa nghe kịp — bé mở micro và đọc to từ vượt đường làng nhé!');
          return;
        }
        const quickEndpoint = buildMobileNonLaJumpQuickEndpoint(childId, roundSnapshot);
        const rawQuick = await api.request(quickEndpoint, 'POST', {
          recordingUri: recordedUri,
        });
        if (unmountedRef.current) return;
        const voiceOutcome = resolveMobileNonLaJumpQuickVoiceOutcome(rawQuick, roundSnapshot);
        if (lastActedNonLaJumpRoundRef.current !== roundIdxSnapshot) {
          lastActedNonLaJumpRoundRef.current = roundIdxSnapshot;
          const elapsedSeconds = Math.min(
            30,
            Math.max(1, Math.round((Date.now() - nonLaJumpRoundStartedAtRef.current) / 1000)),
          );
          if (voiceOutcome.clearedObstacle) {
            setNonLaJumpClearedCount(prev => prev + 1);
            setNonLaJumpStreak(prev => prev + 1);
          } else {
            setNonLaJumpStreak(0);
          }
          setNonLaJumpBanner(voiceOutcome.bannerVi);
          const payload = buildMobileNonLaJumpTurnPayload({
            runId: nonLaJumpRunIdRef.current,
            roundIndex: roundIdxSnapshot,
            targetExerciseId: roundSnapshot.targetExerciseId,
            requiredPhrase: roundSnapshot.requiredPhrase,
            phonemeGroup: roundSnapshot.phonemeGroup,
            clearedObstacle: voiceOutcome.clearedObstacle,
            foilHeard: voiceOutcome.foilHeard,
            elapsedSeconds,
          });
          nonLaJumpRoundStartedAtRef.current = Date.now();
          setNonLaJumpRoundIdx(prev => prev + 1);
          void sharedMobilePendingTurnQueue
            .submitOrEnqueue({
              api,
              childId,
              dataEpoch: childDataEpoch,
              payload,
              onBackgroundSynced: applySyncedTurnStats,
            })
            .then(outcome => {
              if (!unmountedRef.current && outcome.status === 'SYNCED') {
                applySyncedTurnStats(outcome.response);
              }
            })
            .catch(() => undefined);
        }
      } catch (err) {
        if (!unmountedRef.current) {
          const code = err instanceof Error ? err.message : 'NETWORK_UNAVAILABLE';
          setErrorMsg(resolveMobileErrorMessageVi(code));
        }
      } finally {
        intentionalStopRef.current = false;
        if (recordedUri) {
          try {
            removeRecording(recordedUri);
          } catch {}
        }
        if (!unmountedRef.current) {
          setSubmitting(false);
        }
      }
      return;
    }

    stopAudio();
    setErrorMsg('');
    try {
      const perm = await AudioModule.getRecordingPermissionsAsync();
      const granted =
        perm.granted || (await AudioModule.requestRecordingPermissionsAsync()).granted;
      if (!granted) {
        setErrorMsg(resolveMobileErrorMessageVi('MIC_PERMISSION_DENIED'));
        return;
      }
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
        shouldPlayInBackground: false,
        interruptionMode: 'doNotMix',
      });
      await recorder.prepareToRecordAsync();
      recorder.record();
      armRecordingCapTimer('NON_LA_JUMP');
      setIsRecordingNonLaVoice(true);
      setNonLaJumpBanner('Micro đang lắng nghe (tối đa 14 giây) — đọc xong từ vượt chướng ngại bé bấm Gửi nhé!');
    } catch {
      await stopRecorderCleanly();
      setErrorMsg(resolveMobileErrorMessageVi('RECORDER_ERROR'));
    }
  }, [
    api,
    applySyncedTurnStats,
    armRecordingCapTimer,
    childDataEpoch,
    childId,
    clearRecordingCapTimer,
    isRecordingNonLaVoice,
    nonLaJumpRound,
    nonLaJumpRoundIdx,
    recorder,
    stopAudio,
    stopRecorderCleanly,
    submitting,
  ]);

  useEffect(() => {
    autoStopCallbackRef.current = target => {
      if (target === 'LESSON') {
        void toggleVoiceRecordingForTurn();
      } else if (target === 'REPAIR') {
        void toggleRepairVoiceRecording();
      } else if (target === 'WORD_RAIN') {
        void toggleWordRainVoiceRecording();
      } else if (target === 'NON_LA_JUMP') {
        void toggleNonLaJumpVoiceRecording();
      }
    };
  }, [
    toggleNonLaJumpVoiceRecording,
    toggleRepairVoiceRecording,
    toggleVoiceRecordingForTurn,
    toggleWordRainVoiceRecording,
  ]);

  const listenSelectChoices = useMemo(() => {
    if (!activeTurn) return [];
    const target = activeTurn.exercise.targetText;
    const foil = activeTurn.exercise.minimalPairText || 'lá non';
    const isEvenTurn = (turnIndex & 1) === 0;
    return isEvenTurn
      ? [
          { label: target, isTarget: true },
          { label: foil, isTarget: false },
        ]
      : [
          { label: foil, isTarget: false },
          { label: target, isTarget: true },
        ];
  }, [activeTurn, turnIndex]);

  const resolvedLessonImage = resolveMobileAssetUrl(
    activeTurn?.exercise.promptImage,
    apiBaseUrl ?? API_BASE,
    Platform.OS,
  );
  const canRenderLessonImage =
    Boolean(resolvedLessonImage) &&
    !(Platform.OS !== 'web' && resolvedLessonImage?.toLowerCase().endsWith('.svg'));

  return (
    <View
      testID="mobile.dailyPath.root"
      style={{
        padding: tokens.spacing[4],
        borderRadius: tokens.radius.xl,
        backgroundColor: tokens.hsl(tokens.themes.child.surface),
        borderWidth: 1,
        borderColor: tokens.hsl(tokens.themes.child.border),
        gap: tokens.spacing[3],
      }}
    >
      <View style={{ gap: 4 }}>
        <Text
          style={{
            fontFamily: tokens.typography.fonts.ui,
            fontSize: 14,
            letterSpacing: 0.8,
            color: tokens.hsl(tokens.themes.child.textMuted),
          }}
        >
          LỘ TRÌNH HÔM NAY · ÔN LẶP NGẮT QUÃNG 5 HỘP
        </Text>
        <Text
          maxFontSizeMultiplier={tokens.typography.maxFontScale.child}
          style={{
            fontFamily: tokens.typography.fonts.reading,
            fontSize: 22,
            fontWeight: '700',
            color: tokens.hsl(tokens.themes.child.text),
          }}
        >
          Hành trình luyện nói {childNickname ? `của ${childNickname}` : 'cùng Chim Chích'}
        </Text>
      </View>

      {pendingSyncCount > 0 && (
        <View
          testID="mobile.dailyPath.pendingSyncBadge"
          style={{
            paddingVertical: 10,
            paddingHorizontal: 12,
            borderRadius: tokens.radius.lg,
            backgroundColor: '#FFFBEB',
            borderWidth: 1,
            borderColor: '#FDE68A',
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          <Text
            style={{
              fontFamily: tokens.typography.fonts.ui,
              fontSize: 13,
              fontWeight: '700',
              color: MOBILE_AA_COLORS.stateTechInk,
              flexShrink: 1,
            }}
          >
            Đang giữ tạm {pendingSyncCount} lượt luyện trên máy · Tự đồng bộ khi mạng ổn định
          </Text>
          <Pressable
            testID="mobile.dailyPath.flushSyncBtn"
            accessibilityRole="button"
            accessibilityState={{ disabled: flushingSync }}
            disabled={flushingSync}
            onPress={() => {
              void flushPendingTurns(true);
            }}
            style={{
              minHeight: 48,
              paddingHorizontal: 14,
              borderRadius: tokens.radius.md,
              backgroundColor: MOBILE_AA_COLORS.brandTealSolid,
              justifyContent: 'center',
              alignItems: 'center',
              opacity: flushingSync ? 0.6 : 1,
            }}
          >
            <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 13 }}>
              {flushingSync ? 'Đang đồng bộ…' : 'Đồng bộ ngay'}
            </Text>
          </Pressable>
        </View>
      )}

      {summaryView && (
        <View
          testID="mobile.dailyPath.summary"
          style={{
            padding: 14,
            borderRadius: tokens.radius.lg,
            backgroundColor: tokens.hsl(tokens.themes.child.surfaceRaised),
            borderWidth: 1,
            borderColor: tokens.hsl(tokens.themes.child.border),
            gap: 6,
          }}
        >
          <Text style={{ fontWeight: '800', fontSize: 18, color: MOBILE_AA_COLORS.brandTealSolid }}>
            {summaryView.headlineVi}
          </Text>
          <Text style={{ fontSize: 16, color: tokens.hsl(tokens.themes.child.text) }}>
            {summaryView.xpBadgeVi}
          </Text>
          <Text style={{ fontSize: 16, color: tokens.hsl(tokens.themes.child.textMuted) }}>
            {summaryView.freezeBadgeVi} · {summaryView.reviewBadgeVi}
          </Text>
          {dailyPath?.ethnicMinorityBreakdown && (
            <View
              testID="mobile.dailyPath.ethnicBreakdown"
              style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 }}
            >
              <View
                style={{
                  paddingVertical: 4,
                  paddingHorizontal: 10,
                  borderRadius: tokens.radius.sm,
                  backgroundColor: '#E0F2FE',
                }}
              >
                <Text style={{ fontWeight: '700', fontSize: 12, color: '#0369A1' }}>
                  6 Thanh điệu:{' '}
                  {MOBILE_DAILY_MASTERY_LABELS[dailyPath.ethnicMinorityBreakdown.toneMastery]}
                </Text>
              </View>
              <View
                style={{
                  paddingVertical: 4,
                  paddingHorizontal: 10,
                  borderRadius: tokens.radius.sm,
                  backgroundColor: '#DCFCE7',
                }}
              >
                <Text style={{ fontWeight: '700', fontSize: 12, color: '#166534' }}>
                  Âm cuối:{' '}
                  {
                    MOBILE_DAILY_MASTERY_LABELS[
                      dailyPath.ethnicMinorityBreakdown.finalConsonantMastery
                    ]
                  }
                </Text>
              </View>
            </View>
          )}
        </View>
      )}

      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <Pressable
          testID="mobile.dailyPath.mode.LESSON"
          accessibilityRole="button"
          accessibilityState={{ selected: subMode === 'LESSON' }}
          onPress={() => {
            stopAudio();
            void stopRecorderCleanly();
            turnStartedAtRef.current = Date.now();
            setSubMode('LESSON');
          }}
          style={{
            minHeight: 48,
            paddingHorizontal: 14,
            borderRadius: tokens.radius.md,
            backgroundColor:
              subMode === 'LESSON'
                ? '#B43413'
                : tokens.hsl(tokens.themes.child.surfaceRaised),
            justifyContent: 'center',
            flexGrow: 1,
            alignItems: 'center',
          }}
        >
          <Text
            style={{
              fontWeight: '700',
              color: subMode === 'LESSON' ? '#FFFFFF' : tokens.hsl(tokens.themes.child.text),
            }}
          >
            {formatMobileLessonTurnCountTabLabel(turns.length)}
          </Text>
        </Pressable>
        <Pressable
          testID="mobile.dailyPath.mode.WORD_RAIN"
          accessibilityRole="button"
          accessibilityState={{ selected: subMode === 'WORD_RAIN' }}
          onPress={() => {
            stopAudio();
            void stopRecorderCleanly();
            wordRainRoundStartedAtRef.current = Date.now();
            setSubMode('WORD_RAIN');
          }}
          style={{
            minHeight: 48,
            paddingHorizontal: 14,
            borderRadius: tokens.radius.md,
            backgroundColor:
              subMode === 'WORD_RAIN'
                ? MOBILE_AA_COLORS.brandSkySolid
                : tokens.hsl(tokens.themes.child.surfaceRaised),
            justifyContent: 'center',
            flexGrow: 1,
            alignItems: 'center',
          }}
        >
          <Text
            style={{
              fontWeight: '700',
              color: subMode === 'WORD_RAIN' ? '#FFFFFF' : tokens.hsl(tokens.themes.child.text),
            }}
          >
            Mưa Chữ hứng giọt từ
          </Text>
        </Pressable>
        <Pressable
          testID="mobile.dailyPath.mode.NON_LA_JUMP"
          accessibilityRole="button"
          accessibilityState={{ selected: subMode === 'NON_LA_JUMP' }}
          onPress={() => {
            stopAudio();
            void stopRecorderCleanly();
            nonLaJumpRoundStartedAtRef.current = Date.now();
            setSubMode('NON_LA_JUMP');
          }}
          style={{
            minHeight: 48,
            paddingHorizontal: 14,
            borderRadius: tokens.radius.md,
            backgroundColor:
              subMode === 'NON_LA_JUMP'
                ? MOBILE_AA_COLORS.brandTealSolid
                : tokens.hsl(tokens.themes.child.surfaceRaised),
            justifyContent: 'center',
            flexGrow: 1,
            alignItems: 'center',
          }}
        >
          <Text
            style={{
              fontWeight: '700',
              color: subMode === 'NON_LA_JUMP' ? '#FFFFFF' : tokens.hsl(tokens.themes.child.text),
            }}
          >
            Nhảy Nón Lá
          </Text>
        </Pressable>
        <Pressable
          testID="mobile.dailyPath.speedToggle"
          accessibilityRole="button"
          accessibilityLabel={playbackRate === 0.8 ? 'Tốc độ mẫu chậm 0,8×' : 'Tốc độ mẫu nhịp 1,0×'}
          accessibilityState={{ selected: playbackRate === 0.8 }}
          onPress={handleTogglePlaybackRate}
          style={{
            minHeight: 48,
            paddingHorizontal: 14,
            borderRadius: tokens.radius.md,
            borderWidth: 1.5,
            borderColor:
              playbackRate === 0.8
                ? MOBILE_AA_COLORS.brandTealSolid
                : tokens.hsl(tokens.themes.child.border),
            backgroundColor:
              playbackRate === 0.8
                ? '#CCFBF1'
                : tokens.hsl(tokens.themes.child.surfaceRaised),
            justifyContent: 'center',
            alignItems: 'center',
          }}
        >
          <Text
            style={{
              fontWeight: '700',
              color:
                playbackRate === 0.8
                  ? '#115E59'
                  : tokens.hsl(tokens.themes.child.text),
            }}
          >
            {playbackRate === 0.8 ? 'Chậm 0,8×' : 'Nhịp 1,0×'}
          </Text>
        </Pressable>
      </View>

      {errorMsg !== '' && (
        <Text
          accessibilityRole="alert"
          style={{
            padding: 16,
            borderRadius: tokens.radius.md,
            backgroundColor: '#FEF2F2',
            color: '#991B1B',
            fontSize: 16,
            lineHeight: 24,
          }}
        >
          {resolveMobileErrorMessageVi(errorMsg)}
        </Text>
      )}

      {loading && !dailyPath ? (
        <Text style={{ padding: 12, fontSize: 18 }}>Đang mở lộ trình hôm nay cho bé…</Text>
      ) : !dailyPath ? (
        <View
          testID="mobile.dailyPath.emptyOrError"
          style={{
            padding: 16,
            borderRadius: tokens.radius.lg,
            backgroundColor: tokens.hsl(tokens.themes.child.surfaceRaised),
            borderWidth: 1,
            borderColor: tokens.hsl(tokens.themes.child.border),
            gap: 12,
          }}
        >
          <Text style={{ fontSize: 18, lineHeight: 26, color: tokens.hsl(tokens.themes.child.text) }}>
            Chưa mở được lộ trình hôm nay. Kiểm tra kết nối rồi bấm tải lại nhé.
          </Text>
          <Pressable
            testID="mobile.dailyPath.reloadBtn"
            accessibilityRole="button"
            disabled={loading}
            onPress={() => {
              void loadDailyPath(selectedUnitId);
            }}
            style={{
              minHeight: 48,
              paddingHorizontal: 16,
              borderRadius: tokens.radius.md,
              backgroundColor: MOBILE_AA_COLORS.brandTealSolid,
              justifyContent: 'center',
              alignItems: 'center',
            }}
          >
            <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 16 }}>
              Tải lại lộ trình
            </Text>
          </Pressable>
        </View>
      ) : subMode === 'WORD_RAIN' ? (
        <View
          testID="mobile.wordRain.panel"
          style={{
            padding: 16,
            borderRadius: tokens.radius.lg,
            backgroundColor: '#F0F9FF',
            borderWidth: 1,
            borderColor: '#BAE6FD',
            gap: 12,
          }}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
            <Text style={{ fontWeight: '800', fontSize: 18, color: '#0C4A6E' }}>
              Mưa Chữ · Đón giọt từ đúng âm
            </Text>
            <Text testID="mobile.wordRain.caughtCount" style={{ fontWeight: '700', color: '#0369A1' }}>
              Giọt chữ tỏa sáng: {wordRainCaughtCount}
            </Text>
          </View>
          <Text style={{ fontSize: 18, lineHeight: 26, color: '#0F172A' }}>{wordRainBanner}</Text>
          <Text style={{ fontSize: 16, lineHeight: 24, color: '#334155' }}>
            Nhóm âm: {wordRainRound.phonemeGroup} · {wordRainRound.articulatoryHint}
          </Text>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            <Pressable
              testID="mobile.wordRain.playAudio"
              accessibilityRole="button"
              onPress={() => void playModelAudioPath(wordRainRound.modelAudio)}
              style={{
                minHeight: 52,
                borderRadius: tokens.radius.md,
                backgroundColor: MOBILE_AA_COLORS.brandSkySolid,
                justifyContent: 'center',
                alignItems: 'center',
                paddingHorizontal: 16,
                flexGrow: 1,
              }}
            >
              <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 16 }}>
                Nghe giọng mẫu giọt chữ cần đón
              </Text>
            </Pressable>
            <Pressable
              testID="mobile.wordRain.recordVoice"
              accessibilityRole="button"
              accessibilityState={{ disabled: submitting }}
              disabled={submitting}
              onPress={() => void toggleWordRainVoiceRecording()}
              style={{
                minHeight: 64,
                borderRadius: tokens.radius.lg,
                backgroundColor: '#B43413',
                justifyContent: 'center',
                alignItems: 'center',
                paddingHorizontal: 16,
                flexGrow: 1,
                opacity: submitting ? 0.6 : 1,
              }}
            >
              <Text maxFontSizeMultiplier={tokens.typography.maxFontScale.child} style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 18 }}>
                {isRecordingWordRainVoice
                  ? 'Đang thu giọng · Bấm đón chữ'
                  : 'Mở micro đọc đón giọt chữ'}
              </Text>
            </Pressable>
          </View>

          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            {wordRainRound.cards.map(card => (
              <Pressable
                key={card.cardId}
                testID={`mobile.wordRain.card.${card.lane}`}
                accessibilityRole="button"
                onPress={() => handleWordRainCardTap(card)}
                style={{
                  minHeight: 68,
                  paddingVertical: 12,
                  paddingHorizontal: 14,
                  borderRadius: tokens.radius.lg,
                  backgroundColor: '#FFFFFF',
                  borderWidth: 1.5,
                  borderColor: '#0284C7',
                  justifyContent: 'center',
                  alignItems: 'center',
                  flexGrow: 1,
                }}
              >
                <Text style={{ fontSize: 20, fontWeight: '800', color: '#0C4A6E' }}>
                  {card.word}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : subMode === 'NON_LA_JUMP' ? (
        <View
          testID="mobile.nonLaJump.panel"
          style={{
            padding: 16,
            borderRadius: tokens.radius.lg,
            backgroundColor: '#ECFDF5',
            borderWidth: 1,
            borderColor: '#A7F3D0',
            gap: 12,
          }}
        >
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 6,
            }}
          >
            <Text style={{ fontWeight: '800', fontSize: 18, color: '#064E3B' }}>
              Nhảy Nón Lá · Vượt đường làng
            </Text>
            <Text
              testID="mobile.nonLaJump.clearedCount"
              style={{ fontWeight: '700', color: '#0F766E' }}
            >
              Chặng vượt qua: {nonLaJumpClearedCount} · Chuỗi: {nonLaJumpStreak}
            </Text>
          </View>

          <Text style={{ fontSize: 18, lineHeight: 26, color: '#0F172A' }}>{nonLaJumpBanner}</Text>

          <View
            style={{
              padding: 12,
              borderRadius: tokens.radius.md,
              backgroundColor: '#FFFFFF',
              borderWidth: 1,
              borderColor: '#6EE7B7',
              gap: 4,
            }}
          >
            <Text style={{ fontSize: 14, fontWeight: '800', color: '#0F766E' }}>
              Chướng ngại phía trước: {nonLaJumpRound.obstacleLabelVi} ({nonLaJumpRound.actionVerbVi})
            </Text>
            <Text
              testID="mobile.nonLaJump.requiredPhrase"
              maxFontSizeMultiplier={tokens.typography.maxFontScale.child}
              style={{ fontSize: 24, fontWeight: '800', color: '#064E3B' }}
            >
              {nonLaJumpRound.requiredPhrase}
            </Text>
            <Text style={{ fontSize: 16, lineHeight: 24, color: '#334155' }}>
              Nhóm âm: {nonLaJumpRound.phonemeGroup} · {nonLaJumpRound.articulatoryHint}
            </Text>
          </View>

          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            {nonLaJumpRound.modelAudio && (
              <Pressable
                testID="mobile.nonLaJump.playAudio"
                accessibilityRole="button"
                onPress={() => void playModelAudioPath(nonLaJumpRound.modelAudio)}
                style={{
                  minHeight: 52,
                  borderRadius: tokens.radius.md,
                  backgroundColor: MOBILE_AA_COLORS.brandSkySolid,
                  justifyContent: 'center',
                  alignItems: 'center',
                  paddingHorizontal: 16,
                  flexGrow: 1,
                }}
              >
                <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 16 }}>
                  Nghe mẫu từ vượt đường làng
                </Text>
              </Pressable>
            )}
            <Pressable
              testID="mobile.nonLaJump.recordVoice"
              accessibilityRole="button"
              accessibilityState={{ disabled: submitting }}
              disabled={submitting}
              onPress={() => void toggleNonLaJumpVoiceRecording()}
              style={{
                minHeight: 64,
                borderRadius: tokens.radius.lg,
                backgroundColor: '#B43413',
                justifyContent: 'center',
                alignItems: 'center',
                paddingHorizontal: 16,
                flexGrow: 1,
                opacity: submitting ? 0.6 : 1,
              }}
            >
              <Text maxFontSizeMultiplier={tokens.typography.maxFontScale.child} style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 18 }}>
                {isRecordingNonLaVoice
                  ? 'Đang nghe giọng · Bấm vượt chặng'
                  : 'Mở micro đọc vượt chướng ngại'}
              </Text>
            </Pressable>
          </View>

          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            <Pressable
              testID="mobile.nonLaJump.action.JUMP"
              accessibilityRole="button"
              onPress={() => handleNonLaJumpActionTap('JUMP')}
              style={{
                minHeight: 60,
                paddingVertical: 12,
                paddingHorizontal: 14,
                borderRadius: tokens.radius.lg,
                backgroundColor: '#FFFFFF',
                borderWidth: 1.5,
                borderColor: MOBILE_AA_COLORS.brandTealSolid,
                justifyContent: 'center',
                alignItems: 'center',
                flexGrow: 1,
              }}
            >
              <Text style={{ fontSize: 16, fontWeight: '800', color: '#064E3B' }}>
                Chạm Nhảy · {nonLaJumpRound.jumpPhrase}
              </Text>
            </Pressable>
            <Pressable
              testID="mobile.nonLaJump.action.DUCK"
              accessibilityRole="button"
              onPress={() => handleNonLaJumpActionTap('DUCK')}
              style={{
                minHeight: 60,
                paddingVertical: 12,
                paddingHorizontal: 14,
                borderRadius: tokens.radius.lg,
                backgroundColor: '#FFFFFF',
                borderWidth: 1.5,
                borderColor: '#0284C7',
                justifyContent: 'center',
                alignItems: 'center',
                flexGrow: 1,
              }}
            >
              <Text style={{ fontSize: 16, fontWeight: '800', color: '#0C4A6E' }}>
                Chạm Cúi · {nonLaJumpRound.duckPhrase}
              </Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <>
          {dailyPath && dailyPath.units.length > 0 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              testID="mobile.dailyPath.unitList"
            >
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {dailyPath.units.map(unit => {
                  const isActive = dailyPath.todayLesson.unitId === unit.unitId;
                  return (
                    <Pressable
                      key={unit.unitId}
                      testID={`mobile.dailyPath.unit.${unit.unitId}`}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isActive, disabled: !unit.unlocked }}
                      disabled={!unit.unlocked || loading}
                      onPress={() => setSelectedUnitId(unit.unitId)}
                      style={{
                        minHeight: 60,
                        paddingVertical: 10,
                        paddingHorizontal: 14,
                        borderRadius: tokens.radius.lg,
                        borderWidth: 1.5,
                        borderColor: isActive
                          ? MOBILE_AA_COLORS.brandTealSolid
                          : tokens.hsl(tokens.themes.child.border),
                        backgroundColor: isActive
                          ? '#CCFBF1'
                          : tokens.hsl(tokens.themes.child.surfaceRaised),
                        opacity: unit.unlocked ? 1 : 0.5,
                        maxWidth: 220,
                        gap: 2,
                      }}
                    >
                      <Text style={{ fontWeight: '800', color: '#134E4A' }}>{unit.title}</Text>
                      <Text style={{ fontSize: 12, color: '#334155' }}>
                        {MOBILE_DAILY_MASTERY_LABELS[unit.masteryLevel]} · {unit.lessonsCompleted}/
                        {unit.lessonsTotal} bài
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </ScrollView>
          )}

          <MascotBanner
            state={isRecordingVoice || isRecordingRepairVoice ? 'listening' : 'hello'}
            customMessage={bannerNotice}
          />

          {repairQueue.length > 0 && activeRepairTurn ? (
            <View
              testID="mobile.dailyPath.mistakeRepairCard"
              style={{
                padding: 16,
                borderRadius: tokens.radius.lg,
                backgroundColor: '#FFFBEB',
                borderWidth: 1.5,
                borderColor: '#F59E0B',
                gap: 12,
              }}
            >
              <Text style={{ fontSize: 13, fontWeight: '800', color: '#92400E' }}>
                Ôn lại từ chưa tròn · +{MOBILE_MISTAKE_REPAIR_BONUS_XP} hạt nắng (Từ {repairIndex + 1}/
                {repairQueue.length})
              </Text>
              <Text
                maxFontSizeMultiplier={tokens.typography.maxFontScale.child}
                style={{
                  fontSize: 26,
                  fontWeight: '800',
                  textAlign: 'center',
                  color: tokens.hsl(tokens.themes.child.text),
                }}
              >
                {activeRepairTurn.exercise.targetText}
              </Text>
              <Text style={{ fontSize: 16, lineHeight: 24, color: tokens.hsl(tokens.themes.child.textMuted) }}>
                {activeRepairTurn.exercise.articulatoryHint}
              </Text>
              {activeRepairTurn.exercise.modelAudio && (
                <Pressable
                  testID="mobile.dailyPath.repairPlayAudio"
                  accessibilityRole="button"
                  onPress={() =>
                    void playModelAudioPath(activeRepairTurn.exercise.modelAudio, 0.8)
                  }
                  style={{
                    minHeight: 48,
                    borderRadius: tokens.radius.md,
                    backgroundColor: MOBILE_AA_COLORS.brandSkySolid,
                    justifyContent: 'center',
                    alignItems: 'center',
                    paddingHorizontal: 16,
                  }}
                >
                  <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 16 }}>
                    Nghe mẫu chậm 0,8× từng tiếng
                  </Text>
                </Pressable>
              )}
              <Pressable
                testID="mobile.dailyPath.repairRecordBtn"
                accessibilityRole="button"
                disabled={submitting}
                onPress={() => void toggleRepairVoiceRecording()}
                style={{
                  minHeight: 64,
                  borderRadius: tokens.radius.lg,
                  backgroundColor: '#B43413',
                  justifyContent: 'center',
                  alignItems: 'center',
                  paddingHorizontal: 16,
                  opacity: submitting ? 0.6 : 1,
                }}
              >
                <Text maxFontSizeMultiplier={tokens.typography.maxFontScale.child} style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 18 }}>
                  {isRecordingRepairVoice
                    ? 'Đang thu giọng ôn · Bấm để gửi'
                    : `Mở micro đọc lại (+${MOBILE_MISTAKE_REPAIR_BONUS_XP} hạt nắng)`}
                </Text>
              </Pressable>
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                <Pressable
                  testID="mobile.dailyPath.repairCompleteBtn"
                  accessibilityRole="button"
                  disabled={submitting}
                  onPress={() => void submitMistakeRepairVerdict('CORRECT')}
                  style={{
                    minHeight: 48,
                    paddingHorizontal: 14,
                    borderRadius: tokens.radius.md,
                    backgroundColor: MOBILE_AA_COLORS.brandTealSolid,
                    justifyContent: 'center',
                    alignItems: 'center',
                    flexGrow: 1,
                  }}
                >
                  <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>
                    Đã đọc tròn chữ (+{MOBILE_MISTAKE_REPAIR_BONUS_XP} hạt nắng)
                  </Text>
                </Pressable>
                <Pressable
                  testID="mobile.dailyPath.repairSkipBtn"
                  accessibilityRole="button"
                  disabled={submitting}
                  onPress={finishLessonCycleToTurnZero}
                  style={{
                    minHeight: 48,
                    paddingHorizontal: 14,
                    borderRadius: tokens.radius.md,
                    borderWidth: 1,
                    borderColor: tokens.hsl(tokens.themes.child.border),
                    backgroundColor: '#FFFFFF',
                    justifyContent: 'center',
                    alignItems: 'center',
                    flexGrow: 1,
                  }}
                >
                  <Text style={{ fontWeight: '700', color: '#1E293B' }}>
                    Về đầu bài học
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : activeTurn ? (
            <View
              testID="mobile.dailyPath.lessonCard"
              style={{
                padding: 16,
                borderRadius: tokens.radius.lg,
                backgroundColor: tokens.hsl(tokens.themes.child.surfaceRaised),
                borderWidth: 1,
                borderColor: tokens.hsl(tokens.themes.child.border),
                gap: 12,
              }}
            >
              <Text style={{ fontSize: 13, fontWeight: '700', color: MOBILE_AA_COLORS.brandTealSolid }}>
                Lượt {turnIndex + 1}/{turns.length} ·{' '}
                {MOBILE_DAILY_TURN_KIND_LABELS[activeTurn.turnKind]}
              </Text>

              {canRenderLessonImage && resolvedLessonImage && (
                <Image
                  source={{ uri: resolvedLessonImage }}
                  accessibilityLabel="Hình minh họa cho lượt học hôm nay"
                  resizeMode="contain"
                  style={{ width: 220, height: 140, alignSelf: 'center' }}
                />
              )}

              {!hideLessonTargetText && (
                <Text
                  testID="mobile.dailyPath.targetText"
                  maxFontSizeMultiplier={tokens.typography.maxFontScale.child}
                  style={{
                    fontSize: 28,
                    fontWeight: '800',
                    textAlign: 'center',
                    color: tokens.hsl(tokens.themes.child.text),
                  }}
                >
                  {activeTurn.exercise.targetText}
                </Text>
              )}

              {!hideLessonTargetText && (
                <Text style={{ fontSize: 16, lineHeight: 24, color: tokens.hsl(tokens.themes.child.textMuted) }}>
                  {activeTurn.exercise.articulatoryHint}
                </Text>
              )}

              {activeTurn.exercise.modelAudio && (
                <Pressable
                  testID="mobile.dailyPath.playAudio"
                  accessibilityRole="button"
                  onPress={() => void playModelAudioPath(activeTurn.exercise.modelAudio)}
                  style={{
                    minHeight: 50,
                    borderRadius: tokens.radius.md,
                    backgroundColor: MOBILE_AA_COLORS.brandSkySolid,
                    justifyContent: 'center',
                    alignItems: 'center',
                    paddingHorizontal: 16,
                  }}
                >
                  <Text style={{ color: '#FFFFFF', fontWeight: '800' }}>
                    {activeTurn.exercise.slowPlaybackDefault
                      ? 'Nghe giọng mẫu rõ chậm từng tiếng'
                      : 'Nghe giọng mẫu'}
                  </Text>
                </Pressable>
              )}

              {activeTurn.turnKind === 'LISTEN_SELECT' ? (
                <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
                  {listenSelectChoices.map((choice, idx) => (
                    <Pressable
                      key={`${choice.label}-${idx}`}
                      testID={`mobile.dailyPath.choice.${idx}`}
                      accessibilityRole="button"
                      disabled={submitting}
                      onPress={() =>
                        void submitLessonTurnVerdict(choice.isTarget ? 'CORRECT' : 'CONFUSED')
                      }
                      style={{
                        minHeight: 60,
                        paddingHorizontal: 16,
                        paddingVertical: 12,
                        borderRadius: tokens.radius.lg,
                        backgroundColor: '#FFFFFF',
                        borderWidth: 1.5,
                        borderColor: MOBILE_AA_COLORS.brandTealSolid,
                        justifyContent: 'center',
                        alignItems: 'center',
                        flexGrow: 1,
                      }}
                    >
                      <Text style={{ fontSize: 20, fontWeight: '800', color: '#1E293B' }}>
                        {choice.label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              ) : (
                <View style={{ gap: 10 }}>
                  <Pressable
                    testID="mobile.dailyPath.recordBtn"
                    accessibilityRole="button"
                    disabled={submitting}
                    onPress={() => void toggleVoiceRecordingForTurn()}
                    style={{
                      minHeight: 64,
                      borderRadius: tokens.radius.lg,
                      backgroundColor: '#B43413',
                      justifyContent: 'center',
                      alignItems: 'center',
                      paddingHorizontal: 16,
                    }}
                  >
                    <Text maxFontSizeMultiplier={tokens.typography.maxFontScale.child} style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 18 }}>
                      {isRecordingVoice
                        ? 'Đang thu giọng · Bấm để gửi'
                        : 'Mở micro nói cùng Chim Chích'}
                    </Text>
                  </Pressable>

                  {lessonThreePart && (
                    <View testID="mobile.dailyPath.pronunciation3Part" style={{ gap: 6 }}>
                      {lessonThreePart.syllables.map(syl => (
                        <View
                          key={`dp-pron-${syl.index}-${syl.syllableLabel}`}
                          style={{
                            padding: 10,
                            borderRadius: tokens.radius.md,
                            backgroundColor: '#FFFFFF',
                            borderWidth: 1,
                            borderColor: tokens.hsl(tokens.themes.child.border),
                            gap: 4,
                          }}
                        >
                          <Text style={{ fontWeight: '800', color: '#1E293B' }}>
                            {syl.syllableLabel}
                          </Text>
                          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                            {syl.chips.map(chip => (
                              <View
                                key={`dp-${syl.index}-${chip.part}`}
                                style={{
                                  paddingVertical: 4,
                                  paddingHorizontal: 8,
                                  borderRadius: tokens.radius.sm,
                                  backgroundColor: chip.ok ? '#DCFCE7' : '#FEF3C7',
                                }}
                              >
                                <Text style={{ fontWeight: '700', fontSize: 12, color: '#1E293B' }}>
                                  {chip.chipTextVi}
                                </Text>
                              </View>
                            ))}
                          </View>
                        </View>
                      ))}
                    </View>
                  )}

                  {asrVerdict !== null ? (
                    <Pressable
                      testID="mobile.dailyPath.nextAfterAsr"
                      accessibilityRole="button"
                      disabled={submitting}
                      onPress={() => void submitLessonTurnVerdict(asrVerdict)}
                      style={{
                        minHeight: 50,
                        paddingHorizontal: 16,
                        borderRadius: tokens.radius.md,
                        backgroundColor: MOBILE_AA_COLORS.brandTealSolid,
                        justifyContent: 'center',
                        alignItems: 'center',
                      }}
                    >
                      <Text style={{ color: '#FFFFFF', fontWeight: '800' }}>
                        Sang lượt tiếp theo
                      </Text>
                    </Pressable>
                  ) : (
                    <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                      <Pressable
                        testID="mobile.dailyPath.completeCorrect"
                        accessibilityRole="button"
                        disabled={submitting}
                        onPress={() => void submitLessonTurnVerdict('CORRECT')}
                        style={{
                          minHeight: 48,
                          paddingHorizontal: 14,
                          borderRadius: tokens.radius.md,
                          backgroundColor: MOBILE_AA_COLORS.brandTealSolid,
                          justifyContent: 'center',
                          alignItems: 'center',
                          flexGrow: 1,
                        }}
                      >
                        <Text style={{ color: '#FFFFFF', fontWeight: '700' }}>
                          Nói sáng rõ · Sang lượt tiếp
                        </Text>
                      </Pressable>
                      <Pressable
                        testID="mobile.dailyPath.completeReview"
                        accessibilityRole="button"
                        disabled={submitting}
                        onPress={() => void submitLessonTurnVerdict('CONFUSED')}
                        style={{
                          minHeight: 48,
                          paddingHorizontal: 14,
                          borderRadius: tokens.radius.md,
                          borderWidth: 1,
                          borderColor: tokens.hsl(tokens.themes.child.border),
                          backgroundColor: '#FFFFFF',
                          justifyContent: 'center',
                          alignItems: 'center',
                          flexGrow: 1,
                        }}
                      >
                        <Text style={{ fontWeight: '700', color: '#1E293B' }}>
                          Hẹn ôn lại nhẹ nhàng
                        </Text>
                      </Pressable>
                    </View>
                  )}
                </View>
              )}
            </View>
          ) : (
            <View
              testID="mobile.dailyPath.emptyTurns"
              style={{
                padding: 16,
                borderRadius: tokens.radius.lg,
                backgroundColor: tokens.hsl(tokens.themes.child.surfaceRaised),
                borderWidth: 1,
                borderColor: tokens.hsl(tokens.themes.child.border),
                gap: 12,
              }}
            >
              <Text style={{ fontSize: 18, lineHeight: 26, color: tokens.hsl(tokens.themes.child.text) }}>
                Chặng học hiện chưa có lượt mới. Bé có thể tải lại lộ trình hoặc chọn chặng khác nhé.
              </Text>
              <Pressable
                testID="mobile.dailyPath.reloadEmptyTurnsBtn"
                accessibilityRole="button"
                disabled={loading}
                onPress={() => {
                  void loadDailyPath(selectedUnitId);
                }}
                style={{
                  minHeight: 48,
                  paddingHorizontal: 16,
                  borderRadius: tokens.radius.md,
                  backgroundColor: MOBILE_AA_COLORS.brandTealSolid,
                  justifyContent: 'center',
                  alignItems: 'center',
                }}
              >
                <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 16 }}>
                  Tải lại lộ trình
                </Text>
              </Pressable>
            </View>
          )}
        </>
      )}
    </View>
  );
}
