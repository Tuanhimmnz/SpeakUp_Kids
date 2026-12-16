import 'dotenv/config';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';
import { PUBLIC_ROOT } from './content-media.js';

export interface StarterPackSeedItem {
  id: string;
  slug: string;
  title: string;
  targetText: string;
  acceptedAnswers: string[];
  contentUnit: 'WORD' | 'PHRASE';
  interactionMode: 'PICTURE_NAMING' | 'LISTEN_REPEAT';
  topic: string;
  promptImage: string;
  modelAudio: null;
  status: 'VALIDATED' | 'DRAFT';
  approvalTier: 'VALIDATED' | 'DRAFT';
  mediaSource: 'INTERNAL_SVG_FIXTURE' | null;
  mediaLicense: string;
  approved: false;
  enabled: false;
}

const RAW_STARTER_PACK: Array<{
  id: string;
  slug: string;
  title: string;
  targetText: string;
  acceptedAnswers: string[];
  contentUnit: 'WORD' | 'PHRASE';
  interactionMode: 'PICTURE_NAMING' | 'LISTEN_REPEAT';
  topic: string;
  promptImage: string;
}> = [
  {
    id: '00000000-0000-4000-8000-000000000011',
    slug: 'starter-01',
    title: 'Gọi tên chú chó',
    targetText: 'con chó',
    acceptedAnswers: ['con chó', 'chó'],
    contentUnit: 'WORD',
    interactionMode: 'PICTURE_NAMING',
    topic: 'con vật',
    promptImage: '/illustrations/items/con-cho.svg',
  },
  {
    id: '00000000-0000-4000-8000-000000000012',
    slug: 'starter-02',
    title: 'Gọi tên chú gấu',
    targetText: 'con gấu',
    acceptedAnswers: ['con gấu', 'gấu'],
    contentUnit: 'WORD',
    interactionMode: 'PICTURE_NAMING',
    topic: 'con vật',
    promptImage: '/illustrations/items/con-gau.svg',
  },
  {
    id: '00000000-0000-4000-8000-000000000013',
    slug: 'starter-03',
    title: 'Gọi tên bướm xinh',
    targetText: 'con bướm',
    acceptedAnswers: ['con bướm', 'bướm'],
    contentUnit: 'WORD',
    interactionMode: 'PICTURE_NAMING',
    topic: 'côn trùng',
    promptImage: '/illustrations/items/con-buom.svg',
  },
  {
    id: '00000000-0000-4000-8000-000000000014',
    slug: 'starter-04',
    title: 'Gọi tên cá vàng',
    targetText: 'cá vàng',
    acceptedAnswers: ['cá vàng', 'con cá'],
    contentUnit: 'WORD',
    interactionMode: 'PICTURE_NAMING',
    topic: 'cá và biển',
    promptImage: '/illustrations/items/ca-vang.svg',
  },
  {
    id: '00000000-0000-4000-8000-000000000015',
    slug: 'starter-05',
    title: 'Gọi tên quả cam',
    targetText: 'quả cam',
    acceptedAnswers: ['quả cam', 'cam'],
    contentUnit: 'WORD',
    interactionMode: 'PICTURE_NAMING',
    topic: 'trái cây',
    promptImage: '/illustrations/items/qua-cam.svg',
  },
  {
    id: '00000000-0000-4000-8000-000000000016',
    slug: 'starter-06',
    title: 'Gọi tên quả táo',
    targetText: 'quả táo',
    acceptedAnswers: ['quả táo', 'táo'],
    contentUnit: 'WORD',
    interactionMode: 'PICTURE_NAMING',
    topic: 'trái cây',
    promptImage: '/illustrations/items/qua-tao.svg',
  },
  {
    id: '00000000-0000-4000-8000-000000000017',
    slug: 'starter-07',
    title: 'Gọi tên quả chuối',
    targetText: 'quả chuối',
    acceptedAnswers: ['quả chuối', 'chuối'],
    contentUnit: 'WORD',
    interactionMode: 'PICTURE_NAMING',
    topic: 'trái cây',
    promptImage: '/illustrations/items/qua-chuoi.svg',
  },
  {
    id: '00000000-0000-4000-8000-000000000018',
    slug: 'starter-08',
    title: 'Gọi tên bông hoa',
    targetText: 'bông hoa',
    acceptedAnswers: ['bông hoa', 'hoa'],
    contentUnit: 'WORD',
    interactionMode: 'PICTURE_NAMING',
    topic: 'thiên nhiên',
    promptImage: '/illustrations/items/bong-hoa.svg',
  },
  {
    id: '00000000-0000-4000-8000-000000000019',
    slug: 'starter-09',
    title: 'Nghe mẫu: ngôi sao',
    targetText: 'ngôi sao',
    acceptedAnswers: ['ngôi sao', 'sao'],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    topic: 'thiên nhiên',
    promptImage: '/illustrations/items/ngoi-sao.svg',
  },
  {
    id: '00000000-0000-4000-8000-000000000020',
    slug: 'starter-10',
    title: 'Nghe mẫu: mặt trời',
    targetText: 'mặt trời',
    acceptedAnswers: ['mặt trời', 'trời'],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    topic: 'thiên nhiên',
    promptImage: '/illustrations/items/mat-troi.svg',
  },
  {
    id: '00000000-0000-4000-8000-000000000021',
    slug: 'starter-11',
    title: 'Nghe mẫu: mặt trăng',
    targetText: 'mặt trăng',
    acceptedAnswers: ['mặt trăng', 'trăng'],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    topic: 'thiên nhiên',
    promptImage: '/illustrations/items/mat-trang.svg',
  },
  {
    id: '00000000-0000-4000-8000-000000000022',
    slug: 'starter-12',
    title: 'Nghe mẫu: quả bóng',
    targetText: 'quả bóng',
    acceptedAnswers: ['quả bóng', 'bóng'],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    topic: 'đồ chơi',
    promptImage: '/illustrations/items/qua-bong.svg',
  },
  {
    id: '00000000-0000-4000-8000-000000000023',
    slug: 'starter-13',
    title: 'Gọi tên bóng bay đỏ',
    targetText: 'bóng bay đỏ',
    acceptedAnswers: ['bóng bay đỏ', 'bóng bay'],
    contentUnit: 'PHRASE',
    interactionMode: 'PICTURE_NAMING',
    topic: 'đồ chơi',
    promptImage: '/illustrations/items/bong-bay.svg',
  },
  {
    id: '00000000-0000-4000-8000-000000000024',
    slug: 'starter-14',
    title: 'Nghe mẫu: ngôi nhà nhỏ',
    targetText: 'ngôi nhà nhỏ',
    acceptedAnswers: ['ngôi nhà nhỏ', 'ngôi nhà'],
    contentUnit: 'PHRASE',
    interactionMode: 'LISTEN_REPEAT',
    topic: 'nhà cửa',
    promptImage: '/illustrations/items/ngoi-nha.svg',
  },
  {
    id: '00000000-0000-4000-8000-000000000025',
    slug: 'starter-15',
    title: 'Nghe mẫu: chiếc xe đạp',
    targetText: 'chiếc xe đạp',
    acceptedAnswers: ['chiếc xe đạp', 'xe đạp'],
    contentUnit: 'PHRASE',
    interactionMode: 'LISTEN_REPEAT',
    topic: 'phương tiện',
    promptImage: '/illustrations/items/xe-dap.svg',
  },
  {
    id: '00000000-0000-4000-8000-000000000026',
    slug: 'starter-16',
    title: 'Nghe mẫu: bánh bao nóng',
    targetText: 'bánh bao nóng',
    acceptedAnswers: ['bánh bao nóng', 'bánh bao'],
    contentUnit: 'PHRASE',
    interactionMode: 'LISTEN_REPEAT',
    topic: 'thức ăn',
    promptImage: '/illustrations/items/banh-bao.svg',
  },
];

export const STARTER_PACK_SEEDS: StarterPackSeedItem[] = RAW_STARTER_PACK.map(item => {
  const isPictureNaming = item.interactionMode === 'PICTURE_NAMING';
  return {
    ...item,
    modelAudio: null,
    status: isPictureNaming ? 'VALIDATED' : 'DRAFT',
    approvalTier: isPictureNaming ? 'VALIDATED' : 'DRAFT',
    mediaSource: isPictureNaming ? 'INTERNAL_SVG_FIXTURE' : null,
    mediaLicense: 'PROJECT-OWNED-1.0',
    approved: false,
    enabled: false,
  };
});

export interface SeedCatalogOptions {
  publicRoot?: string;
  dryRun?: boolean;
  reconcileExisting?: boolean;
  includeDisabled?: boolean;
}

export interface SeedCatalogReport {
  totalCandidates: number;
  createdCount: number;
  skippedExistingCount: number;
  reconciledCount: number;
  skippedMissingMediaCount: number;
  driftedIds: string[];
}

function normalizeAnswersForComparison(value: unknown): string {
  if (!Array.isArray(value)) return JSON.stringify(value ?? []);
  return JSON.stringify(value.map((entry) => String(entry)));
}

export function hasExerciseSeedDrift(
  existing: Record<string, unknown>,
  candidate: Record<string, unknown>,
): boolean {
  for (const [key, expected] of Object.entries(candidate)) {
    if (key === 'acceptedAnswers' || key === 'tags') {
      if (
        normalizeAnswersForComparison(existing[key]) !==
        normalizeAnswersForComparison(expected)
      ) {
        return true;
      }
      continue;
    }
    const actual = existing[key] ?? null;
    const normalizedExpected = expected ?? null;
    if (actual !== normalizedExpected) {
      return true;
    }
  }
  return false;
}

async function seedExerciseEntrySafely(
  db: Pick<PrismaClient, 'exercise'>,
  createData: Record<string, unknown> & { id: string; slug?: string | null },
  reconcileFields: Record<string, unknown>,
  options: SeedCatalogOptions,
  report: SeedCatalogReport,
): Promise<void> {
  report.totalCandidates += 1;
  const exerciseDelegate = db.exercise as unknown as {
    findUnique?: (args: { where: { id?: string; slug?: string } }) => Promise<Record<string, unknown> | null>;
    create?: (args: { data: Record<string, unknown> }) => Promise<Record<string, unknown>>;
    update?: (args: {
      where: { id: string };
      data: Record<string, unknown>;
    }) => Promise<Record<string, unknown>>;
    upsert: (args: {
      where: { id: string };
      update: Record<string, unknown>;
      create: Record<string, unknown>;
    }) => Promise<Record<string, unknown>>;
  };

  if (typeof exerciseDelegate.findUnique === 'function') {
    let existing = await exerciseDelegate.findUnique({ where: { id: createData.id } });
    if (!existing && typeof createData.slug === 'string' && createData.slug.length > 0) {
      existing = await exerciseDelegate.findUnique({ where: { slug: createData.slug } });
    }

    if (!existing) {
      if (!options.dryRun) {
        if (typeof exerciseDelegate.create === 'function') {
          await exerciseDelegate.create({ data: createData });
        } else {
          await exerciseDelegate.upsert({
            where: { id: createData.id },
            update: {},
            create: createData,
          });
        }
      }
      report.createdCount += 1;
      return;
    }

    const existingId = String(existing.id ?? createData.id);
    const drifted = hasExerciseSeedDrift(existing, reconcileFields);
    if (drifted) {
      report.driftedIds.push(existingId);
    }

    if (!options.reconcileExisting) {
      report.skippedExistingCount += 1;
      return;
    }

    const preserveRejectionOrDisable =
      existing.status === 'DISABLED' || existing.status === 'REJECTED';
    if (preserveRejectionOrDisable && !options.includeDisabled) {
      report.skippedExistingCount += 1;
      return;
    }

    if (!drifted) {
      report.skippedExistingCount += 1;
      return;
    }

    const nextMode = String(reconcileFields.interactionMode ?? existing.interactionMode ?? 'LISTEN_REPEAT');
    const nextAudio = (reconcileFields.modelAudio ?? existing.modelAudio ?? null) as string | null;
    const resetTier = nextMode === 'LISTEN_REPEAT' && !nextAudio ? 'DRAFT' : 'VALIDATED';
    const nextVersion = Number(existing.version ?? 1) + 1;
    const reconciledPayload: Record<string, unknown> = {
      ...reconcileFields,
      version: nextVersion,
      status: resetTier,
      approvalTier: resetTier,
      approved: false,
      enabled: false,
      approvedById: null,
      approvedAt: null,
      reviewedById: null,
      reviewedAt: null,
      reviewDecision: null,
      reviewNotes: 'Reconciled from seed catalog; requires re-approval',
      updatedAt: new Date(),
    };

    if (!options.dryRun) {
      if (typeof exerciseDelegate.update === 'function') {
        await exerciseDelegate.update({
          where: { id: existingId },
          data: reconciledPayload,
        });
      } else {
        await exerciseDelegate.upsert({
          where: { id: existingId },
          update: reconciledPayload,
          create: createData,
        });
      }
    }
    report.reconciledCount += 1;
    return;
  }

  if (!options.dryRun) {
    await exerciseDelegate.upsert({
      where: { id: createData.id },
      update: {},
      create: createData,
    });
  }
  report.createdCount += 1;
}

type SeedDbLike = Pick<PrismaClient, 'exercise'> & {
  $transaction?: <T>(
    fn: (tx: SeedDbLike) => Promise<T>,
    opts?: { maxWait?: number; timeout?: number },
  ) => Promise<T>;
  $queryRaw?: PrismaClient['$queryRaw'];
  systemAuditEvent?: {
    create?: (args: { data: Record<string, unknown> }) => Promise<unknown>;
  };
};

async function runInSeedTransaction<T>(
  db: SeedDbLike,
  fn: (tx: SeedDbLike) => Promise<T>,
): Promise<T> {
  if (typeof db.$transaction === 'function') {
    return db.$transaction(
      async (tx) => {
        if (typeof tx.$queryRaw === 'function') {
          await tx.$queryRaw`SELECT pg_advisory_xact_lock(4905)::text`;
        }
        return fn(tx);
      },
      { maxWait: 15_000, timeout: 120_000 },
    );
  }
  return fn(db);
}

async function emitSeedReconcileAuditIfNeeded(
  tx: SeedDbLike,
  options: SeedCatalogOptions,
  report: SeedCatalogReport,
): Promise<void> {
  if (!options.reconcileExisting || options.dryRun || report.reconciledCount <= 0) {
    return;
  }
  if (typeof tx.systemAuditEvent?.create === 'function') {
    await tx.systemAuditEvent.create({
      data: {
        actorId: '00000000-0000-4000-8000-000000000000',
        action: 'SEED_CATALOG_RECONCILED',
        targetType: 'ExerciseCatalog',
        targetId: 'seed-catalog',
        reason: JSON.stringify({
          category: 'CONTENT',
          outcome: 'SUCCESS',
          reconciledCount: report.reconciledCount,
          createdCount: report.createdCount,
        }),
      },
    });
  }
}

export async function seedStarterCatalog(
  db: Pick<PrismaClient, 'exercise'>,
  options: SeedCatalogOptions = {},
): Promise<SeedCatalogReport> {
  return runInSeedTransaction(db as SeedDbLike, async (tx) => {
    const report: SeedCatalogReport = {
      totalCandidates: 0,
      createdCount: 0,
      skippedExistingCount: 0,
      reconciledCount: 0,
      skippedMissingMediaCount: 0,
      driftedIds: [],
    };

    await seedExerciseEntrySafely(
      tx,
      {
        id: '00000000-0000-4000-8000-000000000001',
        title: 'Gọi tên con mèo',
        targetText: 'con mèo',
        acceptedAnswers: ['con mèo', 'mèo'],
        contentUnit: 'WORD',
        interactionMode: 'PICTURE_NAMING',
        topic: 'con vật',
        status: 'APPROVED',
        approvalTier: 'REVIEWED',
        mediaSource: 'INTERNAL_SVG_FIXTURE',
        mediaMimeType: 'image/svg+xml',
        approved: true,
        enabled: true,
        promptImage: '/cat.svg',
        modelAudio: null,
        mediaLicense: 'PROJECT-OWNED-1.0',
      },
      {
        title: 'Gọi tên con mèo',
        targetText: 'con mèo',
        acceptedAnswers: ['con mèo', 'mèo'],
        interactionMode: 'PICTURE_NAMING',
        contentUnit: 'WORD',
        topic: 'con vật',
        modelAudio: null,
        promptImage: '/cat.svg',
        mediaSource: 'INTERNAL_SVG_FIXTURE',
        mediaLicense: 'PROJECT-OWNED-1.0',
        mediaMimeType: 'image/svg+xml',
      },
      options,
      report,
    );

    await seedExerciseEntrySafely(
      tx,
      {
        id: '00000000-0000-4000-8000-000000000002',
        title: 'Nghe và nhắc lại: con mèo (chờ thu âm)',
        targetText: 'con mèo',
        acceptedAnswers: ['con mèo', 'mèo'],
        contentUnit: 'WORD',
        interactionMode: 'LISTEN_REPEAT',
        topic: 'con vật',
        status: 'DRAFT',
        approvalTier: 'DRAFT',
        approved: false,
        enabled: false,
        promptImage: '/cat.svg',
        modelAudio: null,
        mediaLicense: 'PROJECT-OWNED-1.0',
      },
      {
        title: 'Nghe và nhắc lại: con mèo (chờ thu âm)',
        targetText: 'con mèo',
        acceptedAnswers: ['con mèo', 'mèo'],
        contentUnit: 'WORD',
        interactionMode: 'LISTEN_REPEAT',
        topic: 'con vật',
        promptImage: '/cat.svg',
        modelAudio: null,
        mediaLicense: 'PROJECT-OWNED-1.0',
      },
      options,
      report,
    );

    for (const item of STARTER_PACK_SEEDS) {
      await seedExerciseEntrySafely(
        tx,
        {
          id: item.id,
          slug: item.slug,
          title: item.title,
          targetText: item.targetText,
          acceptedAnswers: item.acceptedAnswers,
          contentUnit: item.contentUnit,
          interactionMode: item.interactionMode,
          topic: item.topic,
          ageBands: ['4-6', '7-8'],
          status: item.status,
          approvalTier: item.approvalTier,
          mediaSource: item.mediaSource,
          approved: item.approved,
          enabled: item.enabled,
          promptImage: item.promptImage,
          modelAudio: item.modelAudio,
          mediaLicense: item.mediaLicense,
        },
        {
          title: item.title,
          targetText: item.targetText,
          acceptedAnswers: item.acceptedAnswers,
          contentUnit: item.contentUnit,
          interactionMode: item.interactionMode,
          topic: item.topic,
          promptImage: item.promptImage,
          modelAudio: item.modelAudio,
          mediaSource: item.mediaSource,
          mediaLicense: item.mediaLicense,
        },
        options,
        report,
      );
    }

    const curatedReport = await seedCuratedVietnameseCatalogInternal(tx, options);
    report.totalCandidates += curatedReport.totalCandidates;
    report.createdCount += curatedReport.createdCount;
    report.skippedExistingCount += curatedReport.skippedExistingCount;
    report.reconciledCount += curatedReport.reconciledCount;
    report.skippedMissingMediaCount += curatedReport.skippedMissingMediaCount;
    report.driftedIds.push(...curatedReport.driftedIds);
    await emitSeedReconcileAuditIfNeeded(tx, options, report);
    return report;
  });
}

export interface CuratedVietnameseAudioSeedItem {
  id: string;
  slug: string;
  title: string;
  targetText: string;
  acceptedAnswers: string[];
  contentUnit: 'WORD' | 'PHRASE' | 'SENTENCE';
  interactionMode?: 'LISTEN_REPEAT' | 'PICTURE_NAMING' | 'CHOICE_SPEAK';
  topic: string;
  promptImage: string;
  modelAudio: string;
  wavSha256: string;
  mediaSource: 'CURATED_CC0';
  mediaLicense: 'CC0-1.0';
}

export const CURATED_CC0_VIETNAMESE_SEEDS: CuratedVietnameseAudioSeedItem[] = [
  {
    "id": "00000000-0000-4000-8800-000000000001",
    "slug": "curated-vi-ngoi-sao",
    "title": "Nghe & nhắc lại: ngôi sao",
    "targetText": "ngôi sao",
    "acceptedAnswers": [
      "ngôi sao",
      "sao"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "thiên nhiên",
    "promptImage": "/illustrations/items/ngoi-sao.svg",
    "modelAudio": "/audio/curated-vi/ngoi-sao.wav",
    "wavSha256": "f75927d2920eb7210b47d09701d67a96ec9ea6c380519d82dd1bddbf70e13ad8",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000002",
    "slug": "curated-vi-mat-troi",
    "title": "Nghe & nhắc lại: mặt trời",
    "targetText": "mặt trời",
    "acceptedAnswers": [
      "mặt trời",
      "trời"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "thiên nhiên",
    "promptImage": "/illustrations/items/mat-troi.svg",
    "modelAudio": "/audio/curated-vi/mat-troi.wav",
    "wavSha256": "645e3c18c5c66fa2c17425a7f273033014cd6be4057b89a81fdea872f1af5e72",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000003",
    "slug": "curated-vi-mat-trang",
    "title": "Nghe & nhắc lại: mặt trăng",
    "targetText": "mặt trăng",
    "acceptedAnswers": [
      "mặt trăng",
      "trăng"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "thiên nhiên",
    "promptImage": "/illustrations/items/mat-trang.svg",
    "modelAudio": "/audio/curated-vi/mat-trang.wav",
    "wavSha256": "4e37a5f06c4381435bda6e44a8597ca1fab121311ec0d2f776f630284b9a9cc9",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000004",
    "slug": "curated-vi-bong",
    "title": "Nghe & nhắc lại: bóng",
    "targetText": "bóng",
    "acceptedAnswers": [
      "bóng",
      "quả bóng"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "đồ chơi",
    "promptImage": "/illustrations/items/qua-bong.svg",
    "modelAudio": "/audio/curated-vi/bong.wav",
    "wavSha256": "b892e1f55043ec67571b4c8997f2edcb37f9471c99ff8cb8fb510feadbe8ef67",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000005",
    "slug": "curated-vi-nha",
    "title": "Nghe & nhắc lại: nhà",
    "targetText": "nhà",
    "acceptedAnswers": [
      "nhà",
      "ngôi nhà"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "gia đình",
    "promptImage": "/illustrations/items/ngoi-nha.svg",
    "modelAudio": "/audio/curated-vi/nha.wav",
    "wavSha256": "d4c26888696e827d2e0eaf91bc65b35459cdbfa1111fa52bdfe7937c349423aa",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000006",
    "slug": "curated-vi-xe-dap",
    "title": "Nghe & nhắc lại: xe đạp",
    "targetText": "xe đạp",
    "acceptedAnswers": [
      "xe đạp",
      "chiếc xe đạp"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "phương tiện",
    "promptImage": "/illustrations/items/xe-dap.svg",
    "modelAudio": "/audio/curated-vi/xe-dap.wav",
    "wavSha256": "0b8f27c80e252764013bc8cbf0afbad19d572aefd85bbd8b2524ec03f6ac83db",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000007",
    "slug": "curated-vi-con-cho",
    "title": "Nghe & nhắc lại: con chó",
    "targetText": "con chó",
    "acceptedAnswers": [
      "con chó",
      "chó"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "con vật",
    "promptImage": "/illustrations/items/con-cho.svg",
    "modelAudio": "/audio/curated-vi/con-cho.wav",
    "wavSha256": "487be20800d912ce2f0b8a521a6e1494b25b4863d9ab3984dc630383e03fd0b1",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000008",
    "slug": "curated-vi-meo",
    "title": "Nghe & nhắc lại: mèo",
    "targetText": "mèo",
    "acceptedAnswers": [
      "mèo",
      "con mèo"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "con vật",
    "promptImage": "/illustrations/items/con-meo.svg",
    "modelAudio": "/audio/curated-vi/meo.wav",
    "wavSha256": "d8e6405d65e49eac0ad133020956644355c9abc02ecb9d26aeb113201b9bab70",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000009",
    "slug": "curated-vi-ca",
    "title": "Nghe & nhắc lại: cá",
    "targetText": "cá",
    "acceptedAnswers": [
      "cá",
      "con cá"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "con vật",
    "promptImage": "/illustrations/items/con-ca.svg",
    "modelAudio": "/audio/curated-vi/ca.wav",
    "wavSha256": "e2d72dfe4742b52ae9fd645d322a1e362e3c5491bb553fb9e5112657053830b6",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000010",
    "slug": "curated-vi-tao",
    "title": "Nghe & nhắc lại: táo",
    "targetText": "táo",
    "acceptedAnswers": [
      "táo",
      "quả táo"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "trái cây",
    "promptImage": "/illustrations/items/qua-tao.svg",
    "modelAudio": "/audio/curated-vi/tao.wav",
    "wavSha256": "08a99adf6885e8d8f58e35485d0b50df57a455245c7feae13b43b958eef9e058",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000011",
    "slug": "curated-vi-hoa",
    "title": "Nghe & nhắc lại: hoa",
    "targetText": "hoa",
    "acceptedAnswers": [
      "hoa",
      "bông hoa"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "thiên nhiên",
    "promptImage": "/illustrations/items/bong-hoa.svg",
    "modelAudio": "/audio/curated-vi/hoa.wav",
    "wavSha256": "54a73b8703f04582f399ce51f14675605d4e2ed24a2dfe2e4fa1ab2196bbbe66",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000012",
    "slug": "curated-vi-gia-dinh",
    "title": "Nghe & nhắc lại: gia đình",
    "targetText": "gia đình",
    "acceptedAnswers": [
      "gia đình"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "gia đình",
    "promptImage": "/illustrations/items/gia-dinh.svg",
    "modelAudio": "/audio/curated-vi/gia-dinh.wav",
    "wavSha256": "1e3fe79a64e458b0ed36335b4569b86a6a8a8b41e5ab673b9bd7645284f3afbe",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000013",
    "slug": "curated-vi-buoi-sang",
    "title": "Luyện cụm từ: buổi sáng",
    "targetText": "buổi sáng",
    "acceptedAnswers": [
      "buổi sáng"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "thời gian",
    "promptImage": "/illustrations/items/buoi-sang.svg",
    "modelAudio": "/audio/curated-vi/buoi-sang.wav",
    "wavSha256": "c277f068dda814faab809d0173966fa10aa0240ce3967c2154dbda72cb848835",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000014",
    "slug": "curated-vi-banh",
    "title": "Nghe & nhắc lại: bánh",
    "targetText": "bánh",
    "acceptedAnswers": [
      "bánh",
      "bánh bao"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "thức ăn",
    "promptImage": "/illustrations/items/banh-bao.svg",
    "modelAudio": "/audio/curated-vi/banh.wav",
    "wavSha256": "f2f9213f480bc88c10edef1862bafdc55a02018c2b1febaf9219b779d7093e42",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000015",
    "slug": "curated-vi-nuoc",
    "title": "Nghe & nhắc lại: nước",
    "targetText": "nước",
    "acceptedAnswers": [
      "nước",
      "cốc nước"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "đồ uống",
    "promptImage": "/illustrations/items/coc-nuoc.svg",
    "modelAudio": "/audio/curated-vi/nuoc.wav",
    "wavSha256": "9edda72affe256f171f1a75789a17bfe3f13715018e878c08e1df1f06ccca703",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000016",
    "slug": "curated-vi-bach-tuoc",
    "title": "Nghe & nhắc lại: bạch tuộc",
    "targetText": "bạch tuộc",
    "acceptedAnswers": [
      "bạch tuộc"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "con vật",
    "promptImage": "/illustrations/items/bach-tuoc.svg",
    "modelAudio": "/audio/curated-vi/bach-tuoc.wav",
    "wavSha256": "a8868f19525b7d37bddc0748cef9caeced250b498b72dfe40234711840e27944",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000017",
    "slug": "curated-vi-banh-mi",
    "title": "Nghe & nhắc lại: bánh mì",
    "targetText": "bánh mì",
    "acceptedAnswers": [
      "bánh mì",
      "ổ bánh mì"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "thức ăn",
    "promptImage": "/illustrations/items/banh-mi.svg",
    "modelAudio": "/audio/curated-vi/banh-mi.wav",
    "wavSha256": "4bb240b4ee93c8903502cd01f2006e53b4686977edd441cd81f0b5276dd20dae",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000018",
    "slug": "curated-vi-khoai-tay",
    "title": "Luyện cụm từ: khoai tây",
    "targetText": "khoai tây",
    "acceptedAnswers": [
      "khoai tây",
      "củ khoai tây"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "rau củ",
    "promptImage": "/illustrations/items/khoai-tay.svg",
    "modelAudio": "/audio/curated-vi/khoai-tay.wav",
    "wavSha256": "4c588f03514afca3883dbd5e43684b9f486edcc5489f2e00fdca4da3dd3441c4",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000019",
    "slug": "curated-vi-may-bay",
    "title": "Nghe & nhắc lại: máy bay",
    "targetText": "máy bay",
    "acceptedAnswers": [
      "máy bay",
      "chiếc máy bay"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "phương tiện",
    "promptImage": "/illustrations/items/may-bay.svg",
    "modelAudio": "/audio/curated-vi/may-bay.wav",
    "wavSha256": "fa359d526f914b43e8e8de22ae95297384e6d1075e8e6c3625db1f86f0e2ffd8",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000020",
    "slug": "curated-vi-xe-buyt",
    "title": "Luyện cụm từ: xe buýt",
    "targetText": "xe buýt",
    "acceptedAnswers": [
      "xe buýt",
      "chiếc xe buýt"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "phương tiện",
    "promptImage": "/illustrations/items/xe-buyt.svg",
    "modelAudio": "/audio/curated-vi/xe-buyt.wav",
    "wavSha256": "27e34c7bcccc68efe36edf39df8fb9250e25c698cab902fa84e7795786d557f0",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000021",
    "slug": "curated-vi-xe-tai",
    "title": "Luyện cụm từ: xe tải",
    "targetText": "xe tải",
    "acceptedAnswers": [
      "xe tải",
      "chiếc xe tải"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "phương tiện",
    "promptImage": "/illustrations/items/xe-tai.svg",
    "modelAudio": "/audio/curated-vi/xe-tai.wav",
    "wavSha256": "6e1fbd2cfe2a7caa178061210abf0775c67477f2066b1679a2157fa7cb9f9cc6",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000022",
    "slug": "curated-vi-xe-dien",
    "title": "Luyện cụm từ: xe điện",
    "targetText": "xe điện",
    "acceptedAnswers": [
      "xe điện",
      "chiếc xe điện"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "phương tiện",
    "promptImage": "/illustrations/items/xe-dien.svg",
    "modelAudio": "/audio/curated-vi/xe-dien.wav",
    "wavSha256": "80b7c86f2da88145b8120f14e2b9a7386766d7635f4882db420b52a3665bc9a8",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000023",
    "slug": "curated-vi-banh-xe",
    "title": "Luyện cụm từ: bánh xe",
    "targetText": "bánh xe",
    "acceptedAnswers": [
      "bánh xe"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "phương tiện",
    "promptImage": "/illustrations/items/banh-xe.svg",
    "modelAudio": "/audio/curated-vi/banh-xe.wav",
    "wavSha256": "2670b3d91089897bd8d6829d2fa8239df3fa91c0d5c49e01e36da4e12a922273",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000024",
    "slug": "curated-vi-con-duong",
    "title": "Luyện cụm từ: con đường",
    "targetText": "con đường",
    "acceptedAnswers": [
      "con đường",
      "đường"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "phương tiện",
    "promptImage": "/illustrations/items/con-duong.svg",
    "modelAudio": "/audio/curated-vi/con-duong.wav",
    "wavSha256": "bff86c650ca81b5d7d9e23f4bd9ad9792b2237654d623bf83e68d1fd5c07c1ac",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000025",
    "slug": "curated-vi-ban-tay",
    "title": "Luyện cụm từ: bàn tay",
    "targetText": "bàn tay",
    "acceptedAnswers": [
      "bàn tay",
      "tay"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "cơ thể",
    "promptImage": "/illustrations/items/ban-tay.svg",
    "modelAudio": "/audio/curated-vi/ban-tay.wav",
    "wavSha256": "479950dda4fa1a6f512334eb39553c7def1b52c32bafddc0f8e553eff50bef30",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000026",
    "slug": "curated-vi-ban-chan",
    "title": "Luyện cụm từ: bàn chân",
    "targetText": "bàn chân",
    "acceptedAnswers": [
      "bàn chân",
      "chân"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "cơ thể",
    "promptImage": "/illustrations/items/ban-chan.svg",
    "modelAudio": "/audio/curated-vi/ban-chan.wav",
    "wavSha256": "8c2eb20ab0b0319c11ac05a6c3834a7e918cf83752e6a14313fcc1a4c6e55695",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000027",
    "slug": "curated-vi-ngon-tay",
    "title": "Luyện cụm từ: ngón tay",
    "targetText": "ngón tay",
    "acceptedAnswers": [
      "ngón tay"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "cơ thể",
    "promptImage": "/illustrations/items/ngon-tay.svg",
    "modelAudio": "/audio/curated-vi/ngon-tay.wav",
    "wavSha256": "4bcb64aadd3da54b495152ebbec126482bb3cbd8fb04828937a3d304a810397e",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000028",
    "slug": "curated-vi-canh-tay",
    "title": "Luyện cụm từ: cánh tay",
    "targetText": "cánh tay",
    "acceptedAnswers": [
      "cánh tay"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "cơ thể",
    "promptImage": "/illustrations/items/canh-tay.svg",
    "modelAudio": "/audio/curated-vi/canh-tay.wav",
    "wavSha256": "77016ab65aa078da4a1b300883c6b376db79dfdeca8c594597ad3ee70f67e017",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000029",
    "slug": "curated-vi-dau-goi",
    "title": "Luyện cụm từ: đầu gối",
    "targetText": "đầu gối",
    "acceptedAnswers": [
      "đầu gối"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "cơ thể",
    "promptImage": "/illustrations/items/dau-goi.svg",
    "modelAudio": "/audio/curated-vi/dau-goi.wav",
    "wavSha256": "c73de935d51c1212f7279581ca740fd4138f7969ad2d4afe7ba8c8e3ea803a3a",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000030",
    "slug": "curated-vi-khuon-mat",
    "title": "Luyện cụm từ: khuôn mặt",
    "targetText": "khuôn mặt",
    "acceptedAnswers": [
      "khuôn mặt"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "cơ thể",
    "promptImage": "/illustrations/items/khuon-mat.svg",
    "modelAudio": "/audio/curated-vi/khuon-mat.wav",
    "wavSha256": "7e4be2ac2be1763b1ff5dff23f30beb8fbf3ba99f285c8202390f331a34dadb8",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000031",
    "slug": "curated-vi-nu-cuoi",
    "title": "Luyện cụm từ: nụ cười",
    "targetText": "nụ cười",
    "acceptedAnswers": [
      "nụ cười",
      "cười"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "cơ thể",
    "promptImage": "/illustrations/items/nu-cuoi.svg",
    "modelAudio": "/audio/curated-vi/nu-cuoi.wav",
    "wavSha256": "76ce15bfccafae52afe37d06f7609ce5bfef661856fb09ce7910892bdcedcb46",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000032",
    "slug": "curated-vi-cua-so",
    "title": "Luyện cụm từ: cửa sổ",
    "targetText": "cửa sổ",
    "acceptedAnswers": [
      "cửa sổ",
      "ô cửa sổ"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "nhà cửa",
    "promptImage": "/illustrations/items/cua-so.svg",
    "modelAudio": "/audio/curated-vi/cua-so.wav",
    "wavSha256": "7fbb9b029abd5294955895b2538ed7a47529a03f2b29a650fcb225c3ce9bebba",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000033",
    "slug": "curated-vi-dong-ho",
    "title": "Luyện cụm từ: đồng hồ",
    "targetText": "đồng hồ",
    "acceptedAnswers": [
      "đồng hồ",
      "chiếc đồng hồ"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "nhà cửa",
    "promptImage": "/illustrations/items/dong-ho.svg",
    "modelAudio": "/audio/curated-vi/dong-ho.wav",
    "wavSha256": "5c977f738072f481f4060cb005fbad6d9d637b1fb168152f021cf02d0ca07de3",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000034",
    "slug": "curated-vi-ao-khoac",
    "title": "Luyện cụm từ: áo khoác",
    "targetText": "áo khoác",
    "acceptedAnswers": [
      "áo khoác",
      "chiếc áo khoác"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "quần áo",
    "promptImage": "/illustrations/items/ao-khoac.svg",
    "modelAudio": "/audio/curated-vi/ao-khoac.wav",
    "wavSha256": "3e97f344724cfabbfb67cc320c16663c5852c0afe49314ea50981be6ba9253e9",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000035",
    "slug": "curated-vi-but-muc",
    "title": "Luyện cụm từ: bút mực",
    "targetText": "bút mực",
    "acceptedAnswers": [
      "bút mực",
      "cây bút mực"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "đồ dùng học tập",
    "promptImage": "/illustrations/items/but-muc.svg",
    "modelAudio": "/audio/curated-vi/but-muc.wav",
    "wavSha256": "055eabf39d696eb0f9f31c7799fbd7a0c2aac6256aa60d85e8775003ec732a20",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000036",
    "slug": "curated-vi-bau-troi",
    "title": "Luyện cụm từ: bầu trời",
    "targetText": "bầu trời",
    "acceptedAnswers": [
      "bầu trời",
      "trời"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "thời tiết",
    "promptImage": "/illustrations/items/bau-troi.svg",
    "modelAudio": "/audio/curated-vi/bau-troi.wav",
    "wavSha256": "0eee1d424cc55a1739cc6ed5ae80d9a0b32de96a1902c4f9490c5a8769796d6e",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000037",
    "slug": "curated-vi-vong-tron",
    "title": "Luyện cụm từ: vòng tròn",
    "targetText": "vòng tròn",
    "acceptedAnswers": [
      "vòng tròn",
      "hình tròn"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "hình khối",
    "promptImage": "/illustrations/items/vong-tron.svg",
    "modelAudio": "/audio/curated-vi/vong-tron.wav",
    "wavSha256": "83f4c5e8be55371b933fcb7383b181827883e4c42b5fd383816ed699dab42bd4",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000038",
    "slug": "curated-vi-mua-xuan",
    "title": "Luyện cụm từ: mùa xuân",
    "targetText": "mùa xuân",
    "acceptedAnswers": [
      "mùa xuân",
      "xuân"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "mùa và lễ Tết",
    "promptImage": "/illustrations/items/mua-xuan.svg",
    "modelAudio": "/audio/curated-vi/mua-xuan.wav",
    "wavSha256": "a42cc2a3d7889a299408a1ec4178ecce4fbc88eea0f63047d42950df81017643",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000039",
    "slug": "curated-vi-mua-dong",
    "title": "Luyện cụm từ: mùa đông",
    "targetText": "mùa đông",
    "acceptedAnswers": [
      "mùa đông",
      "đông"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "mùa và lễ Tết",
    "promptImage": "/illustrations/items/mua-dong.svg",
    "modelAudio": "/audio/curated-vi/mua-dong.wav",
    "wavSha256": "af560e77103c98d3b20db6bebe82c293a20a7b19bb92feb95441f3eed3b48006",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000040",
    "slug": "curated-vi-lop-hoc",
    "title": "Luyện cụm từ: lớp học",
    "targetText": "lớp học",
    "acceptedAnswers": [
      "lớp học",
      "lớp"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "trường học",
    "promptImage": "/illustrations/items/lop-hoc.svg",
    "modelAudio": "/audio/curated-vi/lop-hoc.wav",
    "wavSha256": "2f78574174b572def17d220285afcaa189b3add5f964d152ccbf7dce290c8127",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000041",
    "slug": "curated-vi-bai-hat",
    "title": "Luyện cụm từ: bài hát",
    "targetText": "bài hát",
    "acceptedAnswers": [
      "bài hát"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "trường học",
    "promptImage": "/illustrations/items/bai-hat.svg",
    "modelAudio": "/audio/curated-vi/bai-hat.wav",
    "wavSha256": "0825ca13359a45f10e8df417623efbfeef7a1e5e279f3ab8848c8f90eda05aa2",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000042",
    "slug": "curated-vi-bai-tho",
    "title": "Luyện cụm từ: bài thơ",
    "targetText": "bài thơ",
    "acceptedAnswers": [
      "bài thơ",
      "thơ"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "trường học",
    "promptImage": "/illustrations/items/bai-tho.svg",
    "modelAudio": "/audio/curated-vi/bai-tho.wav",
    "wavSha256": "6293cda4800941b0fccd84218cb44c087da9ad385549ab06d4e633e0b04bcfa3",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000043",
    "slug": "curated-vi-ngua",
    "title": "Nghe & nhắc lại: ngựa",
    "targetText": "ngựa",
    "acceptedAnswers": [
      "ngựa",
      "con ngựa"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "con vật",
    "promptImage": "/illustrations/items/con-ngua.svg",
    "modelAudio": "/audio/curated-vi/ngua.wav",
    "wavSha256": "dcdf232ab264729eaa1d2614b827042c8eaeb8539d08adf3f54d5a6df941c6ee",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000044",
    "slug": "curated-vi-bo",
    "title": "Nghe & nhắc lại: bò",
    "targetText": "bò",
    "acceptedAnswers": [
      "bò",
      "con bò"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "con vật",
    "promptImage": "/illustrations/items/con-bo.svg",
    "modelAudio": "/audio/curated-vi/bo.wav",
    "wavSha256": "fc7f580e4ee3872182cfa8be48e6d45734d3fa9c92e7fd1c28744bcf2335e514",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000045",
    "slug": "curated-vi-trau",
    "title": "Nghe & nhắc lại: trâu",
    "targetText": "trâu",
    "acceptedAnswers": [
      "trâu",
      "con trâu"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "con vật",
    "promptImage": "/illustrations/items/con-trau.svg",
    "modelAudio": "/audio/curated-vi/trau.wav",
    "wavSha256": "60ab260506071130e59bca97f2e081a8affc00f006d9842f5bde0d7d25c745ce",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000046",
    "slug": "curated-vi-ga",
    "title": "Nghe & nhắc lại: gà",
    "targetText": "gà",
    "acceptedAnswers": [
      "gà",
      "con gà",
      "gà trống"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "chim",
    "promptImage": "/illustrations/items/ga-trong.svg",
    "modelAudio": "/audio/curated-vi/ga.wav",
    "wavSha256": "d10bd61f734c109d0a99dc56c16de9257ab679d0857f5f7fb701a95ccf939e1b",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000047",
    "slug": "curated-vi-vit",
    "title": "Nghe & nhắc lại: vịt",
    "targetText": "vịt",
    "acceptedAnswers": [
      "vịt",
      "con vịt",
      "vịt con"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "chim",
    "promptImage": "/illustrations/items/vit-con.svg",
    "modelAudio": "/audio/curated-vi/vit.wav",
    "wavSha256": "d9f4710635d8e9f81bafe431cc75dca4256045bb9d453d3369e69d9195fd8bbd",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000048",
    "slug": "curated-vi-chim",
    "title": "Nghe & nhắc lại: chim",
    "targetText": "chim",
    "acceptedAnswers": [
      "chim",
      "con chim",
      "chim sẻ"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "chim",
    "promptImage": "/illustrations/items/chim-se.svg",
    "modelAudio": "/audio/curated-vi/chim.wav",
    "wavSha256": "1c69861fdff47fff51a8265236c1c4dc3145b27b071a3e8331d5f89c309f3c63",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000049",
    "slug": "curated-vi-cong",
    "title": "Nghe & nhắc lại: công",
    "targetText": "công",
    "acceptedAnswers": [
      "công",
      "con công",
      "chim công"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "chim",
    "promptImage": "/illustrations/items/chim-cong.svg",
    "modelAudio": "/audio/curated-vi/cong.wav",
    "wavSha256": "208c3b465c9e037025aee286128d1fa1782f35bd928589c5058b643b910ec5ce",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000050",
    "slug": "curated-vi-thuyen",
    "title": "Nghe & nhắc lại: thuyền",
    "targetText": "thuyền",
    "acceptedAnswers": [
      "thuyền",
      "thuyền buồm",
      "con thuyền"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "cá và biển",
    "promptImage": "/illustrations/items/thuyen-buom.svg",
    "modelAudio": "/audio/curated-vi/thuyen.wav",
    "wavSha256": "7532ee1156fbfc0ed280817d6bfcad04d645bd05821690ba4682059bc10272aa",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000051",
    "slug": "curated-vi-bien",
    "title": "Nghe & nhắc lại: biển",
    "targetText": "biển",
    "acceptedAnswers": [
      "biển",
      "bãi biển"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "cá và biển",
    "promptImage": "/illustrations/items/bai-bien.svg",
    "modelAudio": "/audio/curated-vi/bien.wav",
    "wavSha256": "24b0bbeec7fda7e9d3e1dd3fc92f89683cec167157227e8dee4797e02ead8268",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000052",
    "slug": "curated-vi-song",
    "title": "Nghe & nhắc lại: sóng",
    "targetText": "sóng",
    "acceptedAnswers": [
      "sóng",
      "sóng biển"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "cá và biển",
    "promptImage": "/illustrations/items/song-bien.svg",
    "modelAudio": "/audio/curated-vi/song.wav",
    "wavSha256": "8adc6988fcc5444f6ffc887aa72cbc3d2d47592488225b2db294458ceb0f2df5",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000053",
    "slug": "curated-vi-dao",
    "title": "Nghe & nhắc lại: đào",
    "targetText": "đào",
    "acceptedAnswers": [
      "đào",
      "quả đào"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "trái cây",
    "promptImage": "/illustrations/items/qua-dao.svg",
    "modelAudio": "/audio/curated-vi/dao.wav",
    "wavSha256": "66003126f5802c2426cd95044c5c0ee4abd9b6e304ca5e51de3f4f691cea46ce",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000054",
    "slug": "curated-vi-ngo",
    "title": "Nghe & nhắc lại: ngô",
    "targetText": "ngô",
    "acceptedAnswers": [
      "ngô",
      "bắp ngô"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "rau củ",
    "promptImage": "/illustrations/items/bap-ngo.svg",
    "modelAudio": "/audio/curated-vi/ngo.wav",
    "wavSha256": "76918ac9956cae1f094cd198346a13b373a6f788dace1e8a0cf5262cb1fe12f3",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000055",
    "slug": "curated-vi-hanh",
    "title": "Nghe & nhắc lại: hành",
    "targetText": "hành",
    "acceptedAnswers": [
      "hành",
      "củ hành"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "rau củ",
    "promptImage": "/illustrations/items/cu-hanh.svg",
    "modelAudio": "/audio/curated-vi/hanh.wav",
    "wavSha256": "032835cdfb4a9742e1a8fb574722996f2e1484d701547e4f649894108f6b5b88",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000056",
    "slug": "curated-vi-com",
    "title": "Nghe & nhắc lại: cơm",
    "targetText": "cơm",
    "acceptedAnswers": [
      "cơm",
      "bát cơm"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "thức ăn",
    "promptImage": "/illustrations/items/bat-com.svg",
    "modelAudio": "/audio/curated-vi/com.wav",
    "wavSha256": "7e51101ca122d1dc4f21696d56a71aa039ae4291b8bb69b19581d960ae720158",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000057",
    "slug": "curated-vi-pho",
    "title": "Nghe & nhắc lại: phở",
    "targetText": "phở",
    "acceptedAnswers": [
      "phở",
      "bát phở"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "thức ăn",
    "promptImage": "/illustrations/items/bat-pho.svg",
    "modelAudio": "/audio/curated-vi/pho.wav",
    "wavSha256": "09bd00a75ebc1c7d1d54c18f95b00f6ce482014f02a5cb21026a003885f87c1b",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000058",
    "slug": "curated-vi-trung",
    "title": "Nghe & nhắc lại: trứng",
    "targetText": "trứng",
    "acceptedAnswers": [
      "trứng",
      "quả trứng",
      "trứng gà"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "thức ăn",
    "promptImage": "/illustrations/items/trung-ga.svg",
    "modelAudio": "/audio/curated-vi/trung.wav",
    "wavSha256": "909e85e08349981b2b61be2c237d2ca5e02960f1232d2d1c66589932fb7eaf3c",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000059",
    "slug": "curated-vi-canh",
    "title": "Nghe & nhắc lại: canh",
    "targetText": "canh",
    "acceptedAnswers": [
      "canh",
      "bát canh",
      "canh rau"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "thức ăn",
    "promptImage": "/illustrations/items/canh-rau.svg",
    "modelAudio": "/audio/curated-vi/canh.wav",
    "wavSha256": "e1e14b1e900555a8da129ba3622f14592f9962a66052850e8a9e2d6cf9eea1de",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000060",
    "slug": "curated-vi-sua",
    "title": "Nghe & nhắc lại: sữa",
    "targetText": "sữa",
    "acceptedAnswers": [
      "sữa",
      "cốc sữa"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "đồ uống",
    "promptImage": "/illustrations/items/coc-sua.svg",
    "modelAudio": "/audio/curated-vi/sua.wav",
    "wavSha256": "1cbca85eeba372c6e770559cf6f350970a21e198fa36ac54716bd61146e746cc",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000061",
    "slug": "curated-vi-tra",
    "title": "Nghe & nhắc lại: trà",
    "targetText": "trà",
    "acceptedAnswers": [
      "trà",
      "bình trà"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "đồ uống",
    "promptImage": "/illustrations/items/binh-tra.svg",
    "modelAudio": "/audio/curated-vi/tra.wav",
    "wavSha256": "b837b3d3c1ce1d27b165f6355c6c8a688fbb506e107ae9a204fc89f3a943768f",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000062",
    "slug": "curated-vi-mat",
    "title": "Nghe & nhắc lại: mắt",
    "targetText": "mắt",
    "acceptedAnswers": [
      "mắt",
      "đôi mắt"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "cơ thể",
    "promptImage": "/illustrations/items/doi-mat.svg",
    "modelAudio": "/audio/curated-vi/mat.wav",
    "wavSha256": "be73c2fd9beec896ae4ba8364f6af9a47484f8c5568f91fe76e5eb87b5e19d67",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000063",
    "slug": "curated-vi-tai",
    "title": "Nghe & nhắc lại: tai",
    "targetText": "tai",
    "acceptedAnswers": [
      "tai",
      "đôi tai"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "cơ thể",
    "promptImage": "/illustrations/items/doi-tai.svg",
    "modelAudio": "/audio/curated-vi/tai.wav",
    "wavSha256": "6b0863191a2d0cfddb5f02da2f6d33ecb1f1c6a53e539bce5d23f9c8366ad53a",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000064",
    "slug": "curated-vi-mui",
    "title": "Nghe & nhắc lại: mũi",
    "targetText": "mũi",
    "acceptedAnswers": [
      "mũi",
      "cái mũi"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "cơ thể",
    "promptImage": "/illustrations/items/cai-mui.svg",
    "modelAudio": "/audio/curated-vi/mui.wav",
    "wavSha256": "426115cec05637de1597839c0dd2fd8f6953cf93e562f8568c2410d6a54c529f",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000065",
    "slug": "curated-vi-mieng",
    "title": "Nghe & nhắc lại: miệng",
    "targetText": "miệng",
    "acceptedAnswers": [
      "miệng",
      "cái miệng"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "cơ thể",
    "promptImage": "/illustrations/items/cai-mieng.svg",
    "modelAudio": "/audio/curated-vi/mieng.wav",
    "wavSha256": "0c7f1c2566cb88fe9b8f5ced2a45429345eb6935028b70cbcfacfd6a957cbce9",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000066",
    "slug": "curated-vi-rang",
    "title": "Nghe & nhắc lại: răng",
    "targetText": "răng",
    "acceptedAnswers": [
      "răng",
      "hàm răng"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "cơ thể",
    "promptImage": "/illustrations/items/ham-rang.svg",
    "modelAudio": "/audio/curated-vi/rang.wav",
    "wavSha256": "56370a88bef5b01ba3ee3e34ca220e04ab7599026cae5a928307df2d41d75352",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000067",
    "slug": "curated-vi-toc",
    "title": "Nghe & nhắc lại: tóc",
    "targetText": "tóc",
    "acceptedAnswers": [
      "tóc",
      "mái tóc"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "cơ thể",
    "promptImage": "/illustrations/items/mai-toc.svg",
    "modelAudio": "/audio/curated-vi/toc.wav",
    "wavSha256": "1a0d758e690c7a6e4c75fa712e9d735d8e976f0339831cc057412c8935ad1605",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000068",
    "slug": "curated-vi-moi",
    "title": "Nghe & nhắc lại: môi",
    "targetText": "môi",
    "acceptedAnswers": [
      "môi",
      "đôi môi"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "cơ thể",
    "promptImage": "/illustrations/items/doi-moi.svg",
    "modelAudio": "/audio/curated-vi/moi.wav",
    "wavSha256": "497cea321869e1e4cbc3db4d4eec2ff288faf6c54a315a5978b2df8b6d0801a7",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000069",
    "slug": "curated-vi-vay",
    "title": "Nghe & nhắc lại: váy",
    "targetText": "váy",
    "acceptedAnswers": [
      "váy",
      "váy hoa",
      "chiếc váy"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "quần áo",
    "promptImage": "/illustrations/items/vay-hoa.svg",
    "modelAudio": "/audio/curated-vi/vay.wav",
    "wavSha256": "39d83fc52b50ea663ca1569866c073c9c766f6b285b8c616f1c2ae84bcd0df31",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000070",
    "slug": "curated-vi-mu",
    "title": "Nghe & nhắc lại: mũ",
    "targetText": "mũ",
    "acceptedAnswers": [
      "mũ",
      "chiếc mũ",
      "mũ len"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "quần áo",
    "promptImage": "/illustrations/items/mu-len.svg",
    "modelAudio": "/audio/curated-vi/mu.wav",
    "wavSha256": "65b706dad835e5b6085e10970e3567e4eb8c51df88bd8e697780c45eadda60b2",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000071",
    "slug": "curated-vi-quan",
    "title": "Nghe & nhắc lại: quần",
    "targetText": "quần",
    "acceptedAnswers": [
      "quần",
      "quần dài"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "quần áo",
    "promptImage": "/illustrations/items/quan-dai.svg",
    "modelAudio": "/audio/curated-vi/quan.wav",
    "wavSha256": "e566ce104dd9f47f07683c52f9949f3f9c1498b1860d89653b1d2c20ca73f58c",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000072",
    "slug": "curated-vi-giay",
    "title": "Nghe & nhắc lại: giày",
    "targetText": "giày",
    "acceptedAnswers": [
      "giày",
      "đôi giày"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "quần áo",
    "promptImage": "/illustrations/items/doi-giay.svg",
    "modelAudio": "/audio/curated-vi/giay.wav",
    "wavSha256": "f9fcc13fde53b02b9ee0b468e3f2da16d4b076912556120498b519cd325554ee",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000073",
    "slug": "curated-vi-sach",
    "title": "Nghe & nhắc lại: sách",
    "targetText": "sách",
    "acceptedAnswers": [
      "sách",
      "quyển sách"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "đồ dùng học tập",
    "promptImage": "/illustrations/items/quyen-sach.svg",
    "modelAudio": "/audio/curated-vi/sach.wav",
    "wavSha256": "3125ba521bccfe93a46b36c620a01ca519b4f4ef68b8feee8ad8ea557b7208db",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000074",
    "slug": "curated-vi-vo",
    "title": "Nghe & nhắc lại: vở",
    "targetText": "vở",
    "acceptedAnswers": [
      "vở",
      "quyển vở"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "đồ dùng học tập",
    "promptImage": "/illustrations/items/quyen-vo.svg",
    "modelAudio": "/audio/curated-vi/vo.wav",
    "wavSha256": "6b3b8a78278f4c1cd00486f280dc5517557eb3fdc45422a7a4749481d8ee7618",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000075",
    "slug": "curated-vi-bang",
    "title": "Nghe & nhắc lại: bảng",
    "targetText": "bảng",
    "acceptedAnswers": [
      "bảng",
      "bảng đen"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "đồ dùng học tập",
    "promptImage": "/illustrations/items/bang-den.svg",
    "modelAudio": "/audio/curated-vi/bang.wav",
    "wavSha256": "556085ae9606afbcc3e8ee1fe0230829973bc394ae6a426e6b22cf02e395d31f",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000076",
    "slug": "curated-vi-keo",
    "title": "Nghe & nhắc lại: kéo",
    "targetText": "kéo",
    "acceptedAnswers": [
      "kéo",
      "cái kéo"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "đồ dùng học tập",
    "promptImage": "/illustrations/items/keo-thu.svg",
    "modelAudio": "/audio/curated-vi/keo.wav",
    "wavSha256": "3d16b63278191ae5025f265167ed9b8cfc82b555a295d4f323cb67d69d8077bb",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000077",
    "slug": "curated-vi-ban",
    "title": "Nghe & nhắc lại: bàn",
    "targetText": "bàn",
    "acceptedAnswers": [
      "bàn",
      "cái bàn"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "nhà cửa",
    "promptImage": "/illustrations/items/cai-ban.svg",
    "modelAudio": "/audio/curated-vi/ban.wav",
    "wavSha256": "cd08983cfef41c507c58e3dbe47324285b1484be229cd64f3c8d2b7bac622bc1",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000078",
    "slug": "curated-vi-ghe",
    "title": "Nghe & nhắc lại: ghế",
    "targetText": "ghế",
    "acceptedAnswers": [
      "ghế",
      "cái ghế"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "nhà cửa",
    "promptImage": "/illustrations/items/cai-ghe.svg",
    "modelAudio": "/audio/curated-vi/ghe.wav",
    "wavSha256": "3c859a9f795fc5ded95dc48c286139dbf150fd7ffadf5dff97a6725cd95d847f",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000079",
    "slug": "curated-vi-giuong",
    "title": "Nghe & nhắc lại: giường",
    "targetText": "giường",
    "acceptedAnswers": [
      "giường",
      "cái giường"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "nhà cửa",
    "promptImage": "/illustrations/items/cai-giuong.svg",
    "modelAudio": "/audio/curated-vi/giuong.wav",
    "wavSha256": "b73669f1de54ff62e5e3d9f816d7ad0812f44728f6152dc9e3b8f8024959f896",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000080",
    "slug": "curated-vi-goi",
    "title": "Nghe & nhắc lại: gối",
    "targetText": "gối",
    "acceptedAnswers": [
      "gối",
      "cái gối"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "nhà cửa",
    "promptImage": "/illustrations/items/cai-goi.svg",
    "modelAudio": "/audio/curated-vi/goi.wav",
    "wavSha256": "300e82aebf56aca034221824eef407ca4dacd78d76384411f030e1bb438b636e",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000081",
    "slug": "curated-vi-vuon",
    "title": "Nghe & nhắc lại: vườn",
    "targetText": "vườn",
    "acceptedAnswers": [
      "vườn",
      "vườn hoa",
      "khu vườn"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "nhà cửa",
    "promptImage": "/illustrations/items/vuon-hoa.svg",
    "modelAudio": "/audio/curated-vi/vuon.wav",
    "wavSha256": "3268cebfd72dfc17f75301d00d48c79819324d9295572cb8189e3dcbf5f213f7",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000082",
    "slug": "curated-vi-bat",
    "title": "Nghe & nhắc lại: bát",
    "targetText": "bát",
    "acceptedAnswers": [
      "bát",
      "cái bát"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "đồ bếp",
    "promptImage": "/illustrations/items/cai-bat.svg",
    "modelAudio": "/audio/curated-vi/bat.wav",
    "wavSha256": "da419b77f372b538a5bbbdcf67967c98b97e00040c26328b9d3aee60ddc10560",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000083",
    "slug": "curated-vi-thot",
    "title": "Nghe & nhắc lại: thớt",
    "targetText": "thớt",
    "acceptedAnswers": [
      "thớt",
      "cái thớt"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "đồ bếp",
    "promptImage": "/illustrations/items/cai-thot.svg",
    "modelAudio": "/audio/curated-vi/thot.wav",
    "wavSha256": "2b47d868f88858c84164ec9884329f01ed1a472ae7334e377b61f1b64ad12bd4",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000084",
    "slug": "curated-vi-tau",
    "title": "Nghe & nhắc lại: tàu",
    "targetText": "tàu",
    "acceptedAnswers": [
      "tàu",
      "tàu hỏa",
      "đoàn tàu"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "phương tiện",
    "promptImage": "/illustrations/items/tau-hoa.svg",
    "modelAudio": "/audio/curated-vi/tau.wav",
    "wavSha256": "54e3fe29d210c43c705712c88f0a3df9e0c538ed609396a6c19f52fb92348667",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000085",
    "slug": "curated-vi-mua",
    "title": "Nghe & nhắc lại: mưa",
    "targetText": "mưa",
    "acceptedAnswers": [
      "mưa",
      "hạt mưa",
      "cơn mưa"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "thời tiết",
    "promptImage": "/illustrations/items/hat-mua.svg",
    "modelAudio": "/audio/curated-vi/mua.wav",
    "wavSha256": "f2fe3ad7194b744d616e6e63fd4d36489c9627e8f2c9e91b89b23ea4b2c644ee",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000086",
    "slug": "curated-vi-may",
    "title": "Nghe & nhắc lại: mây",
    "targetText": "mây",
    "acceptedAnswers": [
      "mây",
      "đám mây",
      "mây trắng"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "thời tiết",
    "promptImage": "/illustrations/items/may-trang.svg",
    "modelAudio": "/audio/curated-vi/may.wav",
    "wavSha256": "5391df259bb03ed0202a8d620131e0040e54b53f048b85f5fcaac83699de91f8",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000087",
    "slug": "curated-vi-gio",
    "title": "Nghe & nhắc lại: gió",
    "targetText": "gió",
    "acceptedAnswers": [
      "gió",
      "làn gió",
      "gió mát"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "thời tiết",
    "promptImage": "/illustrations/items/gio-mat.svg",
    "modelAudio": "/audio/curated-vi/gio.wav",
    "wavSha256": "5d5ad47e71d57ea8649f5ca938daafa911551929421587cab0414215bbf19849",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000088",
    "slug": "curated-vi-cay",
    "title": "Nghe & nhắc lại: cây",
    "targetText": "cây",
    "acceptedAnswers": [
      "cây",
      "cây xanh"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "thiên nhiên",
    "promptImage": "/illustrations/items/cay-xanh.svg",
    "modelAudio": "/audio/curated-vi/cay.wav",
    "wavSha256": "6dcf8efad145ab7e34a2a27e8afa592c4ee5b2629cd87b90c53f6dc1d19c0482",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000089",
    "slug": "curated-vi-la",
    "title": "Nghe & nhắc lại: lá",
    "targetText": "lá",
    "acceptedAnswers": [
      "lá",
      "chiếc lá",
      "lá cây"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "thiên nhiên",
    "promptImage": "/illustrations/items/la-cay.svg",
    "modelAudio": "/audio/curated-vi/la.wav",
    "wavSha256": "6198856d3277a88a69063c3f7d0860604d556a41fc907d63725456b67b6a5841",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000090",
    "slug": "curated-vi-nui",
    "title": "Nghe & nhắc lại: núi",
    "targetText": "núi",
    "acceptedAnswers": [
      "núi",
      "ngọn núi"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "thiên nhiên",
    "promptImage": "/illustrations/items/ngon-nui.svg",
    "modelAudio": "/audio/curated-vi/nui.wav",
    "wavSha256": "c7be573c0f18d2c3cf20099f26fda7829238ca9c2f51913da2440931705d2d2b",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000091",
    "slug": "curated-vi-suoi",
    "title": "Nghe & nhắc lại: suối",
    "targetText": "suối",
    "acceptedAnswers": [
      "suối",
      "con suối"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "thiên nhiên",
    "promptImage": "/illustrations/items/con-suoi.svg",
    "modelAudio": "/audio/curated-vi/suoi.wav",
    "wavSha256": "72655ee3133482f2eb78216e926d0c1b37b77ba7adeec84123daad45a6158824",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000092",
    "slug": "curated-vi-ho",
    "title": "Nghe & nhắc lại: hồ",
    "targetText": "hồ",
    "acceptedAnswers": [
      "hồ",
      "hồ nước"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "thiên nhiên",
    "promptImage": "/illustrations/items/ho-nuoc.svg",
    "modelAudio": "/audio/curated-vi/ho.wav",
    "wavSha256": "119e0d681bbc29274c0a65e182449af94f996c74753eb82fdae2262fc5e3a478",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000093",
    "slug": "curated-vi-rung",
    "title": "Nghe & nhắc lại: rừng",
    "targetText": "rừng",
    "acceptedAnswers": [
      "rừng",
      "khu rừng"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "thiên nhiên",
    "promptImage": "/illustrations/items/khu-rung.svg",
    "modelAudio": "/audio/curated-vi/rung.wav",
    "wavSha256": "172ec850501e1bb659367d62315a595a5606397be6c8976c584c40ceb6faa5eb",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000094",
    "slug": "curated-vi-co",
    "title": "Nghe & nhắc lại: cỏ",
    "targetText": "cỏ",
    "acceptedAnswers": [
      "cỏ",
      "thảm cỏ"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "thiên nhiên",
    "promptImage": "/illustrations/items/tham-co.svg",
    "modelAudio": "/audio/curated-vi/co.wav",
    "wavSha256": "f2ab9e827353070b25591259abcb84629a8eee13aea9fe12ab9ae1444406bb6a",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000095",
    "slug": "curated-vi-truong",
    "title": "Nghe & nhắc lại: trường",
    "targetText": "trường",
    "acceptedAnswers": [
      "trường",
      "trường học"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "trường học",
    "promptImage": "/illustrations/items/truong-hoc.svg",
    "modelAudio": "/audio/curated-vi/truong.wav",
    "wavSha256": "dad780c746b779216030a22f6d9999d5b5c4ed298696e270d44d327753565042",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000096",
    "slug": "curated-vi-choice-cho-meo",
    "title": "Chọn từ nói: con chó hay mèo",
    "targetText": "con chó",
    "acceptedAnswers": [
      "con chó",
      "chó",
      "mèo",
      "con mèo"
    ],
    "contentUnit": "WORD",
    "interactionMode": "CHOICE_SPEAK",
    "topic": "con vật",
    "promptImage": "/illustrations/items/con-cho.svg",
    "modelAudio": "/audio/curated-vi/con-cho.wav",
    "wavSha256": "487be20800d912ce2f0b8a521a6e1494b25b4863d9ab3984dc630383e03fd0b1",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000097",
    "slug": "curated-vi-choice-tao-dao",
    "title": "Chọn từ nói: táo hay đào",
    "targetText": "táo",
    "acceptedAnswers": [
      "táo",
      "quả táo",
      "đào",
      "quả đào"
    ],
    "contentUnit": "WORD",
    "interactionMode": "CHOICE_SPEAK",
    "topic": "trái cây",
    "promptImage": "/illustrations/items/qua-tao.svg",
    "modelAudio": "/audio/curated-vi/tao.wav",
    "wavSha256": "08a99adf6885e8d8f58e35485d0b50df57a455245c7feae13b43b958eef9e058",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000098",
    "slug": "curated-vi-choice-banh-sua",
    "title": "Chọn từ nói: bánh mì hay sữa",
    "targetText": "bánh mì",
    "acceptedAnswers": [
      "bánh mì",
      "ổ bánh mì",
      "sữa",
      "cốc sữa"
    ],
    "contentUnit": "WORD",
    "interactionMode": "CHOICE_SPEAK",
    "topic": "thức ăn",
    "promptImage": "/illustrations/items/banh-mi.svg",
    "modelAudio": "/audio/curated-vi/banh-mi.wav",
    "wavSha256": "4bb240b4ee93c8903502cd01f2006e53b4686977edd441cd81f0b5276dd20dae",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000099",
    "slug": "curated-vi-pic-bach-tuoc",
    "title": "Gọi tên tranh: bạch tuộc",
    "targetText": "bạch tuộc",
    "acceptedAnswers": [
      "bạch tuộc",
      "con bạch tuộc"
    ],
    "contentUnit": "WORD",
    "interactionMode": "PICTURE_NAMING",
    "topic": "cá và biển",
    "promptImage": "/illustrations/items/bach-tuoc.svg",
    "modelAudio": "/audio/curated-vi/bach-tuoc.wav",
    "wavSha256": "a8868f19525b7d37bddc0748cef9caeced250b498b72dfe40234711840e27944",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000100",
    "slug": "curated-vi-pic-gia-dinh",
    "title": "Gọi tên tranh: gia đình",
    "targetText": "gia đình",
    "acceptedAnswers": [
      "gia đình",
      "cả nhà"
    ],
    "contentUnit": "WORD",
    "interactionMode": "PICTURE_NAMING",
    "topic": "gia đình",
    "promptImage": "/illustrations/items/gia-dinh.svg",
    "modelAudio": "/audio/curated-vi/gia-dinh.wav",
    "wavSha256": "1e3fe79a64e458b0ed36335b4569b86a6a8a8b41e5ab673b9bd7645284f3afbe",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000101",
    "slug": "curated-vi-pic-may-bay",
    "title": "Gọi tên tranh: máy bay",
    "targetText": "máy bay",
    "acceptedAnswers": [
      "máy bay",
      "chiếc máy bay"
    ],
    "contentUnit": "WORD",
    "interactionMode": "PICTURE_NAMING",
    "topic": "phương tiện",
    "promptImage": "/illustrations/items/may-bay.svg",
    "modelAudio": "/audio/curated-vi/may-bay.wav",
    "wavSha256": "fa359d526f914b43e8e8de22ae95297384e6d1075e8e6c3625db1f86f0e2ffd8",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000102",
    "slug": "curated-vi-chuc-mung-nam-moi",
    "title": "Luyện nói câu: chúc mừng năm mới",
    "targetText": "chúc mừng năm mới",
    "acceptedAnswers": [
      "chúc mừng năm mới",
      "năm mới"
    ],
    "contentUnit": "SENTENCE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "mùa và lễ Tết",
    "promptImage": "/illustrations/items/chuc-mung-nam-moi.svg",
    "modelAudio": "/audio/curated-vi/chuc-mung-nam-moi.wav",
    "wavSha256": "c03f173bc12e2205af439d1fca30fc706814ac47aaa008e457fc792773f5c097",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000103",
    "slug": "curated-vi-xin-vui-long",
    "title": "Luyện nói câu: xin vui lòng",
    "targetText": "xin vui lòng",
    "acceptedAnswers": [
      "xin vui lòng",
      "vui lòng"
    ],
    "contentUnit": "SENTENCE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "chào hỏi và lễ phép",
    "promptImage": "/illustrations/items/xin-vui-long.svg",
    "modelAudio": "/audio/curated-vi/xin-vui-long.wav",
    "wavSha256": "8073b469d70bcb6e616c7bcdc866d319e0b1bde97540d58fe6395f1cf676464d",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000104",
    "slug": "curated-vi-khong-co-gi",
    "title": "Luyện nói câu: không có gì",
    "targetText": "không có gì",
    "acceptedAnswers": [
      "không có gì"
    ],
    "contentUnit": "SENTENCE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "chào hỏi và lễ phép",
    "promptImage": "/illustrations/items/khong-co-gi.svg",
    "modelAudio": "/audio/curated-vi/khong-co-gi.wav",
    "wavSha256": "81fd6192fa4144c4c71752fb02077c2a95d9aeeda88d1f870ae89b188d5a3bab",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000105",
    "slug": "curated-vi-nhu-the-nao",
    "title": "Luyện nói câu: như thế nào",
    "targetText": "như thế nào",
    "acceptedAnswers": [
      "như thế nào"
    ],
    "contentUnit": "SENTENCE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "chào hỏi và lễ phép",
    "promptImage": "/illustrations/items/nhu-the-nao.svg",
    "modelAudio": "/audio/curated-vi/nhu-the-nao.wav",
    "wavSha256": "8da265490f646f56dd37c6c1fc94472226a5567bf7dd0f12a85c0d61086f24c2",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000106",
    "slug": "curated-vi-mot-lan-nua",
    "title": "Luyện nói câu: một lần nữa",
    "targetText": "một lần nữa",
    "acceptedAnswers": [
      "một lần nữa",
      "lần nữa"
    ],
    "contentUnit": "SENTENCE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "trường học",
    "promptImage": "/illustrations/items/mot-lan-nua.svg",
    "modelAudio": "/audio/curated-vi/mot-lan-nua.wav",
    "wavSha256": "cdb8f10a138b628468b00e429782fa25c5bb72b28c242a0ccfd1ea3b449a4317",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000107",
    "slug": "curated-vi-cau-tra-loi",
    "title": "Luyện nói câu: câu trả lời",
    "targetText": "câu trả lời",
    "acceptedAnswers": [
      "câu trả lời",
      "trả lời"
    ],
    "contentUnit": "SENTENCE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "trường học",
    "promptImage": "/illustrations/items/cau-tra-loi.svg",
    "modelAudio": "/audio/curated-vi/cau-tra-loi.wav",
    "wavSha256": "7709adfb8ca871b47054da5dc1d079f5241ccc247a6b4bc0f469bf8e27989111",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000108",
    "slug": "curated-vi-tap-the-duc",
    "title": "Luyện nói câu: tập thể dục",
    "targetText": "tập thể dục",
    "acceptedAnswers": [
      "tập thể dục",
      "thể dục"
    ],
    "contentUnit": "SENTENCE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "hành động",
    "promptImage": "/illustrations/items/tap-the-duc.svg",
    "modelAudio": "/audio/curated-vi/tap-the-duc.wav",
    "wavSha256": "0f92428a4daf040aa2b46b0ed355dade48bbcf9a467372d3a55f15619179dba3",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000109",
    "slug": "curated-vi-mac-quan-ao",
    "title": "Luyện nói câu: mặc quần áo",
    "targetText": "mặc quần áo",
    "acceptedAnswers": [
      "mặc quần áo",
      "quần áo"
    ],
    "contentUnit": "SENTENCE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "quần áo",
    "promptImage": "/illustrations/items/mac-quan-ao.svg",
    "modelAudio": "/audio/curated-vi/mac-quan-ao.wav",
    "wavSha256": "de605cfcd57403269dc82a5fd9e181c020e0ebf265513d048f6b10f9dcd522e1",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000110",
    "slug": "curated-vi-ve-phia-truoc",
    "title": "Luyện nói câu: về phía trước",
    "targetText": "về phía trước",
    "acceptedAnswers": [
      "về phía trước",
      "phía trước"
    ],
    "contentUnit": "SENTENCE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "vị trí và phương hướng",
    "promptImage": "/illustrations/items/ve-phia-truoc.svg",
    "modelAudio": "/audio/curated-vi/ve-phia-truoc.wav",
    "wavSha256": "0eb5500edac61fa33a5edf0e9d17025df0513c3fb1712b40fcda7cc1636a2a33",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000111",
    "slug": "curated-vi-o-ben-canh",
    "title": "Luyện nói câu: ở bên cạnh",
    "targetText": "ở bên cạnh",
    "acceptedAnswers": [
      "ở bên cạnh",
      "bên cạnh"
    ],
    "contentUnit": "SENTENCE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "vị trí và phương hướng",
    "promptImage": "/illustrations/items/o-ben-canh.svg",
    "modelAudio": "/audio/curated-vi/o-ben-canh.wav",
    "wavSha256": "92d2a1367cfc234e9ce92222fdd04fd4162c7821d0c2b75326e4b0da72d9cc40",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000112",
    "slug": "curated-vi-oan-tu-ti",
    "title": "Luyện nói câu: oẳn tù tì",
    "targetText": "oẳn tù tì",
    "acceptedAnswers": [
      "oẳn tù tì"
    ],
    "contentUnit": "SENTENCE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "đồ chơi",
    "promptImage": "/illustrations/items/oan-tu-ti.svg",
    "modelAudio": "/audio/curated-vi/oan-tu-ti.wav",
    "wavSha256": "14e3b0c51a53176c0f3a0824a0a021a770847f68565107955f9a1c42947a64a4",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000113",
    "slug": "curated-vi-anh-nang-mat-troi",
    "title": "Luyện nói câu: ánh nắng mặt trời",
    "targetText": "ánh nắng mặt trời",
    "acceptedAnswers": [
      "ánh nắng mặt trời",
      "ánh nắng",
      "mặt trời"
    ],
    "contentUnit": "SENTENCE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "thời tiết",
    "promptImage": "/illustrations/items/anh-nang.svg",
    "modelAudio": "/audio/curated-vi/anh-nang-mat-troi.wav",
    "wavSha256": "5e4ea6659f7fa5fb32648ecba11611b18f6583713d596384fcc72a2ea8d289bd",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000114",
    "slug": "curated-vi-mau-xanh-da-troi",
    "title": "Luyện nói câu: màu xanh da trời",
    "targetText": "màu xanh da trời",
    "acceptedAnswers": [
      "màu xanh da trời",
      "xanh da trời"
    ],
    "contentUnit": "SENTENCE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "màu sắc",
    "promptImage": "/illustrations/items/mau-xanh-da-troi.svg",
    "modelAudio": "/audio/curated-vi/mau-xanh-da-troi.wav",
    "wavSha256": "0daac2062e731c0ded6898faa3accff2aba81c2dbb6ebfa46230aef2c70dcedc",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000115",
    "slug": "curated-vi-mau-xanh-la-cay",
    "title": "Luyện nói câu: màu xanh lá cây",
    "targetText": "màu xanh lá cây",
    "acceptedAnswers": [
      "màu xanh lá cây",
      "xanh lá cây"
    ],
    "contentUnit": "SENTENCE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "màu sắc",
    "promptImage": "/illustrations/items/mau-xanh-la-cay.svg",
    "modelAudio": "/audio/curated-vi/mau-xanh-la-cay.wav",
    "wavSha256": "277d857861ecad6053c5db47a6fc15981d65736b7a83c51e8c1a200aeb051988",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000116",
    "slug": "curated-vi-tuong-than-tuong-ai",
    "title": "Luyện nói câu: tương thân tương ái",
    "targetText": "tương thân tương ái",
    "acceptedAnswers": [
      "tương thân tương ái"
    ],
    "contentUnit": "SENTENCE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "gia đình",
    "promptImage": "/illustrations/items/tuong-than-tuong-ai.svg",
    "modelAudio": "/audio/curated-vi/tuong-than-tuong-ai.wav",
    "wavSha256": "42bfa3f824a89fa051b159e9a67dd38e84dbdb566d7898ea989972725e99d53a",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000117",
    "slug": "curated-vi-banh-sung-bo",
    "title": "Luyện cụm từ: bánh sừng bò",
    "targetText": "bánh sừng bò",
    "acceptedAnswers": [
      "bánh sừng bò",
      "chiếc bánh sừng bò"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "thức ăn",
    "promptImage": "/illustrations/items/banh-sung-bo.svg",
    "modelAudio": "/audio/curated-vi/banh-sung-bo.wav",
    "wavSha256": "379fd2e1f9a3af070ea454782237ce34837d5f1498a32b4cd27a496b1ff316bb",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000118",
    "slug": "curated-vi-bong-cai-xanh",
    "title": "Luyện cụm từ: bông cải xanh",
    "targetText": "bông cải xanh",
    "acceptedAnswers": [
      "bông cải xanh",
      "cải xanh"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "rau củ",
    "promptImage": "/illustrations/items/bong-cai-xanh.svg",
    "modelAudio": "/audio/curated-vi/bong-cai-xanh.wav",
    "wavSha256": "42dacb9741479778aa6f9373ce76267671cbde976f4b4cdc7fdb1bb48c50fb2f",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000119",
    "slug": "curated-vi-meo-tam-the",
    "title": "Luyện cụm từ: mèo tam thể",
    "targetText": "mèo tam thể",
    "acceptedAnswers": [
      "mèo tam thể",
      "chú mèo tam thể"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "con vật",
    "promptImage": "/illustrations/items/meo-tam-the.svg",
    "modelAudio": "/audio/curated-vi/meo-tam-the.wav",
    "wavSha256": "1e24d14d5fbacfbb801e4554397ccd37cbebeffd3d9e4937cb4d4826851efb5e",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000120",
    "slug": "curated-vi-vuon-bach-thu",
    "title": "Luyện cụm từ: vườn bách thú",
    "targetText": "vườn bách thú",
    "acceptedAnswers": [
      "vườn bách thú",
      "sở thú"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "con vật",
    "promptImage": "/illustrations/items/vuon-bach-thu.svg",
    "modelAudio": "/audio/curated-vi/vuon-bach-thu.wav",
    "wavSha256": "a7699826350ee170a4cc8247f954cb124cba2d3615894f135f3b6be01140f6a6",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000121",
    "slug": "curated-vi-tram-xe-buyt",
    "title": "Luyện cụm từ: trạm xe buýt",
    "targetText": "trạm xe buýt",
    "acceptedAnswers": [
      "trạm xe buýt",
      "bến xe buýt"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "an toàn",
    "promptImage": "/illustrations/items/tram-xe-buyt.svg",
    "modelAudio": "/audio/curated-vi/tram-xe-buyt.wav",
    "wavSha256": "289fb6f4c8128822d80474c631d1b85657849b2642a25fb0c219cceac52fbfb1",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000122",
    "slug": "curated-vi-xe-cuu-thuong",
    "title": "Luyện cụm từ: xe cứu thương",
    "targetText": "xe cứu thương",
    "acceptedAnswers": [
      "xe cứu thương",
      "chiếc xe cứu thương"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "phương tiện",
    "promptImage": "/illustrations/items/xe-cuu-thuong.svg",
    "modelAudio": "/audio/curated-vi/xe-cuu-thuong.wav",
    "wavSha256": "6e1206decf2a7244cac6be00dec0191f95ce7742d6de38e557800e397b60822b",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000123",
    "slug": "curated-vi-xe-cut-kit",
    "title": "Luyện cụm từ: xe cút kít",
    "targetText": "xe cút kít",
    "acceptedAnswers": [
      "xe cút kít",
      "chiếc xe cút kít"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "đồ chơi",
    "promptImage": "/illustrations/items/xe-cut-kit.svg",
    "modelAudio": "/audio/curated-vi/xe-cut-kit.wav",
    "wavSha256": "da04332fba329ebede5b781b7b87836d7498dcae89fa678ec6ae703b186c413c",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000124",
    "slug": "curated-vi-ao-so-mi",
    "title": "Luyện cụm từ: áo sơ mi",
    "targetText": "áo sơ mi",
    "acceptedAnswers": [
      "áo sơ mi",
      "chiếc áo sơ mi"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "quần áo",
    "promptImage": "/illustrations/items/ao-so-mi.svg",
    "modelAudio": "/audio/curated-vi/ao-so-mi.wav",
    "wavSha256": "ba6d9a811f8593630af5514176bb51e4166ea218d50419367540d9b07eae861f",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000125",
    "slug": "curated-vi-xanh-nuoc-bien",
    "title": "Luyện cụm từ: xanh nước biển",
    "targetText": "xanh nước biển",
    "acceptedAnswers": [
      "xanh nước biển",
      "màu xanh nước biển"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "màu sắc",
    "promptImage": "/illustrations/items/xanh-nuoc-bien.svg",
    "modelAudio": "/audio/curated-vi/xanh-nuoc-bien.wav",
    "wavSha256": "898ac91fe59c97e9f5d6c23ee0bb9b7a3019bdf7553a8e02c6ccd72c23cb8f24",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000126",
    "slug": "curated-vi-bang-cuu-chuong",
    "title": "Luyện cụm từ: bảng cửu chương",
    "targetText": "bảng cửu chương",
    "acceptedAnswers": [
      "bảng cửu chương"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "trường học",
    "promptImage": "/illustrations/items/bang-cuu-chuong.svg",
    "modelAudio": "/audio/curated-vi/bang-cuu-chuong.wav",
    "wavSha256": "ca179e877b0f15bf3df15f4b7f300607e800256ae73861626dfe0870e2198f72",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000127",
    "slug": "curated-vi-tam-giac-deu",
    "title": "Luyện cụm từ: tam giác đều",
    "targetText": "tam giác đều",
    "acceptedAnswers": [
      "tam giác đều",
      "hình tam giác đều"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "hình khối",
    "promptImage": "/illustrations/items/tam-giac-deu.svg",
    "modelAudio": "/audio/curated-vi/tam-giac-deu.wav",
    "wavSha256": "3eede6112f7a17b762e12df4f2e183c5d8b03fa0e439e757cca5ab5fb72bda89",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000128",
    "slug": "curated-vi-cam-on",
    "title": "Luyện cụm từ: cảm ơn",
    "targetText": "cảm ơn",
    "acceptedAnswers": [
      "cảm ơn",
      "lời cảm ơn"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "chào hỏi và lễ phép",
    "promptImage": "/illustrations/items/cam-on.svg",
    "modelAudio": "/audio/curated-vi/cam-on.wav",
    "wavSha256": "cc78ab30c72741946f61d6953271fb506a84ef210f4acdcf22a71acb7ed96ad9",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000129",
    "slug": "curated-vi-chuc-mung",
    "title": "Luyện cụm từ: chúc mừng",
    "targetText": "chúc mừng",
    "acceptedAnswers": [
      "chúc mừng",
      "lời chúc mừng"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "chào hỏi và lễ phép",
    "promptImage": "/illustrations/items/chuc-mung.svg",
    "modelAudio": "/audio/curated-vi/chuc-mung.wav",
    "wavSha256": "eb329ad58a97c68944844a6a15693aba1a56f114100f04040aca632378da1cfe",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000130",
    "slug": "curated-vi-chia-se",
    "title": "Luyện cụm từ: chia sẻ",
    "targetText": "chia sẻ",
    "acceptedAnswers": [
      "chia sẻ",
      "cùng chia sẻ"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "cảm xúc",
    "promptImage": "/illustrations/items/chia-se.svg",
    "modelAudio": "/audio/curated-vi/chia-se.wav",
    "wavSha256": "d9e69fa886da40c32270dc7505de29502dcb4e9a4833398cfcf532dcd1451145",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000131",
    "slug": "curated-vi-lang-nghe",
    "title": "Luyện cụm từ: lắng nghe",
    "targetText": "lắng nghe",
    "acceptedAnswers": [
      "lắng nghe",
      "chú ý lắng nghe"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "trường học",
    "promptImage": "/illustrations/items/lang-nghe.svg",
    "modelAudio": "/audio/curated-vi/lang-nghe.wav",
    "wavSha256": "89e9840e5243c727a1812d494a82c7ec79cec2b0e0bc7a9babe25a3a19194516",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000132",
    "slug": "curated-vi-di-bo",
    "title": "Luyện cụm từ: đi bộ",
    "targetText": "đi bộ",
    "acceptedAnswers": [
      "đi bộ",
      "cùng đi bộ"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "hành động",
    "promptImage": "/illustrations/items/di-bo.svg",
    "modelAudio": "/audio/curated-vi/di-bo.wav",
    "wavSha256": "46440408e4c9c3733ed7432db21e97a8d3a058a2023813240f76c15ae9e0bf77",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000133",
    "slug": "curated-vi-dap-xe",
    "title": "Luyện cụm từ: đạp xe",
    "targetText": "đạp xe",
    "acceptedAnswers": [
      "đạp xe",
      "đạp xe đạp"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "hành động",
    "promptImage": "/illustrations/items/xe-dap.svg",
    "modelAudio": "/audio/curated-vi/dap-xe.wav",
    "wavSha256": "cc08655dee68327cd8255e588741ddedf384027046e947f65ad521bb10d6351c",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000134",
    "slug": "curated-vi-nau-an",
    "title": "Luyện cụm từ: nấu ăn",
    "targetText": "nấu ăn",
    "acceptedAnswers": [
      "nấu ăn",
      "tập nấu ăn"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "đồ bếp",
    "promptImage": "/illustrations/items/nau-an.svg",
    "modelAudio": "/audio/curated-vi/nau-an.wav",
    "wavSha256": "193434244e2b08ac770b2e8816398bafd7ff12ebba7634608e8727ece4078742",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000135",
    "slug": "curated-vi-tron-tim",
    "title": "Luyện cụm từ: trốn tìm",
    "targetText": "trốn tìm",
    "acceptedAnswers": [
      "trốn tìm",
      "chơi trốn tìm"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "đồ chơi",
    "promptImage": "/illustrations/items/tron-tim.svg",
    "modelAudio": "/audio/curated-vi/tron-tim.wav",
    "wavSha256": "17f6d508db719e2d4be5118baf5e369583ad97561332320a489160b54450d135",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000136",
    "slug": "curated-vi-vui-ve",
    "title": "Luyện cụm từ: vui vẻ",
    "targetText": "vui vẻ",
    "acceptedAnswers": [
      "vui vẻ",
      "thật vui vẻ"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "cảm xúc",
    "promptImage": "/illustrations/items/vui-ve.svg",
    "modelAudio": "/audio/curated-vi/vui-ve.wav",
    "wavSha256": "52ca76a5ee747b1a3f2f513b91fc7239246a98153c083494beea07c4c423cf0e",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000137",
    "slug": "curated-vi-hanh-phuc",
    "title": "Luyện cụm từ: hạnh phúc",
    "targetText": "hạnh phúc",
    "acceptedAnswers": [
      "hạnh phúc",
      "niềm hạnh phúc"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "cảm xúc",
    "promptImage": "/illustrations/items/hanh-phuc.svg",
    "modelAudio": "/audio/curated-vi/hanh-phuc.wav",
    "wavSha256": "da5d15126338a8b2ede229e10889c5601d442193a6341e0be094d6e4988c74e9",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000138",
    "slug": "curated-vi-am-ap",
    "title": "Luyện cụm từ: ấm áp",
    "targetText": "ấm áp",
    "acceptedAnswers": [
      "ấm áp",
      "nắng ấm áp"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "thời tiết",
    "promptImage": "/illustrations/items/nang-am.svg",
    "modelAudio": "/audio/curated-vi/am-ap.wav",
    "wavSha256": "4f9ae3a8723833bd781256c8455c19fe9b81783a5637c8d950d905427587f4e9",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000139",
    "slug": "curated-vi-con-doi",
    "title": "Nghe & nhắc lại: con dơi",
    "targetText": "con dơi",
    "acceptedAnswers": [
      "con dơi",
      "dơi"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "con vật",
    "promptImage": "/illustrations/items/con-doi.svg",
    "modelAudio": "/audio/curated-vi/con-doi.wav",
    "wavSha256": "22b6e543e007f814786201fd115f59f60db8b3e5809f128ace9488f5e2d39b95",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000140",
    "slug": "curated-vi-vit-troi",
    "title": "Nghe & nhắc lại: vịt trời",
    "targetText": "vịt trời",
    "acceptedAnswers": [
      "vịt trời",
      "con vịt trời"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "chim",
    "promptImage": "/illustrations/items/vit-troi.svg",
    "modelAudio": "/audio/curated-vi/vit-troi.wav",
    "wavSha256": "3831d5113249283a5c44e6096091c42ce4a5a6b0009f67bcaf677d7b68e57e3f",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000141",
    "slug": "curated-vi-con-trung",
    "title": "Nghe & nhắc lại: côn trùng",
    "targetText": "côn trùng",
    "acceptedAnswers": [
      "côn trùng",
      "loài côn trùng"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "côn trùng",
    "promptImage": "/illustrations/items/con-trung.svg",
    "modelAudio": "/audio/curated-vi/con-trung.wav",
    "wavSha256": "2067a54cc4ab4845f5fbb668709dbfc7288bf97e361d8fda27432edee64bebfd",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000142",
    "slug": "curated-vi-anh-dao",
    "title": "Nghe & nhắc lại: anh đào",
    "targetText": "anh đào",
    "acceptedAnswers": [
      "anh đào",
      "quả anh đào"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "trái cây",
    "promptImage": "/illustrations/items/anh-dao.svg",
    "modelAudio": "/audio/curated-vi/anh-dao.wav",
    "wavSha256": "c0b676421d6996a3ff481477df9543708e4884ad8b1b84d0b84bdaf114e1f83f",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000143",
    "slug": "curated-vi-qua-sung",
    "title": "Nghe & nhắc lại: quả sung",
    "targetText": "quả sung",
    "acceptedAnswers": [
      "quả sung",
      "trái sung"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "trái cây",
    "promptImage": "/illustrations/items/qua-sung.svg",
    "modelAudio": "/audio/curated-vi/qua-sung.wav",
    "wavSha256": "a5b42aaf002a7b9caa27951e4abdb2c10b83616c00248a57b8105513cdc135a2",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000144",
    "slug": "curated-vi-dau-phu",
    "title": "Nghe & nhắc lại: đậu phụ",
    "targetText": "đậu phụ",
    "acceptedAnswers": [
      "đậu phụ",
      "đậu hũ"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "thức ăn",
    "promptImage": "/illustrations/items/dau-phu.svg",
    "modelAudio": "/audio/curated-vi/dau-phu.wav",
    "wavSha256": "529647de6856ccebcc308093e743d8140f24606a5f5091518e861c1633045c4e",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000145",
    "slug": "curated-vi-xa-lach",
    "title": "Nghe & nhắc lại: xà lách",
    "targetText": "xà lách",
    "acceptedAnswers": [
      "xà lách",
      "rau xà lách"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "rau củ",
    "promptImage": "/illustrations/items/xa-lach.svg",
    "modelAudio": "/audio/curated-vi/xa-lach.wav",
    "wavSha256": "0587eb36893c57bc8fb0afbc6cfc8e73bc8c28c49062fc142ea88eed41e2369e",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000146",
    "slug": "curated-vi-hanh-tay",
    "title": "Nghe & nhắc lại: hành tây",
    "targetText": "hành tây",
    "acceptedAnswers": [
      "hành tây",
      "củ hành tây"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "rau củ",
    "promptImage": "/illustrations/items/cu-hanh.svg",
    "modelAudio": "/audio/curated-vi/hanh-tay.wav",
    "wavSha256": "de0fce0e3ea4ef021f93f64f07b86e67e49a3b9b07315d58919b9f3df8c98b81",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000147",
    "slug": "curated-vi-nuoc-da",
    "title": "Nghe & nhắc lại: nước đá",
    "targetText": "nước đá",
    "acceptedAnswers": [
      "nước đá",
      "viên đá"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "đồ uống",
    "promptImage": "/illustrations/items/nuoc-da.svg",
    "modelAudio": "/audio/curated-vi/nuoc-da.wav",
    "wavSha256": "46e3cfb83c2e51cfaa8d8f442b18fc3286a847a99cbd118d18c7b9321e62e007",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000148",
    "slug": "curated-vi-ao-mua",
    "title": "Nghe & nhắc lại: áo mưa",
    "targetText": "áo mưa",
    "acceptedAnswers": [
      "áo mưa",
      "chiếc áo mưa"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "quần áo",
    "promptImage": "/illustrations/items/ao-mua.svg",
    "modelAudio": "/audio/curated-vi/ao-mua.wav",
    "wavSha256": "101f2d719aecd9223e40e553f7667d8dbd2bb51c33103708593b68fe4284be77",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000149",
    "slug": "curated-vi-ao-dai",
    "title": "Nghe & nhắc lại: áo dài",
    "targetText": "áo dài",
    "acceptedAnswers": [
      "áo dài",
      "tà áo dài"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "quần áo",
    "promptImage": "/illustrations/items/ao-dai.svg",
    "modelAudio": "/audio/curated-vi/ao-dai.wav",
    "wavSha256": "32b281981ab96a336ac71f242262b9755b768da87f57e9c8bd5c3eabda5c0d5a",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000150",
    "slug": "curated-vi-chia-khoa",
    "title": "Nghe & nhắc lại: chìa khóa",
    "targetText": "chìa khóa",
    "acceptedAnswers": [
      "chìa khóa",
      "chiếc chìa khóa"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "nhà cửa",
    "promptImage": "/illustrations/items/chia-khoa.svg",
    "modelAudio": "/audio/curated-vi/chia-khoa.wav",
    "wavSha256": "1d6d3e323e3aa330a32232b252941e9b538fe5af58df17bdbd06abf5831320f0",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000151",
    "slug": "curated-vi-san-nha",
    "title": "Nghe & nhắc lại: sàn nhà",
    "targetText": "sàn nhà",
    "acceptedAnswers": [
      "sàn nhà",
      "nền nhà"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "nhà cửa",
    "promptImage": "/illustrations/items/san-nha.svg",
    "modelAudio": "/audio/curated-vi/san-nha.wav",
    "wavSha256": "8b34e5ccdd989bc1a518f5d50a45214cc5bb11046247e63c2a9b9b0191facca4",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000152",
    "slug": "curated-vi-nha-bep",
    "title": "Nghe & nhắc lại: nhà bếp",
    "targetText": "nhà bếp",
    "acceptedAnswers": [
      "nhà bếp",
      "phòng bếp"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "đồ bếp",
    "promptImage": "/illustrations/items/nha-bep.svg",
    "modelAudio": "/audio/curated-vi/nha-bep.wav",
    "wavSha256": "8d1c262caf2a9594740214e7736399d83c7b9e5b4f70979b1744c372c4a09bdf",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000153",
    "slug": "curated-vi-xe-hoi",
    "title": "Nghe & nhắc lại: xe hơi",
    "targetText": "xe hơi",
    "acceptedAnswers": [
      "xe hơi",
      "ô tô"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "phương tiện",
    "promptImage": "/illustrations/items/o-to.svg",
    "modelAudio": "/audio/curated-vi/xe-hoi.wav",
    "wavSha256": "314c00b70bca6445527f4c77d25071534092a004721c8f4a1124759a881c1bae",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000154",
    "slug": "curated-vi-duong-sat",
    "title": "Nghe & nhắc lại: đường sắt",
    "targetText": "đường sắt",
    "acceptedAnswers": [
      "đường sắt",
      "đường tàu"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "phương tiện",
    "promptImage": "/illustrations/items/duong-sat.svg",
    "modelAudio": "/audio/curated-vi/duong-sat.wav",
    "wavSha256": "0c4879d07545fb041611a58ecf23516be05cf8be0d0575e03050b6051e3ba98a",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000155",
    "slug": "curated-vi-nhac-cu",
    "title": "Nghe & nhắc lại: nhạc cụ",
    "targetText": "nhạc cụ",
    "acceptedAnswers": [
      "nhạc cụ",
      "đàn gõ"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "đồ chơi",
    "promptImage": "/illustrations/items/nhac-cu.svg",
    "modelAudio": "/audio/curated-vi/nhac-cu.wav",
    "wavSha256": "ef9bf485ff2676ee81abf164c77714a367cb4ca5e5d82c9ba76bf7147c96f54a",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000156",
    "slug": "curated-vi-tam-giac",
    "title": "Nghe & nhắc lại: tam giác",
    "targetText": "tam giác",
    "acceptedAnswers": [
      "tam giác",
      "hình tam giác"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "hình khối",
    "promptImage": "/illustrations/items/tam-giac.svg",
    "modelAudio": "/audio/curated-vi/tam-giac.wav",
    "wavSha256": "7c957c8246498ed901dee50d519d78537772220176642cabc9c57c3ee3aa9839",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000157",
    "slug": "curated-vi-bo-bien",
    "title": "Nghe & nhắc lại: bờ biển",
    "targetText": "bờ biển",
    "acceptedAnswers": [
      "bờ biển",
      "bãi biển"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "cá và biển",
    "promptImage": "/illustrations/items/bai-bien.svg",
    "modelAudio": "/audio/curated-vi/bo-bien.wav",
    "wavSha256": "230535d7540204fa7924166fa7382e0b6d78c14d9cfa982e2341f26e27301b41",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000158",
    "slug": "curated-vi-mua-he",
    "title": "Nghe & nhắc lại: mùa hè",
    "targetText": "mùa hè",
    "acceptedAnswers": [
      "mùa hè",
      "mùa hạ"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "mùa và lễ Tết",
    "promptImage": "/illustrations/items/mua-ha.svg",
    "modelAudio": "/audio/curated-vi/mua-he.wav",
    "wavSha256": "ae5a77fca4d71d63498f4d1926c8b32b983d7ab82dfb03adffa1f703dfc177d8",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000159",
    "slug": "curated-vi-buoi-toi",
    "title": "Nghe & nhắc lại: buổi tối",
    "targetText": "buổi tối",
    "acceptedAnswers": [
      "buổi tối",
      "ban đêm"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "thời gian",
    "promptImage": "/illustrations/items/buoi-toi.svg",
    "modelAudio": "/audio/curated-vi/buoi-toi.wav",
    "wavSha256": "24c6fbbd5b31b4378ebc1dc684e082b068dad429db56ec804dfbf5e775caa33a",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000160",
    "slug": "curated-vi-ba-me",
    "title": "Nghe & nhắc lại: ba mẹ",
    "targetText": "ba mẹ",
    "acceptedAnswers": [
      "ba mẹ",
      "bố mẹ"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "gia đình",
    "promptImage": "/illustrations/items/ba-me.svg",
    "modelAudio": "/audio/curated-vi/ba-me.wav",
    "wavSha256": "211b5ef5e2051a169c925973262aaf0f17f9481b209779cc791fc49ff62e5350",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000161",
    "slug": "curated-vi-em-be",
    "title": "Nghe & nhắc lại: em bé",
    "targetText": "em bé",
    "acceptedAnswers": [
      "em bé",
      "bé nhỏ"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "gia đình",
    "promptImage": "/illustrations/items/em-be.svg",
    "modelAudio": "/audio/curated-vi/em-be.wav",
    "wavSha256": "1906c6582bf165fbb23c1315f0c67ec487525e183a848c68a6b0e6452e5bc956",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000162",
    "slug": "curated-vi-bac-si",
    "title": "Nghe & nhắc lại: bác sĩ",
    "targetText": "bác sĩ",
    "acceptedAnswers": [
      "bác sĩ",
      "cô bác sĩ",
      "chú bác sĩ"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "nghề nghiệp",
    "promptImage": "/illustrations/items/bac-si.svg",
    "modelAudio": "/audio/curated-vi/bac-si.wav",
    "wavSha256": "d6a645c78de33d48c5c0d4a63dc944816682c4156bd52235a0ac11ad4a1049b7",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000163",
    "slug": "curated-vi-do",
    "title": "Nghe & nhắc lại: đỏ",
    "targetText": "đỏ",
    "acceptedAnswers": [
      "đỏ",
      "màu đỏ"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "màu sắc",
    "promptImage": "/illustrations/items/do.svg",
    "modelAudio": "/audio/curated-vi/do.wav",
    "wavSha256": "db9cfd63f5aa3aafdf2f83f12d0f3750c0e13a3ba44df8b74770d143c6558ace",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000164",
    "slug": "curated-vi-vang",
    "title": "Nghe & nhắc lại: vàng",
    "targetText": "vàng",
    "acceptedAnswers": [
      "vàng",
      "màu vàng"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "màu sắc",
    "promptImage": "/illustrations/items/vang.svg",
    "modelAudio": "/audio/curated-vi/vang.wav",
    "wavSha256": "42c52b1100281274dd754684578fa16e82c160317335f4c4c2b7b329c7455c9c",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000165",
    "slug": "curated-vi-coc",
    "title": "Nghe & nhắc lại: cốc",
    "targetText": "cốc",
    "acceptedAnswers": [
      "cốc",
      "cái cốc"
    ],
    "contentUnit": "WORD",
    "interactionMode": "LISTEN_REPEAT",
    "topic": "đồ uống",
    "promptImage": "/illustrations/items/cai-coc.svg",
    "modelAudio": "/audio/curated-vi/coc.wav",
    "wavSha256": "429d60266f7d9332da22505d84948d49a37cf5ae257d68b86c78034b51e9ec19",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000166",
    "slug": "curated-vi-choice-do-vang",
    "title": "Chọn từ nói: đỏ hay vàng",
    "targetText": "đỏ",
    "acceptedAnswers": [
      "đỏ",
      "màu đỏ",
      "sắc vàng",
      "vàng"
    ],
    "contentUnit": "WORD",
    "interactionMode": "CHOICE_SPEAK",
    "topic": "màu sắc",
    "promptImage": "/illustrations/items/do.svg",
    "modelAudio": "/audio/curated-vi/do.wav",
    "wavSha256": "db9cfd63f5aa3aafdf2f83f12d0f3750c0e13a3ba44df8b74770d143c6558ace",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000167",
    "slug": "curated-vi-choice-anh-dao-sung",
    "title": "Chọn từ nói: anh đào hay quả sung",
    "targetText": "anh đào",
    "acceptedAnswers": [
      "anh đào",
      "quả anh đào",
      "trái sung",
      "quả sung"
    ],
    "contentUnit": "WORD",
    "interactionMode": "CHOICE_SPEAK",
    "topic": "trái cây",
    "promptImage": "/illustrations/items/anh-dao.svg",
    "modelAudio": "/audio/curated-vi/anh-dao.wav",
    "wavSha256": "c0b676421d6996a3ff481477df9543708e4884ad8b1b84d0b84bdaf114e1f83f",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000168",
    "slug": "curated-vi-choice-xa-lach-hanh",
    "title": "Chọn từ nói: xà lách hay hành tây",
    "targetText": "xà lách",
    "acceptedAnswers": [
      "xà lách",
      "rau xà lách",
      "củ hành",
      "hành tây"
    ],
    "contentUnit": "WORD",
    "interactionMode": "CHOICE_SPEAK",
    "topic": "rau củ",
    "promptImage": "/illustrations/items/xa-lach.svg",
    "modelAudio": "/audio/curated-vi/xa-lach.wav",
    "wavSha256": "0587eb36893c57bc8fb0afbc6cfc8e73bc8c28c49062fc142ea88eed41e2369e",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000169",
    "slug": "curated-vi-choice-ao-mua-giay",
    "title": "Chọn từ nói: áo mưa hay đôi giày",
    "targetText": "áo mưa",
    "acceptedAnswers": [
      "áo mưa",
      "chiếc áo mưa",
      "đôi dép",
      "đôi giày"
    ],
    "contentUnit": "WORD",
    "interactionMode": "CHOICE_SPEAK",
    "topic": "quần áo",
    "promptImage": "/illustrations/items/ao-mua.svg",
    "modelAudio": "/audio/curated-vi/ao-mua.wav",
    "wavSha256": "101f2d719aecd9223e40e553f7667d8dbd2bb51c33103708593b68fe4284be77",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000170",
    "slug": "curated-vi-choice-chia-khoa-dong-ho",
    "title": "Chọn từ nói: chìa khóa hay đồng hồ",
    "targetText": "chìa khóa",
    "acceptedAnswers": [
      "chìa khóa",
      "chiếc chìa khóa",
      "cửa sổ",
      "đồng hồ"
    ],
    "contentUnit": "WORD",
    "interactionMode": "CHOICE_SPEAK",
    "topic": "nhà cửa",
    "promptImage": "/illustrations/items/chia-khoa.svg",
    "modelAudio": "/audio/curated-vi/chia-khoa.wav",
    "wavSha256": "1d6d3e323e3aa330a32232b252941e9b538fe5af58df17bdbd06abf5831320f0",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000171",
    "slug": "curated-vi-choice-coc-am",
    "title": "Chọn từ nói: cốc hay cái ấm",
    "targetText": "cốc",
    "acceptedAnswers": [
      "cốc",
      "cái cốc",
      "bình trà",
      "cái ấm"
    ],
    "contentUnit": "WORD",
    "interactionMode": "CHOICE_SPEAK",
    "topic": "đồ uống",
    "promptImage": "/illustrations/items/cai-coc.svg",
    "modelAudio": "/audio/curated-vi/coc.wav",
    "wavSha256": "429d60266f7d9332da22505d84948d49a37cf5ae257d68b86c78034b51e9ec19",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000172",
    "slug": "curated-vi-choice-di-bo-dap-xe",
    "title": "Chọn cụm từ: đi bộ hay đạp xe",
    "targetText": "đi bộ",
    "acceptedAnswers": [
      "đi bộ",
      "cùng đi bộ",
      "chạy nhảy",
      "đạp xe"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "CHOICE_SPEAK",
    "topic": "hành động",
    "promptImage": "/illustrations/items/di-bo.svg",
    "modelAudio": "/audio/curated-vi/di-bo.wav",
    "wavSha256": "46440408e4c9c3733ed7432db21e97a8d3a058a2023813240f76c15ae9e0bf77",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000173",
    "slug": "curated-vi-choice-cam-on-chuc-mung",
    "title": "Chọn cụm từ: cảm ơn hay chúc mừng",
    "targetText": "cảm ơn",
    "acceptedAnswers": [
      "cảm ơn",
      "lời cảm ơn",
      "vui vẻ",
      "chúc mừng"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "CHOICE_SPEAK",
    "topic": "chào hỏi và lễ phép",
    "promptImage": "/illustrations/items/cam-on.svg",
    "modelAudio": "/audio/curated-vi/cam-on.wav",
    "wavSha256": "cc78ab30c72741946f61d6953271fb506a84ef210f4acdcf22a71acb7ed96ad9",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000174",
    "slug": "curated-vi-choice-bong-cai-khoai",
    "title": "Chọn cụm từ: bông cải xanh hay khoai tây",
    "targetText": "bông cải xanh",
    "acceptedAnswers": [
      "bông cải xanh",
      "cải xanh",
      "cà rốt",
      "khoai tây"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "CHOICE_SPEAK",
    "topic": "rau củ",
    "promptImage": "/illustrations/items/bong-cai-xanh.svg",
    "modelAudio": "/audio/curated-vi/bong-cai-xanh.wav",
    "wavSha256": "42dacb9741479778aa6f9373ce76267671cbde976f4b4cdc7fdb1bb48c50fb2f",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000175",
    "slug": "curated-vi-choice-xin-vui-long",
    "title": "Chọn câu nói: xin vui lòng hay không có gì",
    "targetText": "xin vui lòng",
    "acceptedAnswers": [
      "xin vui lòng",
      "không có gì"
    ],
    "contentUnit": "SENTENCE",
    "interactionMode": "CHOICE_SPEAK",
    "topic": "chào hỏi và lễ phép",
    "promptImage": "/illustrations/items/xin-vui-long.svg",
    "modelAudio": "/audio/curated-vi/xin-vui-long.wav",
    "wavSha256": "8073b469d70bcb6e616c7bcdc866d319e0b1bde97540d58fe6395f1cf676464d",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000176",
    "slug": "curated-vi-pic-con-doi",
    "title": "Gọi tên tranh: con dơi",
    "targetText": "con dơi",
    "acceptedAnswers": [
      "con dơi",
      "dơi"
    ],
    "contentUnit": "WORD",
    "interactionMode": "PICTURE_NAMING",
    "topic": "con vật",
    "promptImage": "/illustrations/items/con-doi.svg",
    "modelAudio": "/audio/curated-vi/con-doi.wav",
    "wavSha256": "22b6e543e007f814786201fd115f59f60db8b3e5809f128ace9488f5e2d39b95",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000177",
    "slug": "curated-vi-pic-vit-troi",
    "title": "Gọi tên tranh: vịt trời",
    "targetText": "vịt trời",
    "acceptedAnswers": [
      "vịt trời",
      "con vịt trời"
    ],
    "contentUnit": "WORD",
    "interactionMode": "PICTURE_NAMING",
    "topic": "chim",
    "promptImage": "/illustrations/items/vit-troi.svg",
    "modelAudio": "/audio/curated-vi/vit-troi.wav",
    "wavSha256": "3831d5113249283a5c44e6096091c42ce4a5a6b0009f67bcaf677d7b68e57e3f",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000178",
    "slug": "curated-vi-pic-con-trung",
    "title": "Gọi tên tranh: côn trùng",
    "targetText": "côn trùng",
    "acceptedAnswers": [
      "côn trùng",
      "bọ rùa"
    ],
    "contentUnit": "WORD",
    "interactionMode": "PICTURE_NAMING",
    "topic": "côn trùng",
    "promptImage": "/illustrations/items/con-trung.svg",
    "modelAudio": "/audio/curated-vi/con-trung.wav",
    "wavSha256": "2067a54cc4ab4845f5fbb668709dbfc7288bf97e361d8fda27432edee64bebfd",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000179",
    "slug": "curated-vi-pic-dau-phu",
    "title": "Gọi tên tranh: đậu phụ",
    "targetText": "đậu phụ",
    "acceptedAnswers": [
      "đậu phụ",
      "đậu hũ"
    ],
    "contentUnit": "WORD",
    "interactionMode": "PICTURE_NAMING",
    "topic": "thức ăn",
    "promptImage": "/illustrations/items/dau-phu.svg",
    "modelAudio": "/audio/curated-vi/dau-phu.wav",
    "wavSha256": "529647de6856ccebcc308093e743d8140f24606a5f5091518e861c1633045c4e",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000180",
    "slug": "curated-vi-pic-nuoc-da",
    "title": "Gọi tên tranh: nước đá",
    "targetText": "nước đá",
    "acceptedAnswers": [
      "nước đá",
      "viên đá"
    ],
    "contentUnit": "WORD",
    "interactionMode": "PICTURE_NAMING",
    "topic": "đồ uống",
    "promptImage": "/illustrations/items/nuoc-da.svg",
    "modelAudio": "/audio/curated-vi/nuoc-da.wav",
    "wavSha256": "46e3cfb83c2e51cfaa8d8f442b18fc3286a847a99cbd118d18c7b9321e62e007",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000181",
    "slug": "curated-vi-pic-ao-dai",
    "title": "Gọi tên tranh: áo dài",
    "targetText": "áo dài",
    "acceptedAnswers": [
      "áo dài",
      "tà áo dài"
    ],
    "contentUnit": "WORD",
    "interactionMode": "PICTURE_NAMING",
    "topic": "quần áo",
    "promptImage": "/illustrations/items/ao-dai.svg",
    "modelAudio": "/audio/curated-vi/ao-dai.wav",
    "wavSha256": "32b281981ab96a336ac71f242262b9755b768da87f57e9c8bd5c3eabda5c0d5a",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000182",
    "slug": "curated-vi-pic-nha-bep",
    "title": "Gọi tên tranh: nhà bếp",
    "targetText": "nhà bếp",
    "acceptedAnswers": [
      "nhà bếp",
      "phòng bếp"
    ],
    "contentUnit": "WORD",
    "interactionMode": "PICTURE_NAMING",
    "topic": "đồ bếp",
    "promptImage": "/illustrations/items/nha-bep.svg",
    "modelAudio": "/audio/curated-vi/nha-bep.wav",
    "wavSha256": "8d1c262caf2a9594740214e7736399d83c7b9e5b4f70979b1744c372c4a09bdf",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000183",
    "slug": "curated-vi-pic-tam-giac",
    "title": "Gọi tên tranh: tam giác",
    "targetText": "tam giác",
    "acceptedAnswers": [
      "tam giác",
      "hình tam giác"
    ],
    "contentUnit": "WORD",
    "interactionMode": "PICTURE_NAMING",
    "topic": "hình khối",
    "promptImage": "/illustrations/items/tam-giac.svg",
    "modelAudio": "/audio/curated-vi/tam-giac.wav",
    "wavSha256": "7c957c8246498ed901dee50d519d78537772220176642cabc9c57c3ee3aa9839",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000184",
    "slug": "curated-vi-pic-bac-si",
    "title": "Gọi tên tranh: bác sĩ",
    "targetText": "bác sĩ",
    "acceptedAnswers": [
      "bác sĩ",
      "cô bác sĩ",
      "chú bác sĩ"
    ],
    "contentUnit": "WORD",
    "interactionMode": "PICTURE_NAMING",
    "topic": "nghề nghiệp",
    "promptImage": "/illustrations/items/bac-si.svg",
    "modelAudio": "/audio/curated-vi/bac-si.wav",
    "wavSha256": "d6a645c78de33d48c5c0d4a63dc944816682c4156bd52235a0ac11ad4a1049b7",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000185",
    "slug": "curated-vi-pic-em-be",
    "title": "Gọi tên tranh: em bé",
    "targetText": "em bé",
    "acceptedAnswers": [
      "em bé",
      "bé nhỏ"
    ],
    "contentUnit": "WORD",
    "interactionMode": "PICTURE_NAMING",
    "topic": "gia đình",
    "promptImage": "/illustrations/items/em-be.svg",
    "modelAudio": "/audio/curated-vi/em-be.wav",
    "wavSha256": "1906c6582bf165fbb23c1315f0c67ec487525e183a848c68a6b0e6452e5bc956",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000186",
    "slug": "curated-vi-pic-banh-sung-bo",
    "title": "Gọi tên tranh: bánh sừng bò",
    "targetText": "bánh sừng bò",
    "acceptedAnswers": [
      "bánh sừng bò",
      "chiếc bánh sừng bò"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "PICTURE_NAMING",
    "topic": "thức ăn",
    "promptImage": "/illustrations/items/banh-sung-bo.svg",
    "modelAudio": "/audio/curated-vi/banh-sung-bo.wav",
    "wavSha256": "379fd2e1f9a3af070ea454782237ce34837d5f1498a32b4cd27a496b1ff316bb",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  },
  {
    "id": "00000000-0000-4000-8800-000000000187",
    "slug": "curated-vi-pic-xe-cuu-thuong",
    "title": "Gọi tên tranh: xe cứu thương",
    "targetText": "xe cứu thương",
    "acceptedAnswers": [
      "xe cứu thương",
      "chiếc xe cứu thương"
    ],
    "contentUnit": "PHRASE",
    "interactionMode": "PICTURE_NAMING",
    "topic": "phương tiện",
    "promptImage": "/illustrations/items/xe-cuu-thuong.svg",
    "modelAudio": "/audio/curated-vi/xe-cuu-thuong.wav",
    "wavSha256": "6e1206decf2a7244cac6be00dec0191f95ce7742d6de38e557800e397b60822b",
    "mediaSource": "CURATED_CC0",
    "mediaLicense": "CC0-1.0"
  }
];

function isVerifiedCuratedAssetOnDisk(item: CuratedVietnameseAudioSeedItem, publicRoot = PUBLIC_ROOT): boolean {
  const imageFull = resolve(publicRoot, '.' + item.promptImage);
  const audioFull = resolve(publicRoot, '.' + item.modelAudio);
  if (!existsSync(imageFull) || !existsSync(audioFull)) return false;
  try {
    const bytes = readFileSync(audioFull);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    return sha256 === item.wavSha256;
  } catch {
    return false;
  }
}

export const CURATED_CC0_PROVENANCE_SUFFIX =
  ' [seed:curated-cc0-vad-verified; human-attestation:pending-a4]';

export function formatCuratedSeedMediaSource(rawMediaSource: string): string {
  const trimmed = rawMediaSource.trim();
  if (trimmed.includes('[seed:curated-cc0-vad-verified')) {
    return trimmed.slice(0, 300);
  }
  return `${trimmed}${CURATED_CC0_PROVENANCE_SUFFIX}`.slice(0, 300);
}

async function seedCuratedVietnameseCatalogInternal(
  db: Pick<PrismaClient, 'exercise'>,
  options: SeedCatalogOptions = {},
  preverifiedSeedIds?: ReadonlySet<string>,
): Promise<SeedCatalogReport> {
  const publicRoot = options.publicRoot ?? PUBLIC_ROOT;
  const report: SeedCatalogReport = {
    totalCandidates: 0,
    createdCount: 0,
    skippedExistingCount: 0,
    reconciledCount: 0,
    skippedMissingMediaCount: 0,
    driftedIds: [],
  };

  for (const item of CURATED_CC0_VIETNAMESE_SEEDS) {
    const verified = preverifiedSeedIds
      ? preverifiedSeedIds.has(item.id)
      : isVerifiedCuratedAssetOnDisk(item, publicRoot);
    if (!verified) {
      report.skippedMissingMediaCount += 1;
      continue;
    }
    const mode = item.interactionMode ?? 'LISTEN_REPEAT';
    const mediaMimeType = mode === 'LISTEN_REPEAT' ? 'audio/wav' : 'image/svg+xml';
    const curatedTags = item.wavSha256 ? [`wavSha256:${item.wavSha256}`] : [];
    const curatedMediaSource =
      item.mediaSource === 'CURATED_CC0'
        ? formatCuratedSeedMediaSource(item.mediaSource)
        : item.mediaSource;
    await seedExerciseEntrySafely(
      db,
      {
        id: item.id,
        slug: item.slug,
        title: item.title,
        targetText: item.targetText,
        acceptedAnswers: item.acceptedAnswers,
        contentUnit: item.contentUnit,
        interactionMode: mode,
        topic: item.topic,
        ageBands: ['4-6', '7-8'],
        tags: curatedTags,
        status: 'APPROVED',
        approvalTier: 'REVIEWED',
        mediaSource: curatedMediaSource,
        mediaMimeType,
        approved: true,
        enabled: true,
        approvedById: null,
        approvedAt: null,
        promptImage: item.promptImage,
        modelAudio: item.modelAudio,
        mediaLicense: item.mediaLicense,
      },
      {
        title: item.title,
        targetText: item.targetText,
        acceptedAnswers: item.acceptedAnswers,
        contentUnit: item.contentUnit,
        interactionMode: mode,
        topic: item.topic,
        tags: curatedTags,
        promptImage: item.promptImage,
        modelAudio: item.modelAudio,
        mediaSource: curatedMediaSource,
        mediaLicense: item.mediaLicense,
        mediaMimeType,
      },
      options,
      report,
    );
  }

  if (report.skippedMissingMediaCount > 0 && existsSync(publicRoot)) {
    console.warn(
      `[seedCuratedVietnameseCatalog] Skipped ${report.skippedMissingMediaCount}/${CURATED_CC0_VIETNAMESE_SEEDS.length} curated items missing verified WAV/SVG on disk. Run "npm run audio:sync" first.`,
    );
  }
  return report;
}

export async function seedCuratedVietnameseCatalogWithReport(
  db: Pick<PrismaClient, 'exercise'>,
  options: SeedCatalogOptions = {},
): Promise<SeedCatalogReport> {
  const publicRoot = options.publicRoot ?? PUBLIC_ROOT;
  const preverifiedSeedIds = new Set<string>();
  for (const item of CURATED_CC0_VIETNAMESE_SEEDS) {
    if (isVerifiedCuratedAssetOnDisk(item, publicRoot)) {
      preverifiedSeedIds.add(item.id);
    }
  }
  if (preverifiedSeedIds.size === 0 && !process.env.NODE_TEST_CONTEXT && !options.publicRoot) {
    console.warn(
      '[seed] Chưa tìm thấy tệp âm thanh mẫu đã xác minh trong apps/web/public/audio — hãy chạy "npm run audio:sync" trước "npm run db:seed" để mở khóa trọn kho bài tập.',
    );
  }
  return runInSeedTransaction(db as SeedDbLike, async (tx) => {
    const report = await seedCuratedVietnameseCatalogInternal(tx, options, preverifiedSeedIds);
    await emitSeedReconcileAuditIfNeeded(tx, options, report);
    return report;
  });
}

export async function seedCuratedVietnameseCatalog(
  db: Pick<PrismaClient, 'exercise'>,
  publicRootOrOptions: string | SeedCatalogOptions = PUBLIC_ROOT,
): Promise<number> {
  const options: SeedCatalogOptions =
    typeof publicRootOrOptions === 'string'
      ? { publicRoot: publicRootOrOptions }
      : publicRootOrOptions;
  const report = await seedCuratedVietnameseCatalogWithReport(db, options);
  return report.createdCount + report.reconciledCount;
}

export function parseSeedCliArgs(argv: readonly string[]): SeedCatalogOptions {
  const options: SeedCatalogOptions = {};
  for (const arg of argv) {
    if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg === '--reconcile-existing') {
      options.reconcileExisting = true;
    } else if (arg === '--include-disabled') {
      options.includeDisabled = true;
    } else {
      throw new Error(
        `Unknown seed CLI flag "${arg}". Supported flags: --dry-run, --reconcile-existing, --include-disabled`,
      );
    }
  }
  return options;
}

const isMainModule =
  Boolean(process.argv[1]) &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (isMainModule) {
  void (async () => {
    const cliOptions = parseSeedCliArgs(process.argv.slice(2));
    const db = new PrismaClient();
    try {
      const report = await seedStarterCatalog(db, cliOptions);
      if (cliOptions.dryRun || cliOptions.reconcileExisting || report.driftedIds.length > 0) {
        console.log(
          JSON.stringify({
            event: 'SEED_CATALOG_REPORT',
            dryRun: Boolean(cliOptions.dryRun),
            reconcileExisting: Boolean(cliOptions.reconcileExisting),
            ...report,
          }),
        );
      }
    } finally {
      await db.$disconnect();
    }
  })().catch((err) => {
    const code =
      err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string'
        ? (err as { code: string }).code
        : 'SEED_FAILED';
    const message = err instanceof Error ? err.message.slice(0, 200) : 'SEED_FAILED';
    console.error(`SEED_CATALOG_ERROR code=${code} message=${message}`);
    process.exit(1);
  });
}
