'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  type MascotState,
  type ParentGateChallenge,
  createParentGateChallenge,
  verifyParentGateAttempt,
} from '@speakup/contracts';
import { MascotChichSvg, useSystemReducedMotion } from '../_ui/mascot-chich-svg';
import { PopIcon } from '../_ui/icons';
import { getStickerTiltDeg } from '../_ui/pop-primitives';

export const WEB_MASCOT_LABELS: Record<MascotState, string> = {
  hello: 'Chích vẫy tay chào: Mình cùng nói nhé!',
  listening: 'Chích đang nghe bé nói',
  thinking: 'Chích đang nghĩ một chút',
  happy: 'Chích vui vẻ khích lệ nỗ lực của bé',
  'ask-adult': 'Chích nhắn người lớn xem giúp nhé',
  sleepy: 'Chích nghỉ ngơi sau giờ luyện tập',
};

export interface EffortStickerItem {
  id: string;
  title: string;
  subtitle: string;
  unlockSessionCount: number;
}

export const WEB_STICKER_CATALOG: readonly EffortStickerItem[] = [
  { id: 'sticker-01', title: 'Chồi non đón nắng', subtitle: 'Hoàn thành phiên luyện thứ 1', unlockSessionCount: 1 },
  { id: 'sticker-02', title: 'Chim Chích vẫy chào', subtitle: 'Hoàn thành phiên luyện thứ 2', unlockSessionCount: 2 },
  { id: 'sticker-03', title: 'Mây trắng dạo chơi', subtitle: 'Hoàn thành phiên luyện thứ 3', unlockSessionCount: 3 },
  { id: 'sticker-04', title: 'Sao nhỏ lấp lánh', subtitle: 'Hoàn thành phiên luyện thứ 4', unlockSessionCount: 4 },
  { id: 'sticker-05', title: 'Cầu vồng sau mưa', subtitle: 'Hoàn thành phiên luyện thứ 5', unlockSessionCount: 5 },
  { id: 'sticker-06', title: 'Chong chóng gió mát', subtitle: 'Hoàn thành phiên luyện thứ 6', unlockSessionCount: 6 },
  { id: 'sticker-07', title: 'Mèo con sưởi nắng', subtitle: 'Hoàn thành phiên luyện thứ 7', unlockSessionCount: 7 },
  { id: 'sticker-08', title: 'Hoa hướng dương tươi', subtitle: 'Hoàn thành phiên luyện thứ 8', unlockSessionCount: 8 },
  { id: 'sticker-09', title: 'Thuyền giấy vượt sóng', subtitle: 'Hoàn thành phiên luyện thứ 9', unlockSessionCount: 9 },
  { id: 'sticker-10', title: 'Trăng tròn dịu êm', subtitle: 'Hoàn thành phiên luyện thứ 10', unlockSessionCount: 10 },
  { id: 'sticker-11', title: 'Khinh khí cầu bay', subtitle: 'Hoàn thành phiên luyện thứ 11', unlockSessionCount: 11 },
  { id: 'sticker-12', title: 'Vườn cây rộn tiếng ca', subtitle: 'Hoàn thành phiên luyện thứ 12', unlockSessionCount: 12 },
] as const;

export function shouldHideTargetTextInChildMode(interactionMode: string): boolean {
  return interactionMode === 'PICTURE_NAMING';
}

export function MascotBadge({
  state = 'hello',
  message,
  reducedMotion,
}: {
  state?: MascotState;
  message?: string;
  reducedMotion?: boolean;
}) {
  const systemReduced = useSystemReducedMotion();
  const effectiveReduced = reducedMotion ?? systemReduced;
  const ariaLabel = WEB_MASCOT_LABELS[state] ?? WEB_MASCOT_LABELS.hello;
  const displayCopy = message ?? ariaLabel;

  return (
    <div
      className="mascot-badge"
      data-testid={`child.mascot.${state}`}
      data-reduced-motion={effectiveReduced ? 'true' : 'false'}
    >
      <MascotChichSvg state={state} size={72} reducedMotion={effectiveReduced} />
      <div>
        <strong className="mascot-badge-title">Chim Chích</strong>
        <span className="mascot-badge-copy">{displayCopy}</span>
      </div>
    </div>
  );
}

export interface ParentGateViewState {
  challenge: ParentGateChallenge;
  inputValue: string;
  holding: boolean;
  unlocked: boolean;
  feedbackMessage: string;
  nowMs: number;
}

export type ParentGateAction =
  | { type: 'RESET'; seed?: number }
  | { type: 'SET_INPUT'; value: string }
  | { type: 'HOLD_START' }
  | { type: 'HOLD_CANCEL' }
  | { type: 'HOLD_COMPLETE' }
  | { type: 'SUBMIT_WITHOUT_HOLD' }
  | { type: 'TICK'; seed?: number };

export function createInitialParentGateViewState(
  seed?: number,
  nowMs: number = Date.now(),
): ParentGateViewState {
  return {
    challenge: createParentGateChallenge(seed),
    inputValue: '',
    holding: false,
    unlocked: false,
    feedbackMessage: '',
    nowMs,
  };
}

export function stepParentGateState(
  state: ParentGateViewState,
  action: ParentGateAction,
  nowMs: number = Date.now(),
): ParentGateViewState {
  switch (action.type) {
    case 'RESET': {
      return createInitialParentGateViewState(action.seed, nowMs);
    }

    case 'TICK': {
      if (state.challenge.lockedUntilMs !== null && nowMs >= state.challenge.lockedUntilMs) {
        return createInitialParentGateViewState(action.seed, nowMs);
      }
      return { ...state, nowMs };
    }

    case 'SET_INPUT': {
      const isLocked =
        state.challenge.lockedUntilMs !== null && nowMs < state.challenge.lockedUntilMs;
      return {
        ...state,
        nowMs,
        holding: false,
        inputValue: action.value,
        feedbackMessage: isLocked ? state.feedbackMessage : '',
      };
    }

    case 'HOLD_START': {
      if (state.challenge.lockedUntilMs !== null && nowMs < state.challenge.lockedUntilMs) {
        return { ...state, nowMs, holding: false };
      }
      if (!state.inputValue.trim()) {
        return {
          ...state,
          nowMs,
          holding: false,
          feedbackMessage:
            'Vui lòng nhập kết quả phép tính bằng số trước khi nhấn giữ nút 3 giây.',
        };
      }
      return {
        ...state,
        nowMs,
        holding: true,
        feedbackMessage: '',
      };
    }

    case 'HOLD_CANCEL': {
      if (!state.holding) return { ...state, nowMs };
      return {
        ...state,
        nowMs,
        holding: false,
        feedbackMessage:
          'Cần nhấn giữ nút liên tục đủ 3 giây để xác nhận thao tác người lớn.',
      };
    }

    case 'HOLD_COMPLETE': {
      const trimmed = state.inputValue.trim();
      const parsed = trimmed.length > 0 ? Number(trimmed) : Number.NaN;
      const next = verifyParentGateAttempt(state.challenge, parsed, nowMs);
      if (next.passed) {
        return {
          challenge: next,
          inputValue: '',
          holding: false,
          unlocked: true,
          feedbackMessage: '',
          nowMs,
        };
      }
      return {
        challenge: next,
        inputValue: '',
        holding: false,
        unlocked: false,
        feedbackMessage: next.isLocked
          ? 'Đã nhập chưa khớp 3 lần liên tiếp. Vui lòng đợi hết thời gian khóa.'
          : `Kết quả chưa khớp (${next.failedAttempts}/${next.maxFailedAttempts} lần thử). Vui lòng kiểm tra lại phép tính rồi nhấn giữ đủ 3 giây.`,
        nowMs,
      };
    }

    case 'SUBMIT_WITHOUT_HOLD': {
      if (state.challenge.lockedUntilMs !== null && nowMs < state.challenge.lockedUntilMs) {
        return { ...state, nowMs, unlocked: false };
      }
      const trimmed = state.inputValue.trim();
      if (!trimmed) {
        return {
          ...state,
          nowMs,
          holding: false,
          unlocked: false,
          feedbackMessage:
            'Vui lòng nhập kết quả phép tính bằng số rồi nhấn giữ nút xác nhận đủ 3 giây.',
        };
      }
      const parsed = Number(trimmed);
      if (parsed === state.challenge.answer) {
        return {
          ...state,
          nowMs,
          holding: false,
          unlocked: false,
          feedbackMessage:
            'Kết quả phép tính đã khớp. Hãy nhấn và giữ nút xác nhận liên tục 3 giây để mở khóa.',
        };
      }
      const next = verifyParentGateAttempt(state.challenge, parsed, nowMs);
      return {
        challenge: next,
        inputValue: '',
        holding: false,
        unlocked: false,
        feedbackMessage: next.isLocked
          ? 'Đã nhập chưa khớp 3 lần liên tiếp. Vui lòng đợi hết thời gian khóa.'
          : `Kết quả chưa khớp (${next.failedAttempts}/${next.maxFailedAttempts} lần thử). Vui lòng kiểm tra lại phép tính rồi nhấn giữ đủ 3 giây.`,
        nowMs,
      };
    }
  }
}

export function useParentGateController({
  active = true,
  seed,
  resetKey = '',
  initialState,
  onVerified,
}: {
  active?: boolean;
  seed?: number;
  resetKey?: string;
  initialState?: ParentGateViewState;
  onVerified: () => void;
}) {
  const [state, setState] = useState<ParentGateViewState>(
    () => initialState ?? createInitialParentGateViewState(seed),
  );
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevContextRef = useRef({ seed, resetKey });
  const onVerifiedRef = useRef(onVerified);
  onVerifiedRef.current = onVerified;

  const clearHoldTimer = useCallback(() => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
  }, []);

  const reset = useCallback(() => {
    clearHoldTimer();
    setState(createInitialParentGateViewState(seed, Date.now()));
  }, [clearHoldTimer, seed]);

  useEffect(() => {
    clearHoldTimer();
    const contextChanged =
      prevContextRef.current.seed !== seed || prevContextRef.current.resetKey !== resetKey;
    prevContextRef.current = { seed, resetKey };

    if (contextChanged) {
      setState(createInitialParentGateViewState(seed, Date.now()));
    } else if (active) {
      setState(prev => {
        const nowMs = Date.now();
        if (prev.challenge.lockedUntilMs !== null && nowMs < prev.challenge.lockedUntilMs) {
          return {
            ...prev,
            inputValue: '',
            holding: false,
            unlocked: false,
            nowMs,
          };
        }
        const isPristineUnused =
          !prev.unlocked &&
          !prev.holding &&
          prev.challenge.failedAttempts === 0 &&
          prev.challenge.lockedUntilMs === null &&
          prev.inputValue === '' &&
          prev.feedbackMessage === '';
        if (isPristineUnused) {
          return prev;
        }
        return createInitialParentGateViewState(seed, nowMs);
      });
    } else {
      setState(prev => {
        const nowMs = Date.now();
        if (prev.challenge.lockedUntilMs !== null && nowMs < prev.challenge.lockedUntilMs) {
          return prev.holding ? { ...prev, holding: false, nowMs } : prev;
        }
        return createInitialParentGateViewState(seed, nowMs);
      });
    }

    return () => {
      clearHoldTimer();
    };
  }, [active, seed, resetKey, clearHoldTimer]);

  const isLocked =
    state.challenge.lockedUntilMs !== null && state.nowMs < state.challenge.lockedUntilMs;
  const lockRemainingSeconds = isLocked && state.challenge.lockedUntilMs !== null
    ? Math.max(1, Math.ceil((state.challenge.lockedUntilMs - state.nowMs) / 1000))
    : 0;

  useEffect(() => {
    if (!active || state.challenge.lockedUntilMs === null) return;
    const interval = setInterval(() => {
      setState(prev => stepParentGateState(prev, { type: 'TICK', seed }, Date.now()));
    }, 250);
    return () => clearInterval(interval);
  }, [active, state.challenge.lockedUntilMs, seed]);

  const setInputValue = useCallback(
    (value: string) => {
      clearHoldTimer();
      setState(prev => stepParentGateState(prev, { type: 'SET_INPUT', value }, Date.now()));
    },
    [clearHoldTimer],
  );

  const startHold = useCallback(() => {
    clearHoldTimer();
    setState(prev => {
      const next = stepParentGateState(prev, { type: 'HOLD_START' }, Date.now());
      if (next.holding) {
        holdTimerRef.current = setTimeout(() => {
          holdTimerRef.current = null;
          setState(current => {
            const completed = stepParentGateState(current, { type: 'HOLD_COMPLETE' }, Date.now());
            if (completed.unlocked) {
              queueMicrotask(() => onVerifiedRef.current());
            }
            return completed;
          });
        }, next.challenge.holdDurationMs);
      }
      return next;
    });
  }, [clearHoldTimer]);

  const cancelHold = useCallback(() => {
    if (holdTimerRef.current) {
      clearHoldTimer();
      setState(prev => stepParentGateState(prev, { type: 'HOLD_CANCEL' }, Date.now()));
    }
  }, [clearHoldTimer]);

  const submitForm = useCallback(
    (event?: React.FormEvent) => {
      event?.preventDefault();
      clearHoldTimer();
      setState(prev => stepParentGateState(prev, { type: 'SUBMIT_WITHOUT_HOLD' }, Date.now()));
    },
    [clearHoldTimer],
  );

  const holdButtonProps = {
    onMouseDown: startHold,
    onMouseUp: cancelHold,
    onMouseLeave: cancelHold,
    onTouchStart: startHold,
    onTouchEnd: cancelHold,
    onTouchCancel: cancelHold,
    onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => {
      if ((event.key === ' ' || event.key === 'Enter') && !event.repeat) {
        event.preventDefault();
        startHold();
      }
    },
    onKeyUp: (event: React.KeyboardEvent<HTMLButtonElement>) => {
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        cancelHold();
      }
    },
    onBlur: cancelHold,
  };

  return {
    challenge: state.challenge,
    inputValue: state.inputValue,
    holding: state.holding,
    feedbackMessage: state.feedbackMessage,
    isLocked,
    lockRemainingSeconds,
    setInputValue,
    submitForm,
    holdButtonProps,
    reset,
  };
}

export function ParentGateModal({
  open,
  onVerified,
  onCancel,
  onUnlock,
  onClose,
  seed,
  initialState,
}: {
  open: boolean;
  onVerified?: () => void;
  onCancel?: () => void;
  onUnlock?: () => void;
  onClose?: () => void;
  seed?: number;
  initialState?: ParentGateViewState;
}) {
  const resolvedOnVerified = useMemo(
    () => onVerified ?? onUnlock ?? (() => { }),
    [onVerified, onUnlock],
  );
  const resolvedOnCancel = useMemo(
    () => onCancel ?? onClose ?? (() => { }),
    [onCancel, onClose],
  );
  const onCancelRef = useRef(resolvedOnCancel);
  onCancelRef.current = resolvedOnCancel;
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  const gate = useParentGateController({
    active: open,
    seed,
    initialState,
    onVerified: resolvedOnVerified,
  });

  useEffect(() => {
    if (!open || typeof window === 'undefined' || typeof document === 'undefined') return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const focusTimer = setTimeout(() => {
      if (inputRef.current && !inputRef.current.disabled) {
        inputRef.current.focus();
        return;
      }
      const firstFocusable = dialogRef.current?.querySelector<HTMLElement>(
        'input:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      firstFocusable?.focus();
    }, 0);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCancelRef.current();
        return;
      }
      if (event.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'input:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusables.length === 0) return;
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        const activeEl = document.activeElement as HTMLElement | null;
        if (event.shiftKey) {
          if (!activeEl || activeEl === first || !dialogRef.current.contains(activeEl)) {
            event.preventDefault();
            last.focus();
          }
        } else if (!activeEl || activeEl === last || !dialogRef.current.contains(activeEl)) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown);
      const opener = previousFocusRef.current;
      previousFocusRef.current = null;
      if (opener && typeof opener.focus === 'function' && document.contains(opener)) {
        opener.focus();
      }
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      ref={dialogRef}
      className="parent-gate-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Cổng xác nhận người lớn"
      data-testid="child.parent-gate.modal"
    >
      <div className="panel parent-gate-panel">
        <h2>Cổng dành cho người lớn</h2>
        <p>{gate.challenge.instructionText}</p>
        <p
          id="parent-gate-modal-word-prompt"
          className="parent-gate-prompt"
          data-testid="child.parent-gate.word-prompt"
        >
          {gate.challenge.wordPrompt}
        </p>
        {gate.isLocked ? (
          <>
            <p role="alert" className="error" data-testid="child.parent-gate.lockout">
              Đã nhập chưa khớp 3 lần liên tiếp. Vui lòng đợi {gate.lockRemainingSeconds} giây trước khi thử lại.
            </p>
            <div className="actions">
              <button
                type="button"
                className="secondary"
                onClick={resolvedOnCancel}
                data-testid="child.parent-gate.cancel"
              >
                Quay lại góc của bé
              </button>
            </div>
          </>
        ) : (
          <form onSubmit={gate.submitForm}>
            <label>
              Nhập kết quả bằng số rồi nhấn giữ nút xác nhận 3 giây
              <input
                ref={inputRef}
                type="number"
                inputMode="numeric"
                data-testid="child.parent-gate.input"
                aria-describedby="parent-gate-modal-word-prompt"
                value={gate.inputValue}
                onChange={e => gate.setInputValue(e.target.value)}
              />
            </label>
            {gate.feedbackMessage && (
              <p role="status" className="parent-gate-feedback" data-testid="child.parent-gate.feedback">
                {gate.feedbackMessage}
              </p>
            )}
            <div className="actions">
              <button
                type="button"
                className={gate.holding ? 'parent-gate-hold-btn holding' : 'parent-gate-hold-btn'}
                data-testid="child.parent-gate.hold"
                {...gate.holdButtonProps}
              >
                {gate.holding ? 'Đang giữ nút 3 giây…' : 'Nhấn và giữ 3 giây để xác nhận'}
              </button>
              <button
                type="button"
                className="secondary"
                onClick={resolvedOnCancel}
                data-testid="child.parent-gate.cancel"
              >
                Quay lại góc của bé
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

const STICKER_SPOTLIGHT_RHYMES: Readonly<Record<string, string>> = {
  'sticker-01': 'Chồi xanh vươn đón nắng mai, giọt sương lấp lánh mở bài đầu tiên.',
  'sticker-02': 'Chim Chích đội nón lá vàng, vẫy đôi cánh nhỏ rộn ràng cất ca.',
  'sticker-03': 'Mây bông lững thững qua đồi, gió đưa mát rượi bầu trời trong xanh.',
  'sticker-04': 'Đèn sao thắp sáng đêm rằm, lung linh sắc đỏ trăng nằm đầu hiên.',
  'sticker-05': 'Mưa tan bắc nhịp cầu vồng, suối reo róc rách nắng hồng ghé thăm.',
  'sticker-06': 'Chong chóng tre đón gió đồng, bốn màu xoay tít vòng tròn tuổi thơ.',
  'sticker-07': 'Mèo mướp nằm sưởi nắng trưa, lim dim đôi mắt đung đưa bên thềm.',
  'sticker-08': 'Hướng dương nở thắm sân nhà, cánh vàng rực rỡ chan hòa nắng xuân.',
  'sticker-09': 'Thuyền giấy căng gió ra khơi, lướt qua con sóng dạo chơi biển hiền.',
  'sticker-10': 'Trăng vàng tỏa sáng dịu êm, ngàn sao lấp lánh ru đêm ngọt lành.',
  'sticker-11': 'Khinh khí cầu lướt tầng mây, chở bao câu chuyện đong đầy niềm vui.',
  'sticker-12': 'Vườn cây rợp bóng sum suê, tiếng chim hòa nhịp vỗ về lời ca.',
};

const PENTATONIC_CHIME_HZ = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5] as const;

function playStickerPentatonicChime(stickerIndex: number, unlocked: boolean): void {
  try {
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const baseIdx = Math.abs(stickerIndex) % (PENTATONIC_CHIME_HZ.length - 1);
    const firstHz = PENTATONIC_CHIME_HZ[baseIdx] ?? 523.25;
    const secondHz = unlocked
      ? (PENTATONIC_CHIME_HZ[baseIdx + 1] ?? 659.25)
      : firstHz * 0.89;
    const now = ctx.currentTime;

    const scheduleNote = (freq: number, startOffset: number, duration: number, peakGain: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = unlocked ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(peakGain, now + startOffset + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.01);
    };

    scheduleNote(firstHz, 0, 0.13, 0.045);
    scheduleNote(secondHz, 0.095, 0.18, unlocked ? 0.05 : 0.032);
    setTimeout(() => {
      void ctx.close().catch(() => undefined);
    }, 360);
  } catch {
    // WebAudio chime is progressive enhancement; ignore in SSR or restricted audio environments.
  }
}

function StickerBadgeVector({
  stickerId,
  unlocked,
  size = 64,
}: {
  stickerId: string;
  unlocked: boolean;
  size?: number;
}) {
  const gold = unlocked ? 'hsl(43 96% 54%)' : 'hsl(220 13% 75%)';
  const goldDeep = unlocked ? 'hsl(35 90% 44%)' : 'hsl(220 12% 66%)';
  const emerald = unlocked ? 'hsl(164 68% 34%)' : 'hsl(220 12% 67%)';
  const mint = unlocked ? 'hsl(156 62% 52%)' : 'hsl(220 13% 74%)';
  const sky = unlocked ? 'hsl(198 86% 54%)' : 'hsl(220 14% 73%)';
  const skySoft = unlocked ? 'hsl(198 88% 88%)' : 'hsl(220 15% 88%)';
  const coral = unlocked ? 'hsl(12 88% 58%)' : 'hsl(220 12% 70%)';
  const bark = unlocked ? 'hsl(24 52% 38%)' : 'hsl(220 10% 64%)';
  const cream = unlocked ? '#fffdf5' : 'hsl(220 16% 94%)';
  const bg = unlocked ? 'hsl(44 95% 94%)' : 'hsl(220 16% 92%)';
  const rim = unlocked ? 'hsl(39 88% 62%)' : 'hsl(220 14% 78%)';
  const ink = unlocked ? '#1e293b' : 'hsl(220 12% 56%)';

  return (
    <svg
      className="sticker-badge-svg"
      width={size}
      height={size}
      viewBox="0 0 72 72"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <circle cx="36" cy="36" r="32" fill={bg} stroke={rim} strokeWidth="2.5" />
      <circle cx="36" cy="36" r="28" stroke={cream} strokeWidth="1.5" />
      {stickerId === 'sticker-01' && (
        <>
          <circle cx="50" cy="21" r="7" fill={gold} />
          <path d="M50 10V12M50 30V32M39 21H41M59 21H61" stroke={goldDeep} strokeWidth="2" strokeLinecap="round" />
          <path d="M20 54C25 49 47 49 52 54H20Z" fill={bark} />
          <path d="M36 51V30" stroke={emerald} strokeWidth="3.5" strokeLinecap="round" />
          <path d="M36 42C24 41 20 31 30 27C35 25 37 34 36 42Z" fill={emerald} />
          <path d="M36 37C47 36 51 27 42 23C37 21 35 30 36 37Z" fill={mint} />
          <circle cx="29" cy="32" r="2.3" fill={skySoft} stroke={sky} strokeWidth="1" />
        </>
      )}
      {stickerId === 'sticker-02' && (
        <>
          <ellipse cx="36" cy="43" rx="15" ry="13.5" fill={sky} />
          <ellipse cx="36" cy="46" rx="9.5" ry="8" fill={cream} />
          <path d="M48 40C55 35 58 41 51 47Z" fill={emerald} />
          <circle cx="31" cy="39" r="2.1" fill={ink} />
          <circle cx="41" cy="39" r="2.1" fill={ink} />
          <circle cx="27.5" cy="43" r="2.2" fill={coral} opacity="0.7" />
          <circle cx="44.5" cy="43" r="2.2" fill={coral} opacity="0.7" />
          <path d="M33.5 42L38.5 42L36 46Z" fill={coral} />
          <path d="M18 32L36 15L54 32Q36 36 18 32Z" fill={gold} stroke={goldDeep} strokeWidth="1.8" strokeLinejoin="round" />
          <path d="M25 26Q36 29 47 26" stroke={goldDeep} strokeWidth="1.3" strokeLinecap="round" />
        </>
      )}
      {stickerId === 'sticker-03' && (
        <>
          <circle cx="49" cy="23" r="6.5" fill={gold} />
          <path d="M15 52L28 33L40 52H15Z" fill={emerald} />
          <path d="M31 52L45 35L58 52H31Z" fill={mint} />
          <path
            d="M20 39H46C50 39 53 36.2 53 32.5C53 29 50.2 26.5 46.8 26.3C45.7 21.5 41.2 18 35.8 18C30.4 18 26 21.4 24.8 26C20.8 26.2 18 29.2 18 32.8C18 36.2 19 39 20 39Z"
            fill={cream}
            stroke={sky}
            strokeWidth="2"
          />
        </>
      )}
      {stickerId === 'sticker-04' && (
        <>
          <circle cx="36" cy="34" r="16" fill={gold} opacity="0.28" />
          <path
            d="M36 14L41.8 26.6L55.5 28.2L45.3 37.6L48 51.2L36 44.3L24 51.2L26.7 37.6L16.5 28.2L30.2 26.6Z"
            fill={coral}
            stroke={goldDeep}
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <circle cx="36" cy="34.5" r="6.2" fill={gold} />
          <path d="M36 14V44.3M16.5 28.2L55.5 28.2" stroke={gold} strokeWidth="1.2" opacity="0.8" />
          <path d="M36 51.5V58M33.5 55.5L36 59L38.5 55.5" stroke={coral} strokeWidth="2" strokeLinecap="round" />
        </>
      )}
      {stickerId === 'sticker-05' && (
        <>
          <path d="M16 45C16 30 24.8 21 36 21C47.2 21 56 30 56 45" stroke={coral} strokeWidth="3.6" strokeLinecap="round" />
          <path d="M20.5 45C20.5 32.6 27.3 25.5 36 25.5C44.7 25.5 51.5 32.6 51.5 45" stroke={gold} strokeWidth="3.6" strokeLinecap="round" />
          <path d="M25 45C25 35.5 29.8 30 36 30C42.2 30 47 35.5 47 45" stroke={mint} strokeWidth="3.6" strokeLinecap="round" />
          <path d="M29.5 45C29.5 38.2 32.3 34.5 36 34.5C39.7 34.5 42.5 38.2 42.5 45" stroke={sky} strokeWidth="3.6" strokeLinecap="round" />
          <path d="M33 42V54M36 40V55M39 42V54" stroke={sky} strokeWidth="2" strokeLinecap="round" />
          <ellipse cx="21" cy="48" rx="7.5" ry="4.5" fill={cream} stroke={sky} strokeWidth="1.4" />
          <ellipse cx="51" cy="48" rx="7.5" ry="4.5" fill={cream} stroke={sky} strokeWidth="1.4" />
        </>
      )}
      {stickerId === 'sticker-06' && (
        <>
          <path d="M36 35V58" stroke={bark} strokeWidth="3.2" strokeLinecap="round" />
          <path d="M36 34L22 20L36 16Z" fill={coral} />
          <path d="M36 34L22 20L27 34Z" fill={gold} opacity="0.85" />
          <path d="M36 34L50 20L56 34Z" fill={gold} />
          <path d="M36 34L50 20L36 25Z" fill={sky} opacity="0.8" />
          <path d="M36 34L50 48L36 52Z" fill={sky} />
          <path d="M36 34L50 48L45 34Z" fill={mint} opacity="0.85" />
          <path d="M36 34L22 48L16 34Z" fill={emerald} />
          <circle cx="36" cy="34" r="4" fill={cream} stroke={goldDeep} strokeWidth="1.8" />
        </>
      )}
      {stickerId === 'sticker-07' && (
        <>
          <circle cx="36" cy="37" r="20" fill={gold} opacity="0.22" />
          <path d="M47 49C54 48 56 41 51 38" stroke={goldDeep} strokeWidth="3.2" strokeLinecap="round" />
          <path d="M23 32L25 19L33 26.5H39L47 19L49 32C51.5 36.5 50.5 48.5 36 50.5C21.5 48.5 20.5 36.5 23 32Z" fill={gold} stroke={goldDeep} strokeWidth="1.6" />
          <path d="M26.5 23L28 28L31 26.5Z" fill={coral} />
          <path d="M45.5 23L44 28L41 26.5Z" fill={coral} />
          <path d="M34 27V31M36 26.5V31.5M38 27V31" stroke={bark} strokeWidth="1.5" strokeLinecap="round" />
          <circle cx="30.5" cy="37" r="2.1" fill={ink} />
          <circle cx="41.5" cy="37" r="2.1" fill={ink} />
          <path d="M33.5 42Q36 44.5 38.5 42" stroke={coral} strokeWidth="2.1" strokeLinecap="round" />
          <path d="M19 39H25M19 42.5H25M47 39H53M47 42.5H53" stroke={bark} strokeWidth="1.3" strokeLinecap="round" />
        </>
      )}
      {stickerId === 'sticker-08' && (
        <>
          <path d="M36 57V39" stroke={emerald} strokeWidth="3.5" strokeLinecap="round" />
          <path d="M36 50C28 49 26 43 32 42C35 42 36 46 36 50Z" fill={emerald} />
          <path d="M36 48C44 47 46 41 40 40C37 40 36 44 36 48Z" fill={mint} />
          <circle cx="36" cy="16" r="4.5" fill={gold} />
          <circle cx="45" cy="19.5" r="4.5" fill={gold} />
          <circle cx="49" cy="28.5" r="4.5" fill={gold} />
          <circle cx="45" cy="37.5" r="4.5" fill={gold} />
          <circle cx="36" cy="41" r="4.5" fill={gold} />
          <circle cx="27" cy="37.5" r="4.5" fill={gold} />
          <circle cx="23" cy="28.5" r="4.5" fill={gold} />
          <circle cx="27" cy="19.5" r="4.5" fill={gold} />
          <circle cx="36" cy="28.5" r="8.2" fill={bark} stroke={coral} strokeWidth="2" />
          <circle cx="33.5" cy="26.5" r="1.1" fill={gold} />
          <circle cx="38.5" cy="26.5" r="1.1" fill={gold} />
          <circle cx="36" cy="30.5" r="1.1" fill={gold} />
        </>
      )}
      {stickerId === 'sticker-09' && (
        <>
          <path d="M36 16V42" stroke={bark} strokeWidth="2.2" strokeLinecap="round" />
          <path d="M36 16L44 19L36 22V16Z" fill={coral} />
          <path d="M35 19V41H21L35 19Z" fill={sky} />
          <path d="M37.5 23V41H50L37.5 23Z" fill={gold} />
          <path d="M18 42.5H54L48 50.5H24L18 42.5Z" fill={emerald} />
          <path d="M15 53.5Q22 50 29 53.5T43 53.5T57 53.5" stroke={sky} strokeWidth="2.6" strokeLinecap="round" />
        </>
      )}
      {stickerId === 'sticker-10' && (
        <>
          <circle cx="36" cy="35" r="18" fill={skySoft} opacity="0.55" />
          <path
            d="M42 17C30.5 19 24 30.5 27.5 41.5C30.8 51 41.5 55.2 50.5 50.5C40.5 50.5 33.5 41.8 35.8 30.5C37 24 39.8 19.5 42 17Z"
            fill={gold}
            stroke={goldDeep}
            strokeWidth="1.6"
          />
          <path d="M49 21L50.5 24.5L54 26L50.5 27.5L49 31L47.5 27.5L44 26L47.5 24.5Z" fill={coral} />
          <circle cx="54" cy="37" r="2.1" fill={sky} />
          <circle cx="23" cy="25" r="1.8" fill={goldDeep} />
          <path d="M19 49H35C37.5 49 39 47.3 39 45.2C39 43.2 37.4 41.8 35.2 41.8C34.2 39.5 31.8 38 29 38C26.2 38 23.9 39.5 23 41.8C20.5 42 19 43.6 19 45.6C19 47.5 19 49 19 49Z" fill={cream} stroke={sky} strokeWidth="1.4" />
        </>
      )}
      {stickerId === 'sticker-11' && (
        <>
          <ellipse cx="36" cy="29" rx="14.5" ry="16" fill={coral} />
          <ellipse cx="36" cy="29" rx="8.5" ry="16" fill={gold} />
          <ellipse cx="36" cy="29" rx="3.2" ry="16" fill={sky} />
          <path d="M22 29H50" stroke={cream} strokeWidth="2.2" />
          <path d="M30.5 44L32.5 49.5M41.5 44L39.5 49.5" stroke={bark} strokeWidth="1.8" strokeLinecap="round" />
          <rect x="30.5" y="49.5" width="11" height="7.5" rx="2.2" fill={bark} stroke={goldDeep} strokeWidth="1.3" />
        </>
      )}
      {stickerId === 'sticker-12' && (
        <>
          <path d="M20 55C26 51 46 51 52 55H20Z" fill={mint} />
          <rect x="32.5" y="38" width="7" height="16" rx="2.5" fill={bark} />
          <circle cx="26" cy="33" r="9.5" fill={emerald} />
          <circle cx="46" cy="33" r="9.5" fill={emerald} />
          <circle cx="36" cy="25.5" r="12.5" fill={mint} />
          <circle cx="30" cy="24" r="2.4" fill={gold} />
          <circle cx="42" cy="26" r="2.4" fill={coral} />
          <circle cx="36" cy="32" r="2.2" fill={gold} />
          <path d="M47 19C50 17 53 19 51 22C49 23 47 21 47 19Z" fill={sky} />
        </>
      )}
    </svg>
  );
}

export function StickerAlbumSection({
  unlockedIds = [],
  totalSessions = 0,
}: {
  unlockedIds?: string[];
  totalSessions?: number;
}) {
  const [albumFilter, setAlbumFilter] = useState<'all' | 'unlocked' | 'locked'>('all');
  const unlockedSet = useMemo(() => {
    const set = new Set(unlockedIds);
    for (const item of WEB_STICKER_CATALOG) {
      if (totalSessions >= item.unlockSessionCount) {
        set.add(item.id);
      }
    }
    return set;
  }, [unlockedIds, totalSessions]);

  const defaultSpotlightId = useMemo(() => {
    let latestUnlocked: string | null = null;
    for (const item of WEB_STICKER_CATALOG) {
      if (unlockedSet.has(item.id)) {
        latestUnlocked = item.id;
      }
    }
    return latestUnlocked ?? WEB_STICKER_CATALOG[0]!.id;
  }, [unlockedSet]);

  const [selectedStickerId, setSelectedStickerId] = useState<string | null>(null);
  const activeStickerId = selectedStickerId ?? defaultSpotlightId;
  const activeSpotlightIndex = Math.max(
    0,
    WEB_STICKER_CATALOG.findIndex(item => item.id === activeStickerId),
  );
  const activeSpotlightItem =
    WEB_STICKER_CATALOG[activeSpotlightIndex] ?? WEB_STICKER_CATALOG[0]!;
  const activeSpotlightUnlocked = unlockedSet.has(activeSpotlightItem.id);

  const visibleStickers = useMemo(() => {
    if (albumFilter === 'unlocked') {
      return WEB_STICKER_CATALOG.filter(item => unlockedSet.has(item.id));
    }
    if (albumFilter === 'locked') {
      return WEB_STICKER_CATALOG.filter(item => !unlockedSet.has(item.id));
    }
    return WEB_STICKER_CATALOG;
  }, [albumFilter, unlockedSet]);

  const handleSelectSticker = useCallback(
    (stickerId: string, index: number, isUnlocked: boolean) => {
      setSelectedStickerId(stickerId);
      playStickerPentatonicChime(index, isUnlocked);
    },
    [],
  );

  return (
    <section
      className="panel child-sticker-book-panel"
      aria-label="Bộ sưu tập nhãn dán nỗ lực"
      data-testid="child.album.section"
    >
      <div className="panel-header-row">
        <div>
          <h2>Bộ sưu tập nhãn dán nỗ lực</h2>
          <p className="muted">
            Chạm từng nhãn dán để nghe chuông nhạc và đọc câu vè tuổi thơ · Mở hình mới sau mỗi
            buổi tập cùng người lớn!
          </p>
        </div>
        <div className="album-filter-pills" role="group" aria-label="Lọc bộ sưu tập nhãn dán">
          <button
            type="button"
            className={
              albumFilter === 'all' ? 'chip-btn album-expand-btn active' : 'chip-btn album-expand-btn'
            }
            aria-pressed={albumFilter === 'all'}
            onClick={() => setAlbumFilter('all')}
            data-testid="child.album.filter-all"
          >
            Tất cả ({WEB_STICKER_CATALOG.length})
          </button>
          <button
            type="button"
            className={
              albumFilter === 'unlocked'
                ? 'chip-btn album-expand-btn active'
                : 'chip-btn album-expand-btn'
            }
            aria-pressed={albumFilter === 'unlocked'}
            onClick={() => setAlbumFilter('unlocked')}
            data-testid="child.album.filter-unlocked"
          >
            Đã mở ({unlockedSet.size})
          </button>
          <button
            type="button"
            className={
              albumFilter === 'locked'
                ? 'chip-btn album-expand-btn active'
                : 'chip-btn album-expand-btn'
            }
            aria-pressed={albumFilter === 'locked'}
            onClick={() => setAlbumFilter('locked')}
            data-testid="child.album.filter-locked"
          >
            Sắp mở ({WEB_STICKER_CATALOG.length - unlockedSet.size})
          </button>
        </div>
      </div>

      <div className="sticker-spotlight-bar" data-testid="child.album.spotlight" aria-live="polite">
        <span className="sticker-spotlight-icon" aria-hidden="true">
          <StickerBadgeVector
            stickerId={activeSpotlightItem.id}
            unlocked={activeSpotlightUnlocked}
            size={40}
          />
        </span>
        <span className="sticker-spotlight-copy">
          <strong>{activeSpotlightItem.title}:</strong>{' '}
          <span>
            {STICKER_SPOTLIGHT_RHYMES[activeSpotlightItem.id] ?? activeSpotlightItem.subtitle}
          </span>
        </span>
        <span className="sticker-spotlight-meta">
          {activeSpotlightUnlocked
            ? 'Đã sưu tầm'
            : `Mở ở phiên thứ ${activeSpotlightItem.unlockSessionCount}`}
        </span>
        <button
          type="button"
          className="secondary btn-sm"
          data-testid="child.album.spotlight-chime"
          onClick={() =>
            playStickerPentatonicChime(activeSpotlightIndex, activeSpotlightUnlocked)
          }
        >
          <PopIcon name="music" size={15} />
          <span>Nghe chuông</span>
        </button>
      </div>

      {visibleStickers.length === 0 ? (
        <p className="muted sticker-filter-empty">
          {albumFilter === 'unlocked'
            ? 'Hoàn thành phiên luyện đầu tiên cùng người lớn để mở nhãn dán đầu tiên nhé!'
            : 'Tuyệt vời! Bé đã sưu tầm trọn vẹn cả 12 nhãn dán tuổi thơ.'}
        </p>
      ) : (
        <div className="sticker-grid">
          {visibleStickers.map((sticker, idx) => {
            const unlocked = unlockedSet.has(sticker.id);
            const isSelected = sticker.id === activeSpotlightItem.id;
            const tiltDeg = getStickerTiltDeg(sticker.id);
            return (
              <div
                key={sticker.id}
                role="button"
                tabIndex={0}
                aria-pressed={isSelected}
                data-testid={`child.album.sticker.${sticker.id}`}
                className={
                  unlocked
                    ? isSelected
                      ? 'sticker-card unlocked sticker-active'
                      : 'sticker-card unlocked'
                    : isSelected
                      ? 'sticker-card locked sticker-active'
                      : 'sticker-card locked'
                }
                style={{ '--sticker-tilt': `${tiltDeg}deg` } as React.CSSProperties}
                onClick={() => handleSelectSticker(sticker.id, idx, unlocked)}
                onKeyDown={event => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    handleSelectSticker(sticker.id, idx, unlocked);
                  }
                }}
              >
                <StickerBadgeVector stickerId={sticker.id} unlocked={unlocked} />
                <strong className="sticker-card-title">{sticker.title}</strong>
                <span className="sticker-unlock-pill">
                  {unlocked ? (
                    <>
                      <PopIcon name="sparkles" size={14} /> Đã mở
                    </>
                  ) : (
                    `Phiên thứ ${sticker.unlockSessionCount}`
                  )}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export interface DailyActivityPoint {
  date: string;
  observedAttempts: number;
  eligibleObservations: number;
  matchedObservations?: number;
  sessions?: number;
}

export function ActivityHeatmap({
  daily = [],
}: {
  daily: DailyActivityPoint[];
}) {
  const cells = daily.slice(-14);
  const totalObserved = cells.reduce((sum, d) => sum + d.observedAttempts, 0);
  const totalEligible = cells.reduce((sum, d) => sum + d.eligibleObservations, 0);
  const maxCount = Math.max(
    1,
    ...cells.map(d => d.sessions ?? d.observedAttempts),
  );

  return (
    <div className="heatmap-grid" data-testid="guardian.dashboard.heatmap">
      <div className="heatmap-header">
        <div>
          <strong>Nhịp độ hoạt động 14 ngày gần nhất</strong>
          <small>
            Tổng số quan sát hợp lệ: {totalEligible}/{totalObserved} lượt ghi nhận (chỉ đếm tần suất luyện tập)
          </small>
        </div>
        <div className="heatmap-legend" aria-hidden="true">
          <span>Ít</span>
          <span className="heatmap-legend-dot heatmap-lvl-0" />
          <span className="heatmap-legend-dot heatmap-lvl-1" />
          <span className="heatmap-legend-dot heatmap-lvl-2" />
          <span className="heatmap-legend-dot heatmap-lvl-3" />
          <span>Đều đặn</span>
        </div>
      </div>
      <svg
        className="heatmap-svg"
        height="86"
        viewBox="0 0 560 86"
        role="img"
        aria-label={`Biểu đồ lịch và cột tần suất luyện tập 14 ngày: ${totalEligible} trên ${totalObserved} lượt ghi nhận`}
      >
        {cells.map((day, idx) => {
          const count = day.sessions ?? day.observedAttempts;
          const levelClass =
            count === 0
              ? 'heatmap-lvl-0'
              : count === 1
                ? 'heatmap-lvl-1'
                : count <= 3
                  ? 'heatmap-lvl-2'
                  : 'heatmap-lvl-3';
          const barHeight = count === 0 ? 4 : Math.max(10, Math.round((count / maxCount) * 38));
          const x = idx * 39 + 10;
          const barY = 46 - barHeight;
          return (
            <g key={day.date || idx}>
              <rect x={x + 4} y={barY} width={18} height={barHeight} rx={4} className={levelClass}>
                <title>{`${day.date}: ${day.observedAttempts} lượt luyện (${day.eligibleObservations} quan sát hợp lệ)`}</title>
              </rect>
              <rect x={x} y={54} width={26} height={24} rx={6} className={levelClass}>
                <title>{`${day.date}: ${day.observedAttempts} lượt luyện (${day.eligibleObservations} quan sát hợp lệ)`}</title>
              </rect>
            </g>
          );
        })}
      </svg>
      {cells.length > 0 && (
        <details className="heatmap-table-details">
          <summary>Xem dạng bảng chi tiết 14 ngày</summary>
          <div className="admin-table-wrap mt-10">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Ngày</th>
                  <th>Lượt ghi nhận</th>
                  <th>Quan sát hợp lệ</th>
                </tr>
              </thead>
              <tbody>
                {cells.map(day => (
                  <tr key={day.date}>
                    <td>{day.date}</td>
                    <td>{day.observedAttempts} lượt</td>
                    <td>{day.eligibleObservations} lượt</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  );
}

export function WeeklySummaryBox({
  summaryText,
  ruleVersion: _ruleVersion,
  aiGenerated = false,
  onRequestAiSummary,
  aiBusy = false,
  aiMetaLabel,
  aiError,
}: {
  summaryText: string;
  ruleVersion: string;
  aiGenerated?: boolean;
  onRequestAiSummary?: () => void;
  aiBusy?: boolean;
  aiMetaLabel?: string;
  aiError?: string;
}) {
  return (
    <section className="schedule-card" data-testid="guardian.report.weekly-summary">
      <div className="weekly-summary-header">
        <strong>Tóm tắt tuần cho người giám hộ</strong>
        <span className="status">
          {aiGenerated ? 'Bản gợi ý tham khảo · Có thể chưa chính xác' : 'Tóm tắt tự động · Tổng hợp nhật ký luyện tập'}
        </span>
      </div>
      <p className="weekly-summary-body" aria-live="polite">
        {summaryText}
      </p>
      {onRequestAiSummary && (
        <div className="weekly-summary-actions">
          <button
            type="button"
            className="secondary"
            disabled={aiBusy}
            aria-busy={Boolean(aiBusy)}
            onClick={onRequestAiSummary}
            data-testid="guardian.report.ai-summary-btn"
          >
            {aiBusy ? 'Đang tạo tóm tắt…' : 'Viết lời nhận xét gợi ý cho tuần này'}
          </button>
          {aiMetaLabel && (
            <span className="status" data-testid="guardian.report.ai-summary-meta">
              {aiMetaLabel}
            </span>
          )}
        </div>
      )}
      {aiError && (
        <p className="error" role="alert" data-testid="guardian.report.ai-summary-error">
          {aiError}
        </p>
      )}
      <small>
        {aiGenerated ? 'Do AI tạo · Có thể chưa chính xác · ' : ''}
        Số liệu chỉ phản ánh quan sát luyện tập tại nhà, không thay thế đánh giá chuyên môn.
      </small>
    </section>
  );
}

const WEB_VIETNAMESE_LEADING_CLASSIFIERS = new Set([
  'con',
  'quả',
  'trái',
  'cái',
  'chiếc',
  'bông',
  'ngôi',
  'cốc',
  'ly',
  'ổ',
  'chú',
  'bạn',
  'củ',
  'tờ',
  'quyển',
  'cuốn',
  'đôi',
]);

function extractWebChoiceCoreTokens(phrase: string): string[] {
  const tokens = phrase
    .normalize('NFC')
    .toLocaleLowerCase('vi-VN')
    .split(/[^\p{L}\p{N}\p{M}]+/u)
    .filter(Boolean);
  if (tokens.length > 1 && WEB_VIETNAMESE_LEADING_CLASSIFIERS.has(tokens[0]!)) {
    return tokens.slice(1);
  }
  return tokens;
}

function sharesWebChoiceCoreTokens(left: string, right: string): boolean {
  const leftTokens = extractWebChoiceCoreTokens(left);
  const rightSet = new Set(extractWebChoiceCoreTokens(right));
  return leftTokens.some(token => rightSet.has(token));
}

export function buildWebChoiceSpeakOptions(input: {
  id?: string;
  targetText?: string;
  acceptedAnswers?: readonly string[];
}): string[] {
  const primary = (input.targetText ?? '').trim();
  const dedupedAccepted: string[] = [];
  const seenNormalized = new Set<string>();
  for (const rawAnswer of input.acceptedAnswers ?? []) {
    const candidate = rawAnswer.trim();
    if (!candidate) continue;
    const norm = candidate.normalize('NFC').toLocaleLowerCase('vi-VN');
    if (seenNormalized.has(norm)) continue;
    seenNormalized.add(norm);
    dedupedAccepted.push(candidate);
  }

  if (!primary) {
    return dedupedAccepted.length >= 2 ? dedupedAccepted.slice(0, 3) : [];
  }
  if (dedupedAccepted.length < 2) {
    return [primary];
  }

  const distinctGroups = new Map<string, string>();
  for (const candidate of dedupedAccepted) {
    if (sharesWebChoiceCoreTokens(candidate, primary)) continue;
    const coreKey = extractWebChoiceCoreTokens(candidate).join(' ');
    if (!coreKey) continue;
    const existing = distinctGroups.get(coreKey);
    if (!existing || candidate.length > existing.length) {
      distinctGroups.set(coreKey, candidate);
    }
  }

  const seedSource = input.id ?? primary;
  const hashChar = seedSource.charCodeAt(seedSource.length - 1) || 0;
  const extraOptions = Array.from(distinctGroups.values()).slice(0, 2);
  if (extraOptions.length > 0) {
    const combined = [primary, ...extraOptions];
    if (combined.length === 2 && hashChar % 2 !== 0) {
      return [combined[1]!, combined[0]!];
    }
    return combined;
  }

  return [primary];
}

export function ChildPracticeGuardNotice({
  interactionMode,
  targetText,
  exerciseId,
  acceptedAnswers,
  ageBand,
  hasPromptImage = false,
  selectedChoiceOption = null,
  onSelectChoiceOption,
}: {
  interactionMode: 'PICTURE_NAMING' | 'LISTEN_REPEAT' | 'CHOICE_SPEAK' | string;
  targetText?: string;
  exerciseId?: string;
  acceptedAnswers?: readonly string[];
  ageBand?: string;
  hasPromptImage?: boolean;
  selectedChoiceOption?: string | null;
  onSelectChoiceOption?: (option: string) => void;
}) {
  const hideTarget = shouldHideTargetTextInChildMode(interactionMode);

  if (hideTarget) {
    return (
      <div data-testid="child.practice.picture-naming-prompt">
        <p className="child-guard-prompt">Đây là gì nhỉ? Mình nhìn hình và gọi tên nhé!</p>
      </div>
    );
  }

  if (interactionMode === 'CHOICE_SPEAK') {
    const options = buildWebChoiceSpeakOptions({
      id: exerciseId,
      targetText,
      acceptedAnswers,
    });
    const hideStandaloneTextForPreLiterate =
      ageBand === '4-6' && Boolean(hasPromptImage);
    return (
      <div data-testid="child.practice.choice-speak-prompt">
        <p className="child-guard-prompt">Mình chọn một từ yêu thích rồi nói to nhé!</p>
        {options.length >= 2 && (
          <div
            className="actions center-actions"
            role="group"
            aria-label="Các từ gợi ý để bé chọn nói"
            data-testid="child.practice.choice-options"
          >
            {options.map((option, idx) => {
              const isSelected = selectedChoiceOption === option;
              return (
                <button
                  key={option}
                  type="button"
                  className={isSelected ? 'chip-btn choice-speak-card active' : 'chip-btn choice-speak-card'}
                  aria-pressed={isSelected}
                  data-testid={`child.practice.choice-option-${idx}`}
                  onClick={() => onSelectChoiceOption?.(option)}
                >
                  <PopIcon name="volume" size={18} />
                  <span>{option}</span>
                  {isSelected && (
                    <span className="choice-speak-check" aria-hidden="true">
                      <PopIcon name="check" size={15} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
        {targetText && !hideStandaloneTextForPreLiterate && (
          <p className="child-guard-target" data-testid="child.practice.target-text">
            {selectedChoiceOption ?? targetText}
          </p>
        )}
      </div>
    );
  }

  return (
    <div data-testid="child.practice.listen-repeat-prompt">
      <p className="child-guard-prompt">Mình nghe mẫu rồi nhắc lại nhé!</p>
      {targetText && (
        <p className="child-guard-target" data-testid="child.practice.target-text">
          {targetText}
        </p>
      )}
    </div>
  );
}

export interface PasswordStrengthEvaluation {
  level: 'weak' | 'medium' | 'strong';
  label: string;
  minLength12: boolean;
  hasLetterAndNumber: boolean;
  hasUpperOrSymbol: boolean;
}

export function evaluatePasswordStrength(password: string): PasswordStrengthEvaluation {
  const minLength12 = password.length >= 12;
  const hasLetterAndNumber = /[A-Za-zÀ-ỹ]/.test(password) && /\d/.test(password);
  const hasUpperOrSymbol = /[A-Z]/.test(password) || /[^A-Za-z0-9\s]/.test(password);
  const passed = [minLength12, hasLetterAndNumber, hasUpperOrSymbol].filter(Boolean).length;
  if (!minLength12 || passed <= 1) {
    return { level: 'weak', label: 'Cần thêm ký tự (tối thiểu 12 ký tự)', minLength12, hasLetterAndNumber, hasUpperOrSymbol };
  }
  if (passed === 2) {
    return { level: 'medium', label: 'Trung bình (đủ chuẩn bảo mật cơ bản)', minLength12, hasLetterAndNumber, hasUpperOrSymbol };
  }
  return { level: 'strong', label: 'Mạnh (khuyến nghị)', minLength12, hasLetterAndNumber, hasUpperOrSymbol };
}

export function PasswordStrengthMeter({ password }: { password: string }) {
  const info = evaluatePasswordStrength(password);

  return (
    <div data-testid="auth.password-strength" className="password-strength-box">
      <div className="password-strength-head">
        <span>Độ mạnh mật khẩu:</span>
        <strong className={`password-strength-label ${info.level}`}>{info.label}</strong>
      </div>
      <ul className="password-strength-list">
        <li data-testid="auth.password-check.length">
          {info.minLength12 ? 'Đã đạt:' : 'Cần:'} Tối thiểu 12 ký tự
        </li>
        <li data-testid="auth.password-check.alnum">
          {info.hasLetterAndNumber ? 'Đã đạt:' : 'Gợi ý:'} Kết hợp chữ cái và chữ số
        </li>
        <li data-testid="auth.password-check.symbol">
          {info.hasUpperOrSymbol ? 'Đã đạt:' : 'Gợi ý:'} Có chữ hoa hoặc ký tự đặc biệt
        </li>
      </ul>
    </div>
  );
}

export function OtpCodeInput({
  value,
  onChange,
  onSubmit,
  onResend,
  onCancel,
  expiresInSeconds = 300,
  resendCooldownSeconds = 60,
  disabled = false,
  recipientMasked,
  autoSubmit = true,
}: {
  value: string;
  onChange: (code: string) => void;
  onSubmit: (code: string) => void;
  onResend?: () => Promise<boolean | void> | boolean | void;
  onCancel?: () => void;
  expiresInSeconds?: number;
  resendCooldownSeconds?: number;
  disabled?: boolean;
  recipientMasked?: string;
  autoSubmit?: boolean;
}) {
  const [ttlLeft, setTtlLeft] = useState(expiresInSeconds);
  const [cooldownLeft, setCooldownLeft] = useState(resendCooldownSeconds);
  const [resending, setResending] = useState(false);
  const boxRefs = useRef<Array<HTMLInputElement | null>>([]);
  const ttlDeadlineRef = useRef<number>(Date.now() + expiresInSeconds * 1000);
  const cooldownDeadlineRef = useRef<number>(Date.now() + resendCooldownSeconds * 1000);

  useEffect(() => {
    ttlDeadlineRef.current = Date.now() + expiresInSeconds * 1000;
    setTtlLeft(expiresInSeconds);
  }, [expiresInSeconds]);

  useEffect(() => {
    cooldownDeadlineRef.current = Date.now() + resendCooldownSeconds * 1000;
    setCooldownLeft(resendCooldownSeconds);
  }, [resendCooldownSeconds]);

  useEffect(() => {
    const syncRemaining = () => {
      const now = Date.now();
      setTtlLeft(Math.max(0, Math.ceil((ttlDeadlineRef.current - now) / 1000)));
      setCooldownLeft(Math.max(0, Math.ceil((cooldownDeadlineRef.current - now) / 1000)));
    };
    const interval = setInterval(syncRemaining, 1000);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', syncRemaining);
    }
    return () => {
      clearInterval(interval);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', syncRemaining);
      }
    };
  }, []);

  const digits = Array.from({ length: 6 }, (_, idx) => value[idx] ?? '');

  function updateDigit(idx: number, raw: string) {
    const clean = raw.replace(/\D/g, '');
    if (!clean) {
      const next = [...digits];
      next[idx] = '';
      onChange(next.join(''));
      return;
    }
    if (clean.length > 1) {
      const pasted = clean.slice(0, 6);
      onChange(pasted);
      const focusIdx = Math.min(5, pasted.length - 1);
      boxRefs.current[focusIdx]?.focus();
      if (pasted.length === 6 && autoSubmit) {
        onSubmit(pasted);
      }
      return;
    }
    const next = [...digits];
    next[idx] = clean;
    const joined = next.join('');
    onChange(joined);
    if (idx < 5) {
      boxRefs.current[idx + 1]?.focus();
    }
    if (joined.length === 6 && !next.includes('') && autoSubmit) {
      onSubmit(joined);
    }
  }

  function handleKeyDown(idx: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Backspace' && !digits[idx] && idx > 0) {
      boxRefs.current[idx - 1]?.focus();
    } else if (e.key === 'ArrowLeft' && idx > 0) {
      e.preventDefault();
      boxRefs.current[idx - 1]?.focus();
    } else if (e.key === 'ArrowRight' && idx < 5) {
      e.preventDefault();
      boxRefs.current[idx + 1]?.focus();
    } else if (e.key === 'Enter') {
      const cleaned = value.replace(/\D/g, '').slice(0, 6);
      if (cleaned.length === 6 && !disabled && ttlLeft > 0) {
        e.preventDefault();
        onSubmit(cleaned);
      }
    }
  }

  function handlePaste(e: React.ClipboardEvent<HTMLInputElement>) {
    const text = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (text.length > 0) {
      e.preventDefault();
      onChange(text);
      const focusIdx = Math.min(5, text.length - 1);
      boxRefs.current[focusIdx]?.focus();
      if (text.length === 6 && autoSubmit) {
        onSubmit(text);
      }
    }
  }

  const minutes = Math.floor(ttlLeft / 60);
  const seconds = ttlLeft % 60;
  const formattedTtl = `${minutes}:${String(seconds).padStart(2, '0')}`;

  return (
    <div data-testid="auth.otp.container" className="otp-container">
      {recipientMasked && (
        <p className="muted" data-testid="auth.otp.recipient">
          Mã xác thực 6 chữ số đã được gửi tới <strong>{recipientMasked}</strong>.
        </p>
      )}
      <div className="otp-digit-grid" role="group" aria-label="6 ô nhập mã xác thực OTP">
        {digits.map((digit, idx) => (
          <input
            key={idx}
            ref={el => {
              boxRefs.current[idx] = el;
            }}
            type="text"
            inputMode="numeric"
            autoComplete={idx === 0 ? 'one-time-code' : 'off'}
            maxLength={6}
            disabled={disabled || ttlLeft === 0}
            value={digit}
            aria-label={`Chữ số OTP thứ ${idx + 1}`}
            data-testid={`auth.otp.box.${idx}`}
            className="otp-digit-input"
            onChange={e => updateDigit(idx, e.target.value)}
            onKeyDown={e => handleKeyDown(idx, e)}
            onPaste={handlePaste}
          />
        ))}
      </div>
      <p className="muted otp-countdown" data-testid="auth.otp.countdown">
        {ttlLeft > 0 ? `Mã có hiệu lực trong ${formattedTtl}` : 'Mã xác thực đã hết hạn. Vui lòng yêu cầu gửi lại mã mới.'}
      </p>
      <div className="actions center-actions mt-10">
        <button
          type="button"
          data-testid="auth.otp.verify"
          disabled={disabled || value.replace(/\D/g, '').length !== 6 || ttlLeft === 0}
          onClick={() => onSubmit(value.replace(/\D/g, '').slice(0, 6))}
        >
          Xác nhận mã OTP
        </button>
        {onResend && (
          <button
            type="button"
            className="secondary"
            data-testid="auth.otp.resend"
            disabled={disabled || resending || cooldownLeft > 0}
            onClick={async () => {
              if (resending) return;
              setResending(true);
              try {
                const outcome = await onResend();
                if (outcome !== false) {
                  const now = Date.now();
                  const nextCooldown = resendCooldownSeconds > 0 ? resendCooldownSeconds : 60;
                  cooldownDeadlineRef.current = now + nextCooldown * 1000;
                  ttlDeadlineRef.current = now + expiresInSeconds * 1000;
                  setCooldownLeft(nextCooldown);
                  setTtlLeft(expiresInSeconds);
                }
              } catch {
                // Network failure surfaced by caller; do not lock user out with cooldown
              } finally {
                setResending(false);
              }
            }}
          >
            {cooldownLeft > 0 ? `Gửi lại mã (${cooldownLeft}s)` : 'Gửi lại mã OTP'}
          </button>
        )}
        {onCancel && (
          <button
            type="button"
            className="secondary"
            data-testid="auth.otp.cancel"
            disabled={disabled}
            onClick={onCancel}
          >
            Đổi email / Quay lại
          </button>
        )}
      </div>
    </div>
  );
}
