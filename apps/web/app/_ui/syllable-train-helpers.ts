import {
  analyzeVietnameseSyllable,
  analyzeVietnameseUtteranceAlignment,
  stripUnicodeFormatChars,
  type VietnameseTone,
} from '@speakup/contracts';

export type SyllableToneLabel = 'Ngang' | 'Huyền' | 'Sắc' | 'Hỏi' | 'Ngã' | 'Nặng';
export type SyllableFocusFeature =
  | 'L' | 'N' | 'TR' | 'CH' | 'S' | 'X' | 'R/D/GI' | 'NG/NGH' | 'C/K/Q' | 'HỎI/NGÃ'
  | '-N/-NG' | '-T/-C' | '-M/-P' | null;

export interface SyllableTrainCar {
  readonly index: number;
  readonly syllable: string;
  readonly toneLabel: SyllableToneLabel;
  readonly focusFeature: SyllableFocusFeature;
  readonly childMouthCue: string;
  readonly needsGentleFocus: boolean;
}

export const SYLLABLE_TRAIN_MAX_CARS = 8;
export const SYLLABLE_TRAIN_STEP_MS = 360;
export const SYLLABLE_TRAIN_MIN_STEP_MS = 360;
export const SYLLABLE_TRAIN_MAX_STEP_MS = 850;
export const SYLLABLE_TRAIN_BLEND_PLAYBACK_RATE = 0.82;
export const SYLLABLE_TRAIN_BLEND_CLOSE_TAIL_MS = 420;

const TONE_KEY_TO_LABEL: Readonly<Record<VietnameseTone, SyllableToneLabel>> = {
  ngang: 'Ngang', huyền: 'Huyền', sắc: 'Sắc', hỏi: 'Hỏi', ngã: 'Ngã', nặng: 'Nặng',
};
const FALLBACK_TONE_PATTERNS: ReadonlyArray<readonly [RegExp, VietnameseTone]> = [
  [/[áắấéếíóốớúứý]/u, 'sắc'], [/[àằầèềìòồờùừỳ]/u, 'huyền'], [/[ảẳẩẻểỉỏổởủửỷ]/u, 'hỏi'],
  [/[ãẵẫẽễĩõỗỡũữỹ]/u, 'ngã'], [/[ạặậẹệịọộợụựỵ]/u, 'nặng'],
];
const FALLBACK_INITIALS_ORDERED = [
  'ngh', 'ng', 'gh', 'gi', 'qu', 'ch', 'tr', 'th', 'kh', 'ph', 'nh',
  'đ', 'b', 'c', 'd', 'g', 'h', 'k', 'l', 'm', 'n', 'p', 'r', 's', 't', 'v', 'x',
] as const;

export function extractSyllableParts(rawToken: string): { initial: string; coda: string; tone: VietnameseTone } {
  const lower = rawToken.normalize('NFC').toLocaleLowerCase('vi-VN').trim();
  const parsed = analyzeVietnameseSyllable(lower);
  const tone = parsed.valid ? parsed.tone : (FALLBACK_TONE_PATTERNS.find(([rx]) => rx.test(lower))?.[1] ?? 'ngang');
  let initial = parsed.initial;
  if (!initial) {
    const nfdBase = lower.normalize('NFD').replace(/[\u0300-\u0303\u0309\u0323]/g, '').normalize('NFC');
    initial = FALLBACK_INITIALS_ORDERED.find(cand => nfdBase.startsWith(cand)) ?? '';
  }
  const coda = /(ch|ng|nh|c|m|n|p|t)$/u.exec(parsed.rhyme || lower.slice(initial.length))?.[1] ?? '';
  return { initial, coda, tone };
}

function resolveSyllableFocusFeature(
  parts: { initial: string; coda: string; tone: VietnameseTone },
  phonologicalPair?: string | null,
): SyllableFocusFeature {
  const normPair = (phonologicalPair ?? '').normalize('NFC').trim().toLocaleLowerCase('vi-VN');
  const { initial, coda, tone } = parts;
  if (normPair === 'l/n') return initial === 'l' ? 'L' : initial === 'n' ? 'N' : null;
  if (normPair === 'tr/ch') return initial === 'tr' ? 'TR' : initial === 'ch' ? 'CH' : null;
  if (normPair === 's/x') return initial === 's' ? 'S' : initial === 'x' ? 'X' : null;
  if (normPair === 'r/d/gi') return initial === 'r' || initial === 'd' || initial === 'gi' ? 'R/D/GI' : null;
  if (normPair === 'ng/ngh') return initial === 'ng' || initial === 'ngh' ? 'NG/NGH' : null;
  if (normPair === 'c/k/q') return initial === 'c' || initial === 'k' || initial === 'qu' ? 'C/K/Q' : null;
  if (normPair === 'hỏi/ngã') return tone === 'hỏi' || tone === 'ngã' ? 'HỎI/NGÃ' : null;
  if (normPair === '-n/-ng' || normPair === 'n/ng') return coda === 'n' || coda === 'ng' ? '-N/-NG' : null;
  if (normPair === '-t/-c' || normPair === 't/c') return coda === 't' || coda === 'c' ? '-T/-C' : null;
  if (normPair === '-m/-p' || normPair === 'm/p') return coda === 'm' || coda === 'p' ? '-M/-P' : null;
  if (normPair && normPair !== 'other') return null;
  if (initial === 'l') return 'L';
  if (initial === 'n') return 'N';
  if (initial === 'tr') return 'TR';
  if (initial === 'ch') return 'CH';
  if (initial === 's') return 'S';
  if (initial === 'x') return 'X';
  if (initial === 'r' || initial === 'd' || initial === 'gi') return 'R/D/GI';
  if (initial === 'ng' || initial === 'ngh') return 'NG/NGH';
  if (initial === 'c' || initial === 'k' || initial === 'qu') return 'C/K/Q';
  if (tone === 'hỏi' || tone === 'ngã') return 'HỎI/NGÃ';
  if (coda === 'n' || coda === 'ng') return '-N/-NG';
  if (coda === 't' || coda === 'c') return '-T/-C';
  if (coda === 'm' || coda === 'p') return '-M/-P';
  return null;
}

export function formatChildFocusFeatureBadge(syllable: string, focusFeature: SyllableFocusFeature): string | null {
  if (!focusFeature) return null;
  if (focusFeature === '-N/-NG' || focusFeature === '-T/-C' || focusFeature === '-M/-P') {
    const { coda } = extractSyllableParts(syllable);
    if (coda === 'n' || coda === 'ng' || coda === 't' || coda === 'c' || coda === 'm' || coda === 'p') {
      return `Đuôi âm ${coda.toUpperCase()}`;
    }
  }
  return `Âm ${focusFeature}`;
}

const TONE_MOUTH_CUES: Readonly<Record<SyllableToneLabel, string>> = {
  Sắc: 'Mở tươi khuôn miệng và nâng giọng vút sáng lên cao!',
  Huyền: 'Thả giọng xuôi nhẹ nhàng xuống như chiếc lá bay êm!',
  Hỏi: 'Hạ giọng trầm êm xuống rồi lượn nhẹ lên như cánh võng!',
  Ngã: 'Nâng giọng cao vui có nhịp ngân nảy nhẹ ở giữa tiếng!',
  Nặng: 'Hạ giọng trầm ấm và dứt gọn ở cuối tiếng nhé!',
  Ngang: 'Mở miệng tự nhiên, ngân giọng ngang đều như mặt hồ êm!',
};
const STATIC_FEATURE_CUES: Readonly<Record<'L' | 'N' | 'TR' | 'CH' | 'S' | 'X' | 'NG/NGH', string>> = {
  L: 'Đầu lưỡi nâng nhẹ chạm lợi trên rồi bật vui ra miệng!',
  N: 'Đầu lưỡi chạm lợi trên, ngân êm qua mũi nnn…',
  TR: 'Uốn nhẹ đầu lưỡi lên vòm miệng và tròn môi bật tiếng!',
  CH: 'Đặt đầu lưỡi gần răng cửa, mỉm cười nhẹ rồi bật gọn!',
  S: 'Uốn nhẹ đầu lưỡi lên vòm miệng cho làn gió mát lướt qua!',
  X: 'Khóe môi mỉm cười nhẹ, thổi làn hơi êm qua kẽ răng!',
  'NG/NGH': 'Ngân vang nhẹ từ gốc lưỡi rồi mở tròn miệng đón tiếng!',
};

function buildChildMouthCue(
  feature: SyllableFocusFeature,
  parts: { initial: string; coda: string; tone: VietnameseTone },
  toneLabel: SyllableToneLabel,
): string {
  if (!feature) return TONE_MOUTH_CUES[toneLabel];
  if (feature in STATIC_FEATURE_CUES) return STATIC_FEATURE_CUES[feature as keyof typeof STATIC_FEATURE_CUES];
  if (feature === 'R/D/GI') {
    return parts.initial === 'r'
      ? 'Nâng nhẹ đầu lưỡi lên gần vòm miệng cho đầu lưỡi rung êm nhé!'
      : 'Đặt đầu lưỡi thấp sau răng dưới, nâng mặt lưỡi đẩy hơi êm nhé!';
  }
  if (feature === 'C/K/Q') {
    return parts.initial === 'qu'
      ? 'Chúm tròn hai môi rồi mở tươi đón tiếng sáng rõ!'
      : 'Nâng nhẹ gốc lưỡi rồi bật hơi gọn gàng, sáng rõ!';
  }
  if (feature === 'HỎI/NGÃ') return parts.tone === 'ngã' ? TONE_MOUTH_CUES.Ngã : TONE_MOUTH_CUES.Hỏi;
  if (feature === '-N/-NG') {
    return parts.coda === 'n'
      ? 'Khép tiếng bằng đầu lưỡi chạm nhẹ lợi trên thật êm!'
      : 'Ngân vang cuối tiếng ở phía trong vòm miệng thật tròn!';
  }
  if (feature === '-T/-C') {
    return parts.coda === 't'
      ? 'Chạm nhanh đầu lưỡi lên lợi trên để khép gọn cuối tiếng!'
      : 'Khép gọn cuối tiếng ở gốc lưỡi thật dứt khoát!';
  }
  return parts.coda === 'm'
    ? 'Khép nhẹ hai môi và ngân êm qua mũi mmm ở cuối tiếng nhé!'
    : 'Khép gọn hai môi dứt khoát ở cuối tiếng, không ngân qua mũi nhé!';
}

export function decomposeTargetIntoSyllableCars(
  targetText: string,
  phonologicalPair?: string | null,
  observedTranscript?: string | null,
): SyllableTrainCar[] {
  if (typeof targetText !== 'string') return [];
  const cleaned = stripUnicodeFormatChars(targetText).normalize('NFC').replace(/[^\p{L}\p{N}\p{M}\s]+/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const tokens = cleaned.split(' ').filter(Boolean).slice(0, SYLLABLE_TRAIN_MAX_CARS);
  if (tokens.length === 0) return [];
  const hasObserved = typeof observedTranscript === 'string' && observedTranscript.trim().length > 0;
  const alignment = hasObserved
    ? analyzeVietnameseUtteranceAlignment(tokens.join(' '), observedTranscript, '4-6', null, { focusPair: phonologicalPair ?? null, strictTargetOnly: true })
    : null;
  return tokens.map((rawTok, index) => {
    const syllable = rawTok.normalize('NFC');
    const parts = extractSyllableParts(syllable);
    const toneLabel = TONE_KEY_TO_LABEL[parts.tone];
    const focusFeature = resolveSyllableFocusFeature(parts, phonologicalPair);
    const alignedSyl = alignment?.syllables[index];
    return {
      index, syllable, toneLabel, focusFeature,
      childMouthCue: buildChildMouthCue(focusFeature, parts, toneLabel),
      needsGentleFocus: Boolean(hasObserved && alignedSyl && alignedSyl.status !== 'EXACT'),
    };
  });
}

export function getToneContourSvgPath(toneLabel: SyllableToneLabel): { pathD: string; endX: number; endY: number; midSparkle?: { x: number; y: number } } {
  switch (toneLabel) {
    case 'Ngang': return { pathD: 'M 14 26 L 106 26', endX: 106, endY: 26 };
    case 'Sắc': return { pathD: 'M 14 38 Q 58 32, 106 12', endX: 106, endY: 12 };
    case 'Huyền': return { pathD: 'M 14 18 Q 58 28, 106 40', endX: 106, endY: 40 };
    case 'Hỏi': return { pathD: 'M 14 20 Q 54 46, 106 18', endX: 106, endY: 18 };
    case 'Ngã': return { pathD: 'M 14 30 Q 40 24, 54 30 T 106 11', endX: 106, endY: 11, midSparkle: { x: 56, y: 27 } };
    case 'Nặng': return { pathD: 'M 18 24 Q 52 38, 86 42', endX: 86, endY: 42 };
  }
}

export function playVietnameseToneWebAudioChime(toneLabel: SyllableToneLabel, existingCtx?: AudioContext | null): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  try {
    const ctx = existingCtx && existingCtx.state !== 'closed' ? existingCtx : new AudioCtx();
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.03);
    let stopSec = 0.33;
    if (toneLabel === 'Ngang') {
      osc.frequency.setValueAtTime(330, now); osc.frequency.linearRampToValueAtTime(330, now + 0.3); gain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    } else if (toneLabel === 'Sắc') {
      osc.frequency.setValueAtTime(305, now); osc.frequency.exponentialRampToValueAtTime(465, now + 0.3); gain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    } else if (toneLabel === 'Huyền') {
      osc.frequency.setValueAtTime(285, now); osc.frequency.exponentialRampToValueAtTime(212, now + 0.32); gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34); stopSec = 0.35;
    } else if (toneLabel === 'Hỏi') {
      osc.frequency.setValueAtTime(312, now); osc.frequency.exponentialRampToValueAtTime(218, now + 0.17); osc.frequency.exponentialRampToValueAtTime(356, now + 0.35); gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38); stopSec = 0.39;
    } else if (toneLabel === 'Ngã') {
      osc.frequency.setValueAtTime(320, now); osc.frequency.linearRampToValueAtTime(340, now + 0.13); osc.frequency.setValueAtTime(300, now + 0.16);
      osc.frequency.exponentialRampToValueAtTime(480, now + 0.35); gain.gain.linearRampToValueAtTime(0.025, now + 0.15); gain.gain.linearRampToValueAtTime(0.15, now + 0.2); gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38); stopSec = 0.39;
    } else {
      osc.frequency.setValueAtTime(250, now); osc.frequency.exponentialRampToValueAtTime(182, now + 0.19); gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22); stopSec = 0.23;
    }
    osc.connect(gain); gain.connect(ctx.destination); osc.start(now); osc.stop(now + stopSec);
    return ctx;
  } catch { return null; }
}

export function computeTrainBlendStepMs(
  audioDurationSec: number | null | undefined,
  carCount: number,
  playbackRate: number = SYLLABLE_TRAIN_BLEND_PLAYBACK_RATE,
): number {
  if (typeof audioDurationSec !== 'number' || !Number.isFinite(audioDurationSec) || audioDurationSec <= 0) return SYLLABLE_TRAIN_STEP_MS;
  const safeRate = Number.isFinite(playbackRate) && playbackRate > 0.2 ? playbackRate : SYLLABLE_TRAIN_BLEND_PLAYBACK_RATE;
  const rawStepMs = Math.round(((audioDurationSec / safeRate) * 1000) / Math.max(1, Math.trunc(carCount)));
  return Math.max(SYLLABLE_TRAIN_MIN_STEP_MS, Math.min(SYLLABLE_TRAIN_MAX_STEP_MS, rawStepMs));
}

export type SyllableTrainKeyboardAction = 'PREV_CAR' | 'NEXT_CAR' | 'PLAY_SLOW' | 'PLAY_NORMAL' | 'BLEND_ALL';

export function resolveSyllableTrainKeyAction(input: {
  readonly key: string; readonly ctrlKey?: boolean; readonly altKey?: boolean; readonly metaKey?: boolean;
  readonly repeat?: boolean; readonly defaultPrevented?: boolean; readonly target?: unknown;
}): SyllableTrainKeyboardAction | null {
  if (input.ctrlKey || input.altKey || input.metaKey || input.repeat || input.defaultPrevented) return null;
  const el = input.target as { tagName?: string; isContentEditable?: boolean } | null | undefined;
  const tag = typeof el?.tagName === 'string' ? el.tagName.toUpperCase() : '';
  if (el?.isContentEditable || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return null;
  if (input.key === 'ArrowLeft') return 'PREV_CAR';
  if (input.key === 'ArrowRight') return 'NEXT_CAR';
  if (input.key === 's' || input.key === 'S') return 'PLAY_SLOW';
  if (input.key === 'n' || input.key === 'N') return 'PLAY_NORMAL';
  if (input.key === 'b' || input.key === 'B') return 'BLEND_ALL';
  return null;
}
