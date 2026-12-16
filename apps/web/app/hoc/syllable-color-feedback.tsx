'use client';

import React, { useEffect, useState } from 'react';
import type { LearnerProfileType, PronunciationVerdictType, SyllableScoreType } from '@speakup/contracts';
import { PopIcon } from '../_ui/icons';
import {
  getEthnicRegionalNote, setEthnicRegionalNote, subscribeMemorySession, type EthnicRegionalNoteId,
} from '../_ui/session-store';
import { ArticulationMirrorPanel } from './articulation-mirror-panel';
import { ETHNIC_L1_REGIONAL_PRESETS, resolveEthnicRegionalTip } from './ethnic-l1-regional-notes';
import {
  EthnicFinalConsonantPanel, EthnicToneTrajectoryPanel,
  FINAL_CONSONANT_MOUTH_GUIDES, TONE_TRAJECTORY_GUIDES,
  detectFinalConsonantClosure, formatToneDisplayVi, resolveCanonicalTone,
  type CanonicalViTone, type FinalConsonantClosureKind,
} from './ethnic-phonology-guides';
import { formatHocG2pUnitDisplay } from './hoc-phoneme-display';
import { sanitizeChildFeedbackText } from './hoc-preview-data';

export {
  FINAL_CONSONANT_MOUTH_GUIDES, TONE_TRAJECTORY_GUIDES,
  detectFinalConsonantClosure, formatToneDisplayVi, resolveCanonicalTone,
};

export interface SyllableColorFeedbackProps {
  readonly syllables: readonly SyllableScoreType[];
  readonly learnerProfile: LearnerProfileType;
  readonly overallVerdict?: PronunciationVerdictType;
  readonly targetText?: string;
  readonly turnResetKey?: string;
  readonly coachingHint?: string;
  readonly phonologicalPair?: string;
  readonly playingNorthernAudio?: boolean;
  readonly hasSelfAudio?: boolean;
  readonly playingSelfAudio?: boolean;
  readonly comparingSlowAudio?: boolean;
  readonly regionalNoteId?: EthnicRegionalNoteId;
  readonly onChangeRegionalNote?: (note: EthnicRegionalNoteId) => void;
  readonly onReplayNorthernModel?: () => void;
  readonly onReplaySelfVoice?: () => void;
  readonly onCompareSlow?: () => void;
}

export function SyllableColorFeedback({
  syllables, learnerProfile, overallVerdict, targetText, turnResetKey = '',
  coachingHint, phonologicalPair = '', playingNorthernAudio = false,
  hasSelfAudio = false, playingSelfAudio = false, comparingSlowAudio = false,
  regionalNoteId, onChangeRegionalNote, onReplayNorthernModel, onReplaySelfVoice, onCompareSlow,
}: SyllableColorFeedbackProps) {
  const [storedRegionalNote, setStoredRegionalNote] = useState<EthnicRegionalNoteId>(() => getEthnicRegionalNote());

  useEffect(() => {
    return subscribeMemorySession(() => setStoredRegionalNote(getEthnicRegionalNote()));
  }, []);

  const effectiveRegionalNote = regionalNoteId ?? storedRegionalNote;
  const handleSelectRegionalNote = (next: EthnicRegionalNoteId) => {
    setEthnicRegionalNote(next);
    setStoredRegionalNote(next);
    onChangeRegionalNote?.(next);
  };

  const resolvedVerdict: PronunciationVerdictType =
    overallVerdict ?? (syllables.length > 0 && syllables.every(syl => syl.verdict === 'CORRECT') ? 'CORRECT' : 'CONFUSED');

  const pairLower = phonologicalPair.trim().toLocaleLowerCase('vi-VN');
  const hasToneMismatch = syllables.some(syl => !syl.tone.ok);
  const hasCodaMismatch = syllables.some(
    syl => !syl.rime.ok && detectFinalConsonantClosure(syl.rime.expected, syl.text) !== null,
  );
  const isTonePair = pairLower === 'tone' || pairLower === 'tones-6' || pairLower === 'hỏi/ngã' || pairLower === 'sắc/huyền';
  const isCodaPair = pairLower.includes('final_coda') || pairLower === 'coda' || pairLower === 'n/ng' || pairLower === 't/c' || pairLower === 'm/p';

  const isTonePractice = resolvedVerdict !== 'CORRECT' && (isTonePair || hasToneMismatch);
  const detectedClosures = syllables
    .map(syl => detectFinalConsonantClosure(syl.rime.expected, syl.text))
    .filter((k): k is FinalConsonantClosureKind => k !== null);
  const isFinalConsonantPractice = resolvedVerdict !== 'CORRECT' && (isCodaPair || hasCodaMismatch);
  const primaryGuide: 'tone' | 'coda' =
    isCodaPair || (hasCodaMismatch && !isTonePair && !hasToneMismatch) ? 'coda' : 'tone';

  const activeToneKeys = new Set<CanonicalViTone>(
    syllables.map(syl => resolveCanonicalTone(syl.tone.expected, syl.text)),
  );
  const activeClosureKind: FinalConsonantClosureKind =
    detectedClosures[0] ?? (pairLower === 'm/p' ? 'lip_closure' : pairLower === 't/c' || pairLower === 'n/ng' ? 'velar_palatal' : 'alveolar_stop');

  const safeCoaching = coachingHint ? sanitizeChildFeedbackText(coachingHint) : '';
  const joinedTarget = targetText ?? syllables.map(s => s.text).join(' ');
  const shownSyllableHints = new Set<string>(safeCoaching ? [safeCoaching] : []);

  return (
    <section className="hoc-feedback-card" aria-label="Phản hồi màu sắc từng phần âm tiết" data-testid="hoc.syllable-feedback">
      <div className="hoc-feedback-top">
        <div className="hoc-feedback-heading" role="status" aria-live="polite">
          <span className="hoc-feedback-kicker">Bản đồ âm sắc 3 phần</span>
          <strong>{safeCoaching || 'Cùng xem màu từng phần âm đầu, vần cuối và thanh điệu nhé!'}</strong>
        </div>
        {(onReplayNorthernModel || hasSelfAudio) && (
          <div className="hoc-feedback-actions">
            {onReplayNorthernModel && (
              <button type="button" className="hoc-btn hoc-btn-secondary hoc-replay-northern-btn" onClick={onReplayNorthernModel} data-testid="hoc.feedback.replay-northern">
                <PopIcon name={playingNorthernAudio ? 'stop' : 'volume-wave'} size={18} />
                <span>{playingNorthernAudio ? 'Đang phát mẫu Bắc Bộ' : 'Nghe lại mẫu giọng Bắc Bộ'}</span>
              </button>
            )}
            {hasSelfAudio && (
              <>
                <button type="button" className="hoc-btn hoc-btn-secondary" onClick={onReplaySelfVoice} data-testid="hoc.feedback.replay-self">
                  <PopIcon name={playingSelfAudio && !comparingSlowAudio ? 'stop' : 'headphones'} size={18} />
                  <span>{playingSelfAudio && !comparingSlowAudio ? 'Đang phát giọng con' : 'Nghe lại giọng con'}</span>
                </button>
                <button type="button" className="hoc-btn hoc-btn-accent" onClick={onCompareSlow} data-testid="hoc.feedback.compare-slow">
                  <PopIcon name={comparingSlowAudio ? 'stop' : 'turtle'} size={18} />
                  <span>{comparingSlowAudio ? 'Đang so sánh chậm 0,8×' : 'So sánh chậm 0,8× (Mẫu → Con)'}</span>
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {learnerProfile === 'ETHNIC_MINORITY' && (
        <div className="hoc-ethnic-l1-box">
          <div className="hoc-ethnic-l1-row">
            <label className="hoc-child-picker-label">
              <span>Gợi ý khẩu hình vùng miền:</span>
              <select
                className="hoc-child-select" value={effectiveRegionalNote}
                onChange={ev => handleSelectRegionalNote(ev.target.value as EthnicRegionalNoteId)}
                aria-label="Chọn nhóm gợi ý tiếng mẹ đẻ vùng cao" data-testid="hoc.ethnic.l1-select"
              >
                {ETHNIC_L1_REGIONAL_PRESETS.map(preset => (
                  <option key={preset.id} value={preset.id}>{preset.labelVi}</option>
                ))}
              </select>
            </label>
          </div>
          <p className="hoc-ethnic-l1-tip" data-testid="hoc.ethnic.l1-tip">
            {resolveEthnicRegionalTip(effectiveRegionalNote, phonologicalPair)}
          </p>
        </div>
      )}

      <div className="hoc-syllable-list">
        {syllables.map((syl, idx) => {
          const initialDisplay = formatHocG2pUnitDisplay('initial', syl.initial.expected, syl.text);
          const heardInitialDisplay = syl.initial.heard.trim()
            ? formatHocG2pUnitDisplay('initial', syl.initial.heard, syl.text)
            : 'chưa rõ';
          const initialDetail = syl.initial.ok ? initialDisplay : `${heardInitialDisplay} → ${initialDisplay}`;
          const expectedRimeDisplay = formatHocG2pUnitDisplay('rime', syl.rime.expected, syl.text);
          const heardRimeDisplay = syl.rime.heard.trim()
            ? formatHocG2pUnitDisplay('rime', syl.rime.heard, syl.text)
            : 'chưa khép';
          const rimeDetail = syl.rime.ok ? expectedRimeDisplay : `${heardRimeDisplay} → ${expectedRimeDisplay}`;
          const expToneVi = formatToneDisplayVi(syl.tone.expected, syl.text);
          const heardToneVi = syl.tone.heard ? formatToneDisplayVi(syl.tone.heard, syl.text) : 'chưa rõ';
          const toneDetail = syl.tone.ok ? expToneVi : `${heardToneVi} → ${expToneVi}`;
          const safeSylHint = sanitizeChildFeedbackText(syl.hint);
          const showUniqueSylHint = Boolean(safeSylHint && !shownSyllableHints.has(safeSylHint));
          if (showUniqueSylHint) shownSyllableHints.add(safeSylHint);

          return (
            <article key={`${syl.text}-${idx}`} className="hoc-syllable-item" data-testid={`hoc.syllable.card.${idx}`}>
              <div className="hoc-syllable-word-row">
                <strong className="hoc-syllable-word">{syl.text}</strong>
                <span className={syl.verdict === 'CORRECT' ? 'hoc-verdict-pill hoc-verdict-ok' : 'hoc-verdict-pill hoc-verdict-warm'}>
                  {syl.verdict === 'CORRECT' ? 'Rõ tiếng' : 'Chỉnh nhẹ màu cam'}
                </span>
              </div>

              <div className="hoc-syllable-parts">
                <div className={syl.initial.ok ? 'hoc-part-chip hoc-part-ok' : 'hoc-part-chip hoc-part-warm'} data-part-status={syl.initial.ok ? 'ok' : 'warm'} data-testid={`hoc.syllable.${idx}.initial`}>
                  <span className="hoc-part-label">Âm đầu</span>
                  <strong className="hoc-part-value hoc-phoneme-display">{initialDetail}</strong>
                  {!syl.initial.ok && <small className="hoc-part-note">Đặt nhẹ lưỡi</small>}
                </div>
                <div className={syl.rime.ok ? 'hoc-part-chip hoc-part-ok' : 'hoc-part-chip hoc-part-warm'} data-part-status={syl.rime.ok ? 'ok' : 'warm'} data-testid={`hoc.syllable.${idx}.rime`}>
                  <span className="hoc-part-label">Vần &amp; Âm cuối</span>
                  <strong className="hoc-part-value hoc-phoneme-display">{rimeDetail}</strong>
                  {!syl.rime.ok && <small className="hoc-part-note">Khép nhẹ cuối</small>}
                </div>
                <div className={syl.tone.ok ? 'hoc-part-chip hoc-part-ok' : 'hoc-part-chip hoc-part-warm'} data-part-status={syl.tone.ok ? 'ok' : 'warm'} data-testid={`hoc.syllable.${idx}.tone`}>
                  <span className="hoc-part-label">Thanh điệu</span>
                  <strong className="hoc-part-value">{toneDetail}</strong>
                  {!syl.tone.ok && <small className="hoc-part-note">Lượn theo mẫu</small>}
                </div>
              </div>

              {showUniqueSylHint && <p className="hoc-syllable-hint">{safeSylHint}</p>}
            </article>
          );
        })}
      </div>

      {resolvedVerdict !== 'CORRECT' && (
        <details className="hoc-secondary-guide-disclosure" data-testid="hoc.feedback.mirror-disclosure">
          <summary className="hoc-secondary-guide-summary">Xem gợi ý môi lưỡi &amp; gương soi khẩu hình</summary>
          <ArticulationMirrorPanel
            phonologicalPair={phonologicalPair} targetText={joinedTarget}
            syllables={syllables} learnerProfile={learnerProfile}
            resetKey={turnResetKey || joinedTarget}
          />
        </details>
      )}

      {isTonePractice && isFinalConsonantPractice ? (
        primaryGuide === 'tone' ? (
          <details className="hoc-secondary-guide-disclosure" data-testid="hoc.guide.secondary-disclosure">
            <summary className="hoc-secondary-guide-summary">Xem đường nét thanh điệu &amp; khẩu hình âm cuối</summary>
            <EthnicToneTrajectoryPanel activeToneKeys={activeToneKeys} />
            <EthnicFinalConsonantPanel activeClosureKind={activeClosureKind} />
          </details>
        ) : (
          <details className="hoc-secondary-guide-disclosure" data-testid="hoc.guide.secondary-disclosure">
            <summary className="hoc-secondary-guide-summary">Xem khẩu hình âm cuối &amp; đường nét thanh điệu</summary>
            <EthnicFinalConsonantPanel activeClosureKind={activeClosureKind} />
            <EthnicToneTrajectoryPanel activeToneKeys={activeToneKeys} />
          </details>
        )
      ) : isTonePractice ? (
        <details className="hoc-secondary-guide-disclosure" data-testid="hoc.guide.secondary-disclosure">
          <summary className="hoc-secondary-guide-summary">Xem bảng 6 đường nét thanh điệu</summary>
          <EthnicToneTrajectoryPanel activeToneKeys={activeToneKeys} />
        </details>
      ) : isFinalConsonantPractice ? (
        <details className="hoc-secondary-guide-disclosure" data-testid="hoc.guide.secondary-disclosure">
          <summary className="hoc-secondary-guide-summary">Xem khẩu hình âm cuối (-m/-p, -n/-t, -ng/-c)</summary>
          <EthnicFinalConsonantPanel activeClosureKind={activeClosureKind} />
        </details>
      ) : null}
    </section>
  );
}
