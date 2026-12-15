import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  CANONICAL_PHONEME_GROUPS_10,
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
} from '@speakup/contracts';
import {
  MOBILE_CANONICAL_PAIR_DISPLAY_LABELS,
  PARENT_GATE_HOLD_MS,
  buildMobileAdultCompanionViewData,
  createMobileParentGateState,
  evaluateMobileParentGateHoldAndMath,
  formatMobileFocusPairChipVi,
  formatMobileFocusPairsLabelVi,
  resolveMobileBackgroundLockTransition,
  resolveMobileOpenAdultSettingsTransition,
} from './components/ui-kit-logic';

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

test('V270-M1: resolveMobileOpenAdultSettingsTransition requires ParentGatePrompt (3s hold + Vietnamese word-math) whenever childConsentActive=true', () => {
  const activeChildTap = resolveMobileOpenAdultSettingsTransition({
    childConsentActive: true,
  });
  assert.deepEqual(activeChildTap, {
    adultSectionUnlocked: false,
    parentGateOpen: true,
  });

  const unconsentedTap = resolveMobileOpenAdultSettingsTransition({
    childConsentActive: false,
  });
  assert.deepEqual(unconsentedTap, {
    adultSectionUnlocked: true,
    parentGateOpen: false,
  });

  // Verify 3s hold + math enforcement on ParentGatePrompt state machine
  assert.equal(PARENT_GATE_HOLD_MS, 3000);
  const gate0 = createMobileParentGateState(20261216);
  const shortHold = evaluateMobileParentGateHoldAndMath(
    gate0,
    String(gate0.answer),
    1200,
    10_000,
  );
  assert.equal(shortHold.unlocked, false);

  const wrongMathFullHold = evaluateMobileParentGateHoldAndMath(
    gate0,
    String(gate0.answer + 5),
    3100,
    11_000,
  );
  assert.equal(wrongMathFullHold.unlocked, false);

  const validUnlock = evaluateMobileParentGateHoldAndMath(
    wrongMathFullHold.challenge,
    String(wrongMathFullHold.challenge.answer),
    3050,
    12_000,
  );
  assert.equal(validUnlock.unlocked, true);
  assert.equal(validUnlock.isLocked, false);
});

test('V270-M2: resolveMobileBackgroundLockTransition deterministically re-locks adultSectionUnlocked and closes parentGateOpen when AppState leaves active', () => {
  assert.deepEqual(
    resolveMobileBackgroundLockTransition({
      nextAppState: 'background',
      childConsentActive: true,
    }),
    {
      adultSectionUnlocked: false,
      parentGateOpen: false,
    },
  );
  assert.deepEqual(
    resolveMobileBackgroundLockTransition({
      nextAppState: 'inactive',
      childConsentActive: true,
    }),
    {
      adultSectionUnlocked: false,
      parentGateOpen: false,
    },
  );
  assert.deepEqual(
    resolveMobileBackgroundLockTransition({
      nextAppState: 'background',
      childConsentActive: false,
    }),
    {
      adultSectionUnlocked: false,
      parentGateOpen: false,
    },
  );
});

test('V270-M3: App.tsx static security audit proves open-adult-settings-button never calls setAdultSectionUnlocked(true) directly and routes through ParentGatePrompt', () => {
  const mobileRoot = resolveMobileRootDir();
  const appSrc = fs.readFileSync(path.join(mobileRoot, 'App.tsx'), 'utf8');

  const btnStart = appSrc.indexOf('testID="open-adult-settings-button"');
  assert.ok(btnStart > 0, 'App.tsx must contain open-adult-settings-button');
  const btnEnd = appSrc.indexOf('/>', btnStart);
  assert.ok(btnEnd > btnStart);
  const openBtnBlock = appSrc.slice(btnStart, btnEnd + 2);

  assert.equal(
    openBtnBlock.includes('setAdultSectionUnlocked(true)'),
    false,
    'open-adult-settings-button MUST NOT bypass ParentGatePrompt via setAdultSectionUnlocked(true)',
  );
  assert.equal(
    openBtnBlock.includes('resolveMobileOpenAdultSettingsTransition'),
    true,
    'open-adult-settings-button must compute gate transition via resolveMobileOpenAdultSettingsTransition',
  );
  assert.equal(
    openBtnBlock.includes('setParentGateOpen(gateTransition.parentGateOpen)'),
    true,
    'open-adult-settings-button must open ParentGatePrompt',
  );

  // Verify setAdultSectionUnlocked(true) appears ONLY inside ParentGatePrompt onVerified
  const allDirectUnlocks = [...appSrc.matchAll(/setAdultSectionUnlocked\(true\)/g)];
  assert.equal(
    allDirectUnlocks.length,
    1,
    'setAdultSectionUnlocked(true) must exist exclusively inside ParentGatePrompt.onVerified',
  );
  const gateIdx = appSrc.indexOf('<ParentGatePrompt');
  const unlockIdx = allDirectUnlocks[0]!.index!;
  assert.ok(
    gateIdx > 0 && unlockIdx > gateIdx && unlockIdx - gateIdx < 260,
    'The sole setAdultSectionUnlocked(true) call must reside inside <ParentGatePrompt onVerified={...} />',
  );
});

test('V270-M4: formatMobileFocusPairChipVi & formatMobileFocusPairsLabelVi format all 10 canonical phoneme contrast groups in friendly Vietnamese with 0% and 0 forbidden terms', () => {
  for (const grp of CANONICAL_PHONEME_GROUPS_10) {
    const label = formatMobileFocusPairChipVi(grp);
    assert.ok(label.length >= 6, `Expected friendly Vietnamese label for ${grp}`);
    assert.equal(label, MOBILE_CANONICAL_PAIR_DISPLAY_LABELS[grp]);
    assert.equal(label.includes('%'), false);
    assert.equal(label.toLocaleLowerCase('vi-VN').includes('dân tộc'), false);
    assert.equal((label.match(EMOJI_RX) ?? []).length, 0);
    assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(label), []);
    assert.deepEqual(scanTextForForbiddenUiTerms(label), []);
  }

  assert.equal(formatMobileFocusPairChipVi('-n/-ng'), 'Âm cuối -N / -NG');
  assert.equal(formatMobileFocusPairChipVi('nh/ch'), 'Âm cuối -NH / -CH');
  assert.equal(formatMobileFocusPairsLabelVi([]), '');
  assert.equal(formatMobileFocusPairsLabelVi(null), '');
  assert.equal(
    formatMobileFocusPairsLabelVi(['l/n', 'n/ng', 'l/n', 'hỏi/ngã']),
    'Âm đầu L / N · Âm cuối -N / -NG · Thanh Hỏi / Ngã',
  );
});

test('V270-M5: buildMobileAdultCompanionViewData enforces adultSectionUnlocked & childConsentActive privacy gates', () => {
  assert.equal(
    buildMobileAdultCompanionViewData({
      targetText: 'con sóc',
      adultSectionUnlocked: false,
      childConsentActive: true,
    }),
    null,
  );
  assert.equal(
    buildMobileAdultCompanionViewData({
      targetText: 'con sóc',
      adultSectionUnlocked: true,
      childConsentActive: false,
    }),
    null,
  );
  assert.equal(
    buildMobileAdultCompanionViewData({
      targetText: '   ',
      adultSectionUnlocked: true,
      childConsentActive: true,
    }),
    null,
  );
});

test('V270-M6: buildMobileAdultCompanionViewData exposes codaFocuses & codaBadges across -n/-ng, -t/-c, -m/-p, and -nh/-ch', () => {
  const cases = [
    { word: 'cái bàn', expectedBadge: 'Âm cuối -n / -ng' },
    { word: 'con sóc', expectedBadge: 'Âm cuối -t / -c' },
    { word: 'con tôm', expectedBadge: 'Âm cuối -m / -p' },
    { word: 'bánh chưng', expectedBadge: 'Âm cuối -nh / -ch' },
  ] as const;

  for (const item of cases) {
    const view = buildMobileAdultCompanionViewData({
      targetText: item.word,
      adultSectionUnlocked: true,
      childConsentActive: true,
    });
    assert.ok(view !== null);
    assert.ok(view.hint.codaFocuses.length >= 1, `Expected codaFocuses for "${item.word}"`);
    assert.ok(
      view.codaBadges.includes(item.expectedBadge),
      `Expected badge "${item.expectedBadge}" in [${view.codaBadges.join(', ')}] for "${item.word}"`,
    );
    for (const tip of view.displayTips) {
      assert.equal(tip.includes('%'), false);
      assert.equal((tip.match(EMOJI_RX) ?? []).length, 0);
      assert.deepEqual(scanTextForForbiddenUiTerms(tip), []);
    }
  }
});

test('V270-M7: buildMobileAdultCompanionViewData forwards dialectMode (SOUTH_HOME / CENTRAL_HOME) and learnerProfile (ETHNIC_MINORITY) cleanly', () => {
  const view = buildMobileAdultCompanionViewData({
    targetText: 'cái bàn gỗ',
    dialectMode: 'SOUTH_HOME',
    learnerProfile: 'ETHNIC_MINORITY',
    adultSectionUnlocked: true,
    childConsentActive: true,
  });
  assert.ok(view !== null);
  assert.equal(view.hint.dialectMode, 'SOUTH_HOME');
  assert.equal(view.hint.learnerProfile, 'ETHNIC_MINORITY');
  assert.ok(
    typeof view.hint.dialectGuidance === 'string' && view.hint.dialectGuidance.length > 15,
    'Expected respectful SOUTH_HOME dialectGuidance note',
  );
  assert.ok(
    typeof view.hint.learnerProfileGuidance === 'string' &&
      view.hint.learnerProfileGuidance.length > 15,
    'Expected ETHNIC_MINORITY learnerProfileGuidance note',
  );

  for (const note of [view.hint.dialectGuidance!, view.hint.learnerProfileGuidance!]) {
    assert.equal(note.includes('%'), false);
    assert.equal((note.match(EMOJI_RX) ?? []).length, 0);
    assert.deepEqual(scanTextForForbiddenUiTerms(note), []);
  }
});

test('V270-M8: buildMobileAdultCompanionViewData surfaces v2.5.0 child regional lexical notes (cái chăn, đôi tất, quả ổi, rau mùi)', () => {
  for (const word of ['cái chăn ấm', 'đôi tất nhỏ', 'quả ổi chín', 'rau mùi thơm']) {
    const view = buildMobileAdultCompanionViewData({
      targetText: word,
      adultSectionUnlocked: true,
      childConsentActive: true,
    });
    assert.ok(view !== null);
    assert.ok(
      view.hint.regionalDialectNotes.length >= 1,
      `Expected regionalDialectNotes for "${word}"`,
    );
    const tip = view.hint.regionalDialectNotes[0]!.tip;
    assert.equal(tip.includes('%'), false);
    assert.deepEqual(scanTextForForbiddenUiTerms(tip), []);
  }
});

test('V270-M9: App.tsx wires dialectMode, learnerProfile, codaBadges, and formatMobileFocusPairsLabelVi across child & adult headers', () => {
  const mobileRoot = resolveMobileRootDir();
  const appSrc = fs.readFileSync(path.join(mobileRoot, 'App.tsx'), 'utf8');

  for (const requiredToken of [
    'buildMobileAdultCompanionViewData({',
    'dialectMode: child?.dialectMode ?? null',
    'learnerProfile: child?.learnerProfile ?? null',
    "testID={'mobile.adult.companion-coda-badge.' + idx}",
    'testID="mobile.adult.companion-dialect-note"',
    'testID="mobile.adult.companion-learner-note"',
    'formatMobileFocusPairsLabelVi(child.focusPhonemePairs)',
    'resolveMobileBackgroundLockTransition',
  ]) {
    assert.ok(
      appSrc.includes(requiredToken),
      `App.tsx missing required v2.7.0 token: ${requiredToken}`,
    );
  }

  assert.equal(
    appSrc.includes("child.focusPhonemePairs.join(', ')"),
    false,
    'App.tsx must replace raw focusPhonemePairs.join(", ") with formatMobileFocusPairsLabelVi',
  );
});

test('V270-M10: ui-kit-logic.ts & App.tsx pass Zero-PII, 0 node:*, 0 emojis, and 0 forbidden UI terms', () => {
  const mobileRoot = resolveMobileRootDir();
  const uiKitLogicSrc = fs.readFileSync(
    path.join(mobileRoot, 'src/components/ui-kit-logic.ts'),
    'utf8',
  );
  const appSrc = fs.readFileSync(path.join(mobileRoot, 'App.tsx'), 'utf8');

  assert.equal(uiKitLogicSrc.includes('%'), false, 'ui-kit-logic.ts must contain zero "%" symbols');
  assert.equal(
    uiKitLogicSrc.toLocaleLowerCase('vi-VN').includes('dân tộc'),
    false,
    'ui-kit-logic.ts must contain zero "dân tộc" labels',
  );

  for (const [label, src] of [
    ['ui-kit-logic.ts', uiKitLogicSrc],
    ['App.tsx', appSrc],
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
