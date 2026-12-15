'use client';

import { useEffect } from 'react';
import type { DailyPathTurnType } from '@speakup/contracts';
import { buildListenSelectChoices } from './lesson-turn-views';

function isEditableOrModifiedEvent(ev: KeyboardEvent): boolean {
  if (ev.ctrlKey || ev.altKey || ev.metaKey || ev.defaultPrevented) return true;
  const target = (ev.target as HTMLElement | null) ?? (document.activeElement as HTMLElement | null);
  if (!target) return false;
  const tag = target.tagName?.toUpperCase() ?? '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return Boolean(
    target.isContentEditable ||
      target.getAttribute?.('contenteditable') === 'true' ||
      target.closest?.('[contenteditable="true"], [contenteditable=""]'),
  );
}

export interface UseLessonShortcutsOptions {
  readonly enabled: boolean;
  readonly currentTurn: DailyPathTurnType | undefined;
  readonly turnDone: boolean;
  readonly onPlayModel: () => void;
  readonly onPickChoice: (kind: 'target' | 'foil') => void;
  readonly onAdvanceTurn: () => void;
  readonly onExitToMap: () => void;
}

export function useLessonShortcuts({
  enabled, currentTurn, turnDone, onPlayModel, onPickChoice, onAdvanceTurn, onExitToMap,
}: UseLessonShortcutsOptions): void {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (isEditableOrModifiedEvent(ev)) return;
      if (ev.code === 'Escape') { ev.preventDefault(); onExitToMap(); return; }
      if (ev.code === 'KeyM') { ev.preventDefault(); onPlayModel(); return; }
      if ((ev.code === 'Digit1' || ev.code === 'Digit2') && !turnDone && currentTurn?.turnKind === 'LISTEN_SELECT') {
        const choices = buildListenSelectChoices(currentTurn);
        const picked = ev.code === 'Digit1' ? choices[0] : choices[1];
        if (picked) { ev.preventDefault(); onPickChoice(picked.kind); }
        return;
      }
      if (ev.code === 'Enter' && turnDone) {
        const activeTag = document.activeElement?.tagName?.toUpperCase() ?? '';
        if (activeTag === 'BUTTON' || activeTag === 'A' || activeTag === 'SUMMARY') return;
        ev.preventDefault();
        onAdvanceTurn();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentTurn, enabled, onAdvanceTurn, onExitToMap, onPickChoice, onPlayModel, turnDone]);
}
