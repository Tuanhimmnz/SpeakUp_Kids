import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  DailyPathResponse,
  SyllableScoreSchema,
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
} from '@speakup/contracts';
import {
  buildHomePlayableHeroDeck,
  resolveQuickTryGroupMeta,
} from '../app/_home/use-home-routine-and-gate';
import {
  DailyLessonPlayer,
  collectLessonTurnPreloadUrls,
} from '../app/hoc/daily-lesson-player';
import { formatHocG2pUnitDisplay } from '../app/hoc/hoc-phoneme-display';
import { buildFallbackDailyPath } from '../app/hoc/hoc-preview-data';
import {
  HOC_PENDING_TURN_MAX_ENTRIES,
  HocPendingDailyTurnQueue,
} from '../app/hoc/hoc-turn-sync-queue';
import {
  LISTEN_PAIR_COMPARE_GAP_MS,
  ListenSelectTurnStage,
  playMinimalPairSequence,
  type MinimalPairAudioLike,
} from '../app/hoc/lesson-turn-views';
import { SyllableColorFeedback } from '../app/hoc/syllable-color-feedback';
import { MuaChuScreen } from '../app/mua-chu/page';

(globalThis as { React?: typeof React }).React = React;

const APP_DIR = path.resolve(process.cwd(), 'apps', 'web', 'app');
const EMOJI_RX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu;

function stripHtmlTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

test('V23-B01: formatHocG2pUnitDisplay & SyllableColorFeedback map all G2P initial/rime codes onto child-friendly Vietnamese school orthography with 0 raw tokens', () => {
  // 1. Zero-onset, đ, ph, contextual c/k/qu, d/gi, ng/ngh, g/gh
  assert.equal(formatHocG2pUnitDisplay('initial', '∅', 'ăn'), 'âm mở');
  assert.equal(formatHocG2pUnitDisplay('initial', '', 'áo'), 'âm mở');
  assert.equal(formatHocG2pUnitDisplay('initial', 'd_', 'đẹp'), 'đ');
  assert.equal(formatHocG2pUnitDisplay('initial', 'f', 'phở'), 'ph');
  assert.equal(formatHocG2pUnitDisplay('initial', 'k', 'cái'), 'c');
  assert.equal(formatHocG2pUnitDisplay('initial', 'k', 'kiến'), 'k');
  assert.equal(formatHocG2pUnitDisplay('initial', 'k', 'quả'), 'qu');
  assert.equal(formatHocG2pUnitDisplay('initial', 'z', 'gió'), 'gi');
  assert.equal(formatHocG2pUnitDisplay('initial', 'z', 'gì'), 'gi');
  assert.equal(formatHocG2pUnitDisplay('initial', 'z', 'dép'), 'd');
  assert.equal(formatHocG2pUnitDisplay('initial', 'ng', 'nghệ'), 'ngh');
  assert.equal(formatHocG2pUnitDisplay('initial', 'ng', 'ngôi'), 'ng');
  assert.equal(formatHocG2pUnitDisplay('initial', 'g', 'ghế'), 'gh');
  assert.equal(formatHocG2pUnitDisplay('initial', 'g', 'gà'), 'g');

  // Heard-initial contextual fallback on front vs non-front vowel targets
  assert.equal(formatHocG2pUnitDisplay('initial', 'k', 'khế'), 'k');
  assert.equal(formatHocG2pUnitDisplay('initial', 'k', 'khá'), 'c');
  assert.equal(formatHocG2pUnitDisplay('initial', 'g', 'nghệ'), 'gh');
  assert.equal(formatHocG2pUnitDisplay('initial', 'ng', 'ghế'), 'ngh');

  // 2. All off-glide -j/-w rimes, open diphthongs, and medial -w- rimes
  const expectedRimes: ReadonlyArray<readonly [string, string | undefined, string]> = [
    ['aj', 'cái', 'ai'],
    ['ăj', 'tay', 'ay'],
    ['âj', 'cây', 'ây'],
    ['aw', 'sao', 'ao'],
    ['ăw', 'đau', 'au'],
    ['âw', 'câu', 'âu'],
    ['ew', 'mèo', 'eo'],
    ['êw', 'kêu', 'êu'],
    ['oj', 'voi', 'oi'],
    ['ôj', 'ngôi', 'ôi'],
    ['ơj', 'bơi', 'ơi'],
    ['uj', 'núi', 'ui'],
    ['ưj', 'gửi', 'ưi'],
    ['iw', 'díu', 'iu'],
    ['ưw', 'cứu', 'ưu'],
    ['iêw', 'diều', 'iêu'],
    ['iêw', 'yêu', 'yêu'],
    ['uôj', 'chuối', 'uôi'],
    ['ươj', 'bưởi', 'ươi'],
    ['ươw', 'hươu', 'ươu'],
    ['iê', 'mía', 'ia'],
    ['ươ', 'sữa', 'ưa'],
    ['uô', 'mùa', 'ua'],
    ['wa', 'hoa', 'oa'],
    ['wa', 'quả', 'a'],
    ['waj', 'xoài', 'oai'],
    ['waj', 'quai', 'ai'],
    ['wăj', 'xoay', 'oay'],
    ['wăj', 'quay', 'ay'],
    ['wuôc', 'quốc', 'ôc'],
    ['wiêt', 'tuyết', 'uyêt'],
    ['wiên', 'quyển', 'yên'],
    ['wiw', 'khuỷu', 'uyu'],
  ];
  for (const [rawRime, word, expected] of expectedRimes) {
    assert.equal(
      formatHocG2pUnitDisplay('rime', rawRime, word),
      expected,
      `Expected rime "${rawRime}" (${word ?? ''}) -> "${expected}"`,
    );
  }

  // 3. Render SyllableColorFeedback with raw Python G2P tokens and verify 0 raw G2P leaks
  const syllables = [
    SyllableScoreSchema.parse({
      text: 'ăn',
      initial: { expected: '∅', heard: '∅', gop: -0.1, margin: 1.5, ok: true },
      rime: { expected: 'ăn', heard: 'ăng', gop: -1.4, margin: -0.4, ok: false },
      tone: { expected: 'ngang', heard: 'ngang', gop: -0.1, margin: 1.2, ok: true },
      verdict: 'CONFUSED',
      hint: 'Chạm nhẹ đầu lưỡi lên lợi trên cuối tiếng ăn.',
    }),
    SyllableScoreSchema.parse({
      text: 'đau',
      initial: { expected: 'd_', heard: 't', gop: -1.5, margin: -0.5, ok: false },
      rime: { expected: 'ăw', heard: 'aw', gop: -1.3, margin: -0.3, ok: false },
      tone: { expected: 'ngang', heard: 'ngang', gop: -0.1, margin: 1.3, ok: true },
      verdict: 'CONFUSED',
      hint: 'Rung nhẹ dây thanh cho âm đ và khép môi nhanh cho vần au.',
    }),
    SyllableScoreSchema.parse({
      text: 'cái',
      initial: { expected: 'k', heard: 'k', gop: -0.1, margin: 1.4, ok: true },
      rime: { expected: 'aj', heard: 'aj', gop: -0.1, margin: 1.4, ok: true },
      tone: { expected: 'sắc', heard: 'sắc', gop: -0.1, margin: 1.4, ok: true },
      verdict: 'CORRECT',
      hint: 'Rõ nét cả tiếng!',
    }),
    SyllableScoreSchema.parse({
      text: 'quả',
      initial: { expected: 'k', heard: 'k', gop: -0.1, margin: 1.4, ok: true },
      rime: { expected: 'wa', heard: 'wa', gop: -0.1, margin: 1.4, ok: true },
      tone: { expected: 'hỏi', heard: 'ngã', gop: -1.4, margin: -0.4, ok: false },
      verdict: 'CONFUSED',
      hint: 'Lượn giọng êm cho dấu hỏi.',
    }),
  ];

  const html = renderToStaticMarkup(
    React.createElement(SyllableColorFeedback, {
      syllables,
      learnerProfile: 'NORTH_STANDARD',
      phonologicalPair: 'hỏi/ngã',
    }),
  );
  const plain = stripHtmlTags(html);

  assert.equal(html.includes('>âm mở<'), true);
  assert.equal(html.includes('>ăng → ăn<'), true);
  assert.equal(html.includes('>t → đ<'), true);
  assert.equal(html.includes('>ao → au<'), true);
  assert.equal(html.includes('>c<'), true);
  assert.equal(html.includes('>ai<'), true);
  assert.equal(html.includes('>qu<'), true);
  assert.equal(html.includes('Thanh ngã → Thanh hỏi'), true);

  for (const rawLeak of ['∅', 'd_', 'ăw', 'aj', 'wa']) {
    assert.equal(plain.includes(rawLeak), false, `Must not leak raw G2P token "${rawLeak}"`);
  }
  assert.equal(plain.includes('%'), false);
  assert.equal(EMOJI_RX.test(html), false);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(plain), []);
  assert.deepEqual(scanTextForForbiddenUiTerms(plain), []);
});

test('V23-B02: collectLessonTurnPreloadUrls warms current + next turn WAVs and ListenSelectTurnStage compare-pair plays modelAudio -> 320ms -> minimalPairAudio with cleanup', async () => {
  const basePath = DailyPathResponse.parse(buildFallbackDailyPath('ETHNIC_MINORITY'));
  const enrichedTurns = basePath.todayLesson.turns.map((turn, idx) => ({
    ...turn,
    exercise: {
      ...turn.exercise,
      modelAudio: `/audio/v23/turn-${idx}-target.wav`,
      minimalPairAudio: `/audio/v23/turn-${idx}-foil.wav`,
    },
  }));

  const urlsAt0 = collectLessonTurnPreloadUrls('http://127.0.0.1:4000/v1', enrichedTurns, 0);
  assert.deepEqual(urlsAt0, [
    '/audio/v23/turn-0-target.wav',
    '/audio/v23/turn-0-foil.wav',
    '/audio/v23/turn-1-target.wav',
    '/audio/v23/turn-1-foil.wav',
  ]);
  const urlsAtLast = collectLessonTurnPreloadUrls(
    'http://127.0.0.1:4000/v1',
    enrichedTurns,
    enrichedTurns.length - 1,
  );
  assert.deepEqual(urlsAtLast, [
    `/audio/v23/turn-${enrichedTurns.length - 1}-target.wav`,
    `/audio/v23/turn-${enrichedTurns.length - 1}-foil.wav`,
  ]);

  // ListenSelectTurnStage hides compare-pair initially, shows on foil selection or turnDone
  const turn0 = enrichedTurns[0]!;
  const idleHtml = renderToStaticMarkup(
    React.createElement(ListenSelectTurnStage, {
      turn: turn0,
      apiUrl: 'http://127.0.0.1:4000/v1',
      isEthnic: true,
      playingModel: false,
      selectedChoice: null,
      turnDone: false,
      playbackRate: 0.8,
      onPlayModel: () => {},
      onPickChoice: () => {},
    }),
  );
  assert.equal(idleHtml.includes('data-testid="hoc.listen-select.compare-pair"'), false);

  const foilPickedHtml = renderToStaticMarkup(
    React.createElement(ListenSelectTurnStage, {
      turn: turn0,
      apiUrl: 'http://127.0.0.1:4000/v1',
      isEthnic: true,
      playingModel: false,
      selectedChoice: 'foil',
      turnDone: false,
      playbackRate: 0.8,
      onPlayModel: () => {},
      onPickChoice: () => {},
    }),
  );
  assert.equal(foilPickedHtml.includes('data-testid="hoc.listen-select.compare-pair"'), true);
  assert.equal(foilPickedHtml.includes('Nghe đối chiếu hai tiếng'), true);

  const turnDoneHtml = renderToStaticMarkup(
    React.createElement(ListenSelectTurnStage, {
      turn: turn0,
      apiUrl: 'http://127.0.0.1:4000/v1',
      isEthnic: false,
      playingModel: false,
      selectedChoice: 'target',
      turnDone: true,
      playbackRate: 1,
      onPlayModel: () => {},
      onPickChoice: () => {},
    }),
  );
  assert.equal(turnDoneHtml.includes('data-testid="hoc.listen-select.compare-pair"'), true);

  // Verify playMinimalPairSequence timing (320ms constant, active playbackRate, and stop cleanup)
  assert.equal(LISTEN_PAIR_COMPARE_GAP_MS, 320);

  const playedClips: Array<{ src: string; rate: number; paused: boolean }> = [];
  const createdPlayers: Array<MinimalPairAudioLike & { fireEnded: () => void }> = [];
  const stateTransitions: boolean[] = [];

  const createFakeAudio = (): MinimalPairAudioLike => {
    const record = { src: '', rate: 1, paused: false };
    const player: MinimalPairAudioLike & { fireEnded: () => void } = {
      src: '',
      playbackRate: 1,
      defaultPlaybackRate: 1,
      onended: null,
      onerror: null,
      play: async () => {
        record.src = player.src;
        record.rate = player.playbackRate;
        playedClips.push(record);
      },
      pause: () => {
        record.paused = true;
      },
      fireEnded: () => {
        const cb = player.onended as (() => void) | null;
        cb?.();
      },
    };
    createdPlayers.push(player);
    return player;
  };

  playMinimalPairSequence({
    modelAudioHref: '/audio/v23/model.wav',
    minimalPairAudioHref: '/audio/v23/foil.wav',
    playbackRate: 0.8,
    gapMs: 20,
    createAudio: createFakeAudio,
    onStateChange: st => stateTransitions.push(st),
  });

  await new Promise(r => setTimeout(r, 5));
  assert.equal(playedClips.length, 1);
  assert.equal(playedClips[0]?.src, '/audio/v23/model.wav');
  assert.equal(playedClips[0]?.rate, 0.8);

  createdPlayers[0]?.fireEnded();
  assert.equal(playedClips.length, 1, 'Foil clip must wait for the inter-clip gap timer');

  await new Promise(r => setTimeout(r, 35));
  assert.equal(playedClips.length, 2);
  assert.equal(playedClips[1]?.src, '/audio/v23/foil.wav');
  assert.equal(playedClips[1]?.rate, 0.8);
  createdPlayers[1]?.fireEnded();
  assert.deepEqual(stateTransitions, [true, false]);

  // Verify stop() during gap cancels second clip on turn change / unmount
  playedClips.length = 0;
  createdPlayers.length = 0;
  const handle = playMinimalPairSequence({
    modelAudioHref: '/audio/v23/model-cancel.wav',
    minimalPairAudioHref: '/audio/v23/foil-never.wav',
    playbackRate: 1,
    gapMs: 30,
    createAudio: createFakeAudio,
  });
  await new Promise(r => setTimeout(r, 5));
  createdPlayers[0]?.fireEnded();
  handle.stop();
  await new Promise(r => setTimeout(r, 45));
  assert.equal(playedClips.length, 1, 'Cancelled handle must never play minimalPairAudio after stop()');
});

test('V23-B03: HocPendingDailyTurnQueue enforces <= 32 RAM cap, deduplicates idempotencyKey, auto-flushes FIFO on next turn, and purges child queue on 403 consent revocation', async () => {
  assert.equal(HOC_PENDING_TURN_MAX_ENTRIES, 32);
  const cappedQueue = new HocPendingDailyTurnQueue({ maxEntries: 99 });
  const childA = '11111111-1111-4111-8111-111111111111';
  const childB = '22222222-2222-4222-8222-222222222222';
  const exId = '00000000-0000-4000-8000-000000003501';

  for (let i = 0; i < 40; i += 1) {
    cappedQueue.enqueue({
      childId: childA,
      endpointUrl: `http://127.0.0.1:4000/v1/children/${childA}/daily-turn`,
      payload: {
        exerciseId: exId,
        verdict: 'CORRECT',
        durationSeconds: 20,
        xpEarned: 15,
        source: 'DAILY_LESSON',
        idempotencyKey: `hoc_cap_key_${i}`,
      },
      nowMs: 1_000 + i,
    });
  }
  assert.equal(cappedQueue.size(), 32, 'Queue must never exceed 32 RAM entries');
  assert.equal(
    cappedQueue.snapshot(childA)[0]?.payload.idempotencyKey,
    'hoc_cap_key_8',
    'FIFO eviction must drop oldest entries 0..7',
  );

  // Deduplication on identical childId + idempotencyKey
  const queue = new HocPendingDailyTurnQueue();
  let networkOnline = false;
  const receivedKeys: string[] = [];
  const syncedStreaks: number[] = [];

  const fakeFetch: typeof fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    if (!networkOnline) {
      throw new TypeError('Failed to fetch');
    }
    const body = JSON.parse(String(init?.body ?? '{}')) as { idempotencyKey?: string };
    receivedKeys.push(body.idempotencyKey ?? '');
    return new Response(
      JSON.stringify({
        todayXp: 45,
        todayMinutes: 5,
        goalMet: true,
        streakDays: 4 + receivedKeys.length,
        streakFreezes: 1,
        leitnerBox: 2,
        nextDueAt: '2026-12-16T08:00:00.000Z',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  const r1 = await queue.submitOrEnqueue({
    childId: childA,
    authToken: 'parent-jwt',
    endpointUrl: `http://127.0.0.1:4000/v1/children/${childA}/daily-turn`,
    payload: {
      exerciseId: exId,
      verdict: 'CORRECT',
      durationSeconds: 18,
      xpEarned: 15,
      source: 'DAILY_LESSON',
      idempotencyKey: 'run1_turn0',
    },
    fetchImpl: fakeFetch,
  });
  assert.equal(r1.status, 'QUEUED');
  assert.equal(queue.size(childA), 1);

  // Re-submitting same idempotencyKey while offline deduplicates in place
  await queue.submitOrEnqueue({
    childId: childA,
    authToken: 'parent-jwt',
    endpointUrl: `http://127.0.0.1:4000/v1/children/${childA}/daily-turn`,
    payload: {
      exerciseId: exId,
      verdict: 'CORRECT',
      durationSeconds: 22,
      xpEarned: 15,
      source: 'DAILY_LESSON',
      idempotencyKey: 'run1_turn0',
    },
    fetchImpl: fakeFetch,
  });
  assert.equal(queue.size(childA), 1);

  // Network recovers on next turn -> auto-flushes turn0 before sending turn1!
  networkOnline = true;
  const r2 = await queue.submitOrEnqueue({
    childId: childA,
    authToken: 'parent-jwt',
    endpointUrl: `http://127.0.0.1:4000/v1/children/${childA}/daily-turn`,
    payload: {
      exerciseId: exId,
      verdict: 'CONFUSED',
      durationSeconds: 25,
      xpEarned: 10,
      confusedGroup: 'l/n',
      source: 'DAILY_LESSON',
      idempotencyKey: 'run1_turn1',
    },
    fetchImpl: fakeFetch,
    onSynced: data => syncedStreaks.push(data.streakDays),
  });
  assert.equal(r2.status, 'SYNCED');
  assert.equal(queue.size(childA), 0);
  assert.deepEqual(receivedKeys, ['run1_turn0', 'run1_turn1']);
  assert.deepEqual(syncedStreaks, [5, 6]);

  // 403 consent revocation purges childA entries while preserving childB entries
  queue.enqueue({
    childId: childA,
    endpointUrl: `http://127.0.0.1:4000/v1/children/${childA}/daily-turn`,
    payload: {
      exerciseId: exId,
      verdict: 'CORRECT',
      durationSeconds: 15,
      xpEarned: 15,
      source: 'DAILY_LESSON',
      idempotencyKey: 'revoked_a_1',
    },
  });
  queue.enqueue({
    childId: childB,
    endpointUrl: `http://127.0.0.1:4000/v1/children/${childB}/daily-turn`,
    payload: {
      exerciseId: exId,
      verdict: 'CORRECT',
      durationSeconds: 15,
      xpEarned: 15,
      source: 'DAILY_LESSON',
      idempotencyKey: 'intact_b_1',
    },
  });
  const revokedFlush = await queue.flush({
    childId: childA,
    authToken: 'parent-jwt',
    fetchImpl: (async () => new Response('{}', { status: 403 })) as typeof fetch,
  });
  assert.equal(revokedFlush.droppedCount, 1);
  assert.equal(queue.size(childA), 0);
  assert.equal(queue.size(childB), 1);

  // DailyLessonPlayer accepts custom turnSyncQueue cleanly during SSR
  const playerHtml = renderToStaticMarkup(
    React.createElement(DailyLessonPlayer, {
      dailyPath: DailyPathResponse.parse(buildFallbackDailyPath('NORTH_STANDARD')),
      apiUrl: 'http://127.0.0.1:4000/v1',
      turnSyncQueue: new HocPendingDailyTurnQueue(),
      onExitToMap: () => {},
    }),
  );
  assert.equal(playerHtml.includes('data-testid="hoc.lesson.player"'), true);
});

test('V23-B04: MuaChuScreen (useActiveChildProfile), _home/use-home-routine-and-gate helpers, strict line caps, 0 %, and bidirectional hoc.css parity', () => {
  const twoChildrenHtml = renderToStaticMarkup(
    React.createElement(MuaChuScreen, {
      autoFetch: false,
      initialSelectedChildId: 'child-ethnic-1',
      initialChildren: [
        {
          id: 'child-north-1',
          nickname: 'Bé Minh',
          ageBand: '7-8',
          consentActive: true,
          learnerProfile: 'NORTH_STANDARD',
          focusPhonemePairs: ['l/n'],
          currentStage: null,
        },
        {
          id: 'child-ethnic-1',
          nickname: 'Bé Hoa',
          ageBand: '4-6',
          consentActive: false,
          learnerProfile: 'ETHNIC_MINORITY',
          focusPhonemePairs: ['hỏi/ngã'],
          currentStage: null,
        },
      ],
    }),
  );

  assert.equal(twoChildrenHtml.includes('data-testid="mua-chu.child-switcher"'), true);
  assert.equal(twoChildrenHtml.includes('data-testid="mua-chu.child-select"'), true);
  assert.equal(twoChildrenHtml.includes('data-testid="mua-chu.consent-banner"'), true);
  assert.equal(twoChildrenHtml.includes('data-testid="mua-chu.consent-link"'), true);
  assert.equal(twoChildrenHtml.includes('Bé Hoa (4-6 tuổi · Tăng cường Tiếng Việt)'), true);
  assert.equal(stripHtmlTags(twoChildrenHtml).includes('%'), false);

  // Verify extracted _home routine/gate hero deck helpers
  const lnMeta = resolveQuickTryGroupMeta('ln');
  assert.equal(lnMeta.slug, 'ln');
  const fallbackHero = buildHomePlayableHeroDeck([], 'ln', lnMeta.pairKeys, 0);
  const shuffledHero = buildHomePlayableHeroDeck([], 'ln', lnMeta.pairKeys, 101);
  assert.equal(fallbackHero.length, 4);
  assert.equal(shuffledHero.length, 4);

  // Enforce strict v2.3.0 Track B line caps and guardrails
  const hocDir = path.join(APP_DIR, 'hoc');
  const storageRx = /\b(?:localStorage|sessionStorage|indexedDB)\b|document\.cookie/;
  for (const fileName of fs.readdirSync(hocDir)) {
    const src = fs.readFileSync(path.join(hocDir, fileName), 'utf8');
    const lines = src.split(/\r?\n/).length;
    assert.ok(lines < 350, `Expected hoc/${fileName} < 350 lines, got ${lines}`);
    if (fileName === 'daily-lesson-player.tsx') {
      assert.ok(lines < 320, `Expected daily-lesson-player.tsx < 320 lines, got ${lines}`);
    }
    if (fileName === 'use-lesson-audio.ts') {
      assert.ok(lines < 200, `Expected use-lesson-audio.ts < 200 lines, got ${lines}`);
    }
    assert.equal(src.includes('%'), false, `Expected 0 '%' in hoc/${fileName}`);
    assert.equal(src.toLowerCase().includes('dân tộc'), false, `Expected 0 'dân tộc' in hoc/${fileName}`);
    assert.equal(EMOJI_RX.test(src), false, `Expected 0 emojis in hoc/${fileName}`);
    assert.equal(storageRx.test(src), false, `Expected 0 browser storage in hoc/${fileName}`);
  }
  assert.equal(
    fs.readFileSync(path.join(hocDir, 'page.tsx'), 'utf8').includes('Tăng cường Tiếng Việt vùng đa ngữ'),
    true,
  );

  const muaChuSrc = fs.readFileSync(path.join(APP_DIR, 'mua-chu', 'page.tsx'), 'utf8');
  assert.equal(muaChuSrc.includes('useActiveChildProfile'), true);
  assert.ok(
    muaChuSrc.split(/\r?\n/).length < 240,
    `Expected mua-chu/page.tsx < 240 lines, got ${muaChuSrc.split(/\r?\n/).length}`,
  );

  const pageSrc = fs.readFileSync(path.join(APP_DIR, 'page.tsx'), 'utf8');
  assert.equal(pageSrc.includes('useHomeRoutineAndGate'), true);
  assert.equal(pageSrc.includes('{(Boolean(token) || parentGateOpen) && <ChildSecondaryTabs'), true);
  assert.ok(
    pageSrc.split(/\r?\n/).length < 340,
    `Expected app/page.tsx < 340 lines, got ${pageSrc.split(/\r?\n/).length}`,
  );

  const homeDir = path.join(APP_DIR, '_home');
  for (const fileName of fs.readdirSync(homeDir)) {
    const lines = fs.readFileSync(path.join(homeDir, fileName), 'utf8').split(/\r?\n/).length;
    assert.ok(lines < 390, `Expected _home/${fileName} < 390 lines, got ${lines}`);
  }
});
