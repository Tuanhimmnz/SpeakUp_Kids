import test from 'node:test';
import assert from 'node:assert/strict';
import { CLAIM_LEASE_MS, canFinalizeResult, classifySpeechOutcome, speechTimeoutMs } from '../src/lifecycle.js';

const now = new Date('2026-10-11T00:00:00Z');
const child = { consentActive: true, dataEpoch: 2, deletedAt: null };
const attempt = { dataEpoch: 2, status: 'PROCESSING', leaseToken: 'lease-one', leaseUntil: new Date('2026-10-11T00:01:00Z') };

test('revoked, deleted, and old-epoch results cannot publish even after regrant', () => {
  assert.equal(canFinalizeResult(child, attempt, 'lease-one', now), true);
  assert.equal(canFinalizeResult({ ...child, consentActive: false }, attempt, 'lease-one', now), false);
  assert.equal(canFinalizeResult({ ...child, deletedAt: now }, attempt, 'lease-one', now), false);
  assert.equal(canFinalizeResult({ ...child, dataEpoch: 3 }, attempt, 'lease-one', now), false);
  assert.equal(canFinalizeResult(null, attempt, 'lease-one', now), false);
});

test('duplicate, expired, and replaced leases cannot publish twice', () => {
  assert.equal(canFinalizeResult(child, { ...attempt, status: 'COMPLETED' }, 'lease-one', now), false);
  assert.equal(canFinalizeResult(child, attempt, 'lease-two', now), false);
  assert.equal(canFinalizeResult(child, { ...attempt, leaseUntil: now }, 'lease-one', now), false);
});

test('speech outcome: only raw OK + VAD speech + text is evaluated; everything else is technical', () => {
  const ok = { transcript: 'con mèo', quality: { code: 'OK', speechDetected: true } };
  assert.deepEqual(classifySpeechOutcome(ok), { usable: true, errorCode: null });
  assert.deepEqual(classifySpeechOutcome({ ...ok, transcript: null }), { usable: false, errorCode: 'ASR_NO_TRANSCRIPT' });
  assert.deepEqual(classifySpeechOutcome({ ...ok, transcript: '   ' }), { usable: false, errorCode: 'ASR_NO_TRANSCRIPT' });
  assert.deepEqual(classifySpeechOutcome({ transcript: 'con mèo', quality: { code: 'OK', speechDetected: false } }), { usable: false, errorCode: 'NO_SPEECH' });
  for (const code of ['TOO_QUIET', 'CLIPPED', 'NO_SPEECH', 'TOO_SHORT', 'TOO_LONG']) {
    // A transcript can never rescue a non-OK raw quality code.
    assert.deepEqual(classifySpeechOutcome({ transcript: 'con mèo', quality: { code, speechDetected: true } }), { usable: false, errorCode: code });
  }
});

test('speech HTTP timeout always ends inside the claim lease', () => {
  assert.equal(speechTimeoutMs(undefined), 60_000);
  assert.equal(speechTimeoutMs(''), 60_000);
  assert.equal(speechTimeoutMs('not-a-number'), 60_000);
  assert.equal(speechTimeoutMs('30000'), 30_000);
  assert.equal(speechTimeoutMs('0'), 1_000);
  assert.ok(speechTimeoutMs('600000') < CLAIM_LEASE_MS);
});
