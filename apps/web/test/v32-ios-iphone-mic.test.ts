import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { scanTextForForbiddenUiTerms } from '@speakup/contracts';
import {
  acquireIosSafeMicStream,
  canBrowserCaptureMicrophoneAudio,
  createIosSafeMediaRecorder,
  createUnlockedAudioContextInGesture,
  ensureAudioContextRunning,
  ensureChild7To8Assent,
  isAudioContextPausedOrInterrupted,
  pickIosSafeRecorderMimeType,
  resolveRecordedBlobMimeType,
  tryDecodeMediaBlobTo16kWav,
} from '../app/_ui/ios-safe-audio';
import {
  scoreGuestLessonAudioViaVoiceLab,
  startIosOneShotAudioCapture,
} from '../app/_ui/ios-voice-capture';
import { NonLaVoiceLab } from '../app/_ui/non-la-voice-lab';
import { encodeFloat32ChunksToWavBlob } from '../app/components/speech-games/voice-turn-recorder';
import { WordRainCanvas } from '../app/components/word-rain/word-rain-canvas';
import { DailyLessonPlayer } from '../app/hoc/daily-lesson-player';
import { buildFallbackDailyPath, buildSyntheticPronunciationScore } from '../app/hoc/hoc-preview-data';
import { MuaChuScreen } from '../app/mua-chu/page';
import { NonLaJumpScreen } from '../app/non-la-jump/page';
import {
  inspectRiffWav16kHeader,
  startStudioWav16kCapture,
} from '../app/quan-tri/thu-mau/wav-16k-recorder';

test('V32-M01-01: iOS WebKit AudioContext gesture unlock handles both suspended and interrupted states without forcing 16 kHz constructor options', async () => {
  const prevWin = (globalThis as Record<string, unknown>).window;
  let passedOptions: unknown = 'UNSET';
  let resumeCalls = 0;
  let silentTickStarted = 0;

  try {
    (globalThis as Record<string, unknown>).window = {
      webkitAudioContext: class MockIosWebKitAudioContext {
        state: string = 'interrupted';
        sampleRate = 48000;
        destination = {};
        constructor(opts?: unknown) {
          passedOptions = opts;
        }
        resume() {
          resumeCalls += 1;
          this.state = 'running';
          return Promise.resolve();
        }
        close() {
          this.state = 'closed';
          return Promise.resolve();
        }
        createBuffer(_ch: number, len: number, sr: number) {
          return { length: len, sampleRate: sr };
        }
        createBufferSource() {
          return {
            buffer: null as unknown,
            connect: () => undefined,
            start: () => {
              silentTickStarted += 1;
            },
          };
        }
      },
    };

    const ctx = createUnlockedAudioContextInGesture();
    assert.ok(ctx !== null, 'Expected webkitAudioContext to be unlocked in user gesture');
    assert.equal(passedOptions, undefined, 'Must never pass { sampleRate: 16000 } to iOS WebKit AudioContext');
    assert.equal(resumeCalls >= 1, true, 'Interrupted iOS AudioContext must invoke resume() synchronously');
    assert.equal(silentTickStarted, 1, 'Expected 1-frame silent buffer tick to prime iOS hardware output');
    assert.equal(isAudioContextPausedOrInterrupted(ctx), false);

    (ctx as unknown as { state: string }).state = 'interrupted';
    assert.equal(isAudioContextPausedOrInterrupted(ctx), true);
    const running = await ensureAudioContextRunning(ctx);
    assert.equal(running, true);
  } finally {
    if (prevWin === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = prevWin;
  }
});

test('V32-M01-02: acquireIosSafeMicStream retries { audio: true } on OverconstrainedError/TypeError but never double-prompts NotAllowedError', async () => {
  const prevNav = (globalThis as Record<string, unknown>).navigator;
  const fakeStream = { getTracks: () => [], getAudioTracks: () => [] } as unknown as MediaStream;
  const seenConstraints: unknown[] = [];

  try {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15',
        mediaDevices: {
          getUserMedia: async (c: MediaStreamConstraints) => {
            seenConstraints.push(c);
            if (typeof c.audio === 'object') {
              const err = new Error('Overconstrained');
              err.name = 'OverconstrainedError';
              throw err;
            }
            return fakeStream;
          },
        },
      },
    });

    const stream = await acquireIosSafeMicStream({ channelCount: 1, echoCancellation: false });
    assert.equal(stream, fakeStream);
    assert.equal(seenConstraints.length, 2, 'Should retry with { audio: true } on OverconstrainedError');
    assert.deepEqual(seenConstraints[1], { audio: true });

    seenConstraints.length = 0;
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        mediaDevices: {
          getUserMedia: async (c: MediaStreamConstraints) => {
            seenConstraints.push(c);
            const denied = new Error('Permission denied');
            denied.name = 'NotAllowedError';
            throw denied;
          },
        },
      },
    });

    await assert.rejects(() => acquireIosSafeMicStream({ echoCancellation: true }), /Permission denied/);
    assert.equal(seenConstraints.length, 1, 'Must never re-prompt after NotAllowedError');
  } finally {
    if (prevNav === undefined) delete (globalThis as Record<string, unknown>).navigator;
    else Object.defineProperty(globalThis, 'navigator', { configurable: true, value: prevNav });
  }
});

test('V32-M01-03: Safari audio/mp4 MediaRecorder bitrate downgrade, MIME preservation (never overwritten with audio/webm), and Tier-2 decodeAudioData -> 16 kHz WAV', async () => {
  const prevMR = (globalThis as Record<string, unknown>).MediaRecorder;
  const prevNav = (globalThis as Record<string, unknown>).navigator;
  const fakeStream = { getTracks: () => [], getAudioTracks: () => [] } as unknown as MediaStream;

  try {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Version/17.5 Safari/604.1',
        maxTouchPoints: 5,
      },
    });

    class MockSafariMediaRecorder {
      static isTypeSupported(mime: string) {
        return mime === 'audio/mp4' || mime === 'audio/aac';
      }
      mimeType: string;
      state = 'inactive';
      constructor(_stream: MediaStream, opts?: MediaRecorderOptions) {
        if (opts && typeof opts.audioBitsPerSecond === 'number') {
          throw new DOMException('Bitrate option unsupported on this WebKit build', 'NotSupportedError');
        }
        this.mimeType = opts?.mimeType ?? 'audio/mp4';
      }
    }

    (globalThis as Record<string, unknown>).MediaRecorder = MockSafariMediaRecorder;
    assert.equal(pickIosSafeRecorderMimeType(), 'audio/mp4');

    const created = createIosSafeMediaRecorder(fakeStream, 96000);
    assert.ok(created !== null, 'Must downgrade cleanly when audioBitsPerSecond throws on iOS Safari');
    assert.equal(created.negotiatedMimeType, 'audio/mp4');

    const resolvedMime = resolveRecordedBlobMimeType(
      { mimeType: '' },
      [new Blob([new Uint8Array([1, 2, 3])], { type: '' })],
      '',
    );
    assert.equal(resolvedMime, 'audio/mp4', 'Empty recorder/chunk MIME on iPhone WebKit must resolve to audio/mp4, not audio/webm');

    // Tier-2 decodeAudioData stereo 48 kHz -> 16 kHz mono PCM16 RIFF WAV
    const fakeMp4Blob = new Blob([new Uint8Array(64).fill(7)], { type: 'audio/mp4' });
    const mockDecodeCtx = {
      state: 'running',
      decodeAudioData: async () => {
        const len = 4800; // 100 ms @ 48 kHz
        const left = new Float32Array(len);
        const right = new Float32Array(len);
        for (let i = 0; i < len; i += 1) {
          const s = 0.5 * Math.sin((2 * Math.PI * 440 * i) / 48000);
          left[i] = s;
          right[i] = s;
        }
        return {
          sampleRate: 48000,
          length: len,
          numberOfChannels: 2,
          getChannelData: (ch: number) => (ch === 0 ? left : right),
        };
      },
    } as unknown as AudioContext;

    const wav16k = await tryDecodeMediaBlobTo16kWav(
      fakeMp4Blob,
      encodeFloat32ChunksToWavBlob,
      mockDecodeCtx,
    );
    assert.ok(wav16k !== null && wav16k.type === 'audio/wav');
    const header = inspectRiffWav16kHeader(await wav16k.arrayBuffer());
    assert.equal(header.valid, true);
    assert.equal(header.sampleRate, 16000);
    assert.equal(header.channels, 1);
    assert.equal(header.bitsPerSample, 16);
  } finally {
    if (prevMR === undefined) delete (globalThis as Record<string, unknown>).MediaRecorder;
    else (globalThis as Record<string, unknown>).MediaRecorder = prevMR;
    if (prevNav === undefined) delete (globalThis as Record<string, unknown>).navigator;
    else Object.defineProperty(globalThis, 'navigator', { configurable: true, value: prevNav });
  }
});

test('V32-M01-04: WKWebView mode (typeof MediaRecorder === "undefined") captures valid 16 kHz mono PCM16 WAV via WebAudio in both startIosOneShotAudioCapture and startStudioWav16kCapture', async () => {
  const prevWin = (globalThis as Record<string, unknown>).window;
  const prevNav = (globalThis as Record<string, unknown>).navigator;
  const prevMR = (globalThis as Record<string, unknown>).MediaRecorder;
  let stoppedTracks = 0;
  type ProcFn = (ev: { inputBuffer: { getChannelData: () => Float32Array } }) => void;
  const procBox: { active: ProcFn | null } = { active: null };

  try {
    delete (globalThis as Record<string, unknown>).MediaRecorder;

    const fakeTrack = {
      stop: () => {
        stoppedTracks += 1;
      },
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    };
    const fakeStream = {
      getTracks: () => [fakeTrack],
      getAudioTracks: () => [fakeTrack],
    } as unknown as MediaStream;

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: {
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148',
        mediaDevices: {
          getUserMedia: async () => fakeStream,
        },
      },
    });

    (globalThis as Record<string, unknown>).window = {
      webkitAudioContext: class MockWkAudioContext {
        state = 'interrupted';
        sampleRate = 44100;
        destination = {};
        resume() {
          this.state = 'running';
          return Promise.resolve();
        }
        close() {
          this.state = 'closed';
          return Promise.resolve();
        }
        createMediaStreamSource() {
          return { connect: () => undefined, disconnect: () => undefined };
        }
        createAnalyser() {
          return {
            fftSize: 2048,
            connect: () => undefined,
            disconnect: () => undefined,
            getFloatTimeDomainData: (arr: Float32Array) => {
              for (let i = 0; i < arr.length; i += 1) {
                arr[i] = 0.4 * Math.sin((2 * Math.PI * 330 * i) / 44100);
              }
            },
          };
        }
        createScriptProcessor() {
          const node = { connect: () => undefined, disconnect: () => undefined };
          Object.defineProperty(node, 'onaudioprocess', {
            get: () => procBox.active,
            set: (fn: ProcFn | null) => {
              procBox.active = fn;
            },
          });
          return node;
        }
        createGain() {
          return { gain: { value: 1 }, connect: () => undefined, disconnect: () => undefined };
        }
      },
    };

    assert.equal(typeof MediaRecorder, 'undefined');
    assert.equal(canBrowserCaptureMicrophoneAudio(), true);
    assert.equal(createIosSafeMediaRecorder(fakeStream), null);

    // 1) One-shot capture (used by /hoc and Admin Console)
    let capturedResult: { blob: Blob; mimeType: string } | null = null;
    const session = await startIosOneShotAudioCapture({
      onFinalized: res => {
        capturedResult = res;
      },
    });
    assert.ok(session !== null);
    const frame44k = new Float32Array(2048);
    for (let i = 0; i < frame44k.length; i += 1) {
      frame44k[i] = 0.45 * Math.sin((2 * Math.PI * 440 * i) / 44100);
    }
    for (let k = 0; k < 4; k += 1) {
      procBox.active?.({ inputBuffer: { getChannelData: () => frame44k } });
    }
    session.stop();
    await new Promise(resolve => setTimeout(resolve, 25));

    assert.ok(capturedResult !== null, 'Expected finalized WAV blob without MediaRecorder');
    assert.equal((capturedResult as { mimeType: string }).mimeType, 'audio/wav');
    const h1 = inspectRiffWav16kHeader(await (capturedResult as { blob: Blob }).blob.arrayBuffer());
    assert.equal(h1.valid, true);
    assert.equal(h1.sampleRate, 16000);
    assert.equal(stoppedTracks >= 1, true, 'Microphone hardware tracks must stop cleanly');

    // 2) Studio 16 kHz WAV capture (/quan-tri/thu-mau) without MediaRecorder
    const studioSession = await startStudioWav16kCapture();
    for (let k = 0; k < 4; k += 1) {
      procBox.active?.({ inputBuffer: { getChannelData: () => frame44k } });
    }
    const studioClip = await studioSession.stop();
    assert.equal(studioClip.header.valid, true);
    assert.equal(studioClip.header.sampleRate, 16000);
    assert.equal(studioClip.header.channels, 1);
    assert.equal(studioClip.header.bitsPerSample, 16);
  } finally {
    if (prevMR !== undefined) (globalThis as Record<string, unknown>).MediaRecorder = prevMR;
    if (prevWin === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = prevWin;
    if (prevNav === undefined) delete (globalThis as Record<string, unknown>).navigator;
    else Object.defineProperty(globalThis, 'navigator', { configurable: true, value: prevNav });
  }
});

test('V32-M01-05: Guest /hoc scoring calls POST /voice-lab/transcribe without empty Authorization header and ensureChild7To8Assent syncs PUT /children/:id/assent for 7-8 profiles', async () => {
  const calls: Array<{ url: string; method: string; headers: Record<string, string> }> = [];
  const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({ url, method: init?.method ?? 'GET', headers });
    if (url.endsWith('/voice-lab/transcribe')) {
      return new Response(
        JSON.stringify({ speechDetected: true, focusVerdict: 'TARGET_HEARD' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/assent')) {
      return new Response(
        JSON.stringify({ assentGrantedAt: '2026-12-16T08:00:00.000Z' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return new Response('{}', { status: 404 });
  }) as unknown as typeof fetch;

  const guestRes = await scoreGuestLessonAudioViaVoiceLab({
    apiUrl: 'http://localhost:4000/v1',
    audioBlob: new Blob([new Uint8Array(128)], { type: 'audio/mp4' }),
    targetText: 'nón lá',
    minimalPairText: 'lá non',
    learnerProfile: 'NORTH_STANDARD',
    buildFallbackScore: buildSyntheticPronunciationScore,
    fetchImpl: fakeFetch,
  });
  assert.equal(guestRes.ok, true);
  if (guestRes.ok) {
    assert.equal(guestRes.data.overallVerdict, 'CORRECT');
  }
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.url, 'http://localhost:4000/voice-lab/transcribe');
  assert.equal(calls[0]!.headers['X-Adult-Voice-Consent'], 'confirmed');
  assert.equal('Authorization' in calls[0]!.headers, false, 'Guest transcribe must omit empty Authorization header');

  const skipped46 = await ensureChild7To8Assent({
    apiUrl: 'http://localhost:4000/v1',
    authToken: 'tok-parent',
    childId: 'child-46',
    ageBand: '4-6',
    consentActive: true,
    assentGrantedAt: null,
    fetchImpl: fakeFetch,
  });
  assert.equal(skipped46, null);
  assert.equal(calls.length, 1, '4-6 profile does not call /assent');

  const granted78 = await ensureChild7To8Assent({
    apiUrl: 'http://localhost:4000/v1',
    authToken: 'tok-parent',
    childId: 'child-78',
    ageBand: '7-8',
    consentActive: true,
    assentGrantedAt: null,
    fetchImpl: fakeFetch,
  });
  assert.equal(granted78, '2026-12-16T08:00:00.000Z');
  assert.equal(calls.length, 2);
  assert.equal(calls[1]!.method, 'PUT');
  assert.equal(calls[1]!.url, 'http://localhost:4000/v1/children/child-78/assent');
});

test('V32-M01-06: SSR layout & guardrails for /voice-lab (consent above non-disabled record button), Guest /mua-chu & /hoc mic consent, and 7-8 child assent banners', () => {
  // 1) /voice-lab: consent checkbox renders ABOVE record button, unchecked by default, record button not HTML-disabled
  const vlHtml = renderToStaticMarkup(
    React.createElement(NonLaVoiceLab, {
      apiUrl: 'http://localhost:4000/v1',
      autoProbe: false,
      compact: false,
    }),
  );
  const consentPos = vlHtml.indexOf('data-testid="voice-lab.adult-consent"');
  const recordBtnPos = vlHtml.indexOf('data-testid="voice-lab.record-btn"');
  assert.ok(consentPos > 0 && recordBtnPos > 0);
  assert.ok(
    consentPos < recordBtnPos,
    'voice-lab.adult-consent checkbox must render above voice-lab.record-btn on mobile viewports',
  );
  const recordBtnTag = vlHtml.match(/<button[^>]*data-testid="voice-lab\.record-btn"[^>]*>/)?.[0] ?? '';
  assert.equal(
    /\sdisabled(?:=|>|\s)/.test(recordBtnTag),
    false,
    'voice-lab.record-btn must not have HTML disabled attribute when idle (so iPhone tap triggers reminder/focus)',
  );
  assert.equal(recordBtnTag.includes('aria-disabled="true"'), true);

  // 2) Guest /mua-chu renders word-rain.guest-mic-consent-btn; 7-8yo MuaChuScreen without assent renders mua-chu.grant-assent-btn
  const guestWrHtml = renderToStaticMarkup(
    React.createElement(WordRainCanvas, {
      apiUrl: 'http://localhost:4000/v1',
    }),
  );
  assert.equal(guestWrHtml.includes('data-testid="word-rain.guest-mic-consent-btn"'), true);

  const muaChu78Html = renderToStaticMarkup(
    React.createElement(MuaChuScreen, {
      autoFetch: false,
      initialSelectedChildId: 'c78',
      initialChildren: [
        {
          id: 'c78',
          nickname: 'Minh',
          ageBand: '7-8',
          consentActive: true,
          assentGrantedAt: null,
          learnerProfile: 'NORTH_STANDARD',
          focusPhonemePairs: ['l/n'],
          currentStage: 'STAGE_1_ARTICULATION',
        },
      ],
    }),
  );
  assert.equal(muaChu78Html.includes('data-testid="mua-chu.grant-assent-btn"'), true);

  // 3) 7-8yo NonLaJumpScreen without assent renders non-la-jump.grant-assent-btn
  const nlj78Html = renderToStaticMarkup(
    React.createElement(NonLaJumpScreen, {
      autoFetch: false,
      initialToken: 'tok-parent',
      initialSelectedChildId: 'c78',
      initialChildren: [
        {
          id: 'c78',
          nickname: 'Minh',
          ageBand: '7-8',
          consentActive: true,
          assentGrantedAt: null,
          learnerProfile: 'NORTH_STANDARD',
          focusPhonemePairs: ['l/n'],
          currentStage: 'STAGE_1_ARTICULATION',
        },
      ],
    }),
  );
  assert.equal(nlj78Html.includes('data-testid="non-la-jump.grant-assent-btn"'), true);

  // 4) /hoc DailyLessonPlayer Guest & 7-8yo assent banners + 0 forbidden terms & 0 '%'
  const samplePath = buildFallbackDailyPath('NORTH_STANDARD');
  const hocGuestHtml = renderToStaticMarkup(
    React.createElement(DailyLessonPlayer, {
      dailyPath: samplePath,
      apiUrl: 'http://localhost:4000/v1',
      onExitToMap: () => undefined,
    }),
  );
  assert.equal(hocGuestHtml.includes('data-testid="hoc.guest.mic-consent-btn"'), true);

  const hoc78Html = renderToStaticMarkup(
    React.createElement(DailyLessonPlayer, {
      dailyPath: samplePath,
      apiUrl: 'http://localhost:4000/v1',
      authToken: 'tok-parent',
      childId: 'c78',
      ageBand: '7-8',
      consentActive: true,
      assentGrantedAt: null,
      onExitToMap: () => undefined,
    }),
  );
  assert.equal(hoc78Html.includes('data-testid="hoc.lesson.grant-assent-btn"'), true);

  for (const [label, html] of [
    ['NonLaVoiceLab', vlHtml],
    ['WordRainCanvas Guest', guestWrHtml],
    ['MuaChuScreen 7-8', muaChu78Html],
    ['NonLaJumpScreen 7-8', nlj78Html],
    ['DailyLessonPlayer Guest', hocGuestHtml],
    ['DailyLessonPlayer 7-8', hoc78Html],
  ] as const) {
    const plain = html.replace(/<[^>]+>/g, ' ');
    assert.equal(plain.includes('%'), false, `${label} must contain 0 percent characters`);
    assert.deepEqual(scanTextForForbiddenUiTerms(plain), [], `${label} must contain 0 forbidden UI terms`);
  }
});
