import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  formatVietnameseG2pUnitDisplay,
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
} from '@speakup/contracts';
import {
  NonLaVoiceLab,
  formatVoiceLabSyllableUnitBadges,
  type VoiceLabTranscribeResult,
} from '../app/_ui/non-la-voice-lab';
import {
  WordRainCanvas,
  launchWarmupSlowAudioPreview,
  resolveWordRainWarmupPreview,
  type WarmupPreviewAudioLike,
} from '../app/components/word-rain/word-rain-canvas';
import type { WordRainPhonemeGroup } from '../app/components/word-rain/word-rain-engine';
import { WORD_RAIN_LEXICON } from '../app/components/word-rain/word-rain-words';
import type { RunnerFocusGroup } from '../app/components/speech-games/nonla-runner-arcade';
import { formatHocG2pUnitDisplay } from '../app/hoc/hoc-phoneme-display';
import {
  NonLaJumpScreen,
  classifyNonLaJumpCaptureInteraction,
  resolveNonLaJumpWarmupPreview,
} from '../app/non-la-jump/page';

(globalThis as { React?: typeof React }).React = React;

const WEB_DIR = path.resolve(process.cwd(), 'apps', 'web');
const APP_DIR = path.join(WEB_DIR, 'app');
const PUBLIC_DIR = path.join(WEB_DIR, 'public');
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

test('V24-B01: hoc-phoneme-display.ts converges onto @speakup/contracts formatVietnameseG2pUnitDisplay as single source of truth', () => {
  const hocDisplaySrc = fs.readFileSync(
    path.join(APP_DIR, 'hoc', 'hoc-phoneme-display.ts'),
    'utf8',
  );
  const lineCount = hocDisplaySrc.split(/\r?\n/).length;
  assert.equal(hocDisplaySrc.includes("from '@speakup/contracts'"), true);
  assert.equal(hocDisplaySrc.includes('formatVietnameseG2pUnitDisplay'), true);
  assert.ok(
    lineCount < 30,
    `Expected hoc-phoneme-display.ts to be a thin wrapper (< 30 lines), got ${lineCount}`,
  );
  assert.equal(hocDisplaySrc.includes('OFFGLIDE_RIME_MAP'), false);

  const cases: ReadonlyArray<readonly ['initial' | 'rime', string, string | undefined, string]> = [
    ['initial', '∅', 'ăn', 'âm mở'],
    ['initial', '', 'áo', 'âm mở'],
    ['initial', 'd_', 'đẹp', 'đ'],
    ['initial', 'f', 'phở', 'ph'],
    ['initial', 'k', 'cái', 'c'],
    ['initial', 'k', 'kiến', 'k'],
    ['initial', 'k', 'quả', 'qu'],
    ['initial', 'z', 'gió', 'gi'],
    ['initial', 'z', 'dép', 'd'],
    ['initial', 'ng', 'nghệ', 'ngh'],
    ['initial', 'ng', 'ngôi', 'ng'],
    ['initial', 'g', 'ghế', 'gh'],
    ['initial', 'g', 'gà', 'g'],
    ['rime', 'aj', 'cái', 'ai'],
    ['rime', 'ăj', 'tay', 'ay'],
    ['rime', 'âj', 'cây', 'ây'],
    ['rime', 'aw', 'sao', 'ao'],
    ['rime', 'ăw', 'đau', 'au'],
    ['rime', 'âw', 'câu', 'âu'],
    ['rime', 'ew', 'mèo', 'eo'],
    ['rime', 'êw', 'kêu', 'êu'],
    ['rime', 'oj', 'voi', 'oi'],
    ['rime', 'ôj', 'ngôi', 'ôi'],
    ['rime', 'ơj', 'bơi', 'ơi'],
    ['rime', 'uj', 'núi', 'ui'],
    ['rime', 'ưj', 'gửi', 'ưi'],
    ['rime', 'iw', 'díu', 'iu'],
    ['rime', 'ưw', 'cứu', 'ưu'],
    ['rime', 'iêw', 'diều', 'iêu'],
    ['rime', 'iêw', 'yêu', 'yêu'],
    ['rime', 'uôj', 'chuối', 'uôi'],
    ['rime', 'ươj', 'bưởi', 'ươi'],
    ['rime', 'ươw', 'hươu', 'ươu'],
    ['rime', 'iê', 'mía', 'ia'],
    ['rime', 'ươ', 'sữa', 'ưa'],
    ['rime', 'uô', 'mùa', 'ua'],
    ['rime', 'wa', 'hoa', 'oa'],
    ['rime', 'wa', 'quả', 'a'],
  ];

  for (const [kind, raw, word, expected] of cases) {
    const fromContracts = formatVietnameseG2pUnitDisplay(kind, raw, word);
    const fromHoc = formatHocG2pUnitDisplay(kind, raw, word);
    assert.equal(fromContracts, expected);
    assert.equal(fromHoc, fromContracts);
  }
});

test('V24-B02: /voice-lab 3-part phoneme badges format raw Python G2P tokens into Vietnamese school orthography with 0 raw leaks', () => {
  const zeroOnsetBadges = formatVoiceLabSyllableUnitBadges({
    text: 'ăn',
    initial: { expected: '∅', heard: '∅', ok: true },
    rime: { expected: 'ăn', heard: 'ăng', ok: false },
    tone: { expected: 'ngang', heard: 'ngang', ok: true },
  });
  assert.equal(zeroOnsetBadges.initialLabel, 'âm mở · Chuẩn');
  assert.equal(zeroOnsetBadges.rimeLabel, 'ăn → ăng');
  assert.equal(zeroOnsetBadges.toneLabel, 'ngang · Chuẩn');

  const droppedRimeBadges = formatVoiceLabSyllableUnitBadges({
    text: 'lửa',
    initial: { expected: 'l', heard: '', ok: false },
    rime: { expected: 'ươ', heard: '∅', ok: false },
    tone: { expected: 'hỏi', heard: '', ok: false },
  });
  assert.equal(droppedRimeBadges.initialLabel, 'l → chưa rõ');
  assert.equal(droppedRimeBadges.rimeLabel, 'ưa → chưa khép');
  assert.equal(droppedRimeBadges.toneLabel, 'hỏi → chưa rõ');

  const rawG2pResult: VoiceLabTranscribeResult = {
    rawTranscript: 'ăn tao cái rió ghệ bờ quả',
    normalizedTranscript: 'ăn tao cái rió ghệ bờ quả',
    speechDetected: true,
    durationSeconds: 2.1,
    rms: 0.052,
    latencyMs: 142,
    modelName: 'wav2vec2-vi-north-pron-v2',
    calibrated: true,
    targetText: 'ăn đau cái gió nghệ phở quả',
    contrastText: 'ăn lau cái đó kệ mở cả',
    matchedSide: 'NEITHER',
    focusVerdict: 'UNSURE',
    pronunciationModel: 'wav2vec2-vi-north-pron-v2',
    pronunciationScore: {
      overallVerdict: 'CONFUSED',
      coachingHint: 'Giữ nhịp môi và đầu lưỡi rõ ở từng tiếng.',
      modelId: 'wav2vec2-vi-north-pron-v2',
      calibrated: true,
      latencyMs: 142,
      syllables: [
        {
          text: 'ăn',
          verdict: 'CORRECT',
          hint: 'Âm mở gọn gàng.',
          initial: { expected: '∅', heard: '∅', ok: true },
          rime: { expected: 'ăn', heard: 'ăn', ok: true },
          tone: { expected: 'ngang', heard: 'ngang', ok: true },
        },
        {
          text: 'đau',
          verdict: 'CONFUSED',
          hint: 'Rung nhẹ dây thanh ở âm đ và khép môi nhanh ở vần au.',
          initial: { expected: 'd_', heard: 't', ok: false },
          rime: { expected: 'ăw', heard: 'aw', ok: false },
          tone: { expected: 'ngang', heard: 'ngang', ok: true },
        },
        {
          text: 'cái',
          verdict: 'CORRECT',
          hint: 'Rõ tiếng cái.',
          initial: { expected: 'k', heard: 'k', ok: true },
          rime: { expected: 'aj', heard: 'aj', ok: true },
          tone: { expected: 'sắc', heard: 'sắc', ok: true },
        },
        {
          text: 'gió',
          verdict: 'CONFUSED',
          hint: 'Mở mặt lưỡi êm cho âm gi.',
          initial: { expected: 'z', heard: 'r', ok: false },
          rime: { expected: 'o', heard: 'o', ok: true },
          tone: { expected: 'sắc', heard: 'sắc', ok: true },
        },
        {
          text: 'nghệ',
          verdict: 'CONFUSED',
          hint: 'Ngân mũi nhẹ ở âm ngh.',
          initial: { expected: 'ng', heard: 'g', ok: false },
          rime: { expected: 'ê', heard: 'ê', ok: true },
          tone: { expected: 'nặng', heard: 'nặng', ok: true },
        },
        {
          text: 'phở',
          verdict: 'CONFUSED',
          hint: 'Chạm nhẹ răng trên vào môi dưới cho âm ph.',
          initial: { expected: 'f', heard: 'b', ok: false },
          rime: { expected: 'ơ', heard: 'ơ', ok: true },
          tone: { expected: 'hỏi', heard: 'hỏi', ok: true },
        },
        {
          text: 'quả',
          verdict: 'CORRECT',
          hint: 'Tròn môi gọn ở âm qu.',
          initial: { expected: 'k', heard: 'k', ok: true },
          rime: { expected: 'wa', heard: 'wa', ok: true },
          tone: { expected: 'hỏi', heard: 'hỏi', ok: true },
        },
      ],
    },
  };

  const html = renderToStaticMarkup(
    React.createElement(NonLaVoiceLab, {
      initialResult: rawG2pResult,
      autoProbe: false,
    }),
  );
  const plain = stripHtmlTags(html);

  assert.equal(html.includes('data-testid="voice-lab.onnx-syllables"'), true);
  assert.equal(html.includes('>âm mở · Chuẩn<'), true);
  assert.equal(html.includes('>đ → t<'), true);
  assert.equal(html.includes('>au → ao<'), true);
  assert.equal(html.includes('>c · Chuẩn<'), true);
  assert.equal(html.includes('>ai · Chuẩn<'), true);
  assert.equal(html.includes('>gi → r<'), true);
  assert.equal(html.includes('>ngh → gh<'), true);
  assert.equal(html.includes('>ph → b<'), true);
  assert.equal(html.includes('>qu · Chuẩn<'), true);
  assert.equal(html.includes('>a · Chuẩn<'), true);

  for (const rawLeak of ['∅', 'd_', 'ăw', 'aj', 'wa']) {
    assert.equal(
      plain.includes(rawLeak),
      false,
      `Voice Lab 3-part badges must not leak raw G2P token "${rawLeak}"`,
    );
  }
  assert.equal(plain.includes('%'), false);
  assert.equal(EMOJI_RX.test(html), false);
  assert.deepEqual(scanTextForForbiddenUiTerms(plain), []);
});

test('V24-B03: /mua-chu WordRainCanvas exposes 0,8x Northern warm-up preview, preloads existing WAVs, and stops cleanly on teardown/gameplay', async () => {
  const groups: readonly WordRainPhonemeGroup[] = [
    'L_N',
    'S_X',
    'TR_CH',
    'FINAL_CONSONANT',
    'TONE',
  ];

  for (const group of groups) {
    const preview = resolveWordRainWarmupPreview({
      apiUrl: 'http://127.0.0.1:4000/v1',
      phonemeGroup: group,
    });
    assert.ok(preview.word.length > 0);
    assert.ok(preview.modelAudioUrl.startsWith('/audio/'));
    assert.ok(preview.preloadUrls.length >= 1 && preview.preloadUrls.length <= 6);
    assert.equal(new Set(preview.preloadUrls).size, preview.preloadUrls.length);
    for (const relHref of preview.preloadUrls) {
      const diskPath = path.join(PUBLIC_DIR, relHref.replace(/^\//, ''));
      assert.equal(
        fs.existsSync(diskPath),
        true,
        `Expected WordRain warm-up WAV to exist on disk: ${relHref}`,
      );
    }
  }

  // Due review entry for active phonemeGroup takes warm-up priority
  const sxCandidates = WORD_RAIN_LEXICON.filter(
    e => e.phonemeGroup === 'S_X' && Boolean(e.modelAudioUrl),
  );
  assert.ok(sxCandidates.length >= 2);
  const customDue = sxCandidates[sxCandidates.length - 1]!;
  const prioritized = resolveWordRainWarmupPreview({
    apiUrl: 'http://127.0.0.1:4000/v1',
    phonemeGroup: 'S_X',
    dueReviewEntries: [customDue],
  });
  assert.equal(prioritized.word, customDue.word);
  assert.equal(prioritized.modelAudioUrl, customDue.modelAudioUrl);

  // Verify launchWarmupSlowAudioPreview sets 0.8x playbackRate and cleans up on stop()
  const states: boolean[] = [];
  let capturedRate = 1;
  let capturedDefaultRate = 1;
  let pauseCount = 0;
  let fakePlayer: (WarmupPreviewAudioLike & { triggerEnd: () => void }) | null = null;

  const createAudio = (): WarmupPreviewAudioLike => {
    const p: WarmupPreviewAudioLike & { triggerEnd: () => void } = {
      src: '',
      playbackRate: 1,
      defaultPlaybackRate: 1,
      onended: null,
      onerror: null,
      play: async () => {
        capturedRate = p.playbackRate;
        capturedDefaultRate = p.defaultPlaybackRate;
      },
      pause: () => {
        pauseCount += 1;
      },
      triggerEnd: () => {
        const cb = p.onended as (() => void) | null;
        cb?.();
      },
    };
    fakePlayer = p;
    return p;
  };

  launchWarmupSlowAudioPreview({
    audioHref: '/audio/curated-vi/non-la.wav',
    createAudio,
    onStateChange: playing => states.push(playing),
  });
  await new Promise(r => setTimeout(r, 5));
  assert.equal(capturedRate, 0.8);
  assert.equal(capturedDefaultRate, 0.8);
  fakePlayer!.triggerEnd();
  assert.deepEqual(states, [true, false]);

  // Verify stop() auto-stops immediately when gameplay starts
  states.length = 0;
  pauseCount = 0;
  const activeHandle = launchWarmupSlowAudioPreview({
    audioHref: '/audio/curated-vi/ngoi-sao.wav',
    createAudio,
    onStateChange: playing => states.push(playing),
  });
  await new Promise(r => setTimeout(r, 5));
  activeHandle.stop();
  assert.equal(pauseCount, 1);
  assert.deepEqual(states, [true, false]);

  // Verify SSR markup of WordRainCanvas
  const wrHtml = renderToStaticMarkup(
    React.createElement(WordRainCanvas, {
      apiUrl: 'http://127.0.0.1:4000/v1',
      ageBand: '4-6',
      learnerProfile: 'ETHNIC_MINORITY',
      focusPhonemeGroups: ['S_X'],
    }),
  );
  const wrPlain = stripHtmlTags(wrHtml);
  assert.equal(wrHtml.includes('data-testid="word-rain.warmup-preview-btn"'), true);
  assert.equal(wrPlain.includes('Nghe khởi động 0,8×:'), true);
  assert.equal(wrPlain.includes('%'), false);
  assert.equal(EMOJI_RX.test(wrHtml), false);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(wrPlain), []);

  const wrSrc = fs.readFileSync(
    path.join(APP_DIR, 'components', 'word-rain', 'word-rain-canvas.tsx'),
    'utf8',
  );
  assert.equal(wrSrc.includes('%'), false);
  assert.equal(EMOJI_RX.test(wrSrc), false);
  assert.equal(
    /\b(?:localStorage|sessionStorage|indexedDB)\b|document\.cookie/.test(wrSrc),
    false,
  );
});

test('V24-B04: /non-la-jump NonLaJumpScreen exposes 0,8x Northern warm-up preview, preloads verified WAVs, and auto-stops on gameplay/mic capture', () => {
  const runnerGroups: readonly RunnerFocusGroup[] = [
    'L_N',
    'S_X',
    'TR_CH',
    'FINAL_CODA',
    'TONE',
  ];

  for (const fg of runnerGroups) {
    const preview = resolveNonLaJumpWarmupPreview({
      apiUrl: 'http://127.0.0.1:4000/v1',
      focusGroup: fg,
    });
    assert.equal(preview.focusGroup, fg);
    assert.ok(preview.phrase.length > 0);
    assert.ok(preview.modelAudioUrl.startsWith('/audio/'));
    assert.ok(preview.preloadUrls.length >= 1 && preview.preloadUrls.length <= 6);
    assert.equal(new Set(preview.preloadUrls).size, preview.preloadUrls.length);
    for (const relHref of preview.preloadUrls) {
      const diskPath = path.join(PUBLIC_DIR, relHref.replace(/^\//, ''));
      assert.equal(
        fs.existsSync(diskPath),
        true,
        `Expected NonLaJump warm-up WAV to exist on disk: ${relHref}`,
      );
    }
  }

  // Verify auto-stop capture classifier on gameplay/mic buttons and focus switches
  assert.deepEqual(
    classifyNonLaJumpCaptureInteraction('non-la-jump.warmup-preview-btn'),
    { stopWarmup: false, nextFocusGroup: null },
  );
  for (const triggerId of [
    'nonla-runner.start-btn',
    'nonla-runner.guest-mic-consent-btn',
    'nonla-runner.sample-btn',
    'nonla-runner.ai-demo-btn',
    'nonla-runner.touch-jump',
    'nonla-runner.touch-duck',
    'nonla-runner.sim-jump',
    'nonla-runner.sim-duck',
    'nonla-runner.switch-l0',
    'nonla-runner.pause-btn',
  ]) {
    assert.deepEqual(
      classifyNonLaJumpCaptureInteraction(triggerId),
      { stopWarmup: true, nextFocusGroup: null },
      `Expected ${triggerId} to auto-stop warm-up preview`,
    );
  }
  assert.deepEqual(
    classifyNonLaJumpCaptureInteraction('nonla-runner.focus-TR_CH'),
    { stopWarmup: true, nextFocusGroup: 'TR_CH' },
  );

  const ethnicJumpHtml = renderToStaticMarkup(
    React.createElement(NonLaJumpScreen, {
      autoFetch: false,
      initialSelectedChildId: 'child-ethnic-1',
      initialChildren: [
        {
          id: 'child-ethnic-1',
          nickname: 'Bé Sơn',
          ageBand: '7-8',
          consentActive: true,
          learnerProfile: 'ETHNIC_MINORITY',
          focusPhonemePairs: ['tr/ch'],
          currentStage: null,
        },
      ],
    }),
  );
  const ethnicJumpPlain = stripHtmlTags(ethnicJumpHtml);
  assert.equal(ethnicJumpHtml.includes('data-testid="non-la-jump.warmup-preview-btn"'), true);
  assert.equal(ethnicJumpPlain.includes('Nghe khởi động 0,8×: Quyển vở'), true);
  assert.equal(ethnicJumpPlain.includes('%'), false);
  assert.equal(EMOJI_RX.test(ethnicJumpHtml), false);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(ethnicJumpPlain), []);

  const northTrchJumpHtml = renderToStaticMarkup(
    React.createElement(NonLaJumpScreen, {
      autoFetch: false,
      initialSelectedChildId: 'child-trch-1',
      initialChildren: [
        {
          id: 'child-trch-1',
          nickname: 'Bé Minh',
          ageBand: '7-8',
          consentActive: true,
          learnerProfile: 'NORTH_STANDARD',
          focusPhonemePairs: ['tr/ch'],
          currentStage: null,
        },
      ],
    }),
  );
  const northTrchJumpPlain = stripHtmlTags(northTrchJumpHtml);
  assert.equal(northTrchJumpPlain.includes('Nghe khởi động 0,8×: Tre xanh'), true);
  assert.equal(northTrchJumpPlain.includes('%'), false);

  const jumpPageSrc = fs.readFileSync(
    path.join(APP_DIR, 'non-la-jump', 'page.tsx'),
    'utf8',
  );
  const jumpLines = jumpPageSrc.split(/\r?\n/).length;
  assert.ok(jumpLines < 350, `Expected non-la-jump/page.tsx < 350 lines, got ${jumpLines}`);
  assert.equal(jumpPageSrc.includes('%'), false);
  assert.equal(EMOJI_RX.test(jumpPageSrc), false);
});
