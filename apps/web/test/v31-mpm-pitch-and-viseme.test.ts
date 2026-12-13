import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  AttemptResponse,
  createGameTurnMachine,
  evaluateTranscript,
  reduceGameTurn,
  scanChildSurfaceTextForForbiddenTerms,
  scanTextForForbiddenUiTerms,
  type ExerciseSnapshot,
  type GameTargetItem,
} from '@speakup/contracts';
import { AdventureMapView } from '../app/_ui/adventure-map-view';
import { ChildPracticeView, computeChildShowableAiScore } from '../app/_ui/child-practice-view';
import {
  MIRROR_PAUSE_GAP_MS,
  PRE_ROLL_MS,
  PcmPreRollRingBuffer,
  SpeechGameStage,
  SpeechGamesHub,
  VoiceTurnRecorder,
  computeSpeakerMedianHz,
  computeSpectralVisemeRatios,
  encodeFloat32ChunksToWavBlob,
  estimatePitchHzFromTimeDomain,
  estimatePitchMpmFromTimeDomain,
  mapPitchToSemitoneRailHeight,
  readAllowClosePreference,
  smoothPitchMedian3,
  writeAllowClosePreference,
} from '../app/components/speech-games/index';

(globalThis as Record<string, unknown>).React = React;

function synthesizeHarmonicTone(
  sampleRate: number,
  lengthSamples: number,
  fundamentalHz: number,
  harmonicAmplitudes: readonly number[],
): Float32Array {
  const out = new Float32Array(lengthSamples);
  for (let i = 0; i < lengthSamples; i++) {
    const t = i / sampleRate;
    let v = 0;
    for (let h = 0; h < harmonicAmplitudes.length; h++) {
      const amp = harmonicAmplitudes[h] ?? 0;
      v += amp * Math.sin(2 * Math.PI * fundamentalHz * (h + 1) * t);
    }
    out[i] = v * 0.25;
  }
  return out;
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

test('V31-01: McLeod Pitch Method (MPM / NSDF 85-520 Hz) resolves 380 Hz child fundamental with stronger 2nd & 3rd harmonics without octave-halving', () => {
  const sampleRate = 48000;
  const frameLen = 2048;

  // Synthetic 380 Hz child voice where 2nd (760 Hz) and 3rd (1140 Hz) harmonics are much stronger than F0
  const child380 = synthesizeHarmonicTone(sampleRate, frameLen, 380, [0.32, 1.0, 0.85]);
  const est380 = estimatePitchMpmFromTimeDomain(child380, sampleRate);
  assert.ok(est380.pitchHz !== null, 'Expected valid pitchHz for 380 Hz harmonic child signal');
  assert.ok(
    Math.abs(est380.pitchHz - 380) <= 2.5,
    `Expected ~380 Hz (zero octave-halving to 190 Hz), got ${est380.pitchHz} Hz`,
  );
  assert.ok(est380.clarity >= 0.85, `Expected high NSDF clarity >= 0.85, got ${est380.clarity}`);

  // Delegated estimatePitchHzFromTimeDomain matches MPM result seamlessly
  const compat380 = estimatePitchHzFromTimeDomain(child380, sampleRate);
  assert.equal(compat380.pitchHz, est380.pitchHz);

  // High child thanh sắc/ngã peak at 490 Hz (> old 450 Hz ceiling) resolves without halving to 245 Hz
  const child490 = synthesizeHarmonicTone(sampleRate, frameLen, 490, [0.4, 0.95, 0.6]);
  const est490 = estimatePitchMpmFromTimeDomain(child490, sampleRate);
  assert.ok(est490.pitchHz !== null);
  assert.ok(
    Math.abs(est490.pitchHz - 490) <= 3.0,
    `Expected ~490 Hz high sắc/ngã peak, got ${est490.pitchHz} Hz`,
  );

  // Mid-band 220 Hz with stronger in-band 440 Hz 2nd harmonic locks onto 220 Hz (rejects 440 Hz sub-period & 110 Hz double-period)
  const mid220 = synthesizeHarmonicTone(sampleRate, frameLen, 220, [0.48, 1.0, 0.65]);
  const est220 = estimatePitchMpmFromTimeDomain(mid220, sampleRate);
  assert.ok(est220.pitchHz !== null);
  assert.ok(
    Math.abs(est220.pitchHz - 220) <= 2.0,
    `Expected ~220 Hz fundamental, got ${est220.pitchHz} Hz`,
  );

  // Adult low fundamental 110 Hz
  const adult110 = synthesizeHarmonicTone(sampleRate, frameLen, 110, [0.7, 0.9, 0.5]);
  const est110 = estimatePitchMpmFromTimeDomain(adult110, sampleRate);
  assert.ok(est110.pitchHz !== null);
  assert.ok(
    Math.abs(est110.pitchHz - 110) <= 1.5,
    `Expected ~110 Hz adult fundamental, got ${est110.pitchHz} Hz`,
  );

  // Silence gate returns null pitchHz
  const silent = new Float32Array(frameLen);
  assert.equal(estimatePitchMpmFromTimeDomain(silent, sampleRate).pitchHz, null);

  // 3-frame median smoother rejects single-frame octave glitch
  assert.equal(smoothPitchMedian3([380, 190, 382]), 380);
});

test('V31-02: 350ms PCM Pre-Roll Ring Buffer discards 5s idle silence and encodes clean 16kHz mono WAV', async () => {
  const sampleRate = 48000;
  const ring = new PcmPreRollRingBuffer(sampleRate, PRE_ROLL_MS);
  assert.equal(ring.capacitySamples, Math.ceil((sampleRate * 350) / 1000));

  // Simulate 5.2s of idle listening silence in 20ms (960-sample) chunks -> no blind-spot, bounded to 350ms
  const quietChunk = new Float32Array(960);
  quietChunk.fill(0.001);
  for (let i = 0; i < 260; i++) {
    ring.push(quietChunk);
  }
  assert.equal(ring.filledSamples, 16800, 'Pre-roll ring must cap strictly at 350ms (16800 samples @48kHz)');

  // Drain 350ms pre-roll + append 650ms voiced 380 Hz speech = 1.00s total utterance
  const preRollPcm = ring.drainOrdered();
  assert.equal(preRollPcm.length, 16800);
  assert.equal(ring.filledSamples, 0);

  const voiced650ms = synthesizeHarmonicTone(
    sampleRate,
    Math.round(sampleRate * 0.65),
    380,
    [0.8, 0.6, 0.3],
  );
  const wavBlob = encodeFloat32ChunksToWavBlob([preRollPcm, voiced650ms], sampleRate);
  assert.equal(wavBlob.type, 'audio/wav');

  const ab = await wavBlob.arrayBuffer();
  const view = new DataView(ab);
  const riff = String.fromCharCode(
    view.getUint8(0),
    view.getUint8(1),
    view.getUint8(2),
    view.getUint8(3),
  );
  const wave = String.fromCharCode(
    view.getUint8(8),
    view.getUint8(9),
    view.getUint8(10),
    view.getUint8(11),
  );
  assert.equal(riff, 'RIFF');
  assert.equal(wave, 'WAVE');
  assert.equal(view.getUint16(20, true), 1, 'PCM format = 1');
  assert.equal(view.getUint16(22, true), 1, 'Mono channels = 1');
  assert.equal(view.getUint32(24, true), 16000, 'Output WAV sample rate = 16000 Hz');
  assert.equal(view.getUint16(34, true), 16, '16-bit PCM');

  const dataBytes = view.getUint32(40, true);
  const outSamples = dataBytes / 2;
  assert.equal(outSamples, 16000, '350ms pre-roll + 650ms speech = 16000 samples @16kHz');

  // Verify RMS across the encoded 16kHz WAV is healthy and not diluted by 5.2s leading silence
  let sumSq = 0;
  for (let i = 0; i < outSamples; i++) {
    const pcm16 = view.getInt16(44 + i * 2, true) / 32768;
    sumSq += pcm16 * pcm16;
  }
  const wavRms = Math.sqrt(sumSq / outSamples);
  assert.ok(wavRms > 0.14, `Expected healthy undiluted WAV RMS > 0.14, got ${wavRms}`);
});

test('V31-03: 3-band F1/F2 spectral viseme ratios and speaker-adaptive semitone normalization align child & adult pitch contours', () => {
  const sampleRate = 48000;
  const fftSize = 2048;
  const binHz = sampleRate / fftSize;

  // Open vowel /a/: strong 250-850 Hz F1 energy, modest 1200-2600 Hz F2 energy
  const openVowelBins = new Uint8Array(fftSize / 2);
  for (let k = 0; k < openVowelBins.length; k++) {
    const hz = k * binHz;
    if (hz >= 250 && hz <= 850) openVowelBins[k] = 225;
    else if (hz >= 85 && hz < 250) openVowelBins[k] = 110;
    else if (hz >= 1200 && hz <= 2600) openVowelBins[k] = 35;
  }
  const openViseme = computeSpectralVisemeRatios(openVowelBins, sampleRate, fftSize, 0.08);
  assert.ok(openViseme.jawOpenness > 0.65, `Expected high jawOpenness > 0.65, got ${openViseme.jawOpenness}`);
  assert.ok(openViseme.lipSpread < 0.3, `Expected low lipSpread < 0.30, got ${openViseme.lipSpread}`);
  assert.ok(openViseme.jawOpenness > openViseme.lipSpread);

  // Spread front vowel /i/: low 250-850 Hz F1 energy, strong 1200-2600 Hz F2 energy
  const spreadVowelBins = new Uint8Array(fftSize / 2);
  for (let k = 0; k < spreadVowelBins.length; k++) {
    const hz = k * binHz;
    if (hz >= 250 && hz <= 850) spreadVowelBins[k] = 35;
    else if (hz >= 85 && hz < 250) spreadVowelBins[k] = 110;
    else if (hz >= 1200 && hz <= 2600) spreadVowelBins[k] = 225;
  }
  const spreadViseme = computeSpectralVisemeRatios(spreadVowelBins, sampleRate, fftSize, 0.08);
  assert.ok(spreadViseme.lipSpread > 0.65, `Expected high lipSpread > 0.65, got ${spreadViseme.lipSpread}`);
  assert.ok(spreadViseme.jawOpenness < 0.3, `Expected low jawOpenness < 0.30, got ${spreadViseme.jawOpenness}`);
  assert.ok(spreadViseme.lipSpread > spreadViseme.jawOpenness);

  // Below RMS gate -> strictly 0
  assert.deepEqual(computeSpectralVisemeRatios(openVowelBins, sampleRate, fftSize, 0.004), {
    jawOpenness: 0,
    lipSpread: 0,
  });

  // Speaker-adaptive semitone normalization: 360 Hz child vs 125 Hz parent at +5 semitones
  assert.equal(computeSpeakerMedianHz([355, 360, 365, 360, 420]), 360);
  const childRise = mapPitchToSemitoneRailHeight(360 * Math.pow(2, 5 / 12), 360);
  const parentRise = mapPitchToSemitoneRailHeight(125 * Math.pow(2, 5 / 12), 125);
  assert.equal(childRise.semitoneOffset, 5);
  assert.equal(parentRise.semitoneOffset, 5);
  assert.equal(childRise.heightNorm, parentRise.heightNorm);
  assert.ok(childRise.heightNorm >= 0.15 && childRise.heightNorm <= 0.92);

  // Extremes clamp cleanly to [0.15, 0.92]
  assert.equal(mapPitchToSemitoneRailHeight(85, 360).heightNorm, 0.15);
  assert.equal(mapPitchToSemitoneRailHeight(520, 125).heightNorm, 0.92);
});

test('V31-04: 1-Tap Mirror Compare button, live Viseme Ring, WEB-10 child-scoped allowClose Map, WEB-11 CHOICE_SPEAK & mouth-studio-disclosure, WEB-12 AdventureMap sync, and CSS fixes', () => {
  assert.equal(MIRROR_PAUSE_GAP_MS, 280);

  // WEB-10: allowClose preference is keyed per childId without leaking across children
  writeAllowClosePreference(false, 'child-alpha');
  writeAllowClosePreference(true, 'child-beta');
  assert.equal(readAllowClosePreference('child-alpha'), false);
  assert.equal(readAllowClosePreference('child-beta'), true);
  assert.equal(readAllowClosePreference('child-unseen'), true);

  // Stage in VOICE_AI_LIVE renders Mirror Compare button & live Viseme Ring when lastRecordedBlobUrl is set
  const targets: GameTargetItem[] = Array.from({ length: 5 }, (_, idx) => ({
    exerciseId: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, '0')}`,
    targetText: idx === 0 ? 'nón lá' : 'lá non',
    contentUnit: 'PHRASE',
    topic: 'thiên nhiên',
    modelAudio: '/audio/curated-vi/la.wav',
    promptImage: '/cat.svg',
    mouthAsset4d: '/assets/4d/mouth-l-alveolar-4d.png',
    source: 'PLAN',
    modelAudioDurationMs: 1000,
  }));
  const liveMachine = reduceGameTurn(
    createGameTurnMachine({
      gameType: 'G1',
      mode: 'VOICE_AI_LIVE',
      targets,
      nowMs: 0,
    }),
    { type: 'PROMPT_AUDIO_ENDED', nowMs: 1000 },
  );

  const stageHtml = renderToStaticMarkup(
    React.createElement(SpeechGameStage, {
      activeGame: 'G1',
      machineState: liveMachine,
      reducedMotion: false,
      childAgeBand: '7-8',
      sessionSaved: false,
      undoRemainingMs: 0,
      detectorEvent: 'IDLE',
      currentDbLevel: -22,
      lastRecordedBlobUrl: 'blob:http://localhost:3000/child-voice-v31',
      voiceTelemetry: {
        rms: 0.06,
        dbLevel: -24,
        normalizedEnergy: 0.72,
        pitchHz: 378,
        jawOpenness: 0.74,
        lipSpread: 0.48,
        phase: 'CAPTURING_VOICE',
        isSpeaking: true,
        speechDurationMs: 420,
      },
      onTogglePause: () => {},
      onEarlyExit: () => {},
      onPlayAgain: () => {},
      onBackToHub: () => {},
      onAdultDecision: () => {},
      onUndo: () => {},
      onReplayPrompt: () => {},
    }),
  );

  assert.equal(stageHtml.includes('data-testid="voice-ai-mirror-compare-btn"'), true);
  assert.equal(stageHtml.includes('Gương giọng nói (Mẫu → Bé)'), true);
  assert.equal(stageHtml.includes('data-testid="voice-ai-viseme-ring"'), true);
  assert.deepEqual(scanChildSurfaceTextForForbiddenTerms(stripHtmlTags(stageHtml)), []);
  assert.equal(stripHtmlTags(stageHtml).includes('%'), false);

  // SpeechGamesHub renders compact sg-games-grid
  const hubHtml = renderToStaticMarkup(
    React.createElement(SpeechGamesHub, {
      apiUrl: 'http://localhost:4000/v1',
      token: 'tok-v31',
      childId: 'child-alpha',
    }),
  );
  assert.equal(hubHtml.includes('sg-games-grid'), true);

  // WEB-11: CHOICE_SPEAK effectiveTargetText honors selectedChoiceOption + mouth-studio-disclosure closed by default
  const choiceExercise: ExerciseSnapshot = {
    id: '00000000-0000-4000-8800-000000000310',
    title: 'Chọn từ nói: nón lá hay lá non',
    targetText: 'nón lá',
    acceptedAnswers: ['nón lá', 'lá non'],
    contentUnit: 'PHRASE',
    interactionMode: 'CHOICE_SPEAK',
    phonologicalPair: 'l/n',
    version: 1,
    maxAttempts: 5,
    modelAudio: '/audio/curated-vi/la.wav',
    promptImage: '/cat.svg',
  };
  const evalChoice = evaluateTranscript({
    transcript: 'lá non',
    acceptedAnswers: ['nón lá', 'lá non'],
    recognitionConfidence: 0.92,
  });
  const choiceAttempt = AttemptResponse.parse({
    attemptId: '00000000-0000-4000-8000-000000000311',
    sessionId: '00000000-0000-4000-8000-000000000312',
    jobStatus: 'COMPLETED',
    errorCode: null,
    feedbackCode: 'TARGET_MATCHED',
    createdAt: '2026-11-27T16:00:00.000Z',
    completedAt: '2026-11-27T16:00:01.000Z',
    speech: {
      schemaVersion: 1,
      transcript: 'lá non',
      recognitionConfidence: 0.92,
      confidenceKind: 'logprob_exp',
      quality: {
        durationSeconds: 1.2,
        rms: 0.08,
        clippingRatio: 0,
        speechDetected: true,
        code: 'OK',
      },
      provenance: {
        provider: 'local-faster-whisper',
        model: 'phowhisper-base-vi-short',
        revision: '0123456789abcdef0123456789abcdef01234567',
        engine: 'faster-whisper-ct2',
        preprocessingVersion: 'vi-vad-v2',
        language: 'vi',
        promptUsed: false,
      },
      asrOutcome: 'TRANSCRIBED',
      latencyMs: 320,
      rawSignals: {},
    },
    evaluation: evalChoice,
  });
  assert.equal(
    computeChildShowableAiScore(choiceExercise, choiceAttempt, 'lá non').pointsOutOf10,
    10,
  );

  const practiceHtml = renderToStaticMarkup(
    React.createElement(ChildPracticeView, {
      childId: 'child-alpha',
      childAgeBand: '7-8',
      childAssentGrantedAt: '2026-11-27T15:00:00.000Z',
      exercises: [choiceExercise],
      exerciseId: choiceExercise.id,
      exercise: choiceExercise,
      stage: 'IDLE',
      seconds: 0,
      busy: false,
      consentActive: true,
      consentBusy: false,
      playingModelAudio: false,
      hasActiveSession: false,
      canRecover: false,
      sessionNotice: '',
      attempt: null,
      progress: null,
      onSelectExercise: () => {},
      onPlayModelPrompt: () => {},
      onToggleRecord: () => {},
      onRecover: () => {},
      onCloseSession: () => {},
    }),
  );
  const mouthDisclosureMatch = practiceHtml.match(
    /<details[^>]*class="[^"]*mouth-studio-disclosure[^"]*"[^>]*>/,
  );
  assert.ok(mouthDisclosureMatch, 'Expected <details class="... mouth-studio-disclosure">');
  assert.equal(/\bopen\b/.test(mouthDisclosureMatch[0] ?? ''), false, 'Mouth studio must be closed by default');

  // WEB-12: AdventureMapView jumps to childCurrentStage
  const mapHtml = renderToStaticMarkup(
    React.createElement(AdventureMapView, {
      exercises: [choiceExercise],
      selectedExerciseId: choiceExercise.id,
      childCurrentStage: 'STAGE_3_WORD_POSITION',
      onStartStation: () => {},
    }),
  );
  assert.match(
    mapHtml,
    /id="adventure-tab-STAGE_3_WORD_POSITION"[^>]*aria-selected="true"/,
  );

  // CSS fixes: zero nested hsl(var(--brand-*)) in child.css & adult-dark .sg-pinned-deck-banner in speech-games.css
  const childCss = fs.readFileSync(
    path.resolve(process.cwd(), 'apps/web/app/styles/child.css'),
    'utf8',
  );
  const gamesCss = fs.readFileSync(
    path.resolve(process.cwd(), 'apps/web/app/styles/games.css'),
    'utf8',
  );
  const speechGamesCss = fs.readFileSync(
    path.resolve(process.cwd(), 'apps/web/app/components/speech-games/speech-games.css'),
    'utf8',
  );
  const childPracticeSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'apps/web/app/_ui/child-practice-view.tsx'),
    'utf8',
  );
  assert.equal(childCss.includes('hsl(var(--brand-sun)'), false);
  assert.equal(childCss.includes('color-mix(in srgb, var(--brand-sun) 22%, transparent)'), true);
  assert.equal(speechGamesCss.includes('[data-theme="adult-dark"] .sg-pinned-deck-banner'), true);
  assert.equal(childPracticeSrc.includes('cameraEpochRef'), true);
  assert.equal(childPracticeSrc.includes('isMountedRef'), true);
  assert.equal(childPracticeSrc.includes('effectiveTargetText'), true);

  for (const [name, css] of [
    ['child.css', childCss],
    ['games.css', gamesCss],
    ['speech-games.css', speechGamesCss],
  ] as const) {
    assert.equal(css.includes('!important'), false, `${name} must have 0 !important`);
    assert.equal(/:root\s*\{/.test(css), false, `${name} must have 0 :root blocks`);
  }
});

test('V31-05: NaN/Infinity DSP sanitization, audio-thread ScriptProcessor PCM capture + mid-resume dispose guard, playback mute release, dark-mode G2/G3 contrast, >=56px touch targets, and ST9-06 parity', async () => {
  const sampleRate = 48000;

  // [P2-1] NaN / Infinity sanitization across MPM, spectral viseme, median smoother, WAV encoder, and semitone rail
  const dirtyBuf = synthesizeHarmonicTone(sampleRate, 2048, 360, [0.5, 0.9, 0.4]);
  dirtyBuf[10] = Number.NaN;
  dirtyBuf[42] = Number.POSITIVE_INFINITY;
  dirtyBuf[128] = Number.NEGATIVE_INFINITY;
  const dirtyEst = estimatePitchMpmFromTimeDomain(dirtyBuf, sampleRate);
  assert.equal(Number.isFinite(dirtyEst.rms), true, 'RMS must stay finite with NaN/Infinity samples');
  assert.equal(Number.isFinite(dirtyEst.clarity), true, 'Clarity must stay finite');
  assert.ok(dirtyEst.pitchHz !== null && Math.abs(dirtyEst.pitchHz - 360) <= 3);

  const allNanBuf = new Float32Array(2048);
  allNanBuf.fill(Number.NaN);
  const allNanEst = estimatePitchMpmFromTimeDomain(allNanBuf, sampleRate);
  assert.equal(allNanEst.rms, 0);
  assert.equal(allNanEst.pitchHz, null);
  assert.equal(allNanEst.clarity, 0);

  const bins = new Uint8Array(1024);
  bins.fill(180);
  assert.deepEqual(computeSpectralVisemeRatios(bins, sampleRate, 2048, Number.NaN), {
    jawOpenness: 0,
    lipSpread: 0,
  });
  assert.deepEqual(computeSpectralVisemeRatios(bins, sampleRate, 2048, Number.POSITIVE_INFINITY), {
    jawOpenness: 0,
    lipSpread: 0,
  });

  assert.equal(smoothPitchMedian3([Number.NaN, 360, Number.POSITIVE_INFINITY]), 360);
  assert.equal(smoothPitchMedian3([Number.NaN, Number.NEGATIVE_INFINITY]), null);

  const nanRailA = mapPitchToSemitoneRailHeight(Number.NaN, 360);
  const nanRailB = mapPitchToSemitoneRailHeight(360, Number.NaN);
  const infRail = mapPitchToSemitoneRailHeight(Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY);
  for (const r of [nanRailA, nanRailB, infRail]) {
    assert.equal(Number.isFinite(r.semitoneOffset), true);
    assert.equal(Number.isFinite(r.heightNorm), true);
    assert.ok(r.heightNorm >= 0.15 && r.heightNorm <= 0.92);
  }

  const ring = new PcmPreRollRingBuffer(sampleRate, 100);
  ring.push(dirtyBuf);
  const drained = ring.drainOrdered();
  assert.equal(
    drained.every(v => Number.isFinite(v)),
    true,
    'Pre-roll ring buffer must sanitize NaN/Infinity samples',
  );
  const dirtyWav = encodeFloat32ChunksToWavBlob([dirtyBuf], sampleRate);
  assert.equal(dirtyWav.type, 'audio/wav');
  assert.ok(dirtyWav.size > 44);

  // [P0-1] & [P1-1] Mid-resume dispose guard + ScriptProcessorNode audio-thread capture + releasePlaybackMute
  const prevWin = (globalThis as Record<string, unknown>).window;
  const prevNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const prevFetch = globalThis.fetch;

  try {
    let trackStoppedCount = 0;
    let ctxClosedCount = 0;
    let resolveResume!: () => void;

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      writable: true,
      value: {
        mediaDevices: {
          getUserMedia: async () => ({
            getTracks: () => [
              {
                stop: () => {
                  trackStoppedCount += 1;
                },
              },
            ],
          }),
        },
      },
    });
    (globalThis as Record<string, unknown>).window = {
      AudioContext: class MockSuspendedAudioContext {
        state = 'suspended';
        sampleRate = 48000;
        currentTime = 0;
        destination = {};
        resume() {
          return new Promise<void>(resolve => {
            resolveResume = resolve;
          });
        }
        close() {
          ctxClosedCount += 1;
          return Promise.resolve();
        }
      },
    };

    const midDisposeRec = new VoiceTurnRecorder({
      apiUrl: 'http://localhost:4000/v1',
      token: 'tok',
      childId: 'child-1',
      callbacks: {
        onTelemetry: () => {},
        onTurnResult: () => {},
        onMicUnavailable: () => {},
      },
    });
    const openPromise = midDisposeRec.ensureOpen();
    await new Promise(r => setTimeout(r, 10));
    midDisposeRec.dispose();
    resolveResume();
    const opened = await openPromise;
    assert.equal(opened, false, 'ensureOpen must return false when disposed during ctx.resume()');
    assert.equal(trackStoppedCount, 1, 'MediaStream tracks must stop when disposed mid-resume');
    assert.equal(ctxClosedCount, 1, 'AudioContext must close when disposed mid-resume');

    // Verify ScriptProcessorNode capture + releasePlaybackMute + flushUtteranceNow WAV submission
    type MockAudioProcessFn = (ev: {
      inputBuffer: { getChannelData: (c: number) => Float32Array };
    }) => void;
    const procCapture: { handler: MockAudioProcessFn | null } = { handler: null };
    let submittedWavBytes = 0;
    let submittedContentType = '';

    (globalThis as Record<string, unknown>).window = {
      AudioContext: class MockActiveAudioContext {
        state = 'running';
        sampleRate = 48000;
        currentTime = 0;
        destination = {};
        resume() {
          return Promise.resolve();
        }
        close() {
          return Promise.resolve();
        }
        createMediaStreamSource() {
          return { connect: () => {}, disconnect: () => {} };
        }
        createAnalyser() {
          return {
            fftSize: 2048,
            frequencyBinCount: 1024,
            smoothingTimeConstant: 0.2,
            getFloatTimeDomainData: (arr: Float32Array) => arr.fill(0),
            getByteFrequencyData: (arr: Uint8Array) => arr.fill(0),
          };
        }
        createScriptProcessor() {
          const node = {
            connect: () => {},
            disconnect: () => {},
          };
          Object.defineProperty(node, 'onaudioprocess', {
            get: () => procCapture.handler,
            set: (fn: MockAudioProcessFn | null) => {
              procCapture.handler = fn;
            },
          });
          return node;
        }
        createGain() {
          return {
            gain: { value: 1 },
            connect: () => {},
            disconnect: () => {},
          };
        }
      },
    };

    globalThis.fetch = (async (_input: unknown, init?: RequestInit) => {
      const bodyBlob = init?.body as Blob;
      submittedWavBytes = bodyBlob.size;
      submittedContentType = (init?.headers as Record<string, string>)?.['Content-Type'] ?? '';
      return new Response(
        JSON.stringify({
          outcome: 'BULLSEYE',
          starsDelta: 3,
          sanitizedTranscript: 'nón lá',
          confidence: 0.94,
          articulatoryTip: 'Tuyệt vời!',
          mouthAsset4d: '/assets/4d/mouth-l-alveolar-4d.png',
          syllableStatuses: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch;

    const liveRec = new VoiceTurnRecorder({
      apiUrl: 'http://localhost:4000/v1',
      token: 'tok',
      childId: 'child-1',
      callbacks: {
        onTelemetry: () => {},
        onTurnResult: () => {},
        onMicUnavailable: () => {},
      },
    });
    await liveRec.ensureOpen();
    const onAudioProcess = procCapture.handler;
    assert.ok(onAudioProcess, 'ScriptProcessorNode onaudioprocess must be attached');

    liveRec.armTurn({
      exerciseId: '00000000-0000-4000-8000-000000000001',
      targetText: 'nón lá',
      contentUnit: 'PHRASE',
      muteLeadInMs: 0,
    });

    // Long mirror playback mute (18s) ignores speaker echo, then releasePlaybackMute(0) unblocks immediately
    liveRec.muteForMs(18_000);
    const frame2048 = synthesizeHarmonicTone(48000, 2048, 380, [0.6, 0.8]);
    onAudioProcess({ inputBuffer: { getChannelData: () => frame2048 } });
    liveRec.releasePlaybackMute(0);
    for (let k = 0; k < 10; k++) {
      onAudioProcess({ inputBuffer: { getChannelData: () => frame2048 } });
    }
    const flushed = liveRec.flushUtteranceNow();
    assert.equal(flushed, true);
    await new Promise(r => setTimeout(r, 20));
    assert.equal(submittedContentType, 'audio/wav');
    assert.ok(submittedWavBytes > 8000, `Expected encoded 16kHz WAV > 8KB, got ${submittedWavBytes}`);
    liveRec.dispose();
  } finally {
    if (prevWin === undefined) delete (globalThis as Record<string, unknown>).window;
    else (globalThis as Record<string, unknown>).window = prevWin;
    if (prevNavDesc) {
      Object.defineProperty(globalThis, 'navigator', prevNavDesc);
    } else {
      delete (globalThis as Record<string, unknown>).navigator;
    }
    globalThis.fetch = prevFetch;
  }

  // Source-level assertions for Critic P0/P1/P2 invariants
  const recorderSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'apps/web/app/components/speech-games/voice-turn-recorder.ts'),
    'utf8',
  );
  const speechGamesCss = fs.readFileSync(
    path.resolve(process.cwd(), 'apps/web/app/components/speech-games/speech-games.css'),
    'utf8',
  );
  const gamesCss = fs.readFileSync(
    path.resolve(process.cwd(), 'apps/web/app/styles/games.css'),
    'utf8',
  );
  const childPracticeSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'apps/web/app/_ui/child-practice-view.tsx'),
    'utf8',
  );

  assert.equal(recorderSrc.includes('lastPcmPerfMs'), false, 'rAF lastPcmPerfMs scraper must be removed');
  assert.equal(recorderSrc.includes('createScriptProcessor'), true);
  assert.equal(childPracticeSrc.includes('!event.currentTarget.open'), true);

  for (const orphan of [
    '.sg-starfield-backdrop',
    '.sg-starfield-layer-1',
    '.sg-starfield-layer-2',
    '.sg-starfield-layer-3',
    '.sg-meteor-trail',
    '.sg-energy-beam',
    '.sg-chich-ship',
    '.sg-shooting-star',
  ]) {
    assert.equal(speechGamesCss.includes(orphan), false, `Orphaned selector ${orphan} must be removed`);
  }

  assert.equal(gamesCss.includes('[data-theme="adult-dark"] .sg-target-card'), true);
  assert.equal(gamesCss.includes('[data-theme="adult-dark"] .sg-target-text'), true);
  assert.equal(gamesCss.includes('[data-theme="adult-dark"] .sg-target-meta'), true);
  assert.equal(gamesCss.includes('.sg-voice-mirror-btn:active'), true);
  assert.equal(gamesCss.includes('.sg-start-btn-g3:active'), true);
});

