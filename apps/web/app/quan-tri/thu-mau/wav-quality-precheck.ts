import {
  VoiceSampleResponse,
  canonicalizeVietnameseTextOrthography,
  type VoiceSampleResponseType,
} from '@speakup/contracts';
import { inspectRiffWav16kHeader } from './wav-16k-recorder';
import { formatStudioReadingKindVi } from './word-pairs-catalog';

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

export const MAX_STUDIO_SESSION_CLIPS = 32;

export interface StudioSessionRecordedTake {
  readonly sampleId: string;
  readonly speakerId: string;
  readonly pairId: string;
  readonly word: string;
  readonly foilWord: string;
  readonly pairGroup: string;
  readonly kind: string;
  readonly expectedSpoken: string;
  readonly contrastSpoken: string;
  readonly wavBlob: Blob;
}

export interface StudioBatchOnnxItemResult {
  readonly sampleId: string;
  readonly speakerId: string;
  readonly pairId: string;
  readonly word: string;
  readonly kind: string;
  readonly expectedSpoken: string;
  readonly transcript: string;
  readonly consistent: boolean;
  readonly detailVi: string;
}

export interface StudioBatchOnnxAuditSummary {
  readonly totalChecked: number;
  readonly consistentCount: number;
  readonly flaggedCount: number;
  readonly summaryVi: string;
  readonly items: readonly StudioBatchOnnxItemResult[];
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

  if (
    !header.valid ||
    header.frameCount <= 0 ||
    header.dataOffset < 44 ||
    header.dataOffset + header.frameCount * 2 > bytes.byteLength
  ) {
    return make(false, 'INVALID_WAV', 'Lưu ý: Tệp chưa đúng chuẩn PCM 16 kHz');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const totalFrames = header.frameCount;
  const pcmBaseOffset = header.dataOffset;
  let sumSq = 0;
  let peakAbsInt = 0;
  let clippedFrames = 0;
  let activeWindows = 0;
  let winSq = 0;
  let winCount = 0;

  for (let i = 0; i < totalFrames; i += 1) {
    const sampleInt = view.getInt16(pcmBaseOffset + i * 2, true);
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
  const canonicalTarget = canonicalizeVietnameseTextOrthography(params.targetText.trim());
  const canonicalContrast = params.contrastText?.trim()
    ? canonicalizeVietnameseTextOrthography(params.contrastText.trim())
    : '';
  const headers: Record<string, string> = {
    'Content-Type': 'audio/wav',
    'X-Target-Text': encodeURIComponent(canonicalTarget),
    'X-Adult-Voice-Consent': 'confirmed',
  };
  if (canonicalContrast) {
    headers['X-Contrast-Text'] = encodeURIComponent(canonicalContrast);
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
  const canonicalTranscript = canonicalizeVietnameseTextOrthography(transcript);
  const cleanTarget = canonicalTarget.toLocaleLowerCase('vi-VN');
  const matchedSide = typeof data.matchedSide === 'string' ? data.matchedSide : '';
  const matchedTarget =
    matchedSide === 'PRIMARY' || canonicalTranscript.toLocaleLowerCase('vi-VN') === cleanTarget;
  return {
    ok: true,
    transcript,
    matchedTarget,
    summaryVi: matchedTarget
      ? `ONNX khớp từ mục tiêu "${canonicalTarget}" (nhận diện: "${canonicalTranscript || canonicalTarget}").`
      : `ONNX nhận diện "${canonicalTranscript || 'chưa rõ'}" (đối chiếu với "${canonicalTarget}").`,
  };
}

export function buildStudioSessionTake(params: {
  readonly sampleId: string;
  readonly speakerId: string;
  readonly pairId: string;
  readonly targetWord: string;
  readonly foilWord: string;
  readonly pairGroup: string;
  readonly kind: string;
  readonly wavBlob: Blob;
}): StudioSessionRecordedTake {
  const isDung = params.kind === 'dung';
  return {
    sampleId: params.sampleId,
    speakerId: params.speakerId,
    pairId: params.pairId,
    word: params.targetWord,
    foilWord: params.foilWord,
    pairGroup: params.pairGroup,
    kind: params.kind,
    expectedSpoken: isDung ? params.targetWord : params.foilWord,
    contrastSpoken: isDung ? params.foilWord : params.targetWord,
    wavBlob: params.wavBlob,
  };
}

export function appendStudioSessionTake(
  existing: readonly StudioSessionRecordedTake[],
  nextTake: StudioSessionRecordedTake,
  maxEntries: number = MAX_STUDIO_SESSION_CLIPS,
): StudioSessionRecordedTake[] {
  const limit = Math.max(1, Math.trunc(maxEntries));
  const filtered = existing.filter(item => item.sampleId !== nextTake.sampleId);
  const combined = [...filtered, nextTake];
  return combined.length > limit ? combined.slice(combined.length - limit) : combined;
}

export async function runStudioBatchOnnxAudit(params: {
  readonly apiBaseUrl: string;
  readonly authToken?: string;
  readonly takes: readonly StudioSessionRecordedTake[];
  readonly fetchImpl?: typeof fetch;
}): Promise<StudioBatchOnnxAuditSummary> {
  const items: StudioBatchOnnxItemResult[] = [];
  let consistentCount = 0;

  for (const take of params.takes) {
    try {
      const checked = await verifyStudioSampleWithOnnx({
        apiBaseUrl: params.apiBaseUrl,
        authToken: params.authToken,
        wavBlob: take.wavBlob,
        targetText: take.expectedSpoken,
        contrastText: take.contrastSpoken,
        fetchImpl: params.fetchImpl,
      });
      if (checked.matchedTarget) {
        consistentCount += 1;
        items.push({
          sampleId: take.sampleId,
          speakerId: take.speakerId,
          pairId: take.pairId,
          word: take.word,
          kind: take.kind,
          expectedSpoken: take.expectedSpoken,
          transcript: checked.transcript,
          consistent: true,
          detailVi: `Khớp nhãn «${take.expectedSpoken}»`,
        });
      } else {
        const heard = checked.transcript || 'chưa rõ';
        items.push({
          sampleId: take.sampleId,
          speakerId: take.speakerId,
          pairId: take.pairId,
          word: take.word,
          kind: take.kind,
          expectedSpoken: take.expectedSpoken,
          transcript: checked.transcript,
          consistent: false,
          detailVi: `Nghe thành «${heard}» thay vì «${take.expectedSpoken}» (${formatStudioReadingKindVi(take.kind)})`,
        });
      }
    } catch {
      items.push({
        sampleId: take.sampleId,
        speakerId: take.speakerId,
        pairId: take.pairId,
        word: take.word,
        kind: take.kind,
        expectedSpoken: take.expectedSpoken,
        transcript: '',
        consistent: false,
        detailVi: 'Chưa kết nối được bộ kiểm tra ONNX cho mẫu này',
      });
    }
  }

  const totalChecked = items.length;
  const flaggedCount = totalChecked - consistentCount;
  const summaryVi =
    totalChecked === 0
      ? 'Chưa có mẫu thu nào trong phiên hiện tại để hậu kiểm ONNX.'
      : flaggedCount === 0
        ? `Đã hậu kiểm ONNX ${totalChecked}/${totalChecked} mẫu trong phiên: tất cả khớp nhãn đọc, sẵn sàng xuất 60/20/20.`
        : `Đã hậu kiểm ONNX ${totalChecked} mẫu trong phiên: ${consistentCount} mẫu khớp nhãn · ${flaggedCount} mẫu cần rà soát lại trước khi xuất.`;

  return { totalChecked, consistentCount, flaggedCount, summaryVi, items };
}

export async function uploadStudioRecordedSample(params: {
  readonly apiBaseUrl: string;
  readonly authToken: string;
  readonly speakerId: string;
  readonly word: string;
  readonly pairGroup: string;
  readonly kind: string;
  readonly wavBlob: Blob;
}): Promise<VoiceSampleResponseType> {
  const createRes = await fetch(`${params.apiBaseUrl}/admin/voice-samples`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${params.authToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      speakerId: params.speakerId.trim(),
      word: params.word,
      pairGroup: params.pairGroup,
      kind: params.kind,
      consentConfirmed: true,
    }),
  });
  if (!createRes.ok) throw new Error('Không tạo được bản ghi siêu dữ liệu mẫu giọng.');
  const created = VoiceSampleResponse.parse(await createRes.json());
  const uploadRes = await fetch(`${params.apiBaseUrl}/admin/voice-samples/${created.id}/audio`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${params.authToken}`, 'Content-Type': 'audio/wav' },
    body: params.wavBlob,
  });
  if (!uploadRes.ok) throw new Error('Tải tệp WAV 16 kHz lên kho mẫu chưa thành công.');
  return VoiceSampleResponse.parse(await uploadRes.json());
}
