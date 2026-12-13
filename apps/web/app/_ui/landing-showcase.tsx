'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  CURRICULUM_STAGES,
  CURRICULUM_STAGE_META,
  analyzeVietnameseSyllable,
  inferCurriculumStage,
  normalizeVietnameseText,
  type CurriculumStageType,
  type ExerciseSnapshot,
} from '@speakup/contracts';
import { resolveApiBaseUrl } from './api-url';
import { PopIcon, type PopIconName } from './icons';
import { configureCrossOriginSampleAudio } from './kinetic-primitives';
import { resolveMediaHref } from './media-url';
import {
  SAMPLE_PLAYBACK_ERROR_MESSAGE,
  createSamplePlaybackController,
  type SamplePlaybackController,
} from './sample-playback-guard';
import {
  CONTENT_UNIT_SHORT_LABELS,
  getExerciseTopicMeta,
} from './vietnamese-voice-catalog';
import { resumeSharedMediaAudioContext } from './voice-visualizer';

const DEFAULT_API_URL = resolveApiBaseUrl(process.env.NEXT_PUBLIC_API_URL);

export type LandingShowcaseTabId =
  | 'catalog'
  | 'tones'
  | 'roles'
  | 'architecture'
  | 'child'
  | 'guardian'
  | 'specialist'
  | 'council';

export interface GuestArchitectureStage {
  id: string;
  stepBadge: string;
  title: string;
  summary: string;
  guardrailNote: string;
}

export const GUEST_ARCHITECTURE_STAGES: readonly GuestArchitectureStage[] = [
  {
    id: 'recorder',
    stepBadge: 'Chặng 1 · Nghe & Thu âm',
    title: 'Thu âm êm và chống dội tiếng loa',
    summary:
      'Tự động khóa nút thu âm khi loa đang đọc mẫu và thêm nhịp nghỉ ngắn để không thu nhầm tiếng vọng từ loa thiết bị.',
    guardrailNote:
      'Không hiển thị đồng hồ đếm giây trên màn hình của bé; tự hủy bản ghi tạm nếu ứng dụng chuyển sang nền.',
  },
  {
    id: 'storage',
    stepBadge: 'Chặng 2 · Quyền của bố mẹ',
    title: 'Lưu trữ riêng tư dưới quyền phụ huynh',
    summary:
      'Bản thu của bé chỉ lưu trong kho riêng tư khi bố mẹ đã xác nhận đồng ý cho hồ sơ của con.',
    guardrailNote:
      'Khi bố mẹ rút lại đồng ý, mọi bản thu đang chờ xử lý sẽ dừng ngay lập tức.',
  },
  {
    id: 'vad',
    stepBadge: 'Chặng 3 · Kiểm tra âm thanh',
    title: 'Nhận biết tạp âm & độ rõ của micro',
    summary:
      'Phân biệt khoảng lặng, tiếng ồn xung quanh hoặc micro thu quá nhỏ để nhắc nhẹ bố mẹ đặt thiết bị gần bé hơn.',
    guardrailNote:
      'Sự cố micro hay đường truyền mạng luôn được tách riêng, không bao giờ tính vào lượt luyện của trẻ.',
  },
  {
    id: 'asr',
    stepBadge: 'Chặng 4 · Lắng nghe tiếng Việt',
    title: 'Nhận diện lời nói tiếng Việt tự nhiên',
    summary:
      'Hệ thống lắng nghe từng tiếng bé đọc để nhận diện từ vựng và các cặp âm gần nhau trong giáo trình gia đình.',
    guardrailNote:
      'Công cụ đóng vai trò trợ lý luyện tập phi lâm sàng tại nhà, không thay thế đánh giá chuyên môn.',
  },
  {
    id: 'evaluation',
    stepBadge: 'Chặng 5 · Đối chiếu nhẹ nhàng',
    title: 'So khớp âm đầu, vần và thanh điệu',
    summary:
      'Đối chiếu lời bé nói với bài mẫu theo từng tiếng và các cặp âm dễ nhầm như L/N, S/X, TR/CH trên 5 Bậc bài học.',
    guardrailNote:
      'Màn hình của bé chỉ hiển thị lời khen khích lệ, không phơi bày nhãn so sánh chi tiết của người lớn.',
  },
  {
    id: 'companion',
    stepBadge: 'Chặng 6 · Đồng hành gia đình',
    title: 'Khích lệ bé & Góc nhìn cho bố mẹ',
    summary:
      'Bé vui học qua 5 chặng đảo và 5 trò chơi giọng nói; bố mẹ và người đồng hành có trang riêng để nghe lại tiến bộ.',
    guardrailNote:
      'Báo cáo của người lớn luôn ghi rõ số lượt quan sát thực tế theo khung ngày minh bạch.',
  },
] as const;

type NormalizedSegmentId = 'child' | 'guardian' | 'specialist' | 'council';

function normalizeSegmentTab(tab?: LandingShowcaseTabId): NormalizedSegmentId {
  if (tab === 'tones' || tab === 'guardian') return 'guardian';
  if (tab === 'roles' || tab === 'specialist') return 'specialist';
  if (tab === 'architecture' || tab === 'council') return 'council';
  return 'child';
}

interface SegmentBentoCardItem {
  id: string;
  badge: string;
  icon: PopIconName;
  title: string;
  description: string;
}

const STAGE_4D_THUMBS: Record<CurriculumStageType, string> = {
  STAGE_1_ARTICULATION: '/assets/4d/island-stage1-mouth-4d.png',
  STAGE_2_SYLLABLE_TONE: '/assets/4d/island-stage2-tones-4d.png',
  STAGE_3_WORD_POSITION: '/assets/4d/island-stage3-words-4d.png',
  STAGE_4_PHRASE_CARRIER: '/assets/4d/island-stage4-phrases-4d.png',
  STAGE_5_DIALOGUE_STORY: '/assets/4d/island-stage5-story-4d.png',
};

export const DEFAULT_GUEST_SHOWCASE_DECK: readonly ExerciseSnapshot[] = [
  {
    id: '00000000-0000-4000-8000-000000004101',
    title: 'No',
    targetText: 'no',
    acceptedAnswers: ['no'],
    contentUnit: 'WORD',
    interactionMode: 'LISTEN_REPEAT',
    curriculumStage: 'STAGE_2_SYLLABLE_TONE',
    phonologicalPair: 'l/n',
    minimalPairText: 'lo',
    topic: 'gia đình',
    version: 1,
    maxAttempts: 3,
    modelAudio: '/audio/ln-v1/ln-mp-n-no-lo.wav',
    promptImage: '/illustrations/ln-v1/ln-bung-no.svg',
  },
  {
    id: '00000000-0000-4000-8000-000000004102',
    title: 'Hải đăng',
    targetText: 'hải đăng',
    acceptedAnswers: ['hải đăng'],
    contentUnit: 'PHRASE',
    interactionMode: 'LISTEN_REPEAT',
    curriculumStage: 'STAGE_3_WORD_POSITION',
    topic: 'cá và biển',
    version: 1,
    maxAttempts: 3,
    modelAudio: '/audio/v40-mega/v40-dual-002-hai-dang.wav',
    southernModelAudio: '/audio/v40-mega/v40-dual-002-hai-dang-south.wav',
    promptImage: '/illustrations/v40-mega/v40-sailboat-lighthouse.svg',
  },
  {
    id: '00000000-0000-4000-8000-000000004103',
    title: 'Trăng non',
    targetText: 'trăng non',
    acceptedAnswers: ['trăng non', 'trăng tròn'],
    contentUnit: 'PHRASE',
    interactionMode: 'CHOICE_SPEAK',
    curriculumStage: 'STAGE_4_PHRASE_CARRIER',
    phonologicalPair: 'tr/ch',
    topic: 'thiên nhiên',
    version: 1,
    maxAttempts: 3,
    modelAudio: '/audio/v40-mega/v40-dual-005-trang-non.wav',
    southernModelAudio: '/audio/v40-mega/v40-dual-005-trang-non-south.wav',
    promptImage: '/illustrations/v40-mega/v40-telescope-starry-sky.svg',
  },
  {
    id: '00000000-0000-4000-8000-000000004104',
    title: 'Bắp cải',
    targetText: 'bắp cải',
    acceptedAnswers: ['bắp cải'],
    contentUnit: 'WORD',
    interactionMode: 'PICTURE_NAMING',
    curriculumStage: 'STAGE_3_WORD_POSITION',
    phonologicalPair: 'm/p',
    topic: 'rau củ',
    version: 1,
    maxAttempts: 3,
    modelAudio: '/audio/v40-mega/v40-mp-053-bap-cai.wav',
    promptImage: '/illustrations/items/bap-cai.svg',
  },
];

export function stripShowcaseEditorialPrefix(raw: string): string {
  let text = raw.normalize('NFC').trim();
  if (!text) return '';

  // Strip leading editorial category labels like "Âm cuối -T/-C: ", "Luyện cụm từ: ", "Cặp đối lập: ", "Chặng 2 · "
  for (let pass = 0; pass < 3; pass += 1) {
    const afterColon = text.replace(/^[^:]{1,48}:\s+/u, '').trim();
    if (afterColon && afterColon !== text) {
      text = afterColon;
      continue;
    }
    const afterStagePrefix = text
      .replace(/^(?:chặng|bậc)\s*\d+\s*[·—-]\s*/iu, '')
      .trim();
    if (afterStagePrefix && afterStagePrefix !== text) {
      text = afterStagePrefix;
      continue;
    }
    break;
  }

  const withoutParenMeta = text
    .replace(/\s*\((?:cặp|đối|âm|thanh|bậc|chặng)[^)]*\)\s*$/iu, '')
    .trim();
  if (withoutParenMeta) {
    text = withoutParenMeta;
  }

  return text ? text.charAt(0).toLocaleUpperCase('vi-VN') + text.slice(1) : '';
}

function canonicalizeVietnameseInitial(initial: string): string {
  if (initial === 'c' || initial === 'k' || initial === 'q') return 'k';
  if (initial === 'g' || initial === 'gh') return 'g';
  if (initial === 'ng' || initial === 'ngh') return 'ng';
  return initial;
}

const VALID_CODA_CONTRAST_SETS: ReadonlyArray<ReadonlySet<string>> = [
  new Set(['n', 'ng', 'nh']),
  new Set(['t', 'c', 'ch']),
  new Set(['m', 'p']),
];

function stripVietnameseToneMarksOnly(word: string): string {
  return word
    .normalize('NFD')
    .replace(/[\u0300\u0301\u0303\u0309\u0323]/g, '')
    .normalize('NFC')
    .toLocaleLowerCase('vi-VN');
}

function extractExactNfcRhyme(tonelessWord: string, asciiInitial: string): string {
  if (!asciiInitial) return tonelessWord;
  if (asciiInitial === 'd' && tonelessWord.startsWith('đ')) {
    return tonelessWord.slice(1);
  }
  if (asciiInitial === 'gi' && tonelessWord.startsWith('gi')) {
    const rest = tonelessWord.slice(2);
    return rest.length > 0
      ? rest.startsWith('ê') || !/^[aăâeêioôơuưy]/u.test(rest)
        ? 'i' + rest
        : rest
      : 'i';
  }
  if (asciiInitial === 'qu' && tonelessWord.startsWith('qu')) {
    return tonelessWord.slice(2);
  }
  return tonelessWord.slice(asciiInitial.length);
}

function splitRhymeNucleusAndCoda(rhyme: string): { nucleus: string; coda: string } | null {
  const match = rhyme.match(/^(.*?)(ng|nh|ch|n|m|p|t|c)$/u);
  if (!match || !match[1] || !match[2]) return null;
  return { nucleus: match[1], coda: match[2] };
}

function areCodaContrastRhymes(rhymeA: string, rhymeB: string, pairTag?: string): boolean {
  if (rhymeA === rhymeB) return false;
  const partA = splitRhymeNucleusAndCoda(rhymeA);
  const partB = splitRhymeNucleusAndCoda(rhymeB);
  if (!partA || !partB || partA.nucleus !== partB.nucleus || partA.coda === partB.coda) {
    return false;
  }
  if (pairTag === 'n/ng') {
    const nasalSet = VALID_CODA_CONTRAST_SETS[0]!;
    return nasalSet.has(partA.coda) && nasalSet.has(partB.coda);
  }
  if (pairTag === 't/c') {
    const stopSet = VALID_CODA_CONTRAST_SETS[1]!;
    return stopSet.has(partA.coda) && stopSet.has(partB.coda);
  }
  if (pairTag === 'm/p') {
    const bilabialSet = VALID_CODA_CONTRAST_SETS[2]!;
    return bilabialSet.has(partA.coda) && bilabialSet.has(partB.coda);
  }
  if (pairTag) {
    return false;
  }
  return VALID_CODA_CONTRAST_SETS.some(set => set.has(partA.coda) && set.has(partB.coda));
}

const VALID_INITIAL_CONTRAST_SETS: ReadonlyArray<ReadonlySet<string>> = [
  new Set(['l', 'n']),
  new Set(['tr', 'ch']),
  new Set(['s', 'x']),
  new Set(['r', 'd', 'gi']),
];

interface AnalyzedNfcSyllable {
  valid: boolean;
  normalized: string;
  initial: string;
  rhyme: string;
  tone: string;
  nfcToneless: string;
}

function areSingleFeatureMinimalPairSyllables(
  sA: AnalyzedNfcSyllable,
  sB: AnalyzedNfcSyllable,
  pairTag: string,
): boolean {
  if (sA.normalized === sB.normalized) return false;
  const iniA = canonicalizeVietnameseInitial(sA.initial);
  const iniB = canonicalizeVietnameseInitial(sB.initial);
  const exactRhymeA = extractExactNfcRhyme(sA.nfcToneless, sA.initial);
  const exactRhymeB = extractExactNfcRhyme(sB.nfcToneless, sB.initial);

  // 1. Initial consonant contrast (exact NFC vowel+coda rhyme + identical tone + valid opposing initial pair)
  if (iniA !== iniB && exactRhymeA === exactRhymeB && sA.tone === sB.tone) {
    const isKnownInitialPair = VALID_INITIAL_CONTRAST_SETS.some(
      set => set.has(sA.initial) && set.has(sB.initial) && sA.initial !== sB.initial,
    );
    if (!isKnownInitialPair) return false;
    if (!pairTag) return true;
    if (pairTag === 'l/n' && ['l', 'n'].includes(sA.initial) && ['l', 'n'].includes(sB.initial)) {
      return true;
    }
    if (
      pairTag === 'tr/ch' &&
      ['tr', 'ch'].includes(sA.initial) &&
      ['tr', 'ch'].includes(sB.initial)
    ) {
      return true;
    }
    if (pairTag === 's/x' && ['s', 'x'].includes(sA.initial) && ['s', 'x'].includes(sB.initial)) {
      return true;
    }
    if (
      pairTag === 'r/d/gi' &&
      ['r', 'd', 'gi'].includes(sA.initial) &&
      ['r', 'd', 'gi'].includes(sB.initial)
    ) {
      return true;
    }
    return false;
  }

  // 2. Tone contrast (identical phoneme initial + exact NFC rhyme + hỏi/ngã)
  if (iniA === iniB && exactRhymeA === exactRhymeB && sA.tone !== sB.tone) {
    const tones = new Set([sA.tone, sB.tone]);
    const hasHoi = tones.has('hỏi') || tones.has('hoi');
    const hasNga = tones.has('ngã') || tones.has('nga');
    if (pairTag === 'hỏi/ngã') {
      return hasHoi && hasNga;
    }
    if (!pairTag && hasHoi && hasNga) {
      return true;
    }
    return false;
  }

  // 3. Final coda contrast (-n/-ng, -t/-c, -m/-p: identical phoneme initial + exact NFC nuclear vowel + tone)
  if (iniA === iniB && sA.tone === sB.tone && areCodaContrastRhymes(exactRhymeA, exactRhymeB, pairTag)) {
    return !pairTag || ['n/ng', 't/c', 'm/p'].includes(pairTag);
  }

  return false;
}

function parseValidatedPairSyllables(
  targetText?: string | null,
  minimalPairText?: string | null,
  phonologicalPair?: string | null,
): { sylsA: AnalyzedNfcSyllable[]; sylsB: AnalyzedNfcSyllable[]; pairTag: string } | null {
  if (!targetText || !minimalPairText) return null;
  const strippedA = stripShowcaseEditorialPrefix(targetText);
  const strippedB = stripShowcaseEditorialPrefix(minimalPairText);
  if (!strippedA || !strippedB) return null;
  const cleanA = normalizeVietnameseText(strippedA).toLocaleLowerCase('vi-VN').trim();
  const cleanB = normalizeVietnameseText(strippedB).toLocaleLowerCase('vi-VN').trim();
  if (!cleanA || !cleanB || cleanA === cleanB) return null;

  const pairTag = (phonologicalPair ?? '').trim().toLocaleLowerCase('vi-VN');
  if (pairTag === 'ng/ngh' || pairTag === 'c/k/q' || pairTag === 'g/gh') {
    return null;
  }

  const tokensA = cleanA.split(/\s+/).filter(Boolean);
  const tokensB = cleanB.split(/\s+/).filter(Boolean);
  if (tokensA.length === 0 || tokensB.length === 0 || tokensA.length > 3 || tokensB.length > 3) {
    return null;
  }

  const sylsA: AnalyzedNfcSyllable[] = tokensA.map(tok => ({
    ...analyzeVietnameseSyllable(tok),
    nfcToneless: stripVietnameseToneMarksOnly(tok),
  }));
  const sylsB: AnalyzedNfcSyllable[] = tokensB.map(tok => ({
    ...analyzeVietnameseSyllable(tok),
    nfcToneless: stripVietnameseToneMarksOnly(tok),
  }));
  if (!sylsA.every(s => s.valid) || !sylsB.every(s => s.valid)) {
    return null;
  }

  return { sylsA, sylsB, pairTag };
}

export function isCarrierSyllableContrastPair(
  targetText?: string | null,
  minimalPairText?: string | null,
  phonologicalPair?: string | null,
): boolean {
  const parsed = parseValidatedPairSyllables(targetText, minimalPairText, phonologicalPair);
  if (!parsed) return false;
  const { sylsA, sylsB, pairTag } = parsed;
  for (const sA of sylsA) {
    for (const sB of sylsB) {
      if (areSingleFeatureMinimalPairSyllables(sA, sB, pairTag)) {
        return true;
      }
    }
  }
  return false;
}

export function isStrictWholePhraseMinimalPair(
  targetText?: string | null,
  minimalPairText?: string | null,
  phonologicalPair?: string | null,
): boolean {
  const parsed = parseValidatedPairSyllables(targetText, minimalPairText, phonologicalPair);
  if (!parsed) return false;
  const { sylsA, sylsB, pairTag } = parsed;
  if (sylsA.length !== sylsB.length) return false;

  const diffIndices: number[] = [];
  for (let i = 0; i < sylsA.length; i += 1) {
    if (sylsA[i]!.normalized !== sylsB[i]!.normalized) {
      diffIndices.push(i);
    }
  }

  // 1-syllable minimal pair OR multi-syllable phrase where all non-contrasting positions match identically
  if (diffIndices.length === 1) {
    const idx = diffIndices[0]!;
    return areSingleFeatureMinimalPairSyllables(sylsA[idx]!, sylsB[idx]!, pairTag);
  }

  // 2-syllable L/N metathesis (e.g. "lá non" <-> "ná lon")
  if (
    sylsA.length === 2 &&
    diffIndices.length === 2 &&
    (!pairTag || pairTag === 'l/n') &&
    areSingleFeatureMinimalPairSyllables(sylsA[0]!, sylsB[0]!, 'l/n') &&
    areSingleFeatureMinimalPairSyllables(sylsA[1]!, sylsB[1]!, 'l/n') &&
    sylsA[0]!.initial !== sylsA[1]!.initial &&
    sylsA[0]!.initial === sylsB[1]!.initial &&
    sylsA[1]!.initial === sylsB[0]!.initial
  ) {
    return true;
  }

  return false;
}

export function isGenuinePhonologicalMinimalPair(
  targetText?: string | null,
  minimalPairText?: string | null,
  phonologicalPair?: string | null,
): boolean {
  return isStrictWholePhraseMinimalPair(targetText, minimalPairText, phonologicalPair);
}

export function selectDiverseShowcaseCards(
  pool: readonly ExerciseSnapshot[],
  limit = 4,
): ExerciseSnapshot[] {
  if (pool.length <= limit) {
    return [...pool];
  }

  const chosen: ExerciseSnapshot[] = [];
  const chosenIds = new Set<string>();
  const usedModes = new Set<string>();
  const usedUnits = new Set<string>();
  const usedImages = new Set<string>();
  const usedTopics = new Set<string>();

  const registerPick = (item: ExerciseSnapshot) => {
    chosen.push(item);
    chosenIds.add(item.id);
    if (item.interactionMode) usedModes.add(item.interactionMode);
    if (item.contentUnit) usedUnits.add(item.contentUnit);
    if (item.promptImage) usedImages.add(item.promptImage);
    if (item.topic) usedTopics.add(item.topic);
  };

  const pickBestMatching = (predicate: (item: ExerciseSnapshot) => boolean) => {
    let best: ExerciseSnapshot | null = null;
    let bestScore = -1;
    for (const item of pool) {
      if (chosenIds.has(item.id) || !predicate(item)) continue;
      let score = 0;
      if (item.promptImage && !item.promptImage.includes('island-stage')) score += 4;
      if (item.promptImage && !usedImages.has(item.promptImage)) score += 3;
      if (item.contentUnit && !usedUnits.has(item.contentUnit)) score += 3;
      if (item.topic && !usedTopics.has(item.topic)) score += 2;
      if (
        isGenuinePhonologicalMinimalPair(
          item.targetText,
          item.minimalPairText,
          item.phonologicalPair,
        )
      ) {
        score += 3;
      }
      if (item.southernModelAudio) score += 2;
      if (score > bestScore) {
        bestScore = score;
        best = item;
      }
    }
    if (best) registerPick(best);
  };

  // 1. Genuine minimal-pair LISTEN_REPEAT
  pickBestMatching(
    item =>
      item.interactionMode === 'LISTEN_REPEAT' &&
      Boolean(item.modelAudio) &&
      isGenuinePhonologicalMinimalPair(
        item.targetText,
        item.minimalPairText,
        item.phonologicalPair,
      ),
  );

  // 2. Dual-dialect Bắc–Nam item when available
  if (chosen.length < limit) {
    pickBestMatching(
      item => Boolean(item.southernModelAudio) && item.interactionMode !== 'PICTURE_NAMING',
    );
  }

  // 3. CHOICE_SPEAK interaction mode when available
  if (chosen.length < limit) {
    pickBestMatching(item => item.interactionMode === 'CHOICE_SPEAK');
  }

  // 4. PICTURE_NAMING interaction mode when available
  if (chosen.length < limit) {
    pickBestMatching(item => item.interactionMode === 'PICTURE_NAMING');
  }

  // Fill remaining slots maximizing visual, unit, topic, and mode diversity
  while (chosen.length < limit) {
    let best: ExerciseSnapshot | null = null;
    let bestScore = -1;
    for (const item of pool) {
      if (chosenIds.has(item.id)) continue;
      let score = 0;
      if (item.interactionMode && !usedModes.has(item.interactionMode)) score += 8;
      if (item.contentUnit && !usedUnits.has(item.contentUnit)) score += 5;
      if (
        isGenuinePhonologicalMinimalPair(
          item.targetText,
          item.minimalPairText,
          item.phonologicalPair,
        )
      ) {
        score += 4;
      }
      if (item.southernModelAudio) score += 4;
      if (item.promptImage && !item.promptImage.includes('island-stage')) score += 3;
      if (item.promptImage && !usedImages.has(item.promptImage)) score += 3;
      if (item.topic && !usedTopics.has(item.topic)) score += 2;
      if (score > bestScore) {
        bestScore = score;
        best = item;
      }
    }
    if (!best) break;
    registerPick(best);
  }

  return chosen;
}

function ShowcaseFallbackThumbSvg({ index }: { index: number }) {
  const palettes = [
    { bg: '#fef3c7', ring: '#f59e0b', dot: '#0d9488' },
    { bg: '#ccfbf1', ring: '#0d9488', dot: '#f97316' },
    { bg: '#ede9fe', ring: '#7c3aed', dot: '#10b981' },
    { bg: '#ffe4e6', ring: '#f43f5e', dot: '#eab308' },
  ] as const;
  const pal = palettes[index % palettes.length]!;
  return (
    <svg
      width={44}
      height={44}
      viewBox="0 0 44 44"
      className="showcase-card-thumb-svg"
      aria-hidden="true"
    >
      <rect x="1" y="1" width="42" height="42" rx="11" fill={pal.bg} />
      <circle cx="22" cy="20" r="10" fill={pal.ring} fillOpacity="0.22" stroke={pal.ring} strokeWidth="2.2" />
      <path
        d="M14 29 Q22 23 30 29"
        fill="none"
        stroke={pal.dot}
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <circle cx="28" cy="14" r="3" fill={pal.dot} />
    </svg>
  );
}

const SEGMENT_BENTO_CARDS: Record<NormalizedSegmentId, readonly SegmentBentoCardItem[]> = {
  child: [
    {
      id: 'child-1',
      badge: 'Bậc 1 · Soi khẩu hình',
      icon: 'sparkles',
      title: 'Gương soi miệng & Hình miệng mẫu',
      description: 'Quan sát trực quan vị trí đầu lưỡi, vòm miệng và hơi thở trước khi phát âm.',
    },
    {
      id: 'child-2',
      badge: 'Bậc 2–3 · Nghe mẫu',
      icon: 'volume',
      title: 'Giọng đọc rõ từng vần & dấu',
      description: 'Nghe mẫu ở tốc độ chậm 0.8x hoặc tự nhiên 1.0x qua các cặp âm tối thiểu l/n, s/x, tr/ch.',
    },
    {
      id: 'child-3',
      badge: 'Bậc 4–5 · Giao tiếp',
      icon: 'chat',
      title: 'Cụm từ, Câu khung & Kể chuyện',
      description: 'Tiến từ từ đơn lên câu giao tiếp 3–8 tiếng và đối thoại tình huống sinh động.',
    },
    {
      id: 'child-4',
      badge: '5 trò chơi giọng nói',
      icon: 'gamepad',
      title: 'Điều khiển trực tiếp bằng giọng',
      description: 'Phi Đội Nón Lá, Vườn Pha Lê 6 Thanh, Truyện Kể Tương Tác, Mưa Chữ 60fps và Nón Lá Vượt Đồng phản hồi micro thời gian thực.',
    },
  ],
  guardian: [
    {
      id: 'guardian-1',
      badge: 'Chấm ngay 1 chạm',
      icon: 'star',
      title: 'Ẩn nhẹ khi bé nói, mở ngay khi cần',
      description: 'Giữ màn hình bé ấm áp; phụ huynh bấm 1 chạm xem điểm khích lệ, âm tiết khớp và gợi ý sửa.',
    },
    {
      id: 'guardian-2',
      badge: 'Nghe lại đối chiếu',
      icon: 'headphones',
      title: 'Phát lại bản thu của con tức thì',
      description: 'Nghe đối chiếu trực tiếp giọng con vừa thu với giọng mẫu ngay trên cùng một màn hình.',
    },
    {
      id: 'guardian-3',
      badge: 'Báo cáo gia đình',
      icon: 'chart',
      title: 'Theo dõi 5 Bậc & Lịch sử buổi tập',
      description: 'Nhìn rõ tiến độ qua từng bậc ngôn ngữ, số phiên hoàn thành và nhật ký âm thanh 30 ngày.',
    },
    {
      id: 'guardian-4',
      badge: 'Quyền riêng tư',
      icon: 'shield',
      title: 'Kiểm soát quyền ghi âm minh bạch',
      description: 'Chủ động bật hoặc rút lại đồng ý ghi âm cho từng hồ sơ bé bất cứ lúc nào.',
    },
  ],
  specialist: [
    {
      id: 'spec-1',
      badge: 'Trò chơi 1 · Cặp âm L / N',
      icon: 'rocket',
      title: 'Phi Đội Nón Lá (luyện l/n)',
      description: 'Bé nghe rồi nói rõ "nón" hay "lón" để chiếc nón lá bay qua cổng mây; nói nhầm l/n thì được gợi ý khẩu hình, không bị chê.',
    },
    {
      id: 'spec-2',
      badge: 'Trò chơi 2 · Lên xuống giọng',
      icon: 'music',
      title: 'Vườn Pha Lê 6 Thanh Điệu',
      description: 'Đường lượn cao độ giọng nói trực tiếp giúp bé cảm nhận trực quan 6 dấu thanh tiếng Việt.',
    },
    {
      id: 'spec-3',
      badge: 'Trò chơi 3 · Kể chuyện',
      icon: 'book',
      title: 'Sân Khấu Truyện Kể',
      description: 'Bé đóng vai trả lời câu giao tiếp để mở cảnh rối nước, rước đèn và vườn cổ tích.',
    },
    {
      id: 'spec-4',
      badge: 'Liên thông 1 chạm',
      icon: 'compass',
      title: 'Học xong vào thẳng Trò chơi',
      description: 'Bộ từ và cặp âm bé vừa luyện ở Phòng tập tự động nạp vào cả 5 trò chơi.',
    },
  ],
  council: [
    {
      id: 'council-1',
      badge: 'Bố mẹ làm chủ',
      icon: 'shield',
      title: 'Chỉ ghi âm khi bố mẹ đồng ý',
      description: 'Bố mẹ chủ động bật, tắt hoặc rút lại quyền thu âm của từng bé bất cứ lúc nào; bản thu tự xóa sau 30 ngày.',
    },
    {
      id: 'council-2',
      badge: 'Không phán xét bé',
      icon: 'heart',
      title: 'Khích lệ ấm áp, không gây áp lực',
      description: 'Màn hình của bé không có đồng hồ đếm ngược, không hiện lời chê và tách riêng sự cố micro khỏi lượt tập.',
    },
    {
      id: 'council-3',
      badge: 'Bảo vệ trẻ em',
      icon: 'award',
      title: 'Riêng tư & Tuân thủ luật Việt Nam',
      description: 'Hồ sơ chỉ dùng biệt danh ở nhà, không quảng cáo và tuân thủ Luật BVDLCN 91/2025/QH15 cùng Luật Trẻ em 102/2016/QH13.',
    },
  ],
};

const SEGMENT_TABS: ReadonlyArray<{
  id: NormalizedSegmentId;
  testId: string;
  legacyTestId: string;
  icon: PopIconName;
  label: string;
}> = [
  {
    id: 'child',
    testId: 'home.segment.child',
    legacyTestId: 'landing.tab.catalog',
    icon: 'book',
    label: 'Góc của bé',
  },
  {
    id: 'guardian',
    testId: 'home.segment.guardian',
    legacyTestId: 'landing.tab.tones',
    icon: 'users',
    label: 'Phụ huynh',
  },
  {
    id: 'specialist',
    testId: 'home.segment.specialist',
    legacyTestId: 'landing.tab.roles',
    icon: 'gamepad',
    label: 'Trò chơi giọng nói',
  },
  {
    id: 'council',
    testId: 'home.segment.council',
    legacyTestId: 'landing.tab.architecture',
    icon: 'shield',
    label: 'An toàn & Riêng tư',
  },
];

export interface LandingSegmentedShowcaseProps {
  exercises?: ExerciseSnapshot[];
  exerciseId?: string;
  selectedExerciseId?: string;
  exercise?: ExerciseSnapshot;
  playingModelAudio?: boolean;
  playingPreviewId?: string | null;
  playbackRate?: number;
  apiUrl?: string;
  initialTab?: LandingShowcaseTabId;
  defaultTab?: LandingShowcaseTabId;
  onSelectExercise?: (exerciseId: string) => void;
  onPlayExercise?: (exercise: ExerciseSnapshot) => void;
  onPlaySample?: (exercise: ExerciseSnapshot) => void;
  onPlayModelPrompt?: (options?: { targetExercise?: ExerciseSnapshot }) => void;
}

export function LandingSegmentedShowcase({
  exercises = [],
  exerciseId,
  selectedExerciseId,
  exercise,
  playingModelAudio,
  playingPreviewId,
  playbackRate = 1,
  apiUrl = DEFAULT_API_URL,
  initialTab,
  defaultTab = 'catalog',
  onSelectExercise,
  onPlayExercise,
  onPlaySample,
  onPlayModelPrompt,
}: LandingSegmentedShowcaseProps) {
  const [activeSegment, setActiveSegment] = useState<NormalizedSegmentId>(() =>
    normalizeSegmentTab(initialTab ?? defaultTab),
  );
  const [selectedStage, setSelectedStage] = useState<CurriculumStageType | null>(null);
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, boolean>>({});
  const [localSelectedId, setLocalSelectedId] = useState<string>(
    () => selectedExerciseId ?? exerciseId ?? exercise?.id ?? exercises[0]?.id ?? '',
  );
  const [internalPlayingId, setInternalPlayingId] = useState<string | null>(null);
  const [playbackNotice, setPlaybackNotice] = useState('');

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const mountedRef = useRef(true);
  const samplePlaybackRef = useRef<SamplePlaybackController | null>(null);

  if (!samplePlaybackRef.current) {
    samplePlaybackRef.current = createSamplePlaybackController({
      speakerTailMs: 0,
      errorMessage: SAMPLE_PLAYBACK_ERROR_MESSAGE,
      onStateChange: snap => {
        if (!mountedRef.current) return;
        setInternalPlayingId(snap.isPlaying ? snap.playingItemKey : null);
      },
      onPlaybackError: message => {
        if (!mountedRef.current) return;
        setPlaybackNotice(message || SAMPLE_PLAYBACK_ERROR_MESSAGE);
      },
    });
  }

  useEffect(() => {
    mountedRef.current = true;
    const stopPlayback = () => {
      samplePlaybackRef.current?.invalidate();
      setInternalPlayingId(null);
    };
    const handleVisibility = () => {
      if (document.hidden) stopPlayback();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', stopPlayback);

    return () => {
      mountedRef.current = false;
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', stopPlayback);
      samplePlaybackRef.current?.invalidate({ releaseElement: true, silent: true });
      audioRef.current = null;
    };
  }, []);

  useEffect(() => {
    const controlledId = selectedExerciseId ?? exerciseId;
    if (controlledId) {
      setLocalSelectedId(controlledId);
    }
  }, [exerciseId, selectedExerciseId]);

  useEffect(() => {
    if (audioRef.current) {
      try {
        audioRef.current.playbackRate = playbackRate;
      } catch {
        // Ignore live playbackRate updates on unsupported media runtimes.
      }
    }
  }, [playbackRate]);

  const previewDeck = useMemo(() => {
    const sourcePool = exercises.length > 0 ? exercises : DEFAULT_GUEST_SHOWCASE_DECK;
    if (selectedStage) {
      const stagePool = sourcePool.filter(item => inferCurriculumStage(item) === selectedStage);
      if (stagePool.length > 0) {
        return selectDiverseShowcaseCards(stagePool, 4);
      }
    }
    return selectDiverseShowcaseCards(sourcePool, 4);
  }, [exercises, selectedStage]);

  const effectiveSelectedId =
    selectedExerciseId ?? exerciseId ?? (localSelectedId || previewDeck[0]?.id || '');

  const externalPlayingId =
    playingPreviewId !== undefined
      ? playingModelAudio === false
        ? null
        : playingPreviewId
      : null;
  const effectivePlayingId = internalPlayingId ?? externalPlayingId;
  const isAnyAudioPlaying = Boolean(playingModelAudio) || Boolean(internalPlayingId);

  useEffect(() => {
    if (externalPlayingId) {
      samplePlaybackRef.current?.invalidate();
      setInternalPlayingId(null);
    }
  }, [externalPlayingId]);

  function handleSelectSegment(nextSegment: NormalizedSegmentId) {
    if (nextSegment !== activeSegment) {
      samplePlaybackRef.current?.invalidate();
      setInternalPlayingId(null);
      setPlaybackNotice('');
    }
    setActiveSegment(nextSegment);
  }

  function handleSelectCard(nextId: string) {
    setLocalSelectedId(nextId);
    onSelectExercise?.(nextId);
  }

  function playInternalAudio(itemKey: string, rawAudioPath: string) {
    resumeSharedMediaAudioContext();
    const snap = samplePlaybackRef.current?.snapshot();
    if ((internalPlayingId === itemKey || snap?.playingItemKey === itemKey) && snap?.isPlaying) {
      samplePlaybackRef.current?.invalidate();
      setInternalPlayingId(null);
      return;
    }

    const mediaHref = resolveMediaHref(apiUrl, rawAudioPath);
    if (!mediaHref) {
      setPlaybackNotice(SAMPLE_PLAYBACK_ERROR_MESSAGE);
      return;
    }

    setPlaybackNotice('');
    let player = audioRef.current;
    if (!player) {
      player = new Audio();
      audioRef.current = player;
    }

    samplePlaybackRef.current?.startPlayback({
      itemKey,
      audio: player,
      src: mediaHref,
      playbackRate,
      configureAudio: targetAudio => {
        configureCrossOriginSampleAudio(targetAudio, mediaHref);
      },
    });
  }

  function handlePlayExerciseItem(targetItem: ExerciseSnapshot) {
    handleSelectCard(targetItem.id);
    if (!targetItem.modelAudio || targetItem.interactionMode === 'PICTURE_NAMING') return;

    if (onPlayExercise || onPlaySample || onPlayModelPrompt) {
      samplePlaybackRef.current?.invalidate();
      setInternalPlayingId(null);
    }
    if (onPlayExercise) {
      onPlayExercise(targetItem);
      return;
    }
    if (onPlaySample) {
      onPlaySample(targetItem);
      return;
    }
    if (onPlayModelPrompt) {
      onPlayModelPrompt({ targetExercise: targetItem });
      return;
    }
    playInternalAudio(targetItem.id, targetItem.modelAudio);
  }

  function handlePlaySouthernExerciseItem(targetItem: ExerciseSnapshot) {
    handleSelectCard(targetItem.id);
    if (!targetItem.southernModelAudio || targetItem.interactionMode === 'PICTURE_NAMING') return;
    playInternalAudio(`${targetItem.id}:south`, targetItem.southernModelAudio);
  }

  function handleTabListKeyDown(event: React.KeyboardEvent<HTMLElement>) {
    const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]'));
    const currentIndex = Math.max(
      0,
      SEGMENT_TABS.findIndex(item => item.id === activeSegment),
    );
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % SEGMENT_TABS.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + SEGMENT_TABS.length) % SEGMENT_TABS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = SEGMENT_TABS.length - 1;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    const target = SEGMENT_TABS[nextIndex];
    if (target) {
      handleSelectSegment(target.id);
      tabs[nextIndex]?.focus();
    }
  }

  return (
    <section
      className="landing-showcase-shell"
      id="practice-section"
      aria-label="Cách hoạt động trong 3 bước và 4 giá trị cốt lõi"
      data-testid="landing.showcase"
    >
      <div className="home-bento-showcase" data-testid="home.segmented-showcase">
        <div className="home-showcase-top">
          <div className="home-steps-inline" data-testid="home.how-it-works">
            <span className="home-step-item">
              <strong>1.</strong> Soi khẩu hình
            </span>
            <span className="home-step-arrow" aria-hidden="true">
              ·
            </span>
            <span className="home-step-item">
              <strong>2.</strong> Luyện 5 Bậc &amp; Chơi Game Giọng Nói
            </span>
            <span className="home-step-arrow" aria-hidden="true">
              ·
            </span>
            <span className="home-step-item">
              <strong>3.</strong> Gia đình &amp; thầy cô đồng hành
            </span>
          </div>

          <div
            className="landing-tabs-nav"
            role="tablist"
            aria-label="Chọn góc nhìn đối tượng"
            onKeyDown={handleTabListKeyDown}
          >
            {SEGMENT_TABS.map(tab => {
              const isSelected = activeSegment === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  id={`landing-tab-${tab.id}`}
                  aria-selected={isSelected}
                  aria-controls={`landing-panel-${tab.id}`}
                  tabIndex={isSelected ? 0 : -1}
                  className={isSelected ? 'landing-tab-pill active' : 'landing-tab-pill'}
                  onClick={() => handleSelectSegment(tab.id)}
                  data-testid={tab.testId}
                >
                  <PopIcon name={tab.icon} size={16} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="v30-stage-strip" aria-label="Lộ trình khoa học 5 bậc phát triển lời nói">
          {CURRICULUM_STAGES.map(stageKey => {
            const meta = CURRICULUM_STAGE_META[stageKey];
            const isStageActive = selectedStage === stageKey;
            const compactStageLabel =
              stageKey === 'STAGE_1_ARTICULATION'
                ? 'Bậc 1 · Khẩu hình'
                : stageKey === 'STAGE_2_SYLLABLE_TONE'
                  ? 'Bậc 2 · Vần & 6 Thanh'
                  : stageKey === 'STAGE_3_WORD_POSITION'
                    ? 'Bậc 3 · Từ đơn & Ghép'
                    : stageKey === 'STAGE_4_PHRASE_CARRIER'
                      ? 'Bậc 4 · Cụm từ & Câu'
                      : 'Bậc 5 · Kể chuyện';
            return (
              <button
                key={stageKey}
                type="button"
                aria-pressed={isStageActive}
                className={isStageActive ? 'v30-stage-pill active' : 'v30-stage-pill'}
                onClick={() => {
                  setActiveSegment('child');
                  setSelectedStage(prev => (prev === stageKey ? null : stageKey));
                }}
                data-testid={`home.stage-pill.${stageKey}`}
              >
                <img
                  src={STAGE_4D_THUMBS[stageKey]}
                  alt=""
                  aria-hidden="true"
                  width={42}
                  height={42}
                  className="v30-stage-pill-thumb"
                />
                <div className="v30-stage-pill-copy">
                  <strong>{compactStageLabel}</strong>
                  <small>{meta.recommendedGame === 'G1' ? 'Nón Lá l/n' : meta.recommendedGame === 'G2' ? 'Pha Lê 6 Thanh' : 'Truyện Kể'}</small>
                </div>
              </button>
            );
          })}
        </div>

        {playbackNotice && (
          <p role="status" className="muted no-margin" data-testid="landing.playback-notice">
            {playbackNotice}
          </p>
        )}

        <div
          className="home-bento-row-4"
          role="tabpanel"
          id={`landing-panel-${activeSegment}`}
          aria-labelledby={`landing-tab-${activeSegment}`}
          data-testid="home.guest-catalog-preview"
        >
          {activeSegment === 'child' && previewDeck.length > 0
            ? previewDeck.map((item, idx) => {
                const selected = item.id === effectiveSelectedId;
                const hideAnswer = item.interactionMode === 'PICTURE_NAMING';
                const isPlayingThis = effectivePlayingId === item.id && isAnyAudioPlaying;
                const isPlayingSouth =
                  effectivePlayingId === `${item.id}:south` && isAnyAudioPlaying;
                const topicMeta = getExerciseTopicMeta(item);
                const modeLabel =
                  item.interactionMode === 'CHOICE_SPEAK'
                    ? 'Chọn từ'
                    : hideAnswer
                      ? 'Nhìn hình'
                      : 'Nghe nhắc lại';
                const cleanTargetHeading = stripShowcaseEditorialPrefix(
                  item.targetText?.trim() || item.title?.trim() || '',
                );
                const cardTitle = hideAnswer
                  ? `Đố vui tranh · ${topicMeta.label}`
                  : cleanTargetHeading || `Bài mẫu #${idx + 1}`;
                const cleanTargetForPair = stripShowcaseEditorialPrefix(
                  item.targetText ?? '',
                ).toLocaleLowerCase('vi-VN');
                const cleanFoilForPair = stripShowcaseEditorialPrefix(
                  item.minimalPairText ?? '',
                ).toLocaleLowerCase('vi-VN');
                const showMinimalPairCaption =
                  !hideAnswer &&
                  Boolean(cleanTargetForPair && cleanFoilForPair) &&
                  isStrictWholePhraseMinimalPair(
                    cleanTargetForPair,
                    cleanFoilForPair,
                    item.phonologicalPair,
                  );
                const resolvedThumbHref = item.promptImage
                  ? resolveMediaHref(apiUrl, item.promptImage)
                  : '';

                return (
                  <article
                    key={item.id}
                    className={
                      selected
                        ? 'home-bento-card tone-card tone-card-active'
                        : 'home-bento-card tone-card'
                    }
                    onClick={() => handleSelectCard(item.id)}
                    data-testid={`home.guest.lesson-card.${item.id}`}
                  >
                    <div className="home-bento-card-top">
                      <span
                        className="showcase-card-thumb-wrap"
                        data-testid={`home.guest.thumb.${item.id}`}
                      >
                        {resolvedThumbHref && !brokenThumbs[item.id] ? (
                          <img
                            src={resolvedThumbHref}
                            alt={
                              hideAnswer
                                ? 'Tranh đố vui cho bé gọi tên'
                                : `Minh họa ${cardTitle}`
                            }
                            width={44}
                            height={44}
                            loading="lazy"
                            className="showcase-card-thumb-img"
                            onError={() =>
                              setBrokenThumbs(prev =>
                                prev[item.id] ? prev : { ...prev, [item.id]: true },
                              )
                            }
                          />
                        ) : (
                          <ShowcaseFallbackThumbSvg index={idx} />
                        )}
                      </span>
                      <div className="showcase-card-head-badges">
                        <span className="badge tone-card-badge tone-teal">{modeLabel}</span>
                        <span className="tone-card-unit-text">
                          {item.southernModelAudio && !hideAnswer
                            ? `${CONTENT_UNIT_SHORT_LABELS[item.contentUnit]} · Bắc–Nam`
                            : CONTENT_UNIT_SHORT_LABELS[item.contentUnit]}
                        </span>
                      </div>
                    </div>
                    <strong className="tone-card-word">{cardTitle}</strong>
                    <span className="tone-card-meta">
                      {hideAnswer
                        ? 'Ẩn đáp án để bé nhìn tranh tự gọi tên.'
                        : showMinimalPairCaption
                          ? `Đối âm: “${cleanTargetForPair}” ↔ “${cleanFoilForPair}”`
                          : `Chủ đề ${topicMeta.label} · Nghe chậm 0.8x & 1.0x`}
                    </span>
                    {hideAnswer ? (
                      <a
                        href="#home-auth-section"
                        className="secondary tone-card-play-btn"
                        onClick={event => event.stopPropagation()}
                        data-testid={`home.guest.open-picture.${item.id}`}
                      >
                        <PopIcon name="sparkles" size={15} />
                        <span>Cùng bé mở tranh</span>
                      </a>
                    ) : item.southernModelAudio ? (
                      <div className="showcase-dual-play-row">
                        {item.modelAudio && (
                          <button
                            type="button"
                            className={
                              isPlayingThis
                                ? 'secondary tone-card-play-btn active'
                                : 'secondary tone-card-play-btn'
                            }
                            aria-pressed={isPlayingThis}
                            onClick={event => {
                              event.stopPropagation();
                              handlePlayExerciseItem(item);
                            }}
                            data-testid={`home.guest.play-card.${item.id}`}
                          >
                            <PopIcon name={isPlayingThis ? 'stop' : 'volume'} size={15} />
                            <span>{isPlayingThis ? 'Đang phát…' : 'Giọng Bắc'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className={
                            isPlayingSouth
                              ? 'secondary tone-card-play-btn active'
                              : 'secondary tone-card-play-btn'
                          }
                          aria-pressed={isPlayingSouth}
                          onClick={event => {
                            event.stopPropagation();
                            handlePlaySouthernExerciseItem(item);
                          }}
                          data-testid={`home.guest.play-south.${item.id}`}
                        >
                          <PopIcon name={isPlayingSouth ? 'stop' : 'volume-wave'} size={15} />
                          <span>{isPlayingSouth ? 'Đang phát…' : 'Giọng Nam'}</span>
                        </button>
                      </div>
                    ) : (
                      item.modelAudio && (
                        <button
                          type="button"
                          className={
                            isPlayingThis
                              ? 'secondary tone-card-play-btn active'
                              : 'secondary tone-card-play-btn'
                          }
                          aria-pressed={isPlayingThis}
                          onClick={event => {
                            event.stopPropagation();
                            handlePlayExerciseItem(item);
                          }}
                          data-testid={`home.guest.play-card.${item.id}`}
                        >
                          <PopIcon name={isPlayingThis ? 'stop' : 'volume'} size={15} />
                          <span>{isPlayingThis ? 'Đang phát…' : 'Nghe mẫu'}</span>
                        </button>
                      )
                    )}
                  </article>
                );
              })
            : SEGMENT_BENTO_CARDS[activeSegment].map(card => (
                <article key={card.id} className="home-bento-card tone-card">
                  <div className="home-bento-card-top">
                    <span className="badge badge-done">{card.badge}</span>
                    <PopIcon name={card.icon} size={18} />
                  </div>
                  <strong className="tone-card-word">{card.title}</strong>
                  <span className="tone-card-meta">{card.description}</span>
                </article>
              ))}
        </div>
      </div>
    </section>
  );
}
