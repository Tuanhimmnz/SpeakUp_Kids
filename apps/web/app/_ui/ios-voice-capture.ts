'use client';

import {
  PronunciationScoreResponse,
  type LearnerProfileType,
  type PronunciationScoreResponseType,
  type PronunciationVerdictType,
} from '@speakup/contracts';
import {
  attachWebAudioLosslessWavTap,
  encodeFloat32ChunksToWavBlob,
  type WebAudioLosslessWavTap,
} from '../components/speech-games/voice-turn-recorder';
import {
  canBrowserCaptureMicrophoneAudio,
  createIosSafeMediaRecorder,
  createUnlockedAudioContextInGesture,
  encodeAsciiJsonHeaderArray,
  ensureAudioContextRunning,
  requestAndStopMediaRecorder,
  requestIosMicrophoneStreamInGesture,
  resolveRecordedBlobMimeType,
  safeCloseAudioContext,
  startMediaRecorderWithTimeslice,
  stopMediaStreamTracks,
  tryDecodeMediaBlobTo16kWav,
} from './ios-safe-audio';
import { resumeSharedMediaAudioContext } from './voice-visualizer';

export interface ActiveIosOneShotCapture {
  stop: () => void;
  abort: () => void;
  readonly stream: MediaStream;
}

export interface StartIosOneShotCaptureOptions {
  readonly constraints?: MediaTrackConstraints | boolean;
  readonly preOpenedStream?: MediaStream | Promise<MediaStream> | null;
  readonly micOpenTimeoutMs?: number;
  readonly preferredBitrate?: number;
  readonly timesliceMs?: number;
  readonly maxDurationMs?: number;
  readonly isStillCurrent?: () => boolean;
  readonly onFinalized: (result: { blob: Blob; mimeType: string; elapsedMs: number }) => void;
  readonly onAborted?: () => void;
}

/**
 * Unified 3-tier iOS Safari / Chrome iOS / WKWebView one-shot audio capture:
 * 1. Invokes `navigator.mediaDevices.getUserMedia` synchronously on line 1 inside the user tap
 *    gesture BEFORE any `AudioContext` construction, `await`, or network request.
 * 2. Unlocks native-rate WebAudio in the same synchronous gesture tick.
 * 3. Captures lossless 16 kHz mono PCM16 WAV via `attachWebAudioLosslessWavTap` (works even when
 *    `typeof MediaRecorder === 'undefined'`), paired with `MediaRecorder` + `decodeAudioData` WAV.
 */
export async function startIosOneShotAudioCapture(
  options: StartIosOneShotCaptureOptions,
): Promise<ActiveIosOneShotCapture | null> {
  if (!options.preOpenedStream && !canBrowserCaptureMicrophoneAudio()) {
    throw new Error('MIC_UNSUPPORTED');
  }

  const pendingStreamPromise: Promise<MediaStream> = options.preOpenedStream
    ? Promise.resolve(options.preOpenedStream)
    : requestIosMicrophoneStreamInGesture(
        options.constraints ?? {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        options.micOpenTimeoutMs ? { timeoutMs: options.micOpenTimeoutMs } : undefined,
      );

  resumeSharedMediaAudioContext();
  const gestureCtx = createUnlockedAudioContextInGesture();

  let stream: MediaStream | null = null;
  try {
    stream = await pendingStreamPromise;
    if (options.isStillCurrent && !options.isStillCurrent()) {
      safeCloseAudioContext(gestureCtx);
      stopMediaStreamTracks(stream);
      return null;
    }
    await ensureAudioContextRunning(gestureCtx);
    if (options.isStillCurrent && !options.isStillCurrent()) {
      safeCloseAudioContext(gestureCtx);
      stopMediaStreamTracks(stream);
      return null;
    }

    const createdRec = createIosSafeMediaRecorder(stream, options.preferredBitrate ?? 96000);
    const recorder = createdRec?.recorder ?? null;
    const negotiatedMime = createdRec?.negotiatedMimeType ?? '';
    const wavTap: WebAudioLosslessWavTap | null = attachWebAudioLosslessWavTap(stream, {
      unlockedAudioContext: gestureCtx,
      enableAnalyserFallback: !recorder,
    });

    if (!recorder && !wavTap) {
      safeCloseAudioContext(gestureCtx);
      stopMediaStreamTracks(stream);
      throw new Error('CODEC_UNSUPPORTED');
    }

    const activeStream = stream;
    const chunks: Blob[] = [];
    const startedAtMs = Date.now();
    let settled = false;
    let aborted = false;
    let autoStopTimer: ReturnType<typeof setTimeout> | null = null;

    const clearTimer = () => {
      if (autoStopTimer !== null) {
        clearTimeout(autoStopTimer);
        autoStopTimer = null;
      }
    };

    const finalizeCapture = async () => {
      if (settled) return;
      settled = true;
      clearTimer();
      stopMediaStreamTracks(activeStream);
      if (aborted || (options.isStillCurrent && !options.isStillCurrent())) {
        wavTap?.dispose();
        options.onAborted?.();
        return;
      }
      const elapsedMs = Math.max(0, Date.now() - startedAtMs);
      const losslessWav = wavTap?.stopAndEncodeWav({ allowQuietOrShort: !recorder }) ?? null;
      const fallbackMime = resolveRecordedBlobMimeType(recorder, chunks, negotiatedMime);
      let finalBlob: Blob;
      if (losslessWav && losslessWav.size > 44) {
        finalBlob = losslessWav;
      } else {
        const rawBlob = new Blob(chunks, { type: fallbackMime });
        const decodedWav = await tryDecodeMediaBlobTo16kWav(
          rawBlob,
          encodeFloat32ChunksToWavBlob,
        );
        finalBlob = decodedWav && decodedWav.size > 44 ? decodedWav : rawBlob;
      }
      if (options.isStillCurrent && !options.isStillCurrent()) {
        return;
      }
      options.onFinalized({
        blob: finalBlob,
        mimeType: finalBlob.type || fallbackMime,
        elapsedMs,
      });
    };

    const stop = () => {
      if (settled) return;
      clearTimer();
      if (recorder) {
        if (recorder.state === 'recording') {
          requestAndStopMediaRecorder(recorder);
        } else {
          void finalizeCapture();
        }
      } else {
        void finalizeCapture();
      }
    };

    const abort = () => {
      if (settled) return;
      aborted = true;
      clearTimer();
      wavTap?.dispose();
      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        if (recorder.state === 'recording') {
          try {
            recorder.stop();
          } catch {
            // Ignore stop race on abort.
          }
        }
      }
      settled = true;
      stopMediaStreamTracks(activeStream);
      options.onAborted?.();
    };

    if (recorder) {
      recorder.ondataavailable = ev => {
        if (!aborted && ev.data && ev.data.size > 0) {
          chunks.push(ev.data);
        }
      };
      recorder.onerror = () => {
        stop();
      };
      recorder.onstop = () => {
        void finalizeCapture();
      };
      startMediaRecorderWithTimeslice(recorder, options.timesliceMs ?? 200);
    }

    if (options.maxDurationMs && options.maxDurationMs > 0) {
      autoStopTimer = setTimeout(() => {
        stop();
      }, options.maxDurationMs);
    }

    return {
      stop,
      abort,
      stream: activeStream,
    };
  } catch (err) {
    safeCloseAudioContext(gestureCtx);
    stopMediaStreamTracks(stream);
    throw err;
  }
}

export async function scoreGuestLessonAudioViaVoiceLab(params: {
  readonly apiUrl: string;
  readonly audioBlob: Blob;
  readonly targetText: string;
  readonly minimalPairText?: string | null;
  readonly authToken?: string;
  readonly learnerProfile: LearnerProfileType;
  readonly buildFallbackScore: (
    targetText: string,
    verdict: PronunciationVerdictType,
    profile: LearnerProfileType,
  ) => PronunciationScoreResponseType;
  readonly fetchImpl?: typeof fetch;
}): Promise<
  | { readonly ok: true; readonly data: PronunciationScoreResponseType }
  | { readonly ok: false; readonly retryMessage: string }
> {
  const fetcher = params.fetchImpl ?? fetch;
  const voiceLabBase = (params.apiUrl || '/v1').trim().replace(/\/v1\/?$/, '');
  const cleanContrast = (params.minimalPairText ?? '').trim();
  const candidates = cleanContrast
    ? [params.targetText, cleanContrast]
    : [params.targetText];
  const headers: Record<string, string> = {
    'Content-Type': params.audioBlob.type || 'audio/wav',
    'X-Adult-Voice-Consent': 'confirmed',
    'X-Target-Text': encodeURIComponent(params.targetText),
    'X-Candidates': encodeAsciiJsonHeaderArray(candidates),
    'X-Prefer-Calibrated-Onnx': '1',
  };
  if (cleanContrast) {
    headers['X-Contrast-Text'] = encodeURIComponent(cleanContrast);
  }
  const cleanAuth = (params.authToken ?? '').trim();
  if (cleanAuth) {
    headers.Authorization = `Bearer ${cleanAuth}`;
  }
  try {
    const res = await fetcher(`${voiceLabBase}/voice-lab/transcribe`, {
      method: 'POST',
      headers,
      body: params.audioBlob,
    });
    if (!res.ok) {
      return {
        ok: false,
        retryMessage:
          'Chưa nhận rõ bản thu vừa rồi do kết nối bận. Bạn nghỉ một nhịp rồi bấm thu lại nhé!',
      };
    }
    const body = (await res.json().catch(() => ({}))) as {
      speechDetected?: boolean;
      overallVerdict?: string | null;
      verdict?: string | null;
      focusVerdict?: string | null;
      matchedSide?: string | null;
      pronunciationScore?: unknown;
      evaluation?: { targetMatched?: boolean; contrastMatched?: boolean };
    };
    const directParsed = PronunciationScoreResponse.safeParse(body.pronunciationScore ?? body);
    if (directParsed.success) {
      return { ok: true, data: directParsed.data };
    }
    const rawOverall = String(body.overallVerdict ?? body.verdict ?? '').toUpperCase();
    const verdict: PronunciationVerdictType =
      rawOverall === 'CONFUSED' ||
      body.focusVerdict === 'FOIL_HEARD' ||
      body.matchedSide === 'CONTRAST' ||
      body.evaluation?.contrastMatched
        ? 'CONFUSED'
        : rawOverall === 'CORRECT' ||
            body.focusVerdict === 'TARGET_HEARD' ||
            body.matchedSide === 'TARGET' ||
            body.evaluation?.targetMatched
          ? 'CORRECT'
          : 'UNCLEAR';
    return {
      ok: true,
      data: params.buildFallbackScore(params.targetText, verdict, params.learnerProfile),
    };
  } catch {
    return {
      ok: false,
      retryMessage:
        'Chưa kết nối được máy chủ nghe giọng lúc này. Bạn nghỉ một nhịp rồi bấm thu lại nhé!',
    };
  }
}
