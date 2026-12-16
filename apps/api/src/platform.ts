import 'dotenv/config';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { appendFile, mkdir } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import { Prisma, PrismaClient } from '@prisma/client';
import { CreateBucketCommand, DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, HeadBucketCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { Queue } from 'bullmq';
import { z } from 'zod';
import {
  AdminBulkExerciseStatusInput,
  AdminBulkExerciseStatusResponse,
  AdminChildAttemptItem,
  AdminChildCreateInput,
  AdminChildDetail360Response,
  AdminChildGameItem,
  AdminChildPlanInput,
  AdminChildSummary,
  AdminChildUpdateInput,
  AdminExerciseInput,
  AdminExerciseResponse,
  AdminExerciseStatusInput,
  AdminOverviewResponse,
  AdminUserCreateInput,
  AdminUserSummary,
  AdminUserUpdateInput,
  CURRICULUM_STAGES,
  CURRICULUM_STAGE_META,
  ChildAssentInput,
  ChildAssentResponse,
  CompleteDailyTurnInput,
  CompleteDailyTurnResponse,
  ContentReviewDecisionInput,
  ContentReviewQueueQuery,
  ContentReviewQueueResponse,
  ContentSampleBatchGradeInput,
  ContentSampleBatchItem,
  ContentSampleBatchListResponse,
  DEFAULT_ARTICULATORY_CUES_BY_PAIR,
  DeviceSessionItem,
  DialectMode,
  LearnerProfile,
  EmailDeliveryLogQuery,
  EmailOtpToggleInput,
  Exercise,
  ExerciseCatalogPageResponse,
  ExerciseCatalogQuery,
  GAME_MESSAGES,
  GameContentQuery,
  GameContentResponse,
  GameSessionCreateInput,
  GameSessionResponse,
  GameSummaryQuery,
  GameSummaryResponse,
  GameVoiceTurnResponse,
  GuardianDataExportResponse,
  InvitationAcceptInput,
  InvitationCreateInput,
  OpsMetricsResponse,
  OtpAuthResultResponse,
  OtpCancelInput,
  OtpEmailChangeConfirmInput,
  OtpEmailChangeRequestInput,
  OtpLoginInput,
  OtpLoginVerifyInput,
  OtpPasswordResetConfirmInput,
  OtpPasswordResetRequestInput,
  OtpRegisterInput,
  OtpResendInput,
  OtpVerifyInput,
  PasswordChangeInput,
  PasswordResetIssueInput,
  PasswordResetRedeemInput,
  PracticePlanInput,
  PracticePlanResponse,
  PracticeScheduleInput,
  PracticeScheduleResponse,
  RecommendationQuery,
  RefreshTokenInput,
  RevokeDevicesResponse,
  ReviewDecision,
  ReportQuery,
  SpeechJob,
  SpeechResponse,
  StickerAlbumResponse,
  SystemAuditEventItem,
  TERMINAL_STATES,
  MAX_AUDIO_BYTES,
  TokenPairResponse,
  TotpVerifyInput,
  UpdateChildProfileInput,
  UserResponse,
  analyzeVietnameseText,
  analyzeVietnameseUtteranceAlignment,
  buildLnChildFeedbackCopy,
  buildLnParentDirectionalTip,
  canonicalizePublicAssetPath,
  canonicalizeVietnameseTextOrthography,
  computeEncouragingAiScore,
  deriveCodaMinimalFoil,
  deriveLnMinimalFoil,
  detectPhonologicalPairGroup,
  inferCurriculumStage,
  isMismatchedSingleConceptFixture,
  isTrueVietnameseMinimalPair,
  matchesPhonologicalPairGroup,
  normalizeVietnameseText,
  sanitizeObservedTranscriptForCompanion,
  scanTextForForbiddenUiTerms,
  type AgeBandType,
  type DialectModeType,
  type LearnerProfileType,
  type SpeechJobPayload,
  type StoryBranchOptionType,
  type Transcription,
  evaluateTranscript,
} from '@speakup/contracts';
import {
  AiContentDraftInput,
  AiFilterSuggestInput,
  AiHelpQueryInput,
  AiWeeklySummaryInput,
  answerAiHelpQuery,
  assertAiInputAllowed,
  generateAiContentDraft,
  generateAiWeeklySummary,
  getApprovedMascotLines,
  isAiFeaturesEnabled,
  requestLocalAiCandidate,
  suggestAiLibraryFilters,
} from './ai-gateway.js';
import {
  PUBLIC_ROOT,
  buildChildEligibleExerciseWhere,
  checkContentApprovalReadiness,
  validateContentReviewApproval,
  validateExerciseMedia,
} from './content-media.js';
import { OtpAuthService, validatePasswordStrength } from './otp-auth-service.js';
import {
  buildChildDailyPathResponse,
  buildEthnicMinorityBreakdown,
  clearChildDailyPathCaches,
  findDailyProgressForDay,
  formatUtcDayDate,
  formatVnDay,
  getDailyTurnIdempotencyEntry,
  isFinalConsonantFocusedExercise,
  isToneFocusedExercise,
  normalizeDailyGoalMinutes,
  normalizeLearnerProfile,
  parseUtcDayDate,
  precomputeExerciseTraits,
  recordChildDailyTurn,
  setDailyTurnIdempotencyEntry,
  type CatalogExerciseCandidate,
  type DailyProgressDbDelegate,
  type DailyProgressRowLike,
  type PrecomputedExerciseTraits,
} from './daily-path.js';
import {
  buildChildReviewQueue,
  upsertChildReviewItem,
  type ReviewItemDbDelegate,
  type ReviewItemRowLike,
} from './review.js';
import {
  buildVoiceSampleExportManifest,
  buildVoiceSampleListResponse,
  createVoiceSampleMetadata,
  mapCalibratedPronunciationToGameVoiceTurn,
  parseQuickCandidatesParam,
  proxyPronunciationQuick,
  proxyPronunciationScore,
  storeVoiceSampleAudio,
  tryCallCalibratedPronunciationQuick,
  tryCallCalibratedPronunciationScore,
  type VoiceSampleDbDelegate,
} from './voice-samples.js';
import {
  buildProgressReport,
  buildReportDailyStreakSummary,
  effectiveObservation,
  matchesExercisePhonemeGroup10,
  safeParseExerciseSnapshot,
  sanitizeOptionalStoryBranches,
  sortExercisesWithV39Featured,
} from './progress.js';
import {
  LOOPBACK_SMOKE_AUDIO_RE,
  buildRecommendations,
  deterministicCandidateKey,
  isExerciseAvailable,
  type AdaptiveLnGameTelemetry,
} from './recommendations.js';
import {
  callSpeechWithOptionalContrast,
  deriveAnyFastPartialContrastFoil,
  derivePhonologicalMinimalFoil10Group,
  evaluateFastPartialAlignment,
  fuseHybridLnVerdict,
} from './ln-contrast-fusion.js';
import { ApiError } from './errors.js';
import { CLAIM_LEASE_MS, canConfirmUpload, canFinalizeResult, classifySpeechOutcome, computeRetentionCutoff, isAttemptExpiredByRetention, speechTimeoutMs } from './lifecycle.js';
import {
  ROLES,
  SPECIALIST_ROLE_NAMES,
  LoginRateLimiter,
  canRolePerform,
  decryptTotpSecret,
  encryptTotpSecret,
  generateInviteOrResetCode,
  generateOpaqueToken,
  generateTotpSecret,
  hashOpaqueToken,
  hashPassword,
  issueAccessToken,
  issueToken,
  maskEmail,
  normalizeRole,
  verifyPassword,
  verifyTotpCode,
} from './security.js';

type Transaction = Prisma.TransactionClient;
const required = (name: string): string => {
  const value = process.env[name];
  if (!value || value.includes('CHANGE_ME') || value.includes('GENERATE_A_RANDOM')) throw new Error('Configure ' + name + ' before starting');
  return value;
};

export function redisConnection(options?: { activePortFile?: string; redisUrl?: string }) {
  const url = new URL(options?.redisUrl ?? required('REDIS_URL'));
  let resolvedPort = Number(url.port || 6379);
  if ((url.hostname === '127.0.0.1' || url.hostname === 'localhost') && resolvedPort === 56379) {
    try {
      const candidates = options?.activePortFile
        ? [resolve(options.activePortFile)]
        : [
          resolve('.local/portable/active-redis-port.txt'),
          resolve(import.meta.dirname, '../../../.local/portable/active-redis-port.txt'),
        ];
      for (const portFile of candidates) {
        if (existsSync(portFile)) {
          const override = Number(readFileSync(portFile, 'utf8').trim());
          if (override === 16379 || override === 56379) {
            resolvedPort = override;
          }
          break;
        }
      }
    } catch {
      // Keep configured REDIS_URL port when portable override file is unavailable
    }
  }
  const dbSegment = url.pathname.replace(/^\/+/, '');
  const dbIndex = dbSegment && /^\d+$/.test(dbSegment) ? Number(dbSegment) : undefined;
  return {
    host: url.hostname,
    port: resolvedPort,
    ...(url.username ? { username: decodeURIComponent(url.username) } : {}),
    password: decodeURIComponent(url.password) || undefined,
    ...(dbIndex !== undefined ? { db: dbIndex } : {}),
    ...(url.protocol === 'rediss:' ? { tls: {} } : {}),
    maxRetriesPerRequest: null,
  };
}

const parsePositiveDays = (raw: string | undefined, fallback: number): number => {
  if (raw === undefined || raw.trim() === '') return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : fallback;
};

export const DEFAULT_LOCAL_TOMBSTONE_LEDGER = '.cache/backups/tombstone-ledger.jsonl';

async function applyChildTombstoneEntry(
  db: PrismaClient,
  childId: string,
  options: { isDeleted: boolean; dataEpoch?: number; deletedAt?: string | null },
): Promise<boolean> {
  return db.$transaction(async tx => {
    if (typeof (tx as { $queryRaw?: unknown }).$queryRaw === 'function') {
      await tx.$queryRaw`SELECT id FROM "ChildProfile" WHERE id = ${childId}::uuid FOR UPDATE`;
    }
    const existing = await tx.childProfile.findUnique({ where: { id: childId } });
    if (!existing) return false;
    const now = new Date();
    const nextEpoch = Math.max(existing.dataEpoch + 1, Number(options.dataEpoch || 0));
    const parsedDeletedAt =
      options.deletedAt && !Number.isNaN(new Date(options.deletedAt).getTime())
        ? new Date(options.deletedAt)
        : existing.deletedAt ?? now;
    await tx.childProfile.update({
      where: { id: childId },
      data: {
        consentActive: false,
        assentGrantedAt: null,
        streakDays: 0,
        streakFreezes: 1,
        lastStreakDate: null,
        dataEpoch: nextEpoch,
        ...(options.isDeleted ? { deletedAt: parsedDeletedAt, nickname: 'deleted', ageBand: 'removed' } : {}),
      },
    });
    await tx.specialistAssignment.updateMany({ where: { childId }, data: { active: false } });
    if (typeof (tx as { invitation?: { updateMany?: unknown } }).invitation?.updateMany === 'function') {
      await tx.invitation.updateMany({ where: { childId, revokedAt: null }, data: { revokedAt: now, email: null } });
      await tx.invitation.updateMany({ where: { childId, email: { not: null } }, data: { email: null } });
    }
    await tx.reviewRevision.deleteMany({ where: { attempt: { childId } } });
    await tx.practicePlanRevision.deleteMany({ where: { childId } });
    await tx.practiceSchedule.deleteMany({ where: { childId } });
    await tx.stickerUnlock.deleteMany({ where: { childId } });
    await tx.gameSession.deleteMany({ where: { childId } });
    if (typeof (tx as { dailyProgress?: { deleteMany?: unknown } }).dailyProgress?.deleteMany === 'function') {
      await tx.dailyProgress.deleteMany({ where: { childId } });
    }
    if (typeof (tx as { reviewItem?: { deleteMany?: unknown } }).reviewItem?.deleteMany === 'function') {
      await tx.reviewItem.deleteMany({ where: { childId } });
    }
    clearChildDailyPathCaches(childId);
    if (options.isDeleted && typeof (tx as { auditEvent?: { deleteMany?: unknown } }).auditEvent?.deleteMany === 'function') {
      await tx.auditEvent.deleteMany({ where: { childId } });
    }
    if (
      existing.consentActive &&
      typeof (tx as { consentEvent?: { create?: unknown } }).consentEvent?.create === 'function'
    ) {
      await tx.consentEvent.create({
        data: {
          childId,
          granted: false,
          version: 'tombstone-reconcile-v1',
          dataEpoch: nextEpoch,
          actorId: existing.guardianId,
        },
      });
    }
    const attempts = await tx.practiceAttempt.findMany({ where: { childId }, select: { objectKey: true } });
    for (const att of attempts) {
      if (att.objectKey) {
        await tx.cleanupTask.upsert({
          where: { objectKey: att.objectKey },
          create: { objectKey: att.objectKey },
          update: { completedAt: null, generation: { increment: 1 } },
        });
      }
    }
    await tx.practiceAttempt.updateMany({
      where: { childId },
      data: {
        status: 'CANCELLED',
        errorCode: 'CONSENT_REVOKED',
        objectKey: null,
        checksum: null,
        byteSize: null,
        mimeType: null,
        speech: Prisma.DbNull,
        evaluation: Prisma.DbNull,
        leaseToken: null,
        leaseUntil: null,
        uploadToken: null,
        uploadLeaseUntil: null,
        completedAt: now,
      },
    });
    await tx.practiceSession.updateMany({
      where: { childId, state: 'ACTIVE' },
      data: { state: 'CANCELLED', completedAt: now },
    });
    return true;
  });
}

export async function reconcileTombstoneLedgerEntries(
  db: PrismaClient,
  rawJsonlOrEntries: string | ReadonlyArray<Record<string, unknown>>,
): Promise<{ reconciledChildren: number; reconciledUsers: number }> {
  const entries: Array<Record<string, unknown>> =
    typeof rawJsonlOrEntries === 'string'
      ? rawJsonlOrEntries
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(Boolean)
        .flatMap(line => {
          try {
            const parsed = JSON.parse(line) as unknown;
            return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
              ? [parsed as Record<string, unknown>]
              : [];
          } catch {
            console.warn('[tombstone-ledger] Skipped malformed JSONL line during reconciliation.');
            return [];
          }
        })
      : [...rawJsonlOrEntries];

  let reconciledChildren = 0;
  let reconciledUsers = 0;

  for (const entry of entries) {
    const kind = typeof entry.kind === 'string' ? entry.kind : '';
    if (
      (kind === 'CHILD_DELETED' || kind === 'CONSENT_REVOKED' || kind === 'CHILD_TOMBSTONE') &&
      typeof entry.childId === 'string' &&
      entry.childId
    ) {
      const applied = await applyChildTombstoneEntry(db, entry.childId, {
        isDeleted: kind === 'CHILD_DELETED' || Boolean(entry.deletedAt),
        dataEpoch: typeof entry.dataEpoch === 'number' ? entry.dataEpoch : Number(entry.dataEpoch || 0),
        deletedAt: typeof entry.deletedAt === 'string' ? entry.deletedAt : null,
      });
      if (applied) reconciledChildren += 1;
    } else if ((kind === 'USER_DELETED' || kind === 'USER_TOMBSTONE') && typeof entry.userId === 'string' && entry.userId) {
      const userId = entry.userId;
      const ownedChildren = await db.childProfile.findMany({
        where: { guardianId: userId },
        select: { id: true },
      });
      for (const child of ownedChildren) {
        const appliedChild = await applyChildTombstoneEntry(db, child.id, { isDeleted: true });
        if (appliedChild) reconciledChildren += 1;
      }
      const appliedUser = await db.$transaction(async tx => {
        if (typeof (tx as { $queryRaw?: unknown }).$queryRaw === 'function') {
          await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
        }
        const existingUser = await tx.user.findUnique({ where: { id: userId } });
        if (!existingUser) return false;
        const now = new Date();
        await tx.refreshSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } });
        if (typeof (tx as { invitation?: { updateMany?: unknown } }).invitation?.updateMany === 'function') {
          await tx.invitation.updateMany({ where: { createdBy: userId, revokedAt: null }, data: { revokedAt: now, email: null } });
          await tx.invitation.updateMany({ where: { createdBy: userId, email: { not: null } }, data: { email: null } });
          if (existingUser.email && !existingUser.email.endsWith('@deleted.local')) {
            await tx.invitation.updateMany({ where: { email: existingUser.email, revokedAt: null }, data: { revokedAt: now, email: null } });
            await tx.invitation.updateMany({ where: { email: existingUser.email }, data: { email: null } });
          }
        }
        if (typeof (tx as { passwordResetCode?: { deleteMany?: unknown } }).passwordResetCode?.deleteMany === 'function') {
          await tx.passwordResetCode.deleteMany({ where: { userId } });
        }
        if (typeof (tx as { otpChallenge?: { deleteMany?: unknown } }).otpChallenge?.deleteMany === 'function') {
          await tx.otpChallenge.deleteMany({ where: { userId } });
        }
        if (typeof (tx as { notification?: { deleteMany?: unknown } }).notification?.deleteMany === 'function') {
          await tx.notification.deleteMany({ where: { userId } });
        }
        if (typeof (tx as { specialistAssignment?: { updateMany?: unknown } }).specialistAssignment?.updateMany === 'function') {
          await tx.specialistAssignment.updateMany({ where: { specialistId: userId, active: true }, data: { active: false } });
        }
        await tx.user.update({
          where: { id: userId },
          data: {
            email: `deleted-${userId}@deleted.local`,
            pendingEmail: null,
            displayName: null,
            preferences: Prisma.DbNull,
            status: 'LOCKED',
            tokenVersion: { increment: 1 },
            totpSecretEnc: null,
            totpEnabled: false,
          },
        });
        return true;
      });
      if (appliedUser) reconciledUsers += 1;
    }
  }

  return { reconciledChildren, reconciledUsers };
}

const DAILY_ELIGIBLE_CATALOG_TTL_MS = 30_000;
const DAILY_ELIGIBLE_CATALOG_MAX_ENTRIES = 2_000;

interface ProjectedEligibleCatalogRow {
  readonly id: string;
  readonly slug?: string | null;
  readonly title: string;
  readonly targetText: string;
  readonly acceptedAnswers: unknown;
  readonly contentUnit: string;
  readonly interactionMode: string;
  readonly modelAudio: string | null;
  readonly promptImage: string | null;
  readonly ageBands: string[];
  readonly approved: boolean;
  readonly enabled: boolean;
  readonly status?: string | null;
  readonly approvalTier?: string | null;
  readonly mediaSource?: string | null;
  readonly phonologicalPair?: string | null;
  readonly minimalPairText?: string | null;
  readonly minimalPairAudio?: string | null;
  readonly minimalPairImage?: string | null;
  readonly tones?: string[] | null;
  readonly articulatoryCue?: unknown;
  readonly precomputed: PrecomputedExerciseTraits;
}

interface ProjectedEligibleCatalogSnapshot {
  readonly rows: ReadonlyArray<ProjectedEligibleCatalogRow>;
  readonly eligibleByAgeBand: Readonly<Record<'4-6' | '7-8', ReadonlyArray<CatalogExerciseCandidate>>>;
  readonly wordToExerciseId: ReadonlyMap<string, string>;
  readonly expiresAtMs: number;
}

interface CanonicalWordIndexSnapshot {
  readonly wordToExerciseId: ReadonlyMap<string, string>;
  readonly expiresAtMs: number;
}

function buildCanonicalExerciseWordIndex(
  rows: ReadonlyArray<{ id: string; targetText?: unknown; title?: unknown }>,
): Map<string, string> {
  const map = new Map<string, string>();
  const addEntry = (rawText: unknown, exerciseId: string) => {
    if (typeof rawText !== 'string') return;
    const norm = normalizeVietnameseText(rawText).trim().toLocaleLowerCase('vi-VN');
    if (!norm) return;
    if (!map.has(norm)) {
      map.set(norm, exerciseId);
    }
    const canonical = canonicalizeVietnameseTextOrthography(norm);
    if (canonical && !map.has(canonical)) {
      map.set(canonical, exerciseId);
    }
  };
  for (const row of rows) {
    addEntry(row.targetText, row.id);
  }
  for (const row of rows) {
    addEntry(row.title, row.id);
  }
  return map;
}

function lookupCanonicalExerciseWord(
  map: ReadonlyMap<string, string>,
  cleanWord: string,
): string | null {
  const targetCandidate = cleanWord.toLocaleLowerCase('vi-VN');
  if (!targetCandidate) return null;
  const direct = map.get(targetCandidate);
  if (direct) return direct;
  const canonical = canonicalizeVietnameseTextOrthography(targetCandidate);
  return canonical ? (map.get(canonical) ?? null) : null;
}

export class Platform {
  readonly db = new PrismaClient();
  private publicAssetExistsCache?: Map<string, { exists: boolean; expiresAt: number }>;
  private baseCatalogCache?: Map<string, { sorted: Array<z.infer<typeof Exercise>>; expiresAt: number }>;
  private catalogInFlight?: Map<string, Promise<Array<z.infer<typeof Exercise>>>>;
  private projectedEligibleCatalogCache?: ProjectedEligibleCatalogSnapshot;
  private projectedEligibleCatalogInFlight?: Promise<ProjectedEligibleCatalogSnapshot>;
  private canonicalWordIndexCache?: CanonicalWordIndexSnapshot;
  private canonicalWordIndexInFlight?: Promise<CanonicalWordIndexSnapshot>;
  private lastAutoRetentionAtMs?: number;
  readonly jwtSecret = required('JWT_SECRET');
  readonly dummyPasswordHash = hashPassword('dummy-password-not-for-any-user');
  readonly bucket = required('S3_BUCKET');
  readonly retentionDays = parsePositiveDays(process.env.AUDIO_RETENTION_DAYS, 30);
  readonly auditRetentionDays = parsePositiveDays(process.env.AUDIT_RETENTION_DAYS, 90);
  readonly loginRateLimiter = new LoginRateLimiter(5, 15 * 60_000, 15 * 60_000);
  readonly loginLimiter: LoginRateLimiter = this.loginRateLimiter;
  readonly otpAuth = new OtpAuthService({ db: this.db, jwtSecret: this.jwtSecret });
  readonly webPublicDir = PUBLIC_ROOT;
  readonly storage = new S3Client({ region: 'us-east-1', endpoint: required('S3_ENDPOINT'), forcePathStyle: true, credentials: { accessKeyId: required('S3_ACCESS_KEY'), secretAccessKey: required('S3_SECRET_KEY') }, maxAttempts: 2 });
  readonly queue = new Queue<SpeechJobPayload>('speech.evaluate.v1', { connection: redisConnection() });

  invalidateCatalogCache(): void {
    this.baseCatalogCache?.clear();
    this.catalogInFlight?.clear();
    this.projectedEligibleCatalogCache = undefined;
    this.projectedEligibleCatalogInFlight = undefined;
    this.canonicalWordIndexCache = undefined;
    this.canonicalWordIndexInFlight = undefined;
    this.publicAssetExistsCache?.clear();
  }

  private consumeActorQuota(bucket: string, actorUserId: string, maxPerMinute: number): void {
    const limiter = this.loginLimiter ?? this.loginRateLimiter;
    if (limiter && typeof limiter.consumeQuota === 'function') {
      limiter.consumeQuota(bucket, actorUserId, maxPerMinute, 60_000, this.now().getTime());
    }
  }

  private assertChildAssentIfRequired(child: { ageBand: string; assentGrantedAt?: Date | string | null }): void {
    if (child.ageBand === '7-8' && !child.assentGrantedAt) {
      throw new ApiError('CONSENT_REQUIRED', 409, 'CHILD_ASSENT_REQUIRED', 'CHILD_ASSENT_REQUIRED');
    }
  }

  private async appendTombstoneLedger(entry: Record<string, unknown>): Promise<void> {
    const explicitPath = process.env.TOMBSTONE_LEDGER_PATH?.trim();
    const ledgerPath = explicitPath || (process.env.NODE_TEST_CONTEXT ? '' : DEFAULT_LOCAL_TOMBSTONE_LEDGER);
    if (!ledgerPath) return;
    try {
      const resolvedPath = resolve(ledgerPath);
      await mkdir(dirname(resolvedPath), { recursive: true });
      await appendFile(resolvedPath, JSON.stringify(entry) + '\n', { encoding: 'utf8', mode: 0o600 });
    } catch {
      console.error('[tombstone-ledger] Failed to append tombstone ledger entry to disk.');
    }
  }

  async init() {
    if (this.jwtSecret.length < 32) throw new Error('JWT_SECRET must have at least 32 characters');
    await this.db.$connect();
    const headBackoffMs = [300, 500, 800, 1200];
    for (let attempt = 0; attempt <= headBackoffMs.length; attempt++) {
      try {
        await this.storage.send(
          new HeadBucketCommand({ Bucket: this.bucket }),
          { abortSignal: AbortSignal.timeout(10_000) },
        );
        break;
      } catch (error) {
        if (error instanceof Error && 'name' in error && ['NotFound', 'NoSuchBucket'].includes(error.name)) {
          await this.storage.send(
            new CreateBucketCommand({ Bucket: this.bucket }),
            { abortSignal: AbortSignal.timeout(10_000) },
          );
          break;
        }
        if (attempt < headBackoffMs.length) {
          await new Promise(resolveDelay => setTimeout(resolveDelay, headBackoffMs[attempt]));
          continue;
        }
        throw error;
      }
    }
    await this.queue.waitUntilReady();
    await this.getProjectedEligibleCatalogSnapshot().catch(() => null);
  }

  async close() {
    await this.otpAuth.mailService.close().catch(() => undefined);
    await this.queue.close();
    await this.db.$disconnect();
  }

  private scheduleCleanup(transaction: Transaction, objectKey: string) {
    return transaction.cleanupTask.upsert({ where: { objectKey }, create: { objectKey }, update: { completedAt: null, generation: { increment: 1 } } });
  }

  async lockChild(transaction: Transaction, childId: string) {
    if (typeof transaction.$queryRaw === 'function') {
      await transaction.$queryRaw`SELECT id FROM "ChildProfile" WHERE id = ${childId}::uuid FOR UPDATE`;
    }
    const child = await transaction.childProfile.findUnique({ where: { id: childId } });
    if (!child || child.deletedAt) throw new ApiError('NOT_FOUND', 404);
    return child;
  }

  async requireGuardian(transaction: Transaction, childId: string, userId: string) {
    const actor = await transaction.user.findUnique({ where: { id: userId }, select: { id: true, role: true, status: true } });
    if (actor && actor.status === 'LOCKED') throw new ApiError('ACCOUNT_LOCKED', 423);
    if (actor && actor.status === 'PENDING_VERIFICATION') throw new ApiError('EMAIL_VERIFICATION_REQUIRED', 403);
    if (actor && !canRolePerform(actor.role, 'CHILD_READ_OWNED')) throw new ApiError('NOT_FOUND', 404);
    const child = await this.lockChild(transaction, childId);
    if (child.guardianId !== userId) throw new ApiError('NOT_FOUND', 404);
    return child;
  }

  private activeGameVoiceTurns = 0;

  clock(): Date {
    return new Date();
  }

  private now(): Date {
    return typeof this.clock === 'function' ? this.clock() : new Date();
  }

  private isAttemptRetentionExpired(
    attempt: {
      status?: unknown;
      createdAt?: unknown;
      completedAt?: unknown;
    },
    retentionCutoff: Date,
  ): boolean {
    if (typeof attempt.status !== 'string') return false;
    const createdDate =
      attempt.createdAt instanceof Date
        ? attempt.createdAt
        : typeof attempt.createdAt === 'string' && attempt.createdAt
          ? new Date(attempt.createdAt)
          : null;
    if (!createdDate || Number.isNaN(createdDate.getTime())) return false;
    const completedDate =
      attempt.completedAt instanceof Date
        ? attempt.completedAt
        : typeof attempt.completedAt === 'string' && attempt.completedAt
          ? new Date(attempt.completedAt)
          : null;
    return isAttemptExpiredByRetention(
      {
        status: attempt.status,
        createdAt: createdDate,
        completedAt:
          completedDate && !Number.isNaN(completedDate.getTime()) ? completedDate : null,
      },
      retentionCutoff,
    );
  }

  isGameVoiceTurnBusy(): boolean {
    return (this.activeGameVoiceTurns ?? 0) >= 4;
  }

  private async runReadOnlyTx<T>(fn: (transaction: Transaction) => Promise<T>): Promise<T> {
    const runOnce = () =>
      (
        this.db.$transaction as unknown as (
          cb: (tx: Transaction) => Promise<T>,
          opts?: { maxWait?: number; timeout?: number },
        ) => Promise<T>
      )(fn, { maxWait: 10_000, timeout: 15_000 });
    try {
      return await runOnce();
    } catch (error) {
      const prismaCode =
        error && typeof error === 'object' && 'code' in error && typeof (error as { code?: unknown }).code === 'string'
          ? (error as { code: string }).code
          : '';
      if (prismaCode === 'P2028' || prismaCode === 'P2034') {
        await new Promise(resolveDelay => setTimeout(resolveDelay, 40));
        return runOnce();
      }
      throw error;
    }
  }

  async requireViewer(
    transaction: Transaction,
    childId: string,
    userId: string,
    options?: { lockForUpdate?: boolean },
  ) {
    const actor = await transaction.user.findUnique({ where: { id: userId }, select: { id: true, role: true, status: true } });
    if (actor && actor.status === 'LOCKED') throw new ApiError('ACCOUNT_LOCKED', 423);
    if (actor && actor.status === 'PENDING_VERIFICATION') throw new ApiError('EMAIL_VERIFICATION_REQUIRED', 403);
    if (actor && !canRolePerform(actor.role, 'CHILD_READ_OWNED') && !canRolePerform(actor.role, 'CHILD_READ_ASSIGNED')) {
      throw new ApiError('NOT_FOUND', 404);
    }
    const child = options?.lockForUpdate
      ? await this.lockChild(transaction, childId)
      : await transaction.childProfile.findUnique({ where: { id: childId } });
    if (!child || child.deletedAt) throw new ApiError('NOT_FOUND', 404);
    const canOwnChild = !actor || canRolePerform(actor.role, 'CHILD_READ_OWNED');
    if (child.guardianId !== userId || !canOwnChild) {
      const assignment = await transaction.specialistAssignment.findFirst({
        where: {
          childId,
          specialistId: userId,
          active: true,
          specialist: { role: { in: [...SPECIALIST_ROLE_NAMES] } },
        },
      });
      if (!assignment) throw new ApiError('NOT_FOUND', 404);
    }
    if (!child.consentActive) throw new ApiError('CONSENT_REQUIRED', 409);
    return child;
  }

  async verifyAuthenticatedActor(userId: string, expectedTokenVersion?: number): Promise<string> {
    if (typeof this.db?.user?.findUnique === 'function') {
      const u = await this.db.user.findUnique({
        where: { id: userId },
        select: { id: true, status: true, tokenVersion: true, lockedUntil: true },
      });
      if (!u) {
        throw new ApiError('UNAUTHENTICATED', 401, 'Invalid authentication token');
      }
      if (
        u.status === 'LOCKED' ||
        (u.lockedUntil && new Date(u.lockedUntil).getTime() > this.now().getTime())
      ) {
        throw new ApiError('ACCOUNT_LOCKED', 423, 'Tài khoản đang tạm khóa.');
      }
      if (u.status === 'PENDING_VERIFICATION') {
        throw new ApiError('EMAIL_VERIFICATION_REQUIRED', 403, 'Tài khoản chưa hoàn tất xác thực email.');
      }
      const actualTv = u.tokenVersion ?? 0;
      if (expectedTokenVersion !== undefined ? actualTv !== expectedTokenVersion : actualTv > 0) {
        throw new ApiError('UNAUTHENTICATED', 401, 'Token has been revoked');
      }
    }
    return userId;
  }

  async user(userId: string, expectedTokenVersion?: number) {
    const user = await this.db.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        role: true,
        status: true,
        tokenVersion: true,
        email: true,
        emailVerifiedAt: true,
        emailOtpEnabled: true,
        pendingEmail: true,
      },
    });
    const canonicalRole = user ? normalizeRole(user.role) : null;
    if (!user || !canonicalRole) throw new ApiError('UNAUTHENTICATED', 401);
    if (user.status === 'LOCKED') throw new ApiError('ACCOUNT_LOCKED', 423);
    if (user.status === 'PENDING_VERIFICATION') throw new ApiError('EMAIL_VERIFICATION_REQUIRED', 403);
    const actualTv = user.tokenVersion ?? 0;
    if (expectedTokenVersion !== undefined && actualTv !== expectedTokenVersion) {
      throw new ApiError('UNAUTHENTICATED', 401);
    }
    return UserResponse.parse({
      userId: user.id,
      role: canonicalRole,
      maskedEmail: typeof user.email === 'string' && user.email ? maskEmail(user.email) : undefined,
      emailVerifiedAt:
        user.emailVerifiedAt instanceof Date
          ? user.emailVerifiedAt.toISOString()
          : typeof user.emailVerifiedAt === 'string'
            ? user.emailVerifiedAt
            : user.emailVerifiedAt === null
              ? null
              : undefined,
      emailOtpEnabled: typeof user.emailOtpEnabled === 'boolean' ? user.emailOtpEnabled : undefined,
      pendingEmailMasked:
        typeof user.pendingEmail === 'string' && user.pendingEmail
          ? maskEmail(user.pendingEmail)
          : user.pendingEmail === null
            ? null
            : undefined,
    });
  }

  private resolveWebPublicDir(): string {
    return this.webPublicDir ?? PUBLIC_ROOT;
  }

  private normalizeChildDialectMode(raw: unknown): DialectModeType {
    const parsed = DialectMode.safeParse(raw);
    return parsed.success ? parsed.data : 'STANDARD_SCHOOL';
  }

  private sanitizeSouthernAudio(rawAudio: string | null | undefined): string | null {
    if (!rawAudio || !rawAudio.trim()) return null;
    if (!this.hasPublicAsset(rawAudio)) return null;
    return canonicalizePublicAssetPath(rawAudio);
  }

  private sanitizeExerciseStoryBranches(
    rawBranches: unknown,
  ): StoryBranchOptionType[] | undefined {
    return sanitizeOptionalStoryBranches(rawBranches, assetPath =>
      this.hasPublicAsset(assetPath),
    );
  }

  private projectChildExerciseSnapshot(row: {
    id: string;
    title: string;
    targetText: string;
    acceptedAnswers: unknown;
    contentUnit: string;
    interactionMode: string;
    version: number;
    maxAttempts: number;
    modelAudio: string | null;
    promptImage: string | null;
    topic?: string | null;
    syllableCount?: number | null;
    tones?: string[] | null;
    initials?: string[] | null;
    curriculumStage?: string | null;
    phonologicalPair?: string | null;
    minimalPairText?: string | null;
    minimalPairAudio?: string | null;
    minimalPairImage?: string | null;
    southernModelAudio?: string | null;
    storyBranches?: unknown;
    articulatoryCue?: unknown;
    dialoguePrompt?: string | null;
    dialoguePromptAudio?: string | null;
  }): z.infer<typeof Exercise> | null {
    const resolvedStage = inferCurriculumStage({
      contentUnit: row.contentUnit,
      targetText: row.targetText,
      minimalPairText: row.minimalPairText ?? null,
      dialoguePrompt: row.dialoguePrompt ?? null,
      curriculumStage: row.curriculumStage ?? null,
    });
    const resolvedPair =
      row.phonologicalPair && row.phonologicalPair !== 'other'
        ? row.phonologicalPair
        : detectPhonologicalPairGroup(row.targetText);
    const cueObj =
      row.articulatoryCue &&
        typeof row.articulatoryCue === 'object' &&
        !Array.isArray(row.articulatoryCue)
        ? Object.fromEntries(
          Object.entries(row.articulatoryCue as Record<string, unknown>).filter(
            (entry): entry is [string, string] => typeof entry[1] === 'string',
          ),
        )
        : null;
    const validMinimalPairAudio =
      row.minimalPairAudio && this.hasPublicAsset(row.minimalPairAudio)
        ? canonicalizePublicAssetPath(row.minimalPairAudio)
        : null;
    const validMinimalPairImage =
      row.minimalPairImage && this.hasPublicAsset(row.minimalPairImage)
        ? canonicalizePublicAssetPath(row.minimalPairImage)
        : null;
    const validSouthernModelAudio = this.sanitizeSouthernAudio(row.southernModelAudio);
    const validStoryBranches = this.sanitizeExerciseStoryBranches(row.storyBranches);
    return safeParseExerciseSnapshot({
      id: row.id,
      title: row.title,
      targetText: row.targetText,
      acceptedAnswers: row.acceptedAnswers,
      contentUnit: row.contentUnit,
      interactionMode: row.interactionMode,
      version: row.version,
      maxAttempts: row.maxAttempts,
      modelAudio: row.modelAudio,
      promptImage: row.promptImage,
      ...(row.topic ? { topic: row.topic } : {}),
      ...(typeof row.syllableCount === 'number' && row.syllableCount > 0
        ? { syllableCount: row.syllableCount }
        : {}),
      ...(Array.isArray(row.tones) ? { tones: row.tones } : {}),
      ...(Array.isArray(row.initials) ? { initials: row.initials } : {}),
      curriculumStage: resolvedStage,
      phonologicalPair: resolvedPair,
      ...(row.minimalPairText !== undefined ? { minimalPairText: row.minimalPairText } : {}),
      ...(row.minimalPairAudio !== undefined ? { minimalPairAudio: validMinimalPairAudio } : {}),
      ...(row.minimalPairImage !== undefined ? { minimalPairImage: validMinimalPairImage } : {}),
      ...(row.southernModelAudio !== undefined
        ? { southernModelAudio: validSouthernModelAudio }
        : {}),
      ...(validStoryBranches !== undefined ? { storyBranches: validStoryBranches } : {}),
      ...(cueObj ? { articulatoryCue: cueObj } : {}),
      ...(row.dialoguePrompt !== undefined ? { dialoguePrompt: row.dialoguePrompt } : {}),
      ...(row.dialoguePromptAudio !== undefined
        ? { dialoguePromptAudio: row.dialoguePromptAudio }
        : {}),
    });
  }

  hasPublicAsset(assetPath: string | null | undefined): boolean {
    const trimmed = assetPath?.trim();
    if (!trimmed) return true;
    if (LOOPBACK_SMOKE_AUDIO_RE.test(trimmed)) return true;
    const normalized = canonicalizePublicAssetPath(trimmed);
    if (
      !normalized ||
      normalized === '/model-cat.wav' ||
      normalized.startsWith('/illustrations/topics/')
    ) {
      return false;
    }
    const rootResolved = resolve(this.resolveWebPublicDir());
    const fullPath = resolve(rootResolved, '.' + normalized);
    if (!fullPath.startsWith(rootResolved + sep)) return false;
    const cache = (this.publicAssetExistsCache ??= new Map());
    const now = Date.now();
    const cached = cache.get(fullPath);
    if (cached && cached.expiresAt > now) return cached.exists;
    const exists = existsSync(fullPath);
    if (cache.size >= 16384) {
      const oldestKey = cache.keys().next().value;
      if (oldestKey !== undefined) cache.delete(oldestKey);
    }
    cache.set(fullPath, { exists, expiresAt: now + 60_000 });
    return exists;
  }

  private isChildEligibleExercise(
    row: {
      approved: boolean;
      enabled: boolean;
      ageBands: string[];
      interactionMode: string;
      modelAudio: string | null;
      promptImage: string | null;
      targetText?: string;
      status?: string | null;
      approvalTier?: string | null;
      mediaSource?: string | null;
    },
    ageBand: string,
    mode?: string,
  ): boolean {
    if (
      !isExerciseAvailable(
        {
          ...row,
          interactionMode: row.interactionMode as 'PICTURE_NAMING' | 'LISTEN_REPEAT' | 'CHOICE_SPEAK',
        },
        ageBand,
        mode,
      )
    ) {
      return false;
    }
    if (row.interactionMode === 'PICTURE_NAMING' || row.interactionMode === 'CHOICE_SPEAK') {
      if (!row.promptImage?.trim() || !this.hasPublicAsset(row.promptImage)) return false;
      if (row.modelAudio?.trim() && !this.hasPublicAsset(row.modelAudio)) return false;
    } else if (row.interactionMode === 'LISTEN_REPEAT') {
      if (!row.modelAudio?.trim() || !this.hasPublicAsset(row.modelAudio)) return false;
      if (row.promptImage?.trim() && !this.hasPublicAsset(row.promptImage)) return false;
    }
    return true;
  }

  async requireAdmin(transaction: Transaction, userId: string) {
    const admin = await transaction.user.findUnique({ where: { id: userId }, select: { id: true, role: true, status: true } });
    if (!admin) throw new ApiError('NOT_FOUND', 404);
    if (admin.status === 'LOCKED') throw new ApiError('ACCOUNT_LOCKED', 423);
    if (!canRolePerform(admin.role, 'CONTENT_APPROVE') && admin.role !== 'ADMIN') throw new ApiError('NOT_FOUND', 404);
    return admin;
  }

  async requireContentEditorOrAdmin(transaction: Transaction, userId: string) {
    const editor = await transaction.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, role: true, status: true },
    });
    if (!editor) throw new ApiError('NOT_FOUND', 404);
    if (editor.status === 'LOCKED') throw new ApiError('ACCOUNT_LOCKED', 423);
    if (!canRolePerform(editor.role, 'CONTENT_EDIT') && editor.role !== 'ADMIN') throw new ApiError('NOT_FOUND', 404);
    return editor;
  }

  private formatAdminExercise(row: {
    id: string;
    title: string;
    targetText: string;
    acceptedAnswers: Prisma.JsonValue;
    contentUnit: string;
    interactionMode: string;
    version: number;
    maxAttempts: number;
    modelAudio: string | null;
    promptImage: string | null;
    ageBands: string[];
    status: string;
    approved: boolean;
    enabled: boolean;
    mediaLicense: string | null;
    mediaSource: string | null;
    mediaMimeType: string | null;
    approvedById: string | null;
    approvedAt: Date | null;
    topic?: string | null;
    curriculumStage?: string | null;
    phonologicalPair?: string | null;
    minimalPairText?: string | null;
    minimalPairAudio?: string | null;
    minimalPairImage?: string | null;
    southernModelAudio?: string | null;
    storyBranches?: Prisma.JsonValue | null;
    articulatoryCue?: Prisma.JsonValue | null;
    dialoguePrompt?: string | null;
    dialoguePromptAudio?: string | null;
    syllableCount?: number | null;
    tones?: string[] | null;
    initials?: string[] | null;
  }) {
    const normalizedAccepted =
      Array.isArray(row.acceptedAnswers) && row.acceptedAnswers.some(a => typeof a === 'string' && a.trim().length > 0)
        ? row.acceptedAnswers.filter((a): a is string => typeof a === 'string' && a.trim().length > 0)
        : [row.targetText];
    const cueRecord =
      row.articulatoryCue && typeof row.articulatoryCue === 'object' && !Array.isArray(row.articulatoryCue)
        ? Object.fromEntries(
          Object.entries(row.articulatoryCue as Record<string, unknown>).filter(
            (entry): entry is [string, string] => typeof entry[1] === 'string',
          ),
        )
        : null;
    const validMinimalPairAudio =
      row.minimalPairAudio && this.hasPublicAsset(row.minimalPairAudio)
        ? canonicalizePublicAssetPath(row.minimalPairAudio)
        : null;
    const validMinimalPairImage =
      row.minimalPairImage && this.hasPublicAsset(row.minimalPairImage)
        ? canonicalizePublicAssetPath(row.minimalPairImage)
        : null;
    const validSouthernModelAudio = this.sanitizeSouthernAudio(row.southernModelAudio);
    const validStoryBranches = this.sanitizeExerciseStoryBranches(row.storyBranches);
    return AdminExerciseResponse.parse({
      id: row.id,
      title: row.title,
      targetText: row.targetText,
      acceptedAnswers: normalizedAccepted,
      contentUnit: row.contentUnit,
      interactionMode: row.interactionMode,
      version: row.version,
      maxAttempts: row.maxAttempts,
      modelAudio: row.modelAudio,
      promptImage: row.promptImage,
      ...(row.topic ? { topic: row.topic } : {}),
      ...(row.curriculumStage ? { curriculumStage: row.curriculumStage } : {}),
      ...(row.phonologicalPair ? { phonologicalPair: row.phonologicalPair } : {}),
      ...(row.minimalPairText !== undefined ? { minimalPairText: row.minimalPairText } : {}),
      ...(row.minimalPairAudio !== undefined ? { minimalPairAudio: validMinimalPairAudio } : {}),
      ...(row.minimalPairImage !== undefined ? { minimalPairImage: validMinimalPairImage } : {}),
      ...(row.southernModelAudio !== undefined
        ? { southernModelAudio: validSouthernModelAudio }
        : {}),
      ...(validStoryBranches !== undefined ? { storyBranches: validStoryBranches } : {}),
      ...(cueRecord !== null ? { articulatoryCue: cueRecord } : {}),
      ...(row.dialoguePrompt !== undefined ? { dialoguePrompt: row.dialoguePrompt } : {}),
      ...(row.dialoguePromptAudio !== undefined ? { dialoguePromptAudio: row.dialoguePromptAudio } : {}),
      ...(typeof row.syllableCount === 'number' && row.syllableCount > 0 ? { syllableCount: row.syllableCount } : {}),
      ...(Array.isArray(row.tones) ? { tones: row.tones } : {}),
      ...(Array.isArray(row.initials) ? { initials: row.initials } : {}),
      ageBands: row.ageBands,
      status: row.status,
      approved: row.approved,
      enabled: row.enabled,
      mediaLicense: row.mediaLicense,
      mediaSource: row.mediaSource,
      mediaMimeType: row.mediaMimeType,
      approvedById: row.approvedById,
      approvedAt: row.approvedAt ? row.approvedAt.toISOString() : null
    });
  }

  async adminExercises(userId: string) {
    return this.runReadOnlyTx(async transaction => {
      await this.requireContentEditorOrAdmin(transaction, userId);
      const baseNotSynthetic = { NOT: { title: { startsWith: 'Synthetic plan fixture' } } };
      const [priorityRows, ...stageBuckets] = await Promise.all([
        transaction.exercise.findMany({
          where: {
            ...baseNotSynthetic,
            OR: [
              { slug: null },
              { status: { not: 'APPROVED' } },
              { approvalTier: 'REVIEWED' },
            ],
          },
          orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }],
          take: 80,
        }),
        ...CURRICULUM_STAGES.map(stage =>
          transaction.exercise.findMany({
            where: {
              ...baseNotSynthetic,
              curriculumStage: stage,
            },
            orderBy: [
              { slug: { sort: 'asc', nulls: 'first' } },
              { updatedAt: 'desc' },
              { createdAt: 'desc' },
              { id: 'asc' },
            ],
            take: 36,
          }),
        ),
      ]);
      const seenIds = new Set<string>();
      const merged: typeof priorityRows = [];
      const pushUnique = (row: (typeof priorityRows)[number]) => {
        if (!row || seenIds.has(row.id) || merged.length >= 220) return;
        if (typeof row.title === 'string' && row.title.startsWith('Synthetic plan fixture')) return;
        seenIds.add(row.id);
        merged.push(row);
      };
      for (const row of priorityRows) {
        pushUnique(row);
      }
      const maxBucketLen = stageBuckets.reduce((acc, b) => Math.max(acc, b.length), 0);
      for (let i = 0; i < maxBucketLen && merged.length < 220; i++) {
        for (const bucket of stageBuckets) {
          if (i < bucket.length) {
            pushUnique(bucket[i]!);
          }
        }
      }
      return merged.map(row => this.formatAdminExercise(row));
    });
  }

  async saveAdminExercise(userId: string, rawInput: unknown, exerciseId?: string) {
    const input = AdminExerciseInput.parse(rawInput);
    const mediaCheck = await validateExerciseMedia(
      input.interactionMode,
      input.modelAudio,
      input.promptImage,
      this.resolveWebPublicDir(),
    );
    const analysis = analyzeVietnameseText(input.targetText);
    const resolvedStage = inferCurriculumStage({
      contentUnit: input.contentUnit,
      targetText: input.targetText,
      minimalPairText: input.minimalPairText ?? null,
      dialoguePrompt: input.dialoguePrompt ?? null,
      curriculumStage: input.curriculumStage ?? null,
    });
    const resolvedPair = input.phonologicalPair?.trim() || detectPhonologicalPairGroup(input.targetText);
    const extraMeta = {
      ...(input.topic ? { topic: input.topic } : {}),
      curriculumStage: resolvedStage,
      phonologicalPair: resolvedPair,
      ...(input.minimalPairText !== undefined ? { minimalPairText: input.minimalPairText } : {}),
      ...(input.articulatoryCue !== undefined
        ? {
          articulatoryCue:
            input.articulatoryCue === null
              ? Prisma.DbNull
              : (input.articulatoryCue as Prisma.InputJsonValue),
        }
        : {}),
      ...(input.dialoguePrompt !== undefined ? { dialoguePrompt: input.dialoguePrompt } : {}),
      ...(input.dialoguePromptAudio !== undefined ? { dialoguePromptAudio: input.dialoguePromptAudio } : {}),
      ...(analysis.valid
        ? {
          syllableCount: analysis.syllableCount,
          tones: analysis.tones,
          initials: analysis.initials,
          rhymes: analysis.rhymes,
        }
        : {}),
    };
    return this.db.$transaction(async transaction => {
      const editor = await this.requireContentEditorOrAdmin(transaction, userId);
      if (exerciseId) {
        if (typeof (transaction as { $queryRaw?: unknown }).$queryRaw === 'function') {
          await transaction.$queryRaw`SELECT id FROM "Exercise" WHERE id = ${exerciseId}::uuid FOR UPDATE`;
        }
        const existing = await transaction.exercise.findUnique({ where: { id: exerciseId } });
        if (!existing) throw new ApiError('NOT_FOUND', 404);
        const nextVersion = existing.approved ? existing.version + 1 : existing.version;
        const updated = await transaction.exercise.update({
          where: { id: exerciseId },
          data: {
            title: input.title,
            targetText: input.targetText,
            acceptedAnswers: input.acceptedAnswers,
            contentUnit: input.contentUnit,
            interactionMode: input.interactionMode,
            maxAttempts: input.maxAttempts,
            ageBands: input.ageBands,
            promptImage: input.promptImage,
            modelAudio: input.modelAudio,
            mediaLicense: input.mediaLicense,
            mediaSource: input.mediaSource,
            mediaMimeType: mediaCheck.mediaMimeType,
            ...extraMeta,
            version: nextVersion,
            status: 'DRAFT',
            approvalTier: 'DRAFT',
            approved: false,
            enabled: false,
            approvedById: null,
            approvedAt: null,
            updatedAt: new Date()
          }
        });
        this.invalidateCatalogCache();
        return this.formatAdminExercise(updated);
      }
      const created = await transaction.exercise.create({
        data: {
          title: input.title,
          targetText: input.targetText,
          acceptedAnswers: input.acceptedAnswers,
          contentUnit: input.contentUnit,
          interactionMode: input.interactionMode,
          maxAttempts: input.maxAttempts,
          ageBands: input.ageBands,
          promptImage: input.promptImage,
          modelAudio: input.modelAudio,
          mediaLicense: input.mediaLicense,
          mediaSource: input.mediaSource,
          mediaMimeType: mediaCheck.mediaMimeType,
          ...extraMeta,
          version: 1,
          status: 'DRAFT',
          approvalTier: 'DRAFT',
          approved: false,
          enabled: false
        }
      });
      this.invalidateCatalogCache();
      return this.formatAdminExercise(created);
    });
  }

  async setAdminExerciseStatus(userId: string, exerciseId: string, rawInput: unknown) {
    const input = AdminExerciseStatusInput.parse(rawInput);
    return this.db.$transaction(async transaction => {
      const approved = input.status === 'APPROVED';
      if (approved) {
        await this.requireAdmin(transaction, userId);
      } else {
        const actor = await transaction.user.findUnique({
          where: { id: userId },
          select: { id: true, email: true, role: true, status: true },
        });
        if (!actor) throw new ApiError('NOT_FOUND', 404);
        if (actor.status === 'LOCKED') throw new ApiError('ACCOUNT_LOCKED', 423);
        if (!canRolePerform(actor.role, 'CONTENT_APPROVE') && !canRolePerform(actor.role, 'CONTENT_EDIT') && actor.role !== 'ADMIN') {
          throw new ApiError('NOT_FOUND', 404);
        }
      }
      if (typeof (transaction as { $queryRaw?: unknown }).$queryRaw === 'function') {
        await transaction.$queryRaw`SELECT id FROM "Exercise" WHERE id = ${exerciseId}::uuid FOR UPDATE`;
      }
      const existing = await transaction.exercise.findUnique({ where: { id: exerciseId } });
      if (!existing) throw new ApiError('NOT_FOUND', 404);
      let mediaMimeType = existing.mediaMimeType;
      const enabled = input.status === 'APPROVED';
      if (approved) {
        const mediaCheck = await validateContentReviewApproval(
          {
            interactionMode: existing.interactionMode,
            targetText: existing.targetText,
            modelAudio: existing.modelAudio,
            promptImage: existing.promptImage,
            mediaSource: existing.mediaSource ?? null,
            mediaLicense: existing.mediaLicense ?? null,
          },
          this.resolveWebPublicDir(),
        );
        mediaMimeType = mediaCheck.mediaMimeType;
      }
      const now = new Date();
      const nextApprovalTier = approved
        ? 'REVIEWED'
        : input.status === 'DRAFT'
          ? 'DRAFT'
          : existing.approvalTier === 'REVIEWED' || existing.approvalTier === 'SAMPLED'
            ? 'DRAFT'
            : existing.approvalTier;
      const updated = await transaction.exercise.update({
        where: { id: exerciseId },
        data: {
          status: input.status,
          approvalTier: nextApprovalTier,
          approved,
          enabled,
          mediaMimeType,
          approvedById: approved ? userId : null,
          approvedAt: approved ? now : null,
          ...(approved ? { reviewedById: userId, reviewedAt: now } : {}),
          updatedAt: now
        }
      });
      if (typeof (transaction as { systemAuditEvent?: { create?: unknown } }).systemAuditEvent?.create === 'function') {
        await transaction.systemAuditEvent.create({
          data: {
            actorId: userId,
            action: 'EXERCISE_STATUS_' + input.status,
            targetType: 'Exercise',
            targetId: exerciseId,
          },
        });
      }
      this.invalidateCatalogCache();
      return this.formatAdminExercise(updated);
    });
  }

  async children(userId: string) {
    const actor = await this.user(userId);
    const canReadOwned = canRolePerform(actor.role, 'CHILD_READ_OWNED');
    const canReadAssigned = canRolePerform(actor.role, 'CHILD_READ_ASSIGNED');
    if (!canReadOwned && !canReadAssigned) {
      throw new ApiError('FORBIDDEN', 403);
    }
    const orClauses: Prisma.ChildProfileWhereInput[] = [];
    if (canReadOwned) {
      orClauses.push({ guardianId: userId });
    }
    if (canReadAssigned) {
      orClauses.push({
        consentActive: true,
        assignments: {
          some: {
            specialistId: userId,
            active: true,
            specialist: { role: { in: [...SPECIALIST_ROLE_NAMES] } },
          },
        },
      });
    }
    return this.db.childProfile.findMany({
      where: {
        deletedAt: null,
        OR: orClauses,
      },
      select: {
        id: true,
        nickname: true,
        ageBand: true,
        consentActive: true,
        dataEpoch: true,
        assentGrantedAt: true,
        currentStage: true,
        focusPhonemePairs: true,
        dialectMode: true,
        learnerProfile: true,
        dailyGoalMinutes: true,
        streakDays: true,
        streakFreezes: true,
        lastStreakDate: true,
        guardianNotes: true,
      },
      orderBy: { createdAt: 'asc' },
    }).then(rows =>
      rows.map(row => {
        const r = row as Record<string, unknown>;
        const rawAssent = r.assentGrantedAt as Date | string | null | undefined;
        return {
          id: row.id,
          nickname: row.nickname,
          ageBand: row.ageBand,
          consentActive: row.consentActive,
          dataEpoch: row.dataEpoch,
          ...(rawAssent !== undefined
            ? {
              assentGrantedAt:
                rawAssent instanceof Date ? rawAssent.toISOString() : (rawAssent ?? null),
            }
            : {}),
          ...(row.currentStage !== undefined ? { currentStage: row.currentStage } : {}),
          ...(row.focusPhonemePairs !== undefined
            ? { focusPhonemePairs: row.focusPhonemePairs }
            : {}),
          dialectMode: this.normalizeChildDialectMode(r.dialectMode),
          learnerProfile: normalizeLearnerProfile(r.learnerProfile),
          dailyGoalMinutes: normalizeDailyGoalMinutes(r.dailyGoalMinutes),
          ...(typeof r.streakDays === 'number' ? { streakDays: r.streakDays } : {}),
          ...(typeof r.streakFreezes === 'number' ? { streakFreezes: r.streakFreezes } : {}),
          ...(r.lastStreakDate !== undefined
            ? { lastStreakDate: formatUtcDayDate(r.lastStreakDate as Date | string | null) }
            : {}),
          ...(row.guardianNotes !== undefined ? { guardianNotes: row.guardianNotes } : {}),
        };
      }),
    );
  }

  async assignments(childId: string, userId: string, change?: { specialistId: string; active: boolean }) {
    return this.db.$transaction(async transaction => {
      const child = await this.requireGuardian(transaction, childId, userId);
      if (!child.consentActive) throw new ApiError('CONSENT_REQUIRED', 409);
      if (change) {
        const actor = await transaction.user.findUnique({ where: { id: userId }, select: { role: true, email: true } });
        if (!actor || actor.role !== 'PARENT') throw new ApiError('FORBIDDEN', 403);
        const specialist = await transaction.user.findFirst({
          where: { id: change.specialistId, role: { in: [...SPECIALIST_ROLE_NAMES] } },
        });
        if (!specialist) throw new ApiError('NOT_FOUND', 404);
        return transaction.specialistAssignment.upsert({ where: { childId_specialistId: { childId, specialistId: change.specialistId } }, create: { childId, ...change }, update: { active: change.active }, select: { specialistId: true, active: true } });
      }
      return transaction.specialistAssignment.findMany({ where: { childId }, select: { specialistId: true, active: true }, orderBy: { id: 'asc' } });
    });
  }

  async register(email: string, password: string) {
    try {
      const user = await this.db.user.create({ data: { email: email.toLowerCase(), passwordHash: hashPassword(password) } });
      await this.db.systemAuditEvent.create({ data: { actorId: user.id, action: 'USER_REGISTERED', targetType: 'User', targetId: user.id } });
      return { userId: user.id, accessToken: issueToken(user.id, this.jwtSecret, { role: user.role, tokenVersion: user.tokenVersion }) };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') throw new ApiError('ACCOUNT_EXISTS', 409);
      throw error;
    }
  }

  private async runAuthTx<T>(fn: (tx: PrismaClient | Transaction) => Promise<T>): Promise<T> {
    if (typeof (this.db as { $transaction?: unknown })?.$transaction === 'function') {
      return this.db.$transaction(tx => fn(tx));
    }
    return fn(this.db);
  }

  private async incrementUserFailedLoginInTx(
    tx: PrismaClient | Transaction,
    user: { id: string; failedLoginCount?: number | null; lockedUntil?: Date | string | null },
    now: Date,
  ): Promise<boolean> {
    const prevLockedUntil = user.lockedUntil ? new Date(user.lockedUntil) : null;
    const baseFailures =
      prevLockedUntil && prevLockedUntil.getTime() <= now.getTime()
        ? 0
        : typeof user.failedLoginCount === 'number'
          ? user.failedLoginCount
          : 0;
    const nextFailures = baseFailures + 1;
    const shouldLock = nextFailures >= 5;
    const nextLockedUntil = shouldLock ? new Date(now.getTime() + 15 * 60_000) : null;
    if (typeof (tx as { user?: { update?: unknown } }).user?.update === 'function') {
      await tx.user.update({
        where: { id: user.id },
        data: {
          failedLoginCount: nextFailures,
          lockedUntil: nextLockedUntil,
        },
      });
    }
    if (
      shouldLock &&
      typeof (tx as { systemAuditEvent?: { create?: unknown } }).systemAuditEvent?.create ===
        'function'
    ) {
      await tx.systemAuditEvent.create({
        data: {
          actorId: user.id,
          action: 'ACCOUNT_TEMP_LOCKED',
          targetType: 'User',
          targetId: user.id,
          createdAt: now,
        },
      });
    }
    return shouldLock;
  }

  async login(email: string, password: string, ip = '127.0.0.1') {
    const normalizedEmail = email.trim().toLowerCase();
    const now = this.now();
    this.loginRateLimiter?.check(normalizedEmail, ip, now.getTime());

    const outcome = await this.runAuthTx(async tx => {
      if (typeof (tx as { $queryRaw?: unknown }).$queryRaw === 'function') {
        await tx.$queryRaw`SELECT id FROM "User" WHERE email = ${normalizedEmail} FOR UPDATE`.catch(
          () => undefined,
        );
      }
      const user = await tx.user.findUnique({ where: { email: normalizedEmail } });
      const fallbackDummyHash =
        this.dummyPasswordHash ?? hashPassword('dummy-password-not-for-any-user');

      if (user) {
        const lockedUntilDate = user.lockedUntil ? new Date(user.lockedUntil) : null;
        if (
          user.status === 'LOCKED' ||
          (lockedUntilDate && lockedUntilDate.getTime() > now.getTime())
        ) {
          verifyPassword(password, fallbackDummyHash);
          return { ok: false as const, error: new ApiError('ACCOUNT_LOCKED', 423) };
        }
      }

      const stored = user?.passwordHash ?? fallbackDummyHash;
      if (!verifyPassword(password, stored) || !user) {
        this.loginRateLimiter?.recordFailure(normalizedEmail, ip, now.getTime());
        if (user) {
          const lockedNow = await this.incrementUserFailedLoginInTx(tx, user, now);
          if (lockedNow) {
            return { ok: false as const, error: new ApiError('ACCOUNT_LOCKED', 423) };
          }
        }
        return { ok: false as const, error: new ApiError('INVALID_CREDENTIALS', 401) };
      }

      if (user.status === 'PENDING_VERIFICATION') {
        return {
          ok: false as const,
          error: new ApiError(
            'EMAIL_VERIFICATION_REQUIRED',
            403,
            'Tài khoản chưa hoàn tất xác thực email.',
          ),
        };
      }
      if (user.emailOtpEnabled === true || normalizeRole(user.role) === 'ADMIN') {
        return {
          ok: false as const,
          error: new ApiError(
            'OTP_REQUIRED',
            403,
            'Tài khoản này bắt buộc đăng nhập qua mã OTP email.',
          ),
        };
      }
      if (user.totpEnabled === true) {
        return {
          ok: false as const,
          error: new ApiError('TOTP_REQUIRED', 401, 'Tài khoản này bắt buộc xác thực 2 lớp TOTP.'),
        };
      }

      this.loginRateLimiter?.recordSuccess(normalizedEmail, ip);
      if (typeof (tx as { user?: { update?: unknown } }).user?.update === 'function') {
        await tx.user.update({
          where: { id: user.id },
          data: {
            lastLoginAt: now,
            failedLoginCount: 0,
            lockedUntil: null,
          },
        });
      }
      return {
        ok: true as const,
        response: {
          userId: user.id,
          accessToken: issueToken(user.id, this.jwtSecret, {
            role: user.role,
            tokenVersion: user.tokenVersion,
          }),
        },
      };
    });

    if (!outcome.ok) {
      throw outcome.error;
    }
    return outcome.response;
  }

  async createChild(
    userId: string,
    nickname: string,
    ageBand: string,
    extra?: {
      currentStage?: string;
      focusPhonemePairs?: string[];
      dialectMode?: DialectModeType | string;
      learnerProfile?: LearnerProfileType | string;
      dailyGoalMinutes?: number;
    },
  ) {
    const runCreate = async (
      tx: Pick<Transaction, 'user' | 'childProfile'> & { $queryRaw?: Transaction['$queryRaw'] },
    ) => {
      if (typeof tx.$queryRaw === 'function') {
        await tx.$queryRaw`SELECT id, status FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
      }
      const actor = await tx.user.findUnique({
        where: { id: userId },
        select: { id: true, role: true, status: true, email: true },
      });
      const canonicalRole = actor ? normalizeRole(actor.role) : null;
      if (!actor || !canonicalRole) {
        throw new ApiError('UNAUTHENTICATED', 401);
      }
      if (actor.status === 'LOCKED') {
        throw new ApiError('ACCOUNT_LOCKED', 423);
      }
      if (actor.status === 'PENDING_VERIFICATION') {
        throw new ApiError('EMAIL_VERIFICATION_REQUIRED', 403);
      }
      if (actor.status !== undefined && actor.status !== 'ACTIVE') {
        throw new ApiError('FORBIDDEN', 403);
      }
      if (!canRolePerform(canonicalRole, 'CHILD_WRITE_OWNED')) {
        throw new ApiError('NOT_FOUND', 404);
      }
      if (canonicalRole !== 'PARENT') {
        throw new ApiError('FORBIDDEN', 403);
      }
      const parsedDialect = DialectMode.safeParse(extra?.dialectMode);
      const parsedLearnerProfile = LearnerProfile.safeParse(extra?.learnerProfile);
      const parsedDailyGoal =
        typeof extra?.dailyGoalMinutes === 'number'
          ? normalizeDailyGoalMinutes(extra.dailyGoalMinutes)
          : undefined;
      const created = await tx.childProfile.create({
        data: {
          guardianId: userId,
          nickname,
          ageBand,
          ...(extra?.currentStage ? { currentStage: extra.currentStage } : {}),
          ...(extra?.focusPhonemePairs ? { focusPhonemePairs: extra.focusPhonemePairs } : {}),
          ...(parsedDialect.success ? { dialectMode: parsedDialect.data } : {}),
          ...(parsedLearnerProfile.success ? { learnerProfile: parsedLearnerProfile.data } : {}),
          ...(parsedDailyGoal !== undefined ? { dailyGoalMinutes: parsedDailyGoal } : {}),
        },
        select: {
          id: true,
          nickname: true,
          ageBand: true,
          consentActive: true,
          dataEpoch: true,
          assentGrantedAt: true,
          currentStage: true,
          focusPhonemePairs: true,
          dialectMode: true,
          learnerProfile: true,
          dailyGoalMinutes: true,
          streakDays: true,
          streakFreezes: true,
          lastStreakDate: true,
        },
      });
      const cRec = created as Record<string, unknown>;
      const rawAssent = (created as { assentGrantedAt?: Date | string | null }).assentGrantedAt;
      const dialectMode = this.normalizeChildDialectMode(
        cRec.dialectMode ?? extra?.dialectMode,
      );
      return {
        id: created.id,
        nickname: created.nickname,
        ageBand: created.ageBand,
        consentActive: created.consentActive,
        dataEpoch: created.dataEpoch,
        ...(rawAssent !== undefined
          ? {
            assentGrantedAt:
              rawAssent instanceof Date ? rawAssent.toISOString() : (rawAssent ?? null),
          }
          : {}),
        ...(created.currentStage !== undefined ? { currentStage: created.currentStage } : {}),
        ...(created.focusPhonemePairs !== undefined
          ? { focusPhonemePairs: created.focusPhonemePairs }
          : {}),
        dialectMode,
        learnerProfile: normalizeLearnerProfile(cRec.learnerProfile ?? extra?.learnerProfile),
        dailyGoalMinutes: normalizeDailyGoalMinutes(cRec.dailyGoalMinutes ?? parsedDailyGoal),
        ...(typeof cRec.streakDays === 'number' ? { streakDays: cRec.streakDays } : {}),
        ...(typeof cRec.streakFreezes === 'number' ? { streakFreezes: cRec.streakFreezes } : {}),
        ...(cRec.lastStreakDate !== undefined
          ? { lastStreakDate: formatUtcDayDate(cRec.lastStreakDate as Date | string | null) }
          : {}),
      };
    };
    if (typeof this.db.$transaction === 'function') {
      return this.db.$transaction(transaction => runCreate(transaction));
    }
    return runCreate(this.db);
  }

  async updateOwnedChildProfile(childId: string, userId: string, rawInput: unknown) {
    const input = UpdateChildProfileInput.parse(rawInput);
    return this.db.$transaction(async transaction => {
      await this.requireGuardian(transaction, childId, userId);
      const actor = await transaction.user.findUnique({ where: { id: userId }, select: { role: true } });
      if (actor && !canRolePerform(actor.role, 'CHILD_WRITE_OWNED')) {
        throw new ApiError('FORBIDDEN', 403);
      }
      const updated = await transaction.childProfile.update({
        where: { id: childId },
        data: {
          ...(input.nickname !== undefined ? { nickname: input.nickname } : {}),
          ...(input.ageBand !== undefined ? { ageBand: input.ageBand } : {}),
          ...(input.currentStage !== undefined ? { currentStage: input.currentStage } : {}),
          ...(input.focusPhonemePairs !== undefined ? { focusPhonemePairs: input.focusPhonemePairs } : {}),
          ...(input.dialectMode !== undefined ? { dialectMode: input.dialectMode } : {}),
          ...(input.learnerProfile !== undefined ? { learnerProfile: input.learnerProfile } : {}),
          ...(input.dailyGoalMinutes !== undefined ? { dailyGoalMinutes: input.dailyGoalMinutes } : {}),
          ...(input.guardianNotes !== undefined ? { guardianNotes: input.guardianNotes } : {}),
        },
      });
      const uRec = updated as Record<string, unknown>;
      return {
        id: updated.id,
        nickname: updated.nickname,
        ageBand: updated.ageBand,
        consentActive: updated.consentActive,
        dataEpoch: updated.dataEpoch,
        assentGrantedAt: updated.assentGrantedAt ? updated.assentGrantedAt.toISOString() : null,
        currentStage: updated.currentStage,
        focusPhonemePairs: updated.focusPhonemePairs,
        dialectMode: this.normalizeChildDialectMode(
          uRec.dialectMode ?? input.dialectMode,
        ),
        learnerProfile: normalizeLearnerProfile(uRec.learnerProfile ?? input.learnerProfile),
        dailyGoalMinutes: normalizeDailyGoalMinutes(uRec.dailyGoalMinutes ?? input.dailyGoalMinutes),
        ...(typeof uRec.streakDays === 'number' ? { streakDays: uRec.streakDays } : {}),
        ...(typeof uRec.streakFreezes === 'number' ? { streakFreezes: uRec.streakFreezes } : {}),
        ...(uRec.lastStreakDate !== undefined
          ? { lastStreakDate: formatUtcDayDate(uRec.lastStreakDate as Date | string | null) }
          : {}),
        guardianNotes: updated.guardianNotes,
      };
    });
  }

  async consent(childId: string, userId: string, granted: boolean, version: string, deleted = false) {
    const txRes = await this.db.$transaction(async transaction => {
      const child = await this.requireGuardian(transaction, childId, userId);
      if (deleted || !granted) {
        const actor = await transaction.user.findUnique({
          where: { id: userId },
          select: { role: true, email: true },
        });
        if (deleted && actor && !canRolePerform(actor.role, 'CHILD_DELETE_OWNED')) {
          throw new ApiError('FORBIDDEN', 403);
        }
      }
      if (child.consentActive === granted && !deleted) return { dataEpoch: child.dataEpoch, consentActive: granted, recordedTombstone: false };
      const epoch = child.dataEpoch + 1;
      const now = new Date();
      await transaction.childProfile.update({
        where: { id: childId },
        data: {
          consentActive: granted,
          dataEpoch: epoch,
          ...(!granted || deleted
            ? {
                assentGrantedAt: null,
                streakDays: 0,
                streakFreezes: 1,
                lastStreakDate: null,
              }
            : {}),
          ...(deleted ? { deletedAt: now, nickname: 'deleted', ageBand: 'removed' } : {}),
        },
      });
      await transaction.consentEvent.create({ data: { childId, actorId: userId, granted, version, dataEpoch: epoch } });
      if (!granted) {
        await transaction.specialistAssignment.updateMany({ where: { childId }, data: { active: false } });
        if (typeof (transaction as { invitation?: { updateMany?: unknown } }).invitation?.updateMany === 'function') {
          await transaction.invitation.updateMany({
            where: { childId, revokedAt: null },
            data: { revokedAt: now, email: null },
          });
          await transaction.invitation.updateMany({
            where: { childId, email: { not: null } },
            data: { email: null },
          });
        }
        await transaction.reviewRevision.deleteMany({ where: { attempt: { childId } } });
        await transaction.practicePlanRevision.deleteMany({ where: { childId } });
        await transaction.practiceSchedule.deleteMany({ where: { childId } });
        await transaction.stickerUnlock.deleteMany({ where: { childId } });
        await transaction.gameSession.deleteMany({ where: { childId } });
        if (typeof (transaction as { dailyProgress?: { deleteMany?: unknown } }).dailyProgress?.deleteMany === 'function') {
          await transaction.dailyProgress.deleteMany({ where: { childId } });
        }
        if (typeof (transaction as { reviewItem?: { deleteMany?: unknown } }).reviewItem?.deleteMany === 'function') {
          await transaction.reviewItem.deleteMany({ where: { childId } });
        }
        clearChildDailyPathCaches(childId);
        if (deleted && typeof (transaction as { auditEvent?: { deleteMany?: unknown } }).auditEvent?.deleteMany === 'function') {
          await transaction.auditEvent.deleteMany({ where: { childId } });
        }
        const attempts = await transaction.practiceAttempt.findMany({ where: { childId }, select: { objectKey: true } });
        for (const attempt of attempts) if (attempt.objectKey) await this.scheduleCleanup(transaction, attempt.objectKey);
        await transaction.practiceAttempt.updateMany({
          where: { childId },
          data: {
            status: 'CANCELLED',
            errorCode: 'CONSENT_REVOKED',
            objectKey: null,
            checksum: null,
            byteSize: null,
            mimeType: null,
            evaluation: Prisma.DbNull,
            speech: Prisma.DbNull,
            leaseToken: null,
            leaseUntil: null,
            uploadToken: null,
            uploadLeaseUntil: null,
            completedAt: now,
          },
        });
        await transaction.practiceSession.updateMany({ where: { childId, state: 'ACTIVE' }, data: { state: 'CANCELLED', completedAt: now } });
      }
      return {
        dataEpoch: epoch,
        consentActive: granted,
        cleanup: granted ? 'NOT_REQUIRED' : 'PENDING_VERIFICATION',
        recordedTombstone: !granted || deleted,
        deletedAtIso: deleted ? now.toISOString() : null,
      };
    });
    if (txRes.recordedTombstone) {
      await this.appendTombstoneLedger({
        kind: deleted ? 'CHILD_DELETED' : 'CONSENT_REVOKED',
        childId,
        dataEpoch: txRes.dataEpoch,
        deletedAt: txRes.deletedAtIso,
        recordedAt: new Date().toISOString(),
      });
    }
    const { recordedTombstone: _rt, deletedAtIso: _da, ...publicRes } = txRes as typeof txRes & {
      recordedTombstone?: boolean;
      deletedAtIso?: string | null;
    };
    return publicRes;
  }

  async createSession(childId: string, exerciseId: string, userId: string) {
    return this.db.$transaction(async transaction => {
      const child = await this.requireGuardian(transaction, childId, userId);
      if (!child.consentActive) throw new ApiError('CONSENT_REQUIRED', 409);
      this.assertChildAssentIfRequired(child);
      const exercise = await transaction.exercise.findFirst({
        where: buildChildEligibleExerciseWhere({ id: exerciseId }),
      });
      if (!exercise || !this.isChildEligibleExercise(exercise, child.ageBand)) throw new ApiError('EXERCISE_UNAVAILABLE', 409);
      const snapshot = this.projectChildExerciseSnapshot(exercise);
      if (!snapshot) throw new ApiError('EXERCISE_UNAVAILABLE', 409);
      return transaction.practiceSession.create({ data: { childId, exerciseId, snapshot, expiresAt: new Date(Date.now() + 30 * 60_000) } });
    });
  }

  async createAttempt(sessionId: string, key: string, correlationId: string, userId: string) {
    z.string().uuid().parse(key);
    const session = await this.db.practiceSession.findUnique({ where: { id: sessionId } });
    if (!session) throw new ApiError('NOT_FOUND', 404);
    const result = await this.db.$transaction(async transaction => {
      const child = await this.requireGuardian(transaction, session.childId, userId);
      if (!child.consentActive) throw new ApiError('CONSENT_REQUIRED', 409);
      this.assertChildAssentIfRequired(child);
      const current = await this.reconcileSession(transaction, sessionId);
      const replay = await transaction.practiceAttempt.findUnique({ where: { childId_idempotencyKey: { childId: child.id, idempotencyKey: key } } });
      if (replay) {
        if (replay.sessionId !== sessionId) throw new ApiError('IDEMPOTENCY_CONFLICT', 409);
        if (replay.dataEpoch !== child.dataEpoch) throw new ApiError('CONSENT_REQUIRED', 409);
        return { attemptId: replay.id, jobStatus: replay.status };
      }
      if (current.state !== 'ACTIVE') return new ApiError('SESSION_CLOSED', 409);
      const snapshot = safeParseExerciseSnapshot(current.snapshot);
      if (!snapshot) return new ApiError('EXERCISE_UNAVAILABLE', 409);
      const reserved = await transaction.practiceAttempt.count({ where: { sessionId, OR: [{ status: { in: ['PENDING_UPLOAD', 'UPLOAD_FAILED', 'QUEUED', 'PROCESSING'] } }, { evaluation: { path: ['eligible'], equals: true } }] } });
      if (reserved >= snapshot.maxAttempts) throw new ApiError('ATTEMPTS_EXHAUSTED', 409);
      const total = await transaction.practiceAttempt.count({ where: { sessionId } });
      if (total >= 20) throw new ApiError('TECHNICAL_QUOTA', 429);
      const queued = await transaction.practiceAttempt.count({ where: { status: { in: ['QUEUED', 'PROCESSING'] } } });
      if (queued >= 20) throw new ApiError('QUEUE_BUSY', 429);
      const attempt = await transaction.practiceAttempt.create({ data: { childId: child.id, sessionId, idempotencyKey: key, correlationId, dataEpoch: child.dataEpoch, snapshot: current.snapshot as Prisma.InputJsonValue, uploadDeadline: new Date(Date.now() + 15 * 60_000) } });
      return { attemptId: attempt.id, jobStatus: attempt.status };
    });
    if (result instanceof ApiError) throw result;
    return result;
  }

  async session(sessionId: string, userId: string, action?: 'COMPLETED' | 'CANCELLED') {
    const initial = await this.db.practiceSession.findUnique({ where: { id: sessionId } });
    if (!initial) throw new ApiError('NOT_FOUND', 404);
    const result = await this.db.$transaction(async transaction => {
      const child = await this.requireGuardian(transaction, initial.childId, userId);
      if (!child.consentActive) throw new ApiError('CONSENT_REQUIRED', 409);
      const session = await this.reconcileSession(transaction, sessionId);
      if (!action || session.state === action) return session;
      if (session.state !== 'ACTIVE') return new ApiError('SESSION_CLOSED', 409);
      const pending = await transaction.practiceAttempt.count({ where: { sessionId, status: { in: ['PENDING_UPLOAD', 'UPLOAD_FAILED', 'QUEUED', 'PROCESSING'] } } });
      if (pending && action === 'COMPLETED') return new ApiError('SESSION_BUSY', 409);
      return this.endSession(transaction, sessionId, action);
    });
    if (result instanceof ApiError) throw result;
    return result;
  }

  private async endSession(transaction: Transaction, sessionId: string, state: 'COMPLETED' | 'CANCELLED' | 'EXPIRED') {
    const pending = await transaction.practiceAttempt.findMany({ where: { sessionId, status: { in: ['PENDING_UPLOAD', 'UPLOAD_FAILED', 'QUEUED', 'PROCESSING'] } } });
    for (const attempt of pending) {
      if (attempt.objectKey) await this.scheduleCleanup(transaction, attempt.objectKey);
      await transaction.practiceAttempt.update({ where: { id: attempt.id }, data: { status: state === 'EXPIRED' ? 'EXPIRED' : 'CANCELLED', errorCode: 'SESSION_' + state, uploadToken: null, uploadLeaseUntil: null, leaseToken: null, leaseUntil: null, completedAt: new Date() } });
    }
    const updatedSession = await transaction.practiceSession.update({ where: { id: sessionId }, data: { state, completedAt: new Date() } });
    if (state === 'COMPLETED') {
      const child = await transaction.childProfile.findUnique({ where: { id: updatedSession.childId }, select: { dataEpoch: true } });
      if (child) {
        const existingStickers = await transaction.stickerUnlock.count({ where: { childId: updatedSession.childId, dataEpoch: child.dataEpoch } });
        const stickerNumber = (existingStickers % 12) + 1;
        const stickerId = `sticker-${String(stickerNumber).padStart(2, '0')}`;
        await transaction.stickerUnlock.upsert({
          where: { childId_sessionId: { childId: updatedSession.childId, sessionId } },
          create: { childId: updatedSession.childId, dataEpoch: child.dataEpoch, sessionId, stickerId },
          update: {},
        });
      }
    }
    return updatedSession;
  }

  private async reconcileSession(transaction: Transaction, sessionId: string) {
    const session = await transaction.practiceSession.findUniqueOrThrow({ where: { id: sessionId } });
    if (session.state !== 'ACTIVE') return session;
    if (session.expiresAt <= new Date()) return this.endSession(transaction, sessionId, 'EXPIRED');
    const attempts = await transaction.practiceAttempt.findMany({ where: { sessionId }, select: { status: true, evaluation: true } });
    const pending = attempts.some(attempt => !TERMINAL_STATES.has(attempt.status));
    const eligible = attempts.filter(attempt => (attempt.evaluation as { eligible?: boolean } | null)?.eligible === true).length;
    const parsedSnapshot = safeParseExerciseSnapshot(session.snapshot);
    const rawMax = (session.snapshot as { maxAttempts?: unknown } | null)?.maxAttempts;
    const maxAttempts = parsedSnapshot?.maxAttempts ?? (typeof rawMax === 'number' && Number.isInteger(rawMax) && rawMax >= 1 && rawMax <= 5 ? rawMax : 3);
    if (!pending && (eligible >= maxAttempts || attempts.length >= 20)) return this.endSession(transaction, sessionId, 'COMPLETED');
    return session;
  }

  async upload(
    attemptId: string,
    userId: string,
    bytes: Buffer,
    mimeType: string,
    view?: 'child' | 'adult',
  ) {
    if (!bytes.length) throw new ApiError('INVALID_AUDIO', 400);
    if (bytes.length > MAX_AUDIO_BYTES) throw new ApiError('PAYLOAD_TOO_LARGE', 413);
    const normalizedMime = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
    if (!['audio/webm', 'audio/mp4', 'audio/x-m4a', 'audio/m4a', 'audio/wav', 'audio/x-wav', 'audio/ogg'].includes(normalizedMime)) throw new ApiError('UNSUPPORTED_MEDIA', 415);
    const initial = await this.db.practiceAttempt.findUnique({ where: { id: attemptId } });
    if (!initial) throw new ApiError('NOT_FOUND', 404);
    const checksum = createHash('sha256').update(bytes).digest('hex');
    const token = randomUUID();
    const key = initial.childId + '/' + initial.dataEpoch + '/' + attemptId + '/' + checksum + '/' + token;
    const shouldPut = await this.db.$transaction(async transaction => {
      const child = await this.requireGuardian(transaction, initial.childId, userId);
      if (!child.consentActive || child.dataEpoch !== initial.dataEpoch) throw new ApiError('CONSENT_REQUIRED', 409);
      this.assertChildAssentIfRequired(child);
      const session = await this.reconcileSession(transaction, initial.sessionId);
      if (session.state !== 'ACTIVE') return false;
      const attempt = await transaction.practiceAttempt.findUniqueOrThrow({ where: { id: attemptId } });
      if (attempt.checksum && attempt.checksum !== checksum) throw new ApiError('IDEMPOTENCY_CONFLICT', 409);
      if (['QUEUED', 'PROCESSING', ...TERMINAL_STATES].includes(attempt.status)) return false;
      if (attempt.uploadDeadline < new Date()) throw new ApiError('UPLOAD_EXPIRED', 410);
      if (attempt.uploadToken && attempt.uploadLeaseUntil && attempt.uploadLeaseUntil > new Date()) throw new ApiError('UPLOAD_IN_PROGRESS', 409);
      if (attempt.objectKey && attempt.objectKey !== key) await this.scheduleCleanup(transaction, attempt.objectKey);
      await transaction.practiceAttempt.update({ where: { id: attemptId }, data: { objectKey: key, checksum, byteSize: bytes.length, mimeType: normalizedMime, uploadToken: token, uploadLeaseUntil: new Date(Date.now() + 90_000) } });
      return true;
    });
    if (!shouldPut) return this.getAttempt(attemptId, userId, view);
    try {
      await this.storage.send(
        new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: bytes, ContentType: normalizedMime, Metadata: { sha256: checksum } }),
        { abortSignal: AbortSignal.timeout(10_000) },
      );
    } catch {
      await this.db.practiceAttempt.updateMany({ where: { id: attemptId, uploadToken: token }, data: { status: 'UPLOAD_FAILED', errorCode: 'STORAGE_UNAVAILABLE', uploadToken: null } });
      throw new ApiError('STORAGE_UNAVAILABLE', 503);
    }
    const confirmed = await this.db.$transaction(async transaction => {
      await transaction.$queryRaw`SELECT id FROM "ChildProfile" WHERE id = ${initial.childId}::uuid FOR UPDATE`;
      const child = await transaction.childProfile.findUnique({ where: { id: initial.childId } });
      const session = await this.reconcileSession(transaction, initial.sessionId);
      const attempt = await transaction.practiceAttempt.findUniqueOrThrow({ where: { id: attemptId } });
      if (!child || child.deletedAt || !child.consentActive || child.dataEpoch !== attempt.dataEpoch) { await this.scheduleCleanup(transaction, key); return 'CONSENT_REQUIRED' as const; }
      if (child.ageBand === '7-8' && !child.assentGrantedAt) { await this.scheduleCleanup(transaction, key); return 'CHILD_ASSENT_REQUIRED' as const; }
      if (session.state !== 'ACTIVE') { await this.scheduleCleanup(transaction, key); return 'SESSION_CLOSED' as const; }
      if (!canConfirmUpload(child, attempt, token, new Date())) {
        await this.scheduleCleanup(transaction, key);
        if (!child || child.deletedAt || !child.consentActive || child.dataEpoch !== attempt.dataEpoch || attempt.status === 'CANCELLED') return 'CONSENT_REQUIRED' as const;
        return attempt.uploadDeadline <= new Date() || attempt.status === 'EXPIRED' ? 'UPLOAD_EXPIRED' as const : 'UPLOAD_SUPERSEDED' as const;
      }
      await transaction.$executeRaw`SELECT pg_advisory_xact_lock(4901)`;
      const pending = await transaction.practiceAttempt.count({ where: { status: { in: ['QUEUED', 'PROCESSING'] } } });
      if (pending >= 20) {
        await transaction.practiceAttempt.update({ where: { id: attemptId }, data: { uploadToken: null, errorCode: 'QUEUE_BUSY' } });
        return 'QUEUE_BUSY' as const;
      }
      await transaction.practiceAttempt.update({ where: { id: attemptId }, data: { status: 'QUEUED', uploadToken: null, errorCode: null } });
      return {
        attemptId: attempt.id,
        childId: attempt.childId,
        dataEpoch: attempt.dataEpoch,
        correlationId: attempt.correlationId,
      };
    });
    if (typeof confirmed === 'string') {
      if (confirmed === 'CHILD_ASSENT_REQUIRED') {
        throw new ApiError('CONSENT_REQUIRED', 409, 'CHILD_ASSENT_REQUIRED', 'CHILD_ASSENT_REQUIRED');
      }
      throw new ApiError(confirmed, confirmed === 'QUEUE_BUSY' ? 429 : confirmed === 'UPLOAD_EXPIRED' ? 410 : 409);
    }
    const parsedJob = SpeechJob.safeParse({
      schemaVersion: 1,
      attemptId: confirmed.attemptId,
      childId: confirmed.childId,
      dataEpoch: confirmed.dataEpoch,
      correlationId: confirmed.correlationId,
    });
    if (parsedJob.success) {
      await this.queue
        .add('evaluate', parsedJob.data, {
          jobId: `${confirmed.attemptId}-${confirmed.dataEpoch}`,
          attempts: 3,
          backoff: { type: 'exponential', delay: 1000 },
          removeOnComplete: { age: 86400, count: 500 },
          removeOnFail: { age: 86400, count: 1000 },
        })
        .catch(() => undefined);
    }
    return this.getAttempt(attemptId, userId, view);
  }

  async getAttempt(attemptId: string, userId: string, view?: 'child' | 'adult') {
    const initial = await this.db.practiceAttempt.findUnique({ where: { id: attemptId }, select: { childId: true } });
    if (!initial) throw new ApiError('NOT_FOUND', 404);
    return this.runReadOnlyTx(async transaction => {
      const child = await this.requireViewer(transaction, initial.childId, userId);
      const attempt = await transaction.practiceAttempt.findUniqueOrThrow({ where: { id: attemptId } });
      if (child.dataEpoch !== attempt.dataEpoch) throw new ApiError('CONSENT_REQUIRED', 409);
      const retentionCutoff = new Date(
        this.now().getTime() - (this.retentionDays ?? 30) * 86_400_000,
      );
      const expiredByRetention = this.isAttemptRetentionExpired(attempt, retentionCutoff);
      const feedbackCode =
        attempt.status === 'REJECTED'
          ? 'RECORD_AGAIN'
          : ['FAILED', 'TIMED_OUT'].includes(attempt.status)
            ? 'TECHNICAL_ERROR'
            : (attempt.evaluation as { feedbackCode?: string } | null)?.feedbackCode ?? null;
      if (view === 'child') {
        const rawSpeech =
          attempt.speech && typeof attempt.speech === 'object'
            ? (attempt.speech as Record<string, unknown>)
            : null;
        return {
          attemptId: attempt.id,
          sessionId: attempt.sessionId,
          jobStatus: attempt.status,
          errorCode: attempt.errorCode,
          feedbackCode: feedbackCode === 'NOT_MATCHED' ? 'NEEDS_REVIEW' : feedbackCode,
          evaluation: null,
          speech: rawSpeech
            ? {
              ...rawSpeech,
              transcript: null,
              recognitionConfidence: null,
              confidenceKind: null,
              rawSignals: {},
            }
            : null,
          createdAt: attempt.createdAt,
          completedAt: attempt.completedAt,
        };
      }
      if (expiredByRetention) {
        const rawSpeech =
          attempt.speech && typeof attempt.speech === 'object'
            ? (attempt.speech as Record<string, unknown>)
            : null;
        return {
          attemptId: attempt.id,
          sessionId: attempt.sessionId,
          jobStatus: attempt.status,
          errorCode: attempt.errorCode ?? 'RETENTION_EXPIRED',
          feedbackCode,
          evaluation: null,
          speech: rawSpeech
            ? {
                ...rawSpeech,
                transcript: null,
                recognitionConfidence: null,
                confidenceKind: null,
                rawSignals: {},
              }
            : null,
          createdAt: attempt.createdAt,
          completedAt: attempt.completedAt,
        };
      }
      return { attemptId: attempt.id, sessionId: attempt.sessionId, jobStatus: attempt.status, errorCode: attempt.errorCode, feedbackCode, evaluation: attempt.evaluation, speech: attempt.speech, createdAt: attempt.createdAt, completedAt: attempt.completedAt };
    });
  }

  async streamAttemptAudio(attemptId: string, userId: string) {
    const initial = await this.db.practiceAttempt.findUnique({ where: { id: attemptId }, select: { childId: true } });
    if (!initial) throw new ApiError('NOT_FOUND', 404);
    const meta = await this.db.$transaction(async transaction => {
      const child = await this.requireViewer(transaction, initial.childId, userId, { lockForUpdate: true });
      const attempt = await transaction.practiceAttempt.findUniqueOrThrow({ where: { id: attemptId } });
      if (child.dataEpoch !== attempt.dataEpoch) throw new ApiError('CONSENT_REQUIRED', 409);
      if (!['QUEUED', 'PROCESSING', 'COMPLETED', 'REJECTED'].includes(attempt.status)) {
        throw new ApiError('AUDIO_UNAVAILABLE', 404);
      }
      const retentionCutoff = new Date(
        this.now().getTime() - (this.retentionDays ?? 30) * 86_400_000,
      );
      if (this.isAttemptRetentionExpired(attempt, retentionCutoff)) {
        throw new ApiError('AUDIO_UNAVAILABLE', 404);
      }
      if (!attempt.objectKey || !attempt.mimeType) throw new ApiError('AUDIO_UNAVAILABLE', 404);
      await transaction.auditEvent.create({
        data: {
          actorId: userId,
          childId: child.id,
          attemptId: attempt.id,
          dataEpoch: child.dataEpoch,
          action: 'ATTEMPT_AUDIO_PLAYBACK'
        }
      });
      return { objectKey: attempt.objectKey, mimeType: attempt.mimeType, byteSize: attempt.byteSize, childId: child.id, dataEpoch: child.dataEpoch };
    });
    try {
      const object = await this.storage.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: meta.objectKey }),
        { abortSignal: AbortSignal.timeout(10_000) },
      );
      if (!object.Body) throw new ApiError('AUDIO_UNAVAILABLE', 404);
      if (typeof object.ContentLength === 'number' && object.ContentLength > MAX_AUDIO_BYTES) {
        throw new ApiError('AUDIO_UNAVAILABLE', 404);
      }
      const byteArray = await object.Body.transformToByteArray();
      if (!byteArray.byteLength || byteArray.byteLength > MAX_AUDIO_BYTES) {
        throw new ApiError('AUDIO_UNAVAILABLE', 404);
      }
      if (typeof this.db.childProfile?.findUnique === 'function') {
        const postChild = await this.db.childProfile.findUnique({
          where: { id: meta.childId },
          select: { deletedAt: true, consentActive: true, dataEpoch: true },
        });
        if (!postChild || postChild.deletedAt || !postChild.consentActive || postChild.dataEpoch !== meta.dataEpoch) {
          throw new ApiError('CONSENT_REQUIRED', 409);
        }
      }
      const safeMime = meta.mimeType.split(';')[0]?.trim().toLowerCase() || 'audio/wav';
      return { bytes: Buffer.from(byteArray), mimeType: safeMime, byteSize: byteArray.byteLength };
    } catch (error) {
      if (error instanceof ApiError) throw error;
      if (error && typeof error === 'object' && '$metadata' in error && (error.$metadata as { httpStatusCode?: number }).httpStatusCode === 404) {
        throw new ApiError('AUDIO_UNAVAILABLE', 404);
      }
      throw new ApiError('STORAGE_UNAVAILABLE', 503);
    }
  }

  async legacyProgress(childId: string, userId: string, view?: 'child' | 'adult') {
    return this.runReadOnlyTx(async transaction => {
      const child = await this.requireViewer(transaction, childId, userId);
      this.assertChildAssentIfRequired(child);
      const attempts = await transaction.practiceAttempt.findMany({ where: { childId, dataEpoch: child.dataEpoch }, orderBy: { createdAt: 'desc' }, take: 100 });
      const retentionCutoff = new Date(
        this.now().getTime() - (this.retentionDays ?? 30) * 86_400_000,
      );
      const eligible = attempts.filter(attempt => (attempt.evaluation as { eligible?: boolean } | null)?.eligible === true);
      const matched = eligible.filter(attempt => (attempt.evaluation as { feedbackCode?: string } | null)?.feedbackCode === 'TARGET_MATCHED').length;
      return {
        window: 'latest-100-current-epoch',
        observedAttempts: attempts.length,
        eligibleObservations: eligible.length,
        matchedObservations: view === 'child' ? 0 : matched,
        excludedObservations: attempts.length - eligible.length,
        targetMatchRate: null,
        metricStatus: 'PENDING_REVIEWED_DENOMINATORS_G4',
        calibrated: false,
        ruleVersion: 'transcript-exact-v1',
        mastery: 'NOT_IMPLEMENTED',
        history: attempts.map(attempt => ({
          attemptId: attempt.id,
          jobStatus: attempt.status,
          createdAt: attempt.createdAt,
          evaluation:
            view === 'child' || this.isAttemptRetentionExpired(attempt, retentionCutoff)
              ? null
              : attempt.evaluation,
        })),
      };
    });
  }

  async progressReport(childId: string, userId: string, query: z.infer<typeof ReportQuery>) {
    return this.runReadOnlyTx(async transaction => {
      const child = await this.requireViewer(transaction, childId, userId);
      this.assertChildAssentIfRequired(child);
      const timeZone = new Intl.DateTimeFormat('en', { timeZone: query.timeZone }).resolvedOptions().timeZone;
      const bounds = await transaction.$queryRaw<{ startUtc: Date; endUtc: Date; from: string; to: string; days: number }[]>
        `WITH local_window AS (
          SELECT COALESCE(${query.from ?? null}::date::timestamp, date_trunc('day', now() AT TIME ZONE ${timeZone}) - interval '13 days') AS start_local,
                 COALESCE(${query.to ?? null}::date::timestamp, date_trunc('day', now() AT TIME ZONE ${timeZone}) + interval '1 day') AS end_local
        ) SELECT start_local AT TIME ZONE ${timeZone} AS "startUtc", end_local AT TIME ZONE ${timeZone} AS "endUtc",
          to_char(start_local, 'YYYY-MM-DD') AS "from", to_char(end_local, 'YYYY-MM-DD') AS "to", (end_local::date - start_local::date)::int AS days FROM local_window`;
      const window = bounds[0];
      const grant = await transaction.consentEvent.findFirst({ where: { childId, dataEpoch: child.dataEpoch, granted: true }, orderBy: { createdAt: 'desc' } });
      const effectiveSince = grant ? Math.max(window.startUtc.getTime(), grant.createdAt.getTime()) : window.startUtc.getTime();
      const sessions = await transaction.practiceSession.findMany({ where: { childId, createdAt: { gte: new Date(effectiveSince), lt: window.endUtc } }, take: 1001, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], select: { id: true, state: true, createdAt: true, snapshot: true, attempts: { where: { dataEpoch: child.dataEpoch, createdAt: { lt: window.endUtc } }, select: { id: true, status: true, createdAt: true, completedAt: true, objectKey: true, evaluation: true, speech: true, reviews: { orderBy: { revision: 'desc' }, take: 1, select: { revision: true, decision: true } } } } } });
      if (sessions.length > 1000) throw new ApiError('REPORT_TOO_LARGE', 409);
      const latestPlan = await transaction.practicePlanRevision.findFirst({ where: { childId, dataEpoch: child.dataEpoch }, orderBy: { revision: 'desc' }, select: { revision: true, targetSessionsPerWeek: true, exerciseIds: true, pinnedExerciseId: true } });
      const latestSchedule = await transaction.practiceSchedule.findFirst({ where: { childId, dataEpoch: child.dataEpoch }, orderBy: { revision: 'desc' }, select: { daysOfWeek: true } });
      const effectivePlan = latestPlan
        ? { ...latestPlan, targetSessionsPerWeek: latestPlan.targetSessionsPerWeek ?? (latestSchedule ? latestSchedule.daysOfWeek.length : null) }
        : latestSchedule
          ? { revision: 1, targetSessionsPerWeek: latestSchedule.daysOfWeek.length, exerciseIds: [], pinnedExerciseId: null }
          : null;
      const now = this.now();
      const retentionCutoff = new Date(now.getTime() - (this.retentionDays ?? 30) * 86_400_000);
      const fencedSessions = sessions.map(sess => ({
        ...sess,
        attempts: sess.attempts.map(att => {
          const expired = this.isAttemptRetentionExpired(
            {
              status: att.status,
              createdAt: att.createdAt,
              completedAt: (att as { completedAt?: Date | null }).completedAt ?? null,
            },
            retentionCutoff,
          );
          if (!expired) return att;
          const rawSpeech =
            att.speech && typeof att.speech === 'object'
              ? (att.speech as Record<string, unknown>)
              : null;
          return {
            ...att,
            objectKey: null,
            speech: rawSpeech
              ? {
                  ...rawSpeech,
                  transcript: null,
                  recognitionConfidence: null,
                  confidenceKind: null,
                  rawSignals: {},
                }
              : null,
          };
        }),
      }));
      const reviewDelegate = (transaction as unknown as { reviewItem?: ReviewItemDbDelegate }).reviewItem;
      const dpDelegate = (transaction as unknown as { dailyProgress?: DailyProgressDbDelegate }).dailyProgress;
      // R5 P2-5: DailyProgress.day and lastStreakDate are always persisted on Asia/Ho_Chi_Minh
      // calendar days, so streak summary MUST use Asia/Ho_Chi_Minh boundaries regardless of query.timeZone.
      const streakDayStr = formatVnDay(now, 'Asia/Ho_Chi_Minh');
      const streakDayDate = parseUtcDayDate(streakDayStr);
      const [reviewRows, progressRows] = await Promise.all([
        typeof reviewDelegate?.findMany === 'function'
          ? reviewDelegate.findMany({
              where: { childId: child.id },
              include: { exercise: true },
              orderBy: [{ dueAt: 'asc' }, { box: 'asc' }],
              take: 500,
            })
          : Promise.resolve([] as ReviewItemRowLike[]),
        typeof dpDelegate?.findMany === 'function'
          ? dpDelegate.findMany({
              where: { childId: child.id },
              orderBy: { day: 'desc' },
              take: 31,
            })
          : Promise.resolve([] as DailyProgressRowLike[]),
      ]);
      const todayProgress =
        progressRows.find(p => formatUtcDayDate(p.day) === streakDayStr) ??
        (await findDailyProgressForDay(dpDelegate, child.id, streakDayDate, streakDayStr));
      const recentGoalDays = progressRows
        .filter(p => p.goalMet)
        .map(p => formatUtcDayDate(p.day))
        .filter((d): d is string => Boolean(d));
      const cRec = child as Record<string, unknown>;
      const childLearnerProfile = normalizeLearnerProfile(cRec.learnerProfile);
      const dailyStreakSummary = buildReportDailyStreakSummary({
        child: {
          learnerProfile: childLearnerProfile,
          dailyGoalMinutes: cRec.dailyGoalMinutes,
          streakDays: cRec.streakDays,
          streakFreezes: cRec.streakFreezes,
          lastStreakDate: cRec.lastStreakDate as Date | string | null | undefined,
        },
        reviewItems: reviewRows,
        progressRows,
        todayProgress,
        recentGoalDays,
        now,
      });
      const ethnicMinorityBreakdown =
        childLearnerProfile === 'ETHNIC_MINORITY'
          ? buildEthnicMinorityBreakdown({
              exercisesById: new Map(),
              reviewItems: reviewRows,
            })
          : undefined;
      return buildProgressReport(
        fencedSessions,
        {
          ...window,
          startUtc: window.startUtc.toISOString(),
          endUtc: window.endUtc.toISOString(),
          timeZone,
          cohort: 'sessions-started-in-window',
          dataEpoch: child.dataEpoch,
        },
        now,
        effectivePlan,
        {
          dailyStreakSummary,
          ...(ethnicMinorityBreakdown ? { ethnicMinorityBreakdown } : {}),
        },
      );
    });
  }

  async reviews(attemptId: string, userId: string, change?: { revision: number; decision: z.infer<typeof ReviewDecision>; reason: string }) {
    const initial = await this.db.practiceAttempt.findUnique({ where: { id: attemptId }, select: { childId: true } });
    if (!initial) throw new ApiError('NOT_FOUND', 404);
    return this.db.$transaction(async transaction => {
      const child = await this.requireViewer(transaction, initial.childId, userId, { lockForUpdate: Boolean(change) });
      const attempt = await transaction.practiceAttempt.findUniqueOrThrow({ where: { id: attemptId }, include: { reviews: { orderBy: { revision: 'asc' } } } });
      if (child.dataEpoch !== attempt.dataEpoch) throw new ApiError('CONSENT_REQUIRED', 409);
      const effective = effectiveObservation(attempt);
      const latest = attempt.reviews.at(-1);
      if (change) {
        const actor = await transaction.user?.findUnique?.({
          where: { id: userId },
          select: { id: true, role: true, status: true },
        });
        if (actor?.status === 'LOCKED') throw new ApiError('ACCOUNT_LOCKED', 423);
        if (actor?.status === 'PENDING_VERIFICATION') {
          throw new ApiError('EMAIL_VERIFICATION_REQUIRED', 403);
        }
        const isOwningGuardian =
          child.guardianId === userId &&
          (!actor || canRolePerform(actor.role, 'CHILD_WRITE_OWNED'));

        if (!isOwningGuardian) {
          const assignment = await transaction.specialistAssignment.findFirst({
            where: {
              childId: child.id,
              specialistId: userId,
              active: true,
              specialist: { role: { in: [...SPECIALIST_ROLE_NAMES] } },
            },
            include: { specialist: { select: { role: true } } },
          });
          const specialistRole =
            (assignment as { specialist?: { role?: string } } | null)?.specialist?.role ??
            actor?.role;
          if (!assignment || (specialistRole && !canRolePerform(specialistRole, 'CHILD_REVIEW_ASSIGNED'))) {
            throw new ApiError('NOT_FOUND', 404);
          }
          if (!effective.usable) throw new ApiError('REVIEW_NOT_ALLOWED', 409);
        } else {
          const attemptStatus =
            (attempt as { status?: string; jobStatus?: string }).status ??
            (attempt as { jobStatus?: string }).jobStatus;
          if (attemptStatus !== 'COMPLETED' && attemptStatus !== 'FAILED') {
            throw new ApiError('REVIEW_NOT_ALLOWED', 409);
          }
        }

        const replay = attempt.reviews.find(review => review.revision === change.revision);
        if (
          replay &&
          replay.decision === change.decision &&
          (isOwningGuardian || replay.actorId === userId)
        ) {
          return replay;
        }
        if (change.revision !== (latest?.revision ?? 0) + 1) {
          throw new ApiError('REVIEW_CONFLICT', 409);
        }

        let createdReview;
        try {
          createdReview = await transaction.reviewRevision.create({
            data: { attemptId, actorId: userId, ...change },
          });
        } catch (err) {
          if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
            throw new ApiError('REVIEW_CONFLICT', 409);
          }
          throw err;
        }

        if (
          isOwningGuardian &&
          (change.decision === 'TARGET_MATCHED' || change.decision === 'NOT_MATCHED')
        ) {
          let exerciseId: string | null = null;
          if (
            attempt.sessionId &&
            typeof (transaction.practiceSession as { findUnique?: unknown })?.findUnique ===
              'function'
          ) {
            const sess = await transaction.practiceSession.findUnique({
              where: { id: attempt.sessionId },
              select: { exerciseId: true },
            });
            if (sess && typeof (sess as { exerciseId?: unknown }).exerciseId === 'string') {
              exerciseId = (sess as { exerciseId: string }).exerciseId;
            }
          }
          if (!exerciseId) {
            exerciseId = safeParseExerciseSnapshot(attempt.snapshot)?.id ?? null;
          }
          if (exerciseId) {
            await upsertChildReviewItem(
              transaction as unknown as { reviewItem?: ReviewItemDbDelegate },
              {
                childId: child.id,
                exerciseId,
                verdict: change.decision === 'TARGET_MATCHED' ? 'CORRECT' : 'CONFUSED',
              },
            );
          }
        }

        return createdReview;
      }
      const audioEvents = await transaction.auditEvent.findMany({
        where: { attemptId, childId: child.id, dataEpoch: child.dataEpoch },
        orderBy: { createdAt: 'desc' },
        take: 20
      });
      const audioAccesses = audioEvents.map(event => ({
        id: event.id,
        actorId: event.actorId,
        attemptId: event.attemptId,
        createdAt: event.createdAt.toISOString()
      }));
      const snapshot = safeParseExerciseSnapshot(attempt.snapshot);
      if (!snapshot) throw new ApiError('NOT_FOUND', 404);
      const retentionCutoff = new Date(
        this.now().getTime() - (this.retentionDays ?? 30) * 86_400_000,
      );
      const expiredByRetention = this.isAttemptRetentionExpired(attempt, retentionCutoff);
      return {
        attemptId,
        snapshot,
        automaticEvaluation: expiredByRetention ? null : effective.automaticEvaluation,
        effectiveDecision: effective.decision,
        effectiveRevision: effective.revision,
        eligible: effective.eligible,
        audioAccesses,
        reviews: attempt.reviews,
      };
    });
  }

  async practicePlan(childId: string, userId: string, change?: z.infer<typeof PracticePlanInput> & { revision: number }) {
    const txRunner = change
      ? (fn: (tx: Transaction) => Promise<z.infer<typeof PracticePlanResponse>>) => this.db.$transaction(fn)
      : (fn: (tx: Transaction) => Promise<z.infer<typeof PracticePlanResponse>>) => this.runReadOnlyTx(fn);
    return txRunner(async transaction => {
      const child = await this.requireViewer(transaction, childId, userId, { lockForUpdate: Boolean(change) });
      this.assertChildAssentIfRequired(child);
      const revisions = await transaction.practicePlanRevision.findMany({ where: { childId, dataEpoch: child.dataEpoch }, orderBy: { revision: 'asc' } });
      if (change) {
        if (change.dataEpoch !== child.dataEpoch) throw new ApiError('CONSENT_REQUIRED', 409);
        const replay = revisions.find(entry => entry.revision === change.revision);
        const identical = replay && replay.actorId === userId && replay.reason === change.reason && replay.pinnedExerciseId === change.pinnedExerciseId && (replay.targetSessionsPerWeek ?? null) === (change.targetSessionsPerWeek ?? null) && JSON.stringify(replay.exerciseIds) === JSON.stringify(change.exerciseIds);
        if (!identical) {
          if (change.revision !== (revisions.at(-1)?.revision ?? 0) + 1 || change.revision > 100) throw new ApiError('PLAN_CONFLICT', 409);
          const exercises = await transaction.exercise.findMany({
            where: buildChildEligibleExerciseWhere({ id: { in: change.exerciseIds } }),
          });
          if (
            exercises.length !== change.exerciseIds.length ||
            exercises.some(exercise => !this.isChildEligibleExercise(exercise, child.ageBand))
          ) {
            throw new ApiError('EXERCISE_UNAVAILABLE', 409);
          }
          const saved = await transaction.practicePlanRevision.create({ data: { childId, actorId: userId, ...change, targetSessionsPerWeek: change.targetSessionsPerWeek ?? null } });
          revisions.push(saved);
        }
      }
      return PracticePlanResponse.parse({ dataEpoch: child.dataEpoch, revisions: revisions.map(({ revision, dataEpoch, exerciseIds, pinnedExerciseId, targetSessionsPerWeek, actorId, reason, createdAt }) => ({ revision, dataEpoch, exerciseIds, pinnedExerciseId, targetSessionsPerWeek: targetSessionsPerWeek ?? null, actorId, reason, createdAt: createdAt.toISOString() })) });
    });
  }

  async recommendations(childId: string, userId: string, query: z.infer<typeof RecommendationQuery>) {
    return this.runReadOnlyTx(async transaction => {
      const child = await this.requireViewer(transaction, childId, userId);
      this.assertChildAssentIfRequired(child);
      const generatedAt = new Date();
      const fromUtc = new Date(generatedAt.getTime() - 14 * 86400000);
      const attemptWhere = { dataEpoch: child.dataEpoch, createdAt: { gte: fromUtc, lte: generatedAt } };
      const sessions = await transaction.practiceSession.findMany({ where: { childId, attempts: { some: attemptWhere } }, take: 1001, orderBy: { id: 'asc' }, select: { id: true, state: true, createdAt: true, snapshot: true, attempts: { where: attemptWhere, select: { id: true, status: true, createdAt: true, evaluation: true, speech: true, reviews: { orderBy: { revision: 'desc' }, take: 1, select: { revision: true, decision: true } } } } } });
      if (sessions.length > 1000) throw new ApiError('REPORT_TOO_LARGE', 409);
      const plan = await transaction.practicePlanRevision.findFirst({ where: { childId, dataEpoch: child.dataEpoch }, orderBy: { revision: 'desc' } });
      const priorityIds = new Set<string>([
        ...(plan?.exerciseIds ?? []),
        ...(plan?.pinnedExerciseId ? [plan.pinnedExerciseId] : []),
        ...sessions.map(s => (s.snapshot as { id?: string } | null)?.id).filter((id): id is string => Boolean(id)),
      ]);
      const baseWhere = buildChildEligibleExerciseWhere({
        ageBands: { has: child.ageBand },
        ...(query.interactionMode ? { interactionMode: query.interactionMode } : {}),
      });
      const priorityRows = priorityIds.size > 0
        ? await transaction.exercise.findMany({ where: { ...baseWhere, id: { in: [...priorityIds] } } })
        : [];
      const childFocusPairs = Array.isArray((child as { focusPhonemePairs?: unknown }).focusPhonemePairs)
        ? ((child as { focusPhonemePairs: string[] }).focusPhonemePairs).map(p => p.trim()).filter(Boolean)
        : [];
      const childCurrentStage =
        typeof (child as { currentStage?: unknown }).currentStage === 'string' &&
          ((child as { currentStage: string }).currentStage).trim().length > 0
          ? ((child as { currentStage: string }).currentStage).trim()
          : null;
      const childDialectMode = this.normalizeChildDialectMode(
        (child as { dialectMode?: unknown }).dialectMode,
      );
      const focusRows =
        childFocusPairs.length > 0
          ? await transaction.exercise.findMany({
            where: {
              ...baseWhere,
              phonologicalPair: { in: childFocusPairs },
              ...(priorityIds.size > 0 ? { id: { notIn: [...priorityIds] } } : {}),
            },
            take: 250,
            orderBy: [{ approvalTier: 'asc' }, { difficulty: 'asc' }, { id: 'asc' }],
          })
          : [];
      const excludeAfterFocus = new Set<string>([...priorityIds, ...focusRows.map(r => r.id)]);
      const stageRows =
        childCurrentStage
          ? await transaction.exercise.findMany({
            where: {
              ...baseWhere,
              curriculumStage: childCurrentStage,
              ...(excludeAfterFocus.size > 0 ? { id: { notIn: [...excludeAfterFocus] } } : {}),
            },
            take: 180,
            orderBy: [{ approvalTier: 'asc' }, { difficulty: 'asc' }, { id: 'asc' }],
          })
          : [];
      const excludeIds = new Set<string>([
        ...excludeAfterFocus,
        ...stageRows.map(r => r.id),
      ]);
      const candidateRows = await transaction.exercise.findMany({
        where: { ...baseWhere, ...(excludeIds.size > 0 ? { id: { notIn: [...excludeIds] } } : {}) },
        take: Math.max(0, 1200 - priorityRows.length - focusRows.length - stageRows.length),
        orderBy: [{ approvalTier: 'asc' }, { difficulty: 'asc' }, { slug: { sort: 'asc', nulls: 'first' } }, { id: 'asc' }],
      });
      const gameRows =
        typeof (transaction as { gameSession?: { findMany?: unknown } }).gameSession?.findMany ===
          'function'
          ? await transaction.gameSession.findMany({
            where: {
              childId,
              dataEpoch: child.dataEpoch,
              startedAt: { gte: fromUtc, lte: generatedAt },
            },
            select: {
              lnDirectionLtoN: true,
              lnDirectionNtoL: true,
              lnTargetNCorrect: true,
              lnTargetNTotal: true,
              lnTargetLCorrect: true,
              lnTargetLTotal: true,
            },
            take: 500,
          })
          : [];
      const lnGameTelemetry: AdaptiveLnGameTelemetry | null =
        gameRows.length > 0
          ? gameRows.reduce<AdaptiveLnGameTelemetry>(
            (acc, g) => {
              const rec = g as Record<string, unknown>;
              acc.lnDirectionLtoN += Number(rec.lnDirectionLtoN ?? 0);
              acc.lnDirectionNtoL += Number(rec.lnDirectionNtoL ?? 0);
              acc.lnTargetNCorrect += Number(rec.lnTargetNCorrect ?? 0);
              acc.lnTargetNTotal += Number(rec.lnTargetNTotal ?? 0);
              acc.lnTargetLCorrect += Number(rec.lnTargetLCorrect ?? 0);
              acc.lnTargetLTotal += Number(rec.lnTargetLTotal ?? 0);
              return acc;
            },
            {
              lnDirectionLtoN: 0,
              lnDirectionNtoL: 0,
              lnTargetNCorrect: 0,
              lnTargetNTotal: 0,
              lnTargetLCorrect: 0,
              lnTargetLTotal: 0,
            },
          )
          : null;
      const rows = [...priorityRows, ...focusRows, ...stageRows, ...candidateRows].filter(row =>
        this.isChildEligibleExercise(row, child.ageBand, query.interactionMode),
      );
      const catalog = rows.flatMap(row => {
        const parsedExercise = this.projectChildExerciseSnapshot(row);
        if (!parsedExercise) return [];
        return [{
          ...parsedExercise,
          approved: row.approved,
          enabled: row.enabled,
          ageBands: row.ageBands,
          topic: row.topic,
          status: row.status,
          approvalTier: row.approvalTier,
          mediaSource: row.mediaSource,
          slug: row.slug,
        }];
      });
      return buildRecommendations(
        catalog,
        sessions,
        plan,
        {
          ...child,
          focusPhonemePairs: childFocusPairs,
          currentStage: childCurrentStage,
          dialectMode: childDialectMode,
          lnGameTelemetry,
        },
        generatedAt,
        query.interactionMode,
      );
    });
  }

  async queryExercises(userId?: string | null, rawQuery: unknown = {}) {
    if (userId) await this.user(userId);
    const query = ExerciseCatalogQuery.parse(rawQuery ?? {});
    const explicitUnpaginated = query.paginated === '0' || query.paginated === 'false';
    const isPaginated =
      !explicitUnpaginated &&
      Boolean(
        query.paginated === '1' ||
        query.paginated === 'true' ||
        query.cursor ||
        query.limit ||
        query.topic ||
        query.ageBand ||
        query.interactionMode ||
        query.contentUnit ||
        query.approvalTier ||
        query.tone ||
        query.initial ||
        query.stage ||
        query.pair ||
        query.search,
      );
    const allowedChildTiers: ReadonlyArray<'REVIEWED' | 'SAMPLED'> = ['REVIEWED', 'SAMPLED'];
    if (query.approvalTier && !allowedChildTiers.includes(query.approvalTier as 'REVIEWED' | 'SAMPLED')) {
      return isPaginated
        ? ExerciseCatalogPageResponse.parse({ items: [], nextCursor: null, totalCount: 0 })
        : [];
    }
    const extraAnd: Prisma.ExerciseWhereInput[] = [];
    const normalizedSearch = query.search?.trim().normalize('NFC');
    if (normalizedSearch) {
      extraAnd.push({
        OR: [
          { title: { contains: normalizedSearch, mode: 'insensitive' } },
          { targetText: { contains: normalizedSearch, mode: 'insensitive' } },
        ],
      });
    }
    const normalizedTone = query.tone?.trim().toLocaleLowerCase('vi-VN').normalize('NFC');
    const normalizedInitial = query.initial?.trim().toLocaleLowerCase('vi-VN').normalize('NFC');
    const normalizedStage = query.stage?.trim();
    const normalizedPair = query.pair?.trim();
    const where = buildChildEligibleExerciseWhere({
      ...(query.approvalTier ? { approvalTier: query.approvalTier } : {}),
      NOT: { title: { startsWith: 'Synthetic plan fixture' } },
      ...(extraAnd.length > 0 ? { AND: extraAnd } : {}),
      ...(query.topic ? { topic: query.topic } : {}),
      ...(query.ageBand ? { ageBands: { has: query.ageBand } } : {}),
      ...(query.interactionMode ? { interactionMode: query.interactionMode } : {}),
      ...(query.contentUnit ? { contentUnit: query.contentUnit } : {}),
      ...(normalizedTone ? { tones: { has: normalizedTone } } : {}),
      ...(normalizedInitial ? { initials: { has: normalizedInitial } } : {}),
      ...(normalizedStage ? { curriculumStage: normalizedStage } : {}),
      ...(normalizedPair && normalizedPair !== 'ALL' ? { phonologicalPair: normalizedPair } : {}),
    });
    const filterEligibleRows = <
      T extends {
        approved: boolean;
        enabled: boolean;
        ageBands: string[];
        interactionMode: string;
        modelAudio: string | null;
        promptImage: string | null;
        targetText?: string;
        status?: string | null;
        approvalTier?: string | null;
        mediaSource?: string | null;
      },
    >(
      items: T[],
    ) =>
      items.filter(row => {
        const bands = query.ageBand ? [query.ageBand] : row.ageBands.length > 0 ? row.ageBands : ['4-6'];
        return bands.some(band => this.isChildEligibleExercise(row, band, query.interactionMode));
      });

    const sortMode = query.sort ?? 'featured';
    const mapSortedExercises = <
      T extends {
        id: string;
        title: string;
        targetText: string;
        acceptedAnswers: unknown;
        contentUnit: string;
        interactionMode: string;
        version: number;
        maxAttempts: number;
        modelAudio: string | null;
        promptImage: string | null;
        topic?: string | null;
        syllableCount?: number | null;
        tones?: string[] | null;
        initials?: string[] | null;
        curriculumStage?: string | null;
        phonologicalPair?: string | null;
        minimalPairText?: string | null;
        minimalPairAudio?: string | null;
        minimalPairImage?: string | null;
        southernModelAudio?: string | null;
        storyBranches?: unknown;
        articulatoryCue?: unknown;
        dialoguePrompt?: string | null;
        dialoguePromptAudio?: string | null;
      },
    >(
      eligibleRows: T[],
    ) => {
      const exercises = eligibleRows.flatMap(row => {
        const exercise = this.projectChildExerciseSnapshot(row);
        if (!exercise) return [];
        return [exercise];
      });
      if (sortMode === 'featured' && exercises.length > 1) {
        const carriers = exercises.map((ex, idx) => ({
          ...ex,
          promptImage: ex.promptImage?.startsWith('/illustrations/v40-mega/')
            ? `/illustrations/v37-diverse/${ex.promptImage.slice('/illustrations/v40-mega/'.length)}`
            : ex.promptImage,
          __origIdx: idx,
        }));
        return sortExercisesWithV39Featured(carriers, sortMode).map(c => exercises[c.__origIdx]!);
      }
      return sortExercisesWithV39Featured(exercises, sortMode);
    };

    const batchSize = 5000;
    const maxBatches = 5;
    const catalogSelect = {
      id: true,
      slug: true,
      title: true,
      targetText: true,
      acceptedAnswers: true,
      contentUnit: true,
      interactionMode: true,
      version: true,
      maxAttempts: true,
      modelAudio: true,
      promptImage: true,
      approved: true,
      enabled: true,
      ageBands: true,
      topic: true,
      syllableCount: true,
      tones: true,
      initials: true,
      curriculumStage: true,
      phonologicalPair: true,
      minimalPairText: true,
      minimalPairAudio: true,
      minimalPairImage: true,
      southernModelAudio: true,
      storyBranches: true,
      articulatoryCue: true,
      dialoguePrompt: true,
      dialoguePromptAudio: true,
      status: true,
      approvalTier: true,
      mediaSource: true,
    } as const;
    type ExerciseRow = Prisma.ExerciseGetPayload<{ select: typeof catalogSelect }>;
    const cacheKey = JSON.stringify({
      where,
      sortMode,
      ageBand: query.ageBand ?? null,
      mode: query.interactionMode ?? null,
    });
    const catalogCache = (this.baseCatalogCache ??= new Map());
    const inFlightMap = (this.catalogInFlight ??= new Map());
    const cachedSorted = catalogCache.get(cacheKey);
    const nowMs = Date.now();
    let sorted: Array<z.infer<typeof Exercise>>;
    if (cachedSorted && cachedSorted.expiresAt > nowMs) {
      catalogCache.delete(cacheKey);
      catalogCache.set(cacheKey, cachedSorted);
      sorted = cachedSorted.sorted;
    } else {
      let pending = inFlightMap.get(cacheKey);
      if (!pending) {
        pending = (async () => {
          const rows: ExerciseRow[] = [];
          const seenIds = new Set<string>();
          let lastId: string | null = null;
          let batchesFetched = 0;
          while (batchesFetched < maxBatches) {
            batchesFetched += 1;
            const batch: ExerciseRow[] = await this.db.exercise.findMany({
              where: lastId ? { AND: [where, { id: { gt: lastId } }] } : where,
              orderBy: { id: 'asc' },
              take: batchSize,
              select: catalogSelect,
            });
            if (batch.length === 0) break;
            let added = 0;
            for (const row of batch) {
              if (!seenIds.has(row.id)) {
                seenIds.add(row.id);
                rows.push(row);
                added += 1;
              }
            }
            lastId = batch.at(-1)!.id;
            if (batch.length < batchSize || added === 0) break;
          }
          const builtSorted = mapSortedExercises(filterEligibleRows(rows));
          if (rows.length >= 100) {
            if (catalogCache.has(cacheKey)) {
              catalogCache.delete(cacheKey);
            }
            while (catalogCache.size >= 8) {
              const oldest = catalogCache.keys().next().value;
              if (oldest === undefined) break;
              catalogCache.delete(oldest);
            }
            catalogCache.set(cacheKey, { sorted: builtSorted, expiresAt: Date.now() + 60_000 });
          }
          return builtSorted;
        })().finally(() => {
          inFlightMap.delete(cacheKey);
        });
        inFlightMap.set(cacheKey, pending);
      }
      sorted = await pending;
    }

    if (!isPaginated) {
      return sorted;
    }
    const limit = query.limit ?? 50;
    let startIdx = 0;
    if (query.cursor) {
      const cursorIdx = sorted.findIndex(item => item.id === query.cursor);
      if (cursorIdx >= 0) {
        startIdx = cursorIdx + 1;
      }
    }
    const pageItems = sorted.slice(startIdx, startIdx + limit);
    const hasMore = startIdx + limit < sorted.length;
    return ExerciseCatalogPageResponse.parse({
      items: pageItems,
      nextCursor: hasMore && pageItems.length > 0 ? pageItems.at(-1)!.id : null,
      totalCount: sorted.length,
    });
  }

  async childSchedule(childId: string, userId: string, rawInput?: unknown) {
    const txRunner = rawInput !== undefined
      ? (fn: (tx: Transaction) => Promise<z.infer<typeof PracticeScheduleResponse>>) => this.db.$transaction(fn)
      : (fn: (tx: Transaction) => Promise<z.infer<typeof PracticeScheduleResponse>>) => this.runReadOnlyTx(fn);
    return txRunner(async transaction => {
      const child = rawInput !== undefined
        ? await this.requireGuardian(transaction, childId, userId)
        : await this.requireViewer(transaction, childId, userId);
      if (!child.consentActive) throw new ApiError('CONSENT_REQUIRED', 409);
      const latest = await transaction.practiceSchedule.findFirst({
        where: { childId, dataEpoch: child.dataEpoch },
        orderBy: { revision: 'desc' },
      });
      if (rawInput !== undefined) {
        const input = PracticeScheduleInput.parse(rawInput);
        const nextRevision = (latest?.revision ?? 0) + 1;
        const created = await transaction.practiceSchedule.create({
          data: {
            childId,
            dataEpoch: child.dataEpoch,
            revision: nextRevision,
            daysOfWeek: input.daysOfWeek,
            startHour: input.startHour,
            durationMinutes: input.durationMinutes,
            timezone: input.timezone,
            reminderEnabled: input.reminderEnabled,
            actorId: userId,
          },
        });
        return PracticeScheduleResponse.parse({
          childId: created.childId,
          dataEpoch: created.dataEpoch,
          revision: created.revision,
          daysOfWeek: created.daysOfWeek,
          startHour: created.startHour,
          durationMinutes: created.durationMinutes,
          timezone: created.timezone,
          reminderEnabled: created.reminderEnabled,
          actorId: created.actorId,
          updatedAt: created.updatedAt.toISOString(),
        });
      }
      if (!latest) {
        return PracticeScheduleResponse.parse({
          childId,
          dataEpoch: child.dataEpoch,
          revision: 1,
          daysOfWeek: [1, 3, 5],
          startHour: 19,
          durationMinutes: 10,
          timezone: 'Asia/Ho_Chi_Minh',
          reminderEnabled: false,
          actorId: child.guardianId,
          updatedAt: child.createdAt.toISOString(),
        });
      }
      return PracticeScheduleResponse.parse({
        childId: latest.childId,
        dataEpoch: latest.dataEpoch,
        revision: latest.revision,
        daysOfWeek: latest.daysOfWeek,
        startHour: latest.startHour,
        durationMinutes: latest.durationMinutes,
        timezone: latest.timezone,
        reminderEnabled: latest.reminderEnabled,
        actorId: latest.actorId,
        updatedAt: latest.updatedAt.toISOString(),
      });
    });
  }

  async childAssent(childId: string, userId: string, rawInput: unknown) {
    const input = ChildAssentInput.parse(rawInput);
    return this.db.$transaction(async transaction => {
      const child = await this.requireGuardian(transaction, childId, userId);
      if (input.assentGranted && !child.consentActive) {
        throw new ApiError('CONSENT_REQUIRED', 409);
      }
      const now = new Date();
      const assentGrantedAt = input.assentGranted ? now : null;
      const updated = await transaction.childProfile.update({
        where: { id: child.id },
        data: { assentGrantedAt },
      });
      if (!input.assentGranted && child.ageBand === '7-8') {
        if (typeof (transaction.practiceAttempt as { findMany?: unknown })?.findMany === 'function') {
          const pendingAttempts = await transaction.practiceAttempt.findMany({
            where: {
              childId: child.id,
              status: { in: ['PENDING_UPLOAD', 'UPLOAD_FAILED', 'QUEUED', 'PROCESSING'] },
            },
            select: { id: true, objectKey: true },
          });
          for (const pending of pendingAttempts) {
            if (pending.objectKey) {
              await this.scheduleCleanup(transaction, pending.objectKey);
            }
          }
          if (pendingAttempts.length > 0) {
            await transaction.practiceAttempt.updateMany({
              where: { id: { in: pendingAttempts.map(p => p.id) } },
              data: {
                status: 'CANCELLED',
                errorCode: 'CHILD_ASSENT_WITHDRAWN',
                objectKey: null,
                uploadToken: null,
                uploadLeaseUntil: null,
                leaseToken: null,
                leaseUntil: null,
                completedAt: now,
              },
            });
          }
        }
        if (typeof (transaction.practiceSession as { updateMany?: unknown })?.updateMany === 'function') {
          await transaction.practiceSession.updateMany({
            where: { childId: child.id, state: 'ACTIVE' },
            data: { state: 'CANCELLED', completedAt: now },
          });
        }
      }
      await transaction.systemAuditEvent.create({
        data: {
          actorId: userId,
          action: input.assentGranted ? 'CHILD_ASSENT_GRANTED' : 'CHILD_ASSENT_CLEARED',
          targetType: 'ChildProfile',
          targetId: child.id,
        },
      });
      return ChildAssentResponse.parse({
        childId: updated.id,
        assentGrantedAt: updated.assentGrantedAt ? updated.assentGrantedAt.toISOString() : null,
      });
    });
  }

  async childStickers(childId: string, userId: string) {
    return this.runReadOnlyTx(async transaction => {
      const child = await this.requireViewer(transaction, childId, userId);
      this.assertChildAssentIfRequired(child);
      const unlocked = await transaction.stickerUnlock.findMany({
        where: { childId, dataEpoch: child.dataEpoch },
        orderBy: { createdAt: 'asc' },
        take: 200,
      });
      return StickerAlbumResponse.parse({
        childId,
        dataEpoch: child.dataEpoch,
        unlocked: unlocked.map(item => ({
          id: item.id,
          childId: item.childId,
          sessionId: item.sessionId,
          stickerId: item.stickerId,
          createdAt: item.createdAt.toISOString(),
        })),
      });
    });
  }

  async guardianExport(childId: string, userId: string) {
    return this.db.$transaction(async transaction => {
      const child = await this.requireGuardian(transaction, childId, userId);
      const [consentHistory, sessionsCount, attemptsCount, stickersCount] = await Promise.all([
        transaction.consentEvent.findMany({ where: { childId }, orderBy: { createdAt: 'asc' } }),
        transaction.practiceSession.count({ where: { childId } }),
        transaction.practiceAttempt.count({ where: { childId, dataEpoch: child.dataEpoch } }),
        transaction.stickerUnlock.count({ where: { childId, dataEpoch: child.dataEpoch } }),
      ]);
      await transaction.systemAuditEvent.create({
        data: { actorId: userId, action: 'GUARDIAN_DATA_EXPORT', targetType: 'ChildProfile', targetId: childId },
      });
      return GuardianDataExportResponse.parse({
        exportedAt: new Date().toISOString(),
        child: {
          id: child.id,
          nickname: child.nickname,
          ageBand: child.ageBand as '4-6' | '7-8',
          consentActive: child.consentActive,
          dataEpoch: child.dataEpoch,
          assentGrantedAt: child.assentGrantedAt ? child.assentGrantedAt.toISOString() : null,
        },
        consentHistory: consentHistory.map(e => ({
          granted: e.granted,
          version: e.version,
          dataEpoch: e.dataEpoch,
          createdAt: e.createdAt.toISOString(),
        })),
        sessionsCount,
        attemptsCount,
        stickersCount,
      });
    });
  }

  async issueTokenPair(
    email: string,
    password: string,
    deviceLabel = 'Trình duyệt web',
    totpCode?: string,
    ip = '127.0.0.1',
  ) {
    const normalizedEmail = email.trim().toLowerCase();
    const now = this.now();
    this.loginRateLimiter?.check(normalizedEmail, ip, now.getTime());

    const outcome = await this.runAuthTx(async tx => {
      if (typeof (tx as { $queryRaw?: unknown }).$queryRaw === 'function') {
        await tx.$queryRaw`SELECT id FROM "User" WHERE email = ${normalizedEmail} FOR UPDATE`.catch(
          () => undefined,
        );
      }
      const user = await tx.user.findUnique({ where: { email: normalizedEmail } });
      const fallbackDummyHash =
        this.dummyPasswordHash ?? hashPassword('dummy-password-not-for-any-user');

      if (user) {
        const lockedUntilDate = user.lockedUntil ? new Date(user.lockedUntil) : null;
        if (
          user.status === 'LOCKED' ||
          (lockedUntilDate && lockedUntilDate.getTime() > now.getTime())
        ) {
          verifyPassword(password, fallbackDummyHash);
          return { ok: false as const, error: new ApiError('ACCOUNT_LOCKED', 423) };
        }
      }

      const stored = user?.passwordHash ?? fallbackDummyHash;
      if (!verifyPassword(password, stored) || !user) {
        this.loginRateLimiter?.recordFailure(normalizedEmail, ip, now.getTime());
        if (user) {
          const lockedNow = await this.incrementUserFailedLoginInTx(tx, user, now);
          if (lockedNow) {
            return { ok: false as const, error: new ApiError('ACCOUNT_LOCKED', 423) };
          }
        }
        return { ok: false as const, error: new ApiError('INVALID_CREDENTIALS', 401) };
      }

      if (user.status === 'PENDING_VERIFICATION') {
        return {
          ok: false as const,
          error: new ApiError(
            'EMAIL_VERIFICATION_REQUIRED',
            403,
            'Tài khoản chưa hoàn tất xác thực email.',
          ),
        };
      }
      if (user.emailOtpEnabled === true || normalizeRole(user.role) === 'ADMIN') {
        return {
          ok: false as const,
          error: new ApiError(
            'OTP_REQUIRED',
            403,
            'Tài khoản này bắt buộc đăng nhập qua mã OTP email.',
          ),
        };
      }
      const canonicalRole = normalizeRole(user.role);
      if (!canonicalRole) {
        return { ok: false as const, error: new ApiError('UNAUTHENTICATED', 401) };
      }

      if (user.totpEnabled && user.totpSecretEnc) {
        if (!totpCode) {
          return { ok: false as const, error: new ApiError('TOTP_REQUIRED', 401) };
        }
        const secret = decryptTotpSecret(user.totpSecretEnc, this.jwtSecret);
        if (!verifyTotpCode(secret, totpCode, now.getTime())) {
          this.loginRateLimiter?.recordFailure(normalizedEmail, ip, now.getTime());
          const lockedNow = await this.incrementUserFailedLoginInTx(tx, user, now);
          if (lockedNow) {
            return { ok: false as const, error: new ApiError('ACCOUNT_LOCKED', 423) };
          }
          return { ok: false as const, error: new ApiError('INVALID_TOTP', 401) };
        }
      }

      this.loginRateLimiter?.recordSuccess(normalizedEmail, ip);
      const { token, tokenHash } = generateOpaqueToken();
      const familyId = randomUUID();
      if (typeof (tx as { user?: { update?: unknown } }).user?.update === 'function') {
        await tx.user.update({
          where: { id: user.id },
          data: {
            lastLoginAt: now,
            failedLoginCount: 0,
            lockedUntil: null,
          },
        });
      }
      if (
        typeof (tx as { refreshSession?: { create?: unknown } }).refreshSession?.create ===
        'function'
      ) {
        await tx.refreshSession.create({
          data: {
            userId: user.id,
            tokenHash,
            familyId,
            deviceLabel,
            expiresAt: new Date(now.getTime() + 7 * 86_400_000),
          },
        });
      }
      if (
        typeof (tx as { systemAuditEvent?: { create?: unknown } }).systemAuditEvent?.create ===
        'function'
      ) {
        await tx.systemAuditEvent.create({
          data: {
            actorId: user.id,
            action: 'AUTH_TOKEN_ISSUED',
            targetType: 'RefreshSession',
            targetId: familyId,
          },
        });
      }
      return {
        ok: true as const,
        response: TokenPairResponse.parse({
          userId: user.id,
          role: canonicalRole,
          accessToken: issueAccessToken(user.id, this.jwtSecret, {
            role: canonicalRole,
            tokenVersion: user.tokenVersion,
          }),
          refreshToken: token,
        }),
      };
    });

    if (!outcome.ok) {
      throw outcome.error;
    }
    return outcome.response;
  }

  async rotateRefreshToken(rawInput: unknown) {
    const input = RefreshTokenInput.parse(rawInput);
    const tokenHash = hashOpaqueToken(input.refreshToken);
    const preLookup = await this.db.refreshSession.findUnique({
      where: { tokenHash },
      select: { id: true, userId: true },
    });
    if (!preLookup) throw new ApiError('UNAUTHENTICATED', 401);
    const result = await this.db.$transaction(async transaction => {
      await transaction.$queryRaw`SELECT id FROM "User" WHERE id = ${preLookup.userId}::uuid FOR UPDATE`;
      await transaction.$queryRaw`SELECT id FROM "RefreshSession" WHERE "tokenHash" = ${tokenHash} FOR UPDATE`;
      const existing = await transaction.refreshSession.findUnique({ where: { tokenHash }, include: { user: true } });
      if (!existing) throw new ApiError('UNAUTHENTICATED', 401);
      const now = this.now();
      if (existing.revokedAt) {
        // Reuse detected! Revoke the entire family
        await transaction.refreshSession.updateMany({
          where: { familyId: existing.familyId, revokedAt: null },
          data: { revokedAt: now },
        });
        await transaction.systemAuditEvent.create({
          data: { actorId: existing.userId, action: 'REFRESH_TOKEN_REUSE_DETECTED', targetType: 'RefreshSession', targetId: existing.familyId },
        });
        return 'REFRESH_REUSED' as const;
      }
      if (existing.expiresAt <= now) throw new ApiError('UNAUTHENTICATED', 401);
      if (existing.user.status === 'LOCKED') throw new ApiError('ACCOUNT_LOCKED', 423);
      if (existing.user.lockedUntil && existing.user.lockedUntil.getTime() > now.getTime()) {
        throw new ApiError('ACCOUNT_LOCKED', 423);
      }
      if (existing.user.status === 'PENDING_VERIFICATION') {
        throw new ApiError('EMAIL_VERIFICATION_REQUIRED', 403, 'Tài khoản chưa hoàn tất xác thực email.');
      }
      const canonicalRole = normalizeRole(existing.user.role);
      if (!canonicalRole) throw new ApiError('UNAUTHENTICATED', 401);
      await transaction.refreshSession.update({ where: { id: existing.id }, data: { revokedAt: now, lastUsedAt: now } });
      const { token: nextRefresh, tokenHash: nextHash } = generateOpaqueToken();
      const maxHorizonMs = existing.createdAt.getTime() + 30 * 86_400_000;
      if (maxHorizonMs <= now.getTime()) {
        throw new ApiError('UNAUTHENTICATED', 401);
      }
      const nextExpiresAt = new Date(Math.min(now.getTime() + 7 * 86_400_000, maxHorizonMs));
      await transaction.refreshSession.create({
        data: {
          userId: existing.userId,
          tokenHash: nextHash,
          familyId: existing.familyId,
          deviceLabel: input.deviceLabel ?? existing.deviceLabel,
          createdAt: existing.createdAt,
          expiresAt: nextExpiresAt,
        },
      });
      return TokenPairResponse.parse({
        userId: existing.user.id,
        role: canonicalRole,
        accessToken: issueAccessToken(existing.user.id, this.jwtSecret, { role: canonicalRole, tokenVersion: existing.user.tokenVersion }),
        refreshToken: nextRefresh,
      });
    });
    if (result === 'REFRESH_REUSED') throw new ApiError('REFRESH_REUSED', 401);
    return result;
  }

  async revokeRefreshCookieSession(rawRefreshToken: string): Promise<void> {
    if (typeof rawRefreshToken !== 'string' || rawRefreshToken.length < 16) return;
    const tokenHash = hashOpaqueToken(rawRefreshToken);
    if (typeof (this.db.refreshSession as { updateMany?: unknown } | undefined)?.updateMany === 'function') {
      await this.db.refreshSession
        .updateMany({
          where: { tokenHash, revokedAt: null },
          data: { revokedAt: this.now() },
        })
        .catch(() => undefined);
    }
  }

  async listDevices(userId: string) {
    await this.user(userId);
    const rows = await this.db.refreshSession.findMany({
      where: { userId },
      orderBy: { lastUsedAt: 'desc' },
      take: 50,
    });
    return rows.map(r => DeviceSessionItem.parse({
      id: r.id,
      familyId: r.familyId,
      deviceLabel: r.deviceLabel,
      lastUsedAt: r.lastUsedAt.toISOString(),
      expiresAt: r.expiresAt.toISOString(),
      revokedAt: r.revokedAt ? r.revokedAt.toISOString() : null,
    }));
  }

  async revokeDevices(userId: string, sessionId?: string) {
    return this.db.$transaction(async transaction => {
      if (typeof (transaction as { $queryRaw?: unknown }).$queryRaw === 'function') {
        await transaction.$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
      }
      const actor =
        typeof (transaction as { user?: { findUnique?: unknown } }).user?.findUnique === 'function'
          ? await transaction.user.findUnique({ where: { id: userId } })
          : null;
      if (actor) {
        if (actor.status === 'LOCKED') throw new ApiError('ACCOUNT_LOCKED', 423);
        if (actor.status === 'PENDING_VERIFICATION') throw new ApiError('EMAIL_VERIFICATION_REQUIRED', 403);
      } else {
        await this.user(userId);
      }
      if (sessionId) {
        if (!z.string().uuid().safeParse(sessionId).success) {
          return RevokeDevicesResponse.parse({ revoked: true });
        }
        await transaction.refreshSession.updateMany({ where: { id: sessionId, userId }, data: { revokedAt: new Date() } });
      } else {
        await transaction.refreshSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
        await transaction.user.update({ where: { id: userId }, data: { tokenVersion: { increment: 1 } } });
      }
      await transaction.systemAuditEvent.create({
        data: { actorId: userId, action: sessionId ? 'DEVICE_SESSION_REVOKED' : 'ALL_DEVICE_SESSIONS_REVOKED', targetType: 'User', targetId: userId },
      });
      return RevokeDevicesResponse.parse({ revoked: true });
    });
  }

  async changePassword(userId: string, rawInput: unknown) {
    const input = PasswordChangeInput.parse(rawInput);
    const res = await this.otpAuth.changePasswordAuthenticated(userId, input.currentPassword, input.newPassword);
    return UserResponse.parse({
      userId: res.userId,
      role: res.role,
      accessToken: res.accessToken,
    });
  }

  async issuePasswordResetCode(adminUserId: string, rawInput: unknown) {
    const input = PasswordResetIssueInput.parse(rawInput);
    return this.db.$transaction(async transaction => {
      const actor = await transaction.user.findUnique({ where: { id: adminUserId } });
      if (!actor || actor.status === 'LOCKED' || !canRolePerform(actor.role, 'ACCOUNT_ADMIN')) {
        throw new ApiError('FORBIDDEN', 403);
      }
      const target = await transaction.user.findUnique({ where: { id: input.userId } });
      if (!target) throw new ApiError('NOT_FOUND', 404);
      const { code, codeHash } = generateInviteOrResetCode();
      const expiresAt = new Date(Date.now() + 15 * 60_000);
      const created = await transaction.passwordResetCode.create({
        data: { userId: target.id, codeHash, createdBy: adminUserId, expiresAt },
      });
      await transaction.systemAuditEvent.create({
        data: { actorId: adminUserId, action: 'PASSWORD_RESET_ISSUED', targetType: 'PasswordResetCode', targetId: created.id },
      });
      return { resetCodeId: created.id, code, expiresAt: expiresAt.toISOString() };
    });
  }

  async redeemPasswordResetCode(rawInput: unknown, ip = '127.0.0.1') {
    const input = PasswordResetRedeemInput.parse(rawInput);
    const normalizedEmail = input.email.trim().toLowerCase();
    const now = this.now();
    this.loginRateLimiter?.check(normalizedEmail, ip, now.getTime());
    this.loginRateLimiter?.consumeQuota(
      `password-reset-redeem:${ip}`,
      ip,
      10,
      15 * 60_000,
      now.getTime(),
    );
    validatePasswordStrength(input.newPassword);
    const codeHash = hashOpaqueToken(input.code.trim().toUpperCase());
    return this.runAuthTx(async transaction => {
      if (typeof (transaction as { $queryRaw?: unknown }).$queryRaw === 'function') {
        await transaction.$queryRaw`SELECT id FROM "PasswordResetCode" WHERE "codeHash" = ${codeHash} FOR UPDATE`.catch(
          () => undefined,
        );
      }
      const record = await transaction.passwordResetCode.findUnique({ where: { codeHash } });
      if (!record) {
        this.loginRateLimiter?.recordFailure(normalizedEmail, ip, now.getTime());
        throw new ApiError('INVALID_CREDENTIALS', 401);
      }
      if (record.usedAt) throw new ApiError('RESET_CODE_USED', 409);
      if (new Date(record.expiresAt).getTime() <= now.getTime()) {
        throw new ApiError('RESET_CODE_EXPIRED', 410);
      }
      if (typeof (transaction as { $queryRaw?: unknown }).$queryRaw === 'function') {
        await transaction.$queryRaw`SELECT id FROM "User" WHERE id = ${record.userId}::uuid FOR UPDATE`.catch(
          () => undefined,
        );
      }
      const user = await transaction.user.findUnique({ where: { id: record.userId } });
      if (!user || user.email.toLowerCase() !== normalizedEmail) {
        this.loginRateLimiter?.recordFailure(normalizedEmail, ip, now.getTime());
        throw new ApiError('INVALID_CREDENTIALS', 401);
      }
      if (user.status === 'LOCKED') throw new ApiError('ACCOUNT_LOCKED', 423);
      await transaction.passwordResetCode.update({ where: { id: record.id }, data: { usedAt: now } });
      if (typeof (transaction.passwordResetCode as { updateMany?: unknown })?.updateMany === 'function') {
        await transaction.passwordResetCode.updateMany({
          where: { userId: user.id, usedAt: null, id: { not: record.id } },
          data: { usedAt: now },
        });
      }
      await transaction.user.update({
        where: { id: user.id },
        data: {
          passwordHash: hashPassword(input.newPassword),
          tokenVersion: { increment: 1 },
          failedLoginCount: 0,
          lockedUntil: null,
        },
      });
      if (
        typeof (transaction as { refreshSession?: { updateMany?: unknown } }).refreshSession
          ?.updateMany === 'function'
      ) {
        await transaction.refreshSession.updateMany({
          where: { userId: user.id, revokedAt: null },
          data: { revokedAt: now },
        });
      }
      if (
        typeof (transaction as { systemAuditEvent?: { create?: unknown } }).systemAuditEvent
          ?.create === 'function'
      ) {
        await transaction.systemAuditEvent.create({
          data: {
            actorId: user.id,
            action: 'PASSWORD_RESET_REDEEMED',
            targetType: 'PasswordResetCode',
            targetId: record.id,
          },
        });
      }
      this.loginRateLimiter?.recordSuccess(normalizedEmail, ip);
      return { reset: true, userId: user.id };
    });
  }

  async createInvitation(actorId: string, rawInput: unknown) {
    const input = InvitationCreateInput.parse(rawInput);
    return this.db.$transaction(async transaction => {
      const actor = await transaction.user.findUnique({ where: { id: actorId } });
      if (!actor || actor.status === 'LOCKED') throw new ApiError('UNAUTHENTICATED', 401);
      if (input.kind === 'CHILD_SPECIALIST') {
        if (!input.childId) throw new ApiError('INVALID_INPUT', 400);
        const child = await this.requireGuardian(transaction, input.childId, actorId);
        if (!child.consentActive) throw new ApiError('CONSENT_REQUIRED', 409);
      } else if (!canRolePerform(actor.role, 'ACCOUNT_ADMIN')) {
        throw new ApiError('FORBIDDEN', 403);
      }
      const { code, codeHash } = generateInviteOrResetCode();
      const expiresAt = new Date(Date.now() + 24 * 3600_000);
      const created = await transaction.invitation.create({
        data: {
          kind: input.kind,
          codeHash,
          email: input.email ?? null,
          createdBy: actorId,
          childId: input.childId ?? null,
          expiresAt,
        },
      });
      await transaction.systemAuditEvent.create({
        data: { actorId, action: 'INVITATION_CREATED', targetType: 'Invitation', targetId: created.id },
      });
      return { invitationId: created.id, code, kind: created.kind, expiresAt: expiresAt.toISOString() };
    });
  }

  async acceptInvitation(actorId: string, rawInput: unknown) {
    const input = InvitationAcceptInput.parse(rawInput);
    const codeHash = hashOpaqueToken(input.code.trim().toUpperCase());
    return this.db.$transaction(async transaction => {
      if (typeof (transaction as { $queryRaw?: unknown }).$queryRaw === 'function') {
        await transaction.$queryRaw`SELECT id FROM "Invitation" WHERE "codeHash" = ${codeHash} FOR UPDATE`;
        await transaction.$queryRaw`SELECT id FROM "User" WHERE id = ${actorId}::uuid FOR UPDATE`;
      }
      const invite = await transaction.invitation.findUnique({ where: { codeHash } });
      if (!invite || invite.revokedAt) throw new ApiError('NOT_FOUND', 404);
      if (invite.usedAt) throw new ApiError('INVITATION_USED', 409);
      if (invite.expiresAt <= new Date()) throw new ApiError('INVITATION_EXPIRED', 410);
      const actor = await transaction.user.findUnique({ where: { id: actorId } });
      if (!actor || actor.status === 'LOCKED') throw new ApiError('UNAUTHENTICATED', 401);
      if (actor.status === 'PENDING_VERIFICATION') throw new ApiError('EMAIL_VERIFICATION_REQUIRED', 403);
      if (invite.email && actor.email.trim().toLowerCase() !== invite.email.trim().toLowerCase()) {
        throw new ApiError('FORBIDDEN', 403);
      }
      if (invite.kind === 'CHILD_SPECIALIST' && invite.childId) {
        if (!canRolePerform(actor.role, 'CHILD_READ_ASSIGNED')) throw new ApiError('FORBIDDEN', 403);
        const child = await this.lockChild(transaction, invite.childId);
        if (!child.consentActive) throw new ApiError('CONSENT_REQUIRED', 409);
        await transaction.invitation.update({ where: { id: invite.id }, data: { usedAt: new Date(), usedBy: actorId } });
        await transaction.specialistAssignment.upsert({
          where: { childId_specialistId: { childId: invite.childId, specialistId: actorId } },
          create: { childId: invite.childId, specialistId: actorId, active: true },
          update: { active: true },
        });
      } else if (invite.kind === 'SPECIALIST_ROLE') {
        if (normalizeRole(actor.role) === 'ADMIN') {
          throw new ApiError('FORBIDDEN', 403);
        }
        if (typeof (transaction.childProfile as { count?: unknown })?.count === 'function') {
          const activeOwnedChildren = await transaction.childProfile.count({
            where: { guardianId: actorId, deletedAt: null },
          });
          if (activeOwnedChildren > 0) {
            throw new ApiError('ACTIVE_CHILDREN_EXIST', 409);
          }
        }
        await transaction.invitation.update({ where: { id: invite.id }, data: { usedAt: new Date(), usedBy: actorId } });
        await transaction.user.update({ where: { id: actorId }, data: { role: 'SPECIALIST', tokenVersion: { increment: 1 } } });
      } else {
        await transaction.invitation.update({ where: { id: invite.id }, data: { usedAt: new Date(), usedBy: actorId } });
      }
      await transaction.systemAuditEvent.create({
        data: { actorId, action: 'INVITATION_ACCEPTED', targetType: 'Invitation', targetId: invite.id },
      });
      return { accepted: true, invitationId: invite.id, kind: invite.kind, childId: invite.childId };
    });
  }

  async setupTotp(userId: string) {
    return this.db.$transaction(async transaction => {
      if (typeof (transaction as { $queryRaw?: unknown }).$queryRaw === 'function') {
        await transaction.$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
      }
      const actor =
        typeof (transaction as { user?: { findUnique?: unknown } }).user?.findUnique === 'function'
          ? await transaction.user.findUnique({ where: { id: userId } })
          : null;
      if (actor) {
        if (actor.status === 'LOCKED') throw new ApiError('ACCOUNT_LOCKED', 423);
        if (actor.status === 'PENDING_VERIFICATION') throw new ApiError('EMAIL_VERIFICATION_REQUIRED', 403);
        if (actor.totpEnabled) {
          throw new ApiError('TOTP_ALREADY_ENABLED', 409, 'TOTP 2FA đã được bật cho tài khoản này.');
        }
      } else {
        await this.user(userId);
      }
      const secret = generateTotpSecret();
      const encrypted = encryptTotpSecret(secret, this.jwtSecret);
      await transaction.user.update({ where: { id: userId }, data: { totpSecretEnc: encrypted, totpEnabled: false } });
      await transaction.systemAuditEvent.create({
        data: { actorId: userId, action: 'TOTP_SETUP_INITIATED', targetType: 'User', targetId: userId },
      });
      return { secret, otpauthUrl: `otpauth://totp/SpeakUpKids:${userId}?secret=${secret}&issuer=SpeakUpKids` };
    });
  }

  async enableTotp(userId: string, rawInput: unknown) {
    const input = TotpVerifyInput.parse(rawInput);
    return this.db.$transaction(async transaction => {
      if (typeof (transaction as { $queryRaw?: unknown }).$queryRaw === 'function') {
        await transaction.$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
      }
      const user = await transaction.user.findUnique({ where: { id: userId } });
      if (!user || user.status === 'LOCKED') throw new ApiError('UNAUTHENTICATED', 401);
      if (!user.totpSecretEnc) throw new ApiError('TOTP_NOT_INITIALIZED', 409);
      const secret = decryptTotpSecret(user.totpSecretEnc, this.jwtSecret);
      if (!verifyTotpCode(secret, input.code)) throw new ApiError('INVALID_TOTP', 401);
      await transaction.user.update({ where: { id: userId }, data: { totpEnabled: true } });
      await transaction.systemAuditEvent.create({
        data: { actorId: userId, action: 'TOTP_ENABLED', targetType: 'User', targetId: userId },
      });
      return { totpEnabled: true };
    });
  }

  async adminUsers(adminUserId: string) {
    const actor = await this.user(adminUserId);
    if (!canRolePerform(actor.role, 'ACCOUNT_ADMIN')) throw new ApiError('FORBIDDEN', 403);
    const users = await this.db.user.findMany({
      orderBy: { createdAt: 'desc' },
      take: 200,
      include: {
        _count: {
          select: { children: { where: { deletedAt: null } } },
        },
      },
    });
    return users.map(u => AdminUserSummary.parse({
      id: u.id,
      maskedEmail: maskEmail(u.email),
      displayName: (u as { displayName?: string | null }).displayName ?? null,
      role: normalizeRole(u.role) ?? u.role,
      status: u.status === 'LOCKED' ? 'LOCKED' : 'ACTIVE',
      totpEnabled: u.totpEnabled,
      tokenVersion: u.tokenVersion,
      childrenCount: (u as { _count?: { children?: number } })._count?.children ?? 0,
      lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
      createdAt: u.createdAt.toISOString(),
    }));
  }

  async adminCreateUser(adminUserId: string, rawInput: unknown) {
    const input = AdminUserCreateInput.parse(rawInput);
    validatePasswordStrength(input.password);
    return this.db.$transaction(async transaction => {
      const actor = await transaction.user.findUnique({ where: { id: adminUserId } });
      if (!actor || actor.status === 'LOCKED' || !canRolePerform(actor.role, 'ACCOUNT_ADMIN')) {
        throw new ApiError('FORBIDDEN', 403);
      }
      const normalizedEmail = input.email.trim().toLowerCase();
      const existing = await transaction.user.findUnique({ where: { email: normalizedEmail } });
      if (existing) throw new ApiError('ACCOUNT_EXISTS', 409);
      const now = new Date();
      const created = await transaction.user.create({
        data: {
          email: normalizedEmail,
          passwordHash: hashPassword(input.password),
          role: input.role,
          status: 'ACTIVE',
          displayName: input.displayName ?? null,
          emailVerifiedAt: now,
          emailOtpEnabled: false,
        },
      });
      await transaction.systemAuditEvent.create({
        data: {
          actorId: adminUserId,
          action: `ADMIN_USER_CREATED_${input.role}`,
          targetType: 'User',
          targetId: created.id,
        },
      });
      return AdminUserSummary.parse({
        id: created.id,
        maskedEmail: maskEmail(created.email),
        displayName: created.displayName ?? null,
        role: normalizeRole(created.role) ?? created.role,
        status: 'ACTIVE',
        totpEnabled: false,
        tokenVersion: created.tokenVersion,
        childrenCount: 0,
        lastLoginAt: null,
        createdAt: created.createdAt.toISOString(),
      });
    });
  }

  async adminUpdateUser(adminUserId: string, targetUserId: string, rawInput: unknown) {
    const input = AdminUserUpdateInput.parse(rawInput);
    if (!input.status && !input.role && input.displayName === undefined && !input.newPassword) {
      throw new ApiError('INVALID_INPUT', 400);
    }
    if (input.newPassword) {
      validatePasswordStrength(input.newPassword);
    }
    return this.db.$transaction(async transaction => {
      const actor = await transaction.user.findUnique({ where: { id: adminUserId } });
      if (!actor || actor.status === 'LOCKED' || !canRolePerform(actor.role, 'ACCOUNT_ADMIN')) throw new ApiError('FORBIDDEN', 403);
      if (typeof (transaction as { $queryRaw?: unknown }).$queryRaw === 'function') {
        await transaction.$queryRaw`SELECT id FROM "User" WHERE id = ${targetUserId}::uuid FOR UPDATE`;
      }
      const target = await transaction.user.findUnique({ where: { id: targetUserId } });
      if (!target) throw new ApiError('NOT_FOUND', 404);
      if (
        adminUserId === targetUserId &&
        (input.status === 'LOCKED' || (input.role && normalizeRole(input.role) !== 'ADMIN'))
      ) {
        throw new ApiError('FORBIDDEN', 403);
      }
      if (
        input.role &&
        normalizeRole(input.role) !== 'PARENT' &&
        typeof (transaction.childProfile as { count?: unknown })?.count === 'function'
      ) {
        const activeOwnedChildren = await transaction.childProfile.count({
          where: { guardianId: targetUserId, deletedAt: null },
        });
        if (activeOwnedChildren > 0) {
          throw new ApiError('ACTIVE_CHILDREN_EXIST', 409);
        }
      }
      const promoteToAdmin = Boolean(input.role && normalizeRole(input.role) === 'ADMIN');
      const updated = await transaction.user.update({
        where: { id: targetUserId },
        data: {
          ...(input.status ? { status: input.status } : {}),
          ...(input.role ? { role: input.role } : {}),
          ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
          ...(input.newPassword ? { passwordHash: hashPassword(input.newPassword) } : {}),
          ...(promoteToAdmin ? { emailOtpEnabled: true } : {}),
          tokenVersion: { increment: 1 },
        },
      });
      const now = new Date();
      await transaction.refreshSession.updateMany({ where: { userId: targetUserId, revokedAt: null }, data: { revokedAt: now } });
      const maybeUserSession = (transaction as { userSession?: { updateMany?: (args: unknown) => Promise<unknown> } }).userSession;
      if (typeof maybeUserSession?.updateMany === 'function') {
        await maybeUserSession.updateMany({ where: { userId: targetUserId, revokedAt: null }, data: { revokedAt: now } });
      }
      await transaction.systemAuditEvent.create({
        data: {
          actorId: adminUserId,
          action: input.status
            ? `USER_STATUS_${input.status}`
            : input.role
              ? `USER_ROLE_${input.role}`
              : 'USER_PROFILE_UPDATED',
          targetType: 'User',
          targetId: targetUserId,
        },
      });
      return AdminUserSummary.parse({
        id: updated.id,
        maskedEmail: maskEmail(updated.email),
        displayName: (updated as { displayName?: string | null }).displayName ?? null,
        role: normalizeRole(updated.role) ?? updated.role,
        status: updated.status === 'LOCKED' ? 'LOCKED' : 'ACTIVE',
        totpEnabled: updated.totpEnabled,
        tokenVersion: updated.tokenVersion,
        lastLoginAt: updated.lastLoginAt ? updated.lastLoginAt.toISOString() : null,
        createdAt: updated.createdAt.toISOString(),
      });
    });
  }

  async deleteAccount(userId: string) {
    const existingUser = await this.db.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, email: true, status: true },
    });
    if (!existingUser || existingUser.status === 'LOCKED') {
      throw new ApiError('UNAUTHENTICATED', 401);
    }
    if (existingUser.status === 'PENDING_VERIFICATION') {
      throw new ApiError('EMAIL_VERIFICATION_REQUIRED', 403);
    }
    const canonicalRole = normalizeRole(existingUser.role);
    if (canonicalRole !== 'PARENT') {
      throw new ApiError('FORBIDDEN', 403);
    }

    const ownedChildren = await this.db.childProfile.findMany({ where: { guardianId: userId, deletedAt: null }, select: { id: true } });
    for (const child of ownedChildren) {
      await this.consent(child.id, userId, false, 'audio-practice-v1', true);
    }
    return this.db.$transaction(async transaction => {
      await transaction.$queryRaw`SELECT id FROM "User" WHERE id = ${userId}::uuid FOR UPDATE`;
      if (typeof (transaction.user as { findUnique?: unknown })?.findUnique === 'function') {
        const lockedActor = await transaction.user.findUnique({ where: { id: userId }, select: { status: true } });
        if (!lockedActor || lockedActor.status === 'LOCKED') {
          throw new ApiError('UNAUTHENTICATED', 401);
        }
      }
      const remainingActiveChildren =
        typeof (transaction.childProfile as { count?: unknown })?.count === 'function'
          ? await transaction.childProfile.count({ where: { guardianId: userId, deletedAt: null } })
          : (
            await transaction.childProfile.findMany({
              where: { guardianId: userId, deletedAt: null },
              select: { id: true },
            })
          ).length;
      if (remainingActiveChildren > 0) {
        throw new ApiError('ACTIVE_CHILDREN_EXIST', 409);
      }
      const now = new Date();
      await transaction.refreshSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } });
      if (typeof (transaction as { invitation?: { updateMany?: unknown } }).invitation?.updateMany === 'function') {
        await transaction.invitation.updateMany({
          where: { createdBy: userId, revokedAt: null },
          data: { revokedAt: now, email: null },
        });
        await transaction.invitation.updateMany({
          where: { createdBy: userId, email: { not: null } },
          data: { email: null },
        });
        if (existingUser.email && !existingUser.email.endsWith('@deleted.local')) {
          await transaction.invitation.updateMany({
            where: { email: existingUser.email, revokedAt: null },
            data: { revokedAt: now, email: null },
          });
          await transaction.invitation.updateMany({
            where: { email: existingUser.email },
            data: { email: null },
          });
        }
      }
      if (typeof (transaction as { passwordResetCode?: { deleteMany?: unknown } }).passwordResetCode?.deleteMany === 'function') {
        await transaction.passwordResetCode.deleteMany({ where: { userId } });
      }
      if (typeof (transaction as { otpChallenge?: { deleteMany?: unknown } }).otpChallenge?.deleteMany === 'function') {
        await transaction.otpChallenge.deleteMany({ where: { userId } });
      }
      if (typeof (transaction as { notification?: { deleteMany?: unknown } }).notification?.deleteMany === 'function') {
        await transaction.notification.deleteMany({ where: { userId } });
      }
      if (typeof (transaction as { specialistAssignment?: { updateMany?: unknown } }).specialistAssignment?.updateMany === 'function') {
        await transaction.specialistAssignment.updateMany({ where: { specialistId: userId, active: true }, data: { active: false } });
      }
      await transaction.user.update({
        where: { id: userId },
        data: {
          email: `deleted-${userId}@deleted.local`,
          pendingEmail: null,
          displayName: null,
          preferences: Prisma.DbNull,
          status: 'LOCKED',
          tokenVersion: { increment: 1 },
          totpSecretEnc: null,
          totpEnabled: false,
        },
      });
      await transaction.systemAuditEvent.create({
        data: { actorId: userId, action: 'ACCOUNT_DELETED', targetType: 'User', targetId: userId },
      });
      return { deleted: true, childrenTombstoned: ownedChildren.length };
    }).then(async res => {
      await this.appendTombstoneLedger({
        kind: 'USER_DELETED',
        userId,
        recordedAt: new Date().toISOString(),
      });
      return res;
    });
  }

  async systemAuditEvents(userId: string) {
    const actor = await this.user(userId);
    if (!canRolePerform(actor.role, 'AUDIT_READ_SYSTEM')) throw new ApiError('FORBIDDEN', 403);
    const rows = await this.db.systemAuditEvent.findMany({ orderBy: { createdAt: 'desc' }, take: 100 });
    return rows.map(r => SystemAuditEventItem.parse({
      id: r.id,
      actorId: r.actorId,
      action: r.action,
      targetType: r.targetType,
      targetId: r.targetId,
      reason: r.reason ?? null,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  async opsMetrics(userId: string) {
    const actor = await this.user(userId);
    if (!canRolePerform(actor.role, 'OPS_METRICS_READ')) throw new ApiError('FORBIDDEN', 403);
    const since24h = new Date(Date.now() - 86_400_000);
    const qualityCodes = ['TOO_QUIET', 'CLIPPED', 'TOO_SHORT', 'TOO_LONG', 'INVALID_AUDIO'];
    const rawAttemptAggPromise =
      typeof (this.db as { $queryRaw?: unknown }).$queryRaw === 'function'
        ? this.db.$queryRaw<
          Array<{
            queued_attempts: bigint | number;
            processing_attempts: bigint | number;
            completed_24h: bigint | number;
            failed_24h: bigint | number;
            no_speech_24h: bigint | number;
            quality_rejected_24h: bigint | number;
            asr_empty_24h: bigint | number;
            needs_review_24h: bigint | number;
            target_matched_24h: bigint | number;
          }>
        >`
            SELECT
              COUNT(*) FILTER (WHERE status = 'QUEUED') AS queued_attempts,
              COUNT(*) FILTER (WHERE status = 'PROCESSING') AS processing_attempts,
              COUNT(*) FILTER (WHERE status = 'COMPLETED' AND "completedAt" >= ${since24h}) AS completed_24h,
              COUNT(*) FILTER (WHERE status IN ('FAILED', 'TIMED_OUT') AND "completedAt" >= ${since24h}) AS failed_24h,
              COUNT(*) FILTER (WHERE status = 'REJECTED' AND "errorCode" = 'NO_SPEECH' AND "completedAt" >= ${since24h}) AS no_speech_24h,
              COUNT(*) FILTER (WHERE status = 'REJECTED' AND "errorCode" IN ('TOO_QUIET', 'CLIPPED', 'TOO_SHORT', 'TOO_LONG', 'INVALID_AUDIO') AND "completedAt" >= ${since24h}) AS quality_rejected_24h,
              COUNT(*) FILTER (WHERE status = 'REJECTED' AND "errorCode" = 'ASR_NO_TRANSCRIPT' AND "completedAt" >= ${since24h}) AS asr_empty_24h,
              COUNT(*) FILTER (WHERE status = 'COMPLETED' AND "completedAt" >= ${since24h} AND evaluation->>'feedbackCode' = 'NEEDS_REVIEW') AS needs_review_24h,
              COUNT(*) FILTER (WHERE status = 'COMPLETED' AND "completedAt" >= ${since24h} AND evaluation->>'feedbackCode' = 'TARGET_MATCHED') AS target_matched_24h
            FROM "PracticeAttempt"
            WHERE status IN ('QUEUED', 'PROCESSING') OR "completedAt" >= ${since24h}
          `.catch(() => null)
        : Promise.resolve(null);

    const [
      rawAttemptAgg,
      totalApproved,
      reviewedCount,
      sampledCount,
      pendingTasks,
      recentFinishedRows,
    ] = await Promise.all([
      rawAttemptAggPromise,
      this.db.exercise.count({ where: { approved: true, enabled: true, status: 'APPROVED' } }),
      this.db.exercise.count({ where: { approved: true, enabled: true, status: 'APPROVED', approvalTier: 'REVIEWED' } }),
      this.db.exercise.count({ where: { approved: true, enabled: true, status: 'APPROVED', approvalTier: 'SAMPLED' } }),
      this.db.cleanupTask.count({ where: { completedAt: null } }),
      typeof (this.db.practiceAttempt as { findMany?: unknown }).findMany === 'function'
        ? this.db.practiceAttempt.findMany({
          where: {
            status: { in: ['COMPLETED', 'REJECTED'] },
            completedAt: { gte: since24h },
          },
          orderBy: { completedAt: 'desc' },
          take: 200,
          select: { createdAt: true, completedAt: true },
        })
        : Promise.resolve([] as Array<{ createdAt: Date; completedAt: Date | null }>),
    ]);

    const aggRow = Array.isArray(rawAttemptAgg) && rawAttemptAgg[0] && 'queued_attempts' in rawAttemptAgg[0] ? rawAttemptAgg[0] : null;
    let queuedAttempts: number;
    let processingAttempts: number;
    let completedLast24h: number;
    let failedLast24h: number;
    let noSpeechLast24h: number;
    let qualityRejectedLast24h: number;
    let asrEmptyLast24h: number;
    let needsReviewLast24h: number;
    let targetMatchedLast24h: number;

    if (aggRow) {
      queuedAttempts = Number(aggRow.queued_attempts);
      processingAttempts = Number(aggRow.processing_attempts);
      completedLast24h = Number(aggRow.completed_24h);
      failedLast24h = Number(aggRow.failed_24h);
      noSpeechLast24h = Number(aggRow.no_speech_24h);
      qualityRejectedLast24h = Number(aggRow.quality_rejected_24h);
      asrEmptyLast24h = Number(aggRow.asr_empty_24h);
      needsReviewLast24h = Number(aggRow.needs_review_24h);
      targetMatchedLast24h = Number(aggRow.target_matched_24h);
    } else {
      [
        queuedAttempts,
        processingAttempts,
        completedLast24h,
        failedLast24h,
        noSpeechLast24h,
        qualityRejectedLast24h,
        asrEmptyLast24h,
        needsReviewLast24h,
        targetMatchedLast24h,
      ] = await Promise.all([
        this.db.practiceAttempt.count({ where: { status: 'QUEUED' } }),
        this.db.practiceAttempt.count({ where: { status: 'PROCESSING' } }),
        this.db.practiceAttempt.count({ where: { status: 'COMPLETED', completedAt: { gte: since24h } } }),
        this.db.practiceAttempt.count({ where: { status: { in: ['FAILED', 'TIMED_OUT'] }, completedAt: { gte: since24h } } }),
        this.db.practiceAttempt.count({ where: { status: 'REJECTED', errorCode: 'NO_SPEECH', completedAt: { gte: since24h } } }),
        this.db.practiceAttempt.count({ where: { status: 'REJECTED', errorCode: { in: qualityCodes }, completedAt: { gte: since24h } } }),
        this.db.practiceAttempt.count({ where: { status: 'REJECTED', errorCode: 'ASR_NO_TRANSCRIPT', completedAt: { gte: since24h } } }),
        this.db.practiceAttempt.count({
          where: {
            status: 'COMPLETED',
            completedAt: { gte: since24h },
            evaluation: { path: ['feedbackCode'], equals: 'NEEDS_REVIEW' },
          },
        }),
        this.db.practiceAttempt.count({
          where: {
            status: 'COMPLETED',
            completedAt: { gte: since24h },
            evaluation: { path: ['feedbackCode'], equals: 'TARGET_MATCHED' },
          },
        }),
      ]);
    }

    const sortedLatencies = recentFinishedRows
      .filter((row): row is { createdAt: Date; completedAt: Date } => Boolean(row.completedAt && row.createdAt))
      .map(row => Math.max(0, row.completedAt.getTime() - row.createdAt.getTime()))
      .sort((a, b) => a - b);

    const pickPercentile = (sorted: number[], p: number): number | null => {
      if (sorted.length === 0) return null;
      const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * p) - 1));
      return sorted[idx]!;
    };

    return OpsMetricsResponse.parse({
      generatedAt: new Date().toISOString(),
      queue: { queuedAttempts, processingAttempts, completedLast24h, failedLast24h },
      library: { totalApproved, reviewedCount, sampledCount },
      cleanup: { pendingTasks },
      speechFunnel: {
        noSpeechLast24h,
        qualityRejectedLast24h,
        asrEmptyLast24h,
        needsReviewLast24h,
        targetMatchedLast24h,
        e2eLatencyMsP50: pickPercentile(sortedLatencies, 0.5),
        e2eLatencyMsP95: pickPercentile(sortedLatencies, 0.95),
      },
    });
  }

  private async recordAiProvenance(provenance: { kind: string; modelId: string; modelRevision: string; templateVersion: string; seed: number; inputHash: string; outputHash: string; validatorResult: string }, reviewerId?: string) {
    const safeSeed = Number.isFinite(provenance.seed)
      ? Math.max(0, Math.min(2_147_483_647, Math.trunc(provenance.seed)))
      : 42;
    await this.db.aiGeneration.create({
      data: {
        kind: provenance.kind,
        modelId: provenance.modelId,
        modelRevision: provenance.modelRevision,
        templateVersion: provenance.templateVersion,
        seed: safeSeed,
        inputHash: provenance.inputHash,
        outputHash: provenance.outputHash,
        validatorResult: provenance.validatorResult,
        reviewerId: reviewerId ?? null,
      },
    });
  }

  async aiContentDraft(userId: string, rawInput: unknown) {
    const actor = await this.user(userId);
    if (!canRolePerform(actor.role, 'CONTENT_EDIT') && !canRolePerform(actor.role, 'CHILD_PLAN_ASSIGNED')) {
      throw new ApiError('FORBIDDEN', 403);
    }
    const baseline = generateAiContentDraft(rawInput);
    if (!isAiFeaturesEnabled()) {
      await this.recordAiProvenance(baseline.provenance, userId);
      return baseline;
    }
    assertAiInputAllowed(rawInput);
    const parsed = AiContentDraftInput.parse(rawInput);
    const local = await requestLocalAiCandidate('/v1/ai/content-draft', {
      topic: parsed.topic,
      ageBand: parsed.ageBand,
      contentUnit: parsed.contentUnit,
      interactionMode: parsed.interactionMode,
      seedWords: parsed.seedWords.slice(0, 100),
      seed: parsed.seed,
    });
    const result =
      local.payload &&
        typeof local.payload.coachingNote === 'string' &&
        local.validatorResult === 'PASS_NEURAL_LOCAL'
        ? generateAiContentDraft(rawInput, {
          candidateText: local.payload.coachingNote,
          modelId: local.modelId,
          modelRevision: local.modelRevision,
          validatorResult: local.validatorResult,
        })
        : local.payload && local.validatorResult === 'FALLBACK_TEMPLATE'
          ? generateAiContentDraft(rawInput, { validatorResult: 'FALLBACK_TEMPLATE' })
          : baseline;
    await this.recordAiProvenance(result.provenance, userId);
    return result;
  }

  async aiWeeklySummary(userId: string, rawInput: unknown) {
    const actor = await this.user(userId);
    if (!['PARENT', 'CO_GUARDIAN', 'SPECIALIST', 'SUPERVISOR', 'ADMIN'].includes(actor.role)) {
      throw new ApiError('FORBIDDEN', 403);
    }
    assertAiInputAllowed(rawInput);
    const sanitizedInput =
      rawInput && typeof rawInput === 'object' && !Array.isArray(rawInput)
        ? (() => {
          const copy = { ...(rawInput as Record<string, unknown>) };
          delete copy.candidateText;
          return copy;
        })()
        : rawInput;
    const baseline = generateAiWeeklySummary(sanitizedInput);
    if (!isAiFeaturesEnabled()) {
      await this.recordAiProvenance(baseline.provenance, userId);
      return baseline;
    }
    const parsed = AiWeeklySummaryInput.parse(sanitizedInput);
    const local = await requestLocalAiCandidate('/v1/ai/weekly-summary', {
      scheduledSessions: parsed.scheduledSessions ?? 0,
      completedSessions: parsed.completedSessions,
      eligibleObservations: parsed.eligibleObservations,
      matchedObservations: parsed.matchedObservations,
      windowDays: parsed.windowDays,
      timezone: parsed.timezone,
      ruleVersion: parsed.ruleVersion,
      seed: parsed.seed,
    });
    const result =
      local.payload &&
        typeof local.payload.summary === 'string' &&
        local.validatorResult === 'PASS_NEURAL_LOCAL'
        ? generateAiWeeklySummary(sanitizedInput, {
          candidateText: local.payload.summary,
          modelId: local.modelId,
          modelRevision: local.modelRevision,
          validatorResult: local.validatorResult,
        })
        : local.payload && local.validatorResult === 'FALLBACK_TEMPLATE'
          ? generateAiWeeklySummary(sanitizedInput, { validatorResult: 'FALLBACK_TEMPLATE' })
          : baseline;
    await this.recordAiProvenance(result.provenance, userId);
    return result;
  }

  async aiHelp(userId: string, rawInput: unknown) {
    await this.user(userId);
    const baseline = answerAiHelpQuery(rawInput);
    if (!isAiFeaturesEnabled() || baseline.isMedicalRefusal) {
      await this.recordAiProvenance(baseline.provenance, userId);
      return baseline;
    }
    const normalizedInput = typeof rawInput === 'string' ? { question: rawInput } : rawInput;
    assertAiInputAllowed(normalizedInput);
    const parsed = AiHelpQueryInput.parse(normalizedInput);
    const local = await requestLocalAiCandidate('/v1/ai/help', {
      ...(parsed.question !== undefined ? { question: parsed.question } : {}),
      ...(parsed.query !== undefined ? { query: parsed.query } : {}),
      seed: parsed.seed,
    });
    const routedCitations =
      local.payload && Array.isArray(local.payload.citations)
        ? local.payload.citations
          .filter(
            (c): c is { docPath: string; section: string; title: string } => {
              if (!c || typeof c !== 'object') return false;
              const rec = c as Record<string, unknown>;
              if (typeof rec.docPath !== 'string' || typeof rec.section !== 'string' || typeof rec.title !== 'string') {
                return false;
              }
              if (!/^[A-Za-z0-9._/-]{3,160}$/.test(rec.docPath) || rec.docPath.includes('..')) return false;
              if (rec.section.length > 120 || rec.title.length > 180) return false;
              if (/<|https?:\/\/|javascript:/i.test(`${rec.section} ${rec.title}`)) return false;
              return scanTextForForbiddenUiTerms(`${rec.section} ${rec.title}`).length === 0;
            },
          )
          .slice(0, 6)
        : undefined;
    const result =
      local.payload && local.validatorResult === 'REFUSAL_GUARD'
        ? answerAiHelpQuery(rawInput, {
          forceRefusal: {
            isPromptInjection: Boolean(local.payload.isPromptInjection),
            refusalReason:
              local.payload.refusalReason === 'PROMPT_INJECTION'
                ? 'PROMPT_INJECTION'
                : 'MEDICAL_OR_CLINICAL',
          },
        })
        : local.payload &&
          typeof local.payload.answer === 'string' &&
          local.validatorResult === 'PASS_NEURAL_LOCAL'
          ? answerAiHelpQuery(rawInput, {
            candidateText: local.payload.answer,
            routedCitations,
            modelId: local.modelId,
            modelRevision: local.modelRevision,
            validatorResult: local.validatorResult,
          })
          : local.payload &&
            typeof local.payload.answer === 'string' &&
            local.validatorResult === 'PASS'
            ? answerAiHelpQuery(rawInput, {
              routedAnswer: local.payload.answer,
              routedCitations,
              modelId: local.modelId,
              modelRevision: local.modelRevision,
            })
            : local.payload && local.validatorResult === 'FALLBACK_TEMPLATE'
              ? answerAiHelpQuery(rawInput, { validatorResult: 'FALLBACK_TEMPLATE' })
              : baseline;
    await this.recordAiProvenance(result.provenance, userId);
    return result;
  }

  async aiFilterSuggest(userId: string, rawInput: unknown) {
    const actor = await this.user(userId);
    if (
      !['PARENT', 'CO_GUARDIAN', 'SPECIALIST', 'SUPERVISOR', 'CONTENT_EDITOR', 'ADMIN'].includes(
        actor.role,
      )
    ) {
      throw new ApiError('FORBIDDEN', 403);
    }
    const baseline = suggestAiLibraryFilters(rawInput);
    if (!isAiFeaturesEnabled()) {
      await this.recordAiProvenance(baseline.provenance, userId);
      return baseline;
    }
    const normalizedInput = typeof rawInput === 'string' ? { query: rawInput } : rawInput;
    assertAiInputAllowed(normalizedInput);
    const parsed = AiFilterSuggestInput.parse(normalizedInput);
    const local = await requestLocalAiCandidate('/v1/ai/filter-suggest', {
      query: parsed.query,
      seed: parsed.seed,
    });
    const inferredFilters = local.payload
      ? {
        topic: typeof local.payload.topic === 'string' ? local.payload.topic : null,
        contentUnit:
          local.payload.contentUnit === 'WORD' ||
            local.payload.contentUnit === 'PHRASE' ||
            local.payload.contentUnit === 'SENTENCE'
            ? (local.payload.contentUnit as 'WORD' | 'PHRASE' | 'SENTENCE')
            : null,
        tone: typeof local.payload.tone === 'string' ? local.payload.tone : null,
        initial: typeof local.payload.initial === 'string' ? local.payload.initial : null,
        syllableCount:
          typeof local.payload.syllableCount === 'number' ? local.payload.syllableCount : null,
      }
      : undefined;
    const result =
      local.payload &&
        typeof local.payload.explanation === 'string' &&
        local.validatorResult === 'PASS_NEURAL_LOCAL'
        ? suggestAiLibraryFilters(rawInput, {
          candidateText: local.payload.explanation,
          modelId: local.modelId,
          modelRevision: local.modelRevision,
          validatorResult: local.validatorResult,
          inferredFilters,
        })
        : local.payload && local.validatorResult === 'FALLBACK_TEMPLATE'
          ? suggestAiLibraryFilters(rawInput, {
            validatorResult: 'FALLBACK_TEMPLATE',
            inferredFilters,
          })
          : local.payload
            ? suggestAiLibraryFilters(rawInput, { inferredFilters })
            : baseline;
    await this.recordAiProvenance(result.provenance, userId);
    return result;
  }

  async aiMascotLines(userId: string, rawInput: unknown) {
    await this.user(userId);
    const result = getApprovedMascotLines(rawInput);
    await this.recordAiProvenance(result.provenance, userId);
    return result;
  }

  private trimOtpEmailInputs(rawInput: unknown): unknown {
    if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
      return rawInput;
    }
    const rec = rawInput as Record<string, unknown>;
    const hasEmail = typeof rec.email === 'string';
    const hasNewEmail = typeof rec.newEmail === 'string';
    if (!hasEmail && !hasNewEmail) return rawInput;
    return {
      ...rec,
      ...(hasEmail ? { email: (rec.email as string).trim() } : {}),
      ...(hasNewEmail ? { newEmail: (rec.newEmail as string).trim() } : {}),
    };
  }

  async otpRegister(rawInput: unknown, ip = '127.0.0.1') {
    const input = OtpRegisterInput.parse(this.trimOtpEmailInputs(rawInput));
    return this.otpAuth.registerWithOtp(input.email, input.password, ip);
  }

  async otpVerifyRegister(rawInput: unknown, ip?: string) {
    const input = OtpVerifyInput.parse(this.trimOtpEmailInputs(rawInput));
    return this.otpAuth.verifyRegisterOtp(
      input.email,
      input.code,
      input.deviceLabel ?? 'Trình duyệt web',
      ip,
    );
  }

  async otpLogin(rawInput: unknown, ip = '127.0.0.1') {
    const input = OtpLoginInput.parse(this.trimOtpEmailInputs(rawInput));
    return this.otpAuth.loginWithOtpPolicy(input.email, input.password, ip, input.deviceLabel ?? 'Trình duyệt web');
  }

  async otpVerifyLogin(rawInput: unknown, ip?: string) {
    const input = OtpLoginVerifyInput.parse(rawInput);
    return this.otpAuth.verifyLoginOtp(input.mfaPendingToken, input.code, input.deviceLabel, ip);
  }

  async otpRequestPasswordReset(rawInput: unknown, ip = '127.0.0.1') {
    const input = OtpPasswordResetRequestInput.parse(this.trimOtpEmailInputs(rawInput));
    return this.otpAuth.requestPasswordResetOtp(input.email, ip);
  }

  async otpConfirmPasswordReset(rawInput: unknown, ip?: string) {
    const input = OtpPasswordResetConfirmInput.parse(this.trimOtpEmailInputs(rawInput));
    return this.otpAuth.confirmPasswordResetOtp(input.email, input.code, input.newPassword, ip);
  }

  async otpRequestEmailChange(userId: string, rawInput: unknown, ip = '127.0.0.1') {
    const input = OtpEmailChangeRequestInput.parse(this.trimOtpEmailInputs(rawInput));
    return this.otpAuth.requestEmailChangeOtp(userId, input.newEmail, ip, input.currentPassword, {
      requireCurrentPassword: true,
    });
  }

  async otpConfirmEmailChange(userId: string, rawInput: unknown, ip?: string) {
    const input = OtpEmailChangeConfirmInput.parse(rawInput);
    return this.otpAuth.confirmEmailChangeOtp(userId, input.code, ip);
  }

  async otpResend(rawInput: unknown, ip = '127.0.0.1') {
    const input = OtpResendInput.parse(this.trimOtpEmailInputs(rawInput));
    return this.otpAuth.resendOtp(input.email, input.purpose, ip);
  }

  async otpCancel(rawInput: unknown, actorUserId?: string) {
    const input = OtpCancelInput.extend({
      mfaToken: z.string().min(16).optional(),
      mfaPendingToken: z.string().min(16).optional(),
    })
      .strict()
      .parse(this.trimOtpEmailInputs(rawInput));
    return this.otpAuth.cancelOtpFromHttp(
      {
        email: input.email,
        purpose: input.purpose,
        mfaToken: input.mfaToken ?? input.mfaPendingToken,
      },
      actorUserId,
    );
  }

  async otpToggle2fa(userId: string, rawInput: unknown) {
    const input = EmailOtpToggleInput.parse(rawInput);
    return this.otpAuth.setEmailOtpEnabled(userId, input.enabled);
  }

  async adminEmailLogs(userId: string, rawQuery: unknown = {}) {
    const query = EmailDeliveryLogQuery.parse(rawQuery ?? {});
    return this.otpAuth.listEmailDeliveryLogs(userId, query);
  }

  async contentReviewQueue(userId: string, rawQuery: unknown = {}) {
    const actor = await this.user(userId);
    if (!canRolePerform(actor.role, 'CONTENT_APPROVE') && !canRolePerform(actor.role, 'CONTENT_EDIT') && actor.role !== 'ADMIN') {
      throw new ApiError('FORBIDDEN', 403);
    }
    const rawRecord = (rawQuery && typeof rawQuery === 'object' ? rawQuery : {}) as Record<string, unknown>;
    const cleanedQuery: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(rawRecord)) {
      if (v === undefined || v === '') continue;
      cleanedQuery[k] = v;
    }
    const queryObj = ContentReviewQueueQuery.parse(cleanedQuery);
    const limit = queryObj.limit ?? 30;
    const statusFilter = queryObj.status || undefined;
    const tierFilter = queryObj.approvalTier || undefined;
    const topicFilter = queryObj.topic || undefined;
    const modeFilter = queryObj.interactionMode || undefined;
    const packFilter = queryObj.pack || queryObj.sampleBatchKey || undefined;
    const searchFilter = queryObj.search?.trim() || undefined;

    const andClauses: Prisma.ExerciseWhereInput[] = [];
    if (packFilter) {
      andClauses.push({
        OR: [{ contentPackId: packFilter }, { sampleBatchId: packFilter }],
      });
    }
    if (searchFilter) {
      andClauses.push({
        OR: [
          { title: { contains: searchFilter, mode: 'insensitive' } },
          { targetText: { contains: searchFilter, mode: 'insensitive' } },
        ],
      });
    }

    const where: Prisma.ExerciseWhereInput = {
      NOT: { title: { startsWith: 'Synthetic plan fixture' } },
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(tierFilter ? { approvalTier: tierFilter } : {}),
      ...(topicFilter ? { topic: topicFilter } : {}),
      ...(modeFilter ? { interactionMode: modeFilter } : {}),
      ...(andClauses.length > 0 ? { AND: andClauses } : {}),
    };

    let validCursor: string | undefined;
    let movedCursorSeek: Prisma.ExerciseWhereInput | undefined;
    if (queryObj.cursor) {
      if (typeof (this.db.exercise as { findFirst?: unknown }).findFirst === 'function') {
        const cursorExists = await this.db.exercise.findFirst({
          where: { ...where, id: queryObj.cursor },
          select: { id: true },
        });
        if (cursorExists) {
          validCursor = cursorExists.id;
        } else if (typeof (this.db.exercise as { findUnique?: unknown }).findUnique === 'function') {
          const movedRow = await this.db.exercise.findUnique({
            where: { id: queryObj.cursor },
            select: { id: true, slug: true, createdAt: true },
          });
          if (movedRow && movedRow.createdAt instanceof Date) {
            movedCursorSeek =
              movedRow.slug === null
                ? {
                  OR: [
                    { slug: { not: null } },
                    { slug: null, createdAt: { gt: movedRow.createdAt } },
                    { slug: null, createdAt: movedRow.createdAt, id: { gt: movedRow.id } },
                  ],
                }
                : {
                  OR: [
                    { slug: { gt: movedRow.slug } },
                    { slug: movedRow.slug, createdAt: { gt: movedRow.createdAt } },
                    { slug: movedRow.slug, createdAt: movedRow.createdAt, id: { gt: movedRow.id } },
                  ],
                };
          }
        }
      } else {
        validCursor = queryObj.cursor;
      }
    }

    const pageWhere: Prisma.ExerciseWhereInput = movedCursorSeek ? { AND: [where, movedCursorSeek] } : where;

    const [totalCount, rows] = await Promise.all([
      this.db.exercise.count({ where }),
      this.db.exercise.findMany({
        where: pageWhere,
        orderBy: [{ slug: { sort: 'asc', nulls: 'first' } }, { createdAt: 'asc' }, { id: 'asc' }],
        ...(validCursor ? { cursor: { id: validCursor }, skip: 1 } : {}),
        take: limit + 1,
      }),
    ]);
    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;
    const mappedItems = await Promise.all(
      pageRows.map(async row => {
        const readiness = await checkContentApprovalReadiness(
          {
            interactionMode: row.interactionMode,
            targetText: row.targetText,
            modelAudio: row.modelAudio ?? null,
            promptImage: row.promptImage ?? null,
            mediaSource: row.mediaSource ?? null,
            mediaLicense: row.mediaLicense ?? null,
          },
          this.resolveWebPublicDir(),
        );
        return {
          id: row.id,
          slug: row.slug ?? null,
          title: row.title,
          targetText: row.targetText,
          topic: row.topic,
          contentUnit: row.contentUnit,
          interactionMode: row.interactionMode,
          ageBands: row.ageBands,
          status: row.status,
          approvalTier: row.approvalTier,
          approved: row.approved,
          enabled: row.enabled,
          modelAudio: row.modelAudio ?? null,
          promptImage: row.promptImage ?? null,
          mediaSource: row.mediaSource ?? null,
          mediaLicense: row.mediaLicense ?? null,
          approvable: readiness.approvable,
          approvalBlockReason: readiness.reasonMessage,
          sampleBatchKey: row.sampleBatchId ?? null,
          reviewedById: row.reviewedById ?? null,
          reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
        };
      }),
    );
    return ContentReviewQueueResponse.parse({
      items: mappedItems,
      nextCursor: hasMore ? pageRows.at(-1)!.id : null,
      totalCount,
    });
  }

  async reviewContentItem(userId: string, exerciseId: string, rawInput: unknown) {
    const input = ContentReviewDecisionInput.parse(rawInput);
    return this.db.$transaction(async transaction => {
      const actor = await transaction.user.findUnique({ where: { id: userId } });
      if (!actor || actor.status === 'LOCKED' || (!canRolePerform(actor.role, 'CONTENT_APPROVE') && actor.role !== 'ADMIN')) {
        throw new ApiError('FORBIDDEN', 403);
      }
      if (typeof (transaction as { $queryRaw?: unknown }).$queryRaw === 'function') {
        await transaction.$queryRaw`SELECT id FROM "Exercise" WHERE id = ${exerciseId}::uuid FOR UPDATE`;
      }
      const existing = await transaction.exercise.findUnique({ where: { id: exerciseId } });
      if (!existing) throw new ApiError('NOT_FOUND', 404);
      const now = new Date();
      const approved = input.decision === 'APPROVE';
      let mediaMimeType = existing.mediaMimeType;
      if (approved) {
        const mediaCheck = await validateContentReviewApproval(
          {
            interactionMode: existing.interactionMode,
            targetText: existing.targetText,
            modelAudio: existing.modelAudio,
            promptImage: existing.promptImage,
            mediaSource: existing.mediaSource,
            mediaLicense: existing.mediaLicense,
          },
          this.resolveWebPublicDir(),
        );
        mediaMimeType = mediaCheck.mediaMimeType;
      }
      const updated = await transaction.exercise.update({
        where: { id: exerciseId },
        data: {
          status: approved ? 'APPROVED' : 'DISABLED',
          approvalTier: approved ? 'REVIEWED' : existing.approvalTier === 'REVIEWED' || existing.approvalTier === 'SAMPLED' ? 'DRAFT' : existing.approvalTier,
          approved,
          enabled: approved,
          reviewedById: userId,
          reviewedAt: now,
          reviewNotes: input.note ?? null,
          approvedById: approved ? userId : null,
          approvedAt: approved ? now : null,
          ...(approved ? { mediaMimeType } : {}),
          updatedAt: now,
        },
      });
      await transaction.systemAuditEvent.create({
        data: {
          actorId: userId,
          action: approved ? 'CONTENT_HUMAN_APPROVED' : 'CONTENT_HUMAN_REJECTED',
          targetType: 'Exercise',
          targetId: exerciseId,
          reason: input.note ?? null,
        },
      });
      this.invalidateCatalogCache();
      return this.formatAdminExercise(updated);
    });
  }

  async contentSampleBatches(userId: string) {
    const actor = await this.user(userId);
    if (!canRolePerform(actor.role, 'CONTENT_APPROVE') && !canRolePerform(actor.role, 'CONTENT_EDIT') && actor.role !== 'ADMIN') {
      throw new ApiError('FORBIDDEN', 403);
    }
    const batches = await this.db.contentSampleBatch.findMany({
      orderBy: { batchIndex: 'asc' },
      take: 250,
    });
    return ContentSampleBatchListResponse.parse({
      batches: batches.map(b => {
        const sr = (b.sampleResults && typeof b.sampleResults === 'object' ? b.sampleResults : {}) as Record<string, unknown>;
        const isPending = b.status === 'PENDING' || b.status.startsWith('PENDING');
        const isNonNegInt = (v: unknown): v is number =>
          typeof v === 'number' && Number.isInteger(v) && v >= 0;
        const passCount =
          isNonNegInt(sr.passCount)
            ? sr.passCount
            : isPending
              ? 0
              : Math.max(0, b.sampleSize - b.errorCount);
        return {
          id: b.id,
          batchKey: b.batchKey,
          topic:
            typeof sr.topic === 'string' && sr.topic !== 'multi-topic-stratified'
              ? sr.topic
              : 'Đa chủ đề phân tầng',
          totalCount: b.totalInBatch,
          sampleSize: b.sampleSize,
          passCount,
          failCount: isNonNegInt(sr.failCount) ? sr.failCount : b.errorCount,
          ...(isNonNegInt(sr.approvedItemsCount) ? { approvedItemsCount: sr.approvedItemsCount } : {}),
          ...(isNonNegInt(sr.skippedInvalidCount) ? { skippedInvalidCount: sr.skippedInvalidCount } : {}),
          status: b.status,
          reviewerId: b.reviewerId ?? null,
          reviewedAt: b.reviewedAt ? b.reviewedAt.toISOString() : null,
          note: typeof sr.note === 'string' ? sr.note : null,
        };
      }),
    });
  }

  async gradeContentSampleBatch(userId: string, batchKey: string, rawInput: unknown) {
    const input = ContentSampleBatchGradeInput.parse(rawInput);
    const totalGraded = input.passCount + input.failCount;
    const passRate = totalGraded > 0 ? input.passCount / totalGraded : 0;

    return this.db.$transaction(
      async transaction => {
        const actor = await transaction.user.findUnique({ where: { id: userId } });
        if (!actor || actor.status === 'LOCKED' || (!canRolePerform(actor.role, 'CONTENT_APPROVE') && actor.role !== 'ADMIN')) {
          throw new ApiError('FORBIDDEN', 403);
        }
        if (typeof (transaction as { $queryRaw?: unknown }).$queryRaw === 'function') {
          await transaction.$queryRaw`SELECT id FROM "ContentSampleBatch" WHERE "batchKey" = ${batchKey} FOR UPDATE`;
        }
        const existing = await transaction.contentSampleBatch.findUnique({ where: { batchKey } });
        if (!existing) throw new ApiError('NOT_FOUND', 404);
        const maxAllowedGraded = Math.max(existing.totalInBatch, existing.sampleSize);
        if (existing.totalInBatch >= 10 && totalGraded > maxAllowedGraded) {
          throw new ApiError('INVALID_INPUT', 400, 'Tổng số mẫu chấm vượt quá quy mô của lô.');
        }
        const now = new Date();
        const requiredSample = Math.max(1, Math.min(existing.sampleSize, Math.max(1, existing.totalInBatch)));
        const passedThreshold =
          totalGraded >= requiredSample &&
          input.failCount * 100 <= totalGraded * 2 &&
          passRate >= 0.98;

        let approvedItemsCount = 0;
        let skippedInvalidCount = 0;
        let status: string;
        let auditAction: string;

        if (passedThreshold) {
          const candidates =
            typeof (transaction.exercise as { findMany?: unknown })?.findMany === 'function'
              ? await transaction.exercise.findMany({
                where: {
                  sampleBatchId: existing.batchKey,
                  approvalTier: { in: ['VALIDATED', 'PENDING_HUMAN_SAMPLE', 'SAMPLED'] },
                },
              })
              : [];
          const invalidItemIds: string[] = [];
          const publicRoot = this.resolveWebPublicDir();

          for (const candidate of candidates) {
            const readiness = await checkContentApprovalReadiness(
              {
                interactionMode: candidate.interactionMode,
                targetText: candidate.targetText,
                modelAudio: candidate.modelAudio ?? null,
                promptImage: candidate.promptImage ?? null,
                mediaSource: candidate.mediaSource ?? null,
                mediaLicense: candidate.mediaLicense ?? null,
              },
              publicRoot,
            );
            if (readiness.approvable) {
              const res = await transaction.exercise.updateMany({
                where: {
                  id: candidate.id,
                  sampleBatchId: existing.batchKey,
                  status: { not: 'DISABLED' },
                  approvalTier: { in: ['VALIDATED', 'PENDING_HUMAN_SAMPLE', 'SAMPLED'] },
                  ...(typeof candidate.version === 'number' ? { version: candidate.version } : {}),
                },
                data: {
                  approvalTier: 'SAMPLED',
                  status: 'APPROVED',
                  approved: true,
                  enabled: true,
                  approvedById: userId,
                  approvedAt: now,
                  reviewedById: userId,
                  reviewedAt: now,
                  mediaMimeType: readiness.mediaMimeType ?? null,
                  reviewNotes: input.note ?? `Lô ${batchKey} đạt kiểm định mẫu thủ công (${input.passCount}/${totalGraded})`,
                  updatedAt: now,
                },
              });
              approvedItemsCount += res.count;
            } else {
              invalidItemIds.push(candidate.id);
              skippedInvalidCount += 1;
            }
          }

          if (invalidItemIds.length > 0) {
            await transaction.exercise.updateMany({
              where: {
                id: { in: invalidItemIds },
                sampleBatchId: existing.batchKey,
                status: { not: 'DISABLED' },
                approvalTier: { not: 'REVIEWED' },
              },
              data: {
                status: 'PENDING_HUMAN_SAMPLE',
                approvalTier: 'DRAFT',
                approved: false,
                enabled: false,
                approvedById: null,
                approvedAt: null,
                updatedAt: now,
              },
            });
          }
          if (approvedItemsCount === 0) {
            status = 'PENDING_MEDIA';
            auditAction = 'CONTENT_SAMPLE_BATCH_PENDING_MEDIA';
          } else {
            status = 'PASSED';
            auditAction = 'CONTENT_SAMPLE_BATCH_PASSED';
          }
        } else {
          status = 'FAILED';
          auditAction = 'CONTENT_SAMPLE_BATCH_FAILED';
          await transaction.exercise.updateMany({
            where: {
              sampleBatchId: existing.batchKey,
              status: { not: 'DISABLED' },
              approvalTier: { not: 'REVIEWED' },
            },
            data: {
              status: 'DRAFT',
              approvalTier: 'DRAFT',
              approved: false,
              enabled: false,
              approvedById: null,
              approvedAt: null,
              updatedAt: now,
            },
          });
        }

        const effectiveNote =
          passedThreshold && approvedItemsCount === 0
            ? `${input.note ?? `Lô ${batchKey} đạt kiểm định mẫu`} (chưa mở khóa bài nào do toàn bộ ${skippedInvalidCount} bài thiếu media/nguồn hợp lệ)`
            : passedThreshold && skippedInvalidCount > 0
              ? `${input.note ?? `Lô ${batchKey} đạt kiểm định mẫu`} (mở khóa ${approvedItemsCount} bài hợp lệ; bỏ qua ${skippedInvalidCount} bài thiếu media/nguồn)`
              : input.note ?? null;

        const updatedBatch = await transaction.contentSampleBatch.update({
          where: { batchKey },
          data: {
            errorCount: input.failCount,
            status,
            reviewerId: userId,
            reviewedAt: now,
            sampleResults: {
              topic: 'Đa chủ đề phân tầng',
              passCount: input.passCount,
              failCount: input.failCount,
              approvedItemsCount,
              skippedInvalidCount,
              note: effectiveNote,
            },
            updatedAt: now,
          },
        });

        await transaction.systemAuditEvent.create({
          data: {
            actorId: userId,
            action: auditAction,
            targetType: 'ContentSampleBatch',
            targetId: updatedBatch.id,
            reason: effectiveNote ?? `${input.passCount}/${totalGraded}`,
          },
        });
        this.invalidateCatalogCache();

        return ContentSampleBatchItem.parse({
          id: updatedBatch.id,
          batchKey: updatedBatch.batchKey,
          topic: 'multi-topic-stratified',
          totalCount: updatedBatch.totalInBatch,
          sampleSize: updatedBatch.sampleSize,
          passCount: input.passCount,
          failCount: input.failCount,
          approvedItemsCount,
          skippedInvalidCount,
          status: updatedBatch.status,
          reviewerId: updatedBatch.reviewerId,
          reviewedAt: updatedBatch.reviewedAt ? updatedBatch.reviewedAt.toISOString() : null,
          note: effectiveNote,
        });
      },
      { timeout: 15_000 },
    );
  }

  async runRetention(now = this.now(), retentionDays = this.retentionDays ?? 30) {
    const cutoff = computeRetentionCutoff(now, retentionDays * 86_400_000);
    const auditCutoff = computeRetentionCutoff(now, (this.auditRetentionDays ?? 90) * 86_400_000);
    return this.db.$transaction(
      async transaction => {
        const lockRows = await transaction.$queryRaw<{ locked: boolean }[]>`SELECT pg_try_advisory_xact_lock(4902) AS locked`;
        if (!lockRows[0]?.locked) return { scrubbedAttempts: 0, scheduledObjects: 0 };
        const candidates = await transaction.practiceAttempt.findMany({
          where: {
            AND: [
              {
                OR: [
                  { completedAt: { lte: cutoff } },
                  { completedAt: null, createdAt: { lte: cutoff } },
                ],
              },
              {
                OR: [
                  { objectKey: { not: null } },
                  { speech: { not: Prisma.DbNull } },
                  { evaluation: { not: Prisma.DbNull } },
                ],
              },
            ],
          },
          orderBy: { createdAt: 'asc' },
          take: 50,
        });
        let scrubbedAttempts = 0;
        let scheduledObjects = 0;
        const sortedChildIds = [...new Set(candidates.map(c => c.childId))].sort();
        for (const lockChildId of sortedChildIds) {
          await transaction.$queryRaw`SELECT id FROM "ChildProfile" WHERE id = ${lockChildId}::uuid FOR UPDATE`;
        }
        for (const candidate of candidates) {
          if (candidate.objectKey) {
            await this.scheduleCleanup(transaction, candidate.objectKey);
            scheduledObjects += 1;
          }
          await transaction.reviewRevision.deleteMany({ where: { attemptId: candidate.id } });
          await transaction.auditEvent.deleteMany({ where: { attemptId: candidate.id } });
          await transaction.practiceAttempt.update({
            where: { id: candidate.id },
            data: {
              ...(TERMINAL_STATES.has(candidate.status)
                ? {}
                : { status: 'EXPIRED', completedAt: candidate.completedAt ?? now }),
              objectKey: null,
              checksum: null,
              byteSize: null,
              mimeType: null,
              speech: Prisma.DbNull,
              evaluation: Prisma.DbNull,
              uploadToken: null,
              uploadLeaseUntil: null,
              leaseToken: null,
              leaseUntil: null,
              errorCode: candidate.errorCode ?? 'RETENTION_EXPIRED'
            }
          });
          scrubbedAttempts += 1;
        }
        await transaction.auditEvent.deleteMany({ where: { createdAt: { lt: auditCutoff } } });
        await transaction.systemAuditEvent.deleteMany({ where: { createdAt: { lt: auditCutoff } } });
        await transaction.emailDeliveryLog.deleteMany({ where: { createdAt: { lt: auditCutoff } } });
        await transaction.otpChallenge.deleteMany({ where: { createdAt: { lt: auditCutoff } } });
        if (typeof (transaction as { aiGeneration?: { deleteMany?: unknown } }).aiGeneration?.deleteMany === 'function') {
          await (transaction as unknown as { aiGeneration: { deleteMany: (args: unknown) => Promise<unknown> } }).aiGeneration.deleteMany({
            where: { createdAt: { lt: auditCutoff } },
          });
        }
        if (typeof (transaction.cleanupTask as { deleteMany?: unknown } | undefined)?.deleteMany === 'function') {
          await transaction.cleanupTask.deleteMany({ where: { completedAt: { lt: auditCutoff } } });
        }
        if (typeof (transaction.refreshSession as { deleteMany?: unknown } | undefined)?.deleteMany === 'function') {
          await transaction.refreshSession.deleteMany({
            where: {
              createdAt: { lt: auditCutoff },
              OR: [{ revokedAt: { not: null } }, { expiresAt: { lt: now } }],
            },
          });
        }
        return { scrubbedAttempts, scheduledObjects };
      },
      { timeout: 30_000 },
    );
  }

  async dispatch(nowOverride?: Date) {
    const now = nowOverride ?? new Date();
    try {
      const expired = await this.db.practiceSession.findMany({ where: { state: 'ACTIVE', expiresAt: { lte: now } }, take: 100 });
      for (const session of expired) await this.db.$transaction(async transaction => {
        await transaction.$queryRaw`SELECT id FROM "ChildProfile" WHERE id = ${session.childId}::uuid FOR UPDATE`;
        await this.reconcileSession(transaction, session.id);
      });
      const affectedSessions = new Map<string, string>();
      const staleCutoff = new Date(now.getTime() - 15_000);
      const staleProcessing = await this.db.practiceAttempt.findMany({
        where: { status: 'PROCESSING', leaseUntil: { lt: staleCutoff } },
        select: { id: true, sessionId: true, childId: true },
        take: 50,
      });
      for (const item of staleProcessing) {
        await this.db.$transaction(async transaction => {
          await transaction.$queryRaw`SELECT id FROM "ChildProfile" WHERE id = ${item.childId}::uuid FOR UPDATE`;
          const updated = await transaction.practiceAttempt.updateMany({
            where: { id: item.id, status: 'PROCESSING', leaseUntil: { lt: staleCutoff } },
            data: { status: 'FAILED', errorCode: 'STALE_LEASE', leaseToken: null, leaseUntil: null, completedAt: now },
          });
          if (updated.count > 0) {
            affectedSessions.set(item.sessionId, item.childId);
          }
        });
      }
      const expiredUploads = await this.db.practiceAttempt.findMany({
        where: {
          status: { in: ['PENDING_UPLOAD', 'UPLOAD_FAILED'] },
          uploadDeadline: { lt: now },
          OR: [{ uploadToken: null }, { uploadLeaseUntil: { lt: now } }],
        },
        select: { id: true, sessionId: true, childId: true },
        take: 50,
      });
      for (const expAttempt of expiredUploads) {
        await this.db.$transaction(async transaction => {
          await transaction.$queryRaw`SELECT id FROM "ChildProfile" WHERE id = ${expAttempt.childId}::uuid FOR UPDATE`;
          const current = await transaction.practiceAttempt.findUnique({
            where: { id: expAttempt.id },
            select: { id: true, objectKey: true },
          });
          if (!current) return;
          const updated = await transaction.practiceAttempt.updateMany({
            where: {
              id: expAttempt.id,
              status: { in: ['PENDING_UPLOAD', 'UPLOAD_FAILED'] },
              uploadDeadline: { lt: now },
              OR: [{ uploadToken: null }, { uploadLeaseUntil: { lt: now } }],
            },
            data: {
              status: 'EXPIRED',
              errorCode: 'UPLOAD_EXPIRED',
              objectKey: null,
              uploadToken: null,
              uploadLeaseUntil: null,
              completedAt: now,
            },
          });
          if (updated.count > 0 && current.objectKey) {
            await this.scheduleCleanup(transaction, current.objectKey);
          }
          if (updated.count > 0) {
            affectedSessions.set(expAttempt.sessionId, expAttempt.childId);
          }
        });
      }
      for (const [sessionId, childId] of affectedSessions.entries()) {
        await this.reconcileAttemptSession(sessionId, childId).catch(() => undefined);
      }
    } catch {
      // Isolate session/attempt state maintenance from transient database contention
    }
    try {
      const attempts = await this.db.practiceAttempt.findMany({ where: { status: 'QUEUED' }, take: 20, orderBy: { createdAt: 'asc' } });
      for (const attempt of attempts) {
        const parsedJob = SpeechJob.safeParse({ schemaVersion: 1, attemptId: attempt.id, childId: attempt.childId, dataEpoch: attempt.dataEpoch, correlationId: attempt.correlationId });
        if (!parsedJob.success) continue;
        const jobId = attempt.id + '-' + attempt.dataEpoch;
        if (typeof (this.queue as { getJob?: unknown }).getJob === 'function') {
          const existingJob = await this.queue.getJob(jobId);
          if (existingJob) {
            if (typeof existingJob.isFailed === 'function' && (await existingJob.isFailed())) {
              await existingJob.retry().catch(() => undefined);
            }
            continue;
          }
        }
        await this.queue.add('evaluate', parsedJob.data, { jobId, attempts: 3, backoff: { type: 'exponential', delay: 1000 }, removeOnComplete: { age: 86400, count: 500 }, removeOnFail: { age: 86400, count: 1000 } });
      }
    } catch {
      // Isolate Redis queue outage so S3 cleanup and retention still proceed
    }
    try {
      const recheckMs = Math.max(10_000, Number(process.env.CLEANUP_RECHECK_MS) || 60_000);
      const pending = await this.db.cleanupTask.findMany({ where: { completedAt: null }, orderBy: { createdAt: 'asc' }, take: 20 });
      const rechecks = await this.db.cleanupTask.findMany({ where: { completedAt: { lt: new Date(now.getTime() - recheckMs) } }, orderBy: { completedAt: 'asc' }, take: 20 });
      const cleanupCandidates = new Map([...pending, ...rechecks].map(cleanup => [cleanup.id, cleanup]));
      for (const cleanup of cleanupCandidates.values()) {
        try {
          await this.storage.send(
            new DeleteObjectCommand({ Bucket: this.bucket, Key: cleanup.objectKey }),
            { abortSignal: AbortSignal.timeout(10_000) },
          );
          try {
            await this.storage.send(
              new HeadObjectCommand({ Bucket: this.bucket, Key: cleanup.objectKey }),
              { abortSignal: AbortSignal.timeout(10_000) },
            );
            throw new Error('PURGE_NOT_VERIFIED');
          } catch (error) {
            if (!(error && typeof error === 'object' && '$metadata' in error && (error.$metadata as { httpStatusCode?: number }).httpStatusCode === 404)) throw error;
          }
          await this.db.cleanupTask.updateMany({ where: { id: cleanup.id, generation: cleanup.generation, completedAt: cleanup.completedAt }, data: { completedAt: now } });
        } catch {
          // Isolate single-object S3 failure so remaining CleanupTasks in batch still execute
        }
      }
    } catch {
      // Isolate S3 storage outage so DB state transitions and queue dispatch still proceed
    }
    const shouldRunRetention =
      nowOverride !== undefined ||
      now.getTime() - (this.lastAutoRetentionAtMs ?? 0) >= 300_000;
    if (shouldRunRetention) {
      if (nowOverride === undefined) {
        this.lastAutoRetentionAtMs = now.getTime();
      }
      try {
        await this.runRetention(now);
      } catch {
        // Isolate retention sweep from blocking dispatch loop
      }
    }
  }

  async claim(payload: SpeechJobPayload) {
    return this.db.$transaction(async transaction => {
      await transaction.$queryRaw`SELECT id FROM "ChildProfile" WHERE id = ${payload.childId}::uuid FOR UPDATE`;
      const child = await transaction.childProfile.findUnique({ where: { id: payload.childId } });
      const attempt = await transaction.practiceAttempt.findUnique({ where: { id: payload.attemptId } });
      if (
        !attempt ||
        !attempt.objectKey ||
        !child ||
        child.deletedAt ||
        !child.consentActive ||
        (child.ageBand === '7-8' && !child.assentGrantedAt) ||
        child.dataEpoch !== payload.dataEpoch ||
        attempt.dataEpoch !== payload.dataEpoch ||
        attempt.childId !== payload.childId ||
        TERMINAL_STATES.has(attempt.status)
      ) {
        return null;
      }
      if (!['QUEUED', 'PROCESSING'].includes(attempt.status)) return null;
      if ((await this.reconcileSession(transaction, attempt.sessionId)).state !== 'ACTIVE') return null;
      if (attempt.status === 'PROCESSING' && attempt.leaseUntil && attempt.leaseUntil > new Date()) throw new ApiError('LEASE_BUSY', 503);
      const leaseToken = randomUUID();
      return transaction.practiceAttempt.update({ where: { id: attempt.id }, data: { status: 'PROCESSING', leaseToken, leaseUntil: new Date(Date.now() + CLAIM_LEASE_MS) } });
    });
  }

  async reconcileAttemptSession(sessionId: string, childId: string) {
    return this.db.$transaction(async transaction => {
      await transaction.$queryRaw`SELECT id FROM "ChildProfile" WHERE id = ${childId}::uuid FOR UPDATE`;
      return this.reconcileSession(transaction, sessionId);
    });
  }

  async finalize(attemptId: string, leaseToken: string, result: Transcription) {
    const initial = await this.db.practiceAttempt.findUnique({ where: { id: attemptId } });
    if (!initial) return false;
    return this.db.$transaction(async transaction => {
      await transaction.$queryRaw`SELECT id FROM "ChildProfile" WHERE id = ${initial.childId}::uuid FOR UPDATE`;
      const child = await transaction.childProfile.findUnique({ where: { id: initial.childId } });
      const attempt = await transaction.practiceAttempt.findUniqueOrThrow({ where: { id: attemptId } });
      if (!canFinalizeResult(child, attempt, leaseToken, new Date())) return false;
      if ((await this.reconcileSession(transaction, attempt.sessionId)).state !== 'ACTIVE') return false;
      const snapshot = safeParseExerciseSnapshot(attempt.snapshot);
      const rawAccepted = (attempt.snapshot as { acceptedAnswers?: unknown } | null)?.acceptedAnswers;
      const acceptedAnswers = snapshot?.acceptedAnswers ?? (Array.isArray(rawAccepted) ? rawAccepted.filter((v): v is string => typeof v === 'string' && v.trim().length > 0) : []);
      const now = new Date();
      if (acceptedAnswers.length === 0) {
        if (typeof (transaction.practiceAttempt as { updateMany?: unknown }).updateMany === 'function') {
          await transaction.practiceAttempt.updateMany({
            where: { id: attemptId, status: 'PROCESSING', leaseToken },
            data: { status: 'FAILED', errorCode: 'INVALID_SNAPSHOT', completedAt: now, leaseToken: null, leaseUntil: null },
          });
        } else {
          await transaction.practiceAttempt.update({
            where: { id: attemptId },
            data: { status: 'FAILED', errorCode: 'INVALID_SNAPSHOT', completedAt: now, leaseToken: null, leaseUntil: null },
          });
        }
        await this.reconcileSession(transaction, attempt.sessionId);
        return false;
      }
      const { usable, errorCode } = classifySpeechOutcome(result);
      const evaluation = usable ? evaluateTranscript({ transcript: result.transcript!, acceptedAnswers, recognitionConfidence: result.recognitionConfidence }) : null;
      if (typeof (transaction.practiceAttempt as { updateMany?: unknown }).updateMany === 'function') {
        const updated = await transaction.practiceAttempt.updateMany({
          where: { id: attemptId, status: 'PROCESSING', leaseToken },
          data: { status: usable ? 'COMPLETED' : 'REJECTED', errorCode, evaluation: evaluation ?? Prisma.DbNull, speech: result as unknown as Prisma.InputJsonValue, completedAt: now, leaseToken: null, leaseUntil: null },
        });
        if (updated.count !== 1) return false;
      } else {
        await transaction.practiceAttempt.update({
          where: { id: attemptId },
          data: { status: usable ? 'COMPLETED' : 'REJECTED', errorCode, evaluation: evaluation ?? Prisma.DbNull, speech: result as unknown as Prisma.InputJsonValue, completedAt: now, leaseToken: null, leaseUntil: null },
        });
      }
      await this.reconcileSession(transaction, attempt.sessionId);
      return true;
    });
  }

  async rejectInvalidAudio(attemptId: string, leaseToken: string) {
    const initial = await this.db.practiceAttempt.findUnique({ where: { id: attemptId } });
    if (!initial) return false;
    return this.db.$transaction(async transaction => {
      await transaction.$queryRaw`SELECT id FROM "ChildProfile" WHERE id = ${initial.childId}::uuid FOR UPDATE`;
      const child = await transaction.childProfile.findUnique({ where: { id: initial.childId } });
      const attempt = await transaction.practiceAttempt.findUniqueOrThrow({ where: { id: attemptId } });
      const now = new Date();
      if (!canFinalizeResult(child, attempt, leaseToken, now)) return false;
      if ((await this.reconcileSession(transaction, attempt.sessionId)).state !== 'ACTIVE') return false;
      if (typeof (transaction.practiceAttempt as { updateMany?: unknown }).updateMany === 'function') {
        const updated = await transaction.practiceAttempt.updateMany({
          where: { id: attemptId, status: 'PROCESSING', leaseToken },
          data: { status: 'REJECTED', errorCode: 'INVALID_AUDIO', completedAt: now, leaseToken: null, leaseUntil: null },
        });
        if (updated.count !== 1) return false;
      } else {
        await transaction.practiceAttempt.update({
          where: { id: attemptId },
          data: { status: 'REJECTED', errorCode: 'INVALID_AUDIO', completedAt: now, leaseToken: null, leaseUntil: null },
        });
      }
      await this.reconcileSession(transaction, attempt.sessionId);
      return true;
    });
  }

  private formatGameSession(row: {
    id: string;
    childId: string;
    dataEpoch: number;
    clientSessionKey: string;
    gameType: string;
    mode: string;
    targetsSeen: number;
    targetsCompleted: number;
    starsEarned: number;
    soloVoiceTriggers: number;
    aiExactCount?: number;
    aiCloseCount?: number;
    aiRetryCount?: number;
    curriculumStage?: string | null;
    adultExactCount: number;
    adultCloseCount: number;
    adultRetryCount: number;
    techIssueCount: number;
    lnLevel?: string | null;
    lnTargetHeardCount?: number;
    lnFoilHeardCount?: number;
    lnUnsureCount?: number;
    lnParentConfirmedCount?: number;
    lnDirectionLtoN?: number;
    lnDirectionNtoL?: number;
    lnListeningCorrect?: number;
    lnListeningTotal?: number;
    lnTargetNCorrect?: number;
    lnTargetNTotal?: number;
    lnTargetLCorrect?: number;
    lnTargetLTotal?: number;
    durationSec: number;
    completed: boolean;
    startedAt: Date;
    completedAt: Date | null;
  }) {
    return GameSessionResponse.parse({
      id: row.id,
      childId: row.childId,
      dataEpoch: row.dataEpoch,
      clientSessionKey: row.clientSessionKey,
      gameType: row.gameType,
      mode: row.mode,
      targetsSeen: row.targetsSeen,
      targetsCompleted: row.targetsCompleted,
      starsEarned: row.starsEarned,
      soloVoiceTriggers: row.soloVoiceTriggers,
      ...(row.aiExactCount !== undefined ? { aiExactCount: row.aiExactCount } : {}),
      ...(row.aiCloseCount !== undefined ? { aiCloseCount: row.aiCloseCount } : {}),
      ...(row.aiRetryCount !== undefined ? { aiRetryCount: row.aiRetryCount } : {}),
      ...(row.curriculumStage !== undefined ? { curriculumStage: row.curriculumStage } : {}),
      adultExactCount: row.adultExactCount,
      adultCloseCount: row.adultCloseCount,
      adultRetryCount: row.adultRetryCount,
      techIssueCount: row.techIssueCount,
      ...(row.lnLevel !== undefined ? { lnLevel: row.lnLevel } : {}),
      ...(row.lnTargetHeardCount !== undefined ? { lnTargetHeardCount: row.lnTargetHeardCount } : {}),
      ...(row.lnFoilHeardCount !== undefined ? { lnFoilHeardCount: row.lnFoilHeardCount } : {}),
      ...(row.lnUnsureCount !== undefined ? { lnUnsureCount: row.lnUnsureCount } : {}),
      ...(row.lnParentConfirmedCount !== undefined ? { lnParentConfirmedCount: row.lnParentConfirmedCount } : {}),
      ...(row.lnDirectionLtoN !== undefined ? { lnDirectionLtoN: row.lnDirectionLtoN } : {}),
      ...(row.lnDirectionNtoL !== undefined ? { lnDirectionNtoL: row.lnDirectionNtoL } : {}),
      ...(row.lnListeningCorrect !== undefined ? { lnListeningCorrect: row.lnListeningCorrect } : {}),
      ...(row.lnListeningTotal !== undefined ? { lnListeningTotal: row.lnListeningTotal } : {}),
      ...(row.lnTargetNCorrect !== undefined ? { lnTargetNCorrect: row.lnTargetNCorrect } : {}),
      ...(row.lnTargetNTotal !== undefined ? { lnTargetNTotal: row.lnTargetNTotal } : {}),
      ...(row.lnTargetLCorrect !== undefined ? { lnTargetLCorrect: row.lnTargetLCorrect } : {}),
      ...(row.lnTargetLTotal !== undefined ? { lnTargetLTotal: row.lnTargetLTotal } : {}),
      durationSec: row.durationSec,
      completed: row.completed,
      startedAt: row.startedAt.toISOString(),
      completedAt: row.completedAt ? row.completedAt.toISOString() : null,
    });
  }

  async gameContent(childId: string, userId: string, rawQuery: unknown = {}) {
    const query = GameContentQuery.parse(rawQuery ?? {});
    const explicitIds = (query.exerciseIds ?? '')
      .split(',')
      .map(s => s.trim())
      .filter(s => z.string().uuid().safeParse(s).success)
      .slice(0, 12);

    const unitFilter =
      query.game === 'G2'
        ? 'WORD'
        : query.game === 'G3'
          ? { in: ['WORD', 'PHRASE', 'SENTENCE'] }
          : { in: ['WORD', 'PHRASE'] };

    const isEligibleForGame = (row: {
      contentUnit: string;
      targetText: string;
      modelAudio: string | null;
      status?: string | null;
      mediaSource?: string | null;
    }) => {
      if (row.status && row.status !== 'APPROVED') return false;
      if (row.mediaSource === 'SYNTHETIC_TTS') return false;
      if (!row.modelAudio || !row.modelAudio.trim()) return false;
      const audioPath = row.modelAudio.trim();
      const normalizedAudio = LOOPBACK_SMOKE_AUDIO_RE.test(audioPath)
        ? audioPath
        : canonicalizePublicAssetPath(audioPath);
      if (!normalizedAudio || normalizedAudio === '/model-cat.wav') return false;
      if (!this.hasPublicAsset(audioPath)) return false;
      const syllables = row.targetText
        .trim()
        .split(/\s+/)
        .filter(Boolean).length;
      if (query.game === 'G2') {
        return row.contentUnit === 'WORD' && syllables >= 1 && syllables <= 2;
      }
      if (query.game === 'G3') {
        return syllables >= 1 && syllables <= 10;
      }
      return (
        (row.contentUnit === 'WORD' || row.contentUnit === 'PHRASE') &&
        syllables >= 1 &&
        syllables <= 4
      );
    };

    const preloadedWhere = buildChildEligibleExerciseWhere({
      modelAudio: { not: null },
      contentUnit: unitFilter,
    });
    const hasTopLevelExerciseFindMany =
      typeof (this.db as unknown as { exercise?: { findMany?: unknown } })?.exercise?.findMany ===
      'function';
    const preloadedEligibleRows = hasTopLevelExerciseFindMany
      ? (
          await this.db.exercise.findMany({
            where: preloadedWhere,
            take: 4050,
            orderBy: [{ approvalTier: 'asc' }, { difficulty: 'asc' }, { id: 'asc' }],
          })
        ).filter(isEligibleForGame)
      : null;
    const preloadedById = preloadedEligibleRows
      ? new Map(preloadedEligibleRows.map(r => [r.id, r]))
      : null;

    const txState = await this.runReadOnlyTx(async transaction => {
      const child = await this.requireViewer(transaction, childId, userId);
      this.assertChildAssentIfRequired(child);

      const plan = await transaction.practicePlanRevision.findFirst({
        where: { childId: child.id, dataEpoch: child.dataEpoch },
        orderBy: { revision: 'desc' },
      });
      const planIds: string[] = [...explicitIds];
      if (plan?.pinnedExerciseId && !planIds.includes(plan.pinnedExerciseId)) {
        planIds.push(plan.pinnedExerciseId);
      }
      if (plan?.exerciseIds) {
        for (const eid of plan.exerciseIds) {
          if (!planIds.includes(eid)) planIds.push(eid);
        }
      }

      const baseWhere = buildChildEligibleExerciseWhere({
        ageBands: { has: child.ageBand },
        modelAudio: { not: null },
        contentUnit: unitFilter,
      });

      if (!preloadedEligibleRows || !preloadedById) {
        const fallbackPlanRows =
          planIds.length > 0
            ? await transaction.exercise.findMany({
                where: { ...baseWhere, id: { in: planIds } },
              })
            : [];
        const fallbackCandidateRows = await transaction.exercise.findMany({
          where: {
            ...baseWhere,
            ...(planIds.length > 0 ? { id: { notIn: planIds } } : {}),
          },
          take: 4000,
          orderBy: [{ approvalTier: 'asc' }, { difficulty: 'asc' }, { id: 'asc' }],
        });
        return {
          child,
          plan,
          planIds,
          extraPlanRows: [] as typeof fallbackPlanRows,
          fallbackPlanRows,
          fallbackCandidateRows,
        };
      }

      const missingPlanIds = planIds.filter(id => !preloadedById.has(id));
      const extraPlanRows =
        missingPlanIds.length > 0
          ? await transaction.exercise.findMany({
              where: { ...baseWhere, id: { in: missingPlanIds } },
            })
          : [];
      return {
        child,
        plan,
        planIds,
        extraPlanRows,
        fallbackPlanRows: null,
        fallbackCandidateRows: null,
      };
    });

    const { child, plan, planIds } = txState;
    const matchesChildAge = (row: {
      ageBands?: unknown;
      approved?: unknown;
      enabled?: unknown;
    }): boolean => {
      if (typeof row.approved === 'boolean' && !row.approved) return false;
      if (typeof row.enabled === 'boolean' && !row.enabled) return false;
      if (Array.isArray(row.ageBands)) {
        return row.ageBands.includes(child.ageBand);
      }
      return true;
    };

    const planIdSet = new Set(planIds);
    let planRows: NonNullable<typeof preloadedEligibleRows>;
    let candidateRows: NonNullable<typeof preloadedEligibleRows>;
    if (preloadedEligibleRows && preloadedById) {
      const ageMatchedPreloaded = preloadedEligibleRows.filter(matchesChildAge);
      const extraEligiblePlan = txState.extraPlanRows
        .filter(matchesChildAge)
        .filter(isEligibleForGame);
      planRows = [
        ...ageMatchedPreloaded.filter(r => planIdSet.has(r.id)),
        ...extraEligiblePlan,
      ];
      candidateRows = ageMatchedPreloaded
        .filter(r => !planIdSet.has(r.id))
        .slice(0, 4000);
    } else {
      planRows = (txState.fallbackPlanRows ?? []).filter(matchesChildAge);
      candidateRows = (txState.fallbackCandidateRows ?? []).filter(matchesChildAge);
    }

    {

      const planRowMap = new Map(
        planRows.filter(isEligibleForGame).map(r => [r.id, r])
      );
      const orderedPlanRows = planIds
        .map(id => planRowMap.get(id))
        .filter((r): r is NonNullable<typeof r> => Boolean(r));
      const eligibleRandomRows = candidateRows.filter(isEligibleForGame);

      const totalAvailable = orderedPlanRows.length + eligibleRandomRows.length;
      if (totalAvailable < 5) {
        return GameContentResponse.parse({
          childId: child.id,
          dataEpoch: child.dataEpoch,
          gameType: query.game,
          available: false,
          reason: GAME_MESSAGES.unavailableDefaultReason,
          items: [],
        });
      }

      const vnDayKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());
      const seedPrefix = `${child.id}:${child.dataEpoch}:${vnDayKey}:${query.game}:${query.pair ?? 'ALL'}:${query.stage ?? 'ALL'}`;
      const sortedRandomRows = [...eligibleRandomRows].sort((a, b) =>
        deterministicCandidateKey(seedPrefix, a.slug ?? a.id).localeCompare(
          deterministicCandidateKey(seedPrefix, b.slug ?? b.id)
        )
      );

      const explicitIdSet = new Set(explicitIds);
      const pinnedId = plan?.pinnedExerciseId ?? null;
      // G1 ("Phi Đội Nón Lá") defaults to L/N minimal-pair focus unless caller explicitly requested 'ALL' or another pair
      const pairFilter =
        query.pair === 'ALL'
          ? null
          : query.pair
            ? query.pair
            : query.game === 'G1' && explicitIds.length === 0
              ? 'l/n'
              : null;
      const stageFilter = query.stage ?? null;
      const lnTierFilter = query.lnTier ?? null;
      const isYoungerBand = child.ageBand === '4-6';

      const CODA_PAIR_FILTERS: ReadonlySet<string> = new Set(['n/ng', 't/c', 'm/p']);
      const pairFilterStr: string | null = pairFilter ? String(pairFilter) : null;
      const matchesRequestedPair = (r: {
        targetText: string;
        phonologicalPair?: string | null;
        minimalPairText?: string | null;
      }): boolean => {
        if (!pairFilterStr) return true;
        const explicitPair = (r.phonologicalPair ?? '').trim().toLowerCase();
        if (explicitPair === pairFilterStr) return true;
        if (pairFilterStr === 'final_coda') {
          return isFinalConsonantFocusedExercise(r);
        }
        if (pairFilterStr === 'tone') {
          // R5 P2-6: pair=tone matches ONLY explicit tone-focused exercises (hỏi/ngã or tone minimal pairs),
          // never arbitrary marked-tone words.
          return isToneFocusedExercise(r);
        }
        if (CODA_PAIR_FILTERS.has(pairFilterStr)) {
          return matchesExercisePhonemeGroup10(r, pairFilterStr as 'n/ng' | 't/c' | 'm/p');
        }
        return matchesPhonologicalPairGroup(r.targetText, pairFilter as never);
      };

      const matchingPairTotal =
        pairFilter !== null
          ? orderedPlanRows.filter(matchesRequestedPair).length +
          sortedRandomRows.filter(matchesRequestedPair).length
          : 0;
      const enforceStrictPairPool = pairFilter !== null && matchingPairTotal >= 5;

      const filteredPlanPool = enforceStrictPairPool
        ? orderedPlanRows.filter(r => explicitIdSet.has(r.id) || matchesRequestedPair(r))
        : orderedPlanRows;
      const filteredRandomPool = enforceStrictPairPool
        ? sortedRandomRows.filter(matchesRequestedPair)
        : sortedRandomRows;

      const partnerByTarget = new Map<string, (typeof eligibleRandomRows)[number]>();
      for (const r of [...orderedPlanRows, ...eligibleRandomRows]) {
        const normKey = normalizeVietnameseText(r.targetText).toLocaleLowerCase('vi-VN');
        if (normKey && !partnerByTarget.has(normKey)) {
          partnerByTarget.set(normKey, r);
        }
      }

      const rankRowPreference = <
        T extends {
          id: string;
          targetText: string;
          contentUnit: string;
          promptImage?: string | null;
          curriculumStage?: string | null;
          phonologicalPair?: string | null;
          dialoguePrompt?: string | null;
          minimalPairText?: string | null;
          minimalPairAudio?: string | null;
        },
      >(
        rows: T[],
        preserveExplicitAndPinned = false,
      ): T[] => {
        return [...rows].sort((a, b) => {
          let scoreA = 0;
          let scoreB = 0;
          if (preserveExplicitAndPinned) {
            if (explicitIdSet.has(a.id)) scoreA += 100;
            else if (pinnedId && a.id === pinnedId) scoreA += 50;
            if (explicitIdSet.has(b.id)) scoreB += 100;
            else if (pinnedId && b.id === pinnedId) scoreB += 50;
          }
          if (pairFilter) {
            const explicitA = (a.phonologicalPair ?? '').trim().toLowerCase();
            const explicitB = (b.phonologicalPair ?? '').trim().toLowerCase();
            if (pairFilterStr && explicitA === pairFilterStr) scoreA += 16;
            else if (matchesRequestedPair(a)) scoreA += 8;
            if (pairFilterStr && explicitB === pairFilterStr) scoreB += 16;
            else if (matchesRequestedPair(b)) scoreB += 8;
          }
          if (stageFilter) {
            if (inferCurriculumStage(a) === stageFilter) scoreA += 20;
            if (inferCurriculumStage(b) === stageFilter) scoreB += 20;
          }
          const sylA = a.targetText.trim().split(/\s+/).filter(Boolean).length;
          const sylB = b.targetText.trim().split(/\s+/).filter(Boolean).length;
          const truePairA = Boolean(a.minimalPairText && isTrueVietnameseMinimalPair(a.targetText, a.minimalPairText, 'l/n'));
          const truePairB = Boolean(b.minimalPairText && isTrueVietnameseMinimalPair(b.targetText, b.minimalPairText, 'l/n'));

          if (lnTierFilter === 'L0_DISCRIMINATION' || lnTierFilter === 'L2_MINIMAL_PAIR') {
            const partnerA = a.minimalPairText
              ? partnerByTarget.get(normalizeVietnameseText(a.minimalPairText).toLocaleLowerCase('vi-VN'))
              : undefined;
            const partnerB = b.minimalPairText
              ? partnerByTarget.get(normalizeVietnameseText(b.minimalPairText).toLocaleLowerCase('vi-VN'))
              : undefined;
            if (truePairA && (a.minimalPairAudio || partnerA?.modelAudio)) scoreA += 20;
            else if (truePairA) scoreA += 12;
            if (truePairB && (b.minimalPairAudio || partnerB?.modelAudio)) scoreB += 20;
            else if (truePairB) scoreB += 12;
            if (a.promptImage?.startsWith('/illustrations/ln-v1/')) scoreA += 6;
            if (b.promptImage?.startsWith('/illustrations/ln-v1/')) scoreB += 6;
          } else if (lnTierFilter === 'L1_WORD') {
            if (a.contentUnit === 'WORD' && sylA <= 2) scoreA += 12;
            if (b.contentUnit === 'WORD' && sylB <= 2) scoreB += 12;
            if (a.promptImage?.startsWith('/illustrations/ln-v1/')) scoreA += 4;
            if (b.promptImage?.startsWith('/illustrations/ln-v1/')) scoreB += 4;
          } else if (lnTierFilter === 'L3_PHRASE') {
            if ((a.contentUnit === 'PHRASE' || a.contentUnit === 'SENTENCE') && sylA >= 2 && sylA <= 5) scoreA += 12;
            if ((b.contentUnit === 'PHRASE' || b.contentUnit === 'SENTENCE') && sylB >= 2 && sylB <= 5) scoreB += 12;
          } else if (query.game === 'G1' || query.game === 'G2') {
            if (truePairA) scoreA += 6;
            else if (a.minimalPairText) scoreA += 2;
            if (truePairB) scoreB += 6;
            else if (b.minimalPairText) scoreB += 2;
            if (query.game === 'G2') {
              const markedToneRe = /[áàảãạấầẩẫậắằẳẵặéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]/iu;
              if (markedToneRe.test(a.targetText)) scoreA += 14;
              if (markedToneRe.test(b.targetText)) scoreB += 14;
              if (a.promptImage && !a.promptImage.includes('island-stage')) scoreA += 8;
              if (b.promptImage && !b.promptImage.includes('island-stage')) scoreB += 8;
            }
          } else if (query.game === 'G3') {
            const branchesA = (a as { storyBranches?: unknown }).storyBranches;
            const branchesB = (b as { storyBranches?: unknown }).storyBranches;
            if (Array.isArray(branchesA) && branchesA.length >= 2) scoreA += 28;
            if (Array.isArray(branchesB) && branchesB.length >= 2) scoreB += 28;
            if (isYoungerBand) {
              if (sylA >= 2 && sylA <= 3) scoreA += 10;
              else if (sylA <= 4) scoreA += 4;
              if (sylB >= 2 && sylB <= 3) scoreB += 10;
              else if (sylB <= 4) scoreB += 4;
            } else {
              if (a.contentUnit === 'SENTENCE' || a.dialoguePrompt) scoreA += 3;
              else if (a.contentUnit === 'PHRASE') scoreA += 2;
              if (b.contentUnit === 'SENTENCE' || b.dialoguePrompt) scoreB += 3;
              else if (b.contentUnit === 'PHRASE') scoreB += 2;
            }
          }
          return scoreB - scoreA;
        });
      };

      const hasStoryBranchesRow = (r: unknown): boolean => {
        const sb = (r as { storyBranches?: unknown }).storyBranches;
        return Array.isArray(sb) && sb.length >= 2;
      };
      const isMultiSyllableStoryRow = (r: { contentUnit: string; targetText: string; dialoguePrompt?: string | null; curriculumStage?: string | null }) => {
        if (stageFilter && inferCurriculumStage(r) === stageFilter) {
          return true;
        }
        if (hasStoryBranchesRow(r)) {
          return true;
        }
        if (isYoungerBand) {
          const syl = r.targetText.trim().split(/\s+/).filter(Boolean).length;
          return syl >= 2 && syl <= 4;
        }
        return r.contentUnit === 'SENTENCE' || r.contentUnit === 'PHRASE' || Boolean(r.dialoguePrompt);
      };
      const isTrueLnPairRow = (r: { targetText: string; minimalPairText?: string | null }) =>
        Boolean(r.minimalPairText && isTrueVietnameseMinimalPair(r.targetText, r.minimalPairText, 'l/n'));
      const isShortLnPhraseRow = (r: { contentUnit: string; targetText: string }) => {
        const syl = r.targetText.trim().split(/\s+/).filter(Boolean).length;
        return (r.contentUnit === 'PHRASE' || r.contentUnit === 'SENTENCE') && syl >= 2 && syl <= 5;
      };
      const isMarkedToneObjectRow = (r: { targetText: string; promptImage?: string | null }) =>
        /[áàảãạấầẩẫậắằẳẵặéèẻẽẹếềểễệíìỉĩịóòỏõọốồổỗộớờởỡợúùủũụứừửữựýỳỷỹỵ]/iu.test(r.targetText) &&
        Boolean(r.promptImage && !r.promptImage.includes('island-stage'));
      const storyRichRandomCount =
        query.game === 'G3' ? filteredRandomPool.filter(isMultiSyllableStoryRow).length : 0;
      const markedToneRandomCount =
        query.game === 'G2' ? filteredRandomPool.filter(isMarkedToneObjectRow).length : 0;
      const trueLnRandomCount =
        lnTierFilter === 'L0_DISCRIMINATION' || lnTierFilter === 'L2_MINIMAL_PAIR'
          ? filteredRandomPool.filter(isTrueLnPairRow).length
          : 0;
      const phraseLnRandomCount =
        lnTierFilter === 'L3_PHRASE' ? filteredRandomPool.filter(isShortLnPhraseRow).length : 0;
      const effectivePlanSource =
        query.game === 'G3' && explicitIds.length === 0 && storyRichRandomCount >= 5
          ? filteredPlanPool.filter(r => r.id === pinnedId || isMultiSyllableStoryRow(r))
          : query.game === 'G2' && explicitIds.length === 0 && markedToneRandomCount >= 5
            ? filteredPlanPool.filter(isMarkedToneObjectRow)
            : (lnTierFilter === 'L0_DISCRIMINATION' || lnTierFilter === 'L2_MINIMAL_PAIR') &&
              explicitIds.length === 0 &&
              trueLnRandomCount >= 5
              ? filteredPlanPool.filter(isTrueLnPairRow)
              : lnTierFilter === 'L3_PHRASE' && explicitIds.length === 0 && phraseLnRandomCount >= 5
                ? filteredPlanPool.filter(isShortLnPhraseRow)
                : filteredPlanPool;

      const prioritizedPlan = rankRowPreference(effectivePlanSource, true);
      const prioritizedRandom = rankRowPreference(filteredRandomPool, false);

      const targetDeckSize = lnTierFilter === 'L0_DISCRIMINATION' ? 10 : 8;
      const planLimit =
        lnTierFilter && explicitIds.length === 0
          ? 2
          : explicitIds.length > 0
            ? Math.min(targetDeckSize, prioritizedPlan.length)
            : 5;
      const selectedPlan = prioritizedPlan.slice(0, planLimit);
      const neededRandom = Math.max(0, targetDeckSize - selectedPlan.length);
      const selectedRandom = prioritizedRandom.slice(0, neededRandom);

      const sanitizeGamePromptImage = (rawImg: string | null | undefined, targetText: string): string | null => {
        if (!rawImg || !rawImg.trim()) return null;
        if (!this.hasPublicAsset(rawImg)) return null;
        const canonical = canonicalizePublicAssetPath(rawImg);
        if (!canonical || isMismatchedSingleConceptFixture(canonical, targetText)) return null;
        return canonical;
      };

      const toGameItem = (
        row: (typeof selectedPlan)[number],
        source: 'PLAN' | 'RANDOM',
      ) => {
        const r = row as Record<string, unknown>;
        const pairKey =
          (typeof r.phonologicalPair === 'string' && r.phonologicalPair !== 'other'
            ? r.phonologicalPair
            : detectPhonologicalPairGroup(row.targetText)) || 'other';
        const cue =
          DEFAULT_ARTICULATORY_CUES_BY_PAIR[pairKey] ?? DEFAULT_ARTICULATORY_CUES_BY_PAIR.other!;
        const unit =
          row.contentUnit === 'SENTENCE'
            ? ('SENTENCE' as const)
            : row.contentUnit === 'PHRASE'
              ? ('PHRASE' as const)
              : ('WORD' as const);
        const rawMinimalPair = (r.minimalPairText as string | null | undefined) ?? null;
        const foilInfo = pairKey === 'l/n' ? deriveLnMinimalFoil(row.targetText, rawMinimalPair) : null;
        const partnerLookupText = foilInfo?.foilText ?? rawMinimalPair;
        const partnerRow = partnerLookupText
          ? partnerByTarget.get(normalizeVietnameseText(partnerLookupText).toLocaleLowerCase('vi-VN'))
          : undefined;
        const rawMinimalAudio =
          ((r.minimalPairAudio as string | null | undefined) ?? partnerRow?.modelAudio) ?? null;
        const rawMinimalImage =
          ((r.minimalPairImage as string | null | undefined) ?? partnerRow?.promptImage) ?? null;
        const validMinimalAudio =
          rawMinimalAudio && this.hasPublicAsset(rawMinimalAudio)
            ? canonicalizePublicAssetPath(rawMinimalAudio)
            : null;
        const validMinimalImage = sanitizeGamePromptImage(
          rawMinimalImage,
          partnerRow?.targetText ?? partnerLookupText ?? '',
        );
        const validSouthernAudio = this.sanitizeSouthernAudio(
          r.southernModelAudio as string | null | undefined,
        );
        const validStoryBranches = this.sanitizeExerciseStoryBranches(r.storyBranches);
        const directional =
          pairKey === 'l/n' && foilInfo
            ? buildLnParentDirectionalTip(null, foilInfo.targetInitial)
            : null;
        return {
          exerciseId: row.id,
          targetText: row.targetText,
          contentUnit: unit,
          topic: row.topic || 'general',
          modelAudio: row.modelAudio!,
          promptImage: sanitizeGamePromptImage(row.promptImage, row.targetText),
          source,
          curriculumStage: inferCurriculumStage({
            contentUnit: row.contentUnit,
            targetText: row.targetText,
            minimalPairText: rawMinimalPair,
            dialoguePrompt: (r.dialoguePrompt as string | null | undefined) ?? null,
            curriculumStage: (r.curriculumStage as string | null | undefined) ?? null,
          }),
          phonologicalPair: pairKey,
          minimalPairText: foilInfo?.foilText ?? rawMinimalPair,
          minimalPairAudio: validMinimalAudio,
          minimalPairImage: validMinimalImage,
          ...(r.southernModelAudio !== undefined
            ? { southernModelAudio: validSouthernAudio }
            : {}),
          ...(validStoryBranches !== undefined ? { storyBranches: validStoryBranches } : {}),
          isTrueMinimalPair: Boolean(
            rawMinimalPair && isTrueVietnameseMinimalPair(row.targetText, rawMinimalPair, 'l/n'),
          ),
          ...(lnTierFilter ? { lnTier: lnTierFilter } : {}),
          dialoguePrompt: (r.dialoguePrompt as string | null | undefined) ?? null,
          articulatoryTip: directional ? directional.tip : `${cue.tonguePlacement} ${cue.airflowGuide}`,
          mouthAsset4d: directional ? directional.mouthAsset4d : cue.mouthAsset4d,
        };
      };

      const planItems = selectedPlan.map(row => toGameItem(row, 'PLAN'));
      const randomItems = selectedRandom.map(row => toGameItem(row, 'RANDOM'));
      let items = [...planItems, ...randomItems];
      if (pairFilter && explicitIds.length === 0 && !enforceStrictPairPool) {
        const rawRowById = new Map(
          [...selectedPlan, ...selectedRandom].map(r => [r.id, r] as const),
        );
        const sparseLeadRank = (it: (typeof items)[number]): number => {
          if (pinnedId && it.exerciseId === pinnedId) return 3;
          const rawRow = rawRowById.get(it.exerciseId);
          const explicitPair = (
            (rawRow?.phonologicalPair as string | null | undefined) ??
            it.phonologicalPair ??
            ''
          )
            .trim()
            .toLowerCase();
          if (pairFilterStr && explicitPair === pairFilterStr) return 2;
          if (
            matchesRequestedPair({
              targetText: it.targetText,
              phonologicalPair:
                (rawRow?.phonologicalPair as string | null | undefined) ?? it.phonologicalPair,
              minimalPairText: it.minimalPairText,
            })
          ) {
            return 1;
          }
          return 0;
        };
        items = items
          .map((item, idx) => ({ item, idx, rank: sparseLeadRank(item) }))
          .sort((a, b) => b.rank - a.rank || a.idx - b.idx)
          .map(entry => entry.item);
      }
      if (
        query.game === 'G3' &&
        explicitIds.length === 0 &&
        !(planItems[0]?.storyBranches && planItems[0].storyBranches.length >= 2)
      ) {
        const firstBranchIdx = randomItems.findIndex(
          it => it.storyBranches && it.storyBranches.length >= 2,
        );
        if (firstBranchIdx >= 0) {
          const leadBranch = randomItems[firstBranchIdx]!;
          const restRandom = randomItems.filter((_, idx) => idx !== firstBranchIdx);
          items = [leadBranch, ...planItems, ...restRandom].slice(0, targetDeckSize);
        }
      }

      return GameContentResponse.parse({
        childId: child.id,
        dataEpoch: child.dataEpoch,
        gameType: query.game,
        available: true,
        reason: null,
        items,
      });
    }
  }

  async evaluateGameVoiceTurn(
    childId: string,
    userId: string,
    audioBytes: Buffer,
    mimeType: string,
    rawQuery: unknown = {},
    correlationId?: string,
  ) {
    const resolvedCorrelationId = correlationId ?? randomUUID();
    if (!audioBytes.length) throw new ApiError('INVALID_AUDIO', 400);
    if (audioBytes.length > MAX_AUDIO_BYTES) throw new ApiError('PAYLOAD_TOO_LARGE', 413);
    const baseMime = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
    const allowedMimes = new Set([
      'audio/webm',
      'audio/mp4',
      'audio/x-m4a',
      'audio/m4a',
      'audio/wav',
      'audio/x-wav',
      'audio/ogg',
      'application/octet-stream',
    ]);
    if (!allowedMimes.has(baseMime)) throw new ApiError('UNSUPPORTED_MEDIA', 415);

    const parsedQuery = z
      .object({
        exerciseId: z.string().uuid().optional(),
        targetText: z.string().max(160).optional(),
        foilText: z.string().max(160).optional(),
        game: z.enum(['G1', 'G2', 'G3']).optional(),
        partial: z.enum(['0', '1', 'true', 'false']).optional(),
      })
      .parse(rawQuery ?? {});
    const isFastPartial = parsedQuery.partial === '1' || parsedQuery.partial === 'true';

    const context = await this.db.$transaction(async transaction => {
      const actor = await transaction.user.findUnique({
        where: { id: userId },
        select: { id: true, role: true, status: true },
      });
      const isAdminAll = Boolean(actor && actor.status === 'ACTIVE' && canRolePerform(actor.role, 'CHILD_ADMIN_ALL'));
      const child = isAdminAll
        ? await this.lockChild(transaction, childId)
        : await this.requireViewer(transaction, childId, userId);
      if (!child.consentActive) throw new ApiError('CONSENT_REQUIRED', 409);
      this.assertChildAssentIfRequired(child);
      let targetText = parsedQuery.targetText?.trim() ?? '';
      let explicitFoilText = parsedQuery.foilText?.trim() ?? '';
      let acceptedAnswers: string[] = targetText ? [targetText] : [];
      if (parsedQuery.exerciseId) {
        const ex = await transaction.exercise.findUnique({ where: { id: parsedQuery.exerciseId } });
        if (ex) {
          const requestedTargetNorm = targetText
            ? normalizeVietnameseText(targetText).toLocaleLowerCase('vi-VN')
            : '';
          const requestedTargetCanon = requestedTargetNorm
            ? canonicalizeVietnameseTextOrthography(requestedTargetNorm)
            : '';
          const rawBranches = Array.isArray((ex as { storyBranches?: unknown }).storyBranches)
            ? ((ex as { storyBranches?: unknown[] }).storyBranches ?? [])
            : [];
          const matchedBranch = requestedTargetNorm
            ? rawBranches.find((b): b is { targetText: string } => {
                if (!b || typeof b !== 'object') return false;
                const bt = (b as { targetText?: unknown }).targetText;
                if (typeof bt !== 'string' || bt.trim().length === 0) return false;
                const btNorm = normalizeVietnameseText(bt).toLocaleLowerCase('vi-VN');
                return (
                  btNorm === requestedTargetNorm ||
                  (Boolean(requestedTargetCanon) &&
                    canonicalizeVietnameseTextOrthography(btNorm) === requestedTargetCanon)
                );
              })
            : undefined;
          const baseAccepted = Array.isArray(ex.acceptedAnswers)
            ? ex.acceptedAnswers.filter((a): a is string => typeof a === 'string' && a.trim().length > 0)
            : [ex.targetText];

          if (matchedBranch) {
            targetText = matchedBranch.targetText;
            acceptedAnswers = Array.from(new Set([matchedBranch.targetText, ...baseAccepted]));
          } else {
            targetText = ex.targetText;
            if (!explicitFoilText && ex.minimalPairText) {
              explicitFoilText = ex.minimalPairText;
            }
            acceptedAnswers = baseAccepted;
          }
        }
      }
      return {
        ageBand: (child.ageBand === '7-8' ? '7-8' : '4-6') as AgeBandType,
        dialectMode: this.normalizeChildDialectMode(
          (child as { dialectMode?: unknown }).dialectMode,
        ),
        learnerProfile: normalizeLearnerProfile(
          (child as Record<string, unknown>).learnerProfile,
        ),
        targetText,
        explicitFoilText: explicitFoilText || null,
        acceptedAnswers,
      };
    });

    if (!context.targetText) {
      throw new ApiError('INVALID_INPUT', 400);
    }

    if ((this.activeGameVoiceTurns ?? 0) >= 4) {
      throw new ApiError('SPEECH_UNAVAILABLE', 503, 'MODEL_BUSY', 'MODEL_BUSY');
    }
    this.activeGameVoiceTurns = (this.activeGameVoiceTurns ?? 0) + 1;
    const derivedFoil = deriveLnMinimalFoil(context.targetText, context.explicitFoilText);
    const distinctExplicitFoil =
      context.explicitFoilText &&
        normalizeVietnameseText(context.explicitFoilText) !== normalizeVietnameseText(context.targetText)
        ? context.explicitFoilText.trim()
        : null;
    const phonologicalFoil =
      derivedFoil?.foilText ??
      distinctExplicitFoil ??
      derivePhonologicalMinimalFoil10Group(context.targetText, null);
    const candidateFoil = isFastPartial
      ? (phonologicalFoil ??
        deriveAnyFastPartialContrastFoil(context.targetText, distinctExplicitFoil))
      : phonologicalFoil;
    const useContrastEndpoint = Boolean(candidateFoil);

    let speechCall: Awaited<ReturnType<typeof callSpeechWithOptionalContrast>>;
    try {
      const speechBase = (process.env.SPEECH_URL ?? 'http://127.0.0.1:8001').replace(/\/+$/, '');
      const cleanMime = baseMime === 'application/octet-stream' ? 'audio/webm' : baseMime;
      const cleanTarget = normalizeVietnameseText(context.targetText);
      const timeoutMs = speechTimeoutMs(process.env.SPEECH_TIMEOUT_MS);

      const useQuickOnnx = isFastPartial || context.acceptedAnswers.length > 1;
      const quickCandidates = isFastPartial
        ? (candidateFoil
            ? [cleanTarget, candidateFoil]
            : Array.from(new Set([cleanTarget, ...context.acceptedAnswers])).slice(0, 6))
        : Array.from(
            new Set([
              cleanTarget,
              ...context.acceptedAnswers.map(a => normalizeVietnameseText(a)).filter(Boolean),
              ...(candidateFoil ? [candidateFoil] : []),
            ]),
          ).slice(0, 6);

      const onnxProbe = useQuickOnnx
        ? await tryCallCalibratedPronunciationQuick({
            speechBase,
            audioBytes,
            mimeType: cleanMime,
            candidates: quickCandidates.length > 0 ? quickCandidates : [cleanTarget],
            targetText: cleanTarget,
            learnerProfile: context.learnerProfile,
            ageBand: context.ageBand,
            correlationId: resolvedCorrelationId,
            timeoutMs,
            maxDurationSeconds: isFastPartial ? 4.5 : 12.0,
          })
        : await tryCallCalibratedPronunciationScore({
            speechBase,
            audioBytes,
            mimeType: cleanMime,
            targetText: cleanTarget,
            learnerProfile: context.learnerProfile,
            ageBand: context.ageBand,
            correlationId: resolvedCorrelationId,
            timeoutMs,
          });

      if (onnxProbe.kind === 'MODEL_BUSY') {
        throw new ApiError('SPEECH_UNAVAILABLE', 503, 'MODEL_BUSY', 'MODEL_BUSY');
      }
      if (onnxProbe.kind === 'INVALID_AUDIO') {
        throw new ApiError(
          'INVALID_AUDIO',
          422,
          onnxProbe.reasonCode,
          onnxProbe.reasonCode,
        );
      }
      if (onnxProbe.kind === 'CALIBRATED') {
        return mapCalibratedPronunciationToGameVoiceTurn({
          pronScore: onnxProbe.score,
          targetText: context.targetText,
          acceptedAnswers: context.acceptedAnswers,
          candidateFoil,
          derivedLnFoil: derivedFoil,
          ageBand: context.ageBand,
          dialectMode: context.dialectMode,
          game: parsedQuery.game,
          isFastPartial,
        });
      }

      try {
        speechCall = await callSpeechWithOptionalContrast({
          speechBase,
          audioBytes,
          mimeType: cleanMime,
          fileName: 'game-voice-turn',
          correlationId: resolvedCorrelationId,
          timeoutMs,
          targetCandidate: useContrastEndpoint ? context.targetText : null,
          foilCandidate: useContrastEndpoint ? candidateFoil : null,
          fastPartial: isFastPartial,
        });
      } catch {
        throw new ApiError('SPEECH_UNAVAILABLE', 503);
      }
    } finally {
      this.activeGameVoiceTurns = Math.max(0, (this.activeGameVoiceTurns ?? 1) - 1);
    }
    if (speechCall.status === 422) {
      throw new ApiError('INVALID_AUDIO', 422);
    }
    if (speechCall.status !== 200 || !speechCall.result) {
      throw new ApiError('SPEECH_UNAVAILABLE', 503);
    }

    const {
      speech,
      targetLogProb,
      foilLogProb,
      contrastMargin,
      targetWordLogProbs,
      foilWordLogProbs,
    } = speechCall.result;

    if (isFastPartial && speechCall.result.contrast !== null) {
      const fastEval = evaluateFastPartialAlignment({
        targetText: context.targetText,
        foilText: candidateFoil,
        speechDetected: speech.quality.code === 'OK' && speech.quality.speechDetected,
        targetLogProb,
        foilLogProb,
        contrastMargin,
        targetWordLogProbs,
        foilWordLogProbs,
      });

      if (fastEval.isTargetHeard) {
        const cleanTargetText = normalizeVietnameseText(context.targetText);
        const sanitizedTarget = sanitizeObservedTranscriptForCompanion(cleanTargetText);
        const alignment = analyzeVietnameseUtteranceAlignment(
          context.targetText,
          cleanTargetText,
          context.ageBand,
          context.acceptedAnswers,
          derivedFoil ? { focusPair: 'l/n' } : undefined,
        );
        const starsDelta = alignment.totalSyllableCount >= 3 ? 3 : 2;
        const childPrompt = derivedFoil
          ? buildLnChildFeedbackCopy({
            verdict: 'TARGET_HEARD',
            targetText: context.targetText,
            foilText: derivedFoil.foilText,
            isBothSidesMeaningful: derivedFoil.isBothSidesMeaningful,
          })
          : `Chích nghe rõ ${cleanTargetText} rồi!`;

        return GameVoiceTurnResponse.parse({
          outcome: 'BULLSEYE',
          rawTranscript: cleanTargetText,
          sanitizedTranscript: sanitizedTarget,
          matchedSyllableCount: alignment.matchedSyllableCount,
          closeSyllableCount: alignment.closeSyllableCount,
          totalSyllableCount: alignment.totalSyllableCount,
          starsDelta,
          pointsOutOf10: 10,
          detectedConfusionPair: null,
          focusVerdict: 'TARGET_HEARD',
          evidence: derivedFoil?.isBothSidesMeaningful ? 'ASR_CONTRAST' : 'ASR_WEAK',
          errorDirection: null,
          childPrompt,
          foilText: candidateFoil,
          contrastMargin,
          targetLogProb,
          foilLogProb,
          requiresAdultConfirm: false,
          articulatoryTip: alignment.articulatoryTip,
          mouthAsset4d: alignment.mouthAsset4d,
          syllables: alignment.syllables.map(s => ({
            index: s.index,
            targetSyllable: s.targetSyllable,
            observedSyllable: s.observedSyllable,
            status: s.status,
          })),
          latencyMs: speech.latencyMs,
          modelName: speech.provenance.model,
          prefixSpokenCount: fastEval.prefixSpokenCount,
          foilPrefixSpokenCount: fastEval.foilPrefixSpokenCount,
        });
      }

      if (fastEval.prefixSpokenCount > 0) {
        const partialRaw = fastEval.partialTranscript;
        const sanitizedPartial = sanitizeObservedTranscriptForCompanion(partialRaw);
        const alignment = analyzeVietnameseUtteranceAlignment(
          context.targetText,
          partialRaw,
          context.ageBand,
          context.acceptedAnswers,
          derivedFoil ? { focusPair: 'l/n' } : undefined,
        );
        return GameVoiceTurnResponse.parse({
          outcome: 'EFFORT_RETRY',
          rawTranscript: partialRaw,
          sanitizedTranscript: sanitizedPartial,
          matchedSyllableCount: alignment.matchedSyllableCount,
          closeSyllableCount: alignment.closeSyllableCount,
          totalSyllableCount: alignment.totalSyllableCount,
          starsDelta: 0,
          pointsOutOf10: 6,
          detectedConfusionPair: null,
          focusVerdict: 'UNSURE',
          evidence: 'ASR_WEAK',
          errorDirection: null,
          childPrompt: alignment.articulatoryTip,
          foilText: candidateFoil,
          contrastMargin,
          targetLogProb,
          foilLogProb,
          requiresAdultConfirm: false,
          articulatoryTip: alignment.articulatoryTip,
          mouthAsset4d: alignment.mouthAsset4d,
          syllables: alignment.syllables.map(s => ({
            index: s.index,
            targetSyllable: s.targetSyllable,
            observedSyllable: s.observedSyllable,
            status: s.status,
          })),
          latencyMs: speech.latencyMs,
          modelName: speech.provenance.model,
          prefixSpokenCount: fastEval.prefixSpokenCount,
          foilPrefixSpokenCount: fastEval.foilPrefixSpokenCount,
        });
      }

      if (speech.quality.code === 'OK' && speech.quality.speechDetected) {
        const emptyAlign = analyzeVietnameseUtteranceAlignment(
          context.targetText,
          '',
          context.ageBand,
          context.acceptedAnswers,
          derivedFoil ? { focusPair: 'l/n' } : undefined,
        );
        return GameVoiceTurnResponse.parse({
          outcome: 'EFFORT_RETRY',
          rawTranscript: null,
          sanitizedTranscript: null,
          matchedSyllableCount: 0,
          closeSyllableCount: 0,
          totalSyllableCount: emptyAlign.totalSyllableCount,
          starsDelta: 0,
          pointsOutOf10: 5,
          detectedConfusionPair: null,
          focusVerdict: 'UNSURE',
          evidence: 'ASR_WEAK',
          errorDirection: null,
          childPrompt: emptyAlign.articulatoryTip,
          foilText: candidateFoil,
          contrastMargin,
          targetLogProb,
          foilLogProb,
          requiresAdultConfirm: false,
          articulatoryTip: emptyAlign.articulatoryTip,
          mouthAsset4d: emptyAlign.mouthAsset4d,
          syllables: [],
          latencyMs: speech.latencyMs,
          modelName: speech.provenance.model,
        });
      }
    }
    const rawTranscript = speech.transcript?.trim() ?? '';
    const speechUsable = speech.quality.speechDetected && rawTranscript.length > 0;
    const sanitized = sanitizeObservedTranscriptForCompanion(rawTranscript);

    const extraDialect: { dialectMode?: DialectModeType } = {
      dialectMode: context.dialectMode,
    };
    const fused = fuseHybridLnVerdict({
      targetText: context.targetText,
      acceptedAnswers: context.acceptedAnswers,
      explicitFoilText:
        (!isFastPartial ? candidateFoil : phonologicalFoil) ?? context.explicitFoilText,
      rawTranscript,
      speechDetected: speechUsable,
      ageBand: context.ageBand,
      targetLogProb,
      foilLogProb,
      contrastMargin,
      targetWordLogProbs,
      foilWordLogProbs,
      ...extraDialect,
    });

    if (!speechUsable) {
      return GameVoiceTurnResponse.parse({
        outcome: 'NO_SPEECH',
        rawTranscript: null,
        sanitizedTranscript: null,
        matchedSyllableCount: 0,
        closeSyllableCount: 0,
        totalSyllableCount: context.targetText.trim().split(/\s+/).length,
        starsDelta: 0,
        pointsOutOf10: 0,
        detectedConfusionPair: null,
        focusVerdict: 'NO_SPEECH',
        evidence: null,
        errorDirection: null,
        childPrompt: fused.childPrompt,
        foilText: fused.foilText,
        contrastMargin: null,
        targetLogProb: null,
        foilLogProb: null,
        requiresAdultConfirm: false,
        articulatoryTip: fused.articulatoryTip,
        mouthAsset4d: fused.mouthAsset4d,
        syllables: [],
        latencyMs: speech.latencyMs,
        modelName: speech.provenance.model,
      });
    }

    const aiScore = computeEncouragingAiScore({
      targetText: context.targetText,
      acceptedAnswers: context.acceptedAnswers,
      jobStatus: 'COMPLETED',
      feedbackCode: fused.outcome === 'BULLSEYE' ? 'TARGET_MATCHED' : 'NEEDS_REVIEW',
      transcript: rawTranscript,
      speechDetected: true,
      hasAttempt: true,
    });
    const safePoints =
      fused.focusVerdict === 'FOIL_HEARD' || fused.focusVerdict === 'UNSURE'
        ? Math.min(aiScore.pointsOutOf10, 6)
        : aiScore.pointsOutOf10;

    return GameVoiceTurnResponse.parse({
      outcome: fused.outcome,
      rawTranscript,
      sanitizedTranscript: sanitized,
      matchedSyllableCount: fused.alignment.matchedSyllableCount,
      closeSyllableCount: fused.alignment.closeSyllableCount,
      totalSyllableCount: fused.alignment.totalSyllableCount,
      starsDelta: fused.starsDelta,
      pointsOutOf10: safePoints,
      detectedConfusionPair: fused.alignment.detectedConfusionPair,
      focusVerdict: fused.focusVerdict,
      evidence: fused.evidence,
      errorDirection: fused.errorDirection,
      childPrompt: fused.childPrompt,
      foilText: fused.foilText,
      contrastMargin: fused.contrastMargin,
      targetLogProb: fused.targetLogProb,
      foilLogProb: fused.foilLogProb,
      requiresAdultConfirm: fused.requiresAdultConfirm,
      articulatoryTip: fused.articulatoryTip,
      mouthAsset4d: fused.mouthAsset4d,
      syllables: fused.alignment.syllables.map(s => ({
        index: s.index,
        targetSyllable: s.targetSyllable,
        observedSyllable: s.observedSyllable,
        status: s.status,
      })),
      latencyMs: speech.latencyMs,
      modelName: speech.provenance.model,
    });
  }

  async recordGameSession(childId: string, userId: string, rawInput: unknown) {
    const parsed = GameSessionCreateInput.safeParse(rawInput);
    if (!parsed.success) {
      throw new ApiError('INVALID_INPUT', 400);
    }
    const input = parsed.data;
    return this.db.$transaction(async transaction => {
      const child = await this.requireGuardian(transaction, childId, userId);
      if (!child.consentActive) {
        throw new ApiError('CONSENT_REQUIRED', 409);
      }
      this.assertChildAssentIfRequired(child);
      const existing = await transaction.gameSession.findUnique({
        where: {
          childId_clientSessionKey: {
            childId: child.id,
            clientSessionKey: input.clientSessionKey,
          },
        },
      });
      if (existing) {
        if (existing.dataEpoch !== child.dataEpoch) {
          throw new ApiError('CONSENT_REQUIRED', 409);
        }
        if (existing.gameType !== input.gameType || existing.mode !== input.mode) {
          throw new ApiError('IDEMPOTENCY_CONFLICT', 409);
        }
        return { created: false, session: this.formatGameSession(existing) };
      }

      const created = await transaction.gameSession.create({
        data: {
          childId: child.id,
          dataEpoch: child.dataEpoch,
          clientSessionKey: input.clientSessionKey,
          gameType: input.gameType,
          mode: input.mode,
          targetsSeen: input.targetsSeen,
          targetsCompleted: input.targetsCompleted,
          starsEarned: input.starsEarned,
          soloVoiceTriggers: input.soloVoiceTriggers,
          aiExactCount: input.aiExactCount,
          aiCloseCount: input.aiCloseCount,
          aiRetryCount: input.aiRetryCount,
          curriculumStage: input.curriculumStage ?? null,
          adultExactCount: input.adultExactCount,
          adultCloseCount: input.adultCloseCount,
          adultRetryCount: input.adultRetryCount,
          techIssueCount: input.techIssueCount,
          lnLevel: input.lnLevel ?? null,
          lnTargetHeardCount: input.lnTargetHeardCount ?? 0,
          lnFoilHeardCount: input.lnFoilHeardCount ?? 0,
          lnUnsureCount: input.lnUnsureCount ?? 0,
          lnParentConfirmedCount: input.lnParentConfirmedCount ?? 0,
          lnDirectionLtoN: input.lnDirectionLtoN ?? 0,
          lnDirectionNtoL: input.lnDirectionNtoL ?? 0,
          lnListeningCorrect: input.lnListeningCorrect ?? 0,
          lnListeningTotal: input.lnListeningTotal ?? 0,
          lnTargetNCorrect: input.lnTargetNCorrect ?? 0,
          lnTargetNTotal: input.lnTargetNTotal ?? 0,
          lnTargetLCorrect: input.lnTargetLCorrect ?? 0,
          lnTargetLTotal: input.lnTargetLTotal ?? 0,
          durationSec: input.durationSec,
          completed: input.completed,
          completedAt: input.completed ? new Date() : null,
        },
      });
      return { created: true, session: this.formatGameSession(created) };
    });
  }

  async gameSummary(
    childId: string,
    userId: string,
    rawQuery: unknown = {},
    nowOverride?: Date,
  ) {
    const parsed = GameSummaryQuery.safeParse(rawQuery ?? {});
    if (!parsed.success) {
      throw new ApiError('INVALID_INPUT', 400);
    }
    const query = parsed.data;
    return this.runReadOnlyTx(async transaction => {
      const child = await this.requireViewer(transaction, childId, userId);
      this.assertChildAssentIfRequired(child);
      const now = nowOverride ?? new Date();
      const todayVnStr = formatVnDay(now, 'Asia/Ho_Chi_Minh');
      const todayVnStartUtcMs = Date.parse(`${todayVnStr}T00:00:00.000+07:00`);
      const untilVnUtcMs = todayVnStartUtcMs + 86_400_000;
      const windowMs = query.days * 86_400_000;
      const sinceUtc = new Date(untilVnUtcMs - windowMs);
      const prevSinceUtc = new Date(untilVnUtcMs - windowMs * 2);
      const allWindowSessions = await transaction.gameSession.findMany({
        where: {
          childId: child.id,
          dataEpoch: child.dataEpoch,
          startedAt: { gte: prevSinceUtc },
        },
        orderBy: { startedAt: 'desc' },
        take: 1500,
      });
      const sessions = allWindowSessions.filter(s => s.startedAt >= sinceUtc);
      const prevSessions = allWindowSessions.filter(s => s.startedAt < sinceUtc);

      let completedSessions = 0;
      let totalDurationSec = 0;
      let totalTargetsSeen = 0;
      let totalTargetsCompleted = 0;
      let totalStarsEarned = 0;

      const byGame = {
        G1: { sessions: 0, targetsCompleted: 0, starsEarned: 0 },
        G2: { sessions: 0, targetsCompleted: 0, starsEarned: 0 },
        G3: { sessions: 0, targetsCompleted: 0, starsEarned: 0 },
      };
      const byMode = {
        VOICE_AI_LIVE: {
          sessions: 0,
          aiExactCount: 0,
          aiCloseCount: 0,
          aiRetryCount: 0,
        },
        ADULT_CONFIRM: {
          sessions: 0,
          adultExactCount: 0,
          adultCloseCount: 0,
          adultRetryCount: 0,
        },
        SOLO_EFFORT: {
          sessions: 0,
          soloVoiceTriggers: 0,
        },
      };

      for (const s of sessions) {
        const sr = s as Record<string, unknown>;
        if (s.completed) completedSessions += 1;
        totalDurationSec += s.durationSec;
        totalTargetsSeen += s.targetsSeen;
        totalTargetsCompleted += s.targetsCompleted;
        totalStarsEarned += s.starsEarned;

        if (s.gameType === 'G2') {
          byGame.G2.sessions += 1;
          byGame.G2.targetsCompleted += s.targetsCompleted;
          byGame.G2.starsEarned += s.starsEarned;
        } else if (s.gameType === 'G3') {
          byGame.G3.sessions += 1;
          byGame.G3.targetsCompleted += s.targetsCompleted;
          byGame.G3.starsEarned += s.starsEarned;
        } else {
          byGame.G1.sessions += 1;
          byGame.G1.targetsCompleted += s.targetsCompleted;
          byGame.G1.starsEarned += s.starsEarned;
        }

        if (s.mode === 'VOICE_AI_LIVE') {
          byMode.VOICE_AI_LIVE.sessions += 1;
          byMode.VOICE_AI_LIVE.aiExactCount += Number(sr.aiExactCount ?? 0);
          byMode.VOICE_AI_LIVE.aiCloseCount += Number(sr.aiCloseCount ?? 0);
          byMode.VOICE_AI_LIVE.aiRetryCount += Number(sr.aiRetryCount ?? 0);
        } else if (s.mode === 'SOLO_EFFORT') {
          byMode.SOLO_EFFORT.sessions += 1;
          byMode.SOLO_EFFORT.soloVoiceTriggers += s.soloVoiceTriggers;
        } else {
          byMode.ADULT_CONFIRM.sessions += 1;
          byMode.ADULT_CONFIRM.adultExactCount += s.adultExactCount;
          byMode.ADULT_CONFIRM.adultCloseCount += s.adultCloseCount;
          byMode.ADULT_CONFIRM.adultRetryCount += s.adultRetryCount;
        }
      }

      const sumLn = (rows: typeof sessions) => {
        let sessionsWithLn = 0;
        let targetHeardCount = 0;
        let foilHeardCount = 0;
        let unsureCount = 0;
        let parentConfirmedCount = 0;
        let directionLtoN = 0;
        let directionNtoL = 0;
        let listeningCorrect = 0;
        let listeningTotal = 0;
        let targetNCorrect = 0;
        let targetNTotal = 0;
        let targetLCorrect = 0;
        let targetLTotal = 0;
        for (const row of rows) {
          const r = row as Record<string, unknown>;
          const th = Number(r.lnTargetHeardCount ?? 0);
          const fh = Number(r.lnFoilHeardCount ?? 0);
          const un = Number(r.lnUnsureCount ?? 0);
          const pc = Number(r.lnParentConfirmedCount ?? 0);
          const l2n = Number(r.lnDirectionLtoN ?? 0);
          const n2l = Number(r.lnDirectionNtoL ?? 0);
          const lc = Number(r.lnListeningCorrect ?? 0);
          const lt = Number(r.lnListeningTotal ?? 0);
          const nc = Number(r.lnTargetNCorrect ?? 0);
          const nt = Number(r.lnTargetNTotal ?? 0);
          const lcor = Number(r.lnTargetLCorrect ?? 0);
          const ltot = Number(r.lnTargetLTotal ?? 0);
          if (th + fh + un + pc + lt + nt + ltot > 0 || r.lnLevel) {
            sessionsWithLn += 1;
          }
          targetHeardCount += th;
          foilHeardCount += fh;
          unsureCount += un;
          parentConfirmedCount += pc;
          directionLtoN += l2n;
          directionNtoL += n2l;
          listeningCorrect += lc;
          listeningTotal += lt;
          targetNCorrect += nc;
          targetNTotal += nt;
          targetLCorrect += lcor;
          targetLTotal += ltot;
        }
        return {
          sessionsWithLn,
          targetHeardCount,
          foilHeardCount,
          unsureCount,
          parentConfirmedCount,
          directionLtoN,
          directionNtoL,
          listeningCorrect,
          listeningTotal,
          targetNCorrect,
          targetNTotal,
          targetLCorrect,
          targetLTotal,
        };
      };

      const curLn = sumLn(sessions);
      const prevLn = sumLn(prevSessions);

      return GameSummaryResponse.parse({
        childId: child.id,
        dataEpoch: child.dataEpoch,
        windowDays: query.days,
        totalSessions: sessions.length,
        completedSessions,
        totalDurationSec,
        totalTargetsSeen,
        totalTargetsCompleted,
        totalStarsEarned,
        byGame,
        byMode,
        lnSummary: {
          ...curLn,
          prevWindowTargetHeardCount: prevLn.targetHeardCount,
          prevWindowSessionsWithLn: prevLn.sessionsWithLn,
          prevWindowTargetNCorrect: prevLn.targetNCorrect,
          prevWindowTargetNTotal: prevLn.targetNTotal,
          prevWindowTargetLCorrect: prevLn.targetLCorrect,
          prevWindowTargetLTotal: prevLn.targetLTotal,
        },
        disclaimer: GAME_MESSAGES.summaryDisclaimer,
      });
    });
  }

  // ==========================================================================
  // V30 Master Admin CMS 360° Operations (Overview, Bulk Content, All Children)
  // ==========================================================================

  private async requireChildAdmin(transaction: Transaction, userId: string) {
    const actor = await transaction.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, role: true, status: true },
    });
    if (!actor) throw new ApiError('UNAUTHENTICATED', 401);
    if (actor.status === 'LOCKED') throw new ApiError('ACCOUNT_LOCKED', 423);
    if (!canRolePerform(actor.role, 'CHILD_ADMIN_ALL')) {
      throw new ApiError('FORBIDDEN', 403);
    }
    return actor;
  }

  async bulkSetAdminExerciseStatus(userId: string, rawInput: unknown) {
    const input = AdminBulkExerciseStatusInput.parse(rawInput);
    const approved = input.status === 'APPROVED';
    const prevalidatedMimeById = new Map<string, string | null>();
    if (approved) {
      const candidateRows = await this.db.exercise.findMany({
        where: { id: { in: input.exerciseIds } },
      });
      for (const row of candidateRows) {
        try {
          const check = await validateContentReviewApproval(
            {
              interactionMode: row.interactionMode,
              targetText: row.targetText,
              modelAudio: row.modelAudio,
              promptImage: row.promptImage,
              mediaSource: row.mediaSource ?? null,
              mediaLicense: row.mediaLicense ?? null,
            },
            this.resolveWebPublicDir(),
          );
          prevalidatedMimeById.set(row.id, check.mediaMimeType);
        } catch {
          // Skip unplayable/unlicensed items during bulk approval
        }
      }
    }
    return this.db.$transaction(
      async transaction => {
        if (approved) {
          await this.requireAdmin(transaction, userId);
        } else {
          await this.requireContentEditorOrAdmin(transaction, userId);
        }
        const now = new Date();
        let updatedCount = 0;
        const rows = await transaction.exercise.findMany({
          where: { id: { in: input.exerciseIds } },
        });
        for (const row of rows) {
          let mediaMimeType = row.mediaMimeType;
          if (approved) {
            if (!prevalidatedMimeById.has(row.id)) {
              continue;
            }
            mediaMimeType = prevalidatedMimeById.get(row.id) ?? row.mediaMimeType;
          }
          await transaction.exercise.update({
            where: { id: row.id },
            data: {
              status: input.status,
              approvalTier: approved ? 'REVIEWED' : 'DRAFT',
              approved,
              enabled: approved,
              mediaMimeType,
              approvedById: approved ? userId : null,
              approvedAt: approved ? now : null,
              updatedAt: now,
            },
          });
          updatedCount += 1;
        }
        await transaction.systemAuditEvent.create({
          data: {
            actorId: userId,
            action: `EXERCISE_BULK_${input.status}`,
            targetType: 'ExerciseBatch',
            targetId: `${updatedCount}`,
          },
        });
        this.invalidateCatalogCache();
        return AdminBulkExerciseStatusResponse.parse({
          updatedCount,
          status: input.status,
        });
      },
      { timeout: 20_000 },
    );
  }

  async adminOverview(userId: string) {
    const actor = await this.user(userId);
    if (!canRolePerform(actor.role, 'OPS_METRICS_READ') && !canRolePerform(actor.role, 'CONTENT_EDIT')) {
      throw new ApiError('FORBIDDEN', 403);
    }
    const since7d = new Date(Date.now() - 7 * 86_400_000);
    const speechBase = (process.env.SPEECH_URL ?? 'http://127.0.0.1:8001').replace(/\/+$/, '');
    const aiBase = (
      process.env.AI_SERVICE_URL ??
      process.env.LOCAL_AI_URL ??
      'http://127.0.0.1:8002'
    ).replace(/\/+$/, '');

    const [
      users,
      children,
      exercises,
      practiceSessions,
      practiceAttempts,
      matchedAttempts,
      recentGames,
      speechProbe,
      aiProbe,
    ] = await Promise.all([
      this.db.user.findMany({ select: { role: true, status: true } }),
      this.db.childProfile.findMany({
        where: { deletedAt: null },
        select: { ageBand: true, consentActive: true, currentStage: true },
      }),
      this.db.exercise.findMany({
        where: { NOT: { title: { startsWith: 'Synthetic plan fixture' } } },
        select: { approved: true, enabled: true, status: true, curriculumStage: true },
      }),
      this.db.practiceSession.count({ where: { createdAt: { gte: since7d } } }),
      this.db.practiceAttempt.count({ where: { createdAt: { gte: since7d } } }),
      this.db.practiceAttempt.count({
        where: {
          createdAt: { gte: since7d },
          status: 'COMPLETED',
          evaluation: { path: ['feedbackCode'], equals: 'TARGET_MATCHED' },
        },
      }),
      this.db.gameSession.findMany({
        where: { startedAt: { gte: since7d } },
        select: { starsEarned: true },
      }),
      fetch(`${speechBase}/ready`, { signal: AbortSignal.timeout(2000) })
        .then(async r => ({ ok: r.ok, body: (await r.json().catch(() => ({}))) as Record<string, unknown> }))
        .catch(() => ({ ok: false, body: {} as Record<string, unknown> })),
      fetch(`${aiBase}/health`, { signal: AbortSignal.timeout(2000) })
        .then(async r => ({ ok: r.ok, body: (await r.json().catch(() => ({}))) as Record<string, unknown> }))
        .catch(() => ({ ok: false, body: {} as Record<string, unknown> })),
    ]);

    const childByStage: Record<string, number> = {};
    const currByStage: Record<string, number> = {};
    for (const st of CURRICULUM_STAGES) {
      childByStage[st] = 0;
      currByStage[st] = 0;
    }
    for (const c of children) {
      const st = c.currentStage || 'STAGE_1_ARTICULATION';
      childByStage[st] = (childByStage[st] ?? 0) + 1;
    }
    let approvedExercises = 0;
    for (const ex of exercises) {
      const isApp = ex.approved && ex.enabled && ex.status === 'APPROVED';
      if (isApp) {
        approvedExercises += 1;
        const st = ex.curriculumStage || 'STAGE_3_WORD_POSITION';
        currByStage[st] = (currByStage[st] ?? 0) + 1;
      }
    }

    return AdminOverviewResponse.parse({
      generatedAt: new Date().toISOString(),
      accounts: {
        totalUsers: users.length,
        parentCount: users.filter(u => normalizeRole(u.role) === 'PARENT').length,
        editorCount: users.filter(u => normalizeRole(u.role) === 'CONTENT_EDITOR').length,
        adminCount: users.filter(u => normalizeRole(u.role) === 'ADMIN').length,
        lockedCount: users.filter(u => u.status === 'LOCKED').length,
      },
      children: {
        totalChildren: children.length,
        consentActiveCount: children.filter(c => c.consentActive).length,
        age4to6Count: children.filter(c => c.ageBand === '4-6').length,
        age7to8Count: children.filter(c => c.ageBand === '7-8').length,
        byStage: childByStage,
      },
      curriculum: {
        totalExercises: exercises.length,
        approvedExercises,
        draftOrPendingExercises: Math.max(0, exercises.length - approvedExercises),
        byStage: currByStage,
      },
      activity7d: {
        practiceSessions,
        practiceAttempts,
        matchedAttempts,
        gameSessions: recentGames.length,
        totalStarsEarned: recentGames.reduce((acc, g) => acc + g.starsEarned, 0),
      },
      services: {
        speechReady: speechProbe.ok,
        speechModel: typeof speechProbe.body.model === 'string' ? speechProbe.body.model : null,
        aiReady: aiProbe.ok,
        aiModel:
          typeof aiProbe.body.geminiModelId === 'string' && aiProbe.body.geminiAvailable
            ? `${aiProbe.body.brainModelId ?? 'brain-v28'} + ${aiProbe.body.geminiModelId}`
            : typeof aiProbe.body.brainModelId === 'string'
              ? aiProbe.body.brainModelId
              : null,
      },
    });
  }

  private async buildAdminChildSummaryFromRow(
    transaction: Transaction,
    child: {
      id: string;
      guardianId: string;
      nickname: string;
      ageBand: string;
      currentStage: string;
      focusPhonemePairs: string[];
      dialectMode?: string | null;
      guardianNotes: string | null;
      consentActive: boolean;
      assentGrantedAt: Date | null;
      dataEpoch: number;
      createdAt: Date;
      guardian: { email: string; displayName: string | null };
    },
  ) {
    const [sessionsCount, attempts, games] = await Promise.all([
      transaction.practiceSession.count({ where: { childId: child.id } }),
      transaction.practiceAttempt.findMany({
        where: { childId: child.id, dataEpoch: child.dataEpoch },
        select: { status: true, evaluation: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
      transaction.gameSession.findMany({
        where: { childId: child.id, dataEpoch: child.dataEpoch },
        select: { starsEarned: true, startedAt: true },
        orderBy: { startedAt: 'desc' },
        take: 200,
      }),
    ]);

    const matchedCount = attempts.filter(
      a =>
        a.status === 'COMPLETED' &&
        (a.evaluation as { feedbackCode?: string } | null)?.feedbackCode === 'TARGET_MATCHED',
    ).length;
    const totalStars = games.reduce((sum, g) => sum + g.starsEarned, 0);
    const latestAttemptAt = attempts[0]?.createdAt?.getTime() ?? 0;
    const latestGameAt = games[0]?.startedAt?.getTime() ?? 0;
    const maxTs = Math.max(latestAttemptAt, latestGameAt);

    return AdminChildSummary.parse({
      id: child.id,
      nickname: child.nickname,
      ageBand: child.ageBand === '7-8' ? '7-8' : '4-6',
      currentStage: child.currentStage || 'STAGE_1_ARTICULATION',
      focusPhonemePairs: child.focusPhonemePairs ?? ['l/n', 'tr/ch'],
      dialectMode: this.normalizeChildDialectMode(child.dialectMode),
      learnerProfile: normalizeLearnerProfile((child as Record<string, unknown>).learnerProfile),
      dailyGoalMinutes: normalizeDailyGoalMinutes((child as Record<string, unknown>).dailyGoalMinutes),
      ...(typeof (child as Record<string, unknown>).streakDays === 'number'
        ? { streakDays: (child as Record<string, unknown>).streakDays as number }
        : {}),
      ...(typeof (child as Record<string, unknown>).streakFreezes === 'number'
        ? { streakFreezes: (child as Record<string, unknown>).streakFreezes as number }
        : {}),
      guardianNotes: child.guardianNotes ?? null,
      consentActive: child.consentActive,
      assentGrantedAt: child.assentGrantedAt ? child.assentGrantedAt.toISOString() : null,
      dataEpoch: child.dataEpoch,
      guardianId: child.guardianId,
      guardianMaskedEmail: maskEmail(child.guardian.email),
      guardianDisplayName: child.guardian.displayName ?? null,
      sessionsCount,
      attemptsCount: attempts.length,
      matchedCount,
      gameSessionsCount: games.length,
      totalStars,
      lastActiveAt: maxTs > 0 ? new Date(maxTs).toISOString() : null,
      createdAt: child.createdAt.toISOString(),
    });
  }

  async adminListChildren(adminUserId: string, rawQuery: unknown = {}) {
    const query = z
      .object({
        search: z.string().max(80).optional(),
        ageBand: z.enum(['4-6', '7-8']).optional(),
        stage: z.string().max(40).optional(),
        guardianId: z.string().uuid().optional(),
      })
      .parse(rawQuery ?? {});

    return this.db.$transaction(async transaction => {
      await this.requireChildAdmin(transaction, adminUserId);
      const searchStr = query.search?.trim();
      const rows = await transaction.childProfile.findMany({
        where: {
          deletedAt: null,
          ...(query.ageBand ? { ageBand: query.ageBand } : {}),
          ...(query.stage ? { currentStage: query.stage } : {}),
          ...(query.guardianId ? { guardianId: query.guardianId } : {}),
          ...(searchStr
            ? {
              OR: [
                { nickname: { contains: searchStr, mode: 'insensitive' } },
                { guardian: { email: { contains: searchStr, mode: 'insensitive' } } },
              ],
            }
            : {}),
        },
        include: {
          guardian: { select: { email: true, displayName: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 150,
      });

      if (rows.length === 0) return [];
      const canBatchGroup =
        typeof (transaction.practiceSession as { groupBy?: unknown })?.groupBy === 'function' &&
        typeof (transaction.gameSession as { groupBy?: unknown })?.groupBy === 'function' &&
        typeof (transaction as { $queryRaw?: unknown }).$queryRaw === 'function';

      if (!canBatchGroup) {
        const summaries = [];
        for (const row of rows) {
          summaries.push(await this.buildAdminChildSummaryFromRow(transaction, row));
        }
        return summaries;
      }

      const childIds = rows.map(r => r.id);
      const [sessionAggRows, attemptAggRows, gameAggRows] = await Promise.all([
        transaction.$queryRaw<
          Array<{
            childId: string;
            sessionsCount: number | bigint;
          }>
        >`
          SELECT
            c.id AS "childId",
            COUNT(s.id)::int AS "sessionsCount"
          FROM "ChildProfile" c
          LEFT JOIN LATERAL (
            SELECT ce."createdAt"
            FROM "ConsentEvent" ce
            WHERE ce."childId" = c.id
              AND ce."dataEpoch" = c."dataEpoch"
              AND ce.granted = true
            ORDER BY ce."createdAt" DESC
            LIMIT 1
          ) latest_consent ON true
          JOIN "PracticeSession" s
            ON s."childId" = c.id
           AND (latest_consent."createdAt" IS NULL OR s."createdAt" >= latest_consent."createdAt")
          WHERE c.id = ANY(${childIds}::uuid[])
            AND c."consentActive" = true
          GROUP BY c.id
        `,
        transaction.$queryRaw<
          Array<{
            childId: string;
            attemptsCount: number | bigint;
            matchedCount: number | bigint;
            latestAttemptAt: Date | null;
          }>
        >`
          SELECT
            c.id AS "childId",
            COUNT(a.id)::int AS "attemptsCount",
            COUNT(a.id) FILTER (
              WHERE a.status = 'COMPLETED' AND a.evaluation->>'feedbackCode' = 'TARGET_MATCHED'
            )::int AS "matchedCount",
            MAX(a."createdAt") AS "latestAttemptAt"
          FROM "ChildProfile" c
          JOIN "PracticeAttempt" a
            ON a."childId" = c.id AND a."dataEpoch" = c."dataEpoch"
          WHERE c.id = ANY(${childIds}::uuid[])
            AND c."consentActive" = true
          GROUP BY c.id
        `,
        transaction.$queryRaw<
          Array<{
            childId: string;
            gameSessionsCount: number | bigint;
            totalStars: number | bigint;
            latestGameAt: Date | null;
          }>
        >`
          SELECT
            c.id AS "childId",
            COUNT(g.id)::int AS "gameSessionsCount",
            COALESCE(SUM(g."starsEarned"), 0)::int AS "totalStars",
            MAX(g."startedAt") AS "latestGameAt"
          FROM "ChildProfile" c
          JOIN "GameSession" g
            ON g."childId" = c.id AND g."dataEpoch" = c."dataEpoch"
          WHERE c.id = ANY(${childIds}::uuid[])
            AND c."consentActive" = true
          GROUP BY c.id
        `,
      ]);

      const sessionsByChild = new Map<string, number>();
      for (const sr of sessionAggRows) {
        sessionsByChild.set(sr.childId, Number(sr.sessionsCount ?? 0));
      }
      const attemptsByChild = new Map<
        string,
        { attemptsCount: number; matchedCount: number; latestMs: number }
      >();
      for (const ar of attemptAggRows) {
        attemptsByChild.set(ar.childId, {
          attemptsCount: Number(ar.attemptsCount ?? 0),
          matchedCount: Number(ar.matchedCount ?? 0),
          latestMs: ar.latestAttemptAt ? new Date(ar.latestAttemptAt).getTime() : 0,
        });
      }
      const gamesByChild = new Map<
        string,
        { gameSessionsCount: number; totalStars: number; latestMs: number }
      >();
      for (const gr of gameAggRows) {
        gamesByChild.set(gr.childId, {
          gameSessionsCount: Number(gr.gameSessionsCount ?? 0),
          totalStars: Number(gr.totalStars ?? 0),
          latestMs: gr.latestGameAt ? new Date(gr.latestGameAt).getTime() : 0,
        });
      }

      return rows.map(child => {
        const att = attemptsByChild.get(child.id) ?? {
          attemptsCount: 0,
          matchedCount: 0,
          latestMs: 0,
        };
        const gm = gamesByChild.get(child.id) ?? {
          gameSessionsCount: 0,
          totalStars: 0,
          latestMs: 0,
        };
        const maxTs = Math.max(att.latestMs, gm.latestMs);
        return AdminChildSummary.parse({
          id: child.id,
          nickname: child.nickname,
          ageBand: child.ageBand === '7-8' ? '7-8' : '4-6',
          currentStage: child.currentStage || 'STAGE_1_ARTICULATION',
          focusPhonemePairs: child.focusPhonemePairs ?? ['l/n', 'tr/ch'],
          dialectMode: this.normalizeChildDialectMode(
            (child as { dialectMode?: unknown }).dialectMode,
          ),
          learnerProfile: normalizeLearnerProfile((child as Record<string, unknown>).learnerProfile),
          dailyGoalMinutes: normalizeDailyGoalMinutes((child as Record<string, unknown>).dailyGoalMinutes),
          ...(typeof (child as Record<string, unknown>).streakDays === 'number'
            ? { streakDays: (child as Record<string, unknown>).streakDays as number }
            : {}),
          ...(typeof (child as Record<string, unknown>).streakFreezes === 'number'
            ? { streakFreezes: (child as Record<string, unknown>).streakFreezes as number }
            : {}),
          guardianNotes: child.guardianNotes ?? null,
          consentActive: child.consentActive,
          assentGrantedAt: child.assentGrantedAt ? child.assentGrantedAt.toISOString() : null,
          dataEpoch: child.dataEpoch,
          guardianId: child.guardianId,
          guardianMaskedEmail: maskEmail(child.guardian.email),
          guardianDisplayName: child.guardian.displayName ?? null,
          sessionsCount: sessionsByChild.get(child.id) ?? 0,
          attemptsCount: att.attemptsCount,
          matchedCount: att.matchedCount,
          gameSessionsCount: gm.gameSessionsCount,
          totalStars: gm.totalStars,
          lastActiveAt: maxTs > 0 ? new Date(maxTs).toISOString() : null,
          createdAt: child.createdAt.toISOString(),
        });
      });
    });
  }

  async adminCreateChild(adminUserId: string, rawInput: unknown) {
    const input = AdminChildCreateInput.parse(rawInput);
    return this.db.$transaction(async transaction => {
      await this.requireChildAdmin(transaction, adminUserId);
      const guardian = await transaction.user.findUnique({
        where: { id: input.guardianId },
        select: { id: true, email: true, displayName: true, status: true, role: true },
      });
      if (!guardian) throw new ApiError('NOT_FOUND', 404);
      if (guardian.status === 'LOCKED') throw new ApiError('ACCOUNT_LOCKED', 423);
      if (guardian.status === 'PENDING_VERIFICATION') {
        throw new ApiError('EMAIL_VERIFICATION_REQUIRED', 403);
      }
      if (!canRolePerform(guardian.role, 'CHILD_READ_OWNED')) {
        throw new ApiError('INVALID_INPUT', 400);
      }
      const now = new Date();
      const created = await transaction.childProfile.create({
        data: {
          guardianId: guardian.id,
          nickname: input.nickname,
          ageBand: input.ageBand,
          currentStage: input.currentStage,
          focusPhonemePairs: input.focusPhonemePairs,
          ...(input.dialectMode ? { dialectMode: input.dialectMode } : {}),
          ...(input.learnerProfile ? { learnerProfile: input.learnerProfile } : {}),
          ...(input.dailyGoalMinutes !== undefined ? { dailyGoalMinutes: input.dailyGoalMinutes } : {}),
          guardianNotes: input.guardianNotes ?? null,
          consentActive: input.consentActive,
          dataEpoch: input.consentActive ? 1 : 0,
          assentGrantedAt: input.consentActive && input.ageBand === '7-8' ? now : null,
        },
        include: {
          guardian: { select: { email: true, displayName: true } },
        },
      });
      if (input.consentActive) {
        await transaction.consentEvent.create({
          data: {
            childId: created.id,
            actorId: adminUserId,
            granted: true,
            version: 'audio-practice-v1',
            dataEpoch: 1,
          },
        });
      }
      await transaction.systemAuditEvent.create({
        data: {
          actorId: adminUserId,
          action: 'ADMIN_CHILD_CREATED',
          targetType: 'ChildProfile',
          targetId: created.id,
        },
      });
      return this.buildAdminChildSummaryFromRow(transaction, created);
    });
  }

  async adminUpdateChild(adminUserId: string, childId: string, rawInput: unknown) {
    const input = AdminChildUpdateInput.parse(rawInput);
    let revokedEpoch: number | null = null;
    const summary = await this.db.$transaction(async transaction => {
      await this.requireChildAdmin(transaction, adminUserId);
      const child = await this.lockChild(transaction, childId);
      const now = new Date();
      let nextEpoch = child.dataEpoch;
      const consentChanged =
        input.consentActive !== undefined && input.consentActive !== child.consentActive;
      const consentRevoked = consentChanged && input.consentActive === false;
      const effectiveConsent =
        input.consentActive !== undefined ? input.consentActive : child.consentActive;
      if (!effectiveConsent && input.assentGranted === true) {
        throw new ApiError('CONSENT_REQUIRED', 409);
      }
      if (consentChanged) {
        nextEpoch = child.dataEpoch + 1;
      }
      const nextAssent =
        consentRevoked
          ? null
          : input.assentGranted !== undefined
            ? input.assentGranted
              ? now
              : null
            : child.assentGrantedAt;

      const updated = await transaction.childProfile.update({
        where: { id: childId },
        data: {
          ...(input.nickname !== undefined ? { nickname: input.nickname } : {}),
          ...(input.ageBand !== undefined ? { ageBand: input.ageBand } : {}),
          ...(input.currentStage !== undefined ? { currentStage: input.currentStage } : {}),
          ...(input.focusPhonemePairs !== undefined ? { focusPhonemePairs: input.focusPhonemePairs } : {}),
          ...(input.dialectMode !== undefined ? { dialectMode: input.dialectMode } : {}),
          ...(input.learnerProfile !== undefined ? { learnerProfile: input.learnerProfile } : {}),
          ...(input.dailyGoalMinutes !== undefined ? { dailyGoalMinutes: input.dailyGoalMinutes } : {}),
          ...(input.guardianNotes !== undefined ? { guardianNotes: input.guardianNotes } : {}),
          ...(input.consentActive !== undefined ? { consentActive: input.consentActive } : {}),
          ...(consentRevoked
            ? { streakDays: 0, streakFreezes: 1, lastStreakDate: null }
            : {
                ...(input.streakDays !== undefined ? { streakDays: input.streakDays } : {}),
                ...(input.streakFreezes !== undefined ? { streakFreezes: input.streakFreezes } : {}),
              }),
          dataEpoch: nextEpoch,
          assentGrantedAt: nextAssent,
        },
        include: {
          guardian: { select: { email: true, displayName: true } },
        },
      });

      if (consentChanged) {
        await transaction.consentEvent.create({
          data: {
            childId,
            actorId: adminUserId,
            granted: Boolean(input.consentActive),
            version: 'audio-practice-v1',
            dataEpoch: nextEpoch,
          },
        });
      }

      if (consentRevoked) {
        revokedEpoch = nextEpoch;
        await transaction.specialistAssignment.updateMany({ where: { childId }, data: { active: false } });
        if (typeof (transaction as { invitation?: { updateMany?: unknown } }).invitation?.updateMany === 'function') {
          await transaction.invitation.updateMany({
            where: { childId, revokedAt: null },
            data: { revokedAt: now, email: null },
          });
          await transaction.invitation.updateMany({
            where: { childId, email: { not: null } },
            data: { email: null },
          });
        }
        await transaction.reviewRevision.deleteMany({ where: { attempt: { childId } } });
        await transaction.practicePlanRevision.deleteMany({ where: { childId } });
        await transaction.practiceSchedule.deleteMany({ where: { childId } });
        await transaction.stickerUnlock.deleteMany({ where: { childId } });
        await transaction.gameSession.deleteMany({ where: { childId } });
        if (typeof (transaction as { dailyProgress?: { deleteMany?: unknown } }).dailyProgress?.deleteMany === 'function') {
          await transaction.dailyProgress.deleteMany({ where: { childId } });
        }
        if (typeof (transaction as { reviewItem?: { deleteMany?: unknown } }).reviewItem?.deleteMany === 'function') {
          await transaction.reviewItem.deleteMany({ where: { childId } });
        }
        clearChildDailyPathCaches(childId);
        const attempts = await transaction.practiceAttempt.findMany({
          where: { childId },
          select: { objectKey: true },
        });
        for (const att of attempts) {
          if (att.objectKey) {
            await this.scheduleCleanup(transaction, att.objectKey);
          }
        }
        await transaction.practiceAttempt.updateMany({
          where: { childId },
          data: {
            status: 'CANCELLED',
            errorCode: 'CONSENT_REVOKED',
            objectKey: null,
            checksum: null,
            byteSize: null,
            mimeType: null,
            speech: Prisma.DbNull,
            evaluation: Prisma.DbNull,
            leaseToken: null,
            leaseUntil: null,
            uploadToken: null,
            uploadLeaseUntil: null,
            completedAt: now,
          },
        });
        await transaction.practiceSession.updateMany({
          where: { childId, state: 'ACTIVE' },
          data: { state: 'CANCELLED', completedAt: now },
        });
      }

      await transaction.systemAuditEvent.create({
        data: {
          actorId: adminUserId,
          action: 'ADMIN_CHILD_UPDATED',
          targetType: 'ChildProfile',
          targetId: childId,
        },
      });

      return this.buildAdminChildSummaryFromRow(transaction, updated);
    });
    if (revokedEpoch !== null) {
      await this.appendTombstoneLedger({
        kind: 'CONSENT_REVOKED',
        childId,
        dataEpoch: revokedEpoch,
        deletedAt: null,
        recordedAt: new Date().toISOString(),
      });
    }
    return summary;
  }

  async adminDeleteChild(adminUserId: string, childId: string) {
    const check = await this.db.$transaction(async transaction => {
      await this.requireChildAdmin(transaction, adminUserId);
      const child = await this.lockChild(transaction, childId);
      return child;
    });
    await applyChildTombstoneEntry(this.db, check.id, { isDeleted: true });
    await this.db.systemAuditEvent.create({
      data: {
        actorId: adminUserId,
        action: 'ADMIN_CHILD_DELETED',
        targetType: 'ChildProfile',
        targetId: childId,
      },
    });
    await this.appendTombstoneLedger({
      kind: 'CHILD_DELETED',
      childId,
      dataEpoch: check.dataEpoch + 1,
      deletedAt: new Date().toISOString(),
      recordedAt: new Date().toISOString(),
    });
    return { dataEpoch: check.dataEpoch + 1, consentActive: false, cleanup: 'PENDING_VERIFICATION' as const };
  }

  async adminChildDetail360(adminUserId: string, childId: string) {
    return this.db.$transaction(async transaction => {
      await this.requireChildAdmin(transaction, adminUserId);
      const childRow = await transaction.childProfile.findUnique({
        where: { id: childId },
        include: {
          guardian: { select: { email: true, displayName: true } },
        },
      });
      if (!childRow || childRow.deletedAt) throw new ApiError('NOT_FOUND', 404);
      const summary = await this.buildAdminChildSummaryFromRow(transaction, childRow);

      const [approvedExercises, attempts, games, latestPlan] = await Promise.all([
        transaction.exercise.findMany({
          where: { approved: true, enabled: true, status: 'APPROVED' },
          select: { id: true, curriculumStage: true, targetText: true, phonologicalPair: true },
        }),
        transaction.practiceAttempt.findMany({
          where: { childId, dataEpoch: childRow.dataEpoch },
          orderBy: { createdAt: 'desc' },
          take: 60,
          include: {
            session: { select: { exerciseId: true } },
          },
        }),
        transaction.gameSession.findMany({
          where: { childId, dataEpoch: childRow.dataEpoch },
          orderBy: { startedAt: 'desc' },
          take: 40,
        }),
        transaction.practicePlanRevision.findFirst({
          where: { childId, dataEpoch: childRow.dataEpoch },
          orderBy: { revision: 'desc' },
        }),
      ]);

      const exStageMap = new Map<string, string>();
      const approvedByStage: Record<string, number> = {};
      for (const st of CURRICULUM_STAGES) approvedByStage[st] = 0;
      for (const ex of approvedExercises) {
        const st = inferCurriculumStage({
          targetText: ex.targetText,
          curriculumStage: ex.curriculumStage,
        });
        exStageMap.set(ex.id, st);
        approvedByStage[st] = (approvedByStage[st] ?? 0) + 1;
      }

      const practicedByStage: Record<string, Set<string>> = {};
      const matchedByStage: Record<string, Set<string>> = {};
      for (const st of CURRICULUM_STAGES) {
        practicedByStage[st] = new Set();
        matchedByStage[st] = new Set();
      }

      const pairStats = new Map<string, { observedCount: number; matchedCount: number }>();
      for (const pk of ['l/n', 'tr/ch', 's/x', 'r/d/gi', 'ng/ngh', 'c/k/q', 'hỏi/ngã']) {
        pairStats.set(pk, { observedCount: 0, matchedCount: 0 });
      }

      const retentionCutoff = computeRetentionCutoff(
        this.now(),
        (this.retentionDays ?? 30) * 86_400_000,
      );
      const attemptItems = attempts.map(att => {
        const snap = (att.snapshot && typeof att.snapshot === 'object' ? att.snapshot : {}) as Record<string, unknown>;
        const targetText = typeof snap.targetText === 'string' ? snap.targetText : '';
        const exerciseTitle = typeof snap.title === 'string' ? snap.title : targetText || 'Bài luyện';
        const exId = att.session?.exerciseId ?? (typeof snap.id === 'string' ? snap.id : null);
        const stage =
          (exId && exStageMap.get(exId)) ||
          inferCurriculumStage({
            contentUnit: typeof snap.contentUnit === 'string' ? snap.contentUnit : 'WORD',
            targetText,
            curriculumStage: typeof snap.curriculumStage === 'string' ? snap.curriculumStage : null,
          });
        const evalRec = (att.evaluation && typeof att.evaluation === 'object' ? att.evaluation : null) as Record<string, unknown> | null;
        const speechRec = (att.speech && typeof att.speech === 'object' ? att.speech : null) as Record<string, unknown> | null;
        const qualityRec =
          speechRec?.quality && typeof speechRec.quality === 'object'
            ? (speechRec.quality as Record<string, unknown>)
            : null;
        const rawTranscript = typeof speechRec?.transcript === 'string' ? speechRec.transcript : null;
        const feedbackCode =
          att.status === 'REJECTED'
            ? 'RECORD_AGAIN'
            : typeof evalRec?.feedbackCode === 'string'
              ? evalRec.feedbackCode
              : null;

        if (exId && att.status === 'COMPLETED') {
          practicedByStage[stage]?.add(exId);
          if (feedbackCode === 'TARGET_MATCHED') {
            matchedByStage[stage]?.add(exId);
          }
        }
        if (targetText && att.status === 'COMPLETED') {
          const pGroup = detectPhonologicalPairGroup(targetText);
          if (pairStats.has(pGroup)) {
            const cur = pairStats.get(pGroup)!;
            cur.observedCount += 1;
            if (feedbackCode === 'TARGET_MATCHED') cur.matchedCount += 1;
          }
        }

        const expiredByRetention = isAttemptExpiredByRetention(
          {
            status: att.status,
            createdAt: att.createdAt,
            completedAt: (att as { completedAt?: Date | null }).completedAt ?? null,
          },
          retentionCutoff,
        );

        const score = computeEncouragingAiScore({
          targetText,
          acceptedAnswers: Array.isArray(snap.acceptedAnswers)
            ? (snap.acceptedAnswers as string[])
            : [targetText],
          jobStatus: att.status,
          feedbackCode,
          transcript: expiredByRetention ? null : rawTranscript,
          speechDetected: typeof qualityRec?.speechDetected === 'boolean' ? qualityRec.speechDetected : null,
          hasAttempt: true,
        });

        return AdminChildAttemptItem.parse({
          attemptId: att.id,
          sessionId: att.sessionId,
          exerciseId: exId && z.string().uuid().safeParse(exId).success ? exId : null,
          exerciseTitle,
          targetText,
          curriculumStage: stage,
          jobStatus: att.status,
          feedbackCode,
          transcript: expiredByRetention ? null : sanitizeObservedTranscriptForCompanion(rawTranscript),
          pointsOutOf10: score.pointsOutOf10,
          starsOutOf5: score.starsOutOf5,
          scoreLabel: score.scoreLabel,
          hasAudio: Boolean(
            childRow.consentActive &&
            !expiredByRetention &&
            att.objectKey &&
            att.mimeType &&
            ['QUEUED', 'PROCESSING', 'COMPLETED', 'REJECTED'].includes(att.status),
          ),
          durationSeconds: typeof qualityRec?.durationSeconds === 'number' ? qualityRec.durationSeconds : null,
          createdAt: att.createdAt.toISOString(),
        });
      });

      const stageProgress = CURRICULUM_STAGES.map(st => ({
        stage: st,
        label: CURRICULUM_STAGE_META[st].shortLabel,
        approvedTotal: approvedByStage[st] ?? 0,
        practicedCount: practicedByStage[st]?.size ?? 0,
        matchedCount: matchedByStage[st]?.size ?? 0,
      }));

      const pairProgress = Array.from(pairStats.entries()).map(([pair, s]) => ({
        pair,
        observedCount: s.observedCount,
        matchedCount: s.matchedCount,
      }));

      const recentGames = games.map(g =>
        AdminChildGameItem.parse({
          id: g.id,
          gameType: g.gameType,
          mode: g.mode,
          targetsSeen: g.targetsSeen,
          targetsCompleted: g.targetsCompleted,
          starsEarned: g.starsEarned,
          aiExactCount: g.aiExactCount ?? 0,
          aiCloseCount: g.aiCloseCount ?? 0,
          durationSec: g.durationSec,
          completed: g.completed,
          startedAt: g.startedAt.toISOString(),
        }),
      );

      await transaction.systemAuditEvent.create({
        data: {
          actorId: adminUserId,
          action: 'ADMIN_CHILD_360_VIEWED',
          targetType: 'ChildProfile',
          targetId: childId,
        },
      });

      return AdminChildDetail360Response.parse({
        child: summary,
        stageProgress,
        pairProgress,
        recentAttempts: attemptItems,
        recentGames,
        activePlan: latestPlan
          ? {
            revision: latestPlan.revision,
            pinnedExerciseId: latestPlan.pinnedExerciseId,
            exerciseIds: latestPlan.exerciseIds,
            targetSessionsPerWeek: latestPlan.targetSessionsPerWeek ?? null,
            reason: latestPlan.reason,
            createdAt: latestPlan.createdAt.toISOString(),
          }
          : null,
      });
    });
  }

  async adminSaveChildPlan(adminUserId: string, childId: string, rawInput: unknown) {
    const input = AdminChildPlanInput.parse(rawInput);
    if (input.pinnedExerciseId !== null && !input.exerciseIds.includes(input.pinnedExerciseId)) {
      throw new ApiError('INVALID_INPUT', 400);
    }
    return this.db.$transaction(async transaction => {
      await this.requireChildAdmin(transaction, adminUserId);
      const child = await this.lockChild(transaction, childId);
      if (!child.consentActive) throw new ApiError('CONSENT_REQUIRED', 409);
      const uniqueIds = [...new Set(input.exerciseIds)];
      const exercises = await transaction.exercise.findMany({
        where: { id: { in: uniqueIds }, approved: true, enabled: true, status: 'APPROVED' },
        select: { id: true },
      });
      if (exercises.length !== uniqueIds.length) {
        throw new ApiError('INVALID_INPUT', 400);
      }
      const latest = await transaction.practicePlanRevision.findFirst({
        where: { childId, dataEpoch: child.dataEpoch },
        orderBy: { revision: 'desc' },
      });
      const nextRev = (latest?.revision ?? 0) + 1;
      await transaction.practicePlanRevision.create({
        data: {
          childId,
          dataEpoch: child.dataEpoch,
          revision: nextRev,
          actorId: adminUserId,
          exerciseIds: uniqueIds,
          pinnedExerciseId: input.pinnedExerciseId,
          targetSessionsPerWeek: input.targetSessionsPerWeek ?? null,
          reason: input.reason,
        },
      });
      await transaction.systemAuditEvent.create({
        data: {
          actorId: adminUserId,
          action: 'ADMIN_CHILD_PLAN_SAVED',
          targetType: 'ChildProfile',
          targetId: childId,
        },
      });
      const revisions = await transaction.practicePlanRevision.findMany({
        where: { childId, dataEpoch: child.dataEpoch },
        orderBy: { revision: 'asc' },
      });
      return PracticePlanResponse.parse({
        dataEpoch: child.dataEpoch,
        revisions: revisions.map(r => ({
          revision: r.revision,
          dataEpoch: r.dataEpoch,
          exerciseIds: r.exerciseIds,
          pinnedExerciseId: r.pinnedExerciseId,
          targetSessionsPerWeek: r.targetSessionsPerWeek ?? null,
          actorId: r.actorId,
          reason: r.reason,
          createdAt: r.createdAt.toISOString(),
        })),
      });
    });
  }

  async adminStreamAttemptAudio(adminUserId: string, childId: string, attemptId: string) {
    const meta = await this.db.$transaction(async transaction => {
      await this.requireChildAdmin(transaction, adminUserId);
      const child = await this.lockChild(transaction, childId);
      if (!child.consentActive) throw new ApiError('CONSENT_REQUIRED', 409);
      const attempt = await transaction.practiceAttempt.findUnique({ where: { id: attemptId } });
      if (!attempt || attempt.childId !== childId) throw new ApiError('NOT_FOUND', 404);
      if (attempt.dataEpoch !== child.dataEpoch) throw new ApiError('CONSENT_REQUIRED', 409);
      if (!['QUEUED', 'PROCESSING', 'COMPLETED', 'REJECTED'].includes(attempt.status)) {
        throw new ApiError('AUDIO_UNAVAILABLE', 404);
      }
      const cutoff = computeRetentionCutoff(this.now(), (this.retentionDays ?? 30) * 86_400_000);
      if (this.isAttemptRetentionExpired(attempt, cutoff)) {
        throw new ApiError('AUDIO_UNAVAILABLE', 404);
      }
      if (!attempt.objectKey || !attempt.mimeType) throw new ApiError('AUDIO_UNAVAILABLE', 404);
      await transaction.auditEvent.create({
        data: {
          actorId: adminUserId,
          childId: child.id,
          attemptId: attempt.id,
          dataEpoch: child.dataEpoch,
          action: 'ADMIN_ATTEMPT_AUDIO_PLAYBACK',
        },
      });
      await transaction.systemAuditEvent.create({
        data: {
          actorId: adminUserId,
          action: 'ADMIN_ATTEMPT_AUDIO_PLAYBACK',
          targetType: 'PracticeAttempt',
          targetId: attempt.id,
        },
      });
      return {
        objectKey: attempt.objectKey,
        mimeType: attempt.mimeType,
        childId: child.id,
        dataEpoch: child.dataEpoch,
      };
    });
    let byteArray: Uint8Array;
    try {
      const object = await this.storage.send(
        new GetObjectCommand({ Bucket: this.bucket, Key: meta.objectKey }),
        { abortSignal: AbortSignal.timeout(10_000) },
      );
      if (!object.Body) throw new ApiError('AUDIO_UNAVAILABLE', 404);
      if (typeof object.ContentLength === 'number' && object.ContentLength > MAX_AUDIO_BYTES) {
        throw new ApiError('AUDIO_UNAVAILABLE', 404);
      }
      byteArray = await object.Body.transformToByteArray();
    } catch (error) {
      if (error instanceof ApiError) throw error;
      const statusCode = (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
      if (
        statusCode === 404 ||
        (error instanceof Error && ['NotFound', 'NoSuchKey'].includes(error.name))
      ) {
        throw new ApiError('AUDIO_UNAVAILABLE', 404);
      }
      throw new ApiError('STORAGE_UNAVAILABLE', 503);
    }
    if (!byteArray.byteLength || byteArray.byteLength > MAX_AUDIO_BYTES) {
      throw new ApiError('AUDIO_UNAVAILABLE', 404);
    }
    const freshChild = await this.db.childProfile.findUnique({
      where: { id: meta.childId },
      select: { deletedAt: true, consentActive: true, dataEpoch: true },
    });
    if (!freshChild || freshChild.deletedAt) throw new ApiError('NOT_FOUND', 404);
    if (!freshChild.consentActive || freshChild.dataEpoch !== meta.dataEpoch) {
      throw new ApiError('CONSENT_REQUIRED', 409);
    }
    const safeMime = meta.mimeType.split(';')[0]?.trim().toLowerCase() || 'audio/wav';
    return { bytes: Buffer.from(byteArray), mimeType: safeMime, byteSize: byteArray.byteLength };
  }

  // ==========================================================================
  // Milestones 4 & 6: Daily Path, 5-Box Leitner, Pronunciation Proxy & Voice Samples
  // ==========================================================================

  private async getProjectedEligibleCatalogSnapshot(): Promise<ProjectedEligibleCatalogSnapshot | null> {
    const hasTopLevelExerciseFindMany =
      typeof (this.db as unknown as { exercise?: { findMany?: unknown } })?.exercise?.findMany ===
      'function';
    if (!hasTopLevelExerciseFindMany) {
      return null;
    }
    const nowMs = this.now().getTime();
    const cached = this.projectedEligibleCatalogCache;
    if (cached && cached.expiresAtMs > nowMs) {
      return cached;
    }
    let pending = this.projectedEligibleCatalogInFlight;
    if (!pending) {
      pending = (async () => {
        const rawRows = await this.db.exercise.findMany({
          where: buildChildEligibleExerciseWhere({
            modelAudio: { not: null },
          }),
          select: {
            id: true,
            slug: true,
            title: true,
            targetText: true,
            acceptedAnswers: true,
            contentUnit: true,
            interactionMode: true,
            modelAudio: true,
            promptImage: true,
            ageBands: true,
            approved: true,
            enabled: true,
            status: true,
            approvalTier: true,
            mediaSource: true,
            phonologicalPair: true,
            minimalPairText: true,
            minimalPairAudio: true,
            minimalPairImage: true,
            tones: true,
            articulatoryCue: true,
          },
          take: DAILY_ELIGIBLE_CATALOG_MAX_ENTRIES,
          orderBy: [{ approvalTier: 'asc' }, { difficulty: 'asc' }, { id: 'asc' }],
        });
        const projected: ProjectedEligibleCatalogRow[] = [];
        const eligible46: CatalogExerciseCandidate[] = [];
        const eligible78: CatalogExerciseCandidate[] = [];
        for (const row of rawRows) {
          if (row.status && row.status !== 'APPROVED') continue;
          if (row.mediaSource === 'SYNTHETIC_TTS') continue;
          if (!row.modelAudio || !this.hasPublicAsset(row.modelAudio)) continue;
          if (row.promptImage) this.hasPublicAsset(row.promptImage);
          if (row.minimalPairAudio) this.hasPublicAsset(row.minimalPairAudio);
          if (row.minimalPairImage) this.hasPublicAsset(row.minimalPairImage);
          const precomputed = precomputeExerciseTraits({
            targetText: row.targetText,
            phonologicalPair: row.phonologicalPair,
            minimalPairText: row.minimalPairText,
          });
          const projectedRow: ProjectedEligibleCatalogRow = {
            id: row.id,
            slug: row.slug,
            title: row.title,
            targetText: row.targetText,
            acceptedAnswers: row.acceptedAnswers,
            contentUnit: row.contentUnit,
            interactionMode: row.interactionMode,
            modelAudio: row.modelAudio,
            promptImage: row.promptImage,
            ageBands: Array.isArray(row.ageBands) ? [...row.ageBands] : [],
            approved: Boolean(row.approved),
            enabled: Boolean(row.enabled),
            status: row.status,
            approvalTier: row.approvalTier,
            mediaSource: row.mediaSource,
            phonologicalPair: row.phonologicalPair,
            minimalPairText: row.minimalPairText,
            minimalPairAudio: row.minimalPairAudio,
            minimalPairImage: row.minimalPairImage,
            tones: row.tones,
            articulatoryCue: row.articulatoryCue,
            precomputed,
          };
          projected.push(projectedRow);
          const candidate: CatalogExerciseCandidate = {
            id: projectedRow.id,
            slug: projectedRow.slug,
            title: projectedRow.title,
            targetText: projectedRow.targetText,
            acceptedAnswers: projectedRow.acceptedAnswers,
            contentUnit: projectedRow.contentUnit,
            interactionMode: projectedRow.interactionMode,
            modelAudio: projectedRow.modelAudio,
            promptImage: projectedRow.promptImage,
            phonologicalPair: projectedRow.phonologicalPair,
            minimalPairText: projectedRow.minimalPairText,
            minimalPairAudio: projectedRow.minimalPairAudio,
            minimalPairImage: projectedRow.minimalPairImage,
            tones: projectedRow.tones,
            articulatoryCue: projectedRow.articulatoryCue,
            precomputed,
          };
          if (this.isChildEligibleExercise(projectedRow, '4-6')) {
            eligible46.push(candidate);
          }
          if (this.isChildEligibleExercise(projectedRow, '7-8')) {
            eligible78.push(candidate);
          }
        }
        const snapshot: ProjectedEligibleCatalogSnapshot = {
          rows: projected,
          eligibleByAgeBand: {
            '4-6': eligible46,
            '7-8': eligible78,
          },
          wordToExerciseId: buildCanonicalExerciseWordIndex(projected),
          expiresAtMs: this.now().getTime() + DAILY_ELIGIBLE_CATALOG_TTL_MS,
        };
        this.projectedEligibleCatalogCache = snapshot;
        return snapshot;
      })().finally(() => {
        this.projectedEligibleCatalogInFlight = undefined;
      });
      this.projectedEligibleCatalogInFlight = pending;
    }
    return pending;
  }

  private async resolveCanonicalGameExerciseId(
    cleanWord: string,
  ): Promise<{ searched: boolean; exerciseId: string | null }> {
    if (!cleanWord) {
      return { searched: true, exerciseId: null };
    }
    const targetCandidate = cleanWord.toLocaleLowerCase('vi-VN');
    const canonicalCandidate = targetCandidate
      ? canonicalizeVietnameseTextOrthography(targetCandidate)
      : '';
    const topLevelExercise = (
      this.db as unknown as {
        exercise?: {
          findFirst?: (args: Record<string, unknown>) => Promise<{
            id: string;
            targetText?: unknown;
            title?: unknown;
          } | null>;
          findMany?: unknown;
        };
      }
    )?.exercise;

    if (typeof topLevelExercise?.findFirst === 'function') {
      const lookupVariants = Array.from(
        new Set([cleanWord, canonicalCandidate].filter(Boolean)),
      );
      const firstRow = await topLevelExercise.findFirst({
        where: {
          approved: true,
          enabled: true,
          OR: lookupVariants.flatMap(variant => [
            { targetText: { equals: variant, mode: 'insensitive' as const } },
            { title: { equals: variant, mode: 'insensitive' as const } },
          ]),
        },
        orderBy: { id: 'asc' },
      });
      if (firstRow) {
        const singleMap = buildCanonicalExerciseWordIndex([firstRow]);
        if (lookupCanonicalExerciseWord(singleMap, cleanWord) === firstRow.id) {
          return { searched: true, exerciseId: firstRow.id };
        }
      }
    }

    const nowMs = this.now().getTime();
    const warmEligible = this.projectedEligibleCatalogCache;
    if (warmEligible && warmEligible.expiresAtMs > nowMs) {
      const fromEligible = lookupCanonicalExerciseWord(warmEligible.wordToExerciseId, cleanWord);
      if (fromEligible) {
        return { searched: true, exerciseId: fromEligible };
      }
    }
    if (typeof topLevelExercise?.findMany !== 'function') {
      return { searched: false, exerciseId: null };
    }
    let indexSnapshot = this.canonicalWordIndexCache;
    if (!indexSnapshot || indexSnapshot.expiresAtMs <= nowMs) {
      let pending = this.canonicalWordIndexInFlight;
      if (!pending) {
        pending = (async () => {
          const rows = await this.db.exercise.findMany({
            where: { approved: true, enabled: true },
            select: { id: true, targetText: true, title: true },
            take: DAILY_ELIGIBLE_CATALOG_MAX_ENTRIES,
            orderBy: { id: 'asc' },
          });
          const built: CanonicalWordIndexSnapshot = {
            wordToExerciseId: buildCanonicalExerciseWordIndex(rows),
            expiresAtMs: this.now().getTime() + DAILY_ELIGIBLE_CATALOG_TTL_MS,
          };
          this.canonicalWordIndexCache = built;
          return built;
        })().finally(() => {
          this.canonicalWordIndexInFlight = undefined;
        });
        this.canonicalWordIndexInFlight = pending;
      }
      indexSnapshot = await pending;
    }
    return {
      searched: true,
      exerciseId: lookupCanonicalExerciseWord(indexSnapshot.wordToExerciseId, cleanWord),
    };
  }

  async dailyPath(childId: string, userId: string, nowOverride?: Date, unitId?: string) {
    const now = nowOverride ?? this.now();
    const cachedSnapshot = await this.getProjectedEligibleCatalogSnapshot();
    const preloadedRows = cachedSnapshot?.rows ?? null;

    const txSnapshot = await this.runReadOnlyTx(async transaction => {
      const child = await this.requireViewer(transaction, childId, userId);
      this.assertChildAssentIfRequired(child);

      const fallbackRows = preloadedRows
        ? null
        : await transaction.exercise.findMany({
            where: buildChildEligibleExerciseWhere({
              ageBands: { has: child.ageBand },
              modelAudio: { not: null },
            }),
            take: 1500,
            orderBy: [{ approvalTier: 'asc' }, { difficulty: 'asc' }, { id: 'asc' }],
          });

      const reviewDelegate = (transaction as unknown as { reviewItem?: ReviewItemDbDelegate }).reviewItem;
      const dpDelegate = (transaction as unknown as { dailyProgress?: DailyProgressDbDelegate }).dailyProgress;
      const dayStr = formatVnDay(now);
      const dayDate = parseUtcDayDate(dayStr);

      const [reviewRows, progressRows, recentAttempts] = await Promise.all([
        typeof reviewDelegate?.findMany === 'function'
          ? reviewDelegate.findMany({
              where: { childId: child.id },
              include: { exercise: true },
              orderBy: [{ dueAt: 'asc' }, { box: 'asc' }],
              take: 500,
            })
          : Promise.resolve([] as ReviewItemRowLike[]),
        typeof dpDelegate?.findMany === 'function'
          ? dpDelegate.findMany({
              where: { childId: child.id },
              orderBy: { day: 'desc' },
              take: 30,
            })
          : Promise.resolve([] as DailyProgressRowLike[]),
        typeof (transaction.practiceAttempt as { findMany?: unknown })?.findMany === 'function'
          ? transaction.practiceAttempt.findMany({
              where: {
                childId: child.id,
                dataEpoch: child.dataEpoch,
                status: 'COMPLETED',
              },
              orderBy: { createdAt: 'desc' },
              take: 60,
              select: { snapshot: true, evaluation: true },
            })
          : Promise.resolve([]),
      ]);

      const todayProgress =
        progressRows.find(p => formatUtcDayDate(p.day) === dayStr) ??
        (await findDailyProgressForDay(dpDelegate, child.id, dayDate, dayStr));

      return {
        child,
        candidateRows: preloadedRows ?? fallbackRows ?? [],
        reviewRows,
        progressRows,
        todayProgress,
        recentAttempts,
      };
    });

    const { child, candidateRows, reviewRows, progressRows, todayProgress, recentAttempts } =
      txSnapshot;
    const ageKey: '4-6' | '7-8' = child.ageBand === '7-8' ? '7-8' : '4-6';
    const eligibleCatalog: CatalogExerciseCandidate[] = cachedSnapshot
      ? [...cachedSnapshot.eligibleByAgeBand[ageKey]]
      : candidateRows
          .filter(row => this.isChildEligibleExercise(row, child.ageBand))
          .map(row => ({
            id: row.id,
            slug: row.slug,
            title: row.title,
            targetText: row.targetText,
            acceptedAnswers: row.acceptedAnswers,
            contentUnit: row.contentUnit,
            interactionMode: row.interactionMode,
            modelAudio: row.modelAudio,
            promptImage: row.promptImage,
            phonologicalPair: row.phonologicalPair,
            minimalPairText: row.minimalPairText,
            minimalPairAudio: row.minimalPairAudio,
            minimalPairImage: row.minimalPairImage,
            tones: row.tones,
            articulatoryCue: row.articulatoryCue,
            precomputed:
              'precomputed' in row && row.precomputed
                ? row.precomputed
                : precomputeExerciseTraits({
                    targetText: row.targetText,
                    phonologicalPair: row.phonologicalPair,
                    minimalPairText: row.minimalPairText,
                  }),
          }));

    const recentGoalDays = progressRows
      .filter(p => p.goalMet)
      .map(p => formatUtcDayDate(p.day))
      .filter((d): d is string => Boolean(d));

    const recentAttemptConfusions = new Map<string, number>();
    for (const att of recentAttempts) {
      const evalRec = att.evaluation as { feedbackCode?: string } | null;
      if (evalRec?.feedbackCode === 'TARGET_MATCHED') continue;
      const snap = att.snapshot as { targetText?: string; phonologicalPair?: string } | null;
      const grp =
        snap?.phonologicalPair && snap.phonologicalPair !== 'other'
          ? snap.phonologicalPair
          : snap?.targetText
            ? detectPhonologicalPairGroup(snap.targetText)
            : null;
      if (grp && grp !== 'other') {
        recentAttemptConfusions.set(grp, (recentAttemptConfusions.get(grp) ?? 0) + 1);
      }
    }

    const cRec = child as Record<string, unknown>;
    return buildChildDailyPathResponse({
      child: {
        id: child.id,
        ageBand: child.ageBand,
        learnerProfile: cRec.learnerProfile,
        dailyGoalMinutes: cRec.dailyGoalMinutes,
        streakDays: cRec.streakDays,
        streakFreezes: cRec.streakFreezes,
        lastStreakDate: cRec.lastStreakDate as Date | string | null | undefined,
        focusPhonemePairs: cRec.focusPhonemePairs,
      },
      catalog: eligibleCatalog,
      reviewItems: reviewRows,
      todayProgress,
      recentGoalDays,
      recentAttemptConfusions,
      unitId: unitId ?? null,
      now,
      hasAsset: p => this.hasPublicAsset(p),
    });
  }

  async completeDailyTurn(
    childId: string,
    userId: string,
    rawInput: unknown,
    nowOverride?: Date,
  ) {
    const now = nowOverride ?? this.now();
    const rawRec =
      rawInput && typeof rawInput === 'object' && !Array.isArray(rawInput)
        ? (rawInput as Record<string, unknown>)
        : null;
    const cleanIdempotencyKey =
      typeof rawRec?.idempotencyKey === 'string' && rawRec.idempotencyKey.trim().length > 0
        ? z.string().trim().min(1).max(128).parse(rawRec.idempotencyKey)
        : null;

    const preParsedGameWord = (() => {
      if (!rawRec || rawRec.exerciseId) return null;
      const src = rawRec.source;
      if (src !== 'WORD_RAIN' && src !== 'SPEECH_GAME' && src !== 'NON_LA_JUMP') return null;
      const rawText =
        typeof rawRec.targetText === 'string'
          ? rawRec.targetText
          : typeof rawRec.word === 'string'
            ? rawRec.word
            : '';
      return normalizeVietnameseText(rawText).trim();
    })();
    const preResolvedGameLookup =
      preParsedGameWord !== null
        ? await this.resolveCanonicalGameExerciseId(preParsedGameWord)
        : { searched: false, exerciseId: null };

    return withSerializedChildDailyTurn(
      (this.db as unknown as object) ?? this,
      childId,
      async () => {
        const pendingRemainder: { commit: (() => void) | null } = { commit: null };
        const turnResponse = await this.db.$transaction(async transaction => {
          const child = await this.requireGuardian(transaction, childId, userId);
          if (!child.consentActive) throw new ApiError('CONSENT_REQUIRED', 409);
          this.assertChildAssentIfRequired(child);

          const hashedIdemKey = cleanIdempotencyKey
            ? createHash('sha256').update(cleanIdempotencyKey).digest('hex').slice(0, 32)
            : null;
          const idemAuditTargetId = hashedIdemKey
            ? `${child.id}:${child.dataEpoch}:${hashedIdemKey}`
            : null;
          const legacyRawTargetId = cleanIdempotencyKey
            ? `${child.id}:${child.dataEpoch}:${cleanIdempotencyKey}`
            : null;

          if (idemAuditTargetId) {
            const cached = getDailyTurnIdempotencyEntry(idemAuditTargetId, now.getTime());
            if (cached) {
              return cached;
            }
            const sysAuditDelegate = (
              transaction as unknown as {
                systemAuditEvent?: {
                  findFirst?: (args: {
                    where: Record<string, unknown>;
                    orderBy?: unknown;
                  }) => Promise<{ reason?: string | null; createdAt?: Date | string | null } | null>;
                };
              }
            ).systemAuditEvent;
            if (typeof sysAuditDelegate?.findFirst === 'function') {
              // R5 P0-1: Scope DAILY_TURN_IDEMPOTENT audit lookup strictly to the last 24h
              // so old keys never replay forever, while also checking legacy raw-key targetId
              // within the same 24h window for deploy-time retry safety.
              const since24h = new Date(now.getTime() - 24 * 3_600_000);
              const findRecentIdemAudit = async (targetId: string) => {
                const found = await sysAuditDelegate.findFirst!({
                  where: {
                    action: 'DAILY_TURN_IDEMPOTENT',
                    targetType: 'ChildProfile',
                    targetId,
                    createdAt: { gte: since24h },
                  },
                  orderBy: { createdAt: 'desc' },
                });
                if (!found) return null;
                if (found.createdAt) {
                  const createdMs =
                    found.createdAt instanceof Date
                      ? found.createdAt.getTime()
                      : new Date(String(found.createdAt)).getTime();
                  if (!Number.isNaN(createdMs) && createdMs < since24h.getTime()) {
                    return null;
                  }
                }
                return found;
              };

              let priorAudit = await findRecentIdemAudit(idemAuditTargetId);
              if (!priorAudit && legacyRawTargetId && legacyRawTargetId !== idemAuditTargetId) {
                priorAudit = await findRecentIdemAudit(legacyRawTargetId);
              }
              if (typeof priorAudit?.reason === 'string' && priorAudit.reason.trim().startsWith('{')) {
                try {
                  const parsedPrior = CompleteDailyTurnResponse.safeParse(
                    JSON.parse(priorAudit.reason),
                  );
                  if (parsedPrior.success) {
                    setDailyTurnIdempotencyEntry(idemAuditTargetId, parsedPrior.data, now.getTime());
                    return parsedPrior.data;
                  }
                } catch {
                  // Ignore malformed audit reason and execute turn normally
                }
              }
            }
          }

          const parsedTurnInput = CompleteDailyTurnInput.parse(rawInput);
          let effectiveRawInput: unknown = parsedTurnInput;
          let skipReviewItem = false;
          const isGameTurnSource =
            parsedTurnInput.source === 'WORD_RAIN' ||
            parsedTurnInput.source === 'SPEECH_GAME' ||
            parsedTurnInput.source === 'NON_LA_JUMP';
          if (!parsedTurnInput.exerciseId && isGameTurnSource) {
            const gameParsed = parsedTurnInput;
            const cleanWord = normalizeVietnameseText(
              gameParsed.targetText ?? gameParsed.word ?? '',
            ).trim();
            const targetCandidate = cleanWord.toLocaleLowerCase('vi-VN');
            const canonicalCandidate = targetCandidate
              ? canonicalizeVietnameseTextOrthography(targetCandidate)
              : '';
            const matchesExactWord = (row: { targetText?: unknown; title?: unknown }): boolean => {
              const normTarget =
                typeof row.targetText === 'string'
                  ? normalizeVietnameseText(row.targetText).toLocaleLowerCase('vi-VN')
                  : '';
              if (
                normTarget &&
                (normTarget === targetCandidate ||
                  (Boolean(canonicalCandidate) &&
                    canonicalizeVietnameseTextOrthography(normTarget) === canonicalCandidate))
              ) {
                return true;
              }
              const normTitle =
                typeof row.title === 'string'
                  ? normalizeVietnameseText(row.title).toLocaleLowerCase('vi-VN')
                  : '';
              return Boolean(
                normTitle &&
                  (normTitle === targetCandidate ||
                    (Boolean(canonicalCandidate) &&
                      canonicalizeVietnameseTextOrthography(normTitle) === canonicalCandidate)),
              );
            };

            let matchedExercise: { id: string } | null = preResolvedGameLookup.searched
              ? preResolvedGameLookup.exerciseId
                ? { id: preResolvedGameLookup.exerciseId }
                : null
              : null;
            if (
              !preResolvedGameLookup.searched &&
              cleanWord.length > 0 &&
              typeof (transaction.exercise as { findFirst?: unknown })?.findFirst === 'function'
            ) {
              const lookupVariants = Array.from(
                new Set([cleanWord, canonicalCandidate].filter(Boolean)),
              );
              const firstRow = await transaction.exercise.findFirst({
                where: {
                  approved: true,
                  enabled: true,
                  OR: lookupVariants.flatMap(variant => [
                    { targetText: { equals: variant, mode: 'insensitive' as const } },
                    { title: { equals: variant, mode: 'insensitive' as const } },
                  ]),
                },
                orderBy: { id: 'asc' },
              });
              if (firstRow && matchesExactWord(firstRow)) {
                matchedExercise = { id: firstRow.id };
              }
            }

            if (
              !preResolvedGameLookup.searched &&
              !matchedExercise &&
              cleanWord.length > 0 &&
              typeof (transaction.exercise as { findMany?: unknown })?.findMany === 'function'
            ) {
              const rows = await transaction.exercise.findMany({
                where: { approved: true, enabled: true },
                select: { id: true, targetText: true, title: true },
                take: 2000,
              });
              const exactRow = rows.find(r => matchesExactWord(r));
              if (exactRow) {
                matchedExercise = { id: exactRow.id };
              }
            }

            if (!matchedExercise) {
              skipReviewItem = true;
            }
            effectiveRawInput = {
              exerciseId: matchedExercise?.id ?? '00000000-0000-4000-8000-000000000000',
              verdict: gameParsed.verdict,
              ...(gameParsed.xpEarned !== undefined ? { xpEarned: gameParsed.xpEarned } : {}),
              ...(gameParsed.durationSeconds !== undefined
                ? { durationSeconds: gameParsed.durationSeconds }
                : {}),
              ...(gameParsed.lessonCompleted !== undefined
                ? { lessonCompleted: gameParsed.lessonCompleted }
                : {}),
              ...(gameParsed.idempotencyKey !== undefined
                ? { idempotencyKey: gameParsed.idempotencyKey }
                : {}),
              ...(gameParsed.unitId !== undefined ? { unitId: gameParsed.unitId } : {}),
              ...(gameParsed.phonemeGroup && gameParsed.verdict === 'CONFUSED'
                ? { confusedGroup: gameParsed.phonemeGroup }
                : {}),
              source: gameParsed.source,
            };
          }

          if (!skipReviewItem) {
            const parsedExId = z
              .object({ exerciseId: z.string().uuid() })
              .passthrough()
              .parse(effectiveRawInput).exerciseId;
            if (typeof (transaction.exercise as { findUnique?: unknown })?.findUnique === 'function') {
              const ex = await transaction.exercise.findUnique({ where: { id: parsedExId } });
              if (!ex) throw new ApiError('NOT_FOUND', 404);
            }
          }

          const cRec = child as Record<string, unknown>;
          const res = await recordChildDailyTurn({
            tx: transaction as unknown as Parameters<typeof recordChildDailyTurn>[0]['tx'],
            child: {
              id: child.id,
              dailyGoalMinutes: cRec.dailyGoalMinutes,
              streakDays: cRec.streakDays,
              streakFreezes: cRec.streakFreezes,
              lastStreakDate: cRec.lastStreakDate as Date | string | null | undefined,
            },
            rawInput: effectiveRawInput,
            skipReviewItem,
            deferRemainderCommit: true,
            onRemainderReady: commitFn => {
              pendingRemainder.commit = commitFn;
            },
            now,
          });

          if (idemAuditTargetId) {
            if (
              typeof (transaction as { systemAuditEvent?: { create?: unknown } }).systemAuditEvent
                ?.create === 'function'
            ) {
              await transaction.systemAuditEvent.create({
                data: {
                  actorId: userId,
                  action: 'DAILY_TURN_IDEMPOTENT',
                  targetType: 'ChildProfile',
                  targetId: idemAuditTargetId,
                  reason: JSON.stringify(res),
                },
              });
            }
            setDailyTurnIdempotencyEntry(idemAuditTargetId, res, now.getTime());
          }

          return res;
        });

        pendingRemainder.commit?.();
        return turnResponse;
      },
    );
  }

  async reviewQueue(childId: string, userId: string, nowOverride?: Date) {
    const now = nowOverride ?? new Date();
    return this.runReadOnlyTx(async transaction => {
      const child = await this.requireViewer(transaction, childId, userId);
      this.assertChildAssentIfRequired(child);
      const reviewDelegate = (transaction as unknown as { reviewItem?: ReviewItemDbDelegate }).reviewItem;
      const rows =
        typeof reviewDelegate?.findMany === 'function'
          ? await reviewDelegate.findMany({
              where: { childId: child.id },
              include: { exercise: true },
              orderBy: [{ dueAt: 'asc' }, { box: 'asc' }],
              take: 500,
            })
          : [];
      return buildChildReviewQueue({
        childId: child.id,
        rows,
        now,
      });
    });
  }

  private assertRawAudioRequest(audioBytes: Buffer, mimeType: string): string {
    if (!audioBytes.length) throw new ApiError('INVALID_AUDIO', 400);
    if (audioBytes.length > MAX_AUDIO_BYTES) throw new ApiError('PAYLOAD_TOO_LARGE', 413);
    const baseMime = mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
    const allowedMimes = new Set([
      'audio/wav',
      'audio/x-wav',
      'audio/webm',
      'audio/mp4',
      'audio/x-m4a',
      'audio/m4a',
      'audio/ogg',
      'application/octet-stream',
    ]);
    if (!allowedMimes.has(baseMime)) {
      throw new ApiError('UNSUPPORTED_MEDIA', 415);
    }
    return baseMime === 'application/octet-stream' ? 'audio/wav' : baseMime;
  }

  async pronunciationScore(
    childId: string,
    userId: string,
    audioBytes: Buffer,
    mimeType: string,
    rawQuery: unknown = {},
    correlationId?: string,
  ) {
    const cleanMime = this.assertRawAudioRequest(audioBytes, mimeType);
    this.consumeActorQuota('pronunciation-score', userId, 60);
    const parsedQuery = z
      .object({
        targetText: z.string().max(160).optional(),
        exerciseId: z.string().uuid().optional(),
      })
      .parse(rawQuery ?? {});

    const ctx = await this.db.$transaction(async transaction => {
      const actor = await transaction.user.findUnique({
        where: { id: userId },
        select: { id: true, role: true, status: true },
      });
      const isAdminAll = Boolean(
        actor && actor.status === 'ACTIVE' && canRolePerform(actor.role, 'CHILD_ADMIN_ALL'),
      );
      const child = isAdminAll
        ? await this.lockChild(transaction, childId)
        : await this.requireViewer(transaction, childId, userId);
      if (!child.consentActive) throw new ApiError('CONSENT_REQUIRED', 409);
      this.assertChildAssentIfRequired(child);

      let targetText = parsedQuery.targetText?.trim() ?? '';
      if (!targetText && parsedQuery.exerciseId) {
        const ex = await transaction.exercise.findUnique({
          where: { id: parsedQuery.exerciseId },
        });
        if (ex) targetText = ex.targetText;
      }
      if (!targetText) {
        throw new ApiError('INVALID_INPUT', 400);
      }

      const cRec = child as Record<string, unknown>;
      return {
        targetText,
        learnerProfile: normalizeLearnerProfile(cRec.learnerProfile),
        ageBand: (child.ageBand === '7-8' ? '7-8' : '4-6') as AgeBandType,
      };
    });

    if (this.isGameVoiceTurnBusy()) {
      throw new ApiError('SPEECH_UNAVAILABLE', 503, 'MODEL_BUSY', 'MODEL_BUSY');
    }
    const speechBase = (process.env.SPEECH_URL ?? 'http://127.0.0.1:8001').replace(/\/+$/, '');
    this.activeGameVoiceTurns += 1;
    try {
      return await proxyPronunciationScore({
        speechBase,
        audioBytes,
        mimeType: cleanMime,
        targetText: ctx.targetText,
        learnerProfile: ctx.learnerProfile,
        ageBand: ctx.ageBand,
        correlationId: correlationId ?? randomUUID(),
        timeoutMs: Math.min(speechTimeoutMs(process.env.SPEECH_TIMEOUT_MS), 8_500),
      });
    } finally {
      this.activeGameVoiceTurns = Math.max(0, this.activeGameVoiceTurns - 1);
    }
  }

  async pronunciationQuick(
    childId: string,
    userId: string,
    audioBytes: Buffer,
    mimeType: string,
    rawQuery: unknown = {},
    correlationId?: string,
  ) {
    const cleanMime = this.assertRawAudioRequest(audioBytes, mimeType);
    this.consumeActorQuota('pronunciation-quick', userId, 90);
    const parsedQuery = z
      .object({
        candidates: z.union([z.string().max(2048), z.array(z.string().max(160))]).optional(),
        targetText: z.string().max(160).optional(),
      })
      .parse(rawQuery ?? {});

    const candidates = parseQuickCandidatesParam(parsedQuery.candidates, parsedQuery.targetText);

    const ctx = await this.db.$transaction(async transaction => {
      const actor = await transaction.user.findUnique({
        where: { id: userId },
        select: { id: true, role: true, status: true },
      });
      const isAdminAll = Boolean(
        actor && actor.status === 'ACTIVE' && canRolePerform(actor.role, 'CHILD_ADMIN_ALL'),
      );
      const child = isAdminAll
        ? await this.lockChild(transaction, childId)
        : await this.requireViewer(transaction, childId, userId);
      if (!child.consentActive) throw new ApiError('CONSENT_REQUIRED', 409);
      this.assertChildAssentIfRequired(child);

      const cRec = child as Record<string, unknown>;
      return {
        learnerProfile: normalizeLearnerProfile(cRec.learnerProfile),
        ageBand: (child.ageBand === '7-8' ? '7-8' : '4-6') as AgeBandType,
      };
    });

    if (this.isGameVoiceTurnBusy()) {
      throw new ApiError('SPEECH_UNAVAILABLE', 503, 'MODEL_BUSY', 'MODEL_BUSY');
    }
    const speechBase = (process.env.SPEECH_URL ?? 'http://127.0.0.1:8001').replace(/\/+$/, '');
    this.activeGameVoiceTurns += 1;
    try {
      return await proxyPronunciationQuick({
        speechBase,
        audioBytes,
        mimeType: cleanMime,
        candidates,
        targetText: parsedQuery.targetText ?? null,
        learnerProfile: ctx.learnerProfile,
        ageBand: ctx.ageBand,
        correlationId: correlationId ?? randomUUID(),
        timeoutMs: Math.min(speechTimeoutMs(process.env.SPEECH_TIMEOUT_MS), 4_500),
      });
    } finally {
      this.activeGameVoiceTurns = Math.max(0, this.activeGameVoiceTurns - 1);
    }
  }

  private async requireVoiceSampleStudioActor(transaction: Transaction, userId: string) {
    const actor = await transaction.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, status: true },
    });
    if (!actor) throw new ApiError('UNAUTHENTICATED', 401);
    if (actor.status === 'LOCKED') throw new ApiError('ACCOUNT_LOCKED', 423);
    if (actor.status === 'PENDING_VERIFICATION') {
      throw new ApiError('EMAIL_VERIFICATION_REQUIRED', 403);
    }
    if (!canRolePerform(actor.role, 'CONTENT_EDIT') && normalizeRole(actor.role) !== 'ADMIN') {
      throw new ApiError('FORBIDDEN', 403);
    }
    return actor;
  }

  async adminCreateVoiceSample(userId: string, rawInput: unknown) {
    return this.db.$transaction(async transaction => {
      await this.requireVoiceSampleStudioActor(transaction, userId);
      const delegate = (transaction as unknown as { voiceSample?: VoiceSampleDbDelegate })
        .voiceSample;
      const created = await createVoiceSampleMetadata({
        delegate,
        actorUserId: userId,
        rawInput,
      });
      if (
        typeof (transaction as { systemAuditEvent?: { create?: unknown } }).systemAuditEvent
          ?.create === 'function'
      ) {
        await transaction.systemAuditEvent.create({
          data: {
            actorId: userId,
            action: 'VOICE_SAMPLE_CREATED',
            targetType: 'VoiceSample',
            targetId: created.id,
          },
        });
      }
      return created;
    });
  }

  async adminUploadVoiceSampleAudio(
    userId: string,
    sampleId: string,
    audioBytes: Buffer,
    mimeType: string,
  ) {
    await this.db.$transaction(async transaction => {
      await this.requireVoiceSampleStudioActor(transaction, userId);
    });
    this.consumeActorQuota('admin-voice-sample-upload', userId, 60);
    const delegate = (this.db as unknown as { voiceSample?: VoiceSampleDbDelegate }).voiceSample;
    const customDir =
      (this as unknown as { voiceSamplesDir?: string }).voiceSamplesDir ??
      process.env.VOICE_SAMPLES_DIR?.trim();
    const updated = await storeVoiceSampleAudio({
      delegate,
      sampleId,
      bytes: audioBytes,
      mimeType,
      storageDir: customDir || '.local/voice-samples',
      putS3Object:
        typeof (this.storage as { send?: unknown })?.send === 'function' && this.bucket
          ? async (key, bytes, sha256) => {
              await this.storage.send(
                new PutObjectCommand({
                  Bucket: this.bucket,
                  Key: key,
                  Body: bytes,
                  ContentType: 'audio/wav',
                  Metadata: { sha256 },
                }),
                { abortSignal: AbortSignal.timeout(5_000) },
              );
            }
          : undefined,
      deleteS3Object:
        typeof (this.storage as { send?: unknown })?.send === 'function' && this.bucket
          ? async key => {
              await this.storage.send(
                new DeleteObjectCommand({
                  Bucket: this.bucket,
                  Key: key,
                }),
                { abortSignal: AbortSignal.timeout(5_000) },
              );
            }
          : undefined,
    });
    if (
      typeof (this.db as { systemAuditEvent?: { create?: unknown } }).systemAuditEvent?.create ===
      'function'
    ) {
      await this.db.systemAuditEvent.create({
        data: {
          actorId: userId,
          action: 'VOICE_SAMPLE_AUDIO_UPLOADED',
          targetType: 'VoiceSample',
          targetId: updated.id,
        },
      });
    }
    return updated;
  }

  async adminListVoiceSamples(userId: string) {
    return this.db.$transaction(async transaction => {
      await this.requireVoiceSampleStudioActor(transaction, userId);
      const delegate = (transaction as unknown as { voiceSample?: VoiceSampleDbDelegate })
        .voiceSample;
      const [rows, totalCountOverride, uploadedAudioCountOverride] = await Promise.all([
        typeof delegate?.findMany === 'function'
          ? delegate.findMany({
              orderBy: { createdAt: 'desc' },
              take: 5000,
            })
          : Promise.resolve([]),
        typeof delegate?.count === 'function'
          ? delegate.count()
          : Promise.resolve(undefined),
        typeof delegate?.count === 'function'
          ? delegate.count({
              where: {
                objectKey: { not: null },
                byteSize: { gt: 0 },
                durationSeconds: { gt: 0 },
              },
            })
          : Promise.resolve(undefined),
      ]);
      return buildVoiceSampleListResponse(rows, {
        maxItems: 500,
        totalCountOverride,
        uploadedAudioCountOverride,
      });
    });
  }

  async adminExportVoiceSamplesManifest(userId: string) {
    return this.db.$transaction(async transaction => {
      await this.requireVoiceSampleStudioActor(transaction, userId);
      this.consumeActorQuota('admin-voice-sample-export', userId, 20);
      const delegate = (transaction as unknown as { voiceSample?: VoiceSampleDbDelegate })
        .voiceSample;
      const rows =
        typeof delegate?.findMany === 'function'
          ? await delegate.findMany({
              where: {
                objectKey: { not: null },
                byteSize: { gt: 0 },
                durationSeconds: { gt: 0 },
              },
              orderBy: { createdAt: 'asc' },
              take: 5000,
            })
          : [];
      const manifest = buildVoiceSampleExportManifest(rows);
      if (
        typeof (transaction as { systemAuditEvent?: { create?: unknown } }).systemAuditEvent
          ?.create === 'function'
      ) {
        await transaction.systemAuditEvent.create({
          data: {
            actorId: userId,
            action: 'VOICE_SAMPLE_MANIFEST_EXPORTED',
            targetType: 'VoiceSample',
            targetId: `samples:${manifest.totalUploadedSamples}`,
          },
        });
      }
      return manifest;
    });
  }
}

const dailyTurnLocksByScope = new WeakMap<object, Map<string, Promise<void>>>();

async function withSerializedChildDailyTurn<T>(
  scope: object,
  childId: string,
  task: () => Promise<T>,
): Promise<T> {
  let locks = dailyTurnLocksByScope.get(scope);
  if (!locks) {
    locks = new Map();
    dailyTurnLocksByScope.set(scope, locks);
  }
  const prev = locks.get(childId) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(task);
  const settled = next.then(
    () => undefined,
    () => undefined,
  );
  locks.set(childId, settled);
  try {
    return await next;
  } finally {
    if (locks.get(childId) === settled) {
      locks.delete(childId);
    }
  }
}
