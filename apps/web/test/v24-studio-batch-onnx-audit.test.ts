import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

(globalThis as { React?: typeof React }).React = React;

import { VoiceSampleListResponse, scanTextForForbiddenUiTerms } from '@speakup/contracts';
import { VoiceSampleStudio } from '../app/quan-tri/thu-mau/voice-sample-studio';
import { synthesize16kMonoWavBytes } from '../app/quan-tri/thu-mau/wav-16k-recorder';
import {
  MAX_STUDIO_SESSION_CLIPS,
  appendStudioSessionTake,
  buildStudioSessionTake,
  runStudioBatchOnnxAudit,
} from '../app/quan-tri/thu-mau/wav-quality-precheck';

const REPO_ROOT = process.cwd();
const STUDIO_DIR = path.resolve(REPO_ROOT, 'apps', 'web', 'app', 'quan-tri', 'thu-mau');
const EMOJI_RX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu;

function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

test('V24-WEB-01: Studio session take queue caps at 32 clips, deduplicates sampleId, and runStudioBatchOnnxAudit detects misread target/foil takes sequentially', async () => {
  const wavBytes = synthesize16kMonoWavBytes({ durationSeconds: 0.55, amplitude: 0.35 });
  const wavBlob = new Blob([wavBytes.buffer as ArrayBuffer], { type: 'audio/wav' });

  // 1. Expected/contrast mapping for standard ("dung") vs variant ("ngong:l") takes
  const takeDung = buildStudioSessionTake({
    sampleId: 'sample-01',
    speakerId: 'nguoidoc_01',
    pairId: 'wp-001',
    targetWord: 'nón',
    foilWord: 'lón',
    pairGroup: 'l/n',
    kind: 'dung',
    wavBlob,
  });
  assert.equal(takeDung.expectedSpoken, 'nón');
  assert.equal(takeDung.contrastSpoken, 'lón');

  const takeVariant = buildStudioSessionTake({
    sampleId: 'sample-02',
    speakerId: 'nguoidoc_01',
    pairId: 'wp-002',
    targetWord: 'lúa',
    foilWord: 'núa',
    pairGroup: 'l/n',
    kind: 'ngong:n',
    wavBlob,
  });
  assert.equal(takeVariant.expectedSpoken, 'núa');
  assert.equal(takeVariant.contrastSpoken, 'lúa');

  // 2. Bounded RAM queue (<= 32) and sampleId deduplication
  let queue = appendStudioSessionTake([], takeDung);
  queue = appendStudioSessionTake(queue, takeVariant);
  queue = appendStudioSessionTake(queue, { ...takeDung, speakerId: 'nguoidoc_updated' });
  assert.equal(queue.length, 2);
  assert.equal(queue[1]!.speakerId, 'nguoidoc_updated');

  for (let i = 0; i < 45; i += 1) {
    queue = appendStudioSessionTake(
      queue,
      buildStudioSessionTake({
        sampleId: `bulk-${i}`,
        speakerId: 'nguoidoc_02',
        pairId: 'wp-003',
        targetWord: 'sao',
        foilWord: 'xao',
        pairGroup: 's/x',
        kind: 'dung',
        wavBlob,
      }),
    );
  }
  assert.equal(queue.length, MAX_STUDIO_SESSION_CLIPS);

  // 3. Batch ONNX audit flags misread take while passing orthography-equivalent & matching takes
  const takeTone = buildStudioSessionTake({
    sampleId: 'sample-03',
    speakerId: 'nguoidoc_03',
    pairId: 'wp-076',
    targetWord: 'hoà bình',
    foilWord: 'hoà mình',
    pairGroup: 'tone',
    kind: 'dung',
    wavBlob,
  });

  const observedTargets: string[] = [];
  const auditMixed = await runStudioBatchOnnxAudit({
    apiBaseUrl: 'http://localhost:4000/v1',
    authToken: 'admin-jwt',
    takes: [takeDung, takeVariant, takeTone],
    fetchImpl: (async (_url: RequestInfo | URL, init?: RequestInit) => {
      const hdrs = (init?.headers ?? {}) as Record<string, string>;
      const target = decodeURIComponent(hdrs['X-Target-Text'] ?? '');
      observedTargets.push(target);
      if (target === 'núa') {
        // Simulate speaker accidentally reading "lúa" instead of expected variant "núa"
        return new Response(
          JSON.stringify({ normalizedTranscript: 'lúa', matchedSide: 'CONTRAST' }),
          { status: 200 },
        );
      }
      if (target === 'hòa bình') {
        return new Response(
          JSON.stringify({ normalizedTranscript: 'hòa bình', matchedSide: 'PRIMARY' }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({ normalizedTranscript: 'nón', matchedSide: 'PRIMARY' }),
        { status: 200 },
      );
    }) as typeof fetch,
  });

  assert.deepEqual(observedTargets, ['nón', 'núa', 'hòa bình']);
  assert.equal(auditMixed.totalChecked, 3);
  assert.equal(auditMixed.consistentCount, 2);
  assert.equal(auditMixed.flaggedCount, 1);
  assert.equal(auditMixed.items[0]!.consistent, true);
  assert.equal(auditMixed.items[1]!.consistent, false);
  assert.equal(auditMixed.items[2]!.consistent, true);
  assert.equal(auditMixed.summaryVi.includes('%'), false);
  assert.equal(EMOJI_RX.test(auditMixed.summaryVi), false);

  // 4. Clean 100% consistent session + transient error resilience
  const auditClean = await runStudioBatchOnnxAudit({
    apiBaseUrl: 'http://localhost:4000/v1',
    takes: [takeDung],
    fetchImpl: (async () =>
      new Response(JSON.stringify({ normalizedTranscript: 'nón', matchedSide: 'PRIMARY' }), {
        status: 200,
      })) as typeof fetch,
  });
  assert.equal(auditClean.flaggedCount, 0);
  assert.equal(auditClean.consistentCount, 1);
  assert.equal(auditClean.summaryVi.includes('tất cả khớp nhãn đọc'), true);

  const auditNetworkBlip = await runStudioBatchOnnxAudit({
    apiBaseUrl: 'http://localhost:4000/v1',
    takes: [takeDung],
    fetchImpl: (async () => new Response('busy', { status: 503 })) as typeof fetch,
  });
  assert.equal(auditNetworkBlip.totalChecked, 1);
  assert.equal(auditNetworkBlip.flaggedCount, 1);
  assert.equal(auditNetworkBlip.items[0]!.consistent, false);
});

test('V24-WEB-02: VoiceSampleStudio SSR renders thu-mau.batch-verify-btn (disabled at 0, enabled with session takes) and thu-mau.batch-verify-summary with 1-click revisit buttons', async () => {
  const wavBytes = synthesize16kMonoWavBytes({ durationSeconds: 0.55, amplitude: 0.35 });
  const wavBlob = new Blob([wavBytes.buffer as ArrayBuffer], { type: 'audio/wav' });
  const sampleList = VoiceSampleListResponse.parse({
    totalCount: 2,
    uploadedAudioCount: 2,
    speakerCount: 1,
    bySpeaker: { nguoidoc_01: 2 },
    byPairGroup: { 'l/n': 2 },
    byKind: { dung: 1, 'ngong:n': 1 },
    items: [],
  });

  // 1. Empty session: button visible and disabled
  const emptyHtml = renderToStaticMarkup(
    React.createElement(VoiceSampleStudio, {
      initialToken: 'admin-token',
      initialUser: { userId: '99999999-9999-4999-8999-999999999999', role: 'ADMIN' },
      initialSampleList: sampleList,
      autoFetch: false,
    }),
  );
  assert.equal(emptyHtml.includes('data-testid="thu-mau.batch-verify-btn"'), true);
  assert.equal(emptyHtml.includes('Hậu kiểm ONNX phiên (0)'), true);
  assert.match(
    emptyHtml,
    /<button(?=[^>]*\bdisabled(?:=""|(?=[\s>])))[^>]*data-testid="thu-mau\.batch-verify-btn"/,
  );

  // 2. Populated session + batch audit summary with 1 flagged misread clip
  const take1 = buildStudioSessionTake({
    sampleId: 's-1',
    speakerId: 'nguoidoc_01',
    pairId: 'wp-001',
    targetWord: 'nón',
    foilWord: 'lón',
    pairGroup: 'l/n',
    kind: 'dung',
    wavBlob,
  });
  const take2 = buildStudioSessionTake({
    sampleId: 's-2',
    speakerId: 'nguoidoc_01',
    pairId: 'wp-002',
    targetWord: 'lúa',
    foilWord: 'núa',
    pairGroup: 'l/n',
    kind: 'ngong:n',
    wavBlob,
  });
  const precomputedAudit = await runStudioBatchOnnxAudit({
    apiBaseUrl: 'http://localhost:4000/v1',
    takes: [take1, take2],
    fetchImpl: (async (_url: RequestInfo | URL, init?: RequestInit) => {
      const hdrs = (init?.headers ?? {}) as Record<string, string>;
      const target = decodeURIComponent(hdrs['X-Target-Text'] ?? '');
      return new Response(
        JSON.stringify({
          normalizedTranscript: target === 'nón' ? 'nón' : 'lúa',
          matchedSide: target === 'nón' ? 'PRIMARY' : 'CONTRAST',
        }),
        { status: 200 },
      );
    }) as typeof fetch,
  });

  const auditedHtml = renderToStaticMarkup(
    React.createElement(VoiceSampleStudio, {
      initialToken: 'admin-token',
      initialUser: { userId: '99999999-9999-4999-8999-999999999999', role: 'ADMIN' },
      initialSampleList: sampleList,
      initialSessionTakes: [take1, take2],
      initialBatchAudit: precomputedAudit,
      autoFetch: false,
    }),
  );
  const auditedPlain = stripHtml(auditedHtml);

  assert.equal(auditedHtml.includes('Hậu kiểm ONNX phiên (2)'), true);
  assert.doesNotMatch(
    auditedHtml,
    /<button(?=[^>]*\bdisabled(?:=""|(?=[\s>])))[^>]*data-testid="thu-mau\.batch-verify-btn"/,
  );
  assert.equal(auditedHtml.includes('data-testid="thu-mau.batch-verify-summary"'), true);
  assert.equal(auditedHtml.includes('data-testid="thu-mau.batch-flagged-items"'), true);
  assert.equal(auditedHtml.includes('data-testid="thu-mau.batch-revisit.wp-002"'), true);
  assert.equal(auditedPlain.includes('Cần rà soát 1 mẫu'), true);
  assert.equal(auditedHtml.includes('%'), false);
  assert.equal(EMOJI_RX.test(auditedPlain), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(auditedPlain), []);
});

test('V24-WEB-03: quan-tri/thu-mau/* enforces < 350 line cap (voice-sample-studio.tsx < 330), 0 %, 0 emojis, and 100% bidirectional CSS <-> JSX selector parity', () => {
  const entries = fs.readdirSync(STUDIO_DIR);
  const cssText = fs.readFileSync(path.join(STUDIO_DIR, 'thu-mau.css'), 'utf8');

  assert.equal(cssText.includes('!important'), false);
  assert.equal(/:root\s*\{/.test(cssText), false);
  assert.equal(/display\s*:\s*none/i.test(cssText), false);

  for (const name of entries) {
    const text = fs.readFileSync(path.join(STUDIO_DIR, name), 'utf8');
    const lines = text.split(/\r?\n/).length;
    assert.ok(lines < 350, `Expected quan-tri/thu-mau/${name} < 350 lines, got ${lines}`);
    assert.equal(text.includes('%'), false, `Expected 0 '%' in quan-tri/thu-mau/${name}`);
    if (name === 'voice-sample-studio.tsx') {
      assert.ok(lines < 330, `Expected voice-sample-studio.tsx < 330 lines, got ${lines}`);
    }
    if (name.endsWith('.ts') || name.endsWith('.tsx')) {
      assert.equal(EMOJI_RX.test(text), false, `Expected 0 emojis in quan-tri/thu-mau/${name}`);
    }
  }

  const cssClean = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
  const cssClasses = new Set<string>();
  for (const m of cssClean.matchAll(/(?<![0-9])\.([a-zA-Z_][a-zA-Z0-9_-]*)/g)) {
    if (m[1]) cssClasses.add(m[1]);
  }

  const jsxClasses = new Set<string>();
  for (const name of entries.filter(n => n.endsWith('.tsx'))) {
    const src = fs.readFileSync(path.join(STUDIO_DIR, name), 'utf8');
    for (const m of src.matchAll(/className\s*=\s*['"]([^'"]+)['"]/g)) {
      for (const tok of (m[1] ?? '').trim().split(/\s+/)) {
        if (tok) jsxClasses.add(tok);
      }
    }
    for (const m of src.matchAll(/className\s*=\s*\{([\s\S]*?)\}/g)) {
      const expr = (m[1] ?? '').replace(/[!=]==?\s*['"][^'"]*['"]/g, '');
      for (const sm of expr.matchAll(/['"]((?:ph|tm)-[a-z0-9_\s-]+)['"]/g)) {
        for (const tok of (sm[1] ?? '').trim().split(/\s+/)) {
          if (tok) jsxClasses.add(tok);
        }
      }
    }
  }

  for (const cls of cssClasses) {
    assert.equal(jsxClasses.has(cls), true, `Unused CSS selector .${cls} in thu-mau.css`);
  }
  for (const cls of jsxClasses) {
    assert.equal(cssClasses.has(cls), true, `Missing CSS selector .${cls} in thu-mau.css`);
  }
});
