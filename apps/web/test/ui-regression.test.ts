import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  AdminUserUpdateInput,
  AttemptResponse,
  CONTENT_TOPICS_30,
  ProgressReportResponse,
  ProgressResponse,
  UserRole,
  auditTextForOutdatedVnLegalCitations,
  createGameTurnMachine,
  evaluateTranscript,
  mapFeedbackToChildView,
  reduceGameTurn,
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
} from '@speakup/contracts';
import { PracticePlanPanel, childSafePlanExerciseTitle } from '../app/PracticePlanPanel';
import {
  AdminConsole,
  ROLES_LIST,
  hasRealReviewableMedia,
} from '../app/_ui/admin-console';
import {
  AdultWorkspaceView,
  isDeleteAccountConfirmationValid,
} from '../app/_ui/adult-workspace-view';
import {
  AppFooter,
  AppHeader,
  getDefaultWorkspaceTabId,
  getRoleNavTabs,
  isSameSurfaceTab,
} from '../app/_ui/app-shell';
import * as AuthSharedModule from '../app/_ui/auth-shared';
import {
  computeOtpTtlSeconds,
  resolveAuthOtpPurpose,
} from '../app/_ui/auth-shared';
import {
  ChildPracticeView,
  computeChildShowableAiScore,
} from '../app/_ui/child-practice-view';
import {
  PRACTICE_ERROR_MESSAGES,
  STAGE_STEP_LABELS,
  WORKSPACE_ERROR_MESSAGES,
} from '../app/_ui/error-messages';
import { GuardianDashboard } from '../app/_ui/guardian-dashboard';
import { OnboardingWizard } from '../app/_ui/onboarding-wizard';
import { AdventureMapView } from '../app/_ui/adventure-map-view';
import { MascotChichSvg, normalizeChichPose } from '../app/_ui/mascot-chich-svg';
import {
  ADVENTURE_ISLANDS,
  APPROVAL_TIER_LABELS,
  CONTENT_STATUS_LABELS,
  INTERACTION_MODE_LABELS,
  VOICE_TOPIC_CATALOG,
  describeVietnamesePhonetics,
  formatApprovalTierVi,
  formatContentStatusVi,
  formatInteractionModeVi,
  matchesVietnameseVoiceSearch,
} from '../app/_ui/vietnamese-voice-catalog';
import { POP_ICON_NAMES, PopIcon } from '../app/_ui/icons';
import {
  HandHighlight,
  OneShotConfetti,
  PopButton,
  PopCard,
  Sheet,
  Sticker,
  getStickerTiltDeg,
} from '../app/_ui/pop-primitives';
import {
  ChimChichVoiceHelper,
  InteractiveMicTester,
  LiveAudioSpectrum,
} from '../app/_ui/voice-visualizer';
import { clearAppSession, getAppSession, setAdultGateVerified, setAppSession } from '../app/_ui/session-store';
import {
  SAMPLE_PLAYBACK_ERROR_MESSAGE,
  createSamplePlaybackController,
  type SampleAudioElementLike,
  type SamplePlaybackSnapshot,
} from '../app/_ui/sample-playback-guard';
import { AdultAuthPanel, authErrorMessage } from '../app/components/adult-auth-panel';
import { SpeechGamesHub } from '../app/components/speech-games/hub';
import { SpeechGameStage } from '../app/components/speech-games/stage';
import {
  ActivityHeatmap,
  ChildPracticeGuardNotice,
  MascotBadge,
  ParentGateModal,
  StickerAlbumSection,
  buildWebChoiceSpeakOptions,
  createInitialParentGateViewState,
  evaluatePasswordStrength,
  stepParentGateState,
} from '../app/components/ui-kit';
import { VoiceLibraryShowcase } from '../app/library/page';
import { AboutProductShowcase } from '../app/about/page';
import { LandingSegmentedShowcase } from '../app/_ui/landing-showcase';
import { VIETNAMESE_TONE_SHOWCASE_ITEMS } from '../app/_ui/kinetic-primitives';
import { resolveMediaHref } from '../app/_ui/media-url';

(globalThis as Record<string, unknown>).React = React;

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

function walkFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const results: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(fullPath));
    } else {
      results.push(fullPath);
    }
  }
  return results;
}

test('T1.2 & SP9-04: Demo quick-login is completely removed across all environments, OTP purposes map cleanly, and OTP TTL computes accurately', () => {
  assert.equal('DemoQuickLoginBox' in AuthSharedModule, false);
  assert.equal('requestDemoSandboxLogin' in AuthSharedModule, false);
  assert.equal('isDemoQuickLoginEnabled' in AuthSharedModule, false);

  const prevAppEnv = process.env.NEXT_PUBLIC_APP_ENV;
  try {
    for (const envVal of [undefined, 'production', 'demo']) {
      if (envVal === undefined) delete process.env.NEXT_PUBLIC_APP_ENV;
      else process.env.NEXT_PUBLIC_APP_ENV = envVal;

      const html = renderToStaticMarkup(
        React.createElement(AdultAuthPanel, {
          apiUrl: 'http://localhost:4000/v1',
          onAuthenticated: () => {},
        }),
      );
      assert.equal(html.includes('data-testid="home.auth.demo-box"'), false);
      assert.equal(html.includes('data-testid="home.auth.demo-parent"'), false);
      assert.equal(html.includes('data-testid="home.auth.demo-editor"'), false);
      assert.equal(html.includes('data-testid="home.auth.demo-admin"'), false);
      assert.equal(html.includes('demo-quick-login-box'), false);
      assert.equal(html.includes('Trải nghiệm nhanh theo vai trò'), false);
      assert.equal(html.includes('Xem demo với vai trò'), false);
      assert.equal(html.includes('data-testid="home.auth.tab.forgot"'), true);
      assert.equal(html.includes('aria-label="Hiện mật khẩu"'), true);
    }
  } finally {
    if (prevAppEnv === undefined) delete process.env.NEXT_PUBLIC_APP_ENV;
    else process.env.NEXT_PUBLIC_APP_ENV = prevAppEnv;
  }

  // OTP purpose resolution & TTL calculation
  assert.equal(resolveAuthOtpPurpose('LOGIN'), 'LOGIN_2FA');
  assert.equal(resolveAuthOtpPurpose('REGISTER'), 'REGISTER_VERIFY');
  assert.equal(resolveAuthOtpPurpose('REGISTER_OTP'), 'REGISTER_VERIFY');
  assert.equal(resolveAuthOtpPurpose('FORGOT'), 'PASSWORD_RESET');
  assert.equal(resolveAuthOtpPurpose('FORGOT_PASSWORD'), 'PASSWORD_RESET');

  const futureIso = new Date(Date.now() + 185_000).toISOString();
  const ttl = computeOtpTtlSeconds({ expiresAt: futureIso });
  assert.ok(ttl >= 180 && ttl <= 186, `Expected ~185s TTL from expiresAt, got ${ttl}`);
  assert.equal(computeOtpTtlSeconds({ expiresInSeconds: 240 }), 240);
  assert.equal(computeOtpTtlSeconds(null, 300), 300);

  // Vietnamese error dictionary completeness
  assert.equal(authErrorMessage('WEAK_PASSWORD').includes('12 ký tự'), true);
  assert.equal(WORKSPACE_ERROR_MESSAGES.WEAK_PASSWORD.includes('12 ký tự'), true);
  assert.equal('DEMO_ACCOUNT_PROTECTED' in WORKSPACE_ERROR_MESSAGES, false);
  assert.equal(Boolean(WORKSPACE_ERROR_MESSAGES.NO_PENDING_EMAIL_CHANGE), true);
  assert.equal(Boolean(PRACTICE_ERROR_MESSAGES.MIC_DISCONNECTED), true);
  assert.equal(STAGE_STEP_LABELS.INTERRUPTED.includes('INTERRUPTED'), false);
});

test('SP9-06: ParentGate enforces dynamic challenge, simultaneous right answer + continuous 3s hold, wrong-attempt count, and 30s lockout', () => {
  // Dynamic seed produces valid math word challenges without relying on hardcoded seed=24
  const gateState = createInitialParentGateViewState(17, 1_000);
  assert.equal(gateState.unlocked, false);
  assert.equal(gateState.challenge.failedAttempts, 0);
  assert.equal(gateState.challenge.lockedUntilMs, null);

  // Pressing Enter / SUBMIT_WITHOUT_HOLD alone without holding 3s must NOT unlock even with the right answer
  const typedCorrect = stepParentGateState(
    gateState,
    {
      type: 'SET_INPUT',
      value: String(gateState.challenge.answer),
    },
    1_200,
  );
  const submitWithoutHold = stepParentGateState(
    typedCorrect,
    { type: 'SUBMIT_WITHOUT_HOLD' },
    1_500,
  );
  assert.equal(submitWithoutHold.unlocked, false);
  assert.equal(submitWithoutHold.feedbackMessage.includes('3 giây'), true);

  // Editing input while holding cancels holding state immediately ([P2-01])
  const holdStarted = stepParentGateState(typedCorrect, { type: 'HOLD_START' }, 2_000);
  assert.equal(holdStarted.holding, true);
  assert.equal(holdStarted.unlocked, false);
  const editedDuringHold = stepParentGateState(
    holdStarted,
    { type: 'SET_INPUT', value: '0' },
    2_500,
  );
  assert.equal(editedDuringHold.holding, false);
  const releasedEarly = stepParentGateState(holdStarted, { type: 'HOLD_CANCEL' }, 4_500);
  assert.equal(releasedEarly.unlocked, false);
  assert.equal(releasedEarly.holding, false);

  // Completing 3s hold (HOLD_COMPLETE) with a WRONG answer counts 3 failedAttempts and triggers 30s lockout (zero "sai")
  let cur = gateState;
  for (let i = 0; i < 3; i += 1) {
    const baseMs = 10_000 + i * 5_000;
    cur = stepParentGateState(
      cur,
      { type: 'SET_INPUT', value: String(cur.challenge.answer + 9) },
      baseMs,
    );
    cur = stepParentGateState(cur, { type: 'HOLD_START' }, baseMs + 100);
    cur = stepParentGateState(cur, { type: 'HOLD_COMPLETE' }, baseMs + 3_100);
    assert.equal(cur.unlocked, false);
    assert.equal(cur.feedbackMessage.includes('sai'), false);
  }
  assert.equal(cur.challenge.failedAttempts, 3);
  assert.ok(cur.challenge.lockedUntilMs !== null, 'Expected 30s lockout after 3 wrong attempts');

  // While locked out, HOLD_START is blocked until 30s elapses
  const blockedHold = stepParentGateState(
    cur,
    { type: 'HOLD_START' },
    (cur.challenge.lockedUntilMs ?? 0) - 5_000,
  );
  assert.equal(blockedHold.holding, false);

  // After 30s tick, lockout clears with a fresh challenge and HOLD_COMPLETE + right answer unlocks!
  const unlockedFromCooldown = stepParentGateState(
    cur,
    { type: 'TICK', seed: 29 },
    (cur.challenge.lockedUntilMs ?? 0) + 100,
  );
  assert.equal(unlockedFromCooldown.challenge.lockedUntilMs, null);
  assert.equal(unlockedFromCooldown.challenge.failedAttempts, 0);

  let ready = stepParentGateState(
    unlockedFromCooldown,
    { type: 'SET_INPUT', value: String(unlockedFromCooldown.challenge.answer) },
    60_000,
  );
  ready = stepParentGateState(ready, { type: 'HOLD_START' }, 60_100);
  ready = stepParentGateState(ready, { type: 'HOLD_COMPLETE' }, 63_100);
  assert.equal(ready.unlocked, true);

  const modalHtml = renderToStaticMarkup(
    React.createElement(ParentGateModal, {
      open: true,
      seed: 31,
      onVerified: () => {},
      onCancel: () => {},
    }),
  );
  assert.equal(modalHtml.includes('data-testid="child.parent-gate.hold"'), true);
  assert.equal(modalHtml.includes('data-testid="child.parent-gate.cancel"'), true);
  assert.deepEqual(scanTextForForbiddenUiTerms(stripHtmlTags(modalHtml)), []);

  // [P2-01]: Even when locked out for 30s, ParentGateModal MUST still render "Quay lại góc của bé" so child is never trapped
  const lockedModalState = {
    ...cur,
    nowMs: (cur.challenge.lockedUntilMs ?? 50_000) - 10_000,
  };
  const lockedModalHtml = renderToStaticMarkup(
    React.createElement(ParentGateModal, {
      open: true,
      seed: 31,
      initialState: lockedModalState,
      onVerified: () => {},
      onCancel: () => {},
    }),
  );
  assert.equal(lockedModalHtml.includes('data-testid="child.parent-gate.lockout"'), true);
  assert.equal(lockedModalHtml.includes('data-testid="child.parent-gate.cancel"'), true);
  assert.equal(lockedModalHtml.includes('Quay lại góc của bé'), true);
  assert.deepEqual(scanTextForForbiddenUiTerms(stripHtmlTags(lockedModalHtml)), []);
});

test('ChildPracticeView hides PICTURE_NAMING answers, keeps stepper on Step 3 during UPLOADING/WAITING, exposes Mic Preflight, and enforces B-04 identical child HTML', () => {
  const listenRepeatEx = {
    id: '00000000-0000-4000-8000-000000000019',
    title: 'Nghe mẫu: ngôi sao',
    targetText: 'ngôi sao',
    acceptedAnswers: ['ngôi sao'],
    contentUnit: 'WORD' as const,
    interactionMode: 'LISTEN_REPEAT' as const,
    version: 1,
    maxAttempts: 5,
    modelAudio: '/audio/ngoi-sao.wav',
    promptImage: '/illustrations/items/ngoi-sao.svg',
  };
  const pictureNamingEx = {
    id: '00000000-0000-4000-8000-000000000001',
    title: 'Gọi tên con mèo',
    targetText: 'con mèo',
    acceptedAnswers: ['con mèo', 'mèo'],
    contentUnit: 'PHRASE' as const,
    interactionMode: 'PICTURE_NAMING' as const,
    version: 1,
    maxAttempts: 5,
    modelAudio: null,
    promptImage: '/cat.svg',
  };

  const idleHtml = renderToStaticMarkup(
    React.createElement(ChildPracticeView, {
      exercises: [listenRepeatEx, pictureNamingEx],
      exerciseId: pictureNamingEx.id,
      exercise: pictureNamingEx,
      stage: 'IDLE',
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
      gateSeed: 42,
      onSelectExercise: () => {},
      onPlayModelPrompt: () => {},
      onToggleRecord: () => {},
      onRecover: () => {},
      onCloseSession: () => {},
    }),
  );

  assert.equal(idleHtml.includes('con mèo'), false);
  assert.equal(idleHtml.includes('Gọi tên con mèo'), false);
  assert.equal(idleHtml.includes('Hình đố vui #2'), true);
  assert.equal(idleHtml.includes('Đây là gì nhỉ? Mình nhìn hình và gọi tên nhé.'), true);
  assert.equal(idleHtml.includes('data-testid="child.practice.mic-preflight"'), true);
  assert.equal(idleHtml.includes('data-testid="child.practice.mic-preflight.toggle"'), true);
  assert.equal(stripHtmlTags(idleHtml).includes('%'), false);

  // LISTEN_REPEAT displays targetText
  const listenHtml = renderToStaticMarkup(
    React.createElement(ChildPracticeView, {
      exercises: [listenRepeatEx],
      exerciseId: listenRepeatEx.id,
      exercise: listenRepeatEx,
      stage: 'IDLE',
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
      gateSeed: 42,
      onSelectExercise: () => {},
      onPlayModelPrompt: () => {},
      onToggleRecord: () => {},
      onRecover: () => {},
      onCloseSession: () => {},
    }),
  );
  assert.equal(listenHtml.includes('ngôi sao'), true);

  // SP-07 & SP9-07: Non-terminal PROCESSING attempt stays on Step 3 (NOT Step 4 done) and shows thinking mascot
  const processingAttempt = AttemptResponse.parse({
    attemptId: '44444444-4444-4444-8444-444444444441',
    sessionId: '55555555-5555-4555-8555-555555555555',
    jobStatus: 'PROCESSING',
    errorCode: null,
    feedbackCode: null,
    evaluation: null,
    speech: null,
    createdAt: new Date('2026-10-27T00:00:00.000Z').toISOString(),
    completedAt: null,
  });
  const processingHtml = renderToStaticMarkup(
    React.createElement(ChildPracticeView, {
      exercises: [pictureNamingEx],
      exerciseId: pictureNamingEx.id,
      exercise: pictureNamingEx,
      stage: 'WAITING',
      seconds: 0,
      busy: true,
      consentActive: true,
      consentBusy: false,
      playingModelAudio: false,
      hasActiveSession: true,
      canRecover: false,
      sessionNotice: '',
      attempt: processingAttempt,
      progress: null,
      gateSeed: 42,
      onSelectExercise: () => {},
      onPlayModelPrompt: () => {},
      onToggleRecord: () => {},
      onRecover: () => {},
      onCloseSession: () => {},
    }),
  );
  const completedCopy = mapFeedbackToChildView('TARGET_MATCHED').text;
  assert.equal(processingHtml.includes(completedCopy), false);
  assert.equal(processingHtml.includes('Chim Chích đang lắng nghe lượt vừa rồi'), true);
  assert.equal(processingHtml.includes('data-testid="child.mascot.thinking"'), true);
  // Step 3 ("Đang nghe") is active while Step 4 ("Xong") is not yet active
  assert.match(processingHtml, /class="turn-step active"><span class="turn-dot">3<\/span><span>Đang nghe<\/span>/);
  assert.match(processingHtml, /class="turn-step"><span class="turn-dot">4<\/span><span>Xong<\/span>/);

  // SP-07: CANCELLED attempt renders neutral pause copy instead of praise
  const cancelledAttempt = AttemptResponse.parse({
    attemptId: '44444444-4444-4444-8444-444444444442',
    sessionId: '55555555-5555-4555-8555-555555555555',
    jobStatus: 'CANCELLED',
    errorCode: 'SESSION_CANCELLED',
    feedbackCode: 'CANCELLED',
    evaluation: null,
    speech: null,
    createdAt: new Date('2026-10-27T00:00:00.000Z').toISOString(),
    completedAt: new Date('2026-10-27T00:00:02.000Z').toISOString(),
  });
  const cancelledHtml = renderToStaticMarkup(
    React.createElement(ChildPracticeView, {
      exercises: [pictureNamingEx],
      exerciseId: pictureNamingEx.id,
      exercise: pictureNamingEx,
      stage: 'FEEDBACK',
      seconds: 0,
      busy: false,
      consentActive: true,
      consentBusy: false,
      playingModelAudio: false,
      hasActiveSession: false,
      canRecover: false,
      sessionNotice: '',
      attempt: cancelledAttempt,
      progress: null,
      gateSeed: 42,
      onSelectExercise: () => {},
      onPlayModelPrompt: () => {},
      onToggleRecord: () => {},
      onRecover: () => {},
      onCloseSession: () => {},
    }),
  );
  assert.equal(cancelledHtml.includes(completedCopy), false);
  assert.equal(cancelledHtml.includes('Hoan hô nỗ lực'), false);
  assert.equal(cancelledHtml.includes('Lượt nói đã tạm dừng'), true);
  assert.equal(cancelledHtml.includes('SESSION_CANCELLED'), false);
  assert.equal(cancelledHtml.includes('data-testid="child.practice.evidence-gate"'), true);

  // B-04: Terminal COMPLETED TARGET_MATCHED vs NOT_MATCHED produce 100% identical child HTML
  const baseEval = evaluateTranscript({
    transcript: 'con mèo',
    acceptedAnswers: ['con mèo'],
    recognitionConfidence: null,
  });
  const baseCompleted = {
    attemptId: '44444444-4444-4444-8444-444444444444',
    sessionId: '55555555-5555-4555-8555-555555555555',
    jobStatus: 'COMPLETED' as const,
    errorCode: null,
    speech: null,
    createdAt: new Date('2026-10-27T00:00:00.000Z').toISOString(),
    completedAt: new Date('2026-10-27T00:00:02.000Z').toISOString(),
  };
  const matchedAttempt = AttemptResponse.parse({
    ...baseCompleted,
    feedbackCode: 'TARGET_MATCHED',
    evaluation: { ...baseEval, feedbackCode: 'TARGET_MATCHED' },
  });
  const notMatchedAttempt = AttemptResponse.parse({
    ...baseCompleted,
    feedbackCode: 'NOT_MATCHED',
    evaluation: { ...baseEval, feedbackCode: 'NOT_MATCHED' },
  });

  const matchedHtml = renderToStaticMarkup(
    React.createElement(ChildPracticeView, {
      exercises: [pictureNamingEx],
      exerciseId: pictureNamingEx.id,
      exercise: pictureNamingEx,
      stage: 'FEEDBACK',
      seconds: 0,
      busy: false,
      consentActive: true,
      consentBusy: false,
      playingModelAudio: false,
      hasActiveSession: true,
      canRecover: false,
      sessionNotice: '',
      attempt: matchedAttempt,
      progress: null,
      gateSeed: 101,
      onSelectExercise: () => {},
      onPlayModelPrompt: () => {},
      onToggleRecord: () => {},
      onRecover: () => {},
      onCloseSession: () => {},
    }),
  );
  const notMatchedHtml = renderToStaticMarkup(
    React.createElement(ChildPracticeView, {
      exercises: [pictureNamingEx],
      exerciseId: pictureNamingEx.id,
      exercise: pictureNamingEx,
      stage: 'FEEDBACK',
      seconds: 0,
      busy: false,
      consentActive: true,
      consentBusy: false,
      playingModelAudio: false,
      hasActiveSession: true,
      canRecover: false,
      sessionNotice: '',
      attempt: notMatchedAttempt,
      progress: null,
      gateSeed: 101,
      onSelectExercise: () => {},
      onPlayModelPrompt: () => {},
      onToggleRecord: () => {},
      onRecover: () => {},
      onCloseSession: () => {},
    }),
  );
  assert.equal(matchedHtml.includes(completedCopy), true);
  assert.equal(matchedHtml.includes('data-testid="child.mascot.happy"'), true);
  assert.equal(matchedHtml, notMatchedHtml);

  // ST9-04: Scan child components + PracticePlanPanel for zero forbidden UI terms & zero %
  const stickerZeroHtml = renderToStaticMarkup(
    React.createElement(StickerAlbumSection, {
      unlockedIds: [],
      totalSessions: 0,
    }),
  );
  assert.equal(stickerZeroHtml.includes('class="sticker-card unlocked"'), false);

  const mascotHtml = renderToStaticMarkup(React.createElement(MascotBadge, { state: 'happy' }));
  const guardHtml = renderToStaticMarkup(
    React.createElement(ChildPracticeGuardNotice, {
      interactionMode: 'PICTURE_NAMING',
      targetText: 'con mèo',
    }),
  );
  const planHtml = renderToStaticMarkup(
    React.createElement(PracticePlanPanel, {
      token: '',
      childId: '00000000-0000-4000-8000-000000000077',
    }),
  );

  // [P1-04]: ChildPracticeView with progress !== null, AppFooter with variant="home", and OnboardingWizard must contain ZERO forbidden terms
  const withProgressHtml = renderToStaticMarkup(
    React.createElement(ChildPracticeView, {
      exercises: [pictureNamingEx],
      exerciseId: pictureNamingEx.id,
      exercise: pictureNamingEx,
      stage: 'FEEDBACK',
      seconds: 0,
      busy: false,
      consentActive: true,
      consentBusy: false,
      playingModelAudio: false,
      hasActiveSession: false,
      canRecover: false,
      sessionNotice: '',
      attempt: matchedAttempt,
      progress: ProgressResponse.parse({
        ruleVersion: 'transcript-exact-v1',
        calibrated: false,
        window: 'latest-100-current-epoch',
        observedAttempts: 5,
        eligibleObservations: 4,
        matchedObservations: 3,
        excludedObservations: 1,
        targetMatchRate: null,
        metricStatus: 'PENDING_REVIEWED_DENOMINATORS_G4',
        mastery: 'NOT_IMPLEMENTED',
        history: [],
      }),
      gateSeed: 101,
      onSelectExercise: () => {},
      onPlayModelPrompt: () => {},
      onToggleRecord: () => {},
      onRecover: () => {},
      onCloseSession: () => {},
    }),
  );
  // DEV-09 / WEB-STD-29: Locked Child Mode hides adult evidence summary until ParentGate is unlocked
  assert.equal(withProgressHtml.includes('data-testid="child.practice.progress-summary"'), false);

  const unlockedProgressHtml = renderToStaticMarkup(
    React.createElement(ChildPracticeView, {
      exercises: [pictureNamingEx],
      exerciseId: pictureNamingEx.id,
      exercise: pictureNamingEx,
      stage: 'FEEDBACK',
      seconds: 0,
      busy: false,
      consentActive: true,
      consentBusy: false,
      playingModelAudio: false,
      hasActiveSession: false,
      canRecover: false,
      sessionNotice: '',
      attempt: matchedAttempt,
      progress: ProgressResponse.parse({
        ruleVersion: 'transcript-exact-v1',
        calibrated: false,
        window: 'latest-100-current-epoch',
        observedAttempts: 5,
        eligibleObservations: 4,
        matchedObservations: 3,
        excludedObservations: 1,
        targetMatchRate: null,
        metricStatus: 'PENDING_REVIEWED_DENOMINATORS_G4',
        mastery: 'NOT_IMPLEMENTED',
        history: [],
      }),
      gateSeed: 101,
      guardianUnlocked: true,
      onSelectExercise: () => {},
      onPlayModelPrompt: () => {},
      onToggleRecord: () => {},
      onRecover: () => {},
      onCloseSession: () => {},
    }),
  );
  assert.equal(unlockedProgressHtml.includes('data-testid="child.practice.progress-summary"'), true);

  const homeFooterHtml = renderToStaticMarkup(
    React.createElement(AppFooter, { variant: 'home' }),
  );
  const wizardWithChildHtml = renderToStaticMarkup(
    React.createElement(OnboardingWizard, {
      childrenList: [
        {
          id: '00000000-0000-4000-8000-000000000077',
          nickname: 'Bé Mây',
          ageBand: '4-6',
          consentActive: true,
          dataEpoch: 1,
        },
      ],
      childId: '00000000-0000-4000-8000-000000000077',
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

  for (const htmlSample of [
    idleHtml,
    processingHtml,
    cancelledHtml,
    matchedHtml,
    withProgressHtml,
    homeFooterHtml,
    wizardWithChildHtml,
    stickerZeroHtml,
    mascotHtml,
    guardHtml,
    planHtml,
  ]) {
    const plain = stripHtmlTags(htmlSample);
    assert.deepEqual(scanTextForForbiddenUiTerms(plain), []);
    assert.equal(plain.includes('%'), false);
  }
});

test('SP9-05, SP9-14, SP9-15, SP9-17 & ST9-08: RBAC 7 roles across AdminConsole, GuardianDashboard & AdultWorkspaceView', () => {
  assert.equal(ROLES_LIST.includes('CONTENT_EDITOR'), true);
  assert.equal((ROLES_LIST as readonly string[]).includes('CONTENT_REVIEWER'), false);
  for (const r of ROLES_LIST) {
    assert.equal(UserRole.safeParse(r).success, true);
    assert.equal(AdminUserUpdateInput.safeParse({ role: r }).success, true);
  }

  // ST-05: Shared media & provenance checks match backend rules
  assert.equal(
    hasRealReviewableMedia({
      id: 'ex-1',
      title: 'Nghe mẫu thiếu audio',
      targetText: 'ngôi sao',
      topic: 'thiên nhiên',
      interactionMode: 'LISTEN_REPEAT',
      status: 'DRAFT',
      approvalTier: 'DRAFT',
      modelAudio: null,
      promptImage: null,
      reviewedById: null,
    }).canApprove,
    false,
  );
  assert.equal(
    hasRealReviewableMedia({
      id: 'ex-2',
      title: 'Gọi tên chú chó dùng nhầm ảnh mèo',
      targetText: 'con chó',
      topic: 'con vật',
      interactionMode: 'PICTURE_NAMING',
      status: 'VALIDATED',
      approvalTier: 'VALIDATED',
      modelAudio: null,
      promptImage: '/cat.svg',
      mediaSource: 'INTERNAL_SVG_FIXTURE',
      mediaLicense: 'PROJECT-OWNED-1.0',
      reviewedById: null,
    }).canApprove,
    false,
  );
  assert.equal(
    hasRealReviewableMedia({
      id: 'ex-3',
      title: 'Bài thiếu tệp vật lý trên đĩa do backend báo',
      targetText: 'con chó',
      topic: 'con vật',
      interactionMode: 'PICTURE_NAMING',
      status: 'VALIDATED',
      approvalTier: 'VALIDATED',
      promptImage: '/illustrations/items/missing-on-disk.svg',
      approvable: false,
      approvalBlockReason: 'MEDIA_NOT_FOUND',
      reviewedById: null,
    }).canApprove,
    false,
  );

  // SP-12 & B-06: 25 content items + 20 users + dynamic sampleBatches + speechFunnel on ADMIN console
  const items25 = Array.from({ length: 25 }, (_, i) => ({
    id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    slug: `item-${i + 1}`,
    title: `Bài kiểm duyệt số ${i + 1}`,
    targetText: `từ số ${i + 1}`,
    topic: 'con vật',
    interactionMode: 'PICTURE_NAMING',
    status: 'VALIDATED',
    approvalTier: 'VALIDATED',
    promptImage: '/illustrations/items/con-cho.svg',
    modelAudio: null,
    reviewedById: null,
  }));
  const users20 = Array.from({ length: 20 }, (_, i) => ({
    id: `10000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    maskedEmail: `u***${i + 1}@example.test`,
    role: 'PARENT',
    status: 'ACTIVE' as const,
    totpEnabled: false,
    tokenVersion: 1,
    lastLoginAt: null,
    createdAt: '2026-10-27T00:00:00.000Z',
  }));

  const adminHtml = renderToStaticMarkup(
    React.createElement(AdminConsole, {
      userRole: 'ADMIN',
      busy: false,
      contentQueue: items25,
      contentTotalCount: 25,
      contentNextCursor: items25[19]!.id,
      contentPageIndex: 0,
      canPrevContentPage: false,
      onNextContentPage: () => {},
      onPrevContentPage: () => {},
      sampleBatches: [
        {
          id: '40000000-0000-4000-8000-000000000007',
          batchKey: 'batch-custom-07',
          topic: 'động vật',
          totalCount: 500,
          sampleSize: 50,
          passCount: 49,
          failCount: 1,
          approvedItemsCount: 420,
          skippedInvalidCount: 80,
          status: 'APPROVED',
          reviewerId: null,
          reviewedAt: null,
          note: null,
        },
      ],
      adminExercises: [],
      emailLogs: [],
      adminUsers: users20,
      opsMetrics: {
        generatedAt: '2026-10-27T00:00:00.000Z',
        queue: { queuedAttempts: 0, processingAttempts: 0, completedLast24h: 4, failedLast24h: 0 },
        library: { totalApproved: 12, reviewedCount: 12, sampledCount: 0 },
        cleanup: { pendingTasks: 0 },
        speechFunnel: {
          noSpeechLast24h: 2,
          qualityRejectedLast24h: 1,
          asrEmptyLast24h: 0,
          needsReviewLast24h: 3,
          targetMatchedLast24h: 8,
          e2eLatencyMsP50: 840,
          e2eLatencyMsP95: 1920,
        },
      },
      auditEvents: [],
      onFilterQueue: () => {},
      onDecideContentItem: () => {},
      onBulkDecideContentItems: () => {},
      onSubmitSampleBatch: () => {},
      onChangeExerciseStatus: () => {},
      onCreateAdminExercise: () => {},
    }),
  );
  assert.equal(adminHtml.includes('Bài kiểm duyệt số 15'), true);
  assert.equal(adminHtml.includes('data-testid="studio.pagination.next"'), true);
  assert.equal(adminHtml.includes('data-testid="admin.users.pagination.next"'), true);
  assert.equal(adminHtml.includes('Trang 1/2 · Hiển thị 15/20 tài khoản'), true);
  assert.equal(adminHtml.includes('batch-custom-07'), true);
  assert.equal(adminHtml.includes('batch-18'), false);
  assert.equal(adminHtml.includes('data-testid="admin.content-review.batch-provenance-summary"'), true);
  assert.equal(adminHtml.includes('data-testid="admin.speech-funnel"'), true);
  assert.equal(adminHtml.includes('840 ms'), true);
  assert.equal(adminHtml.includes('1920 ms'), true);
  assert.equal(stripHtmlTags(adminHtml).includes('%'), false);

  // SP-11, SP9-05 & ST9-08: AUDITOR sees ops metrics, unique email log row testids, AND empty-state audit trail
  const auditorEmptyAuditHtml = renderToStaticMarkup(
    React.createElement(AdminConsole, {
      userRole: 'AUDITOR',
      busy: false,
      contentQueue: [],
      contentTotalCount: 0,
      sampleBatches: [],
      adminExercises: [],
      emailLogs: [
        {
          id: '20000000-0000-4000-8000-000000000001',
          purpose: 'LOGIN_2FA',
          recipientMasked: 'a***@example.test',
          status: 'SENT',
          attempt: 1,
          providerMessageId: 'msg-123',
          errorCode: null,
          createdAt: '2026-10-27T00:00:00.000Z',
          sentAt: '2026-10-27T00:00:01.000Z',
        },
        {
          id: '20000000-0000-4000-8000-000000000002',
          purpose: 'LOGIN_2FA',
          recipientMasked: 'b***@example.test',
          status: 'SENT',
          attempt: 1,
          providerMessageId: 'msg-124',
          errorCode: null,
          createdAt: '2026-10-27T00:00:02.000Z',
          sentAt: '2026-10-27T00:00:03.000Z',
        },
      ],
      adminUsers: users20,
      opsMetrics: {
        generatedAt: '2026-10-27T00:00:00.000Z',
        queue: { queuedAttempts: 0, processingAttempts: 0, completedLast24h: 4, failedLast24h: 0 },
        library: { totalApproved: 12, reviewedCount: 12, sampledCount: 0 },
        cleanup: { pendingTasks: 0 },
      },
      auditEvents: [],
      onFilterQueue: () => {},
      onDecideContentItem: () => {},
      onBulkDecideContentItems: () => {},
      onSubmitSampleBatch: () => {},
      onChangeExerciseStatus: () => {},
      onCreateAdminExercise: () => {},
    }),
  );
  assert.equal(auditorEmptyAuditHtml.includes('data-testid="admin.ops-metrics.section"'), true);
  assert.equal(auditorEmptyAuditHtml.includes('data-testid="admin.email-logs.section"'), true);
  assert.equal(
    auditorEmptyAuditHtml.includes('data-testid="admin.email-logs.row.20000000-0000-4000-8000-000000000001"'),
    true,
  );
  assert.equal(
    auditorEmptyAuditHtml.includes('data-testid="admin.email-logs.row.20000000-0000-4000-8000-000000000002"'),
    true,
  );
  assert.equal(auditorEmptyAuditHtml.includes('data-testid="admin.audit-events.section"'), true);
  assert.equal(auditorEmptyAuditHtml.includes('data-testid="admin.audit-events.empty"'), true);
  assert.equal(auditorEmptyAuditHtml.includes('data-testid="admin.content-review.section"'), false);
  assert.equal(auditorEmptyAuditHtml.includes('data-testid="admin.users.section"'), false);

  // SP-09 & SP9-05: CONTENT_EDITOR sees Content Studio AND Core Catalog + draft creator, NOT users/email logs
  const errorEditorHtml = renderToStaticMarkup(
    React.createElement(AdminConsole, {
      userRole: 'CONTENT_EDITOR',
      busy: false,
      contentQueue: [],
      contentTotalCount: 0,
      contentQueueError: 'Tài khoản hiện tại không có quyền truy cập mục này.',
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
    }),
  );
  assert.equal(errorEditorHtml.includes('data-testid="studio.queue.error"'), true);
  assert.equal(errorEditorHtml.includes('Không có bài luyện nào khớp bộ lọc hiện tại.'), false);
  assert.equal(errorEditorHtml.includes('data-testid="admin.catalog.section"'), true);
  assert.equal(errorEditorHtml.includes('data-testid="admin.catalog.create-form"'), true);
  assert.equal(errorEditorHtml.includes('data-testid="admin.catalog.mode-listen"'), true);
  assert.equal(errorEditorHtml.includes('data-testid="admin.email-logs.section"'), false);
  assert.equal(errorEditorHtml.includes('data-testid="admin.users.section"'), false);

  // SP9-05 & SP9-14: GuardianDashboard RBAC for SUPERVISOR, PARENT, and CO_GUARDIAN
  const sampleChild = {
    id: '00000000-0000-4000-8000-000000000055',
    nickname: 'Bé Mây',
    ageBand: '4-6' as const,
    consentActive: true,
    dataEpoch: 1,
  };
  const sampleReport = ProgressReportResponse.parse({
    generatedAt: '2026-10-27T00:00:00.000Z',
    window: {
      from: '2026-10-14',
      to: '2026-10-27',
      startUtc: '2026-10-13T17:00:00.000Z',
      endUtc: '2026-10-27T16:59:59.000Z',
      timeZone: 'Asia/Ho_Chi_Minh',
      days: 14,
      cohort: 'sessions-started-in-window',
      dataEpoch: 1,
    },
    ruleVersion: 'progress-effective-v1',
    evaluationRuleVersion: 'transcript-exact-v1',
    calibrated: false,
    totals: {
      sessions: 1,
      observedAttempts: 1,
      eligibleObservations: 1,
      matchedObservations: 1,
      unresolvedReviews: 0,
      technicalExcluded: 0,
      otherExcluded: 0,
      validRecordingSeconds: 2.5,
    },
    metrics: {
      targetMatch: { numerator: 1, denominator: 1, value: 1 },
      firstAttemptMatch: { numerator: 1, denominator: 1, value: 1 },
      retryRate: { numerator: 0, denominator: 1, value: 0 },
      retryIncidence: { numerator: 0, denominator: 1, value: 0 },
      completedPracticedSessions: { numerator: 1, denominator: 1, value: 1 },
    },
    adherence: { value: null, reason: 'NO_SCHEDULE_IMPLEMENTED' },
    targets: [],
    daily: [],
    history: [],
  });
  const sampleReview = {
    attemptId: '44444444-4444-4444-8444-444444444444',
    snapshot: {
      id: '00000000-0000-4000-8000-000000000001',
      title: 'Gọi tên con mèo',
      targetText: 'con mèo',
      acceptedAnswers: ['con mèo'],
      contentUnit: 'PHRASE' as const,
      interactionMode: 'PICTURE_NAMING' as const,
      version: 1,
      maxAttempts: 5,
      modelAudio: null,
      promptImage: '/cat.svg',
    },
    automaticEvaluation: evaluateTranscript({
      transcript: 'con mèo',
      acceptedAnswers: ['con mèo'],
      recognitionConfidence: 0.91,
    }),
    effectiveDecision: 'TARGET_MATCHED' as const,
    effectiveRevision: 0,
    eligible: true,
    reviews: [],
  };

  const supervisorDashboardHtml = renderToStaticMarkup(
    React.createElement(GuardianDashboard, {
      apiUrl: 'http://localhost:4000/v1',
      token: 'sup-token',
      person: { userId: '00000000-0000-4000-8000-000000000081', role: 'SUPERVISOR' },
      childrenList: [sampleChild],
      childId: sampleChild.id,
      from: '',
      to: '',
      timeZone: 'Asia/Ho_Chi_Minh',
      busy: false,
      report: sampleReport,
      review: sampleReview,
      audioBlobUrl: '',
      audioLoading: false,
      assignments: [],
      specialistId: '',
      decision: 'TARGET_MATCHED',
      reason: 'Đồng thuận kết quả đối sánh.',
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
  assert.equal(supervisorDashboardHtml.includes('data-testid="specialist.review-form"'), true);
  assert.equal(supervisorDashboardHtml.includes('data-testid="guardian.child-danger-zone"'), false);

  const parentDashboardHtml = renderToStaticMarkup(
    React.createElement(GuardianDashboard, {
      apiUrl: 'http://localhost:4000/v1',
      token: 'parent-token',
      person: { userId: '00000000-0000-4000-8000-000000000082', role: 'PARENT' },
      childrenList: [sampleChild],
      childId: sampleChild.id,
      from: '',
      to: '',
      timeZone: 'Asia/Ho_Chi_Minh',
      busy: false,
      report: sampleReport,
      review: null,
      audioBlobUrl: '',
      audioLoading: false,
      assignments: [],
      specialistId: '',
      decision: 'NEEDS_REVIEW',
      reason: '',
      onSelectChild: () => {},
      onDeleteChild: () => {},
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
  assert.equal(parentDashboardHtml.includes('data-testid="guardian.child-danger-zone"'), true);
  assert.equal(parentDashboardHtml.includes('data-testid="guardian.delete-child-trigger"'), true);

  const coGuardianDashboardHtml = renderToStaticMarkup(
    React.createElement(GuardianDashboard, {
      apiUrl: 'http://localhost:4000/v1',
      token: 'coguardian-token',
      person: { userId: '00000000-0000-4000-8000-000000000083', role: 'CO_GUARDIAN' },
      childrenList: [sampleChild],
      childId: sampleChild.id,
      from: '',
      to: '',
      timeZone: 'Asia/Ho_Chi_Minh',
      busy: false,
      report: sampleReport,
      review: null,
      audioBlobUrl: '',
      audioLoading: false,
      assignments: [],
      specialistId: '',
      decision: 'NEEDS_REVIEW',
      reason: '',
      onSelectChild: () => {},
      onDeleteChild: () => {},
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
  assert.equal(coGuardianDashboardHtml.includes('data-testid="guardian.child-danger-zone"'), false);
  assert.equal(coGuardianDashboardHtml.includes('data-testid="guardian.co-guardian-note"'), true);

  // Real authenticated session verification: zero demo switcher, zero demo protected banners, and PARENT vs CO_GUARDIAN RBAC intact
  const prevAppEnv = process.env.NEXT_PUBLIC_APP_ENV;
  try {
    process.env.NEXT_PUBLIC_APP_ENV = 'demo';

    setAppSession(
      'parent-real-token',
      {
        userId: '00000000-0000-4000-8000-000000000090',
        role: 'PARENT',
      },
      true,
    );
    assert.equal('isDemoSandbox' in getAppSession(), false);

    const parentWorkspaceHtml = renderToStaticMarkup(
      React.createElement(AdultWorkspaceView, { routeScope: 'guardian' }),
    );
    assert.equal(
      parentWorkspaceHtml.includes('data-testid="workspace.demo-protected-banner"'),
      false,
    );
    assert.equal(parentWorkspaceHtml.includes('workspace-demo-switcher'), false);
    assert.equal(parentWorkspaceHtml.includes('data-testid="workspace.switch.content_editor"'), false);
    assert.equal(parentWorkspaceHtml.includes('data-testid="workspace.switch.admin"'), false);
    assert.equal(
      parentWorkspaceHtml.includes('data-testid="workspace.delete-account-section"'),
      true,
    );
    assert.equal(parentWorkspaceHtml.includes('data-testid="workspace.theme-toggle"'), true);

    const parentGuardianHtml = renderToStaticMarkup(
      React.createElement(GuardianDashboard, {
        apiUrl: 'http://localhost:4000/v1',
        token: 'parent-real-token',
        person: { userId: '00000000-0000-4000-8000-000000000090', role: 'PARENT' },
        childrenList: [sampleChild],
        childId: sampleChild.id,
        from: '',
        to: '',
        timeZone: 'Asia/Ho_Chi_Minh',
        busy: false,
        report: sampleReport,
        review: null,
        audioBlobUrl: '',
        audioLoading: false,
        assignments: [],
        specialistId: '',
        decision: 'NEEDS_REVIEW',
        reason: '',
        onSelectChild: () => {},
        onDeleteChild: () => {},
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
    assert.equal(
      parentGuardianHtml.includes('data-testid="guardian.demo-protected-child-note"'),
      false,
    );
    assert.equal(
      parentGuardianHtml.includes('data-testid="guardian.delete-child-trigger"'),
      true,
    );

    setAppSession(
      'coguardian-token',
      {
        userId: '00000000-0000-4000-8000-000000000091',
        role: 'CO_GUARDIAN',
      },
      true,
    );
    const coGuardianWorkspaceHtml = renderToStaticMarkup(
      React.createElement(AdultWorkspaceView, { routeScope: 'guardian' }),
    );
    assert.equal(
      coGuardianWorkspaceHtml.includes('data-testid="workspace.demo-protected-banner"'),
      false,
    );
    assert.equal(
      coGuardianWorkspaceHtml.includes('data-testid="workspace.delete-account-section"'),
      false,
    );
  } finally {
    clearAppSession();
    if (prevAppEnv === undefined) delete process.env.NEXT_PUBLIC_APP_ENV;
    else process.env.NEXT_PUBLIC_APP_ENV = prevAppEnv;
  }
});

test('SP9-16: AppHeader, getRoleNavTabs, getDefaultWorkspaceTabId & isSameSurfaceTab distinguish cross-sub-route links from same-route tabs', () => {
  const expectedTabsByRole: Record<string, string[]> = {
    ADMIN: ['overview', 'children', 'accounts', 'content', 'email-logs', 'ops', 'preview-lessons'],
    CONTENT_EDITOR: ['content', 'preview-lessons'],
    AUDITOR: ['ops', 'email-logs'],
    SPECIALIST: ['assigned', 'review', 'plan'],
    SUPERVISOR: ['assigned', 'review', 'plan'],
    PARENT: ['profile', 'practice', 'games', 'report', 'security'],
    CO_GUARDIAN: ['profile', 'practice', 'games', 'report', 'security'],
  };

  for (const [role, expectedIds] of Object.entries(expectedTabsByRole)) {
    const tabs = getRoleNavTabs(role);
    assert.deepEqual(
      tabs.map(t => t.id),
      expectedIds,
      `Unexpected nav tabs for role ${role}`,
    );
    const headerHtml = renderToStaticMarkup(
      React.createElement(AppHeader, {
        surface: 'home',
        userRole: role,
        activeNavId: tabs[0]!.id,
        onSelectNav: () => {},
        onNavigateAdultHref: () => {},
      }),
    );
    assert.equal(headerHtml.includes('data-testid="app.header.workspace-switch"'), true);
    assert.deepEqual(scanTextForForbiddenUiTerms(stripHtmlTags(headerHtml)), []);
    for (const tab of tabs) {
      assert.equal(headerHtml.includes(`data-testid="role-nav.tab.${tab.id}"`), true);
      assert.equal(headerHtml.includes(`href="${tab.href}"`), true);
    }
  }

  // Backwards-compatible 2-arg calls + 3-arg sub-route-aware checks
  assert.equal(isSameSurfaceTab('home', '/#practice-section'), true);
  assert.equal(isSameSurfaceTab('home', '/workspace/guardian?tab=report'), false);
  assert.equal(isSameSurfaceTab('workspace', '/workspace/admin?tab=ops'), true);
  assert.equal(isSameSurfaceTab('workspace', '/#practice-section'), false);

  assert.equal(isSameSurfaceTab('workspace', '/workspace/guardian?tab=report', '/workspace'), false);
  assert.equal(
    isSameSurfaceTab('workspace', '/workspace/admin?tab=ops', '/workspace/guardian'),
    false,
  );
  assert.equal(isSameSurfaceTab('workspace', '/workspace/admin?tab=ops', '/workspace/admin'), true);

  assert.equal(getDefaultWorkspaceTabId('ADMIN', 'admin'), 'overview');
  assert.equal(getDefaultWorkspaceTabId('AUDITOR', 'admin'), 'ops');
  assert.equal(getDefaultWorkspaceTabId('CONTENT_EDITOR', 'admin'), 'content');
  assert.equal(getDefaultWorkspaceTabId('SPECIALIST', 'specialist'), 'assigned');
  assert.equal(getDefaultWorkspaceTabId('PARENT', 'guardian'), 'report');
});

test('OnboardingWizard renders semantic form submission and SpeechGamesHub exposes only the 2 canonical games (G1 Bắn Sao Băng, G2 Mưa Chữ)', () => {
  const wizardHtml = renderToStaticMarkup(
    React.createElement(OnboardingWizard, {
      childrenList: [],
      childId: '',
      nickname: 'Bé Minh',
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
  assert.equal(wizardHtml.includes('<form class="wizard-create-box"'), true);
  assert.equal(wizardHtml.includes('type="submit"'), true);
  assert.deepEqual(scanTextForForbiddenUiTerms(stripHtmlTags(wizardHtml)), []);

  const gamesHtml = renderToStaticMarkup(
    React.createElement(SpeechGamesHub, {
      apiUrl: 'http://localhost:4000/v1',
      token: 'synthetic-token',
      childId: '00000000-0000-4000-8000-000000000077',
      childNickname: 'Bé Sao Nhỏ',
    }),
  );
  assert.equal(gamesHtml.includes('Bắn Sao Băng'), true);
  assert.equal(gamesHtml.includes('Mưa Chữ'), true);
  assert.equal(gamesHtml.includes('Bong Bóng Biết Bay'), false);
  assert.equal(gamesHtml.includes('Tàu Hỏa Tiếp Sức'), false);
  assert.equal(gamesHtml.includes('Đom Đóm Thắp Sáng'), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(stripHtmlTags(gamesHtml)), []);
});

test('ST9-06 & SP9-03: Static hygiene audit — 100% JSX className parity in CSS, single :root, zero !important, zero client demo password, zero relative contracts imports', () => {
  const testDir = path.dirname(fileURLToPath(import.meta.url));
  const appDir = path.resolve(testDir, '../app');
  const styleCssPath = path.join(appDir, 'style.css');
  const stylesDir = path.join(appDir, 'styles');
  const modularCssFiles = ['tokens.css', 'base.css', 'primitives.css', 'guest.css', 'child.css', 'games.css', 'adult.css', 'pages.css'];
  for (const modName of modularCssFiles) {
    assert.equal(fs.existsSync(path.join(stylesDir, modName)), true, `Missing modular stylesheet apps/web/app/styles/${modName}`);
  }
  const gamesCssPath = path.join(appDir, 'components/speech-games/speech-games.css');

  const styleCss = [
    fs.readFileSync(styleCssPath, 'utf8'),
    ...modularCssFiles.map(modName => fs.readFileSync(path.join(stylesDir, modName), 'utf8')),
  ].join('\n');
  const gamesCss = fs.readFileSync(gamesCssPath, 'utf8');
  const allCssFiles = walkFiles(appDir).filter(f => f.endsWith('.css'));
  const combinedCss = allCssFiles.map(f => fs.readFileSync(f, 'utf8')).join('\n');

  // 1. Single :root, zero !important across ALL .css files in apps/web/app, WCAG AA tokens ([P1-05]), Child 56px touch target ([P2-02]), and Reduced Motion ([P3-01])
  assert.equal((combinedCss.match(/:root\s*\{/g) ?? []).length, 1);
  assert.equal((combinedCss.match(/!important/g) ?? []).length, 0);
  assert.equal(styleCss.includes('[data-theme="adult-dark"]'), true);
  assert.equal(styleCss.includes('--brand-teal: hsl(178 68% 28%)'), true);
  assert.equal(styleCss.includes('--state-done: hsl(150 62% 25%)'), true);
  assert.equal(styleCss.includes('--state-tech: hsl(32 92% 28%)'), true);
  assert.equal(styleCss.includes('--btn-primary-fg: hsl(222 32% 10%)'), true);
  assert.equal(styleCss.includes('--btn-danger-bg: hsl(4 72% 42%)'), true);
  assert.equal(styleCss.includes('[data-theme="adult-dark"] .sg-summary-breakdown-card'), true);
  assert.equal(styleCss.includes('.child-practice-column .practice-stage-card button'), true);
  assert.equal(styleCss.includes('min-height: 56px;'), true);
  assert.equal(styleCss.includes('scroll-behavior: auto;'), true);

  // [P1-04]: Verify apps/web/app/page.tsx and apps/web/app/_home/* contain zero forbidden UI terms anywhere in source
  const homeDir = path.join(appDir, '_home');
  const homeBundleFiles = [
    path.join(appDir, 'page.tsx'),
    ...(fs.existsSync(homeDir)
      ? fs.readdirSync(homeDir).filter(n => /\.(ts|tsx)$/.test(n)).map(n => path.join(homeDir, n))
      : []),
  ];
  const homePageSrc = homeBundleFiles.map(f => fs.readFileSync(f, 'utf8')).join('\n');
  assert.deepEqual(scanTextForForbiddenUiTerms(homePageSrc), []);

  // 2. Collect all CSS class selectors (combined + style.css standalone for reverse check)
  const definedClasses = new Set<string>();
  for (const match of combinedCss.matchAll(/\.([a-zA-Z_][a-zA-Z0-9_-]*)/g)) {
    if (match[1]) definedClasses.add(match[1]);
  }

  const styleCssClean = styleCss
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/@import\s+['"][^'"]+['"]\s*;/g, '')
    .replace(/@keyframes\s+[\w-]+\s*\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/g, '');
  const styleCssClasses = new Set<string>();
  for (const match of styleCssClean.matchAll(/(?<![0-9])\.([a-zA-Z_][a-zA-Z0-9_-]*)/g)) {
    if (match[1]) styleCssClasses.add(match[1]);
  }

  // 3. Scan all TS/TSX files in apps/web/app for forbidden refs and bidirectional JSX <-> CSS parity
  const sourceFiles = walkFiles(appDir).filter(f => f.endsWith('.ts') || f.endsWith('.tsx'));
  const missingClasses: string[] = [];
  const usedJsxClasses = new Set<string>();

  for (const filePath of sourceFiles) {
    const src = fs.readFileSync(filePath, 'utf8');
    const rel = path.relative(appDir, filePath);

    assert.equal(
      src.includes('NEXT_PUBLIC_DEMO_SANDBOX_PASSWORD'),
      false,
      `Forbidden NEXT_PUBLIC_DEMO_SANDBOX_PASSWORD reference in ${rel}`,
    );
    assert.equal(
      src.includes('packages/contracts'),
      false,
      `Forbidden relative packages/contracts import in ${rel}`,
    );

    for (const m of src.matchAll(/className\s*=\s*['"]([^'"]+)['"]/g)) {
      for (const tok of (m[1] ?? '').trim().split(/\s+/)) {
        if (tok) {
          usedJsxClasses.add(tok);
          if (!definedClasses.has(tok)) {
            missingClasses.push(`${tok} (${rel})`);
          }
        }
      }
    }

    for (const tm of src.matchAll(/className\s*=\s*\{\s*`([^`]*)`\s*\}/g)) {
      const cleaned = (tm[1] ?? '').replace(/\$\{[\s\S]*?\}/g, ' ');
      for (const tok of cleaned.trim().split(/\s+/)) {
        if (tok && /^[a-z][a-z0-9_-]*$/.test(tok) && !tok.endsWith('-')) {
          usedJsxClasses.add(tok);
          if (!definedClasses.has(tok)) {
            missingClasses.push(`${tok} (${rel})`);
          }
        }
      }
    }

    for (const m of src.matchAll(/className\s*=\s*\{([\s\S]*?)\}/g)) {
      const expr = (m[1] ?? '').replace(/[!=]==?\s*['"][^'"]*['"]/g, '');
      for (const sm of expr.matchAll(/['"]([a-zA-Z0-9_\s-]+)['"]/g)) {
        for (const tok of (sm[1] ?? '').trim().split(/\s+/)) {
          if (tok && /^[a-z][a-z0-9_-]*$/.test(tok)) {
            usedJsxClasses.add(tok);
            if (!definedClasses.has(tok)) {
              missingClasses.push(`${tok} (${rel})`);
            }
          }
        }
      }
      for (const tm of expr.matchAll(/`([^`]+)`/g)) {
        const cleaned = (tm[1] ?? '').replace(/\$\{[^}]+\}/g, ' ');
        for (const tok of cleaned.trim().split(/\s+/)) {
          if (tok && /^[a-z][a-z0-9_-]*$/.test(tok) && !tok.endsWith('-')) {
            usedJsxClasses.add(tok);
            if (!definedClasses.has(tok)) {
              missingClasses.push(`${tok} (${rel})`);
            }
          }
        }
      }
    }
  }

  assert.deepEqual(missingClasses, []);

  // 4. [P2-03] Reverse parity check (style.css -> JSX): zero orphaned classes in apps/web/app/style.css
  const dynamicTemplateClasses = new Set<string>([
    'sr-only',
    'state-idle',
    'state-ready',
    'state-too_quiet',
    'state-too_loud',
    'weak',
    'medium',
    'strong',
    'tone-teal',
    'tone-amber',
    'tone-purple',
    'tone-neutral',
    'tone-coral',
    'tone-sun',
    'tone-mint',
    'tone-sky',
    'tone-grape',
    'pop-btn-primary',
    'pop-btn-secondary',
    'pop-btn-ghost',
    'pop-btn-child',
    'pop-btn-sun',
    'pop-btn-mint',
    'pop-btn-sm',
    'pop-btn-md',
    'pop-btn-lg',
    'pop-card-white',
    'pop-card-sun',
    'pop-card-mint',
    'pop-card-sky',
    'pop-card-grape',
    'pop-card-coral',
    'pop-card-flat',
    'pop-sticker-sun',
    'pop-sticker-coral',
    'pop-sticker-mint',
    'pop-sticker-sky',
    'pop-sticker-grape',
    'pop-sticker-bubblegum',
    'pop-sticker-white',
    'pop-sheet-right',
    'pop-sheet-bottom',
    'pop-hand-highlight-sun',
    'pop-hand-highlight-coral',
    'pop-hand-highlight-mint',
    'p1',
    'p2',
    'p3',
    'p4',
    'p5',
    'p6',
    'p7',
    'p8',
  ]);
  const orphanedStyleClasses = [...styleCssClasses].filter(
    cls => !usedJsxClasses.has(cls) && !dynamicTemplateClasses.has(cls),
  );
  assert.deepEqual(orphanedStyleClasses, []);
});

test('V10-UI Web guardrails: SP-W08 consent checkbox, SP-W11 password & zero-timer record label, SP-W12 B05/4-6/retry-save, SP-W13/F-06 30 topics & single mode control, F-07/F-14 account guards', () => {
  // [SP-W08]: OnboardingWizard requires explicit guardian confirmation checkbox before enabling grant-consent
  const unconsentedWizardHtml = renderToStaticMarkup(
    React.createElement(OnboardingWizard, {
      childrenList: [
        {
          id: '00000000-0000-4000-8000-000000000077',
          nickname: 'Bé Minh',
          ageBand: '4-6',
          consentActive: false,
          dataEpoch: 0,
        },
      ],
      childId: '00000000-0000-4000-8000-000000000077',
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
  assert.equal(unconsentedWizardHtml.includes('data-testid="onboarding.consent-checkbox"'), true);
  const extractTagByTestId = (html: string, testId: string): string => {
    const escaped = testId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return html.match(new RegExp(`<button[^>]*data-testid="${escaped}"[^>]*>`))?.[0] ?? '';
  };
  assert.equal(
    extractTagByTestId(unconsentedWizardHtml, 'onboarding.grant-consent').includes('disabled='),
    true,
  );

  // [SP-W11]: evaluatePasswordStrength never outputs forbidden term "Yếu" and RECORDING hides elapsed seconds
  const shortPw = evaluatePasswordStrength('short');
  assert.equal(shortPw.label, 'Cần thêm ký tự (tối thiểu 12 ký tự)');
  assert.equal(shortPw.label.toLowerCase().includes('yếu'), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(shortPw.label), []);

  const recordingEx = {
    id: '00000000-0000-4000-8000-000000000001',
    slug: 'cat-1',
    title: 'Gọi tên con mèo',
    targetText: 'con mèo',
    acceptedAnswers: ['con mèo'],
    contentUnit: 'PHRASE' as const,
    interactionMode: 'PICTURE_NAMING' as const,
    promptImage: '/cat.svg',
    modelAudio: null,
    version: 1,
    maxAttempts: 5,
  };
  const recordingHtml = renderToStaticMarkup(
    React.createElement(ChildPracticeView, {
      exercises: [recordingEx],
      exerciseId: recordingEx.id,
      exercise: recordingEx,
      stage: 'RECORDING',
      seconds: 9,
      busy: true,
      consentActive: true,
      consentBusy: false,
      playingModelAudio: false,
      hasActiveSession: true,
      canRecover: false,
      sessionNotice: '',
      attempt: null,
      progress: null,
      gateSeed: 101,
      onSelectExercise: () => {},
      onPlayModelPrompt: () => {},
      onToggleRecord: () => {},
      onRecover: () => {},
      onCloseSession: () => {},
    }),
  );
  const recordBtnMatch = recordingHtml.match(
    /<button[^>]*data-testid="child\.practice\.record-btn"[^>]*>([\s\S]*?)<\/button>/,
  );
  assert.ok(recordBtnMatch);
  assert.equal(stripHtmlTags(recordBtnMatch[1] ?? ''), 'Dừng ghi âm');
  assert.equal(/\d/.test(stripHtmlTags(recordBtnMatch[1] ?? '')), false);

  // [SP-W12]: SpeechGameStage enforces B05 adult button lock, hides target text for ageBand 4-6 when promptImage exists, and renders retry save button on error
  const targets = Array.from({ length: 5 }, (_, idx) => ({
    exerciseId: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, '0')}`,
    targetText: `con mèo ${idx + 1}`,
    contentUnit: 'PHRASE' as const,
    topic: 'động vật',
    modelAudio: `/audio/curated-vi/sample-${idx + 1}.wav`,
    promptImage: '/cat.svg',
    source: 'PLAN' as const,
    modelAudioDurationMs: 1200,
  }));
  const listenPromptMachine = createGameTurnMachine({
    gameType: 'G1',
    mode: 'ADULT_CONFIRM',
    targets,
    nowMs: 0,
    allowCloseOption: true,
  });
  const listenStageHtml = renderToStaticMarkup(
    React.createElement(SpeechGameStage, {
      activeGame: 'G1',
      machineState: listenPromptMachine,
      reducedMotion: false,
      childAgeBand: '4-6',
      sessionSaved: false,
      undoRemainingMs: 0,
      detectorEvent: 'NONE',
      currentDbLevel: -80,
      onTogglePause: () => {},
      onEarlyExit: () => {},
      onPlayAgain: () => {},
      onBackToHub: () => {},
      onAdultDecision: () => {},
      onUndo: () => {},
      onReplayPrompt: () => {},
    }),
  );
  // B05: disabled during LISTEN_PROMPT
  assert.equal(extractTagByTestId(listenStageHtml, 'adult-btn-EXACT').includes('disabled='), true);
  assert.equal(extractTagByTestId(listenStageHtml, 'adult-btn-CLOSE').includes('disabled='), true);
  assert.equal(extractTagByTestId(listenStageHtml, 'adult-btn-RETRY').includes('disabled='), true);
  // Age 4-6 with promptImage hides child target text while keeping adult dock cue
  assert.equal(listenStageHtml.includes('data-testid="game-target-text"'), false);
  assert.equal(listenStageHtml.includes('Từ mục tiêu: “con mèo 1”'), true);

  const waitSpeechMachine = reduceGameTurn(listenPromptMachine, {
    type: 'PROMPT_AUDIO_ENDED',
    nowMs: 1200,
  });
  const waitSpeechHtml = renderToStaticMarkup(
    React.createElement(SpeechGameStage, {
      activeGame: 'G1',
      machineState: waitSpeechMachine,
      reducedMotion: false,
      childAgeBand: '7-8',
      sessionSaved: false,
      undoRemainingMs: 0,
      detectorEvent: 'NONE',
      currentDbLevel: -80,
      onTogglePause: () => {},
      onEarlyExit: () => {},
      onPlayAgain: () => {},
      onBackToHub: () => {},
      onAdultDecision: () => {},
      onUndo: () => {},
      onReplayPrompt: () => {},
    }),
  );
  assert.equal(extractTagByTestId(waitSpeechHtml, 'adult-btn-EXACT').includes('disabled='), false);
  assert.equal(waitSpeechHtml.includes('data-testid="game-target-text"'), true);

  const completedMachine = reduceGameTurn(waitSpeechMachine, {
    type: 'EARLY_EXIT',
    nowMs: 2000,
  });
  const saveErrorHtml = renderToStaticMarkup(
    React.createElement(SpeechGameStage, {
      activeGame: 'G1',
      machineState: completedMachine,
      reducedMotion: false,
      childAgeBand: '4-6',
      sessionSaved: false,
      sessionSaveError: true,
      undoRemainingMs: 0,
      detectorEvent: 'NONE',
      currentDbLevel: -80,
      onTogglePause: () => {},
      onEarlyExit: () => {},
      onPlayAgain: () => {},
      onBackToHub: () => {},
      onRetrySaveSession: () => {},
      onAdultDecision: () => {},
      onUndo: () => {},
      onReplayPrompt: () => {},
    }),
  );
  assert.equal(saveErrorHtml.includes('data-testid="game-retry-save-btn"'), true);

  // [SP-W13] & [F-06]: AdminConsole renders all 30 canonical topics and zero duplicate <select name="newMode"
  const editorHtml = renderToStaticMarkup(
    React.createElement(AdminConsole, {
      userRole: 'CONTENT_EDITOR',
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
    }),
  );
  assert.equal(CONTENT_TOPICS_30.length, 30);
  for (const topic of CONTENT_TOPICS_30) {
    assert.equal(editorHtml.includes(`value="${topic}"`), true, `Missing topic option: ${topic}`);
  }
  assert.equal(editorHtml.includes('name="newMode"'), false);

  // [F-07]: Account deletion confirmation accepts diacritic & ASCII
  assert.equal(isDeleteAccountConfirmationValid('XÓA TÀI KHOẢN'), true);
  assert.equal(isDeleteAccountConfirmationValid('  xóa tài khoản  '), true);
  assert.equal(isDeleteAccountConfirmationValid('XOA TAI KHOAN'), true);
  assert.equal(isDeleteAccountConfirmationValid('XOA'), false);

  // [V10R2-03]: Web CHOICE_SPEAK renders 2+ interactive choice options, proper eyebrow/idle prompt, and 4-6 pre-literate guard
  const choiceOptions = buildWebChoiceSpeakOptions({
    id: '00000000-0000-4000-8800-000000000096',
    targetText: 'con chó',
    acceptedAnswers: ['con chó', 'chó', 'mèo', 'con mèo'],
  });
  assert.equal(choiceOptions.length, 2);
  assert.equal(choiceOptions.includes('con chó'), true);
  assert.equal(choiceOptions.includes('con mèo'), true);

  const choiceSpeakEx = {
    id: '00000000-0000-4000-8800-000000000096',
    title: 'Chọn từ nói: chú chó hay chú mèo',
    targetText: 'con chó',
    acceptedAnswers: ['con chó', 'chó', 'mèo', 'con mèo'],
    contentUnit: 'WORD' as const,
    interactionMode: 'CHOICE_SPEAK' as const,
    version: 1,
    maxAttempts: 5,
    modelAudio: '/audio/curated-vi/con-cho.wav',
    promptImage: '/illustrations/items/con-cho.svg',
  };
  const choiceSpeak46Html = renderToStaticMarkup(
    React.createElement(ChildPracticeView, {
      childAgeBand: '4-6',
      exercises: [choiceSpeakEx],
      exerciseId: choiceSpeakEx.id,
      exercise: choiceSpeakEx,
      stage: 'IDLE',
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
      gateSeed: 42,
      onSelectExercise: () => {},
      onPlayModelPrompt: () => {},
      onToggleRecord: () => {},
      onRecover: () => {},
      onCloseSession: () => {},
    }),
  );
  assert.equal(choiceSpeak46Html.includes('CHỌN TỪ · NÓI CÙNG MÌNH'), true);
  assert.equal(choiceSpeak46Html.includes('data-testid="child.practice.choice-option-0"'), true);
  assert.equal(choiceSpeak46Html.includes('data-testid="child.practice.choice-option-1"'), true);
  assert.equal(choiceSpeak46Html.includes('data-testid="child.practice.target-text"'), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(stripHtmlTags(choiceSpeak46Html)), []);
});

test('V11 Studio & Architecture: MascotChichSvg, VoiceVisualizer, 30-Topic Catalog, AdventureMap, /library, /defense-demo, Topic Grouping & 248px Adult Sidebar', () => {
  // 1. MascotChichSvg pure-vector poses + normalization
  assert.equal(normalizeChichPose('idle'), 'hello');
  assert.equal(normalizeChichPose('gentle-guide'), 'ask-adult');
  for (const pose of ['hello', 'listening', 'thinking', 'happy', 'ask-adult', 'sleepy', 'idle', 'gentle-guide'] as const) {
    const svgHtml = renderToStaticMarkup(React.createElement(MascotChichSvg, { state: pose, size: 72 }));
    assert.equal(svgHtml.includes('<svg'), true);
    assert.equal(svgHtml.includes('<text'), false, `MascotChichSvg must be pure vector without <text> in pose ${pose}`);
    assert.equal(stripHtmlTags(svgHtml).includes('%'), false);
    assert.deepEqual(scanTextForForbiddenUiTerms(stripHtmlTags(svgHtml)), []);
  }

  // 2. VoiceVisualizer components (LiveAudioSpectrum, InteractiveMicTester, ChimChichVoiceHelper)
  const spectrumHtml = renderToStaticMarkup(
    React.createElement(LiveAudioSpectrum, { active: true, barCount: 24, variant: 'studio', label: 'Phổ âm thanh trực tiếp' }),
  );
  assert.equal((spectrumHtml.match(/class="spectrum-bar"/g) ?? []).length, 24);
  assert.equal(stripHtmlTags(spectrumHtml).includes('%'), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(stripHtmlTags(spectrumHtml)), []);

  const micTesterHtml = renderToStaticMarkup(React.createElement(InteractiveMicTester, { compact: false }));
  assert.equal(micTesterHtml.includes('Thử Micro'), true);
  assert.equal(stripHtmlTags(micTesterHtml).includes('%'), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(stripHtmlTags(micTesterHtml)), []);

  const helperHtml = renderToStaticMarkup(
    React.createElement(ChimChichVoiceHelper, { promptText: 'Em chào cô ạ', compact: false }),
  );
  assert.equal(helperHtml.includes('Trợ lý Chim Chích hướng dẫn nhịp nói (nội bộ)'), true);
  assert.equal(stripHtmlTags(helperHtml).includes('%'), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(stripHtmlTags(helperHtml)), []);

  // 3. 30-Topic Catalog, diacritic-insensitive search & phonetic breakdown
  assert.equal(Object.keys(VOICE_TOPIC_CATALOG).length, CONTENT_TOPICS_30.length);
  for (const topic of CONTENT_TOPICS_30) {
    assert.ok(VOICE_TOPIC_CATALOG[topic], `Missing VOICE_TOPIC_CATALOG entry for ${topic}`);
  }
  assert.equal(ADVENTURE_ISLANDS.length, 5);

  const sunEx = {
    id: '00000000-0000-4000-8000-000000000101',
    title: 'Mặt trời buổi sáng',
    targetText: 'mặt trời',
    acceptedAnswers: ['mặt trời'],
    contentUnit: 'WORD' as const,
    interactionMode: 'LISTEN_REPEAT' as const,
    version: 1,
    maxAttempts: 5,
    modelAudio: '/audio/curated-vi/mat-troi.wav',
    promptImage: '/illustrations/items/mat-troi.svg',
  };
  const picEx = {
    id: '00000000-0000-4000-8000-000000000102',
    title: 'Gọi tên qua tranh: con mèo',
    targetText: 'con mèo',
    acceptedAnswers: ['con mèo', 'mèo'],
    contentUnit: 'WORD' as const,
    interactionMode: 'PICTURE_NAMING' as const,
    version: 1,
    maxAttempts: 5,
    modelAudio: null,
    promptImage: '/illustrations/items/con-meo.svg',
  };

  assert.equal(matchesVietnameseVoiceSearch(sunEx, 'mat troi'), true);
  assert.equal(matchesVietnameseVoiceSearch(sunEx, 'MẶT TRỜI'), true);
  assert.equal(matchesVietnameseVoiceSearch(picEx, 'con meo', { allowPictureNamingTarget: false }), false);
  assert.equal(matchesVietnameseVoiceSearch(picEx, 'con meo', { allowPictureNamingTarget: true }), true);

  const phonetics = describeVietnamesePhonetics('mặt trời');
  assert.equal(phonetics.syllableCount, 2);
  assert.equal(phonetics.syllables.length, 2);

  // 4. AdventureMapView hides PICTURE_NAMING target text & keeps zero % / zero forbidden terms
  const adventureHtml = renderToStaticMarkup(
    React.createElement(AdventureMapView, {
      exercises: [sunEx, picEx],
      selectedExerciseId: sunEx.id,
      onStartStation: () => {},
    }),
  );
  assert.equal(adventureHtml.includes('data-testid="child.adventure.map"'), true);
  assert.equal(adventureHtml.includes('mặt trời'), true);
  assert.equal(adventureHtml.includes('con mèo'), false, 'AdventureMapView must hide PICTURE_NAMING target text');
  assert.equal(stripHtmlTags(adventureHtml).includes('%'), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(stripHtmlTags(adventureHtml)), []);

  // 5. /library VoiceLibraryShowcase (and /defense-demo removed in T1.2)
  const libraryHtml = renderToStaticMarkup(
    React.createElement(VoiceLibraryShowcase, {
      initialExercises: [sunEx, picEx],
      apiUrl: 'http://localhost:4000/v1',
      autoFetch: false,
    }),
  );
  assert.equal(libraryHtml.includes('data-testid="library.root"'), true);
  assert.equal(libraryHtml.includes('data-testid="library.search-input"'), true);
  assert.equal(stripHtmlTags(libraryHtml).includes('%'), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(stripHtmlTags(libraryHtml)), []);
  assert.equal(
    fs.existsSync(path.resolve(process.cwd(), 'apps/web/app/defense-demo/page.tsx')),
    false,
  );

  // 6. GuardianDashboard Topic Grouping, Review Audio Studio & AdultWorkspaceView 248px Sidebar
  const sampleReport = ProgressReportResponse.parse({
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
      technicalExcluded: 0,
      otherExcluded: 0,
      validRecordingSeconds: 9.2,
    },
    metrics: {
      targetMatch: { numerator: 4, denominator: 5, value: 0.8 },
      firstAttemptMatch: { numerator: 3, denominator: 4, value: 0.75 },
      retryRate: { numerator: 1, denominator: 4, value: 0.25 },
      retryIncidence: { numerator: 1, denominator: 4, value: 0.25 },
      completedPracticedSessions: { numerator: 4, denominator: 4, value: 1 },
    },
    adherence: {
      value: 0.8,
      reason: 'SCHEDULED_PLAN_SESSIONS',
      numerator: 4,
      denominator: 5,
    },
    targets: [
      {
        exerciseId: '00000000-0000-4000-8000-000000000101',
        version: 1,
        title: 'Mặt trời buổi sáng',
        eligibleObservations: 4,
        eligibleSessions: 3,
        targetMatch: { numerator: 4, denominator: 4, value: 1 },
        firstAttemptMatch: { numerator: 3, denominator: 3, value: 1 },
        practiceCriteria: 'PRACTICE_CRITERIA_MET',
      },
      {
        exerciseId: '00000000-0000-4000-8000-000000000102',
        version: 1,
        title: 'Quả táo đỏ',
        eligibleObservations: 1,
        eligibleSessions: 1,
        targetMatch: { numerator: 0, denominator: 1, value: 0 },
        firstAttemptMatch: { numerator: 0, denominator: 1, value: 0 },
        practiceCriteria: 'INSUFFICIENT_DATA',
      },
    ],
    daily: [
      { date: '2026-10-28', observedAttempts: 3, eligibleObservations: 3, matchedObservations: 2 },
      { date: '2026-10-29', observedAttempts: 3, eligibleObservations: 2, matchedObservations: 2 },
    ],
    history: [],
  });

  const guardianHtml = renderToStaticMarkup(
    React.createElement(GuardianDashboard, {
      apiUrl: 'http://localhost:4000/v1',
      token: 'synthetic-token',
      person: { userId: '00000000-0000-4000-8000-000000000090', role: 'PARENT' },
      childrenList: [
        {
          id: '00000000-0000-4000-8000-000000000077',
          nickname: 'Bé Sao Nhỏ',
          ageBand: '4-6',
          consentActive: true,
          dataEpoch: 1,
        },
      ],
      childId: '00000000-0000-4000-8000-000000000077',
      from: '',
      to: '',
      timeZone: 'Asia/Ho_Chi_Minh',
      busy: false,
      report: sampleReport,
      review: {
        attemptId: '00000000-0000-4000-8000-000000000301',
        eligible: true,
        snapshot: sunEx,
        automaticEvaluation: evaluateTranscript({
          transcript: 'mặt trời',
          acceptedAnswers: ['mặt trời'],
          recognitionConfidence: null,
        }),
        effectiveDecision: 'TARGET_MATCHED',
        effectiveRevision: 0,
        reviews: [],
        audioAccesses: [],
      },
      audioBlobUrl: 'blob:synthetic-review-audio',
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
  assert.equal(guardianHtml.includes('data-testid="guardian.topic-grouping"'), true);
  assert.equal(guardianHtml.includes('data-testid="guardian.targets-steady"'), true);
  assert.equal(guardianHtml.includes('data-testid="guardian.targets-accompany"'), true);
  assert.equal(guardianHtml.includes('data-testid="guardian.review-audio-studio"'), true);
  assert.equal(guardianHtml.includes('aria-label="Bản ghi âm lượt luyện"'), true);
  assert.equal(stripHtmlTags(guardianHtml).includes('%'), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(stripHtmlTags(guardianHtml)), []);

  const heatmapHtml = renderToStaticMarkup(React.createElement(ActivityHeatmap, { daily: sampleReport.daily }));
  assert.equal(heatmapHtml.includes('<svg'), true);
  assert.equal(stripHtmlTags(heatmapHtml).includes('%'), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(stripHtmlTags(heatmapHtml)), []);

  try {
    setAppSession(
      'sidebar-test-token',
      { userId: '00000000-0000-4000-8000-000000000090', role: 'PARENT' },
      true,
    );
    const workspaceHtml = renderToStaticMarkup(
      React.createElement(AdultWorkspaceView, { routeScope: 'guardian' }),
    );
    assert.equal(workspaceHtml.includes('data-testid="workspace.sidebar.rail"'), true);
    assert.equal(workspaceHtml.includes('data-testid="workspace.cmdk.trigger"'), true);
    assert.equal(workspaceHtml.includes('class="adult-sidebar-link-icon"'), true);
    assert.equal(workspaceHtml.includes('class="adult-sidebar-link-text"'), true);
    assert.equal(workspaceHtml.includes('Nhập chính xác cụm chữ'), false);
    assert.equal(stripHtmlTags(workspaceHtml).includes('%'), false);
    assert.deepEqual(scanTextForForbiddenUiTerms(stripHtmlTags(workspaceHtml)), []);
  } finally {
    clearAppSession();
  }

  // 7. V11 Audit Hardening ([R1-02], [R1-04], [R1-06]): childSafePlanExerciseTitle masks PICTURE_NAMING answers while keeping target-free titles, and null promptImage never renders /cat.svg
  assert.equal(
    childSafePlanExerciseTitle(picEx, 0),
    'Hình đố vui #1',
    'PICTURE_NAMING plan item containing targetText must be masked in child mode',
  );
  assert.equal(
    childSafePlanExerciseTitle(
      { ...picEx, title: 'Nhìn hình gọi tên' },
      0,
    ),
    'Nhìn hình gọi tên',
    'Target-free PICTURE_NAMING title must remain intact',
  );
  assert.equal(childSafePlanExerciseTitle(sunEx, 0), sunEx.title);

  const nullImgEx = {
    ...sunEx,
    id: '00000000-0000-4000-8000-000000000109',
    title: 'Em chào cô ạ',
    targetText: 'em chào cô ạ',
    acceptedAnswers: ['em chào cô ạ'],
    promptImage: null,
  };
  const nullImgHtml = renderToStaticMarkup(
    React.createElement(ChildPracticeView, {
      exercises: [nullImgEx],
      exerciseId: nullImgEx.id,
      exercise: nullImgEx,
      stage: 'IDLE',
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
      gateSeed: 42,
      onSelectExercise: () => {},
      onPlayModelPrompt: () => {},
      onToggleRecord: () => {},
      onRecover: () => {},
      onCloseSession: () => {},
    }),
  );
  assert.equal(nullImgHtml.includes('/cat.svg'), false, 'Null promptImage must not fall back to /cat.svg');
  assert.equal(nullImgHtml.includes('lesson-pic-fallback-icon'), true);
  assert.equal(nullImgHtml.includes('lesson-stage-mascot-fallback'), true);

  const childPlanHtml = renderToStaticMarkup(
    React.createElement(PracticePlanPanel, {
      token: '',
      childId: '00000000-0000-4000-8000-000000000077',
      childMode: true,
    }),
  );
  assert.equal(childPlanHtml.includes('Chỉnh sửa kế hoạch tuần này'), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(stripHtmlTags(childPlanHtml)), []);
});

test('RV-AUDIO-01: SamplePlaybackController blocks stale AbortError/onended/onerror/speakerTailTimer across rapid A->B->C switches, surfaces warm child-safe Vietnamese notice on real failure, and cleans up on invalidate', async () => {
  type PendingPlay = {
    resolve: () => void;
    reject: (reason?: unknown) => void;
  };
  type ScheduledTimer = {
    id: number;
    ms: number;
    cb: () => void;
    cancelled: boolean;
  };

  let nextTimerId = 1;
  const timers: ScheduledTimer[] = [];
  const scheduleTimeout = (cb: () => void, ms: number) => {
    const entry: ScheduledTimer = { id: nextTimerId++, ms, cb, cancelled: false };
    timers.push(entry);
    return entry.id as unknown as ReturnType<typeof setTimeout>;
  };
  const cancelTimeout = (handle: ReturnType<typeof setTimeout>) => {
    const id = handle as unknown as number;
    const found = timers.find(t => t.id === id);
    if (found) found.cancelled = true;
  };

  const playQueue: PendingPlay[] = [];
  const pauseLog: Array<{
    srcAtPause: string;
    listenersClearedBeforePause: boolean;
  }> = [];
  let removedSrcCount = 0;

  const sharedAudio: SampleAudioElementLike = {
    src: '',
    currentTime: 3.2,
    playbackRate: 1,
    crossOrigin: null,
    onended: null,
    onerror: null,
    onloadedmetadata: null,
    pause() {
      pauseLog.push({
        srcAtPause: this.src,
        listenersClearedBeforePause:
          this.onended === null && this.onerror === null && this.onloadedmetadata === null,
      });
    },
    play() {
      return new Promise<void>((resolve, reject) => {
        playQueue.push({ resolve, reject });
      });
    },
    removeAttribute(attr: string) {
      if (attr === 'src') {
        this.src = '';
        removedSrcCount += 1;
      }
    },
  };

  const stateHistory: SamplePlaybackSnapshot[] = [];
  const emittedErrors: string[] = [];
  const controller = createSamplePlaybackController({
    speakerTailMs: 250,
    scheduleTimeout,
    cancelTimeout,
    onStateChange: snap => stateHistory.push(snap),
    onPlaybackError: msg => emittedErrors.push(msg),
  });

  // 1. Rapid switch A -> B while play() of A is still pending and rejects late with AbortError
  const tokenA = controller.startPlayback({
    itemKey: 'ex-a',
    audio: sharedAudio,
    src: '/audio/curated-vi/a.wav',
    playbackRate: 0.8,
  });
  assert.equal(tokenA, 1);
  assert.equal(controller.isCurrent(tokenA), true);
  assert.equal(controller.snapshot().isPlaying, true);
  assert.equal(controller.snapshot().playingItemKey, 'ex-a');
  const staleOnEndedFromA = sharedAudio.onended;
  const staleOnErrorFromA = sharedAudio.onerror;
  assert.equal(typeof staleOnEndedFromA, 'function');
  assert.equal(typeof staleOnErrorFromA, 'function');

  // Switch immediately to B before A's play() settles
  sharedAudio.onloadedmetadata = () => {};
  const tokenB = controller.startPlayback({
    itemKey: 'ex-b',
    audio: sharedAudio,
    src: '/audio/curated-vi/b.wav',
    playbackRate: 1,
  });
  assert.equal(tokenB, 2);
  assert.equal(controller.isCurrent(tokenA), false);
  assert.equal(controller.isCurrent(tokenB), true);
  assert.equal(pauseLog.at(-1)?.listenersClearedBeforePause, true);
  assert.equal(controller.snapshot().isPlaying, true);
  assert.equal(controller.snapshot().playingItemKey, 'ex-b');

  // A's play() rejects late with AbortError -> B must stay playing and record button must stay locked!
  const abortError = Object.assign(new Error('The play() request was interrupted by a new load request.'), {
    name: 'AbortError',
  });
  playQueue[0]!.reject(abortError);
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(controller.snapshot().isPlaying, true);
  assert.equal(controller.snapshot().playingItemKey, 'ex-b');
  assert.equal(controller.snapshot().speakerTailCooldown, false);
  assert.deepEqual(emittedErrors, []);

  // Verify ChildPracticeView keeps record button disabled while B is still playing
  const lockedRecordHtml = renderToStaticMarkup(
    React.createElement(ChildPracticeView, {
      exercises: [
        {
          id: '00000000-0000-4000-8000-000000000101',
          title: 'Mặt trời buổi sáng',
          targetText: 'mặt trời',
          acceptedAnswers: ['mặt trời'],
          contentUnit: 'WORD',
          interactionMode: 'LISTEN_REPEAT',
          version: 1,
          maxAttempts: 5,
          modelAudio: '/audio/curated-vi/b.wav',
          promptImage: '/illustrations/items/mat-troi.svg',
        },
      ],
      exerciseId: '00000000-0000-4000-8000-000000000101',
      stage: 'IDLE',
      seconds: 0,
      busy: false,
      consentActive: true,
      consentBusy: false,
      playingModelAudio: controller.snapshot().isPlaying,
      speakerTailCooldown: controller.snapshot().speakerTailCooldown,
      hasActiveSession: false,
      canRecover: false,
      sessionNotice: '',
      attempt: null,
      progress: null,
      gateSeed: 42,
      onSelectExercise: () => {},
      onPlayModelPrompt: () => {},
      onToggleRecord: () => {},
      onRecover: () => {},
      onCloseSession: () => {},
    }),
  );
  assert.match(
    lockedRecordHtml,
    /<button[^>]*disabled=""[^>]*data-testid="child\.practice\.record-btn"/,
  );

  // 2. Late queued onended / onerror from A firing after B started -> completely blocked
  staleOnEndedFromA?.call(sharedAudio, undefined);
  staleOnErrorFromA?.call(sharedAudio, undefined);
  assert.equal(controller.handleEnded(tokenA), false);
  assert.equal(controller.handleFailure(tokenA, new Error('LATE_404')).applied, false);
  assert.equal(controller.snapshot().isPlaying, true);
  assert.equal(controller.snapshot().playingItemKey, 'ex-b');
  assert.deepEqual(emittedErrors, []);

  // Complete B normally -> enters 250ms speakerTailCooldown, then start C before B's cooldown timer fires
  playQueue[1]!.resolve();
  await Promise.resolve();
  sharedAudio.onended?.call(sharedAudio, undefined);
  assert.equal(controller.snapshot().isPlaying, false);
  assert.equal(controller.snapshot().speakerTailCooldown, true);
  const cooldownTimerFromB = timers.at(-1);
  assert.ok(cooldownTimerFromB);
  assert.equal(cooldownTimerFromB.cancelled, false);

  const tokenC = controller.startPlayback({
    itemKey: 'ex-c',
    audio: sharedAudio,
    src: '/audio/curated-vi/c.wav',
  });
  assert.equal(tokenC, 3);
  assert.equal(cooldownTimerFromB.cancelled, true);
  assert.equal(controller.snapshot().isPlaying, true);
  assert.equal(controller.snapshot().playingItemKey, 'ex-c');
  assert.equal(controller.snapshot().speakerTailCooldown, false);

  // Even if B's stale timer callback executes late, C's state is untouched
  cooldownTimerFromB.cb();
  assert.equal(controller.snapshot().isPlaying, true);
  assert.equal(controller.snapshot().playingItemKey, 'ex-c');

  // 3. Genuine failure on current generation C (404: both onerror AND play().catch reject) -> releases lock & emits friendly notice ONCE
  sharedAudio.onerror?.call(sharedAudio, undefined);
  playQueue[2]!.reject(
    Object.assign(new Error('Failed to load because no supported source was found.'), {
      name: 'NotSupportedError',
    }),
  );
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(controller.snapshot().isPlaying, false);
  assert.equal(controller.snapshot().playingItemKey, null);
  assert.equal(controller.snapshot().speakerTailCooldown, false);
  assert.equal(emittedErrors.length, 1);
  assert.equal(emittedErrors[0], SAMPLE_PLAYBACK_ERROR_MESSAGE);
  assert.equal(SAMPLE_PLAYBACK_ERROR_MESSAGE.includes('%'), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(SAMPLE_PLAYBACK_ERROR_MESSAGE), []);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(SAMPLE_PLAYBACK_ERROR_MESSAGE), []);

  // 4. invalidate() on beginAttempt / logout / unmount clears listeners & timers and ignores subsequent AbortError
  const tokenD = controller.startPlayback({
    itemKey: 'ex-d',
    audio: sharedAudio,
    src: '/audio/curated-vi/d.wav',
  });
  sharedAudio.onloadedmetadata = () => {};
  playQueue[3]!.resolve();
  await Promise.resolve();
  sharedAudio.onended?.call(sharedAudio, undefined);
  const cooldownTimerFromD = timers.at(-1);
  assert.ok(cooldownTimerFromD);
  assert.equal(controller.snapshot().speakerTailCooldown, true);

  // Start E, then immediately invalidate({ releaseElement: true }) as on unmount/logout
  const tokenE = controller.startPlayback({
    itemKey: 'ex-e',
    audio: sharedAudio,
    src: '/audio/curated-vi/e.wav',
  });
  assert.equal(cooldownTimerFromD.cancelled, true);
  assert.ok(tokenE > tokenD);
  sharedAudio.onloadedmetadata = () => {};

  const invalidatedGen = controller.invalidate({ releaseElement: true });
  assert.ok(invalidatedGen > tokenE);
  assert.equal(controller.isCurrent(tokenE), false);
  assert.equal(sharedAudio.onended, null);
  assert.equal(sharedAudio.onerror, null);
  assert.equal(sharedAudio.onloadedmetadata, null);
  assert.equal(removedSrcCount, 1);
  assert.equal(controller.snapshot().isPlaying, false);
  assert.equal(controller.snapshot().playingItemKey, null);
  assert.equal(controller.snapshot().speakerTailCooldown, false);

  // E's in-flight play() rejects with AbortError after invalidate -> no new error emitted
  playQueue[4]!.reject(abortError);
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(emittedErrors.length, 1);

  // Static verification that page.tsx (+ _home/*), library/page.tsx, and speech-games/hub.tsx wire the guard & listener cleanup
  const testDir = path.dirname(fileURLToPath(import.meta.url));
  const appDir = path.resolve(testDir, '../app');
  const homeDir = path.join(appDir, '_home');
  const homeSrc = [
    path.join(appDir, 'page.tsx'),
    ...(fs.existsSync(homeDir)
      ? fs.readdirSync(homeDir).filter(n => /\.(ts|tsx)$/.test(n)).map(n => path.join(homeDir, n))
      : []),
  ]
    .map(f => fs.readFileSync(f, 'utf8'))
    .join('\n');
  const librarySrc = fs.readFileSync(path.join(appDir, 'library/page.tsx'), 'utf8');
  const hubSrc = fs.readFileSync(path.join(appDir, 'components/speech-games/hub.tsx'), 'utf8');

  assert.equal(homeSrc.includes('createSamplePlaybackController'), true);
  assert.equal(
    homeSrc.includes('snap?.speakerTailCooldown'),
    true,
    'RS-F2: page.tsx must clear speakerTailCooldown and speakerTailTimer when switching exercises during the 250ms speaker tail window',
  );
  assert.equal(librarySrc.includes('createSamplePlaybackController'), true);
  assert.equal(hubSrc.includes('audio.onloadedmetadata = null'), true);
  assert.equal(hubSrc.includes('if (audioRef.current === audio)'), true);
  assert.equal(
    hubSrc.includes('isAutoplayGestureBlockedError'),
    true,
    'RS-F5: SpeechGamesHub must only scheduleFallback on NotAllowedError and dispatch PROMPT_AUDIO_ERROR on genuine media failures',
  );
});

test('RV08: variable font weights, /about showcase, segmented landing showcase, resolveMediaHref & AdminConsole ?tab=ops', () => {
  const testDir = path.dirname(fileURLToPath(import.meta.url));
  const appDir = path.resolve(testDir, '../app');
  const publicDir = path.resolve(testDir, '../public');

  // 1. Variable font weight ranges & CSS typography/dark-mode hygiene
  const layoutSrc = fs.readFileSync(path.join(appDir, 'layout.tsx'), 'utf8');
  const styleCss = walkFiles(appDir)
    .filter(f => f.endsWith('.css'))
    .map(f => fs.readFileSync(f, 'utf8'))
    .join('\n');
  assert.equal(
    layoutSrc.includes("weight: '200 900'"),
    true,
    'literata.ttf variable font must declare full weight range 200..900',
  );
  assert.equal(
    layoutSrc.includes("weight: '200 1000'"),
    true,
    'nunito.ttf variable font must declare full weight range 200..1000 so normal text is 400 (not 200) and bold is crisp (not faux-synthesized)',
  );
  assert.equal(styleCss.includes('font-synthesis: none'), true, 'style.css must disable faux font synthesis');
  assert.equal(styleCss.includes('color-scheme: dark'), true, 'adult-dark theme must set color-scheme: dark');

  // 2. Shared resolveMediaHref security & canonical path resolution
  assert.equal(resolveMediaHref('http://localhost:4000/v1', null), '');
  assert.equal(resolveMediaHref('http://localhost:4000/v1', 'javascript:alert(1)'), '');
  assert.equal(resolveMediaHref('http://localhost:4000/v1', 'data:text/html,boom'), '');
  assert.equal(resolveMediaHref('http://localhost:4000/v1', '/illustrations/../secret.svg'), '');
  assert.equal(resolveMediaHref('http://localhost:4000/v1', '\\illustrations\\items\\con-meo.svg'), '');
  assert.equal(
    resolveMediaHref('http://localhost:4000/v1', '/illustrations/items/con-meo.svg'),
    '/illustrations/items/con-meo.svg',
  );
  assert.equal(
    resolveMediaHref('http://localhost:4000/v1', '/audio/curated-vi/meo.wav'),
    '/audio/curated-vi/meo.wav',
  );
  assert.equal(
    resolveMediaHref('http://localhost:4000/v1', '/v1/attempts/att-1/audio'),
    'http://localhost:4000/v1/attempts/att-1/audio',
  );

  // 3. Flagship /about showcase & 6 Vietnamese tone items
  assert.equal(VIETNAMESE_TONE_SHOWCASE_ITEMS.length, 6);
  for (const tone of VIETNAMESE_TONE_SHOWCASE_ITEMS) {
    assert.equal(
      fs.existsSync(path.join(publicDir, tone.imagePath.replace(/^\//, ''))),
      true,
      `Missing tone SVG asset: ${tone.imagePath}`,
    );
    assert.equal(
      fs.existsSync(path.join(publicDir, tone.audioPath.replace(/^\//, ''))),
      true,
      `Missing tone WAV asset: ${tone.audioPath}`,
    );
  }

  const aboutHtml = renderToStaticMarkup(React.createElement(AboutProductShowcase));
  assert.equal(aboutHtml.includes('data-testid="about.root"'), true);
  assert.equal(aboutHtml.includes('data-testid="about.role-tab.child"'), true);
  assert.equal(aboutHtml.includes('data-testid="about.role-tab.guardian"'), true);
  assert.equal(aboutHtml.includes('data-testid="about.role-tab.editor"'), true);
  assert.equal(aboutHtml.includes('data-testid="about.role-tab.admin"'), true);
  assert.equal(aboutHtml.includes('data-testid="about.tone-play.ngang"'), true);
  assert.equal(aboutHtml.includes('data-testid="about.tone-play.nang"'), true);
  assert.equal(aboutHtml.includes('data-testid="about.evidence-fence"'), true);
  assert.equal(aboutHtml.includes('calibrated=false'), true);
  assert.equal(aboutHtml.includes('CC0-1.0'), true);
  const aboutText = stripHtmlTags(aboutHtml);
  assert.equal(aboutText.includes('%'), false, '/about must not display % symbols');
  assert.deepEqual(scanTextForForbiddenUiTerms(aboutText), []);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(aboutText), []);

  // 3b. AppHeader compactChildHeader & AppFooter hideAdultLinks (RP-UX P1-01 / RS-UX-01)
  const compactChildHeaderHtml = renderToStaticMarkup(
    React.createElement(AppHeader, {
      surface: 'home',
      userRole: 'PARENT',
      currentPathname: '/',
      compactChildHeader: true,
    }),
  );
  assert.equal(compactChildHeaderHtml.includes('data-testid="app.header.nav-home"'), true);
  assert.equal(compactChildHeaderHtml.includes('data-testid="app.header.nav-about"'), false);
  assert.equal(compactChildHeaderHtml.includes('data-testid="app.header.workspace-switch"'), false);

  const lockedFooterHtml = renderToStaticMarkup(
    React.createElement(AppFooter, {
      variant: 'home',
      hideAdultLinks: true,
    }),
  );
  assert.equal(lockedFooterHtml.includes('/workspace'), false);
  assert.equal(lockedFooterHtml.includes('/about'), false);

  // 4. Segmented Landing Showcase across all 4 tabs + PICTURE_NAMING answer hiding
  const sampleExercises = [
    {
      id: 'ex-repeat-hoa',
      slug: 'bong-hoa',
      title: 'Bông hoa',
      targetText: 'bông hoa',
      promptText: 'Bé lắng nghe và nói theo từ bông hoa.',
      topic: 'nature',
      contentUnit: 'WORD' as const,
      interactionMode: 'LISTEN_REPEAT' as const,
      ageBands: ['AGE_4_6' as const],
      promptImage: '/illustrations/items/bong-hoa.svg',
      modelAudio: '/audio/curated-vi/hoa.wav',
      acceptedAnswers: ['bông hoa'],
      version: 1,
      maxAttempts: 3,
    },
    {
      id: 'ex-pic-secret',
      slug: 'con-meo-bi-mat',
      title: 'Con mèo bí mật',
      targetText: 'con mèo mướp',
      promptText: 'Đây là con vật gì?',
      topic: 'animals',
      contentUnit: 'WORD' as const,
      interactionMode: 'PICTURE_NAMING' as const,
      ageBands: ['AGE_4_6' as const],
      promptImage: '/illustrations/items/con-meo.svg',
      modelAudio: '/audio/curated-vi/meo.wav',
      acceptedAnswers: ['con mèo mướp'],
      version: 1,
      maxAttempts: 3,
    },
  ];

  for (const tab of ['catalog', 'tones', 'roles', 'architecture'] as const) {
    const showcaseHtml = renderToStaticMarkup(
      React.createElement(LandingSegmentedShowcase, {
        exercises: sampleExercises,
        initialTab: tab,
      }),
    );
    assert.equal(showcaseHtml.includes('data-testid="landing.showcase"'), true);
    const showcaseText = stripHtmlTags(showcaseHtml);
    assert.equal(showcaseText.includes('%'), false, `Landing tab ${tab} must not display %`);
    assert.deepEqual(scanTextForForbiddenUiTerms(showcaseText), []);
    if (tab === 'catalog') {
      assert.equal(
        showcaseText.toLowerCase().includes('con mèo mướp'),
        false,
        'Landing catalog preview must hide PICTURE_NAMING targetText',
      );
    }
  }

  // 5. AdminConsole ?tab=ops renders both ops-metrics (even when null) and audit-events
  const adminOpsHtml = renderToStaticMarkup(
    React.createElement(AdminConsole, {
      userRole: 'ADMIN',
      busy: false,
      activeSection: 'ops',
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
      onUpdateUser: () => {},
    }),
  );
  assert.equal(
    adminOpsHtml.includes('data-testid="admin.ops-metrics.section"'),
    true,
    'AdminConsole ?tab=ops must render admin.ops-metrics.section even while opsMetrics is null',
  );
  assert.equal(
    adminOpsHtml.includes('data-testid="admin.audit-events.section"'),
    true,
    'AdminConsole ?tab=ops ("Vận hành & Audit") must also render admin.audit-events.section',
  );
});

test('V13: adultGateVerified ParentGate lock, resolveMediaHref origin guard, CHOICE_SPEAK acceptedAnswers, and /about 7+1 & 24h sync', () => {
  // 1. DEV-01 & WEB-STD-02: adultGateVerified session state transitions
  clearAppSession();
  assert.equal(getAppSession().adultGateVerified ?? false, false);
  setAppSession('tok-v13', { userId: '10000000-0000-4000-8000-000000000001', role: 'PARENT' });
  assert.equal(getAppSession().adultGateVerified, true);
  setAdultGateVerified(false);
  assert.equal(getAppSession().adultGateVerified, false);
  // Updating profile fields on the same token preserves adultGateVerified = false
  setAppSession('tok-v13', {
    userId: '10000000-0000-4000-8000-000000000001',
    role: 'PARENT',
    maskedEmail: 'p***@example.test',
  });
  assert.equal(getAppSession().adultGateVerified, false);
  setAdultGateVerified(true);
  assert.equal(getAppSession().adultGateVerified, true);
  clearAppSession();
  assert.equal(getAppSession().adultGateVerified ?? false, false);

  // 2. WEB-STD-06: resolveMediaHref rejects protocol-relative '//' and foreign origins
  assert.equal(resolveMediaHref('http://localhost:4000/v1', '//evil.example.com/audio.wav'), '');
  assert.equal(resolveMediaHref('http://localhost:4000/v1', 'https://evil.example.com/audio.wav'), '');
  assert.equal(
    resolveMediaHref('http://localhost:4000/v1', 'http://localhost:4000/v1/attempts/att-1/audio'),
    'http://localhost:4000/v1/attempts/att-1/audio',
  );

  // 3. WEB-STD-09: buildWebChoiceSpeakOptions never mixes unrelated distractors outside acceptedAnswers
  const singleAccepted = buildWebChoiceSpeakOptions({
    id: '00000000-0000-4000-8800-000000000099',
    targetText: 'con cá',
    acceptedAnswers: ['con cá'],
  });
  assert.deepEqual(singleAccepted, ['con cá']);

  // 4. SPEC-03, SPEC-04, SPEC-15: /about role count '7 + 1' with CO_GUARDIAN, '24 giờ' invitation TTL, and G5-01/G5-03 fence
  const aboutHtml = renderToStaticMarkup(React.createElement(AboutProductShowcase));
  assert.equal(aboutHtml.includes('7 + 1'), true, '/about must display 7 + 1 role count');
  assert.equal(aboutHtml.includes('CO_GUARDIAN'), true, '/about must list CO_GUARDIAN role');
  assert.equal(aboutHtml.includes('24 giờ'), true, '/about must display 24 giờ specialist invitation TTL');
  assert.equal(aboutHtml.includes('72 giờ'), false, '/about must not display outdated 72 giờ TTL');
  assert.equal(aboutHtml.includes('G5-01'), true, 'about.evidence-fence must cite G5-01');
  assert.equal(aboutHtml.includes('G5-03'), true, 'about.evidence-fence must cite G5-03');
});

test('V14 SpeakUp Pop: PopIcon SVG set, RecordButton orb, Admin Vietnamese localization, Sticker tilt, accessible Sheet, and modular CSS hygiene', () => {
  const emojiRegex = /[\p{Extended_Pictographic}\u{1F300}-\u{1FAFF}]/u;

  // 1. PopIcon renders valid <svg> with aria-hidden="true" when decorative and zero emoji characters
  assert.equal(POP_ICON_NAMES.length >= 24, true, 'POP_ICON_NAMES must expose at least 24 icons');
  for (const iconName of POP_ICON_NAMES) {
    const svgHtml = renderToStaticMarkup(React.createElement(PopIcon, { name: iconName, size: 22 }));
    assert.equal(svgHtml.includes('<svg'), true, `PopIcon(${iconName}) must render <svg>`);
    assert.equal(
      svgHtml.includes('aria-hidden="true"'),
      true,
      `Decorative PopIcon(${iconName}) must have aria-hidden="true"`,
    );
    assert.equal(emojiRegex.test(svgHtml), false, `PopIcon(${iconName}) must not contain emoji`);
  }
  const labeledIconHtml = renderToStaticMarkup(
    React.createElement(PopIcon, { name: 'mic', label: 'Micro thu âm' }),
  );
  assert.equal(labeledIconHtml.includes('role="img"'), true);
  assert.equal(labeledIconHtml.includes('aria-label="Micro thu âm"'), true);

  // 2. RecordButton (data-testid="child.practice.record-btn") renders .record-orb with SVG icon, zero timers/digits, and accessible label
  const sampleExerciseV14 = {
    id: 'ex-v14-1',
    title: 'Con cá',
    targetText: 'con cá',
    acceptedAnswers: ['con cá'],
    contentUnit: 'WORD' as const,
    interactionMode: 'PICTURE_NAMING' as const,
    version: 1,
    maxAttempts: 3,
    modelAudio: '/audio/curated-vi/ca.wav',
    promptImage: '/illustrations/items/con-ca.svg',
  };
  const childPracticeHtml = renderToStaticMarkup(
    React.createElement(ChildPracticeView, {
      childId: '20000000-0000-4000-8000-000000000001',
      childAgeBand: '4-6',
      exercises: [sampleExerciseV14],
      exerciseId: 'ex-v14-1',
      exercise: sampleExerciseV14,
      stage: 'PROMPT',
      seconds: 2,
      busy: false,
      consentActive: true,
      consentBusy: false,
      playingModelAudio: false,
      hasActiveSession: true,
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
  assert.equal(childPracticeHtml.includes('data-testid="child.practice.record-btn"'), true);
  assert.equal(childPracticeHtml.includes('record-orb'), true, 'RecordButton must have .record-orb class');
  assert.equal(
    childPracticeHtml.includes('aria-label="Ghi âm giọng của bé"'),
    true,
    'RecordButton must preserve accessible aria-label',
  );
  const recordBtnMatch = childPracticeHtml.match(
    /<button[^>]*data-testid="child\.practice\.record-btn"[^>]*>([\s\S]*?)<\/button>/,
  );
  assert.equal(Boolean(recordBtnMatch), true, 'Must extract RecordButton markup');
  const recordBtnInner = recordBtnMatch?.[1] ?? '';
  assert.equal(recordBtnInner.includes('<svg'), true, 'RecordButton must render SVG icon inside orb');
  const recordBtnText = stripHtmlTags(recordBtnInner);
  assert.equal(/\d/.test(recordBtnText), false, 'RecordButton must not display countdown timers or digits');

  // 3. AdminConsole renders Vietnamese labels via formatInteractionModeVi / formatApprovalTierVi / formatContentStatusVi
  assert.equal(formatInteractionModeVi('PICTURE_NAMING'), 'Nhìn hình gọi tên');
  assert.equal(formatInteractionModeVi('LISTEN_REPEAT'), 'Nghe và nhắc lại');
  assert.equal(formatInteractionModeVi('CHOICE_SPEAK'), 'Chọn rồi nói');
  assert.equal(formatApprovalTierVi('AUTO_CHECKED'), 'Đã kiểm kỹ thuật');
  assert.equal(formatApprovalTierVi('HUMAN_APPROVED'), 'Đã duyệt thủ công');
  assert.equal(formatContentStatusVi('APPROVED'), 'Đã duyệt');
  assert.equal(Object.keys(INTERACTION_MODE_LABELS).length, 3);
  assert.equal(Object.keys(APPROVAL_TIER_LABELS).length >= 2, true);
  assert.equal(Object.keys(CONTENT_STATUS_LABELS).length >= 4, true);

  const adminContentHtml = renderToStaticMarkup(
    React.createElement(AdminConsole, {
      userRole: 'ADMIN',
      busy: false,
      activeSection: 'content',
      contentQueue: [
        {
          id: 'item-v14-1',
          slug: 'qua-cam',
          title: 'Quả cam',
          targetText: 'quả cam',
          topic: 'trái cây',
          interactionMode: 'PICTURE_NAMING',
          status: 'VALIDATED',
          approvalTier: 'VALIDATED',
          promptImage: '/illustrations/items/qua-cam.svg',
          modelAudio: '/audio/curated-vi/cam.wav',
          reviewedById: null,
        },
        {
          id: 'item-v14-2',
          slug: 'qua-tao',
          title: 'Quả táo',
          targetText: 'quả táo',
          topic: 'trái cây',
          interactionMode: 'LISTEN_REPEAT',
          status: 'APPROVED',
          approvalTier: 'MANUAL',
          promptImage: '/illustrations/items/qua-tao.svg',
          modelAudio: '/audio/curated-vi/tao.wav',
          reviewedById: null,
        },
      ],
      contentTotalCount: 2,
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
      onUpdateUser: () => {},
    }),
  );
  assert.equal(adminContentHtml.includes('Nhìn hình gọi tên'), true);
  assert.equal(adminContentHtml.includes('Nghe và nhắc lại'), true);
  assert.equal(adminContentHtml.includes('Đã kiểm kỹ thuật'), true);
  assert.equal(adminContentHtml.includes('Đã duyệt thủ công'), true);
  const adminVisibleWithoutTechCode = stripHtmlTags(
    adminContentHtml
      .replace(/<code[^>]*data-tech-code="true"[^>]*>[\s\S]*?<\/code>/gi, ' ')
      .replace(/<option[^>]*>[\s\S]*?<\/option>/gi, ' '),
  );
  for (const rawEnum of ['PICTURE_NAMING', 'LISTEN_REPEAT', 'CHOICE_SPEAK', 'AUTO_CHECKED', 'HUMAN_APPROVED']) {
    assert.equal(
      adminVisibleWithoutTechCode.includes(rawEnum),
      false,
      `AdminConsole visible text must not leak raw enum ${rawEnum} outside <code data-tech-code="true">`,
    );
  }

  // 4. StickerAlbumSection and Sticker apply deterministic tilt (getStickerTiltDeg(id) in [-6, 6])
  for (const seed of ['animals', 'greetings', 'nature', 'badge-1', 'tone-sac']) {
    const deg = getStickerTiltDeg(seed);
    assert.equal(deg >= -6 && deg <= 6, true, `getStickerTiltDeg(${seed})=${deg} must be within [-6, 6]`);
    assert.equal(getStickerTiltDeg(seed), deg, 'getStickerTiltDeg must be deterministic');
  }
  const stickerHtml = renderToStaticMarkup(
    React.createElement(Sticker, { seedKey: 'tone-sac', tone: 'coral' }, 'Dấu sắc'),
  );
  assert.equal(stickerHtml.includes('--sticker-tilt:'), true);
  const albumHtml = renderToStaticMarkup(
    React.createElement(StickerAlbumSection, {
      unlockedIds: ['animals', 'greetings'],
      totalSessions: 6,
    }),
  );
  assert.equal(albumHtml.includes('--sticker-tilt:'), true);

  // 5. Sheet renders role="dialog", aria-modal="true", aria-labelledby, and close button
  const sheetHtml = renderToStaticMarkup(
    React.createElement(Sheet, {
      open: true,
      onClose: () => {},
      title: 'Chi tiết mục từ',
      testId: 'test.sheet',
      children: React.createElement('p', null, 'Nội dung chi tiết'),
    }),
  );
  assert.equal(sheetHtml.includes('role="dialog"'), true);
  assert.equal(sheetHtml.includes('aria-modal="true"'), true);
  assert.equal(sheetHtml.includes('aria-labelledby='), true);
  assert.equal(sheetHtml.includes('data-testid="test.sheet.close"'), true);

  // Also verify PopButton, PopCard, HandHighlight, OneShotConfetti render cleanly
  const primitivesHtml = renderToStaticMarkup(
    React.createElement(
      PopCard,
      { tone: 'sun' },
      React.createElement(HandHighlight, { tone: 'mint', children: 'nói' }),
      React.createElement(PopButton, { variant: 'primary', icon: 'sparkles' }, 'Bắt đầu'),
      React.createElement(OneShotConfetti, { active: true }),
    ),
  );
  assert.equal(primitivesHtml.includes('pop-card-sun'), true);
  assert.equal(primitivesHtml.includes('pop-hand-highlight'), true);
  assert.equal(primitivesHtml.includes('pop-btn-primary'), true);
  assert.equal(primitivesHtml.includes('pop-confetti-burst'), true);
});

test('VN-Law & Speech Compliance: OnboardingWizard and AboutProductShowcase surface 91/2025/QH15, 356/2025/NĐ-CP, 102/2016/QH13, and 7-8 child assent note without forbidden terms', () => {
  const wizard46Html = renderToStaticMarkup(
    React.createElement(OnboardingWizard, {
      childrenList: [
        {
          id: '00000000-0000-4000-8000-000000000046',
          nickname: 'Bé Mây',
          ageBand: '4-6',
          consentActive: false,
          dataEpoch: 0,
        },
      ],
      childId: '00000000-0000-4000-8000-000000000046',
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

  const wizard78Html = renderToStaticMarkup(
    React.createElement(OnboardingWizard, {
      childrenList: [
        {
          id: '00000000-0000-4000-8000-000000000078',
          nickname: 'Bé Minh',
          ageBand: '7-8',
          consentActive: false,
          dataEpoch: 0,
        },
      ],
      childId: '00000000-0000-4000-8000-000000000078',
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

  assert.equal(wizard46Html.includes('91/2025/QH15'), true);
  assert.equal(wizard46Html.includes('356/2025/NĐ-CP'), true);
  assert.equal(wizard46Html.includes('102/2016/QH13'), true);
  assert.equal(wizard46Html.includes('data-testid="onboarding.child-assent-note"'), false);
  assert.equal(wizard78Html.includes('data-testid="onboarding.child-assent-note"'), true);
  assert.equal(wizard78Html.includes('Con có muốn luyện nói cùng Chích không?'), true);

  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(stripHtmlTags(wizard46Html)), []);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(stripHtmlTags(wizard78Html)), []);
  assert.deepEqual(auditTextForOutdatedVnLegalCitations(stripHtmlTags(wizard46Html)), []);
  assert.deepEqual(auditTextForOutdatedVnLegalCitations(stripHtmlTags(wizard78Html)), []);

  const aboutHtml = renderToStaticMarkup(
    React.createElement(AboutProductShowcase, { apiUrl: 'http://localhost:4000/v1' }),
  );
  assert.equal(aboutHtml.includes('91/2025/QH15'), true);
  assert.equal(aboutHtml.includes('356/2025/NĐ-CP'), true);
  assert.equal(aboutHtml.includes('102/2016/QH13'), true);
  assert.equal(aboutHtml.includes('24/2018/QH14'), true);
  assert.equal(aboutHtml.includes('116/2025/QH15'), true);
  assert.equal(aboutHtml.includes('134/2025/QH15'), true);
  assert.deepEqual(scanTextForForbiddenUiTerms(stripHtmlTags(aboutHtml)), []);
  assert.deepEqual(auditTextForOutdatedVnLegalCitations(stripHtmlTags(aboutHtml)), []);

  const child78Html = renderToStaticMarkup(
    React.createElement(ChildPracticeView, {
      childId: '00000000-0000-4000-8000-000000000078',
      childAgeBand: '7-8',
      childAssentGrantedAt: null,
      exercises: [
        {
          id: '00000000-0000-4000-8000-000000000019',
          title: 'Nghe mẫu: ngôi sao',
          targetText: 'ngôi sao',
          acceptedAnswers: ['ngôi sao'],
          contentUnit: 'WORD',
          interactionMode: 'LISTEN_REPEAT',
          version: 1,
          maxAttempts: 5,
          modelAudio: '/audio/curated-vi/ngoi-sao.wav',
          promptImage: '/illustrations/items/ngoi-sao.svg',
        },
      ],
      exerciseId: '00000000-0000-4000-8000-000000000019',
      stage: 'IDLE',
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
  assert.equal(child78Html.includes('data-testid="child.assent-card"'), true);
  assert.equal(child78Html.includes('data-testid="child.assent-grant"'), true);
  assert.equal(child78Html.includes('data-testid="child.assent-decline"'), true);
  assert.equal(child78Html.includes('Con có muốn luyện nói cùng Chích không?'), true);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(stripHtmlTags(child78Html)), []);
});

test('V27 Instant Voice Grading & Parent Audio Replay: supervisingAdultMode renders immediate transcript, rule verdict, phonological tips, playable <audio controls>, hides PICTURE_NAMING answer mid-upload, and sanitizes noisy ASR tokens', () => {
  const listenEx = {
    id: '00000000-0000-4000-8800-000000000139',
    title: 'Nghe & nhắc lại: con dơi',
    targetText: 'con dơi',
    acceptedAnswers: ['con dơi', 'dơi'],
    contentUnit: 'PHRASE' as const,
    interactionMode: 'LISTEN_REPEAT' as const,
    version: 1,
    maxAttempts: 5,
    modelAudio: '/audio/curated-vi/con-doi.wav',
    promptImage: '/illustrations/items/con-doi.svg',
  };

  const matchedEval = evaluateTranscript({
    transcript: 'con dơi',
    acceptedAnswers: ['con dơi', 'dơi'],
    recognitionConfidence: 0.94,
  });

  const matchedAdultAttempt = AttemptResponse.parse({
    attemptId: '00000000-0000-4000-8000-000000000901',
    sessionId: '00000000-0000-4000-8000-000000000900',
    jobStatus: 'COMPLETED',
    errorCode: null,
    feedbackCode: 'TARGET_MATCHED',
    createdAt: '2026-11-25T15:30:00.000Z',
    completedAt: '2026-11-25T15:30:01.000Z',
    speech: {
      schemaVersion: 1,
      transcript: 'con dơi',
      recognitionConfidence: 0.94,
      confidenceKind: 'logprob_exp',
      quality: {
        durationSeconds: 1.85,
        rms: 0.082,
        clippingRatio: 0,
        speechDetected: true,
        code: 'OK',
      },
      provenance: {
        provider: 'local-faster-whisper',
        model: 'phowhisper-base-vi-short',
        revision: '0123456789abcdef0123456789abcdef01234567',
        engine: 'faster-whisper-ct2',
        preprocessingVersion: 'vi-vad-v2',
        language: 'vi',
        promptUsed: false,
      },
      asrOutcome: 'TRANSCRIBED',
      latencyMs: 468,
      rawSignals: {},
    },
    evaluation: matchedEval,
  });

  // 1. Default state (`defaultParentGradeOpen` omitted / false): result card is HIDDEN while child practices, only 1-click Parent button shows!
  const collapsedMatchedHtml = renderToStaticMarkup(
    React.createElement(ChildPracticeView, {
      childId: '00000000-0000-4000-8000-000000000046',
      childAgeBand: '4-6',
      exercises: [listenEx],
      exerciseId: listenEx.id,
      exercise: listenEx,
      stage: 'FEEDBACK',
      seconds: 2,
      busy: false,
      consentActive: true,
      consentBusy: false,
      playingModelAudio: false,
      hasActiveSession: true,
      canRecover: false,
      sessionNotice: '',
      attempt: matchedAdultAttempt,
      progress: null,
      supervisingAdultMode: true,
      localRecordedAudioUrl: 'blob:http://localhost:3000/test-clip-1',
      onSelectExercise: () => {},
      onPlayModelPrompt: () => {},
      onToggleRecord: () => {},
      onRecover: () => {},
      onCloseSession: () => {},
    }),
  );
  assert.equal(collapsedMatchedHtml.includes('data-testid="child.practice.toggle-ai-grade"'), true);
  assert.equal(
    collapsedMatchedHtml.includes('Phụ huynh bấm xem AI chấm mấy điểm &amp; Nghe lại'),
    true,
  );
  assert.equal(
    collapsedMatchedHtml.includes('data-testid="child.practice.instant-grading-card"'),
    false,
  );
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(stripHtmlTags(collapsedMatchedHtml)), []);

  // 2. When parent clicks (`defaultParentGradeOpen: true`): AI score (10/10 điểm · 5/5 Sao), transcript, and parent replay appear immediately!
  const matchedHtml = renderToStaticMarkup(
    React.createElement(ChildPracticeView, {
      childId: '00000000-0000-4000-8000-000000000046',
      childAgeBand: '4-6',
      exercises: [listenEx],
      exerciseId: listenEx.id,
      exercise: listenEx,
      stage: 'FEEDBACK',
      seconds: 2,
      busy: false,
      consentActive: true,
      consentBusy: false,
      playingModelAudio: false,
      hasActiveSession: true,
      canRecover: false,
      sessionNotice: '',
      attempt: matchedAdultAttempt,
      progress: null,
      supervisingAdultMode: true,
      defaultParentGradeOpen: true,
      localRecordedAudioUrl: 'blob:http://localhost:3000/test-clip-1',
      recentRecordings: [
        {
          id: matchedAdultAttempt.attemptId,
          exerciseTitle: listenEx.title,
          targetText: listenEx.targetText,
          audioUrl: 'blob:http://localhost:3000/test-clip-1',
          recordedAt: '2026-11-25T15:30:00.000Z',
          transcript: 'con dơi',
          decisionLabel: 'Đạt mục tiêu — Khớp mẫu',
          matched: true,
        },
      ],
      onSelectExercise: () => {},
      onPlayModelPrompt: () => {},
      onToggleRecord: () => {},
      onRecover: () => {},
      onCloseSession: () => {},
    }),
  );

  assert.equal(matchedHtml.includes('data-testid="child.practice.instant-grading-card"'), true);
  assert.equal(matchedHtml.includes('data-testid="child.practice.ai-score-banner"'), true);
  assert.equal(matchedHtml.includes('10/10 điểm · 5/5 Sao'), true);
  assert.equal(matchedHtml.includes('Đạt mục tiêu — Phát âm khớp mẫu!'), true);
  assert.equal(matchedHtml.includes('“con dơi”'), true);
  assert.equal(matchedHtml.includes('data-testid="child.practice.parent-replay-audio"'), true);
  assert.equal(matchedHtml.includes('blob:http://localhost:3000/test-clip-1'), true);
  assert.equal(matchedHtml.includes('data-testid="child.practice.evidence-gate"'), false);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(stripHtmlTags(matchedHtml)), []);
  assert.deepEqual(scanTextForForbiddenUiTerms(stripHtmlTags(matchedHtml)), []);

  // Verify encouraging score tiers across tone-near, phonetic-near, effort, and quiet-mic cases
  assert.equal(
    computeChildShowableAiScore(listenEx, {
      ...matchedAdultAttempt,
      feedbackCode: 'NEEDS_REVIEW',
      evaluation: { ...matchedAdultAttempt.evaluation!, feedbackCode: 'NEEDS_REVIEW' },
      speech: { ...matchedAdultAttempt.speech!, transcript: 'con dời' },
    }).pointsOutOf10,
    9,
  );
  assert.equal(
    computeChildShowableAiScore(listenEx, {
      ...matchedAdultAttempt,
      jobStatus: 'REJECTED',
      feedbackCode: 'RECORD_AGAIN',
      speech: { ...matchedAdultAttempt.speech!, transcript: null },
    }).pointsOutOf10,
    5,
  );

  // Mismatch attempt with noisy ASR containing a forbidden word ("sai") -> sanitized & renders instant phonological hint + 2-clip parent replay drawer
  const mismatchEval = evaluateTranscript({
    transcript: 'con vơi sai 90%',
    acceptedAnswers: ['con dơi', 'dơi'],
    recognitionConfidence: 0.62,
  });
  const mismatchNoisyAttempt = AttemptResponse.parse({
    ...matchedAdultAttempt,
    attemptId: '00000000-0000-4000-8000-000000000902',
    feedbackCode: 'NEEDS_REVIEW',
    speech: {
      ...matchedAdultAttempt.speech!,
      transcript: 'con vơi sai 90%',
    },
    evaluation: {
      ...mismatchEval,
      feedbackCode: 'NEEDS_REVIEW',
    },
  });

  const mismatchHtml = renderToStaticMarkup(
    React.createElement(ChildPracticeView, {
      childId: '00000000-0000-4000-8000-000000000046',
      childAgeBand: '4-6',
      exercises: [listenEx],
      exerciseId: listenEx.id,
      exercise: listenEx,
      stage: 'FEEDBACK',
      seconds: 2,
      busy: false,
      consentActive: true,
      consentBusy: false,
      playingModelAudio: false,
      hasActiveSession: true,
      canRecover: false,
      sessionNotice: '',
      attempt: mismatchNoisyAttempt,
      progress: null,
      supervisingAdultMode: true,
      defaultParentGradeOpen: true,
      localRecordedAudioUrl: 'blob:http://localhost:3000/test-clip-2',
      recentRecordings: [
        {
          id: mismatchNoisyAttempt.attemptId,
          exerciseTitle: listenEx.title,
          targetText: listenEx.targetText,
          audioUrl: 'blob:http://localhost:3000/test-clip-2',
          recordedAt: '2026-11-25T15:31:00.000Z',
          transcript: 'con vơi sai 90%',
          decisionLabel: 'Chưa khớp mục tiêu — Cần nghe lại',
          matched: false,
        },
        {
          id: matchedAdultAttempt.attemptId,
          exerciseTitle: listenEx.title,
          targetText: listenEx.targetText,
          audioUrl: 'blob:http://localhost:3000/test-clip-1',
          recordedAt: '2026-11-25T15:30:00.000Z',
          transcript: 'con dơi',
          decisionLabel: 'Đạt mục tiêu — Khớp mẫu',
          matched: true,
        },
      ],
      onSelectExercise: () => {},
      onPlayModelPrompt: () => {},
      onToggleRecord: () => {},
      onRecover: () => {},
      onCloseSession: () => {},
    }),
  );

  assert.equal(
    mismatchHtml.includes('Chưa khớp mục tiêu — Cùng nghe lại &amp; nói thử lần nữa'),
    true,
  );
  assert.equal(mismatchHtml.includes('data-testid="child.practice.instant-hint"'), true);
  assert.equal(mismatchHtml.includes('2 bản thu — Phụ huynh nghe lại'), true);
  assert.equal(stripHtmlTags(mismatchHtml).includes('%'), false);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(stripHtmlTags(mismatchHtml)), []);

  // PICTURE_NAMING during WAITING hides secret targetText until terminal
  const pictureEx = {
    ...listenEx,
    id: '00000000-0000-4000-8800-000000000176',
    title: 'Gọi tên tranh: con dơi',
    interactionMode: 'PICTURE_NAMING' as const,
  };
  const waitingPictureHtml = renderToStaticMarkup(
    React.createElement(ChildPracticeView, {
      childId: '00000000-0000-4000-8000-000000000046',
      childAgeBand: '4-6',
      exercises: [pictureEx],
      exerciseId: pictureEx.id,
      exercise: pictureEx,
      stage: 'WAITING',
      seconds: 2,
      busy: true,
      consentActive: true,
      consentBusy: false,
      playingModelAudio: false,
      hasActiveSession: true,
      canRecover: false,
      sessionNotice: '',
      attempt: null,
      progress: null,
      supervisingAdultMode: true,
      defaultParentGradeOpen: true,
      localRecordedAudioUrl: 'blob:http://localhost:3000/test-clip-pic',
      onSelectExercise: () => {},
      onPlayModelPrompt: () => {},
      onToggleRecord: () => {},
      onRecover: () => {},
      onCloseSession: () => {},
    }),
  );
  assert.equal(waitingPictureHtml.includes('Đang đối chiếu với hình…'), true);
  assert.equal(stripHtmlTags(waitingPictureHtml).includes('con dơi'), false);
});


