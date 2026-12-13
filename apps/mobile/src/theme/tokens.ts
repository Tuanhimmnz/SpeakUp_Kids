/**
 * SpeakUp Kids Mobile Design Tokens (`docs/design/ui-spec.md` §1)
 */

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

export const THEME_TOKENS = {
  child: {
    bg: '24 100% 94%',
    bgEnd: '260 80% 95%',
    bgGradientAngleDeg: 165,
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
    display: { fontSize: 40, lineHeight: 48, fontWeight: '800' as const },
    title: { fontSize: 28, lineHeight: 36, fontWeight: '800' as const },
    heading: { fontSize: 24, lineHeight: 32, fontWeight: '700' as const },
    body: { fontSize: 20, lineHeight: 28, fontWeight: '600' as const },
    label: { fontSize: 18, lineHeight: 24, fontWeight: '700' as const },
    caption: { fontSize: 16, lineHeight: 22, fontWeight: '600' as const },
  },
  adult: {
    display: { fontSize: 32, lineHeight: 40, fontWeight: '700' as const },
    title: { fontSize: 24, lineHeight: 32, fontWeight: '700' as const },
    heading: { fontSize: 20, lineHeight: 28, fontWeight: '700' as const },
    body: { fontSize: 15, lineHeight: 24, fontWeight: '400' as const },
    label: { fontSize: 13, lineHeight: 20, fontWeight: '600' as const },
    caption: { fontSize: 12, lineHeight: 16, fontWeight: '500' as const },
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
  mobileHorizontalMarginPt: 20,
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

export const BREAKPOINT_TOKENS = {
  xs: { min: 0, max: 389 },
  sm: { min: 390, max: 767 },
  md: { min: 768, max: 1023 },
  lg: { min: 1024, max: 1319 },
  xl: { min: 1320, max: Number.POSITIVE_INFINITY },
} as const;

/**
 * Formats a space-separated HSL token (e.g. "205 85% 55%") as a React Native compatible hsl()/hsla() color string.
 */
export function hsl(hslTriplet: string, alpha?: number): string {
  const parts = hslTriplet.trim().split(/\s+/);
  if (parts.length < 3) {
    return hslTriplet;
  }
  const [h, s, l] = parts;
  if (typeof alpha === 'number') {
    return `hsla(${h}, ${s}, ${l}, ${alpha})`;
  }
  return `hsl(${h}, ${s}, ${l})`;
}

export const tokens = {
  brand: BRAND_TOKENS,
  semantic: SEMANTIC_TOKENS,
  themes: THEME_TOKENS,
  typography: TYPOGRAPHY_TOKENS,
  spacing: SPACING_SCALE,
  radius: RADIUS_TOKENS,
  touchTarget: TOUCH_TARGET_TOKENS,
  motion: MOTION_TOKENS,
  breakpoints: BREAKPOINT_TOKENS,
  hsl,
} as const;
