import { createHash, randomUUID } from 'node:crypto';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { dirname, posix, resolve, sep } from 'node:path';
import {
  ContrastSpeechResponse,
  MAX_AUDIO_BYTES,
  PronunciationScoreResponse,
  SyllableScoreSchema,
  VoiceSampleCreateInput,
  VoiceSampleExportManifestResponse,
  VoiceSampleListResponse,
  VoiceSampleManifestEntry,
  VoiceSampleResponse,
  analyzeVietnameseSyllable,
  analyzeVietnameseText,
  normalizeVietnameseText,
  type AgeBandType,
  type LearnerProfileType,
  type PronunciationCandidateScoreType,
  type PronunciationScoreResponseType,
  type PronunciationVerdictType,
  type SyllableScoreType,
  type VoiceSampleCreateInputType,
  type VoiceSampleExportManifestResponseType,
  type VoiceSampleListResponseType,
  type VoiceSampleManifestEntryType,
  type VoiceSampleResponseType,
  type VoiceSampleSplitType,
} from '@speakup/contracts';
import { ApiError } from './errors.js';
import {
  callSpeechWithOptionalContrast,
  deriveAnyFastPartialContrastFoil,
  derivePhonologicalMinimalFoil10Group,
  fuseHybridLnVerdict,
  shuffleCandidatesBlind,
} from './ln-contrast-fusion.js';

// ============================================================================
// 1. RIFF 16 kHz Mono 16-bit PCM WAV Verification
// ============================================================================

export interface VerifiedWav16kMono {
  readonly sampleRate: number;
  readonly channels: number;
  readonly bitsPerSample: number;
  readonly frameCount: number;
  readonly durationSeconds: number;
  readonly rms: number;
  readonly byteSize: number;
}

export function tryInspectWavDurationSeconds(bytes: Buffer): number | null {
  if (bytes.length < 44) return null;
  if (bytes.subarray(0, 4).toString('ascii') !== 'RIFF') return null;
  if (bytes.subarray(8, 12).toString('ascii') !== 'WAVE') return null;
  let offset = 12;
  let byteRate = 0;
  let dataSize: number | null = null;
  while (offset + 8 <= bytes.length) {
    const chunkId = bytes.subarray(offset, offset + 4).toString('ascii');
    const chunkSize = bytes.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;
    if (chunkId === 'fmt ' && chunkSize >= 16 && bodyStart + 16 <= bytes.length) {
      byteRate = bytes.readUInt32LE(bodyStart + 8);
    } else if (chunkId === 'data') {
      dataSize = Math.min(chunkSize, Math.max(0, bytes.length - bodyStart));
      break;
    }
    offset = bodyStart + chunkSize + (chunkSize % 2);
  }
  if (byteRate > 0 && dataSize !== null && dataSize > 0) {
    return dataSize / byteRate;
  }
  return null;
}

export function validateVoiceSampleWav16kMono(bytes: Buffer): VerifiedWav16kMono {
  if (!bytes || bytes.length === 0) {
    throw new ApiError('INVALID_AUDIO', 400, 'EMPTY_AUDIO', 'EMPTY_AUDIO');
  }
  if (bytes.length > MAX_AUDIO_BYTES) {
    throw new ApiError('PAYLOAD_TOO_LARGE', 413);
  }
  if (
    bytes.length < 44 ||
    bytes.subarray(0, 4).toString('ascii') !== 'RIFF' ||
    bytes.subarray(8, 12).toString('ascii') !== 'WAVE'
  ) {
    throw new ApiError('INVALID_AUDIO', 422, 'NOT_RIFF_WAVE', 'NOT_RIFF_WAVE');
  }

  let offset = 12;
  let audioFormat = 0;
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let hasFmt = false;
  let dataStart = -1;
  let dataSize = 0;

  while (offset + 8 <= bytes.length) {
    const chunkId = bytes.subarray(offset, offset + 4).toString('ascii');
    const chunkSize = bytes.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;
    if (chunkId === 'fmt ') {
      if (chunkSize < 16 || bodyStart + 16 > bytes.length) {
        throw new ApiError('INVALID_AUDIO', 422, 'TRUNCATED_FMT_CHUNK', 'TRUNCATED_FMT_CHUNK');
      }
      audioFormat = bytes.readUInt16LE(bodyStart);
      channels = bytes.readUInt16LE(bodyStart + 2);
      sampleRate = bytes.readUInt32LE(bodyStart + 4);
      bitsPerSample = bytes.readUInt16LE(bodyStart + 14);
      hasFmt = true;
    } else if (chunkId === 'data') {
      if (bodyStart + chunkSize > bytes.length || chunkSize <= 0) {
        throw new ApiError('INVALID_AUDIO', 422, 'INVALID_DATA_CHUNK', 'INVALID_DATA_CHUNK');
      }
      dataStart = bodyStart;
      dataSize = chunkSize;
      break;
    }
    offset = bodyStart + chunkSize + (chunkSize % 2);
  }

  if (!hasFmt || dataStart < 0 || dataSize <= 0) {
    throw new ApiError('INVALID_AUDIO', 422, 'MISSING_WAV_CHUNKS', 'MISSING_WAV_CHUNKS');
  }
  if (audioFormat !== 1) {
    throw new ApiError('INVALID_AUDIO', 422, 'WAV_MUST_BE_PCM16', 'WAV_MUST_BE_PCM16');
  }
  if (channels !== 1) {
    throw new ApiError('INVALID_AUDIO', 422, 'WAV_MUST_BE_MONO', 'WAV_MUST_BE_MONO');
  }
  if (sampleRate !== 16000) {
    throw new ApiError('INVALID_AUDIO', 422, 'WAV_MUST_BE_16KHZ', 'WAV_MUST_BE_16KHZ');
  }
  if (bitsPerSample !== 16) {
    throw new ApiError('INVALID_AUDIO', 422, 'WAV_MUST_BE_16BIT', 'WAV_MUST_BE_16BIT');
  }

  const bytesPerFrame = 2;
  const frameCount = Math.floor(dataSize / bytesPerFrame);
  const durationSeconds = frameCount / sampleRate;
  if (durationSeconds < 0.15) {
    throw new ApiError('INVALID_AUDIO', 422, 'AUDIO_TOO_SHORT', 'AUDIO_TOO_SHORT');
  }
  if (durationSeconds > 30.0) {
    throw new ApiError('INVALID_AUDIO', 422, 'AUDIO_TOO_LONG', 'AUDIO_TOO_LONG');
  }

  let sumSq = 0;
  for (let i = 0; i < frameCount; i += 1) {
    const sample = bytes.readInt16LE(dataStart + i * 2) / 32768.0;
    sumSq += sample * sample;
  }
  const rms = frameCount > 0 ? Math.sqrt(sumSq / frameCount) : 0;
  if (rms < 0.0005) {
    throw new ApiError('INVALID_AUDIO', 422, 'SILENT_AUDIO', 'SILENT_AUDIO');
  }

  return {
    sampleRate,
    channels,
    bitsPerSample,
    frameCount,
    durationSeconds: Math.round(durationSeconds * 1000) / 1000,
    rms,
    byteSize: bytes.length,
  };
}

// ============================================================================
// 2. Admin Voice Sample Studio Service Helpers
// ============================================================================

export interface VoiceSampleRowLike {
  id: string;
  speakerId: string;
  word: string;
  pairGroup: string;
  kind: string;
  objectKey: string | null;
  byteSize: number | null;
  durationSeconds: number | null;
  consentAt: Date | string;
  recordedById: string | null;
  createdAt: Date | string;
}

export interface VoiceSampleDbDelegate {
  create?: (args: {
    data: {
      id?: string;
      speakerId: string;
      word: string;
      pairGroup: string;
      kind: string;
      consentAt: Date;
      recordedById: string | null;
      createdAt?: Date;
    };
  }) => Promise<VoiceSampleRowLike>;
  findUnique?: (args: { where: { id: string } }) => Promise<VoiceSampleRowLike | null>;
  findFirst?: (args: {
    where: Record<string, unknown>;
    orderBy?: unknown;
  }) => Promise<VoiceSampleRowLike | null>;
  update?: (args: {
    where: { id: string };
    data: {
      objectKey?: string;
      byteSize?: number;
      durationSeconds?: number;
      pairGroup?: string;
      consentAt?: Date;
    };
  }) => Promise<VoiceSampleRowLike>;
  updateMany?: (args: {
    where: Record<string, unknown>;
    data: {
      objectKey: string;
      byteSize: number;
      durationSeconds: number;
    };
  }) => Promise<{ count: number }>;
  deleteMany?: (args: { where: Record<string, unknown> }) => Promise<{ count: number }>;
  count?: (args?: { where?: Record<string, unknown> }) => Promise<number>;
  findMany?: (args?: {
    where?: Record<string, unknown>;
    orderBy?: unknown;
    take?: number;
  }) => Promise<VoiceSampleRowLike[]>;
}

export function formatVoiceSampleResponse(row: VoiceSampleRowLike): VoiceSampleResponseType {
  const consentDate = row.consentAt instanceof Date ? row.consentAt : new Date(row.consentAt);
  const createdDate = row.createdAt instanceof Date ? row.createdAt : new Date(row.createdAt);
  return VoiceSampleResponse.parse({
    id: row.id,
    speakerId: row.speakerId,
    word: row.word,
    pairGroup: row.pairGroup,
    kind: row.kind,
    hasAudio: Boolean(
      row.objectKey &&
        typeof row.byteSize === 'number' &&
        row.byteSize > 0 &&
        typeof row.durationSeconds === 'number' &&
        row.durationSeconds > 0,
    ),
    objectKey: row.objectKey ?? null,
    byteSize: row.byteSize ?? null,
    durationSeconds: row.durationSeconds ?? null,
    consentAt: consentDate.toISOString(),
    recordedById: row.recordedById ?? null,
    createdAt: createdDate.toISOString(),
  });
}

export async function createVoiceSampleMetadata(params: {
  delegate: VoiceSampleDbDelegate | undefined;
  actorUserId: string;
  rawInput: unknown;
  now?: Date;
}): Promise<VoiceSampleResponseType> {
  const input: VoiceSampleCreateInputType = VoiceSampleCreateInput.parse(params.rawInput);
  if (!params.delegate?.create) {
    throw new ApiError('STORAGE_UNAVAILABLE', 503);
  }
  const now = params.now ?? new Date();
  const oneHourAgo = new Date(now.getTime() - 3_600_000);
  const matchesDraftPredicate = (row: VoiceSampleRowLike): boolean => {
    if (row.objectKey !== null && row.objectKey !== undefined && row.objectKey !== '') {
      return false;
    }
    if (row.recordedById !== params.actorUserId) return false;
    if (row.speakerId !== input.speakerId) return false;
    if (normalizeVietnameseText(row.word) !== input.word) return false;
    if (row.kind !== input.kind) return false;
    const createdDate = row.createdAt instanceof Date ? row.createdAt : new Date(row.createdAt);
    return !Number.isNaN(createdDate.getTime()) && createdDate.getTime() >= oneHourAgo.getTime();
  };

  let matchingDrafts: VoiceSampleRowLike[] = [];
  if (typeof params.delegate.findMany === 'function') {
    const candidates = await params.delegate.findMany({
      where: {
        objectKey: null,
        recordedById: params.actorUserId,
        speakerId: input.speakerId,
        word: input.word,
        kind: input.kind,
        createdAt: { gte: oneHourAgo },
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    matchingDrafts = candidates.filter(matchesDraftPredicate);
  } else if (typeof params.delegate.findFirst === 'function') {
    const first = await params.delegate.findFirst({
      where: {
        objectKey: null,
        recordedById: params.actorUserId,
        speakerId: input.speakerId,
        word: input.word,
        kind: input.kind,
        createdAt: { gte: oneHourAgo },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (first && matchesDraftPredicate(first)) {
      matchingDrafts = [first];
    }
  }

  if (matchingDrafts.length > 0) {
    matchingDrafts.sort((a, b) => {
      const ta = (a.createdAt instanceof Date ? a.createdAt : new Date(a.createdAt)).getTime();
      const tb = (b.createdAt instanceof Date ? b.createdAt : new Date(b.createdAt)).getTime();
      return tb - ta;
    });
    const reusable = matchingDrafts[0]!;
    const duplicateIds = matchingDrafts.slice(1).map(d => d.id);
    if (duplicateIds.length > 0 && typeof params.delegate.deleteMany === 'function') {
      await params.delegate.deleteMany({
        where: { id: { in: duplicateIds }, objectKey: null },
      });
    }
    if (typeof params.delegate.update === 'function') {
      const refreshed = await params.delegate.update({
        where: { id: reusable.id },
        data: {
          pairGroup: input.pairGroup,
          consentAt: now,
        },
      });
      return formatVoiceSampleResponse(refreshed);
    }
    return formatVoiceSampleResponse(reusable);
  }

  const created = await params.delegate.create({
    data: {
      speakerId: input.speakerId,
      word: input.word,
      pairGroup: input.pairGroup,
      kind: input.kind,
      consentAt: now,
      recordedById: params.actorUserId,
    },
  });
  return formatVoiceSampleResponse(created);
}

export async function storeVoiceSampleAudio(params: {
  delegate: VoiceSampleDbDelegate | undefined;
  sampleId: string;
  bytes: Buffer;
  mimeType: string;
  storageDir?: string;
  putS3Object?: (key: string, bytes: Buffer, sha256: string) => Promise<void>;
}): Promise<VoiceSampleResponseType> {
  const baseMime = params.mimeType.split(';')[0]?.trim().toLowerCase() ?? '';
  if (baseMime !== 'audio/wav' && baseMime !== 'audio/x-wav') {
    throw new ApiError('UNSUPPORTED_MEDIA', 415);
  }
  const wavMeta = validateVoiceSampleWav16kMono(params.bytes);
  if (!params.delegate?.findUnique || !params.delegate.update) {
    throw new ApiError('STORAGE_UNAVAILABLE', 503);
  }
  const existing = await params.delegate.findUnique({ where: { id: params.sampleId } });
  if (!existing) {
    throw new ApiError('NOT_FOUND', 404);
  }
  if (
    existing.objectKey !== null &&
    existing.objectKey !== undefined &&
    existing.objectKey.trim() !== ''
  ) {
    throw new ApiError('CONFLICT', 409);
  }

  const rootDir = resolve(params.storageDir ?? '.local/voice-samples');
  const rootPrefix = rootDir.endsWith(sep) ? rootDir : rootDir + sep;
  const targetAbs = resolve(rootDir, existing.speakerId, `${existing.id}.wav`);
  if (!targetAbs.startsWith(rootPrefix)) {
    throw new ApiError('INVALID_INPUT', 400);
  }

  await mkdir(dirname(targetAbs), { recursive: true });
  await writeFile(targetAbs, params.bytes, { mode: 0o600 });

  const relativeObjectKey = posix.join(
    '.local',
    'voice-samples',
    existing.speakerId,
    `${existing.id}.wav`,
  );
  const sha256 = createHash('sha256').update(params.bytes).digest('hex');

  try {
    if (params.putS3Object) {
      try {
        await params.putS3Object(
          `voice-samples/${existing.speakerId}/${existing.id}.wav`,
          params.bytes,
          sha256,
        );
      } catch {
        // Local `.local/voice-samples/` storage is authoritative for offline evaluation when S3/MinIO is absent.
      }
    }

    if (typeof params.delegate.updateMany === 'function') {
      const condRes = await params.delegate.updateMany({
        where: { id: existing.id, objectKey: null },
        data: {
          objectKey: relativeObjectKey,
          byteSize: wavMeta.byteSize,
          durationSeconds: wavMeta.durationSeconds,
        },
      });
      if (condRes.count === 0) {
        throw new ApiError('CONFLICT', 409);
      }
      const refreshed = await params.delegate.findUnique({ where: { id: existing.id } });
      return formatVoiceSampleResponse(
        refreshed ?? {
          ...existing,
          objectKey: relativeObjectKey,
          byteSize: wavMeta.byteSize,
          durationSeconds: wavMeta.durationSeconds,
        },
      );
    }

    const updated = await params.delegate.update({
      where: { id: existing.id },
      data: {
        objectKey: relativeObjectKey,
        byteSize: wavMeta.byteSize,
        durationSeconds: wavMeta.durationSeconds,
      },
    });
    return formatVoiceSampleResponse(updated);
  } catch (error) {
    await unlink(targetAbs).catch(() => undefined);
    throw error;
  }
}

export function buildVoiceSampleListResponse(
  rows: readonly VoiceSampleRowLike[],
  options?: {
    maxItems?: number;
    totalCountOverride?: number;
    uploadedAudioCountOverride?: number;
  },
): VoiceSampleListResponseType {
  const bySpeaker: Record<string, number> = {};
  const byPairGroup: Record<string, number> = {};
  const byKind: Record<string, number> = {};
  let uploadedAudioCount = 0;

  const maxItems = options?.maxItems;
  const items: VoiceSampleResponseType[] = [];

  for (let i = 0; i < rows.length; i += 1) {
    const formatted = formatVoiceSampleResponse(rows[i]!);
    bySpeaker[formatted.speakerId] = (bySpeaker[formatted.speakerId] ?? 0) + 1;
    byPairGroup[formatted.pairGroup] = (byPairGroup[formatted.pairGroup] ?? 0) + 1;
    byKind[formatted.kind] = (byKind[formatted.kind] ?? 0) + 1;
    if (formatted.hasAudio) uploadedAudioCount += 1;
    if (maxItems === undefined || items.length < maxItems) {
      items.push(formatted);
    }
  }

  return VoiceSampleListResponse.parse({
    totalCount: Math.max(rows.length, options?.totalCountOverride ?? 0),
    uploadedAudioCount: Math.max(uploadedAudioCount, options?.uploadedAudioCountOverride ?? 0),
    speakerCount: Object.keys(bySpeaker).length,
    bySpeaker,
    byPairGroup,
    byKind,
    items,
  });
}

export function mapPairGroupToEvalGroup(pairGroup: string, kind: string): string {
  const pg = pairGroup.trim().toLowerCase();
  const kd = kind.trim().toLowerCase();
  if (pg === 'l/n' || pg === 'l_n') return 'l_n';
  if (pg === 's/x' || pg === 's_x') return 's_x';
  if (pg === 'tr/ch' || pg === 'tr_ch') return 'tr_ch';
  if (pg === 'n/ng' || pg === 't/c' || pg === 'm/p' || pg === 'final_coda') {
    return 'final_coda';
  }
  if (pg === 'hỏi/ngã' || pg === 'tone') return 'tone';

  if (kd.startsWith('ngong:l') || kd.startsWith('ngong:n')) return 'l_n';
  if (kd.startsWith('ngong:s') || kd.startsWith('ngong:x')) return 's_x';
  if (kd.startsWith('ngong:tr') || kd.startsWith('ngong:ch')) return 'tr_ch';
  if (kd.startsWith('mat_am_cuoi') || kd.startsWith('sai_am_cuoi')) return 'final_coda';
  if (kd.startsWith('sai_thanh')) return 'tone';
  return 'other';
}

export function assignSpeakersDisjoint60_20_20(
  speakerSampleCounts: ReadonlyMap<string, number>,
): Map<string, VoiceSampleSplitType> {
  const assignment = new Map<string, VoiceSampleSplitType>();
  const speakers = [...speakerSampleCounts.entries()].sort((a, b) => {
    if (b[1] !== a[1]) return b[1] - a[1];
    const hashA = createHash('sha256').update(a[0], 'utf8').digest('hex');
    const hashB = createHash('sha256').update(b[0], 'utf8').digest('hex');
    return hashA.localeCompare(hashB) || a[0].localeCompare(b[0]);
  });

  const S = speakers.length;
  if (S === 0) return assignment;
  if (S === 1) {
    assignment.set(speakers[0]![0], 'train');
    return assignment;
  }
  if (S === 2) {
    assignment.set(speakers[0]![0], 'train');
    assignment.set(speakers[1]![0], 'test');
    return assignment;
  }

  const totalSamples = speakers.reduce((acc, [, cnt]) => acc + cnt, 0);
  const targetRatio: Record<VoiceSampleSplitType, number> = {
    train: 0.6,
    val: 0.2,
    test: 0.2,
  };
  const assignedSamples: Record<VoiceSampleSplitType, number> = {
    train: 0,
    val: 0,
    test: 0,
  };
  const assignedSpeakerCount: Record<VoiceSampleSplitType, number> = {
    train: 0,
    val: 0,
    test: 0,
  };
  const splitOrder: readonly VoiceSampleSplitType[] = ['train', 'val', 'test'];

  for (let i = 0; i < S; i += 1) {
    const [speakerId, count] = speakers[i]!;
    const remainingSpeakers = S - i;
    const emptySplits = splitOrder.filter(sp => assignedSpeakerCount[sp] === 0);
    const candidateSplits =
      remainingSpeakers <= emptySplits.length && emptySplits.length > 0
        ? emptySplits
        : splitOrder;

    let chosenSplit: VoiceSampleSplitType = candidateSplits[0]!;
    let bestDeficit = -Infinity;
    for (const sp of candidateSplits) {
      const deficit = targetRatio[sp] * totalSamples - assignedSamples[sp];
      if (deficit > bestDeficit) {
        bestDeficit = deficit;
        chosenSplit = sp;
      }
    }

    assignment.set(speakerId, chosenSplit);
    assignedSamples[chosenSplit] += count;
    assignedSpeakerCount[chosenSplit] += 1;
  }

  return assignment;
}

export function buildVoiceSampleExportManifest(
  rows: readonly VoiceSampleRowLike[],
  now: Date = new Date(),
): VoiceSampleExportManifestResponseType {
  const uploaded = rows.filter(
    r =>
      Boolean(r.objectKey) &&
      typeof r.byteSize === 'number' &&
      r.byteSize > 0 &&
      typeof r.durationSeconds === 'number' &&
      r.durationSeconds > 0,
  );

  const speakerCounts = new Map<string, number>();
  for (const r of uploaded) {
    speakerCounts.set(r.speakerId, (speakerCounts.get(r.speakerId) ?? 0) + 1);
  }

  const speakerSplitMap = assignSpeakersDisjoint60_20_20(speakerCounts);
  const splits: Record<VoiceSampleSplitType, VoiceSampleManifestEntryType[]> = {
    train: [],
    val: [],
    test: [],
  };
  const speakersBySplitSets: Record<VoiceSampleSplitType, Set<string>> = {
    train: new Set(),
    val: new Set(),
    test: new Set(),
  };

  const samples: VoiceSampleManifestEntryType[] = uploaded.map(r => {
    const split = speakerSplitMap.get(r.speakerId) ?? 'train';
    speakersBySplitSets[split].add(r.speakerId);
    const consentDate = r.consentAt instanceof Date ? r.consentAt : new Date(r.consentAt);
    const normWord = normalizeVietnameseText(r.word);
    const evalGroup = mapPairGroupToEvalGroup(r.pairGroup, r.kind);
    const expectedVerdict = r.kind.trim().toLowerCase() === 'dung' ? 'CORRECT' : 'CONFUSED';

    const entry = VoiceSampleManifestEntry.parse({
      id: r.id,
      speakerId: r.speakerId,
      split,
      word: normWord,
      text: normWord,
      targetText: normWord,
      pairGroup: r.pairGroup,
      group: evalGroup,
      kind: r.kind,
      subgroup: r.kind,
      expectedVerdict,
      acousticDomain: 'adult_clean',
      audioPath: r.objectKey!,
      byteSize: r.byteSize!,
      durationSeconds: r.durationSeconds!,
      consentAt: consentDate.toISOString(),
    });
    splits[split].push(entry);
    return entry;
  });

  const trainSpeakers = [...speakersBySplitSets.train].sort();
  const valSpeakers = [...speakersBySplitSets.val].sort();
  const testSpeakers = [...speakersBySplitSets.test].sort();

  const overlapTrainVal = trainSpeakers.some(s => speakersBySplitSets.val.has(s));
  const overlapTrainTest = trainSpeakers.some(s => speakersBySplitSets.test.has(s));
  const overlapValTest = valSpeakers.some(s => speakersBySplitSets.test.has(s));
  const speakerDisjointVerified = !overlapTrainVal && !overlapTrainTest && !overlapValTest;

  return VoiceSampleExportManifestResponse.parse({
    exportedAt: now.toISOString(),
    schemaVersion: 1,
    splitRatios: { train: 0.6, val: 0.2, test: 0.2 },
    speakerDisjointVerified,
    totalUploadedSamples: samples.length,
    totalSpeakers: speakerCounts.size,
    speakersBySplit: {
      train: trainSpeakers,
      val: valSpeakers,
      test: testSpeakers,
    },
    countsBySplit: {
      train: splits.train.length,
      val: splits.val.length,
      test: splits.test.length,
    },
    splits,
    samples,
  });
}

// ============================================================================
// 3. Pronunciation Scorer Proxy (`/pronunciation/score` & `/pronunciation/quick`)
// ============================================================================

export function parseQuickCandidatesParam(rawCandidates: unknown, fallbackTarget?: string): string[] {
  const rawStr =
    typeof rawCandidates === 'string'
      ? rawCandidates.trim()
      : Array.isArray(rawCandidates)
        ? rawCandidates.join(',')
        : '';

  let items: string[] = [];
  if (rawStr.startsWith('[')) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawStr);
    } catch {
      throw new ApiError('INVALID_INPUT', 400);
    }
    if (!Array.isArray(parsed) || parsed.some(x => typeof x !== 'string')) {
      throw new ApiError('INVALID_INPUT', 400);
    }
    items = parsed as string[];
  } else if (rawStr.length > 0) {
    items = rawStr.split(',');
  } else if (fallbackTarget && fallbackTarget.trim().length > 0) {
    items = [fallbackTarget];
  }

  const cleaned: string[] = [];
  for (const item of items) {
    const norm = normalizeVietnameseText(item);
    if (!norm || norm.length > 160 || !analyzeVietnameseText(norm).valid) {
      throw new ApiError('INVALID_INPUT', 400);
    }
    if (!cleaned.includes(norm)) {
      cleaned.push(norm);
    }
  }
  if (cleaned.length < 1 || cleaned.length > 12) {
    throw new ApiError('INVALID_INPUT', 400);
  }
  return cleaned;
}

async function throwUpstreamSpeech422(res: { json: () => Promise<unknown> }): Promise<never> {
  const errBody = (await res.json().catch(() => null)) as {
    code?: unknown;
    detail?: unknown;
    reasonCode?: unknown;
  } | null;
  const upstreamCode =
    typeof errBody?.code === 'string' && errBody.code.trim()
      ? errBody.code.trim()
      : typeof errBody?.reasonCode === 'string' && errBody.reasonCode.trim()
        ? errBody.reasonCode.trim()
        : typeof errBody?.detail === 'string' && errBody.detail.trim()
          ? errBody.detail.trim()
          : null;
  if (upstreamCode === 'AUDIO_TOO_LONG') {
    throw new ApiError('AUDIO_TOO_LONG', 422, 'AUDIO_TOO_LONG', 'AUDIO_TOO_LONG');
  }
  throw new ApiError(
    'INVALID_AUDIO',
    422,
    upstreamCode ?? 'INVALID_AUDIO',
    upstreamCode ?? undefined,
  );
}

function buildFallbackSyllableScores(params: {
  targetText: string;
  heardText: string;
  verdict: PronunciationVerdictType;
  margin: number;
}): { syllables: SyllableScoreType[]; coachingHint: string } {
  const normTarget = normalizeVietnameseText(params.targetText);
  const normHeard = normalizeVietnameseText(params.heardText);
  const targetTokens = normTarget.split(' ').filter(Boolean);
  const heardTokens = normHeard ? normHeard.split(' ').filter(Boolean) : [];

  const syllables: SyllableScoreType[] = targetTokens.map((tok, idx) => {
    const expSyl = analyzeVietnameseSyllable(tok);
    const heardTok = heardTokens[idx] ?? '';
    const hrdSyl = heardTok ? analyzeVietnameseSyllable(heardTok) : null;
    const expInit = expSyl.initial || '∅';
    const expRime = expSyl.rhyme;
    const expTone = expSyl.tone;

    if (params.verdict === 'UNCLEAR' || !hrdSyl || !hrdSyl.valid) {
      return SyllableScoreSchema.parse({
        text: tok,
        initial: { expected: expInit, heard: '∅', gop: -3.0, margin: -1.5, ok: false },
        rime: { expected: expRime, heard: '', gop: -3.0, margin: -1.5, ok: false },
        tone: { expected: expTone, heard: 'ngang', gop: -3.0, margin: -1.5, ok: false },
        verdict: 'UNCLEAR',
        hint: `Chưa nghe rõ tiếng "${tok}", con đọc rõ hơn một chút nhé!`,
      });
    }

    const hrdInit = hrdSyl.initial || '∅';
    const iniOk = params.verdict === 'CORRECT' ? true : hrdInit === expInit;
    const rimeOk = params.verdict === 'CORRECT' ? true : hrdSyl.rhyme === expRime;
    const toneOk = params.verdict === 'CORRECT' ? true : hrdSyl.tone === expTone;
    const sylVerdict: PronunciationVerdictType =
      iniOk && rimeOk && toneOk ? 'CORRECT' : 'CONFUSED';

    return SyllableScoreSchema.parse({
      text: tok,
      initial: {
        expected: expInit,
        heard: iniOk ? expInit : hrdInit,
        gop: iniOk ? -0.2 : -2.1,
        margin: iniOk ? Math.max(0.4, params.margin) : Math.min(-0.3, params.margin),
        ok: iniOk,
      },
      rime: {
        expected: expRime,
        heard: rimeOk ? expRime : hrdSyl.rhyme,
        gop: rimeOk ? -0.2 : -2.1,
        margin: rimeOk ? Math.max(0.4, params.margin) : Math.min(-0.3, params.margin),
        ok: rimeOk,
      },
      tone: {
        expected: expTone,
        heard: toneOk ? expTone : hrdSyl.tone,
        gop: toneOk ? -0.15 : -1.9,
        margin: toneOk ? Math.max(0.35, params.margin) : Math.min(-0.25, params.margin),
        ok: toneOk,
      },
      verdict: sylVerdict,
      hint:
        sylVerdict === 'CORRECT'
          ? `Con đọc rõ tiếng "${tok}" rồi!`
          : `Nghe gần giống "${heardTok || tok}", mình chú ý tiếng "${tok}" nhé!`,
    });
  });

  const coachingHint =
    params.verdict === 'CORRECT'
      ? 'Tuyệt vời! Con phát âm rõ cả âm đầu, vần và dấu thanh rồi!'
      : (syllables.find(s => s.verdict !== 'CORRECT')?.hint ??
        'Mình nghe lại mẫu rồi đọc chậm rãi từng tiếng nhé!');

  return { syllables, coachingHint };
}

export function normalizeUpstreamPronunciationPayload(
  raw: Record<string, unknown>,
  fallbackTargetText: string,
  learnerProfile: LearnerProfileType,
): PronunciationScoreResponseType {
  const verdictRaw =
    typeof raw.overallVerdict === 'string'
      ? raw.overallVerdict
      : typeof raw.verdict === 'string'
        ? raw.verdict
        : 'UNCLEAR';
  const overallVerdict: PronunciationVerdictType =
    verdictRaw === 'CORRECT' || verdictRaw === 'CONFUSED' || verdictRaw === 'UNCLEAR'
      ? verdictRaw
      : 'UNCLEAR';

  const rawSyllables = Array.isArray(raw.syllables) ? raw.syllables : [];
  const syllables = rawSyllables.map(item => SyllableScoreSchema.parse(item));
  const targetText =
    typeof raw.targetText === 'string' && raw.targetText.trim()
      ? normalizeVietnameseText(raw.targetText)
      : fallbackTargetText;

  const matchedTarget =
    raw.matchedTarget !== undefined
      ? (raw.matchedTarget as string | null)
      : raw.matchedText !== undefined
        ? (raw.matchedText as string | null)
        : overallVerdict === 'CORRECT'
          ? targetText
          : null;

  return PronunciationScoreResponse.parse({
    syllables,
    overallVerdict,
    coachingHint: typeof raw.coachingHint === 'string' ? raw.coachingHint : '',
    latencyMs: typeof raw.latencyMs === 'number' && raw.latencyMs >= 0 ? raw.latencyMs : 0,
    modelId: typeof raw.modelId === 'string' && raw.modelId ? raw.modelId : 'wav2vec2-vi-north-pron-v2',
    matchedTarget,
    ...(typeof raw.matchedIndex === 'number' ? { matchedIndex: raw.matchedIndex } : {}),
    targetText,
    learnerProfile,
    ...(Array.isArray(raw.candidateScores) ? { candidateScores: raw.candidateScores } : {}),
    ...(typeof raw.calibrated === 'boolean' ? { calibrated: raw.calibrated } : {}),
  });
}

export async function proxyPronunciationScore(params: {
  speechBase: string;
  audioBytes: Buffer;
  mimeType: string;
  targetText: string;
  learnerProfile: LearnerProfileType;
  ageBand: AgeBandType;
  correlationId: string;
  timeoutMs: number;
}): Promise<PronunciationScoreResponseType> {
  const normTarget = normalizeVietnameseText(params.targetText);
  if (!normTarget || normTarget.length > 160 || !analyzeVietnameseText(normTarget).valid) {
    throw new ApiError('INVALID_INPUT', 400);
  }
  const effectiveTimeoutMs = Math.min(Math.max(250, params.timeoutMs), 8_500);

  const form = new FormData();
  form.append(
    'file',
    new Blob([new Uint8Array(params.audioBytes)], { type: params.mimeType }),
    'pronunciation-score.wav',
  );
  form.append('target_text', normTarget);
  form.append('learner_profile', params.learnerProfile);

  let upstreamStatus = 0;
  let busyReason: string | null = null;
  try {
    const res = await fetch(`${params.speechBase}/pronunciation/score`, {
      method: 'POST',
      body: form,
      headers: { 'X-Correlation-ID': params.correlationId },
      signal: AbortSignal.timeout(effectiveTimeoutMs),
    });
    upstreamStatus = res.status;
    if (res.status === 422) {
      await throwUpstreamSpeech422(res);
    }
    if (res.status === 400) {
      throw new ApiError('INVALID_INPUT', 400);
    }
    if (res.ok) {
      const json = (await res.json()) as Record<string, unknown>;
      return normalizeUpstreamPronunciationPayload(json, normTarget, params.learnerProfile);
    }
    const errBody = (await res.json().catch(() => null)) as { code?: unknown } | null;
    if (errBody?.code === 'MODEL_BUSY') {
      busyReason = 'MODEL_BUSY';
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError('SPEECH_UNAVAILABLE', 503);
  }

  if (busyReason === 'MODEL_BUSY' || (upstreamStatus !== 404 && upstreamStatus !== 503)) {
    throw new ApiError(
      'SPEECH_UNAVAILABLE',
      503,
      busyReason ?? undefined,
      busyReason ?? undefined,
    );
  }

  // Graceful fallback to `/v1/contrast-scores` syllable contrast scoring during transition
  const foil =
    derivePhonologicalMinimalFoil10Group(normTarget, null) ??
    deriveAnyFastPartialContrastFoil(normTarget, null);
  const fallbackCall = await callSpeechWithOptionalContrast({
    speechBase: params.speechBase,
    audioBytes: params.audioBytes,
    mimeType: params.mimeType,
    fileName: 'pronunciation-score-fallback.wav',
    correlationId: params.correlationId,
    timeoutMs: effectiveTimeoutMs,
    targetCandidate: normTarget,
    foilCandidate: foil,
  });

  if (fallbackCall.status === 422) {
    throw new ApiError('INVALID_AUDIO', 422);
  }
  if (fallbackCall.status !== 200 || !fallbackCall.result) {
    throw new ApiError(
      'SPEECH_UNAVAILABLE',
      503,
      fallbackCall.busyReason,
      fallbackCall.busyReason,
    );
  }

  const {
    speech,
    targetLogProb,
    foilLogProb,
    contrastMargin,
    targetWordLogProbs,
    foilWordLogProbs,
    targetMinTokenProb,
  } = fallbackCall.result;

  const speechUsable =
    speech.quality.code === 'OK' &&
    speech.quality.speechDetected &&
    Boolean(speech.transcript?.trim());
  const fused = fuseHybridLnVerdict({
    targetText: normTarget,
    acceptedAnswers: [normTarget],
    explicitFoilText: foil,
    rawTranscript: speech.transcript ?? '',
    speechDetected: speechUsable,
    ageBand: params.ageBand,
    targetLogProb,
    foilLogProb,
    contrastMargin,
    targetWordLogProbs,
    foilWordLogProbs,
    targetMinTokenProb,
  });

  const overallVerdict: PronunciationVerdictType =
    fused.focusVerdict === 'TARGET_HEARD'
      ? 'CORRECT'
      : fused.focusVerdict === 'FOIL_HEARD'
        ? 'CONFUSED'
        : 'UNCLEAR';

  const heardText =
    overallVerdict === 'CONFUSED' && foil
      ? foil
      : (speech.transcript ?? '');
  const built = buildFallbackSyllableScores({
    targetText: normTarget,
    heardText,
    verdict: overallVerdict,
    margin: fused.contrastMargin ?? contrastMargin ?? 0,
  });

  return PronunciationScoreResponse.parse({
    syllables: built.syllables,
    overallVerdict,
    coachingHint: built.coachingHint,
    latencyMs: speech.latencyMs,
    modelId: `contrast-fallback:${speech.provenance.model}`,
    matchedTarget: overallVerdict === 'CORRECT' ? normTarget : null,
    targetText: normTarget,
    learnerProfile: params.learnerProfile,
    calibrated: false,
  });
}

export async function proxyPronunciationQuick(params: {
  speechBase: string;
  audioBytes: Buffer;
  mimeType: string;
  candidates: readonly string[];
  targetText?: string | null;
  learnerProfile: LearnerProfileType;
  ageBand: AgeBandType;
  correlationId: string;
  timeoutMs: number;
}): Promise<PronunciationScoreResponseType> {
  const wavDur = tryInspectWavDurationSeconds(params.audioBytes);
  if (wavDur !== null && wavDur > 1.55) {
    throw new ApiError('AUDIO_TOO_LONG', 422, 'AUDIO_TOO_LONG', 'AUDIO_TOO_LONG');
  }

  const explicitTargetNorm =
    params.targetText && params.targetText.trim()
      ? normalizeVietnameseText(params.targetText)
      : null;
  if (
    explicitTargetNorm !== null &&
    (!explicitTargetNorm ||
      explicitTargetNorm.length > 160 ||
      !analyzeVietnameseText(explicitTargetNorm).valid)
  ) {
    throw new ApiError('INVALID_INPUT', 400);
  }

  const primaryTarget = explicitTargetNorm ?? params.candidates[0]!;
  const effectiveTimeoutMs = Math.min(Math.max(250, params.timeoutMs), 4_500);

  const form = new FormData();
  form.append(
    'file',
    new Blob([new Uint8Array(params.audioBytes)], { type: params.mimeType }),
    'pronunciation-quick.wav',
  );
  form.append('candidates', JSON.stringify(params.candidates));
  if (explicitTargetNorm) {
    form.append('target_text', explicitTargetNorm);
  }
  form.append('learner_profile', params.learnerProfile);

  let upstreamStatus = 0;
  let busyReason: string | null = null;
  try {
    const res = await fetch(`${params.speechBase}/pronunciation/quick`, {
      method: 'POST',
      body: form,
      headers: { 'X-Correlation-ID': params.correlationId },
      signal: AbortSignal.timeout(effectiveTimeoutMs),
    });
    upstreamStatus = res.status;
    if (res.status === 422) {
      await throwUpstreamSpeech422(res);
    }
    if (res.status === 400) {
      throw new ApiError('INVALID_INPUT', 400);
    }
    if (res.ok) {
      const json = (await res.json()) as Record<string, unknown>;
      return normalizeUpstreamPronunciationPayload(json, primaryTarget, params.learnerProfile);
    }
    const errBody = (await res.json().catch(() => null)) as { code?: unknown } | null;
    if (errBody?.code === 'MODEL_BUSY') {
      busyReason = 'MODEL_BUSY';
    }
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError('SPEECH_UNAVAILABLE', 503);
  }

  if (busyReason === 'MODEL_BUSY' || (upstreamStatus !== 404 && upstreamStatus !== 503)) {
    throw new ApiError(
      'SPEECH_UNAVAILABLE',
      503,
      busyReason ?? undefined,
      busyReason ?? undefined,
    );
  }

  // Multi-card transition fallback via `/v1/contrast-scores` scoring up to 4 active candidates
  const cardCandidates: string[] = [];
  const seenLower = new Set<string>();
  const pushUnique = (val: string | null | undefined, targetArr: string[], maxLen = 4) => {
    if (!val || targetArr.length >= maxLen) return;
    const norm = normalizeVietnameseText(val);
    if (!norm || norm.length > 160) return;
    const key = norm.toLocaleLowerCase('vi-VN');
    if (seenLower.has(key)) return;
    seenLower.add(key);
    targetArr.push(norm);
  };

  if (explicitTargetNorm) {
    pushUnique(explicitTargetNorm, cardCandidates, 4);
  }
  for (const cand of params.candidates) {
    pushUnique(cand, cardCandidates, 4);
  }

  const scoredCandidates = [...cardCandidates];
  let extraFoil: string | null = null;
  if (scoredCandidates.length < 4) {
    const candidateFoil =
      derivePhonologicalMinimalFoil10Group(primaryTarget, null) ??
      deriveAnyFastPartialContrastFoil(primaryTarget, null);
    if (candidateFoil) {
      const normFoil = normalizeVietnameseText(candidateFoil);
      const foilKey = normFoil.toLocaleLowerCase('vi-VN');
      if (normFoil && normFoil.length <= 160 && !seenLower.has(foilKey)) {
        seenLower.add(foilKey);
        scoredCandidates.push(normFoil);
        extraFoil = normFoil;
      }
    }
  }

  if (scoredCandidates.length >= 2) {
    let contrastRes: Response;
    try {
      const contrastForm = new FormData();
      contrastForm.append(
        'file',
        new Blob([new Uint8Array(params.audioBytes)], { type: params.mimeType }),
        'pronunciation-quick-fallback.wav',
      );
      contrastForm.append('candidates', JSON.stringify(shuffleCandidatesBlind(scoredCandidates)));
      contrastForm.append('fast_partial', '1');
      contrastRes = await fetch(`${params.speechBase}/v1/contrast-scores`, {
        method: 'POST',
        body: contrastForm,
        headers: { 'X-Correlation-ID': params.correlationId },
        signal: AbortSignal.timeout(effectiveTimeoutMs),
      });
    } catch {
      throw new ApiError('SPEECH_UNAVAILABLE', 503);
    }

    if (contrastRes.status === 422) {
      await throwUpstreamSpeech422(contrastRes);
    }
    if (!contrastRes.ok) {
      const errBody = (await contrastRes.json().catch(() => null)) as { code?: unknown } | null;
      const reason = errBody?.code === 'MODEL_BUSY' ? 'MODEL_BUSY' : undefined;
      throw new ApiError('SPEECH_UNAVAILABLE', 503, reason, reason);
    }

    const rawJson = await contrastRes.json().catch(() => null);
    const parsedContrast = ContrastSpeechResponse.safeParse(rawJson);
    if (!parsedContrast.success) {
      throw new ApiError('SPEECH_UNAVAILABLE', 503);
    }
    const cData = parsedContrast.data;
    const lpByKey = new Map<string, number>();
    for (const entry of cData.candidates) {
      if (typeof entry.meanLogProb === 'number' && Number.isFinite(entry.meanLogProb)) {
        lpByKey.set(
          normalizeVietnameseText(entry.text).toLocaleLowerCase('vi-VN'),
          entry.meanLogProb,
        );
      }
    }

    const speechOk = cData.quality.code === 'OK' && cData.quality.speechDetected;
    const transcriptNorm = normalizeVietnameseText(cData.transcript ?? '').toLocaleLowerCase('vi-VN');
    const rankedAll = scoredCandidates
      .map(text => {
        const key = text.toLocaleLowerCase('vi-VN');
        const lp = lpByKey.get(key);
        return { text, key, lp: lp ?? -99 };
      })
      .sort((a, b) => b.lp - a.lp);

    const top = rankedAll[0]!;
    const runnerUp = rankedAll[1] ?? null;
    const topMargin = runnerUp && top.lp > -90 && runnerUp.lp > -90 ? top.lp - runnerUp.lp : 0;
    const extraFoilKey = extraFoil?.toLocaleLowerCase('vi-VN') ?? null;
    const primaryKey = primaryTarget.toLocaleLowerCase('vi-VN');

    let overallVerdict: PronunciationVerdictType = 'UNCLEAR';
    let matchedTarget: string | null = null;
    let effectiveTarget = primaryTarget;
    let heardText = cData.transcript ?? '';

    if (speechOk) {
      const exactTranscriptCand =
        transcriptNorm.length > 0
          ? (params.candidates.find(c => c.toLocaleLowerCase('vi-VN') === transcriptNorm) ?? null)
          : null;
      const topCardMatch =
        params.candidates.find(c => c.toLocaleLowerCase('vi-VN') === top.key) ?? null;

      if (exactTranscriptCand) {
        overallVerdict = 'CORRECT';
        matchedTarget = exactTranscriptCand;
        effectiveTarget = exactTranscriptCand;
        heardText = exactTranscriptCand;
      } else if (extraFoilKey && top.key === extraFoilKey && top.lp > -3.2 && topMargin >= 0.22) {
        overallVerdict = 'CONFUSED';
        matchedTarget = null;
        heardText = extraFoil!;
      } else if (topCardMatch && top.lp > -2.8 && topMargin >= 0.22) {
        if (explicitTargetNorm && top.key !== primaryKey && !params.candidates.some(c => c.toLocaleLowerCase('vi-VN') === primaryKey)) {
          const primaryLp = lpByKey.get(primaryKey) ?? -99;
          if (top.lp >= primaryLp + 0.22) {
            overallVerdict = 'CONFUSED';
            matchedTarget = null;
            heardText = topCardMatch;
          }
        } else {
          overallVerdict = 'CORRECT';
          matchedTarget = topCardMatch;
          effectiveTarget = topCardMatch;
          heardText = topCardMatch;
        }
      } else if (explicitTargetNorm && top.key === primaryKey && top.lp > -2.8 && topMargin >= 0.28) {
        overallVerdict = 'CORRECT';
        matchedTarget = explicitTargetNorm;
        effectiveTarget = explicitTargetNorm;
        heardText = explicitTargetNorm;
      }
    }

    const candidateScores: PronunciationCandidateScoreType[] = cardCandidates.map(text => {
      const key = text.toLocaleLowerCase('vi-VN');
      const lp = lpByKey.get(key) ?? -10;
      const verdict: PronunciationVerdictType =
        matchedTarget && matchedTarget.toLocaleLowerCase('vi-VN') === key
          ? 'CORRECT'
          : overallVerdict === 'CONFUSED' && key === effectiveTarget.toLocaleLowerCase('vi-VN')
            ? 'CONFUSED'
            : 'UNCLEAR';
      return {
        text,
        acousticScore: Math.round(lp * 10000) / 10000,
        verdict,
      };
    });

    const built = buildFallbackSyllableScores({
      targetText: effectiveTarget,
      heardText,
      verdict: overallVerdict,
      margin: topMargin,
    });

    return PronunciationScoreResponse.parse({
      syllables: built.syllables,
      overallVerdict,
      coachingHint: built.coachingHint,
      latencyMs: cData.latencyMs,
      modelId: `contrast-quick-fallback:${cData.provenance.model}`,
      matchedTarget,
      matchedIndex: matchedTarget
        ? params.candidates.findIndex(
            c => c.toLocaleLowerCase('vi-VN') === matchedTarget!.toLocaleLowerCase('vi-VN'),
          )
        : -1,
      targetText: effectiveTarget,
      learnerProfile: params.learnerProfile,
      candidateScores,
      calibrated: false,
    });
  }

  // Single-candidate without derivable minimal-pair foil: run full transcription fallback
  const fallbackCall = await callSpeechWithOptionalContrast({
    speechBase: params.speechBase,
    audioBytes: params.audioBytes,
    mimeType: params.mimeType,
    fileName: 'pronunciation-quick-fallback.wav',
    correlationId: params.correlationId,
    timeoutMs: effectiveTimeoutMs,
    targetCandidate: primaryTarget,
    foilCandidate: null,
    fastPartial: false,
  });

  if (fallbackCall.status === 422) {
    throw new ApiError('INVALID_AUDIO', 422);
  }
  if (fallbackCall.status !== 200 || !fallbackCall.result) {
    throw new ApiError(
      'SPEECH_UNAVAILABLE',
      503,
      fallbackCall.busyReason,
      fallbackCall.busyReason,
    );
  }

  const { speech } = fallbackCall.result;
  const transcriptNorm = normalizeVietnameseText(speech.transcript ?? '').toLocaleLowerCase('vi-VN');
  const matchedCand =
    params.candidates.find(c => c.toLocaleLowerCase('vi-VN') === transcriptNorm) ?? null;

  const overallVerdict: PronunciationVerdictType = matchedCand ? 'CORRECT' : 'UNCLEAR';
  const matchedTarget: string | null = matchedCand;
  const effectiveTarget = matchedCand ?? primaryTarget;
  const heardText = speech.transcript ?? '';

  const built = buildFallbackSyllableScores({
    targetText: effectiveTarget,
    heardText,
    verdict: overallVerdict,
    margin: 0,
  });

  return PronunciationScoreResponse.parse({
    syllables: built.syllables,
    overallVerdict,
    coachingHint: built.coachingHint,
    latencyMs: speech.latencyMs,
    modelId: `contrast-quick-fallback:${speech.provenance.model}`,
    matchedTarget,
    matchedIndex: matchedTarget ? params.candidates.indexOf(matchedTarget) : -1,
    targetText: effectiveTarget,
    learnerProfile: params.learnerProfile,
    calibrated: false,
  });
}
