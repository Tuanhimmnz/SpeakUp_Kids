'use client';

import React, { useEffect, useId, useMemo, useState } from 'react';
import { PopIcon } from './icons';
import {
  VOCAL_TRACT_PRESETS,
  inferVocalTractMode,
  type VocalTractMode,
  type VocalTractPreset,
} from './sagittal-vocal-tract-modes';

export { VOCAL_TRACT_PRESETS, inferVocalTractMode, type VocalTractMode, type VocalTractPreset };

export function SagittalVocalTractCoach({
  targetText,
  contrastText,
  phonologicalPair,
  isAnimating = false,
  compact = false,
  onPlayTargetSample,
  onPlayContrastSample,
}: {
  targetText?: string | null;
  contrastText?: string | null;
  phonologicalPair?: string | null;
  isAnimating?: boolean;
  compact?: boolean;
  onPlayTargetSample?: () => void;
  onPlayContrastSample?: () => void;
}) {
  const rawUid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const cavityBgGradId = `sagittalCavityBg-${rawUid}`;
  const tongueGradId = `sagittalTongueGrad-${rawUid}`;

  const inferredPrimary = useMemo(
    () => inferVocalTractMode(targetText, phonologicalPair),
    [targetText, phonologicalPair],
  );
  const [inspectSide, setInspectSide] = useState<'PRIMARY' | 'CONTRAST'>('PRIMARY');

  useEffect(() => {
    setInspectSide('PRIMARY');
  }, [targetText, phonologicalPair]);

  const activeMode =
    inspectSide === 'PRIMARY'
      ? inferredPrimary
      : VOCAL_TRACT_PRESETS[inferredPrimary].contrastMode;
  const preset = VOCAL_TRACT_PRESETS[activeMode];
  const primaryPreset = VOCAL_TRACT_PRESETS[inferredPrimary];
  const contrastPreset = VOCAL_TRACT_PRESETS[primaryPreset.contrastMode];

  return (
    <div
      className={compact ? 'sagittal-coach sagittal-coach-compact' : 'sagittal-coach'}
      data-testid="sagittal-vocal-tract-coach"
      data-active-mode={preset.mode}
      data-lips-closed={preset.lipsClosed ? 'true' : 'false'}
      data-lips-rounded={preset.lipsRounded ? 'true' : 'false'}
      data-pitch-contour={preset.pitchContour ?? 'NONE'}
    >
      <div className="sagittal-coach-topbar">
        {!compact ? (
          <span className="sagittal-mode-pill">
            <PopIcon name="sparkles" size={14} />
            <span>{preset.shortBadge}</span>
          </span>
        ) : null}
        <div
          className="sagittal-toggle-group"
          role="group"
          aria-label="Đối chiếu vị trí lưỡi và luồng hơi"
        >
          <button
            type="button"
            className={
              inspectSide === 'PRIMARY' ? 'sagittal-toggle-btn active' : 'sagittal-toggle-btn'
            }
            aria-pressed={inspectSide === 'PRIMARY'}
            onClick={() => {
              setInspectSide('PRIMARY');
              onPlayTargetSample?.();
            }}
            data-testid="sagittal.toggle.primary"
          >
            {targetText
              ? `${primaryPreset.shortBadge.split('·')[0]!.trim()} (${targetText})`
              : primaryPreset.shortBadge}
          </button>
          <button
            type="button"
            className={
              inspectSide === 'CONTRAST' ? 'sagittal-toggle-btn active' : 'sagittal-toggle-btn'
            }
            aria-pressed={inspectSide === 'CONTRAST'}
            onClick={() => {
              setInspectSide('CONTRAST');
              onPlayContrastSample?.();
            }}
            data-testid="sagittal.toggle.contrast"
          >
            {contrastText
              ? `${contrastPreset.shortBadge.split('·')[0]!.trim()} (${contrastText})`
              : contrastPreset.shortBadge}
          </button>
        </div>
      </div>

      <svg
        viewBox="0 0 320 176"
        className={isAnimating ? 'sagittal-svg sagittal-svg-live' : 'sagittal-svg'}
        role="img"
        aria-label={`Mặt cắt dọc khoang miệng và khoang mũi: ${preset.title}`}
      >
        <defs>
          <linearGradient id={cavityBgGradId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#0f172a" />
            <stop offset="1" stopColor="#1e293b" />
          </linearGradient>
          <linearGradient id={tongueGradId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#fb7185" />
            <stop offset="1" stopColor="#e11d48" />
          </linearGradient>
        </defs>

        <rect x="4" y="4" width="312" height="168" rx="18" fill={`url(#${cavityBgGradId})`} />

        {/* Nasal Cavity Chamber (Khoang mũi) */}
        <path
          d="M 68 62 Q 112 28 196 30 Q 244 34 266 56 L 246 62 Q 186 52 100 62 Z"
          fill={preset.velumOpen ? 'rgba(250, 204, 21, 0.22)' : 'rgba(148, 163, 184, 0.14)'}
          stroke={preset.velumOpen ? '#facc15' : 'rgba(148, 163, 184, 0.42)'}
          strokeWidth="2"
        />
        <text x="164" y="20" fill="#e2e8f0" fontSize="12.5" fontWeight="700" textAnchor="middle">
          {preset.velumOpen ? 'Khoang mũi MỞ (rung nhẹ)' : 'Khoang mũi ĐÓNG'}
        </text>

        {/* Hard Palate & Alveolar Ridge (Vòm cứng & Gờ lợi trên) */}
        <path
          d="M 96 64 Q 158 56 208 72 Q 224 78 232 88"
          fill="none"
          stroke="#cbd5e1"
          strokeWidth="5.5"
          strokeLinecap="round"
        />

        {/* Upper & Lower Incisors + Lips (Bilabial seal for -M/-P, rounded lips for QU-) */}
        <rect x="231" y="84" width="8" height="15" rx="3" fill="#f8fafc" />
        <rect x="230" y="122" width="8" height="14" rx="3" fill="#f8fafc" />
        {preset.lipsClosed ? (
          <g data-testid="sagittal.bilabial-seal">
            <path
              d="M 238 82 Q 258 90 260 109"
              fill="none"
              stroke="#fda4af"
              strokeWidth="5.5"
              strokeLinecap="round"
            />
            <path
              d="M 237 135 Q 258 128 260 109"
              fill="none"
              stroke="#fda4af"
              strokeWidth="5.5"
              strokeLinecap="round"
            />
            <line
              x1="252"
              y1="109"
              x2="265"
              y2="109"
              stroke="#fef08a"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          </g>
        ) : preset.lipsRounded ? (
          <g data-testid="sagittal.labiovelar-round">
            <path
              d="M 238 80 Q 264 86 266 101"
              fill="none"
              stroke="#fda4af"
              strokeWidth="5.5"
              strokeLinecap="round"
            />
            <path
              d="M 237 137 Q 264 132 266 117"
              fill="none"
              stroke="#fda4af"
              strokeWidth="5.5"
              strokeLinecap="round"
            />
            <circle cx="266" cy="109" r="5" fill="none" stroke="#fef08a" strokeWidth="1.8" />
          </g>
        ) : (
          <g>
            <path
              d="M 238 80 Q 256 84 258 95"
              fill="none"
              stroke="#fda4af"
              strokeWidth="5"
              strokeLinecap="round"
            />
            <path
              d="M 237 137 Q 255 134 257 123"
              fill="none"
              stroke="#fda4af"
              strokeWidth="5"
              strokeLinecap="round"
            />
          </g>
        )}

        {/* Dynamic Velum Gate & Tongue Body */}
        <path
          d={preset.velumPath}
          fill="none"
          stroke={preset.velumOpen ? '#fde047' : '#94a3b8'}
          strokeWidth="6"
          strokeLinecap="round"
        />
        <path
          d={preset.tonguePath}
          fill={`url(#${tongueGradId})`}
          stroke="#fecdd3"
          strokeWidth="2"
        />
        <text x="148" y="149" fill="#fff1f2" fontSize="13" fontWeight="800" textAnchor="middle">
          Lưỡi
        </text>

        <circle
          cx={preset.contactPoint.cx}
          cy={preset.contactPoint.cy}
          r="7"
          fill="#fde047"
          stroke="#78350f"
          strokeWidth="2"
        />

        {/* Airflow Stream & F0 Pitch Curve Guide */}
        {preset.velumOpen ? (
          <g>
            <path
              d="M 80 128 Q 88 82 138 56 Q 198 50 278 55"
              fill="none"
              stroke="#fde047"
              strokeWidth="3.2"
              strokeDasharray="6 6"
              className="sagittal-airflow-dash"
            />
            <circle cx="272" cy="54" r="9" fill="none" stroke="#fde047" strokeWidth="1.8" strokeOpacity="0.85" />
            <circle cx="272" cy="54" r="15" fill="none" stroke="#fde047" strokeWidth="1.3" strokeOpacity="0.5" />
          </g>
        ) : preset.pitchContour === 'HOI_DIP' ? (
          <g data-testid="sagittal.pitch-guide.hoi">
            <path
              d="M 148 92 C 176 98, 194 126, 222 124 C 246 122, 268 106, 294 94"
              fill="none"
              stroke="#38bdf8"
              strokeWidth="3.6"
              strokeLinecap="round"
            />
            <circle cx="148" cy="92" r="4" fill="#38bdf8" />
            <circle cx="216" cy="123" r="4" fill="#6ee7b7" />
            <circle cx="294" cy="94" r="4.5" fill="#fde047" />
            <text x="272" y="76" fill="#bae6fd" fontSize="10.5" fontWeight="700" textAnchor="middle">
              Lượn trầm mềm
            </text>
          </g>
        ) : preset.pitchContour === 'NGA_GLOTTAL' ? (
          <g data-testid="sagittal.pitch-guide.nga">
            <path d="M 148 106 Q 178 114 202 116" fill="none" stroke="#facc15" strokeWidth="3.4" strokeLinecap="round" />
            <line x1="208" y1="106" x2="208" y2="124" stroke="#fb7185" strokeWidth="2.6" strokeLinecap="round" />
            <line x1="214" y1="104" x2="214" y2="122" stroke="#fb7185" strokeWidth="2.6" strokeLinecap="round" />
            <path d="M 220 112 Q 254 80 294 64" fill="none" stroke="#fde047" strokeWidth="3.8" strokeLinecap="round" />
            <circle cx="294" cy="64" r="4.8" fill="#fde047" />
            <text x="268" y="54" fill="#fef08a" fontSize="10.5" fontWeight="700" textAnchor="middle">
              Nhấn ngắt · vút cao
            </text>
          </g>
        ) : preset.lipsClosed ? (
          <g>
            <path d="M 88 132 Q 150 108 248 109" fill="none" stroke="#38bdf8" strokeWidth="3.2" strokeDasharray="6 5" />
          </g>
        ) : (
          <g>
            <path
              d="M 88 132 Q 146 106 206 104 Q 246 106 292 108"
              fill="none"
              stroke="#38bdf8"
              strokeWidth="3.4"
              strokeDasharray="7 5"
              className="sagittal-airflow-dash"
            />
            <path
              d="M 176 116 Q 226 116 288 118"
              fill="none"
              stroke="#6ee7b7"
              strokeWidth="2.4"
              strokeDasharray="5 5"
              className="sagittal-airflow-dash"
            />
          </g>
        )}
      </svg>

      <p className="sagittal-coach-caption">
        {compact ? (
          preset.tactileCue
        ) : (
          <>
            <strong>{preset.title}:</strong> {preset.tactileCue}
          </>
        )}
      </p>
    </div>
  );
}
