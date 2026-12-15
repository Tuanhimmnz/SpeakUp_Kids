'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { PopIcon } from '../_ui/icons';
import { resolveMediaHref } from '../_ui/media-url';
import type { GuardianTonightPlan } from './guardian-tonight-plan';

export const TONIGHT_REFERENCE_PAIR_GAP_MS = 320;

export interface GuardianTonightCardProps {
  readonly plan: GuardianTonightPlan;
}

type TonightPlayMode = '0' | '1' | 'pair' | null;

export function GuardianTonightCard({ plan }: GuardianTonightCardProps) {
  const [clipA, clipB] = plan.referenceAudioPair;
  const [isSlow, setIsSlow] = useState<boolean>(plan.learnerProfile === 'ETHNIC_MINORITY');
  const [playingMode, setPlayingMode] = useState<TonightPlayMode>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const pairTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const playSeqRef = useRef(0);
  const isSlowRef = useRef(isSlow);
  isSlowRef.current = isSlow;

  const stopTonightAudio = useCallback(() => {
    playSeqRef.current += 1;
    if (pairTimerRef.current !== null) {
      clearTimeout(pairTimerRef.current);
      pairTimerRef.current = null;
    }
    if (audioRef.current) {
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.pause();
      audioRef.current = null;
    }
    setPlayingMode(null);
  }, []);

  useEffect(() => {
    setIsSlow(plan.learnerProfile === 'ETHNIC_MINORITY');
  }, [plan.learnerProfile]);

  useEffect(() => {
    stopTonightAudio();
    return () => {
      stopTonightAudio();
    };
  }, [plan.focusGroup, stopTonightAudio]);

  const playSingleClip = useCallback(
    (audioPath: string, seq: number, onFinished: () => void) => {
      if (typeof Audio === 'undefined') {
        setPlayingMode(null);
        return;
      }
      const resolved = resolveMediaHref('', audioPath);
      if (!resolved) {
        setPlayingMode(null);
        return;
      }
      const el = new Audio(resolved);
      const rate = isSlowRef.current ? 0.8 : 1.0;
      el.defaultPlaybackRate = rate;
      el.playbackRate = rate;
      el.onended = () => {
        if (playSeqRef.current !== seq) return;
        audioRef.current = null;
        onFinished();
      };
      el.onerror = () => {
        if (playSeqRef.current !== seq) return;
        audioRef.current = null;
        setPlayingMode(null);
      };
      audioRef.current = el;
      void el.play().catch(() => {
        if (playSeqRef.current === seq) {
          audioRef.current = null;
          setPlayingMode(null);
        }
      });
    },
    [],
  );

  const handlePlaySingle = (slot: '0' | '1') => {
    if (playingMode === slot) {
      stopTonightAudio();
      return;
    }
    stopTonightAudio();
    const seq = playSeqRef.current;
    const clip = slot === '0' ? clipA : clipB;
    setPlayingMode(slot);
    playSingleClip(clip.audioPath, seq, () => {
      setPlayingMode(null);
    });
  };

  const handlePlayPair = () => {
    if (playingMode === 'pair') {
      stopTonightAudio();
      return;
    }
    stopTonightAudio();
    const seq = playSeqRef.current;
    setPlayingMode('pair');
    playSingleClip(clipA.audioPath, seq, () => {
      pairTimerRef.current = setTimeout(() => {
        pairTimerRef.current = null;
        if (playSeqRef.current !== seq) return;
        playSingleClip(clipB.audioPath, seq, () => {
          setPlayingMode(null);
        });
      }, TONIGHT_REFERENCE_PAIR_GAP_MS);
    });
  };

  const handleToggleSlow = () => {
    setIsSlow(prev => {
      const next = !prev;
      isSlowRef.current = next;
      if (audioRef.current) {
        try {
          const rate = next ? 0.8 : 1.0;
          audioRef.current.defaultPlaybackRate = rate;
          audioRef.current.playbackRate = rate;
        } catch {
          // Ignore live playbackRate updates on unsupported runtimes.
        }
      }
      return next;
    });
  };

  return (
    <section
      className="ph-card ph-tonight-card ph-no-print"
      aria-labelledby="ph-tonight-heading"
      data-testid="phu-huynh.tonight-card"
    >
      <div className="ph-section-head">
        <div>
          <p className="ph-eyebrow">ĐỒNG HÀNH TẠI NHÀ · 5 PHÚT TỐI NAY</p>
          <h2 id="ph-tonight-heading" className="ph-title">
            Gợi ý 5 phút tối nay cùng con
          </h2>
          <p className="ph-subtitle">
            {plan.ageBandLabelVi} · {plan.profileBadgeVi}
          </p>
        </div>
        <Link
          href={plan.practiceHref}
          className="ph-btn ph-btn-primary"
          data-testid="phu-huynh.tonight-open-hoc"
        >
          <PopIcon name="play" size={16} />
          <span>Mở lộ trình 5 phút</span>
        </Link>
      </div>

      <div className="ph-tonight-meta">
        <span className="ph-badge ph-badge-growing">{plan.labelVi}</span>
        <span className="ph-coda-chip">
          Cặp từ tối nay: {plan.sampleWords[0]} · {plan.sampleWords[1]}
        </span>
        <span className="ph-badge ph-badge-steady">{plan.totalMinutes} phút · 3 bước nhỏ</span>
      </div>

      <div className="ph-tonight-audio-bar" role="group" aria-label="Nghe mẫu giọng Bắc cặp từ tối nay">
        <button
          type="button"
          className={playingMode === '0' ? 'ph-btn ph-btn-pin-active' : 'ph-btn ph-btn-secondary'}
          aria-pressed={playingMode === '0'}
          onClick={() => handlePlaySingle('0')}
          data-testid="phu-huynh.tonight-play.0"
        >
          <PopIcon name={playingMode === '0' ? 'stop' : 'volume-wave'} size={16} />
          <span>Nghe mẫu: {clipA.spokenLabelVi}</span>
        </button>

        <button
          type="button"
          className={playingMode === '1' ? 'ph-btn ph-btn-pin-active' : 'ph-btn ph-btn-secondary'}
          aria-pressed={playingMode === '1'}
          onClick={() => handlePlaySingle('1')}
          data-testid="phu-huynh.tonight-play.1"
        >
          <PopIcon name={playingMode === '1' ? 'stop' : 'volume-wave'} size={16} />
          <span>Nghe mẫu: {clipB.spokenLabelVi}</span>
        </button>

        <button
          type="button"
          className={playingMode === 'pair' ? 'ph-btn ph-btn-pin-active' : 'ph-btn ph-btn-secondary'}
          aria-pressed={playingMode === 'pair'}
          onClick={handlePlayPair}
          data-testid="phu-huynh.tonight-play-pair"
        >
          <PopIcon name={playingMode === 'pair' ? 'stop' : 'headphones'} size={16} />
          <span>Nghe đối chiếu cặp từ</span>
        </button>

        <button
          type="button"
          className={isSlow ? 'ph-btn ph-btn-pin-active' : 'ph-btn ph-btn-secondary'}
          aria-pressed={isSlow}
          onClick={handleToggleSlow}
          data-testid="phu-huynh.tonight-speed-toggle"
        >
          <PopIcon name={isSlow ? 'turtle' : 'play'} size={16} />
          <span>{isSlow ? 'Chậm 0,8×' : 'Chuẩn 1,0×'}</span>
        </button>
      </div>

      <div className="ph-tonight-grid" role="list" aria-label="3 bước đồng hành 5 phút tối nay">
        {plan.steps.map(step => (
          <article
            key={step.stepNumber}
            role="listitem"
            className="ph-tonight-step"
            data-testid={`phu-huynh.tonight-step.${step.stepNumber}`}
          >
            <div className="ph-tonight-step-head">
              <span className="ph-badge ph-badge-growing">Bước {step.stepNumber}</span>
              <span className="ph-phoneme-count">{step.minutes} phút</span>
            </div>
            <strong>{step.title}</strong>
            <p className="ph-phoneme-tip">{step.instruction}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
