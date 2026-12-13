import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

(globalThis as { React?: typeof React }).React = React;
import { Exercise, ProgressReportResponse, type ExerciseSnapshot } from '@speakup/contracts';
import { AppHeader } from '../app/_ui/app-shell';
import { AdminConsole } from '../app/_ui/admin-console';
import { GuardianDashboard } from '../app/_ui/guardian-dashboard';
import { LandingSegmentedShowcase } from '../app/_ui/landing-showcase';
import { OnboardingWizard } from '../app/_ui/onboarding-wizard';
import { AboutProductShowcase } from '../app/about/page';
import { AdultAuthPanel } from '../app/components/adult-auth-panel';
import { VoiceLibraryShowcase } from '../app/library/page';

const APP_ROOT = path.resolve(process.cwd(), 'apps', 'web', 'app');

function walkFiles(dir: string, matcher: RegExp): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const results: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath, matcher));
    } else if (matcher.test(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

function makeSampleExercises(count = 14): ExerciseSnapshot[] {
  const words = [
    'con mèo',
    'quả táo',
    'bầu trời',
    'cái bàn',
    'xe đạp',
    'bông hoa',
    'mặt trời',
    'con cá',
    'quyển sách',
    'cái ghế',
    'trái cam',
    'đám mây',
    'ngôi nhà',
    'chú chó',
  ];
  return Array.from({ length: count }, (_, index) => {
    const num = String(index + 1).padStart(2, '0');
    const target = words[index % words.length] ?? `từ mẫu ${index + 1}`;
    return Exercise.parse({
      id: `10000000-0000-4000-8000-0000000000${num}`,
      title: `Bài luyện ${index + 1}: ${target}`,
      targetText: target,
      acceptedAnswers: [target],
      contentUnit: index % 3 === 0 ? 'WORD' : index % 3 === 1 ? 'PHRASE' : 'SENTENCE',
      interactionMode: index % 4 === 0 ? 'PICTURE_NAMING' : 'LISTEN_REPEAT',
      version: 1,
      maxAttempts: 3,
      modelAudio: `/static/samples/sample-${num}.wav`,
      promptImage: `/static/images/prompt-${num}.svg`,
    });
  });
}

function makeSampleReport() {
  return ProgressReportResponse.parse({
    generatedAt: '2026-10-29T06:00:00.000Z',
    window: {
      from: '2026-10-15',
      to: '2026-10-29',
      startUtc: '2026-10-14T17:00:00.000Z',
      endUtc: '2026-10-28T16:59:59.000Z',
      timeZone: 'Asia/Ho_Chi_Minh',
      days: 14,
      cohort: 'sessions-started-in-window',
      dataEpoch: 1,
    },
    ruleVersion: 'progress-effective-v1',
    evaluationRuleVersion: 'transcript-exact-v1',
    calibrated: false,
    totals: {
      sessions: 4,
      observedAttempts: 6,
      eligibleObservations: 5,
      matchedObservations: 4,
      unresolvedReviews: 1,
      technicalExcluded: 1,
      otherExcluded: 0,
      validRecordingSeconds: 18,
    },
    metrics: {
      targetMatch: { numerator: 4, denominator: 5, value: 0.8 },
      firstAttemptMatch: { numerator: 3, denominator: 4, value: 0.75 },
      retryRate: { numerator: 1, denominator: 4, value: 0.25 },
      retryIncidence: { numerator: 1, denominator: 4, value: 0.25 },
      completedPracticedSessions: { numerator: 4, denominator: 4, value: 1 },
      sessionCompletion: { numerator: 4, denominator: 4, value: 1 },
    },
    adherence: {
      numerator: 3,
      denominator: 4,
      value: 0.75,
      reason: 'SCHEDULED_PLAN_SESSIONS',
    },
    targets: [
      {
        exerciseId: '10000000-0000-4000-8000-000000000001',
        version: 1,
        title: 'Con mèo',
        eligibleObservations: 3,
        eligibleSessions: 2,
        targetMatch: { numerator: 3, denominator: 3, value: 1 },
        firstAttemptMatch: { numerator: 2, denominator: 2, value: 1 },
        practiceCriteria: 'PRACTICE_CRITERIA_MET',
      },
    ],
    daily: [
      {
        date: '2026-10-28',
        observedAttempts: 3,
        eligibleObservations: 3,
        matchedObservations: 2,
      },
    ],
    history: [
      {
        attemptId: '20000000-0000-4000-8000-000000000001',
        sessionId: '30000000-0000-4000-8000-000000000001',
        exerciseTitle: 'Con mèo',
        createdAt: '2026-10-28T09:00:00.000Z',
        jobStatus: 'COMPLETED',
        automaticFeedback: 'TARGET_MATCHED',
        effectiveDecision: 'TARGET_MATCHED',
        effectiveRevision: 1,
      },
      {
        attemptId: '20000000-0000-4000-8000-000000000002',
        sessionId: '30000000-0000-4000-8000-000000000002',
        exerciseTitle: 'Quả táo',
        createdAt: '2026-10-28T09:05:00.000Z',
        jobStatus: 'COMPLETED',
        automaticFeedback: 'NEEDS_REVIEW',
        effectiveDecision: 'NEEDS_REVIEW',
        effectiveRevision: 1,
      },
      {
        attemptId: '20000000-0000-4000-8000-000000000003',
        sessionId: '30000000-0000-4000-8000-000000000003',
        exerciseTitle: 'Mặt trời',
        createdAt: '2026-10-28T09:10:00.000Z',
        jobStatus: 'COMPLETED',
        automaticFeedback: 'TARGET_MATCHED',
        effectiveDecision: 'TARGET_MATCHED',
        effectiveRevision: 1,
      },
    ],
  });
}

function isMobileMaxWidthCondition(mediaHeader: string): boolean {
  if (!mediaHeader) return false;
  const maxWidthMatches = [...mediaHeader.matchAll(/max-width\s*:\s*(\d+)px/gi)].map(m =>
    Number(m[1]),
  );
  return maxWidthMatches.length > 0 && Math.max(...maxWidthMatches) <= 1023;
}

interface CssBlockAudit {
  file: string;
  media: string;
  selector: string;
  body: string;
}

function extractCssBlocksWithDisplayNone(cssText: string, file: string): CssBlockAudit[] {
  const clean = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
  const hits: CssBlockAudit[] = [];
  const stack: Array<{ kind: 'media' | 'rule'; header: string; start: number }> = [];
  let tokenStart = 0;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (ch === '{') {
      const header = clean.slice(tokenStart, i).trim();
      const kind = header.startsWith('@media') ? 'media' : 'rule';
      stack.push({ kind, header, start: i + 1 });
      tokenStart = i + 1;
    } else if (ch === '}') {
      const top = stack.pop();
      if (top && top.kind === 'rule') {
        const body = clean.slice(top.start, i);
        if (/display\s*:\s*none/i.test(body)) {
          const mediaParent = [...stack].reverse().find(item => item.kind === 'media')?.header ?? '';
          hits.push({ file, media: mediaParent, selector: top.header, body });
        }
      }
      tokenStart = i + 1;
    } else if (ch === ';' && stack.every(item => item.kind !== 'rule')) {
      tokenStart = i + 1;
    }
  }
  return hits;
}

test('CL-01: Zero duplicated header auth CTAs, CTA bands, double step navs, double library filters, and duplicate adult child selectors', () => {
  const homeHeaderHtml = renderToStaticMarkup(React.createElement(AppHeader, { surface: 'home' }));
  assert.equal(homeHeaderHtml.includes('data-testid="app.header.login-cta"'), false);
  assert.equal(homeHeaderHtml.includes('data-testid="app.header.demo-cta"'), false);

  const aboutHeaderHtml = renderToStaticMarkup(React.createElement(AppHeader, { surface: 'about' }));
  assert.equal(aboutHeaderHtml.includes('data-testid="app.header.login-cta"'), false);
  assert.equal(aboutHeaderHtml.includes('data-testid="app.header.demo-cta"'), true);

  const exercises = makeSampleExercises(14);
  const showcaseHtml = renderToStaticMarkup(
    React.createElement(LandingSegmentedShowcase, {
      exercises,
      playingModelAudio: false,
    }),
  );
  assert.equal(showcaseHtml.includes('class="home-cta-band"'), false);
  assert.equal(showcaseHtml.includes('home-step-pill'), false);

  const libraryHtml = renderToStaticMarkup(
    React.createElement(VoiceLibraryShowcase, {
      initialExercises: exercises,
      autoFetch: false,
    }),
  );
  assert.equal(libraryHtml.includes('data-testid="library.unit.all"'), true);
  assert.equal(libraryHtml.includes('data-testid="library.level-filter.all"'), false);
  assert.equal(libraryHtml.includes('library-hero-stats'), false);

  assert.equal(fs.existsSync(path.join(APP_ROOT, 'defense-demo', 'page.tsx')), false);

  const adultViewSource = fs.readFileSync(
    path.join(APP_ROOT, '_ui', 'adult-workspace-view.tsx'),
    'utf8',
  );
  assert.equal(adultViewSource.includes('workspace.sidebar.children'), false);
  assert.equal(adultViewSource.includes('guardian.child-selector'), false);
});

test('CL-03: Zero adjacent .about-chapter-kicker + .eyebrow heading stacks across /about, showcase, and workspaces', () => {
  const stackedPattern =
    /<(?:span|p)[^>]*class="[^"]*about-chapter-kicker[^"]*"[^>]*>[\s\S]*?<\/(?:span|p)>\s*<(?:span|p)[^>]*class="[^"]*eyebrow[^"]*"[^>]*>/gi;

  const aboutHtml = renderToStaticMarkup(React.createElement(AboutProductShowcase, {}));
  assert.equal(stackedPattern.test(aboutHtml), false, '/about must not stack .about-chapter-kicker + .eyebrow');

  const aboutPageSrc = fs.readFileSync(path.join(APP_ROOT, 'about', 'page.tsx'), 'utf8');
  const kineticSrc = fs.readFileSync(path.join(APP_ROOT, '_ui', 'kinetic-primitives.tsx'), 'utf8');
  assert.equal(stackedPattern.test(aboutPageSrc), false);
  assert.equal(stackedPattern.test(kineticSrc), false);

  const showcaseHtml = renderToStaticMarkup(
    React.createElement(LandingSegmentedShowcase, {
      exercises: makeSampleExercises(8),
      playingModelAudio: false,
    }),
  );
  assert.equal(stackedPattern.test(showcaseHtml), false);
});

test('CL-05: Progressive disclosure — /library collapses 30 topics to <= 6 initial chips and Guest Auth renders zero demo quick-login box', () => {
  const exercises = makeSampleExercises(14);
  const libraryHtml = renderToStaticMarkup(
    React.createElement(VoiceLibraryShowcase, {
      initialExercises: exercises,
      autoFetch: false,
    }),
  );

  const topicChipMatches = [
    ...libraryHtml.matchAll(/data-testid="library\.topic\.([^"]+)"/g),
  ]
    .map(match => match[1])
    .filter(topicId => topicId !== 'all');
  assert.equal(topicChipMatches.length <= 6, true, `Expected <= 6 initial topics, got ${topicChipMatches.length}`);
  assert.match(
    libraryHtml,
    /aria-expanded="false"[^>]*data-testid="library\.toggle-all-topics"|data-testid="library\.toggle-all-topics"[^>]*aria-expanded="false"/,
  );
  assert.equal(libraryHtml.includes('Xem thêm (30)'), true);

  const prevEnv = process.env.NEXT_PUBLIC_APP_ENV;
  process.env.NEXT_PUBLIC_APP_ENV = 'demo';
  try {
    const authHtml = renderToStaticMarkup(
      React.createElement(AdultAuthPanel, {
        apiUrl: 'http://localhost:4000/v1',
        onAuthenticated: () => {},
      }),
    );
    assert.equal(authHtml.includes('auth-demo-disclosure'), false);
    assert.equal(authHtml.includes('data-testid="home.auth.demo-box"'), false);
    assert.equal(authHtml.includes('data-testid="home.auth.demo-hero-cta"'), false);
  } finally {
    process.env.NEXT_PUBLIC_APP_ENV = prevEnv;
  }
});

test('CL-07 & CL-08: Zero desktop CSS display:none content-hiding hacks and consistent >= 44px adult touch controls', () => {
  const cssFiles = walkFiles(APP_ROOT, /\.css$/i);
  assert.equal(cssFiles.length >= 8, true);

  const forbiddenCssSnippets = [
    '.demo-quick-login-note',
    '.child-overview-shortcut-card > div',
    '.panel.progress p',
    '.adult-sidebar-head,',
    '.adult-filters-header > div:first-child',
    '.guardian-topic-grouping > p.muted',
    '.sg-flight .sg-target-meta',
    ':nth-child(n + 3)',
  ];

  const badDisplayNone: string[] = [];
  for (const file of cssFiles) {
    const rel = path.relative(APP_ROOT, file);
    const css = fs.readFileSync(file, 'utf8');
    for (const snippet of forbiddenCssSnippets) {
      assert.equal(
        css.includes(snippet),
        false,
        `Forbidden desktop-hiding selector "${snippet}" still present in ${rel}`,
      );
    }

    for (const block of extractCssBlocksWithDisplayNone(css, rel)) {
      const isPseudo = /::-webkit-(details-marker|scrollbar)/.test(block.selector);
      const isClosedBackdrop = block.selector === '.pop-sheet-backdrop.closed';
      const isDesktopHiddenMobileTrigger =
        (block.selector === '.mobile-nav-trigger' || block.selector === '.library-filter-toggle-btn') &&
        /min-width\s*:\s*1024px/i.test(block.media);
      const isMobileOnlyMedia = isMobileMaxWidthCondition(block.media);
      if (!isPseudo && !isClosedBackdrop && !isDesktopHiddenMobileTrigger && !isMobileOnlyMedia) {
        badDisplayNone.push(`${block.file} [${block.media || 'desktop'}] ${block.selector}`);
      }
    }
  }
  assert.deepEqual(badDisplayNone, []);

  const pagesCss = fs.readFileSync(path.join(APP_ROOT, 'styles', 'pages.css'), 'utf8');
  assert.match(pagesCss, /\.library-topic-chip[\s\S]*?min-height:\s*44px;\s*max-height:\s*46px;/);
  assert.equal(pagesCss.includes('.defense-step-tab'), false);

  const nonInteractiveSub44Allowlist = [
    /\.demo-mode-banner/,
    /\.live-spectrum/,
    /\.spectrum-bar/,
    /input\[type="checkbox"\]/,
    /input\[type="radio"\]/,
  ];
  const coreCssFiles = ['adult.css', 'guest.css', 'pages.css', 'child.css', 'games.css', 'primitives.css'];
  const sub44InteractiveViolations: string[] = [];
  for (const cssFile of coreCssFiles) {
    const cssText = fs.readFileSync(path.join(APP_ROOT, 'styles', cssFile), 'utf8');
    const regex = /([^\{\}]+)\{([^\{\}]*min-height:\s*(\d+)px[^\{\}]*)\}/g;
    for (const match of cssText.matchAll(regex)) {
      const selector = match[1].trim().replace(/\s+/g, ' ');
      const px = Number(match[3]);
      if (px < 44 && !nonInteractiveSub44Allowlist.some(rx => rx.test(selector))) {
        sub44InteractiveViolations.push(`${cssFile}: ${selector} (${px}px)`);
      }
    }
  }
  assert.deepEqual(
    sub44InteractiveViolations,
    [],
    `Core stylesheets must have zero sub-44px interactive controls, found: ${sub44InteractiveViolations.join('; ')}`,
  );
});

test('CL-09: Non-repetitive qualitative disclaimers (< 3 duplicates) on GuardianDashboard', () => {
  const report = makeSampleReport();
  const baseProps = {
    apiUrl: 'http://localhost:4000/v1',
    token: 'test-token',
    person: {
      userId: '00000000-0000-4000-8000-000000000001',
      role: 'PARENT' as const,
      maskedEmail: 'parent@example.test',
    },
    childrenList: [
      {
        id: '00000000-0000-4000-8000-000000000010',
        nickname: 'Bé An',
        ageBand: '4-6' as const,
        consentActive: true,
        dataEpoch: 1,
        assentGrantedAt: null,
      },
    ],
    childId: '00000000-0000-4000-8000-000000000010',
    from: '2026-10-15',
    to: '2026-10-29',
    timeZone: 'Asia/Ho_Chi_Minh',
    busy: false,
    report,
    review: null,
    audioBlobUrl: '',
    audioLoading: false,
    assignments: [],
    specialistId: '',
    decision: 'TARGET_MATCHED',
    reason: '',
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
  };

  const overviewHtml = renderToStaticMarkup(
    React.createElement(GuardianDashboard, { ...baseProps, activeSection: 'overview' }),
  );
  const disclaimerMatches =
    overviewHtml.match(/không quy đổi[^.<]*thang điểm|không chấm điểm/gi) ?? [];
  assert.equal(
    disclaimerMatches.length < 3,
    true,
    `Expected < 3 disclaimer repetitions on GuardianDashboard overview, found ${disclaimerMatches.length}`,
  );
  assert.equal(overviewHtml.includes('Quan sát, không phải điểm số'), true);
});

test('CL-10: Zero raw Unicode emojis UI-wide and /library omits now-playing dock on initial idle render', () => {
  const emojiRx = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu;
  const tsxFiles = walkFiles(APP_ROOT, /\.tsx$/i);
  for (const file of tsxFiles) {
    const content = fs.readFileSync(file, 'utf8');
    const codeNoLineComments = content
      .split(/\r?\n/)
      .filter(line => !/^\s*\/\//.test(line))
      .join('\n');
    const found = codeNoLineComments.match(emojiRx);
    assert.equal(
      found,
      null,
      `Found raw Unicode emoji/symbol ${JSON.stringify(found)} in ${path.relative(APP_ROOT, file)}`,
    );
  }

  const onboardingHtml = renderToStaticMarkup(
    React.createElement(OnboardingWizard, {
      childrenList: [
        {
          id: '00000000-0000-4000-8000-000000000010',
          nickname: 'Bé An',
          ageBand: '4-6',
          consentActive: true,
          dataEpoch: 1,
        },
      ],
      childId: '00000000-0000-4000-8000-000000000010',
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
  assert.equal(emojiRx.test(onboardingHtml), false);
  assert.equal(onboardingHtml.includes('Kiểm tra micro'), true);

  const adminHtml = renderToStaticMarkup(
    React.createElement(AdminConsole, {
      userRole: 'ADMIN',
      busy: false,
      contentQueue: [],
      contentTotalCount: 0,
      sampleBatches: [],
      adminExercises: [],
      emailLogs: [],
      adminUsers: [],
      opsMetrics: null,
      auditEvents: [],
      onFilterQueue: () => {},
      onDecideContentItem: () => {},
      onBulkDecideContentItems: () => {},
      onSubmitSampleBatch: () => {},
      onChangeExerciseStatus: () => {},
      onCreateAdminExercise: () => {},
      onUpdateUser: () => {},
    }),
  );
  assert.equal(emojiRx.test(adminHtml), false);

  const libraryIdleHtml = renderToStaticMarkup(
    React.createElement(VoiceLibraryShowcase, {
      initialExercises: makeSampleExercises(14),
      autoFetch: false,
    }),
  );
  assert.equal(
    libraryIdleHtml.includes('data-testid="library.now-playing.dock"'),
    false,
    '/library must not render now-playing dock before user selects or plays a card',
  );
});
