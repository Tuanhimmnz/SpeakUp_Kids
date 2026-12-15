import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  interleaveExercisesFeatured,
  matchesCanonicalPhonemeGroup10,
  sanitizeObservedTranscriptForCompanion,
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
  sortExercisesPedagogically,
  stripInvisibleFormatChars,
} from '../src/index.ts';

test('V28-GUARD-01: stripInvisibleFormatChars removes zero-width, bidi, word-joiner, BOM, and soft-hyphen chars with zero node:* imports', () => {
  const guardrailsSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'packages/contracts/src/ui-guardrails.ts'),
    'utf8',
  );
  assert.equal(/\bfrom\s+['"]node:/i.test(guardrailsSrc), false, 'ui-guardrails.ts must keep 0 node:* imports');

  assert.equal(stripInvisibleFormatChars(''), '');
  assert.equal(
    stripInvisibleFormatChars('9\u200B0\u200C\u200D\u200E\u200F%'),
    '90%',
  );
  assert.equal(
    stripInvisibleFormatChars('F\u00AD\u202A\u202B\u202C\u202D\u202E1'),
    'F1',
  );
  assert.equal(
    stripInvisibleFormatChars('G\u2060\u2061\u2062\u2063\u2064\u206A\u206FO\uFEFFP'),
    'GOP',
  );
  assert.equal(
    stripInvisibleFormatChars('Bé \u200Bđọc \u00ADrất \uFEFFrõ \u2060ràng!'),
    'Bé đọc rất rõ ràng!',
  );
});

test('V28-GUARD-02: scanChildSurfaceTextForForbiddenTerms catches invisible-split "90\\u200B%", "F\\u00AD1", "GOP\\uFEFF", and NFD-interleaved shaming/clinical tokens', () => {
  const percentSplitVariants = [
    '90\u200B%',
    '9\u200C0\u00AD%',
    '85,5\u2060%',
    '100\uFEFF%',
    'Đạt 95\u202A%\u202C hôm nay',
    'Tỉ lệ %\u200B',
  ];
  for (const sample of percentSplitVariants) {
    const hits = scanChildSurfaceTextForForbiddenTerms(sample);
    assert.equal(
      hits.includes('%'),
      true,
      `Expected '%' violation for invisible-split sample ${JSON.stringify(sample)}, got ${JSON.stringify(hits)}`,
    );
  }

  const f1SplitVariants = [
    'F1',
    'F\u00AD1',
    'F\u200B1',
    'f\u20601',
    'Chỉ số F\u202A1\u202C đạt cao',
    'f\uFEFF1 = 0.89',
  ];
  for (const sample of f1SplitVariants) {
    const hits = scanChildSurfaceTextForForbiddenTerms(sample);
    assert.equal(
      hits.includes('F1'),
      true,
      `Expected 'F1' violation for ${JSON.stringify(sample)}, got ${JSON.stringify(hits)}`,
    );
  }

  const gopSplitVariants = [
    'GOP',
    'GOP\uFEFF',
    'G\u200BO\u00ADP',
    'điểm g\u2060op âm đầu',
    'G\u202AOP\u202E -1.8',
  ];
  for (const sample of gopSplitVariants) {
    const hits = scanChildSurfaceTextForForbiddenTerms(sample);
    assert.equal(
      hits.includes('GOP'),
      true,
      `Expected 'GOP' violation for ${JSON.stringify(sample)}, got ${JSON.stringify(hits)}`,
    );
  }

  // Invisible chars wedged between NFD base vowels and combining Vietnamese tone marks cannot bypass guardrails
  assert.equal(scanChildSurfaceTextForForbiddenTerms('ke\u200B\u0301m').includes('kém'), true);
  assert.equal(scanChildSurfaceTextForForbiddenTerms('lô\u00AD\u0303i').includes('lỗi'), true);
  assert.equal(scanChildSurfaceTextForForbiddenTerms('yê\uFEFF\u0301u').includes('yếu'), true);
  assert.equal(scanTextForForbiddenUiTerms('châ\u200B\u0309n đoa\u2060\u0301n').includes('chẩn đoán'), true);
  assert.equal(scanTextForForbiddenUiTerms('điê\u00AD\u0309m pha\u200B\u0301t âm').includes('điểm phát âm'), true);

  // Accented Vietnamese words ("đóng góp", "góp vui", "gộp lại") & JSX style quotes never false-trigger
  for (const cleanSample of [
    'Mình đã nghe được rồi!',
    'Con đóng góp câu chuyện rất hay!',
    'Cả nhà cùng góp vui đọc truyện buổi tối.',
    'Mình gộp hai tiếng lại thật êm nhé!',
    "style={{ width: '100%' }}",
  ]) {
    assert.deepEqual(
      scanChildSurfaceTextForForbiddenTerms(cleanSample),
      [],
      `Unexpected false positive on clean sample: ${cleanSample}`,
    );
  }
});

test('V28-GUARD-03: sanitizeObservedTranscriptForCompanion neutralizes invisible-split GOP/F1/% and curriculum sorting stays deterministic', () => {
  for (const dirty of ['GOP\uFEFF -2.45', 'F\u00AD1 90\u200B%', 'con mèo GOP\u200B sai\u00AD']) {
    const sanitized = sanitizeObservedTranscriptForCompanion(dirty);
    if (sanitized !== null) {
      assert.deepEqual(
        scanChildSurfaceTextForForbiddenTerms(sanitized),
        [],
        `Sanitized transcript leaked forbidden term: ${sanitized}`,
      );
    }
  }

  // Deterministic featured & pedagogical sorting + 10-group coda matcher parity check
  const sampleDeck = [
    {
      id: '00000000-0000-4000-8000-000000000022',
      targetText: 'con thuyền lớn',
      contentUnit: 'PHRASE' as const,
      promptImage: '/illustrations/v40-mega/con-thuyen.svg',
    },
    {
      id: '00000000-0000-4000-8000-000000000021',
      targetText: 'búp sen',
      contentUnit: 'WORD' as const,
      promptImage: '/illustrations/v39-expanded/bup-sen.svg',
    },
  ];
  const ped = sortExercisesPedagogically(sampleDeck, 'pedagogical');
  assert.equal(ped[0]?.targetText, 'búp sen');
  assert.equal(interleaveExercisesFeatured(sampleDeck).length, 2);
  assert.equal(matchesCanonicalPhonemeGroup10('búp sen', 'm/p'), true);
  assert.equal(matchesCanonicalPhonemeGroup10('búp sen', 'n/ng'), true);
});
