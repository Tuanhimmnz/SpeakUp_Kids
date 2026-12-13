import 'dotenv/config';
import { posix } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { checkContentApprovalReadiness } from '../apps/api/src/content-media.js';
import { CURATED_CC0_VIETNAMESE_SEEDS } from '../apps/api/src/seed.js';

const LEGACY_DEMO_ADMIN_EMAIL = 'demo.admin@example.test';
const BASE_APPROVED_SEED_ID = '00000000-0000-4000-8000-000000000001';
const CURATED_CC0_SEED_IDS = new Set(CURATED_CC0_VIETNAMESE_SEEDS.map(item => item.id));
const REMEDIATION_CHUNK_SIZE = 500;
const REMEDIATION_TX_TIMEOUT_MS = 60_000;

/**
 * Deterministic RFC 4122 Nil UUID for CLI remediation audit events so `SystemAuditEvent.actorId` (`@db.Uuid`)
 * and `SystemAuditEventItem` (`z.string().uuid()`) remain valid on PostgreSQL without impersonating target users.
 */
export const SYSTEM_REMEDIATION_CLI_ACTOR_ID = '00000000-0000-0000-0000-000000000000';
export const SYSTEM_REMEDIATION_CLI_TAG = 'SYSTEM_REMEDIATION_CLI';

export interface LegacyRemediationSummary {
  mode: 'DRY_RUN' | 'APPLIED';
  legacyDemoAdminFound: boolean;
  legacyDemoAdminStatus: string | null;
  legacyDemoAdminActiveSessions: number;
  legacyDemoAdminLockedAndRevoked: boolean;
  invalidApprovedExercisesFound: number;
  invalidApprovedExerciseSlugs: string[];
  invalidApprovedExercisesDemoted: number;
  baseSeedNeedsRepair?: boolean;
  baseSeedRepaired?: boolean;
  buckets?: {
    draftClearedSineAudio: number;
    draftInvalidMediaOrSemantic: number;
    validatedUnreviewed: number;
  };
}

function chunkIds(ids: string[], chunkSize = REMEDIATION_CHUNK_SIZE): string[][] {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += chunkSize) {
    chunks.push(ids.slice(i, i + chunkSize));
  }
  return chunks;
}

/**
 * Safe remediation tool for legacy live/VPS state (`SP-03`, `SP-04`, `SP9-11`):
 * 1. Audits `demo.admin@example.test` in an isolated transaction; when `--apply` is passed,
 *    locks the account (`status = 'LOCKED'`), enforces `emailOtpEnabled = true`, increments `tokenVersion`,
 *    and revokes all active `RefreshSession` rows.
 * 2. Audits all exercises with `approved = true`, `enabled = true`, `status = 'APPROVED'`, or
 *    `modelAudio = '/model-cat.wav'` (across the entire catalog, not only `starter-*`).
 *    Groups remediations by target state and executes chunked `updateMany` batches of 500 IDs
 *    with `{ timeout: 60_000 }`.
 *
 * Defaults to read-only `DRY_RUN` unless `--apply` is explicitly supplied by the operator.
 */
export async function remediateLegacyDemoAndCatalog(options: {
  db?: PrismaClient;
  apply?: boolean;
  now?: Date;
  publicRoot?: string;
} = {}): Promise<LegacyRemediationSummary> {
  const apply = Boolean(options.apply);
  const now = options.now ?? new Date();
  const ownsClient = !options.db;
  const db = options.db ?? new PrismaClient();

  try {
    const legacyAdmin = await db.user.findUnique({
      where: { email: LEGACY_DEMO_ADMIN_EMAIL },
    });
    const activeSessions = legacyAdmin
      ? await db.refreshSession.count({
          where: { userId: legacyAdmin.id, revokedAt: null },
        })
      : 0;

    const approvedCandidates = await db.exercise.findMany({
      where: {
        OR: [
          { id: BASE_APPROVED_SEED_ID },
          { approved: true },
          { enabled: true },
          { status: 'APPROVED' },
          { modelAudio: { contains: 'model-cat.wav' } },
        ],
      },
    });

    const invalidRows: typeof approvedCandidates = [];
    const draftClearSineIds: string[] = [];
    const draftDemoteIds: string[] = [];
    const validatedDemoteIds: string[] = [];
    let baseSeedNeedsRepair = false;

    for (const row of approvedCandidates) {
      const rawAudio = row.modelAudio?.trim() ?? '';
      const normalizedAudio = rawAudio ? posix.normalize(rawAudio.replaceAll('\\', '/')) : '';
      const hasPlaceholderSine =
        normalizedAudio === '/model-cat.wav' || normalizedAudio === 'model-cat.wav';

      if (row.id === BASE_APPROVED_SEED_ID) {
        if (
          hasPlaceholderSine ||
          row.interactionMode !== 'PICTURE_NAMING' ||
          row.promptImage !== '/cat.svg' ||
          row.modelAudio !== null ||
          !row.mediaSource ||
          !row.mediaLicense ||
          row.mediaMimeType !== 'image/svg+xml' ||
          row.status !== 'APPROVED' ||
          !row.approved ||
          !row.enabled ||
          row.approvalTier !== 'REVIEWED'
        ) {
          baseSeedNeedsRepair = true;
        }
        continue;
      }

      const readiness = await checkContentApprovalReadiness(
        {
          interactionMode: row.interactionMode,
          targetText: row.targetText,
          modelAudio: row.modelAudio ?? null,
          promptImage: row.promptImage ?? null,
          mediaSource: row.mediaSource ?? null,
          mediaLicense: row.mediaLicense ?? null,
        },
        options.publicRoot,
      );
      const isMarkedApprovedOrEnabled = Boolean(
        row.approved || row.enabled || row.status === 'APPROVED',
      );
      const isCuratedVerifiedSeed =
        CURATED_CC0_SEED_IDS.has(row.id) && row.mediaSource === 'CURATED_CC0';
      const lacksHumanReview =
        isMarkedApprovedOrEnabled &&
        !isCuratedVerifiedSeed &&
        !row.reviewedById &&
        !row.approvedById;

      if (hasPlaceholderSine) {
        invalidRows.push(row);
        draftClearSineIds.push(row.id);
      } else if (!readiness.approvable && (isMarkedApprovedOrEnabled || row.slug?.startsWith('starter-'))) {
        invalidRows.push(row);
        draftDemoteIds.push(row.id);
      } else if (lacksHumanReview) {
        invalidRows.push(row);
        validatedDemoteIds.push(row.id);
      }
    }

    let adminRemediated = false;
    let exercisesDemoted = 0;
    let baseSeedRepaired = false;

    if (apply) {
      if (legacyAdmin && (legacyAdmin.status !== 'LOCKED' || !legacyAdmin.emailOtpEnabled || activeSessions > 0)) {
        await db.$transaction(async tx => {
          await tx.user.update({
            where: { id: legacyAdmin.id },
            data: {
              status: 'LOCKED',
              emailOtpEnabled: true,
              tokenVersion: { increment: 1 },
            },
          });
          await tx.refreshSession.updateMany({
            where: { userId: legacyAdmin.id, revokedAt: null },
            data: { revokedAt: now },
          });
          await tx.systemAuditEvent.create({
            data: {
              actorId: SYSTEM_REMEDIATION_CLI_ACTOR_ID,
              action: 'LEGACY_DEMO_ADMIN_REVOKED',
              targetType: 'User',
              targetId: legacyAdmin.id,
              reason: `[${SYSTEM_REMEDIATION_CLI_TAG}] Locked legacy demo.admin fixture account, bumped tokenVersion, and revoked refresh sessions (SP-04)`,
              createdAt: now,
            },
          });
          adminRemediated = true;
        });
      }

      if (invalidRows.length > 0 || baseSeedNeedsRepair) {
        exercisesDemoted = await db.$transaction(
          async tx => {
            let txDemoted = 0;

            if (baseSeedNeedsRepair) {
              const baseSeedRepairData = {
                interactionMode: 'PICTURE_NAMING',
                promptImage: '/cat.svg',
                modelAudio: null,
                mediaSource: 'INTERNAL_SVG_FIXTURE',
                mediaLicense: 'PROJECT-OWNED-1.0',
                mediaMimeType: 'image/svg+xml',
                status: 'APPROVED',
                approvalTier: 'REVIEWED',
                reviewDecision: 'APPROVE',
                approved: true,
                enabled: true,
                updatedAt: now,
              };
              if (typeof (tx.exercise as { update?: unknown }).update === 'function') {
                await tx.exercise.update({
                  where: { id: BASE_APPROVED_SEED_ID },
                  data: baseSeedRepairData,
                });
              } else {
                await tx.exercise.updateMany({
                  where: { id: { in: [BASE_APPROVED_SEED_ID] } },
                  data: baseSeedRepairData,
                });
              }
            }

            for (const chunk of chunkIds(draftClearSineIds)) {
              const res = await tx.exercise.updateMany({
                where: { id: { in: chunk } },
                data: {
                  approved: false,
                  enabled: false,
                  status: 'DRAFT',
                  approvalTier: 'DRAFT',
                  approvedById: null,
                  approvedAt: null,
                  modelAudio: null,
                  updatedAt: now,
                },
              });
              txDemoted += res.count;
            }

            for (const chunk of chunkIds(draftDemoteIds)) {
              const res = await tx.exercise.updateMany({
                where: { id: { in: chunk } },
                data: {
                  approved: false,
                  enabled: false,
                  status: 'DRAFT',
                  approvalTier: 'DRAFT',
                  approvedById: null,
                  approvedAt: null,
                  updatedAt: now,
                },
              });
              txDemoted += res.count;
            }

            for (const chunk of chunkIds(validatedDemoteIds)) {
              const res = await tx.exercise.updateMany({
                where: { id: { in: chunk } },
                data: {
                  approved: false,
                  enabled: false,
                  status: 'VALIDATED',
                  approvalTier: 'VALIDATED',
                  approvedById: null,
                  approvedAt: null,
                  updatedAt: now,
                },
              });
              txDemoted += res.count;
            }

            await tx.systemAuditEvent.create({
              data: {
                actorId: SYSTEM_REMEDIATION_CLI_ACTOR_ID,
                action: 'CATALOG_LEGACY_REMEDIATED',
                targetType: 'ExerciseCatalog',
                targetId: `demoted:${txDemoted}`,
                reason: `[${SYSTEM_REMEDIATION_CLI_TAG}] Demoted ${txDemoted} exercises (clearSine=${draftClearSineIds.length}, draftInvalid=${draftDemoteIds.length}, validatedUnreviewed=${validatedDemoteIds.length}, baseSeedRepaired=${baseSeedNeedsRepair})`,
                createdAt: now,
              },
            });

            return txDemoted;
          },
          { timeout: REMEDIATION_TX_TIMEOUT_MS },
        );
        if (baseSeedNeedsRepair) {
          baseSeedRepaired = true;
        }
      }
    }

    return {
      mode: apply ? 'APPLIED' : 'DRY_RUN',
      legacyDemoAdminFound: Boolean(legacyAdmin),
      legacyDemoAdminStatus: legacyAdmin?.status ?? null,
      legacyDemoAdminActiveSessions: activeSessions,
      legacyDemoAdminLockedAndRevoked: adminRemediated,
      invalidApprovedExercisesFound: invalidRows.length,
      invalidApprovedExerciseSlugs: invalidRows.map(r => r.slug ?? r.id),
      invalidApprovedExercisesDemoted: exercisesDemoted,
      baseSeedNeedsRepair,
      baseSeedRepaired,
      buckets: {
        draftClearedSineAudio: draftClearSineIds.length,
        draftInvalidMediaOrSemantic: draftDemoteIds.length,
        validatedUnreviewed: validatedDemoteIds.length,
      },
    };
  } finally {
    if (ownsClient) {
      await db.$disconnect();
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const apply = process.argv.includes('--apply');
  remediateLegacyDemoAndCatalog({ apply })
    .then(summary => {
      console.log(JSON.stringify(summary, null, 2));
      if (!apply) {
        console.log('[remediate-legacy] Chế độ DRY_RUN (chỉ kiểm tra, chưa ghi DB). Truyền --apply sau khi được người vận hành phê duyệt.');
      }
    })
    .catch(err => {
      const code = err instanceof Error ? err.message.split(':')[0] : 'REMEDIATION_FAILED';
      console.error(`[remediate-legacy] Lỗi thực thi (${code}).`);
      process.exitCode = 1;
    });
}
