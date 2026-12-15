/**
 * SpeakUp Kids — Pure-TypeScript 10,000-Item Curriculum Mirror, Pedagogical Sorter,
 * Phonological Pair Grouping, Deterministic Deck Shuffler & Step Navigator.
 *
 * ZERO `node:*` imports: safe in Node, Next.js browser bundles, and React Native (`F-04`).
 */

import { z } from 'zod';
import {
  analyzeVietnameseSyllable,
  analyzeVietnameseText,
  stripVietnameseDiacritics,
  type AgeBandType,
  type ContentTopic,
  type ContentUnitType,
  type InteractionModeType,
  type VietnameseSyllableAnalysis,
  type VietnameseTone,
} from './vietnamese.ts';
import {
  CURRICULUM_10K_CHOICE_POOL,
  CURRICULUM_10K_CUSTOM_SLUGS,
  CURRICULUM_10K_ILLUSTRATIONS,
  CURRICULUM_10K_PACKED,
  CURRICULUM_10K_TOPICS,
} from './curriculum-10k-data.ts';

export const ExerciseSortMode = z.enum([
  'featured',
  'pedagogical',
  'syllables',
  'tones_asc',
  'syllables_asc',
  'phonological',
  'topic',
  'alphabetical',
]);

export type ExerciseSortModeType = z.infer<typeof ExerciseSortMode>;

export type PhonologicalPairGroup =
  | 'l/n'
  | 'tr/ch'
  | 's/x'
  | 'r/d/gi'
  | 'ng/ngh'
  | 'c/k/q'
  | 'hỏi/ngã'
  | 'other';

export const CANONICAL_PHONEME_GROUPS_10 = [
  'l/n',
  'tr/ch',
  's/x',
  'r/d/gi',
  'ng/ngh',
  'c/k/q',
  'hỏi/ngã',
  'n/ng',
  't/c',
  'm/p',
] as const;

export const PhonemeContrastGroup10 = z.enum(CANONICAL_PHONEME_GROUPS_10);
export type PhonemeContrastGroup10Type = z.infer<typeof PhonemeContrastGroup10>;

export interface Curriculum10kEntry {
  readonly id: string;
  readonly slug: string;
  readonly title: string;
  readonly targetText: string;
  readonly acceptedAnswers: string[];
  readonly contentUnit: ContentUnitType;
  readonly interactionMode: InteractionModeType;
  readonly version: number;
  readonly maxAttempts: number;
  readonly modelAudio: string | null;
  readonly promptImage: string | null;
  readonly ageBands: readonly AgeBandType[];
  readonly topic: ContentTopic;
  readonly topicIndex: number;
  readonly syllableCount: number;
  readonly difficulty: number;
  readonly choices: readonly string[] | null;
  readonly phonologicalPair: PhonologicalPairGroup;
}

export interface SortableCurriculumExercise {
  readonly id: string;
  readonly targetText: string;
  readonly contentUnit: ContentUnitType;
  readonly interactionMode?: string;
  readonly title?: string;
  readonly topic?: string;
  readonly syllableCount?: number;
  readonly promptImage?: string | null;
  readonly modelAudio?: string | null;
  readonly curriculumStage?: string | null;
  readonly phonologicalPair?: string | null;
  readonly minimalPairText?: string | null;
  readonly minimalPairAudio?: string | null;
  readonly minimalPairImage?: string | null;
  readonly southernModelAudio?: string | null;
  readonly dialoguePrompt?: string | null;
  readonly articulatoryCue?: Record<string, string> | null;
}

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function encodeUtf8Bytes(input: string): Uint8Array {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(input);
  }
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i += 1) {
    let code = input.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < input.length) {
      const next = input.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
        i += 1;
        bytes.push(
          0xf0 | (code >> 18),
          0x80 | ((code >> 12) & 0x3f),
          0x80 | ((code >> 6) & 0x3f),
          0x80 | (code & 0x3f),
        );
      }
    } else {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
  }
  return new Uint8Array(bytes);
}

/**
 * Pure-TS synchronous SHA-256 hex digest (zero `node:crypto` dependency).
 */
export function sha256Hex(input: string): string {
  const data = encodeUtf8Bytes(input);
  const bitLen = data.length * 8;
  const paddedLen = Math.ceil((data.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(data);
  padded[data.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const h = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const w = new Uint32Array(64);
  const rotr = (v: number, n: number) => (v >>> n) | (v << (32 - n));

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (hh + s1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h[0] = (h[0] + a) >>> 0;
    h[1] = (h[1] + b) >>> 0;
    h[2] = (h[2] + c) >>> 0;
    h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0;
    h[5] = (h[5] + f) >>> 0;
    h[6] = (h[6] + g) >>> 0;
    h[7] = (h[7] + hh) >>> 0;
  }

  return Array.from(h, word => word.toString(16).padStart(8, '0')).join('');
}

function slugifyPure(text: string): string {
  return stripVietnameseDiacritics(text.normalize('NFC').toLowerCase())
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Deterministically maps a curriculum slug to an RFC-4122 UUID string (`z.string().uuid()` valid).
 */
export function curriculumSlugToUuid(slug: string): string {
  const hex = sha256Hex(`speakup-10k:${slug}`).slice(0, 32);
  const v = '4' + hex.slice(13, 16);
  const variantNibble = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${v}-${variantNibble}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function capitalizeViFirst(text: string): string {
  if (!text) return text;
  return text.slice(0, 1).toLocaleUpperCase('vi-VN') + text.slice(1);
}

const UNIT_CODES: readonly ContentUnitType[] = ['WORD', 'PHRASE', 'SENTENCE'];
const UNIT_SLUG: readonly string[] = ['word', 'phrase', 'sentence'];
const MODE_CODES: readonly InteractionModeType[] = ['LISTEN_REPEAT', 'PICTURE_NAMING', 'CHOICE_SPEAK'];
const MODE_SLUG: readonly string[] = ['lr', 'pn', 'cs'];
const AGE_CODES: ReadonlyArray<readonly AgeBandType[]> = [['4-6'], ['7-8'], ['4-6', '7-8']];

const CONTENT_UNIT_RANK: Record<ContentUnitType, number> = {
  WORD: 0,
  PHRASE: 1,
  SENTENCE: 2,
};

const TONE_EASE_RANK: Record<VietnameseTone, number> = {
  ngang: 0,
  huyền: 1,
  sắc: 1,
  nặng: 2,
  hỏi: 3,
  ngã: 4,
};

const PAIR_GROUP_ORDER: Record<PhonologicalPairGroup, number> = {
  'l/n': 0,
  'tr/ch': 1,
  's/x': 2,
  'r/d/gi': 3,
  'ng/ngh': 4,
  'c/k/q': 5,
  'hỏi/ngã': 6,
  other: 7,
};

const TOPIC_INDEX_MAP = new Map<string, number>(
  CURRICULUM_10K_TOPICS.map((topic, idx) => [topic, idx]),
);

const INITIALS_SCAN = [
  'ngh', 'ng', 'nh', 'ch', 'tr', 'th', 'kh', 'ph', 'gh', 'gi', 'qu',
  'b', 'c', 'd', 'đ', 'g', 'h', 'k', 'l', 'm', 'n', 'p', 'r', 's', 't', 'v', 'x',
];

const HOI_CHARS = new Set('ảẳẩẻểỉỏổởủửỷ');
const NGA_CHARS = new Set('ãẵẫẽễĩõỗỡũữỹ');
const NANG_CHARS = new Set('ạặậẹệịọộợụựỵ');
const HUYEN_SAC_CHARS = new Set('àằầèềìòồờùừỳáắấéếíóốớúứý');

function stripPunctuationTokens(text: string): string {
  return text
    .normalize('NFC')
    .replace(/[^\p{L}\p{M}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function fastSyllablesAndFeatures(text: string): {
  syllableCount: number;
  toneRank: number;
  pair: PhonologicalPairGroup;
} {
  const norm = stripPunctuationTokens(text).toLowerCase();
  if (!norm) {
    return { syllableCount: 0, toneRank: 0, pair: 'other' };
  }
  const words = norm.split(/\s+/);
  let maxToneRank = 0;
  let hasHoiNga = false;
  let hasCkq = false;
  let pair: PhonologicalPairGroup | null = null;

  for (const w of words) {
    for (const ch of w) {
      if (NGA_CHARS.has(ch)) {
        hasHoiNga = true;
        maxToneRank = Math.max(maxToneRank, 4);
      } else if (HOI_CHARS.has(ch)) {
        hasHoiNga = true;
        maxToneRank = Math.max(maxToneRank, 3);
      } else if (NANG_CHARS.has(ch)) {
        maxToneRank = Math.max(maxToneRank, 2);
      } else if (HUYEN_SAC_CHARS.has(ch)) {
        maxToneRank = Math.max(maxToneRank, 1);
      }
    }
    if (pair === null) {
      for (const init of INITIALS_SCAN) {
        if (w.startsWith(init)) {
          if (init === 'l' || init === 'n') pair = 'l/n';
          else if (init === 'tr' || init === 'ch') pair = 'tr/ch';
          else if (init === 's' || init === 'x') pair = 's/x';
          else if (init === 'r' || init === 'd' || init === 'gi') pair = 'r/d/gi';
          else if (init === 'ngh' || init === 'ng') pair = 'ng/ngh';
          else if (init === 'c' || init === 'k' || init === 'qu') hasCkq = true;
          break;
        }
      }
    }
  }
  if (pair === null) {
    pair = hasHoiNga ? 'hỏi/ngã' : hasCkq ? 'c/k/q' : 'other';
  }
  return {
    syllableCount: words.length,
    toneRank: maxToneRank,
    pair,
  };
}

/**
 * Classifies a Vietnamese utterance into its primary minimal-pair practice family.
 */
export function detectPhonologicalPairGroup(text: string): PhonologicalPairGroup {
  const direct = analyzeVietnameseText(text);
  const analysis = direct.valid ? direct : analyzeVietnameseText(stripPunctuationTokens(text));
  if (analysis.valid) {
    for (const init of analysis.initials) {
      if (init === 'l' || init === 'n') return 'l/n';
      if (init === 'tr' || init === 'ch') return 'tr/ch';
      if (init === 's' || init === 'x') return 's/x';
      if (init === 'r' || init === 'd' || init === 'gi') return 'r/d/gi';
      if (init === 'ngh' || init === 'ng') return 'ng/ngh';
    }
    if (analysis.tones.some(t => t === 'hỏi' || t === 'ngã')) {
      return 'hỏi/ngã';
    }
    if (analysis.initials.some(init => init === 'c' || init === 'k' || init === 'qu')) {
      return 'c/k/q';
    }
  }
  return fastSyllablesAndFeatures(text).pair;
}

/**
 * Checks whether a Vietnamese utterance participates in a target phonological pair
 * without hiding overlapping traits (for example "chả cá" matches both `tr/ch` and `hỏi/ngã`).
 */
export function matchesPhonologicalPairGroup(
  text: string,
  pairFilter: PhonologicalPairGroup,
): boolean {
  if (pairFilter === 'other') {
    return detectPhonologicalPairGroup(text) === 'other';
  }
  const directAnalysis = analyzeVietnameseText(text);
  const analysis = directAnalysis.valid
    ? directAnalysis
    : analyzeVietnameseText(stripPunctuationTokens(text));
  if (analysis.valid) {
    if (pairFilter === 'l/n') return analysis.initials.some(i => i === 'l' || i === 'n');
    if (pairFilter === 'tr/ch') return analysis.initials.some(i => i === 'tr' || i === 'ch');
    if (pairFilter === 's/x') return analysis.initials.some(i => i === 's' || i === 'x');
    if (pairFilter === 'r/d/gi') return analysis.initials.some(i => i === 'r' || i === 'd' || i === 'gi');
    if (pairFilter === 'ng/ngh') return analysis.initials.some(i => i === 'ng' || i === 'ngh');
    if (pairFilter === 'c/k/q') return analysis.initials.some(i => i === 'c' || i === 'k' || i === 'qu');
    if (pairFilter === 'hỏi/ngã') return analysis.tones.some(t => t === 'hỏi' || t === 'ngã');
  }
  return detectPhonologicalPairGroup(text) === pairFilter;
}

const EXPLICIT_GROUP_10_ALIASES: Readonly<Record<string, PhonemeContrastGroup10Type>> = {
  'l/n': 'l/n',
  'n/l': 'l/n',
  'tr/ch': 'tr/ch',
  'ch/tr': 'tr/ch',
  's/x': 's/x',
  'x/s': 's/x',
  'r/d/gi': 'r/d/gi',
  'd/gi/r': 'r/d/gi',
  'd/gi': 'r/d/gi',
  'r/gi': 'r/d/gi',
  'ng/ngh': 'ng/ngh',
  'ngh/ng': 'ng/ngh',
  'c/k/q': 'c/k/q',
  'c/k/qu': 'c/k/q',
  'k/c/q': 'c/k/q',
  'hỏi/ngã': 'hỏi/ngã',
  'ngã/hỏi': 'hỏi/ngã',
  'hoi/nga': 'hỏi/ngã',
  'nga/hoi': 'hỏi/ngã',
  'thanh hỏi/thanh ngã': 'hỏi/ngã',
  'n/ng': 'n/ng',
  'ng/n': 'n/ng',
  't/c': 't/c',
  'c/t': 't/c',
  'm/p': 'm/p',
  'p/m': 'm/p',
};

function normalizeExplicitPhonemeGroup10(
  explicitPair: string | null | undefined,
): PhonemeContrastGroup10Type | null {
  if (typeof explicitPair !== 'string') {
    return null;
  }
  const cleaned = explicitPair
    .normalize('NFC')
    .toLowerCase()
    .trim()
    .replace(/\s*\/\s*/g, '/')
    .replace(/(^|\/)-+/g, '$1')
    .replace(/\s+/g, ' ');
  if (!cleaned) {
    return null;
  }
  return EXPLICIT_GROUP_10_ALIASES[cleaned] ?? null;
}

function extractVietnameseRhymeCoda(rhyme: string): string {
  if (rhyme.endsWith('ng')) return 'ng';
  if (rhyme.endsWith('nh')) return 'nh';
  if (rhyme.endsWith('ch')) return 'ch';
  if (rhyme.endsWith('n')) return 'n';
  if (rhyme.endsWith('t')) return 't';
  if (rhyme.endsWith('c')) return 'c';
  if (rhyme.endsWith('m')) return 'm';
  if (rhyme.endsWith('p')) return 'p';
  return '';
}

function collectValidVietnameseSyllables(targetText: string): VietnameseSyllableAnalysis[] {
  const direct = analyzeVietnameseText(targetText);
  if (direct.valid) {
    return direct.syllables;
  }
  const stripped = stripPunctuationTokens(targetText);
  if (!stripped) {
    return [];
  }
  const cleanAnalysis = analyzeVietnameseText(stripped);
  if (cleanAnalysis.valid) {
    return cleanAnalysis.syllables;
  }
  const out: VietnameseSyllableAnalysis[] = [];
  for (const token of stripped.split(/\s+/)) {
    const syl = analyzeVietnameseSyllable(token);
    if (syl.valid) {
      out.push(syl);
    }
  }
  return out;
}

/**
 * Pure 10-group phonological matcher (`0` `node:*` imports, Mobile `F-04` safe) supporting all
 * 10 canonical Vietnamese contrast groups (`l/n..hỏi/ngã` + final codas `n/ng`, `t/c`, `m/p`).
 */
export function matchesCanonicalPhonemeGroup10(
  targetText: string,
  group: PhonemeContrastGroup10Type,
  explicitPair?: string | null,
): boolean {
  if (normalizeExplicitPhonemeGroup10(explicitPair) === group) {
    return true;
  }
  if (typeof targetText !== 'string' || !targetText.trim()) {
    return false;
  }
  if (
    group === 'l/n' ||
    group === 'tr/ch' ||
    group === 's/x' ||
    group === 'r/d/gi' ||
    group === 'ng/ngh' ||
    group === 'c/k/q' ||
    group === 'hỏi/ngã'
  ) {
    if (matchesPhonologicalPairGroup(targetText, group)) {
      return true;
    }
    const validSyls = collectValidVietnameseSyllables(targetText);
    if (validSyls.length === 0) {
      return false;
    }
    if (group === 'l/n') return validSyls.some(s => s.initial === 'l' || s.initial === 'n');
    if (group === 'tr/ch') return validSyls.some(s => s.initial === 'tr' || s.initial === 'ch');
    if (group === 's/x') return validSyls.some(s => s.initial === 's' || s.initial === 'x');
    if (group === 'r/d/gi') {
      return validSyls.some(s => s.initial === 'r' || s.initial === 'd' || s.initial === 'gi');
    }
    if (group === 'ng/ngh') return validSyls.some(s => s.initial === 'ng' || s.initial === 'ngh');
    if (group === 'c/k/q') {
      return validSyls.some(s => s.initial === 'c' || s.initial === 'k' || s.initial === 'qu');
    }
    return validSyls.some(s => s.tone === 'hỏi' || s.tone === 'ngã');
  }

  const syllables = collectValidVietnameseSyllables(targetText);
  if (syllables.length === 0) {
    return false;
  }
  for (const syl of syllables) {
    const coda = extractVietnameseRhymeCoda(syl.rhyme);
    if (group === 'n/ng' && (coda === 'n' || coda === 'ng')) return true;
    if (group === 't/c' && (coda === 't' || coda === 'c')) return true;
    if (group === 'm/p' && (coda === 'm' || coda === 'p')) return true;
  }
  return false;
}

let cachedCatalog: Curriculum10kEntry[] | null = null;

/**
 * Decodes and memoizes the complete 10,000-item pure-TS SpeakUp Kids curriculum catalog.
 */
export function getCurriculum10kCatalog(): readonly Curriculum10kEntry[] {
  if (cachedCatalog) {
    return cachedCatalog;
  }
  const lines = CURRICULUM_10K_PACKED.split('\n');
  const entries: Curriculum10kEntry[] = new Array(lines.length);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const parts = line.split('|');
    const topicIndex = Number(parts[0]);
    const unitIndex = Number(parts[1]);
    const modeIndex = Number(parts[2]);
    const ageIndex = Number(parts[3]);
    const syllableCount = Number(parts[4]);
    const difficulty = Number(parts[5]);
    const imgIndex = Number(parts[6]);
    const choiceRaw = parts[7];
    const targetText = parts.slice(8).join('|');

    const topic = CURRICULUM_10K_TOPICS[topicIndex] as ContentTopic;
    const contentUnit = UNIT_CODES[unitIndex];
    const interactionMode = MODE_CODES[modeIndex];
    const slug =
      CURRICULUM_10K_CUSTOM_SLUGS[i] ??
      `${slugifyPure(topic)}.${slugifyPure(targetText)}.${UNIT_SLUG[unitIndex]}.${MODE_SLUG[modeIndex]}`;
    const promptImage = imgIndex >= 0 ? CURRICULUM_10K_ILLUSTRATIONS[imgIndex] : null;
    const choices =
      choiceRaw.length > 0
        ? choiceRaw.split(',').map(idxStr => CURRICULUM_10K_CHOICE_POOL[Number(idxStr)])
        : null;
    const fast = fastSyllablesAndFeatures(targetText);

    entries[i] = {
      id: curriculumSlugToUuid(slug),
      slug,
      title: capitalizeViFirst(targetText),
      targetText,
      acceptedAnswers: [targetText],
      contentUnit,
      interactionMode,
      version: 1,
      maxAttempts: 3,
      modelAudio: null,
      promptImage,
      ageBands: AGE_CODES[ageIndex],
      topic,
      topicIndex,
      syllableCount,
      difficulty,
      choices,
      phonologicalPair: fast.pair,
    };
  }

  cachedCatalog = entries;
  return entries;
}

/**
 * Pure helper alias for returning a fresh array copy of the sorted 10,000-item catalog.
 */
export function buildCurriculum10kCatalog(mode: ExerciseSortModeType = 'pedagogical'): Curriculum10kEntry[] {
  return sortExercisesPedagogically(getCurriculum10kCatalog(), mode);
}

function fnv1a32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function resolveFeaturedStageSlot(
  item: SortableCurriculumExercise,
  syllCount: number,
  toneRank: number,
): 0 | 1 | 2 | 3 | 4 {
  const rawStage = item.curriculumStage?.trim() ?? '';
  if (rawStage.startsWith('STAGE_2')) return 0;
  if (rawStage.startsWith('STAGE_3')) return 1;
  if (rawStage.startsWith('STAGE_4')) return 2;
  if (rawStage.startsWith('STAGE_5')) return 3;
  if (rawStage.startsWith('STAGE_1')) return 4;

  if (item.dialoguePrompt && item.dialoguePrompt.trim().length > 0) return 3;
  if (item.minimalPairText && item.minimalPairText.trim().length > 0) return 0;
  if (item.contentUnit === 'SENTENCE') return syllCount >= 6 ? 3 : 2;
  if (item.contentUnit === 'PHRASE' || syllCount >= 3) return 2;
  if (syllCount <= 1) return toneRank >= 1 ? 0 : 4;
  return 1;
}

function resolveFeaturedPairSlot(
  item: SortableCurriculumExercise,
  fastPair: PhonologicalPairGroup,
): number {
  const rawPair = item.phonologicalPair?.trim();
  if (
    rawPair &&
    rawPair !== 'other' &&
    rawPair !== 'general' &&
    Object.prototype.hasOwnProperty.call(PAIR_GROUP_ORDER, rawPair)
  ) {
    return PAIR_GROUP_ORDER[rawPair as PhonologicalPairGroup];
  }
  return PAIR_GROUP_ORDER[fastPair];
}

/**
 * Deterministic O(N log N) featured pedagogical interleaver:
 * - Prioritizes bespoke illustrations (/illustrations/items/, /illustrations/v37-diverse/, /illustrations/ln-v1/)
 *   and rich metadata (minimalPairText, dialoguePrompt, articulatoryCue) ahead of generic island placeholders.
 * - Round-robins across the 5 Curriculum Stages (STAGE_2, STAGE_3, STAGE_4, STAGE_5, STAGE_1) while rotating
 *   across all 8 phonological pairs (l/n, tr/ch, s/x, r/d/gi, ng/ngh, c/k/q, hỏi/ngã, general/other).
 * - Preserves 100% of input items with zero duplicates and zero dropped items.
 */
export function interleaveExercisesFeatured<T extends SortableCurriculumExercise>(
  items: readonly T[],
): T[] {
  if (items.length <= 1) {
    return items.slice();
  }

  type FeaturedEntry = {
    readonly item: T;
    readonly richness: number;
    readonly hashKey: number;
  };

  // 3 quality tiers x 5 curriculum stages x 8 phonological pairs
  const tiers: Array<Array<Array<FeaturedEntry[]>>> = Array.from({ length: 3 }, () =>
    Array.from({ length: 5 }, () => Array.from({ length: 8 }, () => [] as FeaturedEntry[])),
  );

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]!;
    const fast = fastSyllablesAndFeatures(item.targetText);
    const syllCount =
      typeof item.syllableCount === 'number' && item.syllableCount > 0
        ? item.syllableCount
        : fast.syllableCount;
    const stageSlot = resolveFeaturedStageSlot(item, syllCount, fast.toneRank);
    const pairSlot = resolveFeaturedPairSlot(item, fast.pair);

    const img = item.promptImage?.trim() ?? '';
    const isV37Img = img.startsWith('/illustrations/v37-diverse/');
    const isV39Img = img.startsWith('/illustrations/v39-expanded/');
    const isV40Img = img.startsWith('/illustrations/v40-mega/');
    const isLnImg = img.startsWith('/illustrations/ln-v1/');
    const isItemImg = img.startsWith('/illustrations/items/');
    const isBespokeImg = isV37Img || isV39Img || isV40Img || isLnImg || isItemImg;
    const isGenericPlaceholder =
      !img || img.includes('island-stage') || img.startsWith('/illustrations/topics/');

    const hasMinimalPair = Boolean(item.minimalPairText && item.minimalPairText.trim().length > 0);
    const hasPairMedia = Boolean(
      (item.minimalPairImage && item.minimalPairImage.trim().length > 0) ||
        (item.minimalPairAudio && item.minimalPairAudio.trim().length > 0),
    );
    const hasDialogue = Boolean(item.dialoguePrompt && item.dialoguePrompt.trim().length > 0);
    const hasCue = Boolean(
      item.articulatoryCue &&
        typeof item.articulatoryCue === 'object' &&
        Object.keys(item.articulatoryCue).length > 0,
    );

    const tierIdx = isBespokeImg
      ? 0
      : hasMinimalPair || hasDialogue || (hasCue && !isGenericPlaceholder)
        ? 1
        : 2;

    let richness = 0;
    if (isV37Img || isV39Img || isV40Img) richness += 26;
    else if (isLnImg) richness += 24;
    else if (isItemImg) richness += 20;
    else if (!isGenericPlaceholder) richness += 8;

    if (hasPairMedia) richness += 12;
    if (hasMinimalPair) richness += 14;
    if (hasDialogue) richness += 14;
    if (hasCue) richness += 8;
    if (syllCount >= 2) richness += 6;
    if (fast.toneRank >= 1) richness += 4;

    tiers[tierIdx]![stageSlot]![pairSlot]!.push({
      item,
      richness,
      hashKey: fnv1a32(`${item.targetText}|${item.id}`),
    });
  }

  const result: T[] = new Array(items.length);
  let outIdx = 0;
  let stageCursor = 0;
  let pairCursor = 0;

  for (let tierIdx = 0; tierIdx < 3; tierIdx += 1) {
    const grid = tiers[tierIdx]!;
    const heads: number[][] = Array.from({ length: 5 }, () => [0, 0, 0, 0, 0, 0, 0, 0]);
    const stageRemaining = [0, 0, 0, 0, 0];
    let tierRemaining = 0;

    for (let s = 0; s < 5; s += 1) {
      for (let p = 0; p < 8; p += 1) {
        const cell = grid[s]![p]!;
        if (cell.length > 1) {
          cell.sort((a, b) => {
            if (b.richness !== a.richness) return b.richness - a.richness;
            if (a.hashKey !== b.hashKey) return a.hashKey - b.hashKey;
            return a.item.id.localeCompare(b.item.id);
          });
        }
        stageRemaining[s]! += cell.length;
        tierRemaining += cell.length;
      }
    }

    while (tierRemaining > 0) {
      let chosenStage = -1;
      for (let sOffset = 0; sOffset < 5; sOffset += 1) {
        const candidateStage = (stageCursor + sOffset) % 5;
        if (stageRemaining[candidateStage]! > 0) {
          chosenStage = candidateStage;
          break;
        }
      }
      stageCursor = (chosenStage + 1) % 5;

      const stageRow = grid[chosenStage]!;
      const stageHeads = heads[chosenStage]!;
      let chosenPair = -1;
      for (let pOffset = 0; pOffset < 8; pOffset += 1) {
        const candidatePair = (pairCursor + pOffset) % 8;
        if (stageHeads[candidatePair]! < stageRow[candidatePair]!.length) {
          chosenPair = candidatePair;
          break;
        }
      }
      const headIdx = stageHeads[chosenPair]!;
      const picked = stageRow[chosenPair]![headIdx]!;
      stageHeads[chosenPair] = headIdx + 1;
      stageRemaining[chosenStage]! -= 1;
      tierRemaining -= 1;
      pairCursor = (chosenPair + 1) % 8;
      result[outIdx] = picked.item;
      outIdx += 1;
    }
  }

  return result;
}

/**
 * Non-clinical linguistic ordering of exercises across unit complexity, syllable count,
 * phonological pair focus, topic index, featured interleaved showcase, or Vietnamese alphabetical order.
 */
export function sortExercisesPedagogically<T extends SortableCurriculumExercise>(
  items: readonly T[],
  mode: ExerciseSortModeType = 'pedagogical',
  options?: { maskPictureNamingAlphabetical?: boolean },
): T[] {
  if (items.length <= 1) {
    return items.slice();
  }
  if (mode === 'featured') {
    return interleaveExercisesFeatured(items);
  }
  const maskPn = Boolean(options?.maskPictureNamingAlphabetical);
  const annotated = items.map((item, idx) => {
    const fast = fastSyllablesAndFeatures(item.targetText);
    const syllCount =
      typeof item.syllableCount === 'number' && item.syllableCount > 0
        ? item.syllableCount
        : fast.syllableCount;
    const unitRank = CONTENT_UNIT_RANK[item.contentUnit] ?? 3;
    const topicRank = item.topic ? (TOPIC_INDEX_MAP.get(item.topic) ?? 99) : 99;
    const isMaskedPn = maskPn && item.interactionMode === 'PICTURE_NAMING';
    return {
      item,
      idx,
      syllCount,
      toneRank: fast.toneRank,
      pairRank: PAIR_GROUP_ORDER[fast.pair],
      unitRank,
      topicRank,
      isMaskedPn,
    };
  });

  annotated.sort((a, b) => {
    if (mode === 'alphabetical') {
      if (a.isMaskedPn !== b.isMaskedPn) return a.isMaskedPn ? 1 : -1;
      if (a.isMaskedPn && b.isMaskedPn) return a.item.id.localeCompare(b.item.id);
      const cmp = a.item.targetText.localeCompare(b.item.targetText, 'vi');
      return cmp !== 0 ? cmp : a.item.id.localeCompare(b.item.id);
    }

    if (mode === 'syllables' || mode === 'syllables_asc') {
      if (a.syllCount !== b.syllCount) return a.syllCount - b.syllCount;
      if (a.unitRank !== b.unitRank) return a.unitRank - b.unitRank;
      if (a.toneRank !== b.toneRank) return a.toneRank - b.toneRank;
      const cmp = a.item.targetText.localeCompare(b.item.targetText, 'vi');
      return cmp !== 0 ? cmp : a.item.id.localeCompare(b.item.id);
    }

    if (mode === 'tones_asc') {
      if (a.toneRank !== b.toneRank) return a.toneRank - b.toneRank;
      if (a.syllCount !== b.syllCount) return a.syllCount - b.syllCount;
      if (a.unitRank !== b.unitRank) return a.unitRank - b.unitRank;
      const cmp = a.item.targetText.localeCompare(b.item.targetText, 'vi');
      return cmp !== 0 ? cmp : a.item.id.localeCompare(b.item.id);
    }

    if (mode === 'phonological') {
      if (a.pairRank !== b.pairRank) return a.pairRank - b.pairRank;
      if (a.syllCount !== b.syllCount) return a.syllCount - b.syllCount;
      if (a.unitRank !== b.unitRank) return a.unitRank - b.unitRank;
      const cmp = a.item.targetText.localeCompare(b.item.targetText, 'vi');
      return cmp !== 0 ? cmp : a.item.id.localeCompare(b.item.id);
    }

    if (mode === 'topic') {
      if (a.topicRank !== b.topicRank) return a.topicRank - b.topicRank;
      if (a.unitRank !== b.unitRank) return a.unitRank - b.unitRank;
      if (a.syllCount !== b.syllCount) return a.syllCount - b.syllCount;
      const cmp = a.item.targetText.localeCompare(b.item.targetText, 'vi');
      return cmp !== 0 ? cmp : a.item.id.localeCompare(b.item.id);
    }

    // Default: 'pedagogical' (WORD 1..2 syl -> PHRASE -> SENTENCE, lighter tones first)
    if (a.unitRank !== b.unitRank) return a.unitRank - b.unitRank;
    if (a.syllCount !== b.syllCount) return a.syllCount - b.syllCount;
    if (a.toneRank !== b.toneRank) return a.toneRank - b.toneRank;
    const cmp = a.item.targetText.localeCompare(b.item.targetText, 'vi');
    return cmp !== 0 ? cmp : a.item.id.localeCompare(b.item.id);
  });

  return annotated.map(entry => entry.item);
}

/**
 * Mulberry32 deterministic Fisher-Yates permutation for reproducible SSR & UI deck shuffles.
 */
export function shuffleDeckDeterministic<T>(items: readonly T[], seed: number): T[] {
  const copy = items.slice();
  if (copy.length <= 1) return copy;
  let state = (seed >>> 0) || 1;
  const nextRand = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(nextRand() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

/**
 * Selects a balanced mini study deck across WORD/PHRASE/SENTENCE units and phonological groups.
 */
export function buildBalancedStudyDeck<T extends SortableCurriculumExercise>(
  items: readonly T[],
  size = 8,
  seed = 42,
): T[] {
  if (items.length <= size) {
    return shuffleDeckDeterministic(items, seed);
  }
  const shuffled = shuffleDeckDeterministic(items, seed);
  const buckets: Record<ContentUnitType, T[]> = { WORD: [], PHRASE: [], SENTENCE: [] };
  for (const item of shuffled) {
    buckets[item.contentUnit]?.push(item);
  }
  const picked: T[] = [];
  const usedIds = new Set<string>();
  const order: ContentUnitType[] = ['WORD', 'WORD', 'PHRASE', 'WORD', 'PHRASE', 'SENTENCE', 'WORD', 'PHRASE'];
  let cursor = 0;

  while (picked.length < size && (buckets.WORD.length || buckets.PHRASE.length || buckets.SENTENCE.length)) {
    const targetUnit = order[cursor % order.length];
    cursor += 1;
    const bucket =
      buckets[targetUnit].length > 0
        ? buckets[targetUnit]
        : buckets.WORD.length > 0
          ? buckets.WORD
          : buckets.PHRASE.length > 0
            ? buckets.PHRASE
            : buckets.SENTENCE;
    const nextItem = bucket.shift();
    if (nextItem && !usedIds.has(nextItem.id)) {
      usedIds.add(nextItem.id);
      picked.push(nextItem);
    }
  }
  return picked;
}

/**
 * Moves forward (`delta = 1`) or backward (`delta = -1`) inside a study deck without wrapping unless requested.
 */
export function stepDeckExercise<T extends { id: string }>(
  items: readonly T[],
  currentId: string,
  delta: -1 | 1,
  wrap = false,
): T | null {
  if (items.length === 0) return null;
  const idx = items.findIndex(item => item.id === currentId);
  if (idx === -1) {
    return delta === 1 ? items[0] : items[items.length - 1];
  }
  const nextIdx = idx + delta;
  if (nextIdx >= 0 && nextIdx < items.length) {
    return items[nextIdx];
  }
  if (!wrap) return null;
  return items[(nextIdx + items.length) % items.length];
}

export { TONE_EASE_RANK };
