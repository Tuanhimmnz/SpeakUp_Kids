import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  auditTextForOutdatedVnLegalCitations,
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
} from '@speakup/contracts';
import { GuestLandingSections } from '../app/_home/guest-landing-sections';
import { GUEST_QUICK_TRY_GROUPS } from '../app/_home/guest-quick-try-data';
import { AppFooter, AppHeader } from '../app/_ui/app-shell';
import { PERSONA_SHOWCASE_ITEMS } from '../app/_ui/kinetic-primitives';
import {
  LandingSegmentedShowcase,
  isGenuinePhonologicalMinimalPair,
} from '../app/_ui/landing-showcase';
import { NonLaVoiceLab, type VoiceLabTranscribeResult } from '../app/_ui/non-la-voice-lab';
import { OnboardingWizard } from '../app/_ui/onboarding-wizard';
import { AboutProductShowcase } from '../app/about/page';
import { VoiceLibraryShowcase } from '../app/library/page';
import {
  buildSevenDayPracticeBars,
  getTodayHoChiMinhIso,
} from '../app/phu-huynh/guardian-overview-helpers';
import { GuardianOverviewView } from '../app/phu-huynh/guardian-overview-view';
import {
  CANONICAL_TONIGHT_PHONEME_GROUPS,
  buildGuardianTonightPlan,
} from '../app/phu-huynh/guardian-tonight-plan';

const APP_DIR = path.resolve(import.meta.dirname, '..', 'app');
const EMOJI_RX = /[\p{Extended_Pictographic}\u{1F300}-\u{1FAFF}]/u;

function stripHtml(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

test('V21-01: /voice-lab Vietnamese 3-part pronunciation heading, zero model/latency leak, and single syllable table gate', () => {
  const baseResult: VoiceLabTranscribeResult = {
    rawTranscript: 'quả lê',
    normalizedTranscript: 'quả lê',
    speechDetected: true,
    durationSeconds: 1.4,
    rms: 0.14,
    latencyMs: 187,
    modelName: 'sherpa-onnx',
    calibrated: false,
    targetText: 'quả lê',
    contrastText: 'quả na',
    matchedSide: 'PRIMARY',
    pronunciationModel: 'onnx-gop-internal-v9',
    syllableAlignment: [
      { index: 0, targetSyllable: 'quả', observedSyllable: 'quả', status: 'EXACT' },
      { index: 1, targetSyllable: 'lê', observedSyllable: 'lê', status: 'EXACT' },
    ],
    pronunciationScore: {
      overallVerdict: 'CORRECT',
      coachingHint: 'Tiếp tục giữ hơi đều.',
      latencyMs: 187,
      modelId: 'onnx-gop-internal-v9',
      syllables: [
        {
          text: 'quả',
          verdict: 'CORRECT',
          hint: 'Rõ ràng',
          initial: { expected: 'qu', heard: 'qu', ok: true, isCorrect: true },
          rime: { expected: 'a', heard: 'a', ok: true, isCorrect: true },
          tone: { expected: 'hỏi', heard: 'hỏi', ok: true, isCorrect: true },
        },
        {
          text: 'lê',
          verdict: 'CORRECT',
          hint: 'Âm đầu L bật nhẹ',
          initial: { expected: 'l', heard: 'l', ok: true, isCorrect: true },
          rime: { expected: 'ê', heard: 'ê', ok: true, isCorrect: true },
          tone: { expected: 'ngang', heard: 'ngang', ok: true, isCorrect: true },
        },
      ],
    },
  };

  const with3PartHtml = renderToStaticMarkup(
    React.createElement(NonLaVoiceLab, { initialResult: baseResult }),
  );
  assert.equal(
    with3PartHtml.includes(
      'PHÂN TÍCH PHÁT ÂM TỪNG TIẾNG (ÂM ĐẦU · VẦN &amp; ÂM CUỐI · THANH ĐIỆU)',
    ),
    true,
  );
  assert.equal(with3PartHtml.includes('aria-label="Phân tích phát âm từng tiếng"'), true);
  assert.equal(with3PartHtml.includes('CHẤM ÂM VỊ 3 THÀNH PHẦN ONNX'), false);
  assert.equal(with3PartHtml.includes('onnx-gop-internal-v9'), false);
  assert.equal(with3PartHtml.includes('187ms'), false);
  assert.equal(with3PartHtml.includes('Phản hồi:'), false);
  assert.equal(with3PartHtml.includes('data-testid="voice-lab.onnx-syllables"'), true);
  assert.equal(
    with3PartHtml.includes('data-testid="voice-lab.syllable-alignment"'),
    false,
    'Fallback syllable-alignment table must not render when 3-part pronunciationScore is present',
  );
  assert.equal(stripHtml(with3PartHtml).includes('%'), false);

  const without3PartHtml = renderToStaticMarkup(
    React.createElement(NonLaVoiceLab, {
      initialResult: { ...baseResult, pronunciationScore: null },
    }),
  );
  assert.equal(without3PartHtml.includes('data-testid="voice-lab.onnx-syllables"'), false);
  assert.equal(without3PartHtml.includes('data-testid="voice-lab.syllable-alignment"'), true);
});

test('V21-02: /about modular <350-line budget, deleted 7-chapter TOC & academic filler, collapsed 6-statute disclosure, and concise persona copy', () => {
  const aboutDir = path.join(APP_DIR, 'about');
  for (const name of fs.readdirSync(aboutDir)) {
    const lines = fs.readFileSync(path.join(aboutDir, name), 'utf8').split(/\r?\n/).length;
    assert.ok(lines < 350, `Expected about/${name} < 350 lines, got ${lines}`);
  }

  const aboutHtml = renderToStaticMarkup(React.createElement(AboutProductShowcase, {}));
  const aboutPlain = stripHtml(aboutHtml);
  assert.equal(aboutPlain.includes('%'), false);
  assert.equal(EMOJI_RX.test(aboutPlain), false);
  assert.equal(aboutHtml.includes('Mục lục 7 chương'), false);
  assert.equal(aboutHtml.includes('Hành trình 7 chương'), false);
  assert.equal(aboutHtml.includes('tôn trọng chế độ giảm chuyển động của thiết bị'), false);
  assert.equal(aboutHtml.includes('nghiên cứu học thuật'), false);

  assert.equal(aboutHtml.includes('data-testid="about.hero.stats"'), true);
  assert.equal(aboutHtml.includes('<strong>5 trò chơi</strong>'), true);
  assert.equal(aboutHtml.includes('Phòng thử giọng &amp; Lộ trình 10 nhóm đối âm'), true);
  assert.match(aboutHtml, /<details[^>]*data-testid="about\.evidence-fence"/);
  assert.equal(aboutHtml.includes('data-testid="about.vn-law-commitment"'), true);
  assert.match(aboutHtml, /<details[^>]*data-testid="about\.vn-law-details"/);
  for (const statute of [
    '91/2025/QH15',
    '356/2025/NĐ-CP',
    '102/2016/QH13',
    '24/2018/QH14',
    '116/2025/QH15',
    '134/2025/QH15',
  ]) {
    assert.equal(aboutHtml.includes(statute), true, `Missing ${statute} in collapsed legal list`);
  }

  for (const persona of PERSONA_SHOWCASE_ITEMS) {
    const joined = [persona.headline, persona.summary, ...persona.highlights].join(' ');
    assert.equal(joined.includes('60fps'), false);
    assert.equal(joined.includes('%'), false);
  }
  assert.deepEqual(scanTextForForbiddenUiTerms(aboutPlain), []);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(aboutPlain), []);
  assert.deepEqual(auditTextForOutdatedVnLegalCitations(aboutPlain), []);
});

test('V21-03: Header/footer declutter, landing initialTab="tones", library toolbar speed toggle, and cross-surface de-jargon', () => {
  // 1. AppHeader shortened desktop labels & demo-cta restricted to surface="about"
  const homeHeaderHtml = renderToStaticMarkup(
    React.createElement(AppHeader, { surface: 'home', currentPathname: '/' }),
  );
  const adultHeaderHtml = renderToStaticMarkup(
    React.createElement(AppHeader, { surface: 'home', userRole: 'PARENT', currentPathname: '/' }),
  );
  const aboutHeaderHtml = renderToStaticMarkup(
    React.createElement(AppHeader, { surface: 'about', currentPathname: '/about' }),
  );
  assert.equal(homeHeaderHtml.includes('>Lộ trình</a>'), true);
  assert.equal(homeHeaderHtml.includes('>Thử giọng</a>'), true);
  assert.equal(homeHeaderHtml.includes('>Quản lý</a>'), true);
  assert.equal(adultHeaderHtml.includes('>Quản lý</a>'), true);
  assert.equal(homeHeaderHtml.includes('data-testid="app.header.demo-cta"'), false);
  assert.equal(aboutHeaderHtml.includes('data-testid="app.header.demo-cta"'), true);

  // 2. Child locked footer vs 2-zone adult footer
  const childFooterHtml = renderToStaticMarkup(
    React.createElement(AppFooter, { variant: 'home', hideAdultLinks: true }),
  );
  assert.equal(
    childFooterHtml.includes('SpeakUp Kids · Cùng Chim Chích luyện phát âm mỗi ngày'),
    true,
  );
  assert.equal(childFooterHtml.includes('91/2025/QH15'), false);

  const adultFooterHtml = renderToStaticMarkup(React.createElement(AppFooter, { variant: 'home' }));
  assert.equal(adultFooterHtml.includes('91/2025/QH15'), true);
  assert.equal((adultFooterHtml.match(/class="app-footer-col"/g) ?? []).length, 2);

  // 3. GuestLandingSections passes initialTab="tones" & removes redundant strips
  const landingHtml = renderToStaticMarkup(
    React.createElement(GuestLandingSections, {
      apiUrl: 'http://localhost:4000/v1',
      exercises: [],
      exerciseId: '',
      exercise: undefined,
      playingModelAudio: false,
      playingPreviewId: null,
      playbackRate: 1,
      homeQuickTryGroup: GUEST_QUICK_TRY_GROUPS[0]!.slug,
      playableHeroDeck: [],
      activeQuickTryGroupMeta: GUEST_QUICK_TRY_GROUPS[0]!,
      onGuestHeroStart: () => {},
      onRevealLogin: () => {},
      onAuthenticated: () => {},
      onChangeQuickTryGroup: () => {},
      onShuffleDeck: () => {},
      onSelectExercise: () => {},
      onPlayExercise: () => {},
    }),
  );
  assert.equal(landingHtml.includes('id="landing-tab-guardian" aria-selected="true"'), true);
  assert.equal(landingHtml.includes('id="landing-tab-child" aria-selected="false"'), true);
  assert.equal(landingHtml.includes('v30-stage-strip'), false);
  assert.equal(landingHtml.includes('home-steps-inline'), false);
  assert.equal(landingHtml.includes('60fps'), false);
  assert.equal(stripHtml(landingHtml).includes('%'), false);

  const defaultShowcaseHtml = renderToStaticMarkup(
    React.createElement(LandingSegmentedShowcase, {}),
  );
  assert.equal(
    defaultShowcaseHtml.includes('id="landing-tab-child" aria-selected="true"'),
    true,
  );

  // 4. Library toolbar speed toggle, single pagination summary, and trimmed hero outbound CTAs
  const libHtml = renderToStaticMarkup(
    React.createElement(VoiceLibraryShowcase, { initialExercises: [], autoFetch: false }),
  );
  assert.equal(libHtml.includes('Phòng Thử Giọng Nón Lá'), false);
  assert.equal(libHtml.includes('data-testid="library.open-hoc"'), true);
  assert.equal(libHtml.includes('data-testid="library.speed.slow"'), true);
  assert.equal(libHtml.includes('data-testid="library.speed.normal"'), true);
  assert.equal(stripHtml(libHtml).includes('%'), false);

  // 5. Onboarding single footnote + source-level de-jargon verification
  const wizardHtml = renderToStaticMarkup(
    React.createElement(OnboardingWizard, {
      childrenList: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          nickname: 'Bé Na',
          ageBand: '7-8',
          consentActive: false,
          dataEpoch: 1,
        },
      ],
      childId: '11111111-1111-4111-8111-111111111111',
      nickname: '',
      busy: false,
      consentBusy: false,
      unconfirmedRevocations: new Set<string>(),
      onSelectChild: () => {},
      onChangeNickname: () => {},
      onCreateChild: () => {},
      onConsent: () => {},
      onOpenParentGate: () => {},
      onLogout: () => {},
    }),
  );
  assert.equal((wizardHtml.match(/91\/2025\/QH15/g) ?? []).length, 1);

  const childPracticeSrc = fs.readFileSync(
    path.join(APP_DIR, '_ui', 'child-practice-view.tsx'),
    'utf8',
  );
  assert.equal((childPracticeSrc.match(/<MouthGymWarmup\b/g) ?? []).length, 1);
  assert.equal(childPracticeSrc.includes('trên bộ nhớ tạm'), false);
  assert.equal(childPracticeSrc.includes('ngay trên thiết bị'), true);
  assert.equal(/Phản hồi \$\{Math\.round/.test(childPracticeSrc), false);

  const planSrc = fs.readFileSync(path.join(APP_DIR, 'PracticePlanPanel.tsx'), 'utf8');
  assert.equal(planSrc.includes('lượt chưa review'), false);
  assert.equal(planSrc.includes('kế hoạch revision'), false);

  const gdSrc = fs.readFileSync(path.join(APP_DIR, '_ui', 'guardian-dashboard.tsx'), 'utf8');
  assert.equal(gdSrc.includes('Chi tiết review'), false);
  assert.equal(gdSrc.includes('đồng hành review'), false);

  const wsSrc = fs.readFileSync(path.join(APP_DIR, '_ui', 'adult-workspace-view.tsx'), 'utf8');
  assert.equal(wsSrc.includes('Nhập >= 3 ký tự'), false);
  assert.equal(wsSrc.includes('{c.docPath} {c.section}'), false);

  const adminSrc = fs.readFileSync(path.join(APP_DIR, '_ui', 'admin-console.tsx'), 'utf8');
  assert.equal(adminSrc.includes('Đối chiếu âm thanh 16 kHz'), false);
  assert.equal(adminSrc.includes('aiDraftResult.provenance.modelId'), false);

  const thuMauSrc = fs.readFileSync(
    path.join(APP_DIR, 'quan-tri', 'thu-mau', 'voice-sample-recorder-panel.tsx'),
    'utf8',
  );
  assert.equal(thuMauSrc.includes('nghiên cứu học thuật'), false);
  assert.equal(thuMauSrc.includes('16 KHZ MONO 16-BIT PCM WAV'), true);
});

test('V21-04: /phu-huynh 7-day recentDays Math.max merge, folded A4 <details> sheet, 10-group Tonight Plan, and <370-line 0-% invariants', () => {
  // 1. 7-day recentDays integration across offsets -6..0
  const bars = buildSevenDayPracticeBars({
    anchorDayIso: '2026-04-19',
    todayMinutes: 6,
    reportDaily: [
      { date: '2026-04-14', observedAttempts: 2, eligibleObservations: 2, matchedObservations: 2 }, // session est = 3
      { date: '2026-04-17', observedAttempts: 4, eligibleObservations: 4, matchedObservations: 3 }, // session est = 6
    ],
    report: {
      dailyStreakSummary: {
        learnerProfile: 'NORTH_STANDARD',
        dailyGoalMinutes: 5,
        todayMinutes: 6,
        todayXp: 50,
        goalMetToday: true,
        streakDays: 4,
        streakFreezes: 1,
        freezeUsedRecently: false,
        dueReviewCount: 0,
        masteredBox5Count: 3,
        recentDays: [
          { date: '2026-04-13', minutes: 5, xp: 40, lessonsCompleted: 2, goalMet: true },
          { date: '2026-04-14', minutes: 8, xp: 60, lessonsCompleted: 3, goalMet: true }, // 8 > 3
          { date: '2026-04-17', minutes: 4, xp: 30, lessonsCompleted: 1, goalMet: false }, // 4 < 6 -> 6
          { date: '2026-04-18', minutes: 7, xp: 50, lessonsCompleted: 2, goalMet: true }, // /hoc or /mua-chu only!
        ],
      },
    },
  });
  assert.equal(bars.length, 7);
  assert.deepEqual(
    bars.map(b => [b.date, b.minutes]),
    [
      ['2026-04-13', 5],
      ['2026-04-14', 8],
      ['2026-04-15', 0],
      ['2026-04-16', 0],
      ['2026-04-17', 6],
      ['2026-04-18', 7],
      ['2026-04-19', 6],
    ],
  );

  // Also verify report.dailyStreak.recentDays alias
  const aliasBars = buildSevenDayPracticeBars({
    anchorDayIso: '2026-04-19',
    report: {
      dailyStreak: {
        recentDays: [{ date: '2026-04-16', minutes: 9, lessonsCompleted: 3 }],
      },
    },
  });
  assert.equal(aliasBars.find(b => b.date === '2026-04-16')?.minutes, 9);

  // P2-4: When dailyPath hasn't loaded (anchorDayIso omitted), anchor falls back to today in Asia/Ho_Chi_Minh, NEVER report.daily.at(-1).date
  const todayHcm = getTodayHoChiMinhIso();
  const unanchoredBars = buildSevenDayPracticeBars({
    reportDaily: [
      { date: '2025-01-10', observedAttempts: 3, eligibleObservations: 3, matchedObservations: 2 },
    ],
    report: {
      daily: [
        { date: '2025-01-10', observedAttempts: 3, eligibleObservations: 3, matchedObservations: 2 },
      ],
      dailyStreak: {
        recentDays: [{ date: '2025-01-10', minutes: 8, lessonsCompleted: 2 }],
      },
    },
  });
  assert.equal(unanchoredBars.at(-1)?.date, todayHcm);
  assert.notEqual(unanchoredBars.at(-1)?.date, '2025-01-10');

  // 2. Tonight Plan matrix: all 10 phoneme groups x 2 ageBands x 2 learnerProfiles + P1-7 phonological rules
  assert.equal(CANONICAL_TONIGHT_PHONEME_GROUPS.length, 10);
  const singleSoundMinimalGroups = new Set([
    'l/n',
    'tr/ch',
    's/x',
    'r/d/gi',
    'hỏi/ngã',
    'n/ng',
    't/c',
    'm/p',
  ]);
  const northernMergedSpellingGroups = new Set(['tr/ch', 's/x', 'r/d/gi', 'ng/ngh']);
  for (const group of CANONICAL_TONIGHT_PHONEME_GROUPS) {
    for (const ageBand of ['4-6', '7-8'] as const) {
      for (const learnerProfile of ['NORTH_STANDARD', 'ETHNIC_MINORITY'] as const) {
        const plan = buildGuardianTonightPlan({
          focusGroupOverride: group,
          ageBand,
          learnerProfile,
        });
        assert.equal(plan.focusGroup, group);
        assert.equal(plan.totalMinutes, 5);
        assert.equal(plan.steps.length, 3);
        assert.equal(
          plan.steps.reduce((sum, step) => sum + step.minutes, 0),
          5,
        );
        if (singleSoundMinimalGroups.has(group)) {
          assert.equal(
            isGenuinePhonologicalMinimalPair(plan.sampleWords[0], plan.sampleWords[1], group),
            true,
            `Expected ${group} sampleWords (${plan.sampleWords.join(' / ')}) to be a true 1-sound minimal pair`,
          );
        }
        if (group === 'c/k/q') {
          assert.deepEqual(plan.sampleWords, ['ca', 'qua']);
        }
        if (group === 'ng/ngh') {
          assert.deepEqual(plan.sampleWords, ['ngô', 'nghê']);
        }
        if (group === 'l/n') {
          assert.equal(plan.steps[0].instruction.includes('hai bên lưỡi'), true);
          assert.equal(plan.steps[0].instruction.includes('chính tả'), true);
          assert.equal(plan.steps[0].instruction.includes('hai bên má'), false);
        }
        if (northernMergedSpellingGroups.has(group)) {
          assert.equal(
            plan.steps[0].instruction.includes('phân biệt khi nghe và viết đúng chính tả'),
            true,
          );
          assert.equal(plan.steps[0].instruction.includes('rung nhẹ đầu lưỡi'), false);
          assert.equal(plan.steps[0].instruction.includes('theo giọng Bắc tự nhiên'), false);
        }
        if (ageBand === '4-6') {
          assert.equal(plan.steps[1].title.includes('Chỉ đồ vật'), true);
        } else {
          assert.equal(plan.steps[1].title.includes('Thám tử'), true);
          assert.equal(plan.steps[1].instruction.includes('đổi'), true);
        }
        if (learnerProfile === 'ETHNIC_MINORITY') {
          assert.equal(plan.steps[0].instruction.includes('0,8×'), true);
        }
        const serialized = JSON.stringify(plan);
        assert.equal(serialized.includes('%'), false);
        assert.equal(serialized.toLowerCase().includes('dân tộc'), false);
        assert.equal(EMOJI_RX.test(serialized), false);
        assert.deepEqual(scanTextForForbiddenUiTerms(serialized), []);
      }
    }
  }

  // 3. GuardianOverviewView SSR: Tonight card, folded A4 <details>, PII-free & ethnic-label-free A4 sheet (P1-8) + today anchor when dailyPath is null (P2-4)
  const childId = '22222222-2222-4222-8222-222222222222';
  const guardianHtml = renderToStaticMarkup(
    React.createElement(GuardianOverviewView, {
      initialToken: 'guardian-token',
      initialUser: { userId: '33333333-3333-4333-8333-333333333333', role: 'PARENT' },
      initialChildren: [
        {
          id: childId,
          nickname: 'BiệtDanhRiêngCủaBé',
          ageBand: '7-8',
          consentActive: true,
          dataEpoch: 1,
          learnerProfile: 'ETHNIC_MINORITY',
          dailyGoalMinutes: 10,
          focusPhonemePairs: ['n/ng'],
        },
      ],
      initialChildId: childId,
      initialDailyPath: null,
      autoFetch: false,
    }),
  );
  assert.equal(guardianHtml.includes('data-testid="phu-huynh.tonight-card"'), true);
  assert.equal(guardianHtml.includes('Gợi ý 5 phút tối nay cùng con'), true);
  assert.match(guardianHtml, /<details[^>]*data-testid="phu-huynh\.a4-disclosure"/);
  assert.equal(guardianHtml.includes('Xem bản in phiếu theo dõi tuần (A4)'), true);
  assert.equal(guardianHtml.includes('data-testid="phu-huynh.a4-tonight-plan"'), true);
  assert.equal(guardianHtml.toLowerCase().includes('dân tộc'), false);

  const a4SheetMatch = guardianHtml.match(
    /<section[^>]*data-testid="phu-huynh\.a4-print-sheet"[^>]*>([\s\S]*?)<\/section>/,
  );
  assert.ok(a4SheetMatch, 'Expected A4 print sheet section in GuardianOverviewView SSR');
  assert.equal(
    a4SheetMatch[1]!.includes('BiệtDanhRiêngCủaBé'),
    false,
    'Entire A4 print sheet must contain zero child nickname PII',
  );
  assert.equal(
    a4SheetMatch[1]!.toLowerCase().includes('dân tộc'),
    false,
    'Entire A4 print sheet must contain zero sensitive ethnic-origin wording',
  );
  assert.equal(a4SheetMatch[1]!.includes('Phiếu đồng hành luyện nói · Bé (7-8 tuổi)'), true);
  assert.equal(a4SheetMatch[1]!.includes('Chế độ nghe chậm 0,8×'), true);
  assert.equal(stripHtml(guardianHtml).includes('%'), false);

  // 4. Hard directory invariants on apps/web/app/phu-huynh/*
  const phDir = path.join(APP_DIR, 'phu-huynh');
  for (const name of fs.readdirSync(phDir)) {
    const raw = fs.readFileSync(path.join(phDir, name), 'utf8');
    const lineCount = raw.split(/\r?\n/).length;
    assert.ok(lineCount < 370, `Expected phu-huynh/${name} < 370 lines, got ${lineCount}`);
    if (name === 'guardian-overview-view.tsx') {
      assert.ok(lineCount < 365, `Expected guardian-overview-view.tsx < 365 lines, got ${lineCount}`);
      assert.equal(
        raw.includes('const [createConsentChecked, setCreateConsentChecked] = useState(false)'),
        true,
      );
    }
    assert.equal(raw.includes('%'), false, `Expected zero % character in phu-huynh/${name}`);
  }
});
