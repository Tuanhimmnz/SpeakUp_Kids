import {
  GameContentItem,
  GameContentResponse,
  GameType,
  type GameContentItemType,
  type GameTargetItem,
  type GameTypeValue,
} from '@speakup/contracts';
import { z } from 'zod';

export const PUBLIC_CATALOG_CACHE_FILENAME = 'public-catalog-v1.json';
export const PUBLIC_CATALOG_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_PUBLIC_CATALOG_BUCKETS = 36;

export const MOBILE_PRACTICE_SLOW_RATE = 0.8;
export const MOBILE_GAME_SLOW_REPLAY_RATE = 0.78;
export const MOBILE_GAME_YOUNG_CHILD_PROMPT_RATE = 0.9;

export interface MobileRateControllablePlayer {
  play(): void;
  pause(): void;
  remove(): void;
  setPlaybackRate?: (rate: number, pitchCorrectionQuality?: 'low' | 'medium' | 'high') => void;
  playbackRate?: number;
  addListener(
    eventName: 'playbackStatusUpdate',
    listener: (status: {
      didJustFinish?: boolean;
      duration?: number;
      error?: string | null;
    }) => void,
  ): { remove(): void };
}

export function resolveMobileGamePromptPlaybackRate(options?: {
  readonly childAgeBand?: string | null;
  readonly slowReplayOverride?: boolean;
}): number {
  if (options?.slowReplayOverride) {
    return MOBILE_GAME_SLOW_REPLAY_RATE;
  }
  if (options?.childAgeBand === '4-6') {
    return MOBILE_GAME_YOUNG_CHILD_PROMPT_RATE;
  }
  return 1.0;
}

export function applyMobileAudioPlayerRate(
  player:
    | {
        setPlaybackRate?: (rate: number, quality?: 'low' | 'medium' | 'high') => void;
        playbackRate?: number;
      }
    | null
    | undefined,
  rate: number,
): number {
  const safeRate = Number.isFinite(rate) && rate > 0 ? rate : 1.0;
  if (player) {
    try {
      if (typeof player.setPlaybackRate === 'function') {
        player.setPlaybackRate(safeRate, 'high');
      } else {
        player.playbackRate = safeRate;
      }
    } catch {
      try {
        player.playbackRate = safeRate;
      } catch {
        // Ignore rate assignment errors on disposed native player instances
      }
    }
  }
  return safeRate;
}

export function wrapMobileSamplePlayerWithRate(
  rawPlayer: MobileRateControllablePlayer,
  rate: number,
): MobileRateControllablePlayer {
  const safeRate = Number.isFinite(rate) && rate > 0 ? rate : 1.0;
  applyMobileAudioPlayerRate(rawPlayer, safeRate);
  return {
    play() {
      rawPlayer.play();
      applyMobileAudioPlayerRate(rawPlayer, safeRate);
    },
    pause() {
      rawPlayer.pause();
    },
    remove() {
      rawPlayer.remove();
    },
    addListener(eventName, listener) {
      return rawPlayer.addListener(eventName, status => {
        if (
          safeRate < 1 &&
          typeof status.duration === 'number' &&
          Number.isFinite(status.duration) &&
          status.duration > 0
        ) {
          listener({
            ...status,
            duration: status.duration / safeRate,
          });
          return;
        }
        listener(status);
      });
    },
  };
}

export const PublicCatalogBucketSchema = z
  .object({
    gameType: GameType,
    available: z.boolean(),
    reason: z.string().max(240).nullable(),
    items: z.array(GameContentItem).max(12),
    cachedAtMs: z.number().int().nonnegative(),
  })
  .strict();

export type PublicCatalogBucketEntry = z.infer<typeof PublicCatalogBucketSchema>;

export const PublicCatalogEnvelopeSchema = z
  .object({
    schemaVersion: z.literal(1),
    buckets: z.record(z.string(), PublicCatalogBucketSchema),
  })
  .strict();

export type PublicCatalogEnvelope = z.infer<typeof PublicCatalogEnvelopeSchema>;

export interface PublicCatalogFilterKeyInput {
  readonly gameType: GameTypeValue;
  readonly stage?: string | null;
  readonly pair?: string | null;
  readonly ageBand?: string | null;
}

export function buildPublicCatalogBucketKey(input: PublicCatalogFilterKeyInput): string {
  const cleanStage = (input.stage ?? 'ALL').trim() || 'ALL';
  const cleanPair = (input.pair ?? 'ALL').trim() || 'ALL';
  const cleanAge = (input.ageBand ?? 'ALL').trim() || 'ALL';
  return `${input.gameType}::stage=${cleanStage}::pair=${cleanPair}::age=${cleanAge}`;
}

export function sanitizePublicGameContentEntry(
  rawResponse: unknown,
  nowMs: number = Date.now(),
): PublicCatalogBucketEntry | null {
  const parsed = GameContentResponse.safeParse(rawResponse);
  if (!parsed.success) {
    return null;
  }
  const cleanItems: GameContentItemType[] = [];
  for (const item of parsed.data.items) {
    const publicItem = GameContentItem.safeParse({
      ...item,
      // Normalize source to RANDOM so zero per-child plan metadata is persisted on disk
      source: 'RANDOM',
    });
    if (publicItem.success) {
      cleanItems.push(publicItem.data);
    }
  }
  return PublicCatalogBucketSchema.parse({
    gameType: parsed.data.gameType,
    available: parsed.data.available,
    reason: parsed.data.reason,
    items: cleanItems,
    cachedAtMs: Math.max(0, Math.trunc(nowMs)),
  });
}

export function toMobileGameTargetsFromPublicBucket(
  bucket: PublicCatalogBucketEntry | null,
): {
  readonly targets: GameTargetItem[];
  readonly reason: string | null;
} {
  if (!bucket) {
    return { targets: [], reason: null };
  }
  const defaultDurationMs = bucket.gameType === 'G3' ? 1800 : 1500;
  return {
    targets: bucket.available
      ? bucket.items.map(item => ({
          ...item,
          modelAudioDurationMs: defaultDurationMs,
        }))
      : [],
    reason: bucket.reason,
  };
}

const NON_FALLBACK_AUTH_CONSENT_CODES = new Set<string>([
  'UNAUTHORIZED',
  'FORBIDDEN',
  'CONSENT_REQUIRED',
  'CHILD_NOT_FOUND',
]);

export function isOfflineCatalogFallbackEligibleError(cause: unknown): boolean {
  const code = cause instanceof Error ? cause.message.trim() : String(cause ?? '').trim();
  if (NON_FALLBACK_AUTH_CONSENT_CODES.has(code)) {
    return false;
  }
  return true;
}

export interface PublicCatalogStorageDriver {
  readText(): Promise<string | null> | string | null;
  writeText(serializedJson: string): Promise<void> | void;
  clear(): Promise<void> | void;
}

export interface ExpoCacheFileLike {
  readonly uri?: string;
  readonly exists: boolean;
  text(): Promise<string>;
  write(content: string): void;
  create?(options?: { overwrite?: boolean; intermediates?: boolean }): void;
  delete(): void;
}

export type ExpoFileConstructorLike = new (...uris: any[]) => ExpoCacheFileLike;

export interface ExpoFileSystemCacheBindings {
  readonly File: ExpoFileConstructorLike;
  readonly cacheDirectory: unknown;
}

export function createInMemoryCatalogDriver(): PublicCatalogStorageDriver {
  let memoryJson: string | null = null;
  return {
    readText() {
      return memoryJson;
    },
    writeText(serializedJson: string) {
      memoryJson = serializedJson;
    },
    clear() {
      memoryJson = null;
    },
  };
}

export function createExpoFileSystemCatalogDriver(
  bindings: ExpoFileSystemCacheBindings,
  fileName: string = PUBLIC_CATALOG_CACHE_FILENAME,
): PublicCatalogStorageDriver {
  const fallback = createInMemoryCatalogDriver();
  const resolveFile = (): ExpoCacheFileLike | null => {
    try {
      if (!bindings.cacheDirectory) return null;
      return new bindings.File(bindings.cacheDirectory, fileName);
    } catch {
      return null;
    }
  };

  return {
    async readText() {
      const file = resolveFile();
      if (!file) {
        return fallback.readText();
      }
      try {
        if (!file.exists) {
          return null;
        }
        return await file.text();
      } catch {
        return fallback.readText();
      }
    },
    async writeText(serializedJson: string) {
      await fallback.writeText(serializedJson);
      const file = resolveFile();
      if (!file) {
        return;
      }
      try {
        if (!file.exists && typeof file.create === 'function') {
          try {
            file.create();
          } catch {
            // File.write creates on modern Expo builds even when create() is omitted
          }
        }
        file.write(serializedJson);
      } catch {
        // Keep in-memory copy if cache directory write is temporarily unavailable
      }
    },
    async clear() {
      await fallback.clear();
      const file = resolveFile();
      if (!file) {
        return;
      }
      try {
        if (file.exists) {
          file.delete();
        }
      } catch {
        // Ignore cleanup race if cache file was already removed by OS
      }
    },
  };
}

export interface MobileOfflinePublicCatalogCacheOptions {
  readonly driver?: PublicCatalogStorageDriver;
  readonly ttlMs?: number;
  readonly maxBuckets?: number;
}

export class MobileOfflinePublicCatalogCache {
  private driver: PublicCatalogStorageDriver;
  private readonly ttlMs: number;
  private readonly maxBuckets: number;

  constructor(options?: MobileOfflinePublicCatalogCacheOptions) {
    this.driver = options?.driver ?? createInMemoryCatalogDriver();
    this.ttlMs =
      typeof options?.ttlMs === 'number' && options.ttlMs > 0
        ? options.ttlMs
        : PUBLIC_CATALOG_CACHE_TTL_MS;
    this.maxBuckets =
      typeof options?.maxBuckets === 'number' && options.maxBuckets >= 3
        ? Math.trunc(options.maxBuckets)
        : MAX_PUBLIC_CATALOG_BUCKETS;
  }

  setDriver(driver: PublicCatalogStorageDriver): void {
    this.driver = driver;
  }

  private isExpired(entry: PublicCatalogBucketEntry, nowMs: number): boolean {
    if (entry.cachedAtMs > nowMs + 60_000) {
      return true;
    }
    return nowMs - entry.cachedAtMs > this.ttlMs;
  }

  private async loadValidBuckets(
    nowMs: number,
  ): Promise<{ buckets: Record<string, PublicCatalogBucketEntry>; mutated: boolean }> {
    const rawText = await this.driver.readText();
    if (!rawText || !rawText.trim()) {
      return { buckets: {}, mutated: false };
    }
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      await this.driver.clear();
      return { buckets: {}, mutated: false };
    }
    const envelope = PublicCatalogEnvelopeSchema.safeParse(parsedJson);
    if (!envelope.success) {
      await this.driver.clear();
      return { buckets: {}, mutated: false };
    }

    const validBuckets: Record<string, PublicCatalogBucketEntry> = {};
    let mutated = false;
    for (const [key, bucket] of Object.entries(envelope.data.buckets)) {
      if (this.isExpired(bucket, nowMs)) {
        mutated = true;
        continue;
      }
      validBuckets[key] = bucket;
    }
    return { buckets: validBuckets, mutated };
  }

  private trimToMaxBuckets(
    buckets: Record<string, PublicCatalogBucketEntry>,
  ): Record<string, PublicCatalogBucketEntry> {
    const entries = Object.entries(buckets);
    if (entries.length <= this.maxBuckets) {
      return buckets;
    }
    entries.sort((a, b) => b[1].cachedAtMs - a[1].cachedAtMs);
    const trimmed: Record<string, PublicCatalogBucketEntry> = {};
    for (const [key, value] of entries.slice(0, this.maxBuckets)) {
      trimmed[key] = value;
    }
    return trimmed;
  }

  private async persistBuckets(buckets: Record<string, PublicCatalogBucketEntry>): Promise<void> {
    const bounded = this.trimToMaxBuckets(buckets);
    const envelope: PublicCatalogEnvelope = {
      schemaVersion: 1,
      buckets: bounded,
    };
    await this.driver.writeText(JSON.stringify(envelope));
  }

  async saveGameContentResponse(
    filter: Omit<PublicCatalogFilterKeyInput, 'gameType'>,
    rawResponse: unknown,
    nowMs: number = Date.now(),
  ): Promise<PublicCatalogBucketEntry | null> {
    const sanitized = sanitizePublicGameContentEntry(rawResponse, nowMs);
    if (!sanitized) {
      return null;
    }
    const { buckets } = await this.loadValidBuckets(nowMs);
    const key = buildPublicCatalogBucketKey({
      gameType: sanitized.gameType,
      stage: filter.stage,
      pair: filter.pair,
      ageBand: filter.ageBand,
    });
    buckets[key] = sanitized;
    await this.persistBuckets(buckets);
    return sanitized;
  }

  async saveTripleGameDeck(
    filter: {
      readonly stage?: string | null;
      readonly pair?: string | null;
      readonly ageBand?: string | null;
    },
    responses: readonly [unknown, unknown, unknown],
    nowMs: number = Date.now(),
  ): Promise<number> {
    const { buckets } = await this.loadValidBuckets(nowMs);
    let savedCount = 0;
    for (const raw of responses) {
      const sanitized = sanitizePublicGameContentEntry(raw, nowMs);
      if (!sanitized) continue;
      const key = buildPublicCatalogBucketKey({
        gameType: sanitized.gameType,
        stage: filter.stage,
        pair: filter.pair,
        ageBand: filter.ageBand,
      });
      buckets[key] = sanitized;
      savedCount += 1;
    }
    if (savedCount > 0) {
      await this.persistBuckets(buckets);
    }
    return savedCount;
  }

  async readGameBucket(
    filter: PublicCatalogFilterKeyInput,
    nowMs: number = Date.now(),
  ): Promise<PublicCatalogBucketEntry | null> {
    const { buckets, mutated } = await this.loadValidBuckets(nowMs);
    if (mutated) {
      await this.persistBuckets(buckets);
    }
    const key = buildPublicCatalogBucketKey(filter);
    return buckets[key] ?? null;
  }

  async readTripleGameDeck(
    filter: {
      readonly stage?: string | null;
      readonly pair?: string | null;
      readonly ageBand?: string | null;
    },
    nowMs: number = Date.now(),
  ): Promise<{
    readonly hasUsableTargets: boolean;
    readonly g1: { readonly targets: GameTargetItem[]; readonly reason: string | null };
    readonly g2: { readonly targets: GameTargetItem[]; readonly reason: string | null };
    readonly g3: { readonly targets: GameTargetItem[]; readonly reason: string | null };
  }> {
    const { buckets, mutated } = await this.loadValidBuckets(nowMs);
    if (mutated) {
      await this.persistBuckets(buckets);
    }
    const g1 = toMobileGameTargetsFromPublicBucket(
      buckets[
        buildPublicCatalogBucketKey({
          gameType: 'G1',
          stage: filter.stage,
          pair: filter.pair,
          ageBand: filter.ageBand,
        })
      ] ?? null,
    );
    const g2 = toMobileGameTargetsFromPublicBucket(
      buckets[
        buildPublicCatalogBucketKey({
          gameType: 'G2',
          stage: filter.stage,
          pair: filter.pair,
          ageBand: filter.ageBand,
        })
      ] ?? null,
    );
    const g3 = toMobileGameTargetsFromPublicBucket(
      buckets[
        buildPublicCatalogBucketKey({
          gameType: 'G3',
          stage: filter.stage,
          pair: filter.pair,
          ageBand: filter.ageBand,
        })
      ] ?? null,
    );
    const hasUsableTargets =
      g1.targets.length > 0 || g2.targets.length > 0 || g3.targets.length > 0;
    return {
      hasUsableTargets,
      g1,
      g2,
      g3,
    };
  }

  async clear(): Promise<void> {
    await this.driver.clear();
  }
}

export const sharedMobileOfflineCatalogCache = new MobileOfflinePublicCatalogCache();

export function bindDefaultExpoFileSystemCache(bindings: ExpoFileSystemCacheBindings): void {
  sharedMobileOfflineCatalogCache.setDriver(createExpoFileSystemCatalogDriver(bindings));
}
