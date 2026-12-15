import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PHONOLOGICAL_HINT_DISCLAIMER,
  buildParentProsodyAndPacingTip,
  type ParentProsodyAndPacingTip,
} from '../src/phonological-hints.js';
import {
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
} from '../src/ui-guardrails.js';

const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}]/u;

function assertProsodyTipClean(result: ParentProsodyAndPacingTip) {
  assert.equal(result.audience, 'ADULT_COMPANION_ONLY');
  assert.equal(result.calibrated, false);
  assert.equal(result.nonDiagnostic, true);
  assert.equal(result.disclaimer, PHONOLOGICAL_HINT_DISCLAIMER);
  assert.equal(result.tip, result.headlineTip);
  assert.ok(result.coReadingTips.length >= 1);
  assert.equal(result.coReadingTips[0], result.headlineTip);
  assert.equal(new Set(result.coReadingTips).size, result.coReadingTips.length);

  for (const text of [result.disclaimer, result.tip, result.headlineTip, ...result.coReadingTips]) {
    assert.ok(text.trim().length > 15, `Expected non-trivial Vietnamese guidance, got: ${text}`);
    assert.equal(text.includes('%'), false, `Unexpected percent symbol in: ${text}`);
    assert.equal(EMOJI_RE.test(text), false, `Unexpected emoji in: ${text}`);
    assert.deepEqual(scanTextForForbiddenUiTerms(text), [], `Forbidden UI term in: ${text}`);
    assert.deepEqual(
      scanChildSurfaceTextForForbiddenTerms(text),
      [],
      `Forbidden child-surface term in: ${text}`,
    );
  }
}

test('V26-PROSODY-01: enforces ADULT_COMPANION_ONLY audience and passes all UI & child-surface guardrails', () => {
  assert.throws(
    () =>
      buildParentProsodyAndPacingTip({
        audience: 'CHILD',
        targetText: 'con cá vàng',
        paceBand: 'NATURAL',
      }),
    /PHONOLOGICAL_HINTS_ADULT_COMPANION_ONLY/,
  );

  assert.throws(
    () =>
      buildParentProsodyAndPacingTip({
        audience: 'PUBLIC',
        targetText: 'con cá vàng',
      }),
    /PHONOLOGICAL_HINTS_ADULT_COMPANION_ONLY/,
  );

  const defaultAudience = buildParentProsodyAndPacingTip({
    targetText: 'con cá vàng bơi',
    paceBand: 'NATURAL',
  });
  assertProsodyTipClean(defaultAudience);

  const explicitAdult = buildParentProsodyAndPacingTip({
    audience: 'ADULT_COMPANION_ONLY',
    targetText: 'con cá vàng bơi',
    paceBand: 'NATURAL',
  });
  assertProsodyTipClean(explicitAdult);
  assert.deepEqual(defaultAudience, explicitAdult);
});

test('V26-PROSODY-02: resolves WORD_WARMUP, PHRASE_CARRIER (Stage 4), and DIALOGUE_STORY (Stage 5) accurately', () => {
  const singleWord = buildParentProsodyAndPacingTip({
    targetText: 'nón',
    paceBand: 'NATURAL',
  });
  assertProsodyTipClean(singleWord);
  assert.equal(singleWord.stageContext, 'WORD_WARMUP');
  assert.equal(singleWord.isMultiWordPhraseOrStory, false);
  assert.equal(singleWord.resolvedSyllableCount, 1);

  const carrierPhrase = buildParentProsodyAndPacingTip({
    targetText: 'chiếc nón lá',
    paceBand: 'NATURAL',
  });
  assertProsodyTipClean(carrierPhrase);
  assert.equal(carrierPhrase.stageContext, 'PHRASE_CARRIER');
  assert.equal(carrierPhrase.isMultiWordPhraseOrStory, true);
  assert.equal(carrierPhrase.resolvedSyllableCount, 3);
  assert.ok(carrierPhrase.coReadingTips.some(t => t.includes('Giai đoạn 4')));

  const explicitStage4 = buildParentProsodyAndPacingTip({
    curriculumStage: 'STAGE_4_PHRASE_CARRIER',
    syllableCount: 2,
  });
  assertProsodyTipClean(explicitStage4);
  assert.equal(explicitStage4.stageContext, 'PHRASE_CARRIER');
  assert.equal(explicitStage4.resolvedSyllableCount, 2);

  const dialogueStory = buildParentProsodyAndPacingTip({
    targetText: 'Bé cùng mẹ đọc truyện buổi tối!',
    paceBand: 'NATURAL',
  });
  assertProsodyTipClean(dialogueStory);
  assert.equal(dialogueStory.stageContext, 'DIALOGUE_STORY');
  assert.equal(dialogueStory.isMultiWordPhraseOrStory, true);
  assert.equal(dialogueStory.resolvedSyllableCount, 7);
  assert.ok(dialogueStory.coReadingTips.some(t => t.includes('Giai đoạn 5')));

  const explicitStage5 = buildParentProsodyAndPacingTip({
    targetText: 'Em chào mẹ',
    curriculumStage: 'STAGE_5_DIALOGUE_STORY',
  });
  assertProsodyTipClean(explicitStage5);
  assert.equal(explicitStage5.stageContext, 'DIALOGUE_STORY');
  assert.equal(explicitStage5.resolvedSyllableCount, 3);
});

test('V26-PROSODY-03: adapts parent coaching across FAST/SLOW/NATURAL pace, hesitation pauses, and pitch span', () => {
  const fastStory = buildParentProsodyAndPacingTip({
    targetText: 'Con rùa bò chậm qua cầu gỗ nhỏ',
    syllablesPerSecond: 5.4,
    interSyllablePauseMsMax: 120,
    pitchSpanSemitones: 3.4,
  });
  assertProsodyTipClean(fastStory);
  assert.equal(fastStory.paceBand, 'FAST');
  assert.ok(fastStory.headlineTip.includes('0.8x'));
  assert.ok(fastStory.headlineTip.includes('chậm lại'));

  const slowInferred = buildParentProsodyAndPacingTip({
    targetText: 'quả bưởi ngọt',
    syllablesPerSecond: 1.25,
  });
  assertProsodyTipClean(slowInferred);
  assert.equal(slowInferred.paceBand, 'SLOW');
  assert.ok(slowInferred.headlineTip.includes('thong thả'));

  // Low voicedRatio (<= 0.05) safely overrides FAST to SLOW
  const quietOverride = buildParentProsodyAndPacingTip({
    targetText: 'quả bưởi ngọt',
    paceBand: 'FAST',
    voicedRatio: 0.02,
  });
  assertProsodyTipClean(quietOverride);
  assert.equal(quietOverride.paceBand, 'SLOW');

  // Long inter-syllable hesitation (>= 420 ms) + flat pitch (< 2.2 st) on multi-word phrase
  const hesitantFlatPhrase = buildParentProsodyAndPacingTip({
    targetText: 'cánh diều bay cao',
    paceBand: 'NATURAL',
    interSyllablePauseMsMax: 510,
    pitchSpanSemitones: 1.6,
  });
  assertProsodyTipClean(hesitantFlatPhrase);
  assert.ok(hesitantFlatPhrase.coReadingTips.some(t => t.includes('khoảng nghỉ hơi dài')));
  assert.ok(hesitantFlatPhrase.coReadingTips.some(t => t.includes('khá phẳng')));

  // Expressive pitch (>= 4.5 st) on Stage 5 dialogue story
  const expressiveStory = buildParentProsodyAndPacingTip({
    targetText: 'Chú thỏ trắng hỏi thăm bác gấu nâu',
    curriculumStage: 'STAGE_5_DIALOGUE_STORY',
    paceBand: 'NATURAL',
    pitchSpanSemitones: 5.8,
  });
  assertProsodyTipClean(expressiveStory);
  assert.ok(expressiveStory.coReadingTips.some(t => t.includes('trầm bổng sinh động')));
});

test('V26-PROSODY-04: integrates 6-tone contour shape cues, ETHNIC_MINORITY coda linking, and home-dialect reassurance', () => {
  const hoiNgaPhrase = buildParentProsodyAndPacingTip({
    targetText: 'cửa sổ mở nhỏ',
    curriculumStage: 'STAGE_4_PHRASE_CARRIER',
    paceBand: 'NATURAL',
    syllableContourShapes: ['DIPPING_HOI', 'DIPPING_HOI', 'BROKEN_NGA', 'DIPPING_HOI'],
    learnerProfile: 'ETHNIC_MINORITY',
    dialectMode: 'SOUTH_HOME',
  });
  assertProsodyTipClean(hoiNgaPhrase);
  assert.ok(hoiNgaPhrase.coReadingTips.some(t => t.includes('hỏi hoặc ngã')));
  assert.ok(hoiNgaPhrase.coReadingTips.some(t => t.includes('âm khép cuối')));
  assert.ok(hoiNgaPhrase.coReadingTips.some(t => t.includes('ngữ điệu vùng miền')));

  const unvoicedContourStory = buildParentProsodyAndPacingTip({
    targetText: 'Mẹ dẫn bé đi chợ quê sáng sớm',
    curriculumStage: 'STAGE_5_DIALOGUE_STORY',
    paceBand: 'SLOW',
    syllableContourShapes: ['LOW_GLOTTAL_NANG', 'BROKEN_NGA', 'RISING', 'UNVOICED_SHORT'],
    dialectMode: 'CENTRAL_HOME',
  });
  assertProsodyTipClean(unvoicedContourStory);
  assert.ok(unvoicedContourStory.coReadingTips.some(t => t.includes('gần micro')));
  assert.ok(unvoicedContourStory.coReadingTips.some(t => t.includes('ngữ điệu vùng miền')));

  // NORTH_HOME + NORTH_STANDARD does not add regional or L1 multi-word suffix noise
  const northStandardWord = buildParentProsodyAndPacingTip({
    targetText: 'lá',
    paceBand: 'FAST',
    learnerProfile: 'NORTH_STANDARD',
    dialectMode: 'NORTH_HOME',
  });
  assertProsodyTipClean(northStandardWord);
  assert.equal(
    northStandardWord.coReadingTips.some(t => t.includes('ngữ điệu vùng miền')),
    false,
  );
  assert.equal(
    northStandardWord.coReadingTips.some(t => t.includes('âm khép cuối')),
    false,
  );
});
