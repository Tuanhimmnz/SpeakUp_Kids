import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AdminExerciseInput,
  analyzeVietnameseSyllable,
  analyzeVietnameseText,
  analyzeVietnameseUtteranceAlignment,
  buildVietnamesePhonologicalCompanionHint,
  canonicalizeVietnameseSyllableOrthography,
  canonicalizeVietnameseTextOrthography,
  computeEncouragingAiScore,
  deriveLnMinimalFoil,
  evaluateTranscript,
  isTrueVietnameseMinimalPair,
  normalizeVietnameseText,
  validateContentItem,
} from '../src/index.js';

const ORTHOGRAPHY_EQUIVALENCE_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['hòa bình', 'hoà bình'],
  ['óe', 'oé'],
  ['ủy ban', 'uỷ ban'],
  ['khỏe mạnh', 'khoẻ mạnh'],
  ['thúy kiều', 'thuý kiều'],
  ['thủy thủ', 'thuỷ thủ'],
  ['quý giá', 'qúy gía'],
  ['quả quýt', 'qủa qúyt'],
  ['xoài chín', 'xòai chín'],
  ['khúc khuỷu', 'khúc khủyu'],
  ['quỵu gối', 'qụyu gối'],
  ['thuở nhỏ', 'thủơ nhỏ'],
  ['phố huế', 'phố húê'],
  ['linh hoạt', 'linh họat'],
];

test('V22-ORTHO-01: old-vs-new diacritic placement & misplaced onset/triphthong tones canonicalize identically', () => {
  for (const [a, b] of ORTHOGRAPHY_EQUIVALENCE_PAIRS) {
    const parsedA = analyzeVietnameseText(a);
    const parsedB = analyzeVietnameseText(b);
    assert.equal(parsedA.valid, true, `Expected valid analysis for "${a}"`);
    assert.equal(parsedB.valid, true, `Expected valid analysis for "${b}"`);
    assert.deepEqual(parsedA.initials, parsedB.initials, `Initials mismatch: ${a} vs ${b}`);
    assert.deepEqual(parsedA.rhymes, parsedB.rhymes, `Rhymes mismatch: ${a} vs ${b}`);
    assert.deepEqual(parsedA.tones, parsedB.tones, `Tones mismatch: ${a} vs ${b}`);

    const canonA = canonicalizeVietnameseTextOrthography(a);
    const canonB = canonicalizeVietnameseTextOrthography(b);
    assert.equal(canonA, canonB, `Canonical mismatch: "${a}" (${canonA}) vs "${b}" (${canonB})`);

    const evalAB = evaluateTranscript({
      transcript: a,
      acceptedAnswers: [b],
      recognitionConfidence: 0.96,
    });
    assert.equal(evalAB.feedbackCode, 'TARGET_MATCHED', `evaluateTranscript(${a} -> [${b}])`);
    assert.equal(evalAB.eligible, true);

    const evalBA = evaluateTranscript({
      transcript: b,
      acceptedAnswers: [a],
      recognitionConfidence: 0.96,
    });
    assert.equal(evalBA.feedbackCode, 'TARGET_MATCHED', `evaluateTranscript(${b} -> [${a}])`);
    assert.equal(evalBA.eligible, true);

    const alignViaAccepted = analyzeVietnameseUtteranceAlignment(
      'chim bồ câu',
      b,
      '7-8',
      ['chim bồ câu', a],
    );
    assert.equal(
      alignViaAccepted.overallOutcome,
      'BULLSEYE',
      `Expected BULLSEYE via acceptedAnswers for "${b}" against "${a}"`,
    );
    assert.equal(alignViaAccepted.focusVerdict, 'TARGET_HEARD');

    const scoreAB = computeEncouragingAiScore({
      jobStatus: 'COMPLETED',
      feedbackCode: null,
      targetText: a,
      acceptedAnswers: [a],
      transcript: b,
      speechDetected: true,
    });
    assert.equal(
      scoreAB.pointsOutOf10,
      10,
      `Expected 10/10 score for "${b}" against "${a}", got ${scoreAB.pointsOutOf10}`,
    );

    const hint = buildVietnamesePhonologicalCompanionHint({
      targetText: a,
      acceptedAnswers: [a],
      observedTranscript: b,
    });
    assert.equal(hint.disclaimer.length > 0, true);
    assert.equal(
      hint.toneFocuses.every(tf => tf.observedTone === undefined),
      true,
      `Expected no tone mismatch focus for "${b}" against "${a}"`,
    );
    assert.equal(
      hint.consonantFocuses.every(cf => cf.observedInitial === undefined),
      true,
      `Expected no consonant mismatch focus for "${b}" against "${a}"`,
    );
  }
});

test('V22-ORTHO-02: "gì" (huyền) vs "gi" (ngang) and distinct tones NEVER collapse', () => {
  assert.notEqual(
    canonicalizeVietnameseSyllableOrthography('gì'),
    canonicalizeVietnameseSyllableOrthography('gi'),
  );
  assert.equal(canonicalizeVietnameseSyllableOrthography('gì'), 'gì');
  assert.equal(canonicalizeVietnameseSyllableOrthography('gi'), 'gi');
  assert.equal(analyzeVietnameseSyllable('gì').tone, 'huyền');
  assert.equal(analyzeVietnameseSyllable('gi').tone, 'ngang');

  const evalGi = evaluateTranscript({
    transcript: 'gi',
    acceptedAnswers: ['gì'],
    recognitionConfidence: 0.99,
  });
  assert.equal(evalGi.feedbackCode, 'NEEDS_REVIEW');
  assert.equal(evalGi.eligible, false);

  assert.equal(isTrueVietnameseMinimalPair('cái gì', 'cái gi', 'tone'), true);
  assert.equal(isTrueVietnameseMinimalPair('hòa bình', 'hoà bình', 'tone'), false);

  // Backwards-compatibility: normalizeVietnameseText preserves authored spelling
  assert.equal(normalizeVietnameseText('quýt'), 'quýt');
  assert.equal(normalizeVietnameseText('hoà bình'), 'hoà bình');
  assert.equal(normalizeVietnameseText('hòa bình'), 'hòa bình');
});

test('V22-ORTHO-03: minimal-pair carrier syllables & validateContentItem / AdminExerciseInput handle òa/oà cleanly', () => {
  assert.equal(isTrueVietnameseMinimalPair('bé hoà làm', 'bé hòa nàm', 'l/n'), true);
  const derived = deriveLnMinimalFoil('bé hoà làm', 'bé hòa nàm');
  assert.ok(derived);
  assert.equal(derived.isTrueMinimalPair, true);
  assert.equal(derived.focusIndex, 2);

  const parsedAdmin = AdminExerciseInput.parse({
    title: 'Tàu hỏa',
    targetText: 'tàu hỏa',
    acceptedAnswers: ['tàu hoả'],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    ageBands: ['4-6'],
    modelAudio: '/audio/test.wav',
    promptImage: null,
    mediaLicense: 'CC0-1.0',
    mediaSource: 'Internal studio',
  });
  assert.equal(parsedAdmin.targetText, 'tàu hỏa');

  const contentValid = validateContentItem({
    targetText: 'tàu hỏa',
    acceptedAnswers: ['tàu hoả'],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    ageBands: ['4-6'],
    modelAudio: 'content/v1/tau-hoa.ogg',
    modelAudioDurationMs: 1200,
    source: 'curated-core-v1',
    licenseId: 'PROJECT-OWNED-1.0',
  });
  assert.equal(contentValid.valid, true, `Unexpected errors: ${contentValid.errors.join(', ')}`);
});
