'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { shuffleDeckDeterministic, type ExerciseSnapshot } from '@speakup/contracts';
import {
  AppFooter,
  AppHeader,
  canRoleAccessChildren,
  getDefaultWorkspaceHref,
  isAdminConsoleRole,
} from './_ui/app-shell';
import { buildChildFocusedPracticeDeck } from './_ui/child-practice-view';
import { friendlyPracticeError } from './_ui/error-messages';
import { PopIcon } from './_ui/icons';
import { runWithViewTransition } from './_ui/pop-primitives';
import {
  clearAppSession,
  getActiveChildId,
  getAppSession,
  setActiveChildId,
  setAdultGateVerified,
  setAppSession,
} from './_ui/session-store';
import {
  type AdventureIslandId,
  hasQuickTryMinimalContrast,
} from './_ui/vietnamese-voice-catalog';
const AuthenticatedHomeBody = dynamic(() => import('./_home/authenticated-home-body').then(m => m.AuthenticatedHomeBody));
const ChildSecondaryTabs = dynamic(() => import('./_home/child-secondary-tabs').then(m => m.ChildSecondaryTabs));
import { GuestLandingSections } from './_home/guest-landing-sections';
import {
  GUEST_QUICK_TRY_CARDS_BY_GROUP,
  GUEST_QUICK_TRY_GROUPS,
} from './_home/guest-quick-try-data';
import { HomeHeaderRightActions } from './_home/home-header-actions';
import {
  HOME_API_URL,
  callHomeApi,
  type ChildExperienceTab,
  type GameLaunchContext,
  type GuestQuickTryGroupId,
  type HomeChild,
  type HomeUser,
  type PendingGateAction,
} from './_home/home-types';
import { useHomeAccountBootstrap } from './_home/use-home-account-bootstrap';
import { usePracticeRecorder } from './_home/use-practice-recorder';
import { useSampleAudioPlayer } from './_home/use-sample-audio-player';

export type { ChildExperienceTab, GuestQuickTryGroupId };

export default function Home() {
  const router = useRouter();
  const initialSession = getAppSession();
  const [token, setToken] = useState(initialSession.token);
  const [person, setPerson] = useState<HomeUser | null>(initialSession.user);
  const [nickname, setNickname] = useState('');
  const [children, setChildren] = useState<HomeChild[]>([]);
  const [childId, setChildId] = useState(() => getActiveChildId());
  const [exercises, setExercises] = useState<ExerciseSnapshot[]>([]);
  const [exerciseId, setExerciseId] = useState('');
  const [error, setError] = useState('');
  const [consentBusy, setConsentBusy] = useState(false);
  const [accountBusy, setAccountBusy] = useState(false);
  const [parentGateOpen, setParentGateOpen] = useState(false);
  const [pendingAdultHref, setPendingAdultHref] = useState<string | null>(null);
  const [guardianPanelUnlocked, setGuardianPanelUnlocked] = useState(false);
  const [pendingGateAction, setPendingGateAction] = useState<PendingGateAction>(null);
  const [routineDurationMin, setRoutineDurationMin] = useState<5 | 10 | 15>(10);
  const [routineSecondsLeft, setRoutineSecondsLeft] = useState<number | null>(null);
  const [routineDoneOpen, setRoutineDoneOpen] = useState(false);
  const [routineDurationUnlocked, setRoutineDurationUnlocked] = useState(false);
  const [activeNavId, setActiveNavId] = useState('practice');
  const [childViewMode, setChildViewMode] = useState<ChildExperienceTab>('overview');
  const [gameLaunchContext, setGameLaunchContext] = useState<GameLaunchContext>({});
  const [homeQuickTryGroup, setHomeQuickTryGroup] = useState<GuestQuickTryGroupId>('ln');
  const [homeDeckShuffleSeed, setHomeDeckShuffleSeed] = useState(0);
  const [catalogWorldFilter, setCatalogWorldFilter] = useState<'all' | AdventureIslandId>('all');
  const [catalogPageIdx, setCatalogPageIdx] = useState(0);
  const pendingRoutineDurationRef = useRef<5 | 10 | 15 | null>(null);
  const parentToolsDetailsRef = useRef<HTMLDetailsElement | null>(null);
  const pendingChildSwitchRef = useRef<string | null>(null);
  const selectedChildIdRef = useRef('');
  const tokenRef = useRef(initialSession.token);
  const mounted = useRef(true);
  const refreshStickersRef = useRef<(targetId: string, cred?: string) => Promise<void>>(async () => undefined);

  selectedChildIdRef.current = childId;
  tokenRef.current = token;
  const child = children.find(item => item.id === childId);
  const exercise = exercises.find(item => item.id === exerciseId);

  const activeQuickTryGroupMeta = useMemo(
    () => GUEST_QUICK_TRY_GROUPS.find(item => item.slug === homeQuickTryGroup) ?? GUEST_QUICK_TRY_GROUPS[0]!,
    [homeQuickTryGroup],
  );

  const playableHeroDeck = useMemo(() => {
    const livePairs = exercises.filter(
      item =>
        Boolean(item.modelAudio) &&
        item.interactionMode !== 'PICTURE_NAMING' &&
        Boolean(item.minimalPairText) &&
        activeQuickTryGroupMeta.pairKeys.includes(item.phonologicalPair ?? '') &&
        hasQuickTryMinimalContrast(item.targetText, item.minimalPairText, item.phonologicalPair),
    );
    if (livePairs.length >= 4) {
      const ordered = homeDeckShuffleSeed > 0 ? shuffleDeckDeterministic(livePairs, homeDeckShuffleSeed) : livePairs;
      return ordered.slice(0, 4);
    }
    const fallbackDeck = GUEST_QUICK_TRY_CARDS_BY_GROUP[homeQuickTryGroup];
    return homeDeckShuffleSeed > 0 ? shuffleDeckDeterministic([...fallbackDeck], homeDeckShuffleSeed) : [...fallbackDeck];
  }, [activeQuickTryGroupMeta.pairKeys, exercises, homeDeckShuffleSeed, homeQuickTryGroup]);

  const [stageProxy, setStageProxy] = useState('IDLE');
  const [noticeProxy, setNoticeProxy] = useState('');
  const busyProxy = consentBusy || accountBusy || !['IDLE', 'FEEDBACK', 'INTERRUPTED', 'ERROR'].includes(stageProxy);

  const audioPlayer = useSampleAudioPlayer({
    apiUrl: HOME_API_URL, token, child, childId, exercises, exerciseId, exercise,
    stage: stageProxy, busy: busyProxy, routineDoneOpen, childViewMode,
    playableHeroDeck, mountedRef: mounted,
    onSelectExerciseId: setExerciseId, onSessionNotice: setNoticeProxy,
  });

  const [assentDeclinedProxy, setAssentDeclinedProxy] = useState<Record<string, boolean>>({});
  const recorderState = usePracticeRecorder({
    token, tokenRef, child, childId, selectedChildIdRef, exercise, exerciseId,
    consentBusy, accountBusy, routineDoneOpen,
    playingModelAudio: audioPlayer.playingModelAudio,
    speakerTailCooldown: audioPlayer.speakerTailCooldown,
    assentDeclinedByChild: assentDeclinedProxy,
    samplePlaybackRef: audioPlayer.samplePlaybackRef,
    mountedRef: mounted, stopModelAudio: audioPlayer.stopModelAudio,
    refreshStickers: (targetId, cred) => refreshStickersRef.current(targetId, cred),
    onAssentAutoGranted: (targetId, grantedAt) => {
      setChildren(items => items.map(it => (it.id === targetId ? { ...it, assentGrantedAt: grantedAt } : it)));
    },
    onError: setError,
  });

  useEffect(() => { setStageProxy(recorderState.stage); }, [recorderState.stage]);
  useEffect(() => {
    if (noticeProxy) { recorderState.setSessionNotice(noticeProxy); setNoticeProxy(''); }
  }, [noticeProxy, recorderState]);

  const account = useHomeAccountBootstrap({
    token, tokenRef, person, setPerson, childrenList: children, setChildren, childId, setChildId,
    selectedChildIdRef, exercises, setExercises, exerciseId, setExerciseId, nickname, setNickname,
    consentBusy, setConsentBusy, setAccountBusy, guardianPanelUnlocked, setGuardianPanelUnlocked,
    setRoutineDurationUnlocked, setRoutineSecondsLeft, setRoutineDoneOpen, setChildViewMode,
    setActiveNavId, setGameLaunchContext, setError, parentToolsDetailsRef, mountedRef: mounted,
    stopRecording: recorderState.stopRecording, resetPractice: recorderState.resetPractice,
    clearRecordedAudioHistory: recorderState.clearRecordedAudioHistory,
    releaseModelAudio: audioPlayer.releaseModelAudio,
    unfinishedPracticeRef: recorderState.unfinishedPracticeRef,
    saveUnfinishedPracticeRef: recorderState.saveUnfinishedPracticeRef,
    cancelUnfinishedPracticeKeepalive: recorderState.cancelUnfinishedPracticeKeepalive,
    uploadBytesRef: recorderState.uploadBytesRef,
    reservationKeyRef: recorderState.reservationKeyRef,
    currentAttemptRef: recorderState.currentAttemptRef,
  });
  refreshStickersRef.current = account.refreshStickers;

  useEffect(() => { setAssentDeclinedProxy(account.assentDeclinedByChild); }, [account.assentDeclinedByChild]);
  useEffect(() => { if (token) setAdultGateVerified(true); }, [token]);

  useEffect(() => {
    if (routineSecondsLeft === null || routineSecondsLeft <= 0 || routineDoneOpen) return;
    const id = setInterval(() => {
      setRoutineSecondsLeft(prev => (prev !== null && prev > 0 ? prev - 1 : prev));
    }, 1000);
    return () => clearInterval(id);
  }, [routineDoneOpen, routineSecondsLeft]);

  useEffect(() => {
    if (routineSecondsLeft !== 0 || routineDoneOpen) return;
    recorderState.stopRecording();
    audioPlayer.stopModelAudio();
    if (childViewMode === 'games') setChildViewMode('overview');
    setRoutineDoneOpen(true);
  }, [audioPlayer, childViewMode, recorderState, routineDoneOpen, routineSecondsLeft]);

  const childPracticeExercises = useMemo(
    () => (isAdminConsoleRole(person?.role) ? exercises : buildChildFocusedPracticeDeck(exercises, child?.focusPhonemePairs, exerciseId)),
    [child?.focusPhonemePairs, exerciseId, exercises, person?.role],
  );

  function logout() {
    account.accountGenerationRef.current++; account.accountPendingRef.current = false;
    setAccountBusy(false); setConsentBusy(false); account.setUnconfirmedRevocations(new Set());
    clearAppSession(); recorderState.clearRecordedAudioHistory(); recorderState.resetPractice();
    audioPlayer.releaseModelAudio(); account.setUnlockedStickerIds([]); account.setTotalCompletedSessions(0);
    setGuardianPanelUnlocked(false); setRoutineSecondsLeft(null); setRoutineDoneOpen(false);
    setRoutineDurationUnlocked(false); pendingRoutineDurationRef.current = null;
    setPendingGateAction(null); setPendingAdultHref(null); setParentGateOpen(false);
    setChildViewMode('overview'); setToken(''); setPerson(null); setChildren([]);
    setChildId(''); setExercises([]); setExerciseId(''); setNickname(''); setError('');
  }

  function revealGuestAuthCard(tab: 'login' | 'register') {
    if (typeof document === 'undefined') return;
    const tabButton = document.querySelector<HTMLButtonElement>(`[data-testid="home.auth.tab.${tab}"]`);
    if (tabButton && tabButton.getAttribute('aria-selected') !== 'true') tabButton.click();
    account.scrollToSectionCleanly('home-auth-section');
    if (tab === 'login' && typeof window !== 'undefined') {
      window.requestAnimationFrame(() => {
        document.querySelector<HTMLInputElement>('#home-auth-section input[type="email"]')?.focus({ preventScroll: true });
      });
    }
  }

  const isChildPracticeProtected = Boolean(token && canRoleAccessChildren(person?.role) && child?.consentActive);
  const showOnboardingWizard = Boolean(canRoleAccessChildren(person?.role) && (!child || !child.consentActive || guardianPanelUnlocked));
  const useCompactPracticeChrome = Boolean(isChildPracticeProtected && !guardianPanelUnlocked);
  const requestProtectedAdultRoute = useCallback((href: string) => router.push(href), [router]);

  const switchChildProfile = (nextId: string) => {
    const nextChild = children.find(item => item.id === nextId);
    recorderState.clearRecordedAudioHistory(); recorderState.resetPractice();
    setRoutineSecondsLeft(null); setRoutineDoneOpen(false); setRoutineDurationUnlocked(false);
    setChildId(nextId); setActiveChildId(nextId);
    if (!nextChild?.consentActive) setGuardianPanelUnlocked(true);
  };

  return (
    <main id="speakup-main-content" tabIndex={-1} data-testid="home.root">
      <AppHeader
        surface="home" userRole={person?.role} userEmail={person?.maskedEmail} activeNavId={activeNavId}
        compactChildHeader={useCompactPracticeChrome} hideRoleNav={useCompactPracticeChrome}
        rightAction={token && !isAdminConsoleRole(person?.role) ? (
          <HomeHeaderRightActions
            childrenList={children} childId={childId} busy={recorderState.busy}
            useCompactPracticeChrome={useCompactPracticeChrome} isChildPracticeProtected={isChildPracticeProtected}
            guardianPanelUnlocked={guardianPanelUnlocked} onSwitchChild={switchChildProfile}
            onOpenGuardianFromCompact={() => { setGuardianPanelUnlocked(true); setAdultGateVerified(true); }}
            onToggleGuardianPanel={() => { setGuardianPanelUnlocked(prev => !prev); setAdultGateVerified(true); }}
            onLogout={logout}
          />
        ) : undefined}
        onSelectNav={account.handleSelectNav}
      />

      {!token ? (
        <GuestLandingSections
          apiUrl={HOME_API_URL} exercises={exercises} exerciseId={exerciseId} exercise={exercise}
          playingModelAudio={audioPlayer.playingModelAudio} playingPreviewId={audioPlayer.playingPreviewId}
          playbackRate={audioPlayer.playbackRate} homeQuickTryGroup={homeQuickTryGroup}
          playableHeroDeck={playableHeroDeck} activeQuickTryGroupMeta={activeQuickTryGroupMeta}
          onGuestHeroStart={() => revealGuestAuthCard('register')} onRevealLogin={() => revealGuestAuthCard('login')}
          onAuthenticated={accessToken => { setError(''); setAppSession(accessToken, null, true); setAdultGateVerified(true); setToken(accessToken); }}
          onChangeQuickTryGroup={nextGroup => { audioPlayer.stopModelAudio(); runWithViewTransition(() => setHomeQuickTryGroup(nextGroup)); }}
          onShuffleDeck={() => { audioPlayer.stopModelAudio(); runWithViewTransition(() => setHomeDeckShuffleSeed(prev => (prev === 0 ? 101 : prev + 7))); }}
          onSelectExercise={setExerciseId} onPlayExercise={item => audioPlayer.playModelPrompt({ targetExercise: item })}
        />
      ) : (
        <AuthenticatedHomeBody
          token={token} person={person} childrenList={children} child={child} childId={childId}
          nickname={nickname} exercises={exercises} childPracticeExercises={childPracticeExercises}
          exerciseId={exerciseId} exercise={exercise} childViewMode={childViewMode}
          showOnboardingWizard={showOnboardingWizard} guardianPanelUnlocked={guardianPanelUnlocked}
          unlockedStickerCount={account.unlockedStickerIds.length} routineDurationMin={routineDurationMin}
          routineSecondsLeft={routineSecondsLeft} routineDoneOpen={routineDoneOpen}
          parentToolsDetailsRef={parentToolsDetailsRef} stage={recorderState.stage} seconds={recorderState.seconds}
          busy={recorderState.busy} consentBusy={consentBusy} unconfirmedRevocations={account.unconfirmedRevocations}
          assentDeclined={Boolean(childId && account.assentDeclinedByChild[childId])}
          playingModelAudio={audioPlayer.playingModelAudio} playingPreviewId={audioPlayer.playingPreviewId}
          speakerTailCooldown={audioPlayer.speakerTailCooldown}
          hasActiveSession={Boolean(recorderState.currentSessionRef.current)}
          canRecover={Boolean(recorderState.currentAttemptRef.current || recorderState.reservationKeyRef.current)}
          sessionNotice={recorderState.sessionNotice} attempt={recorderState.attempt} progress={recorderState.progress}
          localRecordedAudioUrl={recorderState.localRecordedAudioUrl} recentRecordings={recorderState.recentRecordings}
          playbackRate={audioPlayer.playbackRate} activeAudioEl={audioPlayer.activeAudioEl}
          activeRecordStream={recorderState.activeRecordStream} catalogWorldFilter={catalogWorldFilter}
          catalogPageIdx={catalogPageIdx} onLogout={logout} onSelectChildViewMode={setChildViewMode}
          onToggleRoutineTimer={() => { if (!routineDoneOpen) setRoutineSecondsLeft(routineSecondsLeft !== null && routineSecondsLeft > 0 ? null : routineDurationMin * 60); }}
          onSelectRoutineDuration={mins => {
            if (routineDurationUnlocked) { setRoutineDurationMin(mins); setRoutineSecondsLeft(mins * 60); setRoutineDoneOpen(false); return; }
            pendingRoutineDurationRef.current = mins; setPendingGateAction('ROUTINE_DURATION'); setParentGateOpen(true);
          }}
          onRequestRoutineContinueGate={() => { setPendingGateAction('ROUTINE_CONTINUE'); setParentGateOpen(true); }}
          onSelectChild={switchChildProfile} onChangeNickname={setNickname}
          onCreateChild={(band, pairs, opts) => void account.createChild(band, pairs, opts)}
          onUpdateChildFocusPairs={(targetId, pairs) => void account.updateChildFocusPairs(targetId, pairs)}
          onConsent={granted => void account.consent(granted)}
          onOpenWorkspace={() => router.push(person?.role ? getDefaultWorkspaceHref(person.role) : '/workspace')}
          onChangePlaybackRate={audioPlayer.setPlaybackRate}
          onOpenLibrary={() => requestProtectedAdultRoute('/library')}
          onLaunchGameWithCurrentDeck={ctx => { audioPlayer.stopModelAudio(); setGameLaunchContext({ stage: ctx.stage, pairFocus: ctx.pairFocus, exerciseIds: ctx.exerciseIds }); setChildViewMode('games'); }}
          onSelectExercise={nextId => { recorderState.resetPractice(); setExerciseId(nextId); }}
          onPlayModelPrompt={() => audioPlayer.playModelPrompt()} onStopModelAudio={audioPlayer.stopModelAudio}
          onToggleRecord={() => {
            if (recorderState.stage === 'RECORDING') { if (recorderState.recorderRef.current?.state === 'recording') recorderState.recorderRef.current.stop(); return; }
            if (recorderState.stage === 'UPLOADING' || recorderState.stage === 'WAITING' || recorderState.pendingMicrophoneRef.current) return;
            void recorderState.record();
          }}
          onRecover={() => void recorderState.recover()} onCloseSession={action => void recorderState.closeSession(action)}
          onUpdateChildAssent={granted => account.updateChildAssent(granted)}
          onChangeWorldFilter={world => { setCatalogWorldFilter(world); setCatalogPageIdx(0); }}
          onChangePageIdx={setCatalogPageIdx}
          onPracticeCatalogExercise={nextId => { recorderState.resetPractice(); setExerciseId(nextId); setChildViewMode('focus'); }}
          onPlayPreview={item => audioPlayer.playModelPrompt({ targetExercise: item })}
        />
      )}

      {recorderState.sessionNotice && !(token && (childViewMode === 'overview' || childViewMode === 'focus' || !child?.consentActive || isAdminConsoleRole(person?.role))) && (
        <div role="status" className="session-complete-banner" data-testid="home.playback-notice">
          <span className="session-complete-icon" aria-hidden="true"><PopIcon name="sparkles" size={24} /></span>
          <span>{recorderState.sessionNotice}</span>
        </div>
      )}

      {error && <p role="alert" className="error" data-testid="home.error">{error}</p>}

      {(Boolean(token) || parentGateOpen) && <ChildSecondaryTabs
        apiUrl={HOME_API_URL}
        token={token}
        child={child}
        childViewMode={childViewMode}
        exercises={exercises}
        exerciseId={exerciseId}
        busy={recorderState.busy}
        consentBusy={consentBusy}
        playingModelAudio={audioPlayer.playingModelAudio}
        playingPreviewId={audioPlayer.playingPreviewId}
        gameLaunchContext={gameLaunchContext}
        unlockedStickerIds={account.unlockedStickerIds}
        totalCompletedSessions={account.totalCompletedSessions}
        parentGateOpen={parentGateOpen}
        onChoosePlanExercise={chosen => {
          recorderState.resetPractice();
          setExercises(items => (items.some(it => it.id === chosen.id) ? items.map(it => (it.id === chosen.id ? chosen : it)) : [...items, chosen]));
          setExerciseId(chosen.id); setChildViewMode('focus');
        }}
        onPreviewSample={item => audioPlayer.playModelPrompt({ targetExercise: item })}
        onStartAdventureStation={nextId => { recorderState.resetPractice(); setExerciseId(nextId); setChildViewMode('focus'); }}
        onLaunchStageGame={targetStage => { audioPlayer.stopModelAudio(); setGameLaunchContext({ stage: targetStage }); setChildViewMode('games'); }}
        onGrantGamesAssentNow={() => {
          if (!childId || consentBusy) return;
          const targetChildId = childId;
          setConsentBusy(true);
          account.setAssentDeclinedByChild(prev => ({ ...prev, [targetChildId]: false }));
          void callHomeApi<{ assentGrantedAt?: string | null }>(`/children/${targetChildId}/assent`, 'PUT', { assentGranted: true }, {}, token)
            .then(res => {
              if (!mounted.current) return;
              const grantedIso = res?.assentGrantedAt ?? new Date().toISOString();
              setChildren(items => items.map(it => (it.id === targetChildId ? { ...it, assentGrantedAt: grantedIso } : it)));
            })
            .catch(failure => { if (mounted.current) setError(friendlyPracticeError((failure as Error).message)); })
            .finally(() => { if (mounted.current) setConsentBusy(false); });
        }}
        onBackToOverview={() => setChildViewMode('overview')}
        onGateVerified={() => {
          setAdultGateVerified(true);
          if (pendingGateAction === 'ROUTINE_CONTINUE') {
            setRoutineDoneOpen(false); setRoutineSecondsLeft(null); setRoutineDurationUnlocked(true);
          } else if (pendingGateAction === 'ROUTINE_DURATION') {
            setRoutineDurationUnlocked(true);
            const chosenMins = pendingRoutineDurationRef.current; pendingRoutineDurationRef.current = null;
            if (chosenMins) { setRoutineDurationMin(chosenMins); setRoutineSecondsLeft(chosenMins * 60); setRoutineDoneOpen(false); }
          } else if (pendingGateAction === 'GUARDIAN_PANEL') {
            if (pendingChildSwitchRef.current) {
              recorderState.resetPractice(); selectedChildIdRef.current = pendingChildSwitchRef.current;
              setChildId(pendingChildSwitchRef.current); pendingChildSwitchRef.current = null;
            }
            setGuardianPanelUnlocked(true);
          } else {
            pendingChildSwitchRef.current = null;
            const targetHref = pendingAdultHref ?? (person?.role ? getDefaultWorkspaceHref(person.role) : '/workspace');
            setPendingGateAction(null); setPendingAdultHref(null); setParentGateOpen(false);
            router.push(targetHref);
            return;
          }
          setPendingGateAction(null); setPendingAdultHref(null); setParentGateOpen(false);
        }}
        onGateCancel={() => {
          pendingChildSwitchRef.current = null; pendingRoutineDurationRef.current = null;
          setPendingGateAction(null); setPendingAdultHref(null); setParentGateOpen(false);
        }}
      />}

      <AppFooter variant="home" onNavigateAdultHref={undefined} hideAdultLinks={useCompactPracticeChrome} />
    </main>
  );
}
