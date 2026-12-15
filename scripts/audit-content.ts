import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  CANONICAL_PHONEME_GROUPS_10,
  CURRICULUM_STAGES,
  analyzeVietnameseSyllable,
  analyzeVietnameseText,
  curriculumSlugToUuid,
  detectPhonologicalPairGroup,
  inferCurriculumStage,
  type VietnameseTone,
} from '../packages/contracts/src/index.ts';
import { CURATED_CC0_VIETNAMESE_SEEDS } from '../apps/api/src/seed.ts';

const WORKSPACE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_PUBLIC_ROOT = resolve(WORKSPACE_ROOT, 'apps/web/public');
const DEFAULT_OUTPUT_PATH = resolve(WORKSPACE_ROOT, 'docs/data/content-audit.json');

const CURRICULUM_MANIFEST_PATHS = [
  'docs/curriculum/v30-5stage-manifest.json',
  'docs/curriculum/ln-minimal-pairs-v1.json',
  'docs/curriculum/v37-diverse-curriculum.json',
  'docs/curriculum/v39-expanded-curriculum.json',
  'docs/curriculum/v40-mega-curriculum.json',
] as const;

const VALID_PHONOLOGICAL_GROUPS = new Set<string>([...CANONICAL_PHONEME_GROUPS_10, 'other']);
const VALID_CURRICULUM_STAGES = new Set<string>(CURRICULUM_STAGES);

export interface WavHeaderAndSignalResult {
  valid: boolean;
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  durationSeconds: number;
  rms: number;
  errorCode?: string;
}

export interface NorthernSyllableUnit {
  valid: boolean;
  syllable: string;
  initial: string;
  northernInitialPhoneme: string;
  rime: string;
  tone: VietnameseTone;
}

export interface ApprovedAuditInputItem {
  id: string;
  slug: string | null;
  source: string;
  targetText: string;
  interactionMode: 'LISTEN_REPEAT' | 'PICTURE_NAMING' | 'CHOICE_SPEAK';
  contentUnit: 'WORD' | 'PHRASE' | 'SENTENCE';
  curriculumStage: string;
  phonologicalGroup: string;
  modelAudio: string | null;
  modelAudioSouth: string | null;
  promptImage: string | null;
  expectedWavSha256?: string | null;
}

export interface ContentAuditIssue {
  id: string;
  slug: string | null;
  source: string;
  code: string;
  detail: string;
}

export interface ContentAuditReport {
  generatedAt: string;
  totalApproved: number;
  validCount: number;
  invalidCount: number;
  audioVerifiedCount: number;
  byGroup: Record<string, number>;
  byStage: Record<string, number>;
  issues: ContentAuditIssue[];
}

const NORTHERN_INITIAL_PHONEME_MAP: Readonly<Record<string, string>> = {
  '': 'ʔ',
  b: 'ɓ',
  c: 'k',
  k: 'k',
  qu: 'kw',
  ch: 'tɕ',
  tr: 'tɕ',
  d: 'z',
  gi: 'z',
  r: 'z',
  đ: 'ɗ',
  g: 'ɣ',
  gh: 'ɣ',
  h: 'h',
  kh: 'x',
  l: 'l',
  m: 'm',
  n: 'n',
  nh: 'ɲ',
  ng: 'ŋ',
  ngh: 'ŋ',
  p: 'p',
  ph: 'f',
  s: 's',
  x: 's',
  t: 't',
  th: 'tʰ',
  v: 'v',
};

/**
 * Decomposes a single NFC Vietnamese syllable into Northern Vietnamese `(initial, rime, tone)`.
 */
export function decomposeNorthernVietnameseSyllable(rawSyllable: string): NorthernSyllableUnit {
  if (typeof rawSyllable !== 'string' || rawSyllable !== rawSyllable.normalize('NFC')) {
    return {
      valid: false,
      syllable: String(rawSyllable ?? ''),
      initial: '',
      northernInitialPhoneme: '',
      rime: '',
      tone: 'ngang',
    };
  }
  const analyzed = analyzeVietnameseSyllable(rawSyllable);
  const northernInitialPhoneme = NORTHERN_INITIAL_PHONEME_MAP[analyzed.initial];
  if (!analyzed.valid || !northernInitialPhoneme || !analyzed.rhyme) {
    return {
      valid: false,
      syllable: analyzed.normalized,
      initial: analyzed.initial,
      northernInitialPhoneme: northernInitialPhoneme ?? '',
      rime: analyzed.rhyme,
      tone: analyzed.tone,
    };
  }
  return {
    valid: true,
    syllable: analyzed.normalized,
    initial: analyzed.initial,
    northernInitialPhoneme,
    rime: analyzed.rhyme,
    tone: analyzed.tone,
  };
}

/**
 * Parses a RIFF/WAVE PCM buffer and verifies:
 * - PCM format (audioFormat === 1)
 * - 16000 Hz sample rate
 * - 1 channel (mono)
 * - 16-bit signed integer samples
 * - duration > 0.15s
 * - non-silent (RMS > 0.002)
 */
export function parseAndVerifyWavBuffer(
  buffer: Buffer,
  options: { allowedSampleRates?: readonly number[] } = {},
): WavHeaderAndSignalResult {
  const allowedSampleRates = options.allowedSampleRates ?? [16000];
  if (!Buffer.isBuffer(buffer) || buffer.length < 44) {
    return {
      valid: false,
      sampleRate: 0,
      channels: 0,
      bitsPerSample: 0,
      durationSeconds: 0,
      rms: 0,
      errorCode: 'WAV_TOO_SMALL',
    };
  }
  if (
    buffer.subarray(0, 4).toString('ascii') !== 'RIFF' ||
    buffer.subarray(8, 12).toString('ascii') !== 'WAVE'
  ) {
    return {
      valid: false,
      sampleRate: 0,
      channels: 0,
      bitsPerSample: 0,
      durationSeconds: 0,
      rms: 0,
      errorCode: 'INVALID_RIFF_WAVE_HEADER',
    };
  }

  const riffSize = buffer.readUInt32LE(4);
  const containerEnd = 8 + riffSize === buffer.length - 4 ? buffer.length : 8 + riffSize;
  if (
    riffSize < 32 ||
    !Number.isSafeInteger(containerEnd) ||
    containerEnd > buffer.length ||
    buffer.length - containerEnd > 64
  ) {
    return {
      valid: false,
      sampleRate: 0,
      channels: 0,
      bitsPerSample: 0,
      durationSeconds: 0,
      rms: 0,
      errorCode: 'INVALID_RIFF_CONTAINER_SIZE',
    };
  }

  let offset = 12;
  let hasFmt = false;
  let audioFormat = 0;
  let channels = 0;
  let sampleRate = 0;
  let byteRate = 0;
  let blockAlign = 0;
  let bitsPerSample = 0;
  let pcmData: Buffer | null = null;
  let trailingAfterData = 0;

  while (offset < containerEnd) {
    if (offset + 8 > containerEnd) {
      return {
        valid: false,
        sampleRate,
        channels,
        bitsPerSample,
        durationSeconds: 0,
        rms: 0,
        errorCode: 'TRUNCATED_WAV_CHUNK',
      };
    }
    const chunkId = buffer.subarray(offset, offset + 4).toString('ascii');
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const chunkStart = offset + 8;
    const chunkEnd = chunkStart + chunkSize;
    if (!Number.isSafeInteger(chunkEnd) || chunkEnd > containerEnd) {
      return {
        valid: false,
        sampleRate,
        channels,
        bitsPerSample,
        durationSeconds: 0,
        rms: 0,
        errorCode: 'TRUNCATED_WAV_CHUNK',
      };
    }
    if (chunkId === 'fmt ') {
      if (hasFmt) {
        return {
          valid: false,
          sampleRate,
          channels,
          bitsPerSample,
          durationSeconds: 0,
          rms: 0,
          errorCode: 'DUPLICATE_FMT_CHUNK',
        };
      }
      if (chunkSize !== 16 && chunkSize !== 18 && chunkSize !== 40) {
        return {
          valid: false,
          sampleRate: 0,
          channels: 0,
          bitsPerSample: 0,
          durationSeconds: 0,
          rms: 0,
          errorCode: 'INVALID_FMT_CHUNK',
        };
      }
      audioFormat = buffer.readUInt16LE(chunkStart);
      channels = buffer.readUInt16LE(chunkStart + 2);
      sampleRate = buffer.readUInt32LE(chunkStart + 4);
      byteRate = buffer.readUInt32LE(chunkStart + 8);
      blockAlign = buffer.readUInt16LE(chunkStart + 12);
      bitsPerSample = buffer.readUInt16LE(chunkStart + 14);
      hasFmt = true;
    } else if (chunkId === 'data') {
      if (!hasFmt) {
        return {
          valid: false,
          sampleRate,
          channels,
          bitsPerSample,
          durationSeconds: 0,
          rms: 0,
          errorCode: 'DATA_BEFORE_FMT_CHUNK',
        };
      }
      if (pcmData !== null) {
        return {
          valid: false,
          sampleRate,
          channels,
          bitsPerSample,
          durationSeconds: 0,
          rms: 0,
          errorCode: 'DUPLICATE_DATA_CHUNK',
        };
      }
      if (chunkSize <= 0) {
        return {
          valid: false,
          sampleRate,
          channels,
          bitsPerSample,
          durationSeconds: 0,
          rms: 0,
          errorCode: 'EMPTY_PCM_DATA',
        };
      }
      pcmData = buffer.subarray(chunkStart, chunkEnd);
    } else if (pcmData !== null) {
      trailingAfterData += 8 + chunkSize + (chunkSize & 1);
      if (trailingAfterData > 65_536) {
        return {
          valid: false,
          sampleRate,
          channels,
          bitsPerSample,
          durationSeconds: 0,
          rms: 0,
          errorCode: 'EXCESSIVE_TRAILING_CHUNKS',
        };
      }
    }
    const pad = chunkSize & 1;
    offset = chunkEnd < containerEnd ? chunkEnd + pad : chunkEnd;
  }

  if (!hasFmt) {
    return {
      valid: false,
      sampleRate: 0,
      channels: 0,
      bitsPerSample: 0,
      durationSeconds: 0,
      rms: 0,
      errorCode: 'INVALID_FMT_CHUNK',
    };
  }
  if (!pcmData) {
    return {
      valid: false,
      sampleRate,
      channels,
      bitsPerSample,
      durationSeconds: 0,
      rms: 0,
      errorCode: 'MISSING_DATA_CHUNK',
    };
  }
  if (audioFormat !== 1) {
    return {
      valid: false,
      sampleRate,
      channels,
      bitsPerSample,
      durationSeconds: 0,
      rms: 0,
      errorCode: `NON_PCM_FORMAT_${audioFormat}`,
    };
  }
  if (!allowedSampleRates.includes(sampleRate)) {
    return {
      valid: false,
      sampleRate,
      channels,
      bitsPerSample,
      durationSeconds: 0,
      rms: 0,
      errorCode: `INVALID_SAMPLE_RATE_${sampleRate}`,
    };
  }
  if (channels !== 1) {
    return {
      valid: false,
      sampleRate,
      channels,
      bitsPerSample,
      durationSeconds: 0,
      rms: 0,
      errorCode: `INVALID_CHANNELS_${channels}`,
    };
  }
  if (bitsPerSample !== 16) {
    return {
      valid: false,
      sampleRate,
      channels,
      bitsPerSample,
      durationSeconds: 0,
      rms: 0,
      errorCode: `INVALID_BIT_DEPTH_${bitsPerSample}`,
    };
  }
  if (blockAlign !== 2 || byteRate !== sampleRate * 2) {
    return {
      valid: false,
      sampleRate,
      channels,
      bitsPerSample,
      durationSeconds: 0,
      rms: 0,
      errorCode: 'INVALID_WAV_BYTE_RATE_OR_ALIGN',
    };
  }
  if (pcmData.length < blockAlign || pcmData.length % blockAlign !== 0) {
    return {
      valid: false,
      sampleRate,
      channels,
      bitsPerSample,
      durationSeconds: 0,
      rms: 0,
      errorCode: 'UNALIGNED_PCM_DATA',
    };
  }

  const sampleCount = pcmData.length / 2;
  if (sampleCount === 0) {
    return {
      valid: false,
      sampleRate,
      channels,
      bitsPerSample,
      durationSeconds: 0,
      rms: 0,
      errorCode: 'EMPTY_PCM_DATA',
    };
  }

  const durationSeconds = sampleCount / sampleRate;
  let sumSquares = 0;
  for (let i = 0; i < sampleCount; i += 1) {
    const sample = pcmData.readInt16LE(i * 2) / 32768;
    sumSquares += sample * sample;
  }
  const rms = Math.sqrt(sumSquares / sampleCount);

  if (durationSeconds <= 0.15) {
    return {
      valid: false,
      sampleRate,
      channels,
      bitsPerSample,
      durationSeconds,
      rms,
      errorCode: `DURATION_TOO_SHORT_${durationSeconds.toFixed(3)}S`,
    };
  }
  if (rms <= 0.002) {
    return {
      valid: false,
      sampleRate,
      channels,
      bitsPerSample,
      durationSeconds,
      rms,
      errorCode: `SILENT_WAV_RMS_${rms.toFixed(5)}`,
    };
  }

  return {
    valid: true,
    sampleRate,
    channels,
    bitsPerSample,
    durationSeconds,
    rms,
  };
}

function resolveUnderPublicRoot(publicRoot: string, assetPath: string): string | null {
  if (
    typeof assetPath !== 'string' ||
    !assetPath.startsWith('/') ||
    assetPath.includes('..') ||
    assetPath.includes('\\')
  ) {
    return null;
  }
  const rootResolved = resolve(publicRoot);
  const fullPath = resolve(rootResolved, '.' + assetPath);
  if (!fullPath.startsWith(rootResolved + sep)) {
    return null;
  }
  return fullPath;
}

export function loadApprovedCurriculumItems(workspaceRoot = WORKSPACE_ROOT): ApprovedAuditInputItem[] {
  const items: ApprovedAuditInputItem[] = [];

  // 1. Base approved seed exercise in apps/api/src/seed.ts
  items.push({
    id: '00000000-0000-4000-8000-000000000001',
    slug: null,
    source: 'apps/api/src/seed.ts#base',
    targetText: 'con mèo',
    interactionMode: 'PICTURE_NAMING',
    contentUnit: 'WORD',
    curriculumStage: inferCurriculumStage({ contentUnit: 'WORD', targetText: 'con mèo' }),
    phonologicalGroup: detectPhonologicalPairGroup('con mèo'),
    modelAudio: null,
    modelAudioSouth: null,
    promptImage: '/cat.svg',
  });

  // 2. CURATED_CC0_VIETNAMESE_SEEDS in apps/api/src/seed.ts
  for (const seed of CURATED_CC0_VIETNAMESE_SEEDS) {
    items.push({
      id: seed.id,
      slug: seed.slug,
      source: 'apps/api/src/seed.ts#CURATED_CC0_VIETNAMESE_SEEDS',
      targetText: seed.targetText,
      interactionMode: seed.interactionMode ?? 'LISTEN_REPEAT',
      contentUnit: seed.contentUnit,
      curriculumStage: inferCurriculumStage({
        contentUnit: seed.contentUnit,
        targetText: seed.targetText,
      }),
      phonologicalGroup: detectPhonologicalPairGroup(seed.targetText),
      modelAudio: seed.modelAudio,
      modelAudioSouth: null,
      promptImage: seed.promptImage,
      expectedWavSha256: seed.wavSha256,
    });
  }

  // 3. Approved 5-stage curriculum manifests in docs/curriculum/*.json
  for (const relManifest of CURRICULUM_MANIFEST_PATHS) {
    const absManifest = resolve(workspaceRoot, relManifest);
    if (!existsSync(absManifest)) {
      continue;
    }
    const rawDoc = JSON.parse(readFileSync(absManifest, 'utf8')) as {
      items?: Array<{
        id?: string;
        slug: string;
        targetText: string;
        interactionMode?: 'LISTEN_REPEAT' | 'PICTURE_NAMING' | 'CHOICE_SPEAK';
        contentUnit: 'WORD' | 'PHRASE' | 'SENTENCE';
        curriculumStage: string;
        phonologicalPair: string;
        modelAudio?: string | null;
        southernModelAudio?: string | null;
        modelAudioSouth?: string | null;
        promptImage?: string | null;
      }>;
    };
    for (const entry of rawDoc.items ?? []) {
      items.push({
        id: entry.id ?? curriculumSlugToUuid(entry.slug),
        slug: entry.slug,
        source: relManifest,
        targetText: entry.targetText,
        interactionMode: entry.interactionMode ?? 'LISTEN_REPEAT',
        contentUnit: entry.contentUnit,
        curriculumStage: entry.curriculumStage,
        phonologicalGroup: entry.phonologicalPair,
        modelAudio: entry.modelAudio ?? null,
        modelAudioSouth: entry.southernModelAudio ?? entry.modelAudioSouth ?? null,
        promptImage: entry.promptImage ?? null,
        expectedWavSha256: (entry as { wavSha256?: string }).wavSha256 ?? null,
      });
    }
  }

  return items;
}

export function auditApprovedCurriculum(
  items: readonly ApprovedAuditInputItem[],
  options: { publicRoot?: string; now?: Date } = {},
): ContentAuditReport {
  const publicRoot = options.publicRoot ?? DEFAULT_PUBLIC_ROOT;
  const now = options.now ?? new Date();

  const byGroup: Record<string, number> = {};
  for (const g of [...CANONICAL_PHONEME_GROUPS_10, 'other']) {
    byGroup[g] = 0;
  }
  const byStage: Record<string, number> = {};
  for (const st of CURRICULUM_STAGES) {
    byStage[st] = 0;
  }

  const seenIds = new Set<string>();
  const seenSlugs = new Set<string>();
  const issues: ContentAuditIssue[] = [];
  const invalidItemIndexes = new Set<number>();
  let audioVerifiedCount = 0;

  const recordIssue = (idx: number, item: ApprovedAuditInputItem, code: string, detail: string) => {
    invalidItemIndexes.add(idx);
    issues.push({
      id: item.id,
      slug: item.slug,
      source: item.source,
      code,
      detail,
    });
  };

  const verifyWavField = (
    idx: number,
    item: ApprovedAuditInputItem,
    fieldName: 'modelAudio' | 'modelAudioSouth',
    assetPath: string,
  ): boolean => {
    const fullPath = resolveUnderPublicRoot(publicRoot, assetPath);
    if (!fullPath || !existsSync(fullPath)) {
      recordIssue(idx, item, 'MISSING_AUDIO_FILE', `${fieldName} not found: ${assetPath}`);
      return false;
    }
    const rawBytes = readFileSync(fullPath);
    const isUpstreamWikimediaCc0 = assetPath.startsWith('/audio/curated-vi/');
    const wavCheck = parseAndVerifyWavBuffer(rawBytes, {
      allowedSampleRates: isUpstreamWikimediaCc0 ? [16000, 44100, 48000] : [16000],
    });
    if (!wavCheck.valid) {
      recordIssue(
        idx,
        item,
        wavCheck.errorCode ?? 'INVALID_WAV_AUDIO',
        `${fieldName} (${assetPath}) failed WAV verification`,
      );
      return false;
    }
    if (fieldName === 'modelAudio' && item.expectedWavSha256) {
      const actualSha256 = createHash('sha256').update(rawBytes).digest('hex');
      if (actualSha256 !== item.expectedWavSha256) {
        recordIssue(
          idx,
          item,
          'WAV_SHA256_MISMATCH',
          `${fieldName} (${assetPath}) SHA-256 mismatch`,
        );
        return false;
      }
    }
    return true;
  };

  for (let idx = 0; idx < items.length; idx += 1) {
    const item = items[idx]!;

    // 4a. Duplicate ID / slug checks
    if (!item.id || seenIds.has(item.id)) {
      recordIssue(idx, item, 'DUPLICATE_ID', `Duplicate or empty exercise id: ${item.id}`);
    } else {
      seenIds.add(item.id);
    }

    if (item.slug !== null) {
      if (!item.slug.trim() || seenSlugs.has(item.slug)) {
        recordIssue(idx, item, 'DUPLICATE_SLUG', `Duplicate or empty exercise slug: ${item.slug}`);
      } else {
        seenSlugs.add(item.slug);
      }
    }

    // 4b. Stage & phonological group classification checks
    if (!VALID_CURRICULUM_STAGES.has(item.curriculumStage)) {
      recordIssue(
        idx,
        item,
        'INVALID_STAGE',
        `Unsupported curriculumStage "${item.curriculumStage}"`,
      );
    } else {
      byStage[item.curriculumStage] = (byStage[item.curriculumStage] ?? 0) + 1;
    }

    if (!VALID_PHONOLOGICAL_GROUPS.has(item.phonologicalGroup)) {
      recordIssue(
        idx,
        item,
        'INVALID_PHONOLOGICAL_GROUP',
        `Unsupported phonologicalGroup "${item.phonologicalGroup}"`,
      );
    } else {
      byGroup[item.phonologicalGroup] = (byGroup[item.phonologicalGroup] ?? 0) + 1;
    }

    // 3. targetText NFC normalization & Northern Vietnamese (initial, rime, tone) decomposition
    if (
      typeof item.targetText !== 'string' ||
      item.targetText.length === 0 ||
      item.targetText !== item.targetText.normalize('NFC') ||
      item.targetText !== item.targetText.trim() ||
      /\s{2,}/.test(item.targetText)
    ) {
      recordIssue(
        idx,
        item,
        'TARGET_TEXT_NOT_NFC',
        `targetText "${item.targetText}" is not clean NFC-normalized text`,
      );
    } else {
      const textAnalysis = analyzeVietnameseText(item.targetText);
      const tokens = item.targetText.toLocaleLowerCase('vi-VN').split(' ');
      const northernUnits = tokens.map(tok => decomposeNorthernVietnameseSyllable(tok));
      if (!textAnalysis.valid || northernUnits.some(u => !u.valid)) {
        recordIssue(
          idx,
          item,
          'INVALID_VIETNAMESE_SYLLABLE',
          `targetText "${item.targetText}" failed Northern Vietnamese (initial, rime, tone) decomposition`,
        );
      }
    }

    // 1. Audio WAV verification (modelAudio & modelAudioSouth)
    if (item.interactionMode === 'LISTEN_REPEAT' && !item.modelAudio) {
      recordIssue(idx, item, 'MISSING_REQUIRED_MODEL_AUDIO', 'LISTEN_REPEAT requires modelAudio');
    }

    let primaryAudioOk = false;
    if (item.modelAudio) {
      primaryAudioOk = verifyWavField(idx, item, 'modelAudio', item.modelAudio);
    }
    let southAudioOk = true;
    if (item.modelAudioSouth) {
      southAudioOk = verifyWavField(idx, item, 'modelAudioSouth', item.modelAudioSouth);
    }
    if (item.modelAudio && primaryAudioOk && southAudioOk) {
      audioVerifiedCount += 1;
    }

    // 2. Illustration verification (promptImage)
    if (
      (item.interactionMode === 'PICTURE_NAMING' || item.interactionMode === 'CHOICE_SPEAK') &&
      !item.promptImage
    ) {
      recordIssue(
        idx,
        item,
        'MISSING_REQUIRED_PROMPT_IMAGE',
        `${item.interactionMode} requires promptImage`,
      );
    }
    if (item.promptImage) {
      const imgFull = resolveUnderPublicRoot(publicRoot, item.promptImage);
      if (!imgFull || !existsSync(imgFull)) {
        recordIssue(
          idx,
          item,
          'MISSING_ILLUSTRATION_FILE',
          `promptImage not found on disk: ${item.promptImage}`,
        );
      }
    }
  }

  const invalidCount = invalidItemIndexes.size;
  const validCount = items.length - invalidCount;

  return {
    generatedAt: now.toISOString(),
    totalApproved: items.length,
    validCount,
    invalidCount,
    audioVerifiedCount,
    byGroup,
    byStage,
    issues,
  };
}

export function runContentAuditCli(options?: {
  strict?: boolean;
  workspaceRoot?: string;
  publicRoot?: string;
  outputPath?: string;
}): ContentAuditReport {
  const workspaceRoot = options?.workspaceRoot ?? WORKSPACE_ROOT;
  const publicRoot = options?.publicRoot ?? resolve(workspaceRoot, 'apps/web/public');
  const outputPath = options?.outputPath ?? DEFAULT_OUTPUT_PATH;

  const items = loadApprovedCurriculumItems(workspaceRoot);
  const report = auditApprovedCurriculum(items, { publicRoot });

  mkdirSync(dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, JSON.stringify(report, null, 2) + '\n', 'utf8');

  return report;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const strict = process.argv.includes('--strict');
  const report = runContentAuditCli({ strict });
  console.log(
    `[content:audit] totalApproved=${report.totalApproved} validCount=${report.validCount} invalidCount=${report.invalidCount} audioVerifiedCount=${report.audioVerifiedCount} issues=${report.issues.length}`,
  );
  if (strict && report.invalidCount > 0) {
    process.exitCode = 1;
  }
}
