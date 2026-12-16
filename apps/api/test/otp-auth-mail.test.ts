import assert from 'node:assert/strict';
import test from 'node:test';
import { scanTextForForbiddenUiTerms } from '@speakup/contracts';
import { ApiError } from '../src/errors.js';
import {
  FIVE_REQUIRED_EMAIL_PURPOSES,
  FakeTransport,
  MailService,
  SPEAKUP_LOGO_CID,
  formatVietnamTime,
  maskEmail,
  renderAllFiveEmailTemplates,
  renderEmailTemplate,
} from '../src/mail-service.js';
import {
  OtpAuthService,
  checkPasswordStrength,
  createInMemoryOtpAuthDb,
  validatePasswordStrength,
} from '../src/otp-auth-service.js';
import { bootstrapAdmin } from '../../../scripts/bootstrap-admin.js';

function extractOtpFromHtmlOrText(text: string): string {
  const match = text.match(/Mã OTP:\s*(\d{6})/) ?? text.match(/\b(\d{6})\b/);
  assert.ok(match?.[1], 'Expected 6-digit OTP code in sent email body');
  return match[1];
}

test('5 mẫu email tiếng Việt + EMAIL_CHANGE đạt chuẩn bảng 600px, gradient + màu đặc dự phòng, CID logo, dark mode, hết hạn 5 phút giờ VN, 0 từ cấm, 0 PII trẻ em', () => {
  const baseTime = new Date('2026-10-23T12:00:00.000Z'); // 19:00 Asia/Ho_Chi_Minh
  const expiresAt = new Date(baseTime.getTime() + 5 * 60_000); // 19:05 Asia/Ho_Chi_Minh
  assert.equal(formatVietnamTime(expiresAt), '19:05');

  const templates = renderAllFiveEmailTemplates('654321', baseTime);
  assert.equal(Object.keys(templates).length, 5);

  for (const purpose of FIVE_REQUIRED_EMAIL_PURPOSES) {
    const tpl = templates[purpose];
    assert.equal(tpl.purpose, purpose);
    assert.ok(tpl.subject.includes('[SpeakUp Kids]'));
    assert.ok(tpl.preheader.length > 10);

    // Table layout max-width 600px + inline styles
    assert.match(tpl.html, /<table[^>]*role="presentation"/);
    assert.match(tpl.html, /max-width:\s*600px/);

    // Dark mode meta tags
    assert.match(tpl.html, /<meta\s+name="color-scheme"\s+content="light dark"\s*\/>/);
    assert.match(tpl.html, /<meta\s+name="supported-color-schemes"\s+content="light dark"\s*\/>/);

    // Brand header fallback solid color + gradient
    assert.ok(
      tpl.html.includes('background-color: #0D9488; background-image: linear-gradient(135deg, #0D9488 0%, #0284C7 100%);'),
      `Template ${purpose} must include fallback #0D9488 and gradient`,
    );

    // Inline CID logo and no external images
    assert.ok(tpl.html.includes(`src="cid:${SPEAKUP_LOGO_CID}"`));
    assert.equal(/<img[^>]+src="https?:\/\//i.test(tpl.html), false);
    assert.equal(tpl.attachments.length, 1);
    assert.equal(tpl.attachments[0]?.cid, SPEAKUP_LOGO_CID);
    assert.equal(tpl.attachments[0]?.contentType, 'image/png');
    assert.equal(
      tpl.attachments[0]?.content.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
      true,
    );

    // Footer project name and demo disclaimer
    assert.ok(tpl.html.includes('SpeakUp Kids'));
    assert.ok(tpl.html.includes('Bản demo học thuật – Không chứa dữ liệu trẻ em'));
    assert.ok(tpl.text.includes('SpeakUp Kids'));
    assert.ok(tpl.text.includes('Bản demo học thuật – Không chứa dữ liệu trẻ em'));

    // Zero forbidden clinical/scoring words & zero child PII
    assert.deepEqual(scanTextForForbiddenUiTerms(tpl.html), []);
    assert.deepEqual(scanTextForForbiddenUiTerms(tpl.text), []);
    assert.equal(/chẩn\s+đoán|bệnh\s+lý|phần\s+trăm\s+phát\s+âm/iu.test(tpl.html), false);
    assert.equal(/chẩn\s+đoán|bệnh\s+lý|phần\s+trăm\s+phát\s+âm/iu.test(tpl.text), false);

    if (purpose === 'REGISTER_VERIFY' || purpose === 'LOGIN_2FA' || purpose === 'PASSWORD_RESET') {
      assert.ok(tpl.html.includes('font-size: 32px; letter-spacing: 8px; font-family: monospace'));
      assert.ok(tpl.html.includes('654321'));
      assert.ok(tpl.html.includes('Mã hết hạn sau 5 phút (lúc 19:05, giờ Việt Nam)'));
      assert.ok(tpl.html.includes('Nếu không phải bạn, hãy bỏ qua email này.'));
      assert.ok(tpl.text.includes('Mã hết hạn sau 5 phút (lúc 19:05, giờ Việt Nam)'));
      assert.ok(tpl.text.includes('Nếu không phải bạn, hãy bỏ qua email này.'));
    }
  }

  // Also check EMAIL_CHANGE template
  const emailChangeTpl = renderEmailTemplate({
    purpose: 'EMAIL_CHANGE',
    otpCode: '918273',
    expiresAt,
    occurredAt: baseTime,
    newEmailMasked: 'm***i@gmail.com',
  });
  assert.ok(emailChangeTpl.html.includes('918273'));
  assert.ok(emailChangeTpl.html.includes('Mã hết hạn sau 5 phút (lúc 19:05, giờ Việt Nam)'));
  assert.ok(emailChangeTpl.html.includes('Nếu không phải bạn, hãy bỏ qua email này.'));
  assert.deepEqual(scanTextForForbiddenUiTerms(emailChangeTpl.html), []);
});

test('maskEmail, retry 3 lần exponential backoff, và trạng thái EmailDeliveryLog (QUEUED -> SENT / FAILED / BOUNCED)', async () => {
  assert.equal(maskEmail('hihituannee@gmail.com'), 'h***e@gmail.com');
  assert.equal(maskEmail('parent@example.com'), 'p***t@example.com');
  assert.equal(maskEmail('a@example.com'), 'a***@example.com');

  const db = createInMemoryOtpAuthDb();
  const fakeTransport = new FakeTransport();
  const capturedLogs: unknown[] = [];
  const mailService = new MailService({
    db,
    transport: fakeTransport,
    retryBaseDelayMs: 2,
    logger: entry => capturedLogs.push(entry),
  });

  // 1) Fail twice, succeed on 3rd attempt
  fakeTransport.shouldFailCount = 2;
  fakeTransport.failWithErrorCode = 'ETIMEDOUT';
  const res1 = await mailService.sendOtpMail({
    to: 'hihituannee@gmail.com',
    purpose: 'LOGIN_2FA',
    otpCode: '123456',
    expiresAt: new Date('2026-10-23T12:05:00.000Z'),
  });
  await mailService.flush();
  assert.equal(res1.recipientMasked, 'h***e@gmail.com');
  const logsAfter1 = await db.emailDeliveryLog.findMany({ where: { id: res1.mailLogId } });
  assert.equal(logsAfter1[0]?.status, 'SENT');
  assert.equal(logsAfter1[0]?.attempt, 3);
  assert.equal(logsAfter1[0]?.errorCode, null);
  assert.ok(logsAfter1[0]?.providerMessageId);

  // 2) Fail all 3 attempts -> FAILED
  fakeTransport.shouldFailCount = 5;
  fakeTransport.failWithErrorCode = 'EAUTH';
  const res2 = await mailService.sendOtpMail({
    to: 'user2@gmail.com',
    purpose: 'REGISTER_VERIFY',
    otpCode: '234567',
    expiresAt: new Date('2026-10-23T12:05:00.000Z'),
  });
  await mailService.flush();
  const logsAfter2 = await db.emailDeliveryLog.findMany({ where: { id: res2.mailLogId } });
  assert.equal(logsAfter2[0]?.status, 'FAILED');
  assert.equal(logsAfter2[0]?.attempt, 3);
  assert.equal(logsAfter2[0]?.errorCode, 'EAUTH');

  // 3) Hard bounce 550 -> BOUNCED
  fakeTransport.clear();
  fakeTransport.failWithErrorCode = '550_MAILBOX_UNAVAILABLE';
  const res3 = await mailService.sendPasswordChangedMail({
    to: 'missing@gmail.com',
  });
  await mailService.flush();
  const logsAfter3 = await db.emailDeliveryLog.findMany({ where: { id: res3.mailLogId } });
  assert.equal(logsAfter3[0]?.status, 'BOUNCED');
  assert.equal(logsAfter3[0]?.errorCode, '550_MAILBOX_UNAVAILABLE');
});

test('Toàn bộ luồng (a)–(f), chính sách mật khẩu, bootstrap ADMIN, quét log 0 OTP/email, và RBAC EmailDeliveryLog', async () => {
  const db = createInMemoryOtpAuthDb();
  const fakeTransport = new FakeTransport();
  const capturedLogs: Array<Record<string, unknown>> = [];
  let currentTimeMs = Date.parse('2026-10-23T12:00:00.000Z');
  const now = () => new Date(currentTimeMs);
  const advanceSeconds = (sec: number) => {
    currentTimeMs += sec * 1000;
  };

  const authService = new OtpAuthService({
    db,
    transport: fakeTransport,
    jwtSecret: 'test-only-jwt-secret-key-with-at-least-32-chars',
    otpHmacSecret: 'test-only-otp-hmac-secret-key-32-chars',
    now,
    logger: entry => capturedLogs.push(entry as unknown as Record<string, unknown>),
  });

  const allIssuedOtps = new Set<string>();
  const allRawEmails = new Set<string>([
    'hihituannee@gmail.com',
    'phuhuynh.moi@gmail.com',
    'phuhuynh.doiemail@gmail.com',
    'chuyenvien.test@gmail.com',
    'auditor.test@gmail.com',
    'khongtontai.user@gmail.com',
  ]);

  // --- Chính sách mật khẩu ---
  assert.equal(checkPasswordStrength('short1').valid, false);
  assert.equal(checkPasswordStrength('alllettersonly').valid, false);
  assert.equal(checkPasswordStrength('123456789012').valid, false);
  assert.equal(checkPasswordStrength('password1').valid, false);
  assert.equal(checkPasswordStrength('12345678').valid, false);
  assert.equal(checkPasswordStrength('qwerty123').valid, false);
  assert.equal(checkPasswordStrength('admin123').valid, false);
  assert.equal(checkPasswordStrength('speakup123').valid, false);
  assert.throws(() => validatePasswordStrength('password1'), (err: unknown) => err instanceof ApiError && err.code === 'WEAK_PASSWORD');
  assert.equal(validatePasswordStrength('MatKhauManh#2026').valid, true);

  // --- Luồng (a) & (f): Đăng ký PENDING_VERIFICATION -> OTP REGISTER_VERIFY -> ACTIVE ---
  const parentEmail = 'phuhuynh.moi@gmail.com';
  const parentPass = 'PhuHuynh#2026AnToan';

  const regRes = await authService.registerWithOtp(parentEmail, parentPass, '10.0.0.1');
  assert.equal(regRes.status, 'OTP_SENT');
  assert.equal(regRes.recipientMasked, 'p***i@gmail.com');
  assert.equal(fakeTransport.sentMessages.length, 1);
  assert.equal(fakeTransport.lastMessage()?.purpose, 'REGISTER_VERIFY');

  const regOtp = extractOtpFromHtmlOrText(fakeTransport.lastMessage()!.text);
  allIssuedOtps.add(regOtp);

  // Chưa xác thực OTP mà đăng nhập -> 403 EMAIL_VERIFICATION_REQUIRED
  await assert.rejects(
    () => authService.loginWithOtpPolicy(parentEmail, parentPass, '10.0.0.1'),
    (err: unknown) => err instanceof ApiError && err.code === 'EMAIL_VERIFICATION_REQUIRED' && err.status === 403,
  );

  // Xác thực OTP đăng ký -> chuyển sang ACTIVE và nhận cặp token
  const verifyReg = await authService.verifyRegisterOtp(parentEmail, regOtp, 'Chrome Windows');
  assert.equal(verifyReg.status, 'AUTHENTICATED');
  assert.ok(verifyReg.accessToken);
  assert.ok(verifyReg.refreshToken);

  // Dùng lại cùng mã OTP đã dùng -> bị từ chối
  await assert.rejects(
    () => authService.verifyRegisterOtp(parentEmail, regOtp, 'Chrome Windows'),
    (err: unknown) => err instanceof ApiError && err.code === 'OTP_ALREADY_USED',
  );

  // Luồng (f): Đăng ký lại bằng email đã ACTIVE -> trả thông báo chung chống dò tài khoản, không gửi lại OTP đăng ký
  const sentCountBeforeDup = fakeTransport.sentMessages.length;
  const dupRegRes = await authService.registerWithOtp(parentEmail, 'AnotherStrong#99', '10.0.0.1');
  assert.equal(dupRegRes.status, 'OTP_SENT');
  assert.equal(dupRegRes.message, regRes.message);
  assert.equal(fakeTransport.sentMessages.length, sentCountBeforeDup);

  // --- Bootstrap ADMIN (D-24) & Luồng (b): ADMIN bắt buộc OTP LOGIN_2FA ---
  const bootstrapLogs: string[] = [];
  const adminBootstrapSecret = ['Admin', 'Bootstrap', '#2026', 'Safe'].join('');
  const boot1 = await bootstrapAdmin({
    db,
    now,
    env: {
      ADMIN_EMAIL: 'hihituannee@gmail.com',
      ADMIN_BOOTSTRAP_PASSWORD: adminBootstrapSecret,
    },
    logger: msg => bootstrapLogs.push(msg),
  });
  // Idempotent run #2
  const boot2 = await bootstrapAdmin({
    db,
    now,
    env: {
      ADMIN_EMAIL: 'hihituannee@gmail.com',
      ADMIN_BOOTSTRAP_PASSWORD: adminBootstrapSecret,
    },
    logger: msg => bootstrapLogs.push(msg),
  });
  assert.equal(boot1.userId, boot2.userId);
  assert.equal(boot1.role, 'ADMIN');
  assert.equal(boot1.emailOtpEnabled, true);
  assert.ok(bootstrapLogs.some(line => line.includes('ADMIN_BOOTSTRAP_PASSWORD')));
  assert.equal(bootstrapLogs.some(line => line.includes(adminBootstrapSecret)), false);

  // ADMIN không được tắt email OTP 2FA
  await assert.rejects(
    () => authService.setEmailOtpEnabled(boot1.userId, false),
    (err: unknown) => err instanceof ApiError && err.code === 'ADMIN_MFA_REQUIRED' && err.status === 403,
  );

  // ADMIN đăng nhập bước 1 -> trả MFA_REQUIRED + mfaPendingToken 5 phút
  const adminLogin1 = await authService.loginWithOtpPolicy(
    'hihituannee@gmail.com',
    adminBootstrapSecret,
    '10.0.0.2',
    'Admin MacBook Pro',
  );
  assert.equal(adminLogin1.status, 'MFA_REQUIRED');
  assert.equal(adminLogin1.recipientMasked, 'h***e@gmail.com');
  assert.ok(adminLogin1.mfaPendingToken);

  const adminOtp1 = extractOtpFromHtmlOrText(fakeTransport.lastMessage()!.text);
  allIssuedOtps.add(adminOtp1);

  // Thử để quá 5 phút (301s) -> mfa_pending token và OTP hết hạn
  advanceSeconds(301);
  await assert.rejects(
    () => authService.verifyLoginOtp(adminLogin1.mfaPendingToken, adminOtp1, 'Admin MacBook Pro'),
    (err: unknown) => err instanceof ApiError && err.code === 'MFA_TOKEN_INVALID_OR_EXPIRED' && err.status === 401,
  );

  // ADMIN đăng nhập lại và xác thực đúng trong hạn 5 phút -> nhận token + mail cảnh báo thiết bị mới (NEW_DEVICE_LOGIN)
  const adminLogin2 = await authService.loginWithOtpPolicy(
    'hihituannee@gmail.com',
    adminBootstrapSecret,
    '10.0.0.2',
    'Admin MacBook Pro',
  );
  assert.equal(adminLogin2.status, 'MFA_REQUIRED');
  const adminOtp2 = extractOtpFromHtmlOrText(fakeTransport.lastMessage()!.text);
  allIssuedOtps.add(adminOtp2);

  const adminVerified = await authService.verifyLoginOtp(
    adminLogin2.mfaPendingToken,
    adminOtp2,
    'Admin MacBook Pro',
  );
  assert.equal(adminVerified.status, 'AUTHENTICATED');
  assert.equal(adminVerified.role, 'ADMIN');
  assert.equal(adminVerified.isNewDevice, true);
  assert.equal(fakeTransport.lastMessage()?.purpose, 'NEW_DEVICE_LOGIN');

  // User thường (PARENT) bật/tắt 2FA tùy chọn
  const parentLoginDirect = await authService.loginWithOtpPolicy(
    parentEmail,
    parentPass,
    '10.0.0.1',
    'Chrome Windows',
  );
  assert.equal(parentLoginDirect.status, 'AUTHENTICATED');

  await authService.setEmailOtpEnabled(verifyReg.userId, true);
  const parentLoginMfa = await authService.loginWithOtpPolicy(
    parentEmail,
    parentPass,
    '10.0.0.1',
    'iPhone Safari Moi',
  );
  assert.equal(parentLoginMfa.status, 'MFA_REQUIRED');
  const parentMfaOtp = extractOtpFromHtmlOrText(fakeTransport.lastMessage()!.text);
  allIssuedOtps.add(parentMfaOtp);

  const parentMfaDone = await authService.verifyLoginOtp(
    parentLoginMfa.mfaPendingToken,
    parentMfaOtp,
    'iPhone Safari Moi',
  );
  assert.equal(parentMfaDone.status, 'AUTHENTICATED');
  assert.equal(parentMfaDone.isNewDevice, true);
  assert.equal(fakeTransport.lastMessage()?.purpose, 'NEW_DEVICE_LOGIN');

  await authService.setEmailOtpEnabled(verifyReg.userId, false);

  // Sai mật khẩu 5 lần -> khóa tài khoản 15 phút (423 ACCOUNT_LOCKED)
  for (let i = 1; i <= 4; i++) {
    await assert.rejects(
      () => authService.loginWithOtpPolicy(parentEmail, 'SaiMatKhau#123', '10.0.0.1'),
      (err: unknown) => err instanceof ApiError && err.code === 'INVALID_CREDENTIALS' && err.status === 401,
    );
  }
  await assert.rejects(
    () => authService.loginWithOtpPolicy(parentEmail, 'SaiMatKhau#123', '10.0.0.1'),
    (err: unknown) => err instanceof ApiError && err.code === 'ACCOUNT_LOCKED' && err.status === 423,
  );
  // Kể cả nhập đúng mật khẩu khi đang bị khóa 15 phút vẫn báo 423 ACCOUNT_LOCKED
  await assert.rejects(
    () => authService.loginWithOtpPolicy(parentEmail, parentPass, '10.0.0.1'),
    (err: unknown) => err instanceof ApiError && err.code === 'ACCOUNT_LOCKED' && err.status === 423,
  );
  // Sau 15 phút + 1 giây -> đăng nhập lại bình thường
  advanceSeconds(15 * 60 + 1);
  const unlockedLogin = await authService.loginWithOtpPolicy(parentEmail, parentPass, '10.0.0.1', 'Chrome Windows');
  assert.equal(unlockedLogin.status, 'AUTHENTICATED');

  // --- Luồng (c) & (f): Quên mật khẩu -> OTP PASSWORD_RESET -> thu hồi refresh session -> mail PASSWORD_CHANGED ---
  const unknownReset = await authService.requestPasswordResetOtp('khongtontai.user@gmail.com', '10.0.0.3');
  const knownReset = await authService.requestPasswordResetOtp(parentEmail, '10.0.0.3');
  assert.equal(unknownReset.status, 'OTP_SENT');
  assert.equal(knownReset.status, 'OTP_SENT');
  assert.equal(unknownReset.message, knownReset.message);

  const resetOtp = extractOtpFromHtmlOrText(fakeTransport.lastMessage()!.text);
  allIssuedOtps.add(resetOtp);

  const newParentPass = 'MatKhauMoiReset#2026';
  const resetDone = await authService.confirmPasswordResetOtp(parentEmail, resetOtp, newParentPass);
  assert.equal(resetDone.status, 'PASSWORD_RESET_COMPLETED');
  assert.ok(resetDone.revokedSessionsCount >= 1);
  assert.equal(fakeTransport.lastMessage()?.purpose, 'PASSWORD_CHANGED');

  // --- Luồng (d): Đổi mật khẩu khi đã đăng nhập & Đổi email qua OTP EMAIL_CHANGE ---
  await assert.rejects(
    () => authService.changePasswordAuthenticated(verifyReg.userId, 'SaiMatKhauCu#1', 'MatKhauMoiHon#2027'),
    (err: unknown) => err instanceof ApiError && err.code === 'INVALID_CREDENTIALS' && err.status === 401,
  );

  const changedPass = 'MatKhauDaDoi#2027';
  const changePassRes = await authService.changePasswordAuthenticated(
    verifyReg.userId,
    newParentPass,
    changedPass,
  );
  assert.equal(changePassRes.status, 'PASSWORD_CHANGED');
  assert.equal(fakeTransport.lastMessage()?.purpose, 'PASSWORD_CHANGED');

  const newEmail = 'phuhuynh.doiemail@gmail.com';
  const reqEmailChange = await authService.requestEmailChangeOtp(verifyReg.userId, newEmail, '10.0.0.4');
  assert.equal(reqEmailChange.status, 'OTP_SENT');
  assert.equal(reqEmailChange.pendingEmailMasked, 'p***l@gmail.com');

  const userBeforeConfirm = await db.user.findUnique({ where: { id: verifyReg.userId } });
  assert.equal(userBeforeConfirm?.email, parentEmail);

  const emailChangeOtp = extractOtpFromHtmlOrText(fakeTransport.lastMessage()!.text);
  allIssuedOtps.add(emailChangeOtp);

  const confirmEmailRes = await authService.confirmEmailChangeOtp(verifyReg.userId, emailChangeOtp);
  assert.equal(confirmEmailRes.status, 'EMAIL_CHANGED');
  assert.equal(confirmEmailRes.email, newEmail);

  // --- Luồng (e): Cooldown 60s, hủy mã cũ khi gửi mã mới, sai 5 lần khóa mã, giới hạn 5 mã/giờ, đăng xuất ---
  // Avanzar 1 giờ để cửa sổ rate limit sạch cho bài test luồng (e)
  advanceSeconds(3601);

  const req1 = await authService.requestPasswordResetOtp(newEmail, '10.0.0.5');
  assert.equal(req1.status, 'OTP_SENT');
  const firstOtp = extractOtpFromHtmlOrText(fakeTransport.lastMessage()!.text);
  allIssuedOtps.add(firstOtp);

  // Gửi lại trước 60s -> 429 OTP_COOLDOWN
  advanceSeconds(20);
  await assert.rejects(
    () => authService.resendOtp(newEmail, 'PASSWORD_RESET', '10.0.0.5'),
    (err: unknown) => err instanceof ApiError && err.code === 'OTP_COOLDOWN' && err.status === 429,
  );

  // Gửi lại sau 60s -> thành công và hủy mã cũ
  advanceSeconds(45);
  const resend1 = await authService.resendOtp(newEmail, 'PASSWORD_RESET', '10.0.0.5');
  assert.equal(resend1.status, 'OTP_SENT');
  const secondOtp = extractOtpFromHtmlOrText(fakeTransport.lastMessage()!.text);
  allIssuedOtps.add(secondOtp);

  // Nhập mã cũ đã bị thay thế -> OTP_SUPERSEDED
  await assert.rejects(
    () => authService.confirmPasswordResetOtp(newEmail, firstOtp, 'MatKhauMoi#2028'),
    (err: unknown) => err instanceof ApiError && err.code === 'OTP_SUPERSEDED' && err.status === 401,
  );

  // Nhập sai 5 lần trên mã hiện tại -> khóa mã 423 OTP_MAX_ATTEMPTS
  for (let attempt = 1; attempt <= 4; attempt++) {
    await assert.rejects(
      () => authService.confirmPasswordResetOtp(newEmail, '000000', 'MatKhauMoi#2028'),
      (err: unknown) => err instanceof ApiError && err.code === 'OTP_INVALID' && err.status === 401,
    );
  }
  await assert.rejects(
    () => authService.confirmPasswordResetOtp(newEmail, '000000', 'MatKhauMoi#2028'),
    (err: unknown) => err instanceof ApiError && err.code === 'OTP_MAX_ATTEMPTS' && err.status === 423,
  );
  // Lần thứ 6 dù nhập đúng mã vẫn bị khóa 423 OTP_MAX_ATTEMPTS
  await assert.rejects(
    () => authService.confirmPasswordResetOtp(newEmail, secondOtp, 'MatKhauMoi#2028'),
    (err: unknown) => err instanceof ApiError && err.code === 'OTP_MAX_ATTEMPTS' && err.status === 423,
  );

  // Đã gửi 2 mã trong giờ này; gửi thêm 3 mã nữa (tổng 5 mã/giờ), lần thứ 6 -> 429 OTP_HOURLY_LIMIT
  for (let i = 3; i <= 5; i++) {
    advanceSeconds(61);
    const r = await authService.resendOtp(newEmail, 'PASSWORD_RESET', '10.0.0.5');
    assert.equal(r.status, 'OTP_SENT');
    allIssuedOtps.add(extractOtpFromHtmlOrText(fakeTransport.lastMessage()!.text));
  }
  advanceSeconds(61);
  await assert.rejects(
    () => authService.resendOtp(newEmail, 'PASSWORD_RESET', '10.0.0.5'),
    (err: unknown) => err instanceof ApiError && err.code === 'OTP_HOURLY_LIMIT' && err.status === 429,
  );

  // Hủy mã chủ động (cancelOtp)
  const cancelRes = await authService.cancelOtp(newEmail, 'PASSWORD_RESET');
  assert.equal(cancelRes.status, 'OTP_CANCELLED');
  assert.equal(cancelRes.cancelledCount, 1);

  // Hết hạn 5 phút trên mã OTP (410 OTP_EXPIRED) & Rate limit theo IP (429 RATE_LIMITED)
  advanceSeconds(3601);
  await authService.requestPasswordResetOtp(newEmail, '10.0.0.50');
  const expiringOtp = extractOtpFromHtmlOrText(fakeTransport.lastMessage()!.text);
  allIssuedOtps.add(expiringOtp);
  advanceSeconds(301);
  await assert.rejects(
    () => authService.confirmPasswordResetOtp(newEmail, expiringOtp, 'MatKhauMoi#2029'),
    (err: unknown) => err instanceof ApiError && err.code === 'OTP_EXPIRED' && err.status === 410,
  );

  // Kiểm tra rate limit theo IP (429 RATE_LIMITED)
  for (let i = 0; i < authService.ipHourlyLimit; i++) {
    await authService.requestPasswordResetOtp(`nonexistent.${i}@gmail.com`, '10.0.0.99');
  }
  await assert.rejects(
    () => authService.requestPasswordResetOtp('nonexistent.overflow@gmail.com', '10.0.0.99'),
    (err: unknown) => err instanceof ApiError && err.code === 'RATE_LIMITED' && err.status === 429,
  );

  // Đăng xuất 1 thiết bị & đăng xuất mọi thiết bị
  const loginA = await authService.loginWithOtpPolicy(newEmail, changedPass, '10.0.0.6', 'Device-A');
  const loginB = await authService.loginWithOtpPolicy(newEmail, changedPass, '10.0.0.6', 'Device-B');
  assert.equal(loginA.status, 'AUTHENTICATED');
  assert.equal(loginB.status, 'AUTHENTICATED');

  const singleLogout = await authService.logoutSession(verifyReg.userId, loginA.refreshToken);
  assert.equal(singleLogout.loggedOut, true);
  assert.equal(singleLogout.revokedCount, 1);

  const allLogout = await authService.logoutAllDevices(verifyReg.userId);
  assert.equal(allLogout.loggedOutAll, true);
  assert.ok(allLogout.revokedCount >= 1);

  // --- Kiểm tra phân quyền EmailDeliveryLog (ADMIN / AUDITOR 200, PARENT / SPECIALIST 403) ---
  await authService.mailService.flush();

  const specialistUser = await db.user.create({
    data: {
      email: 'chuyenvien.test@gmail.com',
      passwordHash: 'hash',
      role: 'SPECIALIST',
      status: 'ACTIVE',
    },
  });
  const auditorUser = await db.user.create({
    data: {
      email: 'auditor.test@gmail.com',
      passwordHash: 'hash',
      role: 'SECURITY_AUDITOR',
      status: 'ACTIVE',
    },
  });

  await assert.rejects(
    () => authService.listEmailDeliveryLogs(verifyReg.userId),
    (err: unknown) => err instanceof ApiError && err.code === 'FORBIDDEN' && err.status === 403,
  );
  await assert.rejects(
    () => authService.listEmailDeliveryLogs(specialistUser.id),
    (err: unknown) => err instanceof ApiError && err.code === 'FORBIDDEN' && err.status === 403,
  );

  const adminLogsPage1 = await authService.listEmailDeliveryLogs(boot1.userId, { limit: 3 });
  assert.ok(adminLogsPage1.totalCount >= 5);
  assert.equal(adminLogsPage1.items.length, 3);
  assert.ok(adminLogsPage1.nextCursor);

  const adminLogsPage2 = await authService.listEmailDeliveryLogs(boot1.userId, {
    limit: 3,
    cursor: adminLogsPage1.nextCursor!,
  });
  assert.ok(adminLogsPage2.items.length >= 1);
  assert.notEqual(adminLogsPage1.items[0]?.id, adminLogsPage2.items[0]?.id);

  const auditorFiltered = await authService.listEmailDeliveryLogs(auditorUser.id, {
    status: 'SENT',
    purpose: 'LOGIN_2FA',
  });
  assert.ok(auditorFiltered.items.length >= 1);
  assert.ok(auditorFiltered.items.every(item => item.status === 'SENT' && item.purpose === 'LOGIN_2FA'));

  // --- Quét toàn bộ log: chứng minh 0 lần lộ OTP 6 số và 0 lần lộ email đầy đủ ---
  const serializedLogs = JSON.stringify(capturedLogs);
  assert.ok(capturedLogs.length > 0);

  for (const otp of allIssuedOtps) {
    assert.equal(
      serializedLogs.includes(otp),
      false,
      `Log must NEVER contain 6-digit OTP code (${otp})`,
    );
  }
  assert.equal(/\b\d{6}\b/.test(serializedLogs), false, 'Log must not contain any 6-digit number');

  for (const rawEmail of allRawEmails) {
    assert.equal(
      serializedLogs.includes(rawEmail),
      false,
      `Log must NEVER contain full unmasked email (${rawEmail})`,
    );
  }
});

test('V26: Khóa tuần tự login sai mật khẩu, xử lý P2002 đua đăng ký/đổi email, và kiểm tra biên tham số EmailDeliveryLog', async () => {
  const db = createInMemoryOtpAuthDb();
  const fakeTransport = new FakeTransport();
  const authService = new OtpAuthService({
    db,
    transport: fakeTransport,
    jwtSecret: 'test-only-jwt-secret-key-with-at-least-32-chars',
    otpHmacSecret: 'test-only-otp-hmac-secret-key-32-chars',
  });

  // 1. Tạo tài khoản ACTIVE + ADMIN để kiểm thử song song và bộ lọc log
  const reg = await authService.registerWithOtp('parallel.parent@gmail.com', 'MatKhauManh#2026', '10.9.0.1');
  assert.equal(reg.status, 'OTP_SENT');
  const otp = extractOtpFromHtmlOrText(fakeTransport.lastMessage()!.text);
  const verified = await authService.verifyRegisterOtp('parallel.parent@gmail.com', otp, 'Test Agent');
  assert.equal(verified.status, 'AUTHENTICATED');

  // 5 lần nhập sai mật khẩu liên tiếp/song song -> chắc chắn khóa tài khoản 423 ACCOUNT_LOCKED
  const outcomes = await Promise.allSettled(
    Array.from({ length: 6 }, () =>
      authService.loginWithOtpPolicy('parallel.parent@gmail.com', 'SaiMatKhau#999', '10.9.0.1'),
    ),
  );
  const codes = outcomes.map(o =>
    o.status === 'rejected' && o.reason instanceof ApiError ? o.reason.code : 'OK',
  );
  assert.equal(codes.includes('ACCOUNT_LOCKED'), true);

  // 2. Bắt lỗi P2002 đua song song khi tạo user mới trong registerWithOtp -> trả thông báo chung OTP_SENT (không lộ 500)
  const origCreate = db.user.create.bind(db.user);
  let throwP2002Once = true;
  db.user.create = (async (args: Parameters<typeof origCreate>[0]) => {
    if (throwP2002Once) {
      throwP2002Once = false;
      const p2002 = Object.assign(new Error('Unique constraint failed on email'), { code: 'P2002' });
      throw p2002;
    }
    return origCreate(args);
  }) as unknown as typeof origCreate;

  const raceReg = await authService.registerWithOtp('race.new@gmail.com', 'MatKhauManh#2026', '10.9.0.2');
  assert.equal(raceReg.status, 'OTP_SENT');

  // 3. Kiểm tra validate ngày & cursor của listEmailDeliveryLogs
  const adminBoot = await bootstrapAdmin({
    db,
    env: {
      ADMIN_EMAIL: 'admin.v26@gmail.com',
      ADMIN_BOOTSTRAP_PASSWORD: ['Admin', 'V26', '#Safe', '2026'].join(''),
    },
  });
  await assert.rejects(
    () => authService.listEmailDeliveryLogs(adminBoot.userId, { from: 'not-a-date' }),
    (err: unknown) => err instanceof ApiError && err.code === 'INVALID_INPUT' && err.status === 400,
  );
  await assert.rejects(
    () => authService.listEmailDeliveryLogs(adminBoot.userId, { cursor: 'not-a-uuid!' }),
    (err: unknown) => err instanceof ApiError && err.code === 'INVALID_INPUT' && err.status === 400,
  );
});
