'use client';

export { SpeechGamesHub, type SpeechGamesHubProps } from './hub';
export { MIRROR_PAUSE_GAP_MS, SpeechGameStage, type LatestVoiceTurnSnapshot } from './stage';
export {
  AdultGameSummaryPanel,
  readAllowClosePreference,
  writeAllowClosePreference,
} from './summary';
export { AdultConfirmDock, AdultHoldButton } from './adult-dock';
export { SpeechFlightScene } from './flight-scene';
export { SkyNonLaCanvas, type SkyNonLaCanvasProps } from './sky-nonla-canvas';
export {
  ToneCrystalCanvas,
  MAX_SEMITONE_OFFSET,
  MIN_SEMITONE_OFFSET,
  RAIL_NORM_MAX,
  RAIL_NORM_MIN,
  computeSpeakerMedianHz,
  evaluateSingleToneHeight,
  mapPitchToSemitoneRailHeight,
  sampleVietnameseToneContour,
  type ToneCrystalCanvasProps,
} from './tone-crystal-canvas';
export { StoryQuestStage, type StoryQuestStageProps } from './story-quest-stage';
export {
  LN_RUNNER_CURATED_PHRASES,
  NonLaRunnerArcade,
  type LnRunnerPhraseEntry,
  type RunnerSessionTelemetry,
} from './nonla-runner-arcade';
export {
  compareLnWords,
  computeLiveSpokenMatch,
  createZeroCloudRollingWaveQueue,
  extractViInitialToken,
  extractViInitials,
  hasStandaloneLnInitial,
  invertLnInitials,
  normalizeViSpeech,
  type LiveSpeechMatchAction,
  type LiveSpeechMatchResult,
  type RollingWaveDecodeJob,
  type ZeroCloudRollingWaveQueue,
} from './live-speech-matcher';
export {
  ANTI_ECHO_MUTE_MS,
  MAX_UTTERANCE_RECORD_MS,
  MIN_AUTO_SPEECH_MS,
  MPM_CLARITY_THRESHOLD,
  MPM_PEAK_THRESHOLD_RATIO,
  PITCH_MAX_HZ,
  PITCH_MIN_HZ,
  PITCH_RMS_GATE,
  PRE_ROLL_MS,
  PcmPreRollRingBuffer,
  SILENCE_END_LONG_MS,
  SILENCE_END_SHORT_MS,
  VoiceTurnRecorder,
  computeSilenceHoldMs,
  computeSpectralVisemeRatios,
  encodeFloat32ChunksToWavBlob,
  estimatePitchHzFromTimeDomain,
  estimatePitchMpmFromTimeDomain,
  smoothPitchMedian3,
  type ArmTurnOptions,
  type MpmPitchEstimate,
  type VoiceRecorderPhase,
  type VoiceTelemetryFrame,
  type VoiceTurnRecorderCallbacks,
} from './voice-turn-recorder';
