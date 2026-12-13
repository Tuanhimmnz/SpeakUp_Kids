import 'dotenv/config';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PrismaClient } from '@prisma/client';

export const BASE_APPROVED_SEED_ID = '00000000-0000-4000-8000-000000000001';

export interface DowngradeGeneratedContentReport {
  status: 'PASS' | 'DB_UNAVAILABLE';
  evidenceKind: 'content-governance-remediation';
  findingIds: string[];
  startedAt: string;
  finishedAt: string;
  databaseConnected: boolean;
  message: string;
  downgradedExercisesCount: number;
  resetSampleBatchesCount: number;
  preservedSeedExerciseId: string;
  preservedSeedApproved: boolean | null;
  countsAfter: {
    validatedUnapproved: number;
    humanApprovedReadyForChild: number;
    pendingHumanSampleBatches: number;
  } | null;
}

export async function downgradeGeneratedContent(options: { outputPath?: string } = {}): Promise<DowngradeGeneratedContentReport> {
  const startedAt = new Date().toISOString();
  const outPath = resolve(options.outputPath ?? 'docs/evidence/content-downgrade-2026-10-23.json');
  const db = new PrismaClient();

  try {
    await db.$queryRaw`SELECT 1`;
  } catch (error) {
    await db.$disconnect().catch(() => undefined);
    const reason = error instanceof Error ? error.message.split('\n')[0] : 'UNKNOWN_DB_ERROR';
    const report: DowngradeGeneratedContentReport = {
      status: 'DB_UNAVAILABLE',
      evidenceKind: 'content-governance-remediation',
      findingIds: ['V-01', 'V-02'],
      startedAt,
      finishedAt: new Date().toISOString(),
      databaseConnected: false,
      message: `Co so du lieu PostgreSQL chua bat hoac khong ket noi duoc (${reason}). Hay khoi dong PostgreSQL roi chay lai script de ha cap du lieu sinh may trong DB.`,
      downgradedExercisesCount: 0,
      resetSampleBatchesCount: 0,
      preservedSeedExerciseId: BASE_APPROVED_SEED_ID,
      preservedSeedApproved: null,
      countsAfter: null,
    };
    await mkdir(dirname(outPath), { recursive: true });
    await writeFile(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
    console.warn(`[downgrade-generated-content] ${report.message}`);
    return report;
  }

  try {
    const updateExercises = await db.exercise.updateMany({
      where: {
        id: { not: BASE_APPROVED_SEED_ID },
        slug: { not: null },
        reviewedById: null,
        approvedById: null,
      },
      data: {
        status: 'VALIDATED',
        approvalTier: 'VALIDATED',
        approved: false,
        updatedAt: new Date(),
      },
    });

    let resetBatchesCount = 0;
    try {
      const updateBatches = await db.contentSampleBatch.updateMany({
        where: {
          reviewerId: null,
        },
        data: {
          status: 'PENDING_HUMAN_SAMPLE',
          updatedAt: new Date(),
        },
      });
      resetBatchesCount = updateBatches.count;
    } catch {
      // Bảng ContentSampleBatch có thể chưa có dữ liệu ở một số môi trường cục bộ
      resetBatchesCount = 0;
    }

    const baseSeed = await db.exercise.findUnique({
      where: { id: BASE_APPROVED_SEED_ID },
      select: { id: true, approved: true, status: true, enabled: true },
    });

    const [validatedUnapproved, humanApprovedReadyForChild, pendingHumanSampleBatches] = await Promise.all([
      db.exercise.count({
        where: {
          status: 'VALIDATED',
          approvalTier: 'VALIDATED',
          approved: false,
        },
      }),
      db.exercise.count({
        where: {
          approved: true,
          enabled: true,
          OR: [
            { id: BASE_APPROVED_SEED_ID },
            { reviewedById: { not: null } },
            { approvedById: { not: null } },
          ],
        },
      }),
      db.contentSampleBatch.count({
        where: { status: 'PENDING_HUMAN_SAMPLE' },
      }).catch(() => 0),
    ]);

    const report: DowngradeGeneratedContentReport = {
      status: 'PASS',
      evidenceKind: 'content-governance-remediation',
      findingIds: ['V-01', 'V-02'],
      startedAt,
      finishedAt: new Date().toISOString(),
      databaseConnected: true,
      message: `Da ha cap ${updateExercises.count} bai tap sinh may chua co nguoi duyet ve VALIDATED (approved=false) va giu nguyen bai seed goc (${BASE_APPROVED_SEED_ID}).`,
      downgradedExercisesCount: updateExercises.count,
      resetSampleBatchesCount: resetBatchesCount,
      preservedSeedExerciseId: BASE_APPROVED_SEED_ID,
      preservedSeedApproved: baseSeed ? Boolean(baseSeed.approved && baseSeed.enabled && baseSeed.status === 'APPROVED') : null,
      countsAfter: {
        validatedUnapproved,
        humanApprovedReadyForChild,
        pendingHumanSampleBatches,
      },
    };

    await mkdir(dirname(outPath), { recursive: true });
    await writeFile(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
    console.log(`[downgrade-generated-content] ${report.message}`);
    return report;
  } finally {
    await db.$disconnect();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const result = await downgradeGeneratedContent();
  console.log(JSON.stringify(result, null, 2));
  if (process.argv.includes('--require-db') && !result.databaseConnected) {
    process.exitCode = 1;
  }
}
