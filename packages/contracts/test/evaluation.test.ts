import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AdminExerciseInput,
  VN_DATA_PROTECTION_COMPLIANCE,
  assessMicPreflightLevel,
  auditTextForOutdatedVnLegalCitations,
  evaluateTranscript,
  evaluateVnLawConsentReadiness,
  scanChildSurfaceTextForForbiddenTerms,
} from '../src/index.js';

test('missing Vietnamese diacritics abstains rather than accepting the target', () => {
  const result = evaluateTranscript({ transcript: 'con meo', acceptedAnswers: ['con mèo'], recognitionConfidence: null });
  assert.equal(result.feedbackCode, 'NEEDS_REVIEW');
  assert.equal(result.eligible, false);
  assert.equal(result.recognitionConfidence, null);
});

test('Matrix #1: NFC vs NFD, whitespace, punctuation, and casing normalize to exact match without stripping diacritics', () => {
  const nfcTarget = 'Con mèo'.normalize('NFC');
  const nfdTranscript = '  con   mèo!.,? '.normalize('NFD');
  const matched = evaluateTranscript({
    transcript: nfdTranscript,
    acceptedAnswers: [nfcTarget],
    recognitionConfidence: null,
  });
  assert.equal(matched.ruleVersion, 'transcript-exact-v1');
  assert.equal(matched.calibrated, false);
  assert.equal(matched.normalizedTranscript, 'con mèo');
  assert.equal(matched.feedbackCode, 'TARGET_MATCHED');
  assert.equal(matched.eligible, true);
  assert.equal(matched.recognitionConfidence, null);

  for (const wrongTone of ['con meo', 'con méo', 'con mẹo', 'con mẻo', 'con mẽo']) {
    const abstained = evaluateTranscript({
      transcript: wrongTone,
      acceptedAnswers: [nfcTarget],
      recognitionConfidence: 0.99,
    });
    assert.equal(abstained.feedbackCode, 'NEEDS_REVIEW', `Expected NEEDS_REVIEW for ${wrongTone}`);
    assert.equal(abstained.eligible, false);
  }

  for (const formatChars of [
    'con m\u200bèo',
    'con m\u00adèo',
    '\uFEFFcon mèo',
    'con\u200b mèo',
    'con me\u200b\u0300o',
    'con\u0085mèo',
  ]) {
    const normalized = evaluateTranscript({
      transcript: formatChars,
      acceptedAnswers: [nfcTarget],
      recognitionConfidence: null,
    });
    assert.equal(normalized.normalizedTranscript, 'con mèo', `Failed on ${JSON.stringify(formatChars)}`);
    assert.equal(normalized.feedbackCode, 'TARGET_MATCHED');
    assert.equal(normalized.eligible, true);
  }

  // Zero-width format chars (\u200b, \u00ad, \uFEFF) without a real space do not invent a word boundary
  for (const gluedInput of ['con\u200bmèo', 'con\u00admèo', 'con\uFEFFmèo']) {
    const gluedWords = evaluateTranscript({
      transcript: gluedInput,
      acceptedAnswers: [nfcTarget],
      recognitionConfidence: null,
    });
    assert.equal(gluedWords.normalizedTranscript, 'conmèo');
    assert.equal(gluedWords.feedbackCode, 'NEEDS_REVIEW');
    assert.equal(gluedWords.eligible, false);
  }
});

test('Matrix #2: empty or punctuation-only transcript and empty acceptedAnswers never match', () => {
  for (const emptyTranscript of ['', '   ', '... !? ---', '\u200b\u00ad']) {
    const res = evaluateTranscript({
      transcript: emptyTranscript,
      acceptedAnswers: ['con mèo'],
      recognitionConfidence: null,
    });
    assert.equal(res.normalizedTranscript, '');
    assert.equal(res.feedbackCode, 'NEEDS_REVIEW');
    assert.equal(res.eligible, false);
  }

  for (const invalidAnswers of [[], ['   '], ['!!!', '\u200b']]) {
    const res = evaluateTranscript({
      transcript: 'con mèo',
      acceptedAnswers: invalidAnswers,
      recognitionConfidence: null,
    });
    assert.equal(res.feedbackCode, 'NEEDS_REVIEW');
    assert.equal(res.eligible, false);
  }

  assert.throws(
    () =>
      AdminExerciseInput.parse({
        title: 'Bài trống',
        targetText: '   ',
        acceptedAnswers: ['   '],
        contentUnit: 'WORD',
        interactionMode: 'LISTEN_REPEAT',
        ageBands: ['4-6'],
        modelAudio: '/audio/test.wav',
        promptImage: null,
        mediaLicense: 'CC0-1.0',
        mediaSource: 'Internal studio',
      }),
    (err: { name?: string }) => err?.name === 'ZodError',
  );

  assert.throws(
    () =>
      AdminExerciseInput.parse({
        title: '\u200b\u00ad',
        targetText: 'con mèo',
        acceptedAnswers: ['con mèo'],
        contentUnit: 'WORD',
        interactionMode: 'LISTEN_REPEAT',
        ageBands: ['4-6'],
        modelAudio: '/audio/test.wav',
        promptImage: null,
        mediaLicense: 'CC0-1.0',
        mediaSource: 'Internal studio',
      }),
    (err: { name?: string }) => err?.name === 'ZodError',
  );
});

test('Matrix #3: exact approved answer policy rejects unapproved negation or extra words while accepting approved variants', () => {
  const negation = evaluateTranscript({
    transcript: 'không phải con mèo',
    acceptedAnswers: ['con mèo'],
    recognitionConfidence: null,
  });
  assert.equal(negation.feedbackCode, 'NEEDS_REVIEW');
  assert.equal(negation.eligible, false);

  const extraWords = evaluateTranscript({
    transcript: 'con mèo đang chạy ngoài sân',
    acceptedAnswers: ['con mèo'],
    recognitionConfidence: null,
  });
  assert.equal(extraWords.feedbackCode, 'NEEDS_REVIEW');
  assert.equal(extraWords.eligible, false);

  const approvedVariant = evaluateTranscript({
    transcript: 'Dạ con mèo ạ!',
    acceptedAnswers: ['con mèo', 'dạ con mèo', 'dạ con mèo ạ'],
    recognitionConfidence: null,
  });
  assert.equal(approvedVariant.feedbackCode, 'TARGET_MATCHED');
  assert.equal(approvedVariant.eligible, true);
});

test('VN-Law & Speech I-01 Contract: sensitive child data compliance (91/2025/QH15, 356/2025/NĐ-CP, 102/2016/QH13), 7-8 assent, and mic preflight technical guidance', () => {
  assert.equal(VN_DATA_PROTECTION_COMPLIANCE.dataClassification, 'SENSITIVE_CHILD_PERSONAL_DATA');
  assert.equal(VN_DATA_PROTECTION_COMPLIANCE.processingScope, 'LOCAL_INTERNAL_ASR_ONLY');
  assert.equal(VN_DATA_PROTECTION_COMPLIANCE.rawAudioRetentionDays, 30);
  assert.equal(VN_DATA_PROTECTION_COMPLIANCE.systemAuditRetentionDays, 90);
  assert.equal(VN_DATA_PROTECTION_COMPLIANCE.requiresUncheckedGuardianOptIn, true);
  assert.equal(VN_DATA_PROTECTION_COMPLIANCE.requiresChildAssentFromAge, 7);
  assert.equal(VN_DATA_PROTECTION_COMPLIANCE.zeroThirdPartyCloudTransfer, true);

  const statuteCodes = VN_DATA_PROTECTION_COMPLIANCE.statutes.map(s => s.code);
  assert.deepEqual(statuteCodes, [
    '91/2025/QH15',
    '356/2025/NĐ-CP',
    '102/2016/QH13',
    '24/2018/QH14',
    '116/2025/QH15',
    '134/2025/QH15',
  ]);
  for (const st of VN_DATA_PROTECTION_COMPLIANCE.statutes) {
    assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(st.scopeSummaryVi), []);
    assert.deepEqual(auditTextForOutdatedVnLegalCitations(st.scopeSummaryVi), []);
  }

  // Standalone Decree 13/2023 citation without 91/2025 or 356/2025 is flagged
  assert.deepEqual(
    auditTextForOutdatedVnLegalCitations('Tuân thủ Nghị định 13/2023/NĐ-CP về bảo vệ dữ liệu cá nhân.'),
    ['OUTDATED_STANDALONE_STANDALONE_DECREE_13_2023'.replace('STANDALONE_STANDALONE_', 'STANDALONE_')],
  );
  // Historical transition reference alongside 91/2025 or 356/2025 is permitted
  assert.deepEqual(
    auditTextForOutdatedVnLegalCitations(
      'Tuân thủ Luật 91/2025/QH15 và Nghị định 356/2025/NĐ-CP (thay thế Nghị định 13/2023/NĐ-CP).',
    ),
    [],
  );

  // Guardian unchecked state blocks consent grant
  const unchecked46 = evaluateVnLawConsentReadiness({
    ageBand: '4-6',
    guardianChecked: false,
    consentActive: false,
  });
  assert.equal(unchecked46.canGrantGuardianConsent, false);
  assert.equal(unchecked46.canStartRecording, false);
  assert.equal(unchecked46.reasonCode, 'GUARDIAN_CHECKBOX_REQUIRED');

  // 7-8 ageBand requires both guardian consent and child assent
  const declinedAssent78 = evaluateVnLawConsentReadiness({
    ageBand: '7-8',
    guardianChecked: true,
    consentActive: true,
    childAssentConfirmed: false,
  });
  assert.equal(declinedAssent78.requiresChildAssent, true);
  assert.equal(declinedAssent78.canStartRecording, false);
  assert.equal(declinedAssent78.reasonCode, 'CHILD_ASSENT_REQUIRED_7_8');

  const ready78 = evaluateVnLawConsentReadiness({
    ageBand: '7-8',
    guardianChecked: true,
    consentActive: true,
    childAssentConfirmed: true,
  });
  assert.equal(ready78.canStartRecording, true);
  assert.equal(ready78.reasonCode, 'READY');

  // I-01 Mic Preflight technical level guidance never uses forbidden judgment words
  for (const [rms, clip, expectedState] of [
    [0, 0, 'IDLE'],
    [0.003, 0, 'TOO_QUIET'],
    [0.05, 0, 'READY'],
    [0.4, 0.05, 'TOO_LOUD'],
  ] as const) {
    const assessment = assessMicPreflightLevel(rms, clip);
    assert.equal(assessment.state, expectedState);
    assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(`${assessment.label} ${assessment.hint}`), []);
  }
});


