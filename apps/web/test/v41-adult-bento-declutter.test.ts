import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  AdminOverviewResponse,
  GameSummaryResponse,
  ProgressReportResponse,
  scanTextForForbiddenUiTerms,
} from '@speakup/contracts';
import { AdminConsole } from '../app/_ui/admin-console';
import { AdultWorkspaceView } from '../app/_ui/adult-workspace-view';
import {
  GuardianDashboard,
  formatPinnedPhonemePairLabel,
} from '../app/_ui/guardian-dashboard';
import { clearAppSession, setAppSession } from '../app/_ui/session-store';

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

test('V41-01: Guardian Overview renders single unified refresh action, active pinned focusPhonemePairs chips, crisp 2-week target copy, and zero % or forbidden terms', () => {
  assert.equal(formatPinnedPhonemePairLabel('l/n'), 'L / N');
  assert.equal(formatPinnedPhonemePairLabel('tr/ch'), 'TR / CH');
  assert.equal(formatPinnedPhonemePairLabel('hỏi/ngã'), 'Hỏi / Ngã');
  assert.equal(formatPinnedPhonemePairLabel('n/ng'), '-N / -NG');
  assert.equal(formatPinnedPhonemePairLabel('t/c'), '-T / -C');
  assert.equal(formatPinnedPhonemePairLabel('m/p'), '-M / -P');

  const childId = '22222222-2222-4222-8222-222222222222';
  const sampleReport = ProgressReportResponse.parse({
    generatedAt: '2026-12-08T08:00:00.000Z',
    window: {
      from: '2026-11-25',
      to: '2026-12-09',
      startUtc: '2026-11-24T17:00:00.000Z',
      endUtc: '2026-12-08T16:59:59.000Z',
      timeZone: 'Asia/Ho_Chi_Minh',
      days: 14,
      cohort: 'sessions-started-in-window',
      dataEpoch: 1,
    },
    ruleVersion: 'progress-effective-v1',
    evaluationRuleVersion: 'transcript-exact-v1',
    calibrated: false,
    totals: {
      sessions: 43,
      observedAttempts: 29,
      eligibleObservations: 13,
      matchedObservations: 13,
      unresolvedReviews: 16,
      technicalExcluded: 0,
      otherExcluded: 0,
      validRecordingSeconds: 85.0,
    },
    metrics: {
      targetMatch: { numerator: 13, denominator: 13, value: 1 },
      firstAttemptMatch: { numerator: 9, denominator: 10, value: 0.9 },
      retryRate: { numerator: 1, denominator: 10, value: 0.1 },
      retryIncidence: { numerator: 1, denominator: 10, value: 0.1 },
      completedPracticedSessions: { numerator: 10, denominator: 43, value: 0.23 },
      sessionCompletion: { numerator: 10, denominator: 43, value: 0.23 },
    },
    adherence: {
      value: 0,
      reason: 'SCHEDULED_PLAN_SESSIONS',
      numerator: 0,
      denominator: 8,
    },
    targets: [],
    daily: [
      { date: '2026-12-07', observedAttempts: 5, eligibleObservations: 4, matchedObservations: 4 },
    ],
    history: [],
  });

  const sampleGameSummary = GameSummaryResponse.parse({
    childId,
    dataEpoch: 1,
    windowDays: 7,
    totalSessions: 4,
    completedSessions: 4,
    totalDurationSec: 300,
    totalTargetsSeen: 10,
    totalTargetsCompleted: 9,
    totalStarsEarned: 12,
    byGame: {
      G1: { sessions: 2, targetsCompleted: 5, starsEarned: 6 },
      G2: { sessions: 1, targetsCompleted: 2, starsEarned: 3 },
      G3: { sessions: 1, targetsCompleted: 2, starsEarned: 3 },
    },
    byMode: {
      VOICE_AI_LIVE: { sessions: 4, aiExactCount: 9, aiCloseCount: 0, aiRetryCount: 1 },
      ADULT_CONFIRM: { sessions: 0, adultExactCount: 0, adultCloseCount: 0, adultRetryCount: 0 },
      SOLO_EFFORT: { sessions: 0, soloVoiceTriggers: 0 },
    },
    lnSummary: {
      sessionsWithLn: 4,
      targetHeardCount: 9,
      foilHeardCount: 1,
      unsureCount: 0,
      parentConfirmedCount: 0,
      directionLtoN: 0,
      directionNtoL: 1,
      listeningCorrect: 5,
      listeningTotal: 5,
      targetNCorrect: 4,
      targetNTotal: 5,
      targetLCorrect: 5,
      targetLTotal: 5,
      prevWindowTargetHeardCount: 6,
      prevWindowSessionsWithLn: 3,
      prevWindowTargetNCorrect: 3,
      prevWindowTargetNTotal: 5,
      prevWindowTargetLCorrect: 3,
      prevWindowTargetLTotal: 5,
    },
    disclaimer:
      'Số liệu đếm lượt chơi trò chơi bổ trợ tại nhà cùng người lớn đồng hành, không quy đổi điểm số.',
  });

  const overviewHtml = renderToStaticMarkup(
    React.createElement(GuardianDashboard, {
      apiUrl: 'http://localhost:4000/v1',
      token: 'synthetic-guardian-token',
      person: { userId: '00000000-0000-4000-8000-000000000090', role: 'PARENT' },
      childrenList: [
        {
          id: childId,
          nickname: 'Bé Mèo',
          ageBand: '4-6',
          consentActive: true,
          dataEpoch: 1,
          currentStage: 'STAGE_1_ARTICULATION',
          focusPhonemePairs: ['l/n', 'tr/ch'],
        },
      ],
      childId,
      from: '',
      to: '',
      timeZone: 'Asia/Ho_Chi_Minh',
      busy: false,
      activeSection: 'overview',
      onSelectSection: () => {},
      report: sampleReport,
      gameSummary: sampleGameSummary,
      review: null,
      audioBlobUrl: '',
      audioLoading: false,
      assignments: [],
      specialistId: '',
      decision: 'NEEDS_REVIEW',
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
    }),
  );

  const plain = stripHtmlTags(overviewHtml);

  // 1. Single unified refresh button (no duplicate "Tải lại danh sách")
  assert.equal(overviewHtml.includes('data-testid="guardian.refresh-report-btn"'), true);
  assert.equal(plain.includes('Tải báo cáo'), true);
  assert.equal(plain.includes('Tải lại danh sách'), false);

  // 2. Active pinned focusPhonemePairs chips surfaced in header row
  assert.equal(overviewHtml.includes('data-testid="guardian.overview.pinned-pairs"'), true);
  assert.equal(overviewHtml.includes('data-testid="guardian.overview.pinned-chip.l/n"'), true);
  assert.equal(overviewHtml.includes('data-testid="guardian.overview.pinned-chip.tr/ch"'), true);
  assert.equal(plain.includes('Đang ghim:'), true);
  assert.equal(plain.includes('L / N'), true);
  assert.equal(plain.includes('TR / CH'), true);

  // 3. Crisp 2-week target copy & zero redundant non-scoring pill / database jargon
  assert.equal(plain.includes('Quan sát, không phải điểm số'), true);
  assert.equal(plain.includes('Đếm số lần luyện, không phải bảng điểm'), false);
  assert.equal(plain.includes('Chỉ đếm số lần bé luyện'), false);
  assert.equal(plain.includes('10 / 8'), true);
  assert.equal(plain.includes('Mục tiêu 2 tuần (8 buổi)'), true);
  assert.equal(plain.includes('Gồm buổi theo lịch và buổi bé tự mở thêm'), true);
  assert.equal(plain.includes('Bản thu cần bố mẹ nghe lại'), true);
  assert.equal(plain.includes('Bản thu phòng luyện cần nghe lại'), false);
  assert.equal(plain.includes('Giọng: Chuẩn chính tả trường học'), true);
  assert.equal(plain.includes('Tăng so với tuần trước (6 / 10 → 9 / 10)'), true);
  assert.equal(plain.includes('gộp 14 ngày'), false);
  assert.equal(plain.includes('tuần này chưa đến ngày lịch cố định'), false);

  // 4. Zero %, zero raw emojis, zero clinical/shaming terms
  assert.equal(plain.includes('%'), false);
  assert.equal(EMOJI_RX.test(plain), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(plain), []);

  // 5. Mounted inside AdultWorkspaceView as PARENT: topbar omits duplicate "Làm mới" button so only 1 refresh button renders
  try {
    setAppSession(
      'guardian-ws-token',
      { userId: '00000000-0000-4000-8000-000000000090', role: 'PARENT' },
      true,
    );
    const fullGuardianWsHtml = renderToStaticMarkup(
      React.createElement(AdultWorkspaceView, { routeScope: 'guardian' }),
    );
    assert.equal(fullGuardianWsHtml.includes('data-testid="guardian.refresh-report-btn"'), true);
    assert.equal(fullGuardianWsHtml.includes('data-testid="workspace.refresh-btn"'), false);
  } finally {
    clearAppSession();
  }
});

test('V41-02: Admin Overview renders sleek 1-row executive status header + 2,622 approved metric without quadruple heading duplication', () => {
  const adminOverview = AdminOverviewResponse.parse({
    generatedAt: '2026-12-08T08:00:00.000Z',
    accounts: {
      totalUsers: 375,
      parentCount: 245,
      editorCount: 1,
      adminCount: 44,
      lockedCount: 0,
    },
    children: {
      totalChildren: 65,
      consentActiveCount: 64,
      age4to6Count: 43,
      age7to8Count: 22,
      byStage: {
        STAGE_1_ARTICULATION: 20,
        STAGE_2_SYLLABLE_TONE: 15,
        STAGE_3_WORD_POSITION: 12,
        STAGE_4_PHRASE_CARRIER: 10,
        STAGE_5_DIALOGUE_STORY: 8,
      },
    },
    curriculum: {
      totalExercises: 12630,
      approvedExercises: 2622,
      draftOrPendingExercises: 10008,
      byStage: {
        STAGE_1_ARTICULATION: 520,
        STAGE_2_SYLLABLE_TONE: 540,
        STAGE_3_WORD_POSITION: 530,
        STAGE_4_PHRASE_CARRIER: 522,
        STAGE_5_DIALOGUE_STORY: 510,
      },
    },
    activity7d: {
      practiceSessions: 8,
      practiceAttempts: 2,
      matchedAttempts: 2,
      gameSessions: 47,
      totalStarsEarned: 18,
    },
    services: {
      speechReady: true,
      speechModel: 'phowhisper-base-vi-short-v2',
      aiReady: true,
      aiModel: 'qwen2.5-local',
    },
  });

  const adminHtml = renderToStaticMarkup(
    React.createElement(AdminConsole, {
      userRole: 'ADMIN',
      busy: false,
      activeSection: 'overview',
      onSelectSection: () => {},
      adminOverview,
      contentQueue: [],
      contentTotalCount: 12630,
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

  const plain = stripHtmlTags(adminHtml);

  // 1. Sleek 1-row executive header with telemetry pills and zero duplicate .cms-role-pill badge
  assert.equal(adminHtml.includes('class="cms-role-pill"'), false);
  assert.equal(adminHtml.includes('data-testid="admin.services.telemetry"'), true);
  assert.equal(plain.includes('Quản trị Hệ thống & Học liệu'), true);
  assert.equal(plain.includes('Nhận dạng giọng nói: Sẵn sàng'), true);
  assert.equal(plain.includes('Trợ lý biên tập: Sẵn sàng'), true);

  // 2. All 7 compact module tabs preserved with concise 1-row labels + 2,622 approved metric
  for (const tabId of ['overview', 'children', 'accounts', 'catalog', 'queue', 'voice-lab', 'ops']) {
    assert.equal(
      adminHtml.includes(`data-testid="admin.cms.tab.${tabId}"`),
      true,
      `Expected admin.cms.tab.${tabId} in DOM`,
    );
  }
  assert.equal(plain.includes('2.622'), true);
  assert.equal(plain.includes('12.630'), true);
  assert.equal(plain.includes('44 Quản trị'), true);
  assert.equal(plain.includes('44 Admin'), false);
  assert.equal(plain.includes('Kho học liệu 5 Bậc đã duyệt'), true);

  // 3. Quadruple heading duplication eliminated in favor of crisp operational KPI heading
  assert.equal(plain.includes('Số liệu vận hành & Học liệu trực tuyến'), true);
  assert.equal(plain.includes('TỔNG QUAN HỆ THỐNG'), false);
  assert.equal(plain.includes('Tổng quan tài khoản, hồ sơ bé và kho bài học'), false);
  assert.equal(
    (plain.match(/Quản trị Hệ thống & Học liệu/g) ?? []).length,
    1,
    'AdminConsole must render "Quản trị Hệ thống & Học liệu" strictly once',
  );

  assert.equal(plain.includes('%'), false);
  assert.equal(EMOJI_RX.test(plain), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(plain), []);

  // 4. CONTENT_EDITOR RBAC KPI Scoping: renders 4 Curriculum-Scoped KPI Cards and ZERO child/account PII counts
  const editorHtml = renderToStaticMarkup(
    React.createElement(AdminConsole, {
      userRole: 'CONTENT_EDITOR',
      busy: false,
      activeSection: 'overview',
      onSelectSection: () => {},
      adminOverview,
      contentQueue: [],
      contentTotalCount: 12630,
      sampleBatches: [
        {
          id: '40000000-0000-4000-8000-000000000007',
          batchKey: 'batch-v41-01',
          topic: 'động vật',
          totalCount: 500,
          sampleSize: 50,
          passCount: 50,
          failCount: 0,
          approvedItemsCount: 500,
          skippedInvalidCount: 0,
          status: 'APPROVED',
          reviewerId: null,
          reviewedAt: null,
          note: null,
        },
      ],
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
  const editorPlain = stripHtmlTags(editorHtml);
  assert.equal(editorPlain.includes('Kho học liệu 5 Bậc đã duyệt'), true);
  assert.equal(editorPlain.includes('2.622'), true);
  assert.equal(editorPlain.includes('Học liệu nháp & Chờ kiểm duyệt'), true);
  assert.equal(editorPlain.includes('10.008'), true);
  assert.equal(editorPlain.includes('Lô mẫu đối soát chất lượng'), true);
  assert.equal(editorPlain.includes('Độ phủ Tháp Ngữ âm 5 Bậc'), true);
  assert.equal(editorPlain.includes('5 / 5 Bậc'), true);
  assert.equal(editorPlain.includes('10 nhóm đối âm · 30 chủ đề · Song giọng Bắc–Nam'), true);
  assert.equal(editorPlain.includes('Tổng tài khoản hệ thống'), false);
  assert.equal(editorPlain.includes('Hồ sơ bé đang theo học'), false);
  assert.equal(editorPlain.includes('%'), false);
  assert.equal(EMOJI_RX.test(editorPlain), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(editorPlain), []);
});

test('V41-03: Unauthenticated AdultWorkspaceView renders compact real login cleanly with zero demo quick-login box even if NEXT_PUBLIC_APP_ENV=demo', () => {
  const prevAppEnv = process.env.NEXT_PUBLIC_APP_ENV;
  try {
    clearAppSession();
    process.env.NEXT_PUBLIC_APP_ENV = 'demo';

    const guestWorkspaceHtml = renderToStaticMarkup(
      React.createElement(AdultWorkspaceView, { routeScope: 'all' }),
    );
    const plain = stripHtmlTags(guestWorkspaceHtml);

    assert.equal(guestWorkspaceHtml.includes('data-testid="workspace.auth.form"'), true);
    assert.equal(guestWorkspaceHtml.includes('data-testid="auth.tab.login"'), true);
    assert.equal(guestWorkspaceHtml.includes('data-testid="auth.tab.register"'), true);
    assert.equal(guestWorkspaceHtml.includes('data-testid="auth.tab.forgot"'), true);
    assert.equal(guestWorkspaceHtml.includes('data-testid="workspace.auth.demo-box"'), false);
    assert.equal(guestWorkspaceHtml.includes('data-testid="workspace.auth.demo-parent"'), false);
    assert.equal(guestWorkspaceHtml.includes('data-testid="workspace.auth.demo-editor"'), false);
    assert.equal(guestWorkspaceHtml.includes('data-testid="workspace.auth.demo-admin"'), false);
    assert.equal(guestWorkspaceHtml.includes('workspace-demo-switcher'), false);

    assert.equal(plain.includes('Không gian Gia đình, Biên tập & Quản trị'), true);
    assert.equal(plain.includes('Gia đình, biên tập viên và quản trị viên'), false);
    assert.equal(plain.includes('Tạo tài khoản'), true);
    assert.equal(plain.includes('Đăng ký OTP'), false);
    assert.equal(plain.includes('Phòng thử giọng'), true);
    assert.equal(plain.includes('Phòng thử giọng L/N'), false);
    assert.equal(plain.includes('Đăng nhập tài khoản hệ thống'), false);
    assert.equal(
      plain.includes('Dành cho phụ huynh, biên tập viên học liệu và quản trị viên hệ thống.'),
      false,
    );

    assert.equal(plain.includes('%'), false);
    assert.equal(EMOJI_RX.test(plain), false);
    assert.deepEqual(scanTextForForbiddenUiTerms(plain), []);

    // Verify adult.css enforces border: 0 and box-shadow: none on guardian-pinned-pairs / guardian-pinned-chip (G-L7 maxBoxDepth <= 3)
    const adultCss = fs.readFileSync(path.join(APP_DIR, 'styles/adult.css'), 'utf8');
    assert.equal(adultCss.includes('!important'), false);
    assert.match(adultCss, /\.guardian-pinned-pairs\s*\{[^}]*border:\s*0;[^}]*box-shadow:\s*none;/);
    assert.match(adultCss, /\.guardian-pinned-chip\s*\{[^}]*border:\s*0;[^}]*box-shadow:\s*none;/);
    assert.match(
      adultCss,
      /\.cms-quick-actions\s*\{[^}]*grid-template-columns:\s*repeat\(4,\s*minmax\(0,\s*1fr\)\);/,
    );
  } finally {
    clearAppSession();
    if (prevAppEnv === undefined) delete process.env.NEXT_PUBLIC_APP_ENV;
    else process.env.NEXT_PUBLIC_APP_ENV = prevAppEnv;
  }
});
