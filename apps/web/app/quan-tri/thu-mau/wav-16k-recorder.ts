'use client';

import {
  attachWebAudioLosslessWavTap,
  encodeFloat32ChunksToWavBlob,
} from '../../components/speech-games/voice-turn-recorder';

export interface TestVoiceSampleInjection {
  readonly wavBytes?: Uint8Array | ArrayBuffer;
  readonly durationSeconds?: number;
  readonly frequencyHz?: number;
  readonly amplitude?: number;
}

declare global {
  interface Window {
    __SPEAKUP_TEST_VOICE_SAMPLE__?:
      | TestVoiceSampleInjection
      | boolean
      | (() => TestVoiceSampleInjection | Blob | Promise<TestVoiceSampleInjection | Blob>);
  }
}

export interface Wav16kHeaderSummary {
  readonly valid: boolean;
  readonly sampleRate: number;
  readonly channels: number;
  readonly bitsPerSample: number;
  readonly audioFormat: number;
  readonly frameCount: number;
  readonly durationSeconds: number;
  readonly byteSize: number;
}

/**
 * Encodes arbitrary mono Float32 PCM chunks at `inputSampleRate` into a 16,000 Hz
 * 16-bit signed LE mono RIFF WAVE Blob using the 17-tap Hann-Windowed Sinc FIR resampler.
 */
export function encodePcmChunksTo16kMonoWavBlob(
  chunks: readonly Float32Array[],
  inputSampleRate = 16000,
): Blob {
  return encodeFloat32ChunksToWavBlob([...chunks], inputSampleRate);
}

/**
 * Synthesizes a deterministic, non-silent 16 kHz mono 16-bit PCM RIFF WAV byte buffer
 * suitable for unit tests and Playwright E2E tests via `window.__SPEAKUP_TEST_VOICE_SAMPLE__`.
 */
export function synthesize16kMonoWavBytes(options?: {
  durationSeconds?: number;
  frequencyHz?: number;
  amplitude?: number;
}): Uint8Array {
  const sampleRate = 16000;
  const durationSeconds = Math.max(0.25, Math.min(10, options?.durationSeconds ?? 0.65));
  const frequencyHz = options?.frequencyHz ?? 220;
  const amplitude = Math.max(0.05, Math.min(0.95, options?.amplitude ?? 0.35));
  const frameCount = Math.round(sampleRate * durationSeconds);
  const buffer = new ArrayBuffer(44 + frameCount * 2);
  const view = new DataView(buffer);

  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i += 1) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + frameCount * 2, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, frameCount * 2, true);

  for (let i = 0; i < frameCount; i += 1) {
    const t = i / sampleRate;
    const envelope = Math.min(1, i / 320, (frameCount - i) / 320);
    const s =
      amplitude *
      envelope *
      (0.75 * Math.sin(2 * Math.PI * frequencyHz * t) +
        0.25 * Math.sin(2 * Math.PI * frequencyHz * 2 * t));
    const clamped = Math.max(-1, Math.min(1, s));
    const pcm16 = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
    view.setInt16(44 + i * 2, pcm16, true);
  }

  return new Uint8Array(buffer);
}

/**
 * Verifies that an ArrayBuffer or Uint8Array is a valid 16,000 Hz, 1-channel, 16-bit PCM RIFF WAV.
 */
export function inspectRiffWav16kHeader(raw: ArrayBuffer | Uint8Array): Wav16kHeaderSummary {
  const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  if (bytes.byteLength < 44) {
    return {
      valid: false,
      sampleRate: 0,
      channels: 0,
      bitsPerSample: 0,
      audioFormat: 0,
      frameCount: 0,
      durationSeconds: 0,
      byteSize: bytes.byteLength,
    };
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const readTag = (off: number) =>
    String.fromCharCode(
      bytes[off] ?? 0,
      bytes[off + 1] ?? 0,
      bytes[off + 2] ?? 0,
      bytes[off + 3] ?? 0,
    );
  const isRiffWave = readTag(0) === 'RIFF' && readTag(8) === 'WAVE';
  const audioFormat = view.getUint16(20, true);
  const channels = view.getUint16(22, true);
  const sampleRate = view.getUint32(24, true);
  const bitsPerSample = view.getUint16(34, true);
  const dataBytes = view.getUint32(40, true);
  const frameCount = Math.floor(dataBytes / 2);
  const durationSeconds = sampleRate > 0 ? Math.round((frameCount / sampleRate) * 1000) / 1000 : 0;
  const valid =
    isRiffWave &&
    audioFormat === 1 &&
    channels === 1 &&
    sampleRate === 16000 &&
    bitsPerSample === 16 &&
    frameCount > 0 &&
    44 + dataBytes <= bytes.byteLength;

  return {
    valid,
    sampleRate,
    channels,
    bitsPerSample,
    audioFormat,
    frameCount,
    durationSeconds,
    byteSize: bytes.byteLength,
  };
}

export interface StudioRecordedWavClip {
  readonly blob: Blob;
  readonly header: Wav16kHeaderSummary;
}

export interface ActiveStudioCaptureSession {
  stop: () => Promise<StudioRecordedWavClip>;
  cancel: () => void;
}

export async function startStudioWav16kCapture(): Promise<ActiveStudioCaptureSession> {
  const hook = typeof window !== 'undefined' ? window.__SPEAKUP_TEST_VOICE_SAMPLE__ : undefined;
  if (hook) {
    return {
      stop: async () => {
        const resolved = typeof hook === 'function' ? await hook() : hook;
        if (resolved instanceof Blob) {
          const ab = await resolved.arrayBuffer();
          return { blob: resolved, header: inspectRiffWav16kHeader(ab) };
        }
        const cfg = typeof resolved === 'object' && resolved !== null ? resolved : {};
        const wavBytes =
          cfg.wavBytes instanceof Uint8Array
            ? cfg.wavBytes
            : cfg.wavBytes instanceof ArrayBuffer
              ? new Uint8Array(cfg.wavBytes)
              : synthesize16kMonoWavBytes({
                  durationSeconds: cfg.durationSeconds,
                  frequencyHz: cfg.frequencyHz,
                  amplitude: cfg.amplitude,
                });
        const copy = new Uint8Array(wavBytes.byteLength);
        copy.set(wavBytes);
        const blob = new Blob([copy.buffer], { type: 'audio/wav' });
        return { blob, header: inspectRiffWav16kHeader(copy) };
      },
      cancel: () => undefined,
    };
  }

  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Trình duyệt hiện tại không hỗ trợ thu âm Web Audio.');
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
  });
  const tap = attachWebAudioLosslessWavTap(stream);
  if (!tap) {
    stream.getTracks().forEach(t => t.stop());
    throw new Error('Không khởi tạo được bộ thu PCM 16 kHz.');
  }

  const stopTracks = () => {
    stream.getTracks().forEach(t => t.stop());
  };

  return {
    stop: async () => {
      const wavBlob = tap.stopAndEncodeWav();
      stopTracks();
      if (!wavBlob) {
        throw new Error('Bản thu quá ngắn hoặc chưa có tiếng nói. Vui lòng đọc to và rõ hơn.');
      }
      const ab = await wavBlob.arrayBuffer();
      return { blob: wavBlob, header: inspectRiffWav16kHeader(ab) };
    },
    cancel: () => {
      tap.dispose();
      stopTracks();
    },
  };
}
