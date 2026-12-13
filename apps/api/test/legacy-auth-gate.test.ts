import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError } from '../src/errors.js';
import { assertLegacyPasswordAuthEnabled } from '../src/http.js';

test('legacy password auth is allowed by default (local dev and tests)', () => {
  assert.doesNotThrow(() => assertLegacyPasswordAuthEnabled({}));
  assert.doesNotThrow(() => assertLegacyPasswordAuthEnabled({ LEGACY_PASSWORD_AUTH: 'true' }));
});

test('LEGACY_PASSWORD_AUTH=false forces OTP flow with 403 OTP_REQUIRED (VPS demo)', () => {
  assert.throws(
    () => assertLegacyPasswordAuthEnabled({ LEGACY_PASSWORD_AUTH: 'false' }),
    (error: unknown) => error instanceof ApiError && error.code === 'OTP_REQUIRED' && error.status === 403,
  );
});
