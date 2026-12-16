import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { dirname, posix, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Prisma } from '@prisma/client';
import {
  assessContentMediaMetadata,
  canonicalizePublicAssetPath,
  type ContentApprovalReasonCode,
} from '@speakup/contracts';
import { ApiError } from './errors.js';

export type ExtendedContentApprovalReasonCode =
  | ContentApprovalReasonCode
  | 'SVG_CONTAINS_TEXT_LABEL';

function resolvePublicRoot(): string {
  const candidates = [
    fileURLToPath(new URL('../../../web/public', import.meta.url)),
    fileURLToPath(new URL('../../web/public', import.meta.url)),
    resolve('apps/web/public'),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return resolve(candidate);
  }
  return resolve('apps/web/public');
}

export const PUBLIC_ROOT = resolvePublicRoot();

export function buildChildEligibleExerciseWhere(
  extra: Prisma.ExerciseWhereInput = {},
): Prisma.ExerciseWhereInput {
  const baseGuard: Prisma.ExerciseWhereInput[] = [
    { OR: [{ modelAudio: null }, { modelAudio: { not: '/model-cat.wav' } }] },
    { OR: [{ mediaSource: null }, { mediaSource: { not: 'SYNTHETIC_TTS' } }] },
  ];
  const extraAnd = Array.isArray(extra.AND)
    ? extra.AND
    : extra.AND
      ? [extra.AND]
      : [];
  const { AND: _ignoredAnd, ...rest } = extra;
  return {
    approved: true,
    enabled: true,
    status: 'APPROVED',
    approvalTier: { in: ['REVIEWED', 'SAMPLED'] },
    AND: [...baseGuard, ...extraAnd],
    ...rest,
  };
}

export function buildDeterministicWav16kMono(durationMs = 1000, freqHz = 440): Buffer {
  const sampleRate = 16000;
  const numSamples = Math.floor((sampleRate * durationMs) / 1000);
  const dataBytes = numSamples * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < numSamples; i++) {
    const sample = Math.round(Math.sin((2 * Math.PI * freqHz * i) / sampleRate) * 8000);
    buf.writeInt16LE(sample, 44 + i * 2);
  }
  return buf;
}

export function ensureModelCatWavSync(): string {
  const target = resolve(PUBLIC_ROOT, 'model-cat.wav');
  if (!existsSync(target)) {
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, buildDeterministicWav16kMono(1000, 440));
  }
  return target;
}

const WAV_FORMAT_EXTENSIBLE = 0xfffe;
const KSDATAFORMAT_GUID_TAIL = Buffer.from([
  0x00, 0x00, 0x10, 0x00, 0x80, 0x00, 0x00, 0xaa, 0x00, 0x38, 0x9b, 0x71,
]);
const UNSAFE_SVG_PATTERN =
  /<(?:script|foreignObject|iframe|object|embed)\b|\bon[a-z]+\s*=|javascript\s*:|data:\s*text\/html/i;

export const PUBLIC_ASSET_CACHE_MAX_ENTRIES = 512;

interface CachedPublicAssetInspection {
  size: number;
  mtimeMs: number;
  mime: string | null;
  svgHasTextLabel: boolean;
}

const publicAssetInspectionCache = new Map<string, CachedPublicAssetInspection>();
let publicAssetCacheHits = 0;
let publicAssetCacheMisses = 0;
let publicAssetDiskReads = 0;

export function clearPublicAssetInspectionCache(): void {
  publicAssetInspectionCache.clear();
  publicAssetCacheHits = 0;
  publicAssetCacheMisses = 0;
  publicAssetDiskReads = 0;
}

export function getPublicAssetInspectionCacheStats(): {
  size: number;
  maxEntries: number;
  hits: number;
  misses: number;
  diskReads: number;
} {
  return {
    size: publicAssetInspectionCache.size,
    maxEntries: PUBLIC_ASSET_CACHE_MAX_ENTRIES,
    hits: publicAssetCacheHits,
    misses: publicAssetCacheMisses,
    diskReads: publicAssetDiskReads,
  };
}

export function isStructurallyValidWav(bytes: Buffer): boolean {
  if (!Buffer.isBuffer(bytes) || bytes.length < 44) return false;
  if (
    bytes.subarray(0, 4).toString('ascii') !== 'RIFF' ||
    bytes.subarray(8, 12).toString('ascii') !== 'WAVE'
  ) {
    return false;
  }
  const riffSize = bytes.readUInt32LE(4);
  if (riffSize < 32) return false;
  const containerEnd = 8 + riffSize === bytes.length - 4 ? bytes.length : 8 + riffSize;
  if (
    !Number.isSafeInteger(containerEnd) ||
    containerEnd > bytes.length ||
    bytes.length - containerEnd > 64
  ) {
    return false;
  }

  let offset = 12;
  let hasFmt = false;
  let blockAlign = 0;
  let dataSize = -1;
  let trailingAfterData = 0;

  while (offset < containerEnd) {
    if (offset + 8 > containerEnd) return false;
    const chunkId = bytes.subarray(offset, offset + 4).toString('ascii');
    const chunkSize = bytes.readUInt32LE(offset + 4);
    const bodyStart = offset + 8;
    const bodyEnd = bodyStart + chunkSize;
    if (!Number.isSafeInteger(bodyEnd) || bodyEnd > containerEnd) return false;

    if (chunkId === 'fmt ') {
      if (hasFmt || (chunkSize !== 16 && chunkSize !== 18 && chunkSize !== 40)) {
        return false;
      }
      const audioFormat = bytes.readUInt16LE(bodyStart);
      const channels = bytes.readUInt16LE(bodyStart + 2);
      const sampleRate = bytes.readUInt32LE(bodyStart + 4);
      const byteRate = bytes.readUInt32LE(bodyStart + 8);
      const fmtBlockAlign = bytes.readUInt16LE(bodyStart + 12);
      const bitsPerSample = bytes.readUInt16LE(bodyStart + 14);
      let resolvedFormat = audioFormat;
      if (audioFormat === WAV_FORMAT_EXTENSIBLE) {
        if (chunkSize !== 40) return false;
        const cbSize = bytes.readUInt16LE(bodyStart + 16);
        const validBitsPerSample = bytes.readUInt16LE(bodyStart + 18);
        const subFormatCode = bytes.readUInt16LE(bodyStart + 24);
        const subFormatReservedHi = bytes.readUInt16LE(bodyStart + 26);
        if (cbSize !== 22 && cbSize !== 0) return false;
        if (validBitsPerSample > bitsPerSample) return false;
        if (subFormatReservedHi !== 0) return false;
        if (!bytes.subarray(bodyStart + 28, bodyStart + 40).equals(KSDATAFORMAT_GUID_TAIL)) {
          return false;
        }
        resolvedFormat = subFormatCode;
      }
      const validFormat =
        (resolvedFormat === 1 &&
          (bitsPerSample === 8 ||
            bitsPerSample === 16 ||
            bitsPerSample === 24 ||
            bitsPerSample === 32)) ||
        (resolvedFormat === 3 && (bitsPerSample === 32 || bitsPerSample === 64));
      if (!validFormat) return false;
      if (channels < 1 || channels > 8) return false;
      if (sampleRate <= 0 || sampleRate > 384000) return false;
      if (fmtBlockAlign <= 0 || fmtBlockAlign !== channels * (bitsPerSample / 8)) return false;
      if (byteRate !== sampleRate * fmtBlockAlign) return false;
      hasFmt = true;
      blockAlign = fmtBlockAlign;
    } else if (chunkId === 'data') {
      if (!hasFmt || dataSize >= 0 || chunkSize <= 0) return false;
      dataSize = chunkSize;
    } else if (dataSize >= 0) {
      trailingAfterData += 8 + chunkSize + (chunkSize & 1);
      if (trailingAfterData > 65_536) return false;
    }

    const pad = chunkSize & 1;
    offset = bodyEnd < containerEnd ? bodyEnd + pad : bodyEnd;
  }

  return hasFmt && blockAlign > 0 && dataSize >= blockAlign && dataSize % blockAlign === 0;
}

export function sniffMediaMime(bytes: Buffer): string | null {
  if (!bytes || bytes.length < 12) return null;
  if (bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WAVE') {
    return isStructurallyValidWav(bytes) ? 'audio/wav' : null;
  }
  if (bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'image/webp';
  }
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return 'audio/webm';
  }
  if (bytes.subarray(0, 4).toString('ascii') === 'OggS') {
    return 'audio/ogg';
  }
  if (
    bytes.subarray(4, 8).toString('ascii') === 'ftyp' ||
    bytes.subarray(4, 8).toString('ascii') === 'styp' ||
    bytes.subarray(4, 8).toString('ascii') === 'moof'
  ) {
    return 'audio/mp4';
  }
  if (bytes.subarray(0, 4).toString('ascii') === 'caff') {
    return 'audio/x-caf';
  }
  if (
    bytes.subarray(0, 4).toString('ascii') === 'ADIF' ||
    (bytes[0] === 0xff && (bytes[1]! & 0xf6) === 0xf0 && ((bytes[2]! >> 2) & 0x0f) !== 0x0f)
  ) {
    return 'audio/aac';
  }
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (bytes.length <= 2 * 1024 * 1024) {
    const head = bytes.subarray(0, Math.min(bytes.length, 4096)).toString('utf8').replace(/^\uFEFF/, '').trimStart();
    if (head.startsWith('<svg') || (head.startsWith('<?xml') && head.includes('<svg'))) {
      const fullSvg = bytes.toString('utf8').replace(/^\uFEFF/, '').trim();
      if (/<\/svg\s*>/i.test(fullSvg)) {
        if (UNSAFE_SVG_PATTERN.test(fullSvg)) {
          return null;
        }
        return 'image/svg+xml';
      }
    }
  }
  return null;
}

export function resolveSafePublicAssetPath(assetPath: string, publicRoot = PUBLIC_ROOT): string {
  const canonical = canonicalizePublicAssetPath(assetPath);
  if (
    !canonical ||
    canonical !== assetPath ||
    canonical.includes('\0') ||
    canonical.includes('\\') ||
    canonical.includes('..') ||
    posix.normalize(canonical) !== canonical
  ) {
    throw new ApiError('INVALID_MEDIA_ASSET', 400);
  }
  const rootResolved = resolve(publicRoot);
  const fullPath = resolve(rootResolved, '.' + canonical);
  if (!fullPath.startsWith(rootResolved + sep)) throw new ApiError('INVALID_MEDIA_ASSET', 400);
  return fullPath;
}

function detectSvgTextLabel(bytes: Buffer): boolean {
  const withoutComments = bytes.toString('utf8').replace(/<!--[\s\S]*?-->/g, '');
  return /<text\b|<tspan\b/i.test(withoutComments);
}

async function inspectPublicAssetCached(
  assetPath: string,
  publicRoot = PUBLIC_ROOT,
): Promise<CachedPublicAssetInspection> {
  const fullPath = resolveSafePublicAssetPath(assetPath, publicRoot);
  let fileStat: Awaited<ReturnType<typeof stat>>;
  try {
    fileStat = await stat(fullPath);
  } catch {
    publicAssetInspectionCache.delete(fullPath);
    throw new ApiError('INVALID_MEDIA_ASSET', 400);
  }
  if (!fileStat.isFile()) {
    publicAssetInspectionCache.delete(fullPath);
    throw new ApiError('INVALID_MEDIA_ASSET', 400);
  }

  const cached = publicAssetInspectionCache.get(fullPath);
  if (cached && cached.size === fileStat.size && cached.mtimeMs === fileStat.mtimeMs) {
    publicAssetCacheHits += 1;
    publicAssetInspectionCache.delete(fullPath);
    publicAssetInspectionCache.set(fullPath, cached);
    return cached;
  }

  publicAssetCacheMisses += 1;
  let bytes: Buffer;
  try {
    bytes = await readFile(fullPath);
    publicAssetDiskReads += 1;
  } catch {
    publicAssetInspectionCache.delete(fullPath);
    throw new ApiError('INVALID_MEDIA_ASSET', 400);
  }

  const mime = sniffMediaMime(bytes);
  const svgHasTextLabel =
    mime === 'image/svg+xml' || fullPath.toLowerCase().endsWith('.svg')
      ? detectSvgTextLabel(bytes)
      : false;
  const entry: CachedPublicAssetInspection = {
    size: fileStat.size,
    mtimeMs: fileStat.mtimeMs,
    mime,
    svgHasTextLabel,
  };

  if (cached) {
    publicAssetInspectionCache.delete(fullPath);
  } else if (publicAssetInspectionCache.size >= PUBLIC_ASSET_CACHE_MAX_ENTRIES) {
    const oldestKey = publicAssetInspectionCache.keys().next().value;
    if (oldestKey !== undefined) {
      publicAssetInspectionCache.delete(oldestKey);
    }
  }
  publicAssetInspectionCache.set(fullPath, entry);
  return entry;
}

async function svgContainsTextLabel(assetPath: string, publicRoot = PUBLIC_ROOT): Promise<boolean> {
  const inspected = await inspectPublicAssetCached(assetPath, publicRoot);
  return inspected.svgHasTextLabel;
}

async function sniffPublicAsset(assetPath: string, publicRoot = PUBLIC_ROOT): Promise<string> {
  const inspected = await inspectPublicAssetCached(assetPath, publicRoot);
  if (!inspected.mime) throw new ApiError('UNSUPPORTED_MEDIA', 415);
  return inspected.mime;
}

export async function validateExerciseMedia(
  interactionMode: 'PICTURE_NAMING' | 'LISTEN_REPEAT' | 'CHOICE_SPEAK',
  modelAudio: string | null,
  promptImage: string | null,
  publicRoot = PUBLIC_ROOT,
): Promise<{ mediaMimeType: string }> {
  if (interactionMode === 'PICTURE_NAMING' || interactionMode === 'CHOICE_SPEAK') {
    if (!promptImage) throw new ApiError('INVALID_MEDIA_ASSET', 400);
    const imageMime = await sniffPublicAsset(promptImage, publicRoot);
    if (!imageMime.startsWith('image/')) throw new ApiError('UNSUPPORTED_MEDIA', 415);
    if (modelAudio) {
      const audioMime = await sniffPublicAsset(modelAudio, publicRoot);
      if (!audioMime.startsWith('audio/')) throw new ApiError('UNSUPPORTED_MEDIA', 415);
    }
    return { mediaMimeType: imageMime };
  }
  if (!modelAudio) throw new ApiError('INVALID_MEDIA_ASSET', 400);
  const audioMime = await sniffPublicAsset(modelAudio, publicRoot);
  if (!audioMime.startsWith('audio/')) throw new ApiError('UNSUPPORTED_MEDIA', 415);
  if (promptImage) {
    const imageMime = await sniffPublicAsset(promptImage, publicRoot);
    if (!imageMime.startsWith('image/')) throw new ApiError('UNSUPPORTED_MEDIA', 415);
  }
  return { mediaMimeType: audioMime };
}

export interface ContentApprovalReadiness {
  approvable: boolean;
  mediaMimeType: string | null;
  reasonCode: ExtendedContentApprovalReasonCode | null;
  reasonMessage: string | null;
}

export async function checkContentApprovalReadiness(
  exercise: {
    interactionMode: string;
    targetText: string;
    modelAudio: string | null;
    promptImage: string | null;
    mediaSource: string | null;
    mediaLicense: string | null;
  },
  publicRoot = PUBLIC_ROOT,
): Promise<ContentApprovalReadiness> {
  const meta = assessContentMediaMetadata({
    interactionMode: exercise.interactionMode,
    targetText: exercise.targetText,
    modelAudio: exercise.modelAudio,
    promptImage: exercise.promptImage,
    mediaSource: exercise.mediaSource,
    mediaLicense: exercise.mediaLicense,
    requireProvenance: true,
  });
  if (!meta.canApprove) {
    return {
      approvable: false,
      mediaMimeType: null,
      reasonCode: meta.reasonCode,
      reasonMessage: meta.reasonMessage,
    };
  }
  try {
    const mediaCheck = await validateContentReviewApproval(exercise, publicRoot);
    return {
      approvable: true,
      mediaMimeType: mediaCheck.mediaMimeType,
      reasonCode: null,
      reasonMessage: null,
    };
  } catch (err) {
    if (err instanceof ApiError && err.reasonCode === 'SVG_CONTAINS_TEXT_LABEL') {
      return {
        approvable: false,
        mediaMimeType: null,
        reasonCode: 'SVG_CONTAINS_TEXT_LABEL',
        reasonMessage: err.message,
      };
    }
    const isUnsupported = err instanceof ApiError && err.code === 'UNSUPPORTED_MEDIA';
    return {
      approvable: false,
      mediaMimeType: null,
      reasonCode: isUnsupported ? 'UNSUPPORTED_MEDIA' : 'MISSING_ASSET_ON_DISK',
      reasonMessage: isUnsupported
        ? 'Định dạng tệp media không hợp lệ hoặc không đúng magic bytes.'
        : 'Tệp media khai báo không tồn tại trong thư mục tài nguyên công khai.',
    };
  }
}

export async function validateContentReviewApproval(
  exercise: {
    interactionMode: string;
    targetText: string;
    modelAudio: string | null;
    promptImage: string | null;
    mediaSource: string | null;
    mediaLicense: string | null;
  },
  publicRoot = PUBLIC_ROOT,
): Promise<{ mediaMimeType: string }> {
  const meta = assessContentMediaMetadata({
    interactionMode: exercise.interactionMode,
    targetText: exercise.targetText,
    modelAudio: exercise.modelAudio,
    promptImage: exercise.promptImage,
    mediaSource: exercise.mediaSource,
    mediaLicense: exercise.mediaLicense,
    requireProvenance: true,
  });
  if (!meta.canApprove) {
    throw new ApiError(
      'INVALID_MEDIA_ASSET',
      400,
      meta.reasonMessage ?? 'INVALID_MEDIA_ASSET',
      meta.reasonCode ?? 'INVALID_MEDIA_ASSET',
    );
  }

  const media = await validateExerciseMedia(
    exercise.interactionMode as 'PICTURE_NAMING' | 'LISTEN_REPEAT' | 'CHOICE_SPEAK',
    exercise.modelAudio,
    exercise.promptImage,
    publicRoot,
  );

  if (
    (exercise.interactionMode === 'PICTURE_NAMING' ||
      exercise.interactionMode === 'CHOICE_SPEAK') &&
    exercise.promptImage &&
    (media.mediaMimeType === 'image/svg+xml' ||
      exercise.promptImage.toLowerCase().endsWith('.svg'))
  ) {
    if (await svgContainsTextLabel(exercise.promptImage, publicRoot)) {
      throw new ApiError(
        'INVALID_MEDIA_ASSET',
        400,
        'Hình minh họa SVG chứa nhãn chữ (<text>/<tspan>) làm lộ đáp án cho trẻ.',
        'SVG_CONTAINS_TEXT_LABEL',
      );
    }
  }

  return media;
}
