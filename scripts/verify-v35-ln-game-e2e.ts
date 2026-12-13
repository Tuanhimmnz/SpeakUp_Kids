import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, type Page } from 'playwright-core';
import { GameVoiceTurnResponse } from '@speakup/contracts';

const WEB_BASE = process.env.WEB_QA_URL ?? 'http://127.0.0.1:3000';
const API_BASE = process.env.VERIFY_API_URL ?? 'http://127.0.0.1:4000/v1';
const SPEECH_BASE = process.env.VERIFY_SPEECH_URL ?? 'http://127.0.0.1:8001';
const AI_BASE = process.env.VERIFY_AI_URL ?? 'http://127.0.0.1:8002';
const CHROME_PATH =
  process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const QA_SHOT_DIR = resolve('.cache/qa/v30');
const EVIDENCE_DIR = resolve('docs/overnight/20261127/evidence');
const ARTIFACT_COPY_DIR = process.env.V31_ARTIFACT_DIR?.trim() || '';

async function assertNoHorizontalOverflow(page: Page, label: string) {
  const dims = await page.evaluate(() => ({
    vw: window.innerWidth,
    sw: document.documentElement.scrollWidth,
  }));
  assert.ok(
    dims.sw <= dims.vw + 2,
    `[${label}] Horizontal overflow detected: scrollWidth=${dims.sw} > innerWidth=${dims.vw}`,
  );
}

async function saveShot(page: Page, fileName: string): Promise<string> {
  const out = resolve(QA_SHOT_DIR, fileName);
  await page.screenshot({ path: out, fullPage: false });
  if (ARTIFACT_COPY_DIR && existsSync(ARTIFACT_COPY_DIR)) {
    copyFileSync(out, resolve(ARTIFACT_COPY_DIR, fileName));
  }
  return fileName;
}

async function main() {
  mkdirSync(QA_SHOT_DIR, { recursive: true });
  mkdirSync(EVIDENCE_DIR, { recursive: true });

  console.log('[V35-E2E] 1. Probing live Speech (:8001), AI (:8002), API (:4000), Web (:3000)...');
  const [speechRes, aiRes, webRes] = await Promise.all([
    fetch(`${SPEECH_BASE}/ready`),
    fetch(`${AI_BASE}/health`),
    fetch(WEB_BASE),
  ]);
  assert.equal(speechRes.status, 200);
  assert.equal(aiRes.status, 200);
  assert.equal(webRes.status, 200);

  const loginRole = async (role: 'PARENT' | 'CONTENT_EDITOR' | 'ADMIN') => {
    const res = await fetch(`${API_BASE}/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role }),
    });
    assert.ok(res.ok, `Sandbox login for ${role} failed: ${res.status}`);
    return ((await res.json()) as { accessToken: string }).accessToken;
  };
  const [parentToken, adminToken] = await Promise.all([
    loginRole('PARENT'),
    loginRole('ADMIN'),
  ]);
  assert.ok(adminToken.length > 20);

  // Fetch G1 L/N content for demo child 2222...2222
  const childId = '22222222-2222-4222-8222-222222222222';
  const g1ContentRes = await fetch(
    `${API_BASE}/children/${childId}/game-content?game=G1&lnTier=L2_MINIMAL_PAIR`,
    { headers: { Authorization: `Bearer ${parentToken}` } },
  );
  assert.equal(g1ContentRes.status, 200);
  const g1Content = (await g1ContentRes.json()) as {
    items: Array<{ exerciseId: string; targetText: string; minimalPairText?: string | null; modelAudio: string }>;
  };
  assert.ok(g1Content.items.length >= 4, `Expected >= 4 G1 L/N items, got ${g1Content.items.length}`);

  const allExercisesRes = await fetch(`${API_BASE}/exercises`);
  assert.equal(allExercisesRes.status, 200);
  const allExercises = (await allExercisesRes.json()) as Array<{
    id: string;
    slug?: string;
    targetText: string;
    modelAudio?: string | null;
  }>;
  assert.ok(allExercises.length >= 1600, `Expected >= 1600 public audio exercises, got ${allExercises.length}`);

  const findExByTarget = (txt: string) =>
    allExercises.find(ex => ex.targetText.trim().toLowerCase() === txt.toLowerCase());

  const noEx = findExByTarget('no');
  const nonLaPhraseEx = findExByTarget('bé đội nón lá');
  assert.ok(noEx, 'Expected approved exercise for "no"');
  assert.ok(nonLaPhraseEx, 'Expected approved exercise for "bé đội nón lá"');

  console.log('[V35-E2E] 2. Verifying Live Contrastive L/N Scoring (Correct vs Mispronounced WAVs)...');

  // 2A. Correct "no" WAV on game-voice-turn -> TARGET_HEARD + >= 1 star
  const correctNoWav = readFileSync(resolve('apps/web/public/audio/ln-v1/ln-mp-n-no-lo.wav'));
  const correctTurnRes = await fetch(
    `${API_BASE}/children/${childId}/game-voice-turn?exerciseId=${encodeURIComponent(noEx.id)}&game=G1&foilText=${encodeURIComponent('lo')}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${parentToken}`,
        'Content-Type': 'audio/wav',
      },
      body: new Uint8Array(correctNoWav),
    },
  );
  assert.ok(correctTurnRes.ok, `correctTurnRes failed: ${correctTurnRes.status}`);
  const correctTurn = GameVoiceTurnResponse.parse(await correctTurnRes.json());
  assert.equal(correctTurn.focusVerdict, 'TARGET_HEARD', `Expected TARGET_HEARD for "no", got ${correctTurn.focusVerdict}`);
  assert.ok(correctTurn.starsDelta >= 1, `Expected >= 1 star on TARGET_HEARD, got ${correctTurn.starsDelta}`);

  // 2B. Mispronounced "lo" WAV when target is "no" -> FOIL_HEARD + STRICT 0 STARS!
  const misLoWav = readFileSync(resolve('apps/web/public/audio/ln-v1/mispronounced-lo-for-no.wav'));
  const misTurnRes = await fetch(
    `${API_BASE}/children/${childId}/game-voice-turn?exerciseId=${encodeURIComponent(noEx.id)}&game=G1&foilText=${encodeURIComponent('lo')}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${parentToken}`,
        'Content-Type': 'audio/wav',
      },
      body: new Uint8Array(misLoWav),
    },
  );
  assert.ok(misTurnRes.ok, `misTurnRes failed: ${misTurnRes.status}`);
  const misTurn = GameVoiceTurnResponse.parse(await misTurnRes.json());
  assert.equal(misTurn.focusVerdict, 'FOIL_HEARD', `Expected FOIL_HEARD on "lo" for "no", got ${misTurn.focusVerdict}`);
  assert.equal(misTurn.starsDelta, 0, `Mispronounced L/N MUST award 0 stars, got ${misTurn.starsDelta}`);
  assert.equal(misTurn.outcome, 'EFFORT_RETRY');
  assert.equal(misTurn.errorDirection, 'N_TO_L');

  // 2C. Voice-Lab public transcribe on mispronounced "lón lá" for target "nón lá" -> FOIL_HEARD
  const misLonLaWav = readFileSync(
    resolve('apps/web/public/audio/ln-v1/mispronounced-lon-la-for-non-la.wav'),
  );
  const vlBase = API_BASE.replace(/\/v1\/?$/, '');
  const vlMisRes = await fetch(`${vlBase}/voice-lab/transcribe`, {
    method: 'POST',
    headers: {
      'Content-Type': 'audio/wav',
      'X-Adult-Voice-Consent': 'confirmed',
      'X-Target-Text': encodeURIComponent('nón lá'),
      'X-Contrast-Text': encodeURIComponent('lón lá'),
    },
    body: new Uint8Array(misLonLaWav),
  });
  assert.ok(vlMisRes.ok, `vlMisRes failed: ${vlMisRes.status}`);
  const vlMisJson = (await vlMisRes.json()) as Record<string, unknown>;
  assert.equal(vlMisJson.focusVerdict, 'FOIL_HEARD', `Expected FOIL_HEARD on "lón lá", got ${String(vlMisJson.focusVerdict)}`);
  assert.equal(vlMisJson.errorDirection, 'N_TO_L');

  console.log('[V35-E2E] 3. Capturing fresh Chrome UI screenshots across Guest, Child, G1 L0/L2, Guardian & Admin...');
  const fakeMicWav = resolve('apps/web/public/audio/ln-v1/ln-core-be-doi-non-la.wav');
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-audio-capture=${fakeMicWav}`,
      '--autoplay-policy=no-user-gesture-required',
    ],
  });

  const pageErrors: string[] = [];
  const server5xx: string[] = [];
  const screenshots: string[] = [];

  try {
    // Guest mobile 390 + desktop 1440
    {
      const mobCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'vi-VN' });
      const mobPage = await mobCtx.newPage();
      mobPage.on('pageerror', e => pageErrors.push(`mob: ${e.message}`));
      await mobPage.goto(WEB_BASE, { waitUntil: 'networkidle' });
      await mobPage.evaluate(() => document.fonts.ready);
      await assertNoHorizontalOverflow(mobPage, 'Guest @390');
      screenshots.push(await saveShot(mobPage, 'v30_02_guest_mobile_390.png'));
      await mobCtx.close();
    }
    {
      const deskCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'vi-VN' });
      const deskPage = await deskCtx.newPage();
      deskPage.on('pageerror', e => pageErrors.push(`desk: ${e.message}`));
      deskPage.on('response', r => {
        if (r.status() >= 500) server5xx.push(`${r.status()} ${r.url()}`);
      });
      await deskPage.goto(WEB_BASE, { waitUntil: 'networkidle' });
      await deskPage.evaluate(() => document.fonts.ready);
      await assertNoHorizontalOverflow(deskPage, 'Guest @1440');
      screenshots.push(await saveShot(deskPage, 'v30_01_guest_home_4d.png'));

      await deskPage.goto(`${WEB_BASE}/about`, { waitUntil: 'networkidle' });
      await assertNoHorizontalOverflow(deskPage, 'About @1440');
      screenshots.push(await saveShot(deskPage, 'v31_11_about_and_public_sync.png'));

      await deskPage.goto(`${WEB_BASE}/non-la-jump`, { waitUntil: 'networkidle' });
      await deskPage.locator('[data-testid="nonla-runner-arcade"]').waitFor({ state: 'visible', timeout: 10_000 });
      await assertNoHorizontalOverflow(deskPage, 'NonLaJump @1440');
      screenshots.push(await saveShot(deskPage, 'v37_15_nonla_runner_arcade.png'));

      await deskPage.goto(`${WEB_BASE}/library`, { waitUntil: 'networkidle' });
      await deskPage.locator('[data-testid="library.card-grid"]').waitFor({ state: 'visible', timeout: 10_000 });
      const dualDialectChip = deskPage.locator('[data-testid="library.filter.dual-dialect"]').first();
      if (await dualDialectChip.isVisible()) {
        await dualDialectChip.click();
        await deskPage.waitForTimeout(350);
      }
      await deskPage.waitForTimeout(350);
      await assertNoHorizontalOverflow(deskPage, 'Library @1440');
      screenshots.push(await saveShot(deskPage, 'v37_16_diverse_library.png'));

      await deskPage.goto(`${WEB_BASE}/voice-lab`, { waitUntil: 'networkidle' });
      await deskPage.locator('[data-testid="voicelab.group-switcher"]').waitFor({ state: 'visible', timeout: 10_000 });
      await deskPage.locator('[data-testid="voicelab.utility-bar"]').waitFor({ state: 'visible', timeout: 8_000 });
      const sxGroupTab = deskPage.locator('[data-testid="voicelab.group-tab.s/x"]').first();
      if (await sxGroupTab.isVisible()) {
        await sxGroupTab.click();
        await deskPage.waitForTimeout(300);
      }
      await assertNoHorizontalOverflow(deskPage, 'VoiceLab 8-Group @1440');
      screenshots.push(await saveShot(deskPage, 'v41_21_voicelab_8group_minimal.png'));
      await deskCtx.close();
    }

    // Family & Child + G1 L0 Listening + G1 Two-Cloud Flight + G2 + G3
    {
      const famCtx = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        locale: 'vi-VN',
        permissions: ['microphone'],
      });
      const page = await famCtx.newPage();
      page.on('pageerror', e => pageErrors.push(`family: ${e.message}`));
      page.on('response', r => {
        if (r.status() >= 500) server5xx.push(`${r.status()} ${r.url()}`);
      });

      await page.goto(WEB_BASE, { waitUntil: 'networkidle' });
      const loginBtn = page.getByRole('button', { name: 'Đăng nhập', exact: true }).first();
      if (await loginBtn.isVisible()) await loginBtn.click();
      const demoParentBtn = page.locator('[data-testid="home.auth.demo-parent"]').first();
      if (await demoParentBtn.isVisible()) {
        await demoParentBtn.click();
      } else {
        const disclosureSummary = page.locator('summary.auth-demo-disclosure-summary').first();
        if (await disclosureSummary.isVisible()) await disclosureSummary.click();
        await page.locator('[data-testid="home.auth.demo-box"] .demo-role-btn').first().click();
      }

      await page.locator('[data-testid="child.experience.dock"]').waitFor({ state: 'visible', timeout: 15_000 });
      await page.waitForTimeout(600);
      const dockButtonsCount = await page.locator('[data-testid="child.experience.dock"] button').count();
      assert.equal(dockButtonsCount, 4, `Child dock must have strictly 4 visual buttons, got ${dockButtonsCount}`);
      screenshots.push(await saveShot(page, 'v30_03_practice_mouth_4d.png'));

      const childText = await page.locator('main').innerText();
      assert.ok(!childText.includes('%'), 'Child surface must contain 0 % symbols');

      // Open V39 60fps Mouth Gym Warm-Up modal & capture screenshot
      const mouthGymTrigger = page.locator('[data-testid="child.practice.mouth-gym-trigger"]').first();
      if (await mouthGymTrigger.isVisible()) {
        await mouthGymTrigger.click();
        await page.locator('[data-testid="mouth-gym.root"]:not(.mouth-gym-compact)').first().waitFor({ state: 'visible', timeout: 8_000 });
        await page.waitForTimeout(350);
        await assertNoHorizontalOverflow(page, 'MouthGym @1440');
        screenshots.push(await saveShot(page, 'v39_17_mouth_gym_60fps.png'));
        await page.keyboard.press('Escape');
        await page.waitForTimeout(350);
      }

      // Open V40 Scaffolded Syllable Train Micro-Drill Sheet & capture screenshot
      const syllableTrainBtn = page.locator('[data-testid="child.practice.syllable-train-open"]').first();
      if (await syllableTrainBtn.isVisible()) {
        await syllableTrainBtn.click();
        const trainSheet = page.locator('[data-testid="syllable-train.sheet"]').first();
        await trainSheet.waitFor({ state: 'visible', timeout: 8_000 });
        await page.waitForTimeout(250);
        const initialInspectorText = await page
          .locator('[data-testid="syllable-train.inspector"]')
          .first()
          .innerText();
        assert.ok(
          !initialInspectorText.includes('Âm -N/-NG'),
          'Syllable train Toa 1 must not show polluted Âm -N/-NG badge',
        );
        const secondCar = page.locator('[data-testid="syllable-train.car-1"]').first();
        if (await secondCar.isVisible()) {
          await secondCar.click();
          await page.waitForTimeout(250);
        }
        await assertNoHorizontalOverflow(page, 'SyllableTrain @1440');
        const trainText = await trainSheet.innerText();
        assert.ok(!trainText.includes('%'), 'Syllable train sheet must contain 0 % symbols');
        screenshots.push(await saveShot(page, 'v40_19_syllable_train_drill.png'));
        await page.keyboard.press('Escape');
        await page.waitForTimeout(350);
      }

      // 5-Stage Map
      await page.locator('[data-testid="child.dock.adventure"]').click();
      await page.locator('[data-testid="child.adventure.map"]').waitFor({ state: 'visible', timeout: 10_000 });
      await page.waitForTimeout(350);
      screenshots.push(await saveShot(page, 'v30_04_5stage_map_4d.png'));

      // V41 Interactive Vietnamese Childhood Sticker Book
      const stickersDockBtn = page.locator('[data-testid="child.dock.stickers"]').first();
      if (await stickersDockBtn.isVisible()) {
        await stickersDockBtn.click();
        await page.locator('[data-testid="child.album.section"]').waitFor({ state: 'visible', timeout: 10_000 });
        const sticker02 = page.locator('[data-testid="child.album.sticker.sticker-02"]').first();
        if (await sticker02.isVisible()) {
          await sticker02.click();
          await page.waitForTimeout(250);
        }
        await assertNoHorizontalOverflow(page, 'StickerBook @1440');
        const albumText = await page.locator('[data-testid="child.album.section"]').innerText();
        assert.ok(!albumText.includes('%'), 'Sticker album must contain 0 % symbols');
        screenshots.push(await saveShot(page, 'v41_22_sticker_book_interactive.png'));
      }

      // Games Hub
      await page.locator('[data-testid="child.dock.games"]').click();
      await page.locator('[data-testid="game-hub-section"]').waitFor({ state: 'visible', timeout: 10_000 });
      await page.waitForTimeout(350);
      screenshots.push(await saveShot(page, 'v30_05_games_hub_4d.png'));

      // Start G1 (defaults to L0_DISCRIMINATION Đôi tai Nón Lá, mic OFF) -> verify 2 distinct object SVGs -> switch to L2 Two-Cloud stage
      await page.locator('[data-testid="start-game-G1"]').click();
      await page.locator('[data-testid="g1-ln-listening-round"]').waitFor({ state: 'visible', timeout: 10_000 });
      await page.waitForTimeout(450);
      const nImgSrc = await page.locator('[data-testid="ln-cloud-N"] img').getAttribute('src');
      const lImgSrc = await page.locator('[data-testid="ln-cloud-L"] img').getAttribute('src');
      assert.ok(nImgSrc && lImgSrc && nImgSrc !== lImgSrc, `Expected 2 distinct cloud images in L0, got ${nImgSrc} vs ${lImgSrc}`);
      assert.equal(nImgSrc.includes('island-stage1-mouth-4d'), false, `L0 N-cloud must use object illustration, got ${nImgSrc}`);
      screenshots.push(await saveShot(page, 'v35_14_g1_l0_listening.png'));

      await page.locator('[data-testid="g1-tier-L2_MINIMAL_PAIR"]').first().click();
      await page.locator('[data-testid="game-stage-G1"]').waitFor({ state: 'visible', timeout: 10_000 });
      await page.waitForTimeout(900);
      const playfieldBox = await page.locator('.sg-flight-playfield').boundingBox();
      const targetBox = await page.locator('.sg-flight-target').boundingBox();
      if (playfieldBox && targetBox) {
        const relRight = (targetBox.x - playfieldBox.x + targetBox.width) / playfieldBox.width;
        assert.ok(relRight < 0.6, `Expected .sg-flight-target to stay clear of right cloud lane (<0.60), got ${relRight.toFixed(2)}`);
      }
      screenshots.push(await saveShot(page, 'v30_06_game_g1_nonla_4d.png'));
      await page.locator('[data-testid="game-exit-btn"]').click();

      // G2
      await page.locator('[data-testid="start-game-G2"]').click();
      await page.locator('[data-testid="game-stage-G2"]').waitFor({ state: 'visible', timeout: 10_000 });
      await page.waitForTimeout(500);
      screenshots.push(await saveShot(page, 'v30_07_game_g2_crystal_4d.png'));
      await page.locator('[data-testid="game-exit-btn"]').click();

      // G3 (4-6yo pre-literate rhythm mode on Bé Mèo)
      await page.locator('[data-testid="start-game-G3"]').click();
      await page.locator('[data-testid="game-stage-G3"]').waitFor({ state: 'visible', timeout: 10_000 });
      await page.waitForTimeout(500);
      screenshots.push(await saveShot(page, 'v30_08_game_g3_story_4d.png'));
      await page.locator('[data-testid="game-exit-btn"]').click();

      // Switch to 7-8yo reader profile (Bé Hải Đăng) and verify V39 G3 Interactive Branching Storybook
      const childSelect = page.locator('select.header-child-pill').first();
      if (await childSelect.isVisible()) {
        await childSelect.selectOption({ label: 'Bé Hải Đăng' });
        await page.waitForTimeout(450);
        await page.locator('[data-testid="start-game-G3"]').click();
        await page.locator('[data-testid="game-stage-G3"]').waitFor({ state: 'visible', timeout: 10_000 });
        await page.locator('[data-testid="g3-branch-strip"]').waitFor({ state: 'visible', timeout: 8_000 });
        await page.waitForTimeout(500);
        await assertNoHorizontalOverflow(page, 'G3 Branching Story @1440');
        screenshots.push(await saveShot(page, 'v39_18_g3_branching_story.png'));
        await page.locator('[data-testid="game-exit-btn"]').click();
      }

      // Guardian Weekly L/N Card
      await page.goto(`${WEB_BASE}/workspace/guardian`, { waitUntil: 'networkidle' });
      const wsDemoParent = page.locator('[data-testid="workspace.auth.demo-parent"]').first();
      if (await wsDemoParent.isVisible()) {
        await wsDemoParent.click();
      }
      await page.locator('[data-testid="guardian.weekly-ln-card"]').waitFor({ state: 'visible', timeout: 15_000 });
      await page.waitForTimeout(500);
      const guardianText = await page.locator('main').innerText();
      assert.ok(!guardianText.includes('%'), 'Guardian workspace must contain 0 % symbols');
      screenshots.push(await saveShot(page, 'v35_13_guardian_ln_card.png'));

      // Navigate to Guardian Report -> V40 10-Group Phoneme Mastery Matrix
      const matrixJumpBtn = page.locator('[data-testid="guardian.weekly-ln-card.analytics-btn"]').first();
      if (await matrixJumpBtn.isVisible()) {
        await matrixJumpBtn.click();
        const matrixDetails = page.locator('details[data-testid="guardian.phoneme-matrix-10"]').first();
        await matrixDetails.waitFor({ state: 'visible', timeout: 10_000 });
        const isMatrixOpen = await matrixDetails.evaluate(el => (el as HTMLDetailsElement).open);
        if (!isMatrixOpen) {
          await page.locator('[data-testid="guardian.phoneme-matrix-summary"]').first().click();
          await page.waitForTimeout(200);
        }
        await matrixDetails.evaluate(el => el.scrollIntoView({ block: 'center' }));
        await page.waitForTimeout(350);
        await assertNoHorizontalOverflow(page, 'Guardian 10-Group Matrix @1440');
        const reportText = await page.locator('main').innerText();
        assert.ok(!reportText.includes('%'), 'Guardian 10-group matrix must contain 0 % symbols');
        screenshots.push(await saveShot(page, 'v40_20_guardian_phoneme_matrix_10.png'));
      }

      await famCtx.close();
    }

    // Admin Light + Dark
    {
      const adminCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'vi-VN' });
      const adminPage = await adminCtx.newPage();
      adminPage.on('pageerror', e => pageErrors.push(`admin: ${e.message}`));
      await adminPage.goto(`${WEB_BASE}/workspace/admin`, { waitUntil: 'networkidle' });
      await adminPage.locator('[data-testid="workspace.auth.demo-admin"]').click();
      await adminPage.locator('[data-testid="admin.console.root"]').waitFor({ state: 'visible', timeout: 15_000 });
      await adminPage.waitForTimeout(600);
      await assertNoHorizontalOverflow(adminPage, 'Admin Light');
      screenshots.push(await saveShot(adminPage, 'v30_09_admin_overview.png'));

      await adminPage.locator('[data-testid="admin.cms.tab.children"]').click();
      await adminPage.locator('[data-testid="admin.children.table"]').waitFor({ state: 'visible', timeout: 10_000 });
      await adminPage.locator('[data-testid^="admin.children.open-360."]').first().click();
      await adminPage.locator('[data-testid="admin.children.detail-360"]').waitFor({ state: 'visible', timeout: 10_000 });
      await adminPage.waitForTimeout(450);
      screenshots.push(await saveShot(adminPage, 'v30_10_admin_child_360.png'));

      const themeToggleBtn = adminPage.locator('[data-testid="workspace.theme-toggle"]').first();
      if (await themeToggleBtn.isVisible()) {
        await themeToggleBtn.click();
      }
      await adminPage.waitForTimeout(350);
      await assertNoHorizontalOverflow(adminPage, 'Admin Dark');
      screenshots.push(await saveShot(adminPage, 'v31_12_admin_dark_mode.png'));
      await adminCtx.close();
    }

    assert.deepEqual(pageErrors, [], `Unhandled browser pageerrors: ${pageErrors.join(' | ')}`);
    assert.deepEqual(server5xx, [], `Unexpected HTTP 5xx: ${server5xx.join(' | ')}`);
  } finally {
    await browser.close();
  }

  const outReport = resolve('docs/overnight/20261205/v35-ln-game-e2e-report.json');
  mkdirSync(resolve('docs/overnight/20261205'), { recursive: true });
  writeFileSync(
    outReport,
    JSON.stringify(
      {
        verifiedAt: new Date().toISOString(),
        status: 'PASS',
        approvedExercisesCount: allExercises.length,
        contrastiveProofs: {
          correctNo: {
            verdict: correctTurn.focusVerdict,
            starsDelta: correctTurn.starsDelta,
            margin: correctTurn.contrastMargin,
          },
          mispronouncedLoForNo: {
            verdict: misTurn.focusVerdict,
            starsDelta: misTurn.starsDelta,
            errorDirection: misTurn.errorDirection,
            margin: misTurn.contrastMargin,
          },
          voiceLabLonLaForNonLa: {
            verdict: vlMisJson.focusVerdict,
            errorDirection: vlMisJson.errorDirection,
            margin: vlMisJson.contrastMargin,
          },
        },
        screenshots,
        pageErrorsCount: 0,
        server5xxCount: 0,
      },
      null,
      2,
    ),
  );
  console.log(`[V35-E2E] ALL LIVE L/N GAME & CHROME SCREENSHOT GATES PASSED! Saved ${outReport}`);
}

main().catch(err => {
  console.error('[V35-E2E] FAILED:', err);
  process.exitCode = 1;
});
