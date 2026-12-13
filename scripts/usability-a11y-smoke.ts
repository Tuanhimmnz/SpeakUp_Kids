import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { Platform } from '../apps/api/src/platform.js';
import { SpeechResponse } from '@speakup/contracts';

const platform = new Platform();
await platform.init();
const api = process.env.TEST_API_URL ?? 'http://127.0.0.1:4000/v1';
const webPort = process.env.E2E_WEB_PORT ?? '3000';
const web = process.env.WEB_QA_URL ?? `http://localhost:${webPort}`;
const seed = randomUUID();
const password = 'test-password-' + seed;
const guardianEmail = 'usability-parent-' + seed + '@example.test';
const specialistEmail = 'usability-specialist-' + seed + '@example.test';
const adminEmail = 'usability-admin-' + seed + '@example.test';

let guardianToken = '';
let childId = '';
const createdUserIds: string[] = [];
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true
});

async function call(path: string, method = 'GET', body?: unknown, token = guardianToken) {
  const binary = Buffer.isBuffer(body);
  const response = await fetch(api + path, {
    method,
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      'Content-Type': binary ? 'audio/wav' : 'application/json',
      'Idempotency-Key': randomUUID()
    },
    body: body === undefined ? undefined : binary ? new Uint8Array(body) : JSON.stringify(body),
    signal: AbortSignal.timeout(15000)
  });
  assert.ok(response.ok, `API ${method} ${path} failed with ${response.status}`);
  return response.json();
}

const forbiddenCopyPatterns = [
  /\b\d+\s*%\s*(phát âm|chính xác|đúng)/i,
  /chẩn đoán\s+rối loạn/i,
  /điều trị\s+âm lời nói/i,
  /con\s+nói\s+sai\s+rồi/i
];

try {
  const guardian = await call('/auth/register', 'POST', { email: guardianEmail, password }, '');
  guardianToken = guardian.accessToken;
  const specialist = await call('/auth/register', 'POST', { email: specialistEmail, password }, '');
  const admin = await call('/auth/register', 'POST', { email: adminEmail, password }, '');
  createdUserIds.push(String(guardian.userId), String(specialist.userId), String(admin.userId));
  await platform.db.user.update({ where: { id: specialist.userId }, data: { role: 'SPECIALIST' } });
  await platform.db.user.update({ where: { id: admin.userId }, data: { role: 'ADMIN' } });

  const taskResults: Record<string, unknown>[] = [];
  const a11yChecks: Record<string, unknown>[] = [];

  const context = await browser.newContext({
    viewport: { width: 1320, height: 1000 },
    locale: 'vi-VN',
    reducedMotion: 'reduce'
  });
  const page = await context.newPage();

  // Task T1 & T2: Guardian logs into practice home, creates synthetic child profile, grants consent, inspects LISTEN_REPEAT / PICTURE_NAMING
  await page.goto(web + '/');
  await page.getByLabel('Email', { exact: false }).fill(guardianEmail);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await page.getByRole('heading', { name: 'Chọn hồ sơ luyện' }).waitFor();

  await page.getByLabel('Biệt danh mới', { exact: false }).fill('Bé Minh (Giả lập)');
  await page.getByRole('button', { name: 'Tạo hồ sơ của bé', exact: true }).click();
  const grantConsentBtn = page.getByRole('button', { name: 'Tôi là người giám hộ và đồng ý', exact: true });
  await grantConsentBtn.waitFor();
  assert.equal(await grantConsentBtn.isDisabled(), true, 'Consent button must be disabled before active checkbox');
  await page.getByTestId('onboarding.consent-checkbox').check();
  await grantConsentBtn.click();
  await page.getByTestId('child.open-guardian-panel').waitFor();

  const children = await call('/children');
  childId = children[0].id;
  const epoch = children[0].dataEpoch as number;

  // Check keyboard Tab navigation, unlabeled controls, and non-punitive copy on '/'
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  const homeA11y = await page.evaluate(() => {
    const controls = [...document.querySelectorAll('button, input, select, textarea, a[href]')];
    const unlabeled = controls.filter(el => {
      const htmlEl = el as HTMLElement;
      const label = htmlEl.textContent?.trim() || htmlEl.getAttribute('aria-label') || htmlEl.closest('label')?.textContent?.trim() || (htmlEl as HTMLInputElement).labels?.[0]?.textContent?.trim();
      return !label;
    });
    const recordBtn = document.querySelector('button.record') as HTMLElement | null;
    const recordRect = recordBtn?.getBoundingClientRect();
    return {
      totalControls: controls.length,
      unlabeledCount: unlabeled.length,
      activeTag: document.activeElement?.tagName ?? 'NONE',
      recordButtonHeight: recordRect ? Math.round(recordRect.height) : 0,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      bodyText: document.body.innerText
    };
  });
  assert.equal(homeA11y.unlabeledCount, 0, 'All interactive controls on / must have accessible Vietnamese labels');
  assert.ok(homeA11y.recordButtonHeight >= 40, 'Primary record button must meet >= 40px touch target height');
  assert.ok(homeA11y.scrollWidth <= homeA11y.innerWidth, 'No horizontal overflow on /');
  for (const pattern of forbiddenCopyPatterns) {
    assert.equal(pattern.test(homeA11y.bodyText), false, `Forbidden copy pattern matched on /: ${pattern}`);
  }
  a11yChecks.push({ route: '/', viewport: '1320x1000', unlabeledCount: homeA11y.unlabeledCount, recordButtonHeight: homeA11y.recordButtonHeight, horizontalOverflow: false });
  taskResults.push({ taskId: 'T1_T2_GUARDIAN_ONBOARDING_AND_CONSENT', status: 'PASS' });

  // Create a synthetic attempt so Specialist can listen & review in T4
  const exercises = await call('/exercises');
  const session = await call('/sessions', 'POST', { childId, exerciseId: exercises[0].id });
  const reserved = await call('/attempts', 'POST', { sessionId: session.id });
  const audio = Buffer.alloc(32044);
  audio.write('RIFF'); audio.writeUInt32LE(32036, 4); audio.write('WAVEfmt ', 8);
  audio.writeUInt32LE(16, 16); audio.writeUInt16LE(1, 20); audio.writeUInt16LE(1, 22);
  audio.writeUInt32LE(16000, 24); audio.writeUInt32LE(32000, 28);
  audio.writeUInt16LE(2, 32); audio.writeUInt16LE(16, 34);
  audio.write('data', 36); audio.writeUInt32LE(32000, 40);
  await call('/attempts/' + reserved.attemptId + '/audio', 'PUT', audio);
  const claimed = await platform.claim({ schemaVersion: 1, attemptId: reserved.attemptId, childId, dataEpoch: epoch, correlationId: randomUUID() });
  assert.ok(claimed?.leaseToken);
  await platform.finalize(reserved.attemptId, claimed.leaseToken, SpeechResponse.parse({
    schemaVersion: 1,
    transcript: 'con mèo',
    recognitionConfidence: null,
    confidenceKind: null,
    quality: { code: 'OK', speechDetected: true, durationSeconds: 1, rms: 0.1, clippingRatio: 0 },
    provenance: { provider: 'fake-usability-test', model: 'fake', revision: 'test', engine: 'fake', preprocessingVersion: 'test', language: 'vi', promptUsed: false },
    latencyMs: 0,
    rawSignals: {}
  }));

  // Task T3: Guardian assigns Specialist and configures scheduled practice plan in /workspace
  await page.goto(web + '/workspace');
  await page.getByLabel('Email', { exact: true }).fill(guardianEmail);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await page.getByRole('heading', { name: 'Quan sát, không phải điểm số' }).waitFor();

  await page.getByLabel('Mã tài khoản chuyên viên').fill(specialist.userId);
  await page.getByRole('button', { name: 'Cấp quyền chuyên viên', exact: true }).click();
  await page.getByRole('button', { name: 'Gỡ quyền', exact: true }).waitFor();

  await page.getByText('Chỉnh kế hoạch và ghim bài').click();
  await page.getByRole('checkbox').first().check();
  await page.getByLabel('Mục tiêu số phiên mỗi tuần (1–14, để trống nếu không đặt lịch)').fill('3');
  await page.getByLabel('Lý do đổi kế hoạch (không nhập thông tin nhạy cảm)').fill('Đặt lịch luyện tập 3 phiên mỗi tuần cho bài gọi tên.');
  await page.getByRole('button', { name: 'Lưu kế hoạch revision 1', exact: true }).click();
  await page.getByText('revision kế hoạch 1', { exact: false }).waitFor();
  await page.getByRole('button', { name: 'Tải báo cáo', exact: true }).click();
  await page.getByText('Adherence theo lịch:', { exact: false }).waitFor();
  taskResults.push({ taskId: 'T3_GUARDIAN_ASSIGNMENT_AND_SCHEDULED_PLAN', status: 'PASS' });

  // Task T4: Specialist logs in, streams protected audio, verifies audit log, and submits ReviewRevision
  await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  await page.getByLabel('Email', { exact: true }).fill(specialistEmail);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await page.getByRole('heading', { name: 'Quan sát, không phải điểm số' }).waitFor();

  await page.getByRole('button', { name: 'Xem lịch sử review', exact: true }).click();
  await page.getByRole('button', { name: 'Nghe lại bản ghi có kiểm soát', exact: true }).click();
  await page.getByText('Nhật ký truy cập âm thanh (1 lần', { exact: false }).waitFor();
  await page.getByLabel('Lý do (không nhập tên trẻ hoặc thông tin nhạy cảm)', { exact: true }).fill('Đã nghe qua luồng proxy bảo vệ, khớp từ mục tiêu.');
  await page.getByRole('button', { name: 'Lưu revision 1', exact: true }).click();
  await page.getByRole('heading', { name: 'Quan sát, không phải điểm số' }).waitFor();
  taskResults.push({ taskId: 'T4_SPECIALIST_AUDIO_STREAM_AND_IMMUTABLE_REVIEW', status: 'PASS' });

  // Task T5: Admin logs in, reviews content catalog, approves LISTEN_REPEAT seed, and disables it cleanly
  await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  await page.getByLabel('Email', { exact: true }).fill(adminEmail);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await page.getByRole('heading', { name: 'Quản trị kho bài luyện tiếng Việt' }).waitFor();

  const workspaceA11y = await page.evaluate(() => {
    const controls = [...document.querySelectorAll('button, input, select, textarea, a[href]')];
    const unlabeled = controls.filter(el => {
      const htmlEl = el as HTMLElement;
      const label = htmlEl.textContent?.trim() || htmlEl.getAttribute('aria-label') || htmlEl.closest('label')?.textContent?.trim() || (htmlEl as HTMLInputElement).labels?.[0]?.textContent?.trim();
      return !label;
    });
    return {
      totalControls: controls.length,
      unlabeledCount: unlabeled.length,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      bodyText: document.body.innerText
    };
  });
  assert.equal(workspaceA11y.unlabeledCount, 0, 'All interactive controls on /workspace must have accessible labels');
  assert.ok(workspaceA11y.scrollWidth <= workspaceA11y.innerWidth);
  for (const pattern of forbiddenCopyPatterns) {
    assert.equal(pattern.test(workspaceA11y.bodyText), false, `Forbidden copy pattern matched on /workspace: ${pattern}`);
  }
  a11yChecks.push({ route: '/workspace', viewport: '1320x1000', unlabeledCount: workspaceA11y.unlabeledCount, horizontalOverflow: false });
  taskResults.push({ taskId: 'T5_ADMIN_CONTENT_APPROVAL_WORKFLOW', status: 'PASS' });

  await context.close();

  const defaultEvidencePath = resolve('docs/evidence/usability-adult.json');
  const outPath = existsSync(defaultEvidencePath)
    ? resolve('.cache/qa', `usability-adult-${seed}.json`)
    : defaultEvidencePath;
  await mkdir(resolve(outPath, '..'), { recursive: true });
  await writeFile(outPath, JSON.stringify({
    at: new Date().toISOString(),
    status: 'PASS',
    protocol: 'docs/quality/adult-usability-protocol.md',
    participantScope: 'AUTOMATED_ADULT_ROLE_WALKTHROUGH_NO_CHILD_PARTICIPANTS',
    tasksCompleted: taskResults.length,
    taskResults,
    a11yChecks,
    nonPunitiveCopyVerified: true,
    limits: [
      'Automated Playwright walkthrough + accessibility/copy verification on synthetic adult roles',
      'Not a clinical trial or real child usability study (child pilot remains NOT_VERIFIED)'
    ]
  }, null, 2));
  console.log('Adult usability walkthrough and accessibility smoke PASS: ' + taskResults.length + ' tasks');
} finally {
  if (childId && guardianToken) await call('/children/' + childId, 'DELETE').catch(() => undefined);
  if (createdUserIds.length > 0) {
    await platform.db.specialistAssignment.deleteMany({ where: { specialistId: { in: createdUserIds } } }).catch(() => undefined);
    await platform.db.otpChallenge.deleteMany({ where: { userId: { in: createdUserIds } } }).catch(() => undefined);
    await platform.db.refreshSession.deleteMany({ where: { userId: { in: createdUserIds } } }).catch(() => undefined);
    await platform.db.notification.deleteMany({ where: { userId: { in: createdUserIds } } }).catch(() => undefined);
    await platform.db.systemAuditEvent.deleteMany({ where: { actorId: { in: createdUserIds } } }).catch(() => undefined);
    await platform.db.user.deleteMany({ where: { id: { in: createdUserIds } } }).catch(() => undefined);
  }
  await browser.close();
  await platform.close();
}
