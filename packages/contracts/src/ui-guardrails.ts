/**
 * SpeakUp Kids — Design System Tokens, WCAG 2.2 AA Contrast Calculator,
 * RecordButton State Machine, Child/Adult Copy Mappers, Forbidden Words Guardrails,
 * Deterministic Weekly Summary (B1), AI-06 Output Validator, and ParentGate Challenge.
 *
 * Source of truth: docs/design/ui-spec.md (§1, §2, §3, §4, §5.3, §9)
 * and docs/plan/feature-expansion-proposal.md (B1, B3).
 */

import {
  canonicalizeVietnameseSyllableOrthography,
  normalizeVietnameseText,
  stripUnicodeFormatChars,
} from './vietnamese.ts';

export const BRAND_TOKENS = {
  'brand-sky': '205 85% 55%',
  'brand-coral': '12 90% 66%',
  'brand-mint': '160 55% 52%',
  'brand-sun': '44 95% 60%',
  'brand-lavender': '260 70% 75%',
  'brand-teal': '178 60% 36%',
  'brand-teal-dark': '174 60% 52%',
  'brand-violet': '258 85% 72%',
  brandSky: '205 85% 55%',
  brandCoral: '12 90% 66%',
  brandMint: '160 55% 52%',
  brandSun: '44 95% 60%',
  brandLavender: '260 70% 75%',
  brandTeal: '178 60% 36%',
  brandTealDark: '174 60% 52%',
  brandViolet: '258 85% 72%',
} as const;

export const SEMANTIC_TOKENS = {
  'state-done': { light: '150 55% 36%', dark: '150 50% 55%' },
  'state-review': { light: '258 60% 52%', dark: '258 85% 72%' },
  'state-tech': { light: '35 90% 42%', dark: '35 90% 60%' },
  'state-danger': { light: '0 72% 48%', dark: '0 80% 65%' },
  'state-info': { light: '210 80% 45%', dark: '210 90% 68%' },
  'ai-badge': { light: '280 60% 50%', dark: '280 80% 75%' },
  stateDone: { light: '150 55% 36%', dark: '150 50% 55%' },
  stateReview: { light: '258 60% 52%', dark: '258 85% 72%' },
  stateTech: { light: '35 90% 42%', dark: '35 90% 60%' },
  stateDanger: { light: '0 72% 48%', dark: '0 80% 65%' },
  stateInfo: { light: '210 80% 45%', dark: '210 90% 68%' },
  aiBadge: { light: '280 60% 50%', dark: '280 80% 75%' },
} as const;

export interface ThemePalette {
  bg: string;
  bgGradient?: string;
  bgEnd?: string;
  surface: string;
  surfaceRaised: string;
  'surface-raised': string;
  border: string;
  text: string;
  textMuted: string;
  'text-muted': string;
  focusRing: string;
  'focus-ring': string;
}

export const THEME_TOKENS: Record<'child' | 'adultLight' | 'adultDark', ThemePalette> = {
  child: {
    bg: '24 100% 94%',
    bgEnd: '260 80% 95%',
    bgGradient: 'linear-gradient(165deg, hsl(24 100% 94%), hsl(260 80% 95%))',
    surface: '0 0% 100%',
    surfaceRaised: '30 100% 99%',
    'surface-raised': '30 100% 99%',
    border: '24 40% 88%',
    text: '230 25% 20%',
    textMuted: '230 12% 42%',
    'text-muted': '230 12% 42%',
    focusRing: '205 85% 45%',
    'focus-ring': '205 85% 45%',
  },
  adultLight: {
    bg: '220 20% 98%',
    surface: '0 0% 100%',
    surfaceRaised: '220 20% 99%',
    'surface-raised': '220 20% 99%',
    border: '220 15% 88%',
    text: '222 30% 12%',
    textMuted: '220 10% 40%',
    'text-muted': '220 10% 40%',
    focusRing: '178 60% 36%',
    'focus-ring': '178 60% 36%',
  },
  adultDark: {
    bg: '225 30% 8%',
    surface: '225 25% 12%',
    surfaceRaised: '225 22% 16%',
    'surface-raised': '225 22% 16%',
    border: '225 15% 22%',
    text: '220 20% 94%',
    textMuted: '220 10% 65%',
    'text-muted': '220 10% 65%',
    focusRing: '174 60% 52%',
    'focus-ring': '174 60% 52%',
  },
} as const;

export const TYPOGRAPHY_TOKENS = {
  fonts: {
    ui: 'Nunito',
    reading: 'Literata',
    mono: 'monospace',
  },
  maxFontScale: {
    child: 1.5,
    adult: 2.0,
  },
  child: {
    display: { fontSize: 40, lineHeight: 48, fontWeight: 800 },
    title: { fontSize: 28, lineHeight: 36, fontWeight: 800 },
    heading: { fontSize: 24, lineHeight: 32, fontWeight: 700 },
    body: { fontSize: 20, lineHeight: 28, fontWeight: 600 },
    label: { fontSize: 18, lineHeight: 24, fontWeight: 700 },
    caption: { fontSize: 16, lineHeight: 22, fontWeight: 600 },
  },
  adult: {
    display: { fontSize: 32, lineHeight: 40, fontWeight: 700 },
    title: { fontSize: 24, lineHeight: 32, fontWeight: 700 },
    heading: { fontSize: 20, lineHeight: 28, fontWeight: 700 },
    body: { fontSize: 15, lineHeight: 24, fontWeight: 400 },
    label: { fontSize: 13, lineHeight: 20, fontWeight: 600 },
    caption: { fontSize: 12, lineHeight: 16, fontWeight: 500 },
  },
  display: {
    child: { fontSize: 40, lineHeight: 48, fontWeight: 800 },
    adult: { fontSize: 32, lineHeight: 40, fontWeight: 700 },
  },
  title: {
    child: { fontSize: 28, lineHeight: 36, fontWeight: 800 },
    adult: { fontSize: 24, lineHeight: 32, fontWeight: 700 },
  },
  heading: {
    child: { fontSize: 24, lineHeight: 32, fontWeight: 700 },
    adult: { fontSize: 20, lineHeight: 28, fontWeight: 700 },
  },
  body: {
    child: { fontSize: 20, lineHeight: 28, fontWeight: 600 },
    adult: { fontSize: 15, lineHeight: 24, fontWeight: 400 },
  },
  label: {
    child: { fontSize: 18, lineHeight: 24, fontWeight: 700 },
    adult: { fontSize: 13, lineHeight: 20, fontWeight: 600 },
  },
  caption: {
    child: { fontSize: 16, lineHeight: 22, fontWeight: 600 },
    adult: { fontSize: 12, lineHeight: 16, fontWeight: 500 },
  },
} as const;

export const SPACING_SCALE = [0, 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80] as const;

export const RADIUS_TOKENS = {
  xs: 6,
  sm: 10,
  md: 14,
  lg: 20,
  xl: 28,
  pill: 999,
} as const;

export const TOUCH_TARGET_TOKENS = {
  childPrimaryMinPt: 96,
  childSecondaryMinPt: 64,
  childMinGapPt: 16,
  adultIosMinPt: 44,
  adultAndroidMinDp: 48,
  webMinCssPx: 24,
} as const;

export const MOTION_TOKENS = {
  'dur-instant': 100,
  'dur-fast': 150,
  'dur-base': 250,
  'dur-enter': 400,
  'dur-exit': 200,
  'dur-celebrate': 1200,
  'ease-standard': 'cubic-bezier(0.2, 0, 0, 1)',
  'ease-enter': 'cubic-bezier(0.05, 0.7, 0.1, 1)',
  'ease-exit': 'cubic-bezier(0.3, 0, 0.8, 0.15)',
  'spring-soft': { damping: 18, stiffness: 180, mass: 1 },
  'spring-bouncy': { damping: 10, stiffness: 220, mass: 0.8 },
  durInstant: 100,
  durFast: 150,
  durBase: 250,
  durEnter: 400,
  durExit: 200,
  durCelebrate: 1200,
  easeStandard: 'cubic-bezier(0.2, 0, 0, 1)',
  easeEnter: 'cubic-bezier(0.05, 0.7, 0.1, 1)',
  easeExit: 'cubic-bezier(0.3, 0, 0.8, 0.15)',
  springSoft: { damping: 18, stiffness: 180, mass: 1 },
  springBouncy: { damping: 10, stiffness: 220, mass: 0.8 },
  reducedMotionFadeMs: 150,
  maxFlashesPerSecond: 3,
} as const;

export type RgbColor = [number, number, number] & { r: number; g: number; b: number };

/**
 * Converts HSL values (h in [0, 360], s in [0, 100], l in [0, 100]) to RGB [0..255].
 * Returns a tuple [r, g, b] augmented with { r, g, b } properties.
 */
export function hslToRgb(h: number, s: number, l: number): RgbColor {
  const normH = ((h % 360) + 360) % 360;
  const normS = Math.max(0, Math.min(100, s)) / 100;
  const normL = Math.max(0, Math.min(100, l)) / 100;

  const chroma = (1 - Math.abs(2 * normL - 1)) * normS;
  const x = chroma * (1 - Math.abs(((normH / 60) % 2) - 1));
  const m = normL - chroma / 2;

  let rPrime = 0;
  let gPrime = 0;
  let bPrime = 0;

  if (normH >= 0 && normH < 60) {
    rPrime = chroma;
    gPrime = x;
    bPrime = 0;
  } else if (normH >= 60 && normH < 120) {
    rPrime = x;
    gPrime = chroma;
    bPrime = 0;
  } else if (normH >= 120 && normH < 180) {
    rPrime = 0;
    gPrime = chroma;
    bPrime = x;
  } else if (normH >= 180 && normH < 240) {
    rPrime = 0;
    gPrime = x;
    bPrime = chroma;
  } else if (normH >= 240 && normH < 300) {
    rPrime = x;
    gPrime = 0;
    bPrime = chroma;
  } else {
    rPrime = chroma;
    gPrime = 0;
    bPrime = x;
  }

  const r = Math.round((rPrime + m) * 255);
  const g = Math.round((gPrime + m) * 255);
  const b = Math.round((bPrime + m) * 255);

  return Object.assign([r, g, b] as [number, number, number], { r, g, b });
}

/**
 * Computes WCAG 2.x relative luminance from an RGB tuple [r, g, b] or { r, g, b } in 0..255.
 */
export function relativeLuminance(rgb: readonly [number, number, number] | { r: number; g: number; b: number }): number {
  const rawR = Array.isArray(rgb) ? rgb[0] : (rgb as { r: number; g: number; b: number }).r;
  const rawG = Array.isArray(rgb) ? rgb[1] : (rgb as { r: number; g: number; b: number }).g;
  const rawB = Array.isArray(rgb) ? rgb[2] : (rgb as { r: number; g: number; b: number }).b;

  const toLinear = (channel255: number): number => {
    const c = Math.max(0, Math.min(255, channel255)) / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };

  const rLin = toLinear(rawR);
  const gLin = toLinear(rawG);
  const bLin = toLinear(rawB);

  return 0.2126 * rLin + 0.7152 * gLin + 0.0722 * bLin;
}

export function parseHslTriplet(hslString: string): [number, number, number] {
  const match = hslString.match(/(\d+(?:\.\d+)?)\s*[, ]\s*(\d+(?:\.\d+)?)%\s*[, ]\s*(\d+(?:\.\d+)?)%/);
  if (!match) {
    throw new Error(`Invalid HSL token string: "${hslString}"`);
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/**
 * Computes WCAG 2.2 contrast ratio between two HSL strings (e.g. "230 25% 20%" and "0 0% 100%").
 */
export function computeContrastRatio(hslA: string, hslB: string): number {
  const [hA, sA, lA] = parseHslTriplet(hslA);
  const [hB, sB, lB] = parseHslTriplet(hslB);

  const lumA = relativeLuminance(hslToRgb(hA, sA, lA));
  const lumB = relativeLuminance(hslToRgb(hB, sB, lB));

  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);

  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

export interface ThemeContrastCheckResult {
  theme: 'child' | 'adultLight' | 'adultDark';
  foregroundToken: 'text' | 'text-muted';
  backgroundToken: 'bg' | 'surface' | 'surface-raised';
  foregroundHsl: string;
  backgroundHsl: string;
  ratio: number;
  passesAA: boolean;
}

/**
 * Verifies all pairs of `text` and `text-muted` on `bg`, `surface`, and `surface-raised`
 * across all 3 themes (`child`, `adultLight`, `adultDark`) achieve WCAG 2.2 AA (>= 4.5:1).
 */
export function verifyAllThemeContrasts(): {
  passed: boolean;
  minimumRatio: number;
  results: ThemeContrastCheckResult[];
} {
  const themeNames: Array<'child' | 'adultLight' | 'adultDark'> = ['child', 'adultLight', 'adultDark'];
  const fgTokens: Array<'text' | 'text-muted'> = ['text', 'text-muted'];
  const bgTokens: Array<'bg' | 'surface' | 'surface-raised'> = ['bg', 'surface', 'surface-raised'];

  const results: ThemeContrastCheckResult[] = [];
  let minimumRatio = Number.POSITIVE_INFINITY;

  for (const theme of themeNames) {
    const palette = THEME_TOKENS[theme];
    for (const fg of fgTokens) {
      for (const bg of bgTokens) {
        const foregroundHsl = palette[fg];
        const backgroundHsl = palette[bg];
        const ratio = computeContrastRatio(foregroundHsl, backgroundHsl);
        const passesAA = ratio >= 4.5;
        if (ratio < minimumRatio) {
          minimumRatio = ratio;
        }
        results.push({
          theme,
          foregroundToken: fg,
          backgroundToken: bg,
          foregroundHsl,
          backgroundHsl,
          ratio,
          passesAA,
        });
      }
    }
  }

  return {
    passed: results.every(item => item.passesAA),
    minimumRatio,
    results,
  };
}

/**
 * RecordButton Pure State Machine (`ui-spec.md` §4.2)
 */
export type RecordMachineStateStatus =
  | 'idle'
  | 'requesting'
  | 'permission-denied'
  | 'recording'
  | 'too-short'
  | 'uploading'
  | 'queued'
  | 'processing'
  | 'feedback'
  | 'tech-error';

export interface RecordMachineState {
  status: RecordMachineStateStatus;
  idempotencyKey: string | null;
  attemptId: string | null;
  rmsLevel: number;
  elapsedMs: number;
  feedbackCode: string | null;
  errorCode: string | null;
  reducedMotion: boolean;
}

export type RecordMachineEvent =
  | { type: 'PRESS_START'; idempotencyKey?: string; attemptId?: string | null }
  | { type: 'PERMISSION_GRANTED'; attemptId?: string | null }
  | { type: 'PERMISSION_DENIED' }
  | { type: 'AUDIO_RMS_UPDATE'; rmsLevel: number; elapsedMs: number }
  | { type: 'PRESS_STOP'; elapsedMs?: number }
  | { type: 'DISMISS_TOO_SHORT' }
  | { type: 'APP_BACKGROUNDED' }
  | { type: 'UPLOAD_SUCCEEDED'; attemptId?: string }
  | { type: 'JOB_PROCESSING'; attemptId?: string }
  | { type: 'JOB_COMPLETED'; feedbackCode: string; attemptId?: string }
  | { type: 'TECH_FAILURE'; errorCode: string; attemptId?: string }
  | { type: 'RETRY' }
  | { type: 'NEXT_EXERCISE' }
  | { type: 'RESET' }
  | { type: 'SET_REDUCED_MOTION'; reducedMotion: boolean };

export const RECORD_MIN_DURATION_MS = 400;
export const RECORD_MAX_DURATION_MS = 15000;

export function createInitialRecordMachineState(options?: { reducedMotion?: boolean }): RecordMachineState {
  return {
    status: 'idle',
    idempotencyKey: null,
    attemptId: null,
    rmsLevel: 0,
    elapsedMs: 0,
    feedbackCode: null,
    errorCode: null,
    reducedMotion: options?.reducedMotion ?? false,
  };
}

export const INITIAL_RECORD_MACHINE_STATE: RecordMachineState = createInitialRecordMachineState();

let fallbackIdempotencyCounter = 0;
function nextFallbackIdempotencyKey(): string {
  fallbackIdempotencyCounter += 1;
  return `idem-attempt-${fallbackIdempotencyCounter}`;
}

/**
 * Pure reducer for RecordButton state transitions (`ui-spec.md` §4.2).
 */
export function recordMachine(
  state: RecordMachineState = INITIAL_RECORD_MACHINE_STATE,
  event: RecordMachineEvent,
): RecordMachineState {
  switch (event.type) {
    case 'SET_REDUCED_MOTION': {
      return {
        ...state,
        reducedMotion: event.reducedMotion,
      };
    }

    case 'PRESS_START': {
      if (state.status !== 'idle') {
        return state;
      }
      const idempotencyKey = event.idempotencyKey ?? state.idempotencyKey ?? nextFallbackIdempotencyKey();
      return {
        ...state,
        status: 'requesting',
        idempotencyKey,
        attemptId: event.attemptId ?? state.attemptId ?? null,
        rmsLevel: 0,
        elapsedMs: 0,
        feedbackCode: null,
        errorCode: null,
      };
    }

    case 'PERMISSION_GRANTED': {
      if (state.status !== 'requesting') {
        return state;
      }
      return {
        ...state,
        status: 'recording',
        attemptId: event.attemptId ?? state.attemptId,
        rmsLevel: 0,
        elapsedMs: 0,
        errorCode: null,
      };
    }

    case 'PERMISSION_DENIED': {
      if (state.status !== 'requesting') {
        return state;
      }
      return {
        ...state,
        status: 'permission-denied',
        rmsLevel: 0,
        elapsedMs: 0,
        errorCode: 'MIC_PERMISSION_DENIED',
      };
    }

    case 'AUDIO_RMS_UPDATE': {
      if (state.status !== 'recording') {
        return state;
      }
      const clampedRms = Math.max(0, Math.min(1, event.rmsLevel));
      const elapsedMs = Math.max(0, event.elapsedMs);
      if (elapsedMs >= RECORD_MAX_DURATION_MS) {
        return {
          ...state,
          status: 'uploading',
          rmsLevel: 0,
          elapsedMs: RECORD_MAX_DURATION_MS,
        };
      }
      return {
        ...state,
        rmsLevel: clampedRms,
        elapsedMs,
      };
    }

    case 'PRESS_STOP': {
      if (state.status !== 'recording') {
        return state;
      }
      const elapsedMs = Math.max(0, event.elapsedMs ?? state.elapsedMs);
      if (elapsedMs < RECORD_MIN_DURATION_MS) {
        return {
          ...state,
          status: 'too-short',
          rmsLevel: 0,
          elapsedMs,
        };
      }
      return {
        ...state,
        status: 'uploading',
        rmsLevel: 0,
        elapsedMs: Math.min(elapsedMs, RECORD_MAX_DURATION_MS),
      };
    }

    case 'DISMISS_TOO_SHORT': {
      if (state.status !== 'too-short') {
        return state;
      }
      return {
        ...state,
        status: 'idle',
        rmsLevel: 0,
        elapsedMs: 0,
        errorCode: null,
      };
    }

    case 'APP_BACKGROUNDED': {
      if (state.status === 'requesting' || state.status === 'recording') {
        return {
          ...state,
          status: 'idle',
          idempotencyKey: null,
          attemptId: null,
          rmsLevel: 0,
          elapsedMs: 0,
          feedbackCode: null,
          errorCode: null,
        };
      }
      return state;
    }

    case 'UPLOAD_SUCCEEDED': {
      if (state.status !== 'uploading') {
        return state;
      }
      return {
        ...state,
        status: 'queued',
        attemptId: event.attemptId ?? state.attemptId,
        errorCode: null,
      };
    }

    case 'JOB_PROCESSING': {
      if (state.status !== 'queued') {
        return state;
      }
      return {
        ...state,
        status: 'processing',
        attemptId: event.attemptId ?? state.attemptId,
        errorCode: null,
      };
    }

    case 'JOB_COMPLETED': {
      if (state.status !== 'queued' && state.status !== 'processing') {
        return state;
      }
      return {
        ...state,
        status: 'feedback',
        attemptId: event.attemptId ?? state.attemptId,
        feedbackCode: event.feedbackCode,
        errorCode: null,
      };
    }

    case 'TECH_FAILURE': {
      if (state.status !== 'uploading' && state.status !== 'queued' && state.status !== 'processing') {
        return state;
      }
      return {
        ...state,
        status: 'tech-error',
        attemptId: event.attemptId ?? state.attemptId,
        errorCode: event.errorCode,
      };
    }

    case 'RETRY': {
      if (state.status !== 'tech-error') {
        return state;
      }
      return {
        ...state,
        status: 'uploading',
        // Preserve idempotencyKey and attemptId so retry never double-counts or charges child attempts
        idempotencyKey: state.idempotencyKey,
        attemptId: state.attemptId,
        errorCode: null,
      };
    }

    case 'NEXT_EXERCISE':
    case 'RESET': {
      return {
        status: 'idle',
        idempotencyKey: null,
        attemptId: null,
        rmsLevel: 0,
        elapsedMs: 0,
        feedbackCode: null,
        errorCode: null,
        reducedMotion: state.reducedMotion,
      };
    }

    default:
      return state;
  }
}

/**
 * Computes concentric wave ring scale during recording (`ui-spec.md` §4.2: radius = 1 + RMS * 0.35).
 */
export function computeRecordingRingScale(state: Pick<RecordMachineState, 'status' | 'rmsLevel' | 'reducedMotion'>): number {
  if (state.status !== 'recording' || state.reducedMotion) {
    return 1;
  }
  return Number((1 + Math.max(0, Math.min(1, state.rmsLevel)) * 0.35).toFixed(4));
}

/**
 * Child Feedback & Error Copy Mapper (`ui-spec.md` §2 & §5.3)
 */
export type MascotState = 'hello' | 'listening' | 'thinking' | 'happy' | 'ask-adult' | 'sleepy';

export type ChildFeedbackInputCode =
  | 'TARGET_MATCHED'
  | 'NOT_MATCHED'
  | 'NEEDS_REVIEW'
  | 'RETRY_CLEAN_AUDIO'
  | 'RECORD_AGAIN';

export interface ChildFeedbackView {
  text: string;
  message: string;
  mascot: MascotState;
  mascotState: MascotState;
  color: 'brand-mint' | 'state-review' | 'brand-sun' | 'state-tech';
  colorToken: 'brand-mint' | 'state-review' | 'brand-sun' | 'state-tech';
}

/**
 * Maps backend feedbackCode to the child-mode visual/copy state (`ui-spec.md` §5.3).
 * HARD INVARIANT: `TARGET_MATCHED` and `NOT_MATCHED` MUST return 100% identical text,
 * mascot state ("happy"), and color token ("brand-mint") so child UI never judges right/wrong.
 */
export function mapFeedbackToChildView(feedbackCode: ChildFeedbackInputCode): ChildFeedbackView {
  switch (feedbackCode) {
    case 'TARGET_MATCHED':
    case 'NOT_MATCHED':
      return {
        text: 'Mình đã nghe được rồi!',
        message: 'Mình đã nghe được rồi!',
        mascot: 'happy',
        mascotState: 'happy',
        color: 'brand-mint',
        colorToken: 'brand-mint',
      };

    case 'NEEDS_REVIEW':
      return {
        text: 'Người lớn xem giúp nhé',
        message: 'Người lớn xem giúp nhé',
        mascot: 'ask-adult',
        mascotState: 'ask-adult',
        color: 'state-review',
        colorToken: 'state-review',
      };

    case 'RETRY_CLEAN_AUDIO':
    case 'RECORD_AGAIN':
      return {
        text: 'Mình nói to hơn chút nhé',
        message: 'Mình nói to hơn chút nhé',
        mascot: 'listening',
        mascotState: 'listening',
        color: 'brand-sun',
        colorToken: 'brand-sun',
      };
  }
}

export const ERROR_CODE_VIETNAMESE_MESSAGES: Record<string, string> = {
  RATE_LIMITED: 'Bạn thao tác hơi nhanh. Vui lòng đợi vài phút rồi thử lại nhé.',
  ACCOUNT_LOCKED: 'Tài khoản đang tạm khóa để bảo vệ an toàn. Vui lòng liên hệ quản trị viên.',
  REFRESH_REUSED: 'Phiên đăng nhập không còn hợp lệ. Vui lòng đăng nhập lại.',
  TOTP_REQUIRED: 'Vui lòng nhập mã xác thực hai bước từ ứng dụng bảo mật.',
  TOTP_INVALID: 'Mã xác thực hai bước chưa khớp. Vui lòng kiểm tra và nhập lại.',
  INVITATION_EXPIRED: 'Mã mời đã hết hạn hiệu lực. Vui lòng tạo mã mời mới.',
  INVITATION_USED: 'Mã mời này đã được sử dụng trước đó.',
  RESET_CODE_EXPIRED: 'Mã đặt lại mật khẩu đã hết hạn. Vui lòng yêu cầu mã mới từ quản trị viên.',
  RESET_CODE_USED: 'Mã đặt lại mật khẩu này đã được sử dụng.',
  AUDIO_INTERRUPTED: 'Thiết bị vừa ngắt thu âm. Bản ghi tạm đã được hủy, mình thử lại nhé.',
  APP_BACKGROUNDED: 'Ứng dụng đã tạm dừng thu âm khi chuyển sang nền. Nhấn nút để bắt đầu lại nhé.',
  AUDIO_FOCUS_LOST: 'Ứng dụng tạm dừng thu âm do có thông báo khác. Đóng hộp thoại và thử lại nhé.',
  MIC_PERMISSION_DENIED: 'Micro chưa được cấp quyền. Người lớn mở Cài đặt thiết bị để bật quyền micro nhé.',
  NETWORK_ERROR: 'Mạng đang chậm, mình thử lại nhé.',
  NETWORK_UNAVAILABLE: 'Mạng đang chậm, mình thử lại nhé.',
  RECORDING_DISCARDED: 'Bản ghi tạm đã được dọn sạch khi gián đoạn. Mình bắt đầu lại khi sẵn sàng nhé.',
  LOCAL_CLEANUP_FAILED: 'Chưa xác minh dọn bản ghi tạm. Vui lòng đóng và mở lại ứng dụng.',
  INVALID_CREDENTIALS: 'Email hoặc mật khẩu chưa khớp.',
  ACCOUNT_EXISTS: 'Tài khoản này đã được đăng ký. Vui lòng chuyển sang đăng nhập.',
  INVALID_INPUT: 'Thông tin nhập chưa hợp lệ. Mật khẩu cần tối thiểu 12 ký tự.',
  CONSENT_REQUIRED: 'Trạng thái đồng ý của người giám hộ đã thay đổi. Vui lòng tải lại hồ sơ.',
  SESSION_CLOSED: 'Phiên luyện đã khép lại. Nhấn bắt đầu để mở phiên mới nhé.',
  SESSION_BUSY: 'Đang có lượt luyện chờ xử lý. Vui lòng đợi kết quả hoặc hủy phiên hiện tại.',
  RESULT_PENDING: 'Chích đang nghĩ một chút, kết quả sẽ hiển thị ngay khi xử lý xong.',
  ATTEMPTS_EXHAUSTED: 'Phiên này đã đủ số lượt luyện. Mình chuyển sang bài tiếp theo hoặc kết thúc phiên nhé.',
  RESERVATION_CLOSED: 'Lượt chờ thu âm đã hết thời gian. Bạn có thể nhấn thu âm lượt mới.',
  EXERCISE_UNAVAILABLE: 'Bài luyện không còn khả dụng cho hồ sơ này. Vui lòng tải lại danh sách bài.',
  SPECIALIST_USE_WEB: 'Ứng dụng di động dành cho phụ huynh và bé. Chuyên viên vui lòng dùng cổng web.',
  TECHNICAL_ERROR: 'Hệ thống đang bận một chút, mình thử lại nhé.',
};

export function mapErrorCodeToVietnameseMessage(errorCode: string): string {
  return (
    ERROR_CODE_VIETNAMESE_MESSAGES[errorCode] ??
    'Hệ thống đang bận một chút, mình thử lại nhé.'
  );
}

/**
 * Forbidden Words Scanner (`ui-spec.md` §2)
 */
export interface ForbiddenTermRule {
  label: string;
  pattern: RegExp;
}

export const FORBIDDEN_UI_RULES: readonly ForbiddenTermRule[] = [
  { label: 'điểm phát âm', pattern: /(?<![\p{L}\p{N}\p{M}])điểm[\s-]*phát[\s-]*âm(?![\p{L}\p{N}\p{M}])/iu },
  {
    label: '% phát âm',
    pattern:
      /%\s?phát[\s-]*âm|phần[\s-]*trăm[\s-]*phát[\s-]*âm|phát[\s-]*âm(?:\s(?:đúng|chuẩn|đạt|là))?(?:\s?:)?(?:\s?\d+(?:[.,]\d+)?)?\s?%/iu,
  },
  {
    label: 'chính xác %',
    pattern:
      /chính[\s-]*xác(?:\s(?:đạt|là))?(?:\s?:)?\s?\d+(?:[.,]\d+)?\s?%|\d+(?:[.,]\d+)?\s?%\s?chính[\s-]*xác|\d+(?:[.,]\d+)?\s?(?:%|phần[\s-]*trăm)\s?(?:đúng|chuẩn)/iu,
  },
  { label: 'chẩn đoán', pattern: /(?<![\p{L}\p{N}\p{M}])chẩn[\s-]*đoán(?![\p{L}\p{N}\p{M}])/iu },
  { label: 'điều trị', pattern: /(?<![\p{L}\p{N}\p{M}])điều[\s-]*trị(?![\p{L}\p{N}\p{M}])/iu },
  { label: 'trị liệu', pattern: /(?<![\p{L}\p{N}\p{M}])trị[\s-]*liệu(?![\p{L}\p{N}\p{M}])/iu },
  { label: 'chấm điểm phát âm', pattern: /(?<![\p{L}\p{N}\p{M}])chấm[\s-]*điểm[\s-]*phát[\s-]*âm(?![\p{L}\p{N}\p{M}])/iu },
  { label: 'rối loạn', pattern: /(?<![\p{L}\p{N}\p{M}])rối[\s-]*loạn(?![\p{L}\p{N}\p{M}])/iu },
  { label: 'bệnh', pattern: /(?<![\p{L}\p{N}\p{M}])bệnh(?![\p{L}\p{N}\p{M}])/iu },
  { label: 'giỏi hơn bạn', pattern: /(?<![\p{L}\p{N}\p{M}])giỏi[\s-]*hơn[\s-]*bạn(?![\p{L}\p{N}\p{M}])/iu },
  { label: 'thua cuộc', pattern: /(?<![\p{L}\p{N}\p{M}])thua[\s-]*cuộc(?![\p{L}\p{N}\p{M}])/iu },
  { label: 'phát âm sai', pattern: /(?<![\p{L}\p{N}\p{M}])phát[\s-]*âm[\s-]*sai(?![\p{L}\p{N}\p{M}])/iu },
  { label: 'nói sai', pattern: /(?<![\p{L}\p{N}\p{M}])nói[\s-]*sai(?![\p{L}\p{N}\p{M}])/iu },
  { label: 'yếu kém', pattern: /(?<![\p{L}\p{N}\p{M}])yếu[\s-]*kém(?![\p{L}\p{N}\p{M}])/iu },
] as const;

export const FORBIDDEN_CHILD_SURFACE_RULES: readonly ForbiddenTermRule[] = [
  ...FORBIDDEN_UI_RULES,
  {
    label: '%',
    pattern:
      /(?:(?<!['"`])\b\d+(?:[.,]\d+)?\s*%(?!['"`])|(?<![)\w])%(?=\s*\p{L})|(?<=\p{L}\s*)%(?!['"`]))/iu,
  },
  { label: 'F1', pattern: /(?<![\p{L}\p{N}\p{M}])f1(?![\p{L}\p{N}\p{M}])/iu },
  { label: 'GOP', pattern: /(?<![\p{L}\p{N}\p{M}])gop(?![\p{L}\p{N}\p{M}])/iu },
  { label: 'sai', pattern: /(?<![\p{L}\p{N}\p{M}])sai(?![\p{L}\p{N}\p{M}])/iu },
  { label: 'lỗi', pattern: /(?<!xin\s)(?<![\p{L}\p{N}\p{M}])lỗi(?![\p{L}\p{N}\p{M}])/iu },
  { label: 'kém', pattern: /(?<![\p{L}\p{N}\p{M}])kém(?![\p{L}\p{N}\p{M}])/iu },
  { label: 'yếu', pattern: /(?<![\p{L}\p{N}\p{M}])yếu(?![\p{L}\p{N}\p{M}])/iu },
  { label: 'thua', pattern: /(?<![\p{L}\p{N}\p{M}])thua(?![\p{L}\p{N}\p{M}])/iu },
  {
    label: 'chuẩn',
    pattern:
      /(?<![\p{L}\p{N}\p{M}])(?:(?:phát\s*âm|đọc|nói|giọng|âm|xếp)\s+chuẩn|(?<!(?:hiệu|độ)\s)chuẩn\s+(?:phát\s*âm|giọng))(?![\p{L}\p{N}\p{M}])/iu,
  },
  {
    label: 'emoji',
    pattern: /\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|\u20E3/u,
  },
] as const;

const UI_SCAN_HOMOGLYPH_MAP: Readonly<Record<string, string>> = {
  '\u0131': 'i',
  а: 'a', е: 'e', і: 'i', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x',
  м: 'm', н: 'n', к: 'k', т: 't', в: 'b', ј: 'j', ѕ: 's', ս: 'u',
  ӏ: 'l', Ӏ: 'I', ԁ: 'đ', Ԁ: 'Đ', ð: 'đ', Ð: 'Đ', ү: 'y', Ү: 'Y',
  ɑ: 'a', ɡ: 'g', ɩ: 'i', ɴ: 'n', ʀ: 'r', ʏ: 'y', ʙ: 'b', ʜ: 'h', ʟ: 'l',
  ᴀ: 'a', ᴄ: 'c', ᴅ: 'd', ᴇ: 'e', ꜰ: 'f', ɢ: 'g', ɪ: 'i', ᴊ: 'j', ᴋ: 'k',
  ᴍ: 'm', ᴏ: 'o', ᴘ: 'p', ᴛ: 't', ᴜ: 'u', ᴠ: 'v', ᴡ: 'w', ᴢ: 'z',
  α: 'a', β: 'b', ε: 'e', ζ: 'z', η: 'h', ι: 'i', κ: 'k', μ: 'm',
  ν: 'n', ο: 'o', ρ: 'p', ς: 's', σ: 's', τ: 't', υ: 'y', χ: 'x', ω: 'o',
  ա: 'a', ե: 'e', ի: 'i', հ: 'h', կ: 'k', մ: 'm', ն: 'n', ո: 'n', օ: 'o', պ: 'p', տ: 't', ց: 'c', ք: 'q',
  А: 'A', Е: 'E', І: 'I', О: 'O', Р: 'P', С: 'C', У: 'Y', Х: 'X',
  М: 'M', Н: 'N', К: 'K', Т: 'T', В: 'B', Ј: 'J', Ѕ: 'S',
  Α: 'A', Β: 'B', Ε: 'E', Ζ: 'Z', Η: 'H', Ι: 'I', Κ: 'K', Μ: 'M',
  Ν: 'N', Ο: 'O', Ρ: 'P', Τ: 'T', Υ: 'Y', Χ: 'X',
};
const UI_SCAN_HOMOGLYPH_RE = new RegExp(
  `[${Object.keys(UI_SCAN_HOMOGLYPH_MAP).join('')}]`,
  'g',
);
const UI_SCAN_AMBIGUOUS_UY_RE = /[\u0443\u0423\u03C5\u03A5\u04AF\u04AE]/g;
const INVISIBLE_FORMAT_CHARS_RE =
  /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\u3164\uFE00-\uFE0F\uFEFF\uFFA0\p{Cf}\p{Variation_Selector}]+/gu;

/**
 * Strips invisible Unicode format, zero-width, directional bidi, variation-selector,
 * filler, and soft-hyphen characters (`\u200B..\u200F`, `\u202A..\u202E`, `\u2060..\u206F`,
 * `\uFEFF`, `\u00AD`) so split tokens cannot bypass UI or child-surface guardrails (`0` `node:*` imports).
 */
export function stripInvisibleFormatChars(value: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    return '';
  }
  return stripUnicodeFormatChars(value).replace(INVISIBLE_FORMAT_CHARS_RE, '');
}

export function normalizeTextForForbiddenScan(text: string): string {
  const preStripped = stripInvisibleFormatChars(text);
  return stripInvisibleFormatChars(preStripped.normalize('NFKD'))
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(UI_SCAN_HOMOGLYPH_RE, ch => UI_SCAN_HOMOGLYPH_MAP[ch] ?? ch)
    .normalize('NFC')
    .replace(/[％﹪٪]/g, '%')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildForbiddenScanCandidates(text: string): readonly string[] {
  const cleaned = stripInvisibleFormatChars(text);
  const primary = normalizeTextForForbiddenScan(cleaned);
  if (!UI_SCAN_AMBIGUOUS_UY_RE.test(cleaned)) {
    UI_SCAN_AMBIGUOUS_UY_RE.lastIndex = 0;
    return [primary];
  }
  UI_SCAN_AMBIGUOUS_UY_RE.lastIndex = 0;
  const altU = normalizeTextForForbiddenScan(
    cleaned.replace(UI_SCAN_AMBIGUOUS_UY_RE, ch =>
      ch === '\u0423' || ch === '\u03A5' || ch === '\u04AE' ? 'U' : 'u',
    ),
  );
  return altU === primary ? [primary] : [primary, altU];
}

/**
 * Scans any UI copy, notification text, or AI output for forbidden clinical/scoring/shaming terms.
 * Returns an array of matched forbidden rule labels.
 */
export function scanTextForForbiddenUiTerms(text: string): string[] {
  const candidates = buildForbiddenScanCandidates(stripInvisibleFormatChars(text));
  const violations: string[] = [];

  for (const rule of FORBIDDEN_UI_RULES) {
    if (candidates.some(candidate => rule.pattern.test(candidate))) {
      violations.push(rule.label);
    }
  }

  return violations;
}

/**
 * Stricter scanner for child-facing surfaces (`ChildPracticeView`, `SpeechGamesHub`, Mobile `PracticePanel`),
 * enforcing `ui-spec.md` §2 standalone word bans (`sai`, `kém`, `yếu`, `thua`, `%`, `F1`, `GOP`).
 */
export function scanChildSurfaceTextForForbiddenTerms(text: string): string[] {
  const candidates = buildForbiddenScanCandidates(stripInvisibleFormatChars(text));
  const violations: string[] = [];

  for (const rule of FORBIDDEN_CHILD_SURFACE_RULES) {
    if (candidates.some(candidate => rule.pattern.test(candidate))) {
      violations.push(rule.label);
    }
  }

  return violations;
}

/**
 * Weekly Summary Template (`B1`) & AI-06 Output Validator
 */
export interface DeterministicWeeklySummaryInput {
  scheduledSessions: number | null;
  completedSessions: number;
  eligibleObservations: number;
  matchedObservations: number;
  windowDays: number;
  timezone: string;
  ruleVersion: string;
}

export function buildDeterministicWeeklySummary(input: DeterministicWeeklySummaryInput): string {
  if (input.eligibleObservations === 0 && input.completedSessions === 0) {
    return 'Chưa đủ dữ liệu trong kỳ báo cáo này.';
  }

  const scheduleSegment =
    input.scheduledSessions === null
      ? `${input.completedSessions} phiên hoàn thành (chưa đặt lịch cố định)`
      : `${input.completedSessions}/${input.scheduledSessions} phiên hoàn thành theo lịch`;

  return (
    `Tóm tắt ${input.windowDays} ngày (${input.timezone}): ` +
    `ghi nhận ${scheduleSegment}, ` +
    `${input.matchedObservations}/${input.eligibleObservations} quan sát khớp mục tiêu trên tổng số quan sát hợp lệ ` +
    `(quy tắc ${input.ruleVersion}). Số liệu phản ánh quan sát luyện tập cùng người lớn đồng hành.`
  );
}

/**
 * Validates AI-06 weekly summary text:
 * (1) Must contain 0 forbidden UI terms (`scanTextForForbiddenUiTerms`).
 * (2) Every standalone number in `summaryText` must belong to `inputNumbers` (prevents LLM hallucinated metrics).
 */
export function validateAiWeeklySummary(
  summaryText: string,
  inputNumbers: number[],
): { valid: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const normalized = stripUnicodeFormatChars(summaryText)
    .replace(/\u034F/g, '')
    .normalize('NFKC')
    .trim();

  if (!normalized) {
    return { valid: false, reasons: ['EMPTY_SUMMARY'] };
  }

  if (/[%％﹪٪]/.test(normalized) || /(?<![\p{L}\p{N}\p{M}])phần[\s-]*trăm(?![\p{L}\p{N}\p{M}])/iu.test(normalized)) {
    reasons.push('FORBIDDEN_PERCENT_SYMBOL');
  }

  const forbidden = scanTextForForbiddenUiTerms(normalized);
  for (const term of forbidden) {
    reasons.push(`FORBIDDEN_TERM:${term}`);
  }

  const allowedSet = new Set(inputNumbers.map(n => Number(n)));
  // Extract signed/unsigned standalone numbers while skipping version suffixes like "v1" in "progress-effective-v1"
  const numberMatches =
    normalized.match(/(?<![\p{L}\p{N}_])-\d+(?:[.,]\d+)?|(?<![\p{L}\p{N}_-])\d+(?:[.,]\d+)?/gu) ?? [];
  for (const rawNum of numberMatches) {
    const parsed = Number(rawNum.replace(',', '.'));
    if (!allowedSet.has(parsed)) {
      reasons.push(`UNVERIFIED_NUMBER:${rawNum}`);
    }
  }

  return {
    valid: reasons.length === 0,
    reasons,
  };
}

/**
 * ParentGate Challenge Generator & Lockout State (`ui-spec.md` §4.8)
 */
const VIETNAMESE_DIGITS = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'] as const;

export function numberToVietnameseWords(n: number): string {
  const value = Math.trunc(n);
  if (value < 10 || value > 99) {
    return String(value);
  }
  const tens = Math.floor(value / 10);
  const units = value % 10;

  if (tens === 1) {
    if (units === 0) return 'mười';
    if (units === 5) return 'mười lăm';
    return `mười ${VIETNAMESE_DIGITS[units]}`;
  }

  const tensWord = `${VIETNAMESE_DIGITS[tens]} mươi`;
  if (units === 0) return tensWord;
  if (units === 1) return `${tensWord} mốt`;
  if (units === 4) return `${tensWord} tư`;
  if (units === 5) return `${tensWord} lăm`;
  return `${tensWord} ${VIETNAMESE_DIGITS[units]}`;
}

export interface ParentGateChallenge {
  left: number;
  right: number;
  answer: number;
  expressionText: string;
  wordPrompt: string;
  instructionText: string;
  holdDurationMs: 3000;
  maxFailedAttempts: 3;
  lockoutDurationMs: 30000;
  failedAttempts: number;
  lockedUntilMs: number | null;
}

export function createParentGateChallenge(seed?: number): ParentGateChallenge {
  let left: number;
  let right: number;

  if (typeof seed === 'number' && Number.isFinite(seed)) {
    const normalizedSeed = Math.abs(Math.trunc(seed));
    left = 10 + ((normalizedSeed * 17 + 4) % 40); // 10..49
    right = 10 + ((normalizedSeed * 31 + 17) % 40); // 10..49
  } else {
    left = 10 + Math.floor(Math.random() * 40);
    right = 10 + Math.floor(Math.random() * 40);
  }

  const answer = left + right;
  const leftWords = numberToVietnameseWords(left);
  const rightWords = numberToVietnameseWords(right);

  return {
    left,
    right,
    answer,
    expressionText: `${left} + ${right}`,
    wordPrompt: `${leftWords} cộng ${rightWords} bằng bao nhiêu?`,
    instructionText: 'Người lớn: giữ nút 3 giây và nhập kết quả phép tính bằng chữ bên dưới',
    holdDurationMs: 3000,
    maxFailedAttempts: 3,
    lockoutDurationMs: 30000,
    failedAttempts: 0,
    lockedUntilMs: null,
  };
}

export function verifyParentGateAttempt(
  challenge: ParentGateChallenge,
  submittedAnswer: number,
  nowMs: number = Date.now(),
): ParentGateChallenge & { passed: boolean; isLocked: boolean } {
  if (challenge.lockedUntilMs !== null && nowMs < challenge.lockedUntilMs) {
    return {
      ...challenge,
      passed: false,
      isLocked: true,
    };
  }

  const activeChallenge: ParentGateChallenge =
    challenge.lockedUntilMs !== null && nowMs >= challenge.lockedUntilMs
      ? { ...challenge, failedAttempts: 0, lockedUntilMs: null }
      : challenge;

  if (submittedAnswer === activeChallenge.answer) {
    return {
      ...activeChallenge,
      failedAttempts: 0,
      lockedUntilMs: null,
      passed: true,
      isLocked: false,
    };
  }

  const nextFailedAttempts = activeChallenge.failedAttempts + 1;
  const shouldLock = nextFailedAttempts >= activeChallenge.maxFailedAttempts;
  const lockedUntilMs = shouldLock ? nowMs + activeChallenge.lockoutDurationMs : null;

  return {
    ...activeChallenge,
    failedAttempts: nextFailedAttempts,
    lockedUntilMs,
    passed: false,
    isLocked: shouldLock,
  };
}

/**
 * Shared Content Approval Media & Provenance Rules (`B-01`, `B-02`, `ST-05`, `ST-09`).
 * Single source of truth for metadata-level approval checks across backend and Content Studio UI.
 */
export type ContentApprovalReasonCode =
  | 'INVALID_INTERACTION_MODE'
  | 'MISSING_MEDIA_LICENSE'
  | 'UNAPPROVED_MEDIA_SOURCE'
  | 'SYNTHETIC_AUDIO_PLACEHOLDER'
  | 'UNAPPROVED_AUDIO_SOURCE'
  | 'DEDICATED_FIXTURE_TARGET_MISMATCH'
  | 'PLACEHOLDER_TOPIC_ICON'
  | 'MISSING_MODEL_AUDIO'
  | 'MISSING_PROMPT_IMAGE'
  | 'MISSING_ASSET_ON_DISK'
  | 'UNSUPPORTED_MEDIA';

const REVIEWED_MEDIA_SOURCES = new Set([
  'HUMAN_RECORDED',
  'CURATED_CC0',
  'INTERNAL_SVG_FIXTURE',
  'VERIFIED_VI_STUDIO_V30',
  '4D_STUDIO_DIORAMA_V30',
]);
const REVIEWED_AUDIO_SOURCES = new Set([
  'HUMAN_RECORDED',
  'CURATED_CC0',
  'VERIFIED_VI_STUDIO_V30',
]);

/**
 * Manifest of single-concept SVG fixtures bundled in `apps/web/public` that depict
 * one specific Vietnamese lexical concept and must not be reused as generic placeholders.
 */
const SINGLE_CONCEPT_ASSET_TARGETS: Readonly<Record<string, ReadonlySet<string>>> = {
  '/cat.svg': new Set(['con mèo', 'mèo', 'chú mèo']),
};

export const CANONICAL_IMAGE_ASSET_PATH =
  /^\/(?:(?!\.+(?:\/|$))[A-Za-z0-9._-]+\/)*(?!\.+$)[A-Za-z0-9._-]+\.(?:svg|png|jpg|jpeg|webp)$/i;
export const CANONICAL_AUDIO_ASSET_PATH =
  /^\/(?:(?!\.+(?:\/|$))[A-Za-z0-9._-]+\/)*(?!\.+$)[A-Za-z0-9._-]+\.(?:wav|webm|m4a|mp4|ogg)$/i;
export const CANONICAL_PUBLIC_ASSET_PATH =
  /^\/(?:(?!\.+(?:\/|$))[A-Za-z0-9._-]+\/)*(?!\.+$)[A-Za-z0-9._-]+\.(?:svg|png|jpg|jpeg|webp|wav|webm|m4a|mp4|ogg)$/i;

export function collapseRelativeAssetSegments(rawPath: string): string {
  const segments = rawPath.replace(/\\/g, '/').split('/');
  const resolved: string[] = [];
  for (const segment of segments) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      resolved.pop();
      continue;
    }
    resolved.push(segment);
  }
  return '/' + resolved.join('/');
}

/**
 * Validates and normalizes a public asset URL path (returning `null` on traversal,
 * non-leading `/`, query/hash fragments, or unsupported extension).
 */
export function canonicalizePublicAssetPath(rawPath: string | null | undefined): string | null {
  if (typeof rawPath !== 'string') return null;
  const trimmed = rawPath.trim();
  if (!trimmed || !CANONICAL_PUBLIC_ASSET_PATH.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export function isMismatchedSingleConceptFixture(
  assetPath: string | null | undefined,
  targetText: string,
): boolean {
  if (!assetPath) return false;
  const collapsed = collapseRelativeAssetSegments(assetPath);
  const dedicatedTargets = SINGLE_CONCEPT_ASSET_TARGETS[collapsed];
  if (!dedicatedTargets) return false;
  const normalizedTarget = normalizeVietnameseText(targetText).toLocaleLowerCase('vi-VN');
  return !dedicatedTargets.has(normalizedTarget);
}

export interface ContentMediaMetadataInput {
  interactionMode: string;
  targetText: string;
  modelAudio?: string | null;
  promptImage?: string | null;
  mediaSource?: string | null;
  mediaLicense?: string | null;
  requireProvenance?: boolean;
}

export interface ContentMediaMetadataAssessment {
  hasValidImage: boolean;
  hasValidAudio: boolean;
  canApprove: boolean;
  reasonCode: ContentApprovalReasonCode | null;
  reasonMessage: string | null;
}

export function assessContentMediaMetadata(
  input: ContentMediaMetadataInput,
): ContentMediaMetadataAssessment {
  const rawImage = typeof input.promptImage === 'string' && input.promptImage !== '' ? input.promptImage : null;
  const rawAudio = typeof input.modelAudio === 'string' && input.modelAudio !== '' ? input.modelAudio : null;
  const collapsedImage = rawImage ? collapseRelativeAssetSegments(rawImage) : null;
  const collapsedAudio = rawAudio ? collapseRelativeAssetSegments(rawAudio) : null;
  const isCanonicalImagePath = Boolean(rawImage && CANONICAL_IMAGE_ASSET_PATH.test(rawImage));
  const isCanonicalAudioPath = Boolean(rawAudio && CANONICAL_AUDIO_ASSET_PATH.test(rawAudio));

  const isMismatchedDedicatedFixture = isMismatchedSingleConceptFixture(rawImage, input.targetText);
  const isTopicPlaceholder = Boolean(
    (input.interactionMode === 'PICTURE_NAMING' || input.interactionMode === 'CHOICE_SPEAK') &&
    collapsedImage?.startsWith('/illustrations/topics/'),
  );
  const isSyntheticAudioPlaceholder = collapsedAudio === '/model-cat.wav';

  const hasValidImage = Boolean(
    isCanonicalImagePath &&
    !isTopicPlaceholder &&
    !isMismatchedDedicatedFixture,
  );
  const hasValidAudio = Boolean(
    isCanonicalAudioPath &&
    !isSyntheticAudioPlaceholder,
  );

  if (
    input.interactionMode !== 'PICTURE_NAMING' &&
    input.interactionMode !== 'LISTEN_REPEAT' &&
    input.interactionMode !== 'CHOICE_SPEAK'
  ) {
    return {
      hasValidImage,
      hasValidAudio,
      canApprove: false,
      reasonCode: 'INVALID_INTERACTION_MODE',
      reasonMessage: 'Chế độ tương tác không hợp lệ.',
    };
  }

  const checkProvenance = input.requireProvenance ?? true;

  if (checkProvenance) {
    if (!input.mediaLicense || input.mediaLicense.trim().length < 3) {
      return {
        hasValidImage,
        hasValidAudio,
        canApprove: false,
        reasonCode: 'MISSING_MEDIA_LICENSE',
        reasonMessage: 'Thiếu thông tin bản quyền media (mediaLicense).',
      };
    }
    if (!input.mediaSource || !REVIEWED_MEDIA_SOURCES.has(input.mediaSource)) {
      return {
        hasValidImage,
        hasValidAudio,
        canApprove: false,
        reasonCode: 'UNAPPROVED_MEDIA_SOURCE',
        reasonMessage: 'Nguồn media chưa được kiểm chứng (không duyệt SYNTHETIC_TTS hoặc nguồn rỗng).',
      };
    }
  }

  if (isSyntheticAudioPlaceholder) {
    return {
      hasValidImage,
      hasValidAudio: false,
      canApprove: false,
      reasonCode: 'SYNTHETIC_AUDIO_PLACEHOLDER',
      reasonMessage: 'Không duyệt tệp âm thanh sine mẫu (/model-cat.wav) làm giọng đọc cho trẻ.',
    };
  }

  if (
    checkProvenance &&
    (input.interactionMode === 'LISTEN_REPEAT' || Boolean(rawAudio)) &&
    (!input.mediaSource || !REVIEWED_AUDIO_SOURCES.has(input.mediaSource))
  ) {
    return {
      hasValidImage,
      hasValidAudio: false,
      canApprove: false,
      reasonCode: 'UNAPPROVED_AUDIO_SOURCE',
      reasonMessage: 'Bài có âm thanh mẫu bắt buộc dùng nguồn giọng người thật (HUMAN_RECORDED hoặc CURATED_CC0).',
    };
  }

  if (isMismatchedDedicatedFixture) {
    return {
      hasValidImage: false,
      hasValidAudio,
      canApprove: false,
      reasonCode: 'DEDICATED_FIXTURE_TARGET_MISMATCH',
      reasonMessage: 'Tranh minh họa mẫu (/cat.svg) không khớp với từ mục tiêu của bài.',
    };
  }

  if (isTopicPlaceholder) {
    return {
      hasValidImage: false,
      hasValidAudio,
      canApprove: false,
      reasonCode: 'PLACEHOLDER_TOPIC_ICON',
      reasonMessage: 'Thiếu tranh minh họa riêng cho mục tiêu (PICTURE_NAMING không dùng icon chủ đề chung).',
    };
  }

  if ((rawImage !== null && !isCanonicalImagePath) || (rawAudio !== null && !isCanonicalAudioPath)) {
    return {
      hasValidImage,
      hasValidAudio,
      canApprove: false,
      reasonCode: 'UNSUPPORTED_MEDIA',
      reasonMessage: 'Đường dẫn hoặc định dạng tệp media không hợp lệ.',
    };
  }

  if (input.interactionMode === 'LISTEN_REPEAT') {
    if (!hasValidAudio) {
      return {
        hasValidImage,
        hasValidAudio,
        canApprove: false,
        reasonCode: 'MISSING_MODEL_AUDIO',
        reasonMessage: 'Thiếu âm thanh mẫu giọng người thật (LISTEN_REPEAT bắt buộc có modelAudio hợp lệ).',
      };
    }
    return { hasValidImage, hasValidAudio, canApprove: true, reasonCode: null, reasonMessage: null };
  }

  if (!hasValidImage) {
    return {
      hasValidImage,
      hasValidAudio,
      canApprove: false,
      reasonCode: 'MISSING_PROMPT_IMAGE',
      reasonMessage: 'Thiếu tranh minh họa riêng cho mục tiêu (PICTURE_NAMING không dùng icon chủ đề chung).',
    };
  }

  return { hasValidImage, hasValidAudio, canApprove: true, reasonCode: null, reasonMessage: null };
}

/**
 * In-memory Mic Preflight Level Guidance (`I-01` — Speech Prompt Phase 1A).
 * Strictly describes device input signal level; never grades pronunciation or child speech.
 */
export type MicPreflightState = 'IDLE' | 'TOO_QUIET' | 'READY' | 'TOO_LOUD';

export interface MicPreflightAssessment {
  state: MicPreflightState;
  label: string;
  hint: string;
}

export function assessMicPreflightLevel(rms: number, peakOrClippingRatio = 0): MicPreflightAssessment {
  if (!Number.isFinite(rms) || rms <= 0.0005) {
    return {
      state: 'IDLE',
      label: 'Mic đã mở',
      hint: 'Thử nói một tiếng ngắn để kiểm tra vị trí micro trên thiết bị.',
    };
  }
  if (peakOrClippingRatio >= 0.02 || rms >= 0.35) {
    return {
      state: 'TOO_LOUD',
      label: 'Âm đầu vào hơi lớn',
      hint: 'Đặt thiết bị xa miệng hơn một chút để âm thanh không bị rè.',
    };
  }
  if (rms < 0.008) {
    return {
      state: 'TOO_QUIET',
      label: 'Âm đầu vào hơi nhỏ',
      hint: 'Đặt thiết bị gần hơn một chút hoặc kiểm tra lỗ thu micro không bị che.',
    };
  }
  return {
    state: 'READY',
    label: 'Tín hiệu micro ổn định',
    hint: 'Thiết bị thu âm rõ ràng. Có thể bắt đầu lượt luyện tập.',
  };
}

/**
 * Vietnamese Cybersecurity & Personal Data Protection Compliance Specification
 * (aligned with `mhfed/vn-law-check` reference catalog & ADR 0009):
 * - Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15 (hiệu lực 01/01/2026, Điều 24 bảo vệ dữ liệu trẻ em)
 * - Nghị định 356/2025/NĐ-CP quy định chi tiết Luật Bảo vệ dữ liệu cá nhân (thay thế Nghị định 13/2023/NĐ-CP)
 * - Luật Trẻ em số 102/2016/QH13 (Điều 21, Điều 54) & Nghị định 56/2017/NĐ-CP
 * - Luật An ninh mạng số 24/2018/QH14 & Nghị định 53/2022/NĐ-CP
 */
export interface VnStatuteReference {
  code: string;
  titleVi: string;
  effectiveFrom: string;
  scopeSummaryVi: string;
}

export const VN_DATA_PROTECTION_COMPLIANCE = {
  version: 'vn-law-2026-v1',
  dataClassification: 'SENSITIVE_CHILD_PERSONAL_DATA' as const,
  processingScope: 'LOCAL_INTERNAL_ASR_ONLY' as const,
  rawAudioRetentionDays: 30,
  systemAuditRetentionDays: 90,
  requiresUncheckedGuardianOptIn: true,
  requiresChildAssentFromAge: 7,
  childAssentAgeBand: '7-8' as const,
  childAssentPromptVi: 'Con có muốn luyện nói cùng Chích không?',
  supportsImmediateEpochRevocation: true,
  supportsGuardianDataExportAndDeletion: true,
  // Applies strictly to all child personal data, audio recordings, transcripts, and identifiers (100% local processing).
  zeroThirdPartyCloudTransfer: true,
  childZeroThirdPartyCloudTransfer: true,
  adultZeroPiiOptionalCloudAssist: 'GEMINI_AI_STUDIO_HEADER_KEY_ZERO_PII_OPT_IN' as const,
  tombstonePreventsBackupResurrection: true,
  statutes: [
    {
      code: '91/2025/QH15',
      titleVi: 'Luật Bảo vệ dữ liệu cá nhân số 91/2025/QH15',
      effectiveFrom: '2026-01-01',
      scopeSummaryVi:
        'Bảo vệ dữ liệu cá nhân nhạy cảm và dữ liệu trẻ em (Điều 24); yêu cầu đồng ý rõ ràng của người giám hộ và hỏi ý kiến trẻ từ đủ 7 tuổi.',
    },
    {
      code: '356/2025/NĐ-CP',
      titleVi: 'Nghị định 356/2025/NĐ-CP hướng dẫn Luật Bảo vệ dữ liệu cá nhân',
      effectiveFrom: '2026-01-01',
      scopeSummaryVi:
        'Nghị định 356/2025/NĐ-CP quy định chi tiết điều kiện đồng ý, quyền rút lại sự đồng ý, quyền xóa và xuất dữ liệu (thay thế Nghị định 13/2023/NĐ-CP).',
    },
    {
      code: '102/2016/QH13',
      titleVi: 'Luật Trẻ em số 102/2016/QH13 & Nghị định 56/2017/NĐ-CP',
      effectiveFrom: '2017-06-01',
      scopeSummaryVi:
        'Bảo vệ đời sống riêng tư, bí mật cá nhân của trẻ em trên môi trường mạng (Điều 21, Điều 54); ưu tiên lợi ích tốt nhất của trẻ.',
    },
    {
      code: '24/2018/QH14',
      titleVi: 'Luật An ninh mạng số 24/2018/QH14 & Nghị định 53/2022/NĐ-CP',
      effectiveFrom: '2019-01-01',
      scopeSummaryVi:
        'Kiểm soát truy cập theo phân quyền RBAC, lưu trữ nội bộ an toàn và nhật ký kiểm toán ẩn danh kỹ thuật.',
    },
    {
      code: '116/2025/QH15',
      titleVi: 'Luật An ninh mạng số 116/2025/QH15 & Nghị định 333/2026/NĐ-CP',
      effectiveFrom: '2026-07-01',
      scopeSummaryVi:
        'Hợp nhất yêu cầu bảo đảm an toàn thông tin mạng, bảo vệ hệ thống xử lý dữ liệu trẻ em và kiểm soát truy cập đa tầng.',
    },
    {
      code: '134/2025/QH15',
      titleVi: 'Luật Công nghiệp công nghệ số / Trí tuệ nhân tạo số 134/2025/QH15 & Nghị định 142/2026/NĐ-CP',
      effectiveFrom: '2026-01-01',
      scopeSummaryVi:
        'Minh bạch hệ thống AI nội bộ, gắn nhãn nội dung do máy tạo và bảo đảm quyền giám sát của người lớn.',
    },
  ] as const satisfies readonly VnStatuteReference[],
} as const;

export interface VnLawConsentReadinessInput {
  ageBand: '4-6' | '7-8';
  guardianChecked: boolean;
  consentActive: boolean;
  childAssentConfirmed?: boolean;
}

export interface VnLawConsentReadinessResult {
  canGrantGuardianConsent: boolean;
  requiresChildAssent: boolean;
  canStartRecording: boolean;
  reasonCode:
  | 'READY'
  | 'GUARDIAN_CHECKBOX_REQUIRED'
  | 'GUARDIAN_CONSENT_INACTIVE'
  | 'CHILD_ASSENT_REQUIRED_7_8';
}

/**
 * Evaluates consent & child assent readiness under Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15 (Điều 24)
 * and Luật Trẻ em 102/2016/QH13 (Điều 54):
 * - Guardian checkbox must never be pre-checked; granting consent requires explicit `guardianChecked = true`.
 * - For `ageBand === '7-8'` (children aged 7+), child assent is required alongside active guardian consent.
 */
export function evaluateVnLawConsentReadiness(
  input: VnLawConsentReadinessInput,
): VnLawConsentReadinessResult {
  const requiresChildAssent = input.ageBand === '7-8';
  const canGrantGuardianConsent = Boolean(input.guardianChecked);

  if (!input.consentActive) {
    return {
      canGrantGuardianConsent,
      requiresChildAssent,
      canStartRecording: false,
      reasonCode: canGrantGuardianConsent
        ? 'GUARDIAN_CONSENT_INACTIVE'
        : 'GUARDIAN_CHECKBOX_REQUIRED',
    };
  }

  if (requiresChildAssent && input.childAssentConfirmed !== true) {
    return {
      canGrantGuardianConsent: true,
      requiresChildAssent: true,
      canStartRecording: false,
      reasonCode: 'CHILD_ASSENT_REQUIRED_7_8',
    };
  }

  return {
    canGrantGuardianConsent: true,
    requiresChildAssent,
    canStartRecording: true,
    reasonCode: 'READY',
  };
}

/**
 * Audits legal/privacy copy to ensure outdated `Nghị định 13/2023/NĐ-CP` is never cited
 * as a standalone current regulation without citing `Luật 91/2025/QH15` or `Nghị định 356/2025/NĐ-CP`.
 */
export function auditTextForOutdatedVnLegalCitations(text: string): string[] {
  const normalized = stripUnicodeFormatChars(text).normalize('NFC');
  const issues: string[] = [];
  const mentionsDecree13 = /13\/2023(?:\/NĐ-CP)?/iu.test(normalized);
  if (mentionsDecree13) {
    const mentionsCurrentLaw =
      /91\/2025(?:\/QH15)?/iu.test(normalized) || /356\/2025(?:\/NĐ-CP)?/iu.test(normalized);
    if (!mentionsCurrentLaw) {
      issues.push('OUTDATED_STANDALONE_DECREE_13_2023');
    }
  }
  return issues;
}

/**
 * Shared Encouraging 10-Point / 5-Star Pedagogical Score Engine (V28/V29 Web + Mobile Parity).
 * Never uses `%` or clinical/shaming terms; always hidden by default while the child practices
 * and revealed only when the supervising parent clicks to show the child.
 */
export interface EncouragingAiScoreInput {
  targetText?: string | null;
  acceptedAnswers?: readonly string[] | null;
  jobStatus?: string | null;
  feedbackCode?: string | null;
  transcript?: string | null;
  speechDetected?: boolean | null;
  hasAttempt?: boolean;
}

export interface EncouragingAiScoreResult {
  pointsOutOf10: number;
  starsOutOf5: number;
  scoreLabel: string;
  cheerMessage: string;
}

function stripViDiacriticsForScore(input: string): string {
  return stripUnicodeFormatChars(input)
    .normalize('NFC')
    .toLocaleLowerCase('vi-VN')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeViTonesForScore(input: string): string {
  const cleaned = stripUnicodeFormatChars(input)
    .normalize('NFC')
    .toLocaleLowerCase('vi-VN')
    .replace(/[.,!?;:"'“”‘’()[\]—–\-…]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  return cleaned
    .split(' ')
    .map(tok => canonicalizeVietnameseSyllableOrthography(tok))
    .join(' ');
}

function computeCharEditRatio(a: string, b: string): number {
  if (a === b) return 0;
  const alen = a.length;
  const blen = b.length;
  if (alen === 0 || blen === 0) return 1;
  const dp: number[] = Array.from({ length: blen + 1 }, (_, j) => j);
  for (let i = 1; i <= alen; i++) {
    let prev = dp[0]!;
    dp[0] = i;
    for (let j = 1; j <= blen; j++) {
      const temp = dp[j]!;
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j]! + 1, dp[j - 1]! + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[blen]! / Math.max(alen, blen);
}

export function sanitizeObservedTranscriptForCompanion(
  raw: string | null | undefined,
): string | null {
  if (!raw) return null;
  const cleaned = stripUnicodeFormatChars(raw)
    .replace(/[\u0000-\u001F\u007F%％﹪٪]+/g, ' ')
    .replace(
      /[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\p{Variation_Selector}\u20E3]+/gu,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || !/[\p{L}\p{N}]/u.test(cleaned)) return null;
  const violations = scanChildSurfaceTextForForbiddenTerms(cleaned);
  if (violations.length === 0) return cleaned;
  let masked = normalizeTextForForbiddenScan(cleaned);
  for (const term of violations) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    masked = masked.replace(new RegExp(escaped, 'gi'), '…');
  }
  const trimmedMasked = masked.replace(/\s+/g, ' ').trim();
  return scanChildSurfaceTextForForbiddenTerms(trimmedMasked).length === 0 &&
    /[\p{L}\p{N}]/u.test(trimmedMasked)
    ? trimmedMasked
    : 'âm chưa rõ';
}

export function computeEncouragingAiScore(
  input: EncouragingAiScoreInput,
): EncouragingAiScoreResult {
  if (input.hasAttempt === false) {
    return {
      pointsOutOf10: 6,
      starsOutOf5: 3,
      scoreLabel: '6/10 điểm khích lệ · 3/5 Sao',
      cheerMessage: 'Hoan hô bé đã mạnh dạn thu âm! Cùng nghe lại bản thu bên dưới nhé!',
    };
  }
  if (
    input.jobStatus === 'FAILED' ||
    input.jobStatus === 'TIMED_OUT' ||
    input.jobStatus === 'CANCELLED' ||
    input.jobStatus === 'EXPIRED' ||
    input.jobStatus === 'UPLOAD_FAILED' ||
    input.feedbackCode === 'TECHNICAL_ERROR' ||
    input.feedbackCode === 'CANCELLED'
  ) {
    return {
      pointsOutOf10: 6,
      starsOutOf5: 3,
      scoreLabel: '6/10 điểm khích lệ · 3/5 Sao',
      cheerMessage:
        'Hệ thống vừa tạm nghỉ xử lý kỹ thuật — lượt này giữ nguyên, mình bấm thu lại nhé!',
    };
  }
  const rawObserved = input.transcript?.trim() ?? '';
  if (
    input.jobStatus === 'REJECTED' ||
    input.feedbackCode === 'RECORD_AGAIN' ||
    input.speechDetected === false
  ) {
    return {
      pointsOutOf10: 5,
      starsOutOf5: 2,
      scoreLabel: '5/10 điểm nỗ lực · 2/5 Sao',
      cheerMessage: 'Micro chưa thu rõ tiếng của bé — bé ghé gần micro nói to hơn nhé!',
    };
  }
  if (input.feedbackCode === 'TARGET_MATCHED') {
    return {
      pointsOutOf10: 10,
      starsOutOf5: 5,
      scoreLabel: '10/10 điểm · 5/5 Sao',
      cheerMessage: 'Tuyệt vời! Bé đọc trúng phóc từ mục tiêu!',
    };
  }
  if (!rawObserved) {
    if (
      input.jobStatus === 'COMPLETED' &&
      (input.feedbackCode === 'NEEDS_REVIEW' || input.feedbackCode === 'NOT_MATCHED')
    ) {
      return {
        pointsOutOf10: 7,
        starsOutOf5: 3,
        scoreLabel: '7/10 điểm khích lệ · 3/5 Sao',
        cheerMessage: 'Hoan hô bé đã tự tin nói to rõ! Cùng nghe mẫu và thử thêm lượt nữa nhé!',
      };
    }
    return {
      pointsOutOf10: 5,
      starsOutOf5: 2,
      scoreLabel: '5/10 điểm nỗ lực · 2/5 Sao',
      cheerMessage: 'Micro chưa thu rõ tiếng của bé — bé ghé gần micro nói to hơn nhé!',
    };
  }
  const refs = Array.from(
    new Set([input.targetText ?? '', ...(input.acceptedAnswers ?? [])].filter(Boolean)),
  );
  if (refs.length === 0) {
    return {
      pointsOutOf10: 7,
      starsOutOf5: 3,
      scoreLabel: '7/10 điểm khích lệ · 3/5 Sao',
      cheerMessage: 'Hoan hô bé đã tự tin nói to rõ!',
    };
  }
  const hypTone = normalizeViTonesForScore(rawObserved);
  const hypBase = stripViDiacriticsForScore(rawObserved);
  let bestToneRatio = 1;
  let bestBaseRatio = 1;
  for (const ref of refs) {
    bestToneRatio = Math.min(
      bestToneRatio,
      computeCharEditRatio(normalizeViTonesForScore(ref), hypTone),
    );
    bestBaseRatio = Math.min(
      bestBaseRatio,
      computeCharEditRatio(stripViDiacriticsForScore(ref), hypBase),
    );
  }
  if (
    bestToneRatio === 0 &&
    input.feedbackCode !== 'NOT_MATCHED' &&
    input.feedbackCode !== 'NEEDS_REVIEW'
  ) {
    return {
      pointsOutOf10: 10,
      starsOutOf5: 5,
      scoreLabel: '10/10 điểm · 5/5 Sao',
      cheerMessage: 'Tuyệt vời! Bé đọc trúng phóc từ mục tiêu!',
    };
  }
  if (bestBaseRatio === 0 || bestToneRatio <= 0.2) {
    return {
      pointsOutOf10: 9,
      starsOutOf5: 4,
      scoreLabel: '9/10 điểm · 4/5 Sao',
      cheerMessage: 'Quá giỏi! Bé đọc đúng chữ rồi, chỉnh nhẹ dấu thanh là đạt 10/10!',
    };
  }
  if (bestToneRatio <= 0.4 || bestBaseRatio <= 0.3) {
    return {
      pointsOutOf10: 8,
      starsOutOf5: 4,
      scoreLabel: '8/10 điểm · 4/5 Sao',
      cheerMessage: 'Giỏi lắm! Bé đọc rất gần từ mẫu rồi, mình thử lại để lấy 10/10 nhé!',
    };
  }
  if (bestToneRatio <= 0.68 || bestBaseRatio <= 0.58) {
    return {
      pointsOutOf10: 7,
      starsOutOf5: 3,
      scoreLabel: '7/10 điểm · 3/5 Sao',
      cheerMessage: 'Cố gắng rất tốt! Nghe lại giọng mẫu rồi nói rõ từng tiếng nhé!',
    };
  }
  return {
    pointsOutOf10: 6,
    starsOutOf5: 3,
    scoreLabel: '6/10 điểm · 3/5 Sao',
    cheerMessage: 'Hoan hô bé đã mạnh dạn nói to! Cùng nghe mẫu và thử lại nào!',
  };
}




