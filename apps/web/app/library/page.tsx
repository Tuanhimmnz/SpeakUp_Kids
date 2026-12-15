'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  CONTENT_TOPICS_30,
  CURRICULUM_STAGES,
  CURRICULUM_STAGE_META,
  DEFAULT_ARTICULATORY_CUES_BY_PAIR,
  Exercise,
  analyzeVietnameseSyllable,
  buildBalancedStudyDeck,
  buildVietnamesePhonologicalCompanionHint,
  deriveCodaMinimalFoil,
  detectPhonologicalPairGroup,
  getCurriculum10kCatalog,
  inferCurriculumStage,
  matchesPhonologicalPairGroup,
  normalizeVietnameseText,
  selectCompanionDisplayTips,
  sortExercisesPedagogically,
  stepDeckExercise,
  type ContentTopic,
  type ContentUnitType,
  type CurriculumStageType,
  type ExerciseSnapshot,
  type ExerciseSortModeType,
  type InteractionModeType,
  type PhonemeContrastGroup10Type,
  type PhonologicalPairGroup,
} from '@speakup/contracts';
import { AppFooter, AppHeader } from '../_ui/app-shell';
import { preloadAudioUrls } from '../_ui/audio-preloader';
import { PopIcon } from '../_ui/icons';
import { MascotChichSvg } from '../_ui/mascot-chich-svg';
import { resolveMediaHref } from '../_ui/media-url';
import { HandHighlight, Sheet, Sticker, runWithViewTransition } from '../_ui/pop-primitives';
import {
  createSamplePlaybackController,
  type SamplePlaybackController,
} from '../_ui/sample-playback-guard';
import { getAppSession, subscribeMemorySession } from '../_ui/session-store';
import {
  CONTENT_UNIT_LABELS,
  CONTENT_UNIT_SHORT_LABELS,
  INTERACTION_MODE_LABELS,
  VOICE_TOPIC_CATALOG,
  describeVietnamesePhonetics,
  getExerciseTopicMeta,
  inferExerciseTopicKey,
  inferSmartLibraryFiltersLocal,
  matchesVietnameseVoiceSearch,
  resolveCanonicalTopicFromAi,
} from '../_ui/vietnamese-voice-catalog';
import { resolveApiBaseUrl } from '../_ui/api-url';
import {
  buildLibraryHrefWithUrlState,
  clampLibraryPage,
  parseLibraryUrlState,
} from '../_ui/library-url';
import {
  ChimChichVoiceHelper,
  LiveAudioSpectrum,
  resumeSharedMediaAudioContext,
} from '../_ui/voice-visualizer';
import {
  LIBRARY_CONTRAST_PAIR_GAP_MS,
  LIBRARY_TOP_VISIBLE_PRELOAD_CARDS,
  collectLibraryTopVisiblePreloadUrls,
  playLibraryContrastPairSequence,
  resolveLibraryKeyboardAction,
  type LibraryContrastSequenceHandle,
} from './library-minimal-pair-player';

export {
  LIBRARY_CONTRAST_PAIR_GAP_MS,
  LIBRARY_TOP_VISIBLE_PRELOAD_CARDS,
  collectLibraryTopVisiblePreloadUrls,
  playLibraryContrastPairSequence,
  resolveLibraryKeyboardAction,
};

const API_BASE = resolveApiBaseUrl(process.env.NEXT_PUBLIC_API_URL);
const DEFAULT_API_URL = API_BASE;
export const PAGE_SIZE = 12;

export function resolveLibraryApiBase(rawApiUrl?: string): string {
  return resolveApiBaseUrl(rawApiUrl || API_BASE);
}

export type StageFilterMode = 'ALL' | CurriculumStageType;
export type LibraryScopeMode = 'recorded' | 'curriculum10k';

type LibraryExerciseCardItem = ExerciseSnapshot & {
  readonly topicHint?: ContentTopic;
  readonly syllableCount?: number;
  readonly practiceExerciseId?: string | null;
  readonly isCurriculum10k?: boolean;
  readonly audioUrlSouth?: string | null;
  readonly foilAudioUrl?: string | null;
};

function resolveExerciseSouthAudio(
  item: Pick<ExerciseSnapshot, 'southernModelAudio'> & { readonly audioUrlSouth?: string | null },
): string | null {
  const raw = item.southernModelAudio ?? item.audioUrlSouth ?? null;
  return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : null;
}

function resolveExerciseFoilAudio(
  item: Pick<ExerciseSnapshot, 'minimalPairAudio'> & { readonly foilAudioUrl?: string | null },
): string | null {
  const raw = item.minimalPairAudio ?? item.foilAudioUrl ?? null;
  return typeof raw === 'string' && raw.trim().length > 0 ? raw.trim() : null;
}

export type LibraryPairFilterMode = 'ALL' | PhonologicalPairGroup | PhonemeContrastGroup10Type;

export const PAIR_FILTERS: ReadonlyArray<{
  readonly key: LibraryPairFilterMode;
  readonly label: string;
}> = [
  { key: 'ALL', label: 'Tất cả cặp âm' },
  { key: 'l/n', label: 'l / n' },
  { key: 'tr/ch', label: 'tr / ch' },
  { key: 's/x', label: 's / x' },
  { key: 'r/d/gi', label: 'r / d / gi' },
  { key: 'ng/ngh', label: 'ng / ngh' },
  { key: 'c/k/q', label: 'c / k / q' },
  { key: 'hỏi/ngã', label: 'Hỏi / Ngã' },
  { key: 'n/ng', label: '-n / -ng' },
  { key: 't/c', label: '-t / -c' },
  { key: 'm/p', label: '-m / -p' },
];

export interface LibraryExtendedShareUrlState {
  readonly page: number;
  readonly topic: 'ALL' | ContentTopic;
  readonly stage: StageFilterMode;
  readonly pair: LibraryPairFilterMode;
  readonly q: string;
}

const PAIR_PARAM_ALIAS_MAP: Readonly<Record<string, LibraryPairFilterMode>> = {
  'l/n': 'l/n',
  'n/l': 'l/n',
  'tr/ch': 'tr/ch',
  'ch/tr': 'tr/ch',
  's/x': 's/x',
  'x/s': 's/x',
  'r/d/gi': 'r/d/gi',
  'd/gi/r': 'r/d/gi',
  'gi/d/r': 'r/d/gi',
  'ng/ngh': 'ng/ngh',
  'ngh/ng': 'ng/ngh',
  'c/k/q': 'c/k/q',
  'hỏi/ngã': 'hỏi/ngã',
  'ngã/hỏi': 'hỏi/ngã',
  'hoi/nga': 'hỏi/ngã',
  'nga/hoi': 'hỏi/ngã',
  'n/ng': 'n/ng',
  'ng/n': 'n/ng',
  't/c': 't/c',
  'c/t': 't/c',
  'm/p': 'm/p',
  'p/m': 'm/p',
};

export function normalizeLibraryPairParam(
  raw: string | null | undefined,
): LibraryPairFilterMode {
  if (!raw) return 'ALL';
  const cleaned = normalizeVietnameseText(raw)
    .toLocaleLowerCase('vi-VN')
    .trim()
    .replace(/_/g, '/')
    .replace(/\s*\/\s*/g, '/')
    .replace(/^-/g, '')
    .replace(/\/-/g, '/');
  if (!cleaned || cleaned === 'all') return 'ALL';
  return PAIR_PARAM_ALIAS_MAP[cleaned] ?? 'ALL';
}

export function sanitizeLibrarySearchQueryParam(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/[\u0000-\u001F\u007F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

export function parseLibraryExtendedUrlParams(search: string): LibraryExtendedShareUrlState {
  const base = parseLibraryUrlState(search);
  try {
    const params = new URLSearchParams(search);
    const pair = normalizeLibraryPairParam(params.get('pair'));
    const q = sanitizeLibrarySearchQueryParam(params.get('q'));
    return {
      page: base.page,
      topic: base.topic,
      stage: base.stage ?? 'ALL',
      pair,
      q,
    };
  } catch {
    return {
      page: base.page,
      topic: base.topic,
      stage: base.stage ?? 'ALL',
      pair: 'ALL',
      q: '',
    };
  }
}

export function buildLibraryShareableUrlHref(
  currentHref: string,
  state: LibraryExtendedShareUrlState,
): string {
  const baseHref = buildLibraryHrefWithUrlState(currentHref, {
    page: state.page,
    topic: state.topic,
    stage: state.stage,
  });
  const url = new URL(baseHref, 'http://localhost');
  if (state.pair !== 'ALL') {
    url.searchParams.set('pair', state.pair);
  } else {
    url.searchParams.delete('pair');
  }
  const cleanQ = sanitizeLibrarySearchQueryParam(state.q);
  if (cleanQ.length > 0) {
    url.searchParams.set('q', cleanQ);
  } else {
    url.searchParams.delete('q');
  }
  return `${url.pathname}${url.search}${url.hash}`;
}

const CURRICULUM_STAGE_FILTERS: ReadonlyArray<readonly [StageFilterMode, string, string]> = [
  ['ALL', 'Tất cả 5 Bậc', 'all'],
  ['STAGE_1_ARTICULATION', 'Bậc 1', 'stage_1'],
  ['STAGE_2_SYLLABLE_TONE', 'Bậc 2', 'stage_2'],
  ['STAGE_3_WORD_POSITION', 'Bậc 3', 'stage_3'],
  ['STAGE_4_PHRASE_CARRIER', 'Bậc 4', 'stage_4'],
  ['STAGE_5_DIALOGUE_STORY', 'Bậc 5', 'stage_5'],
];

const SHOWCASE_FRONT_TARGETS: readonly string[] = [
  'lươn nướng',
  'no',
  'nồi nước lèo',
  'chim chích chuyền cành tre',
  'sen sáng soi sương sớm',
  'cánh cò bay lả trên đồng',
  'rổ rau dền xanh rì',
  'mở cửa sổ nhỏ đón gió',
  'ngôi sao ngời sáng',
  'mẹ đi chợ mua nón lá mới',
  'lúa nếp nương',
  'tre xanh trước chòi',
];

export type LibraryCodaContrastGroup = '-m/-p' | '-n/-ng' | '-t/-c';

function parseSyllablePartsForLibrary(rawToken: string): {
  valid: boolean;
  initial: string;
  vowel: string;
  coda: string;
  tone: string;
} {
  const cleaned = normalizeVietnameseText(rawToken)
    .toLocaleLowerCase('vi-VN')
    .replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
  const syl = analyzeVietnameseSyllable(cleaned);
  if (!syl.valid) {
    return { valid: false, initial: '', vowel: '', coda: '', tone: 'ngang' };
  }
  const m = /^([aăâeêioôơuưy]{1,3})(ch|ng|nh|c|m|n|p|t|)$/u.exec(syl.rhyme);
  return {
    valid: true,
    initial: syl.initial,
    vowel: m?.[1] ?? syl.rhyme,
    coda: m?.[2] ?? '',
    tone: syl.tone,
  };
}

export function detectLibraryCodaContrast(
  targetText: string,
  minimalPairText?: string | null,
  explicitPair?: string | null,
): LibraryCodaContrastGroup | null {
  const normPair = (explicitPair ?? '').trim().toLowerCase();
  if (normPair === 'm/p' || normPair === '-m/-p') return '-m/-p';
  if (normPair === 'n/ng' || normPair === '-n/-ng') return '-n/-ng';
  if (normPair === 't/c' || normPair === '-t/-c') return '-t/-c';
  if (!minimalPairText || !minimalPairText.trim()) return null;
  if (
    normPair === 'l/n' ||
    normPair === 'tr/ch' ||
    normPair === 's/x' ||
    normPair === 'r/d/gi' ||
    normPair === 'hỏi/ngã'
  ) {
    return null;
  }

  const targetSyls = targetText
    .trim()
    .split(/\s+/)
    .map(parseSyllablePartsForLibrary)
    .filter(s => s.valid);
  const foilSyls = minimalPairText
    .trim()
    .split(/\s+/)
    .map(parseSyllablePartsForLibrary)
    .filter(s => s.valid);
  if (targetSyls.length === 0 || foilSyls.length === 0) return null;

  const matchCodaPair = (cA: string, cB: string): LibraryCodaContrastGroup | null => {
    if ((cA === 'm' && cB === 'p') || (cA === 'p' && cB === 'm')) return '-m/-p';
    if ((cA === 'n' && cB === 'ng') || (cA === 'ng' && cB === 'n')) return '-n/-ng';
    if ((cA === 't' && cB === 'c') || (cA === 'c' && cB === 't')) return '-t/-c';
    return null;
  };

  for (const a of targetSyls) {
    for (const b of foilSyls) {
      if (a.initial === b.initial && a.vowel === b.vowel) {
        const hit = matchCodaPair(a.coda, b.coda);
        if (hit) return hit;
      }
    }
  }

  for (const a of targetSyls) {
    for (const b of foilSyls) {
      if (a.vowel === b.vowel || (a.vowel.endsWith('a') && b.vowel.endsWith('a'))) {
        const hit = matchCodaPair(a.coda, b.coda);
        if (hit) return hit;
      }
    }
  }

  return null;
}

export function renderLibraryPhoneticTarget(
  text: string,
  targetPair?: PhonologicalPairGroup | LibraryCodaContrastGroup | string | null,
  minimalPairText?: string | null,
): React.ReactNode {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const isCodaContrast =
    targetPair === '-m/-p' || targetPair === '-n/-ng' || targetPair === '-t/-c';

  if (isCodaContrast) {
    const codaSet =
      targetPair === '-m/-p'
        ? new Set(['m', 'p'])
        : targetPair === '-n/-ng'
          ? new Set(['n', 'ng'])
          : new Set(['t', 'c']);
    const parsedWords = words.map(parseSyllablePartsForLibrary);
    const foilSyls = (minimalPairText ?? '')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map(parseSyllablePartsForLibrary)
      .filter(s => s.valid);
    const exactIndices = new Set<number>();
    parsedWords.forEach((pw, idx) => {
      if (!pw.valid || !codaSet.has(pw.coda)) return;
      if (
        foilSyls.some(
          fs =>
            fs.initial === pw.initial &&
            fs.vowel === pw.vowel &&
            fs.coda !== pw.coda &&
            codaSet.has(fs.coda),
        )
      ) {
        exactIndices.add(idx);
      }
    });

    return words.map((word, idx) => {
      const pw = parsedWords[idx]!;
      const shouldHighlightCoda =
        pw.valid && codaSet.has(pw.coda) && (exactIndices.size === 0 || exactIndices.has(idx));
      if (!shouldHighlightCoda) {
        return (
          <React.Fragment key={`${word}-${idx}`}>
            {idx > 0 ? ' ' : null}
            {word}
          </React.Fragment>
        );
      }
      const trailingMatch = word.match(/([^\p{L}]+)$/u);
      const trailingPunct = trailingMatch?.[1] ?? '';
      const coreWord = trailingPunct ? word.slice(0, -trailingPunct.length) : word;
      const codaLen = pw.coda.length;
      const stemPart = coreWord.slice(0, Math.max(0, coreWord.length - codaLen));
      const codaPart = coreWord.slice(Math.max(0, coreWord.length - codaLen));
      return (
        <React.Fragment key={`${word}-${idx}`}>
          {idx > 0 ? ' ' : null}
          <span>
            {stemPart}
            <span
              className={
                pw.coda === 'm' || pw.coda === 'n' || pw.coda === 't'
                  ? 'library-coda-front'
                  : 'library-coda-back'
              }
            >
              {codaPart}
            </span>
            {trailingPunct}
          </span>
        </React.Fragment>
      );
    });
  }

  if (targetPair === 'hỏi/ngã') {
    return words.map((word, idx) => {
      const pw = parseSyllablePartsForLibrary(word);
      if (!pw.valid || (pw.tone !== 'hỏi' && pw.tone !== 'ngã')) {
        return (
          <React.Fragment key={`${word}-${idx}`}>
            {idx > 0 ? ' ' : null}
            {word}
          </React.Fragment>
        );
      }
      return (
        <React.Fragment key={`${word}-${idx}`}>
          {idx > 0 ? ' ' : null}
          <span className={pw.tone === 'hỏi' ? 'library-tone-hoi' : 'library-tone-nga'}>
            {word}
          </span>
        </React.Fragment>
      );
    });
  }

  return words.map((word, idx) => {
    const leadMatch = word.match(/^([^\p{L}]*)(.*)$/u);
    const leadPunct = leadMatch?.[1] ?? '';
    const restWord = leadMatch?.[2] ?? word;
    const clean = normalizeVietnameseText(restWord).toLocaleLowerCase('vi-VN');
    const prefixMatch = clean.match(/^(ngh|ng|nh|tr|ch|kh|gi|qu|l|n|s|x|r|d|c|k|q)/u);
    const rawPrefix = prefixMatch?.[0] ?? '';
    const prefix = rawPrefix === 'qu' ? 'q' : rawPrefix;
    const hasIniHighlight =
      targetPair === 'l/n'
        ? prefix === 'l' || prefix === 'n'
        : targetPair === 'tr/ch'
          ? prefix === 'tr' || prefix === 'ch'
          : targetPair === 's/x'
            ? prefix === 's' || prefix === 'x'
            : targetPair === 'r/d/gi'
              ? prefix === 'r' || prefix === 'd' || prefix === 'gi'
              : targetPair === 'ng/ngh'
                ? prefix === 'ng' || prefix === 'ngh'
                : targetPair === 'c/k/q'
                  ? prefix === 'c' || prefix === 'k' || prefix === 'q'
                  : targetPair === 'other'
                    ? false
                    : prefix === 'l' ||
                      prefix === 'n' ||
                      prefix === 'tr' ||
                      prefix === 'ch' ||
                      prefix === 's' ||
                      prefix === 'x';

    if (!hasIniHighlight) {
      return (
        <React.Fragment key={`${word}-${idx}`}>
          {idx > 0 ? ' ' : null}
          {word}
        </React.Fragment>
      );
    }
    const cutLen = rawPrefix.length;
    return (
      <React.Fragment key={`${word}-${idx}`}>
        {idx > 0 ? ' ' : null}
        <span>
          {leadPunct}
          <span
            className={
              prefix === 'l' || prefix === 'r'
                ? 'library-ini-l'
                : prefix === 'n' || prefix === 'd' || prefix === 'gi'
                  ? 'library-ini-n'
                  : prefix === 'ch'
                    ? 'library-ini-ch'
                    : prefix === 'tr' ||
                        prefix === 'ng' ||
                        prefix === 'ngh' ||
                        prefix === 'c' ||
                        prefix === 'k' ||
                        prefix === 'q'
                      ? 'library-ini-trch'
                      : prefix === 'x'
                        ? 'library-ini-x'
                        : 'library-ini-sx'
            }
          >
            {restWord.slice(0, cutLen)}
          </span>
          {restWord.slice(cutLen)}
        </span>
      </React.Fragment>
    );
  });
}

export function matchesLibraryPairFilter(
  item: Pick<ExerciseSnapshot, 'targetText' | 'minimalPairText' | 'phonologicalPair'>,
  filter: LibraryPairFilterMode,
): boolean {
  if (filter === 'ALL') return true;
  const normItemPair = (item.phonologicalPair ?? '')
    .trim()
    .toLowerCase()
    .replace(/^-/, '')
    .replace(/\/-/g, '/');

  if (filter === 'n/ng' || filter === 't/c' || filter === 'm/p') {
    const expectedDash: LibraryCodaContrastGroup =
      filter === 'n/ng' ? '-n/-ng' : filter === 't/c' ? '-t/-c' : '-m/-p';
    return (
      normItemPair === filter ||
      detectLibraryCodaContrast(item.targetText, item.minimalPairText, item.phonologicalPair) ===
        expectedDash ||
      deriveCodaMinimalFoil(item.targetText)?.codaPair === filter
    );
  }

  return normItemPair === filter || matchesPhonologicalPairGroup(item.targetText, filter);
}

function buildLibraryFilterKey(params: {
  catalogScope: LibraryScopeMode;
  sortMode: ExerciseSortModeType;
  pairFilter: LibraryPairFilterMode;
  dualDialectOnly: boolean;
  studyDeckSeed: number;
  unitFilter: 'ALL' | ContentUnitType;
  modeFilter: 'ALL' | InteractionModeType;
  topicFilter: 'ALL' | ContentTopic;
  stageFilter: StageFilterMode;
  searchQuery: string;
}): string {
  return `${params.catalogScope}|${params.sortMode}|${params.pairFilter}|${params.dualDialectOnly ? 'dual' : 'all'}|${params.studyDeckSeed}|${params.unitFilter}|${params.modeFilter}|${params.topicFilter}|${params.stageFilter}|${params.searchQuery}`;
}

export function VoiceLibraryShowcase({
  initialExercises = [],
  apiUrl = DEFAULT_API_URL,
  autoFetch = false,
  initialSearch,
}: {
  initialExercises?: ExerciseSnapshot[];
  apiUrl?: string;
  autoFetch?: boolean;
  initialSearch?: string;
}) {
  const initialParsedUrl = useMemo(
    () => (initialSearch ? parseLibraryExtendedUrlParams(initialSearch) : null),
    [initialSearch],
  );
  const [exercises, setExercises] = useState<ExerciseSnapshot[]>(initialExercises);
  const [loading, setLoading] = useState<boolean>(autoFetch && initialExercises.length === 0);
  const [hasFetched, setHasFetched] = useState<boolean>(!autoFetch);
  const [urlHydrated, setUrlHydrated] = useState<boolean>(() => Boolean(initialParsedUrl));
  const [loadError, setLoadError] = useState('');
  const [retrySeq, setRetrySeq] = useState<number>(0);
  const [unitFilter, setUnitFilter] = useState<'ALL' | ContentUnitType>('ALL');
  const [modeFilter, setModeFilter] = useState<'ALL' | InteractionModeType>('ALL');
  const [topicFilter, setTopicFilter] = useState<'ALL' | ContentTopic>(
    () => initialParsedUrl?.topic ?? 'ALL',
  );
  const [stageFilter, setStageFilter] = useState<StageFilterMode>(
    () => initialParsedUrl?.stage ?? 'ALL',
  );
  const [catalogScope, setCatalogScope] = useState<LibraryScopeMode>('recorded');
  const [sortMode, setSortMode] = useState<ExerciseSortModeType>('featured');
  const [pairFilter, setPairFilter] = useState<LibraryPairFilterMode>(
    () => initialParsedUrl?.pair ?? 'ALL',
  );
  const [dualDialectOnly, setDualDialectOnly] = useState(false);
  const [studyDeckSeed, setStudyDeckSeed] = useState(0);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState(() => initialParsedUrl?.q ?? '');
  const [playbackRate, setPlaybackRate] = useState<0.8 | 1>(1);
  const [revealPictureAnswers, setRevealPictureAnswers] = useState(false);
  const [showAllTopics, setShowAllTopics] = useState(false);
  const [currentPage, setCurrentPage] = useState(() => initialParsedUrl?.page ?? 1);
  const [userExpandedDock, setUserExpandedDock] = useState(false);
  const [detailSheetOpen, setDetailSheetOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string>('');
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [playbackNotice, setPlaybackNotice] = useState('');
  const [smartFilterBusy, setSmartFilterBusy] = useState(false);
  const [smartFilterNotice, setSmartFilterNotice] = useState('');
  const [audioEl, setAudioEl] = useState<HTMLAudioElement | null>(null);
  const [userRole, setUserRole] = useState<string | undefined>(() => getAppSession().user?.role);
  const [userEmail, setUserEmail] = useState<string | undefined>(
    () => getAppSession().user?.maskedEmail,
  );
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const playingIdRef = useRef<string | null>(null);
  playingIdRef.current = playingId;
  const mountedRef = useRef(true);
  const mobileFilterToggleRef = useRef<HTMLButtonElement | null>(null);
  const prevFilterKeyRef = useRef<string | null>(null);
  const samplePlaybackRef = useRef<SamplePlaybackController | null>(null);
  const contrastSeqRef = useRef<LibraryContrastSequenceHandle | null>(null);
  const dockSpaceToggleRef = useRef<() => boolean>(() => false);
  const smartFilterGenRef = useRef(0);
  const smartFilterAbortRef = useRef<AbortController | null>(null);
  const latestFilterStateRef = useRef({
    catalogScope,
    sortMode,
    pairFilter,
    dualDialectOnly,
    studyDeckSeed,
    unitFilter,
    modeFilter,
    topicFilter,
    stageFilter,
    searchQuery,
  });
  latestFilterStateRef.current = {
    catalogScope,
    sortMode,
    pairFilter,
    dualDialectOnly,
    studyDeckSeed,
    unitFilter,
    modeFilter,
    topicFilter,
    stageFilter,
    searchQuery,
  };

  if (!samplePlaybackRef.current) {
    samplePlaybackRef.current = createSamplePlaybackController({
      speakerTailMs: 0,
      onStateChange: snap => {
        if (!mountedRef.current) return;
        setPlayingId(snap.isPlaying ? snap.playingItemKey : null);
      },
      onPlaybackError: message => {
        if (!mountedRef.current) return;
        setPlaybackNotice(message);
      },
    });
  }

  useEffect(() => {
    return subscribeMemorySession(() => {
      const snap = getAppSession();
      setUserRole(snap.user?.role);
      setUserEmail(snap.user?.maskedEmail);
    });
  }, []);

  useEffect(() => {
    if (!mobileFiltersOpen || typeof window === 'undefined') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMobileFiltersOpen(false);
        mobileFilterToggleRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileFiltersOpen]);

  const stopContrastSequence = () => {
    if (contrastSeqRef.current) {
      const active = contrastSeqRef.current;
      contrastSeqRef.current = null;
      active.stop();
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onGlobalKeyDown = (ev: KeyboardEvent) => {
      const target =
        (ev.target as EventTarget | null) ??
        (typeof document !== 'undefined' ? document.activeElement : null);
      const action = resolveLibraryKeyboardAction({
        key: ev.key,
        code: ev.code,
        ctrlKey: ev.ctrlKey,
        altKey: ev.altKey,
        metaKey: ev.metaKey,
        repeat: ev.repeat,
        defaultPrevented: ev.defaultPrevented,
        target,
      });
      if (!action) return;
      if (action === 'STOP_AUDIO') {
        if (playingIdRef.current !== null || contrastSeqRef.current !== null) {
          stopContrastSequence();
          samplePlaybackRef.current?.invalidate();
          setPlayingId(null);
        }
      } else if (action === 'FOCUS_SEARCH') {
        ev.preventDefault();
        searchInputRef.current?.focus();
      } else if (action === 'TOGGLE_DOCK_PLAY') {
        if (dockSpaceToggleRef.current()) {
          ev.preventDefault();
        }
      }
    };
    window.addEventListener('keydown', onGlobalKeyDown);
    return () => window.removeEventListener('keydown', onGlobalKeyDown);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const applyFromLocation = () => {
      const parsed = parseLibraryExtendedUrlParams(window.location.search);
      prevFilterKeyRef.current = buildLibraryFilterKey({
        ...latestFilterStateRef.current,
        topicFilter: parsed.topic,
        stageFilter: parsed.stage,
        pairFilter: parsed.pair,
        searchQuery: parsed.q,
      });
      setTopicFilter(parsed.topic);
      setStageFilter(parsed.stage);
      setPairFilter(parsed.pair);
      setSearchQuery(parsed.q);
      setCurrentPage(parsed.page);
      setUrlHydrated(true);
    };
    applyFromLocation();
    window.addEventListener('popstate', applyFromLocation);
    return () => window.removeEventListener('popstate', applyFromLocation);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!autoFetch) {
      setHasFetched(true);
      return;
    }
    let cancelled = false;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    const resolvedApiBase = resolveLibraryApiBase(apiUrl);
    setHasFetched(false);
    setLoading(true);
    setLoadError('');
    fetch(`${resolvedApiBase}/exercises`, { signal: controller.signal })
      .then(async res => {
        if (!res.ok) throw new Error('NETWORK_ERROR');
        return Exercise.array().parse(await res.json());
      })
      .then(items => {
        if (cancelled) return;
        const list = Array.isArray(items) ? items : [];
        setExercises(list);
        setSelectedId(prev => (prev && list.some(x => x.id === prev) ? prev : ''));
      })
      .catch(() => {
        if (!cancelled) {
          setLoadError(
            'Chưa kết nối được kho bài tập. Vui lòng thử tải lại sau ít giây để nghe trọn bộ giọng mẫu.',
          );
        }
      })
      .finally(() => {
        clearTimeout(timeoutId);
        if (!cancelled) {
          setLoading(false);
          setHasFetched(true);
        }
      });
    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
      controller.abort();
    };
  }, [apiUrl, autoFetch, retrySeq]);

  useEffect(() => {
    mountedRef.current = true;
    const pausePlayback = () => {
      stopContrastSequence();
      samplePlaybackRef.current?.invalidate();
      setPlayingId(null);
    };
    const onVisibility = () => {
      if (document.hidden) pausePlayback();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', pausePlayback);
    return () => {
      mountedRef.current = false;
      smartFilterGenRef.current += 1;
      smartFilterAbortRef.current?.abort();
      smartFilterAbortRef.current = null;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', pausePlayback);
      stopContrastSequence();
      samplePlaybackRef.current?.invalidate({ releaseElement: true, silent: true });
      audioRef.current = null;
    };
  }, []);

  const recordedByTarget = useMemo(() => {
    const map = new Map<string, ExerciseSnapshot>();
    for (const ex of exercises) {
      const key = normalizeVietnameseText(ex.targetText).toLocaleLowerCase('vi-VN');
      if (!map.has(key) || (ex.modelAudio && !map.get(key)?.modelAudio)) {
        map.set(key, ex);
      }
    }
    return map;
  }, [exercises]);

  const activeCatalogPool = useMemo<LibraryExerciseCardItem[]>(() => {
    if (catalogScope === 'recorded') {
      return exercises;
    }
    return getCurriculum10kCatalog().map(entry => {
      const norm = normalizeVietnameseText(entry.targetText).toLocaleLowerCase('vi-VN');
      const matched = recordedByTarget.get(norm);
      return {
        id: entry.id,
        title: entry.title,
        targetText: entry.targetText,
        acceptedAnswers: matched?.acceptedAnswers ?? entry.acceptedAnswers,
        contentUnit: entry.contentUnit,
        interactionMode: entry.interactionMode,
        version: entry.version,
        maxAttempts: entry.maxAttempts,
        modelAudio: matched?.modelAudio ?? entry.modelAudio,
        minimalPairText: matched?.minimalPairText,
        minimalPairAudio: matched?.minimalPairAudio ?? null,
        southernModelAudio: matched?.southernModelAudio ?? null,
        promptImage: matched?.promptImage ?? entry.promptImage,
        topicHint: entry.topic,
        syllableCount: entry.syllableCount,
        practiceExerciseId: matched?.id ?? null,
        isCurriculum10k: true,
      };
    });
  }, [catalogScope, exercises, recordedByTarget]);

  const topicCounts = useMemo(() => {
    const counts = new Map<ContentTopic, number>();
    for (const t of CONTENT_TOPICS_30) counts.set(t, 0);
    for (const ex of activeCatalogPool) {
      const key = ex.topicHint ?? inferExerciseTopicKey(ex);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [activeCatalogPool]);

  const dualDialectCount = useMemo(
    () =>
      activeCatalogPool.reduce(
        (count, item) => count + (resolveExerciseSouthAudio(item) ? 1 : 0),
        0,
      ),
    [activeCatalogPool],
  );

  const sortedFilteredExercises = useMemo(() => {
    const matched = activeCatalogPool.filter(item => {
      if (dualDialectOnly && !resolveExerciseSouthAudio(item)) return false;
      if (unitFilter !== 'ALL' && item.contentUnit !== unitFilter) return false;
      if (modeFilter !== 'ALL' && item.interactionMode !== modeFilter) return false;
      const itemTopic = item.topicHint ?? inferExerciseTopicKey(item);
      if (topicFilter !== 'ALL' && itemTopic !== topicFilter) return false;
      if (stageFilter !== 'ALL') {
        const itemStage = inferCurriculumStage({
          contentUnit: item.contentUnit,
          targetText: item.targetText,
          minimalPairText: item.minimalPairText,
          dialoguePrompt: item.dialoguePrompt,
          curriculumStage: item.curriculumStage,
        });
        if (itemStage !== stageFilter) return false;
      }
      if (pairFilter !== 'ALL' && !matchesLibraryPairFilter(item, pairFilter)) {
        return false;
      }
      if (
        searchQuery.trim() &&
        !matchesVietnameseVoiceSearch(item, searchQuery, {
          allowPictureNamingTarget: revealPictureAnswers,
        })
      ) {
        return false;
      }
      return true;
    });
    const baseSorted = sortExercisesPedagogically(
      matched.map(item => ({
        ...item,
        topic: item.topicHint ?? inferExerciseTopicKey(item),
      })),
      sortMode,
      { maskPictureNamingAlphabetical: !revealPictureAnswers },
    );

    if (
      catalogScope === 'recorded' &&
      sortMode === 'pedagogical' &&
      unitFilter === 'ALL' &&
      modeFilter === 'ALL' &&
      topicFilter === 'ALL' &&
      stageFilter === 'ALL' &&
      pairFilter === 'ALL' &&
      !dualDialectOnly &&
      !searchQuery.trim() &&
      baseSorted.length >= 30
    ) {
      const byNorm = new Map<string, (typeof baseSorted)[number]>();
      for (const it of baseSorted) {
        const k = normalizeVietnameseText(it.targetText).toLocaleLowerCase('vi-VN');
        if (!byNorm.has(k)) byNorm.set(k, it);
      }
      const pinnedFront: typeof baseSorted = [];
      const pinnedIds = new Set<string>();
      for (const sigTarget of SHOWCASE_FRONT_TARGETS) {
        const hit = byNorm.get(sigTarget);
        if (hit && !pinnedIds.has(hit.id)) {
          pinnedFront.push(hit);
          pinnedIds.add(hit.id);
        }
      }
      if (pinnedFront.length > 0) {
        return [...pinnedFront, ...baseSorted.filter(it => !pinnedIds.has(it.id))];
      }
    }
    return baseSorted;
  }, [
    activeCatalogPool,
    catalogScope,
    dualDialectOnly,
    modeFilter,
    pairFilter,
    revealPictureAnswers,
    searchQuery,
    sortMode,
    stageFilter,
    topicFilter,
    unitFilter,
  ]);

  const filteredExercises = useMemo(() => {
    if (studyDeckSeed === 0) return sortedFilteredExercises;
    return buildBalancedStudyDeck(sortedFilteredExercises, 8, studyDeckSeed);
  }, [sortedFilteredExercises, studyDeckSeed]);

  const filterKey = buildLibraryFilterKey(latestFilterStateRef.current);

  useEffect(() => {
    if (!urlHydrated) return;
    if (prevFilterKeyRef.current === null) {
      prevFilterKeyRef.current = filterKey;
      return;
    }
    if (prevFilterKeyRef.current !== filterKey) {
      prevFilterKeyRef.current = filterKey;
      setCurrentPage(1);
    }
  }, [filterKey, urlHydrated]);

  const isDataReady = urlHydrated && !loading && (!autoFetch || hasFetched);
  const { totalPages, safePage } = clampLibraryPage(
    currentPage,
    filteredExercises.length,
    PAGE_SIZE,
    isDataReady,
  );

  useEffect(() => {
    if (isDataReady && currentPage !== safePage) {
      setCurrentPage(safePage);
    }
  }, [currentPage, isDataReady, safePage]);

  useEffect(() => {
    if (typeof window === 'undefined' || !isDataReady) return;
    try {
      const nextHref = buildLibraryShareableUrlHref(window.location.href, {
        page: safePage,
        topic: topicFilter,
        stage: stageFilter,
        pair: pairFilter,
        q: searchQuery,
      });
      const currentRelative = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (nextHref !== currentRelative) {
        window.history.replaceState(null, '', nextHref);
      }
    } catch {
      // Ignore replaceState failures in non-browser test runners.
    }
  }, [isDataReady, pairFilter, safePage, searchQuery, stageFilter, topicFilter]);

  const visibleExercises = useMemo(() => {
    const startIdx = (safePage - 1) * PAGE_SIZE;
    return filteredExercises.slice(startIdx, startIdx + PAGE_SIZE);
  }, [filteredExercises, safePage]);

  useEffect(() => {
    if (!isDataReady || visibleExercises.length === 0) return;
    preloadAudioUrls(
      collectLibraryTopVisiblePreloadUrls({
        apiUrl,
        visibleExercises,
        revealPictureAnswers,
        maxCards: LIBRARY_TOP_VISIBLE_PRELOAD_CARDS,
      }),
    );
  }, [apiUrl, isDataReady, revealPictureAnswers, visibleExercises]);

  const pageNumbers = useMemo(() => {
    const pages: number[] = [];
    const maxButtons = 5;
    let start = Math.max(1, safePage - 2);
    const end = Math.min(totalPages, start + maxButtons - 1);
    start = Math.max(1, end - maxButtons + 1);
    for (let p = start; p <= end; p += 1) {
      pages.push(p);
    }
    return pages;
  }, [safePage, totalPages]);

  useEffect(() => {
    if (!isDataReady) return;
    if (filteredExercises.length === 0) {
      if (playingId) {
        stopContrastSequence();
        samplePlaybackRef.current?.invalidate({ silent: true });
        setPlayingId(null);
      }
      if (selectedId) {
        setSelectedId('');
      }
      setDetailSheetOpen(false);
      return;
    }
    if (playingId) {
      const basePlayingId = playingId.endsWith(':foil')
        ? playingId.slice(0, -5)
        : playingId.endsWith(':pair')
          ? playingId.slice(0, -5)
          : playingId.endsWith(':south')
            ? playingId.slice(0, -6)
            : playingId;
      if (!filteredExercises.some(item => item.id === basePlayingId)) {
        stopContrastSequence();
        samplePlaybackRef.current?.invalidate({ silent: true });
        setPlayingId(null);
      }
    }
    if (selectedId && !filteredExercises.some(item => item.id === selectedId)) {
      setSelectedId('');
      setDetailSheetOpen(false);
    }
  }, [filteredExercises, isDataReady, playingId, selectedId]);

  const activeItem = useMemo(() => {
    if (!selectedId) return null;
    return filteredExercises.find(item => item.id === selectedId) ?? null;
  }, [filteredExercises, selectedId]);

  function startCardAudioPlayback(item: ExerciseSnapshot, rawAudioPath: string, itemKey: string) {
    stopContrastSequence();
    setSelectedId(item.id);
    if (!rawAudioPath) return;
    resumeSharedMediaAudioContext();

    const currentSnap = samplePlaybackRef.current?.snapshot();
    if (
      (playingId === itemKey || currentSnap?.playingItemKey === itemKey) &&
      currentSnap?.isPlaying
    ) {
      samplePlaybackRef.current?.invalidate();
      setPlayingId(null);
      return;
    }

    setUserExpandedDock(true);
    setPlaybackNotice('');
    let player = audioRef.current;
    if (!player) {
      player = new Audio();
      audioRef.current = player;
      setAudioEl(player);
    }

    const mediaHref = resolveMediaHref(apiUrl, rawAudioPath);
    samplePlaybackRef.current?.startPlayback({
      itemKey,
      audio: player,
      src: mediaHref,
      playbackRate,
      configureAudio: targetAudio => {
        const htmlPlayer = targetAudio as HTMLAudioElement;
        if (/^https?:\/\//i.test(mediaHref) && typeof window !== 'undefined') {
          try {
            const parsed = new URL(mediaHref, window.location.origin);
            if (parsed.origin !== window.location.origin) {
              htmlPlayer.crossOrigin = 'anonymous';
            } else {
              htmlPlayer.removeAttribute('crossorigin');
            }
          } catch {
            htmlPlayer.removeAttribute('crossorigin');
          }
        } else {
          htmlPlayer.removeAttribute('crossorigin');
        }
      },
    });
  }

  function handlePlaySample(item: ExerciseSnapshot) {
    if (!item.modelAudio) return;
    startCardAudioPlayback(item, item.modelAudio, item.id);
  }

  function handlePlayFoilSample(item: ExerciseSnapshot, foilAudioPath: string) {
    startCardAudioPlayback(item, foilAudioPath, `${item.id}:foil`);
  }

  function handlePlaySouthSample(item: ExerciseSnapshot, southAudioPath: string) {
    startCardAudioPlayback(item, southAudioPath, `${item.id}:south`);
  }

  function handlePlayContrastPair(item: LibraryExerciseCardItem) {
    const foilAudioPath = resolveExerciseFoilAudio(item);
    if (!item.modelAudio || !foilAudioPath) return;
    const pairKey = `${item.id}:pair`;
    setSelectedId(item.id);
    resumeSharedMediaAudioContext();

    if (playingId === pairKey) {
      stopContrastSequence();
      samplePlaybackRef.current?.invalidate({ silent: true });
      setPlayingId(null);
      return;
    }

    stopContrastSequence();
    samplePlaybackRef.current?.invalidate({ silent: true });
    setUserExpandedDock(true);
    setPlaybackNotice('');
    contrastSeqRef.current = playLibraryContrastPairSequence({
      modelAudioHref: resolveMediaHref(apiUrl, item.modelAudio),
      foilAudioHref: resolveMediaHref(apiUrl, foilAudioPath),
      playbackRate,
      gapMs: LIBRARY_CONTRAST_PAIR_GAP_MS,
      onStateChange: active => {
        if (!mountedRef.current) return;
        setPlayingId(prev => (active ? pairKey : prev === pairKey ? null : prev));
      },
    });
  }

  const isDockVisible = Boolean(
    activeItem &&
      (playingId !== null || detailSheetOpen || userExpandedDock || Boolean(selectedId)),
  );
  dockSpaceToggleRef.current = () => {
    if (playingIdRef.current !== null || contrastSeqRef.current !== null) {
      stopContrastSequence();
      samplePlaybackRef.current?.invalidate();
      setPlayingId(null);
      return true;
    }
    if (
      isDockVisible &&
      activeItem?.modelAudio &&
      (activeItem.interactionMode !== 'PICTURE_NAMING' || revealPictureAnswers)
    ) {
      handlePlaySample(activeItem);
      return true;
    }
    return false;
  };

  function handleRateChange(nextRate: 0.8 | 1) {
    setPlaybackRate(nextRate);
    if (audioRef.current) {
      audioRef.current.playbackRate = nextRate;
    }
  }

  function stepActiveLibraryItem(delta: -1 | 1) {
    if (!activeItem) return;
    const target = stepDeckExercise(filteredExercises, activeItem.id, delta, false);
    if (!target) return;
    const nextIdx = filteredExercises.findIndex(item => item.id === target.id);
    stopContrastSequence();
    samplePlaybackRef.current?.invalidate({ silent: true });
    setPlayingId(null);
    runWithViewTransition(() => {
      setSelectedId(target.id);
      if (nextIdx >= 0) {
        setCurrentPage(Math.floor(nextIdx / PAGE_SIZE) + 1);
      }
    });
  }

  function handleShuffleStudyDeck() {
    stopContrastSequence();
    samplePlaybackRef.current?.invalidate({ silent: true });
    setPlayingId(null);
    runWithViewTransition(() => {
      setStudyDeckSeed(prev => (prev === 0 ? 509 : prev + 29));
      setCurrentPage(1);
    });
  }

  async function handleSmartFilterAnalyze() {
    const q = searchQuery.trim();
    if (!q || smartFilterBusy) return;
    const reqGen = ++smartFilterGenRef.current;
    smartFilterAbortRef.current?.abort();
    const abortCtl = new AbortController();
    smartFilterAbortRef.current = abortCtl;

    const localGuess = inferSmartLibraryFiltersLocal(q);
    let nextTopic = localGuess.topic;
    let nextUnit = localGuess.contentUnit;
    let nextPair = localGuess.pairGroup;
    let nextStage = localGuess.stage ?? null;
    let explanation = localGuess.explanation;
    let sourceTag = 'Gợi ý nhanh';
    let aiAttributed = false;

    const snap = getAppSession();
    const canCallAiFilter = Boolean(
      snap.token &&
        snap.user?.role &&
        ['PARENT', 'CO_GUARDIAN', 'SPECIALIST', 'SUPERVISOR', 'CONTENT_EDITOR', 'ADMIN'].includes(
          snap.user.role,
        ),
    );
    if (canCallAiFilter && snap.token) {
      setSmartFilterBusy(true);
      try {
        const res = await fetch(`${resolveLibraryApiBase(apiUrl)}/ai/filter-suggest`, {
          method: 'POST',
          cache: 'no-store',
          signal: abortCtl.signal,
          headers: {
            Authorization: `Bearer ${snap.token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ query: q }),
        });
        if (!mountedRef.current || smartFilterGenRef.current !== reqGen) return;
        if (res.ok) {
          const data = (await res.json()) as {
            topic?: string | null;
            contentUnit?: string | null;
            initial?: string | null;
            tone?: string | null;
            explanation?: string;
            aiBadge?: string;
            disclaimer?: string;
            provenance?: { modelId?: string };
          };
          const resolvedTopic = resolveCanonicalTopicFromAi(data.topic);
          if (resolvedTopic) {
            nextTopic = resolvedTopic;
          }
          if (
            data.contentUnit === 'WORD' ||
            data.contentUnit === 'PHRASE' ||
            data.contentUnit === 'SENTENCE'
          ) {
            nextUnit = data.contentUnit;
          }
          if (!nextPair && data.initial) {
            const init = data.initial.toLowerCase();
            if (init === 'l' || init === 'n') nextPair = 'l/n';
            else if (init === 'tr' || init === 'ch') nextPair = 'tr/ch';
            else if (init === 's' || init === 'x') nextPair = 's/x';
            else if (init === 'r' || init === 'd' || init === 'gi') nextPair = 'r/d/gi';
            else if (init === 'ng' || init === 'ngh') nextPair = 'ng/ngh';
            else if (init === 'c' || init === 'k' || init === 'q' || init === 'qu') nextPair = 'c/k/q';
          }
          if (!nextPair && (data.tone === 'hỏi' || data.tone === 'ngã')) {
            nextPair = 'hỏi/ngã';
          }
          if (typeof data.explanation === 'string' && data.explanation.trim()) {
            explanation = data.explanation.trim();
          }
          aiAttributed = true;
          sourceTag = `${data.aiBadge ?? 'Do AI tạo'} (${data.disclaimer ?? 'Có thể chưa chính xác'})`;
        }
      } catch {
        // Fallback cleanly to pure-TS linguistic matcher when API is unreachable or aborted.
      } finally {
        if (smartFilterAbortRef.current === abortCtl) {
          smartFilterAbortRef.current = null;
        }
        if (mountedRef.current && smartFilterGenRef.current === reqGen) {
          setSmartFilterBusy(false);
        }
      }
    }

    if (!mountedRef.current || smartFilterGenRef.current !== reqGen) return;
    runWithViewTransition(() => {
      if (nextTopic) {
        setTopicFilter(nextTopic);
        setShowAllTopics(true);
      }
      if (nextUnit) {
        setUnitFilter(nextUnit);
      }
      if (nextPair) {
        setPairFilter(nextPair);
      }
      if (nextStage) {
        setStageFilter(nextStage);
      }
      if (nextTopic || nextUnit || nextPair || nextStage) {
        setSearchQuery('');
      }
      setCurrentPage(1);
    });
    setSmartFilterNotice(`${sourceTag}: ${explanation}`);
  }

  const prevDeckItem = activeItem
    ? stepDeckExercise(filteredExercises, activeItem.id, -1, false)
    : null;
  const nextDeckItem = activeItem
    ? stepDeckExercise(filteredExercises, activeItem.id, 1, false)
    : null;

  const activeFilterCount =
    (unitFilter !== 'ALL' ? 1 : 0) +
    (modeFilter !== 'ALL' ? 1 : 0) +
    (topicFilter !== 'ALL' ? 1 : 0) +
    (stageFilter !== 'ALL' ? 1 : 0) +
    (pairFilter !== 'ALL' ? 1 : 0) +
    (dualDialectOnly ? 1 : 0) +
    (searchQuery.trim() ? 1 : 0) +
    (studyDeckSeed > 0 ? 1 : 0);

  const visibleTopics = useMemo(() => {
    if (showAllTopics) return CONTENT_TOPICS_30;
    if (catalogScope !== 'recorded') return CONTENT_TOPICS_30.slice(0, 6);
    const nonZero = CONTENT_TOPICS_30.filter(key => (topicCounts.get(key) ?? 0) > 0);
    const zero = CONTENT_TOPICS_30.filter(key => (topicCounts.get(key) ?? 0) === 0);
    return [...nonZero, ...zero].slice(0, 6);
  }, [catalogScope, showAllTopics, topicCounts]);

  const activePhonetics = useMemo(() => {
    if (!activeItem) return null;
    if (activeItem.interactionMode === 'PICTURE_NAMING' && !revealPictureAnswers) return null;
    return describeVietnamesePhonetics(activeItem.targetText);
  }, [activeItem, revealPictureAnswers]);

  const activeCompanionHint = useMemo(() => {
    if (!activeItem) return null;
    if (activeItem.interactionMode === 'PICTURE_NAMING' && !revealPictureAnswers) return null;
    return buildVietnamesePhonologicalCompanionHint({
      targetText: activeItem.targetText,
      acceptedAnswers: activeItem.acceptedAnswers,
      audience: 'ADULT_COMPANION_ONLY',
    });
  }, [activeItem, revealPictureAnswers]);

  const activeMouthCoach = useMemo(() => {
    if (!activeItem) return null;
    if (activeItem.interactionMode === 'PICTURE_NAMING' && !revealPictureAnswers) return null;
    const stageKey = inferCurriculumStage({
      contentUnit: activeItem.contentUnit,
      targetText: activeItem.targetText,
      minimalPairText: activeItem.minimalPairText,
      dialoguePrompt: activeItem.dialoguePrompt,
      curriculumStage: activeItem.curriculumStage,
    });
    const codaContrast = detectLibraryCodaContrast(
      activeItem.targetText,
      activeItem.minimalPairText,
      activeItem.phonologicalPair,
    );
    const pairKey = activeItem.phonologicalPair || detectPhonologicalPairGroup(activeItem.targetText);
    const baseCue =
      DEFAULT_ARTICULATORY_CUES_BY_PAIR[pairKey] ?? DEFAULT_ARTICULATORY_CUES_BY_PAIR.other!;
    const customCue = activeItem.articulatoryCue ?? null;
    return {
      stageMeta: CURRICULUM_STAGE_META[stageKey],
      pairKey: codaContrast ? codaContrast.toUpperCase() : pairKey,
      title: baseCue.title,
      mouthAsset4d:
        (typeof customCue?.mouthAsset4d === 'string' && customCue.mouthAsset4d.trim()) ||
        baseCue.mouthAsset4d,
      tonguePlacement:
        (typeof customCue?.tonguePlacement === 'string' && customCue.tonguePlacement.trim()) ||
        baseCue.tonguePlacement,
      lipShape:
        (typeof customCue?.lipShape === 'string' && customCue.lipShape.trim()) ||
        baseCue.lipShape,
      airflowGuide:
        (typeof customCue?.airflowGuide === 'string' && customCue.airflowGuide.trim()) ||
        baseCue.airflowGuide,
      parentCoachTip: baseCue.parentCoachTip,
    };
  }, [activeItem, revealPictureAnswers]);

  const firstVisibleContrastItemId = useMemo(() => {
    for (const item of visibleExercises) {
      const hideAnswer = item.interactionMode === 'PICTURE_NAMING' && !revealPictureAnswers;
      if (!hideAnswer && item.modelAudio && resolveExerciseFoilAudio(item)) {
        return item.id;
      }
    }
    return null;
  }, [revealPictureAnswers, visibleExercises]);

  return (
    <main id="speakup-main-content" tabIndex={-1} className="library-page-root" data-testid="library.root">
      <AppHeader surface="library" userRole={userRole} userEmail={userEmail} />

      <section className="panel library-hero-card" data-testid="library.hero">
        <div className="library-hero-split">
          <div className="library-hero-copy">
            <div className="about-hero-sticker-row">
              <Sticker seedKey="library-hero-pop" tone="mint" icon="volume-wave">
                Giọng mẫu chuẩn từng âm
              </Sticker>
            </div>
            <h1>
              Kho Giọng Mẫu Tiếng Việt <HandHighlight tone="mint">30 Chủ Đề</HandHighlight>
            </h1>
            <p className="muted">
              Nghe giọng mẫu phát âm rõ từng âm, giọng Bắc – Nam theo 5 Bậc và 30 chủ đề gần gũi với bé.
            </p>
            <div className="voice-lab-cta-inline">
              <Link
                href="/hoc"
                className="button-link"
                data-testid="library.open-hoc"
              >
                <PopIcon name="map" size={16} />
                <span>Vào lộ trình hằng ngày</span>
              </Link>
              <Link
                href="/non-la-jump"
                className="secondary button-link"
                data-testid="library.open-nonla-jump"
              >
                <PopIcon name="rocket" size={16} />
                <span>Trò chơi Nón Lá · Nói &amp; Nhảy</span>
              </Link>
            </div>
          </div>

          <div className="library-hero-studio">
            <div className="library-scope-tabs" role="group" aria-label="Phạm vi kho dữ liệu" data-testid="library.scope-tabs">
              <button
                type="button"
                className={catalogScope === 'recorded' ? 'chip-btn library-scope-btn active' : 'chip-btn library-scope-btn'}
                aria-pressed={catalogScope === 'recorded'}
                onClick={() =>
                  runWithViewTransition(() => {
                    setCatalogScope('recorded');
                    setStudyDeckSeed(0);
                    setCurrentPage(1);
                  })
                }
                data-testid="library.scope.recorded"
              >
                <PopIcon name="volume-wave" size={14} />
                <span>Giọng mẫu thu âm ({exercises.length})</span>
              </button>
              <button
                type="button"
                className={catalogScope === 'curriculum10k' ? 'chip-btn library-scope-btn active' : 'chip-btn library-scope-btn'}
                aria-pressed={catalogScope === 'curriculum10k'}
                onClick={() =>
                  runWithViewTransition(() => {
                    setCatalogScope('curriculum10k');
                    setStudyDeckSeed(0);
                    setCurrentPage(1);
                  })
                }
                data-testid="library.scope.curriculum10k"
              >
                <PopIcon name="book" size={14} />
                <span>Kho chuẩn 10.000 từ</span>
              </button>
            </div>
            <div className="library-hero-controls-row">
              <div className="library-speed-box" role="group" aria-label="Bộ lọc 5 bậc khoa học">
                <span className="library-filter-caption">Lộ trình 5 Bậc</span>
                <div className="library-pill-row" data-testid="library.stage-filters">
                  {CURRICULUM_STAGE_FILTERS.map(([stKey, stLabel, stSlug]) => (
                    <button
                      key={stKey}
                      type="button"
                      className={
                        stageFilter === stKey
                          ? 'chip-btn filter-pill active'
                          : 'chip-btn filter-pill'
                      }
                      aria-pressed={stageFilter === stKey}
                      onClick={() =>
                        runWithViewTransition(() => {
                          setStageFilter(stKey);
                          setCurrentPage(1);
                        })
                      }
                      data-testid={`library.stage.${stSlug}`}
                    >
                      <span>{stLabel}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {playbackNotice && (
        <div
          role="status"
          className="session-complete-banner"
          data-testid="library.playback-notice"
        >
          <span className="session-complete-icon" aria-hidden="true">
            <PopIcon name="volume-wave" size={18} />
          </span>
          <span>{playbackNotice}</span>
        </div>
      )}

      {loadError && (
        <div role="alert" className="error">
          <span>{loadError}</span>{' '}
          <button
            type="button"
            className="secondary btn-sm"
            onClick={() => setRetrySeq(prev => prev + 1)}
            data-testid="library.retry-load"
          >
            Thử tải lại
          </button>
        </div>
      )}

      <div className="library-workspace-layout">
        <aside
          id="library-filter-sidebar"
          className="panel library-filter-sidebar library-filter-panel"
          data-mobile-open={mobileFiltersOpen ? 'true' : 'false'}
          aria-label="Bộ lọc kho giọng mẫu"
          data-testid="library.filters"
        >
          <form
            className="library-search-form"
            onSubmit={event => {
              event.preventDefault();
            }}
          >
            <label className="library-search-label">
              <span className="field-label-head">
                <span>Tìm từ vựng</span>
                <small className="field-hint">
                  {filteredExercises.length}/{activeCatalogPool.length} mục
                </small>
              </span>
              <input
                ref={searchInputRef}
                name="voiceSearch"
                type="search"
                value={searchQuery}
                onChange={event => setSearchQuery(event.target.value)}
                placeholder="Ví dụ: mặt trời, con mèo…"
                data-testid="library.search-input"
              />
            </label>
            <button
              type="button"
              className="secondary library-smart-filter-btn"
              disabled={smartFilterBusy || !searchQuery.trim()}
              aria-busy={smartFilterBusy}
              onClick={() => void handleSmartFilterAnalyze()}
              data-testid="library.smart-filter.btn"
            >
              <PopIcon name="sparkles" size={14} />
              <span>{smartFilterBusy ? 'Đang phân tích…' : 'Phân tích bộ lọc thông minh'}</span>
            </button>
            <details className="library-speed-box" data-testid="library.smart-examples">
              <summary className="library-filter-caption">
                <PopIcon name="sparkles" size={13} />
                <span>Ví dụ gõ nhanh (-n/-ng · -t/-c · -m/-p)</span>
              </summary>
              <div className="library-pill-row" role="group" aria-label="Ví dụ gõ nhanh cặp âm cuối">
                {(
                  [
                    ['n/ng', '-n / -ng', 'n_ng'],
                    ['t/c', '-t / -c', 't_c'],
                    ['m/p', '-m / -p', 'm_p'],
                  ] as const
                ).map(([codaKey, codaLabel, slug]) => (
                  <button
                    key={`smart-coda-${codaKey}`}
                    type="button"
                    className={
                      pairFilter === codaKey ? 'chip-btn filter-pill active' : 'chip-btn filter-pill'
                    }
                    aria-pressed={pairFilter === codaKey}
                    onClick={() => {
                      runWithViewTransition(() => {
                        setPairFilter(prev => (prev === codaKey ? 'ALL' : codaKey));
                        setCurrentPage(1);
                      });
                      setSmartFilterNotice(`Ví dụ gõ nhanh: Đã áp dụng cặp âm cuối ${codaLabel}.`);
                    }}
                    data-testid={`library.smart-coda.${slug}`}
                  >
                    <span>{codaLabel}</span>
                  </button>
                ))}
              </div>
            </details>
            {smartFilterNotice && (
              <div
                className="library-smart-filter-note"
                role="status"
                data-testid="library.smart-filter.notice"
              >
                <span>{smartFilterNotice}</span>
                <button
                  type="button"
                  className="text-button"
                  onClick={() => setSmartFilterNotice('')}
                  data-testid="library.smart-filter.dismiss"
                >
                  Đóng
                </button>
              </div>
            )}
          </form>

          <div className="library-filter-groups">
            <div>
              <span className="library-filter-caption">Phương thức tương tác</span>
              <div className="library-pill-row" role="group" aria-label="Lọc theo phương thức">
                <button
                  type="button"
                  className={
                    modeFilter === 'ALL'
                      ? 'chip-btn filter-pill active'
                      : 'chip-btn filter-pill'
                  }
                  aria-pressed={modeFilter === 'ALL'}
                  onClick={() => setModeFilter('ALL')}
                  data-testid="library.mode.all"
                >
                  Tất cả
                </button>
                <button
                  type="button"
                  className={
                    modeFilter === 'LISTEN_REPEAT'
                      ? 'chip-btn filter-pill active'
                      : 'chip-btn filter-pill'
                  }
                  aria-pressed={modeFilter === 'LISTEN_REPEAT'}
                  onClick={() => setModeFilter('LISTEN_REPEAT')}
                  data-testid="library.mode.listen"
                >
                  <span>Nghe &amp; nhắc</span>
                </button>
                <button
                  type="button"
                  className={
                    modeFilter === 'PICTURE_NAMING'
                      ? 'chip-btn filter-pill active'
                      : 'chip-btn filter-pill'
                  }
                  aria-pressed={modeFilter === 'PICTURE_NAMING'}
                  onClick={() => setModeFilter('PICTURE_NAMING')}
                  data-testid="library.mode.picture"
                >
                  <span>Gọi tên tranh</span>
                </button>
                <button
                  type="button"
                  className={
                    modeFilter === 'CHOICE_SPEAK'
                      ? 'chip-btn filter-pill active'
                      : 'chip-btn filter-pill'
                  }
                  aria-pressed={modeFilter === 'CHOICE_SPEAK'}
                  onClick={() => setModeFilter('CHOICE_SPEAK')}
                  data-testid="library.mode.choice"
                >
                  <span>Chọn từ nói</span>
                </button>
              </div>
            </div>
            <div>
              <span className="library-filter-caption">Cặp âm dễ nhầm</span>
              <div className="library-pill-row" role="group" aria-label="Lọc cặp âm tiếng Việt">
                {PAIR_FILTERS.map(({ key: pairKey, label: pairLabel }) => (
                  <button
                    key={pairKey}
                    type="button"
                    className={
                      pairFilter === pairKey
                        ? 'chip-btn filter-pill active'
                        : 'chip-btn filter-pill'
                    }
                    aria-pressed={pairFilter === pairKey}
                    onClick={() => setPairFilter(pairKey)}
                    data-testid={`library.pair.${pairKey === 'ALL' ? 'all' : pairKey.replace(/[^a-z0-9]/gi, '_')}`}
                  >
                    {pairLabel}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="library-dual-filter-row">
            <button
              type="button"
              className={
                dualDialectOnly
                  ? 'chip-btn filter-pill library-dual-dialect-chip active'
                  : 'chip-btn filter-pill library-dual-dialect-chip'
              }
              aria-pressed={dualDialectOnly}
              onClick={() =>
                runWithViewTransition(() => {
                  setDualDialectOnly(prev => !prev);
                  setCurrentPage(1);
                })
              }
              data-testid="library.filter.dual-dialect"
            >
              <PopIcon name="volume-wave" size={14} />
              <span>{`Song giọng Bắc–Nam (${dualDialectCount})`}</span>
            </button>

            <label className="plan-choice">
              <input
                type="checkbox"
                checked={revealPictureAnswers}
                onChange={event => setRevealPictureAnswers(event.target.checked)}
                data-testid="library.toggle-picture-answers"
              />
              <span>Hiện đáp án bài Gọi tên tranh</span>
            </label>
          </div>

          <div className="library-topics-block">
            <div className="library-topics-head">
              <span className="library-filter-caption">Chủ đề (30)</span>
              <button
                type="button"
                className="text-button"
                aria-expanded={showAllTopics}
                onClick={() => setShowAllTopics(prev => !prev)}
                data-testid="library.toggle-all-topics"
              >
                {showAllTopics ? 'Thu gọn' : 'Xem thêm (30)'}
              </button>
            </div>
            <div className="library-topic-pills" role="group" aria-label="Lọc theo 30 chủ đề">
              <button
                type="button"
                className={
                  topicFilter === 'ALL'
                    ? 'chip-btn filter-pill library-topic-chip active'
                    : 'chip-btn filter-pill library-topic-chip'
                }
                aria-pressed={topicFilter === 'ALL'}
                onClick={() => setTopicFilter('ALL')}
                data-testid="library.topic.all"
              >
                <PopIcon name="sparkles" size={14} />
                <span>Tất cả chủ đề ({activeCatalogPool.length})</span>
              </button>
              {visibleTopics.map(topicKey => {
                const meta = VOICE_TOPIC_CATALOG[topicKey];
                const count = topicCounts.get(topicKey) ?? 0;
                return (
                  <button
                    key={topicKey}
                    type="button"
                    className={
                      topicFilter === topicKey
                        ? 'chip-btn filter-pill library-topic-chip active'
                        : 'chip-btn filter-pill library-topic-chip'
                    }
                    aria-pressed={topicFilter === topicKey}
                    onClick={() => setTopicFilter(topicKey)}
                    data-testid={`library.topic.${topicKey}`}
                  >
                    <PopIcon name="compass" size={14} />
                    <span>
                      {meta.label} ({count})
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>

        <section className="library-catalog-section" aria-label="Danh mục bài luyện tiếng Việt">
          <div className="library-catalog-toolbar">
            <div className="library-pill-row" role="group" aria-label="Chuyển nhanh đơn vị ngôn ngữ">
              <button
                type="button"
                className={
                  unitFilter === 'ALL' ? 'chip-btn filter-pill active' : 'chip-btn filter-pill'
                }
                aria-pressed={unitFilter === 'ALL'}
                onClick={() => setUnitFilter('ALL')}
                data-testid="library.unit.all"
              >
                Tất cả
              </button>
              <button
                type="button"
                className={
                  unitFilter === 'WORD' ? 'chip-btn filter-pill active' : 'chip-btn filter-pill'
                }
                aria-pressed={unitFilter === 'WORD'}
                onClick={() => setUnitFilter('WORD')}
                data-testid="library.unit.word"
              >
                Từ đơn
              </button>
              <button
                type="button"
                className={
                  unitFilter === 'PHRASE' ? 'chip-btn filter-pill active' : 'chip-btn filter-pill'
                }
                aria-pressed={unitFilter === 'PHRASE'}
                onClick={() => setUnitFilter('PHRASE')}
                data-testid="library.unit.phrase"
              >
                Cụm từ
              </button>
              <button
                type="button"
                className={
                  unitFilter === 'SENTENCE'
                    ? 'chip-btn filter-pill active'
                    : 'chip-btn filter-pill'
                }
                aria-pressed={unitFilter === 'SENTENCE'}
                onClick={() => setUnitFilter('SENTENCE')}
                data-testid="library.unit.sentence"
              >
                Câu ngắn
              </button>
            </div>
            <div className="library-toolbar-actions">
              <button
                ref={mobileFilterToggleRef}
                type="button"
                className="secondary library-filter-toggle-btn"
                aria-expanded={mobileFiltersOpen}
                aria-controls="library-filter-sidebar"
                onClick={() => setMobileFiltersOpen(prev => !prev)}
                data-testid="library.mobile-filter-toggle"
              >
                <PopIcon name="filter" size={15} />
                <span>{mobileFiltersOpen ? 'Ẩn bộ lọc' : `Bộ lọc${activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}`}</span>
              </button>
              <select
                className="compact-select library-sort-select"
                aria-label="Sắp xếp bài luyện"
                value={sortMode}
                onChange={event => {
                  const nextSort = event.target.value as ExerciseSortModeType;
                  runWithViewTransition(() => {
                    setSortMode(nextSort);
                    setCurrentPage(1);
                  });
                }}
                data-testid="library.sort-select"
              >
                <option value="featured">Đa dạng 5 Bậc &amp; 10 Nhóm âm</option>
                <option value="pedagogical">Chuẩn sư phạm (dễ → nâng cao)</option>
                <option value="syllables">Số âm tiết (ít → nhiều)</option>
                <option value="phonological">Cặp âm (l/n, tr/ch, s/x, r/d/gi, ng/ngh, c/k/q)</option>
                <option value="topic">Theo 30 chủ đề</option>
                <option value="alphabetical">Bảng chữ cái A–Z</option>
              </select>
              <div className="library-pill-row" role="group" aria-label="Tốc độ phát giọng mẫu">
                <button
                  type="button"
                  className={
                    playbackRate === 0.8 ? 'chip-btn filter-pill active' : 'chip-btn filter-pill'
                  }
                  aria-pressed={playbackRate === 0.8}
                  onClick={() => handleRateChange(0.8)}
                  data-testid="library.speed.slow"
                >
                  <span>0.8x</span>
                </button>
                <button
                  type="button"
                  className={
                    playbackRate === 1 ? 'chip-btn filter-pill active' : 'chip-btn filter-pill'
                  }
                  aria-pressed={playbackRate === 1}
                  onClick={() => handleRateChange(1)}
                  data-testid="library.speed.normal"
                >
                  <span>1.0x</span>
                </button>
              </div>
              <button
                type="button"
                className="secondary library-shuffle-btn"
                onClick={handleShuffleStudyDeck}
                data-testid="library.shuffle-btn"
              >
                <PopIcon name="shuffle" size={15} />
                <span>{studyDeckSeed > 0 ? 'Xáo lại 8 thẻ' : 'Bộ 8 thẻ cân bằng'}</span>
              </button>
            </div>
          </div>

          {activeFilterCount > 0 && (
            <div className="library-active-pills" role="region" aria-label="Bộ lọc đang bật">
              {unitFilter !== 'ALL' && (
                <button
                  type="button"
                  className="chip-btn library-active-pill active"
                  aria-label={`Bỏ lọc đơn vị ${CONTENT_UNIT_LABELS[unitFilter]}`}
                  onClick={() => setUnitFilter('ALL')}
                >
                  Đơn vị: {CONTENT_UNIT_LABELS[unitFilter]} <span aria-hidden="true">×</span>
                </button>
              )}
              {modeFilter !== 'ALL' && (
                <button
                  type="button"
                  className="chip-btn library-active-pill active"
                  aria-label={`Bỏ lọc chế độ ${INTERACTION_MODE_LABELS[modeFilter]}`}
                  onClick={() => setModeFilter('ALL')}
                >
                  Chế độ: {INTERACTION_MODE_LABELS[modeFilter]} <span aria-hidden="true">×</span>
                </button>
              )}
              {stageFilter !== 'ALL' && (
                <button
                  type="button"
                  className="chip-btn library-active-pill active"
                  aria-label={`Bỏ lọc ${CURRICULUM_STAGE_META[stageFilter].shortLabel}`}
                  onClick={() => setStageFilter('ALL')}
                >
                  {CURRICULUM_STAGE_META[stageFilter].shortLabel} <span aria-hidden="true">×</span>
                </button>
              )}
              {pairFilter !== 'ALL' && (
                <button
                  type="button"
                  className="chip-btn library-active-pill active"
                  aria-label={`Bỏ lọc cặp âm ${pairFilter}`}
                  onClick={() => setPairFilter('ALL')}
                >
                  Cặp âm: {pairFilter} <span aria-hidden="true">×</span>
                </button>
              )}
              {dualDialectOnly && (
                <button
                  type="button"
                  className="chip-btn library-active-pill active"
                  aria-label="Bỏ lọc Song giọng Bắc–Nam"
                  onClick={() => setDualDialectOnly(false)}
                >
                  Song giọng Bắc–Nam <span aria-hidden="true">×</span>
                </button>
              )}
              {topicFilter !== 'ALL' && (
                <button
                  type="button"
                  className="chip-btn library-active-pill active"
                  aria-label={`Bỏ lọc chủ đề ${VOICE_TOPIC_CATALOG[topicFilter]?.label ?? topicFilter}`}
                  onClick={() => setTopicFilter('ALL')}
                >
                  Chủ đề: {VOICE_TOPIC_CATALOG[topicFilter]?.label ?? topicFilter} <span aria-hidden="true">×</span>
                </button>
              )}
              {searchQuery.trim() && (
                <button
                  type="button"
                  className="chip-btn library-active-pill active"
                  aria-label={`Xóa từ khóa tìm ${searchQuery.trim()}`}
                  onClick={() => setSearchQuery('')}
                >
                  Tìm: &ldquo;{searchQuery.trim()}&rdquo; <span aria-hidden="true">×</span>
                </button>
              )}
              {studyDeckSeed > 0 && (
                <button
                  type="button"
                  className="chip-btn library-active-pill active"
                  aria-label="Thoát bộ xáo 8 thẻ để hiện toàn bộ"
                  onClick={() => setStudyDeckSeed(0)}
                  data-testid="library.shuffle-reset"
                >
                  Bộ xáo 8 thẻ (hiện toàn bộ) <span aria-hidden="true">×</span>
                </button>
              )}
              {(stageFilter !== 'ALL' ||
                pairFilter !== 'ALL' ||
                topicFilter !== 'ALL' ||
                Boolean(searchQuery.trim())) && (
                <span
                  className="lesson-meta-chip"
                  data-testid="library.share-filter-status"
                  data-stage={stageFilter}
                  data-pair={pairFilter}
                  data-query={searchQuery.trim()}
                >
                  Đã đồng bộ đường dẫn bộ lọc
                </span>
              )}
            </div>
          )}

          {loading ? (
            <p className="muted">Đang tải danh mục giọng mẫu tiếng Việt…</p>
          ) : filteredExercises.length === 0 ? (
            <div className="empty-state-box">
              <strong>Không tìm thấy mục từ phù hợp với bộ lọc đang chọn</strong>
              <p className="muted">
                Hãy thử xóa từ khóa tìm kiếm hoặc chuyển về &ldquo;Tất cả chủ đề&rdquo; để xem toàn
                bộ kho bài.
              </p>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setUnitFilter('ALL');
                  setModeFilter('ALL');
                  setTopicFilter('ALL');
                  setStageFilter('ALL');
                  setPairFilter('ALL');
                  setDualDialectOnly(false);
                  setStudyDeckSeed(0);
                  setSearchQuery('');
                  setSmartFilterNotice('');
                }}
              >
                Đặt lại bộ lọc
              </button>
            </div>
          ) : (
            <>
              <div className="library-card-grid" role="list" data-testid="library.card-grid">
                {visibleExercises.map((item, idx) => {
                  const globalIdx = (safePage - 1) * PAGE_SIZE + idx;
                  const topicMeta = getExerciseTopicMeta(item);
                  const isSelected = activeItem?.id === item.id;
                  const isPlaying = playingId === item.id;
                  const southAudio = resolveExerciseSouthAudio(item);
                  const foilAudio = resolveExerciseFoilAudio(item);
                  const isPlayingSouth = playingId === `${item.id}:south`;
                  const isPlayingContrastPair = playingId === `${item.id}:pair`;
                  const hideAnswer =
                    item.interactionMode === 'PICTURE_NAMING' && !revealPictureAnswers;
                  const canPlaySouth = Boolean(southAudio && !hideAnswer);
                  const canPlayContrastPair = Boolean(item.modelAudio && foilAudio && !hideAnswer);
                  const resolvedCardImg = resolveMediaHref(apiUrl, item.promptImage);
                  const linkedPracticeId = item.practiceExerciseId !== undefined ? item.practiceExerciseId : item.id;
                  const itemStageKey = inferCurriculumStage({
                    contentUnit: item.contentUnit,
                    targetText: item.targetText,
                    minimalPairText: item.minimalPairText,
                    dialoguePrompt: item.dialoguePrompt,
                    curriculumStage: item.curriculumStage,
                  });
                  const itemStageMeta = CURRICULUM_STAGE_META[itemStageKey];
                  const codaContrast = detectLibraryCodaContrast(
                    item.targetText,
                    item.minimalPairText,
                    item.phonologicalPair,
                  );
                  const basePair =
                    item.phonologicalPair ?? detectPhonologicalPairGroup(item.targetText);
                  const detectedPair = codaContrast ?? basePair;
                  const pairBadgeLabel =
                    !hideAnswer && detectedPair && detectedPair !== 'other'
                      ? detectedPair.toUpperCase()
                      : null;
                  const cueTip =
                    (typeof item.articulatoryCue?.tonguePlacement === 'string' &&
                      item.articulatoryCue.tonguePlacement.trim()) ||
                    (!codaContrast && basePair && basePair !== 'other'
                      ? DEFAULT_ARTICULATORY_CUES_BY_PAIR[basePair]?.tonguePlacement ?? ''
                      : '');
                  const isOrthographicRulePair =
                    !codaContrast && (basePair === 'c/k/q' || basePair === 'ng/ngh');
                  const pedagogicalCardHint = hideAnswer
                    ? 'Nhìn tranh gọi tên — ẩn chữ để bé tự đoán'
                    : item.dialoguePrompt
                      ? `Hỏi: “${item.dialoguePrompt}”`
                      : item.minimalPairText
                        ? `${isOrthographicRulePair ? 'Đối chiếu' : 'Đối âm'}: “${item.targetText}” – “${item.minimalPairText}”`
                        : cueTip
                          ? cueTip
                          : `${itemStageMeta.title} · ${CONTENT_UNIT_SHORT_LABELS[item.contentUnit]}`;
                  return (
                    <article
                      key={item.id}
                      role="listitem"
                      tabIndex={hideAnswer && !linkedPracticeId ? 0 : undefined}
                      className={
                        isSelected
                          ? 'library-voice-card library-card selected'
                          : 'library-voice-card library-card'
                      }
                      onClick={() => setSelectedId(item.id)}
                      onKeyDown={event => {
                        if (
                          event.target === event.currentTarget &&
                          (event.key === 'Enter' || event.key === ' ')
                        ) {
                          event.preventDefault();
                          setSelectedId(item.id);
                        }
                      }}
                      data-testid={`library.card.${item.id}`}
                    >
                      <div className="library-card-top">
                        <span className={`topic-chip-mini ${topicMeta.toneClass}`}>
                          <PopIcon name="sticker" size={12} />
                          <span>{topicMeta.label}</span>
                        </span>
                        <div className="library-card-top-right">
                          <span className="library-stage-badge">
                            Bậc {itemStageMeta.levelNumber}
                            {pairBadgeLabel ? ` · ${pairBadgeLabel}` : ''}
                          </span>
                          {linkedPracticeId ? (
                            <button
                              type="button"
                              className="secondary library-detail-btn"
                              aria-label={`Xem khẩu hình và âm vị ${hideAnswer ? `Hình đố vui #${globalIdx + 1}` : item.targetText}`}
                              onClick={event => {
                                event.stopPropagation();
                                setSelectedId(item.id);
                                setDetailSheetOpen(true);
                              }}
                              data-testid={`library.detail.${item.id}`}
                            >
                              <PopIcon name="sparkles" size={13} />
                            </button>
                          ) : null}
                        </div>
                      </div>

                      <div className="library-card-body">
                        <div className="library-card-thumb">
                          {resolvedCardImg ? (
                            <img
                              src={resolvedCardImg}
                              alt=""
                              aria-hidden="true"
                              width={64}
                              height={64}
                            />
                          ) : (
                            <span className="adventure-station-emoji" aria-hidden="true">
                              <PopIcon name="book" size={24} />
                            </span>
                          )}
                        </div>
                        <div className="library-card-copy">
                          <strong className="library-card-target">
                            {hideAnswer
                              ? `Hình đố vui #${globalIdx + 1}`
                              : renderLibraryPhoneticTarget(
                                  item.targetText,
                                  detectedPair,
                                  item.minimalPairText,
                                )}
                          </strong>
                          <small className="muted library-card-hint">
                            {pedagogicalCardHint}
                          </small>
                        </div>
                      </div>

                      <div className="library-card-actions">
                        {item.modelAudio && !hideAnswer ? (
                          <button
                            type="button"
                            className={
                              isPlaying
                                ? canPlaySouth
                                  ? 'library-play-btn library-dialect-pill playing'
                                  : 'library-play-btn playing'
                                : canPlaySouth
                                  ? 'secondary library-play-btn library-dialect-pill'
                                  : 'secondary library-play-btn'
                            }
                            aria-pressed={isPlaying}
                            onClick={event => {
                              event.stopPropagation();
                              handlePlaySample(item);
                            }}
                            data-testid={`library.play.${item.id}`}
                          >
                            <PopIcon name={isPlaying ? 'stop' : 'volume-wave'} size={15} />
                            <span>{isPlaying ? 'Dừng' : canPlaySouth ? 'Giọng Bắc' : 'Nghe mẫu'}</span>
                          </button>
                        ) : (
                          <span className="muted library-muted-tag">
                            {hideAnswer
                              ? 'Đố tranh'
                              : item.isCurriculum10k
                                ? 'Từ vựng mở rộng'
                                : 'Tranh minh họa'}
                          </span>
                        )}
                        {canPlayContrastPair ? (
                          <button
                            type="button"
                            className={
                              isPlayingContrastPair
                                ? 'library-play-btn library-foil-btn playing'
                                : 'secondary library-play-btn library-foil-btn'
                            }
                            aria-pressed={isPlayingContrastPair}
                            aria-label={`Nghe đối âm Mẫu và Đối cho ${item.targetText}`}
                            title="Mẫu ↔ Đối"
                            onClick={event => {
                              event.stopPropagation();
                              handlePlayContrastPair(item);
                            }}
                            data-testid={
                              firstVisibleContrastItemId === item.id
                                ? 'library.play-contrast-pair'
                                : `library.play-contrast-pair.${item.id}`
                            }
                          >
                            <PopIcon name={isPlayingContrastPair ? 'stop' : 'shuffle'} size={14} />
                            <span>{isPlayingContrastPair ? 'Dừng đối âm' : 'Nghe đối âm'}</span>
                          </button>
                        ) : null}
                        {canPlaySouth && southAudio ? (
                          <button
                            type="button"
                            className={
                              isPlayingSouth
                                ? 'library-play-btn library-south-btn library-dialect-pill playing'
                                : 'secondary library-play-btn library-south-btn library-dialect-pill'
                            }
                            aria-pressed={isPlayingSouth}
                            aria-label={`Nghe giọng Nam cho ${item.targetText}`}
                            onClick={event => {
                              event.stopPropagation();
                              handlePlaySouthSample(item, southAudio);
                            }}
                            data-testid={`library.play-south.${item.id}`}
                          >
                            <PopIcon name={isPlayingSouth ? 'stop' : 'volume'} size={14} />
                            <span>{isPlayingSouth ? 'Dừng Nam' : 'Giọng Nam'}</span>
                          </button>
                        ) : null}
                        {linkedPracticeId ? (
                          <>
                            <Link
                              href={`/?exercise=${encodeURIComponent(linkedPracticeId)}`}
                              className="button-link secondary library-practice-cta"
                              onClick={event => event.stopPropagation()}
                              data-testid={`library.practice.${item.id}`}
                            >
                              <PopIcon name="mic" size={15} />
                              <span>Luyện</span>
                            </Link>
                            {!hideAnswer ? (
                              <Link
                                href={`/hoc?exerciseId=${encodeURIComponent(linkedPracticeId)}&target=${encodeURIComponent(item.targetText)}`}
                                className="button-link secondary library-practice-cta"
                                onClick={event => event.stopPropagation()}
                                data-testid={`library.practice-hoc.${item.id}`}
                              >
                                <PopIcon name="target" size={14} />
                                <span>Tập âm</span>
                              </Link>
                            ) : null}
                          </>
                        ) : (
                          <button
                            type="button"
                            className="secondary library-practice-cta"
                            onClick={event => {
                              event.stopPropagation();
                              setSelectedId(item.id);
                              setDetailSheetOpen(true);
                            }}
                            data-testid={`library.inspect10k.${item.id}`}
                          >
                            <PopIcon name="book" size={15} />
                            <span>Xem âm vị</span>
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>

              <nav
                className="library-pagination-bar library-load-more-bar"
                aria-label="Phân trang kho giọng mẫu"
                data-testid="library.pagination"
              >
                <button
                  type="button"
                  className="secondary library-page-btn"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                  data-testid="library.pagination.prev"
                >
                  ← Trang trước
                </button>

                <div className="library-page-numbers" role="group" aria-label="Chọn số trang">
                  {pageNumbers.map(pageNum => (
                    <button
                      key={pageNum}
                      type="button"
                      className={
                        pageNum === safePage
                          ? 'chip-btn filter-pill library-page-num active'
                          : 'chip-btn filter-pill library-page-num'
                      }
                      aria-current={pageNum === safePage ? 'page' : undefined}
                      onClick={() => setCurrentPage(pageNum)}
                      data-testid={`library.pagination.page.${pageNum}`}
                    >
                      {pageNum}
                    </button>
                  ))}
                </div>

                <span className="library-pagination-info" data-testid="library.pagination.info">
                  Trang {safePage} / {totalPages} (tổng {filteredExercises.length} mục)
                </span>

                <button
                  type="button"
                  className="secondary library-page-btn"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                  data-testid="library.load-more"
                >
                  Trang sau →
                </button>
              </nav>
            </>
          )}

          {activeItem &&
            (playingId !== null || detailSheetOpen || userExpandedDock || Boolean(selectedId)) && (
            <aside
              className={
                userExpandedDock
                  ? 'library-now-playing-dock library-dock-expanded'
                  : 'library-now-playing-dock'
              }
              aria-label="Bàn điều khiển giọng mẫu đang chọn"
              data-testid="library.now-playing.dock"
            >
              <div className="library-dock-main">
                <div className="library-dock-subject">
                  {userExpandedDock && resolveMediaHref(apiUrl, activeItem.promptImage) ? (
                    <img
                      src={resolveMediaHref(apiUrl, activeItem.promptImage)}
                      alt=""
                      aria-hidden="true"
                      width={48}
                      height={48}
                    />
                  ) : userExpandedDock ? (
                    <MascotChichSvg state="listening" size={48} />
                  ) : null}
                  <div className="library-dock-title-stack">
                    <span className="eyebrow">
                      {CONTENT_UNIT_LABELS[activeItem.contentUnit]} ·{' '}
                      {INTERACTION_MODE_LABELS[activeItem.interactionMode]}
                    </span>
                    <strong className="library-dock-title">
                      {activeItem.interactionMode === 'PICTURE_NAMING' && !revealPictureAnswers
                        ? 'Bài gọi tên qua tranh (đang ẩn chữ mục tiêu)'
                        : activeItem.targetText}
                    </strong>
                  </div>
                </div>

                {userExpandedDock && (
                  <div className="library-dock-visualizer">
                    <LiveAudioSpectrum
                      audioElement={audioEl}
                      active={
                        playingId === activeItem.id ||
                        playingId === `${activeItem.id}:foil` ||
                        playingId === `${activeItem.id}:pair` ||
                        playingId === `${activeItem.id}:south`
                      }
                      barCount={24}
                      variant="studio"
                      label={
                        playingId === activeItem.id ||
                        playingId === `${activeItem.id}:foil` ||
                        playingId === `${activeItem.id}:pair` ||
                        playingId === `${activeItem.id}:south`
                          ? `Đang phát giọng người thật (${playbackRate}x)`
                          : 'Bấm Nghe mẫu để nghe giọng đọc'
                      }
                    />
                  </div>
                )}

                <div className="library-dock-actions">
                  <button
                    type="button"
                    className="secondary library-dock-collapse-btn"
                    disabled={!prevDeckItem}
                    onClick={() => stepActiveLibraryItem(-1)}
                    data-testid="library.dock.prev"
                  >
                    <PopIcon name="arrow-left" size={15} />
                    <span>Từ trước</span>
                  </button>
                  <button
                    type="button"
                    className="secondary library-dock-collapse-btn"
                    disabled={!nextDeckItem}
                    onClick={() => stepActiveLibraryItem(1)}
                    data-testid="library.dock.next"
                  >
                    <span>Từ tiếp</span>
                    <PopIcon name="arrow-right" size={15} />
                  </button>
                  {activeItem.modelAudio &&
                    (activeItem.interactionMode !== 'PICTURE_NAMING' || revealPictureAnswers) && (
                      <button
                        type="button"
                        className="secondary"
                        aria-pressed={playingId === activeItem.id}
                        onClick={() => handlePlaySample(activeItem)}
                        data-testid="library.dock.play"
                      >
                        <PopIcon
                          name={playingId === activeItem.id ? 'stop' : 'volume-wave'}
                          size={15}
                        />
                        <span>
                          {playingId === activeItem.id
                            ? 'Dừng phát'
                            : resolveExerciseSouthAudio(activeItem)
                              ? 'Giọng Bắc'
                              : 'Phát mẫu'}
                        </span>
                      </button>
                    )}
                  {activeItem.modelAudio &&
                    resolveExerciseFoilAudio(activeItem) &&
                    (activeItem.interactionMode !== 'PICTURE_NAMING' || revealPictureAnswers) && (
                      <button
                        type="button"
                        className={
                          playingId === `${activeItem.id}:pair`
                            ? 'library-play-btn library-foil-btn playing'
                            : 'secondary library-play-btn library-foil-btn'
                        }
                        aria-pressed={playingId === `${activeItem.id}:pair`}
                        title="Mẫu ↔ Đối"
                        onClick={() => handlePlayContrastPair(activeItem)}
                        data-testid="library.dock.play-contrast-pair"
                      >
                        <PopIcon
                          name={playingId === `${activeItem.id}:pair` ? 'stop' : 'shuffle'}
                          size={15}
                        />
                        <span>
                          {playingId === `${activeItem.id}:pair` ? 'Dừng đối âm' : 'Nghe đối âm'}
                        </span>
                      </button>
                    )}
                  {resolveExerciseSouthAudio(activeItem) &&
                    (activeItem.interactionMode !== 'PICTURE_NAMING' || revealPictureAnswers) && (
                      <button
                        type="button"
                        className="secondary"
                        aria-pressed={playingId === `${activeItem.id}:south`}
                        onClick={() =>
                          handlePlaySouthSample(activeItem, resolveExerciseSouthAudio(activeItem)!)
                        }
                        data-testid="library.dock.play-south"
                      >
                        <PopIcon
                          name={playingId === `${activeItem.id}:south` ? 'stop' : 'volume'}
                          size={15}
                        />
                        <span>
                          {playingId === `${activeItem.id}:south` ? 'Dừng Giọng Nam' : 'Giọng Nam'}
                        </span>
                      </button>
                    )}
                  {((activeItem as LibraryExerciseCardItem).practiceExerciseId !== null) && (
                    <Link
                      href={`/?exercise=${encodeURIComponent((activeItem as LibraryExerciseCardItem).practiceExerciseId ?? activeItem.id)}`}
                      className="button-link"
                      data-testid="library.practice-link"
                    >
                      <PopIcon name="mic" size={15} />
                      <span>Luyện bài này</span>
                    </Link>
                  )}
                  <button
                    type="button"
                    className="secondary library-dock-collapse-btn"
                    aria-expanded={userExpandedDock}
                    onClick={() => setUserExpandedDock(prev => !prev)}
                    data-testid="library.dock.toggle"
                  >
                    {userExpandedDock ? 'Thu gọn' : 'Sóng âm'}
                  </button>
                  <button
                    type="button"
                    className="secondary library-dock-collapse-btn"
                    onClick={() => setDetailSheetOpen(true)}
                    data-testid="library.dock.open-sheet"
                  >
                    <PopIcon name="sparkles" size={15} />
                    <span>Chi tiết âm vị</span>
                  </button>
                </div>
              </div>

              {userExpandedDock && (
                <div className="library-dock-phonetics" data-testid="library.dock.phonetics">
                  {activePhonetics ? (
                    <>
                      <div className="library-phonetic-chips">
                        <span className="badge badge-done">
                          {activePhonetics.syllableCount} âm tiết
                        </span>
                        <span className="muted">
                          Thanh: {activePhonetics.toneLabels.join(', ') || 'không'} · Âm đầu:{' '}
                          {activePhonetics.initials.join(', ') || 'không'} · Vần:{' '}
                          {activePhonetics.rhymes.join(', ') || 'không'}
                        </span>
                      </div>
                      <ChimChichVoiceHelper
                        promptText={`Mình cùng lắng nghe và nói từ ${activeItem.targetText} nhé!`}
                        buttonLabel="Chim Chích đọc hướng dẫn"
                        compact
                      />
                    </>
                  ) : (
                    <p className="muted no-margin">
                      Bài Gọi tên tranh mặc định ẩn chữ đáp án để giữ trọn trải nghiệm đố hình cho
                      bé. Người lớn có thể bật ô &ldquo;Hiện đáp án bài Gọi tên tranh&rdquo; để xem
                      cấu trúc âm vị.
                    </p>
                  )}
                </div>
              )}
            </aside>
          )}
        </section>
      </div>

      {activeItem && (
        <Sheet
          open={detailSheetOpen}
          onClose={() => setDetailSheetOpen(false)}
          title={
            activeItem.interactionMode === 'PICTURE_NAMING' && !revealPictureAnswers
              ? 'Bài gọi tên qua tranh'
              : `Chi tiết âm vị: ${activeItem.targetText}`
          }
          subtitle={`${CONTENT_UNIT_LABELS[activeItem.contentUnit]} · ${INTERACTION_MODE_LABELS[activeItem.interactionMode]}`}
          side="right"
          testId="library.phonetics.sheet"
        >
          <div className="library-sheet-content">
            {activePhonetics ? (
              <>
                <div className="library-phonetic-chips">
                  <span className="badge badge-done">
                    {activePhonetics.syllableCount} âm tiết
                  </span>
                  <span className="muted">
                    Thanh: {activePhonetics.toneLabels.join(', ') || 'không'} · Âm đầu:{' '}
                    {activePhonetics.initials.join(', ') || 'không'} · Vần:{' '}
                    {activePhonetics.rhymes.join(', ') || 'không'}
                  </span>
                </div>
                <p className="muted">
                  Nghe giọng mẫu người thật ở nhịp độ 0.8x hoặc 1.0x và cùng bé nhắc lại từng âm
                  tiết tự nhiên.
                </p>
                {activeMouthCoach && (
                  <div
                    className="library-mouth-coach-card"
                    data-testid="library.sheet.mouth-coach"
                  >
                    <img
                      src={resolveMediaHref(apiUrl, activeMouthCoach.mouthAsset4d)}
                      alt={`Hình khẩu hình mẫu cho ${activeMouthCoach.title}`}
                      width={72}
                      height={72}
                      className="library-mouth-coach-thumb"
                    />
                    <div className="library-mouth-coach-cues">
                      <span className="badge badge-done">
                        {activeMouthCoach.stageMeta.shortLabel} · Khẩu hình ({activeMouthCoach.pairKey})
                      </span>
                      <strong>{activeMouthCoach.title}</strong>
                      <small className="muted">
                        <strong>Lưỡi:</strong> {activeMouthCoach.tonguePlacement}
                      </small>
                      <small className="muted">
                        <strong>Môi &amp; hơi:</strong> {activeMouthCoach.lipShape}{' '}
                        {activeMouthCoach.airflowGuide}
                      </small>
                    </div>
                  </div>
                )}
                {activeCompanionHint && (
                  <div className="companion-hint-card" data-testid="library.sheet.companion-hint">
                    <div className="companion-hint-head">
                      <strong>Gợi ý âm vị đồng hành</strong>
                      {(activeCompanionHint.consonantFocuses[0] ||
                        activeCompanionHint.toneFocuses[0]) && (
                        <span>
                          {activeCompanionHint.consonantFocuses[0] && (
                            <span className="badge badge-info">
                              Âm đầu {activeCompanionHint.consonantFocuses[0].pair}
                            </span>
                          )}
                          {activeCompanionHint.toneFocuses[0] && (
                            <span className="badge badge-info">
                              {' '}Thanh {activeCompanionHint.toneFocuses[0].tone}
                            </span>
                          )}
                        </span>
                      )}
                    </div>
                    <ul className="companion-hint-list">
                      {selectCompanionDisplayTips(activeCompanionHint, 4).map((tip, idx) => (
                        <li key={idx}>{tip}</li>
                      ))}
                    </ul>
                    <p className="companion-hint-note">
                      {activeCompanionHint.regionalDialectNotes[0]?.tip ??
                        activeCompanionHint.disclaimer}
                    </p>
                  </div>
                )}
                <div className="actions">
                  {activeItem.modelAudio && (
                    <button
                      type="button"
                      className="secondary"
                      aria-pressed={playingId === activeItem.id}
                      onClick={() => handlePlaySample(activeItem)}
                      data-testid="library.sheet.play"
                    >
                      <PopIcon
                        name={playingId === activeItem.id ? 'stop' : 'volume-wave'}
                        size={16}
                      />
                      <span>
                        {playingId === activeItem.id
                          ? 'Dừng phát mẫu'
                          : resolveExerciseSouthAudio(activeItem)
                            ? 'Nghe Giọng Bắc'
                            : 'Phát giọng người thật'}
                      </span>
                    </button>
                  )}
                  {activeItem.modelAudio &&
                    resolveExerciseFoilAudio(activeItem) &&
                    (activeItem.interactionMode !== 'PICTURE_NAMING' || revealPictureAnswers) && (
                      <button
                        type="button"
                        className={
                          playingId === `${activeItem.id}:pair`
                            ? 'library-play-btn library-foil-btn playing'
                            : 'secondary library-play-btn library-foil-btn'
                        }
                        aria-pressed={playingId === `${activeItem.id}:pair`}
                        title="Mẫu ↔ Đối"
                        onClick={() => handlePlayContrastPair(activeItem)}
                        data-testid="library.dock.play-contrast-pair"
                      >
                        <PopIcon
                          name={playingId === `${activeItem.id}:pair` ? 'stop' : 'shuffle'}
                          size={15}
                        />
                        <span>
                          {playingId === `${activeItem.id}:pair` ? 'Dừng đối âm' : 'Nghe đối âm'}
                        </span>
                      </button>
                    )}
                  {resolveExerciseSouthAudio(activeItem) && (
                    <button
                      type="button"
                      className="secondary"
                      aria-pressed={playingId === `${activeItem.id}:south`}
                      onClick={() =>
                        handlePlaySouthSample(activeItem, resolveExerciseSouthAudio(activeItem)!)
                      }
                      data-testid="library.sheet.play-south"
                    >
                      <PopIcon
                        name={playingId === `${activeItem.id}:south` ? 'stop' : 'volume'}
                        size={16}
                      />
                      <span>
                        {playingId === `${activeItem.id}:south`
                          ? 'Dừng Giọng Nam'
                          : 'Nghe Giọng Nam'}
                      </span>
                    </button>
                  )}
                  {activeItem.modelAudio && resolveExerciseFoilAudio(activeItem) && (
                    <button
                      type="button"
                      className={
                        playingId === `${activeItem.id}:pair`
                          ? 'library-play-btn library-foil-btn playing'
                          : 'secondary library-play-btn library-foil-btn'
                      }
                      aria-pressed={playingId === `${activeItem.id}:pair`}
                      title="Mẫu ↔ Đối"
                      onClick={() => handlePlayContrastPair(activeItem)}
                      data-testid="library.sheet.play-contrast-pair"
                    >
                      <PopIcon
                        name={playingId === `${activeItem.id}:pair` ? 'stop' : 'shuffle'}
                        size={16}
                      />
                      <span>
                        {playingId === `${activeItem.id}:pair` ? 'Dừng đối âm' : 'Nghe đối âm'}
                      </span>
                    </button>
                  )}
                  {resolveExerciseFoilAudio(activeItem) && activeItem.minimalPairText && (
                    <button
                      type="button"
                      className={
                        playingId === activeItem.id + ':foil'
                          ? 'library-play-btn library-foil-btn playing'
                          : 'secondary library-play-btn library-foil-btn'
                      }
                      aria-pressed={playingId === activeItem.id + ':foil'}
                      onClick={() =>
                        handlePlayFoilSample(activeItem, resolveExerciseFoilAudio(activeItem)!)
                      }
                      data-testid={`library.play-foil.${activeItem.id}`}
                    >
                      <PopIcon
                        name={playingId === `${activeItem.id}:foil` ? 'stop' : 'volume'}
                        size={16}
                      />
                      <span>
                        {playingId === `${activeItem.id}:foil`
                          ? 'Dừng đối'
                          : `Nghe đối: ${activeItem.minimalPairText}`}
                      </span>
                    </button>
                  )}
                  {(activeItem as LibraryExerciseCardItem).practiceExerciseId !== null && (
                    <>
                      <Link
                        href={`/?exercise=${encodeURIComponent((activeItem as LibraryExerciseCardItem).practiceExerciseId ?? activeItem.id)}`}
                        className="button-link"
                        data-testid="library.sheet.practice"
                      >
                        <PopIcon name="mic" size={16} />
                        <span>Vào Phòng luyện bài này</span>
                      </Link>
                      <Link
                        href="/hoc"
                        className="secondary button-link"
                        data-testid="library.sheet.open-hoc"
                      >
                        <PopIcon name="map" size={16} />
                        <span>Vào lộ trình hằng ngày</span>
                      </Link>
                      <Link
                        href={`/?exercise=${encodeURIComponent((activeItem as LibraryExerciseCardItem).practiceExerciseId ?? activeItem.id)}&stage=${encodeURIComponent(activeMouthCoach?.stageMeta.id ?? 'STAGE_1_ARTICULATION')}#games-section`}
                        className="secondary button-link"
                        data-testid="library.sheet.play-game-4d"
                      >
                        <PopIcon name="gamepad" size={16} />
                        <span>Chơi trò chơi với bài này</span>
                      </Link>
                    </>
                  )}
                </div>
              </>
            ) : (
              <p className="muted">
                Bài Gọi tên tranh mặc định ẩn chữ mục tiêu để bé tự quan sát hình vẽ. Người lớn có
                thể bật công tắc &ldquo;Hiện đáp án bài Gọi tên tranh&rdquo; trên thanh lọc để xem
                phân tách âm vị.
              </p>
            )}
            <div className="library-sheet-step-row">
              <button
                type="button"
                className="secondary"
                disabled={!prevDeckItem}
                onClick={() => stepActiveLibraryItem(-1)}
                data-testid="library.sheet.prev"
              >
                <PopIcon name="arrow-left" size={15} />
                <span>Từ trước</span>
              </button>
              <button
                type="button"
                className="secondary"
                disabled={!nextDeckItem}
                onClick={() => stepActiveLibraryItem(1)}
                data-testid="library.sheet.next"
              >
                <span>Từ tiếp</span>
                <PopIcon name="arrow-right" size={15} />
              </button>
            </div>
          </div>
        </Sheet>
      )}

      <AppFooter variant="home" />
    </main>
  );
}

export default function LibraryPage() {
  return <VoiceLibraryShowcase autoFetch />;
}
