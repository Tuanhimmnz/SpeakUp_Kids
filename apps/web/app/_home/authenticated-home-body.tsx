'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import type { CurriculumStageType, ExerciseSnapshot } from '@speakup/contracts';
import { isAdminConsoleRole } from '../_ui/app-shell';
import {
  ChildPracticeView,
  type SessionRecordedClip,
} from '../_ui/child-practice-view';
import { OnboardingWizard } from '../_ui/onboarding-wizard';
import type { AdventureIslandId } from '../_ui/vietnamese-voice-catalog';
import { ChildToolbarAndRoutine } from './child-toolbar-and-routine';

const ChildCatalogDeckSection = dynamic(() =>
  import('./child-catalog-deck-section').then(m => m.ChildCatalogDeckSection),
);
import { AdminHomeBanner } from './home-header-actions';
import {
  HOME_API_URL,
  type ChildExperienceTab,
  type HomeAttempt,
  type HomeChild,
  type HomeProgress,
  type HomeUser,
} from './home-types';

export interface AuthenticatedHomeBodyProps {
  readonly token: string;
  readonly person: HomeUser | null;
  readonly childrenList: HomeChild[];
  readonly child: HomeChild | undefined;
  readonly childId: string;
  readonly nickname: string;
  readonly exercises: ExerciseSnapshot[];
  readonly childPracticeExercises: ExerciseSnapshot[];
  readonly exerciseId: string;
  readonly exercise: ExerciseSnapshot | undefined;
  readonly childViewMode: ChildExperienceTab;
  readonly showOnboardingWizard: boolean;
  readonly guardianPanelUnlocked: boolean;
  readonly unlockedStickerCount: number;
  readonly routineDurationMin: 5 | 10 | 15;
  readonly routineSecondsLeft: number | null;
  readonly routineDoneOpen: boolean;
  readonly parentToolsDetailsRef: React.RefObject<HTMLDetailsElement | null>;
  readonly stage: string;
  readonly seconds: number;
  readonly busy: boolean;
  readonly consentBusy: boolean;
  readonly unconfirmedRevocations: Set<string>;
  readonly assentDeclined: boolean;
  readonly playingModelAudio: boolean;
  readonly playingPreviewId: string | null;
  readonly speakerTailCooldown: boolean;
  readonly hasActiveSession: boolean;
  readonly canRecover: boolean;
  readonly sessionNotice: string;
  readonly attempt: HomeAttempt | null;
  readonly progress: HomeProgress | null;
  readonly localRecordedAudioUrl: string | null;
  readonly recentRecordings: SessionRecordedClip[];
  readonly playbackRate: 0.8 | 1;
  readonly activeAudioEl: HTMLAudioElement | null;
  readonly activeRecordStream: MediaStream | null;
  readonly catalogWorldFilter: 'all' | AdventureIslandId;
  readonly catalogPageIdx: number;
  readonly onLogout: () => void;
  readonly onSelectChildViewMode: (mode: ChildExperienceTab) => void;
  readonly onToggleRoutineTimer: () => void;
  readonly onSelectRoutineDuration: (mins: 5 | 10 | 15) => void;
  readonly onRequestRoutineContinueGate: () => void;
  readonly onSelectChild: (nextId: string) => void;
  readonly onChangeNickname: (val: string) => void;
  readonly onCreateChild: (
    band?: '4-6' | '7-8',
    pairs?: string[],
    options?: { learnerProfile?: 'NORTH_STANDARD' | 'ETHNIC_MINORITY'; dailyGoalMinutes?: 5 | 10 | 15 },
  ) => void;
  readonly onUpdateChildFocusPairs: (targetId: string, pairs: string[]) => void;
  readonly onConsent: (granted: boolean) => void;
  readonly onOpenWorkspace: () => void;
  readonly onChangePlaybackRate: (rate: 0.8 | 1) => void;
  readonly onOpenLibrary: () => void;
  readonly onLaunchGameWithCurrentDeck: (ctx: {
    stage?: CurriculumStageType;
    pairFocus?: string | null;
    exerciseIds?: string[];
  }) => void;
  readonly onSelectExercise: (nextExId: string) => void;
  readonly onPlayModelPrompt: () => void;
  readonly onStopModelAudio: () => void;
  readonly onToggleRecord: () => void;
  readonly onRecover: () => void;
  readonly onCloseSession: (action: 'completion' | 'cancellation') => void;
  readonly onUpdateChildAssent: (granted: boolean) => Promise<boolean>;
  readonly onChangeWorldFilter: (world: 'all' | AdventureIslandId) => void;
  readonly onChangePageIdx: (idx: number) => void;
  readonly onPracticeCatalogExercise: (nextExId: string) => void;
  readonly onPlayPreview: (item: ExerciseSnapshot) => void;
}

export function AuthenticatedHomeBody(props: AuthenticatedHomeBodyProps) {
  const {
    token, person, childrenList, child, childId, nickname, exercises, childPracticeExercises,
    exerciseId, exercise, childViewMode, showOnboardingWizard, guardianPanelUnlocked,
    unlockedStickerCount, routineDurationMin, routineSecondsLeft, routineDoneOpen,
    parentToolsDetailsRef, stage, seconds, busy, consentBusy, unconfirmedRevocations,
    assentDeclined, playingModelAudio, playingPreviewId, speakerTailCooldown,
    hasActiveSession, canRecover, sessionNotice, attempt, progress, localRecordedAudioUrl,
    recentRecordings, playbackRate, activeAudioEl, activeRecordStream,
    catalogWorldFilter, catalogPageIdx,
  } = props;

  const isAdmin = isAdminConsoleRole(person?.role);
  const toolbarChild: HomeChild | undefined =
    child ??
    (isAdmin
      ? {
          id: '',
          nickname: 'Quản trị',
          ageBand: '4-6',
          consentActive: true,
          focusPhonemePairs: ['l/n'],
          dataEpoch: 1,
        }
      : undefined);
  const showMainStage =
    childViewMode === 'overview' ||
    childViewMode === 'focus' ||
    showOnboardingWizard ||
    (!isAdmin && !child?.consentActive);

  return (
    <div className="child-focused-main">
      <h1 className="sr-only">Không gian luyện nói tiếng Việt SpeakUp Kids</h1>

      {toolbarChild && (isAdmin || child?.consentActive) && (
        <ChildToolbarAndRoutine
          child={toolbarChild}
          childViewMode={childViewMode}
          unlockedStickerCount={unlockedStickerCount}
          routineDurationMin={routineDurationMin}
          routineSecondsLeft={routineSecondsLeft}
          routineDoneOpen={routineDoneOpen}
          parentToolsDetailsRef={parentToolsDetailsRef}
          onSelectChildViewMode={props.onSelectChildViewMode}
          onToggleRoutineTimer={props.onToggleRoutineTimer}
          onSelectRoutineDuration={props.onSelectRoutineDuration}
          onRequestRoutineContinueGate={props.onRequestRoutineContinueGate}
        />
      )}

      {showMainStage && (
        <div className={showOnboardingWizard ? 'workspace' : ''} id="onboarding-section">
          {showOnboardingWizard && (
            <OnboardingWizard
              childrenList={childrenList}
              childId={childId}
              nickname={nickname}
              busy={busy}
              consentBusy={consentBusy}
              unconfirmedRevocations={unconfirmedRevocations}
              onSelectChild={props.onSelectChild}
              onChangeNickname={props.onChangeNickname}
              onCreateChild={props.onCreateChild}
              onUpdateChildFocusPairs={props.onUpdateChildFocusPairs}
              onConsent={props.onConsent}
              onOpenParentGate={props.onOpenWorkspace}
              onLogout={props.onLogout}
            />
          )}

          {(childViewMode === 'overview' || childViewMode === 'focus' || (!isAdmin && !child?.consentActive)) && (
            <ChildPracticeView
              childId={childId}
              childAgeBand={child?.ageBand}
              childAssentGrantedAt={child?.assentGrantedAt ?? null}
              childAssentDeclined={assentDeclined}
              exercises={childPracticeExercises}
              exerciseId={exerciseId}
              exercise={exercise}
              stage={stage}
              seconds={seconds}
              busy={busy}
              consentActive={child ? Boolean(child.consentActive) : true}
              consentBusy={consentBusy}
              playingModelAudio={playingModelAudio}
              speakerTailCooldown={speakerTailCooldown}
              hasActiveSession={hasActiveSession}
              canRecover={canRecover}
              sessionNotice={sessionNotice}
              attempt={attempt}
              progress={progress}
              focusMode={childViewMode === 'focus'}
              guardianUnlocked={guardianPanelUnlocked}
              supervisingAdultMode={guardianPanelUnlocked || isAdmin || !child}
              localRecordedAudioUrl={localRecordedAudioUrl}
              recentRecordings={recentRecordings}
              playbackRate={playbackRate}
              modelAudioElement={activeAudioEl}
              recordingStream={activeRecordStream}
              apiUrl={HOME_API_URL}
              authToken={token}
              onChangePlaybackRate={props.onChangePlaybackRate}
              onOpenLibrary={props.onOpenLibrary}
              onLaunchGameWithCurrentDeck={props.onLaunchGameWithCurrentDeck}
              onSelectExercise={props.onSelectExercise}
              onPlayModelPrompt={props.onPlayModelPrompt}
              onStopModelAudio={props.onStopModelAudio}
              onToggleRecord={props.onToggleRecord}
              onRecover={props.onRecover}
              onCloseSession={props.onCloseSession}
              onUpdateChildAssent={props.onUpdateChildAssent}
              onEnableChildConsentNow={child && !child.consentActive ? () => props.onConsent(true) : undefined}
            />
          )}
        </div>
      )}

      {isAdmin && (
        <AdminHomeBanner
          role={person?.role}
          exerciseCount={exercises.length}
          onLogout={props.onLogout}
        />
      )}

      {child?.consentActive && childViewMode === 'catalog' && (
        <ChildCatalogDeckSection
          apiUrl={HOME_API_URL}
          exercises={exercises}
          exerciseId={exerciseId}
          catalogWorldFilter={catalogWorldFilter}
          catalogPageIdx={catalogPageIdx}
          playingPreviewId={playingPreviewId}
          playingModelAudio={playingModelAudio}
          onChangeWorldFilter={props.onChangeWorldFilter}
          onChangePageIdx={props.onChangePageIdx}
          onSelectExerciseForPage={props.onSelectExercise}
          onPracticeExercise={props.onPracticeCatalogExercise}
          onPlayPreview={props.onPlayPreview}
          onOpenAdultLibrary={props.onOpenLibrary}
        />
      )}
    </div>
  );
}
