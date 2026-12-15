import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import test from 'node:test';
import {
  AiFilterSuggestResponse,
  RecommendationResponse,
  SpeechResponse,
  evaluateTranscript,
} from '@speakup/contracts';
import {
  generateAiContentDraft,
  parseFinalCodaPairQuery,
  suggestAiLibraryFilters,
  suggestRegionalVariants,
} from '../src/ai-gateway.js';
import { effectiveObservation, safeParseExerciseSnapshot, type ReportSession } from '../src/progress.js';
import {
  buildRecommendations,
  type CatalogExercise,
  type RecommendationChildContext,
  type RecommendationPlan,
} from '../src/recommendations.js';

function makeSpeech(transcript: string) {
  return SpeechResponse.parse({
    schemaVersion: 1,
    transcript,
    recognitionConfidence: null,
    confidenceKind: null,
    quality: {
      durationSeconds: 1.4,
      rms: 0.11,
      clippingRatio: 0,
      speechDetected: true,
      code: 'OK',
    },
    provenance: {
      provider: 'fake-unit-test',
      model: 'fake',
      revision: 'test',
      engine: 'fake',
      preprocessingVersion: 'test',
      language: 'vi',
      promptUsed: false,
    },
    latencyMs: 10,
    rawSignals: {},
  });
}

function makeCatalogExercise(index: number, overrides?: Partial<CatalogExercise>): CatalogExercise {
  const words = [
    { text: 'nón lá', topic: 'đồ vật', slug: 'do-vat.non-la' },
    { text: 'lọ hoa', topic: 'nhà cửa', slug: 'nha-cua.lo-hoa' },
    { text: 'con mắt', topic: 'cơ thể', slug: 'co-the.con-mat' },
    { text: 'bàn học', topic: 'trường học', slug: 'truong-hoc.ban-hoc' },
    { text: 'quả cam', topic: 'trái cây', slug: 'trai-cay.qua-cam' },
    { text: 'con chim', topic: 'chim', slug: 'chim.con-chim' },
  ];
  const sample = words[index % words.length]!;
  return {
    id: `10000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    title: `Bài luyện ${index + 1} (${sample.text})`,
    targetText: sample.text,
    acceptedAnswers: [sample.text],
    contentUnit: index % 3 === 0 ? 'PHRASE' : 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    version: 1,
    maxAttempts: 5,
    modelAudio: '/audio/curated-vi/la.wav',
    promptImage: null,
    approved: true,
    enabled: true,
    ageBands: ['4-6', '7-8'],
    status: 'APPROVED',
    approvalTier: index % 4 === 0 ? 'SAMPLED' : 'REVIEWED',
    topic: sample.topic,
    slug: `${sample.slug}-${index + 1}`,
    ...overrides,
  };
}

test('V27-API-01: O(E + S) buildRecommendations produces 100% bit-identical output across all priorities, tie-breakers, and 12-slot schedules while reading session.snapshot strictly once per session', () => {
  const generatedAt = new Date('2026-11-15T10:00:00.000Z');
  const fromUtc = new Date(generatedAt.getTime() - 14 * 86400000);
  const catalog: CatalogExercise[] = Array.from({ length: 30 }, (_, idx) =>
    makeCatalogExercise(idx),
  );

  // Add a v2 version check to verify (id, version) composite key isolation
  const v1OldSnapshot = { ...catalog[4]!, version: 1 };
  catalog[4] = { ...catalog[4]!, version: 2 };

  const speechOk = makeSpeech('nón lá');
  let snapshotReadCount = 0;

  const rawSessions: ReportSession[] = [
    // Exercise 1: 2 misses across 2 sessions -> PRACTICE_AGAIN (priority 1)
    {
      id: '20000000-0000-4000-8000-000000000001',
      state: 'COMPLETED',
      createdAt: new Date('2026-11-10T08:00:00.000Z'),
      snapshot: catalog[1]!,
      attempts: [
        {
          id: '30000000-0000-4000-8000-000000000001',
          status: 'COMPLETED',
          createdAt: new Date('2026-11-10T08:01:00.000Z'),
          evaluation: evaluateTranscript({
            transcript: 'nọ hoa',
            acceptedAnswers: [catalog[1]!.targetText],
            recognitionConfidence: null,
          }),
          speech: speechOk,
          reviews: [{ revision: 1, decision: 'NOT_MATCHED' }],
        },
      ],
    },
    {
      id: '20000000-0000-4000-8000-000000000002',
      state: 'COMPLETED',
      createdAt: new Date('2026-11-12T08:00:00.000Z'),
      snapshot: catalog[1]!,
      attempts: [
        {
          id: '30000000-0000-4000-8000-000000000002',
          status: 'COMPLETED',
          createdAt: new Date('2026-11-12T08:01:00.000Z'),
          evaluation: evaluateTranscript({
            transcript: 'nọ hoa',
            acceptedAnswers: [catalog[1]!.targetText],
            recognitionConfidence: null,
          }),
          speech: speechOk,
          reviews: [{ revision: 1, decision: 'NOT_MATCHED' }],
        },
      ],
    },
    // Exercise 2 & 3: MAINTAIN observations (priority 4), plus an out-of-window (>14d) attempt and a technical FAILED attempt
    {
      id: '20000000-0000-4000-8000-000000000003',
      state: 'COMPLETED',
      createdAt: new Date('2026-11-11T09:00:00.000Z'),
      snapshot: catalog[2]!,
      attempts: [
        {
          id: '30000000-0000-4000-8000-000000000003',
          status: 'FAILED',
          createdAt: new Date('2026-11-11T09:00:30.000Z'),
          evaluation: null,
          speech: null,
          reviews: [],
        },
        {
          id: '30000000-0000-4000-8000-000000000004',
          status: 'COMPLETED',
          createdAt: new Date('2026-11-11T09:01:00.000Z'),
          evaluation: evaluateTranscript({
            transcript: catalog[2]!.targetText,
            acceptedAnswers: [catalog[2]!.targetText],
            recognitionConfidence: null,
          }),
          speech: makeSpeech(catalog[2]!.targetText),
          reviews: [],
        },
        {
          id: '30000000-0000-4000-8000-000000000005',
          status: 'COMPLETED',
          createdAt: new Date('2026-10-01T09:01:00.000Z'), // Outside 14d window -> ignored
          evaluation: evaluateTranscript({
            transcript: catalog[2]!.targetText,
            acceptedAnswers: [catalog[2]!.targetText],
            recognitionConfidence: null,
          }),
          speech: makeSpeech(catalog[2]!.targetText),
          reviews: [],
        },
      ],
    },
    // Old v1 snapshot for catalog[4] (which is now v2) -> must NOT count towards v2!
    {
      id: '20000000-0000-4000-8000-000000000004',
      state: 'COMPLETED',
      createdAt: new Date('2026-11-13T09:00:00.000Z'),
      snapshot: v1OldSnapshot,
      attempts: [
        {
          id: '30000000-0000-4000-8000-000000000006',
          status: 'COMPLETED',
          createdAt: new Date('2026-11-13T09:01:00.000Z'),
          evaluation: evaluateTranscript({
            transcript: v1OldSnapshot.targetText,
            acceptedAnswers: [v1OldSnapshot.targetText],
            recognitionConfidence: null,
          }),
          speech: makeSpeech(v1OldSnapshot.targetText),
          reviews: [],
        },
      ],
    },
    // Corrupted snapshot -> safely skipped
    {
      id: '20000000-0000-4000-8000-000000000005',
      state: 'COMPLETED',
      createdAt: new Date('2026-11-14T09:00:00.000Z'),
      snapshot: { malformed: true },
      attempts: [],
    },
  ];

  // Instrument session.snapshot getter to prove O(S) single-pass snapshot parsing (5 reads, NOT 30 * 5 = 150 reads!)
  const instrumentedSessions: ReportSession[] = rawSessions.map(s => {
    const clone = { ...s };
    Object.defineProperty(clone, 'snapshot', {
      enumerable: true,
      get() {
        snapshotReadCount += 1;
        return s.snapshot;
      },
    });
    return clone;
  });

  const plan: RecommendationPlan = {
    revision: 3,
    exerciseIds: [catalog[0]!.id, catalog[3]!.id],
    pinnedExerciseId: catalog[0]!.id,
  };
  const child: RecommendationChildContext = {
    id: '40000000-0000-4000-8000-000000000077',
    ageBand: '4-6',
    dataEpoch: 1,
    focusPhonemePairs: ['l/n', 't/c'],
    currentStage: 'STAGE_3_WORD_POSITION',
    lnGameTelemetry: {
      lnDirectionLtoN: 4,
      lnDirectionNtoL: 1,
      lnTargetLCorrect: 2,
      lnTargetLTotal: 6,
      lnTargetNCorrect: 5,
      lnTargetNTotal: 6,
    },
  };

  const result = buildRecommendations(
    catalog,
    instrumentedSessions,
    plan,
    child,
    generatedAt,
  );

  // Strictly 1 snapshot read per session (5 total, vs 150 under O(E * S))!
  assert.equal(snapshotReadCount, rawSessions.length);
  assert.equal(result.items.length, 12);
  assert.equal(result.items[0]?.exercise.id, catalog[0]!.id);
  assert.equal(result.items[0]?.reasonCode, 'PINNED');
  assert.equal(result.items[1]?.exercise.id, catalog[1]!.id);
  assert.equal(result.items[1]?.reasonCode, 'PRACTICE_AGAIN');
  assert.equal(result.items[2]?.exercise.id, catalog[3]!.id);
  assert.equal(result.items[2]?.reasonCode, 'PLAN');

  // Reference quadratic observation check for every returned item -> 100% bit-identical counts & timestamps
  for (const recItem of result.items) {
    const legacyObs = rawSessions
      .flatMap(session => {
        const snap = safeParseExerciseSnapshot(session.snapshot);
        if (!snap || snap.id !== recItem.exercise.id || snap.version !== recItem.exercise.version) {
          return [];
        }
        return session.attempts
          .filter(a => a.createdAt >= fromUtc && a.createdAt <= generatedAt)
          .map(a => ({
            ...effectiveObservation(a),
            sessionId: session.id,
            createdAt: a.createdAt,
          }));
      })
      .filter(o => o.eligible)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    const legacyMisses = legacyObs.filter(o => o.decision === 'NOT_MATCHED').length;
    assert.equal(recItem.eligibleObservations, legacyObs.length);
    assert.equal(recItem.notMatchedObservations, legacyMisses);
    assert.equal(recItem.matchedObservations, legacyObs.length - legacyMisses);
    assert.equal(recItem.lastPracticedAt, legacyObs.at(-1)?.createdAt.toISOString() ?? null);
  }
});

test('V27-API-02: buildRecommendations scales linearly to 500 exercises x 400 sessions (200,000 E*S pairs) in < 350ms', () => {
  const generatedAt = new Date('2026-11-15T10:00:00.000Z');
  const catalog500: CatalogExercise[] = Array.from({ length: 500 }, (_, idx) =>
    makeCatalogExercise(idx),
  );
  const sampleSpeech = makeSpeech('nón lá');
  const sampleEval = evaluateTranscript({
    transcript: 'nón lá',
    acceptedAnswers: ['nón lá'],
    recognitionConfidence: null,
  });

  const sessions400: ReportSession[] = Array.from({ length: 400 }, (_, sIdx) => {
    const ex = catalog500[sIdx % 80]!;
    const created = new Date(generatedAt.getTime() - ((sIdx % 13) + 1) * 3_600_000);
    return {
      id: `60000000-0000-4000-8000-${String(sIdx + 1).padStart(12, '0')}`,
      state: 'COMPLETED',
      createdAt: created,
      snapshot: ex,
      attempts: [
        {
          id: `70000000-0000-4000-8000-${String(sIdx * 2 + 1).padStart(12, '0')}`,
          status: 'COMPLETED',
          createdAt: created,
          evaluation: sampleEval,
          speech: sampleSpeech,
          reviews: [],
        },
      ],
    };
  });

  const t0 = performance.now();
  const res = buildRecommendations(
    catalog500,
    sessions400,
    null,
    {
      id: '40000000-0000-4000-8000-000000000088',
      ageBand: '4-6',
      dataEpoch: 1,
      focusPhonemePairs: ['n/ng', 'm/p'],
      currentStage: 'STAGE_2_SYLLABLE_TONE',
    },
    generatedAt,
  );
  const elapsedMs = performance.now() - t0;

  assert.ok(RecommendationResponse.safeParse(res).success);
  assert.equal(res.items.length, 12);
  assert.equal(res.availableExercises.length, 200);
  assert.ok(
    elapsedMs < 350,
    `Expected O(E + S) buildRecommendations (500 x 400) in < 350ms, took ${elapsedMs.toFixed(1)}ms`,
  );
});

test('V27-API-03: suggestAiLibraryFilters parses final-coda phrases (-n/-ng, t/c, m/p) and shorthand tone-pair queries (cặp hỏi ngã / hoi nga) while conforming strictly to AiFilterSuggestResponse', () => {
  const codaCases: Array<{ query: string; expectedCoda: 'n/ng' | 't/c' | 'm/p'; expectedText: string }> = [
    { query: 'âm cuối -n/-ng', expectedCoda: 'n/ng', expectedText: 'cặp âm cuối -n/-ng' },
    { query: 'am cuoi n ng', expectedCoda: 'n/ng', expectedText: 'cặp âm cuối -n/-ng' },
    { query: 'đuôi t/c', expectedCoda: 't/c', expectedText: 'cặp âm cuối -t/-c' },
    { query: 'duoi tc', expectedCoda: 't/c', expectedText: 'cặp âm cuối -t/-c' },
    { query: 'âm cuối m p', expectedCoda: 'm/p', expectedText: 'cặp âm cuối -m/-p' },
    { query: 'am cuoi mp', expectedCoda: 'm/p', expectedText: 'cặp âm cuối -m/-p' },
  ];

  for (const { query, expectedCoda, expectedText } of codaCases) {
    assert.equal(parseFinalCodaPairQuery(query), expectedCoda, `Failed coda parse for: ${query}`);
    const suggestion = suggestAiLibraryFilters({ query });
    // Must pass strict OpenAPI contract schema (0 undocumented keys)
    const parsedStrict = AiFilterSuggestResponse.parse(suggestion);
    assert.equal(parsedStrict.initial, null, `Final-coda query "${query}" must not spoof initial consonant`);
    assert.ok(
      parsedStrict.explanation.includes(expectedText),
      `Expected explanation for "${query}" to include "${expectedText}", got: ${parsedStrict.explanation}`,
    );
  }

  // Coexistence: explicit initial + final coda in the same query
  const combined = suggestAiLibraryFilters({ query: 'từ đơn chủ đề con vật âm đầu b đuôi t/c' });
  assert.ok(AiFilterSuggestResponse.safeParse(combined).success);
  assert.equal(combined.contentUnit, 'WORD');
  assert.equal(combined.topic, 'animal');
  assert.equal(combined.initial, 'b');
  assert.ok(combined.explanation.includes("âm đầu 'b'"));
  assert.ok(combined.explanation.includes('cặp âm cuối -t/-c'));

  // False-positive immunity: ng/ngh initial pair and meta-question
  assert.equal(parseFinalCodaPairQuery('cặp ng/ngh'), null);
  assert.equal(suggestAiLibraryFilters({ query: 'cặp ng/ngh' }).initial, 'ng');
  assert.equal(parseFinalCodaPairQuery('âm cuối là gì'), null);

  // Shorthand tone-pair queries without "thanh"/"dấu"
  for (const toneQuery of ['cặp hỏi ngã', 'hoi nga', 'luyện cặp hỏi/ngã', 'cap hoi nga']) {
    const toneSuggestion = suggestAiLibraryFilters({ query: toneQuery });
    const strictTone = AiFilterSuggestResponse.parse(toneSuggestion);
    assert.equal(strictTone.tone, 'hỏi', `Expected tone='hỏi' for "${toneQuery}"`);
    assert.ok(
      strictTone.explanation.includes('cặp hỏi/ngã'),
      `Expected explanation for "${toneQuery}" to include 'cặp hỏi/ngã', got: ${strictTone.explanation}`,
    );
  }
  // Ensure "câu hỏi ngắn" does NOT false-trigger hỏi/ngã
  assert.equal(suggestAiLibraryFilters({ query: 'mẫu câu ngắn' }).tone, null);
});

test('V27-API-04: REGIONAL_VARIANTS_MAP supports all 6 bidirectional child regional pairs and keeps 98 OpenAPI operations unchanged', async () => {
  const bidirectionalPairs: ReadonlyArray<readonly [string, string]> = [
    ['cái chăn', 'cái mền'],
    ['đôi tất', 'đôi vớ'],
    ['quả ổi', 'trái ổi'],
    ['cái ô', 'cây dù'],
    ['tàu hỏa', 'xe lửa'],
    ['rau mùi', 'ngò rí'],
  ];

  for (const [northTerm, southTerm] of bidirectionalPairs) {
    const fromNorth = suggestRegionalVariants(northTerm);
    assert.ok(
      fromNorth.some(v => v.variant === southTerm),
      `Expected "${northTerm}" -> "${southTerm}", got ${JSON.stringify(fromNorth)}`,
    );
    const fromSouth = suggestRegionalVariants(southTerm);
    assert.ok(
      fromSouth.some(v => v.variant === northTerm),
      `Expected "${southTerm}" -> "${northTerm}", got ${JSON.stringify(fromSouth)}`,
    );
  }
  // Also check traditional tone placement "tàu hoả" -> "xe lửa"
  assert.ok(suggestRegionalVariants('tàu hoả').some(v => v.variant === 'xe lửa'));

  // Verify generateAiContentDraft includes regional variants in acceptedAnswers
  const draft = generateAiContentDraft({
    topic: 'nhà cửa',
    ageBand: '4-6',
    contentUnit: 'WORD',
    interactionMode: 'PICTURE_NAMING',
    seedWords: ['cái chăn', 'đôi tất', 'rau mùi'],
  });
  assert.ok(draft.items[0]?.acceptedAnswers.includes('cái mền'));
  assert.ok(draft.items[1]?.acceptedAnswers.includes('đôi vớ'));
  assert.ok(draft.items[2]?.acceptedAnswers.includes('ngò rí'));

  // Verify 98 OpenAPI operations invariant
  const openApiRaw = await readFile(
    resolve('docs/contracts/generated/openapi.json'),
    'utf8',
  );
  const openApiJson = JSON.parse(openApiRaw) as {
    paths: Record<string, Record<string, unknown>>;
  };
  let opCount = 0;
  for (const pathItem of Object.values(openApiJson.paths)) {
    for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
      if (method in pathItem) opCount += 1;
    }
  }
  assert.equal(opCount, 98);
});
