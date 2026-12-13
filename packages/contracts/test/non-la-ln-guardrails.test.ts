import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  analyzeVietnameseUtteranceAlignment,
  buildLnChildFeedbackCopy,
  createGameTurnMachine,
  deriveLnMinimalFoil,
  evaluateTranscript,
  isTrueVietnameseMinimalPair,
  reduceGameTurn,
  scanGameUiText,
} from '../src/index.js';
import { mapFeedbackToChildView } from '../src/ui-guardrails.js';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(testDir, '../../..');

function collectTsFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectTsFiles(full));
    } else if (/\.(ts|tsx|js|mjs)$/i.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

test('Case 4 (Non-la L/N anti-spoofing): matching initial consonants with different words/rhymes/tones never pass evaluateTranscript', () => {
  const pairs: Array<[string, string]> = [
    ['lá non', 'lợn nái'],
    ['nón lá', 'nước lạnh'],
    ['lá non', 'ná lon'],
    ['lúa nếp', 'lạc nẻ'],
    ['con lợn', 'cái lọ'],
    ['nồi niêu', 'nằm ngủ'],
  ];

  for (const [target, transcript] of pairs) {
    const res = evaluateTranscript({
      transcript,
      acceptedAnswers: [target],
      recognitionConfidence: null,
    });
    assert.equal(res.feedbackCode, 'NEEDS_REVIEW', `Expected NEEDS_REVIEW for "${target}" vs "${transcript}"`);
    assert.equal(res.eligible, false, `Expected eligible=false for "${target}" vs "${transcript}"`);
    assert.equal(res.calibrated, false);
  }
});

test('Case 5 (Digraphs nh/ng/ngh, Unicode NFC/NFD, punctuation, noise/empty): preserves Vietnamese orthography and rejects blanks', () => {
  // Digraphs nh/ng/ngh must not collapse into n
  for (const [target, transcript] of [
    ['lá non', 'nhà ngói'],
    ['nôi', 'ngôi'],
    ['nôi', 'nghồi'],
    ['người', 'nười'],
  ] as const) {
    const res = evaluateTranscript({
      transcript,
      acceptedAnswers: [target],
      recognitionConfidence: null,
    });
    assert.equal(res.feedbackCode, 'NEEDS_REVIEW');
    assert.equal(res.eligible, false);
  }

  // NFD decomposed matching target normalizes cleanly to NFC TARGET_MATCHED
  const nfdValid = 'la\u0301 non';
  const validRes = evaluateTranscript({
    transcript: `  ${nfdValid}!!  `,
    acceptedAnswers: ['lá non'],
    recognitionConfidence: null,
  });
  assert.equal(validRes.feedbackCode, 'TARGET_MATCHED');
  assert.equal(validRes.eligible, true);
  assert.equal(validRes.normalizedTranscript, 'lá non');

  // NFD wrong tone mark must be rejected
  const nfdWrongTone = 'la\u0300 non';
  const wrongToneRes = evaluateTranscript({
    transcript: nfdWrongTone,
    acceptedAnswers: ['lá non'],
    recognitionConfidence: null,
  });
  assert.equal(wrongToneRes.feedbackCode, 'NEEDS_REVIEW');
  assert.equal(wrongToneRes.eligible, false);

  // Empty, punctuation-only, or invisible format chars must stay ineligible
  for (const blank of ['', '   ', '...?!', '\u200B\u200D   ']) {
    const blankRes = evaluateTranscript({
      transcript: blank,
      acceptedAnswers: ['lá non'],
      recognitionConfidence: null,
    });
    assert.equal(blankRes.feedbackCode, 'NEEDS_REVIEW');
    assert.equal(blankRes.eligible, false);
  }
});

test('Case 6 (Privacy boundary): Web & Mobile runtime have zero Web Speech API calls and SpeechGames stay isolated from /attempts and direct :8001 calls', () => {
  const webFiles = collectTsFiles(path.join(repoRoot, 'apps/web/app'));
  const mobileFiles = collectTsFiles(path.join(repoRoot, 'apps/mobile/src')).filter(
    f => !f.endsWith('.test.ts') && !f.endsWith('.test.tsx'),
  );

  for (const file of [...webFiles, ...mobileFiles]) {
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(
      /\b(?:webkit)?SpeechRecognition\b|\bspeechSynthesis\b|\bSpeechSynthesisUtterance\b/.test(content),
      false,
      `Forbidden Web Speech API reference found in ${file}`,
    );
  }

  const gameFiles = collectTsFiles(path.join(repoRoot, 'apps/web/app/components/speech-games'));
  assert.ok(gameFiles.length > 0);
  for (const file of gameFiles) {
    const content = fs.readFileSync(file, 'utf8');
    assert.equal(content.includes('/attempts'), false, `Game file must not reference /attempts: ${file}`);
    assert.equal(
      content.includes(':8001/v1/transcriptions'),
      false,
      `Game file must route voice turns via authenticated API, never direct :8001: ${file}`,
    );
  }
});

test('Case 8 (Child surface parity): TARGET_MATCHED and NOT_MATCHED produce identical child-facing view without percentages', () => {
  const matched = mapFeedbackToChildView('TARGET_MATCHED');
  const notMatched = mapFeedbackToChildView('NOT_MATCHED');
  assert.deepEqual(matched, notMatched);
  assert.equal(matched.text.includes('%'), false);
});

test('Case 9 (P0 Fix — Focus Syllable L/N Zero Error Reinforcement): 12 pairs x 2 directions yield FOIL_HEARD, EFFORT_RETRY, 0 stars, and directional N vs L mouth assets', () => {
  const minimalPairs: ReadonlyArray<readonly [string, string]> = [
    ['na', 'la'],
    ['no', 'lo'],
    ['nên', 'lên'],
    ['nửa', 'lửa'],
    ['nàng', 'làng'],
    ['nông', 'lông'],
    ['nạc', 'lạc'],
    ['năm', 'lăm'],
    ['nặng', 'lặng'],
    ['nồi', 'lồi'],
    ['nấp', 'lấp'],
    ['nối', 'lối'],
  ];

  for (const [nWord, lWord] of minimalPairs) {
    assert.equal(isTrueVietnameseMinimalPair(nWord, lWord, 'l/n'), true, `Expected true minimal pair: ${nWord}/${lWord}`);

    // Direction N -> L (target is N, child says L)
    const nToL = analyzeVietnameseUtteranceAlignment(nWord, lWord, '4-6', [nWord], { focusPair: 'l/n' });
    assert.equal(nToL.focusVerdict, 'FOIL_HEARD', `Expected FOIL_HEARD for target="${nWord}", said="${lWord}"`);
    assert.equal(nToL.errorDirection, 'N_TO_L');
    assert.equal(nToL.overallOutcome, 'EFFORT_RETRY', `L/N shift must NEVER be CLOSE_HIT or BULLSEYE: ${nWord}->${lWord}`);
    assert.equal(nToL.closeSyllableCount, 0);
    assert.equal(nToL.mouthAsset4d, '/assets/4d/mouth-n-nasal-4d.png');

    // Direction L -> N (target is L, child says N)
    const lToN = analyzeVietnameseUtteranceAlignment(lWord, nWord, '4-6', [lWord], { focusPair: 'l/n' });
    assert.equal(lToN.focusVerdict, 'FOIL_HEARD', `Expected FOIL_HEARD for target="${lWord}", said="${nWord}"`);
    assert.equal(lToN.errorDirection, 'L_TO_N');
    assert.equal(lToN.overallOutcome, 'EFFORT_RETRY');
    assert.equal(lToN.closeSyllableCount, 0);
    assert.equal(lToN.mouthAsset4d, '/assets/4d/mouth-l-alveolar-4d.png');

    // Exact match in both directions yields TARGET_HEARD + BULLSEYE
    const nExact = analyzeVietnameseUtteranceAlignment(nWord, nWord, '4-6', [nWord], { focusPair: 'l/n' });
    assert.equal(nExact.focusVerdict, 'TARGET_HEARD');
    assert.equal(nExact.overallOutcome, 'BULLSEYE');
    assert.equal(nExact.mouthAsset4d, '/assets/4d/mouth-n-nasal-4d.png');
  }

  // Multi-syllable sentence ("bé đội nón lá" -> "bé đội lón lá"): 3/4 exact (0.75) MUST NOT earn BULLSEYE!
  const sentenceLisp = analyzeVietnameseUtteranceAlignment('bé đội nón lá', 'bé đội lón lá', '4-6', ['bé đội nón lá'], {
    focusPair: 'l/n',
  });
  assert.notEqual(sentenceLisp.overallOutcome, 'BULLSEYE');
  assert.equal(sentenceLisp.overallOutcome, 'EFFORT_RETRY');
  assert.equal(sentenceLisp.focusVerdict, 'FOIL_HEARD');
  assert.equal(sentenceLisp.errorDirection, 'N_TO_L');

  // Accepted-answer loophole guard: "chiếc nón" must NOT satisfy "nón lá" because it drops focus syllable "lá"
  const dodgedLa = analyzeVietnameseUtteranceAlignment('nón lá', 'chiếc nón', '4-6', ['nón lá', 'chiếc nón']);
  assert.notEqual(dodgedLa.overallOutcome, 'BULLSEYE');
  assert.notEqual(dodgedLa.focusVerdict, 'TARGET_HEARD');

  // False "minimal pairs" are rejected by isTrueVietnameseMinimalPair
  assert.equal(isTrueVietnameseMinimalPair('nón lá', 'lá non', 'l/n'), false);
  assert.equal(isTrueVietnameseMinimalPair('lắng nghe', 'nụ cười', 'l/n'), false);
  assert.equal(isTrueVietnameseMinimalPair('lúa chín', 'nứa xanh', 'l/n'), false);
  assert.equal(isTrueVietnameseMinimalPair('nắng ấm', 'lắng nghe', 'l/n'), false);

  // Meaningful vs nonsense foil derivation
  const meaningfulFoil = deriveLnMinimalFoil('nửa', 'lửa');
  assert.ok(meaningfulFoil);
  assert.equal(meaningfulFoil.foilText, 'lửa');
  assert.equal(meaningfulFoil.isBothSidesMeaningful, true);

  const nonsenseFoil = deriveLnMinimalFoil('nón');
  assert.ok(nonsenseFoil);
  assert.equal(nonsenseFoil.foilText, 'lón');
  assert.equal(nonsenseFoil.isBothSidesMeaningful, false);

  // Game turn state machine never awards stars on FOIL_HEARD even at maxTriesForTarget
  let gameState = createGameTurnMachine({
    gameType: 'G1',
    mode: 'VOICE_AI_LIVE',
    nowMs: 0,
    targets: [
      {
        exerciseId: '00000000-0000-4000-8000-000000000099',
        targetText: 'nửa',
        contentUnit: 'WORD',
        topic: 'đời sống',
        modelAudio: '/audio/sample.wav',
        promptImage: '/illustrations/items/nua.svg',
        source: 'PLAN',
        modelAudioDurationMs: 900,
      },
    ],
  });
  gameState = reduceGameTurn(gameState, { type: 'PROMPT_AUDIO_ENDED', nowMs: 1000 });
  const childCopy = buildLnChildFeedbackCopy({
    verdict: 'FOIL_HEARD',
    targetText: 'nửa',
    foilText: 'lửa',
    isBothSidesMeaningful: true,
  });
  assert.equal(scanGameUiText(childCopy).safe, true);
  assert.equal(childCopy.includes('sai'), false);
  gameState = reduceGameTurn(gameState, {
    type: 'VOICE_AI_RESULT',
    outcome: 'EFFORT_RETRY',
    focusVerdict: 'FOIL_HEARD',
    childPrompt: childCopy,
    maxTriesForTarget: 2,
    transcript: 'lửa',
    articulatoryTip: null,
    starsDelta: 0,
    nowMs: 1800,
  });
  assert.equal(gameState.starsEarned, 0);
  assert.equal(gameState.phase, 'WAIT_SPEECH');
  gameState = reduceGameTurn(gameState, {
    type: 'VOICE_AI_RESULT',
    outcome: 'EFFORT_RETRY',
    focusVerdict: 'FOIL_HEARD',
    childPrompt: childCopy,
    maxTriesForTarget: 2,
    transcript: 'lửa',
    articulatoryTip: null,
    starsDelta: 0,
    nowMs: 2600,
  });
  assert.equal(gameState.starsEarned, 0, 'Even after max tries on FOIL_HEARD, 0 stars must be awarded');
  assert.equal(gameState.phase, 'SESSION_COMPLETE');
});
