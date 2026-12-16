import { createHash, randomUUID } from 'node:crypto';
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, posix, resolve, sep } from 'node:path';
import {
  ContrastSpeechResponse,
  DEFAULT_ARTICULATORY_CUES_BY_PAIR,
  GameVoiceTurnResponse,
  MAX_AUDIO_BYTES,
  PronunciationScoreResponse,
  SyllableScoreSchema,
  VoiceSampleCreateInput,
  VoiceSampleExportManifestResponse,
  VoiceSampleListResponse,
  VoiceSampleManifestEntry,
  VoiceSampleQcSchema,
  VoiceSampleResponse,
  analyzeVietnameseSyllable,
  analyzeVietnameseText,
  analyzeVietnameseUtteranceAlignment,
  buildLnChildFeedbackCopy,
  buildLnParentDirectionalTip,
  canonicalizeVietnameseSyllableOrthography,
  canonicalizeVietnameseTextOrthography,
  computeEncouragingAiScore,
  deriveLnMinimalFoil,
  detectPhonologicalPairGroup,
  normalizeVietnameseText,
  sanitizeObservedTranscriptForCompanion,
  scanTextForForbiddenUiTerms,
  type AgeBandType,
  type DialectModeType,
  type GameVoiceTurnResponseType,
  type LearnerProfileType,
  type PronunciationCandidateScoreType,
  type PronunciationScoreResponseType,
  type PronunciationVerdictType,
  type SyllableAlignmentStatus,
  type SyllableScoreType,
  type VietnameseTone,
  type VoiceSampleCreateInputType,
  type VoiceSampleExportManifestResponseType,
  type VoiceSampleListResponseType,
  type VoiceSampleManifestEntryType,
  type VoiceSampleQcType,
  type VoiceSampleQcWarningType,
  type VoiceSampleResponseType,
  type VoiceSampleSplitType,
} from '@speakup/contracts';
import { ApiError } from './errors.js';
import {
  callSpeechWithOptionalContrast,
  deriveAnyFastPartialContrastFoil,
  derivePhonologicalMinimalFoil10Group,
  evaluateRegionalHomeSoftening,
  fuseHybridLnVerdict,
  resolveContrastGroupMargins,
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
  readonly qc: VoiceSampleQcType;
}

function lerpPercentile(sortedAsc: readonly number[], q: number): number {
  if (sortedAsc.length === 0) return 0;
  if (sortedAsc.length === 1) return sortedAsc[0]!;
  const pos = Math.min(sortedAsc.length - 1, Math.max(0, q * (sortedAsc.length - 1)));
  const lo = Math.floor(pos);
  const hi = Math.min(sortedAsc.length - 1, lo + 1);
  const frac = pos - lo;
  return sortedAsc[lo]! * (1 - frac) + sortedAsc[hi]! * frac;
}

export const ALLOWED_SPEECH_UPLOAD_MIMES: ReadonlySet<string> = new Set([
  '',
  'application/octet-stream',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/vnd.wave',
  'audio/webm',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'video/mp4',
  'audio/aac',
  'audio/x-aac',
  'audio/aacp',
  'audio/caf',
  'audio/x-caf',
  'audio/3gpp',
  'audio/3gpp2',
  'audio/mpeg',
  'audio/mp3',
  'audio/ogg',
]);

export const ALLOWED_VOICE_SAMPLE_WAV_MIMES: ReadonlySet<string> = new Set([
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/vnd.wave',
]);

export interface SniffedSpeechAudioMeta {
  readonly mimeType: string;
  readonly extension: '.wav' | '.m4a' | '.aac' | '.caf' | '.3gp' | '.ogg' | '.mp3' | '.webm';
  readonly magicMatched: boolean;
}

export function extractBaseMimeType(rawMimeType: string | undefined | null): string {
  return (
    String(rawMimeType ?? '')
      .split(';')[0]
      ?.trim()
      .toLowerCase() ?? ''
  );
}

export function sniffAudioContainerAndExtension(
  bytes: Buffer,
  rawMimeType?: string | null,
): SniffedSpeechAudioMeta {
  const baseMime = extractBaseMimeType(rawMimeType);

  if (Buffer.isBuffer(bytes)) {
    if (
      bytes.length >= 12 &&
      bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
      bytes.subarray(8, 12).toString('ascii') === 'WAVE'
    ) {
      return { mimeType: 'audio/wav', extension: '.wav', magicMatched: true };
    }
    if (bytes.length >= 8) {
      const boxType = bytes.subarray(4, 8).toString('ascii');
      if (boxType === 'ftyp' || boxType === 'styp' || boxType === 'moof' || boxType === 'moov') {
        if (baseMime === 'audio/3gpp' || baseMime === 'audio/3gpp2') {
          return { mimeType: 'audio/3gpp', extension: '.3gp', magicMatched: true };
        }
        return { mimeType: 'audio/mp4', extension: '.m4a', magicMatched: true };
      }
    }
    if (bytes.length >= 4 && bytes.subarray(0, 4).toString('ascii') === 'caff') {
      return { mimeType: 'audio/x-caf', extension: '.caf', magicMatched: true };
    }
    if (
      (bytes.length >= 4 && bytes.subarray(0, 4).toString('ascii') === 'ADIF') ||
      (bytes.length >= 7 &&
        bytes[0] === 0xff &&
        (bytes[1]! & 0xf6) === 0xf0 &&
        ((bytes[2]! >> 2) & 0x0f) !== 0x0f)
    ) {
      return { mimeType: 'audio/aac', extension: '.aac', magicMatched: true };
    }
    if (bytes.length >= 4 && bytes.subarray(0, 4).toString('ascii') === 'OggS') {
      return { mimeType: 'audio/ogg', extension: '.ogg', magicMatched: true };
    }
    if (
      bytes.length >= 4 &&
      bytes[0] === 0x1a &&
      bytes[1] === 0x45 &&
      bytes[2] === 0xdf &&
      bytes[3] === 0xa3
    ) {
      return { mimeType: 'audio/webm', extension: '.webm', magicMatched: true };
    }
    if (
      (bytes.length >= 3 && bytes.subarray(0, 3).toString('ascii') === 'ID3') ||
      (bytes.length >= 4 &&
        bytes[0] === 0xff &&
        (bytes[1]! & 0xe0) === 0xe0 &&
        (bytes[1]! & 0x06) !== 0x00)
    ) {
      return { mimeType: 'audio/mpeg', extension: '.mp3', magicMatched: true };
    }
  }

  switch (baseMime) {
    case 'audio/wav':
    case 'audio/x-wav':
    case 'audio/wave':
    case 'audio/vnd.wave':
      return { mimeType: 'audio/wav', extension: '.wav', magicMatched: false };
    case 'audio/mp4':
    case 'audio/x-m4a':
    case 'audio/m4a':
    case 'video/mp4':
      return { mimeType: 'audio/mp4', extension: '.m4a', magicMatched: false };
    case 'audio/aac':
    case 'audio/x-aac':
    case 'audio/aacp':
      return { mimeType: 'audio/aac', extension: '.aac', magicMatched: false };
    case 'audio/caf':
    case 'audio/x-caf':
      return { mimeType: 'audio/x-caf', extension: '.caf', magicMatched: false };
    case 'audio/3gpp':
    case 'audio/3gpp2':
      return { mimeType: 'audio/3gpp', extension: '.3gp', magicMatched: false };
    case 'audio/ogg':
      return { mimeType: 'audio/ogg', extension: '.ogg', magicMatched: false };
    case 'audio/mpeg':
    case 'audio/mp3':
      return { mimeType: 'audio/mpeg', extension: '.mp3', magicMatched: false };
    case 'audio/webm':
    default:
      return { mimeType: 'audio/webm', extension: '.webm', magicMatched: false };
  }
}

export function resolveUploadedSpeechAudioMeta(
  bytes: Buffer,
  rawMimeType?: string | null,
): SniffedSpeechAudioMeta {
  const baseMime = extractBaseMimeType(rawMimeType);
  if (!ALLOWED_SPEECH_UPLOAD_MIMES.has(baseMime)) {
    throw new ApiError('UNSUPPORTED_MEDIA', 415);
  }
  return sniffAudioContainerAndExtension(bytes, baseMime);
}

export function isRiffAudioPayload(bytes: Buffer): boolean {
  return (
    Buffer.isBuffer(bytes) &&
    bytes.length >= 4 &&
    bytes.subarray(0, 4).toString('ascii') === 'RIFF'
  );
}

export function tryInspectWavDurationSeconds(bytes: Buffer): number | null {
  if (!Buffer.isBuffer(bytes) || bytes.length < 44) return null;
  if (bytes.subarray(0, 4).toString('ascii') !== 'RIFF') return null;
  if (bytes.subarray(8, 12).toString('ascii') !== 'WAVE') return null;

  const riffSize = bytes.readUInt32LE(4);
  const riffEnd = 8 + riffSize;
  if (
    riffSize < 36 ||
    !Number.isSafeInteger(riffEnd) ||
    riffEnd > bytes.length ||
    bytes.length - riffEnd > 64
  ) {
    return null;
  }
  const containerEnd = bytes.length - riffEnd <= 8 ? bytes.length : riffEnd;

  let offset = 12;
  let hasFmt = false;
  let byteRate = 0;
  let blockAlign = 0;
  let dataSize: number | null = null;
  let trailingAfterData = 0;

  while (offset < containerEnd) {
    if (offset + 8 > containerEnd) return null;
    const chunkId = bytes.subarray(offset, offset + 4).toString('ascii');
    const chunkSize = bytes.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;
    const bodyEnd = bodyStart + chunkSize;
    if (!Number.isSafeInteger(bodyEnd) || bodyEnd > containerEnd) return null;

    if (chunkId === 'fmt ') {
      if (hasFmt || (chunkSize !== 16 && chunkSize !== 18 && chunkSize !== 40)) {
        return null;
      }
      const audioFormat = bytes.readUInt16LE(bodyStart);
      const channels = bytes.readUInt16LE(bodyStart + 2);
      const sampleRate = bytes.readUInt32LE(bodyStart + 4);
      const fmtByteRate = bytes.readUInt32LE(bodyStart + 8);
      const fmtBlockAlign = bytes.readUInt16LE(bodyStart + 12);
      const bitsPerSample = bytes.readUInt16LE(bodyStart + 14);

      const validFormat =
        (audioFormat === 1 &&
          (bitsPerSample === 8 ||
            bitsPerSample === 16 ||
            bitsPerSample === 24 ||
            bitsPerSample === 32)) ||
        (audioFormat === 3 && (bitsPerSample === 32 || bitsPerSample === 64));
      if (!validFormat) return null;
      if (channels < 1 || channels > 8) return null;
      if (sampleRate < 4000 || sampleRate > 384000) return null;
      const expectedBlockAlign = channels * (bitsPerSample / 8);
      const expectedByteRate = sampleRate * expectedBlockAlign;
      if (fmtBlockAlign !== expectedBlockAlign || fmtByteRate !== expectedByteRate) {
        return null;
      }
      hasFmt = true;
      blockAlign = fmtBlockAlign;
      byteRate = fmtByteRate;
    } else if (chunkId === 'data') {
      if (!hasFmt || dataSize !== null || chunkSize <= 0) return null;
      dataSize = chunkSize;
    } else if (dataSize !== null) {
      trailingAfterData += 8 + chunkSize + (chunkSize & 1);
      if (trailingAfterData > 65_536) return null;
    }

    const pad = chunkSize & 1;
    offset = bodyEnd < containerEnd ? bodyEnd + pad : bodyEnd;
  }

  if (!hasFmt || dataSize === null || dataSize <= 0 || blockAlign <= 0 || byteRate <= 0) {
    return null;
  }
  if (dataSize % blockAlign !== 0) {
    return null;
  }
  return dataSize / byteRate;
}

export function validateVoiceSampleWav16kMono(bytes: Buffer): VerifiedWav16kMono {
  if (!Buffer.isBuffer(bytes)) {
    throw new ApiError('INVALID_AUDIO', 422, 'VOICE_SAMPLE_WAV_INVALID', 'VOICE_SAMPLE_WAV_INVALID');
  }
  if (bytes.length > MAX_AUDIO_BYTES) {
    throw new ApiError('PAYLOAD_TOO_LARGE', 413);
  }
  if (bytes.length < 44) {
    throw new ApiError('INVALID_AUDIO', 422, 'VOICE_SAMPLE_WAV_INVALID', 'VOICE_SAMPLE_WAV_INVALID');
  }
  if (
    bytes.subarray(0, 4).toString('ascii') !== 'RIFF' ||
    bytes.subarray(8, 12).toString('ascii') !== 'WAVE'
  ) {
    throw new ApiError('INVALID_AUDIO', 422, 'NOT_RIFF_WAVE', 'NOT_RIFF_WAVE');
  }

  const riffSize = bytes.readUInt32LE(4);
  const riffEnd = 8 + riffSize;
  if (
    riffSize < 36 ||
    !Number.isSafeInteger(riffEnd) ||
    riffEnd > bytes.length ||
    bytes.length - riffEnd > 64
  ) {
    throw new ApiError('INVALID_AUDIO', 422, 'VOICE_SAMPLE_WAV_INVALID', 'VOICE_SAMPLE_WAV_INVALID');
  }

  let offset = 12;
  let audioFormat = 0;
  let channels = 0;
  let sampleRate = 0;
  let byteRate = 0;
  let blockAlign = 0;
  let bitsPerSample = 0;
  let hasFmt = false;
  let dataStart = -1;
  let dataSize = 0;
  let nonAudioBytes = 0;
  let trailingBytesAfterData = 0;

  while (offset < riffEnd) {
    if (offset + 8 > riffEnd) {
      throw new ApiError('INVALID_AUDIO', 422, 'VOICE_SAMPLE_WAV_INVALID', 'VOICE_SAMPLE_WAV_INVALID');
    }
    const chunkId = bytes.subarray(offset, offset + 4).toString('ascii');
    const chunkSize = bytes.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;
    const bodyEnd = bodyStart + chunkSize;
    if (!Number.isSafeInteger(bodyEnd) || bodyEnd > riffEnd) {
      throw new ApiError('INVALID_AUDIO', 422, 'VOICE_SAMPLE_WAV_INVALID', 'VOICE_SAMPLE_WAV_INVALID');
    }
    if (chunkId === 'fmt ') {
      if (hasFmt || (chunkSize !== 16 && chunkSize !== 18 && chunkSize !== 40)) {
        throw new ApiError('INVALID_AUDIO', 422, 'VOICE_SAMPLE_WAV_INVALID', 'VOICE_SAMPLE_WAV_INVALID');
      }
      audioFormat = bytes.readUInt16LE(bodyStart);
      channels = bytes.readUInt16LE(bodyStart + 2);
      sampleRate = bytes.readUInt32LE(bodyStart + 4);
      byteRate = bytes.readUInt32LE(bodyStart + 8);
      blockAlign = bytes.readUInt16LE(bodyStart + 12);
      bitsPerSample = bytes.readUInt16LE(bodyStart + 14);
      hasFmt = true;
    } else if (chunkId === 'data') {
      if (!hasFmt || dataStart >= 0 || chunkSize <= 0 || chunkSize % 2 !== 0) {
        throw new ApiError('INVALID_AUDIO', 422, 'VOICE_SAMPLE_WAV_INVALID', 'VOICE_SAMPLE_WAV_INVALID');
      }
      dataStart = bodyStart;
      dataSize = chunkSize;
    } else {
      const span = 8 + chunkSize + (chunkSize & 1);
      nonAudioBytes += span;
      if (dataStart >= 0) {
        trailingBytesAfterData += span;
      }
      if (trailingBytesAfterData > 65_536 || nonAudioBytes > 65_536) {
        throw new ApiError('INVALID_AUDIO', 422, 'VOICE_SAMPLE_WAV_INVALID', 'VOICE_SAMPLE_WAV_INVALID');
      }
    }
    const pad = chunkSize & 1;
    offset = bodyEnd < riffEnd ? bodyEnd + pad : bodyEnd;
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
  if (blockAlign !== 2 || byteRate !== 32000) {
    throw new ApiError('INVALID_AUDIO', 422, 'VOICE_SAMPLE_WAV_INVALID', 'VOICE_SAMPLE_WAV_INVALID');
  }

  const bytesPerFrame = 2;
  const frameCount = dataSize / bytesPerFrame;
  const durationSeconds = frameCount / sampleRate;
  if (durationSeconds < 0.15) {
    throw new ApiError('INVALID_AUDIO', 422, 'AUDIO_TOO_SHORT', 'AUDIO_TOO_SHORT');
  }
  if (durationSeconds > 30.0) {
    throw new ApiError('INVALID_AUDIO', 422, 'AUDIO_TOO_LONG', 'AUDIO_TOO_LONG');
  }

  let sumSq = 0;
  let peakAbs = 0;
  let clippedSamples = 0;
  for (let i = 0; i < frameCount; i += 1) {
    const sample = bytes.readInt16LE(dataStart + i * 2) / 32768.0;
    sumSq += sample * sample;
    const absVal = Math.abs(sample);
    if (absVal > peakAbs) peakAbs = absVal;
    if (absVal >= 0.99) clippedSamples += 1;
  }
  const rms = frameCount > 0 ? Math.sqrt(sumSq / frameCount) : 0;
  if (rms < 0.0005) {
    throw new ApiError('INVALID_AUDIO', 422, 'SILENT_AUDIO', 'SILENT_AUDIO');
  }

  const clippingRatio =
    frameCount > 0 ? Math.round((clippedSamples / frameCount) * 10000) / 10000 : 0;
  if (clippingRatio > 0.12) {
    throw new ApiError('INVALID_AUDIO', 422, 'CLIPPED_AUDIO', 'CLIPPED_AUDIO');
  }

  const winSamples = Math.min(frameCount, 320); // 20 ms @ 16 kHz
  const hopSamples = 160; // 10 ms @ 16 kHz
  const winRmsList: number[] = [];
  if (winSamples > 0) {
    for (let start = 0; start + winSamples <= frameCount; start += hopSamples) {
      let wSq = 0;
      for (let k = 0; k < winSamples; k += 1) {
        const s = bytes.readInt16LE(dataStart + (start + k) * 2) / 32768.0;
        wSq += s * s;
      }
      winRmsList.push(Math.sqrt(wSq / winSamples));
    }
  }
  if (winRmsList.length === 0) {
    winRmsList.push(rms);
  }

  const sortedWinRms = [...winRmsList].sort((a, b) => a - b);
  const p95Rms = lerpPercentile(sortedWinRms, 0.95);
  const p10Rms = lerpPercentile(sortedWinRms, 0.1);
  const peakDbFs = Math.min(0, Math.round(20 * Math.log10(Math.max(1e-5, peakAbs)) * 100) / 100);
  const snrDb =
    Math.round(20 * Math.log10(Math.max(1e-5, p95Rms) / Math.max(1e-5, p10Rms)) * 100) / 100;

  const activeThreshold = Math.max(0.004, 0.12 * p95Rms);
  let activeWinCount = 0;
  let firstActiveWin = -1;
  let lastActiveWin = -1;
  for (let w = 0; w < winRmsList.length; w += 1) {
    if (winRmsList[w]! >= activeThreshold) {
      activeWinCount += 1;
      if (firstActiveWin < 0) firstActiveWin = w;
      lastActiveWin = w;
    }
  }

  const totalDurationMs = Math.round(durationSeconds * 1000);
  const hopMs = (hopSamples / sampleRate) * 1000;
  const winMs = (winSamples / sampleRate) * 1000;
  const activeSpeechMs =
    activeWinCount > 0
      ? Math.min(totalDurationMs, Math.round((activeWinCount - 1) * hopMs + winMs))
      : 0;
  const leadingSilenceMs =
    firstActiveWin >= 0
      ? Math.min(totalDurationMs, Math.round(firstActiveWin * hopMs))
      : totalDurationMs;
  const lastActiveEndSample =
    lastActiveWin >= 0 ? Math.min(frameCount, lastActiveWin * hopSamples + winSamples) : 0;
  const trailingSilenceMs =
    lastActiveWin >= 0
      ? Math.max(0, Math.round(((frameCount - lastActiveEndSample) / sampleRate) * 1000))
      : 0;

  if (durationSeconds > 0.2 && activeSpeechMs < 80 && activeWinCount <= 6) {
    throw new ApiError('INVALID_AUDIO', 422, 'NO_ACTIVE_SPEECH', 'NO_ACTIVE_SPEECH');
  }

  const warnings: VoiceSampleQcWarningType[] = [];
  if (snrDb < 12) {
    warnings.push('WARN_LOW_SNR');
  }
  if (peakDbFs < -24 || rms < 0.015) {
    warnings.push('WARN_TOO_QUIET');
  }
  if (leadingSilenceMs < 20 || trailingSilenceMs < 20) {
    warnings.push('WARN_EDGE_TRUNCATED');
  }
  if (clippingRatio > 0.001) {
    warnings.push('WARN_CLIPPING');
  }

  const qc = VoiceSampleQcSchema.parse({
    peakDbFs,
    snrDb,
    clippingRatio,
    activeSpeechMs,
    leadingSilenceMs,
    trailingSilenceMs,
    warnings,
  });

  return {
    sampleRate,
    channels,
    bitsPerSample,
    frameCount,
    durationSeconds: Math.round(durationSeconds * 1000) / 1000,
    rms,
    byteSize: bytes.length,
    qc,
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

export function formatVoiceSampleResponse(
  row: VoiceSampleRowLike,
  qc?: VoiceSampleQcType,
): VoiceSampleResponseType {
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
    ...(qc ? { qc } : {}),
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
  deleteS3Object?: (key: string) => Promise<void>;
}): Promise<VoiceSampleResponseType> {
  const baseMime = extractBaseMimeType(params.mimeType);
  const allowEmptyRiffHeader = baseMime === '' && isRiffAudioPayload(params.bytes);
  if (!ALLOWED_VOICE_SAMPLE_WAV_MIMES.has(baseMime) && !allowEmptyRiffHeader) {
    throw new ApiError('UNSUPPORTED_MEDIA', 415);
  }
  const wavMeta = validateVoiceSampleWav16kMono(params.bytes);
  if (!params.delegate?.findUnique || (!params.delegate.updateMany && !params.delegate.update)) {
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

  const tmpPath = `${targetAbs}.${randomUUID()}.tmp`;
  await mkdir(dirname(targetAbs), { recursive: true });
  await writeFile(tmpPath, params.bytes, { mode: 0o600 });

  const relativeObjectKey = posix.join(
    '.local',
    'voice-samples',
    existing.speakerId,
    `${existing.id}.wav`,
  );
  const s3Key = `voice-samples/${existing.speakerId}/${existing.id}.wav`;
  const sha256 = createHash('sha256').update(params.bytes).digest('hex');
  let s3Uploaded = false;

  try {
    if (params.putS3Object && typeof params.delegate.updateMany !== 'function') {
      try {
        await params.putS3Object(s3Key, params.bytes, sha256);
        s3Uploaded = true;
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
      await rename(tmpPath, targetAbs);
      if (params.putS3Object) {
        try {
          await params.putS3Object(s3Key, params.bytes, sha256);
          s3Uploaded = true;
        } catch {
          // Local `.local/voice-samples/` storage is authoritative for offline evaluation when S3/MinIO is absent.
        }
      }
      const refreshed = await params.delegate
        .findUnique({ where: { id: existing.id } })
        .catch(() => null);
      return formatVoiceSampleResponse(
        refreshed ?? {
          ...existing,
          objectKey: relativeObjectKey,
          byteSize: wavMeta.byteSize,
          durationSeconds: wavMeta.durationSeconds,
        },
        wavMeta.qc,
      );
    }

    if (!params.delegate.update) {
      throw new ApiError('STORAGE_UNAVAILABLE', 503);
    }
    const updated = await params.delegate.update({
      where: { id: existing.id },
      data: {
        objectKey: relativeObjectKey,
        byteSize: wavMeta.byteSize,
        durationSeconds: wavMeta.durationSeconds,
      },
    });
    await rename(tmpPath, targetAbs);
    return formatVoiceSampleResponse(updated, wavMeta.qc);
  } catch (error) {
    await unlink(tmpPath).catch(() => undefined);
    if (s3Uploaded && !(error instanceof ApiError && error.status === 409)) {
      await params.deleteS3Object?.(s3Key).catch(() => undefined);
    }
    throw error;
  }
}

function hasUploadedVoiceSampleAudio(row: VoiceSampleRowLike): boolean {
  return Boolean(
    row.objectKey &&
      typeof row.byteSize === 'number' &&
      row.byteSize > 0 &&
      typeof row.durationSeconds === 'number' &&
      row.durationSeconds > 0,
  );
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
  const seenCoverageKeys = new Set<string>();
  const selectedIndices = new Set<number>();

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]!;
    bySpeaker[row.speakerId] = (bySpeaker[row.speakerId] ?? 0) + 1;
    byPairGroup[row.pairGroup] = (byPairGroup[row.pairGroup] ?? 0) + 1;
    byKind[row.kind] = (byKind[row.kind] ?? 0) + 1;
    const hasAudio = hasUploadedVoiceSampleAudio(row);
    if (hasAudio) {
      uploadedAudioCount += 1;
      if (maxItems !== undefined && maxItems > 0 && rows.length > maxItems && selectedIndices.size < maxItems) {
        const cleanWord = row.word.normalize('NFC').trim().toLocaleLowerCase('vi-VN');
        if (cleanWord) {
          const coverageKey = `${row.pairGroup.trim().toLowerCase()}::${cleanWord}`;
          if (!seenCoverageKeys.has(coverageKey)) {
            seenCoverageKeys.add(coverageKey);
            selectedIndices.add(i);
          }
        }
      }
    }
  }

  let items: VoiceSampleResponseType[];
  if (maxItems === undefined || rows.length <= maxItems) {
    items = rows.map(row => formatVoiceSampleResponse(row));
  } else if (maxItems <= 0) {
    items = [];
  } else {
    for (let i = 0; i < rows.length && selectedIndices.size < maxItems; i += 1) {
      selectedIndices.add(i);
    }
    items = [...selectedIndices]
      .sort((a, b) => a - b)
      .map(idx => formatVoiceSampleResponse(rows[idx]!));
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
  const detectedAudio = sniffAudioContainerAndExtension(params.audioBytes, params.mimeType);

  const form = new FormData();
  form.append(
    'file',
    new Blob([new Uint8Array(params.audioBytes)], { type: detectedAudio.mimeType }),
    `pronunciation-score${detectedAudio.extension}`,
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
    mimeType: detectedAudio.mimeType,
    fileName: `pronunciation-score-fallback${detectedAudio.extension}`,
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

function canonicalPhraseKey(raw: string): string {
  const clean = normalizeVietnameseText(raw).toLocaleLowerCase('vi-VN');
  return canonicalizeVietnameseTextOrthography(clean) || clean;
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
  maxDurationSeconds?: number;
}): Promise<PronunciationScoreResponseType> {
  const effectiveMaxDurationSeconds =
    typeof params.maxDurationSeconds === 'number' &&
    Number.isFinite(params.maxDurationSeconds) &&
    params.maxDurationSeconds > 0
      ? params.maxDurationSeconds
      : 3.0;
  const maxAllowedDur = effectiveMaxDurationSeconds + 0.15;
  const wavDur = tryInspectWavDurationSeconds(params.audioBytes);
  if (isRiffAudioPayload(params.audioBytes) && wavDur === null) {
    throw new ApiError('INVALID_AUDIO', 422, 'INVALID_AUDIO', 'INVALID_AUDIO');
  }
  if (wavDur !== null && wavDur > maxAllowedDur) {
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
  const detectedAudio = sniffAudioContainerAndExtension(params.audioBytes, params.mimeType);

  const form = new FormData();
  form.append(
    'file',
    new Blob([new Uint8Array(params.audioBytes)], { type: detectedAudio.mimeType }),
    `pronunciation-quick${detectedAudio.extension}`,
  );
  form.append('candidates', JSON.stringify(params.candidates));
  if (explicitTargetNorm) {
    form.append('target_text', explicitTargetNorm);
  }
  form.append('learner_profile', params.learnerProfile);
  form.append('max_duration_seconds', String(effectiveMaxDurationSeconds));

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
      const parsed = normalizeUpstreamPronunciationPayload(
        json,
        primaryTarget,
        params.learnerProfile,
      );
      if (parsed.matchedTarget) {
        const canonIdx = params.candidates.findIndex(
          c => canonicalPhraseKey(c) === canonicalPhraseKey(parsed.matchedTarget!),
        );
        if (canonIdx >= 0 && (parsed.matchedIndex === undefined || parsed.matchedIndex < 0)) {
          return PronunciationScoreResponse.parse({
            ...parsed,
            matchedTarget: params.candidates[canonIdx]!,
            matchedIndex: canonIdx,
          });
        }
      }
      return parsed;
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
    const key = canonicalPhraseKey(norm);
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
      const foilKey = canonicalPhraseKey(normFoil);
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
        new Blob([new Uint8Array(params.audioBytes)], { type: detectedAudio.mimeType }),
        `pronunciation-quick-fallback${detectedAudio.extension}`,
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
        const rawKey = normalizeVietnameseText(entry.text).toLocaleLowerCase('vi-VN');
        lpByKey.set(rawKey, entry.meanLogProb);
        const canonKey = canonicalPhraseKey(entry.text);
        if (canonKey && !lpByKey.has(canonKey)) {
          lpByKey.set(canonKey, entry.meanLogProb);
        }
      }
    }

    const speechOk = cData.quality.code === 'OK' && cData.quality.speechDetected;
    const transcriptNorm = normalizeVietnameseText(cData.transcript ?? '').toLocaleLowerCase('vi-VN');
    const transcriptCanon = canonicalPhraseKey(cData.transcript ?? '');
    const rankedAll = scoredCandidates
      .map(text => {
        const rawKey = text.toLocaleLowerCase('vi-VN');
        const key = canonicalPhraseKey(text);
        const lp = lpByKey.get(rawKey) ?? lpByKey.get(key);
        return { text, key, lp: lp ?? -99 };
      })
      .sort((a, b) => b.lp - a.lp);

    const top = rankedAll[0]!;
    const runnerUp = rankedAll[1] ?? null;
    const topMargin = runnerUp && top.lp > -90 && runnerUp.lp > -90 ? top.lp - runnerUp.lp : 0;
    const extraFoilKey = extraFoil ? canonicalPhraseKey(extraFoil) : null;
    const primaryKey = canonicalPhraseKey(primaryTarget);

    let overallVerdict: PronunciationVerdictType = 'UNCLEAR';
    let matchedTarget: string | null = null;
    let effectiveTarget = primaryTarget;
    let heardText = cData.transcript ?? '';

    if (speechOk) {
      const exactTranscriptCand =
        transcriptNorm.length > 0
          ? (params.candidates.find(c => {
              const cl = normalizeVietnameseText(c).toLocaleLowerCase('vi-VN');
              return (
                cl === transcriptNorm ||
                (transcriptCanon.length > 0 && canonicalPhraseKey(c) === transcriptCanon)
              );
            }) ?? null)
          : null;
      const topCardMatch =
        params.candidates.find(c => canonicalPhraseKey(c) === top.key) ?? null;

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
        if (
          explicitTargetNorm &&
          top.key !== primaryKey &&
          !params.candidates.some(c => canonicalPhraseKey(c) === primaryKey)
        ) {
          const primaryLp =
            lpByKey.get(primaryTarget.toLocaleLowerCase('vi-VN')) ??
            lpByKey.get(primaryKey) ??
            -99;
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
      const rawKey = text.toLocaleLowerCase('vi-VN');
      const key = canonicalPhraseKey(text);
      const lp = lpByKey.get(rawKey) ?? lpByKey.get(key) ?? -10;
      const verdict: PronunciationVerdictType =
        matchedTarget && canonicalPhraseKey(matchedTarget) === key
          ? 'CORRECT'
          : overallVerdict === 'CONFUSED' && key === canonicalPhraseKey(effectiveTarget)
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
            c =>
              c.toLocaleLowerCase('vi-VN') === matchedTarget!.toLocaleLowerCase('vi-VN') ||
              canonicalPhraseKey(c) === canonicalPhraseKey(matchedTarget!),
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
    mimeType: detectedAudio.mimeType,
    fileName: `pronunciation-quick-fallback${detectedAudio.extension}`,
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
  const transcriptCanon = canonicalPhraseKey(speech.transcript ?? '');
  const matchedCand =
    transcriptNorm.length > 0
      ? (params.candidates.find(c => {
          const cl = normalizeVietnameseText(c).toLocaleLowerCase('vi-VN');
          return (
            cl === transcriptNorm ||
            (transcriptCanon.length > 0 && canonicalPhraseKey(c) === transcriptCanon)
          );
        }) ?? null)
      : null;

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
    matchedIndex: matchedTarget
      ? params.candidates.findIndex(
          c =>
            c === matchedTarget ||
            c.toLocaleLowerCase('vi-VN') === matchedTarget.toLocaleLowerCase('vi-VN') ||
            canonicalPhraseKey(c) === canonicalPhraseKey(matchedTarget),
        )
      : -1,
    targetText: effectiveTarget,
    learnerProfile: params.learnerProfile,
    calibrated: false,
  });
}

export type CalibratedPronunciationProbeResult =
  | { kind: 'CALIBRATED'; score: PronunciationScoreResponseType }
  | { kind: 'FALLBACK' }
  | { kind: 'INVALID_AUDIO'; reasonCode?: string }
  | { kind: 'MODEL_BUSY' };

function cleanPhraseForPronunciationProbe(raw: string): string {
  return normalizeVietnameseText(raw)
    .replace(/[^\p{L}\p{N}\p{M}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function handleCalibratedProbeResponse(
  res: Response,
  fallbackTargetText: string,
  learnerProfile: LearnerProfileType,
): Promise<CalibratedPronunciationProbeResult> {
  if (res.status === 200) {
    const rawJson = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (
      !rawJson ||
      typeof rawJson !== 'object' ||
      !Array.isArray(rawJson.syllables) ||
      (typeof rawJson.overallVerdict !== 'string' && typeof rawJson.verdict !== 'string')
    ) {
      return { kind: 'FALLBACK' };
    }
    try {
      const normalized = normalizeUpstreamPronunciationPayload(
        rawJson,
        fallbackTargetText,
        learnerProfile,
      );
      if (normalized.calibrated === true) {
        return { kind: 'CALIBRATED', score: normalized };
      }
    } catch {
      return { kind: 'FALLBACK' };
    }
    return { kind: 'FALLBACK' };
  }

  if (res.status === 422) {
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
            : undefined;
    if (upstreamCode === 'AUDIO_TOO_LONG' || upstreamCode === 'QUICK_AUDIO_TOO_LONG') {
      return { kind: 'FALLBACK' };
    }
    return { kind: 'INVALID_AUDIO', reasonCode: upstreamCode };
  }

  if (res.status === 503) {
    const errBody = (await res.json().catch(() => null)) as { code?: unknown } | null;
    if (errBody?.code === 'MODEL_BUSY') {
      return { kind: 'MODEL_BUSY' };
    }
    return { kind: 'FALLBACK' };
  }

  await res.arrayBuffer().catch(() => undefined);
  return { kind: 'FALLBACK' };
}

export async function tryCallCalibratedPronunciationScore(params: {
  speechBase: string;
  audioBytes: Buffer;
  mimeType: string;
  targetText: string;
  learnerProfile: LearnerProfileType;
  ageBand?: AgeBandType;
  correlationId: string;
  timeoutMs: number;
}): Promise<CalibratedPronunciationProbeResult> {
  const cleanTarget = cleanPhraseForPronunciationProbe(params.targetText);
  if (!cleanTarget || cleanTarget.length > 160 || !analyzeVietnameseText(cleanTarget).valid) {
    return { kind: 'FALLBACK' };
  }
  const effectiveTimeoutMs = Math.min(Math.max(250, params.timeoutMs), 8_500);
  const detectedAudio = sniffAudioContainerAndExtension(params.audioBytes, params.mimeType);
  const form = new FormData();
  form.append(
    'file',
    new Blob([new Uint8Array(params.audioBytes)], { type: detectedAudio.mimeType }),
    `pronunciation-score${detectedAudio.extension}`,
  );
  form.append('target_text', cleanTarget);
  form.append('learner_profile', params.learnerProfile);
  if (params.ageBand) {
    form.append('age_band', params.ageBand);
  }

  try {
    const res = await fetch(`${params.speechBase}/pronunciation/score`, {
      method: 'POST',
      body: form,
      headers: { 'X-Correlation-ID': params.correlationId },
      signal: AbortSignal.timeout(effectiveTimeoutMs),
    });
    return await handleCalibratedProbeResponse(res, cleanTarget, params.learnerProfile);
  } catch {
    return { kind: 'FALLBACK' };
  }
}

export async function tryCallCalibratedPronunciationQuick(params: {
  speechBase: string;
  audioBytes: Buffer;
  mimeType: string;
  candidates: readonly string[];
  targetText?: string | null;
  sendTargetText?: boolean;
  learnerProfile: LearnerProfileType;
  ageBand?: AgeBandType;
  correlationId: string;
  timeoutMs: number;
  maxDurationSeconds?: number;
}): Promise<CalibratedPronunciationProbeResult> {
  const cleanCandidates: string[] = [];
  const seenLower = new Set<string>();
  for (const cand of params.candidates) {
    if (cleanCandidates.length >= 6) break;
    const norm = cleanPhraseForPronunciationProbe(cand);
    if (!norm || norm.length > 120 || !analyzeVietnameseText(norm).valid) continue;
    const key = canonicalPhraseKey(norm);
    if (seenLower.has(key)) continue;
    seenLower.add(key);
    cleanCandidates.push(norm);
  }
  const cleanTarget = params.targetText
    ? cleanPhraseForPronunciationProbe(params.targetText)
    : '';
  if (
    cleanCandidates.length === 0 &&
    (!cleanTarget || cleanTarget.length > 120 || !analyzeVietnameseText(cleanTarget).valid)
  ) {
    return { kind: 'FALLBACK' };
  }
  if (cleanCandidates.length === 0 && cleanTarget) {
    cleanCandidates.push(cleanTarget);
  }

  const wavDur = tryInspectWavDurationSeconds(params.audioBytes);
  if (isRiffAudioPayload(params.audioBytes) && wavDur === null) {
    return { kind: 'INVALID_AUDIO', reasonCode: 'INVALID_AUDIO' };
  }
  if (
    typeof params.maxDurationSeconds === 'number' &&
    Number.isFinite(params.maxDurationSeconds) &&
    params.maxDurationSeconds > 0 &&
    wavDur !== null &&
    wavDur > params.maxDurationSeconds + 0.15
  ) {
    return { kind: 'FALLBACK' };
  }

  const primaryTarget =
    cleanTarget && analyzeVietnameseText(cleanTarget).valid ? cleanTarget : cleanCandidates[0]!;
  const maxCapMs =
    typeof params.maxDurationSeconds === 'number' && params.maxDurationSeconds > 5 ? 8_500 : 4_500;
  const effectiveTimeoutMs = Math.min(Math.max(250, params.timeoutMs), maxCapMs);
  const detectedAudio = sniffAudioContainerAndExtension(params.audioBytes, params.mimeType);

  const form = new FormData();
  form.append(
    'file',
    new Blob([new Uint8Array(params.audioBytes)], { type: detectedAudio.mimeType }),
    `pronunciation-quick${detectedAudio.extension}`,
  );
  form.append('candidates', JSON.stringify(cleanCandidates));
  if (params.sendTargetText && cleanTarget && analyzeVietnameseText(cleanTarget).valid) {
    form.append('target_text', cleanTarget);
  }
  form.append('learner_profile', params.learnerProfile);
  if (params.ageBand) {
    form.append('age_band', params.ageBand);
  }
  if (
    typeof params.maxDurationSeconds === 'number' &&
    Number.isFinite(params.maxDurationSeconds) &&
    params.maxDurationSeconds > 0
  ) {
    form.append('max_duration_seconds', String(params.maxDurationSeconds));
  }

  try {
    const res = await fetch(`${params.speechBase}/pronunciation/quick`, {
      method: 'POST',
      body: form,
      headers: { 'X-Correlation-ID': params.correlationId },
      signal: AbortSignal.timeout(effectiveTimeoutMs),
    });
    return await handleCalibratedProbeResponse(res, primaryTarget, params.learnerProfile);
  } catch {
    return { kind: 'FALLBACK' };
  }
}

const PRON_VOWEL_TONE_TABLE: Readonly<Record<string, Readonly<Record<VietnameseTone, string>>>> = {
  a: { ngang: 'a', huyền: 'à', sắc: 'á', hỏi: 'ả', ngã: 'ã', nặng: 'ạ' },
  ă: { ngang: 'ă', huyền: 'ằ', sắc: 'ắ', hỏi: 'ẳ', ngã: 'ẵ', nặng: 'ặ' },
  â: { ngang: 'â', huyền: 'ầ', sắc: 'ấ', hỏi: 'ẩ', ngã: 'ẫ', nặng: 'ậ' },
  e: { ngang: 'e', huyền: 'è', sắc: 'é', hỏi: 'ẻ', ngã: 'ẽ', nặng: 'ẹ' },
  ê: { ngang: 'ê', huyền: 'ề', sắc: 'ế', hỏi: 'ể', ngã: 'ễ', nặng: 'ệ' },
  i: { ngang: 'i', huyền: 'ì', sắc: 'í', hỏi: 'ỉ', ngã: 'ĩ', nặng: 'ị' },
  o: { ngang: 'o', huyền: 'ò', sắc: 'ó', hỏi: 'ỏ', ngã: 'õ', nặng: 'ọ' },
  ô: { ngang: 'ô', huyền: 'ồ', sắc: 'ố', hỏi: 'ổ', ngã: 'ỗ', nặng: 'ộ' },
  ơ: { ngang: 'ơ', huyền: 'ờ', sắc: 'ớ', hỏi: 'ở', ngã: 'ỡ', nặng: 'ợ' },
  u: { ngang: 'u', huyền: 'ù', sắc: 'ú', hỏi: 'ủ', ngã: 'ũ', nặng: 'ụ' },
  ư: { ngang: 'ư', huyền: 'ừ', sắc: 'ứ', hỏi: 'ử', ngã: 'ữ', nặng: 'ự' },
  y: { ngang: 'y', huyền: 'ỳ', sắc: 'ý', hỏi: 'ỷ', ngã: 'ỹ', nặng: 'ỵ' },
};

function g2pInitialToOrthographic(rawInitial: string, rime: string): string {
  const ini = rawInitial.trim().toLowerCase();
  if (!ini || ini === '∅') return '';
  if (ini === 'd_') return 'đ';
  if (ini === 'f') return 'ph';
  if (ini === 'z') return 'd';
  const isFront = /^[eêi]/u.test(rime);
  if (ini === 'k') return isFront ? 'k' : 'c';
  if (ini === 'ng') return isFront ? 'ngh' : 'ng';
  if (ini === 'g') return isFront ? 'gh' : 'g';
  return ini;
}

export function applyVietnameseToneToTonelessRime(rawRime: string, toneName: string): string {
  let rime = rawRime.trim().toLowerCase().replace(/^-/, '');
  if (!rime) return '';
  if (rime.endsWith('-w')) rime = `${rime.slice(0, -2)}o`;
  else if (rime.endsWith('-j')) rime = `${rime.slice(0, -2)}i`;
  else rime = rime.replace(/-(ch|ng|nh|c|m|n|p|t)$/u, '$1');

  const validTones: ReadonlySet<string> = new Set([
    'ngang',
    'huyền',
    'sắc',
    'hỏi',
    'ngã',
    'nặng',
  ]);
  const tone: VietnameseTone = validTones.has(toneName)
    ? (toneName as VietnameseTone)
    : 'ngang';
  if (tone === 'ngang') return rime;

  const chars = Array.from(rime);
  const vowelIndices: number[] = [];
  for (let idx = 0; idx < chars.length; idx += 1) {
    if (Object.prototype.hasOwnProperty.call(PRON_VOWEL_TONE_TABLE, chars[idx]!)) {
      vowelIndices.push(idx);
    }
  }
  if (vowelIndices.length === 0) return rime;

  let lastModifiedVowelIdx: number | undefined;
  for (const idx of vowelIndices) {
    if ('ăâêôơư'.includes(chars[idx]!)) {
      lastModifiedVowelIdx = idx;
    }
  }

  let targetVowelIdx = vowelIndices[0]!;
  if (lastModifiedVowelIdx !== undefined) {
    targetVowelIdx = lastModifiedVowelIdx;
  } else if (vowelIndices.length === 3) {
    targetVowelIdx = vowelIndices[1]!;
  } else if (vowelIndices.length >= 2) {
    const hasCoda = vowelIndices[vowelIndices.length - 1]! < chars.length - 1;
    targetVowelIdx = hasCoda ? vowelIndices[vowelIndices.length - 1]! : vowelIndices[0]!;
  }

  const baseChar = chars[targetVowelIdx]!;
  chars[targetVowelIdx] = PRON_VOWEL_TONE_TABLE[baseChar]?.[tone] ?? baseChar;
  return chars.join('').normalize('NFC');
}

function reconstructObservedVietnameseSyllable(params: {
  targetToken: string;
  targetParsed: ReturnType<typeof analyzeVietnameseSyllable>;
  initialOk: boolean;
  heardInitial: string;
  rimeOk: boolean;
  heardRime: string;
  toneOk: boolean;
  heardTone: string;
  foilToken?: string;
}): string {
  if (params.initialOk && params.rimeOk && params.toneOk) {
    return params.targetToken;
  }

  const effRime = params.rimeOk ? params.targetParsed.rhyme : params.heardRime || params.targetParsed.rhyme;
  const effTone = params.toneOk ? params.targetParsed.tone : params.heardTone || params.targetParsed.tone;
  const effInit = params.initialOk
    ? params.targetParsed.initial
    : g2pInitialToOrthographic(params.heardInitial, effRime);

  if (params.foilToken) {
    const fParsed = analyzeVietnameseSyllable(params.foilToken);
    if (
      fParsed.valid &&
      (params.initialOk || fParsed.initial === effInit) &&
      (params.rimeOk || fParsed.rhyme === effRime) &&
      (params.toneOk || fParsed.tone === effTone)
    ) {
      return params.foilToken;
    }
  }

  const tonedRime = applyVietnameseToneToTonelessRime(effRime, effTone);
  const candidate =
    effInit === 'qu' && /^[uùúủũụ]/u.test(tonedRime)
      ? canonicalizeVietnameseSyllableOrthography(`q${tonedRime}`.normalize('NFC'))
      : `${effInit}${tonedRime}`.normalize('NFC');
  if (candidate && analyzeVietnameseSyllable(candidate).valid) {
    return candidate;
  }
  if (params.foilToken && analyzeVietnameseSyllable(params.foilToken).valid) {
    return params.foilToken;
  }
  return params.targetToken;
}

export function mapCalibratedPronunciationToGameVoiceTurn(params: {
  pronScore: PronunciationScoreResponseType;
  targetText: string;
  acceptedAnswers: readonly string[];
  candidateFoil: string | null;
  derivedLnFoil: ReturnType<typeof deriveLnMinimalFoil>;
  ageBand: AgeBandType;
  dialectMode: DialectModeType;
  game?: 'G1' | 'G2' | 'G3';
  isFastPartial: boolean;
}): GameVoiceTurnResponseType {
  const cleanTarget = normalizeVietnameseText(params.targetText);
  const cleanComparable = (s: string) => {
    const cleaned = cleanPhraseForPronunciationProbe(s).toLocaleLowerCase('vi-VN');
    return canonicalizeVietnameseTextOrthography(cleaned) || cleaned;
  };

  const targetComparable = cleanComparable(cleanTarget);
  const acceptedSet = new Set(
    [cleanTarget, ...params.acceptedAnswers].map(cleanComparable).filter(Boolean),
  );
  const cleanFoil = params.candidateFoil ? normalizeVietnameseText(params.candidateFoil) : null;
  const foilComparable = cleanFoil ? cleanComparable(cleanFoil) : null;
  const foilIsDistinctNonTarget = Boolean(foilComparable && !acceptedSet.has(foilComparable));

  const matchedComparable = params.pronScore.matchedTarget
    ? cleanComparable(params.pronScore.matchedTarget)
    : null;
  const scoredTargetComparable = params.pronScore.targetText
    ? cleanComparable(params.pronScore.targetText)
    : targetComparable;

  const matchedAccepted =
    matchedComparable !== null &&
    acceptedSet.has(matchedComparable) &&
    params.pronScore.overallVerdict === 'CORRECT';

  const foilSelectedAsPrimary =
    foilIsDistinctNonTarget &&
    (matchedComparable === foilComparable || scoredTargetComparable === foilComparable);

  const targetCandScore = params.pronScore.candidateScores?.find(c =>
    acceptedSet.has(cleanComparable(c.text)),
  );
  const foilCandScore = foilIsDistinctNonTarget
    ? params.pronScore.candidateScores?.find(c => cleanComparable(c.text) === foilComparable)
    : undefined;

  const avgMinUnitMargin =
    params.pronScore.syllables.length > 0
      ? Math.round(
          (params.pronScore.syllables.reduce(
            (acc, s) => acc + Math.min(s.initial.margin, s.rime.margin, s.tone.margin),
            0,
          ) /
            params.pronScore.syllables.length) *
            10000,
        ) / 10000
      : null;

  const targetLogProb = targetCandScore ? targetCandScore.acousticScore : null;
  const foilLogProb = foilCandScore ? foilCandScore.acousticScore : null;
  const contrastMargin =
    targetLogProb !== null && foilLogProb !== null
      ? Math.round((targetLogProb - foilLogProb) * 10000) / 10000
      : foilSelectedAsPrimary && avgMinUnitMargin !== null
        ? -Math.abs(avgMinUnitMargin)
        : avgMinUnitMargin;

  const referencePhrase =
    matchedAccepted && params.pronScore.matchedTarget
      ? normalizeVietnameseText(params.pronScore.matchedTarget)
      : cleanTarget;
  const targetTokens = cleanPhraseForPronunciationProbe(referencePhrase)
    .split(' ')
    .filter(Boolean);
  const foilTokens = cleanFoil
    ? cleanPhraseForPronunciationProbe(cleanFoil).split(' ').filter(Boolean)
    : [];

  interface MappedOnnxSyllable {
    index: number;
    targetSyllable: string;
    observedSyllable: string | null;
    status: SyllableAlignmentStatus;
    initialOk: boolean;
    rimeOk: boolean;
    toneOk: boolean;
    isLn: boolean;
    targetInitial: string;
    heardInitialNorm: string;
    sylVerdict: PronunciationVerdictType;
  }

  let hasLnInitialFailure = false;
  let lnErrorDirection: 'L_TO_N' | 'N_TO_L' | null = null;
  let detectedConfusionPair: string | null = null;

  const mapped: MappedOnnxSyllable[] = targetTokens.map((tok, idx) => {
    const tParsed = analyzeVietnameseSyllable(tok);
    const isLn = tParsed.valid && (tParsed.initial === 'l' || tParsed.initial === 'n');
    const rawSyl = params.pronScore.syllables[idx];
    const foilTok = foilTokens[idx];
    const fParsed = foilTok ? analyzeVietnameseSyllable(foilTok) : null;

    let initialOk = false;
    let rimeOk = false;
    let toneOk = false;
    let heardInitial = '∅';
    let heardRime = '';
    let heardTone: string = 'ngang';
    let sylVerdict: PronunciationVerdictType = 'UNCLEAR';

    if (matchedAccepted) {
      initialOk = rawSyl ? rawSyl.initial.ok : true;
      rimeOk = rawSyl ? rawSyl.rime.ok : true;
      toneOk = rawSyl ? rawSyl.tone.ok : true;
      heardInitial = rawSyl?.initial.heard ?? (tParsed.initial || '∅');
      heardRime = rawSyl?.rime.heard ?? tParsed.rhyme;
      heardTone = rawSyl?.tone.heard ?? tParsed.tone;
      sylVerdict = initialOk && rimeOk && toneOk ? 'CORRECT' : (rawSyl?.verdict ?? 'CORRECT');
    } else if (foilSelectedAsPrimary) {
      if (
        !rawSyl ||
        params.pronScore.overallVerdict === 'UNCLEAR' ||
        (rawSyl.verdict === 'UNCLEAR' && !rawSyl.initial.ok && !rawSyl.rime.ok)
      ) {
        sylVerdict = 'UNCLEAR';
      } else if (fParsed && fParsed.valid && tParsed.valid) {
        heardInitial = rawSyl.initial.ok ? fParsed.initial || '∅' : rawSyl.initial.heard;
        heardRime = rawSyl.rime.ok ? fParsed.rhyme : rawSyl.rime.heard;
        heardTone = rawSyl.tone.ok ? fParsed.tone : rawSyl.tone.heard;
        const orthoHeardInit = g2pInitialToOrthographic(heardInitial, heardRime || tParsed.rhyme);
        initialOk = orthoHeardInit === tParsed.initial;
        rimeOk = heardRime === tParsed.rhyme;
        toneOk = heardTone === tParsed.tone;
        sylVerdict = initialOk && rimeOk && toneOk ? 'CORRECT' : 'CONFUSED';
      }
    } else if (rawSyl) {
      initialOk = rawSyl.initial.ok;
      rimeOk = rawSyl.rime.ok;
      toneOk = rawSyl.tone.ok;
      heardInitial = rawSyl.initial.heard;
      heardRime = rawSyl.rime.heard;
      heardTone = rawSyl.tone.heard;
      sylVerdict = rawSyl.verdict;
    }

    const heardInitialNorm = g2pInitialToOrthographic(heardInitial, heardRime || tParsed.rhyme);

    let status: SyllableAlignmentStatus;
    let observedSyllable: string | null;
    if (sylVerdict === 'UNCLEAR' && !initialOk && !rimeOk) {
      status = 'MISSED';
      observedSyllable = null;
    } else if (initialOk && rimeOk && toneOk) {
      status = 'EXACT';
      observedSyllable = tok;
    } else if (!initialOk && rimeOk) {
      status = 'INITIAL_SHIFT';
      observedSyllable = reconstructObservedVietnameseSyllable({
        targetToken: tok,
        targetParsed: tParsed,
        initialOk,
        heardInitial,
        rimeOk,
        heardRime,
        toneOk,
        heardTone,
        foilToken: foilTok,
      });
    } else if (initialOk && rimeOk && !toneOk) {
      status = 'TONE_SHIFT';
      observedSyllable = reconstructObservedVietnameseSyllable({
        targetToken: tok,
        targetParsed: tParsed,
        initialOk,
        heardInitial,
        rimeOk,
        heardRime,
        toneOk,
        heardTone,
        foilToken: foilTok,
      });
    } else if (!rimeOk && (initialOk || toneOk)) {
      status = 'RHYME_NEAR';
      observedSyllable = reconstructObservedVietnameseSyllable({
        targetToken: tok,
        targetParsed: tParsed,
        initialOk,
        heardInitial,
        rimeOk,
        heardRime,
        toneOk,
        heardTone,
        foilToken: foilTok,
      });
    } else if (sylVerdict === 'UNCLEAR') {
      status = 'MISSED';
      observedSyllable = null;
    } else {
      status = 'INITIAL_SHIFT';
      observedSyllable = reconstructObservedVietnameseSyllable({
        targetToken: tok,
        targetParsed: tParsed,
        initialOk,
        heardInitial,
        rimeOk,
        heardRime,
        toneOk,
        heardTone,
        foilToken: foilTok,
      });
    }

    // P0 L/N safety check: ANY !initial.ok on an l/n syllable when not pure silence/MISSED
    if (isLn && !initialOk) {
      const explicitLnHeardSwap =
        (tParsed.initial === 'l' && heardInitialNorm === 'n') ||
        (tParsed.initial === 'n' && heardInitialNorm === 'l');
      if (
        explicitLnHeardSwap ||
        sylVerdict === 'CONFUSED' ||
        params.pronScore.overallVerdict !== 'UNCLEAR' ||
        rimeOk
      ) {
        hasLnInitialFailure = true;
        if (!lnErrorDirection) {
          lnErrorDirection = tParsed.initial === 'l' ? 'L_TO_N' : 'N_TO_L';
        }
        detectedConfusionPair = 'l/n';
      }
    }

    if (!detectedConfusionPair && status !== 'EXACT' && status !== 'MISSED' && observedSyllable) {
      const pairGrp = resolveContrastGroupMargins(tok, observedSyllable).group;
      if (pairGrp !== 'default') {
        detectedConfusionPair = pairGrp;
      }
    }

    return {
      index: idx,
      targetSyllable: tok,
      observedSyllable,
      status,
      initialOk,
      rimeOk,
      toneOk,
      isLn,
      targetInitial: tParsed.initial,
      heardInitialNorm,
      sylVerdict,
    };
  });

  const effectiveOverallVerdict: PronunciationVerdictType =
    foilSelectedAsPrimary && params.pronScore.overallVerdict !== 'UNCLEAR'
      ? 'CONFUSED'
      : params.pronScore.overallVerdict;

  let prefixSpokenCount = 0;
  for (const item of mapped) {
    if (item.isLn && !item.initialOk) break;
    if (item.initialOk && item.rimeOk && (params.game !== 'G2' || item.toneOk)) {
      prefixSpokenCount += 1;
    } else {
      break;
    }
  }

  let foilPrefixSpokenCount = 0;
  if (foilTokens.length > 0) {
    if (foilSelectedAsPrimary && params.pronScore.overallVerdict !== 'UNCLEAR') {
      for (let i = 0; i < Math.min(foilTokens.length, params.pronScore.syllables.length); i += 1) {
        const s = params.pronScore.syllables[i]!;
        if (s.initial.ok && s.rime.ok) foilPrefixSpokenCount += 1;
        else break;
      }
    } else {
      for (let i = 0; i < Math.min(foilTokens.length, mapped.length); i += 1) {
        const fAna = analyzeVietnameseSyllable(foilTokens[i]!);
        const oAna = mapped[i]!.observedSyllable
          ? analyzeVietnameseSyllable(mapped[i]!.observedSyllable!)
          : null;
        if (oAna && oAna.valid && fAna.valid && oAna.initial === fAna.initial && oAna.rhyme === fAna.rhyme) {
          foilPrefixSpokenCount += 1;
        } else {
          break;
        }
      }
    }
  }

  const totalSyllableCount = mapped.length;
  const matchedSyllableCount = mapped.filter(m => m.status === 'EXACT').length;
  const closeSyllableCount = mapped.filter(m => {
    if (m.isLn && !m.initialOk) return false;
    return (
      m.status === 'EXACT' ||
      m.status === 'TONE_SHIFT' ||
      m.status === 'RHYME_NEAR' ||
      m.status === 'INITIAL_SHIFT'
    );
  }).length;

  const observedTokens = mapped
    .map(m => m.observedSyllable)
    .filter((s): s is string => Boolean(s));
  const rawTranscript =
    observedTokens.length > 0 ? observedTokens.join(' ') : null;
  const sanitizedTranscript = rawTranscript
    ? sanitizeObservedTranscriptForCompanion(rawTranscript)
    : null;

  const allTonesOk = mapped.every(m => m.toneOk);
  const allLnFocusOk = mapped.every(m => !m.isLn || m.initialOk);
  const exactRatio = totalSyllableCount > 0 ? matchedSyllableCount / totalSyllableCount : 0;
  const closeRatio = totalSyllableCount > 0 ? closeSyllableCount / totalSyllableCount : 0;
  const bullseyeThreshold =
    params.game === 'G2'
      ? 1.0
      : params.ageBand === '4-6' && totalSyllableCount >= 3
        ? 0.75
        : totalSyllableCount >= 5
          ? 0.8
          : 1.0;
  const closeThreshold = params.ageBand === '4-6' ? 0.5 : 0.6;

  const pairKey =
    detectedConfusionPair ??
    (params.derivedLnFoil ? 'l/n' : detectPhonologicalPairGroup(cleanTarget) || 'other');
  const defaultCue =
    DEFAULT_ARTICULATORY_CUES_BY_PAIR[pairKey] ?? DEFAULT_ARTICULATORY_CUES_BY_PAIR.other!;
  const safeUpstreamHint =
    params.pronScore.coachingHint &&
    params.pronScore.coachingHint.trim().length > 0 &&
    scanTextForForbiddenUiTerms(params.pronScore.coachingHint).length === 0
      ? params.pronScore.coachingHint.trim()
      : null;

  // 1. P0 invariant: L/N !initial.ok ALWAYS produces FOIL_HEARD, 0 stars, EFFORT_RETRY across ALL dialectModes!
  if (hasLnInitialFailure) {
    const directional = buildLnParentDirectionalTip(
      lnErrorDirection,
      params.derivedLnFoil?.targetInitial ?? null,
    );
    const childPrompt = buildLnChildFeedbackCopy({
      verdict: 'FOIL_HEARD',
      targetText: cleanTarget,
      foilText: params.derivedLnFoil?.foilText ?? cleanFoil,
      isBothSidesMeaningful: params.derivedLnFoil?.isBothSidesMeaningful ?? false,
    });
    return GameVoiceTurnResponse.parse({
      outcome: 'EFFORT_RETRY',
      rawTranscript,
      sanitizedTranscript,
      matchedSyllableCount,
      closeSyllableCount,
      totalSyllableCount,
      starsDelta: 0,
      pointsOutOf10: Math.min(6, Math.max(4, matchedSyllableCount > 0 ? 6 : 5)),
      detectedConfusionPair: 'l/n',
      focusVerdict: 'FOIL_HEARD',
      evidence: 'ASR_CONTRAST',
      errorDirection: lnErrorDirection,
      childPrompt,
      foilText: params.derivedLnFoil?.foilText ?? cleanFoil,
      contrastMargin,
      targetLogProb,
      foilLogProb,
      requiresAdultConfirm: false,
      prefixSpokenCount,
      foilPrefixSpokenCount,
      pronunciationScore: params.pronScore,
      pronunciationModel: params.pronScore.modelId,
      calibrated: true,
      articulatoryTip: directional.tip,
      mouthAsset4d: directional.mouthAsset4d,
      syllables: mapped.map(m => ({
        index: m.index,
        targetSyllable: m.targetSyllable,
        observedSyllable: m.observedSyllable,
        status: m.status,
      })),
      latencyMs: params.pronScore.latencyMs,
      modelName: params.pronScore.modelId,
    });
  }

  // 2. BULLSEYE check (requires allTonesOk for G2, allLnFocusOk, and exactRatio >= bullseyeThreshold including G3 4-6 >= 0.75 tolerance)
  if (
    totalSyllableCount > 0 &&
    !foilSelectedAsPrimary &&
    allLnFocusOk &&
    (params.game !== 'G2' || allTonesOk) &&
    exactRatio >= bullseyeThreshold
  ) {
    const starsDelta = totalSyllableCount >= 3 ? 3 : 2;
    const directional = params.derivedLnFoil
      ? buildLnParentDirectionalTip(null, params.derivedLnFoil.targetInitial)
      : null;
    const childPrompt = params.derivedLnFoil
      ? buildLnChildFeedbackCopy({
          verdict: 'TARGET_HEARD',
          targetText: cleanTarget,
          foilText: params.derivedLnFoil.foilText,
          isBothSidesMeaningful: params.derivedLnFoil.isBothSidesMeaningful,
        })
      : `Chích nghe rõ ${cleanTarget} rồi!`;
    return GameVoiceTurnResponse.parse({
      outcome: 'BULLSEYE',
      rawTranscript: rawTranscript ?? cleanTarget,
      sanitizedTranscript:
        sanitizedTranscript ?? sanitizeObservedTranscriptForCompanion(cleanTarget),
      matchedSyllableCount,
      closeSyllableCount,
      totalSyllableCount,
      starsDelta,
      pointsOutOf10: 10,
      detectedConfusionPair: null,
      focusVerdict: 'TARGET_HEARD',
      evidence: 'ASR_CONTRAST',
      errorDirection: null,
      childPrompt,
      foilText: cleanFoil,
      contrastMargin,
      targetLogProb,
      foilLogProb,
      requiresAdultConfirm: false,
      prefixSpokenCount: Math.max(prefixSpokenCount, matchedSyllableCount),
      foilPrefixSpokenCount,
      pronunciationScore: params.pronScore,
      pronunciationModel: params.pronScore.modelId,
      calibrated: true,
      articulatoryTip: 'Tuyệt vời! Âm đầu, vần và dấu thanh của bé rất sáng rõ!',
      mouthAsset4d: directional ? directional.mouthAsset4d : defaultCue.mouthAsset4d,
      syllables: mapped.map(m => ({
        index: m.index,
        targetSyllable: m.targetSyllable,
        observedSyllable: m.observedSyllable,
        status: m.status,
      })),
      latencyMs: params.pronScore.latencyMs,
      modelName: params.pronScore.modelId,
    });
  }

  // 3. UNCLEAR overallVerdict -> focusVerdict: 'UNSURE', requiresAdultConfirm: true, starsDelta: 0
  if (effectiveOverallVerdict === 'UNCLEAR') {
    const tip =
      safeUpstreamHint ?? `${defaultCue.tonguePlacement} ${defaultCue.airflowGuide}`;
    const childPrompt = params.derivedLnFoil
      ? buildLnChildFeedbackCopy({
          verdict: 'UNSURE',
          targetText: cleanTarget,
          foilText: params.derivedLnFoil.foilText,
          isBothSidesMeaningful: params.derivedLnFoil.isBothSidesMeaningful,
        })
      : tip;
    return GameVoiceTurnResponse.parse({
      outcome: 'EFFORT_RETRY',
      rawTranscript,
      sanitizedTranscript,
      matchedSyllableCount,
      closeSyllableCount,
      totalSyllableCount,
      starsDelta: 0,
      pointsOutOf10: prefixSpokenCount > 0 ? 6 : 5,
      detectedConfusionPair: null,
      focusVerdict: 'UNSURE',
      evidence: 'ASR_WEAK',
      errorDirection: null,
      childPrompt,
      foilText: cleanFoil,
      contrastMargin,
      targetLogProb,
      foilLogProb,
      requiresAdultConfirm: true,
      prefixSpokenCount,
      foilPrefixSpokenCount,
      pronunciationScore: params.pronScore,
      pronunciationModel: params.pronScore.modelId,
      calibrated: true,
      articulatoryTip: tip,
      mouthAsset4d: defaultCue.mouthAsset4d,
      syllables: mapped.map(m => ({
        index: m.index,
        targetSyllable: m.targetSyllable,
        observedSyllable: m.observedSyllable,
        status: m.status,
      })),
      latencyMs: params.pronScore.latencyMs,
      modelName: params.pronScore.modelId,
    });
  }

  // 4. Non-L/N Regional Home Softening (NORTH_HOME / CENTRAL_HOME / SOUTH_HOME)
  if (params.dialectMode !== 'STANDARD_SCHOOL' && rawTranscript) {
    const alignment = analyzeVietnameseUtteranceAlignment(
      cleanTarget,
      rawTranscript,
      params.ageBand,
      params.acceptedAnswers,
    );
    const resolvedGroup = resolveContrastGroupMargins(
      cleanTarget,
      rawTranscript || cleanFoil,
    ).group;
    const regionalSoft = evaluateRegionalHomeSoftening({
      dialectMode: params.dialectMode,
      group: resolvedGroup,
      targetText: cleanTarget,
      rawTranscript,
      alignment,
    });
    if (regionalSoft.soften) {
      return GameVoiceTurnResponse.parse({
        outcome: 'CLOSE_HIT',
        rawTranscript,
        sanitizedTranscript,
        matchedSyllableCount,
        closeSyllableCount,
        totalSyllableCount,
        starsDelta: 1,
        pointsOutOf10: 8,
        detectedConfusionPair,
        focusVerdict: 'TARGET_HEARD',
        evidence: 'ASR_CONTRAST',
        errorDirection: null,
        childPrompt: `Chích nghe rõ ${cleanTarget} rồi!`,
        foilText: cleanFoil,
        contrastMargin,
        targetLogProb,
        foilLogProb,
        requiresAdultConfirm: false,
        prefixSpokenCount,
        foilPrefixSpokenCount,
        pronunciationScore: params.pronScore,
        pronunciationModel: params.pronScore.modelId,
        calibrated: true,
        articulatoryTip: regionalSoft.regionalTip,
        mouthAsset4d: defaultCue.mouthAsset4d,
        syllables: mapped.map(m => ({
          index: m.index,
          targetSyllable: m.targetSyllable,
          observedSyllable: m.observedSyllable,
          status: m.status,
        })),
        latencyMs: params.pronScore.latencyMs,
        modelName: params.pronScore.modelId,
      });
    }
  }

  // 5. Remaining CONFUSED / partial outcomes (including G2 !tone.ok or non-L/N minimal-pair confusion)
  const observedMatchesFoil = Boolean(
    foilIsDistinctNonTarget &&
      (foilSelectedAsPrimary ||
        (rawTranscript && cleanComparable(rawTranscript) === foilComparable)),
  );
  const isPhonologicalPairConfusion =
    observedMatchesFoil ||
    (detectedConfusionPair !== null &&
      ['tr/ch', 's/x', 'r/d/gi', 'ng/ngh', 'c/k/q', 'hỏi/ngã', 'n/ng', 't/c', 'm/p'].includes(
        detectedConfusionPair,
      ));

  const outcome: 'CLOSE_HIT' | 'EFFORT_RETRY' =
    !observedMatchesFoil &&
    !(params.isFastPartial && prefixSpokenCount < totalSyllableCount) &&
    !isPhonologicalPairConfusion &&
    closeRatio >= closeThreshold
      ? 'CLOSE_HIT'
      : params.game === 'G2' &&
          !allTonesOk &&
          !observedMatchesFoil &&
          detectedConfusionPair !== 'hỏi/ngã' &&
          mapped.every(m => m.initialOk && m.rimeOk)
        ? 'CLOSE_HIT'
        : 'EFFORT_RETRY';

  const focusVerdict: 'FOIL_HEARD' | 'UNSURE' =
    observedMatchesFoil || (isPhonologicalPairConfusion && Boolean(cleanFoil))
      ? 'FOIL_HEARD'
      : 'UNSURE';
  const starsDelta = outcome === 'CLOSE_HIT' ? 1 : 0;

  const aiScore = computeEncouragingAiScore({
    targetText: cleanTarget,
    acceptedAnswers: [...params.acceptedAnswers],
    jobStatus: 'COMPLETED',
    feedbackCode: 'NEEDS_REVIEW',
    transcript: rawTranscript ?? '',
    speechDetected: true,
    hasAttempt: true,
  });
  const safePoints =
    focusVerdict === 'FOIL_HEARD' || outcome === 'EFFORT_RETRY'
      ? Math.min(aiScore.pointsOutOf10, 6)
      : Math.max(7, Math.min(aiScore.pointsOutOf10, 8));

  const articulatoryTip =
    safeUpstreamHint ??
    (focusVerdict === 'FOIL_HEARD' && cleanFoil
      ? `Gần lắm rồi! Mình nghe chậm lại để tách rõ “${cleanTarget}” với “${cleanFoil}” nhé!`
      : `${defaultCue.tonguePlacement} ${defaultCue.airflowGuide}`);

  return GameVoiceTurnResponse.parse({
    outcome,
    rawTranscript,
    sanitizedTranscript,
    matchedSyllableCount,
    closeSyllableCount,
    totalSyllableCount,
    starsDelta,
    pointsOutOf10: safePoints,
    detectedConfusionPair,
    focusVerdict,
    evidence: 'ASR_CONTRAST',
    errorDirection: null,
    childPrompt: articulatoryTip,
    foilText: cleanFoil,
    contrastMargin,
    targetLogProb,
    foilLogProb,
    requiresAdultConfirm: false,
    prefixSpokenCount,
    foilPrefixSpokenCount,
    pronunciationScore: params.pronScore,
    pronunciationModel: params.pronScore.modelId,
    calibrated: true,
    articulatoryTip,
    mouthAsset4d: defaultCue.mouthAsset4d,
    syllables: mapped.map(m => ({
      index: m.index,
      targetSyllable: m.targetSyllable,
      observedSyllable: m.observedSyllable,
      status: m.status,
    })),
    latencyMs: params.pronScore.latencyMs,
    modelName: params.pronScore.modelId,
  });
}
