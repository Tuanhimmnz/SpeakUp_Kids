import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  AdminChildDetail360Response,
  GameSummaryResponse,
  PracticePlanResponse,
  ProgressReportResponse,
  RecommendationResponse,
  scanTextForForbiddenUiTerms,
} from '@speakup/contracts';
import {
  PracticePlanPanel,
  formatFocusPhonemeBadge,
  matchChildFocusPhonemePair,
} from '../app/PracticePlanPanel';
import { AdminConsole } from '../app/_ui/admin-console';
import {
  GUARDIAN_WEEKLY_LN_ETHICS_FOOTER,
  GuardianDashboard,
  buildParentWeeklySummary,
  buildWeeklyLnTrend,
  computeEffectiveCompletedSessions,
  selectWeeklyLnCoachingTip,
} from '../app/_ui/guardian-dashboard';
import { GuardianPhonemeAnalytics } from '../app/_ui/guardian-phoneme-analytics';
import {
  SagittalVocalTractCoach,
  inferVocalTractMode,
} from '../app/_ui/sagittal-vocal-tract-coach';
import {
  LN_RUNNER_CURATED_PHRASES,
  NonLaRunnerArcade,
} from '../app/components/speech-games/nonla-runner-arcade';
import {
  compareLnWords,
  computeLiveSpokenMatch,
  createZeroCloudRollingWaveQueue,
  extractViInitials,
  invertLnInitials,
} from '../app/components/speech-games/live-speech-matcher';

(globalThis as Record<string, unknown>).React = React;

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(TEST_DIR, '../app');
const EMOJI_RX = /[\p{Extended_Pictographic}\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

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

test('V35-01: buildParentWeeklySummary + GuardianDashboard static render with gameSummary.lnSummary renders weekly L/N card, 4-week SLP guidance, zero %, zero forbidden UI terms, and consistent completed-session counts', () => {
  // 1. Canonical completed-session count never contradicts between report tiles and weekly summary
  const reportWithFreeSessions = ProgressReportResponse.parse({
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
      sessions: 5,
      observedAttempts: 9,
      eligibleObservations: 8,
      matchedObservations: 6,
      unresolvedReviews: 1,
      technicalExcluded: 0,
      otherExcluded: 0,
      validRecordingSeconds: 42.5,
    },
    metrics: {
      targetMatch: { numerator: 6, denominator: 8, value: 0.75 },
      firstAttemptMatch: { numerator: 4, denominator: 5, value: 0.8 },
      retryRate: { numerator: 1, denominator: 5, value: 0.2 },
      retryIncidence: { numerator: 1, denominator: 5, value: 0.2 },
      completedPracticedSessions: { numerator: 5, denominator: 5, value: 1 },
      sessionCompletion: { numerator: 5, denominator: 5, value: 1 },
    },
    adherence: {
      value: 0,
      reason: 'SCHEDULED_PLAN_SESSIONS',
      numerator: 0,
      denominator: 8,
    },
    targets: [
      {
        exerciseId: '00000000-0000-4000-8000-000000000201',
        version: 1,
        title: 'Nồi cơm nóng',
        eligibleObservations: 4,
        eligibleSessions: 3,
        targetMatch: { numerator: 3, denominator: 4, value: 0.75 },
        firstAttemptMatch: { numerator: 2, denominator: 3, value: 0.67 },
        practiceCriteria: 'PRACTICE_CRITERIA_MET',
      },
    ],
    daily: [
      { date: '2026-12-03', observedAttempts: 4, eligibleObservations: 4, matchedObservations: 3 },
      { date: '2026-12-04', observedAttempts: 5, eligibleObservations: 4, matchedObservations: 3 },
    ],
    history: [
      {
        attemptId: '00000000-0000-4000-8000-000000000501',
        sessionId: '00000000-0000-4000-8000-000000000601',
        exerciseTitle: 'Nồi cơm nóng',
        createdAt: '2026-12-04T11:30:00.000Z',
        jobStatus: 'COMPLETED',
        automaticFeedback: 'TARGET_MATCHED',
        effectiveDecision: 'TARGET_MATCHED',
        effectiveRevision: 0,
      },
    ],
  });

  const effectiveCompleted = computeEffectiveCompletedSessions(reportWithFreeSessions);
  assert.equal(effectiveCompleted, 5);

  const summarySentence = buildParentWeeklySummary({
    windowDays: 14,
    scheduledSessions: 8,
    completedSessions: effectiveCompleted,
    adherenceCompletedSessions: 0,
    eligibleObservations: 8,
    matchedObservations: 6,
  });
  assert.equal(summarySentence.includes('bé đã hoàn thành 5 buổi luyện'), true);
  assert.equal(summarySentence.includes('luyện xong 0 trong 8'), false);
  assert.equal(summarySentence.includes('%'), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(summarySentence), []);

  // Reverse direction: adherenceCompletedSessions higher than reportCompletedSessions still resolves to Math.max
  const summaryFromAdherenceMax = buildParentWeeklySummary({
    windowDays: 7,
    scheduledSessions: 8,
    completedSessions: 2,
    adherenceCompletedSessions: 5,
    eligibleObservations: 8,
    matchedObservations: 6,
  });
  assert.equal(summaryFromAdherenceMax.includes('bé đã hoàn thành 5 trong 8 buổi theo kế hoạch'), true);
  assert.equal(summaryFromAdherenceMax.includes('%'), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(summaryFromAdherenceMax), []);

  // 2. GameSummary with lnSummary (week-over-week up trend + N->L dominant coaching tip)
  const childId = '00000000-0000-4000-8000-000000000077';
  const gameSummaryWithLn = GameSummaryResponse.parse({
    childId,
    dataEpoch: 1,
    windowDays: 7,
    totalSessions: 4,
    completedSessions: 4,
    totalDurationSec: 420,
    totalTargetsSeen: 12,
    totalTargetsCompleted: 9,
    totalStarsEarned: 11,
    byGame: {
      G1: { sessions: 2, targetsCompleted: 5, starsEarned: 6 },
      G2: { sessions: 1, targetsCompleted: 2, starsEarned: 3 },
      G3: { sessions: 1, targetsCompleted: 2, starsEarned: 2 },
    },
    byMode: {
      VOICE_AI_LIVE: { sessions: 3, aiExactCount: 7, aiCloseCount: 1, aiRetryCount: 1 },
      ADULT_CONFIRM: { sessions: 1, adultExactCount: 2, adultCloseCount: 0, adultRetryCount: 0 },
      SOLO_EFFORT: { sessions: 0, soloVoiceTriggers: 0 },
    },
    lnSummary: {
      sessionsWithLn: 4,
      targetHeardCount: 7,
      foilHeardCount: 2,
      unsureCount: 2,
      parentConfirmedCount: 2,
      directionLtoN: 1,
      directionNtoL: 3,
      listeningCorrect: 5,
      listeningTotal: 6,
      targetNCorrect: 3,
      targetNTotal: 4,
      targetLCorrect: 4,
      targetLTotal: 5,
      prevWindowTargetHeardCount: 3,
      prevWindowSessionsWithLn: 2,
      prevWindowTargetNCorrect: 1,
      prevWindowTargetNTotal: 3,
      prevWindowTargetLCorrect: 2,
      prevWindowTargetLTotal: 4,
    },
    disclaimer:
      'Số liệu đếm lượt chơi trò chơi bổ trợ tại nhà cùng người lớn đồng hành, không quy đổi điểm số.',
  });

  assert.deepEqual(buildWeeklyLnTrend(gameSummaryWithLn.lnSummary), {
    kind: 'up',
    label: 'Tăng so với tuần trước (3 / 7 → 7 / 9)',
  });
  assert.equal(
    selectWeeklyLnCoachingTip(gameSummaryWithLn.lnSummary),
    'Gợi ý tối nay: đặt nhẹ ngón tay lên cánh mũi bé khi ngân âm N (như «nửa», «nón») để cảm nhận độ rung nhẹ, giúp con gắn khẩu hình với mặt chữ N khi đọc – viết chính tả ở trường.',
  );
  assert.equal(
    selectWeeklyLnCoachingTip({
      ...gameSummaryWithLn.lnSummary!,
      directionNtoL: 0,
      directionLtoN: 2,
    }),
    'Gợi ý tối nay: cho bé hát nhịp la-la-la để đầu lưỡi chạm lợi trên rồi bật nhẹ ra miệng (như «lửa», «lá»), giúp con nhận rõ chữ L theo chuẩn phát âm – chính tả học đường.',
  );
  assert.equal(
    selectWeeklyLnCoachingTip({
      ...gameSummaryWithLn.lnSummary!,
      directionNtoL: 0,
      directionLtoN: 0,
    }),
    'Gợi ý tối nay: duy trì 5–10 phút nghe phân biệt cặp từ L / N theo nghĩa và gọi tên tranh cùng bé trên nền tôn trọng giọng nói tự nhiên của gia đình.',
  );

  const baseGuardianProps = {
    apiUrl: 'http://localhost:4000/v1',
    token: 'synthetic-token',
    person: { userId: '00000000-0000-4000-8000-000000000090', role: 'PARENT' as const },
    childrenList: [
      {
        id: childId,
        nickname: 'Bé Bông',
        ageBand: '4-6' as const,
        consentActive: true,
        dataEpoch: 1,
        currentStage: 'STAGE_1_ARTICULATION' as const,
        focusPhonemePairs: ['l/n'],
      },
    ],
    childId,
    from: '',
    to: '',
    timeZone: 'Asia/Ho_Chi_Minh',
    busy: false,
    report: reportWithFreeSessions,
    gameSummary: gameSummaryWithLn,
    review: null,
    audioBlobUrl: '',
    audioLoading: false,
    assignments: [],
    specialistId: '',
    decision: 'NEEDS_REVIEW',
    reason: '',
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
  };

  const overviewHtml = renderToStaticMarkup(
    React.createElement(GuardianDashboard, {
      ...baseGuardianProps,
      activeSection: 'overview',
    }),
  );
  const reportHtml = renderToStaticMarkup(
    React.createElement(GuardianDashboard, {
      ...baseGuardianProps,
      activeSection: 'report',
    }),
  );

  for (const html of [overviewHtml]) {
    const plain = stripHtmlTags(html);
    assert.equal(html.includes('data-testid="guardian.weekly-ln-card"'), true);
    assert.equal(html.includes('data-testid="guardian.weekly-ln-card.review-btn"'), true);
    assert.equal(plain.includes('Tuần này của Bé Bông'), true);
    assert.equal(plain.includes('Thời gian tập tuần này: 12 phút'), true);
    assert.equal(plain.includes('Âm N nghe rõ: 3 / 4 lượt'), true);
    assert.equal(plain.includes('Âm L nghe rõ: 4 / 5 lượt'), true);
    assert.equal(plain.includes('Tăng so với tuần trước (3 / 7 → 7 / 9)'), true);
    assert.equal(plain.includes('Cần bố mẹ nghe thêm: 2 lượt'), true);
    assert.equal(plain.includes('Lượt chưa chắc không tính vào kết quả của bé'), true);
    assert.equal(
      plain.includes(
        'Gợi ý tối nay: đặt nhẹ ngón tay lên cánh mũi bé khi ngân âm N (như «nửa», «nón») để cảm nhận độ rung nhẹ, giúp con gắn khẩu hình với mặt chữ N khi đọc – viết chính tả ở trường.',
      ),
      true,
    );
    assert.equal(plain.includes('Nhật ký & Nghe lại'), true);
    assert.equal(plain.includes(GUARDIAN_WEEKLY_LN_ETHICS_FOOTER), true);
    assert.equal(
      plain.includes(
        'rèn chuẩn phát âm – chính tả học đường, tôn trọng thói quen phương ngữ vùng miền',
      ),
      true,
    );
    assert.equal(html.includes('<strong>5</strong><span>Buổi luyện bé đã hoàn thành</span>'), true);
    assert.equal(plain.includes('%'), false, 'Guardian surface must contain 0 % symbols');
    assert.equal(EMOJI_RX.test(plain), false, 'Guardian surface must contain 0 raw emojis');
    assert.deepEqual(scanTextForForbiddenUiTerms(plain), []);
  }

  // Report view weekly summary box agrees on 5 completed sessions and uses consumer-friendly Vietnamese labels
  const reportPlain = stripHtmlTags(reportHtml);
  assert.equal(reportPlain.includes('bé đã hoàn thành 5 buổi luyện'), true);
  assert.equal(reportPlain.includes('luyện xong 0 trong 8'), false);
  assert.equal(reportPlain.includes('Tóm tắt tự động'), true);
  assert.equal(reportPlain.includes('Bản mẫu xác định'), false);
  assert.equal(reportPlain.includes('Mở Ma trận 10 nhóm âm & Ghim bài (1) ▾'), true);

  // Graceful zero-turn L/N card state
  const emptyLnHtml = renderToStaticMarkup(
    React.createElement(GuardianDashboard, {
      ...baseGuardianProps,
      gameSummary: {
        ...gameSummaryWithLn,
        totalDurationSec: 0,
        lnSummary: {
          sessionsWithLn: 0,
          targetHeardCount: 0,
          foilHeardCount: 0,
          unsureCount: 0,
          parentConfirmedCount: 0,
          directionLtoN: 0,
          directionNtoL: 0,
          listeningCorrect: 0,
          listeningTotal: 0,
          targetNCorrect: 0,
          targetNTotal: 0,
          targetLCorrect: 0,
          targetLTotal: 0,
          prevWindowTargetHeardCount: 0,
          prevWindowSessionsWithLn: 0,
          prevWindowTargetNCorrect: 0,
          prevWindowTargetNTotal: 0,
          prevWindowTargetLCorrect: 0,
          prevWindowTargetLTotal: 0,
        },
      },
    }),
  );
  const emptyLnPlain = stripHtmlTags(emptyLnHtml);
  assert.equal(emptyLnPlain.includes('Chưa có lượt L/N tuần này'), true);
  assert.equal(emptyLnPlain.includes('%'), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(emptyLnPlain), []);

  // 3. PracticePlanPanel highlights and prioritizes child.focusPhonemePairs ('Đúng mục tiêu L / N')
  assert.equal(matchChildFocusPhonemePair('lá non', ['l/n']), 'l/n');
  assert.equal(formatFocusPhonemeBadge('l/n'), 'Đúng mục tiêu L / N');

  const exNonLn = {
    id: '00000000-0000-4000-8000-000000000701',
    title: 'Con cá vàng',
    targetText: 'con cá',
    acceptedAnswers: ['con cá'],
    contentUnit: 'WORD' as const,
    interactionMode: 'LISTEN_REPEAT' as const,
    version: 1,
    maxAttempts: 5,
    modelAudio: '/audio/curated-vi/ca.wav',
    promptImage: '/illustrations/items/con-ca.svg',
  };
  const exLn = {
    id: '00000000-0000-4000-8000-000000000702',
    title: 'Lá non xanh',
    targetText: 'lá non',
    acceptedAnswers: ['lá non'],
    contentUnit: 'WORD' as const,
    interactionMode: 'LISTEN_REPEAT' as const,
    version: 1,
    maxAttempts: 5,
    modelAudio: '/audio/curated-vi/la.wav',
    promptImage: '/illustrations/items/chiec-la.svg',
  };

  const planHtml = renderToStaticMarkup(
    React.createElement(PracticePlanPanel, {
      token: '',
      childId,
      focusPhonemePairs: ['l/n'],
      initialSuggestions: RecommendationResponse.parse({
        generatedAt: '2026-12-05T08:00:00.000Z',
        ruleVersion: 'practice-recommendation-v1',
        calibrated: false,
        dataEpoch: 1,
        planRevision: 1,
        window: {
          fromUtc: '2026-11-21T00:00:00.000Z',
          toUtc: '2026-12-05T00:00:00.000Z',
          days: 14,
        },
        items: [
          {
            rank: 1,
            exercise: exNonLn,
            reasonCode: 'COLD_START',
            reason: 'Bài luyện khởi động nhẹ nhàng.',
            eligibleObservations: 2,
            matchedObservations: 1,
            notMatchedObservations: 1,
            lastPracticedAt: null,
          },
          {
            rank: 2,
            exercise: exLn,
            reasonCode: 'PLAN',
            reason: 'Bài luyện phân biệt âm đầu L / N.',
            eligibleObservations: 3,
            matchedObservations: 1,
            notMatchedObservations: 2,
            lastPracticedAt: null,
          },
        ],
        availableExercises: [exNonLn, exLn],
      }),
      initialPlan: PracticePlanResponse.parse({
        dataEpoch: 1,
        revisions: [
          {
            revision: 1,
            dataEpoch: 1,
            exerciseIds: [exLn.id],
            pinnedExerciseId: exLn.id,
            targetSessionsPerWeek: 4,
            actorId: '00000000-0000-4000-8000-000000000090',
            reason: 'Ưu tiên cặp âm L/N cho bé tuần này.',
            createdAt: '2026-12-04T10:00:00.000Z',
          },
        ],
      }),
    }),
  );
  assert.equal(planHtml.includes('Đúng mục tiêu L / N'), true);
  assert.equal(
    planHtml.indexOf('Lá non xanh') < planHtml.indexOf('Con cá vàng'),
    true,
    'L/N exercise matching focusPhonemePairs must appear before non-matching exercise',
  );
  const planPlain = stripHtmlTags(planHtml);
  assert.equal(planPlain.includes('%'), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(planPlain), []);
});

test('V35-02: Source-level and rendered de-jargon check on guardian-dashboard.tsx and admin-console.tsx', () => {
  const guardianSrc = fs.readFileSync(path.join(APP_DIR, '_ui/guardian-dashboard.tsx'), 'utf8');
  const adminSrc = fs.readFileSync(path.join(APP_DIR, '_ui/admin-console.tsx'), 'utf8');

  for (const [name, src] of [
    ['guardian-dashboard.tsx', guardianSrc],
    ['admin-console.tsx', adminSrc],
  ] as const) {
    assert.equal(
      /Master Admin CMS Tổng 360°/iu.test(src),
      false,
      `${name} must contain zero "Master Admin CMS Tổng 360°"`,
    );
    assert.equal(/SEP490/iu.test(src), false, `${name} must contain zero "SEP490"`);
    assert.equal(/O\(1\)\s*SQL/iu.test(src), false, `${name} must contain zero "O(1) SQL"`);
    assert.equal(
      /Hồ sơ Học viên 360°\s*·\s*Đồng bộ thời gian thực/iu.test(src),
      false,
      `${name} must contain zero "Hồ sơ Học viên 360° · Đồng bộ thời gian thực"`,
    );
    assert.equal(/Epoch dữ liệu/iu.test(src), false, `${name} must contain zero "Epoch dữ liệu"`);
  }

  assert.equal(/Admin CMS Tổng/iu.test(guardianSrc), false);
  assert.equal(/Ctrl\+K/iu.test(guardianSrc), false);

  const sampleChild360 = AdminChildDetail360Response.parse({
    child: {
      id: '22222222-2222-4222-8222-222222222222',
      guardianId: '11111111-1111-4111-8111-111111111111',
      guardianMaskedEmail: 'p***@example.test',
      guardianDisplayName: 'Mẹ Bé Bông',
      nickname: 'Bé Bông',
      ageBand: '4-6',
      currentStage: 'STAGE_1_ARTICULATION',
      focusPhonemePairs: ['l/n'],
      guardianNotes: null,
      consentActive: true,
      assentGrantedAt: null,
      dataEpoch: 2,
      sessionsCount: 4,
      attemptsCount: 8,
      matchedCount: 6,
      gameSessionsCount: 3,
      totalStars: 9,
      lastActiveAt: '2026-12-04T12:00:00.000Z',
      createdAt: '2026-11-01T00:00:00.000Z',
    },
    stageProgress: [],
    pairProgress: [],
    recentAttempts: [],
    recentGames: [],
    activePlan: null,
  });

  const adminHtml = renderToStaticMarkup(
    React.createElement(AdminConsole, {
      userRole: 'ADMIN',
      busy: false,
      activeSection: 'children',
      onSelectSection: () => {},
      selectedChild360: sampleChild360,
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
      onCreateAdminExercise: async () => false,
    }),
  );

  const adminPlain = stripHtmlTags(adminHtml);
  assert.equal(adminHtml.includes('data-testid="admin.console.root"'), true);
  assert.equal(adminHtml.includes('data-testid="admin.children.section"'), true);
  assert.equal(adminHtml.includes('data-testid="admin.children.detail-360"'), true);
  assert.equal(adminPlain.includes('Quản trị Hệ thống & Học liệu'), true);
  assert.equal(adminPlain.includes('Chi tiết Hồ sơ Bé'), true);
  assert.equal(adminPlain.includes('Phiên đồng ý: #2'), true);
  assert.equal(adminPlain.includes('TIẾN TRÌNH 5 BẬC'), true);
  assert.equal(adminPlain.includes('%'), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(adminPlain), []);
  assert.equal(EMOJI_RX.test(adminPlain), false);

  // Scoped ST9-06 CSS <-> JSX parity check for adult.css and owned adult UI components
  const adultCss = fs.readFileSync(path.join(APP_DIR, 'styles/adult.css'), 'utf8');
  assert.equal(adultCss.includes('!important'), false, 'adult.css must contain 0 !important');
  assert.equal(/:root\s*\{/.test(adultCss), false, 'adult.css must contain 0 :root blocks');

  const allCssFiles = [
    path.join(APP_DIR, 'style.css'),
    ...['tokens.css', 'base.css', 'primitives.css', 'guest.css', 'child.css', 'games.css', 'adult.css', 'pages.css'].map(
      name => path.join(APP_DIR, 'styles', name),
    ),
    path.join(APP_DIR, 'components/speech-games/speech-games.css'),
  ];
  const definedClasses = new Set<string>();
  for (const cssPath of allCssFiles) {
    const cssContent = fs.readFileSync(cssPath, 'utf8');
    for (const match of cssContent.matchAll(/\.([a-zA-Z_][a-zA-Z0-9_-]*)/g)) {
      if (match[1]) definedClasses.add(match[1]);
    }
  }

  for (const relPath of ['_ui/guardian-dashboard.tsx', '_ui/admin-console.tsx', 'PracticePlanPanel.tsx']) {
    const src = fs.readFileSync(path.join(APP_DIR, relPath), 'utf8');
    for (const m of src.matchAll(/className\s*=\s*['"]([^'"]+)['"]/g)) {
      for (const tok of (m[1] ?? '').trim().split(/\s+/)) {
        if (tok) {
          assert.equal(definedClasses.has(tok), true, `Missing CSS class "${tok}" in ${relPath}`);
        }
      }
    }
    for (const m of src.matchAll(/className\s*=\s*\{([\s\S]*?)\}/g)) {
      const expr = (m[1] ?? '').replace(/[!=]==?\s*['"][^'"]*['"]/g, '');
      for (const sm of expr.matchAll(/['"]([a-zA-Z0-9_\s-]+)['"]/g)) {
        for (const tok of (sm[1] ?? '').trim().split(/\s+/)) {
          if (tok && /^[a-z][a-z0-9_-]*$/.test(tok)) {
            assert.equal(definedClasses.has(tok), true, `Missing dynamic CSS class "${tok}" in ${relPath}`);
          }
        }
      }
    }
  }

  // Reverse parity check: zero orphaned classes in adult.css
  const walkTsFiles = (dir: string): string[] => {
    const out: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walkTsFiles(full));
      else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) out.push(full);
    }
    return out;
  };
  const usedJsxClasses = new Set<string>();
  for (const tsFile of walkTsFiles(APP_DIR)) {
    const src = fs.readFileSync(tsFile, 'utf8');
    for (const m of src.matchAll(/className\s*=\s*['"]([^'"]+)['"]/g)) {
      for (const tok of (m[1] ?? '').trim().split(/\s+/)) {
        if (tok) usedJsxClasses.add(tok);
      }
    }
    for (const tm of src.matchAll(/className\s*=\s*\{\s*`([^`]*)`\s*\}/g)) {
      const cleaned = (tm[1] ?? '').replace(/\$\{[\s\S]*?\}/g, ' ');
      for (const tok of cleaned.trim().split(/\s+/)) {
        if (tok && /^[a-z][a-z0-9_-]*$/.test(tok) && !tok.endsWith('-')) {
          usedJsxClasses.add(tok);
        }
      }
    }
    for (const m of src.matchAll(/className\s*=\s*\{([\s\S]*?)\}/g)) {
      const expr = (m[1] ?? '').replace(/[!=]==?\s*['"][^'"]*['"]/g, '');
      for (const sm of expr.matchAll(/['"]([a-zA-Z0-9_\s-]+)['"]/g)) {
        for (const tok of (sm[1] ?? '').trim().split(/\s+/)) {
          if (tok && /^[a-z][a-z0-9_-]*$/.test(tok)) usedJsxClasses.add(tok);
        }
      }
      for (const tm of expr.matchAll(/`([^`]+)`/g)) {
        const cleaned = (tm[1] ?? '').replace(/\$\{[^}]+\}/g, ' ');
        for (const tok of cleaned.trim().split(/\s+/)) {
          if (tok && /^[a-z][a-z0-9_-]*$/.test(tok) && !tok.endsWith('-')) usedJsxClasses.add(tok);
        }
      }
    }
  }
  const adultClean = adultCss
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/@keyframes\s+[\w-]+\s*\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g, '');
  const allowlist = new Set(['tone-teal', 'tone-amber', 'tone-purple', 'tone-neutral']);
  const orphanedAdult: string[] = [];
  for (const m of adultClean.matchAll(/(?<![0-9])\.([a-zA-Z_][a-zA-Z0-9_-]*)/g)) {
    const cls = m[1];
    if (cls && !usedJsxClasses.has(cls) && !allowlist.has(cls)) {
      orphanedAdult.push(cls);
    }
  }
  assert.deepEqual(orphanedAdult, []);
});

test('V36-01: SagittalVocalTractCoach & GuardianPhonemeAnalytics render anatomical N vs L contrast and 14-day/10-phoneme SVG charts with zero % and zero emojis', () => {
  assert.equal(inferVocalTractMode('no', 'l/n'), 'N_NASAL');
  assert.equal(inferVocalTractMode('lo', 'l/n'), 'L_LATERAL');
  assert.equal(inferVocalTractMode('tre xanh', 'tr/ch'), 'TR_RETROFLEX');
  assert.equal(inferVocalTractMode('chim sẻ', 'tr/ch'), 'CH_PALATAL');
  assert.equal(inferVocalTractMode('sóc nâu', 's/x'), 'S_FRICATIVE');
  assert.equal(inferVocalTractMode('xe đạp', 's/x'), 'X_ALVEOLAR');
  assert.equal(inferVocalTractMode('ngôi sao', 'ng/ngh'), 'NG_VELAR');

  const nHtml = renderToStaticMarkup(
    React.createElement(SagittalVocalTractCoach, {
      targetText: 'no',
      contrastText: 'lo',
      phonologicalPair: 'l/n',
      isAnimating: true,
      compact: true,
    }),
  );
  assert.equal(nHtml.includes('data-active-mode="N_NASAL"'), true);
  assert.equal(nHtml.includes('Khoang mũi MỞ'), true);
  const nPlain = stripHtmlTags(nHtml);
  assert.equal(nPlain.includes('%'), false);
  assert.equal(EMOJI_RX.test(nPlain), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(nPlain), []);

  const sampleReport = ProgressReportResponse.parse({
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
      sessions: 6,
      observedAttempts: 10,
      eligibleObservations: 10,
      matchedObservations: 8,
      unresolvedReviews: 0,
      technicalExcluded: 0,
      otherExcluded: 0,
      validRecordingSeconds: 48.0,
    },
    metrics: {
      targetMatch: { numerator: 8, denominator: 10, value: 0.8 },
      firstAttemptMatch: { numerator: 5, denominator: 6, value: 0.83 },
      retryRate: { numerator: 1, denominator: 6, value: 0.17 },
      retryIncidence: { numerator: 1, denominator: 6, value: 0.17 },
      completedPracticedSessions: { numerator: 6, denominator: 6, value: 1 },
      sessionCompletion: { numerator: 6, denominator: 6, value: 1 },
    },
    adherence: { value: null, reason: 'NO_SCHEDULE_IMPLEMENTED' },
    targets: [
      {
        exerciseId: '00000000-0000-4000-8000-000000000201',
        version: 1,
        title: 'Nồi cơm nóng',
        eligibleObservations: 5,
        eligibleSessions: 3,
        targetMatch: { numerator: 4, denominator: 5, value: 0.8 },
        firstAttemptMatch: { numerator: 3, denominator: 3, value: 1 },
        practiceCriteria: 'PRACTICE_CRITERIA_MET',
      },
    ],
    daily: [
      { date: '2026-12-03', observedAttempts: 5, eligibleObservations: 5, matchedObservations: 4 },
      { date: '2026-12-04', observedAttempts: 5, eligibleObservations: 5, matchedObservations: 4 },
    ],
    history: [],
  });

  const analyticsHtml = renderToStaticMarkup(
    React.createElement(GuardianPhonemeAnalytics, {
      childNickname: 'Bé Mèo (Mẫu Demo)',
      focusPhonemePairs: ['l/n', 'tr/ch'],
      report: sampleReport,
    }),
  );
  assert.equal(analyticsHtml.includes('data-testid="guardian.phoneme-analytics"'), true);
  assert.equal(analyticsHtml.includes('Mẫu Demo'), false);
  const analyticsPlain = stripHtmlTags(analyticsHtml);
  assert.equal(
    analyticsPlain.includes('NHỊP LUYỆN 14 NGÀY & BẢN ĐỒ 10 NHÓM ÂM TIẾNG VIỆT'),
    true,
  );
  assert.equal(analyticsPlain.includes('10 nhóm âm vị'), true);
  assert.equal(analyticsPlain.includes('7 nhóm âm vị'), false);
  assert.equal(analyticsPlain.includes('Âm cuối -N / -NG'), true);
  assert.equal(analyticsPlain.includes('Âm cuối -T / -C'), true);
  assert.equal(analyticsPlain.includes('Âm cuối -M / -P'), true);
  assert.equal(analyticsPlain.includes('%'), false);
  assert.equal(EMOJI_RX.test(analyticsPlain), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(analyticsPlain), []);
});

test('V37-01: Real-time live speech matcher (partial word-by-word karaoke, L/N swap detection, strict tone G2) and 60fps NonLaRunnerArcade pass all guardrails', async () => {
  assert.equal(invertLnInitials('Lươn nướng'), 'Nươn lướng');
  assert.equal(invertLnInitials('Lá non'), 'Ná lon');
  // Must preserve nh / ng / ngh without false N->L swap!
  assert.equal(invertLnInitials('Nghỉ ngơi nhà ngoại'), 'Nghỉ ngơi nhà ngoại');
  assert.deepEqual(extractViInitials('Nghệ nhân làm nón lá'), ['ngh', 'nh', 'l', 'n', 'l']);

  // 1. Mid-utterance partial word 1 -> spokenWordCount = 1, action = PARTIAL
  const partial1 = computeLiveSpokenMatch({
    targetText: 'Lươn nướng',
    heardText: 'lươn',
    foilText: 'Nươn lướng',
  });
  assert.equal(partial1.action, 'PARTIAL');
  assert.equal(partial1.spokenWordCount, 1);

  // 2. Mid-syllable interim word 2 ("lươn nương" while voicing "nướng") -> instant TARGET_MATCH!
  const instantHit = computeLiveSpokenMatch({
    targetText: 'Lươn nướng',
    heardText: 'lươn nương',
    foilText: 'Nươn lướng',
  });
  assert.equal(instantHit.action, 'TARGET_MATCH');
  assert.equal(instantHit.spokenWordCount, 2);

  // 3. Mispronounced L<->N swap ("Nươn lướng") -> FOIL_SWAP (triggers crouch instead of jump!)
  const swapped = computeLiveSpokenMatch({
    targetText: 'Lươn nướng',
    heardText: 'nươn lướng',
    foilText: 'Nươn lướng',
  });
  assert.equal(swapped.action, 'FOIL_SWAP');

  // 4. Strict tone mode for G2 6-Tone Crystal Jumper rejects wrong tone ("ma" for "má")
  const wrongTone = computeLiveSpokenMatch({
    targetText: 'cá',
    heardText: 'ca',
    strictTone: true,
  });
  assert.equal(wrongTone.action, 'NONE');
  const exactTone = computeLiveSpokenMatch({
    targetText: 'cá',
    heardText: 'cá',
    strictTone: true,
  });
  assert.equal(exactTone.action, 'TARGET_MATCH');

  // 5. Word-level L/N diff alignment
  const diff = compareLnWords('lá non', 'ná non');
  assert.equal(diff[0]?.status, 'ln-swap');
  assert.equal(diff[1]?.status, 'correct');

  // 6. Zero-Cloud rolling PCM mid-speech queue fires partial decode WHILE speaking + final on silence
  const observedJobs: Array<{ isFinal: boolean; durationMs: number }> = [];
  const rollingQueue = createZeroCloudRollingWaveQueue({
    rmsThreshold: 0.0085,
    partialIntervalMs: 320,
    minSpeechMsForPartial: 180,
    silenceHoldMs: 220,
    onDecodeJob: async job => {
      observedJobs.push({ isFinal: job.isFinal, durationMs: Math.round(job.durationMs) });
    },
  });
  const loudFrame = new Float32Array(2048).fill(0.06);
  const quietFrame = new Float32Array(2048).fill(0.0005);
  rollingQueue.acceptPcmFrame(quietFrame, 16000, 0);
  rollingQueue.acceptPcmFrame(loudFrame, 16000, 120);
  rollingQueue.acceptPcmFrame(loudFrame, 16000, 260);
  rollingQueue.acceptPcmFrame(loudFrame, 16000, 410);
  assert.equal(
    observedJobs.some(j => j.isFinal === false),
    true,
    'Rolling PCM queue must schedule an interim partial decode while the speaker is STILL speaking',
  );
  rollingQueue.acceptPcmFrame(quietFrame, 16000, 520);
  rollingQueue.acceptPcmFrame(quietFrame, 16000, 760);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(
    observedJobs.some(j => j.isFinal === true),
    true,
    'Rolling PCM queue must schedule a final decode after short trailing silence',
  );
  rollingQueue.destroy();

  // 7. NonLaRunnerArcade static render & 38+ curated L/N phrases check
  assert.ok(LN_RUNNER_CURATED_PHRASES.length >= 36);
  const runnerHtml = renderToStaticMarkup(
    React.createElement(NonLaRunnerArcade, {
      apiUrl: 'http://localhost:4000/v1',
      reducedMotion: true,
    }),
  );
  assert.equal(runnerHtml.includes('data-testid="nonla-runner-arcade"'), true);
  assert.equal(runnerHtml.includes('data-testid="nonla-runner.jump-phrase"'), true);
  assert.equal(runnerHtml.includes('data-testid="nonla-runner.duck-phrase"'), true);
  assert.equal(runnerHtml.includes('NHẢY QUA CỌC'), true);
  assert.equal(runnerHtml.includes('CÚI LƯỚT DÂY'), true);
  const runnerPlain = stripHtmlTags(runnerHtml);
  assert.equal(runnerPlain.includes('%'), false);
  assert.equal(EMOJI_RX.test(runnerPlain), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(runnerPlain), []);
});
