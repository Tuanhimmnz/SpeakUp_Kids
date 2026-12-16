import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ExerciseSnapshot } from '@speakup/contracts';
import { buildWebCspValue } from '../next.config.mjs';
import { GUEST_QUICK_TRY_GROUPS } from '../app/_home/guest-quick-try-data';
import { AuthenticatedHomeBody } from '../app/_home/authenticated-home-body';
import { GuestLandingSections } from '../app/_home/guest-landing-sections';
import { IosInAppMicBanner, detectIosEmbeddedWebView } from '../app/_ui/app-shell';
import {
  canRunnerAccessMicrophone,
  scoreRunnerSpeechChunk,
} from '../app/components/speech-games/nonla-runner-arcade';
import { createSyntheticMono16kWavBlob } from '../app/components/word-rain/word-rain-audio';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(TEST_DIR, '..');
const APP_DIR = path.join(WEB_DIR, 'app');
const PUBLIC_FONTS_DIR = path.join(WEB_DIR, 'public', 'fonts');

const SAMPLE_EXERCISES: ExerciseSnapshot[] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    title: 'Nón lá',
    targetText: 'nón lá',
    minimalPairText: 'lón lá',
    acceptedAnswers: ['nón lá'],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    maxAttempts: 3,
    phonologicalPair: 'l/n',
    version: 1,
    promptImage: '/illustrations/items/non-la.svg',
    modelAudio: '/audio/curated-vi/hoa.wav',
  },
];

test('V33-I02-01: layout.tsx embeds self-hosted static Vietnamese WOFF2 weights (Be Vietnam Pro 400..800 + Nunito 600..900) matching CSP font-src self', () => {
  const layoutSrc = fs.readFileSync(path.join(APP_DIR, 'layout.tsx'), 'utf8');
  assert.equal(layoutSrc.includes('./fonts/nunito.ttf'), false, 'Variable nunito.ttf must not be loaded');
  assert.equal(layoutSrc.includes('literata.ttf'), false);
  assert.equal(layoutSrc.includes('fonts.googleapis.com'), false);
  assert.equal(layoutSrc.includes('fonts.gstatic.com'), false);
  assert.equal(layoutSrc.includes("viewportFit: 'cover'"), true);
  assert.equal(layoutSrc.includes("variable: '--font-body'"), true);
  assert.equal(layoutSrc.includes("variable: '--font-display'"), true);

  const expectedFonts = [
    'be-vietnam-pro-vi-400.woff2',
    'be-vietnam-pro-vi-500.woff2',
    'be-vietnam-pro-vi-600.woff2',
    'be-vietnam-pro-vi-700.woff2',
    'be-vietnam-pro-vi-800.woff2',
    'nunito-vi-600.woff2',
    'nunito-vi-700.woff2',
    'nunito-vi-800.woff2',
    'nunito-vi-900.woff2',
  ];

  for (const fileName of expectedFonts) {
    assert.equal(layoutSrc.includes(`../public/fonts/${fileName}`), true, `layout.tsx must reference ${fileName}`);
    const fontPath = path.join(PUBLIC_FONTS_DIR, fileName);
    assert.equal(fs.existsSync(fontPath), true, `Missing static WOFF2 font ${fileName}`);
    const buf = fs.readFileSync(fontPath);
    assert.equal(buf.subarray(0, 4).toString('latin1'), 'wOF2', `${fileName} must have valid wOF2 binary header`);
    assert.ok(buf.byteLength > 30_000, `${fileName} must include full latin + vietnamese glyph outlines`);
  }

  const csp = buildWebCspValue('https://speakup.160-250-133-168.sslip.io/v1');
  assert.equal(csp.includes("font-src 'self' data:"), true);
});

test('V33-I03-01: iPhone mobile CSS enforces 1-row solid opaque header, zero card/pill link underlines, above-the-fold ordering, and zero /phu-huynh overflow', () => {
  const baseCss = fs.readFileSync(path.join(APP_DIR, 'styles', 'base.css'), 'utf8');
  const guestCss = fs.readFileSync(path.join(APP_DIR, 'styles', 'guest.css'), 'utf8');
  const childCss = fs.readFileSync(path.join(APP_DIR, 'styles', 'child.css'), 'utf8');
  const pagesCss = fs.readFileSync(path.join(APP_DIR, 'styles', 'pages.css'), 'utf8');
  const hocCss = fs.readFileSync(path.join(APP_DIR, 'hoc', 'hoc.css'), 'utf8');
  const phuHuynhCss = fs.readFileSync(path.join(APP_DIR, 'phu-huynh', 'phu-huynh.css'), 'utf8');
  const speechGamesCss = fs.readFileSync(
    path.join(APP_DIR, 'components', 'speech-games', 'speech-games.css'),
    'utf8',
  );

  // 1) Solid opaque header without backdrop-filter blur bleed, locked to 1 row on mobile
  assert.match(
    guestCss,
    /\.app-shell-top\s*\{[\s\S]*?background:\s*var\(--surface-panel\);[\s\S]*?backdrop-filter:\s*none;/,
  );
  assert.match(guestCss, /@media\s*\(max-width:\s*768px\)\s*\{[\s\S]*?\.app-header-inner\s*\{\s*flex-wrap:\s*nowrap;/);

  // 2) Link card/pill buttons have explicit text-decoration: none
  for (const cls of ['a.secondary', 'a.child-dock-pill', 'a.child-daily-routine-btn', 'a.guest-voice-shuffle-btn']) {
    assert.equal(baseCss.includes(cls), true, `Expected ${cls} underline reset in base.css`);
  }

  // 3) Child dock is 1-row horizontal strip on mobile, stepper stays 2x2 at <= 480px, record orb >= 96x96px
  assert.match(
    childCss,
    /\.child-experience-dock\.child-bottom-tabbar\s*\{[\s\S]*?position:\s*relative;[\s\S]*?display:\s*flex;[\s\S]*?flex-wrap:\s*nowrap;/,
  );
  assert.equal(childCss.includes('width: 82px;'), false, 'Record orb must stay >= 96x96px across mobile breakpoints');

  // 4) /hoc, /voice-lab, /mua-chu, /non-la-jump compact mobile rules & 0 '%' in hoc.css / phu-huynh.css
  const wordRainCss = fs.readFileSync(
    path.join(APP_DIR, 'components', 'word-rain', 'word-rain.css'),
    'utf8',
  );
  assert.equal(hocCss.includes('%'), false);
  assert.equal(/display\s*:\s*none/i.test(hocCss), false);
  assert.ok(hocCss.split(/\r?\n/).length < 350);
  assert.match(hocCss, /\.hoc-profile-switcher\s*\{[^}]*max-width:\s*none;\s*width:\s*max-content;/);
  assert.match(hocCss, /\.hoc-profile-tab\s*\{\s*flex-shrink:\s*0;\s*white-space:\s*nowrap;/);
  assert.match(hocCss, /\.hoc-daily-path:has\(\.hoc-player-card\)\s*>\s*\.hoc-top-strip\s*\{\s*order:\s*3;\s*\}/);
  assert.equal(phuHuynhCss.includes('%'), false);
  assert.match(phuHuynhCss, /\.ph-route-root\s*\{[^}]*overflow-x:\s*clip;/);
  assert.match(pagesCss, /\.voice-lab-recorder-bar\s*\{\s*order:\s*4;/);
  assert.match(wordRainCss, /\.wr-consent-banner\s*\{\s*order:\s*5;/);
  assert.match(speechGamesCss, /\.nlr-controls-dock\s*\{\s*order:\s*4;/);
  assert.match(speechGamesCss, /\.nlr-controls-dock\s+\.nlr-action-buttons\s*\{\s*order:\s*-1;/);
  assert.ok(
    guestCss.lastIndexOf('.home-hero-visual {\n    display: none;') >
      guestCss.indexOf('.home-hero-visual {\n  position: relative;\n  display: flex;'),
    'Mobile .home-hero-visual display:none must appear after base .home-hero-visual display:flex in cascade',
  );
  assert.match(childCss, /\.child-routine-bar:not\(:has\(details\[open\]\)\)\s*\{[\s\S]*?flex-wrap:\s*nowrap;/);
});

test('V33-I01-01: TSX views unlock 1-tap mic for ADMIN (!childId) & Guest, preserve Flow 4B child consent with 1-tap enable CTA, and guide Zalo/Messenger WebViews to Safari', async () => {
  // 1) Zalo / Messenger iOS WebView detection & Safari guidance banner
  assert.deepEqual(
    detectIosEmbeddedWebView(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Zalo/24.06',
    ),
    { isEmbedded: true, appLabel: 'Zalo' },
  );
  assert.deepEqual(
    detectIosEmbeddedWebView(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1',
    ),
    { isEmbedded: false, appLabel: null },
  );
  const zaloBannerHtml = renderToStaticMarkup(
    React.createElement(IosInAppMicBanner, {
      forceUserAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Zalo/24.06',
    }),
  );
  assert.equal(zaloBannerHtml.includes('data-testid="ios.inapp.mic-banner"'), true);
  assert.equal(zaloBannerHtml.includes('Safari'), true);
  assert.equal(zaloBannerHtml.includes('data-testid="ios.inapp.test-mic-btn"'), true);

  // 2) Guest Home / places 1-tap direct mic button (home.voice-deck.try-ln-mic) above benefits & auth form
  const guestHomeHtml = renderToStaticMarkup(
    React.createElement(GuestLandingSections, {
      apiUrl: 'http://localhost:4000/v1',
      exercises: SAMPLE_EXERCISES,
      exerciseId: SAMPLE_EXERCISES[0]!.id,
      exercise: SAMPLE_EXERCISES[0],
      playingModelAudio: false,
      playingPreviewId: null,
      playbackRate: 1,
      homeQuickTryGroup: GUEST_QUICK_TRY_GROUPS[0]!.slug,
      playableHeroDeck: SAMPLE_EXERCISES,
      activeQuickTryGroupMeta: GUEST_QUICK_TRY_GROUPS[0]!,
      onGuestHeroStart: () => {},
      onRevealLogin: () => {},
      onAuthenticated: () => {},
      onChangeQuickTryGroup: () => {},
      onShuffleDeck: () => {},
      onSelectExercise: () => {},
      onPlayExercise: () => {},
    }),
  );
  const guestMicPos = guestHomeHtml.indexOf('data-testid="home.voice-deck.try-ln-mic"');
  const guestAuthPos = guestHomeHtml.indexOf('data-testid="home.auth.panel"');
  assert.ok(guestMicPos > 0 && guestMicPos < guestAuthPos, 'Guest mic button must appear above auth section');
  assert.match(guestHomeHtml, /<button[^>]*data-testid="home\.voice-deck\.try-ln-mic"/);

  // 3) ADMIN (!childId) on / renders unlocked child.practice.record-btn AND child.dock.games
  const baseHomeProps = {
    token: 'admin-jwt',
    person: { userId: '00000000-0000-4000-8000-000000000001', role: 'ADMIN' as const },
    childrenList: [],
    child: undefined,
    childId: '',
    nickname: '',
    exercises: SAMPLE_EXERCISES,
    childPracticeExercises: SAMPLE_EXERCISES,
    exerciseId: SAMPLE_EXERCISES[0]!.id,
    exercise: SAMPLE_EXERCISES[0],
    childViewMode: 'overview' as const,
    showOnboardingWizard: false,
    guardianPanelUnlocked: false,
    unlockedStickerCount: 0,
    routineDurationMin: 10 as const,
    routineSecondsLeft: null,
    routineDoneOpen: false,
    parentToolsDetailsRef: { current: null },
    stage: 'IDLE',
    seconds: 0,
    busy: false,
    consentBusy: false,
    unconfirmedRevocations: new Set<string>(),
    assentDeclined: false,
    playingModelAudio: false,
    playingPreviewId: null,
    speakerTailCooldown: false,
    hasActiveSession: false,
    canRecover: false,
    sessionNotice: '',
    attempt: null,
    progress: null,
    localRecordedAudioUrl: null,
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
  const adminHomeHtml = renderToStaticMarkup(React.createElement(AuthenticatedHomeBody, baseHomeProps));
  assert.equal(adminHomeHtml.includes('data-testid="child.dock.games"'), true);
  const adminRecTag = adminHomeHtml.match(/<button[^>]*data-testid="child\.practice\.record-btn"[^>]*>/)?.[0] ?? '';
  assert.equal(/\sdisabled(?:=|>|\s)/.test(adminRecTag), false, 'ADMIN record button must not be disabled');

  // 4) PARENT with unconsented child (consentActive=false) keeps record button disabled & shows 1-tap enable CTA
  const unconsentedChild = {
    id: '00000000-0000-4000-8000-000000000222',
    nickname: 'Bé An',
    ageBand: '4-6' as const,
    consentActive: false,
    dataEpoch: 1,
  };
  const unconsentedParentHtml = renderToStaticMarkup(
    React.createElement(AuthenticatedHomeBody, {
      ...baseHomeProps,
      person: { userId: '00000000-0000-4000-8000-000000000002', role: 'PARENT' as const },
      childrenList: [unconsentedChild],
      child: unconsentedChild,
      childId: unconsentedChild.id,
      showOnboardingWizard: true,
    }),
  );
  const unconsentedRecTag =
    unconsentedParentHtml.match(/<button[^>]*data-testid="child\.practice\.record-btn"[^>]*>/)?.[0] ?? '';
  assert.equal(/\sdisabled(?:=|>|\s)/.test(unconsentedRecTag), true);
  assert.equal(unconsentedParentHtml.includes('data-testid="child.practice.enable-consent-btn"'), true);

  // 5) NonLaRunnerArcade allowAdultTrial scores ADMIN (!childId) via /voice-lab/transcribe with X-Prefer-Calibrated-Onnx: 1
  assert.equal(
    canRunnerAccessMicrophone({ authToken: 'admin-jwt', childId: '', allowAdultTrial: true }),
    true,
  );
  assert.equal(
    canRunnerAccessMicrophone({ authToken: 'parent-jwt', childId: unconsentedChild.id, consentActive: false, allowAdultTrial: false }),
    false,
  );
  let postedUrl = '';
  let postedHeaders: Record<string, string> = {};
  const adminRunnerRes = await scoreRunnerSpeechChunk({
    apiUrl: 'http://localhost:4000/v1',
    authToken: 'admin-jwt',
    childId: '',
    allowAdultTrial: true,
    wavBlob: createSyntheticMono16kWavBlob(240, 220),
    isFinal: true,
    requiredPhrase: 'Nón lá',
    foilPhrase: 'Lón lá',
    fetchImpl: (async (url, init) => {
      postedUrl = String(url);
      postedHeaders = (init?.headers ?? {}) as Record<string, string>;
      return new Response(
        JSON.stringify({ rawTranscript: 'nón lá', focusVerdict: 'TARGET_HEARD', prefixSpokenCount: 2 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch,
  });
  assert.equal(adminRunnerRes.blocked, false);
  assert.equal(adminRunnerRes.focusVerdict, 'TARGET_HEARD');
  assert.equal(postedUrl, 'http://localhost:4000/voice-lab/transcribe');
  assert.equal(postedHeaders['X-Prefer-Calibrated-Onnx'], '1');
  assert.equal(typeof postedHeaders['X-Candidates'], 'string');
});
