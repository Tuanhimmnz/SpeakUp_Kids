'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { DailyPathTurnType, DailyTurnSourceBucketType } from '@speakup/contracts';
import { PopIcon } from '../_ui/icons';
import { configureCrossOriginSampleAudio } from '../_ui/kinetic-primitives';
import { resolveMediaHref } from '../_ui/media-url';
import { ArticulationMirrorPanel } from './articulation-mirror-panel';
import { sanitizeChildFeedbackText } from './hoc-preview-data';

export { LessonCelebrationCard, type LessonCelebrationCardProps } from './lesson-celebration-card';

export const LISTEN_PAIR_COMPARE_GAP_MS = 320;

export interface MinimalPairAudioLike {
  src: string;
  playbackRate: number;
  defaultPlaybackRate: number;
  onended: ((this: GlobalEventHandlers, ev: Event) => unknown) | (() => void) | null;
  onerror: ((this: GlobalEventHandlers, ev: Event | string) => unknown) | (() => void) | null;
  play: () => Promise<void>;
  pause: () => void;
}

export interface MinimalPairCompareHandle {
  stop: () => void;
}

export function playMinimalPairSequence(params: {
  readonly modelAudioHref: string;
  readonly minimalPairAudioHref: string;
  readonly playbackRate: 0.8 | 1;
  readonly gapMs?: number;
  readonly createAudio?: () => MinimalPairAudioLike;
  readonly onStateChange?: (comparing: boolean) => void;
}): MinimalPairCompareHandle {
  let cancelled = false;
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let activeEl: MinimalPairAudioLike | null = null;
  const gapMs = params.gapMs ?? LISTEN_PAIR_COMPARE_GAP_MS;

  const stop = () => {
    if (cancelled) return;
    cancelled = true;
    if (timerId !== null) { clearTimeout(timerId); timerId = null; }
    if (activeEl) {
      activeEl.onended = null; activeEl.onerror = null; activeEl.pause(); activeEl = null;
    }
    params.onStateChange?.(false);
  };

  const makeEl = (): MinimalPairAudioLike | null =>
    params.createAudio ? params.createAudio() : typeof Audio !== 'undefined' ? new Audio() : null;

  const playClip = (href: string, onDone: () => void) => {
    if (cancelled) return;
    if (!href) { onDone(); return; }
    const el = makeEl();
    if (!el) { stop(); return; }
    configureCrossOriginSampleAudio(el, href);
    el.src = href;
    el.defaultPlaybackRate = params.playbackRate;
    el.playbackRate = params.playbackRate;
    activeEl = el;
    let settled = false;
    const settle = () => {
      if (settled || cancelled) return;
      settled = true;
      el.onended = null; el.onerror = null;
      onDone();
    };
    el.onended = settle;
    el.onerror = settle;
    void el.play().catch(settle);
  };

  params.onStateChange?.(true);
  playClip(params.modelAudioHref, () => {
    if (cancelled) return;
    timerId = setTimeout(() => {
      timerId = null;
      if (cancelled) return;
      playClip(params.minimalPairAudioHref, () => {
        if (!cancelled) { cancelled = true; activeEl = null; params.onStateChange?.(false); }
      });
    }, gapMs);
  });

  return { stop };
}

const BUCKET_LABELS_VI: Readonly<Record<DailyTurnSourceBucketType, string>> = {
  NEW: 'Bài mới hôm nay',
  REVIEW: 'Ôn lại từ quen',
  CONFUSED_FOCUS: 'Nhóm âm trọng tâm',
};

export function LessonPlayerHeader({
  turns, turnIdx, sourceBucket, playbackRate, onChangeRate, onExitToMap,
}: {
  readonly turns: readonly DailyPathTurnType[];
  readonly turnIdx: number;
  readonly sourceBucket: DailyTurnSourceBucketType;
  readonly playbackRate: 0.8 | 1;
  readonly onChangeRate: (rate: 0.8 | 1) => void;
  readonly onExitToMap: () => void;
}) {
  return (
    <header className="hoc-player-header">
      <button type="button" className="hoc-btn hoc-btn-secondary" onClick={onExitToMap} data-testid="hoc.lesson.back-btn">
        <PopIcon name="arrow-left" size={18} />
        <span>Bản đồ</span>
      </button>
      <div className="hoc-turn-progress" aria-label={`Lượt ${turnIdx + 1} trên ${turns.length}`}>
        <span className="hoc-turn-count-label">
          Lượt {turnIdx + 1} / {turns.length} · {BUCKET_LABELS_VI[sourceBucket]}
        </span>
        <div className="hoc-turn-segments">
          {turns.map((t, idx) => (
            <span
              key={t.turnIndex}
              className={idx < turnIdx ? 'hoc-turn-seg hoc-turn-seg-done' : idx === turnIdx ? 'hoc-turn-seg hoc-turn-seg-active' : 'hoc-turn-seg'}
            />
          ))}
        </div>
      </div>
      <div className="hoc-speed-toggle" role="group" aria-label="Tốc độ giọng mẫu Bắc Bộ" data-testid="hoc.lesson.speed-toggle">
        <button
          type="button"
          className={playbackRate === 1 ? 'hoc-speed-btn hoc-speed-active' : 'hoc-speed-btn'}
          aria-pressed={playbackRate === 1}
          onClick={() => onChangeRate(1)}
          data-testid="hoc.speed.normal"
        >
          1,0×
        </button>
        <button
          type="button"
          className={playbackRate === 0.8 ? 'hoc-speed-btn hoc-speed-active' : 'hoc-speed-btn'}
          aria-pressed={playbackRate === 0.8}
          onClick={() => onChangeRate(0.8)}
          data-testid="hoc.speed.slow"
        >
          Chậm 0,8×
        </button>
      </div>
    </header>
  );
}

export function SpeakingTurnStage({
  turn, apiUrl, isEthnic, ageBand = '4-6', hideTargetText, turnDone = false,
  playingModel, recording, scoringBusy, onPlayModel, onToggleRecord,
}: {
  readonly turn: DailyPathTurnType; readonly apiUrl: string;
  readonly isEthnic: boolean; readonly ageBand?: '4-6' | '7-8';
  readonly hideTargetText: boolean; readonly turnDone?: boolean;
  readonly playingModel: boolean; readonly recording: boolean; readonly scoringBusy: boolean;
  readonly onPlayModel: () => void; readonly onToggleRecord: () => void;
}) {
  const resolvedPromptImg = resolveMediaHref(apiUrl, turn.exercise.promptImage);
  const modeKicker =
    turn.turnKind === 'PICTURE_NAMING'
      ? 'Nhìn tranh gọi tên'
      : turn.turnKind === 'READ_WORD'
        ? ageBand === '4-6' ? 'Nghe mẫu và nói theo' : 'Đọc to rõ chữ'
        : 'Nghe và nhắc lại';

  return (
    <div className="hoc-turn-stage" data-testid={`hoc.turn.${turn.turnKind.toLowerCase()}`}>
      {isEthnic && (
        <div className="hoc-ethnic-step-banner" data-testid="hoc.speak.ethnic-step2">
          <PopIcon name="mic" size={18} />
          <strong>Bước 2: Đến lượt bé cất lời theo mẫu 0,8×</strong>
        </div>
      )}
      <div className="hoc-prompt-showcase">
        {resolvedPromptImg && (
          <img src={resolvedPromptImg} alt="Tranh gợi ý bài luyện nói" width={112} height={112} className="hoc-prompt-img" />
        )}
        <div className="hoc-prompt-copy">
          <span className="hoc-kicker-tag">{modeKicker}</span>
          <h3 className="hoc-target-heading">
            {hideTargetText ? 'Đây là gì nhỉ? Bé gọi tên tranh nhé!' : turn.exercise.targetText}
          </h3>
          <p className="hoc-articulatory-tip">{sanitizeChildFeedbackText(turn.exercise.articulatoryHint)}</p>
        </div>
      </div>
      <div className="hoc-speak-controls">
        {turn.exercise.modelAudio && (
          <button type="button" className="hoc-btn hoc-btn-secondary" onClick={onPlayModel} data-testid="hoc.speak.play-model">
            <PopIcon name={playingModel ? 'stop' : 'volume'} size={20} />
            <span>{playingModel ? 'Đang phát mẫu' : 'Nghe mẫu Bắc Bộ'}</span>
          </button>
        )}
        <button
          type="button"
          className={recording ? 'hoc-btn hoc-btn-record hoc-recording' : 'hoc-btn hoc-btn-record'}
          disabled={scoringBusy}
          onClick={onToggleRecord}
          data-testid="hoc.speak.record-btn"
        >
          <PopIcon name={recording ? 'stop' : 'mic'} size={22} />
          <span>{scoringBusy ? 'Chim Chích đang lắng nghe...' : recording ? 'Dừng ghi âm' : 'Bấm để bé nói'}</span>
        </button>
      </div>

      {!turnDone && (
        <details className="hoc-secondary-guide-disclosure" data-testid="hoc.speak.mirror-disclosure">
          <summary className="hoc-secondary-guide-summary">Mở gương soi khẩu hình &amp; sơ đồ môi lưỡi</summary>
          <ArticulationMirrorPanel
            phonologicalPair={turn.exercise.phonologicalPair}
            targetText={hideTargetText ? '' : turn.exercise.targetText}
            learnerProfile={isEthnic ? 'ETHNIC_MINORITY' : 'NORTH_STANDARD'}
            resetKey={`speak:${turn.turnIndex}:${turn.exercise.id}`}
          />
        </details>
      )}
    </div>
  );
}

export interface ListenChoiceOption {
  readonly kind: 'target' | 'foil';
  readonly label: string;
  readonly image: string | null;
}

export function buildListenSelectChoices(turn: DailyPathTurnType): ListenChoiceOption[] {
  const targetCard: ListenChoiceOption = { kind: 'target', label: turn.exercise.targetText, image: turn.exercise.promptImage };
  const foilCard: ListenChoiceOption = { kind: 'foil', label: turn.exercise.minimalPairText || 'từ đối âm', image: turn.exercise.minimalPairImage };
  return (turn.turnIndex & 1) === 0 ? [targetCard, foilCard] : [foilCard, targetCard];
}

export function ListenSelectTurnStage({
  turn, apiUrl, isEthnic, playingModel, selectedChoice, turnDone,
  playbackRate, onStopParentAudio, onPlayModel, onPickChoice,
}: {
  readonly turn: DailyPathTurnType; readonly apiUrl: string; readonly isEthnic: boolean;
  readonly playingModel: boolean; readonly selectedChoice: 'target' | 'foil' | null;
  readonly turnDone: boolean; readonly playbackRate?: 0.8 | 1;
  readonly onStopParentAudio?: () => void; readonly onPlayModel: () => void;
  readonly onPickChoice: (kind: 'target' | 'foil') => void;
}) {
  const choices = buildListenSelectChoices(turn);
  const [comparingPair, setComparingPair] = useState(false);
  const compareHandleRef = useRef<MinimalPairCompareHandle | null>(null);
  const effectiveRate: 0.8 | 1 = playbackRate ?? (isEthnic ? 0.8 : 1);

  const stopPairCompare = useCallback(() => {
    compareHandleRef.current?.stop(); compareHandleRef.current = null; setComparingPair(false);
  }, []);

  useEffect(() => { stopPairCompare(); return () => stopPairCompare(); }, [stopPairCompare, turn.exercise.id, turn.turnIndex]);

  const handleToggleComparePair = useCallback(() => {
    if (comparingPair) { stopPairCompare(); return; }
    const foilHref = resolveMediaHref(apiUrl, turn.exercise.minimalPairAudio);
    if (!foilHref) return;
    const modelHref = resolveMediaHref(apiUrl, turn.exercise.modelAudio);
    onStopParentAudio?.();
    stopPairCompare();
    compareHandleRef.current = playMinimalPairSequence({
      modelAudioHref: modelHref, minimalPairAudioHref: foilHref,
      playbackRate: effectiveRate, onStateChange: setComparingPair,
    });
  }, [apiUrl, comparingPair, effectiveRate, onStopParentAudio, stopPairCompare, turn.exercise.minimalPairAudio, turn.exercise.modelAudio]);

  const showComparePair = Boolean(turn.exercise.minimalPairAudio) && (selectedChoice === 'foil' || turnDone);
  const bothHaveDistinctImages = Boolean(
    choices[0]?.image && choices[1]?.image && choices[0]?.image !== choices[1]?.image,
  );

  return (
    <div className="hoc-turn-stage" data-testid="hoc.turn.listen-select">
      {isEthnic && (
        <div className="hoc-ethnic-step-banner" data-testid="hoc.listen-select.ethnic-step1">
          <PopIcon name="headphones" size={18} />
          <strong>Bước 1: Nghe phân biệt mẫu Bắc Bộ</strong>
          <span>Nghe kỹ rồi chạm thẻ khớp với tiếng vừa phát trước khi tới lượt bé nói</span>
        </div>
      )}
      <h3>Bé nghe mẫu Bắc Bộ rồi chạm vào thẻ khớp âm nhé</h3>
      <div className="hoc-listen-actions">
        <button
          type="button"
          className="hoc-btn hoc-btn-primary"
          onClick={() => { stopPairCompare(); onPlayModel(); }}
          data-testid="hoc.listen-select.play-btn"
        >
          <PopIcon name={playingModel ? 'stop' : 'volume-wave'} size={20} />
          <span>{playingModel ? 'Đang phát mẫu...' : 'Nghe mẫu Bắc Bộ'}</span>
        </button>
        {showComparePair && (
          <button
            type="button"
            className="hoc-btn hoc-btn-accent"
            aria-pressed={comparingPair}
            onClick={handleToggleComparePair}
            data-testid="hoc.listen-select.compare-pair"
          >
            <PopIcon name={comparingPair ? 'stop' : 'headphones'} size={20} />
            <span>{comparingPair ? 'Đang đối chiếu hai tiếng...' : 'Nghe đối chiếu hai tiếng'}</span>
          </button>
        )}
      </div>

      <div className="hoc-choice-grid">
        {choices.map((opt, idx) => {
          const isPicked = selectedChoice === opt.kind;
          const optImg = bothHaveDistinctImages ? resolveMediaHref(apiUrl, opt.image) : '';
          const cardClass = isPicked && opt.kind === 'target'
            ? 'hoc-choice-card hoc-choice-ok'
            : isPicked && opt.kind === 'foil' ? 'hoc-choice-card hoc-choice-warm' : 'hoc-choice-card';
          return (
            <button key={opt.kind} type="button" className={cardClass} onClick={() => onPickChoice(opt.kind)} data-testid={`hoc.listen-select.option-${opt.kind}`}>
              {optImg ? (
                <img src={optImg} alt="" aria-hidden="true" width={72} height={72} />
              ) : (
                <span className={idx === 0 ? 'hoc-habit-icon hoc-habit-icon-teal' : 'hoc-habit-icon hoc-habit-icon-sun'} aria-hidden="true">
                  <PopIcon name="volume-wave" size={24} />
                </span>
              )}
              <span className="hoc-kicker-tag">{idx === 0 ? 'Thẻ âm 1' : 'Thẻ âm 2'}</span>
              <strong className="hoc-choice-word">{opt.label}</strong>
            </button>
          );
        })}
      </div>

      {selectedChoice === 'foil' && !turnDone && (
        <p className="hoc-gentle-coach" role="status" aria-live="polite" data-testid="hoc.listen-select.gentle-hint">
          Hai tiếng này gần giống nhau lắm! Bé nghe lại mẫu chậm 0,8× rồi chạm thẻ bên cạnh nhé.
        </p>
      )}
    </div>
  );
}
