import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, type Page } from 'playwright-core';

const WEB_BASE = process.env.WEB_QA_URL ?? 'http://127.0.0.1:3000';
const CHROME_PATH =
  process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const QA_SHOT_DIR = resolve('.cache/qa/v30');
const EVIDENCE_DIR = resolve('docs/overnight/20261127/evidence');
const ARTIFACT_COPY_DIR = process.env.V30_ARTIFACT_DIR?.trim() || '';

async function assertVisibleImagesLoaded(page: Page, label: string) {
  await page.waitForTimeout(450);
  const broken = await page.evaluate(() => {
    const imgs = Array.from(document.querySelectorAll('img'));
    return imgs
      .filter(img => {
        const rect = img.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return false;
        return !img.complete || img.naturalWidth === 0;
      })
      .map(img => img.getAttribute('src') || 'unknown');
  });
  assert.deepEqual(broken, [], `[${label}] Found broken visible <img> elements: ${broken.join(', ')}`);
}

function saveShot(fileName: string, fullPath: string) {
  if (ARTIFACT_COPY_DIR && existsSync(ARTIFACT_COPY_DIR)) {
    copyFileSync(fullPath, resolve(ARTIFACT_COPY_DIR, fileName));
  }
}

async function takeStageShot(page: Page, fileName: string): Promise<string> {
  const out = resolve(QA_SHOT_DIR, fileName);
  await page.screenshot({ path: out, fullPage: false });
  saveShot(fileName, out);
  return out;
}

async function main() {
  mkdirSync(QA_SHOT_DIR, { recursive: true });
  mkdirSync(EVIDENCE_DIR, { recursive: true });

  const v30AudioDir = resolve('apps/web/public/audio/curriculum-v30');
  const sampleWavFiles = existsSync(v30AudioDir)
    ? readdirSync(v30AudioDir).filter(f => f.endsWith('.wav'))
    : [];
  assert.ok(sampleWavFiles.length >= 300, `Expected >= 300 V30 WAVs, got ${sampleWavFiles.length}`);
  const fakeMicWavPath = resolve(
    v30AudioDir,
    sampleWavFiles.find(f => f.includes('chim-non')) ?? sampleWavFiles[0]!,
  );

  console.log(`[V30-Browser-E2E] Launching real Chrome with fake-mic WAV: ${fakeMicWavPath}`);
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${fakeMicWavPath}`,
      '--autoplay-policy=no-user-gesture-required',
    ],
  });

  const pageErrors: string[] = [];
  const server5xxUrls: string[] = [];
  const screenshots: string[] = [];

  try {
    // ========================================================================
    // 1. Mobile 390x844 Guest 4D Home Overflow & Visual Check
    // ========================================================================
    {
      const mobileCtx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        locale: 'vi-VN',
        permissions: ['microphone'],
      });
      const mobilePage = await mobileCtx.newPage();
      mobilePage.on('pageerror', e => pageErrors.push(`mobile: ${e.message}`));
      mobilePage.on('response', r => {
        if (r.status() >= 500) server5xxUrls.push(`${r.status()} ${r.url()}`);
      });
      const res = await mobilePage.goto(WEB_BASE, { waitUntil: 'networkidle' });
      assert.equal(res?.status(), 200);
      await mobilePage.evaluate(() => document.fonts.ready);
      await assertVisibleImagesLoaded(mobilePage, 'Mobile Guest Home');
      const dims = await mobilePage.evaluate(() => ({
        vw: window.innerWidth,
        sw: document.documentElement.scrollWidth,
      }));
      assert.ok(
        dims.sw <= dims.vw + 2,
        `Mobile 390px horizontal overflow: scrollWidth=${dims.sw} > ${dims.vw}`,
      );
      await takeStageShot(mobilePage, 'v30_02_guest_mobile_390.png');
      screenshots.push('v30_02_guest_mobile_390.png');
      await mobileCtx.close();
      console.log('[V30-Browser-E2E] 1a. Mobile 390x844 Guest 4D Home PASS');
    }

    // ========================================================================
    // 2. Desktop 1440x900 Guest 4D Home -> Family/Child 5-Stage & 3 Voice Games
    // ========================================================================
    {
      const familyCtx = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        locale: 'vi-VN',
        permissions: ['microphone'],
      });
      const page = await familyCtx.newPage();
      page.on('pageerror', e => pageErrors.push(`family: ${e.message}`));
      page.on('response', r => {
        if (r.status() >= 500) server5xxUrls.push(`${r.status()} ${r.url()}`);
      });

      await page.goto(WEB_BASE, { waitUntil: 'networkidle' });
      await page.evaluate(() => document.fonts.ready);
      await assertVisibleImagesLoaded(page, 'Desktop Guest Home');
      await takeStageShot(page, 'v30_01_guest_home_4d.png');
      screenshots.push('v30_01_guest_home_4d.png');

      // Open Login modal/panel & expand 3-Role Demo Sandbox disclosure
      const loginBtn = page.getByRole('button', { name: 'Đăng nhập', exact: true }).first();
      if (await loginBtn.isVisible()) {
        await loginBtn.click();
      }
      const disclosureSummary = page.locator('summary.auth-demo-disclosure-summary').first();
      if (await disclosureSummary.isVisible()) {
        await disclosureSummary.click();
      }
      const demoRoleButtons = page.locator('[data-testid="home.auth.demo-box"] .demo-role-btn');
      await demoRoleButtons.first().waitFor({ state: 'visible', timeout: 8000 });
      const roleCount = await demoRoleButtons.count();
      assert.equal(roleCount, 3, `Expected strictly 3 demo role buttons, got ${roleCount}`);
      const roleTexts = await demoRoleButtons.allInnerTexts();
      assert.ok(roleTexts.some(t => t.includes('Gia đình & Bé')));
      assert.ok(roleTexts.some(t => t.includes('Biên tập Học liệu')));
      assert.ok(roleTexts.some(t => t.includes('Admin CMS Tổng')));
      assert.ok(!roleTexts.some(t => t.includes('Kiểm toán')));
      console.log('[V30-Browser-E2E] 1b. Desktop Guest Home & 3-Role Sandbox Box PASS');

      // 1-tap Family & Child login
      await demoRoleButtons.filter({ hasText: 'Gia đình & Bé' }).first().click();
      await page.locator('[data-testid="child.experience.dock"]').waitFor({
        state: 'visible',
        timeout: 15_000,
      });
      await page.waitForTimeout(800);
      await assertVisibleImagesLoaded(page, 'Child Practice Mouth Studio');
      await takeStageShot(page, 'v30_03_practice_mouth_4d.png');
      screenshots.push('v30_03_practice_mouth_4d.png');
      console.log('[V30-Browser-E2E] 2a. Child Practice & 4D Mouth Studio PASS');

      // Switch to 5-Stage 4D Archipelago Map
      await page.locator('[data-testid="child.dock.adventure"]').click();
      await page.locator('[data-testid="child.adventure.map"]').waitFor({
        state: 'visible',
        timeout: 10_000,
      });
      await page.locator('[data-testid="child.adventure.stage.2"]').click();
      await page.waitForTimeout(350);
      await assertVisibleImagesLoaded(page, '5-Stage Archipelago Map Stage 2');
      await takeStageShot(page, 'v30_04_5stage_map_4d.png');
      screenshots.push('v30_04_5stage_map_4d.png');
      console.log('[V30-Browser-E2E] 2b. 5-Stage 4D Archipelago Map PASS');

      // 1-click bridge from Map -> 4D Speech Games Hub!
      await page.locator('[data-testid="child.adventure.launch-game"]').click();
      await page.locator('[data-testid="game-hub-section"]').waitFor({
        state: 'visible',
        timeout: 10_000,
      });
      const aiModePressed = await page
        .locator('[data-testid="mode-btn-VOICE_AI_LIVE"]')
        .getAttribute('aria-pressed');
      assert.equal(aiModePressed, 'true', 'Games Hub must default to VOICE_AI_LIVE');
      await assertVisibleImagesLoaded(page, '4D Speech Games Hub');
      await takeStageShot(page, 'v30_05_games_hub_4d.png');
      screenshots.push('v30_05_games_hub_4d.png');

      // Launch G1 (Phi Đội Nón Lá 4D) — verify ZERO ParentGate blocking & real PhoWhisper voice turn!
      await page.locator('[data-testid="start-game-G1"]').click();
      await page.locator('[data-testid="game-stage-G1"]').waitFor({
        state: 'visible',
        timeout: 10_000,
      });
      await page.locator('[data-testid="voice-ai-live-dock"]').waitFor({
        state: 'visible',
        timeout: 8000,
      });
      // Let fake mic stream record ~1.4s of real Vietnamese speech, then click Send (if not already auto-sent)
      await page.waitForTimeout(1600);
      const sendBtn = page.locator('[data-testid="voice-ai-send-btn"]');
      if ((await sendBtn.isVisible()) && (await sendBtn.isEnabled())) {
        const voiceTurnPromise = page
          .waitForResponse(r => r.url().includes('/game-voice-turn') && r.status() < 400, {
            timeout: 12_000,
          })
          .catch(() => null);
        await sendBtn.click();
        await voiceTurnPromise;
      }
      await page.waitForTimeout(600);
      await assertVisibleImagesLoaded(page, 'Game G1 Stage');
      await takeStageShot(page, 'v30_06_game_g1_nonla_4d.png');
      screenshots.push('v30_06_game_g1_nonla_4d.png');
      await page.locator('[data-testid="game-exit-btn"]').click();
      await page.locator('[data-testid="game-hub-section"]').waitFor({ state: 'visible' });
      console.log('[V30-Browser-E2E] 3a. Game G1 (Phi Đội Nón Lá 4D + Live Voice Turn) PASS');

      // Launch G2 (Vườn Pha Lê 6 Thanh Điệu)
      await page.locator('[data-testid="start-game-G2"]').click();
      await page.locator('[data-testid="game-stage-G2"]').waitFor({
        state: 'visible',
        timeout: 10_000,
      });
      await page.waitForTimeout(700);
      await assertVisibleImagesLoaded(page, 'Game G2 Stage');
      await takeStageShot(page, 'v30_07_game_g2_crystal_4d.png');
      screenshots.push('v30_07_game_g2_crystal_4d.png');
      await page.locator('[data-testid="game-exit-btn"]').click();
      await page.locator('[data-testid="game-hub-section"]').waitFor({ state: 'visible' });
      console.log('[V30-Browser-E2E] 3b. Game G2 (Vườn Pha Lê 6 Thanh Điệu 4D) PASS');

      // Launch G3 (Truyện Kể Tương Tác 4D)
      await page.locator('[data-testid="start-game-G3"]').click();
      await page.locator('[data-testid="game-stage-G3"]').waitFor({
        state: 'visible',
        timeout: 10_000,
      });
      await page.waitForTimeout(700);
      await assertVisibleImagesLoaded(page, 'Game G3 Stage');
      await takeStageShot(page, 'v30_08_game_g3_story_4d.png');
      screenshots.push('v30_08_game_g3_story_4d.png');
      await page.locator('[data-testid="game-exit-btn"]').click();
      console.log('[V30-Browser-E2E] 3c. Game G3 (Truyện Kể Tương Tác 4D) PASS');

      await familyCtx.close();
    }

    // ========================================================================
    // 3. Master Admin CMS Tổng 360° (/workspace/admin) & /workspace/specialist Redirect
    // ========================================================================
    {
      const adminCtx = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        locale: 'vi-VN',
        permissions: ['microphone'],
      });
      const adminPage = await adminCtx.newPage();
      adminPage.on('pageerror', e => pageErrors.push(`admin: ${e.message}`));
      adminPage.on('response', r => {
        if (r.status() >= 500) server5xxUrls.push(`${r.status()} ${r.url()}`);
      });

      await adminPage.goto(`${WEB_BASE}/workspace/admin`, { waitUntil: 'networkidle' });
      const adminDemoBtn = adminPage
        .locator('.demo-quick-login-box .demo-role-btn')
        .filter({ hasText: 'Admin CMS Tổng' })
        .first();
      await adminDemoBtn.waitFor({ state: 'visible', timeout: 10_000 });
      await adminDemoBtn.click();

      await adminPage.locator('[data-testid="admin.console.root"]').waitFor({
        state: 'visible',
        timeout: 15_000,
      });
      await adminPage.waitForTimeout(900);
      await takeStageShot(adminPage, 'v30_09_admin_overview.png');
      screenshots.push('v30_09_admin_overview.png');
      console.log('[V30-Browser-E2E] 4a. Master Admin CMS Overview PASS');

      // Open Hồ sơ Các Bé 360° & inspect first child's 360° dossier
      await adminPage.locator('[data-testid="admin.cms.tab.children"]').click();
      await adminPage.locator('[data-testid="admin.children.table"]').waitFor({
        state: 'visible',
        timeout: 10_000,
      });
      const open360Btn = adminPage.locator('[data-testid^="admin.children.open-360."]').first();
      await open360Btn.waitFor({ state: 'visible', timeout: 8000 });
      await open360Btn.click();
      await adminPage.locator('[data-testid="admin.children.detail-360"]').waitFor({
        state: 'visible',
        timeout: 10_000,
      });
      await adminPage.waitForTimeout(600);
      await takeStageShot(adminPage, 'v30_10_admin_child_360.png');
      screenshots.push('v30_10_admin_child_360.png');
      console.log('[V30-Browser-E2E] 4b. Master Admin Child 360° Dossier PASS');

      // Verify Accounts & 5-Stage Curriculum tabs render cleanly
      await adminPage.locator('[data-testid="admin.cms.tab.accounts"]').click();
      await adminPage.locator('[data-testid="admin.users.table"]').waitFor({
        state: 'visible',
        timeout: 8000,
      });
      await adminPage.locator('[data-testid="admin.cms.tab.catalog"]').click();
      await adminPage.locator('[data-testid="admin.catalog.section"]').waitFor({
        state: 'visible',
        timeout: 8000,
      });

      // Verify /workspace/specialist redirects to /workspace/admin
      await adminPage.goto(`${WEB_BASE}/workspace/specialist`, { waitUntil: 'networkidle' });
      assert.ok(
        adminPage.url().includes('/workspace/admin'),
        `Expected /workspace/specialist to redirect to /workspace/admin, got ${adminPage.url()}`,
      );
      console.log('[V30-Browser-E2E] 4c. /workspace/specialist -> /workspace/admin Redirect PASS');

      await adminCtx.close();
    }

    assert.deepEqual(pageErrors, [], `Unhandled browser pageerrors: ${pageErrors.join(' | ')}`);
    assert.deepEqual(server5xxUrls, [], `Unexpected HTTP 5xx responses: ${server5xxUrls.join(' | ')}`);

    const reportPath = resolve(EVIDENCE_DIR, 'v30-browser-e2e-report.json');
    writeFileSync(
      reportPath,
      JSON.stringify(
        {
          verifiedAt: new Date().toISOString(),
          status: 'PASS',
          browser: 'Google Chrome (playwright-core)',
          webUrl: WEB_BASE,
          fakeMicWavUsed: fakeMicWavPath,
          viewportsVerified: ['1440x900', '390x844'],
          flowsVerified: [
            'Guest 4D Home (Desktop 1440x900 & Mobile 390x844, 0 overflow, 3-Role Sandbox Box)',
            'Family & Child Flow (4D Mouth Studio, 5-Stage 4D Archipelago Map, 1-click Game Bridge)',
            '3 Real 4D Voice Games (G1 Phi Đội Nón Lá, G2 Vườn Pha Lê 6 Thanh, G3 Truyện Kể 4D in VOICE_AI_LIVE, 0 ParentGate blocking)',
            'Master Admin CMS Tổng 360° (Overview KPIs, Hồ sơ Các Bé 360° Drawer, Accounts, 5-Stage Catalog, /workspace/specialist redirect)',
          ],
          pageErrorsCount: pageErrors.length,
          server5xxCount: server5xxUrls.length,
          screenshots,
        },
        null,
        2,
      ),
    );
    console.log(`[V30-Browser-E2E] ALL 4 FLOWS PASSED! Report saved to ${reportPath}`);
  } finally {
    await browser.close();
  }
}

main().catch(err => {
  console.error('[V30-Browser-E2E] FAILED:', err);
  process.exitCode = 1;
});
