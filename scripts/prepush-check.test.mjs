import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspectFiles, parseEnvSecrets, subtractPublicPlaceholders } from './prepush-check.mjs';

const MB = 1024 * 1024;
const file = (path, text = 'plain text', size = Buffer.byteLength(text)) => ({ path, size, read: () => Buffer.from(text) });
const rules = (findings, path) => findings.filter(finding => finding.path === path).map(finding => finding.rule).sort();

test('accepts ordinary source and the env example', () => {
  const findings = inspectFiles([file('apps/api/src/main.ts', 'export const port = 4000;'), file('.env.example', 'JWT_SECRET=change-me'), file('infra/vps/.env.production.example', 'JWT_SECRET=change-me')], new Set());
  assert.deepEqual(findings, []);
});

test('blocks env files, local caches and generated native folders by path', () => {
  const findings = inspectFiles([
    file('.env'), file('apps/web/.env.local'), file('.local/runtime/pg.conf'), file('.cache/models/x.bin'),
    file('.venv/pyvenv.cfg'), file('apps/mobile/ios/Podfile'), file('apps/mobile/android/build.gradle'), file('.agent-company/sessions/a.json'),
    file('scripts/__pycache__/test_fixture.cpython-310.pyc'), file('services/speech/.pytest_cache/README.md'),
  ], new Set());
  for (const path of ['.env', 'apps/web/.env.local', '.local/runtime/pg.conf', '.cache/models/x.bin', '.venv/pyvenv.cfg', 'apps/mobile/ios/Podfile', 'apps/mobile/android/build.gradle', '.agent-company/sessions/a.json', 'scripts/__pycache__/test_fixture.cpython-310.pyc', 'services/speech/.pytest_cache/README.md']) {
    assert.deepEqual(rules(findings, path), ['FORBIDDEN_PATH'], path);
  }
});

test('blocks audio, app binaries and signing material by extension, case-insensitive', () => {
  const paths = [
    'docs/a.WAV', 'x/b.m4a', 'x/c.webm', 'x/d.mp3', 'x/e.ogg',
    'artifacts/android/app.apk', 'x/app.ipa', 'x/app.aab',
    'x/release.jks', 'x/cert.p12', 'x/AuthKey.p8', 'x/server.pem', 'x/profile.mobileprovision',
    'x/db.dump', 'x/speakup-db-20261125.sql.gz', 'x/backup.sql', 'x/archive.zip', 'x/local.sqlite', 'x/state.db', 'x/module.pyc',
  ];
  const findings = inspectFiles(paths.map(path => file(path)), new Set());
  for (const path of paths) assert.deepEqual(rules(findings, path), ['FORBIDDEN_EXTENSION'], path);
  assert.deepEqual(inspectFiles([file('apps/api/prisma/migrations/20261001_init/migration.sql', 'CREATE TABLE t (id uuid);')], new Set()), []);
});

test('scans text files larger than 2 MiB up to the 50 MiB size limit', () => {
  const aws = 'AKIA' + 'ABCDEFGHIJKLMNOP';
  const largeText = 'x'.repeat(2 * MB + 128_000) + '\n' + aws + '\n';
  const findings = inspectFiles([file('docs/large-log.txt', largeText)], new Set());
  assert.deepEqual(rules(findings, 'docs/large-log.txt'), ['SECRET_PATTERN']);
});

test('blocks files over the size limit without reading them', () => {
  let reads = 0;
  const big = { path: 'docs/big.bin', size: 51 * MB, read: () => { reads++; return Buffer.alloc(0); } };
  assert.deepEqual(rules(inspectFiles([big], new Set()), 'docs/big.bin'), ['SIZE_LIMIT']);
  assert.equal(reads, 0);
});

test('detects secret patterns in text without echoing the secret', () => {
  // Fixtures are assembled at runtime so this test file does not itself trip the guard.
  const privateKey = '-----BEGIN RSA ' + 'PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----';
  const aws = 'key = "AKIA' + 'ABCDEFGHIJKLMNOP"';
  const github = 'token: ghp_' + 'a'.repeat(36);
  const jwt = 'Bearer ' + 'eyJ' + 'hbGciOiJIUzI1NiJ9.' + 'eyJ' + 'zdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U';
  const findings = inspectFiles([file('a.ts', privateKey), file('b.ts', aws), file('c.yml', github), file('d.ts', jwt)], new Set());
  for (const path of ['a.ts', 'b.ts', 'c.yml', 'd.ts']) assert.deepEqual(rules(findings, path), ['SECRET_PATTERN'], path);
  assert.equal(JSON.stringify(findings).includes('AKIA'), false);
  assert.equal(JSON.stringify(findings).includes('eyJhbGci'), false);
});

test('detects values copied from the local env file (including 12-char passwords and inline comments)', () => {
  const secrets = parseEnvSecrets('# comment\nDATABASE_URL="postgresql://u:VeryLongSecret123@127.0.0.1/db"\nPORT=4000\nJWT_SECRET=0123456789abcdef0123\nADMIN_BOOTSTRAP_PASSWORD=StrongPass12 # inline comment\nEMPTY=\nWEB_ORIGIN=http://localhost:3000\nSPEECH_CACHE=.cache/models-long-path\nS3_SECRET_KEY=short\n');
  assert.deepEqual([...secrets].sort(), ['0123456789abcdef0123', 'StrongPass12', 'VeryLongSecret123'], 'only secret-named keys and URL passwords, never public config');
  const findings = inspectFiles([file('docs/note.md', 'leaked StrongPass12 here')], secrets);
  assert.deepEqual(rules(findings, 'docs/note.md'), ['LOCAL_ENV_VALUE']);
  assert.equal(JSON.stringify(findings).includes('StrongPass12'), false);
});

test('skips content scanning for binary files', () => {
  const binary = { path: 'apps/mobile/assets/icon.png', size: 10, read: () => Buffer.from([0x89, 0x50, 0x00, 0x41, 0x4b, 0x49, 0x41]) };
  assert.deepEqual(inspectFiles([binary], new Set(['AKIA'])), []);
});

test('subtracts public .env.example placeholders while keeping real custom 12+ char secrets', () => {
  const envText = 'S3_ACCESS_KEY=speakup-local\nJWT_SECRET=GENERATE_A_RANDOM_SECRET_AT_LEAST_32_BYTES\nADMIN_BOOTSTRAP_PASSWORD=RealCustomAdminPass99\n';
  const exampleText = 'S3_ACCESS_KEY=speakup-local\nJWT_SECRET=GENERATE_A_RANDOM_SECRET_AT_LEAST_32_BYTES\n';
  const filtered = subtractPublicPlaceholders(parseEnvSecrets(envText), [exampleText]);
  assert.deepEqual([...filtered], ['RealCustomAdminPass99']);
});
