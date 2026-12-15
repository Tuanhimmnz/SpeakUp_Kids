import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  Exercise,
  createGameTurnMachine,
  reduceGameTurn,
  scanChildSurfaceTextForForbiddenTerms,
  scanGameUiText,
  scanTextForForbiddenUiTerms,
  type ExerciseSnapshot,
  type GameTargetItem,
  type GameVoiceTurnResponseType,
} from '@speakup/contracts';
import {
  HILL_Y_BOTTOM,
  HILL_Y_TOP,
  ROLLING_PITCH_WINDOW_FRAMES,
  RollingSpeakerPitchNormalizer,
  mapSemitonesToHillY,
} from '../app/_ui/mouth-gym-pitch';
import { MouthGymWarmup, computeMouthGymFrameState } from '../app/_ui/mouth-gym-warmup';
import {
  SagittalVocalTractCoach,
  VOCAL_TRACT_PRESETS,
  inferVocalTractMode,
} from '../app/_ui/sagittal-vocal-tract-coach';
import {
  collectHubUpcomingTargetAudioUrls,
  resolveHubPromptPlaybackRate,
} from '../app/components/speech-games/hub';
import {
  SpeechGameStage,
  buildChildThreePartRetryHints,
  resolveSpeechGameStageShortcut,
} from '../app/components/speech-games/stage';
import {
  StoryQuestStage,
  buildPeerDialogicExpansionPrompt,
  matchSpokenStoryBranch,
  normalizeStoryMatchText,
  type StoryBranchChoice,
} from '../app/components/speech-games/story-quest-stage';
import {
  LIBRARY_CONTRAST_PAIR_GAP_MS,
  LIBRARY_TOP_VISIBLE_PRELOAD_CARDS,
  collectLibraryTopVisiblePreloadUrls,
  playLibraryContrastPairSequence,
  resolveLibraryKeyboardAction,
  type LibraryContrastAudioLike,
} from '../app/library/library-minimal-pair-player';
import { VoiceLibraryShowcase } from '../app/library/page';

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

test('V25-B01: SagittalVocalTractCoach covers all 10/10 canonical phoneme groups (including K_VELAR_STOP & KW_LABIOVELAR for c/k/q) and scopes SVG gradient IDs via useId()', () => {
  assert.equal(Object.keys(VOCAL_TRACT_PRESETS).length, 19);

  // Group 6 (c / k / q) resolves dorsal-velar stop vs labiovelar rounded glide-stop instead of falling through to L_LATERAL
  assert.equal(inferVocalTractMode('con cá', 'c/k/q'), 'K_VELAR_STOP');
  assert.equal(inferVocalTractMode('kẹo kéo', 'c/k/q'), 'K_VELAR_STOP');
  assert.equal(inferVocalTractMode('quả cam', 'c/k/q'), 'KW_LABIOVELAR');
  assert.equal(inferVocalTractMode('hoa quỳnh', 'c/k/q'), 'KW_LABIOVELAR');
  assert.equal(inferVocalTractMode('con cá'), 'K_VELAR_STOP');
  assert.equal(inferVocalTractMode('quả cam'), 'KW_LABIOVELAR');

  // Render two SagittalVocalTractCoach instances simultaneously and verify 0 duplicate linearGradient IDs
  const dualHtml = renderToStaticMarkup(
    React.createElement(
      'div',
      null,
      React.createElement(SagittalVocalTractCoach, {
        targetText: 'con cá',
        contrastText: 'quả cam',
        phonologicalPair: 'c/k/q',
      }),
      React.createElement(SagittalVocalTractCoach, {
        targetText: 'quả cam',
        contrastText: 'con cá',
        phonologicalPair: 'c/k/q',
      }),
    ),
  );

  assert.equal(dualHtml.includes('data-active-mode="K_VELAR_STOP"'), true);
  assert.equal(dualHtml.includes('data-active-mode="KW_LABIOVELAR"'), true);
  assert.equal(dualHtml.includes('data-lips-rounded="true"'), true);
  assert.equal(dualHtml.includes('data-testid="sagittal.labiovelar-round"'), true);
  assert.equal(dualHtml.includes('Âm C/K (con cá)'), true);
  assert.equal(dualHtml.includes('Âm QU (quả cam)'), true);

  const gradIds = [...dualHtml.matchAll(/<linearGradient[^>]*\sid="([^"]+)"/g)].map(m => m[1]!);
  assert.equal(gradIds.length, 4, 'Expected 2 linearGradient defs per SagittalVocalTractCoach');
  assert.equal(
    new Set(gradIds).size,
    gradIds.length,
    `Expected all SVG gradient IDs to be unique across multiple instances, got: ${gradIds.join(', ')}`,
  );

  const plain = stripHtmlTags(dualHtml);
  assert.equal(plain.includes('%'), false);
  assert.equal(EMOJI_RX.test(dualHtml), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(plain), []);

  const modesLines = fs
    .readFileSync(path.join(APP_DIR, '_ui', 'sagittal-vocal-tract-modes.ts'), 'utf8')
    .split(/\r?\n/).length;
  const coachLines = fs
    .readFileSync(path.join(APP_DIR, '_ui', 'sagittal-vocal-tract-coach.tsx'), 'utf8')
    .split(/\r?\n/).length;
  assert.ok(modesLines < 240, `Expected sagittal-vocal-tract-modes.ts < 240 lines, got ${modesLines}`);
  assert.ok(coachLines < 340, `Expected sagittal-vocal-tract-coach.tsx < 340 lines, got ${coachLines}`);
});

test('V25-B02: RollingSpeakerPitchNormalizer centers both adult (~140 Hz) and preschool (~300 Hz) voices on MouthGym Tone Hill with [-8..+8 st] -> [16..96]', () => {
  assert.equal(ROLLING_PITCH_WINDOW_FRAMES, 12);
  assert.equal(mapSemitonesToHillY(8), HILL_Y_TOP);
  assert.equal(mapSemitonesToHillY(0), 56);
  assert.equal(mapSemitonesToHillY(-8), HILL_Y_BOTTOM);

  const adultNorm = new RollingSpeakerPitchNormalizer();
  const childNorm = new RollingSpeakerPitchNormalizer();

  for (let i = 0; i < 6; i += 1) {
    adultNorm.pushSample(140);
    childNorm.pushSample(300);
  }
  // Unvoiced / out-of-range frames must not corrupt the rolling median
  adultNorm.pushSample(null);
  adultNorm.pushSample(42);
  adultNorm.pushSample(720);
  assert.equal(adultNorm.getSampleCount(), 6);
  assert.equal(adultNorm.getMedianHz(), 140);
  assert.equal(childNorm.getMedianHz(), 300);

  // At each speaker's neutral median (0 st), both adult and child center at Y = 56
  const adultCenter = computeMouthGymFrameState({
    stepId: 'tone_hill',
    mode: 'mic',
    stepElapsedMs: 3000,
    micRms: 0.05,
    micPitchHz: 140,
    speakerMedianHz: adultNorm.getMedianHz(),
    prevSpinDeg: 0,
    prevSteadyHoldMs: 500,
    dtMs: 16,
  });
  const childCenter = computeMouthGymFrameState({
    stepId: 'tone_hill',
    mode: 'mic',
    stepElapsedMs: 3000,
    micRms: 0.05,
    micPitchHz: 300,
    speakerMedianHz: childNorm.getMedianHz(),
    prevSpinDeg: 0,
    prevSteadyHoldMs: 500,
    dtMs: 16,
  });
  assert.equal(adultCenter.gliderY, 56);
  assert.equal(childCenter.gliderY, 56);

  // +8 st rises to top (16), -8 st dips to bottom (96) for both speakers
  assert.equal(
    computeMouthGymFrameState({
      stepId: 'tone_hill',
      mode: 'mic',
      stepElapsedMs: 3500,
      micRms: 0.05,
      micPitchHz: 140 * Math.pow(2, 8 / 12),
      speakerMedianHz: 140,
      prevSpinDeg: 0,
      prevSteadyHoldMs: 500,
      dtMs: 16,
    }).gliderY,
    16,
  );
  assert.equal(
    computeMouthGymFrameState({
      stepId: 'tone_hill',
      mode: 'mic',
      stepElapsedMs: 3500,
      micRms: 0.05,
      micPitchHz: 300 * Math.pow(2, -8 / 12),
      speakerMedianHz: 300,
      prevSpinDeg: 0,
      prevSteadyHoldMs: 500,
      dtMs: 16,
    }).gliderY,
    96,
  );

  // FIFO cap at 12 frames shifts median cleanly when voice register changes
  const sliding = new RollingSpeakerPitchNormalizer(12);
  for (let i = 0; i < 12; i += 1) sliding.pushSample(150);
  assert.equal(sliding.getSampleCount(), 12);
  for (let i = 0; i < 12; i += 1) sliding.pushSample(280);
  assert.equal(sliding.getSampleCount(), 12);
  assert.equal(sliding.getMedianHz(), 280);

  // Dual MouthGymWarmup render has unique SVG gradient IDs and meets strict line caps
  const dualMgHtml = renderToStaticMarkup(
    React.createElement(
      'div',
      null,
      React.createElement(MouthGymWarmup, { initialStep: 'tone_hill', compact: true }),
      React.createElement(MouthGymWarmup, { initialStep: 'pinwheel', compact: true }),
    ),
  );
  const mgGradIds = [...dualMgHtml.matchAll(/<linearGradient[^>]*\sid="([^"]+)"/g)].map(
    m => m[1]!,
  );
  assert.equal(mgGradIds.length, 2);
  assert.equal(new Set(mgGradIds).size, 2);

  const pitchLines = fs
    .readFileSync(path.join(APP_DIR, '_ui', 'mouth-gym-pitch.ts'), 'utf8')
    .split(/\r?\n/).length;
  const warmupLines = fs
    .readFileSync(path.join(APP_DIR, '_ui', 'mouth-gym-warmup.tsx'), 'utf8')
    .split(/\r?\n/).length;
  assert.ok(pitchLines < 120, `Expected mouth-gym-pitch.ts < 120 lines, got ${pitchLines}`);
  assert.ok(warmupLines < 350, `Expected mouth-gym-warmup.tsx < 350 lines, got ${warmupLines}`);
});

test('V25-B03: G1..G3 Speech Games 4-6yo 0.90x tempo + preload, VOICE_AI_LIVE slowModelButton gating, R/S/P/Space/1/2 shortcuts, school-orthography retry hints, and G3 PEER + canonical orthography', () => {
  // 1. 0.90x prompt tempo for 4-6yo & next-target audio preload URLs
  assert.equal(
    resolveHubPromptPlaybackRate({
      learnerProfile: 'ETHNIC_MINORITY',
      childAgeBand: '4-6',
      mode: 'VOICE_AI_LIVE',
      currentTargetIndex: 0,
    }),
    0.8,
  );
  assert.equal(
    resolveHubPromptPlaybackRate({
      learnerProfile: 'NORTH_STANDARD',
      childAgeBand: '4-6',
      mode: 'VOICE_AI_LIVE',
      currentTargetIndex: 0,
    }),
    0.9,
  );
  assert.equal(
    resolveHubPromptPlaybackRate({
      learnerProfile: 'NORTH_STANDARD',
      childAgeBand: '7-8',
      mode: 'VOICE_AI_LIVE',
      currentTargetIndex: 0,
    }),
    1.0,
  );

  const targets: GameTargetItem[] = Array.from({ length: 5 }, (_, idx) => ({
    exerciseId: `50000000-0000-4000-8000-00000000025${idx}`,
    targetText: `nón lá ${idx}`,
    contentUnit: 'PHRASE',
    topic: 'làng quê',
    modelAudio: `/audio/v25/target-${idx}.wav`,
    minimalPairAudio: `/audio/v25/foil-${idx}.wav`,
    promptImage: '/illustrations/items/chiec-la.svg',
    source: 'PLAN',
  }));
  assert.deepEqual(collectHubUpcomingTargetAudioUrls('http://127.0.0.1:4000/v1', targets, 1), [
    '/audio/v25/target-1.wav',
    '/audio/v25/foil-1.wav',
    '/audio/v25/target-2.wav',
    '/audio/v25/foil-2.wav',
  ]);

  // 2. VOICE_AI_LIVE slowModelButton visible in WAIT_SPEECH && !voiceAnalyzing, suppressed while LISTEN_PROMPT or analyzing
  const listenPromptMachine = createGameTurnMachine({
    gameType: 'G2',
    mode: 'VOICE_AI_LIVE',
    targets,
    nowMs: 0,
  });
  const waitSpeechMachine = reduceGameTurn(listenPromptMachine, {
    type: 'PROMPT_AUDIO_ENDED',
    nowMs: 1000,
  });

  const listenHtml = renderToStaticMarkup(
    React.createElement(SpeechGameStage, {
      activeGame: 'G2',
      machineState: listenPromptMachine,
      reducedMotion: true,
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
  assert.equal(listenHtml.includes('data-testid="sg-slow-model-btn"'), false);

  const analyzingHtml = renderToStaticMarkup(
    React.createElement(SpeechGameStage, {
      activeGame: 'G2',
      machineState: waitSpeechMachine,
      reducedMotion: true,
      voiceAnalyzing: true,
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
  assert.equal(analyzingHtml.includes('data-testid="sg-slow-model-btn"'), false);

  const readyWaitHtml = renderToStaticMarkup(
    React.createElement(SpeechGameStage, {
      activeGame: 'G2',
      machineState: waitSpeechMachine,
      reducedMotion: true,
      voiceAnalyzing: false,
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
  assert.equal(readyWaitHtml.includes('data-testid="sg-slow-model-btn"'), true);

  // 3. Keyboard shortcuts R, S, P, Space, 1/2 outside inputs
  const baseShortcutCtx = {
    activeGame: 'G3' as const,
    mode: 'VOICE_AI_LIVE' as const,
    phase: 'WAIT_SPEECH' as const,
    voiceAnalyzing: false,
    slowModelPlaying: false,
  };
  assert.equal(resolveSpeechGameStageShortcut({ ...baseShortcutCtx, key: 'r' }), 'REPLAY_MODEL');
  assert.equal(resolveSpeechGameStageShortcut({ ...baseShortcutCtx, key: 'S' }), 'REPLAY_SLOW');
  assert.equal(resolveSpeechGameStageShortcut({ ...baseShortcutCtx, key: 'p' }), 'TOGGLE_PAUSE');
  assert.equal(
    resolveSpeechGameStageShortcut({ ...baseShortcutCtx, key: ' ', code: 'Space' }),
    'FINISH_VOICE_TURN',
  );
  assert.equal(
    resolveSpeechGameStageShortcut({ ...baseShortcutCtx, key: '1' }),
    'SELECT_STORY_BRANCH_1',
  );
  assert.equal(
    resolveSpeechGameStageShortcut({ ...baseShortcutCtx, key: '2' }),
    'SELECT_STORY_BRANCH_2',
  );
  assert.equal(
    resolveSpeechGameStageShortcut({
      ...baseShortcutCtx,
      key: 'r',
      target: { tagName: 'INPUT' } as unknown as EventTarget,
    }),
    null,
  );
  assert.equal(
    resolveSpeechGameStageShortcut({
      ...baseShortcutCtx,
      key: ' ',
      code: 'Space',
      target: { tagName: 'BUTTON' } as unknown as EventTarget,
    }),
    null,
  );

  // 4. buildChildThreePartRetryHints maps raw G2P tokens via formatVietnameseG2pUnitDisplay
  const rawG2pTurnResponse: GameVoiceTurnResponseType = {
    outcome: 'EFFORT_RETRY',
    rawTranscript: 'tau cái',
    sanitizedTranscript: 'tau cái',
    matchedSyllableCount: 1,
    closeSyllableCount: 0,
    totalSyllableCount: 2,
    starsDelta: 0,
    pointsOutOf10: 6,
    detectedConfusionPair: null,
    focusVerdict: 'UNSURE',
    evidence: 'ASR_CONTRAST',
    errorDirection: null,
    childPrompt: 'Mình nghe chậm rồi đọc lại nhé!',
    foilText: null,
    contrastMargin: null,
    targetLogProb: null,
    foilLogProb: null,
    requiresAdultConfirm: false,
    articulatoryTip: 'Rung nhẹ âm đ và giữ vần au.',
    mouthAsset4d: '/assets/4d/mouth-l-alveolar-4d.png',
    syllables: [],
    pronunciationScore: {
      overallVerdict: 'CONFUSED',
      matchedTarget: 'đau cái',
      coachingHint: 'Rõ âm đ và vần au.',
      modelId: 'wav2vec2-vi-north-pron-v2',
      calibrated: true,
      latencyMs: 120,
      syllables: [
        {
          text: 'đau',
          verdict: 'CONFUSED',
          hint: 'Chỉnh âm đ và vần au.',
          initial: { expected: 'd_', heard: 't', gop: -1.4, margin: -0.4, ok: false },
          rime: { expected: 'ăw', heard: 'aw', gop: -1.3, margin: -0.3, ok: false },
          tone: { expected: 'hỏi', heard: 'ngã', gop: -1.2, margin: -0.2, ok: false },
        },
      ],
    },
    latencyMs: 145,
    modelName: 'wav2vec2-vi-north-pron-v2',
  };
  const schoolHints = buildChildThreePartRetryHints(rawG2pTurnResponse);
  assert.equal(schoolHints.initialCue, 'Chỉnh nhẹ âm đ');
  assert.equal(schoolHints.rimeCue, 'Giữ trọn vần au');
  assert.equal(schoolHints.toneCue, 'Lượn mềm thanh hỏi');
  assert.equal(schoolHints.initialCue.includes('d_'), false);
  assert.equal(schoolHints.rimeCue.includes('ăw'), false);

  // 5. StoryQuestStage canonical orthography matching (òa/oà, khỏe/khoẻ) & Whitehurst PEER expansion prompt
  assert.equal(
    normalizeStoryMatchText('bé khoẻ ngoan hoà ca'),
    normalizeStoryMatchText('bé khỏe ngoan hòa ca'),
  );
  const orthBranches: readonly StoryBranchChoice[] = [
    {
      id: 'branch-hoa',
      label: 'Nhánh A · Đầm sen',
      targetText: 'gió hòa ca bên đầm sen',
      outcomeText: 'Chim Chích bay cùng làn gió mát!',
    },
    {
      id: 'branch-khoe',
      label: 'Nhánh B · Vườn hoa',
      targetText: 'bé khỏe ngoan vào vườn hoa',
      outcomeText: 'Chim Chích hót vang trong vườn hoa!',
    },
  ];
  assert.equal(
    matchSpokenStoryBranch(orthBranches, 'bé khoẻ ngoan vào vườn hoa', null)?.id,
    'branch-khoe',
  );
  assert.equal(
    matchSpokenStoryBranch(orthBranches, null, 'gió hoà ca bên đầm sen')?.id,
    'branch-hoa',
  );

  const peerTarget: GameTargetItem = {
    exerciseId: '50000000-0000-4000-8000-000000000299',
    targetText: 'bé khỏe ngoan vào vườn hoa',
    contentUnit: 'SENTENCE',
    topic: 'thiên nhiên',
    dialoguePrompt: 'Chim Chích đố con hôm nay khu vườn có gì vui nào?',
    modelAudio: '/audio/curated-vi/la.wav',
    promptImage: '/illustrations/items/chiec-la.svg',
    source: 'PLAN',
    curriculumStage: 'STAGE_5_DIALOGUE_STORY',
  };
  const peerPrompt = buildPeerDialogicExpansionPrompt(peerTarget);
  assert.ok(peerPrompt && peerPrompt.includes('Gợi ý mở rộng chuyện kể:'));

  const g3PeerHtml = renderToStaticMarkup(
    React.createElement(StoryQuestStage, {
      apiUrl: 'http://127.0.0.1:4000/v1',
      currentTarget: peerTarget,
      phase: 'WAIT_SPEECH',
      hideChildTargetText: false,
      normalizedEnergy: 0.2,
      isSpeaking: false,
      paused: false,
      reducedMotion: true,
      bannerMessage: 'Cùng kể chuyện với Chim Chích nhé!',
      voiceTurnResult: null,
      onReplayPrompt: () => {},
    }),
  );
  const g3PeerPlain = stripHtmlTags(g3PeerHtml);
  assert.equal(g3PeerHtml.includes('data-testid="g3-peer-expansion-prompt"'), true);
  assert.equal(g3PeerPlain.includes('%'), false);
  assert.equal(EMOJI_RX.test(g3PeerHtml), false);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(g3PeerPlain), []);
  assert.equal(scanGameUiText(g3PeerPlain).safe, true);

  const shortcutFileLines = fs
    .readFileSync(
      path.join(APP_DIR, 'components', 'speech-games', 'stage-shortcuts-and-hints.ts'),
      'utf8',
    )
    .split(/\r?\n/).length;
  assert.ok(
    shortcutFileLines < 180,
    `Expected stage-shortcuts-and-hints.ts < 180 lines, got ${shortcutFileLines}`,
  );
});

test('V25-B04: /library 1-tap Nghe đối âm (Mẫu ↔ Đối 320ms gap, abort-safe), top-6 visible preload, and / + Space + Escape keyboard shortcuts', async () => {
  assert.equal(LIBRARY_CONTRAST_PAIR_GAP_MS, 320);
  assert.equal(LIBRARY_TOP_VISIBLE_PRELOAD_CARDS, 6);

  // 1. Verify playLibraryContrastPairSequence 320ms sequence + abort-safe stop()
  const played: Array<{ src: string; rate: number; paused: boolean }> = [];
  const players: Array<LibraryContrastAudioLike & { finish: () => void }> = [];
  const stateLog: boolean[] = [];

  const createFakeAudio = (): LibraryContrastAudioLike => {
    const rec = { src: '', rate: 1, paused: false };
    const p: LibraryContrastAudioLike & { finish: () => void } = {
      src: '',
      playbackRate: 1,
      defaultPlaybackRate: 1,
      onended: null,
      onerror: null,
      play: async () => {
        rec.src = p.src;
        rec.rate = p.playbackRate;
        played.push(rec);
      },
      pause: () => {
        rec.paused = true;
      },
      finish: () => {
        const cb = p.onended as (() => void) | null;
        cb?.();
      },
    };
    players.push(p);
    return p;
  };

  playLibraryContrastPairSequence({
    modelAudioHref: '/audio/ln-v1/ln-mp-n-no-lo.wav',
    foilAudioHref: '/audio/ln-v1/ln-mp-l-no-lo.wav',
    playbackRate: 0.8,
    gapMs: 20,
    createAudio: createFakeAudio,
    onStateChange: st => stateLog.push(st),
  });
  await new Promise(r => setTimeout(r, 5));
  assert.equal(played.length, 1);
  assert.equal(played[0]?.src, '/audio/ln-v1/ln-mp-n-no-lo.wav');
  assert.equal(played[0]?.rate, 0.8);
  players[0]?.finish();
  assert.equal(played.length, 1, 'Foil clip must wait for inter-clip gap');

  await new Promise(r => setTimeout(r, 35));
  assert.equal(played.length, 2);
  assert.equal(played[1]?.src, '/audio/ln-v1/ln-mp-l-no-lo.wav');
  assert.equal(played[1]?.rate, 0.8);
  players[1]?.finish();
  assert.deepEqual(stateLog, [true, false]);

  // Verify abort during 320ms gap cancels second clip immediately
  played.length = 0;
  players.length = 0;
  const abortHandle = playLibraryContrastPairSequence({
    modelAudioHref: '/audio/ln-v1/ln-mp-n-na-la.wav',
    foilAudioHref: '/audio/ln-v1/ln-mp-l-na-la.wav',
    playbackRate: 1.0,
    gapMs: 30,
    createAudio: createFakeAudio,
  });
  await new Promise(r => setTimeout(r, 5));
  players[0]?.finish();
  abortHandle.stop();
  await new Promise(r => setTimeout(r, 45));
  assert.equal(played.length, 1, 'Aborted contrast sequence must never play foil clip');

  // 2. Verify top-6 visible card preload skips hidden PICTURE_NAMING and caps at top 6 cards
  const nineVisible = Array.from({ length: 9 }, (_, i) => ({
    modelAudio: `/audio/lib/m-${i}.wav`,
    minimalPairAudio: i % 2 === 0 ? `/audio/lib/f-${i}.wav` : null,
    southernModelAudio: i === 0 ? '/audio/lib/s-0.wav' : null,
    interactionMode: i === 1 ? 'PICTURE_NAMING' : 'LISTEN_REPEAT',
  }));
  const preloadedHidden = collectLibraryTopVisiblePreloadUrls({
    apiUrl: 'http://127.0.0.1:4000/v1',
    visibleExercises: nineVisible,
    revealPictureAnswers: false,
  });
  assert.equal(preloadedHidden.includes('/audio/lib/m-0.wav'), true);
  assert.equal(preloadedHidden.includes('/audio/lib/f-0.wav'), true);
  assert.equal(preloadedHidden.includes('/audio/lib/s-0.wav'), true);
  assert.equal(preloadedHidden.includes('/audio/lib/m-1.wav'), false, 'Hidden PICTURE_NAMING skipped');
  assert.equal(preloadedHidden.includes('/audio/lib/m-5.wav'), true, '6th card included');
  assert.equal(preloadedHidden.includes('/audio/lib/m-6.wav'), false, '7th+ cards excluded from top-6 preload');

  // 3. Verify / + Space + Escape keyboard shortcut classification
  assert.equal(resolveLibraryKeyboardAction({ key: '/' }), 'FOCUS_SEARCH');
  assert.equal(resolveLibraryKeyboardAction({ key: ' ', code: 'Space' }), 'TOGGLE_DOCK_PLAY');
  assert.equal(resolveLibraryKeyboardAction({ key: 'Escape' }), 'STOP_AUDIO');
  assert.equal(
    resolveLibraryKeyboardAction({
      key: '/',
      target: { tagName: 'INPUT' } as unknown as EventTarget,
    }),
    null,
  );
  assert.equal(
    resolveLibraryKeyboardAction({
      key: ' ',
      code: 'Space',
      target: { tagName: 'INPUT' } as unknown as EventTarget,
    }),
    null,
  );
  assert.equal(
    resolveLibraryKeyboardAction({
      key: ' ',
      code: 'Space',
      target: { tagName: 'BUTTON' } as unknown as EventTarget,
    }),
    null,
  );

  // 4. Verify SSR VoiceLibraryShowcase renders 1-tap "Nghe đối âm" (library.play-contrast-pair) cleanly
  const sampleExercises: ExerciseSnapshot[] = [
    Exercise.parse({
      id: '00000000-0000-4000-8000-000000002501',
      title: 'No — Lo',
      targetText: 'no',
      minimalPairText: 'lo',
      minimalPairAudio: '/audio/ln-v1/ln-mp-l-no-lo.wav',
      phonologicalPair: 'l/n',
      acceptedAnswers: ['no'],
      contentUnit: 'WORD',
      interactionMode: 'LISTEN_REPEAT',
      version: 1,
      maxAttempts: 5,
      modelAudio: '/audio/ln-v1/ln-mp-n-no-lo.wav',
      promptImage: '/illustrations/ln-v1/ln-bung-no.svg',
    }),
    Exercise.parse({
      id: '00000000-0000-4000-8000-000000002502',
      title: 'Nửa — Lửa',
      targetText: 'nửa',
      minimalPairText: 'lửa',
      minimalPairAudio: '/audio/ln-v1/ln-mp-l-nua-lua.wav',
      phonologicalPair: 'l/n',
      acceptedAnswers: ['nửa'],
      contentUnit: 'WORD',
      interactionMode: 'LISTEN_REPEAT',
      version: 1,
      maxAttempts: 5,
      modelAudio: '/audio/ln-v1/ln-mp-n-nua-lua.wav',
      promptImage: '/illustrations/ln-v1/ln-ngon-lua.svg',
    }),
  ];

  const libHtml = renderToStaticMarkup(
    React.createElement(VoiceLibraryShowcase, {
      initialExercises: sampleExercises,
      autoFetch: false,
    }),
  );
  const libPlain = stripHtmlTags(libHtml);
  assert.equal(
    (libHtml.match(/data-testid="library\.play-contrast-pair"/g) ?? []).length,
    1,
    'First visible minimal-pair card exposes exact single data-testid="library.play-contrast-pair"',
  );
  assert.equal(
    (libHtml.match(/data-testid="library\.play-contrast-pair(?:\.[^"]+)?"/g) ?? []).length,
    2,
    'Every visible minimal-pair card renders a 1-tap Nghe đối âm button',
  );
  assert.equal(libPlain.includes('Nghe đối âm'), true);
  assert.equal(libHtml.includes('data-testid="library.now-playing.dock"'), false);
  assert.equal(libPlain.includes('%'), false);
  assert.equal(EMOJI_RX.test(libHtml), false);

  const playerFileLines = fs
    .readFileSync(path.join(APP_DIR, 'library', 'library-minimal-pair-player.ts'), 'utf8')
    .split(/\r?\n/).length;
  assert.ok(
    playerFileLines < 130,
    `Expected library-minimal-pair-player.ts < 130 lines, got ${playerFileLines}`,
  );
});
