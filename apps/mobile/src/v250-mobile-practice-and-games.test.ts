import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  GameContentResponse,
  buildVietnamesePhonologicalCompanionHint,
  sanitizeObservedTranscriptForCompanion,
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
  selectCompanionDisplayTips,
  type GameTypeValue,
} from '@speakup/contracts';
import {
  MAX_PUBLIC_CATALOG_BUCKETS,
  MOBILE_GAME_SLOW_REPLAY_RATE,
  MOBILE_GAME_YOUNG_CHILD_PROMPT_RATE,
  MOBILE_PRACTICE_SLOW_RATE,
  MobileOfflinePublicCatalogCache,
  PUBLIC_CATALOG_CACHE_FILENAME,
  PUBLIC_CATALOG_CACHE_TTL_MS,
  applyMobileAudioPlayerRate,
  buildPublicCatalogBucketKey,
  createExpoFileSystemCatalogDriver,
  createInMemoryCatalogDriver,
  isOfflineCatalogFallbackEligibleError,
  resolveMobileGamePromptPlaybackRate,
  sanitizePublicGameContentEntry,
  wrapMobileSamplePlayerWithRate,
  type ExpoCacheFileLike,
} from './offline-catalog-cache';
import { createMobileSamplePlaybackController } from './practice';

const EMOJI_RX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu;

function resolveRepoRootDir(): string {
  const cwd = process.cwd();
  if (fs.existsSync(path.join(cwd, 'apps/mobile/App.tsx'))) {
    return cwd;
  }
  const upTwo = path.resolve(cwd, '../..');
  return fs.existsSync(path.join(upTwo, 'apps/mobile/App.tsx')) ? upTwo : cwd;
}

function resolveMobileRootDir(): string {
  return path.join(resolveRepoRootDir(), 'apps/mobile');
}

function makeSampleGameContentResponse(
  gameType: GameTypeValue,
  childId = '99999999-8888-4777-8666-555555555555',
  dataEpoch = 7,
) {
  return GameContentResponse.parse({
    childId,
    dataEpoch,
    gameType,
    available: true,
    reason: null,
    items: [
      {
        exerciseId:
          gameType === 'G1'
            ? '11111111-1111-4111-8111-000000000101'
            : gameType === 'G2'
              ? '11111111-1111-4111-8111-000000000102'
              : '11111111-1111-4111-8111-000000000103',
        targetText: gameType === 'G3' ? 'Bé đội nón lá ra đồng' : 'nón lá',
        contentUnit: gameType === 'G3' ? 'SENTENCE' : 'WORD',
        topic: 'làng quê',
        modelAudio: '/audio/curriculum-v30/v30-s2-l-n-non-la.wav',
        promptImage: '/illustrations/ln-v1/ln-cai-non.svg',
        source: 'PLAN',
        curriculumStage: 'STAGE_2_MINIMAL_PAIR',
        phonologicalPair: 'l/n',
        minimalPairText: 'lón lá',
      },
    ],
  });
}

test('V250-M1: WCAG >= 48dp touch targets enforced on ui.tsx compact Button (+4dp hitSlop) and all minHeight declarations in PracticePanel.tsx & speech-games-ui.tsx', () => {
  const mobileRoot = resolveMobileRootDir();
  const uiSrc = fs.readFileSync(path.join(mobileRoot, 'src/ui.tsx'), 'utf8');

  assert.equal(uiSrc.includes('minHeight: 44'), false, 'ui.tsx must not use 44dp minHeight');
  assert.equal(uiSrc.includes('minHeight: 48'), true, 'ui.tsx compact Button must use minHeight: 48');
  assert.equal(
    uiSrc.includes('hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}'),
    true,
    'ui.tsx Button must include 4dp hitSlop padding',
  );

  for (const relPath of [
    'src/ui.tsx',
    'src/PracticePanel.tsx',
    'src/components/speech-games-ui.tsx',
  ]) {
    const src = fs.readFileSync(path.join(mobileRoot, relPath), 'utf8');
    const matches = [...src.matchAll(/minHeight:\s*(\d+)/g)];
    assert.ok(matches.length > 0, `Expected minHeight declarations in ${relPath}`);
    for (const m of matches) {
      const dp = Number(m[1]);
      assert.ok(
        dp >= 48,
        `${relPath} contains sub-48dp minHeight: ${dp} (must be >= 48dp for WCAG 2.2 / Android compliance)`,
      );
    }
  }
});

test('V250-M2: resolveMobileGamePromptPlaybackRate returns 0.78x for slow replay, 0.90x for 4-6 ageBand, and 1.0x for 7-8 / default', () => {
  assert.equal(MOBILE_PRACTICE_SLOW_RATE, 0.8);
  assert.equal(MOBILE_GAME_SLOW_REPLAY_RATE, 0.78);
  assert.equal(MOBILE_GAME_YOUNG_CHILD_PROMPT_RATE, 0.9);

  assert.equal(
    resolveMobileGamePromptPlaybackRate({ childAgeBand: '4-6', slowReplayOverride: false }),
    0.9,
  );
  assert.equal(
    resolveMobileGamePromptPlaybackRate({ childAgeBand: '7-8', slowReplayOverride: false }),
    1.0,
  );
  assert.equal(resolveMobileGamePromptPlaybackRate({ childAgeBand: null }), 1.0);
  assert.equal(
    resolveMobileGamePromptPlaybackRate({ childAgeBand: '4-6', slowReplayOverride: true }),
    0.78,
  );
  assert.equal(
    resolveMobileGamePromptPlaybackRate({ childAgeBand: '7-8', slowReplayOverride: true }),
    0.78,
  );
});

test('V250-M3: applyMobileAudioPlayerRate & wrapMobileSamplePlayerWithRate invoke setPlaybackRate(rate, "high"), scale duration for <1.0x, and survive disposed native players', () => {
  const rateCalls: Array<{ rate: number; quality: string | undefined }> = [];
  const statusHandlers: Array<
    (status: { didJustFinish?: boolean; duration?: number; error?: string | null }) => void
  > = [];
  let playCount = 0;

  const rawPlayer = {
    play() {
      playCount += 1;
    },
    pause() {},
    remove() {},
    setPlaybackRate(rate: number, quality?: 'low' | 'medium' | 'high') {
      rateCalls.push({ rate, quality });
    },
    addListener(
      _eventName: 'playbackStatusUpdate',
      cb: (status: { didJustFinish?: boolean; duration?: number; error?: string | null }) => void,
    ) {
      statusHandlers.push(cb);
      return { remove() {} };
    },
  };

  const wrapped = wrapMobileSamplePlayerWithRate(rawPlayer, 0.8);
  assert.equal(rateCalls.length, 1);
  assert.deepEqual(rateCalls[0], { rate: 0.8, quality: 'high' });

  const observedDurations: number[] = [];
  wrapped.addListener('playbackStatusUpdate', status => {
    if (typeof status.duration === 'number') {
      observedDurations.push(status.duration);
    }
  });

  wrapped.play();
  assert.equal(playCount, 1);
  assert.equal(rateCalls.length, 2);
  assert.deepEqual(rateCalls[1], { rate: 0.8, quality: 'high' });

  assert.equal(statusHandlers.length, 1);
  statusHandlers[0]!({ duration: 2.4, didJustFinish: false });
  assert.equal(observedDurations.length, 1);
  assert.ok(Math.abs(observedDurations[0]! - 3.0) < 1e-6, '2.4s at 0.8x must scale to 3.0s');

  const throwingPlayer = {
    playbackRate: 1.0,
    setPlaybackRate() {
      throw new Error('PLAYER_DISPOSED');
    },
  };
  assert.equal(applyMobileAudioPlayerRate(throwingPlayer, 0.78), 0.78);
  assert.equal(throwingPlayer.playbackRate, 0.78);
  assert.equal(applyMobileAudioPlayerRate(null, 0.8), 0.8);
});

test('V250-M4: MobileSamplePlaybackController plays 0.8x slow model audio, enters speaker cooldown, and stops immediately on background/stop', async () => {
  const states: Array<{ playing: boolean; cooldown: boolean; key: string | null }> = [];
  const listeners: Array<
    (status: { didJustFinish?: boolean; duration?: number; error?: string | null }) => void
  > = [];
  const setRateLog: number[] = [];
  let pausedCount = 0;
  let removedCount = 0;

  const controller = createMobileSamplePlaybackController({
    speakerCooldownMs: 30,
    defaultFallbackMs: 5500,
    configureAudioMode: async () => undefined,
    createPlayer: () =>
      wrapMobileSamplePlayerWithRate(
        {
          play() {},
          pause() {
            pausedCount += 1;
          },
          remove() {
            removedCount += 1;
          },
          setPlaybackRate(rate: number) {
            setRateLog.push(rate);
          },
          addListener(_ev, cb) {
            listeners.push(cb);
            return { remove() {} };
          },
        },
        MOBILE_PRACTICE_SLOW_RATE,
      ),
    onStateChange: snap => {
      states.push({
        playing: snap.isPlayingModelAudio,
        cooldown: snap.isSpeakerCooldown,
        key: snap.playingItemKey,
      });
    },
  });

  controller.play({
    uri: 'http://127.0.0.1:4000/audio/curriculum-v30/v30-s2-l-n-non-la.wav',
    itemKey: 'ex-1:primary-slow',
  });
  await Promise.resolve();
  await Promise.resolve();

  assert.deepEqual(setRateLog, [0.8, 0.8]);
  assert.equal(controller.snapshot().isPlayingModelAudio, true);
  assert.equal(controller.snapshot().playingItemKey, 'ex-1:primary-slow');

  assert.equal(listeners.length, 1);
  listeners[0]!({ duration: 1.6, didJustFinish: true });
  assert.equal(controller.snapshot().isPlayingModelAudio, false);
  assert.equal(controller.snapshot().isSpeakerCooldown, true);

  // AppState background stop clears cooldown immediately
  controller.stop();
  assert.equal(controller.snapshot().isSpeakerCooldown, false);
  assert.equal(controller.snapshot().isPlayingModelAudio, false);
  assert.ok(pausedCount >= 1 && removedCount >= 1);
});

test('V250-M5: PracticePanel adult-gated phonological hint passes observedTranscript=cleanObserved for syllable-specific parent coaching with 0% and 0 forbidden terms', () => {
  const cleanObserved = sanitizeObservedTranscriptForCompanion('  lón lá  ');
  assert.equal(cleanObserved, 'lón lá');

  const hintWithObserved = buildVietnamesePhonologicalCompanionHint({
    targetText: 'nón lá',
    acceptedAnswers: ['nón lá'],
    observedTranscript: cleanObserved,
    audience: 'ADULT_COMPANION_ONLY',
  });
  const tips = selectCompanionDisplayTips(hintWithObserved, 2);
  assert.ok(tips.length >= 1, 'Expected at least 1 adult phonological companion tip');
  assert.equal(hintWithObserved.consonantFocuses[0]?.observedInitial, 'l');

  for (const tip of tips) {
    assert.equal(tip.includes('%'), false);
    assert.equal((tip.match(EMOJI_RX) ?? []).length, 0);
    assert.deepEqual(scanTextForForbiddenUiTerms(tip), []);
  }
});

test('V250-M6: MobileOfflinePublicCatalogCache strips childId, dataEpoch, and per-child PLAN metadata (Zero-PII invariant)', async () => {
  const secretChildId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  const rawG1 = makeSampleGameContentResponse('G1', secretChildId, 42);

  const sanitized = sanitizePublicGameContentEntry(rawG1, 100_000);
  assert.ok(sanitized !== null);
  assert.equal(sanitized.gameType, 'G1');
  assert.equal(sanitized.items.length, 1);
  assert.equal(sanitized.items[0]?.source, 'RANDOM');

  let persistedRawJson = '';
  const inspectingDriver = {
    readText() {
      return persistedRawJson || null;
    },
    writeText(json: string) {
      persistedRawJson = json;
    },
    clear() {
      persistedRawJson = '';
    },
  };

  const cache = new MobileOfflinePublicCatalogCache({ driver: inspectingDriver });
  await cache.saveGameContentResponse(
    { stage: 'ALL', pair: 'l/n', ageBand: '4-6' },
    rawG1,
    100_000,
  );

  assert.ok(persistedRawJson.length > 20);
  assert.equal(persistedRawJson.includes(secretChildId), false, 'Cache JSON must contain 0 childId UUIDs');
  assert.equal(persistedRawJson.includes('childId'), false, 'Cache JSON must omit childId key');
  assert.equal(persistedRawJson.includes('dataEpoch'), false, 'Cache JSON must omit dataEpoch key');
  assert.equal(persistedRawJson.includes('"PLAN"'), false, 'Cache JSON must normalize source to RANDOM');
  assert.equal(persistedRawJson.includes('Bearer'), false, 'Cache JSON must contain 0 auth tokens');
});

test('V250-M7: createExpoFileSystemCatalogDriver writes and reads G1..G3 public catalog under Paths.cache/public-catalog-v1.json across restarts', async () => {
  const virtualDisk = new Map<string, string>();
  const fakeCacheDir = { uri: 'file:///data/user/0/host.exp.exponent/cache/' };

  class FakeExpoFile implements ExpoCacheFileLike {
    readonly uri: string;
    constructor(...uris: unknown[]) {
      const dir = uris[0] as { uri?: string };
      const name = String(uris[1] ?? '');
      this.uri = `${(dir?.uri ?? 'file:///cache/').replace(/\/+$/, '')}/${name}`;
    }
    get exists(): boolean {
      return virtualDisk.has(this.uri);
    }
    create(): void {
      if (!virtualDisk.has(this.uri)) {
        virtualDisk.set(this.uri, '');
      }
    }
    async text(): Promise<string> {
      const content = virtualDisk.get(this.uri);
      if (content === undefined) throw new Error('ENOENT');
      return content;
    }
    write(content: string): void {
      virtualDisk.set(this.uri, content);
    }
    delete(): void {
      virtualDisk.delete(this.uri);
    }
  }

  const driver1 = createExpoFileSystemCatalogDriver({
    File: FakeExpoFile,
    cacheDirectory: fakeCacheDir,
  });
  const writerCache = new MobileOfflinePublicCatalogCache({ driver: driver1 });

  const savedCount = await writerCache.saveTripleGameDeck(
    { stage: 'STAGE_2_MINIMAL_PAIR', pair: 'l/n', ageBand: '4-6' },
    [
      makeSampleGameContentResponse('G1'),
      makeSampleGameContentResponse('G2'),
      makeSampleGameContentResponse('G3'),
    ],
    500_000,
  );
  assert.equal(savedCount, 3);

  const expectedUri = `file:///data/user/0/host.exp.exponent/cache/${PUBLIC_CATALOG_CACHE_FILENAME}`;
  assert.equal(virtualDisk.has(expectedUri), true);

  // Fresh cache instance reading from the same virtual Expo FileSystem directory (simulating cold offline launch)
  const driver2 = createExpoFileSystemCatalogDriver({
    File: FakeExpoFile,
    cacheDirectory: fakeCacheDir,
  });
  const readerCache = new MobileOfflinePublicCatalogCache({ driver: driver2 });
  const deck = await readerCache.readTripleGameDeck(
    { stage: 'STAGE_2_MINIMAL_PAIR', pair: 'l/n', ageBand: '4-6' },
    500_000 + 60_000,
  );

  assert.equal(deck.hasUsableTargets, true);
  assert.equal(deck.g1.targets.length, 1);
  assert.equal(deck.g1.targets[0]?.modelAudioDurationMs, 1500);
  assert.equal(deck.g2.targets.length, 1);
  assert.equal(deck.g2.targets[0]?.modelAudioDurationMs, 1500);
  assert.equal(deck.g3.targets.length, 1);
  assert.equal(deck.g3.targets[0]?.modelAudioDurationMs, 1800);
});

test('V250-M8: MobileOfflinePublicCatalogCache enforces 24h TTL expiry and bounded bucket eviction', async () => {
  assert.equal(PUBLIC_CATALOG_CACHE_TTL_MS, 24 * 60 * 60 * 1000);
  assert.equal(MAX_PUBLIC_CATALOG_BUCKETS, 36);

  const cache = new MobileOfflinePublicCatalogCache({
    driver: createInMemoryCatalogDriver(),
    maxBuckets: 3,
  });

  const baseMs = 1_000_000;
  await cache.saveGameContentResponse(
    { stage: 'ALL', pair: 'l/n', ageBand: '4-6' },
    makeSampleGameContentResponse('G1'),
    baseMs,
  );

  // Just inside 24h TTL -> valid hit
  const hitBeforeExpiry = await cache.readGameBucket(
    { gameType: 'G1', stage: 'ALL', pair: 'l/n', ageBand: '4-6' },
    baseMs + PUBLIC_CATALOG_CACHE_TTL_MS - 1,
  );
  assert.ok(hitBeforeExpiry !== null);

  // Past 24h TTL -> expired and pruned
  const missAfterExpiry = await cache.readGameBucket(
    { gameType: 'G1', stage: 'ALL', pair: 'l/n', ageBand: '4-6' },
    baseMs + PUBLIC_CATALOG_CACHE_TTL_MS + 1,
  );
  assert.equal(missAfterExpiry, null);

  // Max bucket bound (maxBuckets = 3): oldest bucket evicted when 4th is written
  await cache.saveGameContentResponse(
    { stage: 'ALL', pair: 'l/n', ageBand: '4-6' },
    makeSampleGameContentResponse('G1'),
    2_000_000,
  );
  await cache.saveGameContentResponse(
    { stage: 'ALL', pair: 's/x', ageBand: '4-6' },
    makeSampleGameContentResponse('G1'),
    2_001_000,
  );
  await cache.saveGameContentResponse(
    { stage: 'ALL', pair: 'tr/ch', ageBand: '4-6' },
    makeSampleGameContentResponse('G1'),
    2_002_000,
  );
  await cache.saveGameContentResponse(
    { stage: 'ALL', pair: 'n/ng', ageBand: '4-6' },
    makeSampleGameContentResponse('G1'),
    2_003_000,
  );

  assert.equal(
    await cache.readGameBucket(
      { gameType: 'G1', stage: 'ALL', pair: 'l/n', ageBand: '4-6' },
      2_003_500,
    ),
    null,
    'Oldest bucket should be evicted once maxBuckets is exceeded',
  );
  assert.ok(
    (await cache.readGameBucket(
      { gameType: 'G1', stage: 'ALL', pair: 'n/ng', ageBand: '4-6' },
      2_003_500,
    )) !== null,
  );
});

test('V250-M9: MobileOfflinePublicCatalogCache rejects and clears corrupt or PII-tainted JSON envelopes', async () => {
  let stored: string | null = '{broken-json';
  let clearCalls = 0;
  const driver = {
    readText: () => stored,
    writeText: (s: string) => {
      stored = s;
    },
    clear: () => {
      clearCalls += 1;
      stored = null;
    },
  };

  const cache = new MobileOfflinePublicCatalogCache({ driver });
  assert.equal(
    await cache.readGameBucket({ gameType: 'G1', stage: 'ALL', pair: 'ALL', ageBand: 'ALL' }),
    null,
  );
  assert.equal(clearCalls, 1);
  assert.equal(stored, null);

  // Inject strict-violation PII key ('childId') into envelope
  const key = buildPublicCatalogBucketKey({
    gameType: 'G1',
    stage: 'ALL',
    pair: 'ALL',
    ageBand: 'ALL',
  });
  stored = JSON.stringify({
    schemaVersion: 1,
    childId: '11111111-2222-4333-8444-555555555555',
    buckets: {
      [key]: {
        gameType: 'G1',
        available: true,
        reason: null,
        items: [],
        cachedAtMs: 1000,
      },
    },
  });

  assert.equal(
    await cache.readGameBucket({ gameType: 'G1', stage: 'ALL', pair: 'ALL', ageBand: 'ALL' }, 1500),
    null,
  );
  assert.equal(clearCalls, 2);
  assert.equal(stored, null);
});

test('V250-M10: isOfflineCatalogFallbackEligibleError allows network/5xx fallback while blocking auth & revoked-consent errors', () => {
  assert.equal(isOfflineCatalogFallbackEligibleError(new Error('NETWORK_UNAVAILABLE')), true);
  assert.equal(isOfflineCatalogFallbackEligibleError(new Error('SERVER_UNAVAILABLE')), true);
  assert.equal(isOfflineCatalogFallbackEligibleError('TIMEOUT'), true);

  assert.equal(isOfflineCatalogFallbackEligibleError(new Error('UNAUTHORIZED')), false);
  assert.equal(isOfflineCatalogFallbackEligibleError(new Error('FORBIDDEN')), false);
  assert.equal(isOfflineCatalogFallbackEligibleError(new Error('CONSENT_REQUIRED')), false);
  assert.equal(isOfflineCatalogFallbackEligibleError('CHILD_NOT_FOUND'), false);
});

test('V250-M11: PracticePanel.tsx static source contract for 0,8x slow audio button & adult-only observedTranscript hint', () => {
  const mobileRoot = resolveMobileRootDir();
  const practicePanelSrc = fs.readFileSync(
    path.join(mobileRoot, 'src/PracticePanel.tsx'),
    'utf8',
  );

  for (const requiredToken of [
    'testID="play-slow-model-audio-button"',
    'Nghe chậm 0,8×',
    'onPlaySlowModelAudio',
    'wrapMobileSamplePlayerWithRate',
    'MOBILE_PRACTICE_SLOW_RATE',
    "rawPlayer.setPlaybackRate(rate, 'high')",
    'observedTranscript: cleanObserved',
  ]) {
    assert.ok(
      practicePanelSrc.includes(requiredToken),
      `PracticePanel.tsx missing required v2.5.0 token: ${requiredToken}`,
    );
  }

  assert.equal(
    practicePanelSrc.includes('%'),
    false,
    'PracticePanel.tsx must contain zero "%" symbols',
  );
  assert.equal(
    (practicePanelSrc.match(EMOJI_RX) ?? []).length,
    0,
    'PracticePanel.tsx must contain zero raw emojis',
  );
  assert.equal(
    /from\s+['"]node:/.test(practicePanelSrc),
    false,
    'PracticePanel.tsx must not import node:* modules',
  );
  assert.equal(
    /AsyncStorage|SecureStore|localStorage/.test(practicePanelSrc),
    false,
    'PracticePanel.tsx must not use persistent PII storage',
  );
  assert.deepEqual(scanTextForForbiddenUiTerms(practicePanelSrc), []);
});

test('V250-M12: speech-games-ui.tsx & offline-catalog-cache.ts static source contract for 0,78x slow replay, 0.90x 4-6 tempo, and Zero-PII Expo cache binding', () => {
  const mobileRoot = resolveMobileRootDir();
  const cacheSrc = fs.readFileSync(
    path.join(mobileRoot, 'src/offline-catalog-cache.ts'),
    'utf8',
  );
  const gamesUiSrc = fs.readFileSync(
    path.join(mobileRoot, 'src/components/speech-games-ui.tsx'),
    'utf8',
  );

  for (const requiredToken of [
    'testID="mobile.game.slowReplayBtn"',
    'Nghe chậm 0,78×',
    'minHeight: 52',
    'resolveMobileGamePromptPlaybackRate',
    "player.setPlaybackRate(promptRate, 'high')",
    'bindDefaultExpoFileSystemCache',
    'cacheDirectory: Paths.cache',
    'sharedMobileOfflineCatalogCache',
    'isOfflineCatalogFallbackEligibleError',
    'testID="mobile.game.offlineCatalogBanner"',
  ]) {
    assert.ok(
      gamesUiSrc.includes(requiredToken),
      `speech-games-ui.tsx missing required v2.5.0 token: ${requiredToken}`,
    );
  }

  assert.equal(cacheSrc.includes('%'), false, 'offline-catalog-cache.ts must contain zero "%"');
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(cacheSrc), []);

  for (const [label, src] of [
    ['offline-catalog-cache.ts', cacheSrc],
    ['speech-games-ui.tsx', gamesUiSrc],
  ] as const) {
    assert.equal((src.match(EMOJI_RX) ?? []).length, 0, `${label} must contain zero raw emojis`);
    assert.equal(
      /from\s+['"]node:/.test(src),
      false,
      `${label} must not import node:* modules in runtime`,
    );
    assert.equal(
      /AsyncStorage|SecureStore|localStorage/.test(src),
      false,
      `${label} must not use AsyncStorage/SecureStore/localStorage`,
    );
    assert.deepEqual(scanTextForForbiddenUiTerms(src), []);
  }
});
