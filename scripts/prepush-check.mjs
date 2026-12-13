// Pre-push guard: blocks secrets, child-audio-like files, database backups/archives, app binaries and local runtime state
// from leaving the machine. Findings report path + rule only, never the matched content.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const SIZE_LIMIT_BYTES = 50 * 1024 * 1024;
const CHUNK_SCAN_BYTES = 2 * 1024 * 1024;
const CHUNK_OVERLAP_BYTES = 4096;

const FORBIDDEN_PATHS = [
  /(^|\/)\.env(\.(?!(?:[^/]+\.)?example$)[^/]+)?$/,
  /^\.local\//, /^\.cache\//, /^\.venv\//, /(^|\/)node_modules\//, /^\.agent-company\//,
  /^apps\/mobile\/(ios|android)\//, /(^|\/)\.next\//, /(^|\/)\.expo\//,
  /(^|\/)__pycache__\//, /(^|\/)\.pytest_cache\//,
];
const FORBIDDEN_EXTENSIONS = new Set([
  '.wav', '.m4a', '.webm', '.mp3', '.ogg', '.opus', '.flac', '.aac', '.caf',
  '.apk', '.aab', '.ipa',
  '.jks', '.keystore', '.p12', '.p8', '.key', '.pem', '.mobileprovision',
  '.dump', '.backup', '.bak', '.pgdump', '.pyc',
  '.gz', '.tgz', '.tar', '.zip', '.7z', '.sqlite', '.sqlite3',
]);
const ALLOWED_SQL_MIGRATION_PATH = /^apps\/api\/prisma\/migrations\/.+\.sql$/i;
const ALLOWED_HISTORICAL_CHROME_DB_PATH = /^artifacts\/agent-company\/.+\/chrome-profile\/.+\.db(?:-journal|-wal)?$/i;

const SECRET_PATTERNS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bAIza[0-9A-Za-z_-]{35}\b/,
  /\bAQ\.[0-9A-Za-z._-]{24,}\b/,
  /\bya29\.[0-9A-Za-z._-]{20,}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{36,}\b/,
  /\bgithub_pat_[A-Za-z0-9_]{40,}\b/,
  /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
];
const MIN_ENV_SECRET_LENGTH = 12;
const SECRET_KEY_NAME = /(SECRET|PASSWORD|PASSWD|TOKEN|PRIVATE|_KEY$|_PASS$)/i;

function stripEnvValueQuotesAndComments(rawVal) {
  const trimmed = rawVal.trim();
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1);
  }
  const commentIdx = trimmed.indexOf(' #');
  return commentIdx >= 0 ? trimmed.slice(0, commentIdx).trimEnd() : trimmed;
}

export function parseEnvSecrets(text) {
  const secrets = new Set();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || !line.includes('=')) continue;
    const key = line.slice(0, line.indexOf('=')).trim();
    const value = stripEnvValueQuotesAndComments(line.slice(line.indexOf('=') + 1));
    if (SECRET_KEY_NAME.test(key) && value.length >= MIN_ENV_SECRET_LENGTH) secrets.add(value);
    // Credentials embedded in URLs (scheme://user:password@host) are secrets whatever the key name.
    const credential = /^[a-z][a-z0-9+.-]*:\/\/[^:/@]*:([^@]+)@/i.exec(value)?.[1];
    if (credential && credential.length >= MIN_ENV_SECRET_LENGTH) secrets.add(credential);
  }
  return secrets;
}

function extensionOf(path) {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot).toLowerCase() : '';
}

function isForbiddenDatabaseOrDumpFile(path, ext) {
  if (ext === '.sql' && !ALLOWED_SQL_MIGRATION_PATH.test(path)) return true;
  if ((ext === '.db' || ext === '.db-journal' || ext === '.db-wal') && !ALLOWED_HISTORICAL_CHROME_DB_PATH.test(path)) return true;
  return false;
}

function isBinary(buffer) {
  return buffer.subarray(0, 8000).includes(0);
}

function scanBufferForSecrets(buffer, envSecrets) {
  for (let offset = 0; offset < buffer.length; offset += CHUNK_SCAN_BYTES) {
    const end = Math.min(buffer.length, offset + CHUNK_SCAN_BYTES + CHUNK_OVERLAP_BYTES);
    const text = buffer.subarray(offset, end).toString('utf8');
    if (SECRET_PATTERNS.some(pattern => pattern.test(text))) {
      return 'SECRET_PATTERN';
    }
    for (const secret of envSecrets) {
      if (text.includes(secret)) {
        return 'LOCAL_ENV_VALUE';
      }
    }
  }
  return null;
}

/**
 * @param {{ path: string, size: number, read: () => Buffer }[]} files repository-relative, forward-slash paths
 * @param {Set<string>} envSecrets values that must never appear in tracked files
 * @returns {{ path: string, rule: string }[]}
 */
export function inspectFiles(files, envSecrets) {
  const findings = [];
  for (const file of files) {
    const path = file.path.replaceAll('\\', '/');
    if (FORBIDDEN_PATHS.some(pattern => pattern.test(path))) { findings.push({ path, rule: 'FORBIDDEN_PATH' }); continue; }
    const ext = extensionOf(path);
    if (FORBIDDEN_EXTENSIONS.has(ext) || isForbiddenDatabaseOrDumpFile(path, ext)) {
      findings.push({ path, rule: 'FORBIDDEN_EXTENSION' });
      continue;
    }
    if (file.size > SIZE_LIMIT_BYTES) { findings.push({ path, rule: 'SIZE_LIMIT' }); continue; }
    const buffer = file.read();
    if (isBinary(buffer)) continue;
    const matchedRule = scanBufferForSecrets(buffer, envSecrets);
    if (matchedRule) {
      findings.push({ path, rule: matchedRule });
    }
  }
  return findings;
}

const PUBLIC_DEV_PLACEHOLDERS = new Set([
  'speakup-local',
  'speakup-private',
  'change-me',
  'CHANGE_ME',
  'GENERATE_A_RANDOM_SECRET_AT_LEAST_32_BYTES',
]);

export function subtractPublicPlaceholders(envSecrets, exampleTexts = []) {
  const filtered = new Set(envSecrets);
  for (const literal of PUBLIC_DEV_PLACEHOLDERS) {
    filtered.delete(literal);
  }
  for (const exampleText of exampleTexts) {
    for (const placeholder of parseEnvSecrets(exampleText)) {
      filtered.delete(placeholder);
    }
  }
  return filtered;
}

function candidateFiles() {
  const output = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return output.split('\0').filter(Boolean).filter(path => existsSync(path)).map(path => ({ path, size: statSync(path).size, read: () => readFileSync(path) }));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const files = candidateFiles();
  const rawSecrets = existsSync('.env') ? parseEnvSecrets(readFileSync('.env', 'utf8')) : new Set();
  const exampleTexts = ['.env.example', 'infra/vps/.env.production.example']
    .filter(path => existsSync(path))
    .map(path => readFileSync(path, 'utf8'));
  const secrets = subtractPublicPlaceholders(rawSecrets, exampleTexts);
  const findings = inspectFiles(files, secrets);
  for (const finding of findings) console.log(finding.rule + '\t' + finding.path);
  console.log('Checked ' + files.length + ' candidate files; ' + findings.length + ' finding(s). Content of matches is never printed.');
  process.exitCode = findings.length ? 1 : 0;
}
