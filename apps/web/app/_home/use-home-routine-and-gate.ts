'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { shuffleDeckDeterministic, type ExerciseSnapshot } from '@speakup/contracts';
import { getDefaultWorkspaceHref } from '../_ui/app-shell';
import { friendlyPracticeError } from '../_ui/error-messages';
import { setActiveChildId, setAdultGateVerified } from '../_ui/session-store';
import { hasQuickTryMinimalContrast } from '../_ui/vietnamese-voice-catalog';
import {
  GUEST_QUICK_TRY_CARDS_BY_GROUP,
  GUEST_QUICK_TRY_GROUPS,
} from './guest-quick-try-data';
import {
  callHomeApi,
  type ChildExperienceTab,
  type GuestQuickTryGroupId,
  type HomeChild,
  type HomeUser,
  type PendingGateAction,
} from './home-types';

export function buildHomePlayableHeroDeck(
  exercises: readonly ExerciseSnapshot[],
  homeQuickTryGroup: GuestQuickTryGroupId,
  pairKeys: readonly string[],
  shuffleSeed: number,
): ExerciseSnapshot[] {
  const livePairs = exercises.filter(
    item =>
      Boolean(item.modelAudio) &&
      item.interactionMode !== 'PICTURE_NAMING' &&
      Boolean(item.minimalPairText) &&
      pairKeys.includes(item.phonologicalPair ?? '') &&
      hasQuickTryMinimalContrast(item.targetText, item.minimalPairText, item.phonologicalPair),
  );
  if (livePairs.length >= 4) {
    const ordered = shuffleSeed > 0 ? shuffleDeckDeterministic([...livePairs], shuffleSeed) : [...livePairs];
    return ordered.slice(0, 4);
  }
  const fallbackDeck = GUEST_QUICK_TRY_CARDS_BY_GROUP[homeQuickTryGroup];
  return shuffleSeed > 0 ? shuffleDeckDeterministic([...fallbackDeck], shuffleSeed) : [...fallbackDeck];
}

export function resolveQuickTryGroupMeta(slug: GuestQuickTryGroupId) {
  return GUEST_QUICK_TRY_GROUPS.find(item => item.slug === slug) ?? GUEST_QUICK_TRY_GROUPS[0]!;
}

export function revealHomeGuestAuthCard(
  tab: 'login' | 'register',
  scrollToSectionCleanly: (sectionId: string) => void,
): void {
  if (typeof document === 'undefined') return;
  const tabButton = document.querySelector<HTMLButtonElement>(`[data-testid="home.auth.tab.${tab}"]`);
  if (tabButton && tabButton.getAttribute('aria-selected') !== 'true') tabButton.click();
  scrollToSectionCleanly('home-auth-section');
  if (tab === 'login' && typeof window !== 'undefined') {
    window.requestAnimationFrame(() => {
      document.querySelector<HTMLInputElement>('#home-auth-section input[type="email"]')?.focus({ preventScroll: true });
    });
  }
}

export interface HomeMediaControlCallbacks {
  stopRecording: () => void;
  resetPractice: () => void;
  clearRecordedAudioHistory: () => void;
  stopModelAudio: () => void;
}

export interface UseHomeRoutineAndGateOptions {
  readonly token: string;
  readonly personRole: HomeUser['role'] | undefined;
  readonly childrenList: readonly HomeChild[];
  readonly childId: string;
  readonly consentBusy: boolean;
  readonly setConsentBusy: React.Dispatch<React.SetStateAction<boolean>>;
  readonly setChildren: React.Dispatch<React.SetStateAction<HomeChild[]>>;
  readonly setError: React.Dispatch<React.SetStateAction<string>>;
  readonly childViewMode: ChildExperienceTab;
  readonly setChildViewMode: React.Dispatch<React.SetStateAction<ChildExperienceTab>>;
  readonly setChildId: React.Dispatch<React.SetStateAction<string>>;
  readonly selectedChildIdRef: React.MutableRefObject<string>;
  readonly mountedRef: React.MutableRefObject<boolean>;
  readonly mediaControlsRef: React.MutableRefObject<HomeMediaControlCallbacks>;
  readonly onNavigate: (href: string) => void;
}

export function useHomeRoutineAndGate({
  token, personRole, childrenList, childId, consentBusy, setConsentBusy,
  setChildren, setError, childViewMode, setChildViewMode, setChildId,
  selectedChildIdRef, mountedRef, mediaControlsRef, onNavigate,
}: UseHomeRoutineAndGateOptions) {
  const [parentGateOpen, setParentGateOpen] = useState(false);
  const [pendingAdultHref, setPendingAdultHref] = useState<string | null>(null);
  const [guardianPanelUnlocked, setGuardianPanelUnlocked] = useState(false);
  const [pendingGateAction, setPendingGateAction] = useState<PendingGateAction>(null);
  const [routineDurationMin, setRoutineDurationMin] = useState<5 | 10 | 15>(10);
  const [routineSecondsLeft, setRoutineSecondsLeft] = useState<number | null>(null);
  const [routineDoneOpen, setRoutineDoneOpen] = useState(false);
  const [routineDurationUnlocked, setRoutineDurationUnlocked] = useState(false);
  const pendingRoutineDurationRef = useRef<5 | 10 | 15 | null>(null);
  const pendingChildSwitchRef = useRef<string | null>(null);

  useEffect(() => {
    if (token) setAdultGateVerified(true);
  }, [token]);

  useEffect(() => {
    if (routineSecondsLeft === null || routineSecondsLeft <= 0 || routineDoneOpen) return;
    const id = setInterval(() => {
      setRoutineSecondsLeft(prev => (prev !== null && prev > 0 ? prev - 1 : prev));
    }, 1000);
    return () => clearInterval(id);
  }, [routineDoneOpen, routineSecondsLeft]);

  useEffect(() => {
    if (routineSecondsLeft !== 0 || routineDoneOpen) return;
    mediaControlsRef.current.stopRecording();
    mediaControlsRef.current.stopModelAudio();
    if (childViewMode === 'games') setChildViewMode('overview');
    setRoutineDoneOpen(true);
  }, [childViewMode, mediaControlsRef, routineDoneOpen, routineSecondsLeft, setChildViewMode]);

  const resetRoutineAndGateOnLogout = useCallback(() => {
    setGuardianPanelUnlocked(false);
    setRoutineSecondsLeft(null);
    setRoutineDoneOpen(false);
    setRoutineDurationUnlocked(false);
    pendingRoutineDurationRef.current = null;
    pendingChildSwitchRef.current = null;
    setPendingGateAction(null);
    setPendingAdultHref(null);
    setParentGateOpen(false);
  }, []);

  const switchChildProfile = useCallback(
    (nextId: string) => {
      const nextChild = childrenList.find(item => item.id === nextId);
      mediaControlsRef.current.clearRecordedAudioHistory();
      mediaControlsRef.current.resetPractice();
      setRoutineSecondsLeft(null);
      setRoutineDoneOpen(false);
      setRoutineDurationUnlocked(false);
      setChildId(nextId);
      setActiveChildId(nextId);
      if (!nextChild?.consentActive) setGuardianPanelUnlocked(true);
    },
    [childrenList, mediaControlsRef, setChildId],
  );

  const openGuardianFromCompact = useCallback(() => {
    setGuardianPanelUnlocked(true);
    setAdultGateVerified(true);
  }, []);

  const toggleGuardianPanel = useCallback(() => {
    setGuardianPanelUnlocked(prev => !prev);
    setAdultGateVerified(true);
  }, []);

  const toggleRoutineTimer = useCallback(() => {
    if (!routineDoneOpen) {
      setRoutineSecondsLeft(routineSecondsLeft !== null && routineSecondsLeft > 0 ? null : routineDurationMin * 60);
    }
  }, [routineDoneOpen, routineDurationMin, routineSecondsLeft]);

  const selectRoutineDuration = useCallback(
    (mins: 5 | 10 | 15) => {
      if (routineDurationUnlocked) {
        setRoutineDurationMin(mins);
        setRoutineSecondsLeft(mins * 60);
        setRoutineDoneOpen(false);
        return;
      }
      pendingRoutineDurationRef.current = mins;
      setPendingGateAction('ROUTINE_DURATION');
      setParentGateOpen(true);
    },
    [routineDurationUnlocked],
  );

  const requestRoutineContinueGate = useCallback(() => {
    setPendingGateAction('ROUTINE_CONTINUE');
    setParentGateOpen(true);
  }, []);

  const grantGamesAssentNow = useCallback(
    (setAssentDeclinedByChild: React.Dispatch<React.SetStateAction<Record<string, boolean>>>) => {
      if (!childId || consentBusy) return;
      const targetChildId = childId;
      setConsentBusy(true);
      setAssentDeclinedByChild(prev => ({ ...prev, [targetChildId]: false }));
      void callHomeApi<{ assentGrantedAt?: string | null }>(
        `/children/${targetChildId}/assent`,
        'PUT',
        { assentGranted: true },
        {},
        token,
      )
        .then(res => {
          if (!mountedRef.current) return;
          const grantedIso = res?.assentGrantedAt ?? new Date().toISOString();
          setChildren(items => items.map(it => (it.id === targetChildId ? { ...it, assentGrantedAt: grantedIso } : it)));
        })
        .catch(failure => {
          if (mountedRef.current) setError(friendlyPracticeError((failure as Error).message));
        })
        .finally(() => {
          if (mountedRef.current) setConsentBusy(false);
        });
    },
    [childId, consentBusy, mountedRef, setChildren, setConsentBusy, setError, token],
  );

  const handleGateVerified = useCallback(() => {
    setAdultGateVerified(true);
    if (pendingGateAction === 'ROUTINE_CONTINUE') {
      setRoutineDoneOpen(false);
      setRoutineSecondsLeft(null);
      setRoutineDurationUnlocked(true);
    } else if (pendingGateAction === 'ROUTINE_DURATION') {
      setRoutineDurationUnlocked(true);
      const chosenMins = pendingRoutineDurationRef.current;
      pendingRoutineDurationRef.current = null;
      if (chosenMins) {
        setRoutineDurationMin(chosenMins);
        setRoutineSecondsLeft(chosenMins * 60);
        setRoutineDoneOpen(false);
      }
    } else if (pendingGateAction === 'GUARDIAN_PANEL') {
      if (pendingChildSwitchRef.current) {
        mediaControlsRef.current.resetPractice();
        selectedChildIdRef.current = pendingChildSwitchRef.current;
        setChildId(pendingChildSwitchRef.current);
        pendingChildSwitchRef.current = null;
      }
      setGuardianPanelUnlocked(true);
    } else {
      pendingChildSwitchRef.current = null;
      const targetHref = pendingAdultHref ?? (personRole ? getDefaultWorkspaceHref(personRole) : '/workspace');
      setPendingGateAction(null);
      setPendingAdultHref(null);
      setParentGateOpen(false);
      onNavigate(targetHref);
      return;
    }
    setPendingGateAction(null);
    setPendingAdultHref(null);
    setParentGateOpen(false);
  }, [mediaControlsRef, onNavigate, pendingAdultHref, pendingGateAction, personRole, selectedChildIdRef, setChildId]);

  const handleGateCancel = useCallback(() => {
    pendingChildSwitchRef.current = null;
    pendingRoutineDurationRef.current = null;
    setPendingGateAction(null);
    setPendingAdultHref(null);
    setParentGateOpen(false);
  }, []);

  return {
    parentGateOpen, setParentGateOpen, pendingAdultHref, setPendingAdultHref,
    guardianPanelUnlocked, setGuardianPanelUnlocked, pendingGateAction, setPendingGateAction,
    routineDurationMin, routineSecondsLeft, setRoutineSecondsLeft,
    routineDoneOpen, setRoutineDoneOpen, setRoutineDurationUnlocked,
    resetRoutineAndGateOnLogout, switchChildProfile, openGuardianFromCompact,
    toggleGuardianPanel, toggleRoutineTimer, selectRoutineDuration,
    requestRoutineContinueGate, grantGamesAssentNow, handleGateVerified, handleGateCancel,
  };
}
