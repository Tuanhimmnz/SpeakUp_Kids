import test from 'node:test';
import assert from 'node:assert/strict';
import { canConfirmUpload } from '../src/lifecycle.js';

const now = new Date('2026-10-12T00:00:00Z');
const child = { consentActive: true, dataEpoch: 2, deletedAt: null };
const attempt = { dataEpoch: 2, status: 'PENDING_UPLOAD', uploadToken: 'upload-one', uploadLeaseUntil: new Date('2026-10-12T00:01:00Z'), uploadDeadline: new Date('2026-10-12T00:15:00Z') };

test('late upload cannot resurrect an expired or replaced attempt', () => {
  assert.equal(canConfirmUpload(child, attempt, 'upload-one', now), true);
  assert.equal(canConfirmUpload(child, { ...attempt, status: 'EXPIRED' }, 'upload-one', now), false);
  assert.equal(canConfirmUpload(child, { ...attempt, status: 'QUEUED' }, 'upload-one', now), false);
  assert.equal(canConfirmUpload(child, { ...attempt, uploadLeaseUntil: now }, 'upload-one', now), false);
  assert.equal(canConfirmUpload(child, { ...attempt, uploadDeadline: now }, 'upload-one', now), false);
  assert.equal(canConfirmUpload(child, attempt, 'upload-two', now), false);
});
