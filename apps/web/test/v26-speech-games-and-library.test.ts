import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  AttemptResponse,
  Exercise,
  analyzeVietnameseText,
  evaluateTranscript,
  scanChildSurfaceTextForForbiddenTerms,
  type ExerciseSnapshot,
  type GameTargetItem,
  type VietnameseTone,
} from '@speakup/contracts';
import {
  buildThreeBeatPhraseRhythmPlan,
  resolveActivePhraseRhythmBeat,
} from '../app/_ui/child-practice-rhythm';
import { ChildPracticeView } from '../app/_ui/child-practice-view';
import {
  ToneCrystalCanvas,
  buildTargetMelodyGuideRibbon,
  buildTargetMelodySvgPath,
  renderSyllableBoundaryGuides,
  renderTargetMelodyGuideRibbon,
} from '../app/components/speech-games/tone-crystal-canvas';
import {
  StoryQuestStage,
  collectStoryBranchAssetPreloadUrls,
  resolveEffectiveStoryBranches,
} from '../app/components/speech-games/story-quest-stage';
import {
  VoiceLibraryShowcase,
  buildLibraryShareableUrlHref,
  normalizeLibraryPairParam,
  parseLibraryExtendedUrlParams,
} from '../app/library/page';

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

function createSpyCanvasContext() {
  const fillTexts: string[] = [];
  const lineDashes: number[][] = [];
  const dashOffsets: number[] = [];
  let strokeCalls = 0;
  let arcCalls = 0;
  let currentDashOffset = 0;

  const ctx = {
    fillStyle: '' as string | CanvasGradient | CanvasPattern,
    strokeStyle: '' as string | CanvasGradient | CanvasPattern,
    lineWidth: 1,
    lineCap: 'butt' as CanvasLineCap,
    lineJoin: 'miter' as CanvasLineJoin,
    globalAlpha: 1,
    font: '',
    textAlign: 'left' as CanvasTextAlign,
    textBaseline: 'alphabetic' as CanvasTextBaseline,
    get lineDashOffset() {
      return currentDashOffset;
    },
    set lineDashOffset(val: number) {
      currentDashOffset = val;
      dashOffsets.push(val);
    },
    save() {},
    restore() {},
    beginPath() {},
    closePath() {},
    moveTo(_x: number, _y: number) {},
    lineTo(_x: number, _y: number) {},
    quadraticCurveTo(_cpx: number, _cpy: number, _x: number, _y: number) {},
    arc(_x: number, _y: number, _r: number, _s: number, _e: number) {
      arcCalls += 1;
    },
    translate(_x: number, _y: number) {},
    rotate(_angle: number) {},
    fill() {},
    stroke() {
      strokeCalls += 1;
    },
    setLineDash(segments: number[]) {
      lineDashes.push([...segments]);
    },
    fillText(text: string, _x: number, _y: number) {
      fillTexts.push(text);
    },
  } as unknown as CanvasRenderingContext2D;

  return { ctx, fillTexts, lineDashes, dashOffsets, getCounts: () => ({ strokeCalls, arcCalls }) };
}

test('V26-B01: ToneCrystalCanvas (G2) builds and renders canonical 6-tone target melody guide ribbon (ngang, huyền, sắc, hỏi, ngã, nặng) with reduced-motion safety and zero numbers/percent/emojis', () => {
  const canonicalSixSyllables: ReadonlyArray<{ word: string; expectedTone: VietnameseTone }> = [
    { word: 'ba', expectedTone: 'ngang' },
    { word: 'bà', expectedTone: 'huyền' },
    { word: 'bá', expectedTone: 'sắc' },
    { word: 'bả', expectedTone: 'hỏi' },
    { word: 'bã', expectedTone: 'ngã' },
    { word: 'bạ', expectedTone: 'nặng' },
  ];

  for (const sample of canonicalSixSyllables) {
    const analyzed = analyzeVietnameseText(sample.word);
    assert.equal(analyzed.tones[0], sample.expectedTone);

    const segments = buildTargetMelodyGuideRibbon({
      tones: analyzed.tones,
      railLeft: 100,
      railRight: 820,
      topY: 46,
      bottomY: 186,
    });
    assert.equal(segments.length, 1);
    const seg = segments[0]!;
    assert.equal(seg.tone, sample.expectedTone);
    assert.ok(seg.points.length >= 20);

    const startH = seg.points[0]!.heightNorm;
    const midH = seg.points[Math.floor(seg.points.length / 2)]!.heightNorm;
    const endH = seg.points[seg.points.length - 1]!.heightNorm;

    if (sample.expectedTone === 'ngang') {
      assert.ok(Math.abs(endH - startH) < 0.04, 'Thanh ngang stays level');
    } else if (sample.expectedTone === 'huyền') {
      assert.ok(endH < startH - 0.25, 'Thanh huyền descends smoothly');
    } else if (sample.expectedTone === 'sắc') {
      assert.ok(endH > startH + 0.35, 'Thanh sắc ascends brightly');
    } else if (sample.expectedTone === 'hỏi') {
      assert.ok(midH < startH && endH > midH, 'Thanh hỏi dips then rises');
    } else if (sample.expectedTone === 'ngã') {
      assert.equal(seg.hasGlottalBreakMarker, true);
      assert.ok(seg.glottalBreakPoint !== null);
      assert.ok(endH > startH + 0.3, 'Thanh ngã rises sharply after glottal break');
    } else if (sample.expectedTone === 'nặng') {
      assert.equal(seg.hasLowGlottalDropAnchor, true);
      assert.ok(seg.lowGlottalDropPoint !== null);
      assert.ok(endH < 0.2, 'Thanh nặng drops into low glottal closure');
    }

    const svgPath = buildTargetMelodySvgPath(analyzed.tones);
    assert.ok(svgPath.startsWith('M '), 'Expected valid SVG path for melody pill');

    const html = renderToStaticMarkup(
      React.createElement(ToneCrystalCanvas, {
        targetText: sample.word,
        hideTargetText: false,
        normalizedEnergy: 0.2,
        pitchHz: null,
        isSpeaking: false,
        paused: false,
        reducedMotion: sample.expectedTone === 'ngã',
        effect: 'NONE',
        lastOutcome: null,
        celebrationSeq: 0,
      }),
    );
    assert.ok(html.includes('data-testid="g2-target-melody-ribbon"'));
    assert.ok(html.includes(`data-tones="${sample.expectedTone}"`));
    assert.ok(
      html.includes(
        `data-reduced-motion="${sample.expectedTone === 'ngã' ? 'reduce' : 'no-preference'}"`,
      ),
    );
    const visibleText = stripHtmlTags(html);
    assert.equal(/\d/.test(visibleText), false, `Expected zero numbers in G2 DOM: "${visibleText}"`);
    assert.equal(visibleText.includes('%'), false, 'Expected zero % in G2 DOM');
    assert.equal((visibleText.match(EMOJI_RX) ?? []).length, 0, 'Expected zero emojis in G2 DOM');
  }

  // Multi-syllable canvas draw & reduced-motion verification
  const multiSegs = buildTargetMelodyGuideRibbon({
    tones: ['ngã', 'nặng'],
    railLeft: 104,
    railRight: 824,
    topY: 46,
    bottomY: 186,
  });
  assert.equal(multiSegs.length, 2);

  const reducedSpy = createSpyCanvasContext();
  renderTargetMelodyGuideRibbon(reducedSpy.ctx, multiSegs, {
    reducedMotion: true,
    paused: false,
    tick: 45,
  });
  assert.equal(
    reducedSpy.lineDashes.some(d => d.length > 0),
    false,
    'reducedMotion=true must suppress animated dashed ribbon strokes',
  );
  assert.ok(reducedSpy.dashOffsets.every(v => v === 0));
  assert.ok(reducedSpy.getCounts().strokeCalls >= 6);
  assert.ok(reducedSpy.getCounts().arcCalls >= 1, 'Thanh nặng low glottal anchor drawn');

  const motionSpy = createSpyCanvasContext();
  renderTargetMelodyGuideRibbon(motionSpy.ctx, multiSegs, {
    reducedMotion: false,
    paused: false,
    tick: 12,
  });
  assert.equal(
    motionSpy.lineDashes.some(d => d.length === 2),
    true,
    'reducedMotion=false draws subtle flowing guide dashes',
  );

  renderSyllableBoundaryGuides(motionSpy.ctx, {
    guideStartX: 104,
    guideWidth: 720,
    pillTopY: 10,
    lineTopY: 36,
    lineBottomY: 200,
    expectedSyllables: ['mở', 'cửa'],
    hideTargetText: false,
  });
  renderSyllableBoundaryGuides(motionSpy.ctx, {
    guideStartX: 104,
    guideWidth: 720,
    pillTopY: 10,
    lineTopY: 36,
    lineBottomY: 200,
    expectedSyllables: ['mở', 'cửa'],
    hideTargetText: true,
  });
  assert.ok(motionSpy.fillTexts.length === 4);
  for (const canvasLabel of motionSpy.fillTexts) {
    assert.equal(/\d/.test(canvasLabel), false, `Zero digits allowed on G2 canvas: "${canvasLabel}"`);
    assert.equal(canvasLabel.includes('%'), false);
    assert.equal((canvasLabel.match(EMOJI_RX) ?? []).length, 0);
  }
});

test('V26-B02: StoryQuestStage (G3) predictively collects and deduplicates branch audio & illustration URLs for zero-stall branch transitions', () => {
  const storyTarget: GameTargetItem = {
    exerciseId: '11111111-1111-4111-8111-111111111111',
    targetText: 'chim chích qua cầu lá sen',
    contentUnit: 'SENTENCE',
    topic: 'thiên nhiên',
    modelAudio: '/media/audio/story-branch-a.mp3',
    promptImage: '/media/images/story-branch-a.png',
    source: 'PLAN',
    curriculumStage: 'STAGE_5_DIALOGUE_STORY',
    minimalPairText: 'chim chích ghé bến tre xanh',
    minimalPairAudio: '/v1/media/audio/story-branch-b.mp3',
    minimalPairImage: '/v1/media/images/story-branch-b.png',
    southernModelAudio: '/media/audio/story-branch-a-south.mp3',
    storyBranches: [
      {
        id: 'branch-lotus',
        label: 'Nhánh A · Cầu sen',
        targetText: 'chim chích qua cầu lá sen',
        promptImage: '/media/images/story-branch-a.png',
        outcomeText: 'Chim Chích bước qua đài sen hồng thơm ngát!',
      },
      {
        id: 'branch-bamboo',
        label: 'Nhánh B · Bến tre',
        targetText: 'chim chích ghé bến tre xanh',
        promptImage: '/media/images/story-branch-b-custom.png',
        outcomeText: 'Chim Chích đáp xuống bến tre nghe suối reo!',
      },
    ],
  };

  const branches = resolveEffectiveStoryBranches(storyTarget, 'STAGE_5_DIALOGUE_STORY', false);
  assert.equal(branches.length, 2);

  const plan = collectStoryBranchAssetPreloadUrls({
    apiUrl: 'http://localhost:4000',
    currentTarget: storyTarget,
    branches,
  });

  assert.deepEqual(plan.audioUrls, [
    '/media/audio/story-branch-a.mp3',
    '/media/audio/story-branch-a-south.mp3',
    'http://localhost:4000/v1/media/audio/story-branch-b.mp3',
  ]);
  assert.deepEqual(plan.imageUrls, [
    '/media/images/story-branch-a.png',
    '/media/images/story-branch-b-custom.png',
    'http://localhost:4000/v1/media/images/story-branch-b.png',
  ]);

  // Fallback STAGE_5 branches also populate modelAudio & preload cleanly
  const fallbackTarget: GameTargetItem = {
    ...storyTarget,
    storyBranches: undefined,
  };
  const fallbackBranches = resolveEffectiveStoryBranches(
    fallbackTarget,
    'STAGE_5_DIALOGUE_STORY',
    false,
  );
  assert.equal(fallbackBranches.length, 2);
  assert.equal(fallbackBranches[0]?.modelAudio, '/media/audio/story-branch-a.mp3');
  assert.equal(fallbackBranches[1]?.modelAudio, '/v1/media/audio/story-branch-b.mp3');

  const g3Html = renderToStaticMarkup(
    React.createElement(StoryQuestStage, {
      apiUrl: 'http://localhost:4000',
      currentTarget: storyTarget,
      phase: 'WAIT_SPEECH',
      hideChildTargetText: false,
      normalizedEnergy: 0.1,
      isSpeaking: false,
      paused: false,
      reducedMotion: false,
      bannerMessage: 'Con chọn nhánh truyện rồi cất giọng nhé!',
      voiceTurnResult: null,
      onReplayPrompt: () => {},
    }),
  );
  assert.ok(g3Html.includes('data-testid="g3-branch-strip"'));
  assert.ok(g3Html.includes('data-testid="g3-branch-option-branch-lotus"'));
  assert.ok(g3Html.includes('data-testid="g3-branch-option-branch-bamboo"'));
  const g3Text = stripHtmlTags(g3Html);
  assert.equal(g3Text.includes('%'), false);
  assert.equal((g3Text.match(EMOJI_RX) ?? []).length, 0);
});

test('V26-B03: ChildPracticeView & child-practice-rhythm (< 120 lines) render 3-beat phrase rhythm cue on multi-syllable cards, respect reduced-motion, hide on PICTURE_NAMING, and preserve B-04', () => {
  const rhythmHelperPath = path.resolve(
    process.cwd(),
    'apps',
    'web',
    'app',
    '_ui',
    'child-practice-rhythm.ts',
  );
  const rhythmHelperLines = fs.readFileSync(rhythmHelperPath, 'utf8').split(/\r?\n/).length;
  assert.ok(
    rhythmHelperLines < 120,
    `Expected child-practice-rhythm.ts < 120 lines, got ${rhythmHelperLines}`,
  );

  assert.equal(
    buildThreeBeatPhraseRhythmPlan({ targetText: 'cá', contentUnit: 'WORD', hideTargetText: false }),
    null,
    'Single-syllable words omit the 3-beat phrase rhythm cue',
  );
  assert.equal(
    buildThreeBeatPhraseRhythmPlan({
      targetText: 'nồi nước lèo',
      contentUnit: 'PHRASE',
      hideTargetText: true,
    }),
    null,
    'Hidden target text (PICTURE_NAMING) omits the 3-beat phrase rhythm cue',
  );

  const twoSylPlan = buildThreeBeatPhraseRhythmPlan({
    targetText: 'lươn nướng',
    contentUnit: 'WORD',
    playbackRate: 0.8,
  });
  assert.ok(twoSylPlan !== null);
  assert.equal(twoSylPlan.beats.length, 3);
  assert.deepEqual(
    twoSylPlan.beats.map(b => `${b.beatLabel}:${b.syllableChunk}`),
    ['Nhịp mở:lươn', 'Nhịp nối:nướng', 'Nhịp ngân:ngân êm'],
  );

  const fiveSylPlan = buildThreeBeatPhraseRhythmPlan({
    targetText: 'chim chích chuyền cành tre',
    contentUnit: 'SENTENCE',
    playbackRate: 1,
  });
  assert.ok(fiveSylPlan !== null);
  assert.deepEqual(
    fiveSylPlan.beats.map(b => b.syllableChunk),
    ['chim chích', 'chuyền cành', 'tre'],
  );

  // Reduced-motion locks active beat to 0 while playing/recording without cycling
  assert.equal(
    resolveActivePhraseRhythmBeat({
      isPlayingOrRecording: false,
      reducedMotion: false,
      elapsedMs: 900,
      beatIntervalMs: 540,
    }),
    null,
  );
  assert.equal(
    resolveActivePhraseRhythmBeat({
      isPlayingOrRecording: true,
      reducedMotion: true,
      elapsedMs: 1200,
      beatIntervalMs: 540,
    }),
    0,
  );
  assert.equal(
    resolveActivePhraseRhythmBeat({
      isPlayingOrRecording: true,
      reducedMotion: false,
      elapsedMs: 600,
      beatIntervalMs: 540,
    }),
    1,
  );

  const phraseEx: ExerciseSnapshot = Exercise.parse({
    id: '22222222-2222-4222-8222-222222222222',
    title: 'Nồi nước lèo',
    targetText: 'nồi nước lèo',
    acceptedAnswers: ['nồi nước lèo'],
    contentUnit: 'PHRASE',
    interactionMode: 'LISTEN_REPEAT',
    version: 1,
    maxAttempts: 5,
    modelAudio: '/media/audio/noi-nuoc-leo.mp3',
    promptImage: '/media/images/noi-nuoc-leo.png',
  });
  const singleWordEx: ExerciseSnapshot = Exercise.parse({
    ...phraseEx,
    id: '22222222-2222-4222-8222-222222222223',
    title: 'No',
    targetText: 'no',
    acceptedAnswers: ['no'],
    contentUnit: 'WORD',
  });
  const pictureNamingEx: ExerciseSnapshot = Exercise.parse({
    ...phraseEx,
    id: '22222222-2222-4222-8222-222222222224',
    title: 'Con lợn hồng',
    targetText: 'con lợn hồng',
    acceptedAnswers: ['con lợn hồng'],
    interactionMode: 'PICTURE_NAMING',
  });

  const phraseHtml = renderToStaticMarkup(
    React.createElement(ChildPracticeView, {
      exercises: [phraseEx, singleWordEx, pictureNamingEx],
      exerciseId: phraseEx.id,
      exercise: phraseEx,
      stage: 'RECORDING',
      seconds: 1,
      busy: false,
      consentActive: true,
      consentBusy: false,
      playingModelAudio: false,
      reducedMotion: true,
      hasActiveSession: true,
      canRecover: false,
      sessionNotice: '',
      attempt: null,
      progress: null,
      gateSeed: 101,
      onSelectExercise: () => {},
      onPlayModelPrompt: () => {},
      onToggleRecord: () => {},
      onRecover: () => {},
      onCloseSession: () => {},
    }),
  );
  assert.ok(phraseHtml.includes('data-testid="child-practice.phrase-rhythm-cue"'));
  assert.ok(phraseHtml.includes('data-reduced-motion="reduce"'));
  assert.ok(phraseHtml.includes('Nhịp mở · nồi'));
  assert.ok(phraseHtml.includes('Nhịp nối · nước'));
  assert.ok(phraseHtml.includes('Nhịp ngân · lèo'));
  const phraseVisibleText = stripHtmlTags(phraseHtml);
  assert.equal(phraseVisibleText.includes('%'), false);
  assert.equal((phraseVisibleText.match(EMOJI_RX) ?? []).length, 0);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(phraseVisibleText), []);

  const singleWordHtml = renderToStaticMarkup(
    React.createElement(ChildPracticeView, {
      exercises: [singleWordEx],
      exerciseId: singleWordEx.id,
      exercise: singleWordEx,
      stage: 'IDLE',
      seconds: 0,
      busy: false,
      consentActive: true,
      consentBusy: false,
      playingModelAudio: false,
      hasActiveSession: true,
      canRecover: false,
      sessionNotice: '',
      attempt: null,
      progress: null,
      gateSeed: 101,
      onSelectExercise: () => {},
      onPlayModelPrompt: () => {},
      onToggleRecord: () => {},
      onRecover: () => {},
      onCloseSession: () => {},
    }),
  );
  assert.equal(singleWordHtml.includes('child-practice.phrase-rhythm-cue'), false);

  const pictureHtml = renderToStaticMarkup(
    React.createElement(ChildPracticeView, {
      exercises: [pictureNamingEx],
      exerciseId: pictureNamingEx.id,
      exercise: pictureNamingEx,
      stage: 'IDLE',
      seconds: 0,
      busy: false,
      consentActive: true,
      consentBusy: false,
      playingModelAudio: false,
      hasActiveSession: true,
      canRecover: false,
      sessionNotice: '',
      attempt: null,
      progress: null,
      gateSeed: 101,
      onSelectExercise: () => {},
      onPlayModelPrompt: () => {},
      onToggleRecord: () => {},
      onRecover: () => {},
      onCloseSession: () => {},
    }),
  );
  assert.equal(pictureHtml.includes('child-practice.phrase-rhythm-cue'), false);
  assert.equal(pictureHtml.includes('con lợn hồng'), false);

  // B-04 invariant: TARGET_MATCHED vs NOT_MATCHED produce 100% identical child HTML on phrase card
  const baseEval = evaluateTranscript({
    transcript: 'nồi nước lèo',
    acceptedAnswers: ['nồi nước lèo'],
    recognitionConfidence: null,
  });
  const baseCompleted = {
    attemptId: '44444444-4444-4444-8444-444444444444',
    sessionId: '55555555-5555-4555-8555-555555555555',
    jobStatus: 'COMPLETED' as const,
    errorCode: null,
    speech: null,
    createdAt: new Date('2026-10-27T00:00:00.000Z').toISOString(),
    completedAt: new Date('2026-10-27T00:00:02.000Z').toISOString(),
  };
  const matchedAttempt = AttemptResponse.parse({
    ...baseCompleted,
    feedbackCode: 'TARGET_MATCHED',
    evaluation: { ...baseEval, feedbackCode: 'TARGET_MATCHED' },
  });
  const notMatchedAttempt = AttemptResponse.parse({
    ...baseCompleted,
    feedbackCode: 'NOT_MATCHED',
    evaluation: { ...baseEval, feedbackCode: 'NOT_MATCHED' },
  });

  const renderFeedback = (ex: ExerciseSnapshot, att: typeof matchedAttempt) =>
    renderToStaticMarkup(
      React.createElement(ChildPracticeView, {
        exercises: [ex],
        exerciseId: ex.id,
        exercise: ex,
        stage: 'FEEDBACK',
        seconds: 0,
        busy: false,
        consentActive: true,
        consentBusy: false,
        playingModelAudio: false,
        hasActiveSession: true,
        canRecover: false,
        sessionNotice: '',
        attempt: att,
        progress: null,
        gateSeed: 101,
        onSelectExercise: () => {},
        onPlayModelPrompt: () => {},
        onToggleRecord: () => {},
        onRecover: () => {},
        onCloseSession: () => {},
      }),
    );

  // 1) Full ChildPracticeView B-04 equality on PICTURE_NAMING
  assert.equal(
    renderFeedback(pictureNamingEx, matchedAttempt),
    renderFeedback(pictureNamingEx, notMatchedAttempt),
    'B-04: PICTURE_NAMING TARGET_MATCHED vs NOT_MATCHED must match 100%',
  );

  // 2) Prompt card & 3-beat phrase rhythm cue B-04 equality on LISTEN_REPEAT phrase card
  const matchedPhraseHtml = renderFeedback(phraseEx, matchedAttempt);
  const notMatchedPhraseHtml = renderFeedback(phraseEx, notMatchedAttempt);
  const rhythmBlockRx = /<div class="practice-rate-pills"[^>]*data-testid="child-practice\.phrase-rhythm-cue"[\s\S]*?<\/div>/;
  const matchedRhythmBlock = matchedPhraseHtml.match(rhythmBlockRx)?.[0] ?? '';
  const notMatchedRhythmBlock = notMatchedPhraseHtml.match(rhythmBlockRx)?.[0] ?? '';
  assert.ok(matchedRhythmBlock.length > 0);
  assert.equal(
    matchedRhythmBlock,
    notMatchedRhythmBlock,
    'B-04: 3-beat phrase rhythm cue must be 100% identical on TARGET_MATCHED vs NOT_MATCHED',
  );
});

test('V26-B04: /library shareable URL filter sync parses and builds ?stage=, ?pair=, and ?q= cleanly with zero % or emojis', () => {
  assert.equal(normalizeLibraryPairParam('l/n'), 'l/n');
  assert.equal(normalizeLibraryPairParam('L / N'), 'l/n');
  assert.equal(normalizeLibraryPairParam('hoi_nga'), 'hỏi/ngã');
  assert.equal(normalizeLibraryPairParam('-n/-ng'), 'n/ng');
  assert.equal(normalizeLibraryPairParam('unknown-pair'), 'ALL');

  const parsed = parseLibraryExtendedUrlParams(
    '?stage=STAGE_4_PHRASE_CARRIER&pair=l%2Fn&q=%20n%E1%BB%93i%20n%C6%B0%E1%BB%9Bc%20l%C3%A8o%20&page=2',
  );
  assert.deepEqual(parsed, {
    page: 2,
    topic: 'ALL',
    stage: 'STAGE_4_PHRASE_CARRIER',
    pair: 'l/n',
    q: 'nồi nước lèo',
  });

  const built = buildLibraryShareableUrlHref('http://localhost:3000/library', parsed);
  assert.equal(
    built,
    '/library?page=2&stage=STAGE_4_PHRASE_CARRIER&pair=l%2Fn&q=n%E1%BB%93i+n%C6%B0%E1%BB%9Bc+l%C3%A8o',
  );
  assert.deepEqual(parseLibraryExtendedUrlParams(built.slice(built.indexOf('?'))), parsed);

  const cleared = buildLibraryShareableUrlHref('http://localhost:3000' + built, {
    page: 1,
    topic: 'ALL',
    stage: 'ALL',
    pair: 'ALL',
    q: '   ',
  });
  assert.equal(cleared, '/library');

  const sampleCatalog: ExerciseSnapshot[] = [
    Exercise.parse({
      id: '33333333-3333-4333-8333-333333333331',
      title: 'Nồi nước lèo thơm',
      targetText: 'nồi nước lèo',
      acceptedAnswers: ['nồi nước lèo'],
      contentUnit: 'PHRASE',
      interactionMode: 'LISTEN_REPEAT',
      curriculumStage: 'STAGE_4_PHRASE_CARRIER',
      phonologicalPair: 'l/n',
      version: 1,
      maxAttempts: 5,
      modelAudio: '/media/audio/noi-nuoc-leo.mp3',
      promptImage: null,
    }),
    Exercise.parse({
      id: '33333333-3333-4333-8333-333333333332',
      title: 'Tre xanh đầu làng',
      targetText: 'tre xanh',
      acceptedAnswers: ['tre xanh'],
      contentUnit: 'WORD',
      interactionMode: 'LISTEN_REPEAT',
      curriculumStage: 'STAGE_3_WORD_POSITION',
      phonologicalPair: 'tr/ch',
      version: 1,
      maxAttempts: 5,
      modelAudio: '/media/audio/tre-xanh.mp3',
      promptImage: null,
    }),
  ];

  const defaultLibraryHtml = renderToStaticMarkup(
    React.createElement(VoiceLibraryShowcase, {
      initialExercises: sampleCatalog,
      autoFetch: false,
    }),
  );
  assert.equal(
    defaultLibraryHtml.includes('library.share-filter-status'),
    false,
    'Unfiltered initial /library render stays free of active filter status chips',
  );

  const filteredLibraryHtml = renderToStaticMarkup(
    React.createElement(VoiceLibraryShowcase, {
      initialExercises: sampleCatalog,
      autoFetch: false,
      initialSearch: '?stage=STAGE_4_PHRASE_CARRIER&pair=l/n&q=nồi nước lèo',
    }),
  );
  assert.ok(filteredLibraryHtml.includes('data-testid="library.share-filter-status"'));
  assert.ok(filteredLibraryHtml.includes('data-stage="STAGE_4_PHRASE_CARRIER"'));
  assert.ok(filteredLibraryHtml.includes('data-pair="l/n"'));
  assert.ok(filteredLibraryHtml.includes('data-query="nồi nước lèo"'));
  assert.ok(filteredLibraryHtml.includes('nồi nước lèo'));
  assert.equal(filteredLibraryHtml.includes('Tre xanh đầu làng'), false);

  const filteredText = stripHtmlTags(filteredLibraryHtml);
  assert.equal(filteredText.includes('%'), false, 'Expected zero % on /library surface');
  assert.equal((filteredText.match(EMOJI_RX) ?? []).length, 0, 'Expected zero emojis on /library');
});
