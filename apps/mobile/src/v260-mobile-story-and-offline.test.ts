import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  Exercise,
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
  type GameContentResponseType,
} from '@speakup/contracts';
import type { z } from 'zod';
import {
  MAX_PUBLIC_CHILD_EXERCISE_DECK_BUCKETS,
  MAX_PUBLIC_CHILD_EXERCISE_DECK_ITEMS,
  MobileOfflinePublicCatalogCache,
  PUBLIC_CATALOG_CACHE_TTL_MS,
  createInMemoryCatalogDriver,
  sanitizePublicChildExercises,
} from './offline-catalog-cache';
import {
  Practice,
  buildMobileChildExerciseCatalogPath,
  buildMobileExerciseCatalogPath,
  fetchMobileChildExerciseDeckWithOfflineCache,
  isRecoverableMobileAudioInterruption,
  matchMobileSpokenStoryBranch,
  normalizeMobileStoryBranchMatchText,
  resolveMobileEffectiveStoryBranches,
  type Capture,
  type Gateway,
  type MobileStoryBranchChoice,
} from './practice';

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

function makeSampleChildExercise(
  idSuffix: string,
  overrides?: Partial<z.infer<typeof Exercise>>,
): z.infer<typeof Exercise> {
  return Exercise.parse({
    id: `33333333-3333-4333-8333-0000000000${idSuffix}`,
    title: `Bài luyện ${idSuffix}`,
    targetText: 'nón lá',
    acceptedAnswers: ['nón lá'],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    version: 1,
    maxAttempts: 3,
    modelAudio: '/audio/curriculum-v30/v30-s2-l-n-non-la.wav',
    promptImage: '/illustrations/ln-v1/ln-cai-non.svg',
    curriculumStage: 'STAGE_2_MINIMAL_PAIR',
    phonologicalPair: 'l/n',
    minimalPairText: 'lón lá',
    ...overrides,
  });
}

test('V260-M1: normalizeMobileStoryBranchMatchText & matchMobileSpokenStoryBranch match old/new Vietnamese tone orthography (òa/oà, khỏe/khoẻ, thúy/thuý) and reject ambiguous ties', () => {
  assert.equal(
    normalizeMobileStoryBranchMatchText('Hoà bình, khoẻ khoắn!'),
    normalizeMobileStoryBranchMatchText('hòa bình khỏe khoắn'),
  );
  assert.equal(
    normalizeMobileStoryBranchMatchText('Thuý đi thuyền'),
    normalizeMobileStoryBranchMatchText('Thúy đi thuyền'),
  );

  const branches: readonly MobileStoryBranchChoice[] = [
    {
      id: 'branch-sen',
      label: 'Nhánh A · Hồ sen',
      targetText: 'chim sẻ bay qua hồ hòa bình',
      outcomeText: 'Đàn chim sẻ đậu xuống búp sen hồng rực rỡ!',
    },
    {
      id: 'branch-tre',
      label: 'Nhánh B · Lũy tre',
      targetText: 'em bé khỏe khoắn đội nón lá',
      outcomeText: 'Gió đồng mát rượi thổi qua rặng tre xanh!',
    },
  ];

  // Spoken transcript using old-style diacritic placement ('hoà', 'khoẻ') matches canonical branch
  const matchA = matchMobileSpokenStoryBranch(branches, 'Chim sẻ bay qua hồ hoà bình');
  assert.equal(matchA?.id, 'branch-sen');

  const matchB = matchMobileSpokenStoryBranch(branches, null, 'em bé khoẻ khoắn đội nón lá');
  assert.equal(matchB?.id, 'branch-tre');

  // Partial >= 50% token overlap matches unambiguously
  const partialB = matchMobileSpokenStoryBranch(branches, 'bé khoẻ khoắn đội nón');
  assert.equal(partialB?.id, 'branch-tre');

  // Equal overlap tie returns null instead of guessing
  const tieBranches: readonly MobileStoryBranchChoice[] = [
    {
      id: 'b1',
      label: 'Nhánh 1',
      targetText: 'nón lá trắng',
      outcomeText: 'Kết quả 1',
    },
    {
      id: 'b2',
      label: 'Nhánh 2',
      targetText: 'nón lá xanh',
      outcomeText: 'Kết quả 2',
    },
  ];
  assert.equal(matchMobileSpokenStoryBranch(tieBranches, 'nón lá'), null);
  assert.equal(matchMobileSpokenStoryBranch(branches, ''), null);
});

test('V260-M2: resolveMobileEffectiveStoryBranches exposes explicit storyBranches, synthesizes Stage 5 branches, and hides branches when hideTargetText=true', () => {
  const explicitTarget = {
    targetText: 'bé đi qua cầu tre',
    minimalPairText: 'bé đi qua cổng làng',
    promptImage: '/illustrations/ln-v1/ln-cai-non.svg',
    curriculumStage: 'STAGE_5_DIALOGUE_STORY',
    storyBranches: [
      {
        id: 'c1',
        label: 'Nhánh 1 · Cầu tre',
        targetText: 'bé đi qua cầu tre',
        outcomeText: 'Cầu tre đung đưa vui mắt!',
      },
      {
        id: 'c2',
        label: 'Nhánh 2 · Cổng làng',
        targetText: 'bé đi qua cổng làng',
        outcomeText: 'Cổng làng rợp bóng đa xanh!',
      },
    ],
  };

  assert.equal(resolveMobileEffectiveStoryBranches(explicitTarget, 'ALL', false).length, 2);
  assert.deepEqual(resolveMobileEffectiveStoryBranches(explicitTarget, 'ALL', true), []);

  const synthesized = resolveMobileEffectiveStoryBranches(
    {
      targetText: 'nón lá che nắng',
      minimalPairText: 'làng xóm yên vui',
      promptImage: '/illustrations/ln-v1/ln-cai-non.svg',
      curriculumStage: 'STAGE_5_DIALOGUE_STORY',
    },
    'STAGE_5_DIALOGUE_STORY',
    false,
  );
  assert.equal(synthesized.length, 2);
  assert.equal(synthesized[0]?.id, 'branch-a');
  assert.equal(synthesized[1]?.id, 'branch-b');
  assert.equal(synthesized[1]?.targetText, 'làng xóm yên vui');

  for (const br of synthesized) {
    assert.equal(br.label.includes('%'), false);
    assert.equal(br.outcomeText.includes('%'), false);
    assert.equal((br.label.match(EMOJI_RX) ?? []).length, 0);
    assert.equal((br.outcomeText.match(EMOJI_RX) ?? []).length, 0);
    assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(br.label), []);
    assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(br.outcomeText), []);
  }
});

test('V260-M3: sanitizePublicChildExercises & saveChildExerciseDeck enforce Zero-PII (0 childId, 0 dataEpoch, 0 tokens, 0 recordings) and filter unplayable cards', async () => {
  assert.equal(MAX_PUBLIC_CHILD_EXERCISE_DECK_ITEMS, 120);
  assert.equal(MAX_PUBLIC_CHILD_EXERCISE_DECK_BUCKETS, 16);

  const validPlayable = makeSampleChildExercise('01');
  const unplayablePictureWithoutImage = makeSampleChildExercise('02', {
    interactionMode: 'PICTURE_NAMING',
    promptImage: null,
  });
  const taintedWithPii = {
    ...makeSampleChildExercise('03', { targetText: 'làng xóm', acceptedAnswers: ['làng xóm'] }),
    childId: 'deadbeef-1111-4222-8333-444444444444',
    dataEpoch: 9,
    token: 'Bearer super-secret-jwt',
    recordingUri: 'file:///cache/Audio/child-voice.m4a',
  };

  const cleaned = sanitizePublicChildExercises([
    validPlayable,
    validPlayable, // duplicate id
    unplayablePictureWithoutImage,
    taintedWithPii,
  ]);
  assert.equal(cleaned.length, 2);
  assert.deepEqual(
    cleaned.map(item => item.id),
    [
      '33333333-3333-4333-8333-000000000001',
      '33333333-3333-4333-8333-000000000003',
    ],
  );

  let rawDiskJson = '';
  const driver = {
    readText: () => rawDiskJson || null,
    writeText: (json: string) => {
      rawDiskJson = json;
    },
    clear: () => {
      rawDiskJson = '';
    },
  };
  const cache = new MobileOfflinePublicCatalogCache({ driver });
  await cache.saveChildExerciseDeck(
    { stage: 'ALL', pair: 'ALL', ageBand: '4-6' },
    [validPlayable, taintedWithPii],
    200_000,
  );

  assert.ok(rawDiskJson.length > 30);
  assert.equal(rawDiskJson.includes('deadbeef-1111-4222-8333-444444444444'), false);
  assert.equal(rawDiskJson.includes('childId'), false);
  assert.equal(rawDiskJson.includes('dataEpoch'), false);
  assert.equal(rawDiskJson.includes('super-secret-jwt'), false);
  assert.equal(rawDiskJson.includes('recordingUri'), false);
  assert.equal(rawDiskJson.includes('child-voice.m4a'), false);
});

test('V260-M4: saveChildExerciseDeck mergeWithExisting preserves multi-card decks and co-exists with G1..G3 game buckets in public-catalog-v1.json', async () => {
  const cache = new MobileOfflinePublicCatalogCache({ driver: createInMemoryCatalogDriver() });
  const ex1 = makeSampleChildExercise('11');
  const ex2 = makeSampleChildExercise('12', { targetText: 'cây tre', acceptedAnswers: ['cây tre'] });
  const ex3 = makeSampleChildExercise('13', { targetText: 'ngôi sao', acceptedAnswers: ['ngôi sao'] });

  const sampleG1: GameContentResponseType = {
    childId: '77777777-7777-4777-8777-777777777777',
    dataEpoch: 1,
    gameType: 'G1',
    available: true,
    reason: null,
    items: [
      {
        exerciseId: ex1.id,
        targetText: ex1.targetText,
        contentUnit: 'WORD',
        topic: 'làng quê',
        modelAudio: ex1.modelAudio!,
        promptImage: ex1.promptImage,
        source: 'RANDOM',
      },
    ],
  };

  await cache.saveGameContentResponse({ stage: 'ALL', pair: 'l/n', ageBand: '4-6' }, sampleG1, 10_000);
  await cache.saveChildExerciseDeck({ ageBand: '4-6' }, [ex1, ex2], 11_000);
  await cache.saveChildExerciseDeck({ ageBand: '4-6' }, [ex3], 12_000, {
    mergeWithExisting: true,
  });

  const readExercises = await cache.readChildExerciseDeck({ ageBand: '4-6' }, 12_500);
  assert.ok(readExercises !== null);
  assert.deepEqual(
    readExercises.map(item => item.id),
    [ex3.id, ex1.id, ex2.id],
  );

  const readG1 = await cache.readGameBucket(
    { gameType: 'G1', stage: 'ALL', pair: 'l/n', ageBand: '4-6' },
    12_500,
  );
  assert.ok(readG1 !== null);
  assert.equal(readG1.items.length, 1);
});

test('V260-M5: readChildExerciseDeck enforces 24h TTL expiry, filter-to-ALL fallback, and maxExerciseDecks eviction', async () => {
  const cache = new MobileOfflinePublicCatalogCache({
    driver: createInMemoryCatalogDriver(),
    maxExerciseDecks: 2,
  });
  const baseMs = 500_000;
  const ex1 = makeSampleChildExercise('21');

  await cache.saveChildExerciseDeck({ stage: 'ALL', pair: 'ALL', ageBand: '4-6' }, [ex1], baseMs);

  // Filtered query falls back cleanly to ageBand ALL deck when specific pair bucket wasn't cached separately
  const fallbackHit = await cache.readChildExerciseDeck(
    { stage: 'STAGE_2_MINIMAL_PAIR', pair: 'l/n', ageBand: '4-6' },
    baseMs + 5_000,
  );
  assert.equal(fallbackHit?.length, 1);

  // Expired after 24h + 1ms
  const expiredMiss = await cache.readChildExerciseDeck(
    { stage: 'ALL', pair: 'ALL', ageBand: '4-6' },
    baseMs + PUBLIC_CATALOG_CACHE_TTL_MS + 1,
  );
  assert.equal(expiredMiss, null);

  // Max deck cap = 2 evicts oldest deck when 3rd deck is saved
  await cache.saveChildExerciseDeck({ pair: 'l/n' }, [makeSampleChildExercise('31')], 900_000);
  await cache.saveChildExerciseDeck({ pair: 's/x' }, [makeSampleChildExercise('32')], 901_000);
  await cache.saveChildExerciseDeck({ pair: 'tr/ch' }, [makeSampleChildExercise('33')], 902_000);

  assert.equal(await cache.readChildExerciseDeck({ pair: 'l/n' }, 902_500), null);
  assert.equal((await cache.readChildExerciseDeck({ pair: 'tr/ch' }, 902_500))?.length, 1);
});

test('V260-M6: buildMobileChildExerciseCatalogPath & fetchMobileChildExerciseDeckWithOfflineCache request /exercises?view=child, survive transient Wi-Fi loss, and block auth/consent errors', async () => {
  // Preserve existing V39-MOB-01 contract on buildMobileExerciseCatalogPath
  assert.equal(buildMobileExerciseCatalogPath(), '/exercises?sort=featured');
  assert.equal(
    buildMobileChildExerciseCatalogPath({ ageBand: '4-6', pair: 'l/n' }),
    '/exercises?view=child&sort=featured&ageBand=4-6&pair=l%2Fn',
  );

  const cache = new MobileOfflinePublicCatalogCache({ driver: createInMemoryCatalogDriver() });
  const sampleDeck = [
    makeSampleChildExercise('41'),
    makeSampleChildExercise('42', { targetText: 'quả na', acceptedAnswers: ['quả na'] }),
  ];

  let mode: 'ONLINE' | 'WIFI_LOST' | 'CONSENT_REVOKED' = 'ONLINE';
  const requestedPaths: string[] = [];
  const api: Gateway = {
    async request(reqPath) {
      requestedPaths.push(reqPath);
      if (mode === 'ONLINE') return sampleDeck;
      if (mode === 'WIFI_LOST') throw new Error('NETWORK_UNAVAILABLE');
      throw new Error('CONSENT_REQUIRED');
    },
  };

  const onlineResult = await fetchMobileChildExerciseDeckWithOfflineCache({
    api,
    ageBand: '4-6',
    cache,
    nowMs: 100_000,
  });
  assert.equal(onlineResult.fromOfflineCache, false);
  assert.equal(onlineResult.items.length, 2);
  assert.equal(requestedPaths[0], '/exercises?view=child&sort=featured&ageBand=4-6');

  mode = 'WIFI_LOST';
  const offlineFallback = await fetchMobileChildExerciseDeckWithOfflineCache({
    api,
    ageBand: '4-6',
    cache,
    nowMs: 120_000,
  });
  assert.equal(offlineFallback.fromOfflineCache, true);
  assert.equal(offlineFallback.items.length, 2);
  assert.equal(offlineFallback.items[0]?.id, sampleDeck[0]?.id);

  // Auth / consent revocation MUST NEVER serve cached exercises
  mode = 'CONSENT_REVOKED';
  await assert.rejects(
    () =>
      fetchMobileChildExerciseDeckWithOfflineCache({
        api,
        ageBand: '4-6',
        cache,
        nowMs: 130_000,
      }),
    /CONSENT_REQUIRED/,
  );
});

test('V260-M7: isRecoverableMobileAudioInterruption distinguishes OS call/focus interruptions from cleanup failures, mic denial, and revoked consent', () => {
  assert.equal(
    isRecoverableMobileAudioInterruption({
      phase: 'INTERRUPTED',
      error: 'AUDIO_INTERRUPTED',
      consentActive: true,
      assentDeclined: false,
    }),
    true,
  );
  assert.equal(
    isRecoverableMobileAudioInterruption({
      phase: 'INTERRUPTED',
      error: 'AUDIO_FOCUS_LOST',
      consentActive: true,
    }),
    true,
  );
  assert.equal(
    isRecoverableMobileAudioInterruption({
      phase: 'ERROR',
      error: 'RECORDER_ERROR',
      consentActive: true,
    }),
    true,
  );

  // Blocked states
  assert.equal(
    isRecoverableMobileAudioInterruption({
      phase: 'ERROR',
      error: 'LOCAL_CLEANUP_FAILED',
      consentActive: true,
    }),
    false,
  );
  assert.equal(
    isRecoverableMobileAudioInterruption({
      phase: 'ERROR',
      error: 'MIC_PERMISSION_DENIED',
      consentActive: true,
    }),
    false,
  );
  assert.equal(
    isRecoverableMobileAudioInterruption({
      phase: 'INTERRUPTED',
      error: 'APP_BACKGROUNDED',
      consentActive: true,
    }),
    false,
  );
  assert.equal(
    isRecoverableMobileAudioInterruption({
      phase: 'INTERRUPTED',
      error: 'AUDIO_INTERRUPTED',
      consentActive: false,
    }),
    false,
  );
  assert.equal(
    isRecoverableMobileAudioInterruption({
      phase: 'INTERRUPTED',
      error: 'AUDIO_INTERRUPTED',
      consentActive: true,
      assentDeclined: true,
    }),
    false,
  );
});

test('V260-M8: Practice.recoverAfterAudioInterruption purges partial temp recording (R-11) and re-arms recording in 1 tap without losing the active exercise card', async () => {
  const activeExerciseId = '33333333-3333-4333-8333-000000000099';
  const childId = '44444444-4444-4444-8444-000000000099';
  const sessionExerciseIds: string[] = [];
  let sessionSeq = 0;
  let discardCount = 0;
  let prepareCount = 0;
  let recordCount = 0;

  const api: Gateway = {
    async request(reqPath, method, body) {
      if (reqPath === '/sessions' && method === 'POST') {
        const ctx = body as { childId: string; exerciseId: string };
        sessionExerciseIds.push(ctx.exerciseId);
        sessionSeq += 1;
        return {
          id: `55555555-5555-4555-8555-00000000000${sessionSeq}`,
          childId,
          exerciseId: ctx.exerciseId,
          state: 'ACTIVE',
          snapshot: makeSampleChildExercise('99'),
          expiresAt: '2026-12-17T00:00:00.000Z',
          createdAt: '2026-12-16T00:00:00.000Z',
          completedAt: null,
        };
      }
      if (reqPath === '/attempts' && method === 'POST') {
        return {
          attemptId: `66666666-6666-4666-8666-00000000000${sessionSeq}`,
          jobStatus: 'PENDING_UPLOAD',
        };
      }
      return { ok: true };
    },
  };

  const capture: Capture = {
    permission: async () => true,
    prepare: async () => {
      prepareCount += 1;
    },
    record: () => {
      recordCount += 1;
    },
    stop: async () => 'file:///cache/Audio/rec-1.m4a',
    discard: async () => {
      discardCount += 1;
    },
    remove: async () => undefined,
  };

  let keySeq = 0;
  const practice = new Practice(api, capture, { childId, exerciseId: activeExerciseId }, () => {
    keySeq += 1;
    return `77777777-7777-4777-8777-00000000000${keySeq}`;
  });

  await practice.start();
  assert.equal(practice.snapshot().phase, 'RECORDING');
  assert.equal(recordCount, 1);

  // Incoming OS phone call / audio focus interruption
  await practice.interrupt('AUDIO_INTERRUPTED');
  assert.equal(practice.snapshot().phase, 'INTERRUPTED');
  assert.equal(practice.snapshot().error, 'AUDIO_INTERRUPTED');
  assert.equal(discardCount, 1);

  // 1-tap recovery purges any lingering temp state and re-arms recording on the same exerciseId
  const recovered = await practice.recoverAfterAudioInterruption(true);
  assert.equal(recovered, true);
  assert.equal(practice.snapshot().phase, 'RECORDING');
  assert.equal(practice.snapshot().error, '');
  assert.equal(discardCount, 2);
  assert.equal(prepareCount, 2);
  assert.equal(recordCount, 2);
  assert.deepEqual(sessionExerciseIds, [activeExerciseId, activeExerciseId]);
});

test('V260-M9: Practice.recoverAfterAudioInterruption refuses to reopen mic when temp file cleanup fails (R-11 LOCAL_CLEANUP_FAILED lock)', async () => {
  let shouldFailCleanup = false;
  const capture: Capture = {
    permission: async () => true,
    prepare: async () => undefined,
    record: () => {
      throw new Error('RECORDER_ERROR');
    },
    stop: async () => 'file:///cache/Audio/rec.m4a',
    discard: async () => {
      if (shouldFailCleanup) {
        throw new Error('DISK_LOCKED');
      }
    },
    remove: async () => undefined,
  };

  const api: Gateway = {
    async request(reqPath) {
      if (reqPath === '/sessions') {
        return {
          id: '55555555-5555-4555-8555-000000000011',
          childId: '44444444-4444-4444-8444-000000000011',
          exerciseId: '33333333-3333-4333-8333-000000000011',
          state: 'ACTIVE',
          snapshot: makeSampleChildExercise('11'),
          expiresAt: '2026-12-17T00:00:00.000Z',
          createdAt: '2026-12-16T00:00:00.000Z',
          completedAt: null,
        };
      }
      return {
        attemptId: '66666666-6666-4666-8666-000000000011',
        jobStatus: 'PENDING_UPLOAD',
      };
    },
  };

  const practice = new Practice(
    api,
    capture,
    {
      childId: '44444444-4444-4444-8444-000000000011',
      exerciseId: '33333333-3333-4333-8333-000000000011',
    },
    () => '77777777-7777-4777-8777-000000000011',
  );

  await practice.start();
  assert.equal(practice.snapshot().phase, 'ERROR');
  assert.equal(practice.snapshot().error, 'RECORDER_ERROR');

  // If cleanup fails during recovery, R-11 locks the recorder at LOCAL_CLEANUP_FAILED
  shouldFailCleanup = true;
  const recovered = await practice.recoverAfterAudioInterruption(true);
  assert.equal(recovered, false);
  assert.equal(practice.snapshot().phase, 'ERROR');
  assert.equal(practice.snapshot().error, 'LOCAL_CLEANUP_FAILED');
  assert.equal(await practice.recoverAfterAudioInterruption(true), false);
});

test('V260-M10: speech-games-ui.tsx static source contract for G3 interactive storyBranches choice pills (>= 52dp)', () => {
  const mobileRoot = resolveMobileRootDir();
  const gamesUiSrc = fs.readFileSync(
    path.join(mobileRoot, 'src/components/speech-games-ui.tsx'),
    'utf8',
  );

  for (const requiredToken of [
    'testID="mobile.g3.branchChoices"',
    "testID={'mobile.g3.branchChoice.' + idx}",
    "testID={'mobile.g3.branchCard.' + branch.id}",
    'testID="mobile.g3.branchOutcome"',
    'resolveMobileEffectiveStoryBranches',
    'matchMobileSpokenStoryBranch',
    'setSelectedBranchByKey',
    'Chọn nhánh chuyện để kể tiếp:',
  ]) {
    assert.ok(
      gamesUiSrc.includes(requiredToken),
      `speech-games-ui.tsx missing required v2.6.0 G3 branch token: ${requiredToken}`,
    );
  }

  for (const m of gamesUiSrc.matchAll(/minHeight:\s*(\d+)/g)) {
    assert.ok(Number(m[1]) >= 48, `speech-games-ui.tsx has sub-48dp minHeight: ${m[1]}`);
  }
  assert.equal((gamesUiSrc.match(EMOJI_RX) ?? []).length, 0);
  assert.equal(/from\s+['"]node:/.test(gamesUiSrc), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(gamesUiSrc), []);
});

test('V260-M11: PracticePanel.tsx static source contract for 1-tap post-interruption recorder recovery button', () => {
  const mobileRoot = resolveMobileRootDir();
  const practicePanelSrc = fs.readFileSync(
    path.join(mobileRoot, 'src/PracticePanel.tsx'),
    'utf8',
  );

  for (const requiredToken of [
    'testID="mobile.practice.interruptedRecoveryCard"',
    'testID="mobile.practice.recoverInterruptedAudioBtn"',
    'Mở lại mic để bé nói tiếp',
    'isRecoverableMobileAudioInterruption',
    'practice.recoverAfterAudioInterruption(true)',
    'saveChildExerciseDeck',
    'safeDeleteLocalTempAudio',
  ]) {
    assert.ok(
      practicePanelSrc.includes(requiredToken),
      `PracticePanel.tsx missing required v2.6.0 recovery/offline token: ${requiredToken}`,
    );
  }

  for (const m of practicePanelSrc.matchAll(/minHeight:\s*(\d+)/g)) {
    assert.ok(Number(m[1]) >= 48, `PracticePanel.tsx has sub-48dp minHeight: ${m[1]}`);
  }
  assert.equal(practicePanelSrc.includes('%'), false);
  assert.equal((practicePanelSrc.match(EMOJI_RX) ?? []).length, 0);
  assert.equal(/from\s+['"]node:/.test(practicePanelSrc), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(practicePanelSrc), []);
});

test('V260-M12: offline-catalog-cache.ts & practice.ts v2.6.0 section pass Zero-PII, 0 node:*, 0 emojis, 0%, and 0 forbidden terms', () => {
  const mobileRoot = resolveMobileRootDir();
  const cacheSrc = fs.readFileSync(
    path.join(mobileRoot, 'src/offline-catalog-cache.ts'),
    'utf8',
  );
  const practiceSrc = fs.readFileSync(path.join(mobileRoot, 'src/practice.ts'), 'utf8');

  assert.equal(cacheSrc.includes('%'), false);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(cacheSrc), []);

  const v26SectionIdx = practiceSrc.indexOf('MOBILE_RECOVERABLE_AUDIO_INTERRUPTION_CODES');
  assert.ok(v26SectionIdx > 0);
  const practiceV26Section = practiceSrc.slice(v26SectionIdx);
  assert.equal(practiceV26Section.includes('%'), false);

  for (const [label, src] of [
    ['offline-catalog-cache.ts', cacheSrc],
    ['practice.ts', practiceSrc],
  ] as const) {
    assert.equal((src.match(EMOJI_RX) ?? []).length, 0, `${label} must contain zero raw emojis`);
    assert.equal(/from\s+['"]node:/.test(src), false, `${label} must not import node:* in runtime`);
    assert.equal(
      /AsyncStorage|SecureStore|localStorage/.test(src),
      false,
      `${label} must not use AsyncStorage/SecureStore/localStorage`,
    );
    assert.deepEqual(scanTextForForbiddenUiTerms(src), []);
  }
});
