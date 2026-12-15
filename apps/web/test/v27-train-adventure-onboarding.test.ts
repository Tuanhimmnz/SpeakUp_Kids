import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  Exercise,
  scanChildSurfaceTextForForbiddenTerms,
  type ExerciseSnapshot,
  type GameContentItemType,
} from '@speakup/contracts';
import {
  AdventureMapView,
  collectAdventureVisibleStationAudioUrls,
  hasAdventureBespokeIllustration,
  matchesAdventureFocusPair,
  scoreAdventureStationItem,
} from '../app/_ui/adventure-map-view';
import {
  ONBOARDING_SOUND_GOALS,
  OnboardingWizard,
  formatFocusPairBadgeVi,
} from '../app/_ui/onboarding-wizard';
import {
  SYLLABLE_TRAIN_BLEND_CLOSE_TAIL_MS,
  SYLLABLE_TRAIN_BLEND_PLAYBACK_RATE,
  SYLLABLE_TRAIN_MAX_CARS,
  SYLLABLE_TRAIN_STEP_MS,
  SyllableTrainMicroDrill,
  computeTrainBlendStepMs,
  decomposeTargetIntoSyllableCars,
  formatChildFocusFeatureBadge,
  playVietnameseToneWebAudioChime,
  resolveSyllableTrainKeyAction,
} from '../app/_ui/syllable-train-drill';
import {
  LN_LISTENING_CORRECT_ADVANCE_MS,
  LN_LISTENING_LEARNING_ADVANCE_MS,
  LN_LISTENING_REDUCED_MOTION_LEARNING_ADVANCE_MS,
  LnListeningRound,
  buildLnListeningTrials,
  collectLnListeningPreloadAudioUrls,
  computeLnListeningAutoAdvanceDelayMs,
  resolveLnListeningKeyAction,
} from '../app/components/speech-games/ln-listening-round';

(globalThis as { React?: typeof React }).React = React;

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

test('V27-B01: SyllableTrainDrill & syllable-train-helpers enforce line caps (< 260 / < 350), re-export V40-01 symbols, compute audio-synced blend steps, and resolve keyboard shortcuts', () => {
  const helpersPath = path.resolve(
    process.cwd(),
    'apps',
    'web',
    'app',
    '_ui',
    'syllable-train-helpers.ts',
  );
  const drillPath = path.resolve(
    process.cwd(),
    'apps',
    'web',
    'app',
    '_ui',
    'syllable-train-drill.tsx',
  );
  const helpersLines = fs.readFileSync(helpersPath, 'utf8').split(/\r?\n/).length;
  const drillLines = fs.readFileSync(drillPath, 'utf8').split(/\r?\n/).length;
  assert.ok(
    helpersLines < 260,
    `Expected syllable-train-helpers.ts < 260 lines, got ${helpersLines}`,
  );
  assert.ok(
    drillLines < 350,
    `Expected syllable-train-drill.tsx < 350 lines, got ${drillLines}`,
  );

  // V40-01 re-export parity
  assert.equal(SYLLABLE_TRAIN_MAX_CARS, 8);
  assert.equal(SYLLABLE_TRAIN_STEP_MS, 360);
  assert.equal(SYLLABLE_TRAIN_BLEND_PLAYBACK_RATE, 0.82);
  assert.equal(SYLLABLE_TRAIN_BLEND_CLOSE_TAIL_MS, 420);
  assert.equal(typeof decomposeTargetIntoSyllableCars, 'function');
  assert.equal(typeof formatChildFocusFeatureBadge, 'function');
  assert.equal(typeof playVietnameseToneWebAudioChime, 'function');

  // Dynamic audio-duration-synced blend step clamping [360..850 ms]
  assert.equal(computeTrainBlendStepMs(null, 3, 0.82), 360);
  assert.equal(computeTrainBlendStepMs(Number.NaN, 3, 0.82), 360);
  assert.equal(computeTrainBlendStepMs(0, 3, 0.82), 360);
  // 1.64s at 0.82x = 2000ms total -> 2000 / 3 = 667ms per car
  assert.equal(computeTrainBlendStepMs(1.64, 3, 0.82), 667);
  // Short clip clamps up to 360ms
  assert.equal(computeTrainBlendStepMs(0.45, 3, 0.82), 360);
  // Long phrase clip clamps down to 850ms
  assert.equal(computeTrainBlendStepMs(3.4, 2, 0.82), 850);

  // Keyboard navigation inside open SyllableTrain Sheet
  assert.equal(resolveSyllableTrainKeyAction({ key: 'ArrowLeft' }), 'PREV_CAR');
  assert.equal(resolveSyllableTrainKeyAction({ key: 'ArrowRight' }), 'NEXT_CAR');
  assert.equal(resolveSyllableTrainKeyAction({ key: 's' }), 'PLAY_SLOW');
  assert.equal(resolveSyllableTrainKeyAction({ key: 'S' }), 'PLAY_SLOW');
  assert.equal(resolveSyllableTrainKeyAction({ key: 'n' }), 'PLAY_NORMAL');
  assert.equal(resolveSyllableTrainKeyAction({ key: 'b' }), 'BLEND_ALL');
  assert.equal(resolveSyllableTrainKeyAction({ key: 'B', ctrlKey: true }), null);
  assert.equal(resolveSyllableTrainKeyAction({ key: 'ArrowRight', repeat: true }), null);
  assert.equal(
    resolveSyllableTrainKeyAction({ key: 's', target: { tagName: 'INPUT' } }),
    null,
  );
  assert.equal(
    resolveSyllableTrainKeyAction({ key: 'b', target: { isContentEditable: true } }),
    null,
  );

  const html = renderToStaticMarkup(
    React.createElement(SyllableTrainMicroDrill, {
      targetText: 'nồi nước lèo',
      interactionMode: 'LISTEN_REPEAT',
      phonologicalPair: 'l/n',
      modelAudioUrl: '/media/audio/noi-nuoc-leo.mp3',
      defaultOpen: true,
    }),
  );
  const plain = stripHtmlTags(html);
  assert.equal(plain.includes('%'), false);
  assert.equal((plain.match(EMOJI_RX) ?? []).length, 0);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(plain), []);
});

test('V27-B02: OnboardingWizard exposes all 10 canonical phoneme groups + Chưa rõ and highlights final-coda groups (-N/-NG, -T/-C, -M/-P) gently under ETHNIC_MINORITY', () => {
  assert.equal(ONBOARDING_SOUND_GOALS.length, 11);
  assert.deepEqual(
    ONBOARDING_SOUND_GOALS.map(g => g.pairValue),
    ['l/n', 'tr/ch', 's/x', 'r/d/gi', 'ng/ngh', 'c/k/q', 'hỏi/ngã', 'n/ng', 't/c', 'm/p', null],
  );

  assert.equal(formatFocusPairBadgeVi(['ng/ngh', 'c/k/q']), 'NG / NGH · C / K / Q');
  assert.equal(formatFocusPairBadgeVi(['n/ng', 't/c']), 'Âm cuối -N / -NG · Âm cuối -T / -C');
  assert.equal(formatFocusPairBadgeVi(['-m/-p']), 'Âm cuối -M / -P');

  const northHtml = renderToStaticMarkup(
    React.createElement(OnboardingWizard, {
      childrenList: [],
      childId: '',
      nickname: 'Bé Minh',
      busy: false,
      consentBusy: false,
      unconfirmedRevocations: new Set<string>(),
      defaultLearnerProfile: 'NORTH_STANDARD',
      onSelectChild: () => {},
      onChangeNickname: () => {},
      onCreateChild: () => {},
      onConsent: () => {},
      onOpenParentGate: () => {},
      onLogout: () => {},
    }),
  );
  for (const goalId of [
    'l-n',
    'tr-ch',
    's-x',
    'r-d-gi',
    'ng-ngh',
    'c-k-q',
    'hoi-nga',
    'n-ng',
    't-c',
    'm-p',
    'unknown',
  ]) {
    assert.ok(
      northHtml.includes(`data-testid="onboarding.goal.${goalId}"`),
      `Missing onboarding.goal.${goalId}`,
    );
  }
  assert.equal(northHtml.includes('onboarding.coda-priority-note'), false);

  const ethnicHtml = renderToStaticMarkup(
    React.createElement(OnboardingWizard, {
      childrenList: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          nickname: 'Bé Páo',
          ageBand: '4-6',
          consentActive: true,
          dataEpoch: 1,
          focusPhonemePairs: ['n/ng'],
          learnerProfile: 'ETHNIC_MINORITY',
        },
      ],
      childId: '11111111-1111-4111-8111-111111111111',
      nickname: 'Bé Páo',
      busy: false,
      consentBusy: false,
      unconfirmedRevocations: new Set<string>(),
      defaultLearnerProfile: 'ETHNIC_MINORITY',
      onSelectChild: () => {},
      onChangeNickname: () => {},
      onCreateChild: () => {},
      onUpdateChildFocusPairs: () => {},
      onConsent: () => {},
      onOpenParentGate: () => {},
      onLogout: () => {},
    }),
  );
  assert.ok(ethnicHtml.includes('data-testid="onboarding.coda-priority-note"'));
  assert.ok(ethnicHtml.includes('data-testid="onboarding.coda-recommend.n-ng"'));
  assert.ok(ethnicHtml.includes('data-testid="onboarding.coda-recommend.t-c"'));
  assert.ok(ethnicHtml.includes('data-testid="onboarding.coda-recommend.m-p"'));

  const noteMatch =
    /<small[^>]*data-testid="onboarding\.coda-priority-note"[^>]*>([\s\S]*?)<\/small>/.exec(
      ethnicHtml,
    )?.[1] ?? '';
  assert.ok(noteMatch.length > 0);
  assert.equal(noteMatch.toLocaleLowerCase('vi-VN').includes('dân tộc'), false);
  const ethnicPlain = stripHtmlTags(ethnicHtml);
  assert.equal(ethnicPlain.includes('%'), false);
  assert.equal((ethnicPlain.match(EMOJI_RX) ?? []).length, 0);
});

test('V27-B03: AdventureMapView boosts final-coda focus pairs (+10), recognizes v37/v39/v40 bespoke illustrations (+4), and collects visible station preload URLs', () => {
  assert.equal(hasAdventureBespokeIllustration('/illustrations/ln-v1/non-la.svg'), true);
  assert.equal(hasAdventureBespokeIllustration('/illustrations/v37-diverse/con-lon.svg'), true);
  assert.equal(hasAdventureBespokeIllustration('/illustrations/v39-expanded/den-long.svg'), true);
  assert.equal(hasAdventureBespokeIllustration('/illustrations/v40-mega/tam-tham.svg'), true);
  assert.equal(hasAdventureBespokeIllustration('/illustrations/generic/placeholder.svg'), false);

  assert.equal(matchesAdventureFocusPair({ targetText: 'con thuyền' }, 'n/ng'), true);
  assert.equal(matchesAdventureFocusPair({ targetText: 'hạt thóc' }, 't/c'), true);
  assert.equal(matchesAdventureFocusPair({ targetText: 'tấm thảm' }, '-m/-p'), true);
  assert.equal(matchesAdventureFocusPair({ targetText: 'hoa đào' }, 'n/ng'), false);

  const plainStation: ExerciseSnapshot = Exercise.parse({
    id: '44444444-4444-4444-8444-444444444441',
    title: 'Quả mơ',
    targetText: 'quả mơ',
    acceptedAnswers: ['quả mơ'],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    curriculumStage: 'STAGE_3_WORD_POSITION',
    version: 1,
    maxAttempts: 5,
    modelAudio: '/audio/curated-vi/qua-mo.wav',
    promptImage: '/illustrations/items/qua-mo.svg',
  });

  const codaBespokeStation: ExerciseSnapshot = Exercise.parse({
    id: '44444444-4444-4444-8444-444444444442',
    title: 'Đèn lồng sáng',
    targetText: 'đèn lồng',
    acceptedAnswers: ['đèn lồng'],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    curriculumStage: 'STAGE_3_WORD_POSITION',
    minimalPairText: 'đèn lồn',
    version: 1,
    maxAttempts: 5,
    modelAudio: '/v1/media/audio/den-long.mp3',
    promptImage: '/illustrations/v39-expanded/den-long.svg',
  });

  assert.equal(scoreAdventureStationItem(plainStation, ['n/ng']), 0);
  assert.equal(scoreAdventureStationItem(codaBespokeStation, ['n/ng']), 19);

  const preloadUrls = collectAdventureVisibleStationAudioUrls('http://localhost:4000', [
    codaBespokeStation,
    plainStation,
  ]);
  assert.deepEqual(preloadUrls, [
    'http://localhost:4000/v1/media/audio/den-long.mp3',
    '/audio/curated-vi/qua-mo.wav',
  ]);

  const mapHtml = renderToStaticMarkup(
    React.createElement(AdventureMapView, {
      exercises: [plainStation, codaBespokeStation],
      selectedExerciseId: '',
      childCurrentStage: 'STAGE_3_WORD_POSITION',
      focusPhonemePairs: ['n/ng'],
      apiUrl: 'http://localhost:4000',
      onStartStation: () => {},
    }),
  );
  // Coda-focused station is sorted ahead of plainStation as Chặng 1
  const codaPos = mapHtml.indexOf(`child.adventure.station.${codaBespokeStation.id}`);
  const plainPos = mapHtml.indexOf(`child.adventure.station.${plainStation.id}`);
  assert.ok(codaPos >= 0 && plainPos > codaPos, 'Expected coda focus station ranked first');
  const mapText = stripHtmlTags(mapHtml);
  assert.equal(mapText.includes('%'), false);
  assert.equal((mapText.match(EMOJI_RX) ?? []).length, 0);
});

test('V27-B04: LnListeningRound preloads current + next trial N/L audio, supports keyboard controls (1/2/Arrows/R/S/Enter/Space), and lengthens reduced-motion learning dwell to 1750 ms', () => {
  const deck: GameContentItemType[] = [
    {
      exerciseId: '55555555-5555-4555-8555-555555555551',
      targetText: 'cái nón',
      contentUnit: 'WORD',
      topic: 'đồ vật',
      modelAudio: '/audio/curated-vi/cai-non.wav',
      promptImage: '/illustrations/ln-v1/non.svg',
      source: 'PLAN',
      minimalPairText: 'chiếc lá',
      minimalPairAudio: '/v1/media/audio/chiec-la.mp3',
      minimalPairImage: '/illustrations/ln-v1/la.svg',
    },
    {
      exerciseId: '55555555-5555-4555-8555-555555555552',
      targetText: 'nụ cười',
      contentUnit: 'WORD',
      topic: 'cảm xúc',
      modelAudio: '/audio/curated-vi/nu-cuoi.wav',
      promptImage: '/illustrations/ln-v1/nu-cuoi.svg',
      source: 'PLAN',
      minimalPairText: 'lắng nghe',
      minimalPairAudio: '/audio/curated-vi/lang-nghe.wav',
      minimalPairImage: '/illustrations/ln-v1/lang-nghe.svg',
    },
  ];

  const trials = buildLnListeningTrials(deck, 10);
  assert.equal(trials.length, 10);

  const preload0 = collectLnListeningPreloadAudioUrls('http://localhost:4000', trials, 0);
  assert.deepEqual(preload0, [
    '/audio/curated-vi/cai-non.wav',
    'http://localhost:4000/v1/media/audio/chiec-la.mp3',
    '/audio/curated-vi/nu-cuoi.wav',
    '/audio/curated-vi/lang-nghe.wav',
  ]);

  // Dwell timing: 520ms correct, 1150ms normal learning cue, 1750ms reducedMotion learning cue
  assert.equal(LN_LISTENING_CORRECT_ADVANCE_MS, 520);
  assert.equal(LN_LISTENING_LEARNING_ADVANCE_MS, 1150);
  assert.equal(LN_LISTENING_REDUCED_MOTION_LEARNING_ADVANCE_MS, 1750);
  assert.equal(computeLnListeningAutoAdvanceDelayMs(true, false), 520);
  assert.equal(computeLnListeningAutoAdvanceDelayMs(true, true), 520);
  assert.equal(computeLnListeningAutoAdvanceDelayMs(false, false), 1150);
  assert.equal(computeLnListeningAutoAdvanceDelayMs(false, true), 1750);

  // Keyboard mapping before & after verdict
  assert.equal(
    resolveLnListeningKeyAction({ key: '1', hasVerdict: false, isComplete: false }),
    'PICK_N',
  );
  assert.equal(
    resolveLnListeningKeyAction({ key: 'ArrowLeft', hasVerdict: false, isComplete: false }),
    'PICK_N',
  );
  assert.equal(
    resolveLnListeningKeyAction({ key: '2', hasVerdict: false, isComplete: false }),
    'PICK_L',
  );
  assert.equal(
    resolveLnListeningKeyAction({ key: 'ArrowRight', hasVerdict: false, isComplete: false }),
    'PICK_L',
  );
  assert.equal(
    resolveLnListeningKeyAction({ key: 'r', hasVerdict: false, isComplete: false }),
    'REPLAY_NORMAL',
  );
  assert.equal(
    resolveLnListeningKeyAction({ key: 'S', hasVerdict: true, isComplete: false }),
    'REPLAY_SLOW',
  );
  assert.equal(
    resolveLnListeningKeyAction({ key: 'Enter', hasVerdict: false, isComplete: false }),
    null,
  );
  assert.equal(
    resolveLnListeningKeyAction({ key: 'Enter', hasVerdict: true, isComplete: false }),
    'NEXT_TRIAL',
  );
  assert.equal(
    resolveLnListeningKeyAction({
      key: ' ',
      code: 'Space',
      hasVerdict: true,
      isComplete: false,
      target: { tagName: 'BUTTON', disabled: true },
    }),
    'NEXT_TRIAL',
  );
  assert.equal(
    resolveLnListeningKeyAction({
      key: 'Enter',
      hasVerdict: true,
      isComplete: false,
      target: { tagName: 'BUTTON', disabled: false },
    }),
    null,
  );
  assert.equal(
    resolveLnListeningKeyAction({ key: '1', hasVerdict: false, isComplete: true }),
    null,
  );

  const lnHtml = renderToStaticMarkup(
    React.createElement(LnListeningRound, {
      apiUrl: 'http://localhost:4000',
      items: deck,
      reducedMotion: true,
      onCompleteRound: () => {},
      onAdvanceToSpeaking: () => {},
      onExit: () => {},
    }),
  );
  assert.ok(lnHtml.includes('data-mic-state="off"'));
  assert.ok(lnHtml.includes('data-reduced-motion="reduce"'));
  const lnText = stripHtmlTags(lnHtml);
  assert.equal(lnText.includes('%'), false);
  assert.equal((lnText.match(EMOJI_RX) ?? []).length, 0);
});
