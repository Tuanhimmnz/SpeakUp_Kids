import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { scanTextForForbiddenUiTerms } from '@speakup/contracts';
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
  formatQueueBadgeLabelVi,
  type ContentQueueItem,
} from '../app/_ui/admin-console';
import { AdultWorkspaceView } from '../app/_ui/adult-workspace-view';
import { clearAppSession } from '../app/_ui/session-store';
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
