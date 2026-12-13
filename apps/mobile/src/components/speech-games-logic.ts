import {
  GAME_MESSAGES,
  createGameTurnMachine,
  reduceGameTurn,
  type GameModeValue,
  type GameSummaryResponseType,
  type GameTypeValue,
  type GameVoiceTurnOutcomeValue,
  type SyllableAlignmentStatus,
} from '@speakup/contracts';
import { generateClientUUID } from '../practice';

export interface MobileGameSessionSavePayload {
  clientSessionKey: string;
  gameType: GameTypeValue;
  mode: GameModeValue;
  targetsSeen: number;
  targetsCompleted: number;
  starsEarned: number;
  soloVoiceTriggers: number;
  aiExactCount: number;
  aiCloseCount: number;
  aiRetryCount: number;
  curriculumStage: string | null;
  adultExactCount: number;
  adultCloseCount: number;
  adultRetryCount: number;
  techIssueCount: number;
  durationSec: number;
  completed: boolean;
}

export const MOBILE_GAME_V31_TITLES: Readonly<Record<GameTypeValue, string>> = {
  G1: 'Phi Đội Nón Lá 4D',
  G2: 'Vườn Pha Lê 6 Thanh Điệu',
  G3: 'Truyện Kể Tương Tác 4D',
};

export function formatMobileVoiceAiOutcomeCheer(
  outcome: GameVoiceTurnOutcomeValue,
  gameType: GameTypeValue,
): string {
  if (outcome === 'BULLSEYE') {
    if (gameType === 'G1') return GAME_MESSAGES.exactCelebrationG1;
    if (gameType === 'G2') return GAME_MESSAGES.exactCelebrationG2;
    return GAME_MESSAGES.exactCelebrationG3;
  }
  if (outcome === 'CLOSE_HIT') {
    return GAME_MESSAGES.closeEncouragement;
  }
  if (outcome === 'NO_SPEECH') {
    return 'Micro chưa nghe rõ tiếng bé — mình ghé gần micro và cất giọng vang hơn một chút nhé!';
  }
  return GAME_MESSAGES.retryPrompt;
}

export function formatMobileGameSyllableStatus(status: SyllableAlignmentStatus): string {
  switch (status) {
    case 'EXACT':
      return 'Sáng rõ';
    case 'TONE_SHIFT':
      return 'Lưu ý dấu thanh';
    case 'INITIAL_SHIFT':
      return 'Lưu ý âm đầu';
    case 'RHYME_NEAR':
      return 'Gần khớp vần';
    case 'MISSED':
      return 'Đọc nối thêm nhé';
  }
}

export function formatMobileAdultGameSummaryLines(summary: GameSummaryResponseType): {
  byGameLines: string[];
  byModeLines: string[];
} {
  const g3 = summary.byGame.G3 ?? { sessions: 0, targetsCompleted: 0, starsEarned: 0 };
  const voiceAi = summary.byMode.VOICE_AI_LIVE ?? {
    sessions: 0,
    aiExactCount: 0,
    aiCloseCount: 0,
    aiRetryCount: 0,
  };
  return {
    byGameLines: [
      `${MOBILE_GAME_V31_TITLES.G1} (G1): ${summary.byGame.G1.sessions} phiên · ${summary.byGame.G1.targetsCompleted} thử thách · ${summary.byGame.G1.starsEarned} sao`,
      `${MOBILE_GAME_V31_TITLES.G2} (G2): ${summary.byGame.G2.sessions} phiên · ${summary.byGame.G2.targetsCompleted} thử thách · ${summary.byGame.G2.starsEarned} sao`,
      `${MOBILE_GAME_V31_TITLES.G3} (G3): ${g3.sessions} phiên · ${g3.targetsCompleted} thử thách · ${g3.starsEarned} sao`,
    ],
    byModeLines: [
      `AI Giọng nói Thật (${voiceAi.sessions} phiên): Trúng đích ${voiceAi.aiExactCount} · Gần trúng ${voiceAi.aiCloseCount} · Thử lại ${voiceAi.aiRetryCount}`,
      `Chơi cùng bố mẹ (${summary.byMode.ADULT_CONFIRM.sessions} phiên): Đạt ${summary.byMode.ADULT_CONFIRM.adultExactCount} · Gần đạt ${summary.byMode.ADULT_CONFIRM.adultCloseCount} · Nói lại ${summary.byMode.ADULT_CONFIRM.adultRetryCount}`,
      `Cảm biến hơi nói (${summary.byMode.SOLO_EFFORT.sessions} phiên): ${summary.byMode.SOLO_EFFORT.soloVoiceTriggers} lượt phát hiện giọng nói`,
    ],
  };
}

/**
 * Checks whether the current mobile audio recorder state exposes real-time dBFS metering (§3).
 * If metering is not supported on the device/runtime, Mode B ("Bé tự chơi") falls back cleanly to Mode A.
 */
export function isMobileMeteringSupported(
  recorderStatus?: { metering?: number | null; isRecording?: boolean } | null,
): boolean {
  if (!recorderStatus || recorderStatus.isRecording === false) return false;
  return (
    typeof recorderStatus.metering === 'number' &&
    Number.isFinite(recorderStatus.metering) &&
    recorderStatus.metering >= -160 &&
    recorderStatus.metering <= 0
  );
}

export function createMobileGameSessionKey(
  cryptoSource?: Parameters<typeof generateClientUUID>[0],
): string {
  return generateClientUUID(cryptoSource);
}

export function buildMobileGameSessionSavePayload(
  clientSessionKey: string,
  finalState: ReturnType<typeof createGameTurnMachine>,
  selectedStage?: string | null,
): MobileGameSessionSavePayload {
  const durationSec = Math.min(900, Math.max(1, Math.round(finalState.elapsedActiveMs / 1000)));
  const resolvedStage =
    selectedStage && selectedStage !== 'ALL'
      ? selectedStage
      : (finalState.targets[0]?.curriculumStage ?? null);
  return {
    clientSessionKey,
    gameType: finalState.gameType,
    mode: finalState.mode,
    targetsSeen: finalState.targetsSeen,
    targetsCompleted: finalState.targetsCompleted,
    starsEarned: Math.min(60, finalState.starsEarned),
    soloVoiceTriggers: Math.min(60, finalState.soloVoiceTriggers),
    aiExactCount: Math.min(60, finalState.aiExactCount ?? 0),
    aiCloseCount: Math.min(60, finalState.aiCloseCount ?? 0),
    aiRetryCount: Math.min(60, finalState.aiRetryCount ?? 0),
    curriculumStage: resolvedStage,
    adultExactCount: Math.min(60, finalState.adultExactCount),
    adultCloseCount: Math.min(60, finalState.adultCloseCount),
    adultRetryCount: Math.min(60, finalState.adultRetryCount),
    techIssueCount: Math.min(60, finalState.techIssueCount),
    durationSec,
    completed: finalState.completed,
  };
}

export function shouldDisableMobileAdultDecisionButtons(phase: string): boolean {
  return phase !== 'WAIT_SPEECH';
}

export function shouldHideMobileGameTargetText(
  ageBand?: string,
  promptImage?: string | null,
): boolean {
  return ageBand === '4-6' && Boolean(promptImage);
}

export function computeMobilePromptFallbackMs(
  durationSeconds: number | null | undefined,
  defaultDurationMs = 1500,
): number {
  if (
    typeof durationSeconds === 'number' &&
    Number.isFinite(durationSeconds) &&
    durationSeconds > 0
  ) {
    return Math.ceil(durationSeconds * 1000) + 400;
  }
  return Math.max(2500, defaultDurationMs + 600);
}

export function dispatchSoloDetectorFrame(
  state: ReturnType<typeof createGameTurnMachine>,
  detectorEvent: string,
  nowMs: number,
): ReturnType<typeof createGameTurnMachine> {
  if (state.phase !== 'WAIT_SPEECH') return state;
  if (detectorEvent === 'VALID_SPEECH') {
    return reduceGameTurn(state, { type: 'SOLO_VOICE_VALID', nowMs });
  }
  if (detectorEvent === 'TOO_SHORT') {
    return reduceGameTurn(state, { type: 'SOLO_VOICE_TOO_SHORT', nowMs });
  }
  if (detectorEvent === 'TOO_LONG') {
    return reduceGameTurn(state, { type: 'SOLO_VOICE_TOO_LONG', nowMs });
  }
  if (detectorEvent === 'REPLAY_PROMPT' || detectorEvent === 'SILENCE_SKIP') {
    return reduceGameTurn(state, { type: 'SOLO_SILENCE_8S', nowMs });
  }
  return state;
}
