'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import type {
  CurriculumStageType,
  ExerciseSnapshot,
  GamePairFocusValue,
} from '@speakup/contracts';
import { ParentGateModal } from '../components/ui-kit';
import { PopIcon } from '../_ui/icons';

const PracticePlanPanel = dynamic(() =>
  import('../PracticePlanPanel').then(m => m.PracticePlanPanel),
);
const SpeechGamesHub = dynamic(() =>
  import('../components/speech-games').then(m => m.SpeechGamesHub),
);
const StickerAlbumSection = dynamic(() =>
  import('../components/ui-kit').then(m => m.StickerAlbumSection),
);
const AdventureMapView = dynamic(() =>
  import('../_ui/adventure-map-view').then(m => m.AdventureMapView),
);
import {
  normalizeRawPairToGamePairFocus,
  resolvePrimaryGamePairFocus,
} from '../_ui/use-active-child-profile';
import type {
  ChildExperienceTab,
  GameLaunchContext,
  HomeChild,
} from './home-types';

type HubPairFocus = GamePairFocusValue | undefined;

export function ChildSecondaryTabs({
  apiUrl,
  token,
  child,
  childViewMode,
  exercises,
  exerciseId,
  busy,
  consentBusy,
  playingModelAudio,
  playingPreviewId,
  gameLaunchContext,
  unlockedStickerIds,
  totalCompletedSessions,
  parentGateOpen,
  onChoosePlanExercise,
  onPreviewSample,
  onStartAdventureStation,
  onLaunchStageGame,
  onGrantGamesAssentNow,
  onBackToOverview,
  onGateVerified,
  onGateCancel,
}: {
  readonly apiUrl: string;
  readonly token: string;
  readonly child: HomeChild | undefined;
  readonly childViewMode: ChildExperienceTab;
  readonly exercises: ExerciseSnapshot[];
  readonly exerciseId: string;
  readonly busy: boolean;
  readonly consentBusy: boolean;
  readonly playingModelAudio: boolean;
  readonly playingPreviewId: string | null;
  readonly gameLaunchContext: GameLaunchContext;
  readonly unlockedStickerIds: string[];
  readonly totalCompletedSessions: number;
  readonly parentGateOpen: boolean;
  readonly onChoosePlanExercise: (chosen: ExerciseSnapshot) => void;
  readonly onPreviewSample: (item: ExerciseSnapshot) => void;
  readonly onStartAdventureStation: (nextExId: string) => void;
  readonly onLaunchStageGame: (stage: CurriculumStageType) => void;
  readonly onGrantGamesAssentNow: () => void;
  readonly onBackToOverview: () => void;
  readonly onGateVerified: () => void;
  readonly onGateCancel: () => void;
}) {
  const initialPairFocus: HubPairFocus =
    normalizeRawPairToGamePairFocus(gameLaunchContext.pairFocus) ??
    (child
      ? resolvePrimaryGamePairFocus({
          learnerProfile: child.learnerProfile ?? 'NORTH_STANDARD',
          focusPhonemePairs: child.focusPhonemePairs ?? [],
        })
      : undefined);

  return (
    <>
      {child?.consentActive && childViewMode === 'plan' && (
        <section
          className="panel child-plan-panel"
          aria-label="Kế hoạch luyện nói hôm nay"
          data-testid="child.plan.view"
        >
          <PracticePlanPanel
            key={child.id}
            token={token}
            childId={child.id}
            focusPhonemePairs={child.focusPhonemePairs}
            disabled={busy}
            childMode={true}
            compact={true}
            onChoose={onChoosePlanExercise}
          />
        </section>
      )}

      {child?.consentActive && childViewMode === 'adventure' && (
        <AdventureMapView
          exercises={exercises}
          selectedExerciseId={exerciseId}
          childCurrentStage={child.currentStage ?? null}
          focusPhonemePairs={child.focusPhonemePairs}
          apiUrl={apiUrl}
          playingSampleId={playingModelAudio ? playingPreviewId : null}
          onPreviewSample={onPreviewSample}
          onStartStation={onStartAdventureStation}
          onLaunchStageGame={onLaunchStageGame}
        />
      )}

      {token && (child ? child.consentActive : true) && childViewMode === 'games' && (
        <div id="games-section" data-testid="child.games.view">
          {child && child.ageBand === '7-8' && !child.assentGrantedAt ? (
            <section className="panel" role="status" data-testid="child.games.assent-required">
              <h3>Cần sự đồng thuận của con trước khi mở Góc Trò Chơi</h3>
              <p className="muted">
                Với lứa tuổi 7–8, con được hỏi ý kiến riêng trước khi bắt đầu hoạt động giọng nói.
                Con bấm nút bên dưới cùng ba mẹ để mở ngay Góc Trò Chơi nhé!
              </p>
              <div className="actions mt-12">
                <button
                  type="button"
                  className="pop-btn pop-btn-primary pop-btn-lg"
                  style={{ minHeight: 56 }}
                  disabled={consentBusy}
                  onClick={onGrantGamesAssentNow}
                  data-testid="child.games.grant-assent-now"
                >
                  <PopIcon name="sparkles" size={18} />
                  <span>Con sẵn sàng! Mở Góc Trò Chơi</span>
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={onBackToOverview}
                  data-testid="child.games.goto-assent"
                >
                  Quay về xác nhận đồng thuận
                </button>
              </div>
            </section>
          ) : (
            <SpeechGamesHub
              key={`${child?.id ?? 'trial'}:${gameLaunchContext.stage ?? ''}:${initialPairFocus ?? ''}:${(gameLaunchContext.exerciseIds ?? []).join(',')}`}
              apiUrl={apiUrl}
              token={token}
              childId={child?.id ?? ''}
              childNickname={child?.nickname ?? 'Thử giọng'}
              childAgeBand={child?.ageBand ?? '4-6'}
              learnerProfile={child?.learnerProfile}
              consentActive={child ? child.consentActive : true}
              focusPhonemePairs={child?.focusPhonemePairs}
              initialStage={gameLaunchContext.stage ?? child?.currentStage ?? undefined}
              initialPairFocus={initialPairFocus}
              initialExerciseIds={gameLaunchContext.exerciseIds}
              fallbackExercises={exercises}
            />
          )}
        </div>
      )}

      {token && child?.consentActive && childViewMode === 'stickers' && (
        <div className="child-stickers-view-wrap" data-testid="child.stickers.view">
          <StickerAlbumSection
            unlockedIds={unlockedStickerIds}
            totalSessions={totalCompletedSessions}
          />
        </div>
      )}

      <ParentGateModal
        open={parentGateOpen}
        onVerified={onGateVerified}
        onCancel={onGateCancel}
      />
    </>
  );
}
