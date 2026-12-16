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
import { requestOtpCancel } from '../app/_ui/auth-shared';
import { ChildPracticeView } from '../app/_ui/child-practice-view';
import { OnboardingWizard } from '../app/_ui/onboarding-wizard';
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

    // 4. Explicit cookie logout revocation sends COOKIE_SESSION_LOGOUT_TOKEN + DELETE /auth/devices with keepalive: true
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
    assert.equal(logoutCalls.length, 2);
    assert.equal(logoutCalls[0]?.credentials, 'include');
    assert.equal(logoutCalls[0]?.keepalive, true);
    assert.equal(logoutCalls[1]?.method, 'DELETE');
    assert.equal(logoutCalls[1]?.keepalive, true);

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
