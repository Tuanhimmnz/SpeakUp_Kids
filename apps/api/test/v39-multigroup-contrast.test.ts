import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  MEANINGFUL_VIETNAMESE_LN_SYLLABLES,
  analyzeVietnameseText,
  buildLnChildFeedbackCopy,
  deriveCodaMinimalFoil,
  deriveLnMinimalFoil,
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
} from '@speakup/contracts';
import {
  CENTRAL_HOME_REGIONAL_TIP,
  NORTH_HOME_REGIONAL_TIP,
  PER_PHONEME_CONTRAST_MARGINS,
  SOUTH_HOME_REGIONAL_TIP,
  deriveAnyFastPartialContrastFoil,
  fuseHybridLnVerdict,
  resolveContrastGroupMargins,
} from '../src/ln-contrast-fusion.js';

const EXPECTED_10_GROUPS: Readonly<
  Record<string, { targetMargin: number; foilMargin: number; benchmarkCount: number }>
> = {
  'l/n': { targetMargin: 0.28, foilMargin: -0.22, benchmarkCount: 60 },
  'tr/ch': { targetMargin: 0.24, foilMargin: -0.2, benchmarkCount: 44 },
  's/x': { targetMargin: 0.22, foilMargin: -0.18, benchmarkCount: 44 },
  'r/d/gi': { targetMargin: 0.24, foilMargin: -0.2, benchmarkCount: 40 },
  'hỏi/ngã': { targetMargin: 0.2, foilMargin: -0.18, benchmarkCount: 48 },
  'n/ng': { targetMargin: 0.22, foilMargin: -0.18, benchmarkCount: 40 },
  't/c': { targetMargin: 0.22, foilMargin: -0.18, benchmarkCount: 40 },
  'm/p': { targetMargin: 0.22, foilMargin: -0.18, benchmarkCount: 40 },
  'ng/ngh': { targetMargin: 0.26, foilMargin: -0.22, benchmarkCount: 32 },
  'c/k/q': { targetMargin: 0.26, foilMargin: -0.22, benchmarkCount: 32 },
};

test('V39.1: deriveCodaMinimalFoil derives valid NFC Vietnamese coda swaps (-n<->-ng, -t<->-c, -m<->-p) preserving tone placement', () => {
  const nToNg = deriveCodaMinimalFoil('cái bàn');
  assert.deepEqual(nToNg, {
    foilText: 'cái bàng',
    codaPair: 'n/ng',
    focusIndex: 1,
  });

  const ngToN = deriveCodaMinimalFoil('con đường');
  assert.deepEqual(ngToN, {
    foilText: 'con đườn',
    codaPair: 'n/ng',
    focusIndex: 1,
  });

  const tToC = deriveCodaMinimalFoil('đôi mắt');
  assert.deepEqual(tToC, {
    foilText: 'đôi mắc',
    codaPair: 't/c',
    focusIndex: 1,
  });

  const singleHat = deriveCodaMinimalFoil('hạt');
  assert.deepEqual(singleHat, {
    foilText: 'hạc',
    codaPair: 't/c',
    focusIndex: 0,
  });

  const diphthongCoda = deriveCodaMinimalFoil('viên thuốc');
  assert.deepEqual(diphthongCoda, {
    foilText: 'viêng thuốc',
    codaPair: 'n/ng',
    focusIndex: 0,
  });

  const classifierSkip = deriveCodaMinimalFoil('con vịt');
  assert.deepEqual(classifierSkip, {
    foilText: 'con vịc',
    codaPair: 't/c',
    focusIndex: 1,
  });

  const mToP = deriveCodaMinimalFoil('nồi cơm');
  assert.ok(mToP);
  assert.equal(mToP.codaPair, 'm/p');
  assert.equal(mToP.focusIndex, 1);
  assert.equal(mToP.foilText, 'nồi cợp');
  assert.equal(analyzeVietnameseText(mToP.foilText).valid, true);

  const pToM = deriveCodaMinimalFoil('hộp quà');
  assert.deepEqual(pToM, {
    foilText: 'hộm quà',
    codaPair: 'm/p',
    focusIndex: 0,
  });

  for (const sample of [
    'cái bàn',
    'cái bảng',
    'đôi mắt',
    'hạt',
    'nồi cơm',
    'cây nấm',
    'hộp quà',
    'hoàng hôn',
    'buồng chuối',
  ]) {
    const res = deriveCodaMinimalFoil(sample);
    assert.ok(res, `Expected non-null coda foil for "${sample}"`);
    assert.equal(res.foilText, res.foilText.normalize('NFC'));
    assert.equal(
      analyzeVietnameseText(res.foilText).valid,
      true,
      `Derived coda foil "${res.foilText}" for "${sample}" must be valid Vietnamese`,
    );
  }

  assert.equal(deriveCodaMinimalFoil('hoa mơ'), null);
  assert.equal(deriveCodaMinimalFoil('cá thu'), null);
  assert.equal(deriveCodaMinimalFoil('   '), null);
});

test('V39.2: deriveAnyFastPartialContrastFoil integrates coda minimal-pair derivation alongside initial and tone swaps', () => {
  assert.equal(deriveAnyFastPartialContrastFoil('nón lá'), 'lón lá');
  assert.equal(deriveAnyFastPartialContrastFoil('cây tre'), 'cây che');
  assert.equal(deriveAnyFastPartialContrastFoil('hoa sen'), 'hoa xen');
  assert.equal(deriveAnyFastPartialContrastFoil('củ nghệ'), 'cũ nghệ');
  assert.equal(deriveAnyFastPartialContrastFoil('cái bàn'), 'cái bàng');
  assert.equal(deriveAnyFastPartialContrastFoil('đôi mắt'), 'đôi mắc');
  assert.equal(deriveAnyFastPartialContrastFoil('hạt'), 'hạc');
  assert.equal(deriveAnyFastPartialContrastFoil('hộp quà'), 'hộm quà');
});

test('V39.3: PER_PHONEME_CONTRAST_MARGINS and resolveContrastGroupMargins cover all 10 phoneme and coda contrast groups', () => {
  assert.equal(Object.keys(PER_PHONEME_CONTRAST_MARGINS).length, 10);
  for (const [group, expected] of Object.entries(EXPECTED_10_GROUPS)) {
    assert.deepEqual(PER_PHONEME_CONTRAST_MARGINS[group], {
      targetMargin: expected.targetMargin,
      foilMargin: expected.foilMargin,
    });
  }

  const representativePairs: ReadonlyArray<[string, string, string]> = [
    ['nón lá', 'lón lá', 'l/n'],
    ['cây tre', 'cây che', 'tr/ch'],
    ['hoa sen', 'hoa xen', 's/x'],
    ['con rùa', 'con dùa', 'r/d/gi'],
    ['củ cải', 'cũ cải', 'hỏi/ngã'],
    ['cái bàn', 'cái bàng', 'n/ng'],
    ['đôi mắt', 'đôi mắc', 't/c'],
    ['nồi cơm', 'nồi cợp', 'm/p'],
    ['củ nghệ', 'củ nhệ', 'ng/ngh'],
    ['cái kẹo', 'cái tẹo', 'c/k/q'],
  ];

  for (const [target, foil, expectedGroup] of representativePairs) {
    const resolved = resolveContrastGroupMargins(target, foil);
    assert.equal(resolved.group, expectedGroup, `Pair (${target}, ${foil}) -> ${resolved.group}`);
    assert.equal(resolved.targetMargin, EXPECTED_10_GROUPS[expectedGroup]!.targetMargin);
    assert.equal(resolved.foilMargin, EXPECTED_10_GROUPS[expectedGroup]!.foilMargin);
  }

  // Verify group-specific decision boundary: margin = +0.21 is TARGET_HEARD for hỏi/ngã (>=0.20),
  // UNSURE for s/x (<0.22), and UNSURE for l/n (<0.28)
  const hoiNgaAt021 = fuseHybridLnVerdict({
    targetText: 'củ cải',
    acceptedAnswers: ['củ cải'],
    explicitFoilText: 'cũ cải',
    rawTranscript: 'củ cải',
    speechDetected: true,
    ageBand: '4-6',
    targetLogProb: -0.45,
    foilLogProb: -0.66,
    contrastMargin: 0.21,
  });
  assert.equal(hoiNgaAt021.focusVerdict, 'TARGET_HEARD');
  assert.equal(hoiNgaAt021.outcome, 'BULLSEYE');

  const sxAt021 = fuseHybridLnVerdict({
    targetText: 'hoa sen',
    acceptedAnswers: ['hoa sen'],
    explicitFoilText: 'hoa xen',
    rawTranscript: 'hoa sen',
    speechDetected: true,
    ageBand: '4-6',
    targetLogProb: -0.45,
    foilLogProb: -0.66,
    contrastMargin: 0.21,
  });
  assert.equal(sxAt021.focusVerdict, 'UNSURE');
  assert.equal(sxAt021.requiresAdultConfirm, true);

  const lnAt021 = fuseHybridLnVerdict({
    targetText: 'nửa',
    acceptedAnswers: ['nửa'],
    explicitFoilText: 'lửa',
    rawTranscript: 'nửa',
    speechDetected: true,
    ageBand: '4-6',
    targetLogProb: -0.45,
    foilLogProb: -0.66,
    contrastMargin: 0.21,
  });
  assert.equal(lnAt021.focusVerdict, 'UNSURE');
  assert.equal(lnAt021.requiresAdultConfirm, true);

  // Carrier word starting with 'n' ("nồi cơm") with explicit coda foil ("nồi cợp") must evaluate m/p contrast
  const mpWithLnCarrier = fuseHybridLnVerdict({
    targetText: 'nồi cơm',
    acceptedAnswers: ['nồi cơm'],
    explicitFoilText: 'nồi cợp',
    rawTranscript: 'nồi cơm',
    speechDetected: true,
    ageBand: '4-6',
    targetLogProb: -1.85,
    foilLogProb: -0.42,
    contrastMargin: -1.43,
  });
  assert.equal(mpWithLnCarrier.foilText, 'nồi cợp');
  assert.equal(mpWithLnCarrier.focusVerdict, 'FOIL_HEARD');
  assert.equal(mpWithLnCarrier.starsDelta, 0);
});

test('V39.4: Regional dialectMode (STANDARD_SCHOOL vs NORTH_HOME vs CENTRAL_HOME / SOUTH_HOME) softens regional merges to CLOSE_HIT while keeping L/N 100% strict', () => {
  // 1. P0 Invariant: L/N ALWAYS stays 100% strict across ALL dialect modes!
  for (const mode of ['STANDARD_SCHOOL', 'NORTH_HOME', 'CENTRAL_HOME', 'SOUTH_HOME'] as const) {
    const lnFoilTurn = fuseHybridLnVerdict({
      targetText: 'nón lá',
      acceptedAnswers: ['nón lá'],
      explicitFoilText: 'lón lá',
      rawTranscript: 'nón lá',
      speechDetected: true,
      ageBand: '4-6',
      targetLogProb: -2.15,
      foilLogProb: -0.55,
      contrastMargin: -1.6,
      dialectMode: mode,
    });
    assert.equal(lnFoilTurn.focusVerdict, 'FOIL_HEARD', `L/N must stay strict in ${mode}`);
    assert.equal(lnFoilTurn.outcome, 'EFFORT_RETRY', `L/N must be EFFORT_RETRY in ${mode}`);
    assert.equal(lnFoilTurn.starsDelta, 0, `L/N must award 0 stars in ${mode}`);

    const lnDirectTranscriptTurn = fuseHybridLnVerdict({
      targetText: 'ngọn lửa',
      acceptedAnswers: ['ngọn lửa'],
      explicitFoilText: 'ngọn nửa',
      rawTranscript: 'ngọn nửa',
      speechDetected: true,
      ageBand: '7-8',
      targetLogProb: -2.4,
      foilLogProb: -0.4,
      contrastMargin: -2.0,
      dialectMode: mode,
    });
    assert.equal(lnDirectTranscriptTurn.focusVerdict, 'FOIL_HEARD');
    assert.equal(lnDirectTranscriptTurn.starsDelta, 0);
  }

  // 2. NORTH_HOME: softens tr/ch, s/x, r/d/gi merges to warm CLOSE_HIT (1 star) with exact Northern tip
  for (const [target, foil] of [
    ['cây tre', 'cây che'],
    ['hoa sen', 'hoa xen'],
    ['con rùa', 'con dùa'],
  ] as const) {
    const strictSchool = fuseHybridLnVerdict({
      targetText: target,
      acceptedAnswers: [target],
      explicitFoilText: foil,
      rawTranscript: foil,
      speechDetected: true,
      ageBand: '4-6',
      targetLogProb: -1.9,
      foilLogProb: -0.45,
      contrastMargin: -1.45,
      dialectMode: 'STANDARD_SCHOOL',
    });
    assert.equal(strictSchool.focusVerdict, 'FOIL_HEARD');
    assert.equal(strictSchool.outcome, 'EFFORT_RETRY');
    assert.equal(strictSchool.starsDelta, 0);

    const northHome = fuseHybridLnVerdict({
      targetText: target,
      acceptedAnswers: [target],
      explicitFoilText: foil,
      rawTranscript: foil,
      speechDetected: true,
      ageBand: '4-6',
      targetLogProb: -1.9,
      foilLogProb: -0.45,
      contrastMargin: -1.45,
      dialectMode: 'NORTH_HOME',
    });
    assert.equal(northHome.focusVerdict, 'TARGET_HEARD');
    assert.equal(northHome.outcome, 'CLOSE_HIT');
    assert.equal(northHome.starsDelta, 1);
    assert.equal(northHome.requiresAdultConfirm, false);
    assert.equal(northHome.articulatoryTip, NORTH_HOME_REGIONAL_TIP);
    assert.equal(northHome.articulatoryTip.includes('%'), false);
    assert.equal(scanTextForForbiddenUiTerms(northHome.articulatoryTip).length, 0);
    assert.equal(scanChildSurfaceTextForForbiddenTerms(northHome.articulatoryTip).length, 0);
    assert.equal(scanChildSurfaceTextForForbiddenTerms(northHome.childPrompt).length, 0);
  }

  // NORTH_HOME does NOT soften Southern coda merges (n/ng, t/c)
  const northCodaStrict = fuseHybridLnVerdict({
    targetText: 'cái bàn',
    acceptedAnswers: ['cái bàn'],
    explicitFoilText: 'cái bàng',
    rawTranscript: 'cái bàng',
    speechDetected: true,
    ageBand: '4-6',
    targetLogProb: -1.8,
    foilLogProb: -0.4,
    contrastMargin: -1.4,
    dialectMode: 'NORTH_HOME',
  });
  assert.equal(northCodaStrict.focusVerdict, 'FOIL_HEARD');
  assert.equal(northCodaStrict.starsDelta, 0);

  // 3. CENTRAL_HOME & SOUTH_HOME: soften hỏi/ngã, r/d/gi, coda n/ng, coda t/c to CLOSE_HIT (1 star)
  for (const mode of ['CENTRAL_HOME', 'SOUTH_HOME'] as const) {
    for (const [target, foil] of [
      ['củ cải', 'cũ cải'],
      ['con rùa', 'con dùa'],
      ['cái bàn', 'cái bàng'],
      ['đôi mắt', 'đôi mắc'],
    ] as const) {
      const softened = fuseHybridLnVerdict({
        targetText: target,
        acceptedAnswers: [target],
        explicitFoilText: foil,
        rawTranscript: target, // even when LM autocorrected transcript while 2AFC heard foil!
        speechDetected: true,
        ageBand: '4-6',
        targetLogProb: -1.75,
        foilLogProb: -0.42,
        contrastMargin: -1.33,
        dialectMode: mode,
      });
      assert.equal(softened.focusVerdict, 'TARGET_HEARD', `${mode} should soften (${target}, ${foil})`);
      assert.equal(softened.outcome, 'CLOSE_HIT');
      assert.equal(softened.starsDelta, 1);
      assert.equal(softened.requiresAdultConfirm, false);
      assert.equal(softened.articulatoryTip.includes('%'), false);
      assert.equal(scanTextForForbiddenUiTerms(softened.articulatoryTip).length, 0);
      assert.equal(scanChildSurfaceTextForForbiddenTerms(softened.articulatoryTip).length, 0);
      assert.equal(scanChildSurfaceTextForForbiddenTerms(softened.childPrompt).length, 0);
    }

    // SOUTH_HOME / CENTRAL_HOME must NOT soften completely unrelated wrong words ("con mèo" for "cái bàn")
    const unrelatedWrong = fuseHybridLnVerdict({
      targetText: 'cái bàn',
      acceptedAnswers: ['cái bàn'],
      explicitFoilText: 'cái bàng',
      rawTranscript: 'con mèo',
      speechDetected: true,
      ageBand: '4-6',
      targetLogProb: -5.2,
      foilLogProb: -4.6,
      contrastMargin: -0.6,
      dialectMode: mode,
    });
    assert.equal(unrelatedWrong.focusVerdict, 'FOIL_HEARD');
    assert.equal(unrelatedWrong.starsDelta, 0);
  }
});

test('V39.5: 420-sample Multi-Group + Child-VTLN acoustic benchmark report schema and statistical integrity', () => {
  const reportPath = resolve(
    process.cwd(),
    'docs',
    'overnight',
    '20261208',
    'v39-multigroup-vtln-benchmark.json',
  );
  assert.equal(existsSync(reportPath), true, `Missing benchmark report at ${reportPath}`);

  const doc = JSON.parse(readFileSync(reportPath, 'utf-8')) as {
    schemaVersion: number;
    totalSamples: number;
    targetSamples: number;
    foilSamples: number;
    adultCleanSamples: number;
    childVtlnOpusSamples: number;
    childDataUsed: boolean;
    calibrated: boolean;
    csprngBlindCandidateShuffle: boolean;
    bootstrapResamples: number;
    childAcousticTransform: {
      vtlnAlpha: number;
      roomNoiseSnrDb: number;
      opusBitrateBps: number;
      pitchShiftSemitonesRange: [number, number];
      measuredChildVtlnMedianF0Hz: number;
    };
    summary: {
      overall: {
        freeDecodeOnly: {
          totalSamples: number;
          targetRecall: number;
          foilRejectionRate: number;
          falsePraiseRate: number;
          overallAccuracy: number;
        };
        v39ContrastiveFusion: {
          totalSamples: number;
          targetRecall: number;
          foilRejectionRate: number;
          falsePraiseRate: number;
          overallAccuracy: number;
        };
        pairedBootstrapComparison: {
          utteranceCount: number;
          deltaFoilRejectionRate: number;
          deltaFalsePraiseRate: number;
          deltaOverallAccuracyCi95: [number, number];
        };
      };
    };
    perGroup: Record<
      string,
      {
        sampleCount: number;
        targetCount: number;
        foilCount: number;
        adultCleanCount: number;
        childVtlnOpusCount: number;
      }
    >;
    samples: Array<{
      id: string;
      group: string;
      acousticCondition: string;
      wavSha256: string;
      candidatesSent: string[];
    }>;
  };

  assert.equal(doc.schemaVersion, 39);
  assert.equal(doc.totalSamples, 420);
  assert.equal(doc.targetSamples, 210);
  assert.equal(doc.foilSamples, 210);
  assert.equal(doc.adultCleanSamples, 210);
  assert.equal(doc.childVtlnOpusSamples, 210);
  assert.equal(doc.childDataUsed, false);
  assert.equal(doc.calibrated, false);
  assert.equal(doc.csprngBlindCandidateShuffle, true);
  assert.equal(doc.bootstrapResamples, 2000);

  assert.equal(doc.childAcousticTransform.vtlnAlpha, 0.86);
  assert.equal(doc.childAcousticTransform.roomNoiseSnrDb, 26);
  assert.equal(doc.childAcousticTransform.opusBitrateBps, 32000);
  assert.deepEqual(doc.childAcousticTransform.pitchShiftSemitonesRange, [3.8, 4.8]);
  assert.ok(
    doc.childAcousticTransform.measuredChildVtlnMedianF0Hz >= 250 &&
      doc.childAcousticTransform.measuredChildVtlnMedianF0Hz <= 390,
    `Expected child-VTLN median F0 in child range, got ${doc.childAcousticTransform.measuredChildVtlnMedianF0Hz} Hz`,
  );

  let groupSum = 0;
  for (const [group, spec] of Object.entries(EXPECTED_10_GROUPS)) {
    const gRow = doc.perGroup[group];
    assert.ok(gRow, `Missing group "${group}" in perGroup`);
    assert.equal(gRow.sampleCount, spec.benchmarkCount);
    assert.equal(gRow.targetCount, spec.benchmarkCount / 2);
    assert.equal(gRow.foilCount, spec.benchmarkCount / 2);
    assert.equal(gRow.adultCleanCount, spec.benchmarkCount / 2);
    assert.equal(gRow.childVtlnOpusCount, spec.benchmarkCount / 2);
    groupSum += gRow.sampleCount;
  }
  assert.equal(groupSum, 420);

  assert.equal(doc.samples.length, 420);
  for (const s of doc.samples) {
    assert.equal(s.wavSha256.length, 64);
    assert.equal(s.candidatesSent.length, 2);
  }

  const fd = doc.summary.overall.freeDecodeOnly;
  const v39 = doc.summary.overall.v39ContrastiveFusion;
  assert.equal(fd.totalSamples, 420);
  assert.equal(v39.totalSamples, 420);
  assert.equal(doc.summary.overall.pairedBootstrapComparison.utteranceCount, 420);
  assert.ok(
    v39.foilRejectionRate > fd.foilRejectionRate,
    `Expected V39 foil rejection (${v39.foilRejectionRate}) > Free-Decode (${fd.foilRejectionRate})`,
  );
  assert.ok(
    v39.falsePraiseRate <= fd.falsePraiseRate,
    `Expected V39 false-praise (${v39.falsePraiseRate}) <= Free-Decode (${fd.falsePraiseRate})`,
  );
});

test('V39.6 (BA Council Precision): non-dictionary L syllables excluded, cross-index & coda margin resolution, SOUTH_HOME tr/ch & s/x softening, and V39 curriculum fixes', () => {
  // 1) Non-dictionary syllables ('lếp', 'lêm', 'lổi', 'lức') removed from MEANINGFUL_VIETNAMESE_LN_SYLLABLES
  for (const nonDict of ['lếp', 'lêm', 'lổi', 'lức']) {
    assert.equal(MEANINGFUL_VIETNAMESE_LN_SYLLABLES.has(nonDict), false, `${nonDict} must not be marked meaningful`);
  }
  const hatNepFoil = deriveLnMinimalFoil('hạt nếp', 'hạt lếp');
  assert.ok(hatNepFoil);
  assert.equal(hatNepFoil.isBothSidesMeaningful, false);
  const hatNepCopy = buildLnChildFeedbackCopy({
    verdict: 'FOIL_HEARD',
    targetText: 'hạt nếp',
    foilText: 'hạt lếp',
    isBothSidesMeaningful: hatNepFoil.isBothSidesMeaningful,
  });
  assert.equal(hatNepCopy.includes('hạt lếp'), false);
  assert.equal(hatNepCopy.includes('Ngân mũi nnn'), true);

  // 2) Cross-index shifted 2-syllable minimal pairs & coda fallback when foilWords.length > 0
  assert.equal(resolveContrastGroupMargins('cánh chuồn', 'chuồng gà').group, 'n/ng');
  assert.equal(resolveContrastGroupMargins('cám gạo', 'dây cáp').group, 'm/p');
  assert.equal(resolveContrastGroupMargins('đôi tất', 'một tấc').group, 't/c');
  assert.equal(resolveContrastGroupMargins('tất đôi', 'một tấc').group, 't/c');
  assert.equal(resolveContrastGroupMargins('hiền ngoan', 'hiền ngang').group, 'n/ng');
  assert.equal(resolveContrastGroupMargins('cái bàn', 'ghế mây').group, 'n/ng');

  // 3) SOUTH_HOME softens conversational tr/ch and s/x to CLOSE_HIT while CENTRAL_HOME keeps tr/ch & s/x strict (and L/N stays strict everywhere)
  for (const [target, foil] of [
    ['cây tre', 'cây che'],
    ['hoa sen', 'hoa xen'],
  ] as const) {
    const southSoft = fuseHybridLnVerdict({
      targetText: target,
      acceptedAnswers: [target],
      explicitFoilText: foil,
      rawTranscript: foil,
      speechDetected: true,
      ageBand: '4-6',
      targetLogProb: -1.85,
      foilLogProb: -0.45,
      contrastMargin: -1.4,
      dialectMode: 'SOUTH_HOME',
    });
    assert.equal(southSoft.focusVerdict, 'TARGET_HEARD');
    assert.equal(southSoft.outcome, 'CLOSE_HIT');
    assert.equal(southSoft.starsDelta, 1);
    assert.equal(southSoft.articulatoryTip, SOUTH_HOME_REGIONAL_TIP);

    const centralStrictOnTrChSx = fuseHybridLnVerdict({
      targetText: target,
      acceptedAnswers: [target],
      explicitFoilText: foil,
      rawTranscript: foil,
      speechDetected: true,
      ageBand: '4-6',
      targetLogProb: -1.85,
      foilLogProb: -0.45,
      contrastMargin: -1.4,
      dialectMode: 'CENTRAL_HOME',
    });
    assert.equal(centralStrictOnTrChSx.focusVerdict, 'FOIL_HEARD');
    assert.equal(centralStrictOnTrChSx.outcome, 'EFFORT_RETRY');
    assert.equal(centralStrictOnTrChSx.starsDelta, 0);
  }
  assert.ok(CENTRAL_HOME_REGIONAL_TIP.includes('miền Trung'));
  assert.ok(SOUTH_HOME_REGIONAL_TIP.includes('miền Nam'));

  // 4) V39 expanded curriculum JSON semantic & phonological alignment checks
  const curriculumPath = resolve(process.cwd(), 'docs', 'curriculum', 'v39-expanded-curriculum.json');
  const curDoc = JSON.parse(readFileSync(curriculumPath, 'utf-8')) as {
    topicCounts: Record<string, number>;
    items: Array<{
      slug: string;
      targetText: string;
      topic: string;
      phonologicalPair: string;
      minimalPairText: string | null;
    }>;
  };
  const bySlug = new Map(curDoc.items.map(it => [it.slug, it]));
  const camGao = curDoc.items.find(it => it.targetText === 'cám gạo');
  assert.ok(camGao);
  assert.equal(camGao.topic, 'thức ăn');

  const hienNgoan = bySlug.get('v39-mp-024-hien-ngoan');
  assert.ok(hienNgoan);
  assert.equal(hienNgoan.minimalPairText, 'hiền ngang');
  assert.equal(analyzeVietnameseText(hienNgoan.minimalPairText!).valid, true);

  assert.equal(bySlug.get('v39-story-18-me-dat-tay-be-den-cong-truong')?.phonologicalPair, 'tr/ch');
  assert.equal(bySlug.get('v39-story-23-ca-nha-cung-chuan-bi-bua-sang')?.phonologicalPair, 'tr/ch');
  assert.equal(bySlug.get('v39-story-24-be-luon-quan-tam-giup-ban-hien')?.phonologicalPair, 'l/n');

  const actualTopicCounts: Record<string, number> = {};
  for (const it of curDoc.items) {
    actualTopicCounts[it.topic] = (actualTopicCounts[it.topic] ?? 0) + 1;
  }
  assert.deepEqual(curDoc.topicCounts, actualTopicCounts);
});
