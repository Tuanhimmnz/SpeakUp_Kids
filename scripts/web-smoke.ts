import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
const results = [];
try {
  await mkdir('.cache/qa', { recursive: true });
  for (const viewport of [{ width: 1320, height: 1000 }, { width: 390, height: 844 }]) {
    const context = await browser.newContext({ viewport, locale: 'vi-VN', deviceScaleFactor: 1, reducedMotion: 'reduce' });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    const response = await page.goto(process.env.WEB_QA_URL ?? 'http://localhost:3000');
    assert.equal(response?.status(), 200);
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).waitFor();
    await page.evaluate(() => document.fonts.ready);
    const size = await page.evaluate(() => ({ viewport: window.innerWidth, scrollWidth: document.documentElement.scrollWidth, title: document.querySelector('h1')?.textContent }));
    assert.equal(size.viewport, viewport.width);
    assert.ok(size.scrollWidth <= viewport.width, 'The auth screen must not scroll horizontally');
    assert.equal(errors.length, 0);
    await page.screenshot({ path: '.cache/qa/verified-' + viewport.width + '.png', fullPage: true });
    results.push({ viewport, actual: size, pageErrors: errors });
    await context.close();
  }
  await writeFile('docs/evidence/web-responsive.json', JSON.stringify({ status: 'PASS', scope: 'Unauthenticated web screen on real Chromium, not native/mobile microphone E2E', results }, null, 2));
  console.log('Desktop and 390px web viewport load without horizontal overflow or page errors. Not native evidence.');
} finally { await browser.close(); }
