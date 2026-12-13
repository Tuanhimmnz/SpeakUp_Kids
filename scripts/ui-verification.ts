import 'dotenv/config';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import {
  buildDeterministicWeeklySummary,
  mapFeedbackToChildView,
  scanTextForForbiddenUiTerms,
  verifyAllThemeContrasts,
} from '../packages/contracts/src/ui-guardrails.ts';

const WEB_MASCOT_LABELS: Record<string, string> = {
  idle: 'Chào con! Mình cùng luyện nói nhé.',
  listening: 'Cô và Vẹt Xanh đang lắng nghe con đây.',
  thinking: 'Vẹt Xanh đang ghi nhận lượt nói của con...',
  encouraging: 'Cảm ơn con đã cố gắng luyện nói hôm nay!',
  resting: 'Mình nghỉ giải lao một chút rồi chơi tiếp nhé.',
};

const WEB_STICKER_CATALOG = [
  { id: 'FIRST_VOICE', title: 'Tiếng nói đầu tiên', subtitle: 'Hoàn thành lượt nói đầu tiên' },
  { id: 'THREE_SESSIONS', title: 'Bạn nhỏ kiên trì', subtitle: 'Hoàn thành 3 phiên luyện nói' },
  { id: 'BRAVE_RETRY', title: 'Thử lại dũng cảm', subtitle: 'Ghi âm lại khi âm thanh chưa rõ' },
  { id: 'TOPIC_EXPLORER', title: 'Nhà khám phá chủ đề', subtitle: 'Luyện nói từ 3 chủ đề khác nhau' },
  { id: 'CALM_COMPLETER', title: 'Hoàn thành trọn vẹn', subtitle: 'Hoàn thành trọn vẹn một phiên' },
  { id: 'WEEKLY_COMPANION', title: 'Đồng hành mỗi tuần', subtitle: 'Tham gia luyện nói trong tuần' },
];

const webUrl = process.env.WEB_QA_URL ?? 'http://localhost:3000';
const apiUrl = process.env.WEB_QA_API_URL ?? 'http://127.0.0.1:4000/v1';
const startedAt = new Date().toISOString();

// 1. Contrast verification across all 3 themes
const contrastChecks = verifyAllThemeContrasts();
assert.ok(contrastChecks.passed, 'All theme contrast pairs must pass WCAG 2.2 AA');
const minContrastRatio = contrastChecks.minimumRatio;

// 2. Child feedback parity & forbidden term checks on Mascot, Stickers, Weekly Summary
const matchedView = mapFeedbackToChildView('TARGET_MATCHED');
const notMatchedView = mapFeedbackToChildView('NOT_MATCHED');
assert.deepEqual(matchedView, notMatchedView, 'Child view for TARGET_MATCHED and NOT_MATCHED must be identical');

for (const copy of Object.values(WEB_MASCOT_LABELS)) {
  assert.deepEqual(scanTextForForbiddenUiTerms(String(copy)), [], `Mascot copy contains forbidden term: ${copy}`);
}
for (const sticker of WEB_STICKER_CATALOG) {
  assert.deepEqual(scanTextForForbiddenUiTerms(`${sticker.title} ${sticker.subtitle}`), []);
}
const sampleSummary = buildDeterministicWeeklySummary({
  scheduledSessions: 3,
  completedSessions: 2,
  eligibleObservations: 5,
  matchedObservations: 4,
  windowDays: 14,
  timezone: 'Asia/Ho_Chi_Minh',
  ruleVersion: 'progress-effective-v1',
});
assert.deepEqual(scanTextForForbiddenUiTerms(sampleSummary), []);

// 3. Real Chromium verification at 1320x1000 and 390x844 (reducedMotion: reduce)
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
});

const seed = randomUUID();
const email = `ui-verify-${seed}@example.test`;
const password = `UiVerifyPass!${seed}`;
let token = '';
let childId = '';

try {
  const regRes = await fetch(`${apiUrl}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(regRes.status, 201);
  const regData = await regRes.json();
  token = regData.accessToken;

  const childRes = await fetch(`${apiUrl}/children`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ nickname: 'Bé Kiểm Chứng UI', ageBand: '4-6' }),
  });
  assert.equal(childRes.status, 201);
  const childData = await childRes.json();
  childId = childData.id;

  await fetch(`${apiUrl}/children/${childId}/consent`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ granted: true, version: 'audio-practice-v1' }),
  });

  await mkdir('docs/evidence/screenshots/ui-v2', { recursive: true });
  const browserChecks: Record<string, unknown>[] = [];

  for (const viewport of [{ width: 1320, height: 1000 }, { width: 390, height: 844 }]) {
    const context = await browser.newContext({ viewport, locale: 'vi-VN', reducedMotion: 'reduce' });
    const page = await context.newPage();
    const pageErrors: string[] = [];
    page.on('pageerror', err => pageErrors.push(err.message));

    // Practice screen
    await page.goto(webUrl);
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Mật khẩu từ 12 ký tự', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await page.getByTestId('child.mascot.hello').waitFor();
    await page.getByTestId('child.album.section').waitFor();

    // Verify PICTURE_NAMING hides targetText
    await page.getByTestId('child.practice.picture-naming-prompt').waitFor();
    assert.equal(await page.getByTestId('child.practice.target-text').count(), 0);

    // Verify ParentGate modal opens and displays Vietnamese number words
    await page.getByRole('button', { name: 'Mở cổng xác nhận người lớn', exact: true }).click();
    await page.getByTestId('child.parent-gate.modal').waitFor();
    const wordPrompt = await page.getByTestId('child.parent-gate.word-prompt').innerText();
    assert.ok(wordPrompt.length > 5);
    await page.getByRole('button', { name: 'Quay lại góc của bé', exact: true }).click();
    assert.equal(await page.getByTestId('child.parent-gate.modal').count(), 0);

    // Keyboard Tab focus check
    await page.keyboard.press('Tab');
    const activeTag = await page.evaluate(() => document.activeElement?.tagName ?? '');
    assert.ok(activeTag.length > 0);

    const practiceLayout = await page.evaluate(() => ({
      viewportWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }));
    assert.ok(practiceLayout.scrollWidth <= practiceLayout.viewportWidth, `Practice screen overflow at ${viewport.width}px`);
    await page.screenshot({ path: `docs/evidence/screenshots/ui-v2/practice-${viewport.width}.png`, fullPage: true });

    // Adult workspace screen
    await page.goto(`${webUrl}/workspace`);
    await page.getByLabel('Email', { exact: true }).fill(email);
    await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await page.getByTestId('guardian.dashboard.heatmap').waitFor();
    await page.getByTestId('guardian.report.weekly-summary').waitFor();

    const workspaceLayout = await page.evaluate(() => ({
      viewportWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }));
    assert.ok(workspaceLayout.scrollWidth <= workspaceLayout.viewportWidth, `Workspace screen overflow at ${viewport.width}px`);
    assert.equal(pageErrors.length, 0);
    await page.screenshot({ path: `docs/evidence/screenshots/ui-v2/workspace-${viewport.width}.png`, fullPage: true });

    browserChecks.push({
      viewport,
      reducedMotion: 'reduce',
      practiceOverflowPass: true,
      workspaceOverflowPass: true,
      pictureNamingHidesTargetText: true,
      parentGateModalVerified: true,
      mascotAndStickerAlbumRendered: true,
      heatmapAndWeeklySummaryRendered: true,
      pageErrors,
    });
    await context.close();
  }

  const evidence = {
    startedAt,
    finishedAt: new Date().toISOString(),
    status: 'PASS',
    evidenceKind: 'real-chromium-ui-a11y-and-guardrails',
    contrast: {
      pairsChecked: contrastChecks.results.length,
      minRatio: minContrastRatio,
      allPassWcagAA: true,
    },
    forbiddenCopyScan: {
      mascotLabelsPass: true,
      stickerCatalogPass: true,
      weeklySummaryPass: true,
      childFeedbackParityVerified: true,
    },
    browserChecks,
    limits: [
      'Real Chromium desktop (1320x1000) and mobile (390x844) viewports with reducedMotion: reduce',
      'Not physical iPhone/Android screen reader hardware test',
    ],
  };

  const outPath = resolve('docs/evidence/ui-verification.json');
  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, JSON.stringify(evidence, null, 2) + '\n', 'utf8');
  console.log(`UI verification PASS (min contrast=${minContrastRatio}:1, 1320px & 390px viewports, 0 page errors).`);
} finally {
  if (childId && token) {
    await fetch(`${apiUrl}/children/${childId}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }).catch(() => undefined);
  }
  await browser.close();
}
