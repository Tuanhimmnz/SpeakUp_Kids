import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  CANONICAL_PHONEME_GROUPS_10,
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
} from '@speakup/contracts';
import {
  classifyMobileHttpStatusErrorCode,
  hasMobileMessage,
  message as mobileMessage,
  parseMobileGatewayResponsePayload,
} from './messages';
import {
  buildMobileTonightPlan,
  resolveMobileTonightDialectNoteVi,
  type MobileTonightDialectMode,
} from './tonight-plan-mobile';

const EMOJI_RX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu;

function resolveRepoRootDir(): string {
  const cwd = process.cwd();
  if (fs.existsSync(path.join(cwd, 'apps/mobile/App.tsx'))) {
    return cwd;
  }
  const upTwo = path.resolve(cwd, '../..');
  return fs.existsSync(path.join(upTwo, 'apps/mobile/App.tsx')) ? upTwo : cwd;
}

function resolveMobileRootDir(): string {
  return path.join(resolveRepoRootDir(), 'apps/mobile');
}

test('V290-M1: classifyMobileHttpStatusErrorCode deterministically maps proxy HTTP status codes without masking as NETWORK_UNAVAILABLE', () => {
  assert.equal(classifyMobileHttpStatusErrorCode(413), 'PAYLOAD_TOO_LARGE');
  assert.equal(classifyMobileHttpStatusErrorCode(429), 'RATE_LIMITED');
  assert.equal(classifyMobileHttpStatusErrorCode(401), 'UNAUTHENTICATED');
  assert.equal(classifyMobileHttpStatusErrorCode(403), 'FORBIDDEN');
  assert.equal(classifyMobileHttpStatusErrorCode(500), 'SERVER_UNAVAILABLE');
  assert.equal(classifyMobileHttpStatusErrorCode(502), 'SERVER_UNAVAILABLE');
  assert.equal(classifyMobileHttpStatusErrorCode(503), 'SERVER_UNAVAILABLE');
  assert.equal(classifyMobileHttpStatusErrorCode(504), 'SERVER_UNAVAILABLE');
  assert.equal(classifyMobileHttpStatusErrorCode(418), 'SERVER_UNAVAILABLE');
});

test('V290-M2: parseMobileGatewayResponsePayload classifies non-JSON reverse-proxy HTML/text/empty error responses by HTTP status', () => {
  assert.throws(
    () =>
      parseMobileGatewayResponsePayload({
        ok: false,
        status: 413,
        rawBodyText: '<html><body><h1>413 Request Entity Too Large</h1></body></html>',
      }),
    /^Error: PAYLOAD_TOO_LARGE$/,
  );

  assert.throws(
    () =>
      parseMobileGatewayResponsePayload({
        ok: false,
        status: 429,
        rawBodyText: 'Too Many Requests - rate limit exceeded',
      }),
    /^Error: RATE_LIMITED$/,
  );

  assert.throws(
    () =>
      parseMobileGatewayResponsePayload({
        ok: false,
        status: 401,
        rawBodyText: '',
      }),
    /^Error: UNAUTHENTICATED$/,
  );

  assert.throws(
    () =>
      parseMobileGatewayResponsePayload({
        ok: false,
        status: 403,
        rawBodyText: '<html>403 Forbidden</html>',
      }),
    /^Error: FORBIDDEN$/,
  );

  for (const gatewayStatus of [500, 502, 503, 504]) {
    assert.throws(
      () =>
        parseMobileGatewayResponsePayload({
          ok: false,
          status: gatewayStatus,
          rawBodyText: '<html>502 Bad Gateway - Caddy/Nginx</html>',
        }),
      /^Error: SERVER_UNAVAILABLE$/,
    );
  }
});

test('V290-M3: parseMobileGatewayResponsePayload preserves structured JSON ErrorResponse codes and parses 200 JSON & 204 empty bodies cleanly', () => {
  for (const apiCode of [
    'OTP_COOLDOWN',
    'OTP_EXPIRED',
    'OTP_INVALID',
    'ACCOUNT_LOCKED',
    'MFA_TOKEN_INVALID_OR_EXPIRED',
    'EMAIL_ALREADY_IN_USE',
    'UNAUTHORIZED',
    'CONSENT_REQUIRED',
  ]) {
    // Full canonical ErrorResponse (with correlationId)
    assert.throws(
      () =>
        parseMobileGatewayResponsePayload({
          ok: false,
          status: 400,
          rawBodyText: JSON.stringify({
            code: apiCode,
            message: 'Structured API error',
            correlationId: '11111111-1111-4111-8111-111111111111',
          }),
        }),
      new RegExp(`^Error: ${apiCode}$`),
    );

    // Extended JSON error body (e.g. OTP/rate-limiter with retryAfterSec)
    assert.throws(
      () =>
        parseMobileGatewayResponsePayload({
          ok: false,
          status: 429,
          rawBodyText: JSON.stringify({
            code: apiCode,
            message: 'Extended error payload',
            retryAfterSec: 45,
          }),
        }),
      new RegExp(`^Error: ${apiCode}$`),
    );
  }

  const parsedOk = parseMobileGatewayResponsePayload({
    ok: true,
    status: 200,
    rawBodyText: JSON.stringify({ status: 'ok', schemaVersion: 1 }),
  });
  assert.deepEqual(parsedOk, { status: 'ok', schemaVersion: 1 });

  const parsed204 = parseMobileGatewayResponsePayload({
    ok: true,
    status: 204,
    rawBodyText: '   ',
  });
  assert.equal(parsed204, null);

  assert.throws(
    () =>
      parseMobileGatewayResponsePayload({
        ok: true,
        status: 200,
        rawBodyText: '<html>Unexpected captive portal HTML</html>',
      }),
    /^Error: SERVER_UNAVAILABLE$/,
  );
});

test('V290-M4: messages.ts provides calm Vietnamese copy for all OTP, Auth, and Upload error codes with 0%, 0 emojis, and 0 forbidden terms', () => {
  const requiredV29Codes = [
    'OTP_COOLDOWN',
    'OTP_EXPIRED',
    'OTP_INVALID',
    'ACCOUNT_LOCKED',
    'MFA_TOKEN_INVALID_OR_EXPIRED',
    'EMAIL_ALREADY_IN_USE',
    'PAYLOAD_TOO_LARGE',
    'SERVER_UNAVAILABLE',
    'UNAUTHENTICATED',
    'UNAUTHORIZED',
    'FORBIDDEN',
    'RATE_LIMITED',
    'NETWORK_UNAVAILABLE',
  ] as const;

  for (const code of requiredV29Codes) {
    assert.equal(hasMobileMessage(code), true, `messages.ts missing message key: ${code}`);
    const copy = mobileMessage(code);
    assert.ok(copy.length >= 16, `Expected descriptive Vietnamese copy for ${code}`);
    assert.equal(copy.includes('%'), false, `Unexpected "%" in message(${code}): ${copy}`);
    assert.equal((copy.match(EMOJI_RX) ?? []).length, 0, `Unexpected emoji in message(${code})`);
    assert.deepEqual(scanTextForForbiddenUiTerms(copy), []);
  }
});

test('V290-M5: buildMobileTonightPlan remains 100% backward-compatible when dialectMode is omitted or null', () => {
  const defaultPlan = buildMobileTonightPlan({
    focusGroupOverride: 'l/n',
    ageBand: '4-6',
    learnerProfile: 'NORTH_STANDARD',
  });
  assert.equal(defaultPlan.dialectNoteVi, undefined);
  assert.equal(Object.prototype.hasOwnProperty.call(defaultPlan, 'dialectNoteVi'), false);
  assert.equal(defaultPlan.totalMinutes, 5);
  assert.equal(defaultPlan.steps.length, 3);

  const nullDialectPlan = buildMobileTonightPlan({
    focusGroupOverride: 'n/ng',
    dialectMode: null,
  });
  assert.equal(nullDialectPlan.dialectNoteVi, undefined);
});

test('V290-M6: resolveMobileTonightDialectNoteVi & buildMobileTonightPlan populate warm group-aware home-dialect reassurance across SOUTH_HOME, CENTRAL_HOME, NORTH_HOME, and STANDARD_SCHOOL', () => {
  const southTone = buildMobileTonightPlan({
    focusGroupOverride: 'hỏi/ngã',
    dialectMode: 'SOUTH_HOME',
  });
  assert.ok(southTone.dialectNoteVi?.includes('thanh hỏi và thanh ngã'));

  const southCoda = buildMobileTonightPlan({
    focusGroupOverride: 'n/ng',
    dialectMode: 'SOUTH_HOME',
  });
  assert.ok(southCoda.dialectNoteVi?.includes('cuối vần'));

  const centralTone = buildMobileTonightPlan({
    focusGroupOverride: 'hỏi/ngã',
    dialectMode: 'CENTRAL_HOME',
  });
  assert.ok(centralTone.dialectNoteVi?.includes('miền Trung'));

  const northHome = buildMobileTonightPlan({
    focusGroupOverride: 's/x',
    dialectMode: 'NORTH_HOME',
  });
  assert.ok(northHome.dialectNoteVi?.includes('miền Bắc'));

  const standardSchool = buildMobileTonightPlan({
    focusGroupOverride: 'l/n',
    dialectMode: 'STANDARD_SCHOOL',
  });
  assert.ok(standardSchool.dialectNoteVi?.includes('tiếng Việt học đường'));

  assert.equal(resolveMobileTonightDialectNoteVi('UNKNOWN_DIALECT', 'l/n'), undefined);
  assert.equal(resolveMobileTonightDialectNoteVi('   ', 'l/n'), undefined);
});

test('V290-M7: Full 160-cell MobileTonightPlan matrix (10 groups x 2 ageBands x 2 profiles x 4 dialects) passes 0%, 0 "dân tộc", 0 emojis, and 0 forbidden terms', () => {
  const dialects: readonly MobileTonightDialectMode[] = [
    'STANDARD_SCHOOL',
    'NORTH_HOME',
    'CENTRAL_HOME',
    'SOUTH_HOME',
  ];
  for (const grp of CANONICAL_PHONEME_GROUPS_10) {
    for (const ageBand of ['4-6', '7-8'] as const) {
      for (const learnerProfile of ['NORTH_STANDARD', 'ETHNIC_MINORITY'] as const) {
        for (const dialectMode of dialects) {
          const plan = buildMobileTonightPlan({
            focusGroupOverride: grp,
            ageBand,
            learnerProfile,
            dialectMode,
          });
          assert.ok(plan.dialectNoteVi && plan.dialectNoteVi.length > 20);
          const combined = [
            plan.labelVi,
            plan.profileBadgeVi,
            plan.dialectNoteVi,
            ...plan.steps.map(s => `${s.title} ${s.instruction}`),
          ].join(' ');
          assert.equal(combined.includes('%'), false);
          assert.equal(combined.toLocaleLowerCase('vi-VN').includes('dân tộc'), false);
          assert.equal((combined.match(EMOJI_RX) ?? []).length, 0);
          assert.deepEqual(scanTextForForbiddenUiTerms(combined), []);
          assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(combined), []);
        }
      }
    }
  }
});

test('V290-M8: api.ts static source contract replaces fragile response.json() with response.text() + parseMobileGatewayResponsePayload', () => {
  const mobileRoot = resolveMobileRootDir();
  const apiSrc = fs.readFileSync(path.join(mobileRoot, 'src/api.ts'), 'utf8');

  assert.equal(
    apiSrc.includes('response.json()'),
    false,
    'api.ts must not call fragile response.json() directly',
  );
  assert.equal(apiSrc.includes('await response.text()'), true);
  assert.equal(apiSrc.includes('parseMobileGatewayResponsePayload'), true);
  assert.equal(apiSrc.includes('classifyMobileHttpStatusErrorCode'), true);
  assert.equal(/from\s+['"]node:/.test(apiSrc), false);
  assert.equal(/AsyncStorage|SecureStore|localStorage/.test(apiSrc), false);
  assert.equal((apiSrc.match(EMOJI_RX) ?? []).length, 0);
});

test('V290-M9: messages.ts static source contract passes 0%, 0 emojis, 0 node:*, and 0 forbidden UI terms', () => {
  const mobileRoot = resolveMobileRootDir();
  const messagesSrc = fs.readFileSync(path.join(mobileRoot, 'src/messages.ts'), 'utf8');

  assert.equal(messagesSrc.includes('%'), false);
  assert.equal(messagesSrc.toLocaleLowerCase('vi-VN').includes('dân tộc'), false);
  assert.equal((messagesSrc.match(EMOJI_RX) ?? []).length, 0);
  assert.equal(/from\s+['"]node:/.test(messagesSrc), false);
  assert.equal(/AsyncStorage|SecureStore|localStorage/.test(messagesSrc), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(messagesSrc), []);
});

test('V290-M10: tonight-plan-mobile.ts static source contract passes 0%, 0 "dân tộc", 0 emojis, 0 node:*, and 0 forbidden child/UI terms', () => {
  const mobileRoot = resolveMobileRootDir();
  const tonightSrc = fs.readFileSync(
    path.join(mobileRoot, 'src/tonight-plan-mobile.ts'),
    'utf8',
  );

  for (const token of ['dialectMode', 'dialectNoteVi', 'resolveMobileTonightDialectNoteVi']) {
    assert.ok(tonightSrc.includes(token), `tonight-plan-mobile.ts missing token: ${token}`);
  }
  assert.equal(tonightSrc.includes('%'), false);
  assert.equal(tonightSrc.toLocaleLowerCase('vi-VN').includes('dân tộc'), false);
  assert.equal((tonightSrc.match(EMOJI_RX) ?? []).length, 0);
  assert.equal(/from\s+['"]node:/.test(tonightSrc), false);
  assert.equal(/AsyncStorage|SecureStore|localStorage/.test(tonightSrc), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(tonightSrc), []);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(tonightSrc), []);
});
