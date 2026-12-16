'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  DailyPathResponse,
  type DailyPathResponseType,
  type LearnerProfileType,
} from '@speakup/contracts';
import { ensureChild7To8Assent } from '../_ui/ios-safe-audio';
import {
  getActiveChildId,
  getAppSession,
  setActiveChildId,
  subscribeMemorySession,
} from '../_ui/session-store';
import {
  buildFallbackDailyPath,
  focusOrPrependExerciseInPath,
  selectFallbackUnitLesson,
} from './hoc-preview-data';

export interface HocChildSummary {
  readonly id: string;
  readonly nickname: string;
  readonly ageBand: '4-6' | '7-8';
  readonly consentActive: boolean;
  readonly assentGrantedAt?: string | null;
  readonly learnerProfile: LearnerProfileType;
}

export interface UseHocDailyPathOptions {
  readonly apiBase: string;
  readonly initialProfile: LearnerProfileType;
  readonly initialMode: 'map' | 'lesson';
  readonly initialDailyPath?: DailyPathResponseType;
  readonly fetchImpl?: typeof fetch;
}

const NON_CHILD_ROLES = new Set(['ADMIN', 'CONTENT_EDITOR', 'AUDITOR']);
const PATH_LOAD_ERROR_VI =
  'Chưa tải được lộ trình hôm nay của bé. Ba mẹ hoặc bé bấm tải lại nhé.';

export function useHocDailyPath({
  apiBase,
  initialProfile,
  initialMode,
  initialDailyPath,
  fetchImpl,
}: UseHocDailyPathOptions) {
  const [session, setSession] = useState(() => getAppSession());
  const [childrenList, setChildrenList] = useState<HocChildSummary[]>([]);
  const [selectedChildId, setSelectedChildId] = useState(() => getActiveChildId());
  const [previewProfile, setPreviewProfile] = useState<LearnerProfileType>(initialProfile);
  const [selectedUnitId, setSelectedUnitId] = useState<string>('');
  const [liveDailyPath, setLiveDailyPath] = useState<DailyPathResponseType | null>(
    initialDailyPath ?? null,
  );
  const [viewMode, setViewMode] = useState<'map' | 'lesson'>(initialMode);
  const [queryFocus, setQueryFocus] = useState<{ exerciseId: string; target: string }>({
    exerciseId: '',
    target: '',
  });
  const [loadingPath, setLoadingPath] = useState(false);
  const [pathError, setPathError] = useState('');
  const [retrySeed, setRetrySeed] = useState(0);
  const [resolvedForToken, setResolvedForToken] = useState<string>(() =>
    initialDailyPath ? session.token.trim() : '',
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const exerciseId = (params.get('exerciseId') ?? '').trim();
    const target = (params.get('target') ?? '').trim();
    if (exerciseId || target) {
      setQueryFocus({ exerciseId, target });
      setViewMode('lesson');
    }
  }, []);

  useEffect(() => {
    return subscribeMemorySession(() => {
      setSession(getAppSession());
      const syncedId = getActiveChildId();
      if (syncedId) setSelectedChildId(syncedId);
    });
  }, []);

  const cleanToken = session.token.trim();
  const isChildAccountUser =
    cleanToken.length > 0 && !NON_CHILD_ROLES.has(session.user?.role ?? '');
  const isBootstrapping =
    isChildAccountUser && !initialDailyPath && resolvedForToken !== cleanToken;

  const activeChild = useMemo(
    () => childrenList.find(c => c.id === selectedChildId) ?? null,
    [childrenList, selectedChildId],
  );

  const loadChildDailyPath = useCallback(
    async (
      targetChildId: string,
      token: string,
      signal?: AbortSignal,
      unitId?: string,
    ) => {
      if (!targetChildId || !token) return;
      const fetcher = fetchImpl ?? fetch;
      setLoadingPath(true);
      setPathError('');
      try {
        const query = unitId ? `?unitId=${encodeURIComponent(unitId)}` : '';
        const res = await fetcher(
          `${apiBase}/children/${encodeURIComponent(targetChildId)}/daily-path${query}`,
          {
            method: 'GET',
            headers: { Authorization: `Bearer ${token}` },
            signal,
          },
        );
        if (signal?.aborted) return;
        if (res.status === 409) {
          setPathError('');
          return;
        }
        if (!res.ok) {
          setPathError(PATH_LOAD_ERROR_VI);
          return;
        }
        const parsed = DailyPathResponse.safeParse(await res.json());
        if (signal?.aborted) return;
        if (parsed.success) {
          setLiveDailyPath(parsed.data);
          setPreviewProfile(parsed.data.learnerProfile);
          setPathError('');
        } else {
          setPathError(PATH_LOAD_ERROR_VI);
        }
      } catch {
        if (!signal?.aborted) setPathError(PATH_LOAD_ERROR_VI);
      } finally {
        if (!signal?.aborted) setLoadingPath(false);
      }
    },
    [apiBase, fetchImpl],
  );

  useEffect(() => {
    if (!isChildAccountUser) {
      setChildrenList([]);
      setSelectedChildId('');
      setPathError('');
      setResolvedForToken('');
      if (!initialDailyPath) setLiveDailyPath(null);
      return;
    }

    const ctrl = new AbortController();
    const fetcher = fetchImpl ?? fetch;
    setPathError('');
    (async () => {
      try {
        const res = await fetcher(`${apiBase}/children`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${cleanToken}` },
          signal: ctrl.signal,
        });
        if (ctrl.signal.aborted) return;
        if (!res.ok) {
          setPathError(PATH_LOAD_ERROR_VI);
          return;
        }
        const raw = (await res.json()) as unknown;
        if (ctrl.signal.aborted) return;
        const parsedChildren: HocChildSummary[] = Array.isArray(raw)
          ? raw
              .map((item): HocChildSummary | null => {
                if (!item || typeof item !== 'object') return null;
                const rec = item as Record<string, unknown>;
                const id = typeof rec.id === 'string' ? rec.id : '';
                const nickname = typeof rec.nickname === 'string' ? rec.nickname : 'Bé';
                const ageBand: '4-6' | '7-8' = rec.ageBand === '7-8' ? '7-8' : '4-6';
                const consentActive = Boolean(rec.consentActive);
                const assentGrantedAt =
                  typeof rec.assentGrantedAt === 'string' && rec.assentGrantedAt.trim()
                    ? rec.assentGrantedAt.trim()
                    : null;
                const lp: LearnerProfileType =
                  rec.learnerProfile === 'ETHNIC_MINORITY' ? 'ETHNIC_MINORITY' : 'NORTH_STANDARD';
                return id
                  ? { id, nickname, ageBand, consentActive, assentGrantedAt, learnerProfile: lp }
                  : null;
              })
              .filter((c): c is HocChildSummary => c !== null)
          : [];
        setChildrenList(parsedChildren);
        if (parsedChildren.length === 0) {
          setSelectedChildId('');
          if (!initialDailyPath) setLiveDailyPath(null);
          return;
        }
        const storedId = getActiveChildId();
        const chosen =
          parsedChildren.find(c => c.id === storedId) ??
          parsedChildren.find(c => c.consentActive) ??
          parsedChildren[0]!;
        setSelectedChildId(chosen.id);
        setActiveChildId(chosen.id);
        await loadChildDailyPath(chosen.id, cleanToken, ctrl.signal);
      } catch {
        if (!ctrl.signal.aborted) setPathError(PATH_LOAD_ERROR_VI);
      } finally {
        if (!ctrl.signal.aborted) setResolvedForToken(cleanToken);
      }
    })();

    return () => ctrl.abort();
  }, [apiBase, cleanToken, fetchImpl, initialDailyPath, isChildAccountUser, loadChildDailyPath, retrySeed]);

  const effectivePath = useMemo(() => {
    const base = liveDailyPath
      ? selectedUnitId && liveDailyPath.todayLesson.unitId !== selectedUnitId
        ? selectFallbackUnitLesson(liveDailyPath, selectedUnitId)
        : liveDailyPath
      : selectedUnitId
        ? selectFallbackUnitLesson(buildFallbackDailyPath(previewProfile), selectedUnitId)
        : buildFallbackDailyPath(previewProfile);
    if (!selectedUnitId && (queryFocus.exerciseId || queryFocus.target)) {
      return focusOrPrependExerciseInPath(base, queryFocus.exerciseId, queryFocus.target);
    }
    return base;
  }, [liveDailyPath, previewProfile, queryFocus.exerciseId, queryFocus.target, selectedUnitId]);

  const handleGrantChildAssent = useCallback(async (): Promise<string | null> => {
    const token = session.token.trim();
    if (!activeChild?.id || !token) return null;
    const grantedAt = await ensureChild7To8Assent({
      apiUrl: apiBase, authToken: token, childId: activeChild.id, ageBand: activeChild.ageBand,
      consentActive: activeChild.consentActive, assentGrantedAt: activeChild.assentGrantedAt, fetchImpl,
    });
    if (grantedAt) {
      setChildrenList(prev => prev.map(c => (c.id === activeChild.id ? { ...c, assentGrantedAt: grantedAt } : c)));
      void loadChildDailyPath(activeChild.id, token, undefined, selectedUnitId || undefined);
    }
    return grantedAt;
  }, [activeChild, apiBase, fetchImpl, loadChildDailyPath, selectedUnitId, session.token]);

  const handleStartLesson = useCallback(
    (unitId?: string) => {
      const cleanUnitId = (unitId ?? '').trim();
      setQueryFocus({ exerciseId: '', target: '' });
      setSelectedUnitId(cleanUnitId);
      const token = session.token.trim();
      if (activeChild?.id && token) {
        if (activeChild.ageBand === '7-8' && activeChild.consentActive && !activeChild.assentGrantedAt) {
          void handleGrantChildAssent();
        } else if (cleanUnitId) {
          void loadChildDailyPath(activeChild.id, token, undefined, cleanUnitId);
        }
      }
      setViewMode('lesson');
    },
    [activeChild, handleGrantChildAssent, loadChildDailyPath, session.token],
  );

  const handleSelectChild = useCallback(
    (nextId: string) => {
      setSelectedChildId(nextId);
      setActiveChildId(nextId);
      setSelectedUnitId('');
      setLiveDailyPath(null);
      setPathError('');
      setViewMode('map');
      void loadChildDailyPath(nextId, session.token.trim());
    },
    [loadChildDailyPath, session.token],
  );

  const handleRetryDailyPath = useCallback(() => {
    const token = session.token.trim();
    if (!token) return;
    setPathError('');
    if (activeChild?.id) {
      void loadChildDailyPath(activeChild.id, token, undefined, selectedUnitId || undefined);
    } else {
      setResolvedForToken('');
      setRetrySeed(prev => prev + 1);
    }
  }, [activeChild?.id, loadChildDailyPath, selectedUnitId, session.token]);

  const handleSwitchPreviewProfile = useCallback((nextProfile: LearnerProfileType) => {
    setPreviewProfile(nextProfile);
    setSelectedUnitId('');
    setViewMode('map');
  }, []);

  const handleExitToMap = useCallback(() => {
    setViewMode('map');
    setSelectedUnitId('');
    setQueryFocus({ exerciseId: '', target: '' });
    if (activeChild?.id && session.token) {
      void loadChildDailyPath(activeChild.id, session.token);
    }
  }, [activeChild?.id, loadChildDailyPath, session.token]);

  const handleLessonFinished = useCallback(
    (summary: { streakDays: number; todayXp: number; todayMinutes: number }) => {
      setLiveDailyPath(prev =>
        prev
          ? {
              ...prev,
              streakDays: summary.streakDays,
              todayXp: summary.todayXp,
              todayMinutes: summary.todayMinutes,
              goalMet: true,
            }
          : prev,
      );
    },
    [],
  );

  const isAwaitingLivePath =
    isChildAccountUser && !initialDailyPath && !liveDailyPath && (isBootstrapping || loadingPath);
  const hasNoChildProfile =
    isChildAccountUser &&
    !initialDailyPath &&
    !isBootstrapping &&
    !loadingPath &&
    !pathError &&
    childrenList.length === 0;

  return {
    session, childrenList, selectedChildId, activeChild, previewProfile, liveDailyPath,
    viewMode, queryFocus, loadingPath, pathError, isChildAccountUser, isAwaitingLivePath,
    hasNoChildProfile, effectivePath, handleStartLesson, handleSelectChild,
    handleRetryDailyPath, handleSwitchPreviewProfile, handleExitToMap,
    handleLessonFinished, handleGrantChildAssent,
  };
}
