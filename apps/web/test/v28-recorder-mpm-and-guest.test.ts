import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { scanTextForForbiddenUiTerms } from '@speakup/contracts';
import { GuestLandingSections } from '../app/_home/guest-landing-sections';
import {
  GUEST_QUICK_TRY_CARDS_BY_GROUP,
  GUEST_QUICK_TRY_GROUPS,
  collectGuestQuickTryPreloadAudioUrls,
} from '../app/_home/guest-quick-try-data';
import {
  GUEST_NORMAL_PLAYBACK_RATE,
  GUEST_SLOW_PLAYBACK_RATE,
  formatGuestSlowToggleLabelVi,
  toggleGuestSamplePlaybackRate,
} from '../app/_home/home-types';
import {
  DEFAULT_GUEST_SHOWCASE_DECK,
  LandingSegmentedShowcase,
  collectLandingShowcasePreloadAudioUrls,
} from '../app/_ui/landing-showcase';
import {
  MPM_DECIMATION_MIN_SAMPLE_RATE,
  countMpmNsdfMultiplyAdds,
  estimatePitchMpmFromTimeDomain,
} from '../app/components/speech-games/voice-turn-recorder';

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

function synthesizeHarmonicSignal(
  sampleRate: number,
  lengthSamples: number,
  fundamentalHz: number,
  harmonicAmplitudes: readonly number[],
): Float32Array {
  const out = new Float32Array(lengthSamples);
  for (let i = 0; i < lengthSamples; i++) {
    const t = i / sampleRate;
    let sample = 0;
    for (let h = 0; h < harmonicAmplitudes.length; h++) {
      sample += (harmonicAmplitudes[h] ?? 0) * Math.sin(2 * Math.PI * fundamentalHz * (h + 1) * t);
    }
    out[i] = sample * 0.24;
  }
  return out;
}

test('V28-B01: estimatePitchMpmFromTimeDomain cuts 48 kHz NSDF multiply-adds by 4.0x via [0.25, 0.5, 0.25] anti-aliased 2:1 decimation with < 0.15 Hz deviation across 85..520 Hz', () => {
  assert.equal(MPM_DECIMATION_MIN_SAMPLE_RATE, 40000);

  const fullMacs48k = countMpmNsdfMultiplyAdds(2048, 48000, false);
  const decimatedMacs48k = countMpmNsdfMultiplyAdds(2048, 48000, true);
  assert.equal(fullMacs48k, 708915);
  assert.equal(decimatedMacs48k, 177642);
  const macSpeedupRatio = fullMacs48k / decimatedMacs48k;
  assert.ok(
    macSpeedupRatio >= 3.98 && macSpeedupRatio <= 4.02,
    `Expected ~4.0x NSDF MAC reduction at 48 kHz, got ${macSpeedupRatio.toFixed(3)}x`,
  );

  // Sample rates below 40 kHz keep full-rate NSDF (1.0x MAC count)
  assert.equal(
    countMpmNsdfMultiplyAdds(2048, 24000, true),
    countMpmNsdfMultiplyAdds(2048, 24000, false),
  );

  // Sweep 85..520 Hz across both pure tones and rich 3-harmonic child/adult voices
  let maxDeviationHz = 0;
  for (let f0 = 85; f0 <= 520; f0 += 5) {
    const pure48k = synthesizeHarmonicSignal(48000, 2048, f0, [1.0]);
    const estDecPure = estimatePitchMpmFromTimeDomain(pure48k, 48000);
    const estFullPure = estimatePitchMpmFromTimeDomain(pure48k, 48000, { disableDecimation: true });
    assert.ok(estDecPure.pitchHz !== null && estFullPure.pitchHz !== null);
    const diffPure = Math.abs(estDecPure.pitchHz - estFullPure.pitchHz);
    maxDeviationHz = Math.max(maxDeviationHz, diffPure);
    assert.ok(
      diffPure < 0.15,
      `Pure ${f0} Hz deviated by ${diffPure} Hz (${estDecPure.pitchHz} vs ${estFullPure.pitchHz})`,
    );

    const harmonic48k = synthesizeHarmonicSignal(48000, 2048, f0, [0.4, 1.0, 0.7]);
    const estDecHarm = estimatePitchMpmFromTimeDomain(harmonic48k, 48000);
    const estFullHarm = estimatePitchMpmFromTimeDomain(harmonic48k, 48000, {
      disableDecimation: true,
    });
    assert.ok(estDecHarm.pitchHz !== null && estFullHarm.pitchHz !== null);
    const diffHarm = Math.abs(estDecHarm.pitchHz - estFullHarm.pitchHz);
    maxDeviationHz = Math.max(maxDeviationHz, diffHarm);
    assert.ok(
      diffHarm < 0.15,
      `Harmonic ${f0} Hz deviated by ${diffHarm} Hz (${estDecHarm.pitchHz} vs ${estFullHarm.pitchHz})`,
    );
  }
  assert.ok(maxDeviationHz < 0.15);

  // Voiced 220 Hz tone mixed with strong 23,800 Hz near-Nyquist hiss (which aliases to 200 Hz at full amplitude under naive unfiltered 2:1 decimation): [0.25, 0.5, 0.25] binomial low-pass suppresses the 23.8 kHz hiss by >74 dB so 220 Hz stays clean
  const voiced220WithUltrasonic = synthesizeHarmonicSignal(48000, 2048, 220, [1.0]);
  const nearNyquistHiss = synthesizeHarmonicSignal(48000, 2048, 23800, [2.0]);
  for (let i = 0; i < voiced220WithUltrasonic.length; i++) {
    voiced220WithUltrasonic[i] = (voiced220WithUltrasonic[i] ?? 0) + (nearNyquistHiss[i] ?? 0);
  }
  const antiAliasedEst = estimatePitchMpmFromTimeDomain(voiced220WithUltrasonic, 48000);
  assert.ok(antiAliasedEst.pitchHz !== null);
  assert.ok(
    Math.abs(antiAliasedEst.pitchHz - 220) <= 0.2,
    `Expected [0.25, 0.5, 0.25] anti-aliasing filter to preserve 220 Hz against 23.8 kHz interference, got ${antiAliasedEst.pitchHz} Hz`,
  );
});

test('V28-B02: _home Track B modules stay strictly < 340 lines and collectGuestQuickTryPreloadAudioUrls preloads all 5 contrast groups', () => {
  const homeDir = path.resolve(process.cwd(), 'apps', 'web', 'app', '_home');
  for (const filename of [
    'home-types.ts',
    'guest-quick-try-data.ts',
    'guest-landing-sections.tsx',
  ]) {
    const lineCount = fs
      .readFileSync(path.join(homeDir, filename), 'utf8')
      .split(/\r?\n/).length;
    assert.ok(
      lineCount < 340,
      `Expected _home/${filename} < 340 lines, got ${lineCount}`,
    );
  }

  assert.equal(GUEST_SLOW_PLAYBACK_RATE, 0.8);
  assert.equal(GUEST_NORMAL_PLAYBACK_RATE, 1);
  assert.equal(toggleGuestSamplePlaybackRate(1), 0.8);
  assert.equal(toggleGuestSamplePlaybackRate(0.8), 1);
  assert.equal(formatGuestSlowToggleLabelVi(1), 'Chuẩn 1,0×');
  assert.equal(formatGuestSlowToggleLabelVi(0.8), 'Nghe chậm 0,8×');

  for (const group of GUEST_QUICK_TRY_GROUPS) {
    const urls = collectGuestQuickTryPreloadAudioUrls('http://localhost:4000/v1', group.slug);
    assert.equal(urls.length, 4, `Expected 4 preloaded WAVs for group ${group.slug}`);
    assert.equal(urls[0], GUEST_QUICK_TRY_CARDS_BY_GROUP[group.slug][0]?.modelAudio);
  }
});

test('V28-B03: GuestLandingSections renders 1-tap 0,8x / 1,0x slow-listen toggle (guest.quick-try.slow-toggle) with zero %, zero emojis, and zero "dân tộc"', () => {
  const activeGroup = GUEST_QUICK_TRY_GROUPS[0]!;
  const deck = [...GUEST_QUICK_TRY_CARDS_BY_GROUP.ln];

  const normalHtml = renderToStaticMarkup(
    React.createElement(GuestLandingSections, {
      apiUrl: 'http://localhost:4000/v1',
      exercises: deck,
      exerciseId: deck[0]!.id,
      exercise: deck[0],
      playingModelAudio: false,
      playingPreviewId: null,
      playbackRate: 1,
      homeQuickTryGroup: activeGroup.slug,
      playableHeroDeck: deck,
      activeQuickTryGroupMeta: activeGroup,
      onGuestHeroStart: () => {},
      onRevealLogin: () => {},
      onAuthenticated: () => {},
      onChangeQuickTryGroup: () => {},
      onShuffleDeck: () => {},
      onSelectExercise: () => {},
      onPlayExercise: () => {},
    }),
  );
  assert.ok(normalHtml.includes('data-testid="guest.quick-try.slow-toggle"'));
  assert.match(
    normalHtml,
    /aria-pressed="false"[^>]*data-testid="guest\.quick-try\.slow-toggle"|data-testid="guest\.quick-try\.slow-toggle"[^>]*aria-pressed="false"/,
  );
  assert.ok(normalHtml.includes('Chuẩn 1,0×'));

  const slowHtml = renderToStaticMarkup(
    React.createElement(GuestLandingSections, {
      apiUrl: 'http://localhost:4000/v1',
      exercises: deck,
      exerciseId: deck[0]!.id,
      exercise: deck[0],
      playingModelAudio: false,
      playingPreviewId: null,
      playbackRate: 0.8,
      homeQuickTryGroup: activeGroup.slug,
      playableHeroDeck: deck,
      activeQuickTryGroupMeta: activeGroup,
      onGuestHeroStart: () => {},
      onRevealLogin: () => {},
      onAuthenticated: () => {},
      onChangeQuickTryGroup: () => {},
      onShuffleDeck: () => {},
      onSelectExercise: () => {},
      onPlayExercise: () => {},
    }),
  );
  assert.match(
    slowHtml,
    /aria-pressed="true"[^>]*data-testid="guest\.quick-try\.slow-toggle"|data-testid="guest\.quick-try\.slow-toggle"[^>]*aria-pressed="true"/,
  );
  assert.ok(slowHtml.includes('Nghe chậm 0,8×'));

  const plain = stripHtmlTags(slowHtml);
  assert.equal(plain.includes('%'), false);
  assert.equal(plain.toLocaleLowerCase('vi-VN').includes('dân tộc'), false);
  assert.equal((plain.match(EMOJI_RX) ?? []).length, 0);
  assert.deepEqual(scanTextForForbiddenUiTerms(plain), []);
});

test('V28-B04: LandingSegmentedShowcase exposes 0,8x / 1,0x slow-listen toggle on child preview tab and preloads North/South audio while excluding PICTURE_NAMING', () => {
  const preloadUrls = collectLandingShowcasePreloadAudioUrls(
    'http://localhost:4000/v1',
    DEFAULT_GUEST_SHOWCASE_DECK,
  );
  // DEFAULT_GUEST_SHOWCASE_DECK has 3 playable cards (2 with southernModelAudio) + 1 PICTURE_NAMING ("bắp cải")
  assert.equal(preloadUrls.includes('/audio/ln-v1/ln-mp-n-no-lo.wav'), true);
  assert.equal(preloadUrls.includes('/audio/v40-mega/v40-dual-002-hai-dang-south.wav'), true);
  assert.equal(
    preloadUrls.includes('/audio/v40-mega/v40-mp-053-bap-cai.wav'),
    false,
    'PICTURE_NAMING audio must not be preloaded on Guest Showcase',
  );

  const childNormalHtml = renderToStaticMarkup(
    React.createElement(LandingSegmentedShowcase, {
      initialTab: 'catalog',
      playbackRate: 1,
    }),
  );
  assert.ok(childNormalHtml.includes('data-testid="landing.showcase.slow-toggle"'));
  assert.ok(childNormalHtml.includes('Chuẩn 1,0×'));

  const childSlowHtml = renderToStaticMarkup(
    React.createElement(LandingSegmentedShowcase, {
      initialTab: 'catalog',
      playbackRate: 0.8,
    }),
  );
  assert.ok(childSlowHtml.includes('data-testid="landing.showcase.slow-toggle"'));
  assert.ok(childSlowHtml.includes('Nghe chậm 0,8×'));

  const guardianTabHtml = renderToStaticMarkup(
    React.createElement(LandingSegmentedShowcase, {
      initialTab: 'tones',
      playbackRate: 0.8,
    }),
  );
  assert.equal(guardianTabHtml.includes('landing.showcase.slow-toggle'), false);

  const showcaseText = stripHtmlTags(childSlowHtml);
  assert.equal(showcaseText.includes('%'), false);
  assert.equal(showcaseText.toLocaleLowerCase('vi-VN').includes('dân tộc'), false);
  assert.equal((showcaseText.match(EMOJI_RX) ?? []).length, 0);
  assert.deepEqual(scanTextForForbiddenUiTerms(showcaseText), []);
});
