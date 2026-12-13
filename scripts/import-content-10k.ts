import 'dotenv/config';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { buildContentLibrary10k, type ContentLibraryGeneratedItem } from './generate-content-library-10k.ts';
import { validateContentItem } from '../packages/contracts/src/vietnamese.ts';

function slugToDeterministicUuid(slug: string): string {
  const hex = createHash('sha256').update(`speakup-exercise:${slug}`).digest('hex');
  // Prefix with 10000000 so base seed 00000000-0000-4000-8000-000000000001 always sorts first by id
  const p2 = hex.slice(8, 12);
  const p3 = '4' + hex.slice(13, 16);
  const p4 = '8' + hex.slice(17, 20);
  const p5 = hex.slice(20, 32);
  return `10000000-${p2}-${p3}-${p4}-${p5}`;
}

export async function importContentLibrary10k(options: { dryRun?: boolean; pack?: string } = {}) {
  const startedAt = new Date().toISOString();
  const t0 = performance.now();
  const lib = buildContentLibrary10k();
  const filteredItems = options.pack
    ? lib.items.filter(item => item.contentPackId === options.pack)
    : lib.items;

  let validatorErrors = 0;
  for (const item of filteredItems) {
    const check = validateContentItem(item);
    if (!check.valid) validatorErrors += 1;
  }
  assert.equal(validatorErrors, 0, 'All items must pass deterministic validator before import');

  if (options.dryRun) {
    return {
      status: 'DRY_RUN_PASS',
      startedAt,
      finishedAt: new Date().toISOString(),
      candidateCount: filteredItems.length,
      validatorErrors,
      manifestSha256: lib.manifestSha256,
    };
  }

  const db = new PrismaClient();
  try {
    const mapRow = (item: ContentLibraryGeneratedItem) => {
      const isHumanApproved = item.approvalTier === 'REVIEWED' || item.approvalTier === 'SAMPLED';
      return {
        id: slugToDeterministicUuid(item.slug),
        slug: item.slug,
        title: item.title,
        targetText: item.targetText,
        acceptedAnswers: item.acceptedAnswers,
        contentUnit: item.contentUnit,
        interactionMode: item.interactionMode,
        version: item.version,
        maxAttempts: 3,
        modelAudio: item.modelAudio,
        promptImage: item.promptImage ?? item.illustrationRef ?? null,
        status: isHumanApproved ? 'APPROVED' : 'VALIDATED',
        approvalTier: item.approvalTier,
        approved: isHumanApproved,
        enabled: isHumanApproved,
        sampleBatchId: item.batchId,
        ageBands: item.ageBands,
        topic: item.topic,
        tags: item.tags,
        syllableCount: item.syllableCount,
        tones: item.tones,
        initials: item.initials,
        rhymes: item.rhymes,
        difficulty: item.difficulty,
        illustrationRef: item.illustrationRef,
        contentPackId: item.contentPackId,
        mediaLicense: item.licenseId,
        mediaSource: item.source,
        mediaMimeType: item.interactionMode === 'PICTURE_NAMING' ? 'image/svg+xml' : 'audio/ogg',
      };
    };

    for (let idx = 0; idx < lib.batches.length; idx++) {
      const batch = lib.batches[idx];
      await db.contentSampleBatch.upsert({
        where: { batchKey: batch.batchId },
        create: {
          batchKey: batch.batchId,
          batchIndex: idx + 1,
          totalInBatch: batch.totalInBatch,
          sampleSize: batch.sampleSize,
          sampledSlugs: batch.sampledSlugs,
          status: batch.status,
          errorCount: 0,
        },
        update: {
          totalInBatch: batch.totalInBatch,
          sampleSize: batch.sampleSize,
          sampledSlugs: batch.sampledSlugs,
        },
      });
    }

    const batchSize = 500;
    let firstPassInserted = 0;
    for (let i = 0; i < filteredItems.length; i += batchSize) {
      const slice = filteredItems.slice(i, i + batchSize).map(mapRow);
      const res = await db.exercise.createMany({ data: slice, skipDuplicates: true });
      firstPassInserted += res.count;
    }

    // Second pass to prove idempotency (skipDuplicates must insert 0 duplicates)
    let secondPassInserted = 0;
    for (let i = 0; i < filteredItems.length; i += batchSize) {
      const slice = filteredItems.slice(i, i + batchSize).map(mapRow);
      const res = await db.exercise.createMany({ data: slice, skipDuplicates: true });
      secondPassInserted += res.count;
    }
    assert.equal(secondPassInserted, 0, 'Idempotent second pass must insert 0 duplicate rows');

    const [reviewedCount, sampledCount, totalApproved] = await Promise.all([
      db.exercise.count({ where: { slug: { not: null }, approvalTier: 'REVIEWED', approved: true, enabled: true } }),
      db.exercise.count({ where: { slug: { not: null }, approvalTier: 'SAMPLED', approved: true, enabled: true } }),
      db.exercise.count({ where: { approved: true, enabled: true } }),
    ]);

    const durationMs = Math.round(performance.now() - t0);
    const report = {
      status: 'PASS',
      evidenceKind: 'integration-db-import',
      startedAt,
      finishedAt: new Date().toISOString(),
      durationMs,
      manifestSha256: lib.manifestSha256,
      validatorErrors,
      firstPassInserted,
      secondPassInserted,
      idempotentVerified: secondPassInserted === 0,
      countsInDb: {
        reviewedPackItems: reviewedCount,
        sampledPackItems: sampledCount,
        totalApprovedEnabled: totalApproved,
      },
      limits: [
        'Content library generated and validated deterministically; TTS audio manifest recorded in docs/evidence/tts-manifest-v1.jsonl',
        'Not child-data benchmark evidence',
      ],
    };

    const outPath = resolve('docs/evidence/content-10k-import.json');
    await mkdir(dirname(outPath), { recursive: true });
    await writeFile(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
    return report;
  } finally {
    await db.$disconnect();
  }
}

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const packIdx = args.indexOf('--pack');
const pack = packIdx >= 0 ? args[packIdx + 1] : undefined;

if (import.meta.url.endsWith('import-content-10k.ts')) {
  const result = await importContentLibrary10k({ dryRun, pack });
  console.log(`Content library 10k import ${result.status}:`, JSON.stringify(result));
}
