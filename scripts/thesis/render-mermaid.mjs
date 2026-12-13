import fs from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import https from 'node:https';
import { chromium } from 'playwright-core';

const DEFAULT_CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const MERMAID_CDN_URL = 'https://cdn.jsdelivr.net/npm/mermaid@11.4.1/dist/mermaid.min.js';

function downloadBuffer(url) {
  return new Promise((resolveBuf, reject) => {
    https
      .get(url, res => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          downloadBuffer(res.headers.location).then(resolveBuf, reject);
          return;
        }
        if (res.statusCode !== 200) {
          reject(new Error(`HTTP ${res.statusCode} fetching ${url}`));
          return;
        }
        const chunks = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('end', () => resolveBuf(Buffer.concat(chunks)));
      })
      .on('error', reject);
  });
}

async function ensureMermaidBundle(cacheDir) {
  await mkdir(cacheDir, { recursive: true });
  const mermaidPath = resolve(cacheDir, 'mermaid.min.js');
  if (!fs.existsSync(mermaidPath) || fs.statSync(mermaidPath).size < 100_000) {
    const buf = await downloadBuffer(MERMAID_CDN_URL);
    await writeFile(mermaidPath, buf);
  }
  return mermaidPath;
}

async function main() {
  const specPath = process.argv[2];
  if (!specPath) {
    throw new Error('Usage: node scripts/thesis/render-mermaid.mjs <spec.json>');
  }
  const spec = JSON.parse(await readFile(specPath, 'utf8'));
  const cacheDir = resolve(spec.cacheDir || '.cache/thesis-diagrams');
  const mermaidJsPath = await ensureMermaidBundle(cacheDir);
  const items = Array.isArray(spec.items) ? spec.items : [];

  const chromePath = process.env.CHROME_PATH || DEFAULT_CHROME_PATH;
  const launchOpts = fs.existsSync(chromePath)
    ? { executablePath: chromePath, headless: true }
    : { channel: 'chrome', headless: true };

  const browser = await chromium.launch(launchOpts);
  const results = [];
  try {
    const context = await browser.newContext({
      viewport: { width: 1600, height: 1200 },
      deviceScaleFactor: 2.5,
    });
    const page = await context.newPage();
    await page.setContent(
      `<!doctype html>
<html lang="vi">
<head>
<meta charset="utf-8" />
<style>
  html, body {
    margin: 0;
    padding: 0;
    background: #ffffff;
    font-family: "Segoe UI", Arial, sans-serif;
  }
  #stage {
    display: inline-block;
    background: #ffffff;
    padding: 24px 32px;
    box-sizing: border-box;
  }
  #stage svg {
    display: block;
    max-width: none;
    height: auto;
  }
</style>
</head>
<body>
  <div id="stage"></div>
</body>
</html>`,
      { waitUntil: 'domcontentloaded' },
    );
    await page.addScriptTag({ path: mermaidJsPath });
    await page.evaluate(() => {
      // @ts-ignore
      window.mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'loose',
        theme: 'base',
        fontFamily: '"Segoe UI", Arial, sans-serif',
        flowchart: {
          useMaxWidth: false,
          htmlLabels: true,
          curve: 'basis',
          nodeSpacing: 38,
          rankSpacing: 46,
          padding: 14,
        },
        state: {
          useMaxWidth: false,
        },
        er: {
          useMaxWidth: false,
        },
        sequence: {
          actorMargin: 44,
          messageMargin: 32,
          boxMargin: 10,
          useMaxWidth: false,
        },
        themeVariables: {
          background: '#ffffff',
          primaryColor: '#eff6ff',
          primaryTextColor: '#0f172a',
          primaryBorderColor: '#1e40af',
          lineColor: '#334155',
          secondaryColor: '#f0fdfa',
          secondaryBorderColor: '#0d9488',
          secondaryTextColor: '#0f172a',
          tertiaryColor: '#f8fafc',
          tertiaryBorderColor: '#64748b',
          tertiaryTextColor: '#0f172a',
          noteBkgColor: '#fefce8',
          noteBorderColor: '#ca8a04',
          noteTextColor: '#1e293b',
          actorBkg: '#eff6ff',
          actorBorder: '#1e3a8a',
          actorTextColor: '#0f172a',
          fontSize: '14px',
        },
      });
    });

    for (let idx = 0; idx < items.length; idx += 1) {
      const item = items[idx];
      await mkdir(dirname(resolve(item.outPath)), { recursive: true });
      let dims;
      try {
        dims = await page.evaluate(
          async ({ renderId, code }) => {
            const stage = document.getElementById('stage');
            if (!stage) throw new Error('Missing #stage');
            stage.innerHTML = '';
            // @ts-ignore
            const rendered = await window.mermaid.render(renderId, code);
            stage.innerHTML = rendered.svg;
            await document.fonts.ready;
            const rect = stage.getBoundingClientRect();
            return {
              cssWidth: Math.ceil(rect.width),
              cssHeight: Math.ceil(rect.height),
            };
          },
          { renderId: `mmd_${idx}_${Date.now()}`, code: item.code },
        );
      } catch (err) {
        throw new Error(`Failed rendering diagram ${item.id}: ${err instanceof Error ? err.message : String(err)}`);
      }

      if (dims.cssHeight + 80 > 1200 || dims.cssWidth + 80 > 1600) {
        await page.setViewportSize({
          width: Math.max(1600, dims.cssWidth + 120),
          height: Math.max(1200, dims.cssHeight + 120),
        });
      }
      const locator = page.locator('#stage');
      await locator.screenshot({
        path: resolve(item.outPath),
        type: 'png',
        omitBackground: false,
      });
      results.push({
        id: item.id,
        outPath: resolve(item.outPath),
        cssWidth: dims.cssWidth,
        cssHeight: dims.cssHeight,
      });
    }
  } finally {
    await browser.close();
  }

  const resultPath = spec.resultPath ? resolve(spec.resultPath) : `${specPath}.out.json`;
  await writeFile(resultPath, JSON.stringify({ rendered: results }, null, 2), 'utf8');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
