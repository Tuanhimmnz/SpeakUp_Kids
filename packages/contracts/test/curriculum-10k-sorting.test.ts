import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  CONTENT_TOPICS_30,
  Exercise,
  buildBalancedStudyDeck,
  buildCurriculum10kCatalog,
  curriculumSlugToUuid,
  detectPhonologicalPairGroup,
  getCurriculum10kCatalog,
  matchesPhonologicalPairGroup,
  shuffleDeckDeterministic,
  sortExercisesPedagogically,
  stepDeckExercise,
} from '../src/index.ts';

test('pure-TS curriculum-10k module contains zero node:* imports (Mobile F-04 safe)', () => {
  for (const relPath of ['src/curriculum-10k.ts', 'src/curriculum-10k-data.ts']) {
    const src = fs.readFileSync(path.resolve(process.cwd(), 'packages/contracts', relPath), 'utf8');
    assert.equal(/\bfrom\s+['"]node:/i.test(src), false, `${relPath} must not import node:* modules`);
  }
});

test('getCurriculum10kCatalog reconstructs all 10,000 items with valid UUIDs and exact counts', () => {
  const catalog = getCurriculum10kCatalog();
  assert.equal(catalog.length, 10000);

  let words = 0;
  let phrases = 0;
  let sentences = 0;
  const topics = new Set<string>();
  const uuids = new Set<string>();

  for (const item of catalog) {
    assert.match(item.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    uuids.add(item.id);
    topics.add(item.topic);
    if (item.contentUnit === 'WORD') words += 1;
    else if (item.contentUnit === 'PHRASE') phrases += 1;
    else if (item.contentUnit === 'SENTENCE') sentences += 1;

    Exercise.parse({
      id: item.id,
      title: item.title,
      targetText: item.targetText,
      acceptedAnswers: item.acceptedAnswers,
      contentUnit: item.contentUnit,
      interactionMode: item.interactionMode,
      version: item.version,
      maxAttempts: item.maxAttempts,
      modelAudio: item.modelAudio,
      promptImage: item.promptImage,
    });
  }

  assert.equal(words, 5000);
  assert.equal(phrases, 3500);
  assert.equal(sentences, 1500);
  assert.equal(topics.size, CONTENT_TOPICS_30.length);
  assert.equal(uuids.size, 10000);
  assert.equal(curriculumSlugToUuid('con-vat.con-meo.word.lr'), catalog[0].id);
});

test('sortExercisesPedagogically eliminates raw stride-20 ordering inversions across all 10,000 items', () => {
  const raw = getCurriculum10kCatalog();
  const unitRank = { WORD: 0, PHRASE: 1, SENTENCE: 2 } as const;

  let rawInversions = 0;
  for (let i = 1; i < raw.length; i += 1) {
    const prev = raw[i - 1];
    const cur = raw[i];
    if (
      unitRank[cur.contentUnit] < unitRank[prev.contentUnit] ||
      (unitRank[cur.contentUnit] === unitRank[prev.contentUnit] && cur.syllableCount < prev.syllableCount)
    ) {
      rawInversions += 1;
    }
  }
  assert.ok(rawInversions > 100, `Expected >100 raw stride-20 unit/syllable inversions, got ${rawInversions}`);

  const sorted = buildCurriculum10kCatalog('pedagogical');
  assert.equal(sorted.length, 10000);
  let sortedInversions = 0;
  for (let i = 1; i < sorted.length; i += 1) {
    const prev = sorted[i - 1];
    const cur = sorted[i];
    if (unitRank[cur.contentUnit] < unitRank[prev.contentUnit]) {
      sortedInversions += 1;
    } else if (
      unitRank[cur.contentUnit] === unitRank[prev.contentUnit] &&
      cur.syllableCount < prev.syllableCount
    ) {
      sortedInversions += 1;
    }
  }
  assert.equal(sortedInversions, 0, 'Pedagogical sort must yield zero unit or syllable inversions');

  // Masking PICTURE_NAMING under alphabetical sort keeps unrevealed PN items grouped at end
  const mixed = [
    { id: '00000000-0000-4000-8000-000000000001', targetText: 'con bò', contentUnit: 'WORD' as const, interactionMode: 'PICTURE_NAMING' },
    { id: '00000000-0000-4000-8000-000000000002', targetText: 'quả táo', contentUnit: 'WORD' as const, interactionMode: 'LISTEN_REPEAT' },
    { id: '00000000-0000-4000-8000-000000000003', targetText: 'bàn tay', contentUnit: 'WORD' as const, interactionMode: 'LISTEN_REPEAT' },
  ];
  const maskedAlpha = sortExercisesPedagogically(mixed, 'alphabetical', {
    maskPictureNamingAlphabetical: true,
  });
  assert.equal(maskedAlpha[0].targetText, 'bàn tay');
  assert.equal(maskedAlpha[1].targetText, 'quả táo');
  assert.equal(maskedAlpha[2].id, '00000000-0000-4000-8000-000000000001');
});

test('shuffleDeckDeterministic, buildBalancedStudyDeck, stepDeckExercise and detectPhonologicalPairGroup work deterministically', () => {
  const catalog = getCurriculum10kCatalog().slice(0, 60);
  const shufA = shuffleDeckDeterministic(catalog, 2026);
  const shufB = shuffleDeckDeterministic(catalog, 2026);
  const shufC = shuffleDeckDeterministic(catalog, 2027);
  assert.deepEqual(shufA.map(x => x.id), shufB.map(x => x.id));
  assert.notDeepEqual(shufA.map(x => x.id), shufC.map(x => x.id));

  const balanced = buildBalancedStudyDeck(getCurriculum10kCatalog().slice(0, 200), 8, 99);
  assert.equal(balanced.length, 8);
  assert.equal(new Set(balanced.map(x => x.id)).size, 8);

  const first = balanced[0];
  const second = stepDeckExercise(balanced, first.id, 1);
  assert.equal(second?.id, balanced[1].id);
  assert.equal(stepDeckExercise(balanced, first.id, -1, false), null);
  assert.equal(stepDeckExercise(balanced, first.id, -1, true)?.id, balanced[7].id);

  assert.equal(detectPhonologicalPairGroup('nón lá'), 'l/n');
  assert.equal(detectPhonologicalPairGroup('trường học'), 'tr/ch');
  assert.equal(detectPhonologicalPairGroup('sao sáng'), 's/x');
  assert.equal(detectPhonologicalPairGroup('con kiến quạ'), 'c/k/q');

  // Overlapping minimal-pair filter coverage ("chả cá" participates in both tr/ch and hỏi/ngã)
  assert.equal(matchesPhonologicalPairGroup('chả cá', 'tr/ch'), true);
  assert.equal(matchesPhonologicalPairGroup('chả cá', 'hỏi/ngã'), true);
  assert.equal(matchesPhonologicalPairGroup('Chả cá, lá non!', 'tr/ch'), true);
  assert.equal(matchesPhonologicalPairGroup('Chả cá, lá non!', 'hỏi/ngã'), true);
  assert.equal(matchesPhonologicalPairGroup('Chả cá, lá non!', 'l/n'), true);
  assert.equal(matchesPhonologicalPairGroup('ngôi nhà', 'ng/ngh'), true);
  assert.equal(matchesPhonologicalPairGroup('chuyện lớn', 'l/n'), true);
  assert.equal(matchesPhonologicalPairGroup('quả cam', 'c/k/q'), true);
  assert.equal(matchesPhonologicalPairGroup('bông hoa', 'other'), true);

  // Seed 0 normalizes deterministically to seed 1
  assert.deepEqual(
    shuffleDeckDeterministic(catalog, 0).map(x => x.id),
    shuffleDeckDeterministic(catalog, 1).map(x => x.id),
  );

  // Topic, syllables, and phonological sort modes preserve deterministic ID tie-breaking
  const ties = [
    { id: '00000000-0000-4000-8000-00000000000b', targetText: 'con cá', contentUnit: 'WORD' as const, topic: 'fruit', syllableCount: 2 },
    { id: '00000000-0000-4000-8000-00000000000a', targetText: 'con cá', contentUnit: 'WORD' as const, topic: 'animal', syllableCount: 2 },
  ];
  assert.equal(sortExercisesPedagogically(ties, 'topic')[0].topic, 'animal');
  assert.equal(sortExercisesPedagogically(ties, 'syllables')[0].id, '00000000-0000-4000-8000-00000000000a');
  assert.equal(sortExercisesPedagogically(ties, 'phonological')[0].id, '00000000-0000-4000-8000-00000000000a');

  // V24: Punctuation-wrapped tokens match phonological pairs & hỏi sorts strictly before ngã
  assert.equal(detectPhonologicalPairGroup('"Lá!"'), 'l/n');
  assert.equal(matchesPhonologicalPairGroup('"Lá!"', 'l/n'), true);
  assert.equal(matchesPhonologicalPairGroup('"Lá!"', 'other'), false);
  assert.equal(matchesPhonologicalPairGroup('(Cỏ?)', 'hỏi/ngã'), true);
  assert.equal(matchesPhonologicalPairGroup('«Ngôi nhà!»', 'ng/ngh'), true);

  const hoiNgaItems = [
    { id: '00000000-0000-4000-8000-000000000001', targetText: 'cõ', contentUnit: 'WORD' as const, syllableCount: 1 },
    { id: '00000000-0000-4000-8000-000000000002', targetText: 'cỏ', contentUnit: 'WORD' as const, syllableCount: 1 },
  ];
  const sortedHoiNga = sortExercisesPedagogically(hoiNgaItems, 'phonological');
  assert.equal(sortedHoiNga[0].targetText, 'cỏ');
  assert.equal(sortedHoiNga[1].targetText, 'cõ');
});
