import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
import { Platform } from '../apps/api/src/platform.js';
import { SpeechResponse, createParentGateChallenge } from '@speakup/contracts';

const api = process.env.TEST_API_URL ?? 'http://127.0.0.1:4000/v1';
const web = process.env.WEB_QA_URL ?? 'http://localhost:3000';

const platform = new Platform();
await platform.init();

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});

const seed = randomUUID().slice(0, 8);
const password = `UiRedesign!${seed}99`;
const guardianEmail = `ui-guardian-${seed}@example.test`;
const specialistEmail = `ui-specialist-${seed}@example.test`;
const adminEmail = `ui-admin-${seed}@example.test`;

let guardianToken = '';
let childId = '';

async function apiCall(path: string, method = 'GET', body?: unknown, token = guardianToken) {
  const binary = Buffer.isBuffer(body);
  const res = await fetch(api + path, {
    method,
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      'Content-Type': binary ? 'audio/wav' : 'application/json',
      'Idempotency-Key': randomUUID(),
    },
    body: body === undefined ? undefined : binary ? new Uint8Array(body) : JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  assert.ok(res.ok, `API ${method} ${path} failed with ${res.status}`);
  return res.json();
}

for (const id of ['UI-01', 'UI-02', 'UI-03', 'UI-04', 'UI-05', 'UI-06', 'UI-07', 'UI-08']) {
  await mkdir(`docs/evidence/ui/${id}`, { recursive: true });
}

try {
  const guardian = await apiCall('/auth/register', 'POST', { email: guardianEmail, password }, '');
  guardianToken = guardian.accessToken;
  const specialist = await apiCall('/auth/register', 'POST', { email: specialistEmail, password }, '');
  const admin = await apiCall('/auth/register', 'POST', { email: adminEmail, password }, '');
  await platform.db.user.update({ where: { id: specialist.userId }, data: { role: 'SPECIALIST' } });
  await platform.db.user.update({ where: { id: admin.userId }, data: { role: 'ADMIN' } });

  const context = await browser.newContext({
    viewport: { width: 1320, height: 960 },
    locale: 'vi-VN',
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();

  // 1. UI-01 & UI-03: Guest Home & Guest Workspace screenshots (1320px & 390px)
  await page.goto(web + '/');
  await page.getByTestId('home.auth').waitFor();
  await page.screenshot({ path: 'docs/evidence/ui/UI-01/after-home-1320.png', fullPage: true });
  await page.screenshot({ path: 'docs/evidence/ui/UI-03/home-guest-1320.png', fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'No overflow on / at 390px');
  await page.screenshot({ path: 'docs/evidence/ui/UI-01/after-home-390.png', fullPage: true });
  await page.screenshot({ path: 'docs/evidence/ui/UI-03/home-guest-390.png', fullPage: true });

  // 2. UI-05 & UI-04: Guardian logs in on /, completes 3-step onboarding & consent wizard, inspects lesson cards
  await page.setViewportSize({ width: 1320, height: 960 });
  await page.getByLabel('Email').fill(guardianEmail);
  await page.getByLabel('Mật khẩu từ 12 ký tự').fill(password);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await page.getByRole('heading', { name: 'Chọn hồ sơ luyện' }).waitFor();

  const bodyTextStep1 = await page.evaluate(() => document.body.innerText);
  assert.equal(bodyTextStep1.includes('Thêm hồ sơ test'), false, 'Dev text "Thêm hồ sơ test" must not exist');
  await page.screenshot({ path: 'docs/evidence/ui/UI-05/onboarding-step1-1320.png', fullPage: true });

  await page.getByLabel('Biệt danh mới').fill('Bé An Nhiên');
  await page.getByRole('button', { name: 'Tạo hồ sơ của bé', exact: true }).click();
  await page.getByRole('button', { name: 'Tôi là người giám hộ và đồng ý', exact: true }).waitFor();
  await page.screenshot({ path: 'docs/evidence/ui/UI-05/onboarding-step2-consent-1320.png', fullPage: true });

  await page.getByRole('button', { name: 'Tôi là người giám hộ và đồng ý', exact: true }).click();
  await page.getByRole('button', { name: 'Thu hồi quyền audio', exact: true }).waitFor();
  await page.screenshot({ path: 'docs/evidence/ui/UI-05/onboarding-step3-ready-1320.png', fullPage: true });
  await page.screenshot({ path: 'docs/evidence/ui/UI-02/header-guardian-1320.png' });
  await page.screenshot({ path: 'docs/evidence/ui/UI-04/practice-lesson-cards-1320.png', fullPage: true });

  // Switch filter chip to LISTEN_REPEAT on UI-04
  await page.getByRole('button', { name: /Nghe mẫu nhắc lại/ }).click();
  await page.screenshot({ path: 'docs/evidence/ui/UI-04/practice-listen-repeat-1320.png', fullPage: true });
  await page.getByRole('button', { name: /Tất cả/ }).click();

  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'No overflow on authenticated / at 390px');
  await page.screenshot({ path: 'docs/evidence/ui/UI-05/onboarding-step3-ready-390.png', fullPage: true });
  await page.screenshot({ path: 'docs/evidence/ui/UI-02/header-guardian-390.png' });
  await page.screenshot({ path: 'docs/evidence/ui/UI-04/practice-lesson-cards-390.png', fullPage: true });

  // 3. UI-08: Speech Games Hub & Stage screenshots (1320px & 390px)
  await page.setViewportSize({ width: 1320, height: 960 });
  const gameHub = page.getByTestId('game-hub-section');
  await gameHub.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'docs/evidence/ui/UI-08/games-hub-1320.png' });

  await page.getByTestId('start-game-G1').click();
  const gateAnswer = String(createParentGateChallenge(24).answer);
  await page.getByTestId('child.parent-gate.input').fill(gateAnswer);
  await page.getByTestId('child.parent-gate.submit').click();
  await page.getByTestId('game-stage-G1').waitFor();
  await page.screenshot({ path: 'docs/evidence/ui/UI-08/games-stage-g1-1320.png' });

  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'No overflow on G1 stage at 390px');
  await page.screenshot({ path: 'docs/evidence/ui/UI-08/games-stage-g1-390.png' });
  await page.getByTestId('game-exit-btn').click();
  await page.getByTestId('game-hub-section').waitFor();
  await page.screenshot({ path: 'docs/evidence/ui/UI-08/games-hub-390.png' });

  // Create synthetic practice attempt so Guardian & Specialist reports have rich timeline data
  const children = await apiCall('/children');
  childId = children[0].id;
  const epoch = children[0].dataEpoch as number;
  const exercises = await apiCall('/exercises');
  assert.ok(exercises.length >= 16, `Expected >= 16 approved exercises, got ${exercises.length}`);
  const session = await apiCall('/sessions', 'POST', { childId, exerciseId: exercises[0].id });
  const reserved = await apiCall('/attempts', 'POST', { sessionId: session.id });
  const audio = Buffer.alloc(32044);
  audio.write('RIFF'); audio.writeUInt32LE(32036, 4); audio.write('WAVEfmt ', 8);
  audio.writeUInt32LE(16, 16); audio.writeUInt16LE(1, 20); audio.writeUInt16LE(1, 22);
  audio.writeUInt32LE(16000, 24); audio.writeUInt32LE(32000, 28);
  audio.writeUInt16LE(2, 32); audio.writeUInt16LE(16, 34);
  audio.write('data', 36); audio.writeUInt32LE(32000, 40);
  await apiCall('/attempts/' + reserved.attemptId + '/audio', 'PUT', audio);
  const claimed = await platform.claim({
    schemaVersion: 1,
    attemptId: reserved.attemptId,
    childId,
    dataEpoch: epoch,
    correlationId: randomUUID(),
  });
  assert.ok(claimed?.leaseToken);
  await platform.finalize(
    reserved.attemptId,
    claimed.leaseToken,
    SpeechResponse.parse({
      schemaVersion: 1,
      transcript: 'con mèo',
      recognitionConfidence: null,
      confidenceKind: null,
      quality: { code: 'OK', speechDetected: true, durationSeconds: 1, rms: 0.1, clippingRatio: 0 },
      provenance: {
        provider: 'fake-ui-evidence',
        model: 'fake',
        revision: 'test',
        engine: 'fake',
        preprocessingVersion: 'test',
        language: 'vi',
        promptUsed: false,
      },
      latencyMs: 0,
      rawSignals: {},
    })
  );

  // 4. UI-06: Guardian Workspace & Progress Report (1320px & 390px)
  await page.setViewportSize({ width: 1320, height: 960 });
  await page.goto(web + '/workspace/guardian');
  await page.getByLabel('Email', { exact: true }).fill(guardianEmail);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await page.getByRole('heading', { name: 'Quan sát, không phải điểm số' }).waitFor();

  await page.getByLabel('Mã tài khoản chuyên viên').fill(specialist.userId);
  await page.getByRole('button', { name: 'Cấp quyền chuyên viên', exact: true }).click();
  await page.getByRole('button', { name: 'Gỡ quyền', exact: true }).waitFor();

  await page.screenshot({ path: 'docs/evidence/ui/UI-01/after-workspace-1320.png', fullPage: true });
  await page.screenshot({ path: 'docs/evidence/ui/UI-03/workspace-guardian-1320.png', fullPage: true });
  await page.screenshot({ path: 'docs/evidence/ui/UI-06/report-guardian-1320.png', fullPage: true });

  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'No overflow on /workspace/guardian at 390px');
  await page.screenshot({ path: 'docs/evidence/ui/UI-01/after-workspace-390.png', fullPage: true });
  await page.screenshot({ path: 'docs/evidence/ui/UI-06/report-guardian-390.png', fullPage: true });

  // 5. UI-06 & UI-03: Specialist Workspace & Review Drawer
  await page.setViewportSize({ width: 1320, height: 960 });
  await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  await page.goto(web + '/workspace/specialist');
  await page.getByLabel('Email', { exact: true }).fill(specialistEmail);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await page.getByRole('heading', { name: 'Quan sát, không phải điểm số' }).waitFor();
  await page.screenshot({ path: 'docs/evidence/ui/UI-02/header-specialist-1320.png' });

  await page.getByRole('button', { name: 'Xem lịch sử review', exact: true }).click();
  await page.getByRole('region', { name: 'Chi tiết review' }).waitFor();
  await page.screenshot({ path: 'docs/evidence/ui/UI-03/workspace-specialist-1320.png', fullPage: true });
  await page.screenshot({ path: 'docs/evidence/ui/UI-06/report-specialist-review-1320.png', fullPage: true });

  // 6. UI-07 & UI-03: Admin Console & Content Studio (/workspace/admin and /)
  await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  await page.goto(web + '/workspace/admin');
  await page.getByLabel('Email', { exact: true }).fill(adminEmail);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await page.getByRole('heading', { name: 'Quản trị kho bài luyện tiếng Việt' }).waitFor();

  // Verify zero FORBIDDEN / error alert when Admin logs in!
  assert.equal(await page.getByTestId('workspace.error').count(), 0, 'Admin login must not trigger workspace error');

  await page.screenshot({ path: 'docs/evidence/ui/UI-02/header-admin-1320.png' });
  await page.screenshot({ path: 'docs/evidence/ui/UI-03/workspace-admin-1320.png', fullPage: true });
  await page.screenshot({ path: 'docs/evidence/ui/UI-07/admin-studio-1320.png', fullPage: true });

  const usersSection = page.getByTestId('admin.users.section');
  await usersSection.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'docs/evidence/ui/UI-07/admin-accounts-1320.png' });

  const emailLogsSection = page.getByTestId('admin.email-logs.section');
  await emailLogsSection.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'docs/evidence/ui/UI-07/admin-email-logs-1320.png' });

  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'No overflow on /workspace/admin at 390px');
  await page.screenshot({ path: 'docs/evidence/ui/UI-02/header-admin-390.png' });
  await page.screenshot({ path: 'docs/evidence/ui/UI-03/workspace-admin-390.png', fullPage: true });
  await page.screenshot({ path: 'docs/evidence/ui/UI-07/admin-studio-390.png', fullPage: true });

  await context.close();

  await writeFile(
    'docs/evidence/ui/verification-summary.json',
    JSON.stringify(
      {
        at: new Date().toISOString(),
        status: 'PASS',
        tasksVerified: ['UI-01', 'UI-02', 'UI-03', 'UI-04', 'UI-05', 'UI-06', 'UI-07', 'UI-08'],
        viewportsVerified: ['1320x960', '390x844'],
        approvedExerciseCount: exercises.length,
        adminLoginZeroForbiddenVerified: true,
        devCopyRemovedVerified: true,
      },
      null,
      2
    )
  );
  console.log('UI-01..UI-08 Playwright evidence capture and verification PASS');
} finally {
  if (childId && guardianToken) {
    await apiCall('/children/' + childId, 'DELETE').catch(() => undefined);
  }
  await browser.close();
  await platform.close();
}
