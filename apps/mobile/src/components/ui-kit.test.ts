import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
} from '@speakup/contracts';
import {
  MASCOT_LABELS,
  PARENT_GATE_HOLD_MS,
  STICKER_CATALOG,
  computeUnlockedStickerIds,
  createMobileParentGateState,
  evaluateMobileParentGateHoldAndMath,
  evaluateMobileParentGateMath,
  evaluatePasswordStrength,
  getParentGateRemainingLockSec,
  isParentGateHoldComplete,
  shouldHideMobileExerciseTargetText,
  shouldHideTargetTextInChildMode,
} from './ui-kit-logic';

test('shouldHideTargetTextInChildMode & shouldHideMobileExerciseTargetText protect PICTURE_NAMING and pre-literate 4-6 CHOICE_SPEAK', () => {
  assert.equal(shouldHideTargetTextInChildMode('PICTURE_NAMING'), true);
  assert.equal(shouldHideTargetTextInChildMode('LISTEN_REPEAT'), false);
  assert.equal(shouldHideTargetTextInChildMode('CHOICE_SPEAK'), false);

  assert.equal(shouldHideMobileExerciseTargetText('PICTURE_NAMING', '7-8', true), true);
  assert.equal(shouldHideMobileExerciseTargetText('LISTEN_REPEAT', '4-6', true), false);
  assert.equal(shouldHideMobileExerciseTargetText('CHOICE_SPEAK', '4-6', true), true);
  assert.equal(shouldHideMobileExerciseTargetText('CHOICE_SPEAK', '7-8', true), false);
});

test('STICKER_CATALOG has 12 effort stickers and all MASCOT_LABELS + STICKER_CATALOG pass child-surface forbidden-term scans', () => {
  assert.equal(STICKER_CATALOG.length, 12);
  assert.deepEqual(computeUnlockedStickerIds(2, ['sticker-05']), [
    'sticker-05',
    'sticker-01',
    'sticker-02',
  ]);

  for (const sticker of STICKER_CATALOG) {
    assert.deepEqual(scanTextForForbiddenUiTerms(sticker.title), []);
    assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(sticker.title), []);
    assert.deepEqual(scanTextForForbiddenUiTerms(sticker.description), []);
    assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(sticker.description), []);
  }

  for (const [state, label] of Object.entries(MASCOT_LABELS)) {
    assert.ok(label.length > 0, `Mascot state ${state} should have non-empty label`);
    assert.deepEqual(scanTextForForbiddenUiTerms(label), []);
    assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(label), []);
  }
});

test('SP-W11: evaluatePasswordStrength never uses forbidden term "Yếu" and guides length constructively', () => {
  const shortResult = evaluatePasswordStrength('abc123');
  assert.equal(shortResult.level, 'weak');
  assert.equal(shortResult.label, 'Cần thêm ký tự (tối thiểu 12 ký tự)');
  assert.equal(shortResult.label.toLowerCase().includes('yếu'), false);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(shortResult.label), []);

  const mediumResult = evaluatePasswordStrength('matkhau123456');
  assert.equal(mediumResult.level, 'medium');
  assert.equal(mediumResult.label, 'Trung bình');

  const strongResult = evaluatePasswordStrength('MatKhauAnToan!2026');
  assert.equal(strongResult.level, 'strong');
  assert.equal(strongResult.label, 'Mạnh');
});

test('SP-W08: Mobile ParentGate generates dynamic Vietnamese word-math challenges, locks 30s after 3 failures, and enforces 3000ms hold', () => {
  const challengeA = createMobileParentGateState(1);
  const challengeB = createMobileParentGateState(7);
  assert.notEqual(challengeA.wordPrompt, challengeB.wordPrompt);
  assert.equal(challengeA.answer, challengeA.left + challengeA.right);
  assert.ok(challengeA.wordPrompt.includes('cộng'));

  // Passing right away
  const rightAttempt = evaluateMobileParentGateMath(challengeA, String(challengeA.answer), 1000);
  assert.equal(rightAttempt.passed, true);
  assert.equal(rightAttempt.isLocked, false);

  // 3 wrong attempts -> 30s lockout
  const initial = createMobileParentGateState(3);
  const miss1 = evaluateMobileParentGateMath(initial, '', 1000);
  assert.equal(miss1.passed, false);
  assert.equal(miss1.failedAttempts, 1);
  assert.equal(miss1.isLocked, false);

  const miss2 = evaluateMobileParentGateMath(miss1, String(miss1.answer + 1), 2000);
  assert.equal(miss2.failedAttempts, 2);
  assert.equal(miss2.isLocked, false);

  const miss3 = evaluateMobileParentGateMath(miss2, 'abc', 3000);
  assert.equal(miss3.failedAttempts, 3);
  assert.equal(miss3.isLocked, true);
  assert.equal(getParentGateRemainingLockSec(miss3, 3000), 30);
  assert.equal(getParentGateRemainingLockSec(miss3, 18_000), 15);
  assert.equal(getParentGateRemainingLockSec(miss3, 33_001), 0);

  // Continuous 3000ms hold check
  assert.equal(PARENT_GATE_HOLD_MS, 3000);
  assert.equal(isParentGateHoldComplete(2999, false), false);
  assert.equal(isParentGateHoldComplete(3000, false), true);
  assert.equal(isParentGateHoldComplete(3500, true), false);

  // Static check on ui-kit.tsx: static RN import, zero try/require fallback, zero hardcoded 41, zero OR bypass button
  const uiKitPath = existsSync(resolve('apps/mobile/src/components/ui-kit.tsx'))
    ? resolve('apps/mobile/src/components/ui-kit.tsx')
    : resolve('src/components/ui-kit.tsx');
  const uiKitSrc = readFileSync(uiKitPath, 'utf8');
  assert.equal(/require\s*\(\s*['"]react-native['"]\s*\)/.test(uiKitSrc), false);
  assert.equal(uiKitSrc.includes('expectedAnswer = 41'), false);
  assert.equal(uiKitSrc.includes('child.parent-gate.submit'), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(uiKitSrc), []);

  // V10R2-04: Mobile ParentGate enforces strict AND (both valid math answer AND >= 3000ms continuous hold)
  const gate = createMobileParentGateState(11);
  const emptyHold = evaluateMobileParentGateHoldAndMath(gate, '', 3200, 1000);
  assert.equal(emptyHold.unlocked, false);
  assert.equal(emptyHold.challenge.failedAttempts, 0);

  const shortHoldRightMath = evaluateMobileParentGateHoldAndMath(
    gate,
    String(gate.answer),
    2999,
    1500,
  );
  assert.equal(shortHoldRightMath.unlocked, false);

  const wrongHold1 = evaluateMobileParentGateHoldAndMath(
    gate,
    String(gate.answer + 5),
    3050,
    2000,
  );
  assert.equal(wrongHold1.unlocked, false);
  assert.equal(wrongHold1.challenge.failedAttempts, 1);
  assert.deepEqual(scanTextForForbiddenUiTerms(wrongHold1.feedbackMessage), []);

  const validHoldAndMath = evaluateMobileParentGateHoldAndMath(
    wrongHold1.challenge,
    String(wrongHold1.challenge.answer),
    3000,
    6000,
  );
  assert.equal(validHoldAndMath.unlocked, true);
  assert.equal(validHoldAndMath.isLocked, false);
});
