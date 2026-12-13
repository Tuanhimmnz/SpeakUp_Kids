import test from 'node:test';
import assert from 'node:assert/strict';
import { formatJobFailureEvent } from '../src/telemetry.js';

test('malformed queue data never becomes raw failure log content', () => {
  assert.deepEqual(JSON.parse(formatJobFailureEvent({ correlationId: 'forbidden-private-payload-sentinel' })), { code: 'JOB_FAILED' });
  assert.deepEqual(JSON.parse(formatJobFailureEvent(undefined)), { code: 'JOB_FAILED' });
});
