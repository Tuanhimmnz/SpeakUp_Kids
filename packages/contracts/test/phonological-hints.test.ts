import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PHONOLOGICAL_HINT_DISCLAIMER,
  buildVietnamesePhonologicalCompanionHint,
  selectCompanionDisplayTips,
} from '../src/phonological-hints.js';
import {
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
} from '../src/ui-guardrails.js';

function assertHintGuardrails(hint: ReturnType<typeof buildVietnamesePhonologicalCompanionHint>) {
  assert.equal(hint.audience, 'ADULT_COMPANION_ONLY');
  assert.equal(hint.calibrated, false);
  assert.equal(hint.nonDiagnostic, true);
  assert.equal(hint.disclaimer, PHONOLOGICAL_HINT_DISCLAIMER);

  const textPool = [
    hint.disclaimer,
    ...hint.consonantFocuses.map(item => item.tip),
    ...hint.toneFocuses.map(item => item.tip),
    ...hint.regionalDialectNotes.map(item => item.tip),
    ...hint.coachingTips,
  ];
  for (const text of textPool) {
    assert.deepEqual(scanTextForForbiddenUiTerms(text), [], `Forbidden UI term in: ${text}`);
    assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(text), [], `Forbidden child term in: ${text}`);
  }
}

test('decomposes Vietnamese target words accurately and flags consonant and tone focuses', () => {
  const laNon = buildVietnamesePhonologicalCompanionHint({
    targetText: 'lá non',
    observedTranscript: 'ná lon',
    audience: 'ADULT_COMPANION_ONLY',
  });
  assertHintGuardrails(laNon);
  assert.equal(laNon.syllables.length, 2);
  assert.deepEqual(laNon.syllables[0], {
    index: 0,
    syllable: 'lá',
    valid: true,
    initial: 'l',
    rhyme: 'a',
    tone: 'sắc',
  });
  assert.deepEqual(laNon.syllables[1], {
    index: 1,
    syllable: 'non',
    valid: true,
    initial: 'n',
    rhyme: 'on',
    tone: 'ngang',
  });
  assert.equal(laNon.consonantFocuses.length, 2);
  assert.equal(laNon.consonantFocuses[0].pair, 'l / n');
  assert.equal(laNon.consonantFocuses[0].observedInitial, 'n');
  assert.equal(laNon.consonantFocuses[1].pair, 'l / n');
  assert.equal(laNon.consonantFocuses[1].observedInitial, 'l');

  const nonLa = buildVietnamesePhonologicalCompanionHint({ targetText: 'nón lá' });
  assertHintGuardrails(nonLa);
  assert.deepEqual(
    nonLa.syllables.map(s => ({ initial: s.initial, rhyme: s.rhyme, tone: s.tone })),
    [
      { initial: 'n', rhyme: 'on', tone: 'sắc' },
      { initial: 'l', rhyme: 'a', tone: 'sắc' },
    ],
  );

  const traiCay = buildVietnamesePhonologicalCompanionHint({
    targetText: 'trái cây',
    acceptedAnswers: ['trái cây', 'quả cây'],
  });
  assertHintGuardrails(traiCay);
  assert.deepEqual(
    traiCay.syllables.map(s => ({ initial: s.initial, rhyme: s.rhyme, tone: s.tone })),
    [
      { initial: 'tr', rhyme: 'ai', tone: 'sắc' },
      { initial: 'c', rhyme: 'ây', tone: 'ngang' },
    ],
  );
  assert.ok(traiCay.consonantFocuses.some(f => f.pair === 'tr / ch' && f.initial === 'tr'));
  assert.ok(traiCay.regionalDialectNotes.some(r => r.pair === 'quả / trái'));

  const conRua = buildVietnamesePhonologicalCompanionHint({ targetText: 'con rùa' });
  assertHintGuardrails(conRua);
  assert.deepEqual(
    conRua.syllables.map(s => ({ initial: s.initial, rhyme: s.rhyme, tone: s.tone })),
    [
      { initial: 'c', rhyme: 'on', tone: 'ngang' },
      { initial: 'r', rhyme: 'ua', tone: 'huyền' },
    ],
  );
  assert.ok(conRua.consonantFocuses.some(f => f.pair === 'r / d / gi' && f.initial === 'r'));

  const nguNgon = buildVietnamesePhonologicalCompanionHint({
    targetText: 'ngủ ngon',
    observedTranscript: 'ngũ ngon',
  });
  assertHintGuardrails(nguNgon);
  assert.deepEqual(
    nguNgon.syllables.map(s => ({ initial: s.initial, rhyme: s.rhyme, tone: s.tone })),
    [
      { initial: 'ng', rhyme: 'u', tone: 'hỏi' },
      { initial: 'ng', rhyme: 'on', tone: 'ngang' },
    ],
  );
  assert.equal(nguNgon.toneFocuses.length, 1);
  assert.equal(nguNgon.toneFocuses[0].pair, 'thanh hỏi / thanh ngã');
  assert.equal(nguNgon.toneFocuses[0].tone, 'hỏi');
  assert.equal(nguNgon.toneFocuses[0].observedTone, 'ngã');
});

test('recognizes all required regional dialect pairs and enforces ADULT_COMPANION_ONLY audience', () => {
  const cases: Array<[string, string]> = [
    ['quả táo', 'quả / trái'],
    ['cái bát', 'bát / chén'],
    ['cái muỗng', 'thìa / muỗng'],
    ['con heo', 'lợn / heo'],
    ['cái ly', 'cốc / ly'],
    ['trái khóm', 'dứa / thơm / khóm'],
    ['bắp ngô', 'ngô / bắp'],
    ['đậu xanh', 'đỗ / đậu'],
    ['quả bóng', 'quả bóng / trái banh'],
    ['đóa hoa', 'bông hoa / đóa hoa'],
    ['ba má', 'bố mẹ / ba má'],
    ['xe hơi', 'ô tô / xe hơi'],
    ['xe lửa', 'tàu hỏa / xe lửa'],
    ['đậu phộng', 'hạt lạc / đậu phộng'],
    ['cây dù', 'cái ô / cây dù'],
    ['củ khoai mì', 'củ sắn / củ khoai mì'],
    ['trái roi', 'quả mận / trái roi'],
    ['trái mãng cầu', 'quả na / trái mãng cầu'],
  ];

  for (const [targetText, expectedPair] of cases) {
    const hint = buildVietnamesePhonologicalCompanionHint({ targetText });
    assertHintGuardrails(hint);
    assert.ok(
      hint.regionalDialectNotes.some(note => note.pair === expectedPair),
      `Expected regional pair "${expectedPair}" for "${targetText}"`,
    );
  }

  // Disambiguation: "đậu phộng" shouldn't trigger "đỗ / đậu", and direction phrases ("bên trái", "tay trái", "rẽ trái") shouldn't trigger "quả / trái"
  const peanutHint = buildVietnamesePhonologicalCompanionHint({ targetText: 'đậu phộng' });
  assert.ok(!peanutHint.regionalDialectNotes.some(n => n.pair === 'đỗ / đậu'));
  for (const dirPhrase of ['bên trái', 'tay trái', 'rẽ trái', 'quay trái']) {
    const directionHint = buildVietnamesePhonologicalCompanionHint({ targetText: dirPhrase });
    assertHintGuardrails(directionHint);
    assert.ok(
      !directionHint.regionalDialectNotes.some(n => n.pair === 'quả / trái'),
      `Expected zero quả/trái dialect note for ${dirPhrase}`,
    );
  }

  // selectCompanionDisplayTips prioritizes observation & specific phonological focus tips ahead of 0.8x baseline
  const mixedHint = buildVietnamesePhonologicalCompanionHint({
    targetText: 'lá non',
    observedTranscript: 'ná lon',
    audience: 'ADULT_COMPANION_ONLY',
  });
  const prioritizedTips = selectCompanionDisplayTips(mixedHint, 4);
  assert.ok(prioritizedTips[0]?.startsWith('Quan sát thêm ở '));
  assert.ok(prioritizedTips.some(tip => tip.includes("'l-'")) && prioritizedTips.some(tip => tip.includes("'n-'")));
  assert.equal(prioritizedTips.length <= 4, true);

  // All 6 consonant focus groups (including ng/ngh & c/k/q with qu)
  const ngNghHint = buildVietnamesePhonologicalCompanionHint({ targetText: 'ngôi nghệ' });
  assertHintGuardrails(ngNghHint);
  assert.ok(ngNghHint.consonantFocuses.some(f => f.pair === 'ng / ngh' && f.initial === 'ng'));
  assert.ok(ngNghHint.consonantFocuses.some(f => f.pair === 'ng / ngh' && f.initial === 'ngh'));

  const ckqHint = buildVietnamesePhonologicalCompanionHint({ targetText: 'con kiến quạ' });
  assertHintGuardrails(ckqHint);
  assert.ok(ckqHint.consonantFocuses.some(f => f.pair === 'c / k / q' && f.initial === 'c'));
  assert.ok(ckqHint.consonantFocuses.some(f => f.pair === 'c / k / q' && f.initial === 'k'));
  assert.ok(ckqHint.consonantFocuses.some(f => f.pair === 'c / k / q' && f.initial === 'qu'));

  const sxHint = buildVietnamesePhonologicalCompanionHint({ targetText: 'xanh sẫm' });
  assertHintGuardrails(sxHint);
  assert.ok(sxHint.consonantFocuses.some(f => f.pair === 's / x' && f.initial === 'x'));
  assert.ok(sxHint.consonantFocuses.some(f => f.pair === 's / x' && f.initial === 's'));

  assert.throws(
    () =>
      buildVietnamesePhonologicalCompanionHint({
        targetText: 'lá non',
        audience: 'CHILD',
      }),
    /PHONOLOGICAL_HINTS_ADULT_COMPANION_ONLY/,
  );

  // V24: Repeated directional phrases and homographs must not trigger false regional dialect notes
  for (const nonRegionalPhrase of [
    'bên trái bên trái',
    'trái tim ấm áp',
    'trái đất xanh',
    'đỗ xe ngay ngắn',
    'bãi đỗ xe',
    'đồng cỏ bát ngát',
  ]) {
    const cleanHint = buildVietnamesePhonologicalCompanionHint({ targetText: nonRegionalPhrase });
    assertHintGuardrails(cleanHint);
    assert.deepEqual(
      cleanHint.regionalDialectNotes,
      [],
      `Expected zero regional notes for homograph/directional phrase "${nonRegionalPhrase}"`,
    );
  }

  // V26 post-audit hardening: homophones containing UI guardrail words ("sai", "yếu", "kém", "thua", "bệnh") never throw
  for (const [target, observed] of [
    ['ngôi sao', 'ngôi sai'],
    ['thương yêu', 'thương yếu'],
    ['quả kem', 'quả kém'],
    ['mùa thu', 'mùa thua'],
    ['bệnh viện', 'bến viện'],
  ] as const) {
    const safeHint = buildVietnamesePhonologicalCompanionHint({
      targetText: target,
      observedTranscript: observed,
      audience: 'ADULT_COMPANION_ONLY',
    });
    assertHintGuardrails(safeHint);
    assert.equal(safeHint.coachingTips.length >= 1, true);
  }
});
