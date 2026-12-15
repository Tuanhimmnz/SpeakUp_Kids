import { z } from 'zod';
import {
  canonicalizeVietnameseTextOrthography,
  normalizeVietnameseText,
  stripUnicodeFormatChars,
} from './vietnamese.ts';
import { ExerciseSortMode } from './curriculum-10k.ts';
import { CANONICAL_PUBLIC_ASSET_PATH } from './ui-guardrails.ts';
import {
  DailyStreakSummary,
  EthnicMinorityBreakdown,
  LearnerProfile,
} from './daily-path.ts';

export const PublicAssetPath = z.string().min(1).max(260).regex(CANONICAL_PUBLIC_ASSET_PATH);

export const ContentUnit = z.enum(['WORD', 'PHRASE', 'SENTENCE']);
export const InteractionMode = z.enum(['LISTEN_REPEAT', 'PICTURE_NAMING', 'CHOICE_SPEAK']);
export const JobStatus = z.enum(['PENDING_UPLOAD', 'UPLOAD_FAILED', 'QUEUED', 'PROCESSING', 'COMPLETED', 'REJECTED', 'FAILED', 'TIMED_OUT', 'CANCELLED', 'EXPIRED']);
export const FeedbackCode = z.enum(['TARGET_MATCHED', 'NEEDS_REVIEW', 'RECORD_AGAIN', 'TECHNICAL_ERROR', 'CANCELLED', 'NOT_MATCHED']);
export const QualityCode = z.enum(['OK', 'NO_SPEECH', 'TOO_QUIET', 'CLIPPED', 'TOO_SHORT', 'TOO_LONG', 'INVALID_AUDIO']);
export const RegisterInput = z.object({ email: z.string().email().max(254), password: z.string().min(12).max(128) }).strict();
export const DialectMode = z.enum([
  'STANDARD_SCHOOL',
  'NORTH_HOME',
  'CENTRAL_HOME',
  'SOUTH_HOME',
]);
export type DialectModeType = z.infer<typeof DialectMode>;

export const StoryBranchOption = z
  .object({
    id: z.string().min(1).max(40),
    label: z.string().min(1).max(80),
    targetText: z.string().min(1).max(120),
    promptImage: PublicAssetPath.nullable().optional(),
    outcomeText: z.string().min(1).max(200),
  })
  .strict();
export type StoryBranchOptionType = z.infer<typeof StoryBranchOption>;

export const ChildInput = z.object({
  nickname: z.string().trim().min(1).max(40),
  ageBand: z.enum(['4-6', '7-8']),
  currentStage: z
    .enum([
      'STAGE_1_ARTICULATION',
      'STAGE_2_SYLLABLE_TONE',
      'STAGE_3_WORD_POSITION',
      'STAGE_4_PHRASE_CARRIER',
      'STAGE_5_DIALOGUE_STORY',
    ])
    .optional(),
  focusPhonemePairs: z.array(z.string().max(20)).max(8).optional(),
  dialectMode: DialectMode.optional(),
  learnerProfile: LearnerProfile.optional(),
  dailyGoalMinutes: z.number().int().min(3).max(30).optional(),
}).strict();
export const CreateChildInput = ChildInput;
export const ConsentInput = z.object({ granted: z.boolean(), version: z.literal('audio-practice-v1') }).strict();
export const SessionInput = z.object({ childId: z.string().uuid(), exerciseId: z.string().uuid() }).strict();
export const AttemptInput = z.object({ sessionId: z.string().uuid() }).strict();
export const SpeechJob = z.object({ schemaVersion: z.literal(1), attemptId: z.string().uuid(), childId: z.string().uuid(), dataEpoch: z.number().int().nonnegative(), correlationId: z.string().uuid() }).strict();
export const Exercise = z.object({
  id: z.string().uuid(),
  title: z.string().min(1),
  targetText: z.string().min(1).max(120),
  acceptedAnswers: z.array(z.string().min(1).max(120)).min(1).max(20),
  contentUnit: ContentUnit,
  interactionMode: InteractionMode,
  version: z.number().int().positive(),
  maxAttempts: z.number().int().min(1).max(5),
  modelAudio: z.string().nullable(),
  promptImage: z.string().nullable(),
  curriculumStage: z.string().max(40).optional(),
  phonologicalPair: z.string().max(20).optional(),
  minimalPairText: z.string().max(120).nullable().optional(),
  minimalPairAudio: PublicAssetPath.nullable().optional(),
  minimalPairImage: PublicAssetPath.nullable().optional(),
  southernModelAudio: PublicAssetPath.nullable().optional(),
  storyBranches: z.array(StoryBranchOption).min(2).max(3).optional(),
  articulatoryCue: z.record(z.string()).nullable().optional(),
  dialoguePrompt: z.string().max(240).nullable().optional(),
  dialoguePromptAudio: z.string().max(260).nullable().optional(),
  topic: z.string().max(80).optional(),
  syllableCount: z.number().int().positive().optional(),
  tones: z.array(z.string().max(20)).optional(),
  initials: z.array(z.string().max(10)).optional(),
}).strict();
export const SpeechActivitySummary = z.object({
  detector: z.string().min(1),
  regions: z.number().int().nonnegative(),
  paddedSpeechSeconds: z.number().nonnegative(),
}).strict();
export const AsrOutcome = z.enum([
  'TRANSCRIBED',
  'EMPTY',
  'FILTERED',
  'SKIPPED_QUALITY',
  'SKIPPED_NO_SPEECH',
]);
export const SpeechResponse = z.object({
  schemaVersion: z.literal(1), transcript: z.string().max(2000).nullable(), recognitionConfidence: z.number().min(0).max(1).nullable(), confidenceKind: z.string().nullable(),
  quality: z.object({ durationSeconds: z.number().nonnegative(), rms: z.number().nonnegative(), clippingRatio: z.number().min(0).max(1), speechDetected: z.boolean(), code: QualityCode, speech: SpeechActivitySummary.optional() }).strict(),
  provenance: z.object({ provider: z.string(), model: z.string(), revision: z.string(), engine: z.string(), preprocessingVersion: z.string(), language: z.string(), promptUsed: z.literal(false) }).strict(),
  asrOutcome: AsrOutcome.optional(),
  latencyMs: z.number().nonnegative(), rawSignals: z.record(z.unknown()),
}).strict();
export const ContrastCandidateScore = z.object({
  text: z.string().min(1).max(160),
  meanLogProb: z.number().nullable(),
  minTokenProb: z.number().min(0).max(1).nullable().optional(),
  tokenCount: z.number().int().nonnegative(),
  wordLogProbs: z.array(z.number()).max(32).optional(),
}).strict();
export const ContrastSpeechResponse = z.object({
  schemaVersion: z.literal(1),
  transcript: z.string().max(2000).nullable(),
  recognitionConfidence: z.null(),
  confidenceKind: z.null(),
  calibrated: z.literal(false),
  candidates: z.array(ContrastCandidateScore).min(2).max(4),
  quality: z.object({
    durationSeconds: z.number().nonnegative(),
    rms: z.number().nonnegative(),
    clippingRatio: z.number().min(0).max(1),
    speechDetected: z.boolean(),
    code: QualityCode,
    speech: SpeechActivitySummary.optional(),
  }).strict(),
  provenance: z.object({
    provider: z.string(),
    model: z.string(),
    revision: z.string(),
    engine: z.string(),
    preprocessingVersion: z.string(),
    language: z.string(),
    promptUsed: z.literal(false),
  }).strict(),
  asrOutcome: AsrOutcome.optional(),
  latencyMs: z.number().nonnegative(),
  rawSignals: z.record(z.unknown()),
}).strict();
export type ContrastSpeechResponseType = z.infer<typeof ContrastSpeechResponse>;
export const Evaluation = z.object({ ruleVersion: z.literal('transcript-exact-v1'), calibrated: z.literal(false), transcript: z.string(), normalizedTranscript: z.string(), recognitionConfidence: z.number().nullable(), feedbackCode: FeedbackCode, eligible: z.boolean() }).strict();
export type EvaluationResult = z.infer<typeof Evaluation>;
export type Transcription = z.infer<typeof SpeechResponse>;
export type ExerciseSnapshot = z.infer<typeof Exercise>;
export type SpeechJobPayload = z.infer<typeof SpeechJob>;
export const MAX_AUDIO_BYTES = 4 * 1024 * 1024;
export const ErrorResponse = z.object({ code: z.string().min(1), message: z.string().min(1), reasonCode: z.string().min(1).nullable().optional(), correlationId: z.string().uuid() }).strict();
export const AuthResponse = z.object({ userId: z.string().uuid(), accessToken: z.string().min(1) }).strict();
export const ChildResponse = ChildInput.extend({
  id: z.string().uuid(),
  consentActive: z.boolean(),
  dataEpoch: z.number().int().nonnegative(),
  assentGrantedAt: z.string().datetime().nullable().optional(),
  guardianNotes: z.string().max(1000).nullable().optional(),
  streakDays: z.number().int().nonnegative().optional(),
  streakFreezes: z.number().int().nonnegative().optional(),
  lastStreakDate: z.string().nullable().optional(),
}).strict();
export const UserRole = z.enum(['PARENT', 'CO_GUARDIAN', 'SPECIALIST', 'SUPERVISOR', 'CONTENT_EDITOR', 'AUDITOR', 'ADMIN']);
export const ContentStatus = z.enum(['DRAFT', 'VALIDATED', 'PENDING_HUMAN_SAMPLE', 'APPROVED', 'DISABLED', 'REJECTED']);
export const AgeBand = z.enum(['4-6', '7-8']);
export const UserResponse = z.object({
  userId: z.string().uuid(),
  role: UserRole,
  maskedEmail: z.string().optional(),
  emailVerifiedAt: z.string().datetime().nullable().optional(),
  emailOtpEnabled: z.boolean().optional(),
  pendingEmailMasked: z.string().nullable().optional(),
  accessToken: z.string().min(1).optional(),
}).strict();
export const AdminExerciseInput = z.object({
  title: z.string().trim().min(1).max(120).transform(normalizeVietnameseText).pipe(z.string().min(1)),
  targetText: z.string().trim().min(1).max(120).transform(normalizeVietnameseText),
  acceptedAnswers: z.array(z.string().trim().min(1).max(120).transform(normalizeVietnameseText)).min(1).max(20)
    .refine(answers => new Set(answers.map(a => a.toLocaleLowerCase('vi-VN'))).size === answers.length),
  contentUnit: ContentUnit,
  interactionMode: InteractionMode,
  maxAttempts: z.number().int().min(1).max(5).default(3),
  ageBands: z.array(AgeBand).min(1).max(2).refine(bands => new Set(bands).size === 2 || bands.length === 1 && new Set(bands).size === 1),
  modelAudio: z.string().trim().min(1).max(255).nullable(),
  promptImage: z.string().trim().min(1).max(255).nullable(),
  mediaLicense: z.string().trim().min(3).max(200),
  mediaSource: z.string().trim().min(3).max(300),
  topic: z.string().trim().min(1).max(80).optional(),
  curriculumStage: z
    .enum([
      'STAGE_1_ARTICULATION',
      'STAGE_2_SYLLABLE_TONE',
      'STAGE_3_WORD_POSITION',
      'STAGE_4_PHRASE_CARRIER',
      'STAGE_5_DIALOGUE_STORY',
    ])
    .optional(),
  phonologicalPair: z.string().trim().max(20).optional(),
  minimalPairText: z.string().trim().max(120).nullable().optional(),
  articulatoryCue: z.record(z.string()).nullable().optional(),
  dialoguePrompt: z.string().trim().max(240).nullable().optional(),
  dialoguePromptAudio: z.string().trim().max(260).nullable().optional(),
}).strict().refine(
  input =>
    /\p{L}/u.test(input.targetText) &&
    input.acceptedAnswers.every(answer => /\p{L}/u.test(answer)) &&
    input.acceptedAnswers.some(
      answer =>
        answer === input.targetText ||
        canonicalizeVietnameseTextOrthography(answer) ===
          canonicalizeVietnameseTextOrthography(input.targetText),
    ),
  { message: 'acceptedAnswers must contain Vietnamese letters and include targetText in NFC form' },
).refine(
  input => (input.interactionMode === 'PICTURE_NAMING' || input.interactionMode === 'CHOICE_SPEAK') ? Boolean(input.promptImage) : Boolean(input.modelAudio),
  { message: 'Interaction mode requires matching media asset' },
);
export const AdminExerciseStatusInput = z.object({ status: ContentStatus }).strict();
export const AdminExerciseResponse = Exercise.extend({
  status: ContentStatus,
  approved: z.boolean(),
  enabled: z.boolean(),
  ageBands: z.array(AgeBand).min(1).max(2),
  mediaLicense: z.string().nullable(),
  mediaSource: z.string().nullable(),
  mediaMimeType: z.string().nullable(),
  approvedById: z.string().uuid().nullable(),
  approvedAt: z.string().datetime().nullable(),
}).strict();
export const AdminExerciseListResponse = z.array(AdminExerciseResponse).max(200);
export const AssignmentInput = z.object({ active: z.boolean() }).strict();
export const AssignmentResponse = z.object({ specialistId: z.string().uuid(), active: z.boolean() }).strict();
export const PracticePlanInput = z.object({
  dataEpoch: z.number().int().nonnegative(),
  exerciseIds: z.array(z.string().uuid()).min(1).max(12).refine(ids => new Set(ids).size === ids.length),
  pinnedExerciseId: z.string().uuid().nullable(),
  targetSessionsPerWeek: z.number().int().min(1).max(21).nullable().optional(),
  reason: z.string().trim().min(10).max(500),
}).strict().refine(plan => plan.pinnedExerciseId === null || plan.exerciseIds.includes(plan.pinnedExerciseId));
export const PracticePlanRevision = z.object({
  revision: z.number().int().min(1).max(100), dataEpoch: z.number().int().nonnegative(),
  exerciseIds: z.array(z.string().uuid()).min(1).max(12), pinnedExerciseId: z.string().uuid().nullable(),
  targetSessionsPerWeek: z.number().int().min(1).max(21).nullable().optional(),
  actorId: z.string().uuid(), reason: z.string().min(10).max(500), createdAt: z.string().datetime(),
}).strict();
export const PracticePlanResponse = z.object({ dataEpoch: z.number().int().nonnegative(), revisions: z.array(PracticePlanRevision).max(100) }).strict();
export const RecommendationQuery = z.object({ interactionMode: InteractionMode.optional() }).strict();
export const RecommendationResponse = z.object({
  generatedAt: z.string().datetime(), ruleVersion: z.literal('practice-recommendation-v1'), calibrated: z.literal(false),
  dataEpoch: z.number().int().nonnegative(), planRevision: z.number().int().nonnegative(),
  availableExercises: z.array(Exercise).max(200),
  window: z.object({ fromUtc: z.string().datetime(), toUtc: z.string().datetime(), days: z.literal(14) }).strict(),
  items: z.array(z.object({
    exercise: Exercise, rank: z.number().int().positive(),
    reasonCode: z.enum(['PINNED', 'PRACTICE_AGAIN', 'PLAN', 'COLD_START', 'MAINTAIN']), reason: z.string().min(1),
    eligibleObservations: z.number().int().nonnegative(), matchedObservations: z.number().int().nonnegative(),
    notMatchedObservations: z.number().int().nonnegative(), lastPracticedAt: z.string().datetime().nullable(),
  }).strict()).max(12),
}).strict();
export const ReviewDecision = z.enum(['TARGET_MATCHED', 'NOT_MATCHED', 'NEEDS_REVIEW']);
export const ReviewInput = z.object({ decision: ReviewDecision, reason: z.string().trim().min(10).max(500) }).strict();
export const ReviewResponse = ReviewInput.extend({ id: z.string().uuid(), attemptId: z.string().uuid(), revision: z.number().int().min(1).max(100), actorId: z.string().uuid(), createdAt: z.string().datetime() }).strict();
export const AudioAccessEvent = z.object({
  id: z.string().uuid(),
  actorId: z.string().uuid(),
  attemptId: z.string().uuid(),
  createdAt: z.string().datetime(),
}).strict();
export const ReviewDetailResponse = z.object({ attemptId: z.string().uuid(), snapshot: Exercise, automaticEvaluation: Evaluation.nullable(), effectiveDecision: ReviewDecision.nullable(), effectiveRevision: z.number().int().nonnegative(), eligible: z.boolean(), reviews: z.array(ReviewResponse).max(100), audioAccesses: z.array(AudioAccessEvent).max(100).optional() }).strict();
const LocalDate = z.string().regex(/^20[0-9]{2}-[0-9]{2}-[0-9]{2}$/).refine(value => Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value);
export const ReportQuery = z.object({ from: LocalDate.optional(), to: LocalDate.optional(), timeZone: z.string().max(80).default('Asia/Ho_Chi_Minh').refine(value => value === 'UTC' || value.includes('/')).refine(value => { try { new Intl.DateTimeFormat('en', { timeZone: value }); return true; } catch { return false; } }) }).strict().refine(value => (!value.from && !value.to) || Boolean(value.from && value.to && Date.parse(value.to) > Date.parse(value.from) && Date.parse(value.to) - Date.parse(value.from) <= 31 * 86400000));
export const Ratio = z.object({ numerator: z.number().nonnegative(), denominator: z.number().int().nonnegative(), value: z.number().nonnegative().nullable() }).strict();
export const ReportWindow = z.object({ from: z.string(), to: z.string(), startUtc: z.string().datetime(), endUtc: z.string().datetime(), timeZone: z.string(), days: z.number().int().min(1).max(31), cohort: z.literal('sessions-started-in-window'), dataEpoch: z.number().int().nonnegative() }).strict();
export const PracticeCriteria = z.enum(['INSUFFICIENT_DATA', 'CRITERIA_NOT_MET', 'PRACTICE_CRITERIA_MET', 'NOT_EVALUATED_WINDOW']);
export const AdherenceReport = z.object({
  numerator: z.number().int().nonnegative().optional(),
  denominator: z.number().int().nonnegative().optional(),
  value: z.number().nonnegative().nullable(),
  reason: z.enum(['NO_SCHEDULE_IMPLEMENTED', 'SCHEDULED_PLAN_SESSIONS']),
}).strict();

export const CANONICAL_PHONEME_GROUPS_10 = [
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
] as const;

export const PhonemeContrastGroup10 = z.enum(CANONICAL_PHONEME_GROUPS_10);
export type PhonemeContrastGroup10Type = z.infer<typeof PhonemeContrastGroup10>;

export const PhonemeMasteryTier = z.enum([
  'STEADY',
  'GROWING',
  'NEEDS_PRACTICE',
  'UNEXPLORED',
]);
export type PhonemeMasteryTierType = z.infer<typeof PhonemeMasteryTier>;

export const PhonemeGroupMasteryItem = z
  .object({
    group: PhonemeContrastGroup10,
    labelVi: z.string().min(1).max(60),
    evaluatedTurns: z.number().int().nonnegative(),
    matchedTurns: z.number().int().nonnegative(),
    gentleRetryTurns: z.number().int().nonnegative(),
    masteryTier: PhonemeMasteryTier,
    homeTipVi: z.string().min(1).max(240),
  })
  .strict();
export type PhonemeGroupMasteryItemType = z.infer<typeof PhonemeGroupMasteryItem>;

export const PHONEME_GROUP_MASTERY_META: ReadonlyArray<{
  readonly group: PhonemeContrastGroup10Type;
  readonly labelVi: string;
  readonly homeTipVi: string;
}> = [
  {
    group: 'l/n',
    labelVi: 'Cặp L / N',
    homeTipVi:
      'Chạm nhẹ cánh mũi cảm nhận độ rung của âm N, rồi bật nhẹ đầu lưỡi ra miệng cho âm L.',
  },
  {
    group: 'tr/ch',
    labelVi: 'Cặp TR / CH',
    homeTipVi:
      'Uốn nhẹ đầu lưỡi lên vòm miệng cho âm TR, hạ mặt lưỡi phẳng gần răng cho âm CH.',
  },
  {
    group: 's/x',
    labelVi: 'Cặp S / X',
    homeTipVi:
      'Cong nhẹ đầu lưỡi thổi hơi ấm cho âm S, mỉm môi nhẹ đưa hơi êm cho âm X.',
  },
  {
    group: 'r/d/gi',
    labelVi: 'Nhóm R / D / GI',
    homeTipVi:
      'Thả lỏng đầu lưỡi rung nhẹ khi gọi từ có R, giữ mặt lưỡi êm nhẹ cho D và GI.',
  },
  {
    group: 'ng/ngh',
    labelVi: 'Quy tắc NG / NGH',
    homeTipVi:
      'Cùng bé nhận biết chữ NGH đi trước i, e, ê và mở nhẹ gốc lưỡi ngân âm mũi êm.',
  },
  {
    group: 'c/k/q',
    labelVi: 'Quy tắc C / K / Q',
    homeTipVi:
      'Đố vui chữ K đi với i, e, ê và chữ QU tròn môi trước khi mở sang vần tiếp theo.',
  },
  {
    group: 'hỏi/ngã',
    labelVi: 'Thanh Hỏi / Ngã',
    homeTipVi:
      'Vẽ ngón tay lượn xuống mềm cho dấu Hỏi, nhấc cao giọng kèm nhịp ngắt nhẹ cho dấu Ngã.',
  },
  {
    group: 'n/ng',
    labelVi: 'Âm cuối -N / -NG',
    homeTipVi:
      'Chơi đoán từ cuối câu: đầu lưỡi chạm lợi (-n) hay mở cuống lưỡi (-ng).',
  },
  {
    group: 't/c',
    labelVi: 'Âm cuối -T / -C',
    homeTipVi:
      'Lắng nghe nhịp khép cuối từ: đầu lưỡi chạm lợi trên (-t) hay khép nhẹ gốc lưỡi (-c).',
  },
  {
    group: 'm/p',
    labelVi: 'Âm cuối -M / -P',
    homeTipVi:
      'Quan sát đôi môi khép cuối từ: khép môi ngân mũi êm (-m) hay khép môi dứt gọn (-p).',
  },
] as const;

export function computePhonemeMasteryTier(
  evaluatedTurns: number,
  matchedTurns: number,
): PhonemeMasteryTierType {
  if (evaluatedTurns <= 0) return 'UNEXPLORED';
  if (evaluatedTurns >= 3 && matchedTurns * 4 >= evaluatedTurns * 3) return 'STEADY';
  if (matchedTurns * 2 >= evaluatedTurns || (evaluatedTurns < 3 && matchedTurns >= 1)) {
    return 'GROWING';
  }
  return 'NEEDS_PRACTICE';
}

export const ProgressReportResponse = z.object({
  generatedAt: z.string().datetime(), window: ReportWindow, ruleVersion: z.literal('progress-effective-v1'), evaluationRuleVersion: z.literal('transcript-exact-v1'), calibrated: z.literal(false),
  totals: z.object({ sessions: z.number().int().nonnegative(), observedAttempts: z.number().int().nonnegative(), eligibleObservations: z.number().int().nonnegative(), matchedObservations: z.number().int().nonnegative(), unresolvedReviews: z.number().int().nonnegative(), technicalExcluded: z.number().int().nonnegative(), otherExcluded: z.number().int().nonnegative(), outageExcludedSessions: z.number().int().nonnegative().optional(), validRecordingSeconds: z.number().nonnegative() }).strict(),
  metrics: z.object({ targetMatch: Ratio, firstAttemptMatch: Ratio, retryRate: Ratio, retryIncidence: Ratio, completedPracticedSessions: Ratio, sessionCompletion: Ratio.optional() }).strict(),
  adherence: AdherenceReport,
  targets: z.array(z.object({ exerciseId: z.string().uuid(), version: z.number().int().positive(), title: z.string(), eligibleObservations: z.number().int().nonnegative(), eligibleSessions: z.number().int().nonnegative(), targetMatch: Ratio, firstAttemptMatch: Ratio, practiceCriteria: PracticeCriteria }).strict()),
  daily: z.array(z.object({ date: z.string(), observedAttempts: z.number().int().nonnegative(), eligibleObservations: z.number().int().nonnegative(), matchedObservations: z.number().int().nonnegative() }).strict()),
  history: z.array(z.object({ attemptId: z.string().uuid(), sessionId: z.string().uuid(), exerciseTitle: z.string(), targetText: z.string().optional(), hasAudio: z.boolean().optional(), createdAt: z.string().datetime(), jobStatus: JobStatus, automaticFeedback: FeedbackCode.nullable(), effectiveDecision: ReviewDecision.nullable(), effectiveRevision: z.number().int().nonnegative() }).strict()).max(120),
  phonemeGroupMastery: z.array(PhonemeGroupMasteryItem).optional(),
  ethnicMinorityBreakdown: EthnicMinorityBreakdown.nullable().optional(),
  dailyStreakSummary: DailyStreakSummary.optional(),
}).strict();
export const ConsentResponse = z.object({ dataEpoch: z.number().int().nonnegative(), consentActive: z.boolean(), cleanup: z.enum(['NOT_REQUIRED', 'PENDING_VERIFICATION']).optional() }).strict();
export const SessionResponse = z.object({ id: z.string().uuid(), childId: z.string().uuid(), exerciseId: z.string().uuid(), state: z.enum(['ACTIVE', 'CANCELLED', 'COMPLETED', 'EXPIRED']), snapshot: Exercise, expiresAt: z.string().datetime(), createdAt: z.string().datetime(), completedAt: z.string().datetime().nullable() }).strict();
export const CreateAttemptResponse = z.object({ attemptId: z.string().uuid(), jobStatus: JobStatus }).strict();
export const AttemptResponse = z.object({ attemptId: z.string().uuid(), sessionId: z.string().uuid(), jobStatus: JobStatus, errorCode: z.string().nullable(), feedbackCode: FeedbackCode.nullable(), evaluation: Evaluation.nullable(), speech: SpeechResponse.nullable(), createdAt: z.string().datetime(), completedAt: z.string().datetime().nullable() }).strict();
export const ProgressResponse = z.object({ window: z.literal('latest-100-current-epoch'), observedAttempts: z.number().int().nonnegative(), eligibleObservations: z.number().int().nonnegative(), matchedObservations: z.number().int().nonnegative(), excludedObservations: z.number().int().nonnegative(), targetMatchRate: z.null(), metricStatus: z.literal('PENDING_REVIEWED_DENOMINATORS_G4'), calibrated: z.literal(false), ruleVersion: z.literal('transcript-exact-v1'), mastery: z.literal('NOT_IMPLEMENTED'), history: z.array(z.object({ attemptId: z.string().uuid(), jobStatus: JobStatus, createdAt: z.string().datetime(), evaluation: Evaluation.nullable() }).strict()), phonemeGroupMastery: z.array(PhonemeGroupMasteryItem).optional() }).strict();
export const HealthResponse = z.object({
  status: z.literal('ok'),
  schemaVersion: z.literal(1),
}).strict();
export const TERMINAL_STATES = new Set(['COMPLETED', 'REJECTED', 'FAILED', 'TIMED_OUT', 'CANCELLED', 'EXPIRED']);

export const AttemptQuery = z.object({
  view: z.enum(['child', 'adult']).optional(),
}).strict();

export function evaluateTranscript(input: { transcript: string; acceptedAnswers: string[]; recognitionConfidence: number | null }): EvaluationResult {
  const normalize = (text: string) =>
    stripUnicodeFormatChars(text)
      .normalize('NFC')
      .toLocaleLowerCase('vi-VN')
      .replace(/[^\p{L}\p{N}\p{M}\s\u0085]+/gu, ' ')
      .replace(/[\s\u0085]+/gu, ' ')
      .trim()
      .normalize('NFC');
  const normalizedTranscript = normalize(input.transcript);
  const canonicalTranscript =
    normalizedTranscript.length > 0
      ? canonicalizeVietnameseTextOrthography(normalizedTranscript)
      : '';
  const matched =
    normalizedTranscript.length > 0 &&
    input.acceptedAnswers.some(answer => {
      const normAns = normalize(answer);
      return (
        normAns.length > 0 &&
        (normAns === normalizedTranscript ||
          (canonicalTranscript.length > 0 &&
            canonicalizeVietnameseTextOrthography(normAns) === canonicalTranscript))
      );
    });
  return Evaluation.parse({ ruleVersion: 'transcript-exact-v1', calibrated: false, transcript: input.transcript, normalizedTranscript, recognitionConfidence: input.recognitionConfidence, feedbackCode: matched ? 'TARGET_MATCHED' : 'NEEDS_REVIEW', eligible: matched });
}

// --- V2 Additive Schemas (10k Library, Schedules, Stickers, Assent, Accounts, RBAC, Local AI) ---
export const ApprovalTier = z.enum(['REVIEWED', 'SAMPLED', 'DRAFT', 'VALIDATED', 'PENDING_HUMAN_SAMPLE']);

export const ExerciseCatalogQuery = z.object({
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
  topic: z.string().max(80).optional(),
  ageBand: AgeBand.optional(),
  interactionMode: InteractionMode.optional(),
  contentUnit: ContentUnit.optional(),
  approvalTier: ApprovalTier.optional(),
  tone: z.string().max(20).optional(),
  initial: z.string().max(10).optional(),
  stage: z.string().max(40).optional(),
  pair: z.string().max(20).optional(),
  search: z.string().max(80).optional(),
  sort: ExerciseSortMode.optional(),
  paginated: z.enum(['0', '1', 'true', 'false']).optional(),
}).strict();

export const ExerciseCatalogPageResponse = z.object({
  items: z.array(Exercise).max(50),
  nextCursor: z.string().uuid().nullable(),
  totalCount: z.number().int().nonnegative(),
}).strict();

export const PracticeScheduleInput = z.object({
  daysOfWeek: z.array(z.number().int().min(0).max(6)).min(1).max(7).refine(days => new Set(days).size === days.length),
  startHour: z.number().int().min(6).max(21),
  durationMinutes: z.number().int().min(5).max(30),
  timezone: z.string().min(1).max(80).default('Asia/Ho_Chi_Minh'),
  reminderEnabled: z.boolean().default(false),
}).strict();

export const PracticeScheduleResponse = PracticeScheduleInput.extend({
  childId: z.string().uuid(),
  dataEpoch: z.number().int().nonnegative(),
  revision: z.number().int().positive(),
  actorId: z.string().uuid(),
  updatedAt: z.string().datetime(),
}).strict();

export const StickerUnlockItem = z.object({
  id: z.string().uuid(),
  childId: z.string().uuid(),
  sessionId: z.string().uuid(),
  stickerId: z.string().min(1).max(60),
  createdAt: z.string().datetime(),
}).strict();

export const StickerAlbumResponse = z.object({
  childId: z.string().uuid(),
  dataEpoch: z.number().int().nonnegative(),
  unlocked: z.array(StickerUnlockItem).max(200),
}).strict();

export const ChildAssentInput = z.object({
  assentGranted: z.boolean(),
}).strict();

export const ChildAssentResponse = z.object({
  childId: z.string().uuid(),
  assentGrantedAt: z.string().datetime().nullable(),
}).strict();

export const RefreshTokenInput = z.object({
  refreshToken: z.string().min(16).max(256),
  deviceLabel: z.string().trim().min(1).max(80).optional(),
}).strict();

export const TokenPairResponse = z.object({
  userId: z.string().uuid(),
  role: UserRole,
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
}).strict();

export const TokenPairInput = z.object({
  email: z.string().email().max(254),
  password: z.string().min(12).max(128),
  deviceLabel: z.string().trim().min(1).max(80).optional(),
  totpCode: z.string().regex(/^\d{6}$/).optional(),
}).strict();

export const PasswordChangeInput = z.object({
  currentPassword: z.string().min(8).max(128),
  newPassword: z.string().min(12).max(128),
}).strict();

export const DeleteAccountResponse = z.object({
  deleted: z.boolean(),
  childrenTombstoned: z.number().int().nonnegative(),
}).strict();

export const RevokeDevicesResponse = z.object({
  revoked: z.boolean(),
}).strict();

export const PasswordResetIssueInput = z.object({
  userId: z.string().uuid(),
}).strict();

export const PasswordResetIssuedResponse = z.object({
  resetCodeId: z.string().uuid(),
  code: z.string().min(6).max(32),
  expiresAt: z.string().datetime(),
}).strict();

export const PasswordResetRedeemInput = z.object({
  email: z.string().email().max(254),
  code: z.string().trim().min(6).max(32),
  newPassword: z.string().min(12).max(128),
}).strict();

export const PasswordResetRedeemedResponse = z.object({
  reset: z.boolean(),
  userId: z.string().uuid(),
}).strict();

export const InvitationCreateInput = z.object({
  kind: z.enum(['CHILD_SPECIALIST', 'SPECIALIST_ROLE']).default('CHILD_SPECIALIST'),
  childId: z.string().uuid().optional(),
  email: z.string().email().max(254).optional(),
}).strict();

export const InvitationCreatedResponse = z.object({
  invitationId: z.string().uuid(),
  code: z.string().min(6).max(32),
  kind: z.enum(['CHILD_SPECIALIST', 'SPECIALIST_ROLE']),
  expiresAt: z.string().datetime(),
}).strict();

export const InvitationAcceptInput = z.object({
  code: z.string().trim().min(6).max(32),
}).strict();

export const InvitationAcceptedResponse = z.object({
  accepted: z.boolean(),
  invitationId: z.string().uuid(),
  kind: z.enum(['CHILD_SPECIALIST', 'SPECIALIST_ROLE']),
  childId: z.string().uuid().nullable().optional(),
}).strict();

export const TotpVerifyInput = z.object({
  code: z.string().regex(/^\d{6}$/),
}).strict();

export const TotpSetupResponse = z.object({
  secret: z.string().min(1),
  otpauthUrl: z.string().min(1),
}).strict();

export const TotpEnabledResponse = z.object({
  totpEnabled: z.boolean(),
}).strict();

export const DeviceSessionItem = z.object({
  id: z.string().uuid(),
  familyId: z.string().uuid(),
  deviceLabel: z.string(),
  lastUsedAt: z.string().datetime(),
  expiresAt: z.string().datetime(),
  revokedAt: z.string().datetime().nullable(),
}).strict();

export const AdminUserSummary = z.object({
  id: z.string().uuid(),
  maskedEmail: z.string(),
  displayName: z.string().nullable().optional(),
  role: UserRole,
  status: z.enum(['ACTIVE', 'LOCKED']),
  totpEnabled: z.boolean(),
  tokenVersion: z.number().int().nonnegative(),
  childrenCount: z.number().int().nonnegative().optional(),
  lastLoginAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
}).strict();

export const AdminUserCreateInput = z.object({
  email: z.string().email().max(254),
  password: z.string().min(12).max(128),
  role: z.enum(['PARENT', 'CONTENT_EDITOR', 'ADMIN']).default('PARENT'),
  displayName: z.string().trim().min(1).max(80).optional(),
}).strict();

export const AdminUserUpdateInput = z.object({
  status: z.enum(['ACTIVE', 'LOCKED']).optional(),
  role: UserRole.optional(),
  displayName: z.string().trim().min(1).max(80).optional(),
  newPassword: z.string().min(12).max(128).optional(),
}).strict();

export const SystemAuditEventItem = z.object({
  id: z.string().uuid(),
  actorId: z.string().uuid(),
  action: z.string(),
  targetType: z.string(),
  targetId: z.string(),
  reason: z.string().nullable(),
  createdAt: z.string().datetime(),
}).strict();

export const SpeechFunnelMetrics = z.object({
  noSpeechLast24h: z.number().int().nonnegative(),
  qualityRejectedLast24h: z.number().int().nonnegative(),
  asrEmptyLast24h: z.number().int().nonnegative(),
  needsReviewLast24h: z.number().int().nonnegative(),
  targetMatchedLast24h: z.number().int().nonnegative(),
  e2eLatencyMsP50: z.number().nonnegative().nullable(),
  e2eLatencyMsP95: z.number().nonnegative().nullable(),
}).strict();

export const OpsMetricsResponse = z.object({
  generatedAt: z.string().datetime(),
  queue: z.object({
    queuedAttempts: z.number().int().nonnegative(),
    processingAttempts: z.number().int().nonnegative(),
    completedLast24h: z.number().int().nonnegative(),
    failedLast24h: z.number().int().nonnegative(),
  }).strict(),
  library: z.object({
    totalApproved: z.number().int().nonnegative(),
    reviewedCount: z.number().int().nonnegative(),
    sampledCount: z.number().int().nonnegative(),
  }).strict(),
  cleanup: z.object({
    pendingTasks: z.number().int().nonnegative(),
  }).strict(),
  speechFunnel: SpeechFunnelMetrics.optional(),
}).strict();

export const GuardianDataExportResponse = z.object({
  exportedAt: z.string().datetime(),
  child: z.object({
    id: z.string().uuid(),
    nickname: z.string(),
    ageBand: AgeBand,
    consentActive: z.boolean(),
    dataEpoch: z.number().int().nonnegative(),
    assentGrantedAt: z.string().datetime().nullable(),
  }).strict(),
  consentHistory: z.array(z.object({
    granted: z.boolean(),
    version: z.string(),
    dataEpoch: z.number().int().nonnegative(),
    createdAt: z.string().datetime(),
  }).strict()),
  sessionsCount: z.number().int().nonnegative(),
  attemptsCount: z.number().int().nonnegative(),
  stickersCount: z.number().int().nonnegative(),
}).strict();

// --- V3 Additive Schemas (Email OTP Auth, EmailDeliveryLog, Content Studio Human Review & Batch Sampling) ---
export const OtpPurposeSchema = z.enum(['REGISTER_VERIFY', 'LOGIN_2FA', 'PASSWORD_RESET', 'EMAIL_CHANGE']);

export const OtpRegisterInput = z.object({
  email: z.string().email().max(254),
  password: z.string().min(12).max(128),
}).strict();

export const OtpLoginInput = z.object({
  email: z.string().email().max(254),
  password: z.string().min(8).max(128),
  deviceLabel: z.string().trim().min(1).max(80).optional(),
}).strict();

export const OtpChallengeSentResponse = z.object({
  status: z.enum(['OTP_SENT', 'OTP_CANCELLED', 'PASSWORD_RESET_COMPLETED', 'PASSWORD_CHANGED', 'EMAIL_CHANGED']),
  message: z.string().optional(),
  recipientMasked: z.string().optional(),
  pendingEmailMasked: z.string().optional(),
  expiresAt: z.string().datetime().optional(),
  expiresInSeconds: z.number().int().positive().optional(),
  cancelledCount: z.number().int().nonnegative().optional(),
  userId: z.string().uuid().optional(),
  role: UserRole.optional(),
  accessToken: z.string().min(1).optional(),
  email: z.string().email().optional(),
  emailMasked: z.string().optional(),
  tokenVersion: z.number().int().nonnegative().optional(),
  revokedSessionsCount: z.number().int().nonnegative().optional(),
}).strict();

export const OtpIssuedResponse = OtpChallengeSentResponse;

export const OtpVerifyEmailInput = z.object({
  email: z.string().email().max(254),
  code: z.string().regex(/^\d{6}$/),
  deviceLabel: z.string().trim().min(1).max(80).optional(),
}).strict();

export const OtpVerifyInput = OtpVerifyEmailInput;

export const OtpVerifyMfaInput = z.object({
  mfaPendingToken: z.string().min(16),
  code: z.string().regex(/^\d{6}$/),
  deviceLabel: z.string().trim().min(1).max(80).optional(),
}).strict();

export const OtpLoginVerifyInput = OtpVerifyMfaInput;

export const OtpLoginResponse = z.object({
  status: z.enum(['AUTHENTICATED', 'MFA_REQUIRED']),
  userId: z.string().uuid().optional(),
  role: UserRole.optional(),
  accessToken: z.string().optional(),
  refreshToken: z.string().optional(),
  emailVerifiedAt: z.string().datetime().optional(),
  isNewDevice: z.boolean().optional(),
  mfaPendingToken: z.string().optional(),
  expiresAt: z.string().datetime().optional(),
  recipientMasked: z.string().optional(),
}).strict();

export const OtpAuthResultResponse = OtpLoginResponse;

export const OtpEmailOnlyInput = z.object({
  email: z.string().email().max(254),
}).strict();

export const OtpPasswordResetRequestInput = OtpEmailOnlyInput;

export const OtpEmailChangeRequestInput = z.object({
  newEmail: z.string().email().max(254),
  currentPassword: z.string().min(8).max(128).optional(),
}).strict();

export const OtpCodeOnlyInput = z.object({
  code: z.string().regex(/^\d{6}$/),
}).strict();

export const OtpEmailChangeConfirmInput = OtpCodeOnlyInput;

export const OtpPasswordResetConfirmInput = z.object({
  email: z.string().email().max(254),
  code: z.string().regex(/^\d{6}$/),
  newPassword: z.string().min(12).max(128),
}).strict();

export const OtpResendInput = z.object({
  email: z.string().email().max(254),
  purpose: OtpPurposeSchema,
}).strict();

export const OtpCancelInput = OtpResendInput.extend({
  mfaPendingToken: z.string().min(16).max(2048).optional(),
  mfaToken: z.string().min(16).max(2048).optional(),
}).strict();

export const OtpToggle2faInput = z.object({
  enabled: z.boolean(),
}).strict();

export const EmailOtpToggleInput = OtpToggle2faInput;

export const EmailOtpToggleResponse = z.object({
  userId: z.string().uuid(),
  emailOtpEnabled: z.boolean(),
  role: UserRole.optional(),
}).strict();

export const EmailDeliveryLogQuery = z.object({
  status: z.enum(['QUEUED', 'SENT', 'FAILED', 'BOUNCED']).optional(),
  purpose: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
}).strict();

export const EmailDeliveryLogItem = z.object({
  id: z.string().uuid(),
  purpose: z.string(),
  recipientMasked: z.string(),
  recipientHash: z.string(),
  status: z.enum(['QUEUED', 'SENT', 'FAILED', 'BOUNCED']),
  providerMessageId: z.string().nullable(),
  errorCode: z.string().nullable(),
  attempt: z.number().int().positive(),
  createdAt: z.string().datetime(),
  sentAt: z.string().datetime().nullable(),
}).strict();

export const EmailDeliveryLogPageResponse = z.object({
  items: z.array(EmailDeliveryLogItem).max(100),
  nextCursor: z.string().uuid().nullable(),
  totalCount: z.number().int().nonnegative(),
}).strict();

export const ContentReviewDecisionInput = z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  note: z.string().trim().max(500).optional(),
}).strict();

export const ContentReviewItemInput = ContentReviewDecisionInput;

export const ContentReviewQueueItem = z.object({
  id: z.string().uuid(),
  slug: z.string().nullable(),
  title: z.string(),
  targetText: z.string(),
  topic: z.string(),
  contentUnit: ContentUnit,
  interactionMode: InteractionMode,
  ageBands: z.array(AgeBand),
  status: z.string(),
  approvalTier: z.string(),
  approved: z.boolean(),
  enabled: z.boolean(),
  modelAudio: z.string().nullable(),
  promptImage: z.string().nullable(),
  mediaSource: z.string().nullable().optional(),
  mediaLicense: z.string().nullable().optional(),
  approvable: z.boolean().optional(),
  approvalBlockReason: z.string().nullable().optional(),
  sampleBatchKey: z.string().nullable(),
  reviewedById: z.string().uuid().nullable(),
  reviewedAt: z.string().datetime().nullable(),
}).strict();

export const ContentReviewQueueResponse = z.object({
  items: z.array(ContentReviewQueueItem).max(100),
  nextCursor: z.string().uuid().nullable(),
  totalCount: z.number().int().nonnegative(),
}).strict();

export const ContentSampleBatchItem = z.object({
  id: z.string().uuid(),
  batchKey: z.string(),
  topic: z.string().nullable(),
  totalCount: z.number().int().nonnegative(),
  sampleSize: z.number().int().nonnegative(),
  passCount: z.number().int().nonnegative(),
  failCount: z.number().int().nonnegative(),
  approvedItemsCount: z.number().int().nonnegative().optional(),
  skippedInvalidCount: z.number().int().nonnegative().optional(),
  status: z.string(),
  reviewerId: z.string().uuid().nullable(),
  reviewedAt: z.string().datetime().nullable(),
  note: z.string().nullable(),
}).strict();

export const ContentSampleBatchListResponse = z.object({
  batches: z.array(ContentSampleBatchItem).max(250),
}).strict();

export const ContentSampleBatchGradeInput = z.object({
  passCount: z.number().int().min(0).max(500),
  failCount: z.number().int().min(0).max(500),
  note: z.string().trim().max(500).optional(),
}).strict();

export const ContentReviewQueueQuery = z.object({
  status: z.string().max(40).optional(),
  approvalTier: z.string().max(40).optional(),
  topic: z.string().max(80).optional(),
  interactionMode: InteractionMode.optional(),
  pack: z.string().max(80).optional(),
  sampleBatchKey: z.string().max(80).optional(),
  search: z.string().max(120).optional(),
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
}).strict();

export const AiProvenanceSchema = z.object({
  kind: z.string(),
  modelId: z.string(),
  modelRevision: z.string(),
  templateVersion: z.string(),
  seed: z.number().int().nonnegative(),
  inputHash: z.string(),
  outputHash: z.string(),
  validatorResult: z.enum(['PASS', 'PASS_NEURAL_LOCAL', 'FLAGGED_FOR_REVIEW', 'FALLBACK_TEMPLATE', 'REFUSAL_GUARD', 'AI_DISABLED_FALLBACK']),
}).strict();

export const AiEnvelopeFields = {
  aiEnabled: z.boolean(),
  aiBadge: z.literal('Do AI tạo'),
  disclaimer: z.literal('Có thể chưa chính xác'),
  provenance: AiProvenanceSchema,
};

export const AiContentDraftContractInput = z.object({
  topic: z.string().trim().min(1).max(80),
  ageBand: AgeBand.default('4-6'),
  contentUnit: ContentUnit.default('WORD'),
  interactionMode: InteractionMode.default('LISTEN_REPEAT'),
  seedWords: z.array(z.string().trim().min(1).max(120)).min(1).max(100),
  seed: z.number().int().nonnegative().default(42),
}).strict();

export const AiContentDraftResponse = z.object({
  items: z.array(z.object({
    slug: z.string(),
    title: z.string(),
    targetText: z.string(),
    acceptedAnswers: z.array(z.string()),
    regionalVariants: z.array(z.object({ variant: z.string(), region: z.string(), reason: z.string() }).strict()),
    contentUnit: ContentUnit,
    interactionMode: InteractionMode,
    ageBands: z.array(AgeBand),
    topic: z.string(),
    syllableCount: z.number().int().positive(),
    illustrationRef: z.string(),
    illustrationMatch: z.object({
      illustrationRef: z.string(),
      licenseId: z.string(),
      source: z.string(),
      confidence: z.number(),
    }).strict(),
    safetyFlags: z.array(z.object({ code: z.string(), keyword: z.string(), reason: z.string() }).strict()),
    flagged: z.boolean(),
    status: z.literal('DRAFT'),
    approvalTier: z.literal('DRAFT'),
    autoApproved: z.literal(false),
    requiresHumanReview: z.literal(true),
    coachingNote: z.string().optional(),
  }).strict()),
  totalItems: z.number().int().nonnegative(),
  flaggedCount: z.number().int().nonnegative(),
  coachingNote: z.string().optional(),
  ...AiEnvelopeFields,
}).strict();

export const AiWeeklySummaryContractInput = z.object({
  scheduledSessions: z.number().int().min(0).max(100).nullable().default(0),
  completedSessions: z.number().int().min(0).max(100),
  eligibleObservations: z.number().int().min(0).max(5000),
  matchedObservations: z.number().int().min(0).max(5000),
  windowDays: z.number().int().min(1).max(31).default(7),
  timezone: z.string().trim().min(1).max(80).default('Asia/Ho_Chi_Minh'),
  ruleVersion: z.string().trim().min(1).max(80).default('progress-effective-v1'),
  candidateText: z.string().max(1000).optional(),
  seed: z.number().int().nonnegative().default(42),
}).strict();

export const AiWeeklySummaryResponse = z.object({
  summary: z.string(),
  fallbackSummary: z.string(),
  usedFallback: z.boolean(),
  numbersVerified: z.boolean(),
  windowDays: z.number().int(),
  timezone: z.string(),
  ruleVersion: z.string(),
  ...AiEnvelopeFields,
}).strict();

export const AiHelpQueryContractInput = z.object({
  question: z.string().trim().min(1).max(500).optional(),
  query: z.string().trim().min(1).max(500).optional(),
  seed: z.number().int().nonnegative().default(42),
}).strict().refine(val => Boolean(val.question || val.query), {
  message: 'Either question or query must be provided',
});

export const AiHelpQueryResponse = z.object({
  answer: z.string(),
  isMedicalRefusal: z.boolean(),
  isPromptInjection: z.boolean(),
  refusalReason: z.enum(['PROMPT_INJECTION', 'MEDICAL_OR_CLINICAL']).nullable(),
  citations: z.array(z.object({ docPath: z.string(), section: z.string(), title: z.string() }).strict()),
  ...AiEnvelopeFields,
}).strict();

export const AiFilterSuggestContractInput = z.object({
  query: z.string().trim().min(1).max(500),
  seed: z.number().int().nonnegative().default(42),
}).strict();

export const AiFilterSuggestResponse = z.object({
  topic: z.string().nullable(),
  syllableCount: z.number().int().nullable(),
  initial: z.string().nullable(),
  tone: z.string().nullable(),
  contentUnit: ContentUnit.nullable(),
  explanation: z.string(),
  filters: z.object({
    topic: z.string().nullable(),
    syllableCount: z.number().int().nullable(),
    initial: z.string().nullable(),
    tone: z.string().nullable(),
    contentUnit: ContentUnit.nullable(),
  }).strict(),
  ...AiEnvelopeFields,
}).strict();

export const AiMascotLinesContractInput = z.object({
  screen: z.string().trim().min(1).max(40).default('practice'),
  context: z.string().trim().max(120).optional(),
  seed: z.number().int().nonnegative().default(42),
}).strict();

export const AiMascotLinesResponse = z.object({
  screen: z.string(),
  lines: z.array(z.object({
    id: z.string(),
    state: z.string(),
    text: z.string(),
    wordCount: z.number().int().positive(),
    approved: z.literal(true),
    staticAudioKey: z.string(),
  }).strict()),
  ...AiEnvelopeFields,
}).strict();

// --- V30 Master Admin CMS 360° Schemas (Users, All Children CRM, Attempts Audio, 5-Stage Curriculum) ---
export const AdminOverviewResponse = z.object({
  generatedAt: z.string().datetime(),
  accounts: z.object({
    totalUsers: z.number().int().nonnegative(),
    parentCount: z.number().int().nonnegative(),
    editorCount: z.number().int().nonnegative(),
    adminCount: z.number().int().nonnegative(),
    lockedCount: z.number().int().nonnegative(),
  }).strict(),
  children: z.object({
    totalChildren: z.number().int().nonnegative(),
    consentActiveCount: z.number().int().nonnegative(),
    age4to6Count: z.number().int().nonnegative(),
    age7to8Count: z.number().int().nonnegative(),
    byStage: z.record(z.number().int().nonnegative()),
  }).strict(),
  curriculum: z.object({
    totalExercises: z.number().int().nonnegative(),
    approvedExercises: z.number().int().nonnegative(),
    draftOrPendingExercises: z.number().int().nonnegative(),
    byStage: z.record(z.number().int().nonnegative()),
  }).strict(),
  activity7d: z.object({
    practiceSessions: z.number().int().nonnegative(),
    practiceAttempts: z.number().int().nonnegative(),
    matchedAttempts: z.number().int().nonnegative(),
    gameSessions: z.number().int().nonnegative(),
    totalStarsEarned: z.number().int().nonnegative(),
  }).strict(),
  services: z.object({
    speechReady: z.boolean(),
    speechModel: z.string().nullable(),
    aiReady: z.boolean(),
    aiModel: z.string().nullable(),
  }).strict(),
}).strict();

export const AdminChildSummary = z.object({
  id: z.string().uuid(),
  nickname: z.string(),
  ageBand: AgeBand,
  currentStage: z.string(),
  focusPhonemePairs: z.array(z.string()),
  dialectMode: DialectMode.optional(),
  learnerProfile: LearnerProfile.optional(),
  dailyGoalMinutes: z.number().int().min(3).max(30).optional(),
  streakDays: z.number().int().nonnegative().optional(),
  streakFreezes: z.number().int().nonnegative().optional(),
  guardianNotes: z.string().nullable(),
  consentActive: z.boolean(),
  assentGrantedAt: z.string().datetime().nullable(),
  dataEpoch: z.number().int().nonnegative(),
  guardianId: z.string().uuid(),
  guardianMaskedEmail: z.string(),
  guardianDisplayName: z.string().nullable(),
  sessionsCount: z.number().int().nonnegative(),
  attemptsCount: z.number().int().nonnegative(),
  matchedCount: z.number().int().nonnegative(),
  gameSessionsCount: z.number().int().nonnegative(),
  totalStars: z.number().int().nonnegative(),
  lastActiveAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
}).strict();

export const AdminChildCreateInput = z.object({
  guardianId: z.string().uuid(),
  nickname: z.string().trim().min(1).max(40),
  ageBand: AgeBand,
  currentStage: z
    .enum([
      'STAGE_1_ARTICULATION',
      'STAGE_2_SYLLABLE_TONE',
      'STAGE_3_WORD_POSITION',
      'STAGE_4_PHRASE_CARRIER',
      'STAGE_5_DIALOGUE_STORY',
    ])
    .default('STAGE_1_ARTICULATION'),
  focusPhonemePairs: z.array(z.string().max(20)).max(8).default(['l/n', 'tr/ch']),
  dialectMode: DialectMode.optional(),
  learnerProfile: LearnerProfile.optional(),
  dailyGoalMinutes: z.number().int().min(3).max(30).optional(),
  guardianNotes: z.string().trim().max(1000).nullable().optional(),
  consentActive: z.boolean().default(true),
}).strict();

export const AdminChildUpdateInput = z.object({
  nickname: z.string().trim().min(1).max(40).optional(),
  ageBand: AgeBand.optional(),
  currentStage: z
    .enum([
      'STAGE_1_ARTICULATION',
      'STAGE_2_SYLLABLE_TONE',
      'STAGE_3_WORD_POSITION',
      'STAGE_4_PHRASE_CARRIER',
      'STAGE_5_DIALOGUE_STORY',
    ])
    .optional(),
  focusPhonemePairs: z.array(z.string().max(20)).max(8).optional(),
  dialectMode: DialectMode.optional(),
  learnerProfile: LearnerProfile.optional(),
  dailyGoalMinutes: z.number().int().min(3).max(30).optional(),
  streakDays: z.number().int().nonnegative().optional(),
  streakFreezes: z.number().int().nonnegative().optional(),
  guardianNotes: z.string().trim().max(1000).nullable().optional(),
  consentActive: z.boolean().optional(),
  assentGranted: z.boolean().optional(),
}).strict();

export const UpdateChildProfileInput = AdminChildUpdateInput.pick({
  nickname: true,
  ageBand: true,
  currentStage: true,
  focusPhonemePairs: true,
  dialectMode: true,
  learnerProfile: true,
  dailyGoalMinutes: true,
  guardianNotes: true,
});

export const AdminChildAttemptItem = z.object({
  attemptId: z.string().uuid(),
  sessionId: z.string().uuid(),
  exerciseId: z.string().uuid().nullable(),
  exerciseTitle: z.string(),
  targetText: z.string(),
  curriculumStage: z.string(),
  jobStatus: JobStatus,
  feedbackCode: z.string().nullable(),
  transcript: z.string().nullable(),
  pointsOutOf10: z.number().int().min(0).max(10),
  starsOutOf5: z.number().int().min(0).max(5),
  scoreLabel: z.string(),
  hasAudio: z.boolean(),
  durationSeconds: z.number().nonnegative().nullable(),
  createdAt: z.string().datetime(),
}).strict();

export const AdminChildGameItem = z.object({
  id: z.string().uuid(),
  gameType: z.string(),
  mode: z.string(),
  targetsSeen: z.number().int().nonnegative(),
  targetsCompleted: z.number().int().nonnegative(),
  starsEarned: z.number().int().nonnegative(),
  aiExactCount: z.number().int().nonnegative(),
  aiCloseCount: z.number().int().nonnegative(),
  durationSec: z.number().int().nonnegative(),
  completed: z.boolean(),
  startedAt: z.string().datetime(),
}).strict();

export const AdminChildDetail360Response = z.object({
  child: AdminChildSummary,
  stageProgress: z.array(
    z.object({
      stage: z.string(),
      label: z.string(),
      approvedTotal: z.number().int().nonnegative(),
      practicedCount: z.number().int().nonnegative(),
      matchedCount: z.number().int().nonnegative(),
    }).strict(),
  ),
  pairProgress: z.array(
    z.object({
      pair: z.string(),
      observedCount: z.number().int().nonnegative(),
      matchedCount: z.number().int().nonnegative(),
    }).strict(),
  ),
  recentAttempts: z.array(AdminChildAttemptItem).max(60),
  recentGames: z.array(AdminChildGameItem).max(40),
  activePlan: z
    .object({
      revision: z.number().int().nonnegative(),
      pinnedExerciseId: z.string().uuid().nullable(),
      exerciseIds: z.array(z.string().uuid()),
      targetSessionsPerWeek: z.number().int().nullable(),
      reason: z.string(),
      createdAt: z.string().datetime(),
    })
    .strict()
    .nullable(),
}).strict();

export const AdminChildPlanInput = z.object({
  exerciseIds: z.array(z.string().uuid()).min(1).max(12).refine(ids => new Set(ids).size === ids.length),
  pinnedExerciseId: z.string().uuid().nullable(),
  targetSessionsPerWeek: z.number().int().min(1).max(21).nullable().optional(),
  reason: z.string().trim().min(5).max(500),
}).strict();

export const AdminBulkExerciseStatusInput = z.object({
  exerciseIds: z.array(z.string().uuid()).min(1).max(200),
  status: ContentStatus,
}).strict();

export const AdminBulkExerciseStatusResponse = z.object({
  updatedCount: z.number().int().nonnegative(),
  status: ContentStatus,
}).strict();

export {
  formatVietnameseG2pUnitDisplay,
  type VietnameseG2pUnitKind,
} from './vietnamese.ts';
export * from './vietnamese.ts';
export * from './phonological-hints.ts';
export * from './curriculum-10k.ts';
export * from './ui-guardrails.ts';
export * from './speech-games.ts';
export * from './daily-path.ts';

