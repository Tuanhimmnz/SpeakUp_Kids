'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Exercise, UserResponse, type ExerciseSnapshot } from '@speakup/contracts';
import { canRoleAccessChildren, getNavTabSectionId, isAdminConsoleRole } from '../_ui/app-shell';
import { matchesFocusPhonemeGroups10, normalizeFocusPhonemeGroupKey } from '../_ui/child-practice-view';
import { friendlyPracticeError } from '../_ui/error-messages';
import { getActiveChildId, setActiveChildId, setAdultGateVerified, setAppSession } from '../_ui/session-store';
import {
  callHomeApi, type ChildExperienceTab, type GameLaunchContext,
  type HomeChild, type HomeStickerAlbum, type HomeUser,
} from './home-types';

export function useHomeAccountBootstrap(params: {
  token: string;
  tokenRef: React.MutableRefObject<string>;
  person: HomeUser | null;
  setPerson: React.Dispatch<React.SetStateAction<HomeUser | null>>;
  childrenList: HomeChild[];
  setChildren: React.Dispatch<React.SetStateAction<HomeChild[]>>;
  childId: string;
  setChildId: React.Dispatch<React.SetStateAction<string>>;
  selectedChildIdRef: React.MutableRefObject<string>;
  exercises: ExerciseSnapshot[];
  setExercises: React.Dispatch<React.SetStateAction<ExerciseSnapshot[]>>;
  exerciseId: string;
  setExerciseId: React.Dispatch<React.SetStateAction<string>>;
  nickname: string;
  setNickname: React.Dispatch<React.SetStateAction<string>>;
  consentBusy: boolean;
  setConsentBusy: React.Dispatch<React.SetStateAction<boolean>>;
  setAccountBusy: React.Dispatch<React.SetStateAction<boolean>>;
  guardianPanelUnlocked: boolean;
  setGuardianPanelUnlocked: React.Dispatch<React.SetStateAction<boolean>>;
  setRoutineDurationUnlocked: React.Dispatch<React.SetStateAction<boolean>>;
  setRoutineSecondsLeft: React.Dispatch<React.SetStateAction<number | null>>;
  setRoutineDoneOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setChildViewMode: React.Dispatch<React.SetStateAction<ChildExperienceTab>>;
  setActiveNavId: React.Dispatch<React.SetStateAction<string>>;
  setGameLaunchContext: React.Dispatch<React.SetStateAction<GameLaunchContext>>;
  setError: React.Dispatch<React.SetStateAction<string>>;
  parentToolsDetailsRef: React.RefObject<HTMLDetailsElement | null>;
  mountedRef: React.MutableRefObject<boolean>;
  stopRecording: () => boolean;
  resetPractice: () => void;
  clearRecordedAudioHistory: () => void;
  releaseModelAudio: (silent?: boolean) => void;
  unfinishedPracticeRef: React.MutableRefObject<{ sessionId: string; attemptId: string | null; childId: string } | null>;
  saveUnfinishedPracticeRef: (entry: { sessionId: string; attemptId: string | null; childId: string } | null) => void;
  cancelUnfinishedPracticeKeepalive: (entry: { sessionId?: string | null; attemptId?: string | null } | null, credential?: string) => void;
  uploadBytesRef: React.MutableRefObject<Blob | null>;
  reservationKeyRef: React.MutableRefObject<{ sessionId: string; key: string } | null>;
  currentAttemptRef: React.MutableRefObject<string | null>;
}) {
  const {
    token, tokenRef, person, setPerson, childrenList, setChildren, childId, setChildId,
    selectedChildIdRef, exercises, setExercises, exerciseId, setExerciseId, nickname, setNickname,
    consentBusy, setConsentBusy, setAccountBusy, setGuardianPanelUnlocked,
    setRoutineDurationUnlocked, setRoutineSecondsLeft, setRoutineDoneOpen, setChildViewMode,
    setActiveNavId, setGameLaunchContext, setError, parentToolsDetailsRef, mountedRef,
    stopRecording, resetPractice, clearRecordedAudioHistory, releaseModelAudio,
    unfinishedPracticeRef, saveUnfinishedPracticeRef, cancelUnfinishedPracticeKeepalive,
    uploadBytesRef, reservationKeyRef, currentAttemptRef,
  } = params;

  const [bootstrapping, setBootstrapping] = useState<boolean>(() => Boolean(token));
  const [unlockedStickerIds, setUnlockedStickerIds] = useState<string[]>([]);
  const [totalCompletedSessions, setTotalCompletedSessions] = useState(0);
  const [assentDeclinedByChild, setAssentDeclinedByChild] = useState<Record<string, boolean>>({});
  const [unconfirmedRevocations, setUnconfirmedRevocations] = useState<Set<string>>(new Set());

  const requestedExerciseIdRef = useRef<string>('');
  const stickerReqSeqRef = useRef(0);
  const accountPending = useRef(false);
  const accountGeneration = useRef(0);
  const handledInitialHashRef = useRef(false);

  const child = childrenList.find(item => item.id === childId);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const requested = new URLSearchParams(window.location.search).get('exercise')?.trim() ?? '';
    if (requested) requestedExerciseIdRef.current = requested;
  }, []);

  useEffect(() => {
    let active = true;
    setBootstrapping(Boolean(token));
    (async () => {
      try {
        const content = await callHomeApi<unknown>('/exercises', 'GET', undefined, {}, token).catch(() => null);
        if (!active) return;
        if (content) {
          const items = Exercise.array().parse(content).filter(
            item =>
              (item.interactionMode === 'PICTURE_NAMING' && Boolean(item.promptImage)) ||
              (item.interactionMode === 'LISTEN_REPEAT' && Boolean(item.modelAudio)) ||
              (item.interactionMode === 'CHOICE_SPEAK' && Boolean(item.promptImage)),
          );
          setExercises(items);
          setExerciseId(prev => {
            if (prev && items.some(i => i.id === prev)) return prev;
            const queryId = requestedExerciseIdRef.current;
            if (queryId && items.some(i => i.id === queryId)) return queryId;
            return items.find(x => Boolean(x.modelAudio) && x.interactionMode === 'LISTEN_REPEAT')?.id ?? items[0]?.id ?? '';
          });
        }
        if (!token) return;
        const account = await callHomeApi<unknown>('/me', 'GET', undefined, {}, token).catch(() => null);
        if (!active) return;
        const parsedUser = account ? UserResponse.parse(account) : null;
        if (parsedUser) {
          setPerson(parsedUser);
          setAppSession(token, parsedUser);
        }
        if (!parsedUser || canRoleAccessChildren(parsedUser.role)) {
          const profiles = await callHomeApi<HomeChild[]>('/children', 'GET', undefined, {}, token);
          if (!active) return;
          const preferredId = getActiveChildId();
          const chosenChild = profiles.find(item => item.id === preferredId) ?? profiles[0];
          selectedChildIdRef.current = chosenChild?.id ?? '';
          setChildren(profiles); setChildId(chosenChild?.id ?? ''); setActiveChildId(chosenChild?.id ?? '');
          setAdultGateVerified(true);
        } else {
          selectedChildIdRef.current = '';
          setChildren([]);
          setChildId('');
        }
      } catch (failure) {
        if (active && token) setError(friendlyPracticeError((failure as Error).message));
      } finally {
        if (active) setBootstrapping(false);
      }
    })();
    return () => { active = false; };
  }, [selectedChildIdRef, setChildId, setChildren, setError, setExerciseId, setExercises, setPerson, token]);

  const refreshStickers = useCallback(
    async (targetChildId: string, credential = token) => {
      if (!credential || !targetChildId) return;
      const seq = ++stickerReqSeqRef.current;
      const album = await callHomeApi<HomeStickerAlbum>('/children/' + targetChildId + '/stickers', 'GET', undefined, {}, credential).catch(() => null);
      if (mountedRef.current && seq === stickerReqSeqRef.current && targetChildId === selectedChildIdRef.current && album && album.childId === targetChildId) {
        setUnlockedStickerIds(Array.from(new Set(album.unlocked.map(item => item.stickerId))));
        setTotalCompletedSessions(new Set(album.unlocked.map(item => item.sessionId)).size);
      }
    },
    [mountedRef, selectedChildIdRef, token],
  );

  useEffect(() => {
    let active = true;
    if (!token || !childId || !child?.consentActive) {
      stickerReqSeqRef.current += 1;
      setUnlockedStickerIds([]);
      setTotalCompletedSessions(0);
      return () => { active = false; };
    }
    const seq = ++stickerReqSeqRef.current;
    const requestedChildId = childId;
    void callHomeApi<HomeStickerAlbum>('/children/' + requestedChildId + '/stickers', 'GET', undefined, {}, token)
      .catch(() => null)
      .then(album => {
        if (active && mountedRef.current && seq === stickerReqSeqRef.current && requestedChildId === selectedChildIdRef.current && album && album.childId === requestedChildId) {
          setUnlockedStickerIds(Array.from(new Set(album.unlocked.map(item => item.stickerId))));
          setTotalCompletedSessions(new Set(album.unlocked.map(item => item.sessionId)).size);
        }
      });
    return () => { active = false; };
  }, [child?.consentActive, childId, mountedRef, selectedChildIdRef, token]);

  useEffect(() => {
    const activeFocusGroups = (child?.focusPhonemePairs ?? [])
      .map(pair => normalizeFocusPhonemeGroupKey(pair))
      .filter((pair): pair is string => pair !== null);
    if (activeFocusGroups.length === 0 || isAdminConsoleRole(person?.role) || requestedExerciseIdRef.current || exercises.length === 0) return;
    const currentItem = exercises.find(item => item.id === exerciseId);
    if (currentItem && matchesFocusPhonemeGroups10(currentItem, activeFocusGroups)) return;
    const preferredFocused =
      exercises.find(item => Boolean(item.modelAudio) && item.interactionMode === 'LISTEN_REPEAT' && matchesFocusPhonemeGroups10(item, activeFocusGroups)) ??
      exercises.find(item => matchesFocusPhonemeGroups10(item, activeFocusGroups));
    if (preferredFocused && preferredFocused.id !== exerciseId) setExerciseId(preferredFocused.id);
  }, [child?.focusPhonemePairs, child?.id, exerciseId, exercises, person?.role, setExerciseId]);

  const scrollToSectionCleanly = useCallback((sectionId: string | null | undefined) => {
    if (!sectionId || typeof document === 'undefined') return;
    const scrollRun = () => {
      const targetEl = document.getElementById(sectionId);
      if (!targetEl) return;
      const behavior = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
      targetEl.scrollIntoView({ behavior, block: 'start' });
    };
    scrollRun();
    if (typeof window !== 'undefined') window.requestAnimationFrame(scrollRun);
  }, []);

  const handleSelectNav = useCallback(
    (tabId: string) => {
      setActiveNavId(tabId);
      if (tabId === 'profile') {
        if (bootstrapping) return;
        setAdultGateVerified(true);
        setGuardianPanelUnlocked(true);
        setChildViewMode('overview');
        scrollToSectionCleanly('onboarding-section');
        return;
      }
      if (tabId === 'games') {
        if (!token) { scrollToSectionCleanly('home-auth-section'); return; }
        setChildViewMode('games');
        scrollToSectionCleanly('games-section');
        return;
      }
      if (tabId === 'practice' || tabId === 'preview-lessons') {
        setChildViewMode('overview');
        scrollToSectionCleanly('practice-section');
        return;
      }
      scrollToSectionCleanly(getNavTabSectionId(tabId));
    },
    [bootstrapping, scrollToSectionCleanly, setActiveNavId, setChildViewMode, setGuardianPanelUnlocked, token],
  );

  useEffect(() => {
    if (typeof window === 'undefined' || bootstrapping) return;
    const applyHashTarget = (hash: string) => {
      if (hash === '#onboarding-section') {
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
        handleSelectNav('profile');
      } else if (hash === '#games-section') {
        const searchParams = new URLSearchParams(window.location.search);
        const requestedExId = searchParams.get('exercise')?.trim() ?? '';
        const rs = searchParams.get('stage')?.trim() ?? '';
        const validStage =
          rs === 'STAGE_1_ARTICULATION' || rs === 'STAGE_2_SYLLABLE_TONE' || rs === 'STAGE_3_WORD_POSITION' ||
          rs === 'STAGE_4_PHRASE_CARRIER' || rs === 'STAGE_5_DIALOGUE_STORY' ? rs : undefined;
        if (requestedExId || validStage) setGameLaunchContext({ exerciseIds: requestedExId ? [requestedExId] : undefined, stage: validStage });
        if (!token) scrollToSectionCleanly('home-auth-section');
        else handleSelectNav('games');
      } else if (hash === '#practice-section') {
        handleSelectNav('practice');
      }
    };
    if (!handledInitialHashRef.current) {
      if (window.location.hash !== '#games-section' || Boolean(token)) handledInitialHashRef.current = true;
      applyHashTarget(window.location.hash);
    }
    const onHashChange = () => applyHashTarget(window.location.hash);
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [bootstrapping, handleSelectNav, scrollToSectionCleanly, setGameLaunchContext, token]);

  useEffect(() => {
    mountedRef.current = true;
    const handleUnload = () => {
      const unfinished = unfinishedPracticeRef.current;
      if (unfinished) {
        saveUnfinishedPracticeRef(null);
        cancelUnfinishedPracticeKeepalive(unfinished, tokenRef.current);
      }
      stopRecording();
    };
    const visibility = () => {
      if (document.hidden) {
        accountGeneration.current++;
        accountPending.current = false;
        setAccountBusy(false);
        setConsentBusy(false);
        setGuardianPanelUnlocked(false);
        setRoutineDurationUnlocked(false);
        if (parentToolsDetailsRef.current) parentToolsDetailsRef.current.open = false;
        stopRecording();
      }
    };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', handleUnload);
    window.addEventListener('beforeunload', handleUnload);
    return () => {
      mountedRef.current = false;
      accountGeneration.current++;
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', handleUnload);
      window.removeEventListener('beforeunload', handleUnload);
      stopRecording();
      clearRecordedAudioHistory();
      releaseModelAudio(true);
      uploadBytesRef.current = null;
      reservationKeyRef.current = null;
      currentAttemptRef.current = null;
    };
  }, [cancelUnfinishedPracticeKeepalive, clearRecordedAudioHistory, currentAttemptRef, mountedRef, parentToolsDetailsRef, releaseModelAudio, reservationKeyRef, saveUnfinishedPracticeRef, setAccountBusy, setConsentBusy, setGuardianPanelUnlocked, setRoutineDurationUnlocked, stopRecording, tokenRef, unfinishedPracticeRef, uploadBytesRef]);

  async function createChild(
    selectedAgeBand: '4-6' | '7-8' = '4-6',
    focusPhonemePairs?: string[],
    options?: { learnerProfile?: 'NORTH_STANDARD' | 'ETHNIC_MINORITY'; dailyGoalMinutes?: 5 | 10 | 15 },
  ) {
    if (accountPending.current) return;
    accountPending.current = true; setAccountBusy(true);
    const generation = ++accountGeneration.current;
    try {
      const profile = await callHomeApi<HomeChild>('/children', 'POST', {
        nickname, ageBand: selectedAgeBand,
        ...(focusPhonemePairs !== undefined ? { focusPhonemePairs } : {}),
        ...(options?.learnerProfile ? { learnerProfile: options.learnerProfile } : {}),
        ...(options?.dailyGoalMinutes ? { dailyGoalMinutes: options.dailyGoalMinutes } : {}),
      }, {}, token);
      if (!mountedRef.current || generation !== accountGeneration.current) return;
      clearRecordedAudioHistory(); resetPractice(); setRoutineSecondsLeft(null); setRoutineDoneOpen(false);
      setUnlockedStickerIds([]); setTotalCompletedSessions(0);
      setChildren(items => [...items, profile]); setChildId(profile.id); setActiveChildId(profile.id); setNickname('');
    } catch (failure) {
      if (mountedRef.current && generation === accountGeneration.current) setError(friendlyPracticeError((failure as Error).message));
    } finally {
      if (mountedRef.current && generation === accountGeneration.current) { accountPending.current = false; setAccountBusy(false); }
    }
  }

  async function updateChildFocusPairs(targetChildId: string, focusPhonemePairs: string[]) {
    if (!targetChildId || accountPending.current) return;
    setChildren(items => items.map(item => (item.id === targetChildId ? { ...item, focusPhonemePairs } : item)));
    try {
      const updated = await callHomeApi<HomeChild>('/children/' + targetChildId + '/profile', 'PUT', { focusPhonemePairs }, {}, token);
      if (!mountedRef.current) return;
      setChildren(items => items.map(item => (item.id === targetChildId ? { ...item, focusPhonemePairs: updated.focusPhonemePairs ?? focusPhonemePairs } : item)));
    } catch (failure) {
      if (mountedRef.current) setError(friendlyPracticeError((failure as Error).message));
    }
  }

  async function consent(granted: boolean) {
    if (consentBusy || accountPending.current) return;
    accountPending.current = true;
    const generation = ++accountGeneration.current;
    setConsentBusy(true); setError('');
    if (!granted) {
      clearRecordedAudioHistory(); resetPractice(); setUnlockedStickerIds([]); setTotalCompletedSessions(0);
      setChildren(items => items.map(item => (item.id === childId ? { ...item, consentActive: false } : item)));
      setUnconfirmedRevocations(items => new Set(items).add(childId));
    }
    try {
      await callHomeApi('/children/' + childId + '/consent', 'PUT', { granted, version: 'audio-practice-v1' }, {}, token);
      if (!mountedRef.current || generation !== accountGeneration.current) return;
      setChildren(items => items.map(item => (item.id === childId ? { ...item, consentActive: granted } : item)));
      if (granted) { setGuardianPanelUnlocked(false); setAdultGateVerified(true); }
      setUnconfirmedRevocations(items => { const rem = new Set(items); rem.delete(childId); return rem; });
    } catch (failure) {
      if (mountedRef.current && generation === accountGeneration.current) {
        setError(granted ? friendlyPracticeError((failure as Error).message) : 'Thu hồi chưa được máy chủ xác nhận. Audio tạm đã được bỏ; hãy xác nhận lại.');
      }
    } finally {
      if (mountedRef.current && generation === accountGeneration.current) { accountPending.current = false; setConsentBusy(false); }
    }
  }

  async function updateChildAssent(granted: boolean): Promise<boolean> {
    if (!childId) return false;
    const targetChildId = childId;
    if (!granted) {
      stopRecording();
      setAssentDeclinedByChild(prev => ({ ...prev, [targetChildId]: true }));
      setChildren(items => items.map(item => (item.id === targetChildId ? { ...item, assentGrantedAt: null } : item)));
    } else {
      setAssentDeclinedByChild(prev => ({ ...prev, [targetChildId]: false }));
    }
    try {
      const res = (await callHomeApi('/children/' + targetChildId + '/assent', 'PUT', { assentGranted: granted }, {}, token)) as { assentGrantedAt?: string | null } | null;
      if (!mountedRef.current) return false;
      const nextAt = granted ? (res?.assentGrantedAt ?? new Date().toISOString()) : null;
      setChildren(items => items.map(item => (item.id === targetChildId ? { ...item, assentGrantedAt: nextAt } : item)));
      return true;
    } catch { return false; }
  }

  return {
    bootstrapping, unlockedStickerIds, setUnlockedStickerIds,
    totalCompletedSessions, setTotalCompletedSessions,
    assentDeclinedByChild, setAssentDeclinedByChild,
    unconfirmedRevocations, setUnconfirmedRevocations,
    accountPendingRef: accountPending, accountGenerationRef: accountGeneration,
    refreshStickers, scrollToSectionCleanly, handleSelectNav,
    createChild, updateChildFocusPairs, consent, updateChildAssent,
  };
}
