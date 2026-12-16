'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import type {
  DailyPathResponseType, DailyPathTurnType,
  PronunciationScoreResponseType, PronunciationVerdictType,
} from '@speakup/contracts';
import { preloadAudioUrls } from '../_ui/audio-preloader';
import { PopIcon } from '../_ui/icons';
import { ensureChild7To8Assent } from '../_ui/ios-safe-audio';
import { scoreGuestLessonAudioViaVoiceLab } from '../_ui/ios-voice-capture';
import { resumeSharedMediaAudioContext } from '../_ui/voice-visualizer';
import { appendUniqueMissedTurn, buildSyntheticPronunciationScore } from './hoc-preview-data';
import {
  HocPendingDailyTurnQueue, collectLessonTurnPreloadUrls,
  postLessonPronunciationScore, sharedHocPendingDailyTurnQueue,
} from './hoc-turn-sync-queue';
import { LessonCelebrationCard } from './lesson-celebration-card';
import { LessonEmptyStateCard, LessonSessionBanners } from './lesson-session-banners';
import { LessonPlayerHeader, ListenSelectTurnStage, SpeakingTurnStage } from './lesson-turn-views';
import { SyllableColorFeedback } from './syllable-color-feedback';
import { useLessonAudio } from './use-lesson-audio';
import { useLessonShortcuts } from './use-lesson-shortcuts';

export { collectLessonTurnPreloadUrls };

export interface DailyLessonTestHook {
  completeCurrentTurn: (verdict?: PronunciationVerdictType) => Promise<void>;
  completeAllTurns: (verdict?: PronunciationVerdictType) => Promise<void>;
  getState: () => { turnIndex: number; totalTurns: number; completed: boolean; earnedXp: number; streakDays: number; missedCount: number };
  mockScoreVerdict?: PronunciationVerdictType;
}
declare global { interface Window { __SPEAKUP_TEST_DAILY_LESSON__?: DailyLessonTestHook; } }

export interface DailyLessonPlayerProps {
  readonly dailyPath: DailyPathResponseType; readonly apiUrl: string;
  readonly authToken?: string; readonly childId?: string;
  readonly ageBand?: '4-6' | '7-8'; readonly consentActive?: boolean;
  readonly assentGrantedAt?: string | null;
  readonly onGrantChildAssent?: () => Promise<string | null> | void;
  readonly initialCompleted?: boolean; readonly initialMissedTurns?: readonly DailyPathTurnType[];
  readonly initialScorePreview?: PronunciationScoreResponseType | null;
  readonly initialSelfAudioUrl?: string; readonly onExitToMap: () => void;
  readonly onLessonFinished?: (summary: { streakDays: number; todayXp: number; todayMinutes: number }) => void;
  readonly fetchImpl?: typeof fetch; readonly turnSyncQueue?: HocPendingDailyTurnQueue;
}
const CONSENT_REQUIRED_MSG = 'Hồ sơ bé chưa bật đồng thuận thu âm. Ba mẹ mở Góc Phụ huynh để bật đồng thuận trước khi thu nhé.';
const NO_CHILD_PROFILE_MSG = 'Tài khoản chưa có hồ sơ bé. Ba mẹ mở Góc Phụ huynh tạo hồ sơ bé và bật đồng thuận trước khi thu nhé.';
export function DailyLessonPlayer({
  dailyPath, apiUrl, authToken = '', childId = '', ageBand = '4-6', consentActive = true,
  assentGrantedAt, onGrantChildAssent,
  initialCompleted = false, initialMissedTurns, initialScorePreview = null, initialSelfAudioUrl = '',
  onExitToMap, onLessonFinished, fetchImpl, turnSyncQueue = sharedHocPendingDailyTurnQueue,
}: DailyLessonPlayerProps) {
  const turns = dailyPath.todayLesson.turns;
  const isEthnic = dailyPath.learnerProfile === 'ETHNIC_MINORITY';
  const isPreReader = ageBand === '4-6';
  const hasAuth = Boolean(authToken.trim());
  const isUnauthenticatedGuest = !hasAuth;
  const isGuestPreview = !hasAuth || !childId.trim();
  const needsChildProfile = hasAuth && !childId.trim();
  const needsConsent = hasAuth && Boolean(childId.trim()) && !consentActive;
  const [localAssentGranted, setLocalAssentGranted] = useState<boolean>(() => ageBand !== '7-8' || assentGrantedAt === undefined || Boolean(assentGrantedAt));
  const [guestMicConfirmed, setGuestMicConfirmed] = useState<boolean>(false);
  useEffect(() => { setLocalAssentGranted(ageBand !== '7-8' || assentGrantedAt === undefined || Boolean(assentGrantedAt)); }, [ageBand, assentGrantedAt, childId]);
  const needsChildAssent = hasAuth && Boolean(childId.trim()) && consentActive && ageBand === '7-8' && !localAssentGranted;
  const [turnIdx, setTurnIdx] = useState(0);
  const currentTurn: DailyPathTurnType | undefined = turns[turnIdx];
  const [playbackRate, setPlaybackRate] = useState<0.8 | 1>(
    Boolean(isEthnic || isPreReader || currentTurn?.exercise.slowPlaybackDefault) ? 0.8 : 1,
  );
  const [scoringBusy, setScoringBusy] = useState(false);
  const [selectedChoice, setSelectedChoice] = useState<'target' | 'foil' | null>(null);
  const [scoreResult, setScoreResult] = useState<PronunciationScoreResponseType | null>(initialScorePreview);
  const [turnDone, setTurnDone] = useState(Boolean(initialScorePreview));
  const [lessonCompleted, setLessonCompleted] = useState(initialCompleted);
  const [missedTurns, setMissedTurns] = useState<DailyPathTurnType[]>(() =>
    initialMissedTurns ? [...initialMissedTurns].slice(0, 2) : [],
  );
  const [earnedXp, setEarnedXp] = useState(0);
  const [correctTurns, setCorrectTurns] = useState(() =>
    initialCompleted && !(initialMissedTurns && initialMissedTurns.length > 0) ? turns.length : 0,
  );
  const [liveStreakDays, setLiveStreakDays] = useState(dailyPath.streakDays);
  const [statusNotice, setStatusNotice] = useState('');
  const [retryAlert, setRetryAlert] = useState('');
  const turnStartMsRef = useRef<number>(Date.now());
  const lessonRunIdRef = useRef<string>(
    `hoc_${typeof globalThis.crypto?.randomUUID === 'function' ? globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 14) : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`}`,
  );
  const mountedRef = useRef(true);
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);
  useEffect(() => {
    setPlaybackRate(Boolean(isEthnic || isPreReader || currentTurn?.exercise.slowPlaybackDefault) ? 0.8 : 1);
    turnStartMsRef.current = Date.now();
  }, [currentTurn?.exercise.id, currentTurn?.exercise.slowPlaybackDefault, isEthnic, isPreReader, turnIdx]);
  useEffect(() => { if (!consentActive && childId.trim()) turnSyncQueue.clear(childId); }, [childId, consentActive, turnSyncQueue]);
  useEffect(() => {
    if (typeof window === 'undefined' || isGuestPreview || !consentActive) return;
    const handleOnline = () => {
      void turnSyncQueue.flush({
        childId, authToken, fetchImpl,
        onSynced: (data, entry) => { if (!mountedRef.current) return; setLiveStreakDays(data.streakDays); if (entry.payload.lessonCompleted) onLessonFinished?.(data); },
      });
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [authToken, childId, consentActive, fetchImpl, isGuestPreview, onLessonFinished, turnSyncQueue]);

  const submitDailyTurn = useCallback(
    async (turn: DailyPathTurnType, verdict: PronunciationVerdictType, isFinalTurn: boolean, skippedWithoutMic = false) => {
      const xpGain = skippedWithoutMic ? 0 : verdict === 'CORRECT' ? 15 : 10;
      const elapsedSec = Math.min(120, Math.max(12, Math.round((Date.now() - turnStartMsRef.current) / 1000)));
      if (xpGain > 0) setEarnedXp(prev => prev + xpGain);
      if (verdict === 'CORRECT') setCorrectTurns(prev => prev + 1);
      else setMissedTurns(prev => appendUniqueMissedTurn(prev, turn, 2));
      if (isGuestPreview) {
        if (isFinalTurn) setLiveStreakDays(prev => Math.max(1, prev + (dailyPath.goalMet ? 0 : 1)));
        return;
      }
      if (!consentActive) return;
      if (ageBand === '7-8' && !localAssentGranted) {
        const synced = await ensureChild7To8Assent({ apiUrl, authToken, childId, ageBand, consentActive, assentGrantedAt: null, fetchImpl });
        if (synced && mountedRef.current) setLocalAssentGranted(true);
      }
      const unitId = dailyPath.todayLesson.unitId;
      const idempotencyKey = `${lessonRunIdRef.current}_${unitId}_${turn.turnIndex}`.slice(0, 120);
      await turnSyncQueue.submitOrEnqueue({
        childId, authToken, fetchImpl,
        endpointUrl: `${apiUrl}/children/${encodeURIComponent(childId)}/daily-turn`,
        payload: {
          exerciseId: turn.exercise.id, verdict, durationSeconds: elapsedSec, xpEarned: xpGain,
          ...(verdict === 'CONFUSED' ? { confusedGroup: turn.exercise.phonologicalPair } : {}),
          source: 'DAILY_LESSON', lessonCompleted: isFinalTurn, idempotencyKey, unitId,
        },
        onSynced: (data, queuedEntry) => {
          if (!mountedRef.current) return;
          setLiveStreakDays(data.streakDays);
          if ((queuedEntry ? queuedEntry.payload.lessonCompleted : isFinalTurn) && onLessonFinished) onLessonFinished(data);
        },
      });
    },
    [apiUrl, authToken, childId, consentActive, dailyPath.goalMet, dailyPath.todayLesson.unitId, fetchImpl, isGuestPreview, onLessonFinished, turnSyncQueue],
  );

  const scoreAudioBlob = useCallback(
    async (audioBlob: Blob, turn: DailyPathTurnType, isFinalTurn: boolean) => {
      setScoringBusy(true); setStatusNotice(''); setRetryAlert('');
      const targetText = turn.exercise.targetText;
      const hookVerdict = typeof window !== 'undefined' ? window.__SPEAKUP_TEST_DAILY_LESSON__?.mockScoreVerdict : undefined;
      if (hookVerdict) {
        const preview = buildSyntheticPronunciationScore(targetText, hookVerdict, dailyPath.learnerProfile);
        if (!mountedRef.current) return;
        setScoreResult(preview); setTurnDone(true); setScoringBusy(false);
        await submitDailyTurn(turn, preview.overallVerdict, isFinalTurn);
        return;
      }
      if (isUnauthenticatedGuest) {
        const guestRes = await scoreGuestLessonAudioViaVoiceLab({
          apiUrl, audioBlob, targetText, minimalPairText: turn.exercise.minimalPairText,
          learnerProfile: dailyPath.learnerProfile, buildFallbackScore: buildSyntheticPronunciationScore, fetchImpl,
        });
        if (!mountedRef.current) return;
        if (!guestRes.ok) { setScoringBusy(false); setTurnDone(false); setScoreResult(null); setRetryAlert(guestRes.retryMessage); return; }
        setScoreResult(guestRes.data); setTurnDone(true); setScoringBusy(false);
        await submitDailyTurn(turn, guestRes.data.overallVerdict, isFinalTurn);
        return;
      }
      if (needsChildProfile) { setScoringBusy(false); setRetryAlert(NO_CHILD_PROFILE_MSG); return; }
      if (!consentActive) { setScoringBusy(false); setRetryAlert(CONSENT_REQUIRED_MSG); return; }
      if (ageBand === '7-8' && !localAssentGranted) {
        const synced = await ensureChild7To8Assent({ apiUrl, authToken, childId, ageBand, consentActive, assentGrantedAt: null, fetchImpl });
        if (synced && mountedRef.current) setLocalAssentGranted(true);
      }
      const scoreUrl = `${apiUrl}/children/${encodeURIComponent(childId)}/pronunciation-score?targetText=${encodeURIComponent(targetText)}&exerciseId=${encodeURIComponent(turn.exercise.id)}`;
      const res = await postLessonPronunciationScore({ scoreUrl, authToken, audioBlob, consentRequiredMsg: CONSENT_REQUIRED_MSG, fetchImpl });
      if (!mountedRef.current) return;
      if (res.ok) { setScoreResult(res.data); setTurnDone(true); setScoringBusy(false); await submitDailyTurn(turn, res.data.overallVerdict, isFinalTurn); return; }
      setScoringBusy(false); setTurnDone(false); setScoreResult(null); setRetryAlert(res.retryMessage);
    },
    [ageBand, apiUrl, authToken, childId, consentActive, dailyPath.learnerProfile, fetchImpl, isUnauthenticatedGuest, localAssentGranted, needsChildProfile, submitDailyTurn],
  );
  const handleRecordedBlob = useCallback(
    (payload: Blob) => { if (currentTurn) void scoreAudioBlob(payload, currentTurn, turnIdx >= turns.length - 1); },
    [currentTurn, scoreAudioBlob, turnIdx, turns.length],
  );

  const handleGrantAssentNow = useCallback(() => {
    setLocalAssentGranted(true); setRetryAlert('');
    if (onGrantChildAssent) { void onGrantChildAssent(); return; }
    if (hasAuth && childId.trim()) void ensureChild7To8Assent({ apiUrl, authToken, childId, ageBand, consentActive, assentGrantedAt: null, fetchImpl });
  }, [ageBand, apiUrl, authToken, childId, consentActive, fetchImpl, hasAuth, onGrantChildAssent]);

  const audio = useLessonAudio({
    apiUrl, modelAudio: currentTurn?.exercise.modelAudio, playbackRate,
    needsConsent: needsConsent || needsChildProfile,
    consentRequiredMsg: needsChildProfile ? NO_CHILD_PROFILE_MSG : CONSENT_REQUIRED_MSG, scoringBusy,
    turnResetKey: `${turnIdx}:${currentTurn?.exercise.id ?? ''}`, initialSelfAudioUrl,
    onBeforeOpenMic: () => {
      if (isUnauthenticatedGuest && !guestMicConfirmed) setGuestMicConfirmed(true);
      if (needsChildAssent) handleGrantAssentNow();
    },
    onRecordedBlob: handleRecordedBlob, onRetryAlert: setRetryAlert, onStatusNotice: setStatusNotice,
  });

  useEffect(() => {
    if (lessonCompleted || audio.recording || scoringBusy) return;
    preloadAudioUrls(collectLessonTurnPreloadUrls(apiUrl, turns, turnIdx));
  }, [apiUrl, audio.recording, lessonCompleted, scoringBusy, turnIdx, turns]);

  const completeTurnDeterministic = useCallback(
    async (verdict: PronunciationVerdictType = 'CORRECT', skippedWithoutMic = false) => {
      if (!currentTurn || lessonCompleted) return;
      setRetryAlert('');
      if (currentTurn.turnKind === 'LISTEN_SELECT') setSelectedChoice(verdict === 'CORRECT' ? 'target' : 'foil');
      else setScoreResult(buildSyntheticPronunciationScore(currentTurn.exercise.targetText, verdict, dailyPath.learnerProfile));
      setTurnDone(true);
      await submitDailyTurn(currentTurn, verdict, turnIdx >= turns.length - 1, skippedWithoutMic);
    },
    [currentTurn, dailyPath.learnerProfile, lessonCompleted, submitDailyTurn, turnIdx, turns.length],
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const prevHook = window.__SPEAKUP_TEST_DAILY_LESSON__;
    window.__SPEAKUP_TEST_DAILY_LESSON__ = {
      mockScoreVerdict: prevHook?.mockScoreVerdict,
      completeCurrentTurn: (verdict = 'CORRECT') => completeTurnDeterministic(verdict),
      completeAllTurns: async (verdict = 'CORRECT') => {
        for (let i = turnIdx; i < turns.length; i += 1) await submitDailyTurn(turns[i]!, verdict, i === turns.length - 1);
        if (mountedRef.current) setLessonCompleted(true);
      },
      getState: () => ({
        turnIndex: turnIdx, totalTurns: turns.length, completed: lessonCompleted,
        earnedXp, streakDays: liveStreakDays, missedCount: missedTurns.length,
      }),
    };
    return () => { delete window.__SPEAKUP_TEST_DAILY_LESSON__; };
  }, [completeTurnDeterministic, earnedXp, lessonCompleted, liveStreakDays, missedTurns.length, submitDailyTurn, turnIdx, turns]);

  const handlePickChoice = useCallback((kind: 'target' | 'foil') => {
    if (!currentTurn) return;
    setSelectedChoice(kind);
    if (kind === 'foil' && !turnDone) setMissedTurns(prev => appendUniqueMissedTurn(prev, currentTurn, 2));
    else if (kind === 'target' && !turnDone) {
      setTurnDone(true);
      void submitDailyTurn(currentTurn, 'CORRECT', turnIdx >= turns.length - 1);
    }
  }, [currentTurn, submitDailyTurn, turnDone, turnIdx, turns.length]);

  const handleAdvanceTurn = useCallback(() => {
    audio.stopPlayback(); audio.clearSelfAudio();
    if (turnIdx >= turns.length - 1) setLessonCompleted(true);
    else {
      setTurnIdx(prev => prev + 1); setSelectedChoice(null); setScoreResult(null);
      setTurnDone(false); setStatusNotice(''); setRetryAlert('');
    }
  }, [audio, turnIdx, turns.length]);

  useLessonShortcuts({
    enabled: !lessonCompleted && Boolean(currentTurn), currentTurn, turnDone,
    onPlayModel: audio.playNorthernModel, onPickChoice: handlePickChoice,
    onAdvanceTurn: handleAdvanceTurn, onExitToMap,
  });

  if (turns.length === 0) return <LessonEmptyStateCard ageBand={ageBand} onExitToMap={onExitToMap} />;
  if (lessonCompleted || !currentTurn) {
    return (
      <LessonCelebrationCard
        dailyPath={dailyPath} totalTurns={turns.length} correctTurns={correctTurns}
        earnedXp={earnedXp} liveStreakDays={liveStreakDays} missedTurns={missedTurns}
        apiUrl={apiUrl} authToken={authToken} childId={childId} consentActive={consentActive}
        fetchImpl={fetchImpl} onRepairEarnedXp={delta => setEarnedXp(prev => prev + delta)}
        onExitToMap={onExitToMap}
      />
    );
  }

  return (
    <section className="hoc-player-card" data-age-band={ageBand} data-testid="hoc.lesson.player">
      <LessonPlayerHeader
        turns={turns} turnIdx={turnIdx} sourceBucket={currentTurn.sourceBucket}
        playbackRate={playbackRate} onChangeRate={setPlaybackRate} onExitToMap={onExitToMap}
      />
      <LessonSessionBanners
        isGuestPreview={!hasAuth} guestMicConfirmed={guestMicConfirmed}
        onToggleGuestMicConsent={() => { resumeSharedMediaAudioContext(); setGuestMicConfirmed(prev => !prev); setRetryAlert(''); }}
        needsChildProfile={needsChildProfile} needsConsent={needsConsent}
        needsChildAssent={needsChildAssent} onGrantChildAssent={handleGrantAssentNow} retryAlert={retryAlert}
      />
      {currentTurn.turnKind === 'LISTEN_SELECT' ? (
        <ListenSelectTurnStage turn={currentTurn} apiUrl={apiUrl} isEthnic={isEthnic} playingModel={audio.playingModel} selectedChoice={selectedChoice} turnDone={turnDone} playbackRate={playbackRate} onStopParentAudio={audio.stopPlayback} onPlayModel={audio.playNorthernModel} onPickChoice={handlePickChoice} />
      ) : (
        <SpeakingTurnStage turn={currentTurn} apiUrl={apiUrl} isEthnic={isEthnic} ageBand={ageBand} turnDone={turnDone} hideTargetText={currentTurn.turnKind === 'PICTURE_NAMING' && !turnDone} playingModel={audio.playingModel} recording={audio.recording} scoringBusy={scoringBusy} onPlayModel={audio.playNorthernModel} onToggleRecord={() => void audio.toggleRecording()} />
      )}
      {statusNotice && <p className="hoc-gentle-coach" role="status" aria-live="polite">{statusNotice}</p>}
      {scoreResult && (
        <SyllableColorFeedback syllables={scoreResult.syllables} learnerProfile={dailyPath.learnerProfile} overallVerdict={scoreResult.overallVerdict} targetText={currentTurn.exercise.targetText} turnResetKey={`${turnIdx}:${currentTurn.exercise.id}`} coachingHint={scoreResult.coachingHint} phonologicalPair={currentTurn.exercise.phonologicalPair} playingNorthernAudio={audio.playingModel} hasSelfAudio={audio.hasSelfAudio} playingSelfAudio={audio.playingSelf} comparingSlowAudio={audio.comparingSlow} onReplayNorthernModel={currentTurn.exercise.modelAudio ? audio.playNorthernModel : undefined} onReplaySelfVoice={() => audio.playSelfVoice(1)} onCompareSlow={audio.playCompareSlow} />
      )}
      <footer className="hoc-player-footer hoc-turn-sync-queue">
        {!turnDone ? (
          <button type="button" className="hoc-btn hoc-btn-secondary" onClick={() => void completeTurnDeterministic('UNCLEAR', true)} data-testid="hoc.lesson.a11y-complete-turn">
            <PopIcon name="check" size={18} />
            <span>Qua lượt (không dùng micro)</span>
          </button>
        ) : (
          <button type="button" className="hoc-btn hoc-btn-primary" data-testid="hoc.lesson.next-turn-btn" onClick={handleAdvanceTurn}>
            <PopIcon name="arrow-right" size={18} />
            <span>{turnIdx >= turns.length - 1 ? 'Xem quà thưởng hôm nay' : 'Sang lượt tiếp theo'}</span>
          </button>
        )}
      </footer>
    </section>
  );
}
