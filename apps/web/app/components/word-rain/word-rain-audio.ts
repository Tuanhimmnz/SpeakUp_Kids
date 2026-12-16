'use client';

import {
  acquireIosSafeMicStream,
  attachIosInterruptionAutoResume,
  createUnlockedAudioContextInGesture,
  ensureAudioContextRunning,
  isAudioContextPausedOrInterrupted,
  safeCloseAudioContext,
  stopMediaStreamTracks,
} from '../../_ui/ios-safe-audio';
import { resolveMediaHref } from '../../_ui/media-url';
import { getWordRainMuted } from '../../_ui/session-store';
import {
  PITCH_RMS_GATE,
  PcmPreRollRingBuffer,
  encodeFloat32ChunksToWavBlob,
} from '../speech-games/voice-turn-recorder';
import {
  evaluateSpokenTranscriptAgainstCards,
  getEffectiveModelPlaybackRate,
  type WordRainDailyTurnPayload,
  type WordRainFallingCard,
  type WordRainPronunciationInput,
} from './word-rain-engine';

export const WORD_RAIN_PRE_ROLL_MS = 280;
export const WORD_RAIN_MAX_UTTERANCE_MS = 1500;
export const WORD_RAIN_MIN_SPEECH_MS = 130;
export const WORD_RAIN_TRAILING_SILENCE_MS = 230;
export const WORD_RAIN_ONSET_HOLD_MS = 45;
export const WORD_RAIN_WAVEFORM_BARS = 24;

export interface WordRainAudioLevelSnapshot {
  readonly rms: number;
  readonly normalizedEnergy: number;
  readonly isSpeaking: boolean;
  readonly micReady: boolean;
  readonly bars: Float32Array;
}

export interface WordRainVadStreamerCallbacks {
  readonly onAudioLevel: (snapshot: WordRainAudioLevelSnapshot) => void;
  readonly onSpeechOnset: () => void;
  readonly onSpeechCancelled: () => void;
  readonly onUtteranceWavReady: (wavBlob: Blob) => void;
  readonly onMicUnavailable?: (reason: string) => void;
}

export interface WordRainTestHook {
  mockPronunciationResult?: WordRainPronunciationInput;
  lastPlayedAudioRate?: number;
  lastPlayedAudioUrl?: string;
  getState?: () => {
    phase: string;
    remainingMs: number;
    xp: number;
    cards: Array<{ instanceId: string; word: string; x: number; y: number }>;
  };
  injectTranscript?: (transcript: string) => void;
  injectWavBlob?: (wavBlob: Blob) => Promise<void>;
}

declare global {
  interface Window {
    __SPEAKUP_TEST_WORD_RAIN__?: WordRainTestHook;
  }
}

/**
 * Generates a valid 16 kHz 16-bit mono RIFF PCM WAV Blob (e.g. gentle 220 Hz synthetic voice tone)
 * for deterministic headless tests and hardware-free accessibility verification.
 */
export function createSyntheticMono16kWavBlob(durationMs = 360, frequencyHz = 220): Blob {
  const sampleRate = 16000;
  const totalSamples = Math.max(320, Math.floor((sampleRate * durationMs) / 1000));
  const pcm = new Float32Array(totalSamples);
  for (let i = 0; i < totalSamples; i += 1) {
    const t = i / sampleRate;
    const env = Math.sin((Math.PI * i) / totalSamples);
    pcm[i] = Math.sin(2 * Math.PI * frequencyHz * t) * 0.28 * env;
  }
  return encodeFloat32ChunksToWavBlob([pcm], sampleRate);
}

/**
 * Normalizes any JSON response from `/children/:id/pronunciation-quick` or `/voice-lab/transcribe`
 * into a clean `WordRainPronunciationInput` for the deterministic game engine.
 */
export function normalizeQuickPronunciationResponse(
  payload: unknown,
  activeCards: readonly WordRainFallingCard[],
): WordRainPronunciationInput {
  if (!payload || typeof payload !== 'object') {
    return { verdict: 'NO_MATCH' };
  }

  const rec = payload as Record<string, unknown>;
  const rawVerdict =
    typeof rec.overallVerdict === 'string'
      ? rec.overallVerdict.trim().toUpperCase()
      : typeof rec.verdict === 'string'
        ? rec.verdict.trim().toUpperCase()
        : typeof rec.outcome === 'string'
          ? rec.outcome.trim().toUpperCase()
          : '';

  const matchedWord =
    typeof rec.matchedTarget === 'string'
      ? rec.matchedTarget
      : typeof rec.matchedWord === 'string'
        ? rec.matchedWord
        : typeof rec.targetWord === 'string'
          ? rec.targetWord
          : typeof rec.targetText === 'string'
            ? rec.targetText
            : typeof rec.word === 'string'
              ? rec.word
              : typeof rec.confusedTarget === 'string'
                ? rec.confusedTarget
                : null;

  const transcript =
    typeof rec.transcript === 'string'
      ? rec.transcript
      : typeof rec.rawTranscript === 'string'
        ? rec.rawTranscript
        : typeof rec.sanitizedTranscript === 'string'
          ? rec.sanitizedTranscript
          : null;

  const articulatoryHint =
    typeof rec.coachingHint === 'string'
      ? rec.coachingHint
      : typeof rec.articulatoryHint === 'string'
        ? rec.articulatoryHint
        : typeof rec.hint === 'string'
          ? rec.hint
          : typeof rec.coachTip === 'string'
            ? rec.coachTip
            : null;

  if (rawVerdict === 'CORRECT' || rawVerdict === 'BULLSEYE' || rawVerdict === 'TARGET_MATCHED') {
    if (matchedWord) {
      return {
        verdict: 'CORRECT',
        matchedWord,
        transcript,
      };
    }
    if (transcript) {
      const fromText = evaluateSpokenTranscriptAgainstCards(transcript, activeCards);
      if (fromText.verdict !== 'NO_MATCH') return fromText;
    }
    return {
      verdict: 'CORRECT',
      matchedWord: activeCards[0]?.word ?? null,
      transcript,
    };
  }

  if (rawVerdict === 'CONFUSED' || rawVerdict === 'FOIL_HEARD' || rawVerdict === 'MINIMAL_PAIR_CONFUSED') {
    return {
      verdict: 'CONFUSED',
      matchedWord,
      transcript,
      articulatoryHint,
    };
  }

  if (transcript && transcript.trim().length > 0) {
    return evaluateSpokenTranscriptAgainstCards(transcript, activeCards);
  }

  return {
    verdict: 'NO_MATCH',
    transcript,
  };
}

function cleanApiBase(apiUrl: string): string {
  const trimmed = (apiUrl || '/v1').trim().replace(/\/+$/, '');
  return trimmed || '/v1';
}

export async function scoreWordRainUtteranceWav(params: {
  readonly apiUrl: string;
  readonly token?: string;
  readonly childId?: string;
  readonly allowAdultTrialWithoutChild?: boolean;
  readonly wavBlob: Blob;
  readonly activeCards: readonly WordRainFallingCard[];
  readonly fetchImpl?: typeof fetch;
}): Promise<WordRainPronunciationInput> {
  if (
    typeof window !== 'undefined' &&
    window.__SPEAKUP_TEST_WORD_RAIN__?.mockPronunciationResult
  ) {
    return window.__SPEAKUP_TEST_WORD_RAIN__.mockPronunciationResult;
  }

  const activeCardWords = params.activeCards.map(c => c.word);
  if (activeCardWords.length === 0) {
    return { verdict: 'NO_MATCH' };
  }

  const fetcher = params.fetchImpl ?? fetch;
  const base = cleanApiBase(params.apiUrl);
  const token = (params.token ?? '').trim();
  const childId = (params.childId ?? '').trim();

  if (childId && token) {
    const candidatesParam = encodeURIComponent(JSON.stringify(activeCardWords));
    const quickEndpoints = [
      `${base}/children/${encodeURIComponent(childId)}/pronunciation-quick?candidates=${candidatesParam}`,
      `${base}/children/${encodeURIComponent(childId)}/pronunciation/quick?candidates=${candidatesParam}`,
    ];

    for (const endpoint of quickEndpoints) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000);
      try {
        const res = await fetcher(endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': params.wavBlob.type || 'audio/wav',
          },
          body: params.wavBlob,
          signal: ctrl.signal,
        });
        clearTimeout(timer);

        if (res.status === 404) {
          continue;
        }
        if (res.status === 401 || res.status === 403) {
          return { verdict: 'NO_MATCH', authRequired: true };
        }
        if (!res.ok) {
          return { verdict: 'NO_MATCH' };
        }
        const json = (await res.json()) as unknown;
        return normalizeQuickPronunciationResponse(json, params.activeCards);
      } catch {
        clearTimeout(timer);
        return { verdict: 'NO_MATCH' };
      }
    }
    return { verdict: 'NO_MATCH' };
  }

  // When an authenticated token is present WITH a childId, we already handled & returned above
  // (never falling back to /voice-lab/transcribe for a child session). When childId is absent
  // (ADMIN / SPECIALIST / PARENT with 0 child profiles, or unauthenticated Guest), allow direct
  // calibrated ONNX scoring via /voice-lab/transcribe unless explicitly disabled.
  if (token && params.allowAdultTrialWithoutChild === false) {
    return { verdict: 'NO_MATCH' };
  }

  const cleanWords = Array.from(
    new Set(activeCardWords.map(w => w.trim()).filter(w => w.length > 0)),
  );
  const candidatesHeaderJson = JSON.stringify(cleanWords).replace(
    /[\u0100-\uffff]/g,
    ch => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
  const voiceLabRoot = base.replace(/\/v1$/, '');
  const transcribeUrl = `${voiceLabRoot}/voice-lab/transcribe`;
  const headers: Record<string, string> = {
    'Content-Type': params.wavBlob.type || 'audio/wav',
    'X-Adult-Voice-Consent': 'confirmed',
    'X-Fast-Partial': '0',
    'X-Prefer-Calibrated-Onnx': '1',
    'X-Target-Text': encodeURIComponent(cleanWords[0] ?? ''),
    'X-Candidates': candidatesHeaderJson,
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetcher(transcribeUrl, {
      method: 'POST',
      headers,
      body: params.wavBlob,
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (res.status === 401 || res.status === 403) {
      return { verdict: 'NO_MATCH', authRequired: true };
    }
    if (!res.ok) {
      return { verdict: 'NO_MATCH' };
    }
    const json = (await res.json()) as unknown;
    return normalizeQuickPronunciationResponse(json, params.activeCards);
  } catch {
    clearTimeout(timer);
    return { verdict: 'NO_MATCH' };
  }
}

export async function submitWordRainDailyTurn(params: {
  readonly apiUrl: string;
  readonly token?: string;
  readonly childId?: string;
  readonly durationSeconds?: number;
  readonly turn: WordRainDailyTurnPayload;
  readonly fetchImpl?: typeof fetch;
}): Promise<boolean> {
  const token = (params.token ?? '').trim();
  const childId = (params.childId ?? '').trim();
  if (!token || !childId) {
    return false;
  }

  const rawDuration = params.durationSeconds ?? params.turn.durationSeconds ?? 12;
  const clampedDurationSeconds = Math.max(
    1,
    Math.min(120, Number.isFinite(rawDuration) ? Math.round(rawDuration) : 12),
  );
  const cleanIdempotencyKey =
    (params.turn.idempotencyKey ?? '').trim().slice(0, 120) ||
    `wr-${params.turn.entryId}-${Date.now()}`;

  const fetcher = params.fetchImpl ?? fetch;
  const base = cleanApiBase(params.apiUrl);
  const endpoint = `${base}/children/${encodeURIComponent(childId)}/daily-turn`;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetcher(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        idempotencyKey: cleanIdempotencyKey,
        entryId: params.turn.entryId,
        ...(params.turn.exerciseId ? { exerciseId: params.turn.exerciseId } : {}),
        word: params.turn.word,
        targetText: params.turn.word,
        phonemeGroup: params.turn.phonemeGroup,
        verdict: params.turn.verdict,
        xpEarned: params.turn.xpEarned,
        durationSeconds: clampedDurationSeconds,
        source: 'WORD_RAIN',
      }),
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    return res.ok;
  } catch {
    clearTimeout(timer);
    return false;
  }
}

let activeModelAudioElement: HTMLAudioElement | null = null;

export function stopActiveWordRainModelAudio(): void {
  if (activeModelAudioElement) {
    try {
      activeModelAudioElement.pause();
      activeModelAudioElement.currentTime = 0;
    } catch {
      // Ignore audio element stop race
    }
    activeModelAudioElement = null;
  }
}

/**
 * Plays a Northern model `.wav` file, honoring `playbackRate = 0.8` when `slowMode` is enabled.
 */
export async function playWordRainModelAudio(params: {
  readonly apiUrl: string;
  readonly modelAudioUrl: string;
  readonly slowMode: boolean;
  readonly onMuteVadMs?: (durationMs: number) => void;
}): Promise<number> {
  const playbackRate = getEffectiveModelPlaybackRate(params.slowMode);
  const href = resolveMediaHref(params.apiUrl, params.modelAudioUrl);

  if (typeof window !== 'undefined' && window.__SPEAKUP_TEST_WORD_RAIN__) {
    window.__SPEAKUP_TEST_WORD_RAIN__.lastPlayedAudioRate = playbackRate;
    window.__SPEAKUP_TEST_WORD_RAIN__.lastPlayedAudioUrl = href || params.modelAudioUrl;
  }

  if (!href || typeof Audio === 'undefined') {
    return playbackRate;
  }

  stopActiveWordRainModelAudio();

  try {
    const audio = new Audio(href);
    audio.preload = 'auto';
    audio.defaultPlaybackRate = playbackRate;
    audio.playbackRate = playbackRate;
    const pitchPreserving = audio as HTMLAudioElement & {
      preservesPitch?: boolean;
      webkitPreservesPitch?: boolean;
    };
    pitchPreserving.preservesPitch = true;
    pitchPreserving.webkitPreservesPitch = true;

    activeModelAudioElement = audio;
    params.onMuteVadMs?.(params.slowMode ? 1750 : 1400);

    audio.onended = () => {
      if (activeModelAudioElement === audio) {
        activeModelAudioElement = null;
      }
      params.onMuteVadMs?.(110);
    };
    audio.onerror = () => {
      if (activeModelAudioElement === audio) {
        activeModelAudioElement = null;
      }
    };

    await audio.play();
  } catch {
    // Autoplay policy or missing device should never throw to child UI
  }

  return playbackRate;
}

let sharedChimeAudioContext: AudioContext | null = null;

function getOrCreateSharedChimeAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedChimeAudioContext && sharedChimeAudioContext.state !== 'closed') {
    return sharedChimeAudioContext;
  }
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const AudioCtx = win.AudioContext ?? win.webkitAudioContext;
  if (typeof AudioCtx !== 'function') return null;
  sharedChimeAudioContext = new AudioCtx();
  return sharedChimeAudioContext;
}

/**
 * Synthesizes a soft, warm WebAudio major-pentatonic chime (C5 -> E5 -> G5) on `CORRECT`.
 * Reuses a single shared AudioContext when unmuted and honors `getWordRainMuted()`.
 * Zero harsh buzzers or punitive sound effects exist anywhere in WordRain.
 */
export function playWordRainHarmonicChime(): void {
  if (getWordRainMuted()) return;
  try {
    const ctx = getOrCreateSharedChimeAudioContext();
    if (!ctx) return;
    if (isAudioContextPausedOrInterrupted(ctx)) {
      void ensureAudioContextRunning(ctx);
    }
    const notes = [523.25, 659.25, 783.99];
    const baseNow = ctx.currentTime;

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, baseNow + idx * 0.055);

      gain.gain.setValueAtTime(0.0001, baseNow + idx * 0.055);
      gain.gain.exponentialRampToValueAtTime(0.085, baseNow + idx * 0.055 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, baseNow + idx * 0.055 + 0.28);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(baseNow + idx * 0.055);
      osc.stop(baseNow + idx * 0.055 + 0.3);
    });
  } catch {
    // Ignore WebAudio context limitations in headless environments
  }
}

/**
 * Always-On Voice Activity Detection (VAD) Utterance Streamer for WordRain.
 * Keeps microphone stream open during `Falling`, maintains a `~280 ms` PCM pre-roll ring buffer
 * so initial `/l/`, `/n/`, `/s/`, `/t/` is never clipped, detects speech onset (`Falling -> Listening`)
 * and trailing silence / `1.5s` cap (`Listening -> Scoring`), and encodes `16 kHz` mono 16-bit WAV in RAM.
 */
export class WordRainVadStreamer {
  private readonly callbacks: WordRainVadStreamerCallbacks;
  private stream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private gestureUnlockedCtx: AudioContext | null = null;
  private detachAutoResume: (() => void) | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private scriptProcessor: ScriptProcessorNode | null = null;
  private zeroGain: GainNode | null = null;
  private timeBuffer: Float32Array<ArrayBuffer> | null = null;
  private readonly waveformBars = new Float32Array(WORD_RAIN_WAVEFORM_BARS);

  private preRollRing = new PcmPreRollRingBuffer(48000, WORD_RAIN_PRE_ROLL_MS);
  private utteranceChunks: Float32Array[] = [];
  private noiseFloorDb = -54;
  private onsetCandidateAtMs: number | null = null;
  private speechStartedAtMs: number | null = null;
  private silenceStartedAtMs: number | null = null;
  private mutedUntilMs = 0;

  private listeningEnabled = false;
  private scoringInFlight = false;
  private disposed = false;
  private rafId: number | null = null;
  private lastTickMs = 0;
  private openPromise: Promise<boolean> | null = null;

  constructor(callbacks: WordRainVadStreamerCallbacks) {
    this.callbacks = callbacks;
  }

  unlockInUserGesture(): void {
    if (this.disposed) return;
    if (this.audioCtx && this.audioCtx.state !== 'closed') {
      if (isAudioContextPausedOrInterrupted(this.audioCtx)) {
        void ensureAudioContextRunning(this.audioCtx);
      }
      return;
    }
    if (this.gestureUnlockedCtx && this.gestureUnlockedCtx.state !== 'closed') {
      if (isAudioContextPausedOrInterrupted(this.gestureUnlockedCtx)) {
        void ensureAudioContextRunning(this.gestureUnlockedCtx);
      }
    }
  }

  async ensureOpen(): Promise<boolean> {
    if (this.disposed) return false;
    if (this.stream && this.audioCtx && this.analyser) {
      if (isAudioContextPausedOrInterrupted(this.audioCtx)) {
        await ensureAudioContextRunning(this.audioCtx);
      }
      this.startVadLoop();
      return true;
    }
    if (this.openPromise) {
      return this.openPromise;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.callbacks.onMicUnavailable?.('MIC_UNAVAILABLE');
      return false;
    }

    // Synchronous line 1 inside user tap gesture: start getUserMedia BEFORE new AudioContext()!
    const pendingMicPromise = acquireIosSafeMicStream({
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    });

    if (!this.gestureUnlockedCtx || this.gestureUnlockedCtx.state === 'closed') {
      this.gestureUnlockedCtx = createUnlockedAudioContextInGesture();
    }

    this.openPromise = (async () => {
      try {
        const mediaStream = await pendingMicPromise;
        if (this.disposed) {
          stopMediaStreamTracks(mediaStream);
          return false;
        }

        const preCtx =
          this.gestureUnlockedCtx && this.gestureUnlockedCtx.state !== 'closed'
            ? this.gestureUnlockedCtx
            : null;
        this.gestureUnlockedCtx = null;

        const win = window as unknown as {
          AudioContext?: typeof AudioContext;
          webkitAudioContext?: typeof AudioContext;
        };
        const AudioCtx = win.AudioContext ?? win.webkitAudioContext;
        if (!preCtx && typeof AudioCtx !== 'function') {
          stopMediaStreamTracks(mediaStream);
          throw new Error('AUDIO_CTX_UNAVAILABLE');
        }

        const ctx = preCtx ?? new AudioCtx!();
        if (isAudioContextPausedOrInterrupted(ctx)) {
          await ensureAudioContextRunning(ctx);
        }
        if (this.disposed) {
          stopMediaStreamTracks(mediaStream);
          safeCloseAudioContext(ctx);
          return false;
        }

        const source = ctx.createMediaStreamSource(mediaStream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        analyser.smoothingTimeConstant = 0.22;
        source.connect(analyser);

        const safeRate =
          Number.isFinite(ctx.sampleRate) && ctx.sampleRate >= 8000 ? ctx.sampleRate : 48000;
        this.preRollRing = new PcmPreRollRingBuffer(safeRate, WORD_RAIN_PRE_ROLL_MS);

        if (
          typeof ctx.createScriptProcessor === 'function' &&
          typeof ctx.createGain === 'function' &&
          ctx.destination
        ) {
          const proc = ctx.createScriptProcessor(2048, 1, 1);
          const silentGain = ctx.createGain();
          silentGain.gain.value = 0;

          proc.onaudioprocess = event => {
            if (
              this.disposed ||
              !this.listeningEnabled ||
              this.scoringInFlight ||
              performance.now() < this.mutedUntilMs
            ) {
              return;
            }
            const ch0 = event.inputBuffer.getChannelData(0);
            const copy = new Float32Array(ch0.length);
            for (let i = 0; i < ch0.length; i += 1) {
              const sample = ch0[i] ?? 0;
              copy[i] = Number.isFinite(sample) ? sample : 0;
            }
            if (this.onsetCandidateAtMs !== null || this.speechStartedAtMs !== null) {
              this.utteranceChunks.push(copy);
            } else {
              this.preRollRing.push(copy);
            }
          };

          source.connect(proc);
          proc.connect(silentGain);
          silentGain.connect(ctx.destination);
          this.scriptProcessor = proc;
          this.zeroGain = silentGain;
        }

        this.stream = mediaStream;
        this.audioCtx = ctx;
        this.detachAutoResume?.();
        this.detachAutoResume = attachIosInterruptionAutoResume(ctx);
        this.sourceNode = source;
        this.analyser = analyser;
        this.timeBuffer = new Float32Array(analyser.fftSize);
        this.startVadLoop();
        return true;
      } catch (err) {
        safeCloseAudioContext(this.gestureUnlockedCtx);
        this.gestureUnlockedCtx = null;
        const reason = err instanceof Error ? err.message : 'MIC_UNAVAILABLE';
        this.callbacks.onMicUnavailable?.(reason);
        return false;
      } finally {
        this.openPromise = null;
      }
    })();

    return this.openPromise;
  }

  setListeningEnabled(enabled: boolean): void {
    this.listeningEnabled = enabled;
    if (!enabled) {
      this.resetActiveUtterance();
    }
  }

  setScoringInFlight(inFlight: boolean): void {
    this.scoringInFlight = inFlight;
    if (!inFlight) {
      this.mutedUntilMs = Math.max(this.mutedUntilMs, performance.now() + 75);
    }
  }

  muteForMs(durationMs: number): void {
    const safeMs = Number.isFinite(durationMs) ? Math.max(0, durationMs) : 0;
    this.mutedUntilMs = Math.max(this.mutedUntilMs, performance.now() + safeMs);
    this.resetActiveUtterance();
  }

  private resetActiveUtterance(): void {
    this.onsetCandidateAtMs = null;
    this.speechStartedAtMs = null;
    this.silenceStartedAtMs = null;
    this.utteranceChunks = [];
    this.preRollRing.clear();
  }

  private startVadLoop(): void {
    if (this.rafId !== null || this.disposed || typeof requestAnimationFrame !== 'function') {
      return;
    }
    const tick = (now: number) => {
      if (this.disposed) {
        this.rafId = null;
        return;
      }
      if (now - this.lastTickMs >= 16) {
        this.lastTickMs = now;
        this.processFrame(now);
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private processFrame(now: number): void {
    if (!this.analyser || !this.timeBuffer || !this.audioCtx) {
      return;
    }
    if (isAudioContextPausedOrInterrupted(this.audioCtx)) {
      void ensureAudioContextRunning(this.audioCtx);
    }

    if (!this.listeningEnabled || this.scoringInFlight || now < this.mutedUntilMs) {
      this.waveformBars.fill(0);
      this.callbacks.onAudioLevel({
        rms: 0,
        normalizedEnergy: 0,
        isSpeaking: false,
        micReady: Boolean(this.stream),
        bars: this.waveformBars,
      });
      return;
    }

    this.analyser.getFloatTimeDomainData(this.timeBuffer);
    const len = this.timeBuffer.length;
    let sumSq = 0;
    const samplesPerBar = Math.max(1, Math.floor(len / WORD_RAIN_WAVEFORM_BARS));

    for (let barIdx = 0; barIdx < WORD_RAIN_WAVEFORM_BARS; barIdx += 1) {
      const start = barIdx * samplesPerBar;
      const end = Math.min(len, start + samplesPerBar);
      let peak = 0;
      for (let i = start; i < end; i += 1) {
        const s = this.timeBuffer[i] ?? 0;
        const clean = Number.isFinite(s) ? s : 0;
        sumSq += clean * clean;
        const abs = Math.abs(clean);
        if (abs > peak) peak = abs;
      }
      const prev = this.waveformBars[barIdx] ?? 0;
      this.waveformBars[barIdx] = Math.min(1, prev * 0.32 + peak * 2.6 * 0.68);
    }

    const rms = len > 0 ? Math.sqrt(sumSq / len) : 0;
    const dbLevel =
      rms <= 0.0000316
        ? -90
        : Math.max(-90, Math.min(0, 20 * Math.log10(rms)));
    const normalizedEnergy = Math.max(0, Math.min(1, (dbLevel + 60) / 50));

    const onsetThresholdDb = Math.max(-43, Math.min(-26, this.noiseFloorDb + 10.5));
    const isVoiceFrame = rms > PITCH_RMS_GATE && dbLevel >= onsetThresholdDb;

    if (!isVoiceFrame && this.speechStartedAtMs === null) {
      this.noiseFloorDb = Math.max(
        -68,
        Math.min(-35, this.noiseFloorDb * 0.96 + Math.max(-68, dbLevel) * 0.04),
      );
      if (this.onsetCandidateAtMs !== null && this.utteranceChunks.length > 0) {
        for (const chunk of this.utteranceChunks) {
          this.preRollRing.push(chunk);
        }
        this.utteranceChunks = [];
      }
      this.onsetCandidateAtMs = null;
    } else if (isVoiceFrame) {
      this.silenceStartedAtMs = null;
      if (this.speechStartedAtMs === null) {
        if (this.onsetCandidateAtMs === null) {
          this.onsetCandidateAtMs = now;
          const preRoll = this.preRollRing.drainOrdered();
          if (preRoll.length > 0) {
            this.utteranceChunks = [preRoll, ...this.utteranceChunks];
          }
        }
        if (now - this.onsetCandidateAtMs >= WORD_RAIN_ONSET_HOLD_MS) {
          this.speechStartedAtMs = this.onsetCandidateAtMs;
          this.callbacks.onSpeechOnset();
        }
      }
    } else if (this.speechStartedAtMs !== null && this.silenceStartedAtMs === null) {
      this.silenceStartedAtMs = now;
    }

    if (this.speechStartedAtMs !== null) {
      const activeSpeechMs = Math.max(
        0,
        (this.silenceStartedAtMs ?? now) - this.speechStartedAtMs,
      );
      const trailingSilenceMs =
        this.silenceStartedAtMs !== null ? now - this.silenceStartedAtMs : 0;
      const totalElapsedSpeechMs = now - this.speechStartedAtMs;

      if (
        (trailingSilenceMs >= WORD_RAIN_TRAILING_SILENCE_MS &&
          activeSpeechMs >= WORD_RAIN_MIN_SPEECH_MS) ||
        totalElapsedSpeechMs >= WORD_RAIN_MAX_UTTERANCE_MS
      ) {
        this.flushCapturedWav();
        return;
      }

      if (
        trailingSilenceMs >= WORD_RAIN_TRAILING_SILENCE_MS &&
        activeSpeechMs < WORD_RAIN_MIN_SPEECH_MS
      ) {
        for (const chunk of this.utteranceChunks) {
          this.preRollRing.push(chunk);
        }
        this.utteranceChunks = [];
        this.onsetCandidateAtMs = null;
        this.speechStartedAtMs = null;
        this.silenceStartedAtMs = null;
        this.callbacks.onSpeechCancelled();
      }
    }

    this.callbacks.onAudioLevel({
      rms,
      normalizedEnergy,
      isSpeaking: this.speechStartedAtMs !== null,
      micReady: Boolean(this.stream),
      bars: this.waveformBars,
    });
  }

  private flushCapturedWav(): void {
    const chunks = this.utteranceChunks;
    this.utteranceChunks = [];
    this.onsetCandidateAtMs = null;
    this.speechStartedAtMs = null;
    this.silenceStartedAtMs = null;
    this.preRollRing.clear();

    const sampleRate =
      this.audioCtx && Number.isFinite(this.audioCtx.sampleRate) && this.audioCtx.sampleRate >= 8000
        ? this.audioCtx.sampleRate
        : 48000;

    if (chunks.length === 0) {
      this.callbacks.onSpeechCancelled();
      return;
    }

    const wavBlob = encodeFloat32ChunksToWavBlob(chunks, sampleRate);
    if (wavBlob.size <= 128) {
      this.callbacks.onSpeechCancelled();
      return;
    }

    this.scoringInFlight = true;
    this.callbacks.onUtteranceWavReady(wavBlob);
  }

  dispose(): void {
    this.disposed = true;
    this.listeningEnabled = false;
    if (this.rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.scriptProcessor) {
      this.scriptProcessor.onaudioprocess = null;
      try {
        this.scriptProcessor.disconnect();
      } catch {
        // Ignore disconnect error
      }
      this.scriptProcessor = null;
    }
    if (this.zeroGain) {
      try {
        this.zeroGain.disconnect();
      } catch {
        // Ignore disconnect error
      }
      this.zeroGain = null;
    }
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {
        // Ignore disconnect error
      }
      this.sourceNode = null;
    }
    this.analyser = null;
    this.timeBuffer = null;
    this.detachAutoResume?.();
    this.detachAutoResume = null;
    if (this.gestureUnlockedCtx) {
      safeCloseAudioContext(this.gestureUnlockedCtx);
      this.gestureUnlockedCtx = null;
    }
    if (this.stream) {
      stopMediaStreamTracks(this.stream);
      this.stream = null;
    }
    if (this.audioCtx) {
      safeCloseAudioContext(this.audioCtx);
      this.audioCtx = null;
    }
  }
}
