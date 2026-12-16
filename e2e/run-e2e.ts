import 'dotenv/config';
import assert from 'node:assert/strict';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createConnection, createServer, type Server as NetServer, type Socket } from 'node:net';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { PrismaClient } from '@prisma/client';
import { chromium, type Browser, type BrowserContext, type BrowserContextOptions, type Page } from 'playwright-core';
import {
  AiFilterSuggestResponse,
  DailyPathResponse,
  PronunciationProsodySummarySchema,
  PronunciationScoreResponse,
  RecommendationResponse,
  VoiceSampleExportManifestResponse,
} from '@speakup/contracts';
import { isStructurallyValidWav, sniffMediaMime } from '../apps/api/src/content-media.js';
import {
  createOrPromoteAdminAccount,
  isLegacyDemoAccountEmail,
  purgeLegacyDemoAccounts,
} from '../scripts/admin-create.js';

declare global {
  interface Window {
    __SPEAKUP_TEST_DAILY_LESSON__?: {
      completeCurrentTurn: (verdict?: 'CORRECT' | 'CONFUSED' | 'UNCLEAR') => Promise<void>;
      completeAllTurns: (verdict?: 'CORRECT' | 'CONFUSED' | 'UNCLEAR') => Promise<void>;
    };
    __SPEAKUP_TEST_WORD_RAIN__?: {
      getState?: () => {
        phase: string;
        remainingMs: number;
        xp: number;
        cards: Array<{ instanceId: string; word: string; x: number; y: number }>;
      };
      injectTranscript?: (transcript: string) => void;
      injectWavBlob?: (wavBlob: Blob) => Promise<void>;
    };
    __SPEAKUP_TEST_VOICE_SAMPLE__?: {
      durationSeconds?: number;
      frequencyHz?: number;
      amplitude?: number;
    };
  }
}

const execFileAsync = promisify(execFile);

const REPO_ROOT = resolve('.');
const TSX_CLI = resolve(REPO_ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const PRISMA_CLI = resolve(REPO_ROOT, 'node_modules', 'prisma', 'build', 'index.js');
const NEXT_CLI = resolve(REPO_ROOT, 'node_modules', 'next', 'dist', 'bin', 'next');
const PYTHON_EXE =
  process.platform === 'win32'
    ? resolve(REPO_ROOT, '.venv', 'Scripts', 'python.exe')
    : resolve(REPO_ROOT, '.venv', 'bin', 'python');

const API_BASE = 'http://127.0.0.1:4000/v1';
const SPEECH_BASE = 'http://127.0.0.1:8001';
const WEB_BASE = (process.env.WEB_QA_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
const SMTP_PORT = Number(process.env.SMTP_PORT || 1025);
const CACHE_E2E_DIR = resolve(REPO_ROOT, '.cache', 'e2e');
const SCREENSHOT_DIR = resolve(
  process.env.E2E_SCREENSHOT_DIR?.trim() || join(CACHE_E2E_DIR, 'screenshots'),
);

interface CapturedOtpMail {
  readonly id: string;
  readonly to: string[];
  readonly subject: string;
  readonly otpCode: string | null;
  readonly receivedAtMs: number;
}

class EphemeralSmtpCatcher {
  private server: NetServer | null = null;
  private readonly sockets = new Set<Socket>();
  private readonly mails: CapturedOtpMail[] = [];
  private ownsListener = false;

  async start(port: number): Promise<void> {
    if (await isTcpPortListening(port)) {
      this.ownsListener = false;
      console.log(`[e2e:smtp] Attaching to existing SMTP listener on 127.0.0.1:${port}`);
      return;
    }

    await new Promise<void>((resolveListen, rejectListen) => {
      const srv = createServer((socket: Socket) => {
        this.sockets.add(socket);
        socket.once('close', () => this.sockets.delete(socket));
        socket.on('error', () => undefined);
        socket.setEncoding('utf8');

        let inData = false;
        let rcptTo: string[] = [];
        let dataBuffer = '';
        let lineBuffer = '';

        socket.write('220 127.0.0.1 ESMTP SpeakUpE2eMailCatcher\r\n');

        socket.on('data', (chunk: string) => {
          lineBuffer += chunk;
          while (true) {
            if (inData) {
              const endIdx = lineBuffer.indexOf('\r\n.\r\n');
              if (endIdx === -1) break;
              dataBuffer += lineBuffer.slice(0, endIdx);
              lineBuffer = lineBuffer.slice(endIdx + 5);
              inData = false;

              const subjectMatch = dataBuffer.match(/^Subject:\s*(.+)$/im);
              const subject = subjectMatch ? subjectMatch[1]!.trim() : '';
              const decoded = dataBuffer
                .replace(/=C3=A3/gi, 'ã')
                .replace(/=C3=A1/gi, 'á')
                .replace(/=C3=A0/gi, 'à')
                .replace(/=\r?\n/g, '');
              const otpMatch =
                decoded.match(/Mã OTP:\s*(\d{6})/i) ??
                decoded.match(/user-select:\s*all;">\s*(\d{6})/i) ??
                decoded.match(/letter-spacing:\s*8px[^>]*>\s*(\d{6})/i) ??
                decoded.match(/OTP[:\s]+(\d{6})/i);

              const mail: CapturedOtpMail = {
                id: randomUUID(),
                to: rcptTo.map(r => r.replace(/^<|>$/g, '').trim().toLowerCase()),
                subject,
                otpCode: otpMatch ? otpMatch[1]! : null,
                receivedAtMs: Date.now(),
              };
              this.mails.push(mail);
              dataBuffer = '';
              socket.write(`250 2.0.0 OK queued as ${mail.id}\r\n`);
              continue;
            }

            const rnIdx = lineBuffer.indexOf('\r\n');
            if (rnIdx === -1) break;
            const cmd = lineBuffer.slice(0, rnIdx);
            lineBuffer = lineBuffer.slice(rnIdx + 2);
            const upper = cmd.toUpperCase();

            if (upper.startsWith('EHLO') || upper.startsWith('HELO')) {
              socket.write('250-127.0.0.1 Hello localhost\r\n250-SIZE 10485760\r\n250 8BITMIME\r\n');
            } else if (upper.startsWith('MAIL FROM:')) {
              rcptTo = [];
              socket.write('250 2.1.0 Ok\r\n');
            } else if (upper.startsWith('RCPT TO:')) {
              rcptTo.push(cmd.slice(8).trim());
              socket.write('250 2.1.5 Ok\r\n');
            } else if (upper === 'DATA') {
              inData = true;
              dataBuffer = '';
              socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
            } else if (upper === 'QUIT') {
              socket.write('221 2.0.0 Bye\r\n');
              socket.end();
            } else {
              socket.write('250 2.0.0 Ok\r\n');
            }
          }
        });
      });

      srv.once('error', rejectListen);
      srv.listen(port, '127.0.0.1', () => {
        this.server = srv;
        this.ownsListener = true;
        console.log(`[e2e:smtp] Started in-process SMTP OTP catcher on 127.0.0.1:${port}`);
        resolveListen();
      });
    });
  }

  async waitForOtp(recipientEmail: string, sinceMs: number, timeoutMs = 20_000): Promise<string> {
    const target = recipientEmail.trim().toLowerCase();
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (this.ownsListener) {
        const hit = [...this.mails]
          .reverse()
          .find(
            m =>
              m.otpCode &&
              m.receivedAtMs >= sinceMs - 500 &&
              m.to.some(addr => addr.includes(target)),
          );
        if (hit?.otpCode) return hit.otpCode;
      } else {
        try {
          const res = await fetch('http://127.0.0.1:8025/api/v1/messages', {
            signal: AbortSignal.timeout(2000),
          });
          if (res.ok) {
            const json = (await res.json()) as {
              messages?: Array<{
                to?: string[];
                otpCode?: string | null;
                receivedAt?: string;
              }>;
            };
            const hit = [...(json.messages ?? [])]
              .reverse()
              .find(
                m =>
                  m.otpCode &&
                  (!m.receivedAt || Date.parse(m.receivedAt) >= sinceMs - 1500) &&
                  (m.to ?? []).some(addr => addr.toLowerCase().includes(target)),
              );
            if (hit?.otpCode) return hit.otpCode;
          }
        } catch {
          // Wait and retry
        }
      }
      await sleep(200);
    }
    throw new Error(`Timed out waiting for 6-digit OTP sent to ${target}`);
  }

  async stop(): Promise<void> {
    for (const sock of this.sockets) {
      sock.destroy();
    }
    this.sockets.clear();
    if (this.server && this.ownsListener) {
      const srv = this.server;
      this.server = null;
      this.ownsListener = false;
      await new Promise<void>(resolveClose => srv.close(() => resolveClose()));
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise(r => setTimeout(r, ms));
}

async function isTcpPortListening(port: number, host = '127.0.0.1'): Promise<boolean> {
  return new Promise<boolean>(resolvePort => {
    const sock = createConnection({ host, port });
    sock.once('connect', () => {
      sock.destroy();
      resolvePort(true);
    });
    sock.once('error', () => {
      sock.destroy();
      resolvePort(false);
    });
    sock.setTimeout(800, () => {
      sock.destroy();
      resolvePort(false);
    });
  });
}

async function isHttpOk(url: string, timeoutMs = 2500): Promise<boolean> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    return res.ok;
  } catch {
    return false;
  }
}

async function waitForHttpOk(label: string, url: string, timeoutMs = 60_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isHttpOk(url, 2500)) return;
    await sleep(400);
  }
  throw new Error(`[e2e] Timed out waiting for ${label} at ${url}`);
}

async function forceTerminateChildPid(child: ChildProcess, name: string, sendStdinStop = false): Promise<void> {
  if (child.exitCode !== null) return;
  const pid = child.pid;
  if (sendStdinStop && child.stdin && !child.stdin.destroyed) {
    try {
      child.stdin.write('stop\n');
    } catch {
      // Ignore closed pipe
    }
    const gracefulDeadline = Date.now() + 12_000;
    while (child.exitCode === null && Date.now() < gracefulDeadline) {
      await sleep(250);
    }
  }
  if (child.exitCode !== null) return;

  try {
    child.kill('SIGTERM');
  } catch {
    // Ignore
  }
  const killDeadline = Date.now() + 4_000;
  while (child.exitCode === null && Date.now() < killDeadline) {
    await sleep(200);
  }
  if (child.exitCode === null && pid && process.platform === 'win32') {
    await execFileAsync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], {
      windowsHide: true,
      timeout: 8000,
    }).catch(() => undefined);
  } else if (child.exitCode === null) {
    try {
      child.kill('SIGKILL');
    } catch {
      // Ignore
    }
  }
  console.log(`[e2e:cleanup] Terminated owned ${name} process (pid=${pid ?? 'n/a'})`);
}

interface RouteAuditMetrics {
  readonly route: string;
  readonly viewport: string;
  readonly status: number;
  readonly htmlLang: string;
  readonly innerWidth: number;
  readonly scrollWidth: number;
  readonly horizontalOverflowPx: number;
  readonly unlabeledInputs: string[];
  readonly unlabeledButtons: string[];
}

interface LcpMeasurement {
  readonly route: string;
  readonly lcpMs: number;
  readonly ttfbMs: number;
  readonly elementTag: string | null;
}

async function auditPageDomA11yAndOverflow(
  page: Page,
  route: string,
  viewportLabel: string,
  status: number,
): Promise<RouteAuditMetrics> {
  await page.evaluate(() => document.fonts.ready);
  await sleep(150);
  const domReport = await page.evaluate(() => {
    const htmlLang = document.documentElement.getAttribute('lang') ?? '';
    const innerWidth = window.innerWidth;
    const scrollWidth = document.documentElement.scrollWidth;

    const isVisible = (el: Element): boolean => {
      const htmlEl = el as HTMLElement;
      if (htmlEl.closest('[hidden], [aria-hidden="true"]')) return false;
      const style = window.getComputedStyle(htmlEl);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const rect = htmlEl.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const getAccessibleLabel = (el: Element): string => {
      const ariaLabel = el.getAttribute('aria-label')?.trim();
      if (ariaLabel) return ariaLabel;
      const labelledBy = el.getAttribute('aria-labelledby')?.trim();
      if (labelledBy) {
        const text = labelledBy
          .split(/\s+/)
          .map(id => document.getElementById(id)?.textContent?.trim() ?? '')
          .filter(Boolean)
          .join(' ');
        if (text) return text;
      }
      if (
        el instanceof HTMLInputElement ||
        el instanceof HTMLSelectElement ||
        el instanceof HTMLTextAreaElement
      ) {
        if (el.labels && el.labels.length > 0) {
          const labelText = Array.from(el.labels)
            .map(l => l.textContent?.trim() ?? '')
            .filter(Boolean)
            .join(' ');
          if (labelText) return labelText;
        }
        const parentLabel = el.closest('label');
        if (parentLabel?.textContent?.trim()) return parentLabel.textContent.trim();
      }
      const titleAttr = el.getAttribute('title')?.trim();
      if (titleAttr) return titleAttr;
      return '';
    };

    const unlabeledInputs: string[] = [];
    for (const ctrl of Array.from(
      document.querySelectorAll('input:not([type="hidden"]), select, textarea'),
    )) {
      if (!isVisible(ctrl)) continue;
      if (!getAccessibleLabel(ctrl)) {
        const tag = ctrl.tagName.toLowerCase();
        const name = ctrl.getAttribute('name') || ctrl.getAttribute('data-testid') || ctrl.id || tag;
        unlabeledInputs.push(`${tag}[${name}]`);
      }
    }

    const unlabeledButtons: string[] = [];
    for (const btn of Array.from(document.querySelectorAll('button'))) {
      if (!isVisible(btn)) continue;
      const text = (btn.textContent ?? '').replace(/\s+/g, ' ').trim();
      const label = getAccessibleLabel(btn);
      const imgAlt = Array.from(btn.querySelectorAll('img[alt]'))
        .map(img => img.getAttribute('alt')?.trim() ?? '')
        .filter(Boolean)
        .join(' ');
      if (!text && !label && !imgAlt) {
        const idHint = btn.getAttribute('data-testid') || btn.className || 'button';
        unlabeledButtons.push(`button[${idHint}]`);
      }
    }

    return {
      htmlLang,
      innerWidth,
      scrollWidth,
      horizontalOverflowPx: Math.max(0, scrollWidth - innerWidth),
      unlabeledInputs,
      unlabeledButtons,
    };
  });

  return {
    route,
    viewport: viewportLabel,
    status,
    ...domReport,
  };
}

async function measureRouteLcp(
  context: BrowserContext,
  route: string,
  consoleErrors: string[],
  pageErrors: string[],
): Promise<LcpMeasurement> {
  const page = await context.newPage();
  attachErrorCollectors(page, `lcp:${route}`, consoleErrors, pageErrors);

  await page.addInitScript(() => {
    const win = window as unknown as {
      __SPEAKUP_LCP_ENTRIES__?: Array<{
        startTime: number;
        renderTime: number;
        loadTime: number;
        tag: string | null;
      }>;
    };
    win.__SPEAKUP_LCP_ENTRIES__ = [];
    try {
      const obs = new PerformanceObserver(list => {
        for (const raw of list.getEntries()) {
          const entry = raw as PerformanceEntry & {
            renderTime?: number;
            loadTime?: number;
            element?: Element | null;
          };
          win.__SPEAKUP_LCP_ENTRIES__?.push({
            startTime: entry.startTime,
            renderTime: entry.renderTime ?? 0,
            loadTime: entry.loadTime ?? 0,
            tag: entry.element ? entry.element.tagName : null,
          });
        }
      });
      obs.observe({ type: 'largest-contentful-paint', buffered: true });
    } catch {
      // Ignore if unsupported
    }
  });

  try {
    const res = await page.goto(`${WEB_BASE}${route}`, { waitUntil: 'load' });
    assert.equal(res?.status(), 200, `Expected HTTP 200 on ${route}`);
    await page.evaluate(() => document.fonts.ready);
    await sleep(350);

    const measured = await page.evaluate(() => {
      const win = window as unknown as {
        __SPEAKUP_LCP_ENTRIES__?: Array<{
          startTime: number;
          renderTime: number;
          loadTime: number;
          tag: string | null;
        }>;
      };
      const entries = win.__SPEAKUP_LCP_ENTRIES__ ?? [];
      const last = entries.at(-1);
      const nav = performance.getEntriesByType('navigation')[0] as
        | PerformanceNavigationTiming
        | undefined;
      const fcp = performance.getEntriesByName('first-contentful-paint')[0];
      const rawLcp = last ? last.startTime : (fcp?.startTime ?? nav?.domContentLoadedEventEnd ?? 0);
      return {
        lcpMs: Math.round(rawLcp * 100) / 100,
        ttfbMs: Math.round((nav?.responseStart ?? 0) * 100) / 100,
        elementTag: last?.tag ?? null,
      };
    });

    assert.ok(
      measured.lcpMs > 0 && measured.lcpMs < 2500,
      `LCP gate failed on ${route}: ${measured.lcpMs} ms >= 2500 ms`,
    );
    return { route, ...measured };
  } finally {
    await page.close();
  }
}

function attachErrorCollectors(
  page: Page,
  scope: string,
  consoleErrors: string[],
  pageErrors: string[],
): void {
  page.on('pageerror', err => {
    pageErrors.push(`[${scope} @ ${page.url()}] ${err.name}: ${err.message}`);
  });
  page.on('console', msg => {
    if (msg.type() === 'error') {
      consoleErrors.push(`[${scope} @ ${page.url()}] ${msg.text()}`);
    }
  });
}

async function createCleanContext(
  browser: Browser,
  options: BrowserContextOptions,
): Promise<BrowserContext> {
  const ctx = await browser.newContext(options);
  ctx.setDefaultTimeout(30_000);
  ctx.setDefaultNavigationTimeout(45_000);
  // Prevent tsx/esbuild keepNames (__name) helper ReferenceError inside page.evaluate callbacks
  await ctx.addInitScript('window.__name = function(fn) { return fn; };');
  return ctx;
}

async function main(): Promise<void> {
  const startedAt = new Date().toISOString();
  await mkdir(CACHE_E2E_DIR, { recursive: true });
  await mkdir(SCREENSHOT_DIR, { recursive: true });

  if (!existsSync(resolve(REPO_ROOT, '.env'))) {
    await execFileAsync(process.execPath, [TSX_CLI, 'scripts/setup-local.ts'], {
      cwd: REPO_ROOT,
      windowsHide: true,
      timeout: 30_000,
    });
  }

  const smtpCatcher = new EphemeralSmtpCatcher();
  let ownedPortable: ChildProcess | null = null;
  let ownedSpeech: ChildProcess | null = null;
  let ownedApi: ChildProcess | null = null;
  let ownedWeb: ChildProcess | null = null;
  let db: PrismaClient | null = null;

  const createdUserIds: string[] = [];
  const createdChildIds: string[] = [];
  const createdVoiceSampleIds: string[] = [];
  const createdVoiceSampleSpeakers = new Set<string>();

  const childEnv: NodeJS.ProcessEnv = {
    ...process.env,
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: String(SMTP_PORT),
    SMTP_SECURE: 'false',
    SMTP_USER: '',
    SMTP_PASS: '',
    SPEECH_URL: SPEECH_BASE,
    SPEECH_FALLBACK_WHISPER: '0',
    NEXT_PUBLIC_API_URL: 'http://localhost:4000/v1',
  };

  try {
    // 1. Ensure Portable Infra (PostgreSQL + Redis + S3Proxy)
    const dbUrl = new URL(childEnv.DATABASE_URL ?? 'postgresql://speakup:local@127.0.0.1:55432/speakup');
    const configuredPgPort = Number(dbUrl.port || 55432);
    const pgAlreadyUp =
      (await isTcpPortListening(configuredPgPort)) || (await isTcpPortListening(15432));

    if (!pgAlreadyUp) {
      console.log('[e2e:stack] Starting portable infrastructure (PostgreSQL, Redis, S3Proxy)...');
      ownedPortable = spawn(process.execPath, [TSX_CLI, 'scripts/portable-infra.ts'], {
        cwd: REPO_ROOT,
        env: childEnv,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
      await new Promise<void>((resolveInfra, rejectInfra) => {
        let output = '';
        const timer = setTimeout(() => {
          rejectInfra(new Error(`[e2e:stack] portable-infra startup timed out:\n${output}`));
        }, 90_000);
        const onChunk = (buf: Buffer) => {
          const text = buf.toString('utf8');
          output += text;
          if (text.includes('POSTGRES_PORT_55432_EXCLUDED_FALLBACK_15432')) {
            dbUrl.port = '15432';
            childEnv.DATABASE_URL = dbUrl.toString();
            process.env.DATABASE_URL = childEnv.DATABASE_URL;
          }
          if (text.includes('REDIS_PORT_56379_EXCLUDED_FALLBACK_16379') && childEnv.REDIS_URL) {
            const rUrl = new URL(childEnv.REDIS_URL);
            rUrl.port = '16379';
            childEnv.REDIS_URL = rUrl.toString();
            process.env.REDIS_URL = childEnv.REDIS_URL;
          }
          if (output.includes('Portable services starting on loopback')) {
            clearTimeout(timer);
            resolveInfra();
          }
        };
        ownedPortable!.stdout?.on('data', onChunk);
        ownedPortable!.stderr?.on('data', onChunk);
        ownedPortable!.once('exit', code => {
          clearTimeout(timer);
          rejectInfra(new Error(`[e2e:stack] portable-infra exited early (${code}):\n${output}`));
        });
      });
    } else if (!(await isTcpPortListening(configuredPgPort)) && (await isTcpPortListening(15432))) {
      dbUrl.port = '15432';
      childEnv.DATABASE_URL = dbUrl.toString();
      process.env.DATABASE_URL = childEnv.DATABASE_URL;
    }

    // 2. Prisma migrate deploy + seed + purgeLegacyDemoAccounts verification
    console.log('[e2e:db] Applying Prisma migrations and verifying clean non-demo catalog...');
    await execFileAsync(
      process.execPath,
      [PRISMA_CLI, 'migrate', 'deploy', '--schema', 'apps/api/prisma/schema.prisma'],
      { cwd: REPO_ROOT, env: childEnv, windowsHide: true, timeout: 60_000 },
    );

    db = new PrismaClient({ datasources: { db: { url: childEnv.DATABASE_URL } } });
    await db.$connect();

    const approvedExerciseCount = await db.exercise.count({
      where: { approved: true, enabled: true },
    });
    if (approvedExerciseCount < 15) {
      console.log('[e2e:db] Seeding Vietnamese exercise catalog...');
      await execFileAsync(process.execPath, [TSX_CLI, 'apps/api/src/seed.ts'], {
        cwd: REPO_ROOT,
        env: childEnv,
        windowsHide: true,
        timeout: 60_000,
      });
    }

    const purgeResult = await purgeLegacyDemoAccounts(db);
    const remainingCandidates = await db.user.findMany({
      where: {
        OR: [
          { email: { startsWith: 'demo.', endsWith: '@example.test' } },
          { email: { endsWith: '-demo@example.test' } },
        ],
      },
      select: { email: true },
    });
    const remainingDemoUsers = remainingCandidates.filter(u => isLegacyDemoAccountEmail(u.email));
    assert.equal(
      remainingDemoUsers.length,
      0,
      `Expected 0 legacy demo accounts in PostgreSQL, found ${remainingDemoUsers.length}`,
    );
    console.log(
      `[e2e:db] Verified 0 demo.*@example.test users in PostgreSQL (purgedUsers=${purgeResult.purgedUsersCount}).`,
    );

    // 3. Start In-Process TCP SMTP OTP Catcher on 127.0.0.1:1025
    await smtpCatcher.start(SMTP_PORT);

    // 4. Start Python services/speech (:8001) running wav2vec2-vi-north-pron-v2 ONNX
    if (!(await isHttpOk(`${SPEECH_BASE}/health`))) {
      console.log('[e2e:stack] Starting Python services/speech (:8001) with wav2vec2-vi-north-pron-v2 ONNX...');
      ownedSpeech = spawn(
        PYTHON_EXE,
        ['-m', 'uvicorn', 'app:app', '--app-dir', 'services/speech', '--host', '127.0.0.1', '--port', '8001'],
        {
          cwd: REPO_ROOT,
          env: {
            ...childEnv,
            SPEECH_MODEL: childEnv.SPEECH_MODEL || 'tiny',
            SPEECH_FALLBACK_WHISPER: '0',
          },
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
      ownedSpeech.stdout?.resume();
      ownedSpeech.stderr?.resume();
      await waitForHttpOk('Python Speech Service (/ready)', `${SPEECH_BASE}/ready`, 60_000);
    }

    // Verify wav2vec2-vi-north-pron-v2 ONNX scorer directly on :8001
    const laWavBytes = await readFile(
      resolve(REPO_ROOT, 'apps', 'web', 'public', 'audio', 'curated-vi', 'la.wav'),
    );
    const caWavBytes = await readFile(
      resolve(REPO_ROOT, 'apps', 'web', 'public', 'audio', 'curated-vi', 'ca.wav'),
    );
    {
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(laWavBytes)], { type: 'audio/wav' }), 'la.wav');
      form.append('candidates', JSON.stringify(['lá', 'nón']));
      form.append('learner_profile', 'NORTH_STANDARD');
      const quickProbe = await fetch(`${SPEECH_BASE}/pronunciation/quick`, {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(10_000),
      });
      assert.equal(quickProbe.status, 200, 'Expected :8001 /pronunciation/quick to return HTTP 200');
      const quickJson = (await quickProbe.json()) as {
        modelId?: string;
        verdict?: string;
        syllables?: unknown[];
        prosody?: {
          paceBand?: string;
          syllablesPerSecond?: number;
          rhythmCoachHintVi?: string;
          syllableContourShapes?: string[];
        };
      };
      assert.equal(
        quickJson.modelId,
        'wav2vec2-vi-north-pron-v2',
        `Expected wav2vec2-vi-north-pron-v2 ONNX scorer on :8001, got ${quickJson.modelId}`,
      );
      assert.equal(quickJson.verdict, 'CORRECT');
      // v2.5.0 + v2.6.0: Verify additive zero-overhead utterance prosody & 1-to-1 6-tone F0 contour shape tags (0 "%" leaks)
      assert.ok(quickJson.prosody, 'Expected additive prosody telemetry object on :8001 /pronunciation/quick');
      assert.ok(
        ['SLOW', 'NATURAL', 'FAST'].includes(String(quickJson.prosody.paceBand ?? '')),
        `Expected prosody.paceBand in SLOW|NATURAL|FAST, got ${quickJson.prosody.paceBand}`,
      );
      assert.equal(
        String(quickJson.prosody.rhythmCoachHintVi ?? '').includes('%'),
        false,
        'prosody.rhythmCoachHintVi must contain 0 "%" characters',
      );
      const validContourShapes = new Set([
        'LEVEL',
        'FALLING',
        'RISING',
        'DIPPING_HOI',
        'BROKEN_NGA',
        'LOW_GLOTTAL_NANG',
        'UNVOICED_SHORT',
      ]);
      assert.ok(
        Array.isArray(quickJson.prosody.syllableContourShapes) &&
          quickJson.prosody.syllableContourShapes.length === (quickJson.syllables?.length ?? 1) &&
          quickJson.prosody.syllableContourShapes.every(tag => validContourShapes.has(tag)),
        `Expected 1-to-1 prosody.syllableContourShapes tags on :8001 /pronunciation/quick, got ${JSON.stringify(quickJson.prosody.syllableContourShapes)}`,
      );

      // v2.7.0: Verify zero-PyAV 48 kHz 32-bit IEEE float WAV fast-path on live :8001 /pronunciation/quick
      const pcmSampleCount = Math.floor((laWavBytes.length - 44) / 2);
      const float48Wav = Buffer.alloc(44 + pcmSampleCount * 4);
      float48Wav.write('RIFF', 0, 'ascii');
      float48Wav.writeUInt32LE(36 + pcmSampleCount * 4, 4);
      float48Wav.write('WAVE', 8, 'ascii');
      float48Wav.write('fmt ', 12, 'ascii');
      float48Wav.writeUInt32LE(16, 16);
      float48Wav.writeUInt16LE(3, 20); // WAVE_FORMAT_IEEE_FLOAT (3)
      float48Wav.writeUInt16LE(1, 22); // 1 channel (mono)
      float48Wav.writeUInt32LE(48_000, 24); // 48 kHz
      float48Wav.writeUInt32LE(48_000 * 4, 28); // byteRate
      float48Wav.writeUInt16LE(4, 32); // blockAlign
      float48Wav.writeUInt16LE(32, 34); // 32-bit float
      float48Wav.write('data', 36, 'ascii');
      float48Wav.writeUInt32LE(pcmSampleCount * 4, 40);
      for (let i = 0; i < pcmSampleCount; i += 1) {
        const s16 = laWavBytes.readInt16LE(44 + i * 2);
        float48Wav.writeFloatLE(s16 / 32768, 44 + i * 4);
      }

      const float48Form = new FormData();
      float48Form.append('file', new Blob([new Uint8Array(float48Wav)], { type: 'audio/wav' }), 'la-48k-f32.wav');
      float48Form.append('candidates', JSON.stringify(['lá', 'nón']));
      float48Form.append('learner_profile', 'NORTH_STANDARD');
      const float48Probe = await fetch(`${SPEECH_BASE}/pronunciation/quick`, {
        method: 'POST',
        body: float48Form,
        signal: AbortSignal.timeout(10_000),
      });
      assert.equal(
        float48Probe.status,
        200,
        `Expected :8001 /pronunciation/quick to accept 48 kHz 32-bit float WAV (HTTP 200), got ${float48Probe.status}`,
      );
      const float48Json = (await float48Probe.json()) as {
        modelId?: string;
        verdict?: string;
        prosody?: { syllableContourShapes?: string[] };
      };
      assert.equal(float48Json.modelId, 'wav2vec2-vi-north-pron-v2');
      assert.equal(float48Json.verdict, 'CORRECT');
      assert.ok(
        Array.isArray(float48Json.prosody?.syllableContourShapes) &&
          float48Json.prosody.syllableContourShapes.length === 1 &&
          float48Json.prosody.syllableContourShapes.every(tag => validContourShapes.has(tag)),
        'Expected 48 kHz 32-bit IEEE float WAV fast-path to emit valid prosody.syllableContourShapes',
      );

      // v2.9.0: Construct canonical 40-byte fmt WAVE_FORMAT_EXTENSIBLE (0xFFFE, cbSize=22, subFormat=1 PCM + KSDATAFORMAT GUID tail)
      // from la.wav, verify content-media structural validator, POST live to :8001/pronunciation/quick, and validate PronunciationProsodySummarySchema
      const laChannels = laWavBytes.readUInt16LE(22);
      const laSampleRate = laWavBytes.readUInt32LE(24);
      const laBlockAlign = laWavBytes.readUInt16LE(32);
      const laBitsPerSample = laWavBytes.readUInt16LE(34);
      const laDataSize = laWavBytes.readUInt32LE(40);
      const laPcmPayload = laWavBytes.subarray(44, 44 + laDataSize);
      const extFmtSize = 40;
      const extRiffPayloadSize = 4 + (8 + extFmtSize) + (8 + laPcmPayload.length);
      const extensibleWav = Buffer.alloc(8 + extRiffPayloadSize);
      extensibleWav.write('RIFF', 0, 'ascii');
      extensibleWav.writeUInt32LE(extRiffPayloadSize, 4);
      extensibleWav.write('WAVE', 8, 'ascii');
      extensibleWav.write('fmt ', 12, 'ascii');
      extensibleWav.writeUInt32LE(extFmtSize, 16);
      extensibleWav.writeUInt16LE(0xfffe, 20); // WAVE_FORMAT_EXTENSIBLE
      extensibleWav.writeUInt16LE(laChannels, 22);
      extensibleWav.writeUInt32LE(laSampleRate, 24);
      extensibleWav.writeUInt32LE(laSampleRate * laBlockAlign, 28);
      extensibleWav.writeUInt16LE(laBlockAlign, 32);
      extensibleWav.writeUInt16LE(laBitsPerSample, 34);
      extensibleWav.writeUInt16LE(22, 36); // cbSize = 22
      extensibleWav.writeUInt16LE(laBitsPerSample, 38); // validBitsPerSample
      extensibleWav.writeUInt32LE(laChannels === 1 ? 0x00000004 : 0x00000003, 40); // dwChannelMask
      extensibleWav.writeUInt16LE(1, 44); // subFormatCode = 1 (PCM)
      extensibleWav.writeUInt16LE(0, 46); // subFormatReservedHi = 0
      Buffer.from('00001000800000aa00389b71', 'hex').copy(extensibleWav, 48); // KSDATAFORMAT GUID tail (12 bytes)
      extensibleWav.write('data', 60, 'ascii');
      extensibleWav.writeUInt32LE(laPcmPayload.length, 64);
      laPcmPayload.copy(extensibleWav, 68);

      assert.equal(
        isStructurallyValidWav(extensibleWav),
        true,
        'Expected 40-byte WAVE_FORMAT_EXTENSIBLE (0xFFFE) RIFF/WAVE payload to pass isStructurallyValidWav',
      );
      assert.equal(sniffMediaMime(extensibleWav), 'audio/wav');

      const extForm = new FormData();
      extForm.append('file', new Blob([new Uint8Array(extensibleWav)], { type: 'audio/wav' }), 'la-extensible-0xfffe.wav');
      extForm.append('candidates', JSON.stringify(['lá', 'nón']));
      extForm.append('learner_profile', 'NORTH_STANDARD');
      const extProbe = await fetch(`${SPEECH_BASE}/pronunciation/quick`, {
        method: 'POST',
        body: extForm,
        signal: AbortSignal.timeout(10_000),
      });
      assert.equal(
        extProbe.status,
        200,
        `Expected :8001 /pronunciation/quick to accept WAVE_FORMAT_EXTENSIBLE (0xFFFE) WAV (HTTP 200), got ${extProbe.status}`,
      );
      const extJson = (await extProbe.json()) as {
        modelId?: string;
        verdict?: string;
        prosody?: unknown;
      };
      assert.equal(extJson.modelId, 'wav2vec2-vi-north-pron-v2');
      assert.equal(extJson.verdict, 'CORRECT');
      const parsedExtProsody = PronunciationProsodySummarySchema.parse(extJson.prosody);
      assert.equal(
        parsedExtProsody.rhythmCoachHintVi.includes('%'),
        false,
        'PronunciationProsodySummarySchema rhythmCoachHintVi must contain 0 "%"',
      );
      assert.ok(
        Array.isArray(parsedExtProsody.syllableContourShapes) &&
          parsedExtProsody.syllableContourShapes.length === 1,
        'Expected WAVE_FORMAT_EXTENSIBLE /pronunciation/quick response to include 1-to-1 syllableContourShapes',
      );

      // v2.8.0: Verify bounded rolling pronunciation telemetry ring on :8001 GET /ready after ONNX scoring
      const readyRes = await fetch(`${SPEECH_BASE}/ready`, {
        signal: AbortSignal.timeout(10_000),
      });
      assert.equal(readyRes.status, 200, `Expected HTTP 200 on ${SPEECH_BASE}/ready, got ${readyRes.status}`);
      const readyJson = (await readyRes.json()) as {
        status?: string;
        pronReady?: boolean;
        pronTelemetry?: {
          scoredCount?: unknown;
          modelBusyCount?: unknown;
          windowSize?: unknown;
          windowMax?: unknown;
          latencyP50Ms?: unknown;
          latencyP95Ms?: unknown;
        };
      };
      assert.equal(readyJson.status, 'ready');
      assert.equal(readyJson.pronReady, true);
      const pt = readyJson.pronTelemetry;
      assert.ok(pt && typeof pt === 'object', 'Expected pronTelemetry object on :8001 /ready');
      assert.ok(
        typeof pt.scoredCount === 'number' && Number.isInteger(pt.scoredCount) && pt.scoredCount >= 1,
        `Expected pronTelemetry.scoredCount >= 1 after ONNX scoring, got ${String(pt.scoredCount)}`,
      );
      assert.ok(
        typeof pt.modelBusyCount === 'number' && Number.isInteger(pt.modelBusyCount) && pt.modelBusyCount >= 0,
        `Expected pronTelemetry.modelBusyCount >= 0, got ${String(pt.modelBusyCount)}`,
      );
      assert.equal(pt.windowMax, 128, `Expected pronTelemetry.windowMax === 128, got ${String(pt.windowMax)}`);
      assert.ok(
        typeof pt.windowSize === 'number' && pt.windowSize >= 1 && pt.windowSize <= 128,
        `Expected 1 <= pronTelemetry.windowSize <= 128, got ${String(pt.windowSize)}`,
      );
      assert.ok(
        typeof pt.latencyP50Ms === 'number' && Number.isFinite(pt.latencyP50Ms) && pt.latencyP50Ms >= 0,
        `Expected numeric finite pronTelemetry.latencyP50Ms >= 0, got ${String(pt.latencyP50Ms)}`,
      );
      assert.ok(
        typeof pt.latencyP95Ms === 'number' &&
          Number.isFinite(pt.latencyP95Ms) &&
          pt.latencyP95Ms >= (pt.latencyP50Ms as number),
        `Expected numeric finite pronTelemetry.latencyP95Ms >= latencyP50Ms, got P50=${String(pt.latencyP50Ms)}, P95=${String(pt.latencyP95Ms)}`,
      );
    }

    // 5. Start NestJS API (:4000)
    if (!(await isHttpOk(`${API_BASE}/health`))) {
      console.log('[e2e:stack] Starting NestJS API (:4000)...');
      ownedApi = spawn(
        process.execPath,
        [TSX_CLI, '--tsconfig', 'apps/api/tsconfig.json', 'apps/api/src/main.ts', '--qa-control'],
        {
          cwd: REPO_ROOT,
          env: { ...childEnv, QA_CONTROL: '1' },
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
        },
      );
      ownedApi.stdout?.resume();
      ownedApi.stderr?.resume();
      await waitForHttpOk('NestJS API (/v1/health)', `${API_BASE}/health`, 45_000);
    }

    // v2.5.0: Verify API defensive headers, weak ETag (304 Not Modified), and bounded 206 Partial Content Range streaming
    {
      const apiOrigin = API_BASE.replace(/\/v1$/, '');
      const assetUrl = `${apiOrigin}/audio/curated-vi/la.wav`;
      const fullRes = await fetch(assetUrl, { signal: AbortSignal.timeout(10_000) });
      assert.equal(fullRes.status, 200, `Expected HTTP 200 on ${assetUrl}, got ${fullRes.status}`);
      const etag = fullRes.headers.get('etag') ?? '';
      assert.ok(etag.length > 4, `Expected weak ETag header on curated WAV asset, got "${etag}"`);
      assert.equal(fullRes.headers.get('accept-ranges'), 'bytes');
      assert.equal(fullRes.headers.get('referrer-policy'), 'no-referrer');
      assert.equal(fullRes.headers.get('x-frame-options'), 'DENY');
      assert.ok(
        (fullRes.headers.get('permissions-policy') ?? '').includes('microphone=()'),
        `Expected restrictive Permissions-Policy header, got "${fullRes.headers.get('permissions-policy')}"`,
      );
      await fullRes.arrayBuffer();

      const cachedRes = await fetch(assetUrl, {
        headers: { 'If-None-Match': etag },
        signal: AbortSignal.timeout(10_000),
      });
      assert.equal(cachedRes.status, 304, `Expected HTTP 304 on matching If-None-Match, got ${cachedRes.status}`);

      const rangeRes = await fetch(assetUrl, {
        headers: { Range: 'bytes=0-511' },
        signal: AbortSignal.timeout(10_000),
      });
      assert.equal(rangeRes.status, 206, `Expected HTTP 206 Partial Content on Range: bytes=0-511, got ${rangeRes.status}`);
      assert.ok(
        (rangeRes.headers.get('content-range') ?? '').startsWith('bytes 0-511/'),
        `Expected Content-Range bytes 0-511/*, got "${rangeRes.headers.get('content-range')}"`,
      );
      const rangeBuf = await rangeRes.arrayBuffer();
      assert.equal(rangeBuf.byteLength, 512, `Expected 512 bytes for Range 0-511, got ${rangeBuf.byteLength}`);
    }

    // 6. Ensure Next.js production build & start Next.js production server (:3000)
    const buildIdPath = resolve(REPO_ROOT, 'apps', 'web', '.next', 'BUILD_ID');
    if (!existsSync(buildIdPath) || process.env.E2E_REBUILD_WEB === '1') {
      console.log('[e2e:stack] Building Next.js production web app...');
      await execFileAsync(process.execPath, [NEXT_CLI, 'build'], {
        cwd: resolve(REPO_ROOT, 'apps', 'web'),
        env: childEnv,
        windowsHide: true,
        timeout: 240_000,
        maxBuffer: 16 * 1024 * 1024,
      });
    }
    if (!(await isHttpOk(WEB_BASE))) {
      console.log('[e2e:stack] Starting Next.js production server (:3000)...');
      ownedWeb = spawn(process.execPath, [NEXT_CLI, 'start', '-p', '3000'], {
        cwd: resolve(REPO_ROOT, 'apps', 'web'),
        env: childEnv,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      ownedWeb.stdout?.resume();
      ownedWeb.stderr?.resume();
      await waitForHttpOk('Next.js Web (:3000)', WEB_BASE, 45_000);
    }

    // =========================================================================
    // Launch Real Chromium via playwright-core
    // =========================================================================
    const chromeExecutable =
      process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
    const browser = await chromium.launch({
      executablePath: chromeExecutable,
      headless: true,
      args: [
        '--disable-background-timer-throttling',
        '--disable-backgrounding-occluded-windows',
        '--disable-renderer-backgrounding',
      ],
    });

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const a11yAudits: RouteAuditMetrics[] = [];
    const lcpMeasurements: LcpMeasurement[] = [];
    const tapTargetHeights: Record<string, number> = {};

    try {
      const runTag = randomUUID().slice(0, 8);
      const parentEmail = `phu.huynh.e2e.${runTag}@university.edu.vn`;
      const parentPassword = `SpeakUpE2e!${runTag}99`;
      const adminEmail = `quan.tri.e2e.${runTag}@university.edu.vn`;
      const adminPassword = `AdminE2e!${runTag}88`;

      // =======================================================================
      // Audit 0A: Core Web Vitals LCP (< 2500 ms) across /, /hoc, /mua-chu, /phu-huynh
      // =======================================================================
      console.log('[e2e:lcp] Measuring Largest Contentful Paint across /, /hoc, /mua-chu, /phu-huynh...');
      const lcpContext = await createCleanContext(browser, {
        viewport: { width: 1440, height: 900 },
        locale: 'vi-VN',
        deviceScaleFactor: 2,
      });
      for (const route of ['/', '/hoc', '/mua-chu', '/phu-huynh']) {
        const metric = await measureRouteLcp(lcpContext, route, consoleErrors, pageErrors);
        lcpMeasurements.push(metric);
        console.log(
          `  -> ${metric.route}: LCP = ${metric.lcpMs} ms (TTFB = ${metric.ttfbMs} ms, tag = ${metric.elementTag ?? 'text'})`,
        );
      }
      await lcpContext.close();

      // =======================================================================
      // Audit 0B: All 8 Routes on Desktop (1440x900) & Mobile (390x844)
      //           0 console.error, 0 pageerror, lang="vi", 0 overflow, 0 unlabeled inputs/buttons
      // =======================================================================
      const allRoutes = [
        '/',
        '/hoc',
        '/mua-chu',
        '/non-la-jump',
        '/phu-huynh',
        '/quan-tri/thu-mau',
        '/library',
        '/voice-lab',
        '/workspace',
      ] as const;

      console.log('[e2e:a11y] Auditing 9 routes across Desktop (1440x900) and Mobile (390x844)...');
      for (const vp of [
        { label: 'desktop-1440x900', width: 1440, height: 900 },
        { label: 'mobile-390x844', width: 390, height: 844 },
      ]) {
        const auditCtx = await createCleanContext(browser, {
          viewport: { width: vp.width, height: vp.height },
          locale: 'vi-VN',
          deviceScaleFactor: 1,
          reducedMotion: 'reduce',
        });
        const auditPage = await auditCtx.newPage();
        attachErrorCollectors(auditPage, `audit:${vp.label}`, consoleErrors, pageErrors);

        for (const route of allRoutes) {
          const resp = await auditPage.goto(`${WEB_BASE}${route}`, { waitUntil: 'networkidle' });
          const status = resp?.status() ?? 0;
          assert.equal(status, 200, `Expected HTTP 200 on ${route} (${vp.label}), got ${status}`);
          const report = await auditPageDomA11yAndOverflow(auditPage, route, vp.label, status);
          a11yAudits.push(report);

          assert.equal(report.htmlLang, 'vi', `Expected <html lang="vi"> on ${route}`);
          assert.equal(
            report.horizontalOverflowPx,
            0,
            `Horizontal overflow (${report.scrollWidth} > ${report.innerWidth}) on ${route} (${vp.label})`,
          );
          assert.deepEqual(
            report.unlabeledInputs,
            [],
            `Unlabeled form inputs on ${route} (${vp.label}): ${report.unlabeledInputs.join(', ')}`,
          );
          assert.deepEqual(
            report.unlabeledButtons,
            [],
            `Unlabeled icon-only buttons on ${route} (${vp.label}): ${report.unlabeledButtons.join(', ')}`,
          );

          // v2.8.0: Verify 1-tap 0,8× Guest Quick-Try slow-listen toggle on guest /
          if (route === '/') {
            const guestSlowToggle = auditPage.getByTestId('guest.quick-try.slow-toggle');
            await guestSlowToggle.waitFor({ state: 'visible', timeout: 10_000 });
            const initialPressed = await guestSlowToggle.getAttribute('aria-pressed');
            assert.equal(
              initialPressed,
              'false',
              `Expected guest.quick-try.slow-toggle initial aria-pressed="false" on / (${vp.label}), got ${initialPressed}`,
            );
            const initialLabel = await guestSlowToggle.innerText();
            assert.equal(initialLabel.includes('%'), false, 'guest.quick-try.slow-toggle must contain 0 "%"');
            assert.equal(
              /\p{Extended_Pictographic}/u.test(initialLabel),
              false,
              'guest.quick-try.slow-toggle must contain 0 emojis',
            );
            assert.equal(
              initialLabel.toLocaleLowerCase('vi-VN').includes('dân tộc'),
              false,
              'guest.quick-try.slow-toggle must contain 0 "dân tộc"',
            );

            await guestSlowToggle.click();
            assert.equal(
              await guestSlowToggle.getAttribute('aria-pressed'),
              'true',
              `Expected guest.quick-try.slow-toggle aria-pressed="true" after click on / (${vp.label})`,
            );
            const slowLabel = await guestSlowToggle.innerText();
            assert.ok(
              slowLabel.includes('0,8×'),
              `Expected guest.quick-try.slow-toggle active label to include "0,8×", got "${slowLabel}"`,
            );
            assert.equal(slowLabel.includes('%'), false, 'guest.quick-try.slow-toggle active label must contain 0 "%"');
            assert.equal(
              /\p{Extended_Pictographic}/u.test(slowLabel),
              false,
              'guest.quick-try.slow-toggle active label must contain 0 emojis',
            );
            assert.equal(
              slowLabel.toLocaleLowerCase('vi-VN').includes('dân tộc'),
              false,
              'guest.quick-try.slow-toggle active label must contain 0 "dân tộc"',
            );

            // v2.9.0: Verify HTML5 preservesPitch & 0.8x playbackRate persistence across loadedmetadata on guest /
            await auditPage
              .locator('[data-testid^="home.hero.voice-card."]')
              .first()
              .waitFor({ state: 'visible', timeout: 10_000 });
            type ObservedSlowAudioState = {
              playbackRate: number;
              defaultPlaybackRate: number;
              preservesPitch: boolean;
              hasOnLoadedMetadata: boolean;
              rateAfterMetadata: number;
              pitchAfterMetadata: boolean;
            };
            const observedSlowPlay = await auditPage.evaluate((): ObservedSlowAudioState | null => {
              let captured = null as ObservedSlowAudioState | null;
              const origPlay = HTMLMediaElement.prototype.play;
              HTMLMediaElement.prototype.play = function spySlowPlay(this: HTMLMediaElement) {
                const beforeRate = this.playbackRate;
                const beforeDefaultRate = this.defaultPlaybackRate;
                const beforePitch = Boolean(this.preservesPitch);
                const hasMetaHook = typeof this.onloadedmetadata === 'function';
                // Simulate browser resetting playbackRate -> 1.0 on media load, then firing loadedmetadata
                this.playbackRate = 1;
                if (typeof this.onloadedmetadata === 'function') {
                  this.onloadedmetadata.call(this, new Event('loadedmetadata'));
                }
                captured = {
                  playbackRate: beforeRate,
                  defaultPlaybackRate: beforeDefaultRate,
                  preservesPitch: beforePitch,
                  hasOnLoadedMetadata: hasMetaHook,
                  rateAfterMetadata: this.playbackRate,
                  pitchAfterMetadata: Boolean(this.preservesPitch),
                };
                return Promise.resolve();
              };
              try {
                const firstCard = document.querySelector<HTMLButtonElement>(
                  '[data-testid^="home.hero.voice-card."]',
                );
                firstCard?.click();
                firstCard?.click();
              } finally {
                HTMLMediaElement.prototype.play = origPlay;
              }
              return captured;
            });
            assert.ok(observedSlowPlay, `Expected guest slow voice card playback to invoke HTMLMediaElement.play on / (${vp.label})`);
            assert.ok(
              Math.abs(observedSlowPlay.playbackRate - 0.8) < 1e-6 &&
                Math.abs(observedSlowPlay.defaultPlaybackRate - 0.8) < 1e-6,
              `Expected playbackRate & defaultPlaybackRate === 0.8, got ${JSON.stringify(observedSlowPlay)}`,
            );
            assert.equal(observedSlowPlay.preservesPitch, true);
            assert.equal(observedSlowPlay.hasOnLoadedMetadata, true);
            assert.ok(
              Math.abs(observedSlowPlay.rateAfterMetadata - 0.8) < 1e-6 &&
                observedSlowPlay.pitchAfterMetadata === true,
              `Expected onloadedmetadata to preserve 0.8x playbackRate & preservesPitch=true, got ${JSON.stringify(observedSlowPlay)}`,
            );

            await guestSlowToggle.click();
            assert.equal(
              await guestSlowToggle.getAttribute('aria-pressed'),
              'false',
              `Expected guest.quick-try.slow-toggle aria-pressed="false" after second click on / (${vp.label})`,
            );
          }

          // v2.4.0: Verify 1-tap 0,8x Northern warm-up preview button on /non-la-jump
          if (route === '/non-la-jump') {
            await auditPage.getByTestId('non-la-jump.warmup-preview-btn').waitFor({ state: 'visible' });
          }

          // Wave 3 Mobile 390x844 Regression Gate: /mua-chu Start CTA must not be clipped by .wr-stage-frame (overflow: hidden)
          if (vp.label === 'mobile-390x844' && route === '/mua-chu') {
            const startBtn = auditPage.getByTestId('word-rain.start-btn');
            await startBtn.scrollIntoViewIfNeeded();
            const clipCheck = await auditPage.evaluate(() => {
              const btn = document.querySelector('[data-testid="word-rain.start-btn"]');
              const frame = document.querySelector('.wr-stage-frame');
              if (!btn || !frame) return null;
              const b = btn.getBoundingClientRect();
              const f = frame.getBoundingClientRect();
              return {
                btnHeight: b.height,
                btnTop: b.top,
                btnBottom: b.bottom,
                insideFrame: b.top >= f.top - 1 && b.bottom <= f.bottom + 1 && b.left >= f.left - 1 && b.right <= f.right + 1,
                insideViewport: b.top >= 0 && b.bottom <= window.innerHeight,
              };
            });
            assert.ok(clipCheck, 'word-rain.start-btn & .wr-stage-frame must exist on mobile 390x844');
            assert.ok(
              clipCheck.btnHeight >= 48,
              `Expected word-rain.start-btn height >= 48px on 390x844, got ${clipCheck.btnHeight}`,
            );
            assert.equal(
              clipCheck.insideFrame,
              true,
              `word-rain.start-btn clipped by .wr-stage-frame on 390x844: ${JSON.stringify(clipCheck)}`,
            );
            assert.equal(
              clipCheck.insideViewport,
              true,
              `word-rain.start-btn not visible in 390x844 viewport after scrollIntoView: ${JSON.stringify(clipCheck)}`,
            );
          }
        }
        await auditCtx.close();
      }

      // =======================================================================
      // FLOW 1: Parent OTP Registration via /workspace UI -> Create 2 Child Profiles
      //         (NORTH_STANDARD & ETHNIC_MINORITY)
      // =======================================================================
      console.log('[e2e:flow1] Registering brand-new parent via /workspace + SMTP OTP and creating 2 child profiles...');
      const guardianCtx = await createCleanContext(browser, {
        viewport: { width: 1440, height: 900 },
        locale: 'vi-VN',
        deviceScaleFactor: 2,
      });
      const page = await guardianCtx.newPage();
      attachErrorCollectors(page, 'guardian-flows', consoleErrors, pageErrors);

      let capturedAuthToken = '';
      page.on('request', req => {
        const auth = req.headers()['authorization'] ?? '';
        if (req.url().includes('/v1/') && auth.startsWith('Bearer ')) {
          capturedAuthToken = auth.slice('Bearer '.length).trim();
        }
      });
      page.on('response', async res => {
        if (
          res.url().includes('/v1/auth/otp/register/verify') &&
          res.request().method() === 'POST' &&
          res.ok()
        ) {
          try {
            const body = (await res.json()) as { accessToken?: string };
            if (body.accessToken) capturedAuthToken = body.accessToken;
          } catch {
            // Ignore body read error
          }
        }
      });

      await page.goto(`${WEB_BASE}/workspace`, { waitUntil: 'networkidle' });
      await page.getByTestId('auth.tab.register').click();
      await page.locator('input[name="email"]').fill(parentEmail);
      await page.locator('input[name="password"]').fill(parentPassword);
      await page.locator('input[name="confirmPassword"]').fill(parentPassword);

      const beforeParentOtpMs = Date.now();
      await page.getByTestId('auth.submit').click();
      await page.getByTestId('auth.otp.container').waitFor({ state: 'visible', timeout: 15_000 });

      const parentOtp = await smtpCatcher.waitForOtp(parentEmail, beforeParentOtpMs);
      assert.match(parentOtp, /^\d{6}$/, 'Captured parent registration OTP must be 6 digits');
      await page.getByTestId('auth.otp.box.0').fill(parentOtp);

      await page.getByTestId('app.header.role-badge').waitFor({ state: 'visible', timeout: 15_000 });
      assert.ok(capturedAuthToken.length > 20, 'Parent accessToken must be issued upon OTP verification');

      const parentRow = await db.user.findUnique({ where: { email: parentEmail } });
      assert.ok(parentRow, 'Registered parent user must exist in PostgreSQL');
      createdUserIds.push(parentRow.id);

      // Assert zero browser storage persistence
      const storageKeys = await page.evaluate(() => ({
        local: Object.keys(localStorage),
        session: Object.keys(sessionStorage),
      }));
      assert.deepEqual(storageKeys, { local: [], session: [] });

      // Navigate via SPA Link to /phu-huynh to create NORTH_STANDARD & ETHNIC_MINORITY child profiles
      await page.getByTestId('app.header.nav-phu-huynh').click();
      await page.getByTestId('phu-huynh.profile-card').waitFor({ state: 'visible', timeout: 15_000 });

      await page.locator('details.ph-create-drawer > summary').click();

      // Child 1: NORTH_STANDARD ("Bé Minh Bắc") — verify submit is gated until informed consent checkbox is checked
      await page.getByTestId('phu-huynh.learner-profile-select').selectOption('NORTH_STANDARD');
      await page.getByTestId('phu-huynh.goal-5').click();
      await page.getByTestId('phu-huynh.create-child-nickname').fill('Bé Minh Bắc');
      await page.getByTestId('phu-huynh.create-child-age').selectOption('4-6');
      assert.equal(
        await page.getByTestId('phu-huynh.create-child-consent').isChecked(),
        false,
        'VNL-PDP-02: Guardian consent checkbox must default to unchecked (false)',
      );
      assert.equal(await page.getByTestId('phu-huynh.create-child-submit').isDisabled(), true);
      await page.getByTestId('phu-huynh.create-child-consent').check();
      assert.equal(await page.getByTestId('phu-huynh.create-child-submit').isDisabled(), false);
      await page.getByTestId('phu-huynh.create-child-submit').click();
      await page
        .locator('[data-testid="phu-huynh.child-select"] option', { hasText: 'Bé Minh Bắc' })
        .waitFor({ state: 'attached', timeout: 15_000 });

      // Child 2: ETHNIC_MINORITY ("Bé Bản Cao") with 5-minute daily goal + explicit guardian consent
      await page.getByTestId('phu-huynh.learner-profile-select').selectOption('ETHNIC_MINORITY');
      await page.getByTestId('phu-huynh.goal-5').click();
      await page.getByTestId('phu-huynh.create-child-nickname').fill('Bé Bản Cao');
      await page.getByTestId('phu-huynh.create-child-age').selectOption('4-6');
      await page.getByTestId('phu-huynh.create-child-consent').check();
      await page.getByTestId('phu-huynh.create-child-submit').click();
      await page
        .locator('[data-testid="phu-huynh.child-select"] option', { hasText: 'Bé Bản Cao' })
        .waitFor({ state: 'attached', timeout: 15_000 });

      const dbChildren = await db.childProfile.findMany({
        where: { guardianId: parentRow.id, deletedAt: null },
        orderBy: { createdAt: 'asc' },
      });
      assert.equal(dbChildren.length, 2, 'Both NORTH_STANDARD and ETHNIC_MINORITY children must exist in PostgreSQL');
      for (const c of dbChildren) createdChildIds.push(c.id);

      const northChild = dbChildren.find(c => c.learnerProfile === 'NORTH_STANDARD');
      const ethnicChild = dbChildren.find(c => c.learnerProfile === 'ETHNIC_MINORITY');
      assert.ok(northChild && northChild.consentActive, 'NORTH_STANDARD child must exist with active consent');
      assert.ok(ethnicChild && ethnicChild.consentActive, 'ETHNIC_MINORITY child must exist with active consent');
      console.log(
        `[e2e:flow1] PASS — Registered parent (${parentRow.id}) & created NORTH_STANDARD (${northChild.id}) + ETHNIC_MINORITY (${ethnicChild.id}).`,
      );

      // =======================================================================
      // FLOW 2: Daily Learning Path /hoc -> ETHNIC_MINORITY Listen-Select-First,
      //         SVG Tone & Final-Consonant Guides, Real ONNX Pronunciation Score,
      //         Complete Full 8-Turn Daily Lesson -> goalMet === true & streakDays >= 1
      // =======================================================================
      console.log('[e2e:flow2] Running /hoc ETHNIC_MINORITY daily learning path & completing full lesson...');
      // Navigate via SPA Link: /phu-huynh -> / -> /hoc (preserves in-memory session!)
      await page.locator('a[href="/"]').first().click();
      await page.getByTestId('app.header.nav-hoc').waitFor({ state: 'visible', timeout: 15_000 });
      await page.getByTestId('app.header.nav-hoc').click();
      await page.getByTestId('hoc.map.root').waitFor({ state: 'visible', timeout: 15_000 });

      // Select ETHNIC_MINORITY child ("Bé Bản Cao")
      await page.getByTestId('hoc.child.select').selectOption(ethnicChild.id);
      await page.getByTestId('hoc.profile.ethnic-badge').waitFor({ state: 'visible', timeout: 15_000 });

      // Measure primary child button tap target on /hoc map
      const startBtnBox = await page.getByTestId('hoc.start-today-lesson').boundingBox();
      assert.ok(startBtnBox && startBtnBox.height >= 44, 'hoc.start-today-lesson height must be >= 44px');
      tapTargetHeights['hoc.start-today-lesson'] = Math.round(startBtnBox.height);

      // Verify 3 Daily Micro-Quests & ETHNIC_MINORITY unit priority order on map (Unit 1 = 6 Tones, Unit 2 = Final Consonants)
      await page.getByTestId('hoc.daily-quests').waitFor({ state: 'visible' });
      const hocMapText = await page.getByTestId('hoc.map.root').innerText();
      assert.equal(hocMapText.includes('Leitner'), false, 'Child /hoc surface must contain 0 "Leitner" jargon');
      await page.getByTestId('hoc.unit.unit-ethnic-1-tones').waitFor({ state: 'visible' });
      await page.getByTestId('hoc.unit.unit-ethnic-2-coda').waitFor({ state: 'visible' });

      // Verify live API GET /children/:id/daily-path enforces LISTEN_SELECT before every minimal-pair speaking turn
      const initialEthnicPathRes = await fetch(`${API_BASE}/children/${ethnicChild.id}/daily-path`, {
        headers: { Authorization: `Bearer ${capturedAuthToken}` },
      });
      assert.equal(initialEthnicPathRes.status, 200);
      const initialEthnicPath = DailyPathResponse.parse(await initialEthnicPathRes.json());
      assert.equal(initialEthnicPath.learnerProfile, 'ETHNIC_MINORITY');
      assert.equal(initialEthnicPath.todayLesson.turns.length, 8);
      assert.equal(initialEthnicPath.todayLesson.turns[0]?.turnKind, 'LISTEN_SELECT');
      for (let i = 0; i < initialEthnicPath.todayLesson.turns.length; i += 1) {
        const t = initialEthnicPath.todayLesson.turns[i]!;
        if (t.turnKind !== 'LISTEN_SELECT' && t.exercise.minimalPairText) {
          assert.ok(i > 0 && initialEthnicPath.todayLesson.turns[i - 1]?.turnKind === 'LISTEN_SELECT');
        }
      }

      // v2.7.0: Verify O(E + S) 12-slot GET /children/:id/recommendations & POST /ai/filter-suggest shorthand/coda intelligence
      const recRes = await fetch(`${API_BASE}/children/${ethnicChild.id}/recommendations`, {
        headers: { Authorization: `Bearer ${capturedAuthToken}` },
        signal: AbortSignal.timeout(10_000),
      });
      assert.equal(recRes.status, 200, `Expected HTTP 200 on /recommendations, got ${recRes.status}`);
      const parsedRec = RecommendationResponse.parse(await recRes.json());
      assert.equal(parsedRec.items.length, 12, `Expected 12-slot recommendation schedule, got ${parsedRec.items.length}`);

      const suggestToneRes = await fetch(`${API_BASE}/ai/filter-suggest`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${capturedAuthToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ query: 'cặp hỏi ngã' }),
        signal: AbortSignal.timeout(10_000),
      });
      assert.ok(
        suggestToneRes.ok,
        `Expected 2xx on POST /ai/filter-suggest ("cặp hỏi ngã"), got ${suggestToneRes.status}`,
      );
      const parsedToneSuggest = AiFilterSuggestResponse.parse(await suggestToneRes.json());
      assert.equal(parsedToneSuggest.filters.tone, 'hỏi');

      const suggestCodaRes = await fetch(`${API_BASE}/ai/filter-suggest`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${capturedAuthToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ query: 'âm cuối -n/-ng' }),
        signal: AbortSignal.timeout(10_000),
      });
      assert.ok(
        suggestCodaRes.ok,
        `Expected 2xx on POST /ai/filter-suggest ("âm cuối -n/-ng"), got ${suggestCodaRes.status}`,
      );
      AiFilterSuggestResponse.parse(await suggestCodaRes.json());

      // Verify real POST /v1/children/:id/pronunciation-score backed by Python wav2vec2-vi-north-pron-v2 ONNX
      const livePronScoreRes = await fetch(
        `${API_BASE}/children/${ethnicChild.id}/pronunciation-score?targetText=${encodeURIComponent('lá')}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${capturedAuthToken}`,
            'Content-Type': 'audio/wav',
          },
          body: new Uint8Array(laWavBytes),
        },
      );
      assert.ok(livePronScoreRes.ok, `Expected 2xx on /pronunciation-score, got ${livePronScoreRes.status}`);
      const livePronScore = PronunciationScoreResponse.parse(await livePronScoreRes.json());
      assert.equal(livePronScore.modelId, 'wav2vec2-vi-north-pron-v2');
      assert.equal(livePronScore.overallVerdict, 'CORRECT');
      assert.equal(livePronScore.syllables.length, 1);

      // Verify All-5-Games Primary-ONNX POST /v1/children/:id/game-voice-turn?game=G1&targetText=lá
      const liveGameTurnRes = await fetch(
        `${API_BASE}/children/${ethnicChild.id}/game-voice-turn?game=G1&targetText=${encodeURIComponent('lá')}&foilText=${encodeURIComponent('ná')}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${capturedAuthToken}`,
            'Content-Type': 'audio/wav',
          },
          body: new Uint8Array(laWavBytes),
        },
      );
      assert.ok(liveGameTurnRes.ok, `Expected 2xx on /game-voice-turn, got ${liveGameTurnRes.status}`);
      const liveGameTurn = (await liveGameTurnRes.json()) as {
        calibrated?: boolean;
        pronunciationModel?: string;
        outcome?: string;
        focusVerdict?: string;
      };
      assert.equal(liveGameTurn.calibrated, true, 'All-5-Games /game-voice-turn must run primary calibrated ONNX');
      assert.equal(liveGameTurn.pronunciationModel, 'wav2vec2-vi-north-pron-v2');
      assert.equal(liveGameTurn.focusVerdict, 'TARGET_HEARD');

      // Start Today's Lesson on /hoc UI
      await page.getByTestId('hoc.start-today-lesson').click();
      await page.getByTestId('hoc.lesson.player').waitFor({ state: 'visible', timeout: 15_000 });

      // Turn 1: Must be LISTEN_SELECT with Ethnic Step 1 banner and default 0.8x slow mode
      await page.getByTestId('hoc.turn.listen-select').waitFor({ state: 'visible' });
      await page.getByTestId('hoc.listen-select.ethnic-step1').waitFor({ state: 'visible' });
      assert.equal(await page.getByTestId('hoc.speed.slow').getAttribute('aria-pressed'), 'true');

      const listenPlayBox = await page.getByTestId('hoc.listen-select.play-btn').boundingBox();
      assert.ok(listenPlayBox && listenPlayBox.height >= 44, 'hoc.listen-select.play-btn height must be >= 44px');
      tapTargetHeights['hoc.listen-select.play-btn'] = Math.round(listenPlayBox.height);

      const turn0HasMinimalAudio = Boolean(
        initialEthnicPath.todayLesson.turns[0]?.exercise.minimalPairAudio,
      );
      await page.getByTestId('hoc.listen-select.option-target').click();
      await page.getByTestId('hoc.lesson.next-turn-btn').waitFor({ state: 'visible' });
      // v2.3.0: Verify 1-tap minimal-pair ear-training button when minimalPairAudio is available
      if (turn0HasMinimalAudio) {
        const comparePairBtn = page.getByTestId('hoc.listen-select.compare-pair');
        await comparePairBtn.waitFor({ state: 'visible' });
        const cmpBox = await comparePairBtn.boundingBox();
        assert.ok(cmpBox && cmpBox.height >= 44, 'hoc.listen-select.compare-pair height must be >= 44px');
      }
      await page.getByTestId('hoc.lesson.next-turn-btn').click();

      // Turn 2: Speaking turn with Ethnic Step 2 banner -> trigger syllable feedback + SVG guides
      await page.getByTestId('hoc.speak.ethnic-step2').waitFor({ state: 'visible', timeout: 10_000 });
      const recordBtnBox = await page.getByTestId('hoc.speak.record-btn').boundingBox();
      assert.ok(recordBtnBox && recordBtnBox.height >= 44, 'hoc.speak.record-btn height must be >= 44px');
      tapTargetHeights['hoc.speak.record-btn'] = Math.round(recordBtnBox.height);

      await page.evaluate(async () => {
        await window.__SPEAKUP_TEST_DAILY_LESSON__?.completeCurrentTurn('CONFUSED');
      });

      await page.getByTestId('hoc.syllable-feedback').waitFor({ state: 'visible', timeout: 10_000 });
      await page.getByTestId('hoc.syllable.0.initial').waitFor({ state: 'visible' });
      await page.getByTestId('hoc.syllable.0.rime').waitFor({ state: 'visible' });
      await page.getByTestId('hoc.syllable.0.tone').waitFor({ state: 'visible' });
      // v2.3.0: Verify school-orthography G2P display (0 raw "∅" or "d_" G2P code leaks on /hoc)
      const syllableFeedbackText = await page.getByTestId('hoc.syllable-feedback').innerText();
      assert.equal(
        syllableFeedbackText.includes('∅') || syllableFeedbackText.includes('d_'),
        false,
        `Expected 0 raw G2P codes ("∅" / "d_") on /hoc syllable feedback, got: ${syllableFeedbackText}`,
      );
      assert.equal(
        syllableFeedbackText.includes('%'),
        false,
        'Child /hoc syllable feedback must contain 0 "%" characters',
      );
      await page.getByTestId('hoc.ethnic.l1-select').waitFor({ state: 'visible' });
      await page.getByTestId('hoc.ethnic.l1-select').selectOption('hmong_dao');
      await page.getByTestId('hoc.ethnic.l1-tip').waitFor({ state: 'visible' });
      const secondaryDisclosure = page.getByTestId('hoc.guide.secondary-disclosure');
      if ((await secondaryDisclosure.count()) > 0) {
        const isOpen = await secondaryDisclosure.evaluate(el => (el as HTMLDetailsElement).open);
        if (!isOpen) {
          await secondaryDisclosure.locator('summary').click();
        }
      }
      await page.getByTestId('hoc.guide.tone-curve').waitFor({ state: 'visible' });
      await page.getByTestId('hoc.guide.final-consonant').waitFor({ state: 'visible' });
      const feedbackPanel = page.getByTestId('hoc.syllable-feedback');
      await feedbackPanel.getByTestId('hoc.mirror.panel').waitFor({ state: 'visible' });
      const mirrorPrivacyText = await feedbackPanel.getByTestId('hoc.mirror.privacy-note').innerText();
      assert.ok(
        mirrorPrivacyText.includes('Gương khẩu hình tại máy'),
        `Expected local privacy mirror note on /hoc, got: ${mirrorPrivacyText}`,
      );
      await feedbackPanel.getByTestId('hoc.articulation.contrast-toggle').waitFor({ state: 'visible' });

      // Screenshot #2: /hoc lesson turn showing 3-part color-coded syllable feedback + tone curve + final-consonant mouth guide
      await page.evaluate(() => window.scrollTo(0, 0));
      await sleep(120);
      await page.screenshot({
        path: join(SCREENSHOT_DIR, 'e2e_02_hoc_ethnic_syllable_feedback.png'),
        fullPage: true,
      });

      // Advance from Turn 2 and complete the full 8-turn daily lesson
      await page.getByTestId('hoc.lesson.next-turn-btn').click();
      await page.evaluate(async () => {
        await window.__SPEAKUP_TEST_DAILY_LESSON__?.completeAllTurns('CORRECT');
      });

      await page.getByTestId('hoc.lesson.celebration').waitFor({ state: 'visible', timeout: 15_000 });
      const celebrationStreakText = await page.getByTestId('hoc.celebration.streak').innerText();
      assert.match(celebrationStreakText, /[1-9]\d*\s+ngày liên tiếp/);
      await page.getByTestId('hoc.celebration.mistake-repair-card').waitFor({ state: 'visible' });
      await page.getByTestId('hoc.celebration.start-repair-btn').waitFor({ state: 'visible' });

      // Return to /hoc map and verify goalMet === true & streakDays >= 1 in UI and PostgreSQL API
      await page.getByTestId('hoc.celebration.back-to-map').click();
      await page.getByTestId('hoc.map.root').waitFor({ state: 'visible', timeout: 15_000 });

      const completedPathRes = await fetch(`${API_BASE}/children/${ethnicChild.id}/daily-path`, {
        headers: { Authorization: `Bearer ${capturedAuthToken}` },
      });
      assert.equal(completedPathRes.status, 200);
      const completedPath = DailyPathResponse.parse(await completedPathRes.json());
      assert.equal(completedPath.goalMet, true, 'Expected goalMet === true after completing daily lesson');
      assert.ok(completedPath.streakDays >= 1, `Expected streakDays >= 1, got ${completedPath.streakDays}`);

      await page
        .locator('[data-testid="hoc.habit.streak"]', { hasText: `${completedPath.streakDays} ngày liên tiếp` })
        .waitFor({ state: 'visible', timeout: 10_000 });

      // Screenshot #1: /hoc winding Duolingo-style path map + daily goal ring + streak
      await page.evaluate(() => window.scrollTo(0, 0));
      await sleep(150);
      await page.screenshot({
        path: join(SCREENSHOT_DIR, 'e2e_01_hoc_daily_path.png'),
        clip: { x: 0, y: 0, width: 1440, height: 1320 },
      });
      console.log(
        `[e2e:flow2] PASS — Completed full ETHNIC_MINORITY daily lesson (goalMet=${completedPath.goalMet}, streakDays=${completedPath.streakDays}, todayXp=${completedPath.todayXp}).`,
      );

      // =======================================================================
      // FLOW 3: "Mưa chữ" /mua-chu 60fps Canvas Game -> HiDPI, Pause Freeze,
      //         Slow 0.8x, Real WAV Live ONNX /pronunciation-quick CORRECT Burst + Daily XP,
      //         and CONFUSED Minimal-Pair Hint with 0 XP Penalty
      // =======================================================================
      console.log('[e2e:flow3] Testing /mua-chu 60fps WordRain Canvas, Pause freeze, Slow 0.8x, live ONNX WAV burst, and 0-penalty CONFUSED hint...');
      await page.getByTestId('hoc.habit.word-rain-link').click();
      await page.getByTestId('word-rain.root').waitFor({ state: 'visible', timeout: 15_000 });

      // Verify primary child button tap target heights on /mua-chu (incl. v2.0 SFX toggle & v2.4.0 0,8x warm-up preview)
      for (const tid of [
        'word-rain.start-btn',
        'word-rain.slow-toggle',
        'word-rain.pause-toggle',
        'word-rain.sfx-toggle',
        'word-rain.warmup-preview-btn',
      ] as const) {
        const box = await page.getByTestId(tid).boundingBox();
        assert.ok(box && box.height >= 44, `${tid} height must be >= 44px`);
        tapTargetHeights[tid] = Math.round(box.height);
      }
      const wrWarmupText = await page.getByTestId('word-rain.warmup-preview-btn').innerText();
      assert.ok(
        wrWarmupText.includes('Nghe khởi động 0,8×:'),
        `Expected 0,8x warm-up preview label on /mua-chu, got: ${wrWarmupText}`,
      );

      // Assert HiDPI Canvas backing store (760*2 x 500*2 at deviceScaleFactor=2)
      const canvasDims = await page.getByTestId('word-rain.canvas').evaluate((el: HTMLCanvasElement) => ({
        width: el.width,
        height: el.height,
        cssWidth: Math.round(el.getBoundingClientRect().width),
      }));
      assert.equal(canvasDims.width, 1520, 'WordRain Canvas must render at HiDPI width 1520 (760 * 2)');
      assert.equal(canvasDims.height, 1000, 'WordRain Canvas must render at HiDPI height 1000 (500 * 2)');
      assert.ok(canvasDims.cssWidth > 300);

      // Verify cross-route activeChildId persistence from /hoc (ethnicChild) -> /mua-chu, then switch to northChild
      const childSelect = page.getByTestId('mua-chu.child-select');
      await childSelect.waitFor({ state: 'visible', timeout: 10_000 });
      assert.equal(
        await childSelect.inputValue(),
        ethnicChild.id,
        'Expected /mua-chu to preserve activeChildId (ethnicChild) selected on /hoc',
      );
      await childSelect.selectOption(northChild.id);
      const wordRainChildId = northChild.id;
      const beforeWrPath = DailyPathResponse.parse(
        await (
          await fetch(`${API_BASE}/children/${wordRainChildId}/daily-path`, {
            headers: { Authorization: `Bearer ${capturedAuthToken}` },
          })
        ).json(),
      );

      // Select L/N group + Tier 2 (spawns "nón", then "lá") & toggle Chậm 0,8×
      await page.getByTestId('word-rain.group.L_N').click();
      await page.getByTestId('word-rain.level.2').click();
      await page.getByTestId('word-rain.slow-toggle').click();
      assert.equal(await page.getByTestId('word-rain.slow-toggle').getAttribute('aria-pressed'), 'true');

      // Start 90s round (v2.4.0: warm-up preview auto-disables while gameplay round is active)
      await page.getByTestId('word-rain.start-btn').click();
      assert.equal(await page.getByTestId('word-rain.warmup-preview-btn').isDisabled(), true);
      await sleep(2200); // Allow both "nón" (card 1) and "lá" (card 2) to be falling on the sky stage!

      // Screenshot #3: /mua-chu active 60fps WordRain Canvas with falling cards & HUD
      await page.evaluate(() => window.scrollTo(0, 0));
      await sleep(80);
      await page.screenshot({
        path: join(SCREENSHOT_DIR, 'e2e_03_mua_chu_word_rain.png'),
        fullPage: true,
      });
      console.log('[e2e:flow3] Captured e2e_03_mua_chu_word_rain.png; testing Pause freeze invariant...');

      // Test Tạm dừng (Pause Freeze Invariant: cards & timer freeze with 0 drift!)
      await page.getByTestId('word-rain.pause-toggle').click();
      await page.getByTestId('word-rain.paused-overlay').waitFor({ state: 'visible', timeout: 5_000 });
      // Allow 2 animation frames for the Paused state & muted VAD waveform bars to paint once
      await sleep(80);
      await page.evaluate(
        () =>
          new Promise<void>(r => {
            let settled = false;
            const finish = () => {
              if (settled) return;
              settled = true;
              r();
            };
            setTimeout(finish, 400);
            requestAnimationFrame(() => requestAnimationFrame(finish));
          }),
      );
      const snapPaused1 = await page.evaluate(() => {
        const c = document.querySelector('[data-testid="word-rain.canvas"]') as HTMLCanvasElement;
        const t = document.querySelector('[data-testid="word-rain.timer"]')?.textContent ?? '';
        const st = window.__SPEAKUP_TEST_WORD_RAIN__?.getState?.();
        return { dataUrl: c.toDataURL(), timer: t, state: st };
      });
      await sleep(450);
      const snapPaused2 = await page.evaluate(() => {
        const c = document.querySelector('[data-testid="word-rain.canvas"]') as HTMLCanvasElement;
        const t = document.querySelector('[data-testid="word-rain.timer"]')?.textContent ?? '';
        const st = window.__SPEAKUP_TEST_WORD_RAIN__?.getState?.();
        return { dataUrl: c.toDataURL(), timer: t, state: st };
      });
      assert.ok(snapPaused1.state && snapPaused2.state);
      assert.equal(snapPaused1.state.phase, 'Paused');
      assert.deepEqual(
        snapPaused1.state.cards,
        snapPaused2.state.cards,
        'Falling card coordinates must freeze with 0 sub-pixel drift while Paused',
      );
      assert.equal(
        snapPaused1.state.remainingMs,
        snapPaused2.state.remainingMs,
        'Remaining milliseconds must freeze with 0 drift while Paused',
      );
      assert.equal(
        createHash('sha256').update(snapPaused1.dataUrl).digest('hex'),
        createHash('sha256').update(snapPaused2.dataUrl).digest('hex'),
        'Falling cards on WordRain Canvas must freeze completely with 0 pixel drift while Paused',
      );
      assert.equal(snapPaused1.timer, snapPaused2.timer, 'WordRain countdown timer must freeze while Paused');
      console.log('[e2e:flow3] Pause freeze 0-drift verified; resuming round...');

      // Resume round
      await page.getByTestId('word-rain.resume-btn').click();
      await page.getByTestId('word-rain.paused-overlay').waitFor({ state: 'hidden', timeout: 5_000 });
      await sleep(120);

      // Ensure both "nón" and "lá" are actively falling before live ONNX WAV injection
      const waitCardsDeadline = Date.now() + 5_000;
      while (Date.now() < waitCardsDeadline) {
        const hasLa = await page.evaluate(() => {
          const st = window.__SPEAKUP_TEST_WORD_RAIN__?.getState?.();
          return Boolean(st && st.phase === 'Falling' && st.cards.some(c => c.word === 'lá'));
        });
        if (hasLa) break;
        await sleep(80);
      }
      console.log('[e2e:flow3] Injecting la.wav for live ONNX /pronunciation-quick scoring...');

      // Test CORRECT turn using real WAV (la.wav) scored live through /v1/children/:id/pronunciation-quick -> ONNX!
      let quickHttpStatus: number | null = null;
      let quickRequestStartedUrl: string | null = null;
      const quickResponsePromise = new Promise<void>((resolveQuick, rejectQuick) => {
        const cleanupQuick = () => {
          clearTimeout(quickTimeout);
          page.off('request', onQuickReq);
          page.off('requestfailed', onQuickReqFailed);
          page.off('response', onQuickRes);
        };
        const quickTimeout = setTimeout(() => {
          cleanupQuick();
          const msg = `Timed out (15s) waiting for POST /pronunciation-quick response (startedUrl=${quickRequestStartedUrl ?? 'none'})`;
          console.error(`[e2e:flow3:timeout] ${msg}`);
          rejectQuick(new Error(msg));
        }, 15_000);
        const onQuickReq = (req: import('playwright-core').Request) => {
          if (req.url().includes('/pronunciation-quick') && req.method() === 'POST') {
            quickRequestStartedUrl = req.url();
          }
        };
        const onQuickReqFailed = (req: import('playwright-core').Request) => {
          if (req.url().includes('/pronunciation-quick') && req.method() === 'POST') {
            cleanupQuick();
            const msg = `POST ${req.url()} failed before response: ${req.failure()?.errorText ?? 'unknown network error'}`;
            console.error(`[e2e:flow3:reqfailed] ${msg}`);
            rejectQuick(new Error(msg));
          }
        };
        const onQuickRes = (res: import('playwright-core').Response) => {
          if (res.url().includes('/pronunciation-quick') && res.request().method() === 'POST') {
            quickHttpStatus = res.status();
            cleanupQuick();
            resolveQuick();
          }
        };
        page.on('request', onQuickReq);
        page.on('requestfailed', onQuickReqFailed);
        page.on('response', onQuickRes);
      });

      const laWavBase64 = laWavBytes.toString('base64');
      type QuickObservedPayload = { status: number; modelId: string; verdict: string };
      const [, quickApiObserved] = await Promise.all([
        quickResponsePromise,
        page.evaluate(async (b64: string): Promise<QuickObservedPayload | null> => {
          let captured = null as QuickObservedPayload | null;
          const origFetch = window.fetch.bind(window);
          window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
            const url =
              typeof input === 'string'
                ? input
                : input instanceof URL
                  ? input.toString()
                  : input.url;
            const method = (init?.method ?? 'GET').toUpperCase();
            const res = await origFetch(input, init);
            if (url.includes('/pronunciation-quick') && method === 'POST') {
              const json = (await res
                .clone()
                .json()
                .catch(() => ({}))) as Record<string, unknown>;
              captured = {
                status: res.status,
                modelId: String(json.modelId ?? ''),
                verdict: String(json.overallVerdict ?? ''),
              };
            }
            return res;
          }) as typeof window.fetch;
          try {
            const bin = atob(b64);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i += 1) {
              bytes[i] = bin.charCodeAt(i);
            }
            const blob = new Blob([bytes], { type: 'audio/wav' });
            await window.__SPEAKUP_TEST_WORD_RAIN__?.injectWavBlob?.(blob);
          } finally {
            window.fetch = origFetch;
          }
          return captured;
        }, laWavBase64),
      ]);
      assert.ok(
        quickApiObserved && quickHttpStatus !== null,
        'WordRain must call live /pronunciation-quick endpoint',
      );
      const observedQuick = quickApiObserved;
      assert.ok(
        observedQuick.status === 200 || observedQuick.status === 201,
        `Expected 200/201 from /pronunciation-quick, got ${observedQuick.status}`,
      );
      assert.equal(observedQuick.modelId, 'wav2vec2-vi-north-pron-v2');
      assert.equal(observedQuick.verdict, 'CORRECT');

      // Verify card burst incremented WordRain XP to +10 XP
      await page
        .locator('[data-testid="word-rain.xp"]', { hasText: '+10 XP' })
        .waitFor({ state: 'visible', timeout: 5_000 });

      // Test CONFUSED minimal-pair turn ("lón" while "nón" is falling) -> hint surfaces & XP is NOT deducted (+10 XP preserved!)
      const waitNonDeadline = Date.now() + 5_000;
      while (Date.now() < waitNonDeadline) {
        const hasNon = await page.evaluate(() => {
          const st = window.__SPEAKUP_TEST_WORD_RAIN__?.getState?.();
          return Boolean(st && st.cards.some(c => c.word === 'nón'));
        });
        if (hasNon) break;
        await sleep(80);
      }
      await page.evaluate(() => {
        window.__SPEAKUP_TEST_WORD_RAIN__?.injectTranscript?.('lón');
      });
      await page.getByTestId('word-rain.hint-banner').waitFor({ state: 'visible', timeout: 5_000 });
      const hintText = await page.getByTestId('word-rain.hint-banner').innerText();
      assert.ok(hintText.includes('nón'), `Expected articulatory hint for "nón", got: ${hintText}`);
      const xpAfterConfused = await page.getByTestId('word-rain.xp').innerText();
      assert.equal(xpAfterConfused.trim(), '+10 XP', 'CONFUSED turn must apply 0 XP penalty (XP remains +10 XP)');

      // Poll async /daily-turn persistence to PostgreSQL (bounded 5s deadline)
      let afterWrPath = beforeWrPath;
      const wrXpDeadline = Date.now() + 5_000;
      while (Date.now() < wrXpDeadline) {
        afterWrPath = DailyPathResponse.parse(
          await (
            await fetch(`${API_BASE}/children/${wordRainChildId}/daily-path`, {
              headers: { Authorization: `Bearer ${capturedAuthToken}` },
              signal: AbortSignal.timeout(10_000),
            })
          ).json(),
        );
        if (afterWrPath.todayXp >= beforeWrPath.todayXp + 10) break;
        await sleep(200);
      }
      assert.ok(
        afterWrPath.todayXp >= beforeWrPath.todayXp + 10,
        `Expected daily goal todayXp to increase by >= 10 after WordRain burst (before=${beforeWrPath.todayXp}, after=${afterWrPath.todayXp})`,
      );

      console.log('[e2e:flow3] Verifying live /pronunciation-quick CONFUSED on ca.wav vs ["cát"]...');
      // Also verify real WAV minimal-pair CONFUSED response from live /pronunciation-quick (ca.wav against ["cát"])
      const liveConfusedQuickRes = await fetch(
        `${API_BASE}/children/${wordRainChildId}/pronunciation-quick?candidates=${encodeURIComponent(JSON.stringify(['cát']))}`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${capturedAuthToken}`,
            'Content-Type': 'audio/wav',
          },
          body: new Uint8Array(caWavBytes),
          signal: AbortSignal.timeout(15_000),
        },
      );
      assert.ok(liveConfusedQuickRes.ok, `Expected 2xx on /pronunciation-quick, got ${liveConfusedQuickRes.status}`);
      const liveConfusedQuick = PronunciationScoreResponse.parse(await liveConfusedQuickRes.json());
      assert.equal(liveConfusedQuick.modelId, 'wav2vec2-vi-north-pron-v2');
      assert.equal(liveConfusedQuick.overallVerdict, 'CONFUSED');
      console.log(
        `[e2e:flow3] PASS — HiDPI 1520x1000, Pause freeze 0-drift, Slow 0.8x, live ONNX /pronunciation-quick CORRECT (+10 XP -> dailyPath todayXp=${afterWrPath.todayXp}) & 0-penalty CONFUSED hint verified.`,
      );

      // =======================================================================
      // FLOW 4: Guardian Dashboard /phu-huynh -> Weekly Chart, 4 Mastery Levels
      //         with 0 '%', Ethnic Minority Separate Tone & Final-Consonant Progress
      // =======================================================================
      console.log('[e2e:flow4] Verifying /phu-huynh Guardian Dashboard weekly chart, 4 mastery levels (0 "%"), and Tone/Final-Consonant split...');
      // Enrich ethnicChild Leitner boxes across distinct phonological groups so all 4 mastery tiers
      // (Chưa luyện, Đang luyện, Cần ôn, Đã vững) are simultaneously populated from real PostgreSQL records!
      const catalogRows = await db.exercise.findMany({
        where: { approved: true, enabled: true },
        select: { id: true, targetText: true, phonologicalPair: true },
        take: 300,
      });
      const toneExercises = catalogRows.filter(
        r => r.phonologicalPair === 'hỏi/ngã' || r.phonologicalPair === 'tone',
      );
      const codaExercise = catalogRows.find(
        r => r.phonologicalPair === 't/c' || r.phonologicalPair === 'n/ng' || r.phonologicalPair === 'm/p',
      );
      const lnExercise = catalogRows.find(r => r.phonologicalPair === 'l/n');

      for (const tex of toneExercises.slice(0, 3)) {
        for (let rep = 0; rep < 2; rep += 1) {
          await fetch(`${API_BASE}/children/${ethnicChild.id}/daily-turn`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${capturedAuthToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              exerciseId: tex.id,
              verdict: 'CORRECT',
              durationSeconds: 60,
              xpEarned: 15,
              source: 'DAILY_LESSON',
            }),
          });
        }
      }
      if (lnExercise) {
        await fetch(`${API_BASE}/children/${ethnicChild.id}/daily-turn`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${capturedAuthToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            exerciseId: lnExercise.id,
            verdict: 'CORRECT',
            durationSeconds: 45,
            xpEarned: 10,
            source: 'DAILY_LESSON',
          }),
        });
      }
      if (codaExercise) {
        await fetch(`${API_BASE}/children/${ethnicChild.id}/daily-turn`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${capturedAuthToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            exerciseId: codaExercise.id,
            verdict: 'CONFUSED',
            durationSeconds: 45,
            xpEarned: 5,
            confusedGroup: codaExercise.phonologicalPair ?? 'final_coda',
            source: 'DAILY_LESSON',
          }),
        });
      }

      // Navigate via SPA Link from /mua-chu -> /phu-huynh
      await page.getByTestId('app.header.nav-phu-huynh').click();
      await page.getByTestId('phu-huynh.daily-overview').waitFor({ state: 'visible', timeout: 15_000 });
      // Wait for initial bootstrap fetch to settle, then select ethnicChild explicitly
      await page
        .locator('[data-testid="phu-huynh.save-profile-btn"]:not([disabled])')
        .waitFor({ state: 'visible', timeout: 15_000 });
      await page.getByTestId('phu-huynh.child-select').selectOption(ethnicChild.id);
      await page.getByTestId('phu-huynh.ethnic-minority-split').waitFor({ state: 'visible', timeout: 15_000 });
      await page
        .locator('[data-testid="phu-huynh.tone-progress-card"] .ph-badge', { hasText: 'Đã vững' })
        .waitFor({ state: 'visible', timeout: 15_000 });
      await page
        .locator('[data-testid="phu-huynh.streak-card"]', { hasText: /[1-9]\d*\s+ngày liên tiếp/ })
        .waitFor({ state: 'visible', timeout: 15_000 });
      await sleep(150);

      await page.getByTestId('phu-huynh.goal-ring').waitFor({ state: 'visible' });
      const guardianStreakText = await page.getByTestId('phu-huynh.streak-card').innerText();
      assert.match(guardianStreakText, /[1-9]\d*\s+ngày liên tiếp/);

      const barCount = await page.locator('[data-testid="phu-huynh.weekly-bar-chart"] rect.ph-chart-bar').count();
      assert.equal(barCount, 7, 'Expected 7 daily bars in /phu-huynh weekly chart');

      // v2.3.0: Verify qualitative 7-day habit & memory basket summary card (0 "%", 0 "dân tộc")
      const weeklyHabitSummary = page.getByTestId('phu-huynh.weekly-habit-summary');
      await weeklyHabitSummary.waitFor({ state: 'visible' });
      const weeklyHabitText = await weeklyHabitSummary.innerText();
      assert.ok(
        weeklyHabitText.includes('Nhịp đồng hành 7 ngày') &&
          weeklyHabitText.includes('Giỏ thẻ nhớ lâu'),
        `Expected qualitative 7-day habit & memory basket summary on /phu-huynh, got: ${weeklyHabitText}`,
      );
      assert.equal(
        weeklyHabitText.includes('%'),
        false,
        'phu-huynh.weekly-habit-summary must contain 0 "%" characters',
      );
      assert.equal(
        weeklyHabitText.toLocaleLowerCase('vi-VN').includes('dân tộc'),
        false,
        'phu-huynh.weekly-habit-summary must contain 0 "dân tộc" labels',
      );

      await page.getByTestId('phu-huynh.tone-progress-card').waitFor({ state: 'visible' });
      await page.getByTestId('phu-huynh.final-consonant-progress-card').waitFor({ state: 'visible' });
      await page.getByTestId('phu-huynh.tonight-card').waitFor({ state: 'visible' });
      // v2.2.0: Verify 1-tap Northern reference audio controls on Tonight 5-Minute Card
      for (const tid of [
        'phu-huynh.tonight-play.0',
        'phu-huynh.tonight-play.1',
        'phu-huynh.tonight-play-pair',
        'phu-huynh.tonight-speed-toggle',
      ] as const) {
        await page.getByTestId(tid).waitFor({ state: 'visible' });
        const tBox = await page.getByTestId(tid).boundingBox();
        assert.ok(tBox && tBox.height >= 44, `Expected ${tid} height >= 44px, got ${tBox?.height}`);
      }
      assert.equal(
        await page.getByTestId('phu-huynh.tonight-speed-toggle').getAttribute('aria-pressed'),
        'true',
        'Expected Tonight reference audio speed to default to 0,8× (aria-pressed="true") for ETHNIC_MINORITY child',
      );
      await page.getByTestId('phu-huynh.tonight-speed-toggle').click();
      assert.equal(
        await page.getByTestId('phu-huynh.tonight-speed-toggle').getAttribute('aria-pressed'),
        'false',
      );
      await page.getByTestId('phu-huynh.tonight-speed-toggle').click();
      const a4Disclosure = page.getByTestId('phu-huynh.a4-disclosure');
      await a4Disclosure.waitFor({ state: 'visible' });
      assert.equal(
        await a4Disclosure.evaluate(el => (el as HTMLDetailsElement).open),
        false,
        'Expected phu-huynh.a4-disclosure to be collapsed on screen by default',
      );
      const a4RawText = await page
        .getByTestId('phu-huynh.a4-print-sheet')
        .evaluate(el => el.textContent ?? '');
      assert.equal(
        a4RawText.includes(ethnicChild.nickname),
        false,
        'A4 printable sheet must contain 0 child nickname PII',
      );
      assert.equal(
        a4RawText.toLocaleLowerCase('vi-VN').includes('dân tộc'),
        false,
        'A4 printable sheet must contain 0 sensitive ethnic-origin labels',
      );

      const masterySectionText = await page.getByTestId('phu-huynh.phoneme-mastery-section').innerText();
      for (const requiredLabel of ['Chưa luyện', 'Đang luyện', 'Cần ôn', 'Đã vững']) {
        assert.ok(
          masterySectionText.includes(requiredLabel),
          `Expected Vietnamese mastery label "${requiredLabel}" in /phu-huynh mastery section`,
        );
      }
      assert.equal(
        masterySectionText.includes('%'),
        false,
        '/phu-huynh mastery grid must contain 0 "%" characters',
      );
      const entirePhuHuynhText = await page.getByTestId('phu-huynh.page').innerText();
      assert.equal(
        entirePhuHuynhText.includes('%'),
        false,
        'Entire /phu-huynh page must contain 0 "%" characters',
      );

      // Screenshot #4: /phu-huynh Guardian dashboard showing weekly chart, 4 mastery levels & Tone/Final-Consonant split
      await page.evaluate(() => window.scrollTo(0, 0));
      await sleep(120);
      await page.screenshot({
        path: join(SCREENSHOT_DIR, 'e2e_04_phu_huynh_progress.png'),
        fullPage: true,
      });

      // =======================================================================
      // FLOW 4B (v1.2.0): adult-dark Contrast, 7-8yo Consent Revoke/Re-Enable,
      //                   /library -> /hoc Bridge & /voice-lab Live ONNX 3-Part Syllables
      // =======================================================================
      console.log('[e2e:flow4b] Verifying adult-dark WCAG contrast, 7-8yo consent revoke/re-enable, /library -> /hoc bridge, and /voice-lab ONNX 3-part breakdown...');
      const phDarkContrast = await page.evaluate(() => {
        document.documentElement.dataset.theme = 'adult-dark';
        const btn = document.querySelector('[data-testid="phu-huynh.save-profile-btn"]') as HTMLElement | null;
        if (!btn) return 0;
        const st = getComputedStyle(btn);
        const parseRgb = (s: string) => {
          const m = s.match(/(\d+(?:\.\d+)?)/g);
          return m ? [Number(m[0]), Number(m[1]), Number(m[2])] : [0, 0, 0];
        };
        const lum = (rgb: number[]) => {
          const chan = (v: number) => {
            const c = v / 255;
            return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
          };
          return 0.2126 * chan(rgb[0]!) + 0.7152 * chan(rgb[1]!) + 0.0722 * chan(rgb[2]!);
        };
        const l1 = lum(parseRgb(st.color));
        const l2 = lum(parseRgb(st.backgroundColor));
        delete document.documentElement.dataset.theme;
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      });
      assert.ok(
        phDarkContrast >= 4.5,
        `Expected >= 4.5:1 WCAG AA contrast on /phu-huynh primary button in adult-dark, got ${phDarkContrast.toFixed(2)}`,
      );

      // Verify 1-click Focus Phoneme Pinning on /phu-huynh persists focusPhonemePairs to PostgreSQL
      const pinSxBtn = page.getByTestId('phu-huynh.pin-pair.s/x');
      await pinSxBtn.waitFor({ state: 'visible', timeout: 10_000 });
      await pinSxBtn.click();
      await sleep(300);
      const ethnicAfterPin = await db.childProfile.findUnique({ where: { id: ethnicChild.id } });
      assert.ok(
        Array.isArray(ethnicAfterPin?.focusPhonemePairs) &&
          (ethnicAfterPin.focusPhonemePairs as string[]).includes('s/x'),
        `Expected focusPhonemePairs in PostgreSQL to include pinned "s/x", got ${JSON.stringify(ethnicAfterPin?.focusPhonemePairs)}`,
      );

      // Create 7-8 yo child -> revoke consent -> re-grant consent -> verify GET /daily-path returns 200
      const createDrawerOpen = await page
        .locator('details.ph-create-drawer')
        .evaluate(el => (el as HTMLDetailsElement).open);
      if (!createDrawerOpen) {
        await page.locator('details.ph-create-drawer > summary').click();
      }
      assert.equal(
        await page.getByTestId('phu-huynh.create-child-consent').isChecked(),
        false,
        'Consent checkbox must reset to false after creating a child',
      );
      await page.getByTestId('phu-huynh.create-child-nickname').fill('Bé Tiểu Học');
      await page.getByTestId('phu-huynh.create-child-age').selectOption('7-8');
      await page.getByTestId('phu-huynh.create-child-consent').check();
      await page.getByTestId('phu-huynh.create-child-submit').click();
      await page
        .locator('[data-testid="phu-huynh.child-select"] option', { hasText: 'Bé Tiểu Học' })
        .waitFor({ state: 'attached', timeout: 15_000 });

      const child78Row = await db.childProfile.findFirst({
        where: { guardianId: parentRow.id, nickname: 'Bé Tiểu Học', deletedAt: null },
      });
      assert.ok(child78Row, '7-8yo child must exist in PostgreSQL');
      createdChildIds.push(child78Row.id);

      await page.getByTestId('phu-huynh.child-select').selectOption(child78Row.id);
      await page
        .locator('[data-testid="phu-huynh.toggle-consent-btn"]', { hasText: 'Thu hồi đồng thuận thu âm' })
        .waitFor({ state: 'visible', timeout: 10_000 });
      await page.getByTestId('phu-huynh.toggle-consent-btn').click();
      await page
        .locator('[data-testid="phu-huynh.toggle-consent-btn"]', { hasText: 'Cấp đồng thuận thu âm' })
        .waitFor({ state: 'visible', timeout: 15_000 });
      await page.getByTestId('phu-huynh.toggle-consent-btn').click();
      await page
        .locator('[data-testid="phu-huynh.toggle-consent-btn"]', { hasText: 'Thu hồi đồng thuận thu âm' })
        .waitFor({ state: 'visible', timeout: 15_000 });

      const reenabled78PathRes = await fetch(`${API_BASE}/children/${child78Row.id}/daily-path`, {
        headers: { Authorization: `Bearer ${capturedAuthToken}` },
      });
      assert.equal(
        reenabled78PathRes.status,
        200,
        `Expected 200 on 7-8yo /daily-path after consent re-grant, got ${reenabled78PathRes.status}`,
      );

      // v2.6.0: Verify URL-synced shareable /library filters (?q=la -> hydrates searchInput & renders share-filter-status)
      await page.goto(`${WEB_BASE}/library?q=la`, { waitUntil: 'networkidle' });
      const shareFilterStatus = page.getByTestId('library.share-filter-status');
      await shareFilterStatus.waitFor({ state: 'visible', timeout: 15_000 });
      assert.equal(
        await page.getByTestId('library.search-input').inputValue(),
        'la',
        'Expected /library?q=la to hydrate library.search-input with "la"',
      );
      const shareFilterText = await shareFilterStatus.innerText();
      assert.equal(shareFilterText.includes('%'), false, 'library.share-filter-status must contain 0 "%"');
      assert.equal(
        /\p{Extended_Pictographic}/u.test(shareFilterText),
        false,
        'library.share-filter-status must contain 0 emojis',
      );

      // Verify /library -> /hoc?exerciseId=...&target=... direct 3-part phoneme bridge & v2.5.0 contrast pair + "/" shortcut
      await page.goto(`${WEB_BASE}/library`, { waitUntil: 'networkidle' });
      await page.getByTestId('library.card-grid').waitFor({ state: 'visible', timeout: 15_000 });
      const contrastPairBtn = page.getByTestId('library.play-contrast-pair');
      await contrastPairBtn.waitFor({ state: 'visible', timeout: 10_000 });
      const contrastPairLabel = await contrastPairBtn.innerText();
      assert.ok(
        contrastPairLabel.includes('Nghe đối âm') && !contrastPairLabel.includes('%'),
        `Expected clean "Nghe đối âm" contrast-pair button on /library, got: ${contrastPairLabel}`,
      );
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press('/');
      const focusedTestId = await page.evaluate(
        () => document.activeElement?.getAttribute('data-testid') ?? '',
      );
      assert.equal(
        focusedTestId,
        'library.search-input',
        `Expected "/" shortcut to focus library.search-input, got "${focusedTestId}"`,
      );
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      const firstHocBridge = page.locator('[data-testid^="library.practice-hoc."]').first();
      await firstHocBridge.waitFor({ state: 'visible', timeout: 10_000 });
      await firstHocBridge.click();
      await page.getByTestId('hoc.lesson.player').waitFor({ state: 'visible', timeout: 15_000 });

      // Verify /voice-lab live 3-part ONNX syllable breakdown (wav2vec2-vi-north-pron-v2)
      await page.goto(`${WEB_BASE}/voice-lab`, { waitUntil: 'networkidle' });
      await page.getByTestId('voice-lab.test-sample-asr').waitFor({ state: 'visible', timeout: 15_000 });
      await page.getByTestId('voice-lab.test-sample-asr').click();
      await page.getByTestId('voice-lab.result').waitFor({ state: 'visible', timeout: 20_000 });
      await page.getByTestId('voice-lab.onnx-syllables').waitFor({ state: 'visible', timeout: 10_000 });
      const onnxText = await page.getByTestId('voice-lab.onnx-syllables').innerText();
      assert.ok(
        onnxText.includes('Âm đầu') &&
          onnxText.includes('Thanh') &&
          !onnxText.includes('wav2vec2-vi-north-pron-v2') &&
          !onnxText.includes('∅') &&
          !onnxText.includes('d_') &&
          !onnxText.includes('ăw') &&
          !onnxText.includes('aj'),
        `Expected clean Vietnamese school-orthography 3-part breakdown without raw G2P codes or model ID in /voice-lab, got: ${onnxText}`,
      );
      await page.getByTestId('voice-lab.replay-slow').waitFor({ state: 'visible', timeout: 5_000 });
      await page.getByTestId('voice-lab.replay-slow').click();
      assert.equal(await page.getByTestId('voice-lab.replay-slow').getAttribute('aria-pressed'), 'true');

      await guardianCtx.close();
      console.log('[e2e:flow4] PASS — /phu-huynh Daily Goal ring, Streak, 7-day chart, 4 mastery levels (0 "%"), adult-dark contrast, 7-8yo consent re-grant, /library->/hoc bridge, and /voice-lab ONNX 3-part breakdown verified.');

      // =======================================================================
      // FLOW 5: Real Admin via createOrPromoteAdminAccount -> 2FA OTP Login ->
      //         /quan-tri/thu-mau Voice Sample Studio -> Consent + 16 kHz WAV Upload
      //         across nguoimau_bac_01..03 & 4 reading kinds -> 60/20/20 Export
      // =======================================================================
      console.log('[e2e:flow5] Creating real ADMIN via createOrPromoteAdminAccount, authenticating with 2FA OTP, and testing /quan-tri/thu-mau 16 kHz WAV studio + 60/20/20 export...');
      const adminCreated = await createOrPromoteAdminAccount(db, {
        email: adminEmail,
        password: adminPassword,
        displayName: 'Quản trị viên Kiểm định E2E',
      });
      assert.equal(adminCreated.role, 'ADMIN');
      assert.equal(adminCreated.emailOtpEnabled, true);
      createdUserIds.push(adminCreated.userId);

      const adminCtx = await createCleanContext(browser, {
        viewport: { width: 1440, height: 900 },
        locale: 'vi-VN',
        deviceScaleFactor: 2,
        acceptDownloads: true,
      });
      const adminPage = await adminCtx.newPage();
      attachErrorCollectors(adminPage, 'admin-flow5', consoleErrors, pageErrors);

      let adminToken = '';
      adminPage.on('request', req => {
        const auth = req.headers()['authorization'] ?? '';
        if (req.url().includes('/v1/') && auth.startsWith('Bearer ')) {
          adminToken = auth.slice('Bearer '.length).trim();
        }
      });
      adminPage.on('response', async res => {
        if (
          res.url().includes('/v1/auth/otp/login/verify') &&
          res.request().method() === 'POST' &&
          res.ok()
        ) {
          try {
            const body = (await res.json()) as { accessToken?: string };
            if (body.accessToken) adminToken = body.accessToken;
          } catch {
            // Ignore
          }
        }
      });

      await adminPage.goto(`${WEB_BASE}/workspace`, { waitUntil: 'networkidle' });
      await adminPage.locator('input[name="email"]').fill(adminEmail);
      await adminPage.locator('input[name="password"]').fill(adminPassword);

      const beforeAdminOtpMs = Date.now();
      await adminPage.getByTestId('auth.submit').click();
      await adminPage.getByTestId('auth.otp.container').waitFor({ state: 'visible', timeout: 15_000 });

      const adminOtp = await smtpCatcher.waitForOtp(adminEmail, beforeAdminOtpMs);
      assert.match(adminOtp, /^\d{6}$/, 'Captured admin 2FA OTP must be 6 digits');
      await adminPage.getByTestId('auth.otp.box.0').fill(adminOtp);

      await adminPage.getByTestId('workspace.shortcut.thu-mau').waitFor({ state: 'visible', timeout: 15_000 });
      assert.ok(adminToken.length > 20, 'Admin accessToken must be issued after 2FA OTP');

      // v2.5.0 + v2.6.0: Verify /workspace Content Queue missing-media filter, keyboard triage ("X"), & Operations masked CSV exports
      await adminPage.getByTestId('admin.cms.tab.queue').click();
      const missingMediaBtn = adminPage.getByTestId('admin.filter-missing-media');
      await adminPage
        .locator('[data-testid="admin.filter-missing-media"]:not([disabled])')
        .waitFor({ state: 'visible', timeout: 15_000 });
      assert.ok(
        (await missingMediaBtn.innerText()).includes('Chỉ bài thiếu tranh / âm thanh'),
        'Expected admin.filter-missing-media label on /workspace Content Queue',
      );
      await adminPage.getByTestId('admin.queue-keyboard-hint').waitFor({ state: 'visible', timeout: 10_000 });
      await adminPage.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      assert.equal(await missingMediaBtn.getAttribute('aria-pressed'), 'false');
      await adminPage.keyboard.press('x');
      assert.equal(
        await missingMediaBtn.getAttribute('aria-pressed'),
        'true',
        'Expected pressing "X" outside inputs to toggle admin.filter-missing-media ON',
      );
      await adminPage.keyboard.press('x');
      assert.equal(
        await missingMediaBtn.getAttribute('aria-pressed'),
        'false',
        'Expected pressing "X" again to toggle admin.filter-missing-media OFF',
      );

      await adminPage.getByTestId('admin.cms.tab.ops').click();
      await adminPage.getByTestId('admin.audit-events.export-csv').waitFor({ state: 'visible', timeout: 10_000 });
      await adminPage.getByTestId('admin.email-logs.export-csv').waitFor({ state: 'visible', timeout: 10_000 });
      await adminPage.getByTestId('admin.cms.tab.overview').click();

      // Navigate via SPA Link to /quan-tri/thu-mau
      await adminPage.getByTestId('workspace.shortcut.thu-mau').click();
      await adminPage.getByTestId('thu-mau.step1-consent').waitFor({ state: 'visible', timeout: 15_000 });

      // Assert record button is disabled before consent checkbox is checked
      assert.equal(await adminPage.getByTestId('thu-mau.record-btn').isDisabled(), true);

      // Attach deterministic 16 kHz mono 16-bit PCM WAV capture hook in browser
      await adminPage.evaluate(() => {
        window.__SPEAKUP_TEST_VOICE_SAMPLE__ = {
          durationSeconds: 0.55,
          frequencyHz: 220,
          amplitude: 0.35,
        };
      });

      await adminPage.getByTestId('thu-mau.consent-checkbox').check();
      assert.equal(await adminPage.getByTestId('thu-mau.record-btn').isDisabled(), false);

      // Record & upload 5 16 kHz mono PCM WAV samples across 3 anonymized speakers & all 4 required kinds
      const sampleSpecs = [
        { speakerId: 'nguoimau_bac_01', pairId: 'wp-001', kind: 'dung' },
        { speakerId: 'nguoimau_bac_01', pairId: 'wp-002', kind: 'ngong:l' },
        { speakerId: 'nguoimau_bac_01', pairId: 'wp-068', kind: 'mat_am_cuoi' },
        { speakerId: 'nguoimau_bac_02', pairId: 'wp-076', kind: 'sai_thanh' },
        { speakerId: 'nguoimau_bac_03', pairId: 'wp-089', kind: 'dung' },
      ] as const;

      for (const spec of sampleSpecs) {
        createdVoiceSampleSpeakers.add(spec.speakerId);
        await adminPage.getByTestId('thu-mau.speaker-id-input').fill(spec.speakerId);
        await adminPage.getByTestId('thu-mau.pair-select').selectOption(spec.pairId);
        await adminPage.getByTestId('thu-mau.kind-select').selectOption(spec.kind);

        await adminPage.getByTestId('thu-mau.record-btn').click();
        await adminPage.getByTestId('thu-mau.stop-btn').waitFor({ state: 'visible', timeout: 5_000 });
        await adminPage.getByTestId('thu-mau.stop-btn').click();

        await adminPage.getByTestId('thu-mau.wav-meta').waitFor({ state: 'visible', timeout: 5_000 });
        await adminPage.getByTestId('thu-mau.quality-badge').waitFor({ state: 'visible', timeout: 5_000 });
        const wavMetaText = await adminPage.getByTestId('thu-mau.wav-meta').innerText();
        assert.ok(
          wavMetaText.includes('16000 Hz') && wavMetaText.includes('1 kênh') && wavMetaText.includes('16-bit'),
          `Expected 16000 Hz mono 16-bit WAV metadata, got: ${wavMetaText}`,
        );

        const createdSamplePromise = new Promise<string>((resolveSample, rejectSample) => {
          const cleanupSample = () => {
            clearTimeout(sampleTimer);
            adminPage.off('response', onRes);
            adminPage.off('requestfailed', onFail);
          };
          const sampleTimer = setTimeout(() => {
            cleanupSample();
            rejectSample(
              new Error(
                `Timed out (15s) waiting for POST /v1/admin/voice-samples (${spec.speakerId}/${spec.pairId})`,
              ),
            );
          }, 15_000);
          const onFail = (req: import('playwright-core').Request) => {
            if (req.url().endsWith('/v1/admin/voice-samples') && req.method() === 'POST') {
              cleanupSample();
              rejectSample(
                new Error(
                  `POST /v1/admin/voice-samples failed: ${req.failure()?.errorText ?? 'unknown network error'}`,
                ),
              );
            }
          };
          const onRes = async (res: import('playwright-core').Response) => {
            if (res.url().endsWith('/v1/admin/voice-samples') && res.request().method() === 'POST') {
              adminPage.off('response', onRes);
              adminPage.off('requestfailed', onFail);
              if (res.status() !== 200 && res.status() !== 201) {
                const errText = await Promise.race([res.text().catch(() => ''), sleep(2_000).then(() => '')]);
                cleanupSample();
                rejectSample(
                  new Error(`POST /v1/admin/voice-samples returned HTTP ${res.status()}: ${errText}`),
                );
                return;
              }
              const body = (await Promise.race([
                res.json().catch(() => ({})),
                sleep(2_000).then(() => ({})),
              ])) as { id?: string };
              cleanupSample();
              resolveSample(body.id ?? '');
            }
          };
          adminPage.on('response', onRes);
          adminPage.on('requestfailed', onFail);
        });

        await Promise.all([
          createdSamplePromise,
          adminPage.getByTestId('thu-mau.save-sample-btn').click(),
        ]).then(([savedId]) => {
          if (savedId) createdVoiceSampleIds.push(savedId);
        });
        await adminPage
          .locator('.tm-notice', { hasText: spec.speakerId })
          .waitFor({ state: 'visible', timeout: 10_000 });
        // Verify recorded draft clears cleanly after save so next pair cannot upload stale audio
        assert.equal(await adminPage.getByTestId('thu-mau.wav-meta').count(), 0);
      }

      await adminPage.getByTestId('thu-mau.coverage-100').waitFor({ state: 'visible', timeout: 5_000 });
      const covText = await adminPage.getByTestId('thu-mau.coverage-100').innerText();
      assert.match(covText, /\d+\s*\/\s*100\s*cặp từ đã thu/);

      // v2.4.0: Verify 1-click Batch Session ONNX Self-Consistency Check across all 5 recorded session clips
      const batchVerifyBtn = adminPage.getByTestId('thu-mau.batch-verify-btn');
      await batchVerifyBtn.waitFor({ state: 'visible' });
      assert.equal(await batchVerifyBtn.isDisabled(), false);
      assert.ok((await batchVerifyBtn.innerText()).includes('Hậu kiểm ONNX phiên (5)'));
      await batchVerifyBtn.click();
      const batchVerifySummary = adminPage.getByTestId('thu-mau.batch-verify-summary');
      await batchVerifySummary.waitFor({ state: 'visible', timeout: 20_000 });
      const batchSummaryText = await batchVerifySummary.innerText();
      assert.equal(
        batchSummaryText.includes('%'),
        false,
        'thu-mau.batch-verify-summary must contain 0 "%" characters',
      );

      // v2.2.0: Verify "Nghe mẫu chuẩn Bắc" reference audio button & "Chỉ hiện cặp chưa thu" filter chip
      await adminPage.getByTestId('thu-mau.play-reference-btn').waitFor({ state: 'visible' });
      const unrecBtn = adminPage.getByTestId('thu-mau.filter-unrecorded');
      await unrecBtn.waitFor({ state: 'visible' });
      assert.equal(await unrecBtn.getAttribute('aria-pressed'), 'false');
      const allPairCount = await adminPage.locator('[data-testid="thu-mau.pair-select"] option').count();
      assert.equal(allPairCount, 100, `Expected 100 pair options before filtering, got ${allPairCount}`);
      await unrecBtn.click();
      assert.equal(await unrecBtn.getAttribute('aria-pressed'), 'true');
      const unrecPairCount = await adminPage.locator('[data-testid="thu-mau.pair-select"] option').count();
      assert.ok(
        unrecPairCount > 0 && unrecPairCount <= 95,
        `Expected <= 95 unrecorded pair options after recording 5 pairs, got ${unrecPairCount}`,
      );
      await unrecBtn.click();
      assert.equal(await unrecBtn.getAttribute('aria-pressed'), 'false');

      // v2.3.0: Verify auto-advance toggle (defaults unchecked) & Step 3 speaker filter
      const autoAdvanceToggle = adminPage.getByTestId('thu-mau.auto-advance-toggle');
      await autoAdvanceToggle.waitFor({ state: 'visible' });
      assert.equal(await autoAdvanceToggle.isChecked(), false);
      await autoAdvanceToggle.check();
      assert.equal(await autoAdvanceToggle.isChecked(), true);
      await autoAdvanceToggle.uncheck();
      assert.equal(await autoAdvanceToggle.isChecked(), false);

      const speakerFilter = adminPage.getByTestId('thu-mau.speaker-filter');
      await speakerFilter.waitFor({ state: 'visible' });
      assert.equal(await speakerFilter.inputValue(), 'ALL');
      await speakerFilter.selectOption('nguoimau_bac_01');
      assert.equal(await speakerFilter.inputValue(), 'nguoimau_bac_01');
      const filteredRowCount = await adminPage
        .locator('[data-testid="thu-mau.samples-table"] tbody tr')
        .count();
      assert.equal(
        filteredRowCount,
        3,
        `Expected 3 table rows for speaker nguoimau_bac_01, got ${filteredRowCount}`,
      );
      await speakerFilter.selectOption('ALL');
      assert.equal(await speakerFilter.inputValue(), 'ALL');

      // Trigger 60/20/20 speaker-disjoint export from UI button AND verify GET /v1/admin/voice-samples/export
      await adminPage.getByTestId('thu-mau.export-btn').click();
      await adminPage.getByTestId('thu-mau.export-split-summary').waitFor({ state: 'visible', timeout: 10_000 });
      const splitBannerText = await adminPage.getByTestId('thu-mau.export-split-summary').innerText();
      assert.ok(splitBannerText.includes('Đã kiểm chứng không trùng người đọc'));

      const exportApiRes = await fetch(`${API_BASE}/admin/voice-samples/export`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(exportApiRes.status, 200);
      const exportManifest = VoiceSampleExportManifestResponse.parse(await exportApiRes.json());
      assert.equal(exportManifest.speakerDisjointVerified, true);
      assert.ok(exportManifest.totalSpeakers >= 3, `Expected >= 3 speakers, got ${exportManifest.totalSpeakers}`);
      assert.ok(exportManifest.countsBySplit.train >= 1);
      assert.ok(exportManifest.countsBySplit.val >= 1);
      assert.ok(exportManifest.countsBySplit.test >= 1);

      const trainSet = new Set(exportManifest.speakersBySplit.train);
      const valSet = new Set(exportManifest.speakersBySplit.val);
      const testSet = new Set(exportManifest.speakersBySplit.test);
      for (const sp of trainSet) {
        assert.equal(valSet.has(sp), false, `Speaker ${sp} leaked between train and val`);
        assert.equal(testSet.has(sp), false, `Speaker ${sp} leaked between train and test`);
      }
      for (const sp of valSet) {
        assert.equal(testSet.has(sp), false, `Speaker ${sp} leaked between val and test`);
      }

      // Screenshot #5: /quan-tri/thu-mau Admin 100-pair Voice Sample Recording Studio & 60/20/20 dataset panel
      await adminPage.evaluate(() => window.scrollTo(0, 0));
      await sleep(120);
      await adminPage.screenshot({
        path: join(SCREENSHOT_DIR, 'e2e_05_quan_tri_thu_mau.png'),
        fullPage: true,
      });
      const tmDarkContrast = await adminPage.evaluate(() => {
        document.documentElement.dataset.theme = 'adult-dark';
        const btn = document.querySelector('[data-testid="thu-mau.export-btn"]') as HTMLElement | null;
        if (!btn) return 0;
        const st = getComputedStyle(btn);
        const parseRgb = (s: string) => {
          const m = s.match(/(\d+(?:\.\d+)?)/g);
          return m ? [Number(m[0]), Number(m[1]), Number(m[2])] : [0, 0, 0];
        };
        const lum = (rgb: number[]) => {
          const chan = (v: number) => {
            const c = v / 255;
            return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
          };
          return 0.2126 * chan(rgb[0]!) + 0.7152 * chan(rgb[1]!) + 0.0722 * chan(rgb[2]!);
        };
        const l1 = lum(parseRgb(st.color));
        const l2 = lum(parseRgb(st.backgroundColor));
        delete document.documentElement.dataset.theme;
        return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
      });
      assert.ok(
        tmDarkContrast >= 4.5,
        `Expected >= 4.5:1 WCAG AA contrast on /quan-tri/thu-mau export button in adult-dark, got ${tmDarkContrast.toFixed(2)}`,
      );
      await adminCtx.close();
      console.log(
        `[e2e:flow5] PASS — Recorded & uploaded 5 16kHz WAV samples across 3 anonymized speakers; 60/20/20 export verified (train=${exportManifest.countsBySplit.train}, val=${exportManifest.countsBySplit.val}, test=${exportManifest.countsBySplit.test}, speakerDisjointVerified=true).`,
      );

      // v2.8.0: Re-verify :8001/ready pronTelemetry after all browser ONNX pronunciation flows complete
      const finalReadyRes = await fetch(`${SPEECH_BASE}/ready`, {
        signal: AbortSignal.timeout(10_000),
      });
      assert.equal(finalReadyRes.status, 200);
      const finalReadyJson = (await finalReadyRes.json()) as {
        pronTelemetry?: {
          scoredCount: number;
          modelBusyCount: number;
          windowSize: number;
          windowMax: number;
          latencyP50Ms: number;
          latencyP95Ms: number;
        };
      };
      assert.ok(finalReadyJson.pronTelemetry && finalReadyJson.pronTelemetry.scoredCount >= 5);
      assert.equal(finalReadyJson.pronTelemetry.windowMax, 128);

      // =======================================================================
      // Final Zero-Error Gate: 0 console.error & 0 uncaught pageerror
      // =======================================================================
      assert.deepEqual(
        pageErrors,
        [],
        `Uncaught pageerror(s) detected during E2E:\n${pageErrors.join('\n')}`,
      );
      assert.deepEqual(
        consoleErrors,
        [],
        `Browser console.error(s) detected during E2E:\n${consoleErrors.join('\n')}`,
      );

      const summaryReport = {
        status: 'PASS',
        startedAt,
        finishedAt: new Date().toISOString(),
        screenshotDir: SCREENSHOT_DIR,
        screenshots: [
          'e2e_01_hoc_daily_path.png',
          'e2e_02_hoc_ethnic_syllable_feedback.png',
          'e2e_03_mua_chu_word_rain.png',
          'e2e_04_phu_huynh_progress.png',
          'e2e_05_quan_tri_thu_mau.png',
        ],
        demoAccountsRemainingInPostgres: 0,
        pronunciationModelId: 'wav2vec2-vi-north-pron-v2',
        speechPronTelemetry: finalReadyJson.pronTelemetry,
        flows: {
          flow1_parentOtpAndChildProfiles: 'PASS',
          flow2_hocEthnicDailyLessonAndStreak: 'PASS',
          flow3_muaChuWordRain60fpsAndLiveOnnxQuick: 'PASS',
          flow4_phuHuynhProgressAndZeroPercent: 'PASS',
          flow5_adminThuMau16kWavAnd60_20_20Export: 'PASS',
        },
        lcpMeasurements,
        tapTargetHeightsPx: tapTargetHeights,
        routesAuditedCount: a11yAudits.length,
        consoleErrorCount: consoleErrors.length,
        pageErrorCount: pageErrors.length,
      };
      await writeFile(
        join(CACHE_E2E_DIR, 'e2e-report.json'),
        JSON.stringify(summaryReport, null, 2) + '\n',
        'utf8',
      );
      console.log('\n[e2e] ALL 5 END-TO-END FLOWS + A11Y + LCP (< 2500 ms) + 0 CONSOLE ERRORS PASSED 100%!');
      console.log(JSON.stringify(summaryReport, null, 2));
    } catch (err) {
      console.error('[e2e:error]', err);
      throw err;
    } finally {
      await Promise.race([browser.close().catch(() => undefined), sleep(4_000)]);
    }
  } finally {
    if (ownedWeb) await forceTerminateChildPid(ownedWeb, 'web-next');
    if (ownedApi) await forceTerminateChildPid(ownedApi, 'api-nestjs', true);
    if (ownedSpeech) await forceTerminateChildPid(ownedSpeech, 'speech-uvicorn');
    await smtpCatcher.stop().catch(() => undefined);

    // Clean up ephemeral E2E test records from local PostgreSQL & .local/voice-samples
    if (db) {
      try {
        if (createdVoiceSampleIds.length > 0) {
          await db.voiceSample.deleteMany({ where: { id: { in: createdVoiceSampleIds } } });
        }
        for (const sp of createdVoiceSampleSpeakers) {
          await rm(resolve(REPO_ROOT, '.local', 'voice-samples', sp), {
            recursive: true,
            force: true,
          }).catch(() => undefined);
        }
        const orphanE2eUsers = await db.user.findMany({
          where: {
            OR: [
              { id: { in: createdUserIds } },
              { email: { startsWith: 'phu.huynh.e2e.', endsWith: '@university.edu.vn' } },
              { email: { startsWith: 'quan.tri.e2e.', endsWith: '@university.edu.vn' } },
            ],
          },
          select: { id: true },
        });
        const allE2eUserIds = [...new Set([...createdUserIds, ...orphanE2eUsers.map(u => u.id)])];
        const allE2eChildren =
          allE2eUserIds.length > 0
            ? await db.childProfile.findMany({
                where: { guardianId: { in: allE2eUserIds } },
                select: { id: true },
              })
            : [];
        const allE2eChildIds = [...new Set([...createdChildIds, ...allE2eChildren.map(c => c.id)])];

        if (allE2eChildIds.length > 0) {
          await db.reviewItem.deleteMany({ where: { childId: { in: allE2eChildIds } } });
          await db.dailyProgress.deleteMany({ where: { childId: { in: allE2eChildIds } } });
          await db.auditEvent.deleteMany({ where: { childId: { in: allE2eChildIds } } });
          await db.consentEvent.deleteMany({ where: { childId: { in: allE2eChildIds } } });
          await db.childProfile.deleteMany({ where: { id: { in: allE2eChildIds } } });
        }
        if (allE2eUserIds.length > 0) {
          await db.systemAuditEvent.deleteMany({ where: { actorId: { in: allE2eUserIds } } });
          await db.auditEvent.deleteMany({ where: { actorId: { in: allE2eUserIds } } });
          await db.notification.deleteMany({ where: { userId: { in: allE2eUserIds } } });
          await db.otpChallenge.deleteMany({ where: { userId: { in: allE2eUserIds } } });
          await db.refreshSession.deleteMany({ where: { userId: { in: allE2eUserIds } } });
          await db.user.deleteMany({ where: { id: { in: allE2eUserIds } } });
        }
      } catch (cleanupErr) {
        console.warn('[e2e:cleanup] Non-fatal DB fixture cleanup note:', (cleanupErr as Error).message);
      }
      await db.$disconnect().catch(() => undefined);
    }

    if (ownedPortable) await forceTerminateChildPid(ownedPortable, 'portable-infra', true);
  }
}

main().catch(err => {
  console.error('[e2e] FAILED:', err);
  process.exitCode = 1;
});
