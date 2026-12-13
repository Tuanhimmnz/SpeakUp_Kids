import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BLOCKLIST_TERMS,
  CONTENT_TOPICS_30,
  analyzeVietnameseSyllable,
  analyzeVietnameseText,
  analyzeVietnameseUtteranceAlignment,
  deriveCodaMinimalFoil,
  stripVietnameseDiacritics,
  validateContentItem,
  type ContentLibraryItemInput,
} from '../src/vietnamese.js';

test('golden tests from content-library-10k.md §8 analyze initial, rhyme, and tone', () => {
  assert.deepEqual(analyzeVietnameseSyllable('nghiêng'), {
    valid: true,
    normalized: 'nghiêng',
    initial: 'ngh',
    rhyme: 'iêng',
    tone: 'ngang',
  });

  assert.deepEqual(analyzeVietnameseSyllable('quả'), {
    valid: true,
    normalized: 'quả',
    initial: 'qu',
    rhyme: 'a',
    tone: 'hỏi',
  });

  assert.deepEqual(analyzeVietnameseSyllable('giường'), {
    valid: true,
    normalized: 'giường',
    initial: 'gi',
    rhyme: 'ương',
    tone: 'huyền',
  });

  assert.deepEqual(analyzeVietnameseSyllable('ạ'), {
    valid: true,
    normalized: 'ạ',
    initial: '',
    rhyme: 'a',
    tone: 'nặng',
  });

  assert.deepEqual(analyzeVietnameseSyllable('gì'), {
    valid: true,
    normalized: 'gì',
    initial: 'gi',
    rhyme: 'i',
    tone: 'huyền',
  });
});

test('analyzeVietnameseSyllable handles diverse Vietnamese syllables across all initials, rhymes, and 6 tones', () => {
  const cases: Array<[string, string, string, string]> = [
    ['ba', 'b', 'a', 'ngang'],
    ['bà', 'b', 'a', 'huyền'],
    ['bá', 'b', 'a', 'sắc'],
    ['bả', 'b', 'a', 'hỏi'],
    ['bã', 'b', 'a', 'ngã'],
    ['bạ', 'b', 'a', 'nặng'],
    ['ngủ', 'ng', 'u', 'hỏi'],
    ['nghệ', 'ngh', 'ê', 'nặng'],
    ['ghế', 'gh', 'ê', 'sắc'],
    ['gà', 'g', 'a', 'huyền'],
    ['giỏ', 'gi', 'o', 'hỏi'],
    ['gìn', 'gi', 'in', 'huyền'],
    ['quê', 'qu', 'ê', 'ngang'],
    ['quýt', 'qu', 'yt', 'sắc'],
    ['quyền', 'qu', 'yên', 'huyền'],
    ['chó', 'ch', 'o', 'sắc'],
    ['trăng', 'tr', 'ăng', 'ngang'],
    ['thỏ', 'th', 'o', 'hỏi'],
    ['khuyên', 'kh', 'uyên', 'ngang'],
    ['khuỷu', 'kh', 'uyu', 'hỏi'],
    ['phở', 'ph', 'ơ', 'hỏi'],
    ['nhà', 'nh', 'a', 'huyền'],
    ['đường', 'đ', 'ương', 'huyền'],
    ['cười', 'c', 'ươi', 'huyền'],
    ['hươu', 'h', 'ươu', 'ngang'],
    ['bưởi', 'b', 'ươi', 'hỏi'],
    ['chuối', 'ch', 'uôi', 'sắc'],
    ['xoài', 'x', 'oai', 'huyền'],
    ['ngoan', 'ng', 'oan', 'ngang'],
    ['hoạt', 'h', 'oat', 'nặng'],
    ['tuyết', 't', 'uyêt', 'sắc'],
    ['ăn', '', 'ăn', 'ngang'],
    ['ơi', '', 'ơi', 'ngang'],
    ['ấm', '', 'âm', 'sắc'],
    ['yêu', '', 'yêu', 'ngang'],
    ['uống', '', 'uông', 'sắc'],
    ['ước', '', 'ươc', 'sắc'],
  ];

  for (const [word, expectedInitial, expectedRhyme, expectedTone] of cases) {
    const res = analyzeVietnameseSyllable(word.normalize('NFD'));
    assert.equal(res.valid, true, `Expected valid syllable for ${word}`);
    assert.equal(res.normalized, word.normalize('NFC'));
    assert.equal(res.initial, expectedInitial, `Initial mismatch for ${word}`);
    assert.equal(res.rhyme, expectedRhyme, `Rhyme mismatch for ${word}`);
    assert.equal(res.tone, expectedTone, `Tone mismatch for ${word}`);
  }
});

test('analyzeVietnameseSyllable rejects invalid non-Vietnamese syllables', () => {
  const invalidWords = [
    '',
    '   ',
    'con mèo',
    '123',
    'mèo!',
    'bbb',
    'xyz',
    'bă',
    'câ',
    'màt',
    'họch',
    'áà',
    'qu',
  ];

  for (const raw of invalidWords) {
    const res = analyzeVietnameseSyllable(raw);
    assert.equal(res.valid, false, `Expected invalid syllable for "${raw}"`);
  }
});

test('analyzeVietnameseText and stripVietnameseDiacritics work deterministically', () => {
  const analysis = analyzeVietnameseText('  Con   mèo   nhỏ  '.normalize('NFD'));
  assert.equal(analysis.valid, true);
  assert.equal(analysis.normalized, 'con mèo nhỏ');
  assert.equal(analysis.syllableCount, 3);
  assert.deepEqual(analysis.tones, ['ngang', 'huyền', 'hỏi']);
  assert.deepEqual(analysis.initials, ['c', 'm', 'nh']);
  assert.deepEqual(analysis.rhymes, ['on', 'eo', 'o']);

  assert.equal(stripVietnameseDiacritics('con mèo đỏ đang ngủ'), 'con meo do dang ngu');
  assert.equal(stripVietnameseDiacritics('Quả Đỗ'), 'Qua Do');
  assert.equal(CONTENT_TOPICS_30.length, 30);
});

const baseValidItem: ContentLibraryItemInput = {
  slug: 'con-vat.con-meo.word.lr',
  title: 'Con mèo',
  targetText: 'con mèo',
  acceptedAnswers: ['con mèo', 'chú mèo'],
  contentUnit: 'WORD',
  interactionMode: 'LISTEN_REPEAT',
  ageBands: ['4-6'],
  topic: 'con vật',
  tags: ['vật nuôi'],
  difficulty: 1,
  illustrationRef: 'fluent:cat',
  modelAudio: 'content/v1/con-meo.ogg',
  modelAudioDurationMs: 1450,
  source: 'curated-core-v1',
  licenseId: 'PROJECT-OWNED-1.0',
  approvalTier: 'REVIEWED',
  contentPackId: 'core-v1',
  version: 1,
};

test('validateContentItem passes valid item and enforces all 9 rules', () => {
  const okResult = validateContentItem(baseValidItem);
  assert.equal(okResult.valid, true);
  assert.deepEqual(okResult.errors, []);

  // Rule 1: NFC, control chars, extra whitespace
  assert.equal(
    validateContentItem({ ...baseValidItem, targetText: 'con mèo'.normalize('NFD') }).errors.includes(
      'RULE_1_NFC_WHITESPACE_CONTROL',
    ),
    true,
  );
  assert.equal(
    validateContentItem({ ...baseValidItem, targetText: 'con  mèo' }).errors.includes('RULE_1_NFC_WHITESPACE_CONTROL'),
    true,
  );
  assert.equal(
    validateContentItem({ ...baseValidItem, targetText: 'con mèo\n' }).errors.includes('RULE_1_NFC_WHITESPACE_CONTROL'),
    true,
  );

  // Rule 2: Invalid Vietnamese syllables in targetText or acceptedAnswers
  assert.equal(
    validateContentItem({
      ...baseValidItem,
      targetText: 'con blorg',
      acceptedAnswers: ['con blorg'],
    }).errors.includes('RULE_2_INVALID_VIETNAMESE_SYLLABLE'),
    true,
  );
  assert.equal(
    validateContentItem({
      ...baseValidItem,
      acceptedAnswers: ['con mèo', 'xyz123'],
    }).errors.includes('RULE_2_INVALID_VIETNAMESE_SYLLABLE'),
    true,
  );

  // Rule 3: Diacritic-stripped answer rejected ("meo" vs "mèo" or "con mèo")
  assert.equal(
    validateContentItem({
      ...baseValidItem,
      targetText: 'mèo',
      acceptedAnswers: ['mèo', 'meo'],
    }).errors.includes('RULE_3_DIACRITIC_STRIPPED_ANSWER'),
    true,
  );
  assert.equal(
    validateContentItem({
      ...baseValidItem,
      targetText: 'con mèo',
      acceptedAnswers: ['con mèo', 'meo'],
    }).errors.includes('RULE_3_DIACRITIC_STRIPPED_ANSWER'),
    true,
  );
  assert.equal(
    validateContentItem({
      ...baseValidItem,
      targetText: 'con mèo',
      acceptedAnswers: ['con mèo', 'con meo'],
    }).errors.includes('RULE_3_DIACRITIC_STRIPPED_ANSWER'),
    true,
  );
  // Verbatim ngang-tone core noun from targetText ("cam" in "quả cam") is valid, while stripped "qua" is rejected
  assert.equal(
    validateContentItem({
      ...baseValidItem,
      targetText: 'quả cam',
      acceptedAnswers: ['quả cam', 'cam'],
    }).valid,
    true,
  );
  assert.equal(
    validateContentItem({
      ...baseValidItem,
      targetText: 'quả cam',
      acceptedAnswers: ['quả cam', 'qua cam'],
    }).errors.includes('RULE_3_DIACRITIC_STRIPPED_ANSWER'),
    true,
  );

  // Rule 4: Age-band syllable length constraints
  // 4-6: WORD 1-2, PHRASE 2-3, SENTENCE <= 5
  assert.equal(
    validateContentItem({
      ...baseValidItem,
      contentUnit: 'WORD',
      ageBands: ['4-6'],
      targetText: 'con cá vàng',
      acceptedAnswers: ['con cá vàng'],
    }).errors.includes('RULE_4_AGE_BAND_LENGTH'),
    true,
  );
  assert.equal(
    validateContentItem({
      ...baseValidItem,
      contentUnit: 'PHRASE',
      ageBands: ['4-6'],
      targetText: 'con mèo trắng nhỏ',
      acceptedAnswers: ['con mèo trắng nhỏ'],
    }).errors.includes('RULE_4_AGE_BAND_LENGTH'),
    true,
  );
  assert.equal(
    validateContentItem({
      ...baseValidItem,
      contentUnit: 'SENTENCE',
      ageBands: ['4-6'],
      targetText: 'con mèo nhỏ đang nằm ngủ',
      acceptedAnswers: ['con mèo nhỏ đang nằm ngủ'],
    }).errors.includes('RULE_4_AGE_BAND_LENGTH'),
    true,
  );
  // 7-8: WORD 1-3, PHRASE 2-5, SENTENCE <= 10
  assert.equal(
    validateContentItem({
      ...baseValidItem,
      contentUnit: 'SENTENCE',
      ageBands: ['7-8'],
      targetText: 'buổi sáng mùa thu em cùng mẹ đi bộ đến trường',
      acceptedAnswers: ['buổi sáng mùa thu em cùng mẹ đi bộ đến trường'],
    }).errors.includes('RULE_4_AGE_BAND_LENGTH'),
    true,
  );

  // Rule 5: Blocklist terms
  for (const blocked of BLOCKLIST_TERMS) {
    const check = validateContentItem({
      ...baseValidItem,
      title: `Mẫu thử ${blocked}`,
    });
    assert.equal(check.errors.includes('RULE_5_BLOCKLIST_TERM'), true, `Expected blocklist hit for "${blocked}"`);
  }

  // Rule 6: Duplicate key in existingKeys
  const existingKeys = new Set<string>();
  const firstPass = validateContentItem(baseValidItem, existingKeys);
  assert.equal(firstPass.valid, true);
  const secondPass = validateContentItem(baseValidItem, existingKeys);
  assert.equal(secondPass.valid, false);
  assert.equal(secondPass.errors.includes('RULE_6_DUPLICATE_ITEM'), true);

  // Rule 7: PICTURE_NAMING requires illustrationRef; CHOICE_SPEAK requires 2-3 distinct choices
  assert.equal(
    validateContentItem({
      ...baseValidItem,
      interactionMode: 'PICTURE_NAMING',
      illustrationRef: null,
    }).errors.includes('RULE_7_MISSING_ILLUSTRATION_REF'),
    true,
  );
  assert.equal(
    validateContentItem({
      ...baseValidItem,
      interactionMode: 'CHOICE_SPEAK',
      choices: ['con mèo'],
    }).errors.includes('RULE_7_INVALID_CHOICES'),
    true,
  );
  assert.equal(
    validateContentItem({
      ...baseValidItem,
      interactionMode: 'CHOICE_SPEAK',
      choices: ['con mèo', 'con mèo'],
    }).errors.includes('RULE_7_INVALID_CHOICES'),
    true,
  );
  assert.equal(
    validateContentItem({
      ...baseValidItem,
      interactionMode: 'CHOICE_SPEAK',
      choices: ['con mèo', 'con chó', 'con gà'],
    }).valid,
    true,
  );

  // Rule 8: modelAudioDurationMs between 400 and 15000 ms
  assert.equal(
    validateContentItem({
      ...baseValidItem,
      modelAudioDurationMs: 350,
    }).errors.includes('RULE_8_AUDIO_DURATION_RANGE'),
    true,
  );
  assert.equal(
    validateContentItem({
      ...baseValidItem,
      modelAudioDurationMs: 16000,
    }).errors.includes('RULE_8_AUDIO_DURATION_RANGE'),
    true,
  );

  // Rule 9: licenseId and source required
  assert.equal(
    validateContentItem({
      ...baseValidItem,
      licenseId: '',
    }).errors.includes('RULE_9_MISSING_LICENSE_OR_SOURCE'),
    true,
  );
  assert.equal(
    validateContentItem({
      ...baseValidItem,
      source: ' ',
    }).errors.includes('RULE_9_MISSING_LICENSE_OR_SOURCE'),
    true,
  );
});

test('V24: Cf zero-width/soft-hyphen stripping, quỵu vowel cluster, and c/k, g/gh, ng/ngh orthography rules', () => {
  assert.equal(stripVietnameseDiacritics('t\u200bhua\u00ad\ufeff'), 'thua');
  assert.equal(stripVietnameseDiacritics('chẩn\u2060 đoán'), 'chan doan');

  assert.deepEqual(analyzeVietnameseSyllable('quỵu'), {
    valid: true,
    normalized: 'quỵu',
    initial: 'qu',
    rhyme: 'yu',
    tone: 'nặng',
  });

  for (const validWord of ['ki', 'kê', 'ke', 'ca', 'cô', 'cu', 'ghi', 'ghê', 'ghe', 'ga', 'giê', 'nghi', 'nghê', 'nga']) {
    assert.equal(analyzeVietnameseSyllable(validWord).valid, true, `Expected valid orthography: ${validWord}`);
  }
  for (const invalidWord of ['ci', 'ce', 'cê', 'ka', 'ko', 'ku', 'gha', 'ge', 'gê', 'ngi', 'ngê', 'ngha']) {
    assert.equal(analyzeVietnameseSyllable(invalidWord).valid, false, `Expected invalid orthography: ${invalidWord}`);
  }
});

test('V42: gi + /iə/ rhyme restoration, palatalized velar coda swaps (-nh/-n, -ch/-t), and canonical orthographic equivalence', () => {
  assert.deepEqual(analyzeVietnameseSyllable('giếng'), {
    valid: true,
    normalized: 'giếng',
    initial: 'gi',
    rhyme: 'iêng',
    tone: 'sắc',
  });
  assert.deepEqual(analyzeVietnameseSyllable('giết'), {
    valid: true,
    normalized: 'giết',
    initial: 'gi',
    rhyme: 'iêt',
    tone: 'sắc',
  });
  assert.deepEqual(analyzeVietnameseSyllable('giễu'), {
    valid: true,
    normalized: 'giễu',
    initial: 'gi',
    rhyme: 'iêu',
    tone: 'ngã',
  });
  assert.deepEqual(analyzeVietnameseSyllable('giêng'), {
    valid: true,
    normalized: 'giêng',
    initial: 'gi',
    rhyme: 'iêng',
    tone: 'ngang',
  });
  assert.deepEqual(analyzeVietnameseSyllable('giê'), {
    valid: true,
    normalized: 'giê',
    initial: 'gi',
    rhyme: 'ê',
    tone: 'ngang',
  });
  assert.deepEqual(analyzeVietnameseSyllable('giềnh'), {
    valid: true,
    normalized: 'giềnh',
    initial: 'gi',
    rhyme: 'ênh',
    tone: 'huyền',
  });

  assert.deepEqual(deriveCodaMinimalFoil('quyển sách'), {
    foilText: 'quyển sát',
    codaPair: 't/c',
    focusIndex: 1,
  });
  assert.deepEqual(deriveCodaMinimalFoil('cặp kính'), {
    foilText: 'cặp kín',
    codaPair: 'n/ng',
    focusIndex: 1,
  });
  assert.deepEqual(deriveCodaMinimalFoil('cái giếng'), {
    foilText: 'cái giến',
    codaPair: 'n/ng',
    focusIndex: 1,
  });

  for (const [target, obs] of [
    ['hoà bình', 'hòa bình'],
    ['thuỷ thủ', 'thủy thủ'],
    ['kì diệu', 'kỳ diệu'],
    ['kĩ năng', 'kỹ năng'],
  ] as const) {
    const aligned = analyzeVietnameseUtteranceAlignment(target, obs, '7-8', [target]);
    assert.equal(aligned.overallOutcome, 'BULLSEYE', `Expected BULLSEYE for (${target}, ${obs})`);
    assert.equal(aligned.matchedSyllableCount, 2);
    assert.equal(aligned.focusVerdict, 'TARGET_HEARD');
  }
});
