import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DRAWABLE_TOPICS,
  buildContentLibrary10k,
  isSemanticallyCompatible,
} from '../../../scripts/generate-content-library-10k.ts';

const FORBIDDEN_ABSURD_PHRASES = [
  'mưa tím',
  'tay ngọt',
  'ông rộng',
  'nước ngoan',
  'vui nâu',
  'một sạch',
  'mười múa lân ngọt',
  'bát ngoan',
  'cơm cam',
  'thầy xanh',
  'chào tím',
  'đèn thơm',
  'sáng ngoan',
  'ông nội ngoan',
];

test('isSemanticallyCompatible rejects absurd noun-modifier and prefix-noun pairs (V-03)', () => {
  assert.equal(isSemanticallyCompatible('thời tiết', 'mưa', 'tím'), false);
  assert.equal(isSemanticallyCompatible('cơ thể', 'tay', 'ngọt'), false);
  assert.equal(isSemanticallyCompatible('gia đình', 'ông', 'rộng'), false);
  assert.equal(isSemanticallyCompatible('gia đình', 'ông nội', 'ngoan'), false);
  assert.equal(isSemanticallyCompatible('đồ uống', 'nước', 'ngoan'), false);
  assert.equal(isSemanticallyCompatible('cảm xúc', 'vui', 'nâu'), false);
  assert.equal(isSemanticallyCompatible('số đếm', 'một', 'sạch'), false);
  assert.equal(isSemanticallyCompatible('mùa và lễ Tết', 'múa lân', 'ngọt', 'mười'), false);
  assert.equal(isSemanticallyCompatible('đồ bếp', 'bát', 'ngoan'), false);
  assert.equal(isSemanticallyCompatible('thức ăn', 'cơm', 'cam'), false);
  assert.equal(isSemanticallyCompatible('nghề nghiệp', 'thầy', 'xanh'), false);
  assert.equal(isSemanticallyCompatible('chào hỏi và lễ phép', 'chào', 'tím'), false);
  assert.equal(isSemanticallyCompatible('an toàn', 'đèn', 'thơm'), false);
  assert.equal(isSemanticallyCompatible('thời gian', 'sáng', 'ngoan'), false);

  assert.equal(isSemanticallyCompatible('con vật', 'con mèo', 'nhỏ'), true);
  assert.equal(isSemanticallyCompatible('trái cây', 'quả táo', 'ngọt'), true);
  assert.equal(isSemanticallyCompatible('thời tiết', 'mưa rào', 'mát'), true);
});

test('10,000 generated Vietnamese items enforce V-01, V-02, V-03, V-10, V-11, V-12', () => {
  const lib = buildContentLibrary10k();
  assert.equal(lib.total, 10000);
  assert.equal(lib.byContentUnit.WORD, 5000);
  assert.equal(lib.byContentUnit.PHRASE, 3500);
  assert.equal(lib.byContentUnit.SENTENCE, 1500);

  // V-01 & V-02: Machine-generated items start at VALIDATED (0 REVIEWED, 0 SAMPLED) until human review
  assert.equal(lib.byApprovalTier.VALIDATED, 10000);
  assert.equal(lib.byApprovalTier.REVIEWED, 0);
  assert.equal(lib.byApprovalTier.SAMPLED, 0);
  assert.equal(lib.batches.length, 18);
  for (const batch of lib.batches) {
    assert.equal(batch.status, 'PENDING_HUMAN_SAMPLE');
    assert.equal(batch.sampleSize, 50);
  }

  for (const item of lib.items) {
    assert.equal(item.approvalTier, 'VALIDATED');
    // V-11: Self-generated items use PROJECT-OWNED-1.0, never external CC-BY-SA-4.0
    assert.equal(item.licenseId, 'PROJECT-OWNED-1.0');

    // V-03: Zero absurd phrases in targetText (whole-word match)
    for (const bad of FORBIDDEN_ABSURD_PHRASES) {
      const pattern = new RegExp(`(?:^|\\s)${bad}(?:$|\\s)`, 'u');
      assert.equal(
        pattern.test(item.targetText),
        false,
        `Found forbidden absurd phrase "${bad}" in item ${item.slug}: "${item.targetText}"`,
      );
    }

    // V-10: PICTURE_NAMING only for drawable topics with dedicated /illustrations/items/*.svg
    if (item.interactionMode === 'PICTURE_NAMING') {
      assert.equal(
        DRAWABLE_TOPICS.has(item.topic),
        true,
        `Non-drawable topic "${item.topic}" must not use PICTURE_NAMING (${item.slug})`,
      );
      assert.ok(
        item.promptImage && item.promptImage.startsWith('/illustrations/items/') && item.promptImage.endsWith('.svg'),
        `PICTURE_NAMING item ${item.slug} must have dedicated item SVG promptImage, got ${item.promptImage}`,
      );
    }
  }
});
