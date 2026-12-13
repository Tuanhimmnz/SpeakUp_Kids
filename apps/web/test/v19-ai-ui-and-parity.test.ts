import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { scanTextForForbiddenUiTerms } from '@speakup/contracts';
import { WeeklySummaryBox } from '../app/components/ui-kit';
import { AdminConsole } from '../app/_ui/admin-console';
import { inferSmartLibraryFiltersLocal, resolveCanonicalTopicFromAi } from '../app/_ui/vietnamese-voice-catalog';
import { VoiceLibraryShowcase } from '../app/library/page';

(globalThis as Record<string, unknown>).React = React;

const EMOJI_RX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu;

function stripHtmlTags(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

test('V19-01: WeeklySummaryBox exposes local AI summary button, provenance badge, zero % and zero forbidden terms', () => {
  const html = renderToStaticMarkup(
    React.createElement(WeeklySummaryBox, {
      summaryText: 'Tuần qua bé hoàn thành 3 trên 4 phiên đặt lịch, có 12 trên 15 lượt khớp.',
      ruleVersion: 'progress-effective-v1',
      aiGenerated: true,
      onRequestAiSummary: () => {},
      aiMetaLabel: 'speakup-vi-10k-brain-v1 · PASS_NEURAL_LOCAL',
    }),
  );

  assert.equal(html.includes('data-testid="guardian.report.ai-summary-btn"'), true);
  assert.equal(html.includes('data-testid="guardian.report.ai-summary-meta"'), true);
  assert.equal(html.includes('Do AI tạo'), true);
  assert.equal(html.includes('Có thể chưa chính xác'), true);
  assert.equal(EMOJI_RX.test(html), false);
  const plain = stripHtmlTags(html);
  assert.equal(plain.includes('%'), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(plain), []);
});

test('V19-02: AdminConsole Content Studio wires AI Content Draft box inside closed create-details without forbidden terms', () => {
  const html = renderToStaticMarkup(
    React.createElement(AdminConsole, {
      userRole: 'CONTENT_EDITOR',
      busy: false,
      activeSection: 'catalog',
      contentQueue: [],
      contentTotalCount: 0,
      sampleBatches: [],
      adminExercises: [],
      emailLogs: [],
      adminUsers: [],
      opsMetrics: null,
      auditEvents: [],
      onFilterQueue: () => {},
      onDecideContentItem: () => {},
      onBulkDecideContentItems: () => {},
      onSubmitSampleBatch: () => {},
      onChangeExerciseStatus: () => {},
      onCreateAdminExercise: () => true,
      onGenerateAiContentDraft: async () => ({
        items: [],
        totalItems: 0,
        flaggedCount: 0,
        aiEnabled: true,
        aiBadge: 'Do AI tạo' as const,
        disclaimer: 'Có thể chưa chính xác' as const,
        provenance: {
          kind: 'local-10k-brain',
          modelId: 'speakup-vi-10k-brain-v1',
          modelRevision: 'be1ab3d098a27af0c2bd61e5ab394e2396db8ea7',
          templateVersion: 'v19-test',
          seed: 42,
          inputHash: 'a'.repeat(64),
          outputHash: 'b'.repeat(64),
          validatorResult: 'PASS' as const,
        },
      }),
    }),
  );

  assert.equal(html.includes('data-testid="admin.catalog.ai-draft-box"'), true);
  assert.equal(html.includes('data-testid="admin.catalog.ai-draft-btn"'), true);
  assert.equal(EMOJI_RX.test(html), false);
  const plain = stripHtmlTags(html);
  assert.equal(plain.includes('%'), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(plain), []);
});

test('V19-03: /library exposes Smart Filter trigger and inferSmartLibraryFiltersLocal parses topic, unit, and phonological pair cleanly', () => {
  const weather = inferSmartLibraryFiltersLocal('luyen tu don chu de thoi tiet');
  assert.equal(weather.topic, 'thời tiết');
  assert.equal(weather.contentUnit, 'WORD');
  assert.equal(weather.pairGroup, null);

  const pairQuery = inferSmartLibraryFiltersLocal('cặp l/n đồ ăn cụm từ');
  assert.equal(pairQuery.topic, 'thức ăn');
  assert.equal(pairQuery.contentUnit, 'PHRASE');
  assert.equal(pairQuery.pairGroup, 'l/n');

  const coTheWeather = inferSmartLibraryFiltersLocal('tìm bài có thể luyện thời tiết');
  assert.equal(coTheWeather.topic, 'thời tiết');
  assert.equal(resolveCanonicalTopicFromAi('weather'), 'thời tiết');
  assert.equal(resolveCanonicalTopicFromAi('school-supply'), 'đồ dùng học tập');

  const html = renderToStaticMarkup(
    React.createElement(VoiceLibraryShowcase, {
      initialExercises: [],
      autoFetch: false,
    }),
  );
  assert.equal(html.includes('data-testid="library.smart-filter.btn"'), true);
  assert.equal(EMOJI_RX.test(html), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(stripHtmlTags(html)), []);
});

test('V19-04: Web AI client calls never attach child PII fields and AdultWorkspaceView Cmd+K AI hook stays clean', () => {
  const workspaceSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'apps/web/app/_ui/adult-workspace-view.tsx'),
    'utf8',
  );
  const guardianSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'apps/web/app/_ui/guardian-dashboard.tsx'),
    'utf8',
  );

  assert.equal(workspaceSrc.includes('data-testid="workspace.cmdk.ask-ai"'), true);
  assert.equal(workspaceSrc.includes('data-testid="workspace.cmdk.ai-answer"'), true);
  assert.equal(workspaceSrc.includes("/ai/weekly-summary"), true);
  assert.equal(workspaceSrc.includes("/ai/content-draft"), true);
  assert.equal(workspaceSrc.includes("/ai/help"), true);

  // Extract handleRequestAiWeeklySummary payload to verify zero childId/nickname leaks into /v1/ai/weekly-summary
  const weeklyMatch = guardianSrc.match(/onRequestAiWeeklySummary\(\{([\s\S]*?)\}\)/);
  assert.ok(weeklyMatch, 'onRequestAiWeeklySummary call block must exist');
  assert.equal(/\b(childId|nickname|email|transcript|audio)\b/.test(weeklyMatch[1] ?? ''), false);
});
