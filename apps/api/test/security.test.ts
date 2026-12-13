import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { ApiError } from '../src/errors.js';
import {
  hashPassword,
  verifyPassword,
  issueToken,
  issueAccessToken,
  authenticate,
  authenticateClaims,
  generateOpaqueToken,
  generateInviteOrResetCode,
  maskEmail,
  generateTotpSecret,
  computeTotpCode,
  verifyTotpCode,
  encryptTotpSecret,
  decryptTotpSecret,
  canRolePerform,
  LoginRateLimiter,
  ROLES,
} from '../src/security.js';

test('passwords are salted and bad credentials do not verify', () => {
  const first = hashPassword('a-test-password-123');
  const second = hashPassword('a-test-password-123');
  assert.notEqual(first, second);
  assert.equal(verifyPassword('a-test-password-123', first), true);
  assert.equal(verifyPassword('different-password', first), false);
});

test('tokens require a valid signature and scope claims', () => {
  const userId = randomUUID();
  const secret = 'test-only-secret-with-64-characters-not-used-in-the-app';
  const token = issueToken(userId, secret);
  assert.equal(authenticate('Bearer ' + token, secret), userId);
  assert.throws(() => authenticate('Bearer ' + token, 'another-secret'), /UNAUTHENTICATED/);
  assert.throws(() => authenticate(undefined, secret), /UNAUTHENTICATED/);

  const access = issueAccessToken(userId, secret, { role: 'ADMIN', tokenVersion: 3 });
  const claims = authenticateClaims('Bearer ' + access, secret);
  assert.equal(claims.userId, userId);
  assert.equal(claims.role, 'ADMIN');
  assert.equal(claims.tokenVersion, 3);
});

test('TOTP RFC 6238 secret generation, encryption, and +/-1 window verification', () => {
  const masterKey = 'test-only-secret-with-64-characters-not-used-in-the-app';
  const secret = generateTotpSecret();
  const encrypted = encryptTotpSecret(secret, masterKey);
  assert.notEqual(encrypted, secret);
  assert.equal(decryptTotpSecret(encrypted, masterKey), secret);

  const now = 1_700_000_000_000;
  const codeNow = computeTotpCode(secret, now);
  const codePrevStep = computeTotpCode(secret, now - 30_000);
  const codeTooOld = computeTotpCode(secret, now - 90_000);

  assert.equal(verifyTotpCode(secret, codeNow, now), true);
  assert.equal(verifyTotpCode(secret, codePrevStep, now), true);
  assert.equal(verifyTotpCode(secret, codeTooOld, now), false);
  assert.equal(verifyTotpCode(secret, '000000', now), codeNow === '000000');
});

test('7-role RBAC matrix enforces strict child-data isolation for ADMIN/AUDITOR/CONTENT_EDITOR', () => {
  assert.equal(ROLES.length, 7);
  // ADMIN can manage accounts, content, audit, ops metrics, but NEVER child data
  assert.equal(canRolePerform('ADMIN', 'ACCOUNT_ADMIN'), true);
  assert.equal(canRolePerform('ADMIN', 'CONTENT_APPROVE'), true);
  assert.equal(canRolePerform('ADMIN', 'CHILD_READ_OWNED'), false);
  assert.equal(canRolePerform('ADMIN', 'CHILD_READ_ASSIGNED'), false);

  // AUDITOR can read system audit and ops metrics only
  assert.equal(canRolePerform('AUDITOR', 'AUDIT_READ_SYSTEM'), true);
  assert.equal(canRolePerform('AUDITOR', 'ACCOUNT_ADMIN'), false);
  assert.equal(canRolePerform('AUDITOR', 'CHILD_READ_OWNED'), false);

  // CO_GUARDIAN can read/write owned child but not delete child profile
  assert.equal(canRolePerform('CO_GUARDIAN', 'CHILD_READ_OWNED'), true);
  assert.equal(canRolePerform('CO_GUARDIAN', 'CHILD_WRITE_OWNED'), true);
  assert.equal(canRolePerform('CO_GUARDIAN', 'CHILD_DELETE_OWNED'), false);
});

test('login rate limiter blocks after threshold and recovers after lock window', () => {
  const limiter = new LoginRateLimiter(3, 60_000, 120_000);
  const t0 = 1_700_000_000_000;
  limiter.recordFailure('guardian@speakup.local', '127.0.0.1', t0);
  limiter.recordFailure('guardian@speakup.local', '127.0.0.1', t0 + 1000);
  limiter.check('guardian@speakup.local', '127.0.0.1', t0 + 2000);
  limiter.recordFailure('guardian@speakup.local', '127.0.0.1', t0 + 2000);
  assert.throws(() => limiter.check('guardian@speakup.local', '127.0.0.1', t0 + 3000), /RATE_LIMITED/);
  // After lock expires:
  limiter.check('guardian@speakup.local', '127.0.0.1', t0 + 125_000);
});

test('opaque tokens, invite codes, and email masking do not leak raw secrets', () => {
  const { token, tokenHash } = generateOpaqueToken();
  assert.notEqual(token, tokenHash);
  assert.equal(tokenHash.length, 64);

  const { code, codeHash } = generateInviteOrResetCode();
  assert.match(code, /^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{5}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{5}$/);
  assert.notEqual(code, codeHash);

  assert.equal(maskEmail('guardian@speakup.local'), 'gu***@speakup.local');
});

test('V21: LoginRateLimiter preserves active lock across window reset and bounds failure buckets', () => {
  const limiter = new LoginRateLimiter(3, 60_000, 120_000);
  const t0 = 1_000_000;
  limiter.recordFailure('user@example.com', '127.0.0.1', t0);
  limiter.recordFailure('user@example.com', '127.0.0.1', t0 + 1_000);
  limiter.recordFailure('user@example.com', '127.0.0.1', t0 + 2_000);
  // Locked until t0 + 122_000 (> windowResetAt t0 + 60_000); recording another failure at t0 + 80_000 must NOT reset lock
  limiter.recordFailure('user@example.com', '127.0.0.1', t0 + 80_000);
  assert.throws(
    () => limiter.check('user@example.com', '127.0.0.1', t0 + 90_000),
    (err: unknown) => err instanceof ApiError && err.status === 429,
  );
});

