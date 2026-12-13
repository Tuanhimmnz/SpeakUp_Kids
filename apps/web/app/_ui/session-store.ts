'use client';

import type { z } from 'zod';
import type { UserResponse } from '@speakup/contracts';

/**
 * In-memory session store shared across client-side routes (/, /workspace, /workspace/*).
 * Deliberately never touches localStorage or sessionStorage so that:
 * 1) Browser storage remains 100% empty (privacy rule).
 * 2) Full page reload (F5 / page.reload()) clears the session and requires login.
 * 3) Client-side navigation via Next.js <Link> preserves the active session seamlessly.
 */

export type SessionUser = z.infer<typeof UserResponse>;

export interface StoredAppSession {
  token: string;
  user: SessionUser | null;
  adultGateVerified?: boolean;
}

export type MemorySessionState = StoredAppSession;

let memorySession: StoredAppSession = {
  token: '',
  user: null,
  adultGateVerified: false,
};

const listeners = new Set<() => void>();

function emitSessionChange(): void {
  for (const listener of listeners) {
    listener();
  }
}

export function getMemorySession(): StoredAppSession {
  return memorySession;
}

export function setMemorySession(
  token: string,
  user: SessionUser | null = memorySession.user,
  adultGateVerified?: boolean,
): StoredAppSession {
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
  memorySession = {
    token: '',
    user: null,
    adultGateVerified: false,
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
