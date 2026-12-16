'use client';

import type { z } from 'zod';
import { UserResponse } from '@speakup/contracts';
import { resolveApiBaseUrl } from './api-url';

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
let sessionEpoch = 0;
let inFlightRestorePromise: Promise<StoredAppSession | null> | null = null;
let inFlightRevokePromise: Promise<void> | null = null;
let initialBrowserRestoreTriggered = false;

export const COOKIE_SESSION_RESTORE_TOKEN = 'cookie-session-restore-token';
export const COOKIE_SESSION_LOGOUT_TOKEN = 'cookie-session-logout-token';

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
  sessionEpoch += 1;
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

export async function revokeCookieSession(options?: {
  apiUrl?: string;
  fetchImpl?: typeof fetch;
  previousToken?: string;
  revokeAllDevices?: boolean;
  timeoutMs?: number;
}): Promise<void> {
  const fetcher = options?.fetchImpl ?? (typeof fetch === 'function' ? fetch : null);
  if (!fetcher) return;
  const apiBase = resolveApiBaseUrl(options?.apiUrl ?? process.env.NEXT_PUBLIC_API_URL);
  const boundedTimeoutMs = Math.min(1500, Math.max(50, options?.timeoutMs ?? 1200));

  const requests: Array<Promise<unknown>> = [
    fetcher(`${apiBase}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      keepalive: true,
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: COOKIE_SESSION_LOGOUT_TOKEN }),
    }).catch(() => undefined),
  ];
  if (options?.revokeAllDevices && options?.previousToken) {
    requests.push(
      fetcher(`${apiBase}/auth/devices`, {
        method: 'DELETE',
        credentials: 'include',
        keepalive: true,
        cache: 'no-store',
        headers: { Authorization: `Bearer ${options.previousToken}` },
      }).catch(() => undefined),
    );
  }

  let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
  const timeoutGuard = new Promise<void>(resolve => {
    timeoutHandle = setTimeout(resolve, boundedTimeoutMs);
    if (timeoutHandle && typeof timeoutHandle === 'object' && 'unref' in timeoutHandle) {
      timeoutHandle.unref();
    }
  });

  try {
    await Promise.race([Promise.allSettled(requests).then(() => undefined), timeoutGuard]);
  } finally {
    if (timeoutHandle !== null) {
      clearTimeout(timeoutHandle);
    }
  }
}

export async function restoreSessionFromCookie(options?: {
  apiUrl?: string;
  fetchImpl?: typeof fetch;
  force?: boolean;
}): Promise<StoredAppSession | null> {
  if (!options?.force && memorySession.token) {
    return memorySession;
  }
  if (inFlightRestorePromise && !options?.fetchImpl && !options?.force) {
    return inFlightRestorePromise;
  }
  const fetcher = options?.fetchImpl ?? (typeof fetch === 'function' ? fetch : null);
  if (!fetcher) return null;
  const epochAtStart = sessionEpoch;
  const apiBase = resolveApiBaseUrl(options?.apiUrl ?? process.env.NEXT_PUBLIC_API_URL);

  const runRestore = async (): Promise<StoredAppSession | null> => {
    try {
      if (inFlightRevokePromise) {
        await inFlightRevokePromise.catch(() => undefined);
      }
      if (sessionEpoch !== epochAtStart || memorySession.token) {
        return memorySession.token ? memorySession : null;
      }
      const refreshRes = await fetcher(`${apiBase}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: COOKIE_SESSION_RESTORE_TOKEN }),
      });
      if (!refreshRes.ok || refreshRes.status === 204) {
        return null;
      }
      const refreshPayload = (await refreshRes.json().catch(() => null)) as
        | { accessToken?: unknown; userId?: unknown; role?: unknown; maskedEmail?: unknown }
        | null;
      const accessToken =
        typeof refreshPayload?.accessToken === 'string' ? refreshPayload.accessToken.trim() : '';
      if (!accessToken) {
        return null;
      }
      if (sessionEpoch !== epochAtStart || memorySession.token) {
        return memorySession.token ? memorySession : null;
      }
      let restoredUser: SessionUser | null = null;
      const meRes = await fetcher(`${apiBase}/me`, {
        method: 'GET',
        cache: 'no-store',
        headers: { Authorization: `Bearer ${accessToken}` },
      }).catch(() => null);
      if (meRes?.ok) {
        const parsedMe = UserResponse.safeParse(await meRes.json().catch(() => null));
        if (parsedMe.success) {
          restoredUser = parsedMe.data;
        }
      }
      if (!restoredUser && refreshPayload?.userId && refreshPayload?.role) {
        const parsedFallback = UserResponse.safeParse({
          userId: refreshPayload.userId,
          role: refreshPayload.role,
          ...(typeof refreshPayload.maskedEmail === 'string'
            ? { maskedEmail: refreshPayload.maskedEmail }
            : {}),
        });
        if (parsedFallback.success) {
          restoredUser = parsedFallback.data;
        }
      }
      if (sessionEpoch !== epochAtStart || memorySession.token) {
        return memorySession.token ? memorySession : null;
      }
      return setMemorySession(accessToken, restoredUser, true);
    } catch {
      return null;
    }
  };

  if (options?.fetchImpl || options?.force) {
    return runRestore();
  }
  inFlightRestorePromise = runRestore().finally(() => {
    inFlightRestorePromise = null;
  });
  return inFlightRestorePromise;
}

export function ensureBrowserSessionRestored(): void {
  if (
    initialBrowserRestoreTriggered ||
    Boolean(memorySession.token) ||
    typeof window === 'undefined' ||
    typeof document === 'undefined'
  ) {
    return;
  }
  initialBrowserRestoreTriggered = true;
  void restoreSessionFromCookie();
}

function resetMemorySessionState(): string {
  const previousToken = memorySession.token;
  sessionEpoch += 1;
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
  return previousToken;
}

export function clearMemorySession(): void {
  const previousToken = resetMemorySessionState();
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const p = revokeCookieSession({ previousToken }).finally(() => {
      if (inFlightRevokePromise === p) {
        inFlightRevokePromise = null;
      }
    });
    inFlightRevokePromise = p;
  }
}

export async function clearMemorySessionAndRevokeCookie(options?: {
  apiUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): Promise<void> {
  const previousToken = resetMemorySessionState();
  const shouldRevoke =
    Boolean(options?.fetchImpl) ||
    (typeof window !== 'undefined' && typeof document !== 'undefined');
  if (!shouldRevoke) return;
  const p = revokeCookieSession({
    ...options,
    previousToken,
  }).finally(() => {
    if (inFlightRevokePromise === p) {
      inFlightRevokePromise = null;
    }
  });
  inFlightRevokePromise = p;
  await p;
}

export function subscribeMemorySession(listener: () => void): () => void {
  listeners.add(listener);
  ensureBrowserSessionRestored();
  return () => {
    listeners.delete(listener);
  };
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  ensureBrowserSessionRestored();
}

export const getAppSession = getMemorySession;
export const setAppSession = setMemorySession;
export const clearAppSession = clearMemorySession;
export const clearAppSessionAndRevokeCookie = clearMemorySessionAndRevokeCookie;
