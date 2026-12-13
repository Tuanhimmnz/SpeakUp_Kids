import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import * as Contracts from '../src/index.js';
import { AdminExerciseInput, ConsentInput, HealthResponse, PracticePlanInput, RegisterInput, SpeechJob, UserResponse, evaluateTranscript } from '../src/index.js';

test('Unicode canonical forms match while original transcript remains unchanged', () => {
  const original = '  CON MÈO!  '.normalize('NFD');
  const result = evaluateTranscript({ transcript: original, acceptedAnswers: ['con mèo'], recognitionConfidence: null });
  assert.equal(result.feedbackCode, 'TARGET_MATCHED');
  assert.equal(result.normalizedTranscript, 'con mèo');
  assert.equal(result.transcript, original);
  assert.equal(result.calibrated, false);
});

test('empty transcript never matches an empty normalization', () => {
  const result = evaluateTranscript({ transcript: '... ', acceptedAnswers: ['con mèo'], recognitionConfidence: null });
  assert.equal(result.feedbackCode, 'NEEDS_REVIEW');
  assert.equal(result.eligible, false);
});

test('clients cannot inject roles into adult registration or change consent version', () => {
  assert.equal(RegisterInput.safeParse({ email: 'parent@example.test', password: 'test-only-password', role: 'ADMIN' }).success, false);
  assert.equal(ConsentInput.safeParse({ granted: true, version: 'unknown' }).success, false);
});

test('queue contract rejects target prompts and unsupported schema versions', () => {
  const payload = { schemaVersion: 1, attemptId: randomUUID(), childId: randomUUID(), dataEpoch: 1, correlationId: randomUUID() };
  assert.equal(SpeechJob.safeParse(payload).success, true);
  assert.equal(SpeechJob.safeParse({ ...payload, targetText: 'con mèo' }).success, false);
  assert.equal(SpeechJob.safeParse({ ...payload, schemaVersion: 2 }).success, false);
});

test('AdminExerciseInput normalizes NFC, preserves Vietnamese diacritics, and enforces media/license invariants', () => {
  const valid = AdminExerciseInput.parse({
    title: '  Con mèo  '.normalize('NFD'),
    targetText: 'con mèo'.normalize('NFD'),
    acceptedAnswers: ['con mèo'.normalize('NFD'), 'chú mèo'],
    contentUnit: 'WORD',
    interactionMode: 'PICTURE_NAMING',
    maxAttempts: 3,
    ageBands: ['4-6', '7-8'],
    modelAudio: null,
    promptImage: '/cat.svg',
    mediaLicense: 'CC0-1.0 / Self-created project SVG',
    mediaSource: 'apps/web/public/cat.svg',
  });
  assert.equal(valid.targetText, 'con mèo'.normalize('NFC'));
  assert.equal(valid.acceptedAnswers[0], 'con mèo'.normalize('NFC'));

  assert.equal(
    AdminExerciseInput.safeParse({
      ...valid,
      acceptedAnswers: ['con meo'],
    }).success,
    false,
  );
  assert.equal(
    AdminExerciseInput.safeParse({
      ...valid,
      interactionMode: 'LISTEN_REPEAT',
      modelAudio: null,
    }).success,
    false,
  );
});

test('UserResponse supports ADMIN role and PracticePlanInput supports optional targetSessionsPerWeek', () => {
  assert.equal(UserResponse.safeParse({ userId: randomUUID(), role: 'ADMIN' }).success, true);
  const exId = randomUUID();
  assert.equal(
    PracticePlanInput.safeParse({
      dataEpoch: 1,
      exerciseIds: [exId],
      pinnedExerciseId: exId,
      targetSessionsPerWeek: 4,
      reason: 'Lịch luyện tập 4 phiên mỗi tuần cùng phụ huynh.',
    }).success,
    true,
  );
});

test('contracts exclude DemoSandboxLoginInput/DemoSandboxRole and reject demo flags on HealthResponse and UserResponse', () => {
  assert.equal('DemoSandboxLoginInput' in Contracts, false);
  assert.equal('DemoSandboxRole' in Contracts, false);
  assert.equal(HealthResponse.safeParse({ status: 'ok', schemaVersion: 1 }).success, true);
  assert.equal(
    HealthResponse.safeParse({ status: 'ok', schemaVersion: 1, demoMode: true }).success,
    false,
  );
  assert.equal(
    HealthResponse.safeParse({
      status: 'ok',
      schemaVersion: 1,
      demoSandboxLoginEnabled: true,
    }).success,
    false,
  );
  assert.equal(
    UserResponse.safeParse({ userId: randomUUID(), role: 'PARENT', isProtectedDemo: true }).success,
    false,
  );
});
