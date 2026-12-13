import { inspectRiffWav16kHeader } from './wav-16k-recorder';

export type StudioWavQualityCode =
  | 'PASS' | 'INVALID_WAV' | 'TOO_SHORT' | 'TOO_LONG' | 'CLIPPING' | 'TOO_QUIET' | 'NO_SPEECH';

export interface WavQualityPrecheckResult {
  readonly ok: boolean;
  readonly code: StudioWavQualityCode;
  readonly labelVi: string;
  readonly durationSeconds: number;
  readonly rms: number;
  readonly peak: number;
  readonly clippedFrames: number;
  readonly activeSpeechSeconds: number;
}

export interface StudioOnnxVerifySummary {
  readonly ok: boolean;
  readonly transcript: string;
  readonly matchedTarget: boolean;
  readonly summaryVi: string;
}

const MIN_DURATION_SEC = 0.35;
const MAX_DURATION_SEC = 4.5;
const MIN_RMS_LOUDNESS = 0.018;
const CLIPPING_SAMPLE_ABS = 32440;
const SPEECH_WINDOW_FRAMES = 320;
const SPEECH_WINDOW_MIN_RMS = 0.015;
const MIN_ACTIVE_SPEECH_SEC = 0.16;

export function analyzeStudioWav16kQuality(
  raw: ArrayBuffer | Uint8Array,
): WavQualityPrecheckResult {
  const bytes = raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  const header = inspectRiffWav16kHeader(bytes);
  const make = (
    ok: boolean,
    code: StudioWavQualityCode,
    labelVi: string,
    stats = { rms: 0, peak: 0, clippedFrames: 0, activeSpeechSeconds: 0 },
  ): WavQualityPrecheckResult => ({
    ok, code, labelVi, durationSeconds: header.durationSeconds, ...stats,
  });

  if (!header.valid || header.frameCount <= 0) {
    return make(false, 'INVALID_WAV', 'Lưu ý: Tệp chưa đúng chuẩn PCM 16 kHz');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const totalFrames = header.frameCount;
  let sumSq = 0;
  let peakAbsInt = 0;
  let clippedFrames = 0;
  let activeWindows = 0;
  let winSq = 0;
  let winCount = 0;

  for (let i = 0; i < totalFrames; i += 1) {
    const sampleInt = view.getInt16(44 + i * 2, true);
    const absInt = Math.abs(sampleInt);
    if (absInt > peakAbsInt) peakAbsInt = absInt;
    if (absInt >= CLIPPING_SAMPLE_ABS) clippedFrames += 1;

    const norm = sampleInt / 32768;
    const sq = norm * norm;
    sumSq += sq;
    winSq += sq;
    winCount += 1;

    if (winCount === SPEECH_WINDOW_FRAMES) {
      if (Math.sqrt(winSq / winCount) >= SPEECH_WINDOW_MIN_RMS) activeWindows += 1;
      winSq = 0;
      winCount = 0;
    }
  }
  if (winCount > 0 && Math.sqrt(winSq / winCount) >= SPEECH_WINDOW_MIN_RMS) {
    activeWindows += 1;
  }

  const stats = {
    rms: Math.round(Math.sqrt(sumSq / totalFrames) * 10000) / 10000,
    peak: Math.round((peakAbsInt / 32768) * 10000) / 10000,
    clippedFrames,
    activeSpeechSeconds:
      Math.round(((activeWindows * SPEECH_WINDOW_FRAMES) / header.sampleRate) * 1000) / 1000,
  };

  if (header.durationSeconds < MIN_DURATION_SEC) {
    return make(false, 'TOO_SHORT', 'Lưu ý: Bản thu quá ngắn', stats);
  }
  if (header.durationSeconds > MAX_DURATION_SEC) {
    return make(false, 'TOO_LONG', 'Lưu ý: Bản thu quá dài (nên từ 0,35s đến 4,5s)', stats);
  }
  if (clippedFrames >= 6 || clippedFrames / totalFrames >= 0.002) {
    return make(false, 'CLIPPING', 'Lưu ý: Có hiện tượng vỡ tiếng', stats);
  }
  if (stats.rms < MIN_RMS_LOUDNESS) {
    return make(false, 'TOO_QUIET', 'Lưu ý: Âm lượng hơi nhỏ', stats);
  }
  if (stats.activeSpeechSeconds < MIN_ACTIVE_SPEECH_SEC) {
    return make(false, 'NO_SPEECH', 'Lưu ý: Chưa nhận rõ tiếng nói trong bản thu', stats);
  }
  return make(true, 'PASS', 'Đạt chuẩn phòng thu 16 kHz', stats);
}

export async function verifyStudioSampleWithOnnx(params: {
  readonly apiBaseUrl: string;
  readonly authToken?: string;
  readonly wavBlob: Blob;
  readonly targetText: string;
  readonly contrastText?: string;
  readonly fetchImpl?: typeof fetch;
}): Promise<StudioOnnxVerifySummary> {
  const fetcher = params.fetchImpl ?? fetch;
  const rootUrl = params.apiBaseUrl.trim().replace(/\/v1\/?$/, '');
  const headers: Record<string, string> = {
    'Content-Type': 'audio/wav',
    'X-Target-Text': encodeURIComponent(params.targetText.trim()),
    'X-Adult-Voice-Consent': 'confirmed',
  };
  if (params.contrastText?.trim()) {
    headers['X-Contrast-Text'] = encodeURIComponent(params.contrastText.trim());
  }
  if (params.authToken?.trim()) {
    headers.Authorization = `Bearer ${params.authToken.trim()}`;
  }
  const res = await fetcher(`${rootUrl}/voice-lab/transcribe`, {
    method: 'POST',
    headers,
    body: params.wavBlob,
  });
  if (!res.ok) throw new Error('Bộ kiểm tra khớp âm ONNX đang bận hoặc chưa kết nối.');
  const data = (await res.json()) as Record<string, unknown>;
  const transcript = String(data.normalizedTranscript ?? data.rawTranscript ?? '').trim();
  const cleanTarget = params.targetText.trim().toLocaleLowerCase('vi-VN');
  const matchedSide = typeof data.matchedSide === 'string' ? data.matchedSide : '';
  const matchedTarget =
    matchedSide === 'PRIMARY' || transcript.toLocaleLowerCase('vi-VN') === cleanTarget;
  return {
    ok: true,
    transcript,
    matchedTarget,
    summaryVi: matchedTarget
      ? `ONNX khớp từ mục tiêu "${params.targetText}" (nhận diện: "${transcript || params.targetText}").`
      : `ONNX nhận diện "${transcript || 'chưa rõ'}" (đối chiếu với "${params.targetText}").`,
  };
}
