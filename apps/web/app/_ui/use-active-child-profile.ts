'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CURRICULUM_STAGES,
  GamePairFocus,
  type CurriculumStageType,
  type GamePairFocusType,
  type LearnerProfileType,
} from '@speakup/contracts';
import { ensureChild7To8Assent } from './ios-safe-audio';
import {
  getActiveChildId,
  getAppSession,
  setActiveChildId,
  subscribeMemorySession,
  type StoredAppSession,
} from './session-store';

export interface ActiveChildProfile {
  readonly id: string;
  readonly nickname: string;
  readonly ageBand: '4-6' | '7-8';
  readonly consentActive: boolean;
  readonly assentGrantedAt?: string | null;
  readonly learnerProfile: LearnerProfileType;
  readonly focusPhonemePairs: readonly string[];
  readonly currentStage: CurriculumStageType | null;
}

const NON_CHILD_ROLES = new Set(['ADMIN', 'CONTENT_EDITOR', 'AUDITOR']);

export function parseActiveChildProfiles(payload: unknown): ActiveChildProfile[] {
  if (!Array.isArray(payload)) return [];
  const results: ActiveChildProfile[] = [];
  for (const item of payload) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id.trim() : '';
    if (!id) continue;
    const nickname =
      typeof rec.nickname === 'string' && rec.nickname.trim().length > 0
        ? rec.nickname.trim()
        : 'Bé';
    const ageBand: '4-6' | '7-8' = rec.ageBand === '7-8' ? '7-8' : '4-6';
    const consentActive = Boolean(rec.consentActive);
    const assentGrantedAt =
      typeof rec.assentGrantedAt === 'string' && rec.assentGrantedAt.trim()
        ? rec.assentGrantedAt.trim()
        : null;
    const learnerProfile: LearnerProfileType =
      rec.learnerProfile === 'ETHNIC_MINORITY' ? 'ETHNIC_MINORITY' : 'NORTH_STANDARD';
    const focusPhonemePairs = Array.isArray(rec.focusPhonemePairs)
      ? rec.focusPhonemePairs
          .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
          .map(p => p.trim())
      : [];
    const rawStage = typeof rec.currentStage === 'string' ? rec.currentStage : '';
    const currentStage: CurriculumStageType | null = (
      CURRICULUM_STAGES as readonly string[]
    ).includes(rawStage)
      ? (rawStage as CurriculumStageType)
      : null;

    results.push({
      id,
      nickname,
      ageBand,
      consentActive,
      assentGrantedAt,
      learnerProfile,
      focusPhonemePairs,
      currentStage,
    });
  }
  return results;
}

export function pickPreferredChildProfile(
  children: readonly ActiveChildProfile[],
  preferredId?: string | null,
): ActiveChildProfile | null {
  if (children.length === 0) return null;
  const cleanPreferred = (preferredId ?? '').trim();
  if (cleanPreferred) {
    const exact = children.find(c => c.id === cleanPreferred);
    if (exact) return exact;
  }
  return children.find(c => c.consentActive) ?? children[0] ?? null;
}

export function normalizeRawPairToGamePairFocus(
  rawPair?: string | null,
): GamePairFocusType | null {
  if (!rawPair) return null;
  const trimmed = rawPair.trim();
  if (!trimmed) return null;
  const direct = GamePairFocus.safeParse(trimmed);
  if (direct.success) return direct.data;

  const lowered = trimmed.toLocaleLowerCase('vi-VN');
  if (lowered === '-n/-ng' || lowered === 'n_ng') return 'n/ng';
  if (lowered === '-t/-c' || lowered === 't_c') return 't/c';
  if (lowered === '-m/-p' || lowered === 'm_p') return 'm/p';
  if (lowered.includes('coda') || lowered.includes('final') || lowered.includes('âm cuối')) {
    return 'final_coda';
  }
  if (lowered === 'tones-6' || lowered.includes('thanh')) return 'tone';
  if (lowered.includes('hỏi') || lowered.includes('ngã')) return 'hỏi/ngã';
  if (lowered === 'l_n' || lowered === 'ln') return 'l/n';
  if (lowered === 's_x' || lowered === 'sx') return 's/x';
  if (lowered === 'tr_ch' || lowered === 'trch') return 'tr/ch';
  return null;
}

export function resolvePrimaryGamePairFocus(
  child: Pick<ActiveChildProfile, 'learnerProfile' | 'focusPhonemePairs'> | null | undefined,
  explicitPair?: string | null,
): GamePairFocusType {
  const fromExplicit = normalizeRawPairToGamePairFocus(explicitPair);
  if (fromExplicit) return fromExplicit;

  const mappedFocus = (child?.focusPhonemePairs ?? [])
    .map(p => normalizeRawPairToGamePairFocus(p))
    .filter((p): p is GamePairFocusType => p !== null && p !== 'ALL');

  if (child?.learnerProfile === 'ETHNIC_MINORITY') {
    const ethnicFirst = mappedFocus.find(
      p =>
        p === 'tone' ||
        p === 'hỏi/ngã' ||
        p === 'final_coda' ||
        p === 'n/ng' ||
        p === 't/c' ||
        p === 'm/p',
    );
    return ethnicFirst ?? 'tone';
  }

  if (mappedFocus.includes('l/n')) return 'l/n';
  return mappedFocus[0] ?? 'l/n';
}

export function usePrefersReducedMotion(defaultReduced = false): boolean {
  const [reduced, setReduced] = useState(defaultReduced);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const handler = (ev: MediaQueryListEvent) => setReduced(ev.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);
  return reduced;
}

export interface UseActiveChildProfileOptions {
  readonly apiUrl: string;
  readonly initialChildren?: readonly ActiveChildProfile[];
  readonly initialSelectedChildId?: string;
  readonly autoFetch?: boolean;
  readonly fetchImpl?: typeof fetch;
}

export interface ActiveChildProfileState {
  readonly session: StoredAppSession;
  readonly childrenList: readonly ActiveChildProfile[];
  readonly activeChild: ActiveChildProfile | null;
  readonly selectedChildId: string;
  readonly loadingChildren: boolean;
  readonly isAuthenticated: boolean;
  readonly selectChild: (childId: string) => void;
  readonly grantActiveChildAssent: () => Promise<string | null>;
}

export function useActiveChildProfile({
  apiUrl,
  initialChildren = [],
  initialSelectedChildId,
  autoFetch = true,
  fetchImpl,
}: UseActiveChildProfileOptions): ActiveChildProfileState {
  const [session, setSession] = useState<StoredAppSession>(() => getAppSession());
  const [childrenList, setChildrenList] = useState<readonly ActiveChildProfile[]>(initialChildren);
  const [selectedChildId, setSelectedChildId] = useState<string>(
    () => initialSelectedChildId ?? getActiveChildId(),
  );
  const [loadingChildren, setLoadingChildren] = useState(false);

  useEffect(() => {
    return subscribeMemorySession(() => {
      setSession(getAppSession());
      const syncedId = getActiveChildId();
      if (syncedId) {
        setSelectedChildId(syncedId);
      }
    });
  }, []);

  useEffect(() => {
    if (!autoFetch) return;
    const token = session.token.trim();
    const role = session.user?.role ?? '';
    if (!token || NON_CHILD_ROLES.has(role)) {
      if (initialChildren.length === 0) {
        setChildrenList([]);
        setSelectedChildId('');
      }
      return;
    }

    let alive = true;
    const ctrl = new AbortController();
    const fetcher = fetchImpl ?? fetch;
    setLoadingChildren(true);

    (async () => {
      try {
        const cleanBase = (apiUrl || '/v1').trim().replace(/\/+$/, '') || '/v1';
        const res = await fetcher(`${cleanBase}/children`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
          signal: ctrl.signal,
        });
        if (!res.ok || !alive) return;
        const parsed = parseActiveChildProfiles(await res.json());
        if (!alive) return;
        setChildrenList(parsed);
        const chosen = pickPreferredChildProfile(parsed, getActiveChildId());
        if (chosen) {
          setSelectedChildId(chosen.id);
          setActiveChildId(chosen.id);
        } else {
          setSelectedChildId('');
        }
      } catch {
        // Keep existing or empty state when API is offline
      } finally {
        if (alive) setLoadingChildren(false);
      }
    })();

    return () => {
      alive = false;
      ctrl.abort();
    };
  }, [apiUrl, autoFetch, fetchImpl, initialChildren.length, session.token, session.user?.role]);

  const activeChild = useMemo(
    () => pickPreferredChildProfile(childrenList, selectedChildId),
    [childrenList, selectedChildId],
  );

  const selectChild = useCallback((nextId: string) => {
    const clean = nextId.trim();
    setSelectedChildId(clean);
    setActiveChildId(clean);
  }, []);

  const grantActiveChildAssent = useCallback(async (): Promise<string | null> => {
    const token = session.token.trim();
    if (!activeChild?.id || !token) return null;
    const grantedAt = await ensureChild7To8Assent({
      apiUrl,
      authToken: token,
      childId: activeChild.id,
      ageBand: activeChild.ageBand,
      consentActive: activeChild.consentActive,
      assentGrantedAt: activeChild.assentGrantedAt,
      fetchImpl,
    });
    if (grantedAt) {
      setChildrenList(prev =>
        prev.map(c => (c.id === activeChild.id ? { ...c, assentGrantedAt: grantedAt } : c)),
      );
    }
    return grantedAt;
  }, [activeChild, apiUrl, fetchImpl, session.token]);

  return {
    session,
    childrenList,
    activeChild,
    selectedChildId: activeChild?.id ?? selectedChildId,
    loadingChildren,
    isAuthenticated: session.token.trim().length > 0,
    selectChild,
    grantActiveChildAssent,
  };
}
