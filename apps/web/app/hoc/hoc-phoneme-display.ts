import { analyzeVietnameseSyllable } from '@speakup/contracts';

export type HocG2pUnitKind = 'initial' | 'rime';

const OFFGLIDE_RIME_MAP: Readonly<Record<string, string>> = {
  aj: 'ai',
  ăj: 'ay',
  âj: 'ây',
  aw: 'ao',
  ăw: 'au',
  âw: 'âu',
  ew: 'eo',
  êw: 'êu',
  oj: 'oi',
  ôj: 'ôi',
  ơj: 'ơi',
  uj: 'ui',
  ưj: 'ưi',
  iw: 'iu',
  ưw: 'ưu',
  iêw: 'iêu',
  uôj: 'uôi',
  ươj: 'ươi',
  ươw: 'ươu',
};

const OPEN_DIPHTHONG_RIME_MAP: Readonly<Record<string, string>> = {
  iê: 'ia',
  ươ: 'ưa',
  uô: 'ua',
};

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

interface ParsedSyllableContext {
  readonly initial: string;
  readonly rhyme: string;
  readonly isFrontRime: boolean;
}

function stripToneMarksNfc(raw: string): string {
  return raw
    .trim()
    .toLocaleLowerCase('vi-VN')
    .normalize('NFD')
    .replace(/[\u0300\u0301\u0303\u0309\u0323]/g, '')
    .normalize('NFC');
}

function parseSyllableContext(syllableText?: string): ParsedSyllableContext | null {
  if (typeof syllableText !== 'string') return null;
  const firstToken = syllableText
    .trim()
    .replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '')
    .split(/\s+/)[0];
  if (!firstToken) return null;

  const analyzed = analyzeVietnameseSyllable(firstToken);
  if (analyzed.valid) {
    return {
      initial: analyzed.initial,
      rhyme: analyzed.rhyme,
      isFrontRime: /^[ieêy]/.test(analyzed.rhyme),
    };
  }

  const toneless = stripToneMarksNfc(firstToken);
  if (!toneless) return null;
  for (const candidate of FALLBACK_INITIALS_ORDERED) {
    if (toneless.startsWith(candidate)) {
      const rest = toneless.slice(candidate.length);
      const rhyme = candidate === 'gi' && rest.length === 0 ? 'i' : rest;
      return {
        initial: candidate,
        rhyme,
        isFrontRime: /^[ieêy]/.test(rhyme),
      };
    }
  }
  return {
    initial: '',
    rhyme: toneless,
    isFrontRime: /^[ieêy]/.test(toneless),
  };
}

function mapOrthoInitialToG2pFamily(orthoInitial: string): string {
  switch (orthoInitial) {
    case '':
      return '∅';
    case 'đ':
      return 'd_';
    case 'ph':
      return 'f';
    case 'd':
    case 'gi':
      return 'z';
    case 'c':
    case 'k':
    case 'qu':
      return 'k';
    case 'ng':
    case 'ngh':
      return 'ng';
    case 'g':
    case 'gh':
      return 'g';
    default:
      return orthoInitial;
  }
}

function convertNonMedialRime(core: string, ctx: ParsedSyllableContext | null): string {
  const offglide = OFFGLIDE_RIME_MAP[core];
  if (offglide) {
    if (offglide === 'iêu' && ctx && ctx.initial === '' && ctx.rhyme.startsWith('yê')) {
      return 'yêu';
    }
    return offglide;
  }
  const openDiphthong = OPEN_DIPHTHONG_RIME_MAP[core];
  if (openDiphthong) {
    if (core === 'iê' && ctx?.initial === 'gi' && ctx.rhyme === 'a') {
      return 'a';
    }
    if (core === 'iê' && ctx && ctx.initial === '' && ctx.rhyme === 'ya') {
      return 'ya';
    }
    return openDiphthong;
  }
  if (core.startsWith('iê') && ctx && ctx.initial === '' && ctx.rhyme.startsWith('yê')) {
    return `y${core.slice(1)}`;
  }
  if (core === 'i' && ctx?.rhyme === 'y') {
    return 'y';
  }
  if (core === 'ong' && ctx?.rhyme === 'oong') {
    return 'oong';
  }
  if (core === 'oc' && ctx?.rhyme === 'ooc') {
    return 'ooc';
  }
  return core;
}

function convertMedialWRime(afterW: string, ctx: ParsedSyllableContext | null): string {
  const isQuInitial = ctx?.initial === 'qu';
  if (isQuInitial) {
    if (afterW === 'uôc') return 'ôc';
    if (afterW === 'iê') return 'ya';
    if (afterW.startsWith('iê')) {
      return `y${convertNonMedialRime(afterW, null).slice(1)}`;
    }
    if (afterW === 'iw') return 'yu';
    if (afterW === 'i') return ctx?.rhyme === 'i' ? 'i' : 'y';
    if (afterW.startsWith('i')) return `y${afterW.slice(1)}`;
    return convertNonMedialRime(afterW, null);
  }

  if (afterW === 'iê') return 'uya';
  if (afterW.startsWith('iê')) {
    return `uy${convertNonMedialRime(afterW, null).slice(1)}`;
  }
  if (afterW === 'iw') return 'uyu';
  if (afterW === 'i') return 'uy';
  if (afterW.startsWith('i')) return `uy${afterW.slice(1)}`;

  const convertedCore = convertNonMedialRime(afterW, null);
  if (afterW.startsWith('ă')) {
    return ctx?.rhyme.startsWith('uă') ? `u${convertedCore}` : `o${convertedCore}`;
  }
  if (afterW.startsWith('a') || afterW.startsWith('e')) {
    return `o${convertedCore}`;
  }
  return `u${convertedCore}`;
}

export function formatHocG2pUnitDisplay(
  unitKind: HocG2pUnitKind,
  rawCode: string,
  syllableText?: string,
): string {
  const code = (typeof rawCode === 'string' ? rawCode : '')
    .trim()
    .toLocaleLowerCase('vi-VN')
    .normalize('NFC');
  const ctx = parseSyllableContext(syllableText);

  if (unitKind === 'initial') {
    if (!code || code === '∅' || code === 'âm mở') return 'âm mở';
    if (code === 'd_' || code === 'đ') return 'đ';
    if (code === 'f' || code === 'ph') return 'ph';
    if (code === 'q' || code === 'qu') return 'qu';

    if (ctx && mapOrthoInitialToG2pFamily(ctx.initial) === code) {
      return ctx.initial || 'âm mở';
    }

    const isFront = Boolean(ctx?.isFrontRime);
    if (code === 'k') return isFront ? 'k' : 'c';
    if (code === 'ng') return isFront ? 'ngh' : 'ng';
    if (code === 'g') return isFront ? 'gh' : 'g';
    if (code === 'z') return ctx?.initial === 'gi' ? 'gi' : 'd';
    return code;
  }

  if (!code) return '';
  if (code === '∅' || code === 'âm mở') return 'âm mở';
  const cleanRime = code.startsWith('-') ? code.slice(1) : code;

  if (cleanRime.startsWith('w') && cleanRime.length > 1) {
    return convertMedialWRime(cleanRime.slice(1), ctx);
  }
  return convertNonMedialRime(cleanRime, ctx);
}

export const formatVietnameseG2pUnitDisplay = formatHocG2pUnitDisplay;
