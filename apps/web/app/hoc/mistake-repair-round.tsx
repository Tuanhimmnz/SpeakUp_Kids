'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CompleteDailyTurnResponse,
  PronunciationScoreResponse,
  type DailyPathResponseType,
  type DailyPathTurnType,
  type PronunciationVerdictType,
} from '@speakup/contracts';
import { resolveApiBaseUrl } from '../_ui/api-url';
import { PopIcon } from '../_ui/icons';
import { resolveMediaHref } from '../_ui/media-url';
import { ArticulationMirrorPanel } from './articulation-mirror-panel';
import { sanitizeChildFeedbackText } from './hoc-preview-data';
import { useLessonAudio } from './use-lesson-audio';

export interface MistakeRepairMiniRoundProps {
  readonly dailyPath: DailyPathResponseType;
  readonly missedTurns: readonly DailyPathTurnType[];
  readonly apiUrl?: string;
  readonly authToken?: string;
  readonly childId?: string;
  readonly consentActive?: boolean;
  readonly fetchImpl?: typeof fetch;
  readonly onRepairEarnedXp: (xpDelta: number) => void;
  readonly onRepairCompleted: () => void;
  readonly onSkipRepair: () => void;
}

const CONSENT_MSG =
  'Hồ sơ bé chưa bật đồng thuận thu âm. Bé có thể bấm nút Qua lượt ôn bên dưới nhé.';

function createRepairNonce(): string {
  const rand =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  return `repair_${rand}`;
}

export function MistakeRepairMiniRound({
  dailyPath,
  missedTurns,
  apiUrl,
  authToken = '',
  childId = '',
  consentActive = true,
  fetchImpl,
  onRepairEarnedXp,
  onRepairCompleted,
  onSkipRepair,
}: MistakeRepairMiniRoundProps) {
  const resolvedApiUrl = apiUrl ?? resolveApiBaseUrl(process.env.NEXT_PUBLIC_API_URL);
  const cappedTurns = missedTurns.slice(0, 2);
  const [repairIdx, setRepairIdx] = useState(0);
  const [scoringBusy, setScoringBusy] = useState(false);
  const [coachNotice, setCoachNotice] = useState('');
  const currentTurn = cappedTurns[repairIdx];

  const isGuestPreview = !authToken.trim() || !childId.trim();
  const needsConsent = !isGuestPreview && !consentActive;
  const runKeyRef = useRef<string>(createRepairNonce());
  const busyRef = useRef(false);
  const startMsRef = useRef<number>(Date.now());
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    startMsRef.current = Date.now();
  }, [repairIdx]);

  const postRepairDailyTurn = useCallback(
    async (turn: DailyPathTurnType, verdict: PronunciationVerdictType) => {
      if (isGuestPreview || !consentActive) return;
      const fetcher = fetchImpl ?? fetch;
      const xpGain = verdict === 'CORRECT' ? 5 : 0;
      const elapsedSec = Math.min(
        90,
        Math.max(8, Math.round((Date.now() - startMsRef.current) / 1000)),
      );
      const unitId = dailyPath.todayLesson.unitId;
      const idempotencyKey = `${runKeyRef.current}_${turn.exercise.id}_${repairIdx}`.slice(0, 120);
      try {
        const res = await fetcher(
          `${resolvedApiUrl}/children/${encodeURIComponent(childId)}/daily-turn`,
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${authToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              exerciseId: turn.exercise.id,
              verdict,
              durationSeconds: elapsedSec,
              xpEarned: xpGain,
              ...(verdict === 'CONFUSED'
                ? { confusedGroup: turn.exercise.phonologicalPair }
                : {}),
              source: 'DAILY_LESSON',
              lessonCompleted: false,
              idempotencyKey,
              unitId,
            }),
          },
        );
        if (res.ok) {
          CompleteDailyTurnResponse.safeParse(await res.json());
          if (verdict === 'CORRECT' && mountedRef.current) {
            onRepairEarnedXp(5);
          }
        }
      } catch {
        // Keep friendly offline-tolerant repair UX without awarding unverified XP
      }
    },
    [
      authToken,
      childId,
      consentActive,
      dailyPath.todayLesson.unitId,
      fetchImpl,
      isGuestPreview,
      onRepairEarnedXp,
      repairIdx,
      resolvedApiUrl,
    ],
  );

  const advanceOrFinish = useCallback(() => {
    if (!mountedRef.current) return;
    setCoachNotice('');
    if (repairIdx + 1 >= cappedTurns.length) {
      onRepairCompleted();
    } else {
      setRepairIdx(prev => prev + 1);
    }
  }, [cappedTurns.length, onRepairCompleted, repairIdx]);

  const handleRecordedRepairBlob = useCallback(
    async (audioBlob: Blob) => {
      if (!currentTurn || busyRef.current) return;
      busyRef.current = true;
      setScoringBusy(true);
      setCoachNotice('');
      try {
        if (isGuestPreview || !consentActive) {
          advanceOrFinish();
          return;
        }
        const fetcher = fetchImpl ?? fetch;
        let resolvedVerdict: PronunciationVerdictType = 'UNCLEAR';
        try {
          const scoreUrl = `${resolvedApiUrl}/children/${encodeURIComponent(childId)}/pronunciation-score?targetText=${encodeURIComponent(currentTurn.exercise.targetText)}&exerciseId=${encodeURIComponent(currentTurn.exercise.id)}`;
          const res = await fetcher(scoreUrl, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${authToken}`,
              'Content-Type': audioBlob.type || 'audio/wav',
            },
            body: audioBlob,
          });
          if (res.ok) {
            const parsed = PronunciationScoreResponse.safeParse(await res.json());
            if (parsed.success) {
              resolvedVerdict = parsed.data.overallVerdict;
            }
          }
        } catch {
          resolvedVerdict = 'UNCLEAR';
        }
        await postRepairDailyTurn(currentTurn, resolvedVerdict);
        advanceOrFinish();
      } finally {
        busyRef.current = false;
        if (mountedRef.current) {
          setScoringBusy(false);
        }
      }
    },
    [
      advanceOrFinish,
      authToken,
      childId,
      consentActive,
      currentTurn,
      fetchImpl,
      isGuestPreview,
      postRepairDailyTurn,
      resolvedApiUrl,
    ],
  );

  const audio = useLessonAudio({
    apiUrl: resolvedApiUrl,
    modelAudio: currentTurn?.exercise.modelAudio,
    playbackRate: 0.8,
    needsConsent,
    consentRequiredMsg: CONSENT_MSG,
    scoringBusy,
    turnResetKey: `repair:${repairIdx}:${currentTurn?.exercise.id ?? ''}`,
    onRecordedBlob: blob => void handleRecordedRepairBlob(blob),
    onRetryAlert: setCoachNotice,
    onStatusNotice: setCoachNotice,
  });

  if (!currentTurn) return null;

  const promptImg = resolveMediaHref(resolvedApiUrl, currentTurn.exercise.promptImage);

  return (
    <div className="hoc-repair-stage" data-testid="hoc.repair.stage">
      <div className="hoc-repair-header">
        <span className="hoc-kicker-tag">ÔN LẠI TỪ CHƯA TRÒN · MẪU CHẬM 0,8×</span>
        <strong>
          Từ {repairIdx + 1} / {cappedTurns.length}: {currentTurn.exercise.targetText}
        </strong>
      </div>

      <div className="hoc-prompt-showcase">
        {promptImg && (
          <img
            src={promptImg}
            alt="Tranh gợi ý từ ôn nhanh"
            width={88}
            height={88}
            className="hoc-prompt-img"
          />
        )}
        <div className="hoc-prompt-copy">
          <h3 className="hoc-target-heading">{currentTurn.exercise.targetText}</h3>
          <p className="hoc-articulatory-tip">
            {sanitizeChildFeedbackText(currentTurn.exercise.articulatoryHint)}
          </p>
        </div>
      </div>

      <div className="hoc-speak-controls">
        {currentTurn.exercise.modelAudio && (
          <button
            type="button"
            className="hoc-btn hoc-btn-secondary"
            onClick={audio.playNorthernModel}
            data-testid="hoc.repair.play-slow-btn"
          >
            <PopIcon name={audio.playingModel ? 'stop' : 'turtle'} size={18} />
            <span>{audio.playingModel ? 'Đang phát mẫu 0,8×' : 'Nghe mẫu chậm 0,8×'}</span>
          </button>
        )}
        <button
          type="button"
          className={
            audio.recording ? 'hoc-btn hoc-btn-record hoc-recording' : 'hoc-btn hoc-btn-record'
          }
          disabled={scoringBusy}
          onClick={() => void audio.toggleRecording()}
          data-testid="hoc.repair.record-btn"
        >
          <PopIcon name={audio.recording ? 'stop' : 'mic'} size={20} />
          <span>
            {scoringBusy
              ? 'Đang lắng nghe...'
              : audio.recording
                ? 'Dừng ghi âm'
                : 'Đọc lại chậm rãi (+5 sao thưởng)'}
          </span>
        </button>
      </div>

      <ArticulationMirrorPanel
        phonologicalPair={currentTurn.exercise.phonologicalPair}
        targetText={currentTurn.exercise.targetText}
        learnerProfile={dailyPath.learnerProfile}
        resetKey={`repair:${repairIdx}:${currentTurn.exercise.id}`}
      />

      {coachNotice && <p className="hoc-gentle-coach">{coachNotice}</p>}

      <div className="hoc-repair-footer">
        <button
          type="button"
          className="hoc-btn hoc-btn-secondary"
          disabled={scoringBusy}
          onClick={() => {
            if (busyRef.current) return;
            audio.stopPlayback();
            advanceOrFinish();
          }}
          data-testid="hoc.repair.a11y-complete-btn"
        >
          <PopIcon name="check" size={18} />
          <span>Qua lượt ôn (không dùng micro)</span>
        </button>
        <button
          type="button"
          className="hoc-btn hoc-btn-secondary"
          disabled={scoringBusy}
          onClick={() => {
            if (busyRef.current) return;
            audio.stopPlayback();
            onSkipRepair();
          }}
          data-testid="hoc.repair.skip-btn"
        >
          <PopIcon name="close" size={18} />
          <span>Bỏ qua ôn nhanh</span>
        </button>
      </div>
    </div>
  );
}
