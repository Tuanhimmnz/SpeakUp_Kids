import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  buildSafariOpenHintVi,
  detectIosInAppBrowser,
  encodeAsciiJsonHeaderArray,
  isLikelyMobileWebKitDevice,
  requestIosMicrophoneStreamInGesture,
} from '../app/_ui/ios-safe-audio';
import {
  scoreGuestLessonAudioViaVoiceLab,
  startIosOneShotAudioCapture,
} from '../app/_ui/ios-voice-capture';
import { scoreDirectPracticeViaVoiceLab } from '../app/_home/practice-attempt-api';
import { buildSyntheticPronunciationScore } from '../app/hoc/hoc-preview-data';
import {
  VoiceTurnRecorder,
  encodeFloat32ChunksToWavBlob,
} from '../app/components/speech-games/voice-turn-recorder';
import {
  WordRainVadStreamer,
  createSyntheticMono16kWavBlob,
  scoreWordRainUtteranceWav,
} from '../app/components/word-rain/word-rain-audio';
import {
  WORD_RAIN_LEXICON,
  createWordRainFallingCard,
} from '../app/components/word-rain/word-rain-engine';
import { startStudioWav16kCapture } from '../app/quan-tri/thu-mau/wav-16k-recorder';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const APP_DIR = path.resolve(TEST_DIR, '..', 'app');

test('V33-M01-01: getUserMedia executes synchronously on line 1 BEFORE any AudioContext creation or fetch across one-shot, WordRain, VoiceTurnRecorder, and Studio capture', async () => {
  const g = globalThis as unknown as Record<string, unknown>;
  const savedWindow = g.window;
  const savedNavigator = g.navigator;
  const savedMediaRecorder = g.MediaRecorder;
  const savedFetch = g.fetch;

  const eventLog: string[] = [];
  let stoppedTracks = 0;

  const makeFakeStream = (): MediaStream =>
    ({
      getTracks: () => [
        {
          stop: () => {
            stoppedTracks += 1;
          },
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
        },
      ],
      getAudioTracks: () => [
        {
          stop: () => {
            stoppedTracks += 1;
          },
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
        },
      ],
    }) as unknown as MediaStream;

  class MockWebKitAudioContext {
    state = 'running';
    sampleRate = 48000;
    currentTime = 0;
    destination = {};
    constructor() {
      eventLog.push('new AudioContext');
    }
    resume() {
      eventLog.push('AudioContext.resume');
      this.state = 'running';
      return Promise.resolve();
    }
    close() {
      this.state = 'closed';
      return Promise.resolve();
    }
    addEventListener() {}
    removeEventListener() {}
    createBuffer(_ch: number, len: number, sr: number) {
      return { length: len, sampleRate: sr };
    }
    createBufferSource() {
      return {
        buffer: null,
        connect: () => undefined,
        start: () => {
          eventLog.push('AudioContext.silentTick');
        },
      };
    }
    createMediaStreamSource() {
      return {
        connect: () => undefined,
        disconnect: () => undefined,
      };
    }
    createAnalyser() {
      return {
        fftSize: 1024,
        frequencyBinCount: 512,
        smoothingTimeConstant: 0.2,
        connect: () => undefined,
        disconnect: () => undefined,
        getFloatTimeDomainData: (arr: Float32Array) => arr.fill(0),
        getByteFrequencyData: (arr: Uint8Array) => arr.fill(0),
      };
    }
    createScriptProcessor() {
      return {
        onaudioprocess: null,
        connect: () => undefined,
        disconnect: () => undefined,
      };
    }
    createGain() {
      return {
        gain: { value: 1 },
        connect: () => undefined,
        disconnect: () => undefined,
      };
    }
  }

  try {
    g.window = {
      webkitAudioContext: MockWebKitAudioContext,
    };
    Object.defineProperty(g, 'navigator', {
      configurable: true,
      writable: true,
      value: {
        maxTouchPoints: 5,
        mediaDevices: {
          getUserMedia: () => {
            eventLog.push('getUserMedia');
            return Promise.resolve(makeFakeStream());
          },
        },
      },
    });
    delete g.MediaRecorder;
    g.fetch = (async () => {
      eventLog.push('fetch');
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    // 1. startIosOneShotAudioCapture (/hoc lesson & one-shot)
    eventLog.length = 0;
    const oneShotPromise = startIosOneShotAudioCapture({
      onFinalized: () => undefined,
    });
    assert.equal(
      eventLog[0],
      'getUserMedia',
      `Expected getUserMedia on synchronous tick index 0 in startIosOneShotAudioCapture, got [${eventLog.join(', ')}]`,
    );
    assert.equal(eventLog.includes('fetch'), false, 'Zero fetch allowed during mic open');
    const oneShot = await oneShotPromise;
    assert.ok(oneShot);
    oneShot.abort();

    // 2. WordRainVadStreamer (/mua-chu: unlockInUserGesture + ensureOpen)
    eventLog.length = 0;
    const wrStreamer = new WordRainVadStreamer({
      onAudioLevel: () => undefined,
      onSpeechOnset: () => undefined,
      onSpeechCancelled: () => undefined,
      onUtteranceWavReady: () => undefined,
    });
    wrStreamer.unlockInUserGesture();
    const wrOpenPromise = wrStreamer.ensureOpen();
    assert.equal(
      eventLog[0],
      'getUserMedia',
      `Expected getUserMedia before new AudioContext in WordRainVadStreamer, got [${eventLog.join(', ')}]`,
    );
    assert.equal(await wrOpenPromise, true);
    wrStreamer.dispose();

    // 3. VoiceTurnRecorder (SpeechGamesHub G1..G5: unlockInUserGesture + ensureOpen)
    eventLog.length = 0;
    const vtr = new VoiceTurnRecorder({
      apiUrl: '/v1',
      token: 'admin-jwt',
      childId: '',
      callbacks: {
        onTelemetry: () => undefined,
        onTurnResult: () => undefined,
        onMicUnavailable: () => undefined,
      },
    });
    vtr.unlockInUserGesture();
    const vtrOpenPromise = vtr.ensureOpen();
    assert.equal(
      eventLog[0],
      'getUserMedia',
      `Expected getUserMedia before new AudioContext in VoiceTurnRecorder, got [${eventLog.join(', ')}]`,
    );
    assert.equal(await vtrOpenPromise, true);
    vtr.dispose();

    // 4. Studio 16 kHz WAV recorder (/quan-tri/thu-mau)
    eventLog.length = 0;
    const studioPromise = startStudioWav16kCapture();
    assert.equal(
      eventLog[0],
      'getUserMedia',
      `Expected getUserMedia before new AudioContext in startStudioWav16kCapture, got [${eventLog.join(', ')}]`,
    );
    const studioSession = await studioPromise;
    studioSession.cancel();
    assert.ok(stoppedTracks >= 4);
  } finally {
    if (savedWindow === undefined) delete g.window;
    else g.window = savedWindow;
    Object.defineProperty(g, 'navigator', {
      configurable: true,
      writable: true,
      value: savedNavigator,
    });
    if (savedMediaRecorder === undefined) delete g.MediaRecorder;
    else g.MediaRecorder = savedMediaRecorder;
    g.fetch = savedFetch;
  }
});

test('V33-M01-02: detectIosInAppBrowser identifies Zalo, Messenger, Facebook, Instagram, TikTok, and bare WKWebView on iPhone + timeout watchdog prevents hung prompts', async () => {
  const zaloIos = detectIosInAppBrowser(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Zalo/24.06.01',
  );
  assert.deepEqual(zaloIos, { isIos: true, isInApp: true, appName: 'Zalo' });
  assert.equal(buildSafariOpenHintVi(zaloIos.appName).includes('Mở bằng Safari'), true);
  assert.equal(buildSafariOpenHintVi(zaloIos.appName).includes('Zalo'), true);

  const messengerIos = detectIosInAppBrowser(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/21E219 [FBAN/FBIOS;FBAV/460.0.0.34.109;FBBV/594543;Messenger]',
  );
  assert.deepEqual(messengerIos, {
    isIos: true,
    isInApp: true,
    appName: 'Messenger / Facebook',
  });

  const tiktokIos = detectIosInAppBrowser(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 BytedanceWebview/d8a21c6 musical_ly_34.5.0',
  );
  assert.deepEqual(tiktokIos, { isIos: true, isInApp: true, appName: 'TikTok' });

  const bareWkWebView = detectIosInAppBrowser(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
  );
  assert.equal(bareWkWebView.isIos, true);
  assert.equal(bareWkWebView.isInApp, true);

  const realSafariIos = detectIosInAppBrowser(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  );
  assert.deepEqual(realSafariIos, { isIos: true, isInApp: false, appName: null });
  assert.equal(
    isLikelyMobileWebKitDevice(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Mobile/15E148 Safari/604.1',
    ),
    true,
  );
  assert.equal(
    isLikelyMobileWebKitDevice(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15',
    ),
    false,
  );

  // Hung WebView getUserMedia watchdog rejects cleanly and stops late tracks
  const g = globalThis as unknown as Record<string, unknown>;
  const savedNavigator = g.navigator;
  let lateTrackStopped = false;
  let resolveHung: ((s: MediaStream) => void) | null = null;
  try {
    Object.defineProperty(g, 'navigator', {
      configurable: true,
      writable: true,
      value: {
        mediaDevices: {
          getUserMedia: () =>
            new Promise<MediaStream>(resolve => {
              resolveHung = resolve;
            }),
        },
      },
    });
    await assert.rejects(
      () => requestIosMicrophoneStreamInGesture(true, { timeoutMs: 35 }),
      (err: Error) => err.message === 'IOS_WEBVIEW_MIC_TIMEOUT' && err.name === 'NotAllowedError',
    );
    const triggerLate = resolveHung as ((s: MediaStream) => void) | null;
    if (triggerLate) {
      triggerLate({
        getTracks: () => [
          {
            stop: () => {
              lateTrackStopped = true;
            },
          },
        ],
      } as unknown as MediaStream);
    }
    await new Promise(r => setTimeout(r, 10));
    assert.equal(lateTrackStopped, true, 'Late stream resolved after timeout must stop its tracks');
  } finally {
    Object.defineProperty(g, 'navigator', {
      configurable: true,
      writable: true,
      value: savedNavigator,
    });
  }
});

test('V33-M01-03: ADMIN / SPECIALIST / 0-child PARENT and Guest score live ONNX via POST /voice-lab/transcribe with ASCII X-Candidates across /, /hoc, /mua-chu, and SpeechGamesHub', async () => {
  const asciiHeader = encodeAsciiJsonHeaderArray(['nón lá', 'lá non']);
  assert.equal(/[^\x00-\x7f]/.test(asciiHeader), false, 'X-Candidates must be pure ASCII');
  assert.deepEqual(JSON.parse(asciiHeader), ['nón lá', 'lá non']);
  assert.equal(new Headers({ 'X-Candidates': asciiHeader }).get('X-Candidates'), asciiHeader);

  const sampleWav = createSyntheticMono16kWavBlob(320, 220);

  // 1) Home `/` direct trial without childId (e.g. ADMIN logged in on VPS)
  let homeHeaders: Record<string, string> = {};
  let homeUrl = '';
  const homeTrial = await scoreDirectPracticeViaVoiceLab({
    apiUrl: 'https://speakup.example/v1',
    token: 'admin-vps-jwt',
    targetText: 'nón lá',
    contrastText: 'lá non',
    acceptedAnswers: ['nón lá'],
    audioBlob: sampleWav,
    fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
      homeUrl = String(input);
      homeHeaders = (init?.headers ?? {}) as Record<string, string>;
      return new Response(
        JSON.stringify({
          transcript: 'nón lá',
          speechDetected: true,
          focusVerdict: 'TARGET_HEARD',
          latencyMs: 38,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch,
  });
  assert.equal(homeUrl, 'https://speakup.example/voice-lab/transcribe');
  assert.equal(homeHeaders.Authorization, 'Bearer admin-vps-jwt');
  assert.equal(homeHeaders['X-Adult-Voice-Consent'], 'confirmed');
  assert.equal(homeHeaders['X-Prefer-Calibrated-Onnx'], '1');
  assert.deepEqual(JSON.parse(homeHeaders['X-Candidates']!), ['nón lá', 'lá non']);
  assert.equal(homeTrial.matched, true);
  assert.equal(homeTrial.attempt.feedbackCode, 'TARGET_MATCHED');
  assert.equal(homeTrial.attempt.jobStatus, 'COMPLETED');

  // 2) `/hoc` lesson scoring for ADMIN (!childId) via scoreGuestLessonAudioViaVoiceLab
  let hocHeaders: Record<string, string> = {};
  const hocRes = await scoreGuestLessonAudioViaVoiceLab({
    apiUrl: '/v1',
    authToken: 'admin-vps-jwt',
    audioBlob: sampleWav,
    targetText: 'cây lúa',
    minimalPairText: 'cây núa',
    learnerProfile: 'NORTH_STANDARD',
    buildFallbackScore: buildSyntheticPronunciationScore,
    fetchImpl: (async (_input: RequestInfo | URL, init?: RequestInit) => {
      hocHeaders = (init?.headers ?? {}) as Record<string, string>;
      return new Response(
        JSON.stringify({
          speechDetected: true,
          overallVerdict: 'CORRECT',
          focusVerdict: 'TARGET_HEARD',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch,
  });
  assert.equal(hocRes.ok, true);
  if (hocRes.ok) {
    assert.equal(hocRes.data.overallVerdict, 'CORRECT');
  }
  assert.equal(hocHeaders.Authorization, 'Bearer admin-vps-jwt');
  assert.equal(hocHeaders['X-Prefer-Calibrated-Onnx'], '1');
  assert.deepEqual(JSON.parse(hocHeaders['X-Candidates']!), ['cây lúa', 'cây núa']);

  // 3) `/mua-chu` WordRain scoring for ADMIN (token present, childId empty)
  const entry = WORD_RAIN_LEXICON.find(e => e.word === 'nón') ?? WORD_RAIN_LEXICON[0]!;
  const card = createWordRainFallingCard({
    entry,
    ageBand: '4-6',
    level: 1,
    lane: 0,
    stageWidth: 760,
    instanceSeq: 1,
  });
  let wrUrl = '';
  let wrHeaders: Record<string, string> = {};
  const wrAdminScore = await scoreWordRainUtteranceWav({
    apiUrl: 'https://speakup.example/v1',
    token: 'admin-vps-jwt',
    childId: '',
    wavBlob: sampleWav,
    activeCards: [card],
    fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
      wrUrl = String(input);
      wrHeaders = (init?.headers ?? {}) as Record<string, string>;
      return new Response(
        JSON.stringify({ overallVerdict: 'CORRECT', matchedWord: card.word }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch,
  });
  assert.equal(wrUrl, 'https://speakup.example/voice-lab/transcribe');
  assert.equal(wrHeaders.Authorization, 'Bearer admin-vps-jwt');
  assert.equal(wrHeaders['X-Prefer-Calibrated-Onnx'], '1');
  assert.equal(wrAdminScore.verdict, 'CORRECT');

  // 4) SpeechGamesHub VoiceTurnRecorder without childId submits to /voice-lab/transcribe
  const g = globalThis as unknown as Record<string, unknown>;
  const savedFetch = g.fetch;
  let vtrUrl = '';
  let vtrHeaders: Record<string, string> = {};
  let receivedOutcome = '';
  try {
    g.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      vtrUrl = String(input);
      vtrHeaders = (init?.headers ?? {}) as Record<string, string>;
      return new Response(
        JSON.stringify({
          rawTranscript: 'nón lá',
          speechDetected: true,
          focusVerdict: 'TARGET_HEARD',
          latencyMs: 39,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    const recorder = new VoiceTurnRecorder({
      apiUrl: 'https://speakup.example/v1',
      token: 'admin-vps-jwt',
      childId: '',
      callbacks: {
        onTelemetry: () => undefined,
        onMicUnavailable: () => undefined,
        onTurnResult: res => {
          receivedOutcome = res.outcome;
        },
      },
    });
    const internal = recorder as unknown as {
      armedTarget: Record<string, unknown> | null;
      recordedChunks: Blob[];
      finalizeAndSubmitCurrentCapture: () => Promise<void>;
    };
    internal.armedTarget = {
      exerciseId: '00000000-0000-4000-8000-000000000099',
      targetText: 'nón lá',
      foilText: 'lá non',
      contentUnit: 'WORD',
      game: 'G1',
    };
    internal.recordedChunks = [
      encodeFloat32ChunksToWavBlob([new Float32Array(4000).fill(0.15)], 16000),
    ];
    await internal.finalizeAndSubmitCurrentCapture();
    assert.equal(vtrUrl, 'https://speakup.example/voice-lab/transcribe');
    assert.equal(vtrHeaders.Authorization, 'Bearer admin-vps-jwt');
    assert.equal(vtrHeaders['X-Prefer-Calibrated-Onnx'], '1');
    assert.equal(receivedOutcome, 'BULLSEYE');
    recorder.dispose();
  } finally {
    g.fetch = savedFetch;
  }
});

test('V33-M01-04: Hook source invariants — lesson audio starts capture before onBeforeOpenMic, home recorder interrupts sample audio instead of blocking, and line-count caps hold', () => {
  const lessonAudioSrc = fs.readFileSync(path.join(APP_DIR, 'hoc', 'use-lesson-audio.ts'), 'utf8');
  const startCapIdx = lessonAudioSrc.indexOf('startIosOneShotAudioCapture(');
  const beforeMicIdx = lessonAudioSrc.indexOf('onBeforeOpenMic?.()');
  assert.ok(startCapIdx > 0 && beforeMicIdx > 0);
  assert.ok(
    startCapIdx < beforeMicIdx,
    'useLessonAudio must invoke startIosOneShotAudioCapture synchronously BEFORE onBeforeOpenMic (which triggers assent fetch)',
  );
  assert.ok(
    lessonAudioSrc.split(/\r?\n/).length < 200,
    `Expected use-lesson-audio.ts < 200 lines, got ${lessonAudioSrc.split(/\r?\n/).length}`,
  );
  assert.equal(lessonAudioSrc.includes('%'), false);

  const practiceRecSrc = fs.readFileSync(
    path.join(APP_DIR, '_home', 'use-practice-recorder.ts'),
    'utf8',
  );
  assert.ok(
    practiceRecSrc.split(/\r?\n/).length < 390,
    `Expected use-practice-recorder.ts < 390 lines, got ${practiceRecSrc.split(/\r?\n/).length}`,
  );
  const getMicIdx = practiceRecSrc.indexOf('acquireIosSafeMicStream(');
  const gestureCtxIdx = practiceRecSrc.indexOf('createUnlockedAudioContextInGesture()');
  assert.ok(getMicIdx > 0 && gestureCtxIdx > 0 && getMicIdx < gestureCtxIdx);

  const practiceApiSrc = fs.readFileSync(
    path.join(APP_DIR, '_home', 'practice-attempt-api.ts'),
    'utf8',
  );
  assert.ok(
    practiceApiSrc.split(/\r?\n/).length < 390,
    `Expected practice-attempt-api.ts < 390 lines, got ${practiceApiSrc.split(/\r?\n/).length}`,
  );

  const samplePlayerSrc = fs.readFileSync(
    path.join(APP_DIR, '_home', 'use-sample-audio-player.ts'),
    'utf8',
  );
  assert.equal(samplePlayerSrc.includes('isLikelyMobileWebKitDevice()'), true);
  assert.ok(samplePlayerSrc.split(/\r?\n/).length < 400);

  const wavStudioSrc = fs.readFileSync(
    path.join(APP_DIR, 'quan-tri', 'thu-mau', 'wav-16k-recorder.ts'),
    'utf8',
  );
  assert.ok(
    wavStudioSrc.split(/\r?\n/).length < 360,
    `Expected wav-16k-recorder.ts < 360 lines, got ${wavStudioSrc.split(/\r?\n/).length}`,
  );
  assert.equal(wavStudioSrc.includes('%'), false);

  const mouthGymSrc = fs.readFileSync(path.join(APP_DIR, '_ui', 'mouth-gym-warmup.tsx'), 'utf8');
  assert.ok(
    mouthGymSrc.split(/\r?\n/).length < 350,
    `Expected mouth-gym-warmup.tsx < 350 lines, got ${mouthGymSrc.split(/\r?\n/).length}`,
  );
});
