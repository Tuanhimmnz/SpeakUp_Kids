'use client';

import React from 'react';
import { analyzeVietnameseSyllable } from '@speakup/contracts';
import { PopIcon } from '../_ui/icons';

export type CanonicalViTone = 'ngang' | 'sắc' | 'huyền' | 'hỏi' | 'ngã' | 'nặng';
export type FinalConsonantClosureKind = 'lip_closure' | 'alveolar_stop' | 'velar_palatal';

export interface ToneTrajectoryGuide {
  readonly key: CanonicalViTone;
  readonly label: string;
  readonly gestureNote: string;
  readonly svgPath: string;
  readonly endDot?: { readonly cx: number; readonly cy: number };
}

export const TONE_TRAJECTORY_GUIDES: ReadonlyArray<ToneTrajectoryGuide> = [
  {
    key: 'ngang',
    label: 'Thanh ngang',
    gestureNote: 'Đưa bàn tay đi ngang êm và đều nhịp',
    svgPath: 'M 14 34 L 114 34',
  },
  {
    key: 'sắc',
    label: 'Thanh sắc',
    gestureNote: 'Nâng bàn tay vút đi lên sáng rõ',
    svgPath: 'M 14 50 Q 58 36 114 14',
  },
  {
    key: 'huyền',
    label: 'Thanh huyền',
    gestureNote: 'Hạ bàn tay đi xuống chậm và trầm êm',
    svgPath: 'M 14 18 Q 60 34 114 50',
  },
  {
    key: 'hỏi',
    label: 'Thanh hỏi',
    gestureNote: 'Vẽ đường gãy xuống mềm rồi lượn đi lên',
    svgPath: 'M 14 20 C 44 56, 76 56, 114 22',
  },
  {
    key: 'ngã',
    label: 'Thanh ngã',
    gestureNote: 'Nhịp ngắt nhẹ ở giữa rồi nhấc gãy cao lên',
    svgPath: 'M 14 40 Q 38 48 54 30 L 64 42 Q 88 18 114 12',
  },
  {
    key: 'nặng',
    label: 'Thanh nặng',
    gestureNote: 'Hạ bàn tay trầm xuống và dừng gọn cuối tiếng',
    svgPath: 'M 16 26 Q 52 44 88 52',
    endDot: { cx: 102, cy: 52 },
  },
];

export interface FinalConsonantMouthGuide {
  readonly kind: FinalConsonantClosureKind;
  readonly codaLabel: string;
  readonly title: string;
  readonly postureTip: string;
}

export const FINAL_CONSONANT_MOUTH_GUIDES: ReadonlyArray<FinalConsonantMouthGuide> = [
  {
    kind: 'lip_closure',
    codaLabel: '-m / -p',
    title: 'Khép đôi môi cuối từ (-m / -p)',
    postureTip: 'Hai môi chạm khép nhẹ vào nhau khi kết thúc tiếng (ngân mũi êm với -m, khép gọn với -p).',
  },
  {
    kind: 'alveolar_stop',
    codaLabel: '-n / -t',
    title: 'Đầu lưỡi chạm lợi trên (-n / -t)',
    postureTip: 'Nâng đầu lưỡi chạm nhẹ vùng lợi ngay sau răng cửa trên để giữ trọn âm cuối.',
  },
  {
    kind: 'velar_palatal',
    codaLabel: '-ng / -c / -nh',
    title: 'Khép nhẹ gốc lưỡi (-ng / -c / -nh)',
    postureTip: 'Nâng phần sau mặt lưỡi khép nhẹ lên vòm miệng, không để rơi âm cuối từ.',
  },
];

export function resolveCanonicalTone(rawTone: string, syllableText: string): CanonicalViTone {
  const lowered = rawTone.trim().toLocaleLowerCase('vi-VN');
  for (const item of TONE_TRAJECTORY_GUIDES) {
    if (lowered === item.key || lowered.includes(item.key)) return item.key;
  }
  const parsed = analyzeVietnameseSyllable(syllableText);
  if (parsed.valid) {
    const found = TONE_TRAJECTORY_GUIDES.find(item => item.key === parsed.tone);
    if (found) return found.key;
  }
  return 'ngang';
}

export function formatToneDisplayVi(rawTone: string, syllableText: string): string {
  const canonical = resolveCanonicalTone(rawTone, syllableText);
  return TONE_TRAJECTORY_GUIDES.find(item => item.key === canonical)?.label ?? 'Thanh ngang';
}

export function detectFinalConsonantClosure(
  rimeText: string,
  syllableText: string,
): FinalConsonantClosureKind | null {
  const parsed = analyzeVietnameseSyllable(syllableText);
  const target = (parsed.valid ? parsed.rhyme : rimeText).trim().toLocaleLowerCase('vi-VN');
  if (/(?:ng|nh|ch|c)$/u.test(target)) return 'velar_palatal';
  if (/(?:m|p)$/u.test(target)) return 'lip_closure';
  if (/(?:n|t)$/u.test(target)) return 'alveolar_stop';
  return null;
}

function renderMouthClosureSvg(kind: FinalConsonantClosureKind): React.ReactNode {
  if (kind === 'lip_closure') {
    return (
      <svg viewBox="0 0 128 72" width="128" height="72" className="hoc-mouth-svg" aria-hidden="true">
        <rect x="4" y="4" width="120" height="64" rx="16" fill="var(--surface-raised)" stroke="var(--border)" />
        <path d="M 28 36 Q 64 24 100 36" fill="none" stroke="#e11d48" strokeWidth="5" strokeLinecap="round" />
        <path d="M 28 38 Q 64 49 100 38" fill="none" stroke="#f43f5e" strokeWidth="5" strokeLinecap="round" />
        <line x1="32" y1="37" x2="96" y2="37" stroke="#0f766e" strokeWidth="2.5" strokeDasharray="4 3" />
        <circle cx="64" cy="37" r="5" fill="#14b8a6" />
      </svg>
    );
  }
  if (kind === 'alveolar_stop') {
    return (
      <svg viewBox="0 0 128 72" width="128" height="72" className="hoc-mouth-svg" aria-hidden="true">
        <rect x="4" y="4" width="120" height="64" rx="16" fill="var(--surface-raised)" stroke="var(--border)" />
        <path d="M 26 22 Q 64 12 102 28" fill="none" stroke="#64748b" strokeWidth="3" strokeLinecap="round" />
        <rect x="30" y="21" width="9" height="12" rx="2" fill="#f8fafc" stroke="#475569" strokeWidth="1.8" />
        <path d="M 94 52 Q 62 46 41 26" fill="none" stroke="#f59e0b" strokeWidth="6" strokeLinecap="round" />
        <circle cx="41" cy="25" r="5.5" fill="#0f766e" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 128 72" width="128" height="72" className="hoc-mouth-svg" aria-hidden="true">
      <rect x="4" y="4" width="120" height="64" rx="16" fill="var(--surface-raised)" stroke="var(--border)" />
      <path d="M 24 26 Q 66 12 104 28" fill="none" stroke="#64748b" strokeWidth="3" strokeLinecap="round" />
      <path d="M 32 50 Q 64 46 84 23 Q 96 26 104 46" fill="none" stroke="#8b5cf6" strokeWidth="6" strokeLinecap="round" />
      <circle cx="84" cy="23" r="5.5" fill="#0f766e" />
    </svg>
  );
}

export function EthnicToneTrajectoryPanel({
  activeToneKeys,
}: {
  readonly activeToneKeys: ReadonlySet<CanonicalViTone>;
}) {
  return (
    <div className="hoc-visual-guide" data-testid="hoc.guide.tone-curve">
      <div className="hoc-guide-head">
        <PopIcon name="music" size={18} />
        <strong>Đường nét thanh điệu (vẽ tay theo cao độ)</strong>
      </div>
      <div className="hoc-tone-grid">
        {TONE_TRAJECTORY_GUIDES.map(tone => {
          const isHighlighted = activeToneKeys.has(tone.key);
          return (
            <div
              key={tone.key}
              className={
                isHighlighted ? 'hoc-tone-curve-card hoc-tone-curve-active' : 'hoc-tone-curve-card'
              }
              data-testid={`hoc.tone-curve.${tone.key}`}
            >
              <div className="hoc-tone-card-head">
                <strong>{tone.label}</strong>
                {isHighlighted && <span className="hoc-guide-focus-tag">Đang luyện</span>}
              </div>
              <svg viewBox="0 0 128 64" width="128" height="64" className="hoc-tone-svg" aria-hidden="true">
                <line x1="10" y1="34" x2="118" y2="34" stroke="#cbd5e1" strokeDasharray="3 3" />
                <path
                  d={tone.svgPath}
                  fill="none"
                  stroke={isHighlighted ? '#0f766e' : '#f59e0b'}
                  strokeWidth="4.5"
                  strokeLinecap="round"
                />
                {tone.endDot && <circle cx={tone.endDot.cx} cy={tone.endDot.cy} r="4.5" fill="#0f766e" />}
              </svg>
              <small>{tone.gestureNote}</small>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function EthnicFinalConsonantPanel({
  activeClosureKind,
}: {
  readonly activeClosureKind: FinalConsonantClosureKind;
}) {
  return (
    <div className="hoc-visual-guide" data-testid="hoc.guide.final-consonant">
      <div className="hoc-guide-head">
        <PopIcon name="sparkles" size={18} />
        <strong>Khẩu hình âm cuối (giữ trọn âm khép cuối tiếng)</strong>
      </div>
      <div className="hoc-coda-grid">
        {FINAL_CONSONANT_MOUTH_GUIDES.map(guide => {
          const isHighlighted = guide.kind === activeClosureKind;
          return (
            <div
              key={guide.kind}
              className={isHighlighted ? 'hoc-coda-card hoc-coda-card-active' : 'hoc-coda-card'}
              data-testid={`hoc.coda-guide.${guide.kind}`}
            >
              <div className="hoc-tone-card-head">
                <strong>{guide.title}</strong>
                {isHighlighted && <span className="hoc-guide-focus-tag">Trọng tâm</span>}
              </div>
              {renderMouthClosureSvg(guide.kind)}
              <small>{guide.postureTip}</small>
            </div>
          );
        })}
      </div>
    </div>
  );
}
