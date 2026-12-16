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
import { AdultConfirmDock } from '../app/components/speech-games/adult-dock';
import { SpeechGamesHub } from '../app/components/speech-games/hub';
import {
  NonLaRunnerArcade,
  scoreRunnerSpeechChunk,
} from '../app/components/speech-games/nonla-runner-arcade';
import { StoryQuestStage } from '../app/components/speech-games/story-quest-stage';
import { AdultGameSummaryPanel } from '../app/components/speech-games/summary';
import { VoiceTurnRecorder } from '../app/components/speech-games/voice-turn-recorder';
import { WordRainCanvas } from '../app/components/word-rain';
import { DailyLessonPlayer } from '../app/hoc/daily-lesson-player';
import { DailyPathMap } from '../app/hoc/daily-path-map';
import {
  buildFallbackDailyPath,
  buildSyntheticPronunciationScore,
} from '../app/hoc/hoc-preview-data';
import {
  ETHNIC_TWO_PART_TONE_SPLITS,
  resolveArticulationContrastGuide,
} from '../app/hoc/initial-mouth-guides';
import { LessonCelebrationCard } from '../app/hoc/lesson-celebration-card';
import { ListenSelectTurnStage } from '../app/hoc/lesson-turn-views';
import { MistakeRepairMiniRound } from '../app/hoc/mistake-repair-round';
import { HocDailyPathScreen } from '../app/hoc/page';
import { SyllableColorFeedback } from '../app/hoc/syllable-color-feedback';
import { isUsableLessonRecording } from '../app/hoc/use-lesson-audio';
import { MuaChuScreen } from '../app/mua-chu/page';
import { NonLaJumpScreen } from '../app/non-la-jump/page';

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

test('V30-WC-07 (B-19 / WC-06 / WC-07 / WC-09 / U-13): Child surfaces hide raw transcripts, replace technical/jargon/padded-zero labels with warm Vietnamese, and unify 0,8× / 0,6 giây', () => {
  // 1. StoryQuestStage never prints raw liveHeardText string onto child DOM
  const storyHtml = renderToStaticMarkup(
    React.createElement(StoryQuestStage, {
      apiUrl: '/v1',
      currentTarget: {
        exerciseId: '00000000-0000-4000-8000-000000000901',
        targetText: 'bé qua cầu tre',
        contentUnit: 'SENTENCE',
        curriculumStage: 'STAGE_4_PHRASE_SENTENCE',
        topic: 'làng quê',
        modelAudio: '/audio/curated-vi/la.wav',
        promptImage: '/illustrations/items/chiec-la.svg',
        source: 'PLAN',
      },
      phase: 'WAIT_SPEECH',
      hideChildTargetText: false,
      normalizedEnergy: 0.4,
      isSpeaking: true,
      paused: false,
      reducedMotion: true,
      bannerMessage: 'Chim Chích đang nghe nè!',
      voiceTurnResult: null,
      liveHeardText: 'chuỗi thô không được lộ',
      onReplayPrompt: () => {},
    }),
  );
  assert.equal(storyHtml.includes('chuỗi thô không được lộ'), false);
  assert.equal(storyHtml.includes('Đang nghe bé đọc:'), false);
  assert.equal(
    storyHtml.includes('Chim Chích đang lắng nghe bé kể từng chữ để mở cổng làng...'),
    true,
  );
  assertCleanChildHtml(storyHtml, 'StoryQuestStage sanitized live speech indicator');

  // 2. stage.tsx & nonla-runner-arcade.tsx never interpolate raw sanitizedTranscript / heardTranscript / rawHeard
  const stageSrc = fs.readFileSync(
    path.join(APP_DIR, 'components', 'speech-games', 'stage.tsx'),
    'utf8',
  );
  const runnerSrc = fs.readFileSync(
    path.join(APP_DIR, 'components', 'speech-games', 'nonla-runner-arcade.tsx'),
    'utf8',
  );
  assert.equal(stageSrc.includes('Hệ thống ghi nhận:'), false);
  assert.equal(stageSrc.includes('Nghe chậm 0,8×'), true);
  assert.equal(stageSrc.includes('0.8x'), false);
  assert.equal(stageSrc.includes('0.8×'), false);
  assert.equal(runnerSrc.includes('Máy nhận ngay lúc nói:'), false);
  assert.equal(runnerSrc.includes('Nghe thành "'), false);

  // 3. NonLaRunnerArcade removes dev keyboard buttons, 0000 padding, and uses Vietnamese comma 0,8× + Xem Chích Chạy Mẫu
  const runnerWarmHtml = renderToStaticMarkup(
    React.createElement(NonLaRunnerArcade, {
      items: [],
      apiUrl: '/v1',
      ageBand: '4-6',
    }),
  );
  const runnerPlain = stripHtmlTags(runnerWarmHtml);
  assert.equal(runnerPlain.includes('Xem Chích Chạy Mẫu'), true);
  assert.equal(runnerPlain.includes('Nhịp Ấm Áp · 0,8×'), true);
  assert.equal(runnerPlain.includes('Đã vượt: 0 lượt'), true);
  assert.equal(runnerPlain.includes('0000'), false);
  assert.equal(runnerPlain.includes('Thử Nhảy'), false);
  assert.equal(runnerPlain.includes('Thử Cúi'), false);
  assert.equal(/\b[A][I]\b/.test(runnerPlain), false);
  assertCleanChildHtml(runnerWarmHtml, 'NonLaRunnerArcade clean child copy');

  // 4. Star rewards replace visible XP unit on /hoc & /mua-chu while preserving data-testid
  const northPath = DailyPathResponse.parse(buildFallbackDailyPath('NORTH_STANDARD'));
  const mapPlain = stripHtmlTags(
    renderToStaticMarkup(
      React.createElement(DailyPathMap, {
        dailyPath: northPath,
        childNickname: 'Bé Minh',
        onStartLesson: () => {},
      }),
    ),
  );
  assert.equal(mapPlain.includes('30 sao thưởng hôm nay'), true);
  assert.equal(/\b[X][P]\b/.test(mapPlain), false);

  const celebrationHtml = renderToStaticMarkup(
    React.createElement(LessonCelebrationCard, {
      dailyPath: northPath,
      totalTurns: 4,
      correctTurns: 2,
      earnedXp: 25,
      liveStreakDays: 3,
      missedTurns: [northPath.todayLesson.turns[1]!],
      onExitToMap: () => {},
    }),
  );
  assert.equal(celebrationHtml.includes('data-testid="hoc.celebration.xp"'), true);
  assert.equal(celebrationHtml.includes('+25 sao thưởng'), true);
  assert.equal(celebrationHtml.includes('(+5 sao thưởng)'), true);
  assert.equal(/\b[X][P]\b/.test(stripHtmlTags(celebrationHtml)), false);

  const repairHtml = renderToStaticMarkup(
    React.createElement(MistakeRepairMiniRound, {
      dailyPath: northPath,
      missedTurns: [northPath.todayLesson.turns[1]!],
      onRepairEarnedXp: () => {},
      onRepairCompleted: () => {},
      onSkipRepair: () => {},
    }),
  );
  assert.equal(repairHtml.includes('Đọc lại chậm rãi (+5 sao thưởng)'), true);
  assert.equal(/\b[X][P]\b/.test(stripHtmlTags(repairHtml)), false);

  const wordRainHtml = renderToStaticMarkup(
    React.createElement(WordRainCanvas, {
      apiUrl: '/v1',
    }),
  );
  assert.equal(wordRainHtml.includes('data-testid="word-rain.xp"'), true);
  assert.equal(wordRainHtml.includes('+0 sao'), true);
  assert.equal(/\b[X][P]\b/.test(stripHtmlTags(wordRainHtml)), false);

  // 5. AdultConfirmDock & AdultGameSummaryPanel & mouth guides free of English/spec/anatomical jargon
  const dockPlain = stripHtmlTags(
    renderToStaticMarkup(
      React.createElement(AdultConfirmDock, {
        allowCloseOption: true,
        hasUndo: false,
        undoRemainingMs: 0,
        onDecision: () => {},
        onUndo: () => {},
      }),
    ),
  );
  assert.equal(dockPlain.includes('0,6 giây'), true);
  assert.equal(dockPlain.includes('0.6s'), false);

  const summaryPlain = stripHtmlTags(
    renderToStaticMarkup(
      React.createElement(AdultGameSummaryPanel, {
        apiUrl: '/v1',
        token: '',
        childId: '',
      }),
    ),
  );
  assert.equal(summaryPlain.includes('KHÔNG PHẦN TRĂM'), false);
  assert.equal(summaryPlain.includes('Khoảng thời gian:'), true);

  assert.equal(
    ETHNIC_TWO_PART_TONE_SPLITS.ngã.formulaVi.includes('nghỉ nhẹ ở giữa rồi vút cao'),
    true,
  );
  assert.equal(ETHNIC_TWO_PART_TONE_SPLITS.ngã.formulaVi.includes('điểm nghẽn cổ họng'), false);
  const trchGuide = resolveArticulationContrastGuide({
    phonologicalPair: 'tr/ch',
    targetText: 'tre xanh',
  });
  assert.equal(trchGuide.contrastPosture.title.includes('vòm miệng trên'), true);
  assert.equal(trchGuide.contrastPosture.title.includes('ngạc cứng'), false);
});

test('V30-WC-08 (B-19 / U-12): /hoc SyllableColorFeedback stays concise (<90 visible words, deduplicated hints, no unrelated hỏi/ngã splits on l/n) and ListenSelectTurnStage balances visual choice cards', () => {
  // 1. Confused l/n turn ("lên núi") even for ETHNIC_MINORITY does not dump unrelated hỏi/ngã splits or 450-word wall
  const lnGuideEthnic = resolveArticulationContrastGuide({
    phonologicalPair: 'l/n',
    targetText: 'lên núi',
    includeEthnicToneSplits: true,
  });
  assert.equal(
    lnGuideEthnic.toneSplits.length,
    0,
    'l/n turn ("lên núi") must not inject unrelated hỏi/ngã tone split cards',
  );

  const confusedLnScore = buildSyntheticPronunciationScore('lên núi', 'CONFUSED', 'NORTH_STANDARD');
  const feedbackHtml = renderToStaticMarkup(
    React.createElement(SyllableColorFeedback, {
      syllables: confusedLnScore.syllables,
      learnerProfile: 'NORTH_STANDARD',
      overallVerdict: 'CONFUSED',
      targetText: 'lên núi',
      coachingHint: confusedLnScore.coachingHint,
      phonologicalPair: 'l/n',
      onReplayNorthernModel: () => {},
    }),
  );
  // Strip collapsed <details> bodies to measure default visible word count presented to a 4-6yo child
  const visibleOutsideDetails = stripHtmlTags(
    feedbackHtml.replace(/<details\b[\s\S]*?<\/details>/gi, ' '),
  );
  const visibleWordCount = visibleOutsideDetails.split(/\s+/).filter(Boolean).length;
  assert.ok(
    visibleWordCount < 90,
    `Expected concise visible post-turn feedback (<90 words), got ${visibleWordCount}`,
  );
  // Identical per-syllable hint must appear at most once
  const hintText = confusedLnScore.syllables[0]!.hint;
  const occurrences = feedbackHtml.split(hintText).length - 1;
  assert.equal(occurrences, 1, 'Duplicate syllable hints must be deduplicated to a single line');
  assertCleanChildHtml(feedbackHtml, 'SyllableColorFeedback concise l/n');

  // 2. ListenSelectTurnStage renders balanced visual medallions + Thẻ âm 1 / Thẻ âm 2 when foil lacks illustration
  const ethnicPath = DailyPathResponse.parse(buildFallbackDailyPath('ETHNIC_MINORITY'));
  const listenTurn = ethnicPath.todayLesson.turns[0]!;
  const listenHtml = renderToStaticMarkup(
    React.createElement(ListenSelectTurnStage, {
      turn: listenTurn,
      apiUrl: '/v1',
      isEthnic: true,
      playingModel: false,
      selectedChoice: null,
      turnDone: false,
      onPlayModel: () => {},
      onPickChoice: () => {},
    }),
  );
  assert.equal(listenHtml.includes('<img'), false, 'Asymmetric single-card <img> must not bias pre-readers');
  assert.equal(listenHtml.includes('Thẻ âm 1'), true);
  assert.equal(listenHtml.includes('Thẻ âm 2'), true);
  assertCleanChildHtml(listenHtml, 'ListenSelectTurnStage balanced cards');
});

test('V30-WC-09 (B-19 / WC-08 / WC-10 / WC-12 / U-11): Dynamic focusGroup labels on NonLaRunnerArcade, G1-only L/N completion stats, single primary CTA on /hoc & /non-la-jump & SpeechGamesHub, and stable keydown effect', () => {
  // 1. NonLaRunnerArcade adapts labels dynamically to S_X and TONE instead of hardcoding L / N
  const sxRunnerHtml = renderToStaticMarkup(
    React.createElement(NonLaRunnerArcade, {
      items: [],
      apiUrl: '/v1',
      initialFocusGroup: 'S_X',
    }),
  );
  assert.equal(sxRunnerHtml.includes('chờ bé nói rõ cặp S / X'), true);
  assert.equal(sxRunnerHtml.includes('(L xanh · N cam)'), false);

  const toneRunnerHtml = renderToStaticMarkup(
    React.createElement(NonLaRunnerArcade, {
      items: [],
      apiUrl: '/v1',
      initialFocusGroup: 'TONE',
    }),
  );
  assert.equal(toneRunnerHtml.includes('chờ bé giữ rõ dấu thanh'), true);
  assert.equal(toneRunnerHtml.includes('(L xanh · N cam)'), false);

  // 2. /hoc DailyPathMap has exactly 1 primary CTA button (hoc.start-today-lesson) and disables future pending nodes
  const northPath = DailyPathResponse.parse(buildFallbackDailyPath('NORTH_STANDARD'));
  const mapHtml = renderToStaticMarkup(
    React.createElement(DailyPathMap, {
      dailyPath: northPath,
      childNickname: 'Bé Minh',
      onStartLesson: () => {},
    }),
  );
  const primaryMatches = mapHtml.match(/hoc-btn-primary/g) ?? [];
  assert.equal(primaryMatches.length, 1, 'DailyPathMap must expose exactly 1 hoc-btn-primary CTA');
  assert.equal(mapHtml.includes('hoc-btn-accent'), false, 'DailyPathMap must have 0 competing accent CTAs');
  assert.match(
    mapHtml,
    /class="hoc-path-node hoc-node-pending"[^>]*disabled=""/,
    'Future pending trail nodes ("Sắp tới") must be disabled',
  );

  // 3. /non-la-jump eliminates duplicate 3-link breadcrumb bar and uses full "Tăng cường Tiếng Việt" label
  const jumpPageHtml = renderToStaticMarkup(
    React.createElement(NonLaJumpScreen, {
      autoFetch: false,
      initialSelectedChildId: 'c-eth',
      initialChildren: [
        {
          id: 'c-eth',
          nickname: 'Bé Hoa',
          ageBand: '4-6',
          consentActive: true,
          learnerProfile: 'ETHNIC_MINORITY',
          focusPhonemePairs: ['hỏi/ngã'],
          currentStage: null,
        },
      ],
    }),
  );
  assert.equal(jumpPageHtml.includes('Bé Hoa (4-6 tuổi · Tăng cường Tiếng Việt)'), true);
  assert.equal(jumpPageHtml.includes('Phòng thử giọng</span></a'), false);
  const runnerPrimaryMatches = jumpPageHtml.match(/pop-btn-primary/g) ?? [];
  assert.equal(runnerPrimaryMatches.length, 1, '/non-la-jump must have 1 primary CTA');

  // 4. SpeechGamesHub separates Vườn Pha Lê Sáu Thanh from Mưa Chữ Tiếng Việt, and stage.tsx uses empty [] keydown deps
  const hubHtml = renderToStaticMarkup(
    React.createElement(SpeechGamesHub, {
      apiUrl: '/v1',
      token: 'parent-jwt',
      childId: 'child-1',
      childNickname: 'Bé Minh',
      consentActive: true,
    }),
  );
  assert.equal(hubHtml.includes('Chơi Vườn Pha Lê Sáu Thanh'), true);
  assert.equal(hubHtml.includes('Mưa Chữ Tiếng Việt'), true);

  const stageSrc = fs.readFileSync(
    path.join(APP_DIR, 'components', 'speech-games', 'stage.tsx'),
    'utf8',
  );
  assert.equal(stageSrc.includes("{activeGame === 'G1' && ("), true);
  assert.match(
    stageSrc,
    /window\.addEventListener\('keydown',\s*onKeyDown\);\s*return\s*\(\)\s*=>\s*window\.removeEventListener\('keydown',\s*onKeyDown\);\s*\},\s*\[\]\);/,
    'stage.tsx keydown useEffect must specify [] dependency array',
  );
});
