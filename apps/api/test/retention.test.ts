import assert from 'node:assert/strict';
import test from 'node:test';
import { computeRetentionCutoff, isAttemptExpiredByRetention } from '../src/lifecycle.js';
import { scanLogTextForSensitiveData } from '../src/log-scanner.js';

test('computeRetentionCutoff and isAttemptExpiredByRetention respect fake clock and terminal states', () => {
  const fakeNow = new Date('2026-10-23T12:00:00.000Z');
  const retentionMs = 30 * 86_400_000;
  const cutoff = computeRetentionCutoff(fakeNow, retentionMs);
  assert.equal(cutoff.toISOString(), '2026-09-23T12:00:00.000Z');

  assert.equal(
    isAttemptExpiredByRetention(
      { status: 'COMPLETED', createdAt: new Date('2026-09-20T00:00:00.000Z'), completedAt: new Date('2026-09-23T11:59:59.000Z') },
      cutoff,
    ),
    true,
  );
  assert.equal(
    isAttemptExpiredByRetention(
      { status: 'COMPLETED', createdAt: new Date('2026-09-20T00:00:00.000Z'), completedAt: new Date('2026-09-23T12:00:01.000Z') },
      cutoff,
    ),
    false,
  );
  assert.equal(
    isAttemptExpiredByRetention(
      { status: 'PROCESSING', createdAt: new Date('2026-09-01T00:00:00.000Z'), completedAt: null },
      cutoff,
    ),
    false,
  );
});

test('scanLogTextForSensitiveData detects canary child names, transcripts, bearer tokens, and raw audio headers', () => {
  const cleanLog = '[2026-10-23T10:00:00Z] INFO correlationId=550e8400-e29b-41d4-a716-446655440000 status=200 code=OK latencyMs=42';
  assert.deepEqual(scanLogTextForSensitiveData(cleanLog, ['CanaryChild_99']), []);

  const dummyJwt = ['eyJhbGciOiJIUzI1NiJ9', 'eyJzdWIiOiIxMjM0NTY3ODkwIn0', 'c2lnbmF0dXJlMTIzNDU'].join('.');
  const dirtyLog = [
    'nickname=CanaryChild_99',
    `Authorization: Bearer ${dummyJwt}`,
    '{"transcript":"con mèo"}',
  ].join('\n');
  const findings = scanLogTextForSensitiveData(dirtyLog, ['CanaryChild_99']);
  assert.equal(findings.includes('CANARY_IDENTIFIER_LEAK'), true);
  assert.equal(findings.includes('JWT_TOKEN_LEAK'), true);
  assert.equal(findings.includes('TRANSCRIPT_FIELD_LEAK'), true);

  const extendedDirty = [
    'canarychild_99 logged',
    'rawTranscript="xin chào"',
    'OggS\x00\x02audio',
    'Authorization: Bearer opaqueSessionTokenValue12345',
  ].join('\n');
  const extFindings = scanLogTextForSensitiveData(extendedDirty, ['CanaryChild_99', '   ']);
  assert.equal(extFindings.includes('CANARY_IDENTIFIER_LEAK'), true);
  assert.equal(extFindings.includes('TRANSCRIPT_FIELD_LEAK'), true);
  assert.equal(extFindings.includes('RAW_AUDIO_HEADER_LEAK'), true);
  assert.equal(extFindings.includes('JWT_TOKEN_LEAK'), true);
});
