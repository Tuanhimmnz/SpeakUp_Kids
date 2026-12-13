import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ADULT_HOLD_MS,
  ADULT_INACTIVITY_PAUSE_MS,
  GAME_MESSAGES,
  GameSessionCreateInput,
  GameSummaryResponse,
  MAX_SESSION_DURATION_MS,
  MAX_TARGETS_PER_SESSION,
  MAX_TRIES_PER_TARGET,
  POST_PLAYBACK_MUTE_MS,
  SpeechActivityDetector,
  UNDO_WINDOW_MS,
  createGameTurnMachine,
  createMeteringController,
  reduceGameTurn,
  scanGameUiText,
  type GameTargetItem,
} from '../src/speech-games.js';

const SAMPLE_TARGETS: GameTargetItem[] = Array.from({ length: 10 }, (_, idx) => ({
  exerciseId: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, '0')}`,
  targetText: idx % 2 === 0 ? `mèo ${idx + 1}` : `con cá vàng ${idx + 1}`,
  contentUnit: idx % 2 === 0 ? 'WORD' : 'PHRASE',
  topic: 'animals',
  modelAudio: `/audio/sample-${idx + 1}.wav`,
  promptImage: `/exercises/animals.svg`,
  source: idx < 5 ? 'PLAN' : 'RANDOM',
  modelAudioDurationMs: 1000,
}));

test('G9-02 L1-L3 & B02/B05: Mode A (ADULT_CONFIRM) default works without mic, enforces 0.6s hold and 3s undo', () => {
  let state = createGameTurnMachine({
    gameType: 'G1',
    mode: 'ADULT_CONFIRM',
    targets: SAMPLE_TARGETS.slice(0, 8),
    nowMs: 1000,
    allowCloseOption: true,
  });

  // L1: starts in LISTEN_PROMPT and mutes detector until playback ends + 300ms
  assert.equal(state.phase, 'LISTEN_PROMPT');
  assert.equal(state.mode, 'ADULT_CONFIRM');
  assert.equal(state.currentTargetIndex, 0);

  // Finish playing modelAudio at t=2000ms
  state = reduceGameTurn(state, { type: 'PROMPT_AUDIO_ENDED', nowMs: 2000 });
  assert.equal(state.phase, 'WAIT_SPEECH');
  assert.equal(state.mutedUntilMs, 2000 + POST_PLAYBACK_MUTE_MS);

  // B05: Adult hold < 600ms (e.g. 450ms) does NOT trigger decision
  const shortHold = reduceGameTurn(state, {
    type: 'ADULT_CONFIRM_HOLD',
    decision: 'EXACT',
    holdDurationMs: ADULT_HOLD_MS - 150,
    nowMs: 2500,
  });
  assert.equal(shortHold.phase, 'WAIT_SPEECH');
  assert.equal(shortHold.starsEarned, 0);
  assert.equal(shortHold.targetsCompleted, 0);

  // B05: Adult hold >= 600ms on EXACT triggers main reward and advances to next target
  state = reduceGameTurn(state, {
    type: 'ADULT_CONFIRM_HOLD',
    decision: 'EXACT',
    holdDurationMs: ADULT_HOLD_MS,
    nowMs: 3000,
  });
  assert.equal(state.starsEarned, 1);
  assert.equal(state.targetsCompleted, 1);
  assert.equal(state.adultExactCount, 1);
  assert.equal(state.currentTargetIndex, 1);
  assert.equal(state.phase, 'LISTEN_PROMPT');
  assert.ok(state.undoSnapshot);
  assert.equal(state.undoSnapshot.expiresAtMs, 3000 + UNDO_WINDOW_MS);

  // B05: Undo within 3s (at t=5500ms) restores previous target and counts
  const undone = reduceGameTurn(state, { type: 'UNDO_ADULT_DECISION', nowMs: 5500 });
  assert.equal(undone.currentTargetIndex, 0);
  assert.equal(undone.starsEarned, 0);
  assert.equal(undone.targetsCompleted, 0);
  assert.equal(undone.adultExactCount, 0);
  assert.equal(undone.phase, 'WAIT_SPEECH');
  assert.equal(undone.undoSnapshot, null);

  // B05: Undo after 3s window (at t=6500ms) is ignored
  const expiredUndo = reduceGameTurn(state, { type: 'UNDO_ADULT_DECISION', nowMs: 6500 });
  assert.equal(expiredUndo.currentTargetIndex, 1);
  assert.equal(expiredUndo.starsEarned, 1);
});

test('G9-02 L3 & L5 & B03: Mode A CLOSE and RETRY decisions, max 3 tries per target rewards effort and never blocks', () => {
  let state = createGameTurnMachine({
    gameType: 'G2',
    mode: 'ADULT_CONFIRM',
    targets: SAMPLE_TARGETS.slice(0, 5),
    nowMs: 0,
    allowCloseOption: true,
  });

  state = reduceGameTurn(state, { type: 'PROMPT_AUDIO_ENDED', nowMs: 1000 });

  // Try 1: Adult selects CLOSE -> increments adultCloseCount, replays prompt, stays on target 0 (tryIndex becomes 2)
  state = reduceGameTurn(state, {
    type: 'ADULT_CONFIRM_HOLD',
    decision: 'CLOSE',
    holdDurationMs: 650,
    nowMs: 2000,
  });
  assert.equal(state.adultCloseCount, 1);
  assert.equal(state.currentTargetIndex, 0);
  assert.equal(state.tryIndex, 2);
  assert.equal(state.phase, 'LISTEN_PROMPT');
  assert.equal(state.lastBannerMessage, GAME_MESSAGES.closeEncouragement);

  state = reduceGameTurn(state, { type: 'PROMPT_AUDIO_ENDED', nowMs: 3000 });

  // Try 2: Adult selects RETRY -> increments adultRetryCount, replays prompt, stays on target 0 (tryIndex becomes 3)
  state = reduceGameTurn(state, {
    type: 'ADULT_CONFIRM_HOLD',
    decision: 'RETRY',
    holdDurationMs: 700,
    nowMs: 4000,
  });
  assert.equal(state.adultRetryCount, 1);
  assert.equal(state.currentTargetIndex, 0);
  assert.equal(state.tryIndex, MAX_TRIES_PER_TARGET);
  assert.equal(state.phase, 'LISTEN_PROMPT');

  state = reduceGameTurn(state, { type: 'PROMPT_AUDIO_ENDED', nowMs: 5000 });

  // Try 3 (3rd try): Adult selects RETRY again -> max 3 tries reached! Rewards 1 encouragement star and advances to target 1
  state = reduceGameTurn(state, {
    type: 'ADULT_CONFIRM_HOLD',
    decision: 'RETRY',
    holdDurationMs: 700,
    nowMs: 6000,
  });
  assert.equal(state.adultRetryCount, 2);
  assert.equal(state.starsEarned, 1);
  assert.equal(state.targetsCompleted, 1);
  assert.equal(state.currentTargetIndex, 1);
  assert.equal(state.tryIndex, 1);
  assert.equal(state.lastBannerMessage, GAME_MESSAGES.maxTriesEncouragement);
});

test('G9-02 L6-L10 & B02/B04: 8 targets or 6 minutes session limit (finishes current target), pause/resume, mic fallback, audio error skip', () => {
  // B04: 6-minute time limit waits for current in-progress target to finish before completing session
  let state = createGameTurnMachine({
    gameType: 'G1',
    mode: 'SOLO_EFFORT',
    targets: SAMPLE_TARGETS.slice(0, 8),
    nowMs: 0,
  });
  state = reduceGameTurn(state, { type: 'PROMPT_AUDIO_ENDED', nowMs: 1000 });

  // Tick past 6 minutes while in WAIT_SPEECH -> marks timeLimitReached but does NOT cut off current target mid-turn
  state = reduceGameTurn(state, { type: 'TICK', nowMs: MAX_SESSION_DURATION_MS + 500 });
  assert.equal(state.phase, 'WAIT_SPEECH');
  assert.equal(state.timeLimitReached, true);

  // Once current target finishes via SOLO_VOICE_VALID, session transitions to SESSION_COMPLETE
  state = reduceGameTurn(state, { type: 'SOLO_VOICE_VALID', nowMs: MAX_SESSION_DURATION_MS + 1200 });
  assert.equal(state.phase, 'SESSION_COMPLETE');
  assert.equal(state.completed, true);
  assert.equal(state.targetsCompleted, 1);
  assert.equal(state.soloVoiceTriggers, 1);

  // L9 & B02: Mic error in SOLO_EFFORT automatically falls back to ADULT_CONFIRM and increments techIssueCount
  let micState = createGameTurnMachine({
    gameType: 'G1',
    mode: 'SOLO_EFFORT',
    targets: SAMPLE_TARGETS.slice(0, 8),
    nowMs: 0,
  });
  micState = reduceGameTurn(micState, { type: 'MIC_UNAVAILABLE', nowMs: 500 });
  assert.equal(micState.mode, 'ADULT_CONFIRM');
  assert.equal(micState.techIssueCount, 1);
  assert.equal(micState.lastBannerMessage, GAME_MESSAGES.micFallbackNotice);

  // L10: Audio error retries once, then skips target on second error without penalty
  let audioErrState = createGameTurnMachine({
    gameType: 'G2',
    mode: 'ADULT_CONFIRM',
    targets: SAMPLE_TARGETS.slice(0, 8),
    nowMs: 0,
  });
  audioErrState = reduceGameTurn(audioErrState, { type: 'PROMPT_AUDIO_ERROR', nowMs: 500 });
  assert.equal(audioErrState.currentTargetIndex, 0);
  assert.equal(audioErrState.audioRetryCount, 1);
  audioErrState = reduceGameTurn(audioErrState, { type: 'PROMPT_AUDIO_ERROR', nowMs: 1000 });
  assert.equal(audioErrState.currentTargetIndex, 1);
  assert.equal(audioErrState.techIssueCount, 1);

  // L7: Pause & Resume replays current target modelAudio
  let pauseState = createGameTurnMachine({
    gameType: 'G1',
    mode: 'ADULT_CONFIRM',
    targets: SAMPLE_TARGETS.slice(0, 8),
    nowMs: 0,
  });
  pauseState = reduceGameTurn(pauseState, { type: 'PROMPT_AUDIO_ENDED', nowMs: 1000 });
  pauseState = reduceGameTurn(pauseState, { type: 'PAUSE', nowMs: 2000 });
  assert.equal(pauseState.phase, 'PAUSED');
  pauseState = reduceGameTurn(pauseState, { type: 'RESUME', nowMs: 5000 });
  assert.equal(pauseState.phase, 'LISTEN_PROMPT');

  // B04: Completing all 8 targets completes the session
  let eightState = createGameTurnMachine({
    gameType: 'G1',
    mode: 'ADULT_CONFIRM',
    targets: SAMPLE_TARGETS.slice(0, MAX_TARGETS_PER_SESSION),
    nowMs: 0,
  });
  let clock = 1000;
  for (let i = 0; i < MAX_TARGETS_PER_SESSION; i++) {
    eightState = reduceGameTurn(eightState, { type: 'PROMPT_AUDIO_ENDED', nowMs: clock });
    clock += 1000;
    eightState = reduceGameTurn(eightState, {
      type: 'ADULT_CONFIRM_HOLD',
      decision: 'EXACT',
      holdDurationMs: 700,
      nowMs: clock,
    });
    clock += 1000;
  }
  assert.equal(eightState.phase, 'SESSION_COMPLETE');
  assert.equal(eightState.completed, true);
  assert.equal(eightState.targetsSeen, 8);
  assert.equal(eightState.targetsCompleted, 8);
  assert.equal(eightState.starsEarned, 8);
});

test('G9-03 §3 & B01/B06/B07: SpeechActivityDetector noise floor calibration, 50ms cough rejected, 150ms too short, 600ms valid speech, playback + 300ms mute, 8s silence prompts', () => {
  const detector = new SpeechActivityDetector({
    contentUnit: 'WORD',
    modelAudioDurationMs: 900, // minValid = max(250, 270) = 270ms, maxValid = min(4000, 2700) = 2700ms
    startTimeMs: 0,
  });

  // 1. Calibrate noise floor for 1000ms at -55 dBFS -> thresholdDb = max(-55 + 12, -45) = -43 dBFS
  for (let t = 50; t <= 1000; t += 50) {
    const res = detector.pushFrame(t, -55);
    if (t < 1000) assert.equal(res.event, 'CALIBRATING');
  }
  assert.equal(detector.isCalibrated(), true);
  assert.equal(detector.getThresholdDb(), -43);

  // 2. B06: Mute during modelAudio playback (t=1000..1900) + 300ms post-playback (until t=2200)
  detector.muteUntil(2200);
  for (let t = 1050; t <= 2200; t += 50) {
    const res = detector.pushFrame(t, -15); // Loud speaker playback
    assert.equal(res.event, 'MUTED');
  }

  // 3. B01 Case 1: 50ms cough/tap above threshold (< 120ms onset) -> must NOT trigger speech
  detector.pushFrame(2250, -55);
  detector.pushFrame(2300, -25); // 50ms spike
  const afterCough = detector.pushFrame(2350, -55);
  assert.equal(afterCough.event, 'IDLE');

  // 4. B01 Case 2: 150ms speech (>= 120ms onset, but < 270ms minValidDuration) followed by 500ms silence -> TOO_SHORT
  detector.pushFrame(2400, -25); // start candidate at 2400
  detector.pushFrame(2460, -25);
  detector.pushFrame(2520, -25); // 120ms -> SPEAKING!
  detector.pushFrame(2550, -25); // 150ms total above threshold
  let shortResult = detector.pushFrame(2600, -55); // silence starts at 2600
  for (let t = 2650; t <= 3100; t += 50) {
    shortResult = detector.pushFrame(t, -55);
  }
  assert.equal(shortResult.event, 'TOO_SHORT');

  // 5. B01 Case 3: 600ms valid speech followed by 500ms silence -> VALID_SPEECH
  detector.pushFrame(3200, -20); // speech starts at 3200
  for (let t = 3250; t <= 3800; t += 50) {
    detector.pushFrame(t, -20); // 600ms of speech (3200..3800)
  }
  let validResult = detector.pushFrame(3850, -55); // silence starts at 3850
  for (let t = 3900; t <= 4350; t += 50) {
    validResult = detector.pushFrame(t, -55);
  }
  assert.equal(validResult.event, 'VALID_SPEECH');
  assert.ok((validResult.speechDurationMs ?? 0) >= 600);

  // 6. B07: 8s silence triggers REPLAY_PROMPT first, then SILENCE_SKIP on second 8s silence
  detector.resetForNewTarget('PHRASE', 1200, 5000);
  let idleRes = detector.pushFrame(5100, -55);
  assert.equal(idleRes.event, 'IDLE');
  idleRes = detector.pushFrame(13_050, -55); // > 8000ms of silence
  assert.equal(idleRes.event, 'REPLAY_PROMPT');
  // Second 8s of silence
  idleRes = detector.pushFrame(21_100, -55);
  assert.equal(idleRes.event, 'SILENCE_SKIP');

  // 7. B06: 6s continuous loud sound (-20 dBFS) MUST be rejected as TOO_LONG and NEVER emit VALID_SPEECH
  detector.resetForNewTarget('WORD', 900, 25_000); // maxValid = 2700ms
  const continuousEvents: string[] = [];
  for (let t = 25_050; t <= 31_050; t += 50) {
    continuousEvents.push(detector.pushFrame(t, -20).event);
  }
  assert.equal(continuousEvents.includes('VALID_SPEECH'), false, '6s continuous loud sound must never trigger VALID_SPEECH');
  assert.equal(continuousEvents.includes('TOO_LONG'), true, '6s continuous loud sound must emit TOO_LONG');
  // Followed by 550ms silence -> resets cleanly to IDLE without emitting VALID_SPEECH
  for (let t = 31_100; t <= 31_650; t += 50) {
    const trailing = detector.pushFrame(t, -55);
    assert.notEqual(trailing.event, 'VALID_SPEECH');
  }
});

test('V10 B05 & L4 & B07: ADULT_CONFIRM_HOLD ignored during LISTEN_PROMPT, 30s Mode A inactivity auto-pauses, and stop() during pending openStream closes handle', async () => {
  let state = createGameTurnMachine({
    gameType: 'G1',
    mode: 'ADULT_CONFIRM',
    targets: SAMPLE_TARGETS.slice(0, 5),
    nowMs: 1000,
  });

  // B05: Adult hold while modelAudio is still playing (LISTEN_PROMPT) must be ignored
  const blockedDuringListen = reduceGameTurn(state, {
    type: 'ADULT_CONFIRM_HOLD',
    decision: 'EXACT',
    holdDurationMs: ADULT_HOLD_MS + 100,
    nowMs: 1500,
  });
  assert.equal(blockedDuringListen.phase, 'LISTEN_PROMPT');
  assert.equal(blockedDuringListen.starsEarned, 0);

  // Enter WAIT_SPEECH at t=2000ms, then tick 30s without adult input -> L4 auto-pauses with reminder
  state = reduceGameTurn(state, { type: 'PROMPT_AUDIO_ENDED', nowMs: 2000 });
  assert.equal(state.phase, 'WAIT_SPEECH');
  state = reduceGameTurn(state, { type: 'TICK', nowMs: 2000 + ADULT_INACTIVITY_PAUSE_MS });
  assert.equal(state.phase, 'PAUSED');
  assert.equal(state.lastBannerMessage, GAME_MESSAGES.adultInactivityPause);

  // B07 / B10: Calling stop() while openStream() is still awaiting permission closes resolved stream immediately
  let openStreams = 0;
  let resolvePending!: (h: { readDb: () => number; close: () => void }) => void;
  const ctrl = createMeteringController({
    openStream: () =>
      new Promise(resolve => {
        openStreams += 1;
        resolvePending = resolve;
      }),
  });
  const startPromise = ctrl.start();
  ctrl.stop(); // User exits or backgrounds BEFORE getUserMedia resolves!
  let closed = false;
  resolvePending({
    readDb: () => -30,
    close: () => {
      if (!closed) {
        closed = true;
        openStreams -= 1;
      }
    },
  });
  await startPromise;
  assert.equal(closed, true);
  assert.equal(openStreams, 0);
  assert.equal(ctrl.getActiveCount(), 0);
});

test('G9-03 B10: Metering controller lifecycle is idempotent and leaks 0 active instances across 10 open/close cycles', async () => {
  let activeUnderlyingStreams = 0;
  const controller = createMeteringController({
    openStream: async () => {
      activeUnderlyingStreams += 1;
      let closed = false;
      return {
        readDb: () => -50,
        close: () => {
          if (!closed) {
            closed = true;
            activeUnderlyingStreams -= 1;
          }
        },
      };
    },
  });

  for (let cycle = 0; cycle < 10; cycle++) {
    await controller.start();
    await controller.start(); // duplicate start in same cycle must be idempotent
    assert.equal(controller.getActiveCount(), 1);
    assert.equal(activeUnderlyingStreams, 1);

    controller.stop();
    controller.stop(); // duplicate stop must be idempotent
    assert.equal(controller.getActiveCount(), 0);
    assert.equal(activeUnderlyingStreams, 0);
  }
});

test('G9-04 B12 & B13: GameSessionCreateInput boundary validation and 0% / 0 forbidden terms in game copy', () => {
  // Valid payload passes
  const valid = GameSessionCreateInput.safeParse({
    clientSessionKey: '11111111-2222-4333-8444-555555555555',
    gameType: 'G1',
    mode: 'ADULT_CONFIRM',
    targetsSeen: 8,
    targetsCompleted: 8,
    starsEarned: 8,
    soloVoiceTriggers: 0,
    adultExactCount: 7,
    adultCloseCount: 1,
    adultRetryCount: 0,
    techIssueCount: 0,
    durationSec: 185,
    completed: true,
  });
  assert.equal(valid.success, true);

  // B12: targetsCompleted > targetsSeen -> rejected
  const invalidCompleted = GameSessionCreateInput.safeParse({
    clientSessionKey: '11111111-2222-4333-8444-555555555555',
    gameType: 'G1',
    mode: 'ADULT_CONFIRM',
    targetsSeen: 4,
    targetsCompleted: 5,
    starsEarned: 5,
    durationSec: 120,
    completed: false,
  });
  assert.equal(invalidCompleted.success, false);

  // B12: durationSec < 0 or > 900 -> rejected
  assert.equal(
    GameSessionCreateInput.safeParse({
      clientSessionKey: '11111111-2222-4333-8444-555555555555',
      gameType: 'G2',
      mode: 'SOLO_EFFORT',
      targetsSeen: 5,
      targetsCompleted: 5,
      starsEarned: 5,
      durationSec: -1,
      completed: true,
    }).success,
    false
  );
  assert.equal(
    GameSessionCreateInput.safeParse({
      clientSessionKey: '11111111-2222-4333-8444-555555555555',
      gameType: 'G2',
      mode: 'SOLO_EFFORT',
      targetsSeen: 5,
      targetsCompleted: 5,
      starsEarned: 5,
      durationSec: 901,
      completed: true,
    }).success,
    false
  );

  // B12: targetsSeen > 20 -> rejected
  assert.equal(
    GameSessionCreateInput.safeParse({
      clientSessionKey: '11111111-2222-4333-8444-555555555555',
      gameType: 'G1',
      mode: 'ADULT_CONFIRM',
      targetsSeen: 21,
      targetsCompleted: 8,
      starsEarned: 8,
      durationSec: 180,
      completed: true,
    }).success,
    false
  );

  // B13: Every game message in GAME_MESSAGES contains 0 '%' and 0 forbidden terms
  for (const [key, text] of Object.entries(GAME_MESSAGES)) {
    assert.equal(text.includes('%'), false, `Message ${key} must not contain %`);
    const safety = scanGameUiText(text);
    assert.equal(safety.safe, true, `Message ${key} failed UI safety scan: ${safety.violations.join(', ')}`);
  }

  // Verify GameSummaryResponse schema parses valid summary without any percentage fields
  const summarySample = GameSummaryResponse.parse({
    childId: '11111111-2222-4333-8444-555555555555',
    dataEpoch: 0,
    windowDays: 7,
    totalSessions: 4,
    completedSessions: 3,
    totalDurationSec: 540,
    totalTargetsSeen: 28,
    totalTargetsCompleted: 26,
    totalStarsEarned: 26,
    byGame: {
      G1: { sessions: 2, targetsCompleted: 14, starsEarned: 14 },
      G2: { sessions: 2, targetsCompleted: 12, starsEarned: 12 },
    },
    byMode: {
      ADULT_CONFIRM: {
        sessions: 3,
        adultExactCount: 18,
        adultCloseCount: 4,
        adultRetryCount: 2,
      },
      SOLO_EFFORT: {
        sessions: 1,
        soloVoiceTriggers: 6,
      },
    },
    disclaimer: GAME_MESSAGES.summaryDisclaimer,
  });
  assert.equal(JSON.stringify(summarySample).includes('%'), false);
});
