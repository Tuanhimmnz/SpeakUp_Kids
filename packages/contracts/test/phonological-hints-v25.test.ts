import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PHONOLOGICAL_HINT_DISCLAIMER,
  buildVietnamesePhonologicalCompanionHint,
  selectCompanionDisplayTips,
  type CodaFocusPair,
} from '../src/phonological-hints.js';
import {
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
} from '../src/ui-guardrails.js';

function assertHintClean(hint: ReturnType<typeof buildVietnamesePhonologicalCompanionHint>) {
  assert.equal(hint.audience, 'ADULT_COMPANION_ONLY');
  assert.equal(hint.calibrated, false);
  assert.equal(hint.nonDiagnostic, true);
  assert.equal(hint.disclaimer, PHONOLOGICAL_HINT_DISCLAIMER);

  const allStrings = [
    hint.disclaimer,
    ...hint.consonantFocuses.map(item => item.tip),
    ...hint.codaFocuses.map(item => item.tip),
    ...hint.toneFocuses.map(item => item.tip),
    ...hint.regionalDialectNotes.map(item => item.tip),
    ...(hint.dialectGuidance ? [hint.dialectGuidance] : []),
    ...(hint.learnerProfileGuidance ? [hint.learnerProfileGuidance] : []),
    ...hint.coachingTips,
  ];

  for (const text of allStrings) {
    assert.equal(text.includes('%'), false, `Unexpected percent symbol in: ${text}`);
    assert.deepEqual(scanTextForForbiddenUiTerms(text), [], `Forbidden UI term in: ${text}`);
    assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(text), [], `Forbidden child term in: ${text}`);
  }
}

test('V25-HINTS-01: covers all 4 final-coda pairs (-n/-ng, -t/-c, -m/-p, -nh/-ch) and tracks observedCoda', () => {
  const cases: Array<{
    targetText: string;
    observedTranscript: string;
    expectedPair: CodaFocusPair;
    expectedCoda: string;
    expectedObservedCoda: string;
  }> = [
    {
      targetText: 'bàn',
      observedTranscript: 'bàng',
      expectedPair: '-n / -ng',
      expectedCoda: 'n',
      expectedObservedCoda: 'ng',
    },
    {
      targetText: 'hạt',
      observedTranscript: 'hạc',
      expectedPair: '-t / -c',
      expectedCoda: 't',
      expectedObservedCoda: 'c',
    },
    {
      targetText: 'đẹp',
      observedTranscript: 'đẹm',
      expectedPair: '-m / -p',
      expectedCoda: 'p',
      expectedObservedCoda: 'm',
    },
    {
      targetText: 'bánh',
      observedTranscript: 'bách',
      expectedPair: '-nh / -ch',
      expectedCoda: 'nh',
      expectedObservedCoda: 'ch',
    },
    {
      targetText: 'cơm',
      observedTranscript: 'cơ',
      expectedPair: '-m / -p',
      expectedCoda: 'm',
      expectedObservedCoda: '',
    },
  ];

  for (const item of cases) {
    const hint = buildVietnamesePhonologicalCompanionHint({
      targetText: item.targetText,
      observedTranscript: item.observedTranscript,
      audience: 'ADULT_COMPANION_ONLY',
    });
    assertHintClean(hint);
    assert.equal(hint.codaFocuses.length, 1);
    assert.equal(hint.codaFocuses[0]?.pair, item.expectedPair);
    assert.equal(hint.codaFocuses[0]?.coda, item.expectedCoda);
    assert.equal(hint.codaFocuses[0]?.observedCoda, item.expectedObservedCoda);
    assert.ok(hint.coachingTips.includes(hint.codaFocuses[0]!.tip));
  }
});

test('V25-HINTS-02: emits Northern back-rounded lip-rounding cues for -ong/-ông/-ung & -oc/-ôc/-uc vs -on/-ôn/-un & -ot/-ôt/-ut', () => {
  const songHint = buildVietnamesePhonologicalCompanionHint({
    targetText: 'dòng sông',
    observedTranscript: 'dòn sôn',
  });
  assertHintClean(songHint);
  assert.equal(songHint.codaFocuses.length, 2);
  assert.ok(songHint.codaFocuses[0]?.tip.includes('-ong / -ông / -ung'));
  assert.ok(songHint.codaFocuses[0]?.tip.includes('tròn'));
  assert.equal(songHint.codaFocuses[0]?.observedCoda, 'n');

  const bunHint = buildVietnamesePhonologicalCompanionHint({
    targetText: 'bùn non',
    observedTranscript: 'bùng nong',
  });
  assertHintClean(bunHint);
  assert.ok(bunHint.codaFocuses[0]?.tip.includes('-on / -ôn / -un'));
  assert.equal(bunHint.codaFocuses[0]?.observedCoda, 'ng');

  const hocTotHint = buildVietnamesePhonologicalCompanionHint({
    targetText: 'học tốt',
    observedTranscript: 'họt tốc',
  });
  assertHintClean(hocTotHint);
  assert.ok(hocTotHint.codaFocuses[0]?.tip.includes('-oc / -ôc / -uc'));
  assert.equal(hocTotHint.codaFocuses[0]?.observedCoda, 't');
  assert.ok(hocTotHint.codaFocuses[1]?.tip.includes('-ot / -ôt / -ut'));
  assert.equal(hocTotHint.codaFocuses[1]?.observedCoda, 'c');

  // Non-back-rounded "-ang" uses standard velar tip without false lip-rounding instruction
  const sangHint = buildVietnamesePhonologicalCompanionHint({ targetText: 'ánh sáng' });
  assertHintClean(sangHint);
  const sangNg = sangHint.codaFocuses.find(c => c.syllable === 'sáng');
  assert.ok(sangNg);
  assert.equal(sangNg.tip.includes('-ong / -ông / -ung'), false);
});

test('V25-HINTS-03: expands ToneFocusHint with checked-stop sắc / nặng tips (-p/-t/-c/-ch) without affecting open tones', () => {
  const checkedHint = buildVietnamesePhonologicalCompanionHint({
    targetText: 'hạt thóc đẹp mắt',
    observedTranscript: 'hát thọc đép mặt',
  });
  assertHintClean(checkedHint);
  assert.equal(checkedHint.toneFocuses.length, 4);

  const hatTone = checkedHint.toneFocuses[0]!;
  assert.equal(hatTone.pair, 'thanh sắc / thanh nặng');
  assert.equal(hatTone.tone, 'nặng');
  assert.equal(hatTone.coda, 't');
  assert.equal(hatTone.observedTone, 'sắc');

  const thocTone = checkedHint.toneFocuses[1]!;
  assert.equal(thocTone.pair, 'thanh sắc / thanh nặng');
  assert.equal(thocTone.tone, 'sắc');
  assert.equal(thocTone.coda, 'c');
  assert.equal(thocTone.observedTone, 'nặng');

  const machHint = buildVietnamesePhonologicalCompanionHint({ targetText: 'cuốn sách' });
  assertHintClean(machHint);
  assert.equal(machHint.toneFocuses.length, 1);
  assert.equal(machHint.toneFocuses[0]?.coda, 'ch');
  assert.equal(machHint.toneFocuses[0]?.tone, 'sắc');
});

test('V25-HINTS-04: supports dialectMode & ETHNIC_MINORITY learnerProfile guidance + 6 everyday child lexical pairs (deduped)', () => {
  for (const mode of ['STANDARD_SCHOOL', 'NORTH_HOME', 'CENTRAL_HOME', 'SOUTH_HOME'] as const) {
    const hint = buildVietnamesePhonologicalCompanionHint({
      targetText: 'ngủ ngon',
      dialectMode: mode,
      learnerProfile: 'ETHNIC_MINORITY',
    });
    assertHintClean(hint);
    assert.equal(hint.dialectMode, mode);
    assert.equal(hint.learnerProfile, 'ETHNIC_MINORITY');
    assert.ok(hint.dialectGuidance && hint.dialectGuidance.length > 20);
    assert.ok(hint.learnerProfileGuidance && hint.learnerProfileGuidance.length > 20);
    assert.ok(hint.coachingTips.includes(hint.dialectGuidance!));
    assert.ok(hint.coachingTips.includes(hint.learnerProfileGuidance!));
    const display = selectCompanionDisplayTips(hint, 6);
    assert.ok(display.length >= 2);
  }

  // NORTH_STANDARD leaves learnerProfileGuidance null (zero noise)
  const stdHint = buildVietnamesePhonologicalCompanionHint({
    targetText: 'con cá',
    learnerProfile: 'NORTH_STANDARD',
  });
  assertHintClean(stdHint);
  assert.equal(stdHint.learnerProfileGuidance, null);
  assert.equal(stdHint.dialectGuidance, null);

  const lexicalCases: Array<[string, string]> = [
    ['cái chăn ấm', 'cái chăn / cái mền'],
    ['cái mền nhỏ', 'cái chăn / cái mền'],
    ['đôi tất mới', 'đôi tất / đôi vớ'],
    ['đôi vớ xinh', 'đôi tất / đôi vớ'],
    ['rau mùi thơm', 'rau mùi / ngò rí'],
    ['lá ngò rí', 'rau mùi / ngò rí'],
    ['cái phích nước', 'cái phích / bình thủy'],
    ['bình thủy ấm', 'cái phích / bình thủy'],
    ['quả ổi chín', 'quả ổi / trái ổi'],
    ['trái ổi giòn', 'quả ổi / trái ổi'],
    ['củ lạc rang', 'hạt lạc / đậu phộng'],
    ['đậu phộng rang', 'hạt lạc / đậu phộng'],
  ];

  for (const [phrase, expectedPair] of lexicalCases) {
    const hint = buildVietnamesePhonologicalCompanionHint({ targetText: phrase });
    assertHintClean(hint);
    const matches = hint.regionalDialectNotes.filter(n => n.pair === expectedPair);
    assert.equal(matches.length, 1, `Expected single deduped match "${expectedPair}" for "${phrase}"`);
  }

  // Ensure "củ lạc" / "đậu phộng" produces exactly 1 peanut regional note (zero duplicate entries)
  const cuLacHint = buildVietnamesePhonologicalCompanionHint({
    targetText: 'củ lạc',
    acceptedAnswers: ['củ lạc', 'đậu phộng'],
  });
  assertHintClean(cuLacHint);
  assert.equal(cuLacHint.regionalDialectNotes.length, 1);
  assert.ok(cuLacHint.regionalDialectNotes[0]?.variants.includes('củ lạc'));
  assert.ok(cuLacHint.regionalDialectNotes[0]?.variants.includes('đậu phộng'));
});
