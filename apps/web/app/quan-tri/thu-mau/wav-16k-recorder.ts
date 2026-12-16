'use client';

import {
  acquireIosSafeMicStream,
  canBrowserCaptureMicrophoneAudio,
  createIosSafeMediaRecorder,
  createUnlockedAudioContextInGesture,
  ensureAudioContextRunning,
  requestAndStopMediaRecorder,
  resolveRecordedBlobMimeType,
  safeCloseAudioContext,
  startMediaRecorderWithTimeslice,
  stopMediaStreamTracks,
  tryDecodeMediaBlobTo16kWav,
} from '../../_ui/ios-safe-audio';
import { resumeSharedMediaAudioContext } from '../../_ui/voice-visualizer';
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
  readonly dataOffset: number;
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
 * Verifies that an ArrayBuffer or Uint8Array is a valid 16,000 Hz, 1-channel, 16-bit PCM RIFF WAV,
 * traversing RIFF subchunks (supporting JUNK, odd-padded LIST, and 16/18/40-byte fmt chunks).
 */
export function inspectRiffWav16kHeader(raw: ArrayBuffer | Uint8Array): Wav16kHeaderSummary {
  const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  const invalid = (
    sampleRate = 0,
    channels = 0,
    bitsPerSample = 0,
    audioFormat = 0,
  ): Wav16kHeaderSummary => ({
    valid: false,
    sampleRate,
    channels,
    bitsPerSample,
    audioFormat,
    frameCount: 0,
    durationSeconds: 0,
    byteSize: bytes.byteLength,
    dataOffset: 0,
  });

  if (bytes.byteLength < 44) {
    return invalid();
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const readTag = (off: number) =>
    String.fromCharCode(
      bytes[off] ?? 0,
      bytes[off + 1] ?? 0,
      bytes[off + 2] ?? 0,
      bytes[off + 3] ?? 0,
    );
  if (readTag(0) !== 'RIFF' || readTag(8) !== 'WAVE') {
    return invalid();
  }

  const riffSize = view.getUint32(4, true);
  const riffEnd = 8 + riffSize;
  if (riffSize < 36 || riffEnd > bytes.byteLength || bytes.byteLength - riffEnd > 64) {
    return invalid();
  }

  let seenFmt = false;
  let seenData = false;
  let audioFormat = 0;
  let channels = 0;
  let sampleRate = 0;
  let byteRate = 0;
  let blockAlign = 0;
  let bitsPerSample = 0;
  let dataSize = 0;
  let dataOffset = 0;
  let nonAudioBytes = 0;

  let offset = 12;
  while (offset < riffEnd) {
    if (offset + 8 > riffEnd) {
      return invalid(sampleRate, channels, bitsPerSample, audioFormat);
    }
    const chunkId = readTag(offset);
    const chunkSize = view.getUint32(offset + 4, true);
    const chunkDataStart = offset + 8;
    const chunkDataEnd = chunkDataStart + chunkSize;
    const pad = (chunkSize & 1) === 1 && chunkDataEnd < riffEnd ? 1 : 0;
    const nextOffset = chunkDataEnd + pad;
    if (chunkDataEnd > riffEnd || nextOffset > riffEnd) {
      return invalid(sampleRate, channels, bitsPerSample, audioFormat);
    }

    if (chunkId === 'fmt ') {
      if (seenFmt || seenData) {
        return invalid(sampleRate, channels, bitsPerSample, audioFormat);
      }
      if (chunkSize !== 16 && chunkSize !== 18 && chunkSize !== 40) {
        return invalid();
      }
      nonAudioBytes += 8 + chunkSize + pad;
      if (nonAudioBytes > 65_536) {
        return invalid(sampleRate, channels, bitsPerSample, audioFormat);
      }
      audioFormat = view.getUint16(chunkDataStart, true);
      channels = view.getUint16(chunkDataStart + 2, true);
      sampleRate = view.getUint32(chunkDataStart + 4, true);
      byteRate = view.getUint32(chunkDataStart + 8, true);
      blockAlign = view.getUint16(chunkDataStart + 12, true);
      bitsPerSample = view.getUint16(chunkDataStart + 14, true);
      seenFmt = true;
    } else if (chunkId === 'data') {
      if (seenData || !seenFmt) {
        return invalid(sampleRate, channels, bitsPerSample, audioFormat);
      }
      dataSize = chunkSize;
      dataOffset = chunkDataStart;
      seenData = true;
    } else {
      nonAudioBytes += 8 + chunkSize + pad;
      if (nonAudioBytes > 65_536) {
        return invalid(sampleRate, channels, bitsPerSample, audioFormat);
      }
    }

    offset = nextOffset;
  }

  const valid =
    seenFmt &&
    seenData &&
    audioFormat === 1 &&
    channels === 1 &&
    sampleRate === 16000 &&
    bitsPerSample === 16 &&
    blockAlign === 2 &&
    byteRate === 32000 &&
    dataSize > 0 &&
    (dataSize & 1) === 0 &&
    dataOffset >= 44 &&
    dataOffset + dataSize <= riffEnd;

  if (!valid) {
    return invalid(sampleRate, channels, bitsPerSample, audioFormat);
  }

  const frameCount = dataSize / 2;
  const durationSeconds = Math.round((frameCount / sampleRate) * 1000) / 1000;

  return {
    valid: true,
    sampleRate,
    channels,
    bitsPerSample,
    audioFormat,
    frameCount,
    durationSeconds,
    byteSize: bytes.byteLength,
    dataOffset,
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

  if (!canBrowserCaptureMicrophoneAudio()) {
    throw new Error('Trình duyệt hiện tại không hỗ trợ thu âm Web Audio.');
  }
  const pendingStream = acquireIosSafeMicStream({
    channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false,
  });
  resumeSharedMediaAudioContext();
  const gestureCtx = createUnlockedAudioContextInGesture();
  let stream: MediaStream;
  try {
    stream = await pendingStream;
  } catch (err) {
    safeCloseAudioContext(gestureCtx);
    throw err;
  }
  await ensureAudioContextRunning(gestureCtx);
  const createdRec = createIosSafeMediaRecorder(stream, 96000);
  const recorder = createdRec?.recorder ?? null;
  const negotiatedMime = createdRec?.negotiatedMimeType ?? '';
  const recChunks: Blob[] = [];
  if (recorder) {
    recorder.ondataavailable = ev => { if (ev.data && ev.data.size > 0) recChunks.push(ev.data); };
    startMediaRecorderWithTimeslice(recorder, 200);
  }
  const tap = attachWebAudioLosslessWavTap(stream, { unlockedAudioContext: gestureCtx, enableAnalyserFallback: true });
  if (!tap && !recorder) { safeCloseAudioContext(gestureCtx); stopMediaStreamTracks(stream); throw new Error('Không khởi tạo được bộ thu PCM 16 kHz.'); }
  const stopTracks = () => { stopMediaStreamTracks(stream); };
  return {
    stop: async () => {
      let wavBlob = tap?.stopAndEncodeWav({ allowQuietOrShort: !recorder }) ?? null;
      if (recorder && recorder.state !== 'inactive') {
        await new Promise<void>(resolve => {
          const timer = setTimeout(resolve, 350);
          recorder.onstop = () => { clearTimeout(timer); resolve(); };
          requestAndStopMediaRecorder(recorder);
        });
      }
      stopTracks();
      if (!wavBlob && recChunks.length > 0) {
        const mime = resolveRecordedBlobMimeType(recorder, recChunks, negotiatedMime);
        wavBlob = await tryDecodeMediaBlobTo16kWav(new Blob(recChunks, { type: mime }), encodeFloat32ChunksToWavBlob);
      }
      if (!wavBlob) throw new Error('Bản thu quá ngắn hoặc chưa có tiếng nói. Vui lòng đọc to và rõ hơn.');
      return { blob: wavBlob, header: inspectRiffWav16kHeader(await wavBlob.arrayBuffer()) };
    },
    cancel: () => {
      tap?.dispose();
      if (recorder && recorder.state !== 'inactive') {
        recorder.ondataavailable = null; recorder.onstop = null;
        try { recorder.stop(); } catch { /* ignore */ }
      }
      stopTracks();
    },
  };
}
