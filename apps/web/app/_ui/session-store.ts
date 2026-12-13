'use client';

import type { z } from 'zod';
import type { UserResponse } from '@speakup/contracts';

/**
 * Shared client-side session store across routes (/, /hoc, /mua-chu, /phu-huynh, /workspace/*).
 * - Auth credentials (JWT token & user) and selected activeChildId stay strictly in module RAM
 *   (zero browser web-storage writes) while persisting across Next.js SPA navigations.
 */

export type SessionUser = z.infer<typeof UserResponse>;

export type EthnicRegionalNoteId =
  | 'general_north'
  | 'tay_nung'
  | 'thai_muong'
  | 'hmong_dao';

const VALID_ETHNIC_REGIONAL_NOTES: ReadonlySet<EthnicRegionalNoteId> = new Set([
  'general_north',
  'tay_nung',
  'thai_muong',
  'hmong_dao',
]);

export interface StoredAppSession {
  token: string;
  user: SessionUser | null;
  adultGateVerified?: boolean;
  activeChildId?: string;
}

export type MemorySessionState = StoredAppSession;

let memoryActiveChildId = '';
let l1RegionalNote: EthnicRegionalNoteId = 'general_north';
let wordRainSfxMuted = false;

let memorySession: StoredAppSession = {
  token: '',
  user: null,
  adultGateVerified: false,
  activeChildId: '',
};

const listeners = new Set<() => void>();

function emitSessionChange(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function getActiveChildId(): string {
  return memoryActiveChildId;
}

export function getEthnicRegionalNote(): EthnicRegionalNoteId {
  return l1RegionalNote;
}

export function setEthnicRegionalNote(note: EthnicRegionalNoteId): EthnicRegionalNoteId {
  const normalized: EthnicRegionalNoteId = VALID_ETHNIC_REGIONAL_NOTES.has(note)
    ? note
    : 'general_north';
  const prev = l1RegionalNote;
  l1RegionalNote = normalized;
  if (prev !== normalized) {
    emitSessionChange();
  }
  return l1RegionalNote;
}

export function getWordRainMuted(): boolean {
  return wordRainSfxMuted;
}

export function setWordRainMuted(muted: boolean): boolean {
  const normalized = Boolean(muted);
  const prev = wordRainSfxMuted;
  wordRainSfxMuted = normalized;
  if (prev !== normalized) {
    emitSessionChange();
  }
  return wordRainSfxMuted;
}

export function setActiveChildId(childId: string): void {
  const normalized = (childId ?? '').trim();
  const prev = memoryActiveChildId;
  memoryActiveChildId = normalized;
  memorySession = {
    ...memorySession,
    activeChildId: normalized,
  };
  if (prev !== normalized) {
    emitSessionChange();
  }
}

export function getMemorySession(): StoredAppSession {
  if (memorySession.activeChildId !== memoryActiveChildId) {
    memorySession = {
      ...memorySession,
      activeChildId: memoryActiveChildId,
    };
  }
  return memorySession;
}

export function setMemorySession(
  token: string,
  user: SessionUser | null = memorySession.user,
  adultGateVerified?: boolean,
): StoredAppSession {
  const switchedAccount =
    !token ||
    Boolean(
      user?.userId &&
        memorySession.user?.userId &&
        user.userId !== memorySession.user.userId,
    );
  if (switchedAccount) {
    memoryActiveChildId = '';
  }
  const nextAdultGateVerified =
    typeof adultGateVerified === 'boolean'
      ? adultGateVerified
      : !token
        ? false
        : memorySession.token !== token
          ? true
          : Boolean(memorySession.adultGateVerified);
  memorySession = {
    token,
    user,
    adultGateVerified: nextAdultGateVerified,
    activeChildId: memoryActiveChildId,
  };
  emitSessionChange();
  return memorySession;
}

export function setAdultGateVerified(verified: boolean): StoredAppSession {
  memorySession = {
    ...memorySession,
    adultGateVerified: Boolean(verified),
  };
  emitSessionChange();
  return memorySession;
}

export function clearMemorySession(): void {
  memoryActiveChildId = '';
  l1RegionalNote = 'general_north';
  wordRainSfxMuted = false;
  memorySession = {
    token: '',
    user: null,
    adultGateVerified: false,
    activeChildId: '',
  };
  emitSessionChange();
}

export function subscribeMemorySession(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const getAppSession = getMemorySession;
export const setAppSession = setMemorySession;
export const clearAppSession = clearMemorySession;
