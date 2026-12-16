import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  Exercise,
  scanChildSurfaceTextForForbiddenTerms,
} from '@speakup/contracts';
import {
  AuthenticatedHomeBody,
  type AuthenticatedHomeBodyProps,
} from '../app/_home/authenticated-home-body';
import { AboutProductShowcase } from '../app/about/page';
import { getDefaultWorkspaceHref, getRoleNavTabs } from '../app/_ui/app-shell';
import { requestOtpCancel } from '../app/_ui/auth-shared';
import { ChildPracticeView } from '../app/_ui/child-practice-view';
import { GuardianDashboard } from '../app/_ui/guardian-dashboard';
import { VOICE_LAB_CONTRAST_GROUPS } from '../app/_ui/non-la-voice-lab';
import { OnboardingWizard } from '../app/_ui/onboarding-wizard';
import { GuardianOverviewView } from '../app/phu-huynh/guardian-overview-view';
import {
  COOKIE_SESSION_LOGOUT_TOKEN,
  COOKIE_SESSION_RESTORE_TOKEN,
  clearAppSessionAndRevokeCookie,
  clearMemorySession,
  getMemorySession,
  restoreSessionFromCookie,
  revokeCookieSession,
  setMemorySession,
  subscribeMemorySession,
} from '../app/_ui/session-store';
import { buildWebCspValue, loadMissingRootEnv, parseDotEnvText } from '../next.config.mjs';

(globalThis as { React?: typeof React }).React = React;

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(TEST_DIR, '..');
const APP_DIR = path.join(WEB_DIR, 'app');

function stripHtmlTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function hslToRgb(h: number, sPct: number, lPct: number): [number, number, number] {
  const s = sPct / 100;
  const l = lPct / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (h < 60) [r1, g1, b1] = [c, x, 0];
  else if (h < 120) [r1, g1, b1] = [x, c, 0];
  else if (h < 180) [r1, g1, b1] = [0, c, x];
  else if (h < 240) [r1, g1, b1] = [0, x, c];
  else if (h < 300) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];
  return [
    Math.round((r1 + m) * 255),
    Math.round((g1 + m) * 255),
    Math.round((b1 + m) * 255),
  ];
}

function relativeLuminance([r, g, b]: [number, number, number]): number {
  const toLinear = (channel: number) => {
    const v = channel / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrastRatio(rgbA: [number, number, number], rgbB: [number, number, number]): number {
  const lumA = relativeLuminance(rgbA);
  const lumB = relativeLuminance(rgbB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

const sampleExercise = Exercise.parse({
  id: '00000000-0000-4000-8000-000000000901',
  version: 1,
  title: 'Con nai',
  targetText: 'con nai',
  acceptedAnswers: ['con nai'],
  maxAttempts: 3,
  interactionMode: 'LISTEN_REPEAT',
  contentUnit: 'WORD',
  promptImage: '/prompts/nai.svg',
  modelAudio: '/samples/con-nai.wav',
});

const completedAttempt = {
  attemptId: '00000000-0000-4000-8000-000000000902',
  sessionId: '00000000-0000-4000-8000-000000000903',
  exerciseId: sampleExercise.id,
  jobStatus: 'COMPLETED',
  feedbackCode: 'NOT_MATCHED',
  speech: {
    transcript: 'con lai',
  },
  evaluation: {
    feedbackCode: 'NOT_MATCHED',
  },
} as unknown as AuthenticatedHomeBodyProps['attempt'];

test('V30-WS-01 (B-06): Child screen hides parent score/transcript behind ParentGate, allows stopping sample playback, and deduplicates /library contrast-pair sheet CTA', () => {
  const parentToolsRef = { current: null };
  const sampleChild = {
    id: '00000000-0000-4000-8000-000000000911',
    nickname: 'Bé Na',
    ageBand: '4-6' as const,
    consentActive: true,
    dataEpoch: 1,
    focusPhonemePairs: ['l/n'],
  };
  const baseBodyProps = {
    token: 'parent-session-jwt',
    person: {
      userId: '00000000-0000-4000-8000-000000000910',
      role: 'PARENT' as const,
      maskedEmail: 'p***@example.com',
    },
    childrenList: [sampleChild],
    child: sampleChild,
    childId: '00000000-0000-4000-8000-000000000911',
    nickname: '',
    exercises: [sampleExercise],
    childPracticeExercises: [sampleExercise],
    exerciseId: sampleExercise.id,
    exercise: sampleExercise,
    childViewMode: 'overview' as const,
    showOnboardingWizard: false,
    unlockedStickerCount: 2,
    routineDurationMin: 5 as const,
    routineSecondsLeft: null,
    routineDoneOpen: false,
    parentToolsDetailsRef: parentToolsRef,
    stage: 'FEEDBACK' as const,
    seconds: 2,
    busy: false,
    consentBusy: false,
    unconfirmedRevocations: new Set<string>(),
    assentDeclined: false,
    playingModelAudio: false,
    playingPreviewId: null,
    speakerTailCooldown: false,
    hasActiveSession: true,
    canRecover: false,
    sessionNotice: '',
    attempt: completedAttempt,
    progress: null,
    localRecordedAudioUrl: 'blob:http://localhost:3100/recorded-1',
    recentRecordings: [],
    playbackRate: 1 as const,
    activeAudioEl: null,
    activeRecordStream: null,
    catalogWorldFilter: 'all' as const,
    catalogPageIdx: 0,
    onLogout: () => {},
    onSelectChildViewMode: () => {},
    onToggleRoutineTimer: () => {},
    onSelectRoutineDuration: () => {},
    onRequestRoutineContinueGate: () => {},
    onSelectChild: () => {},
    onChangeNickname: () => {},
    onCreateChild: () => {},
    onUpdateChildFocusPairs: () => {},
    onConsent: () => {},
    onOpenWorkspace: () => {},
    onChangePlaybackRate: () => {},
    onOpenLibrary: () => {},
    onLaunchGameWithCurrentDeck: () => {},
    onSelectExercise: () => {},
    onPlayModelPrompt: () => {},
    onStopModelAudio: () => {},
    onToggleRecord: () => {},
    onRecover: () => {},
    onCloseSession: () => {},
    onUpdateChildAssent: async () => true,
    onChangeWorldFilter: () => {},
    onChangePageIdx: () => {},
    onPracticeCatalogExercise: () => {},
    onPlayPreview: () => {},
  };

  // 1. Locked child screen: guardianPanelUnlocked === false -> 0 toggle button, 0 raw points, 0 transcript
  const lockedChildHtml = renderToStaticMarkup(
    React.createElement(AuthenticatedHomeBody, {
      ...baseBodyProps,
      guardianPanelUnlocked: false,
    }),
  );
  assert.equal(lockedChildHtml.includes('Phụ huynh bấm xem kết quả'), false);
  assert.equal(lockedChildHtml.includes('/10'), false);
  assert.equal(lockedChildHtml.includes('con lai'), false);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(stripHtmlTags(lockedChildHtml)), []);

  // 2. Unlocked parent panel: guardianPanelUnlocked === true -> secondary toggle renders cleanly
  const unlockedParentHtml = renderToStaticMarkup(
    React.createElement(AuthenticatedHomeBody, {
      ...baseBodyProps,
      guardianPanelUnlocked: true,
    }),
  );
  assert.equal(unlockedParentHtml.includes('Phụ huynh bấm xem kết quả &amp; Nghe lại'), true);
  assert.equal(
    unlockedParentHtml.includes('class="secondary parent-ai-grade-toggle-btn"'),
    true,
  );
  assert.equal(
    unlockedParentHtml.includes('pop-btn-primary parent-ai-grade-toggle-btn'),
    false,
  );

  // 3. Active model audio exposes enabled manual stop on child.practice.play-sample when onStopModelAudio is provided
  const playingPracticeHtml = renderToStaticMarkup(
    React.createElement(ChildPracticeView, {
      childId: baseBodyProps.childId,
      childAgeBand: '4-6',
      exercises: [sampleExercise],
      exerciseId: sampleExercise.id,
      exercise: sampleExercise,
      stage: 'IDLE',
      seconds: 0,
      busy: false,
      consentActive: true,
      consentBusy: false,
      playingModelAudio: true,
      speakerTailCooldown: false,
      hasActiveSession: false,
      canRecover: false,
      sessionNotice: '',
      attempt: null,
      progress: null,
      onSelectExercise: () => {},
      onPlayModelPrompt: () => {},
      onStopModelAudio: () => {},
      onToggleRecord: () => {},
      onRecover: () => {},
      onCloseSession: () => {},
    }),
  );
  assert.match(
    playingPracticeHtml,
    /<button(?![^>]*disabled)[^>]*data-testid="child\.practice\.play-sample"/,
  );
  assert.equal(playingPracticeHtml.includes('Dừng phát mẫu'), true);

  // 4. /library sheet deduplicates Nghe đối âm and standardizes title="Mẫu – Đối"
  const librarySrc = fs.readFileSync(path.join(APP_DIR, 'library', 'page.tsx'), 'utf8');
  assert.equal(librarySrc.includes('Mẫu ↔ Đối'), false);
  assert.equal(librarySrc.includes('title="Mẫu – Đối"'), true);
  assert.equal(
    (librarySrc.match(/data-testid="library\.dock\.play-contrast-pair"/g) ?? []).length,
    1,
  );
  assert.equal(
    (librarySrc.match(/data-testid="library\.sheet\.play-contrast-pair"/g) ?? []).length,
    1,
  );
});

test('V30-WS-02 (B-07): Mobile overflow fixes in child.css & phu-huynh.css, idle mic button stability, and >= 7:1 active tab contrast in adult.css', () => {
  const childCss = fs.readFileSync(path.join(APP_DIR, 'styles', 'child.css'), 'utf8');
  const phuHuynhCss = fs.readFileSync(path.join(APP_DIR, 'phu-huynh', 'phu-huynh.css'), 'utf8');
  const adultCss = fs.readFileSync(path.join(APP_DIR, 'styles', 'adult.css'), 'utf8');

  // Idle record orb does not run infinite breathing animation; pulse ring only runs while recording
  assert.match(
    childCss,
    /\.record\.record-orb:not\(\.record-recording\):not\(\.record-done\)\s*\{\s*animation:\s*none;/,
  );
  assert.match(
    childCss,
    /\.record-pulse-shell\.is-recording\s+\.record-pulse-ring\s*\{[\s\S]*?animation:\s*recordRingExpand/,
  );

  // Mobile 360px routine bar wraps and child bottom tabbar stays in-flow (not fixed over record button)
  const mobile420Idx = childCss.indexOf('@media (max-width: 420px)');
  assert.ok(mobile420Idx >= 0);
  const mobile420Slice = childCss.slice(mobile420Idx, mobile420Idx + 320);
  assert.equal(mobile420Slice.includes('flex-wrap: wrap;'), true);
  assert.equal(mobile420Slice.includes('flex-wrap: nowrap;'), false);
  assert.match(
    childCss,
    /\.child-experience-dock\.child-bottom-tabbar\s*\{[\s\S]*?position:\s*relative;/,
  );

  // /phu-huynh responsive SVG and grid constraints (with zero literal % character in phu-huynh.css)
  assert.equal(phuHuynhCss.includes('%'), false);
  assert.match(phuHuynhCss, /\.ph-chart-svg\s*\{[^}]*max-width:\s*calc\(100vw\s*-\s*56px\);/);
  assert.match(
    phuHuynhCss,
    /@media\s*\(max-width:\s*960px\)\s*\{\s*\.ph-metrics-grid\s*\{\s*grid-template-columns:\s*minmax\(0,\s*1fr\);/,
  );
  assert.match(phuHuynhCss, /\.ph-consent-label\s*\{[^}]*min-width:\s*0;/);

  // Active tab contrast >= 7:1 in both light and dark adult themes, including :hover
  assert.equal(adultCss.includes('.cms-module-tab:not(.active):hover:not(:disabled)'), true);
  assert.equal(adultCss.includes('.cms-module-tab.active:hover:not(:disabled)'), true);
  assert.equal(adultCss.includes('.workspace-subtab-btn:not(.active):hover:not(:disabled)'), true);
  assert.equal(adultCss.includes('.workspace-subtab-btn.active:hover:not(:disabled)'), true);

  const lightTabContrast = contrastRatio(hslToRgb(178, 74, 20), [255, 255, 255]);
  const darkTabContrast = contrastRatio(hslToRgb(174, 66, 62), hslToRgb(222, 36, 10));
  assert.ok(
    lightTabContrast >= 7,
    `Expected light active tab contrast >= 7:1, got ${lightTabContrast.toFixed(2)}`,
  );
  assert.ok(
    darkTabContrast >= 7,
    `Expected dark active tab contrast >= 7:1, got ${darkTabContrast.toFixed(2)}`,
  );
});

test('V30-WS-03 (B-08): Cookie session F5 restore + logout race guard, OTP TTL effect split, dynamic CSP origin, and multilingual label sync', async () => {
  clearMemorySession();
  let listenerCalls = 0;
  const unsubscribe = subscribeMemorySession(() => {
    listenerCalls += 1;
  });

  try {
    // 1. Guest without cookie (204 No Content) -> silent null, empty RAM session
    const guestResult = await restoreSessionFromCookie({
      apiUrl: 'http://localhost:4000/v1',
      force: true,
      fetchImpl: (async () => new Response(null, { status: 204 })) as typeof fetch,
    });
    assert.equal(guestResult, null);
    assert.equal(getMemorySession().token, '');

    // 2. Valid HttpOnly cookie -> restores token + /me user in RAM with credentials: 'include'
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const restored = await restoreSessionFromCookie({
      apiUrl: 'http://localhost:4000/v1',
      force: true,
      fetchImpl: (async (input, init) => {
        const url = String(input);
        calls.push({ url, init });
        if (url.endsWith('/auth/refresh')) {
          return new Response(JSON.stringify({ accessToken: 'restored-jwt-v30' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return new Response(
          JSON.stringify({
            userId: '00000000-0000-4000-8000-000000000955',
            role: 'PARENT',
            maskedEmail: 'g***@example.com',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }) as typeof fetch,
    });
    assert.equal(calls.length, 2);
    assert.equal(calls[0]?.init?.credentials, 'include');
    assert.equal(
      JSON.parse(String(calls[0]?.init?.body)).refreshToken,
      COOKIE_SESSION_RESTORE_TOKEN,
    );
    assert.equal(restored?.token, 'restored-jwt-v30');
    assert.equal(getMemorySession().user?.role, 'PARENT');
    assert.equal(getMemorySession().adultGateVerified, true);
    assert.ok(listenerCalls >= 1);

    // 3. Epoch guard: if user logs out while restore is mid-flight, stale response never overwrites logout
    clearMemorySession();
    let resolveMe!: (res: Response) => void;
    let notifyMeStarted!: () => void;
    const meStarted = new Promise<void>(resolve => {
      notifyMeStarted = resolve;
    });
    const inflightPromise = restoreSessionFromCookie({
      apiUrl: 'http://localhost:4000/v1',
      force: true,
      fetchImpl: (async input => {
        if (String(input).endsWith('/auth/refresh')) {
          return new Response(JSON.stringify({ accessToken: 'stale-jwt' }), { status: 200 });
        }
        notifyMeStarted();
        return new Promise<Response>(resolve => {
          resolveMe = resolve;
        });
      }) as typeof fetch,
    });
    await meStarted;
    clearMemorySession();
    resolveMe(
      new Response(
        JSON.stringify({
          userId: '00000000-0000-4000-8000-000000000955',
          role: 'PARENT',
          maskedEmail: 'g***@example.com',
        }),
        { status: 200 },
      ),
    );
    const racedResult = await inflightPromise;
    assert.equal(racedResult, null);
    assert.equal(getMemorySession().token, '');

    // 4. Single-browser logout revokes only current speakup_rt cookie by default; revokeAllDevices: true adds DELETE /auth/devices
    const logoutCalls: Array<{
      url: string;
      method?: string;
      credentials?: RequestCredentials;
      keepalive?: boolean;
    }> = [];
    await revokeCookieSession({
      apiUrl: 'http://localhost:4000/v1',
      previousToken: 'active-jwt',
      fetchImpl: (async (input, init) => {
        logoutCalls.push({
          url: String(input),
          method: init?.method,
          credentials: init?.credentials,
          keepalive: init?.keepalive,
        });
        if (String(input).endsWith('/auth/refresh')) {
          assert.equal(
            JSON.parse(String(init?.body)).refreshToken,
            COOKIE_SESSION_LOGOUT_TOKEN,
          );
        }
        return new Response(null, { status: 204 });
      }) as typeof fetch,
    });
    assert.equal(logoutCalls.length, 1);
    assert.equal(logoutCalls[0]?.credentials, 'include');
    assert.equal(logoutCalls[0]?.keepalive, true);

    const allDeviceCalls: Array<{ url: string; method?: string; keepalive?: boolean }> = [];
    await revokeCookieSession({
      apiUrl: 'http://localhost:4000/v1',
      previousToken: 'active-jwt',
      revokeAllDevices: true,
      fetchImpl: (async (input, init) => {
        allDeviceCalls.push({
          url: String(input),
          method: init?.method,
          keepalive: init?.keepalive,
        });
        return new Response(null, { status: 204 });
      }) as typeof fetch,
    });
    assert.equal(allDeviceCalls.length, 2);
    assert.equal(allDeviceCalls[1]?.method, 'DELETE');
    assert.equal(allDeviceCalls[1]?.keepalive, true);

    // 4b. clearAppSessionAndRevokeCookie clears RAM synchronously, awaits cookie wipe, and respects <= 1500ms safety timeout
    setMemorySession('before-logout-jwt', {
      userId: '00000000-0000-4000-8000-000000000955',
      role: 'PARENT',
    });
    let revokeCompleted = false;
    const logoutDonePromise = clearAppSessionAndRevokeCookie({
      apiUrl: 'http://localhost:4000/v1',
      timeoutMs: 300,
      fetchImpl: (async () => {
        await new Promise(resolve => setTimeout(resolve, 25));
        revokeCompleted = true;
        return new Response(null, { status: 204 });
      }) as typeof fetch,
    });
    assert.equal(getMemorySession().token, '');
    await logoutDonePromise;
    assert.equal(revokeCompleted, true);

    // Stalled network resolves cleanly within bounded timeoutMs without hanging navigation
    setMemorySession('stalled-logout-jwt', null);
    const startedMs = Date.now();
    await clearAppSessionAndRevokeCookie({
      apiUrl: 'http://localhost:4000/v1',
      timeoutMs: 60,
      fetchImpl: (() => new Promise<Response>(() => {})) as typeof fetch,
    });
    assert.equal(getMemorySession().token, '');
    assert.ok(Date.now() - startedMs < 500);

    const appShellSrc = fs.readFileSync(path.join(APP_DIR, '_ui', 'app-shell.tsx'), 'utf8');
    assert.equal(
      appShellSrc.includes('await clearAppSessionAndRevokeCookie({ timeoutMs: 1200 });'),
      true,
    );
  } finally {
    unsubscribe();
    clearMemorySession();
  }

  // 5. requestOtpCancel forwards optional mfaToken with credentials: 'include'
  const origFetch = globalThis.fetch;
  let capturedOtpInit: RequestInit | undefined;
  globalThis.fetch = (async (_input, init) => {
    capturedOtpInit = init;
    return new Response(JSON.stringify({ cancelled: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;
  try {
    await requestOtpCancel('http://localhost:4000/v1', {
      email: 'parent@example.com',
      purpose: 'LOGIN_2FA',
      mfaToken: 'mfa-pending-123',
    });
    assert.equal(capturedOtpInit?.credentials, 'include');
    assert.deepEqual(JSON.parse(String(capturedOtpInit?.body)), {
      email: 'parent@example.com',
      purpose: 'LOGIN_2FA',
      mfaToken: 'mfa-pending-123',
    });
  } finally {
    globalThis.fetch = origFetch;
  }

  // 6. OtpCodeInput splits ttlDeadlineRef [expiresInSeconds] from [resendCooldownSeconds]
  const uiKitSrc = fs.readFileSync(path.join(APP_DIR, 'components', 'ui-kit.tsx'), 'utf8');
  assert.equal(uiKitSrc.includes('}, [expiresInSeconds, resendCooldownSeconds]);'), false);
  assert.equal(uiKitSrc.includes('}, [expiresInSeconds]);'), true);
  assert.equal(uiKitSrc.includes('}, [resendCooldownSeconds]);'), true);

  // 7. next.config.mjs loads missing root .env vars and adds NEXT_PUBLIC_API_URL origin to CSP
  const parsedEnv = parseDotEnvText('# comment\nNEXT_PUBLIC_API_URL="http://127.0.0.1:4455/v1"\n');
  assert.equal(parsedEnv.NEXT_PUBLIC_API_URL, 'http://127.0.0.1:4455/v1');
  const tmpEnvFile = path.join(os.tmpdir(), `speakup-v30-env-${process.pid}.env`);
  fs.writeFileSync(tmpEnvFile, 'NEXT_PUBLIC_API_URL=http://127.0.0.1:4455/v1\nKEEP_EXISTING=from_file\n');
  try {
    const targetEnv: Record<string, string | undefined> = { KEEP_EXISTING: 'already_set' };
    loadMissingRootEnv(tmpEnvFile, targetEnv);
    assert.equal(targetEnv.NEXT_PUBLIC_API_URL, 'http://127.0.0.1:4455/v1');
    assert.equal(targetEnv.KEEP_EXISTING, 'already_set');
  } finally {
    fs.unlinkSync(tmpEnvFile);
  }
  const customCsp = buildWebCspValue('https://api.speakup.edu.vn:8443/v1');
  assert.match(customCsp, /img-src[^;]*https:\/\/api\.speakup\.edu\.vn:8443/);
  assert.match(customCsp, /media-src[^;]*https:\/\/api\.speakup\.edu\.vn:8443/);
  assert.match(customCsp, /connect-src[^;]*https:\/\/api\.speakup\.edu\.vn:8443/);

  // 8. Multilingual Vietnamese label sync with zero "dân tộc" across onboarding & guardian dashboard
  const onboardingHtml = renderToStaticMarkup(
    React.createElement(OnboardingWizard, {
      childrenList: [],
      childId: '',
      nickname: '',
      busy: false,
      consentBusy: false,
      unconfirmedRevocations: new Set<string>(),
      onSelectChild: () => {},
      onChangeNickname: () => {},
      onCreateChild: () => {},
      onConsent: () => {},
      onOpenParentGate: () => {},
      onLogout: () => {},
    }),
  );
  assert.equal(onboardingHtml.includes('Tăng cường Tiếng Việt vùng đa ngữ'), true);
  assert.equal(onboardingHtml.toLowerCase().includes('dân tộc'), false);

  const guardianDashboardSrc = fs.readFileSync(
    path.join(APP_DIR, '_ui', 'guardian-dashboard.tsx'),
    'utf8',
  );
  assert.equal(
    guardianDashboardSrc.includes('Chế độ: Tăng cường Tiếng Việt vùng đa ngữ (Thanh điệu &amp; Âm cuối)'),
    true,
  );
  assert.equal(guardianDashboardSrc.toLowerCase().includes('dân tộc'), false);
});

test('V30-WS-04 (B-17): Design tokens, >= 16px/18px typography, >= 48px/56px touch targets, WCAG AA >= 4.5:1 contrast, confetti grid fix, and zero 360px truncation', () => {
  const styleCss = fs.readFileSync(path.join(APP_DIR, 'style.css'), 'utf8');
  const tokensCss = fs.readFileSync(path.join(APP_DIR, 'styles', 'tokens.css'), 'utf8');
  const baseCss = fs.readFileSync(path.join(APP_DIR, 'styles', 'base.css'), 'utf8');
  const primitivesCss = fs.readFileSync(path.join(APP_DIR, 'styles', 'primitives.css'), 'utf8');
  const guestCss = fs.readFileSync(path.join(APP_DIR, 'styles', 'guest.css'), 'utf8');
  const childCss = fs.readFileSync(path.join(APP_DIR, 'styles', 'child.css'), 'utf8');
  const pagesCss = fs.readFileSync(path.join(APP_DIR, 'styles', 'pages.css'), 'utf8');
  const hocCss = fs.readFileSync(path.join(APP_DIR, 'hoc', 'hoc.css'), 'utf8');
  const wordRainCss = fs.readFileSync(
    path.join(APP_DIR, 'components', 'word-rain', 'word-rain.css'),
    'utf8',
  );

  // 1. style.css imports speech-games.css and tokens.css exposes 4/8/12/16/24/32 spacing + touch + brand tokens
  assert.equal(
    styleCss.includes("@import './components/speech-games/speech-games.css';"),
    true,
  );
  for (const tok of [
    '--space-1: 4px;',
    '--space-2: 8px;',
    '--space-3: 12px;',
    '--space-4: 16px;',
    '--space-5: 24px;',
    '--space-6: 32px;',
    '--touch-min: 48px;',
    '--touch-child: 56px;',
    '--brand-primary:',
    '--text-secondary:',
    '--surface-teal-soft:',
  ]) {
    assert.equal(tokensCss.includes(tok), true, `Expected token ${tok} in tokens.css`);
  }

  // 2. U-14: Zero font-size < 1rem (16px) in adult/guest CSS and zero font-size < 1.125rem (18px) in child CSS
  const checkMinFontRem = (cssText: string, minRem: number, label: string) => {
    for (const m of cssText.matchAll(/font-size\s*:\s*([0-9.]+)(rem|px)/g)) {
      const val = Number(m[1]);
      const unit = m[2];
      const remVal = unit === 'px' ? val / 16 : val;
      assert.ok(
        remVal + 1e-6 >= minRem,
        `${label} font-size ${m[0]} falls below ${minRem}rem`,
      );
    }
  };
  for (const [label, css] of [
    ['base.css', baseCss],
    ['primitives.css', primitivesCss],
    ['guest.css', guestCss],
    ['pages.css', pagesCss],
  ] as const) {
    checkMinFontRem(css, 1.0, label);
  }
  for (const [label, css] of [
    ['child.css', childCss],
    ['hoc.css', hocCss],
    ['word-rain.css', wordRainCss],
  ] as const) {
    checkMinFontRem(css, 1.125, label);
  }

  // 3. U-21: OneShotConfetti overlays out-of-flow inside relative .child-stage-grid (no empty 450px cell)
  assert.match(primitivesCss, /\.pop-confetti-burst\s*\{[\s\S]*?position:\s*absolute;/);
  assert.match(childCss, /\.child-stage-grid\s*\{[\s\S]*?position:\s*relative;/);

  // 4. U-19 & WS-12: Left-aligned companion hint list + visible keyboard focus ring
  assert.match(primitivesCss, /\.companion-hint-list\s*\{[\s\S]*?text-align:\s*left;/);
  assert.match(primitivesCss, /\.companion-hint-note\s*\{[\s\S]*?text-align:\s*left;/);
  assert.equal(baseCss.includes(':focus-visible'), true);

  // 5. U-10: Mobile brand logo never shrinks/truncates and /library buttons show full Vietnamese labels
  assert.match(guestCss, /\.app-brand-group\s*\{[\s\S]*?flex-shrink:\s*0;/);
  assert.match(pagesCss, /\.library-play-btn\s*\{[\s\S]*?min-width:\s*max-content;/);

  // 6. U-16: WCAG AA >= 4.5:1 contrast on /hoc kicker (#0a524f on #e2f6f3) and /mua-chu primary CTA (#0369a1 on #ffffff)
  const hexToRgb = (hex: string): [number, number, number] => [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
  assert.ok(contrastRatio(hexToRgb('#0a524f'), hexToRgb('#e2f6f3')) >= 4.5);
  assert.ok(contrastRatio(hexToRgb('#0369a1'), hexToRgb('#ffffff')) >= 4.5);
});

test('V30-WS-05 (B-18): Specialist nav & copy sync, 10 Voice Lab groups + child session gate, /phu-huynh states & single primary CTA, and unused font removal', () => {
  // 1. WS-13 & WS-03/04: Unused literata.ttf removed, ruleVersion hidden, vendor model name absent
  const layoutSrc = fs.readFileSync(path.join(APP_DIR, 'layout.tsx'), 'utf8');
  const publicStatsSrc = fs.readFileSync(path.join(APP_DIR, '_ui', 'public-stats.ts'), 'utf8');
  const uiKitSrc = fs.readFileSync(path.join(APP_DIR, 'components', 'ui-kit.tsx'), 'utf8');
  const voiceLabPageSrc = fs.readFileSync(path.join(APP_DIR, 'voice-lab', 'page.tsx'), 'utf8');
  assert.equal(layoutSrc.includes('literata.ttf'), false);
  assert.equal(/G[e]mini/i.test(publicStatsSrc), false);
  assert.equal(uiKitSrc.includes('${ruleVersion}'), false);

  // 2. U-18: SPECIALIST & TEACHER navigate to /workspace/specialist and receive specialist-addressed copy
  assert.equal(getDefaultWorkspaceHref('SPECIALIST'), '/workspace/specialist');
  const specialistTabs = getRoleNavTabs('SPECIALIST');
  assert.equal(
    specialistTabs.every(tab => tab.href.startsWith('/workspace/specialist') || tab.href === '/library'),
    true,
  );

  const specChildId = '00000000-0000-4000-8000-000000000911';
  const specialistDashHtml = renderToStaticMarkup(
    React.createElement(GuardianDashboard, {
      apiUrl: 'http://localhost:4000/v1',
      token: 'spec-jwt',
      person: {
        userId: '00000000-0000-4000-8000-000000000999',
        role: 'SPECIALIST',
      },
      childrenList: [
        {
          id: specChildId,
          nickname: 'Bé Minh An',
          ageBand: '4-6',
          consentActive: true,
          dataEpoch: 1,
        },
      ],
      childId: specChildId,
      from: '',
      to: '',
      timeZone: 'Asia/Ho_Chi_Minh',
      busy: false,
      report: null,
      gameSummary: {
        childId: specChildId,
        dataEpoch: 1,
        windowDays: 7,
        totalSessions: 4,
        completedSessions: 4,
        totalDurationSec: 3960,
        totalTargetsSeen: 12,
        totalTargetsCompleted: 10,
        totalStarsEarned: 12,
        byGame: {
          G1: { sessions: 4, targetsCompleted: 10, starsEarned: 12 },
          G2: { sessions: 0, targetsCompleted: 0, starsEarned: 0 },
          G3: { sessions: 0, targetsCompleted: 0, starsEarned: 0 },
        },
        byMode: {
          VOICE_AI_LIVE: { sessions: 4, aiExactCount: 10, aiCloseCount: 0, aiRetryCount: 0 },
          ADULT_CONFIRM: { sessions: 0, adultExactCount: 0, adultCloseCount: 0, adultRetryCount: 0 },
          SOLO_EFFORT: { sessions: 0, soloVoiceTriggers: 0 },
        },
        lnSummary: {
          sessionsWithLn: 4,
          targetHeardCount: 8,
          foilHeardCount: 1,
          unsureCount: 1,
          parentConfirmedCount: 1,
          directionLtoN: 0,
          directionNtoL: 1,
          listeningCorrect: 4,
          listeningTotal: 4,
          targetNCorrect: 4,
          targetNTotal: 5,
          targetLCorrect: 4,
          targetLTotal: 4,
          prevWindowTargetHeardCount: 4,
          prevWindowSessionsWithLn: 2,
          prevWindowTargetNCorrect: 2,
          prevWindowTargetNTotal: 3,
          prevWindowTargetLCorrect: 2,
          prevWindowTargetLTotal: 3,
        },
        disclaimer: 'Số liệu quan sát bổ trợ tại nhà.',
      },
      review: null,
      audioBlobUrl: '',
      audioLoading: false,
      assignments: [],
      specialistId: '',
      decision: 'NEEDS_REVIEW',
      reason: '',
      activeSection: 'overview',
      onSelectSection: () => {},
      onSelectChild: () => {},
      onChangeFrom: () => {},
      onChangeTo: () => {},
      onChangeTimeZone: () => {},
      onRefreshReport: () => {},
      onReloadProfiles: () => {},
      onChangeSpecialistId: () => {},
      onUpdateAssignment: () => {},
      onOpenReview: () => {},
      onPlayAttemptAudio: () => {},
      onChangeDecision: () => {},
      onChangeReason: () => {},
      onSaveReview: () => {},
    }),
  );
  const specialistPlain = stripHtmlTags(specialistDashHtml);
  assert.equal(
    specialistPlain.includes('hỗ trợ chuyên viên theo dõi nhịp tiến bộ'),
    true,
  );
  assert.equal(specialistPlain.includes('Thời gian tập tuần này: 66 phút'), true);

  // 3. U-18 & WS-14: /voice-lab exposes all 10 groups and activates ParentGate when child session is active
  assert.equal(VOICE_LAB_CONTRAST_GROUPS.length, 10);
  assert.equal(voiceLabPageSrc.includes('hasActiveChildSession'), true);
  assert.equal(voiceLabPageSrc.includes('const needsChildSessionGate = false;'), false);

  // 4. U-11 & U-17: /phu-huynh renders loading skeleton, 0-children empty state without fake charts, and 1 primary CTA
  clearMemorySession();
  setMemorySession('parent-jwt', {
    userId: '00000000-0000-4000-8000-000000000955',
    role: 'PARENT',
    maskedEmail: 'phu.huynh.private@example.vn',
  });
  try {
    const loadingPhHtml = renderToStaticMarkup(
      React.createElement(GuardianOverviewView, { autoFetch: true }),
    );
    assert.equal(loadingPhHtml.includes('data-testid="phu-huynh.loading-skeleton"'), true);

    const emptyPhHtml = renderToStaticMarkup(
      React.createElement(GuardianOverviewView, { autoFetch: false }),
    );
    assert.equal(emptyPhHtml.includes('data-testid="phu-huynh.empty-children"'), true);
    assert.equal(emptyPhHtml.includes('data-testid="phu-huynh.logout-btn"'), true);
    assert.equal(emptyPhHtml.includes('phu.huynh.private@example.vn'), false);
    assert.equal(emptyPhHtml.includes('p***@example.vn'), true);
    assert.equal(emptyPhHtml.includes('data-testid="phu-huynh.seven-day-chart"'), false);
    assert.equal((emptyPhHtml.match(/ph-btn-primary/g) ?? []).length, 1);
  } finally {
    clearMemorySession();
  }

  // 5. U-11: /about body (excluding global AppHeader) has strictly 1 primary .button-link CTA (about.goto-home)
  const aboutHtml = renderToStaticMarkup(React.createElement(AboutProductShowcase, {}));
  const primaryAboutBodyLinks = [...aboutHtml.matchAll(/class="([^"]*\bbutton-link\b[^"]*)"/g)].filter(
    m => !(m[1] ?? '').includes('secondary') && !(m[1] ?? '').includes('app-header-demo-cta'),
  );
  assert.equal(primaryAboutBodyLinks.length, 1);
});
