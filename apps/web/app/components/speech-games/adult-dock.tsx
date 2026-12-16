'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ADULT_HOLD_MS, type AdultGameDecisionValue } from '@speakup/contracts';
import { PopIcon, type PopIconName } from '../../_ui/icons';

interface HoldButtonProps {
  label: string;
  sublabel: string;
  testId: string;
  variantClass: string;
  icon?: PopIconName;
  disabled?: boolean;
  onHoldComplete: (holdDurationMs: number) => void;
}

export function AdultHoldButton({
  label,
  sublabel,
  testId,
  variantClass,
  icon,
  disabled,
  onHoldComplete,
}: HoldButtonProps) {
  const [isHolding, setIsHolding] = useState(false);
  const progressElRef = useRef<HTMLSpanElement | null>(null);
  const startMsRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const completedRef = useRef(false);

  const clearHold = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    startMsRef.current = null;
    if (progressElRef.current) {
      progressElRef.current.style.transform = 'scaleX(0)';
    }
    setIsHolding(false);
  }, []);

  useEffect(() => () => clearHold(), [clearHold]);

  const beginHold = () => {
    if (disabled) return;
    clearHold();
    completedRef.current = false;
    const start = Date.now();
    startMsRef.current = start;
    setIsHolding(true);
    timerRef.current = setInterval(() => {
      if (!startMsRef.current) return;
      const elapsed = Date.now() - startMsRef.current;
      const ratio = Math.min(1, elapsed / ADULT_HOLD_MS);
      if (progressElRef.current) {
        progressElRef.current.style.transform = `scaleX(${ratio.toFixed(3)})`;
      }
      if (elapsed >= ADULT_HOLD_MS && !completedRef.current) {
        completedRef.current = true;
        clearHold();
        onHoldComplete(elapsed);
      }
    }, 30);
  };

  const endHold = () => {
    if (!startMsRef.current || completedRef.current) {
      clearHold();
      return;
    }
    const elapsed = Date.now() - startMsRef.current;
    clearHold();
    if (elapsed >= ADULT_HOLD_MS) {
      onHoldComplete(elapsed);
    }
  };

  return (
    <button
      type="button"
      data-testid={testId}
      disabled={disabled}
      className={`sg-hold-btn ${variantClass}`}
      onPointerDown={beginHold}
      onPointerUp={endHold}
      onPointerLeave={clearHold}
      onPointerCancel={clearHold}
      onBlur={clearHold}
      onKeyDown={e => {
        if ((e.key === 'Enter' || e.key === ' ') && !isHolding && !disabled) {
          e.preventDefault();
          beginHold();
        }
      }}
      onKeyUp={e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          endHold();
        }
      }}
    >
      {isHolding && (
        <span
          ref={progressElRef}
          aria-hidden="true"
          className="sg-hold-progress"
          style={{ transform: 'scaleX(0)' }}
        />
      )}
      <span className="sg-hold-btn-main">
        {icon ? <PopIcon name={icon} size={18} /> : null}
        <span>{label}</span>
      </span>
      <small>{sublabel}</small>
    </button>
  );
}

export function AdultConfirmDock({
  allowCloseOption,
  disabled,
  targetHint,
  hasUndo,
  undoRemainingMs,
  onDecision,
  onUndo,
}: {
  allowCloseOption: boolean;
  disabled?: boolean;
  targetHint?: string;
  hasUndo: boolean;
  undoRemainingMs: number;
  onDecision: (decision: AdultGameDecisionValue, holdDurationMs: number) => void;
  onUndo: () => void;
}) {
  return (
    <div data-testid="adult-confirm-dock" className="sg-adult-dock">
      <div className="sg-adult-dock-label">
        <PopIcon name="shield" size={15} />
        <span>
          Người lớn đồng hành: Giữ nút 0,6 giây để xác nhận lượt đọc của bé
          {targetHint ? ` · Từ mục tiêu: “${targetHint}”` : ''}
        </span>
      </div>
      <div className="sg-adult-dock-buttons">
        <AdultHoldButton
          label="Đạt"
          sublabel="Giữ 0,6 giây · Bắn tia sáng"
          testId="adult-btn-EXACT"
          variantClass="sg-hold-btn-exact"
          icon="star"
          disabled={disabled}
          onHoldComplete={ms => onDecision('EXACT', ms)}
        />
        {allowCloseOption && (
          <AdultHoldButton
            label="Gần đạt"
            sublabel="Giữ 0,6 giây · Khích lệ"
            testId="adult-btn-CLOSE"
            variantClass="sg-hold-btn-close"
            icon="sparkles"
            disabled={disabled}
            onHoldComplete={ms => onDecision('CLOSE', ms)}
          />
        )}
        <AdultHoldButton
          label="Nói lại nhé"
          sublabel="Giữ 0,6 giây · Nghe lại mẫu"
          testId="adult-btn-RETRY"
          variantClass="sg-hold-btn-retry"
          icon="refresh"
          disabled={disabled}
          onHoldComplete={ms => onDecision('RETRY', ms)}
        />
      </div>

      {hasUndo && undoRemainingMs > 0 && (
        <button
          type="button"
          data-testid="adult-btn-UNDO"
          className="sg-undo-btn"
          onClick={onUndo}
        >
          <PopIcon name="arrow-left" size={16} />
          <span>Hoàn tác lựa chọn vừa rồi ({Math.ceil(undoRemainingMs / 1000)} giây)</span>
        </button>
      )}
    </div>
  );
}
