import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
} from '@speakup/contracts';
import {
  clearAppSession,
  getWordRainMuted,
  setWordRainMuted,
} from '../app/_ui/session-store';
import {
  WORD_RAIN_DEFAULT_ROUND_MS,
  WORD_RAIN_LEXICON,
  WORD_RAIN_PRE_ROLL_MS,
  WORD_RAIN_WAVEFORM_BARS,
  WordRainCanvas,
  applyWordRainPronunciationResult,
  beginWordRainListening,
  beginWordRainScoring,
  buildWordRainReviewEntries,
  cancelWordRainListening,
  createInitialWordRainState,
  createSyntheticMono16kWavBlob,
  createWordRainFallingCard,
  drainPendingWordRainDailyTurns,
  evaluateSpokenTranscriptAgainstCards,
  finishWordRainRound,
  getEffectiveFallSpeedMultiplier,
  getEffectiveModelPlaybackRate,
  pauseWordRainRound,
  playWordRainHarmonicChime,
  renderWordRainCanvasFrame,
  resolveWordRainCardRenderMode,
  resumeWordRainRound,
  scoreWordRainUtteranceWav,
  setWordRainSlowMode,
  startWordRainBasketReviewRound,
  startWordRainRound,
  stepWordRainEngine,
  submitWordRainDailyTurn,
} from '../app/components/word-rain';
import MuaChuPage, { fetchChildDueReviewItems } from '../app/mua-chu/page';

(globalThis as { React?: typeof React }).React = React;

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(TEST_DIR, '../app');
const EMOJI_RX = /[\p{Extended_Pictographic}\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

function stripHtmlTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

test('WR-01: State machine transitions Ready -> Falling -> Paused -> Falling -> Listening -> Scoring -> Falling -> Summary', () => {
  const ready = createInitialWordRainState({ level: 1, phonemeGroup: 'L_N' });
  assert.equal(ready.phase, 'Ready');
  assert.equal(ready.remainingMs, WORD_RAIN_DEFAULT_ROUND_MS);
  assert.equal(ready.activeCards.length, 0);

  const falling = startWordRainRound(ready);
  assert.equal(falling.phase, 'Falling');
  assert.equal(falling.activeCards.length >= 1, true);

  const paused = pauseWordRainRound(falling);
  assert.equal(paused.phase, 'Paused');

  const resumed = resumeWordRainRound(paused);
  assert.equal(resumed.phase, 'Falling');

  const listening = beginWordRainListening(resumed);
  assert.equal(listening.phase, 'Listening');

  const cancelled = cancelWordRainListening(listening);
  assert.equal(cancelled.phase, 'Falling');

  const listeningAgain = beginWordRainListening(cancelled);
  const scoring = beginWordRainScoring(listeningAgain);
  assert.equal(scoring.phase, 'Scoring');

  const afterNoMatch = applyWordRainPronunciationResult(scoring, {
    verdict: 'NO_MATCH',
  });
  assert.equal(afterNoMatch.phase, 'Falling');

  const summary = finishWordRainRound(afterNoMatch);
  assert.equal(summary.phase, 'Summary');
  assert.equal(summary.remainingMs, 0);
  assert.equal(
    summary.recentEvents.some(ev => ev.type === 'ROUND_COMPLETED'),
    true,
  );
});

test('WR-02: Pause invariant — falling cards and countdown timer freeze with zero drift while Paused', () => {
  const started = startWordRainRound(
    createInitialWordRainState({ level: 2, phonemeGroup: 'L_N' }),
  );
  const movedOnce = stepWordRainEngine(started, 200);
  assert.equal(movedOnce.activeCards[0]!.y > started.activeCards[0]!.y, true);

  const paused = pauseWordRainRound(movedOnce);
  assert.equal(paused.phase, 'Paused');
  const frozenY = paused.activeCards.map(c => c.y);
  const frozenRemainingMs = paused.remainingMs;

  let cur = paused;
  for (let frame = 0; frame < 30; frame += 1) {
    cur = stepWordRainEngine(cur, 150);
  }

  assert.equal(cur.phase, 'Paused');
  assert.equal(cur.remainingMs, frozenRemainingMs);
  assert.deepEqual(
    cur.activeCards.map(c => c.y),
    frozenY,
    'Card y coordinates must not drift by even a sub-pixel while Paused',
  );

  const unpaused = resumeWordRainRound(cur);
  const movedAfterResume = stepWordRainEngine(unpaused, 200);
  assert.equal(movedAfterResume.activeCards[0]!.y > frozenY[0]!, true);
});

test('WR-03: Slow mode 0.8x scales card fall velocity by 0.8 and model audio playbackRate to 0.8', () => {
  const base = startWordRainRound(
    createInitialWordRainState({ level: 1, phonemeGroup: 'L_N', slowMode: false }),
  );
  const slow = setWordRainSlowMode(base, true);

  assert.equal(getEffectiveFallSpeedMultiplier(false), 1.0);
  assert.equal(getEffectiveFallSpeedMultiplier(true), 0.8);
  assert.equal(getEffectiveModelPlaybackRate(false), 1.0);
  assert.equal(getEffectiveModelPlaybackRate(true), 0.8);

  const initialY = base.activeCards[0]!.y;
  const steppedNormal = stepWordRainEngine(base, 200);
  const steppedSlow = stepWordRainEngine(slow, 200);

  const dyNormal = steppedNormal.activeCards[0]!.y - initialY;
  const dySlow = steppedSlow.activeCards[0]!.y - initialY;
  assert.equal(dyNormal > 0, true);
  assert.equal(Math.abs(dySlow / dyNormal - 0.8) < 1e-9, true);
});

test('WR-04: Tier 3 spawns minimal-pair competitors simultaneously (nón/lón and cá/cát)', () => {
  const tier3Ln = startWordRainRound(
    createInitialWordRainState({ level: 3, phonemeGroup: 'L_N' }),
  );
  const lnWords = tier3Ln.activeCards.map(c => c.word);
  assert.equal(lnWords.includes('nón'), true);
  assert.equal(lnWords.includes('lón'), true);

  const tier3Coda = startWordRainRound(
    createInitialWordRainState({ level: 3, phonemeGroup: 'FINAL_CONSONANT' }),
  );
  const codaWords = tier3Coda.activeCards.map(c => c.word);
  assert.equal(codaWords.includes('cá'), true);
  assert.equal(codaWords.includes('cát'), true);
});

test('WR-05: CORRECT bursts matched card into golden stars, increments XP, and queues DAILY_TURN CORRECT', () => {
  const nonEntry = WORD_RAIN_LEXICON.find(e => e.id === 'wr-ln-non')!;
  const card = createWordRainFallingCard({
    entry: nonEntry,
    ageBand: '4-6',
    level: 1,
    lane: 1,
    stageWidth: 760,
    instanceSeq: 1,
    startY: 160,
  });

  const state = {
    ...startWordRainRound(createInitialWordRainState({ level: 1, ageBand: '4-6' })),
    activeCards: [card],
    phase: 'Scoring' as const,
  };

  const verdict = evaluateSpokenTranscriptAgainstCards('nón', state.activeCards);
  assert.equal(verdict.verdict, 'CORRECT');
  assert.equal(verdict.matchedWord, 'nón');

  const next = applyWordRainPronunciationResult(state, verdict);
  assert.equal(next.phase, 'Falling');
  assert.equal(next.xp, 10);
  assert.equal(next.correctCount, 1);
  assert.equal(next.starParticles.length, 14);
  assert.equal(next.masteredWords.includes('nón'), true);
  assert.equal(
    next.recentEvents.some(ev => ev.type === 'PLAY_CHIME' && ev.xpAwarded === 10),
    true,
  );

  const drained = drainPendingWordRainDailyTurns(next);
  assert.equal(drained.turns.length, 1);
  assert.equal(drained.turns[0]!.verdict, 'CORRECT');
  assert.equal(drained.turns[0]!.source, 'WORD_RAIN');
  assert.equal(drained.turns[0]!.xpEarned, 10);

  // Tier 3 minimal-pair wave awards +15 XP
  const tier3Card = createWordRainFallingCard({
    entry: nonEntry,
    ageBand: '7-8',
    level: 3,
    lane: 0,
    stageWidth: 760,
    instanceSeq: 2,
    isMinimalPairWave: true,
  });
  const tier3State = {
    ...startWordRainRound(createInitialWordRainState({ level: 3, ageBand: '7-8' })),
    activeCards: [tier3Card],
    phase: 'Scoring' as const,
  };
  const tier3Next = applyWordRainPronunciationResult(tier3State, {
    verdict: 'CORRECT',
    matchedWord: 'nón',
  });
  assert.equal(tier3Next.xp, 15);
});

test('WR-06: CONFUSED keeps XP unchanged (0 penalty), glows & slows card, shows articulatory hint, and replays Northern model audio', () => {
  const nonEntry = WORD_RAIN_LEXICON.find(e => e.id === 'wr-ln-non')!;
  const card = createWordRainFallingCard({
    entry: nonEntry,
    ageBand: '4-6',
    level: 2,
    lane: 1,
    stageWidth: 760,
    instanceSeq: 10,
    startY: 180,
  });

  const baseState = {
    ...startWordRainRound(
      createInitialWordRainState({ level: 2, ageBand: '4-6', slowMode: true }),
    ),
    xp: 30,
    activeCards: [card],
    phase: 'Scoring' as const,
  };

  // Child confused minimal pair: said "lón" while "nón" is falling
  const evaluated = evaluateSpokenTranscriptAgainstCards('lón', baseState.activeCards);
  assert.equal(evaluated.verdict, 'CONFUSED');

  const afterConfused = applyWordRainPronunciationResult(baseState, evaluated);
  assert.equal(afterConfused.xp, 30, 'CONFUSED must apply 0 XP penalty');
  assert.equal(afterConfused.confusedCount, 1);
  assert.equal(afterConfused.activeCards.length, 1);
  assert.equal(afterConfused.activeCards[0]!.confusedGlowRemainingMs > 0, true);
  assert.ok(afterConfused.activeHintBanner);
  assert.equal(afterConfused.activeHintBanner.hint.includes('nón'), true);

  const replayEv = afterConfused.recentEvents.find(
    ev => ev.type === 'REPLAY_MODEL_AUDIO',
  );
  assert.ok(replayEv && replayEv.type === 'REPLAY_MODEL_AUDIO');
  assert.equal(replayEv.playbackRate, 0.8);
  assert.equal(replayEv.modelAudioUrl, nonEntry.modelAudioUrl);

  // Verify confused card falls slower briefly (0.45x factor) so child has time to retry
  const normalRef = {
    ...afterConfused,
    activeCards: [{ ...afterConfused.activeCards[0]!, confusedGlowRemainingMs: 0 }],
  };
  const dyConfused =
    stepWordRainEngine(afterConfused, 200).activeCards[0]!.y - card.y;
  const dyNormal =
    stepWordRainEngine(normalRef, 200).activeCards[0]!.y - card.y;
  assert.equal(dyConfused < dyNormal, true);
});

test('WR-07: Ground touch (y >= groundY) lands card gently in Leitner review basket with 0 XP penalty and queues CONFUSED WORD_RAIN daily-turn', () => {
  const caEntry = WORD_RAIN_LEXICON.find(e => e.id === 'wr-fc-ca')!;
  const init = startWordRainRound(
    createInitialWordRainState({ level: 1, phonemeGroup: 'FINAL_CONSONANT' }),
  );
  const nearGroundCard = createWordRainFallingCard({
    entry: caEntry,
    ageBand: '4-6',
    level: 1,
    lane: 1,
    stageWidth: init.stageWidth,
    instanceSeq: 77,
    startY: init.groundY - 2,
  });

  const preLand = {
    ...init,
    xp: 20,
    activeCards: [nearGroundCard],
  };

  const landed = stepWordRainEngine(preLand, 180);
  assert.equal(landed.xp, 20, 'Landing in woven basket must apply 0 XP penalty');
  assert.equal(landed.missedForReview.length, 1);
  assert.equal(landed.missedForReview[0]!.word, 'cá');
  assert.equal(landed.basketCatchPulseMs > 0, true);
  assert.equal(
    landed.recentEvents.some(ev => ev.type === 'CARD_LANDED_IN_BASKET'),
    true,
  );

  const reviewTurn = landed.pendingDailyTurns.find(
    t => t.reason === 'BASKET_REVIEW',
  );
  assert.ok(reviewTurn);
  assert.equal(reviewTurn.verdict, 'CONFUSED');
  assert.equal(reviewTurn.source, 'WORD_RAIN');
  assert.equal(reviewTurn.word, 'cá');
});

test('WR-08: 16 kHz PCM WAV generator, /pronunciation-quick client, /voice-lab/transcribe fallback, and /daily-turn client', async () => {
  assert.equal(WORD_RAIN_PRE_ROLL_MS, 280);
  const wavBlob = createSyntheticMono16kWavBlob(300, 220);
  assert.equal(wavBlob.type, 'audio/wav');
  const buf = await wavBlob.arrayBuffer();
  const view = new DataView(buf);
  const riff = String.fromCharCode(
    view.getUint8(0),
    view.getUint8(1),
    view.getUint8(2),
    view.getUint8(3),
  );
  assert.equal(riff, 'RIFF');
  assert.equal(view.getUint16(22, true), 1); // mono
  assert.equal(view.getUint32(24, true), 16000); // 16 kHz
  assert.equal(view.getUint16(34, true), 16); // 16-bit PCM

  const nonEntry = WORD_RAIN_LEXICON.find(e => e.id === 'wr-ln-non')!;
  const card = createWordRainFallingCard({
    entry: nonEntry,
    ageBand: '4-6',
    level: 1,
    lane: 0,
    stageWidth: 760,
    instanceSeq: 5,
  });

  const recordedUrls: string[] = [];
  const quickResult = await scoreWordRainUtteranceWav({
    apiUrl: 'http://localhost:4000/v1',
    token: 'child-jwt-token',
    childId: '11111111-1111-4111-8111-111111111111',
    wavBlob,
    activeCards: [card],
    fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      recordedUrls.push(url);
      assert.equal(
        (init?.headers as Record<string, string>)?.Authorization,
        'Bearer child-jwt-token',
      );
      assert.equal(
        (init?.headers as Record<string, string>)?.['Content-Type'],
        'audio/wav',
      );
      return new Response(
        JSON.stringify({ verdict: 'CORRECT', matchedWord: 'nón' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch,
  });
  assert.equal(quickResult.verdict, 'CORRECT');
  assert.equal(
    recordedUrls[0]!.includes('/children/11111111-1111-4111-8111-111111111111/pronunciation-quick?candidates='),
    true,
  );

  // Guest fallback to /voice-lab/transcribe when no child session is present
  let fallbackUrl = '';
  const guestResult = await scoreWordRainUtteranceWav({
    apiUrl: 'http://localhost:4000/v1',
    wavBlob,
    activeCards: [card],
    fetchImpl: (async (input: RequestInfo | URL) => {
      fallbackUrl = String(input);
      return new Response(
        JSON.stringify({ rawTranscript: 'lón' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch,
  });
  assert.equal(fallbackUrl, 'http://localhost:4000/voice-lab/transcribe');
  assert.equal(guestResult.verdict, 'CONFUSED');

  // Daily-turn Leitner submission check
  let dailyTurnBody: Record<string, unknown> | null = null;
  const ok = await submitWordRainDailyTurn({
    apiUrl: 'http://localhost:4000/v1',
    token: 'child-jwt-token',
    childId: '11111111-1111-4111-8111-111111111111',
    turn: {
      idempotencyKey: 'wr-test-turn-1',
      entryId: nonEntry.id,
      word: 'nón',
      phonemeGroup: 'L_N',
      verdict: 'CONFUSED',
      xpEarned: 0,
      source: 'WORD_RAIN',
      reason: 'BASKET_REVIEW',
    },
    fetchImpl: (async (_input: RequestInfo | URL, init?: RequestInit) => {
      dailyTurnBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch,
  });
  assert.equal(ok, true);
  assert.equal(dailyTurnBody?.['verdict'], 'CONFUSED');
  assert.equal(dailyTurnBody?.['source'], 'WORD_RAIN');
});

test('WR-09: ageBand 4-6 picture-first vs 7-8 word-highlight card rendering modes and zero emojis / zero percent / zero punitive terms', () => {
  assert.equal(resolveWordRainCardRenderMode('4-6'), 'picture-first');
  assert.equal(resolveWordRainCardRenderMode('7-8'), 'word-highlight');

  const saoEntry = WORD_RAIN_LEXICON.find(e => e.id === 'wr-sx-sao')!;
  const card46 = createWordRainFallingCard({
    entry: saoEntry,
    ageBand: '4-6',
    level: 1,
    lane: 0,
    stageWidth: 760,
    instanceSeq: 1,
  });
  const card78 = createWordRainFallingCard({
    entry: saoEntry,
    ageBand: '7-8',
    level: 1,
    lane: 1,
    stageWidth: 760,
    instanceSeq: 2,
  });
  assert.equal(card46.renderMode, 'picture-first');
  assert.equal(card46.displayWord, 'sao');
  assert.equal(card78.renderMode, 'word-highlight');
  assert.equal(card78.displayWord, 'ngôi sao');

  // Exercise Canvas 2D renderer on both 4-6 and 7-8 cards with mock 2D context
  const drawnTexts: string[] = [];
  const mockGradient = { addColorStop: () => {} };
  const mockCtx = {
    save: () => {},
    restore: () => {},
    beginPath: () => {},
    closePath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    quadraticCurveTo: () => {},
    arc: () => {},
    ellipse: () => {},
    fill: () => {},
    stroke: () => {},
    fillRect: () => {},
    createLinearGradient: () => mockGradient,
    fillText: (text: string) => {
      drawnTexts.push(text);
    },
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'round',
    font: '',
    textAlign: 'center',
    textBaseline: 'middle',
    shadowColor: '',
    shadowBlur: 0,
    shadowOffsetY: 0,
    globalAlpha: 1,
  } as unknown as CanvasRenderingContext2D;

  const dualRenderState = {
    ...startWordRainRound(createInitialWordRainState({ ageBand: '4-6', level: 1 })),
    activeCards: [card46, card78],
  };
  renderWordRainCanvasFrame(mockCtx, dualRenderState, {
    rms: 0.05,
    normalizedEnergy: 0.4,
    isSpeaking: true,
    micReady: true,
    bars: new Float32Array(WORD_RAIN_WAVEFORM_BARS),
  });
  assert.equal(drawnTexts.includes('sao'), true);
  assert.equal(drawnTexts.includes('ngôi sao'), true);
  assert.equal(drawnTexts.includes(saoEntry.toneLabel), true);

  // Static markup guardrail checks across Ready, Summary, and /mua-chu route
  const readyHtml = renderToStaticMarkup(
    React.createElement(WordRainCanvas, { ageBand: '4-6' }),
  );
  const summaryHtml = renderToStaticMarkup(
    React.createElement(WordRainCanvas, {
      ageBand: '7-8',
      initialPhase: 'Summary',
    }),
  );
  const pageHtml = renderToStaticMarkup(React.createElement(MuaChuPage));

  for (const html of [readyHtml, summaryHtml, pageHtml]) {
    assert.equal(EMOJI_RX.test(html), false, 'Rendered HTML must contain 0 Unicode emojis');
    const plain = stripHtmlTags(html);
    assert.equal(plain.includes('%'), false, 'Rendered child surface must contain 0 percent signs');
    assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(plain), []);
    assert.deepEqual(scanTextForForbiddenUiTerms(plain), []);
  }

  // Every lexicon articulatory hint must pass child surface guardrails
  for (const entry of WORD_RAIN_LEXICON) {
    assert.equal(EMOJI_RX.test(entry.articulatoryHint), false);
    assert.equal(entry.articulatoryHint.includes('%'), false);
    assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(entry.articulatoryHint), []);
    assert.deepEqual(scanTextForForbiddenUiTerms(entry.articulatoryHint), []);
  }

  // Source file audit: 0 raw Unicode emojis, 0 '%' symbols, and 0 web-storage refs across all WordRain & /mua-chu files
  const wrDir = path.join(APP_DIR, 'components', 'word-rain');
  const muaChuDir = path.join(APP_DIR, 'mua-chu');
  const createdFiles = [
    ...fs.readdirSync(wrDir).map(name => path.join(wrDir, name)),
    ...fs.readdirSync(muaChuDir).map(name => path.join(muaChuDir, name)),
  ];
  assert.equal(
    createdFiles.some(f => f.endsWith('word-rain-words.ts')),
    true,
    'Expected extracted word-rain-words.ts module',
  );
  const storageRx = /\b(?:localStorage|sessionStorage|indexedDB)\b|document\.cookie/;
  for (const filePath of createdFiles) {
    const content = fs.readFileSync(filePath, 'utf8');
    const rel = path.relative(APP_DIR, filePath);
    assert.equal(EMOJI_RX.test(content), false, `Found raw Unicode emoji in ${rel}`);
    assert.equal(content.includes('%'), false, `Found percent symbol in ${rel}`);
    assert.equal(storageRx.test(content), false, `Found browser storage reference in ${rel}`);
  }
});

test('WR-10: Adaptive WordRain 2.0 live review-queue exerciseId propagation, X-Candidates header, SFX mute shared AudioContext, reduced motion glow, and 1-tap replay-basket-only', async () => {
  // 1. Live /review-queue fetch + dueItems -> WordRainLexiconEntry carrying PostgreSQL exerciseId
  const dueExId1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
  const dueExId2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
  let seenReviewUrl = '';
  const dueItems = await fetchChildDueReviewItems({
    apiBaseUrl: 'http://localhost:4000/v1',
    token: 'child-token',
    childId: '11111111-1111-4111-8111-111111111111',
    fetchImpl: (async (input: RequestInfo | URL) => {
      seenReviewUrl = String(input);
      return new Response(
        JSON.stringify({
          dueItems: [
            {
              exerciseId: dueExId1,
              targetText: 'sữa',
              minimalPairText: 'sửa',
              phonologicalPair: 'hỏi/ngã',
            },
            {
              exerciseId: dueExId2,
              targetText: 'làng bản',
              minimalPairText: 'nàng bản',
              phonologicalPair: 'l/n',
            },
          ],
        }),
        { status: 200 },
      );
    }) as typeof fetch,
  });
  assert.equal(
    seenReviewUrl,
    'http://localhost:4000/v1/children/11111111-1111-4111-8111-111111111111/review-queue',
  );
  assert.equal(dueItems.length, 2);

  const reviewEntries = buildWordRainReviewEntries(dueItems, ['l/n']);
  assert.equal(reviewEntries.length, 2);
  assert.equal(reviewEntries[0]?.exerciseId, dueExId2, 'Pinned l/n focus group prioritized first');
  assert.equal(reviewEntries[0]?.isDueReview, true);
  assert.equal(reviewEntries[1]?.exerciseId, dueExId1);

  // 2. Prioritized due-review cards carry exerciseId into daily-turn & reducedMotion spawns 1 stationary glow
  const started = startWordRainRound(
    createInitialWordRainState({
      level: 1,
      phonemeGroup: 'L_N',
      priorityEntries: reviewEntries,
      reducedMotion: true,
    }),
  );
  assert.equal(started.activeCards[0]?.exerciseId, dueExId2);
  assert.equal(started.activeCards[0]?.isDueReview, true);

  const afterCorrect = applyWordRainPronunciationResult(
    { ...started, phase: 'Scoring' },
    { verdict: 'CORRECT', matchedWord: started.activeCards[0]!.word },
  );
  assert.equal(afterCorrect.starParticles.length, 1, 'prefers-reduced-motion spawns 1 calm glow');
  assert.equal(afterCorrect.starParticles[0]?.vx, 0);
  assert.equal(afterCorrect.starParticles[0]?.vy, 0);
  const drained = drainPendingWordRainDailyTurns(afterCorrect);
  assert.equal(drained.turns[0]?.exerciseId, dueExId2);

  let postedTurnBody: Record<string, unknown> | null = null;
  await submitWordRainDailyTurn({
    apiUrl: 'http://localhost:4000/v1',
    token: 'child-jwt',
    childId: '11111111-1111-4111-8111-111111111111',
    turn: drained.turns[0]!,
    fetchImpl: (async (_u: RequestInfo | URL, init?: RequestInit) => {
      postedTurnBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch,
  });
  assert.equal(postedTurnBody?.['exerciseId'], dueExId2);

  // 3. Guest /voice-lab/transcribe sends X-Candidates JSON header matching all active cards
  const cardA = createWordRainFallingCard({
    entry: reviewEntries[0]!,
    ageBand: '4-6',
    level: 1,
    lane: 0,
    stageWidth: 760,
    instanceSeq: 1,
  });
  const cardB = createWordRainFallingCard({
    entry: reviewEntries[1]!,
    ageBand: '4-6',
    level: 1,
    lane: 1,
    stageWidth: 760,
    instanceSeq: 2,
  });
  let capturedHeaders: Record<string, string> = {};
  const wavBlob = createSyntheticMono16kWavBlob(260, 220);
  await scoreWordRainUtteranceWav({
    apiUrl: 'http://localhost:4000/v1',
    wavBlob,
    activeCards: [cardA, cardB],
    fetchImpl: (async (_u: RequestInfo | URL, init?: RequestInit) => {
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
      // Verify standard Fetch Headers constructor accepts X-Candidates without ByteString error
      const hdrCheck = new Headers(capturedHeaders);
      assert.ok(hdrCheck.get('X-Candidates'));
      return new Response(JSON.stringify({ rawTranscript: 'sữa' }), { status: 200 });
    }) as typeof fetch,
  });
  assert.deepEqual(JSON.parse(capturedHeaders['X-Candidates']!), ['làng bản', 'sữa']);

  // 4. SFX toggle in HUD, in-memory mute state, shared AudioContext reuse, and 1-tap replay-basket-only
  let createdCtxCount = 0;
  let oscStartCount = 0;
  const g = globalThis as unknown as { window?: Record<string, unknown> };
  const prevWin = g.window;
  class FakeAudioCtx {
    state = 'running';
    currentTime = 0;
    destination = {};
    constructor() {
      createdCtxCount += 1;
    }
    createOscillator() {
      return {
        type: 'triangle',
        frequency: { setValueAtTime: () => {} },
        connect: () => {},
        start: () => {
          oscStartCount += 1;
        },
        stop: () => {},
      };
    }
    createGain() {
      return {
        gain: {
          setValueAtTime: () => {},
          exponentialRampToValueAtTime: () => {},
        },
        connect: () => {},
      };
    }
    resume() {
      return Promise.resolve();
    }
  }
  g.window = { ...(prevWin ?? {}), AudioContext: FakeAudioCtx };
  try {
    clearAppSession();
    assert.equal(getWordRainMuted(), false);
    playWordRainHarmonicChime();
    playWordRainHarmonicChime();
    assert.equal(createdCtxCount, 1, 'Must reuse single shared AudioContext across chimes');
    assert.equal(oscStartCount, 6);

    setWordRainMuted(true);
    assert.equal(getWordRainMuted(), true);
    playWordRainHarmonicChime();
    assert.equal(oscStartCount, 6, 'Muted SFX must produce 0 new oscillator notes');
  } finally {
    clearAppSession();
    if (prevWin === undefined) delete g.window;
    else g.window = prevWin;
  }

  const summaryWithBasketHtml = renderToStaticMarkup(
    React.createElement(WordRainCanvas, {
      ageBand: '4-6',
      initialPhase: 'Summary',
      initialMissedForReview: [
        {
          entryId: reviewEntries[1]!.id,
          exerciseId: dueExId1,
          word: 'sữa',
          phonemeGroup: 'TONE',
          modelAudioUrl: reviewEntries[1]!.modelAudioUrl,
          promptImage: reviewEntries[1]!.promptImage,
          articulatoryHint: reviewEntries[1]!.articulatoryHint,
          count: 1,
        },
      ],
    }),
  );
  assert.equal(summaryWithBasketHtml.includes('data-testid="word-rain.sfx-toggle"'), true);
  assert.equal(summaryWithBasketHtml.includes('Âm chuông: Bật'), true);
  assert.equal(summaryWithBasketHtml.includes('data-testid="word-rain.replay-basket-only"'), true);
  assert.equal(summaryWithBasketHtml.includes('Ôn ngay từ trong Giỏ mây'), true);
  assert.equal(summaryWithBasketHtml.includes('%'), false);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(stripHtmlTags(summaryWithBasketHtml)), []);

  // Verify startWordRainBasketReviewRound prioritizes missed basket items and keeps exerciseId
  const nearGround = {
    ...started,
    activeCards: [{ ...cardB, y: started.groundY - 1 }],
  };
  const landedInBasket = stepWordRainEngine(nearGround, 200);
  assert.equal(landedInBasket.missedForReview[0]?.exerciseId, dueExId1);
  const finished = finishWordRainRound(landedInBasket);
  const basketRound = startWordRainBasketReviewRound(finished);
  assert.equal(basketRound.phase, 'Falling');
  assert.equal(basketRound.activeCards[0]?.word, 'sữa');
  assert.equal(basketRound.activeCards[0]?.exerciseId, dueExId1);
});
