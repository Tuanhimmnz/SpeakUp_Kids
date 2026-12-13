'use client';

import React from 'react';
import {
  GAME_MESSAGES,
  type GameFocusVerdictValue,
  type GameTurnState,
  type GameVoiceTurnOutcomeValue,
} from '@speakup/contracts';
import { MascotChichSvg } from '../../_ui/mascot-chich-svg';
import { PopIcon, type PopIconName } from '../../_ui/icons';
import { SkyNonLaCanvas } from './sky-nonla-canvas';

export function SpeechFlightScene({
  machineState,
  detectorEvent,
  reducedMotion,
  displayTargetText = '',
  minimalPairText = null,
  targetImageSrc = null,
  minimalPairImageSrc = null,
  targetInitialBadge = null,
  hasMinimalPairGate = false,
  normalizedEnergy = 0,
  pitchHz = null,
  isVoiceSpeaking = false,
  voiceAnalyzing = false,
  voiceRecorderPhase = 'IDLE',
  lastVoiceOutcome = null,
  focusVerdict = null,
  childFeedbackPrompt = null,
  celebrationSeq = 0,
  foilDriftSeq = 0,
  children,
}: {
  machineState: GameTurnState;
  detectorEvent: string;
  reducedMotion: boolean;
  displayTargetText?: string;
  minimalPairText?: string | null;
  targetImageSrc?: string | null;
  minimalPairImageSrc?: string | null;
  targetInitialBadge?: 'N' | 'L' | null;
  hasMinimalPairGate?: boolean;
  normalizedEnergy?: number;
  pitchHz?: number | null;
  isVoiceSpeaking?: boolean;
  voiceAnalyzing?: boolean;
  voiceRecorderPhase?: string;
  lastVoiceOutcome?: GameVoiceTurnOutcomeValue | null;
  focusVerdict?: GameFocusVerdictValue | null;
  childFeedbackPrompt?: string | null;
  celebrationSeq?: number;
  foilDriftSeq?: number;
  children?: React.ReactNode;
}) {
  const paused = machineState.phase === 'PAUSED';
  const complete = machineState.phase === 'SESSION_COMPLETE';
  const listening = machineState.phase === 'WAIT_SPEECH';
  const solo = machineState.mode === 'SOLO_EFFORT';
  const voiceAi = machineState.mode === 'VOICE_AI_LIVE';
  const isFoilOrUnsure = focusVerdict === 'FOIL_HEARD' || focusVerdict === 'UNSURE';
  const effect =
    complete || machineState.lastEffect === 'ACTION_NEUTRAL_SKIP' || isFoilOrUnsure
      ? 'NONE'
      : machineState.lastEffect;
  const actionKey = [
    machineState.targetsCompleted,
    machineState.adultCloseCount,
    machineState.aiCloseCount ?? 0,
    effect,
  ].join(':');

  const voiceActive =
    !paused &&
    !reducedMotion &&
    ((solo && detectorEvent === 'SPEAKING') || (voiceAi && isVoiceSpeaking));

  // Strictly ONE unified child-facing status message at a time
  let unifiedStatus = machineState.lastBannerMessage || 'Nghe mẫu cùng Chích';
  let statusIcon: PopIconName = 'volume-wave';

  if (paused) {
    unifiedStatus = 'Chích nghỉ một chút — Micro đã tạm dừng.';
    statusIcon = 'pause';
  } else if (complete) {
    unifiedStatus = 'Cảm ơn bé đã cùng chơi!';
    statusIcon = 'star';
  } else if (machineState.phase === 'LISTEN_PROMPT') {
    unifiedStatus = 'Mình cùng lắng nghe tiếng mẫu nhé!';
    statusIcon = 'volume-wave';
  } else if (listening) {
    statusIcon = voiceAi || solo ? 'mic' : 'sparkles';
    if (solo && detectorEvent === 'CALIBRATING') {
      unifiedStatus = 'Chích đang nghe âm nền';
      statusIcon = 'sliders';
    } else if (solo && detectorEvent === 'MUTED') {
      unifiedStatus = 'Chờ tiếng mẫu lắng xuống nhé';
      statusIcon = 'volume-wave';
    } else if (solo && detectorEvent === 'SPEAKING') {
      unifiedStatus = 'Chích nghe thấy âm thanh rồi!';
      statusIcon = 'mic';
    } else if (voiceAi && (voiceAnalyzing || voiceRecorderPhase === 'ANALYZING_AI')) {
      unifiedStatus = 'Chích đang nghe nè…';
      statusIcon = 'sparkles';
    } else if (voiceAi && voiceRecorderPhase === 'MUTED_ECHO_GUARD') {
      unifiedStatus = 'Chờ tiếng mẫu lắng xuống nhé';
      statusIcon = 'volume-wave';
    } else if (voiceAi && isVoiceSpeaking) {
      unifiedStatus = 'Chích đang nghe nè…';
      statusIcon = 'mic';
    } else if (focusVerdict === 'UNSURE') {
      unifiedStatus = 'Chích chưa chắc lắm, bố mẹ nghe giúp nhé!';
      statusIcon = 'users';
    } else if (childFeedbackPrompt) {
      unifiedStatus = childFeedbackPrompt;
      statusIcon = focusVerdict === 'TARGET_HEARD' ? 'star' : 'sparkles';
    } else {
      unifiedStatus = machineState.lastBannerMessage || 'Đến lượt bé nói rõ cho Chích nghe nhé!';
    }
  }

  const modeLabel = voiceAi
    ? GAME_MESSAGES.modeVoiceAiLabel
    : solo
      ? GAME_MESSAGES.modeSoloLabel
      : GAME_MESSAGES.modeAdultLabel;
  const modeIcon: PopIconName = voiceAi ? 'sparkles' : solo ? 'mic' : 'shield';

  return (
    <section
      className="sg-flight"
      data-testid="game-flight-scene"
      data-phase={machineState.phase}
      data-flight-effect={effect}
      data-voice-active={voiceActive ? 'true' : 'false'}
      data-reduced-motion={reducedMotion ? 'reduce' : 'no-preference'}
      aria-label="Phi Đội Nón Lá · Bắn Sao Băng: Bay cùng Chích Đội Nón Lá"
    >
      <div className="sg-flight-heading">
        <div>
          <span className="sg-flight-eyebrow">Phi Đội Nón Lá · Bắn Sao Băng · Cặp âm N / L</span>
          <h3>Bay cùng Chích Đội Nón Lá</h3>
        </div>
        <span className="sg-flight-mode">
          <PopIcon name={modeIcon} size={18} />
          {modeLabel}
        </span>
      </div>

      <div className="sg-flight-playfield" data-has-target={Boolean(children)}>
        <div className="sg-flight-art" aria-hidden="true">
          <SkyNonLaCanvas
            displayTargetText={displayTargetText}
            minimalPairText={minimalPairText}
            targetImageSrc={targetImageSrc}
            minimalPairImageSrc={minimalPairImageSrc}
            targetInitialBadge={targetInitialBadge}
            hasMinimalPairGate={hasMinimalPairGate}
            normalizedEnergy={normalizedEnergy}
            pitchHz={pitchHz}
            isSpeaking={voiceActive}
            paused={paused}
            reducedMotion={reducedMotion}
            effect={effect}
            lastOutcome={lastVoiceOutcome}
            focusVerdict={focusVerdict}
            celebrationSeq={celebrationSeq}
            foilDriftSeq={foilDriftSeq}
          />
          <svg
            key={actionKey}
            className="sg-flight-landscape"
            width="960"
            height="380"
            viewBox="0 0 960 380"
            fill="none"
            preserveAspectRatio="xMidYMid slice"
          >
            <path
              d="M32 246Q240 198 392 138T726 106"
              stroke="rgba(255, 253, 245, 0.55)"
              strokeWidth="3"
              strokeDasharray="5 13"
              strokeLinecap="round"
            />
            <path
              className="sg-flight-beam"
              d="M174 260Q340 168 598 102"
              stroke="#fde047"
              strokeWidth="6"
              strokeLinecap="round"
            />
            <path
              className="sg-flight-spark"
              d="m297 187 5 13 14 2-11 9 3 14-11-7-12 7 3-14-11-9 14-2Z"
              fill="#ffda71"
              stroke="#2c4750"
              strokeWidth="2"
            />
          </svg>
          <div className="sg-flight-ship" data-testid="game-flight-ship">
            <div className="sg-flight-pilot">
              <svg className="sg-non-la-hat" width="92" height="44" viewBox="0 0 92 44" fill="none">
                <path
                  d="M46 4L8 34Q46 42 84 34L46 4Z"
                  fill="#fef3c7"
                  stroke="#78350f"
                  strokeWidth="2.6"
                  strokeLinejoin="round"
                />
                <path d="M21 24Q46 30 71 24" stroke="#d97706" strokeWidth="1.8" strokeLinecap="round" />
                <path d="M32 15Q46 19 60 15" stroke="#d97706" strokeWidth="1.6" strokeLinecap="round" />
                <path
                  d="M46 4L28 36M46 4L46 38M46 4L64 36"
                  stroke="#b45309"
                  strokeWidth="1.3"
                  strokeOpacity="0.55"
                />
                <path d="M30 35Q46 45 62 35" stroke="#f43f5e" strokeWidth="2.2" strokeLinecap="round" />
              </svg>
              <MascotChichSvg
                state={paused ? 'sleepy' : listening ? 'listening' : 'hello'}
                size={104}
                reducedMotion={reducedMotion}
              />
            </div>
            <svg className="sg-flight-craft" width="180" height="80" viewBox="0 0 180 80" fill="none">
              <path
                d="m43 33-24 22 39-4m79-18 24 22-39-4"
                fill="#a7f3d0"
                stroke="#273d46"
                strokeWidth="3"
                strokeLinejoin="round"
              />
              <path
                d="M31 29Q90 3 149 29L132 56Q90 74 48 56Z"
                fill="#fde68a"
                stroke="#273d46"
                strokeWidth="3"
              />
              <ellipse cx="90" cy="29" rx="59" ry="15" fill="#fcd34d" stroke="#273d46" strokeWidth="3" />
              <path
                d="M48 38Q90 50 132 38"
                stroke="#b45309"
                strokeWidth="2.2"
                strokeDasharray="6 5"
                strokeLinecap="round"
              />
              <path d="M55 48Q90 59 125 48" stroke="#273d46" strokeWidth="3" strokeLinecap="round" />
              <circle cx="70" cy="48" r="4" fill="#fffdf5" />
              <circle cx="90" cy="51" r="4" fill="#f472b6" />
              <circle cx="110" cy="48" r="4" fill="#fffdf5" />
            </svg>
          </div>
        </div>
        {children && <div className="sg-flight-target">{children}</div>}
      </div>

      <div
        className="sg-flight-status"
        role="status"
        aria-live="polite"
        aria-atomic="true"
        data-testid="game-flight-status"
      >
        <PopIcon name={statusIcon} size={24} />
        <strong>{unifiedStatus}</strong>
      </div>
      <div
        className="sg-flight-route"
        role="img"
        aria-label={'Đã nhận ' + machineState.starsEarned + ' ngôi sao khích lệ'}
      >
        <span aria-hidden="true">Sao khích lệ</span>
        <div className="sg-flight-constellation" aria-hidden="true">
          {machineState.targets.map((target, index) => (
            <span
              key={target.exerciseId}
              className="sg-flight-stop"
              data-earned={index < machineState.starsEarned}
            >
              <PopIcon name="star" size={18} />
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
