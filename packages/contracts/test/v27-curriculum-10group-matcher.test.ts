import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  CANONICAL_PHONEME_GROUPS_10,
  PhonemeContrastGroup10,
  detectPhonologicalPairGroup,
  getCurriculum10kCatalog,
  interleaveExercisesFeatured,
  matchesCanonicalPhonemeGroup10,
  matchesPhonologicalPairGroup,
  type PhonemeContrastGroup10Type,
  type SortableCurriculumExercise,
} from '../src/index.ts';

test('V27-CURR-01: curriculum-10k.ts & index.ts keep zero node:* imports and preserve 10,000-item catalog', () => {
  for (const relPath of ['src/curriculum-10k.ts', 'src/index.ts']) {
    const src = fs.readFileSync(path.resolve(process.cwd(), 'packages/contracts', relPath), 'utf8');
    assert.equal(/\bfrom\s+['"]node:/i.test(src), false, `${relPath} must not import node:* modules`);
  }

  assert.deepEqual(CANONICAL_PHONEME_GROUPS_10, [
    'l/n',
    'tr/ch',
    's/x',
    'r/d/gi',
    'ng/ngh',
    'c/k/q',
    'hỏi/ngã',
    'n/ng',
    't/c',
    'm/p',
  ]);
  for (const g of CANONICAL_PHONEME_GROUPS_10) {
    assert.equal(PhonemeContrastGroup10.parse(g), g);
  }

  // Existing 10,000-item catalog and 7-group APIs remain 100% unchanged
  const catalog = getCurriculum10kCatalog();
  assert.equal(catalog.length, 10000);
  assert.equal(detectPhonologicalPairGroup('dòng sông'), 'r/d/gi');
  assert.equal(matchesPhonologicalPairGroup('dòng sông', 's/x'), true);
});

test('V27-CURR-02: matchesCanonicalPhonemeGroup10 matches all 10 groups without palatal or onset false positives', () => {
  const positiveCases: Array<[string, PhonemeContrastGroup10Type]> = [
    ['nón lá', 'l/n'],
    ['Bé có 2 chiếc lá!', 'l/n'],
    ['trường học', 'tr/ch'],
    ['chú chim nhỏ', 'tr/ch'],
    ['ngôi sao sáng', 's/x'],
    ['mùa xuân', 's/x'],
    ['rổ dâu giòn', 'r/d/gi'],
    ['con nghé ngoan', 'ng/ngh'],
    ['quả cam ngọt', 'c/k/q'],
    ['cửa sổ mở nhỏ', 'hỏi/ngã'],
    ['mũ lưỡi trai', 'hỏi/ngã'],
    ['bàn gỗ', 'n/ng'],
    ['dòng sông xanh', 'n/ng'],
    ['con thuyền', 'n/ng'],
    ['hạt thóc vàng', 't/c'],
    ['bút mực', 't/c'],
    ['cơm ấm', 'm/p'],
    ['búp sen hồng', 'm/p'],
  ];

  for (const [phrase, group] of positiveCases) {
    assert.equal(
      matchesCanonicalPhonemeGroup10(phrase, group),
      true,
      `Expected "${phrase}" to match group "${group}"`,
    );
  }

  // Palatal codas (-nh / -ch) and open syllables starting with n-/t-/c-/m- MUST NOT false-match n/ng, t/c, m/p
  assert.equal(matchesCanonicalPhonemeGroup10('bánh chanh xanh', 'n/ng'), false);
  assert.equal(matchesCanonicalPhonemeGroup10('nơ đỏ', 'n/ng'), false);
  assert.equal(matchesCanonicalPhonemeGroup10('cuốn sách sạch', 't/c'), false);
  assert.equal(matchesCanonicalPhonemeGroup10('tổ cá to', 't/c'), false);
  assert.equal(matchesCanonicalPhonemeGroup10('mẹ mua cá', 'm/p'), false);
  assert.equal(matchesCanonicalPhonemeGroup10('   ', 'l/n'), false);

  // Overlapping onset + coda + tone features are all recognized simultaneously
  assert.equal(matchesCanonicalPhonemeGroup10('nón', 'l/n'), true);
  assert.equal(matchesCanonicalPhonemeGroup10('nón', 'n/ng'), true);
  assert.equal(matchesCanonicalPhonemeGroup10('ngọt', 'ng/ngh'), true);
  assert.equal(matchesCanonicalPhonemeGroup10('ngọt', 't/c'), true);
  assert.equal(matchesCanonicalPhonemeGroup10('chẳng', 'tr/ch'), true);
  assert.equal(matchesCanonicalPhonemeGroup10('chẳng', 'hỏi/ngã'), true);
  assert.equal(matchesCanonicalPhonemeGroup10('chẳng', 'n/ng'), true);
  assert.equal(matchesCanonicalPhonemeGroup10('chăm', 'tr/ch'), true);
  assert.equal(matchesCanonicalPhonemeGroup10('chăm', 'm/p'), true);
});

test('V27-CURR-03: matchesCanonicalPhonemeGroup10 normalizes explicitPair aliases while keeping text overlap active', () => {
  const aliasCases: Array<[string, PhonemeContrastGroup10Type]> = [
    ['-n / -ng', 'n/ng'],
    ['NG/N', 'n/ng'],
    ['-t/-c', 't/c'],
    ['c / t', 't/c'],
    ['-m / -p', 'm/p'],
    ['P/M', 'm/p'],
    ['N / L', 'l/n'],
    ['CH/TR', 'tr/ch'],
    ['x / s', 's/x'],
    ['d/gi/r', 'r/d/gi'],
    ['ngh/ng', 'ng/ngh'],
    ['c/k/qu', 'c/k/q'],
    ['hoi / nga', 'hỏi/ngã'],
    ['thanh hỏi / thanh ngã', 'hỏi/ngã'],
  ];

  for (const [rawExplicit, group] of aliasCases) {
    assert.equal(
      matchesCanonicalPhonemeGroup10('bông hoa', group, rawExplicit),
      true,
      `Expected explicitPair "${rawExplicit}" to match "${group}"`,
    );
  }

  // An explicit initial tag ('l/n') never hides final-coda participation ('n/ng') on "nón lá"
  assert.equal(matchesCanonicalPhonemeGroup10('nón lá', 'n/ng', 'l/n'), true);
  assert.equal(matchesCanonicalPhonemeGroup10('lá cờ', 'n/ng', 'l/n'), false);
});

test('V27-CURR-04: interleaveExercisesFeatured promotes v39-expanded and v40-mega illustrations to Tier 0 (+26 richness)', () => {
  const items: SortableCurriculumExercise[] = [
    {
      id: '00000000-0000-4000-8000-000000000010',
      targetText: 'bàn tay',
      contentUnit: 'WORD',
      curriculumStage: 'STAGE_2_SYLLABLE_TONE',
      phonologicalPair: 'other',
      promptImage: '/illustrations/island-stage-2.svg',
    },
    {
      id: '00000000-0000-4000-8000-000000000011',
      targetText: 'bàn chân',
      contentUnit: 'WORD',
      curriculumStage: 'STAGE_2_SYLLABLE_TONE',
      phonologicalPair: 'other',
      promptImage: '/illustrations/topics/body.svg',
      minimalPairText: 'bàng chân', // Tier 1 (hasMinimalPair, non-bespoke image)
    },
    {
      id: '00000000-0000-4000-8000-000000000012',
      targetText: 'bàn học',
      contentUnit: 'WORD',
      curriculumStage: 'STAGE_2_SYLLABLE_TONE',
      phonologicalPair: 'other',
      promptImage: '/illustrations/items/ban-hoc.svg', // Tier 0 (+20 richness)
    },
    {
      id: '00000000-0000-4000-8000-000000000013',
      targetText: 'bàn gỗ',
      contentUnit: 'WORD',
      curriculumStage: 'STAGE_2_SYLLABLE_TONE',
      phonologicalPair: 'other',
      promptImage: '/illustrations/v39-expanded/ban-go.svg', // Tier 0 (+26 richness)
    },
    {
      id: '00000000-0000-4000-8000-000000000014',
      targetText: 'bàn đá',
      contentUnit: 'WORD',
      curriculumStage: 'STAGE_2_SYLLABLE_TONE',
      phonologicalPair: 'other',
      promptImage: '/illustrations/v40-mega/ban-da.svg', // Tier 0 (+26 richness)
    },
  ];

  // Put items in identical syllable/tone bucket ("bàn đá" toneRank=1 vs "bàn tay" toneRank=1: use same toneRank=1)
  const sameToneItems: SortableCurriculumExercise[] = items.map(it => ({
    ...it,
    targetText: 'bàn đá',
  }));

  const featured = interleaveExercisesFeatured(sameToneItems);
  assert.equal(featured.length, 5);

  // First two must be v39-expanded and v40-mega (+26 richness, Tier 0), followed by /illustrations/items/ (+20 richness, Tier 0),
  // then Tier 1 (minimalPairText with topic placeholder), and finally Tier 2 (island-stage placeholder).
  const topTwoIds = new Set([featured[0]!.id, featured[1]!.id]);
  assert.equal(topTwoIds.has('00000000-0000-4000-8000-000000000013'), true);
  assert.equal(topTwoIds.has('00000000-0000-4000-8000-000000000014'), true);
  assert.equal(featured[2]!.id, '00000000-0000-4000-8000-000000000012');
  assert.equal(featured[3]!.id, '00000000-0000-4000-8000-000000000011');
  assert.equal(featured[4]!.id, '00000000-0000-4000-8000-000000000010');
});
