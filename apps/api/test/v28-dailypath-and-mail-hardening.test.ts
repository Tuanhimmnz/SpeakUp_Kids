import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import { ProgressReportResponse, scanTextForForbiddenUiTerms } from '@speakup/contracts';
import {
  buildChildDailyPathResponse,
  clearChildDailyPathCaches,
  commitGameSourceDailyUsage,
  commitSubMinuteRemainder,
  getGameSourceDailyAllowanceCacheSize,
  getGameSourceDailyUsageForKey,
  getSubMinuteRemainderCacheSize,
  getSubMinuteRemainderForKey,
  sweepStaleVnDayDailyPathCaches,
} from '../src/daily-path.js';
import {
  FakeTransport,
  MAX_MAIL_DEVICE_LABEL_CHARS,
  MailService,
  renderEmailTemplate,
  sanitizeMailHeaderField,
  sanitizeMailHeaders,
} from '../src/mail-service.js';
import { createInMemoryOtpAuthDb } from '../src/otp-auth-service.js';

test('V28-API-01: daily-path caches proactively evict previous Asia/Ho_Chi_Minh day entries across midnight even when size << 2048', async () => {
  sweepStaleVnDayDailyPathCaches('2026-12-15');
  assert.equal(getGameSourceDailyAllowanceCacheSize(), 0);
  assert.equal(getSubMinuteRemainderCacheSize(), 0);

  // Seed 3 small entries (size = 3 << 2048) on 2026-12-15 (e.g. 23:59:58 Asia/Ho_Chi_Minh = 16:59:58 UTC)
  for (let i = 1; i <= 3; i += 1) {
    const childId = `10000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
    commitGameSourceDailyUsage(
      `${childId}:2026-12-15:WORD_RAIN`,
      { xpCredited: 45, secondsCredited: 90 },
      '2026-12-15',
    );
    commitSubMinuteRemainder(`${childId}:2026-12-15`, 25, '2026-12-15');
  }
  assert.equal(getGameSourceDailyAllowanceCacheSize(), 3);
  assert.equal(getSubMinuteRemainderCacheSize(), 3);
  assert.equal(
    getGameSourceDailyUsageForKey('10000000-0000-4000-8000-000000000001:2026-12-15:WORD_RAIN')
      .xpCredited,
    45,
  );
  assert.equal(
    getSubMinuteRemainderForKey('10000000-0000-4000-8000-000000000001:2026-12-15'),
    25,
  );

  // Cross VN midnight: 2026-12-15T17:00:02.000Z === 2026-12-16 00:00:02 Asia/Ho_Chi_Minh
  const afterVnMidnight = new Date('2026-12-15T17:00:02.000Z');
  await buildChildDailyPathResponse({
    child: {
      id: '10000000-0000-4000-8000-000000000001',
      ageBand: '4-6',
      focusPhonemePairs: ['l/n'],
      learnerProfile: 'NORTH_STANDARD',
      dailyGoalMinutes: 5,
      streakDays: 2,
      streakFreezes: 1,
      lastStreakDate: '2026-12-15',
    },
    catalog: [],
    reviewItems: [],
    todayProgress: null,
    now: afterVnMidnight,
    hasAsset: () => true,
  });

  // Proactive rollover on morning /daily-path immediately clears all 2026-12-15 keys!
  assert.equal(getGameSourceDailyAllowanceCacheSize(), 0);
  assert.equal(getSubMinuteRemainderCacheSize(), 0);

  // Also test direct commit rollover from 2026-12-16 -> 2026-12-17 with only 2 entries in memory
  const cA = '10000000-0000-4000-8000-000000000011';
  const cB = '10000000-0000-4000-8000-000000000012';
  commitGameSourceDailyUsage(`${cA}:2026-12-16:SPEECH_GAME`, { xpCredited: 30, secondsCredited: 60 }, '2026-12-16');
  commitGameSourceDailyUsage(`${cB}:2026-12-16:NON_LA_JUMP`, { xpCredited: 15, secondsCredited: 30 }, '2026-12-16');
  commitSubMinuteRemainder(`${cA}:2026-12-16`, 40, '2026-12-16');
  commitSubMinuteRemainder(`${cB}:2026-12-16`, 20, '2026-12-16');
  assert.equal(getGameSourceDailyAllowanceCacheSize(), 2);
  assert.equal(getSubMinuteRemainderCacheSize(), 2);

  // First commit on 2026-12-17 sweeps both 2026-12-16 entries immediately, leaving strictly 1 key
  commitGameSourceDailyUsage(`${cA}:2026-12-17:SPEECH_GAME`, { xpCredited: 15, secondsCredited: 20 }, '2026-12-17');
  commitSubMinuteRemainder(`${cA}:2026-12-17`, 20, '2026-12-17');
  assert.equal(getGameSourceDailyAllowanceCacheSize(), 1);
  assert.equal(getSubMinuteRemainderCacheSize(), 1);
  assert.equal(getGameSourceDailyUsageForKey(`${cB}:2026-12-16:NON_LA_JUMP`).xpCredited, 0);
  assert.equal(getSubMinuteRemainderForKey(`${cB}:2026-12-16`), 0);

  clearChildDailyPathCaches(cA);
});

test('V28-API-02: sanitizeMailHeaderField strips CR/LF and control characters across deviceLabel, to, subject, and headers and clamps deviceLabel <= 120 chars', async () => {
  assert.equal(MAX_MAIL_DEVICE_LABEL_CHARS, 120);

  const injected = 'Chrome Windows\r\nBcc: attacker@evil.example\u0000\u0007\u001F\u007F';
  const cleaned = sanitizeMailHeaderField(injected);
  assert.equal(/[\r\n\u0000-\u001F\u007F]/.test(cleaned), false);
  assert.equal(cleaned, 'Chrome WindowsBcc: attacker@evil.example');

  const oversizedDevice = `${'ThiếtBị'.repeat(30)}\r\nX-Injected: 1`;
  assert.ok(oversizedDevice.length > 180);
  const clampedDevice = sanitizeMailHeaderField(oversizedDevice, MAX_MAIL_DEVICE_LABEL_CHARS);
  assert.ok(clampedDevice.length <= 120);
  assert.equal(/[\r\n\u0000-\u001F\u007F]/.test(clampedDevice), false);

  // Verify renderEmailTemplate clamps deviceLabel <= 120 and strips CRLF across HTML, text, and preheader
  for (const purpose of ['LOGIN_2FA', 'PASSWORD_CHANGED', 'NEW_DEVICE_LOGIN'] as const) {
    const tpl = renderEmailTemplate({
      purpose,
      otpCode: '123456\r\nBcc:bad',
      deviceLabel: `${'A'.repeat(160)}\r\nBcc: leak@evil.test\u0000`,
      occurredAt: new Date('2026-12-16T01:00:00.000Z'),
    });
    assert.equal(/[\r\n\u0000-\u001F\u007F]/.test(tpl.subject), false);
    assert.equal(/[\r\n\u0000-\u001F\u007F]/.test(tpl.preheader), false);
    assert.equal(tpl.html.includes('A'.repeat(121)), false);
    assert.equal(tpl.text.includes('A'.repeat(121)), false);
    assert.equal(tpl.text.includes('Bcc: leak@evil.test'), false);
    assert.equal(tpl.preheader.includes('Bcc: leak@evil.test'), false);
  }

  // Verify sanitizeMailHeaders + MailService.enqueueMail transport sanitization
  const safeHeaders = sanitizeMailHeaders({
    'X-Trace-Id\r\nBcc:bad': 'trace-123\r\nX-Evil: 1\u0007',
    '\r\n\u0000': 'dropped',
  });
  assert.deepEqual(safeHeaders, {
    'X-Trace-IdBccbad': 'trace-123X-Evil: 1',
  });

  const db = createInMemoryOtpAuthDb();
  const fakeTransport = new FakeTransport();
  const mailService = new MailService({
    db,
    transport: fakeTransport,
    from: 'SpeakUp Kids <noreply@speakup.local>\r\nBcc: root@evil.test',
  });

  await mailService.enqueueMail({
    to: 'parent@speakup.vn\r\n\u0000',
    purpose: 'LOGIN_2FA',
    subject: '[SpeakUp Kids] OTP\r\nBcc: spy@evil.test\u007F',
    html: '<p>Test</p>',
    text: 'Test',
    headers: { 'X-Purpose\r\nInjected': '2FA\r\nNext' },
  });
  await mailService.flush();

  const delivered = fakeTransport.lastMessage();
  assert.ok(delivered);
  assert.equal(/[\r\n\u0000-\u001F\u007F]/.test(delivered.from), false);
  assert.equal(delivered.to, 'parent@speakup.vn');
  assert.equal(/[\r\n\u0000-\u001F\u007F]/.test(delivered.subject), false);
  assert.deepEqual(delivered.headers, { 'X-PurposeInjected': '2FANext' });

  // Verify 98 OpenAPI operations invariant remains untouched
  const openApiRaw = await readFile(resolve('docs/contracts/generated/openapi.json'), 'utf8');
  const openApiJson = JSON.parse(openApiRaw) as {
    paths: Record<string, Record<string, unknown>>;
  };
  let opCount = 0;
  for (const pathItem of Object.values(openApiJson.paths)) {
    for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
      if (method in pathItem) opCount += 1;
    }
  }
  assert.equal(opCount, 98);
});

test('V28-WEB-03: GuardianPhonemeAnalytics renders unique useId()-scoped <title>/<desc> SVG semantics and GuardianDashboard renders dialect/focus print context with 0 % / 0 emojis / 0 dân tộc', async () => {
  const analyticsUrl = new URL(
    '../../web/app/_ui/guardian-phoneme-analytics.tsx',
    import.meta.url,
  ).href;
  const dashboardUrl = new URL(
    '../../web/app/_ui/guardian-dashboard.tsx',
    import.meta.url,
  ).href;
  const reactModuleName = 'react';
  const reactDomServerModuleName = 'react-dom/server';

  const analyticsMod = (await import(analyticsUrl)) as Record<string, any>;
  const dashboardMod = (await import(dashboardUrl)) as Record<string, any>;
  const ReactMod = (await import(reactModuleName)) as {
    default: { createElement: (...args: any[]) => any };
  };
  const ReactDomServer = (await import(reactDomServerModuleName)) as {
    renderToStaticMarkup: (el: any) => string;
  };

  const sampleReport = ProgressReportResponse.parse({
    generatedAt: '2026-12-16T00:00:00.000Z',
    window: {
      from: '2026-12-03',
      to: '2026-12-16',
      startUtc: '2026-12-02T17:00:00.000Z',
      endUtc: '2026-12-16T16:59:59.000Z',
      timeZone: 'Asia/Ho_Chi_Minh',
      days: 14,
      cohort: 'sessions-started-in-window',
      dataEpoch: 1,
    },
    ruleVersion: 'progress-effective-v1',
    evaluationRuleVersion: 'transcript-exact-v1',
    calibrated: false,
    totals: {
      sessions: 4,
      observedAttempts: 10,
      eligibleObservations: 10,
      matchedObservations: 8,
      unresolvedReviews: 0,
      technicalExcluded: 0,
      otherExcluded: 0,
      outageExcludedSessions: 0,
      validRecordingSeconds: 18,
    },
    metrics: {
      targetMatch: { numerator: 8, denominator: 10, value: 0.8 },
      firstAttemptMatch: { numerator: 3, denominator: 4, value: 0.75 },
      retryRate: { numerator: 6, denominator: 4, value: 1.5 },
      retryIncidence: { numerator: 2, denominator: 4, value: 0.5 },
      completedPracticedSessions: { numerator: 4, denominator: 4, value: 1 },
      sessionCompletion: { numerator: 4, denominator: 4, value: 1 },
    },
    adherence: { value: null, reason: 'NO_SCHEDULE_IMPLEMENTED' },
    targets: [],
    daily: [
      { date: '2026-12-15', observedAttempts: 5, eligibleObservations: 5, matchedObservations: 4 },
      { date: '2026-12-16', observedAttempts: 5, eligibleObservations: 5, matchedObservations: 4 },
    ],
    history: [],
  });

  // 1. Render TWO GuardianPhonemeAnalytics charts simultaneously -> 4 SVGs, 8 unique <title>/<desc> IDs
  const dualChartsHtml = ReactDomServer.renderToStaticMarkup(
    ReactMod.default.createElement(
      'div',
      null,
      ReactMod.default.createElement(analyticsMod.GuardianPhonemeAnalytics, {
        childNickname: 'Bé Mây',
        focusPhonemePairs: ['l/n', 'n/ng'],
        dialectLabel: 'Giọng Nam gia đình',
        stageLabel: 'Bậc 3 · Từ đơn',
        report: sampleReport,
      }),
      ReactMod.default.createElement(analyticsMod.GuardianPhonemeAnalytics, {
        childNickname: 'Bé Nam',
        focusPhonemePairs: ['t/c'],
        report: sampleReport,
      }),
    ),
  );

  const titleIdMatches = [...dualChartsHtml.matchAll(/<title id="([^"]+)">/g)].map(m => m[1]);
  const descIdMatches = [...dualChartsHtml.matchAll(/<desc id="([^"]+)">/g)].map(m => m[1]);
  assert.equal(titleIdMatches.length, 4);
  assert.equal(descIdMatches.length, 4);
  assert.equal(new Set([...titleIdMatches, ...descIdMatches]).size, 8);
  for (let i = 0; i < 4; i += 1) {
    assert.equal(
      dualChartsHtml.includes(`aria-labelledby="${titleIdMatches[i]} ${descIdMatches[i]}"`),
      true,
    );
  }
  assert.equal(dualChartsHtml.includes('data-testid="guardian.analytics-print-context"'), true);
  assert.equal(dualChartsHtml.includes('Giọng Nam gia đình'), true);

  const plainCharts = dualChartsHtml.replace(/<[^>]+>/g, ' ');
  assert.equal(plainCharts.includes('%'), false);
  assert.equal(plainCharts.toLowerCase().includes('dân tộc'), false);
  assert.equal(/\p{Extended_Pictographic}/u.test(plainCharts), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(plainCharts), []);

  // 2. Render GuardianDashboard -> verify guardian.print-context-header includes dialect & friendly Vietnamese focus labels
  const dashboardHtml = ReactDomServer.renderToStaticMarkup(
    ReactMod.default.createElement(dashboardMod.GuardianDashboard, {
      person: {
        id: '00000000-0000-4000-8000-000000000001',
        email: 'parent@speakup.vn',
        role: 'PARENT',
      },
      childrenList: [
        {
          id: '00000000-0000-4000-8000-000000000099',
          nickname: 'Bé Mây',
          ageBand: '4-6',
          consentActive: true,
          dataEpoch: 1,
          currentStage: 'STAGE_3_WORD_POSITION',
          focusPhonemePairs: ['l/n', 'n/ng'],
          dialectMode: 'SOUTH_HOME',
          learnerProfile: 'NORTH_STANDARD',
          dailyGoalMinutes: 5,
        },
      ],
      childId: '00000000-0000-4000-8000-000000000099',
      report: sampleReport,
      assignments: [],
      review: null,
      audioBlobUrl: '',
      audioLoading: false,
      decision: 'NEEDS_REVIEW',
      reason: '',
      from: '2026-12-03',
      to: '2026-12-16',
      timeZone: 'Asia/Ho_Chi_Minh',
      busy: false,
      specialistId: '',
      onSelectChild: () => {},
      onChangeFrom: () => {},
      onChangeTo: () => {},
      onChangeTimeZone: () => {},
      onRefreshReport: () => {},
      onReloadProfiles: () => {},
      onOpenReview: () => {},
      onPlayAttemptAudio: () => {},
      onChangeDecision: () => {},
      onChangeReason: () => {},
      onSaveReview: () => {},
      onChangeSpecialistId: () => {},
      onUpdateAssignment: () => {},
      onDeleteChild: () => {},
    }),
  );

  assert.equal(dashboardHtml.includes('data-testid="guardian.printable-weekly-card"'), true);
  assert.equal(dashboardHtml.includes('data-testid="guardian.print-context-header"'), true);
  assert.equal(dashboardHtml.includes('Âm cuối -N / -NG'), true);
  assert.equal(dashboardHtml.includes('Phương ngữ:'), true);
  const printCardMatch =
    /<section[^>]*data-testid="guardian\.printable-weekly-card"[^>]*>[\s\S]*?<\/section>/i.exec(
      dashboardHtml,
    );
  assert.ok(printCardMatch?.[0], 'Expected printable weekly card section');
  const plainPrintCard = printCardMatch[0].replace(/<[^>]+>/g, ' ');
  assert.equal(plainPrintCard.includes('%'), false);
  assert.equal(plainPrintCard.toLowerCase().includes('dân tộc'), false);
  assert.equal(/\p{Extended_Pictographic}/u.test(plainPrintCard), false);

  const plainDashboardWithoutOptions = dashboardHtml
    .replace(/<option[^>]*>[\s\S]*?<\/option>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  assert.equal(plainDashboardWithoutOptions.includes('%'), false);
  assert.equal(plainDashboardWithoutOptions.toLowerCase().includes('dân tộc'), false);
  assert.equal(/\p{Extended_Pictographic}/u.test(plainDashboardWithoutOptions), false);
});
