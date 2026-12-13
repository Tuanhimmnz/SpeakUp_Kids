import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  createGameTurnMachine,
  reduceGameTurn,
  scanChildSurfaceTextForForbiddenTerms,
  scanGameUiText,
  type GameContentItemType,
  type GameTurnState,
  type GameVoiceTurnResponseType,
} from '@speakup/contracts';
import { SpeechGamesHub } from '../app/components/speech-games/hub';
import {
  LN_LISTENING_BADGE_THRESHOLD,
  LN_LISTENING_TOTAL_TRIALS,
  LnListeningRound,
  buildLnListeningTrials,
  scoreLnListeningTap,
} from '../app/components/speech-games/ln-listening-round';
import { computeShipVerdictTrajectory } from '../app/components/speech-games/sky-nonla-canvas';
import { SpeechGameStage } from '../app/components/speech-games/stage';

const targets = Array.from({ length: 5 }, (_, index) => ({
  exerciseId: '00000000-0000-4000-8000-' + String(index + 1).padStart(12, '0'),
  targetText: index === 0 ? 'lá non' : 'nửa quả cam',
  contentUnit: 'PHRASE' as const,
  topic: 'thiên nhiên',
  modelAudio: '/audio/fixture.wav',
  promptImage: '/cat.svg',
  minimalPairText: index === 0 ? 'ná lon' : 'lửa quả cam',
  minimalPairAudio: '/audio/curated-vi/la.wav',
  minimalPairImage: '/illustrations/items/bong-hoa.svg',
  isTrueMinimalPair: true,
  source: 'PLAN' as const,
  modelAudioDurationMs: 1000,
}));

function stripHtmlTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripClosedDetailsBlocks(html: string): string {
  return html.replace(/<details(?![^>]*\bopen\b)[^>]*>[\s\S]*?<\/details>/gi, ' ');
}

function initialState(
  mode: 'ADULT_CONFIRM' | 'SOLO_EFFORT' | 'VOICE_AI_LIVE' = 'ADULT_CONFIRM'
) {
  return createGameTurnMachine({ gameType: 'G1', mode, targets, nowMs: 0 });
}

function renderStage(state: GameTurnState, childAgeBand = '7-8', detectorEvent = 'IDLE') {
  return renderToStaticMarkup(
    React.createElement(SpeechGameStage, {
      activeGame: state.gameType,
      machineState: state,
      childAgeBand,
      reducedMotion: true,
      sessionSaved: false,
      undoRemainingMs: 3000,
      detectorEvent,
      currentDbLevel: -20,
      onTogglePause: () => {},
      onEarlyExit: () => {},
      onPlayAgain: () => {},
      onBackToHub: () => {},
      onAdultDecision: () => {},
      onUndo: () => {},
      onReplayPrompt: () => {},
    })
  );
}

test('G1 has a flight scene with one target and keeps adult confirmation as its rule', () => {
  const state = initialState();
  const html = renderStage(state);
  assert.ok(html.includes('data-testid="game-flight-scene"'));
  assert.ok(html.includes('Bay cùng Chích'));
  assert.ok(html.includes('Bắn Sao Băng'));
  assert.equal((html.match(/data-testid="game-target-card"/g) ?? []).length, 1);
  assert.ok(html.includes('data-testid="adult-confirm-dock"'));
  assert.equal(state.starsEarned, 0);
  assert.equal(state.currentTargetIndex, 0);
  assert.ok(html.includes('data-flight-effect="NONE"'));
  assert.ok(html.includes('data-reduced-motion="reduce"'));
});

function ready(state = initialState(), nowMs = 1000) {
  return reduceGameTurn(state, { type: 'PROMPT_AUDIO_ENDED', nowMs });
}

function decide(state: GameTurnState, decision: 'EXACT' | 'CLOSE' | 'RETRY', nowMs = 2000) {
  return reduceGameTurn(state, {
    type: 'ADULT_CONFIRM_HOLD',
    decision,
    holdDurationMs: 650,
    nowMs,
  });
}

test('flight rewards come only from the turn machine and undo removes the earned star', () => {
  const confirmed = decide(ready(), 'EXACT');
  const html = renderStage(confirmed);
  assert.ok(html.includes('data-flight-effect="ACTION_MAIN"'));
  assert.equal((html.match(/data-earned="true"/g) ?? []).length, 1);
  const duplicate = decide(confirmed, 'EXACT', 2050);
  assert.equal(duplicate.starsEarned, 1);
  const undone = reduceGameTurn(duplicate, { type: 'UNDO_ADULT_DECISION', nowMs: 2500 });
  assert.ok(renderStage(undone).includes('data-flight-effect="NONE"'));
  assert.equal((renderStage(undone).match(/data-earned="true"/g) ?? []).length, 0);
  assert.ok(renderStage(undone).includes('lá non'));
});

test('encouragement stays on the same target and max tries rewards effort, not accuracy', () => {
  const close = decide(ready(), 'CLOSE');
  assert.ok(renderStage(close).includes('data-flight-effect="ACTION_ENCOURAGE"'));
  assert.equal((renderStage(close).match(/data-earned="true"/g) ?? []).length, 0);
  assert.equal(close.currentTargetIndex, 0);
  const retry = decide(ready(close, 3000), 'RETRY', 4000);
  const exhausted = decide(ready(retry, 5000), 'RETRY', 6000);
  assert.ok(renderStage(exhausted).includes('data-flight-effect="ACTION_MAX_TRIES_STAR"'));
  assert.equal((renderStage(exhausted).match(/data-earned="true"/g) ?? []).length, 1);
});

test('audio failure skips neutrally without a flight reward or an effort-star claim', () => {
  const retry = reduceGameTurn(initialState(), { type: 'PROMPT_AUDIO_ERROR', nowMs: 1000 });
  const skipped = reduceGameTurn(retry, { type: 'PROMPT_AUDIO_ERROR', nowMs: 2000 });
  const html = renderStage(skipped);
  assert.equal(skipped.techIssueCount, 1);
  assert.equal(skipped.starsEarned, 0);
  assert.ok(html.includes('data-flight-effect="NONE"'));
  assert.equal((html.match(/data-earned="true"/g) ?? []).length, 0);
  assert.ok(!html.includes('Ngôi sao nỗ lực!'));
});

test('solo flight status distinguishes calibration, speaker cooldown, activity and pause', () => {
  const state = ready(initialState('SOLO_EFFORT'));
  assert.ok(renderStage(state, '7-8', 'CALIBRATING').includes('Chích đang nghe âm nền'));
  assert.ok(renderStage(state, '7-8', 'MUTED').includes('Chờ tiếng mẫu lắng xuống nhé'));
  assert.ok(renderStage(state, '7-8', 'SPEAKING').includes('Chích nghe thấy âm thanh rồi!'));
  assert.equal(state.starsEarned, 0);
  const paused = reduceGameTurn(state, { type: 'PAUSE', nowMs: 1600 });
  const html = renderStage(paused, '7-8', 'SPEAKING');
  assert.ok(html.includes('Chích nghỉ một chút'));
  assert.ok(html.includes('Micro đã tạm dừng.'));
  assert.ok(!html.includes('Chích nghe thấy âm thanh rồi!'));
  const replayTag = html.match(/<button[^>]*data-testid="game-replay-audio-btn"[^>]*>/)?.[0];
  assert.ok(replayTag?.includes('disabled'));
});

test('G1 keeps the picture-first child surface and the adult-only target cue', () => {
  const html = renderStage(ready(), '4-6');
  const scene = html.slice(html.indexOf('<section class="sg-flight"'), html.indexOf('</section>'));
  assert.ok(!scene.includes('lá non'));
  assert.ok(!scene.includes('data-testid="game-target-text"'));
  assert.ok(scene.includes('alt=""'));
  assert.ok(html.includes('Từ mục tiêu: “lá non”'));
});

test('ending a session does not replay an old flight reward and G2 keeps its rain scene', () => {
  const confirmed = decide(ready(), 'EXACT');
  const exited = reduceGameTurn(confirmed, { type: 'EARLY_EXIT', nowMs: 2500 });
  const html = renderStage(exited);
  assert.ok(html.includes('data-flight-effect="NONE"'));
  assert.ok(html.includes('data-testid="game-session-complete"'));
  assert.ok(!html.includes('data-testid="game-target-card"'));
  assert.equal((html.match(/data-earned="true"/g) ?? []).length, 1);
  const rain = createGameTurnMachine({ gameType: 'G2', mode: 'ADULT_CONFIRM', targets, nowMs: 0 });
  const rainHtml = renderStage(rain);
  assert.ok(rainHtml.includes('sg-candy-sky-backdrop'));
  assert.ok(!rainHtml.includes('game-flight-scene'));
  assert.equal((rainHtml.match(/data-testid="game-target-card"/g) ?? []).length, 1);
});

test('L0 LnListeningRound keeps microphone strictly OFF (0 getUserMedia calls), builds 10 deterministic N/L trials, and scores without judgmental words', () => {
  const prevNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let getUserMediaCalls = 0;

  try {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      writable: true,
      value: {
        mediaDevices: {
          getUserMedia: async () => {
            getUserMediaCalls += 1;
            throw new Error('L0_MUST_NEVER_CALL_GET_USER_MEDIA');
          },
        },
      },
    });

    const l0Deck: GameContentItemType[] = [
      {
        exerciseId: '00000000-0000-4000-8000-000000000101',
        targetText: 'quả na',
        contentUnit: 'WORD',
        topic: 'trái cây',
        modelAudio: '/audio/curated-vi/nu-cuoi.wav',
        promptImage: '/illustrations/items/ngoi-sao.svg',
        source: 'PLAN',
        minimalPairText: 'chiếc lá',
        minimalPairAudio: '/audio/curated-vi/la.wav',
        minimalPairImage: '/illustrations/items/bong-hoa.svg',
        isTrueMinimalPair: false,
      },
      {
        exerciseId: '00000000-0000-4000-8000-000000000102',
        targetText: 'ngọn lửa',
        contentUnit: 'WORD',
        topic: 'thiên nhiên',
        modelAudio: '/audio/curated-vi/la.wav',
        promptImage: '/illustrations/items/mat-troi.svg',
        source: 'RANDOM',
        minimalPairText: 'một nửa',
        minimalPairAudio: '/audio/curated-vi/nu-cuoi.wav',
        minimalPairImage: '/illustrations/items/ngoi-sao.svg',
        isTrueMinimalPair: false,
      },
    ];

    const trials = buildLnListeningTrials(l0Deck, LN_LISTENING_TOTAL_TRIALS);
    assert.equal(trials.length, 10);
    assert.equal(LN_LISTENING_BADGE_THRESHOLD, 9);
    // Alternating deterministic promptSide: N, L, N, L...
    trials.forEach((tr, idx) => {
      assert.equal(tr.promptSide, idx % 2 === 0 ? 'N' : 'L');
      assert.equal(tr.nOption.side, 'N');
      assert.equal(tr.lOption.side, 'L');
    });

    const hitVerdict = scoreLnListeningTap(trials[0]!, 'N');
    assert.equal(hitVerdict.isCorrect, true);
    assert.ok(hitVerdict.feedbackText.includes('Tai tinh quá! Đúng tiếng'));
    assert.equal(hitVerdict.feedbackText.includes('sai'), false);

    const missVerdict = scoreLnListeningTap(trials[0]!, 'L');
    assert.equal(missVerdict.isCorrect, false);
    assert.ok(missVerdict.feedbackText.includes('Mình nghe kỹ tiếng tiếp theo nhé!'));
    assert.equal(missVerdict.feedbackText.toLowerCase().includes('sai'), false);
    assert.equal(scanGameUiText(missVerdict.feedbackText).safe, true);

    const html = renderToStaticMarkup(
      React.createElement(LnListeningRound, {
        apiUrl: 'http://localhost:4000/v1',
        items: l0Deck,
        reducedMotion: true,
        onCompleteRound: () => {},
        onAdvanceToSpeaking: () => {},
        onExit: () => {},
      })
    );

    assert.equal(getUserMediaCalls, 0, 'LnListeningRound must make 0 microphone calls');
    assert.ok(html.includes('data-testid="g1-ln-listening-round"'));
    assert.ok(html.includes('data-mic-state="off"'));
    assert.ok(html.includes('data-testid="ln-cloud-N"'));
    assert.ok(html.includes('data-testid="ln-cloud-L"'));
    assert.ok(html.includes('Cánh mây Âm N'));
    assert.ok(html.includes('Cánh mây Âm L'));
    assert.ok(html.includes('data-testid="ln-listening-replay-btn"'));
    assert.ok(html.includes('width="124"'));

    const plain = stripHtmlTags(html);
    assert.equal(plain.includes('%'), false);
    assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(plain), []);
    assert.equal(scanGameUiText(plain).safe, true);
  } finally {
    if (prevNavDesc) {
      Object.defineProperty(globalThis, 'navigator', prevNavDesc);
    } else {
      delete (globalThis as Record<string, unknown>).navigator;
    }
  }
});

test('G1 Hub & Child Stage enforce zero technical jargon outside closed <details>, route UNSURE to AdultConfirmDock, and de-jargon G3 & end-of-session summary', () => {
  const hubHtml = renderToStaticMarkup(
    React.createElement(SpeechGamesHub, {
      apiUrl: 'http://localhost:4000/v1',
      token: 'tok-test',
      childId: '00000000-0000-4000-8000-000000000077',
      childNickname: 'Bé Mây',
    })
  );
  // Default pair focus is 'l/n' and 4-tier selector is rendered on G1 card
  assert.ok(hubHtml.includes('Cặp L / N · Nón Lá'));
  assert.ok(hubHtml.includes('data-testid="g1-tier-L0_DISCRIMINATION"'));
  assert.ok(hubHtml.includes('data-testid="g1-tier-L1_WORD"'));
  assert.ok(hubHtml.includes('data-testid="g1-tier-L2_MINIMAL_PAIR"'));
  assert.ok(hubHtml.includes('data-testid="g1-tier-L3_PHRASE"'));
  assert.ok(hubHtml.includes('Góc Trò chơi Luyện nói'));
  assert.ok(hubHtml.includes('Máy nghe bé nói'));
  assert.ok(hubHtml.includes('Chơi cùng bố mẹ'));
  assert.ok(hubHtml.includes('Tập bật hơi vui'));
  assert.equal(hubHtml.includes('ĐẤU TRƯỜNG GIỌNG NÓI 4D'), false);
  assert.equal(hubHtml.includes('BẮN SAO BĂNG 4D'), false);
  assert.equal(hubHtml.includes('AI Giọng nói Thật'), false);

  const liveWaiting = ready(initialState('VOICE_AI_LIVE'));
  const bullseyeResp: GameVoiceTurnResponseType = {
    outcome: 'BULLSEYE',
    rawTranscript: 'lá non',
    sanitizedTranscript: 'lá non',
    matchedSyllableCount: 2,
    closeSyllableCount: 2,
    totalSyllableCount: 2,
    starsDelta: 2,
    pointsOutOf10: 10,
    detectedConfusionPair: 'l/n',
    focusVerdict: 'TARGET_HEARD',
    evidence: 'ASR_CONTRAST',
    errorDirection: null,
    childPrompt: 'Chích nghe rõ lá non rồi! Bay lên nào!',
    foilText: 'ná lon',
    contrastMargin: 1.42,
    targetLogProb: -0.18,
    foilLogProb: -1.6,
    requiresAdultConfirm: false,
    articulatoryTip: 'Đầu lưỡi chạm lợi trên rồi bật nhẹ xuống.',
    mouthAsset4d: '/assets/4d/mouth-l-alveolar-4d.png',
    syllables: [
      { index: 0, targetSyllable: 'lá', observedSyllable: 'lá', status: 'EXACT' },
      { index: 1, targetSyllable: 'non', observedSyllable: 'non', status: 'EXACT' },
    ],
    latencyMs: 220,
    modelName: 'phowhisper-base-vi-short-v2',
  };

  const g1LiveHtml = renderToStaticMarkup(
    React.createElement(SpeechGameStage, {
      activeGame: 'G1',
      machineState: liveWaiting,
      reducedMotion: false,
      childAgeBand: '4-6',
      sessionSaved: false,
      undoRemainingMs: 0,
      detectorEvent: 'IDLE',
      currentDbLevel: -22,
      voiceAnalyzing: true,
      lastRecordedBlobUrl: 'blob:http://localhost:3000/sample',
      voiceTelemetry: {
        rms: 0.06,
        dbLevel: -22,
        normalizedEnergy: 0.75,
        pitchHz: 352,
        jawOpenness: 0.68,
        lipSpread: 0.44,
        phase: 'ANALYZING_AI',
        isSpeaking: false,
        speechDurationMs: 520,
      },
      lastVoiceResult: {
        targetExerciseId: targets[0]!.exerciseId,
        targetText: targets[0]!.targetText,
        response: bullseyeResp,
      },
      onTogglePause: () => {},
      onEarlyExit: () => {},
      onPlayAgain: () => {},
      onBackToHub: () => {},
      onAdultDecision: () => {},
      onUndo: () => {},
      onReplayPrompt: () => {},
    })
  );

  // Verify <details class="sg-adult-diagnostics"> is closed by default
  const detailsTag = g1LiveHtml.match(/<details[^>]*data-testid="game-adult-diagnostics"[^>]*>/)?.[0];
  assert.ok(detailsTag, 'Expected adult diagnostics <details>');
  assert.equal(/\bopen\b/.test(detailsTag), false, 'Adult diagnostics must be closed by default');
  assert.ok(g1LiveHtml.includes('Dành cho bố mẹ'));

  const childVisibleHtml = stripClosedDetailsBlocks(g1LiveHtml);
  assert.equal(childVisibleHtml.includes('F0'), false, 'Zero F0 jargon outside closed <details>');
  assert.equal(childVisibleHtml.includes('F1'), false, 'Zero F1 jargon outside closed <details>');
  assert.equal(childVisibleHtml.includes('F2'), false, 'Zero F2 jargon outside closed <details>');
  assert.equal(childVisibleHtml.includes('4D'), false, 'Zero 4D jargon outside closed <details>');
  assert.equal(childVisibleHtml.includes('Mức khích lệ'), false);
  assert.equal(childVisibleHtml.includes('Chim Chích AI đang nhận diện'), false);
  assert.equal(childVisibleHtml.includes('Đối lập tối thiểu'), false);
  assert.ok(childVisibleHtml.includes('Chích đang nghe nè…'));
  assert.ok(childVisibleHtml.includes('Nghe mẫu rồi nghe con'));

  // Route UNSURE / requiresAdultConfirm immediately to AdultConfirmDock
  const unsureHtml = renderToStaticMarkup(
    React.createElement(SpeechGameStage, {
      activeGame: 'G1',
      machineState: liveWaiting,
      reducedMotion: true,
      childAgeBand: '4-6',
      sessionSaved: false,
      undoRemainingMs: 0,
      detectorEvent: 'IDLE',
      currentDbLevel: -30,
      lastVoiceResult: {
        targetExerciseId: targets[0]!.exerciseId,
        targetText: targets[0]!.targetText,
        response: {
          ...bullseyeResp,
          outcome: 'EFFORT_RETRY',
          starsDelta: 0,
          focusVerdict: 'UNSURE',
          requiresAdultConfirm: true,
          childPrompt: 'Chích chưa chắc lắm, bố mẹ nghe giúp nhé!',
        },
      },
      onTogglePause: () => {},
      onEarlyExit: () => {},
      onPlayAgain: () => {},
      onBackToHub: () => {},
      onAdultDecision: () => {},
      onUndo: () => {},
      onReplayPrompt: () => {},
    })
  );
  assert.ok(unsureHtml.includes('data-testid="unsure-parent-confirm-callout"'));
  assert.ok(unsureHtml.includes('Chích chưa chắc lắm, bố mẹ nghe giúp nhé!'));
  assert.ok(unsureHtml.includes('data-testid="adult-confirm-dock"'));

  // Consecutive miss >= 3 gentle step-down prompt in G1
  const threeMissState: GameTurnState = { ...liveWaiting, consecutiveMissCount: 3 };
  const stepDownHtml = renderToStaticMarkup(
    React.createElement(SpeechGameStage, {
      activeGame: 'G1',
      machineState: threeMissState,
      reducedMotion: true,
      childAgeBand: '4-6',
      sessionSaved: false,
      undoRemainingMs: 0,
      detectorEvent: 'IDLE',
      currentDbLevel: -40,
      onTogglePause: () => {},
      onEarlyExit: () => {},
      onPlayAgain: () => {},
      onBackToHub: () => {},
      onAdultDecision: () => {},
      onUndo: () => {},
      onReplayPrompt: () => {},
      onReplaySlowPrompt: () => {},
      onSwitchToListeningTier: () => {},
    })
  );
  assert.ok(stepDownHtml.includes('data-testid="g1-stepdown-prompt"'));
  assert.ok(stepDownHtml.includes('Chơi Đôi tai Nón Lá'));
  assert.ok(stepDownHtml.includes('Nghe chậm 0.8x'));

  // End-of-session parent L/N summary (zero % and zero "Lượt giọng AI tỏa sáng") + G3 clean syllables
  const completedG1 = reduceGameTurn(liveWaiting, { type: 'EARLY_EXIT', nowMs: 3000 });
  const completeHtml = renderToStaticMarkup(
    React.createElement(SpeechGameStage, {
      activeGame: 'G1',
      machineState: completedG1,
      reducedMotion: true,
      childAgeBand: '4-6',
      sessionSaved: true,
      undoRemainingMs: 0,
      detectorEvent: 'IDLE',
      currentDbLevel: -50,
      lnSessionStats: {
        lnLevel: 'L2_MINIMAL_PAIR',
        lnTargetHeardCount: 6,
        lnFoilHeardCount: 1,
        lnUnsureCount: 1,
        lnParentConfirmedCount: 1,
        lnDirectionLtoN: 0,
        lnDirectionNtoL: 1,
        lnListeningCorrect: 0,
        lnListeningTotal: 0,
        lnTargetNCorrect: 3,
        lnTargetNTotal: 4,
        lnTargetLCorrect: 4,
        lnTargetLTotal: 4,
      },
      onTogglePause: () => {},
      onEarlyExit: () => {},
      onPlayAgain: () => {},
      onBackToHub: () => {},
      onAdultDecision: () => {},
      onUndo: () => {},
      onReplayPrompt: () => {},
    })
  );
  assert.equal(completeHtml.includes('Lượt giọng AI tỏa sáng'), false);
  assert.ok(completeHtml.includes('Phần tóm tắt cho bố mẹ'));
  assert.ok(
    completeHtml.includes(
      'Âm N rõ: 3/4 · Âm L rõ: 4/4 · Nhầm hướng: Chủ yếu N sang L (1 lượt) · Chưa chắc: 1'
    )
  );
  assert.ok(completeHtml.includes('cánh mũi'));
  assert.equal(stripHtmlTags(completeHtml).includes('%'), false);

  const g3State = ready(
    createGameTurnMachine({ gameType: 'G3', mode: 'VOICE_AI_LIVE', targets, nowMs: 0 })
  );
  const g3Html = renderToStaticMarkup(
    React.createElement(SpeechGameStage, {
      activeGame: 'G3',
      machineState: g3State,
      reducedMotion: true,
      childAgeBand: '7-8',
      sessionSaved: false,
      undoRemainingMs: 0,
      detectorEvent: 'IDLE',
      currentDbLevel: -40,
      onTogglePause: () => {},
      onEarlyExit: () => {},
      onPlayAgain: () => {},
      onBackToHub: () => {},
      onAdultDecision: () => {},
      onUndo: () => {},
      onReplayPrompt: () => {},
    })
  );
  assert.ok(g3Html.includes('Đọc theo từng tiếng'));
  assert.equal(g3Html.includes('THẺ ÂM TIẾT KARAOKE'), false);
  assert.equal(stripClosedDetailsBlocks(g3Html).includes('4D'), false);
});

test('FOIL_HEARD enforces zero celebration, zero laser beam, zero stars, and calm loudness-independent flight physics', () => {
  // 1. Loud screaming vs quiet speaking never alters ship Y altitude
  const quietTraj = computeShipVerdictTrajectory({
    tick: 20,
    paused: false,
    reducedMotion: false,
    isSpeaking: true,
    effect: 'NONE',
    lastOutcome: null,
    focusVerdict: null,
    laserFrames: 0,
    foilDriftFrames: 0,
  });
  const idleTraj = computeShipVerdictTrajectory({
    tick: 20,
    paused: false,
    reducedMotion: false,
    isSpeaking: false,
    effect: 'NONE',
    lastOutcome: null,
    focusVerdict: null,
    laserFrames: 0,
    foilDriftFrames: 0,
  });
  assert.equal(quietTraj.desiredY, idleTraj.desiredY);
  assert.equal(quietTraj.showBeam, false);

  // 2. FOIL_HEARD suppresses beam & celebration even if reducedMotion/outcome would otherwise trigger, and drifts gently toward lower cloud then returns to center
  const foilMidDrift = computeShipVerdictTrajectory({
    tick: 0,
    paused: false,
    reducedMotion: false,
    isSpeaking: false,
    effect: 'ACTION_MAIN',
    lastOutcome: 'BULLSEYE',
    focusVerdict: 'FOIL_HEARD',
    laserFrames: 30,
    foilDriftFrames: 28,
  });
  assert.equal(foilMidDrift.showBeam, false);
  assert.equal(foilMidDrift.allowCelebration, false);
  assert.ok(foilMidDrift.desiredY > 180, 'Expected gentle drift toward lower contrast cloud');

  const foilReturnedCenter = computeShipVerdictTrajectory({
    tick: 0,
    paused: false,
    reducedMotion: false,
    isSpeaking: false,
    effect: 'NONE',
    lastOutcome: 'EFFORT_RETRY',
    focusVerdict: null,
    laserFrames: 0,
    foilDriftFrames: 0,
  });
  assert.equal(foilReturnedCenter.desiredY, 162);

  // 3. TARGET_HEARD glides upward to upper target star gate
  const targetGlide = computeShipVerdictTrajectory({
    tick: 0,
    paused: false,
    reducedMotion: true,
    isSpeaking: false,
    effect: 'ACTION_MAIN',
    lastOutcome: 'BULLSEYE',
    focusVerdict: 'TARGET_HEARD',
    laserFrames: 0,
    foilDriftFrames: 0,
  });
  assert.equal(targetGlide.desiredY, 112);
  assert.equal(targetGlide.showBeam, true);
  assert.equal(targetGlide.allowCelebration, true);

  // 4. Stage DOM on FOIL_HEARD shows zero celebration effect pill and 0 earned stars
  let state = ready(initialState('VOICE_AI_LIVE'));
  state = reduceGameTurn(state, {
    type: 'VOICE_AI_RESULT',
    outcome: 'EFFORT_RETRY',
    focusVerdict: 'FOIL_HEARD',
    childPrompt: 'Ồ, Chích nghe thành lửa. Mình nói nửa nhé!',
    maxTriesForTarget: 2,
    transcript: 'ná lon',
    articulatoryTip: 'Ngân mũi nnn trước khi đọc.',
    starsDelta: 0,
    nowMs: 1800,
  });
  assert.equal(state.starsEarned, 0);

  const foilStageHtml = renderToStaticMarkup(
    React.createElement(SpeechGameStage, {
      activeGame: 'G1',
      machineState: state,
      reducedMotion: true,
      childAgeBand: '7-8',
      sessionSaved: false,
      undoRemainingMs: 0,
      detectorEvent: 'IDLE',
      currentDbLevel: -35,
      celebrationSeq: 0,
      foilDriftSeq: 1,
      lastVoiceResult: {
        targetExerciseId: targets[0]!.exerciseId,
        targetText: targets[0]!.targetText,
        response: {
          outcome: 'EFFORT_RETRY',
          rawTranscript: 'ná lon',
          sanitizedTranscript: 'ná lon',
          matchedSyllableCount: 0,
          closeSyllableCount: 0,
          totalSyllableCount: 2,
          starsDelta: 0,
          pointsOutOf10: 5,
          detectedConfusionPair: 'l/n',
          focusVerdict: 'FOIL_HEARD',
          evidence: 'ASR_CONTRAST',
          errorDirection: 'L_TO_N',
          childPrompt: 'Ồ, Chích nghe thành ná lon. Mình nói lá non nhé!',
          foilText: 'ná lon',
          contrastMargin: -1.35,
          targetLogProb: -1.75,
          foilLogProb: -0.4,
          requiresAdultConfirm: false,
          articulatoryTip: 'Âm L bật nhẹ đầu lưỡi xuống.',
          mouthAsset4d: '/assets/4d/mouth-l-alveolar-4d.png',
          syllables: [],
          latencyMs: 210,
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
    })
  );

  assert.ok(foilStageHtml.includes('data-flight-effect="NONE"'));
  assert.equal(foilStageHtml.includes('data-testid="game-last-effect"'), false);
  assert.equal((foilStageHtml.match(/data-earned="true"/g) ?? []).length, 0);
});
