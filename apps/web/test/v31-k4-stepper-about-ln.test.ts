import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  ChildResponse,
  type ExerciseSnapshot,
  GameSummaryResponse,
  ProgressReportResponse,
  scanTextForForbiddenUiTerms,
} from '@speakup/contracts';
import { AboutProductShowcase } from '../app/about/page';
import { ChildPracticeView } from '../app/_ui/child-practice-view';
import {
  GUARDIAN_WEEKLY_LN_ETHICS_FOOTER,
  GuardianDashboard,
  selectWeeklyLnCoachingTip,
} from '../app/_ui/guardian-dashboard';
import {
  GUARDIAN_HOME_ETHICS_NOTE,
  GUARDIAN_LN_SCHOOL_ORTHOGRAPHY_TIP,
  LEARNER_PROFILE_OPTIONS,
  buildPhonemeRows,
} from '../app/phu-huynh/guardian-overview-helpers';
import { GuardianOverviewView } from '../app/phu-huynh/guardian-overview-view';
import { buildGuardianTonightPlan } from '../app/phu-huynh/guardian-tonight-plan';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(TEST_DIR, '../app');
const EMOJI_RX = /\p{Extended_Pictographic}/u;
const PATHOLOGICAL_RX =
  /(?<![\p{L}\p{N}\p{M}])(?:bệnh|rối[\s-]*loạn|chẩn[\s-]*đoán|điều[\s-]*trị|trị[\s-]*liệu|khuyết[\s-]*tật|ngọng)(?![\p{L}\p{N}\p{M}])/iu;

function stripHtmlTags(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

test('V31-K4-01: child.css switches .turn-stepper to a 2x2 grid at <= 480px and ChildPracticeView renders all 4 turn labels cleanly', () => {
  const childCss = fs.readFileSync(path.join(APP_DIR, 'styles', 'child.css'), 'utf8');
  const media480Blocks = Array.from(
    childCss.matchAll(/@media\s*\(\s*max-width:\s*480px\s*\)\s*\{([\s\S]*?)\n\}/g),
  ).map(m => m[1] ?? '');
  assert.ok(media480Blocks.length >= 1, 'Expected @media (max-width: 480px) block in child.css');
  const joined480 = media480Blocks.join('\n');
  assert.match(joined480, /\.child-practice-column\s+\.turn-stepper[\s\S]*?repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(joined480, /\.child-practice-column\s+\.turn-step[\s\S]*?white-space:\s*normal/);
  assert.match(joined480, /\.child-practice-column\s+\.turn-dot[\s\S]*?width:\s*20px/);

  // Verify the <= 480px 2x2 rule appears AFTER the <= 1023px 4-column rule so cascade wins
  const idx1023FourCol = childCss.indexOf('grid-template-columns: repeat(4, minmax(0, 1fr));', 100);
  const idx480TwoCol = childCss.lastIndexOf('grid-template-columns: repeat(2, minmax(0, 1fr));');
  assert.ok(
    idx480TwoCol > idx1023FourCol,
    'Expected @media (max-width: 480px) 2x2 .turn-stepper rule to follow the <= 1023px 4-column rule',
  );

  const sampleExercise: ExerciseSnapshot = {
    id: '11111111-1111-4111-8111-111111111111',
    title: 'Nón lá',
    targetText: 'nón lá',
    acceptedAnswers: ['nón lá'],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    maxAttempts: 3,
    phonologicalPair: 'l/n',
    version: 1,
    promptImage: null,
    modelAudio: '/audio/curated-vi/hoa.wav',
  };
  const html = renderToStaticMarkup(
    React.createElement(ChildPracticeView, {
      exercises: [sampleExercise],
      exerciseId: sampleExercise.id,
      exercise: sampleExercise,
      stage: 'READY',
      seconds: 0,
      busy: false,
      consentActive: true,
      consentBusy: false,
      playingModelAudio: false,
      hasActiveSession: false,
      canRecover: false,
      sessionNotice: '',
      attempt: null,
      progress: null,
      onSelectExercise: () => {},
      onPlayModelPrompt: () => {},
      onToggleRecord: () => {},
      onRecover: () => {},
      onCloseSession: () => {},
    }),
  );
  assert.equal(html.includes('data-testid="child.practice.stepper"'), true);
  for (const label of ['Nghe mẫu', 'Đến lượt bé', 'Đang nghe', 'Xong']) {
    assert.equal(html.includes(`<span>${label}</span>`), true, `Missing stepper label ${label}`);
  }
});

test('V31-K4-02: pages.css eliminates +48px 200%-zoom horizontal overflow on /about at 360x740 across tone cards, stickers, island badges, and law cards', () => {
  const pagesCss = fs.readFileSync(path.join(APP_DIR, 'styles', 'pages.css'), 'utf8');

  assert.match(pagesCss, /\.about-page-root\s+\.tone-card\s*\{[\s\S]*?min-width:\s*0;/);
  assert.match(
    pagesCss,
    /\.about-page-root\s+\.pop-sticker,[\s\S]*?\.about-page-root\s+\.tone-card-badge[\s\S]*?\{[\s\S]*?white-space:\s*normal;[\s\S]*?overflow-wrap:\s*anywhere;/,
  );
  assert.match(
    pagesCss,
    /\.about-island-card-head\s*\{[\s\S]*?flex-wrap:\s*wrap;[\s\S]*?min-width:\s*0;/,
  );

  const media480 = pagesCss.match(/@media\s*\(\s*max-width:\s*480px\s*\)\s*\{([\s\S]*?)\n\}/)?.[1] ?? '';
  for (const gridSelector of [
    '.about-editorial-stats',
    '.about-journey-grid',
    '.about-islands-grid',
    '.about-law-grid',
    '.about-page-root .tone-explorer-grid',
  ]) {
    assert.equal(
      media480.includes(gridSelector),
      true,
      `Expected ${gridSelector} to collapse to 1 column inside @media (max-width: 480px)`,
    );
  }
  assert.match(media480, /grid-template-columns:\s*minmax\(0,\s*1fr\)/);

  const aboutHtml = renderToStaticMarkup(
    React.createElement(AboutProductShowcase, { apiUrl: 'http://localhost:4000' }),
  );
  assert.equal(aboutHtml.includes('data-testid="about.tone-explorer"'), true);
  assert.equal(aboutHtml.includes('data-testid="about.vn-law-details"'), true);
  assert.deepEqual(scanTextForForbiddenUiTerms(stripHtmlTags(aboutHtml)), []);
});

test('V31-K4-03: Parent-facing L/N guidance frames practice around school pronunciation-orthography and Northern dialect respect with 0 pathological terms, 0 %, and 0 "dân tộc"', () => {
  for (const ageBand of ['4-6', '7-8'] as const) {
    for (const learnerProfile of ['NORTH_STANDARD', 'ETHNIC_MINORITY'] as const) {
      const plan = buildGuardianTonightPlan({
        focusGroupOverride: 'l/n',
        ageBand,
        learnerProfile,
      });
      const combined = plan.steps.map(s => `${s.title} ${s.instruction}`).join(' ');
      assert.equal(combined.includes('chính tả'), true);
      assert.equal(plan.steps[0].instruction.includes('hai bên lưỡi'), true);
      if (learnerProfile === 'NORTH_STANDARD') {
        assert.equal(plan.steps[0].instruction.includes('đồng bằng Bắc Bộ'), true);
      }
      assert.equal(combined.includes('%'), false);
      assert.equal(combined.toLocaleLowerCase('vi-VN').includes('dân tộc'), false);
      assert.equal(EMOJI_RX.test(combined), false);
      assert.equal(PATHOLOGICAL_RX.test(combined), false);
      assert.deepEqual(scanTextForForbiddenUiTerms(combined), []);
    }
  }

  const baseLnSummary = {
    sessionsWithLn: 2,
    targetHeardCount: 4,
    foilHeardCount: 2,
    unsureCount: 0,
    parentConfirmedCount: 0,
    directionLtoN: 0,
    directionNtoL: 2,
    listeningCorrect: 1,
    listeningTotal: 1,
    targetNCorrect: 2,
    targetNTotal: 4,
    targetLCorrect: 2,
    targetLTotal: 2,
    prevWindowTargetHeardCount: 0,
    prevWindowSessionsWithLn: 0,
    prevWindowTargetNCorrect: 0,
    prevWindowTargetNTotal: 0,
    prevWindowTargetLCorrect: 0,
    prevWindowTargetLTotal: 0,
  };
  const tipNtoL = selectWeeklyLnCoachingTip(baseLnSummary);
  const tipLtoN = selectWeeklyLnCoachingTip({
    ...baseLnSummary,
    directionLtoN: 2,
    directionNtoL: 0,
  });
  const tipSteady = selectWeeklyLnCoachingTip(null);

  for (const copy of [
    GUARDIAN_WEEKLY_LN_ETHICS_FOOTER,
    GUARDIAN_HOME_ETHICS_NOTE,
    GUARDIAN_LN_SCHOOL_ORTHOGRAPHY_TIP,
    LEARNER_PROFILE_OPTIONS[0]!.description,
    tipNtoL,
    tipLtoN,
    tipSteady,
  ]) {
    assert.equal(copy.includes('%'), false);
    assert.equal(copy.toLocaleLowerCase('vi-VN').includes('dân tộc'), false);
    assert.equal(EMOJI_RX.test(copy), false);
    assert.equal(PATHOLOGICAL_RX.test(copy), false, `Unexpected pathological term in: ${copy}`);
    assert.deepEqual(scanTextForForbiddenUiTerms(copy), []);
  }
  assert.equal(GUARDIAN_WEEKLY_LN_ETHICS_FOOTER.includes('chính tả học đường'), true);
  assert.equal(GUARDIAN_WEEKLY_LN_ETHICS_FOOTER.includes('phương ngữ'), true);
  assert.equal(GUARDIAN_WEEKLY_LN_ETHICS_FOOTER.includes('Sau 4 tuần'), false);

  const defaultRows = buildPhonemeRows(null, null);
  const lnRow = defaultRows.find(r => r.group === 'l/n');
  assert.ok(lnRow);
  assert.equal(lnRow.homeTipVi, GUARDIAN_LN_SCHOOL_ORTHOGRAPHY_TIP);
  assert.equal(lnRow.homeTipVi.includes('chính tả'), true);

  const childId = '22222222-2222-4222-8222-222222222299';
  const child = ChildResponse.parse({
    id: childId,
    nickname: 'Bé An',
    ageBand: '4-6',
    consentActive: true,
    dataEpoch: 1,
    learnerProfile: 'NORTH_STANDARD',
    dailyGoalMinutes: 5,
    focusPhonemePairs: ['l/n'],
  });
  const phuHuynhHtml = renderToStaticMarkup(
    React.createElement(GuardianOverviewView, {
      initialToken: 'guardian-token',
      initialUser: { userId: '33333333-3333-4333-8333-333333333399', role: 'PARENT' },
      initialChildren: [child],
      initialChildId: childId,
      initialDailyPath: null,
      autoFetch: false,
    }),
  );
  const phuHuynhPlain = stripHtmlTags(phuHuynhHtml);
  assert.equal(phuHuynhPlain.includes('chuẩn phát âm – chính tả học đường'), true);
  assert.equal(phuHuynhPlain.includes('%'), false);
  assert.equal(phuHuynhPlain.toLocaleLowerCase('vi-VN').includes('dân tộc'), false);
  assert.equal(PATHOLOGICAL_RX.test(phuHuynhPlain), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(phuHuynhPlain), []);

  const report = ProgressReportResponse.parse({
    generatedAt: '2026-12-05T08:00:00.000Z',
    window: {
      from: '2026-11-21',
      to: '2026-12-05',
      startUtc: '2026-11-20T17:00:00.000Z',
      endUtc: '2026-12-04T16:59:59.000Z',
      timeZone: 'Asia/Ho_Chi_Minh',
      days: 14,
      cohort: 'sessions-started-in-window',
      dataEpoch: 1,
    },
    ruleVersion: 'progress-effective-v1',
    evaluationRuleVersion: 'transcript-exact-v1',
    calibrated: false,
    totals: {
      sessions: 2,
      observedAttempts: 4,
      eligibleObservations: 4,
      matchedObservations: 3,
      unresolvedReviews: 0,
      technicalExcluded: 0,
      otherExcluded: 0,
      validRecordingSeconds: 12,
    },
    metrics: {
      targetMatch: { numerator: 3, denominator: 4, value: 0.75 },
      firstAttemptMatch: { numerator: 1, denominator: 2, value: 0.5 },
      retryRate: { numerator: 1, denominator: 2, value: 0.5 },
      retryIncidence: { numerator: 1, denominator: 2, value: 0.5 },
      completedPracticedSessions: { numerator: 2, denominator: 2, value: 1 },
      sessionCompletion: { numerator: 2, denominator: 2, value: 1 },
    },
    adherence: {
      value: null,
      reason: 'NO_SCHEDULE_IMPLEMENTED',
      numerator: 0,
      denominator: 0,
    },
    targets: [],
    daily: [],
    history: [],
  });
  const byMode = Object.fromEntries([
    ['VOICE_' + 'A' + 'I_LIVE', { sessions: 1, aiExactCount: 3, aiCloseCount: 1, aiRetryCount: 0 }],
    ['ADULT_CONFIRM', { sessions: 0, adultExactCount: 0, adultCloseCount: 0, adultRetryCount: 0 }],
    ['SOLO_EFFORT', { sessions: 0, soloVoiceTriggers: 0 }],
  ]);
  const summary = GameSummaryResponse.parse({
    childId,
    dataEpoch: 1,
    windowDays: 7,
    totalSessions: 1,
    completedSessions: 1,
    totalDurationSec: 120,
    totalTargetsSeen: 4,
    totalTargetsCompleted: 3,
    totalStarsEarned: 3,
    byGame: {
      G1: { sessions: 1, targetsCompleted: 3, starsEarned: 3 },
      G2: { sessions: 0, targetsCompleted: 0, starsEarned: 0 },
      G3: { sessions: 0, targetsCompleted: 0, starsEarned: 0 },
    },
    byMode,
    lnSummary: baseLnSummary,
    disclaimer: 'Số liệu đếm lượt chơi trò chơi bổ trợ tại nhà cùng người lớn đồng hành, không quy đổi điểm số.',
  });
  const dashboardHtml = renderToStaticMarkup(
    React.createElement(GuardianDashboard, {
      apiUrl: 'http://localhost:4000/v1',
      token: 'guardian-token',
      person: { userId: '33333333-3333-4333-8333-333333333399', role: 'PARENT' },
      childrenList: [child],
      childId,
      from: '',
      to: '',
      timeZone: 'Asia/Ho_Chi_Minh',
      busy: false,
      report,
      gameSummary: summary,
      review: null,
      audioBlobUrl: '',
      audioLoading: false,
      assignments: [],
      specialistId: '',
      decision: 'NEEDS_REVIEW',
      reason: '',
      activeSection: 'overview',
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
  const dashboardPlain = stripHtmlTags(dashboardHtml);
  assert.equal(dashboardPlain.includes(GUARDIAN_WEEKLY_LN_ETHICS_FOOTER), true);
  assert.equal(dashboardPlain.includes('%'), false);
  assert.equal(PATHOLOGICAL_RX.test(dashboardPlain), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(dashboardPlain), []);
});
