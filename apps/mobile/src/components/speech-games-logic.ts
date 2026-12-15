import {
  CompleteDailyTurnInput,
  GAME_MESSAGES,
  createGameTurnMachine,
  formatVietnameseG2pUnitDisplay,
  normalizeVietnameseText,
  reduceGameTurn,
  scanChildSurfaceTextForForbiddenTerms,
  type CompleteDailyTurnInputType,
  type GameFocusVerdictValue,
  type GameModeValue,
  type GameSummaryResponseType,
  type GameTypeValue,
  type GameVoiceTurnOutcomeValue,
  type PronunciationScoreResponseType,
  type PronunciationVerdictType,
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

export type MobileThreePartQualitativeStatus = 'Sáng rõ' | 'Lắng nghe thêm';

export interface MobileThreePartUnitChip {
  readonly part: 'INITIAL' | 'RIME' | 'TONE';
  readonly partLabelVi: 'Âm đầu' | 'Vần' | 'Thanh';
  readonly unitLabelVi: string | null;
  readonly ok: boolean;
  readonly statusLabelVi: MobileThreePartQualitativeStatus;
  readonly chipTextVi: string;
  readonly schoolChipTextVi: string;
}

export interface MobileThreePartSyllableCard {
  readonly index: number;
  readonly syllableLabel: string;
  readonly initial: MobileThreePartUnitChip;
  readonly rime: MobileThreePartUnitChip;
  readonly tone: MobileThreePartUnitChip;
  readonly chips: readonly [
    MobileThreePartUnitChip,
    MobileThreePartUnitChip,
    MobileThreePartUnitChip,
  ];
  readonly hintVi: string;
}

export interface MobileThreePartSyllableFeedback {
  readonly coachingHintVi: string;
  readonly syllables: readonly MobileThreePartSyllableCard[];
}

function sanitizeChildQualitativeHint(rawHint: string | null | undefined): string {
  const cleaned = (rawHint ?? '')
    .replace(/%/g, '')
    .replace(/-?\d+(?:\.\d+)?/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) {
    return 'Mình cùng lắng nghe mẫu và nói chậm rãi từng tiếng nhé!';
  }
  if (scanChildSurfaceTextForForbiddenTerms(cleaned).length > 0) {
    return 'Mình cùng lắng nghe mẫu và nói chậm rãi từng tiếng nhé!';
  }
  return cleaned;
}

function sanitizeUnitDisplayForChild(rawUnit: string | null | undefined): string | null {
  const cleaned = (rawUnit ?? '').trim();
  if (!cleaned) {
    return null;
  }
  if (scanChildSurfaceTextForForbiddenTerms(cleaned).length > 0) {
    return null;
  }
  return cleaned;
}

function makeThreePartUnitChip(
  part: 'INITIAL' | 'RIME' | 'TONE',
  partLabelVi: 'Âm đầu' | 'Vần' | 'Thanh',
  ok: boolean,
  unitLabelVi: string | null,
  showOrthographyUnits: boolean,
): MobileThreePartUnitChip {
  const cleanOk = Boolean(ok);
  const statusLabelVi: MobileThreePartQualitativeStatus = cleanOk ? 'Sáng rõ' : 'Lắng nghe thêm';
  const baseChipTextVi = `${partLabelVi}: ${statusLabelVi}`;
  const schoolChipTextVi =
    unitLabelVi && part !== 'TONE'
      ? `${partLabelVi} (${unitLabelVi}): ${statusLabelVi}`
      : baseChipTextVi;
  return {
    part,
    partLabelVi,
    unitLabelVi,
    ok: cleanOk,
    statusLabelVi,
    chipTextVi: showOrthographyUnits ? schoolChipTextVi : baseChipTextVi,
    schoolChipTextVi,
  };
}

export function buildMobileThreePartSyllableFeedback(
  pronunciation: Pick<PronunciationScoreResponseType, 'syllables' | 'coachingHint'> | null | undefined,
  options: { hideTargetText: boolean; showOrthographyUnits?: boolean },
): MobileThreePartSyllableFeedback | null {
  if (!pronunciation || !Array.isArray(pronunciation.syllables) || pronunciation.syllables.length === 0) {
    return null;
  }
  const hideTargetText = Boolean(options?.hideTargetText);
  const showOrthographyUnits = Boolean(options?.showOrthographyUnits) && !hideTargetText;
  const syllables: MobileThreePartSyllableCard[] = pronunciation.syllables.map((syl, idx) => {
    const rawText = typeof syl.text === 'string' ? syl.text.trim() : '';
    const syllableLabel = hideTargetText || !rawText ? `Tiếng ${idx + 1}` : rawText;
    const initialUnit = hideTargetText
      ? null
      : sanitizeUnitDisplayForChild(
          syl.initial !== undefined
            ? formatVietnameseG2pUnitDisplay(
                'initial',
                typeof syl.initial?.expected === 'string' ? syl.initial.expected : '',
                rawText,
              )
            : null,
        );
    const rawExpectedRime =
      typeof syl.rime?.expected === 'string' ? syl.rime.expected.trim() : '';
    const rimeUnit =
      hideTargetText || !rawExpectedRime
        ? null
        : sanitizeUnitDisplayForChild(
            formatVietnameseG2pUnitDisplay('rime', rawExpectedRime, rawText),
          );
    const rawExpectedTone =
      typeof syl.tone?.expected === 'string' ? syl.tone.expected.trim() : '';
    const toneUnit =
      hideTargetText || !rawExpectedTone ? null : sanitizeUnitDisplayForChild(rawExpectedTone);
    const initial = makeThreePartUnitChip(
      'INITIAL',
      'Âm đầu',
      Boolean(syl.initial?.ok),
      initialUnit,
      showOrthographyUnits,
    );
    const rime = makeThreePartUnitChip(
      'RIME',
      'Vần',
      Boolean(syl.rime?.ok),
      rimeUnit,
      showOrthographyUnits,
    );
    const tone = makeThreePartUnitChip(
      'TONE',
      'Thanh',
      Boolean(syl.tone?.ok),
      toneUnit,
      showOrthographyUnits,
    );
    return {
      index: idx,
      syllableLabel,
      initial,
      rime,
      tone,
      chips: [initial, rime, tone] as const,
      hintVi: sanitizeChildQualitativeHint(syl.hint),
    };
  });
  return {
    coachingHintVi: sanitizeChildQualitativeHint(pronunciation.coachingHint),
    syllables,
  };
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

/**
 * R5 P2-1: Shares the exact web SpeechGame -> daily-turn mapping:
 * - FOIL_HEARD -> CONFUSED (5 XP)
 * - TARGET_HEARD / BULLSEYE / CLOSE_HIT -> CORRECT (10 XP)
 * - EFFORT_RETRY (without FOIL_HEARD) / NO_SPEECH -> UNCLEAR (0 XP)
 */
export function mapMobileGameOutcomeToDailyTurn(
  outcome: GameVoiceTurnOutcomeValue,
  focusVerdict?: GameFocusVerdictValue | null,
): { readonly verdict: PronunciationVerdictType; readonly xpEarned: number } {
  if (focusVerdict === 'FOIL_HEARD') {
    return { verdict: 'CONFUSED', xpEarned: 5 };
  }
  if (
    focusVerdict === 'TARGET_HEARD' ||
    outcome === 'BULLSEYE' ||
    outcome === 'CLOSE_HIT'
  ) {
    return { verdict: 'CORRECT', xpEarned: 10 };
  }
  return { verdict: 'UNCLEAR', xpEarned: 0 };
}

export interface BuildMobileSpeechGameDailyTurnOptions {
  readonly sessionKey: string;
  readonly targetIndex: number;
  readonly tryIndex: number;
  readonly exerciseId: string;
  readonly targetText: string;
  readonly outcome: GameVoiceTurnOutcomeValue;
  readonly focusVerdict?: GameFocusVerdictValue | null;
  readonly detectedConfusionPair?: string | null;
  readonly durationSeconds?: number;
}

export function buildMobileSpeechGameDailyTurnPayload(
  options: BuildMobileSpeechGameDailyTurnOptions,
): CompleteDailyTurnInputType {
  const { verdict, xpEarned } = mapMobileGameOutcomeToDailyTurn(
    options.outcome,
    options.focusVerdict,
  );
  const cleanSessionKey =
    options.sessionKey.trim().replace(/[^a-zA-Z0-9_-]/g, '') || 'mob_sg_session';
  const cleanTargetIdx = Math.max(0, Math.trunc(options.targetIndex));
  const cleanTryIdx = Math.max(0, Math.trunc(options.tryIndex));
  const idempotencyKey = `sg_${cleanSessionKey}_t${cleanTargetIdx}_r${cleanTryIdx}`.slice(0, 120);
  const rawSec =
    typeof options.durationSeconds === 'number' && Number.isFinite(options.durationSeconds)
      ? options.durationSeconds
      : 8;
  const durationSeconds = Math.min(30, Math.max(1, Math.round(rawSec)));
  const cleanText = normalizeVietnameseText(options.targetText).trim().slice(0, 160);
  const cleanConfused =
    verdict === 'CONFUSED' &&
    typeof options.detectedConfusionPair === 'string' &&
    options.detectedConfusionPair.trim().length > 0
      ? options.detectedConfusionPair.trim().slice(0, 40)
      : undefined;

  return CompleteDailyTurnInput.parse({
    exerciseId: options.exerciseId.trim(),
    ...(cleanText ? { word: cleanText, targetText: cleanText } : {}),
    verdict,
    xpEarned,
    durationSeconds,
    source: 'SPEECH_GAME',
    lessonCompleted: false,
    idempotencyKey,
    ...(cleanConfused ? { confusedGroup: cleanConfused } : {}),
  });
}
