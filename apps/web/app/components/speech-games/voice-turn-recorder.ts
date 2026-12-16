'use client';

import {
  GameVoiceTurnResponse,
  type ContentUnitType,
  type GameVoiceTurnResponseType,
} from '@speakup/contracts';
import {
  acquireIosSafeMicStream,
  attachIosInterruptionAutoResume,
  createIosSafeMediaRecorder,
  createUnlockedAudioContextInGesture,
  encodeAsciiJsonHeaderArray,
  ensureAudioContextRunning,
  isAudioContextPausedOrInterrupted,
  pickIosSafeRecorderMimeType,
  resolveRecordedBlobMimeType,
  safeCloseAudioContext,
  startMediaRecorderWithTimeslice,
  stopMediaStreamTracks,
  tryDecodeMediaBlobTo16kWav,
} from '../../_ui/ios-safe-audio';
import {
  computeLiveSpokenMatch,
  type LiveSpeechMatchAction,
} from './live-speech-matcher';

export const ANTI_ECHO_MUTE_MS = 90;
export const SILENCE_END_SHORT_MS = 320;
export const SILENCE_END_LONG_MS = 480;
export const FAST_GAME_SILENCE_SHORT_MS = 185;
export const FAST_GAME_SILENCE_LONG_MS = 270;
export const MAX_UTTERANCE_RECORD_MS = 7500;
export const MIN_AUTO_SPEECH_MS = 150;
export const PITCH_MIN_HZ = 85;
export const PITCH_MAX_HZ = 520;
export const PITCH_RMS_GATE = 0.012;
export const MPM_CLARITY_THRESHOLD = 0.54;
export const MPM_PEAK_THRESHOLD_RATIO = 0.88;
export const MPM_DECIMATION_MIN_SAMPLE_RATE = 40000;
export const PRE_ROLL_MS = 350;

const MAX_MPM_WINDOW = 1536;
const MAX_MPM_KEY_MAXIMA = 256;
const SCRATCH_MPM_CENTERED = new Float32Array(MAX_MPM_WINDOW);
const SCRATCH_MPM_PREFIX_SQ = new Float64Array(MAX_MPM_WINDOW + 1);
const SCRATCH_MPM_NSDF = new Float32Array(MAX_MPM_WINDOW);
const SCRATCH_MPM_KEY_LAG = new Int32Array(MAX_MPM_KEY_MAXIMA);
const SCRATCH_MPM_KEY_VAL = new Float32Array(MAX_MPM_KEY_MAXIMA);

export function countMpmNsdfMultiplyAdds(
  bufferLength: number,
  sampleRate: number,
  allowDecimation = true,
): number {
  if (bufferLength < 256 || !Number.isFinite(sampleRate) || sampleRate < 8000) return 0;
  const decimate2x = allowDecimation && sampleRate >= MPM_DECIMATION_MIN_SAMPLE_RATE && bufferLength >= 512;
  const effRate = decimate2x ? sampleRate * 0.5 : sampleRate;
  const win = decimate2x
    ? Math.min(MAX_MPM_WINDOW >> 1, Math.floor((bufferLength - 1) / 2))
    : Math.min(MAX_MPM_WINDOW, bufferLength);
  const margin = decimate2x ? 16 : 32;
  const minLag = Math.max(8, Math.floor(effRate / PITCH_MAX_HZ));
  const maxLag = Math.min(win - margin, Math.ceil(effRate / PITCH_MIN_HZ));
  if (maxLag <= minLag) return 0;
  const maxEvalLag = Math.min(win - 1, maxLag + 1);
  return maxEvalLag * win - ((maxEvalLag * (maxEvalLag + 1)) / 2);
}

export type VoiceRecorderPhase =
  | 'IDLE'
  | 'MUTED_ECHO_GUARD'
  | 'LISTENING_READY'
  | 'CAPTURING_VOICE'
  | 'ANALYZING_AI'
  | 'PAUSED'
  | 'MIC_ERROR';

export interface VoiceTelemetryFrame {
  rms: number;
  dbLevel: number;
  normalizedEnergy: number;
  pitchHz: number | null;
  jawOpenness: number;
  lipSpread: number;
  phase: VoiceRecorderPhase;
  isSpeaking: boolean;
  speechDurationMs: number;
}

export interface ArmTurnOptions {
  exerciseId: string;
  targetText: string;
  contentUnit: ContentUnitType;
  foilText?: string | null;
  game?: 'G1' | 'G2' | 'G3';
  muteLeadInMs?: number;
}

export interface VoiceInterimSnapshot {
  readonly text: string;
  readonly spokenWordCount: number;
  readonly totalWordCount: number;
  readonly action: LiveSpeechMatchAction;
}

export interface VoiceTurnRecorderCallbacks {
  onTelemetry: (frame: VoiceTelemetryFrame) => void;
  onAnalyzingChange?: (analyzing: boolean) => void;
  onRecordedAudioUrl?: (blobUrl: string) => void;
  onInterimTranscript?: (snapshot: VoiceInterimSnapshot) => void;
  onTurnResult: (result: GameVoiceTurnResponseType, target: ArmTurnOptions) => void;
  onMicUnavailable: (reason: string) => void;
  onTurnNetworkError?: (message: string) => void;
}

declare global {
  interface Window {
    __SPEAKUP_TEST_VOICE_AI_STREAM__?: {
      rms?: number;
      pitchHz?: number | null;
      jawOpenness?: number;
      lipSpread?: number;
      mockResponse?: GameVoiceTurnResponseType;
    };
  }
}

export interface MpmPitchEstimate {
  rms: number;
  pitchHz: number | null;
  clarity: number;
}

/**
 * Computes utterance trailing silence threshold (620ms for short words, 850ms for phrases/sentences).
 */
export function computeSilenceHoldMs(
  contentUnit: ContentUnitType,
  targetText: string,
  fastGame = false,
): number {
  const syllableCount = targetText.trim().split(/\s+/).filter(Boolean).length;
  if (contentUnit === 'PHRASE' || contentUnit === 'SENTENCE' || syllableCount >= 3) {
    return fastGame ? FAST_GAME_SILENCE_LONG_MS : SILENCE_END_LONG_MS;
  }
  return fastGame ? FAST_GAME_SILENCE_SHORT_MS : SILENCE_END_SHORT_MS;
}

/**
 * 3-frame median smoother to suppress single-frame pitch glitches without lagging rising tones.
 */
export function smoothPitchMedian3(window: readonly number[]): number | null {
  const finite = window.filter(v => Number.isFinite(v));
  if (finite.length === 0) return null;
  if (finite.length === 1) return Math.round(finite[0]! * 10) / 10;
  if (finite.length === 2) {
    return Math.round(((finite[0]! + finite[1]!) / 2) * 10) / 10;
  }
  const tail = finite.slice(-3).sort((a, b) => a - b);
  return Math.round(tail[1]! * 10) / 10;
}

/**
 * McLeod Pitch Method (MPM / NSDF, McLeod & Wyvill 2005) over 85..520 Hz.
 * Eliminates F1/harmonic octave-halving on children's high sắc/ngã tones via:
 *   n'(tau) = 2 * sum(x_j * x_{j+tau}) / sum(x_j^2 + x_{j+tau}^2),
 *   positive key maxima between zero crossings,
 *   first key maximum >= 0.88 * maxPeak with clarity >= 0.54,
 *   and 3-point parabolic interpolation.
 */
export function estimatePitchMpmFromTimeDomain(
  buffer: Float32Array,
  sampleRate: number,
  options?: {
    clarityThreshold?: number;
    peakThresholdRatio?: number;
    disableDecimation?: boolean;
  }
): MpmPitchEstimate {
  const len = buffer.length;
  if (len < 256 || !Number.isFinite(sampleRate) || sampleRate < 8000) {
    return { rms: 0, pitchHz: null, clarity: 0 };
  }

  let mean = 0;
  for (let i = 0; i < len; i++) {
    const raw = buffer[i] ?? 0;
    mean += Number.isFinite(raw) ? raw : 0;
  }
  mean /= len;

  let sumSq = 0;
  for (let i = 0; i < len; i++) {
    const raw = buffer[i] ?? 0;
    const safeSample = Number.isFinite(raw) ? raw : 0;
    const centeredSample = safeSample - mean;
    sumSq += centeredSample * centeredSample;
  }
  const rms = Math.sqrt(sumSq / len);
  if (!Number.isFinite(rms) || rms <= PITCH_RMS_GATE) {
    return { rms: Number.isFinite(rms) ? rms : 0, pitchHz: null, clarity: 0 };
  }

  const decimate2x =
    !options?.disableDecimation &&
    sampleRate >= MPM_DECIMATION_MIN_SAMPLE_RATE &&
    len >= 512;
  const effectiveSampleRate = decimate2x ? sampleRate * 0.5 : sampleRate;
  const windowSize = decimate2x
    ? Math.min(MAX_MPM_WINDOW >> 1, Math.floor((len - 1) / 2))
    : Math.min(MAX_MPM_WINDOW, len);
  const lagMargin = decimate2x ? 16 : 32;
  const minLag = Math.max(8, Math.floor(effectiveSampleRate / PITCH_MAX_HZ));
  const maxLag = Math.min(windowSize - lagMargin, Math.ceil(effectiveSampleRate / PITCH_MIN_HZ));
  if (maxLag <= minLag) {
    return { rms, pitchHz: null, clarity: 0 };
  }

  const centered = SCRATCH_MPM_CENTERED;
  const prefixSq = SCRATCH_MPM_PREFIX_SQ;
  prefixSq[0] = 0;

  if (decimate2x) {
    // Zero-allocation [0.25, 0.5, 0.25] zero-phase binomial anti-aliasing + 2:1 decimation (~4.0x fewer NSDF MACs)
    const baseOffset = len - windowSize * 2;
    for (let j = 0; j < windowSize; j++) {
      const idx = baseOffset + j * 2;
      const rawPrev = buffer[idx > 0 ? idx - 1 : 0] ?? 0;
      const rawMid = buffer[idx] ?? 0;
      const rawNext = buffer[idx + 1 < len ? idx + 1 : len - 1] ?? 0;
      const sPrev = (Number.isFinite(rawPrev) ? rawPrev : 0) - mean;
      const sMid = (Number.isFinite(rawMid) ? rawMid : 0) - mean;
      const sNext = (Number.isFinite(rawNext) ? rawNext : 0) - mean;
      const val = 0.25 * sPrev + 0.5 * sMid + 0.25 * sNext;
      centered[j] = val;
      prefixSq[j + 1] = prefixSq[j]! + val * val;
    }
  } else {
    const startOffset = len - windowSize;
    for (let j = 0; j < windowSize; j++) {
      const raw = buffer[startOffset + j] ?? 0;
      const safeSample = Number.isFinite(raw) ? raw : 0;
      const val = safeSample - mean;
      centered[j] = val;
      prefixSq[j + 1] = prefixSq[j]! + val * val;
    }
  }

  const maxEvalLag = Math.min(windowSize - 1, maxLag + 1);
  const nsdf = SCRATCH_MPM_NSDF;
  nsdf[0] = 1;

  for (let tau = 1; tau <= maxEvalLag; tau++) {
    const limit = windowSize - tau;
    let acf = 0;
    for (let j = 0; j < limit; j++) {
      acf += centered[j]! * centered[j + tau]!;
    }
    const mTau = prefixSq[limit]! + (prefixSq[windowSize]! - prefixSq[tau]!);
    nsdf[tau] = mTau > 1e-12 ? (2 * acf) / mTau : 0;
  }

  // Skip initial tau=0 positive lobe until first zero/negative crossing
  let tau = 1;
  while (tau <= maxLag && nsdf[tau]! > 0) {
    tau += 1;
  }

  let keyCount = 0;
  let lobePeakLag = -1;
  let lobePeakVal = 0;

  for (; tau <= maxLag; tau++) {
    const v = nsdf[tau]!;
    if (v > 0) {
      if (v > lobePeakVal) {
        lobePeakVal = v;
        lobePeakLag = tau;
      }
    } else if (lobePeakLag > 0) {
      if (keyCount < MAX_MPM_KEY_MAXIMA) {
        SCRATCH_MPM_KEY_LAG[keyCount] = lobePeakLag;
        SCRATCH_MPM_KEY_VAL[keyCount] = lobePeakVal;
        keyCount += 1;
      }
      lobePeakLag = -1;
      lobePeakVal = 0;
    }
  }

  if (
    lobePeakLag > 0 &&
    keyCount < MAX_MPM_KEY_MAXIMA &&
    nsdf[lobePeakLag]! >= (nsdf[lobePeakLag - 1] ?? 0) &&
    nsdf[lobePeakLag]! >= (nsdf[Math.min(maxEvalLag, lobePeakLag + 1)] ?? 0)
  ) {
    SCRATCH_MPM_KEY_LAG[keyCount] = lobePeakLag;
    SCRATCH_MPM_KEY_VAL[keyCount] = lobePeakVal;
    keyCount += 1;
  }

  let maxPeak = 0;
  let firstInBandIdx = -1;
  for (let k = 0; k < keyCount; k++) {
    const lag = SCRATCH_MPM_KEY_LAG[k]!;
    if (lag >= minLag && lag <= maxLag) {
      if (firstInBandIdx < 0) firstInBandIdx = k;
      const val = SCRATCH_MPM_KEY_VAL[k]!;
      if (val > maxPeak) maxPeak = val;
    }
  }

  if (firstInBandIdx < 0) {
    return { rms, pitchHz: null, clarity: 0 };
  }

  const clarityThreshold =
    options?.clarityThreshold !== undefined && Number.isFinite(options.clarityThreshold)
      ? options.clarityThreshold
      : MPM_CLARITY_THRESHOLD;
  const peakThresholdRatio =
    options?.peakThresholdRatio !== undefined && Number.isFinite(options.peakThresholdRatio)
      ? options.peakThresholdRatio
      : MPM_PEAK_THRESHOLD_RATIO;
  if (maxPeak < clarityThreshold) {
    return { rms, pitchHz: null, clarity: Math.max(0, Math.round(maxPeak * 1000) / 1000) };
  }

  const cutoff = peakThresholdRatio * maxPeak;
  let chosenIdx = firstInBandIdx;
  for (let k = firstInBandIdx; k < keyCount; k++) {
    const lag = SCRATCH_MPM_KEY_LAG[k]!;
    if (lag >= minLag && lag <= maxLag && SCRATCH_MPM_KEY_VAL[k]! >= cutoff) {
      chosenIdx = k;
      break;
    }
  }
  const bestLag = SCRATCH_MPM_KEY_LAG[chosenIdx]!;
  const chosenVal = SCRATCH_MPM_KEY_VAL[chosenIdx]!;

  // 3-point parabolic interpolation around bestLag
  const yPrev = nsdf[bestLag - 1] ?? chosenVal;
  const yMid = chosenVal;
  const yNext = nsdf[Math.min(maxEvalLag, bestLag + 1)] ?? chosenVal;
  const denom = 2 * (2 * yMid - yPrev - yNext);
  const delta =
    Math.abs(denom) > 1e-6 ? Math.max(-0.5, Math.min(0.5, (yNext - yPrev) / denom)) : 0;
  const refinedClarity = Math.max(0, Math.min(1, yMid + 0.25 * (yNext - yPrev) * delta));

  if (refinedClarity < clarityThreshold) {
    return { rms, pitchHz: null, clarity: Math.round(refinedClarity * 1000) / 1000 };
  }

  const refinedLag = bestLag + delta;
  const rawHz = effectiveSampleRate / refinedLag;
  const roundedHz = Math.round(rawHz * 10) / 10;
  if (!Number.isFinite(roundedHz) || roundedHz < PITCH_MIN_HZ || roundedHz > PITCH_MAX_HZ) {
    return { rms, pitchHz: null, clarity: Math.round(refinedClarity * 1000) / 1000 };
  }

  return {
    rms,
    pitchHz: roundedHz,
    clarity: Math.round(refinedClarity * 1000) / 1000,
  };
}

/**
 * Delegates to McLeod Pitch Method (NSDF 85..520 Hz) while preserving `{ rms, pitchHz }` signature.
 */
export function estimatePitchHzFromTimeDomain(
  buffer: Float32Array,
  sampleRate: number
): { rms: number; pitchHz: number | null } {
  const est = estimatePitchMpmFromTimeDomain(buffer, sampleRate);
  return { rms: est.rms, pitchHz: est.pitchHz };
}

/**
 * Computes lightweight 3-band spectral viseme ratios in [0, 1] directly from AnalyserNode bytes:
 *   - jawOpenness: 250–850 Hz F1 vowel openness energy
 *   - lipSpread: 1200–2600 Hz F2 front/spread energy
 */
export function computeSpectralVisemeRatios(
  freqBytes: Uint8Array,
  sampleRate: number,
  fftSize: number,
  rms: number
): { jawOpenness: number; lipSpread: number } {
  if (
    !Number.isFinite(rms) ||
    rms <= PITCH_RMS_GATE ||
    freqBytes.length === 0 ||
    !Number.isFinite(sampleRate) ||
    sampleRate <= 0 ||
    !Number.isFinite(fftSize) ||
    fftSize < 64
  ) {
    return { jawOpenness: 0, lipSpread: 0 };
  }

  const binHz = sampleRate / fftSize;
  const maxBin = freqBytes.length - 1;
  const meanBand = (lowHz: number, highHz: number): number => {
    const startBin = Math.max(0, Math.min(maxBin, Math.floor(lowHz / binHz)));
    const endBin = Math.max(startBin, Math.min(maxBin, Math.ceil(highHz / binHz)));
    let sum = 0;
    let count = 0;
    for (let k = startBin; k <= endBin; k++) {
      sum += (freqBytes[k] ?? 0) / 255;
      count += 1;
    }
    return count > 0 ? sum / count : 0;
  };

  const f0Mean = meanBand(85, 250);
  const f1Mean = meanBand(250, 850);
  const f2Mean = meanBand(1200, 2600);
  const totalEnergy = f0Mean + f1Mean + f2Mean;
  if (totalEnergy <= 1e-4) {
    return { jawOpenness: 0, lipSpread: 0 };
  }

  const energyGate = Math.max(0, Math.min(1, (rms - PITCH_RMS_GATE) / 0.045));
  const denom = Math.max(0.12, f0Mean * 0.25 + f1Mean + f2Mean);
  const f1Share = f1Mean / denom;
  const f2Share = f2Mean / denom;

  const jawOpenness =
    Math.round(Math.max(0, Math.min(1, (f1Mean * 0.55 + f1Share * 0.65) * energyGate)) * 1000) /
    1000;
  const lipSpread =
    Math.round(Math.max(0, Math.min(1, (f2Mean * 0.55 + f2Share * 0.65) * energyGate)) * 1000) /
    1000;

  return { jawOpenness, lipSpread };
}

/**
 * Sliding circular Float32Array PCM pre-roll buffer (350ms default) so initial Vietnamese
 * consonants/plosives are captured cleanly without long MediaRecorder idle pre-rolls or reset gaps.
 */
export class PcmPreRollRingBuffer {
  private readonly buffer: Float32Array;
  private readonly capacity: number;
  private writeIndex = 0;
  private filled = 0;

  constructor(sampleRate: number, preRollMs: number = PRE_ROLL_MS) {
    const safeRate = Number.isFinite(sampleRate) && sampleRate >= 8000 ? sampleRate : 48000;
    this.capacity = Math.max(1, Math.ceil((safeRate * Math.max(20, preRollMs)) / 1000));
    this.buffer = new Float32Array(this.capacity);
  }

  get capacitySamples(): number {
    return this.capacity;
  }

  get filledSamples(): number {
    return this.filled;
  }

  push(samples: Float32Array): void {
    const n = samples.length;
    if (n === 0) return;
    let clean = samples;
    for (let i = 0; i < n; i++) {
      if (!Number.isFinite(samples[i]!)) {
        const copy = new Float32Array(n);
        for (let k = 0; k < n; k++) {
          const v = samples[k] ?? 0;
          copy[k] = Number.isFinite(v) ? v : 0;
        }
        clean = copy;
        break;
      }
    }
    if (n >= this.capacity) {
      const tail = clean.subarray(n - this.capacity);
      this.buffer.set(tail, 0);
      this.writeIndex = 0;
      this.filled = this.capacity;
      return;
    }

    const firstPart = Math.min(n, this.capacity - this.writeIndex);
    this.buffer.set(clean.subarray(0, firstPart), this.writeIndex);
    if (firstPart < n) {
      this.buffer.set(clean.subarray(firstPart), 0);
    }
    this.writeIndex = (this.writeIndex + n) % this.capacity;
    this.filled = Math.min(this.capacity, this.filled + n);
  }

  drainOrdered(): Float32Array {
    if (this.filled === 0) {
      return new Float32Array(0);
    }
    const out = new Float32Array(this.filled);
    if (this.filled < this.capacity) {
      out.set(this.buffer.subarray(0, this.filled), 0);
    } else {
      const firstLen = this.capacity - this.writeIndex;
      out.set(this.buffer.subarray(this.writeIndex, this.capacity), 0);
      if (this.writeIndex > 0) {
        out.set(this.buffer.subarray(0, this.writeIndex), firstLen);
      }
    }
    this.writeIndex = 0;
    this.filled = 0;
    return out;
  }

  clear(): void {
    this.writeIndex = 0;
    this.filled = 0;
  }
}

const FIR_WINDOWED_SINC_TAPS = 17;
const FIR_WINDOWED_SINC_HALF_WIDTH = (FIR_WINDOWED_SINC_TAPS - 1) >> 1; // 8
const FIR_ANTI_ALIAS_CUTOFF_HZ = 7600;
const FIR_POLYPHASE_STEPS = 64;
const LOSSLESS_TAP_MAX_SECONDS = 16;
const LOSSLESS_TAP_MIN_ACTIVE_16K_SAMPLES = 1600; // 100 ms @ 16 kHz
const LOSSLESS_TAP_SILENCE_PEAK_FLOOR = 1e-4;

function buildHannWindowedSincKernel(fcNorm: number, fractionalDelay: number): Float64Array {
  const kernel = new Float64Array(FIR_WINDOWED_SINC_TAPS);
  const windowRadius = FIR_WINDOWED_SINC_HALF_WIDTH + 1;
  let weightSum = 0;
  for (let t = 0; t < FIR_WINDOWED_SINC_TAPS; t++) {
    const d = t - FIR_WINDOWED_SINC_HALF_WIDTH - fractionalDelay;
    const windowPos = Math.abs(d) / windowRadius;
    const hann = windowPos >= 1 ? 0 : 0.5 * (1 + Math.cos(Math.PI * windowPos));
    const x = 2 * Math.PI * fcNorm * d;
    const sinc = Math.abs(x) < 1e-9 ? 1 : Math.sin(x) / x;
    const w = sinc * hann;
    kernel[t] = w;
    weightSum += w;
  }
  if (Math.abs(weightSum) > 1e-12) {
    for (let t = 0; t < FIR_WINDOWED_SINC_TAPS; t++) {
      kernel[t] = (kernel[t] ?? 0) / weightSum;
    }
  }
  return kernel;
}

export interface LosslessWavTapStopOptions {
  readonly allowQuietOrShort?: boolean;
}

export interface LosslessWavTapOptions {
  readonly unlockedAudioContext?: AudioContext | null;
  readonly enableAnalyserFallback?: boolean;
}

export interface WebAudioLosslessWavTap {
  stopAndEncodeWav: (options?: LosslessWavTapStopOptions) => Blob | null;
  dispose: () => void;
}

/**
 * Attaches a zero-dependency WebAudio lossless PCM tap to an active `MediaStream`
 * (`source -> ScriptProcessorNode(2048, 1, 1) -> 0-gain silent sink`), bounded to 16s RAM.
 * On `stopAndEncodeWav()`, returns a 16 kHz 16-bit mono RIFF WAV `Blob` (anti-aliased via
 * 17-tap Hann-windowed sinc FIR at `fc = 7,600 Hz`) when >= 100 ms (>= 1,600 samples @ 16 kHz)
 * of non-silent audio (`peak > 1e-4`) was captured; otherwise returns `null` for seamless
 * `MediaRecorder` fallback (unless `allowQuietOrShort: true` is passed for WebKit runtimes
 * without `MediaRecorder`).
 */
export function attachWebAudioLosslessWavTap(
  stream: MediaStream,
  options?: LosslessWavTapOptions,
): WebAudioLosslessWavTap | null {
  if (!stream || typeof window === 'undefined') {
    return null;
  }
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const preUnlocked =
    options?.unlockedAudioContext && options.unlockedAudioContext.state !== 'closed'
      ? options.unlockedAudioContext
      : null;
  const AudioCtx = win.AudioContext ?? win.webkitAudioContext;
  if (!preUnlocked && typeof AudioCtx !== 'function') {
    return null;
  }

  let ctx: AudioContext | null = null;
  let detachAutoResume: (() => void) | null = null;
  try {
    ctx = preUnlocked ?? new AudioCtx!();
    if (
      typeof ctx.createMediaStreamSource !== 'function' ||
      typeof ctx.createScriptProcessor !== 'function' ||
      typeof ctx.createGain !== 'function' ||
      !ctx.destination
    ) {
      void Promise.resolve(ctx.close?.()).catch(() => {});
      return null;
    }
    if (isAudioContextPausedOrInterrupted(ctx) && typeof ctx.resume === 'function') {
      void Promise.resolve(ctx.resume()).catch(() => {});
    }
    detachAutoResume = attachIosInterruptionAutoResume(ctx);

    const sampleRate =
      Number.isFinite(ctx.sampleRate) && ctx.sampleRate >= 8000 ? ctx.sampleRate : 48000;
    const maxSamples = Math.ceil(sampleRate * LOSSLESS_TAP_MAX_SECONDS);
    const sourceNode = ctx.createMediaStreamSource(stream);
    const scriptProcessor = ctx.createScriptProcessor(2048, 1, 1);
    const zeroGain = ctx.createGain();
    zeroGain.gain.value = 0;

    let analyserFallback: AnalyserNode | null = null;
    if (options?.enableAnalyserFallback && typeof ctx.createAnalyser === 'function') {
      try {
        analyserFallback = ctx.createAnalyser();
        analyserFallback.fftSize = 2048;
        sourceNode.connect(analyserFallback);
      } catch {
        analyserFallback = null;
      }
    }

    const chunks: Float32Array[] = [];
    let capturedSamples = 0;
    let activeNativeSamples = 0;
    let globalPeak = 0;
    let closed = false;

    scriptProcessor.onaudioprocess = event => {
      if (closed || capturedSamples >= maxSamples) {
        return;
      }
      const ch0 = event.inputBuffer.getChannelData(0);
      const remaining = maxSamples - capturedSamples;
      const copyLen = Math.min(ch0.length, remaining);
      if (copyLen <= 0) {
        return;
      }
      const copy = new Float32Array(copyLen);
      const subBlockSize = 128;
      for (let base = 0; base < copyLen; base += subBlockSize) {
        const end = Math.min(copyLen, base + subBlockSize);
        let subPeak = 0;
        for (let i = base; i < end; i++) {
          const raw = ch0[i] ?? 0;
          const clean = Number.isFinite(raw) ? raw : 0;
          copy[i] = clean;
          const abs = Math.abs(clean);
          if (abs > subPeak) {
            subPeak = abs;
          }
        }
        if (subPeak > globalPeak) {
          globalPeak = subPeak;
        }
        if (subPeak > LOSSLESS_TAP_SILENCE_PEAK_FLOOR) {
          activeNativeSamples += end - base;
        }
      }
      chunks.push(copy);
      capturedSamples += copyLen;
    };

    sourceNode.connect(scriptProcessor);
    scriptProcessor.connect(zeroGain);
    zeroGain.connect(ctx.destination);

    const teardownGraph = () => {
      if (closed) {
        return;
      }
      closed = true;
      detachAutoResume?.();
      detachAutoResume = null;
      scriptProcessor.onaudioprocess = null;
      if (analyserFallback) {
        try {
          analyserFallback.disconnect();
        } catch {
          // Ignore already-disconnected fallback analyser.
        }
        analyserFallback = null;
      }
      try {
        sourceNode.disconnect();
      } catch {
        // Ignore already-disconnected source node.
      }
      try {
        scriptProcessor.disconnect();
      } catch {
        // Ignore already-disconnected processor node.
      }
      try {
        zeroGain.disconnect();
      } catch {
        // Ignore already-disconnected gain node.
      }
      if (ctx && ctx.state !== 'closed' && typeof ctx.close === 'function') {
        try {
          void Promise.resolve(ctx.close()).catch(() => {});
        } catch {
          // Ignore AudioContext close races.
        }
      }
    };

    return {
      stopAndEncodeWav: (stopOpts?: LosslessWavTapStopOptions) => {
        if (closed) {
          return null;
        }
        if (stopOpts?.allowQuietOrShort && chunks.length === 0 && analyserFallback) {
          try {
            const snap = new Float32Array(analyserFallback.fftSize);
            if (typeof analyserFallback.getFloatTimeDomainData === 'function') {
              analyserFallback.getFloatTimeDomainData(snap);
              chunks.push(snap);
            }
          } catch {
            // Ignore analyser read errors.
          }
        }
        const capturedChunks = chunks.splice(0, chunks.length);
        const active16kSamples = Math.floor((activeNativeSamples * 16000) / sampleRate);
        const peak = globalPeak;
        teardownGraph();
        if (capturedChunks.length === 0) {
          return null;
        }
        if (
          !stopOpts?.allowQuietOrShort &&
          (peak <= LOSSLESS_TAP_SILENCE_PEAK_FLOOR ||
            active16kSamples < LOSSLESS_TAP_MIN_ACTIVE_16K_SAMPLES)
        ) {
          return null;
        }
        return encodeFloat32ChunksToWavBlob(capturedChunks, sampleRate);
      },
      dispose: () => {
        chunks.length = 0;
        teardownGraph();
      },
    };
  } catch {
    detachAutoResume?.();
    if (ctx && typeof ctx.close === 'function') {
      try {
        void Promise.resolve(ctx.close()).catch(() => {});
      } catch {
        // Ignore AudioContext cleanup failure on fallback.
      }
    }
    return null;
  }
}

export function encodeFloat32ChunksToWavBlob(chunks: Float32Array[], sampleRate: number): Blob {
  const totalSamples = chunks.reduce((acc, chunk) => acc + chunk.length, 0);
  const targetRate = 16000;
  const safeRate = Number.isFinite(sampleRate) && sampleRate >= 8000 ? sampleRate : targetRate;
  const ratio = safeRate / targetRate;
  const outSamples =
    totalSamples === 0 ? 1 : Math.max(1, Math.floor(totalSamples / Math.max(0.25, ratio)));
  const buffer = new ArrayBuffer(44 + outSamples * 2);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + outSamples * 2, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, targetRate, true);
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, outSamples * 2, true);

  if (totalSamples === 0) {
    return new Blob([buffer], { type: 'audio/wav' });
  }

  const flat = new Float32Array(totalSamples);
  let cursor = 0;
  for (const chunk of chunks) {
    for (let k = 0; k < chunk.length; k++) {
      const raw = chunk[k] ?? 0;
      flat[cursor + k] = Number.isFinite(raw) ? raw : 0;
    }
    cursor += chunk.length;
  }

  const useFirSinc = ratio > 1.01;
  const cutoffHz = Math.min(FIR_ANTI_ALIAS_CUTOFF_HZ, 0.475 * targetRate, 0.475 * safeRate);
  const fcNorm = cutoffHz / safeRate;
  const roundedRatio = Math.round(ratio);
  const isIntegerRatio = useFirSinc && Math.abs(ratio - roundedRatio) < 1e-6;
  const integerKernel = isIntegerRatio ? buildHannWindowedSincKernel(fcNorm, 0) : null;
  let polyphaseTable: Float64Array[] | null = null;
  if (useFirSinc && !isIntegerRatio) {
    polyphaseTable = new Array<Float64Array>(FIR_POLYPHASE_STEPS + 1);
    for (let p = 0; p <= FIR_POLYPHASE_STEPS; p++) {
      const frac = p / FIR_POLYPHASE_STEPS - 0.5;
      polyphaseTable[p] = buildHannWindowedSincKernel(fcNorm, frac);
    }
  }

  const lastIdx = totalSamples - 1;
  for (let i = 0; i < outSamples; i++) {
    let sample = 0;
    if (useFirSinc) {
      if (integerKernel) {
        const center = i * roundedRatio;
        let acc = 0;
        for (let t = 0; t < FIR_WINDOWED_SINC_TAPS; t++) {
          let srcIdx = center + t - FIR_WINDOWED_SINC_HALF_WIDTH;
          if (srcIdx < 0) srcIdx = 0;
          else if (srcIdx > lastIdx) srcIdx = lastIdx;
          acc += (flat[srcIdx] ?? 0) * (integerKernel[t] ?? 0);
        }
        sample = acc;
      } else if (polyphaseTable) {
        const exactCenter = i * ratio;
        const baseCenter = Math.round(exactCenter);
        const frac = exactCenter - baseCenter; // [-0.5, 0.5]
        const phaseIdx = Math.max(
          0,
          Math.min(FIR_POLYPHASE_STEPS, Math.round((frac + 0.5) * FIR_POLYPHASE_STEPS)),
        );
        const kernel = polyphaseTable[phaseIdx]!;
        let acc = 0;
        for (let t = 0; t < FIR_WINDOWED_SINC_TAPS; t++) {
          let srcIdx = baseCenter + t - FIR_WINDOWED_SINC_HALF_WIDTH;
          if (srcIdx < 0) srcIdx = 0;
          else if (srcIdx > lastIdx) srcIdx = lastIdx;
          acc += (flat[srcIdx] ?? 0) * (kernel[t] ?? 0);
        }
        sample = acc;
      }
    } else {
      const srcIdx = Math.min(lastIdx, Math.floor(i * ratio));
      sample = flat[srcIdx] ?? 0;
    }
    const safeSample = Number.isFinite(sample) ? sample : 0;
    const clamped = Math.max(-1, Math.min(1, safeSample));
    view.setInt16(
      44 + i * 2,
      clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff),
      true
    );
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

export class VoiceTurnRecorder {
  private apiUrl: string;
  private token: string;
  private childId: string;
  private callbacks: VoiceTurnRecorderCallbacks;

  private stream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private gestureUnlockedCtx: AudioContext | null = null;
  private detachAutoResume: (() => void) | null = null;
  private analyser: AnalyserNode | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private timeBuffer: Float32Array<ArrayBuffer> | null = null;
  private freqBuffer: Uint8Array<ArrayBuffer> | null = null;

  private preRollRing: PcmPreRollRingBuffer = new PcmPreRollRingBuffer(48000, PRE_ROLL_MS);
  private utterancePcmChunks: Float32Array[] = [];
  private utteranceStartedAtMs = 0;
  private lastPcmAudioTimeSec: number | null = null;
  private scriptProcessor: ScriptProcessorNode | null = null;
  private zeroGain: GainNode | null = null;
  private hasAudioThreadCapture = false;
  private flushTimerId: ReturnType<typeof setTimeout> | null = null;

  private mediaRecorder: MediaRecorder | null = null;
  private recordedChunks: Blob[] = [];
  private recorderStartedAtMs = 0;
  private preferredMimeType = '';

  private rafId: number | null = null;
  private lastFrameMs = 0;
  private pitchMedianWindow: number[] = [];
  private smoothedPitchHz: number | null = null;
  private smoothedJawOpenness = 0;
  private smoothedLipSpread = 0;
  private noiseFloorDb = -54;

  private armedTarget: ArmTurnOptions | null = null;
  private mutedUntilMs = 0;
  private onsetCandidateMs: number | null = null;
  private speechStartedAtMs: number | null = null;
  private silenceStartedAtMs: number | null = null;
  private isAnalyzing = false;
  private isPaused = false;
  private disposed = false;
  private startPromise: Promise<boolean> | null = null;

  private lastRecordedBlobUrl: string | null = null;
  private activeAbortController: AbortController | null = null;
  private partialAbortController: AbortController | null = null;
  private isPartialProbing = false;
  private isFinalizingCapture = false;
  private lastPartialProbeAtMs = 0;
  private partialProbePromise: Promise<void> | null = null;
  private turnEpoch = 0;
  private turnArmedAtMs = 0;
  private lastVoiceFrameAtMs = 0;

  constructor(options: {
    apiUrl: string;
    token: string;
    childId: string;
    callbacks: VoiceTurnRecorderCallbacks;
  }) {
    this.apiUrl = options.apiUrl;
    this.token = options.token;
    this.childId = options.childId;
    this.callbacks = options.callbacks;
  }

  updateCredentials(apiUrl: string, token: string, childId: string): void {
    this.apiUrl = apiUrl;
    this.token = token;
    this.childId = childId;
  }

  getLastRecordedBlobUrl(): string | null {
    return this.lastRecordedBlobUrl;
  }

  /**
   * Unlocks WebKit AudioContext synchronously during a direct user click/tap BEFORE any
   * `await fetch(...)` or `await getUserMedia(...)`.
   */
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
    if (typeof window !== 'undefined' && window.__SPEAKUP_TEST_VOICE_AI_STREAM__) {
      this.startTelemetryLoop();
      return true;
    }
    if (this.stream && this.audioCtx && this.analyser) {
      if (isAudioContextPausedOrInterrupted(this.audioCtx)) {
        await ensureAudioContextRunning(this.audioCtx);
      }
      if (this.disposed) {
        return false;
      }
      this.startTelemetryLoop();
      return true;
    }
    if (this.startPromise) {
      return this.startPromise;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      this.callbacks.onMicUnavailable('MIC_UNAVAILABLE');
      return false;
    }

    // Synchronous line 1 inside user tap gesture: invoke getUserMedia BEFORE new AudioContext()!
    const pendingMicPromise = acquireIosSafeMicStream({
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    });

    if (!this.gestureUnlockedCtx || this.gestureUnlockedCtx.state === 'closed') {
      this.gestureUnlockedCtx = createUnlockedAudioContextInGesture();
    }

    this.startPromise = (async () => {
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
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = preCtx ?? new AudioCtx();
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
        analyser.fftSize = 2048;
        analyser.smoothingTimeConstant = 0.2;
        source.connect(analyser);

        let scriptProc: ScriptProcessorNode | null = null;
        let zeroGainNode: GainNode | null = null;
        if (
          typeof ctx.createScriptProcessor === 'function' &&
          typeof ctx.createGain === 'function' &&
          ctx.destination
        ) {
          scriptProc = ctx.createScriptProcessor(2048, 1, 1);
          zeroGainNode = ctx.createGain();
          zeroGainNode.gain.value = 0;
          scriptProc.onaudioprocess = event => {
            if (this.disposed || this.isPaused || this.isAnalyzing || !this.armedTarget) {
              return;
            }
            if (performance.now() < this.mutedUntilMs) {
              return;
            }
            const ch0 = event.inputBuffer.getChannelData(0);
            const copy = new Float32Array(ch0.length);
            for (let i = 0; i < ch0.length; i++) {
              const v = ch0[i] ?? 0;
              copy[i] = Number.isFinite(v) ? v : 0;
            }
            if (this.onsetCandidateMs !== null || this.speechStartedAtMs !== null) {
              this.utterancePcmChunks.push(copy);
            } else {
              this.preRollRing.push(copy);
            }
          };
          source.connect(scriptProc);
          scriptProc.connect(zeroGainNode);
          zeroGainNode.connect(ctx.destination);
          this.hasAudioThreadCapture = true;
        } else {
          this.hasAudioThreadCapture = false;
        }

        this.stream = mediaStream;
        this.audioCtx = ctx;
        this.detachAutoResume?.();
        this.detachAutoResume = attachIosInterruptionAutoResume(ctx);
        this.sourceNode = source;
        this.analyser = analyser;
        this.scriptProcessor = scriptProc;
        this.zeroGain = zeroGainNode;
        this.timeBuffer = new Float32Array(analyser.fftSize);
        this.freqBuffer = new Uint8Array(analyser.frequencyBinCount);
        this.preRollRing = new PcmPreRollRingBuffer(ctx.sampleRate, PRE_ROLL_MS);
        this.lastPcmAudioTimeSec = ctx.currentTime;
        this.preferredMimeType = pickIosSafeRecorderMimeType();
        this.startTelemetryLoop();
        return true;
      } catch (err) {
        safeCloseAudioContext(this.gestureUnlockedCtx);
        this.gestureUnlockedCtx = null;
        const msg = err instanceof Error ? err.message : 'MIC_UNAVAILABLE';
        this.callbacks.onMicUnavailable(msg);
        return false;
      } finally {
        this.startPromise = null;
      }
    })();

    return this.startPromise;
  }

  /**
   * Zero-Cloud mid-speech rolling partial PhoWhisper probe (~320ms cadence on multi-word targets):
   * Illuminates live word-by-word karaoke and resolves TARGET_HEARD / BULLSEYE immediately
   * while the child is still speaking.
   */
  private async probePartialMidSpeech(
    snapshotChunks: Float32Array[],
    targetSnap: ArmTurnOptions,
    probeEpoch: number,
  ): Promise<void> {
    if (
      this.disposed ||
      this.isPaused ||
      this.isAnalyzing ||
      this.isPartialProbing ||
      !this.audioCtx ||
      !this.childId.trim() ||
      snapshotChunks.length === 0
    ) {
      return;
    }

    const safeRate =
      Number.isFinite(this.audioCtx.sampleRate) && this.audioCtx.sampleRate >= 8000
        ? this.audioCtx.sampleRate
        : 48000;
    const minSamples = Math.ceil(0.32 * safeRate);
    const totalSamples = snapshotChunks.reduce((acc, c) => acc + c.length, 0);
    const paddedChunks =
      totalSamples < minSamples
        ? [new Float32Array(minSamples - totalSamples), ...snapshotChunks]
        : snapshotChunks;

    const blob = encodeFloat32ChunksToWavBlob(paddedChunks, safeRate);
    if (blob.size < 512) {
      return;
    }

    this.isPartialProbing = true;
    const cleanBase = this.apiUrl.trim().replace(/\/+$/, '');
    const cleanFoil = targetSnap.foilText?.trim() ?? '';
    const foilParam = cleanFoil ? `&foilText=${encodeURIComponent(cleanFoil)}` : '';
    const gameParam = targetSnap.game ? `&game=${encodeURIComponent(targetSnap.game)}` : '';
    const endpoint =
      `${cleanBase}/children/${encodeURIComponent(this.childId)}/game-voice-turn` +
      `?exerciseId=${encodeURIComponent(targetSnap.exerciseId)}` +
      `&targetText=${encodeURIComponent(targetSnap.targetText)}` +
      foilParam +
      gameParam +
      '&partial=1';

    const abortCtrl = new AbortController();
    this.partialAbortController = abortCtrl;
    const timeoutId = setTimeout(() => abortCtrl.abort(), 3200);

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.token}`,
          'Content-Type': 'audio/wav',
          'X-Fast-Partial': '1',
        },
        body: blob,
        signal: abortCtrl.signal,
      });
      clearTimeout(timeoutId);
      if (
        !res.ok ||
        this.disposed ||
        this.isPaused ||
        this.isAnalyzing ||
        this.turnEpoch !== probeEpoch ||
        !this.armedTarget
      ) {
        return;
      }

      const json = (await res.json()) as unknown;
      const parsed = GameVoiceTurnResponse.safeParse(json);
      if (
        !parsed.success ||
        this.disposed ||
        this.isPaused ||
        this.isAnalyzing ||
        this.turnEpoch !== probeEpoch ||
        !this.armedTarget
      ) {
        return;
      }

      const heardRaw = parsed.data.rawTranscript ?? parsed.data.sanitizedTranscript ?? '';
      const match = computeLiveSpokenMatch({
        targetText: targetSnap.targetText,
        heardText: heardRaw,
        foilText: targetSnap.foilText,
        strictTone: targetSnap.game === 'G2',
      });
      const rawServerPrefix = (json as { prefixSpokenCount?: unknown })?.prefixSpokenCount;
      const serverPrefix =
        typeof rawServerPrefix === 'number' && Number.isFinite(rawServerPrefix)
          ? Math.min(match.totalWordCount, Math.max(0, Math.trunc(rawServerPrefix)))
          : 0;
      const spokenWordCount = Math.max(match.spokenWordCount, serverPrefix);

      this.callbacks.onInterimTranscript?.({
        text: match.normalizedHeard || parsed.data.sanitizedTranscript || heardRaw,
        spokenWordCount,
        totalWordCount: match.totalWordCount,
        action: match.action,
      });

      const isTargetHit =
        parsed.data.outcome === 'BULLSEYE' ||
        (targetSnap.game !== 'G2' &&
          (parsed.data.focusVerdict === 'TARGET_HEARD' ||
            (match.action === 'TARGET_MATCH' && parsed.data.focusVerdict !== 'FOIL_HEARD')));

      if (isTargetHit) {
        // Resolve immediately in mid-speech without waiting for trailing silence!
        this.turnEpoch += 1;
        this.clearFlushTimer();
        this.armedTarget = null;
        this.onsetCandidateMs = null;
        this.speechStartedAtMs = null;
        this.silenceStartedAtMs = null;
        this.cancelActiveRecorderDiscard();

        if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
          if (this.lastRecordedBlobUrl) {
            try {
              URL.revokeObjectURL(this.lastRecordedBlobUrl);
            } catch {
              // Ignore revoke error
            }
          }
          this.lastRecordedBlobUrl = URL.createObjectURL(blob);
          this.callbacks.onRecordedAudioUrl?.(this.lastRecordedBlobUrl);
        }

        this.callbacks.onTurnResult(parsed.data, targetSnap);
      }
    } catch {
      clearTimeout(timeoutId);
    } finally {
      if (this.partialAbortController === abortCtrl) {
        this.partialAbortController = null;
      }
      this.isPartialProbing = false;
    }
  }

  armTurn(target: ArmTurnOptions): void {
    if (this.disposed) return;
    this.turnEpoch += 1;
    this.partialAbortController?.abort();
    this.partialAbortController = null;
    this.cancelActiveRecorderDiscard();
    this.armedTarget = target;
    this.isPaused = false;
    const now = performance.now();
    this.turnArmedAtMs = now;
    this.lastPartialProbeAtMs = 0;
    const muteMs = typeof target.muteLeadInMs === 'number' ? target.muteLeadInMs : ANTI_ECHO_MUTE_MS;
    this.mutedUntilMs = now + Math.max(0, muteMs);
    this.onsetCandidateMs = null;
    this.speechStartedAtMs = null;
    this.silenceStartedAtMs = null;
    void this.ensureOpen();
  }

  muteForMs(durationMs: number): void {
    const safeDuration = Number.isFinite(durationMs) ? Math.max(0, durationMs) : 0;
    this.mutedUntilMs = Math.max(this.mutedUntilMs, performance.now() + safeDuration);
    this.onsetCandidateMs = null;
    this.speechStartedAtMs = null;
    this.silenceStartedAtMs = null;
    this.cancelActiveRecorderDiscard();
  }

  releasePlaybackMute(tailMs = 95): void {
    if (this.disposed) return;
    const safeTail = Number.isFinite(tailMs) ? Math.max(0, tailMs) : 95;
    this.mutedUntilMs = performance.now() + safeTail;
  }

  disarmTurn(): void {
    this.turnEpoch += 1;
    this.partialAbortController?.abort();
    this.partialAbortController = null;
    this.activeAbortController?.abort();
    this.activeAbortController = null;
    this.armedTarget = null;
    this.onsetCandidateMs = null;
    this.speechStartedAtMs = null;
    this.silenceStartedAtMs = null;
    this.cancelActiveRecorderDiscard();
    if (this.isAnalyzing) {
      this.isAnalyzing = false;
      this.callbacks.onAnalyzingChange?.(false);
    }
  }

  setPaused(paused: boolean): void {
    this.isPaused = paused;
    if (paused) {
      this.turnEpoch += 1;
      this.partialAbortController?.abort();
      this.partialAbortController = null;
      this.cancelActiveRecorderDiscard();
      this.activeAbortController?.abort();
      this.activeAbortController = null;
      this.isAnalyzing = false;
      this.callbacks.onAnalyzingChange?.(false);
    }
  }

  private clearFlushTimer(): void {
    if (this.flushTimerId !== null) {
      clearTimeout(this.flushTimerId);
      this.flushTimerId = null;
    }
  }

  /**
   * Manual button trigger ("Gửi giọng / Phóng tia sáng!"):
   * Immediately finalizes and uploads the current utterance without waiting for trailing silence,
   * or starts capturing immediately if standby recorder has not spun up yet.
   */
  flushUtteranceNow(): boolean {
    if (this.disposed || this.isPaused || this.isAnalyzing || !this.armedTarget) {
      return false;
    }
    this.clearFlushTimer();
    if (typeof window !== 'undefined' && window.__SPEAKUP_TEST_VOICE_AI_STREAM__?.mockResponse) {
      const targetSnap = this.armedTarget;
      this.armedTarget = null;
      this.callbacks.onTurnResult(window.__SPEAKUP_TEST_VOICE_AI_STREAM__.mockResponse, targetSnap);
      return true;
    }
    this.mutedUntilMs = 0;
    const now = performance.now();

    if (this.preRollRing.filledSamples > 0) {
      const preRoll = this.preRollRing.drainOrdered();
      if (preRoll.length > 0) {
        this.utterancePcmChunks = [preRoll, ...this.utterancePcmChunks];
        this.utteranceStartedAtMs = this.utteranceStartedAtMs || now - PRE_ROLL_MS;
        this.onsetCandidateMs = this.onsetCandidateMs ?? now;
        this.speechStartedAtMs = this.speechStartedAtMs ?? now;
      }
    }

    const totalPcmSamples = this.utterancePcmChunks.reduce((acc, ch) => acc + ch.length, 0);
    const rawRate = this.audioCtx?.sampleRate ?? 48000;
    const sampleRate = Number.isFinite(rawRate) && rawRate >= 8000 ? rawRate : 48000;
    const pcmDurationMs = (totalPcmSamples / sampleRate) * 1000;
    const hasMediaRecCapture =
      Boolean(this.mediaRecorder && this.mediaRecorder.state === 'recording');

    if (totalPcmSamples === 0 && !hasMediaRecCapture) {
      if (!this.analyser && this.stream) {
        this.beginStandbyMediaCapture(now);
      }
      this.onsetCandidateMs = now;
      this.speechStartedAtMs = now;
      this.utteranceStartedAtMs = now;
      this.flushTimerId = setTimeout(() => {
        this.flushTimerId = null;
        if (!this.disposed && !this.isPaused && !this.isAnalyzing && this.armedTarget) {
          void this.finalizeAndSubmitCurrentCapture();
        }
      }, 240);
      return true;
    }

    if (pcmDurationMs > 0 && pcmDurationMs < 240) {
      this.onsetCandidateMs = this.onsetCandidateMs ?? now;
      this.speechStartedAtMs = this.speechStartedAtMs ?? now;
      this.flushTimerId = setTimeout(() => {
        this.flushTimerId = null;
        if (!this.disposed && !this.isPaused && !this.isAnalyzing && this.armedTarget) {
          void this.finalizeAndSubmitCurrentCapture();
        }
      }, 200);
      return true;
    }

    void this.finalizeAndSubmitCurrentCapture();
    return true;
  }

  dispose(): void {
    this.disposed = true;
    this.turnEpoch += 1;
    this.clearFlushTimer();
    if (this.rafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.partialAbortController?.abort();
    this.partialAbortController = null;
    this.activeAbortController?.abort();
    this.activeAbortController = null;
    this.cancelActiveRecorderDiscard();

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
    this.hasAudioThreadCapture = false;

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
    this.freqBuffer = null;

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
    if (this.lastRecordedBlobUrl) {
      try {
        URL.revokeObjectURL(this.lastRecordedBlobUrl);
      } catch {
        // Ignore revoke error
      }
      this.lastRecordedBlobUrl = null;
    }
  }

  private startTelemetryLoop(): void {
    if (this.rafId !== null || this.disposed || typeof requestAnimationFrame !== 'function') {
      return;
    }
    const step = (now: number) => {
      if (this.disposed) {
        this.rafId = null;
        return;
      }
      // Run at ~45-60fps smoothly
      if (now - this.lastFrameMs >= 16) {
        this.lastFrameMs = now;
        this.processRealtimeFrame(now);
      }
      this.rafId = requestAnimationFrame(step);
    };
    this.rafId = requestAnimationFrame(step);
  }

  private beginStandbyMediaCapture(now: number): void {
    if (!this.stream || this.disposed) return;
    if (this.mediaRecorder && this.mediaRecorder.state === 'recording') return;

    this.recordedChunks = [];
    this.recorderStartedAtMs = now;

    const created = createIosSafeMediaRecorder(this.stream, 96000);
    if (created) {
      try {
        const rec = created.recorder;
        if (!this.preferredMimeType && created.negotiatedMimeType) {
          this.preferredMimeType = created.negotiatedMimeType;
        }
        rec.ondataavailable = ev => {
          if (ev.data && ev.data.size > 0) {
            this.recordedChunks.push(ev.data);
          }
        };
        startMediaRecorderWithTimeslice(rec, 150);
        this.mediaRecorder = rec;
      } catch {
        this.mediaRecorder = null;
      }
    }
  }

  private cancelActiveRecorderDiscard(): void {
    this.clearFlushTimer();
    const rec = this.mediaRecorder;
    this.mediaRecorder = null;
    this.recordedChunks = [];
    this.utterancePcmChunks = [];
    this.preRollRing.clear();
    this.pitchMedianWindow = [];
    if (rec && rec.state !== 'inactive') {
      rec.ondataavailable = null;
      rec.onstop = null;
      try {
        rec.stop();
      } catch {
        // Ignore stop errors
      }
    }
  }

  private processRealtimeFrame(now: number): void {
    if (this.isPaused) {
      this.callbacks.onTelemetry({
        rms: 0,
        dbLevel: -90,
        normalizedEnergy: 0,
        pitchHz: null,
        jawOpenness: 0,
        lipSpread: 0,
        phase: 'PAUSED',
        isSpeaking: false,
        speechDurationMs: 0,
      });
      return;
    }

    let rms = 0;
    let rawPitch: number | null = null;
    let rawJawOpenness = 0;
    let rawLipSpread = 0;
    let freshPcm: Float32Array | null = null;

    if (typeof window !== 'undefined' && window.__SPEAKUP_TEST_VOICE_AI_STREAM__) {
      const synth = window.__SPEAKUP_TEST_VOICE_AI_STREAM__;
      const rawSynthRms = synth.rms ?? 0;
      rms = Number.isFinite(rawSynthRms) && rawSynthRms >= 0 ? rawSynthRms : 0;
      rawPitch =
        synth.pitchHz !== undefined && synth.pitchHz !== null && Number.isFinite(synth.pitchHz)
          ? synth.pitchHz
          : null;
      const rawSynthJaw =
        synth.jawOpenness ??
        (rms > PITCH_RMS_GATE ? Math.min(1, Math.max(0, (rms - PITCH_RMS_GATE) * 8)) : 0);
      rawJawOpenness = Number.isFinite(rawSynthJaw) ? Math.max(0, Math.min(1, rawSynthJaw)) : 0;
      const rawSynthLip = synth.lipSpread ?? (rms > PITCH_RMS_GATE ? 0.36 : 0);
      rawLipSpread = Number.isFinite(rawSynthLip) ? Math.max(0, Math.min(1, rawSynthLip)) : 0;
    } else if (this.analyser && this.timeBuffer && this.audioCtx) {
      if (isAudioContextPausedOrInterrupted(this.audioCtx)) {
        void ensureAudioContextRunning(this.audioCtx);
      }
      this.analyser.getFloatTimeDomainData(this.timeBuffer);
      const est = estimatePitchMpmFromTimeDomain(this.timeBuffer, this.audioCtx.sampleRate);
      rms = Number.isFinite(est.rms) && est.rms >= 0 ? est.rms : 0;
      rawPitch = est.pitchHz !== null && Number.isFinite(est.pitchHz) ? est.pitchHz : null;

      if (this.freqBuffer) {
        this.analyser.getByteFrequencyData(this.freqBuffer);
        const viseme = computeSpectralVisemeRatios(
          this.freqBuffer,
          this.audioCtx.sampleRate,
          this.analyser.fftSize,
          rms
        );
        rawJawOpenness = viseme.jawOpenness;
        rawLipSpread = viseme.lipSpread;
      }

      if (!this.hasAudioThreadCapture) {
        const sr = this.audioCtx.sampleRate;
        const curCtxSec = this.audioCtx.currentTime;
        if (
          Number.isFinite(sr) &&
          sr > 0 &&
          Number.isFinite(curCtxSec) &&
          this.lastPcmAudioTimeSec !== null &&
          curCtxSec > this.lastPcmAudioTimeSec
        ) {
          const deltaSamples = Math.round((curCtxSec - this.lastPcmAudioTimeSec) * sr);
          if (deltaSamples > 0) {
            const take = Math.min(this.timeBuffer.length, deltaSamples);
            const slice = this.timeBuffer.slice(this.timeBuffer.length - take);
            for (let i = 0; i < slice.length; i++) {
              const v = slice[i] ?? 0;
              if (!Number.isFinite(v)) slice[i] = 0;
            }
            freshPcm = slice;
          }
        }
        if (Number.isFinite(curCtxSec)) {
          this.lastPcmAudioTimeSec = curCtxSec;
        }
      }
    }

    if (!Number.isFinite(rms) || rms < 0) {
      rms = 0;
    }

    const dbLevel =
      rms <= 0.0000316
        ? -90
        : Math.max(-90, Math.min(0, Math.round(20 * Math.log10(rms) * 10) / 10));
    const normalizedEnergy = Math.max(0, Math.min(1, (dbLevel + 62) / 52));

    if (rawPitch !== null && Number.isFinite(rawPitch)) {
      this.pitchMedianWindow.push(rawPitch);
      if (this.pitchMedianWindow.length > 3) {
        this.pitchMedianWindow.shift();
      }
      const medianHz = smoothPitchMedian3(this.pitchMedianWindow);
      this.smoothedPitchHz =
        medianHz === null
          ? null
          : this.smoothedPitchHz === null
            ? medianHz
            : Math.round((this.smoothedPitchHz * 0.35 + medianHz * 0.65) * 10) / 10;
    } else if (!Number.isFinite(rms) || rms <= PITCH_RMS_GATE) {
      this.pitchMedianWindow = [];
      this.smoothedPitchHz = null;
    }

    if (Number.isFinite(rms) && rms > PITCH_RMS_GATE) {
      this.smoothedJawOpenness =
        Math.round((this.smoothedJawOpenness * 0.35 + rawJawOpenness * 0.65) * 1000) / 1000;
      this.smoothedLipSpread =
        Math.round((this.smoothedLipSpread * 0.35 + rawLipSpread * 0.65) * 1000) / 1000;
    } else {
      this.smoothedJawOpenness = 0;
      this.smoothedLipSpread = 0;
    }

    if (this.isAnalyzing) {
      this.callbacks.onTelemetry({
        rms,
        dbLevel,
        normalizedEnergy,
        pitchHz: this.smoothedPitchHz,
        jawOpenness: this.smoothedJawOpenness,
        lipSpread: this.smoothedLipSpread,
        phase: 'ANALYZING_AI',
        isSpeaking: false,
        speechDurationMs: 0,
      });
      return;
    }

    if (!this.armedTarget) {
      this.callbacks.onTelemetry({
        rms,
        dbLevel,
        normalizedEnergy,
        pitchHz: this.smoothedPitchHz,
        jawOpenness: this.smoothedJawOpenness,
        lipSpread: this.smoothedLipSpread,
        phase: 'IDLE',
        isSpeaking: false,
        speechDurationMs: 0,
      });
      return;
    }

    if (now <= this.mutedUntilMs) {
      this.preRollRing.clear();
      this.utterancePcmChunks = [];
      this.callbacks.onTelemetry({
        rms: 0,
        dbLevel: -90,
        normalizedEnergy: 0,
        pitchHz: null,
        jawOpenness: 0,
        lipSpread: 0,
        phase: 'MUTED_ECHO_GUARD',
        isSpeaking: false,
        speechDurationMs: 0,
      });
      return;
    }

    const onsetThresholdDb = Math.max(-44, Math.min(-26, this.noiseFloorDb + 10.5));
    const isVoiceFrame = rms > PITCH_RMS_GATE && dbLevel >= onsetThresholdDb;

    if (!isVoiceFrame && this.speechStartedAtMs === null) {
      // Gently adapt ambient noise floor while maintaining sliding 350ms PCM pre-roll ring buffer
      this.noiseFloorDb = Math.max(
        -68,
        Math.min(-36, this.noiseFloorDb * 0.96 + Math.max(-68, dbLevel) * 0.04)
      );
      if (this.onsetCandidateMs !== null && this.utterancePcmChunks.length > 0) {
        for (const chunk of this.utterancePcmChunks) {
          this.preRollRing.push(chunk);
        }
        this.utterancePcmChunks = [];
      }
      this.onsetCandidateMs = null;
      if (freshPcm && freshPcm.length > 0) {
        this.preRollRing.push(freshPcm);
      }
      this.callbacks.onTelemetry({
        rms,
        dbLevel,
        normalizedEnergy,
        pitchHz: this.smoothedPitchHz,
        jawOpenness: this.smoothedJawOpenness,
        lipSpread: this.smoothedLipSpread,
        phase: 'LISTENING_READY',
        isSpeaking: false,
        speechDurationMs: 0,
      });
      return;
    }

    if (isVoiceFrame) {
      this.lastVoiceFrameAtMs = now;
      this.silenceStartedAtMs = null;
      if (this.speechStartedAtMs === null) {
        if (this.onsetCandidateMs === null) {
          this.onsetCandidateMs = now;
          this.utteranceStartedAtMs = now - PRE_ROLL_MS;
          const preRoll = this.preRollRing.drainOrdered();
          this.utterancePcmChunks =
            preRoll.length > 0 ? [preRoll, ...this.utterancePcmChunks] : [...this.utterancePcmChunks];
        }
        if (now - this.onsetCandidateMs >= 55) {
          this.speechStartedAtMs = this.onsetCandidateMs;
        }
      }
      if (freshPcm && freshPcm.length > 0) {
        this.utterancePcmChunks.push(freshPcm);
      }
    } else if (this.speechStartedAtMs !== null) {
      if (this.silenceStartedAtMs === null) {
        this.silenceStartedAtMs = now;
      }
      if (freshPcm && freshPcm.length > 0) {
        this.utterancePcmChunks.push(freshPcm);
      }
    }

    const activeSpeechMs =
      this.speechStartedAtMs !== null
        ? Math.max(0, (this.silenceStartedAtMs ?? now) - this.speechStartedAtMs)
        : 0;

    if (this.speechStartedAtMs !== null) {
      const targetWordCount = this.armedTarget.targetText.trim().split(/\s+/).filter(Boolean).length;
      const eligibleForPartialProbe =
        (targetWordCount >= 2 && activeSpeechMs >= 220) ||
        (targetWordCount === 1 && this.armedTarget.game !== 'G2' && activeSpeechMs >= 280);
      if (
        this.silenceStartedAtMs === null &&
        eligibleForPartialProbe &&
        now - this.lastPartialProbeAtMs >= 280 &&
        !this.isPartialProbing &&
        !this.isAnalyzing &&
        !this.isFinalizingCapture &&
        this.utterancePcmChunks.length > 0 &&
        this.audioCtx
      ) {
        this.lastPartialProbeAtMs = now;
        const snapshotChunks = [...this.utterancePcmChunks];
        const probeEpoch = this.turnEpoch;
        const targetForProbe = this.armedTarget;
        this.partialProbePromise = this.probePartialMidSpeech(
          snapshotChunks,
          targetForProbe,
          probeEpoch,
        );
      }

      const requiredSilenceMs = computeSilenceHoldMs(
        this.armedTarget.contentUnit,
        this.armedTarget.targetText,
        Boolean(this.armedTarget.game)
      );
      const trailingSilenceMs =
        this.silenceStartedAtMs !== null ? now - this.silenceStartedAtMs : 0;

      if (
        (trailingSilenceMs >= requiredSilenceMs && activeSpeechMs >= MIN_AUTO_SPEECH_MS) ||
        now - this.speechStartedAtMs >= MAX_UTTERANCE_RECORD_MS
      ) {
        void this.finalizeAndSubmitCurrentCapture();
        return;
      }

      if (trailingSilenceMs >= requiredSilenceMs && activeSpeechMs < MIN_AUTO_SPEECH_MS) {
        // Brief micro-click (< 150ms): recycle tail into 350ms pre-roll without burning a turn
        for (const chunk of this.utterancePcmChunks) {
          this.preRollRing.push(chunk);
        }
        this.utterancePcmChunks = [];
        this.onsetCandidateMs = null;
        this.speechStartedAtMs = null;
        this.silenceStartedAtMs = null;
      }
    }

    void this.utteranceStartedAtMs;
    void this.recorderStartedAtMs;
    void this.turnArmedAtMs;
    void this.lastVoiceFrameAtMs;

    this.callbacks.onTelemetry({
      rms,
      dbLevel,
      normalizedEnergy,
      pitchHz: this.smoothedPitchHz,
      jawOpenness: this.smoothedJawOpenness,
      lipSpread: this.smoothedLipSpread,
      phase: this.speechStartedAtMs !== null ? 'CAPTURING_VOICE' : 'LISTENING_READY',
      isSpeaking: this.speechStartedAtMs !== null && this.silenceStartedAtMs === null,
      speechDurationMs: activeSpeechMs,
    });
  }

  private async finalizeAndSubmitCurrentCapture(): Promise<void> {
    this.clearFlushTimer();
    const targetSnap = this.armedTarget;
    if (
      !targetSnap ||
      this.isAnalyzing ||
      this.isFinalizingCapture ||
      this.disposed ||
      this.isPaused
    ) {
      return;
    }

    if (this.isPartialProbing && this.partialProbePromise) {
      this.isFinalizingCapture = true;
      try {
        await Promise.race([
          this.partialProbePromise.catch(() => {}),
          new Promise<void>(resolve => setTimeout(resolve, 95)),
        ]);
      } finally {
        this.isFinalizingCapture = false;
      }
      if (
        !this.armedTarget ||
        this.armedTarget !== targetSnap ||
        this.isAnalyzing ||
        this.disposed ||
        this.isPaused
      ) {
        return;
      }
    }

    const submitEpoch = ++this.turnEpoch;
    const isStaleSubmit = (): boolean =>
      this.disposed || this.isPaused || this.turnEpoch !== submitEpoch;
    const resetAnalyzingIfCurrent = (): void => {
      if (this.turnEpoch === submitEpoch && this.isAnalyzing) {
        this.isAnalyzing = false;
        this.callbacks.onAnalyzingChange?.(false);
      }
    };

    this.armedTarget = null;
    this.onsetCandidateMs = null;
    this.speechStartedAtMs = null;
    this.silenceStartedAtMs = null;
    this.isAnalyzing = true;
    this.callbacks.onAnalyzingChange?.(true);

    if (this.isPartialProbing || this.partialAbortController) {
      this.partialAbortController?.abort();
      this.partialAbortController = null;
    }
    this.partialProbePromise = null;
    if (isStaleSubmit()) {
      resetAnalyzingIfCurrent();
      return;
    }

    let blob: Blob | null = null;
    const pcmChunks = this.utterancePcmChunks;
    this.utterancePcmChunks = [];
    this.preRollRing.clear();

    const rec = this.mediaRecorder;
    this.mediaRecorder = null;
    const collectedChunks = this.recordedChunks;
    this.recordedChunks = [];

    if (pcmChunks.length > 0 && this.audioCtx) {
      blob = encodeFloat32ChunksToWavBlob(pcmChunks, this.audioCtx.sampleRate);
    } else if (rec && rec.state !== 'inactive') {
      const rawRecBlob = await new Promise<Blob>(resolve => {
        const resolveWithChunks = () => {
          const mime = resolveRecordedBlobMimeType(rec, collectedChunks, this.preferredMimeType);
          resolve(new Blob(collectedChunks, { type: mime }));
        };
        const safetyTimer = setTimeout(resolveWithChunks, 450);
        rec.onstop = () => {
          clearTimeout(safetyTimer);
          resolveWithChunks();
        };
        try {
          if (rec.state === 'recording' && typeof rec.requestData === 'function') {
            rec.requestData();
          }
        } catch {
          // Ignore requestData errors before stop.
        }
        try {
          rec.stop();
        } catch {
          clearTimeout(safetyTimer);
          resolveWithChunks();
        }
      });
      if (this.audioCtx && /(?:mp4|m4a|aac)/i.test(rawRecBlob.type)) {
        const convertedWav = await tryDecodeMediaBlobTo16kWav(
          rawRecBlob,
          encodeFloat32ChunksToWavBlob,
          this.audioCtx,
        );
        blob = convertedWav ?? rawRecBlob;
      } else {
        blob = rawRecBlob;
      }
    } else if (collectedChunks.length > 0) {
      const mime = resolveRecordedBlobMimeType(null, collectedChunks, this.preferredMimeType);
      const rawRecBlob = new Blob(collectedChunks, { type: mime });
      if (this.audioCtx && /(?:mp4|m4a|aac)/i.test(mime)) {
        const convertedWav = await tryDecodeMediaBlobTo16kWav(
          rawRecBlob,
          encodeFloat32ChunksToWavBlob,
          this.audioCtx,
        );
        blob = convertedWav ?? rawRecBlob;
      } else {
        blob = rawRecBlob;
      }
    }

    if (isStaleSubmit()) {
      resetAnalyzingIfCurrent();
      return;
    }

    if (!blob || blob.size < 128) {
      resetAnalyzingIfCurrent();
      // Re-arm cleanly if blob was empty
      if (!isStaleSubmit()) {
        this.armTurn({ ...targetSnap, muteLeadInMs: 60 });
      }
      return;
    }

    // Store clean self-monitoring URL & revoke previous URL
    if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      if (this.lastRecordedBlobUrl) {
        try {
          URL.revokeObjectURL(this.lastRecordedBlobUrl);
        } catch {
          // Ignore revoke error
        }
      }
      this.lastRecordedBlobUrl = URL.createObjectURL(blob);
      this.callbacks.onRecordedAudioUrl?.(this.lastRecordedBlobUrl);
    }

    const cleanBase = this.apiUrl.trim().replace(/\/+$/, '');
    const cleanChildId = this.childId.trim();
    const cleanFoil = targetSnap.foilText?.trim() ?? '';
    const foilParam = cleanFoil ? `&foilText=${encodeURIComponent(cleanFoil)}` : '';
    const gameParam = targetSnap.game ? `&game=${encodeURIComponent(targetSnap.game)}` : '';
    const isDirectVoiceLabTrial = !cleanChildId;
    const voiceLabRoot = (cleanBase || '/v1').replace(/\/v1$/, '');
    const endpoint = isDirectVoiceLabTrial
      ? `${voiceLabRoot}/voice-lab/transcribe`
      : `${cleanBase}/children/${encodeURIComponent(cleanChildId)}/game-voice-turn` +
        `?exerciseId=${encodeURIComponent(targetSnap.exerciseId)}` +
        `&targetText=${encodeURIComponent(targetSnap.targetText)}` +
        foilParam +
        gameParam;

    const rawMime = (blob.type || 'audio/webm').split(';')[0]?.trim().toLowerCase() || 'audio/webm';
    const abortCtrl = new AbortController();
    this.activeAbortController = abortCtrl;
    const timeoutId = setTimeout(() => abortCtrl.abort(), 14_000);
    const reqHeaders: Record<string, string> = isDirectVoiceLabTrial
      ? {
          'Content-Type': rawMime,
          'X-Adult-Voice-Consent': 'confirmed',
          'X-Target-Text': encodeURIComponent(targetSnap.targetText),
          'X-Candidates': encodeAsciiJsonHeaderArray(
            cleanFoil ? [targetSnap.targetText, cleanFoil] : [targetSnap.targetText],
          ),
          'X-Prefer-Calibrated-Onnx': '1',
          ...(cleanFoil ? { 'X-Contrast-Text': encodeURIComponent(cleanFoil) } : {}),
          ...(this.token.trim() ? { Authorization: `Bearer ${this.token.trim()}` } : {}),
        }
      : {
          Authorization: `Bearer ${this.token}`,
          'Content-Type': rawMime,
        };

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: reqHeaders,
        body: blob,
        signal: abortCtrl.signal,
      });
      clearTimeout(timeoutId);
      if (isStaleSubmit()) {
        resetAnalyzingIfCurrent();
        return;
      }

      if (!res.ok) {
        resetAnalyzingIfCurrent();
        this.callbacks.onTurnNetworkError?.(
          'Máy chủ nhận diện giọng nói đang bận một nhịp — bé thử đọc lại nhé!'
        );
        if (!isStaleSubmit()) {
          this.armTurn({ ...targetSnap, muteLeadInMs: 120 });
        }
        return;
      }

      const json = (await res.json()) as unknown;
      if (isStaleSubmit()) {
        resetAnalyzingIfCurrent();
        return;
      }
      let parsed = GameVoiceTurnResponse.safeParse(json);
      if (!parsed.success && isDirectVoiceLabTrial && json && typeof json === 'object') {
        const recObj = json as {
          transcript?: string | null;
          rawTranscript?: string | null;
          speechDetected?: boolean;
          overallVerdict?: string | null;
          verdict?: string | null;
          focusVerdict?: string | null;
          matchedSide?: string | null;
          latencyMs?: number;
          modelName?: string | null;
          pronunciationModel?: string | null;
          evaluation?: { targetMatched?: boolean; contrastMatched?: boolean };
        };
        const heard = (recObj.rawTranscript ?? recObj.transcript ?? '').trim();
        const liveMatch = computeLiveSpokenMatch({
          targetText: targetSnap.targetText,
          heardText: heard,
          foilText: targetSnap.foilText,
          strictTone: targetSnap.game === 'G2',
        });
        const rawV = String(recObj.overallVerdict ?? recObj.verdict ?? '').toUpperCase();
        const isFoil =
          rawV === 'CONFUSED' ||
          recObj.focusVerdict === 'FOIL_HEARD' ||
          recObj.matchedSide === 'CONTRAST' ||
          Boolean(recObj.evaluation?.contrastMatched);
        const isHit =
          !isFoil &&
          (rawV === 'CORRECT' ||
            recObj.focusVerdict === 'TARGET_HEARD' ||
            recObj.matchedSide === 'TARGET' ||
            Boolean(recObj.evaluation?.targetMatched) ||
            liveMatch.action === 'TARGET_MATCH');
        const noSp = recObj.speechDetected === false && !heard && !isHit;
        const targetSyls = targetSnap.targetText.trim().split(/\s+/).filter(Boolean);
        parsed = GameVoiceTurnResponse.safeParse({
          outcome: isHit ? 'BULLSEYE' : noSp ? 'NO_SPEECH' : 'EFFORT_RETRY',
          rawTranscript: heard || null,
          sanitizedTranscript: heard || null,
          matchedSyllableCount: isHit ? targetSyls.length : 0,
          closeSyllableCount: 0,
          totalSyllableCount: targetSyls.length,
          starsDelta: isHit ? 3 : noSp ? 0 : 1,
          pointsOutOf10: isHit ? 10 : noSp ? 0 : 6,
          detectedConfusionPair: null,
          ...(isHit ? { focusVerdict: 'TARGET_HEARD' } : isFoil ? { focusVerdict: 'FOIL_HEARD' } : {}),
          articulatoryTip: 'Giữ hơi đều và đọc rõ từng tiếng theo nhịp mẫu.',
          mouthAsset4d: '/assets/4d/mouth-l-alveolar-4d.png',
          syllables: targetSyls.map((syl, idx) => ({
            index: idx,
            targetSyllable: syl,
            observedSyllable: heard ? syl : null,
            status: isHit ? 'EXACT' : 'MISSED',
          })),
          latencyMs: typeof recObj.latencyMs === 'number' && recObj.latencyMs >= 0 ? recObj.latencyMs : 42,
          modelName: recObj.pronunciationModel || recObj.modelName || 'wav2vec2-vi-north-pron-v2',
        });
      }
      resetAnalyzingIfCurrent();

      if (!parsed.success) {
        if (!isStaleSubmit()) {
          this.armTurn({ ...targetSnap, muteLeadInMs: 120 });
        }
        return;
      }

      this.callbacks.onTurnResult(parsed.data, targetSnap);
    } catch {
      clearTimeout(timeoutId);
      if (isStaleSubmit()) {
        resetAnalyzingIfCurrent();
        return;
      }
      resetAnalyzingIfCurrent();
      this.callbacks.onTurnNetworkError?.(
        'Kết nối nhận diện giọng nói hơi chậm — mình nói lại một lần nhé!'
      );
      if (!isStaleSubmit()) {
        this.armTurn({ ...targetSnap, muteLeadInMs: 120 });
      }
    } finally {
      if (this.activeAbortController === abortCtrl) {
        this.activeAbortController = null;
      }
    }
  }
}
