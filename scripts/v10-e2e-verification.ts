import 'reflect-metadata';
import 'dotenv/config';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { spawn, execFile, type ChildProcess } from 'node:child_process';
import { existsSync, createWriteStream, readdirSync, statSync } from 'node:fs';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { createConnection, createServer as createTcpServer, type Server as TcpServer } from 'node:net';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { chromium } from 'playwright-core';
import { PrismaClient } from '@prisma/client';
import {
  AttemptResponse,
  type ChildFeedbackInputCode,
  GameContentResponse,
  GameSummaryResponse,
  HealthResponse,
  mapFeedbackToChildView,
  numberToVietnameseWords,
  OpsMetricsResponse,
  scanGameUiText,
  scanTextForForbiddenUiTerms,
} from '@speakup/contracts';
import { hashPassword, issueAccessToken } from '../apps/api/src/security.js';
import {
  remediateLegacyDemoAndCatalog,
  type LegacyRemediationSummary,
} from './remediate-legacy-demo-and-catalog.js';

const execFileAsync = promisify(execFile);
const root = resolve('.');
const localDir = join(root, '.local', 'portable');
const cacheDir = join(root, '.cache', 'portable');
const pgData = join(localDir, 'pgdata');
const pgBin = join(localDir, 'postgres-bin', 'pgsql', 'bin');
const redisBin = join(localDir, 'redis-bin', 'Redis-7.4.11-Windows-x64-cygwin');
const qaDir = join(root, '.cache', 'qa', 'v10-e2e');
const startedDateTag = new Date().toISOString().slice(0, 10);
const outFlagIdx = process.argv.indexOf('--out');
const evidencePath =
  outFlagIdx >= 0 && process.argv[outFlagIdx + 1]
    ? resolve(process.argv[outFlagIdx + 1]!)
    : join(root, 'docs', 'evidence', `v10-e2e-verification-${startedDateTag}.json`);

const WEB_PORT = Number(process.env.E2E_WEB_PORT || '3000');
const API_HOST = 'http://127.0.0.1:4000';
const API_URL = `${API_HOST}/v1`;
const WEB_URL = `http://localhost:${WEB_PORT}`;
const SPEECH_URL = 'http://127.0.0.1:8001';

const CURATED_MAT_TROI_ID = '00000000-0000-4000-8800-000000000002';
const CURATED_MAT_TROI_SHA256 = '645e3c18c5c66fa2c17425a7f273033014cd6be4057b89a81fdea872f1af5e72';
const CURATED_CHOICE_TAO_CHUOI_ID = '00000000-0000-4000-8800-000000000096';
const SEED_CAT_PICTURE_ID = '00000000-0000-4000-8000-000000000001';
const EXPECTED_FINE_TUNED_MODEL = 'phowhisper-tiny-vi-short';
const EXPECTED_FINE_TUNED_REVISION = 'c239db364cc96bba0edcc2875506c41baa067827';

const requiredPorts = [WEB_PORT, 4000, 4569, 8001, 55432, 56379];

function reqEnv(name: string): string {
  const val = process.env[name];
  if (!val || val.includes('CHANGE_ME')) {
    throw new Error(`MISSING_ENV_${name}`);
  }
  return val;
}

async function assertPortFree(port: number): Promise<void> {
  await new Promise<void>((resolvePromise, reject) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    socket.once('connect', () => {
      socket.destroy();
      reject(new Error(`PORT_IN_USE_${port}`));
    });
    socket.once('error', () => resolvePromise());
    socket.setTimeout(1000, () => {
      socket.destroy();
      reject(new Error(`PORT_CHECK_TIMEOUT_${port}`));
    });
  });
}

async function waitForHttpOk(url: string, timeoutMs = 90000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error(`TIMEOUT_WAITING_FOR_${url}`);
}

function resolveJavaBinary(): string {
  const localJava = join(
    root,
    '.cache',
    'gradle',
    'jdks',
    'eclipse_adoptium-17-amd64-windows.2',
    'bin',
    'java.exe',
  );
  if (existsSync(localJava)) return localJava;
  if (process.env.JAVA_HOME) {
    const envJava = join(process.env.JAVA_HOME, 'bin', 'java.exe');
    if (existsSync(envJava)) return envJava;
  }
  return 'java';
}

function resolvePythonBinary(): string {
  const venvPy = join(root, '.venv', 'Scripts', 'python.exe');
  if (existsSync(venvPy)) return venvPy;
  return 'python';
}

async function assertZeroSecretInWebBundle(staticDir: string): Promise<number> {
  let scannedFiles = 0;
  async function walk(current: string): Promise<void> {
    if (!existsSync(current)) return;
    for (const name of readdirSync(current)) {
      const full = join(current, name);
      const st = statSync(full);
      if (st.isDirectory()) {
        await walk(full);
      } else if (/\.(js|json|html|css)$/i.test(name)) {
        scannedFiles++;
        const content = await readFile(full, 'utf8');
        assert.equal(
          content.includes('DEMO_SANDBOX_PASSWORD'),
          false,
          `Bundle leak detected in ${full}: DEMO_SANDBOX_PASSWORD`,
        );
      }
    }
  }
  await walk(staticDir);
  return scannedFiles;
}

const VIETNAMESE_WORD_TO_INT = new Map<string, number>();
for (let n = 10; n <= 49; n++) {
  VIETNAMESE_WORD_TO_INT.set(numberToVietnameseWords(n), n);
}

function solveVietnameseParentGateWordPrompt(wordPrompt: string): string {
  const cleaned = wordPrompt.trim().replace(/\s*bằng bao nhiêu\?\s*$/iu, '');
  const parts = cleaned.split(/\s+cộng\s+/iu);
  assert.equal(parts.length, 2, `Unexpected ParentGate wordPrompt format: ${wordPrompt}`);
  const left = VIETNAMESE_WORD_TO_INT.get(parts[0]!.trim().toLowerCase());
  const right = VIETNAMESE_WORD_TO_INT.get(parts[1]!.trim().toLowerCase());
  assert.ok(left !== undefined && right !== undefined, `Could not parse Vietnamese operands: ${wordPrompt}`);
  return String(left + right);
}

async function solveModalParentGate(page: import('playwright-core').Page): Promise<void> {
  await page.getByTestId('child.parent-gate.word-prompt').waitFor();
  const promptText = await page.getByTestId('child.parent-gate.word-prompt').innerText();
  await page.getByTestId('child.parent-gate.input').fill(solveVietnameseParentGateWordPrompt(promptText));
  const holdBtn = page.getByTestId('child.parent-gate.hold');
  await holdBtn.dispatchEvent('mousedown');
  await page.waitForTimeout(3200);
  if ((await holdBtn.count()) > 0) {
    await holdBtn.dispatchEvent('mouseup').catch(() => undefined);
  }
}

function buildSingleUtteranceVirtualMicWav(
  wavBuffer: Buffer,
  leadSilenceSec = 0.25,
  tailSilenceSec = 10.0,
): Buffer {
  assert.equal(wavBuffer.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(wavBuffer.subarray(8, 12).toString('ascii'), 'WAVE');
  let offset = 12;
  let sampleRate = 16000;
  let channels = 1;
  let bitsPerSample = 16;
  let pcmSlice: Buffer | null = null;

  while (offset + 8 <= wavBuffer.length) {
    const chunkId = wavBuffer.subarray(offset, offset + 4).toString('ascii');
    const chunkSize = wavBuffer.readUInt32LE(offset + 4);
    const start = offset + 8;
    const end = Math.min(wavBuffer.length, start + chunkSize);
    if (chunkId === 'fmt ') {
      channels = wavBuffer.readUInt16LE(start + 2);
      sampleRate = wavBuffer.readUInt32LE(start + 4);
      bitsPerSample = wavBuffer.readUInt16LE(start + 14);
    } else if (chunkId === 'data') {
      pcmSlice = wavBuffer.subarray(start, end);
      break;
    }
    offset = start + chunkSize + (chunkSize % 2);
  }
  assert.ok(pcmSlice && channels === 1 && bitsPerSample === 16, 'Expected mono 16-bit PCM WAV');

  const bytesPerSample = 2;
  const leadBytes = Math.round(sampleRate * leadSilenceSec) * bytesPerSample;
  const tailBytes = Math.round(sampleRate * tailSilenceSec) * bytesPerSample;
  const dataLength = leadBytes + pcmSlice.length + tailBytes;
  const out = Buffer.alloc(44 + dataLength, 0);

  out.write('RIFF', 0, 'ascii');
  out.writeUInt32LE(36 + dataLength, 4);
  out.write('WAVE', 8, 'ascii');
  out.write('fmt ', 12, 'ascii');
  out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20);
  out.writeUInt16LE(1, 22);
  out.writeUInt32LE(sampleRate, 24);
  out.writeUInt32LE(sampleRate * bytesPerSample, 28);
  out.writeUInt16LE(bytesPerSample, 32);
  out.writeUInt16LE(16, 34);
  out.write('data', 36, 'ascii');
  out.writeUInt32LE(dataLength, 40);
  pcmSlice.copy(out, 44 + leadBytes);
  return out;
}

/**
 * Ephemeral in-memory loopback SMTP sink on 127.0.0.1:0 so Admin 2FA OTP login can be
 * exercised end-to-end inside Chromium without printing any OTP or email address to logs.
 */
async function startLoopbackSmtpSink(): Promise<{
  server: TcpServer;
  port: number;
  waitForOtpForRecipient: (recipientSubstring: string, timeoutMs?: number) => Promise<string>;
}> {
  const captured: Array<{ rcpt: string; rawData: string }> = [];
  const server = createTcpServer(socket => {
    let inData = false;
    let rcpt = '';
    let dataBuf = '';
    let lineBuf = '';
    socket.write('220 speakup.local ESMTP ready\r\n');
    socket.on('data', chunk => {
      const text = chunk.toString('utf8');
      if (inData) {
        dataBuf += text;
        const endIdx = dataBuf.indexOf('\r\n.\r\n');
        if (endIdx >= 0) {
          const rawMessage = dataBuf.slice(0, endIdx);
          captured.push({ rcpt: rcpt.toLowerCase(), rawData: rawMessage });
          inData = false;
          dataBuf = '';
          socket.write('250 2.0.0 OK queued\r\n');
        }
        return;
      }
      lineBuf += text;
      while (lineBuf.includes('\r\n')) {
        const idx = lineBuf.indexOf('\r\n');
        const line = lineBuf.slice(0, idx);
        lineBuf = lineBuf.slice(idx + 2);
        const upper = line.toUpperCase();
        if (upper.startsWith('EHLO') || upper.startsWith('HELO')) {
          socket.write('250-speakup.local\r\n250 SIZE 10485760\r\n');
        } else if (upper.startsWith('MAIL FROM:')) {
          rcpt = '';
          socket.write('250 2.1.0 OK\r\n');
        } else if (upper.startsWith('RCPT TO:')) {
          rcpt += ' ' + line;
          socket.write('250 2.1.5 OK\r\n');
        } else if (upper === 'DATA') {
          inData = true;
          dataBuf = '';
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
        } else if (upper === 'RSET' || upper === 'NOOP') {
          socket.write('250 2.0.0 OK\r\n');
        } else if (upper === 'QUIT') {
          socket.write('221 2.0.0 Bye\r\n');
          socket.end();
        } else {
          socket.write('250 OK\r\n');
        }
      }
    });
  });

  await new Promise<void>((res, rej) => {
    server.once('error', rej);
    server.listen(0, '127.0.0.1', () => res());
  });
  const addr = server.address() as { port: number };

  async function waitForOtpForRecipient(recipientSubstring: string, timeoutMs = 15000): Promise<string> {
    const target = recipientSubstring.toLowerCase();
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      for (let i = captured.length - 1; i >= 0; i--) {
        const item = captured[i]!;
        if (item.rcpt.includes(target)) {
          const unfolded = item.rawData.replace(/=\r?\n/g, '');
          const otpMatch = /OTP:\s*(\d{6})/.exec(unfolded);
          if (otpMatch?.[1]) {
            return otpMatch[1];
          }
        }
      }
      await new Promise(r => setTimeout(r, 150));
    }
    throw new Error('TIMEOUT_WAITING_FOR_LOOPBACK_SMTP_OTP');
  }

  return { server, port: addr.port, waitForOtpForRecipient };
}

async function apiJson<T = Record<string, unknown>>(
  path: string,
  options: {
    token?: string;
    method?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {},
): Promise<{ status: number; data: T }> {
  const res = await fetch(`${API_URL}${path}`, {
    method: options.method ?? 'GET',
    headers: {
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers ?? {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    signal: AbortSignal.timeout(25000),
  });
  const data = (await res.json().catch(() => ({}))) as T;
  return { status: res.status, data };
}

async function pollAttemptUntilTerminal(
  attemptId: string,
  token: string,
  query = '',
  timeoutMs = 60000,
): Promise<ReturnType<typeof AttemptResponse.parse>> {
  const terminal = new Set(['COMPLETED', 'REJECTED', 'FAILED', 'TIMED_OUT', 'CANCELLED', 'EXPIRED']);
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await apiJson(`/attempts/${attemptId}${query}`, { token });
    assert.equal(res.status, 200);
    const parsed = AttemptResponse.parse(res.data);
    if (terminal.has(parsed.jobStatus)) return parsed;
    await new Promise(r => setTimeout(r, 400));
  }
  throw new Error(`ATTEMPT_POLL_TIMEOUT_${attemptId}`);
}

const startedAt = new Date().toISOString();
const scenarioResults: Array<Record<string, unknown>> = [];
let legacyDryRunSummary: unknown = null;
let speechModelProvenance: unknown = null;
let scannedWebStaticFiles = 0;
let seededCuratedCount = 0;

let pgStarted = false;
let redisStarted = false;
let redisProc: ChildProcess | null = null;
let s3Proc: ChildProcess | null = null;
let speechProc: ChildProcess | null = null;
let apiProc: ChildProcess | null = null;
let workerProc: ChildProcess | null = null;
let webProc: ChildProcess | null = null;
let smtpServer: TcpServer | null = null;

const createdUserIds: string[] = [];
const createdChildIds: Array<{ childId: string; token: string }> = [];
const createdExerciseIds: string[] = [];
const createdBatchKeys: string[] = [];
let tempVirtualMicWavPath = '';
let tempInvalidTextSvgPath = '';

const MAX_REPORTED_SLUGS = 20;

function compactLegacyRemediationSummary(summary: LegacyRemediationSummary) {
  const allSlugs = summary.invalidApprovedExerciseSlugs ?? [];
  return {
    mode: summary.mode,
    legacyDemoAdminFound: summary.legacyDemoAdminFound,
    legacyDemoAdminStatus: summary.legacyDemoAdminStatus,
    legacyDemoAdminActiveSessions: summary.legacyDemoAdminActiveSessions,
    legacyDemoAdminLockedAndRevoked: summary.legacyDemoAdminLockedAndRevoked,
    invalidApprovedExercisesFound: summary.invalidApprovedExercisesFound,
    invalidApprovedExerciseSlugTotalCount: allSlugs.length,
    invalidApprovedExerciseSlugSample: allSlugs.slice(0, MAX_REPORTED_SLUGS),
    invalidApprovedExerciseSlugsTruncated: allSlugs.length > MAX_REPORTED_SLUGS,
    invalidApprovedExercisesDemoted: summary.invalidApprovedExercisesDemoted,
  };
}

async function waitForPortListening(port: number, proc: ChildProcess, timeoutMs = 15000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) {
      throw new Error(`PROCESS_EXITED_BEFORE_LISTENING_${port}_${proc.exitCode}`);
    }
    const open = await new Promise<boolean>(resolveOpen => {
      const socket = createConnection({ host: '127.0.0.1', port });
      socket.once('connect', () => {
        socket.destroy();
        resolveOpen(true);
      });
      socket.once('error', () => {
        socket.destroy();
        resolveOpen(false);
      });
      socket.setTimeout(500, () => {
        socket.destroy();
        resolveOpen(false);
      });
    });
    if (open) return;
    await new Promise(r => setTimeout(r, 200));
  }
  throw new Error(`PORT_LISTEN_TIMEOUT_${port}`);
}

async function removeTempFixtures(): Promise<void> {
  if (tempVirtualMicWavPath && existsSync(tempVirtualMicWavPath)) {
    await unlink(tempVirtualMicWavPath).catch(() => undefined);
  }
  tempVirtualMicWavPath = '';
  if (tempInvalidTextSvgPath && existsSync(tempInvalidTextSvgPath)) {
    await unlink(tempInvalidTextSvgPath).catch(() => undefined);
  }
  tempInvalidTextSvgPath = '';
}

async function cleanupSyntheticV10Records(client: PrismaClient): Promise<void> {
  const childIdSet = new Set(createdChildIds.map(entry => entry.childId));
  if (createdUserIds.length > 0) {
    const ownedChildren = await client.childProfile
      .findMany({ where: { guardianId: { in: createdUserIds } }, select: { id: true } })
      .catch(() => []);
    for (const row of ownedChildren) childIdSet.add(row.id);
  }
  const childIds = [...childIdSet];

  if (childIds.length > 0) {
    const childAttempts = await client.practiceAttempt
      .findMany({ where: { childId: { in: childIds } }, select: { id: true, objectKey: true } })
      .catch(() => []);
    const attemptIds = childAttempts.map(row => row.id);
    const objectKeys = childAttempts
      .map(row => row.objectKey)
      .filter((k): k is string => Boolean(k));
    if (attemptIds.length > 0) {
      await client.reviewRevision.deleteMany({ where: { attemptId: { in: attemptIds } } }).catch(() => undefined);
      await client.auditEvent.deleteMany({ where: { attemptId: { in: attemptIds } } }).catch(() => undefined);
    }
    if (objectKeys.length > 0) {
      await client.cleanupTask.deleteMany({ where: { objectKey: { in: objectKeys } } }).catch(() => undefined);
    }
    await client.auditEvent.deleteMany({ where: { childId: { in: childIds } } }).catch(() => undefined);
    await client.stickerUnlock.deleteMany({ where: { childId: { in: childIds } } }).catch(() => undefined);
    await client.practiceAttempt.deleteMany({ where: { childId: { in: childIds } } }).catch(() => undefined);
    await client.practiceSession.deleteMany({ where: { childId: { in: childIds } } }).catch(() => undefined);
    await client.practicePlanRevision.deleteMany({ where: { childId: { in: childIds } } }).catch(() => undefined);
    await client.practiceSchedule.deleteMany({ where: { childId: { in: childIds } } }).catch(() => undefined);
    await client.gameSession.deleteMany({ where: { childId: { in: childIds } } }).catch(() => undefined);
    await client.specialistAssignment.deleteMany({ where: { childId: { in: childIds } } }).catch(() => undefined);
    await client.consentEvent.deleteMany({ where: { childId: { in: childIds } } }).catch(() => undefined);
    await client.systemAuditEvent.deleteMany({ where: { targetId: { in: childIds } } }).catch(() => undefined);
    await client.childProfile.deleteMany({ where: { id: { in: childIds } } }).catch(() => undefined);
  }

  const v10Exercises = await client.exercise
    .findMany({
      where: {
        OR: [
          ...(createdExerciseIds.length > 0 ? [{ id: { in: createdExerciseIds } }] : []),
          { slug: { startsWith: 'v10-e2e-' } },
        ],
      },
      select: { id: true },
    })
    .catch(() => []);
  const targetExerciseIds = v10Exercises.map(row => row.id);
  if (targetExerciseIds.length > 0) {
    await client.exercise
      .updateMany({
        where: { id: { in: targetExerciseIds } },
        data: { status: 'DISABLED', approved: false, enabled: false, sampleBatchId: null },
      })
      .catch(() => undefined);
    await client.systemAuditEvent
      .deleteMany({ where: { targetId: { in: targetExerciseIds } } })
      .catch(() => undefined);
    for (const exId of targetExerciseIds) {
      await client.exercise.delete({ where: { id: exId } }).catch(() => undefined);
    }
  }

  await client.contentSampleBatch
    .deleteMany({
      where: {
        OR: [
          ...(createdBatchKeys.length > 0 ? [{ batchKey: { in: createdBatchKeys } }] : []),
          { batchKey: { startsWith: 'v10-e2e-batch-' } },
        ],
      },
    })
    .catch(() => undefined);

  if (createdUserIds.length > 0) {
    await client.specialistAssignment
      .deleteMany({ where: { specialistId: { in: createdUserIds } } })
      .catch(() => undefined);
    const userEmailHashes = (
      await client.otpChallenge
        .findMany({ where: { userId: { in: createdUserIds } }, select: { emailHash: true } })
        .catch(() => [])
    ).map(c => c.emailHash);
    if (userEmailHashes.length > 0) {
      await client.emailDeliveryLog
        .deleteMany({ where: { recipientHash: { in: userEmailHashes } } })
        .catch(() => undefined);
    }
    await client.otpChallenge.deleteMany({ where: { userId: { in: createdUserIds } } }).catch(() => undefined);
    await client.refreshSession.deleteMany({ where: { userId: { in: createdUserIds } } }).catch(() => undefined);
    await client.notification.deleteMany({ where: { userId: { in: createdUserIds } } }).catch(() => undefined);
    await client.systemAuditEvent.deleteMany({ where: { actorId: { in: createdUserIds } } }).catch(() => undefined);
    for (const uId of createdUserIds) {
      await client.user.delete({ where: { id: uId } }).catch(() => undefined);
    }
  }
}

function spawnLogged(
  executable: string,
  args: string[],
  logName: string,
  extraEnv: Record<string, string> = {},
  pipeStdin = false,
  customCwd = root,
): ChildProcess {
  const logStream = createWriteStream(join(localDir, `v10-${logName}.log`), { flags: 'w' });
  const child = spawn(executable, args, {
    cwd: customCwd,
    env: { ...process.env, ...extraEnv },
    windowsHide: true,
    stdio: [pipeStdin ? 'pipe' : 'ignore', 'pipe', 'pipe'],
  });
  child.stdout?.pipe(logStream);
  child.stderr?.pipe(logStream);
  child.once('exit', () => logStream.end());
  return child;
}

async function stopOwnedProcess(proc: ChildProcess | null, qaStopStdin = false): Promise<void> {
  if (!proc || proc.exitCode !== null) return;
  if (qaStopStdin && proc.stdin && !proc.stdin.destroyed) {
    try {
      proc.stdin.write('stop\n');
    } catch {
      // ignore
    }
    const graceful = await Promise.race([
      new Promise<boolean>(r => proc.once('exit', () => r(true))),
      new Promise<boolean>(r => setTimeout(() => r(false), 6000)),
    ]);
    if (graceful) return;
  }
  try {
    proc.kill();
  } catch {
    // ignore
  }
  await Promise.race([
    new Promise<void>(r => proc.once('exit', () => r())),
    new Promise<void>(r => setTimeout(() => r(), 4000)),
  ]);
}

let db: PrismaClient | null = null;
let activeBrowser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
let shutdownPromise: Promise<void> | null = null;

async function shutdownAll(): Promise<void> {
  if (shutdownPromise) return shutdownPromise;
  shutdownPromise = (async () => {
    console.log('[7/7] Shutting down owned processes, cleaning up v10-e2e-* DB records, and removing temp fixtures...');
    if (activeBrowser) {
      const b = activeBrowser;
      activeBrowser = null;
      await b.close().catch(() => undefined);
    }
    if (smtpServer) {
      const srv = smtpServer;
      smtpServer = null;
      await new Promise<void>(r => srv.close(() => r()));
    }
    await removeTempFixtures();
    await stopOwnedProcess(webProc);
    webProc = null;
    await stopOwnedProcess(workerProc, true);
    workerProc = null;
    await stopOwnedProcess(apiProc, true);
    apiProc = null;
    await stopOwnedProcess(speechProc);
    speechProc = null;
    await stopOwnedProcess(s3Proc);
    s3Proc = null;

    if (db) {
      const activeDb = db;
      db = null;
      await cleanupSyntheticV10Records(activeDb).catch(() => undefined);
      await activeDb.$disconnect().catch(() => undefined);
    }

    if (redisStarted && redisProc && redisProc.exitCode === null) {
      const rProc = redisProc;
      redisStarted = false;
      redisProc = null;
      try {
        await execFileAsync(
          join(redisBin, 'redis-cli.exe'),
          ['-h', '127.0.0.1', '-p', '56379', 'shutdown'],
          { env: { ...process.env, REDISCLI_AUTH: process.env.REDIS_PASSWORD ?? '' }, windowsHide: true, timeout: 10000 },
        );
      } catch {
        const exited = new Promise<void>(r => rProc.once('exit', () => r()));
        try {
          rProc.kill();
        } catch {
          // ignore
        }
        await Promise.race([exited, new Promise<void>(r => setTimeout(r, 4000))]);
      }
    }
    if (pgStarted) {
      pgStarted = false;
      await execFileAsync(join(pgBin, 'pg_ctl.exe'), ['-D', pgData, 'stop', '-m', 'fast', '-w'], {
        windowsHide: true,
        timeout: 30000,
      }).catch(() => undefined);
    }
  })();
  return shutdownPromise;
}

process.once('SIGINT', () => {
  void shutdownAll().finally(() => process.exit(130));
});
process.once('SIGTERM', () => {
  void shutdownAll().finally(() => process.exit(143));
});

const cleanupOnly = process.argv.includes('--cleanup-only');

try {
  // 0. Safety pre-checks
  if (!cleanupOnly && existsSync(evidencePath)) {
    throw new Error('EVIDENCE_FILE_ALREADY_EXISTS_REFUSING_OVERWRITE');
  }
  if (!cleanupOnly && !existsSync(join(root, 'apps', 'web', '.next', 'BUILD_ID'))) {
    throw new Error('MISSING_WEB_BUILD_RUN_NPM_RUN_BUILD_WEB');
  }
  if (!cleanupOnly) {
    scannedWebStaticFiles = await assertZeroSecretInWebBundle(join(root, 'apps', 'web', '.next', 'static'));
  }

  await Promise.all((cleanupOnly ? [55432] : requiredPorts).map(assertPortFree));
  await mkdir(qaDir, { recursive: true });
  await mkdir(localDir, { recursive: true });

  const ownershipPath = join(localDir, 'cluster-owner.json');
  assert.ok(existsSync(ownershipPath), 'Portable cluster-owner.json must exist');
  const owner = JSON.parse(await readFile(ownershipPath, 'utf8')) as { workspace?: string };
  assert.equal(resolve(owner.workspace ?? ''), root, 'Cluster ownership must match workspace');

  const tsxCli = resolve('node_modules/tsx/dist/cli.mjs');
  const prismaCli = resolve('node_modules/prisma/build/index.js');
  if (!cleanupOnly) {
    await execFileAsync(process.execPath, [tsxCli, 'scripts/sync-curated-vietnamese-audio.ts', '--verify-only'], {
      cwd: root,
      windowsHide: true,
      timeout: 60000,
    });
  }
  const curatedMatTroiPath = join(root, 'apps', 'web', 'public', 'audio', 'curated-vi', 'mat-troi.wav');
  assert.ok(existsSync(curatedMatTroiPath), 'Curated CC0 mat-troi.wav must exist');
  const curatedMatTroiBytes = await readFile(curatedMatTroiPath);
  assert.equal(
    createHash('sha256').update(curatedMatTroiBytes).digest('hex'),
    CURATED_MAT_TROI_SHA256,
    'Curated mat-troi.wav SHA-256 must match pinned manifest',
  );

  // 1. Start Portable PostgreSQL 17, Redis, S3Proxy, and Loopback SMTP sink
  console.log('[1/7] Starting portable PostgreSQL, Redis, S3Proxy, and loopback SMTP sink on 127.0.0.1...');
  await new Promise<void>((resolvePromise, reject) => {
    const launcher = spawn(
      join(pgBin, 'pg_ctl.exe'),
      ['-D', pgData, '-l', join(localDir, 'postgres.log'), '-t', '240', '-o', '-h 127.0.0.1 -p 55432', 'start', '-w'],
      { windowsHide: true, stdio: 'ignore' },
    );
    const timeout = setTimeout(() => {
      launcher.kill();
      reject(new Error('POSTGRES_START_TIMEOUT'));
    }, 250000);
    launcher.once('error', err => {
      clearTimeout(timeout);
      reject(err);
    });
    launcher.once('exit', code => {
      clearTimeout(timeout);
      if (code === 0) {
        pgStarted = true;
        resolvePromise();
      } else {
        reject(new Error(`POSTGRES_START_EXIT_${code}`));
      }
    });
  });

  if (cleanupOnly) {
    db = new PrismaClient();
    await cleanupSyntheticV10Records(db);
    console.log('Cleaned v10-e2e rows via --cleanup-only.');
  } else {
    const redisConfig = join(localDir, 'redis.conf');
    await writeFile(
      redisConfig,
      `bind 127.0.0.1\nport 56379\nprotected-mode yes\nappendonly yes\nrequirepass ${reqEnv('REDIS_PASSWORD')}\n`,
    );
    redisProc = spawn(join(redisBin, 'redis-server.exe'), ['redis.conf'], {
      cwd: localDir,
      windowsHide: true,
      stdio: 'ignore',
    });
    await waitForPortListening(56379, redisProc);
    redisStarted = true;

    await mkdir(join(localDir, 'objects'), { recursive: true });
    const s3Props = join(localDir, 's3proxy.properties');
    await writeFile(
      s3Props,
      [
        's3proxy.endpoint=http://127.0.0.1:4569',
        's3proxy.authorization=aws-v2-or-v4',
        `s3proxy.identity=${reqEnv('S3_ACCESS_KEY')}`,
        `s3proxy.credential=${reqEnv('S3_SECRET_KEY')}`,
        'jclouds.provider=filesystem',
        `jclouds.filesystem.basedir=${join(localDir, 'objects').replaceAll('\\', '/')}`,
      ].join('\n') + '\n',
    );
    s3Proc = spawnLogged(
      resolveJavaBinary(),
      ['-jar', join(cacheDir, 's3proxy-4.1.1.jar'), '--properties', s3Props],
      's3proxy',
    );

    const smtpSink = await startLoopbackSmtpSink();
    smtpServer = smtpSink.server;

    // 2. Apply migrations, seed 101 curated CC0 Vietnamese items + starter catalog, and verify remediation preserves BASE_APPROVED_SEED_ID
    console.log('[2/7] Verifying migrations, seeding 101 curated CC0 Vietnamese exercises, and running DRY_RUN audit...');
    await execFileAsync(process.execPath, [prismaCli, 'migrate', 'deploy', '--schema', 'apps/api/prisma/schema.prisma'], {
      cwd: root,
      windowsHide: true,
      timeout: 60000,
    });
    await execFileAsync(process.execPath, [tsxCli, 'apps/api/src/seed.ts'], {
      cwd: root,
      windowsHide: true,
      timeout: 60000,
    });

    db = new PrismaClient();
    seededCuratedCount = await db.exercise.count({
      where: { mediaSource: 'CURATED_CC0', approved: true, enabled: true },
    });
    assert.ok(
      seededCuratedCount >= 100,
      `Expected >= 100 curated CC0-1.0 Vietnamese exercises seeded, got ${seededCuratedCount}`,
    );

    const rawDryRunSummary = await remediateLegacyDemoAndCatalog({ db, apply: false });
    assert.equal(
      rawDryRunSummary.invalidApprovedExerciseSlugs.includes('starter-con-meo-pic'),
      false,
      'SP-B02: BASE_APPROVED_SEED_ID must never be flagged/demoted as invalid',
    );
    const catSeedRow = await db.exercise.findUniqueOrThrow({ where: { id: SEED_CAT_PICTURE_ID } });
    assert.equal(catSeedRow.approved, true);
    assert.equal(catSeedRow.enabled, true);
    legacyDryRunSummary = compactLegacyRemediationSummary(rawDryRunSummary);

    // Prepare single-utterance padded WAV in .cache/qa/v10-e2e for Chromium virtual microphone
    const runTag = randomUUID().slice(0, 8);
    tempVirtualMicWavPath = join(qaDir, `tmp-mat-troi-capture-${runTag}.wav`);
    await writeFile(tempVirtualMicWavPath, buildSingleUtteranceVirtualMicWav(curatedMatTroiBytes, 0.25, 10.0));

    // Create a temporary SVG containing <text> inside apps/web/public/illustrations/items (cleaned in finally) to test [SP-B03] fail-closed SVG text rejection
    const badSvgSlug = `tmp-v10-text-label-${runTag}.svg`;
    tempInvalidTextSvgPath = join(root, 'apps', 'web', 'public', 'illustrations', 'items', badSvgSlug);
    await writeFile(
      tempInvalidTextSvgPath,
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="30"/><text x="10" y="90">con cá</text></svg>',
      'utf8',
    );

    // Create synthetic E2E exercises for Content Studio approval & fail-closed checks
    const batchKey = `v10-e2e-batch-${runTag}`;
    const sampleBatch = await db.contentSampleBatch.create({
      data: {
        batchKey,
        batchIndex: 9910,
        totalInBatch: 3,
        sampleSize: 3,
        errorCount: 0,
        status: 'PENDING_REVIEW',
        sampleResults: { topic: 'clothing' },
      },
    });
    createdBatchKeys.push(sampleBatch.batchKey);

    const exValidPending = await db.exercise.create({
      data: {
        slug: `v10-e2e-valid-pending-${runTag}`,
        title: `V10 E2E Duyệt Hợp Lệ ${runTag}`,
        targetText: 'áo khoác',
        acceptedAnswers: ['áo khoác'],
        topic: 'clothing',
        contentUnit: 'WORD',
        interactionMode: 'PICTURE_NAMING',
        ageBands: ['4-6', '7-8'],
        promptImage: '/illustrations/items/ao-khoac.svg',
        modelAudio: null,
        mediaLicense: 'PROJECT-OWNED-1.0',
        mediaSource: 'INTERNAL_SVG_FIXTURE',
        sampleBatchId: batchKey,
        status: 'DRAFT',
        approvalTier: 'VALIDATED',
        approved: false,
        enabled: false,
      },
    });
    createdExerciseIds.push(exValidPending.id);

    const exInvalidSine = await db.exercise.create({
      data: {
        slug: `v10-e2e-invalid-sine-${runTag}`,
        title: `V10 E2E Chặn Sine ${runTag}`,
        targetText: 'con cá',
        acceptedAnswers: ['con cá'],
        topic: 'animals',
        contentUnit: 'WORD',
        interactionMode: 'LISTEN_REPEAT',
        ageBands: ['4-6'],
        promptImage: null,
        modelAudio: '/model-cat.wav',
        mediaLicense: 'PROJECT-OWNED-1.0',
        mediaSource: 'HUMAN_RECORDED',
        sampleBatchId: batchKey,
        status: 'DRAFT',
        approvalTier: 'VALIDATED',
        approved: false,
        enabled: false,
      },
    });
    createdExerciseIds.push(exInvalidSine.id);

    const exInvalidSvgText = await db.exercise.create({
      data: {
        slug: `v10-e2e-invalid-svg-text-${runTag}`,
        title: `V10 E2E Chặn SVG Chữ ${runTag}`,
        targetText: 'con cá',
        acceptedAnswers: ['con cá'],
        topic: 'animals',
        contentUnit: 'WORD',
        interactionMode: 'PICTURE_NAMING',
        ageBands: ['4-6'],
        promptImage: `/illustrations/items/${badSvgSlug}`,
        modelAudio: null,
        mediaLicense: 'PROJECT-OWNED-1.0',
        mediaSource: 'INTERNAL_SVG_FIXTURE',
        sampleBatchId: batchKey,
        status: 'DRAFT',
        approvalTier: 'VALIDATED',
        approved: false,
        enabled: false,
      },
    });
    createdExerciseIds.push(exInvalidSvgText.id);

    // 3. Start Python Speech Service with fine-tuned phowhisper-tiny-vi-short, API, Worker, and Next.js Web
    console.log(`[3/7] Starting Python speech service (SPEECH_MODEL=${EXPECTED_FINE_TUNED_MODEL}), API, Worker, and Next.js Web...`);
    speechProc = spawnLogged(
      resolvePythonBinary(),
      ['-B', '-m', 'uvicorn', 'app:app', '--app-dir', 'services/speech', '--host', '127.0.0.1', '--port', '8001'],
      'speech',
      {
        PYTHONDONTWRITEBYTECODE: '1',
        SPEECH_ALLOW_MODEL_DOWNLOAD: '0',
        SPEECH_MODEL: EXPECTED_FINE_TUNED_MODEL,
        SPEECH_CACHE: '.cache/models',
        SPEECH_DEVICE: 'cpu',
        SPEECH_COMPUTE_TYPE: 'int8',
        SPEECH_WARMUP: '1',
      },
    );
    await waitForHttpOk(`${SPEECH_URL}/ready`, 90000);
    const readyRes = (await fetch(`${SPEECH_URL}/ready`).then(r => r.json())) as {
      status: string;
      warm: boolean;
      model: string;
      revision: string;
    };
    assert.equal(readyRes.status, 'ready');
    assert.equal(readyRes.warm, true);
    assert.equal(readyRes.model, EXPECTED_FINE_TUNED_MODEL);
    assert.equal(readyRes.revision, EXPECTED_FINE_TUNED_REVISION);

    apiProc = spawnLogged(
      process.execPath,
      [tsxCli, '--tsconfig', 'apps/api/tsconfig.json', 'apps/api/src/main.ts', '--qa-control'],
      'api',
      {
        PORT: '4000',
        SPEECH_URL,
        WEB_ORIGIN: WEB_URL,
        ALLOW_DEMO_SANDBOX_LOGIN: 'false',
        SMTP_HOST: '127.0.0.1',
        SMTP_PORT: String(smtpSink.port),
        SMTP_SECURE: 'false',
        SMTP_USER: '',
        SMTP_PASS: '',
      },
      true,
    );
    await waitForHttpOk(`${API_URL}/health`, 60000);
    const apiHealth = await apiJson('/health');
    assert.equal(apiHealth.status, 200);
    HealthResponse.parse(apiHealth.data);

    // [SP-W01]: Verify API http-surface serves allowlisted read-only public assets for Mobile parity and rejects non-allowlisted paths
    const apiSvgRes = await fetch(`${API_HOST}/illustrations/items/bach-tuoc.svg`);
    assert.equal(apiSvgRes.status, 200);
    assert.equal(apiSvgRes.headers.get('x-content-type-options'), 'nosniff');
    const apiSvgBody = await apiSvgRes.text();
    assert.equal(/<text\b|<tspan\b/i.test(apiSvgBody), false, 'Served subject SVG must contain zero <text>/<tspan> labels');

    const apiWavRes = await fetch(`${API_HOST}/audio/curated-vi/mat-troi.wav`);
    assert.equal(apiWavRes.status, 200);
    assert.equal(
      createHash('sha256').update(Buffer.from(await apiWavRes.arrayBuffer())).digest('hex'),
      CURATED_MAT_TROI_SHA256,
    );

    const apiBlockedSine = await fetch(`${API_HOST}/model-cat.wav`);
    assert.equal(apiBlockedSine.status, 404, 'API static surface must never expose /model-cat.wav');
    const apiBlockedTraversal = await fetch(`${API_HOST}/illustrations/items/..%2F..%2Fpackage.json`);
    assert.equal(apiBlockedTraversal.status, 404, 'API static surface must block path traversal');

    const demoClosedRes = await apiJson<{ code?: string }>('/auth/demo-login', {
      method: 'POST',
      body: { role: 'PARENT' },
    });
    assert.equal(demoClosedRes.status, 403);
    assert.equal(demoClosedRes.data.code, 'DEMO_MODE_DISABLED');

    workerProc = spawnLogged(
      process.execPath,
      [tsxCli, '--tsconfig', 'apps/api/tsconfig.json', 'apps/api/src/worker.ts', '--qa-control'],
      'worker',
      { SPEECH_URL },
      true,
    );

    webProc = spawnLogged(
      process.execPath,
      [resolve('node_modules/next/dist/bin/next'), 'start', '--hostname', '127.0.0.1', '--port', String(WEB_PORT)],
      'web',
      { PORT: String(WEB_PORT), NEXT_PUBLIC_API_URL: API_URL },
      false,
      resolve('apps/web'),
    );
    await waitForHttpOk(`http://127.0.0.1:${WEB_PORT}`, 60000);

    // 4. Launch Chromium with virtual microphone fed by human Vietnamese CC0 voice ("mặt trời")
    console.log('[4/7] Running Chromium Playwright & Fine-Tuned PhoWhisper-tiny-vi-short E2E scenarios (E2E-01 .. E2E-05)...');
    const browser = await chromium.launch({
      executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
      headless: true,
      args: [
        '--use-fake-device-for-media-stream',
        `--use-file-for-fake-audio-capture=${tempVirtualMicWavPath}`,
      ],
    });
    activeBrowser = browser;

    try {
      // =========================================================================
      // E2E-01: Guest Landing, Responsive 1320px/390px, Zero Bundle Secret, API + Web Asset Parity
      // =========================================================================
      for (const viewport of [
        { width: 1320, height: 1000 },
        { width: 390, height: 844 },
      ]) {
        const ctx = await browser.newContext({ viewport, locale: 'vi-VN', reducedMotion: 'reduce' });
        const page = await ctx.newPage();
        const pageErrors: string[] = [];
        const cloudFontRequests: string[] = [];
        page.on('pageerror', err => pageErrors.push(err.message));
        page.on('request', req => {
          if (/fonts\.(googleapis|gstatic)\.com/.test(req.url())) cloudFontRequests.push(req.url());
        });

        const res = await page.goto(WEB_URL);
        assert.equal(res?.status(), 200);
        await page.getByRole('button', { name: 'Đăng nhập', exact: true }).waitFor();
        await page.evaluate(() => document.fonts.ready);

        assert.equal(await page.locator('[data-testid="home.auth.demo-box"]').count(), 0);

        const layout = await page.evaluate(() => ({
          innerWidth: window.innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
          bodyText: document.body.innerText,
          authAndCatalogText: [
            document.querySelector('[data-testid="home.auth.panel"]')?.textContent ?? '',
            document.querySelector('[data-testid="home.guest-catalog-preview"]')?.textContent ?? '',
          ].join(' '),
        }));
        assert.ok(layout.scrollWidth <= layout.innerWidth, `Horizontal overflow at ${viewport.width}px`);
        assert.equal(/\d+\s*%/.test(layout.bodyText), false, 'Guest landing must not display % scores');
        assert.deepEqual(scanTextForForbiddenUiTerms(layout.authAndCatalogText), []);
        assert.deepEqual(pageErrors, []);
        assert.deepEqual(cloudFontRequests, []);

        await page.screenshot({ path: join(qaDir, `e2e-01-guest-${viewport.width}.png`), fullPage: true });
        await ctx.close();
      }
      scenarioResults.push({
        id: 'E2E-01',
        status: 'PASS',
        checks: [
          'responsive-1320px-and-390px-zero-overflow',
          'zero-demo-password-in-next-static-bundle',
          'SP-W01-api-allowlisted-static-media-serves-svg-and-wav-blocks-traversal',
          'pure-vector-subject-svg-contains-zero-text-elements',
        ],
      });

      // =========================================================================
      // E2E-02: Active Consent (SP-W05), ParentGate Guardian Panel (SP-W10), CHOICE_SPEAK Parity, & Fine-Tuned phowhisper-tiny-vi-short
      // =========================================================================
      const guardianEmail = `v10-parent-${runTag}@example.test`;
      const guardianPassword = `V10ParentSafe!${runTag}`;
      const regGuardian = await apiJson<{ userId: string; accessToken: string }>('/auth/register', {
        method: 'POST',
        body: { email: guardianEmail, password: guardianPassword },
      });
      assert.equal(regGuardian.status, 201);
      createdUserIds.push(regGuardian.data.userId);
      const guardianToken = regGuardian.data.accessToken;

      const practiceCtx = await browser.newContext({
        viewport: { width: 1320, height: 1000 },
        locale: 'vi-VN',
        permissions: ['microphone'],
        reducedMotion: 'reduce',
      });
      const pPage = await practiceCtx.newPage();
      const pErrors: string[] = [];
      const childViewPayloads: Array<{ url: string; body: Record<string, unknown> }> = [];
      let attemptsCreatedDuringPreflight = 0;
      let trackingPreflightWindow = false;

      pPage.on('pageerror', err => pErrors.push(err.message));
      pPage.on('request', req => {
        if (trackingPreflightWindow && req.url().endsWith('/v1/attempts') && req.method() === 'POST') {
          attemptsCreatedDuringPreflight++;
        }
      });
      pPage.on('response', async res => {
        if (res.url().includes('view=child') && res.status() === 200) {
          const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
          if (json) childViewPayloads.push({ url: res.url(), body: json });
        }
      });

      await pPage.goto(WEB_URL);
      await pPage.getByLabel('Địa chỉ Email').fill(guardianEmail);
      await pPage.locator('input[name="password"]').fill(guardianPassword);
      await pPage.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
      await pPage.getByRole('heading', { name: 'Chọn hồ sơ luyện', exact: true }).waitFor();

      await pPage.getByLabel('Biệt danh mới', { exact: false }).fill('Bé Kiểm Thử V10');
      const childCreatedResp = pPage.waitForResponse(
        r => r.url().endsWith('/v1/children') && r.request().method() === 'POST',
      );
      await pPage.getByRole('button', { name: 'Tạo hồ sơ của bé', exact: true }).click();
      const childCreatedJson = (await (await childCreatedResp).json()) as { id: string };
      const childId = childCreatedJson.id;
      createdChildIds.push({ childId, token: guardianToken });

      // [SP-W05]: Consent button disabled until active checkbox is checked
      const grantConsentBtn = pPage.getByRole('button', { name: 'Tôi là người giám hộ và đồng ý', exact: true });
      await grantConsentBtn.waitFor();
      assert.equal(await grantConsentBtn.isDisabled(), true, 'SP-W05: Consent button must require active checkbox');
      await pPage.getByTestId('onboarding.consent-checkbox').check();
      await grantConsentBtn.click();

      // [SP-W10]: Destructive Guardian Panel controls are hidden behind ParentGate
      const openGuardianBtn = pPage.getByTestId('home.parent-gate.open');
      await openGuardianBtn.waitFor();
      assert.equal(await pPage.locator('[data-testid="guardian.onboarding.wizard"]').count(), 0);
      await openGuardianBtn.click();
      await solveModalParentGate(pPage);
      await pPage.getByTestId('guardian.onboarding.wizard').waitFor();
      await pPage.getByRole('button', { name: 'Thu hồi quyền audio', exact: true }).waitFor();
      await pPage.getByTestId('child.close-guardian-panel').click();
      assert.equal(await pPage.locator('[data-testid="guardian.onboarding.wizard"]').count(), 0);

      // Verify CHOICE_SPEAK filter chip & card rendering on Web
      const lessonDrawer = pPage.getByTestId('child.practice.lesson-drawer');
      if ((await lessonDrawer.getAttribute('open')) === null) {
        await lessonDrawer.locator('summary').click();
      }
      await pPage.getByRole('button', { name: 'Chọn từ nói', exact: true }).click();
      await pPage.locator(`[data-testid="child.lesson-card.${CURATED_CHOICE_TAO_CHUOI_ID}"]`).waitFor();
      await pPage.locator(`[data-testid="child.lesson-card.${CURATED_CHOICE_TAO_CHUOI_ID}"]`).click();
      await pPage.getByTestId('child.practice.choice-speak-prompt').waitFor();
      await pPage.getByTestId('child.practice.play-sample').waitFor();
      if ((await lessonDrawer.getAttribute('open')) === null) {
        await lessonDrawer.locator('summary').click();
      }
      await pPage.getByRole('button', { name: /^Tất cả \(/ }).click();

      // (2A) Direct API verification on exact CC0 Vietnamese WAV ("mặt trời") -> phowhisper-tiny-vi-short -> TARGET_MATCHED
      const sessMatch = await apiJson<{ id: string }>('/sessions', {
        token: guardianToken,
        method: 'POST',
        body: { childId, exerciseId: CURATED_MAT_TROI_ID },
      });
      assert.equal(sessMatch.status, 201);
      const attMatch = await apiJson<{ attemptId: string }>('/attempts', {
        token: guardianToken,
        method: 'POST',
        headers: { 'Idempotency-Key': randomUUID() },
        body: { sessionId: sessMatch.data.id },
      });
      assert.equal(attMatch.status, 201);
      const putMatchRes = await fetch(`${API_URL}/attempts/${attMatch.data.attemptId}/audio?view=child`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${guardianToken}`,
          'Content-Type': 'audio/wav',
        },
        body: curatedMatTroiBytes,
      });
      assert.equal(putMatchRes.status, 200);

      const childRedactedMatch = await pollAttemptUntilTerminal(attMatch.data.attemptId, guardianToken, '?view=child');
      assert.equal(childRedactedMatch.jobStatus, 'COMPLETED');
      assert.equal(childRedactedMatch.evaluation, null, '?view=child must strip evaluation on the wire');
      assert.equal(childRedactedMatch.speech?.transcript, null, '?view=child must strip speech.transcript on the wire');

      // [F-03] & [SP-B10]: ?view=child on /progress returns matchedObservations: 0
      const childProgressRes = await apiJson<{ matchedObservations: number; targetMatchRate: null }>(
        `/children/${childId}/progress?view=child`,
        { token: guardianToken },
      );
      assert.equal(childProgressRes.status, 200);
      assert.equal(childProgressRes.data.matchedObservations, 0, 'F-03/SP-B10: child progress must zero matchedObservations');
      assert.equal(childProgressRes.data.targetMatchRate, null);

      const adultMatch = await pollAttemptUntilTerminal(attMatch.data.attemptId, guardianToken, '');
      assert.equal(adultMatch.jobStatus, 'COMPLETED');
      assert.equal(adultMatch.speech?.provenance.model, EXPECTED_FINE_TUNED_MODEL);
      assert.equal(adultMatch.speech?.provenance.revision, EXPECTED_FINE_TUNED_REVISION);
      assert.equal(adultMatch.speech?.provenance.promptUsed, false);
      assert.equal(
        adultMatch.feedbackCode,
        'TARGET_MATCHED',
        `Expected TARGET_MATCHED on human Vietnamese "mặt trời", got feedbackCode=${String(adultMatch.feedbackCode)} transcript=${JSON.stringify(adultMatch.speech?.transcript)}`,
      );
      speechModelProvenance = adultMatch.speech?.provenance;

      // (2B) Mismatched target ("con mèo" exercise + "mặt trời" voice) -> NEEDS_REVIEW (0% false accept)
      const sessMismatch = await apiJson<{ id: string }>('/sessions', {
        token: guardianToken,
        method: 'POST',
        body: { childId, exerciseId: SEED_CAT_PICTURE_ID },
      });
      assert.equal(sessMismatch.status, 201);
      const attMismatch = await apiJson<{ attemptId: string }>('/attempts', {
        token: guardianToken,
        method: 'POST',
        headers: { 'Idempotency-Key': randomUUID() },
        body: { sessionId: sessMismatch.data.id },
      });
      assert.equal(attMismatch.status, 201);
      const putMismatchRes = await fetch(`${API_URL}/attempts/${attMismatch.data.attemptId}/audio?view=child`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${guardianToken}`,
          'Content-Type': 'audio/wav',
        },
        body: curatedMatTroiBytes,
      });
      assert.equal(putMismatchRes.status, 200);
      const adultMismatch = await pollAttemptUntilTerminal(attMismatch.data.attemptId, guardianToken, '');
      assert.equal(adultMismatch.jobStatus, 'COMPLETED');
      assert.equal(adultMismatch.feedbackCode, 'NEEDS_REVIEW');

      // (2C) Browser UI: Mic Preflight + Chromium MediaRecorder on curated LISTEN_REPEAT ("mặt trời") -> phowhisper-tiny-vi-short
      if ((await lessonDrawer.getAttribute('open')) === null) {
        await lessonDrawer.locator('summary').click();
      }
      await pPage.locator('select[name="exerciseId"]').selectOption(CURATED_MAT_TROI_ID);
      await pPage.getByTestId('child.practice.play-sample').waitFor();
      await pPage.locator('[data-testid="child.practice.record-btn"]:not([disabled])').waitFor({ timeout: 15000 });

      const adultTools = pPage.getByTestId('child.practice.adult-tools');
      if ((await adultTools.getAttribute('open')) === null) {
        await adultTools.locator('summary').click();
      }
      trackingPreflightWindow = true;
      await pPage.getByTestId('child.practice.mic-preflight.toggle').click();
      await pPage.getByTestId('child.practice.mic-preflight.status').waitFor({ timeout: 10000 });
      await pPage.waitForTimeout(450);
      assert.equal(attemptsCreatedDuringPreflight, 0, 'Mic preflight must never create PracticeAttempt');
      trackingPreflightWindow = false;

      const recordBtn = pPage.getByTestId('child.practice.record-btn');
      await recordBtn.click();
      assert.equal(await pPage.locator('[data-testid="child.practice.mic-preflight.status"]').count(), 0);
      await pPage.locator('[data-testid="child.practice.record-btn"][aria-label="Dừng ghi âm"]').waitFor({ timeout: 15000 });
      await pPage.waitForTimeout(3200);
      await recordBtn.click();

      await pPage.locator('.status[data-stage="FEEDBACK"]').waitFor({ timeout: 90000 });
      await pPage.locator('[data-testid="child.practice.evidence"]').waitFor({ timeout: 30000 });

      const terminalChildPayload = [...childViewPayloads]
        .reverse()
        .find(entry => entry.body.jobStatus === 'COMPLETED');
      assert.ok(terminalChildPayload, 'Browser MediaRecorder attempt must complete via phowhisper-tiny-vi-short');
      const practiceCardText = await pPage.locator('[data-testid="child.practice.card"]').innerText();
      const expectedChildCopy = mapFeedbackToChildView(
        (terminalChildPayload.body.feedbackCode as ChildFeedbackInputCode) ?? 'TARGET_MATCHED',
      ).text;
      assert.ok(practiceCardText.includes(expectedChildCopy));
      assert.deepEqual(scanTextForForbiddenUiTerms(practiceCardText), []);

      // Unlock inline ParentGate and confirm phowhisper-tiny-vi-short provenance
      await pPage.getByText('Thông tin để người lớn kiểm tra', { exact: true }).click();
      await pPage.locator('[data-testid="child.practice.evidence-gate"]').waitFor();
      const inlinePromptText = await pPage.locator('[data-testid="child.practice.evidence-gate.word-prompt"]').innerText();
      const inlineGateAnswer = solveVietnameseParentGateWordPrompt(inlinePromptText);
      await pPage.locator('[data-testid="child.practice.evidence-gate.input"]').fill(inlineGateAnswer);
      const inlineHoldBtn = pPage.locator('[data-testid="child.practice.evidence-gate.hold"]');
      await inlineHoldBtn.dispatchEvent('mousedown');
      await pPage.waitForTimeout(3200);
      if ((await inlineHoldBtn.count()) > 0) {
        await inlineHoldBtn.dispatchEvent('mouseup').catch(() => undefined);
      }
      await pPage.locator('[data-testid="child.practice.evidence-unlocked"]').waitFor();
      const unlockedText = await pPage.locator('[data-testid="child.practice.evidence-unlocked"]').innerText();
      assert.ok(unlockedText.includes('COMPLETED'));
      assert.ok(unlockedText.includes(EXPECTED_FINE_TUNED_MODEL));
      await pPage.screenshot({ path: join(qaDir, 'e2e-02-phowhisper-vi-short-1320.png'), fullPage: true });

      await pPage.setViewportSize({ width: 390, height: 844 });
      const pWidth = await pPage.evaluate(() => ({ vw: window.innerWidth, sw: document.documentElement.scrollWidth }));
      assert.ok(pWidth.sw <= pWidth.vw, 'Child practice view 390px must not overflow');
      await pPage.screenshot({ path: join(qaDir, 'e2e-02-phowhisper-vi-short-390.png'), fullPage: true });
      assert.deepEqual(pErrors, []);

      // =========================================================================
      // E2E-03: Speech Games Hub (G1 Bắn Sao Băng) Powered by 95+ Curated CC0 Vietnamese Audio Items + [SP-W04] Wait-Speech Lock
      // =========================================================================
      const gameContentRes = await apiJson(`/children/${childId}/game-content?game=G1`, { token: guardianToken });
      assert.equal(gameContentRes.status, 200);
      const parsedGameContent = GameContentResponse.parse(gameContentRes.data);
      assert.equal(parsedGameContent.available, true);
      assert.ok(parsedGameContent.items.length >= 5 && parsedGameContent.items.length <= 8);
      assert.ok(
        parsedGameContent.items.every(item => item.modelAudio?.startsWith('/audio/curated-vi/')),
        'Curated CC0 Vietnamese exercises must populate game-content directly',
      );

      await pPage.setViewportSize({ width: 1320, height: 1000 });
      await pPage.getByTestId('child.dock.games').click();
      await pPage.getByTestId('game-hub-section').waitFor();
      await pPage.getByTestId('start-game-G1').click();
      await solveModalParentGate(pPage);
      await pPage.getByTestId('game-stage-G1').waitFor();
      await pPage.getByTestId('adult-confirm-dock').waitFor();

      const exactBtn = pPage.getByTestId('adult-btn-EXACT');
      for (let step = 0; step < 8; step++) {
        if ((await pPage.getByTestId('game-session-complete').count()) > 0) break;
        await pPage.locator('[data-testid="adult-btn-EXACT"]:not([disabled])').waitFor({ timeout: 10000 });
        await exactBtn.dispatchEvent('pointerdown');
        await pPage.waitForTimeout(700);
        if ((await exactBtn.count()) > 0) {
          await exactBtn.dispatchEvent('pointerup').catch(() => undefined);
        }
        if ((await pPage.getByTestId('game-session-complete').count()) > 0) break;
        await pPage.waitForTimeout(300);
      }

      await pPage.getByTestId('game-session-complete').waitFor();
      await pPage.getByTestId('game-session-saved').waitFor();
      const gameCompleteScan = scanGameUiText(await pPage.getByTestId('game-hub-section').innerText());
      assert.equal(gameCompleteScan.safe, true);
      await pPage.screenshot({ path: join(qaDir, 'e2e-03-games-curated-vi-1320.png'), fullPage: true });

      const gameSummaryApi = await apiJson(`/children/${childId}/game-summary`, { token: guardianToken });
      assert.equal(gameSummaryApi.status, 200);
      const parsedGameSummary = GameSummaryResponse.parse(gameSummaryApi.data);
      assert.ok(parsedGameSummary.totalSessions >= 1);

      await practiceCtx.close();
      scenarioResults.push({
        id: 'E2E-02 & E2E-03',
        status: 'PASS',
        checks: [
          'SP-W05-active-guardian-consent-checkbox',
          'SP-W10-parent-gate-protects-destructive-guardian-controls',
          'choice-speak-web-parity-filter-and-sample-audio',
          'phowhisper-tiny-vi-short-target-matched-on-human-vietnamese-wav',
          'F-03-SP-B10-child-view-redacts-transcript-evaluation-and-matched-observations',
          'SP-W04-speech-games-powered-by-95-curated-cc0-wavs-with-wait-speech-lock',
        ],
      });

      // =========================================================================
      // E2E-04: Guardian & Specialist /workspace, ASR Transcript Visibility, Protected Audio Stream & 409 Review Conflict
      // =========================================================================
      const specialistEmail = `v10-spec-${runTag}@example.test`;
      const specialistPassword = `V10SpecSafe!${runTag}`;
      const regSpec = await apiJson<{ userId: string; accessToken: string }>('/auth/register', {
        method: 'POST',
        body: { email: specialistEmail, password: specialistPassword },
      });
      assert.equal(regSpec.status, 201);
      const specialistUserId = regSpec.data.userId;
      createdUserIds.push(specialistUserId);
      await db.user.update({ where: { id: specialistUserId }, data: { role: 'SPECIALIST' } });

      const guardianWsCtx = await browser.newContext({
        viewport: { width: 1320, height: 1000 },
        locale: 'vi-VN',
        reducedMotion: 'reduce',
      });
      const gPage = await guardianWsCtx.newPage();
      await gPage.goto(`${WEB_URL}/workspace`);
      await gPage.locator('input[name="email"]').fill(guardianEmail);
      await gPage.locator('input[name="password"]').fill(guardianPassword);
      await gPage.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
      await gPage.locator('[data-testid="guardian.dashboard"]').waitFor();
      const gToggleAll = gPage.getByTestId('guardian.overview.toggle-all');
      if ((await gToggleAll.count()) > 0) {
        await gToggleAll.click();
      }
      const privDrawer = gPage.getByTestId('guardian.privacy-drawer');
      if ((await privDrawer.getAttribute('open')) === null) {
        await privDrawer.locator('summary').click();
      }

      await gPage.getByLabel('Mã tài khoản chuyên viên', { exact: false }).fill(specialistUserId);
      await gPage.getByRole('button', { name: 'Cấp quyền chuyên viên', exact: true }).click();
      await gPage.getByRole('button', { name: 'Gỡ quyền', exact: true }).waitFor();
      await guardianWsCtx.close();

      const specCtx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        locale: 'vi-VN',
        reducedMotion: 'reduce',
      });
      const sPage = await specCtx.newPage();
      const specAdminCalls: string[] = [];
      sPage.on('request', req => {
        if (req.url().includes('/v1/admin/')) specAdminCalls.push(req.url());
      });

      await sPage.goto(`${WEB_URL}/workspace`);
      await sPage.locator('input[name="email"]').fill(specialistEmail);
      await sPage.locator('input[name="password"]').fill(specialistPassword);
      await sPage.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
      await sPage.locator('[data-testid="guardian.dashboard"]').waitFor();
      const sToggleAll = sPage.getByTestId('guardian.overview.toggle-all');
      if ((await sToggleAll.count()) > 0) {
        await sToggleAll.click();
      }

      assert.deepEqual(specAdminCalls, [], 'SPECIALIST must never issue /v1/admin/* requests');
      await sPage.getByRole('button', { name: 'Xem lịch sử review', exact: true }).first().click();
      const reviewDrawer = sPage.locator('[data-testid="guardian.review-detail"]');
      await reviewDrawer.waitFor();
      const reviewDrawerText = await reviewDrawer.innerText();
      assert.ok(
        reviewDrawerText.includes('Transcript tự động:') && !reviewDrawerText.includes('Transcript tự động: Không có'),
        'Adult specialist review drawer must display non-empty ASR transcript',
      );

      await sPage.getByRole('button', { name: 'Nghe lại bản ghi có kiểm soát', exact: true }).click();
      await sPage.getByText('Nhật ký truy cập âm thanh (1 lần', { exact: false }).waitFor();
      assert.equal(await sPage.locator('audio[aria-label="Bản ghi âm lượt luyện"]').count(), 1);

      const reviewedAttemptId = attMatch.data.attemptId;
      await sPage.getByLabel('Quyết định mới', { exact: false }).selectOption('TARGET_MATCHED');
      await sPage
        .getByLabel('Lý do (không nhập tên trẻ hoặc thông tin nhạy cảm)', { exact: false })
        .fill('Đã nghe qua luồng proxy bảo vệ, khớp từ mục tiêu V10.');
      await sPage.getByRole('button', { name: 'Lưu revision 1', exact: true }).click();
      await sPage.getByRole('button', { name: 'Xem lịch sử review', exact: true }).first().click();
      await sPage.getByText('Revision 1:', { exact: false }).waitFor();

      const specLoginToken = await apiJson<{ accessToken: string }>('/auth/login', {
        method: 'POST',
        body: { email: specialistEmail, password: specialistPassword },
      });
      // Advance revision on the browser-selected attempt (first card in history) to trigger 409 conflict
      const progHist = await apiJson<{ history: Array<{ attemptId: string }> }>(`/children/${childId}/progress`, {
        token: specLoginToken.data.accessToken,
      });
      const firstHistoryAttemptId = progHist.data.history[0]?.attemptId ?? reviewedAttemptId;
      const rev2Api = await apiJson(`/attempts/${firstHistoryAttemptId}/reviews/2`, {
        token: specLoginToken.data.accessToken,
        method: 'PUT',
        body: { decision: 'NEEDS_REVIEW', reason: 'Concurrent revision 2 via API.' },
      });
      assert.equal(rev2Api.status, 200);

      await sPage
        .getByLabel('Lý do (không nhập tên trẻ hoặc thông tin nhạy cảm)', { exact: false })
        .fill('Stale revision 2 from browser.');
      await sPage.getByRole('button', { name: 'Lưu revision 2', exact: true }).click();
      await sPage.getByRole('alert').filter({ hasText: 'Đã có revision khác' }).waitFor();
      await sPage.screenshot({ path: join(qaDir, 'e2e-04-specialist-review-390.png'), fullPage: true });
      await specCtx.close();

      scenarioResults.push({
        id: 'E2E-04',
        status: 'PASS',
        checks: [
          'adult-specialist-sees-asr-transcript-from-phowhisper-tiny-vi-short',
          'protected-audio-stream-playback-and-audit-trail',
          'immutable-review-revision-and-409-conflict-handling',
          'specialist-zero-admin-requests',
        ],
      });

      // =========================================================================
      // E2E-05: Admin Real 2FA Browser OTP Login, SVG <text> Rejection (SP-B03), CONTENT_EDITOR RBAC (SP-B11), & Auditor speechFunnel
      // =========================================================================
      const adminPassword = `V10AdminSafe!${runTag}`;
      const adminEmail = `v10-admin-${runTag}@example.test`;
      const adminUser = await db.user.create({
        data: {
          email: adminEmail,
          passwordHash: hashPassword(adminPassword),
          role: 'ADMIN',
          status: 'ACTIVE',
          emailVerifiedAt: new Date(),
          emailOtpEnabled: true,
        },
      });
      createdUserIds.push(adminUser.id);

      const auditorPassword = `V10AuditorSafe!${runTag}`;
      const auditorUser = await db.user.create({
        data: {
          email: `v10-auditor-${runTag}@example.test`,
          passwordHash: hashPassword(auditorPassword),
          role: 'AUDITOR',
          status: 'ACTIVE',
          emailVerifiedAt: new Date(),
          emailOtpEnabled: false,
        },
      });
      createdUserIds.push(auditorUser.id);

      const editorPassword = `V10EditorSafe!${runTag}`;
      const editorUser = await db.user.create({
        data: {
          email: `v10-editor-${runTag}@example.test`,
          passwordHash: hashPassword(editorPassword),
          role: 'CONTENT_EDITOR',
          status: 'ACTIVE',
          emailVerifiedAt: new Date(),
          emailOtpEnabled: false,
        },
      });
      createdUserIds.push(editorUser.id);

      const adminToken = issueAccessToken(adminUser.id, reqEnv('JWT_SECRET'), {
        role: 'ADMIN',
        tokenVersion: adminUser.tokenVersion,
      });
      const editorToken = issueAccessToken(editorUser.id, reqEnv('JWT_SECRET'), {
        role: 'CONTENT_EDITOR',
        tokenVersion: editorUser.tokenVersion,
      });

      // [SP-B11]: CONTENT_EDITOR receives 403 FORBIDDEN on CONTENT_APPROVE endpoints
      const editorForbiddenApprove = await apiJson(`/admin/content-review/items/${exValidPending.id}`, {
        token: editorToken,
        method: 'PUT',
        body: { decision: 'APPROVE', note: 'Editor attempt approve' },
      });
      assert.equal(editorForbiddenApprove.status, 403);

      // [SP-B03]: ADMIN approving SVG containing <text> fails closed with 400 INVALID_MEDIA_ASSET
      const rejectSvgTextRes = await apiJson<{ code: string }>(`/admin/content-review/items/${exInvalidSvgText.id}`, {
        token: adminToken,
        method: 'PUT',
        body: { decision: 'APPROVE', note: 'Attempt approve SVG with <text>' },
      });
      assert.equal(rejectSvgTextRes.status, 400);
      assert.equal(rejectSvgTextRes.data.code, 'INVALID_MEDIA_ASSET');

      // Fail-closed /model-cat.wav check + sample batch partial unlock (1 valid, 2 invalid skipped)
      const rejectSineRes = await apiJson<{ code: string }>(`/admin/content-review/items/${exInvalidSine.id}`, {
        token: adminToken,
        method: 'PUT',
        body: { decision: 'APPROVE', note: 'Attempt approve sine' },
      });
      assert.equal(rejectSineRes.status, 400);
      assert.equal(rejectSineRes.data.code, 'INVALID_MEDIA_ASSET');

      const batchGradeRes = await apiJson<{
        status: string;
        approvedItemsCount: number;
        skippedInvalidCount: number;
      }>(`/admin/content-review/sample-batches/${batchKey}`, {
        token: adminToken,
        method: 'PUT',
        body: { passCount: 3, failCount: 0, note: 'E2E V10 batch grade' },
      });
      assert.equal(batchGradeRes.status, 200);
      assert.equal(batchGradeRes.data.approvedItemsCount, 1);
      assert.equal(batchGradeRes.data.skippedInvalidCount, 2);

      // Reset exValidPending back to VALIDATED so ADMIN can approve it via browser 2FA UI!
      await db.exercise.update({
        where: { id: exValidPending.id },
        data: { status: 'DRAFT', approvalTier: 'VALIDATED', approved: false, enabled: false },
      });

      const opsRes = await apiJson('/admin/ops-metrics', { token: adminToken });
      assert.equal(opsRes.status, 200);
      const parsedOps = OpsMetricsResponse.parse(opsRes.data);
      assert.ok((parsedOps.speechFunnel?.targetMatchedLast24h ?? 0) >= 1);
      assert.ok((parsedOps.speechFunnel?.needsReviewLast24h ?? 0) >= 1);

      // CONTENT_EDITOR browser check: sees Content Studio, approve button is disabled ([SP-B11])
      const editorCtx = await browser.newContext({
        viewport: { width: 1320, height: 1000 },
        locale: 'vi-VN',
        reducedMotion: 'reduce',
      });
      const edPage = await editorCtx.newPage();
      await edPage.goto(`${WEB_URL}/workspace/admin`);
      await edPage.locator('input[name="email"]').fill(editorUser.email);
      await edPage.locator('input[name="password"]').fill(editorPassword);
      await edPage.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
      await edPage.locator('[data-testid="admin.console.root"]').waitFor();
      if ((await edPage.getByTestId('admin.overview.toggle-all').count()) > 0) {
        await edPage.getByTestId('admin.overview.toggle-all').click();
      }
      await edPage.locator('[data-testid="admin.content-review.section"]').waitFor();
      await edPage.locator('[data-testid="studio.filter.search"]').fill(runTag);
      await edPage.locator('[data-testid="studio.filter.apply"]').click();
      const edApproveBtn = edPage.locator(`[data-testid="studio.item.approve.${exValidPending.id}"]`);
      await edApproveBtn.waitFor();
      assert.equal(await edApproveBtn.isDisabled(), true, 'CONTENT_EDITOR approve button must be disabled in UI');
      await editorCtx.close();

      // ADMIN browser check: real 2FA OTP login via loopback SMTP sink -> approves exValidPending & preserves search filter
      const adminCtx = await browser.newContext({
        viewport: { width: 1320, height: 1000 },
        locale: 'vi-VN',
        reducedMotion: 'reduce',
      });
      const adPage = await adminCtx.newPage();
      await adPage.goto(`${WEB_URL}/workspace/admin`);
      await adPage.locator('input[name="email"]').fill(adminEmail);
      await adPage.locator('input[name="password"]').fill(adminPassword);
      await adPage.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
      await adPage.getByTestId('auth.otp.container').waitFor();

      const adminOtpCode = await smtpSink.waitForOtpForRecipient(adminEmail);
      await adPage.getByTestId('auth.otp.box.0').fill(adminOtpCode);
      await adPage.locator('[data-testid="admin.console.root"]').waitFor();
      if ((await adPage.getByTestId('admin.overview.toggle-all').count()) > 0) {
        await adPage.getByTestId('admin.overview.toggle-all').click();
      }
      await adPage.locator('[data-testid="admin.content-review.section"]').waitFor();

      const adSearch = adPage.locator('[data-testid="studio.filter.search"]');
      await adSearch.fill(runTag);
      await adPage.locator('[data-testid="studio.filter.apply"]').click();
      const adValidApproveBtn = adPage.locator(`[data-testid="studio.item.approve.${exValidPending.id}"]`);
      await adValidApproveBtn.waitFor();
      assert.equal(await adValidApproveBtn.isDisabled(), false, 'ADMIN must have enabled approve button on valid item');
      assert.equal(await adPage.locator(`[data-testid="studio.item.approve.${exInvalidSine.id}"]`).isDisabled(), true);

      const approveRespWait = adPage.waitForResponse(
        r => r.url().includes(`/admin/content-review/items/${exValidPending.id}`) && r.request().method() === 'PUT',
      );
      await adValidApproveBtn.click();
      assert.equal((await approveRespWait).status(), 200);
      await adPage.waitForTimeout(400);
      assert.equal(await adSearch.inputValue(), runTag, 'Active search filter must remain preserved after ADMIN approves item');
      await adPage.screenshot({ path: join(qaDir, 'e2e-05-admin-2fa-studio-1320.png'), fullPage: true });
      await adminCtx.close();

      // AUDITOR browser check: sees ops-metrics + speechFunnel + email-logs (with SENT 2FA log!) + audit-events, zero Content Studio
      const auditorCtx = await browser.newContext({
        viewport: { width: 1320, height: 1000 },
        locale: 'vi-VN',
        reducedMotion: 'reduce',
      });
      const auPage = await auditorCtx.newPage();
      await auPage.goto(`${WEB_URL}/workspace`);
      await auPage.locator('input[name="email"]').fill(auditorUser.email);
      await auPage.locator('input[name="password"]').fill(auditorPassword);
      await auPage.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
      await auPage.getByText('Kiểm toán viên độc lập', { exact: true }).first().waitFor();
      if ((await auPage.getByTestId('admin.overview.toggle-all').count()) > 0) {
        await auPage.getByTestId('admin.overview.toggle-all').click();
      }
      assert.equal(await auPage.locator('[data-testid="admin.content-review.section"]').count(), 0);
      await auPage.locator('[data-testid="admin.ops-metrics.section"]').waitFor();
      await auPage.locator('[data-testid="admin.speech-funnel"]').waitFor();
      await auPage.locator('[data-testid="admin.email-logs.section"]').waitFor();
      await auPage.screenshot({ path: join(qaDir, 'e2e-05-auditor-speech-funnel-1320.png'), fullPage: true });
      await auditorCtx.close();

      scenarioResults.push({
        id: 'E2E-05',
        status: 'PASS',
        checks: [
          'admin-real-2fa-otp-browser-login-via-loopback-smtp',
          'SP-B03-svg-with-text-element-rejected-400-invalid-media-asset',
          'SP-B11-content-editor-cannot-approve-api-403-and-ui-disabled',
          'admin-approves-valid-item-and-preserves-active-filter',
          'auditor-sees-speech-funnel-and-email-logs-without-content-studio',
        ],
      });
    } finally {
      activeBrowser = null;
      await browser.close().catch(() => undefined);
    }

    // 5. Clean up all synthetic E2E database rows created in this run before writing report
    console.log('[5/7] Cleaning up synthetic E2E rows...');
    for (const { childId, token } of createdChildIds) {
      await apiJson(`/children/${childId}`, { token, method: 'DELETE' }).catch(() => undefined);
    }
    if (db) {
      await cleanupSyntheticV10Records(db);
    }

    // 6. Write new E2E evidence JSON (never overwriting old files)
    if (existsSync(evidencePath)) {
      throw new Error('EVIDENCE_FILE_ALREADY_EXISTS_REFUSING_OVERWRITE');
    }
    console.log(`[6/7] Writing new evidence file ${evidencePath}...`);
    await writeFile(
      evidencePath,
      JSON.stringify(
        {
          evidenceType: 'real-model-smoke-and-browser-e2e',
          evidenceCategories: [
            `real-model smoke (adult CC0-1.0 human Vietnamese WAV "mặt trời" -> S3Proxy -> BullMQ -> Silero VAD + fine-tuned ${EXPECTED_FINE_TUNED_MODEL} CTranslate2 int8 [${EXPECTED_FINE_TUNED_REVISION}] -> TARGET_MATCHED)`,
            'browser-e2e-playwright-chromium',
          ],
          notClaimedAs: [
            'physical microphone device test',
            'Android/iOS physical device test',
            'child-data benchmark or Vietnamese child ASR accuracy',
          ],
          title: 'SpeakUp Kids — V10 Full-Stack End-to-End Verification (Fine-Tuned PhoWhisper-tiny-vi-short + 101 Curated CC0 Exercises + Subject Vector SVGs)',
          startedAt,
          finishedAt: new Date().toISOString(),
          status: 'PASS',
          curatedCatalogCount: seededCuratedCount,
          scannedWebStaticFilesForSecrets: scannedWebStaticFiles,
          runtimeStack: {
            postgres: 'PostgreSQL 17.11 portable (127.0.0.1:55432)',
            redis: 'Redis 7.4.11 portable (127.0.0.1:56379)',
            s3: 'S3Proxy 4.1.1 filesystem (127.0.0.1:4569)',
            smtp: `Loopback ESMTP sink (127.0.0.1:${smtpSink.port})`,
            speech: `Python FastAPI + Silero VAD + ${EXPECTED_FINE_TUNED_MODEL} CTranslate2 int8 CPU (127.0.0.1:8001, rev ${EXPECTED_FINE_TUNED_REVISION})`,
            api: 'NestJS 11 + BullMQ dispatcher + allowlisted public media surface (127.0.0.1:4000)',
            worker: 'BullMQ speech.evaluate.v1 worker (concurrency 1)',
            web: `Next.js 16.4.2 production server (127.0.0.1:${WEB_PORT})`,
            browser: 'Real Chromium headless via playwright-core (1320x1000 & 390x844)',
          },
          speechModelProvenance,
          legacyDryRunSummary,
          scenarios: scenarioResults,
          screenshotsDir: '.cache/qa/v10-e2e',
        },
        null,
        2,
      ),
    );
    console.log('V10 E2E VERIFICATION PASSED ALL SCENARIOS.');
  }
} finally {
  await shutdownAll();
}
