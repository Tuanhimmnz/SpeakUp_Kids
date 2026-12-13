import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BRAND_TOKENS,
  SEMANTIC_TOKENS,
  THEME_TOKENS,
  TYPOGRAPHY_TOKENS,
  SPACING_SCALE,
  RADIUS_TOKENS,
  MOTION_TOKENS,
  hslToRgb,
  relativeLuminance,
  computeContrastRatio,
  verifyAllThemeContrasts,
  createInitialRecordMachineState,
  recordMachine,
  computeRecordingRingScale,
  mapFeedbackToChildView,
  mapErrorCodeToVietnameseMessage,
  ERROR_CODE_VIETNAMESE_MESSAGES,
  scanTextForForbiddenUiTerms,
  scanChildSurfaceTextForForbiddenTerms,
  sanitizeObservedTranscriptForCompanion,
  computeEncouragingAiScore,
  buildDeterministicWeeklySummary,
  validateAiWeeklySummary,
  createParentGateChallenge,
  verifyParentGateAttempt,
  assessContentMediaMetadata,
  assessMicPreflightLevel,
} from '../src/ui-guardrails.js';
import * as mobileTokensModule from '../../../apps/mobile/src/theme/tokens.js';
const mobileTokens = (mobileTokensModule as unknown as { default?: typeof mobileTokensModule }).default?.tokens ?? mobileTokensModule.tokens;

test('Design tokens match ui-spec.md §1.1–§1.6 and mobile tokens stay in sync', () => {
  assert.equal(BRAND_TOKENS['brand-sky'], '205 85% 55%');
  assert.equal(BRAND_TOKENS['brand-coral'], '12 90% 66%');
  assert.equal(BRAND_TOKENS['brand-mint'], '160 55% 52%');
  assert.equal(BRAND_TOKENS['brand-sun'], '44 95% 60%');
  assert.equal(BRAND_TOKENS['brand-lavender'], '260 70% 75%');
  assert.equal(BRAND_TOKENS['brand-teal'], '178 60% 36%');
  assert.equal(BRAND_TOKENS['brand-teal-dark'], '174 60% 52%');
  assert.equal(BRAND_TOKENS['brand-violet'], '258 85% 72%');

  assert.deepEqual(SEMANTIC_TOKENS['state-done'], { light: '150 55% 36%', dark: '150 50% 55%' });
  assert.deepEqual(SEMANTIC_TOKENS['state-tech'], { light: '35 90% 42%', dark: '35 90% 60%' });
  assert.deepEqual(SPACING_SCALE, [0, 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80]);
  assert.deepEqual(RADIUS_TOKENS, { xs: 6, sm: 10, md: 14, lg: 20, xl: 28, pill: 999 });
  assert.equal(TYPOGRAPHY_TOKENS.child.display.fontSize, 40);
  assert.equal(TYPOGRAPHY_TOKENS.adult.body.fontSize, 15);
  assert.equal(MOTION_TOKENS['dur-celebrate'], 1200);
  assert.deepEqual(MOTION_TOKENS['spring-soft'], { damping: 18, stiffness: 180, mass: 1 });

  assert.equal(mobileTokens.brand['brand-coral'], BRAND_TOKENS['brand-coral']);
  assert.deepEqual(mobileTokens.spacing, SPACING_SCALE);
  assert.deepEqual(mobileTokens.radius, RADIUS_TOKENS);
  assert.equal(mobileTokens.hsl('205 85% 55%'), 'hsl(205, 85%, 55%)');
  assert.equal(mobileTokens.hsl('205 85% 55%', 0.5), 'hsla(205, 85%, 55%, 0.5)');
});

test('WCAG 2.2 AA contrast calculator verifies all 3 themes achieve >= 4.5:1 across text/text-muted and bg/surface/surface-raised', () => {
  const whiteRgb = hslToRgb(0, 0, 100);
  const blackRgb = hslToRgb(0, 0, 0);
  assert.equal(whiteRgb[0], 255);
  assert.equal(blackRgb[0], 0);
  assert.equal(relativeLuminance(whiteRgb), 1);
  assert.equal(relativeLuminance(blackRgb), 0);
  assert.equal(computeContrastRatio('0 0% 100%', '0 0% 0%'), 21);

  const report = verifyAllThemeContrasts();
  assert.equal(report.passed, true);
  assert.equal(report.results.length, 18); // 3 themes * 2 text tokens * 3 surface/bg tokens
  assert.ok(report.minimumRatio >= 4.5, `Expected minimum contrast >= 4.5, got ${report.minimumRatio}`);

  for (const item of report.results) {
    assert.ok(
      item.ratio >= 4.5,
      `Theme ${item.theme} ${item.foregroundToken} on ${item.backgroundToken} failed AA with ${item.ratio}:1`,
    );
    assert.equal(item.passesAA, true);
  }

  // Also check child bg gradient end stop (260 80% 95%)
  assert.ok(computeContrastRatio(THEME_TOKENS.child.text, '260 80% 95%') >= 4.5);
  assert.ok(computeContrastRatio(THEME_TOKENS.child['text-muted'], '260 80% 95%') >= 4.5);
});

test('recordMachine covers full lifecycle, RMS updates, 15s auto-stop, <400ms too-short, R-11 background cancel, and idempotent retry', () => {
  const initial = createInitialRecordMachineState();
  assert.equal(initial.status, 'idle');

  // 1. PRESS_START -> requesting (keeps provided idempotencyKey)
  const requesting = recordMachine(initial, {
    type: 'PRESS_START',
    idempotencyKey: 'idem-key-001',
    attemptId: 'attempt-001',
  });
  assert.equal(requesting.status, 'requesting');
  assert.equal(requesting.idempotencyKey, 'idem-key-001');
  assert.equal(requesting.attemptId, 'attempt-001');

  // 2. PERMISSION_DENIED -> permission-denied
  const denied = recordMachine(requesting, { type: 'PERMISSION_DENIED' });
  assert.equal(denied.status, 'permission-denied');
  assert.equal(denied.errorCode, 'MIC_PERMISSION_DENIED');

  // 3. PERMISSION_GRANTED -> recording
  const recording = recordMachine(requesting, { type: 'PERMISSION_GRANTED' });
  assert.equal(recording.status, 'recording');

  // 4. AUDIO_RMS_UPDATE in recording updates rmsLevel and elapsedMs
  const rmsUpdated = recordMachine(recording, {
    type: 'AUDIO_RMS_UPDATE',
    rmsLevel: 0.6,
    elapsedMs: 1200,
  });
  assert.equal(rmsUpdated.status, 'recording');
  assert.equal(rmsUpdated.rmsLevel, 0.6);
  assert.equal(rmsUpdated.elapsedMs, 1200);
  assert.equal(computeRecordingRingScale(rmsUpdated), 1.21);

  // Reduced motion disables ring scale expansion
  const reducedScale = computeRecordingRingScale({ ...rmsUpdated, reducedMotion: true });
  assert.equal(reducedScale, 1);

  // 5. PRESS_STOP < 400ms -> too-short -> DISMISS_TOO_SHORT -> idle
  const tooShort = recordMachine(recording, { type: 'PRESS_STOP', elapsedMs: 250 });
  assert.equal(tooShort.status, 'too-short');
  assert.equal(tooShort.elapsedMs, 250);
  const dismissed = recordMachine(tooShort, { type: 'DISMISS_TOO_SHORT' });
  assert.equal(dismissed.status, 'idle');

  // 6. AUDIO_RMS_UPDATE >= 15000ms auto-transitions to uploading
  const autoStopped = recordMachine(recording, {
    type: 'AUDIO_RMS_UPDATE',
    rmsLevel: 0.5,
    elapsedMs: 15000,
  });
  assert.equal(autoStopped.status, 'uploading');
  assert.equal(autoStopped.elapsedMs, 15000);
  assert.equal(autoStopped.idempotencyKey, 'idem-key-001');

  // 7. APP_BACKGROUNDED from requesting or recording safely cancels to idle (R-11)
  const bgFromRequesting = recordMachine(requesting, { type: 'APP_BACKGROUNDED' });
  assert.equal(bgFromRequesting.status, 'idle');
  assert.equal(bgFromRequesting.idempotencyKey, null);
  assert.equal(bgFromRequesting.attemptId, null);

  const bgFromRecording = recordMachine(rmsUpdated, { type: 'APP_BACKGROUNDED' });
  assert.equal(bgFromRecording.status, 'idle');
  assert.equal(bgFromRecording.idempotencyKey, null);
  assert.equal(bgFromRecording.attemptId, null);

  // 8. NormalPRESS_STOP >= 400ms -> uploading -> TECH_FAILURE -> RETRY preserves idempotencyKey and attemptId
  const stoppedValid = recordMachine(rmsUpdated, { type: 'PRESS_STOP', elapsedMs: 1800 });
  assert.equal(stoppedValid.status, 'uploading');
  assert.equal(stoppedValid.idempotencyKey, 'idem-key-001');

  const techFailedUpload = recordMachine(stoppedValid, {
    type: 'TECH_FAILURE',
    errorCode: 'NETWORK_ERROR',
  });
  assert.equal(techFailedUpload.status, 'tech-error');
  assert.equal(techFailedUpload.errorCode, 'NETWORK_ERROR');
  assert.equal(techFailedUpload.idempotencyKey, 'idem-key-001');
  assert.equal(techFailedUpload.attemptId, 'attempt-001');

  const retriedUpload = recordMachine(techFailedUpload, { type: 'RETRY' });
  assert.equal(retriedUpload.status, 'uploading');
  assert.equal(retriedUpload.idempotencyKey, 'idem-key-001');
  assert.equal(retriedUpload.attemptId, 'attempt-001');
  assert.equal(retriedUpload.errorCode, null);

  // 9. UPLOAD_SUCCEEDED -> queued -> JOB_PROCESSING -> processing -> JOB_COMPLETED -> feedback
  const queued = recordMachine(retriedUpload, { type: 'UPLOAD_SUCCEEDED' });
  assert.equal(queued.status, 'queued');
  assert.equal(queued.idempotencyKey, 'idem-key-001');

  const processing = recordMachine(queued, { type: 'JOB_PROCESSING' });
  assert.equal(processing.status, 'processing');

  // Tech failure during processing also preserves idempotencyKey on RETRY
  const failedProcessing = recordMachine(processing, {
    type: 'TECH_FAILURE',
    errorCode: 'TIMED_OUT',
  });
  assert.equal(failedProcessing.status, 'tech-error');
  assert.equal(failedProcessing.idempotencyKey, 'idem-key-001');

  const completed = recordMachine(processing, {
    type: 'JOB_COMPLETED',
    feedbackCode: 'TARGET_MATCHED',
  });
  assert.equal(completed.status, 'feedback');
  assert.equal(completed.feedbackCode, 'TARGET_MATCHED');

  // 10. NEXT_EXERCISE & RESET clear idempotencyKey and return to idle
  const nextEx = recordMachine(completed, { type: 'NEXT_EXERCISE' });
  assert.equal(nextEx.status, 'idle');
  assert.equal(nextEx.idempotencyKey, null);
  assert.equal(nextEx.attemptId, null);
  assert.equal(nextEx.feedbackCode, null);

  const resetState = recordMachine(techFailedUpload, { type: 'RESET' });
  assert.equal(resetState.status, 'idle');
  assert.equal(resetState.idempotencyKey, null);
});

test('mapFeedbackToChildView returns 100% deepEqual result for TARGET_MATCHED and NOT_MATCHED', () => {
  const matchedView = mapFeedbackToChildView('TARGET_MATCHED');
  const notMatchedView = mapFeedbackToChildView('NOT_MATCHED');

  assert.deepEqual(matchedView, notMatchedView);
  assert.equal(matchedView.text, 'Mình đã nghe được rồi!');
  assert.equal(matchedView.mascot, 'happy');
  assert.equal(matchedView.color, 'brand-mint');

  const reviewView = mapFeedbackToChildView('NEEDS_REVIEW');
  assert.equal(reviewView.text, 'Người lớn xem giúp nhé');
  assert.equal(reviewView.mascot, 'ask-adult');

  const retryAudioView = mapFeedbackToChildView('RETRY_CLEAN_AUDIO');
  assert.equal(retryAudioView.text, 'Mình nói to hơn chút nhé');
  assert.equal(retryAudioView.mascot, 'listening');

  // Ensure no child feedback message contains forbidden terms
  for (const code of ['TARGET_MATCHED', 'NOT_MATCHED', 'NEEDS_REVIEW', 'RETRY_CLEAN_AUDIO'] as const) {
    assert.deepEqual(scanTextForForbiddenUiTerms(mapFeedbackToChildView(code).text), []);
  }
});

test('mapErrorCodeToVietnameseMessage covers all account & technical error codes without forbidden terms', () => {
  const requiredCodes = [
    'RATE_LIMITED',
    'ACCOUNT_LOCKED',
    'REFRESH_REUSED',
    'TOTP_REQUIRED',
    'INVITATION_EXPIRED',
    'INVITATION_USED',
    'AUDIO_INTERRUPTED',
    'MIC_PERMISSION_DENIED',
    'NETWORK_ERROR',
  ];

  for (const code of requiredCodes) {
    const msg = mapErrorCodeToVietnameseMessage(code);
    assert.ok(msg.length > 10, `Expected non-empty message for ${code}`);
    assert.deepEqual(
      scanTextForForbiddenUiTerms(msg),
      [],
      `Error message for ${code} contains forbidden term: ${msg}`,
    );
  }

  for (const [code, msg] of Object.entries(ERROR_CODE_VIETNAMESE_MESSAGES)) {
    assert.deepEqual(
      scanTextForForbiddenUiTerms(msg),
      [],
      `Catalog error message for ${code} contains forbidden term: ${msg}`,
    );
  }
});

test('scanTextForForbiddenUiTerms catches all prohibited clinical, scoring, and shaming phrases', () => {
  const forbiddenSamples = [
    'Bé đạt điểm phát âm rất cao hôm nay',
    'Tỷ lệ % phát âm chuẩn của tuần này',
    'Độ chính xác 85% trong bài tập',
    'Hệ thống hỗ trợ chẩn đoán sớm',
    'Phác đồ điều trị tại nhà',
    'Trẻ có dấu hiệu rối loạn ngôn ngữ',
    'Con làm giỏi hơn bạn nhiều lắm',
    'Đừng buồn vì thua cuộc nhé',
    'Lượt này bé phát âm sai rồi',
    'Con nói sai từ này rồi',
    'Kết quả còn yếu kém cần cố gắng',
    'Trẻ có dấu hiệu bệnh về phát âm',
    'Trẻ có dấu hiệu b\u200bệnh',
    'Hệ thống chẩn\u00adđoán sớm',
    'Bé nói\u200b sai rồi',
    'Phát âm đúng 85.5%',
    'Phát âm đạt 85%',
    'Phần trăm phát âm đúng là 90',
    'Độ chính xác: 85%',
    '85% chính xác',
  ];

  for (const sample of forbiddenSamples) {
    const hits = scanTextForForbiddenUiTerms(sample);
    assert.ok(hits.length > 0, `Expected forbidden term detection for: "${sample}"`);
  }

  const safeSamples = [
    'Mình đã nghe được rồi!',
    'Người lớn xem giúp nhé',
    'Mình nói to hơn chút nhé',
    'Hôm nay mình luyện xong rồi!',
    'Số liệu là quan sát luyện tập, không phải đánh giá hay chấm điểm.',
  ];

  for (const sample of safeSamples) {
    assert.deepEqual(scanTextForForbiddenUiTerms(sample), []);
  }
});

test('buildDeterministicWeeklySummary (B1) and validateAiWeeklySummary (AI-06) enforce denominators and block hallucinated numbers', () => {
  const emptySummary = buildDeterministicWeeklySummary({
    scheduledSessions: 5,
    completedSessions: 0,
    eligibleObservations: 0,
    matchedObservations: 0,
    windowDays: 7,
    timezone: 'Asia/Ho_Chi_Minh',
    ruleVersion: 'progress-effective-v1',
  });
  assert.equal(emptySummary, 'Chưa đủ dữ liệu trong kỳ báo cáo này.');

  const validSummary = buildDeterministicWeeklySummary({
    scheduledSessions: 5,
    completedSessions: 4,
    eligibleObservations: 12,
    matchedObservations: 9,
    windowDays: 7,
    timezone: 'Asia/Ho_Chi_Minh',
    ruleVersion: 'progress-effective-v1',
  });

  assert.ok(validSummary.includes('4/5'));
  assert.ok(validSummary.includes('9/12'));
  assert.ok(validSummary.includes('7 ngày'));
  assert.ok(validSummary.includes('Asia/Ho_Chi_Minh'));
  assert.ok(validSummary.includes('progress-effective-v1'));
  assert.deepEqual(scanTextForForbiddenUiTerms(validSummary), []);

  const validationPass = validateAiWeeklySummary(validSummary, [7, 4, 5, 9, 12]);
  assert.equal(validationPass.valid, true);
  assert.deepEqual(validationPass.reasons, []);

  // Rejects LLM hallucinated number (e.g. 95 not in inputNumbers)
  const hallucinated = validateAiWeeklySummary(
    'Trong 7 ngày qua, bé hoàn thành 4/5 phiên và đạt 95 lượt tốt.',
    [7, 4, 5, 9, 12],
  );
  assert.equal(hallucinated.valid, false);
  assert.ok(hallucinated.reasons.some(r => r.includes('UNVERIFIED_NUMBER:95')));

  // Rejects forbidden terms even if numbers match
  const forbiddenAi = validateAiWeeklySummary(
    'Trong 7 ngày qua, bé hoàn thành 4/5 phiên, chính xác 80%.',
    [7, 4, 5, 80],
  );
  assert.equal(forbiddenAi.valid, false);
  assert.ok(forbiddenAi.reasons.some(r => r.startsWith('FORBIDDEN_TERM:')));
});

test('ParentGate challenge generator creates 2-digit addition in words and locks for 30s after 3 wrong attempts', () => {
  const challenge = createParentGateChallenge(42);
  assert.ok(challenge.left >= 10 && challenge.left <= 99);
  assert.ok(challenge.right >= 10 && challenge.right <= 99);
  assert.equal(challenge.answer, challenge.left + challenge.right);
  assert.ok(challenge.wordPrompt.includes('cộng'));
  assert.equal(challenge.holdDurationMs, 3000);
  assert.equal(challenge.maxFailedAttempts, 3);
  assert.equal(challenge.lockoutDurationMs, 30000);

  const now = 1_700_000_000_000;
  const wrong1 = verifyParentGateAttempt(challenge, challenge.answer + 1, now);
  assert.equal(wrong1.passed, false);
  assert.equal(wrong1.isLocked, false);
  assert.equal(wrong1.failedAttempts, 1);

  const wrong2 = verifyParentGateAttempt(wrong1, challenge.answer + 2, now + 1000);
  assert.equal(wrong2.passed, false);
  assert.equal(wrong2.isLocked, false);
  assert.equal(wrong2.failedAttempts, 2);

  const wrong3 = verifyParentGateAttempt(wrong2, challenge.answer + 3, now + 2000);
  assert.equal(wrong3.passed, false);
  assert.equal(wrong3.isLocked, true);
  assert.equal(wrong3.failedAttempts, 3);
  assert.equal(wrong3.lockedUntilMs, now + 2000 + 30000);

  // Even a correct answer while locked is rejected
  const duringLock = verifyParentGateAttempt(wrong3, challenge.answer, now + 10000);
  assert.equal(duringLock.passed, false);
  assert.equal(duringLock.isLocked, true);

  // After 30s lockout expires, correct answer succeeds
  const afterLock = verifyParentGateAttempt(wrong3, challenge.answer, now + 32001);
  assert.equal(afterLock.passed, true);
  assert.equal(afterLock.isLocked, false);
  assert.equal(afterLock.failedAttempts, 0);
});

test('assessContentMediaMetadata enforces provenance by default even when mediaSource/mediaLicense are omitted', () => {
  const omittedProvenance = assessContentMediaMetadata({
    interactionMode: 'PICTURE_NAMING',
    targetText: 'con mèo',
    promptImage: '/cat.svg',
  });
  assert.equal(omittedProvenance.canApprove, false);
  assert.equal(omittedProvenance.reasonCode, 'MISSING_MEDIA_LICENSE');

  const validApproved = assessContentMediaMetadata({
    interactionMode: 'PICTURE_NAMING',
    targetText: 'con mèo',
    promptImage: '/cat.svg',
    mediaSource: 'INTERNAL_SVG_FIXTURE',
    mediaLicense: 'PROJECT-OWNED-1.0',
  });
  assert.equal(validApproved.canApprove, true);
  assert.equal(validApproved.reasonCode, null);

  // Rejects dot-segment path traversal / bypass attempts (/./model-cat.wav, /./cat.svg, /illustrations/./topics/*)
  assert.equal(
    assessContentMediaMetadata({
      interactionMode: 'LISTEN_REPEAT',
      targetText: 'con mèo',
      modelAudio: '/./model-cat.wav',
      mediaSource: 'HUMAN_RECORDED',
      mediaLicense: 'PROJECT-OWNED-1.0',
    }).reasonCode,
    'SYNTHETIC_AUDIO_PLACEHOLDER',
  );
  assert.equal(
    assessContentMediaMetadata({
      interactionMode: 'PICTURE_NAMING',
      targetText: 'con chó',
      promptImage: '/./cat.svg',
      mediaSource: 'INTERNAL_SVG_FIXTURE',
      mediaLicense: 'PROJECT-OWNED-1.0',
    }).reasonCode,
    'DEDICATED_FIXTURE_TARGET_MISMATCH',
  );
  assert.equal(
    assessContentMediaMetadata({
      interactionMode: 'PICTURE_NAMING',
      targetText: 'con mèo',
      promptImage: '/illustrations/./topics/con-vat.svg',
      mediaSource: 'INTERNAL_SVG_FIXTURE',
      mediaLicense: 'PROJECT-OWNED-1.0',
    }).reasonCode,
    'PLACEHOLDER_TOPIC_ICON',
  );
  assert.equal(
    assessContentMediaMetadata({
      interactionMode: 'PICTURE_NAMING',
      targetText: 'con mèo',
      promptImage: '/illustrations/items/con-meo.svg',
      modelAudio: 'relative.wav',
      mediaSource: 'HUMAN_RECORDED',
      mediaLicense: 'PROJECT-OWNED-1.0',
    }).reasonCode,
    'UNSUPPORTED_MEDIA',
  );
  assert.equal(
    assessContentMediaMetadata({
      interactionMode: 'LISTEN_REPEAT',
      targetText: 'con mèo',
      modelAudio: '/audio/con-meo.wav',
      promptImage: 'http://evil.invalid/x.svg',
      mediaSource: 'HUMAN_RECORDED',
      mediaLicense: 'PROJECT-OWNED-1.0',
    }).reasonCode,
    'UNSUPPORTED_MEDIA',
  );
});

test('assessMicPreflightLevel provides strictly technical device guidance with zero forbidden terms', () => {
  for (const [rms, clip, expected] of [
    [0, 0, 'IDLE'],
    [0.003, 0, 'TOO_QUIET'],
    [0.05, 0, 'READY'],
    [0.08, 0.05, 'TOO_LOUD'],
  ] as const) {
    const res = assessMicPreflightLevel(rms, clip);
    assert.equal(res.state, expected);
    assert.deepEqual(scanTextForForbiddenUiTerms(`${res.label} ${res.hint}`), []);
  }
});

test('V29 Guardrail Hardening: Variation Selectors, Cyrillic/Komi homoglyphs, regional/modifier emojis, and technical/review scoring invariants', () => {
  // 1. Variation selectors inside/after forbidden words cannot bypass scanner or sanitizer
  for (const adv of ['s\uFE0Fai', 'k\uFE0Eém', 'lỗi\uFE0F', 'điểm phát âm\uFE0E']) {
    assert.ok(
      scanChildSurfaceTextForForbiddenTerms(adv).length > 0,
      `Expected violation for ${JSON.stringify(adv)}`,
    );
    const san = sanitizeObservedTranscriptForCompanion(adv);
    assert.equal(san, 'âm chưa rõ');
  }

  // 2. Cyrillic у (both y and u ambiguity), palochka ӏ, and Komi ԁ homoglyphs are caught
  assert.ok(scanChildSurfaceTextForForbiddenTerms('\u0443ếu').includes('yếu'));
  assert.ok(scanChildSurfaceTextForForbiddenTerms('th\u0443a').includes('thua'));
  assert.ok(scanChildSurfaceTextForForbiddenTerms('ӏỗi').includes('lỗi'));
  assert.ok(scanTextForForbiddenUiTerms('ԁiểm phát âm').includes('điểm phát âm'));
  assert.equal(sanitizeObservedTranscriptForCompanion('\u0443ếu'), 'âm chưa rõ');
  assert.equal(sanitizeObservedTranscriptForCompanion('con mèo \u0443ếu'), 'con mèo …');

  // 3. Regional indicator flags, skin-tone modifiers, keycaps, and bare variation-selector emojis
  for (const emo of ['❤️', '⚠️', '🇻🇳', '👍🏽']) {
    assert.ok(scanChildSurfaceTextForForbiddenTerms(emo).includes('emoji'));
    assert.equal(sanitizeObservedTranscriptForCompanion(emo), null);
  }
  assert.ok(scanChildSurfaceTextForForbiddenTerms('1️⃣').includes('emoji'));
  assert.equal(sanitizeObservedTranscriptForCompanion('con mèo 👍🏽'), 'con mèo');

  // 4. Technical/cancelled attempts get non-blaming 6/10 instead of quiet-mic 5/10, and NOT_MATCHED never gets 10/10
  const techScore = computeEncouragingAiScore({
    targetText: 'con mèo',
    jobStatus: 'TIMED_OUT',
    feedbackCode: 'TECHNICAL_ERROR',
    transcript: null,
    hasAttempt: true,
  });
  assert.equal(techScore.pointsOutOf10, 6);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(`${techScore.scoreLabel} ${techScore.cheerMessage}`), []);

  const redactedSpokenCompleted = computeEncouragingAiScore({
    targetText: 'con mèo',
    jobStatus: 'COMPLETED',
    feedbackCode: 'NEEDS_REVIEW',
    transcript: null,
    hasAttempt: true,
  });
  assert.equal(redactedSpokenCompleted.pointsOutOf10, 7);

  const punctuationMismatch = computeEncouragingAiScore({
    targetText: 'con mèo',
    jobStatus: 'COMPLETED',
    feedbackCode: 'NEEDS_REVIEW',
    transcript: 'con-mèo',
    hasAttempt: true,
  });
  assert.equal(punctuationMismatch.pointsOutOf10, 9);
});

