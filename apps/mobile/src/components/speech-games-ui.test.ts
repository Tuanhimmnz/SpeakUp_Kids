import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  ADULT_INACTIVITY_PAUSE_MS,
  GAME_MESSAGES,
  createGameTurnMachine,
  createMeteringController,
  reduceGameTurn,
  scanChildSurfaceTextForForbiddenTerms,
  scanGameUiText,
  scanTextForForbiddenUiTerms,
  type GameTargetItem,
} from '@speakup/contracts';
import {
  buildMobileGameSessionSavePayload,
  computeMobilePromptFallbackMs,
  createMobileGameSessionKey,
  dispatchSoloDetectorFrame,
  isMobileMeteringSupported,
  shouldDisableMobileAdultDecisionButtons,
  shouldHideMobileGameTargetText,
} from './speech-games-logic';

const SAMPLE_ITEMS: GameTargetItem[] = Array.from({ length: 5 }, (_, idx) => ({
  exerciseId: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, '0')}`,
  targetText: `mèo ${idx + 1}`,
  contentUnit: 'WORD',
  topic: 'con vật',
  modelAudio: `/audio/curated-vi/sample-${idx + 1}.wav`,
  promptImage: '/cat.svg',
  source: 'PLAN',
  modelAudioDurationMs: 1500,
}));

test('isMobileMeteringSupported returns false when metering is missing or out of range (B10 fallback to Mode A)', () => {
  assert.equal(isMobileMeteringSupported(null), false);
  assert.equal(isMobileMeteringSupported(undefined), false);
  assert.equal(isMobileMeteringSupported({ isRecording: false, metering: -30 }), false);
  assert.equal(isMobileMeteringSupported({ isRecording: true }), false);
  assert.equal(isMobileMeteringSupported({ isRecording: true, metering: -200 }), false);
  assert.equal(isMobileMeteringSupported({ isRecording: true, metering: 5 }), false);
  assert.equal(isMobileMeteringSupported({ isRecording: true, metering: -28 }), true);
});

test('SP-W02 & SP-W12: MobileSpeechGames logic enforces fresh UUID session keys, B05 adult lock, ageBand 4-6 target hiding, B01 dynamic fallback, and L4 30s auto-pause', async () => {
  const keyA = createMobileGameSessionKey();
  const keyB = createMobileGameSessionKey();
  assert.match(keyA, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  assert.notEqual(keyA, keyB);
  assert.notEqual(keyA, '00000000-0000-4000-8000-000000000099');

  // B05: Adult decision buttons disabled except during WAIT_SPEECH
  assert.equal(shouldDisableMobileAdultDecisionButtons('LISTEN_PROMPT'), true);
  assert.equal(shouldDisableMobileAdultDecisionButtons('WAIT_SPEECH'), false);
  assert.equal(shouldDisableMobileAdultDecisionButtons('CELEBRATE'), true);
  assert.equal(shouldDisableMobileAdultDecisionButtons('PAUSED'), true);
  assert.equal(shouldDisableMobileAdultDecisionButtons('SESSION_COMPLETE'), true);

  // Pre-literate 4-6 hides targetText when promptImage exists
  assert.equal(shouldHideMobileGameTargetText('4-6', '/cat.svg'), true);
  assert.equal(shouldHideMobileGameTargetText('4-6', null), false);
  assert.equal(shouldHideMobileGameTargetText('7-8', '/cat.svg'), false);

  // B01 dynamic audio duration fallback (never cut off at 950ms)
  assert.equal(computeMobilePromptFallbackMs(1.52, 1500), 1920);
  assert.ok(computeMobilePromptFallbackMs(null, 1500) >= 2100);

  let cleaned = false;
  const controller = createMeteringController({
    openStream: async () => ({
      close: () => {
        cleaned = true;
      },
      readDb: () => -26,
    }),
  });
  await controller.start();
  assert.equal(controller.getActiveCount(), 1);
  assert.equal(controller.readCurrentDb(), -26);
  controller.stop();
  assert.equal(controller.getActiveCount(), 0);
  assert.equal(cleaned, true);

  // Full ADULT_CONFIRM turn + UNDO + L4 30s inactivity auto-pause
  let state = createGameTurnMachine({
    gameType: 'G1',
    mode: 'ADULT_CONFIRM',
    targets: SAMPLE_ITEMS,
    nowMs: 0,
    allowCloseOption: true,
  });
  state = reduceGameTurn(state, { type: 'PROMPT_AUDIO_ENDED', nowMs: 1500 });
  state = reduceGameTurn(state, {
    type: 'ADULT_CONFIRM_HOLD',
    decision: 'EXACT',
    holdDurationMs: 650,
    nowMs: 2500,
  });
  assert.equal(state.starsEarned, 1);
  assert.ok(state.undoSnapshot !== null);

  // Undo within 3000ms restores previous turn
  state = reduceGameTurn(state, { type: 'UNDO_ADULT_DECISION', nowMs: 3500 });
  assert.equal(state.starsEarned, 0);
  assert.equal(state.currentTargetIndex, 0);

  // L4: 30s of adult inactivity in WAIT_SPEECH triggers PAUSED
  state = reduceGameTurn(state, {
    type: 'TICK',
    nowMs: 3500 + ADULT_INACTIVITY_PAUSE_MS + 100,
  });
  assert.equal(state.phase, 'PAUSED');

  // SOLO_EFFORT detector dispatch including TOO_LONG
  let solo = createGameTurnMachine({
    gameType: 'G2',
    mode: 'SOLO_EFFORT',
    targets: SAMPLE_ITEMS,
    nowMs: 0,
    allowCloseOption: true,
  });
  solo = reduceGameTurn(solo, { type: 'PROMPT_AUDIO_ENDED', nowMs: 1500 });
  const afterTooLong = dispatchSoloDetectorFrame(solo, 'TOO_LONG', 5000);
  assert.notEqual(afterTooLong.lastBannerMessage, '');
  const afterValid = dispatchSoloDetectorFrame(solo, 'VALID_SPEECH', 6000);
  assert.equal(afterValid.soloVoiceTriggers, 1);

  // Idempotent save payload preserves clientSessionKey across retries
  const payload1 = buildMobileGameSessionSavePayload(keyA, afterValid);
  const payload2 = buildMobileGameSessionSavePayload(keyA, afterValid);
  assert.equal(payload1.clientSessionKey, keyA);
  assert.deepEqual(payload1, payload2);

  const scan = scanGameUiText(Object.values(GAME_MESSAGES).join(' '));
  assert.equal(scan.safe, true);
  assert.equal(scan.violations.length, 0);

  // Static verification on speech-games-ui.tsx: clean static imports, zero hardcoded session UUID, zero forbidden terms
  const gamesUiPath = existsSync(resolve('apps/mobile/src/components/speech-games-ui.tsx'))
    ? resolve('apps/mobile/src/components/speech-games-ui.tsx')
    : resolve('src/components/speech-games-ui.tsx');
  const gamesUiSrc = readFileSync(gamesUiPath, 'utf8');
  assert.equal(/require\s*\(\s*['"]react-native['"]\s*\)/.test(gamesUiSrc), false);
  assert.equal(gamesUiSrc.includes('00000000-0000-4000-8000-000000000099'), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(gamesUiSrc), []);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(gamesUiSrc), []);
});
