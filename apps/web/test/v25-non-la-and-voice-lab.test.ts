import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  GameContentQuery,
  createGameTurnMachine,
  reduceGameTurn,
  scanTextForForbiddenUiTerms,
} from '@speakup/contracts';
import {
  NON_LA_MINIMAL_PAIR_DECK,
  NonLaVoiceLab,
  VOICE_LAB_MISPRONOUNCED_PROOFS,
  isSafeZeroPiiPracticePhrase,
} from '../app/_ui/non-la-voice-lab';
import { buildChildFocusedPracticeDeck } from '../app/_ui/child-practice-view';
import { SpeechGameStage } from '../app/components/speech-games/stage';

const sampleTargets = Array.from({ length: 5 }, (_, index) => ({
  exerciseId: '00000000-0000-4000-8000-' + String(index + 1).padStart(12, '0'),
  targetText: index === 0 ? 'nón lá' : 'lá non',
  contentUnit: 'PHRASE' as const,
  topic: 'thiên nhiên',
  modelAudio: '/audio/curated-vi/la.wav',
  promptImage: '/cat.svg',
  source: 'PLAN' as const,
  modelAudioDurationMs: 1000,
}));

test('GameContentQuery validates phonological pair focus filter', () => {
  const parsedLn = GameContentQuery.parse({ game: 'G1', pair: 'l/n' });
  assert.equal(parsedLn.game, 'G1');
  assert.equal(parsedLn.pair, 'l/n');

  const parsedHoiNga = GameContentQuery.parse({ game: 'G2', pair: 'hỏi/ngã' });
  assert.equal(parsedHoiNga.pair, 'hỏi/ngã');

  assert.throws(() => GameContentQuery.parse({ game: 'G1', pair: 'invalid-pair' }));
});

test('SpeechFlightScene renders Nón Lá crown, village landscape, and voice-active state without nested sections', () => {
  const base = createGameTurnMachine({
    gameType: 'G1',
    mode: 'SOLO_EFFORT',
    targets: sampleTargets,
    nowMs: 0,
  });
  const waiting = reduceGameTurn(base, { type: 'PROMPT_AUDIO_ENDED', nowMs: 1200 });
  const html = renderToStaticMarkup(
    React.createElement(SpeechGameStage, {
      activeGame: 'G1',
      machineState: waiting,
      childAgeBand: '7-8',
      reducedMotion: false,
      sessionSaved: false,
      undoRemainingMs: 0,
      detectorEvent: 'SPEAKING',
      currentDbLevel: -18,
      onTogglePause: () => {},
      onEarlyExit: () => {},
      onPlayAgain: () => {},
      onBackToHub: () => {},
      onAdultDecision: () => {},
      onUndo: () => {},
      onReplayPrompt: () => {},
    }),
  );

  assert.ok(html.includes('Bay cùng Chích Đội Nón Lá'));
  assert.ok(html.includes('class="sg-non-la-hat"'));
  assert.ok(html.includes('data-voice-active="true"'));
  const stagePlainText = html.replace(/<[^>]+>/g, ' ');
  assert.ok(!stagePlainText.includes('%'));

  const flightStart = html.indexOf('<section class="sg-flight"');
  assert.ok(flightStart >= 0);
  const flightEnd = html.indexOf('</section>', flightStart);
  const flightSlice = html.slice(flightStart + 10, flightEnd);
  assert.ok(!flightSlice.includes('<section'), 'SpeechFlightScene must not nest <section> tags');
});

test('NonLaVoiceLab renders minimal-pair cards cleanly with verified CC0 WAV paths and zero forbidden terms', () => {
  const html = renderToStaticMarkup(
    React.createElement(NonLaVoiceLab, {
      apiUrl: 'http://localhost:4000/v1',
      autoProbe: false,
      compact: false,
    }),
  );

  assert.ok(html.includes('data-testid="voice-lab.root"'));
  assert.ok(html.includes('data-testid="voice-lab.adult-consent"'));
  const consentInputMatch = html.match(/<input[^>]*data-testid="voice-lab\.adult-consent"[^>]*>/);
  assert.ok(consentInputMatch, 'voice-lab.adult-consent checkbox must render');
  assert.equal(
    consentInputMatch[0].includes('checked'),
    false,
    'adultVoiceConsent must be unchecked by default',
  );
  assert.ok(html.includes('data-testid="voice-lab.consent-hint"'));
  assert.ok(html.includes('data-testid="voice-lab.mispronounced-bar"'));
  assert.ok(html.includes('<h1>'));
  assert.ok(html.includes('nón lá'));
  assert.ok(html.includes('lá non'));

  const plainText = html.replace(/<[^>]+>/g, ' ');
  assert.ok(!plainText.includes('%'), 'NonLaVoiceLab visible text must never display percent symbols');
  const violations = scanTextForForbiddenUiTerms(plainText);
  assert.deepEqual(violations, []);

  for (const card of NON_LA_MINIMAL_PAIR_DECK) {
    for (const relPath of [card.targetAudioPath, card.contrastAudioPath]) {
      const diskPath = resolve(process.cwd(), 'apps/web/public', relPath.replace(/^\//, ''));
      assert.ok(existsSync(diskPath), `Missing curated WAV on disk: ${diskPath}`);
    }
  }
  for (const proof of VOICE_LAB_MISPRONOUNCED_PROOFS) {
    const diskPath = resolve(process.cwd(), 'apps/web/public', proof.audioPath.replace(/^\//, ''));
    assert.ok(existsSync(diskPath), `Missing mispronounced proof WAV on disk: ${diskPath}`);
  }
});

test('buildChildFocusedPracticeDeck prioritizes >= 80% L/N exercises when focusPhonemePairs includes l/n', () => {
  const mkExercise = (idx: number, targetText: string, pair?: string) => ({
    id: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, '0')}`,
    title: targetText,
    targetText,
    acceptedAnswers: [targetText],
    contentUnit: 'WORD' as const,
    interactionMode: 'LISTEN_REPEAT' as const,
    phonologicalPair: pair,
    version: 1,
    maxAttempts: 3,
    modelAudio: '/audio/curated-vi/la.wav',
    promptImage: '/cat.svg',
  });
  const pool = [
    mkExercise(0, 'nón lá', 'l/n'),
    mkExercise(1, 'lá non', 'l/n'),
    mkExercise(2, 'nồi cơm', 'l/n'),
    mkExercise(3, 'làm bài', 'l/n'),
    mkExercise(4, 'nắng ấm', 'l/n'),
    mkExercise(5, 'con cá', 'c/k/q'),
    mkExercise(6, 'mặt trời', 'tr/ch'),
    mkExercise(7, 'chia sẻ', 'tr/ch'),
    mkExercise(8, 'ngôi sao', 's/x'),
    mkExercise(9, 'mùa xuân', 's/x'),
  ];
  const deck = buildChildFocusedPracticeDeck(pool, ['l/n']);
  const lnCount = deck.filter(item => item.phonologicalPair === 'l/n').length;
  assert.ok(deck.length >= 5);
  assert.ok(lnCount / deck.length >= 0.8, `Expected >= 80% l/n items, got ${lnCount}/${deck.length}`);
});

test('V26: NonLaVoiceLab progressive disclosure <details> and isSafeZeroPiiPracticePhrase block PII/names/phones', async () => {
  const { readFileSync } = await import('node:fs');
  const html = renderToStaticMarkup(
    React.createElement(NonLaVoiceLab, {
      apiUrl: 'http://localhost:4000/v1',
      autoProbe: false,
      compact: false,
    }),
  );
  assert.ok(html.includes('<details'), 'NonLaVoiceLab must collapse custom phrase bar inside <details>');
  assert.ok(
    html.includes('voicelab.utility.tones') && !html.includes('vietnamese-tone-explorer'),
    'NonLaVoiceLab must collapse Tone Explorer behind closed voicelab.utility.tones pill by default',
  );
  const voiceLabPage = readFileSync(resolve(process.cwd(), 'apps/web/app/voice-lab/page.tsx'), 'utf8');
  assert.ok(
    voiceLabPage.includes('<NonLaVoiceLab') && !voiceLabPage.includes('<VietnameseToneExplorer'),
    '/voice-lab page must delegate collapsed Tone Explorer to NonLaVoiceLab without duplicate bottom drawer',
  );

  // Valid Vietnamese minimal pairs pass
  assert.equal(isSafeZeroPiiPracticePhrase('nón lá'), true);
  assert.equal(isSafeZeroPiiPracticePhrase('lá non'), true);
  assert.equal(isSafeZeroPiiPracticePhrase('ánh nắng mặt trời'), true);

  // Emails, digits/phones, child names, and quotes are rejected before headers leave browser
  assert.equal(isSafeZeroPiiPracticePhrase('parent@example.com'), false);
  assert.equal(isSafeZeroPiiPracticePhrase('0901234567'), false);
  assert.equal(isSafeZeroPiiPracticePhrase('bé Minh'), false);
  assert.equal(isSafeZeroPiiPracticePhrase('tên là An'), false);
  assert.equal(isSafeZeroPiiPracticePhrase('biệt danh Nấm'), false);
  assert.equal(isSafeZeroPiiPracticePhrase('"con nói chưa rõ"'), false);
});
