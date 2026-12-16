import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  Exercise,
  GameSummaryResponse,
  ProgressReportResponse,
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
  type ExerciseSnapshot,
  type GameTargetItem,
} from '@speakup/contracts';
import {
  ChildPracticeView,
  childSafeExerciseLabel,
} from '../app/_ui/child-practice-view';
import {
  GUARDIAN_DIALECT_MODE_OPTIONS,
  GuardianDashboard,
} from '../app/_ui/guardian-dashboard';
import {
  MOUTH_GYM_EXERCISES,
  MOUTH_GYM_STEP_DURATION_MS,
  MOUTH_GYM_TOTAL_DURATION_MS,
  MouthGymWarmup,
  computeMouthGymFrameState,
  mapPitchHzToHillY,
  sampleToneHillCurveY,
} from '../app/_ui/mouth-gym-warmup';
import { NonLaVoiceLab } from '../app/_ui/non-la-voice-lab';
import {
  StoryQuestStage,
  matchSpokenStoryBranch,
  resolveEffectiveStoryBranches,
} from '../app/components/speech-games/story-quest-stage';
import { NonLaRunnerArcade } from '../app/components/speech-games/nonla-runner-arcade';
import { SpeechGameStage } from '../app/components/speech-games/stage';
import { createGameTurnMachine, reduceGameTurn } from '@speakup/contracts';
import { VoiceLibraryShowcase } from '../app/library/page';

(globalThis as Record<string, unknown>).React = React;

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(TEST_DIR, '../app');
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

test('V39-01: MouthGymWarmup 60fps 30s frame math, 3 non-clinical exercises, Guided & Live Mic controls, and closed disclosures in VoiceLab & ChildPracticeView', () => {
  assert.equal(MOUTH_GYM_EXERCISES.length, 3);
  assert.equal(MOUTH_GYM_STEP_DURATION_MS, 10_000);
  assert.equal(MOUTH_GYM_TOTAL_DURATION_MS, 30_000);
  assert.deepEqual(
    MOUTH_GYM_EXERCISES.map(ex => ex.id),
    ['pinwheel', 'nasal_bell', 'tone_hill'],
  );

  // 1. Guided mode spins pinwheel (unless reducedMotion), fills 3s breath hold, pulses 4 nasal rings, and glides along 6-tone hill
  const guidedPinwheel = computeMouthGymFrameState({
    stepId: 'pinwheel',
    mode: 'guided',
    stepElapsedMs: 4200,
    micRms: 0,
    micPitchHz: null,
    prevSpinDeg: 20,
    prevSteadyHoldMs: 1000,
    dtMs: 16.67,
    reducedMotion: false,
  });
  assert.ok(guidedPinwheel.spinDeg > 20, 'Guided pinwheel should advance rotation at 60fps');
  assert.ok(guidedPinwheel.steadyHoldMs >= 1500);
  assert.ok(guidedPinwheel.activeRings >= 1 && guidedPinwheel.activeRings <= 4);

  const reducedGuided = computeMouthGymFrameState({
    stepId: 'pinwheel',
    mode: 'guided',
    stepElapsedMs: 4200,
    micRms: 0,
    micPitchHz: null,
    prevSpinDeg: 45,
    prevSteadyHoldMs: 1000,
    dtMs: 16.67,
    reducedMotion: true,
  });
  assert.equal(reducedGuided.spinDeg, 45, 'Reduced motion must suppress rapid pinwheel rotation');

  // 2. Live mic mode accumulates steadyHoldMs on oral breath RMS, lights nasal bell rings on steady hum, and maps MPM pitch to hill Y
  const micBreath = computeMouthGymFrameState({
    stepId: 'nasal_bell',
    mode: 'mic',
    stepElapsedMs: 2500,
    micRms: 0.065,
    micPitchHz: 245,
    prevSpinDeg: 0,
    prevSteadyHoldMs: 2950,
    dtMs: 80,
    reducedMotion: false,
  });
  assert.equal(micBreath.steadyHoldMs, 3000, '3-second oral breath hold caps cleanly at 3000ms');
  assert.ok(micBreath.activeRings >= 3, `Expected >= 3 golden resonance rings, got ${micBreath.activeRings}`);

  assert.ok(
    mapPitchHzToHillY(420, 68) < mapPitchHzToHillY(140, 68),
    'Higher voiced pitch must place Nón Lá glider higher on sunny hill (smaller SVG Y)',
  );
  assert.ok(
    mapPitchHzToHillY(550, 68) < mapPitchHzToHillY(480, 68),
    '560Hz ceiling maps 4-6yo high fundamental pitches (550 Hz vs 480 Hz) without clipping at 500 Hz',
  );
  const highChildHum = computeMouthGymFrameState({
    stepId: 'nasal_bell',
    mode: 'mic',
    stepElapsedMs: 2500,
    micRms: 0.065,
    micPitchHz: 530,
    prevSpinDeg: 0,
    prevSteadyHoldMs: 1200,
    dtMs: 40,
    reducedMotion: false,
  });
  assert.ok(
    highChildHum.activeRings >= 3,
    `4-6yo high nasal hum at 530 Hz must light resonance rings (<=560Hz), got ${highChildHum.activeRings}`,
  );
  assert.ok(sampleToneHillCurveY(0.35) < sampleToneHillCurveY(0), 'Sunny peak at thanh sắc rises above thanh ngang');
  assert.equal(sampleToneHillCurveY(0.35), 28);
  assert.equal(sampleToneHillCurveY(0.5), 58);
  assert.equal(sampleToneHillCurveY(0.68), 80);
  assert.equal(sampleToneHillCurveY(0.85), 40);
  assert.equal(sampleToneHillCurveY(1), 84);

  // 3. Render all 3 MouthGymWarmup scenes and verify zero %, zero emojis, zero forbidden terms, zero Web Speech API
  const childBadges = {
    pinwheel: 'Thổi hơi đều',
    nasal_bell: 'Rung cánh mũi',
    tone_hill: 'Lướt 6 thanh',
  } as const;
  for (const step of ['pinwheel', 'nasal_bell', 'tone_hill'] as const) {
    const html = renderToStaticMarkup(
      React.createElement(MouthGymWarmup, { initialStep: step, compact: true }),
    );
    assert.equal(html.includes('data-testid="mouth-gym.root"'), true);
    assert.equal(html.includes(`data-testid="mouth-gym.scene.${step}"`), true);
    assert.equal(html.includes('data-testid="mouth-gym.start-guided"'), true);
    assert.equal(html.includes('pop-btn pop-btn-primary mouth-gym-btn'), true);
    assert.equal(html.includes('data-testid="mouth-gym.start-mic"'), true);
    assert.equal(html.includes('Tập theo nhịp mẫu'), true);
    if (step === 'tone_hill') {
      assert.equal(html.includes('data-testid="mouth-gym.nga-sparkle"'), true);
    }
    const fontSizes = [...html.matchAll(/font-size="([0-9.]+)"/gi)].map(m => Number(m[1]));
    assert.ok(fontSizes.length > 0);
    for (const fsPx of fontSizes) {
      assert.ok(fsPx >= 13 && fsPx <= 14.5, `Expected MouthGym SVG text fontSize in 13..14.5, got ${fsPx}`);
    }
    const plain = stripHtmlTags(html);
    assert.equal(plain.includes('%'), false, `MouthGym step ${step} must contain 0 % symbols`);
    assert.equal(EMOJI_RX.test(plain), false, `MouthGym step ${step} must contain 0 raw emojis`);
    assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(plain), []);
    assert.deepEqual(scanTextForForbiddenUiTerms(plain), []);

    const sheetFriendlyHtml = renderToStaticMarkup(
      React.createElement(MouthGymWarmup, {
        initialStep: step,
        hideTitle: true,
        childFriendlyBadge: true,
      }),
    );
    assert.equal(sheetFriendlyHtml.includes('class="mouth-gym-title"'), false);
    assert.equal(sheetFriendlyHtml.includes(childBadges[step]), true);
  }

  const mouthGymSrc = fs.readFileSync(path.join(APP_DIR, '_ui/mouth-gym-warmup.tsx'), 'utf8');
  assert.equal(/SpeechRecognition|webkitSpeechRecognition|speechSynthesis/.test(mouthGymSrc), false);

  // 4. NonLaVoiceLab renders closed voice-lab.mouth-gym-drawer by default
  const labHtml = renderToStaticMarkup(React.createElement(NonLaVoiceLab, { autoProbe: false }));
  const drawerMatch = labHtml.match(
    /<details[^>]*data-testid="voice-lab\.mouth-gym-drawer"[^>]*>/,
  );
  assert.ok(drawerMatch, 'NonLaVoiceLab must render voice-lab.mouth-gym-drawer');
  assert.equal(/\bopen\b/.test(drawerMatch[0] ?? ''), false, 'Voice Lab Mouth Gym drawer must be closed by default');
  assert.equal(
    labHtml.includes('Khởi động môi lưỡi 30 giây (Chong chóng hơi miệng · Chuông mũi · Đồi sáu thanh)'),
    true,
  );

  // 5. ChildPracticeView renders inline mouth-gym-trigger without opening Sheet by default
  const sampleEx: ExerciseSnapshot = {
    id: '00000000-0000-4000-8000-000000000039',
    title: 'Nghe mẫu: nón lá',
    targetText: 'nón lá',
    acceptedAnswers: ['nón lá'],
    contentUnit: 'PHRASE',
    interactionMode: 'LISTEN_REPEAT',
    version: 1,
    maxAttempts: 5,
    modelAudio: '/audio/curated-vi/la.wav',
    promptImage: '/illustrations/items/chiec-la.svg',
  };
  const childHtml = renderToStaticMarkup(
    React.createElement(ChildPracticeView, {
      exercises: [sampleEx],
      exerciseId: sampleEx.id,
      exercise: sampleEx,
      stage: 'IDLE',
      seconds: 0,
      busy: false,
      consentActive: true,
      consentBusy: false,
      playingModelAudio: false,
      hasActiveSession: false,
      canRecover: false,
      sessionNotice: '',
      attempt: null,
      progress: null,
      onSelectExercise: () => {},
      onPlayModelPrompt: () => {},
      onToggleRecord: () => {},
      onRecover: () => {},
      onCloseSession: () => {},
    }),
  );
  assert.equal(childHtml.includes('data-testid="child.practice.mouth-gym-trigger"'), true);
  assert.equal(childHtml.includes('data-testid="child.practice.mouth-gym-sheet"'), false);
  const childPlain = stripHtmlTags(childHtml);
  assert.equal(childPlain.includes('%'), false);
  assert.equal(EMOJI_RX.test(childPlain), false);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(childPlain), []);

  // 6. childSafeExerciseLabel strips editorial prefixes & (đối chiếu ...) for non-PICTURE_NAMING
  assert.equal(
    childSafeExerciseLabel(
      {
        ...sampleEx,
        title: 'Cặp đối lập L/N: hạt nếp (đối chiếu hạt lếp)',
        interactionMode: 'LISTEN_REPEAT',
      },
      0,
    ),
    'hạt nếp',
  );
  assert.equal(
    childSafeExerciseLabel(
      {
        ...sampleEx,
        title: 'Gọi tên: quả na',
        interactionMode: 'PICTURE_NAMING',
      },
      0,
    ),
    'Đố tranh vui',
  );
});

test('V39-02: /library Dual-Dialect Audio Toggle renders Giọng Bắc / Giọng Nam when southernModelAudio is present and hides on unrevealed PICTURE_NAMING', () => {
  const dualDialectEx = Exercise.parse({
    id: '10000000-0000-4000-8000-000000000391',
    title: 'Nồi nước lèo',
    targetText: 'nồi nước lèo',
    acceptedAnswers: ['nồi nước lèo'],
    contentUnit: 'PHRASE',
    interactionMode: 'LISTEN_REPEAT',
    version: 1,
    maxAttempts: 3,
    modelAudio: '/audio/curated-vi/la.wav',
    southernModelAudio: '/audio/curated-vi/la-south.wav',
    promptImage: '/illustrations/items/chiec-la.svg',
  });
  const hiddenPicSouthEx = Exercise.parse({
    id: '10000000-0000-4000-8000-000000000392',
    title: 'Đố tranh: quả na',
    targetText: 'quả na',
    acceptedAnswers: ['quả na'],
    contentUnit: 'WORD',
    interactionMode: 'PICTURE_NAMING',
    version: 1,
    maxAttempts: 3,
    modelAudio: '/audio/curated-vi/na.wav',
    southernModelAudio: '/audio/curated-vi/na-south.wav',
    promptImage: '/illustrations/items/qua-tao.svg',
  });
  const northOnlyEx = Exercise.parse({
    id: '10000000-0000-4000-8000-000000000393',
    title: 'Ngôi sao sáng',
    targetText: 'ngôi sao',
    acceptedAnswers: ['ngôi sao'],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    version: 1,
    maxAttempts: 3,
    modelAudio: '/audio/curated-vi/ngoi-sao.wav',
    southernModelAudio: null,
    promptImage: '/illustrations/items/ngoi-sao.svg',
  });

  const libHtml = renderToStaticMarkup(
    React.createElement(VoiceLibraryShowcase, {
      initialExercises: [dualDialectEx, hiddenPicSouthEx, northOnlyEx],
      autoFetch: false,
    }),
  );

  assert.equal(libHtml.includes(`data-testid="library.play.${dualDialectEx.id}"`), true);
  assert.equal(libHtml.includes(`data-testid="library.play-south.${dualDialectEx.id}"`), true);
  assert.equal(libHtml.includes('Giọng Bắc'), true);
  assert.equal(libHtml.includes('Giọng Nam'), true);
  assert.equal(
    libHtml.includes(`data-testid="library.play-south.${hiddenPicSouthEx.id}"`),
    false,
    'Hidden PICTURE_NAMING card must not expose southernModelAudio playback before answer reveal',
  );
  assert.equal(
    libHtml.includes(`data-testid="library.play-south.${northOnlyEx.id}"`),
    false,
    'North-only card without southernModelAudio must omit play-south button',
  );

  const libPlain = stripHtmlTags(libHtml);
  assert.equal(libPlain.includes('%'), false);
  assert.equal(EMOJI_RX.test(libPlain), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(libPlain), []);
});

test('V39-03: StoryQuestStage (G3) renders interactive 2-branch story choices, matches live/final transcripts to outcomeText, and preserves locked data-testids', () => {
  const explicitBranchTarget: GameTargetItem = {
    exerciseId: '20000000-0000-4000-8000-000000000391',
    targetText: 'qua cầu lá sen',
    contentUnit: 'PHRASE',
    topic: 'thiên nhiên',
    modelAudio: '/audio/curated-vi/la.wav',
    promptImage: '/illustrations/items/chiec-la.svg',
    source: 'PLAN',
    curriculumStage: 'STAGE_5_DIALOGUE_STORY',
    storyBranches: [
      {
        id: 'lotus-bridge',
        label: 'Nhánh A · Cầu lá sen',
        targetText: 'qua cầu lá sen',
        promptImage: '/illustrations/items/chiec-la.svg',
        outcomeText: 'Chim Chích bước qua cầu lá sen thơm ngát hương mùa hạ!',
      },
      {
        id: 'bamboo-pier',
        label: 'Nhánh B · Bến tre xanh',
        targetText: 'ghé bến tre xanh',
        promptImage: '/illustrations/items/ngoi-sao.svg',
        outcomeText: 'Chim Chích ghé bến tre xanh nghe tiếng sáo diều vi vu!',
      },
    ],
  };

  const branches = resolveEffectiveStoryBranches(
    explicitBranchTarget,
    'STAGE_5_DIALOGUE_STORY',
    false,
  );
  assert.equal(branches.length, 2);
  assert.equal(
    resolveEffectiveStoryBranches(explicitBranchTarget, 'STAGE_5_DIALOGUE_STORY', true).length,
    0,
    'Pre-literate hidden text mode must suppress text story branch cards',
  );

  // Voice matching selects Branch B when child speaks "ghé bến tre xanh"
  const matchedB = matchSpokenStoryBranch(branches, 'ghé bến tre xanh', null);
  assert.equal(matchedB?.id, 'bamboo-pier');

  const g3Html = renderToStaticMarkup(
    React.createElement(StoryQuestStage, {
      apiUrl: 'http://localhost:4000/v1',
      currentTarget: explicitBranchTarget,
      phase: 'WAIT_SPEECH',
      hideChildTargetText: false,
      normalizedEnergy: 0.45,
      isSpeaking: true,
      paused: false,
      reducedMotion: true,
      bannerMessage: 'Con chọn một nhánh truyện để đọc cho Chim Chích nghe nhé!',
      voiceTurnResult: null,
      liveHeardText: 'ghé bến tre xanh',
      onReplayPrompt: () => {},
    }),
  );

  // Locked G3 data-testids remain 100% intact
  for (const lockedId of [
    'game-story-quest-stage',
    'g3-story-canvas',
    'g3-dialogue-bubble',
    'game-target-card',
    'game-target-text',
    'game-replay-audio-btn',
    'g3-branch-strip',
    'g3-branch-option-lotus-bridge',
    'g3-branch-option-bamboo-pier',
    'g3-branch-outcome',
  ]) {
    assert.equal(
      g3Html.includes(`data-testid="${lockedId}"`),
      true,
      `Expected G3 StoryQuestStage to render data-testid="${lockedId}"`,
    );
  }
  assert.match(
    g3Html,
    /aria-pressed="true"[^>]*data-testid="g3-branch-option-bamboo-pier"|data-testid="g3-branch-option-bamboo-pier"[^>]*aria-pressed="true"/,
  );
  assert.equal(
    g3Html.includes('Chim Chích ghé bến tre xanh nghe tiếng sáo diều vi vu!'),
    true,
  );
  assert.equal(
    g3Html.includes('Cùng cất lời'),
    false,
    'Unaligned G3 karaoke cards must omit repeated "Cùng cất lời" hints',
  );

  // Idle G3 with 2 branches and clinical articulatoryTip must never render clinical articulatoryTip on child card
  const idleBranchG3Html = renderToStaticMarkup(
    React.createElement(StoryQuestStage, {
      apiUrl: 'http://localhost:4000/v1',
      currentTarget: {
        ...explicitBranchTarget,
        articulatoryTip: 'Đầu lưỡi nâng chạm gờ lợi trên tạo âm tắc bên vòm miệng.',
      },
      phase: 'WAIT_SPEECH',
      hideChildTargetText: false,
      normalizedEnergy: 0,
      isSpeaking: false,
      paused: false,
      reducedMotion: true,
      bannerMessage: 'Con chọn nhánh truyện nhé!',
      voiceTurnResult: null,
      liveHeardText: '',
      onReplayPrompt: () => {},
    }),
  );
  assert.equal(idleBranchG3Html.includes('âm tắc bên vòm miệng'), false);
  assert.equal(
    idleBranchG3Html.includes(
      'Bé chạm chọn 1 nhánh truyện bên dưới hoặc đọc câu trên để mở cổng làng nhé!',
    ),
    true,
  );

  // Live streaming G3 without branch match shows friendly child streaming line
  const liveStreamNoBranchHtml = renderToStaticMarkup(
    React.createElement(StoryQuestStage, {
      apiUrl: 'http://localhost:4000/v1',
      currentTarget: {
        ...explicitBranchTarget,
        curriculumStage: 'STAGE_4_PHRASE_SENTENCE',
        storyBranches: undefined,
      },
      phase: 'WAIT_SPEECH',
      hideChildTargetText: false,
      normalizedEnergy: 0.4,
      isSpeaking: true,
      paused: false,
      reducedMotion: true,
      bannerMessage: 'Chim Chích đang nghe nè!',
      voiceTurnResult: null,
      liveHeardText: 'qua cầu',
      onReplayPrompt: () => {},
    }),
  );
  assert.equal(
    liveStreamNoBranchHtml.includes('Chim Chích đang lắng nghe bé kể từng chữ để mở cổng làng...'),
    true,
  );

  // G2 hidden-text 4-6yo target card fills blank gap + NonLaRunnerArcade starts with "Nón lá" vs "Lá non"
  const g2Machine = reduceGameTurn(
    createGameTurnMachine({
      gameType: 'G2',
      mode: 'VOICE_AI_LIVE',
      targets: Array.from({ length: 5 }, (_, idx) => ({
        exerciseId: `20000000-0000-4000-8000-00000000040${idx}`,
        targetText: 'cá vàng',
        contentUnit: 'PHRASE',
        topic: 'động vật',
        modelAudio: '/audio/curated-vi/la.wav',
        promptImage: '/illustrations/items/chiec-la.svg',
        source: 'PLAN',
      })),
      nowMs: 0,
    }),
    { type: 'PROMPT_AUDIO_ENDED', nowMs: 1000 },
  );
  const g2HiddenHtml = renderToStaticMarkup(
    React.createElement(SpeechGameStage, {
      activeGame: 'G2',
      machineState: g2Machine,
      reducedMotion: true,
      childAgeBand: '4-6',
      sessionSaved: false,
      undoRemainingMs: 0,
      detectorEvent: 'IDLE',
      currentDbLevel: -45,
      onTogglePause: () => {},
      onEarlyExit: () => {},
      onPlayAgain: () => {},
      onBackToHub: () => {},
      onAdultDecision: () => {},
      onUndo: () => {},
      onReplayPrompt: () => {},
    }),
  );
  assert.equal(g2HiddenHtml.includes('Nghe mẫu rồi ngân theo đường pha lê nhé!'), true);

  const runnerDefaultHtml = renderToStaticMarkup(
    React.createElement(NonLaRunnerArcade, {
      apiUrl: 'http://localhost:4000/v1',
      reducedMotion: true,
    }),
  );
  assert.equal(runnerDefaultHtml.includes('Nươn lướng'), false);
  assert.equal(
    runnerDefaultHtml.includes('Gần tới chướng ngại gió tự chậm lại chờ bé nói (L xanh · N cam)'),
    true,
  );
  assert.match(runnerDefaultHtml, /data-testid="nonla-runner\.jump-phrase"[\s\S]*?N<\/strong>ón[\s\S]*?l<\/strong>á/);
  assert.match(runnerDefaultHtml, /data-testid="nonla-runner\.duck-phrase"[\s\S]*?L<\/strong>ón[\s\S]*?l<\/strong>á/);

  const g3Plain = stripHtmlTags(g3Html);
  assert.equal(g3Plain.includes('%'), false);
  assert.equal(EMOJI_RX.test(g3Plain), false);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(g3Plain), []);
  assert.deepEqual(scanTextForForbiddenUiTerms(g3Plain), []);

  // Fallback 2-branch preview strip for STAGE_5_DIALOGUE_STORY items without explicit storyBranches
  const fallbackTarget: GameTargetItem = {
    exerciseId: '20000000-0000-4000-8000-000000000392',
    targetText: 'bố ơi nụ hoa nở rồi',
    minimalPairText: 'em nhỏ đội nón lá nhé',
    contentUnit: 'SENTENCE',
    topic: 'gia đình',
    modelAudio: '/audio/curated-vi/la.wav',
    promptImage: null,
    source: 'PLAN',
    curriculumStage: 'STAGE_5_DIALOGUE_STORY',
  };
  const fallbackBranches = resolveEffectiveStoryBranches(
    fallbackTarget,
    'STAGE_5_DIALOGUE_STORY',
    false,
  );
  assert.equal(fallbackBranches.length, 2);
  assert.equal(fallbackBranches[1]?.targetText, 'em nhỏ đội nón lá nhé');
});

test('V39-04: GuardianDashboard exposes 4-region dialect-mode-select, print-progress-btn, and clean zero-!important A4 @media print rules', () => {
  assert.deepEqual(
    GUARDIAN_DIALECT_MODE_OPTIONS.map(opt => opt.value),
    ['STANDARD_SCHOOL', 'NORTH_HOME', 'CENTRAL_HOME', 'SOUTH_HOME'],
  );

  const childId = '00000000-0000-4000-8000-000000000399';
  const report = ProgressReportResponse.parse({
    generatedAt: '2026-12-08T03:00:00.000Z',
    window: {
      from: '2026-11-24',
      to: '2026-12-08',
      startUtc: '2026-11-23T17:00:00.000Z',
      endUtc: '2026-12-07T16:59:59.000Z',
      timeZone: 'Asia/Ho_Chi_Minh',
      days: 14,
      cohort: 'sessions-started-in-window',
      dataEpoch: 1,
    },
    ruleVersion: 'progress-effective-v1',
    evaluationRuleVersion: 'transcript-exact-v1',
    calibrated: false,
    totals: {
      sessions: 4,
      observedAttempts: 7,
      eligibleObservations: 7,
      matchedObservations: 6,
      unresolvedReviews: 0,
      technicalExcluded: 0,
      otherExcluded: 0,
      validRecordingSeconds: 36,
    },
    metrics: {
      targetMatch: { numerator: 6, denominator: 7, value: 0.85 },
      firstAttemptMatch: { numerator: 5, denominator: 6, value: 0.83 },
      retryRate: { numerator: 1, denominator: 6, value: 0.17 },
      retryIncidence: { numerator: 1, denominator: 6, value: 0.17 },
      completedPracticedSessions: { numerator: 4, denominator: 4, value: 1 },
      sessionCompletion: { numerator: 4, denominator: 4, value: 1 },
    },
    adherence: { value: null, reason: 'NO_SCHEDULE_IMPLEMENTED' },
    targets: [],
    daily: [],
    history: [],
  });

  const gameSummary = GameSummaryResponse.parse({
    childId,
    dataEpoch: 1,
    windowDays: 7,
    totalSessions: 3,
    completedSessions: 3,
    totalDurationSec: 360,
    totalTargetsSeen: 10,
    totalTargetsCompleted: 8,
    totalStarsEarned: 10,
    byGame: {
      G1: { sessions: 1, targetsCompleted: 3, starsEarned: 4 },
      G2: { sessions: 1, targetsCompleted: 2, starsEarned: 3 },
      G3: { sessions: 1, targetsCompleted: 3, starsEarned: 3 },
    },
    byMode: {
      VOICE_AI_LIVE: { sessions: 3, aiExactCount: 7, aiCloseCount: 1, aiRetryCount: 0 },
      ADULT_CONFIRM: { sessions: 0, adultExactCount: 0, adultCloseCount: 0, adultRetryCount: 0 },
      SOLO_EFFORT: { sessions: 0, soloVoiceTriggers: 0 },
    },
    lnSummary: {
      sessionsWithLn: 3,
      targetHeardCount: 7,
      foilHeardCount: 2,
      unsureCount: 1,
      parentConfirmedCount: 0,
      directionLtoN: 1,
      directionNtoL: 1,
      listeningCorrect: 4,
      listeningTotal: 5,
      targetNCorrect: 3,
      targetNTotal: 4,
      targetLCorrect: 4,
      targetLTotal: 5,
      prevWindowTargetHeardCount: 3,
      prevWindowSessionsWithLn: 2,
      prevWindowTargetNCorrect: 1,
      prevWindowTargetNTotal: 3,
      prevWindowTargetLCorrect: 2,
      prevWindowTargetLTotal: 4,
    },
    disclaimer:
      'Số liệu đếm lượt chơi trò chơi bổ trợ tại nhà cùng người lớn đồng hành, không quy đổi điểm số.',
  });

  const guardianHtml = renderToStaticMarkup(
    React.createElement(GuardianDashboard, {
      apiUrl: 'http://localhost:4000/v1',
      token: 'tok-v39',
      person: { userId: '00000000-0000-4000-8000-000000000090', role: 'PARENT' },
      childrenList: [
        {
          id: childId,
          nickname: 'Bé Nam',
          ageBand: '4-6',
          consentActive: true,
          dataEpoch: 1,
          currentStage: 'STAGE_3_WORD_POSITION',
          focusPhonemePairs: ['l/n', 'tr/ch'],
          dialectMode: 'SOUTH_HOME',
        },
      ],
      childId,
      from: '',
      to: '',
      timeZone: 'Asia/Ho_Chi_Minh',
      busy: false,
      report,
      gameSummary,
      review: null,
      audioBlobUrl: '',
      audioLoading: false,
      assignments: [],
      specialistId: '',
      decision: 'NEEDS_REVIEW',
      reason: '',
      activeSection: 'overview',
      onSelectSection: () => {},
      onSelectChild: () => {},
      onChangeFrom: () => {},
      onChangeTo: () => {},
      onChangeTimeZone: () => {},
      onRefreshReport: () => {},
      onReloadProfiles: () => {},
      onChangeSpecialistId: () => {},
      onUpdateAssignment: () => {},
      onOpenReview: () => {},
      onPlayAttemptAudio: () => {},
      onChangeDecision: () => {},
      onChangeReason: () => {},
      onSaveReview: () => {},
    }),
  );

  assert.equal(guardianHtml.includes('data-testid="guardian.dialect-mode-select"'), true);
  assert.equal(guardianHtml.includes('Chuẩn chính tả trường học'), true);
  assert.equal(guardianHtml.includes('Đồng hành gia đình Miền Bắc'), true);
  assert.equal(guardianHtml.includes('Đồng hành gia đình Miền Trung'), true);
  assert.equal(guardianHtml.includes('Đồng hành gia đình Miền Nam'), true);
  assert.match(guardianHtml, /<option value="SOUTH_HOME" selected=""/);
  assert.equal(guardianHtml.includes('data-testid="guardian.print-progress-btn"'), true);
  assert.equal(guardianHtml.includes('In / Lưu PDF Tóm tắt tuần'), true);
  assert.equal(guardianHtml.includes('Tăng so với tuần trước (3 / 7 → 7 / 9)'), true);

  const guardianPlain = stripHtmlTags(guardianHtml);
  assert.equal(guardianPlain.includes('%'), false);
  assert.equal(EMOJI_RX.test(guardianPlain), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(guardianPlain), []);

  const adultCss = fs.readFileSync(path.join(APP_DIR, 'styles/adult.css'), 'utf8');
  assert.equal(adultCss.includes('@media print'), true);
  assert.equal(adultCss.includes('size: A4 portrait'), true);
  assert.equal(adultCss.includes('!important'), false);
});
