import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  DailyPathResponse,
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
} from '@speakup/contracts';
import { clearAppSession, setAppSession } from '../app/_ui/session-store';
import { SpeechGamesHub } from '../app/components/speech-games/hub';
import { scoreRunnerSpeechChunk } from '../app/components/speech-games/nonla-runner-arcade';
import { VoiceTurnRecorder } from '../app/components/speech-games/voice-turn-recorder';
import { DailyLessonPlayer } from '../app/hoc/daily-lesson-player';
import { buildFallbackDailyPath } from '../app/hoc/hoc-preview-data';
import { HocDailyPathScreen } from '../app/hoc/page';
import { isUsableLessonRecording } from '../app/hoc/use-lesson-audio';
import { MuaChuScreen } from '../app/mua-chu/page';

(globalThis as Record<string, unknown>).React = React;

const APP_DIR = path.resolve(process.cwd(), 'apps', 'web', 'app');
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

function assertCleanChildHtml(html: string, label: string): void {
  assert.equal(EMOJI_RX.test(html), false, `${label}: rendered HTML must contain 0 emojis`);
  const plain = stripHtmlTags(html);
  assert.equal(plain.includes('%'), false, `${label}: rendered child surface must contain 0 %`);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(plain), [], `${label}: child guardrails`);
  assert.deepEqual(scanTextForForbiddenUiTerms(plain), [], `${label}: UI guardrails`);
}

test('V30-WC-01 (B-09): SpeechGamesHub blocks microphone modes when consentActive=false, links to /phu-huynh, and wires stage loading + retry/back recovery', () => {
  const noConsentHtml = renderToStaticMarkup(
    React.createElement(SpeechGamesHub, {
      apiUrl: '/v1',
      token: 'parent-session-jwt',
      childId: 'child-no-consent',
      childNickname: 'Bé Na',
      childAgeBand: '4-6',
      consentActive: false,
    }),
  );

  assert.equal(noConsentHtml.includes('data-testid="game-hub-consent-banner"'), true);
  assert.equal(noConsentHtml.includes('data-testid="game-hub-consent-link"'), true);
  assert.equal(noConsentHtml.includes('href="/phu-huynh"'), true);
  assert.match(noConsentHtml, /data-testid="mode-btn-VOICE_[^"]+"[^>]*disabled=""/);
  assert.match(noConsentHtml, /data-testid="mode-btn-SOLO_EFFORT"[^>]*disabled=""/);
  assert.match(noConsentHtml, /data-testid="mode-btn-ADULT_CONFIRM"[^>]*aria-pressed="true"/);
  assertCleanChildHtml(noConsentHtml, 'SpeechGamesHub consentActive=false');

  const hubSrc = fs.readFileSync(
    path.join(APP_DIR, 'components', 'speech-games', 'hub.tsx'),
    'utf8',
  );
  assert.equal(hubSrc.includes('data-testid="game-stage-loading"'), true);
  assert.equal(hubSrc.includes('data-testid="game-stage-load-error"'), true);
  assert.equal(hubSrc.includes('data-testid="game-stage-retry-btn"'), true);
  assert.equal(hubSrc.includes('data-testid="game-stage-back-hub-btn"'), true);
  assert.equal(
    hubSrc.includes('Math.ceil((audio.duration / safePromptRate) * 1000)'),
    true,
    'hub.tsx must divide prompt duration by promptRate so 0,8x playback does not unmute early',
  );
});

test('V30-WC-02 (B-09): VoiceTurnRecorder.disarmTurn aborts in-flight submission and submitEpoch drops stale late responses', async () => {
  const originalFetch = globalThis.fetch;
  let capturedSignal: AbortSignal | undefined;
  let resolvePendingFetch: ((res: Response) => void) | null = null;
  const analyzingEvents: boolean[] = [];
  const turnResults: unknown[] = [];

  globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) => {
    capturedSignal = init?.signal ?? undefined;
    return new Promise<Response>(resolve => {
      resolvePendingFetch = resolve;
    });
  }) as typeof fetch;

  try {
    const recorder = new VoiceTurnRecorder({
      apiUrl: 'http://127.0.0.1:4000/v1',
      token: 'parent-jwt',
      childId: 'child-1',
      callbacks: {
        onTelemetry: () => {},
        onAnalyzingChange: flag => analyzingEvents.push(flag),
        onTurnResult: res => turnResults.push(res),
        onMicUnavailable: () => {},
      },
    });

    const internal = recorder as unknown as {
      armedTarget: { exerciseId: string; targetText: string; contentUnit: 'WORD' } | null;
      recordedChunks: Blob[];
      finalizeAndSubmitCurrentCapture: () => Promise<void>;
      isAnalyzing: boolean;
    };
    internal.armedTarget = {
      exerciseId: 'ex-ln-1',
      targetText: 'lá non',
      contentUnit: 'WORD',
    };
    internal.recordedChunks = [new Blob([new Uint8Array(512)], { type: 'audio/webm' })];

    const submitPromise = internal.finalizeAndSubmitCurrentCapture();
    assert.equal(internal.isAnalyzing, true);
    assert.ok(capturedSignal, 'Expected fetch to be invoked with AbortSignal');
    assert.equal(capturedSignal.aborted, false);

    // Disarming mid-flight must abort activeAbortController and reset isAnalyzing immediately
    recorder.disarmTurn();
    assert.equal(capturedSignal.aborted, true);
    assert.equal(internal.isAnalyzing, false);
    assert.deepEqual(analyzingEvents, [true, false]);

    // Even if a late HTTP response resolves after disarmTurn, submitEpoch guard must drop it
    assert.ok(resolvePendingFetch);
    const settleFetch: (res: Response) => void = resolvePendingFetch;
    settleFetch(
      new Response(
        JSON.stringify({
          verdict: 'CORRECT',
          spokenMatch: 'TARGET_MATCH',
          encouragementVi: 'Rõ tiếng lắm!',
          coachingTipVi: 'Giữ nhịp đầu lưỡi nhé.',
          syllables: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    await submitPromise;
    assert.equal(turnResults.length, 0, 'Stale response after disarmTurn must never fire onTurnResult');
    recorder.dispose();
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('V30-WC-03 (B-10): use-lesson-audio rejects empty (<=44B) or <150ms micro-clicks and stays <200 lines', () => {
  assert.equal(isUsableLessonRecording(null, 400), false);
  assert.equal(isUsableLessonRecording(new Blob([new Uint8Array(0)]), 400), false);
  assert.equal(isUsableLessonRecording(new Blob([new Uint8Array(44)]), 400), false);
  assert.equal(isUsableLessonRecording(new Blob([new Uint8Array(256)]), 120), false);
  assert.equal(isUsableLessonRecording(new Blob([new Uint8Array(256)]), 150), true);

  const audioSrc = fs.readFileSync(path.join(APP_DIR, 'hoc', 'use-lesson-audio.ts'), 'utf8');
  const lineCount = audioSrc.split(/\r?\n/).length;
  assert.ok(lineCount < 200, `Expected use-lesson-audio.ts < 200 lines, got ${lineCount}`);
  assert.equal(audioSrc.includes('openingMicRef'), true);
  assert.equal(audioSrc.includes('abortActiveCapture'), true);
});

test('V30-WC-04 (B-10): DailyLessonPlayer renders empty state when turns=[] instead of fake celebration and separates logged-in 0-child banner (<320 lines)', () => {
  const basePath = DailyPathResponse.parse(buildFallbackDailyPath('NORTH_STANDARD'));
  const emptyTurnsPath = {
    ...basePath,
    todayLesson: {
      ...basePath.todayLesson,
      turns: [],
    },
  };

  const emptyHtml = renderToStaticMarkup(
    React.createElement(DailyLessonPlayer, {
      dailyPath: emptyTurnsPath,
      apiUrl: '/v1',
      onExitToMap: () => {},
    }),
  );
  assert.equal(emptyHtml.includes('data-testid="hoc.lesson.empty"'), true);
  assert.equal(emptyHtml.includes('data-testid="hoc.lesson.empty-back-btn"'), true);
  assert.equal(emptyHtml.includes('data-testid="hoc.lesson.celebration"'), false);
  assertCleanChildHtml(emptyHtml, 'DailyLessonPlayer empty turns');

  const noChildPlayerHtml = renderToStaticMarkup(
    React.createElement(DailyLessonPlayer, {
      dailyPath: basePath,
      apiUrl: '/v1',
      authToken: 'parent-session-jwt',
      childId: '',
      onExitToMap: () => {},
    }),
  );
  assert.equal(noChildPlayerHtml.includes('data-testid="hoc.lesson.no-child-prompt"'), true);
  assert.equal(noChildPlayerHtml.includes('data-testid="hoc.lesson.create-child-link"'), true);
  assert.equal(noChildPlayerHtml.includes('href="/phu-huynh"'), true);
  assert.equal(noChildPlayerHtml.includes('data-testid="hoc.lesson.guest-preview-badge"'), false);
  assertCleanChildHtml(noChildPlayerHtml, 'DailyLessonPlayer logged-in 0 children');

  const playerSrc = fs.readFileSync(path.join(APP_DIR, 'hoc', 'daily-lesson-player.tsx'), 'utf8');
  assert.ok(
    playerSrc.split(/\r?\n/).length < 320,
    `Expected daily-lesson-player.tsx < 320 lines, got ${playerSrc.split(/\r?\n/).length}`,
  );
});

test('V30-WC-05 (B-10 / U-05 / U-08 / WC-05): /hoc uses "Tăng cường Tiếng Việt vùng đa ngữ" (0 "dân tộc"), hides fake 2/5 phút · 30 XP stats when authenticated, and /mua-chu prompts 0-child accounts', () => {
  try {
    clearAppSession();
    const guestHtml = renderToStaticMarkup(
      React.createElement(HocDailyPathScreen, { initialProfile: 'ETHNIC_MINORITY' }),
    );
    assert.equal(guestHtml.includes('Tăng cường Tiếng Việt vùng đa ngữ'), true);
    assert.equal(/dân tộc/i.test(guestHtml), false, 'Guest /hoc must contain 0 "dân tộc"');
    assertCleanChildHtml(guestHtml, 'HocDailyPathScreen guest');

    // Authenticated parent awaiting GET /children & GET /daily-path must show loading skeleton, never fake 2/5 phút · 30 XP
    setAppSession('parent-live-jwt', null);
    const authLoadingHtml = renderToStaticMarkup(React.createElement(HocDailyPathScreen, {}));
    assert.equal(authLoadingHtml.includes('data-testid="hoc.loading-skeleton"'), true);
    assert.equal(authLoadingHtml.includes('data-testid="hoc.habit-bar"'), false);
    assert.equal(authLoadingHtml.includes('2 / 5 phút'), false);
    assert.equal(authLoadingHtml.includes('30 XP'), false);
    assert.equal(authLoadingHtml.includes('3 ngày liên tiếp'), false);
    assertCleanChildHtml(authLoadingHtml, 'HocDailyPathScreen authenticated loading skeleton');

    // Authenticated parent with 0 children on /mua-chu sees prompt linking to /phu-huynh
    const muaChuZeroChildHtml = renderToStaticMarkup(
      React.createElement(MuaChuScreen, {
        initialChildren: [],
        autoFetch: false,
      }),
    );
    assert.equal(muaChuZeroChildHtml.includes('data-testid="mua-chu.no-child-banner"'), true);
    assert.equal(muaChuZeroChildHtml.includes('data-testid="mua-chu.create-child-link"'), true);
    assert.equal(muaChuZeroChildHtml.includes('href="/phu-huynh"'), true);
    assertCleanChildHtml(muaChuZeroChildHtml, 'MuaChuScreen 0 children');
  } finally {
    clearAppSession();
  }

  const hocPageSrc = fs.readFileSync(path.join(APP_DIR, 'hoc', 'page.tsx'), 'utf8');
  assert.equal(hocPageSrc.includes('data-testid="hoc.path-error-banner"'), true);
  assert.equal(hocPageSrc.includes('data-testid="hoc.path-retry-btn"'), true);
  assert.equal(hocPageSrc.includes('Tải lại lộ trình'), true);
  assert.equal(hocPageSrc.includes('data-testid="hoc.no-child-banner"'), true);
  assert.equal(/dân tộc/i.test(hocPageSrc), false);
});

test('V30-WC-06 (B-10): scoreRunnerSpeechChunk catches network errors gracefully, runner login link points to /phu-huynh, and ln-listening-round sets defaultPlaybackRate', async () => {
  const failingFetch: typeof fetch = async () => {
    throw new TypeError('Failed to fetch');
  };

  const authNetErr = await scoreRunnerSpeechChunk({
    apiUrl: 'http://127.0.0.1:4000/v1',
    authToken: 'parent-jwt',
    childId: 'child-1',
    consentActive: true,
    wavBlob: new Blob([new Uint8Array(640)], { type: 'audio/wav' }),
    isFinal: true,
    requiredPhrase: 'lá non',
    foilPhrase: 'ná non',
    fetchImpl: failingFetch,
  });
  assert.equal(authNetErr.blocked, false);
  assert.equal(authNetErr.networkError, true);
  assert.equal(authNetErr.focusVerdict, null);

  const guestNetErr = await scoreRunnerSpeechChunk({
    apiUrl: 'http://127.0.0.1:4000/v1',
    guestAdultMicConfirmed: true,
    wavBlob: new Blob([new Uint8Array(640)], { type: 'audio/wav' }),
    isFinal: false,
    requiredPhrase: 'lá non',
    foilPhrase: 'ná non',
    fetchImpl: failingFetch,
  });
  assert.equal(guestNetErr.blocked, false);
  assert.equal(guestNetErr.networkError, true);
  assert.equal(guestNetErr.focusVerdict, null);

  const runnerSrc = fs.readFileSync(
    path.join(APP_DIR, 'components', 'speech-games', 'nonla-runner-arcade.tsx'),
    'utf8',
  );
  assert.match(
    runnerSrc,
    /href="\/phu-huynh"[\s\S]{0,160}data-testid="nonla-runner\.login-link"/,
    'nonla-runner.login-link must route parent to /phu-huynh rather than /workspace',
  );
  assert.equal(runnerSrc.includes('openingMicRef'), true);

  const listeningSrc = fs.readFileSync(
    path.join(APP_DIR, 'components', 'speech-games', 'ln-listening-round.tsx'),
    'utf8',
  );
  assert.equal(listeningSrc.includes('clip.defaultPlaybackRate = playbackRate;'), true);
  assert.equal(listeningSrc.includes('configureCrossOriginSampleAudio(clip, resolvedUrl);'), true);
});
