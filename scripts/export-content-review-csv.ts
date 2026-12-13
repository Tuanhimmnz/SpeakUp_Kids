import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { buildContentLibrary10k, type ContentLibraryGeneratedItem } from './generate-content-library-10k.ts';

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCsvContent(items: ContentLibraryGeneratedItem[]): string {
  const header = [
    'slug',
    'topic',
    'contentUnit',
    'interactionMode',
    'ageBand',
    'title',
    'targetText',
    'acceptedAnswers',
    'promptImage',
    'batchId',
    'approvalTier',
    'reviewerDecision',
    'reviewerNotes',
  ];
  const rows = [header.join(',')];
  for (const item of items) {
    rows.push(
      [
        item.slug,
        item.topic,
        item.contentUnit,
        item.interactionMode,
        item.ageBands.join('|'),
        item.title,
        item.targetText,
        item.acceptedAnswers.join('|'),
        item.promptImage ?? '',
        item.batchId,
        item.approvalTier,
        '',
        '',
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }
  // Prepend UTF-8 BOM so Excel opens Vietnamese diacritics cleanly
  return '\uFEFF' + rows.join('\r\n') + '\r\n';
}

async function main() {
  const lib = buildContentLibrary10k();
  const outDir = resolve('.cache');
  await mkdir(outDir, { recursive: true });

  const core1000 = lib.items.slice(0, 1000);
  const bySlug = new Map(lib.items.map(item => [item.slug, item]));
  const sampled900: ContentLibraryGeneratedItem[] = [];
  for (const batch of lib.batches) {
    for (const slug of batch.sampledSlugs) {
      const found = bySlug.get(slug);
      if (found) sampled900.push(found);
    }
  }

  const corePath = resolve(outDir, 'content-review-core-1000.csv');
  const samplesPath = resolve(outDir, 'content-review-samples-900.csv');

  await writeFile(corePath, toCsvContent(core1000), 'utf8');
  await writeFile(samplesPath, toCsvContent(sampled900), 'utf8');

  console.log(
    JSON.stringify({
      status: 'OK',
      corePriorityCount: core1000.length,
      coreCsvPath: '.cache/content-review-core-1000.csv',
      sampledCount: sampled900.length,
      samplesCsvPath: '.cache/content-review-samples-900.csv',
    }),
  );
}

await main();
