import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  GAME_MESSAGES,
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
} from '@speakup/contracts';
import {
  MOBILE_OTP_RESEND_COOLDOWN_MS,
  MOBILE_OTP_RESEND_COOLDOWN_SEC,
  buildMobileG3StoryRhythmEncouragement,
  buildMobileParentGateHoldAccessibilityValue,
  computeMobileOtpResendRemainingSec,
  formatMobileOtpResendCooldownLabelVi,
  formatMobileVoiceAiOutcomeCheer,
  sanitizeMobileOtpPastedDigits,
  sortMobileStickerCatalogUnlockedFirst,
} from './components/speech-games-logic';
import {
  PARENT_GATE_HOLD_MS,
  STICKER_CATALOG,
  computeUnlockedStickerIds,
} from './components/ui-kit-logic';
import { TOUCH_TARGET_TOKENS } from './theme/tokens';

const EMOJI_RX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu;

function resolveRepoRootDir(): string {
  const cwd = process.cwd();
  if (fs.existsSync(path.join(cwd, 'apps/mobile/App.tsx'))) {
    return cwd;
  }
  const upTwo = path.resolve(cwd, '../..');
  return fs.existsSync(path.join(upTwo, 'apps/mobile/App.tsx')) ? upTwo : cwd;
}

function resolveMobileRootDir(): string {
  return path.join(resolveRepoRootDir(), 'apps/mobile');
}

test('V280-M1: sanitizeMobileOtpPastedDigits strips hyphens, spaces, and non-digit characters cleanly ("123-456 " -> "123456")', () => {
  assert.equal(sanitizeMobileOtpPastedDigits('123-456 '), '123456');
  assert.equal(sanitizeMobileOtpPastedDigits('  98 76 - 54  '), '987654');
  assert.equal(sanitizeMobileOtpPastedDigits('OTP: 102\u200B-304'), '102304');
  assert.equal(sanitizeMobileOtpPastedDigits('123456789'), '123456');
  assert.equal(sanitizeMobileOtpPastedDigits('---   '), '');
  assert.equal(sanitizeMobileOtpPastedDigits(null), '');
  assert.equal(sanitizeMobileOtpPastedDigits(undefined), '');
});

test('V280-M2: 60s OTP resend cooldown countdown math & calm Vietnamese cooldown label (0% and 0 forbidden terms)', () => {
  assert.equal(MOBILE_OTP_RESEND_COOLDOWN_SEC, 60);
  assert.equal(MOBILE_OTP_RESEND_COOLDOWN_MS, 60_000);

  const startMs = 100_000;
  const untilMs = startMs + MOBILE_OTP_RESEND_COOLDOWN_MS;

  assert.equal(computeMobileOtpResendRemainingSec(untilMs, startMs), 60);
  assert.equal(computeMobileOtpResendRemainingSec(untilMs, startMs + 15_000), 45);
  assert.equal(computeMobileOtpResendRemainingSec(untilMs, startMs + 59_100), 1);
  assert.equal(computeMobileOtpResendRemainingSec(untilMs, startMs + 60_000), 0);
  assert.equal(computeMobileOtpResendRemainingSec(untilMs, startMs + 75_000), 0);
  assert.equal(computeMobileOtpResendRemainingSec(0, startMs), 0);
  assert.equal(computeMobileOtpResendRemainingSec(null, startMs), 0);

  const activeLabel = formatMobileOtpResendCooldownLabelVi(42);
  const readyLabel = formatMobileOtpResendCooldownLabelVi(0);
  assert.equal(activeLabel, 'Gửi lại mã OTP sau 42 giây');
  assert.equal(readyLabel, 'Gửi lại mã OTP');

  for (const label of [activeLabel, readyLabel]) {
    assert.equal(label.includes('%'), false);
    assert.equal((label.match(EMOJI_RX) ?? []).length, 0);
    assert.deepEqual(scanTextForForbiddenUiTerms(label), []);
  }
});

test('V280-M3: buildMobileParentGateHoldAccessibilityValue exposes { min: 0, max: 100, now, text } with zero "%" symbols', () => {
  const idleVal = buildMobileParentGateHoldAccessibilityValue(0, PARENT_GATE_HOLD_MS);
  assert.deepEqual(idleVal, {
    min: 0,
    max: 100,
    now: 0,
    text: 'Chưa nhấn giữ, cần giữ liên tục 3 giây',
  });

  const halfVal = buildMobileParentGateHoldAccessibilityValue(1500, PARENT_GATE_HOLD_MS);
  assert.deepEqual(halfVal, {
    min: 0,
    max: 100,
    now: 50,
    text: 'Đang giữ 1.5 trên 3.0 giây',
  });

  const doneVal = buildMobileParentGateHoldAccessibilityValue(3000, PARENT_GATE_HOLD_MS);
  assert.deepEqual(doneVal, {
    min: 0,
    max: 100,
    now: 100,
    text: 'Đã giữ đủ 3 giây xác nhận',
  });

  const clampedNeg = buildMobileParentGateHoldAccessibilityValue(-250, PARENT_GATE_HOLD_MS);
  assert.equal(clampedNeg.now, 0);

  const clampedOver = buildMobileParentGateHoldAccessibilityValue(4800, PARENT_GATE_HOLD_MS);
  assert.equal(clampedOver.now, 100);

  for (const v of [idleVal, halfVal, doneVal, clampedNeg, clampedOver]) {
    assert.equal(v.text.includes('%'), false, `accessibilityValue.text must contain 0 "%": ${v.text}`);
    assert.equal((v.text.match(EMOJI_RX) ?? []).length, 0);
    assert.deepEqual(scanTextForForbiddenUiTerms(v.text), []);
  }
});

test('V280-M4: sortMobileStickerCatalogUnlockedFirst orders unlocked stickers ahead of locked placeholders without mutating STICKER_CATALOG', () => {
  const originalIds = STICKER_CATALOG.map(item => item.id);

  // Unlock sticker-08 and sticker-03 out-of-order while sticker-01 & sticker-02 are still locked
  const sorted = sortMobileStickerCatalogUnlockedFirst(
    STICKER_CATALOG,
    new Set(['sticker-08', 'sticker-03']),
  );

  assert.equal(sorted.length, STICKER_CATALOG.length);
  assert.equal(sorted[0]?.id, 'sticker-03');
  assert.equal(sorted[1]?.id, 'sticker-08');
  assert.equal(sorted[2]?.id, 'sticker-01');
  assert.equal(sorted[3]?.id, 'sticker-02');

  // Verify STICKER_CATALOG was not mutated in place
  assert.deepEqual(
    STICKER_CATALOG.map(item => item.id),
    originalIds,
  );
});

test('V280-M5: sortMobileStickerCatalogUnlockedFirst integrates cleanly with computeUnlockedStickerIds across 0, partial, and all-12 unlocked states', () => {
  const noneUnlocked = computeUnlockedStickerIds(0, []);
  const sortedNone = sortMobileStickerCatalogUnlockedFirst(STICKER_CATALOG, noneUnlocked);
  assert.deepEqual(
    sortedNone.map(s => s.id),
    STICKER_CATALOG.map(s => s.id),
  );

  const mixedUnlocked = computeUnlockedStickerIds(2, ['sticker-10']);
  const sortedMixed = sortMobileStickerCatalogUnlockedFirst(STICKER_CATALOG, mixedUnlocked);
  assert.deepEqual(
    sortedMixed.slice(0, 3).map(s => s.id),
    ['sticker-01', 'sticker-02', 'sticker-10'],
  );
  assert.equal(sortedMixed[3]?.id, 'sticker-03');

  const allUnlocked = computeUnlockedStickerIds(12, []);
  const sortedAll = sortMobileStickerCatalogUnlockedFirst(STICKER_CATALOG, allUnlocked);
  assert.equal(sortedAll.length, 12);
  assert.equal(sortedAll[0]?.id, 'sticker-01');
  assert.equal(sortedAll[11]?.id, 'sticker-12');
});

test('V280-M6: buildMobileG3StoryRhythmEncouragement syncs warm 3-beat phrase/story rhythm encouragement with 0%, 0 digits, 0 emojis, and 0 forbidden terms', () => {
  const storyLine = 'Chim Chích nhảy qua cầu lá sen hồng';

  const slowBullseye = buildMobileG3StoryRhythmEncouragement({
    targetText: storyLine,
    outcome: 'BULLSEYE',
    paceBand: 'SLOW',
  });
  const naturalBullseye = buildMobileG3StoryRhythmEncouragement({
    targetText: storyLine,
    outcome: 'BULLSEYE',
    paceBand: 'NATURAL',
  });
  const fastBullseye = buildMobileG3StoryRhythmEncouragement({
    targetText: storyLine,
    outcome: 'BULLSEYE',
    paceBand: 'FAST',
  });
  const closeHit = buildMobileG3StoryRhythmEncouragement({
    targetText: storyLine,
    outcome: 'CLOSE_HIT',
  });
  const effortRetry = buildMobileG3StoryRhythmEncouragement({
    targetText: storyLine,
    outcome: 'EFFORT_RETRY',
  });
  const noSpeech = buildMobileG3StoryRhythmEncouragement({
    targetText: storyLine,
    outcome: 'NO_SPEECH',
  });

  assert.notEqual(slowBullseye, fastBullseye);
  assert.ok(effortRetry.includes('nhịp mở, nhịp nối và nhịp ngân'));

  for (const msg of [
    slowBullseye,
    naturalBullseye,
    fastBullseye,
    closeHit,
    effortRetry,
    noSpeech,
  ]) {
    assert.equal(msg.includes('%'), false, `Unexpected "%" in G3 rhythm message: ${msg}`);
    assert.equal(/\d/.test(msg), false, `Unexpected numeric digit in G3 rhythm message: ${msg}`);
    assert.equal((msg.match(EMOJI_RX) ?? []).length, 0, `Unexpected emoji in: ${msg}`);
    assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(msg), []);
    assert.deepEqual(scanTextForForbiddenUiTerms(msg), []);
  }
});

test('V280-M7: formatMobileVoiceAiOutcomeCheer preserves 2-arg backward compatibility and activates G3 rhythm sync on >=3-syllable story lines', () => {
  assert.equal(formatMobileVoiceAiOutcomeCheer('BULLSEYE', 'G1'), GAME_MESSAGES.exactCelebrationG1);
  assert.equal(formatMobileVoiceAiOutcomeCheer('BULLSEYE', 'G2'), GAME_MESSAGES.exactCelebrationG2);
  assert.equal(formatMobileVoiceAiOutcomeCheer('BULLSEYE', 'G3'), GAME_MESSAGES.exactCelebrationG3);
  assert.equal(formatMobileVoiceAiOutcomeCheer('CLOSE_HIT', 'G3'), GAME_MESSAGES.closeEncouragement);

  // 2-syllable G3 target keeps standard G3 celebration
  assert.equal(
    formatMobileVoiceAiOutcomeCheer('BULLSEYE', 'G3', { targetText: 'nón lá' }),
    GAME_MESSAGES.exactCelebrationG3,
  );

  // >= 3-syllable G3 story target activates warm rhythm encouragement
  const storyRetry = formatMobileVoiceAiOutcomeCheer('EFFORT_RETRY', 'G3', {
    targetText: 'Bé đội nón lá ra đồng',
  });
  assert.ok(storyRetry.includes('nhịp mở, nhịp nối và nhịp ngân'));
});

test('V280-M8: ui-kit.tsx static source contract for OTP resend cooldown, paste-friendly maxLength, ParentGate hold accessibilityValue, and unlocked-first StickerAlbumCard (>=48dp)', () => {
  const mobileRoot = resolveMobileRootDir();
  const uiKitSrc = fs.readFileSync(path.join(mobileRoot, 'src/components/ui-kit.tsx'), 'utf8');

  assert.equal(TOUCH_TARGET_TOKENS.adultAndroidMinDp, 48);

  for (const requiredToken of [
    'testID="mobile.otp.resendCooldown"',
    'sanitizeMobileOtpPastedDigits',
    'computeMobileOtpResendRemainingSec',
    'formatMobileOtpResendCooldownLabelVi',
    'MOBILE_OTP_RESEND_COOLDOWN_SEC',
    'MOBILE_OTP_RESEND_COOLDOWN_MS',
    'maxLength={18}',
    'accessibilityValue={buildMobileParentGateHoldAccessibilityValue(',
    'sortMobileStickerCatalogUnlockedFirst(STICKER_CATALOG, unlockedSet)',
  ]) {
    assert.ok(
      uiKitSrc.includes(requiredToken),
      `ui-kit.tsx missing required v2.8.0 token: ${requiredToken}`,
    );
  }

  for (const m of uiKitSrc.matchAll(/minHeight:\s*(\d+)/g)) {
    assert.ok(Number(m[1]) >= 48, `ui-kit.tsx has sub-48dp minHeight: ${m[1]}`);
  }
});

test('V280-M9: ui-kit.tsx & speech-games-logic.ts v2.8.0 section contain zero "%" characters', () => {
  const mobileRoot = resolveMobileRootDir();
  const uiKitSrc = fs.readFileSync(path.join(mobileRoot, 'src/components/ui-kit.tsx'), 'utf8');
  const gamesLogicSrc = fs.readFileSync(
    path.join(mobileRoot, 'src/components/speech-games-logic.ts'),
    'utf8',
  );

  assert.equal(uiKitSrc.includes('%'), false, 'ui-kit.tsx must contain zero "%" characters');

  const v28Idx = gamesLogicSrc.indexOf('MOBILE_OTP_RESEND_COOLDOWN_SEC');
  assert.ok(v28Idx > 0);
  assert.equal(
    gamesLogicSrc.slice(v28Idx).includes('%'),
    false,
    'speech-games-logic.ts v2.8.0 section must contain zero "%" characters',
  );
});

test('V280-M10: ui-kit.tsx & speech-games-logic.ts pass Zero-PII, 0 node:*, 0 emojis, and 0 forbidden UI terms', () => {
  const mobileRoot = resolveMobileRootDir();
  const uiKitSrc = fs.readFileSync(path.join(mobileRoot, 'src/components/ui-kit.tsx'), 'utf8');
  const gamesLogicSrc = fs.readFileSync(
    path.join(mobileRoot, 'src/components/speech-games-logic.ts'),
    'utf8',
  );

  for (const [label, src] of [
    ['ui-kit.tsx', uiKitSrc],
    ['speech-games-logic.ts', gamesLogicSrc],
  ] as const) {
    assert.equal((src.match(EMOJI_RX) ?? []).length, 0, `${label} must contain zero raw emojis`);
    assert.equal(/from\s+['"]node:/.test(src), false, `${label} must not import node:* in runtime`);
    assert.equal(
      /AsyncStorage|SecureStore|localStorage/.test(src),
      false,
      `${label} must not use AsyncStorage/SecureStore/localStorage`,
    );
    assert.deepEqual(scanTextForForbiddenUiTerms(src), []);
  }
});
