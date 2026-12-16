'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { PopIcon } from '../_ui/icons';
import {
  scoreGuestLessonAudioViaVoiceLab,
  startIosOneShotAudioCapture,
  type ActiveIosOneShotCapture,
} from '../_ui/ios-voice-capture';
import { buildSyntheticPronunciationScore } from '../hoc/hoc-preview-data';

export interface GuestInlineMicTrialProps {
  readonly apiUrl: string;
  readonly targetWord: string;
  readonly minimalPairWord?: string | null;
  readonly activeQuickTryGroupMeta: {
    readonly shortBadge: string;
    readonly pairGroup: string;
  };
  readonly onAfterMicOpened?: () => void;
}

export function GuestInlineMicTrialButton({
  apiUrl,
  targetWord,
  minimalPairWord,
  activeQuickTryGroupMeta,
  onAfterMicOpened,
}: GuestInlineMicTrialProps) {
  const [phase, setPhase] = useState<'idle' | 'recording' | 'scoring'>('idle');
  const [feedbackMsg, setFeedbackMsg] = useState<string>('');
  const captureRef = useRef<ActiveIosOneShotCapture | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      captureRef.current?.abort();
      captureRef.current = null;
    };
  }, []);

  const scoreCapturedBlob = useCallback(
    async (blob: Blob) => {
      captureRef.current = null;
      if (!mountedRef.current) return;
      if (!blob || blob.size < 44) {
        setPhase('idle');
        setFeedbackMsg('Chưa nghe rõ tiếng nói — bạn chạm Nói thử rồi đọc to rõ từ mẫu nhé.');
        return;
      }
      setPhase('scoring');
      setFeedbackMsg(`Chim Chích đang chấm thử “${targetWord}”…`);
      const res = await scoreGuestLessonAudioViaVoiceLab({
        apiUrl,
        audioBlob: blob,
        targetText: targetWord,
        minimalPairText: minimalPairWord ?? null,
        learnerProfile: 'NORTH_STANDARD',
        buildFallbackScore: buildSyntheticPronunciationScore,
      });
      if (!mountedRef.current) return;
      setPhase('idle');
      if (!res.ok) {
        setFeedbackMsg(res.retryMessage);
        return;
      }
      setFeedbackMsg(
        res.data.overallVerdict === 'CORRECT'
          ? `Phát âm rõ ràng “${targetWord}”! ${res.data.coachingHint}`
          : `Gợi ý cho “${targetWord}”: ${res.data.coachingHint}`,
      );
    },
    [apiUrl, minimalPairWord, targetWord],
  );

  const handleTapMic = useCallback(() => {
    if (phase === 'scoring') return;
    if (phase === 'recording') {
      captureRef.current?.stop();
      return;
    }
    // Dòng đồng bộ số 1: gọi startIosOneShotAudioCapture -> getUserMedia ngay trong tick sự kiện chạm!
    const capturePromise = startIosOneShotAudioCapture({
      maxDurationMs: 2600,
      isStillCurrent: () => mountedRef.current,
      onFinalized: ({ blob }) => {
        void scoreCapturedBlob(blob);
      },
      onAborted: () => {
        captureRef.current = null;
        if (mountedRef.current) {
          setPhase('idle');
        }
      },
    });
    onAfterMicOpened?.();
    setPhase('recording');
    setFeedbackMsg(`Đang lắng nghe “${targetWord}”… Chạm lần nữa để chấm ngay.`);
    void capturePromise
      .then(handle => {
        if (!handle) {
          if (mountedRef.current) setPhase('idle');
          return;
        }
        if (!mountedRef.current) {
          handle.abort();
          return;
        }
        captureRef.current = handle;
      })
      .catch(() => {
        if (!mountedRef.current) return;
        setPhase('idle');
        setFeedbackMsg(
          'Trình duyệt chưa cấp quyền Micro. Bạn hãy cho phép Micro trên Safari hoặc mở Phòng thử giọng.',
        );
      });
  }, [onAfterMicOpened, phase, scoreCapturedBlob, targetWord]);

  return (
    <>
      <button
        type="button"
        className={
          phase === 'recording'
            ? 'pop-btn pop-btn-primary guest-voice-shuffle-btn'
            : 'secondary guest-voice-shuffle-btn'
        }
        aria-pressed={phase === 'recording'}
        onClick={handleTapMic}
        data-testid="home.voice-deck.try-ln-mic"
      >
        <PopIcon name={phase === 'recording' ? 'stop' : 'mic'} size={15} />
        <span>
          {phase === 'recording'
            ? `Dừng & chấm “${targetWord}”`
            : phase === 'scoring'
              ? 'Đang chấm giọng…'
              : `Nói thử ${activeQuickTryGroupMeta.shortBadge}`}
        </span>
      </button>
      <Link
        href={`/voice-lab?group=${encodeURIComponent(activeQuickTryGroupMeta.pairGroup)}`}
        className="secondary guest-voice-shuffle-btn"
        data-testid="home.voice-deck.open-voicelab"
      >
        <PopIcon name="sparkles" size={15} />
        <span>Phòng thử giọng</span>
      </Link>
      {feedbackMsg && (
        <p
          role="status"
          aria-live="polite"
          className="muted mt-8 full-width"
          data-testid="home.voice-deck.mic-status"
        >
          {feedbackMsg}
        </p>
      )}
    </>
  );
}
