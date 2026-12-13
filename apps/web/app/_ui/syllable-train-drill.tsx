'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  analyzeVietnameseSyllable,
  analyzeVietnameseUtteranceAlignment,
  stripUnicodeFormatChars,
  type InteractionModeType,
  type VietnameseTone,
} from '@speakup/contracts';
import { shouldHideTargetTextInChildMode } from '../components/ui-kit';
import { PopIcon } from './icons';
import { Sheet } from './pop-primitives';

export type SyllableToneLabel = 'Ngang' | 'Huyền' | 'Sắc' | 'Hỏi' | 'Ngã' | 'Nặng';

export type SyllableFocusFeature =
  | 'L'
  | 'N'
  | 'TR'
  | 'CH'
  | 'S'
  | 'X'
  | 'R/D/GI'
  | 'NG/NGH'
  | 'C/K/Q'
  | 'HỎI/NGÃ'
  | '-N/-NG'
  | '-T/-C'
  | '-M/-P'
  | null;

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

const TONE_KEY_TO_LABEL: Readonly<Record<VietnameseTone, SyllableToneLabel>> = {
  ngang: 'Ngang',
  huyền: 'Huyền',
  sắc: 'Sắc',
  hỏi: 'Hỏi',
  ngã: 'Ngã',
  nặng: 'Nặng',
};

const FALLBACK_HUYEN_RX = /[àằầèềìòồờùừỳ]/u;
const FALLBACK_SAC_RX = /[áắấéếíóốớúứý]/u;
const FALLBACK_HOI_RX = /[ảẳẩẻểỉỏổởủửỷ]/u;
const FALLBACK_NGA_RX = /[ãẵẫẽễĩõỗỡũữỹ]/u;
const FALLBACK_NANG_RX = /[ạặậẹệịọộợụựỵ]/u;

const FALLBACK_INITIALS_ORDERED = [
  'ngh',
  'ng',
  'gh',
  'gi',
  'qu',
  'ch',
  'tr',
  'th',
  'kh',
  'ph',
  'nh',
  'đ',
  'b',
  'c',
  'd',
  'g',
  'h',
  'k',
  'l',
  'm',
  'n',
  'p',
  'r',
  's',
  't',
  'v',
  'x',
] as const;

function detectToneFallback(lowerNfc: string): VietnameseTone {
  if (FALLBACK_SAC_RX.test(lowerNfc)) return 'sắc';
  if (FALLBACK_HUYEN_RX.test(lowerNfc)) return 'huyền';
  if (FALLBACK_HOI_RX.test(lowerNfc)) return 'hỏi';
  if (FALLBACK_NGA_RX.test(lowerNfc)) return 'ngã';
  if (FALLBACK_NANG_RX.test(lowerNfc)) return 'nặng';
  return 'ngang';
}

function extractSyllableParts(rawToken: string): {
  initial: string;
  coda: string;
  tone: VietnameseTone;
} {
  const lower = rawToken.normalize('NFC').toLocaleLowerCase('vi-VN').trim();
  const parsed = analyzeVietnameseSyllable(lower);
  const tone = parsed.valid ? parsed.tone : detectToneFallback(lower);

  let initial = parsed.initial;
  if (!initial) {
    const nfdBase = lower
      .normalize('NFD')
      .replace(/[\u0300-\u0303\u0309\u0323]/g, '')
      .normalize('NFC');
    for (const cand of FALLBACK_INITIALS_ORDERED) {
      if (nfdBase.startsWith(cand)) {
        initial = cand;
        break;
      }
    }
  }

  const rhymeSource = parsed.rhyme || lower.slice(initial.length);
  const codaMatch = /(ch|ng|nh|c|m|n|p|t)$/u.exec(rhymeSource);
  const coda = codaMatch?.[1] ?? '';

  return { initial, coda, tone };
}

const CANONICAL_CONTRAST_NORM_PAIRS = new Set([
  'l/n',
  'tr/ch',
  's/x',
  'r/d/gi',
  'ng/ngh',
  'c/k/q',
  'hỏi/ngã',
  'n/ng',
  '-n/-ng',
  't/c',
  '-t/-c',
  'm/p',
  '-m/-p',
]);

function resolveSyllableFocusFeature(
  parts: { initial: string; coda: string; tone: VietnameseTone },
  phonologicalPair?: string | null,
): SyllableFocusFeature {
  const normPair = (phonologicalPair ?? '').normalize('NFC').trim().toLocaleLowerCase('vi-VN');
  const { initial, coda, tone } = parts;

  if (CANONICAL_CONTRAST_NORM_PAIRS.has(normPair)) {
    if (normPair === 'l/n') {
      return initial === 'l' ? 'L' : initial === 'n' ? 'N' : null;
    }
    if (normPair === 'tr/ch') {
      return initial === 'tr' ? 'TR' : initial === 'ch' ? 'CH' : null;
    }
    if (normPair === 's/x') {
      return initial === 's' ? 'S' : initial === 'x' ? 'X' : null;
    }
    if (normPair === 'r/d/gi') {
      return initial === 'r' || initial === 'd' || initial === 'gi' ? 'R/D/GI' : null;
    }
    if (normPair === 'ng/ngh') {
      return initial === 'ng' || initial === 'ngh' ? 'NG/NGH' : null;
    }
    if (normPair === 'c/k/q') {
      return initial === 'c' || initial === 'k' || initial === 'qu' ? 'C/K/Q' : null;
    }
    if (normPair === 'hỏi/ngã') {
      return tone === 'hỏi' || tone === 'ngã' ? 'HỎI/NGÃ' : null;
    }
    if (normPair === '-n/-ng' || normPair === 'n/ng') {
      return coda === 'n' || coda === 'ng' ? '-N/-NG' : null;
    }
    if (normPair === '-t/-c' || normPair === 't/c') {
      return coda === 't' || coda === 'c' ? '-T/-C' : null;
    }
    if (normPair === '-m/-p' || normPair === 'm/p') {
      return coda === 'm' || coda === 'p' ? '-M/-P' : null;
    }
    return null;
  }

  if (!normPair || normPair === 'other') {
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
  }

  return null;
}

export function formatChildFocusFeatureBadge(
  syllable: string,
  focusFeature: SyllableFocusFeature,
): string | null {
  if (!focusFeature) return null;
  if (focusFeature === '-N/-NG' || focusFeature === '-T/-C' || focusFeature === '-M/-P') {
    const { coda } = extractSyllableParts(syllable);
    if (coda === 'n') return 'Đuôi âm N';
    if (coda === 'ng') return 'Đuôi âm NG';
    if (coda === 't') return 'Đuôi âm T';
    if (coda === 'c') return 'Đuôi âm C';
    if (coda === 'm') return 'Đuôi âm M';
    if (coda === 'p') return 'Đuôi âm P';
  }
  return `Âm ${focusFeature}`;
}

function buildChildMouthCue(
  feature: SyllableFocusFeature,
  parts: { initial: string; coda: string; tone: VietnameseTone },
  toneLabel: SyllableToneLabel,
): string {
  switch (feature) {
    case 'L':
      return 'Đầu lưỡi nâng nhẹ chạm lợi trên rồi bật vui ra miệng!';
    case 'N':
      return 'Đầu lưỡi chạm lợi trên, ngân êm qua mũi nnn…';
    case 'TR':
      return 'Uốn nhẹ đầu lưỡi lên vòm miệng và tròn môi bật tiếng!';
    case 'CH':
      return 'Đặt đầu lưỡi gần răng cửa, mỉm cười nhẹ rồi bật gọn!';
    case 'S':
      return 'Uốn nhẹ đầu lưỡi lên vòm miệng cho làn gió mát lướt qua!';
    case 'X':
      return 'Khóe môi mỉm cười nhẹ, thổi làn hơi êm qua kẽ răng!';
    case 'R/D/GI':
      return parts.initial === 'r'
        ? 'Nâng nhẹ đầu lưỡi lên gần vòm miệng cho đầu lưỡi rung êm nhé!'
        : 'Đặt đầu lưỡi thấp sau răng dưới, nâng mặt lưỡi đẩy hơi êm nhé!';
    case 'NG/NGH':
      return 'Ngân vang nhẹ từ gốc lưỡi rồi mở tròn miệng đón tiếng!';
    case 'C/K/Q':
      return parts.initial === 'qu'
        ? 'Chúm tròn hai môi rồi mở tươi đón tiếng sáng rõ!'
        : 'Nâng nhẹ gốc lưỡi rồi bật hơi gọn gàng, sáng rõ!';
    case 'HỎI/NGÃ':
      return parts.tone === 'ngã'
        ? 'Nâng giọng cao vui có nhịp ngân nảy nhẹ ở giữa tiếng!'
        : 'Hạ giọng trầm êm xuống rồi lượn nhẹ lên như cánh võng!';
    case '-N/-NG':
      return parts.coda === 'n'
        ? 'Khép tiếng bằng đầu lưỡi chạm nhẹ lợi trên thật êm!'
        : 'Ngân vang cuối tiếng ở phía trong vòm miệng thật tròn!';
    case '-T/-C':
      return parts.coda === 't'
        ? 'Chạm nhanh đầu lưỡi lên lợi trên để khép gọn cuối tiếng!'
        : 'Khép gọn cuối tiếng ở gốc lưỡi thật dứt khoát!';
    case '-M/-P':
      return parts.coda === 'm'
        ? 'Khép nhẹ hai môi và ngân êm qua mũi mmm ở cuối tiếng nhé!'
        : 'Khép gọn hai môi dứt khoát ở cuối tiếng, không ngân qua mũi nhé!';
    case null:
      switch (toneLabel) {
        case 'Sắc':
          return 'Mở tươi khuôn miệng và nâng giọng vút sáng lên cao!';
        case 'Huyền':
          return 'Thả giọng xuôi nhẹ nhàng xuống như chiếc lá bay êm!';
        case 'Hỏi':
          return 'Hạ giọng trầm êm xuống rồi lượn nhẹ lên như cánh võng!';
        case 'Ngã':
          return 'Nâng giọng cao vui có nhịp ngân nảy nhẹ ở giữa tiếng!';
        case 'Nặng':
          return 'Hạ giọng trầm ấm và dứt gọn ở cuối tiếng nhé!';
        case 'Ngang':
        default:
          return 'Mở miệng tự nhiên, ngân giọng ngang đều như mặt hồ êm!';
      }
  }
}

export function decomposeTargetIntoSyllableCars(
  targetText: string,
  phonologicalPair?: string | null,
  observedTranscript?: string | null,
): SyllableTrainCar[] {
  if (typeof targetText !== 'string') return [];

  const cleaned = stripUnicodeFormatChars(targetText)
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}\p{M}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return [];

  const tokens = cleaned.split(' ').filter(Boolean).slice(0, SYLLABLE_TRAIN_MAX_CARS);
  if (tokens.length === 0) return [];

  const hasObserved =
    typeof observedTranscript === 'string' && observedTranscript.trim().length > 0;
  const alignment = hasObserved
    ? analyzeVietnameseUtteranceAlignment(
        tokens.join(' '),
        observedTranscript,
        '4-6',
        null,
        {
          focusPair: phonologicalPair ?? null,
          strictTargetOnly: true,
        },
      )
    : null;

  return tokens.map((rawTok, index) => {
    const syllable = rawTok.normalize('NFC');
    const parts = extractSyllableParts(syllable);
    const toneLabel = TONE_KEY_TO_LABEL[parts.tone];
    const focusFeature = resolveSyllableFocusFeature(parts, phonologicalPair);
    const childMouthCue = buildChildMouthCue(focusFeature, parts, toneLabel);
    const alignedSyl = alignment?.syllables[index];
    const needsGentleFocus = Boolean(hasObserved && alignedSyl && alignedSyl.status !== 'EXACT');

    return {
      index,
      syllable,
      toneLabel,
      focusFeature,
      childMouthCue,
      needsGentleFocus,
    };
  });
}

function getToneContourSvgPath(toneLabel: SyllableToneLabel): {
  pathD: string;
  endX: number;
  endY: number;
  midSparkle?: { x: number; y: number };
} {
  switch (toneLabel) {
    case 'Ngang':
      return { pathD: 'M 14 26 L 106 26', endX: 106, endY: 26 };
    case 'Sắc':
      return { pathD: 'M 14 38 Q 58 32, 106 12', endX: 106, endY: 12 };
    case 'Huyền':
      return { pathD: 'M 14 18 Q 58 28, 106 40', endX: 106, endY: 40 };
    case 'Hỏi':
      return { pathD: 'M 14 20 Q 54 46, 106 18', endX: 106, endY: 18 };
    case 'Ngã':
      return {
        pathD: 'M 14 30 Q 40 24, 54 30 T 106 11',
        endX: 106,
        endY: 11,
        midSparkle: { x: 56, y: 27 },
      };
    case 'Nặng':
      return { pathD: 'M 18 24 Q 52 38, 86 42', endX: 86, endY: 42 };
  }
}

export function playVietnameseToneWebAudioChime(
  toneLabel: SyllableToneLabel,
  existingCtx?: AudioContext | null,
): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  try {
    const ctx = existingCtx && existingCtx.state !== 'closed' ? existingCtx : new AudioCtx();
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => undefined);
    }
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14, now + 0.03);

    switch (toneLabel) {
      case 'Ngang':
        osc.frequency.setValueAtTime(330, now);
        osc.frequency.linearRampToValueAtTime(330, now + 0.3);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.33);
        break;
      case 'Sắc':
        osc.frequency.setValueAtTime(305, now);
        osc.frequency.exponentialRampToValueAtTime(465, now + 0.3);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.33);
        break;
      case 'Huyền':
        osc.frequency.setValueAtTime(285, now);
        osc.frequency.exponentialRampToValueAtTime(212, now + 0.32);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.35);
        break;
      case 'Hỏi':
        osc.frequency.setValueAtTime(312, now);
        osc.frequency.exponentialRampToValueAtTime(218, now + 0.17);
        osc.frequency.exponentialRampToValueAtTime(356, now + 0.35);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.39);
        break;
      case 'Ngã':
        osc.frequency.setValueAtTime(320, now);
        osc.frequency.linearRampToValueAtTime(340, now + 0.13);
        osc.frequency.setValueAtTime(300, now + 0.16);
        osc.frequency.exponentialRampToValueAtTime(480, now + 0.35);
        gain.gain.linearRampToValueAtTime(0.025, now + 0.15);
        gain.gain.linearRampToValueAtTime(0.15, now + 0.2);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.39);
        break;
      case 'Nặng':
        osc.frequency.setValueAtTime(250, now);
        osc.frequency.exponentialRampToValueAtTime(182, now + 0.19);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.23);
        break;
    }
    return ctx;
  } catch {
    return null;
  }
}

export interface SyllableTrainMicroDrillProps {
  targetText: string;
  interactionMode?: InteractionModeType;
  phonologicalPair?: string | null;
  observedTranscript?: string | null;
  modelAudioUrl?: string | null;
  stage?: string;
  feedbackCode?: string | null;
  disabled?: boolean;
  defaultOpen?: boolean;
  onBeforeOpen?: () => void;
}

export function SyllableTrainMicroDrill({
  targetText,
  interactionMode = 'LISTEN_REPEAT',
  phonologicalPair = null,
  observedTranscript = null,
  modelAudioUrl = null,
  stage = 'IDLE',
  feedbackCode = null,
  disabled = false,
  defaultOpen = false,
  onBeforeOpen,
}: SyllableTrainMicroDrillProps) {
  const hideTarget = shouldHideTargetTextInChildMode(interactionMode);
  const cars = useMemo(
    () => (hideTarget ? [] : decomposeTargetIntoSyllableCars(targetText, phonologicalPair, observedTranscript)),
    [hideTarget, observedTranscript, phonologicalPair, targetText],
  );

  const firstFocusIndex = useMemo(() => {
    const idx = cars.findIndex(car => car.needsGentleFocus);
    return idx >= 0 ? idx : 0;
  }, [cars]);

  const [sheetOpen, setSheetOpen] = useState<boolean>(defaultOpen);
  const [selectedCarIndex, setSelectedCarIndex] = useState<number>(firstFocusIndex);
  const [blendingIndex, setBlendingIndex] = useState<number | null>(null);
  const [playingModelSpeed, setPlayingModelSpeed] = useState<'slow' | 'normal' | 'blend' | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const htmlAudioRef = useRef<HTMLAudioElement | null>(null);
  const timersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const mountedRef = useRef<boolean>(true);

  const clearPlaybackAndTimers = useCallback(() => {
    for (const timer of timersRef.current) {
      clearTimeout(timer);
    }
    timersRef.current = [];
    if (htmlAudioRef.current) {
      htmlAudioRef.current.onended = null;
      htmlAudioRef.current.onerror = null;
      htmlAudioRef.current.pause();
      htmlAudioRef.current = null;
    }
    if (mountedRef.current) {
      setBlendingIndex(null);
      setPlayingModelSpeed(null);
    }
  }, []);

  useEffect(() => {
    setSelectedCarIndex(firstFocusIndex);
  }, [firstFocusIndex, targetText]);

  useEffect(() => {
    if (stage === 'RECORDING') {
      clearPlaybackAndTimers();
      setSheetOpen(false);
    }
  }, [clearPlaybackAndTimers, stage]);

  useEffect(() => {
    mountedRef.current = true;
    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.hidden) {
        clearPlaybackAndTimers();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibility);
    }
    return () => {
      mountedRef.current = false;
      clearPlaybackAndTimers();
      if (audioCtxRef.current) {
        const ctx = audioCtxRef.current;
        audioCtxRef.current = null;
        void ctx.close().catch(() => undefined);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibility);
      }
    };
  }, [clearPlaybackAndTimers]);

  const handleOpenSheet = useCallback(() => {
    if (disabled) return;
    onBeforeOpen?.();
    clearPlaybackAndTimers();
    setSelectedCarIndex(firstFocusIndex);
    setSheetOpen(true);
  }, [clearPlaybackAndTimers, disabled, firstFocusIndex, onBeforeOpen]);

  const handleCloseSheet = useCallback(() => {
    clearPlaybackAndTimers();
    setSheetOpen(false);
  }, [clearPlaybackAndTimers]);

  const handleSelectCar = useCallback(
    (car: SyllableTrainCar) => {
      clearPlaybackAndTimers();
      setSelectedCarIndex(car.index);
      audioCtxRef.current = playVietnameseToneWebAudioChime(car.toneLabel, audioCtxRef.current);
    },
    [clearPlaybackAndTimers],
  );

  const playModelAudioAtRate = useCallback(
    (rate: number, mode: 'slow' | 'normal' | 'blend', fallbackTone: SyllableToneLabel) => {
      if (modelAudioUrl && typeof Audio !== 'undefined') {
        try {
          const clip = new Audio(modelAudioUrl);
          clip.defaultPlaybackRate = rate;
          clip.playbackRate = rate;
          htmlAudioRef.current = clip;
          setPlayingModelSpeed(mode);
          const settle = () => {
            if (htmlAudioRef.current === clip) {
              htmlAudioRef.current = null;
            }
            if (mountedRef.current && mode !== 'blend') {
              setPlayingModelSpeed(null);
            }
          };
          clip.onended = settle;
          clip.onerror = settle;
          void clip.play().catch(() => {
            audioCtxRef.current = playVietnameseToneWebAudioChime(fallbackTone, audioCtxRef.current);
            settle();
          });
          return;
        } catch {
          // Fall back to gentle WebAudio chime below
        }
      }
      audioCtxRef.current = playVietnameseToneWebAudioChime(fallbackTone, audioCtxRef.current);
    },
    [modelAudioUrl],
  );

  const handleBlendWholeTrain = useCallback(() => {
    if (cars.length === 0) return;
    clearPlaybackAndTimers();
    setPlayingModelSpeed('blend');

    if (modelAudioUrl && typeof Audio !== 'undefined') {
      playModelAudioAtRate(0.82, 'blend', cars[0]!.toneLabel);
    }

    cars.forEach((car, idx) => {
      const timer = setTimeout(() => {
        if (!mountedRef.current) return;
        setBlendingIndex(car.index);
        setSelectedCarIndex(car.index);
        if (!modelAudioUrl || typeof Audio === 'undefined') {
          audioCtxRef.current = playVietnameseToneWebAudioChime(car.toneLabel, audioCtxRef.current);
        }
      }, idx * SYLLABLE_TRAIN_STEP_MS);
      timersRef.current.push(timer);
    });

    const finishTimer = setTimeout(() => {
      if (!mountedRef.current) return;
      clearPlaybackAndTimers();
      setSheetOpen(false);
    }, cars.length * SYLLABLE_TRAIN_STEP_MS + 260);
    timersRef.current.push(finishTimer);
  }, [cars, clearPlaybackAndTimers, modelAudioUrl, playModelAudioAtRate]);

  if (hideTarget || cars.length < 2) {
    return null;
  }

  const safeSelectedCar = cars[selectedCarIndex] ?? cars[0]!;
  const toneContour = getToneContourSvgPath(safeSelectedCar.toneLabel);
  const shouldPulseWarmGold = stage === 'FEEDBACK' && feedbackCode !== 'TARGET_MATCHED';
  const triggerLabel =
    cars.length <= 3 ? `Tách ${cars.length} tiếng` : `Đoàn tàu ${cars.length} tiếng`;

  return (
    <>
      <button
        type="button"
        className={
          shouldPulseWarmGold
            ? 'chip-btn syllable-train-open-pill syllable-train-open-pulse'
            : 'chip-btn syllable-train-open-pill'
        }
        disabled={disabled}
        onClick={handleOpenSheet}
        data-testid="child.practice.syllable-train-open"
      >
        <PopIcon name="layers" size={15} />
        <span>{triggerLabel}</span>
      </button>

      <Sheet
        open={sheetOpen}
        onClose={handleCloseSheet}
        title="Đoàn Tàu Tách Tiếng"
        subtitle="Chạm từng toa để nghe giai điệu thanh & xem gợi ý miệng, rồi nghe mẫu ghép cả từ nhé"
        side="right"
        testId="syllable-train.sheet"
      >
        <div className="syllable-train-sheet-body">
          <div
            className="syllable-train-track-scroll"
            role="group"
            aria-label="Đoàn tàu tách từng tiếng tiếng Việt"
          >
            <div className="syllable-train-track-row">
              <div className="syllable-train-locomotive" aria-hidden="true">
                <svg viewBox="0 0 88 76" className="syllable-train-loco-svg">
                  <rect
                    x="10"
                    y="28"
                    width="66"
                    height="32"
                    rx="10"
                    fill="#0f766e"
                    stroke="#134e4a"
                    strokeWidth="2"
                  />
                  <rect
                    x="14"
                    y="14"
                    width="32"
                    height="20"
                    rx="6"
                    fill="#14b8a6"
                    stroke="#134e4a"
                    strokeWidth="2"
                  />
                  <rect x="20" y="18" width="20" height="11" rx="3" fill="#fef9c3" />
                  <rect
                    x="56"
                    y="14"
                    width="11"
                    height="15"
                    rx="3"
                    fill="#f59e0b"
                    stroke="#78350f"
                    strokeWidth="1.8"
                  />
                  <circle cx="62" cy="8" r="4" fill="#fde68a" opacity="0.85" />
                  <circle cx="26" cy="62" r="9" fill="#334155" stroke="#fde047" strokeWidth="2.2" />
                  <circle cx="58" cy="62" r="9" fill="#334155" stroke="#fde047" strokeWidth="2.2" />
                  <line x1="76" y1="45" x2="87" y2="45" stroke="#78350f" strokeWidth="3.2" />
                </svg>
                <span className="syllable-train-loco-tag">Đầu tàu</span>
              </div>

              {cars.map(car => {
                const isSelected = car.index === safeSelectedCar.index;
                const isBlendingNow = blendingIndex === car.index;
                const lanternLit = isSelected || isBlendingNow || car.needsGentleFocus;
                return (
                  <button
                    key={`${car.index}-${car.syllable}`}
                    type="button"
                    aria-pressed={isSelected}
                    data-testid={`syllable-train.car-${car.index}`}
                    data-needs-focus={car.needsGentleFocus ? 'true' : 'false'}
                    className={
                      isSelected
                        ? car.needsGentleFocus
                          ? 'syllable-train-car syllable-train-car-active syllable-train-car-focus'
                          : 'syllable-train-car syllable-train-car-active'
                        : car.needsGentleFocus
                          ? 'syllable-train-car syllable-train-car-focus'
                          : 'syllable-train-car'
                    }
                    onClick={() => handleSelectCar(car)}
                  >
                    <svg
                      viewBox="0 0 84 26"
                      className="syllable-train-lantern-svg"
                      aria-hidden="true"
                    >
                      <line x1="0" y1="22" x2="84" y2="22" stroke="#94a3b8" strokeWidth="2" />
                      <circle
                        cx="42"
                        cy="11"
                        r={lanternLit ? '8' : '5.5'}
                        fill={lanternLit ? '#fde047' : '#e2e8f0'}
                        stroke={lanternLit ? '#d97706' : '#94a3b8'}
                        strokeWidth="1.8"
                      />
                    </svg>
                    <span className="syllable-train-car-step">{`Toa ${car.index + 1}`}</span>
                    <strong className="syllable-train-car-word">{car.syllable}</strong>
                    <span className="syllable-train-car-tone">{`Thanh ${car.toneLabel}`}</span>
                    {car.needsGentleFocus && (
                      <span className="syllable-train-focus-pill">Chạm nghe kỹ</span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div
            className="syllable-train-inspector"
            data-testid="syllable-train.inspector"
            role="region"
            aria-label={`Chi tiết toa số ${safeSelectedCar.index + 1}`}
          >
            <div className="syllable-train-inspector-top">
              <div className="syllable-train-hero-word-box">
                <span className="syllable-train-hero-kicker">
                  {`Toa ${safeSelectedCar.index + 1} / ${cars.length}`}
                </span>
                <strong
                  className="syllable-train-hero-word"
                  data-testid="syllable-train.active-syllable"
                >
                  {safeSelectedCar.syllable}
                </strong>
                <div className="syllable-train-badges">
                  <span className="badge badge-done">{`Thanh ${safeSelectedCar.toneLabel}`}</span>
                  {safeSelectedCar.focusFeature && (
                    <span className="badge badge-info">
                      {formatChildFocusFeatureBadge(
                        safeSelectedCar.syllable,
                        safeSelectedCar.focusFeature,
                      )}
                    </span>
                  )}
                </div>
              </div>

              <div className="syllable-train-contour-box">
                <span className="syllable-train-contour-label">Đường lượn thanh điệu</span>
                <svg
                  viewBox="0 0 120 52"
                  className="syllable-train-contour-svg"
                  role="img"
                  aria-label={`Đường lượn thanh ${safeSelectedCar.toneLabel}`}
                  data-testid="syllable-train.tone-curve"
                >
                  <rect
                    x="2"
                    y="2"
                    width="116"
                    height="48"
                    rx="10"
                    fill="#fffbeb"
                    stroke="#fde68a"
                    strokeWidth="1.5"
                  />
                  <line
                    x1="12"
                    y1="26"
                    x2="108"
                    y2="26"
                    stroke="#cbd5e1"
                    strokeWidth="1"
                    strokeDasharray="4 3"
                  />
                  <path
                    d={toneContour.pathD}
                    fill="none"
                    stroke="#0f766e"
                    strokeWidth="3.5"
                    strokeLinecap="round"
                  />
                  {toneContour.midSparkle && (
                    <circle
                      cx={toneContour.midSparkle.x}
                      cy={toneContour.midSparkle.y}
                      r="3.8"
                      fill="#f59e0b"
                    />
                  )}
                  <circle
                    cx={toneContour.endX}
                    cy={toneContour.endY}
                    r="5"
                    fill="#facc15"
                    stroke="#0f766e"
                    strokeWidth="2"
                  />
                </svg>
              </div>
            </div>

            <p className="syllable-train-mouth-cue" data-testid="syllable-train.mouth-cue">
              <PopIcon name="sparkles" size={16} />
              <span>{safeSelectedCar.childMouthCue}</span>
            </p>
          </div>

          <div className="syllable-train-actions">
            <div className="syllable-train-audio-row">
              <button
                type="button"
                className={
                  playingModelSpeed === 'slow'
                    ? 'secondary syllable-train-speed-btn active'
                    : 'secondary syllable-train-speed-btn'
                }
                onClick={() => {
                  clearPlaybackAndTimers();
                  playModelAudioAtRate(0.78, 'slow', safeSelectedCar.toneLabel);
                }}
                data-testid="syllable-train.play-slow"
              >
                <PopIcon name="turtle" size={16} />
                <span>Nghe chậm cả từ</span>
              </button>

              <button
                type="button"
                className={
                  playingModelSpeed === 'normal'
                    ? 'secondary syllable-train-speed-btn active'
                    : 'secondary syllable-train-speed-btn'
                }
                onClick={() => {
                  clearPlaybackAndTimers();
                  playModelAudioAtRate(1.0, 'normal', safeSelectedCar.toneLabel);
                }}
                data-testid="syllable-train.play-normal"
              >
                <PopIcon name="volume-wave" size={16} />
                <span>Nghe chuẩn cả từ</span>
              </button>
            </div>

            <button
              type="button"
              className="pop-btn pop-btn-primary syllable-train-blend-btn"
              disabled={playingModelSpeed === 'blend'}
              onClick={handleBlendWholeTrain}
              data-testid="syllable-train.blend-all"
            >
              <PopIcon name="play" size={18} />
              <span>
                {playingModelSpeed === 'blend'
                  ? 'Đang ghép từng toa tàu…'
                  : 'Ghép cả đoàn tàu'}
              </span>
            </button>
          </div>
        </div>
      </Sheet>
    </>
  );
}
