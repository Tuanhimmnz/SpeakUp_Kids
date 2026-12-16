'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  GAME_MESSAGES,
  POST_PLAYBACK_MUTE_MS,
  analyzeVietnameseSyllable,
  createGameTurnMachine,
  findLnFocusSyllableIndices,
  normalizeVietnameseText,
  type AdultGameDecisionValue,
  type GameLnTierValue,
  type GameTypeValue,
  type GameVoiceTurnResponseType,
} from '@speakup/contracts';
import { MascotBadge } from '../ui-kit';
import { preloadAudioUrls } from '../../_ui/audio-preloader';
import { resolveMediaHref } from '../../_ui/media-url';
import { PopIcon } from '../../_ui/icons';
import { AdultConfirmDock } from './adult-dock';
import { SpeechFlightScene } from './flight-scene';
import { ToneCrystalCanvas } from './tone-crystal-canvas';
import { StoryQuestStage } from './story-quest-stage';
import {
  formatLnDirectionLabel,
  selectLnParentTactileCoachingTip,
  type LnSessionTelemetrySnapshot,
} from './summary';
import type { VoiceInterimSnapshot, VoiceTelemetryFrame } from './voice-turn-recorder';

export type { LnSessionTelemetrySnapshot } from './summary';

export const MIRROR_PAUSE_GAP_MS = 280;
export const SLOW_MODEL_PLAYBACK_RATE = 0.78;
export const SLOW_KARAOKE_STEP_MS = 420;

export const G1_LN_TIER_OPTIONS: ReadonlyArray<{
  value: GameLnTierValue;
  shortLabel: string;
}> = [
  { value: 'L0_DISCRIMINATION', shortLabel: 'Mức 1 · Đôi tai Nón Lá' },
  { value: 'L1_WORD', shortLabel: 'Mức 2 · Gọi tên bảo vật' },
  { value: 'L2_MINIMAL_PAIR', shortLabel: 'Mức 3 · Cổng đôi N / L' },
  { value: 'L3_PHRASE', shortLabel: 'Mức 4 · Câu bay' },
];

import { resolveApiBaseUrl } from '../../_ui/api-url';
import {
  buildChildThreePartRetryHints,
  describeParentContrastLabelVi,
  describeParentPitchLabelVi,
  resolveSpeechGameStageShortcut,
  type ChildThreePartRetryHints,
  type SpeechGameStageShortcutAction,
} from './stage-shortcuts-and-hints';

export {
  buildChildThreePartRetryHints,
  describeParentContrastLabelVi,
  describeParentPitchLabelVi,
  resolveSpeechGameStageShortcut,
  type ChildThreePartRetryHints,
  type SpeechGameStageShortcutAction,
};

export interface LatestVoiceTurnSnapshot {
  targetExerciseId: string;
  targetText: string;
  response: GameVoiceTurnResponseType;
}

export function SpeechGameStage({
  activeGame,
  machineState,
  reducedMotion,
  childAgeBand,
  apiUrl = resolveApiBaseUrl(process.env.NEXT_PUBLIC_API_URL),
  sessionSaved,
  sessionSaveError,
  undoRemainingMs,
  detectorEvent,
  currentDbLevel,
  voiceTelemetry = null,
  voiceInterim = null,
  voiceAnalyzing = false,
  lastRecordedBlobUrl = null,
  lastVoiceResult = null,
  celebrationSeq = 0,
  foilDriftSeq = 0,
  lnTier = 'L2_MINIMAL_PAIR',
  lnSessionStats = null,
  tierSelectorSlot,
  onSelectLnTier,
  onOpenRunnerArcade,
  onTogglePause,
  onEarlyExit,
  onPlayAgain,
  onBackToHub,
  onRetrySaveSession,
  onAdultDecision,
  onUndo,
  onReplayPrompt,
  onReplaySlowPrompt,
  onSwitchToListeningTier,
  onSendVoiceNow,
  onPlayRecordedChildVoice,
  onMuteMicForPlayback,
  onReleaseMicPlaybackMute,
  onSelectStoryBranch,
}: {
  activeGame: GameTypeValue;
  machineState: ReturnType<typeof createGameTurnMachine>;
  reducedMotion: boolean;
  childAgeBand?: string;
  apiUrl?: string;
  sessionSaved: boolean;
  sessionSaveError?: boolean;
  undoRemainingMs: number;
  detectorEvent: string;
  currentDbLevel: number;
  voiceTelemetry?: VoiceTelemetryFrame | null;
  voiceInterim?: VoiceInterimSnapshot | null;
  voiceAnalyzing?: boolean;
  lastRecordedBlobUrl?: string | null;
  lastVoiceResult?: LatestVoiceTurnSnapshot | null;
  celebrationSeq?: number;
  foilDriftSeq?: number;
  lnTier?: GameLnTierValue;
  lnSessionStats?: LnSessionTelemetrySnapshot | null;
  tierSelectorSlot?: React.ReactNode;
  onSelectLnTier?: (tier: GameLnTierValue) => void;
  onOpenRunnerArcade?: () => void;
  onTogglePause: () => void;
  onEarlyExit: () => void;
  onPlayAgain: () => void;
  onBackToHub: () => void;
  onRetrySaveSession?: () => void;
  onAdultDecision: (decision: AdultGameDecisionValue, holdDurationMs: number) => void;
  onUndo: () => void;
  onReplayPrompt: () => void;
  onReplaySlowPrompt?: () => void;
  onSwitchToListeningTier?: () => void;
  onSendVoiceNow?: () => void;
  onPlayRecordedChildVoice?: () => void;
  onMuteMicForPlayback?: (durationMs: number) => void;
  onReleaseMicPlaybackMute?: (tailMs?: number) => void;
  onSelectStoryBranch?: (branchTargetText: string | null) => void;
}) {
  const currentTarget = machineState.targets[machineState.currentTargetIndex];
  const nextTarget = machineState.targets[machineState.currentTargetIndex + 1];
  const resolvedTargetImg = resolveMediaHref(apiUrl, currentTarget?.promptImage);
  const resolvedMinimalPairImg = resolveMediaHref(apiUrl, currentTarget?.minimalPairImage);
  const resolvedModelAudio = resolveMediaHref(apiUrl, currentTarget?.modelAudio);
  const resolvedMinimalPairAudio = resolveMediaHref(apiUrl, currentTarget?.minimalPairAudio);
  const nextResolvedModelAudio = resolveMediaHref(apiUrl, nextTarget?.modelAudio);
  const nextResolvedMinimalPairAudio = resolveMediaHref(apiUrl, nextTarget?.minimalPairAudio);

  useEffect(() => {
    preloadAudioUrls([
      resolvedModelAudio,
      resolvedMinimalPairAudio,
      nextResolvedModelAudio,
      nextResolvedMinimalPairAudio,
    ]);
  }, [
    nextResolvedMinimalPairAudio,
    nextResolvedModelAudio,
    resolvedMinimalPairAudio,
    resolvedModelAudio,
  ]);
  const targetInitialBadge: 'N' | 'L' | null = (() => {
    if (!currentTarget?.targetText) return null;
    const clean = normalizeVietnameseText(currentTarget.targetText).toLocaleLowerCase('vi-VN');
    const tokens = clean.split(/\s+/).filter(Boolean);
    const focusIdx = findLnFocusSyllableIndices(clean);
    const primaryTok = focusIdx.length > 0 ? tokens[focusIdx[0]!] : tokens[0];
    if (primaryTok) {
      const syl = analyzeVietnameseSyllable(primaryTok);
      if (syl.initial === 'n') return 'N';
      if (syl.initial === 'l') return 'L';
    }
    return null;
  })();
  const adultButtonsDisabled = machineState.phase !== 'WAIT_SPEECH';
  const hideChildTargetText = childAgeBand === '4-6' && Boolean(resolvedTargetImg);
  const showSkyCelebration =
    machineState.lastEffect !== 'NONE' || machineState.phase === 'SESSION_COMPLETE';

  const normalizedEnergy =
    machineState.mode === 'VOICE_AI_LIVE'
      ? (voiceTelemetry?.normalizedEnergy ?? 0)
      : Math.max(0, Math.min(1, (currentDbLevel + 65) / 55));
  const livePitchHz =
    machineState.mode === 'VOICE_AI_LIVE' ? (voiceTelemetry?.pitchHz ?? null) : null;
  const liveJawOpenness =
    machineState.mode === 'VOICE_AI_LIVE'
      ? Math.max(0, Math.min(1, voiceTelemetry?.jawOpenness ?? 0))
      : 0;
  const liveLipSpread =
    machineState.mode === 'VOICE_AI_LIVE'
      ? Math.max(0, Math.min(1, voiceTelemetry?.lipSpread ?? 0))
      : 0;
  const isVoiceSpeaking =
    machineState.mode === 'VOICE_AI_LIVE'
      ? Boolean(voiceTelemetry?.isSpeaking)
      : machineState.mode === 'SOLO_EFFORT' && detectorEvent === 'SPEAKING';

  const currentTargetVoiceResult =
    currentTarget && lastVoiceResult?.targetExerciseId === currentTarget.exerciseId
      ? lastVoiceResult.response
      : null;
  const interimTranscript = voiceInterim;

  const recentVoiceResponse = currentTargetVoiceResult;
  const resolvedMouthCoachImg =
    resolveMediaHref(apiUrl, recentVoiceResponse?.mouthAsset4d || currentTarget?.mouthAsset4d) ||
    '/assets/4d/mouth-l-alveolar-4d.png';

  const needsParentUnsureConfirm =
    machineState.mode === 'VOICE_AI_LIVE' &&
    Boolean(
      recentVoiceResponse &&
        (recentVoiceResponse.focusVerdict === 'UNSURE' || recentVoiceResponse.requiresAdultConfirm)
    );

  const showStepDownHelper =
    activeGame === 'G1' &&
    machineState.phase !== 'SESSION_COMPLETE' &&
    (machineState.consecutiveMissCount ?? 0) >= 3;

  const [mirrorPlaying, setMirrorPlaying] = useState(false);
  const mirrorEpochRef = useRef(0);
  const mirrorActiveRef = useRef(false);
  const mirrorAudioRef = useRef<HTMLAudioElement | null>(null);
  const mirrorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mirrorSafetyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [slowModelPlaying, setSlowModelPlaying] = useState(false);
  const [slowKaraokeIdx, setSlowKaraokeIdx] = useState<number | null>(null);
  const slowModelEpochRef = useRef(0);
  const slowModelActiveRef = useRef(false);
  const slowModelAudioRef = useRef<HTMLAudioElement | null>(null);
  const slowModelTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);

  const cancelSlowModelPlayback = useCallback(() => {
    slowModelEpochRef.current += 1;
    for (const timer of slowModelTimersRef.current) {
      clearTimeout(timer);
    }
    slowModelTimersRef.current = [];
    const activeSlowAudio = slowModelAudioRef.current;
    if (activeSlowAudio) {
      activeSlowAudio.onended = null;
      activeSlowAudio.onerror = null;
      activeSlowAudio.pause();
      slowModelAudioRef.current = null;
    }
    if (slowModelActiveRef.current) {
      slowModelActiveRef.current = false;
      onReleaseMicPlaybackMute?.(POST_PLAYBACK_MUTE_MS);
    }
    setSlowModelPlaying(false);
    setSlowKaraokeIdx(null);
  }, [onReleaseMicPlaybackMute]);

  const cancelMirrorCompare = useCallback(() => {
    mirrorEpochRef.current += 1;
    if (mirrorTimerRef.current !== null) {
      clearTimeout(mirrorTimerRef.current);
      mirrorTimerRef.current = null;
    }
    if (mirrorSafetyTimerRef.current !== null) {
      clearTimeout(mirrorSafetyTimerRef.current);
      mirrorSafetyTimerRef.current = null;
    }
    const activeAudio = mirrorAudioRef.current;
    if (activeAudio) {
      activeAudio.onended = null;
      activeAudio.onerror = null;
      activeAudio.pause();
      mirrorAudioRef.current = null;
    }
    if (mirrorActiveRef.current) {
      mirrorActiveRef.current = false;
      onReleaseMicPlaybackMute?.(POST_PLAYBACK_MUTE_MS);
    }
    setMirrorPlaying(false);
  }, [onReleaseMicPlaybackMute]);

  useEffect(() => {
    cancelMirrorCompare();
    cancelSlowModelPlayback();
  }, [
    cancelMirrorCompare,
    cancelSlowModelPlayback,
    currentTarget?.exerciseId,
    machineState.currentTargetIndex,
    lastRecordedBlobUrl,
  ]);

  useEffect(() => {
    if (machineState.phase !== 'WAIT_SPEECH') {
      cancelMirrorCompare();
      cancelSlowModelPlayback();
    }
  }, [cancelMirrorCompare, cancelSlowModelPlayback, machineState.phase]);

  useEffect(() => {
    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.hidden) {
        cancelMirrorCompare();
        cancelSlowModelPlayback();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }
    return () => {
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
      cancelMirrorCompare();
      cancelSlowModelPlayback();
    };
  }, [cancelMirrorCompare, cancelSlowModelPlayback]);

  const targetSyllables = currentTarget
    ? currentTarget.targetText.trim().split(/\s+/).filter(Boolean)
    : [];

  const handleSlowModelScaffold = () => {
    if (slowModelPlaying) {
      cancelSlowModelPlayback();
      return;
    }
    if (!currentTarget || machineState.phase !== 'WAIT_SPEECH' || Boolean(voiceAnalyzing)) return;

    cancelMirrorCompare();
    cancelSlowModelPlayback();

    const epoch = ++slowModelEpochRef.current;
    const sylCount = Math.max(1, targetSyllables.length);
    const minKaraokeTotalMs = sylCount * SLOW_KARAOKE_STEP_MS + 240;
    slowModelActiveRef.current = true;
    onMuteMicForPlayback?.(Math.max(5200, minKaraokeTotalMs + 1600 + POST_PLAYBACK_MUTE_MS));
    setSlowModelPlaying(true);
    setSlowKaraokeIdx(0);

    for (let idx = 1; idx < sylCount; idx += 1) {
      const stepTimer = setTimeout(() => {
        if (slowModelEpochRef.current !== epoch) return;
        setSlowKaraokeIdx(idx);
      }, idx * SLOW_KARAOKE_STEP_MS);
      slowModelTimersRef.current.push(stepTimer);
    }

    let audioFinished = false;
    let karaokeFinished = false;
    const settleIfBothDone = () => {
      if (slowModelEpochRef.current !== epoch) return;
      if (!audioFinished || !karaokeFinished) return;
      if (slowModelActiveRef.current) {
        slowModelActiveRef.current = false;
        onReleaseMicPlaybackMute?.(POST_PLAYBACK_MUTE_MS);
      }
      setSlowModelPlaying(false);
      setSlowKaraokeIdx(null);
    };

    const karaokeDoneTimer = setTimeout(() => {
      karaokeFinished = true;
      settleIfBothDone();
    }, minKaraokeTotalMs);
    slowModelTimersRef.current.push(karaokeDoneTimer);

    const modelAudioHref = resolveMediaHref(apiUrl, currentTarget.modelAudio);
    if (modelAudioHref && typeof Audio !== 'undefined') {
      try {
        const clip = new Audio(modelAudioHref);
        clip.defaultPlaybackRate = SLOW_MODEL_PLAYBACK_RATE;
        clip.playbackRate = SLOW_MODEL_PLAYBACK_RATE;
        slowModelAudioRef.current = clip;
        const finishAudio = () => {
          if (audioFinished) return;
          audioFinished = true;
          clip.onended = null;
          clip.onerror = null;
          if (slowModelAudioRef.current === clip) {
            slowModelAudioRef.current = null;
          }
          settleIfBothDone();
        };
        const safetyTimer = setTimeout(finishAudio, 8500);
        slowModelTimersRef.current.push(safetyTimer);
        clip.onended = finishAudio;
        clip.onerror = finishAudio;
        void clip.play().catch(() => {
          onReplaySlowPrompt?.();
          finishAudio();
        });
        return;
      } catch {
        // Fallback below
      }
    }

    if (onReplaySlowPrompt) {
      onReplaySlowPrompt();
    } else {
      onReplayPrompt();
    }
    audioFinished = true;
    settleIfBothDone();
  };

  const handleMirrorCompare = () => {
    if (mirrorPlaying) {
      cancelMirrorCompare();
      return;
    }
    if (!lastRecordedBlobUrl || machineState.phase !== 'WAIT_SPEECH') return;
    cancelSlowModelPlayback();
    cancelMirrorCompare();
    const epoch = ++mirrorEpochRef.current;
    mirrorActiveRef.current = true;
    onMuteMicForPlayback?.(18_000);
    setMirrorPlaying(true);

    const playClipUntilEnd = (src: string): Promise<boolean> =>
      new Promise<boolean>(resolve => {
        if (!src || mirrorEpochRef.current !== epoch || typeof Audio === 'undefined') {
          resolve(mirrorEpochRef.current === epoch);
          return;
        }
        const clip = new Audio(src);
        mirrorAudioRef.current = clip;
        let settled = false;
        const safetyTimer = setTimeout(() => {
          finish(true);
        }, 8500);
        mirrorSafetyTimerRef.current = safetyTimer;
        const finish = (ok: boolean) => {
          if (settled) return;
          settled = true;
          clearTimeout(safetyTimer);
          if (mirrorSafetyTimerRef.current === safetyTimer) {
            mirrorSafetyTimerRef.current = null;
          }
          clip.onended = null;
          clip.onerror = null;
          if (mirrorAudioRef.current === clip) {
            mirrorAudioRef.current = null;
          }
          resolve(ok && mirrorEpochRef.current === epoch);
        };
        clip.onended = () => {
          finish(true);
        };
        clip.onerror = () => {
          finish(true);
        };
        void clip.play().catch(() => {
          finish(true);
        });
      });

    const modelAudioHref = resolveMediaHref(apiUrl, currentTarget?.modelAudio);
    void (async () => {
      if (modelAudioHref) {
        const okModel = await playClipUntilEnd(modelAudioHref);
        if (!okModel || mirrorEpochRef.current !== epoch) return;
        const okPause = await new Promise<boolean>(resolve => {
          mirrorTimerRef.current = setTimeout(() => {
            mirrorTimerRef.current = null;
            resolve(mirrorEpochRef.current === epoch);
          }, MIRROR_PAUSE_GAP_MS);
        });
        if (!okPause || mirrorEpochRef.current !== epoch) return;
      }
      await playClipUntilEnd(lastRecordedBlobUrl);
      if (mirrorEpochRef.current === epoch) {
        if (mirrorActiveRef.current) {
          mirrorActiveRef.current = false;
          onReleaseMicPlaybackMute?.(POST_PLAYBACK_MUTE_MS);
        }
        setMirrorPlaying(false);
      }
    })();
  };

  const keyDownHandlerRef = useRef<(ev: KeyboardEvent) => void>(() => {});
  keyDownHandlerRef.current = (ev: KeyboardEvent) => {
    const action = resolveSpeechGameStageShortcut({
      key: ev.key,
      code: ev.code,
      ctrlKey: ev.ctrlKey,
      altKey: ev.altKey,
      metaKey: ev.metaKey,
      repeat: ev.repeat,
      defaultPrevented: ev.defaultPrevented,
      target: ev.target,
      activeGame,
      mode: machineState.mode,
      phase: machineState.phase,
      voiceAnalyzing: Boolean(voiceAnalyzing),
      slowModelPlaying,
    });
    if (!action) return;
    if (action === 'TOGGLE_PAUSE') {
      ev.preventDefault();
      onTogglePause();
    } else if (action === 'REPLAY_MODEL') {
      ev.preventDefault();
      cancelSlowModelPlayback();
      onReplayPrompt();
    } else if (action === 'REPLAY_SLOW') {
      ev.preventDefault();
      handleSlowModelScaffold();
    } else if (action === 'FINISH_VOICE_TURN' && !mirrorPlaying) {
      ev.preventDefault();
      cancelMirrorCompare();
      cancelSlowModelPlayback();
      onSendVoiceNow?.();
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onKeyDown = (ev: KeyboardEvent) => keyDownHandlerRef.current(ev);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Single primary child button rule:
  // When speaking in VOICE_AI_LIVE -> "Xong rồi!" is primary; otherwise "Nghe lại mẫu" is primary!
  const showFinishSpeakingAsPrimary =
    machineState.mode === 'VOICE_AI_LIVE' &&
    machineState.phase === 'WAIT_SPEECH' &&
    (isVoiceSpeaking || voiceAnalyzing);

  const isFoilOrUnsureEffect =
    recentVoiceResponse?.focusVerdict === 'FOIL_HEARD' ||
    recentVoiceResponse?.focusVerdict === 'UNSURE';

  const shouldFeatureSlowScaffold =
    Boolean(
      recentVoiceResponse &&
        (recentVoiceResponse.outcome === 'EFFORT_RETRY' ||
          recentVoiceResponse.outcome === 'CLOSE_HIT'),
    ) || machineState.lastEffect === 'ACTION_ENCOURAGE';

  const slowModelButton = currentTarget ? (
    <button
      type="button"
      data-testid="sg-slow-model-btn"
      aria-pressed={slowModelPlaying}
      className={
        slowModelPlaying
          ? 'sg-voice-slow-btn sg-voice-slow-btn-playing'
          : shouldFeatureSlowScaffold
            ? 'sg-voice-slow-btn sg-voice-slow-btn-featured'
            : 'sg-voice-slow-btn'
      }
      disabled={
        machineState.phase !== 'WAIT_SPEECH' ||
        (Boolean(voiceAnalyzing) && !slowModelPlaying)
      }
      onClick={handleSlowModelScaffold}
    >
      <PopIcon name={slowModelPlaying ? 'stop' : 'turtle'} size={18} />
      {slowModelPlaying && !hideChildTargetText && targetSyllables.length > 0 ? (
        <span className="sg-slow-inline-karaoke" data-testid="sg-slow-karaoke-strip">
          {targetSyllables.map((tok, idx) => (
            <span
              key={`${idx}-${tok}`}
              className={
                idx === slowKaraokeIdx ? 'sg-slow-chip sg-slow-chip-active' : 'sg-slow-chip'
              }
            >
              {tok}
            </span>
          ))}
        </span>
      ) : slowModelPlaying ? (
        <span>{`Đang phát chậm (${(slowKaraokeIdx ?? 0) + 1}/${Math.max(1, targetSyllables.length)})`}</span>
      ) : (
        <span>Nghe chậm 0,8×</span>
      )}
    </button>
  ) : null;

  const targetCard = currentTarget ? (
    <div className="sg-turn-right">
      <div data-testid="game-target-card" className="sg-target-card">
        {activeGame !== 'G1' && (
          <div className="sg-target-meta">
            <PopIcon name="star" size={14} />
            <span>PHA LÊ THANH ĐIỆU · Lượt cất giọng của bé</span>
          </div>
        )}
        <div className="sg-target-main-row">
          {resolvedTargetImg && (
            <img
              src={resolvedTargetImg}
              alt={hideChildTargetText ? '' : currentTarget.targetText}
              width={84}
              height={84}
              className="sg-target-img"
            />
          )}
          <div className="sg-target-copy-col">
            {!hideChildTargetText ? (
              <div data-testid="game-target-text" className="sg-target-text">
                {slowModelPlaying && slowKaraokeIdx !== null
                  ? targetSyllables.map((tok, idx) => (
                      <React.Fragment key={`${idx}-${tok}`}>
                        {idx > 0 ? ' ' : null}
                        <span
                          className={
                            idx === slowKaraokeIdx
                              ? 'sg-slow-syl sg-slow-syl-active'
                              : 'sg-slow-syl'
                          }
                        >
                          {tok}
                        </span>
                      </React.Fragment>
                    ))
                  : currentTarget.targetText}
              </div>
            ) : activeGame === 'G2' ? (
              <span className="muted">Nghe mẫu rồi ngân theo đường pha lê nhé!</span>
            ) : null}

            {!isFoilOrUnsureEffect &&
              machineState.lastEffect !== 'NONE' &&
              machineState.lastEffect !== 'ACTION_NEUTRAL_SKIP' && (
                <div>
                  <span data-testid="game-last-effect" className="sg-effect-pill">
                    <PopIcon name="sparkles" size={14} />
                    <span>
                      {machineState.lastEffect === 'ACTION_MAIN'
                        ? activeGame === 'G1'
                          ? 'Bay vút vào đám mây sao!'
                          : activeGame === 'G2'
                            ? 'Trọn chùm pha lê thanh điệu!'
                            : 'Mở khóa cảnh truyện mới!'
                        : machineState.lastEffect === 'ACTION_ENCOURAGE'
                          ? 'Cố lên thêm một nhịp nhé!'
                          : 'Ngôi sao nỗ lực!'}
                    </span>
                  </span>
                </div>
              )}
          </div>
        </div>

        <button
          type="button"
          data-testid="game-replay-audio-btn"
          className={
            showFinishSpeakingAsPrimary
              ? 'sg-replay-btn sg-replay-btn-secondary'
              : 'sg-replay-btn'
          }
          onClick={() => {
            cancelSlowModelPlayback();
            onReplayPrompt();
          }}
          disabled={
            machineState.phase === 'PAUSED' ||
            (activeGame === 'G1' && machineState.phase !== 'WAIT_SPEECH')
          }
        >
          <PopIcon name="volume-wave" size={18} />
          <span>Nghe lại mẫu</span>
        </button>
      </div>
    </div>
  ) : null;

  const isG1Stage = activeGame === 'G1';
  const isG2Stage = activeGame === 'G2';

  const g2MascotMessage =
    machineState.phase === 'PAUSED'
      ? 'Chích nghỉ một chút — Micro đã tạm dừng.'
      : voiceAnalyzing
        ? 'Chích đang nghe nè…'
        : needsParentUnsureConfirm
          ? 'Chích chưa chắc lắm, bố mẹ nghe giúp nhé!'
          : recentVoiceResponse?.childPrompt || machineState.lastBannerMessage;

  const completeStats = lnSessionStats ?? {
    lnLevel: null,
    lnTargetHeardCount: 0,
    lnFoilHeardCount: 0,
    lnUnsureCount: 0,
    lnParentConfirmedCount: 0,
    lnDirectionLtoN: 0,
    lnDirectionNtoL: 0,
    lnListeningCorrect: 0,
    lnListeningTotal: 0,
    lnTargetNCorrect: 0,
    lnTargetNTotal: 0,
    lnTargetLCorrect: 0,
    lnTargetLTotal: 0,
  };

  return (
    <div data-testid="game-stage-container" className="sg-stage-container">
      <div
        data-testid={`game-stage-${activeGame}`}
        data-phase={machineState.phase}
        data-paused={machineState.phase === 'PAUSED' ? 'true' : 'false'}
        data-mode={machineState.mode}
        data-reduced-motion={reducedMotion ? 'reduce' : 'no-preference'}
        className={
          isG1Stage
            ? 'sg-stage sg-stage-g1'
            : isG2Stage
              ? 'sg-stage sg-stage-g2'
              : 'sg-stage sg-stage-g3'
        }
      >
        <div className="sg-stage-topbar">
          <div className="sg-stage-counters">
            <span className="sg-stars-pill">
              <PopIcon name="star" size={18} />
              <span>
                Sao thưởng: <strong data-testid="game-stars-count">{machineState.starsEarned}</strong>
              </span>
            </span>
            <span className="sg-counter-dot">·</span>
            <span data-testid="game-step-counter" className="sg-step-pill">
              Thử thách {Math.min(machineState.currentTargetIndex + 1, machineState.targets.length)}/
              {machineState.targets.length}
            </span>
          </div>

          <div className="sg-stage-controls">
            {machineState.phase !== 'SESSION_COMPLETE' &&
              machineState.mode !== 'VOICE_AI_LIVE' &&
              slowModelButton}
            {machineState.phase !== 'SESSION_COMPLETE' && (
              <button
                type="button"
                data-testid="game-pause-toggle"
                className="sg-ctrl-btn"
                onClick={onTogglePause}
              >
                <PopIcon name={machineState.phase === 'PAUSED' ? 'play' : 'pause'} size={16} />
                <span>{machineState.phase === 'PAUSED' ? 'Tiếp tục' : 'Tạm dừng'}</span>
              </button>
            )}
            <button
              type="button"
              data-testid="game-exit-btn"
              className="sg-ctrl-btn sg-ctrl-btn-exit"
              onClick={onEarlyExit}
            >
              <PopIcon name="close" size={16} />
              <span>Thoát góc chơi</span>
            </button>
          </div>
        </div>

        {isG1Stage &&
          machineState.phase !== 'SESSION_COMPLETE' &&
          (tierSelectorSlot ??
            (onSelectLnTier ? (
              <div
                className="sg-tier-selector"
                data-testid="g1-stage-tier-selector"
                role="group"
                aria-label="Chọn mức luyện Phi Đội Nón Lá"
              >
                {G1_LN_TIER_OPTIONS.map(tierOpt => {
                  const isActive = lnTier === tierOpt.value;
                  return (
                    <button
                      key={tierOpt.value}
                      type="button"
                      data-testid={`g1-stage-tier-${tierOpt.value}`}
                      aria-pressed={isActive}
                      className={isActive ? 'sg-tier-btn sg-tier-btn-active' : 'sg-tier-btn'}
                      onClick={() => onSelectLnTier(tierOpt.value)}
                    >
                      <span>{tierOpt.shortLabel}</span>
                    </button>
                  );
                })}
              </div>
            ) : null))}

        {machineState.phase === 'SESSION_COMPLETE' ? (
          <>
            {activeGame === 'G1' ? (
              <SpeechFlightScene
                machineState={machineState}
                detectorEvent={detectorEvent}
                reducedMotion={reducedMotion}
              />
            ) : (
              <div className="sg-mascot-wrap">
                <MascotBadge
                  state="happy"
                  message={machineState.lastBannerMessage}
                  reducedMotion={reducedMotion}
                />
              </div>
            )}

            {activeGame === 'G2' && showSkyCelebration && (
              <svg
                className="sg-sky-fx"
                viewBox="0 0 420 76"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
              >
                <g className="sg-flower-drop">
                  <path
                    d="M118 12 C118 12, 108 26, 108 32 C108 38, 112.5 42, 118 42 C123.5 42, 128 38, 128 32 C128 26, 118 12, 118 12 Z"
                    fill="#7dd3fc"
                  />
                  <circle cx="210" cy="40" r="8" fill="#fde047" />
                  <circle cx="210" cy="24" r="7" fill="#fbcfe8" />
                  <circle cx="226" cy="40" r="7" fill="#a7f3d0" />
                  <circle cx="210" cy="56" r="7" fill="#fbcfe8" />
                  <circle cx="194" cy="40" r="7" fill="#a7f3d0" />
                  <path
                    d="M304 14 C304 14, 294 28, 294 34 C294 40, 298.5 44, 304 44 C309.5 44, 314 40, 314 34 C314 28, 304 14, 304 14 Z"
                    fill="#6ee7b7"
                  />
                </g>
              </svg>
            )}

            <div data-testid="game-session-complete" className="sg-complete-card">
              <div className="child-summary-badge">
                <PopIcon name="star" size={16} />
                <span>Hoàn thành lượt chơi!</span>
              </div>
              <h3 className="sg-complete-title">
                <PopIcon name="award" size={24} />
                <span>{GAME_MESSAGES.sessionCompleteTitle}</span>
              </h3>
              <p className="sg-complete-body">{GAME_MESSAGES.sessionCompleteBody}</p>
              <div className="sg-complete-stats">
                <div className="sg-complete-stat-box">
                  <strong className="sg-stat-stars">{machineState.starsEarned}</strong>
                  <div>Ngôi sao khích lệ</div>
                </div>
                <div className="sg-complete-stat-box">
                  <strong className="sg-stat-words">{machineState.targetsSeen}</strong>
                  <div>Thử thách đã khám phá</div>
                </div>
              </div>

              {activeGame === 'G1' && (
                <details
                  className="sg-adult-diagnostics"
                  data-testid="game-complete-parent-summary"
                >
                  <summary className="sg-adult-diagnostics-summary">
                    <PopIcon name="clipboard" size={16} />
                    <span>Phần tóm tắt cho bố mẹ</span>
                  </summary>
                  <div className="sg-adult-diagnostics-body">
                    <div className="sg-ln-summary-card">
                      <p className="sg-ln-summary-statline" data-testid="complete-ln-statline">
                        Âm N rõ: {completeStats.lnTargetNCorrect}/{completeStats.lnTargetNTotal} · Âm
                        L rõ: {completeStats.lnTargetLCorrect}/{completeStats.lnTargetLTotal} · Nhầm
                        hướng:{' '}
                        {formatLnDirectionLabel(
                          completeStats.lnDirectionLtoN,
                          completeStats.lnDirectionNtoL
                        )}{' '}
                        · Chưa chắc: {completeStats.lnUnsureCount}
                      </p>
                      <p className="sg-ln-summary-tip">
                        {selectLnParentTactileCoachingTip(
                          completeStats.lnDirectionLtoN,
                          completeStats.lnDirectionNtoL
                        )}
                      </p>
                    </div>
                  </div>
                </details>
              )}

              {sessionSaved && (
                <p data-testid="game-session-saved" className="sg-saved-note">
                  Đã lưu kết quả lượt chơi vào nhật ký của bé.
                </p>
              )}
              {!sessionSaved && sessionSaveError && onRetrySaveSession && (
                <p role="alert" className="sg-error-banner">
                  Chưa lưu được nhật ký lượt chơi do mạng chậm. Người lớn có thể bấm lưu lại bất cứ
                  lúc nào.
                </p>
              )}
              <div className="sg-complete-actions">
                {!sessionSaved && sessionSaveError && onRetrySaveSession && (
                  <button
                    type="button"
                    data-testid="game-retry-save-btn"
                    className="sg-btn-back-hub"
                    onClick={onRetrySaveSession}
                  >
                    <PopIcon name="refresh" size={18} />
                    <span>Lưu lại kết quả lượt chơi</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="game-play-again-btn"
                  className="sg-btn-play-again"
                  onClick={onPlayAgain}
                >
                  <PopIcon name="play" size={18} />
                  <span>Chơi thêm lượt mới</span>
                </button>
                <button
                  type="button"
                  data-testid="game-back-to-hub-btn"
                  className="sg-btn-back-hub"
                  onClick={onBackToHub}
                >
                  <PopIcon name="home" size={18} />
                  <span>Về danh sách trò chơi</span>
                </button>
              </div>
            </div>
          </>
        ) : (
          currentTarget && (
            <div className="sg-turn-stack sg-world-layout">
              {activeGame === 'G1' ? (
                <SpeechFlightScene
                  machineState={machineState}
                  detectorEvent={detectorEvent}
                  reducedMotion={reducedMotion}
                  displayTargetText={hideChildTargetText ? '' : currentTarget.targetText}
                  minimalPairText={hideChildTargetText ? null : currentTarget.minimalPairText}
                  targetImageSrc={resolvedTargetImg || null}
                  minimalPairImageSrc={resolvedMinimalPairImg || null}
                  targetInitialBadge={targetInitialBadge}
                  hasMinimalPairGate={Boolean(currentTarget.minimalPairText)}
                  normalizedEnergy={normalizedEnergy}
                  pitchHz={livePitchHz}
                  isVoiceSpeaking={isVoiceSpeaking}
                  voiceAnalyzing={voiceAnalyzing}
                  voiceRecorderPhase={voiceTelemetry?.phase ?? 'IDLE'}
                  lastVoiceOutcome={currentTargetVoiceResult?.outcome ?? null}
                  focusVerdict={currentTargetVoiceResult?.focusVerdict ?? null}
                  childFeedbackPrompt={currentTargetVoiceResult?.childPrompt ?? null}
                  celebrationSeq={celebrationSeq}
                  foilDriftSeq={foilDriftSeq}
                >
                  {targetCard}
                </SpeechFlightScene>
              ) : activeGame === 'G2' ? (
                <div className="sg-world-canvas sg-world-canvas-g2">
                  <div className="sg-candy-sky-backdrop" aria-hidden="true">
                    <div className="sg-candy-cloud sg-candy-cloud-1" />
                    <div className="sg-candy-cloud sg-candy-cloud-2" />
                    <div className="sg-candy-bubble sg-candy-bubble-1" />
                    <div className="sg-candy-bubble sg-candy-bubble-2" />
                  </div>

                  <ToneCrystalCanvas
                    targetText={currentTarget.targetText}
                    hideTargetText={hideChildTargetText}
                    normalizedEnergy={normalizedEnergy}
                    pitchHz={livePitchHz}
                    isSpeaking={isVoiceSpeaking}
                    paused={machineState.phase === 'PAUSED'}
                    reducedMotion={reducedMotion}
                    effect={machineState.lastEffect}
                    lastOutcome={currentTargetVoiceResult?.outcome ?? null}
                    celebrationSeq={celebrationSeq}
                  />

                  <div className="sg-g2-bottom-dock">
                    <div className="sg-mascot-wrap">
                      <MascotBadge
                        state={machineState.phase === 'WAIT_SPEECH' ? 'listening' : 'hello'}
                        message={g2MascotMessage}
                        reducedMotion={reducedMotion}
                      />
                    </div>
                    {targetCard}
                  </div>
                </div>
              ) : (
                <StoryQuestStage
                  apiUrl={apiUrl}
                  currentTarget={currentTarget}
                  phase={machineState.phase}
                  hideChildTargetText={hideChildTargetText}
                  normalizedEnergy={normalizedEnergy}
                  isSpeaking={isVoiceSpeaking}
                  paused={machineState.phase === 'PAUSED'}
                  reducedMotion={reducedMotion}
                  bannerMessage={g2MascotMessage}
                  voiceTurnResult={currentTargetVoiceResult}
                  liveSpokenWordCount={interimTranscript?.spokenWordCount ?? 0}
                  liveHeardText={interimTranscript?.text ?? ''}
                  gateOpen={
                    machineState.lastEffect === 'ACTION_MAIN' ||
                    currentTargetVoiceResult?.outcome === 'BULLSEYE' ||
                    currentTargetVoiceResult?.outcome === 'CLOSE_HIT'
                  }
                  celebrationSeq={celebrationSeq}
                  onReplayPrompt={onReplayPrompt}
                  onSelectStoryBranch={onSelectStoryBranch}
                />
              )}

              {showStepDownHelper && (
                <div data-testid="g1-stepdown-prompt" className="sg-stepdown-banner">
                  <div className="sg-stepdown-copy">
                    <PopIcon name="bird" size={20} />
                    <span>
                      Âm này hơi thử thách một chút nhỉ! Mình nghe mẫu chậm 0,8× hoặc ghé Đôi tai Nón
                      Lá chơi đoán tranh nhẹ nhàng nhé!
                    </span>
                  </div>
                  <div className="sg-stepdown-actions">
                    {onReplaySlowPrompt && (
                      <button
                        type="button"
                        data-testid="g1-stepdown-slow-btn"
                        className="sg-ctrl-btn"
                        onClick={onReplaySlowPrompt}
                      >
                        <PopIcon name="turtle" size={18} />
                        <span>Nghe chậm 0,8×</span>
                      </button>
                    )}
                    {(onSwitchToListeningTier || onSelectLnTier) && (
                      <button
                        type="button"
                        data-testid="g1-stepdown-l0-btn"
                        className="sg-btn-play-again"
                        onClick={() => {
                          if (onSwitchToListeningTier) {
                            onSwitchToListeningTier();
                          } else {
                            onSelectLnTier?.('L0_DISCRIMINATION');
                          }
                        }}
                      >
                        <PopIcon name="headphones" size={18} />
                        <span>Chơi Đôi tai Nón Lá</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="sg-turn-left">
                {machineState.mode === 'VOICE_AI_LIVE' && (
                  <div data-testid="voice-ai-live-dock" className="sg-voice-ai-dock">
                    <div aria-hidden="true" className="sg-solo-meter-track">
                      <div
                        className="sg-solo-meter-fill"
                        style={{
                          transform: `scaleX(${Math.max(0.08, Math.min(1, Number((normalizedEnergy || 0.08).toFixed(3))))})`,
                          background: isVoiceSpeaking ? '#facc15' : '#34d399',
                        }}
                      />
                    </div>

                    <div className="sg-voice-ai-actions">
                      <button
                        type="button"
                        data-testid="voice-ai-send-btn"
                        className="sg-voice-send-btn"
                        disabled={
                          machineState.phase !== 'WAIT_SPEECH' ||
                          Boolean(voiceAnalyzing) ||
                          mirrorPlaying ||
                          slowModelPlaying
                        }
                        onClick={() => {
                          cancelMirrorCompare();
                          cancelSlowModelPlayback();
                          onSendVoiceNow?.();
                        }}
                      >
                        <PopIcon name="check" size={18} />
                        <span>{voiceAnalyzing ? 'Chích đang nghe nè…' : 'Xong rồi!'}</span>
                      </button>

                      {machineState.phase === 'WAIT_SPEECH' &&
                        (!voiceAnalyzing || slowModelPlaying) &&
                        slowModelButton}

                      {activeGame === 'G1' && onOpenRunnerArcade ? (
                        <button
                          type="button"
                          data-testid="switch-to-nonla-runner"
                          className="sg-voice-playback-btn"
                          onClick={onOpenRunnerArcade}
                        >
                          <PopIcon name="rocket" size={18} />
                          <span>Chế độ Nói &amp; Nhảy Vượt Cọc</span>
                        </button>
                      ) : null}

                      {lastRecordedBlobUrl && (
                        <>
                          <button
                            type="button"
                            data-testid="voice-ai-replay-child-btn"
                            className="sg-voice-playback-btn"
                            disabled={machineState.phase === 'PAUSED'}
                            onClick={() => {
                              cancelMirrorCompare();
                              cancelSlowModelPlayback();
                              onPlayRecordedChildVoice?.();
                            }}
                          >
                            <PopIcon name="headphones" size={18} />
                            <span>Nghe lại giọng con</span>
                          </button>

                          <button
                            type="button"
                            data-testid="voice-ai-mirror-compare-btn"
                            aria-pressed={mirrorPlaying}
                            className="sg-voice-mirror-btn"
                            disabled={machineState.phase === 'PAUSED' || Boolean(voiceAnalyzing)}
                            onClick={handleMirrorCompare}
                          >
                            <PopIcon name={mirrorPlaying ? 'stop' : 'volume-wave'} size={18} />
                            <span>
                              {mirrorPlaying ? 'Dừng nghe đối chiếu' : 'Nghe mẫu rồi nghe con'}
                            </span>
                          </button>
                        </>
                      )}
                    </div>

                      {recentVoiceResponse &&
                        (recentVoiceResponse.outcome === 'EFFORT_RETRY' ||
                          recentVoiceResponse.outcome === 'CLOSE_HIT' ||
                          recentVoiceResponse.focusVerdict === 'FOIL_HEARD') && (() => {
                          const threePart = buildChildThreePartRetryHints(recentVoiceResponse);
                          return (
                            <div
                              className="sg-three-part-hint-strip"
                              role="status"
                              aria-label="Gợi ý ba phần Âm đầu, Vần và Thanh"
                              data-testid="sg-three-part-hint-strip"
                            >
                              <span
                                className={
                                  threePart.initialOk
                                    ? 'sg-three-part-chip sg-three-part-ok'
                                    : 'sg-three-part-chip sg-three-part-warm'
                                }
                                data-testid="sg-three-part.initial"
                              >
                                <strong>Âm đầu:</strong> {threePart.initialCue}
                              </span>
                              <span
                                className={
                                  threePart.rimeOk
                                    ? 'sg-three-part-chip sg-three-part-ok'
                                    : 'sg-three-part-chip sg-three-part-warm'
                                }
                                data-testid="sg-three-part.rime"
                              >
                                <strong>Vần:</strong> {threePart.rimeCue}
                              </span>
                              <span
                                className={
                                  threePart.toneOk
                                    ? 'sg-three-part-chip sg-three-part-ok'
                                    : 'sg-three-part-chip sg-three-part-warm'
                                }
                                data-testid="sg-three-part.tone"
                              >
                                <strong>Thanh:</strong> {threePart.toneCue}
                              </span>
                            </div>
                          );
                        })()}

                    {needsParentUnsureConfirm && (
                      <div
                        data-testid="unsure-parent-confirm-callout"
                        className="sg-unsure-parent-callout"
                      >
                        <p className="sg-unsure-parent-msg">
                          <PopIcon name="users" size={18} />
                          <span>Chích chưa chắc lắm, bố mẹ nghe giúp nhé!</span>
                        </p>
                        <AdultConfirmDock
                          allowCloseOption={machineState.allowCloseOption}
                          disabled={adultButtonsDisabled}
                          targetHint={currentTarget.targetText}
                          hasUndo={Boolean(machineState.undoSnapshot)}
                          undoRemainingMs={undoRemainingMs}
                          onDecision={onAdultDecision}
                          onUndo={onUndo}
                        />
                      </div>
                    )}

                    <details
                      className="sg-adult-diagnostics"
                      data-testid="game-adult-diagnostics"
                    >
                      <summary className="sg-adult-diagnostics-summary">
                        <PopIcon name="sliders" size={15} />
                        <span>Dành cho bố mẹ</span>
                      </summary>
                      <div className="sg-adult-diagnostics-body">
                        <div className="sg-voice-ai-status-row">
                          <div className="sg-voice-ai-status-text">
                            <PopIcon name="compass" size={16} />
                            <span>
                              Công cụ Gương giọng nói (Mẫu → Bé) phát nối tiếp giọng mẫu rồi đến bản
                              thu của con.
                            </span>
                          </div>
                          {livePitchHz !== null && (
                            <span
                              className="sg-voice-pitch-readout"
                              data-testid="voice-ai-pitch-hz"
                            >
                              {describeParentPitchLabelVi(livePitchHz)}
                            </span>
                          )}
                        </div>

                        {currentTarget.minimalPairText && (
                          <div>
                            <span
                              className="sg-minimal-pair-pill"
                              data-testid="game-minimal-pair-hint"
                            >
                              <PopIcon name="shuffle" size={13} />
                              <span>
                                Cặp âm đối chiếu: {currentTarget.targetText} /{' '}
                                {currentTarget.minimalPairText}
                              </span>
                            </span>
                          </div>
                        )}

                        <div className="sg-viseme-coach-row">
                          {resolvedMouthCoachImg && (
                            <img
                              src={resolvedMouthCoachImg}
                              alt="Minh họa vị trí môi và lưỡi"
                              width={50}
                              height={50}
                              className="sg-mouth-4d-img"
                            />
                          )}
                          <div
                            className="sg-viseme-ring-shell"
                            data-testid="voice-ai-viseme-ring"
                            aria-hidden="true"
                          >
                            <span
                              className="sg-viseme-aperture-ring"
                              style={{
                                transform:
                                  reducedMotion || machineState.phase === 'PAUSED'
                                    ? 'scale(1, 1)'
                                    : `scale(${(0.74 + liveLipSpread * 0.44).toFixed(3)}, ${(0.62 + liveJawOpenness * 0.58).toFixed(3)})`,
                                opacity: isVoiceSpeaking ? 1 : 0.72,
                              }}
                            />
                          </div>
                          <span className="sg-viseme-coach-label">
                            Độ mở miệng và môi ước lượng khi con phát âm
                          </span>
                        </div>

                        {recentVoiceResponse && (
                          <div
                            data-testid="voice-ai-feedback-card"
                            className="sg-voice-feedback-card"
                          >
                            <div className="sg-voice-feedback-copy">
                              <div className="sg-voice-feedback-badges">
                                {recentVoiceResponse.focusVerdict && (
                                  <span className="sg-voice-transcript-pill">
                                    <PopIcon name="chat" size={14} />
                                    <span>
                                      {recentVoiceResponse.focusVerdict === 'TARGET_HEARD'
                                        ? 'Nhận diện: Khớp rõ từ mục tiêu'
                                        : recentVoiceResponse.focusVerdict === 'FOIL_HEARD'
                                          ? 'Nhận diện: Chạm sang âm đối chiếu gần giống'
                                          : 'Nhận diện: Cần nghe lại chậm rãi'}
                                    </span>
                                  </span>
                                )}
                                {typeof recentVoiceResponse.contrastMargin === 'number' && (
                                  <span className="sg-voice-score-pill">
                                    <PopIcon name="sliders" size={14} />
                                    <span>
                                      {describeParentContrastLabelVi(
                                        recentVoiceResponse.contrastMargin,
                                      )}
                                    </span>
                                  </span>
                                )}
                              </div>
                              {recentVoiceResponse.syllables.length > 0 && (
                                <div className="sg-voice-syllable-mini-row">
                                  {recentVoiceResponse.syllables.map(syl => {
                                    const isSylExact = syl.status === 'EXACT';
                                    return (
                                      <span
                                        key={`${syl.index}-${syl.targetSyllable}`}
                                        className={
                                          isSylExact
                                            ? 'sg-mini-syl sg-mini-syl-exact'
                                            : 'sg-mini-syl sg-mini-syl-near'
                                        }
                                      >
                                        {syl.targetSyllable}
                                      </span>
                                    );
                                  })}
                                </div>
                              )}
                              <p className="sg-voice-tip-line">
                                {recentVoiceResponse.articulatoryTip}
                              </p>
                            </div>
                          </div>
                        )}
                      </div>
                    </details>
                  </div>
                )}

                {machineState.mode === 'ADULT_CONFIRM' && (
                  <AdultConfirmDock
                    allowCloseOption={machineState.allowCloseOption}
                    disabled={adultButtonsDisabled}
                    targetHint={hideChildTargetText ? currentTarget.targetText : undefined}
                    hasUndo={Boolean(machineState.undoSnapshot)}
                    undoRemainingMs={undoRemainingMs}
                    onDecision={onAdultDecision}
                    onUndo={onUndo}
                  />
                )}

                {machineState.mode === 'SOLO_EFFORT' && (
                  <div data-testid="solo-voice-meter" className="sg-solo-meter">
                    {activeGame !== 'G1' && (
                      <div className="sg-solo-meter-label">
                        <PopIcon
                          name={
                            machineState.phase === 'PAUSED'
                              ? 'pause'
                              : detectorEvent === 'CALIBRATING'
                                ? 'sliders'
                                : detectorEvent === 'MUTED'
                                  ? 'volume-wave'
                                  : 'mic'
                          }
                          size={16}
                        />
                        <span>
                          {machineState.phase === 'PAUSED'
                            ? 'Micro đã tạm dừng.'
                            : detectorEvent === 'CALIBRATING'
                              ? 'Đang đo âm nền phòng (1 giây)…'
                              : detectorEvent === 'MUTED'
                                ? 'Đang phát từ mẫu (tạm ngắt thu)…'
                                : detectorEvent === 'SPEAKING'
                                  ? 'Đang nghe giọng của bé!'
                                  : 'Bé nói tự nhiên sau khi nghe mẫu nhé!'}
                        </span>
                      </div>
                    )}
                    <div aria-hidden="true" className="sg-solo-meter-track">
                      <div
                        className="sg-solo-meter-fill"
                        style={{
                          transform: `scaleX(${Math.max(0.08, Math.min(1, Number((((currentDbLevel + 80) * 1.4) / 100).toFixed(3))))})`,
                          background: detectorEvent === 'SPEAKING' ? '#34d399' : '#38bdf8',
                        }}
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )
        )}
      </div>
    </div>
  );
}
