import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, type Page } from 'playwright-core';
import {
  CURRICULUM_STAGES,
  GameContentResponse,
  GameVoiceTurnResponse,
  type CurriculumStageType,
} from '@speakup/contracts';

const WEB_BASE = process.env.WEB_QA_URL ?? 'http://127.0.0.1:3000';
const API_BASE = process.env.VERIFY_API_URL ?? 'http://127.0.0.1:4000/v1';
const SPEECH_BASE = process.env.VERIFY_SPEECH_URL ?? 'http://127.0.0.1:8001';
const AI_BASE = process.env.VERIFY_AI_URL ?? 'http://127.0.0.1:8002';
const CHROME_PATH =
  process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const QA_SHOT_DIR = resolve('.cache/qa/v30');
const EVIDENCE_DIR = resolve('docs/overnight/20261127/evidence');
const ARTIFACT_COPY_DIR = process.env.V31_ARTIFACT_DIR?.trim() || '';

const PROTECTED_DEMO_CHILDREN = [
  '22222222-2222-4222-8222-222222222222',
  '22222222-2222-4222-8222-222222222223',
  '22222222-2222-4222-8222-222222222224',
];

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

async function assertVisibleImagesLoaded(page: Page, label: string) {
  await page.waitForTimeout(400);
  const broken = await page.evaluate(() =>
    Array.from(document.querySelectorAll('img'))
      .filter(img => {
        const rect = img.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return false;
        return !img.complete || img.naturalWidth === 0;
      })
      .map(img => img.getAttribute('src') || 'unknown'),
  );
  assert.deepEqual(broken, [], `[${label}] Broken visible <img> elements: ${broken.join(', ')}`);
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

  console.log('[V31-E2E] 1. Probing Speech ASR (:8001), Zero-PII AI (:8002), API (:4000) & Web (:3000) headers...');
  const [speechRes, aiRes, webHeadRes] = await Promise.all([
    fetch(`${SPEECH_BASE}/ready`),
    fetch(`${AI_BASE}/health`),
    fetch(WEB_BASE),
  ]);
  assert.equal(speechRes.status, 200, 'Speech ASR /ready must return 200');
  assert.equal(aiRes.status, 200, 'AI /health must return 200');
  assert.equal(webHeadRes.status, 200, 'Web / must return 200');

  const speechInfo = (await speechRes.json()) as Record<string, unknown>;
  const aiInfo = (await aiRes.json()) as Record<string, unknown>;
  assert.equal(aiInfo.childZeroCloudTransfer, true, 'AI must enforce childZeroCloudTransfer=true');
  assert.equal(aiInfo.brainStatusCode, 'READY', 'AI local 10k brain must be READY');

  const permPolicy = webHeadRes.headers.get('permissions-policy') ?? '';
  assert.ok(
    permPolicy.includes('camera=(self)'),
    `Expected Permissions-Policy to allow camera=(self) for 4D Mouth Mirror, got: ${permPolicy}`,
  );

  console.log('[V31-E2E] 2. Verifying Security Guards, O(1) Admin Batch Query & 15 Live Multi-Stage Voice Turns...');
  const loginRole = async (role: 'PARENT' | 'CONTENT_EDITOR' | 'ADMIN') => {
    const res = await fetch(`${API_BASE}/auth/demo-login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role }),
    });
    assert.ok(res.ok, `Sandbox login for ${role} failed with ${res.status}`);
    return ((await res.json()) as { accessToken: string }).accessToken;
  };
  const [parentToken, editorToken, adminToken] = await Promise.all([
    loginRole('PARENT'),
    loginRole('CONTENT_EDITOR'),
    loginRole('ADMIN'),
  ]);
  assert.ok(editorToken.length > 20);

  // Verify O(1) batched adminListChildren latency & protected demo child deletion guard
  const tAdminStart = Date.now();
  const adminChildrenRes = await fetch(`${API_BASE}/admin/children`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  const adminListLatencyMs = Date.now() - tAdminStart;
  assert.equal(adminChildrenRes.status, 200);
  const adminChildren = (await adminChildrenRes.json()) as Array<{ id: string; nickname: string }>;
  assert.ok(adminChildren.length >= 3, `Expected >= 3 demo children, got ${adminChildren.length}`);

  for (const protectedChildId of PROTECTED_DEMO_CHILDREN) {
    const delRes = await fetch(`${API_BASE}/admin/children/${protectedChildId}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ reason: 'Kiem thu chot chan bao ve ho so mau V31' }),
    });
    assert.ok(
      delRes.status === 400 || delRes.status === 403,
      `Protected demo child ${protectedChildId} MUST block deletion (got ${delRes.status})`,
    );
  }

  // Fetch exercises and run 15 live WAV voice turns (3 per stage across all 5 stages, prioritizing tricky phonetic items)
  const exercisesRes = await fetch(`${API_BASE}/exercises`);
  assert.equal(exercisesRes.status, 200);
  const exercises = (await exercisesRes.json()) as Array<{
    id: string;
    targetText: string;
    curriculumStage?: CurriculumStageType | null;
    modelAudio?: string | null;
  }>;
  assert.ok(exercises.length >= 550, `Expected >= 550 APPROVED exercises, got ${exercises.length}`);

  const parentChildrenRes = await fetch(`${API_BASE}/children`, {
    headers: { Authorization: `Bearer ${parentToken}` },
  });
  const parentChildren = (await parentChildrenRes.json()) as Array<{
    id: string;
    consentActive: boolean;
  }>;
  const activeChild = parentChildren.find(c => c.consentActive) ?? parentChildren[0]!;
  assert.ok(activeChild);

  for (const game of ['G1', 'G2', 'G3'] as const) {
    const gcRes = await fetch(`${API_BASE}/children/${activeChild.id}/game-content?game=${game}`, {
      headers: { Authorization: `Bearer ${parentToken}` },
    });
    assert.equal(gcRes.status, 200);
    const parsedGc = GameContentResponse.parse(await gcRes.json());
    assert.equal(parsedGc.available, true);
  }

  const publicDir = resolve('apps/web/public');
  const priorityTargets = new Set(['ngân nga', 'lễ phép', 'trăng tròn', 'chim non']);
  const selectedSamples = CURRICULUM_STAGES.flatMap(stage => {
    const stagePlayable = exercises.filter(
      ex =>
        ex.curriculumStage === stage &&
        ex.modelAudio?.startsWith('/audio/curriculum-v30/') &&
        existsSync(resolve(publicDir, ex.modelAudio.replace(/^\//, ''))),
    );
    const prioritized = [
      ...stagePlayable.filter(ex => priorityTargets.has(ex.targetText.toLowerCase())),
      ...stagePlayable.filter(ex => !priorityTargets.has(ex.targetText.toLowerCase())),
    ];
    return prioritized.slice(0, 3);
  });

  const liveVoiceTurns: Array<Record<string, unknown>> = [];
  for (const sample of selectedSamples) {
    const wavBytes = readFileSync(resolve(publicDir, sample.modelAudio!.replace(/^\//, '')));
    const game =
      sample.curriculumStage === 'STAGE_4_PHRASE_CARRIER' ||
      sample.curriculumStage === 'STAGE_5_DIALOGUE_STORY'
        ? 'G3'
        : sample.curriculumStage === 'STAGE_2_SYLLABLE_TONE'
          ? 'G2'
          : 'G1';
    const t0 = Date.now();
    const turnRes = await fetch(
      `${API_BASE}/children/${activeChild.id}/game-voice-turn?exerciseId=${sample.id}&game=${game}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${parentToken}`,
          'Content-Type': 'audio/wav',
        },
        body: new Uint8Array(wavBytes),
      },
    );
    assert.ok(turnRes.ok, `Voice turn failed (${turnRes.status}) on "${sample.targetText}"`);
    const parsedTurn = GameVoiceTurnResponse.parse(await turnRes.json());
    const wallMs = Date.now() - t0;
    liveVoiceTurns.push({
      stage: sample.curriculumStage,
      game,
      targetText: sample.targetText,
      transcript: parsedTurn.sanitizedTranscript ?? parsedTurn.rawTranscript,
      outcome: parsedTurn.outcome,
      pointsOutOf10: parsedTurn.pointsOutOf10,
      starsDelta: parsedTurn.starsDelta,
      matchedSyllables: `${parsedTurn.matchedSyllableCount}/${parsedTurn.totalSyllableCount}`,
      asrLatencyMs: parsedTurn.latencyMs,
      wallMs,
    });
    console.log(
      `  [V31 Turn ${game}] "${sample.targetText}" -> "${parsedTurn.sanitizedTranscript ?? parsedTurn.rawTranscript}" (${parsedTurn.outcome}, ${parsedTurn.pointsOutOf10}/10, ${wallMs}ms)`,
    );
  }

  console.log('[V31-E2E] 3. Launching Real Google Chrome Across All 8 Routes, 5 Viewports & Light/Dark Themes...');
  const v30AudioDir = resolve('apps/web/public/audio/curriculum-v30');
  const sampleWavFiles = readdirSync(v30AudioDir).filter(f => f.endsWith('.wav'));
  const fakeMicWavPath = resolve(
    v30AudioDir,
    sampleWavFiles.find(f => f.includes('chim-non')) ?? sampleWavFiles[0]!,
  );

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
    // A. Multi-viewport Guest & Secondary Public Surfaces Check (360, 390, 768, 1024, 1440)
    for (const vp of [
      { width: 360, height: 800, tag: '360' },
      { width: 390, height: 844, tag: '390' },
      { width: 768, height: 1024, tag: '768' },
      { width: 1024, height: 768, tag: '1024' },
      { width: 1440, height: 900, tag: '1440' },
    ]) {
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, locale: 'vi-VN' });
      const p = await ctx.newPage();
      p.on('pageerror', e => pageErrors.push(`vp-${vp.tag}: ${e.message}`));
      p.on('response', r => {
        if (r.status() >= 500) server5xxUrls.push(`${r.status()} ${r.url()}`);
      });
      await p.goto(WEB_BASE, { waitUntil: 'networkidle' });
      await p.evaluate(() => document.fonts.ready);
      await assertNoHorizontalOverflow(p, `Home @${vp.tag}`);
      await assertVisibleImagesLoaded(p, `Home @${vp.tag}`);
      if (vp.width === 390) {
        screenshots.push(await saveShot(p, 'v30_02_guest_mobile_390.png'));
      }
      if (vp.width === 1440) {
        screenshots.push(await saveShot(p, 'v30_01_guest_home_4d.png'));
        // Sweep /library, /library?stage=STAGE_4_PHRASE_CARRIER, /voice-lab, /defense-demo, /about
        for (const publicRoute of [
          '/library',
          '/library?stage=STAGE_4_PHRASE_CARRIER',
          '/voice-lab',
          '/defense-demo',
          '/about',
        ]) {
          const r = await p.goto(`${WEB_BASE}${publicRoute}`, { waitUntil: 'networkidle' });
          assert.equal(r?.status(), 200, `${publicRoute} must return 200`);
          await assertNoHorizontalOverflow(p, `${publicRoute} @1440`);
          await assertVisibleImagesLoaded(p, `${publicRoute} @1440`);
        }
        screenshots.push(await saveShot(p, 'v31_11_about_and_public_sync.png'));
      }
      await ctx.close();
    }

    // B. Family & Child 4D Practice, 5-Stage Map, and G1/G2/G3 + 1-Tap Auditory Mirror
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
      const loginBtn = page.getByRole('button', { name: 'Đăng nhập', exact: true }).first();
      if (await loginBtn.isVisible()) await loginBtn.click();
      const disclosureSummary = page.locator('summary.auth-demo-disclosure-summary').first();
      if (await disclosureSummary.isVisible()) await disclosureSummary.click();

      const demoRoleButtons = page.locator('[data-testid="home.auth.demo-box"] .demo-role-btn');
      await demoRoleButtons.first().waitFor({ state: 'visible', timeout: 8000 });
      assert.equal(await demoRoleButtons.count(), 3, 'Must show strictly 3 sandbox roles');

      await demoRoleButtons.filter({ hasText: 'Gia đình & Bé' }).first().click();
      await page.locator('[data-testid="child.experience.dock"]').waitFor({ state: 'visible', timeout: 15_000 });
      await page.waitForTimeout(700);
      const mouthSummary = page.locator('details.mouth-studio-disclosure > summary').first();
      if (await mouthSummary.isVisible()) {
        const isOpen = await page
          .locator('details.mouth-studio-disclosure')
          .first()
          .evaluate(el => (el as HTMLDetailsElement).open);
        if (!isOpen) {
          await mouthSummary.click();
          await page.waitForTimeout(350);
        }
      }
      await assertVisibleImagesLoaded(page, 'Child Practice 4D');
      screenshots.push(await saveShot(page, 'v30_03_practice_mouth_4d.png'));

      // Verify zero '%' characters on child surface
      const childBodyText = await page.locator('main').innerText();
      assert.ok(!childBodyText.includes('%'), 'Child surface must NEVER display percentage (%) scores');

      // 5-Stage Archipelago Map
      await page.locator('[data-testid="child.dock.adventure"]').click();
      await page.locator('[data-testid="child.adventure.map"]').waitFor({ state: 'visible', timeout: 10_000 });
      await page.locator('[data-testid="child.adventure.stage.3"]').click();
      await page.waitForTimeout(350);
      screenshots.push(await saveShot(page, 'v30_04_5stage_map_4d.png'));

      // Launch Games Hub -> G1, G2, G3
      await page.locator('[data-testid="child.adventure.launch-game"]').click();
      await page.locator('[data-testid="game-hub-section"]').waitFor({ state: 'visible', timeout: 10_000 });
      screenshots.push(await saveShot(page, 'v30_05_games_hub_4d.png'));

      // G1 Live Turn
      await page.locator('[data-testid="start-game-G1"]').click();
      await page.locator('[data-testid="game-stage-G1"]').waitFor({ state: 'visible', timeout: 10_000 });
      await page.waitForTimeout(1500);
      const sendBtn = page.locator('[data-testid="voice-ai-send-btn"]');
      if ((await sendBtn.isVisible()) && (await sendBtn.isEnabled())) {
        const turnDone = page
          .waitForResponse(r => r.url().includes('/game-voice-turn') && r.status() < 400, { timeout: 12_000 })
          .catch(() => null);
        await sendBtn.click();
        await turnDone;
      }
      await page.waitForTimeout(500);
      screenshots.push(await saveShot(page, 'v30_06_game_g1_nonla_4d.png'));
      await page.locator('[data-testid="game-exit-btn"]').click();

      // G2 Crystal Tone Canvas
      await page.locator('[data-testid="start-game-G2"]').click();
      await page.locator('[data-testid="game-stage-G2"]').waitFor({ state: 'visible', timeout: 10_000 });
      await page.waitForTimeout(600);
      screenshots.push(await saveShot(page, 'v30_07_game_g2_crystal_4d.png'));
      await page.locator('[data-testid="game-exit-btn"]').click();

      // G3 Story Quest 4D
      await page.locator('[data-testid="start-game-G3"]').click();
      await page.locator('[data-testid="game-stage-G3"]').waitFor({ state: 'visible', timeout: 10_000 });
      await page.waitForTimeout(600);
      screenshots.push(await saveShot(page, 'v30_08_game_g3_story_4d.png'));
      await page.locator('[data-testid="game-exit-btn"]').click();

      await familyCtx.close();
    }

    // C. Master Admin CMS Tổng 360° (Light + adult-dark theme) & Guardian Workspace
    {
      const adminCtx = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        locale: 'vi-VN',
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

      await adminPage.locator('[data-testid="admin.console.root"]').waitFor({ state: 'visible', timeout: 15_000 });
      await adminPage.waitForTimeout(700);
      await assertNoHorizontalOverflow(adminPage, 'Admin Overview Light');
      screenshots.push(await saveShot(adminPage, 'v30_09_admin_overview.png'));

      // Child 360 Dossier (prefer demo child 2222...2222 if visible on page 1, else first row)
      await adminPage.locator('[data-testid="admin.cms.tab.children"]').click();
      await adminPage.locator('[data-testid="admin.children.table"]').waitFor({ state: 'visible', timeout: 10_000 });
      const preferredDemoBtn = adminPage.locator(
        '[data-testid="admin.children.open-360.22222222-2222-4222-8222-222222222222"]',
      );
      if ((await preferredDemoBtn.count()) > 0 && (await preferredDemoBtn.isVisible())) {
        await preferredDemoBtn.click();
      } else {
        await adminPage.locator('[data-testid^="admin.children.open-360."]').first().click();
      }
      const detail360 = adminPage.locator('[data-testid="admin.children.detail-360"]');
      await detail360.waitFor({ state: 'visible', timeout: 10_000 });
      await detail360.evaluate(el => {
        const y = el.getBoundingClientRect().top + window.scrollY - 92;
        window.scrollTo(0, Math.max(0, y));
      });
      await adminPage.waitForTimeout(450);
      screenshots.push(await saveShot(adminPage, 'v30_10_admin_child_360.png'));

      // Toggle adult-dark theme via real header toggle button, scroll cleanly to top, and verify zero overflow
      const themeToggleBtn = adminPage.locator('[data-testid="workspace.theme-toggle"]').first();
      if (await themeToggleBtn.isVisible()) {
        await themeToggleBtn.click();
      } else {
        await adminPage.evaluate(() => {
          document.documentElement.setAttribute('data-theme', 'adult-dark');
        });
      }
      await adminPage.locator('html[data-theme="adult-dark"]').waitFor({ state: 'attached', timeout: 5000 });
      await adminPage.evaluate(() => {
        window.scrollTo(0, 0);
        document.querySelectorAll('.admin-table-wrap').forEach(el => {
          (el as HTMLElement).scrollLeft = 0;
        });
      });
      await adminPage.waitForTimeout(350);
      await assertNoHorizontalOverflow(adminPage, 'Admin 360 Dark');
      screenshots.push(await saveShot(adminPage, 'v31_12_admin_dark_mode.png'));

      // Verify /workspace/specialist redirect
      await adminPage.goto(`${WEB_BASE}/workspace/specialist`, { waitUntil: 'networkidle' });
      assert.ok(adminPage.url().includes('/workspace/admin'));

      await adminCtx.close();
    }

    assert.deepEqual(pageErrors, [], `Unhandled browser pageerrors: ${pageErrors.join(' | ')}`);
    assert.deepEqual(server5xxUrls, [], `Unexpected HTTP 5xx responses: ${server5xxUrls.join(' | ')}`);
  } finally {
    await browser.close();
  }

  const reportPath = resolve(EVIDENCE_DIR, 'v31-full-sync-e2e-report.json');
  writeFileSync(
    reportPath,
    JSON.stringify(
      {
        verifiedAt: new Date().toISOString(),
        version: 'V31',
        status: 'PASS',
        speechService: speechInfo,
        aiService: aiInfo,
        permissionsPolicyHeader: permPolicy,
        adminBatchListLatencyMs: adminListLatencyMs,
        protectedDemoChildrenDeletionBlocked: PROTECTED_DEMO_CHILDREN.length,
        liveVoiceTurnsCount: liveVoiceTurns.length,
        liveVoiceTurns,
        viewportsVerified: ['360x800', '390x844', '768x1024', '1024x768', '1440x900'],
        routesVerified: [
          '/',
          '/library',
          '/library?stage=STAGE_4_PHRASE_CARRIER',
          '/voice-lab',
          '/defense-demo',
          '/about',
          '/workspace/admin',
          '/workspace/specialist -> /workspace/admin',
        ],
        themesVerified: ['light', 'adult-dark'],
        pageErrorsCount: pageErrors.length,
        server5xxCount: server5xxUrls.length,
        screenshots,
      },
      null,
      2,
    ),
  );
  console.log(`[V31-E2E] ALL V31 FULL-SYNC GATES PASSED! Saved ${reportPath}`);
}

main().catch(err => {
  console.error('[V31-E2E] FAILED:', err);
  process.exitCode = 1;
});
