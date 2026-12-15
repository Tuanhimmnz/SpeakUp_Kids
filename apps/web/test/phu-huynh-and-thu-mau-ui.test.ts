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
  VoiceSampleExportManifestResponse,
  VoiceSampleListResponse,
  scanTextForForbiddenUiTerms,
} from '@speakup/contracts';
import { AdultWorkspaceView } from '../app/_ui/adult-workspace-view';
import { GuardianDashboard } from '../app/_ui/guardian-dashboard';
import { clearAppSession, setAppSession } from '../app/_ui/session-store';
import {
  saveGuardianChildSettings,
  togglePinnedPhonemePair,
} from '../app/phu-huynh/guardian-api';
import { GuardianOverviewView } from '../app/phu-huynh/guardian-overview-view';
import { applyUnclearAudioPlaybackRate } from '../app/phu-huynh/guardian-review-print-section';
import { computeStudio100PairCoverage } from '../app/quan-tri/thu-mau/voice-sample-dataset-panel';
import {
  NORTHERN_WORD_PAIRS_100,
  STUDIO_CATEGORY_6_META,
} from '../app/quan-tri/thu-mau/word-pairs-catalog';
import {
  encodePcmChunksTo16kMonoWavBlob,
  inspectRiffWav16kHeader,
  startStudioWav16kCapture,
  synthesize16kMonoWavBytes,
} from '../app/quan-tri/thu-mau/wav-16k-recorder';
import {
  analyzeStudioWav16kQuality,
  verifyStudioSampleWithOnnx,
} from '../app/quan-tri/thu-mau/wav-quality-precheck';
import {
  VoiceSampleStudio,
  validateStudioSpeakerSlug,
} from '../app/quan-tri/thu-mau/voice-sample-studio';

const REPO_ROOT = process.cwd();
const APP_DIR = path.resolve(REPO_ROOT, 'apps', 'web', 'app');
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

const CHILD_ID = '11111111-1111-4111-8111-111111111111';
const UNCLEAR_ATTEMPT_ID = '22222222-2222-4222-8222-222222222202';

function makeFixtureDailyPath(learnerProfile: 'NORTH_STANDARD' | 'ETHNIC_MINORITY') {
  return DailyPathResponse.parse({
    childId: CHILD_ID,
    learnerProfile,
    day: '2026-10-29',
    dailyGoalMinutes: 10,
    todayMinutes: 7,
    todayXp: 45,
    goalMet: false,
    streakDays: 6,
    streakFreezes: 2,
    freezeUsedRecently: false,
    dueReviewCount: 4,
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
        lessonsCompleted: 2,
        masteryLevel: 'GROWING',
        unlocked: true,
      },
      {
        unitId: 'unit-coda-1',
        pairGroup: 'n/ng',
        title: 'Âm cuối -n và -ng',
        subtitle: 'Cái bàn và cây bàng',
        lessonsTotal: 5,
        lessonsCompleted: 1,
        masteryLevel: 'NEEDS_REVIEW',
        unlocked: true,
      },
    ],
    todayLesson: {
      unitId: 'unit-sx-1',
      lessonTitle: 'Luyện cặp âm S / X',
      turns: [],
    },
    ethnicMinorityBreakdown:
      learnerProfile === 'ETHNIC_MINORITY'
        ? {
            toneMastery: 'GROWING',
            finalConsonantMastery: 'NEEDS_REVIEW',
            toneSteadyCount: 3,
            finalConsonantSteadyCount: 2,
            toneEvaluatedCount: 8,
            finalConsonantEvaluatedCount: 9,
          }
        : null,
  });
}

function makeFixtureReport() {
  return ProgressReportResponse.parse({
    generatedAt: '2026-10-29T08:00:00.000Z',
    window: {
      from: '2026-10-15',
      to: '2026-10-30',
      startUtc: '2026-10-14T17:00:00.000Z',
      endUtc: '2026-10-29T16:59:59.000Z',
      timeZone: 'Asia/Ho_Chi_Minh',
      days: 15,
      cohort: 'sessions-started-in-window',
      dataEpoch: 1,
    },
    ruleVersion: 'progress-effective-v1',
    evaluationRuleVersion: 'transcript-exact-v1',
    calibrated: false,
    totals: {
      sessions: 5,
      observedAttempts: 12,
      eligibleObservations: 10,
      matchedObservations: 8,
      unresolvedReviews: 1,
      technicalExcluded: 1,
      otherExcluded: 0,
      validRecordingSeconds: 42,
    },
    metrics: {
      targetMatch: { numerator: 8, denominator: 10, value: 0.8 },
      firstAttemptMatch: { numerator: 7, denominator: 10, value: 0.7 },
      retryRate: { numerator: 2, denominator: 10, value: 0.2 },
      retryIncidence: { numerator: 2, denominator: 10, value: 0.2 },
      completedPracticedSessions: { numerator: 5, denominator: 5, value: 1 },
      sessionCompletion: { numerator: 5, denominator: 5, value: 1 },
    },
    adherence: {
      numerator: 5,
      denominator: 5,
      value: 1,
      reason: 'SCHEDULED_PLAN_SESSIONS',
    },
    targets: [],
    daily: [
      { date: '2026-10-26', observedAttempts: 3, eligibleObservations: 3, matchedObservations: 2 },
      { date: '2026-10-28', observedAttempts: 4, eligibleObservations: 4, matchedObservations: 3 },
      { date: '2026-10-29', observedAttempts: 5, eligibleObservations: 3, matchedObservations: 3 },
    ],
    history: [
      {
        attemptId: '22222222-2222-4222-8222-222222222201',
        sessionId: '33333333-3333-4333-8333-333333333301',
        exerciseTitle: 'Nón lá',
        createdAt: '2026-10-29T07:10:00.000Z',
        jobStatus: 'COMPLETED',
        automaticFeedback: 'TARGET_MATCHED',
        effectiveDecision: 'TARGET_MATCHED',
        effectiveRevision: 1,
      },
      {
        attemptId: UNCLEAR_ATTEMPT_ID,
        sessionId: '33333333-3333-4333-8333-333333333302',
        exerciseTitle: 'Cây bàng',
        createdAt: '2026-10-29T07:20:00.000Z',
        jobStatus: 'COMPLETED',
        automaticFeedback: 'NEEDS_REVIEW',
        effectiveDecision: 'NEEDS_REVIEW',
        effectiveRevision: 1,
      },
    ],
    phonemeGroupMastery: [
      {
        group: 'l/n',
        labelVi: 'Cặp L / N',
        evaluatedTurns: 6,
        matchedTurns: 5,
        gentleRetryTurns: 1,
        masteryTier: 'STEADY',
        homeTipVi: 'Chạm nhẹ cánh mũi cảm nhận độ rung của âm N.',
      },
      {
        group: 's/x',
        labelVi: 'Cặp S / X',
        evaluatedTurns: 4,
        matchedTurns: 2,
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
      {
        group: 'tr/ch',
        labelVi: 'Cặp TR / CH',
        evaluatedTurns: 0,
        matchedTurns: 0,
        gentleRetryTurns: 0,
        masteryTier: 'UNEXPLORED',
        homeTipVi: 'Uốn nhẹ đầu lưỡi lên vòm miệng cho âm TR.',
      },
    ],
  });
}

test('M6-UI-01: /phu-huynh renders 4 Vietnamese mastery levels, zero %, ETHNIC_MINORITY Tone/Coda split, parent listen-and-confirm queue, and PII-free A4 print sheet', () => {
  const child = ChildResponse.parse({
    id: CHILD_ID,
    nickname: 'Bé Mây',
    ageBand: '4-6',
    consentActive: true,
    dataEpoch: 1,
    learnerProfile: 'ETHNIC_MINORITY',
    dailyGoalMinutes: 10,
    streakDays: 6,
    streakFreezes: 2,
  });

  const html = renderToStaticMarkup(
    React.createElement(GuardianOverviewView, {
      initialToken: 'secret-guardian-jwt-token',
      initialUser: {
        userId: '99999999-9999-4999-8999-999999999999',
        role: 'PARENT',
        maskedEmail: 'phu.huynh.private@example.vn',
      },
      initialChildren: [child],
      initialChildId: CHILD_ID,
      initialDailyPath: makeFixtureDailyPath('ETHNIC_MINORITY'),
      initialReport: makeFixtureReport(),
      initialAttemptAudioUrls: {
        [UNCLEAR_ATTEMPT_ID]: 'blob:http://localhost:3000/sample-attempt-audio',
      },
      autoFetch: false,
    }),
  );

  const plain = stripHtml(html);

  // 1. 4 canonical mastery levels present & zero '%' symbols anywhere in HTML or text
  for (const levelLabel of ['Chưa luyện', 'Đang luyện', 'Cần ôn', 'Đã vững']) {
    assert.equal(plain.includes(levelLabel), true, `Missing mastery label "${levelLabel}"`);
  }
  assert.equal(plain.includes('%'), false, '/phu-huynh text must contain 0 "%" characters');
  assert.equal(html.includes('%'), false, '/phu-huynh HTML/SVG must contain 0 "%" characters');
  assert.equal(EMOJI_RX.test(plain), false, '/phu-huynh must contain 0 raw emojis');
  assert.deepEqual(scanTextForForbiddenUiTerms(plain), []);

  // 2. Daily goal ring, streak + freezes, due review count, and 7-day SVG bar chart
  assert.equal(html.includes('data-testid="phu-huynh.goal-ring"'), true);
  assert.equal(plain.includes('7 / 10 phút hôm nay'), true);
  assert.equal(plain.includes('6 ngày liên tiếp'), true);
  assert.equal(plain.includes('Lá chắn nghỉ hiện có: 2'), true);
  assert.equal(plain.includes('4 thẻ cần ôn'), true);
  const barCount = (html.match(/class="ph-chart-bar(?:\sph-chart-bar-today)?"/g) ?? []).length;
  assert.equal(barCount, 7, 'Expected 7 daily bars in weekly SVG bar chart');

  // 3. Dedicated ETHNIC_MINORITY 2-column Tone & Final-Consonant progress split
  assert.equal(html.includes('data-testid="phu-huynh.ethnic-minority-split"'), true);
  assert.equal(html.includes('data-testid="phu-huynh.tone-progress-card"'), true);
  assert.equal(html.includes('data-testid="phu-huynh.final-consonant-progress-card"'), true);
  assert.equal(plain.includes('Tiến độ Thanh điệu (6 thanh giọng Bắc)'), true);
  assert.equal(plain.includes('Tiến độ Âm cuối (-p, -t, -c, -ng, -nh)'), true);

  // 4. Parent listen-and-confirm queue with <audio controls> and 1-click actions
  assert.equal(html.includes(`data-testid="phu-huynh.unclear-item.${UNCLEAR_ATTEMPT_ID}"`), true);
  assert.equal(html.includes(`data-testid="phu-huynh.unclear-audio.${UNCLEAR_ATTEMPT_ID}"`), true);
  assert.equal(html.includes(`data-testid="phu-huynh.confirm-clear.${UNCLEAR_ATTEMPT_ID}"`), true);
  assert.equal(html.includes(`data-testid="phu-huynh.confirm-review.${UNCLEAR_ATTEMPT_ID}"`), true);
  assert.equal(plain.includes('Con đã đọc rõ'), true);
  assert.equal(plain.includes('Đưa vào ôn tập lại'), true);

  // 5. A4 weekly print sheet contains zero PII and zero sensitive ethnic-origin labels (no nickname, no "dân tộc", no email, no UUIDs, no token)
  assert.equal(html.includes('data-testid="phu-huynh.a4-print-sheet"'), true);
  assert.equal(plain.includes('In phiếu theo dõi tuần (A4)'), true);
  assert.equal(html.includes('phu.huynh.private@example.vn'), false);
  assert.equal(html.includes('99999999-9999-4999-8999-999999999999'), false);
  assert.equal(html.includes('secret-guardian-jwt-token'), false);
  const a4SheetMatch = html.match(
    /<section[^>]*data-testid="phu-huynh\.a4-print-sheet"[^>]*>([\s\S]*?)<\/section>/,
  );
  assert.ok(a4SheetMatch, 'Expected A4 print sheet section in SSR HTML');
  assert.equal(a4SheetMatch[1]!.includes('Bé Mây'), false, 'A4 sheet must not print child nickname');
  assert.equal(
    a4SheetMatch[1]!.toLowerCase().includes('dân tộc'),
    false,
    'A4 sheet must not print sensitive ethnic-origin wording',
  );
  assert.equal(
    html.toLowerCase().includes('dân tộc'),
    false,
    'On-screen /phu-huynh uses neutral Vietnamese-reinforcement label instead of naming ethnicity',
  );

  // 6. NORTH_STANDARD hides ethnic split by default while offering manual toggle
  const northChild = ChildResponse.parse({ ...child, learnerProfile: 'NORTH_STANDARD' });
  const northHtml = renderToStaticMarkup(
    React.createElement(GuardianOverviewView, {
      initialToken: 'token-north',
      initialChildren: [northChild],
      initialChildId: CHILD_ID,
      initialDailyPath: makeFixtureDailyPath('NORTH_STANDARD'),
      initialReport: makeFixtureReport(),
      autoFetch: false,
    }),
  );
  assert.equal(northHtml.includes('data-testid="phu-huynh.ethnic-minority-split"'), false);
  assert.equal(northHtml.includes('data-testid="phu-huynh.toggle-ethnic-split"'), true);
});

test('M6-UI-02: /quan-tri/thu-mau catalog aligns 100 pairs across 6 groups with docs/data/word-pairs-v1.json and enforces consent + anonymous speakerId + 60/20/20 export', () => {
  const canonicalJson = JSON.parse(
    fs.readFileSync(path.resolve(REPO_ROOT, 'docs', 'data', 'word-pairs-v1.json'), 'utf8'),
  ) as {
    totalPairs: number;
    pairs: Array<{ id: string; target: string; foil: string; group: string }>;
  };

  assert.equal(NORTHERN_WORD_PAIRS_100.length, 100);
  assert.equal(canonicalJson.totalPairs, 100);
  for (let i = 0; i < 100; i += 1) {
    assert.equal(NORTHERN_WORD_PAIRS_100[i]!.id, canonicalJson.pairs[i]!.id);
    assert.equal(NORTHERN_WORD_PAIRS_100[i]!.target, canonicalJson.pairs[i]!.target);
    assert.equal(NORTHERN_WORD_PAIRS_100[i]!.foil, canonicalJson.pairs[i]!.foil);
    assert.equal(NORTHERN_WORD_PAIRS_100[i]!.group, canonicalJson.pairs[i]!.group);
  }
  for (const cat of STUDIO_CATEGORY_6_META) {
    const actual = NORTHERN_WORD_PAIRS_100.filter(p => p.category6 === cat.key).length;
    assert.equal(actual, cat.expectedCount, `Expected ${cat.expectedCount} pairs in ${cat.key}`);
  }

  // Anonymous speakerId validation
  assert.equal(validateStudioSpeakerSlug('nguoidoc_01').valid, true);
  assert.equal(validateStudioSpeakerSlug('tre-dt-bac-02').valid, true);
  assert.equal(validateStudioSpeakerSlug('user@gmail.com').valid, false);
  assert.equal(validateStudioSpeakerSlug('nguoidoc_gmail').valid, false);
  assert.equal(validateStudioSpeakerSlug('0912345678').valid, false);
  assert.equal(validateStudioSpeakerSlug('sp_0912345678').valid, false);
  assert.equal(validateStudioSpeakerSlug('AB').valid, false);

  // Unauthenticated gate links to /workspace
  const unauthHtml = renderToStaticMarkup(
    React.createElement(VoiceSampleStudio, { initialToken: '', autoFetch: false }),
  );
  assert.equal(unauthHtml.includes('data-testid="thu-mau.workspace-login-link"'), true);
  assert.equal(unauthHtml.includes('href="/workspace"'), true);

  // Authenticated ADMIN view renders 100 options, disabled record button pre-consent, and 60/20/20 export
  const sampleList = VoiceSampleListResponse.parse({
    totalCount: 5,
    uploadedAudioCount: 5,
    speakerCount: 3,
    bySpeaker: { nguoidoc_01: 3, nguoidoc_02: 1, nguoidoc_03: 1 },
    byPairGroup: { 'l/n': 3, final_coda: 1, tone: 1 },
    byKind: { dung: 3, 'ngong:l': 1, sai_thanh: 1 },
    items: [
      {
        id: '44444444-4444-4444-8444-444444444401',
        speakerId: 'nguoidoc_01',
        word: 'nón',
        pairGroup: 'l/n',
        kind: 'dung',
        hasAudio: true,
        objectKey: '.local/voice-samples/nguoidoc_01/sample1.wav',
        byteSize: 19244,
        durationSeconds: 0.6,
        consentAt: '2026-10-29T08:00:00.000Z',
        recordedById: '99999999-9999-4999-8999-999999999999',
        createdAt: '2026-10-29T08:00:00.000Z',
      },
    ],
  });
  const exportManifest = VoiceSampleExportManifestResponse.parse({
    exportedAt: '2026-10-29T08:30:00.000Z',
    schemaVersion: 1,
    splitRatios: { train: 0.6, val: 0.2, test: 0.2 },
    speakerDisjointVerified: true,
    totalUploadedSamples: 5,
    totalSpeakers: 3,
    speakersBySplit: {
      train: ['nguoidoc_01'],
      val: ['nguoidoc_02'],
      test: ['nguoidoc_03'],
    },
    countsBySplit: { train: 3, val: 1, test: 1 },
    splits: { train: [], val: [], test: [] },
    samples: [],
  });

  const studioHtml = renderToStaticMarkup(
    React.createElement(VoiceSampleStudio, {
      initialToken: 'admin-token',
      initialUser: {
        userId: '99999999-9999-4999-8999-999999999999',
        role: 'ADMIN',
      },
      initialSampleList: sampleList,
      initialExportManifest: exportManifest,
      autoFetch: false,
    }),
  );
  const studioPlain = stripHtml(studioHtml);
  assert.equal(EMOJI_RX.test(studioPlain), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(studioPlain), []);
  assert.equal(studioHtml.includes('data-testid="thu-mau.consent-checkbox"'), true);
  assert.match(
    studioHtml,
    /<button[^>]*disabled=""[^>]*data-testid="thu-mau\.record-btn"|<button[^>]*data-testid="thu-mau\.record-btn"[^>]*disabled=""/,
  );
  assert.equal((studioHtml.match(/<option value="wp-\d{3}"/g) ?? []).length, 100);
  for (const kind of ['dung', 'ngong:l', 'ngong:n', 'mat_am_cuoi', 'sai_thanh']) {
    assert.equal(studioHtml.includes(`value="${kind}"`), true);
  }
  assert.equal(studioPlain.includes('Xuất bộ dữ liệu (JSON 60/20/20)'), true);
  assert.equal(studioPlain.includes('Train: 3 mẫu (1 người đọc)'), true);
  assert.equal(studioPlain.includes('Đã kiểm chứng không trùng người đọc'), true);
});

test('M6-UI-03: 16 kHz Mono 16-bit PCM RIFF WAV encoder + window.__SPEAKUP_TEST_VOICE_SAMPLE__ hook + workspace links & CSS parity', async () => {
  // 1. Direct synthetic 16 kHz mono WAV verification
  const synthBytes = synthesize16kMonoWavBytes({ durationSeconds: 0.5, frequencyHz: 240 });
  const header = inspectRiffWav16kHeader(synthBytes);
  assert.equal(header.valid, true);
  assert.equal(header.sampleRate, 16000);
  assert.equal(header.channels, 1);
  assert.equal(header.bitsPerSample, 16);
  assert.equal(header.audioFormat, 1);
  assert.equal(header.frameCount, 8000);

  // 2. 48 kHz -> 16 kHz FIR downsampling WAV encoder
  const src48k = new Float32Array(24000);
  for (let i = 0; i < src48k.length; i += 1) {
    src48k[i] = 0.4 * Math.sin((2 * Math.PI * 440 * i) / 48000);
  }
  const encodedBlob = encodePcmChunksTo16kMonoWavBlob([src48k], 48000);
  assert.equal(encodedBlob.type, 'audio/wav');
  const encodedHeader = inspectRiffWav16kHeader(await encodedBlob.arrayBuffer());
  assert.equal(encodedHeader.valid, true);
  assert.equal(encodedHeader.sampleRate, 16000);
  assert.equal(encodedHeader.channels, 1);
  assert.equal(encodedHeader.bitsPerSample, 16);
  assert.equal(encodedHeader.frameCount, 8000);

  // 3. Deterministic E2E test hook window.__SPEAKUP_TEST_VOICE_SAMPLE__
  const g = globalThis as unknown as { window?: Record<string, unknown> };
  const prevWin = g.window;
  g.window = { ...(prevWin ?? {}), __SPEAKUP_TEST_VOICE_SAMPLE__: { durationSeconds: 0.4 } };
  try {
    const capture = await startStudioWav16kCapture();
    const clip = await capture.stop();
    assert.equal(clip.header.valid, true);
    assert.equal(clip.header.sampleRate, 16000);
    assert.equal(clip.header.channels, 1);
    assert.equal(clip.header.frameCount, 6400);
  } finally {
    if (prevWin === undefined) delete g.window;
    else g.window = prevWin;
  }

  // 4. Workspace & GuardianDashboard expose learnerProfile, dailyGoalMinutes, /phu-huynh, and /quan-tri/thu-mau
  try {
    setAppSession(
      'admin-ws-token',
      { userId: '99999999-9999-4999-8999-999999999999', role: 'ADMIN' },
      true,
    );
    const adminWsHtml = renderToStaticMarkup(React.createElement(AdultWorkspaceView, {}));
    assert.equal(adminWsHtml.includes('data-testid="workspace.shortcut.phu-huynh"'), true);
    assert.equal(adminWsHtml.includes('data-testid="workspace.shortcut.thu-mau"'), true);
  } finally {
    clearAppSession();
  }

  const gdHtml = renderToStaticMarkup(
    React.createElement(GuardianDashboard, {
      apiUrl: 'http://localhost:4000/v1',
      token: 'gd-token',
      person: { userId: '99999999-9999-4999-8999-999999999999', role: 'PARENT' },
      childrenList: [
        {
          id: CHILD_ID,
          nickname: 'Bé Mây',
          ageBand: '4-6',
          consentActive: true,
          dataEpoch: 1,
          learnerProfile: 'ETHNIC_MINORITY',
          dailyGoalMinutes: 10,
        },
      ],
      childId: CHILD_ID,
      from: '',
      to: '',
      timeZone: 'Asia/Ho_Chi_Minh',
      busy: false,
      report: makeFixtureReport(),
      review: null,
      audioBlobUrl: '',
      audioLoading: false,
      assignments: [],
      specialistId: '',
      decision: 'TARGET_MATCHED',
      reason: '',
      onSelectChild: () => {},
      onChangeFrom: () => {},
      onChangeTo: () => {},
      onChangeTimeZone: () => {},
      onRefreshReport: () => {},
      onReloadProfiles: () => {},
      onChangeSpecialistId: () => {},
      onUpdateAssignment: () => {},
      onOpenReview: () => {},
      onPlayAttemptAudio: () => {},
      onChangeDecision: () => {},
      onChangeReason: () => {},
      onSaveReview: () => {},
    }),
  );
  assert.equal(gdHtml.includes('data-testid="guardian.learner-profile-select"'), true);
  assert.equal(gdHtml.includes('data-testid="guardian.daily-goal-select"'), true);
  assert.equal(gdHtml.includes('data-testid="guardian.open-phu-huynh-link"'), true);

  // 5. File modularity (< 380 lines) & 100% bidirectional CSS <-> JSX class parity for phu-huynh.css and thu-mau.css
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
      assert.ok(lineCount < 380, `Expected ${routeRel}/${name} < 380 lines, got ${lineCount}`);
      if (name.endsWith('.ts') || name.endsWith('.tsx')) {
        assert.equal(EMOJI_RX.test(text), false, `Found raw emoji in ${routeRel}/${name}`);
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

test('M6-UI-04: /phu-huynh 1-click focus phoneme pinning (1-3 groups) + 0,8x unclear slow audio & /quan-tri/thu-mau instant 16kHz PCM Auto-QC + ONNX verify + 100-pair coverage', async () => {
  // 1. Guardian 1-click focus phoneme pinning (1..3 groups) & PUT /children/:id/profile
  let pinned = togglePinnedPhonemePair([], 'l/n');
  assert.deepEqual(pinned, ['l/n']);
  pinned = togglePinnedPhonemePair(pinned, 'l/n');
  assert.deepEqual(pinned, ['l/n'], 'Cannot unpin last remaining group (must keep 1..3)');
  pinned = togglePinnedPhonemePair(pinned, 's/x');
  pinned = togglePinnedPhonemePair(pinned, 'tr/ch');
  assert.deepEqual(pinned, ['l/n', 's/x', 'tr/ch']);
  pinned = togglePinnedPhonemePair(pinned, 'n/ng');
  assert.equal(pinned.length, 3, 'Pinning a 4th group keeps at most 3 pinned groups');
  assert.deepEqual(pinned, ['s/x', 'tr/ch', 'n/ng']);
  pinned = togglePinnedPhonemePair(pinned, 'tr/ch');
  assert.deepEqual(pinned, ['s/x', 'n/ng']);

  let profilePutUrl = '';
  let profilePutBody: Record<string, unknown> | null = null;
  await saveGuardianChildSettings({
    apiBaseUrl: 'http://localhost:4000/v1',
    authToken: 'guardian-jwt',
    childId: CHILD_ID,
    focusPhonemePairs: ['l/n', 'n/ng'],
    learnerProfile: 'ETHNIC_MINORITY',
    dailyGoalMinutes: 10,
    fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
      profilePutUrl = `${init?.method ?? 'GET'} ${String(input)}`;
      profilePutBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          id: CHILD_ID,
          nickname: 'Bé Mây',
          ageBand: '4-6',
          consentActive: true,
          dataEpoch: 1,
          learnerProfile: 'ETHNIC_MINORITY',
          dailyGoalMinutes: 10,
          focusPhonemePairs: ['l/n', 'n/ng'],
        }),
        { status: 200 },
      );
    }) as typeof fetch,
  });
  assert.equal(profilePutUrl, `PUT http://localhost:4000/v1/children/${CHILD_ID}/profile`);
  assert.deepEqual(profilePutBody, {
    focusPhonemePairs: ['l/n', 'n/ng'],
    learnerProfile: 'ETHNIC_MINORITY',
    dailyGoalMinutes: 10,
  });

  const pinnedChild = ChildResponse.parse({
    id: CHILD_ID,
    nickname: 'Bé Mây',
    ageBand: '4-6',
    consentActive: true,
    dataEpoch: 1,
    learnerProfile: 'NORTH_STANDARD',
    dailyGoalMinutes: 10,
    focusPhonemePairs: ['l/n'],
  });
  const phHtml = renderToStaticMarkup(
    React.createElement(GuardianOverviewView, {
      initialToken: 'guardian-jwt',
      initialChildren: [pinnedChild],
      initialChildId: CHILD_ID,
      initialDailyPath: makeFixtureDailyPath('NORTH_STANDARD'),
      initialReport: makeFixtureReport(),
      initialAttemptAudioUrls: {
        [UNCLEAR_ATTEMPT_ID]: 'blob:http://localhost:3000/unclear-turn',
      },
      autoFetch: false,
    }),
  );
  assert.equal(/leitner/i.test(phHtml), false, '/phu-huynh must contain 0 Leitner jargon');
  assert.equal(phHtml.includes('Ôn ngắt quãng nhẹ nhàng mỗi ngày'), true);
  assert.equal(phHtml.includes('data-testid="phu-huynh.pin-pair.l/n"'), true);
  assert.equal(phHtml.includes('Đang ghim'), true);
  assert.equal(phHtml.includes('data-testid="phu-huynh.pin-pair.s/x"'), true);
  assert.equal(phHtml.includes('Ghim trọng tâm'), true);
  assert.equal(phHtml.includes(`data-testid="phu-huynh.unclear-slow.${UNCLEAR_ATTEMPT_ID}"`), true);
  assert.equal(phHtml.includes('Nghe chậm 0,8×'), true);
  assert.equal(phHtml.includes('%'), false);

  const mockAudioEl = { playbackRate: 1.0, defaultPlaybackRate: 1.0 };
  assert.equal(applyUnclearAudioPlaybackRate(mockAudioEl, true), 0.8);
  assert.equal(mockAudioEl.playbackRate, 0.8);
  assert.equal(applyUnclearAudioPlaybackRate(mockAudioEl, false), 1.0);
  assert.equal(mockAudioEl.playbackRate, 1.0);

  // 2. Studio 16 kHz PCM Auto-QC Precheck (duration, RMS loudness, clipping, active speech)
  const cleanWav = synthesize16kMonoWavBytes({ durationSeconds: 0.7, amplitude: 0.35 });
  const cleanQc = analyzeStudioWav16kQuality(cleanWav);
  assert.equal(cleanQc.ok, true);
  assert.equal(cleanQc.code, 'PASS');
  assert.equal(cleanQc.labelVi, 'Đạt chuẩn phòng thu 16 kHz');
  assert.equal(cleanQc.labelVi.includes('%'), false);

  const shortWav = synthesize16kMonoWavBytes({ durationSeconds: 0.25, amplitude: 0.35 });
  const shortQc = analyzeStudioWav16kQuality(shortWav);
  assert.equal(shortQc.ok, false);
  assert.equal(shortQc.code, 'TOO_SHORT');
  assert.equal(shortQc.labelVi, 'Lưu ý: Bản thu quá ngắn');

  const quietPcm = new Float32Array(16000);
  for (let i = 0; i < quietPcm.length; i += 1) {
    quietPcm[i] = 0.003 * Math.sin((2 * Math.PI * 220 * i) / 16000);
  }
  const quietBlob = encodePcmChunksTo16kMonoWavBlob([quietPcm], 16000);
  const quietQc = analyzeStudioWav16kQuality(await quietBlob.arrayBuffer());
  assert.equal(quietQc.ok, false);
  assert.equal(quietQc.code, 'TOO_QUIET');
  assert.equal(quietQc.labelVi, 'Lưu ý: Âm lượng hơi nhỏ');

  const clippedPcm = new Float32Array(16000);
  for (let i = 0; i < clippedPcm.length; i += 1) {
    clippedPcm[i] = i % 2 === 0 ? 1.0 : -1.0;
  }
  const clippedBlob = encodePcmChunksTo16kMonoWavBlob([clippedPcm], 16000);
  const clippedQc = analyzeStudioWav16kQuality(await clippedBlob.arrayBuffer());
  assert.equal(clippedQc.ok, false);
  assert.equal(clippedQc.code, 'CLIPPING');
  assert.equal(clippedQc.labelVi, 'Lưu ý: Có hiện tượng vỡ tiếng');

  // 3. ONNX verification call (/voice-lab/transcribe with X-Target-Text & X-Adult-Voice-Consent)
  let onnxUrl = '';
  let onnxHeaders: Record<string, string> = {};
  const onnxRes = await verifyStudioSampleWithOnnx({
    apiBaseUrl: 'http://localhost:4000/v1',
    authToken: 'admin-jwt',
    wavBlob: new Blob([cleanWav.buffer as ArrayBuffer], { type: 'audio/wav' }),
    targetText: 'nón',
    contrastText: 'lón',
    fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
      onnxUrl = String(input);
      onnxHeaders = (init?.headers ?? {}) as Record<string, string>;
      return new Response(
        JSON.stringify({ normalizedTranscript: 'nón', matchedSide: 'PRIMARY' }),
        { status: 200 },
      );
    }) as typeof fetch,
  });
  assert.equal(onnxUrl, 'http://localhost:4000/voice-lab/transcribe');
  assert.equal(onnxHeaders['X-Adult-Voice-Consent'], 'confirmed');
  assert.equal(onnxHeaders['X-Target-Text'], encodeURIComponent('nón'));
  assert.equal(onnxRes.matchedTarget, true);

  // 4. 100-Pair Coverage Progress & Next-Unrecorded Jump + Studio QC Badge SSR render
  const sampleItems = [
    {
      id: '44444444-4444-4444-8444-444444444401',
      speakerId: 'nguoidoc_01',
      word: 'nón',
      pairGroup: 'l/n',
      kind: 'dung',
      hasAudio: true,
      objectKey: '.local/voice-samples/nguoidoc_01/s1.wav',
      byteSize: 19244,
      durationSeconds: 0.7,
      consentAt: '2026-10-29T08:00:00.000Z',
      recordedById: '99999999-9999-4999-8999-999999999999',
      createdAt: '2026-10-29T08:00:00.000Z',
    },
  ];
  const cov = computeStudio100PairCoverage(sampleItems, 'wp-001');
  assert.equal(cov.coveredCount, 1);
  assert.equal(cov.totalPairs, 100);
  assert.equal(cov.nextUnrecordedPair?.id, 'wp-002');

  const studioWithClipHtml = renderToStaticMarkup(
    React.createElement(VoiceSampleStudio, {
      initialToken: 'admin-token',
      initialUser: { userId: '99999999-9999-4999-8999-999999999999', role: 'ADMIN' },
      initialSampleList: VoiceSampleListResponse.parse({
        totalCount: 1,
        uploadedAudioCount: 1,
        speakerCount: 1,
        bySpeaker: { nguoidoc_01: 1 },
        byPairGroup: { 'l/n': 1 },
        byKind: { dung: 1 },
        items: sampleItems,
      }),
      initialRecordedClip: {
        blob: new Blob([cleanWav.buffer as ArrayBuffer], { type: 'audio/wav' }),
        header: inspectRiffWav16kHeader(cleanWav),
      },
      initialQualityResult: cleanQc,
      autoFetch: false,
    }),
  );
  assert.equal(studioWithClipHtml.includes('data-testid="thu-mau.quality-badge"'), true);
  assert.equal(studioWithClipHtml.includes('Đạt chuẩn phòng thu 16 kHz'), true);
  assert.equal(studioWithClipHtml.includes('data-testid="thu-mau.verify-onnx-btn"'), true);
  assert.equal(studioWithClipHtml.includes('Kiểm tra khớp âm ONNX'), true);
  assert.equal(studioWithClipHtml.includes('data-testid="thu-mau.coverage-100"'), true);
  assert.equal(studioWithClipHtml.includes('1 / 100 cặp từ đã thu'), true);
  assert.equal(studioWithClipHtml.includes('data-testid="thu-mau.next-unrecorded-btn"'), true);
  assert.equal(studioWithClipHtml.includes('Chuyển tới cặp chưa thu tiếp theo'), true);

  // 5. Strict < 375 line caps & 0 browser storage refs across phu-huynh, thu-mau, and session-store.ts
  const storageRx = /\b(?:localStorage|sessionStorage|indexedDB)\b|document\.cookie/;
  const sessionStoreSrc = fs.readFileSync(path.join(APP_DIR, '_ui', 'session-store.ts'), 'utf8');
  assert.equal(storageRx.test(sessionStoreSrc), false);
  for (const routeRel of ['phu-huynh', path.join('quan-tri', 'thu-mau')]) {
    const dir = path.join(APP_DIR, routeRel);
    for (const name of fs.readdirSync(dir)) {
      const text = fs.readFileSync(path.join(dir, name), 'utf8');
      const lineCount = text.split(/\r?\n/).length;
      assert.ok(lineCount < 375, `Expected ${routeRel}/${name} < 375 lines, got ${lineCount}`);
      assert.equal(storageRx.test(text), false, `Forbidden storage ref in ${routeRel}/${name}`);
    }
  }
});
