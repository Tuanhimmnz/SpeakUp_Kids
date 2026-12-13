'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CompleteDailyTurnResponse, PronunciationScoreResponse,
  type DailyPathResponseType, type DailyPathTurnType,
  type PronunciationScoreResponseType, type PronunciationVerdictType,
} from '@speakup/contracts';
import { attachWebAudioLosslessWavTap, type WebAudioLosslessWavTap } from '../components/speech-games/voice-turn-recorder';
import { PopIcon } from '../_ui/icons';
import { configureCrossOriginSampleAudio } from '../_ui/kinetic-primitives';
import { resolveMediaHref } from '../_ui/media-url';
import { buildSyntheticPronunciationScore } from './hoc-preview-data';
import { LessonSessionBanners } from './lesson-session-banners';
import { LessonCelebrationCard, LessonPlayerHeader, ListenSelectTurnStage, SpeakingTurnStage } from './lesson-turn-views';
import { SyllableColorFeedback } from './syllable-color-feedback';

export interface DailyLessonTestHook {
  completeCurrentTurn: (verdict?: PronunciationVerdictType) => Promise<void>;
  completeAllTurns: (verdict?: PronunciationVerdictType) => Promise<void>;
  getState: () => { turnIndex: number; totalTurns: number; completed: boolean; earnedXp: number; streakDays: number };
  mockScoreVerdict?: PronunciationVerdictType;
}

declare global {
  interface Window {
    __SPEAKUP_TEST_DAILY_LESSON__?: DailyLessonTestHook;
  }
}

export interface DailyLessonPlayerProps {
  readonly dailyPath: DailyPathResponseType;
  readonly apiUrl: string;
  readonly authToken?: string;
  readonly childId?: string;
  readonly consentActive?: boolean;
  readonly initialCompleted?: boolean;
  readonly initialScorePreview?: PronunciationScoreResponseType | null;
  readonly onExitToMap: () => void;
  readonly onLessonFinished?: (summary: { streakDays: number; todayXp: number; todayMinutes: number }) => void;
  readonly fetchImpl?: typeof fetch;
}

const CONSENT_REQUIRED_MSG =
  'Hồ sơ bé chưa bật đồng thuận thu âm. Ba mẹ mở Góc Phụ huynh để bật đồng thuận trước khi thu nhé.';

export function DailyLessonPlayer({
  dailyPath, apiUrl, authToken = '', childId = '', consentActive = true,
  initialCompleted = false, initialScorePreview = null, onExitToMap, onLessonFinished, fetchImpl,
}: DailyLessonPlayerProps) {
  const turns = dailyPath.todayLesson.turns;
  const isEthnic = dailyPath.learnerProfile === 'ETHNIC_MINORITY';
  const isGuestPreview = !authToken.trim() || !childId.trim();
  const needsConsent = !isGuestPreview && !consentActive;
  const [turnIdx, setTurnIdx] = useState(0);
  const currentTurn: DailyPathTurnType | undefined = turns[turnIdx];
  const [playbackRate, setPlaybackRate] = useState<0.8 | 1>(
    Boolean(isEthnic || currentTurn?.exercise.slowPlaybackDefault) ? 0.8 : 1,
  );
  const [playingModel, setPlayingModel] = useState(false);
  const [recording, setRecording] = useState(false);
  const [scoringBusy, setScoringBusy] = useState(false);
  const [selectedChoice, setSelectedChoice] = useState<'target' | 'foil' | null>(null);
  const [scoreResult, setScoreResult] = useState<PronunciationScoreResponseType | null>(initialScorePreview);
  const [turnDone, setTurnDone] = useState(Boolean(initialScorePreview));
  const [lessonCompleted, setLessonCompleted] = useState(initialCompleted);
  const [earnedXp, setEarnedXp] = useState(0);
  const [correctTurns, setCorrectTurns] = useState(0);
  const [liveStreakDays, setLiveStreakDays] = useState(dailyPath.streakDays);
  const [statusNotice, setStatusNotice] = useState('');
  const [retryAlert, setRetryAlert] = useState('');

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pcmTapRef = useRef<WebAudioLosslessWavTap | null>(null);
  const turnStartMsRef = useRef<number>(Date.now());
  const lessonRunIdRef = useRef<string>(`hoc-${Date.now().toString(36)}`);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      pcmTapRef.current?.dispose();
      if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
      streamRef.current?.getTracks().forEach(t => t.stop());
      audioRef.current?.pause();
    };
  }, []);

  useEffect(() => {
    setPlaybackRate(Boolean(isEthnic || currentTurn?.exercise.slowPlaybackDefault) ? 0.8 : 1);
    turnStartMsRef.current = Date.now();
  }, [currentTurn?.exercise.id, currentTurn?.exercise.slowPlaybackDefault, isEthnic, turnIdx]);

  const playNorthernModel = useCallback(() => {
    if (!currentTurn?.exercise.modelAudio || typeof Audio === 'undefined') return;
    const resolved = resolveMediaHref(apiUrl, currentTurn.exercise.modelAudio);
    if (!resolved) return;
    const el = audioRef.current ?? (audioRef.current = new Audio());
    el.pause();
    configureCrossOriginSampleAudio(el, resolved);
    el.src = resolved;
    el.playbackRate = playbackRate;
    setPlayingModel(true);
    el.onended = () => mountedRef.current && setPlayingModel(false);
    el.onerror = () => mountedRef.current && setPlayingModel(false);
    void el.play().catch(() => mountedRef.current && setPlayingModel(false));
  }, [apiUrl, currentTurn?.exercise.modelAudio, playbackRate]);

  const submitDailyTurn = useCallback(
    async (turn: DailyPathTurnType, verdict: PronunciationVerdictType, isFinalTurn: boolean) => {
      const xpGain = verdict === 'CORRECT' ? 15 : 10;
      const elapsedSec = Math.min(120, Math.max(12, Math.round((Date.now() - turnStartMsRef.current) / 1000)));
      setEarnedXp(prev => prev + xpGain);
      if (verdict === 'CORRECT') setCorrectTurns(prev => prev + 1);
      if (isGuestPreview) {
        if (isFinalTurn) setLiveStreakDays(prev => Math.max(1, prev + (dailyPath.goalMet ? 0 : 1)));
        return;
      }
      if (!consentActive) return;
      const fetcher = fetchImpl ?? fetch;
      const unitId = dailyPath.todayLesson.unitId;
      const idempotencyKey = `${lessonRunIdRef.current}-${unitId}-${turn.turnIndex}`.slice(0, 120);
      try {
        const res = await fetcher(`${apiUrl}/children/${encodeURIComponent(childId)}/daily-turn`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${authToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            exerciseId: turn.exercise.id,
            verdict,
            durationSeconds: elapsedSec,
            xpEarned: xpGain,
            ...(verdict === 'CONFUSED' ? { confusedGroup: turn.exercise.phonologicalPair } : {}),
            source: 'DAILY_LESSON',
            lessonCompleted: isFinalTurn,
            idempotencyKey,
            unitId,
          }),
        });
        if (res.ok) {
          const parsed = CompleteDailyTurnResponse.safeParse(await res.json());
          if (parsed.success && mountedRef.current) {
            setLiveStreakDays(parsed.data.streakDays);
            if (isFinalTurn && onLessonFinished) onLessonFinished(parsed.data);
          }
        }
      } catch {
        // Keep friendly offline-tolerant UX after turn is scored.
      }
    },
    [apiUrl, authToken, childId, consentActive, dailyPath.goalMet, dailyPath.todayLesson.unitId, fetchImpl, isGuestPreview, onLessonFinished],
  );

  const scoreAudioBlob = useCallback(
    async (audioBlob: Blob, turn: DailyPathTurnType, isFinalTurn: boolean) => {
      setScoringBusy(true);
      setStatusNotice('');
      setRetryAlert('');
      const targetText = turn.exercise.targetText;
      const hookVerdict = typeof window !== 'undefined' ? window.__SPEAKUP_TEST_DAILY_LESSON__?.mockScoreVerdict : undefined;

      if (hookVerdict || isGuestPreview) {
        const preview = buildSyntheticPronunciationScore(targetText, hookVerdict ?? 'CORRECT', dailyPath.learnerProfile);
        if (!mountedRef.current) return;
        setScoreResult(preview);
        setTurnDone(true);
        setScoringBusy(false);
        await submitDailyTurn(turn, preview.overallVerdict, isFinalTurn);
        return;
      }
      if (!consentActive) {
        setScoringBusy(false);
        setRetryAlert(CONSENT_REQUIRED_MSG);
        return;
      }

      const fetcher = fetchImpl ?? fetch;
      try {
        const url = `${apiUrl}/children/${encodeURIComponent(childId)}/pronunciation-score?targetText=${encodeURIComponent(targetText)}&exerciseId=${encodeURIComponent(turn.exercise.id)}`;
        const res = await fetcher(url, {
          method: 'POST',
          headers: { Authorization: `Bearer ${authToken}`, 'Content-Type': audioBlob.type || 'audio/wav' },
          body: audioBlob,
        });
        if (res.ok) {
          const parsed = PronunciationScoreResponse.safeParse(await res.json());
          if (parsed.success) {
            if (!mountedRef.current) return;
            setScoreResult(parsed.data);
            setTurnDone(true);
            setScoringBusy(false);
            await submitDailyTurn(turn, parsed.data.overallVerdict, isFinalTurn);
            return;
          }
        }
        if (!mountedRef.current) return;
        setScoringBusy(false);
        setTurnDone(false);
        setScoreResult(null);
        setRetryAlert(
          res.status === 403 || res.status === 409
            ? CONSENT_REQUIRED_MSG
            : 'Chưa nhận rõ bản thu vừa rồi do kết nối bận. Bé nghỉ một nhịp rồi bấm thu lại nhé!',
        );
      } catch {
        if (!mountedRef.current) return;
        setScoringBusy(false);
        setTurnDone(false);
        setScoreResult(null);
        setRetryAlert('Chưa kết nối được máy chủ nghe giọng lúc này. Bé nghỉ một nhịp rồi bấm thu lại nhé!');
      }
    },
    [apiUrl, authToken, childId, consentActive, dailyPath.learnerProfile, fetchImpl, isGuestPreview, submitDailyTurn],
  );

  const handleToggleRecord = useCallback(async () => {
    if (!currentTurn || scoringBusy) return;
    if (recording) {
      if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
      setRecording(false);
      return;
    }
    if (needsConsent) {
      setRetryAlert(CONSENT_REQUIRED_MSG);
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setStatusNotice('Thiết bị chưa bật micro. Bé có thể dùng nút hoàn thành lượt bên dưới.');
      return;
    }
    try {
      setRetryAlert('');
      audioRef.current?.pause();
      setPlayingModel(false);
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      streamRef.current = stream;
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find(t => MediaRecorder.isTypeSupported(t)) ?? '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 96000 }) : new MediaRecorder(stream);
      recorderRef.current = recorder;
      pcmTapRef.current?.dispose();
      const wavTap = attachWebAudioLosslessWavTap(stream);
      pcmTapRef.current = wavTap;
      const chunks: Blob[] = [];
      recorder.ondataavailable = ev => ev.data.size > 0 && chunks.push(ev.data);
      const activeTurn = currentTurn;
      const isFinalTurn = turnIdx >= turns.length - 1;
      recorder.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        if (mountedRef.current) setRecording(false);
        const wavBlob = wavTap?.stopAndEncodeWav() ?? null;
        if (pcmTapRef.current === wavTap) pcmTapRef.current = null;
        const payload = wavBlob && wavBlob.size > 44 ? wavBlob : new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        void scoreAudioBlob(payload, activeTurn, isFinalTurn);
      };
      recorder.start(150);
      setRecording(true);
    } catch {
      setStatusNotice('Micro chưa mở quyền. Mình có thể bấm nút hoàn thành lượt không cần micro nhé.');
    }
  }, [currentTurn, needsConsent, recording, scoreAudioBlob, scoringBusy, turnIdx, turns.length]);

  const completeTurnDeterministic = useCallback(
    async (verdict: PronunciationVerdictType = 'CORRECT') => {
      if (!currentTurn || lessonCompleted) return;
      const isFinal = turnIdx >= turns.length - 1;
      setRetryAlert('');
      if (currentTurn.turnKind === 'LISTEN_SELECT') {
        setSelectedChoice(verdict === 'CORRECT' ? 'target' : 'foil');
      } else {
        setScoreResult(buildSyntheticPronunciationScore(currentTurn.exercise.targetText, verdict, dailyPath.learnerProfile));
      }
      setTurnDone(true);
      await submitDailyTurn(currentTurn, verdict, isFinal);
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
        for (let i = turnIdx; i < turns.length; i += 1) {
          await submitDailyTurn(turns[i]!, verdict, i === turns.length - 1);
        }
        if (mountedRef.current) setLessonCompleted(true);
      },
      getState: () => ({ turnIndex: turnIdx, totalTurns: turns.length, completed: lessonCompleted, earnedXp, streakDays: liveStreakDays }),
    };
    return () => {
      delete window.__SPEAKUP_TEST_DAILY_LESSON__;
    };
  }, [completeTurnDeterministic, earnedXp, lessonCompleted, liveStreakDays, submitDailyTurn, turnIdx, turns]);

  if (lessonCompleted || !currentTurn) {
    return (
      <LessonCelebrationCard
        dailyPath={dailyPath} totalTurns={turns.length} correctTurns={correctTurns}
        earnedXp={earnedXp} liveStreakDays={liveStreakDays} onExitToMap={onExitToMap}
      />
    );
  }

  return (
    <section className="hoc-player-card" data-testid="hoc.lesson.player">
      <LessonPlayerHeader
        turns={turns} turnIdx={turnIdx} sourceBucket={currentTurn.sourceBucket}
        playbackRate={playbackRate} onChangeRate={setPlaybackRate} onExitToMap={onExitToMap}
      />
      <LessonSessionBanners isGuestPreview={isGuestPreview} needsConsent={needsConsent} retryAlert={retryAlert} />

      {currentTurn.turnKind === 'LISTEN_SELECT' ? (
        <ListenSelectTurnStage
          turn={currentTurn} apiUrl={apiUrl} isEthnic={isEthnic} playingModel={playingModel}
          selectedChoice={selectedChoice} turnDone={turnDone} onPlayModel={playNorthernModel}
          onPickChoice={kind => {
            setSelectedChoice(kind);
            if (kind === 'target' && !turnDone) {
              setTurnDone(true);
              void submitDailyTurn(currentTurn, 'CORRECT', turnIdx >= turns.length - 1);
            }
          }}
        />
      ) : (
        <SpeakingTurnStage
          turn={currentTurn} apiUrl={apiUrl} isEthnic={isEthnic}
          hideTargetText={currentTurn.turnKind === 'PICTURE_NAMING' && !turnDone}
          playingModel={playingModel} recording={recording} scoringBusy={scoringBusy}
          onPlayModel={playNorthernModel} onToggleRecord={() => void handleToggleRecord()}
        />
      )}

      {statusNotice && <p className="hoc-gentle-coach">{statusNotice}</p>}
      {scoreResult && (
        <SyllableColorFeedback
          syllables={scoreResult.syllables} learnerProfile={dailyPath.learnerProfile}
          coachingHint={scoreResult.coachingHint} phonologicalPair={currentTurn.exercise.phonologicalPair}
          playingNorthernAudio={playingModel} onReplayNorthernModel={currentTurn.exercise.modelAudio ? playNorthernModel : undefined}
        />
      )}

      <footer className="hoc-player-footer">
        {!turnDone ? (
          <button type="button" className="hoc-btn hoc-btn-secondary" onClick={() => void completeTurnDeterministic('CORRECT')} data-testid="hoc.lesson.a11y-complete-turn">
            <PopIcon name="check" size={18} />
            <span>Hoàn thành lượt này (chế độ bàn phím)</span>
          </button>
        ) : (
          <button
            type="button" className="hoc-btn hoc-btn-primary" data-testid="hoc.lesson.next-turn-btn"
            onClick={() => {
              audioRef.current?.pause();
              setPlayingModel(false);
              if (turnIdx >= turns.length - 1) setLessonCompleted(true);
              else {
                setTurnIdx(prev => prev + 1);
                setSelectedChoice(null); setScoreResult(null); setTurnDone(false);
                setStatusNotice(''); setRetryAlert('');
              }
            }}
          >
            <PopIcon name="arrow-right" size={18} />
            <span>{turnIdx >= turns.length - 1 ? 'Xem quà thưởng hôm nay' : 'Sang lượt tiếp theo'}</span>
          </button>
        )}
      </footer>
    </section>
  );
}
