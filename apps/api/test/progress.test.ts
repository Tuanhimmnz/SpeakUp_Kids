import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { evaluateTranscript, ReportQuery, SpeechResponse } from '@speakup/contracts';
import { buildProgressReport, type ReportSession } from '../src/progress.js';

const exercise = { id: '00000000-0000-4000-8000-000000000001', title: 'Con mèo', targetText: 'con mèo', acceptedAnswers: ['con mèo'], contentUnit: 'PHRASE', interactionMode: 'PICTURE_NAMING', version: 1, maxAttempts: 5, modelAudio: null, promptImage: '/cat.svg' };
const window = { from: '2026-10-01', to: '2026-10-15', startUtc: '2026-09-30T17:00:00.000Z', endUtc: '2026-10-14T17:00:00.000Z', timeZone: 'Asia/Ho_Chi_Minh', days: 14, cohort: 'sessions-started-in-window' as const, dataEpoch: 1 };
const now = new Date('2026-10-14T00:00:00.000Z');
const speech = SpeechResponse.parse({ schemaVersion: 1, transcript: 'con mèo', recognitionConfidence: null, confidenceKind: null, quality: { durationSeconds: 2, rms: 0.1, clippingRatio: 0, speechDetected: true, code: 'OK' }, provenance: { provider: 'fake-unit-test', model: 'fake', revision: 'test', engine: 'fake', preprocessingVersion: 'test', language: 'vi', promptUsed: false }, latencyMs: 0, rawSignals: {} });
function session(decisions: string[], createdAt = '2026-10-02T18:00:00.000Z'): ReportSession {
  return { id: randomUUID(), state: 'COMPLETED', createdAt: new Date(createdAt), snapshot: exercise, attempts: decisions.map((decision, index) => ({ id: randomUUID(), status: decision === 'TECHNICAL' ? 'FAILED' : 'COMPLETED', createdAt: new Date(Date.parse(createdAt) + index * 1000), evaluation: decision === 'TECHNICAL' ? null : evaluateTranscript({ transcript: decision === 'TARGET_MATCHED' ? 'con mèo' : 'không rõ', acceptedAnswers: ['con mèo'], recognitionConfidence: null }), speech: decision === 'TECHNICAL' ? null : speech, reviews: decision === 'NOT_MATCHED' ? [{ revision: 1, decision }] : [] })) };
}

test('empty report returns null ratios and no invented adherence or criteria', () => {
  const report = buildProgressReport([], window, now);
  assert.deepEqual(report.metrics.targetMatch, { numerator: 0, denominator: 0, value: null });
  assert.equal(report.metrics.firstAttemptMatch.value, null);
  assert.equal(report.adherence.value, null);
  assert.equal(report.targets.length, 0);
  assert.equal(report.calibrated, false);
});

test('technical and unresolved attempts do not become first eligible failures', () => {
  const report = buildProgressReport([session(['TECHNICAL', 'NEEDS_REVIEW', 'TARGET_MATCHED', 'NOT_MATCHED', 'TARGET_MATCHED'])], window, now);
  assert.deepEqual(report.metrics.targetMatch, { numerator: 2, denominator: 3, value: 2 / 3 });
  assert.deepEqual(report.metrics.firstAttemptMatch, { numerator: 1, denominator: 1, value: 1 });
  assert.deepEqual(report.metrics.retryRate, { numerator: 2, denominator: 1, value: 2 });
  assert.equal(report.metrics.retryIncidence.value, 1);
  assert.equal(report.totals.technicalExcluded, 1);
  assert.equal(report.totals.unresolvedReviews, 1);
  assert.equal(report.totals.validRecordingSeconds, 8);
  assert.equal(report.daily[0].date, '2026-10-03');
  assert.equal(report.targets[0].practiceCriteria, 'INSUFFICIENT_DATA');
});

test('latest revision changes one observation without erasing automatic result', () => {
  const sample = session(['TARGET_MATCHED']);
  sample.attempts[0].reviews = [{ revision: 1, decision: 'NOT_MATCHED' }, { revision: 2, decision: 'NEEDS_REVIEW' }];
  const report = buildProgressReport([sample], window, now);
  assert.equal(report.totals.observedAttempts, 1);
  assert.equal(report.metrics.targetMatch.value, null);
  assert.equal(report.history[0].automaticFeedback, 'TARGET_MATCHED');
  assert.equal(report.history[0].effectiveDecision, 'NEEDS_REVIEW');
  assert.equal(report.history[0].effectiveRevision, 2);
});

test('practice hypothesis requires five observations, three sessions and fourteen days', () => {
  const samples = [session(['TARGET_MATCHED', 'TARGET_MATCHED']), session(['TARGET_MATCHED', 'NOT_MATCHED'], '2026-10-03T00:00:00.000Z'), session(['TARGET_MATCHED'], '2026-10-04T00:00:00.000Z')];
  const report = buildProgressReport(samples, window, now);
  assert.equal(report.targets[0].practiceCriteria, 'PRACTICE_CRITERIA_MET');
  assert.equal(report.targets[0].targetMatch.value, 0.8);
  assert.equal(buildProgressReport(samples, { ...window, days: 7 }, now).targets[0].practiceCriteria, 'NOT_EVALUATED_WINDOW');
  samples[2].snapshot = { ...exercise, version: 2 };
  assert.ok(buildProgressReport(samples, window, now).targets.every(target => target.practiceCriteria === 'INSUFFICIENT_DATA'));
});

test('report query rejects incomplete, impossible, reversed, oversized dates and unknown timezone', () => {
  for (const query of [{ from: '2026-10-01' }, { from: '2026-02-30', to: '2026-03-02' }, { from: '2026-10-02', to: '2026-10-01' }, { from: '2026-01-01', to: '2026-10-01' }, { timeZone: 'not/a/timezone' }, { timeZone: '+05:00' }]) assert.equal(ReportQuery.safeParse(query).success, false);
  assert.equal(ReportQuery.safeParse({ from: '2026-03-08', to: '2026-03-09', timeZone: 'America/New_York' }).success, true);
});

test('scheduled plan computes adherence from planned exercises and excludes outage-only sessions from sessionCompletion denominator', () => {
  const adhocExercise = { ...exercise, id: '00000000-0000-4000-8000-000000000099', title: 'Bài ngoài kế hoạch' };
  const plannedCompleted1 = session(['TARGET_MATCHED'], '2026-10-02T10:00:00.000Z');
  const plannedCompleted2 = session(['NOT_MATCHED'], '2026-10-03T10:00:00.000Z');
  const adhocCompleted: ReportSession = { ...session(['TARGET_MATCHED'], '2026-10-04T10:00:00.000Z'), snapshot: adhocExercise };
  const outageOnlySession: ReportSession = { ...session(['TECHNICAL'], '2026-10-05T10:00:00.000Z'), state: 'CANCELLED' };
  const userCancelledSession: ReportSession = { id: randomUUID(), state: 'CANCELLED', createdAt: new Date('2026-10-06T10:00:00.000Z'), snapshot: exercise, attempts: [] };

  const report = buildProgressReport(
    [plannedCompleted1, plannedCompleted2, adhocCompleted, outageOnlySession, userCancelledSession],
    window,
    now,
    { exerciseIds: [exercise.id], targetSessionsPerWeek: 4 },
  );

  assert.equal(report.totals.outageExcludedSessions, 1);
  assert.deepEqual(report.metrics.sessionCompletion, { numerator: 3, denominator: 4, value: 0.75 });
  assert.deepEqual(report.adherence, {
    numerator: 2,
    denominator: 8,
    value: 0.25,
    reason: 'SCHEDULED_PLAN_SESSIONS',
  });
});

test('V21: buildProgressReport safely projects legacy snapshots with extra fields and skips corrupted snapshots without 500', () => {
  const legacySession: ReportSession = {
    ...session(['TARGET_MATCHED'], '2026-10-02T12:00:00.000Z'),
    snapshot: { ...exercise, topic: 'con vật', difficulty: 1 },
  };
  const corruptSession: ReportSession = {
    id: randomUUID(),
    state: 'COMPLETED',
    createdAt: new Date('2026-10-03T12:00:00.000Z'),
    snapshot: { corrupted: true },
    attempts: [],
  };
  const report = buildProgressReport([legacySession, corruptSession], window, now);
  assert.equal(report.totals.sessions, 1);
  assert.equal(report.totals.eligibleObservations, 1);
  assert.equal(report.totals.matchedObservations, 1);
  assert.equal(report.targets.length, 1);
  assert.equal(report.targets[0].title, 'Con mèo');
});
