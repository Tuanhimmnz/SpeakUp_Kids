'use client';

import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DailyPathResponseType, LearnerProfileType } from '@speakup/contracts';
import { resolveApiBaseUrl } from '../_ui/api-url';
import {
  clearAppSessionAndRevokeCookie,
  getActiveChildId,
  getAppSession,
  setActiveChildId,
  setAppSession,
  subscribeMemorySession,
  type SessionUser,
} from '../_ui/session-store';
import {
  confirmUnclearAttempt,
  createGuardianChildWithConsent,
  fetchGuardianBootstrap,
  fetchGuardianChildProgress,
  saveGuardianChildSettings,
  togglePinnedPhonemePair,
  updateGuardianChildConsent,
} from './guardian-api';
import {
  buildPhonemeRows,
  buildSevenDayPracticeBars,
  buildWeeklyHabitAndMemorySummary,
  deriveEthnicMinoritySplit,
  extractUnclearReviewItems,
  getTodayHoChiMinhIso,
  type GuardianChildProfile,
  type GuardianProgressReport,
} from './guardian-overview-helpers';
import { buildGuardianTonightPlan } from './guardian-tonight-plan';

export const DEFAULT_GUARDIAN_API_URL = resolveApiBaseUrl(process.env.NEXT_PUBLIC_API_URL);

export interface GuardianOverviewStateInput {
  apiBaseUrl?: string;
  initialToken?: string;
  initialUser?: SessionUser | null;
  initialChildren?: GuardianChildProfile[];
  initialChildId?: string;
  initialDailyPath?: DailyPathResponseType | null;
  initialReport?: GuardianProgressReport | null;
  initialAttemptAudioUrls?: Record<string, string>;
  autoFetch?: boolean;
}

export interface UseGuardianOverviewStateParams extends GuardianOverviewStateInput {
  createConsentChecked?: boolean;
  setCreateConsentChecked?: React.Dispatch<React.SetStateAction<boolean>>;
}

export function useGuardianOverviewState({
  apiBaseUrl = DEFAULT_GUARDIAN_API_URL,
  initialToken,
  initialUser,
  initialChildren,
  initialChildId,
  initialDailyPath = null,
  initialReport = null,
  initialAttemptAudioUrls,
  autoFetch = true,
  createConsentChecked: controlledConsentChecked,
  setCreateConsentChecked: controlledSetConsentChecked,
}: UseGuardianOverviewStateParams) {
  const sessionSnap = getAppSession();
  const hasSeededData = Boolean(initialToken || initialChildren?.length || initialDailyPath || initialReport);
  const [token, setToken] = useState<string>(() => initialToken ?? sessionSnap.token);
  const [user, setUser] = useState<SessionUser | null>(() => initialUser ?? sessionSnap.user ?? null);
  const [childrenList, setChildrenList] = useState<GuardianChildProfile[]>(() => initialChildren ?? []);
  const [childId, setChildId] = useState<string>(
    () => initialChildId ?? initialChildren?.[0]?.id ?? initialDailyPath?.childId ?? getActiveChildId(),
  );
  const [dailyPath, setDailyPath] = useState<DailyPathResponseType | null>(initialDailyPath);
  const [report, setReport] = useState<GuardianProgressReport | null>(initialReport);
  const activeChild = useMemo(
    () => childrenList.find(item => item.id === childId) ?? childrenList[0] ?? null,
    [childrenList, childId],
  );

  const [draftLearnerProfile, setDraftLearnerProfile] = useState<LearnerProfileType>(
    () =>
      activeChild?.learnerProfile ??
      initialDailyPath?.learnerProfile ??
      initialReport?.dailyStreakSummary?.learnerProfile ??
      'NORTH_STANDARD',
  );
  const [draftGoalMinutes, setDraftGoalMinutes] = useState<number>(
    () =>
      activeChild?.dailyGoalMinutes ??
      initialDailyPath?.dailyGoalMinutes ??
      initialReport?.dailyStreakSummary?.dailyGoalMinutes ??
      5,
  );
  const [pinnedPairs, setPinnedPairs] = useState<string[]>(() =>
    Array.from(new Set((activeChild?.focusPhonemePairs ?? []).map(p => p.trim()).filter(Boolean))).slice(0, 3),
  );
  const [pinBusyGroup, setPinBusyGroup] = useState<string | null>(null);
  const [showEthnicCardManual, setShowEthnicCardManual] = useState(false);
  const [newNickname, setNewNickname] = useState('');
  const [newAgeBand, setNewAgeBand] = useState<'4-6' | '7-8'>('4-6');
  const [internalConsentChecked, setInternalConsentChecked] = useState(false);
  const createConsentChecked = controlledConsentChecked ?? internalConsentChecked;
  const setCreateConsentChecked = controlledSetConsentChecked ?? setInternalConsentChecked;
  const [busy, setBusy] = useState<boolean>(() =>
    Boolean(autoFetch && (initialToken ?? sessionSnap.token) && !hasSeededData),
  );
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [attemptAudioUrls, setAttemptAudioUrls] = useState<Record<string, string>>(
    () => initialAttemptAudioUrls ?? {},
  );
  const [loadingAudioId, setLoadingAudioId] = useState<string | null>(null);
  const [confirmingAttemptId, setConfirmingAttemptId] = useState<string | null>(null);
  const [resolvedAttemptIds, setResolvedAttemptIds] = useState<Set<string>>(() => new Set());
  const createdBlobUrlsRef = useRef<string[]>([]);
  const progressReqGenRef = useRef(0);

  useEffect(() => {
    if (initialToken !== undefined) return;
    return subscribeMemorySession(() => {
      const snap = getAppSession();
      setToken(snap.token);
      setUser(snap.user);
      const syncedId = getActiveChildId();
      if (syncedId) setChildId(syncedId);
    });
  }, [initialToken]);

  useEffect(() => () => {
    for (const url of createdBlobUrlsRef.current) URL.revokeObjectURL(url);
    createdBlobUrlsRef.current = [];
  }, []);

  const activeFocusKey = (activeChild?.focusPhonemePairs ?? []).join('|');
  useEffect(() => {
    if (!activeChild) return;
    setDraftLearnerProfile(activeChild.learnerProfile ?? dailyPath?.learnerProfile ?? 'NORTH_STANDARD');
    setDraftGoalMinutes(activeChild.dailyGoalMinutes ?? dailyPath?.dailyGoalMinutes ?? 5);
    setPinnedPairs(
      Array.from(new Set((activeChild.focusPhonemePairs ?? []).map(p => p.trim()).filter(Boolean))).slice(0, 3),
    );
  }, [activeChild?.id, activeChild?.learnerProfile, activeChild?.dailyGoalMinutes, activeFocusKey]);

  const loadChildProgress = useCallback(async (targetChildId: string, authToken: string) => {
    if (!targetChildId || !authToken) return;
    const reqGen = ++progressReqGenRef.current;
    const res = await fetchGuardianChildProgress(apiBaseUrl, authToken, targetChildId);
    if (progressReqGenRef.current !== reqGen) return;
    if (res.dailyPath) setDailyPath(res.dailyPath);
    if (res.report) setReport(res.report);
  }, [apiBaseUrl]);

  const loadChildrenAndData = useCallback(async (authToken: string, preferredChildId?: string) => {
    if (!authToken) return;
    setBusy(true); setError('');
    try {
      const boot = await fetchGuardianBootstrap(apiBaseUrl, authToken);
      if (boot.user) { setUser(boot.user); setAppSession(authToken, boot.user, true); }
      setChildrenList(boot.children);
      const wantedId = preferredChildId || getActiveChildId();
      const nextId = (wantedId && boot.children.some(k => k.id === wantedId) ? wantedId : boot.children[0]?.id) ?? '';
      setChildId(nextId);
      if (nextId) { setActiveChildId(nextId); await loadChildProgress(nextId, authToken); }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể kết nối máy chủ.');
    } finally { setBusy(false); }
  }, [apiBaseUrl, loadChildProgress]);

  useEffect(() => {
    if (!autoFetch || !token || hasSeededData) return;
    void loadChildrenAndData(token);
  }, [autoFetch, hasSeededData, loadChildrenAndData, token]);

  async function handleSaveProfileSettings(event: React.FormEvent) {
    event.preventDefault();
    if (!activeChild || !token || busy) return;
    setBusy(true); setNotice(''); setError('');
    try {
      const updated = await saveGuardianChildSettings({
        apiBaseUrl, authToken: token, childId: activeChild.id,
        learnerProfile: draftLearnerProfile, dailyGoalMinutes: draftGoalMinutes,
        ...(pinnedPairs.length > 0 ? { focusPhonemePairs: pinnedPairs } : {}),
      });
      if (updated) setChildrenList(prev => prev.map(c => (c.id === updated.id ? updated : c)));
      await loadChildProgress(activeChild.id, token);
      setNotice('Đã lưu chế độ học và mục tiêu mỗi ngày cho con.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chưa lưu được cài đặt.');
    } finally { setBusy(false); }
  }

  async function handleTogglePinPair(group: string) {
    if (!activeChild || !token || pinBusyGroup) return;
    const nextPairs = togglePinnedPhonemePair(pinnedPairs, group);
    if (nextPairs.length === pinnedPairs.length && nextPairs.every((p, idx) => p === pinnedPairs[idx])) {
      setNotice('Cần giữ ít nhất 1 nhóm âm trọng tâm cho lộ trình của con.');
      return;
    }
    setPinnedPairs(nextPairs); setPinBusyGroup(group); setNotice(''); setError('');
    try {
      const updated = await saveGuardianChildSettings({
        apiBaseUrl, authToken: token, childId: activeChild.id,
        focusPhonemePairs: nextPairs, learnerProfile: draftLearnerProfile, dailyGoalMinutes: draftGoalMinutes,
      });
      if (updated) setChildrenList(prev => prev.map(c => (c.id === updated.id ? updated : c)));
      await loadChildProgress(activeChild.id, token);
      setNotice(`Đã ghim nhóm âm trọng tâm (${nextPairs.join(', ')}) cho lộ trình của con.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chưa cập nhật được nhóm âm trọng tâm.');
    } finally { setPinBusyGroup(null); }
  }

  async function handleToggleActiveChildConsent(nextGranted: boolean) {
    if (!activeChild || !token || busy) return;
    setBusy(true); setNotice(''); setError('');
    try {
      await updateGuardianChildConsent({
        apiBaseUrl, authToken: token, childId: activeChild.id, granted: nextGranted, ageBand: activeChild.ageBand,
      });
      setChildrenList(prev => prev.map(c => (c.id === activeChild.id ? {
        ...c, consentActive: nextGranted,
        ...(nextGranted && activeChild.ageBand === '7-8' ? { assentGrantedAt: new Date().toISOString() } : !nextGranted ? { assentGrantedAt: null } : {}),
      } : c)));
      if (nextGranted) await loadChildProgress(activeChild.id, token);
      setNotice(nextGranted ? `Đã cấp đồng thuận thu âm micro cho ${activeChild.nickname}.` : `Đã thu hồi đồng thuận thu âm micro của ${activeChild.nickname}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chưa cập nhật được đồng thuận.');
    } finally { setBusy(false); }
  }

  async function handleCreateChild(event: React.FormEvent) {
    event.preventDefault();
    const cleanName = newNickname.trim();
    if (!cleanName || !token || busy) return;
    setBusy(true); setNotice(''); setError('');
    try {
      const created = await createGuardianChildWithConsent({
        apiBaseUrl, authToken: token, nickname: cleanName, ageBand: newAgeBand,
        learnerProfile: draftLearnerProfile, dailyGoalMinutes: draftGoalMinutes, grantConsent: createConsentChecked,
      });
      setNewNickname(''); setCreateConsentChecked(false); setActiveChildId(created.id);
      setNotice(`Đã tạo hồ sơ "${created.nickname}" với mục tiêu ${draftGoalMinutes} phút mỗi ngày.`);
      await loadChildrenAndData(token, created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chưa tạo được hồ sơ.');
    } finally { setBusy(false); }
  }

  async function handleLoadAttemptAudio(attemptId: string) {
    if (!token || attemptAudioUrls[attemptId] || loadingAudioId === attemptId) return;
    setLoadingAudioId(attemptId); setError('');
    try {
      const res = await fetch(`${apiBaseUrl}/attempts/${encodeURIComponent(attemptId)}/audio`, {
        headers: { Authorization: `Bearer ${token}` }, cache: 'no-store',
      });
      if (!res.ok) throw new Error('Không tải được bản ghi âm của lượt này.');
      const url = URL.createObjectURL(await res.blob());
      createdBlobUrlsRef.current.push(url);
      setAttemptAudioUrls(prev => ({ ...prev, [attemptId]: url }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không phát được bản thu.');
    } finally { setLoadingAudioId(null); }
  }

  async function handleConfirmAttempt(attemptId: string, effectiveRevision: number, decision: 'TARGET_MATCHED' | 'NOT_MATCHED') {
    if (!token || confirmingAttemptId) return;
    setConfirmingAttemptId(attemptId); setError(''); setNotice('');
    try {
      await confirmUnclearAttempt({ apiBaseUrl, authToken: token, childId: activeChild?.id ?? null, attemptId, effectiveRevision, decision });
      setResolvedAttemptIds(prev => new Set(prev).add(attemptId));
      setNotice(decision === 'TARGET_MATCHED' ? 'Đã xác nhận: Con đã đọc rõ từ mục tiêu.' : 'Đã đưa từ này vào danh sách cần ôn tập lại cho con.');
      if (activeChild) await loadChildProgress(activeChild.id, token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chưa lưu được xác nhận.');
    } finally { setConfirmingAttemptId(null); }
  }

  const handleSelectChild = useCallback((nextId: string) => {
    setChildId(nextId); setActiveChildId(nextId);
    if (token && nextId) void loadChildProgress(nextId, token);
  }, [loadChildProgress, token]);

  const handleAuthenticated = useCallback((nextToken: string) => {
    setToken(nextToken); void loadChildrenAndData(nextToken);
  }, [loadChildrenAndData]);

  const handleReload = useCallback(() => {
    if (token) void loadChildrenAndData(token, activeChild?.id);
  }, [activeChild?.id, loadChildrenAndData, token]);

  const handleLogout = useCallback(() => {
    setChildrenList([]); setDailyPath(null); setReport(null); setNotice(''); setError('');
    void clearAppSessionAndRevokeCookie({ timeoutMs: 1200 });
  }, []);

  const todayMinutes = dailyPath?.todayMinutes ?? report?.dailyStreakSummary?.todayMinutes ?? 0;
  const dailyGoalMinutes = dailyPath?.dailyGoalMinutes ?? draftGoalMinutes ?? 5;
  const streakDays = dailyPath?.streakDays ?? report?.dailyStreakSummary?.streakDays ?? activeChild?.streakDays ?? 0;
  const streakFreezes = dailyPath?.streakFreezes ?? report?.dailyStreakSummary?.streakFreezes ?? activeChild?.streakFreezes ?? 0;
  const dueReviewCount = dailyPath?.dueReviewCount ?? report?.dailyStreakSummary?.dueReviewCount ?? 0;
  const goalMet = dailyPath?.goalMet ?? report?.dailyStreakSummary?.goalMetToday ?? todayMinutes >= dailyGoalMinutes;

  const sevenDayBars = useMemo(
    () => buildSevenDayPracticeBars({
      reportDaily: report?.daily, report,
      anchorDayIso: dailyPath?.day ?? getTodayHoChiMinhIso(), todayMinutes,
    }),
    [report, dailyPath?.day, todayMinutes],
  );
  const phonemeRows = useMemo(() => buildPhonemeRows(report, dailyPath), [dailyPath, report]);
  const weeklyHabitSummary = useMemo(
    () => buildWeeklyHabitAndMemorySummary({ sevenDayBars, phonemeRows, dueReviewCount, streakFreezes }),
    [sevenDayBars, phonemeRows, dueReviewCount, streakFreezes],
  );
  const ethnicBreakdown = useMemo(() => deriveEthnicMinoritySplit(dailyPath, report), [dailyPath, report]);
  const unclearItems = useMemo(() => extractUnclearReviewItems(report, resolvedAttemptIds), [report, resolvedAttemptIds]);
  const tonightPlan = useMemo(
    () => buildGuardianTonightPlan({
      ageBand: activeChild?.ageBand ?? '4-6', learnerProfile: draftLearnerProfile,
      pinnedPairs, phonemeRows,
    }),
    [activeChild?.ageBand, draftLearnerProfile, pinnedPairs, phonemeRows],
  );

  return {
    apiBaseUrl, token, user, hasSeededData, childrenList, activeChild,
    draftLearnerProfile, setDraftLearnerProfile,
    draftGoalMinutes, setDraftGoalMinutes,
    pinnedPairs, pinBusyGroup,
    showEthnicCardManual, setShowEthnicCardManual,
    newNickname, setNewNickname, newAgeBand, setNewAgeBand,
    createConsentChecked, setCreateConsentChecked,
    busy, notice, error,
    attemptAudioUrls, loadingAudioId, confirmingAttemptId,
    todayMinutes, dailyGoalMinutes, streakDays, streakFreezes, dueReviewCount, goalMet,
    sevenDayBars, phonemeRows, weeklyHabitSummary, ethnicBreakdown, unclearItems, tonightPlan,
    showEthnicSplit: draftLearnerProfile === 'ETHNIC_MINORITY' || showEthnicCardManual,
    isStudioRole: user?.role === 'ADMIN' || user?.role === 'CONTENT_EDITOR',
    handleSelectChild, handleAuthenticated, handleReload, handleLogout,
    handleSaveProfileSettings, handleTogglePinPair,
    handleToggleActiveChildConsent, handleCreateChild,
    handleLoadAttemptAudio, handleConfirmAttempt,
  };
}
