import 'dotenv/config';
import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium, type BrowserContext } from 'playwright-core';

const webUrl = process.env.WEB_QA_URL ?? 'http://localhost:3000';
const apiUrl = process.env.WEB_QA_API_URL ?? 'http://localhost:4000/v1';
const started = new Date().toISOString();
const owned: { token: string; childId: string }[] = [];
const outcomes: Record<string, unknown>[] = [];
const database = new PrismaClient();
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + resolve('.cache/fixtures/jfk.wav')] });

async function fixture(context: BrowserContext) {
  const page = await context.newPage();
  const errors: string[] = [];
  const cloudFonts: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (/fonts\.(googleapis|gstatic)\.com/.test(request.url())) cloudFonts.push(request.url()); });
  await page.goto(webUrl);
  const email = 'browser-' + randomUUID() + '@example.test';
  const password = 'adult-browser-fixture-password';
  const regRes = await fetch(apiUrl + '/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
  assert.equal(regRes.status, 201);
  const auth = await regRes.json();
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Mật khẩu từ 12 ký tự').fill(password);
  const authorization = page.waitForResponse(response => response.url() === apiUrl + '/auth/otp/login');
  await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  const response = await authorization; assert.equal(response.status(), 200);
  await page.getByRole('heading', { name: 'Chọn hồ sơ luyện', exact: true }).waitFor();
  await page.getByLabel('Biệt danh mới').fill('adult-browser-fixture');
  const creation = page.waitForResponse(value => value.url() === apiUrl + '/children' && value.request().method() === 'POST');
  await page.getByRole('button', { name: 'Tạo hồ sơ của bé', exact: true }).click();
  const childResponse = await creation; assert.equal(childResponse.status(), 201);
  const child = await childResponse.json(); owned.push({ token: auth.accessToken, childId: child.id });
  await page.getByRole('button', { name: 'Tôi là người giám hộ và đồng ý', exact: true }).click();
  await page.getByRole('button', { name: 'Thu hồi quyền audio', exact: true }).waitFor();
  return { page, token: auth.accessToken as string, userId: auth.userId as string, childId: child.id as string, errors, cloudFonts };
}
async function progress(token: string, childId: string) { const response = await fetch(apiUrl + '/children/' + childId + '/progress', { headers: { Authorization: 'Bearer ' + token } }); assert.equal(response.status, 200); return response.json(); }

try {
  await writeFile('docs/evidence/web-audio.json', JSON.stringify({ started, status: 'RUNNING', scope: 'Latest-source browser verification' }, null, 2));
  await mkdir('.cache/qa', { recursive: true });
  const context = await browser.newContext({ viewport: { width: 1320, height: 1000 }, locale: 'vi-VN', permissions: ['microphone'], reducedMotion: 'reduce' });
  const practice = await fixture(context);
  let lostCreation = false;
  let lostUpload = false;
  let reservedId = '';
  let restoredId = '';
  let originalKey = '';
  let originalSession = '';
  let replacementSession = '';
  await practice.page.route('**/v1/attempts', async route => {
    if (route.request().method() !== 'POST') return route.continue();
    const response = await route.fetch();
    if (response.status() !== 201) { await route.fulfill({ response }); return; }
    const body = await response.json();
    const requestedSession = route.request().postDataJSON().sessionId as string;
    assert.equal(response.status(), 201);
    if (!lostCreation) { lostCreation = true; reservedId = body.attemptId; originalSession = requestedSession; originalKey = route.request().headers()['idempotency-key']; await route.abort('failed'); }
    else { if (requestedSession === originalSession) { restoredId = body.attemptId; assert.equal(route.request().headers()['idempotency-key'], originalKey); } else replacementSession = requestedSession; await route.fulfill({ response }); }
  });
  await practice.page.route('**/v1/attempts/*/audio', async route => {
    if (!lostUpload) { lostUpload = true; const response = await route.fetch(); assert.equal(response.status(), 200); await route.abort('failed'); }
    else await route.continue();
  });
  await practice.page.getByRole('button', { name: 'Bắt đầu ghi âm', exact: true }).click();
  await practice.page.getByRole('button', { name: 'Kiểm tra lại cùng lần luyện', exact: true }).waitFor({ timeout: 20000 });
  await practice.page.getByRole('button', { name: 'Kiểm tra lại cùng lần luyện', exact: true }).click();
  await practice.page.getByRole('alert').filter({ hasText: 'Đã khôi phục' }).waitFor();
  assert.equal(restoredId, reservedId);
  await practice.page.getByRole('button', { name: 'Bắt đầu ghi âm', exact: true }).click();
  await practice.page.getByRole('button', { name: /^Dừng ghi/ }).waitFor();
  await practice.page.waitForTimeout(12000);
  await practice.page.getByRole('button', { name: /^Dừng ghi/ }).click();
  await practice.page.getByRole('button', { name: 'Kiểm tra lại cùng lần luyện', exact: true }).waitFor({ timeout: 20000 });
  await practice.page.getByRole('button', { name: 'Kiểm tra lại cùng lần luyện', exact: true }).click();
  await practice.page.getByRole('heading', { name: 'Lịch sử thực từ hệ thống', exact: true }).waitFor({ timeout: 90000 });
  const summary = await progress(practice.token, practice.childId);
  assert.equal(summary.observedAttempts, 1);
  assert.equal(summary.targetMatchRate, null);
  const resultResponse = await fetch(apiUrl + '/attempts/' + reservedId, { headers: { Authorization: 'Bearer ' + practice.token } });
  const result = await resultResponse.json();
  assert.equal(result.jobStatus, 'COMPLETED');
  assert.equal(result.speech.provenance.provider, 'faster-whisper'); assert.equal(result.speech.provenance.promptUsed, false);
  assert.equal(practice.errors.length, 0); assert.equal(practice.cloudFonts.length, 0);
  await practice.page.getByText('Thông tin để người lớn kiểm tra', { exact: true }).click();
  await practice.page.screenshot({ path: '.cache/qa/web-audio-desktop.png', fullPage: true });
  await practice.page.setViewportSize({ width: 390, height: 844 });
  const width = await practice.page.evaluate(() => ({ viewport: innerWidth, scroll: document.documentElement.scrollWidth }));
  assert.equal(width.viewport, 390); assert.ok(width.scroll <= 390);
  await practice.page.screenshot({ path: '.cache/qa/web-audio-390.png', fullPage: true });
  const databaseUrl = new URL(process.env.DATABASE_URL!);
  assert.ok(['127.0.0.1', 'localhost'].includes(databaseUrl.hostname) && databaseUrl.port === '55432', 'Expiry fixture mutation is restricted to the isolated local database');
  const expired = await database.practiceSession.updateMany({ where: { id: originalSession, childId: practice.childId, child: { guardianId: practice.userId } }, data: { expiresAt: new Date(Date.now() - 1000) } });
  assert.equal(expired.count, 1);
  await practice.page.getByRole('button', { name: 'Bắt đầu ghi âm', exact: true }).click();
  await practice.page.getByRole('alert').filter({ hasText: 'Phiên luyện đã hết hạn' }).waitFor();
  assert.equal((await progress(practice.token, practice.childId)).observedAttempts, 1);
  await practice.page.getByRole('button', { name: 'Bắt đầu ghi âm', exact: true }).click();
  await practice.page.getByRole('button', { name: /^Dừng ghi/ }).waitFor();
  assert.ok(replacementSession && replacementSession !== originalSession);
  await practice.page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await practice.page.locator('.status').filter({ hasText: 'INTERRUPTED' }).waitFor();
  outcomes.push({ case: 'expired-session-client-recovery', status: 'PASS', arrangement: 'Owned synthetic session expiry set in real local PostgreSQL; public API actually returns SESSION_CLOSED', newSessionCreated: true, interruptedRecording: 'Injected pagehide event; not native-device background proof' });
  let revokeResponseLost = false;
  await practice.page.route('**/v1/children/*/consent', async route => {
    if (!revokeResponseLost && route.request().postDataJSON().granted === false) { revokeResponseLost = true; const response = await route.fetch(); assert.equal(response.status(), 200); await route.abort('failed'); }
    else await route.continue();
  });
  await practice.page.getByRole('button', { name: 'Thu hồi quyền audio', exact: true }).click();
  await practice.page.getByRole('alert').filter({ hasText: 'Thu hồi chưa được máy chủ xác nhận' }).waitFor();
  assert.equal(await practice.page.getByRole('button', { name: 'Bắt đầu ghi âm', exact: true }).isDisabled(), true);
  await practice.page.getByRole('button', { name: 'Xác nhận lại thu hồi quyền', exact: true }).click();
  await practice.page.getByRole('button', { name: 'Tôi là người giám hộ và đồng ý', exact: true }).waitFor();
  assert.equal(await practice.page.getByRole('heading', { name: 'Lịch sử thực từ hệ thống', exact: true }).count(), 0);
  assert.equal(await practice.page.getByRole('button', { name: 'Bắt đầu ghi âm', exact: true }).isDisabled(), true);
  await practice.page.getByRole('button', { name: 'Đăng xuất và xóa audio local', exact: true }).click();
  await practice.page.getByRole('button', { name: 'Đăng nhập', exact: true }).waitFor();
  assert.equal(await practice.page.evaluate(() => localStorage.length), 0);
  outcomes.push({ case: 'revoke-response-loss-fail-closed', status: 'PASS', realServerMutation: true, lostResponse: revokeResponseLost, recordingDisabledUntilAcknowledged: true });
  outcomes.push({ case: 'browser-audio-response-loss-recovery', status: 'PASS', sameAttemptAfterCreationResponseLoss: reservedId === restoredId, lostUploadResponse: lostUpload, observedAttempts: summary.observedAttempts, model: result.speech.provenance, apiMocks: false, controlledNetworkFaults: true, microphone: 'Chromium virtual microphone fed upstream adult English WAV; actual MediaRecorder WebM/Opus and real backend inference', width, checks: ['revoke clears visible attempt/progress', 'logout clears memory-only local practice', 'no Google Fonts runtime requests'] });
  await context.close();

  const deniedContext = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'vi-VN', reducedMotion: 'reduce' });
  await deniedContext.grantPermissions([], { origin: webUrl });
  const denied = await fixture(deniedContext);
  await denied.page.getByRole('button', { name: 'Bắt đầu ghi âm', exact: true }).click();
  await denied.page.getByRole('alert').filter({ hasText: 'Microphone chưa được cấp quyền' }).waitFor({ timeout: 15000 });
  assert.equal((await progress(denied.token, denied.childId)).observedAttempts, 0);
  assert.equal(denied.errors.length, 0);
  await denied.page.screenshot({ path: '.cache/qa/web-microphone-denied.png', fullPage: true });
  outcomes.push({ case: 'actual-browser-microphone-denied', status: 'PASS', observedAttempts: 0, permission: 'Chromium context permissions denied, not a stubbed getUserMedia' });
  await deniedContext.close();
  await writeFile('docs/evidence/web-audio.json', JSON.stringify({ started, finished: new Date().toISOString(), status: 'PASS', outcomes, limits: ['not a physical microphone test', 'not Android/iOS device evidence', 'not child dataset accuracy or clinical validation', 'controlled response-loss faults are test-only'] }, null, 2));
  console.log('Real browser recording/API/ASR recovery and denied-permission checks passed. Virtual microphone, not physical-device evidence.');
} catch (error) {
  await writeFile('docs/evidence/web-audio.json', JSON.stringify({ started, finished: new Date().toISOString(), status: 'FAIL', reason: error instanceof Error ? error.message : 'UNKNOWN_WEB_FAILURE', outcomes, noFakeAsr: true }, null, 2));
  console.error('Browser audio check failed; inspect evidence.'); process.exitCode = 1;
} finally {
  for (const child of owned) { try { await fetch(apiUrl + '/children/' + child.childId, { method: 'DELETE', headers: { Authorization: 'Bearer ' + child.token } }); } catch {} }
  await browser.close();
  await database.$disconnect();
}
