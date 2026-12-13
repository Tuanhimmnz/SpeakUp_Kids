import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { PracticePlanInput, RecommendationQuery, SpeechResponse, evaluateTranscript } from '@speakup/contracts';
import { buildRecommendations, isExerciseAvailable, type CatalogExercise } from '../src/recommendations.js';
import type { ReportSession } from '../src/progress.js';

const now = new Date('2026-10-15T10:00:00.000Z');
const child = { ageBand: '4-6', dataEpoch: 1 };
const first: CatalogExercise = { id: '00000000-0000-4000-8000-000000000001', title: 'Con mèo', targetText: 'con mèo', acceptedAnswers: ['con mèo'], contentUnit: 'PHRASE', interactionMode: 'PICTURE_NAMING', version: 1, maxAttempts: 3, modelAudio: null, promptImage: '/cat.svg', approved: true, enabled: true, ageBands: ['4-6', '7-8'] };
const second: CatalogExercise = { ...first, id: '00000000-0000-4000-8000-000000000002' };
const speech = SpeechResponse.parse({ schemaVersion: 1, transcript: 'con mèo', recognitionConfidence: null, confidenceKind: null, quality: { durationSeconds: 1, rms: 0.1, clippingRatio: 0, speechDetected: true, code: 'OK' }, provenance: { provider: 'fake-unit-test', model: 'fake', revision: 'test', engine: 'fake', preprocessingVersion: 'test', language: 'vi', promptUsed: false }, latencyMs: 0, rawSignals: {} });
function session(decisions: string[], createdAt = new Date('2026-10-14T10:00:00Z')): ReportSession {
  const { approved, enabled, ageBands, ...snapshot } = first;
  return { id: randomUUID(), state: 'COMPLETED', createdAt, snapshot, attempts: decisions.map(decision => ({ id: randomUUID(), createdAt, status: decision === 'TECHNICAL' ? 'FAILED' : 'COMPLETED', evaluation: evaluateTranscript({ transcript: 'con mèo', acceptedAnswers: ['con mèo'], recognitionConfidence: null }), speech: decision === 'SILENCE' ? { ...speech, quality: { ...speech.quality, code: 'NO_SPEECH', speechDetected: false } } : speech, reviews: [{ revision: 1, decision }] })) };
}

test('recommendation cold start is deterministic and discloses missing evidence', () => {
  const result = buildRecommendations([second, first], [], null, child, now);
  assert.deepEqual(result.items.map(item => item.exercise.id), [first.id, second.id]);
  assert.equal(result.items[0].reasonCode, 'COLD_START');
  assert.equal(result.items[0].eligibleObservations, 0);
  assert.equal(result.items[0].lastPracticedAt, null);
  assert.equal(result.calibrated, false);
});

test('cold start follows explicit plan order and a pin takes precedence', () => {
  const plan = { revision: 1, exerciseIds: [second.id, first.id], pinnedExerciseId: null };
  const ordered = buildRecommendations([first, second], [], plan, child, now);
  assert.deepEqual(ordered.items.map(item => item.exercise.id), [second.id, first.id]);
  assert.equal(ordered.items[0].reasonCode, 'PLAN');
  const pinned = buildRecommendations([first, second], [], { ...plan, pinnedExerciseId: first.id }, child, now);
  assert.equal(pinned.items[0].exercise.id, first.id);
  assert.equal(pinned.items[0].reasonCode, 'PINNED');
});

test('technical failures, silence and unresolved reviews cannot imply weakness', () => {
  const result = buildRecommendations([first], [session(['TECHNICAL', 'SILENCE', 'NEEDS_REVIEW'])], null, child, now);
  assert.equal(result.items[0].reasonCode, 'COLD_START');
  assert.equal(result.items[0].notMatchedObservations, 0);
});

test('retry recommendation requires effective non-matches in two distinct sessions', () => {
  const single = buildRecommendations([first], [session(['NOT_MATCHED', 'NOT_MATCHED'])], null, child, now);
  assert.notEqual(single.items[0].reasonCode, 'PRACTICE_AGAIN');
  const samples = [session(['NOT_MATCHED']), session(['NOT_MATCHED'])];
  const repeated = buildRecommendations([first, second], samples, null, child, now);
  assert.equal(repeated.items[0].reasonCode, 'PRACTICE_AGAIN');
  assert.equal(repeated.items[0].notMatchedObservations, 2);
  samples[1].attempts[0].reviews.push({ revision: 2, decision: 'TARGET_MATCHED' });
  const revised = buildRecommendations([first], samples, null, child, now);
  assert.equal(revised.items[0].reasonCode, 'MAINTAIN');
  assert.equal(revised.items[0].matchedObservations, 1);
  assert.equal(revised.items[0].eligibleObservations, 2);
});

test('old exercise versions and out-of-window observations do not affect current ranking', () => {
  const oldVersion = session(['NOT_MATCHED']);
  oldVersion.snapshot = { ...(oldVersion.snapshot as object), version: 2 };
  const result = buildRecommendations([first], [oldVersion, session(['NOT_MATCHED'], new Date('2026-09-01')), session(['NOT_MATCHED'], new Date('2026-10-16'))], null, child, now);
  assert.equal(result.items[0].eligibleObservations, 0);
});

test('age, approval, enabled state and media gates apply even to a pinned exercise', () => {
  for (const invalid of [
    { approved: false },
    { enabled: false },
    { status: 'DRAFT' },
    { approvalTier: 'VALIDATED' },
    { mediaSource: 'SYNTHETIC_TTS' },
    { modelAudio: '/model-cat.wav' },
    { ageBands: ['7-8'] },
    { promptImage: null },
    { promptImage: '/illustrations/topics/animals.svg' },
    { targetText: 'con chó', acceptedAnswers: ['con chó'], promptImage: '/cat.svg' },
    { interactionMode: 'LISTEN_REPEAT' as const, modelAudio: null },
    { interactionMode: 'LISTEN_REPEAT' as const, modelAudio: '/model-cat.wav' },
  ]) {
    const entry = { ...first, ...invalid };
    assert.equal(isExerciseAvailable(entry, child.ageBand), false);
    assert.equal(buildRecommendations([entry], [], { revision: 1, exerciseIds: [first.id], pinnedExerciseId: first.id }, child, now).items.length, 0);
  }
  assert.equal(buildRecommendations([first], [], null, child, now, 'LISTEN_REPEAT').items.length, 0);
});

test('plans reject duplicate exercises, foreign pins, actor injection and missing epoch', () => {
  const valid = { dataEpoch: 1, exerciseIds: [first.id], pinnedExerciseId: null, reason: 'Synthetic plan reason' };
  assert.equal(PracticePlanInput.safeParse(valid).success, true);
  for (const invalid of [{ ...valid, exerciseIds: [first.id, first.id] }, { ...valid, exerciseIds: [] }, { ...valid, pinnedExerciseId: second.id }, { ...valid, actorId: randomUUID() }, { ...valid, dataEpoch: undefined }, { ...valid, reason: '   ' }]) assert.equal(PracticePlanInput.safeParse(invalid).success, false);
  assert.equal(RecommendationQuery.safeParse({ interactionMode: 'unknown' }).success, false);
});

test('editor retains the full available catalog even when recommendation cards are capped', () => {
  const catalog = Array.from({ length: 20 }, () => ({ ...first, id: randomUUID() }));
  const result = buildRecommendations(catalog, [], null, child, now);
  assert.equal(result.items.length, 12);
  assert.equal(result.availableExercises.length, 20);
});

test('large catalog (>= 1000 items) recommendations are not biased by UUID sort order and cap availableExercises at 200', () => {
  const largeCatalog: CatalogExercise[] = Array.from({ length: 1200 }, (_, idx) => ({
    ...first,
    id: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, '0')}`,
    slug: `topic-${idx % 30}.item-${idx}`,
    targetText: `mẫu câu ${idx}`,
    acceptedAnswers: [`mẫu câu ${idx}`],
    promptImage: '/illustrations/items/con-cho.svg',
    status: 'APPROVED',
    approvalTier: idx >= 1000 ? 'REVIEWED' : 'SAMPLED',
  }));
  const result = buildRecommendations(largeCatalog, [], null, { id: '11111111-1111-4111-8111-111111111111', ...child }, now);
  assert.equal(result.items.length, 12);
  assert.equal(result.availableExercises.length, 200);
  // Because REVIEWED items are at indices 1000..1199 (higher UUIDs), non-UUID-biased selection picks from REVIEWED first!
  assert.ok(result.items.every(item => Number(item.exercise.id.slice(-12)) > 1000));
});

test('V24: legacy session snapshots missing optional media fields or carrying extra catalog fields still preserve valid observations via safeParseExerciseSnapshot', () => {
  const legacySessionA = session(['NOT_MATCHED']);
  const legacySessionB = session(['NOT_MATCHED']);
  const { modelAudio: _ma, promptImage: _pi, approved: _a, enabled: _e, ageBands: _ab, ...legacyCore } = first;
  legacySessionA.snapshot = { ...legacyCore, approved: true, slug: 'legacy-cat' };
  legacySessionB.snapshot = { ...legacyCore, enabled: true, legacyExtra: 1 };

  const malformedSession = session(['NOT_MATCHED']);
  malformedSession.snapshot = { id: 'not-a-uuid', version: 'bad' };

  const result = buildRecommendations([first, second], [legacySessionA, legacySessionB, malformedSession], null, child, now);
  assert.equal(result.items[0].exercise.id, first.id);
  assert.equal(result.items[0].reasonCode, 'PRACTICE_AGAIN');
  assert.equal(result.items[0].notMatchedObservations, 2);
});
