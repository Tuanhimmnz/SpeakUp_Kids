import 'dotenv/config';
import assert from 'node:assert/strict';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { createConnection, createServer, type Server as NetServer, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { PrismaClient } from '@prisma/client';
import {
  chromium,
  webkit,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Page,
} from 'playwright-core';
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
    __SPEAKUP_IOS_MIC_AUDIT__?: {
      gumCalls: number;
      forced16kAudioCtxCount: number;
      mp4RecorderUsedCount: number;
      webmRejectedCount: number;
      armGestureCheck: () => void;
      readGestureCheck: () => {
        armed: boolean;
        gestureStartedSeq: number | null;
        gumCalledSeq: number | null;
        fetchesBetweenGestureAndGum: string[];
        audioCtxBetweenGestureAndGum: number;
      };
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

const API_BASE = (process.env.API_QA_URL ?? 'http://127.0.0.1:4000/v1').replace(/\/+$/, '');
const SPEECH_BASE = (process.env.SPEECH_QA_URL ?? 'http://127.0.0.1:8001').replace(/\/+$/, '');
let WEB_BASE = (process.env.WEB_QA_URL ?? 'http://localhost:3100').replace(/\/+$/, '');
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
  readonly sub48TapTargets: string[];
}

interface Zoom200AuditMetrics {
  readonly route: string;
  readonly scope: string;
  readonly rootFontPx: number;
  readonly innerWidth: number;
  readonly scrollWidth: number;
  readonly horizontalOverflowPx: number;
}

interface KeyboardTabAuditMetrics {
  readonly route: string;
  readonly scope: string;
  readonly distinctTargets: number;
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
      if (htmlEl.classList.contains('sr-only')) return false;
      const parentDetails = htmlEl.closest('details');
      if (
        parentDetails &&
        !parentDetails.open &&
        !(htmlEl.tagName === 'SUMMARY' && htmlEl.parentElement === parentDetails)
      ) {
        return false;
      }
      const style = window.getComputedStyle(htmlEl);
      if (
        style.display === 'none' ||
        style.visibility === 'hidden' ||
        Number(style.opacity) === 0
      ) {
        return false;
      }
      const rect = htmlEl.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 && rect.right > 0 && rect.bottom > 0;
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

    const sub48TapTargets: string[] = [];
    const seenControls = new Set<Element>();
    const interactiveQuery = [
      'button',
      '[role="tab"]',
      'select',
      'textarea',
      'input:not([type="hidden"])',
      'summary',
      'a[class*="btn"]',
      'a[class*="pill"]',
      'a.button-link',
      'a.adult-sidebar-route-link',
    ].join(', ');
    for (const ctrl of Array.from(document.querySelectorAll(interactiveQuery))) {
      if (seenControls.has(ctrl)) continue;
      seenControls.add(ctrl);
      if (!isVisible(ctrl)) continue;
      const rect = ctrl.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) continue;
      let effectiveHeight = rect.height;
      if (
        ctrl instanceof HTMLInputElement &&
        (ctrl.type === 'checkbox' || ctrl.type === 'radio')
      ) {
        const labelRect = ctrl.closest('label')?.getBoundingClientRect();
        if (labelRect) {
          effectiveHeight = Math.max(effectiveHeight, labelRect.height);
        }
      }
      if (effectiveHeight < 47.5) {
        const tag = ctrl.tagName.toLowerCase();
        const idHint =
          ctrl.getAttribute('data-testid') ||
          ctrl.getAttribute('name') ||
          ctrl.id ||
          (ctrl.getAttribute('class') ?? '').trim().split(/\s+/)[0] ||
          tag;
        sub48TapTargets.push(`${tag}[${idHint}]=${Math.round(effectiveHeight)}px`);
      }
    }

    return {
      htmlLang,
      innerWidth,
      scrollWidth,
      horizontalOverflowPx: Math.max(0, scrollWidth - innerWidth),
      unlabeledInputs,
      unlabeledButtons,
      sub48TapTargets,
    };
  });

  return {
    route,
    viewport: viewportLabel,
    status,
    ...domReport,
  };
}

async function auditPageTextZoom200(
  page: Page,
  route: string,
  scopeLabel: string,
): Promise<Zoom200AuditMetrics> {
  const measured = await page.evaluate(async () => {
    const root = document.documentElement;
    const prevInlineFontSize = root.style.getPropertyValue('font-size');
    const prevInlinePriority = root.style.getPropertyPriority('font-size');
    root.style.setProperty('font-size', '200%', 'important');
    void document.body.offsetHeight;
    await new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    try {
      const rootFontPx = parseFloat(window.getComputedStyle(root).fontSize) || 0;
      const innerWidth = window.innerWidth;
      const scrollWidth = root.scrollWidth;
      const mainEl = document.querySelector('main') ?? document.body;
      const mainRect = mainEl.getBoundingClientRect();
      let headingClipped = false;
      for (const h of Array.from(document.querySelectorAll('h1, h2'))) {
        const htmlH = h as HTMLElement;
        if (htmlH.classList.contains('sr-only') || htmlH.closest('[hidden], [aria-hidden="true"]')) {
          continue;
        }
        const st = window.getComputedStyle(htmlH);
        if (st.display === 'none' || st.visibility === 'hidden') continue;
        const r = htmlH.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          if (r.left < -2 || r.right > innerWidth + 2) {
            headingClipped = true;
          }
          break;
        }
      }
      return {
        rootFontPx: Math.round(rootFontPx * 100) / 100,
        innerWidth,
        scrollWidth,
        horizontalOverflowPx: Math.max(0, scrollWidth - innerWidth),
        mainVisible: mainRect.width > 0 && mainRect.height > 0 && mainRect.right <= innerWidth + 2,
        headingClipped,
      };
    } finally {
      if (prevInlineFontSize) {
        root.style.setProperty('font-size', prevInlineFontSize, prevInlinePriority);
      } else {
        root.style.removeProperty('font-size');
      }
      void document.body.offsetHeight;
    }
  });

  assert.ok(
    measured.rootFontPx >= 31,
    `E2-09: Expected 200% root font-size (>= 31px) on ${route} (${scopeLabel}), got ${measured.rootFontPx}px`,
  );
  assert.equal(
    measured.horizontalOverflowPx,
    0,
    `E2-09: 200% text scaling horizontal overflow (${measured.scrollWidth} > ${measured.innerWidth}) on ${route} (${scopeLabel})`,
  );
  assert.equal(
    measured.mainVisible,
    true,
    `E2-09: Main landmark broken or clipped at 200% text scaling on ${route} (${scopeLabel})`,
  );
  assert.equal(
    measured.headingClipped,
    false,
    `E2-09: Primary heading clipped outside viewport at 200% text scaling on ${route} (${scopeLabel})`,
  );

  return {
    route,
    scope: scopeLabel,
    rootFontPx: measured.rootFontPx,
    innerWidth: measured.innerWidth,
    scrollWidth: measured.scrollWidth,
    horizontalOverflowPx: measured.horizontalOverflowPx,
  };
}

async function auditAboutMobileZoom200NoOverflow(
  page: Page,
  scopeLabel: string,
): Promise<Zoom200AuditMetrics> {
  const baseMetrics = await auditPageTextZoom200(page, '/about', scopeLabel);

  const expandedMeasured = await page.evaluate(async () => {
    const root = document.documentElement;
    const prevInlineFontSize = root.style.getPropertyValue('font-size');
    const prevInlinePriority = root.style.getPropertyPriority('font-size');
    const mainEl = document.querySelector('main') ?? document.body;
    const detailsList = Array.from(mainEl.querySelectorAll('details'));
    const prevDetailsOpen = detailsList.map(d => d.open);

    root.style.setProperty('font-size', '200%', 'important');
    for (const d of detailsList) {
      d.open = true;
    }
    void document.body.offsetHeight;
    await new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r())));

    try {
      const innerWidth = window.innerWidth;
      const scrollWidth = root.scrollWidth;
      const overflowingItems: string[] = [];
      const selector = [
        '.badge',
        '.tone-card-badge',
        '.pop-sticker',
        '.tone-card',
        '.about-surface-card',
        '.about-journey-card',
        '.about-island-card',
        '.about-law-card',
      ].join(', ');

      for (const el of Array.from(mainEl.querySelectorAll(selector))) {
        const htmlEl = el as HTMLElement;
        if (htmlEl.closest('[hidden], [aria-hidden="true"]')) continue;
        const st = window.getComputedStyle(htmlEl);
        if (st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0) {
          continue;
        }
        const r = htmlEl.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        if (r.left < -1.5 || r.right > innerWidth + 1.5) {
          const hint =
            htmlEl.getAttribute('data-testid') ||
            (htmlEl.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 28) ||
            htmlEl.tagName.toLowerCase();
          overflowingItems.push(
            `${htmlEl.tagName.toLowerCase()}[${hint}](left=${Math.round(r.left * 10) / 10},right=${Math.round(r.right * 10) / 10},vw=${innerWidth})`,
          );
        }
      }

      return {
        innerWidth,
        scrollWidth,
        horizontalOverflowPx: Math.max(0, scrollWidth - innerWidth),
        overflowingItems,
      };
    } finally {
      for (let i = 0; i < detailsList.length; i += 1) {
        detailsList[i]!.open = prevDetailsOpen[i]!;
      }
      if (prevInlineFontSize) {
        root.style.setProperty('font-size', prevInlineFontSize, prevInlinePriority);
      } else {
        root.style.removeProperty('font-size');
      }
      void document.body.offsetHeight;
    }
  });

  assert.equal(
    expandedMeasured.horizontalOverflowPx,
    0,
    `K4-02: /about at 360x740 + 200% text scaling (all details expanded) overflowed (${expandedMeasured.scrollWidth} > ${expandedMeasured.innerWidth}) on ${scopeLabel}`,
  );
  assert.deepEqual(
    expandedMeasured.overflowingItems,
    [],
    `K4-02: /about at 360x740 + 200% text scaling had overflowing element(s) on ${scopeLabel}: ${expandedMeasured.overflowingItems.join(', ')}`,
  );

  return baseMetrics;
}

async function auditMobileTurnStepper2x2(page: Page, scopeLabel: string): Promise<void> {
  const stepperLoc = page.getByTestId('child.practice.stepper');
  await stepperLoc.waitFor({ state: 'visible', timeout: 10_000 });
  await stepperLoc.scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready);

  const stepperReport = await page.evaluate(() => {
    const stepper = document.querySelector('[data-testid="child.practice.stepper"]') as HTMLElement | null;
    if (!stepper) return null;
    const innerWidth = window.innerWidth;
    const sr = stepper.getBoundingClientRect();
    const stepEls = Array.from(stepper.querySelectorAll(':scope > .turn-step')) as HTMLElement[];

    const steps = stepEls.map((el, idx) => {
      const r = el.getBoundingClientRect();
      const spans = Array.from(el.querySelectorAll(':scope > span')) as HTMLElement[];
      const dotRect = spans[0]?.getBoundingClientRect() ?? null;
      const labelRect = spans[1]?.getBoundingClientRect() ?? null;
      return {
        idx,
        text: (el.textContent ?? '').replace(/\s+/g, ' ').trim(),
        left: Math.round(r.left * 100) / 100,
        right: Math.round(r.right * 100) / 100,
        top: Math.round(r.top * 100) / 100,
        bottom: Math.round(r.bottom * 100) / 100,
        width: Math.round(r.width * 100) / 100,
        height: Math.round(r.height * 100) / 100,
        clientWidth: el.clientWidth,
        scrollWidth: el.scrollWidth,
        insideStepper:
          r.left >= sr.left - 1.5 &&
          r.right <= sr.right + 1.5 &&
          r.top >= sr.top - 1.5 &&
          r.bottom <= sr.bottom + 1.5,
        dotLabelSeparated:
          dotRect !== null &&
          labelRect !== null &&
          dotRect.width > 0 &&
          labelRect.width > 0 &&
          dotRect.right <= labelRect.left + 1.5 &&
          labelRect.right <= r.right + 1.5,
      };
    });

    const overlappingPairs: string[] = [];
    for (let i = 0; i < steps.length; i += 1) {
      for (let j = i + 1; j < steps.length; j += 1) {
        const a = steps[i]!;
        const b = steps[j]!;
        if (
          a.right > b.left + 1 &&
          a.left < b.right - 1 &&
          a.bottom > b.top + 1 &&
          a.top < b.bottom - 1
        ) {
          overlappingPairs.push(`step${i + 1}<->step${j + 1}`);
        }
      }
    }

    return {
      innerWidth,
      stepperLeft: Math.round(sr.left * 100) / 100,
      stepperRight: Math.round(sr.right * 100) / 100,
      stepperWidth: Math.round(sr.width * 100) / 100,
      steps,
      overlappingPairs,
    };
  });

  assert.ok(stepperReport, `K4-01: Expected [data-testid="child.practice.stepper"] on / (${scopeLabel})`);
  assert.ok(
    stepperReport.stepperWidth > 0 &&
      stepperReport.stepperLeft >= -1.5 &&
      stepperReport.stepperRight <= stepperReport.innerWidth + 1.5,
    `K4-01: .turn-stepper exceeded viewport bounds on / (${scopeLabel}): ${JSON.stringify(stepperReport)}`,
  );
  assert.equal(
    stepperReport.steps.length,
    4,
    `K4-01: Expected 4 .turn-step items in .turn-stepper on / (${scopeLabel}), got ${stepperReport.steps.length}`,
  );
  assert.deepEqual(
    stepperReport.overlappingPairs,
    [],
    `K4-01: .turn-step boxes overlapped on / (${scopeLabel}): ${stepperReport.overlappingPairs.join(', ')} (${JSON.stringify(stepperReport.steps)})`,
  );

  const [s0, s1, s2, s3] = stepperReport.steps as [
    (typeof stepperReport.steps)[number],
    (typeof stepperReport.steps)[number],
    (typeof stepperReport.steps)[number],
    (typeof stepperReport.steps)[number],
  ];
  assert.ok(
    Math.abs(s0.top - s1.top) <= 6 &&
      s1.left >= s0.right - 1 &&
      Math.abs(s2.top - s3.top) <= 6 &&
      s3.left >= s2.right - 1 &&
      s2.top >= Math.max(s0.bottom, s1.bottom) - 1 &&
      Math.abs(s0.left - s2.left) <= 4 &&
      Math.abs(s1.left - s3.left) <= 4,
    `K4-01: Expected 2x2 grid layout for .turn-stepper on narrow mobile / (${scopeLabel}), got ${JSON.stringify(stepperReport.steps)}`,
  );

  for (const st of stepperReport.steps) {
    assert.equal(
      st.insideStepper,
      true,
      `K4-01: Step #${st.idx + 1} ("${st.text}") escaped .turn-stepper container on / (${scopeLabel}): ${JSON.stringify(st)}`,
    );
    assert.ok(
      st.scrollWidth <= st.clientWidth + 1,
      `K4-01: Step #${st.idx + 1} ("${st.text}") overflowed cell width (${st.scrollWidth} > ${st.clientWidth}) on / (${scopeLabel})`,
    );
    assert.equal(
      st.dotLabelSeparated,
      true,
      `K4-01: Step #${st.idx + 1} ("${st.text}") badge/label clipped or overlapped on / (${scopeLabel}): ${JSON.stringify(st)}`,
    );
  }
}

async function auditKeyboardTabFocusVisible(
  page: Page,
  route: string,
  scopeLabel: string,
): Promise<KeyboardTabAuditMetrics> {
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    window.scrollTo(0, 0);
  });

  const visitedKeys = new Set<string>();
  try {
    for (let step = 0; step < 4; step += 1) {
      await page.keyboard.press('Tab');
      const snap = await page.evaluate(stepIdx => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body || el === document.documentElement) {
          return {
            ok: false,
            reason: `Tab #${stepIdx + 1} landed on ${el ? el.tagName : 'null'}`,
            key: '',
          };
        }
        const rect = el.getBoundingClientRect();
        const st = window.getComputedStyle(el);
        const matchesFocusVisible = el.matches(':focus-visible');
        const outlineWidthPx = parseFloat(st.outlineWidth) || 0;
        const hasOutline =
          st.outlineStyle !== 'none' &&
          outlineWidthPx >= 1.5 &&
          st.outlineColor !== 'rgba(0, 0, 0, 0)' &&
          st.outlineColor !== 'transparent';
        const hasBoxShadow = st.boxShadow !== 'none' && st.boxShadow.trim().length > 0;
        const key = [
          el.tagName.toLowerCase(),
          el.getAttribute('data-testid') ?? '',
          el.id ?? '',
          el.getAttribute('href') ?? '',
          el.getAttribute('name') ?? '',
          (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 24),
        ].join('|');
        if (!matchesFocusVisible) {
          return { ok: false, reason: `Tab #${stepIdx + 1} (${key}) did not match :focus-visible`, key };
        }
        if (rect.width <= 0 || rect.height <= 0) {
          return { ok: false, reason: `Tab #${stepIdx + 1} (${key}) has zero bounding box`, key };
        }
        if (!hasOutline && !hasBoxShadow) {
          return {
            ok: false,
            reason: `Tab #${stepIdx + 1} (${key}) lacks visible focus ring (outline=${st.outlineStyle} ${st.outlineWidth}, boxShadow=${st.boxShadow})`,
            key,
          };
        }
        return { ok: true, reason: '', key };
      }, step);

      assert.equal(
        snap.ok,
        true,
        `E2-09: Keyboard Tab navigation failed on ${route} (${scopeLabel}): ${snap.reason}`,
      );
      visitedKeys.add(snap.key);
    }

    assert.ok(
      visitedKeys.size >= 2,
      `E2-09: Expected Tab navigation to traverse >= 2 distinct controls on ${route} (${scopeLabel}), got ${visitedKeys.size}`,
    );
    return { route, scope: scopeLabel, distinctTargets: visitedKeys.size };
  } finally {
    await page.evaluate(() => {
      (document.activeElement as HTMLElement | null)?.blur();
      window.scrollTo(0, 0);
    });
  }
}

interface ErrorCollectorBundle {
  readonly consoleErrors: string[];
  readonly pageErrors: string[];
  readonly http404Errors: string[];
  readonly http5xxErrors: string[];
  allowExpectedAuthFailure: boolean;
}

async function withExpectedAuthFailure<T>(
  collectors: ErrorCollectorBundle,
  fn: () => Promise<T>,
): Promise<T> {
  const prev = collectors.allowExpectedAuthFailure;
  collectors.allowExpectedAuthFailure = true;
  try {
    return await fn();
  } finally {
    collectors.allowExpectedAuthFailure = prev;
  }
}

async function resolveWebBase(): Promise<string> {
  const explicit = process.env.WEB_QA_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, '');
  if (await isHttpOk('http://localhost:3100', 1500)) return 'http://localhost:3100';
  if (await isHttpOk('http://localhost:3000', 1500)) return 'http://localhost:3000';
  return 'http://localhost:3100';
}

async function assertChildAndGuardianC4Guardrails(
  page: Page,
  route: string,
  scopeLabel: string,
): Promise<void> {
  const isChildSurface =
    route === '/hoc' ||
    route === '/mua-chu' ||
    route === '/non-la-jump' ||
    route === '/child-home';
  const isGuardianSurface = route === '/phu-huynh';
  if (!isChildSurface && !isGuardianSurface) return;

  const snap = await page.evaluate(() => ({
    bodyText: document.body?.innerText ?? '',
    localKeys: Object.keys(localStorage),
    sessionKeys: Object.keys(sessionStorage),
  }));

  assert.deepEqual(
    { local: snap.localKeys, session: snap.sessionKeys },
    { local: [], session: [] },
    `Expected 0 Web Storage keys on ${route} (${scopeLabel}), got local=${snap.localKeys.join(',')} session=${snap.sessionKeys.join(',')}`,
  );
  assert.equal(
    snap.bodyText.includes('%'),
    false,
    `Expected 0 "%" characters on ${route} (${scopeLabel})`,
  );
  assert.equal(
    snap.bodyText.toLocaleLowerCase('vi-VN').includes('dân tộc'),
    false,
    `Expected 0 "dân tộc" labels on ${route} (${scopeLabel})`,
  );
  if (isChildSurface) {
    assert.equal(
      /\p{Extended_Pictographic}/u.test(snap.bodyText),
      false,
      `Expected 0 emojis on child surface ${route} (${scopeLabel})`,
    );
    assert.equal(
      /\b\d+\s*\/\s*10\s*điểm\b/i.test(snap.bodyText),
      false,
      `Expected 0 raw numeric 0-10 score on child surface ${route} (${scopeLabel})`,
    );
    assert.equal(
      /\bXP\b/.test(snap.bodyText),
      false,
      `WC-07: Expected 0 displayed "XP" tokens on child surface ${route} (${scopeLabel})`,
    );
  }
}

async function measureRouteLcp(
  context: BrowserContext,
  route: string,
  collectors: ErrorCollectorBundle,
): Promise<LcpMeasurement> {
  const page = await context.newPage();
  attachErrorCollectors(page, `lcp:${route}`, collectors);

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
  collectors: ErrorCollectorBundle,
): void {
  page.on('pageerror', err => {
    collectors.pageErrors.push(`[${scope} @ ${page.url()}] ${err.name}: ${err.message}`);
  });
  page.on('console', msg => {
    if (msg.type() === 'error') {
      const text = msg.text();
      if (
        collectors.allowExpectedAuthFailure &&
        /status of (?:400|401|403|409|422|429)\b/i.test(text)
      ) {
        return;
      }
      collectors.consoleErrors.push(`[${scope} @ ${page.url()}] ${text}`);
    }
  });
  page.on('response', res => {
    const status = res.status();
    if (status === 404) {
      collectors.http404Errors.push(
        `[${scope} @ ${page.url()}] HTTP 404: ${res.request().method()} ${res.url()}`,
      );
    } else if (status >= 500) {
      collectors.http5xxErrors.push(
        `[${scope} @ ${page.url()}] HTTP ${status}: ${res.request().method()} ${res.url()}`,
      );
    }
  });
}

async function createCleanContext(
  browser: Browser,
  options: BrowserContextOptions,
): Promise<BrowserContext> {
  const ctx = await browser.newContext({
    permissions: ['microphone'],
    ...options,
  });
  ctx.setDefaultTimeout(30_000);
  ctx.setDefaultNavigationTimeout(45_000);
  // Prevent tsx/esbuild keepNames (__name) helper ReferenceError inside page.evaluate callbacks
  await ctx.addInitScript('window.__name = function(fn) { return fn; };');
  return ctx;
}

const IPHONE_15_SAFARI_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

async function synthesizeIosAudioContainersFromLaWav(laWavBytes: Buffer): Promise<{
  fmp4AacBytes: Buffer;
  adtsAacBytes: Buffer;
  stereo48kWavBytes: Buffer;
}> {
  const pyScript = [
    'import base64, io, json, wave, av, numpy as np',
    "with wave.open('apps/web/public/audio/curated-vi/la.wav', 'rb') as wf:",
    '    sr = wf.getframerate()',
    '    pcm = np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16)',
    'def enc(fmt, opts):',
    '    buf = io.BytesIO()',
    "    out = av.open(buf, mode='w', format=fmt, options=opts)",
    "    st = out.add_stream('aac', rate=48000)",
    "    st.layout = 'mono'",
    "    rs = av.AudioResampler(format='fltp', layout='mono', rate=48000)",
    "    fr = av.AudioFrame.from_ndarray(pcm.reshape(1, -1), format='s16', layout='mono')",
    '    fr.sample_rate = sr',
    '    for r in rs.resample(fr):',
    '        for p in st.encode(r): out.mux(p)',
    '    for p in st.encode(None): out.mux(p)',
    '    out.close()',
    '    return base64.b64encode(buf.getvalue()).decode("ascii")',
    'print(json.dumps({',
    '    "fmp4": enc("mp4", {"movflags": "frag_keyframe+empty_moov+default_base_moof"}),',
    '    "adts": enc("adts", {}),',
    '}))',
  ].join('\n');

  const { stdout } = await execFileAsync(PYTHON_EXE, ['-c', pyScript], {
    cwd: REPO_ROOT,
    windowsHide: true,
    timeout: 20_000,
    maxBuffer: 8 * 1024 * 1024,
  });
  const parsed = JSON.parse(stdout.trim()) as { fmp4: string; adts: string };
  const fmp4AacBytes = Buffer.from(parsed.fmp4, 'base64');
  const adtsAacBytes = Buffer.from(parsed.adts, 'base64');

  assert.ok(
    fmp4AacBytes.subarray(0, 64).includes(Buffer.from('ftyp', 'ascii')) &&
      fmp4AacBytes.includes(Buffer.from('moof', 'ascii')),
    'M-05: Expected synthesized iOS fMP4 AAC payload to include ftyp and moof boxes',
  );
  assert.ok(
    adtsAacBytes.length > 64 && adtsAacBytes[0] === 0xff && (adtsAacBytes[1]! & 0xf0) === 0xf0,
    'M-05: Expected synthesized iOS ADTS AAC payload to start with 0xFFFx syncword',
  );

  // Build 48 kHz 2-channel stereo 16-bit PCM RIFF/WAVE from 16 kHz mono la.wav
  const srcSamples = Math.floor((laWavBytes.length - 44) / 2);
  const dstFrames = srcSamples * 3;
  const dstChannels = 2;
  const dstBytesPerSample = 2;
  const dstBlockAlign = dstChannels * dstBytesPerSample;
  const dstDataBytes = dstFrames * dstBlockAlign;
  const stereo48kWavBytes = Buffer.alloc(44 + dstDataBytes);
  stereo48kWavBytes.write('RIFF', 0, 'ascii');
  stereo48kWavBytes.writeUInt32LE(36 + dstDataBytes, 4);
  stereo48kWavBytes.write('WAVE', 8, 'ascii');
  stereo48kWavBytes.write('fmt ', 12, 'ascii');
  stereo48kWavBytes.writeUInt32LE(16, 16);
  stereo48kWavBytes.writeUInt16LE(1, 20); // PCM
  stereo48kWavBytes.writeUInt16LE(dstChannels, 22); // Stereo (2ch)
  stereo48kWavBytes.writeUInt32LE(48_000, 24); // 48 kHz
  stereo48kWavBytes.writeUInt32LE(48_000 * dstBlockAlign, 28);
  stereo48kWavBytes.writeUInt16LE(dstBlockAlign, 32);
  stereo48kWavBytes.writeUInt16LE(16, 34); // 16-bit
  stereo48kWavBytes.write('data', 36, 'ascii');
  stereo48kWavBytes.writeUInt32LE(dstDataBytes, 40);

  for (let i = 0; i < srcSamples; i += 1) {
    const s0 = laWavBytes.readInt16LE(44 + i * 2);
    const s1 = i + 1 < srcSamples ? laWavBytes.readInt16LE(44 + (i + 1) * 2) : s0;
    for (let sub = 0; sub < 3; sub += 1) {
      const interp = Math.max(-32768, Math.min(32767, Math.round(s0 + ((s1 - s0) * sub) / 3)));
      const frameOffset = 44 + (i * 3 + sub) * dstBlockAlign;
      stereo48kWavBytes.writeInt16LE(interp, frameOffset);
      stereo48kWavBytes.writeInt16LE(interp, frameOffset + 2);
    }
  }

  return { fmp4AacBytes, adtsAacBytes, stereo48kWavBytes };
}

async function sendRawHttpBinaryRequest(
  urlStr: string,
  method: 'POST' | 'PUT',
  headers: Record<string, string>,
  payload: Buffer,
): Promise<{ status: number; bodyText: string }> {
  const u = new URL(urlStr);
  return new Promise((resolveReq, rejectReq) => {
    const req = httpRequest(
      {
        protocol: u.protocol,
        hostname: u.hostname,
        port: Number(u.port || 80),
        path: `${u.pathname}${u.search}`,
        method,
        headers: {
          ...headers,
          'Content-Length': String(payload.byteLength),
        },
        timeout: 20_000,
      },
      res => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          resolveReq({
            status: res.statusCode ?? 0,
            bodyText: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('timeout', () => {
      req.destroy(new Error(`Timed out on ${method} ${urlStr}`));
    });
    req.on('error', rejectReq);
    req.end(payload);
  });
}

async function installIphoneSafariMediaEmulation(
  ctx: BrowserContext,
  mode: 'safari-mp4-only' | 'wkwebview-no-mediarecorder',
  fmp4Base64: string,
): Promise<void> {
  await ctx.addInitScript(
    (cfg: { mode: 'safari-mp4-only' | 'wkwebview-no-mediarecorder'; fmp4Base64: string }) => {
      let eventSeq = 0;
      let gestureArmed = false;
      let gestureStartedSeq: number | null = null;
      let gumCalledSeq: number | null = null;
      let fetchesBetweenGestureAndGum: string[] = [];
      let audioCtxBetweenGestureAndGum = 0;

      const onCaptureUserGesture = () => {
        if (gestureArmed && gestureStartedSeq === null) {
          gestureStartedSeq = ++eventSeq;
        }
      };
      window.addEventListener('pointerdown', onCaptureUserGesture, true);
      window.addEventListener('touchstart', onCaptureUserGesture, true);
      window.addEventListener('click', onCaptureUserGesture, true);

      const audit = {
        gumCalls: 0,
        forced16kAudioCtxCount: 0,
        mp4RecorderUsedCount: 0,
        webmRejectedCount: 0,
        armGestureCheck: () => {
          gestureArmed = true;
          gestureStartedSeq = null;
          gumCalledSeq = null;
          fetchesBetweenGestureAndGum = [];
          audioCtxBetweenGestureAndGum = 0;
        },
        readGestureCheck: () => ({
          armed: gestureArmed,
          gestureStartedSeq,
          gumCalledSeq,
          fetchesBetweenGestureAndGum: [...fetchesBetweenGestureAndGum],
          audioCtxBetweenGestureAndGum,
        }),
      };
      window.__SPEAKUP_IOS_MIC_AUDIT__ = audit;

      // Spy on window.fetch between user gesture start and navigator.mediaDevices.getUserMedia
      if (typeof window.fetch === 'function') {
        const origFetch = window.fetch.bind(window);
        window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
          if (gestureArmed && gestureStartedSeq !== null && gumCalledSeq === null) {
            const urlLabel =
              typeof input === 'string'
                ? input
                : input instanceof URL
                  ? input.toString()
                  : (input?.url ?? 'unknown');
            fetchesBetweenGestureAndGum.push(urlLabel);
          }
          return origFetch(input, init);
        }) as typeof window.fetch;
      }

      // Spy on AudioContext options: iOS WebKit rejects or glitches on forced { sampleRate: 16000 }
      const OrigAudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (OrigAudioCtx) {
        const WrappedAudioCtx = function (this: AudioContext, opts?: AudioContextOptions) {
          if (opts && typeof opts.sampleRate === 'number' && opts.sampleRate === 16000) {
            audit.forced16kAudioCtxCount += 1;
          }
          if (gestureArmed && gestureStartedSeq !== null && gumCalledSeq === null) {
            audioCtxBetweenGestureAndGum += 1;
          }
          return opts ? new OrigAudioCtx(opts) : new OrigAudioCtx();
        } as unknown as typeof AudioContext;
        WrappedAudioCtx.prototype = OrigAudioCtx.prototype;
        Object.setPrototypeOf(WrappedAudioCtx, OrigAudioCtx);
        window.AudioContext = WrappedAudioCtx;
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext =
          WrappedAudioCtx;
      }

      // Spy on navigator.mediaDevices.getUserMedia
      if (navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') {
        const origGum = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
        navigator.mediaDevices.getUserMedia = (constraints?: MediaStreamConstraints) => {
          audit.gumCalls += 1;
          if (gestureArmed && gumCalledSeq === null) {
            if (gestureStartedSeq === null) {
              gestureStartedSeq = ++eventSeq;
            }
            gumCalledSeq = ++eventSeq;
            gestureArmed = false;
          }
          return origGum(constraints);
        };
      }

      if (cfg.mode === 'wkwebview-no-mediarecorder') {
        try {
          delete (window as unknown as Record<string, unknown>).MediaRecorder;
        } catch {
          // Ignore
        }
        Object.defineProperty(window, 'MediaRecorder', {
          value: undefined,
          configurable: true,
          writable: true,
        });
        return;
      }

      // Mode 'safari-mp4-only': emulate iOS 17 Safari MediaRecorder (ONLY audio/mp4 & audio/aac, 0 audio/webm)
      const OrigMR = window.MediaRecorder;
      if (!OrigMR) return;
      const binStr = atob(cfg.fmp4Base64);
      const fmp4Bytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i += 1) {
        fmp4Bytes[i] = binStr.charCodeAt(i);
      }

      const isIosSupportedMime = (mime?: string): boolean => {
        if (!mime) return true;
        return /^(?:audio|video)\/(?:mp4|x-m4a|m4a|aac)(?:;.*)?$/i.test(mime.trim());
      };

      class SafariEmulatedMediaRecorder extends EventTarget {
        static isTypeSupported(mime: string): boolean {
          if (/webm|ogg/i.test(mime)) {
            audit.webmRejectedCount += 1;
            return false;
          }
          return isIosSupportedMime(mime);
        }

        readonly stream: MediaStream;
        readonly mimeType: string;
        state: RecordingState = 'inactive';
        ondataavailable: ((ev: BlobEvent) => void) | null = null;
        onstop: ((ev: Event) => void) | null = null;
        onerror: ((ev: Event) => void) | null = null;
        onstart: ((ev: Event) => void) | null = null;
        private inner: MediaRecorder;
        private emittedMp4Chunk = false;

        constructor(stream: MediaStream, options?: MediaRecorderOptions) {
          super();
          if (options?.mimeType && !isIosSupportedMime(options.mimeType)) {
            audit.webmRejectedCount += 1;
            throw new DOMException(
              `MimeType "${options.mimeType}" is not supported on iOS Safari`,
              'NotSupportedError',
            );
          }
          audit.mp4RecorderUsedCount += 1;
          this.stream = stream;
          this.mimeType = options?.mimeType?.trim() || 'audio/mp4';
          this.inner = new OrigMR(stream);

          this.inner.addEventListener('start', () => {
            this.state = 'recording';
            const ev = new Event('start');
            this.onstart?.(ev);
            this.dispatchEvent(ev);
          });

          this.inner.addEventListener('dataavailable', () => {
            if (this.emittedMp4Chunk) return;
            this.emittedMp4Chunk = true;
            const mp4Blob = new Blob([fmp4Bytes], { type: 'audio/mp4' });
            const bev = new BlobEvent('dataavailable', { data: mp4Blob });
            this.ondataavailable?.(bev);
            this.dispatchEvent(bev);
          });

          this.inner.addEventListener('stop', () => {
            if (!this.emittedMp4Chunk) {
              this.emittedMp4Chunk = true;
              const mp4Blob = new Blob([fmp4Bytes], { type: 'audio/mp4' });
              const bev = new BlobEvent('dataavailable', { data: mp4Blob });
              this.ondataavailable?.(bev);
              this.dispatchEvent(bev);
            }
            this.state = 'inactive';
            const ev = new Event('stop');
            this.onstop?.(ev);
            this.dispatchEvent(ev);
          });

          this.inner.addEventListener('error', errEv => {
            this.onerror?.(errEv);
            this.dispatchEvent(new Event('error'));
          });
        }

        start(timeslice?: number): void {
          this.emittedMp4Chunk = false;
          this.state = 'recording';
          if (typeof timeslice === 'number') {
            this.inner.start(timeslice);
          } else {
            this.inner.start();
          }
        }

        stop(): void {
          if (this.inner.state !== 'inactive') {
            this.inner.stop();
          }
        }

        pause(): void {
          if (this.inner.state === 'recording') {
            this.inner.pause();
            this.state = 'paused';
          }
        }

        resume(): void {
          if (this.inner.state === 'paused') {
            this.inner.resume();
            this.state = 'recording';
          }
        }

        requestData(): void {
          if (this.inner.state !== 'inactive') {
            this.inner.requestData();
          }
        }
      }

      window.MediaRecorder = SafariEmulatedMediaRecorder as unknown as typeof MediaRecorder;
    },
    { mode, fmp4Base64 },
  );
}

async function grant78ChildAssentIfVisible(targetPage: Page): Promise<void> {
  const candidates = [
    '[data-testid="child.assent-grant"]',
    '[data-testid="hoc.grant-assent-btn"]',
    '[data-testid="hoc.lesson.grant-assent-btn"]',
    '[data-testid="mua-chu.grant-assent-btn"]',
    '[data-testid="non-la-jump.grant-assent-btn"]',
    '[data-testid="child.games.grant-assent-now"]',
  ];
  for (const sel of candidates) {
    const loc = targetPage.locator(sel).first();
    if ((await loc.count()) > 0 && (await loc.isVisible())) {
      await loc.click();
      await sleep(300);
    }
  }
}

async function confirmGuestMicConsentIfVisible(targetPage: Page): Promise<void> {
  const btnCandidates = [
    '[data-testid="hoc.guest.mic-consent-btn"]',
    '[data-testid="hoc.guest-mic-consent-btn"]',
    '[data-testid="word-rain.guest-mic-consent-btn"]',
    '[data-testid="mua-chu.guest-mic-consent-btn"]',
    '[data-testid="nonla-runner.guest-mic-consent-btn"]',
  ];
  for (const sel of btnCandidates) {
    const loc = targetPage.locator(sel).first();
    if ((await loc.count()) > 0 && (await loc.isVisible())) {
      const pressed = await loc.getAttribute('aria-pressed');
      if (pressed !== 'true') {
        await loc.click();
        await sleep(200);
      }
    }
  }
  const cbCandidates = [
    'input[type="checkbox"][data-testid*="guest-mic"]',
    'input[type="checkbox"][data-testid*="adult-consent"]',
  ];
  for (const sel of cbCandidates) {
    const loc = targetPage.locator(sel).first();
    if ((await loc.count()) > 0 && (await loc.isVisible()) && !(await loc.isChecked())) {
      await loc.check();
      await sleep(150);
    }
  }
}

async function advanceHocPlayerToSpeakingTurn(
  targetPage: Page,
  options?: { skipGuestBannerPreClick?: boolean },
): Promise<void> {
  const skipGuestBanner = options?.skipGuestBannerPreClick ?? false;
  for (let step = 0; step < 5; step += 1) {
    await grant78ChildAssentIfVisible(targetPage);
    if (!skipGuestBanner) {
      await confirmGuestMicConsentIfVisible(targetPage);
    }
    const speakBtn = targetPage.getByTestId('hoc.speak.record-btn');
    if ((await speakBtn.count()) > 0 && (await speakBtn.isVisible())) {
      return;
    }
    const listenStage = targetPage.getByTestId('hoc.turn.listen-select');
    if ((await listenStage.count()) > 0 && (await listenStage.isVisible())) {
      await targetPage.getByTestId('hoc.listen-select.option-target').click();
      await targetPage.getByTestId('hoc.lesson.next-turn-btn').waitFor({ state: 'visible', timeout: 8_000 });
      await targetPage.getByTestId('hoc.lesson.next-turn-btn').click();
      await sleep(200);
      continue;
    }
    await sleep(250);
  }
  await targetPage.getByTestId('hoc.speak.record-btn').waitFor({ state: 'visible', timeout: 10_000 });
}

async function assertZeroFetchBeforeGumOnTap(
  targetPage: Page,
  label: string,
  performTap: () => Promise<void>,
): Promise<void> {
  const gumBefore = await targetPage.evaluate(() => window.__SPEAKUP_IOS_MIC_AUDIT__?.gumCalls ?? 0);
  await targetPage.evaluate(() => window.__SPEAKUP_IOS_MIC_AUDIT__?.armGestureCheck());
  await performTap();
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const cur = await targetPage.evaluate(() => window.__SPEAKUP_IOS_MIC_AUDIT__?.gumCalls ?? 0);
    if (cur > gumBefore) break;
    await sleep(60);
  }
  const gumAfter = await targetPage.evaluate(() => window.__SPEAKUP_IOS_MIC_AUDIT__?.gumCalls ?? 0);
  const gestureReport = await targetPage.evaluate(() =>
    window.__SPEAKUP_IOS_MIC_AUDIT__?.readGestureCheck(),
  );
  assert.ok(
    gumAfter > gumBefore && gestureReport?.gumCalledSeq !== null,
    `${label}: Expected first tap to invoke navigator.mediaDevices.getUserMedia immediately (before=${gumBefore}, after=${gumAfter}, report=${JSON.stringify(gestureReport)})`,
  );
  assert.deepEqual(
    gestureReport?.fetchesBetweenGestureAndGum ?? [],
    [],
    `${label}: Expected 0 fetch() calls between user tap and getUserMedia(), found ${JSON.stringify(gestureReport?.fetchesBetweenGestureAndGum)}`,
  );
}

interface Flow6IosGateParams {
  browser: Browser;
  db: PrismaClient;
  collectors: ErrorCollectorBundle;
  laWavBytes: Buffer;
  capturedAuthToken: string;
  northChildId: string;
  child78Id: string;
  initialGuardianStorageState: Awaited<ReturnType<BrowserContext['storageState']>>;
  initialAdminStorageState: Awaited<ReturnType<BrowserContext['storageState']>>;
  createdVoiceSampleIds: string[];
  createdVoiceSampleSpeakers: Set<string>;
}

interface FlowStorageStatesResult {
  guardianStorageState: Awaited<ReturnType<BrowserContext['storageState']>>;
  adminStorageState: Awaited<ReturnType<BrowserContext['storageState']>>;
  fmp4Base64: string;
}

async function runFlow6IosMicrophoneAndMultiContainerGate(
  params: Flow6IosGateParams,
): Promise<FlowStorageStatesResult> {
  const {
    browser,
    db,
    collectors,
    laWavBytes,
    capturedAuthToken,
    northChildId,
    child78Id,
    createdVoiceSampleIds,
    createdVoiceSampleSpeakers,
  } = params;
  let currentGuardianStorageState = params.initialGuardianStorageState;
  let currentAdminStorageState = params.initialAdminStorageState;

  console.log(
    '[e2e:flow6] Running M-05 iOS multi-container binary API checks + iPhone Safari (audio/mp4-only) & WKWebView (MediaRecorder=undefined) microphone gates...',
  );

  // M-05.0: Verify HTML document Permissions-Policy allows microphone=(self) on Web routes
  for (const webCheckRoute of ['/', '/hoc', '/voice-lab', '/mua-chu', '/non-la-jump'] as const) {
    const htmlHeadRes = await fetch(`${WEB_BASE}${webCheckRoute}`, {
      signal: AbortSignal.timeout(10_000),
    });
    assert.equal(htmlHeadRes.status, 200, `M-05: Expected HTTP 200 on ${webCheckRoute}`);
    const ppHeader = htmlHeadRes.headers.get('permissions-policy') ?? '';
    assert.ok(
      ppHeader.includes('microphone=(self)') && !ppHeader.includes('microphone=()'),
      `M-05: Expected HTML Permissions-Policy on ${webCheckRoute} to allow microphone=(self), got "${ppHeader}"`,
    );
    await htmlHeadRes.arrayBuffer();
  }

  // M-05A: Direct binary iOS multi-format uploads (fMP4 AAC audio/mp4, video/mp4, empty Content-Type "",
  //        ADTS audio/aac, and 48 kHz Stereo PCM16 WAV) through live NestJS API -> Python ONNX scorer
  const { fmp4AacBytes, adtsAacBytes, stereo48kWavBytes } =
    await synthesizeIosAudioContainersFromLaWav(laWavBytes);
  const fmp4Base64 = fmp4AacBytes.toString('base64');
  const apiOriginForVoiceLab = API_BASE.replace(/\/v1$/, '');

  for (const mimeCase of [
    { label: 'fMP4 audio/mp4', mime: 'audio/mp4', bytes: fmp4AacBytes },
    { label: 'fMP4 audio/mp4;codecs=mp4a.40.2', mime: 'audio/mp4;codecs=mp4a.40.2', bytes: fmp4AacBytes },
    { label: 'fMP4 video/mp4', mime: 'video/mp4', bytes: fmp4AacBytes },
    { label: 'ADTS audio/aac', mime: 'audio/aac', bytes: adtsAacBytes },
    { label: 'WAV 48kHz stereo audio/wav', mime: 'audio/wav', bytes: stereo48kWavBytes },
    { label: 'WAV 48kHz stereo audio/wave', mime: 'audio/wave', bytes: stereo48kWavBytes },
  ] as const) {
    const scoreRes = await fetch(
      `${API_BASE}/children/${northChildId}/pronunciation-score?targetText=${encodeURIComponent('lá')}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${capturedAuthToken}`,
          'Content-Type': mimeCase.mime,
        },
        body: new Uint8Array(mimeCase.bytes),
        signal: AbortSignal.timeout(15_000),
      },
    );
    assert.ok(
      scoreRes.status === 200 || scoreRes.status === 201,
      `M-05A: Expected 200/201 on POST /pronunciation-score for ${mimeCase.label}, got ${scoreRes.status}`,
    );
    const parsedScore = PronunciationScoreResponse.parse(await scoreRes.json());
    assert.equal(parsedScore.modelId, 'wav2vec2-vi-north-pron-v2');
  }

  // Empty Content-Type "" on POST /pronunciation-score and PUT /v1/attempts/:id/audio + video/mp4 on PUT /v1/attempts/:id/audio
  {
    const emptyCtScore = await sendRawHttpBinaryRequest(
      `${API_BASE}/children/${northChildId}/pronunciation-score?targetText=${encodeURIComponent('lá')}`,
      'POST',
      {
        Authorization: `Bearer ${capturedAuthToken}`,
        'Content-Type': '',
      },
      fmp4AacBytes,
    );
    assert.ok(
      emptyCtScore.status === 200 || emptyCtScore.status === 201,
      `M-05A: Expected 200/201 on POST /pronunciation-score with empty Content-Type "", got ${emptyCtScore.status}: ${emptyCtScore.bodyText}`,
    );
    const parsedEmptyCt = PronunciationScoreResponse.parse(JSON.parse(emptyCtScore.bodyText));
    assert.equal(parsedEmptyCt.modelId, 'wav2vec2-vi-north-pron-v2');

    const eligibleExRes = await fetch(`${API_BASE}/exercises?ageBand=4-6&limit=5`, {
      headers: { Authorization: `Bearer ${capturedAuthToken}` },
      signal: AbortSignal.timeout(10_000),
    });
    assert.equal(
      eligibleExRes.status,
      200,
      `M-05A: Expected HTTP 200 on GET /v1/exercises?ageBand=4-6&limit=5, got ${eligibleExRes.status}`,
    );
    const eligibleExPayload = (await eligibleExRes.json()) as
      | Array<{ id: string }>
      | { items?: Array<{ id: string }> };
    const eligibleExList = Array.isArray(eligibleExPayload)
      ? eligibleExPayload
      : (eligibleExPayload.items ?? []);
    const firstApprovedEx = eligibleExList[0];
    assert.ok(
      firstApprovedEx?.id,
      'Expected child-eligible 4-6 exercise from GET /v1/exercises for M-05A attempt upload test',
    );

    for (const attemptUploadCase of [
      { label: 'fMP4 empty Content-Type ""', contentType: '' },
      { label: 'fMP4 video/mp4', contentType: 'video/mp4' },
      { label: 'ADTS audio/aac', contentType: 'audio/aac' },
    ] as const) {
      const payloadBuf =
        attemptUploadCase.contentType === 'audio/aac' ? adtsAacBytes : fmp4AacBytes;
      const sessRes = await fetch(`${API_BASE}/sessions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${capturedAuthToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ childId: northChildId, exerciseId: firstApprovedEx.id }),
        signal: AbortSignal.timeout(10_000),
      });
      assert.ok(sessRes.ok, `M-05A: Expected session creation 2xx, got ${sessRes.status}`);
      const sessJson = (await sessRes.json()) as { id: string };

      const attRes = await fetch(`${API_BASE}/attempts`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${capturedAuthToken}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': randomUUID(),
        },
        body: JSON.stringify({ sessionId: sessJson.id }),
        signal: AbortSignal.timeout(10_000),
      });
      assert.ok(attRes.ok, `M-05A: Expected attempt creation 2xx, got ${attRes.status}`);
      const attJson = (await attRes.json()) as { attemptId: string };

      const putAudioRes = await sendRawHttpBinaryRequest(
        `${API_BASE}/attempts/${attJson.attemptId}/audio`,
        'PUT',
        {
          Authorization: `Bearer ${capturedAuthToken}`,
          'Content-Type': attemptUploadCase.contentType,
        },
        payloadBuf,
      );
      assert.ok(
        putAudioRes.status >= 200 && putAudioRes.status < 300,
        `M-05A: Expected 2xx on PUT /v1/attempts/:id/audio for ${attemptUploadCase.label}, got ${putAudioRes.status}: ${putAudioRes.bodyText}`,
      );

      let terminalStatus = '';
      const pollDeadline = Date.now() + 20_000;
      while (Date.now() < pollDeadline) {
        const pollRes = await fetch(`${API_BASE}/attempts/${attJson.attemptId}`, {
          headers: { Authorization: `Bearer ${capturedAuthToken}` },
          signal: AbortSignal.timeout(10_000),
        });
        assert.equal(pollRes.status, 200);
        const pollJson = (await pollRes.json()) as { jobStatus?: string };
        if (pollJson.jobStatus && ['COMPLETED', 'REJECTED', 'FAILED', 'TIMED_OUT'].includes(pollJson.jobStatus)) {
          terminalStatus = pollJson.jobStatus;
          break;
        }
        await sleep(150);
      }
      assert.ok(
        terminalStatus === 'COMPLETED' || terminalStatus === 'REJECTED',
        `M-05A: Expected attempt worker decoding to finish cleanly (COMPLETED/REJECTED, not FAILED) for ${attemptUploadCase.label}, got "${terminalStatus}"`,
      );

      const closeSessRes = await fetch(`${API_BASE}/sessions/${sessJson.id}/completion`, {
        method: 'PUT',
        headers: { Authorization: `Bearer ${capturedAuthToken}` },
        signal: AbortSignal.timeout(10_000),
      });
      assert.ok(
        closeSessRes.ok,
        `M-05A: Expected 2xx closing session ${sessJson.id}, got ${closeSessRes.status}`,
      );
    }

    // Guest POST /voice-lab/transcribe with ADTS audio/aac + stale Bearer token downgrade check
    const guestVoiceLabAac = await fetch(`${apiOriginForVoiceLab}/voice-lab/transcribe`, {
      method: 'POST',
      headers: {
        'Content-Type': 'audio/aac',
        'X-Adult-Voice-Consent': 'confirmed',
        Authorization: 'Bearer stale.expired.ios.guest.token',
      },
      body: new Uint8Array(adtsAacBytes),
      signal: AbortSignal.timeout(15_000),
    });
    assert.equal(
      guestVoiceLabAac.status,
      200,
      `M-05A: Expected Guest POST /voice-lab/transcribe with audio/aac + stale Bearer token to downgrade gracefully to HTTP 200, got ${guestVoiceLabAac.status}`,
    );

    // fMP4 on /pronunciation-quick & 48 kHz stereo WAV on /game-voice-turn
    const stereoQuickRes = await fetch(
      `${API_BASE}/children/${northChildId}/pronunciation-quick?candidates=${encodeURIComponent(JSON.stringify(['lá', 'nón']))}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${capturedAuthToken}`,
          'Content-Type': 'audio/mp4',
        },
        body: new Uint8Array(fmp4AacBytes),
        signal: AbortSignal.timeout(15_000),
      },
    );
    assert.ok(
      stereoQuickRes.status === 200 || stereoQuickRes.status === 201,
      `M-05A: Expected 200/201 on POST /pronunciation-quick with fMP4 audio/mp4, got ${stereoQuickRes.status}`,
    );

    const stereoGameTurnRes = await fetch(
      `${API_BASE}/children/${northChildId}/game-voice-turn?game=G1&targetText=${encodeURIComponent('lá')}&foilText=${encodeURIComponent('ná')}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${capturedAuthToken}`,
          'Content-Type': 'audio/wav',
        },
        body: new Uint8Array(stereo48kWavBytes),
        signal: AbortSignal.timeout(15_000),
      },
    );
    assert.ok(
      stereoGameTurnRes.status === 200 || stereoGameTurnRes.status === 201,
      `M-05A: Expected 200/201 on POST /game-voice-turn with 48 kHz stereo WAV, got ${stereoGameTurnRes.status}`,
    );
  }
  console.log(
    '[e2e:flow6:api] PASS — fMP4 AAC (audio/mp4, video/mp4, empty Content-Type ""), ADTS audio/aac, and 48 kHz Stereo WAV decoded & scored HTTP 200.',
  );

  // M-05B.1: iPhone Safari Emulation (390x844, isMobile: true, hasTouch: true, audio/mp4-only) — GUEST flows
  const iphoneGuestCtx = await createCleanContext(browser, {
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 3,
    locale: 'vi-VN',
    userAgent: IPHONE_15_SAFARI_UA,
  });
  await installIphoneSafariMediaEmulation(iphoneGuestCtx, 'safari-mp4-only', fmp4Base64);
  const iphoneGuestPage = await iphoneGuestCtx.newPage();
  attachErrorCollectors(iphoneGuestPage, 'iphone-safari-guest', collectors);

  // 1) Guest /: 1-tap primary trial microphone CTA opens getUserMedia immediately (0 fetch before getUserMedia)
  await iphoneGuestPage.goto(`${WEB_BASE}/`, { waitUntil: 'networkidle' });
  const iosCapsCheck = await iphoneGuestPage.evaluate(() => ({
    webmSupported: window.MediaRecorder.isTypeSupported('audio/webm'),
    webmOpusSupported: window.MediaRecorder.isTypeSupported('audio/webm;codecs=opus'),
    mp4Supported: window.MediaRecorder.isTypeSupported('audio/mp4'),
  }));
  assert.deepEqual(
    iosCapsCheck,
    { webmSupported: false, webmOpusSupported: false, mp4Supported: true },
    `M-05B: Expected iPhone Safari MediaRecorder to reject audio/webm* and support audio/mp4, got ${JSON.stringify(iosCapsCheck)}`,
  );

  const guestHomeMicSel =
    '[data-testid="home.guest.try-mic-btn"], [data-testid="home.guest.record-btn"], [data-testid="home.quick-try.mic-btn"], [data-testid="home.voice-deck.try-ln-mic"]';
  const tryLnMicLoc = iphoneGuestPage.locator(guestHomeMicSel).first();
  await tryLnMicLoc.waitFor({ state: 'visible', timeout: 10_000 });
  await tryLnMicLoc.scrollIntoViewIfNeeded();
  await assertZeroFetchBeforeGumOnTap(iphoneGuestPage, 'I-05 Guest / 1-tap mic', async () => {
    await tryLnMicLoc.tap();
  });
  await sleep(850);
  // Stop inline guest home recording if still active so stream releases cleanly
  const guestHomeStopLoc = iphoneGuestPage
    .locator(
      '[data-testid="home.guest.stop-mic-btn"], [data-testid="home.guest.try-mic-btn"][aria-pressed="true"], [data-testid="home.voice-deck.try-ln-mic"][aria-pressed="true"]',
    )
    .first();
  if ((await guestHomeStopLoc.count()) > 0 && (await guestHomeStopLoc.isVisible())) {
    await guestHomeStopLoc.tap();
    await sleep(300);
  }

  // 2) Guest /voice-lab: adult-consent defaults to unchecked (v25), HTML disabled === false,
  //    and 1st tap directly on voice-lab.record-btn auto-confirms consent + calls getUserMedia (0 fetch before getUserMedia) -> HTTP 200
  await iphoneGuestPage.goto(`${WEB_BASE}/voice-lab`, { waitUntil: 'networkidle' });
  const vlConsent = iphoneGuestPage.getByTestId('voice-lab.adult-consent');
  const vlRecordBtn = iphoneGuestPage.getByTestId('voice-lab.record-btn');
  await vlConsent.waitFor({ state: 'visible', timeout: 15_000 });
  await vlRecordBtn.waitFor({ state: 'visible', timeout: 15_000 });
  assert.equal(await vlConsent.isChecked(), false, 'M-05B: voice-lab.adult-consent must default to unchecked');
  const vlHtmlDisabled = await vlRecordBtn.evaluate(el => (el as HTMLButtonElement).disabled);
  assert.equal(
    vlHtmlDisabled,
    false,
    'M-05B: voice-lab.record-btn must not have HTML disabled=true on iPhone Safari when adult-consent is unchecked',
  );

  const vlTranscribePromise = iphoneGuestPage.waitForResponse(
    res => res.url().includes('/voice-lab/transcribe') && res.request().method() === 'POST',
    { timeout: 20_000 },
  );
  await vlRecordBtn.scrollIntoViewIfNeeded();
  const vlAriaDisabled = await vlRecordBtn.getAttribute('aria-disabled');
  await assertZeroFetchBeforeGumOnTap(
    iphoneGuestPage,
    'I-05 Guest /voice-lab 1-tap mic',
    async () => {
      if (vlAriaDisabled === 'true') {
        await vlRecordBtn.tap({ force: true });
      } else {
        await vlRecordBtn.tap();
      }
    },
  );
  await iphoneGuestPage.getByTestId('voice-lab.stop-btn').waitFor({ state: 'visible', timeout: 8_000 });
  assert.equal(
    await vlConsent.isChecked(),
    true,
    'I-05: 1st tap on voice-lab.record-btn must auto-check voice-lab.adult-consent and begin recording',
  );
  await sleep(900);
  const [vlTranscribeRes] = await Promise.all([
    vlTranscribePromise,
    iphoneGuestPage.getByTestId('voice-lab.stop-btn').tap(),
  ]);
  assert.equal(
    vlTranscribeRes.status(),
    200,
    `M-05B: Expected HTTP 200 from Guest POST /voice-lab/transcribe on iPhone Safari, got ${vlTranscribeRes.status()}`,
  );
  await iphoneGuestPage.getByTestId('voice-lab.result').waitFor({ state: 'visible', timeout: 15_000 });

  // 3) Guest /hoc on iPhone Safari: 1-tap direct hoc.speak.record-btn (NO pre-click on guest banner) -> 0 fetch before getUserMedia -> HTTP 200
  await iphoneGuestPage.goto(`${WEB_BASE}/hoc`, { waitUntil: 'networkidle' });
  await iphoneGuestPage.getByTestId('hoc.start-today-lesson').waitFor({ state: 'visible', timeout: 15_000 });
  await iphoneGuestPage.getByTestId('hoc.start-today-lesson').tap();
  await iphoneGuestPage.getByTestId('hoc.lesson.player').waitFor({ state: 'visible', timeout: 15_000 });
  await advanceHocPlayerToSpeakingTurn(iphoneGuestPage, { skipGuestBannerPreClick: true });

  const guestHocScorePromise = iphoneGuestPage.waitForResponse(
    res => res.url().includes('/voice-lab/transcribe') && res.request().method() === 'POST',
    { timeout: 20_000 },
  );
  const guestHocRecBtn = iphoneGuestPage.getByTestId('hoc.speak.record-btn');
  await guestHocRecBtn.scrollIntoViewIfNeeded();
  await assertZeroFetchBeforeGumOnTap(iphoneGuestPage, 'I-05 Guest /hoc 1-tap mic', async () => {
    await guestHocRecBtn.tap();
  });
  await iphoneGuestPage
    .locator('[data-testid="hoc.speak.record-btn"].hoc-recording')
    .waitFor({ state: 'visible', timeout: 8_000 });
  await sleep(950);
  if ((await iphoneGuestPage.locator('[data-testid="hoc.speak.record-btn"].hoc-recording').count()) > 0) {
    await iphoneGuestPage.getByTestId('hoc.speak.record-btn').tap();
  }
  const guestHocScoreRes = await guestHocScorePromise;
  assert.equal(
    guestHocScoreRes.status(),
    200,
    `M-05B: Expected Guest /hoc speaking turn on iPhone Safari to score via POST /voice-lab/transcribe (HTTP 200), got ${guestHocScoreRes.status()}`,
  );
  await iphoneGuestPage.getByTestId('hoc.syllable-feedback').waitFor({ state: 'visible', timeout: 12_000 });

  // 4) Guest /mua-chu on iPhone Safari: 1-tap direct word-rain.start-btn (NO pre-click on guest banner) -> 0 fetch before getUserMedia -> HTTP 200
  await iphoneGuestPage.goto(`${WEB_BASE}/mua-chu`, { waitUntil: 'networkidle' });
  const guestWrStartBtn = iphoneGuestPage.getByTestId('word-rain.start-btn');
  await guestWrStartBtn.waitFor({ state: 'visible', timeout: 15_000 });
  await guestWrStartBtn.scrollIntoViewIfNeeded();
  await assertZeroFetchBeforeGumOnTap(
    iphoneGuestPage,
    'I-05 Guest /mua-chu 1-tap start mic',
    async () => {
      await guestWrStartBtn.tap();
    },
  );
  await sleep(600);
  const guestWrCardsDeadline = Date.now() + 5_000;
  while (Date.now() < guestWrCardsDeadline) {
    const hasCard = await iphoneGuestPage.evaluate(() => {
      const st = window.__SPEAKUP_TEST_WORD_RAIN__?.getState?.();
      return Boolean(st && st.phase === 'Falling' && st.cards.length > 0);
    });
    if (hasCard) break;
    await sleep(80);
  }
  const guestWrTranscribePromise = iphoneGuestPage.waitForResponse(
    res => res.url().includes('/voice-lab/transcribe') && res.request().method() === 'POST',
    { timeout: 15_000 },
  );
  await iphoneGuestPage.evaluate(async (b64: string) => {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    await window.__SPEAKUP_TEST_WORD_RAIN__?.injectWavBlob?.(new Blob([bytes], { type: 'audio/mp4' }));
  }, fmp4Base64);
  const guestWrTranscribeRes = await guestWrTranscribePromise;
  assert.equal(
    guestWrTranscribeRes.status(),
    200,
    `M-05B: Expected Guest /mua-chu speech turn to score via POST /voice-lab/transcribe (HTTP 200), got ${guestWrTranscribeRes.status()}`,
  );

  // 5) Guest /non-la-jump on iPhone Safari: 1-tap direct nonla-runner.start-btn (NO pre-click on guest banner) -> 0 fetch before getUserMedia
  await iphoneGuestPage.goto(`${WEB_BASE}/non-la-jump`, { waitUntil: 'networkidle' });
  const guestNlrStartBtn = iphoneGuestPage.getByTestId('nonla-runner.start-btn');
  await guestNlrStartBtn.waitFor({ state: 'visible', timeout: 15_000 });
  await guestNlrStartBtn.scrollIntoViewIfNeeded();
  await assertZeroFetchBeforeGumOnTap(
    iphoneGuestPage,
    'I-05 Guest /non-la-jump 1-tap start mic',
    async () => {
      await guestNlrStartBtn.tap();
    },
  );

  const guestIosAudit = await iphoneGuestPage.evaluate(() => window.__SPEAKUP_IOS_MIC_AUDIT__);
  assert.equal(
    guestIosAudit?.forced16kAudioCtxCount ?? 0,
    0,
    `M-05B: Expected 0 forced { sampleRate: 16000 } AudioContext constructors on Guest iPhone Safari, got ${guestIosAudit?.forced16kAudioCtxCount}`,
  );
  await iphoneGuestCtx.close();

  // M-05B.2: iPhone Safari Emulation (390x844, audio/mp4-only) — AUTHENTICATED PARENT (incl. 7-8yo assentGrantedAt=null)
  await db.childProfile.update({
    where: { id: child78Id },
    data: { assentGrantedAt: null, consentActive: true },
  });

  const iphoneParentCtx = await createCleanContext(browser, {
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 3,
    locale: 'vi-VN',
    userAgent: IPHONE_15_SAFARI_UA,
    storageState: currentGuardianStorageState,
  });
  await installIphoneSafariMediaEmulation(iphoneParentCtx, 'safari-mp4-only', fmp4Base64);
  const iphoneParentPage = await iphoneParentCtx.newPage();
  attachErrorCollectors(iphoneParentPage, 'iphone-safari-parent', collectors);

  // 1) Authenticated /hoc with 7-8yo child (assentGrantedAt initially null) -> 1-tap or auto-synced assent -> record & score 200
  await withExpectedAuthFailure(collectors, async () => {
    await iphoneParentPage.goto(`${WEB_BASE}/hoc`, { waitUntil: 'networkidle' });
    await iphoneParentPage.getByTestId('hoc.child.select').waitFor({ state: 'visible', timeout: 15_000 });
    await iphoneParentPage.getByTestId('hoc.child.select').selectOption(child78Id);
    await sleep(350);
    await grant78ChildAssentIfVisible(iphoneParentPage);
  });
  await iphoneParentPage.getByTestId('hoc.start-today-lesson').waitFor({ state: 'visible', timeout: 15_000 });
  await iphoneParentPage.getByTestId('hoc.start-today-lesson').tap();
  await iphoneParentPage.getByTestId('hoc.lesson.player').waitFor({ state: 'visible', timeout: 15_000 });
  await advanceHocPlayerToSpeakingTurn(iphoneParentPage);
  await grant78ChildAssentIfVisible(iphoneParentPage);

  const hoc78ScorePromise = iphoneParentPage.waitForResponse(
    res =>
      res.url().includes(`/v1/children/${child78Id}/pronunciation-score`) &&
      res.request().method() === 'POST',
    { timeout: 20_000 },
  );
  await iphoneParentPage.getByTestId('hoc.speak.record-btn').scrollIntoViewIfNeeded();
  await assertZeroFetchBeforeGumOnTap(
    iphoneParentPage,
    'I-05 Parent 7-8yo /hoc 1-tap mic',
    async () => {
      await iphoneParentPage.getByTestId('hoc.speak.record-btn').tap();
    },
  );
  await iphoneParentPage
    .locator('[data-testid="hoc.speak.record-btn"].hoc-recording')
    .waitFor({ state: 'visible', timeout: 8_000 });
  await sleep(950);
  if ((await iphoneParentPage.locator('[data-testid="hoc.speak.record-btn"].hoc-recording').count()) > 0) {
    await iphoneParentPage.getByTestId('hoc.speak.record-btn').tap();
  }
  const hoc78ScoreRes = await hoc78ScorePromise;
  assert.ok(
    hoc78ScoreRes.status() === 200 || hoc78ScoreRes.status() === 201,
    `M-05B: Expected 200/201 on 7-8yo /hoc POST /pronunciation-score on iPhone Safari, got ${hoc78ScoreRes.status()}`,
  );
  await iphoneParentPage.getByTestId('hoc.syllable-feedback').waitFor({ state: 'visible', timeout: 12_000 });
  const child78AfterHoc = await db.childProfile.findUnique({ where: { id: child78Id } });
  assert.ok(
    child78AfterHoc?.assentGrantedAt,
    'M-05B: Expected 7-8yo child assentGrantedAt to be persisted in PostgreSQL after /hoc iPhone flow',
  );

  // 2) Authenticated / (ChildPracticeView) on iPhone Safari (audio/mp4-only)
  await iphoneParentPage.goto(`${WEB_BASE}/`, { waitUntil: 'networkidle' });
  await grant78ChildAssentIfVisible(iphoneParentPage);
  const iosHomeRecBtn = iphoneParentPage.locator('[data-testid="child.practice.record-btn"]:not([disabled])');
  await iosHomeRecBtn.waitFor({ state: 'visible', timeout: 15_000 });
  await iosHomeRecBtn.scrollIntoViewIfNeeded();
  const iosAttemptPutPromise = iphoneParentPage.waitForResponse(
    res => /\/v1\/attempts\/[^/]+\/audio/.test(res.url()) && res.request().method() === 'PUT',
    { timeout: 20_000 },
  );
  await assertZeroFetchBeforeGumOnTap(
    iphoneParentPage,
    'I-05 Parent / ChildPracticeView 1-tap mic',
    async () => {
      await iosHomeRecBtn.tap();
    },
  );
  await iphoneParentPage
    .locator('[data-testid="child.practice.record-btn"][aria-pressed="true"]')
    .waitFor({ state: 'visible', timeout: 6_000 });
  await sleep(900);
  if (
    (await iphoneParentPage
      .locator('[data-testid="child.practice.record-btn"][aria-pressed="true"]')
      .count()) > 0
  ) {
    await iphoneParentPage.getByTestId('child.practice.record-btn').tap();
  }
  const iosAttemptPutRes = await iosAttemptPutPromise;
  assert.ok(
    iosAttemptPutRes.status() >= 200 && iosAttemptPutRes.status() < 300,
    `M-05B: Expected 2xx from PUT /v1/attempts/:id/audio on iPhone Safari /, got ${iosAttemptPutRes.status()}`,
  );
  await iphoneParentPage.getByTestId('child.practice.evidence').waitFor({ state: 'visible', timeout: 20_000 });

  // 3) Authenticated SpeechGamesHub G2 on / (synchronous gesture unlock before fetch)
  await iphoneParentPage.getByTestId('child.dock.games').scrollIntoViewIfNeeded();
  await iphoneParentPage.getByTestId('child.dock.games').tap();
  await iphoneParentPage.getByTestId('child.games.view').waitFor({ state: 'visible', timeout: 15_000 });
  await grant78ChildAssentIfVisible(iphoneParentPage);
  await iphoneParentPage.getByTestId('start-game-G2').waitFor({ state: 'visible', timeout: 15_000 });
  await iphoneParentPage.getByTestId('start-game-G2').scrollIntoViewIfNeeded();
  await iphoneParentPage.getByTestId('start-game-G2').tap();
  await iphoneParentPage.getByTestId('game-stage-G2').waitFor({ state: 'visible', timeout: 15_000 });
  await iphoneParentPage.getByTestId('game-exit-btn').tap();

  // 4) Authenticated /mua-chu on iPhone Safari (7-8yo & northChild)
  await db.childProfile.update({
    where: { id: child78Id },
    data: { assentGrantedAt: null },
  });
  await withExpectedAuthFailure(collectors, async () => {
    await iphoneParentPage.goto(`${WEB_BASE}/mua-chu`, { waitUntil: 'networkidle' });
    await iphoneParentPage.getByTestId('mua-chu.child-select').waitFor({ state: 'visible', timeout: 15_000 });
    await iphoneParentPage.getByTestId('mua-chu.child-select').selectOption(child78Id);
    await sleep(250);
    await grant78ChildAssentIfVisible(iphoneParentPage);
  });
  const gumBeforeAuthWr = await iphoneParentPage.evaluate(
    () => window.__SPEAKUP_IOS_MIC_AUDIT__?.gumCalls ?? 0,
  );
  await iphoneParentPage.getByTestId('word-rain.start-btn').scrollIntoViewIfNeeded();
  await iphoneParentPage.getByTestId('word-rain.start-btn').tap();
  await sleep(1000);
  const gumAfterAuthWr = await iphoneParentPage.evaluate(
    () => window.__SPEAKUP_IOS_MIC_AUDIT__?.gumCalls ?? 0,
  );
  assert.ok(
    gumAfterAuthWr > gumBeforeAuthWr,
    `M-05B: Expected authenticated 7-8yo /mua-chu on iPhone Safari to open microphone (before=${gumBeforeAuthWr}, after=${gumAfterAuthWr})`,
  );
  const authWrCardsDeadline = Date.now() + 5_000;
  while (Date.now() < authWrCardsDeadline) {
    const hasCard = await iphoneParentPage.evaluate(() => {
      const st = window.__SPEAKUP_TEST_WORD_RAIN__?.getState?.();
      return Boolean(st && st.phase === 'Falling' && st.cards.length > 0);
    });
    if (hasCard) break;
    await sleep(80);
  }
  const authWrQuickPromise = iphoneParentPage.waitForResponse(
    res => res.url().includes('/pronunciation-quick') && res.request().method() === 'POST',
    { timeout: 15_000 },
  );
  await iphoneParentPage.evaluate(async (b64: string) => {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    await window.__SPEAKUP_TEST_WORD_RAIN__?.injectWavBlob?.(new Blob([bytes], { type: 'audio/mp4' }));
  }, fmp4Base64);
  const authWrQuickRes = await authWrQuickPromise;
  assert.ok(
    authWrQuickRes.status() === 200 || authWrQuickRes.status() === 201,
    `M-05B: Expected 200/201 from authenticated /mua-chu /pronunciation-quick with audio/mp4 on iPhone Safari, got ${authWrQuickRes.status()}`,
  );

  // 5) Authenticated /non-la-jump on iPhone Safari
  await iphoneParentPage.goto(`${WEB_BASE}/non-la-jump`, { waitUntil: 'networkidle' });
  await iphoneParentPage.getByTestId('non-la-jump.child-select').waitFor({ state: 'visible', timeout: 15_000 });
  await iphoneParentPage.getByTestId('non-la-jump.child-select').selectOption(northChildId);
  const gumBeforeAuthNlr = await iphoneParentPage.evaluate(
    () => window.__SPEAKUP_IOS_MIC_AUDIT__?.gumCalls ?? 0,
  );
  await iphoneParentPage.getByTestId('nonla-runner.start-btn').scrollIntoViewIfNeeded();
  await iphoneParentPage.getByTestId('nonla-runner.start-btn').tap();
  await sleep(700);
  const gumAfterAuthNlr = await iphoneParentPage.evaluate(
    () => window.__SPEAKUP_IOS_MIC_AUDIT__?.gumCalls ?? 0,
  );
  assert.ok(
    gumAfterAuthNlr > gumBeforeAuthNlr,
    `M-05B: Expected authenticated /non-la-jump on iPhone Safari to open microphone (before=${gumBeforeAuthNlr}, after=${gumAfterAuthNlr})`,
  );

  const parentIosAudit = await iphoneParentPage.evaluate(() => window.__SPEAKUP_IOS_MIC_AUDIT__);
  assert.equal(
    parentIosAudit?.forced16kAudioCtxCount ?? 0,
    0,
    `M-05B: Expected 0 forced { sampleRate: 16000 } AudioContext constructors on Parent iPhone Safari, got ${parentIosAudit?.forced16kAudioCtxCount}`,
  );
  currentGuardianStorageState = await iphoneParentCtx.storageState();
  await iphoneParentCtx.close();

  // M-05B.3: iPhone Safari Emulation (390x844, audio/mp4-only) — ADMIN /quan-tri/thu-mau real WebAudio 16 kHz WAV capture
  const iphoneAdminCtx = await createCleanContext(browser, {
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 3,
    locale: 'vi-VN',
    userAgent: IPHONE_15_SAFARI_UA,
    storageState: currentAdminStorageState,
  });
  await installIphoneSafariMediaEmulation(iphoneAdminCtx, 'safari-mp4-only', fmp4Base64);
  const iphoneAdminPage = await iphoneAdminCtx.newPage();
  attachErrorCollectors(iphoneAdminPage, 'iphone-safari-admin', collectors);

  await iphoneAdminPage.goto(`${WEB_BASE}/quan-tri/thu-mau`, { waitUntil: 'networkidle' });
  await iphoneAdminPage.getByTestId('thu-mau.consent-checkbox').waitFor({ state: 'visible', timeout: 15_000 });
  await iphoneAdminPage.getByTestId('thu-mau.consent-checkbox').check();
  createdVoiceSampleSpeakers.add('nguoimau_ios_01');
  await iphoneAdminPage.getByTestId('thu-mau.speaker-id-input').fill('nguoimau_ios_01');
  await iphoneAdminPage.getByTestId('thu-mau.record-btn').scrollIntoViewIfNeeded();
  await iphoneAdminPage.getByTestId('thu-mau.record-btn').tap();
  await iphoneAdminPage.getByTestId('thu-mau.stop-btn').waitFor({ state: 'visible', timeout: 5_000 });
  await sleep(800);
  await iphoneAdminPage.getByTestId('thu-mau.stop-btn').tap();
  await iphoneAdminPage.getByTestId('thu-mau.wav-meta').waitFor({ state: 'visible', timeout: 8_000 });
  const iosSaveSamplePromise = iphoneAdminPage.waitForResponse(
    res => res.url().endsWith('/v1/admin/voice-samples') && res.request().method() === 'POST',
    { timeout: 15_000 },
  );
  await iphoneAdminPage.getByTestId('thu-mau.save-sample-btn').scrollIntoViewIfNeeded();
  const [iosSaveSampleRes] = await Promise.all([
    iosSaveSamplePromise,
    iphoneAdminPage.getByTestId('thu-mau.save-sample-btn').tap(),
  ]);
  assert.ok(
    iosSaveSampleRes.status() === 200 || iosSaveSampleRes.status() === 201,
    `M-05B: Expected 200/201 saving 16 kHz WAV on /quan-tri/thu-mau on iPhone Safari, got ${iosSaveSampleRes.status()}`,
  );
  const iosSavedSampleJson = (await iosSaveSampleRes.json().catch(() => ({}))) as { id?: string };
  if (iosSavedSampleJson.id) createdVoiceSampleIds.push(iosSavedSampleJson.id);
  currentAdminStorageState = await iphoneAdminCtx.storageState();
  await iphoneAdminCtx.close();

  // M-05C: WKWebView iOS Emulation (390x844, typeof MediaRecorder === 'undefined')
  //        Verify Tier-1 WebAudio PCM16 16 kHz WAV capture works without MediaRecorder on /, /hoc, /voice-lab, /quan-tri/thu-mau
  const wkParentCtx = await createCleanContext(browser, {
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 3,
    locale: 'vi-VN',
    userAgent: IPHONE_15_SAFARI_UA,
    storageState: currentGuardianStorageState,
  });
  await installIphoneSafariMediaEmulation(wkParentCtx, 'wkwebview-no-mediarecorder', fmp4Base64);
  const wkParentPage = await wkParentCtx.newPage();
  attachErrorCollectors(wkParentPage, 'wkwebview-parent', collectors);

  // 1) WKWebView / (typeof MediaRecorder === 'undefined')
  await wkParentPage.goto(`${WEB_BASE}/`, { waitUntil: 'networkidle' });
  assert.equal(
    await wkParentPage.evaluate(() => typeof window.MediaRecorder === 'undefined'),
    true,
    'M-05C: Expected typeof window.MediaRecorder === "undefined" in WKWebView context',
  );
  await grant78ChildAssentIfVisible(wkParentPage);
  const wkHomeRecBtn = wkParentPage.locator('[data-testid="child.practice.record-btn"]:not([disabled])');
  await wkHomeRecBtn.waitFor({ state: 'visible', timeout: 15_000 });
  await wkHomeRecBtn.scrollIntoViewIfNeeded();
  const wkAttemptPutPromise = wkParentPage.waitForResponse(
    res => /\/v1\/attempts\/[^/]+\/audio/.test(res.url()) && res.request().method() === 'PUT',
    { timeout: 20_000 },
  );
  await wkHomeRecBtn.tap();
  await wkParentPage
    .locator('[data-testid="child.practice.record-btn"][aria-pressed="true"]')
    .waitFor({ state: 'visible', timeout: 6_000 });
  await sleep(900);
  if (
    (await wkParentPage
      .locator('[data-testid="child.practice.record-btn"][aria-pressed="true"]')
      .count()) > 0
  ) {
    await wkParentPage.getByTestId('child.practice.record-btn').tap();
  }
  const wkAttemptPutRes = await wkAttemptPutPromise;
  assert.ok(
    wkAttemptPutRes.status() >= 200 && wkAttemptPutRes.status() < 300,
    `M-05C: Expected 2xx from PUT /v1/attempts/:id/audio in WKWebView (MediaRecorder=undefined), got ${wkAttemptPutRes.status()}`,
  );
  await wkParentPage.getByTestId('child.practice.evidence').waitFor({ state: 'visible', timeout: 20_000 });

  // 2) WKWebView /hoc (typeof MediaRecorder === 'undefined')
  await wkParentPage.goto(`${WEB_BASE}/hoc`, { waitUntil: 'networkidle' });
  await wkParentPage.getByTestId('hoc.child.select').waitFor({ state: 'visible', timeout: 15_000 });
  await wkParentPage.getByTestId('hoc.child.select').selectOption(northChildId);
  await wkParentPage.getByTestId('hoc.start-today-lesson').waitFor({ state: 'visible', timeout: 15_000 });
  await wkParentPage.getByTestId('hoc.start-today-lesson').tap();
  await wkParentPage.getByTestId('hoc.lesson.player').waitFor({ state: 'visible', timeout: 15_000 });
  await advanceHocPlayerToSpeakingTurn(wkParentPage);

  const wkHocScorePromise = wkParentPage.waitForResponse(
    res => res.url().includes('/pronunciation-score') && res.request().method() === 'POST',
    { timeout: 20_000 },
  );
  await wkParentPage.getByTestId('hoc.speak.record-btn').scrollIntoViewIfNeeded();
  await wkParentPage.getByTestId('hoc.speak.record-btn').tap();
  await wkParentPage
    .locator('[data-testid="hoc.speak.record-btn"].hoc-recording')
    .waitFor({ state: 'visible', timeout: 8_000 });
  await sleep(950);
  if ((await wkParentPage.locator('[data-testid="hoc.speak.record-btn"].hoc-recording').count()) > 0) {
    await wkParentPage.getByTestId('hoc.speak.record-btn').tap();
  }
  const wkHocScoreRes = await wkHocScorePromise;
  assert.ok(
    wkHocScoreRes.status() === 200 || wkHocScoreRes.status() === 201,
    `M-05C: Expected 200/201 from /hoc POST /pronunciation-score in WKWebView (MediaRecorder=undefined), got ${wkHocScoreRes.status()}`,
  );
  await wkParentPage.getByTestId('hoc.syllable-feedback').waitFor({ state: 'visible', timeout: 12_000 });

  // 3) WKWebView /voice-lab (typeof MediaRecorder === 'undefined')
  await wkParentPage.goto(`${WEB_BASE}/voice-lab`, { waitUntil: 'networkidle' });
  await wkParentPage.getByTestId('voice-lab.adult-consent').waitFor({ state: 'visible', timeout: 15_000 });
  await wkParentPage.getByTestId('voice-lab.adult-consent').check();
  const wkVlPromise = wkParentPage.waitForResponse(
    res => res.url().includes('/voice-lab/transcribe') && res.request().method() === 'POST',
    { timeout: 20_000 },
  );
  await wkParentPage.getByTestId('voice-lab.record-btn').scrollIntoViewIfNeeded();
  await wkParentPage.getByTestId('voice-lab.record-btn').tap();
  await wkParentPage.getByTestId('voice-lab.stop-btn').waitFor({ state: 'visible', timeout: 8_000 });
  await sleep(900);
  const [wkVlRes] = await Promise.all([
    wkVlPromise,
    wkParentPage.getByTestId('voice-lab.stop-btn').tap(),
  ]);
  assert.equal(
    wkVlRes.status(),
    200,
    `M-05C: Expected HTTP 200 from /voice-lab POST /voice-lab/transcribe in WKWebView (MediaRecorder=undefined), got ${wkVlRes.status()}`,
  );
  await wkParentPage.getByTestId('voice-lab.result').waitFor({ state: 'visible', timeout: 15_000 });
  currentGuardianStorageState = await wkParentCtx.storageState();
  await wkParentCtx.close();

  // 4) WKWebView /quan-tri/thu-mau (typeof MediaRecorder === 'undefined')
  const wkAdminCtx = await createCleanContext(browser, {
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 3,
    locale: 'vi-VN',
    userAgent: IPHONE_15_SAFARI_UA,
    storageState: currentAdminStorageState,
  });
  await installIphoneSafariMediaEmulation(wkAdminCtx, 'wkwebview-no-mediarecorder', fmp4Base64);
  const wkAdminPage = await wkAdminCtx.newPage();
  attachErrorCollectors(wkAdminPage, 'wkwebview-admin', collectors);
  await wkAdminPage.goto(`${WEB_BASE}/quan-tri/thu-mau`, { waitUntil: 'networkidle' });
  assert.equal(
    await wkAdminPage.evaluate(() => typeof window.MediaRecorder === 'undefined'),
    true,
  );
  await wkAdminPage.getByTestId('thu-mau.consent-checkbox').waitFor({ state: 'visible', timeout: 15_000 });
  await wkAdminPage.getByTestId('thu-mau.consent-checkbox').check();
  await wkAdminPage.getByTestId('thu-mau.speaker-id-input').fill('nguoimau_ios_01');
  await wkAdminPage.getByTestId('thu-mau.record-btn').scrollIntoViewIfNeeded();
  await wkAdminPage.getByTestId('thu-mau.record-btn').tap();
  await wkAdminPage.getByTestId('thu-mau.stop-btn').waitFor({ state: 'visible', timeout: 5_000 });
  await sleep(800);
  await wkAdminPage.getByTestId('thu-mau.stop-btn').tap();
  await wkAdminPage.getByTestId('thu-mau.wav-meta').waitFor({ state: 'visible', timeout: 8_000 });
  currentAdminStorageState = await wkAdminCtx.storageState();
  await wkAdminCtx.close();

  console.log(
    '[e2e:flow6] PASS — Verified M-05 iOS multi-container binary uploads (fMP4 audio/mp4, video/mp4, empty Content-Type "", ADTS audio/aac, 48 kHz Stereo WAV), iPhone Safari (390x844, audio/mp4-only) across Guest & Parent (incl. 7-8yo assent) & Admin, and WKWebView (MediaRecorder=undefined) WebAudio 16 kHz WAV capture.',
  );

  return {
    guardianStorageState: currentGuardianStorageState,
    adminStorageState: currentAdminStorageState,
    fmp4Base64,
  };
}

interface Flow7WebkitAndMultiRoleParams {
  browser: Browser;
  db: PrismaClient;
  collectors: ErrorCollectorBundle;
  fmp4Base64: string;
  northChildId: string;
  child78Id: string;
  guardianStorageState: Awaited<ReturnType<BrowserContext['storageState']>>;
  adminStorageState: Awaited<ReturnType<BrowserContext['storageState']>>;
  zoom200Audits: Zoom200AuditMetrics[];
}

async function runFlow7WebkitRetinaAndIosFirstTapGate(
  params: Flow7WebkitAndMultiRoleParams,
): Promise<void> {
  const {
    browser,
    db,
    collectors,
    fmp4Base64,
    northChildId,
    child78Id,
    zoom200Audits,
  } = params;
  let currentGuardianStorageState = params.guardianStorageState;
  let currentAdminStorageState = params.adminStorageState;

  console.log(
    '[e2e:flow7] Running I-05 multi-role 1st-tap getUserMedia (0 fetch before getUserMedia for ADMIN !childId, Guest, Parent 4-6/7-8, Zalo WebView) + real Playwright WebKit Retina 3x (390x844 @ 3x) Vietnamese .woff2 & above-the-fold UI gates...',
  );

  // I-05A.1: ADMIN account WITHOUT childId (hasAuth === true && childId === null — default VPS account!)
  //          Must unlock 1-tap synchronous getUserMedia (0 fetch before getUserMedia) & score ONNX 200 via /voice-lab/transcribe
  const adminTrialCtx = await createCleanContext(browser, {
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 3,
    locale: 'vi-VN',
    userAgent: IPHONE_15_SAFARI_UA,
    storageState: currentAdminStorageState,
  });
  await installIphoneSafariMediaEmulation(adminTrialCtx, 'safari-mp4-only', fmp4Base64);
  const adminTrialPage = await adminTrialCtx.newPage();
  attachErrorCollectors(adminTrialPage, 'iphone-admin-no-child', collectors);

  // 1) ADMIN (!childId) on /: child.practice.record-btn enabled -> 1-tap getUserMedia (0 fetch before getUserMedia) -> /voice-lab/transcribe 200
  await adminTrialPage.goto(`${WEB_BASE}/`, { waitUntil: 'networkidle' });
  const adminHomeRecBtn = adminTrialPage.getByTestId('child.practice.record-btn');
  await adminHomeRecBtn.waitFor({ state: 'visible', timeout: 15_000 });
  assert.equal(
    await adminHomeRecBtn.evaluate(el => (el as HTMLButtonElement).disabled),
    false,
    'I-05A: Expected child.practice.record-btn to be enabled for ADMIN account without childId on /',
  );
  const adminHomeScorePromise = adminTrialPage.waitForResponse(
    res => res.url().includes('/voice-lab/transcribe') && res.request().method() === 'POST',
    { timeout: 20_000 },
  );
  await adminHomeRecBtn.scrollIntoViewIfNeeded();
  await assertZeroFetchBeforeGumOnTap(
    adminTrialPage,
    'I-05A ADMIN (!childId) / 1-tap mic',
    async () => {
      await adminHomeRecBtn.tap();
    },
  );
  await adminTrialPage
    .locator('[data-testid="child.practice.record-btn"][aria-pressed="true"]')
    .waitFor({ state: 'visible', timeout: 6_000 });
  await sleep(900);
  if (
    (await adminTrialPage
      .locator('[data-testid="child.practice.record-btn"][aria-pressed="true"]')
      .count()) > 0
  ) {
    await adminHomeRecBtn.tap();
  }
  const adminHomeScoreRes = await adminHomeScorePromise;
  assert.equal(
    adminHomeScoreRes.status(),
    200,
    `I-05A: Expected HTTP 200 from POST /voice-lab/transcribe for ADMIN (!childId) on /, got ${adminHomeScoreRes.status()}`,
  );

  // 2) ADMIN (!childId) on SpeechGamesHub (/ -> child.dock.games -> start-game-G2)
  await adminTrialPage.getByTestId('child.dock.games').scrollIntoViewIfNeeded();
  await adminTrialPage.getByTestId('child.dock.games').tap();
  await adminTrialPage.getByTestId('child.games.view').waitFor({ state: 'visible', timeout: 15_000 });
  await adminTrialPage.getByTestId('start-game-G2').waitFor({ state: 'visible', timeout: 15_000 });
  await adminTrialPage.getByTestId('start-game-G2').scrollIntoViewIfNeeded();
  await adminTrialPage.getByTestId('start-game-G2').tap();
  await adminTrialPage.getByTestId('game-stage-G2').waitFor({ state: 'visible', timeout: 15_000 });
  await adminTrialPage.getByTestId('game-exit-btn').tap();

  // 3) ADMIN (!childId) on /hoc: 1-tap hoc.speak.record-btn -> 0 fetch before getUserMedia -> /voice-lab/transcribe 200
  await adminTrialPage.goto(`${WEB_BASE}/hoc`, { waitUntil: 'networkidle' });
  await adminTrialPage.getByTestId('hoc.start-today-lesson').waitFor({ state: 'visible', timeout: 15_000 });
  await adminTrialPage.getByTestId('hoc.start-today-lesson').tap();
  await adminTrialPage.getByTestId('hoc.lesson.player').waitFor({ state: 'visible', timeout: 15_000 });
  await advanceHocPlayerToSpeakingTurn(adminTrialPage, { skipGuestBannerPreClick: true });
  const adminHocScorePromise = adminTrialPage.waitForResponse(
    res => res.url().includes('/voice-lab/transcribe') && res.request().method() === 'POST',
    { timeout: 20_000 },
  );
  const adminHocRecBtn = adminTrialPage.getByTestId('hoc.speak.record-btn');
  await adminHocRecBtn.scrollIntoViewIfNeeded();
  await assertZeroFetchBeforeGumOnTap(
    adminTrialPage,
    'I-05A ADMIN (!childId) /hoc 1-tap mic',
    async () => {
      await adminHocRecBtn.tap();
    },
  );
  await adminTrialPage
    .locator('[data-testid="hoc.speak.record-btn"].hoc-recording')
    .waitFor({ state: 'visible', timeout: 8_000 });
  await sleep(950);
  if ((await adminTrialPage.locator('[data-testid="hoc.speak.record-btn"].hoc-recording').count()) > 0) {
    await adminHocRecBtn.tap();
  }
  const adminHocScoreRes = await adminHocScorePromise;
  assert.equal(
    adminHocScoreRes.status(),
    200,
    `I-05A: Expected HTTP 200 from POST /voice-lab/transcribe for ADMIN (!childId) on /hoc, got ${adminHocScoreRes.status()}`,
  );
  await adminTrialPage.getByTestId('hoc.syllable-feedback').waitFor({ state: 'visible', timeout: 12_000 });

  // 4) ADMIN (!childId) on /mua-chu: 1-tap word-rain.start-btn -> 0 fetch before getUserMedia -> /voice-lab/transcribe 200
  await adminTrialPage.goto(`${WEB_BASE}/mua-chu`, { waitUntil: 'networkidle' });
  const adminWrStartBtn = adminTrialPage.getByTestId('word-rain.start-btn');
  await adminWrStartBtn.waitFor({ state: 'visible', timeout: 15_000 });
  await adminWrStartBtn.scrollIntoViewIfNeeded();
  await assertZeroFetchBeforeGumOnTap(
    adminTrialPage,
    'I-05A ADMIN (!childId) /mua-chu 1-tap start mic',
    async () => {
      await adminWrStartBtn.tap();
    },
  );
  const adminWrCardsDeadline = Date.now() + 5_000;
  while (Date.now() < adminWrCardsDeadline) {
    const hasCard = await adminTrialPage.evaluate(() => {
      const st = window.__SPEAKUP_TEST_WORD_RAIN__?.getState?.();
      return Boolean(st && st.phase === 'Falling' && st.cards.length > 0);
    });
    if (hasCard) break;
    await sleep(80);
  }
  const adminWrScorePromise = adminTrialPage.waitForResponse(
    res => res.url().includes('/voice-lab/transcribe') && res.request().method() === 'POST',
    { timeout: 15_000 },
  );
  await adminTrialPage.evaluate(async (b64: string) => {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    await window.__SPEAKUP_TEST_WORD_RAIN__?.injectWavBlob?.(new Blob([bytes], { type: 'audio/mp4' }));
  }, fmp4Base64);
  const adminWrScoreRes = await adminWrScorePromise;
  assert.equal(
    adminWrScoreRes.status(),
    200,
    `I-05A: Expected HTTP 200 from POST /voice-lab/transcribe for ADMIN (!childId) on /mua-chu, got ${adminWrScoreRes.status()}`,
  );

  // 5) ADMIN (!childId) on /non-la-jump: 1-tap nonla-runner.start-btn -> 0 fetch before getUserMedia
  await adminTrialPage.goto(`${WEB_BASE}/non-la-jump`, { waitUntil: 'networkidle' });
  const adminNlrStartBtn = adminTrialPage.getByTestId('nonla-runner.start-btn');
  await adminNlrStartBtn.waitFor({ state: 'visible', timeout: 15_000 });
  await adminNlrStartBtn.scrollIntoViewIfNeeded();
  await assertZeroFetchBeforeGumOnTap(
    adminTrialPage,
    'I-05A ADMIN (!childId) /non-la-jump 1-tap start mic',
    async () => {
      await adminNlrStartBtn.tap();
    },
  );
  currentAdminStorageState = await adminTrialCtx.storageState();
  await adminTrialCtx.close();

  // I-05A.2: iOS In-App WebView (Zalo / Messenger UA string) detection & Safari guidance banner
  const zaloIosUa =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Zalo/24.06.01';
  const zaloCtx = await createCleanContext(browser, {
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 3,
    locale: 'vi-VN',
    userAgent: zaloIosUa,
  });
  const zaloPage = await zaloCtx.newPage();
  attachErrorCollectors(zaloPage, 'iphone-zalo-webview', collectors);
  await zaloPage.goto(`${WEB_BASE}/`, { waitUntil: 'networkidle' });
  await zaloPage.getByTestId('ios.inapp.mic-banner').waitFor({ state: 'visible', timeout: 10_000 });
  await zaloPage.getByTestId('ios.inapp.test-mic-btn').waitFor({ state: 'visible', timeout: 10_000 });
  const zaloBodyText = await zaloPage.getByTestId('ios.inapp.mic-banner').innerText();
  assert.ok(
    /Safari/i.test(zaloBodyText),
    'I-05A: Expected Zalo iOS In-App WebView UA string to display clear "Mở bằng Safari" guidance on /',
  );
  await zaloCtx.close();

  // I-05A.3: Parent with consentActive === false on / shows actionable 1-tap child.practice.enable-consent-btn, then restore consentActive === true
  await db.childProfile.update({
    where: { id: northChildId },
    data: { consentActive: false },
  });
  try {
    const revokedHomeCtx = await createCleanContext(browser, {
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 3,
      locale: 'vi-VN',
      userAgent: IPHONE_15_SAFARI_UA,
      storageState: currentGuardianStorageState,
    });
    const revokedHomePage = await revokedHomeCtx.newPage();
    attachErrorCollectors(revokedHomePage, 'iphone-consent-revoked-home', collectors);
    await withExpectedAuthFailure(collectors, async () => {
      await revokedHomePage.goto(`${WEB_BASE}/`, { waitUntil: 'networkidle' });
      const headerChildSel = revokedHomePage.locator('select.header-child-pill').first();
      if ((await headerChildSel.count()) > 0) {
        await headerChildSel.selectOption(northChildId);
        await sleep(300);
      }
    });
    await revokedHomePage
      .getByTestId('child.practice.enable-consent-btn')
      .waitFor({ state: 'visible', timeout: 10_000 });
    currentGuardianStorageState = await revokedHomeCtx.storageState();
    await revokedHomeCtx.close();
  } finally {
    await db.childProfile.update({
      where: { id: northChildId },
      data: { consentActive: true },
    });
  }

  // I-05B: Real Playwright WebKit Retina 3x (webkit.launch(), 390x844, deviceScaleFactor: 3, isMobile: true, hasTouch: true)
  const webkitBrowser = await webkit.launch({ headless: true });
  try {
    const wkRetinaGuestCtx = await webkitBrowser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      locale: 'vi-VN',
      userAgent: IPHONE_15_SAFARI_UA,
    });
    await wkRetinaGuestCtx.addInitScript('window.__name = function(fn) { return fn; };');
    const wkGuestPage = await wkRetinaGuestCtx.newPage();
    attachErrorCollectors(wkGuestPage, 'webkit-retina3x-guest', collectors);

    const observedFontUrls: string[] = [];
    wkGuestPage.on('response', res => {
      const u = res.url();
      const ct = res.headers()['content-type'] ?? '';
      if (/\.(?:woff2?|ttf|otf)(?:\?|$)/i.test(u) || ct.includes('font')) {
        observedFontUrls.push(`${res.status()}:${u}`);
      }
    });

    const belowFoldCtas: string[] = [];

    // Helper inside real WebKit 390x844 @ 3x to verify header opacity/height, 0 link underlines, and above-the-fold CTA
    const auditWebkitIphoneSurface = async (
      targetPage: Page,
      routeLabel: string,
      primaryCtaSelector: string,
    ): Promise<void> => {
      await targetPage.evaluate(() => window.scrollTo(0, 0));
      await targetPage.evaluate(() => document.fonts.ready);

      const surfaceMetrics = await targetPage.evaluate(() => {
        const headerEl = document.querySelector('.app-shell-top') as HTMLElement | null;
        let headerHeight = 0;
        let headerOpaque = true;
        let headerBackdropNone = true;
        if (headerEl) {
          const rect = headerEl.getBoundingClientRect();
          headerHeight = Math.round(rect.height * 10) / 10;
          const st = window.getComputedStyle(headerEl);
          const bf = (
            st.backdropFilter ||
            (st as unknown as { webkitBackdropFilter?: string }).webkitBackdropFilter ||
            'none'
          ).trim();
          headerBackdropNone = bf === 'none' || bf === '';
          const bg = st.backgroundColor || '';
          const rgbaMatch = bg.match(/rgba\([^,]+,[^,]+,[^,]+,\s*([0-9.]+)\)/i);
          if (rgbaMatch) {
            headerOpaque = Number(rgbaMatch[1]) >= 0.99;
          } else if (bg === 'transparent') {
            headerOpaque = false;
          }
        }

        const pillLinks = Array.from(
          document.querySelectorAll(
            'a.child-dock-pill, a.child-daily-routine-btn, a.secondary, a.chip-btn, a.pop-btn, a.guest-voice-shuffle-btn, a.nlr-mini-btn, a.wr-btn',
          ),
        ) as HTMLElement[];
        const underlinedLinks: string[] = [];
        for (const a of pillLinks) {
          const st = window.getComputedStyle(a);
          if (st.display === 'none' || st.visibility === 'hidden') continue;
          const td = `${st.textDecorationLine} ${st.textDecoration}`;
          if (td.includes('underline')) {
            underlinedLinks.push(`${a.className}:${(a.textContent ?? '').trim().slice(0, 24)}`);
          }
        }

        const innerW = window.innerWidth;
        const scrollW = document.documentElement.scrollWidth;
        return {
          headerHeight,
          headerOpaque,
          headerBackdropNone,
          underlinedLinks,
          overflowPx: Math.max(0, scrollW - innerW),
          bodyFontFamily: window.getComputedStyle(document.body).fontFamily,
        };
      });

      assert.equal(
        surfaceMetrics.overflowPx,
        0,
        `I-05B WebKit 3x (${routeLabel}): Expected 0px horizontal overflow, got ${surfaceMetrics.overflowPx}px`,
      );
      if (surfaceMetrics.headerHeight > 0) {
        assert.ok(
          surfaceMetrics.headerHeight <= 72,
          `I-05B WebKit 3x (${routeLabel}): Expected single-row mobile header height <= 72px, got ${surfaceMetrics.headerHeight}px`,
        );
        assert.equal(
          surfaceMetrics.headerOpaque && surfaceMetrics.headerBackdropNone,
          true,
          `I-05B WebKit 3x (${routeLabel}): Expected opaque mobile header with backdrop-filter:none (opaque=${surfaceMetrics.headerOpaque}, backdropNone=${surfaceMetrics.headerBackdropNone})`,
        );
      }
      assert.deepEqual(
        surfaceMetrics.underlinedLinks,
        [],
        `I-05B WebKit 3x (${routeLabel}): Found unwanted text-decoration:underline on pill/button Link(s): ${surfaceMetrics.underlinedLinks.join(', ')}`,
      );

      const ctaLoc = targetPage.locator(primaryCtaSelector).first();
      await ctaLoc.waitFor({ state: 'visible', timeout: 15_000 });
      const ctaBox = await ctaLoc.boundingBox();
      if (!ctaBox || ctaBox.y < 0 || ctaBox.y + ctaBox.height > 844) {
        belowFoldCtas.push(
          `${routeLabel} (${primaryCtaSelector}): y=${Math.round(ctaBox?.y ?? -1)}, bottom=${Math.round((ctaBox?.y ?? 0) + (ctaBox?.height ?? 0))} > 844`,
        );
      }
    };

    // 1) WebKit Retina 3x Guest /: typography (.woff2 static weights, 0 variable nunito.ttf hairline) + above-the-fold CTA
    await wkGuestPage.goto(`${WEB_BASE}/`, { waitUntil: 'networkidle' });
    await auditWebkitIphoneSurface(
      wkGuestPage,
      'guest:/',
      '[data-testid="home.guest.try-mic-btn"], [data-testid="home.guest.record-btn"], [data-testid="home.quick-try.mic-btn"], [data-testid="home.voice-deck.try-ln-mic"]',
    );

    const fontAudit = await wkGuestPage.evaluate(async () => {
      await document.fonts.ready;
      const faces = Array.from(document.fonts).map(f => ({
        family: f.family,
        weight: f.weight,
        status: f.status,
      }));
      const variableHairlineFaces = faces.filter(f => /\b200\s+1000\b/.test(f.weight));

      // Render composite Vietnamese diacritics at weight 400 vs 800 on 3x canvas in real WebKit CoreText
      const sampleVi = 'Tiếng Việt Bắc Bộ: ấ ẫ ệ ử ợ đ ơ ư';
      const bodyFamily = window.getComputedStyle(document.body).fontFamily;
      const measureInk = (weight: number) => {
        const c = document.createElement('canvas');
        c.width = 960;
        c.height = 120;
        const g = c.getContext('2d');
        if (!g) return { width: 0, ink: 0 };
        g.fillStyle = '#ffffff';
        g.fillRect(0, 0, c.width, c.height);
        g.fillStyle = '#000000';
        g.font = `${weight} 42px ${bodyFamily}`;
        const m = g.measureText(sampleVi);
        g.fillText(sampleVi, 16, 76);
        const data = g.getImageData(0, 0, c.width, c.height).data;
        let ink = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i]! < 200) ink += 1;
        }
        return { width: m.width, ink };
      };
      const w400 = measureInk(400);
      const w800 = measureInk(800);
      const h1El = document.querySelector('h1');
      const h1Weight = h1El ? Number.parseInt(window.getComputedStyle(h1El).fontWeight, 10) || 0 : 0;
      return { faces, variableHairlineFaces, w400, w800, h1Weight };
    });

    assert.equal(
      observedFontUrls.some(u => /nunito.*\.ttf/i.test(u)),
      false,
      `I-02 WebKit 3x: Legacy variable nunito.ttf must not be served (${observedFontUrls.join(', ')})`,
    );
    assert.equal(
      observedFontUrls.some(u => /^200:.*\.woff2(?:\?|$)/i.test(u)),
      true,
      `I-02 WebKit 3x: Expected HTTP 200 static .woff2 font asset(s) from self, observed: ${observedFontUrls.join(', ')}`,
    );
    assert.deepEqual(
      fontAudit.variableHairlineFaces,
      [],
      `I-02 WebKit 3x: Expected 0 variable '200 1000' FontFace registrations, found ${JSON.stringify(fontAudit.variableHairlineFaces)}`,
    );
    assert.ok(
      fontAudit.w800.ink > fontAudit.w400.ink * 1.08,
      `I-02 WebKit 3x: Expected bold (800) Vietnamese diacritic glyphs to render heavier ink than regular (400) in WebKit CoreText (w400=${JSON.stringify(fontAudit.w400)}, w800=${JSON.stringify(fontAudit.w800)})`,
    );

    // 2) WebKit Retina 3x Guest /hoc (map CTA + U33-P1-01 profile tabs non-overlap + lesson speaking record CTA above the fold)
    await wkGuestPage.goto(`${WEB_BASE}/hoc`, { waitUntil: 'networkidle' });
    await auditWebkitIphoneSurface(wkGuestPage, 'guest:/hoc', '[data-testid="hoc.start-today-lesson"]');
    const hocNorthTabBox = await wkGuestPage.getByTestId('hoc.profile.north').boundingBox();
    const hocEthnicTabBox = await wkGuestPage.getByTestId('hoc.profile.ethnic').boundingBox();
    assert.ok(
      hocNorthTabBox &&
        hocEthnicTabBox &&
        (hocNorthTabBox.x + hocNorthTabBox.width <= hocEthnicTabBox.x + 1 ||
          hocNorthTabBox.y + hocNorthTabBox.height <= hocEthnicTabBox.y + 1),
      `U33-P1-01 WebKit 3x: Expected hoc.profile.north (${JSON.stringify(hocNorthTabBox)}) and hoc.profile.ethnic (${JSON.stringify(hocEthnicTabBox)}) not to overlap on Guest /hoc`,
    );
    await wkGuestPage.getByTestId('hoc.start-today-lesson').tap();
    await wkGuestPage.getByTestId('hoc.lesson.player').waitFor({ state: 'visible', timeout: 15_000 });
    await advanceHocPlayerToSpeakingTurn(wkGuestPage, { skipGuestBannerPreClick: true });
    await auditWebkitIphoneSurface(
      wkGuestPage,
      'guest:/hoc:speak-turn',
      '[data-testid="hoc.speak.record-btn"]',
    );

    // 3) WebKit Retina 3x Guest /mua-chu, /non-la-jump, /voice-lab (above-the-fold CTA + hidden floating back-to-top)
    await wkGuestPage.goto(`${WEB_BASE}/mua-chu`, { waitUntil: 'networkidle' });
    await auditWebkitIphoneSurface(wkGuestPage, 'guest:/mua-chu', '[data-testid="word-rain.start-btn"]');

    await wkGuestPage.goto(`${WEB_BASE}/non-la-jump`, { waitUntil: 'networkidle' });
    await auditWebkitIphoneSurface(
      wkGuestPage,
      'guest:/non-la-jump',
      '[data-testid="nonla-runner.start-btn"]',
    );

    await wkGuestPage.goto(`${WEB_BASE}/voice-lab`, { waitUntil: 'networkidle' });
    await auditWebkitIphoneSurface(wkGuestPage, 'guest:/voice-lab', '[data-testid="voice-lab.record-btn"]');
    await wkGuestPage.evaluate(() => window.scrollTo(0, 520));
    await sleep(200);
    const floatingBackToTopVisibleOnVoiceLab = await wkGuestPage.evaluate(() => {
      const candidates = Array.from(
        document.querySelectorAll(
          '[data-testid*="back-to-top"], [data-testid*="scroll-top"], .back-to-top-btn, .scroll-top-btn, button[aria-label*="Đầu trang"], button[title*="Đầu trang"]',
        ),
      ) as HTMLElement[];
      return candidates.some(el => {
        const st = window.getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return st.display !== 'none' && st.visibility !== 'hidden' && Number(st.opacity) > 0 && r.width > 0 && r.height > 0;
      });
    });
    assert.equal(
      floatingBackToTopVisibleOnVoiceLab,
      false,
      'I-03.4 WebKit 3x: Floating "Đầu trang" button must be hidden on interactive /voice-lab route',
    );
    await wkRetinaGuestCtx.close();

    // 4) WebKit Retina 3x Authenticated Parent: / above-the-fold child.practice.record-btn + 2x2 stepper, and /phu-huynh 360x740 200% zoom 0px overflow
    const wkRetinaParentCtx = await webkitBrowser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      locale: 'vi-VN',
      userAgent: IPHONE_15_SAFARI_UA,
      storageState: currentGuardianStorageState,
    });
    await wkRetinaParentCtx.addInitScript('window.__name = function(fn) { return fn; };');
    const wkParentRetinaPage = await wkRetinaParentCtx.newPage();
    attachErrorCollectors(wkParentRetinaPage, 'webkit-retina3x-parent', collectors);

    await wkParentRetinaPage.goto(`${WEB_BASE}/`, { waitUntil: 'networkidle' });
    await grant78ChildAssentIfVisible(wkParentRetinaPage);
    await auditWebkitIphoneSurface(
      wkParentRetinaPage,
      'auth-parent:/',
      '[data-testid="child.practice.record-btn"]',
    );
    await wkParentRetinaPage
      .getByTestId('child.practice.assist-drawer')
      .waitFor({ state: 'attached', timeout: 10_000 });
    await auditMobileTurnStepper2x2(wkParentRetinaPage, 'webkit-retina3x:auth-parent:390x844');

    await wkParentRetinaPage.setViewportSize({ width: 360, height: 740 });
    await wkParentRetinaPage.goto(`${WEB_BASE}/phu-huynh`, { waitUntil: 'networkidle' });
    zoom200Audits.push(
      await auditPageTextZoom200(
        wkParentRetinaPage,
        '/phu-huynh',
        'webkit-retina3x:auth-parent:mobile-360x740',
      ),
    );
    await wkRetinaParentCtx.close();

    assert.deepEqual(
      belowFoldCtas,
      [],
      `I-03/I-05B WebKit 3x (390x844): Primary Mic/Start CTA(s) exceeded first-screen fold (y + height <= 844):\n${belowFoldCtas.join('\n')}`,
    );
  } finally {
    await webkitBrowser.close();
  }

  console.log(
    '[e2e:flow7] PASS — Verified I-05 0-fetch-before-getUserMedia on 1st tap (Guest, ADMIN !childId, Parent 4-6 & 7-8), Zalo iOS WebView Safari banner, and real Playwright WebKit Retina 3x (.woff2 Be Vietnam Pro / Nunito Vietnamese glyphs, opaque 1-row header, 0 link underlines, above-the-fold Mic CTAs <= 844px, /phu-huynh 360x740 200% zoom 0px overflow).',
  );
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

  WEB_BASE = await resolveWebBase();
  const webUrlObj = new URL(WEB_BASE);
  const webPort = webUrlObj.port || (webUrlObj.protocol === 'https:' ? '443' : '3100');

  const smtpCatcher = new EphemeralSmtpCatcher();
  let ownedPortable: ChildProcess | null = null;
  let ownedSpeech: ChildProcess | null = null;
  let ownedApi: ChildProcess | null = null;
  let ownedWeb: ChildProcess | null = null;
  let db: PrismaClient | null = null;

  const createdUserIds: string[] = [];
  const createdChildIds: string[] = [];
  const createdExerciseIds: string[] = [];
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

    // 6. Attach to running Next.js server (:3100 / WEB_BASE) or build & start standalone server
    //    Never run `next build` over a live running Next.js server (.next collision guard).
    const webAlreadyUp = await isHttpOk(WEB_BASE);
    if (webAlreadyUp) {
      console.log(`[e2e:stack] Attaching to running Next.js server at ${WEB_BASE} (skipping next build)...`);
    } else {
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
      console.log(`[e2e:stack] Starting Next.js production server (:${webPort})...`);
      ownedWeb = spawn(process.execPath, [NEXT_CLI, 'start', '-p', webPort], {
        cwd: resolve(REPO_ROOT, 'apps', 'web'),
        env: childEnv,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      ownedWeb.stdout?.resume();
      ownedWeb.stderr?.resume();
      await waitForHttpOk(`Next.js Web (:${webPort})`, WEB_BASE, 45_000);
    }

    // =========================================================================
    // Launch Real Chromium via playwright-core with Fake Mic WAV (la.wav)
    // =========================================================================
    const laWavSourcePath = resolve(REPO_ROOT, 'apps', 'web', 'public', 'audio', 'curated-vi', 'la.wav');
    const fakeMicWavPath = join(tmpdir(), 'speakup-e2e-fake-mic-la.wav');
    await copyFile(laWavSourcePath, fakeMicWavPath);

    const chromeExecutable =
      process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
    const browser = await chromium.launch({
      executablePath: chromeExecutable,
      headless: true,
      args: [
        '--disable-background-timer-throttling',
        '--disable-backgrounding-occluded-windows',
        '--disable-renderer-backgrounding',
        '--use-fake-ui-for-media-stream',
        `--use-fake-device-for-media-stream=${fakeMicWavPath}`,
      ],
    });

    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    const http404Errors: string[] = [];
    const http5xxErrors: string[] = [];
    const collectors: ErrorCollectorBundle = {
      consoleErrors,
      pageErrors,
      http404Errors,
      http5xxErrors,
      allowExpectedAuthFailure: false,
    };
    const a11yAudits: RouteAuditMetrics[] = [];
    const zoom200Audits: Zoom200AuditMetrics[] = [];
    const keyboardTabAudits: KeyboardTabAuditMetrics[] = [];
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
        const metric = await measureRouteLcp(lcpContext, route, collectors);
        lcpMeasurements.push(metric);
        console.log(
          `  -> ${metric.route}: LCP = ${metric.lcpMs} ms (TTFB = ${metric.ttfbMs} ms, tag = ${metric.elementTag ?? 'text'})`,
        );
      }
      await lcpContext.close();

      // =======================================================================
      // Audit 0B: All 13 Routes on Desktop (1440x900), Mobile (390x844 & 360x740)
      //           0 console.error, 0 pageerror, 0 404/5xx, lang="vi", 0 overflow, 0 unlabeled inputs/buttons
      // =======================================================================
      const allRoutes = [
        '/',
        '/about',
        '/hoc',
        '/library',
        '/mua-chu',
        '/non-la-jump',
        '/phu-huynh',
        '/quan-tri/thu-mau',
        '/voice-lab',
        '/workspace',
        '/workspace/admin',
        '/workspace/guardian',
        '/workspace/specialist',
      ] as const;

      const allViewports = [
        { label: 'desktop-1440x900', width: 1440, height: 900 },
        { label: 'mobile-390x844', width: 390, height: 844 },
        { label: 'mobile-360x740', width: 360, height: 740 },
      ] as const;

      console.log('[e2e:a11y] Auditing 13 routes across Desktop (1440x900) and Mobile (390x844, 360x740) as Guest...');
      for (const vp of allViewports) {
        const auditCtx = await createCleanContext(browser, {
          viewport: { width: vp.width, height: vp.height },
          locale: 'vi-VN',
          deviceScaleFactor: 1,
          reducedMotion: 'reduce',
        });
        const auditPage = await auditCtx.newPage();
        attachErrorCollectors(auditPage, `audit:${vp.label}`, collectors);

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
          assert.deepEqual(
            report.sub48TapTargets,
            [],
            `E2-09: Sub-48px interactive tap target(s) on ${route} (${vp.label}): ${report.sub48TapTargets.join(', ')}`,
          );

          if (vp.label === 'desktop-1440x900') {
            zoom200Audits.push(
              await auditPageTextZoom200(auditPage, route, `guest:${vp.label}`),
            );
            keyboardTabAudits.push(
              await auditKeyboardTabFocusVisible(auditPage, route, `guest:${vp.label}`),
            );
          } else if (vp.label === 'mobile-360x740' && route === '/about') {
            zoom200Audits.push(
              await auditAboutMobileZoom200NoOverflow(auditPage, `guest:${vp.label}`),
            );
          } else if (vp.label === 'mobile-360x740' && route === '/phu-huynh') {
            zoom200Audits.push(
              await auditPageTextZoom200(auditPage, route, `guest:${vp.label}`),
            );
          }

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

          // Mobile 390x844 & 360x740 Regression Gate: /mua-chu Start CTA must not be clipped by .wr-stage-frame
          if ((vp.label === 'mobile-390x844' || vp.label === 'mobile-360x740') && route === '/mua-chu') {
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
            assert.ok(clipCheck, `word-rain.start-btn & .wr-stage-frame must exist on ${vp.label}`);
            assert.ok(
              clipCheck.btnHeight >= 48,
              `Expected word-rain.start-btn height >= 48px on ${vp.label}, got ${clipCheck.btnHeight}`,
            );
            assert.equal(
              clipCheck.insideFrame,
              true,
              `word-rain.start-btn clipped by .wr-stage-frame on ${vp.label}: ${JSON.stringify(clipCheck)}`,
            );
            assert.equal(
              clipCheck.insideViewport,
              true,
              `word-rain.start-btn not visible in ${vp.label} viewport after scrollIntoView: ${JSON.stringify(clipCheck)}`,
            );
          }

          await assertChildAndGuardianC4Guardrails(auditPage, route, `guest:${vp.label}`);
        }
        await auditCtx.close();
      }

      // E2-09: Also verify 200% browser page-zoom reflow viewport (720x900 = 1440x900 at 200% zoom) across key routes
      {
        const zoomReflowCtx = await createCleanContext(browser, {
          viewport: { width: 720, height: 900 },
          locale: 'vi-VN',
          deviceScaleFactor: 2,
          reducedMotion: 'reduce',
        });
        const zoomReflowPage = await zoomReflowCtx.newPage();
        attachErrorCollectors(zoomReflowPage, 'audit:zoom-reflow-720x900', collectors);
        for (const route of ['/', '/about', '/hoc', '/library', '/phu-huynh', '/workspace'] as const) {
          const resp = await zoomReflowPage.goto(`${WEB_BASE}${route}`, { waitUntil: 'networkidle' });
          const status = resp?.status() ?? 0;
          assert.equal(status, 200, `Expected HTTP 200 on ${route} (zoom-reflow-720x900)`);
          const reflowReport = await auditPageDomA11yAndOverflow(
            zoomReflowPage,
            route,
            'zoom-reflow-720x900',
            status,
          );
          a11yAudits.push(reflowReport);
          assert.equal(
            reflowReport.horizontalOverflowPx,
            0,
            `E2-09: Horizontal overflow at 720x900 (200% zoom reflow) on ${route}: ${reflowReport.scrollWidth} > ${reflowReport.innerWidth}`,
          );
          assert.deepEqual(
            reflowReport.sub48TapTargets,
            [],
            `E2-09: Sub-48px tap targets at 720x900 on ${route}: ${reflowReport.sub48TapTargets.join(', ')}`,
          );
        }
        await zoomReflowCtx.close();
      }

      // =======================================================================
      // FLOW 1: Parent OTP Registration via /workspace UI -> Create 2 Child Profiles,
      //         F5 HttpOnly Session Restore, Logout -> AdultAuthPanel Re-Login,
      //         Home Child Fake-Mic ParentGate Guard (U-01/U-06), & Auth 13x3 Audit (U-02..U-04)
      // =======================================================================
      console.log('[e2e:flow1] Registering brand-new parent via /workspace + SMTP OTP and creating 2 child profiles...');
      const guardianCtx = await createCleanContext(browser, {
        viewport: { width: 1440, height: 900 },
        locale: 'vi-VN',
        deviceScaleFactor: 2,
      });
      const page = await guardianCtx.newPage();
      attachErrorCollectors(page, 'guardian-flows', collectors);

      let capturedAuthToken = '';
      page.on('request', req => {
        const auth = req.headers()['authorization'] ?? '';
        if (req.url().includes('/v1/') && auth.startsWith('Bearer ')) {
          capturedAuthToken = auth.slice('Bearer '.length).trim();
        }
      });
      page.on('response', async res => {
        if (
          (res.url().includes('/v1/auth/otp/register/verify') ||
            res.url().includes('/v1/auth/otp/login') ||
            res.url().includes('/v1/auth/refresh')) &&
          res.request().method() === 'POST' &&
          res.status() === 200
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

      // Verify clean Vietnamese error message on wrong 6-digit OTP (E2-03)
      const wrongParentOtp = parentOtp === '000000' ? '111111' : '000000';
      await withExpectedAuthFailure(collectors, async () => {
        await page.getByTestId('auth.otp.box.0').fill(wrongParentOtp);
        const wsErr = page.getByTestId('workspace.error');
        await wsErr.waitFor({ state: 'visible', timeout: 10_000 });
        const wsErrText = (await wsErr.innerText()).trim();
        assert.ok(
          /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(wsErrText) &&
            !wsErrText.includes('OTP_INVALID') &&
            !wsErrText.includes('{'),
          `Expected clean Vietnamese invalid-OTP notice on /workspace, got: ${wsErrText}`,
        );
      });

      await page.getByTestId('auth.otp.box.0').fill('');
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

      const initialCreateDrawer = page.locator('details.ph-create-drawer');
      if (!(await initialCreateDrawer.evaluate(el => (el as HTMLDetailsElement).open))) {
        await initialCreateDrawer.locator('summary').click();
      }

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
      if (!(await initialCreateDrawer.evaluate(el => (el as HTMLDetailsElement).open))) {
        await initialCreateDrawer.locator('summary').click();
      }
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

      // U-07: Verify F5 (page.reload) restores session via HttpOnly cookie on /phu-huynh & /workspace with 0 Web Storage keys
      // Note: /phu-huynh renders its own .ph-topbar (phu-huynh.print-btn + phu-huynh.profile-card), not AppHeader.
      await page.reload({ waitUntil: 'networkidle' });
      await page.getByTestId('phu-huynh.profile-card').waitFor({ state: 'visible', timeout: 15_000 });
      await page.getByTestId('phu-huynh.print-btn').waitFor({ state: 'visible', timeout: 15_000 });
      await page
        .locator('[data-testid="phu-huynh.child-select"] option', { hasText: 'Bé Minh Bắc' })
        .waitFor({ state: 'attached', timeout: 15_000 });
      await page
        .locator('[data-testid="phu-huynh.child-select"] option', { hasText: 'Bé Bản Cao' })
        .waitFor({ state: 'attached', timeout: 15_000 });
      assert.deepEqual(
        await page.evaluate(() => ({
          local: Object.keys(localStorage),
          session: Object.keys(sessionStorage),
        })),
        { local: [], session: [] },
        'Expected 0 Web Storage keys after F5 session restore on /phu-huynh',
      );

      await page.goto(`${WEB_BASE}/workspace`, { waitUntil: 'networkidle' });
      await page.getByTestId('workspace.shell').waitFor({ state: 'visible', timeout: 15_000 });
      await page.reload({ waitUntil: 'networkidle' });
      await page.getByTestId('workspace.shell').waitFor({ state: 'visible', timeout: 15_000 });
      await page.getByTestId('app.header.role-badge').waitFor({ state: 'visible', timeout: 15_000 });
      assert.deepEqual(
        await page.evaluate(() => ({
          local: Object.keys(localStorage),
          session: Object.keys(sessionStorage),
        })),
        { local: [], session: [] },
        'Expected 0 Web Storage keys after F5 session restore on /workspace',
      );

      // E2-03: Parent Logout on /workspace redirects to / (home.auth) & revokes HttpOnly cookie so F5 stays Guest
      await page.getByTestId('app.header.logout-btn').click();
      const homeAuth = page.getByTestId('home.auth');
      await homeAuth.waitFor({ state: 'visible', timeout: 15_000 });
      await page.reload({ waitUntil: 'networkidle' });
      await homeAuth.waitFor({ state: 'visible', timeout: 15_000 });
      assert.equal(
        await page.getByTestId('child.practice.card').count(),
        0,
        'Expected Guest state to persist after Logout + F5 reload on /',
      );

      await homeAuth.getByTestId('home.auth.tab.login').click();
      await homeAuth.locator('input[name="email"]').fill(parentEmail);
      await homeAuth.locator('input[name="password"]').fill('SaiMatKhau!000');
      await withExpectedAuthFailure(collectors, async () => {
        await homeAuth.getByTestId('home.auth.submit').click();
        const homeErr = homeAuth.getByTestId('home.auth.error');
        await homeErr.waitFor({ state: 'visible', timeout: 10_000 });
        const homeErrText = (await homeErr.innerText()).trim();
        assert.ok(
          /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(homeErrText) &&
            !homeErrText.includes('UNAUTHENTICATED') &&
            !homeErrText.includes('{'),
          `Expected clean Vietnamese wrong-password notice in AdultAuthPanel, got: ${homeErrText}`,
        );
      });

      const beforeReloginMs = Date.now();
      await homeAuth.locator('input[name="email"]').fill(`  ${parentEmail}  `);
      await homeAuth.locator('input[name="password"]').fill(parentPassword);
      await homeAuth.getByTestId('home.auth.submit').click();
      // Handle either direct AUTHENTICATED or MFA OTP challenge cleanly
      const reloginOutcome = await Promise.race([
        page
          .getByTestId('child.practice.card')
          .waitFor({ state: 'visible', timeout: 15_000 })
          .then(() => 'AUTHENTICATED' as const),
        page
          .getByTestId('auth.otp.container')
          .waitFor({ state: 'visible', timeout: 15_000 })
          .then(() => 'OTP_REQUIRED' as const),
      ]);
      if (reloginOutcome === 'OTP_REQUIRED') {
        const reloginOtp = await smtpCatcher.waitForOtp(parentEmail, beforeReloginMs);
        await page.getByTestId('auth.otp.box.0').fill('');
        await page.getByTestId('auth.otp.box.0').fill(reloginOtp);
        await page.getByTestId('child.practice.card').waitFor({ state: 'visible', timeout: 15_000 });
      }
      // In compactChildHeader mode on /, role/email badge is hidden by design; home.parent-gate.open is shown instead
      await page.getByTestId('home.parent-gate.open').waitFor({ state: 'visible', timeout: 15_000 });
      assert.deepEqual(
        await page.evaluate(() => ({
          local: Object.keys(localStorage),
          session: Object.keys(sessionStorage),
        })),
        { local: [], session: [] },
        'Expected 0 Web Storage keys after AdultAuthPanel re-login',
      );

      // U-01 & U-06 Regression Gate on / (guardianPanelUnlocked === false):
      // child.practice.record-btn must become enabled without stalling, record via fake mic,
      // and NEVER expose raw numeric score or transcript without ParentGate unlock!
      const homeRecordBtn = page.locator('[data-testid="child.practice.record-btn"]:not([disabled])');
      await homeRecordBtn.waitFor({ state: 'visible', timeout: 12_000 });
      const homeRecordBox = await homeRecordBtn.boundingBox();
      assert.ok(
        homeRecordBox && homeRecordBox.height >= 55.5,
        `E2-09: Expected child.practice.record-btn primary CTA height >= 56px, got ${homeRecordBox?.height}`,
      );
      tapTargetHeights['child.practice.record-btn'] = Math.round(homeRecordBox.height);
      await homeRecordBtn.click();
      await page
        .locator('[data-testid="child.practice.record-btn"][aria-pressed="true"]')
        .waitFor({ state: 'visible', timeout: 5_000 });
      await sleep(900);
      await page.getByTestId('child.practice.record-btn').click();
      await page.getByTestId('child.practice.evidence').waitFor({ state: 'visible', timeout: 20_000 });

      assert.equal(
        await page.getByTestId('child.practice.toggle-ai-grade').count(),
        0,
        'U-01: Adult score toggle must NOT render on child home when guardianPanelUnlocked === false',
      );
      assert.equal(
        await page.getByTestId('child.practice.ai-score-value').count(),
        0,
        'U-01: Raw numeric score must NOT render on child home when guardianPanelUnlocked === false',
      );
      assert.equal(
        await page.getByTestId('child.practice.adult-transcript').count(),
        0,
        'U-01: Raw speech transcript must NOT render on child home when guardianPanelUnlocked === false',
      );
      await page.locator('details[data-testid="child.practice.evidence"] > summary').click();
      await page.getByTestId('child.practice.evidence-gate').waitFor({ state: 'visible', timeout: 5_000 });
      assert.equal(await page.getByTestId('child.practice.ai-score-value').count(), 0);
      assert.equal(await page.getByTestId('child.practice.adult-transcript').count(), 0);
      const homeChildCardText = await page.getByTestId('child.practice.card').innerText();
      assert.equal(homeChildCardText.includes('%'), false, 'Child practice card on / must contain 0 "%"');
      assert.equal(
        /\b\d+\s*\/\s*10\s*điểm\b/i.test(homeChildCardText),
        false,
        `U-01: Child practice card on / leaked raw /10 score: ${homeChildCardText}`,
      );
      await assertChildAndGuardianC4Guardrails(page, '/child-home', 'home:child-practice');

      // E2-05 & U-02..U-04: Audit all 13 routes across 1440x900, 390x844, 360x740 as authenticated PARENT
      console.log('[e2e:a11y:auth] Auditing 13 routes across 1440x900, 390x844, 360x740 as authenticated PARENT...');
      const authAuditPage = await guardianCtx.newPage();
      attachErrorCollectors(authAuditPage, 'audit-auth-parent', collectors);
      const thuMauForbiddenUrls: string[] = [];
      authAuditPage.on('response', res => {
        if (authAuditPage.url().includes('/quan-tri/thu-mau') && res.status() === 403) {
          thuMauForbiddenUrls.push(`${res.request().method()} ${res.url()}`);
        }
      });

      for (const vp of allViewports) {
        await authAuditPage.setViewportSize({ width: vp.width, height: vp.height });
        for (const route of allRoutes) {
          const resp = await authAuditPage.goto(`${WEB_BASE}${route}`, { waitUntil: 'networkidle' });
          const status = resp?.status() ?? 0;
          assert.equal(
            status,
            200,
            `Expected HTTP 200 on authenticated ${route} (${vp.label}), got ${status}`,
          );
          if (route === '/phu-huynh') {
            await authAuditPage.getByTestId('phu-huynh.goal-ring').waitFor({ state: 'visible', timeout: 15_000 });
            await authAuditPage.getByTestId('phu-huynh.streak-card').waitFor({ state: 'visible', timeout: 15_000 });
          }
          if (route === '/') {
            await authAuditPage.getByTestId('child.practice.record-btn').waitFor({ state: 'visible', timeout: 15_000 });
          }

          const report = await auditPageDomA11yAndOverflow(
            authAuditPage,
            route,
            `auth-parent-${vp.label}`,
            status,
          );
          a11yAudits.push(report);
          assert.equal(report.htmlLang, 'vi', `Expected <html lang="vi"> on authenticated ${route}`);
          assert.equal(
            report.horizontalOverflowPx,
            0,
            `Authenticated horizontal overflow (${report.scrollWidth} > ${report.innerWidth}) on ${route} (${vp.label})`,
          );
          assert.deepEqual(
            report.sub48TapTargets,
            [],
            `E2-09: Authenticated sub-48px interactive tap target(s) on ${route} (${vp.label}): ${report.sub48TapTargets.join(', ')}`,
          );

          if (vp.label === 'desktop-1440x900') {
            zoom200Audits.push(
              await auditPageTextZoom200(authAuditPage, route, `auth-parent:${vp.label}`),
            );
            if (route === '/' || route === '/hoc' || route === '/phu-huynh' || route === '/workspace') {
              keyboardTabAudits.push(
                await auditKeyboardTabFocusVisible(authAuditPage, route, `auth-parent:${vp.label}`),
              );
            }
          } else if (vp.label === 'mobile-360x740' && route === '/about') {
            zoom200Audits.push(
              await auditAboutMobileZoom200NoOverflow(authAuditPage, `auth-parent:${vp.label}`),
            );
          } else if (vp.label === 'mobile-360x740' && route === '/phu-huynh') {
            zoom200Audits.push(
              await auditPageTextZoom200(authAuditPage, route, `auth-parent:${vp.label}`),
            );
          }

          // U-02 & K4-01: Mobile 2x2 .turn-stepper non-overlap + floating dock non-overlap on /
          if (route === '/' && (vp.label === 'mobile-390x844' || vp.label === 'mobile-360x740')) {
            await auditMobileTurnStepper2x2(authAuditPage, `auth-parent:${vp.label}`);
            const recBtn = authAuditPage.getByTestId('child.practice.record-btn');
            await recBtn.scrollIntoViewIfNeeded();
            const dockLoc = authAuditPage.getByTestId('child.experience.dock');
            if ((await dockLoc.count()) > 0 && (await dockLoc.isVisible())) {
              const recBox = await recBtn.boundingBox();
              const dockBox = await dockLoc.boundingBox();
              assert.ok(recBox && dockBox, `Expected bounding boxes for mic & dock on / (${vp.label})`);
              const overlaps =
                recBox.y + recBox.height > dockBox.y + 1 &&
                recBox.y < dockBox.y + dockBox.height - 1 &&
                recBox.x + recBox.width > dockBox.x + 1 &&
                recBox.x < dockBox.x + dockBox.width - 1;
              assert.equal(
                overlaps,
                false,
                `U-02: child.experience.dock (${JSON.stringify(dockBox)}) overlaps child.practice.record-btn (${JSON.stringify(recBox)}) on / (${vp.label})`,
              );
            }
          }

          await assertChildAndGuardianC4Guardrails(authAuditPage, route, `auth-parent:${vp.label}`);
        }
      }
      assert.deepEqual(
        thuMauForbiddenUrls,
        [],
        `U-04: Expected 0 HTTP 403 calls when PARENT opens /quan-tri/thu-mau, got: ${thuMauForbiddenUrls.join(', ')}`,
      );
      await authAuditPage.close();

      console.log(
        `[e2e:flow1] PASS — Registered parent (${parentRow.id}), created NORTH_STANDARD (${northChild.id}) + ETHNIC_MINORITY (${ethnicChild.id}), verified F5 HttpOnly restore, Logout/Re-Login, U-01..U-04 across 13x3 authenticated viewports.`,
      );

      // =======================================================================
      // FLOW 2: Daily Learning Path /hoc -> ETHNIC_MINORITY Listen-Select-First,
      //         SVG Tone & Final-Consonant Guides, Real ONNX Pronunciation Score,
      //         Complete Full 8-Turn Daily Lesson -> goalMet === true & streakDays >= 1
      // =======================================================================
      console.log('[e2e:flow2] Running /hoc ETHNIC_MINORITY daily learning path & completing full lesson...');
      // Navigate via SPA Link: / -> /hoc (preserves in-memory session!)
      await page.getByTestId('app.header.nav-hoc').waitFor({ state: 'visible', timeout: 15_000 });
      await page.getByTestId('app.header.nav-hoc').click();
      await page.getByTestId('hoc.map.root').waitFor({ state: 'visible', timeout: 15_000 });

      // Select ETHNIC_MINORITY child ("Bé Bản Cao")
      await page.getByTestId('hoc.child.select').selectOption(ethnicChild.id);
      await page.getByTestId('hoc.profile.ethnic-badge').waitFor({ state: 'visible', timeout: 15_000 });

      // Measure primary child button tap target on /hoc map (>= 56px child primary CTA)
      const startBtnBox = await page.getByTestId('hoc.start-today-lesson').boundingBox();
      assert.ok(
        startBtnBox && startBtnBox.height >= 55.5,
        `E2-09: hoc.start-today-lesson primary child CTA height must be >= 56px, got ${startBtnBox?.height}`,
      );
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
      assert.ok(
        listenPlayBox && listenPlayBox.height >= 47.5,
        `E2-09: hoc.listen-select.play-btn height must be >= 48px, got ${listenPlayBox?.height}`,
      );
      tapTargetHeights['hoc.listen-select.play-btn'] = Math.round(listenPlayBox.height);

      const turn0HasMinimalAudio = Boolean(
        initialEthnicPath.todayLesson.turns[0]?.exercise.minimalPairAudio,
      );
      // Seed at least 1 missed turn via gentle foil selection on Turn 1 before selecting target
      await page.getByTestId('hoc.listen-select.option-foil').click();
      await page.getByTestId('hoc.listen-select.gentle-hint').waitFor({ state: 'visible', timeout: 5_000 });
      await page.getByTestId('hoc.listen-select.option-target').click();
      await page.getByTestId('hoc.lesson.next-turn-btn').waitFor({ state: 'visible' });
      // v2.3.0: Verify 1-tap minimal-pair ear-training button when minimalPairAudio is available
      if (turn0HasMinimalAudio) {
        const comparePairBtn = page.getByTestId('hoc.listen-select.compare-pair');
        await comparePairBtn.waitFor({ state: 'visible' });
        const cmpBox = await comparePairBtn.boundingBox();
        assert.ok(
          cmpBox && cmpBox.height >= 47.5,
          `E2-09: hoc.listen-select.compare-pair height must be >= 48px, got ${cmpBox?.height}`,
        );
      }
      await page.getByTestId('hoc.lesson.next-turn-btn').click();

      // Turn 2 (E2-02): Real browser recording via hoc.speak.record-btn + Chromium fake mic (la.wav)
      // -> real POST /v1/children/:id/pronunciation-score -> ONNX 3-part syllable feedback!
      await page.getByTestId('hoc.speak.ethnic-step2').waitFor({ state: 'visible', timeout: 10_000 });
      const recordBtnBox = await page.getByTestId('hoc.speak.record-btn').boundingBox();
      assert.ok(
        recordBtnBox && recordBtnBox.height >= 55.5,
        `E2-09: hoc.speak.record-btn primary child CTA height must be >= 56px, got ${recordBtnBox?.height}`,
      );
      tapTargetHeights['hoc.speak.record-btn'] = Math.round(recordBtnBox.height);

      const hocPronScorePromise = new Promise<{
        status: number;
        modelId: string;
        overallVerdict: string;
        syllableCount: number;
      }>((resolveScore, rejectScore) => {
        const cleanupScore = () => {
          clearTimeout(scoreTimer);
          page.off('response', onScoreRes);
          page.off('requestfailed', onScoreFail);
        };
        const scoreTimer = setTimeout(() => {
          cleanupScore();
          rejectScore(new Error('Timed out (20s) waiting for browser POST /pronunciation-score on /hoc'));
        }, 20_000);
        const onScoreFail = (req: import('playwright-core').Request) => {
          if (req.url().includes('/pronunciation-score') && req.method() === 'POST') {
            cleanupScore();
            rejectScore(
              new Error(
                `POST /pronunciation-score failed in browser: ${req.failure()?.errorText ?? 'unknown error'}`,
              ),
            );
          }
        };
        const onScoreRes = async (res: import('playwright-core').Response) => {
          if (res.url().includes('/pronunciation-score') && res.request().method() === 'POST') {
            cleanupScore();
            const json = (await res.json().catch(() => ({}))) as {
              modelId?: string;
              overallVerdict?: string;
              syllables?: unknown[];
            };
            resolveScore({
              status: res.status(),
              modelId: String(json.modelId ?? ''),
              overallVerdict: String(json.overallVerdict ?? ''),
              syllableCount: Array.isArray(json.syllables) ? json.syllables.length : 0,
            });
          }
        };
        page.on('response', onScoreRes);
        page.on('requestfailed', onScoreFail);
      });

      await page.getByTestId('hoc.speak.record-btn').click();
      await page.locator('[data-testid="hoc.speak.record-btn"].hoc-recording').waitFor({
        state: 'visible',
        timeout: 8_000,
      });
      await sleep(1050);
      const [observedHocScore] = await Promise.all([
        hocPronScorePromise,
        page.getByTestId('hoc.speak.record-btn').click(),
      ]);
      assert.ok(
        observedHocScore.status === 200 || observedHocScore.status === 201,
        `Expected 200/201 from browser POST /pronunciation-score on /hoc, got ${observedHocScore.status}`,
      );
      assert.equal(observedHocScore.modelId, 'wav2vec2-vi-north-pron-v2');
      assert.ok(observedHocScore.syllableCount >= 1, 'Expected >= 1 scored syllable from ONNX on /hoc');

      await page.getByTestId('hoc.syllable-feedback').waitFor({ state: 'visible', timeout: 10_000 });
      await page.getByTestId('hoc.feedback.compare-slow').waitFor({ state: 'visible', timeout: 5_000 });
      await page.getByTestId('hoc.syllable.0.initial').waitFor({ state: 'visible' });
      await page.getByTestId('hoc.syllable.0.rime').waitFor({ state: 'visible' });
      await page.getByTestId('hoc.syllable.0.tone').waitFor({ state: 'visible' });
      // v2.3.0 + E2-06: Verify school-orthography G2P display (0 raw "∅" / "d_", 0 "%", 0 "dân tộc")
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
      assert.equal(
        syllableFeedbackText.toLocaleLowerCase('vi-VN').includes('dân tộc'),
        false,
        'Child /hoc syllable feedback must contain 0 "dân tộc" labels',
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
        const toneCurveCount = await page.getByTestId('hoc.guide.tone-curve').count();
        const finalCodaCount = await page.getByTestId('hoc.guide.final-consonant').count();
        assert.ok(
          toneCurveCount > 0 || finalCodaCount > 0,
          'Expected tone-curve or final-consonant guide inside hoc.guide.secondary-disclosure',
        );
        if (toneCurveCount > 0) {
          await page.getByTestId('hoc.guide.tone-curve').waitFor({ state: 'visible' });
        }
        if (finalCodaCount > 0) {
          await page.getByTestId('hoc.guide.final-consonant').waitFor({ state: 'visible' });
        }
      }

      const feedbackPanel = page.getByTestId('hoc.syllable-feedback');
      if (observedHocScore.overallVerdict !== 'CORRECT') {
        const feedbackMirrorDisc = feedbackPanel.getByTestId('hoc.feedback.mirror-disclosure');
        if ((await feedbackMirrorDisc.count()) > 0) {
          if (!(await feedbackMirrorDisc.evaluate(el => (el as HTMLDetailsElement).open))) {
            await feedbackMirrorDisc.locator('summary').click();
          }
        }
        await feedbackPanel.getByTestId('hoc.mirror.panel').waitFor({ state: 'visible' });
        const mirrorPrivacyText = await feedbackPanel.getByTestId('hoc.mirror.privacy-note').innerText();
        assert.ok(
          mirrorPrivacyText.includes('Gương khẩu hình'),
          `Expected local privacy mirror note on /hoc, got: ${mirrorPrivacyText}`,
        );
        await feedbackPanel.getByTestId('hoc.articulation.contrast-toggle').waitFor({ state: 'visible' });
      } else {
        const mirrorDisc = page.getByTestId('hoc.speak.mirror-disclosure');
        if (!(await mirrorDisc.evaluate(el => (el as HTMLDetailsElement).open))) {
          await mirrorDisc.locator('summary').click();
        }
        await mirrorDisc.getByTestId('hoc.mirror.panel').waitFor({ state: 'visible' });
      }
      await assertChildAndGuardianC4Guardrails(page, '/hoc', 'hoc:active-lesson');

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

      // Exercise Mistake Repair round end-to-end before returning to /hoc map
      await page.getByTestId('hoc.celebration.start-repair-btn').click();
      await page.getByTestId('hoc.repair.stage').waitFor({ state: 'visible', timeout: 10_000 });
      for (let repairStep = 0; repairStep < 3; repairStep += 1) {
        if ((await page.getByTestId('hoc.repair.stage').count()) === 0) break;
        await page.getByTestId('hoc.repair.a11y-complete-btn').click();
        await sleep(150);
      }
      await page.getByTestId('hoc.celebration.repair-done').waitFor({ state: 'visible', timeout: 10_000 });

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

      // Verify primary child button tap target heights on /mua-chu (>= 48px)
      for (const tid of [
        'word-rain.start-btn',
        'word-rain.slow-toggle',
        'word-rain.pause-toggle',
        'word-rain.sfx-toggle',
        'word-rain.warmup-preview-btn',
      ] as const) {
        const box = await page.getByTestId(tid).boundingBox();
        assert.ok(
          box && box.height >= 47.5,
          `E2-09: ${tid} height must be >= 48px, got ${box?.height}`,
        );
        tapTargetHeights[tid] = Math.round(box.height);
      }
      const wrWarmupText = await page.getByTestId('word-rain.warmup-preview-btn').innerText();
      assert.ok(
        wrWarmupText.includes('0,8×'),
        `Expected 0,8× warm-up preview label on /mua-chu, got: ${wrWarmupText}`,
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

      // Gate background fake-mic loop during deterministic WordRain Pause-freeze + explicit WAV injection
      await page.evaluate(() => {
        const md = navigator.mediaDevices as MediaDevices & {
          __origGum?: MediaDevices['getUserMedia'];
        };
        if (md && typeof md.getUserMedia === 'function' && !md.__origGum) {
          md.__origGum = md.getUserMedia.bind(md);
          md.getUserMedia = () =>
            Promise.reject(new DOMException('Controlled WordRain WAV injection mode', 'NotAllowedError'));
        }
      });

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

      // Verify card burst incremented WordRain star counter to +10 sao (WC-07: 0 "XP" displayed)
      await page
        .locator('[data-testid="word-rain.xp"]', { hasText: '+10 sao' })
        .waitFor({ state: 'visible', timeout: 5_000 });

      // Test CONFUSED minimal-pair turn ("lón" while "nón" is falling) -> hint surfaces & stars are NOT deducted (+10 sao preserved!)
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
      assert.equal(
        xpAfterConfused.trim(),
        '+10 sao',
        'CONFUSED turn must apply 0 star penalty (remains +10 sao)',
      );
      assert.equal(
        /\bXP\b/.test(xpAfterConfused),
        false,
        'WC-07: word-rain.xp must display friendly star label without "XP"',
      );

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
      await page.evaluate(() => {
        const md = navigator.mediaDevices as MediaDevices & {
          __origGum?: MediaDevices['getUserMedia'];
        };
        if (md?.__origGum) {
          md.getUserMedia = md.__origGum;
          delete md.__origGum;
        }
      });
      await assertChildAndGuardianC4Guardrails(page, '/mua-chu', 'mua-chu:active-round');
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
        weeklyHabitText.trim().length >= 15,
        `Expected non-empty qualitative 7-day habit summary on /phu-huynh, got: ${weeklyHabitText}`,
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
      // v2.2.0 + E2-09: Verify 1-tap Northern reference audio controls & /phu-huynh CTAs >= 48px
      for (const tid of [
        'phu-huynh.save-profile-btn',
        'phu-huynh.print-btn',
        'phu-huynh.tonight-play.0',
        'phu-huynh.tonight-play.1',
        'phu-huynh.tonight-play-pair',
        'phu-huynh.tonight-speed-toggle',
      ] as const) {
        await page.getByTestId(tid).waitFor({ state: 'visible' });
        const tBox = await page.getByTestId(tid).boundingBox();
        assert.ok(
          tBox && tBox.height >= 47.5,
          `E2-09: Expected ${tid} height >= 48px, got ${tBox?.height}`,
        );
        tapTargetHeights[tid] = Math.round(tBox.height);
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
      assert.equal(
        entirePhuHuynhText.toLocaleLowerCase('vi-VN').includes('dân tộc'),
        false,
        'Entire /phu-huynh page (incl. Tonight card) must contain 0 "dân tộc" labels (Rule C4)',
      );
      const tonightCardText = await page.getByTestId('phu-huynh.tonight-card').innerText();
      assert.equal(
        tonightCardText.toLocaleLowerCase('vi-VN').includes('dân tộc'),
        false,
        'phu-huynh.tonight-card must contain 0 "dân tộc" labels (Rule C4)',
      );
      await assertChildAndGuardianC4Guardrails(page, '/phu-huynh', 'phu-huynh:dashboard');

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
        const btn = document.querySelector('[data-testid="phu-huynh.save-profile-btn"]') as HTMLElement | null;
        if (!btn) return 0;
        const prevTransition = btn.style.transition;
        btn.style.setProperty('transition', 'none', 'important');
        document.documentElement.dataset.theme = 'adult-dark';
        void btn.offsetHeight;
        try {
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
          return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        } finally {
          delete document.documentElement.dataset.theme;
          btn.style.transition = prevTransition;
        }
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

      // E2-07 Part 1: Verify saving child profile daily goal (5 -> 10 min) via phu-huynh.save-profile-btn persists to PostgreSQL
      await page.getByTestId('phu-huynh.child-select').selectOption(northChild.id);
      await page.getByTestId('phu-huynh.goal-10').click();
      assert.equal(await page.getByTestId('phu-huynh.goal-10').getAttribute('aria-pressed'), 'true');
      const saveNorthProfilePromise = page.waitForResponse(
        res =>
          res.url().includes(`/v1/children/${northChild.id}/profile`) &&
          (res.request().method() === 'PUT' || res.request().method() === 'PATCH') &&
          res.ok(),
        { timeout: 15_000 },
      );
      await Promise.all([
        saveNorthProfilePromise,
        page.getByTestId('phu-huynh.save-profile-btn').click(),
      ]);
      const northAfterGoalSave = await db.childProfile.findUnique({ where: { id: northChild.id } });
      assert.equal(
        northAfterGoalSave?.dailyGoalMinutes,
        10,
        `E2-07: Expected northChild dailyGoalMinutes === 10 after phu-huynh.save-profile-btn, got ${northAfterGoalSave?.dailyGoalMinutes}`,
      );

      // Create 7-8 yo child -> revoke consent -> verify WC-01 mic block on /non-la-jump -> re-grant consent
      const createDrawerOpen = await page
        .locator('details.ph-create-drawer')
        .evaluate(el => (el as HTMLDetailsElement).open);
      if (!createDrawerOpen) {
        const initialCreateDrawer = page.locator('details.ph-create-drawer');
      if (!(await initialCreateDrawer.evaluate(el => (el as HTMLDetailsElement).open))) {
        await initialCreateDrawer.locator('summary').click();
      }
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
        .locator('[data-testid="phu-huynh.toggle-consent-btn"]:not([disabled])')
        .waitFor({ state: 'visible', timeout: 10_000 });
      const revokeConsentResPromise = page.waitForResponse(
        res =>
          res.url().includes(`/v1/children/${child78Row.id}/consent`) &&
          res.request().method() === 'PUT' &&
          res.ok(),
        { timeout: 15_000 },
      );
      await Promise.all([
        revokeConsentResPromise,
        page.getByTestId('phu-huynh.toggle-consent-btn').click(),
      ]);
      const child78Revoked = await db.childProfile.findUnique({ where: { id: child78Row.id } });
      assert.equal(child78Revoked?.consentActive, false, 'Expected consentActive === false after revoke');

      // E2-08 & WC-01: When consentActive === false, /non-la-jump must show consent banner and open 0 microphone streams
      await page.goto(`${WEB_BASE}/non-la-jump`, { waitUntil: 'networkidle' });
      const nljChildSelect = page.getByTestId('non-la-jump.child-select');
      await nljChildSelect.waitFor({ state: 'visible', timeout: 15_000 });
      await nljChildSelect.selectOption(child78Row.id);
      await page.getByTestId('non-la-jump.consent-banner').waitFor({ state: 'visible', timeout: 10_000 });
      const gumCountWhileRevoked = await page.evaluate(async () => {
        let gumCalls = 0;
        const md = navigator.mediaDevices;
        const orig = md?.getUserMedia?.bind(md);
        if (md && orig) {
          md.getUserMedia = (async (...args: Parameters<MediaDevices['getUserMedia']>) => {
            gumCalls += 1;
            return orig(...args);
          }) as MediaDevices['getUserMedia'];
        }
        try {
          (document.querySelector('[data-testid="nonla-runner.touch-jump"]') as HTMLButtonElement | null)?.click();
          (document.querySelector('[data-testid="nonla-runner.touch-duck"]') as HTMLButtonElement | null)?.click();
          await new Promise(r => setTimeout(r, 120));
          return gumCalls;
        } finally {
          if (md && orig) md.getUserMedia = orig;
        }
      });
      assert.equal(
        gumCountWhileRevoked,
        0,
        `WC-01 / E2-08: Expected 0 getUserMedia calls on /non-la-jump when consentActive === false, got ${gumCountWhileRevoked}`,
      );
      for (const tid of [
        'non-la-jump.warmup-preview-btn',
        'nonla-runner.touch-jump',
        'nonla-runner.touch-duck',
      ] as const) {
        const b = await page.getByTestId(tid).boundingBox();
        assert.ok(b && b.height >= 47.5, `E2-09: Expected ${tid} height >= 48px, got ${b?.height}`);
        tapTargetHeights[tid] = Math.round(b.height);
      }

      // Re-grant consent on /phu-huynh (expected 409 CONSENT_REQUIRED while active child is revoked) and verify /non-la-jump unlocks cleanly
      await withExpectedAuthFailure(collectors, async () => {
        await page.goto(`${WEB_BASE}/phu-huynh`, { waitUntil: 'networkidle' });
        await page.getByTestId('phu-huynh.child-select').waitFor({ state: 'visible', timeout: 15_000 });
        await page.getByTestId('phu-huynh.child-select').selectOption(child78Row.id);
        await page
          .locator('[data-testid="phu-huynh.toggle-consent-btn"]:not([disabled])')
          .waitFor({ state: 'visible', timeout: 10_000 });
        const regrantConsentResPromise = page.waitForResponse(
          res =>
            res.url().includes(`/v1/children/${child78Row.id}/consent`) &&
            res.request().method() === 'PUT' &&
            res.ok(),
          { timeout: 15_000 },
        );
        const regrantAssentResPromise = page.waitForResponse(
          res =>
            res.url().includes(`/v1/children/${child78Row.id}/assent`) &&
            res.request().method() === 'PUT' &&
            res.ok(),
          { timeout: 15_000 },
        );
        await Promise.all([
          regrantConsentResPromise,
          regrantAssentResPromise,
          page.getByTestId('phu-huynh.toggle-consent-btn').click(),
        ]);
      });
      const child78Regranted = await db.childProfile.findUnique({ where: { id: child78Row.id } });
      assert.equal(child78Regranted?.consentActive, true, 'Expected consentActive === true after re-grant');

      const reenabled78PathRes = await fetch(`${API_BASE}/children/${child78Row.id}/daily-path`, {
        headers: { Authorization: `Bearer ${capturedAuthToken}` },
      });
      assert.equal(
        reenabled78PathRes.status,
        200,
        `Expected 200 on 7-8yo /daily-path after consent re-grant, got ${reenabled78PathRes.status}`,
      );

      await page.goto(`${WEB_BASE}/non-la-jump`, { waitUntil: 'networkidle' });
      await page.getByTestId('non-la-jump.child-select').waitFor({ state: 'visible', timeout: 15_000 });
      await page.getByTestId('non-la-jump.child-select').selectOption(child78Row.id);
      assert.equal(
        await page.getByTestId('non-la-jump.consent-banner').count(),
        0,
        'E2-08: Expected non-la-jump.consent-banner to disappear once consentActive === true',
      );
      await page.getByTestId('nonla-runner.canvas').waitFor({ state: 'visible', timeout: 10_000 });
      const nlrStartBox = await page.getByTestId('nonla-runner.start-btn').boundingBox();
      assert.ok(
        nlrStartBox && nlrStartBox.height >= 47.5,
        `E2-09: Expected nonla-runner.start-btn height >= 48px, got ${nlrStartBox?.height}`,
      );
      tapTargetHeights['nonla-runner.start-btn'] = Math.round(nlrStartBox.height);
      await page.getByTestId('nonla-runner.focus-S_X').click();
      assert.equal(
        await page.getByTestId('nonla-runner.focus-S_X').getAttribute('aria-pressed'),
        'true',
      );
      await assertChildAndGuardianC4Guardrails(page, '/non-la-jump', 'non-la-jump:consent-active');

      // E2-07 Part 2: Save 10-Phoneme-Group PracticePlanPanel on /workspace & verify PostgreSQL persistence
      console.log('[e2e:flow4b:plan] Verifying PracticePlanPanel 10 canonical phoneme groups & saving revision #1...');
      await page.goto(`${WEB_BASE}/workspace`, { waitUntil: 'networkidle' });
      const sidebarPlanBtn = page.getByTestId('workspace.sidebar.item.plan');
      await sidebarPlanBtn.waitFor({ state: 'visible', timeout: 15_000 });
      const sidebarPlanBox = await sidebarPlanBtn.boundingBox();
      assert.ok(
        sidebarPlanBox && sidebarPlanBox.height >= 47.5,
        `E2-09: Expected workspace.sidebar.item.plan height >= 48px, got ${sidebarPlanBox?.height}`,
      );
      tapTargetHeights['workspace.sidebar.item.plan'] = Math.round(sidebarPlanBox.height);
      await sidebarPlanBtn.click();

      const planEditDetails = page
        .locator('#guardian-plan-section section.practice-plan > details')
        .first();
      await planEditDetails.waitFor({ state: 'visible', timeout: 20_000 });
      if (!(await planEditDetails.evaluate(el => (el as HTMLDetailsElement).open))) {
        await planEditDetails.locator('summary').first().click();
      }
      const pairSelect = page.getByTestId('plan.choices.pair');
      await pairSelect.waitFor({ state: 'visible', timeout: 10_000 });
      const pairOptionValues = await pairSelect
        .locator('option')
        .evaluateAll(opts => opts.map(o => (o as HTMLOptionElement).value));
      const canonical10Groups = [
        'l/n',
        'tr/ch',
        's/x',
        'r/d/gi',
        'ng/ngh',
        'c/k/q',
        'hỏi/ngã',
        'n/ng',
        't/c',
        'm/p',
      ] as const;
      for (const grp of canonical10Groups) {
        assert.ok(
          pairOptionValues.includes(grp),
          `E2-07: Expected PracticePlanPanel pair selector to include canonical phoneme group "${grp}", got ${pairOptionValues.join(', ')}`,
        );
      }

      // Filter across coda (-n/-ng) and initial (l/n) phoneme groups and pick exercises
      for (const grp of ['n/ng', 'l/n'] as const) {
        await pairSelect.selectOption(grp);
        const uncheckedChoice = planEditDetails
          .locator('.plan-choices-grid input[type="checkbox"]:not(:checked):not(:disabled)')
          .first();
        if ((await uncheckedChoice.count()) > 0) {
          await uncheckedChoice.check();
        }
      }
      await pairSelect.selectOption('ALL');

      const pinnedSelect = planEditDetails.locator('form select[id$="-pinned"]');
      const pinnedOptionsCount = await pinnedSelect.locator('option').count();
      assert.ok(
        pinnedOptionsCount >= 2,
        `E2-07: Expected >= 1 selected exercise available to pin in PracticePlanPanel, got ${pinnedOptionsCount - 1}`,
      );
      await pinnedSelect.selectOption({ index: 1 });
      await planEditDetails.locator('form input[type="number"]').fill('4');
      await planEditDetails
        .locator('form textarea')
        .fill('Ưu tiên luyện cặp âm đầu chuẩn Bắc và âm cuối khép rõ trong tuần này.');

      const planSubmitBtn = planEditDetails.locator('form button[type="submit"]:not([disabled])');
      await planSubmitBtn.waitFor({ state: 'visible', timeout: 10_000 });
      let savedPlanChildId = '';
      const savePlanApiPromise = page.waitForResponse(
        res => {
          const m = res.url().match(/\/v1\/children\/([^/]+)\/plan\/revisions\/\d+/);
          if (m && res.request().method() === 'PUT' && res.ok()) {
            savedPlanChildId = decodeURIComponent(m[1]!);
            return true;
          }
          return false;
        },
        { timeout: 15_000 },
      );
      await Promise.all([savePlanApiPromise, planSubmitBtn.click()]);
      await page.getByTestId('plan.save-status').waitFor({ state: 'visible', timeout: 15_000 });
      assert.ok(savedPlanChildId.length > 10, 'E2-07: Expected childId from PUT /plan/revisions');

      const persistedPlanRev = await db.practicePlanRevision.findFirst({
        where: { childId: savedPlanChildId },
        orderBy: { revision: 'desc' },
      });
      assert.ok(persistedPlanRev, 'E2-07: Expected PracticePlanRevision row persisted in PostgreSQL');
      assert.equal(persistedPlanRev.targetSessionsPerWeek, 4);
      assert.ok(persistedPlanRev.pinnedExerciseId, 'E2-07: Expected pinnedExerciseId persisted in PostgreSQL');

      // E2-08 Part 3: Verify child-safe plan tab & SpeechGamesHub (G1 listening + G2 live stage pause/resume/exit) on /
      console.log('[e2e:flow4b:games] Verifying child plan view & SpeechGamesHub rounds on /...');
      await page.goto(`${WEB_BASE}/`, { waitUntil: 'networkidle' });
      await page.getByTestId('child.experience.dock').waitFor({ state: 'visible', timeout: 15_000 });

      const parentToolsMenu = page.locator('details.child-parent-tools-menu');
      if ((await parentToolsMenu.count()) > 0) {
        if (!(await parentToolsMenu.evaluate(el => (el as HTMLDetailsElement).open))) {
          await parentToolsMenu.locator('summary').click();
        }
        await page.getByTestId('child.dock.plan').click();
        await page.getByTestId('child.plan.view').waitFor({ state: 'visible', timeout: 15_000 });
        await assertChildAndGuardianC4Guardrails(page, '/child-home', 'home:child-plan-view');
      }

      const dockGamesBtn = page.getByTestId('child.dock.games');
      const dockGamesBox = await dockGamesBtn.boundingBox();
      assert.ok(
        dockGamesBox && dockGamesBox.height >= 47.5,
        `E2-09: Expected child.dock.games height >= 48px, got ${dockGamesBox?.height}`,
      );
      tapTargetHeights['child.dock.games'] = Math.round(dockGamesBox.height);
      await dockGamesBtn.click();
      await page.getByTestId('child.games.view').waitFor({ state: 'visible', timeout: 15_000 });

      const assentGate = page.getByTestId('child.games.assent-required');
      if ((await assentGate.count()) > 0 && (await assentGate.isVisible())) {
        const grantAssentBtn = page.getByTestId('child.games.grant-assent-now');
        const grantBox = await grantAssentBtn.boundingBox();
        assert.ok(
          grantBox && grantBox.height >= 55.5,
          `E2-09: Expected child.games.grant-assent-now height >= 56px, got ${grantBox?.height}`,
        );
        await grantAssentBtn.click();
      }

      const gameHub = page.getByTestId('game-hub-section');
      await gameHub.waitFor({ state: 'visible', timeout: 15_000 });
      for (const cardTid of [
        'game-card-G1',
        'game-card-G2',
        'game-card-G3',
        'game-card-WORD_RAIN',
        'game-card-NONLA_JUMP',
      ] as const) {
        await page.getByTestId(cardTid).waitFor({ state: 'visible', timeout: 10_000 });
      }
      for (const hubBtnTid of [
        'mode-btn-ADULT_CONFIRM',
        'mode-btn-SOLO_EFFORT',
        'start-game-G1',
        'start-game-G2',
      ] as const) {
        const hb = await page.getByTestId(hubBtnTid).boundingBox();
        assert.ok(
          hb && hb.height >= 47.5,
          `E2-09: Expected ${hubBtnTid} height >= 48px, got ${hb?.height}`,
        );
        tapTargetHeights[hubBtnTid] = Math.round(hb.height);
      }

      // Open SpeechGamesHub stage & deep phoneme filter disclosures
      const hubFilterDetails = page.getByTestId('game-pair-focus-bar');
      if (!(await hubFilterDetails.evaluate(el => (el as HTMLDetailsElement).open))) {
        await hubFilterDetails.locator('summary').first().click();
      }
      await page.getByTestId('game-stage-chip-ALL').waitFor({ state: 'visible', timeout: 5_000 });
      const deepPairsDetails = page.getByTestId('game-adult-deep-pairs');
      if (!(await deepPairsDetails.evaluate(el => (el as HTMLDetailsElement).open))) {
        await deepPairsDetails.locator('summary').first().click();
      }
      for (const deepPair of ['n/ng', 't/c', 'm/p'] as const) {
        await page.getByTestId(`game-pair-chip-${deepPair}`).waitFor({ state: 'visible', timeout: 5_000 });
      }

      // Launch G1 (L0 listening discrimination round) -> pick cloud -> verify feedback -> clean exit
      await page.getByTestId('start-game-G1').click();
      await page.getByTestId('ln-listening-status').waitFor({ state: 'visible', timeout: 15_000 });
      await page.getByTestId('ln-cloud-N').waitFor({ state: 'visible', timeout: 10_000 });
      await page.getByTestId('ln-cloud-L').waitFor({ state: 'visible', timeout: 10_000 });
      await page.getByTestId('ln-cloud-N').click();
      await page.getByTestId('ln-listening-next-btn').waitFor({ state: 'visible', timeout: 10_000 });
      await assertChildAndGuardianC4Guardrails(page, '/child-home', 'speech-games:g1-l0');
      await page.getByTestId('ln-listening-exit-btn').click();
      await page
        .locator('[data-testid="game-hub-section"][data-active-game="false"]')
        .waitFor({ state: 'visible', timeout: 10_000 });

      // Launch G2 live stage -> verify pause & resume -> C4 guardrails -> clean exit teardown
      await page.getByTestId('start-game-G2').click();
      await page.getByTestId('game-stage-G2').waitFor({ state: 'visible', timeout: 15_000 });
      await page.getByTestId('game-pause-toggle').click();
      await page
        .locator('[data-testid="game-stage-G2"][data-paused="true"]')
        .waitFor({ state: 'visible', timeout: 5_000 });
      await page.getByTestId('game-pause-toggle').click();
      await page
        .locator('[data-testid="game-stage-G2"][data-paused="false"]')
        .waitFor({ state: 'visible', timeout: 5_000 });
      await assertChildAndGuardianC4Guardrails(page, '/child-home', 'speech-games:g2-stage');
      await page.getByTestId('game-exit-btn').click();
      await page
        .locator('[data-testid="game-hub-section"][data-active-game="false"]')
        .waitFor({ state: 'visible', timeout: 10_000 });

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

      let currentGuardianStorageState = await guardianCtx.storageState();
      await guardianCtx.close();
      console.log('[e2e:flow4] PASS — /phu-huynh Daily Goal ring, Streak, 7-day chart, 4 mastery levels (0 "%"), adult-dark contrast, 7-8yo consent re-grant, /library->/hoc bridge, and /voice-lab ONNX 3-part breakdown verified.');

      // =======================================================================
      // FLOW 5: Real Admin -> AdultAuthPanel 2FA OTP Login (WA-01 timer tick) ->
      //         F5 HttpOnly Restore -> End-to-End Content Moderation (E2-01, BE-02, U-09) ->
      //         /quan-tri/thu-mau 16 kHz WAV Studio & 60/20/20 Export
      // =======================================================================
      console.log('[e2e:flow5] Creating real ADMIN, authenticating via AdultAuthPanel 2FA OTP, running end-to-end content moderation, and testing /quan-tri/thu-mau 16 kHz WAV studio...');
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
      attachErrorCollectors(adminPage, 'admin-flow5', collectors);

      let adminToken = '';
      adminPage.on('request', req => {
        const auth = req.headers()['authorization'] ?? '';
        if (req.url().includes('/v1/') && auth.startsWith('Bearer ')) {
          adminToken = auth.slice('Bearer '.length).trim();
        }
      });
      adminPage.on('response', async res => {
        if (
          (res.url().includes('/v1/auth/otp/login/verify') ||
            res.url().includes('/v1/auth/refresh')) &&
          res.request().method() === 'POST' &&
          res.status() === 200
        ) {
          try {
            const body = (await res.json()) as { accessToken?: string };
            if (body.accessToken) adminToken = body.accessToken;
          } catch {
            // Ignore
          }
        }
      });

      // Authenticate ADMIN via AdultAuthPanel on / to verify WA-01 OTP countdown tick & wrong-OTP Vietnamese copy
      await adminPage.goto(`${WEB_BASE}/`, { waitUntil: 'networkidle' });
      const adminHomeAuth = adminPage.getByTestId('home.auth');
      await adminHomeAuth.waitFor({ state: 'visible', timeout: 15_000 });
      await adminHomeAuth.getByTestId('home.auth.tab.login').click();
      await adminHomeAuth.locator('input[name="email"]').fill(`  ${adminEmail}  `);
      await adminHomeAuth.locator('input[name="password"]').fill(adminPassword);

      const beforeAdminOtpMs = Date.now();
      await adminHomeAuth.getByTestId('home.auth.submit').click();
      await adminPage.getByTestId('auth.otp.container').waitFor({ state: 'visible', timeout: 15_000 });

      // WA-01 Regression Gate: OTP 5:00 validity countdown in AdultAuthPanel must tick down (not freeze at 5:00)
      const parseOtpTtlSec = (raw: string): number => {
        const m = raw.match(/(\d+):(\d{2})/);
        return m ? Number(m[1]) * 60 + Number(m[2]) : -1;
      };
      const ttlBefore = parseOtpTtlSec(await adminPage.getByTestId('auth.otp.countdown').innerText());
      await sleep(1450);
      const ttlAfter = parseOtpTtlSec(await adminPage.getByTestId('auth.otp.countdown').innerText());
      assert.ok(
        ttlBefore > 0 && ttlAfter > 0 && ttlAfter < ttlBefore,
        `WA-01: Expected AdultAuthPanel OTP countdown to tick down (before=${ttlBefore}s, after=${ttlAfter}s)`,
      );
      const cooldownBannerLoc = adminPage.getByTestId('adult-auth.resend-cooldown');
      if ((await cooldownBannerLoc.count()) > 0) {
        const cdText = await cooldownBannerLoc.innerText();
        assert.equal(cdText.includes('%'), false, 'adult-auth.resend-cooldown must contain 0 "%"');
        assert.equal(/\p{Extended_Pictographic}/u.test(cdText), false, 'adult-auth.resend-cooldown must contain 0 emojis');
      }

      const adminOtp = await smtpCatcher.waitForOtp(adminEmail, beforeAdminOtpMs);
      assert.match(adminOtp, /^\d{6}$/, 'Captured admin 2FA OTP must be 6 digits');

      const wrongAdminOtp = adminOtp === '000000' ? '222222' : '000000';
      await withExpectedAuthFailure(collectors, async () => {
        await adminPage.getByTestId('auth.otp.box.0').fill(wrongAdminOtp);
        const homeOtpErr = adminHomeAuth.getByTestId('home.auth.error');
        await homeOtpErr.waitFor({ state: 'visible', timeout: 10_000 });
        const errCopy = (await homeOtpErr.innerText()).trim();
        assert.ok(
          /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(errCopy) &&
            !errCopy.includes('OTP_INVALID') &&
            !errCopy.includes('{'),
          `Expected clean Vietnamese 2FA invalid-OTP error in AdultAuthPanel, got: ${errCopy}`,
        );
      });

      await adminPage.getByTestId('auth.otp.box.0').fill('');
      await adminPage.getByTestId('auth.otp.box.0').fill(adminOtp);
      await adminPage.getByTestId('home.admin-banner').waitFor({ state: 'visible', timeout: 15_000 });
      assert.ok(adminToken.length > 20, 'Admin accessToken must be issued after 2FA OTP');

      // Navigate to /workspace and verify F5 (page.reload) restores ADMIN session via HttpOnly cookie (0 Web Storage keys)
      await adminPage.goto(`${WEB_BASE}/workspace`, { waitUntil: 'networkidle' });
      await adminPage.getByTestId('workspace.shortcut.thu-mau').waitFor({ state: 'visible', timeout: 15_000 });
      await adminPage.reload({ waitUntil: 'networkidle' });
      await adminPage.getByTestId('workspace.shortcut.thu-mau').waitFor({ state: 'visible', timeout: 15_000 });
      await adminPage.getByTestId('admin.console.root').waitFor({ state: 'visible', timeout: 15_000 });
      assert.deepEqual(
        await adminPage.evaluate(() => ({
          local: Object.keys(localStorage),
          session: Object.keys(sessionStorage),
        })),
        { local: [], session: [] },
        'Expected 0 Web Storage keys after ADMIN F5 session restore on /workspace',
      );

      // E2-01, BE-02, E2-09: Verify 200% text scaling & keyboard Tab on authenticated ADMIN /workspace,
      //                      then run End-to-End Admin Content Creation (Stage 3 DRAFT) -> Queue Approval -> /library
      zoom200Audits.push(
        await auditPageTextZoom200(adminPage, '/workspace', 'auth-admin:desktop-1440x900'),
      );
      keyboardTabAudits.push(
        await auditKeyboardTabFocusVisible(adminPage, '/workspace', 'auth-admin:desktop-1440x900'),
      );

      const clickAdminSection = async (sectionId: 'catalog' | 'queue' | 'ops'): Promise<void> => {
        const cmsTab = adminPage.getByTestId(`admin.cms.tab.${sectionId}`);
        if ((await cmsTab.count()) > 0 && (await cmsTab.isVisible())) {
          await cmsTab.click();
        } else {
          await adminPage.getByTestId(`workspace.sidebar.item.${sectionId}`).click();
        }
      };

      await clickAdminSection('catalog');
      const createDetails = adminPage.getByTestId('admin.catalog.create-details');
      await createDetails.waitFor({ state: 'visible', timeout: 15_000 });
      const isCreateOpen = await createDetails.evaluate(el => (el as HTMLDetailsElement).open);
      if (!isCreateOpen) {
        await createDetails.locator('summary').click();
      }
      await adminPage.getByTestId('admin.catalog.create-form').waitFor({ state: 'visible', timeout: 10_000 });
      await adminPage
        .locator('[data-testid="admin.catalog.mode-listen"]:not([disabled])')
        .waitFor({ state: 'visible', timeout: 15_000 });

      const draftTitle = `Bậc 3 · Kiểm duyệt E2E ${runTag}`;
      await adminPage.getByTestId('admin.catalog.mode-listen').click();
      await adminPage.getByTestId('admin.catalog.new-stage').selectOption('STAGE_3_WORD_POSITION');
      await adminPage.getByTestId('admin.catalog.new-pair').selectOption('l/n');
      await adminPage.getByTestId('admin.catalog.new-title').fill(draftTitle);
      await adminPage.getByTestId('admin.catalog.new-target').fill('lá');
      await adminPage
        .locator('[data-testid="admin.catalog.create-form"] input[name="newAccepted"]')
        .fill('lá');
      await adminPage
        .locator('[data-testid="admin.catalog.create-form"] input[name="newImage"]')
        .fill('/assets/4d/island-stage3-words-4d.png');
      await adminPage.getByTestId('admin.catalog.new-audio').fill('/audio/curated-vi/la.wav');
      await adminPage
        .locator('[data-testid="admin.catalog.create-form"] input[name="newLicense"]')
        .fill('CC0-1.0');
      await adminPage.getByTestId('admin.catalog.new-source').selectOption('CURATED_CC0');
      await adminPage
        .locator('[data-testid="admin.catalog.create-submit"]:not([disabled])')
        .waitFor({ state: 'visible', timeout: 10_000 });

      const createdExercisePromise = new Promise<string>((resolveEx, rejectEx) => {
        const cleanupEx = () => {
          clearTimeout(exTimer);
          adminPage.off('response', onExRes);
        };
        const exTimer = setTimeout(() => {
          cleanupEx();
          rejectEx(new Error('Timed out (15s) waiting for POST /v1/admin/exercises'));
        }, 15_000);
        const onExRes = async (res: import('playwright-core').Response) => {
          if (res.url().endsWith('/v1/admin/exercises') && res.request().method() === 'POST') {
            cleanupEx();
            if (res.status() !== 200 && res.status() !== 201) {
              const errBody = await res.text().catch(() => '');
              rejectEx(new Error(`POST /v1/admin/exercises returned HTTP ${res.status()}: ${errBody}`));
              return;
            }
            const body = (await res.json().catch(() => ({}))) as { id?: string };
            resolveEx(String(body.id ?? ''));
          }
        };
        adminPage.on('response', onExRes);
      });

      const [createdExerciseId] = await Promise.all([
        createdExercisePromise,
        adminPage.getByTestId('admin.catalog.create-submit').click(),
      ]);
      assert.ok(createdExerciseId.length > 10, 'Expected UUID from POST /v1/admin/exercises');
      createdExerciseIds.push(createdExerciseId);

      const draftRow = await db.exercise.findUnique({ where: { id: createdExerciseId } });
      assert.ok(draftRow, 'Created Stage 3 exercise must exist in PostgreSQL');
      assert.equal(draftRow.status, 'DRAFT');
      assert.equal(draftRow.approved, false);
      assert.equal(draftRow.curriculumStage, 'STAGE_3_WORD_POSITION');

      // BE-02 Regression Gate: GET /v1/admin/exercises must include newly created Stage 3 DRAFT & span all 5 stages
      const adminExercisesRes = await fetch(`${API_BASE}/admin/exercises`, {
        headers: { Authorization: `Bearer ${adminToken}` },
        signal: AbortSignal.timeout(10_000),
      });
      assert.equal(adminExercisesRes.status, 200, 'Expected HTTP 200 on GET /v1/admin/exercises');
      const adminExercisesList = (await adminExercisesRes.json()) as Array<{
        id: string;
        status: string;
        curriculumStage: string;
      }>;
      assert.ok(
        adminExercisesList.some(item => item.id === createdExerciseId && item.status === 'DRAFT'),
        `BE-02: Newly created Stage 3 DRAFT exercise (${createdExerciseId}) must appear in GET /v1/admin/exercises`,
      );
      const distinctAdminStages = new Set(adminExercisesList.map(item => item.curriculumStage));
      assert.equal(
        distinctAdminStages.size,
        5,
        `BE-02: Expected GET /v1/admin/exercises to span all 5 CURRICULUM_STAGES, got ${[...distinctAdminStages].join(', ')}`,
      );

      // v2.5.0 + v2.6.0 + E2-01 + U-09: Moderation Queue active tab contrast, missing-media shortcut ("X"), & item approval
      await clickAdminSection('queue');
      await adminPage.getByTestId('admin.filter-missing-media').waitFor({ state: 'visible', timeout: 15_000 });
      const queueTabContrast = await adminPage.evaluate(() => {
        const btn =
          (document.querySelector('[data-testid="admin.cms.tab.queue"].active') as HTMLElement | null) ??
          (document.querySelector(
            '[data-testid="workspace.sidebar.item.queue"].adult-sidebar-link-active',
          ) as HTMLElement | null) ??
          (document.querySelector('[data-testid="admin.cms.tab.queue"]') as HTMLElement | null);
        if (!btn) return 0;
        const prevTransition = btn.style.transition;
        btn.style.setProperty('transition', 'none', 'important');
        void btn.offsetHeight;
        try {
          const canvas = document.createElement('canvas');
          canvas.width = 1;
          canvas.height = 1;
          const ctx = canvas.getContext('2d');
          const parseCssColor = (cssColor: string): [number, number, number, number] => {
            if (!ctx || !cssColor || cssColor === 'transparent') return [0, 0, 0, 0];
            ctx.clearRect(0, 0, 1, 1);
            ctx.fillStyle = cssColor;
            ctx.fillRect(0, 0, 1, 1);
            const d = ctx.getImageData(0, 0, 1, 1).data;
            return [d[0]!, d[1]!, d[2]!, d[3]! / 255];
          };
          let bgEl: HTMLElement | null = btn;
          let bgRgb: [number, number, number, number] = [255, 255, 255, 1];
          while (bgEl) {
            const parsed = parseCssColor(getComputedStyle(bgEl).backgroundColor);
            if (parsed[3] > 0.05) {
              bgRgb = parsed;
              break;
            }
            bgEl = bgEl.parentElement;
          }
          const fgRgb = parseCssColor(getComputedStyle(btn).color);
          const lum = (rgb: [number, number, number, number]) => {
            const chan = (v: number) => {
              const c = v / 255;
              return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
            };
            return 0.2126 * chan(rgb[0]) + 0.7152 * chan(rgb[1]) + 0.0722 * chan(rgb[2]);
          };
          const l1 = lum(fgRgb);
          const l2 = lum(bgRgb);
          return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        } finally {
          btn.style.transition = prevTransition;
        }
      });
      assert.ok(
        queueTabContrast >= 4.5,
        `U-09: Expected active admin.cms.tab.queue contrast >= 4.5:1, got ${queueTabContrast.toFixed(2)}:1`,
      );

      const missingMediaBtn = adminPage.getByTestId('admin.filter-missing-media');
      await adminPage
        .locator('[data-testid="admin.filter-missing-media"]:not([disabled])')
        .waitFor({ state: 'visible', timeout: 15_000 });
      assert.ok(
        /thiếu/i.test(await missingMediaBtn.innerText()),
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

      // Search & approve the newly created Stage 3 DRAFT item end-to-end
      const filterDrawer = adminPage.locator('details.studio-advanced-filters-drawer');
      await filterDrawer.waitFor({ state: 'visible', timeout: 10_000 });
      const isFilterDrawerOpen = await filterDrawer.evaluate(el => (el as HTMLDetailsElement).open);
      if (!isFilterDrawerOpen) {
        await filterDrawer.locator('summary').click();
      }
      await adminPage
        .locator('[data-testid="studio.filter.search"]:not([disabled])')
        .waitFor({ state: 'visible', timeout: 15_000 });
      await adminPage.getByTestId('studio.filter.search').fill(`Kiểm duyệt E2E ${runTag}`);
      await adminPage.getByTestId('studio.filter.apply').click();
      await adminPage
        .getByTestId(`admin.content-review.item.${createdExerciseId}`)
        .waitFor({ state: 'visible', timeout: 15_000 });
      await adminPage
        .getByTestId(`studio.item.preview-audio.${createdExerciseId}`)
        .waitFor({ state: 'visible', timeout: 10_000 });
      const approveItemBtn = adminPage.locator(
        `[data-testid="studio.item.approve.${createdExerciseId}"]:not([disabled])`,
      );
      await approveItemBtn.waitFor({ state: 'visible', timeout: 15_000 });

      const approveApiPromise = new Promise<void>((resolveApprove, rejectApprove) => {
        const cleanupApprove = () => {
          clearTimeout(approveTimer);
          adminPage.off('response', onApproveRes);
        };
        const approveTimer = setTimeout(() => {
          cleanupApprove();
          rejectApprove(new Error(`Timed out (15s) waiting for PUT /v1/admin/content-review/items/${createdExerciseId}`));
        }, 15_000);
        const onApproveRes = async (res: import('playwright-core').Response) => {
          if (
            res.url().includes(`/v1/admin/content-review/items/${createdExerciseId}`) &&
            res.request().method() === 'PUT'
          ) {
            cleanupApprove();
            if (!res.ok()) {
              const errBody = await res.text().catch(() => '');
              rejectApprove(new Error(`PUT content-review returned HTTP ${res.status()}: ${errBody}`));
              return;
            }
            resolveApprove();
          }
        };
        adminPage.on('response', onApproveRes);
      });

      await Promise.all([approveApiPromise, approveItemBtn.click()]);

      const approvedRow = await db.exercise.findUnique({ where: { id: createdExerciseId } });
      assert.ok(approvedRow, 'Approved exercise must exist in PostgreSQL');
      assert.equal(approvedRow.status, 'APPROVED');
      assert.equal(approvedRow.approved, true);
      assert.equal(approvedRow.enabled, true);
      assert.equal(approvedRow.approvedById, adminCreated.userId);

      const approvalAudit = await db.systemAuditEvent.findFirst({
        where: {
          actorId: adminCreated.userId,
          action: 'CONTENT_HUMAN_APPROVED',
          targetId: createdExerciseId,
        },
      });
      assert.ok(approvalAudit, 'Expected CONTENT_HUMAN_APPROVED SystemAuditEvent in PostgreSQL');

      await clickAdminSection('ops');
      await adminPage.getByTestId('admin.audit-events.export-csv').waitFor({ state: 'visible', timeout: 10_000 });
      await adminPage.getByTestId('admin.email-logs.export-csv').waitFor({ state: 'visible', timeout: 10_000 });

      // Check authenticated /workspace/admin on narrow 360x740 mobile viewport (0px overflow & >=48px tap targets)
      await adminPage.setViewportSize({ width: 360, height: 740 });
      const adminMobileResp = await adminPage.goto(`${WEB_BASE}/workspace/admin`, { waitUntil: 'networkidle' });
      assert.equal(adminMobileResp?.status(), 200);
      await adminPage.getByTestId('admin.console.root').waitFor({ state: 'visible', timeout: 15_000 });
      const adminMobileAudit = await auditPageDomA11yAndOverflow(
        adminPage,
        '/workspace/admin',
        'auth-admin-mobile-360x740',
        200,
      );
      a11yAudits.push(adminMobileAudit);
      assert.equal(
        adminMobileAudit.horizontalOverflowPx,
        0,
        `Horizontal overflow (${adminMobileAudit.scrollWidth} > ${adminMobileAudit.innerWidth}) on authenticated /workspace/admin (360x740)`,
      );
      assert.deepEqual(
        adminMobileAudit.sub48TapTargets,
        [],
        `E2-09: Sub-48px tap targets on authenticated /workspace/admin (360x740): ${adminMobileAudit.sub48TapTargets.join(', ')}`,
      );
      await adminPage.setViewportSize({ width: 1440, height: 900 });

      // Verify newly approved Stage 3 exercise is immediately visible on public /library by exact UUID
      await adminPage.goto(
        `${WEB_BASE}/library?q=${encodeURIComponent(`Kiểm duyệt E2E ${runTag}`)}`,
        { waitUntil: 'networkidle' },
      );
      await adminPage
        .getByTestId(`library.card.${createdExerciseId}`)
        .waitFor({ state: 'visible', timeout: 15_000 });
      await adminPage
        .getByTestId(`library.practice-hoc.${createdExerciseId}`)
        .waitFor({ state: 'visible', timeout: 10_000 });

      // Navigate to /quan-tri/thu-mau for 16 kHz WAV studio & 60/20/20 export
      await adminPage.goto(`${WEB_BASE}/quan-tri/thu-mau`, { waitUntil: 'networkidle' });
      await adminPage.getByTestId('thu-mau.step1-consent').waitFor({ state: 'visible', timeout: 15_000 });
      zoom200Audits.push(
        await auditPageTextZoom200(adminPage, '/quan-tri/thu-mau', 'auth-admin:desktop-1440x900'),
      );
      keyboardTabAudits.push(
        await auditKeyboardTabFocusVisible(
          adminPage,
          '/quan-tri/thu-mau',
          'auth-admin:desktop-1440x900',
        ),
      );
      for (const tmBtnTid of ['thu-mau.record-btn', 'thu-mau.export-btn', 'thu-mau.batch-verify-btn'] as const) {
        const tb = await adminPage.getByTestId(tmBtnTid).boundingBox();
        assert.ok(tb && tb.height >= 47.5, `E2-09: Expected ${tmBtnTid} height >= 48px, got ${tb?.height}`);
        tapTargetHeights[tmBtnTid] = Math.round(tb.height);
      }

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
          /\b16(?:[.,]?000|\s*k)?\b/i.test(wavMetaText) &&
            (wavMetaText.includes('1 kênh') || /đơn kênh|mono/i.test(wavMetaText)),
          `Expected 16k mono WAV metadata in thu-mau.wav-meta, got: ${wavMetaText}`,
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
      assert.ok(
        /\(5\)|\b5\b/.test(await batchVerifyBtn.innerText()),
        `Expected session take count 5 on thu-mau.batch-verify-btn`,
      );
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
      assert.ok(
        splitBannerText.includes('không trùng người đọc') ||
          splitBannerText.includes('tách biệt'),
        `Expected speaker-disjoint confirmation in thu-mau.export-split-summary, got: ${splitBannerText}`,
      );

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
        const btn = document.querySelector('[data-testid="thu-mau.export-btn"]') as HTMLElement | null;
        if (!btn) return 0;
        const prevTransition = btn.style.transition;
        btn.style.setProperty('transition', 'none', 'important');
        document.documentElement.dataset.theme = 'adult-dark';
        void btn.offsetHeight;
        try {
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
          return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
        } finally {
          delete document.documentElement.dataset.theme;
          btn.style.transition = prevTransition;
        }
      });
      assert.ok(
        tmDarkContrast >= 4.5,
        `Expected >= 4.5:1 WCAG AA contrast on /quan-tri/thu-mau export button in adult-dark, got ${tmDarkContrast.toFixed(2)}`,
      );
      let currentAdminStorageState = await adminCtx.storageState();
      await adminCtx.close();
      console.log(
        `[e2e:flow5] PASS — Recorded & uploaded 5 16kHz WAV samples across 3 anonymized speakers; 60/20/20 export verified (train=${exportManifest.countsBySplit.train}, val=${exportManifest.countsBySplit.val}, test=${exportManifest.countsBySplit.test}, speakerDisjointVerified=true).`,
      );

      const flow6States = await runFlow6IosMicrophoneAndMultiContainerGate({
        browser,
        db,
        collectors,
        laWavBytes,
        capturedAuthToken,
        northChildId: northChild.id,
        child78Id: child78Row.id,
        initialGuardianStorageState: currentGuardianStorageState,
        initialAdminStorageState: currentAdminStorageState,
        createdVoiceSampleIds,
        createdVoiceSampleSpeakers,
      });

      await runFlow7WebkitRetinaAndIosFirstTapGate({
        browser,
        db,
        collectors,
        fmp4Base64: flow6States.fmp4Base64,
        northChildId: northChild.id,
        child78Id: child78Row.id,
        guardianStorageState: flow6States.guardianStorageState,
        adminStorageState: flow6States.adminStorageState,
        zoom200Audits,
      });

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
      // Final Zero-Error Gate: 0 HTTP 404, 0 HTTP 5xx, 0 console.error & 0 uncaught pageerror
      // =======================================================================
      assert.deepEqual(
        http404Errors,
        [],
        `HTTP 404 resource/API response(s) detected during E2E:\n${http404Errors.join('\n')}`,
      );
      assert.deepEqual(
        http5xxErrors,
        [],
        `HTTP 5xx server error(s) detected during E2E:\n${http5xxErrors.join('\n')}`,
      );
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
        webBase: WEB_BASE,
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
          flow1_parentOtpF5ReloginAndChildProfiles: 'PASS',
          flow2_hocFakeMicLiveOnnxLessonAndRepair: 'PASS',
          flow3_muaChuWordRain60fpsAndLiveOnnxQuick: 'PASS',
          flow4_phuHuynhProgressAndC4Guardrails: 'PASS',
          flow4b_plan10GroupsAndSpeechGamesHub: 'PASS',
          flow5_adminContentModerationAndThuMauExport: 'PASS',
          flow6_iphoneSafariWkWebViewAndMultiContainerAudio: 'PASS',
          flow7_webkitRetina3xAndMultiRoleFirstTapMic: 'PASS',
        },
        lcpMeasurements,
        tapTargetHeightsPx: tapTargetHeights,
        routesAuditedCount: a11yAudits.length,
        zoom200AuditsCount: zoom200Audits.length,
        keyboardTabAuditsCount: keyboardTabAudits.length,
        http404Count: http404Errors.length,
        http5xxCount: http5xxErrors.length,
        consoleErrorCount: consoleErrors.length,
        pageErrorCount: pageErrors.length,
      };
      await writeFile(
        join(CACHE_E2E_DIR, 'e2e-report.json'),
        JSON.stringify(summaryReport, null, 2) + '\n',
        'utf8',
      );
      console.log('\n[e2e] ALL 5 END-TO-END FLOWS + 13x3 A11Y (GUEST & AUTH) + LCP (< 2500 ms) + 0 404/5XX/CONSOLE ERRORS PASSED 100%!');
      console.log(JSON.stringify(summaryReport, null, 2));
    } catch (err) {
      console.error('[e2e:error]', err);
      throw err;
    } finally {
      await Promise.race([browser.close().catch(() => undefined), sleep(4_000)]);
      await rm(fakeMicWavPath, { force: true }).catch(() => undefined);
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
        const orphanE2eExercises = await db.exercise.findMany({
          where: {
            OR: [
              ...(createdExerciseIds.length > 0 ? [{ id: { in: createdExerciseIds } }] : []),
              { title: { contains: 'Kiểm duyệt E2E ' } },
            ],
          },
          select: { id: true },
        });
        const allE2eExerciseIds = [
          ...new Set([...createdExerciseIds, ...orphanE2eExercises.map(e => e.id)]),
        ];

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
          await db.reviewRevision.deleteMany({ where: { attempt: { childId: { in: allE2eChildIds } } } });
          await db.practiceAttempt.deleteMany({ where: { childId: { in: allE2eChildIds } } });
          await db.practiceSession.deleteMany({ where: { childId: { in: allE2eChildIds } } });
          await db.practicePlanRevision.deleteMany({ where: { childId: { in: allE2eChildIds } } });
          await db.practiceSchedule.deleteMany({ where: { childId: { in: allE2eChildIds } } });
          await db.stickerUnlock.deleteMany({ where: { childId: { in: allE2eChildIds } } });
          await db.gameSession.deleteMany({ where: { childId: { in: allE2eChildIds } } });
          await db.reviewItem.deleteMany({ where: { childId: { in: allE2eChildIds } } });
          await db.dailyProgress.deleteMany({ where: { childId: { in: allE2eChildIds } } });
          await db.auditEvent.deleteMany({ where: { childId: { in: allE2eChildIds } } });
          await db.consentEvent.deleteMany({ where: { childId: { in: allE2eChildIds } } });
          await db.childProfile.deleteMany({ where: { id: { in: allE2eChildIds } } });
        }
        if (allE2eExerciseIds.length > 0) {
          await db.reviewRevision.deleteMany({
            where: { attempt: { session: { exerciseId: { in: allE2eExerciseIds } } } },
          });
          await db.practiceAttempt.deleteMany({
            where: { session: { exerciseId: { in: allE2eExerciseIds } } },
          });
          await db.practiceSession.deleteMany({ where: { exerciseId: { in: allE2eExerciseIds } } });
          await db.reviewItem.deleteMany({ where: { exerciseId: { in: allE2eExerciseIds } } });
          await db.systemAuditEvent.deleteMany({ where: { targetId: { in: allE2eExerciseIds } } });
          await db.exercise.deleteMany({ where: { id: { in: allE2eExerciseIds } } });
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
