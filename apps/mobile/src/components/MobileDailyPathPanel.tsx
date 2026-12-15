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
  type PronunciationScoreResponseType,
  type PronunciationVerdictType,
} from '@speakup/contracts';
import { API_BASE, removeRecording } from '../api';
import {
  MOBILE_DAILY_MASTERY_LABELS,
  MOBILE_DAILY_TURN_KIND_LABELS,
  buildMobileDailyTurnPayload,
  buildMobileLessonTurnIdempotencyKey,
  buildMobileWordRainRound,
  buildMobileWordRainTapTurnPayload,
  formatMobileLessonCompletionBanner,
  formatMobileLessonIntroBanner,
  formatMobileLessonTurnCountTabLabel,
  formatMobileStreakAndGoalSummary,
  sharedMobilePendingTurnQueue,
} from '../daily-path-mobile';
import { hasMobileMessage, message as mobileMessage } from '../messages';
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

type DailyPathSubMode = 'LESSON' | 'WORD_RAIN';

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
  const [wordRainRoundIdx, setWordRainRoundIdx] = useState<number>(0);
  const [wordRainCaughtCount, setWordRainCaughtCount] = useState<number>(0);
  const [wordRainBanner, setWordRainBanner] = useState<string>(
    'Lắng nghe giọng mẫu rồi chạm đón đúng giọt chữ đang rơi nhé!',
  );
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(() =>
    sharedMobilePendingTurnQueue.getPendingCount(childId, childDataEpoch),
  );
  const [queueRev, setQueueRev] = useState<number>(0);
  const [flushingSync, setFlushingSync] = useState<boolean>(false);

  const loadSeqRef = useRef<number>(0);
  const unmountedRef = useRef<boolean>(false);
  const playerRef = useRef<AudioPlayer | null>(null);
  const lessonRunIdRef = useRef<string>(
    `run_${generateClientUUID().replace(/-/g, '').slice(0, 16)}`,
  );
  const wordRainRunIdRef = useRef<string>(
    `wr_${generateClientUUID().replace(/-/g, '').slice(0, 16)}`,
  );
  const turnStartedAtRef = useRef<number>(Date.now());
  const wordRainRoundStartedAtRef = useRef<number>(Date.now());
  const lastTappedWordRainRoundRef = useRef<number>(-1);

  const recorder = useAudioRecorder({
    ...RecordingPresets.HIGH_QUALITY,
    numberOfChannels: 1,
    sampleRate: 16000,
    bitRate: 64000,
    isMeteringEnabled: true,
    directory: 'cache',
  });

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
    try {
      const status = recorder.getStatus();
      const pendingUri = recorder.uri ?? status.url;
      if (status.isRecording || status.canRecord) {
        await recorder.stop();
      }
      const finalUri = recorder.uri ?? recorder.getStatus().url ?? pendingUri;
      if (finalUri) {
        try {
          removeRecording(finalUri);
        } catch {}
      }
    } catch {}
    if (!unmountedRef.current) {
      setIsRecordingVoice(false);
    }
    await setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
  }, [recorder]);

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
      sub.remove();
      stopAudio();
      void stopRecorderCleanly();
    };
  }, [flushPendingTurns, stopAudio, stopRecorderCleanly]);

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
        turnStartedAtRef.current = Date.now();
        wordRainRoundStartedAtRef.current = Date.now();
        lastTappedWordRainRoundRef.current = -1;
        setDailyPath(parsed);
        setTurnIndex(0);
        setLastPronunciation(null);
        setAsrVerdict(null);
        setAsrTurnPersisted(false);
        setBannerNotice(formatMobileLessonIntroBanner(parsed.todayLesson.turns.length));
      } catch (err) {
        if (unmountedRef.current || loadSeqRef.current !== mySeq) return;
        const code = err instanceof Error ? err.message : 'NETWORK_UNAVAILABLE';
        setErrorMsg(
          hasMobileMessage(code) ? mobileMessage(code) : mapErrorCodeToVietnameseMessage(code),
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
    async (audioPath: string | null | undefined) => {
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
        player.play();
      } catch {
        stopAudio();
      }
    },
    [apiBaseUrl, stopAudio, stopRecorderCleanly],
  );

  const summaryView = useMemo(
    () => (dailyPath ? formatMobileStreakAndGoalSummary(dailyPath) : null),
    [dailyPath],
  );

  const turns = dailyPath?.todayLesson.turns ?? [];
  const activeTurn = turns[turnIndex] ?? null;
  const hideLessonTargetText =
    activeTurn?.turnKind === 'PICTURE_NAMING' ||
    (childAgeBand === '4-6' &&
      activeTurn?.turnKind === 'LISTEN_REPEAT' &&
      Boolean(activeTurn.exercise.promptImage));

  const lessonThreePart = useMemo(
    () =>
      buildMobileThreePartSyllableFeedback(lastPronunciation, {
        hideTargetText: Boolean(hideLessonTargetText),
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

  const advanceToNextLessonTurn = useCallback(
    (verdictForBanner: PronunciationVerdictType) => {
      const isLastTurn = turnIndex + 1 >= turns.length;
      setLastPronunciation(null);
      setAsrVerdict(null);
      setAsrTurnPersisted(false);
      turnStartedAtRef.current = Date.now();
      if (isLastTurn) {
        lessonRunIdRef.current = `run_${generateClientUUID().replace(/-/g, '').slice(0, 16)}`;
        setBannerNotice(formatMobileLessonCompletionBanner(turns.length));
        setTurnIndex(0);
      } else {
        setBannerNotice(
          verdictForBanner === 'CORRECT'
            ? 'Âm tiết sáng rõ lắm! Mình bước sang lượt tiếp theo nhé!'
            : 'Con đã rất cố gắng! Thẻ này sẽ quay lại ôn nhẹ nhàng cùng con.',
        );
        setTurnIndex(prev => prev + 1);
      }
    },
    [turnIndex, turns.length],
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
      setErrorMsg(
        hasMobileMessage(outcome.code)
          ? mobileMessage(outcome.code)
          : mapErrorCodeToVietnameseMessage(outcome.code),
      );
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
          setErrorMsg(
            hasMobileMessage(code) ? mobileMessage(code) : mapErrorCodeToVietnameseMessage(code),
          );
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
      setSubmitting(true);
      let recordedUri: string | null = null;
      try {
        const status = recorder.getStatus();
        if (status.isRecording || status.canRecord) {
          await recorder.stop();
        }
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
        // R5 P2-3: Immediately persist the ASR verdict with stable ${runId}_${turnIndex} idempotency key
        // while keeping the 3-part feedback visible until the child taps Next.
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
          setErrorMsg(
            hasMobileMessage(code) ? mobileMessage(code) : mapErrorCodeToVietnameseMessage(code),
          );
        }
      } finally {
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
    try {
      const perm = await AudioModule.getRecordingPermissionsAsync();
      const granted =
        perm.granted || (await AudioModule.requestRecordingPermissionsAsync()).granted;
      if (!granted) {
        setErrorMsg('MIC_PERMISSION_DENIED');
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
      setIsRecordingVoice(true);
      setBannerNotice('Micro đang lắng nghe — nói xong bé bấm Gửi giọng nhé!');
    } catch {
      await stopRecorderCleanly();
      setErrorMsg('RECORDER_ERROR');
    }
  }, [
    activeTurn,
    api,
    childId,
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
            fontSize: 12,
            letterSpacing: 1,
            color: tokens.hsl(tokens.themes.child.textMuted),
          }}
        >
          LỘ TRÌNH HÔM NAY · ÔN LẶP NGẮT QUÃNG 5 HỘP
        </Text>
        <Text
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
          <Text style={{ fontWeight: '800', color: MOBILE_AA_COLORS.brandTealSolid }}>
            {summaryView.headlineVi}
          </Text>
          <Text style={{ fontSize: 13, color: tokens.hsl(tokens.themes.child.text) }}>
            {summaryView.profileLabelVi} · {summaryView.xpBadgeVi}
          </Text>
          <Text style={{ fontSize: 13, color: tokens.hsl(tokens.themes.child.textMuted) }}>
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
      </View>

      {errorMsg !== '' && (
        <Text
          accessibilityRole="alert"
          style={{
            padding: 12,
            borderRadius: tokens.radius.md,
            backgroundColor: '#FEF2F2',
            color: '#991B1B',
          }}
        >
          {errorMsg}
        </Text>
      )}

      {loading && !dailyPath ? (
        <Text style={{ padding: 12 }}>Đang mở lộ trình hôm nay cho bé…</Text>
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
          <Text style={{ color: '#0F172A' }}>{wordRainBanner}</Text>
          <Text style={{ fontSize: 13, color: '#334155' }}>
            Nhóm âm: {wordRainRound.phonemeGroup} · {wordRainRound.articulatoryHint}
          </Text>
          <Pressable
            testID="mobile.wordRain.playAudio"
            accessibilityRole="button"
            onPress={() => void playModelAudioPath(wordRainRound.modelAudio)}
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
              Nghe giọng mẫu giọt chữ cần đón
            </Text>
          </Pressable>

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

          <MascotBanner state={isRecordingVoice ? 'listening' : 'hello'} customMessage={bannerNotice} />

          {activeTurn && (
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
                <Text style={{ fontSize: 13, color: tokens.hsl(tokens.themes.child.textMuted) }}>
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
                      minHeight: 54,
                      borderRadius: tokens.radius.lg,
                      backgroundColor: '#B43413',
                      justifyContent: 'center',
                      alignItems: 'center',
                      paddingHorizontal: 16,
                    }}
                  >
                    <Text style={{ color: '#FFFFFF', fontWeight: '800', fontSize: 16 }}>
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
          )}
        </>
      )}
    </View>
  );
}
