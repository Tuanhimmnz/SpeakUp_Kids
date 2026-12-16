import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  AdminChildDetail360Response,
  scanTextForForbiddenUiTerms,
} from '@speakup/contracts';
import {
  ADULT_AUTH_RESEND_COOLDOWN_SEC,
  AdultAuthPanel,
  computeAdultAuthResendRemainingSec,
  formatAdultAuthResendCooldownVi,
  normalizeAdultAuthEmail,
} from '../app/components/adult-auth-panel';
import {
  AdminConsole,
  clampQueueLocalPageIndex,
  computeQueueEffectivePageIndex,
  filterApprovableQueueIds,
  formatAuditActionVi,
  formatAuditTargetVi,
  formatContentTopicVi,
  formatMediaSourceVi,
  formatQueueBadgeLabelVi,
  sanitizeMediaBlockReasonVi,
  type ContentQueueItem,
} from '../app/_ui/admin-console';
import {
  AdultWorkspaceView,
  isWorkspaceSessionAuthInvalidError,
} from '../app/_ui/adult-workspace-view';
import { clearAppSession, setAppSession } from '../app/_ui/session-store';
import {
  VoiceSampleStudio,
  isVoiceSampleStudioAuthorizedRole,
  loadAuthorizedStudioSamplesFromApi,
} from '../app/quan-tri/thu-mau/voice-sample-studio';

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

test('V30-WA-01 (B-11 / WA-01..03 / U-07): AdultAuthPanel & AdultWorkspaceView stabilize OTP cooldown, trim email, include credentials on auth endpoints, and recover from EMAIL_VERIFICATION_REQUIRED / OTP_COOLDOWN / MFA expiry', () => {
  const authPanelSrc = fs.readFileSync(
    path.join(APP_DIR, 'components/adult-auth-panel.tsx'),
    'utf8',
  );
  const workspaceSrc = fs.readFileSync(
    path.join(APP_DIR, '_ui/adult-workspace-view.tsx'),
    'utf8',
  );

  // 1. WA-01: AdultAuthPanel never passes ticking resendCooldownSec > 0 ? resendCooldownSec : 60 ternary into OtpCodeInput
  assert.equal(
    /resendCooldownSeconds=\{\s*resendCooldownSec\s*>\s*0/.test(authPanelSrc),
    false,
    'AdultAuthPanel must pass stable initial cooldown instead of ticking resendCooldownSec ternary',
  );
  assert.equal(authPanelSrc.includes('resendCooldownSeconds={otpInitialCooldownSec}'), true);
  assert.equal(authPanelSrc.includes('data-testid="adult-auth.resend-cooldown"'), true);
  assert.equal(ADULT_AUTH_RESEND_COOLDOWN_SEC, 60);
  assert.equal(normalizeAdultAuthEmail('  phu.huynh@speakup.local  '), 'phu.huynh@speakup.local');
  assert.equal(computeAdultAuthResendRemainingSec(200_000, 170_000), 30);
  assert.equal(formatAdultAuthResendCooldownVi(0), 'Đã có thể gửi lại mã OTP mới');

  // 2. WA-02: Both AdultAuthPanel and AdultWorkspaceView send trimmed cleanEmail (zero raw `{ email }` payloads)
  for (const [name, src] of [
    ['adult-auth-panel.tsx', authPanelSrc],
    ['adult-workspace-view.tsx', workspaceSrc],
  ] as const) {
    assert.equal(
      /,\s*\{\s*email\s*[,}]/u.test(src),
      false,
      `${name} must never pass untrimmed { email } to /auth/otp/* requests`,
    );
    assert.equal(src.includes('EMAIL_VERIFICATION_REQUIRED'), true);
    assert.equal(src.includes('OTP_COOLDOWN'), true);
    assert.equal(src.includes('MFA_TOKEN_INVALID_OR_EXPIRED'), true);
    assert.equal(src.includes('mfaToken:'), true);
  }

  // 3. F5 cookie synchronization & direct-token registration handling on AdultWorkspaceView
  assert.equal(workspaceSrc.includes("path.startsWith('/auth/')"), true);
  assert.equal(workspaceSrc.includes("credentials: 'include'"), true);
  assert.equal(workspaceSrc.includes('req?.accessToken'), true);

  // 4. Guest SSR render stays clean with 0 % and 0 emojis
  clearAppSession();
  const authHtml = renderToStaticMarkup(
    React.createElement(AdultAuthPanel, {
      apiUrl: 'http://127.0.0.1:4000/v1',
      onAuthenticated: () => {},
    }),
  );
  const wsGuestHtml = renderToStaticMarkup(
    React.createElement(AdultWorkspaceView, { routeScope: 'admin' }),
  );
  for (const html of [authHtml, wsGuestHtml]) {
    const plain = stripHtmlTags(html);
    assert.equal(plain.includes('%'), false);
    assert.equal(EMOJI_RX.test(plain), false);
    assert.deepEqual(scanTextForForbiddenUiTerms(plain), []);
  }
});

test('V30-WA-02 (B-12 / WA-04): Every setBusy(true) async action handler in AdultWorkspaceView resets setBusy(false) inside a finally block', () => {
  const workspaceSrc = fs.readFileSync(
    path.join(APP_DIR, '_ui/adult-workspace-view.tsx'),
    'utf8',
  );

  const requiredGuardedHandlers = [
    'reloadContentStudioPreservingFilters',
    'refresh',
    'handleResendAuthOtp',
    'login',
    'verifyOtpStep',
    'handleChangePassword',
    'handleRequestEmailChange',
    'handleResendEmailChangeOtp',
    'handleVerifyEmailChange',
    'handleDeleteAccount',
    'handleDeleteChild',
    'handleDecideContentSample',
    'handleBulkDecideContentItems',
    'handleSubmitSampleBatch',
    'handleCreateAdminUser',
    'handleUpdateAdminUser',
    'reloadProfiles',
    'assignment',
    'openReview',
    'createAdminExercise',
    'changeExerciseStatus',
    'handleBulkChangeExerciseStatus',
    'saveReview',
  ] as const;

  for (const fnName of requiredGuardedHandlers) {
    const startIdx = workspaceSrc.indexOf(`async function ${fnName}(`);
    assert.ok(startIdx >= 0, `Expected async function ${fnName} in adult-workspace-view.tsx`);
    const nextFnIdx = workspaceSrc.indexOf('\n  async function ', startIdx + 20);
    const nextSyncFnIdx = workspaceSrc.indexOf('\n  function ', startIdx + 20);
    const candidates = [nextFnIdx, nextSyncFnIdx].filter(i => i > startIdx);
    const endIdx = candidates.length > 0 ? Math.min(...candidates) : startIdx + 2500;
    const fnBody = workspaceSrc.slice(startIdx, endIdx);
    assert.match(
      fnBody,
      /finally\s*\{[\s\S]*?setBusy\(false\)/,
      `Handler ${fnName} must reset setBusy(false) inside a finally block`,
    );
  }
});

test('V30-WA-03 (B-12 / WA-05 & U-09): AdminConsole clamps queue page index, keeps monotonic server+local page numbering, filters bulk-approve to canApprove items, and eliminates duplicate status badges', () => {
  // 1. Sub-page index clamping prevents phantom empty state when filtered items shrink
  assert.equal(clampQueueLocalPageIndex(2, 3, 3), 0);
  assert.equal(clampQueueLocalPageIndex(2, 7, 3), 2);
  assert.equal(clampQueueLocalPageIndex(5, 0, 3), 0);

  // 2. Monotonic page index across server cursor batches (20 items/batch, 3 items/subpage -> 7 subpages/batch)
  const batch0LastSubpage = computeQueueEffectivePageIndex({
    isServerPaginated: true,
    contentPageIndex: 0,
    safeLocalPageIndex: 6,
    pageSize: 20,
    queueSliceSize: 3,
  });
  const batch1FirstSubpage = computeQueueEffectivePageIndex({
    isServerPaginated: true,
    contentPageIndex: 1,
    safeLocalPageIndex: 0,
    pageSize: 20,
    queueSliceSize: 3,
  });
  assert.equal(batch0LastSubpage, 6); // Trang 7
  assert.equal(batch1FirstSubpage, 7); // Trang 8 (never jumps back to Trang 2)

  // Standalone 20-item page mode preserves 0 -> 1
  assert.equal(
    computeQueueEffectivePageIndex({
      isServerPaginated: true,
      contentPageIndex: 1,
      safeLocalPageIndex: 0,
      pageSize: 20,
      queueSliceSize: 20,
    }),
    1,
  );

  // 3. U-09: Non-duplicated queue status badge labels
  assert.equal(formatQueueBadgeLabelVi('DRAFT', 'DRAFT'), 'Bản nháp');
  assert.equal(formatQueueBadgeLabelVi('REVIEWED', 'APPROVED'), 'Đã duyệt');
  assert.equal(formatQueueBadgeLabelVi('HUMAN_APPROVED', 'APPROVED'), 'Đã duyệt thủ công');
  assert.equal(
    formatQueueBadgeLabelVi('VALIDATED', 'PENDING_HUMAN_SAMPLE'),
    'Đã kiểm kỹ thuật · Đang chờ duyệt',
  );

  // 4. Bulk approve selection filters out items lacking valid media / license
  const sampleQueue: ContentQueueItem[] = [
    {
      id: '10000000-0000-4000-8000-000000000001',
      slug: 'non-la-ready',
      title: 'Nón lá',
      targetText: 'nón lá',
      topic: 'đồ vật',
      interactionMode: 'LISTEN_REPEAT',
      status: 'DRAFT',
      approvalTier: 'DRAFT',
      promptImage: '/assets/4d/island-stage3-words-4d.png',
      modelAudio: '/audio/curated-vi/la.wav',
      mediaSource: 'HUMAN_RECORDED',
      mediaLicense: 'PROJECT-OWNED-1.0',
      approvable: true,
      approvalBlockReason: null,
      reviewedById: null,
    },
    {
      id: '10000000-0000-4000-8000-000000000002',
      slug: 'missing-audio-draft',
      title: 'Bài thiếu âm thanh',
      targetText: 'lá non',
      topic: 'thiên nhiên',
      interactionMode: 'LISTEN_REPEAT',
      status: 'DRAFT',
      approvalTier: 'DRAFT',
      promptImage: null,
      modelAudio: null,
      mediaSource: null,
      mediaLicense: null,
      approvable: false,
      approvalBlockReason: 'Thiếu tệp âm thanh mẫu hợp lệ',
      reviewedById: null,
    },
    {
      id: '10000000-0000-4000-8000-000000000003',
      slug: 'reviewed-approved-item',
      title: 'Mặt trời',
      targetText: 'mặt trời',
      topic: 'thiên nhiên',
      interactionMode: 'PICTURE_NAMING',
      status: 'APPROVED',
      approvalTier: 'REVIEWED',
      promptImage: '/assets/4d/island-stage3-words-4d.png',
      modelAudio: '/audio/curated-vi/mat-troi.wav',
      mediaSource: 'CURATED_CC0',
      mediaLicense: 'PROJECT-OWNED-1.0',
      approvable: true,
      approvalBlockReason: null,
      reviewedById: null,
    },
  ];

  assert.deepEqual(
    filterApprovableQueueIds(
      sampleQueue.map(i => i.id),
      sampleQueue,
    ),
    ['10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000003'],
  );

  const queueHtml = renderToStaticMarkup(
    React.createElement(AdminConsole, {
      userRole: 'ADMIN',
      busy: false,
      activeSection: 'queue',
      onSelectSection: () => {},
      contentQueue: sampleQueue,
      contentTotalCount: 3,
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
  const plain = stripHtmlTags(queueHtml);
  assert.equal(plain.includes('Bản nháp · Bản nháp'), false);
  assert.equal(plain.includes('Đã duyệt · Đã duyệt'), false);
  assert.equal(plain.includes('Bản nháp'), true);
  assert.equal(plain.includes('Đã duyệt'), true);
  assert.equal(plain.includes('%'), false);
  assert.equal(EMOJI_RX.test(plain), false);
});

test('V30-WA-04 (B-12 / WA-06 & U-04): VoiceSampleStudio guards /admin/voice-samples by role to prevent 403 console errors and handles 401/network errors cleanly', async () => {
  assert.equal(isVoiceSampleStudioAuthorizedRole('ADMIN'), true);
  assert.equal(isVoiceSampleStudioAuthorizedRole('CONTENT_EDITOR'), true);
  assert.equal(isVoiceSampleStudioAuthorizedRole('PARENT'), false);
  assert.equal(isVoiceSampleStudioAuthorizedRole('CO_GUARDIAN'), false);
  assert.equal(isVoiceSampleStudioAuthorizedRole('SPECIALIST'), false);
  assert.equal(isVoiceSampleStudioAuthorizedRole('SUPERVISOR'), false);
  assert.equal(isVoiceSampleStudioAuthorizedRole('AUDITOR'), false);
  assert.equal(isVoiceSampleStudioAuthorizedRole(null), false);
  assert.equal(isVoiceSampleStudioAuthorizedRole(undefined), false);

  for (const unauthorizedRole of ['PARENT', 'SPECIALIST'] as const) {
    const gatedHtml = renderToStaticMarkup(
      React.createElement(VoiceSampleStudio, {
        initialToken: 'non-admin-jwt',
        initialUser: {
          userId: '11111111-1111-4111-8111-111111111111',
          role: unauthorizedRole,
        },
        autoFetch: true,
      }),
    );
    assert.equal(gatedHtml.includes('data-testid="thu-mau.auth-prompt"'), true);
    assert.equal(gatedHtml.includes('data-testid="thu-mau.step1-consent"'), false);
    assert.equal(
      gatedHtml.includes('Tài khoản hiện tại chưa có quyền Quản trị hoặc Biên tập'),
      true,
    );
  }

  // Runtime proof: PARENT/SPECIALIST session with unknown role checks /me ONLY and makes 0 calls to /admin/voice-samples
  const parentCalls: string[] = [];
  const parentOutcome = await loadAuthorizedStudioSamplesFromApi({
    apiBaseUrl: 'http://127.0.0.1:4000/v1',
    authToken: 'parent-jwt',
    knownRole: null,
    fetchImpl: (async (input: RequestInfo | URL) => {
      const url = String(input);
      parentCalls.push(url);
      return new Response(
        JSON.stringify({
          userId: '11111111-1111-4111-8111-111111111111',
          email: 'parent@speakup.local',
          role: 'PARENT',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch,
  });
  assert.equal(parentOutcome.kind, 'forbidden_role');
  assert.deepEqual(parentCalls, ['http://127.0.0.1:4000/v1/me']);

  // Runtime proof: 401 on /me returns unauthorized without touching /admin/voice-samples
  const expiredCalls: string[] = [];
  const expiredOutcome = await loadAuthorizedStudioSamplesFromApi({
    apiBaseUrl: 'http://127.0.0.1:4000/v1',
    authToken: 'expired-jwt',
    knownRole: null,
    fetchImpl: (async (input: RequestInfo | URL) => {
      expiredCalls.push(String(input));
      return new Response('Unauthorized', { status: 401 });
    }) as typeof fetch,
  });
  assert.equal(expiredOutcome.kind, 'unauthorized');
  assert.deepEqual(expiredCalls, ['http://127.0.0.1:4000/v1/me']);

  // Runtime proof: network failure returns clean Vietnamese error
  const netOutcome = await loadAuthorizedStudioSamplesFromApi({
    apiBaseUrl: 'http://127.0.0.1:4000/v1',
    authToken: 'admin-jwt',
    knownRole: 'ADMIN',
    fetchImpl: (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch,
  });
  assert.equal(netOutcome.kind, 'error');
  if (netOutcome.kind === 'error') {
    assert.equal(netOutcome.message.includes('Không kết nối được máy chủ phòng thu mẫu'), true);
  }

  const studioSrc = fs.readFileSync(
    path.join(APP_DIR, 'quan-tri/thu-mau/voice-sample-studio.tsx'),
    'utf8',
  );
  assert.equal(
    /Promise\.all\(\[\s*fetch\([^)]*\/me[\s\S]*?\/admin\/voice-samples/.test(studioSrc),
    false,
  );
  assert.equal(studioSrc.includes('resetExpiredStudioSession'), true);
  // Guard against useEffect infinite loop: never depend on raw `user` object reference in autoFetch useEffect
  assert.equal(/\[\s*autoFetch\s*,\s*token\s*,\s*user\s*,/.test(studioSrc), false);
  assert.equal(studioSrc.includes('isSameStudioUser'), true);
  assert.equal(studioSrc.includes('autoFetchedTokenRef'), true);
});

test('V30-WA-05 (B-20 / U-22 & WA-09 & U-18): AdultWorkspaceView preserves session on 429/network errors, streamlines Admin sidebar to 8 items, and uses role-aware Specialist copy', () => {
  // 1. U-22: Only HTTP 401 / auth-revoked errors clear session; 429/503/network errors keep session intact
  const err401 = Object.assign(new Error('UNAUTHENTICATED'), { status: 401 });
  const errRevoked = new Error('TOKEN_REVOKED');
  const err429 = Object.assign(new Error('RATE_LIMITED'), { status: 429 });
  const err503 = Object.assign(new Error('QUEUE_BUSY'), { status: 503 });
  const errNet = new Error('NETWORK_ERROR');

  assert.equal(isWorkspaceSessionAuthInvalidError(err401), true);
  assert.equal(isWorkspaceSessionAuthInvalidError(errRevoked), true);
  assert.equal(isWorkspaceSessionAuthInvalidError(err429), false);
  assert.equal(isWorkspaceSessionAuthInvalidError(err503), false);
  assert.equal(isWorkspaceSessionAuthInvalidError(errNet), false);
  assert.equal(isWorkspaceSessionAuthInvalidError(null), false);

  try {
    // 2. WA-09 & U-18: Authenticated ADMIN sidebar renders 8 clean items (omits duplicate editor, email-logs, audit) and hides security panel on overview
    setAppSession(
      'admin-lo2-jwt',
      {
        userId: '10000000-0000-4000-8000-000000000010',
        maskedEmail: 'ad***@speakup.local',
        role: 'ADMIN',
      },
      true,
    );
    const adminWsHtml = renderToStaticMarkup(
      React.createElement(AdultWorkspaceView, { routeScope: 'admin' }),
    );
    for (const keptNav of [
      'overview',
      'children',
      'accounts',
      'catalog',
      'queue',
      'voice-lab',
      'ops',
      'security',
    ]) {
      assert.equal(
        adminWsHtml.includes(`data-testid="workspace.sidebar.item.${keptNav}"`),
        true,
        `Expected workspace.sidebar.item.${keptNav} in ADMIN sidebar`,
      );
    }
    for (const removedDuplicateNav of ['editor', 'email-logs', 'audit']) {
      assert.equal(
        adminWsHtml.includes(`data-testid="workspace.sidebar.item.${removedDuplicateNav}"`),
        false,
        `Duplicate sidebar item workspace.sidebar.item.${removedDuplicateNav} must be omitted`,
      );
    }
    assert.equal(adminWsHtml.includes('data-testid="adult.security.panel"'), false);

    // 3. U-13: Specialist route removes raw (/phu-huynh) path and renders specialist-appropriate banner copy
    setAppSession(
      'spec-lo2-jwt',
      {
        userId: '10000000-0000-4000-8000-000000000011',
        maskedEmail: 'ch***@speakup.local',
        role: 'SPECIALIST',
      },
      true,
    );
    const specWsHtml = renderToStaticMarkup(
      React.createElement(AdultWorkspaceView, { routeScope: 'specialist' }),
    );
    const specPlain = stripHtmlTags(specWsHtml);
    assert.equal(specPlain.includes('(/phu-huynh)'), false);
    assert.equal(specPlain.includes('Mở Bảng Tiến Độ Hằng Ngày'), true);
    assert.equal(specPlain.includes('%'), false);
    assert.equal(EMOJI_RX.test(specPlain), false);
  } finally {
    clearAppSession();
  }
});

test('V30-WA-06 (B-20 / WA-07..09 & U-13): AdminConsole & VoiceSampleStudio provide disabled reasons, translate raw enums/topics/reasons to Vietnamese, and default child dossier to profile tab', () => {
  // 1. WA-08 / U-13: Pure Vietnamese formatters eliminate raw English topics, sources, and block reasons
  assert.equal(formatContentTopicVi('general'), 'chung');
  assert.equal(formatContentTopicVi('other'), 'khác');
  assert.equal(formatContentTopicVi('multi-topic-stratified'), 'đa chủ đề phân tầng');
  assert.equal(formatContentTopicVi('con vật'), 'con vật');

  assert.equal(formatMediaSourceVi('HUMAN_RECORDED'), 'Thu âm người thật');
  assert.equal(formatMediaSourceVi('CURATED_CC0'), 'Kho giọng đọc mở');
  assert.equal(formatMediaSourceVi('SYNTHETIC_TTS'), 'Giọng đọc tổng hợp (chưa duyệt)');

  const sanitized = sanitizeMediaBlockReasonVi(
    'Nguồn media chưa được kiểm chứng (không duyệt SYNTHETIC_TTS hoặc nguồn rỗng).',
  );
  assert.ok(sanitized);
  assert.equal(sanitized.includes('SYNTHETIC_TTS'), false);
  assert.equal(/\bmedia\b/i.test(sanitized), false);

  assert.equal(formatAuditActionVi('CONTENT_HUMAN_APPROVED'), 'Phê duyệt học liệu');
  assert.equal(formatAuditTargetVi('ChildProfile'), 'Hồ sơ bé');

  // 2. Queue view: zero raw SYNTHETIC_TTS, zero raw 'general', zero focused-section-banner, and disabled bulk buttons carry descriptive titles
  const queueItems: ContentQueueItem[] = [
    {
      id: '10000000-0000-4000-8000-000000000099',
      slug: 'con-meo-draft',
      title: 'Nghe và nhắc lại: con mèo',
      targetText: 'con mèo',
      topic: 'general',
      interactionMode: 'LISTEN_REPEAT',
      status: 'DRAFT',
      approvalTier: 'DRAFT',
      promptImage: '/assets/4d/island-stage3-words-4d.png',
      modelAudio: null,
      mediaSource: 'SYNTHETIC_TTS',
      mediaLicense: null,
      approvable: false,
      approvalBlockReason:
        'Nguồn media chưa được kiểm chứng (không duyệt SYNTHETIC_TTS hoặc nguồn rỗng).',
      reviewedById: '99999999-8888-4777-8666-555555555555',
    },
  ];

  const queueHtml = renderToStaticMarkup(
    React.createElement(AdminConsole, {
      userRole: 'ADMIN',
      busy: false,
      activeSection: 'queue',
      onSelectSection: () => {},
      contentQueue: queueItems,
      contentTotalCount: 1,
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
  const queuePlain = stripHtmlTags(queueHtml);
  assert.equal(queueHtml.includes('data-testid="admin.focused-section-banner"'), false);
  assert.equal(queuePlain.includes('SYNTHETIC_TTS'), false);
  assert.equal(queuePlain.includes('general'), false);
  assert.equal(queuePlain.includes('99999999'), false);
  assert.equal(queueHtml.includes('Đánh dấu chọn ít nhất 1 bài'), true);

  // 3. WA-09: Child 360 dossier defaults to 'profile' tab (renders profile-form, omits simultaneous attempts/games/plan dump)
  const sampleChild360 = AdminChildDetail360Response.parse({
    child: {
      id: '22222222-2222-4222-8222-222222222222',
      nickname: 'Bé Minh An',
      ageBand: '4-6',
      guardianId: '11111111-1111-4111-8111-111111111111',
      guardianMaskedEmail: 'ph***@speakup.local',
      guardianDisplayName: 'Mẹ Minh An',
      consentActive: true,
      assentGrantedAt: null,
      dataEpoch: 1,
      currentStage: 'STAGE_2_SYLLABLE_TONE',
      focusPhonemePairs: ['l/n'],
      guardianNotes: null,
      sessionsCount: 4,
      attemptsCount: 8,
      matchedCount: 6,
      gameSessionsCount: 3,
      totalStars: 9,
      createdAt: '2026-10-01T00:00:00.000Z',
      lastActiveAt: '2026-10-15T00:00:00.000Z',
    },
    stageProgress: [],
    pairProgress: [],
    recentAttempts: [],
    recentGames: [],
    activePlan: null,
  });

  const dossierHtml = renderToStaticMarkup(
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
  assert.equal(dossierHtml.includes('data-testid="admin.child360.profile-form"'), true);
  assert.equal(dossierHtml.includes('data-testid="admin.child360.attempts-section"'), false);
  assert.equal(dossierHtml.includes('data-testid="admin.child360.games-section"'), false);
  assert.equal(dossierHtml.includes('data-testid="admin.child360.plan-builder"'), false);

  // 4. WA-07: VoiceSampleStudio pre-consent SSR renders explicit disabled reason & title attributes
  const studioHtml = renderToStaticMarkup(
    React.createElement(VoiceSampleStudio, {
      initialToken: 'admin-lo2-jwt',
      initialUser: {
        userId: '10000000-0000-4000-8000-000000000010',
        role: 'ADMIN',
      },
      autoFetch: false,
    }),
  );
  assert.equal(studioHtml.includes('data-testid="thu-mau.disabled-reason"'), true);
  assert.equal(studioHtml.includes('tích đồng ý ghi âm ở Bước 1'), true);
});
