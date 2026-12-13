import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface CuratedVietnameseAudioItem {
  id: string;
  slug: string;
  targetText: string;
  relatedExerciseRef?: string;
  publicPath: string;
  wikimediaTitle: string;
  wikimediaPageUrl?: string;
  sourceUrl: string;
  upstreamSha1: string;
  wavSha256: string;
  byteLength?: number;
  durationSeconds: number;
  sampleRate: number;
  asrSampleRate?: number;
  channels?: number;
  bitsPerSample?: number;
  speakerId?: string;
  speakerAttribution: string;
  licenseShortName?: string;
  mediaSource: 'CURATED_CC0';
  mediaLicense: 'CC0-1.0';
}

export interface CuratedVietnameseAudioManifest {
  schemaVersion: number;
  childData: boolean;
  mediaSource: 'CURATED_CC0';
  mediaLicense: 'CC0-1.0';
  items: CuratedVietnameseAudioItem[];
}

export interface ParsedPcmWavMetrics {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  durationSeconds: number;
  rms: number;
  clippingRatio: number;
}

export const MAX_CURATED_WAV_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECT_HOPS = 3;

const WORKSPACE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_MANIFEST_PATH = resolve(
  WORKSPACE_ROOT,
  'docs/evidence/curated-vietnamese-audio-manifest.json',
);
const DEFAULT_PUBLIC_ROOT = resolve(WORKSPACE_ROOT, 'apps/web/public');
const USER_AGENT =
  'SpeakUpKidsCuratedAudioSync/1.0 (https://commons.wikimedia.org; academic non-clinical Vietnamese education)';

function sha1Hex(buffer: Buffer): string {
  return createHash('sha1').update(buffer).digest('hex');
}

function sha256Hex(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}

function hasRawOrDecodedTraversal(rawSegment: string): boolean {
  const withoutQueryOrHash = rawSegment.split(/[?#]/, 1)[0] ?? rawSegment;
  if (withoutQueryOrHash.includes('..') || withoutQueryOrHash.includes('\\')) {
    return true;
  }
  let decodedOnce: string;
  try {
    decodedOnce = decodeURIComponent(withoutQueryOrHash);
  } catch {
    return true;
  }
  if (decodedOnce.includes('..') || decodedOnce.includes('\\')) {
    return true;
  }
  try {
    const decodedTwice = decodeURIComponent(decodedOnce);
    if (decodedTwice.includes('..') || decodedTwice.includes('\\')) {
      return true;
    }
  } catch {
    // Literal `%` after first decode is safe once `..` and `\` are absent
  }
  return false;
}

/**
 * Enforces strict Wikimedia Commons HTTPS origin allowlist, no credentials/custom port,
 * `/wikipedia/commons/` prefix, and zero raw/decoded `..` or `\` path traversal segments.
 */
export function assertSafeWikimediaAudioUrl(rawUrl: string): URL {
  if (typeof rawUrl !== 'string' || rawUrl.trim().length === 0) {
    throw new Error(`UNTRUSTED_SOURCE_URL:${String(rawUrl)}`);
  }

  if (hasRawOrDecodedTraversal(rawUrl)) {
    throw new Error(`UNTRUSTED_SOURCE_URL:${rawUrl}`);
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`UNTRUSTED_SOURCE_URL:${rawUrl}`);
  }

  if (
    parsed.protocol !== 'https:' ||
    parsed.hostname !== 'upload.wikimedia.org' ||
    Boolean(parsed.username) ||
    Boolean(parsed.password) ||
    Boolean(parsed.port) ||
    !parsed.pathname.startsWith('/wikipedia/commons/') ||
    hasRawOrDecodedTraversal(parsed.pathname)
  ) {
    throw new Error(`UNTRUSTED_SOURCE_URL:${rawUrl}`);
  }

  return parsed;
}

/**
 * Parses RIFF/WAVE PCM 16-bit audio directly in pure Node.js (zero native/Python dependencies on VPS)
 * to validate container integrity, duration [0.5s, 6.0s], audible RMS, and non-clipping signal.
 */
export function parseAndAssessPcm16Wav(buffer: Buffer): ParsedPcmWavMetrics {
  if (buffer.length < 44) {
    throw new Error('WAV_TOO_SMALL');
  }
  if (buffer.length > MAX_CURATED_WAV_BYTES) {
    throw new Error('WAV_DOWNLOAD_TOO_LARGE');
  }
  if (
    buffer.subarray(0, 4).toString('ascii') !== 'RIFF' ||
    buffer.subarray(8, 12).toString('ascii') !== 'WAVE'
  ) {
    throw new Error('INVALID_RIFF_WAVE_HEADER');
  }

  let offset = 12;
  let audioFormat = 0;
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let pcmData: Buffer | null = null;

  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.subarray(offset, offset + 4).toString('ascii');
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const chunkStart = offset + 8;
    if (chunkStart + chunkSize > buffer.length) {
      throw new Error('TRUNCATED_WAV_CHUNK');
    }
    const chunkEnd = chunkStart + chunkSize;

    if (chunkId === 'fmt ') {
      if (chunkEnd - chunkStart < 16) {
        throw new Error('INVALID_WAV_FMT_CHUNK');
      }
      audioFormat = buffer.readUInt16LE(chunkStart);
      channels = buffer.readUInt16LE(chunkStart + 2);
      sampleRate = buffer.readUInt32LE(chunkStart + 4);
      bitsPerSample = buffer.readUInt16LE(chunkStart + 14);
    } else if (chunkId === 'data') {
      pcmData = buffer.subarray(chunkStart, chunkEnd);
      break;
    }

    // RIFF chunks are word-aligned (padded to even byte boundary)
    offset = chunkStart + chunkSize + (chunkSize % 2);
  }

  if (!pcmData && offset < buffer.length) {
    throw new Error('TRUNCATED_WAV_CHUNK');
  }

  if (audioFormat !== 1 || channels !== 1 || bitsPerSample !== 16 || sampleRate <= 0 || !pcmData) {
    throw new Error(
      `UNSUPPORTED_WAV_FORMAT(format=${audioFormat},channels=${channels},bits=${bitsPerSample},sr=${sampleRate})`,
    );
  }

  const sampleCount = Math.floor(pcmData.length / 2);
  if (sampleCount === 0) {
    throw new Error('EMPTY_WAV_DATA');
  }

  let sumSquares = 0;
  let clippedSamples = 0;
  for (let i = 0; i < sampleCount; i++) {
    const norm = pcmData.readInt16LE(i * 2) / 32768.0;
    sumSquares += norm * norm;
    if (Math.abs(norm) >= 0.99) {
      clippedSamples += 1;
    }
  }

  const durationSeconds = sampleCount / sampleRate;
  const rms = Math.sqrt(sumSquares / sampleCount);
  const clippingRatio = clippedSamples / sampleCount;

  if (durationSeconds < 0.5 || durationSeconds > 6.0) {
    throw new Error(`CURATED_DURATION_OUT_OF_RANGE(${durationSeconds.toFixed(3)}s)`);
  }
  if (rms < 0.005) {
    throw new Error(`CURATED_AUDIO_TOO_QUIET(rms=${rms.toFixed(5)})`);
  }
  if (clippingRatio > 0.05) {
    throw new Error(`CURATED_AUDIO_CLIPPED(clippingRatio=${clippingRatio.toFixed(5)})`);
  }

  return {
    sampleRate,
    channels,
    bitsPerSample,
    durationSeconds,
    rms,
    clippingRatio,
  };
}

function validateManifestEntry(item: CuratedVietnameseAudioItem, publicRoot: string): string {
  if (!/^[a-z0-9-]+$/.test(item.slug)) {
    throw new Error(`INVALID_SLUG:${item.slug}`);
  }
  const expectedPublicPath = `/audio/curated-vi/${item.slug}.wav`;
  if (item.publicPath !== expectedPublicPath) {
    throw new Error(`PUBLIC_PATH_MISMATCH:${item.publicPath} !== ${expectedPublicPath}`);
  }
  if (item.mediaSource !== 'CURATED_CC0' || item.mediaLicense !== 'CC0-1.0') {
    throw new Error(`UNAPPROVED_LICENSE_OR_SOURCE:${item.slug}`);
  }
  assertSafeWikimediaAudioUrl(item.sourceUrl);
  if (
    item.byteLength !== undefined &&
    (!Number.isInteger(item.byteLength) ||
      item.byteLength <= 44 ||
      item.byteLength > MAX_CURATED_WAV_BYTES)
  ) {
    throw new Error(`INVALID_MANIFEST_BYTE_LENGTH:${item.slug}`);
  }
  if (item.targetText !== item.targetText.normalize('NFC')) {
    throw new Error(`TARGET_TEXT_NOT_NFC:${item.slug}`);
  }

  const resolvedRoot = resolve(publicRoot);
  const targetPath = resolve(resolvedRoot, '.' + item.publicPath);
  if (!targetPath.startsWith(resolvedRoot + sep)) {
    throw new Error(`PATH_TRAVERSAL_BLOCKED:${item.publicPath}`);
  }
  return targetPath;
}

function isNonRetryableSecurityOrCapError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  return (
    error.message.startsWith('UNTRUSTED_SOURCE_URL') ||
    error.message === 'WAV_DOWNLOAD_TOO_LARGE' ||
    error.message === 'TOO_MANY_REDIRECTS' ||
    error.message === 'MISSING_REDIRECT_LOCATION' ||
    error.message === 'INVALID_CONTENT_LENGTH'
  );
}

export async function fetchUpstreamBytes(
  url: string,
  retries = 5,
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<Buffer> {
  const initialUrl = assertSafeWikimediaAudioUrl(url);
  let lastError: unknown;
  let retryAfterMsHint = 0;

  for (let attempt = 1; attempt <= retries; attempt++) {
    retryAfterMsHint = 0;
    try {
      let currentUrl = initialUrl;
      let response: Response | null = null;

      for (let hop = 0; ; hop++) {
        const candidateResponse = await fetchImpl(currentUrl.href, {
          headers: { 'User-Agent': USER_AGENT },
          redirect: 'manual',
          signal: AbortSignal.timeout(30_000),
        });

        if (candidateResponse.status >= 300 && candidateResponse.status < 400) {
          await candidateResponse.body?.cancel().catch(() => undefined);
          if (hop >= MAX_REDIRECT_HOPS) {
            throw new Error('TOO_MANY_REDIRECTS');
          }
          const location = candidateResponse.headers.get('location');
          if (!location) {
            throw new Error('MISSING_REDIRECT_LOCATION');
          }
          if (hasRawOrDecodedTraversal(location)) {
            throw new Error(`UNTRUSTED_SOURCE_URL:${location}`);
          }
          let nextHref: string;
          try {
            nextHref = new URL(location, currentUrl).href;
          } catch {
            throw new Error(`UNTRUSTED_SOURCE_URL:${location}`);
          }
          currentUrl = assertSafeWikimediaAudioUrl(nextHref);
          continue;
        }

        response = candidateResponse;
        break;
      }

      if (!response || !response.ok) {
        if (response && (response.status === 429 || response.status === 503)) {
          const retryAfterRaw = response.headers.get('retry-after')?.trim();
          if (retryAfterRaw) {
            const parsedSec = Number(retryAfterRaw);
            if (Number.isFinite(parsedSec) && parsedSec > 0) {
              retryAfterMsHint = Math.min(15_000, Math.round(parsedSec * 1000));
            } else {
              const parsedDateMs = Date.parse(retryAfterRaw);
              if (Number.isFinite(parsedDateMs)) {
                const deltaMs = parsedDateMs - Date.now();
                if (deltaMs > 0) {
                  retryAfterMsHint = Math.min(15_000, Math.round(deltaMs));
                }
              }
            }
          }
        }
        await response?.body?.cancel().catch(() => undefined);
        throw new Error(`HTTP_${response ? response.status : 'NO_RESPONSE'}`);
      }

      const contentLengthHeader = response.headers.get('content-length');
      if (contentLengthHeader !== null && contentLengthHeader.trim() !== '') {
        const declaredLength = Number(contentLengthHeader);
        if (!Number.isFinite(declaredLength) || declaredLength < 0) {
          await response.body?.cancel().catch(() => undefined);
          throw new Error('INVALID_CONTENT_LENGTH');
        }
        if (declaredLength > MAX_CURATED_WAV_BYTES) {
          await response.body?.cancel().catch(() => undefined);
          throw new Error('WAV_DOWNLOAD_TOO_LARGE');
        }
      }

      if (!response.body) {
        throw new Error('EMPTY_RESPONSE_BODY');
      }

      const reader = response.body.getReader();
      const chunks: Buffer[] = [];
      let totalBytes = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) {
            break;
          }
          if (value && value.byteLength > 0) {
            totalBytes += value.byteLength;
            if (totalBytes > MAX_CURATED_WAV_BYTES) {
              await reader.cancel().catch(() => undefined);
              throw new Error('WAV_DOWNLOAD_TOO_LARGE');
            }
            chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
          }
        }
      } finally {
        reader.releaseLock();
      }

      return Buffer.concat(chunks, totalBytes);
    } catch (error) {
      if (isNonRetryableSecurityOrCapError(error)) {
        throw error;
      }
      lastError = error;
      if (attempt < retries) {
        const isRealNetwork = fetchImpl === globalThis.fetch;
        const isRateLimited =
          error instanceof Error && (error.message === 'HTTP_429' || error.message === 'HTTP_503');
        const backoffMs = !isRealNetwork
          ? 25 * attempt
          : retryAfterMsHint > 0
            ? retryAfterMsHint
            : isRateLimited
              ? Math.min(12_000, 2000 * 2 ** (attempt - 1))
              : 600 * attempt;
        await new Promise(r => setTimeout(r, backoffMs));
      }
    }
  }
  throw new Error(`DOWNLOAD_FAILED(${initialUrl.href}): ${String(lastError)}`);
}

export async function syncCuratedVietnameseAudio(options?: {
  manifestPath?: string;
  publicRoot?: string;
  verifyOnly?: boolean;
}): Promise<{
  total: number;
  skippedVerified: number;
  downloadedVerified: number;
}> {
  const manifestPath = options?.manifestPath ?? DEFAULT_MANIFEST_PATH;
  const publicRoot = options?.publicRoot ?? DEFAULT_PUBLIC_ROOT;
  const verifyOnly = options?.verifyOnly ?? false;

  const rawManifest = JSON.parse(
    readFileSync(manifestPath, 'utf8'),
  ) as CuratedVietnameseAudioManifest;

  if (rawManifest.childData !== false) {
    throw new Error('ETHICAL_FIREWALL: childData must be strictly false in curated manifest.');
  }
  if (!Array.isArray(rawManifest.items) || rawManifest.items.length < 12) {
    throw new Error('MANIFEST_INCOMPLETE: expected at least 12 curated Vietnamese audio items.');
  }

  let skippedVerified = 0;
  let downloadedVerified = 0;

  for (const item of rawManifest.items) {
    const destPath = validateManifestEntry(item, publicRoot);
    if (!verifyOnly) {
      mkdirSync(dirname(destPath), { recursive: true });
    }

    if (existsSync(destPath)) {
      const existing = readFileSync(destPath);
      if (existing.length > MAX_CURATED_WAV_BYTES) {
        throw new Error('WAV_DOWNLOAD_TOO_LARGE');
      }
      const existingSha256 = sha256Hex(existing);
      const byteLengthMatches =
        item.byteLength === undefined || existing.length === item.byteLength;
      if (existingSha256 === item.wavSha256 && byteLengthMatches) {
        parseAndAssessPcm16Wav(existing);
        skippedVerified += 1;
        console.log(`SKIP_VERIFIED\t${item.slug}\t${item.publicPath}\tsha256=${existingSha256.slice(0, 16)}...`);
        continue;
      }
      if (verifyOnly) {
        throw new Error(
          !byteLengthMatches
            ? `BYTE_LENGTH_MISMATCH_ON_DISK:${item.slug}`
            : `HASH_MISMATCH_ON_DISK:${item.slug}`,
        );
      }
    } else if (verifyOnly) {
      throw new Error(`MISSING_ON_DISK:${item.slug}`);
    }

    if (downloadedVerified > 0) {
      await new Promise(r => setTimeout(r, 350));
    }
    const downloaded = await fetchUpstreamBytes(item.sourceUrl);
    if (item.byteLength !== undefined && downloaded.length !== item.byteLength) {
      throw new Error(
        `BYTE_LENGTH_MISMATCH(${item.slug}): expected ${item.byteLength}, got ${downloaded.length}`,
      );
    }

    const actualSha1 = sha1Hex(downloaded);
    if (actualSha1 !== item.upstreamSha1) {
      throw new Error(
        `UPSTREAM_SHA1_MISMATCH(${item.slug}): expected ${item.upstreamSha1}, got ${actualSha1}`,
      );
    }

    const actualSha256 = sha256Hex(downloaded);
    if (actualSha256 !== item.wavSha256) {
      throw new Error(
        `WAV_SHA256_MISMATCH(${item.slug}): expected ${item.wavSha256}, got ${actualSha256}`,
      );
    }

    const metrics = parseAndAssessPcm16Wav(downloaded);
    if (metrics.sampleRate !== item.sampleRate) {
      throw new Error(
        `SAMPLE_RATE_MISMATCH(${item.slug}): expected ${item.sampleRate}, got ${metrics.sampleRate}`,
      );
    }

    const tempPath = `${destPath}.tmp-${process.pid}`;
    try {
      writeFileSync(tempPath, downloaded);
      renameSync(tempPath, destPath);
    } finally {
      if (existsSync(tempPath)) {
        try {
          unlinkSync(tempPath);
        } catch {
          // Best-effort cleanup when rename failed.
        }
      }
    }
    downloadedVerified += 1;
    console.log(
      `DOWNLOADED_VERIFIED\t${item.slug}\t${item.publicPath}\tdur=${metrics.durationSeconds.toFixed(3)}s\trms=${metrics.rms.toFixed(4)}\tsha256=${actualSha256.slice(0, 16)}...`,
    );
  }

  console.log(
    `Curated Vietnamese CC0 audio sync complete: total=${rawManifest.items.length}, skippedVerified=${skippedVerified}, downloadedVerified=${downloadedVerified}.`,
  );
  return {
    total: rawManifest.items.length,
    skippedVerified,
    downloadedVerified,
  };
}

const isMain =
  Boolean(process.argv[1]) &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const verifyOnly = process.argv.includes('--verify-only');
  syncCuratedVietnameseAudio({ verifyOnly }).catch(error => {
    console.error('Curated Vietnamese audio sync failed:', error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
