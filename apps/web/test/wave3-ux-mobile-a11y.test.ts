import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  ChildResponse,
  DailyPathResponse,
  Exercise,
  auditTextForOutdatedVnLegalCitations,
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
} from '@speakup/contracts';
import { ChildToolbarAndRoutine } from '../app/_home/child-toolbar-and-routine';
import { GuestLandingSections } from '../app/_home/guest-landing-sections';
import { GUEST_QUICK_TRY_GROUPS } from '../app/_home/guest-quick-try-data';
import { resolveApiBaseUrl } from '../app/_ui/api-url';
import { AdultWorkspaceView } from '../app/_ui/adult-workspace-view';
import { resolveMediaHref } from '../app/_ui/media-url';
import { NonLaVoiceLab } from '../app/_ui/non-la-voice-lab';
import { OnboardingWizard } from '../app/_ui/onboarding-wizard';
import { PUBLIC_CONTENT_STATS } from '../app/_ui/public-stats';
import {
  clearAppSession,
  getActiveChildId,
  setActiveChildId,
  setAppSession,
} from '../app/_ui/session-store';
import { inferSmartLibraryFiltersLocal } from '../app/_ui/vietnamese-voice-catalog';
import { AboutProductShowcase } from '../app/about/page';
import { SpeechGamesHub } from '../app/components/speech-games/hub';
import { NonLaRunnerArcade } from '../app/components/speech-games/nonla-runner-arcade';
import {
  WORD_RAIN_LEXICON,
  createSyntheticMono16kWavBlob,
  createWordRainFallingCard,
  scoreWordRainUtteranceWav,
  submitWordRainDailyTurn,
} from '../app/components/word-rain';
import { DailyLessonPlayer } from '../app/hoc/daily-lesson-player';
import {
  buildFallbackDailyPath,
  focusOrPrependExerciseInPath,
  selectFallbackUnitLesson,
} from '../app/hoc/hoc-preview-data';
import { SyllableColorFeedback } from '../app/hoc/syllable-color-feedback';
import { VoiceLibraryShowcase } from '../app/library/page';
import { extractWordRainFocusGroups } from '../app/mua-chu/page';
import {
  confirmUnclearAttempt,
  updateGuardianChildConsent,
} from '../app/phu-huynh/guardian-api';
import {
  buildPhonemeRows,
  buildSevenDayPracticeBars,
  getTodayHoChiMinhIso,
} from '../app/phu-huynh/guardian-overview-helpers';
import { GuardianOverviewView } from '../app/phu-huynh/guardian-overview-view';
import { VoiceSampleStudio } from '../app/quan-tri/thu-mau/voice-sample-studio';
import {
  STUDIO_READING_KINDS,
  formatStudioPairGroupVi,
  formatStudioReadingKindVi,
} from '../app/quan-tri/thu-mau/word-pairs-catalog';
import SpecialistWorkspacePage from '../app/workspace/specialist/page';

(globalThis as Record<string, unknown>).React = React;

const APP_DIR = path.resolve(process.cwd(), 'apps', 'web', 'app');

function stripHtmlTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

test('W3-01: resolveApiBaseUrl normalizes empty, relative, and host URLs; resolveMediaHref blocks mixed-content http://localhost:4000 on https:', () => {
  assert.equal(resolveApiBaseUrl(), 'http://localhost:4000/v1');
  assert.equal(resolveApiBaseUrl(''), 'http://localhost:4000/v1');
  assert.equal(resolveApiBaseUrl('   '), 'http://localhost:4000/v1');
  assert.equal(resolveApiBaseUrl('/v1'), '/v1');
  assert.equal(resolveApiBaseUrl('/v1/'), '/v1');
  assert.equal(resolveApiBaseUrl('https://host'), 'https://host/v1');
  assert.equal(resolveApiBaseUrl('https://host/v1/'), 'https://host/v1');

  const g = globalThis as unknown as { window?: Record<string, unknown> };
  const prevWin = g.window;
  g.window = {
    location: {
      protocol: 'https:',
      origin: 'https://speakup.edu.vn',
    },
  };
  try {
    assert.equal(
      resolveMediaHref('http://localhost:4000/v1', '/v1/attempts/att-1/audio'),
      '/v1/attempts/att-1/audio',
    );
    assert.equal(
      resolveMediaHref('http://localhost:4000/v1', 'http://localhost:4000/audio/curated-vi/meo.wav'),
      '/audio/curated-vi/meo.wav',
    );
    assert.equal(
      resolveMediaHref(
        'http://localhost:4000/v1',
        'http://localhost:4000/illustrations/items/con-meo.svg',
      ),
      '/illustrations/items/con-meo.svg',
    );
    assert.equal(
      resolveMediaHref('http://localhost:4000/v1', 'http://localhost:4000/v1/attempts/att-1/audio'),
      '/v1/attempts/att-1/audio',
    );
    assert.equal(
      resolveMediaHref('http://localhost:4000/v1', 'http://localhost:4000/illustrations/../secret.svg'),
      '',
    );
  } finally {
    if (prevWin === undefined) delete g.window;
    else g.window = prevWin;
  }
});

test('W3-02: activeChildId stays strictly in memory (zero sessionStorage/localStorage writes), ETHNIC_MINORITY prioritizes tone & final_coda in WordRain, and child sessions never send spoofed X-Adult-Voice-Consent', async () => {
  const sessionStoreMap = new Map<string, string>();
  const localStoreMap = new Map<string, string>();
  const g = globalThis as unknown as { window?: Record<string, unknown> };
  const prevWin = g.window;
  g.window = {
    sessionStorage: {
      getItem: (k: string) => sessionStoreMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        sessionStoreMap.set(k, v);
      },
      removeItem: (k: string) => {
        sessionStoreMap.delete(k);
      },
    },
    localStorage: {
      getItem: (k: string) => localStoreMap.get(k) ?? null,
      setItem: (k: string, v: string) => {
        localStoreMap.set(k, v);
      },
      removeItem: (k: string) => {
        localStoreMap.delete(k);
      },
    },
  };
  try {
    clearAppSession();
    assert.equal(getActiveChildId(), '');
    setActiveChildId('11111111-1111-4111-8111-111111111111');
    assert.equal(getActiveChildId(), '11111111-1111-4111-8111-111111111111');
    assert.equal(sessionStoreMap.size, 0, 'sessionStorage must remain 100% empty');
    assert.equal(localStoreMap.size, 0, 'localStorage must remain 100% empty');
    clearAppSession();
    assert.equal(getActiveChildId(), '');
    assert.equal(sessionStoreMap.size, 0);
    assert.equal(localStoreMap.size, 0);
  } finally {
    clearAppSession();
    if (prevWin === undefined) delete g.window;
    else g.window = prevWin;
  }

  const ethnicGroups = extractWordRainFocusGroups({
    id: '11111111-1111-4111-8111-111111111111',
    nickname: 'Bé Hoa',
    ageBand: '4-6',
    consentActive: true,
    learnerProfile: 'ETHNIC_MINORITY',
    focusPhonemePairs: ['l/n'],
  });
  assert.ok(ethnicGroups);
  assert.equal(ethnicGroups[0], 'tone');
  assert.equal(ethnicGroups[1], 'final_coda');

  const nonEntry = WORD_RAIN_LEXICON.find(e => e.id === 'wr-ln-non')!;
  const card = createWordRainFallingCard({
    entry: nonEntry,
    ageBand: '4-6',
    level: 1,
    lane: 0,
    stageWidth: 760,
    instanceSeq: 1,
  });
  const wavBlob = createSyntheticMono16kWavBlob(240, 220);

  // Authenticated child error on /pronunciation-quick must NOT fall back to /voice-lab/transcribe with spoofed header
  const calledUrls: string[] = [];
  const seenHeaders: Array<Record<string, string>> = [];
  const failedChildScore = await scoreWordRainUtteranceWav({
    apiUrl: 'http://localhost:4000/v1',
    token: 'child-session-jwt',
    childId: '11111111-1111-4111-8111-111111111111',
    wavBlob,
    activeCards: [card],
    fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
      calledUrls.push(String(input));
      seenHeaders.push((init?.headers ?? {}) as Record<string, string>);
      return new Response(JSON.stringify({ error: 'CONSENT_REQUIRED' }), { status: 403 });
    }) as typeof fetch,
  });
  assert.equal(failedChildScore.verdict, 'NO_MATCH');
  assert.equal(failedChildScore.authRequired, true);
  assert.equal(calledUrls.some(u => u.includes('/voice-lab/transcribe')), false);
  assert.equal(seenHeaders.some(h => 'X-Adult-Voice-Consent' in h), false);

  const guest401Score = await scoreWordRainUtteranceWav({
    apiUrl: 'http://localhost:4000/v1',
    wavBlob,
    activeCards: [card],
    fetchImpl: (async () =>
      new Response(JSON.stringify({ code: 'UNAUTHENTICATED' }), { status: 401 })) as typeof fetch,
  });
  assert.equal(guest401Score.verdict, 'NO_MATCH');
  assert.equal(guest401Score.authRequired, true);

  // submitWordRainDailyTurn sends clamped durationSeconds and idempotencyKey
  let capturedTurnPayload: Record<string, unknown> | null = null;
  await submitWordRainDailyTurn({
    apiUrl: 'http://localhost:4000/v1',
    token: 'child-session-jwt',
    childId: '11111111-1111-4111-8111-111111111111',
    durationSeconds: 180,
    turn: {
      idempotencyKey: 'wr-idem-wave3',
      entryId: nonEntry.id,
      word: 'nón',
      phonemeGroup: 'L_N',
      verdict: 'CORRECT',
      xpEarned: 10,
      source: 'WORD_RAIN',
      reason: 'SPOKEN_MATCH',
    },
    fetchImpl: (async (_input: RequestInfo | URL, init?: RequestInit) => {
      capturedTurnPayload = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(JSON.stringify({ ok: true }), { status: 201 });
    }) as typeof fetch,
  });
  assert.equal(capturedTurnPayload?.['durationSeconds'], 120);
  assert.equal(capturedTurnPayload?.['idempotencyKey'], 'wr-idem-wave3');

  const wrCss = fs.readFileSync(
    path.join(APP_DIR, 'components', 'word-rain', 'word-rain.css'),
    'utf8',
  );
  assert.match(wrCss, /@media\s*\(max-width:\s*640px\)[\s\S]*?\.wr-stage-frame[\s\S]*?min-height:\s*360px;/);
  assert.match(wrCss, /@media\s*\(max-width:\s*640px\)[\s\S]*?\.wr-overlay-card[\s\S]*?overflow-y:\s*auto;/);
  assert.match(wrCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);
});

test('W3-03: /hoc guest preview badge, consent prompt, unit selection, and collapsible secondary guide work cleanly', () => {
  const northBase = DailyPathResponse.parse(buildFallbackDailyPath('NORTH_STANDARD'));
  const selectedSx = selectFallbackUnitLesson(northBase, 'unit-north-2-sx');
  assert.equal(selectedSx.todayLesson.unitId, 'unit-north-2-sx');
  assert.equal(selectedSx.todayLesson.turns[0]?.exercise.phonologicalPair, 's/x');

  const guestPlayerHtml = renderToStaticMarkup(
    React.createElement(DailyLessonPlayer, {
      dailyPath: northBase,
      apiUrl: 'http://localhost:4000/v1',
      onExitToMap: () => {},
    }),
  );
  assert.equal(guestPlayerHtml.includes('data-testid="hoc.lesson.guest-preview-badge"'), true);
  assert.equal(
    guestPlayerHtml.includes('Chế độ xem thử chưa đăng nhập'),
    true,
  );

  const unconsentedHtml = renderToStaticMarkup(
    React.createElement(DailyLessonPlayer, {
      dailyPath: northBase,
      apiUrl: 'http://localhost:4000/v1',
      authToken: 'auth-token',
      childId: '11111111-1111-4111-8111-111111111111',
      consentActive: false,
      onExitToMap: () => {},
    }),
  );
  assert.equal(unconsentedHtml.includes('data-testid="hoc.lesson.consent-prompt"'), true);
  assert.equal(unconsentedHtml.includes('href="/phu-huynh"'), true);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(stripHtmlTags(unconsentedHtml)), []);

  const ethnicFeedbackHtml = renderToStaticMarkup(
    React.createElement(SyllableColorFeedback, {
      syllables: [
        {
          text: 'bản',
          initial: { expected: 'b', heard: 'b', gop: -0.1, margin: 1.2, ok: true },
          rime: { expected: 'an', heard: 'a', gop: -1.5, margin: -0.4, ok: false },
          tone: { expected: 'hỏi', heard: 'ngã', gop: -1.4, margin: -0.3, ok: false },
          verdict: 'CONFUSED',
          hint: 'Giữ âm cuối -n.',
        },
      ],
      learnerProfile: 'ETHNIC_MINORITY',
      phonologicalPair: 'n/ng',
    }),
  );
  assert.equal(ethnicFeedbackHtml.includes('data-testid="hoc.guide.secondary-disclosure"'), true);
  assert.equal(ethnicFeedbackHtml.includes('data-testid="hoc.guide.tone-curve"'), true);
  assert.equal(ethnicFeedbackHtml.includes('data-testid="hoc.guide.final-consonant"'), true);
});

test('W3-04: /phu-huynh informed consent, single-fire confirmUnclearAttempt, dynamic Ho_Chi_Minh date, and /quan-tri/thu-mau inline auth & Vietnamese kind labels', async () => {
  const todayIso = getTodayHoChiMinhIso(new Date('2026-12-13T17:30:00.000Z'));
  assert.equal(todayIso, '2026-12-14');
  const bars = buildSevenDayPracticeBars({ reportDaily: undefined, todayMinutes: 4 });
  assert.equal(bars.length, 7);
  assert.equal(bars[6]?.date, getTodayHoChiMinhIso());

  const calledEndpoints: string[] = [];
  await confirmUnclearAttempt({
    apiBaseUrl: 'http://localhost:4000/v1',
    authToken: 'parent-jwt',
    childId: '11111111-1111-4111-8111-111111111111',
    attemptId: '22222222-2222-4222-8222-222222222202',
    effectiveRevision: 1,
    decision: 'TARGET_MATCHED',
    fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = `${init?.method ?? 'GET'} ${String(input)}`;
      calledEndpoints.push(url);
      if (url.startsWith('GET ')) {
        return new Response('not needed', { status: 404 });
      }
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch,
  });
  assert.equal(
    calledEndpoints.some(e => e.includes('/attempts/22222222-2222-4222-8222-222222222202/reviews/2')),
    true,
  );
  assert.equal(
    calledEndpoints.some(e => e.includes('/daily-turn')),
    false,
    'confirmUnclearAttempt must not double-fire POST /daily-turn when PUT /reviews succeeds',
  );

  const child = ChildResponse.parse({
    id: '11111111-1111-4111-8111-111111111111',
    nickname: 'Bé Bông',
    ageBand: '4-6',
    consentActive: true,
    dataEpoch: 1,
    learnerProfile: 'NORTH_STANDARD',
    dailyGoalMinutes: 5,
  });
  const phHtml = renderToStaticMarkup(
    React.createElement(GuardianOverviewView, {
      initialToken: 'tok',
      initialChildren: [child],
      initialChildId: child.id,
      autoFetch: false,
    }),
  );
  assert.equal(phHtml.includes('data-testid="phu-huynh.skip-link"'), true);
  assert.equal(phHtml.includes('id="speakup-main-content"'), true);
  assert.equal(phHtml.includes('data-testid="phu-huynh.create-child-consent"'), true);
  assert.equal(phHtml.includes('data-testid="phu-huynh.toggle-consent-btn"'), true);
  assert.equal(phHtml.includes('class="ph-table-wrap"'), true);
  assert.equal(phHtml.includes('%'), false);

  assert.equal(formatStudioReadingKindVi('dung'), 'Đọc chuẩn');
  assert.equal(formatStudioReadingKindVi('ngong:l'), 'Ngọng L');
  assert.equal(formatStudioReadingKindVi('ngong:s'), 'Ngọng S');
  assert.equal(formatStudioReadingKindVi('ngong:x'), 'Ngọng X');
  assert.equal(formatStudioReadingKindVi('ngong:tr'), 'Ngọng TR');
  assert.equal(formatStudioReadingKindVi('ngong:ch'), 'Ngọng CH');
  assert.equal(formatStudioReadingKindVi('mat_am_cuoi'), 'Mất âm cuối');
  assert.equal(formatStudioReadingKindVi('sai_am_cuoi'), 'Lẫn âm cuối');
  assert.equal(formatStudioReadingKindVi('sai_thanh'), 'Lệch thanh');
  assert.equal(STUDIO_READING_KINDS.length, 10);
  assert.equal(formatStudioPairGroupVi('tone'), 'Thanh điệu');
  assert.equal(formatStudioPairGroupVi('final_coda'), 'Âm cuối');
  assert.equal(formatStudioPairGroupVi('l/n'), 'L / N');
  assert.equal(formatStudioPairGroupVi('s/x'), 'S / X');
  assert.equal(formatStudioPairGroupVi('tr/ch'), 'TR / CH');

  // Re-granting consent for 7-8 ageBand also re-grants PUT /children/:id/assent
  const consentCalls: string[] = [];
  await updateGuardianChildConsent({
    apiBaseUrl: 'http://localhost:4000/v1',
    authToken: 'parent-jwt',
    childId: '11111111-1111-4111-8111-111111111111',
    granted: true,
    ageBand: '7-8',
    fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
      consentCalls.push(`${init?.method ?? 'GET'} ${String(input)}`);
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }) as typeof fetch,
  });
  assert.equal(consentCalls.some(c => c.endsWith('/consent')), true);
  assert.equal(consentCalls.some(c => c.endsWith('/assent')), true);

  // buildPhonemeRows upgrades UNEXPLORED report tiers from dailyPath.units
  const dpFallback = DailyPathResponse.parse(buildFallbackDailyPath('NORTH_STANDARD'));
  const mergedRows = buildPhonemeRows(
    {
      phonemeGroupMastery: [
        {
          group: 'l/n',
          labelVi: 'Cặp L / N',
          evaluatedTurns: 0,
          matchedTurns: 0,
          gentleRetryTurns: 0,
          masteryTier: 'UNEXPLORED',
          homeTipVi: 'Mẹo L/N',
        },
        {
          group: 's/x',
          labelVi: 'Cặp S / X',
          evaluatedTurns: 0,
          matchedTurns: 0,
          gentleRetryTurns: 0,
          masteryTier: 'UNEXPLORED',
          homeTipVi: 'Mẹo S/X',
        },
      ],
    } as unknown as Parameters<typeof buildPhonemeRows>[0],
    dpFallback,
  );
  const lnMerged = mergedRows.find(r => r.group === 'l/n')!;
  const sxMerged = mergedRows.find(r => r.group === 's/x')!;
  assert.equal(lnMerged.masteryKey, 'GROWING');
  assert.equal(lnMerged.turnNoteVi, 'Đang theo dõi qua lộ trình hằng ngày');
  assert.equal(sxMerged.masteryKey, 'STEADY');
  assert.equal(sxMerged.turnNoteVi, 'Đang theo dõi qua lộ trình hằng ngày');

  const unauthStudioHtml = renderToStaticMarkup(
    React.createElement(VoiceSampleStudio, { initialToken: '', autoFetch: false }),
  );
  assert.equal(unauthStudioHtml.includes('data-testid="thu-mau.workspace-login-link"'), true);
  assert.equal(unauthStudioHtml.includes('Mở Không gian Quản trị'), true);
  assert.equal(unauthStudioHtml.includes('data-testid="thu-mau.inline-auth"'), true);
  assert.equal(unauthStudioHtml.includes('data-testid="home.auth.tab.login"'), true);
});

test('W3-05: /workspace/specialist, OnboardingWizard selectors, /library -> /hoc & coda chips, NonLaRunnerArcade a11y, and /about clean prose', () => {
  try {
    setAppSession(
      'spec-token',
      { userId: '99999999-9999-4999-8999-999999999991', role: 'SPECIALIST' },
      true,
    );
    const specPageHtml = renderToStaticMarkup(React.createElement(SpecialistWorkspacePage));
    assert.equal(specPageHtml.includes('data-testid="workspace.root.specialist"'), true);
    assert.equal(specPageHtml.includes('Chuyên viên &amp; Giám sát'), true);

    setAppSession(
      'admin-token',
      { userId: '99999999-9999-4999-8999-999999999992', role: 'ADMIN' },
      true,
    );
    const adminWsHtml = renderToStaticMarkup(React.createElement(AdultWorkspaceView, {}));
    assert.equal(adminWsHtml.includes('data-testid="workspace.toolbar.thu-mau"'), true);
  } finally {
    clearAppSession();
  }

  const onboardingHtml = renderToStaticMarkup(
    React.createElement(OnboardingWizard, {
      childrenList: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          nickname: 'Bé An',
          ageBand: '4-6',
          consentActive: false,
          dataEpoch: 1,
        },
      ],
      childId: '11111111-1111-4111-8111-111111111111',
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
  assert.equal(onboardingHtml.includes('data-testid="onboarding.learner-profile-select"'), true);
  assert.equal(onboardingHtml.includes('data-testid="onboarding.daily-goal-select"'), true);
  assert.equal(onboardingHtml.includes('Chuẩn Tiếng Việt miền Bắc'), true);
  assert.equal(onboardingHtml.includes('Tăng cường Tiếng Việt vùng đa ngữ'), true);
  assert.equal(onboardingHtml.toLowerCase().includes('dân tộc'), false);
  assert.equal(onboardingHtml.includes('audio local'), false);
  assert.equal(onboardingHtml.includes('bản thu âm'), true);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(stripHtmlTags(onboardingHtml)), []);

  assert.equal(inferSmartLibraryFiltersLocal('-n/-ng').pairGroup, 'n/ng');
  assert.equal(inferSmartLibraryFiltersLocal('-t/-c').pairGroup, 't/c');
  assert.equal(inferSmartLibraryFiltersLocal('-m/-p').pairGroup, 'm/p');

  const libHtml = renderToStaticMarkup(
    React.createElement(VoiceLibraryShowcase, { initialExercises: [], autoFetch: false }),
  );
  assert.equal(libHtml.includes('data-testid="library.open-hoc"'), true);
  assert.equal(libHtml.includes('Vào lộ trình hằng ngày'), true);
  assert.equal(libHtml.includes('Vào lộ trình /hoc'), false);
  assert.equal(libHtml.includes('href="/hoc"'), true);
  assert.equal(libHtml.includes('data-testid="library.smart-coda.n_ng"'), true);
  assert.equal(libHtml.includes('data-testid="library.smart-coda.t_c"'), true);
  assert.equal(libHtml.includes('data-testid="library.smart-coda.m_p"'), true);

  const runnerHtml = renderToStaticMarkup(
    React.createElement(NonLaRunnerArcade, { apiUrl: 'http://localhost:4000/v1' }),
  );
  assert.equal(runnerHtml.includes('<h1 class="nlr-title">'), true);
  assert.match(runnerHtml, /<canvas[^>]*aria-label="[^"]+"/);

  const aboutHtml = renderToStaticMarkup(React.createElement(AboutProductShowcase, {}));
  const aboutPlain = stripHtmlTags(aboutHtml);
  assert.equal(aboutPlain.includes('calibrated=false'), false);
  assert.equal(aboutPlain.includes('CO_GUARDIAN'), false);
  assert.equal(aboutPlain.includes('G5-01'), false);
  assert.equal(aboutPlain.includes('G5-03'), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(aboutPlain), []);
});

test('W3-06 (Wave B): PUBLIC_CONTENT_STATS parity, focusOrPrependExerciseInPath /library -> /hoc bridge, GuardianOverviewView opt-in unchecked default, SpeechGamesHub 5 games, Home dock /mua-chu, and adult-dark CSS contrast', () => {
  // 1. PUBLIC_CONTENT_STATS & /about parity
  assert.equal(PUBLIC_CONTENT_STATS.approvedExercisesLabel, '2.606');
  assert.equal(PUBLIC_CONTENT_STATS.approvedExercisesExact, 2606);
  assert.equal(PUBLIC_CONTENT_STATS.approvedExercisesFloor, 2600);
  assert.equal(PUBLIC_CONTENT_STATS.modelAudioFilesExact, 3223);
  assert.equal(PUBLIC_CONTENT_STATS.phonologicalPairGroups, 10);
  assert.equal(PUBLIC_CONTENT_STATS.lnTrueMinimalPairs, 350);
  assert.equal(PUBLIC_CONTENT_STATS.voiceGames, 5);

  const aboutPageSrc = fs.readFileSync(path.join(APP_DIR, 'about', 'page.tsx'), 'utf8');
  assert.equal(aboutPageSrc.includes('3 trò chơi'), false);
  assert.equal(aboutPageSrc.includes('Phòng thử giọng 8 nhóm'), false);
  const aboutHtml = renderToStaticMarkup(React.createElement(AboutProductShowcase, {}));
  const aboutPlain = stripHtmlTags(aboutHtml);
  assert.match(aboutHtml, /data-testid="about\.hero\.stats"[\s\S]*?<strong>5 trò chơi<\/strong>/);
  assert.equal(aboutPlain.includes('Phòng thử giọng & Lộ trình 10 nhóm đối âm'), true);
  assert.equal(aboutPlain.includes('Phòng thử giọng 8 nhóm'), false);

  // 2. focusOrPrependExerciseInPath & /library -> /hoc 3-part phoneme bridge
  const basePath = DailyPathResponse.parse(buildFallbackDailyPath('NORTH_STANDARD'));
  const existingFocused = DailyPathResponse.parse(
    focusOrPrependExerciseInPath(basePath, '00000000-0000-4000-8000-000000003512', 'ngôi sao'),
  );
  assert.equal(existingFocused.todayLesson.turns[0]?.exercise.id, '00000000-0000-4000-8000-000000003512');
  assert.equal(existingFocused.todayLesson.turns[0]?.turnKind, 'LISTEN_REPEAT');

  const customUuid = '12345678-1234-4234-8234-1234567890ab';
  const prepended = DailyPathResponse.parse(
    focusOrPrependExerciseInPath(basePath, customUuid, 'lúa nếp nương'),
  );
  assert.equal(prepended.todayLesson.turns[0]?.exercise.id, customUuid);
  assert.equal(prepended.todayLesson.turns[0]?.exercise.targetText, 'lúa nếp nương');
  assert.equal(prepended.todayLesson.turns[0]?.exercise.phonologicalPair, 'l/n');
  assert.ok(prepended.todayLesson.turns.length <= 6);

  // Non-UUID exerciseId falls back to a valid UUID while rejected unsafe query strings leave path unchanged
  const nonUuidPrepended = DailyPathResponse.parse(
    focusOrPrependExerciseInPath(basePath, 'c10k-word-01', 'tháp chàm'),
  );
  assert.equal(nonUuidPrepended.todayLesson.turns[0]?.exercise.targetText, 'tháp chàm');
  const unsafeIgnored = focusOrPrependExerciseInPath(basePath, '', 'hack@123/script');
  assert.equal(unsafeIgnored.todayLesson.turns[0]?.exercise.id, basePath.todayLesson.turns[0]?.exercise.id);

  const libSample = Exercise.parse({
    id: customUuid,
    title: 'Lúa nếp nương',
    targetText: 'lúa nếp nương',
    acceptedAnswers: ['lúa nếp nương'],
    contentUnit: 'PHRASE',
    interactionMode: 'LISTEN_REPEAT',
    version: 1,
    maxAttempts: 3,
    modelAudio: '/audio/curated-vi/lua-nep.wav',
    promptImage: '/illustrations/items/bong-lua.svg',
  });
  const libWithCardHtml = renderToStaticMarkup(
    React.createElement(VoiceLibraryShowcase, { initialExercises: [libSample], autoFetch: false }),
  );
  assert.equal(libWithCardHtml.includes(`data-testid="library.practice.${customUuid}"`), true);
  assert.equal(libWithCardHtml.includes(`data-testid="library.practice-hoc.${customUuid}"`), true);
  assert.equal(
    libWithCardHtml.includes(
      `/hoc?exerciseId=${encodeURIComponent(customUuid)}&amp;target=${encodeURIComponent('lúa nếp nương')}`,
    ),
    true,
  );

  // 3. GuardianOverviewView opt-in consent checkbox strictly unchecked (false) by default on initial render
  const child = ChildResponse.parse({
    id: '11111111-1111-4111-8111-111111111111',
    nickname: 'Bé Bông',
    ageBand: '4-6',
    consentActive: true,
    dataEpoch: 1,
    learnerProfile: 'NORTH_STANDARD',
    dailyGoalMinutes: 5,
  });
  const guardianHtml = renderToStaticMarkup(
    React.createElement(GuardianOverviewView, {
      initialToken: 'tok',
      initialChildren: [child],
      initialChildId: child.id,
      autoFetch: false,
    }),
  );
  const consentInputMatch = guardianHtml.match(/<input[^>]*data-testid="phu-huynh\.create-child-consent"[^>]*>/);
  assert.ok(consentInputMatch, 'Expected create-child consent checkbox input in GuardianOverviewView');
  assert.equal(
    /\bchecked(?:=|\b)/.test(consentInputMatch[0]),
    false,
    'Guardian create-child consent checkbox must render unchecked by default (opt-in)',
  );

  // 4. SpeechGamesHub renders all 5 game cards (G1, G2, G3, WORD_RAIN, NONLA_JUMP) & Home dock renders /mua-chu
  const hubHtml = renderToStaticMarkup(
    React.createElement(SpeechGamesHub, {
      apiUrl: 'http://localhost:4000/v1',
      token: 'tok',
      childId: child.id,
      childNickname: 'Bé Bông',
    }),
  );
  for (const cardTestId of [
    'game-card-G1',
    'game-card-G2',
    'game-card-G3',
    'game-card-WORD_RAIN',
    'game-card-NONLA_JUMP',
  ]) {
    assert.equal(hubHtml.includes(`data-testid="${cardTestId}"`), true, `Missing ${cardTestId} in SpeechGamesHub`);
  }
  assert.equal(hubHtml.includes('data-testid="start-game-WORD_RAIN"'), true);
  assert.equal(hubHtml.includes('href="/mua-chu"'), true);
  assert.equal(hubHtml.includes('data-testid="start-game-NONLA_JUMP"'), true);
  assert.equal(hubHtml.includes('href="/non-la-jump"'), true);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(stripHtmlTags(hubHtml)), []);

  const dockHtml = renderToStaticMarkup(
    React.createElement(ChildToolbarAndRoutine, {
      child,
      childViewMode: 'overview',
      unlockedStickerCount: 3,
      routineDurationMin: 5,
      routineSecondsLeft: null,
      routineDoneOpen: false,
      parentToolsDetailsRef: { current: null },
      onSelectChildViewMode: () => {},
      onToggleRoutineTimer: () => {},
      onSelectRoutineDuration: () => {},
      onRequestRoutineContinueGate: () => {},
    }),
  );
  assert.equal(dockHtml.includes('data-testid="child.dock.daily-path"'), true);
  assert.equal(dockHtml.includes('data-testid="child.dock.word-rain"'), true);
  assert.equal(dockHtml.includes('href="/mua-chu"'), true);

  // 5. adult-dark CSS high-contrast button & route-root guards
  const phCss = fs.readFileSync(path.join(APP_DIR, 'phu-huynh', 'phu-huynh.css'), 'utf8');
  const tmCss = fs.readFileSync(path.join(APP_DIR, 'quan-tri', 'thu-mau', 'thu-mau.css'), 'utf8');
  assert.match(phCss, /\[data-theme="adult-dark"\]\s*\.ph-route-root/);
  assert.match(phCss, /\.ph-btn-primary\s*\{\s*background:\s*var\(--brand-primary\);\s*color:\s*var\(--btn-primary-fg\);/);
  assert.match(tmCss, /\[data-theme="adult-dark"\]\s*\.tm-route-root/);
  assert.match(tmCss, /\.tm-btn-primary\s*\{\s*background:\s*var\(--brand-primary\);\s*color:\s*var\(--btn-primary-fg\);/);
});

test('W3-07 (Wave D): /voice-lab clean status pill & 0,8x replay toggle, /library compact smart examples, Guest quick-try declutter, /workspace parity & /phu-huynh helper, and /about warm Chapter 05 prose', () => {
  // 1. /voice-lab clean Vietnamese status pill + 0,8x self-voice replay button + pure Vietnamese game label
  const voiceLabHtml = renderToStaticMarkup(
    React.createElement(NonLaVoiceLab, {
      apiUrl: 'http://localhost:4000/v1',
      autoProbe: false,
      compact: false,
      initialAsrReady: {
        status: 'ready',
        model: 'phowhisper-base-vi',
        pronReady: true,
        pronModel: 'wav2vec2-vi-north-pron-v2',
      },
      initialRecordedAudioUrl: 'blob:http://localhost:3000/test-recorded-clip',
    }),
  );
  assert.equal(voiceLabHtml.includes('Bộ nhận diện giọng nói &amp; âm tiết sẵn sàng'), true);
  assert.equal(voiceLabHtml.includes('phowhisper'), false);
  assert.equal(voiceLabHtml.includes('wav2vec2-onnx'), false);
  assert.equal(voiceLabHtml.includes('Trò chơi Nón Lá · Nói &amp; Nhảy'), true);
  assert.equal(voiceLabHtml.includes('Game Nón Lá'), false);
  assert.equal(voiceLabHtml.includes('data-testid="voice-lab.replay-strip"'), true);
  assert.equal(voiceLabHtml.includes('data-testid="voice-lab.replay-slow"'), true);
  assert.equal(voiceLabHtml.includes('Nghe chậm 0,8×'), true);
  assert.deepEqual(scanTextForForbiddenUiTerms(stripHtmlTags(voiceLabHtml)), []);

  const voiceLabSrc = fs.readFileSync(path.join(APP_DIR, '_ui', 'non-la-voice-lab.tsx'), 'utf8');
  assert.equal(
    voiceLabSrc.includes('So sánh rõ từng tiếng giữa từ cần đọc A và từ dễ nhầm B'),
    true,
  );
  assert.equal(
    voiceLabSrc.includes('Đối sánh toàn âm tiết và độ chênh xác suất hai chiều A / B'),
    false,
  );
  assert.equal(
    voiceLabSrc.includes('PHÂN TÍCH PHÁT ÂM TỪNG TIẾNG (ÂM ĐẦU · VẦN &amp; ÂM CUỐI · THANH ĐIỆU)'),
    true,
  );
  assert.equal(
    voiceLabSrc.includes('result.pronunciationModel || result.pronunciationScore.modelId'),
    false,
  );

  // 2. /library pure Vietnamese game label & compact smart-search example disclosure
  const libHtml = renderToStaticMarkup(
    React.createElement(VoiceLibraryShowcase, { initialExercises: [], autoFetch: false }),
  );
  assert.equal(libHtml.includes('Trò chơi Nón Lá · Nói &amp; Nhảy'), true);
  assert.equal(libHtml.includes('Game Nón Lá'), false);
  assert.equal(libHtml.includes('data-testid="library.smart-examples"'), true);
  assert.equal(libHtml.includes('Ví dụ gõ nhanh'), true);
  assert.equal(libHtml.includes('data-testid="library.smart-coda.n_ng"'), true);
  assert.equal(libHtml.includes('data-testid="library.smart-coda.t_c"'), true);
  assert.equal(libHtml.includes('data-testid="library.smart-coda.m_p"'), true);

  // 3. Guest landing quick-try header declutter & < 380 lines budget
  const guestLandingSrc = fs.readFileSync(
    path.join(APP_DIR, '_home', 'guest-landing-sections.tsx'),
    'utf8',
  );
  assert.equal(
    guestLandingSrc.split(/\r?\n/).length < 350,
    true,
    'guest-landing-sections.tsx must stay < 350 lines',
  );
  const guestHtml = renderToStaticMarkup(
    React.createElement(GuestLandingSections, {
      apiUrl: 'http://localhost:4000/v1',
      exercises: [],
      exerciseId: '',
      exercise: undefined,
      playingModelAudio: false,
      playingPreviewId: null,
      playbackRate: 1,
      homeQuickTryGroup: GUEST_QUICK_TRY_GROUPS[0]!.slug,
      playableHeroDeck: [],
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
  assert.equal(guestHtml.includes('data-testid="home.voice-deck.open-daily-path"'), false);
  assert.equal(guestHtml.includes('data-testid="home.voice-deck.play-word-rain"'), false);
  assert.equal(guestHtml.includes('data-testid="home.voice-deck.play-nonla-jump"'), false);
  assert.equal(guestHtml.includes('data-testid="home.voice-deck.try-ln-mic"'), true);
  assert.equal(guestHtml.includes('data-testid="home.voice-deck.shuffle"'), true);

  // 4. /workspace zero stale "Phòng thử giọng 8 nhóm" & Guardian overview /phu-huynh helper
  const workspaceSrc = fs.readFileSync(
    path.join(APP_DIR, '_ui', 'adult-workspace-view.tsx'),
    'utf8',
  );
  assert.equal(workspaceSrc.includes('Phòng thử giọng 8 nhóm'), false);
  try {
    setAppSession(
      'parent-wave-d-token',
      { userId: '00000000-0000-4000-8000-000000000091', role: 'PARENT' },
      true,
    );
    const parentWsHtml = renderToStaticMarkup(
      React.createElement(AdultWorkspaceView, { routeScope: 'guardian' }),
    );
    const parentWsPlain = stripHtmlTags(parentWsHtml);
    assert.equal(parentWsPlain.includes('Phòng thử giọng 8 nhóm'), false);
    assert.equal(parentWsPlain.includes('Phòng thử giọng đối âm'), true);
    assert.equal(
      parentWsPlain.includes(
        'Mở Góc Phụ Huynh để xem bảng tiến độ 4 mức hằng ngày và in phiếu theo dõi tuần A4.',
      ),
      true,
    );
    assert.equal(
      parentWsHtml.includes('data-testid="workspace.guardian-overview-phu-huynh-note"'),
      true,
    );
  } finally {
    clearAppSession();
  }

  // 5. /about Chapter 05 warm family prose while Chapter 06 retains all 6 authoritative statutes
  const aboutHtml = renderToStaticMarkup(React.createElement(AboutProductShowcase, {}));
  const [beforeCh06 = '', ch06AndAfter = ''] = aboutHtml.split('data-testid="about.vn-law-section"');
  const [, ch05Only = ''] = beforeCh06.split('data-testid="about.section.architecture"');
  assert.equal(ch05Only.includes('91/2025/QH15'), false);
  assert.equal(ch05Only.includes('356/2025/NĐ-CP'), false);
  assert.equal(ch05Only.includes('134/2025/QH15'), false);
  for (const code of [
    '91/2025/QH15',
    '356/2025/NĐ-CP',
    '102/2016/QH13',
    '24/2018/QH14',
    '116/2025/QH15',
    '134/2025/QH15',
  ]) {
    assert.equal(ch06AndAfter.includes(code), true, `Expected ${code} in Chapter 06 legal table`);
  }
  const aboutPlain = stripHtmlTags(aboutHtml);
  assert.deepEqual(scanTextForForbiddenUiTerms(aboutPlain), []);
  assert.deepEqual(auditTextForOutdatedVnLegalCitations(aboutPlain), []);
});
