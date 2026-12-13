import { readdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';

const ITEMS_DIR = resolve('apps/web/public/illustrations/items');

function resolveChromePath(): string {
  const candidates = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ].filter((p): p is string => Boolean(p));
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error('Could not find Chrome/Edge executable for SVG->PNG rasterization');
}

async function main() {
  const entries = (await readdir(ITEMS_DIR))
    .filter(name => name.endsWith('.svg'))
    .sort((a, b) => a.localeCompare(b));

  if (entries.length === 0) {
    throw new Error(`No SVG files found in ${ITEMS_DIR}`);
  }

  const browser = await chromium.launch({
    executablePath: resolveChromePath(),
    headless: true,
  });

  try {
    const concurrency = 8;
    let nextIdx = 0;
    let renderedCount = 0;

    const workers = Array.from({ length: concurrency }, async () => {
      const context = await browser.newContext({
        viewport: { width: 240, height: 240 },
        deviceScaleFactor: 1,
      });
      const page = await context.newPage();

      while (true) {
        const current = nextIdx++;
        if (current >= entries.length) break;
        const svgName = entries[current]!;
        const svgPath = join(ITEMS_DIR, svgName);
        const pngPath = join(ITEMS_DIR, svgName.replace(/\.svg$/i, '.png'));
        const rawSvg = await readFile(svgPath, 'utf8');
        if (/<text\b|<tspan\b/i.test(rawSvg)) {
          throw new Error(`SVG_CONTAINS_TEXT_LABEL: ${svgName}`);
        }
        await page.setContent(
          `<!doctype html><html><head><style>*{margin:0;padding:0;box-sizing:border-box}html,body{width:240px;height:240px;overflow:hidden;background:transparent}svg{display:block;width:240px;height:240px}</style></head><body>${rawSvg}</body></html>`,
          { waitUntil: 'load' },
        );
        const pngBytes = await page.screenshot({
          type: 'png',
          omitBackground: true,
          clip: { x: 0, y: 0, width: 240, height: 240 },
        });
        await writeFile(pngPath, pngBytes);
        renderedCount++;
      }

      await context.close();
    });

    await Promise.all(workers);
    console.log(`Rendered ${renderedCount}/${entries.length} item PNG illustrations in ${ITEMS_DIR}`);
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});

