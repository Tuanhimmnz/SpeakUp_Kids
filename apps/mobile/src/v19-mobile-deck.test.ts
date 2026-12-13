import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
  shuffleDeckDeterministic,
  sortExercisesPedagogically,
  stepDeckExercise,
} from '@speakup/contracts';

const EMOJI_RX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu;

const SAMPLE_EXERCISES = [
  {
    id: '11111111-1111-4111-8111-111111111101',
    title: 'Bé chào ông bà ạ',
    targetText: 'Bé chào ông bà ạ',
    acceptedAnswers: ['Bé chào ông bà ạ'],
    contentUnit: 'SENTENCE' as const,
    interactionMode: 'LISTEN_REPEAT' as const,
    version: 1,
    maxAttempts: 3,
    modelAudio: null,
    promptImage: null,
  },
  {
    id: '11111111-1111-4111-8111-111111111102',
    title: 'Quả cam ngọt',
    targetText: 'Quả cam ngọt',
    acceptedAnswers: ['Quả cam ngọt'],
    contentUnit: 'PHRASE' as const,
    interactionMode: 'LISTEN_REPEAT' as const,
    version: 1,
    maxAttempts: 3,
    modelAudio: null,
    promptImage: null,
  },
  {
    id: '11111111-1111-4111-8111-111111111103',
    title: 'Con mèo',
    targetText: 'Con mèo',
    acceptedAnswers: ['Con mèo'],
    contentUnit: 'WORD' as const,
    interactionMode: 'PICTURE_NAMING' as const,
    version: 1,
    maxAttempts: 3,
    modelAudio: null,
    promptImage: '/cat.svg',
  },
  {
    id: '11111111-1111-4111-8111-111111111104',
    title: 'Mẹ',
    targetText: 'Mẹ',
    acceptedAnswers: ['Mẹ'],
    contentUnit: 'WORD' as const,
    interactionMode: 'LISTEN_REPEAT' as const,
    version: 1,
    maxAttempts: 3,
    modelAudio: null,
    promptImage: null,
  },
];

test('V19-M01: Mobile pedagogical sorting places short words before phrases and sentences', () => {
  const sorted = sortExercisesPedagogically(SAMPLE_EXERCISES, 'pedagogical');
  assert.deepEqual(
    sorted.map(item => item.contentUnit),
    ['WORD', 'WORD', 'PHRASE', 'SENTENCE'],
  );
  // Shorter syllable count ("Mẹ", 1) comes before 2-syllable ("Con mèo", 2)
  assert.equal(sorted[0]?.targetText, 'Mẹ');
  assert.equal(sorted[1]?.targetText, 'Con mèo');
});

test('V19-M02: Deterministic deck shuffle and stepDeckExercise prev/next wrap predictably', () => {
  const s1 = shuffleDeckDeterministic(SAMPLE_EXERCISES, 20261118);
  const s2 = shuffleDeckDeterministic(SAMPLE_EXERCISES, 20261118);
  assert.deepEqual(
    s1.map(x => x.id),
    s2.map(x => x.id),
  );
  assert.equal(s1.length, SAMPLE_EXERCISES.length);

  const first = s1[0]!;
  const next = stepDeckExercise(s1, first.id, 1, true);
  assert.equal(next?.id, s1[1]?.id);
  const prevWrap = stepDeckExercise(s1, first.id, -1, true);
  assert.equal(prevWrap?.id, s1[s1.length - 1]?.id);
});

test('V19-M03: apps/mobile/App.tsx wires unit chips, deck controls, reset button with 0 node imports, 0 emojis, and 0 forbidden terms', () => {
  const appPath = path.resolve(process.cwd(), 'apps/mobile/App.tsx');
  const src = fs.readFileSync(appPath, 'utf8');

  assert.equal(/\bfrom\s+['"]node:/.test(src), false, 'Mobile App.tsx must not import node:*');
  assert.equal(EMOJI_RX.test(src), false, 'Mobile App.tsx must contain 0 raw Unicode emojis');
  assert.equal(src.includes('speechSynthesis'), false);

  for (const requiredId of [
    'unit-chip-${chip.id}',
    'mobile-deck-position',
    'mobile-deck-prev',
    'mobile-deck-shuffle',
    'mobile-deck-order',
    'mobile-deck-next',
    'mobile-reset-filters',
  ]) {
    assert.equal(src.includes(requiredId), true, `Expected ${requiredId} in apps/mobile/App.tsx`);
  }

  for (const label of [
    'Mọi độ dài',
    'Từ đơn',
    'Cụm từ',
    'Câu ngắn',
    'Bài trước',
    'Xáo bộ học',
    'Thứ tự gốc',
    'Bài tiếp',
    'Đặt lại bộ lọc',
  ]) {
    assert.deepEqual(scanTextForForbiddenUiTerms(label), []);
    assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(label), []);
  }
});
