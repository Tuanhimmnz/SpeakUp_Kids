'use client';

import React, { useEffect, useState } from 'react';
import type { MascotState } from '@speakup/contracts';

export function useSystemReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  return reduced;
}

export type ChichPoseInput = MascotState | 'idle' | 'gentle-guide';

export type CanonicalChichPose = MascotState;

export function normalizeChichPose(input: ChichPoseInput): CanonicalChichPose {
  if (input === 'idle') return 'hello';
  if (input === 'gentle-guide') return 'ask-adult';
  return input;
}

const POSE_ARIA_LABELS: Record<CanonicalChichPose, string> = {
  hello: 'Chim Chích vẫy cánh chào bé',
  listening: 'Chim Chích nghiêng tai lắng nghe giọng nói',
  thinking: 'Chim Chích đang suy nghĩ cùng tia sáng lấp lánh',
  happy: 'Chim Chích vỗ cánh mừng lượt luyện hoàn tất',
  'ask-adult': 'Chim Chích mời người lớn đồng hành hỗ trợ',
  sleepy: 'Chim Chích nghỉ ngơi dịu dàng',
};

export function MascotChichSvg({
  state,
  size = 76,
  reducedMotion,
}: {
  state: ChichPoseInput;
  size?: number;
  reducedMotion?: boolean;
}) {
  const systemReduced = useSystemReducedMotion();
  const isReduced = reducedMotion ?? systemReduced;
  const pose = normalizeChichPose(state);

  return (
    <span
      className={
        pose === 'listening'
          ? 'chich-svg-wrap chich-pose-listening'
          : pose === 'thinking'
            ? 'chich-svg-wrap chich-pose-thinking'
            : pose === 'happy'
              ? 'chich-svg-wrap chich-pose-happy'
              : pose === 'ask-adult'
                ? 'chich-svg-wrap chich-pose-ask-adult'
                : pose === 'sleepy'
                  ? 'chich-svg-wrap chich-pose-sleepy'
                  : 'chich-svg-wrap chich-pose-hello'
      }
      data-mascot-pose={pose}
      data-reduced-motion={isReduced ? 'true' : 'false'}
      role="img"
      aria-label={POSE_ARIA_LABELS[pose]}
    >
      <svg
        className={isReduced ? 'chich-svg chich-reduced-motion' : 'chich-svg'}
        width={size}
        height={size}
        viewBox="0 0 120 120"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <style>{`
          .chich-svg.chich-reduced-motion,
          .chich-svg.chich-reduced-motion *,
          .chich-svg-wrap .chich-svg.chich-reduced-motion,
          .chich-svg-wrap .chich-svg.chich-reduced-motion * {
            animation: none;
            transition: none;
          }
          @media (prefers-reduced-motion: reduce) {
            .chich-svg,
            .chich-svg *,
            .chich-svg-wrap .chich-svg,
            .chich-svg-wrap .chich-svg *,
            .chich-wing-left,
            .chich-wing-right,
            .chich-wing-anim,
            .chich-pupil,
            .chich-note,
            .chich-notes,
            .chich-eyelids,
            .chich-crest,
            .chich-sparkles,
            .chich-celebrate-stars,
            .chich-thought-dot {
              animation: none;
              transition: none;
            }
          }
        `}</style>
        <circle cx="60" cy="62" r="50" fill="hsl(196 86% 94%)" />
        <ellipse cx="60" cy="102" rx="28" ry="6" fill="hsl(196 42% 84%)" />

        <g className="chich-crest">
          <path
            d="M55 24C52 14 57 9 62 15C64 11 71 12 68 22C73 19 76 24 70 29Z"
            fill="hsl(178 68% 34%)"
          />
          <circle cx="62" cy="13" r="3" fill="hsl(43 96% 58%)" />
        </g>

        <g className="chich-wing-left">
          <path
            d="M31 63C19 58 15 72 25 81C31 86 38 82 39 74Z"
            fill="hsl(178 68% 34%)"
          />
          <path
            d="M28 67C22 66 21 73 27 77"
            stroke="hsl(174 72% 76%)"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </g>

        <path
          d="M33 61C33 40 45 27 60 27C75 27 87 40 87 61C87 82 76 95 60 95C44 95 33 82 33 61Z"
          fill="hsl(196 82% 46%)"
        />
        <path
          d="M42 66C42 52 50 45 60 45C70 45 78 52 78 66C78 81 70 91 60 91C50 91 42 81 42 66Z"
          fill="hsl(43 96% 68%)"
        />
        <path
          d="M48 70C52 74 68 74 72 70"
          stroke="hsl(36 92% 52%)"
          strokeWidth="2.2"
          strokeLinecap="round"
        />

        <g className="chich-wing-right chich-wing-anim">
          <path
            d={
              pose === 'hello' || pose === 'happy'
                ? 'M84 56C97 44 105 56 95 69C89 76 82 72 81 64Z'
                : pose === 'listening'
                  ? 'M83 52C96 42 103 52 95 64C90 70 83 67 82 60Z'
                  : 'M85 63C97 58 101 72 91 81C85 86 78 82 77 74Z'
            }
            fill="hsl(178 68% 32%)"
          />
        </g>

        <path d="M51 94L47 102M51 94L53 102" stroke="hsl(24 88% 50%)" strokeWidth="3" strokeLinecap="round" />
        <path d="M69 94L67 102M69 94L73 102" stroke="hsl(24 88% 50%)" strokeWidth="3" strokeLinecap="round" />

        <ellipse cx="44" cy="56" rx="5" ry="3.2" fill="hsl(12 90% 76%)" />
        <ellipse cx="76" cy="56" rx="5" ry="3.2" fill="hsl(12 90% 76%)" />

        <g className="chich-eyes">
          {pose === 'happy' ? (
            <>
              <path
                d="M44 48C46 43 52 43 54 48"
                stroke="hsl(222 36% 16%)"
                strokeWidth="3.2"
                strokeLinecap="round"
              />
              <path
                d="M66 48C68 43 74 43 76 48"
                stroke="hsl(222 36% 16%)"
                strokeWidth="3.2"
                strokeLinecap="round"
              />
            </>
          ) : pose === 'sleepy' ? (
            <>
              <path
                d="M44 49C46 53 52 53 54 49"
                stroke="hsl(222 36% 20%)"
                strokeWidth="2.8"
                strokeLinecap="round"
              />
              <path
                d="M66 49C68 53 74 53 76 49"
                stroke="hsl(222 36% 20%)"
                strokeWidth="2.8"
                strokeLinecap="round"
              />
            </>
          ) : (
            <>
              <circle cx="49" cy="48" r="5.2" fill="hsl(222 36% 15%)" />
              <circle cx="71" cy="48" r="5.2" fill="hsl(222 36% 15%)" />
              <circle cx="50.8" cy="46.2" r="1.9" fill="#ffffff" />
              <circle cx="72.8" cy="46.2" r="1.9" fill="#ffffff" />
            </>
          )}
        </g>

        <path
          d="M55 53L65 53L60 61Z"
          fill="hsl(16 90% 56%)"
          stroke="hsl(16 84% 44%)"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />

        {pose === 'listening' && (
          <g className="chich-notes">
            <circle cx="98" cy="34" r="3.4" fill="hsl(178 68% 32%)" />
            <path
              d="M101 34V22L109 20V30"
              stroke="hsl(178 68% 32%)"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="106" cy="30" r="3.1" fill="hsl(43 96% 52%)" />
            <path
              d="M93 44C97 40 99 35 97 30"
              stroke="hsl(196 82% 46%)"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </g>
        )}

        {pose === 'thinking' && (
          <g className="chich-sparkles">
            <circle
              className="chich-thought-dot chich-thought-dot-1"
              cx="79"
              cy="28"
              r="2.4"
              fill="hsl(196 82% 52%)"
            />
            <circle
              className="chich-thought-dot chich-thought-dot-2"
              cx="85"
              cy="21"
              r="3.1"
              fill="hsl(178 68% 38%)"
            />
            <circle
              className="chich-thought-dot chich-thought-dot-3"
              cx="93"
              cy="16"
              r="3.8"
              fill="hsl(43 96% 54%)"
            />
            <circle
              cx="94"
              cy="34"
              r="8"
              fill="hsl(43 98% 88%)"
              stroke="hsl(178 68% 32%)"
              strokeWidth="2.6"
            />
            <path
              d="M100 40L106 46"
              stroke="hsl(178 68% 32%)"
              strokeWidth="3"
              strokeLinecap="round"
            />
            <path
              d="M24 30L26 24L28 30L34 32L28 34L26 40L24 34L18 32Z"
              fill="hsl(43 96% 55%)"
            />
          </g>
        )}

        {pose === 'happy' && (
          <g className="chich-celebrate-stars">
            <path
              d="M22 28L24.5 21L27 28L34 30.5L27 33L24.5 40L22 33L15 30.5Z"
              fill="hsl(43 96% 54%)"
            />
            <path
              d="M96 24L98 18L100 24L106 26L100 28L98 34L96 28L90 26Z"
              fill="hsl(160 64% 42%)"
            />
            <circle cx="32" cy="18" r="3" fill="hsl(12 90% 64%)" />
            <circle cx="88" cy="16" r="2.8" fill="hsl(196 84% 52%)" />
          </g>
        )}

        {pose === 'ask-adult' && (
          <g className="chich-sparkles">
            <path
              d="M95 24L104 28V35C104 41 100 45 95 47C90 45 86 41 86 35V28L95 24Z"
              fill="hsl(178 68% 34%)"
            />
            <path
              d="M92 35L94.5 37.5L99 32.5"
              stroke="#ffffff"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </g>
        )}

        {pose === 'sleepy' && (
          <g className="chich-notes">
            <path
              d="M94 22C89 24 88 31 92 35C96 39 102 38 105 34C99 35 94 30 94 22Z"
              fill="hsl(43 92% 58%)"
            />
            <circle cx="84" cy="36" r="2.6" fill="hsl(210 68% 72%)" />
            <circle cx="89" cy="28" r="1.9" fill="hsl(210 68% 72%)" />
          </g>
        )}
      </svg>
    </span>
  );
}
