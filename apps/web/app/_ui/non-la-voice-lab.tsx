'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  CURRICULUM_STAGE_META,
  analyzeVietnameseSyllable,
  analyzeVietnameseUtteranceAlignment,
  buildVietnamesePhonologicalCompanionHint,
  computeEncouragingAiScore,
  deriveCodaMinimalFoil,
  deriveLnMinimalFoil,
  formatVietnameseG2pUnitDisplay,
  normalizeVietnameseText,
  sanitizeObservedTranscriptForCompanion,
  selectCompanionDisplayTips,
  type CurriculumStageType,
  type SyllableAlignmentStatus,
  type VietnameseTone,
} from '@speakup/contracts';
import { resolveApiBaseUrl } from './api-url';
import { preloadAudioUrls } from './audio-preloader';
import { PopIcon } from './icons';
import { VietnameseToneExplorer, configureCrossOriginSampleAudio } from './kinetic-primitives';
import { MascotChichSvg } from './mascot-chich-svg';
import { resolveMediaHref } from './media-url';
import { SagittalVocalTractCoach } from './sagittal-vocal-tract-coach';

const MouthGymWarmup = dynamic(() =>
  import('./mouth-gym-warmup').then(m => m.MouthGymWarmup),
);
import {
  SAMPLE_PLAYBACK_ERROR_MESSAGE,
  createSamplePlaybackController,
  type SamplePlaybackController,
} from './sample-playback-guard';
import {
  getAppSession,
  subscribeMemorySession,
} from './session-store';
import { describeVietnamesePhonetics } from './vietnamese-voice-catalog';
import { LiveAudioSpectrum, resumeSharedMediaAudioContext } from './voice-visualizer';
import {
  acquireIosSafeMicStream,
  canBrowserCaptureMicrophoneAudio,
  createUnlockedAudioContextInGesture,
  ensureAudioContextRunning,
  pickIosSafeRecorderMimeType,
  requestAndStopMediaRecorder,
  resolveRecordedBlobMimeType,
  safeCloseAudioContext,
  startMediaRecorderWithTimeslice,
  stopMediaStreamTracks,
  tryDecodeMediaBlobTo16kWav,
} from './ios-safe-audio';
import {
  attachWebAudioLosslessWavTap,
  encodeFloat32ChunksToWavBlob,
  type WebAudioLosslessWavTap,
} from '../components/speech-games/voice-turn-recorder';

const DEFAULT_API_URL = resolveApiBaseUrl(process.env.NEXT_PUBLIC_API_URL);

const VOICE_LAB_LEADING_CLASSIFIERS: ReadonlySet<string> = new Set([
  'cái',
  'con',
  'quả',
  'chiếc',
  'cây',
  'bông',
  'cơn',
  'đàn',
  'trái',
  'đôi',
]);

const VOICE_LAB_RHYME_PARTS_RX = /^([aăâeêioôơuưy]{1,3})(ch|ng|nh|c|m|n|p|t|)$/u;

const VOICE_LAB_VOWEL_TONE_TABLE: Readonly<
  Record<string, Readonly<Record<VietnameseTone, string>>>
> = {
  a: { ngang: 'a', huyền: 'à', sắc: 'á', hỏi: 'ả', ngã: 'ã', nặng: 'ạ' },
  ă: { ngang: 'ă', huyền: 'ằ', sắc: 'ắ', hỏi: 'ẳ', ngã: 'ẵ', nặng: 'ặ' },
  â: { ngang: 'â', huyền: 'ầ', sắc: 'ấ', hỏi: 'ẩ', ngã: 'ẫ', nặng: 'ậ' },
  e: { ngang: 'e', huyền: 'è', sắc: 'é', hỏi: 'ẻ', ngã: 'ẽ', nặng: 'ẹ' },
  ê: { ngang: 'ê', huyền: 'ề', sắc: 'ế', hỏi: 'ể', ngã: 'ễ', nặng: 'ệ' },
  i: { ngang: 'i', huyền: 'ì', sắc: 'í', hỏi: 'ỉ', ngã: 'ĩ', nặng: 'ị' },
  o: { ngang: 'o', huyền: 'ò', sắc: 'ó', hỏi: 'ỏ', ngã: 'õ', nặng: 'ọ' },
  ô: { ngang: 'ô', huyền: 'ồ', sắc: 'ố', hỏi: 'ổ', ngã: 'ỗ', nặng: 'ộ' },
  ơ: { ngang: 'ơ', huyền: 'ờ', sắc: 'ớ', hỏi: 'ở', ngã: 'ỡ', nặng: 'ợ' },
  u: { ngang: 'u', huyền: 'ù', sắc: 'ú', hỏi: 'ủ', ngã: 'ũ', nặng: 'ụ' },
  ư: { ngang: 'ư', huyền: 'ừ', sắc: 'ứ', hỏi: 'ử', ngã: 'ữ', nặng: 'ự' },
  y: { ngang: 'y', huyền: 'ỳ', sắc: 'ý', hỏi: 'ỷ', ngã: 'ỹ', nặng: 'ỵ' },
};

const VOICE_LAB_CHAR_TO_BASE_TONE = (() => {
  const map = new Map<string, { base: string; tone: VietnameseTone }>();
  for (const [base, tones] of Object.entries(VOICE_LAB_VOWEL_TONE_TABLE)) {
    for (const [tone, ch] of Object.entries(tones) as Array<[VietnameseTone, string]>) {
      map.set(ch, { base, tone });
    }
  }
  return map;
})();

function tokenizeVoiceLabCleanWords(raw: string): string[] {
  return normalizeVietnameseText(raw)
    .toLocaleLowerCase('vi-VN')
    .replace(/[^\p{L}\p{N}\p{M}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

function swapVoiceLabHoiNgaTone(word: string, initialLen: number): string | null {
  const chars = Array.from(word);
  for (let idx = initialLen; idx < chars.length; idx += 1) {
    const info = VOICE_LAB_CHAR_TO_BASE_TONE.get(chars[idx]!);
    if (info && (info.tone === 'hỏi' || info.tone === 'ngã')) {
      const targetTone: VietnameseTone = info.tone === 'hỏi' ? 'ngã' : 'hỏi';
      const candidateChars = [...chars];
      candidateChars[idx] = VOICE_LAB_VOWEL_TONE_TABLE[info.base]![targetTone];
      const candidate = candidateChars.join('').normalize('NFC');
      const swappedSyl = analyzeVietnameseSyllable(candidate);
      if (candidate !== word && swappedSyl.valid && swappedSyl.tone === targetTone) {
        return candidate;
      }
    }
  }
  return null;
}

function deriveVoiceLabMinimalFoilAtIndices(
  words: readonly string[],
  indices: readonly number[],
): string | null {
  const cleanJoined = words.join(' ');
  const initialSwaps: Readonly<Record<string, readonly string[]>> = {
    l: ['n'],
    n: ['l'],
    tr: ['ch'],
    ch: ['tr'],
    s: ['x'],
    x: ['s'],
    r: ['d', 'gi'],
    d: ['r', 'gi'],
    gi: ['d', 'r'],
  };

  for (const i of indices) {
    const w = words[i]!;
    const syl = analyzeVietnameseSyllable(w);
    if (!syl.valid) continue;
    const alts = initialSwaps[syl.initial];
    if (!alts) continue;
    for (const alt of alts) {
      const stems =
        syl.initial === 'gi' ? [w.slice(2), w.slice(1)] : [w.slice(syl.initial.length)];
      for (const stem of stems) {
        if (!stem) continue;
        const candidateWord = (alt + stem).normalize('NFC');
        if (candidateWord !== w && analyzeVietnameseSyllable(candidateWord).valid) {
          const foilWords = [...words];
          foilWords[i] = candidateWord;
          const joined = foilWords.join(' ');
          if (joined.length <= 120 && joined !== cleanJoined) {
            return joined;
          }
        }
      }
    }
  }

  for (const i of indices) {
    const w = words[i]!;
    const syl = analyzeVietnameseSyllable(w);
    if (!syl.valid || (syl.tone !== 'hỏi' && syl.tone !== 'ngã')) continue;
    const initialPrefixLen = syl.initial === 'gi' && w.length <= 2 ? 1 : syl.initial.length;
    const toneSwapped = swapVoiceLabHoiNgaTone(w, initialPrefixLen);
    if (toneSwapped) {
      const foilWords = [...words];
      foilWords[i] = toneSwapped;
      const joined = foilWords.join(' ');
      if (joined.length <= 120 && joined !== cleanJoined) {
        return joined;
      }
    }
  }

  for (const i of indices) {
    const w = words[i]!;
    const codaFoil = deriveCodaMinimalFoil(w);
    if (codaFoil?.foilText && codaFoil.foilText !== w) {
      const foilWords = [...words];
      foilWords[i] = codaFoil.foilText;
      const joined = foilWords.join(' ');
      if (joined.length <= 120 && joined !== cleanJoined) {
        return joined;
      }
    }
  }

  const velarInitialSwaps: Readonly<Record<string, readonly string[]>> = {
    ngh: ['nh'],
    ng: ['nh'],
    c: ['t'],
    k: ['t'],
    qu: ['t', 'c'],
  };
  for (const i of indices) {
    const w = words[i]!;
    const syl = analyzeVietnameseSyllable(w);
    if (!syl.valid) continue;
    const alts = velarInitialSwaps[syl.initial];
    if (!alts) continue;
    const stem = w.slice(syl.initial.length);
    if (!stem) continue;
    for (const alt of alts) {
      const candidateWord = (alt + stem).normalize('NFC');
      if (candidateWord !== w && analyzeVietnameseSyllable(candidateWord).valid) {
        const foilWords = [...words];
        foilWords[i] = candidateWord;
        const joined = foilWords.join(' ');
        if (joined.length <= 120 && joined !== cleanJoined) {
          return joined;
        }
      }
    }
  }

  return null;
}

export function deriveVoiceLabPreviewMinimalFoil(targetText: string): string {
  const cleanTarget = normalizeVietnameseText(targetText);
  if (!cleanTarget || cleanTarget.length > 120) return '';
  const words = tokenizeVoiceLabCleanWords(cleanTarget);
  if (words.length === 0) return '';

  const hasLeadingClassifier =
    words.length > 1 && VOICE_LAB_LEADING_CLASSIFIERS.has(words[0]!);
  if (hasLeadingClassifier) {
    const tailText = words.slice(1).join(' ');
    const tailLn = deriveLnMinimalFoil(tailText, null);
    if (tailLn?.foilText && tailLn.foilText !== tailText) {
      const candidate = `${words[0]} ${tailLn.foilText}`;
      if (candidate.length <= 120) return candidate;
    }
    const contentIndices: number[] = [];
    for (let i = 1; i < words.length; i += 1) {
      contentIndices.push(i);
    }
    const contentHit = deriveVoiceLabMinimalFoilAtIndices(words, contentIndices);
    if (contentHit) return contentHit;
    return deriveVoiceLabMinimalFoilAtIndices(words, [0]) ?? '';
  }

  const lnFoil = deriveLnMinimalFoil(cleanTarget, null);
  if (
    lnFoil?.foilText &&
    lnFoil.foilText.length <= 120 &&
    lnFoil.foilText.toLocaleLowerCase('vi-VN') !== words.join(' ')
  ) {
    return lnFoil.foilText;
  }

  const allIndices = words.map((_, idx) => idx);
  return deriveVoiceLabMinimalFoilAtIndices(words, allIndices) ?? '';
}

export function detectVoiceLabCustomPhonologicalPair(
  targetText: string,
  contrastText?: string | null,
): VoiceLabContrastGroupKey | null {
  const targetWords = tokenizeVoiceLabCleanWords(targetText);
  if (targetWords.length === 0) return null;

  if (contrastText && contrastText.trim()) {
    const foilWords = tokenizeVoiceLabCleanWords(contrastText);
    if (foilWords.length === targetWords.length) {
      for (let i = 0; i < targetWords.length; i += 1) {
        const a = analyzeVietnameseSyllable(targetWords[i]!);
        const b = analyzeVietnameseSyllable(foilWords[i]!);
        if (!a.valid || !b.valid || a.normalized === b.normalized) continue;
        if (a.initial !== b.initial) {
          if ((a.initial === 'l' && b.initial === 'n') || (a.initial === 'n' && b.initial === 'l')) {
            return 'l/n';
          }
          if (
            (a.initial === 'tr' && b.initial === 'ch') ||
            (a.initial === 'ch' && b.initial === 'tr')
          ) {
            return 'tr/ch';
          }
          if ((a.initial === 's' && b.initial === 'x') || (a.initial === 'x' && b.initial === 's')) {
            return 's/x';
          }
          const rdg = new Set(['r', 'd', 'gi']);
          if (rdg.has(a.initial) && rdg.has(b.initial)) {
            return 'r/d/gi';
          }
          const ngSet = new Set(['ng', 'ngh']);
          if (ngSet.has(a.initial) && ngSet.has(b.initial)) {
            return 'ng/ngh';
          }
          const ckqSet = new Set(['c', 'k', 'qu']);
          if (ckqSet.has(a.initial) && ckqSet.has(b.initial)) {
            return 'c/k/q';
          }
        }
        if (
          a.initial === b.initial &&
          a.rhyme === b.rhyme &&
          ((a.tone === 'hỏi' && b.tone === 'ngã') || (a.tone === 'ngã' && b.tone === 'hỏi'))
        ) {
          return 'hỏi/ngã';
        }
        const ra = VOICE_LAB_RHYME_PARTS_RX.exec(a.rhyme);
        const rb = VOICE_LAB_RHYME_PARTS_RX.exec(b.rhyme);
        const vowelA = ra?.[1] ?? '';
        const codaA = ra?.[2] ?? '';
        const vowelB = rb?.[1] ?? '';
        const codaB = rb?.[2] ?? '';
        if (a.initial === b.initial && vowelA === vowelB && codaA !== codaB) {
          if ((codaA === 'n' && codaB === 'ng') || (codaA === 'ng' && codaB === 'n')) {
            return 'n/ng';
          }
          if ((codaA === 't' && codaB === 'c') || (codaA === 'c' && codaB === 't')) {
            return 't/c';
          }
          if ((codaA === 'm' && codaB === 'p') || (codaA === 'p' && codaB === 'm')) {
            return 'm/p';
          }
        }
      }
    }
  }

  const detectAtIndices = (
    indices: readonly number[],
  ): VoiceLabContrastGroupKey | null => {
    for (const idx of indices) {
      const syl = analyzeVietnameseSyllable(targetWords[idx]!);
      if (!syl.valid) continue;
      if (syl.initial === 'l' || syl.initial === 'n') return 'l/n';
      if (syl.initial === 'tr' || syl.initial === 'ch') return 'tr/ch';
      if (syl.initial === 's' || syl.initial === 'x') return 's/x';
      if (syl.initial === 'r' || syl.initial === 'd' || syl.initial === 'gi') return 'r/d/gi';
      if (syl.initial === 'ng' || syl.initial === 'ngh') return 'ng/ngh';
      if (syl.initial === 'c' || syl.initial === 'k' || syl.initial === 'qu') return 'c/k/q';
    }
    for (const idx of indices) {
      const syl = analyzeVietnameseSyllable(targetWords[idx]!);
      if (!syl.valid) continue;
      if (syl.tone === 'hỏi' || syl.tone === 'ngã') return 'hỏi/ngã';
    }
    for (const idx of indices) {
      const syl = analyzeVietnameseSyllable(targetWords[idx]!);
      if (!syl.valid) continue;
      const coda = VOICE_LAB_RHYME_PARTS_RX.exec(syl.rhyme)?.[2] ?? '';
      if (coda === 'n' || coda === 'ng') return 'n/ng';
      if (coda === 't' || coda === 'c') return 't/c';
      if (coda === 'm' || coda === 'p') return 'm/p';
    }
    return null;
  };

  if (targetWords.length > 1 && VOICE_LAB_LEADING_CLASSIFIERS.has(targetWords[0]!)) {
    const contentIndices = targetWords.slice(1).map((_, idx) => idx + 1);
    return detectAtIndices(contentIndices) ?? detectAtIndices([0]);
  }
  return detectAtIndices(targetWords.map((_, idx) => idx));
}

export interface MinimalPairDeckCard {
  id: string;
  stage: CurriculumStageType;
  pairBadge: string;
  contrastBadge?: string;
  title: string;
  targetText: string;
  contrastText: string;
  targetAudioPath: string;
  contrastAudioPath: string;
  targetSampleNote: string;
  contrastSampleNote: string;
  mouthAsset4d: string;
  sampleTestTargetText?: string;
  articulationTip: string;
}

export interface MispronouncedProofCase {
  id: string;
  label: string;
  audioPath: string;
  targetText: string;
  contrastText: string;
}

export const VOICE_LAB_MISPRONOUNCED_PROOFS: readonly MispronouncedProofCase[] = [
  {
    id: 'lon-la-for-non-la',
    label: 'Mẫu đối chiếu L/N: “lón lá” (từ chuẩn: “nón lá”)',
    audioPath: '/audio/ln-v1/mispronounced-lon-la-for-non-la.wav',
    targetText: 'nón lá',
    contrastText: 'lón lá',
  },
  {
    id: 'non-na-for-non-la',
    label: 'Mẫu đối chiếu L/N: “nón ná” (từ chuẩn: “nón lá”)',
    audioPath: '/audio/ln-v1/mispronounced-non-na-for-non-la.wav',
    targetText: 'nón lá',
    contrastText: 'nón ná',
  },
  {
    id: 'lo-for-no',
    label: 'Mẫu đối chiếu L/N: “lo” (từ chuẩn: “no”)',
    audioPath: '/audio/ln-v1/mispronounced-lo-for-no.wav',
    targetText: 'no',
    contrastText: 'lo',
  },
  {
    id: 'nam-bai-for-lam-bai',
    label: 'Mẫu đối chiếu L/N: “nàm bài” (từ chuẩn: “làm bài”)',
    audioPath: '/audio/ln-v1/mispronounced-nam-bai-for-lam-bai.wav',
    targetText: 'làm bài',
    contrastText: 'nàm bài',
  },
] as const;

export const NON_LA_MINIMAL_PAIR_DECK: readonly MinimalPairDeckCard[] = [
  {
    id: 'ln-mp-no-lo',
    stage: 'STAGE_2_SYLLABLE_TONE',
    pairBadge: 'Thanh ngang',
    contrastBadge: 'Đối chiếu B · Cặp L / N',
    title: 'No — Lo',
    targetText: 'no',
    contrastText: 'lo',
    targetAudioPath: '/audio/ln-v1/ln-mp-n-no-lo.wav',
    contrastAudioPath: '/audio/ln-v1/ln-mp-l-no-lo.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · ngân nhẹ mũi N: no',
    contrastSampleNote: 'Giọng mẫu chuẩn · bật nhẹ lưỡi L: lo',
    mouthAsset4d: '/assets/4d/mouth-n-nasal-4d.png',
    articulationTip:
      'Âm n- chạm đầu lưỡi lên lợi trên và ngân nhẹ qua mũi; âm l- bật nhẹ đầu lưỡi để thoát hơi qua hai bên lưỡi.',
  },
  {
    id: 'ln-mp-na-la',
    stage: 'STAGE_2_SYLLABLE_TONE',
    pairBadge: 'Nguyên âm mở',
    contrastBadge: 'Đối chiếu B · Cặp L / N',
    title: 'Na — La',
    targetText: 'na',
    contrastText: 'la',
    targetAudioPath: '/audio/ln-v1/ln-mp-n-na-la.wav',
    contrastAudioPath: '/audio/ln-v1/ln-mp-l-na-la.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · ngân nhẹ mũi N: na',
    contrastSampleNote: 'Giọng mẫu chuẩn · bật nhẹ lưỡi L: la',
    mouthAsset4d: '/assets/4d/mouth-n-nasal-4d.png',
    articulationTip:
      'Mở rộng miệng tự nhiên ở nguyên âm a, phân biệt rõ nhịp ngân mũi n- ở "na" với nhịp bật lưỡi l- ở "la".',
  },
  {
    id: 'ln-mp-nua-lua',
    stage: 'STAGE_2_SYLLABLE_TONE',
    pairBadge: 'Thanh hỏi',
    contrastBadge: 'Đối chiếu B · Cặp L / N',
    title: 'Nửa — Lửa',
    targetText: 'nửa',
    contrastText: 'lửa',
    targetAudioPath: '/audio/ln-v1/ln-mp-n-nua-lua.wav',
    contrastAudioPath: '/audio/ln-v1/ln-mp-l-nua-lua.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · ngân nhẹ mũi N: nửa',
    contrastSampleNote: 'Giọng mẫu chuẩn · bật nhẹ lưỡi L: lửa',
    mouthAsset4d: '/assets/4d/mouth-n-nasal-4d.png',
    articulationTip:
      'Giữ đường nét thanh hỏi mềm mại trên nguyên âm đôi -ưa, tách rõ phụ âm đầu n- và l-.',
  },
  {
    id: 'ln-mp-noi-loi',
    stage: 'STAGE_2_SYLLABLE_TONE',
    pairBadge: 'Thanh huyền',
    contrastBadge: 'Đối chiếu B · Cặp L / N',
    title: 'Nồi — Lồi',
    targetText: 'nồi',
    contrastText: 'lồi',
    targetAudioPath: '/audio/ln-v1/ln-mp-n-noi-loi.wav',
    contrastAudioPath: '/audio/ln-v1/ln-mp-l-noi-loi.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · ngân nhẹ mũi N: nồi',
    contrastSampleNote: 'Giọng mẫu chuẩn · bật nhẹ lưỡi L: lồi',
    mouthAsset4d: '/assets/4d/mouth-n-nasal-4d.png',
    articulationTip:
      'Tròn môi vừa phải ở vần -ôi thanh huyền, cảm nhận độ rung nhẹ cánh mũi khi phát âm "nồi".',
  },
  {
    id: 'ln-mp-nen-len',
    stage: 'STAGE_2_SYLLABLE_TONE',
    pairBadge: 'Vần khép -ên',
    contrastBadge: 'Đối chiếu B · Cặp L / N',
    title: 'Nên — Lên',
    targetText: 'nên',
    contrastText: 'lên',
    targetAudioPath: '/audio/ln-v1/ln-mp-n-nen-len.wav',
    contrastAudioPath: '/audio/ln-v1/ln-mp-l-nen-len.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · ngân nhẹ mũi N: nên',
    contrastSampleNote: 'Giọng mẫu chuẩn · bật nhẹ lưỡi L: lên',
    mouthAsset4d: '/assets/4d/mouth-n-nasal-4d.png',
    articulationTip:
      'Ở "lên", đầu lưỡi bật nhẹ ở đầu tiếng rồi mới khép mũi ở âm cuối -n; ở "nên", cả đầu và cuối tiếng đều ngân mũi.',
  },
  {
    id: 'ln-mp-nang-lang',
    stage: 'STAGE_2_SYLLABLE_TONE',
    pairBadge: 'Thanh nặng',
    contrastBadge: 'Đối chiếu B · Cặp L / N',
    title: 'Nặng — Lặng',
    targetText: 'nặng',
    contrastText: 'lặng',
    targetAudioPath: '/audio/ln-v1/ln-mp-n-nang-lang-nang.wav',
    contrastAudioPath: '/audio/ln-v1/ln-mp-l-nang-lang-nang.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · ngân nhẹ mũi N: nặng',
    contrastSampleNote: 'Giọng mẫu chuẩn · bật nhẹ lưỡi L: lặng',
    mouthAsset4d: '/assets/4d/mouth-n-nasal-4d.png',
    articulationTip:
      'Hạ gọn giọng ở thanh nặng cuối vần -ăng, giữ rõ sự khác biệt giữa ngân nhẹ mũi n- và bật nhẹ lưỡi l-.',
  },
  {
    id: 'ln-non-la',
    stage: 'STAGE_3_WORD_POSITION',
    pairBadge: 'Đảo vị trí L / N',
    contrastBadge: 'Đối chiếu B · Từ ghép L / N',
    title: 'Từ ghép đảo vị trí L / N: nón lá — lá non',
    targetText: 'nón lá',
    contrastText: 'lá non',
    targetAudioPath: '/audio/curriculum-v30/v30-s2-l-n-non-la.wav',
    contrastAudioPath: '/audio/curriculum-v30/v30-s1-l-n-la-non.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · từ ghép: nón lá',
    contrastSampleNote: 'Giọng mẫu chuẩn · đảo vị trí: lá non',
    mouthAsset4d: '/assets/4d/mouth-n-nasal-4d.png',
    articulationTip:
      'Chuyển đầu lưỡi nhịp nhàng từ n- ở tiếng đầu sang l- ở tiếng thứ hai mà không lẫn hai vị trí.',
  },
  {
    id: 'tr-ch-mat-troi',
    stage: 'STAGE_2_SYLLABLE_TONE',
    pairBadge: 'Nhóm TR / CH',
    contrastBadge: 'Đối chiếu B · Từ vựng đối chiếu',
    title: 'Chặng 2 · Mặt trời — Chia sẻ',
    targetText: 'mặt trời',
    contrastText: 'chia sẻ',
    targetAudioPath: '/audio/curated-vi/mat-troi.wav',
    contrastAudioPath: '/audio/curated-vi/chia-se.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · uốn nhẹ lưỡi TR: mặt trời',
    contrastSampleNote: 'Giọng mẫu chuẩn · thả êm lưỡi CH: chia sẻ',
    mouthAsset4d: '/assets/4d/mouth-retroflex-tr-s-4d.png',
    articulationTip:
      'Âm tr- nâng nhẹ đầu lưỡi về phía vòm cứng; âm ch- hạ phẳng mặt lưỡi tự nhiên, tôn trọng phương ngữ vùng miền.',
  },
  {
    id: 's-x-ngoi-sao',
    stage: 'STAGE_2_SYLLABLE_TONE',
    pairBadge: 'Nhóm S / X',
    contrastBadge: 'Đối chiếu B · Từ vựng đối chiếu',
    title: 'Chặng 2 · Ngôi sao — Mùa xuân',
    targetText: 'ngôi sao',
    contrastText: 'mùa xuân',
    targetAudioPath: '/audio/curated-vi/ngoi-sao.wav',
    contrastAudioPath: '/audio/curated-vi/mua-xuan.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · hơi ấm đầu lưỡi S: ngôi sao',
    contrastSampleNote: 'Giọng mẫu chuẩn · hơi êm kẽ răng X: mùa xuân',
    mouthAsset4d: '/assets/4d/mouth-retroflex-tr-s-4d.png',
    articulationTip:
      'Âm s- nâng nhẹ đầu lưỡi hướng vòm trước tạo luồng hơi ấm; âm x- mở khóe môi ngang êm ái kết hợp vần -uân.',
  },
  {
    id: 'ln-lang-nghe',
    stage: 'STAGE_3_WORD_POSITION',
    pairBadge: 'Từ ghép giao tiếp',
    contrastBadge: 'Đối chiếu B · Từ vựng đối chiếu',
    title: 'Chặng 3 · Lắng nghe — Nụ cười',
    targetText: 'lắng nghe',
    contrastText: 'nụ cười',
    targetAudioPath: '/audio/curated-vi/lang-nghe.wav',
    contrastAudioPath: '/audio/curated-vi/nu-cuoi.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · bật nhẹ lưỡi L: lắng nghe',
    contrastSampleNote: 'Giọng mẫu chuẩn · ngân nhẹ mũi N: nụ cười',
    mouthAsset4d: '/assets/4d/mouth-l-alveolar-4d.png',
    articulationTip:
      'Giữ đầu lưỡi mềm khi mở âm l- ở "lắng nghe", phân biệt với nhịp đóng mũi n- ở "nụ cười".',
  },
  {
    id: 's4-ln-be-doi-non-la',
    stage: 'STAGE_4_PHRASE_CARRIER',
    pairBadge: 'Cụm từ nối hơi',
    contrastBadge: 'Đối chiếu B · Cụm từ đối chiếu',
    title: 'Chặng 4 · Bé đội nón lá — Chiếc nón lá',
    targetText: 'bé đội nón lá',
    contrastText: 'chiếc nón lá',
    targetAudioPath: '/audio/curriculum-v30/v30-s4-l-n-be-doi-non-la.wav',
    contrastAudioPath: '/audio/curriculum-v30/v30-s4-l-n-chiec-non-la.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · cụm từ: bé đội nón lá',
    contrastSampleNote: 'Giọng mẫu chuẩn · cụm từ: chiếc nón lá',
    mouthAsset4d: '/assets/4d/mouth-n-nasal-4d.png',
    articulationTip:
      'Lấy hơi nhẹ rồi nối liền bốn tiếng, chuyển mượt từ n- ở "nón" sang l- ở "lá".',
  },
  {
    id: 's5-ln-nu-hoa',
    stage: 'STAGE_5_DIALOGUE_STORY',
    pairBadge: 'Câu kể chuyện',
    contrastBadge: 'Đối chiếu B · Câu đối chiếu',
    title: 'Chặng 5 · Bố ơi nụ hoa nở rồi',
    targetText: 'bố ơi nụ hoa nở rồi',
    contrastText: 'em nhỏ đội nón lá nhé',
    targetAudioPath: '/audio/curriculum-v30/v30-s5-l-n-bo-oi-nu-hoa-no-roi.wav',
    contrastAudioPath: '/audio/curriculum-v30/v30-s5-l-n-em-nho-doi-non-la-nhe.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · câu thoại: bố ơi nụ hoa nở rồi',
    contrastSampleNote: 'Giọng mẫu chuẩn · câu thoại: em nhỏ đội nón lá nhé',
    mouthAsset4d: '/assets/4d/mouth-n-nasal-4d.png',
    articulationTip:
      'Ngắt nhịp nhẹ sau "bố ơi" rồi nối hơi mềm mại qua cụm "nụ hoa nở rồi" với thanh hỏi tự nhiên.',
  },
] as const;

export type VoiceLabContrastGroupKey =
  | 'l/n'
  | 'tr/ch'
  | 's/x'
  | 'r/d/gi'
  | 'ng/ngh'
  | 'c/k/q'
  | 'hỏi/ngã'
  | 'n/ng'
  | 't/c'
  | 'm/p';

export type VoiceLabUtilityDrawerKey = 'compounds' | 'custom' | 'warmup' | 'tones';

export interface VoiceLabContrastGroup {
  key: VoiceLabContrastGroupKey;
  label: string;
  shortCue: string;
  sagittalPairHint: VoiceLabContrastGroupKey;
  cards: readonly MinimalPairDeckCard[];
}

const TR_CH_MINIMAL_PAIR_DECK: readonly MinimalPairDeckCard[] = [
  {
    id: 'v40-mp-085-bui-tre',
    stage: 'STAGE_1_ARTICULATION',
    pairBadge: 'Nguyên âm e',
    contrastBadge: 'Đối chiếu B · Cặp TR / CH',
    title: 'Bụi tre — Lá che',
    targetText: 'bụi tre',
    contrastText: 'lá che',
    targetAudioPath: '/audio/v40-mega/v40-mp-085-bui-tre.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-085-bui-tre-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · uốn nhẹ đầu lưỡi TR: bụi tre',
    contrastSampleNote: 'Giọng mẫu chuẩn · thả phẳng lưỡi CH: lá che',
    mouthAsset4d: '/assets/4d/mouth-retroflex-tr-s-4d.png',
    articulationTip:
      'Ở "tre", nâng nhẹ đầu lưỡi về phía vòm cứng; ở "che", hạ phẳng mặt lưỡi chạm nhẹ vùng lợi trước.',
  },
  {
    id: 'v40-mp-086-trong-lua',
    stage: 'STAGE_1_ARTICULATION',
    pairBadge: 'Vần -ông',
    contrastBadge: 'Đối chiếu B · Cặp TR / CH',
    title: 'Trồng lúa — Chồng sách',
    targetText: 'trồng lúa',
    contrastText: 'chồng sách',
    targetAudioPath: '/audio/v40-mega/v40-mp-086-trong-lua.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-086-trong-lua-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · uốn nhẹ đầu lưỡi TR: trồng lúa',
    contrastSampleNote: 'Giọng mẫu chuẩn · thả phẳng lưỡi CH: chồng sách',
    mouthAsset4d: '/assets/4d/mouth-retroflex-tr-s-4d.png',
    articulationTip:
      'Tròn nhẹ môi và nâng đầu lưỡi ở "trồng", phân biệt với mặt lưỡi êm không cuộn ở "chồng".',
  },
  {
    id: 'v40-mp-092-trai-chieu',
    stage: 'STAGE_2_SYLLABLE_TONE',
    pairBadge: 'Thanh hỏi',
    contrastBadge: 'Đối chiếu B · Cặp TR / CH',
    title: 'Trải chiếu — Chải đầu',
    targetText: 'trải chiếu',
    contrastText: 'chải đầu',
    targetAudioPath: '/audio/v40-mega/v40-mp-092-trai-chieu.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-092-trai-chieu-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · chuyển TR sang CH: trải chiếu',
    contrastSampleNote: 'Giọng mẫu chuẩn · thả phẳng lưỡi CH: chải đầu',
    mouthAsset4d: '/assets/4d/mouth-retroflex-tr-s-4d.png',
    articulationTip:
      'Ở "trải chiếu", chuyển mềm từ đầu lưỡi nâng nhẹ ở "trải" sang mặt lưỡi phẳng ở "chiếu".',
  },
  {
    id: 'v40-mp-094-treo-cay',
    stage: 'STAGE_2_SYLLABLE_TONE',
    pairBadge: 'Vần -eo',
    contrastBadge: 'Đối chiếu B · Cặp TR / CH',
    title: 'Trèo cây — Chèo thuyền',
    targetText: 'trèo cây',
    contrastText: 'chèo thuyền',
    targetAudioPath: '/audio/v40-mega/v40-mp-094-treo-cay.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-094-treo-cay-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · uốn nhẹ đầu lưỡi TR: trèo cây',
    contrastSampleNote: 'Giọng mẫu chuẩn · thả phẳng lưỡi CH: chèo thuyền',
    mouthAsset4d: '/assets/4d/mouth-retroflex-tr-s-4d.png',
    articulationTip:
      'Bật gọn hơi qua vòm cứng ở "trèo", đối chiếu với khóe miệng mở ngang tự nhiên ở "chèo".',
  },
  {
    id: 'v39-mp-082-tra-sen',
    stage: 'STAGE_2_SYLLABLE_TONE',
    pairBadge: 'Nguyên âm a',
    contrastBadge: 'Đối chiếu B · Cặp TR / CH',
    title: 'Trà sen — Chà tay',
    targetText: 'trà sen',
    contrastText: 'chà tay',
    targetAudioPath: '/audio/v39-expanded/v39-mp-082-tra-sen.wav',
    contrastAudioPath: '/audio/v39-expanded/v39-mp-082-tra-sen-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · uốn nhẹ đầu lưỡi TR: trà sen',
    contrastSampleNote: 'Giọng mẫu chuẩn · thả phẳng lưỡi CH: chà tay',
    mouthAsset4d: '/assets/4d/mouth-retroflex-tr-s-4d.png',
    articulationTip:
      'Mở rộng miệng ở nguyên âm a thanh huyền, giữ đầu lưỡi nâng cao vừa phải khi mở tiếng "trà".',
  },
] as const;

const S_X_MINIMAL_PAIR_DECK: readonly MinimalPairDeckCard[] = [
  {
    id: 'v40-mp-101-se-non',
    stage: 'STAGE_1_ARTICULATION',
    pairBadge: 'Thanh hỏi',
    contrastBadge: 'Đối chiếu B · Cặp S / X',
    title: 'Sẻ non — Xẻ gỗ',
    targetText: 'sẻ non',
    contrastText: 'xẻ gỗ',
    targetAudioPath: '/audio/v40-mega/v40-mp-101-se-non.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-101-se-non-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · hơi ấm đầu lưỡi S: sẻ non',
    contrastSampleNote: 'Giọng mẫu chuẩn · hơi êm kẽ răng X: xẻ gỗ',
    mouthAsset4d: '/assets/4d/mouth-retroflex-tr-s-4d.png',
    articulationTip:
      'Âm s- nâng nhẹ đầu lưỡi hướng vòm trước tạo luồng hơi ấm; âm x- kéo nhẹ khóe miệng sang ngang để hơi thoát êm.',
  },
  {
    id: 'v40-mp-106-con-sau',
    stage: 'STAGE_2_SYLLABLE_TONE',
    pairBadge: 'Vần -âu',
    contrastBadge: 'Đối chiếu B · Cặp S / X',
    title: 'Con sâu — Xâu hạt',
    targetText: 'con sâu',
    contrastText: 'xâu hạt',
    targetAudioPath: '/audio/v40-mega/v40-mp-106-con-sau.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-106-con-sau-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · hơi ấm đầu lưỡi S: con sâu',
    contrastSampleNote: 'Giọng mẫu chuẩn · hơi êm kẽ răng X: xâu hạt',
    mouthAsset4d: '/assets/4d/mouth-retroflex-tr-s-4d.png',
    articulationTip:
      'Cảm nhận luồng hơi ấm ở "sâu" khác với luồng hơi mảnh sát mặt sau răng cửa ở "xâu".',
  },
  {
    id: 'v40-mp-107-soi-noi',
    stage: 'STAGE_2_SYLLABLE_TONE',
    pairBadge: 'Vần -ôi',
    contrastBadge: 'Đối chiếu B · Cặp S / X',
    title: 'Sôi nổi — Xôi gấc',
    targetText: 'sôi nổi',
    contrastText: 'xôi gấc',
    targetAudioPath: '/audio/v40-mega/v40-mp-107-soi-noi.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-107-soi-noi-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · hơi ấm đầu lưỡi S: sôi nổi',
    contrastSampleNote: 'Giọng mẫu chuẩn · hơi êm kẽ răng X: xôi gấc',
    mouthAsset4d: '/assets/4d/mouth-retroflex-tr-s-4d.png',
    articulationTip:
      'Giữ đầu lưỡi nâng nhẹ trước khi tròn môi vần -ôi ở "sôi", đối chiếu với đầu lưỡi hạ thấp ở "xôi".',
  },
  {
    id: 'v40-mp-108-cay-si',
    stage: 'STAGE_2_SYLLABLE_TONE',
    pairBadge: 'Nguyên âm i',
    contrastBadge: 'Đối chiếu B · Cặp S / X',
    title: 'Cây si — Xi măng',
    targetText: 'cây si',
    contrastText: 'xi măng',
    targetAudioPath: '/audio/v40-mega/v40-mp-108-cay-si.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-108-cay-si-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · hơi ấm đầu lưỡi S: cây si',
    contrastSampleNote: 'Giọng mẫu chuẩn · hơi êm kẽ răng X: xi măng',
    mouthAsset4d: '/assets/4d/mouth-retroflex-tr-s-4d.png',
    articulationTip:
      'Trước nguyên âm i, giữ đầu lưỡi nâng nhẹ phía trong cho s- so với luồng hơi x- ngay kẽ răng cửa.',
  },
  {
    id: 'v40-mp-102-ven-song',
    stage: 'STAGE_2_SYLLABLE_TONE',
    pairBadge: 'Vần -ông',
    contrastBadge: 'Đối chiếu B · Cặp S / X',
    title: 'Ven sông — Xông hơi',
    targetText: 'ven sông',
    contrastText: 'xông hơi',
    targetAudioPath: '/audio/v40-mega/v40-mp-102-ven-song.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-102-ven-song-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · hơi ấm đầu lưỡi S: ven sông',
    contrastSampleNote: 'Giọng mẫu chuẩn · hơi êm kẽ răng X: xông hơi',
    mouthAsset4d: '/assets/4d/mouth-retroflex-tr-s-4d.png',
    articulationTip:
      'Nâng nhẹ đầu lưỡi mở hơi ấm ở tiếng "sông", tách rõ với đầu lưỡi hạ thấp gần răng cửa ở "xông".',
  },
] as const;

const R_D_GI_MINIMAL_PAIR_DECK: readonly MinimalPairDeckCard[] = [
  {
    id: 'v40-mp-117-ra-san',
    stage: 'STAGE_1_ARTICULATION',
    pairBadge: 'Nguyên âm a',
    contrastBadge: 'Đối chiếu B · R / D / GI',
    title: 'Ra sân — Da tay',
    targetText: 'ra sân',
    contrastText: 'da tay',
    targetAudioPath: '/audio/v40-mega/v40-mp-117-ra-san.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-117-ra-san-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · rung nhẹ đầu lưỡi R: ra sân',
    contrastSampleNote: 'Giọng mẫu chuẩn · thả êm lưỡi D: da tay',
    mouthAsset4d: '/assets/4d/mouth-retroflex-tr-s-4d.png',
    articulationTip:
      'Ở "ra", đầu lưỡi nâng nhẹ hướng gờ lợi trên mà không ép cứng; ở "da", mặt lưỡi hạ êm gần răng cửa.',
  },
  {
    id: 'v40-mp-118-ra-gao',
    stage: 'STAGE_1_ARTICULATION',
    pairBadge: 'Thanh sắc',
    contrastBadge: 'Đối chiếu B · R / D / GI',
    title: 'Rá gạo — Giá đỗ',
    targetText: 'rá gạo',
    contrastText: 'giá đỗ',
    targetAudioPath: '/audio/v40-mega/v40-mp-118-ra-gao.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-118-ra-gao-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · rung nhẹ đầu lưỡi R: rá gạo',
    contrastSampleNote: 'Giọng mẫu chuẩn · thả êm lưỡi GI: giá đỗ',
    mouthAsset4d: '/assets/4d/mouth-retroflex-tr-s-4d.png',
    articulationTip:
      'Phân biệt nhịp nâng mềm đầu lưỡi r- ở "rá gạo" với mặt lưỡi thả êm gi- ở "giá đỗ".',
  },
  {
    id: 'v40-mp-124-re-bong',
    stage: 'STAGE_2_SYLLABLE_TONE',
    pairBadge: 'Nguyên âm ê',
    contrastBadge: 'Đối chiếu B · R / D / GI',
    title: 'Rê bóng — Con dê',
    targetText: 'rê bóng',
    contrastText: 'con dê',
    targetAudioPath: '/audio/v40-mega/v40-mp-124-re-bong.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-124-re-bong-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · rung nhẹ đầu lưỡi R: rê bóng',
    contrastSampleNote: 'Giọng mẫu chuẩn · thả êm lưỡi D: con dê',
    mouthAsset4d: '/assets/4d/mouth-retroflex-tr-s-4d.png',
    articulationTip:
      'Thả lỏng đầu lưỡi nâng nhẹ khi vào vần -ê ở "rê", đối chiếu với đầu lưỡi hướng thấp ở "dê".',
  },
  {
    id: 'v40-mp-125-mua-roi',
    stage: 'STAGE_2_SYLLABLE_TONE',
    pairBadge: 'Vần -ơi',
    contrastBadge: 'Đối chiếu B · R / D / GI',
    title: 'Mưa rơi — Con dơi',
    targetText: 'mưa rơi',
    contrastText: 'con dơi',
    targetAudioPath: '/audio/v40-mega/v40-mp-125-mua-roi.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-125-mua-roi-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · rung nhẹ đầu lưỡi R: mưa rơi',
    contrastSampleNote: 'Giọng mẫu chuẩn · thả êm lưỡi D: con dơi',
    mouthAsset4d: '/assets/4d/mouth-retroflex-tr-s-4d.png',
    articulationTip:
      'Nối hơi tự nhiên từ "mưa" sang đầu lưỡi nâng mềm ở "rơi", phân biệt rõ với mặt lưỡi êm ở "dơi".',
  },
  {
    id: 'v40-mp-120-suoi-reo',
    stage: 'STAGE_2_SYLLABLE_TONE',
    pairBadge: 'Vần -eo',
    contrastBadge: 'Đối chiếu B · R / D / GI',
    title: 'Suối reo — Gieo hạt',
    targetText: 'suối reo',
    contrastText: 'gieo hạt',
    targetAudioPath: '/audio/v40-mega/v40-mp-120-suoi-reo.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-120-suoi-reo-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · rung nhẹ đầu lưỡi R: suối reo',
    contrastSampleNote: 'Giọng mẫu chuẩn · thả êm lưỡi GI: gieo hạt',
    mouthAsset4d: '/assets/4d/mouth-retroflex-tr-s-4d.png',
    articulationTip:
      'Thả mềm đầu lưỡi nâng nhẹ ở tiếng "reo", đối chiếu với mặt lưỡi êm hướng răng cửa ở tiếng "gieo".',
  },
] as const;

const HOI_NGA_MINIMAL_PAIR_DECK: readonly MinimalPairDeckCard[] = [
  {
    id: 'v40-mp-162-co-ao',
    stage: 'STAGE_1_ARTICULATION',
    pairBadge: 'Vần -ô',
    contrastBadge: 'Đối chiếu B · Thanh Ngã',
    title: 'Cổ áo — Cỗ Tết',
    targetText: 'cổ áo',
    contrastText: 'cỗ Tết',
    targetAudioPath: '/audio/v40-mega/v40-mp-162-co-ao.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-162-co-ao-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · thanh hỏi lượn mềm: cổ áo',
    contrastSampleNote: 'Giọng mẫu chuẩn · thanh ngã nhấn cao: cỗ Tết',
    mouthAsset4d: '/assets/4d/mouth-l-alveolar-4d.png',
    articulationTip:
      'Thanh hỏi ở "cổ" hạ thấp rồi nâng nhẹ liền hơi; thanh ngã ở "cỗ" có nhịp nhấn khẽ ở giữa rồi vút cao.',
  },
  {
    id: 'v40-mp-164-ve-dep',
    stage: 'STAGE_1_ARTICULATION',
    pairBadge: 'Nguyên âm e',
    contrastBadge: 'Đối chiếu B · Thanh Ngã',
    title: 'Vẻ đẹp — Vẽ tranh',
    targetText: 'vẻ đẹp',
    contrastText: 'vẽ tranh',
    targetAudioPath: '/audio/v40-mega/v40-mp-164-ve-dep.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-164-ve-dep-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · thanh hỏi lượn mềm: vẻ đẹp',
    contrastSampleNote: 'Giọng mẫu chuẩn · thanh ngã nhấn cao: vẽ tranh',
    mouthAsset4d: '/assets/4d/mouth-l-alveolar-4d.png',
    articulationTip:
      'Giữ hơi đều và mềm ở "vẻ", đối chiếu với độ nảy cao giọng rõ ở cuối tiếng "vẽ".',
  },
  {
    id: 'v40-mp-166-do-nuoc',
    stage: 'STAGE_2_SYLLABLE_TONE',
    pairBadge: 'Âm đầu Đ',
    contrastBadge: 'Đối chiếu B · Thanh Ngã',
    title: 'Đổ nước — Đỗ xanh',
    targetText: 'đổ nước',
    contrastText: 'đỗ xanh',
    targetAudioPath: '/audio/v40-mega/v40-mp-166-do-nuoc.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-166-do-nuoc-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · thanh hỏi lượn mềm: đổ nước',
    contrastSampleNote: 'Giọng mẫu chuẩn · thanh ngã nhấn cao: đỗ xanh',
    mouthAsset4d: '/assets/4d/mouth-l-alveolar-4d.png',
    articulationTip:
      'Vẽ nhẹ đường cong đi xuống rồi đi lên mềm cho "đổ", và nhấn nhịp nảy thanh cho "đỗ".',
  },
  {
    id: 'v40-mp-168-ke-vach',
    stage: 'STAGE_2_SYLLABLE_TONE',
    pairBadge: 'Âm đầu K',
    contrastBadge: 'Đối chiếu B · Thanh Ngã',
    title: 'Kẻ vạch — Kẽ lá',
    targetText: 'kẻ vạch',
    contrastText: 'kẽ lá',
    targetAudioPath: '/audio/v40-mega/v40-mp-168-ke-vach.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-168-ke-vach-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · thanh hỏi lượn mềm: kẻ vạch',
    contrastSampleNote: 'Giọng mẫu chuẩn · thanh ngã nhấn cao: kẽ lá',
    mouthAsset4d: '/assets/4d/mouth-l-alveolar-4d.png',
    articulationTip:
      'Thả lỏng cổ họng khi lượn thanh hỏi ở "kẻ", tách biệt với điểm nhấn cao giọng ở "kẽ".',
  },
  {
    id: 'v40-mp-170-ky-nghi',
    stage: 'STAGE_2_SYLLABLE_TONE',
    pairBadge: 'Nguyên âm i',
    contrastBadge: 'Đối chiếu B · Thanh Ngã',
    title: 'Kỳ nghỉ — Suy nghĩ',
    targetText: 'kỳ nghỉ',
    contrastText: 'suy nghĩ',
    targetAudioPath: '/audio/v40-mega/v40-mp-170-ky-nghi.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-170-ky-nghi-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · thanh hỏi lượn mềm: kỳ nghỉ',
    contrastSampleNote: 'Giọng mẫu chuẩn · thanh ngã nhấn cao: suy nghĩ',
    mouthAsset4d: '/assets/4d/mouth-l-alveolar-4d.png',
    articulationTip:
      'Lắng nghe tiếng thứ hai: "nghỉ" trầm mềm liền mạch, còn "nghĩ" nhấn nhẹ rồi vươn cao cuối tiếng.',
  },
] as const;

const CODA_N_NG_MINIMAL_PAIR_DECK: readonly MinimalPairDeckCard[] = [
  {
    id: 'v40-mp-001-con-tran',
    stage: 'STAGE_1_ARTICULATION',
    pairBadge: 'Vần -ăn / -ăng',
    contrastBadge: 'Đối chiếu B · Đuôi -NG',
    title: 'Con trăn — Vầng trăng',
    targetText: 'con trăn',
    contrastText: 'vầng trăng',
    targetAudioPath: '/audio/v40-mega/v40-mp-001-con-tran.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-001-con-tran-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · chạm lợi trên -N: con trăn',
    contrastSampleNote: 'Giọng mẫu chuẩn · ngân sau miệng -NG: vầng trăng',
    mouthAsset4d: '/assets/4d/mouth-n-nasal-4d.png',
    articulationTip:
      'Âm cuối -n ở "trăn" chạm đầu lưỡi lên gờ lợi trên; âm cuối -ng ở "trăng" thả đầu lưỡi thấp và ngân ở sau.',
  },
  {
    id: 'v40-mp-002-than-cui',
    stage: 'STAGE_1_ARTICULATION',
    pairBadge: 'Vần -an / -ang',
    contrastBadge: 'Đối chiếu B · Đuôi -NG',
    title: 'Than củi — Thang tre',
    targetText: 'than củi',
    contrastText: 'thang tre',
    targetAudioPath: '/audio/v40-mega/v40-mp-002-than-cui.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-002-than-cui-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · chạm lợi trên -N: than củi',
    contrastSampleNote: 'Giọng mẫu chuẩn · ngân sau miệng -NG: thang tre',
    mouthAsset4d: '/assets/4d/mouth-n-nasal-4d.png',
    articulationTip:
      'Kết thúc tiếng "than" bằng đầu lưỡi áp nhẹ lợi trên; ở "thang", giữ miệng mở thoáng và ngân sâu ở gốc mũi.',
  },
  {
    id: 'v40-mp-004-ban-lang',
    stage: 'STAGE_1_ARTICULATION',
    pairBadge: 'Thanh hỏi',
    contrastBadge: 'Đối chiếu B · Đuôi -NG',
    title: 'Bản làng — Bảng phấn',
    targetText: 'bản làng',
    contrastText: 'bảng phấn',
    targetAudioPath: '/audio/v40-mega/v40-mp-004-ban-lang.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-004-ban-lang-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · chạm lợi trên -N: bản làng',
    contrastSampleNote: 'Giọng mẫu chuẩn · ngân sau miệng -NG: bảng phấn',
    mouthAsset4d: '/assets/4d/mouth-n-nasal-4d.png',
    articulationTip:
      'Chạm gọn đầu lưỡi cuối tiếng "bản", đối chiếu với độ vang rộng trong khoang miệng ở tiếng "bảng".',
  },
  {
    id: 'v40-mp-009-mien-tron',
    stage: 'STAGE_2_SYLLABLE_TONE',
    pairBadge: 'Vần -iên / -iêng',
    contrastBadge: 'Đối chiếu B · Đuôi -NG',
    title: 'Miến trộn — Miếng táo',
    targetText: 'miến trộn',
    contrastText: 'miếng táo',
    targetAudioPath: '/audio/v40-mega/v40-mp-009-mien-tron.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-009-mien-tron-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · chạm lợi trên -N: miến trộn',
    contrastSampleNote: 'Giọng mẫu chuẩn · ngân sau miệng -NG: miếng táo',
    mouthAsset4d: '/assets/4d/mouth-n-nasal-4d.png',
    articulationTip:
      'Sau nguyên âm đôi -iê-, đưa đầu lưỡi chạm lợi trên cho "miến", hoặc nâng gốc lưỡi mềm cho "miếng".',
  },
  {
    id: 'v40-mp-010-tien-buoc',
    stage: 'STAGE_2_SYLLABLE_TONE',
    pairBadge: 'Thanh sắc',
    contrastBadge: 'Đối chiếu B · Đuôi -NG',
    title: 'Tiến bước — Tiếng hát',
    targetText: 'tiến bước',
    contrastText: 'tiếng hát',
    targetAudioPath: '/audio/v40-mega/v40-mp-010-tien-buoc.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-010-tien-buoc-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · chạm lợi trên -N: tiến bước',
    contrastSampleNote: 'Giọng mẫu chuẩn · ngân sau miệng -NG: tiếng hát',
    mouthAsset4d: '/assets/4d/mouth-n-nasal-4d.png',
    articulationTip:
      'Giữ đầu lưỡi khép rõ phía trước ở "tiến", phân biệt với tiếng ngân vang phía sau ở "tiếng".',
  },
] as const;

const CODA_T_C_MINIMAL_PAIR_DECK: readonly MinimalPairDeckCard[] = [
  {
    id: 'v40-mp-023-lat-banh',
    stage: 'STAGE_1_ARTICULATION',
    pairBadge: 'Vần -at / -ac',
    contrastBadge: 'Đối chiếu B · Đuôi -C',
    title: 'Lát bánh — Lác đác',
    targetText: 'lát bánh',
    contrastText: 'lác đác',
    targetAudioPath: '/audio/v40-mega/v40-mp-023-lat-banh.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-023-lat-banh-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · chạm gọn lợi -T: lát bánh',
    contrastSampleNote: 'Giọng mẫu chuẩn · khép phía trong -C: lác đác',
    mouthAsset4d: '/assets/4d/mouth-dental-ch-x-4d.png',
    articulationTip:
      'Âm cuối -t ở "lát" khép gọn đầu lưỡi lên lợi trên; âm cuối -c ở "lác" khép bằng gốc lưỡi phía trong.',
  },
  {
    id: 'v40-mp-024-khat-nuoc',
    stage: 'STAGE_1_ARTICULATION',
    pairBadge: 'Thanh sắc',
    contrastBadge: 'Đối chiếu B · Đuôi -C',
    title: 'Khát nước — Khác biệt',
    targetText: 'khát nước',
    contrastText: 'khác biệt',
    targetAudioPath: '/audio/v40-mega/v40-mp-024-khat-nuoc.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-024-khat-nuoc-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · chạm gọn lợi -T: khát nước',
    contrastSampleNote: 'Giọng mẫu chuẩn · khép phía trong -C: khác biệt',
    mouthAsset4d: '/assets/4d/mouth-dental-ch-x-4d.png',
    articulationTip:
      'Đưa nhanh đầu lưỡi lên gờ lợi cuối tiếng "khát", đối chiếu với đầu lưỡi nằm thấp khi khép "khác".',
  },
  {
    id: 'v40-mp-026-lat-tre',
    stage: 'STAGE_1_ARTICULATION',
    pairBadge: 'Thanh nặng',
    contrastBadge: 'Đối chiếu B · Đuôi -C',
    title: 'Lạt tre — Củ lạc',
    targetText: 'lạt tre',
    contrastText: 'củ lạc',
    targetAudioPath: '/audio/v40-mega/v40-mp-026-lat-tre.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-026-lat-tre-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · chạm gọn lợi -T: lạt tre',
    contrastSampleNote: 'Giọng mẫu chuẩn · khép phía trong -C: củ lạc',
    mouthAsset4d: '/assets/4d/mouth-dental-ch-x-4d.png',
    articulationTip:
      'Dứt gọn thanh nặng với đầu lưỡi chạm lợi ở "lạt", phân biệt rõ với nhịp khép gốc lưỡi ở "lạc".',
  },
  {
    id: 'v40-mp-030-cat-giay',
    stage: 'STAGE_2_SYLLABLE_TONE',
    pairBadge: 'Vần -ăt / -ăc',
    contrastBadge: 'Đối chiếu B · Đuôi -C',
    title: 'Cắt giấy — Cắc kè',
    targetText: 'cắt giấy',
    contrastText: 'cắc kè',
    targetAudioPath: '/audio/v40-mega/v40-mp-030-cat-giay.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-030-cat-giay-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · chạm gọn lợi -T: cắt giấy',
    contrastSampleNote: 'Giọng mẫu chuẩn · khép phía trong -C: cắc kè',
    mouthAsset4d: '/assets/4d/mouth-dental-ch-x-4d.png',
    articulationTip:
      'Giữ nguyên âm ngắn -ă- thật gọn rồi chạm đầu lưỡi ở "cắt", hoặc khép phía trong ở "cắc".',
  },
  {
    id: 'v40-mp-031-tat-den',
    stage: 'STAGE_2_SYLLABLE_TONE',
    pairBadge: 'Đời sống',
    contrastBadge: 'Đối chiếu B · Đuôi -C',
    title: 'Tắt đèn — Tắc đường',
    targetText: 'tắt đèn',
    contrastText: 'tắc đường',
    targetAudioPath: '/audio/v40-mega/v40-mp-031-tat-den.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-031-tat-den-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · chạm gọn lợi -T: tắt đèn',
    contrastSampleNote: 'Giọng mẫu chuẩn · khép phía trong -C: tắc đường',
    mouthAsset4d: '/assets/4d/mouth-dental-ch-x-4d.png',
    articulationTip:
      'Ở "tắt", đầu lưỡi chạm lợi trên cả lúc mở và khép tiếng; ở "tắc", cuối tiếng chuyển về gốc lưỡi.',
  },
] as const;

const CODA_M_P_MINIMAL_PAIR_DECK: readonly MinimalPairDeckCard[] = [
  {
    id: 'v40-mp-045-tam-qua',
    stage: 'STAGE_1_ARTICULATION',
    pairBadge: 'Vần -am / -ap',
    contrastBadge: 'Đối chiếu B · Đuôi -P',
    title: 'Tám quả — Táp sóng',
    targetText: 'tám quả',
    contrastText: 'táp sóng',
    targetAudioPath: '/audio/v40-mega/v40-mp-045-tam-qua.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-045-tam-qua-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · khép môi ngân nhẹ -M: tám quả',
    contrastSampleNote: 'Giọng mẫu chuẩn · khép môi dứt gọn -P: táp sóng',
    mouthAsset4d: '/assets/4d/mouth-n-nasal-4d.png',
    articulationTip:
      'Cả -m và -p đều khép hai môi cuối tiếng: "tám" còn hơi ngân êm qua mũi, còn "táp" ngắt hơi dứt gọn.',
  },
  {
    id: 'v40-mp-046-dam-co',
    stage: 'STAGE_1_ARTICULATION',
    pairBadge: 'Âm đầu Đ',
    contrastBadge: 'Đối chiếu B · Đuôi -P',
    title: 'Đám cỏ — Đáp lời',
    targetText: 'đám cỏ',
    contrastText: 'đáp lời',
    targetAudioPath: '/audio/v40-mega/v40-mp-046-dam-co.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-046-dam-co-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · khép môi ngân nhẹ -M: đám cỏ',
    contrastSampleNote: 'Giọng mẫu chuẩn · khép môi dứt gọn -P: đáp lời',
    mouthAsset4d: '/assets/4d/mouth-n-nasal-4d.png',
    articulationTip:
      'Khép mềm hai môi và giữ độ ngân ấm ở "đám", đối chiếu với nhịp khép môi gọn không ngân ở "đáp".',
  },
  {
    id: 'v40-mp-054-tam-van',
    stage: 'STAGE_2_SYLLABLE_TONE',
    pairBadge: 'Vần -âm / -âp',
    contrastBadge: 'Đối chiếu B · Đuôi -P',
    title: 'Tấm ván — Tấp bến',
    targetText: 'tấm ván',
    contrastText: 'tấp bến',
    targetAudioPath: '/audio/v40-mega/v40-mp-054-tam-van.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-054-tam-van-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · khép môi ngân nhẹ -M: tấm ván',
    contrastSampleNote: 'Giọng mẫu chuẩn · khép môi dứt gọn -P: tấp bến',
    mouthAsset4d: '/assets/4d/mouth-n-nasal-4d.png',
    articulationTip:
      'Cùng thanh sắc trên vần -âm / -âp: chạm mềm hai môi và ngân nhẹ qua mũi ở "tấm", khép môi dứt hơi ở "tấp".',
  },
  {
    id: 'v40-mp-051-cam-trai',
    stage: 'STAGE_2_SYLLABLE_TONE',
    pairBadge: 'Vần -ăm / -ăp',
    contrastBadge: 'Đối chiếu B · Đuôi -P',
    title: 'Cắm trại — Cắp sách',
    targetText: 'cắm trại',
    contrastText: 'cắp sách',
    targetAudioPath: '/audio/v40-mega/v40-mp-051-cam-trai.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-051-cam-trai-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · khép môi ngân nhẹ -M: cắm trại',
    contrastSampleNote: 'Giọng mẫu chuẩn · khép môi dứt gọn -P: cắp sách',
    mouthAsset4d: '/assets/4d/mouth-n-nasal-4d.png',
    articulationTip:
      'Cùng thanh sắc trên vần -ăm / -ăp: giữ hơi ngân qua mũi cuối tiếng "cắm" và dứt hơi ngay khi chạm môi ở "cắp".',
  },
  {
    id: 'v40-mp-057-buoc-cham',
    stage: 'STAGE_2_SYLLABLE_TONE',
    pairBadge: 'Thanh nặng',
    contrastBadge: 'Đối chiếu B · Đuôi -P',
    title: 'Bước chậm — Chập chững',
    targetText: 'bước chậm',
    contrastText: 'chập chững',
    targetAudioPath: '/audio/v40-mega/v40-mp-057-buoc-cham.wav',
    contrastAudioPath: '/audio/v40-mega/v40-mp-057-buoc-cham-foil.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · khép môi ngân nhẹ -M: bước chậm',
    contrastSampleNote: 'Giọng mẫu chuẩn · khép môi dứt gọn -P: chập chững',
    mouthAsset4d: '/assets/4d/mouth-n-nasal-4d.png',
    articulationTip:
      'Cùng thanh nặng trên vần -âm / -âp: giữ độ ngân mũi ấm khi khép môi ở "chậm", đối chiếu với nhịp khép môi gọn ở "chập".',
  },
] as const;

const NG_NGH_MINIMAL_PAIR_DECK: readonly MinimalPairDeckCard[] = [
  {
    id: 'v30-s1-ng-ngh-nga-voi',
    stage: 'STAGE_1_ARTICULATION',
    pairBadge: 'Quy tắc NG / NGH',
    contrastBadge: 'Đối chiếu B · Đi trước e, ê, i',
    title: 'Ngà voi — Nghe nhạc',
    targetText: 'ngà voi',
    contrastText: 'nghe nhạc',
    targetAudioPath: '/audio/curriculum-v30/v30-s1-ng-ngh-nga-voi.wav',
    contrastAudioPath: '/audio/curriculum-v30/v30-s1-ng-ngh-nghe-nhac.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · ngân gốc lưỡi NG trước a: ngà voi',
    contrastSampleNote: 'Giọng mẫu chuẩn · ngân gốc lưỡi NGH trước e: nghe nhạc',
    mouthAsset4d: '/assets/4d/mouth-n-nasal-4d.png',
    articulationTip:
      'Cả NG và NGH đều nâng gốc lưỡi chạm ngạc mềm để ngân vang qua mũi; viết NGH khi đứng trước nguyên âm e, ê, i.',
  },
  {
    id: 'v30-s1-ng-ngh-ngon-doi',
    stage: 'STAGE_1_ARTICULATION',
    pairBadge: 'Nguyên âm o / i',
    contrastBadge: 'Đối chiếu B · Đi trước e, ê, i',
    title: 'Ngọn đồi — Nghỉ hè',
    targetText: 'ngọn đồi',
    contrastText: 'nghỉ hè',
    targetAudioPath: '/audio/curriculum-v30/v30-s1-ng-ngh-ngon-doi.wav',
    contrastAudioPath: '/audio/curriculum-v30/v30-s1-ng-ngh-nghi-he.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · ngân gốc lưỡi NG trước o: ngọn đồi',
    contrastSampleNote: 'Giọng mẫu chuẩn · ngân gốc lưỡi NGH trước i: nghỉ hè',
    mouthAsset4d: '/assets/4d/mouth-n-nasal-4d.png',
    articulationTip:
      'Thả lỏng đầu lưỡi ở dưới và mở nhẹ miệng để tiếng ngân ấm từ gốc lưỡi truyền đều sang nguyên âm ở cả "ngọn" và "nghỉ".',
  },
  {
    id: 'v30-s1-ng-ngh-ngo-nep',
    stage: 'STAGE_1_ARTICULATION',
    pairBadge: 'Nguyên âm ô / ê',
    contrastBadge: 'Đối chiếu B · Đi trước e, ê, i',
    title: 'Ngô nếp — Nghệ vàng',
    targetText: 'ngô nếp',
    contrastText: 'nghệ vàng',
    targetAudioPath: '/audio/curriculum-v30/v30-s1-ng-ngh-ngo-nep.wav',
    contrastAudioPath: '/audio/curriculum-v30/v30-s1-ng-ngh-nghe-vang.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · ngân gốc lưỡi NG trước ô: ngô nếp',
    contrastSampleNote: 'Giọng mẫu chuẩn · ngân gốc lưỡi NGH trước ê: nghệ vàng',
    mouthAsset4d: '/assets/4d/mouth-n-nasal-4d.png',
    articulationTip:
      'Giữ điểm ngân sâu ở gốc lưỡi rồi tròn môi sang ô ở "ngô", hoặc mở môi ngang vừa phải sang ê ở "nghệ".',
  },
  {
    id: 'v30-s1-ng-ngh-ngua-o',
    stage: 'STAGE_1_ARTICULATION',
    pairBadge: 'Nguyên âm ư / e',
    contrastBadge: 'Đối chiếu B · Đi trước e, ê, i',
    title: 'Ngựa ô — Nghé ọ',
    targetText: 'ngựa ô',
    contrastText: 'nghé ọ',
    targetAudioPath: '/audio/curriculum-v30/v30-s1-ng-ngh-ngua-o.wav',
    contrastAudioPath: '/audio/curriculum-v30/v30-s1-ng-ngh-nghe-o.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · ngân gốc lưỡi NG trước ưa: ngựa ô',
    contrastSampleNote: 'Giọng mẫu chuẩn · ngân gốc lưỡi NGH trước e: nghé ọ',
    mouthAsset4d: '/assets/4d/mouth-n-nasal-4d.png',
    articulationTip:
      'Cảm nhận độ rung ấm ở gốc mũi ngay đầu tiếng "ngựa" và "nghé", sau đó mở rộng khẩu hình theo nguyên âm phía sau.',
  },
] as const;

const C_K_Q_MINIMAL_PAIR_DECK: readonly MinimalPairDeckCard[] = [
  {
    id: 'v30-s1-c-k-q-ca-co',
    stage: 'STAGE_1_ARTICULATION',
    pairBadge: 'Quy tắc C / K',
    contrastBadge: 'Đối chiếu B · K trước e, ê, i',
    title: 'Cá cờ — Kẹo vừng',
    targetText: 'cá cờ',
    contrastText: 'kẹo vừng',
    targetAudioPath: '/audio/curriculum-v30/v30-s1-c-k-q-ca-co.wav',
    contrastAudioPath: '/audio/curriculum-v30/v30-s1-c-k-q-keo-vung.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · bật gốc lưỡi C trước a, ơ: cá cờ',
    contrastSampleNote: 'Giọng mẫu chuẩn · bật gốc lưỡi K trước e: kẹo vừng',
    mouthAsset4d: '/assets/4d/mouth-retroflex-tr-s-4d.png',
    articulationTip:
      'Âm đầu C và K cùng bật gọn từ gốc lưỡi trong khi đầu lưỡi giữ thấp sau răng dưới; viết K khi đi trước e, ê, i.',
  },
  {
    id: 'v30-s1-c-k-q-cua-dong',
    stage: 'STAGE_1_ARTICULATION',
    pairBadge: 'Nguyên âm u / i',
    contrastBadge: 'Đối chiếu B · K trước e, ê, i',
    title: 'Cua đồng — Kính mắt',
    targetText: 'cua đồng',
    contrastText: 'kính mắt',
    targetAudioPath: '/audio/curriculum-v30/v30-s1-c-k-q-cua-dong.wav',
    contrastAudioPath: '/audio/curriculum-v30/v30-s1-c-k-q-kinh-mat.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · bật gốc lưỡi C trước ua: cua đồng',
    contrastSampleNote: 'Giọng mẫu chuẩn · bật gốc lưỡi K trước i: kính mắt',
    mouthAsset4d: '/assets/4d/mouth-retroflex-tr-s-4d.png',
    articulationTip:
      'Bật gọn hơi miệng từ gốc lưỡi ở "cua" và "kính", không đẩy đầu lưỡi ra răng trước như âm T.',
  },
  {
    id: 'v30-s1-c-k-q-co-trang',
    stage: 'STAGE_1_ARTICULATION',
    pairBadge: 'Đối chiếu C / QU',
    contrastBadge: 'Đối chiếu B · QU tròn môi',
    title: 'Cò trắng — Quả quýt',
    targetText: 'cò trắng',
    contrastText: 'quả quýt',
    targetAudioPath: '/audio/curriculum-v30/v30-s1-c-k-q-co-trang.wav',
    contrastAudioPath: '/audio/curriculum-v30/v30-s1-c-k-q-qua-quyt.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · bật gốc lưỡi C môi tự nhiên: cò trắng',
    contrastSampleNote: 'Giọng mẫu chuẩn · bật gốc lưỡi QU tròn môi: quả quýt',
    mouthAsset4d: '/assets/4d/mouth-retroflex-tr-s-4d.png',
    articulationTip:
      'Ở "cò", bật gốc lưỡi với môi mở tự nhiên; ở "quả quýt", chu tròn hai môi ngay khi bật gốc lưỡi để rõ âm đệm.',
  },
  {
    id: 'v30-s1-c-k-q-cai-keo',
    stage: 'STAGE_1_ARTICULATION',
    pairBadge: 'Đối chiếu C-K / QU',
    contrastBadge: 'Đối chiếu B · QU tròn môi',
    title: 'Cái kéo — Quạt giấy',
    targetText: 'cái kéo',
    contrastText: 'quạt giấy',
    targetAudioPath: '/audio/curriculum-v30/v30-s1-c-k-q-cai-keo.wav',
    contrastAudioPath: '/audio/curriculum-v30/v30-s1-c-k-q-quat-giay.wav',
    targetSampleNote: 'Giọng mẫu chuẩn · nối liền C và K: cái kéo',
    contrastSampleNote: 'Giọng mẫu chuẩn · bật gốc lưỡi QU tròn môi: quạt giấy',
    mouthAsset4d: '/assets/4d/mouth-retroflex-tr-s-4d.png',
    articulationTip:
      'Giữ nhịp bật gốc lưỡi đều giữa "cái" và "kéo", đối chiếu với động tác chu tròn môi mở nhanh ở "quạt".',
  },
] as const;

export const VOICE_LAB_CONTRAST_GROUPS: readonly VoiceLabContrastGroup[] = [
  {
    key: 'l/n',
    label: 'Cặp L / N',
    shortCue: 'Bấm Âm N / Âm L để xem đầu lưỡi & luồng hơi mũi – miệng',
    sagittalPairHint: 'l/n',
    cards: NON_LA_MINIMAL_PAIR_DECK,
  },
  {
    key: 'tr/ch',
    label: 'Cặp TR / CH',
    shortCue: 'Bấm Âm TR / Âm CH để xem độ cong đầu lưỡi & mặt lưỡi phẳng',
    sagittalPairHint: 'tr/ch',
    cards: TR_CH_MINIMAL_PAIR_DECK,
  },
  {
    key: 's/x',
    label: 'Cặp S / X',
    shortCue: 'Bấm Âm S / Âm X để đối chiếu luồng hơi vòm trước & mặt răng',
    sagittalPairHint: 's/x',
    cards: S_X_MINIMAL_PAIR_DECK,
  },
  {
    key: 'r/d/gi',
    label: 'Nhóm R / D / GI',
    shortCue: 'Bấm Âm R / Âm D/GI để xem đầu lưỡi nâng mềm & mặt lưỡi êm',
    sagittalPairHint: 'r/d/gi',
    cards: R_D_GI_MINIMAL_PAIR_DECK,
  },
  {
    key: 'ng/ngh',
    label: 'Quy tắc NG / NGH',
    shortCue: 'Bấm Âm NG/NGH để xem gốc lưỡi chạm ngạc mềm & quy tắc đi với e, ê, i',
    sagittalPairHint: 'ng/ngh',
    cards: NG_NGH_MINIMAL_PAIR_DECK,
  },
  {
    key: 'c/k/q',
    label: 'Quy tắc C / K / QU',
    shortCue: 'Bấm Âm C/K và Âm QU để đối chiếu bật gốc lưỡi mở tự nhiên & chu tròn môi',
    sagittalPairHint: 'c/k/q',
    cards: C_K_Q_MINIMAL_PAIR_DECK,
  },
  {
    key: 'hỏi/ngã',
    label: 'Thanh Hỏi / Ngã',
    shortCue: 'Bấm Thanh Hỏi / Thanh Ngã để xem đường giọng lượn mềm & nhấn vút cao',
    sagittalPairHint: 'hỏi/ngã',
    cards: HOI_NGA_MINIMAL_PAIR_DECK,
  },
  {
    key: 'n/ng',
    label: 'Âm cuối -N / -NG',
    shortCue: 'Bấm Đuôi -N / Đuôi -NG để xem khép đầu lưỡi lợi trên & ngân gốc lưỡi',
    sagittalPairHint: 'n/ng',
    cards: CODA_N_NG_MINIMAL_PAIR_DECK,
  },
  {
    key: 't/c',
    label: 'Âm cuối -T / -C',
    shortCue: 'Bấm Đuôi -T / Đuôi -C để xem chạm gọn đầu lưỡi & khép gốc lưỡi',
    sagittalPairHint: 't/c',
    cards: CODA_T_C_MINIMAL_PAIR_DECK,
  },
  {
    key: 'm/p',
    label: 'Âm cuối -M / -P',
    shortCue: 'Bấm Đuôi -M / Đuôi -P để xem hai môi khép ngân mũi & khép dứt gọn',
    sagittalPairHint: 'm/p',
    cards: CODA_M_P_MINIMAL_PAIR_DECK,
  },
] as const;

export function resolveVoiceLabGroupFromSearch(search: string): VoiceLabContrastGroup | null {
  if (!search) return null;
  const rawGroup = new URLSearchParams(search).get('group');
  if (!rawGroup) return null;
  const normalized = rawGroup.trim().normalize('NFC').toLocaleLowerCase('vi-VN');
  if (!normalized) return null;
  return (
    VOICE_LAB_CONTRAST_GROUPS.find(
      group => group.key === normalized || group.key.replace(/\//g, '-') === normalized,
    ) ?? null
  );
}

const ALL_VOICE_LAB_CARDS: readonly MinimalPairDeckCard[] = VOICE_LAB_CONTRAST_GROUPS.flatMap(
  group => group.cards,
);

function formatSyllableAlignmentLabelVi(status: SyllableAlignmentStatus): string {
  switch (status) {
    case 'EXACT':
      return 'Khớp trọn';
    case 'TONE_SHIFT':
      return 'Gần khớp dấu thanh';
    case 'INITIAL_SHIFT':
      return 'Gần khớp âm đầu';
    case 'RHYME_NEAR':
      return 'Gần khớp vần';
    case 'MISSED':
      return 'Cần nghe lại';
  }
}

function resolveCardMouthAsset(
  targetText: string,
  fallbackAsset: string,
  groupKey?: VoiceLabContrastGroupKey,
): string {
  if (groupKey === 'n/ng' || groupKey === 'm/p' || groupKey === 'ng/ngh') {
    return '/assets/4d/mouth-n-nasal-4d.png';
  }
  if (groupKey === 'c/k/q') {
    return '/assets/4d/mouth-retroflex-tr-s-4d.png';
  }
  if (groupKey === 't/c') {
    return '/assets/4d/mouth-dental-ch-x-4d.png';
  }
  if (groupKey === 'hỏi/ngã') {
    return '/assets/4d/mouth-l-alveolar-4d.png';
  }
  const firstWord = targetText.trim().toLowerCase().normalize('NFC');
  if (firstWord.startsWith('n')) return '/assets/4d/mouth-n-nasal-4d.png';
  if (firstWord.startsWith('l')) return '/assets/4d/mouth-l-alveolar-4d.png';
  if (firstWord.startsWith('ch') || firstWord.startsWith('x')) {
    return '/assets/4d/mouth-dental-ch-x-4d.png';
  }
  if (firstWord.startsWith('tr') || firstWord.startsWith('s') || firstWord.startsWith('r')) {
    return '/assets/4d/mouth-retroflex-tr-s-4d.png';
  }
  return fallbackAsset;
}

export interface VoiceLabReadyState {
  status: 'checking' | 'ready' | 'offline';
  model: string;
  pronReady?: boolean;
  pronModel?: string | null;
}

type VoiceLabFocusVerdict = 'TARGET_HEARD' | 'FOIL_HEARD' | 'UNSURE' | 'NO_SPEECH';
type VoiceLabAudioSource = 'live-mic' | 'bundled-target' | 'bundled-mispronounced';

export type VoiceLabPronunciationUnitScore =
  | {
      expected: string;
      observed: string;
      isCorrect: boolean;
      heard?: string;
      ok?: boolean;
      gop?: number;
      margin?: number;
    }
  | {
      expected: string;
      heard: string;
      ok: boolean;
      gop?: number;
      margin?: number;
      observed?: string;
      isCorrect?: boolean;
    };

export interface VoiceLabPronunciationScore {
  overallVerdict: 'CORRECT' | 'CONFUSED' | 'UNCLEAR';
  coachingHint: string;
  modelId: string;
  calibrated?: boolean;
  latencyMs: number;
  syllables: Array<{
    text: string;
    verdict: 'CORRECT' | 'CONFUSED' | 'UNCLEAR';
    hint: string;
    initial: VoiceLabPronunciationUnitScore;
    rime: VoiceLabPronunciationUnitScore;
    tone: VoiceLabPronunciationUnitScore;
  }>;
}

function isPronUnitCorrect(unit: VoiceLabPronunciationUnitScore): boolean {
  if (typeof unit.isCorrect === 'boolean') return unit.isCorrect;
  if (typeof unit.ok === 'boolean') return unit.ok;
  return false;
}

function resolvePronUnitObserved(unit: VoiceLabPronunciationUnitScore): string {
  const raw =
    typeof unit.observed === 'string'
      ? unit.observed
      : typeof unit.heard === 'string'
        ? unit.heard
        : '';
  return raw.trim();
}

export interface VoiceLabFormattedSyllableBadges {
  readonly iniOk: boolean;
  readonly rimeOk: boolean;
  readonly toneOk: boolean;
  readonly initialLabel: string;
  readonly rimeLabel: string;
  readonly toneLabel: string;
}

export function formatVoiceLabSyllableUnitBadges(syl: {
  readonly text: string;
  readonly initial: VoiceLabPronunciationUnitScore;
  readonly rime: VoiceLabPronunciationUnitScore;
  readonly tone: VoiceLabPronunciationUnitScore;
}): VoiceLabFormattedSyllableBadges {
  const iniOk = isPronUnitCorrect(syl.initial);
  const rimeOk = isPronUnitCorrect(syl.rime);
  const toneOk = isPronUnitCorrect(syl.tone);

  const iniExpected = formatVietnameseG2pUnitDisplay('initial', syl.initial.expected, syl.text);
  const rawIniObs = resolvePronUnitObserved(syl.initial);
  const iniObserved = rawIniObs
    ? formatVietnameseG2pUnitDisplay('initial', rawIniObs, syl.text)
    : 'chưa rõ';

  const rimeExpected =
    formatVietnameseG2pUnitDisplay('rime', syl.rime.expected, syl.text) || 'chưa rõ';
  const rawRimeObs = resolvePronUnitObserved(syl.rime);
  const rimeObserved =
    (rawRimeObs && rawRimeObs !== '∅'
      ? formatVietnameseG2pUnitDisplay('rime', rawRimeObs, syl.text)
      : '') || 'chưa khép';

  const cleanToneExp = syl.tone.expected.trim();
  const toneExpected = cleanToneExp && cleanToneExp !== '∅' ? cleanToneExp : 'ngang';
  const rawToneObs = resolvePronUnitObserved(syl.tone);
  const toneObserved = rawToneObs && rawToneObs !== '∅' ? rawToneObs : 'chưa rõ';

  return {
    iniOk,
    rimeOk,
    toneOk,
    initialLabel: iniOk ? `${iniExpected} · Chuẩn` : `${iniExpected} → ${iniObserved}`,
    rimeLabel: rimeOk ? `${rimeExpected} · Chuẩn` : `${rimeExpected} → ${rimeObserved}`,
    toneLabel: toneOk ? `${toneExpected} · Chuẩn` : `${toneExpected} → ${toneObserved}`,
  };
}

export interface VoiceLabSyllableAlignmentChip {
  index: number;
  targetSyllable: string;
  observedSyllable?: string | null;
  status: SyllableAlignmentStatus;
}

export interface VoiceLabTranscribeResult {
  rawTranscript: string;
  normalizedTranscript: string;
  speechDetected: boolean;
  durationSeconds: number;
  rms: number;
  latencyMs: number;
  modelName: string;
  calibrated: boolean;
  pronunciationScore?: VoiceLabPronunciationScore | null;
  pronunciationModel?: string | null;
  syllableAlignment?: readonly VoiceLabSyllableAlignmentChip[] | null;
  targetText?: string | null;
  contrastText?: string | null;
  matchedSide?: 'PRIMARY' | 'CONTRAST' | 'NEITHER' | 'NO_SPEECH';
  focusVerdict?: VoiceLabFocusVerdict | null;
  evidence?: string | null;
  errorDirection?: 'L_TO_N' | 'N_TO_L' | 'OTHER' | null;
  contrastMargin?: number | null;
  targetLogProb?: number | null;
  foilLogProb?: number | null;
  quality?: { ok?: boolean; code?: string | null };
  evaluation?: {
    targetText: string;
    contrastText: string | null;
    feedbackCode: string;
    targetMatched: boolean;
    contrastMatched: boolean;
    companionHint?: {
      headline?: string;
      displayTips?: string[];
    } | null;
  } | null;
}

function resolveVoiceLabBaseUrl(apiUrl: string): string {
  return apiUrl.replace(/\/v1\/?$/, '');
}

function pickSupportedRecorderMimeType(): string {
  return pickIosSafeRecorderMimeType();
}

export function isSafeZeroPiiPracticePhrase(text: string): boolean {
  const cleaned = text.normalize('NFC').replace(/[\u0000-\u001F\u007F-\u009F\p{Cf}]+/gu, '').trim();
  if (!cleaned || cleaned.length > 110) return false;
  if (/[@0-9"'“”‘’«»<>\\/]/.test(cleaned)) return false;
  if (/(?<![\p{L}\p{N}])(?:bé|be|con|cháu|chau|em|bạn|ban)\s+[A-ZÀ-ỸĐ]/u.test(cleaned)) return false;
  if (
    /(?<![\p{L}\p{N}])(?:tên\s+là|ten\s+la|biệt\s+danh|biet\s+danh|bé\s+tên|be\s+ten|con\s+tên|con\s+ten)(?![\p{L}\p{N}])/iu.test(
      cleaned,
    )
  ) {
    return false;
  }
  const words = cleaned.split(/\s+/).filter(Boolean);
  return words.length >= 1 && words.length <= 12;
}

function describeAcousticLevel(rms: number, speechDetected: boolean): string {
  if (!speechDetected) return 'Chưa tách được tiếng nói rõ — hãy nói gần micro hơn';
  if (rms >= 0.06) return 'Âm lượng rõ nét, dải tần tiếng nói ổn định';
  if (rms >= 0.02) return 'Âm lượng vừa đủ, nhận diện tốt';
  return 'Âm lượng hơi nhỏ — có thể giữ micro gần hơn';
}

function formatErrorDirectionVi(
  direction?: 'L_TO_N' | 'N_TO_L' | 'OTHER' | null,
  groupKey: VoiceLabContrastGroupKey = 'l/n',
  foilDetected = false,
): string {
  if (groupKey !== 'l/n') {
    if (foilDetected) return 'Nghiêng sang vế đối B';
    if (direction === 'OTHER') return 'Lệch vần / thanh điệu khác';
    return 'Không phát hiện lệch sang vế đối';
  }
  if (direction === 'N_TO_L') return 'N → L (ngân mũi sang bật bên)';
  if (direction === 'L_TO_N') return 'L → N (bật bên sang ngân mũi)';
  if (direction === 'OTHER') return 'Lệch vần / thanh điệu khác';
  return 'Không phát hiện đảo chiều L/N';
}

export function NonLaVoiceLab({
  apiUrl = DEFAULT_API_URL,
  compact = false,
  autoProbe = true,
  initialAsrReady,
  initialRecordedAudioUrl = null,
  initialResult = null,
}: {
  apiUrl?: string;
  compact?: boolean;
  autoProbe?: boolean;
  initialAsrReady?: VoiceLabReadyState;
  initialRecordedAudioUrl?: string | null;
  initialResult?: VoiceLabTranscribeResult | null;
}) {
  const [activeGroupKey, setActiveGroupKey] = useState<VoiceLabContrastGroupKey>('l/n');
  const [selectedCardId, setSelectedCardId] = useState<string>(NON_LA_MINIMAL_PAIR_DECK[0]!.id);
  const [activeUtility, setActiveUtility] = useState<VoiceLabUtilityDrawerKey | null>(null);
  const [customTarget, setCustomTarget] = useState<string>('');
  const [customContrast, setCustomContrast] = useState<string>('');
  const [playbackRate, setPlaybackRate] = useState<0.8 | 1>(1);
  const [playingSampleKey, setPlayingSampleKey] = useState<string | null>(null);
  const [sampleAudioEl, setSampleAudioEl] = useState<HTMLAudioElement | null>(null);
  const [sampleNotice, setSampleNotice] = useState<string>('');
  const [adultVoiceConsent, setAdultVoiceConsent] = useState<boolean>(false);
  const [asrReady, setAsrReady] = useState<VoiceLabReadyState>(
    () =>
      initialAsrReady ?? {
        status: autoProbe ? 'checking' : 'offline',
        model: 'phowhisper-base-vi',
      },
  );

  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [isTranscribing, setIsTranscribing] = useState<boolean>(false);
  const [activeMicStream, setActiveMicStream] = useState<MediaStream | null>(null);
  const [recordedAudioUrl, setRecordedAudioUrl] = useState<string | null>(initialRecordedAudioUrl);
  const [replaySlow, setReplaySlow] = useState<boolean>(false);
  const [labError, setLabError] = useState<string>('');
  const [bundledSampleNote, setBundledSampleNote] = useState<string>('');
  const [lastAudioSource, setLastAudioSource] = useState<VoiceLabAudioSource | null>(null);
  const [activeProofId, setActiveProofId] = useState<string | null>(null);
  const [result, setResult] = useState<VoiceLabTranscribeResult | null>(initialResult);

  const [authToken, setAuthToken] = useState<string | null>(() => getAppSession().token);
  const [labAuthRequired, setLabAuthRequired] = useState<boolean>(false);
  const [aiCoachingBusy, setAiCoachingBusy] = useState<boolean>(false);
  const [aiCoachingAnswer, setAiCoachingAnswer] = useState<string>('');
  const [aiCoachingMeta, setAiCoachingMeta] = useState<string>('');

  const mountedRef = useRef<boolean>(true);
  const sampleAudioRef = useRef<HTMLAudioElement | null>(null);
  const replayAudioRef = useRef<HTMLAudioElement | null>(null);
  const sampleControllerRef = useRef<SamplePlaybackController | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const pcmTapRef = useRef<WebAudioLosslessWavTap | null>(null);
  const webAudioStopRef = useRef<(() => void) | null>(null);
  const consentCheckboxRef = useRef<HTMLInputElement | null>(null);
  const activeStreamRef = useRef<MediaStream | null>(null);
  const cancelledRecordingRef = useRef<boolean>(false);
  const recordGenRef = useRef<number>(0);
  const pendingMicRef = useRef<boolean>(false);
  const adultVoiceConsentRef = useRef<boolean>(false);
  const stopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recordedUrlRef = useRef<string | null>(null);
  const transcribeGenRef = useRef<number>(0);
  const transcribeAbortRef = useRef<AbortController | null>(null);
  const aiCoachGenRef = useRef<number>(0);
  const aiCoachAbortRef = useRef<AbortController | null>(null);
  const recordBtnRef = useRef<HTMLButtonElement | null>(null);
  const stopBtnRef = useRef<HTMLButtonElement | null>(null);
  const shouldRestoreRecorderFocusRef = useRef<boolean>(false);

  if (!sampleControllerRef.current) {
    sampleControllerRef.current = createSamplePlaybackController({
      speakerTailMs: 0,
      errorMessage: SAMPLE_PLAYBACK_ERROR_MESSAGE,
      onStateChange: snap => {
        if (!mountedRef.current) return;
        setPlayingSampleKey(snap.isPlaying ? snap.playingItemKey : null);
      },
      onPlaybackError: message => {
        if (!mountedRef.current) return;
        setSampleNotice(message || SAMPLE_PLAYBACK_ERROR_MESSAGE);
      },
    });
  }

  useEffect(() => {
    return subscribeMemorySession(() => {
      setAuthToken(getAppSession().token);
    });
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const matchedGroup = resolveVoiceLabGroupFromSearch(window.location.search);
    if (matchedGroup && matchedGroup.cards[0]) {
      setActiveGroupKey(matchedGroup.key);
      setSelectedCardId(matchedGroup.cards[0].id);
    }
  }, []);

  const abortActiveRecording = useCallback(() => {
    recordGenRef.current += 1;
    pendingMicRef.current = false;
    cancelledRecordingRef.current = true;
    if (stopTimerRef.current) {
      clearTimeout(stopTimerRef.current);
      stopTimerRef.current = null;
    }
    pcmTapRef.current?.dispose();
    pcmTapRef.current = null;
    webAudioStopRef.current = null;
    const rec = mediaRecorderRef.current;
    mediaRecorderRef.current = null;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        // Ignore recorder stop race on teardown.
      }
    }
    const stream = activeStreamRef.current;
    activeStreamRef.current = null;
    stopMediaStreamTracks(stream);
    if (mountedRef.current) {
      setActiveMicStream(null);
      setIsRecording(false);
    }
  }, []);

  const cancelInFlightLabRequests = useCallback(() => {
    transcribeGenRef.current += 1;
    transcribeAbortRef.current?.abort();
    transcribeAbortRef.current = null;
    aiCoachGenRef.current += 1;
    aiCoachAbortRef.current?.abort();
    aiCoachAbortRef.current = null;
    if (mountedRef.current) {
      setIsTranscribing(false);
      setAiCoachingBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!shouldRestoreRecorderFocusRef.current) return;
    shouldRestoreRecorderFocusRef.current = false;
    if (isRecording) {
      stopBtnRef.current?.focus();
    } else {
      recordBtnRef.current?.focus();
    }
  }, [isRecording]);

  useEffect(() => {
    mountedRef.current = true;
    const onVisibility = () => {
      if (document.hidden) {
        sampleControllerRef.current?.invalidate();
        setPlayingSampleKey(null);
        if (replayAudioRef.current && !replayAudioRef.current.paused) {
          replayAudioRef.current.pause();
        }
        abortActiveRecording();
        cancelInFlightLabRequests();
      }
    };
    const onPageHide = () => {
      sampleControllerRef.current?.invalidate();
      abortActiveRecording();
      cancelInFlightLabRequests();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      mountedRef.current = false;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      abortActiveRecording();
      cancelInFlightLabRequests();
      sampleControllerRef.current?.invalidate({ releaseElement: true, silent: true });
      if (recordedUrlRef.current) {
        URL.revokeObjectURL(recordedUrlRef.current);
        recordedUrlRef.current = null;
      }
    };
  }, [abortActiveRecording, cancelInFlightLabRequests]);

  useEffect(() => {
    if (!autoProbe) return;
    let cancelled = false;
    const baseUrl = resolveVoiceLabBaseUrl(apiUrl);
    fetch(`${baseUrl}/voice-lab/ready`, { signal: AbortSignal.timeout(6000) })
      .then(async res => {
        const body = (await res.json().catch(() => ({}))) as {
          ready?: boolean;
          model?: string;
          pronReady?: boolean;
          pronModel?: string | null;
        };
        if (cancelled) return;
        const pronReady = Boolean(body.pronReady);
        const pronModel = typeof body.pronModel === 'string' ? body.pronModel : null;
        if (res.ok && body.ready) {
          setAsrReady({
            status: 'ready',
            model: body.model || 'phowhisper-base-vi',
            pronReady,
            pronModel,
          });
        } else {
          setAsrReady({
            status: 'offline',
            model: body.model || 'phowhisper-base-vi',
            pronReady,
            pronModel,
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAsrReady({
            status: 'offline',
            model: 'phowhisper-base-vi',
            pronReady: false,
            pronModel: null,
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [apiUrl, autoProbe]);

  const activeGroup = useMemo(
    () =>
      VOICE_LAB_CONTRAST_GROUPS.find(group => group.key === activeGroupKey) ??
      VOICE_LAB_CONTRAST_GROUPS[0]!,
    [activeGroupKey],
  );

  const activeCard = useMemo(
    () =>
      ALL_VOICE_LAB_CARDS.find(c => c.id === selectedCardId) ??
      activeGroup.cards[0] ??
      NON_LA_MINIMAL_PAIR_DECK[0]!,
    [activeGroup.cards, selectedCardId],
  );

  const activeProof = useMemo(
    () => VOICE_LAB_MISPRONOUNCED_PROOFS.find(p => p.id === activeProofId) ?? null,
    [activeProofId],
  );

  const effectiveTarget = activeProof
    ? activeProof.targetText
    : customTarget.trim()
      ? normalizeVietnameseText(customTarget)
      : activeCard.targetText;
  const effectiveContrast = activeProof
    ? activeProof.contrastText
    : customTarget.trim()
      ? customContrast.trim()
        ? normalizeVietnameseText(customContrast)
        : ''
      : activeCard.contrastText;

  const autoDerivedCustomContrast = useMemo(() => {
    if (activeProof || !customTarget.trim() || customContrast.trim()) {
      return '';
    }
    return deriveVoiceLabPreviewMinimalFoil(effectiveTarget);
  }, [activeProof, customContrast, customTarget, effectiveTarget]);

  const targetPhonetics = useMemo(
    () => describeVietnamesePhonetics(effectiveTarget),
    [effectiveTarget],
  );

  const localCompanionTips = useMemo(() => {
    const hint = buildVietnamesePhonologicalCompanionHint({
      targetText: effectiveTarget,
      audience: 'ADULT_COMPANION_ONLY',
    });
    return selectCompanionDisplayTips(hint, 3);
  }, [effectiveTarget]);

  function handleRateChange(nextRate: 0.8 | 1) {
    setPlaybackRate(nextRate);
    if (sampleAudioRef.current) {
      try {
        sampleAudioRef.current.playbackRate = nextRate;
      } catch {
        // Ignore live playbackRate updates on unsupported runtimes.
      }
    }
  }

  function updateRecordedBlobUrl(blob: Blob) {
    if (recordedUrlRef.current) {
      URL.revokeObjectURL(recordedUrlRef.current);
    }
    const nextUrl = URL.createObjectURL(blob);
    recordedUrlRef.current = nextUrl;
    setRecordedAudioUrl(nextUrl);
  }

  function handlePlayReferenceSample(slot: 'target' | 'contrast') {
    resumeSharedMediaAudioContext();
    setSampleNotice('');
    const itemKey = `${activeCard.id}:${slot}`;
    const snap = sampleControllerRef.current?.snapshot();
    if (snap?.isPlaying && snap.playingItemKey === itemKey) {
      sampleControllerRef.current?.invalidate();
      setPlayingSampleKey(null);
      return;
    }

    const rawPath = slot === 'target' ? activeCard.targetAudioPath : activeCard.contrastAudioPath;
    const resolvedHref = resolveMediaHref(apiUrl, rawPath);
    if (!resolvedHref) {
      setSampleNotice(SAMPLE_PLAYBACK_ERROR_MESSAGE);
      return;
    }

    let el = sampleAudioRef.current;
    if (!el) {
      el = new Audio();
      sampleAudioRef.current = el;
      setSampleAudioEl(el);
    }

    sampleControllerRef.current?.startPlayback({
      itemKey,
      audio: el,
      src: resolvedHref,
      playbackRate,
      configureAudio: targetAudio => {
        configureCrossOriginSampleAudio(targetAudio, resolvedHref);
      },
    });
  }

  async function sendAudioToVoiceLab(
    audioBlob: Blob,
    contentType: string,
    options?: {
      existingGen?: number;
      existingController?: AbortController;
      overrideTargetText?: string;
      overrideContrastText?: string;
      source?: VoiceLabAudioSource;
    },
  ) {
    const reqGen = options?.existingGen ?? ++transcribeGenRef.current;
    const controller =
      options?.existingController ??
      (() => {
        transcribeAbortRef.current?.abort();
        const next = new AbortController();
        transcribeAbortRef.current = next;
        return next;
      })();
    const source: VoiceLabAudioSource = options?.source ?? 'live-mic';
    const targetSnapshot = options?.overrideTargetText ?? effectiveTarget;
    const contrastSnapshot =
      options?.overrideContrastText !== undefined ? options.overrideContrastText : effectiveContrast;
    setIsTranscribing(true);
    setLabError('');
    setLabAuthRequired(false);
    setLastAudioSource(source);
    try {
      const baseUrl = resolveVoiceLabBaseUrl(apiUrl);
      const headers: Record<string, string> = {
        'Content-Type': contentType || 'audio/webm',
        'X-Adult-Voice-Consent':
          source !== 'live-mic' || adultVoiceConsentRef.current ? 'confirmed' : 'missing',
        'X-Target-Text': encodeURIComponent(targetSnapshot),
      };
      if (contrastSnapshot) {
        headers['X-Contrast-Text'] = encodeURIComponent(contrastSnapshot);
      }
      if (authToken && authToken.trim().length > 0) {
        headers.Authorization = `Bearer ${authToken.trim()}`;
      }
      const res = await fetch(`${baseUrl}/voice-lab/transcribe`, {
        method: 'POST',
        headers,
        body: audioBlob,
        signal: controller.signal,
      });
      const data = (await res.json().catch(() => ({}))) as VoiceLabTranscribeResult & {
        message?: string;
        code?: string;
      };
      if (!mountedRef.current || transcribeGenRef.current !== reqGen) return;
      if (!res.ok) {
        const isUnauthenticated = res.status === 401 || data.code === 'UNAUTHENTICATED';
        setLabAuthRequired(isUnauthenticated);
        setLabError(
          data.code === 'SPEECH_UNAVAILABLE'
            ? 'Bộ nhận diện giọng nói đang khởi động hoặc tạm bận. Hãy chờ vài giây rồi thử lại.'
            : isUnauthenticated
              ? 'Vui lòng đăng nhập để chấm giọng trực tiếp trên máy chủ.'
              : 'Chưa thể phân tích bản thu lúc này. Mời bạn thử thu lại ngắn gọn 2 đến 5 giây.',
        );
        return;
      }
      setResult(data);
      setAsrReady(prev => ({
        status: 'ready',
        model: data.modelName || prev.model,
        pronReady: Boolean(data.pronunciationModel || data.pronunciationScore || prev.pronReady),
        pronModel:
          data.pronunciationModel ?? data.pronunciationScore?.modelId ?? prev.pronModel ?? null,
      }));
      if (source !== 'live-mic') {
        setBundledSampleNote('Đang gửi tệp mẫu tổng hợp có sẵn — không bật micro');
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      if (mountedRef.current && transcribeGenRef.current === reqGen) {
        setLabError('Không kết nối được bộ nhận diện giọng nói. Vui lòng thử lại sau ít giây.');
      }
    } finally {
      if (transcribeAbortRef.current === controller) {
        transcribeAbortRef.current = null;
      }
      if (mountedRef.current && transcribeGenRef.current === reqGen) {
        setIsTranscribing(false);
      }
    }
  }

  async function handleStartRecording() {
    if (isRecording || pendingMicRef.current) return;
    resumeSharedMediaAudioContext();
    if (!adultVoiceConsent) {
      setLabError('Vui lòng tích ô Người lớn thử giọng ngay phía trên nút thu âm để mở micro.');
      try {
        consentCheckboxRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      } catch {
        // Ignore scrollIntoView limitations.
      }
      consentCheckboxRef.current?.focus();
      return;
    }
    const gestureAudioCtx = createUnlockedAudioContextInGesture();
    sampleControllerRef.current?.invalidate();
    setPlayingSampleKey(null);
    setLabError('');
    setBundledSampleNote('');
    setActiveProofId(null);
    setAiCoachingAnswer('');

    if (!canBrowserCaptureMicrophoneAudio()) {
      safeCloseAudioContext(gestureAudioCtx);
      setLabError('Trình duyệt hiện tại chưa mở quyền micro. Bạn có thể bấm nút Thử tệp mẫu có sẵn bên cạnh.');
      return;
    }

    pendingMicRef.current = true;
    webAudioStopRef.current = null;
    const myGen = ++recordGenRef.current;
    cancelledRecordingRef.current = false;
    let openedStream: MediaStream | null = null;

    try {
      const stream = await acquireIosSafeMicStream({
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      });
      pendingMicRef.current = false;
      openedStream = stream;
      if (!mountedRef.current || recordGenRef.current !== myGen || !adultVoiceConsentRef.current || document.hidden) {
        safeCloseAudioContext(gestureAudioCtx);
        stopMediaStreamTracks(stream);
        return;
      }
      await ensureAudioContextRunning(gestureAudioCtx);
      if (!mountedRef.current || recordGenRef.current !== myGen || !adultVoiceConsentRef.current || document.hidden) {
        safeCloseAudioContext(gestureAudioCtx);
        stopMediaStreamTracks(stream);
        return;
      }
      activeStreamRef.current = stream;
      setActiveMicStream(stream);
      const mimeType = pickSupportedRecorderMimeType();
      let recorder: MediaRecorder | null = null;
      if (typeof MediaRecorder !== 'undefined') {
        if (mimeType) {
          try {
            recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 96000 });
          } catch {
            try {
              recorder = new MediaRecorder(stream, { mimeType });
            } catch {
              recorder = null;
            }
          }
        }
        if (!recorder) {
          try {
            recorder = new MediaRecorder(stream, { audioBitsPerSecond: 96000 });
          } catch {
            try {
              recorder = new MediaRecorder(stream);
            } catch {
              recorder = null;
            }
          }
        }
      }
      mediaRecorderRef.current = recorder;
      pcmTapRef.current?.dispose();
      const pcmTap = attachWebAudioLosslessWavTap(stream, {
        unlockedAudioContext: gestureAudioCtx,
        enableAnalyserFallback: !recorder,
      });
      pcmTapRef.current = pcmTap;
      if (!recorder && !pcmTap) {
        safeCloseAudioContext(gestureAudioCtx);
        throw new Error('UNSUPPORTED_AUDIO_CAPTURE');
      }
      const chunks: Blob[] = [];
      let finalized = false;

      const handleFinalizeCapture = async () => {
        if (finalized) return;
        finalized = true;
        webAudioStopRef.current = null;
        stopMediaStreamTracks(stream);
        if (activeStreamRef.current === stream) {
          activeStreamRef.current = null;
        }
        if (mediaRecorderRef.current === recorder) {
          mediaRecorderRef.current = null;
        }
        if (!mountedRef.current) {
          pcmTap?.dispose();
          if (pcmTapRef.current === pcmTap) pcmTapRef.current = null;
          return;
        }
        setActiveMicStream(null);
        setIsRecording(false);
        if (stopTimerRef.current) {
          clearTimeout(stopTimerRef.current);
          stopTimerRef.current = null;
        }
        if (cancelledRecordingRef.current || recordGenRef.current !== myGen) {
          pcmTap?.dispose();
          if (pcmTapRef.current === pcmTap) pcmTapRef.current = null;
          return;
        }
        if (pcmTapRef.current === pcmTap) {
          pcmTapRef.current = null;
        }
        const losslessWav = pcmTap?.stopAndEncodeWav({ allowQuietOrShort: !recorder }) ?? null;
        const fallbackMime = resolveRecordedBlobMimeType(recorder, chunks, mimeType);
        let recordedBlob: Blob;
        if (losslessWav && losslessWav.size > 44) {
          recordedBlob = losslessWav;
        } else {
          const rawBlob = new Blob(chunks, { type: fallbackMime });
          const decodedWav = await tryDecodeMediaBlobTo16kWav(rawBlob, encodeFloat32ChunksToWavBlob);
          recordedBlob = decodedWav && decodedWav.size > 44 ? decodedWav : rawBlob;
        }
        const finalMime = recordedBlob.type || fallbackMime;
        if (recordedBlob.size < 256) {
          setLabError('Bản thu quá ngắn. Hãy giữ nhịp nói tự nhiên khoảng 1 đến 3 giây rồi bấm dừng.');
          return;
        }
        updateRecordedBlobUrl(recordedBlob);
        void sendAudioToVoiceLab(recordedBlob, finalMime, { source: 'live-mic' });
      };

      if (recorder) {
        recorder.ondataavailable = event => {
          if (event.data && event.data.size > 0) {
            chunks.push(event.data);
          }
        };
        recorder.onstop = () => {
          void handleFinalizeCapture();
        };
        startMediaRecorderWithTimeslice(recorder, 200);
      } else {
        webAudioStopRef.current = () => {
          void handleFinalizeCapture();
        };
      }

      shouldRestoreRecorderFocusRef.current = true;
      setIsRecording(true);
      stopTimerRef.current = setTimeout(() => {
        if (recorder) {
          if (mediaRecorderRef.current === recorder && recorder.state === 'recording') {
            requestAndStopMediaRecorder(recorder);
          }
        } else if (webAudioStopRef.current) {
          const stopFn = webAudioStopRef.current;
          webAudioStopRef.current = null;
          stopFn();
        }
      }, 7500);
    } catch {
      safeCloseAudioContext(gestureAudioCtx);
      pendingMicRef.current = false;
      webAudioStopRef.current = null;
      pcmTapRef.current?.dispose();
      pcmTapRef.current = null;
      stopMediaStreamTracks(openedStream);
      if (activeStreamRef.current === openedStream) {
        activeStreamRef.current = null;
      }
      if (mountedRef.current) {
        setActiveMicStream(null);
        setIsRecording(false);
        setLabError('Không mở được micro. Vui lòng cấp quyền micro cho trình duyệt hoặc bấm Thử tệp mẫu có sẵn.');
      }
    }
  }

  function handleStopRecording() {
    if (stopTimerRef.current) {
      clearTimeout(stopTimerRef.current);
      stopTimerRef.current = null;
    }
    shouldRestoreRecorderFocusRef.current = true;
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state === 'recording') {
      requestAndStopMediaRecorder(recorder);
      return;
    }
    if (webAudioStopRef.current) {
      const stopFn = webAudioStopRef.current;
      webAudioStopRef.current = null;
      stopFn();
    }
  }

  async function runBundledWavProbe(params: {
    rawAudioPath: string;
    targetText: string;
    contrastText: string;
    source: 'bundled-target' | 'bundled-mispronounced';
    proofId: string | null;
  }) {
    resumeSharedMediaAudioContext();
    sampleControllerRef.current?.invalidate();
    setPlayingSampleKey(null);
    cancelInFlightLabRequests();
    setLabError('');
    setAiCoachingAnswer('');
    setActiveProofId(params.proofId);
    setBundledSampleNote('Đang gửi tệp mẫu tổng hợp có sẵn — không bật micro');

    const resolvedHref = resolveMediaHref(apiUrl, params.rawAudioPath);
    if (!resolvedHref) {
      setLabError('Không tìm thấy tệp âm thanh mẫu.');
      return;
    }
    const reqGen = ++transcribeGenRef.current;
    const controller = new AbortController();
    transcribeAbortRef.current = controller;
    setIsTranscribing(true);
    try {
      const sampleRes = await fetch(resolvedHref, { signal: controller.signal });
      if (!sampleRes.ok) {
        throw new Error('SAMPLE_FETCH_FAILED');
      }
      const wavBlob = await sampleRes.blob();
      if (!mountedRef.current || transcribeGenRef.current !== reqGen) return;
      updateRecordedBlobUrl(wavBlob);
      await sendAudioToVoiceLab(wavBlob, 'audio/wav', {
        existingGen: reqGen,
        existingController: controller,
        overrideTargetText: params.targetText,
        overrideContrastText: params.contrastText,
        source: params.source,
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      if (mountedRef.current && transcribeGenRef.current === reqGen) {
        setIsTranscribing(false);
        setLabError('Không tải được tệp âm thanh mẫu để thử nhanh.');
      }
    }
  }

  async function handleTestWithCuratedSample() {
    const sampleTarget =
      !customTarget.trim() && activeCard.sampleTestTargetText
        ? activeCard.sampleTestTargetText
        : effectiveTarget;
    await runBundledWavProbe({
      rawAudioPath: activeCard.targetAudioPath,
      targetText: sampleTarget,
      contrastText: effectiveContrast,
      source: 'bundled-target',
      proofId: null,
    });
  }

  async function handleTestMispronouncedProof(proof: MispronouncedProofCase) {
    setActiveGroupKey('l/n');
    setCustomTarget('');
    setCustomContrast('');
    if (proof.targetText === 'no') {
      setSelectedCardId('ln-mp-no-lo');
    } else if (proof.targetText === 'nón lá') {
      setSelectedCardId('ln-non-la');
    }
    await runBundledWavProbe({
      rawAudioPath: proof.audioPath,
      targetText: proof.targetText,
      contrastText: proof.contrastText,
      source: 'bundled-mispronounced',
      proofId: proof.id,
    });
  }

  function handleReplayRecordedVoice() {
    resumeSharedMediaAudioContext();
    if (!replayAudioRef.current || !recordedAudioUrl) return;
    try {
      replayAudioRef.current.playbackRate = replaySlow ? 0.8 : 1.0;
    } catch {
      // Ignore live playbackRate updates on unsupported runtimes.
    }
    replayAudioRef.current.currentTime = 0;
    void replayAudioRef.current.play().catch(() => undefined);
  }

  function handleToggleReplaySlow() {
    resumeSharedMediaAudioContext();
    const nextSlow = !replaySlow;
    const nextRate = nextSlow ? 0.8 : 1.0;
    setReplaySlow(nextSlow);
    if (!replayAudioRef.current || !recordedAudioUrl) return;
    try {
      replayAudioRef.current.playbackRate = nextRate;
    } catch {
      // Ignore live playbackRate updates on unsupported runtimes.
    }
    replayAudioRef.current.currentTime = 0;
    void replayAudioRef.current.play().catch(() => undefined);
  }

  async function handleAskGeminiCompanion() {
    if (aiCoachingBusy) return;
    const reqGen = ++aiCoachGenRef.current;
    aiCoachAbortRef.current?.abort();
    const controller = new AbortController();
    aiCoachAbortRef.current = controller;
    setAiCoachingBusy(true);
    setAiCoachingAnswer('');
    setAiCoachingMeta('');
    try {
      const tokenToUse = authToken;
      if (!tokenToUse) {
        setAiCoachingAnswer('Vui lòng đăng nhập tài khoản Người lớn để nhận gợi ý trò chơi đồng hành tại nhà.');
        return;
      }

      const candidateTarget = result?.targetText || effectiveTarget;
      const candidateContrast = result?.contrastText || effectiveContrast;
      const safeTarget = isSafeZeroPiiPracticePhrase(candidateTarget)
        ? candidateTarget
        : activeCard.targetText;
      const safeContrast =
        candidateContrast && isSafeZeroPiiPracticePhrase(candidateContrast)
          ? candidateContrast
          : '';
      const contrastClause = safeContrast ? ` phân biệt nhẹ nhàng với "${safeContrast}"` : '';
      const question = `Hướng dẫn phụ huynh cách đồng hành vui vẻ luyện nói cụm từ vựng "${safeTarget}"${contrastClause} tại nhà?`;

      const res = await fetch(`${apiUrl}/ai/help`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tokenToUse}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ question }),
        signal: controller.signal,
      });
      const body = (await res.json().catch(() => ({}))) as {
        answer?: string;
        aiBadge?: string;
        disclaimer?: string;
        modelId?: string;
        provenance?: { modelId?: string; validatorResult?: string };
      };
      if (!mountedRef.current || aiCoachGenRef.current !== reqGen) return;
      if (!res.ok || !body.answer) {
        setAiCoachingAnswer('Dịch vụ gợi ý đồng hành đang bận. Bạn có thể tham khảo mẹo khẩu hình bên trên.');
        return;
      }
      setAiCoachingAnswer(body.answer);
      const badgeLabel = body.aiBadge ?? 'Do AI tạo';
      const disclaimerLabel = body.disclaimer ?? 'Có thể chưa chính xác';
      setAiCoachingMeta(`${badgeLabel} · ${disclaimerLabel} · Chỉ gửi từ vựng`);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      if (mountedRef.current && aiCoachGenRef.current === reqGen) {
        setAiCoachingAnswer('Không kết nối được dịch vụ gợi ý đồng hành lúc này.');
      }
    } finally {
      if (aiCoachAbortRef.current === controller) {
        aiCoachAbortRef.current = null;
      }
      if (mountedRef.current && aiCoachGenRef.current === reqGen) {
        setAiCoachingBusy(false);
      }
    }
  }

  const evaluatedTargetLabel = result?.targetText || result?.evaluation?.targetText || effectiveTarget;
  const displayContrastText =
    effectiveContrast ||
    autoDerivedCustomContrast ||
    (result?.contrastText ?? result?.evaluation?.contrastText ?? '');
  const evaluatedContrastLabel =
    result?.contrastText ?? result?.evaluation?.contrastText ?? displayContrastText;

  const isFoilDetected = Boolean(
    result &&
      (result.focusVerdict === 'FOIL_HEARD' ||
        result.matchedSide === 'CONTRAST' ||
        result.evaluation?.contrastMatched),
  );
  const isTargetConfirmed = Boolean(
    result &&
      !isFoilDetected &&
      (result.focusVerdict === 'TARGET_HEARD' ||
        (!result.focusVerdict && result.evaluation?.targetMatched)),
  );
  const isMispronouncedFalseAccept = Boolean(
    isTargetConfirmed && lastAudioSource === 'bundled-mispronounced',
  );

  const landingState: 'idle' | 'target' | 'contrast' | 'retry' = !result
    ? 'idle'
    : isFoilDetected
      ? 'contrast'
      : isTargetConfirmed && !isMispronouncedFalseAccept
        ? 'target'
        : 'retry';

  const tipList: readonly string[] =
    result?.evaluation?.companionHint?.displayTips && result.evaluation.companionHint.displayTips.length > 0
      ? result.evaluation.companionHint.displayTips
      : !customTarget.trim() && !activeProof && activeGroupKey !== 'l/n'
        ? [activeCard.articulationTip, ...localCompanionTips.slice(0, 2)]
        : localCompanionTips.length > 0
          ? localCompanionTips
          : [activeCard.articulationTip];

  const safeLabTranscript = result
    ? sanitizeObservedTranscriptForCompanion(result.normalizedTranscript || result.rawTranscript)
    : null;

  const voiceLabAiScore = result
    ? computeEncouragingAiScore({
        targetText: evaluatedTargetLabel,
        acceptedAnswers: [evaluatedTargetLabel],
        feedbackCode:
          isTargetConfirmed && !isMispronouncedFalseAccept
            ? 'TARGET_MATCHED'
            : !result.speechDetected || result.quality?.ok === false
              ? 'RECORD_AGAIN'
              : 'NEEDS_REVIEW',
        transcript: safeLabTranscript ?? '',
        speechDetected: result.speechDetected,
      })
    : null;

  const utteranceAlignment = useMemo(() => {
    if (!result) return null;
    return analyzeVietnameseUtteranceAlignment(
      evaluatedTargetLabel,
      safeLabTranscript ?? '',
      '7-8',
      [evaluatedTargetLabel],
    );
  }, [evaluatedTargetLabel, result, safeLabTranscript]);

  const resolvedMouthThumb = resolveCardMouthAsset(
    evaluatedTargetLabel,
    utteranceAlignment?.mouthAsset4d || activeCard.mouthAsset4d,
    !customTarget.trim() && !activeProof ? activeGroupKey : undefined,
  );

  const activePhonologicalPair = useMemo<string>(() => {
    if (!customTarget.trim() && !activeProof) {
      if (activeCard.id.startsWith('tr-ch')) return 'tr/ch';
      if (activeCard.id.startsWith('s-x')) return 's/x';
      return activeGroup.sagittalPairHint;
    }
    if (activeProof) {
      return 'l/n';
    }
    const detectedCustomGroup = detectVoiceLabCustomPhonologicalPair(
      effectiveTarget,
      displayContrastText,
    );
    if (detectedCustomGroup) {
      return detectedCustomGroup;
    }
    return activeGroup.sagittalPairHint;
  }, [
    activeCard.id,
    activeGroup.sagittalPairHint,
    activeProof,
    customTarget,
    displayContrastText,
    effectiveTarget,
  ]);

  const primaryDeckCards = useMemo(
    () => (activeGroup.key === 'l/n' ? NON_LA_MINIMAL_PAIR_DECK.slice(0, 6) : activeGroup.cards),
    [activeGroup],
  );

  useEffect(() => {
    if (isRecording || isTranscribing) return;
    const activeIdx = primaryDeckCards.findIndex(card => card.id === activeCard.id);
    const nextCard =
      activeIdx >= 0 && primaryDeckCards.length > 1
        ? primaryDeckCards[(activeIdx + 1) % primaryDeckCards.length]
        : primaryDeckCards[0];
    preloadAudioUrls([
      resolveMediaHref(apiUrl, activeCard.targetAudioPath),
      resolveMediaHref(apiUrl, activeCard.contrastAudioPath),
      resolveMediaHref(apiUrl, nextCard?.targetAudioPath),
      resolveMediaHref(apiUrl, nextCard?.contrastAudioPath),
    ]);
  }, [
    activeCard.contrastAudioPath,
    activeCard.id,
    activeCard.targetAudioPath,
    apiUrl,
    isRecording,
    isTranscribing,
    primaryDeckCards,
  ]);

  function selectDeckCard(cardId: string, nextGroupKey?: VoiceLabContrastGroupKey) {
    sampleControllerRef.current?.invalidate();
    setPlayingSampleKey(null);
    cancelInFlightLabRequests();
    if (nextGroupKey) {
      setActiveGroupKey(nextGroupKey);
    }
    setSelectedCardId(cardId);
    setCustomTarget('');
    setCustomContrast('');
    setBundledSampleNote('');
    setActiveProofId(null);
    setResult(null);
    setAiCoachingAnswer('');
    setAiCoachingMeta('');
  }

  function handleSelectContrastGroup(nextGroup: VoiceLabContrastGroup) {
    selectDeckCard(nextGroup.cards[0]!.id, nextGroup.key);
  }

  function toggleUtilityDrawer(drawer: VoiceLabUtilityDrawerKey) {
    setActiveUtility(prev => (prev === drawer ? null : drawer));
  }

  const HeadingTag = compact ? 'h2' : 'h1';
  const groupTabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  return (
    <section
      className={compact ? 'panel voice-lab-shell voice-lab-compact' : 'panel voice-lab-shell'}
      data-testid="voice-lab.root"
      aria-label="Phòng thử giọng trực tiếp và 10 nhóm đối chiếu âm tiếng Việt"
    >
      <div className="voice-lab-header">
        <div className="voice-lab-title-group">
          <div className="voice-lab-badges-row">
            <span
              className={asrReady.status === 'ready' ? 'badge badge-done' : 'badge badge-info'}
              data-testid="voice-lab.asr-badge"
            >
              {asrReady.status === 'ready'
                ? 'Bộ nhận diện giọng nói & âm tiết sẵn sàng'
                : asrReady.status === 'checking'
                  ? 'Đang kiểm tra bộ nhận diện giọng nói…'
                  : 'Chế độ chờ kết nối bộ nhận diện'}
            </span>
            <span className="badge badge-info">Chỉ xử lý tạm thời · Không lưu tệp thu thử</span>
          </div>
          <HeadingTag>
            Phòng Thử Giọng Nón Lá — Đối Chiếu 10 Nhóm Âm &amp; Khẩu Hình Tiếng Việt
          </HeadingTag>
          <p className="muted">
            Nghe giọng mẫu ở nhịp chậm rõ 0,8× hoặc tự nhiên 1,0× qua 10 nhóm âm và chính tả tiếng
            Việt, xem mặt cắt vị trí môi lưỡi và thử thu micro trực tiếp.
          </p>
        </div>

        <div className="voice-lab-rate-box" role="group" aria-label="Tốc độ nghe giọng mẫu phòng thử giọng">
          <button
            type="button"
            className={playbackRate === 0.8 ? 'chip-btn active' : 'chip-btn'}
            aria-pressed={playbackRate === 0.8}
            onClick={() => handleRateChange(0.8)}
            data-testid="voice-lab.rate-slow"
          >
            <PopIcon name="turtle" size={16} />
            <span>0,8× Chậm rõ</span>
          </button>
          <button
            type="button"
            className={playbackRate === 1 ? 'chip-btn active' : 'chip-btn'}
            aria-pressed={playbackRate === 1}
            onClick={() => handleRateChange(1)}
            data-testid="voice-lab.rate-normal"
          >
            <PopIcon name="play" size={16} />
            <span>1,0× Tự nhiên</span>
          </button>
          {compact ? (
            <Link href="/voice-lab" className="button-link" data-testid="voice-lab.open-full">
              <span>Mở toàn màn hình</span>
              <PopIcon name="arrow-right" size={15} />
            </Link>
          ) : (
            <Link
              href="/non-la-jump"
              className="secondary button-link"
              data-testid="voice-lab.open-nonla-jump"
            >
              <PopIcon name="rocket" size={16} />
              <span>Trò chơi Nón Lá · Nói &amp; Nhảy</span>
            </Link>
          )}
        </div>
      </div>

      <div
        className="voicelab-group-bar"
        role="tablist"
        aria-label="Chọn nhóm âm đối chiếu tiếng Việt"
        data-testid="voicelab.group-switcher"
      >
        {VOICE_LAB_CONTRAST_GROUPS.map((group, idx) => {
          const isGroupSelected = activeGroup.key === group.key;
          return (
            <button
              key={group.key}
              ref={el => {
                groupTabRefs.current[idx] = el;
              }}
              type="button"
              role="tab"
              tabIndex={isGroupSelected ? 0 : -1}
              aria-selected={isGroupSelected}
              className={isGroupSelected ? 'voicelab-group-pill active' : 'voicelab-group-pill'}
              onClick={() => handleSelectContrastGroup(group)}
              onKeyDown={ev => {
                if (ev.ctrlKey || ev.altKey || ev.metaKey) return;
                const total = VOICE_LAB_CONTRAST_GROUPS.length;
                let nextIdx = -1;
                if (ev.key === 'ArrowRight') nextIdx = (idx + 1) % total;
                else if (ev.key === 'ArrowLeft') nextIdx = (idx - 1 + total) % total;
                else if (ev.key === 'Home') nextIdx = 0;
                else if (ev.key === 'End') nextIdx = total - 1;
                if (nextIdx >= 0) {
                  ev.preventDefault();
                  const nextGroup = VOICE_LAB_CONTRAST_GROUPS[nextIdx];
                  if (nextGroup) {
                    handleSelectContrastGroup(nextGroup);
                    groupTabRefs.current[nextIdx]?.focus();
                  }
                }
              }}
              data-testid={`voicelab.group-tab.${group.key}`}
            >
              <span>{group.label}</span>
            </button>
          );
        })}
      </div>

      <div
        className="voice-lab-deck-chips"
        role="group"
        aria-label={`Chọn cặp tối thiểu nhóm ${activeGroup.label}`}
      >
        {primaryDeckCards.map(card => {
          const selected = !customTarget.trim() && card.id === activeCard.id;
          return (
            <button
              key={card.id}
              type="button"
              aria-pressed={selected}
              className={selected ? 'voice-lab-deck-chip active' : 'voice-lab-deck-chip'}
              onClick={() => selectDeckCard(card.id)}
              data-testid={`voice-lab.deck.${card.id}`}
            >
              <PopIcon name="sparkles" size={14} />
              <span>{card.title}</span>
            </button>
          );
        })}
      </div>

      <div
        className="voicelab-utility-bar"
        role="toolbar"
        aria-label="Công cụ mở rộng phòng thử giọng"
        data-testid="voicelab.utility-bar"
      >
        <button
          type="button"
          className={
            activeUtility === 'compounds' ? 'voicelab-utility-pill active' : 'voicelab-utility-pill'
          }
          aria-expanded={activeUtility === 'compounds'}
          aria-label="Từ ghép đảo vị trí nón lá — lá non và lộ trình 5 chặng"
          onClick={() => toggleUtilityDrawer('compounds')}
          data-testid="voicelab.utility.compounds"
        >
          <PopIcon name="layers" size={15} />
          <span>Từ ghép &amp; 5 chặng</span>
        </button>
        <button
          type="button"
          className={
            activeUtility === 'custom' ? 'voicelab-utility-pill active' : 'voicelab-utility-pill'
          }
          aria-expanded={activeUtility === 'custom'}
          onClick={() => toggleUtilityDrawer('custom')}
          data-testid="voicelab.utility.custom"
        >
          <PopIcon name="target" size={15} />
          <span>Tự nhập từ thử</span>
        </button>
        <button
          type="button"
          className={
            activeUtility === 'warmup' ? 'voicelab-utility-pill active' : 'voicelab-utility-pill'
          }
          aria-expanded={activeUtility === 'warmup'}
          onClick={() => toggleUtilityDrawer('warmup')}
          data-testid="voicelab.utility.warmup"
        >
          <PopIcon name="sparkles" size={15} />
          <span>Khởi động môi lưỡi 30 giây</span>
        </button>
        <button
          type="button"
          className={
            activeUtility === 'tones' ? 'voicelab-utility-pill active' : 'voicelab-utility-pill'
          }
          aria-expanded={activeUtility === 'tones'}
          onClick={() => toggleUtilityDrawer('tones')}
          data-testid="voicelab.utility.tones"
        >
          <PopIcon name="volume-wave" size={15} />
          <span>Bảng 6 thanh điệu</span>
        </button>
      </div>

      {activeUtility === 'compounds' && (
        <div
          className="voice-lab-more-deck voicelab-utility-drawer"
          data-testid="voicelab.drawer.compounds"
        >
          <div className="voice-lab-deck-chips" role="group" aria-label="Các thẻ mở rộng theo 5 chặng">
            {NON_LA_MINIMAL_PAIR_DECK.slice(6).map(card => {
              const selected = !customTarget.trim() && card.id === activeCard.id;
              return (
                <button
                  key={card.id}
                  type="button"
                  aria-pressed={selected}
                  className={selected ? 'voice-lab-deck-chip active' : 'voice-lab-deck-chip'}
                  onClick={() => selectDeckCard(card.id, 'l/n')}
                  data-testid={`voice-lab.deck.${card.id}`}
                >
                  <PopIcon name="compass" size={14} />
                  <span>{card.title}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {activeUtility === 'custom' && (
        <div
          className="voice-lab-more-deck voicelab-utility-drawer"
          data-testid="voicelab.drawer.custom"
        >
          <div className="voice-lab-custom-bar">
            <label className="voice-lab-input-field">
              <span>Từ / câu mục tiêu tiếng Việt cần đọc:</span>
              <input
                type="text"
                value={customTarget}
                onChange={e => {
                  cancelInFlightLabRequests();
                  setCustomTarget(e.target.value);
                  setBundledSampleNote('');
                  setActiveProofId(null);
                  setResult(null);
                  setAiCoachingAnswer('');
                  setAiCoachingMeta('');
                }}
                placeholder="Ví dụ: no, nón lá, con chim chích, ánh nắng mặt trời…"
                data-testid="voice-lab.custom-target"
              />
            </label>
            <label className="voice-lab-input-field">
              <span>Từ đối chiếu hoặc vế đối (tùy chọn):</span>
              <input
                type="text"
                value={customContrast}
                onChange={e => {
                  cancelInFlightLabRequests();
                  setCustomContrast(e.target.value);
                  setBundledSampleNote('');
                  setActiveProofId(null);
                  setResult(null);
                  setAiCoachingAnswer('');
                  setAiCoachingMeta('');
                }}
                placeholder="Ví dụ: lo, lón lá, chồng sách…"
                data-testid="voice-lab.custom-contrast"
              />
            </label>
          </div>
        </div>
      )}

      <details
        hidden={activeUtility !== 'warmup'}
        open={activeUtility === 'warmup'}
        className="voice-lab-more-deck voicelab-utility-drawer"
        data-testid="voice-lab.mouth-gym-drawer"
      >
        <summary
          className="lesson-drawer-summary"
          onClick={event => {
            event.preventDefault();
            setActiveUtility(null);
          }}
        >
          <span className="lesson-drawer-summary-label">
            <PopIcon name="sparkles" size={16} />
            <strong>
              Khởi động môi lưỡi 30 giây (Chong chóng hơi miệng · Chuông mũi · Đồi sáu thanh)
            </strong>
          </span>
          <span className="badge badge-info">Thu gọn</span>
        </summary>
        {activeUtility === 'warmup' && (
          <div className="mt-10">
            <MouthGymWarmup compact active />
          </div>
        )}
      </details>

      {activeUtility === 'tones' && (
        <div
          className="voice-lab-more-deck voicelab-utility-drawer"
          data-testid="voicelab.drawer.tones"
        >
          <VietnameseToneExplorer apiUrl={apiUrl} embedded />
        </div>
      )}

      <div className="voice-lab-stage-grid" data-landing={landingState}>
        <article
          className={
            landingState === 'target'
              ? 'voice-lab-pair-card voice-lab-pair-card-matched'
              : 'voice-lab-pair-card'
          }
          data-testid="voice-lab.card-target"
        >
          <div className="voice-lab-card-top">
            <span className="badge badge-done">Mục tiêu A · Cần đọc</span>
            <span className="muted">{targetPhonetics.toneLabels.join(' · ')}</span>
          </div>
          <strong className="voice-lab-word-display">{effectiveTarget}</strong>
          <p className="muted">
            {customTarget.trim()
              ? `${targetPhonetics.initials.join(', ')} · ${targetPhonetics.syllableCount} âm tiết`
              : activeCard.targetSampleNote}
          </p>
          {!customTarget.trim() && (
            <button
              type="button"
              className="secondary voice-lab-sample-btn"
              onClick={() => handlePlayReferenceSample('target')}
              data-testid="voice-lab.play-target"
            >
              <PopIcon
                name={playingSampleKey === `${activeCard.id}:target` ? 'stop' : 'volume-wave'}
                size={18}
              />
              <span>
                {playingSampleKey === `${activeCard.id}:target`
                  ? 'Dừng phát mẫu'
                  : 'Nghe giọng mẫu A'}
              </span>
            </button>
          )}
        </article>

        <div className="voice-lab-mascot-bridge">
          <SagittalVocalTractCoach
            targetText={effectiveTarget}
            contrastText={displayContrastText || undefined}
            phonologicalPair={activePhonologicalPair}
            isAnimating={isRecording || playingSampleKey !== null}
            compact
            onPlayTargetSample={
              !customTarget.trim() ? () => handlePlayReferenceSample('target') : undefined
            }
            onPlayContrastSample={
              !customTarget.trim() ? () => handlePlayReferenceSample('contrast') : undefined
            }
          />
          <span className="voice-lab-bridge-caption">
            {landingState === 'target'
              ? 'Chích đáp xuống Mục tiêu A!'
              : landingState === 'contrast'
                ? 'Phát hiện đọc sang vế đối B!'
                : !customTarget.trim() && !activeProof
                  ? activeGroup.shortCue
                  : activeGroup.key !== 'l/n'
                    ? activeGroup.shortCue
                    : activePhonologicalPair === 'tr/ch'
                      ? 'Bấm Âm TR / Âm CH để xem lưỡi & luồng hơi'
                      : activePhonologicalPair === 's/x'
                        ? 'Bấm Âm S / Âm X để xem lưỡi & luồng hơi'
                        : 'Bấm Âm N / Âm L để xem lưỡi & luồng hơi'}
          </span>
        </div>

        <article
          className={
            landingState === 'contrast'
              ? 'voice-lab-pair-card voice-lab-pair-card-contrast'
              : 'voice-lab-pair-card'
          }
          data-testid="voice-lab.card-contrast"
        >
          <div className="voice-lab-card-top">
          <span className="badge badge-info">
            {activeProof
              ? 'Đối chiếu B · Bản thu đọc nhầm kiểm chứng'
              : customTarget.trim()
                ? !customContrast.trim() && Boolean(displayContrastText)
                  ? 'Đối chiếu B · Tự động đối âm'
                  : 'Đối chiếu B · Vế đối tự nhập'
                : (activeCard.contrastBadge ?? 'Đối chiếu B · Cặp tối thiểu')}
          </span>
            <span className="muted">{activeCard.pairBadge}</span>
          </div>
          <strong className="voice-lab-word-display">
            {displayContrastText || 'Tự do (không đối chiếu)'}
          </strong>
          <p className="muted">
            {customTarget.trim()
              ? 'So sánh rõ từng tiếng giữa từ cần đọc A và từ dễ nhầm B'
              : activeCard.contrastSampleNote}
          </p>
          {!customTarget.trim() && (
            <button
              type="button"
              className="secondary voice-lab-sample-btn"
              onClick={() => handlePlayReferenceSample('contrast')}
              data-testid="voice-lab.play-contrast"
            >
              <PopIcon
                name={playingSampleKey === `${activeCard.id}:contrast` ? 'stop' : 'volume'}
                size={18}
              />
              <span>
                {playingSampleKey === `${activeCard.id}:contrast`
                  ? 'Dừng phát mẫu'
                  : 'Nghe giọng mẫu B'}
              </span>
            </button>
          )}
        </article>
      </div>

      {sampleNotice && (
        <p role="status" className="muted mt-10">
          {sampleNotice}
        </p>
      )}

      <div className="voice-lab-recorder-bar">
        <div className="voice-lab-recorder-actions">
          <label className="voice-lab-consent-row">
            <input
              ref={consentCheckboxRef}
              type="checkbox"
              checked={adultVoiceConsent}
              onChange={e => {
                const nextChecked = e.target.checked;
                adultVoiceConsentRef.current = nextChecked;
                setAdultVoiceConsent(nextChecked);
                if (nextChecked) {
                  setLabError('');
                } else {
                  abortActiveRecording();
                  if (lastAudioSource === 'live-mic') {
                    cancelInFlightLabRequests();
                    if (replayAudioRef.current && !replayAudioRef.current.paused) {
                      replayAudioRef.current.pause();
                    }
                    if (recordedUrlRef.current) {
                      URL.revokeObjectURL(recordedUrlRef.current);
                      recordedUrlRef.current = null;
                    }
                    setRecordedAudioUrl(null);
                    setResult(null);
                    setAiCoachingAnswer('');
                    setAiCoachingMeta('');
                  }
                }
              }}
              data-testid="voice-lab.adult-consent"
            />
            <span>Người lớn thử giọng (không thu giọng trẻ em tại màn thử nhanh này)</span>
          </label>

          {!adultVoiceConsent && (
            <span className="muted voice-lab-consent-hint" data-testid="voice-lab.consent-hint">
              Tích ô Người lớn thử giọng để bật micro
            </span>
          )}

          {!isRecording ? (
            <button
              ref={recordBtnRef}
              type="button"
              className="voice-lab-record-btn"
              disabled={isTranscribing}
              aria-disabled={isTranscribing || !adultVoiceConsent || undefined}
              onClick={() => void handleStartRecording()}
              data-testid="voice-lab.record-btn"
            >
              <PopIcon name="mic" size={20} />
              <span>{isTranscribing ? 'Đang nhận diện giọng nói…' : 'Bấm thu giọng thật của bạn'}</span>
            </button>
          ) : (
            <button
              ref={stopBtnRef}
              type="button"
              className="voice-lab-stop-btn"
              onClick={handleStopRecording}
              data-testid="voice-lab.stop-btn"
            >
              <PopIcon name="stop" size={20} />
              <span>Dừng &amp; Nhận diện ngay</span>
            </button>
          )}

          <button
            type="button"
            className="secondary voice-lab-demo-wav-btn"
            disabled={isRecording || isTranscribing}
            onClick={() => void handleTestWithCuratedSample()}
            data-testid="voice-lab.test-sample-asr"
          >
            <PopIcon name="sparkles" size={17} />
            <span>Thử tệp mẫu đọc đúng (không mở micro)</span>
          </button>
        </div>

        <div className="voice-lab-spectrum-wrap">
          <LiveAudioSpectrum
            mediaStream={activeMicStream}
            audioElement={playingSampleKey ? sampleAudioEl : null}
            active={isRecording || playingSampleKey !== null}
            variant="studio"
            barCount={24}
          />
        </div>
      </div>

      {labError && (
        <p role="alert" className="error mt-10" data-testid="voice-lab.error">
          <span>{labError}</span>
          {labAuthRequired && (
            <>
              {' '}
              <Link
                href="/workspace"
                className="secondary button-link"
                data-testid="voice-lab.login-link"
              >
                <span>Đăng nhập tại Không gian Quản lý</span>
              </Link>
            </>
          )}
        </p>
      )}

      {activeGroup.key === 'l/n' && (
        <details className="voice-lab-mispronounced-bar" data-testid="voice-lab.mispronounced-bar">
          <summary className="lesson-drawer-summary">
            <span className="lesson-drawer-summary-label">
              <PopIcon name="volume-wave" size={16} />
              <strong>Mẫu ghi âm đối chiếu lỗi phát âm L / N (nghe thử không cần micro)</strong>
            </span>
            <span className="badge badge-info">Mở mẫu đối chiếu</span>
          </summary>
          <div className="voice-lab-mispronounced-head mt-10">
            <small className="muted">
              Chọn một bản thu sẵn bên dưới để nghe cách hệ thống nhận diện và gợi ý sửa khẩu hình L / N:
            </small>
          </div>
          <div
            className="voice-lab-mispronounced-grid"
            role="group"
            aria-label="4 mẫu đối chiếu phát âm L/N nghe thử nhanh"
          >
            {VOICE_LAB_MISPRONOUNCED_PROOFS.map(proof => {
              const isSelectedProof = activeProofId === proof.id;
              return (
                <button
                  key={proof.id}
                  type="button"
                  className={
                    isSelectedProof
                      ? 'secondary voice-lab-mispronounced-btn active'
                      : 'secondary voice-lab-mispronounced-btn'
                  }
                  disabled={isRecording || isTranscribing}
                  onClick={() => void handleTestMispronouncedProof(proof)}
                  data-testid={`voice-lab.mispronounced.${proof.id}`}
                >
                  <PopIcon name="volume-wave" size={16} />
                  <span>{proof.label}</span>
                </button>
              );
            })}
          </div>
        </details>
      )}

      {bundledSampleNote && (
        <p role="status" className="muted mt-10" data-testid="voice-lab.bundled-note">
          {bundledSampleNote}
        </p>
      )}

      {recordedAudioUrl && (
        <div className="voice-lab-replay-strip" data-testid="voice-lab.replay-strip">
          <div className="voice-lab-replay-label">
            <PopIcon name="headphones" size={18} />
            <span>Bản âm thanh vừa gửi kiểm thử (nghe lại trực tiếp trên trình duyệt):</span>
          </div>
          <div className="voice-lab-replay-controls">
            <button
              type="button"
              className="secondary voice-lab-replay-btn"
              onClick={handleReplayRecordedVoice}
              data-testid="voice-lab.replay-btn"
            >
              <PopIcon name="play" size={16} />
              <span>Nghe lại bản vừa thử</span>
            </button>
            <button
              type="button"
              className={
                replaySlow
                  ? 'secondary voice-lab-replay-btn active'
                  : 'secondary voice-lab-replay-btn'
              }
              aria-pressed={replaySlow}
              onClick={handleToggleReplaySlow}
              data-testid="voice-lab.replay-slow"
            >
              <PopIcon name={replaySlow ? 'play' : 'turtle'} size={16} />
              <span>{replaySlow ? 'Tốc độ 1,0×' : 'Nghe chậm 0,8×'}</span>
            </button>
            <audio
              ref={replayAudioRef}
              controls
              aria-label="Nghe lại bản thu âm vừa kiểm thử trên trình duyệt"
              src={recordedAudioUrl}
              onPlay={event => {
                try {
                  event.currentTarget.playbackRate = replaySlow ? 0.8 : 1.0;
                } catch {
                  // Ignore live playbackRate updates on unsupported runtimes.
                }
              }}
              className="voice-lab-audio-player"
              data-testid="voice-lab.replay-audio"
            />
          </div>
        </div>
      )}

      {result && (
        <div
          className="voice-lab-result-panel"
          role="status"
          aria-live="polite"
          data-testid="voice-lab.result"
        >
          <div className="voice-lab-result-grid">
            <div className="voice-lab-transcript-box">
              <span className="eyebrow">LỜI NÓI HỆ THỐNG GHI NHẬN</span>
              <strong className="voice-lab-transcript-text" data-testid="voice-lab.transcript">
                {safeLabTranscript || '(Chưa ghi nhận âm tiết rõ)'}
              </strong>
              <p className="muted">
                {describeAcousticLevel(result.rms, result.speechDetected)} · Thời lượng:{' '}
                <code>{result.durationSeconds.toFixed(1).replace('.', ',')} giây</code>
              </p>
            </div>

            <div className="voice-lab-match-box">
              <span className="eyebrow">
                SO KHỚP ĐỐI CHIẾU HAI CHIỀU ({activeGroup.label.toLocaleUpperCase('vi-VN')})
              </span>
              <div className="voice-lab-badges-row">
                <span
                  className={
                    result.focusVerdict === 'FOIL_HEARD' || isMispronouncedFalseAccept
                      ? 'badge badge-review'
                      : result.focusVerdict === 'UNSURE'
                        ? 'badge badge-info'
                        : isTargetConfirmed
                          ? 'badge badge-done'
                          : 'badge badge-tech'
                  }
                  data-testid="voice-lab.verdict-badge"
                >
                  {result.focusVerdict === 'FOIL_HEARD'
                    ? `Phát hiện đọc nhầm sang vế đối (${activeGroup.label})`
                    : result.focusVerdict === 'UNSURE'
                      ? 'Chưa đủ độ chênh — chuyển người lớn nghe lại'
                      : isMispronouncedFalseAccept
                        ? 'Lượt này chưa phân biệt rõ hai âm'
                        : isTargetConfirmed
                          ? `Khớp mục tiêu A: "${evaluatedTargetLabel}"`
                          : 'Chưa khớp trọn vần mục tiêu — mời thử lại'}
                </span>
                <span
                  className={
                    isTargetConfirmed && !isMispronouncedFalseAccept
                      ? 'badge badge-done'
                      : isFoilDetected
                        ? 'badge badge-review'
                        : 'badge badge-info'
                  }
                  data-testid="voice-lab.match-badge"
                >
                  Mục tiêu: “{evaluatedTargetLabel}”
                  {evaluatedContrastLabel ? ` · Vế đối: “${evaluatedContrastLabel}”` : ''}
                </span>
                {voiceLabAiScore && (
                  <span
                    className={
                      voiceLabAiScore.pointsOutOf10 >= 9 && !isMispronouncedFalseAccept
                        ? 'badge badge-done'
                        : 'badge badge-info'
                    }
                    data-testid="voice-lab.ai-score-badge"
                  >
                    Gợi ý khích lệ: {voiceLabAiScore.scoreLabel}
                  </span>
                )}
              </div>

              {typeof result.targetLogProb === 'number' && typeof result.foilLogProb === 'number' && (
                <div className="voice-lab-logprob-gauge" data-testid="voice-lab.logprob-gauge">
                  <svg
                    viewBox="0 0 420 52"
                    className="voice-lab-logprob-svg"
                    role="img"
                    aria-label="Thước đo độ chênh xác suất đối chiếu hai chiều A và B"
                  >
                    <rect x="4" y="18" width="166" height="14" rx="7" fill="#fef3c7" />
                    <rect x="174" y="18" width="72" height="14" rx="4" fill="#e2e8f0" />
                    <rect x="250" y="18" width="166" height="14" rx="7" fill="#ccfbf1" />
                    <text x="12" y="13" fontSize="10" fontWeight="700" fill="#92400e">
                      Vế đối B ({evaluatedContrastLabel || 'B'})
                    </text>
                    <text x="210" y="13" fontSize="10" fontWeight="700" fill="#475569" textAnchor="middle">
                      Cần nghe thêm
                    </text>
                    <text x="408" y="13" fontSize="10" fontWeight="700" fill="#0f766e" textAnchor="end">
                      Mục tiêu A ({evaluatedTargetLabel})
                    </text>
                    <circle
                      cx={Math.max(
                        18,
                        Math.min(
                          402,
                          210 + Math.max(-4, Math.min(4, result.contrastMargin ?? 0)) * 46,
                        ),
                      )}
                      cy="25"
                      r="9"
                      fill={
                        (result.contrastMargin ?? 0) >= 0.45
                          ? '#0d9488'
                          : (result.contrastMargin ?? 0) <= -0.25
                            ? '#d97706'
                            : '#64748b'
                      }
                      stroke="#ffffff"
                      strokeWidth="2.5"
                    />
                  </svg>
                </div>
              )}

              <div className="voice-lab-contrast-metrics" data-testid="voice-lab.contrast-metrics">
                <span>
                  Nhận định:{' '}
                  <strong>
                    {result.focusVerdict === 'TARGET_HEARD'
                      ? 'Khớp mục tiêu A'
                      : result.focusVerdict === 'FOIL_HEARD'
                        ? 'Nghiêng sang vế đối B'
                        : result.focusVerdict === 'UNSURE'
                          ? 'Cần nghe thêm'
                          : result.focusVerdict === 'NO_SPEECH'
                            ? 'Chưa rõ tiếng nói'
                            : 'So khớp lời nói'}
                  </strong>
                </span>
                <span>
                  Chiều nhầm:{' '}
                  <strong>
                    {formatErrorDirectionVi(result.errorDirection, activeGroup.key, isFoilDetected)}
                  </strong>
                </span>
                {typeof result.contrastMargin === 'number' && (
                  <span>
                    Độ rõ giữa hai âm:{' '}
                    <strong>
                      {result.contrastMargin >= 0.45
                        ? 'Rõ nét về mục tiêu A'
                        : result.contrastMargin <= -0.25
                          ? 'Nghiêng về vế đối B'
                          : 'Hai âm còn khá gần nhau'}
                    </strong>
                  </span>
                )}
              </div>

              <ul className="voice-lab-tips-list">
                {tipList.map(tip => (
                  <li key={tip}>{tip}</li>
                ))}
              </ul>
            </div>
          </div>

          {result.pronunciationScore && result.pronunciationScore.syllables.length > 0 && (
            <div
              className="voice-lab-alignment-box"
              role="region"
              aria-label="Phân tích phát âm từng tiếng"
              data-testid="voice-lab.onnx-syllables"
            >
              <div className="voice-lab-card-top">
                <span className="eyebrow">
                  PHÂN TÍCH PHÁT ÂM TỪNG TIẾNG (ÂM ĐẦU · VẦN &amp; ÂM CUỐI · THANH ĐIỆU)
                </span>
              </div>

              <div className="voice-lab-syllable-chips" role="list">
                {result.pronunciationScore.syllables.map((syl, idx) => {
                  const verdictLabel =
                    syl.verdict === 'CORRECT'
                      ? 'Chuẩn'
                      : syl.verdict === 'CONFUSED'
                        ? 'Cần chỉnh'
                        : 'Chưa rõ';
                  const verdictBadgeClass =
                    syl.verdict === 'CORRECT'
                      ? 'badge badge-done'
                      : syl.verdict === 'CONFUSED'
                        ? 'badge badge-review'
                        : 'badge badge-info';
                  const {
                    iniOk,
                    rimeOk,
                    toneOk,
                    initialLabel,
                    rimeLabel,
                    toneLabel,
                  } = formatVoiceLabSyllableUnitBadges(syl);

                  return (
                    <div
                      key={`${idx}-${syl.text}`}
                      role="listitem"
                      className="voice-lab-alignment-box"
                      data-testid={`voice-lab.onnx-syllable.${idx}`}
                    >
                      <div className="voice-lab-badges-row">
                        <strong>{syl.text}</strong>
                        <span className={verdictBadgeClass}>{verdictLabel}</span>
                      </div>
                      <div className="voice-lab-syllable-chips">
                        <span
                          className={
                            iniOk
                              ? 'voice-lab-syllable-chip syllable-exact'
                              : 'voice-lab-syllable-chip syllable-retry'
                          }
                        >
                          <strong>Âm đầu</strong>
                          <small>{initialLabel}</small>
                        </span>
                        <span
                          className={
                            rimeOk
                              ? 'voice-lab-syllable-chip syllable-exact'
                              : 'voice-lab-syllable-chip syllable-retry'
                          }
                        >
                          <strong>Vần/cuối</strong>
                          <small>{rimeLabel}</small>
                        </span>
                        <span
                          className={
                            toneOk
                              ? 'voice-lab-syllable-chip syllable-exact'
                              : 'voice-lab-syllable-chip syllable-retry'
                          }
                        >
                          <strong>Thanh</strong>
                          <small>{toneLabel}</small>
                        </span>
                      </div>
                      {syl.hint && <small className="muted">{syl.hint}</small>}
                    </div>
                  );
                })}
              </div>

              {result.pronunciationScore.coachingHint && (
                <p className="muted">{result.pronunciationScore.coachingHint}</p>
              )}
            </div>
          )}

          {utteranceAlignment && (
            <div className="voice-lab-alignment-row">
              {!result.pronunciationScore &&
                (result.syllableAlignment ?? utteranceAlignment.syllables).length > 0 && (
                  <div
                    className="voice-lab-alignment-box"
                    data-testid="voice-lab.syllable-alignment"
                  >
                    <span className="eyebrow">
                      ĐỐI CHIẾU TỪNG ÂM TIẾT ({utteranceAlignment.matchedSyllableCount}/
                      {utteranceAlignment.totalSyllableCount} TIẾNG KHỚP TRỌN)
                    </span>
                    <div className="voice-lab-syllable-chips" role="list">
                      {(result.syllableAlignment ?? utteranceAlignment.syllables).map(syl => (
                        <span
                          key={`${syl.index}-${syl.targetSyllable}`}
                          role="listitem"
                          className={
                            syl.status === 'EXACT'
                              ? 'voice-lab-syllable-chip syllable-exact'
                              : syl.status === 'MISSED'
                                ? 'voice-lab-syllable-chip syllable-retry'
                                : 'voice-lab-syllable-chip syllable-near'
                          }
                        >
                          <strong>{syl.targetSyllable}</strong>
                          <small>
                            {syl.observedSyllable ? `→ “${syl.observedSyllable}” · ` : ''}
                            {formatSyllableAlignmentLabelVi(syl.status)}
                          </small>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

              <div className="voice-lab-mouth-coach" data-testid="voice-lab.mouth-model">
                <img
                  src={resolveMediaHref(apiUrl, resolvedMouthThumb)}
                  alt={`Minh họa vị trí môi lưỡi ${CURRICULUM_STAGE_META[activeCard.stage].shortLabel}`}
                  width={68}
                  height={68}
                  className="voice-lab-mouth-thumb"
                />
                <div>
                  <span className="eyebrow">GỢI Ý KHẨU HÌNH CHO BỐ MẸ</span>
                  <p className="muted">{utteranceAlignment.articulatoryTip}</p>
                </div>
              </div>
            </div>
          )}

          <div className="voice-lab-gemini-box">
            <div className="voice-lab-gemini-head">
              <div>
                <strong>Trợ lý gợi ý mẹo tập tại nhà (chỉ gửi từ vựng văn bản)</strong>
                <p className="muted">
                  Chỉ gửi từ vựng mục tiêu dạng văn bản để gợi ý trò chơi khẩu hình cho phụ huynh —
                  tuyệt đối không gửi âm thanh hay giọng nói.
                </p>
              </div>
              <button
                type="button"
                className="secondary voice-lab-gemini-btn"
                disabled={aiCoachingBusy}
                onClick={() => void handleAskGeminiCompanion()}
                data-testid="voice-lab.ask-gemini"
              >
                <PopIcon name="sparkles" size={16} />
                <span>{aiCoachingBusy ? 'Đang tạo gợi ý…' : 'Trợ lý gợi ý mẹo tập'}</span>
              </button>
            </div>
            {aiCoachingAnswer && (
              <div className="voice-lab-gemini-answer" data-testid="voice-lab.gemini-answer">
                <p>{aiCoachingAnswer}</p>
                {aiCoachingMeta && <small className="muted">{aiCoachingMeta}</small>}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
