import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatVietnameseG2pUnitDisplay,
  scanChildSurfaceTextForForbiddenTerms,
  type VietnameseG2pUnitKind,
} from '../src/index.js';

test('V23-G2P-01: formatVietnameseG2pUnitDisplay maps raw G2P initial codes onto school orthography with syllableText disambiguation', () => {
  const initialCases: ReadonlyArray<{
    readonly rawCode: string;
    readonly syllableText?: string;
    readonly expected: string;
  }> = [
    { rawCode: '∅', syllableText: 'ăn', expected: 'âm mở' },
    { rawCode: '', syllableText: 'ấm', expected: 'âm mở' },
    { rawCode: '   ', syllableText: 'ơi', expected: 'âm mở' },
    { rawCode: 'âm mở', syllableText: 'áo', expected: 'âm mở' },
    { rawCode: 'd_', syllableText: 'đá', expected: 'đ' },
    { rawCode: 'd_', syllableText: 'tá', expected: 'đ' },
    { rawCode: 'f', syllableText: 'phở', expected: 'ph' },
    { rawCode: 'f', syllableText: 'bở', expected: 'ph' },
    { rawCode: 'z', syllableText: 'dâu', expected: 'd' },
    { rawCode: 'z', syllableText: 'da', expected: 'd' },
    { rawCode: 'z', syllableText: 'gia', expected: 'gi' },
    { rawCode: 'z', syllableText: 'gió', expected: 'gi' },
    { rawCode: 'z', syllableText: 'gì', expected: 'gi' },
    { rawCode: 'z', syllableText: 'giếng', expected: 'gi' },
    { rawCode: 'z', syllableText: 'râu', expected: 'd' },
    { rawCode: 'k', syllableText: 'cái', expected: 'c' },
    { rawCode: 'k', syllableText: 'cổ', expected: 'c' },
    { rawCode: 'k', syllableText: 'kẹo', expected: 'k' },
    { rawCode: 'k', syllableText: 'kính', expected: 'k' },
    { rawCode: 'k', syllableText: 'ký', expected: 'k' },
    { rawCode: 'k', syllableText: 'quả', expected: 'qu' },
    { rawCode: 'k', syllableText: 'quốc', expected: 'qu' },
    { rawCode: 'k', syllableText: 'tím', expected: 'k' },
    { rawCode: 'k', syllableText: 'táo', expected: 'c' },
    { rawCode: 'k', expected: 'c' },
    { rawCode: 'q', syllableText: 'qua', expected: 'qu' },
    { rawCode: 'ng', syllableText: 'ngô', expected: 'ng' },
    { rawCode: 'ng', syllableText: 'nghê', expected: 'ngh' },
    { rawCode: 'ng', syllableText: 'nghệ', expected: 'ngh' },
    { rawCode: 'ng', syllableText: 'nhỉ', expected: 'ngh' },
    { rawCode: 'g', syllableText: 'gà', expected: 'g' },
    { rawCode: 'g', syllableText: 'ghế', expected: 'gh' },
    { rawCode: 'g', syllableText: 'ghi', expected: 'gh' },
    { rawCode: 'g', syllableText: 'kế', expected: 'gh' },
    { rawCode: 'tr', syllableText: 'tre', expected: 'tr' },
    { rawCode: 'ch', syllableText: 'che', expected: 'ch' },
    { rawCode: 's', syllableText: 'sao', expected: 's' },
    { rawCode: 'x', syllableText: 'xao', expected: 'x' },
    { rawCode: 'l', syllableText: 'lửa', expected: 'l' },
    { rawCode: 'n', syllableText: 'nửa', expected: 'n' },
  ];

  for (const tc of initialCases) {
    const actual = formatVietnameseG2pUnitDisplay('initial', tc.rawCode, tc.syllableText);
    assert.equal(
      actual,
      tc.expected,
      `formatVietnameseG2pUnitDisplay('initial', ${JSON.stringify(tc.rawCode)}, ${JSON.stringify(tc.syllableText)})`,
    );
  }
});

test('V23-G2P-02: formatVietnameseG2pUnitDisplay maps off-glides (-j/-w), open diphthongs, and medial -w- rimes onto Vietnamese school orthography', () => {
  const rimeCases: ReadonlyArray<{
    readonly rawCode: string;
    readonly syllableText?: string;
    readonly expected: string;
  }> = [
    { rawCode: 'aj', syllableText: 'cái', expected: 'ai' },
    { rawCode: 'ăj', syllableText: 'tay', expected: 'ay' },
    { rawCode: 'âj', syllableText: 'cây', expected: 'ây' },
    { rawCode: 'aw', syllableText: 'sao', expected: 'ao' },
    { rawCode: 'ăw', syllableText: 'đau', expected: 'au' },
    { rawCode: 'âw', syllableText: 'dâu', expected: 'âu' },
    { rawCode: 'ew', syllableText: 'mèo', expected: 'eo' },
    { rawCode: 'êw', syllableText: 'lều', expected: 'êu' },
    { rawCode: 'oj', syllableText: 'voi', expected: 'oi' },
    { rawCode: 'ôj', syllableText: 'đôi', expected: 'ôi' },
    { rawCode: 'ơj', syllableText: 'bơi', expected: 'ơi' },
    { rawCode: 'uj', syllableText: 'núi', expected: 'ui' },
    { rawCode: 'ưj', syllableText: 'gửi', expected: 'ưi' },
    { rawCode: 'iw', syllableText: 'dịu', expected: 'iu' },
    { rawCode: 'ưw', syllableText: 'hưu', expected: 'ưu' },
    { rawCode: 'iêw', syllableText: 'diều', expected: 'iêu' },
    { rawCode: 'iêw', syllableText: 'yêu', expected: 'yêu' },
    { rawCode: 'ươw', syllableText: 'hươu', expected: 'ươu' },
    { rawCode: 'uôj', syllableText: 'chuối', expected: 'uôi' },
    { rawCode: 'ươj', syllableText: 'cười', expected: 'ươi' },
    { rawCode: 'iê', syllableText: 'mía', expected: 'ia' },
    { rawCode: 'ươ', syllableText: 'lửa', expected: 'ưa' },
    { rawCode: 'uô', syllableText: 'lúa', expected: 'ua' },
    { rawCode: 'wa', syllableText: 'hoa', expected: 'oa' },
    { rawCode: 'wa', syllableText: 'quả', expected: 'a' },
    { rawCode: 'wan', syllableText: 'toán', expected: 'oan' },
    { rawCode: 'waj', syllableText: 'hoài', expected: 'oai' },
    { rawCode: 'waj', syllableText: 'quai', expected: 'ai' },
    { rawCode: 'wăj', syllableText: 'xoay', expected: 'oay' },
    { rawCode: 'wăj', syllableText: 'quay', expected: 'ay' },
    { rawCode: 'we', syllableText: 'khỏe', expected: 'oe' },
    { rawCode: 'wew', syllableText: 'ngoẹo', expected: 'oeo' },
    { rawCode: 'wê', syllableText: 'huệ', expected: 'uê' },
    { rawCode: 'wê', syllableText: 'quê', expected: 'ê' },
    { rawCode: 'wân', syllableText: 'xuân', expected: 'uân' },
    { rawCode: 'wân', syllableText: 'quần', expected: 'ân' },
    { rawCode: 'wâj', syllableText: 'khuây', expected: 'uây' },
    { rawCode: 'wi', syllableText: 'thủy', expected: 'uy' },
    { rawCode: 'wi', syllableText: 'quý', expected: 'y' },
    { rawCode: 'wiw', syllableText: 'khuỷu', expected: 'uyu' },
    { rawCode: 'wiê', syllableText: 'khuya', expected: 'uya' },
    { rawCode: 'wiêt', syllableText: 'tuyết', expected: 'uyêt' },
    { rawCode: 'wiêt', syllableText: 'quyết', expected: 'yêt' },
    { rawCode: 'wuôc', syllableText: 'quốc', expected: 'ôc' },
    { rawCode: 'i', syllableText: 'mỹ', expected: 'y' },
    { rawCode: 'i', syllableText: 'bí', expected: 'i' },
    { rawCode: 'iên', syllableText: 'yên', expected: 'yên' },
    { rawCode: 'on', syllableText: 'nón', expected: 'on' },
    { rawCode: 'ang', syllableText: 'bàng', expected: 'ang' },
  ];

  for (const tc of rimeCases) {
    const actual = formatVietnameseG2pUnitDisplay('rime', tc.rawCode, tc.syllableText);
    assert.equal(
      actual,
      tc.expected,
      `formatVietnameseG2pUnitDisplay('rime', ${JSON.stringify(tc.rawCode)}, ${JSON.stringify(tc.syllableText)})`,
    );
  }
});

test('V23-G2P-03: formatted outputs never leak raw G2P tokens (∅, d_, aj, ăw) or forbidden child-surface terms', () => {
  const rawLeakSamples: ReadonlyArray<readonly [VietnameseG2pUnitKind, string, string]> = [
    ['initial', '∅', 'ăn'],
    ['initial', 'd_', 'đèn'],
    ['initial', 'f', 'phố'],
    ['initial', 'z', 'giỏ'],
    ['initial', 'k', 'cái'],
    ['rime', 'aj', 'cái'],
    ['rime', 'ăw', 'đau'],
    ['rime', 'âj', 'cây'],
    ['rime', 'iêw', 'diều'],
    ['rime', 'ươj', 'tươi'],
  ];

  for (const [kind, raw, syl] of rawLeakSamples) {
    const formatted = formatVietnameseG2pUnitDisplay(kind, raw, syl);
    assert.equal(formatted.includes('∅'), false);
    assert.equal(formatted.includes('d_'), false);
    assert.equal(formatted.includes('j'), false);
    assert.equal(formatted.includes('w'), false);
    assert.equal(formatted.includes('%'), false);
    assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(formatted), []);
  }
});
