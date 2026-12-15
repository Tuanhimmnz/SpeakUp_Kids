import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

(globalThis as { React?: typeof React }).React = React;

import {
  ChildResponse,
  DailyPathResponse,
  ProgressReportResponse,
  VoiceSampleListResponse,
  scanTextForForbiddenUiTerms,
} from '@speakup/contracts';
import {
  buildPhonemeRows,
  buildSevenDayPracticeBars,
  buildWeeklyHabitAndMemorySummary,
} from '../app/phu-huynh/guardian-overview-helpers';
import { GuardianOverviewView } from '../app/phu-huynh/guardian-overview-view';
import {
  filterVoiceSampleItemsBySpeaker,
  resolveNextAutoAdvancePairId,
} from '../app/quan-tri/thu-mau/voice-sample-dataset-panel';
import { VoiceSampleStudio } from '../app/quan-tri/thu-mau/voice-sample-studio';
import { NORTHERN_WORD_PAIRS_100 } from '../app/quan-tri/thu-mau/word-pairs-catalog';

const REPO_ROOT = process.cwd();
const APP_DIR = path.resolve(REPO_ROOT, 'apps', 'web', 'app');
const EMOJI_RX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu;
const CHILD_ID = '11111111-1111-4111-8111-111111111111';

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

function makeDailyPath(profile: 'NORTH_STANDARD' | 'ETHNIC_MINORITY') {
  return DailyPathResponse.parse({
    childId: CHILD_ID,
    learnerProfile: profile,
    day: '2026-11-10',
    dailyGoalMinutes: 10,
    todayMinutes: 8,
    todayXp: 50,
    goalMet: false,
    streakDays: 5,
    streakFreezes: 1,
    freezeUsedRecently: false,
    dueReviewCount: 3,
    units: [
      {
        unitId: 'unit-ln-1',
        pairGroup: 'l/n',
        title: 'Phân biệt L và N',
        subtitle: 'Nón lá và bông lúa',
        lessonsTotal: 5,
        lessonsCompleted: 5,
        masteryLevel: 'STEADY',
        unlocked: true,
      },
      {
        unitId: 'unit-sx-1',
        pairGroup: 's/x',
        title: 'Phân biệt S và X',
        subtitle: 'Ngôi sao và gói xôi',
        lessonsTotal: 5,
        lessonsCompleted: 3,
        masteryLevel: 'GROWING',
        unlocked: true,
      },
    ],
    todayLesson: {
      unitId: 'unit-sx-1',
      lessonTitle: 'Luyện cặp âm S / X',
      turns: [],
    },
    ethnicMinorityBreakdown:
      profile === 'ETHNIC_MINORITY'
        ? {
            toneMastery: 'GROWING',
            finalConsonantMastery: 'STEADY',
            toneSteadyCount: 2,
            finalConsonantSteadyCount: 4,
            toneEvaluatedCount: 7,
            finalConsonantEvaluatedCount: 9,
          }
        : null,
  });
}

function makeReport() {
  return ProgressReportResponse.parse({
    generatedAt: '2026-11-10T08:00:00.000Z',
    window: {
      from: '2026-10-27',
      to: '2026-11-10',
      startUtc: '2026-10-26T17:00:00.000Z',
      endUtc: '2026-11-10T16:59:59.000Z',
      timeZone: 'Asia/Ho_Chi_Minh',
      days: 15,
      cohort: 'sessions-started-in-window',
      dataEpoch: 1,
    },
    ruleVersion: 'progress-effective-v1',
    evaluationRuleVersion: 'transcript-exact-v1',
    calibrated: false,
    totals: {
      sessions: 6,
      observedAttempts: 16,
      eligibleObservations: 15,
      matchedObservations: 12,
      unresolvedReviews: 0,
      technicalExcluded: 1,
      otherExcluded: 0,
      validRecordingSeconds: 56,
    },
    metrics: {
      targetMatch: { numerator: 12, denominator: 15, value: 0.8 },
      firstAttemptMatch: { numerator: 11, denominator: 15, value: 0.73 },
      retryRate: { numerator: 2, denominator: 15, value: 0.13 },
      retryIncidence: { numerator: 2, denominator: 15, value: 0.13 },
      completedPracticedSessions: { numerator: 6, denominator: 6, value: 1 },
      sessionCompletion: { numerator: 6, denominator: 6, value: 1 },
    },
    adherence: {
      numerator: 6,
      denominator: 6,
      value: 1,
      reason: 'SCHEDULED_PLAN_SESSIONS',
    },
    targets: [],
    daily: [
      { date: '2026-11-05', observedAttempts: 3, eligibleObservations: 3, matchedObservations: 3 },
      { date: '2026-11-06', observedAttempts: 4, eligibleObservations: 4, matchedObservations: 3 },
      { date: '2026-11-08', observedAttempts: 3, eligibleObservations: 3, matchedObservations: 2 },
      { date: '2026-11-09', observedAttempts: 3, eligibleObservations: 3, matchedObservations: 2 },
      { date: '2026-11-10', observedAttempts: 3, eligibleObservations: 2, matchedObservations: 2 },
    ],
    history: [],
    phonemeGroupMastery: [
      {
        group: 'l/n',
        labelVi: 'Cặp L / N',
        evaluatedTurns: 8,
        matchedTurns: 7,
        gentleRetryTurns: 1,
        masteryTier: 'STEADY',
        homeTipVi: 'Chạm nhẹ cánh mũi cảm nhận độ rung của âm N.',
      },
      {
        group: 's/x',
        labelVi: 'Cặp S / X',
        evaluatedTurns: 5,
        matchedTurns: 3,
        gentleRetryTurns: 2,
        masteryTier: 'GROWING',
        homeTipVi: 'Cong nhẹ đầu lưỡi thổi hơi ấm cho âm S.',
      },
      {
        group: 'n/ng',
        labelVi: 'Âm cuối -N / -NG',
        evaluatedTurns: 4,
        matchedTurns: 1,
        gentleRetryTurns: 3,
        masteryTier: 'NEEDS_PRACTICE',
        homeTipVi: 'Đầu lưỡi chạm lợi (-n) hay mở cuống lưỡi (-ng).',
      },
    ],
  });
}

test('V23-WEB-01: /phu-huynh extracts use-guardian-overview-state.ts (< 250 lines view) and renders qualitative phu-huynh.weekly-habit-summary with 0 %, 0 "dân tộc", 0 emojis, and 0 Leitner jargon', () => {
  const dp = makeDailyPath('ETHNIC_MINORITY');
  const rep = makeReport();
  const phonemeRows = buildPhonemeRows(rep, dp);
  const bars5 = buildSevenDayPracticeBars({
    reportDaily: rep.daily,
    report: rep,
    anchorDayIso: dp.day,
    todayMinutes: dp.todayMinutes,
  });

  // 1. Pure qualitative tiers across 0, 1, 3, and 5 active days
  const summarySteady = buildWeeklyHabitAndMemorySummary({
    sevenDayBars: bars5,
    phonemeRows,
    dueReviewCount: 3,
    streakFreezes: 1,
  });
  assert.equal(summarySteady.activeDaysCount, 5);
  assert.equal(summarySteady.rhythmTierKey, 'STEADY');
  assert.equal(summarySteady.rhythmLabelVi, 'Nhịp đều vững vàng');
  assert.equal(summarySteady.steadyGroupCount >= 1, true);
  assert.equal(summarySteady.memoryBasketNoteVi.includes('3 thẻ đến kỳ ôn ngắt quãng'), true);

  const summaryGrowing = buildWeeklyHabitAndMemorySummary({
    sevenDayBars: bars5.map((b, idx) => (idx < 3 ? b : { ...b, minutes: 0, attempts: 0 })),
    phonemeRows,
    dueReviewCount: 0,
    streakFreezes: 2,
  });
  assert.equal(summaryGrowing.activeDaysCount, 2);
  assert.equal(summaryGrowing.rhythmTierKey, 'GROWING');
  assert.equal(summaryGrowing.memoryBasketNoteVi.includes('đang thông thoáng'), true);

  const summaryOne = buildWeeklyHabitAndMemorySummary({
    sevenDayBars: bars5.map((b, idx) => (idx === 6 ? b : { ...b, minutes: 0, attempts: 0 })),
    phonemeRows,
    dueReviewCount: 0,
    streakFreezes: 1,
  });
  assert.equal(summaryOne.activeDaysCount, 1);
  assert.equal(summaryOne.rhythmTierKey, 'NEEDS_REVIEW');

  const summaryZero = buildWeeklyHabitAndMemorySummary({
    sevenDayBars: bars5.map(b => ({ ...b, minutes: 0, attempts: 0 })),
    phonemeRows: phonemeRows.map(r => ({ ...r, masteryKey: 'UNEXPLORED' as const })),
    dueReviewCount: 0,
    streakFreezes: 1,
  });
  assert.equal(summaryZero.activeDaysCount, 0);
  assert.equal(summaryZero.rhythmTierKey, 'UNEXPLORED');

  // 2. Full SSR render check across ETHNIC_MINORITY and NORTH_STANDARD
  for (const profile of ['ETHNIC_MINORITY', 'NORTH_STANDARD'] as const) {
    const child = ChildResponse.parse({
      id: CHILD_ID,
      nickname: 'Bé Mây',
      ageBand: '4-6',
      consentActive: true,
      dataEpoch: 1,
      learnerProfile: profile,
      dailyGoalMinutes: 10,
      streakDays: 5,
      streakFreezes: 1,
    });
    const html = renderToStaticMarkup(
      React.createElement(GuardianOverviewView, {
        initialToken: 'guardian-token-v23',
        initialChildren: [child],
        initialChildId: CHILD_ID,
        initialDailyPath: makeDailyPath(profile),
        initialReport: rep,
        autoFetch: false,
      }),
    );
    const plain = stripHtml(html);

    assert.equal(html.includes('data-testid="phu-huynh.weekly-habit-summary"'), true);
    assert.equal(plain.includes('Nhịp đồng hành 7 ngày & Giỏ thẻ nhớ lâu'), true);
    assert.equal(plain.includes('5 / 7 ngày có luyện nói'), true);
    assert.equal(plain.includes('Giỏ thẻ nhớ lâu'), true);
    assert.equal(html.includes('%'), false, '/phu-huynh HTML must contain 0 "%" symbols');
    assert.equal(plain.includes('%'), false, '/phu-huynh text must contain 0 "%" symbols');
    assert.equal(html.toLowerCase().includes('dân tộc'), false, '/phu-huynh must contain 0 "dân tộc"');
    assert.equal(/leitner/i.test(html), false, '/phu-huynh must contain 0 Leitner jargon');
    assert.equal(EMOJI_RX.test(plain), false, '/phu-huynh must contain 0 raw Unicode emojis');
    assert.deepEqual(scanTextForForbiddenUiTerms(plain), []);
  }
});

test('V23-WEB-02: /quan-tri/thu-mau renders thu-mau.auto-advance-toggle (default false) and thu-mau.speaker-filter (default ALL) with exact pair auto-advance and table filtering', () => {
  const sampleItems = [
    {
      id: '44444444-4444-4444-8444-444444444401',
      speakerId: 'nguoidoc_01',
      word: NORTHERN_WORD_PAIRS_100[0]!.target,
      pairGroup: NORTHERN_WORD_PAIRS_100[0]!.pairGroup,
      kind: 'dung',
      hasAudio: true,
      objectKey: '.local/voice-samples/nguoidoc_01/s1.wav',
      byteSize: 19244,
      durationSeconds: 0.6,
      consentAt: '2026-11-10T08:00:00.000Z',
      recordedById: '99999999-9999-4999-8999-999999999999',
      createdAt: '2026-11-10T08:00:00.000Z',
    },
    {
      id: '44444444-4444-4444-8444-444444444402',
      speakerId: 'nguoidoc_02',
      word: NORTHERN_WORD_PAIRS_100[2]!.target,
      pairGroup: NORTHERN_WORD_PAIRS_100[2]!.pairGroup,
      kind: 'ngong:l',
      hasAudio: true,
      objectKey: '.local/voice-samples/nguoidoc_02/s2.wav',
      byteSize: 19244,
      durationSeconds: 0.65,
      consentAt: '2026-11-10T08:05:00.000Z',
      recordedById: '99999999-9999-4999-8999-999999999999',
      createdAt: '2026-11-10T08:05:00.000Z',
    },
  ];
  const sampleList = VoiceSampleListResponse.parse({
    totalCount: 120,
    uploadedAudioCount: 120,
    speakerCount: 3,
    bySpeaker: { nguoidoc_01: 50, nguoidoc_02: 40, nguoidoc_03: 30 },
    byPairGroup: { 'l/n': 80, tone: 40 },
    byKind: { dung: 90, 'ngong:l': 30 },
    items: sampleItems,
  });

  // 1. Default SSR state: auto-advance unchecked (false) and speaker filter set to "ALL"
  const defaultHtml = renderToStaticMarkup(
    React.createElement(VoiceSampleStudio, {
      initialToken: 'admin-token',
      initialUser: { userId: '99999999-9999-4999-8999-999999999999', role: 'ADMIN' },
      initialSampleList: sampleList,
      autoFetch: false,
    }),
  );
  const defaultPlain = stripHtml(defaultHtml);
  assert.equal(defaultHtml.includes('data-testid="thu-mau.auto-advance-toggle"'), true);
  assert.equal(defaultPlain.includes('Tự chuyển sang cặp chưa thu kế tiếp sau khi lưu'), true);
  const autoAdvanceInputPattern =
    /<input(?=[^>]*\bchecked(?:=""|(?=[\s/>])))(?=[^>]*data-testid="thu-mau\.auto-advance-toggle")[^>]*>/;
  assert.doesNotMatch(defaultHtml, autoAdvanceInputPattern);
  assert.equal(defaultHtml.includes('data-testid="thu-mau.speaker-filter"'), true);
  assert.match(
    defaultHtml,
    /<option(?=[^>]*value="ALL")(?=[^>]*\bselected(?:=""|(?=[\s>])))[^>]*>Tất cả người đọc \(3\)<\/option>/,
  );
  assert.equal(defaultHtml.includes('value="nguoidoc_03"'), true, 'bySpeaker speakers must appear in filter');
  assert.equal(defaultHtml.includes('%'), false);
  assert.equal(EMOJI_RX.test(defaultPlain), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(defaultPlain), []);

  // 2. Toggled auto-advance & active speaker filter ("nguoidoc_02") filters Step 3 table rows
  const filteredHtml = renderToStaticMarkup(
    React.createElement(VoiceSampleStudio, {
      initialToken: 'admin-token',
      initialUser: { userId: '99999999-9999-4999-8999-999999999999', role: 'ADMIN' },
      initialSampleList: sampleList,
      initialAutoAdvance: true,
      initialSpeakerFilter: 'nguoidoc_02',
      autoFetch: false,
    }),
  );
  assert.match(filteredHtml, autoAdvanceInputPattern);
  const tableMatch = filteredHtml.match(
    /<table[^>]*data-testid="thu-mau\.samples-table"[^>]*>([\s\S]*?)<\/table>/,
  );
  assert.ok(tableMatch);
  assert.equal(tableMatch[1]!.includes('nguoidoc_02'), true);
  assert.equal(tableMatch[1]!.includes('nguoidoc_01'), false, 'Table must exclude non-matching speakers');

  // 3. Pure auto-advance & speaker-filter helpers
  assert.equal(filterVoiceSampleItemsBySpeaker(sampleItems, 'ALL').length, 2);
  assert.equal(filterVoiceSampleItemsBySpeaker(sampleItems, 'nguoidoc_01').length, 1);
  assert.equal(filterVoiceSampleItemsBySpeaker(sampleItems, 'nguoidoc_03').length, 0);

  const nextFromFirst = resolveNextAutoAdvancePairId({
    items: sampleItems,
    currentPairId: 'wp-001',
    groupFilter: 'all',
  });
  assert.equal(nextFromFirst, 'wp-002');

  const firstTonePair = NORTHERN_WORD_PAIRS_100.find(p => p.group === 'tone')!;
  const secondTonePair = NORTHERN_WORD_PAIRS_100.filter(p => p.group === 'tone')[1]!;
  const nextInToneGroup = resolveNextAutoAdvancePairId({
    items: sampleItems,
    currentPairId: firstTonePair.id,
    groupFilter: 'tone',
  });
  assert.equal(nextInToneGroup, secondTonePair.id);
});

test('V23-WEB-03: Strict line caps (guardian-overview-view < 250, phu-huynh/* < 350, quan-tri/thu-mau/* < 350), 0 %, 0 emojis, and 100% bidirectional CSS <-> JSX parity', () => {
  for (const routeRel of ['phu-huynh', path.join('quan-tri', 'thu-mau')]) {
    const dir = path.join(APP_DIR, routeRel);
    const entries = fs.readdirSync(dir);
    const cssName = entries.find(n => n.endsWith('.css'))!;
    const cssText = fs.readFileSync(path.join(dir, cssName), 'utf8');

    assert.equal(cssText.includes('!important'), false);
    assert.equal(/:root\s*\{/.test(cssText), false);
    assert.equal(/display\s*:\s*none/i.test(cssText), false);

    for (const name of entries) {
      const text = fs.readFileSync(path.join(dir, name), 'utf8');
      const lineCount = text.split(/\r?\n/).length;
      assert.ok(lineCount < 350, `Expected ${routeRel}/${name} < 350 lines, got ${lineCount}`);
      assert.equal(text.includes('%'), false, `Expected 0 '%' in ${routeRel}/${name}`);
      if (name === 'guardian-overview-view.tsx') {
        assert.ok(lineCount < 250, `Expected guardian-overview-view.tsx < 250 lines, got ${lineCount}`);
      }
      if (name === 'voice-sample-studio.tsx') {
        assert.ok(lineCount < 330, `Expected voice-sample-studio.tsx < 330 lines, got ${lineCount}`);
      }
      if (name.endsWith('.ts') || name.endsWith('.tsx')) {
        assert.equal(EMOJI_RX.test(text), false, `Expected 0 raw emojis in ${routeRel}/${name}`);
      }
    }

    const cssClean = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
    const cssClasses = new Set<string>();
    for (const m of cssClean.matchAll(/(?<![0-9])\.([a-zA-Z_][a-zA-Z0-9_-]*)/g)) {
      if (m[1]) cssClasses.add(m[1]);
    }

    const jsxClasses = new Set<string>();
    for (const name of entries.filter(n => n.endsWith('.tsx'))) {
      const src = fs.readFileSync(path.join(dir, name), 'utf8');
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
      for (const m of src.matchAll(/return\s+['"]((?:ph|tm)-[a-z0-9_\s-]+)['"]/g)) {
        for (const tok of (m[1] ?? '').trim().split(/\s+/)) {
          if (tok) jsxClasses.add(tok);
        }
      }
    }

    for (const cls of cssClasses) {
      assert.equal(jsxClasses.has(cls), true, `Unused CSS selector .${cls} in ${cssName}`);
    }
    for (const cls of jsxClasses) {
      assert.equal(cssClasses.has(cls), true, `Missing CSS selector .${cls} in ${cssName}`);
    }
  }
});
