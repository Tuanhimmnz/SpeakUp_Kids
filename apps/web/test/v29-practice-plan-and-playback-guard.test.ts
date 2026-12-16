import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  Exercise,
  PracticePlanResponse,
  RecommendationResponse,
  scanTextForForbiddenUiTerms,
  type ExerciseSnapshot,
} from '@speakup/contracts';
import {
  CANONICAL_PAIR_GROUPS,
  PLAN_PAIR_FILTER_OPTIONS,
  PracticePlanPanel,
  formatFocusPhonemeBadge,
  matchChildFocusPhonemePair,
  matchesPlanPairGroup,
  normalizePlanPairGroupKey,
} from '../app/PracticePlanPanel';
import {
  applySampleAudioPlaybackRateAndPitch,
  createSamplePlaybackController,
  type SampleAudioElementLike,
} from '../app/_ui/sample-playback-guard';
import {
  ADULT_AUTH_RESEND_COOLDOWN_SEC,
  AdultAuthPanel,
  computeAdultAuthResendRemainingSec,
  formatAdultAuthResendCooldownVi,
  normalizeAdultAuthEmail,
} from '../app/components/adult-auth-panel';

(globalThis as { React?: typeof React }).React = React;

const EMOJI_RX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu;

function stripHtmlTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

test('V29-B01: PracticePlanPanel supports all 10 canonical phoneme groups (including -n/-ng, -t/-c, -m/-p) across filters, badges, and focus prioritization', () => {
  assert.equal(PLAN_PAIR_FILTER_OPTIONS.length, 11);
  assert.equal(CANONICAL_PAIR_GROUPS.size, 10);
  assert.deepEqual(
    PLAN_PAIR_FILTER_OPTIONS.map(([key]) => key),
    ['ALL', 'l/n', 'tr/ch', 's/x', 'r/d/gi', 'ng/ngh', 'c/k/q', 'hỏi/ngã', 'n/ng', 't/c', 'm/p'],
  );

  assert.equal(normalizePlanPairGroupKey('-n / -ng'), 'n/ng');
  assert.equal(normalizePlanPairGroupKey('-T/-C'), 't/c');
  assert.equal(normalizePlanPairGroupKey('m_p'), 'm/p');
  assert.equal(normalizePlanPairGroupKey('hoi/nga'), 'hỏi/ngã');

  assert.equal(formatFocusPhonemeBadge('l/n'), 'Đúng mục tiêu L / N');
  assert.equal(formatFocusPhonemeBadge('hỏi/ngã'), 'Đúng mục tiêu Hỏi / Ngã');
  assert.equal(formatFocusPhonemeBadge('n/ng'), 'Đúng mục tiêu -N / -NG');
  assert.equal(formatFocusPhonemeBadge('t/c'), 'Đúng mục tiêu -T / -C');
  assert.equal(formatFocusPhonemeBadge('m/p'), 'Đúng mục tiêu -M / -P');

  assert.equal(matchChildFocusPhonemePair('đèn lồng', ['n/ng']), 'n/ng');
  assert.equal(matchChildFocusPhonemePair('hạt thóc', ['-t/-c']), 't/c');
  assert.equal(matchChildFocusPhonemePair('tấm thảm', ['m/p']), 'm/p');
  assert.equal(
    matchesPlanPairGroup('bánh dày', 'n/ng'),
    false,
    'Palatal -nh ("bánh dày") must not false-trigger alveolar/velar n/ng',
  );

  // Verify open-syllable & palatal-only word ("bánh mì") does NOT match n/ng, t/c, or m/p
  assert.equal(matchesPlanPairGroup('bánh mì', 'n/ng'), false);
  assert.equal(matchesPlanPairGroup('sách mới', 't/c'), false);
  assert.equal(matchesPlanPairGroup('hoa đào', 'm/p'), false);

  const makeEx = (idx: number, title: string, targetText: string): ExerciseSnapshot =>
    Exercise.parse({
      id: `66666666-6666-4666-8666-66666666660${idx}`,
      title,
      targetText,
      acceptedAnswers: [targetText],
      contentUnit: 'WORD',
      interactionMode: 'LISTEN_REPEAT',
      version: 1,
      maxAttempts: 5,
      modelAudio: '/audio/curated-vi/la.wav',
      promptImage: null,
    });

  const exPlain1 = makeEx(1, 'Quả mơ vàng', 'quả mơ');
  const exCodaNng = makeEx(2, 'Đèn lồng đỏ', 'đèn lồng');
  const exPlain3 = makeEx(3, 'Hoa đào tươi', 'hoa đào');
  const exCodaTc = makeEx(4, 'Hạt thóc mới', 'hạt thóc');
  const exCodaMp = makeEx(5, 'Tấm thảm êm', 'tấm thảm');

  const childId = '77777777-7777-4777-8777-777777777777';
  const suggestions = RecommendationResponse.parse({
    generatedAt: '2026-12-16T00:00:00.000Z',
    ruleVersion: 'practice-recommendation-v1',
    calibrated: false,
    dataEpoch: 1,
    planRevision: 1,
    window: {
      fromUtc: '2026-12-02T00:00:00.000Z',
      toUtc: '2026-12-16T00:00:00.000Z',
      days: 14,
    },
    items: [
      {
        rank: 1,
        exercise: exPlain1,
        reasonCode: 'COLD_START',
        reason: 'Bài luyện khởi động nhẹ nhàng.',
        eligibleObservations: 1,
        matchedObservations: 1,
        notMatchedObservations: 0,
        lastPracticedAt: null,
      },
      {
        rank: 2,
        exercise: exCodaNng,
        reasonCode: 'COLD_START',
        reason: 'Bài luyện khép âm cuối rõ ràng.',
        eligibleObservations: 1,
        matchedObservations: 0,
        notMatchedObservations: 1,
        lastPracticedAt: null,
      },
    ],
    availableExercises: [exPlain1, exCodaNng, exPlain3, exCodaTc, exCodaMp],
  });

  const plan = PracticePlanResponse.parse({
    dataEpoch: 1,
    revisions: [
      {
        revision: 1,
        dataEpoch: 1,
        exerciseIds: [exPlain1.id],
        pinnedExerciseId: null,
        targetSessionsPerWeek: 4,
        actorId: '88888888-8888-4888-8888-888888888888',
        reason: 'Kế hoạch khởi động tại nhà cho bé.',
        createdAt: '2026-12-16T00:00:00.000Z',
      },
    ],
  });

  const html = renderToStaticMarkup(
    React.createElement(PracticePlanPanel, {
      token: '',
      childId,
      focusPhonemePairs: ['n/ng'],
      initialSuggestions: suggestions,
      initialPlan: plan,
    }),
  );

  // Coda-focused suggestion ('Đèn lồng đỏ') sorts ahead of 'Quả mơ vàng' and displays -N / -NG badge
  const posCoda = html.indexOf('Đèn lồng đỏ');
  const posPlain = html.indexOf('Quả mơ vàng');
  assert.ok(posCoda >= 0 && posPlain > posCoda, 'Expected coda focus item sorted ahead');
  assert.ok(html.includes('Đúng mục tiêu -N / -NG'));
  assert.ok(html.includes('<option value="n/ng">-n / -ng</option>'));
  assert.ok(html.includes('<option value="t/c">-t / -c</option>'));
  assert.ok(html.includes('<option value="m/p">-m / -p</option>'));

  const plain = stripHtmlTags(html);
  assert.equal(plain.includes('%'), false);
  assert.equal((plain.match(EMOJI_RX) ?? []).length, 0);
  assert.deepEqual(scanTextForForbiddenUiTerms(plain), []);
});

test('V29-B02: SamplePlaybackController preserves slow 0.78x/0.8x playbackRate & preservesPitch across HTML5 media src load resets and chains caller onloadedmetadata', () => {
  let internalSrc = '';
  const mockAudio: SampleAudioElementLike = {
    get src() {
      return internalSrc;
    },
    set src(next: string) {
      internalSrc = next;
      // Simulate HTML5 media load algorithm resetting playbackRate to defaultPlaybackRate (1.0 if unset)
      this.playbackRate = this.defaultPlaybackRate ?? 1;
    },
    currentTime: 0,
    playbackRate: 1,
    defaultPlaybackRate: 1,
    preservesPitch: false,
    mozPreservesPitch: false,
    webkitPreservesPitch: false,
    crossOrigin: null,
    onended: null,
    onerror: null,
    onloadedmetadata: null,
    pause() {},
    play() {
      return Promise.resolve();
    },
  };

  const applied = applySampleAudioPlaybackRateAndPitch(mockAudio, 0.78);
  assert.equal(applied, 0.78);
  assert.equal(mockAudio.defaultPlaybackRate, 0.78);
  assert.equal(mockAudio.playbackRate, 0.78);
  assert.equal(mockAudio.preservesPitch, true);
  assert.equal(mockAudio.mozPreservesPitch, true);
  assert.equal(mockAudio.webkitPreservesPitch, true);

  const controller = createSamplePlaybackController({ speakerTailMs: 0 });
  let callerMetadataFired = 0;

  const tokenSlow = controller.startPlayback({
    itemKey: 'slow-item',
    audio: mockAudio,
    src: '/audio/curated-vi/la.wav',
    playbackRate: 0.8,
    configureAudio: audioEl => {
      audioEl.onloadedmetadata = () => {
        callerMetadataFired += 1;
      };
    },
  });
  assert.equal(tokenSlow, 1);
  assert.equal(mockAudio.defaultPlaybackRate, 0.8);
  assert.equal(mockAudio.playbackRate, 0.8);
  assert.equal(mockAudio.preservesPitch, true);

  // Simulate browser resetting playbackRate -> 1.0 asynchronously right before firing loadedmetadata
  mockAudio.playbackRate = 1.0;
  mockAudio.preservesPitch = false;
  assert.equal(typeof mockAudio.onloadedmetadata, 'function');
  mockAudio.onloadedmetadata?.call(mockAudio, { type: 'loadedmetadata' });

  assert.equal(
    mockAudio.playbackRate,
    0.8,
    'onloadedmetadata must restore slow 0.8x playbackRate after HTML5 load reset',
  );
  assert.equal(mockAudio.defaultPlaybackRate, 0.8);
  assert.equal(mockAudio.preservesPitch, true);
  assert.equal(callerMetadataFired, 1, 'Caller configureAudio onloadedmetadata must still fire');

  // Stale loadedmetadata handler captured before a newer 1.0x playback must NOT overwrite 1.0x back to 0.8x
  const staleMetadataFromSlow = mockAudio.onloadedmetadata;
  controller.startPlayback({
    itemKey: 'normal-item',
    audio: mockAudio,
    src: '/audio/curated-vi/no.wav',
    playbackRate: 1,
  });
  assert.equal(mockAudio.playbackRate, 1);
  assert.equal(mockAudio.defaultPlaybackRate, 1);
  staleMetadataFromSlow?.call(mockAudio, { type: 'loadedmetadata' });
  assert.equal(
    mockAudio.playbackRate,
    1,
    'Stale token loadedmetadata callback must be ignored',
  );
});

test('V29-B03: AdultAuthPanel trims email across all /auth/otp/* endpoints and enforces 60s client-side OTP resend cooldown with zero % or emojis', () => {
  assert.equal(ADULT_AUTH_RESEND_COOLDOWN_SEC, 60);
  assert.equal(normalizeAdultAuthEmail('  phu.huynh@example.com \t\n'), 'phu.huynh@example.com');
  assert.equal(computeAdultAuthResendRemainingSec(100_000, 100_000), 0);
  assert.equal(computeAdultAuthResendRemainingSec(142_200, 100_000), 43);
  assert.equal(computeAdultAuthResendRemainingSec(200_000, 100_000), 60);

  const activeCopy = formatAdultAuthResendCooldownVi(42);
  const readyCopy = formatAdultAuthResendCooldownVi(0);
  assert.equal(activeCopy, 'Có thể gửi lại mã sau 42 giây');
  assert.equal(readyCopy, 'Đã có thể gửi lại mã OTP mới');
  assert.equal(activeCopy.includes('%'), false);
  assert.equal(readyCopy.includes('%'), false);
  assert.equal((activeCopy.match(EMOJI_RX) ?? []).length, 0);

  // Static source audit: zero untrimmed `{ email }` or `{ email,` object literals in /auth/otp/* requests
  const authSrcPath = path.resolve(
    process.cwd(),
    'apps',
    'web',
    'app',
    'components',
    'adult-auth-panel.tsx',
  );
  const authSrc = fs.readFileSync(authSrcPath, 'utf8');
  assert.equal(
    /,\s*\{\s*email\s*[,}]/u.test(authSrc),
    false,
    'All /auth/otp/* payloads must send trimmed cleanEmail/targetEmail instead of raw { email }',
  );
  assert.ok(authSrc.includes('data-testid="adult-auth.resend-cooldown"'));

  const html = renderToStaticMarkup(
    React.createElement(AdultAuthPanel, {
      apiUrl: 'http://localhost:4000/v1',
      onAuthenticated: () => {},
    }),
  );
  assert.ok(html.includes('data-testid="home.auth"'));
  assert.ok(html.includes('data-testid="home.auth.tab.login"'));
  assert.ok(html.includes('data-testid="home.auth.tab.register"'));
  assert.ok(html.includes('data-testid="home.auth.tab.forgot"'));
  assert.ok(html.includes('data-testid="home.auth.submit"'));
  const plain = stripHtmlTags(html);
  assert.equal(plain.includes('%'), false);
  assert.equal((plain.match(EMOJI_RX) ?? []).length, 0);
});
