'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  DailyPathResponse,
  type DailyPathResponseType,
  type LearnerProfileType,
} from '@speakup/contracts';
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
  readonly learnerProfile: LearnerProfileType;
}

export interface UseHocDailyPathOptions {
  readonly apiBase: string;
  readonly initialProfile: LearnerProfileType;
  readonly initialMode: 'map' | 'lesson';
  readonly initialDailyPath?: DailyPathResponseType;
}

export function useHocDailyPath({
  apiBase,
  initialProfile,
  initialMode,
  initialDailyPath,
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
      if (syncedId) {
        setSelectedChildId(syncedId);
      }
    });
  }, []);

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
      setLoadingPath(true);
      try {
        const query = unitId ? `?unitId=${encodeURIComponent(unitId)}` : '';
        const res = await fetch(
          `${apiBase}/children/${encodeURIComponent(targetChildId)}/daily-path${query}`,
          {
            method: 'GET',
            headers: { Authorization: `Bearer ${token}` },
            signal,
          },
        );
        if (!res.ok) return;
        const parsed = DailyPathResponse.safeParse(await res.json());
        if (parsed.success) {
          setLiveDailyPath(parsed.data);
          setPreviewProfile(parsed.data.learnerProfile);
        }
      } catch {
        // Keep fallback daily path when API is offline.
      } finally {
        setLoadingPath(false);
      }
    },
    [apiBase],
  );

  useEffect(() => {
    const token = session.token.trim();
    const role = session.user?.role;
    if (!token || role === 'ADMIN' || role === 'CONTENT_EDITOR') {
      setChildrenList([]);
      setSelectedChildId('');
      if (!initialDailyPath) setLiveDailyPath(null);
      return;
    }

    const ctrl = new AbortController();
    (async () => {
      try {
        const res = await fetch(`${apiBase}/children`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` },
          signal: ctrl.signal,
        });
        if (!res.ok) return;
        const raw = (await res.json()) as unknown;
        if (!Array.isArray(raw) || raw.length === 0) return;
        const parsedChildren: HocChildSummary[] = raw
          .map(item => {
            const rec = item as Record<string, unknown>;
            const id = typeof rec.id === 'string' ? rec.id : '';
            const nickname = typeof rec.nickname === 'string' ? rec.nickname : 'Bé';
            const ageBand: '4-6' | '7-8' = rec.ageBand === '7-8' ? '7-8' : '4-6';
            const consentActive = Boolean(rec.consentActive);
            const lp: LearnerProfileType =
              rec.learnerProfile === 'ETHNIC_MINORITY' ? 'ETHNIC_MINORITY' : 'NORTH_STANDARD';
            return id ? { id, nickname, ageBand, consentActive, learnerProfile: lp } : null;
          })
          .filter((c): c is HocChildSummary => c !== null);
        if (parsedChildren.length > 0) {
          setChildrenList(parsedChildren);
          const storedId = getActiveChildId();
          const chosen =
            parsedChildren.find(c => c.id === storedId) ??
            parsedChildren.find(c => c.consentActive) ??
            parsedChildren[0]!;
          setSelectedChildId(chosen.id);
          setActiveChildId(chosen.id);
          await loadChildDailyPath(chosen.id, token, ctrl.signal);
        }
      } catch {
        // Ignore aborted or offline bootstrap.
      }
    })();

    return () => ctrl.abort();
  }, [apiBase, initialDailyPath, loadChildDailyPath, session.token, session.user?.role]);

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

  const handleStartLesson = useCallback(
    (unitId?: string) => {
      const cleanUnitId = (unitId ?? '').trim();
      setQueryFocus({ exerciseId: '', target: '' });
      setSelectedUnitId(cleanUnitId);
      const token = session.token.trim();
      if (activeChild?.id && token && cleanUnitId) {
        void loadChildDailyPath(activeChild.id, token, undefined, cleanUnitId);
      }
      setViewMode('lesson');
    },
    [activeChild?.id, loadChildDailyPath, session.token],
  );

  const handleSelectChild = useCallback(
    (nextId: string) => {
      setSelectedChildId(nextId);
      setActiveChildId(nextId);
      setSelectedUnitId('');
      setViewMode('map');
      void loadChildDailyPath(nextId, session.token.trim());
    },
    [loadChildDailyPath, session.token],
  );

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

  return {
    session,
    childrenList,
    selectedChildId,
    activeChild,
    previewProfile,
    liveDailyPath,
    viewMode,
    queryFocus,
    loadingPath,
    effectivePath,
    handleStartLesson,
    handleSelectChild,
    handleSwitchPreviewProfile,
    handleExitToMap,
    handleLessonFinished,
  };
}
