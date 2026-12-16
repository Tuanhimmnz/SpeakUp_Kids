'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  analyzeVietnameseSyllable,
  findLnFocusSyllableIndices,
  normalizeVietnameseText,
  type GameContentItemType,
} from '@speakup/contracts';
import { preloadAudioUrls } from '../../_ui/audio-preloader';
import { configureCrossOriginSampleAudio } from '../../_ui/kinetic-primitives';
import { resolveMediaHref } from '../../_ui/media-url';
import { PopIcon } from '../../_ui/icons';
import { MascotChichSvg } from '../../_ui/mascot-chich-svg';

export const LN_LISTENING_TOTAL_TRIALS = 10;
export const LN_LISTENING_BADGE_THRESHOLD = 9;
export const LN_LISTENING_CORRECT_ADVANCE_MS = 520;
export const LN_LISTENING_LEARNING_ADVANCE_MS = 1150;
export const LN_LISTENING_REDUCED_MOTION_LEARNING_ADVANCE_MS = 1750;

export type LnCloudSide = 'N' | 'L';

export interface LnCloudOption {
  side: LnCloudSide;
  text: string;
  audio: string;
  image: string;
}

export interface LnListeningTrial {
  trialIndex: number;
  promptSide: LnCloudSide;
  nOption: LnCloudOption;
  lOption: LnCloudOption;
}

export interface LnListeningTapVerdict {
  isCorrect: boolean;
  expectedSide: LnCloudSide;
  expectedWord: string;
  feedbackText: string;
}

const FALLBACK_LN_PAIRS: ReadonlyArray<{
  nText: string;
  nAudio: string;
  nImage: string;
  lText: string;
  lAudio: string;
  lImage: string;
}> = [
  {
    nText: 'cái nón',
    nAudio: '/audio/curriculum-v30/v30-s2-l-n-non-la.wav',
    nImage: '/illustrations/items/ngoi-sao.svg',
    lText: 'chiếc lá',
    lAudio: '/audio/curated-vi/la.wav',
    lImage: '/illustrations/items/bong-hoa.svg',
  },
  {
    nText: 'nụ cười',
    nAudio: '/audio/curated-vi/nu-cuoi.wav',
    nImage: '/illustrations/items/mat-troi.svg',
    lText: 'lắng nghe',
    lAudio: '/audio/curated-vi/lang-nghe.wav',
    lImage: '/illustrations/items/bong-hoa.svg',
  },
  {
    nText: 'ánh nắng',
    nAudio: '/audio/curated-vi/anh-nang-mat-troi.wav',
    nImage: '/illustrations/items/mat-troi.svg',
    lText: 'lá non',
    lAudio: '/audio/curriculum-v30/v30-s1-l-n-la-non.wav',
    lImage: '/illustrations/items/bong-hoa.svg',
  },
];

function detectPrimaryLnInitial(rawText: string): LnCloudSide | null {
  const clean = normalizeVietnameseText(rawText).toLocaleLowerCase('vi-VN');
  const tokens = clean.split(/\s+/).filter(Boolean);
  const focusIdx = findLnFocusSyllableIndices(clean);
  if (focusIdx.length > 0 && tokens[focusIdx[0]!]) {
    const syl = analyzeVietnameseSyllable(tokens[focusIdx[0]!]);
    if (syl.initial === 'n') return 'N';
    if (syl.initial === 'l') return 'L';
  }
  for (const tok of tokens) {
    const syl = analyzeVietnameseSyllable(tok);
    if (syl.initial === 'n') return 'N';
    if (syl.initial === 'l') return 'L';
  }
  return null;
}

/**
 * Deterministically builds 10 L/N auditory discrimination trials with zero microphone usage.
 * Prefers items that carry both target and minimal-pair audio/image, falling back to pairing
 * distinct N-initial vs L-initial items from the loaded deck, then safe local fixtures.
 */
export function buildLnListeningTrials(
  items: readonly GameContentItemType[],
  totalTrials: number = LN_LISTENING_TOTAL_TRIALS
): LnListeningTrial[] {
  const safeTotal = Math.max(1, Math.min(20, Math.trunc(totalTrials)));
  const candidatePairs: Array<{ nOption: LnCloudOption; lOption: LnCloudOption }> = [];
  const seenKeys = new Set<string>();

  const pushPair = (nOpt: LnCloudOption, lOpt: LnCloudOption) => {
    const key = `${nOpt.text.toLocaleLowerCase('vi-VN')}::${lOpt.text.toLocaleLowerCase('vi-VN')}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    candidatePairs.push({ nOption: nOpt, lOption: lOpt });
  };

  // 1. Items carrying both (targetText, modelAudio) and (minimalPairText, minimalPairAudio)
  for (const item of items) {
    if (!item.modelAudio || !item.minimalPairText || !item.minimalPairAudio) continue;
    const targetSide = detectPrimaryLnInitial(item.targetText);
    const pairSide = detectPrimaryLnInitial(item.minimalPairText);
    const targetImg = item.promptImage || '/illustrations/items/ngoi-sao.svg';
    const pairImg = item.minimalPairImage || item.promptImage || '/illustrations/items/bong-hoa.svg';

    if (targetSide === 'N' && pairSide === 'L') {
      pushPair(
        { side: 'N', text: item.targetText, audio: item.modelAudio, image: targetImg },
        { side: 'L', text: item.minimalPairText, audio: item.minimalPairAudio, image: pairImg }
      );
    } else if (targetSide === 'L' && pairSide === 'N') {
      pushPair(
        { side: 'N', text: item.minimalPairText, audio: item.minimalPairAudio, image: pairImg },
        { side: 'L', text: item.targetText, audio: item.modelAudio, image: targetImg }
      );
    }
  }

  // 2. Fallback: pair distinct N-initial and L-initial items from the deck
  const nItems = items.filter(it => it.modelAudio && detectPrimaryLnInitial(it.targetText) === 'N');
  const lItems = items.filter(it => it.modelAudio && detectPrimaryLnInitial(it.targetText) === 'L');
  const pairableCount = Math.min(nItems.length, lItems.length);
  for (let i = 0; i < pairableCount; i++) {
    const nIt = nItems[i]!;
    const lIt = lItems[i]!;
    pushPair(
      {
        side: 'N',
        text: nIt.targetText,
        audio: nIt.modelAudio,
        image: nIt.promptImage || '/illustrations/items/ngoi-sao.svg',
      },
      {
        side: 'L',
        text: lIt.targetText,
        audio: lIt.modelAudio,
        image: lIt.promptImage || '/illustrations/items/bong-hoa.svg',
      }
    );
  }

  // 3. Safe curated fallback so 10 trials are always guaranteed
  if (candidatePairs.length === 0) {
    for (const fb of FALLBACK_LN_PAIRS) {
      pushPair(
        { side: 'N', text: fb.nText, audio: fb.nAudio, image: fb.nImage },
        { side: 'L', text: fb.lText, audio: fb.lAudio, image: fb.lImage }
      );
    }
  }

  const trials: LnListeningTrial[] = [];
  for (let idx = 0; idx < safeTotal; idx++) {
    const base = candidatePairs[idx % candidatePairs.length]!;
    const promptSide: LnCloudSide = idx % 2 === 0 ? 'N' : 'L';
    trials.push({
      trialIndex: idx,
      promptSide,
      nOption: base.nOption,
      lOption: base.lOption,
    });
  }
  return trials;
}

/**
 * Deterministic instant feedback from Chim Chích with zero judgmental words ("sai", "kém", "%").
 */
export function scoreLnListeningTap(
  trial: LnListeningTrial,
  tappedSide: LnCloudSide
): LnListeningTapVerdict {
  const expectedOption = trial.promptSide === 'N' ? trial.nOption : trial.lOption;
  const isCorrect = tappedSide === trial.promptSide;
  const feedbackText = isCorrect
    ? `Tai tinh quá! Đúng tiếng ${expectedOption.text} rồi!`
    : `Đó là tiếng ${expectedOption.text}. Mình nghe kỹ tiếng tiếp theo nhé!`;
  return {
    isCorrect,
    expectedSide: trial.promptSide,
    expectedWord: expectedOption.text,
    feedbackText,
  };
}

export function computeLnListeningAutoAdvanceDelayMs(
  isCorrect: boolean,
  reducedMotion: boolean,
): number {
  if (isCorrect) return LN_LISTENING_CORRECT_ADVANCE_MS;
  return reducedMotion
    ? LN_LISTENING_REDUCED_MOTION_LEARNING_ADVANCE_MS
    : LN_LISTENING_LEARNING_ADVANCE_MS;
}

export function collectLnListeningPreloadAudioUrls(
  apiUrl: string,
  trials: readonly LnListeningTrial[],
  currentIndex: number,
): string[] {
  const seen = new Set<string>();
  const push = (rawPath: string | null | undefined) => {
    const resolved = resolveMediaHref(apiUrl, rawPath);
    if (resolved) seen.add(resolved);
  };
  for (const idx of [currentIndex, currentIndex + 1]) {
    const trial = trials[idx];
    if (!trial) continue;
    push(trial.nOption.audio);
    push(trial.lOption.audio);
  }
  return Array.from(seen);
}

export type LnListeningKeyAction =
  | 'PICK_N'
  | 'PICK_L'
  | 'REPLAY_NORMAL'
  | 'REPLAY_SLOW'
  | 'NEXT_TRIAL';

export function resolveLnListeningKeyAction(input: {
  readonly key: string;
  readonly code?: string;
  readonly ctrlKey?: boolean;
  readonly altKey?: boolean;
  readonly metaKey?: boolean;
  readonly repeat?: boolean;
  readonly defaultPrevented?: boolean;
  readonly hasVerdict: boolean;
  readonly isComplete: boolean;
  readonly target?: unknown;
}): LnListeningKeyAction | null {
  if (
    input.isComplete ||
    input.ctrlKey ||
    input.altKey ||
    input.metaKey ||
    input.repeat ||
    input.defaultPrevented
  ) {
    return null;
  }
  const el = input.target as
    | { tagName?: string; isContentEditable?: boolean; disabled?: boolean }
    | null
    | undefined;
  const tag = typeof el?.tagName === 'string' ? el.tagName.toUpperCase() : '';
  if (el?.isContentEditable || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return null;
  }
  if (!input.hasVerdict) {
    if (input.key === '1' || input.key === 'ArrowLeft') return 'PICK_N';
    if (input.key === '2' || input.key === 'ArrowRight') return 'PICK_L';
  }
  if (input.key === 'r' || input.key === 'R') return 'REPLAY_NORMAL';
  if (input.key === 's' || input.key === 'S') return 'REPLAY_SLOW';
  if (
    input.hasVerdict &&
    (input.key === 'Enter' || input.key === ' ' || input.code === 'Space')
  ) {
    const isEnabledInteractive =
      (tag === 'BUTTON' || tag === 'A' || tag === 'SUMMARY') && el?.disabled !== true;
    return isEnabledInteractive ? null : 'NEXT_TRIAL';
  }
  return null;
}

export interface LnListeningRoundProps {
  apiUrl: string;
  items: readonly GameContentItemType[];
  reducedMotion?: boolean;
  sessionSaved?: boolean;
  sessionSaveError?: boolean;
  tierSelectorSlot?: React.ReactNode;
  onCompleteRound: (result: {
    lnListeningCorrect: number;
    lnListeningTotal: number;
    durationSec: number;
  }) => void;
  onAdvanceToSpeaking: () => void;
  onExit: () => void;
  onRetrySave?: () => void;
}

export function LnListeningRound({
  apiUrl,
  items,
  reducedMotion = false,
  sessionSaved = false,
  sessionSaveError = false,
  tierSelectorSlot,
  onCompleteRound,
  onAdvanceToSpeaking,
  onExit,
  onRetrySave,
}: LnListeningRoundProps) {
  const trials = useMemo(
    () => buildLnListeningTrials(items, LN_LISTENING_TOTAL_TRIALS),
    [items]
  );

  const [currentIndex, setCurrentIndex] = useState<number>(0);
  const [correctCount, setCorrectCount] = useState<number>(0);
  const [pickedSide, setPickedSide] = useState<LnCloudSide | null>(null);
  const [verdict, setVerdict] = useState<LnListeningTapVerdict | null>(null);
  const [isComplete, setIsComplete] = useState<boolean>(false);

  const startedAtMsRef = useRef<number>(Date.now());
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const completedReportedRef = useRef<boolean>(false);
  const autoAdvanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const correctCountRef = useRef<number>(0);

  const clearAutoAdvanceTimer = useCallback(() => {
    if (autoAdvanceTimerRef.current !== null) {
      clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
  }, []);

  const currentTrial = trials[currentIndex] ?? trials[0]!;
  const activePromptOption =
    currentTrial.promptSide === 'N' ? currentTrial.nOption : currentTrial.lOption;

  const stopPromptAudio = useCallback(() => {
    const active = audioRef.current;
    if (active) {
      active.onended = null;
      active.onerror = null;
      active.pause();
      audioRef.current = null;
    }
  }, []);

  const playTrialAudio = useCallback(
    (playbackRate = 1) => {
      if (typeof window === 'undefined' || typeof Audio === 'undefined') return;
      stopPromptAudio();
      const resolvedUrl = resolveMediaHref(apiUrl, activePromptOption.audio);
      if (!resolvedUrl) return;
      const clip = new Audio();
      configureCrossOriginSampleAudio(clip, resolvedUrl);
      clip.src = resolvedUrl;
      clip.defaultPlaybackRate = playbackRate;
      clip.playbackRate = playbackRate;
      audioRef.current = clip;
      clip.onended = () => {
        if (audioRef.current === clip) {
          audioRef.current = null;
        }
      };
      clip.onerror = () => {
        if (audioRef.current === clip) {
          audioRef.current = null;
        }
      };
      void clip.play().catch(() => {
        if (audioRef.current === clip) {
          audioRef.current = null;
        }
      });
    },
    [activePromptOption.audio, apiUrl, stopPromptAudio]
  );

  // Preload current + next trial N/L cloud audio URLs for zero-latency discrimination playback
  useEffect(() => {
    if (isComplete) return;
    const urls = collectLnListeningPreloadAudioUrls(apiUrl, trials, currentIndex);
    if (urls.length > 0) {
      preloadAudioUrls(urls);
    }
  }, [apiUrl, currentIndex, isComplete, trials]);

  // Deterministically play the current trial's prompt audio when the trial starts (zero microphone access!)
  useEffect(() => {
    if (isComplete) {
      stopPromptAudio();
      return;
    }
    playTrialAudio(1);
    return () => {
      stopPromptAudio();
    };
  }, [currentIndex, isComplete, playTrialAudio, stopPromptAudio]);

  const handlePickCloud = useCallback(
    (side: LnCloudSide) => {
      if (pickedSide !== null || isComplete) return;
      clearAutoAdvanceTimer();
      const outcome = scoreLnListeningTap(currentTrial, side);
      const nextCorrect = correctCountRef.current + (outcome.isCorrect ? 1 : 0);
      correctCountRef.current = nextCorrect;
      setPickedSide(side);
      setVerdict(outcome);
      setCorrectCount(nextCorrect);
    },
    [clearAutoAdvanceTimer, currentTrial, isComplete, pickedSide],
  );

  const handleNextTrial = useCallback(() => {
    if (pickedSide === null) return;
    clearAutoAdvanceTimer();
    const nextIdx = currentIndex + 1;
    if (nextIdx >= trials.length) {
      stopPromptAudio();
      setIsComplete(true);
      if (!completedReportedRef.current) {
        completedReportedRef.current = true;
        const durationSec = Math.max(
          1,
          Math.min(900, Math.round((Date.now() - startedAtMsRef.current) / 1000))
        );
        onCompleteRound({
          lnListeningCorrect: correctCountRef.current,
          lnListeningTotal: trials.length,
          durationSec,
        });
      }
      return;
    }
    setPickedSide(null);
    setVerdict(null);
    setCurrentIndex(nextIdx);
  }, [clearAutoAdvanceTimer, currentIndex, onCompleteRound, pickedSide, stopPromptAudio, trials.length]);

  // Auto-advance in 520ms on correct tap (1150ms on learning cue, 1750ms under reducedMotion), cancelled cleanly on manual click or unmount
  useEffect(() => {
    if (!verdict || pickedSide === null || isComplete) {
      return;
    }
    const delayMs = computeLnListeningAutoAdvanceDelayMs(verdict.isCorrect, reducedMotion);
    const timerId = setTimeout(() => {
      autoAdvanceTimerRef.current = null;
      handleNextTrial();
    }, delayMs);
    autoAdvanceTimerRef.current = timerId;
    return () => {
      clearTimeout(timerId);
      if (autoAdvanceTimerRef.current === timerId) {
        autoAdvanceTimerRef.current = null;
      }
    };
  }, [currentIndex, handleNextTrial, isComplete, pickedSide, reducedMotion, verdict]);

  useEffect(() => {
    if (isComplete || typeof window === 'undefined') return;
    const onKeyDown = (ev: KeyboardEvent) => {
      const action = resolveLnListeningKeyAction({
        key: ev.key,
        code: ev.code,
        ctrlKey: ev.ctrlKey,
        altKey: ev.altKey,
        metaKey: ev.metaKey,
        repeat: ev.repeat,
        defaultPrevented: ev.defaultPrevented,
        hasVerdict: Boolean(verdict && pickedSide !== null),
        isComplete,
        target: ev.target,
      });
      if (!action) return;
      ev.preventDefault();
      if (action === 'PICK_N') handlePickCloud('N');
      else if (action === 'PICK_L') handlePickCloud('L');
      else if (action === 'REPLAY_NORMAL') playTrialAudio(1);
      else if (action === 'REPLAY_SLOW') playTrialAudio(0.8);
      else if (action === 'NEXT_TRIAL') handleNextTrial();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleNextTrial, handlePickCloud, isComplete, pickedSide, playTrialAudio, verdict]);

  const handleReplayRound = () => {
    clearAutoAdvanceTimer();
    stopPromptAudio();
    startedAtMsRef.current = Date.now();
    completedReportedRef.current = false;
    correctCountRef.current = 0;
    setCurrentIndex(0);
    setCorrectCount(0);
    setPickedSide(null);
    setVerdict(null);
    setIsComplete(false);
  };

  const resolvedNImg =
    resolveMediaHref(apiUrl, currentTrial.nOption.image) || '/illustrations/items/ngoi-sao.svg';
  const resolvedLImg =
    resolveMediaHref(apiUrl, currentTrial.lOption.image) || '/illustrations/items/bong-hoa.svg';
  const earnedTinhAnhBadge = correctCount >= LN_LISTENING_BADGE_THRESHOLD;

  const isNPicked = pickedSide === 'N';
  const isLPicked = pickedSide === 'L';
  const isNExpected = verdict?.expectedSide === 'N';
  const isLExpected = verdict?.expectedSide === 'L';

  const nHighlighted = Boolean(verdict && isNExpected);
  const lHighlighted = Boolean(verdict && isLExpected);

  return (
    <div
      data-testid="g1-ln-listening-round"
      data-mic-state="off"
      data-reduced-motion={reducedMotion ? 'reduce' : 'no-preference'}
      className="sg-stage sg-stage-g1 sg-ln-listening-stage"
    >
      <div className="sg-stage-topbar">
        <div className="sg-stage-counters">
          <span className="sg-stars-pill">
            <PopIcon name="headphones" size={18} />
            <span>
              Đôi tai Nón Lá: <strong data-testid="ln-listening-score">{correctCount}</strong>/{trials.length}
            </span>
          </span>
          {!isComplete && (
            <span data-testid="ln-listening-step" className="sg-step-pill">
              Lượt nghe {currentIndex + 1}/{trials.length}
            </span>
          )}
        </div>

        <div className="sg-stage-controls">
          {!isComplete && (
            <button
              type="button"
              data-testid="ln-listening-skip-to-speaking-btn"
              className="sg-ctrl-btn"
              onClick={() => {
                clearAutoAdvanceTimer();
                stopPromptAudio();
                onAdvanceToSpeaking();
              }}
            >
              <PopIcon name="mic" size={16} />
              <span>Sang nói bảo vật</span>
            </button>
          )}
          <button
            type="button"
            data-testid="ln-listening-exit-btn"
            className="sg-ctrl-btn sg-ctrl-btn-exit"
            onClick={() => {
              clearAutoAdvanceTimer();
              stopPromptAudio();
              onExit();
            }}
          >
            <PopIcon name="close" size={16} />
            <span>Thoát góc chơi</span>
          </button>
        </div>
      </div>

      {tierSelectorSlot}

      {isComplete ? (
        <div data-testid="ln-listening-complete" className="sg-complete-card">
          <div className="child-summary-badge">
            <PopIcon name={earnedTinhAnhBadge ? 'medal' : 'star'} size={16} />
            <span data-testid="ln-listening-badge">
              {earnedTinhAnhBadge ? 'Huy hiệu: Đôi tai Tinh Anh!' : 'Hoàn thành vòng Đôi tai Nón Lá!'}
            </span>
          </div>
          <h3 className="sg-complete-title">
            <PopIcon name="award" size={24} />
            <span>
              {earnedTinhAnhBadge
                ? 'Đôi tai Tinh Anh tỏa sáng rực rỡ!'
                : 'Đôi tai của bé lắng nghe rất chăm chú!'}
            </span>
          </h3>
          <p className="sg-complete-body">
            Bé đã lắng nghe trọn {trials.length} lượt âm N và âm L cùng Chim Chích mà chưa cần bật micro.
          </p>

          <div className="sg-complete-stats">
            <div className="sg-complete-stat-box">
              <strong className="sg-stat-stars">
                {correctCount}/{trials.length}
              </strong>
              <div>Lượt chọn đúng đám mây</div>
            </div>
            <div className="sg-complete-stat-box">
              <strong className="sg-stat-words">{trials.length}</strong>
              <div>Cặp tiếng N / L đã nghe</div>
            </div>
          </div>

          {sessionSaved && (
            <p data-testid="ln-listening-saved" className="sg-saved-note">
              Đã lưu kết quả vòng nghe vào nhật ký của bé.
            </p>
          )}
          {!sessionSaved && sessionSaveError && onRetrySave && (
            <p role="alert" className="sg-error-banner">
              Chưa lưu được nhật ký vòng nghe do mạng chậm. Bố mẹ có thể bấm lưu lại ngay bên dưới.
            </p>
          )}

          <div className="sg-complete-actions">
            <button
              type="button"
              data-testid="ln-listening-advance-btn"
              className="sg-btn-play-again"
              onClick={onAdvanceToSpeaking}
            >
              <PopIcon name="rocket" size={18} />
              <span>Sang vòng Nói bảo vật!</span>
            </button>
            <button
              type="button"
              data-testid="ln-listening-replay-round-btn"
              className="sg-btn-back-hub"
              onClick={handleReplayRound}
            >
              <PopIcon name="refresh" size={18} />
              <span>Nghe thêm lượt mới</span>
            </button>
            {!sessionSaved && sessionSaveError && onRetrySave && (
              <button
                type="button"
                data-testid="ln-listening-retry-save-btn"
                className="sg-btn-back-hub"
                onClick={onRetrySave}
              >
                <PopIcon name="check" size={18} />
                <span>Lưu lại nhật ký</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="sg-ln-listening-body">
          <div className="sg-ln-chich-header">
            <MascotChichSvg
              state={verdict ? 'happy' : 'listening'}
              size={76}
              reducedMotion={reducedMotion}
            />
            <div
              role="status"
              aria-live="polite"
              data-testid="ln-listening-status"
              className="sg-ln-prompt-bubble"
            >
              <strong>
                {verdict
                  ? verdict.feedbackText
                  : 'Chích vừa gọi tên đám mây nào nhỉ? Bé nghe kỹ rồi chạm vào tranh nhé!'}
              </strong>
            </div>
          </div>

          <div className="sg-ln-replay-bar">
            <button
              type="button"
              data-testid="ln-listening-replay-btn"
              className="sg-replay-btn sg-ln-big-replay-btn"
              onClick={() => playTrialAudio(1)}
            >
              <PopIcon name="volume-wave" size={20} />
              <span>Nghe lại</span>
            </button>
            <button
              type="button"
              data-testid="ln-listening-slow-btn"
              className="sg-ctrl-btn"
              onClick={() => playTrialAudio(0.8)}
            >
              <PopIcon name="turtle" size={18} />
              <span>Nghe chậm</span>
            </button>
          </div>

          <div className="sg-ln-clouds-grid" role="group" aria-label="Chọn đám mây âm N hoặc âm L">
            <button
              type="button"
              data-testid="ln-cloud-N"
              disabled={pickedSide !== null}
              className={
                nHighlighted
                  ? 'sg-ln-cloud-btn sg-ln-cloud-n sg-ln-cloud-highlight'
                  : isNPicked
                    ? 'sg-ln-cloud-btn sg-ln-cloud-n sg-ln-cloud-picked'
                    : 'sg-ln-cloud-btn sg-ln-cloud-n'
              }
              onClick={() => handlePickCloud('N')}
            >
              <span className="sg-ln-cloud-badge">
                <PopIcon name="sparkles" size={15} />
                <span>Cánh mây Âm N</span>
              </span>
              <img
                src={resolvedNImg}
                alt={currentTrial.nOption.text}
                width={124}
                height={124}
                className="sg-ln-cloud-img"
              />
              <strong className="sg-ln-cloud-word">{currentTrial.nOption.text}</strong>
            </button>

            <button
              type="button"
              data-testid="ln-cloud-L"
              disabled={pickedSide !== null}
              className={
                lHighlighted
                  ? 'sg-ln-cloud-btn sg-ln-cloud-l sg-ln-cloud-highlight'
                  : isLPicked
                    ? 'sg-ln-cloud-btn sg-ln-cloud-l sg-ln-cloud-picked'
                    : 'sg-ln-cloud-btn sg-ln-cloud-l'
              }
              onClick={() => handlePickCloud('L')}
            >
              <span className="sg-ln-cloud-badge">
                <PopIcon name="sun" size={15} />
                <span>Cánh mây Âm L</span>
              </span>
              <img
                src={resolvedLImg}
                alt={currentTrial.lOption.text}
                width={124}
                height={124}
                className="sg-ln-cloud-img"
              />
              <strong className="sg-ln-cloud-word">{currentTrial.lOption.text}</strong>
            </button>
          </div>

          {verdict && (
            <div className="sg-ln-next-row">
              <button
                type="button"
                data-testid="ln-listening-next-btn"
                className="sg-btn-play-again"
                onClick={handleNextTrial}
              >
                <PopIcon name="arrow-right" size={18} />
                <span>
                  {currentIndex + 1 >= trials.length
                    ? 'Xem huy hiệu Đôi tai Nón Lá'
                    : 'Sang tiếng tiếp theo'}
                </span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
