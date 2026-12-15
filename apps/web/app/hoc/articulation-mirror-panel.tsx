'use client';

import React, { useMemo, useState } from 'react';
import type { LearnerProfileType, SyllableScoreType } from '@speakup/contracts';
import { PopIcon } from '../_ui/icons';
import { useLocalMouthMirror } from '../_ui/use-local-mouth-mirror';
import {
  ArticulationSagittalSvg,
  resolveArticulationContrastGuide,
} from './initial-mouth-guides';

export interface ArticulationMirrorPanelProps {
  readonly phonologicalPair?: string;
  readonly targetText?: string;
  readonly syllables?: readonly SyllableScoreType[];
  readonly learnerProfile: LearnerProfileType;
  readonly resetKey?: string;
}

export function ArticulationMirrorPanel({
  phonologicalPair = '',
  targetText = '',
  syllables,
  learnerProfile,
  resetKey = '',
}: ArticulationMirrorPanelProps) {
  const [viewSide, setViewSide] = useState<'target' | 'contrast'>('target');
  const mirror = useLocalMouthMirror({ resetKey });

  const guide = useMemo(
    () =>
      resolveArticulationContrastGuide({
        phonologicalPair,
        targetText,
        syllables,
        includeEthnicToneSplits: learnerProfile === 'ETHNIC_MINORITY',
      }),
    [learnerProfile, phonologicalPair, syllables, targetText],
  );

  const activePosture =
    viewSide === 'target' ? guide.targetPosture : guide.contrastPosture;

  return (
    <div className="hoc-mirror-panel" data-testid="hoc.mirror.panel">
      <div className="hoc-mirror-columns">
        <div className="hoc-articulation-col">
          <div className="hoc-mirror-head">
            <span className="hoc-kicker-tag">SƠ ĐỒ MÔI &amp; LƯỠI ĐỐI CHIẾU</span>
            <div
              className="hoc-contrast-toggle"
              role="group"
              aria-label="Đối chiếu khẩu hình âm đích và âm dễ nhầm"
              data-testid="hoc.articulation.contrast-toggle"
            >
              <button
                type="button"
                className={
                  viewSide === 'target'
                    ? 'hoc-speed-btn hoc-speed-active'
                    : 'hoc-speed-btn'
                }
                aria-pressed={viewSide === 'target'}
                onClick={() => setViewSide('target')}
                data-testid="hoc.articulation.side-target"
              >
                Âm đích: {guide.targetPosture.badge}
              </button>
              <button
                type="button"
                className={
                  viewSide === 'contrast'
                    ? 'hoc-speed-btn hoc-speed-active'
                    : 'hoc-speed-btn'
                }
                aria-pressed={viewSide === 'contrast'}
                onClick={() => setViewSide('contrast')}
                data-testid="hoc.articulation.side-contrast"
              >
                Đối chiếu: {guide.contrastPosture.badge}
              </button>
            </div>
          </div>

          <div className="hoc-articulation-stage">
            <ArticulationSagittalSvg posture={activePosture} />
            <div className="hoc-prompt-copy">
              <strong>{activePosture.title}</strong>
              <p className="hoc-articulatory-tip">{activePosture.tactileTip}</p>
            </div>
          </div>

          {guide.toneSplits.length > 0 && (
            <div className="hoc-tone-split-grid" data-testid="hoc.articulation.tone-split">
              {guide.toneSplits.map(split => (
                <div
                  key={split.toneKey}
                  className="hoc-tone-split-card"
                  data-testid={`hoc.tone-split.${split.toneKey}`}
                >
                  <strong>{split.formulaVi}</strong>
                  <svg
                    viewBox="0 0 130 62"
                    width="130"
                    height="62"
                    className="hoc-tone-svg"
                    aria-hidden="true"
                  >
                    <line x1="10" y1="34" x2="120" y2="34" stroke="#cbd5e1" strokeDasharray="3 3" />
                    <path
                      d={split.partOnePath}
                      fill="none"
                      stroke="#f59e0b"
                      strokeWidth="4"
                      strokeLinecap="round"
                    />
                    <path
                      d={split.partTwoPath}
                      fill="none"
                      stroke="#0f766e"
                      strokeWidth="4"
                      strokeLinecap="round"
                    />
                    {split.glottalStop && (
                      <circle
                        cx={split.glottalStop.cx}
                        cy={split.glottalStop.cy}
                        r="4.5"
                        fill="#e11d48"
                      />
                    )}
                  </svg>
                  <span className="hoc-tone-split-example">{split.exampleVi}</span>
                  <small>{split.handGestureVi}</small>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="hoc-mirror-camera-col">
          <div className="hoc-mirror-head">
            <span className="hoc-kicker-tag">GƯƠNG SOI KHẨU HÌNH TẠI MÁY</span>
            <button
              type="button"
              className={
                mirror.mirrorActive ? 'hoc-btn hoc-btn-accent' : 'hoc-btn hoc-btn-secondary'
              }
              aria-pressed={mirror.mirrorActive}
              disabled={mirror.mirrorPending}
              onClick={() => void mirror.toggleMirror()}
              data-testid="hoc.mirror.toggle-btn"
            >
              <PopIcon name={mirror.mirrorActive ? 'close' : 'image'} size={18} />
              <span>
                {mirror.mirrorPending
                  ? 'Đang mở gương...'
                  : mirror.mirrorActive
                    ? 'Tắt gương soi miệng'
                    : 'Bật gương soi miệng'}
              </span>
            </button>
          </div>

          {mirror.mirrorActive ? (
            <div className="hoc-mirror-frame">
              <video
                ref={mirror.videoRef}
                muted
                playsInline
                autoPlay
                className="hoc-mirror-video"
                data-testid="hoc.mirror.video"
              />
            </div>
          ) : (
            <div className="hoc-mirror-placeholder">
              <PopIcon name="sparkles" size={22} />
              <span>
                Bé bấm Bật gương soi miệng để tự quan sát môi và đầu lưỡi song song với hình mẫu.
              </span>
            </div>
          )}

          {mirror.mirrorError && (
            <p className="hoc-gentle-coach" role="status" data-testid="hoc.mirror.error">
              {mirror.mirrorError}
            </p>
          )}

          <small className="hoc-mirror-privacy" data-testid="hoc.mirror.privacy-note">
            {mirror.privacyNote}
          </small>
        </div>
      </div>
    </div>
  );
}
