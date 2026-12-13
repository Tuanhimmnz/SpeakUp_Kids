import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  AttemptResponse,
  createGameTurnMachine,
  evaluateTranscript,
  reduceGameTurn,
  scanChildSurfaceTextForForbiddenTerms,
  scanGameUiText,
  scanTextForForbiddenUiTerms,
  type ExerciseSnapshot,
  type GameTargetItem,
} from '@speakup/contracts';
import { ChildPracticeView } from '../app/_ui/child-practice-view';
import {
  SyllableTrainMicroDrill,
  decomposeTargetIntoSyllableCars,
  formatChildFocusFeatureBadge,
  playVietnameseToneWebAudioChime,
} from '../app/_ui/syllable-train-drill';
import { PAIR_FILTERS, matchesLibraryPairFilter } from '../app/library/page';
import {
  NonLaRunnerArcade,
  RUNNER_PACE_MULTIPLIER,
  drawRunnerGoldenWindStreakCanvas,
  formatRunnerStreakBadge,
} from '../app/components/speech-games/nonla-runner-arcade';
import {
  SLOW_KARAOKE_STEP_MS,
  SLOW_MODEL_PLAYBACK_RATE,
  SpeechGameStage,
} from '../app/components/speech-games/stage';

(globalThis as Record<string, unknown>).React = React;

const EMOJI_RX = /[\p{Extended_Pictographic}\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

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

function assertChildCleanSurface(plainText: string, label: string): void {
  assert.equal(plainText.includes('%'), false, `${label} must contain 0 % symbols`);
  assert.equal(EMOJI_RX.test(plainText), false, `${label} must contain 0 raw Unicode emojis`);
  assert.deepEqual(
    scanChildSurfaceTextForForbiddenTerms(plainText),
    [],
    `${label} failed scanChildSurfaceTextForForbiddenTerms`,
  );
  assert.deepEqual(
    scanTextForForbiddenUiTerms(plainText),
    [],
    `${label} failed scanTextForForbiddenUiTerms`,
  );
}

test('V40-01: decomposeTargetIntoSyllableCars detects all 6 tones, all 10 phoneme contrast groups, NFC normalization, 8-car cap, and needsGentleFocus alignment', () => {
  // 1. All 6 Vietnamese tones + NFC normalization from NFD input
  const sixTonePhrase = 'ba bà bá bả bã bạ'.normalize('NFD');
  const sixToneCars = decomposeTargetIntoSyllableCars(sixTonePhrase);
  assert.equal(sixToneCars.length, 6);
  assert.deepEqual(
    sixToneCars.map(c => c.toneLabel),
    ['Ngang', 'Huyền', 'Sắc', 'Hỏi', 'Ngã', 'Nặng'],
  );
  for (const car of sixToneCars) {
    assert.equal(car.syllable, car.syllable.normalize('NFC'), 'Syllable must be NFC normalized');
    assert.equal(car.needsGentleFocus, false);
    assertChildCleanSurface(car.childMouthCue, `Cue(${car.syllable})`);
  }

  // 2. Capped at 8 clean syllable cars even on longer utterances with punctuation
  const longCars = decomposeTargetIntoSyllableCars(
    'một, hai, ba, bốn, năm, sáu, bảy, tám, chín, mười!',
  );
  assert.equal(longCars.length, 8);
  assert.deepEqual(
    longCars.map(c => c.index),
    [0, 1, 2, 3, 4, 5, 6, 7],
  );

  // 3. All 10 phoneme contrast groups
  // Group 1: l/n -> 'L' & 'N' (and carrier syllables without l/n initial return null, never polluted by codas)
  const lnCars = decomposeTargetIntoSyllableCars('nón lá mùa hè', 'l/n');
  assert.equal(lnCars[0]?.focusFeature, 'N');
  assert.equal(lnCars[1]?.focusFeature, 'L');
  assert.equal(lnCars[2]?.focusFeature, null);
  assert.equal(lnCars[3]?.focusFeature, null);
  assert.equal(lnCars[0]?.toneLabel, 'Sắc');
  assert.equal(lnCars[2]?.toneLabel, 'Huyền');

  const bunNonCars = decomposeTargetIntoSyllableCars('bùn non', 'l/n');
  assert.equal(
    bunNonCars[0]?.focusFeature,
    null,
    'Carrier syllable "bùn" in l/n exercise must have focusFeature === null (no coda -N/-NG pollution)',
  );
  assert.equal(bunNonCars[1]?.focusFeature, 'N');

  // Group 2: tr/ch -> 'TR' & 'CH'
  const trChCars = decomposeTargetIntoSyllableCars('tre chắn gió', 'tr/ch');
  assert.equal(trChCars[0]?.focusFeature, 'TR');
  assert.equal(trChCars[1]?.focusFeature, 'CH');
  assert.equal(trChCars[2]?.focusFeature, null);

  // Group 3: s/x -> 'S' & 'X'
  const sXCars = decomposeTargetIntoSyllableCars('sóng xô bờ', 's/x');
  assert.equal(sXCars[0]?.focusFeature, 'S');
  assert.equal(sXCars[1]?.focusFeature, 'X');
  assert.equal(sXCars[2]?.focusFeature, null);

  // Group 4: r/d/gi -> 'R/D/GI' with distinct R vs D/GI articulatory cues
  const rDGiCars = decomposeTargetIntoSyllableCars('rừng dừa gió', 'r/d/gi');
  assert.deepEqual(
    rDGiCars.map(c => c.focusFeature),
    ['R/D/GI', 'R/D/GI', 'R/D/GI'],
  );
  assert.notEqual(
    rDGiCars[0]?.childMouthCue,
    rDGiCars[1]?.childMouthCue,
    'R and D/GI must have distinct articulatory mouth cues',
  );
  assert.equal(rDGiCars[0]?.childMouthCue.includes('rung êm'), true);
  assert.equal(rDGiCars[1]?.childMouthCue.includes('răng dưới'), true);

  // Group 5: ng/ngh -> 'NG/NGH'
  const ngNghCars = decomposeTargetIntoSyllableCars('ngôi nhà nghe nhạc', 'ng/ngh');
  assert.equal(ngNghCars[0]?.focusFeature, 'NG/NGH');
  assert.equal(ngNghCars[2]?.focusFeature, 'NG/NGH');

  // Group 6: c/k/q -> 'C/K/Q'
  const cKQCars = decomposeTargetIntoSyllableCars('con kiến quả cam', 'c/k/q');
  assert.deepEqual(
    cKQCars.map(c => c.focusFeature),
    ['C/K/Q', 'C/K/Q', 'C/K/Q', 'C/K/Q'],
  );

  // Group 7: hỏi/ngã -> 'HỎI/NGÃ'
  const hoiNgaCars = decomposeTargetIntoSyllableCars('cửa gỗ mở', 'hỏi/ngã');
  assert.deepEqual(
    hoiNgaCars.map(c => c.focusFeature),
    ['HỎI/NGÃ', 'HỎI/NGÃ', 'HỎI/NGÃ'],
  );
  assert.deepEqual(
    hoiNgaCars.map(c => c.toneLabel),
    ['Hỏi', 'Ngã', 'Hỏi'],
  );

  // Group 8: -n/-ng -> '-N/-NG'
  const codaNNgCars = decomposeTargetIntoSyllableCars('con thuyền sóng vàng', '-n/-ng');
  assert.deepEqual(
    codaNNgCars.map(c => c.focusFeature),
    ['-N/-NG', '-N/-NG', '-N/-NG', '-N/-NG'],
  );

  // Group 9: -t/-c -> '-T/-C'
  const codaTCCars = decomposeTargetIntoSyllableCars('hạt thóc mát mộc', '-t/-c');
  assert.deepEqual(
    codaTCCars.map(c => c.focusFeature),
    ['-T/-C', '-T/-C', '-T/-C', '-T/-C'],
  );

  // Group 10: -m/-p -> '-M/-P' with distinct -M (nasal hum) vs -P (clean bilabial closure) cues
  const codaMPCars = decomposeTargetIntoSyllableCars('tấm thảm ấm áp', '-m/-p');
  assert.equal(codaMPCars[0]?.focusFeature, '-M/-P');
  assert.equal(codaMPCars[2]?.focusFeature, '-M/-P');
  assert.equal(codaMPCars[3]?.focusFeature, '-M/-P');
  assert.notEqual(
    codaMPCars[2]?.childMouthCue,
    codaMPCars[3]?.childMouthCue,
    '-M and -P must have distinct articulatory mouth cues',
  );
  assert.equal(codaMPCars[2]?.childMouthCue.includes('mmm'), true);
  assert.equal(codaMPCars[3]?.childMouthCue.includes('không ngân qua mũi'), true);

  // Child-friendly coda chip labels without slash notation
  assert.equal(formatChildFocusFeatureBadge('bàn', '-N/-NG'), 'Đuôi âm N');
  assert.equal(formatChildFocusFeatureBadge('vàng', '-N/-NG'), 'Đuôi âm NG');
  assert.equal(formatChildFocusFeatureBadge('hạt', '-T/-C'), 'Đuôi âm T');
  assert.equal(formatChildFocusFeatureBadge('thóc', '-T/-C'), 'Đuôi âm C');
  assert.equal(formatChildFocusFeatureBadge('tấm', '-M/-P'), 'Đuôi âm M');
  assert.equal(formatChildFocusFeatureBadge('áp', '-M/-P'), 'Đuôi âm P');
  assert.equal(formatChildFocusFeatureBadge('non', 'N'), 'Âm N');
  assert.equal(formatChildFocusFeatureBadge('bùn', null), null);

  const allSampleCars = [
    ...lnCars,
    ...trChCars,
    ...sXCars,
    ...rDGiCars,
    ...ngNghCars,
    ...cKQCars,
    ...hoiNgaCars,
    ...codaNNgCars,
    ...codaTCCars,
    ...codaMPCars,
  ];
  for (const car of allSampleCars) {
    assertChildCleanSurface(car.childMouthCue, `MouthCue(${car.syllable}:${car.focusFeature})`);
  }

  // 4. needsGentleFocus alignment marks ONLY syllables that differed from observedTranscript
  const exactAligned = decomposeTargetIntoSyllableCars(
    'con thuyền lướt sóng',
    'l/n',
    'con thuyền lướt sóng',
  );
  assert.deepEqual(
    exactAligned.map(c => c.needsGentleFocus),
    [false, false, false, false],
  );

  const trickyThirdSyl = decomposeTargetIntoSyllableCars(
    'con thuyền lướt sóng',
    'l/n',
    'con thuyền nước sóng',
  );
  assert.deepEqual(
    trickyThirdSyl.map(c => c.needsGentleFocus),
    [false, false, true, false],
    'Expected only syllable index 2 ("lướt" vs "nước") to request gentle focus',
  );

  // WebAudio helper degrades gracefully to null in headless Node without window.AudioContext
  assert.equal(playVietnameseToneWebAudioChime('Sắc'), null);

  // Verify Thanh Huyền starts at 285 Hz gliding down to 212 Hz (distinct from Ngang 330 Hz)
  const recordedFreqs: Array<{ fn: string; hz: number }> = [];
  const prevWindow = (globalThis as Record<string, unknown>).window;
  try {
    class MockAudioCtx {
      state = 'running';
      currentTime = 0;
      destination = {};
      createOscillator() {
        return {
          type: 'sine',
          frequency: {
            setValueAtTime: (hz: number) => recordedFreqs.push({ fn: 'set', hz }),
            linearRampToValueAtTime: (hz: number) => recordedFreqs.push({ fn: 'lin', hz }),
            exponentialRampToValueAtTime: (hz: number) => recordedFreqs.push({ fn: 'exp', hz }),
          },
          connect: () => {},
          start: () => {},
          stop: () => {},
        };
      }
      createGain() {
        return {
          gain: {
            setValueAtTime: () => {},
            linearRampToValueAtTime: () => {},
            exponentialRampToValueAtTime: () => {},
          },
          connect: () => {},
        };
      }
    }
    (globalThis as Record<string, unknown>).window = { AudioContext: MockAudioCtx };
    playVietnameseToneWebAudioChime('Ngang');
    playVietnameseToneWebAudioChime('Huyền');
    assert.deepEqual(recordedFreqs, [
      { fn: 'set', hz: 330 },
      { fn: 'lin', hz: 330 },
      { fn: 'set', hz: 285 },
      { fn: 'exp', hz: 212 },
    ]);
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window;
    } else {
      (globalThis as Record<string, unknown>).window = prevWindow;
    }
  }

  // /library 10-group filter parity (ALL + 7 initial/tone + 3 coda contrast groups)
  assert.equal(PAIR_FILTERS.length, 11);
  assert.equal(
    matchesLibraryPairFilter({ targetText: 'bàn', minimalPairText: 'bàng' }, 'n/ng'),
    true,
  );
  assert.equal(
    matchesLibraryPairFilter({ targetText: 'bát', minimalPairText: 'bác' }, 't/c'),
    true,
  );
  assert.equal(
    matchesLibraryPairFilter({ targetText: 'tấm thảm', phonologicalPair: 'm/p' }, 'm/p'),
    true,
  );
});

test('V40-02: SyllableTrainMicroDrill & ChildPracticeView SSR guardrails, PICTURE_NAMING hiding, pre-selected focus car, zero %, zero forbidden terms, and zero emojis', () => {
  // 1. Single-syllable words and PICTURE_NAMING hide the trigger pill completely
  const oneSylHtml = renderToStaticMarkup(
    React.createElement(SyllableTrainMicroDrill, {
      targetText: 'cá',
      interactionMode: 'LISTEN_REPEAT',
    }),
  );
  assert.equal(oneSylHtml, '');

  const picHiddenHtml = renderToStaticMarkup(
    React.createElement(SyllableTrainMicroDrill, {
      targetText: 'nón lá mùa hè',
      interactionMode: 'PICTURE_NAMING',
      defaultOpen: true,
    }),
  );
  assert.equal(picHiddenHtml, '');

  // 2. Closed compact trigger pill pulses warm gold on FEEDBACK when turn is not TARGET_MATCHED
  const closedFeedbackHtml = renderToStaticMarkup(
    React.createElement(SyllableTrainMicroDrill, {
      targetText: 'con thuyền lướt sóng',
      interactionMode: 'LISTEN_REPEAT',
      stage: 'FEEDBACK',
      feedbackCode: 'NEEDS_REVIEW',
    }),
  );
  assert.equal(closedFeedbackHtml.includes('data-testid="child.practice.syllable-train-open"'), true);
  assert.equal(closedFeedbackHtml.includes('syllable-train-open-pulse'), true);
  assert.equal(closedFeedbackHtml.includes('Đoàn tàu 4 tiếng'), true);
  assert.equal(closedFeedbackHtml.includes('data-testid="syllable-train.sheet"'), false);
  assertChildCleanSurface(stripHtmlTags(closedFeedbackHtml), 'SyllableTrain closed pill');

  const threeSylMatchedHtml = renderToStaticMarkup(
    React.createElement(SyllableTrainMicroDrill, {
      targetText: 'nồi nước lèo',
      interactionMode: 'LISTEN_REPEAT',
      stage: 'FEEDBACK',
      feedbackCode: 'TARGET_MATCHED',
    }),
  );
  assert.equal(threeSylMatchedHtml.includes('Tách 3 tiếng'), true);
  assert.equal(threeSylMatchedHtml.includes('syllable-train-open-pulse'), false);

  // 3. Open interactive Train Sheet pre-selects tricky syllable car (car-2: "lướt") when observedTranscript differed
  const openSheetHtml = renderToStaticMarkup(
    React.createElement(SyllableTrainMicroDrill, {
      targetText: 'con thuyền lướt sóng',
      interactionMode: 'LISTEN_REPEAT',
      phonologicalPair: 'l/n',
      observedTranscript: 'con thuyền nước sóng',
      modelAudioUrl: '/audio/curated-vi/la.wav',
      stage: 'FEEDBACK',
      feedbackCode: 'NEEDS_REVIEW',
      defaultOpen: true,
    }),
  );
  for (const id of [
    'child.practice.syllable-train-open',
    'syllable-train.sheet',
    'syllable-train.car-0',
    'syllable-train.car-1',
    'syllable-train.car-2',
    'syllable-train.car-3',
    'syllable-train.active-syllable',
    'syllable-train.tone-curve',
    'syllable-train.mouth-cue',
    'syllable-train.play-slow',
    'syllable-train.play-normal',
    'syllable-train.blend-all',
  ]) {
    assert.equal(openSheetHtml.includes(`data-testid="${id}"`), true, `Missing testid ${id}`);
  }
  assert.match(
    openSheetHtml,
    /aria-pressed="true"[^>]*data-testid="syllable-train\.car-2"|data-testid="syllable-train\.car-2"[^>]*aria-pressed="true"/,
    'Car 2 ("lướt") should be pre-selected when observedTranscript said "nước"',
  );
  assert.equal(openSheetHtml.includes('Nghe chậm cả từ'), true);
  assert.equal(openSheetHtml.includes('Nghe chuẩn cả từ'), true);
  assert.equal(openSheetHtml.includes('Ghép cả đoàn tàu'), true);
  assert.equal(
    stripHtmlTags(openSheetHtml).includes(
      'Chạm từng toa để nghe giai điệu thanh & xem gợi ý miệng, rồi nghe mẫu ghép cả từ nhé',
    ),
    true,
  );
  assertChildCleanSurface(stripHtmlTags(openSheetHtml), 'SyllableTrain open sheet');

  // 4. ChildPracticeView integration places syllable-train-open alongside mouth-gym-trigger on horizontal action row
  const multiSylEx: ExerciseSnapshot = {
    id: '00000000-0000-4000-8000-000000000401',
    title: 'Nghe mẫu: nón lá mùa hè',
    targetText: 'nón lá mùa hè',
    acceptedAnswers: ['nón lá mùa hè'],
    contentUnit: 'PHRASE',
    interactionMode: 'LISTEN_REPEAT',
    phonologicalPair: 'l/n',
    version: 1,
    maxAttempts: 5,
    modelAudio: '/audio/curated-vi/la.wav',
    promptImage: '/illustrations/items/chiec-la.svg',
  };
  const closeEval = evaluateTranscript({
    transcript: 'lón lá mùa hè',
    acceptedAnswers: ['nón lá mùa hè'],
    recognitionConfidence: 0.85,
  });
  const closeAttempt = AttemptResponse.parse({
    attemptId: '00000000-0000-4000-8000-000000000941',
    sessionId: '00000000-0000-4000-8000-000000000940',
    jobStatus: 'COMPLETED',
    errorCode: null,
    feedbackCode: 'NEEDS_REVIEW',
    createdAt: '2026-12-08T05:00:00.000Z',
    completedAt: '2026-12-08T05:00:01.000Z',
    speech: {
      schemaVersion: 1,
      transcript: 'lón lá mùa hè',
      recognitionConfidence: 0.85,
      confidenceKind: 'logprob_exp',
      quality: {
        durationSeconds: 1.7,
        rms: 0.08,
        clippingRatio: 0,
        speechDetected: true,
        code: 'OK',
      },
      provenance: {
        provider: 'local-faster-whisper',
        model: 'phowhisper-base-vi-short',
        revision: '0123456789abcdef0123456789abcdef01234567',
        engine: 'faster-whisper-ct2',
        preprocessingVersion: 'vi-vad-v2',
        language: 'vi',
        promptUsed: false,
      },
      asrOutcome: 'TRANSCRIBED',
      latencyMs: 320,
      rawSignals: {},
    },
    evaluation: closeEval,
  });

  const practiceHtml = renderToStaticMarkup(
    React.createElement(ChildPracticeView, {
      exercises: [multiSylEx],
      exerciseId: multiSylEx.id,
      exercise: multiSylEx,
      stage: 'FEEDBACK',
      seconds: 0,
      busy: false,
      consentActive: true,
      consentBusy: false,
      playingModelAudio: false,
      hasActiveSession: true,
      canRecover: false,
      sessionNotice: '',
      attempt: closeAttempt,
      progress: null,
      onSelectExercise: () => {},
      onPlayModelPrompt: () => {},
      onToggleRecord: () => {},
      onRecover: () => {},
      onCloseSession: () => {},
    }),
  );
  assert.equal(practiceHtml.includes('data-testid="child.practice.mouth-gym-trigger"'), true);
  assert.equal(practiceHtml.includes('data-testid="child.practice.syllable-train-open"'), true);
  assert.equal(practiceHtml.includes('syllable-train-open-pulse'), true);
  assertChildCleanSurface(stripHtmlTags(practiceHtml), 'ChildPracticeView with SyllableTrain');
});

test('V40-03: NonLaRunnerArcade 1-Tap Pace Toggle (0.82x vs 1.00x), Combo Streak Badge & Golden Wind Ribbon, and SpeechGameStage G1/G2/G3 0.78x Slow Karaoke Scaffold', () => {
  assert.equal(RUNNER_PACE_MULTIPLIER.warm, 0.82);
  assert.equal(RUNNER_PACE_MULTIPLIER.adventure, 1.0);
  assert.equal(formatRunnerStreakBadge(2), 'Chuỗi gió vàng x2');
  assert.equal(formatRunnerStreakBadge(3), 'Chuỗi gió vàng x3');
  assert.equal(formatRunnerStreakBadge(5), 'Chuỗi gió vàng x5 · Thần Tốc');

  // 1. Warm pace (0.82x) + streak >= 2 HUD rendering
  const warmRunnerHtml = renderToStaticMarkup(
    React.createElement(NonLaRunnerArcade, {
      apiUrl: 'http://localhost:4000/v1',
      reducedMotion: true,
      initialPace: 'warm',
      initialStreak: 3,
    }),
  );
  assert.equal(warmRunnerHtml.includes('data-testid="nonla-arcade.pace-toggle"'), true);
  assert.equal(warmRunnerHtml.includes('Nhịp Ấm Áp · 0.82×'), true);
  assert.equal(warmRunnerHtml.includes('data-testid="nonla-runner.streak"'), true);
  assert.equal(warmRunnerHtml.includes('Chuỗi gió vàng x3'), true);
  assertChildCleanSurface(stripHtmlTags(warmRunnerHtml), 'NonLaRunnerArcade warm');

  // 2. Adventure pace (1.00x) HUD rendering
  const adventureRunnerHtml = renderToStaticMarkup(
    React.createElement(NonLaRunnerArcade, {
      apiUrl: 'http://localhost:4000/v1',
      reducedMotion: true,
      initialPace: 'adventure',
      initialStreak: 0,
    }),
  );
  assert.equal(adventureRunnerHtml.includes('data-testid="nonla-arcade.pace-toggle"'), true);
  assert.equal(adventureRunnerHtml.includes('Nhịp Phiêu Lưu · 1.00×'), true);
  assert.equal(adventureRunnerHtml.includes('data-testid="nonla-runner.streak"'), false);
  assertChildCleanSurface(stripHtmlTags(adventureRunnerHtml), 'NonLaRunnerArcade adventure');

  // 3. Canvas Golden Wind Ribbon & Combo Streak Badge drawing verification
  const drawnTexts: string[] = [];
  const strokeColors: string[] = [];
  let curStroke = '';
  const mockCtx = {
    save: () => {},
    restore: () => {},
    beginPath: () => {},
    closePath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    quadraticCurveTo: () => {},
    fill: () => {},
    stroke: () => {
      strokeColors.push(curStroke);
    },
    fillText: (txt: string) => {
      drawnTexts.push(txt);
    },
    get strokeStyle() {
      return curStroke;
    },
    set strokeStyle(v: string) {
      curStroke = v;
    },
    fillStyle: '',
    lineWidth: 1,
    lineCap: 'round',
    font: '',
    textAlign: 'left',
    textBaseline: 'middle',
  } as unknown as CanvasRenderingContext2D;

  drawRunnerGoldenWindStreakCanvas(mockCtx, {
    streak: 3,
    windTrail: [
      { x: 68, y: 138 },
      { x: 86, y: 137 },
      { x: 104, y: 138 },
      { x: 122, y: 138 },
    ],
    hatCenterX: 136,
    hatBaseY: 152,
    ducking: false,
    elapsedMs: 1200,
    reducedMotion: false,
  });
  assert.deepEqual(drawnTexts, ['Chuỗi gió vàng x3']);
  assert.equal(strokeColors.includes('#facc15'), true, 'Expected golden badge border #facc15');
  assert.equal(
    strokeColors.some(c => c.startsWith('rgba(250, 204, 21')),
    true,
    'Expected golden wind ribbon stroke',
  );

  // 4. SpeechGameStage G1, G2, and G3 render sg-slow-model-btn inside voice-ai-live-dock
  assert.equal(SLOW_MODEL_PLAYBACK_RATE, 0.78);
  assert.ok(SLOW_KARAOKE_STEP_MS >= 300 && SLOW_KARAOKE_STEP_MS <= 600);

  const gameTargets: GameTargetItem[] = Array.from({ length: 5 }, (_, idx) => ({
    exerciseId: `30000000-0000-4000-8000-00000000040${idx}`,
    targetText: 'nón lá mùa hè',
    contentUnit: 'PHRASE',
    topic: 'thiên nhiên',
    modelAudio: '/audio/curated-vi/la.wav',
    promptImage: '/illustrations/items/chiec-la.svg',
    source: 'PLAN',
  }));

  for (const gameType of ['G1', 'G2', 'G3'] as const) {
    const machine = reduceGameTurn(
      createGameTurnMachine({
        gameType,
        mode: 'VOICE_AI_LIVE',
        targets: gameTargets,
        nowMs: 0,
      }),
      { type: 'PROMPT_AUDIO_ENDED', nowMs: 1000 },
    );

    const stageHtml = renderToStaticMarkup(
      React.createElement(SpeechGameStage, {
        activeGame: gameType,
        machineState: machine,
        reducedMotion: true,
        childAgeBand: '7-8',
        sessionSaved: false,
        undoRemainingMs: 0,
        detectorEvent: 'IDLE',
        currentDbLevel: -40,
        lastVoiceResult: {
          targetExerciseId: gameTargets[0]!.exerciseId,
          targetText: gameTargets[0]!.targetText,
          response: {
            outcome: 'CLOSE_HIT',
            rawTranscript: 'lón lá mùa hè',
            sanitizedTranscript: 'lón lá mùa hè',
            matchedSyllableCount: 3,
            closeSyllableCount: 3,
            totalSyllableCount: 4,
            starsDelta: 1,
            pointsOutOf10: 8,
            detectedConfusionPair: 'l/n',
            focusVerdict: 'FOIL_HEARD',
            evidence: 'ASR_CONTRAST',
            errorDirection: 'N_TO_L',
            childPrompt: 'Mình nghe chậm rồi thử lại thật vui nhé!',
            foilText: 'lón lá mùa hè',
            contrastMargin: -0.6,
            targetLogProb: -0.9,
            foilLogProb: -0.3,
            requiresAdultConfirm: false,
            articulatoryTip: 'Ngân êm qua mũi nnn ở tiếng đầu.',
            mouthAsset4d: '/assets/4d/mouth-n-nasal-4d.png',
            syllables: [],
            latencyMs: 240,
            modelName: 'phowhisper-base-vi-short-v2',
          },
        },
        onTogglePause: () => {},
        onEarlyExit: () => {},
        onPlayAgain: () => {},
        onBackToHub: () => {},
        onAdultDecision: () => {},
        onUndo: () => {},
        onReplayPrompt: () => {},
      }),
    );

    assert.equal(stageHtml.includes('data-testid="voice-ai-live-dock"'), true);
    assert.equal(
      (stageHtml.match(/data-testid="sg-slow-model-btn"/g) ?? []).length,
      1,
      `Expected exactly 1 sg-slow-model-btn in ${gameType}`,
    );
    assert.equal(stageHtml.includes('Nghe Chậm 0.8×'), true);
    assert.equal(
      stageHtml.includes('sg-voice-slow-btn-featured'),
      true,
      `Expected featured slow model button after CLOSE_HIT in ${gameType}`,
    );

    const stagePlain = stripHtmlTags(stageHtml);
    assertChildCleanSurface(stagePlain, `SpeechGameStage(${gameType})`);
    assert.equal(scanGameUiText(stagePlain).safe, true);
  }
});
