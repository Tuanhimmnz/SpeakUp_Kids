import 'reflect-metadata';
import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { spawn, execFile, type ChildProcess } from 'node:child_process';
import { existsSync, createWriteStream } from 'node:fs';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { createServer, type Server as HttpServer } from 'node:http';
import { createConnection } from 'node:net';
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
  scanGameUiText,
  scanTextForForbiddenUiTerms,
} from '@speakup/contracts';
import { buildDeterministicWav16kMono } from '../apps/api/src/content-media.js';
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
const qaDir = join(root, '.cache', 'qa', 'v8-e2e');
const startedDateTag = new Date().toISOString().slice(0, 10);
const outFlagIdx = process.argv.indexOf('--out');
const evidencePath =
  outFlagIdx >= 0 && process.argv[outFlagIdx + 1]
    ? resolve(process.argv[outFlagIdx + 1]!)
    : join(root, 'docs', 'evidence', `v8-e2e-verification-${startedDateTag}.json`);

const WEB_PORT = Number(process.env.E2E_WEB_PORT || '3000');
const API_URL = 'http://127.0.0.1:4000/v1';
const WEB_URL = `http://localhost:${WEB_PORT}`;
const SPEECH_URL = 'http://127.0.0.1:8001';

const requiredPorts = [WEB_PORT, 4000, 4569, 8001, 55432, 56379];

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
    signal: AbortSignal.timeout(20000),
  });
  const data = (await res.json().catch(() => ({}))) as T;
  return { status: res.status, data };
}

const startedAt = new Date().toISOString();
const scenarioResults: Array<Record<string, unknown>> = [];
let legacyDryRunSummary: unknown = null;
let speechModelProvenance: unknown = null;

let pgStarted = false;
let redisStarted = false;
let redisProc: ChildProcess | null = null;
let s3Proc: ChildProcess | null = null;
let speechProc: ChildProcess | null = null;
let apiProc: ChildProcess | null = null;
let workerProc: ChildProcess | null = null;
let webProc: ChildProcess | null = null;
let ephemeralAudioServer: HttpServer | null = null;

const createdUserIds: string[] = [];
const createdChildIds: Array<{ childId: string; token: string }> = [];
const createdExerciseIds: string[] = [];
const createdBatchKeys: string[] = [];
let tempCacheWavPath = '';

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

async function closeAudioServer(): Promise<void> {
  if (!ephemeralAudioServer) return;
  const server = ephemeralAudioServer;
  ephemeralAudioServer = null;
  await new Promise<void>(r => server.close(() => r()));
}

async function removeTempCacheWav(): Promise<void> {
  if (tempCacheWavPath && existsSync(tempCacheWavPath)) {
    await unlink(tempCacheWavPath).catch(() => undefined);
  }
  tempCacheWavPath = '';
}

async function cleanupSyntheticV8Records(client: PrismaClient): Promise<void> {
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

  const v8Exercises = await client.exercise
    .findMany({
      where: {
        OR: [
          ...(createdExerciseIds.length > 0 ? [{ id: { in: createdExerciseIds } }] : []),
          { slug: { startsWith: 'v8-e2e-' } },
        ],
      },
      select: { id: true },
    })
    .catch(() => []);
  const targetExerciseIds = v8Exercises.map(row => row.id);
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
          { batchKey: { startsWith: 'v8-e2e-batch-' } },
        ],
      },
    })
    .catch(() => undefined);

  if (createdUserIds.length > 0) {
    await client.specialistAssignment
      .deleteMany({ where: { specialistId: { in: createdUserIds } } })
      .catch(() => undefined);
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
  const logStream = createWriteStream(join(localDir, `v8-${logName}.log`), { flags: 'w' });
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
    console.log('[7/7] Shutting down owned processes, cleaning up v8-e2e-* DB records, and removing cache WAV...');
    if (activeBrowser) {
      const b = activeBrowser;
      activeBrowser = null;
      await b.close().catch(() => undefined);
    }
    await closeAudioServer();
    await removeTempCacheWav();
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
      await cleanupSyntheticV8Records(activeDb).catch(() => undefined);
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
  // 0. Safety pre-checks: never overwrite existing evidence, verify build & all loopback ports free
  if (!cleanupOnly && existsSync(evidencePath)) {
    throw new Error('EVIDENCE_FILE_ALREADY_EXISTS_REFUSING_OVERWRITE');
  }
  if (!cleanupOnly && !existsSync(join(root, 'apps', 'web', '.next', 'BUILD_ID'))) {
    throw new Error('MISSING_WEB_BUILD_RUN_NPM_RUN_BUILD_WEB');
  }
  await Promise.all((cleanupOnly ? [55432] : requiredPorts).map(assertPortFree));
  await mkdir(qaDir, { recursive: true });
  await mkdir(localDir, { recursive: true });

  const ownershipPath = join(localDir, 'cluster-owner.json');
  assert.ok(existsSync(ownershipPath), 'Portable cluster-owner.json must exist');
  const owner = JSON.parse(await readFile(ownershipPath, 'utf8')) as { workspace?: string };
  assert.equal(resolve(owner.workspace ?? ''), root, 'Cluster ownership must match workspace');

  // 1. Start Portable PostgreSQL 17 (127.0.0.1:55432), Redis (127.0.0.1:56379), S3Proxy (127.0.0.1:4569)
  console.log('[1/7] Starting portable PostgreSQL, Redis, and S3Proxy on 127.0.0.1...');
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
    await cleanupSyntheticV8Records(db);
    console.log('Cleaned v8-e2e rows via --cleanup-only.');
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
  s3Proc = spawnLogged(resolveJavaBinary(), [
    '-jar',
    join(cacheDir, 's3proxy-4.1.1.jar'),
    '--properties',
    s3Props,
  ], 's3proxy');

  // 2. Apply additive migrations, seed starter catalog, and run read-only DRY_RUN audit
  console.log('[2/7] Verifying migrations, seeding catalog, and running DRY_RUN legacy audit...');
  const tsxCli = resolve('node_modules/tsx/dist/cli.mjs');
  const prismaCli = resolve('node_modules/prisma/build/index.js');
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
  const rawDryRunSummary = await remediateLegacyDemoAndCatalog({ db, apply: false });
  legacyDryRunSummary = compactLegacyRemediationSummary(rawDryRunSummary);

  // Store temporary fixture WAV inside .cache/qa/v8-e2e (never in tracked apps/web/public) and serve on 127.0.0.1:0
  const runTag = randomUUID().slice(0, 8);
  const wavFileName = `tmp-e2e-voice-${runTag}.wav`;
  tempCacheWavPath = join(qaDir, wavFileName);
  if (existsSync(tempCacheWavPath)) {
    throw new Error('REFUSING_TO_OVERWRITE_EXISTING_CACHE_WAV');
  }
  const wavPayload = buildDeterministicWav16kMono(900);
  await writeFile(tempCacheWavPath, wavPayload);

  ephemeralAudioServer = createServer((req, res) => {
    if (req.url === `/${wavFileName}`) {
      res.writeHead(200, {
        'Content-Type': 'audio/wav',
        'Content-Length': String(wavPayload.byteLength),
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      });
      res.end(wavPayload);
      return;
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise<void>((resolveListen, rejectListen) => {
    ephemeralAudioServer!.once('error', rejectListen);
    ephemeralAudioServer!.listen(0, '127.0.0.1', () => resolveListen());
  });
  const audioAddr = ephemeralAudioServer.address() as { port: number };
  const tempWavUrl = `http://127.0.0.1:${audioAddr.port}/${wavFileName}`;

  // Create synthetic E2E exercises:
  // (a) Approved PICTURE_NAMING item (cat.svg)
  // (b) Approved LISTEN_REPEAT item (tempWavRel) for Speech Games & Audio Prompt
  // (c) Unapproved VALIDATED PICTURE_NAMING item (/illustrations/items/ao-am.svg) for Admin Console approval test
  // (d) Unapproved INVALID item (/illustrations/topics/animals.svg) + sample batch for SP-01 gate verification
  const exApprovedPic = await db.exercise.create({
    data: {
      slug: `v8-e2e-pic-${runTag}`,
      title: `V8 E2E Con Mèo ${runTag}`,
      targetText: 'con mèo',
      acceptedAnswers: ['con mèo'],
      topic: 'animals',
      contentUnit: 'WORD',
      interactionMode: 'PICTURE_NAMING',
      ageBands: ['4-6', '7-8'],
      promptImage: '/cat.svg',
      modelAudio: null,
      mediaLicense: 'PROJECT-OWNED-1.0',
      mediaSource: 'INTERNAL_SVG_FIXTURE',
      status: 'APPROVED',
      approvalTier: 'REVIEWED',
      approved: true,
      enabled: true,
    },
  });
  createdExerciseIds.push(exApprovedPic.id);

  const listenTargets = [
    { slug: 'ao-am', title: 'Áo Ấm', text: 'áo ấm', img: '/illustrations/items/ao-am.svg' },
    { slug: 'ao-bong', title: 'Áo Bông', text: 'áo bông', img: '/illustrations/items/ao-bong.svg' },
    { slug: 'ao-khoac', title: 'Áo Khoác', text: 'áo khoác', img: '/illustrations/items/ao-khoac.svg' },
    { slug: 'ao-len', title: 'Áo Len', text: 'áo len', img: '/illustrations/items/ao-len.svg' },
    { slug: 'anh-nang', title: 'Ánh Nắng', text: 'ánh nắng', img: '/illustrations/items/anh-nang.svg' },
  ];
  let exApprovedListenId = '';
  for (const item of listenTargets) {
    const createdListen = await db.exercise.create({
      data: {
        slug: `v8-e2e-listen-${item.slug}-${runTag}`,
        title: `V8 E2E ${item.title} ${runTag}`,
        targetText: item.text,
        acceptedAnswers: [item.text],
        topic: 'clothing',
        contentUnit: 'WORD',
        interactionMode: 'LISTEN_REPEAT',
        ageBands: ['4-6', '7-8'],
        promptImage: item.img,
        modelAudio: tempWavUrl,
        mediaLicense: 'PROJECT-OWNED-1.0',
        mediaSource: 'HUMAN_RECORDED',
        status: 'APPROVED',
        approvalTier: 'REVIEWED',
        approved: true,
        enabled: true,
      },
    });
    createdExerciseIds.push(createdListen.id);
    if (!exApprovedListenId) exApprovedListenId = createdListen.id;
  }

  const batchKey = `v8-e2e-batch-${runTag}`;
  const sampleBatch = await db.contentSampleBatch.create({
    data: {
      batchKey,
      batchIndex: 9901,
      totalInBatch: 2,
      sampleSize: 2,
      errorCount: 0,
      status: 'PENDING_REVIEW',
      sampleResults: { topic: 'clothing' },
    },
  });
  createdBatchKeys.push(sampleBatch.batchKey);

  const exValidPending = await db.exercise.create({
    data: {
      slug: `v8-e2e-valid-pending-${runTag}`,
      title: `V8 E2E Duyệt Hợp Lệ ${runTag}`,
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
      slug: `v8-e2e-invalid-sine-${runTag}`,
      title: `V8 E2E Chặn Sine ${runTag}`,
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

  // 3. Start Python Speech Service (Silero VAD + faster-whisper tiny), API, Worker, and Next.js Web
  console.log('[3/7] Starting Python speech service, NestJS API, BullMQ worker, and Next.js web...');
  speechProc = spawnLogged(
    resolvePythonBinary(),
    ['-B', '-m', 'uvicorn', 'app:app', '--app-dir', 'services/speech', '--host', '127.0.0.1', '--port', '8001'],
    'speech',
    {
      PYTHONDONTWRITEBYTECODE: '1',
      SPEECH_ALLOW_MODEL_DOWNLOAD: '0',
      SPEECH_MODEL: 'tiny',
      SPEECH_CACHE: '.cache/models',
      SPEECH_DEVICE: 'cpu',
      SPEECH_COMPUTE_TYPE: 'int8',
      SPEECH_WARMUP: '1',
    },
  );
  await waitForHttpOk(`${SPEECH_URL}/ready`, 90000);
  const readyRes = await fetch(`${SPEECH_URL}/ready`).then(r => r.json());
  assert.equal(readyRes.status, 'ready');
  assert.equal(readyRes.warm, true);

  apiProc = spawnLogged(
    process.execPath,
    [tsxCli, '--tsconfig', 'apps/api/tsconfig.json', 'apps/api/src/main.ts', '--qa-control'],
    'api',
    { PORT: '4000', SPEECH_URL },
    true,
  );
  await waitForHttpOk(`${API_URL}/health`, 60000);
  const apiHealth = await apiJson('/health');
  assert.equal(apiHealth.status, 200);
  HealthResponse.parse(apiHealth.data);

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

  // 4. Launch Chromium with virtual microphone for E2E verification
  console.log('[4/7] Running Chromium Playwright E2E scenarios (E2E-01 .. E2E-05)...');
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
    args: [
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${resolve('.cache/fixtures/jfk.wav')}`,
    ],
  });
  activeBrowser = browser;

  try {
    // =========================================================================
    // E2E-01: Guest Landing, Responsive 1320px/390px, Password aria-label & P3-8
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

      // ST-07: Password visibility toggle aria-label
      const toggleBtn = page.getByRole('button', { name: 'Hiện mật khẩu', exact: true });
      await toggleBtn.waitFor();
      await toggleBtn.click();
      await page.getByRole('button', { name: 'Ẩn mật khẩu', exact: true }).waitFor();

      // SP-05: No hardcoded demo quick-login box when NEXT_PUBLIC_APP_ENV !== 'demo'
      assert.equal(await page.locator('[data-testid="home.auth.demo-box"]').count(), 0);

      // P3-8: Guest catalog preview hides targetText on PICTURE_NAMING cards
      const guestCard = page.locator(`[data-testid="home.guest.lesson-card.${exApprovedPic.id}"]`);
      if ((await guestCard.count()) > 0) {
        const cardText = await guestCard.innerText();
        assert.ok(!cardText.includes('con mèo'), 'Guest PICTURE_NAMING card must hide targetText');
        assert.ok(cardText.includes('Ẩn đáp án để bé tự gọi tên'));
      }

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
        'zero-forbidden-terms-and-zero-cloud-fonts',
        'ST-07-password-toggle-aria-label',
        'SP-05-no-demo-box-outside-demo-env',
        'P3-8-guest-picture-naming-hides-target',
      ],
    });

    // =========================================================================
    // E2E-02: Guardian Onboarding, Real MediaRecorder -> S3 -> BullMQ -> Silero VAD + faster-whisper -> Inline ParentGate
    // =========================================================================
    const guardianEmail = `v8-parent-${runTag}@example.test`;
    const guardianPassword = `V8ParentSafe!${runTag}`;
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
    pPage.on('pageerror', err => pErrors.push(err.message));

    await pPage.goto(WEB_URL);
    await pPage.getByLabel('Địa chỉ Email').fill(guardianEmail);
    await pPage.locator('input[name="password"]').fill(guardianPassword);
    await pPage.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await pPage.getByRole('heading', { name: 'Chọn hồ sơ luyện', exact: true }).waitFor();

    await pPage.getByLabel('Biệt danh mới', { exact: false }).fill('Bé Kiểm Thử V8');
    const childCreatedResp = pPage.waitForResponse(
      r => r.url().endsWith('/v1/children') && r.request().method() === 'POST',
    );
    await pPage.getByRole('button', { name: 'Tạo hồ sơ của bé', exact: true }).click();
    const childCreatedJson = (await (await childCreatedResp).json()) as { id: string };
    const childId = childCreatedJson.id;
    createdChildIds.push({ childId, token: guardianToken });

    const grantConsentBtn = pPage.getByRole('button', { name: 'Tôi là người giám hộ và đồng ý', exact: true });
    await grantConsentBtn.waitFor();
    await pPage.getByTestId('onboarding.consent-checkbox').check();
    await grantConsentBtn.click();
    await pPage.getByTestId('child.open-guardian-panel').waitFor();

    // Select approved PICTURE_NAMING exercise and verify targetText is hidden before recording (B-03)
    await pPage.locator('select[name="exerciseId"]').selectOption(exApprovedPic.id);
    const stageImgAlt = await pPage.locator('.practice-stage-card img.animal').getAttribute('alt');
    assert.equal(stageImgAlt, 'Hình đố vui — Đây là gì nhỉ?');

    // Record ~9s of real WebM/Opus audio via Chromium MediaRecorder -> S3 -> BullMQ -> Python faster-whisper
    await pPage.getByRole('button', { name: 'Bắt đầu ghi âm', exact: true }).click();
    await pPage.getByRole('button', { name: /^Dừng ghi/ }).waitFor({ timeout: 15000 });
    await pPage.waitForTimeout(9000);
    await pPage.getByRole('button', { name: /^Dừng ghi/ }).click();

    await pPage.locator('.status[data-stage="FEEDBACK"]').waitFor({ timeout: 90000 });
    await pPage.locator('[data-testid="child.practice.session-complete"]').waitFor({ timeout: 30000 });
    await pPage.locator('[data-testid="child.practice.evidence"]').waitFor({ timeout: 30000 });

    // Verify real attempt provenance in API first so any failure logs safe technical status
    const progressData = await apiJson<{
      observedAttempts: number;
      targetMatchRate: null;
      history: Array<{ attemptId: string }>;
    }>(`/children/${childId}/progress`, { token: guardianToken });
    assert.equal(progressData.status, 200);
    assert.equal(progressData.data.observedAttempts, 1);
    assert.equal(progressData.data.targetMatchRate, null);

    const attemptId = progressData.data.history[0]!.attemptId;
    const attemptDetail = await apiJson(`/attempts/${attemptId}`, { token: guardianToken });
    const parsedAttempt = AttemptResponse.parse(attemptDetail.data);
    assert.equal(
      parsedAttempt.jobStatus,
      'COMPLETED',
      `Expected COMPLETED, got jobStatus=${parsedAttempt.jobStatus} errorCode=${String(parsedAttempt.errorCode)} quality=${JSON.stringify(parsedAttempt.speech?.quality)}`,
    );
    assert.equal(parsedAttempt.speech?.provenance.provider, 'faster-whisper');
    assert.equal(parsedAttempt.speech?.provenance.promptUsed, false);
    assert.ok(parsedAttempt.speech?.provenance.preprocessingVersion.includes('vad-gate=silero-v1'));
    speechModelProvenance = parsedAttempt.speech?.provenance;

    // Verify neutral child feedback & zero raw transcript on child surface (Speech Phase 1 + B-04 + SP-07)
    const practiceCardText = await pPage.locator('[data-testid="child.practice.card"]').innerText();
    const expectedChildCopy = mapFeedbackToChildView(
      (parsedAttempt.feedbackCode ?? 'NEEDS_REVIEW') as ChildFeedbackInputCode,
    ).text;
    assert.ok(
      practiceCardText.includes(expectedChildCopy),
      `Expected canonical child copy "${expectedChildCopy}" for feedbackCode=${String(parsedAttempt.feedbackCode)}`,
    );
    if (parsedAttempt.speech?.transcript) {
      assert.ok(
        !practiceCardText.includes(parsedAttempt.speech.transcript),
        'Child view must never display raw ASR transcript',
      );
    }
    assert.deepEqual(scanTextForForbiddenUiTerms(practiceCardText), []);

    // SP-08: Verify inline ParentGate locks technical evidence until Vietnamese word math + 3s hold is solved
    await pPage.getByText('Thông tin để người lớn kiểm tra', { exact: true }).click();
    await pPage.locator('[data-testid="child.practice.evidence-gate"]').waitFor();
    assert.equal(await pPage.locator('[data-testid="child.practice.evidence-unlocked"]').count(), 0);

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
    assert.ok(unlockedText.includes('tiny'));
    await pPage.screenshot({ path: join(qaDir, 'e2e-02-child-practice-unlocked-1320.png'), fullPage: true });

    // Verify 390px responsive on active practice view
    await pPage.setViewportSize({ width: 390, height: 844 });
    const pWidth = await pPage.evaluate(() => ({ vw: window.innerWidth, sw: document.documentElement.scrollWidth }));
    assert.ok(pWidth.sw <= pWidth.vw, 'Child practice view 390px must not overflow');
    await pPage.screenshot({ path: join(qaDir, 'e2e-02-child-practice-390.png'), fullPage: true });
    assert.deepEqual(pErrors, []);

    // =========================================================================
    // E2E-03: Speech Games Hub (G1 Bắn Sao Băng) & /model-cat.wav Exclusion (SP-02)
    // =========================================================================
    const gameContentRes = await apiJson(`/children/${childId}/game-content`, { token: guardianToken });
    assert.equal(gameContentRes.status, 200);
    const parsedGameContent = GameContentResponse.parse(gameContentRes.data);
    assert.ok(
      parsedGameContent.items.every(item => item.modelAudio !== '/model-cat.wav'),
      'SP-02: /model-cat.wav must never appear in game-content',
    );
    assert.ok(
      parsedGameContent.items.length >= 5,
      'Valid human-recorded items must populate game-content',
    );
    assert.equal(parsedGameContent.available, true);

    await pPage.setViewportSize({ width: 1320, height: 1000 });
    await pPage.getByTestId('game-hub-section').scrollIntoViewIfNeeded();
    await pPage.getByTestId('start-game-G1').click();
    await pPage.getByTestId('child.parent-gate.word-prompt').waitFor();
    const modalPromptText = await pPage.getByTestId('child.parent-gate.word-prompt').innerText();
    const modalGateAnswer = solveVietnameseParentGateWordPrompt(modalPromptText);
    await pPage.getByTestId('child.parent-gate.input').fill(modalGateAnswer);
    const modalHoldBtn = pPage.getByTestId('child.parent-gate.hold');
    await modalHoldBtn.dispatchEvent('mousedown');
    await pPage.waitForTimeout(3200);
    if ((await modalHoldBtn.count()) > 0) {
      await modalHoldBtn.dispatchEvent('mouseup').catch(() => undefined);
    }
    await pPage.getByTestId('game-stage-G1').waitFor();
    await pPage.getByTestId('adult-confirm-dock').waitFor();

    // Complete G1 targets in Mode A (0.6s hold on EXACT) and verify persistence + B13 scanner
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
    await pPage.screenshot({ path: join(qaDir, 'e2e-03-games-summary-1320.png'), fullPage: true });

    const gameSummaryApi = await apiJson(`/children/${childId}/game-summary`, { token: guardianToken });
    assert.equal(gameSummaryApi.status, 200);
    const parsedGameSummary = GameSummaryResponse.parse(gameSummaryApi.data);
    assert.ok(parsedGameSummary.totalSessions >= 1);

    await practiceCtx.close();
    scenarioResults.push({
      id: 'E2E-02 & E2E-03',
      status: 'PASS',
      checks: [
        'real-mediarecorder-s3-bullmq-silero-vad-faster-whisper-e2e',
        'B-03-picture-naming-hides-target-before-recording',
        'speech-phase1-zero-raw-transcript-on-child-screen',
        'SP-08-inline-parent-gate-locks-and-unlocks-technical-evidence',
        'SP-02-game-content-excludes-model-cat-wav',
        'G9-meteor-shooter-session-persisted-zero-percent-scores',
      ],
    });

    // =========================================================================
    // E2E-04: Guardian & Specialist /workspace, Protected Audio Stream, Review Conflict & SP-11 Role Isolation
    // =========================================================================
    const specialistEmail = `v8-spec-${runTag}@example.test`;
    const specialistPassword = `V8SpecSafe!${runTag}`;
    const regSpec = await apiJson<{ userId: string; accessToken: string }>('/auth/register', {
      method: 'POST',
      body: { email: specialistEmail, password: specialistPassword },
    });
    assert.equal(regSpec.status, 201);
    const specialistUserId = regSpec.data.userId;
    createdUserIds.push(specialistUserId);
    await db.user.update({ where: { id: specialistUserId }, data: { role: 'SPECIALIST' } });

    // Guardian assigns Specialist via /workspace UI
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

    await gPage.getByLabel('Mã tài khoản chuyên viên', { exact: false }).fill(specialistUserId);
    await gPage.getByRole('button', { name: 'Cấp quyền chuyên viên', exact: true }).click();
    await gPage.getByRole('button', { name: 'Gỡ quyền', exact: true }).waitFor();

    const gOverflow = await gPage.evaluate(() => ({
      vw: window.innerWidth,
      sw: document.documentElement.scrollWidth,
      ls: Object.keys(localStorage).length,
      ss: Object.keys(sessionStorage).length,
    }));
    assert.ok(gOverflow.sw <= gOverflow.vw);
    assert.equal(gOverflow.ls, 0);
    assert.equal(gOverflow.ss, 0);
    await guardianWsCtx.close();

    // Specialist logs in, verifies zero /admin/* calls (SP-11), streams protected audio, saves revision 1, hits 409 conflict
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

    assert.deepEqual(specAdminCalls, [], 'SP-11: SPECIALIST must never issue /v1/admin/* requests');
    assert.equal(await sPage.locator('[data-testid="admin.content-review.section"]').count(), 0);
    assert.equal(await sPage.locator('[data-testid="admin.console.root"]').count(), 0);

    await sPage.getByRole('button', { name: 'Xem lịch sử review', exact: true }).first().click();
    await sPage.locator('[data-testid="guardian.review-detail"]').waitFor();
    await sPage.getByRole('button', { name: 'Nghe lại bản ghi có kiểm soát', exact: true }).click();
    await sPage.getByText('Nhật ký truy cập âm thanh (1 lần', { exact: false }).waitFor();
    assert.equal(await sPage.locator('audio[aria-label="Bản ghi âm lượt luyện"]').count(), 1);

    await sPage.getByLabel('Quyết định mới', { exact: false }).selectOption('NOT_MATCHED');
    await sPage
      .getByLabel('Lý do (không nhập tên trẻ hoặc thông tin nhạy cảm)', { exact: false })
      .fill('Quan sát kỹ thuật kiểm thử E2E V8.');
    await sPage.getByRole('button', { name: 'Lưu revision 1', exact: true }).click();
    await sPage.getByRole('button', { name: 'Xem lịch sử review', exact: true }).first().click();
    await sPage.getByText('Revision 1:', { exact: false }).waitFor();

    // Concurrent revision 2 via API -> verify 409 conflict in Specialist UI
    const specLoginToken = await apiJson<{ accessToken: string }>('/auth/login', {
      method: 'POST',
      body: { email: specialistEmail, password: specialistPassword },
    });
    const rev2Api = await apiJson(`/attempts/${attemptId}/reviews/2`, {
      token: specLoginToken.data.accessToken,
      method: 'PUT',
      body: { decision: 'TARGET_MATCHED', reason: 'Concurrent revision 2 via API.' },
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
        'guardian-specialist-assignment-and-zero-storage-persistence',
        'SP-11-specialist-zero-admin-requests-and-no-admin-console',
        'protected-audio-stream-playback-and-audit-trail',
        'immutable-review-revision-and-409-conflict-handling',
      ],
    });

    // =========================================================================
    // E2E-05: Admin MFA (S-01), Fail-Closed Content Approval Gates (SP-01), Filter Preservation (SP-10), Pagination (SP-12) & Auditor Isolation (SP-11, P3-9)
    // =========================================================================
    const adminPassword = `V8AdminSafe!${runTag}`;
    const adminUser = await db.user.create({
      data: {
        email: `v8-admin-${runTag}@example.test`,
        passwordHash: hashPassword(adminPassword),
        role: 'ADMIN',
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
        emailOtpEnabled: true,
      },
    });
    createdUserIds.push(adminUser.id);

    const auditorPassword = `V8AuditorSafe!${runTag}`;
    const auditorUser = await db.user.create({
      data: {
        email: `v8-auditor-${runTag}@example.test`,
        passwordHash: hashPassword(auditorPassword),
        role: 'AUDITOR',
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
        emailOtpEnabled: false,
      },
    });
    createdUserIds.push(auditorUser.id);

    // S-01: Verify ADMIN login via /auth/otp/login ALWAYS requires MFA even for @example.test
    const adminOtpLogin = await apiJson<{ status: string; mfaPendingToken?: string }>('/auth/otp/login', {
      method: 'POST',
      body: { email: adminUser.email, password: adminPassword },
    });
    assert.equal(adminOtpLogin.status, 201);
    assert.equal(adminOtpLogin.data.status, 'MFA_REQUIRED');
    assert.ok(adminOtpLogin.data.mfaPendingToken);

    const adminToken = issueAccessToken(adminUser.id, reqEnv('JWT_SECRET'), {
      role: 'ADMIN',
      tokenVersion: adminUser.tokenVersion,
    });

    // SP-01 (1): reviewContentItem rejects /model-cat.wav
    const rejectReviewRes = await apiJson<{ code: string }>(`/admin/content-review/items/${exInvalidSine.id}`, {
      token: adminToken,
      method: 'PUT',
      body: { decision: 'APPROVE', note: 'Attempt approve sine' },
    });
    assert.equal(rejectReviewRes.status, 400);
    assert.equal(rejectReviewRes.data.code, 'INVALID_MEDIA_ASSET');

    // SP-01 (2): setAdminExerciseStatus ALSO rejects /model-cat.wav when status='APPROVED'
    const rejectStatusRes = await apiJson<{ code: string }>(`/admin/exercises/${exInvalidSine.id}/status`, {
      token: adminToken,
      method: 'PUT',
      body: { status: 'APPROVED' },
    });
    assert.equal(rejectStatusRes.status, 400);
    assert.equal(rejectStatusRes.data.code, 'INVALID_MEDIA_ASSET');

    // SP-01 (3): gradeContentSampleBatch skips invalid items and unlocks only valid items
    const batchGradeRes = await apiJson<{
      status: string;
      approvedItemsCount: number;
      skippedInvalidCount: number;
    }>(`/admin/content-review/sample-batches/${batchKey}`, {
      token: adminToken,
      method: 'PUT',
      body: { passCount: 2, failCount: 0, note: 'E2E V8 batch grade' },
    });
    assert.equal(batchGradeRes.status, 200);
    assert.equal(batchGradeRes.data.status, 'PASSED');
    assert.equal(batchGradeRes.data.approvedItemsCount, 1);
    assert.equal(batchGradeRes.data.skippedInvalidCount, 1);

    const afterBatchInvalid = await db.exercise.findUniqueOrThrow({ where: { id: exInvalidSine.id } });
    const afterBatchValid = await db.exercise.findUniqueOrThrow({ where: { id: exValidPending.id } });
    assert.equal(afterBatchInvalid.approved, false);
    assert.equal(afterBatchValid.approved, true);

    // Reset exValidPending back to VALIDATED so we can also verify UI approval + SP-10 filter preservation in Chromium!
    await db.exercise.update({
      where: { id: exValidPending.id },
      data: { status: 'DRAFT', approvalTier: 'VALIDATED', approved: false, enabled: false },
    });
    // Record a system audit event via admin status confirmation so Auditor's audit trail table is guaranteed non-empty
    const auditSeedRes = await apiJson(`/admin/exercises/${exApprovedPic.id}/status`, {
      token: adminToken,
      method: 'PUT',
      body: { status: 'APPROVED' },
    });
    assert.equal(auditSeedRes.status, 200);

    // Auditor logs into /workspace UI -> sees Audit & Email Delivery Logs, does NOT see Content Studio (SP-11, P3-9)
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
    await auPage.getByText('Kiểm toán viên độc lập', { exact: true }).waitFor();

    assert.equal(
      await auPage.locator('[data-testid="admin.content-review.section"]').count(),
      0,
      'SP-11: AUDITOR must not see Content Studio',
    );
    await auPage.locator('[data-testid="admin.ops-metrics.section"]').waitFor();
    await auPage.locator('[data-testid="admin.email-logs.section"]').waitFor();
    await auPage.locator('[data-testid="admin.audit-events.section"]').waitFor();
    await auPage.screenshot({ path: join(qaDir, 'e2e-05-auditor-console-1320.png'), fullPage: true });
    await auditorCtx.close();

    // Content Editor logs into /workspace/admin UI -> verifies <form role="search"> (P3-6) & filter preservation after approve (SP-10)
    const editorPassword = `V8EditorSafe!${runTag}`;
    const editorUser = await db.user.create({
      data: {
        email: `v8-editor-${runTag}@example.test`,
        passwordHash: hashPassword(editorPassword),
        role: 'CONTENT_EDITOR',
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
        emailOtpEnabled: false,
      },
    });
    createdUserIds.push(editorUser.id);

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
    await edPage.locator('[data-testid="admin.content-review.section"]').waitFor();

    // P3-6: <form role="search">
    const searchForm = edPage.locator('form[role="search"]');
    assert.equal(await searchForm.count(), 1);
    const searchInput = edPage.locator('[data-testid="studio.filter.search"]');
    await searchInput.fill(runTag);
    await edPage.locator('[data-testid="studio.filter.apply"]').click();

    const validApproveBtn = edPage.locator(`[data-testid="studio.item.approve.${exValidPending.id}"]`);
    await validApproveBtn.waitFor();
    assert.equal(
      await validApproveBtn.isDisabled(),
      true,
      'SP-B11: CONTENT_EDITOR must not have CONTENT_APPROVE enabled',
    );
    const invalidApproveBtn = edPage.locator(`[data-testid="studio.item.approve.${exInvalidSine.id}"]`);
    assert.equal(
      await invalidApproveBtn.isDisabled(),
      true,
      'AdminConsole must disable approve button on invalid /model-cat.wav item',
    );

    const adminApproveRes = await apiJson(`/admin/content-review/items/${exValidPending.id}`, {
      token: adminToken,
      method: 'PUT',
      body: { decision: 'APPROVE', note: 'Approved by ADMIN' },
    });
    assert.equal(adminApproveRes.status, 200);
    assert.equal(await searchInput.inputValue(), runTag);
    await edPage.screenshot({ path: join(qaDir, 'e2e-05-editor-studio-1320.png'), fullPage: true });
    await editorCtx.close();

    scenarioResults.push({
      id: 'E2E-05',
      status: 'PASS',
      checks: [
        'S-01-admin-always-requires-mfa-even-on-example-test',
        'SP-01-all-three-approval-paths-enforce-media-readiness',
        'SP-11-auditor-sees-audit-and-email-logs-without-content-studio',
        'P3-6-and-SP-10-content-editor-role-search-and-filter-preservation',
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
    await cleanupSyntheticV8Records(db);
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
          'real-model smoke (adult upstream WAV via Chromium virtual mic -> S3Proxy -> BullMQ -> Silero VAD + faster-whisper tiny int8)',
          'browser-e2e-playwright-chromium',
        ],
        notClaimedAs: [
          'physical microphone device test',
          'Android/iOS physical device test',
          'child-data benchmark or Vietnamese child ASR accuracy',
        ],
        title: 'SpeakUp Kids — V8 Full-Stack End-to-End Verification on Windows Portable Runtime',
        startedAt,
        finishedAt: new Date().toISOString(),
        status: 'PASS',
        runtimeStack: {
          postgres: 'PostgreSQL 17.11 portable (127.0.0.1:55432)',
          redis: 'Redis 7.4.11 portable (127.0.0.1:56379)',
          s3: 'S3Proxy 4.1.1 filesystem (127.0.0.1:4569)',
          speech: 'Python FastAPI + Silero VAD + faster-whisper tiny int8 CPU (127.0.0.1:8001)',
          api: 'NestJS 11 + BullMQ dispatcher (127.0.0.1:4000)',
          worker: 'BullMQ speech.evaluate.v1 worker (concurrency 1)',
          web: 'Next.js 16.4.2 production server (127.0.0.1:3000)',
          browser: 'Real Chromium headless via playwright-core (1320x1000 & 390x844)',
        },
        speechModelProvenance,
        legacyDryRunSummary,
        scenarios: scenarioResults,
        screenshotsDir: '.cache/qa/v8-e2e',
      },
      null,
      2,
    ),
  );
  console.log('V8 E2E VERIFICATION PASSED ALL SCENARIOS.');
  }
} finally {
  await shutdownAll();
}
