import { z } from 'zod';
import { PronunciationScoreResponse } from './daily-path.ts';
import {
  normalizeTextForForbiddenScan,
  scanTextForForbiddenUiTerms,
} from './ui-guardrails.ts';

// ============================================================================
// 1. Constants & Canonical Vietnamese Copy (0% & 0 Forbidden Terms)
// ============================================================================

export const ADULT_HOLD_MS = 600;
export const UNDO_WINDOW_MS = 3000;
export const MAX_TRIES_PER_TARGET = 3;
export const MAX_TARGETS_PER_SESSION = 8;
export const MAX_SESSION_DURATION_MS = 6 * 60 * 1000; // 6 minutes (360_000 ms)

export const CALIBRATION_DURATION_MS = 1000;
export const MIN_THRESHOLD_DB = -45;
export const NOISE_FLOOR_OFFSET_DB = 12;
export const ONSET_MIN_MS = 120;
export const SILENCE_END_WORD_MS = 500;
export const SILENCE_END_PHRASE_MS = 800;
export const IDLE_PROMPT_MS = 8000;
export const ADULT_INACTIVITY_PAUSE_MS = 30_000;
export const POST_PLAYBACK_MUTE_MS = 300;

export const GAME_MESSAGES = {
  hubTitle: 'Góc Trò chơi Luyện nói',
  hubSubtitle: 'Cùng Chim Chích lắng nghe, gọi tên tranh và lái tàu Nón Lá bằng giọng nói thật của bé!',
  modeVoiceAiLabel: 'Máy nghe bé nói',
  modeVoiceAiHint: 'Micro tự mở sau giọng mẫu: bé gọi tên tranh để điều khiển nhân vật và nhận phản hồi nhẹ nhàng.',
  modeAdultLabel: 'Chơi cùng bố mẹ',
  modeAdultHint: 'Bố mẹ ngồi cạnh lắng nghe trực tiếp và giữ nút 0.6 giây để xác nhận cho bé.',
  modeSoloLabel: 'Tập bật hơi vui',
  modeSoloHint: 'Chỉ nhận biết bé có cất tiếng rõ ràng sau giọng mẫu (dành cho lúc mới làm quen micro).',
  game1Title: 'Phi Đội Nón Lá · L / N',
  game1Subtitle: 'Nghe phân biệt và nói rõ cặp âm N – L để lái tàu Nón Lá bay tới đúng đám mây!',
  game2Title: 'Vườn Pha Lê Sáu Thanh',
  game2Subtitle: 'Cất giọng mềm mại theo sáu dấu thanh tiếng Việt để Chim Chích gom mưa pha lê lung linh!',
  game3Title: 'Truyện Kể Làng Quê',
  game3Subtitle: 'Nói cụm từ ngắn cùng Chim Chích để mở cánh cổng bước vào câu chuyện mới!',
  listenPrompt: 'Mình cùng lắng nghe câu mẫu nhé!',
  waitSpeechAdult: 'Con đọc to cho bố mẹ nghe nhé!',
  waitSpeechSolo: 'Micro đã sẵn sàng — đến lượt con cất tiếng rồi đấy!',
  waitSpeechVoiceAi: 'Đến lượt con nói rõ cho Chim Chích nghe nhé!',
  exactCelebrationG1: 'Chích nghe rõ rồi! Tàu Nón Lá bay vút lên mây nào!',
  exactCelebrationG2: 'Tuyệt diệu! Đường giọng của con đã gom trọn chùm pha lê thanh điệu!',
  exactCelebrationG3: 'Hay quá! Lời thoại của con đã mở khóa cảnh truyện tiếp theo rồi!',
  closeEncouragement: 'Gần khớp rồi! Mình nghe lại mẫu và thử thêm một lần nữa nhé!',
  retryPrompt: 'Mình nghe lại mẫu một lần rồi nói chậm rãi từng tiếng nhé!',
  tooShortPrompt: 'Mình nói rõ và vang hơn một chút nhé!',
  tooLongPrompt: 'Mình nói gọn theo đúng nhịp câu mẫu nhé!',
  adultInactivityPause: 'Bố mẹ ơi, bấm giúp bé nhé!',
  idleReplayPrompt: 'Chim Chích đọc lại một lần nữa để mình cùng nói theo nhé!',
  silenceSkipNotice: 'Mình chuyển sang thử thách mới thú vị tiếp theo nhé!',
  maxTriesEncouragement: 'Con đã rất cố gắng! Nhận ngôi sao khích lệ và sang bức tranh tiếp theo nhé!',
  micFallbackNotice: 'Micro chưa sẵn sàng nên trò chơi mở bảng để bố mẹ bấm cùng bé.',
  audioSkipNotice: 'Câu này đang bận âm thanh một chút, mình sang câu tiếp theo nhé!',
  sessionCompleteTitle: 'Hoàn thành buổi chơi hôm nay!',
  sessionCompleteBody: 'Hôm nay con đã kiên trì luyện tập cùng Chim Chích rất tuyệt!',
  unavailableDefaultReason: 'Chưa đủ bài tập đã duyệt có giọng mẫu phù hợp nhóm tuổi (cần ít nhất 5 bài).',
  summaryDisclaimer:
    'Số liệu trò chơi phản ánh hoạt động tương tác giọng nói và mức độ tham gia luyện tập tại nhà, không thay thế đánh giá của chuyên viên âm ngữ.',
} as const;

// ============================================================================
// 2. API Contracts (Zod Schemas for §6 + V30 Live Voice AI & 3 Games)
// ============================================================================

export const GameType = z.enum(['G1', 'G2', 'G3']);
export type GameTypeValue = z.infer<typeof GameType>;

export const GameMode = z.enum(['VOICE_AI_LIVE', 'ADULT_CONFIRM', 'SOLO_EFFORT']);
export type GameModeValue = z.infer<typeof GameMode>;

export const AdultGameDecision = z.enum(['EXACT', 'CLOSE', 'RETRY']);
export type AdultGameDecisionValue = z.infer<typeof AdultGameDecision>;

export const GamePairFocus = z.enum([
  'ALL',
  'l/n',
  'tr/ch',
  's/x',
  'r/d/gi',
  'ng/ngh',
  'c/k/q',
  'hỏi/ngã',
  'n/ng',
  't/c',
  'm/p',
  'final_coda',
  'tone',
]);
export type GamePairFocusValue = z.infer<typeof GamePairFocus>;
export type GamePairFocusType = GamePairFocusValue;

export const GameLnTier = z.enum([
  'L0_DISCRIMINATION',
  'L1_WORD',
  'L2_MINIMAL_PAIR',
  'L3_PHRASE',
]);
export type GameLnTierValue = z.infer<typeof GameLnTier>;

export const GameFocusVerdict = z.enum([
  'TARGET_HEARD',
  'FOIL_HEARD',
  'UNSURE',
  'NO_SPEECH',
]);
export type GameFocusVerdictValue = z.infer<typeof GameFocusVerdict>;

export const GameFocusEvidence = z.enum([
  'ASR_CONTRAST',
  'ASR_WEAK',
  'PARENT',
]);
export type GameFocusEvidenceValue = z.infer<typeof GameFocusEvidence>;

export const GameLnErrorDirection = z.enum(['L_TO_N', 'N_TO_L']);
export type GameLnErrorDirectionValue = z.infer<typeof GameLnErrorDirection>;

export const GameContentQuery = z.object({
  game: GameType.default('G1'),
  pair: GamePairFocus.optional(),
  lnTier: GameLnTier.optional(),
  stage: z
    .enum([
      'STAGE_1_ARTICULATION',
      'STAGE_2_SYLLABLE_TONE',
      'STAGE_3_WORD_POSITION',
      'STAGE_4_PHRASE_CARRIER',
      'STAGE_5_DIALOGUE_STORY',
    ])
    .optional(),
  exerciseIds: z.string().max(600).optional(),
});

export const GameContentItem = z.object({
  exerciseId: z.string().uuid(),
  targetText: z.string().min(1).max(120),
  contentUnit: z.enum(['WORD', 'PHRASE', 'SENTENCE']),
  topic: z.string().min(1).max(60),
  modelAudio: z.string().min(1).max(260),
  promptImage: z.string().max(260).nullable(),
  source: z.enum(['PLAN', 'RANDOM']),
  curriculumStage: z.string().max(40).optional(),
  phonologicalPair: z.string().max(20).optional(),
  minimalPairText: z.string().max(120).nullable().optional(),
  minimalPairAudio: z.string().max(260).nullable().optional(),
  minimalPairImage: z.string().max(260).nullable().optional(),
  southernModelAudio: z.string().max(260).nullable().optional(),
  storyBranches: z
    .array(
      z
        .object({
          id: z.string().min(1).max(40),
          label: z.string().min(1).max(80),
          targetText: z.string().min(1).max(120),
          promptImage: z.string().max(260).nullable().optional(),
          outcomeText: z.string().min(1).max(200),
        })
        .strict(),
    )
    .min(2)
    .max(3)
    .optional(),
  isTrueMinimalPair: z.boolean().optional(),
  lnTier: GameLnTier.optional(),
  dialoguePrompt: z.string().max(240).nullable().optional(),
  articulatoryTip: z.string().max(320).nullable().optional(),
  mouthAsset4d: z.string().max(260).nullable().optional(),
});
export type GameContentItemType = z.infer<typeof GameContentItem>;

export const GameVoiceTurnOutcome = z.enum(['BULLSEYE', 'CLOSE_HIT', 'EFFORT_RETRY', 'NO_SPEECH']);
export type GameVoiceTurnOutcomeValue = z.infer<typeof GameVoiceTurnOutcome>;

export const GameVoiceTurnResponse = z.object({
  outcome: GameVoiceTurnOutcome,
  rawTranscript: z.string().nullable(),
  sanitizedTranscript: z.string().nullable(),
  matchedSyllableCount: z.number().int().min(0),
  closeSyllableCount: z.number().int().min(0),
  totalSyllableCount: z.number().int().min(0),
  starsDelta: z.number().int().min(0).max(3),
  pointsOutOf10: z.number().int().min(0).max(10),
  detectedConfusionPair: z.string().nullable(),
  focusVerdict: GameFocusVerdict.optional(),
  evidence: GameFocusEvidence.nullable().optional(),
  errorDirection: GameLnErrorDirection.nullable().optional(),
  childPrompt: z.string().optional(),
  foilText: z.string().nullable().optional(),
  contrastMargin: z.number().nullable().optional(),
  targetLogProb: z.number().nullable().optional(),
  foilLogProb: z.number().nullable().optional(),
  requiresAdultConfirm: z.boolean().optional(),
  prefixSpokenCount: z.number().int().min(0).optional(),
  foilPrefixSpokenCount: z.number().int().min(0).optional(),
  pronunciationScore: PronunciationScoreResponse.nullable().optional(),
  pronunciationModel: z.string().nullable().optional(),
  calibrated: z.boolean().optional(),
  articulatoryTip: z.string(),
  mouthAsset4d: z.string(),
  syllables: z.array(
    z.object({
      index: z.number().int().min(0),
      targetSyllable: z.string(),
      observedSyllable: z.string().nullable(),
      status: z.enum(['EXACT', 'TONE_SHIFT', 'INITIAL_SHIFT', 'RHYME_NEAR', 'MISSED']),
    }),
  ),
  latencyMs: z.number().nonnegative(),
  modelName: z.string(),
});
export type GameVoiceTurnResponseType = z.infer<typeof GameVoiceTurnResponse>;

export const GameContentResponse = z.object({
  childId: z.string().uuid(),
  dataEpoch: z.number().int().min(0),
  gameType: GameType,
  available: z.boolean(),
  reason: z.string().nullable(),
  items: z.array(GameContentItem).max(12),
});
export type GameContentResponseType = z.infer<typeof GameContentResponse>;

export const GameSessionCreateInput = z
  .object({
    clientSessionKey: z.string().uuid(),
    gameType: GameType,
    mode: GameMode,
    targetsSeen: z.number().int().min(0).max(20),
    targetsCompleted: z.number().int().min(0).max(20),
    starsEarned: z.number().int().min(0).max(60),
    soloVoiceTriggers: z.number().int().min(0).max(60).default(0),
    aiExactCount: z.number().int().min(0).max(60).default(0),
    aiCloseCount: z.number().int().min(0).max(60).default(0),
    aiRetryCount: z.number().int().min(0).max(60).default(0),
    curriculumStage: z.string().max(40).nullable().optional(),
    adultExactCount: z.number().int().min(0).max(60).default(0),
    adultCloseCount: z.number().int().min(0).max(60).default(0),
    adultRetryCount: z.number().int().min(0).max(60).default(0),
    techIssueCount: z.number().int().min(0).max(60).default(0),
    lnLevel: z.string().max(32).nullable().optional(),
    lnTargetHeardCount: z.number().int().min(0).max(60).default(0),
    lnFoilHeardCount: z.number().int().min(0).max(60).default(0),
    lnUnsureCount: z.number().int().min(0).max(60).default(0),
    lnParentConfirmedCount: z.number().int().min(0).max(60).default(0),
    lnDirectionLtoN: z.number().int().min(0).max(60).default(0),
    lnDirectionNtoL: z.number().int().min(0).max(60).default(0),
    lnListeningCorrect: z.number().int().min(0).max(60).default(0),
    lnListeningTotal: z.number().int().min(0).max(60).default(0),
    lnTargetNCorrect: z.number().int().min(0).max(60).default(0),
    lnTargetNTotal: z.number().int().min(0).max(60).default(0),
    lnTargetLCorrect: z.number().int().min(0).max(60).default(0),
    lnTargetLTotal: z.number().int().min(0).max(60).default(0),
    durationSec: z.number().int().min(0).max(900),
    completed: z.boolean(),
  })
  .superRefine((val, ctx) => {
    if (val.targetsCompleted > val.targetsSeen) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['targetsCompleted'],
        message: 'targetsCompleted cannot exceed targetsSeen',
      });
    }
  });
export type GameSessionCreateInputType = z.infer<typeof GameSessionCreateInput>;

export const GameSessionResponse = z.object({
  id: z.string().uuid(),
  childId: z.string().uuid(),
  dataEpoch: z.number().int().min(0),
  clientSessionKey: z.string().uuid(),
  gameType: GameType,
  mode: GameMode,
  targetsSeen: z.number().int().min(0),
  targetsCompleted: z.number().int().min(0),
  starsEarned: z.number().int().min(0),
  soloVoiceTriggers: z.number().int().min(0),
  aiExactCount: z.number().int().min(0).optional(),
  aiCloseCount: z.number().int().min(0).optional(),
  aiRetryCount: z.number().int().min(0).optional(),
  curriculumStage: z.string().nullable().optional(),
  adultExactCount: z.number().int().min(0),
  adultCloseCount: z.number().int().min(0),
  adultRetryCount: z.number().int().min(0),
  techIssueCount: z.number().int().min(0),
  lnLevel: z.string().nullable().optional(),
  lnTargetHeardCount: z.number().int().min(0).optional(),
  lnFoilHeardCount: z.number().int().min(0).optional(),
  lnUnsureCount: z.number().int().min(0).optional(),
  lnParentConfirmedCount: z.number().int().min(0).optional(),
  lnDirectionLtoN: z.number().int().min(0).optional(),
  lnDirectionNtoL: z.number().int().min(0).optional(),
  lnListeningCorrect: z.number().int().min(0).optional(),
  lnListeningTotal: z.number().int().min(0).optional(),
  lnTargetNCorrect: z.number().int().min(0).optional(),
  lnTargetNTotal: z.number().int().min(0).optional(),
  lnTargetLCorrect: z.number().int().min(0).optional(),
  lnTargetLTotal: z.number().int().min(0).optional(),
  durationSec: z.number().int().min(0),
  completed: z.boolean(),
  startedAt: z.string(),
  completedAt: z.string().nullable(),
});
export type GameSessionResponseType = z.infer<typeof GameSessionResponse>;

export const GameLnSummary = z.object({
  sessionsWithLn: z.number().int().min(0),
  targetHeardCount: z.number().int().min(0),
  foilHeardCount: z.number().int().min(0),
  unsureCount: z.number().int().min(0),
  parentConfirmedCount: z.number().int().min(0),
  directionLtoN: z.number().int().min(0),
  directionNtoL: z.number().int().min(0),
  listeningCorrect: z.number().int().min(0),
  listeningTotal: z.number().int().min(0),
  targetNCorrect: z.number().int().min(0),
  targetNTotal: z.number().int().min(0),
  targetLCorrect: z.number().int().min(0),
  targetLTotal: z.number().int().min(0),
  prevWindowTargetHeardCount: z.number().int().min(0),
  prevWindowSessionsWithLn: z.number().int().min(0),
  prevWindowTargetNCorrect: z.number().int().min(0),
  prevWindowTargetNTotal: z.number().int().min(0),
  prevWindowTargetLCorrect: z.number().int().min(0),
  prevWindowTargetLTotal: z.number().int().min(0),
});
export type GameLnSummaryType = z.infer<typeof GameLnSummary>;

export const GameSummaryQuery = z.object({
  days: z.coerce.number().int().min(1).max(31).default(7),
});

export const GameSummaryResponse = z.object({
  childId: z.string().uuid(),
  dataEpoch: z.number().int().min(0),
  windowDays: z.number().int().min(1).max(31),
  totalSessions: z.number().int().min(0),
  completedSessions: z.number().int().min(0),
  totalDurationSec: z.number().int().min(0),
  totalTargetsSeen: z.number().int().min(0),
  totalTargetsCompleted: z.number().int().min(0),
  totalStarsEarned: z.number().int().min(0),
  byGame: z.object({
    G1: z.object({
      sessions: z.number().int().min(0),
      targetsCompleted: z.number().int().min(0),
      starsEarned: z.number().int().min(0),
    }),
    G2: z.object({
      sessions: z.number().int().min(0),
      targetsCompleted: z.number().int().min(0),
      starsEarned: z.number().int().min(0),
    }),
    G3: z
      .object({
        sessions: z.number().int().min(0),
        targetsCompleted: z.number().int().min(0),
        starsEarned: z.number().int().min(0),
      })
      .optional(),
  }),
  byMode: z.object({
    VOICE_AI_LIVE: z
      .object({
        sessions: z.number().int().min(0),
        aiExactCount: z.number().int().min(0),
        aiCloseCount: z.number().int().min(0),
        aiRetryCount: z.number().int().min(0),
      })
      .optional(),
    ADULT_CONFIRM: z.object({
      sessions: z.number().int().min(0),
      adultExactCount: z.number().int().min(0),
      adultCloseCount: z.number().int().min(0),
      adultRetryCount: z.number().int().min(0),
    }),
    SOLO_EFFORT: z.object({
      sessions: z.number().int().min(0),
      soloVoiceTriggers: z.number().int().min(0),
    }),
  }),
  lnSummary: GameLnSummary.optional(),
  disclaimer: z.string().min(1),
});
export type GameSummaryResponseType = z.infer<typeof GameSummaryResponse>;

// ============================================================================
// 3. Shared Turn-Handler State Machine (G9-02: L1–L10, B02–B05)
// ============================================================================

export type GameTurnPhase =
  | 'LISTEN_PROMPT'
  | 'WAIT_SPEECH'
  | 'PAUSED'
  | 'SESSION_COMPLETE';

export type GameActionEffect =
  | 'NONE'
  | 'ACTION_MAIN'
  | 'ACTION_ENCOURAGE'
  | 'ACTION_MAX_TRIES_STAR'
  | 'ACTION_NEUTRAL_SKIP';

export interface GameTargetItem extends GameContentItemType {
  modelAudioDurationMs?: number;
}

export interface GameUndoSnapshot {
  expiresAtMs: number;
  currentTargetIndex: number;
  tryIndex: number;
  targetsSeen: number;
  targetsCompleted: number;
  starsEarned: number;
  adultExactCount: number;
  adultCloseCount: number;
  adultRetryCount: number;
  phase: GameTurnPhase;
}

export interface GameTurnState {
  gameType: GameTypeValue;
  mode: GameModeValue;
  allowCloseOption: boolean;
  targets: GameTargetItem[];
  currentTargetIndex: number;
  tryIndex: number;
  audioRetryCount: number;
  silencePromptCount: number;
  phase: GameTurnPhase;
  lastEffect: GameActionEffect;
  lastBannerMessage: string;
  startedAtMs: number;
  elapsedActiveMs: number;
  lastTickMs: number;
  waitSpeechStartedAtMs?: number | null;
  mutedUntilMs: number;
  timeLimitReached: boolean;
  targetsSeen: number;
  targetsCompleted: number;
  starsEarned: number;
  soloVoiceTriggers: number;
  aiExactCount?: number;
  aiCloseCount?: number;
  aiRetryCount?: number;
  lastVoiceTranscript?: string | null;
  lastArticulatoryTip?: string | null;
  consecutiveMissCount?: number;
  adultExactCount: number;
  adultCloseCount: number;
  adultRetryCount: number;
  techIssueCount: number;
  completed: boolean;
  undoSnapshot: GameUndoSnapshot | null;
}

export type GameTurnEvent =
  | { type: 'PROMPT_AUDIO_ENDED'; nowMs: number }
  | { type: 'PROMPT_AUDIO_ERROR'; nowMs: number }
  | { type: 'REPLAY_PROMPT_REQUESTED'; nowMs: number }
  | {
      type: 'ADULT_CONFIRM_HOLD';
      decision: AdultGameDecisionValue;
      holdDurationMs: number;
      nowMs: number;
    }
  | { type: 'UNDO_ADULT_DECISION'; nowMs: number }
  | {
      type: 'VOICE_AI_RESULT';
      outcome: GameVoiceTurnOutcomeValue;
      focusVerdict?: GameFocusVerdictValue;
      childPrompt?: string | null;
      maxTriesForTarget?: number;
      transcript: string | null;
      articulatoryTip: string | null;
      starsDelta: number;
      nowMs: number;
    }
  | { type: 'SOLO_VOICE_VALID'; nowMs: number }
  | { type: 'SOLO_VOICE_TOO_SHORT'; nowMs: number }
  | { type: 'SOLO_VOICE_TOO_LONG'; nowMs: number }
  | { type: 'SOLO_SILENCE_8S'; nowMs: number }
  | { type: 'MIC_UNAVAILABLE'; nowMs: number }
  | { type: 'SWITCH_MODE'; mode: GameModeValue; nowMs: number }
  | { type: 'SET_ALLOW_CLOSE_OPTION'; allowCloseOption: boolean }
  | { type: 'PAUSE'; nowMs: number }
  | { type: 'RESUME'; nowMs: number }
  | { type: 'EARLY_EXIT'; nowMs: number }
  | { type: 'TICK'; nowMs: number };

export function createGameTurnMachine(options: {
  gameType: GameTypeValue;
  mode?: GameModeValue;
  targets: GameTargetItem[];
  nowMs?: number;
  allowCloseOption?: boolean;
}): GameTurnState {
  const nowMs = options.nowMs ?? Date.now();
  const cappedTargets = options.targets.slice(0, MAX_TARGETS_PER_SESSION);
  const firstDuration = cappedTargets[0]?.modelAudioDurationMs ?? 1000;
  return {
    gameType: options.gameType,
    mode: options.mode ?? 'ADULT_CONFIRM',
    allowCloseOption: options.allowCloseOption ?? true,
    targets: cappedTargets,
    currentTargetIndex: 0,
    tryIndex: 1,
    audioRetryCount: 0,
    silencePromptCount: 0,
    phase: cappedTargets.length > 0 ? 'LISTEN_PROMPT' : 'SESSION_COMPLETE',
    lastEffect: 'NONE',
    lastBannerMessage: GAME_MESSAGES.listenPrompt,
    startedAtMs: nowMs,
    elapsedActiveMs: 0,
    lastTickMs: nowMs,
    waitSpeechStartedAtMs: null,
    mutedUntilMs: nowMs + firstDuration + POST_PLAYBACK_MUTE_MS,
    timeLimitReached: false,
    targetsSeen: cappedTargets.length > 0 ? 1 : 0,
    targetsCompleted: 0,
    starsEarned: 0,
    soloVoiceTriggers: 0,
    aiExactCount: 0,
    aiCloseCount: 0,
    aiRetryCount: 0,
    lastVoiceTranscript: null,
    lastArticulatoryTip: null,
    adultExactCount: 0,
    adultCloseCount: 0,
    adultRetryCount: 0,
    techIssueCount: 0,
    completed: cappedTargets.length === 0,
    undoSnapshot: null,
  };
}

function updateClock(state: GameTurnState, nowMs: number): GameTurnState {
  if (state.phase === 'PAUSED' || state.phase === 'SESSION_COMPLETE') {
    return { ...state, lastTickMs: nowMs };
  }
  const delta = Math.max(0, nowMs - state.lastTickMs);
  const elapsedActiveMs = state.elapsedActiveMs + delta;
  const timeLimitReached = state.timeLimitReached || elapsedActiveMs >= MAX_SESSION_DURATION_MS;
  return {
    ...state,
    elapsedActiveMs,
    lastTickMs: nowMs,
    timeLimitReached,
  };
}

function advanceOrCompleteSession(
  state: GameTurnState,
  nowMs: number,
  effect: GameActionEffect,
  bannerMessage: string
): GameTurnState {
  const nextIndex = state.currentTargetIndex + 1;
  // L6: End session if all targets (max 8) are done OR 6-minute time limit was reached during this target
  if (nextIndex >= state.targets.length || state.timeLimitReached) {
    return {
      ...state,
      phase: 'SESSION_COMPLETE',
      waitSpeechStartedAtMs: null,
      lastEffect: effect,
      lastBannerMessage: GAME_MESSAGES.sessionCompleteBody,
      completed: true,
    };
  }
  const nextTarget = state.targets[nextIndex];
  const nextAudioDuration = nextTarget?.modelAudioDurationMs ?? 1000;
  return {
    ...state,
    currentTargetIndex: nextIndex,
    tryIndex: 1,
    audioRetryCount: 0,
    silencePromptCount: 0,
    targetsSeen: Math.max(state.targetsSeen, nextIndex + 1),
    phase: 'LISTEN_PROMPT',
    waitSpeechStartedAtMs: null,
    lastEffect: effect,
    lastBannerMessage: bannerMessage,
    mutedUntilMs: nowMs + nextAudioDuration + POST_PLAYBACK_MUTE_MS,
  };
}

export function reduceGameTurn(rawState: GameTurnState, event: GameTurnEvent): GameTurnState {
  if (event.type === 'SET_ALLOW_CLOSE_OPTION') {
    return { ...rawState, allowCloseOption: event.allowCloseOption };
  }

  const state = 'nowMs' in event ? updateClock(rawState, event.nowMs) : rawState;

  if (state.phase === 'SESSION_COMPLETE') {
    return state;
  }

  switch (event.type) {
    case 'TICK': {
      // L4: In Mode A (ADULT_CONFIRM), auto-pause after 30s without adult confirmation in WAIT_SPEECH
      if (
        state.mode === 'ADULT_CONFIRM' &&
        state.phase === 'WAIT_SPEECH' &&
        typeof state.waitSpeechStartedAtMs === 'number' &&
        event.nowMs - state.waitSpeechStartedAtMs >= ADULT_INACTIVITY_PAUSE_MS
      ) {
        return {
          ...state,
          phase: 'PAUSED',
          waitSpeechStartedAtMs: null,
          lastBannerMessage: GAME_MESSAGES.adultInactivityPause,
        };
      }
      return state;
    }

    case 'PAUSE': {
      return {
        ...state,
        phase: 'PAUSED',
        waitSpeechStartedAtMs: null,
      };
    }

    case 'RESUME': {
      if (state.phase !== 'PAUSED') return state;
      const currentTarget = state.targets[state.currentTargetIndex];
      const audioDuration = currentTarget?.modelAudioDurationMs ?? 1000;
      return {
        ...state,
        phase: 'LISTEN_PROMPT',
        waitSpeechStartedAtMs: null,
        lastBannerMessage: GAME_MESSAGES.listenPrompt,
        mutedUntilMs: event.nowMs + audioDuration + POST_PLAYBACK_MUTE_MS,
      };
    }

    case 'EARLY_EXIT': {
      return {
        ...state,
        phase: 'SESSION_COMPLETE',
        waitSpeechStartedAtMs: null,
        completed: false,
      };
    }

    case 'SWITCH_MODE': {
      return {
        ...state,
        mode: event.mode,
        waitSpeechStartedAtMs: state.phase === 'WAIT_SPEECH' ? event.nowMs : null,
        lastBannerMessage:
          event.mode === 'ADULT_CONFIRM'
            ? GAME_MESSAGES.waitSpeechAdult
            : event.mode === 'VOICE_AI_LIVE'
              ? GAME_MESSAGES.waitSpeechVoiceAi
              : GAME_MESSAGES.waitSpeechSolo,
      };
    }

    case 'MIC_UNAVAILABLE': {
      // L9 & B02: Auto fallback to Mode A (ADULT_CONFIRM) and increment techIssueCount
      return {
        ...state,
        mode: 'ADULT_CONFIRM',
        waitSpeechStartedAtMs: state.phase === 'WAIT_SPEECH' ? event.nowMs : null,
        techIssueCount: state.techIssueCount + 1,
        lastBannerMessage: GAME_MESSAGES.micFallbackNotice,
      };
    }

    case 'PROMPT_AUDIO_ENDED': {
      return {
        ...state,
        phase: 'WAIT_SPEECH',
        waitSpeechStartedAtMs: event.nowMs,
        mutedUntilMs: event.nowMs + POST_PLAYBACK_MUTE_MS,
        lastBannerMessage:
          state.mode === 'ADULT_CONFIRM'
            ? GAME_MESSAGES.waitSpeechAdult
            : state.mode === 'VOICE_AI_LIVE'
              ? GAME_MESSAGES.waitSpeechVoiceAi
              : GAME_MESSAGES.waitSpeechSolo,
      };
    }

    case 'REPLAY_PROMPT_REQUESTED': {
      const currentTarget = state.targets[state.currentTargetIndex];
      const audioDuration = currentTarget?.modelAudioDurationMs ?? 1000;
      return {
        ...state,
        phase: 'LISTEN_PROMPT',
        waitSpeechStartedAtMs: null,
        mutedUntilMs: event.nowMs + audioDuration + POST_PLAYBACK_MUTE_MS,
        lastBannerMessage: GAME_MESSAGES.listenPrompt,
      };
    }

    case 'PROMPT_AUDIO_ERROR': {
      // L10: Retry once; if still failing, increment techIssueCount and skip target without penalty
      if (state.audioRetryCount < 1) {
        return {
          ...state,
          audioRetryCount: state.audioRetryCount + 1,
          phase: 'LISTEN_PROMPT',
          waitSpeechStartedAtMs: null,
        };
      }
      const nextState: GameTurnState = {
        ...state,
        techIssueCount: state.techIssueCount + 1,
      };
      return advanceOrCompleteSession(
        nextState,
        event.nowMs,
        'ACTION_NEUTRAL_SKIP',
        GAME_MESSAGES.audioSkipNotice
      );
    }

    case 'UNDO_ADULT_DECISION': {
      // B04: Restore snapshot if within 3s window
      if (!state.undoSnapshot || event.nowMs > state.undoSnapshot.expiresAtMs) {
        return state;
      }
      const snap = state.undoSnapshot;
      return {
        ...state,
        currentTargetIndex: snap.currentTargetIndex,
        tryIndex: snap.tryIndex,
        targetsSeen: snap.targetsSeen,
        targetsCompleted: snap.targetsCompleted,
        starsEarned: snap.starsEarned,
        adultExactCount: snap.adultExactCount,
        adultCloseCount: snap.adultCloseCount,
        adultRetryCount: snap.adultRetryCount,
        phase: snap.phase,
        waitSpeechStartedAtMs: snap.phase === 'WAIT_SPEECH' ? event.nowMs : null,
        completed: false,
        undoSnapshot: null,
        lastEffect: 'NONE',
        lastBannerMessage: GAME_MESSAGES.waitSpeechAdult,
      };
    }

    case 'ADULT_CONFIRM_HOLD': {
      // B05: Ignore adult actions unless prompt playback has completed (WAIT_SPEECH) and hold >= 600ms
      if (state.phase !== 'WAIT_SPEECH' || event.holdDurationMs < ADULT_HOLD_MS) {
        return state;
      }
      const undoSnapshot: GameUndoSnapshot = {
        expiresAtMs: event.nowMs + UNDO_WINDOW_MS,
        currentTargetIndex: state.currentTargetIndex,
        tryIndex: state.tryIndex,
        targetsSeen: state.targetsSeen,
        targetsCompleted: state.targetsCompleted,
        starsEarned: state.starsEarned,
        adultExactCount: state.adultExactCount,
        adultCloseCount: state.adultCloseCount,
        adultRetryCount: state.adultRetryCount,
        phase: 'WAIT_SPEECH',
      };

      const decision =
        event.decision === 'CLOSE' && !state.allowCloseOption ? 'RETRY' : event.decision;

      if (decision === 'EXACT') {
        const updated: GameTurnState = {
          ...state,
          starsEarned: state.starsEarned + 1,
          targetsCompleted: state.targetsCompleted + 1,
          adultExactCount: state.adultExactCount + 1,
          undoSnapshot,
        };
        const msg =
          state.gameType === 'G1'
            ? GAME_MESSAGES.exactCelebrationG1
            : state.gameType === 'G3'
              ? GAME_MESSAGES.exactCelebrationG3
              : GAME_MESSAGES.exactCelebrationG2;
        return advanceOrCompleteSession(updated, event.nowMs, 'ACTION_MAIN', msg);
      }

      if (decision === 'CLOSE') {
        const nextAdultClose = state.adultCloseCount + 1;
        if (state.tryIndex >= MAX_TRIES_PER_TARGET) {
          // L5 & B03: Max 3 tries reached -> reward encouragement star and move to next target
          const updated: GameTurnState = {
            ...state,
            adultCloseCount: nextAdultClose,
            starsEarned: state.starsEarned + 1,
            targetsCompleted: state.targetsCompleted + 1,
            undoSnapshot,
          };
          return advanceOrCompleteSession(
            updated,
            event.nowMs,
            'ACTION_MAX_TRIES_STAR',
            GAME_MESSAGES.maxTriesEncouragement
          );
        }
        const currentTarget = state.targets[state.currentTargetIndex];
        const audioDuration = currentTarget?.modelAudioDurationMs ?? 1000;
        return {
          ...state,
          adultCloseCount: nextAdultClose,
          tryIndex: state.tryIndex + 1,
          phase: 'LISTEN_PROMPT',
          waitSpeechStartedAtMs: null,
          mutedUntilMs: event.nowMs + audioDuration + POST_PLAYBACK_MUTE_MS,
          lastEffect: 'ACTION_ENCOURAGE',
          lastBannerMessage: GAME_MESSAGES.closeEncouragement,
          undoSnapshot,
        };
      }

      // RETRY
      const nextAdultRetry = state.adultRetryCount + 1;
      if (state.tryIndex >= MAX_TRIES_PER_TARGET) {
        // L5 & B03: Max 3 tries reached -> reward encouragement star and move to next target
        const updated: GameTurnState = {
          ...state,
          adultRetryCount: nextAdultRetry,
          starsEarned: state.starsEarned + 1,
          targetsCompleted: state.targetsCompleted + 1,
          undoSnapshot,
        };
        return advanceOrCompleteSession(
          updated,
          event.nowMs,
          'ACTION_MAX_TRIES_STAR',
          GAME_MESSAGES.maxTriesEncouragement
        );
      }
      const currentTarget = state.targets[state.currentTargetIndex];
      const audioDuration = currentTarget?.modelAudioDurationMs ?? 1000;
      return {
        ...state,
        adultRetryCount: nextAdultRetry,
        tryIndex: state.tryIndex + 1,
        phase: 'LISTEN_PROMPT',
        waitSpeechStartedAtMs: null,
        mutedUntilMs: event.nowMs + audioDuration + POST_PLAYBACK_MUTE_MS,
        lastEffect: 'NONE',
        lastBannerMessage: GAME_MESSAGES.retryPrompt,
        undoSnapshot,
      };
    }

    case 'VOICE_AI_RESULT': {
      if (state.phase !== 'WAIT_SPEECH') return state;
      const effectiveMaxTries =
        typeof event.maxTriesForTarget === 'number' && event.maxTriesForTarget >= 1
          ? event.maxTriesForTarget
          : MAX_TRIES_PER_TARGET;
      const isFoilOrUnsure =
        event.focusVerdict === 'FOIL_HEARD' || event.focusVerdict === 'UNSURE';

      if (event.outcome === 'BULLSEYE' && !isFoilOrUnsure) {
        const gained = Math.max(1, Math.min(3, event.starsDelta || 2));
        const updated: GameTurnState = {
          ...state,
          starsEarned: state.starsEarned + gained,
          targetsCompleted: state.targetsCompleted + 1,
          soloVoiceTriggers: state.soloVoiceTriggers + 1,
          aiExactCount: (state.aiExactCount ?? 0) + 1,
          consecutiveMissCount: 0,
          lastVoiceTranscript: event.transcript,
          lastArticulatoryTip: event.articulatoryTip,
        };
        const msg =
          event.childPrompt ||
          (state.gameType === 'G1'
            ? GAME_MESSAGES.exactCelebrationG1
            : state.gameType === 'G2'
              ? GAME_MESSAGES.exactCelebrationG2
              : GAME_MESSAGES.exactCelebrationG3);
        return advanceOrCompleteSession(updated, event.nowMs, 'ACTION_MAIN', msg);
      }
      if (event.outcome === 'CLOSE_HIT' && !isFoilOrUnsure) {
        const nextClose = (state.aiCloseCount ?? 0) + 1;
        if (state.tryIndex >= Math.min(2, effectiveMaxTries)) {
          const updated: GameTurnState = {
            ...state,
            starsEarned: state.starsEarned + 1,
            targetsCompleted: state.targetsCompleted + 1,
            soloVoiceTriggers: state.soloVoiceTriggers + 1,
            aiCloseCount: nextClose,
            consecutiveMissCount: 0,
            lastVoiceTranscript: event.transcript,
            lastArticulatoryTip: event.articulatoryTip,
          };
          return advanceOrCompleteSession(
            updated,
            event.nowMs,
            'ACTION_ENCOURAGE',
            event.childPrompt || event.articulatoryTip || GAME_MESSAGES.maxTriesEncouragement,
          );
        }
        return {
          ...state,
          aiCloseCount: nextClose,
          tryIndex: state.tryIndex + 1,
          waitSpeechStartedAtMs: event.nowMs,
          lastEffect: 'ACTION_ENCOURAGE',
          lastVoiceTranscript: event.transcript,
          lastArticulatoryTip: event.articulatoryTip,
          lastBannerMessage:
            event.childPrompt || event.articulatoryTip || GAME_MESSAGES.closeEncouragement,
        };
      }
      const nextRetry = (state.aiRetryCount ?? 0) + 1;
      const nextConsecutiveMiss = (state.consecutiveMissCount ?? 0) + 1;
      if (state.tryIndex >= effectiveMaxTries) {
        // Effort encouragement star ONLY after completing all tries on non-FOIL turns;
        // on FOIL_HEARD, advance gently without rewarding the substituted phoneme with a star!
        const effortStar = event.focusVerdict === 'FOIL_HEARD' ? 0 : 1;
        const updated: GameTurnState = {
          ...state,
          starsEarned: state.starsEarned + effortStar,
          targetsCompleted: state.targetsCompleted + 1,
          aiRetryCount: nextRetry,
          consecutiveMissCount: nextConsecutiveMiss,
          lastVoiceTranscript: event.transcript,
          lastArticulatoryTip: event.articulatoryTip,
        };
        return advanceOrCompleteSession(
          updated,
          event.nowMs,
          effortStar > 0 ? 'ACTION_MAX_TRIES_STAR' : 'ACTION_NEUTRAL_SKIP',
          event.childPrompt || GAME_MESSAGES.maxTriesEncouragement,
        );
      }
      return {
        ...state,
        aiRetryCount: nextRetry,
        consecutiveMissCount: nextConsecutiveMiss,
        tryIndex: state.tryIndex + 1,
        waitSpeechStartedAtMs: event.nowMs,
        lastEffect: 'NONE',
        lastVoiceTranscript: event.transcript,
        lastArticulatoryTip: event.articulatoryTip,
        lastBannerMessage: event.childPrompt || event.articulatoryTip || GAME_MESSAGES.retryPrompt,
      };
    }

    case 'SOLO_VOICE_VALID': {
      if (state.phase !== 'WAIT_SPEECH') return state;
      const updated: GameTurnState = {
        ...state,
        starsEarned: state.starsEarned + 1,
        targetsCompleted: state.targetsCompleted + 1,
        soloVoiceTriggers: state.soloVoiceTriggers + 1,
      };
      const msg =
        state.gameType === 'G1'
          ? GAME_MESSAGES.exactCelebrationG1
          : state.gameType === 'G2'
            ? GAME_MESSAGES.exactCelebrationG2
            : GAME_MESSAGES.exactCelebrationG3;
      return advanceOrCompleteSession(updated, event.nowMs, 'ACTION_MAIN', msg);
    }

    case 'SOLO_VOICE_TOO_SHORT': {
      if (state.phase !== 'WAIT_SPEECH') return state;
      return {
        ...state,
        lastBannerMessage: GAME_MESSAGES.tooShortPrompt,
      };
    }

    case 'SOLO_VOICE_TOO_LONG': {
      if (state.phase !== 'WAIT_SPEECH') return state;
      return {
        ...state,
        lastBannerMessage: GAME_MESSAGES.tooLongPrompt,
      };
    }

    case 'SOLO_SILENCE_8S': {
      if (state.phase !== 'WAIT_SPEECH') return state;
      if (state.silencePromptCount === 0) {
        const currentTarget = state.targets[state.currentTargetIndex];
        const audioDuration = currentTarget?.modelAudioDurationMs ?? 1000;
        return {
          ...state,
          silencePromptCount: 1,
          phase: 'LISTEN_PROMPT',
          waitSpeechStartedAtMs: null,
          mutedUntilMs: event.nowMs + audioDuration + POST_PLAYBACK_MUTE_MS,
          lastBannerMessage: GAME_MESSAGES.idleReplayPrompt,
        };
      }
      return advanceOrCompleteSession(
        state,
        event.nowMs,
        'ACTION_NEUTRAL_SKIP',
        GAME_MESSAGES.silenceSkipNotice
      );
    }
  }
}

// ============================================================================
// 4. Volume-Only Speech Activity Detector (G9-03: §3, B01, B06, B07, B10)
// ============================================================================

export type DetectorEvent =
  | 'CALIBRATING'
  | 'MUTED'
  | 'IDLE'
  | 'SPEAKING'
  | 'TOO_SHORT'
  | 'TOO_LONG'
  | 'VALID_SPEECH'
  | 'REPLAY_PROMPT'
  | 'SILENCE_SKIP';

export interface DetectorFrameResult {
  event: DetectorEvent;
  currentDb: number;
  thresholdDb: number;
  speechDurationMs?: number;
}

export class SpeechActivityDetector {
  private contentUnit: 'WORD' | 'PHRASE' | 'SENTENCE';
  private modelAudioDurationMs: number;
  private calibrationStartMs: number;
  private calibrationSamples: number[] = [];
  private calibrated = false;
  private noiseFloorDb = -60;
  private thresholdDb = MIN_THRESHOLD_DB;
  private mutedUntilMs = 0;

  private onsetCandidateStartMs: number | null = null;
  private speakingStartMs: number | null = null;
  private lastAboveThresholdMs: number | null = null;
  private silenceStartMs: number | null = null;
  private overlongRejected = false;
  private overlongNotified = false;

  private idleWaitStartMs: number;
  private idlePromptCount = 0;

  constructor(options: {
    contentUnit: 'WORD' | 'PHRASE' | 'SENTENCE';
    modelAudioDurationMs?: number;
    startTimeMs?: number;
  }) {
    this.contentUnit = options.contentUnit;
    this.modelAudioDurationMs = options.modelAudioDurationMs ?? 1000;
    const start = options.startTimeMs ?? 0;
    this.calibrationStartMs = start;
    this.idleWaitStartMs = start;
  }

  isCalibrated(): boolean {
    return this.calibrated;
  }

  getThresholdDb(): number {
    return this.thresholdDb;
  }

  getNoiseFloorDb(): number {
    return this.noiseFloorDb;
  }

  muteUntil(timestampMs: number): void {
    this.mutedUntilMs = Math.max(this.mutedUntilMs, timestampMs);
    this.onsetCandidateStartMs = null;
    this.speakingStartMs = null;
    this.lastAboveThresholdMs = null;
    this.silenceStartMs = null;
    this.overlongRejected = false;
    this.overlongNotified = false;
    this.idleWaitStartMs = Math.max(this.idleWaitStartMs, timestampMs);
  }

  resetForNewTarget(
    contentUnit: 'WORD' | 'PHRASE' | 'SENTENCE',
    modelAudioDurationMs = 1000,
    nowMs = 0
  ): void {
    this.contentUnit = contentUnit;
    this.modelAudioDurationMs = modelAudioDurationMs;
    this.onsetCandidateStartMs = null;
    this.speakingStartMs = null;
    this.lastAboveThresholdMs = null;
    this.silenceStartMs = null;
    this.overlongRejected = false;
    this.overlongNotified = false;
    this.idleWaitStartMs = Math.max(nowMs, this.mutedUntilMs);
    this.idlePromptCount = 0;
  }

  pushFrame(nowMs: number, rawDb: number): DetectorFrameResult {
    const db = Number.isFinite(rawDb) ? Math.max(-100, Math.min(0, rawDb)) : -100;

    // 1. 1s Noise floor calibration
    if (!this.calibrated) {
      this.calibrationSamples.push(db);
      if (nowMs - this.calibrationStartMs >= CALIBRATION_DURATION_MS) {
        const sum = this.calibrationSamples.reduce((acc, v) => acc + v, 0);
        this.noiseFloorDb =
          this.calibrationSamples.length > 0 ? sum / this.calibrationSamples.length : -60;
        this.thresholdDb = Math.max(
          this.noiseFloorDb + NOISE_FLOOR_OFFSET_DB,
          MIN_THRESHOLD_DB
        );
        this.calibrated = true;
        this.idleWaitStartMs = Math.max(nowMs, this.mutedUntilMs);
      } else {
        return { event: 'CALIBRATING', currentDb: db, thresholdDb: this.thresholdDb };
      }
    }

    // 2. B01: Muted during modelAudio playback + 300ms post-playback
    if (nowMs <= this.mutedUntilMs) {
      this.idleWaitStartMs = nowMs;
      return { event: 'MUTED', currentDb: db, thresholdDb: this.thresholdDb };
    }

    const minValidDurationMs = Math.max(250, Math.round(0.3 * this.modelAudioDurationMs));
    const maxValidDurationMs = Math.min(6000, Math.round(3.5 * this.modelAudioDurationMs));
    const requiredSilenceEndMs =
      this.contentUnit === 'SENTENCE' || this.contentUnit === 'PHRASE'
        ? SILENCE_END_PHRASE_MS
        : SILENCE_END_WORD_MS;

    const isAbove = db >= this.thresholdDb;

    if (isAbove) {
      this.silenceStartMs = null;
      this.lastAboveThresholdMs = nowMs;
      if (this.speakingStartMs === null) {
        if (this.onsetCandidateStartMs === null) {
          this.onsetCandidateStartMs = nowMs;
        }
        const candidateElapsed = nowMs - this.onsetCandidateStartMs;
        if (candidateElapsed >= ONSET_MIN_MS) {
          this.speakingStartMs = this.onsetCandidateStartMs;
        } else {
          return { event: 'IDLE', currentDb: db, thresholdDb: this.thresholdDb };
        }
      }

      const activeSpeechMs = nowMs - this.speakingStartMs;
      // B06: Reject continuous loud noise / screaming exceeding maxValidDurationMs (do NOT fire VALID_SPEECH)
      if (activeSpeechMs > maxValidDurationMs) {
        this.overlongRejected = true;
        this.idleWaitStartMs = nowMs;
        if (!this.overlongNotified) {
          this.overlongNotified = true;
          return {
            event: 'TOO_LONG',
            currentDb: db,
            thresholdDb: this.thresholdDb,
            speechDurationMs: activeSpeechMs,
          };
        }
        return {
          event: 'SPEAKING',
          currentDb: db,
          thresholdDb: this.thresholdDb,
          speechDurationMs: activeSpeechMs,
        };
      }

      return {
        event: 'SPEAKING',
        currentDb: db,
        thresholdDb: this.thresholdDb,
        speechDurationMs: activeSpeechMs,
      };
    }

    // Below threshold
    if (this.speakingStartMs === null) {
      // Had a short spike < 120ms onset -> discard candidate
      this.onsetCandidateStartMs = null;

      // L3: Check 8s idle timeout
      if (nowMs - this.idleWaitStartMs >= IDLE_PROMPT_MS) {
        this.idleWaitStartMs = nowMs;
        if (this.idlePromptCount === 0) {
          this.idlePromptCount = 1;
          return { event: 'REPLAY_PROMPT', currentDb: db, thresholdDb: this.thresholdDb };
        }
        this.idlePromptCount = 0;
        return { event: 'SILENCE_SKIP', currentDb: db, thresholdDb: this.thresholdDb };
      }

      return { event: 'IDLE', currentDb: db, thresholdDb: this.thresholdDb };
    }

    // Currently in SPEAKING state, accumulating trailing silence
    if (this.silenceStartMs === null) {
      this.silenceStartMs = nowMs;
    }
    const trailingSilenceMs = nowMs - this.silenceStartMs;
    if (trailingSilenceMs < requiredSilenceEndMs) {
      return {
        event: 'SPEAKING',
        currentDb: db,
        thresholdDb: this.thresholdDb,
        speechDurationMs: (this.lastAboveThresholdMs ?? nowMs) - this.speakingStartMs,
      };
    }

    // Utterance ended! Calculate speech duration up to the start of silence
    const speechDurationMs = Math.max(
      0,
      this.silenceStartMs - this.speakingStartMs
    );
    const wasOverlong = this.overlongRejected || speechDurationMs > maxValidDurationMs;
    const alreadyNotifiedOverlong = this.overlongNotified;
    this.onsetCandidateStartMs = null;
    this.speakingStartMs = null;
    this.lastAboveThresholdMs = null;
    this.silenceStartMs = null;
    this.overlongRejected = false;
    this.overlongNotified = false;
    this.idleWaitStartMs = nowMs;

    if (wasOverlong) {
      return {
        event: alreadyNotifiedOverlong ? 'IDLE' : 'TOO_LONG',
        currentDb: db,
        thresholdDb: this.thresholdDb,
        speechDurationMs,
      };
    }

    if (speechDurationMs < minValidDurationMs) {
      return {
        event: 'TOO_SHORT',
        currentDb: db,
        thresholdDb: this.thresholdDb,
        speechDurationMs,
      };
    }

    return {
      event: 'VALID_SPEECH',
      currentDb: db,
      thresholdDb: this.thresholdDb,
      speechDurationMs,
    };
  }
}

export interface MeteringStreamHandle {
  readDb: () => number;
  close: () => void;
}

export function createMeteringController(options: {
  openStream: () => Promise<MeteringStreamHandle>;
}) {
  let currentHandle: MeteringStreamHandle | null = null;
  let pendingPromise: Promise<MeteringStreamHandle> | null = null;
  let generation = 0;

  return {
    async start(): Promise<MeteringStreamHandle> {
      if (currentHandle) return currentHandle;
      if (pendingPromise) return pendingPromise;
      const openGen = generation;
      pendingPromise = options.openStream().then(
        handle => {
          pendingPromise = null;
          if (openGen !== generation) {
            handle.close();
            return handle;
          }
          currentHandle = handle;
          return handle;
        },
        err => {
          pendingPromise = null;
          throw err;
        }
      );
      return pendingPromise;
    },
    stop(): void {
      generation += 1;
      pendingPromise = null;
      if (currentHandle) {
        const handle = currentHandle;
        currentHandle = null;
        handle.close();
      }
    },
    readCurrentDb(): number {
      return currentHandle ? currentHandle.readDb() : -100;
    },
    getActiveCount(): number {
      return currentHandle ? 1 : 0;
    },
  };
}

export const FORBIDDEN_GAME_PATTERNS: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: '%', pattern: /[%％﹪٪]/u },
  { label: 'Sai rồi', pattern: /(?<![\p{L}\p{N}\p{M}])sai\s+rồi(?![\p{L}\p{N}\p{M}])/iu },
  { label: 'Chưa đúng', pattern: /(?<![\p{L}\p{N}\p{M}])chưa\s+đúng(?![\p{L}\p{N}\p{M}])/iu },
  { label: 'Không khớp', pattern: /(?<![\p{L}\p{N}\p{M}])không\s+khớp(?![\p{L}\p{N}\p{M}])/iu },
  { label: 'Thua', pattern: /(?<![\p{L}\p{N}\p{M}])thua(?![\p{L}\p{N}\p{M}])/iu },
  { label: 'Game Over', pattern: /(?<![\p{L}\p{N}\p{M}])game\s*over(?![\p{L}\p{N}\p{M}])/iu },
  { label: 'Mất mạng', pattern: /(?<![\p{L}\p{N}\p{M}])mất\s+mạng(?![\p{L}\p{N}\p{M}])/iu },
  { label: 'Hết máu', pattern: /(?<![\p{L}\p{N}\p{M}])hết\s+máu(?![\p{L}\p{N}\p{M}])/iu },
  { label: 'Điểm kém', pattern: /(?<![\p{L}\p{N}\p{M}])điểm\s+kém(?![\p{L}\p{N}\p{M}])/iu },
];

export function scanGameUiText(text: string): { safe: boolean; violations: string[] } {
  const normalized = normalizeTextForForbiddenScan(text);
  const violations = [...scanTextForForbiddenUiTerms(normalized)];
  for (const rule of FORBIDDEN_GAME_PATTERNS) {
    if (rule.pattern.test(normalized)) {
      violations.push(rule.label);
    }
  }
  return {
    safe: violations.length === 0,
    violations,
  };
}

