'use client';

import React, { useEffect, useRef } from 'react';
import { PopIcon, type PopIconName } from './icons';

/**
 * Deterministic tilt angle within [-6deg, +6deg] from an ID string (`ADR 0016`).
 */
export function getStickerTiltDeg(seedKey: string): number {
  let hash = 0;
  for (let i = 0; i < seedKey.length; i += 1) {
    hash = (hash * 31 + seedKey.charCodeAt(i)) | 0;
  }
  const steps = [-5.5, -4, -2.5, 2.5, 4, 5.5];
  return steps[Math.abs(hash) % steps.length] ?? 3;
}

export interface PopButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'child' | 'sun' | 'mint';
  size?: 'sm' | 'md' | 'lg' | 'child';
  icon?: PopIconName;
  loading?: boolean;
}

export function PopButton({
  variant = 'primary',
  size = 'md',
  icon,
  loading = false,
  className = '',
  children,
  disabled,
  ...rest
}: PopButtonProps) {
  return (
    <button
      type="button"
      className={`pop-btn pop-btn-${variant} pop-btn-${size} ${className}`}
      data-loading={loading ? 'true' : undefined}
      disabled={disabled || loading}
      {...rest}
    >
      {icon ? <PopIcon name={icon} size={size === 'child' ? 28 : size === 'lg' ? 22 : 18} /> : null}
      <span className="pop-btn-label">{children}</span>
    </button>
  );
}

export interface PopCardProps extends React.HTMLAttributes<HTMLDivElement> {
  tone?: 'white' | 'sun' | 'mint' | 'sky' | 'grape' | 'coral' | 'flat';
  as?: 'div' | 'section' | 'article';
}

export function PopCard({
  tone = 'white',
  as: Tag = 'div',
  className = '',
  children,
  ...rest
}: PopCardProps) {
  return (
    <Tag className={`pop-card pop-card-${tone} ${className}`} {...rest}>
      {children}
    </Tag>
  );
}

export interface StickerProps extends React.HTMLAttributes<HTMLSpanElement> {
  seedKey?: string;
  tiltId?: string;
  tiltDeg?: number;
  tone?: 'sun' | 'coral' | 'mint' | 'sky' | 'grape' | 'bubblegum' | 'white';
  icon?: PopIconName;
}

export function Sticker({
  seedKey,
  tiltId,
  tiltDeg,
  tone = 'sun',
  icon,
  className = '',
  style,
  children,
  ...rest
}: StickerProps) {
  const deg = tiltDeg ?? getStickerTiltDeg(seedKey ?? tiltId ?? 'speakup');
  return (
    <span
      className={['pop-sticker', `pop-sticker-${tone}`, className].filter(Boolean).join(' ')}
      style={
        {
          '--sticker-tilt': `${deg}deg`,
          transform: `rotate(${deg}deg)`,
          ...style,
        } as React.CSSProperties
      }
      {...rest}
    >
      {icon ? <PopIcon name={icon} size={16} /> : null}
      <span>{children}</span>
    </span>
  );
}

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  side?: 'right' | 'bottom';
  testId?: string;
  keepMounted?: boolean;
  children: React.ReactNode;
}

/**
 * Accessible slide-over Sheet with focus trap, Escape key, backdrop click, and focus restoration.
 */
export function Sheet({
  open,
  onClose,
  title,
  subtitle,
  side = 'right',
  testId = 'pop.sheet',
  keepMounted = false,
  children,
}: SheetProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;

    const focusTimer = window.setTimeout(() => {
      const panel = panelRef.current;
      if (!panel) return;
      const focusables = panel.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      focusables[0]?.focus();
    }, 30);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab' && panelRef.current) {
        const focusables = Array.from(
          panelRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        const activeEl = document.activeElement as HTMLElement | null;
        const insidePanel = Boolean(activeEl && panelRef.current.contains(activeEl));
        if (e.shiftKey) {
          if (!insidePanel || activeEl === first) {
            e.preventDefault();
            last.focus();
          }
        } else if (!insidePanel || activeEl === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleKeyDown);
      const prev = previousFocusRef.current;
      if (prev && typeof document !== 'undefined' && document.contains(prev)) {
        prev.focus?.();
      }
    };
  }, [open]);

  if (!open && !keepMounted) return null;

  return (
    <div
      className={`pop-sheet-backdrop ${open ? 'open' : 'closed'}`}
      data-testid={`${testId}.backdrop`}
      aria-hidden={!open}
      onClick={e => {
        if (e.target === e.currentTarget) onCloseRef.current();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal={open ? 'true' : undefined}
        aria-labelledby={`${testId}-title`}
        data-testid={testId}
        className={`pop-sheet-panel pop-sheet-${side} ${open ? 'open' : 'closed'}`}
      >
        <div className="pop-sheet-header">
          <div>
            <strong id={`${testId}-title`} className="pop-sheet-title">
              {title}
            </strong>
            {subtitle ? <p className="pop-sheet-subtitle">{subtitle}</p> : null}
          </div>
          <button
            type="button"
            className="pop-sheet-close-btn"
            data-testid={`${testId}.close`}
            aria-label="Đóng ngăn kéo"
            onClick={onClose}
          >
            <PopIcon name="close" size={20} />
          </button>
        </div>
        <div className="pop-sheet-body">{children}</div>
      </div>
    </div>
  );
}

/**
 * Helper to invoke View Transitions API safely with fallback (`C.4`).
 */
export function runWithViewTransition(updateFn: () => void) {
  if (
    typeof document !== 'undefined' &&
    'startViewTransition' in document &&
    typeof (document as Document & { startViewTransition?: (cb: () => void) => unknown })
      .startViewTransition === 'function' &&
    !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  ) {
    try {
      (document as Document & { startViewTransition: (cb: () => void) => void }).startViewTransition(
        updateFn,
      );
      return;
    } catch {
      // Fallback to immediate update
    }
  }
  updateFn();
}

/**
 * Hand-drawn marker highlight span for kinetic display headings (`C.2`).
 */
export function HandHighlight({
  children,
  tone = 'sun',
}: {
  children: React.ReactNode;
  tone?: 'sun' | 'coral' | 'mint';
}) {
  return (
    <span className={`pop-hand-highlight pop-hand-highlight-${tone}`}>
      <span className="pop-hand-highlight-text">{children}</span>
      <svg
        className="pop-hand-highlight-svg"
        viewBox="0 0 180 22"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path
          d="M4 15 C48 6, 128 6, 176 13 C132 19, 56 18, 8 16 Z"
          fill="currentColor"
        />
      </svg>
    </span>
  );
}

/**
 * Single-shot 1200ms soft circle/star burst celebration (`ui-spec.md §1.6 dur-celebrate`, `C.4`).
 * Automatically suppressed under `prefers-reduced-motion: reduce`.
 */
export function OneShotConfetti({ active }: { active: boolean }) {
  if (!active) return null;
  const pieces = [
    { cls: 'p1', tone: 'coral' },
    { cls: 'p2', tone: 'sun' },
    { cls: 'p3', tone: 'mint' },
    { cls: 'p4', tone: 'sky' },
    { cls: 'p5', tone: 'grape' },
    { cls: 'p6', tone: 'sun' },
    { cls: 'p7', tone: 'coral' },
    { cls: 'p8', tone: 'mint' },
  ];
  return (
    <div className="pop-confetti-burst" aria-hidden="true" data-testid="pop.confetti.burst">
      {pieces.map(p => (
        <span key={p.cls} className={`pop-confetti-dot ${p.cls} tone-${p.tone}`} />
      ))}
    </div>
  );
}
