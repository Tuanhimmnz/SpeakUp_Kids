import { z } from 'zod';
import { analyzeVietnameseText, normalizeVietnameseText } from './vietnamese.ts';

export const LearnerProfile = z.enum(['NORTH_STANDARD', 'ETHNIC_MINORITY']);
export type LearnerProfileType = z.infer<typeof LearnerProfile>;

export const PronunciationVerdict = z.enum(['CORRECT', 'CONFUSED', 'UNCLEAR']);
export type PronunciationVerdictType = z.infer<typeof PronunciationVerdict>;

export const UnitScoreSchema = z
  .object({
    expected: z.string(),
    heard: z.string(),
    gop: z.number(),
    margin: z.number(),
    ok: z.boolean(),
  })
  .strict();
export type UnitScoreType = z.infer<typeof UnitScoreSchema>;

export const SyllableScoreSchema = z
  .object({
    text: z.string(),
    initial: UnitScoreSchema,
    rime: UnitScoreSchema,
    tone: UnitScoreSchema,
    verdict: PronunciationVerdict,
    hint: z.string(),
    startMs: z.number().nonnegative().optional(),
    endMs: z.number().nonnegative().optional(),
  })
  .strict();
export type SyllableScoreType = z.infer<typeof SyllableScoreSchema>;

export const PronunciationCandidateScoreSchema = z
  .object({
    text: z.string(),
    acousticScore: z.number(),
    rankScore: z.number().optional(),
    verdict: PronunciationVerdict,
  })
  .strict();
export type PronunciationCandidateScoreType = z.infer<typeof PronunciationCandidateScoreSchema>;

export const PronunciationScoreResponse = z
  .object({
    syllables: z.array(SyllableScoreSchema),
    overallVerdict: PronunciationVerdict,
    coachingHint: z.string(),
    latencyMs: z.number().nonnegative(),
    modelId: z.string(),
    matchedTarget: z.string().nullable(),
    matchedIndex: z.number().int().min(-1).optional(),
    targetText: z.string().optional(),
    learnerProfile: LearnerProfile.optional(),
    candidateScores: z.array(PronunciationCandidateScoreSchema).optional(),
    calibrated: z.boolean().optional(),
  })
  .strict();
export type PronunciationScoreResponseType = z.infer<typeof PronunciationScoreResponse>;

export const PronunciationPaceBand = z.enum(['SLOW', 'NATURAL', 'FAST']);
export type PronunciationPaceBandType = z.infer<typeof PronunciationPaceBand>;

export const PronunciationContourShape = z.enum([
  'LEVEL',
  'FALLING',
  'RISING',
  'DIPPING_HOI',
  'BROKEN_NGA',
  'LOW_GLOTTAL_NANG',
  'UNVOICED_SHORT',
]);
export type PronunciationContourShapeType = z.infer<typeof PronunciationContourShape>;

export const PronunciationProsodySummarySchema = z
  .object({
    syllablesPerSecond: z.number().nonnegative(),
    paceBand: PronunciationPaceBand,
    interSyllablePauseMsMax: z.number().nonnegative(),
    voicedRatio: z.number().min(0).max(1),
    pitchSpanSemitones: z.number().nonnegative(),
    rhythmCoachHintVi: z.string().min(1).max(320),
    syllableContourShapes: z.array(PronunciationContourShape).max(32).optional(),
  })
  .strict();
export type PronunciationProsodySummaryType = z.infer<typeof PronunciationProsodySummarySchema>;

export const PronunciationScoreWithProsodyResponse = PronunciationScoreResponse.extend({
  prosody: PronunciationProsodySummarySchema.optional(),
}).strict();
export type PronunciationScoreWithProsodyResponseType = z.infer<
  typeof PronunciationScoreWithProsodyResponse
>;

export function parsePronunciationScoreWithProsody(
  input: unknown,
): PronunciationScoreWithProsodyResponseType {
  return PronunciationScoreWithProsodyResponse.parse(input);
}

export const DailyTurnKind = z.enum([
  'LISTEN_SELECT',
  'LISTEN_REPEAT',
  'PICTURE_NAMING',
  'READ_WORD',
]);
export type DailyTurnKindType = z.infer<typeof DailyTurnKind>;

export const DailyTurnSourceBucket = z.enum(['NEW', 'REVIEW', 'CONFUSED_FOCUS']);
export type DailyTurnSourceBucketType = z.infer<typeof DailyTurnSourceBucket>;

export const DailyMasteryLevel = z.enum(['UNEXPLORED', 'GROWING', 'NEEDS_REVIEW', 'STEADY']);
export type DailyMasteryLevelType = z.infer<typeof DailyMasteryLevel>;

export const DailyPathExerciseItem = z
  .object({
    id: z.string().uuid(),
    title: z.string().min(1),
    targetText: z.string().min(1).max(120),
    acceptedAnswers: z.array(z.string().min(1).max(120)).optional(),
    contentUnit: z.enum(['WORD', 'PHRASE', 'SENTENCE']).optional(),
    interactionMode: z.enum(['LISTEN_REPEAT', 'PICTURE_NAMING', 'CHOICE_SPEAK']).optional(),
    minimalPairText: z.string().max(120).nullable(),
    minimalPairImage: z.string().nullable(),
    minimalPairAudio: z.string().nullable(),
    modelAudio: z.string().nullable(),
    promptImage: z.string().nullable(),
    phonologicalPair: z.string().max(40),
    tones: z.array(z.string().max(20)),
    articulatoryHint: z.string(),
    mouthAsset4d: z.string().optional(),
    slowPlaybackDefault: z.boolean(),
  })
  .strict();
export type DailyPathExerciseItemType = z.infer<typeof DailyPathExerciseItem>;

export const DailyPathTurn = z
  .object({
    turnIndex: z.number().int().nonnegative(),
    turnKind: DailyTurnKind,
    sourceBucket: DailyTurnSourceBucket,
    exercise: DailyPathExerciseItem,
  })
  .strict();
export type DailyPathTurnType = z.infer<typeof DailyPathTurn>;

export const DailyPathUnit = z
  .object({
    unitId: z.string().min(1).max(60),
    pairGroup: z.string().min(1).max(40),
    title: z.string().min(1).max(120),
    subtitle: z.string().min(1).max(240),
    lessonsTotal: z.number().int().positive(),
    lessonsCompleted: z.number().int().nonnegative(),
    masteryLevel: DailyMasteryLevel,
    unlocked: z.boolean(),
  })
  .strict();
export type DailyPathUnitType = z.infer<typeof DailyPathUnit>;

export const EthnicMinorityBreakdown = z
  .object({
    toneMastery: DailyMasteryLevel,
    finalConsonantMastery: DailyMasteryLevel,
    toneSteadyCount: z.number().int().nonnegative(),
    finalConsonantSteadyCount: z.number().int().nonnegative(),
    toneEvaluatedCount: z.number().int().nonnegative().optional(),
    finalConsonantEvaluatedCount: z.number().int().nonnegative().optional(),
  })
  .strict();
export type EthnicMinorityBreakdownType = z.infer<typeof EthnicMinorityBreakdown>;

export const DailyStreakDayPoint = z
  .object({
    date: z.string().regex(/^20[0-9]{2}-[0-9]{2}-[0-9]{2}$/),
    minutes: z.number().int().nonnegative(),
    xp: z.number().int().nonnegative(),
    lessonsCompleted: z.number().int().nonnegative(),
    goalMet: z.boolean(),
  })
  .strict();
export type DailyStreakDayPointType = z.infer<typeof DailyStreakDayPoint>;

export const DailyStreakSummary = z
  .object({
    learnerProfile: LearnerProfile,
    dailyGoalMinutes: z.number().int().min(3).max(30),
    todayMinutes: z.number().int().nonnegative(),
    todayXp: z.number().int().nonnegative(),
    goalMetToday: z.boolean(),
    streakDays: z.number().int().nonnegative(),
    streakFreezes: z.number().int().nonnegative(),
    freezeUsedRecently: z.boolean(),
    dueReviewCount: z.number().int().nonnegative(),
    masteredBox5Count: z.number().int().nonnegative(),
    recentDays: z.array(DailyStreakDayPoint).max(31).optional(),
  })
  .strict();
export type DailyStreakSummaryType = z.infer<typeof DailyStreakSummary>;

export const DailyPathResponse = z
  .object({
    childId: z.string().uuid(),
    learnerProfile: LearnerProfile,
    day: z.string().regex(/^20[0-9]{2}-[0-9]{2}-[0-9]{2}$/),
    dailyGoalMinutes: z.number().int().min(3).max(30),
    todayMinutes: z.number().int().nonnegative(),
    todayXp: z.number().int().nonnegative(),
    goalMet: z.boolean(),
    streakDays: z.number().int().nonnegative(),
    streakFreezes: z.number().int().nonnegative(),
    freezeUsedRecently: z.boolean(),
    dueReviewCount: z.number().int().nonnegative(),
    units: z.array(DailyPathUnit),
    todayLesson: z
      .object({
        unitId: z.string().min(1).max(60),
        lessonTitle: z.string().min(1).max(160),
        turns: z.array(DailyPathTurn),
      })
      .strict(),
    ethnicMinorityBreakdown: EthnicMinorityBreakdown.nullable(),
  })
  .strict();
export type DailyPathResponseType = z.infer<typeof DailyPathResponse>;

export const CompleteDailyTurnInput = z
  .object({
    exerciseId: z.string().uuid().optional(),
    entryId: z.string().max(80).optional(),
    word: z.string().min(1).max(160).optional(),
    targetText: z.string().min(1).max(160).optional(),
    phonemeGroup: z.string().max(40).optional(),
    verdict: PronunciationVerdict,
    durationSeconds: z.number().nonnegative().max(600).optional(),
    xpEarned: z.number().int().min(0).max(200).optional(),
    confusedGroup: z.string().max(40).optional(),
    source: z
      .enum(['DAILY_LESSON', 'WORD_RAIN', 'SPEECH_GAME', 'NON_LA_JUMP'])
      .default('DAILY_LESSON'),
    lessonCompleted: z.boolean().optional(),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
    unitId: z.string().trim().min(1).max(80).optional(),
  })
  .strict()
  .superRefine((val, ctx) => {
    if (!val.exerciseId) {
      if (val.source === 'DAILY_LESSON') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['exerciseId'],
          message: 'exerciseId is required when source is DAILY_LESSON',
        });
      } else if (!val.word && !val.targetText) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['word'],
          message: 'word or targetText is required for game daily turn without exerciseId',
        });
      }
    }
  });
export type CompleteDailyTurnInputType = z.infer<typeof CompleteDailyTurnInput>;

export const CompleteDailyTurnResponse = z
  .object({
    todayXp: z.number().int().nonnegative(),
    todayMinutes: z.number().int().nonnegative(),
    goalMet: z.boolean(),
    streakDays: z.number().int().nonnegative(),
    streakFreezes: z.number().int().nonnegative(),
    leitnerBox: z.number().int().min(1).max(5),
    nextDueAt: z.string().datetime(),
  })
  .strict();
export type CompleteDailyTurnResponseType = z.infer<typeof CompleteDailyTurnResponse>;

export const ReviewQueueItem = z
  .object({
    id: z.string().uuid(),
    exerciseId: z.string().uuid(),
    targetText: z.string(),
    minimalPairText: z.string().nullable(),
    phonologicalPair: z.string(),
    box: z.number().int().min(1).max(5),
    dueAt: z.string().datetime(),
    isDue: z.boolean(),
    lastVerdict: PronunciationVerdict.nullable(),
    reviewCount: z.number().int().nonnegative(),
    updatedAt: z.string().datetime(),
  })
  .strict();
export type ReviewQueueItemType = z.infer<typeof ReviewQueueItem>;

export const ReviewQueueResponse = z
  .object({
    childId: z.string().uuid(),
    generatedAt: z.string().datetime(),
    dueCount: z.number().int().nonnegative(),
    upcomingCount: z.number().int().nonnegative(),
    boxCounts: z.record(z.number().int().nonnegative()),
    dueItems: z.array(ReviewQueueItem),
    upcomingItems: z.array(ReviewQueueItem),
  })
  .strict();
export type ReviewQueueResponseType = z.infer<typeof ReviewQueueResponse>;

// ============================================================================
// Admin Voice Sample Recording Studio Contracts (Milestone 6)
// ============================================================================

export const ANONYMIZED_SPEAKER_ID_RE = /^[a-z0-9_-]{3,32}$/;

export function isValidAnonymizedSpeakerId(raw: string): boolean {
  if (!ANONYMIZED_SPEAKER_ID_RE.test(raw)) return false;
  if (!/[a-z]/.test(raw)) return false;
  if (/(?:0|84)(?:[-_]?\d){8,10}/.test(raw) || /\d{8,}/.test(raw)) return false;
  if (/(?:^|[-_])(?:gmail|yahoo|hotmail|outlook|icloud)(?:[-_]|$)/.test(raw)) return false;
  return true;
}

export const VoiceSampleCreateInput = z
  .object({
    speakerId: z
      .string()
      .trim()
      .regex(
        ANONYMIZED_SPEAKER_ID_RE,
        'speakerId must match ^[a-z0-9_-]{3,32}$ without email or phone characters',
      )
      .refine(
        isValidAnonymizedSpeakerId,
        'speakerId must be an anonymized slug and must not contain phone numbers or email handles',
      ),
    word: z.string().trim().min(1).max(120).transform(normalizeVietnameseText),
    pairGroup: z.string().trim().min(1).max(32).default('l/n'),
    kind: z
      .string()
      .trim()
      .min(2)
      .max(64)
      .regex(/^[a-z0-9_:>-]+$/, 'kind must use canonical phonological label syntax'),
    consentConfirmed: z.literal(true),
  })
  .strict()
  .refine(input => /\p{L}/u.test(input.word) && analyzeVietnameseText(input.word).valid, {
    message: 'word must be valid Vietnamese syllable(s) in NFC form',
  });
export type VoiceSampleCreateInputType = z.infer<typeof VoiceSampleCreateInput>;

export const VoiceSampleQcWarning = z.enum([
  'WARN_LOW_SNR',
  'WARN_TOO_QUIET',
  'WARN_EDGE_TRUNCATED',
  'WARN_CLIPPING',
]);
export type VoiceSampleQcWarningType = z.infer<typeof VoiceSampleQcWarning>;

export const VoiceSampleQcSchema = z
  .object({
    peakDbFs: z.number(),
    snrDb: z.number(),
    clippingRatio: z.number().min(0).max(1),
    activeSpeechMs: z.number().nonnegative(),
    leadingSilenceMs: z.number().nonnegative(),
    trailingSilenceMs: z.number().nonnegative(),
    warnings: z.array(VoiceSampleQcWarning),
  })
  .strict();
export type VoiceSampleQcType = z.infer<typeof VoiceSampleQcSchema>;

export const VoiceSampleResponse = z
  .object({
    id: z.string().uuid(),
    speakerId: z.string(),
    word: z.string(),
    pairGroup: z.string(),
    kind: z.string(),
    hasAudio: z.boolean(),
    objectKey: z.string().nullable(),
    byteSize: z.number().int().nonnegative().nullable(),
    durationSeconds: z.number().nonnegative().nullable(),
    consentAt: z.string().datetime(),
    recordedById: z.string().uuid().nullable(),
    createdAt: z.string().datetime(),
    qc: VoiceSampleQcSchema.optional(),
  })
  .strict();
export type VoiceSampleResponseType = z.infer<typeof VoiceSampleResponse>;

export const VoiceSampleListResponse = z
  .object({
    totalCount: z.number().int().nonnegative(),
    uploadedAudioCount: z.number().int().nonnegative(),
    speakerCount: z.number().int().nonnegative(),
    bySpeaker: z.record(z.number().int().nonnegative()),
    byPairGroup: z.record(z.number().int().nonnegative()),
    byKind: z.record(z.number().int().nonnegative()),
    items: z.array(VoiceSampleResponse),
  })
  .strict();
export type VoiceSampleListResponseType = z.infer<typeof VoiceSampleListResponse>;

export const VoiceSampleSplit = z.enum(['train', 'val', 'test']);
export type VoiceSampleSplitType = z.infer<typeof VoiceSampleSplit>;

export const VoiceSampleManifestEntry = z
  .object({
    id: z.string().uuid(),
    speakerId: z.string(),
    split: VoiceSampleSplit,
    word: z.string(),
    text: z.string(),
    targetText: z.string(),
    pairGroup: z.string(),
    group: z.string(),
    kind: z.string(),
    subgroup: z.string(),
    expectedVerdict: z.enum(['CORRECT', 'CONFUSED']),
    acousticDomain: z.string(),
    audioPath: z.string(),
    byteSize: z.number().int().positive(),
    durationSeconds: z.number().positive(),
    consentAt: z.string().datetime(),
  })
  .strict();
export type VoiceSampleManifestEntryType = z.infer<typeof VoiceSampleManifestEntry>;

export const VoiceSampleExportManifestResponse = z
  .object({
    exportedAt: z.string().datetime(),
    schemaVersion: z.literal(1),
    splitRatios: z
      .object({
        train: z.literal(0.6),
        val: z.literal(0.2),
        test: z.literal(0.2),
      })
      .strict(),
    speakerDisjointVerified: z.boolean(),
    totalUploadedSamples: z.number().int().nonnegative(),
    totalSpeakers: z.number().int().nonnegative(),
    speakersBySplit: z
      .object({
        train: z.array(z.string()),
        val: z.array(z.string()),
        test: z.array(z.string()),
      })
      .strict(),
    countsBySplit: z
      .object({
        train: z.number().int().nonnegative(),
        val: z.number().int().nonnegative(),
        test: z.number().int().nonnegative(),
      })
      .strict(),
    splits: z
      .object({
        train: z.array(VoiceSampleManifestEntry),
        val: z.array(VoiceSampleManifestEntry),
        test: z.array(VoiceSampleManifestEntry),
      })
      .strict(),
    samples: z.array(VoiceSampleManifestEntry),
  })
  .strict();
export type VoiceSampleExportManifestResponseType = z.infer<typeof VoiceSampleExportManifestResponse>;
