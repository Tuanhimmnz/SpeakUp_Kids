import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  PronunciationContourShape,
  PronunciationPaceBand,
  PronunciationProsodySummarySchema,
  PronunciationScoreResponse,
  PronunciationScoreWithProsodyResponse,
  parsePronunciationScoreWithProsody,
  scanChildSurfaceTextForForbiddenTerms,
} from '../src/index.ts';

const SAMPLE_BASE_SCORE = {
  syllables: [
    {
      text: 'nón',
      initial: { expected: 'n', heard: 'n', gop: -0.08, margin: 2.3, ok: true },
      rime: { expected: 'on', heard: 'on', gop: -0.06, margin: 2.5, ok: true },
      tone: { expected: 'sắc', heard: 'sắc', gop: -0.05, margin: 2.7, ok: true },
      verdict: 'CORRECT' as const,
      hint: 'Con phát âm rất rõ!',
      startMs: 120,
      endMs: 410,
    },
    {
      text: 'lá',
      initial: { expected: 'l', heard: 'l', gop: -0.07, margin: 2.4, ok: true },
      rime: { expected: 'a', heard: 'a', gop: -0.05, margin: 2.6, ok: true },
      tone: { expected: 'sắc', heard: 'sắc', gop: -0.04, margin: 2.9, ok: true },
      verdict: 'CORRECT' as const,
      hint: 'Con phát âm rất rõ!',
      startMs: 470,
      endMs: 790,
    },
  ],
  overallVerdict: 'CORRECT' as const,
  coachingHint: 'Tuyệt vời! Con đọc hai tiếng sáng và rõ lắm!',
  latencyMs: 24.5,
  modelId: 'wav2vec2-vi-north-pron-v2',
  matchedTarget: 'nón lá',
  matchedIndex: 0,
  targetText: 'nón lá',
  learnerProfile: 'NORTH_STANDARD' as const,
  calibrated: true,
};

test('V29-CONTRACT-01: daily-path.ts keeps zero node:* imports and preserves OpenAPI-identical PronunciationScoreResponse', () => {
  const dailyPathSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'packages/contracts/src/daily-path.ts'),
    'utf8',
  );
  assert.equal(/\bfrom\s+['"]node:/i.test(dailyPathSrc), false, 'daily-path.ts must keep 0 node:* imports');

  const parsedBase = PronunciationScoreResponse.parse(SAMPLE_BASE_SCORE);
  assert.equal(parsedBase.overallVerdict, 'CORRECT');
  assert.equal(parsedBase.syllables.length, 2);

  // PronunciationScoreResponse remains strict so docs/contracts/generated/openapi.json has 0 diff lines
  assert.throws(() =>
    PronunciationScoreResponse.parse({
      ...SAMPLE_BASE_SCORE,
      unexpectedExtraField: true,
    }),
  );
});

test('V29-CONTRACT-02: PronunciationProsodySummarySchema & PronunciationScoreWithProsodyResponse validate full prosody payloads and backward-compatible omissions', () => {
  for (const band of ['SLOW', 'NATURAL', 'FAST'] as const) {
    assert.equal(PronunciationPaceBand.parse(band), band);
  }
  const allContours = [
    'LEVEL',
    'FALLING',
    'RISING',
    'DIPPING_HOI',
    'BROKEN_NGA',
    'LOW_GLOTTAL_NANG',
    'UNVOICED_SHORT',
  ] as const;
  for (const shape of allContours) {
    assert.equal(PronunciationContourShape.parse(shape), shape);
  }

  // 1. Payload WITHOUT prosody parses cleanly (100% backward-compatible)
  const withoutProsody = parsePronunciationScoreWithProsody(SAMPLE_BASE_SCORE);
  assert.equal(withoutProsody.prosody, undefined);
  assert.equal(withoutProsody.matchedTarget, 'nón lá');

  // 2. Payload WITH full v2.5/v2.6 prosody & 6-tone contour shapes parses cleanly
  const fullProsody = {
    syllablesPerSecond: 2.985,
    paceBand: 'NATURAL' as const,
    interSyllablePauseMsMax: 60.0,
    voicedRatio: 0.7125,
    pitchSpanSemitones: 5.42,
    rhythmCoachHintVi: 'Nhịp nói của con rất vừa vặn và rõ ràng, mình tiếp tục phát huy nhé!',
    syllableContourShapes: ['RISING', 'RISING'] as const,
  };
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(fullProsody.rhythmCoachHintVi), []);

  const parsedProsody = PronunciationProsodySummarySchema.parse(fullProsody);
  assert.equal(parsedProsody.paceBand, 'NATURAL');
  assert.deepEqual(parsedProsody.syllableContourShapes, ['RISING', 'RISING']);

  const withProsody = PronunciationScoreWithProsodyResponse.parse({
    ...SAMPLE_BASE_SCORE,
    prosody: fullProsody,
  });
  assert.equal(withProsody.prosody?.paceBand, 'NATURAL');
  assert.equal(withProsody.prosody?.syllableContourShapes?.length, 2);

  // 3. Payload with prosody omitting optional syllableContourShapes (v2.5 compatibility) also parses
  const v25ProsodyOnly = parsePronunciationScoreWithProsody({
    ...SAMPLE_BASE_SCORE,
    prosody: {
      syllablesPerSecond: 1.4,
      paceBand: 'SLOW',
      interSyllablePauseMsMax: 450,
      voicedRatio: 0.55,
      pitchSpanSemitones: 2.1,
      rhythmCoachHintVi: 'Con giữ hơi đều và nối tiếng gọn gàng hơn một chút nhé!',
    },
  });
  assert.equal(v25ProsodyOnly.prosody?.paceBand, 'SLOW');
  assert.equal(v25ProsodyOnly.prosody?.syllableContourShapes, undefined);

  // 4. Boundary & strict-object rejections
  assert.throws(() =>
    PronunciationProsodySummarySchema.parse({
      ...fullProsody,
      voicedRatio: 1.05,
    }),
  );
  assert.throws(() =>
    PronunciationProsodySummarySchema.parse({
      ...fullProsody,
      syllablesPerSecond: -0.1,
    }),
  );
  assert.throws(() =>
    PronunciationProsodySummarySchema.parse({
      ...fullProsody,
      syllableContourShapes: ['INVALID_SHAPE'],
    }),
  );
  assert.throws(() =>
    PronunciationProsodySummarySchema.parse({
      ...fullProsody,
      unknownProsodyKey: 123,
    }),
  );
});
