import { resolveMediaHref } from '../_ui/media-url';

export const LIBRARY_CONTRAST_PAIR_GAP_MS = 320;
export const LIBRARY_TOP_VISIBLE_PRELOAD_CARDS = 6;

export interface LibraryContrastAudioLike {
  src: string; playbackRate: number; defaultPlaybackRate: number;
  crossOrigin?: string | null; removeAttribute?: (qualifiedName: string) => void;
  onended: ((this: GlobalEventHandlers, ev: Event) => unknown) | (() => void) | null;
  onerror: ((this: GlobalEventHandlers, ev: Event | string) => unknown) | (() => void) | null;
  play: () => Promise<void>; pause: () => void;
}
export interface LibraryContrastSequenceHandle { stop: () => void; }

function configureContrastAudioCors(player: LibraryContrastAudioLike, href: string): void {
  if (/^https?:\/\//i.test(href) && typeof window !== 'undefined') {
    try {
      if (new URL(href, window.location.origin).origin !== window.location.origin) {
        player.crossOrigin = 'anonymous'; return;
      }
    } catch { /* ignore malformed URL */ }
  }
  player.removeAttribute?.('crossorigin');
}

export function playLibraryContrastPairSequence(params: {
  readonly modelAudioHref: string; readonly foilAudioHref: string; readonly playbackRate: number;
  readonly gapMs?: number; readonly createAudio?: () => LibraryContrastAudioLike; readonly onStateChange?: (playing: boolean) => void;
}): LibraryContrastSequenceHandle {
  let cancelled = false;
  let activeEl: LibraryContrastAudioLike | null = null;
  let gapTimer: ReturnType<typeof setTimeout> | null = null;
  const stop = () => {
    if (cancelled) return;
    cancelled = true;
    if (gapTimer !== null) { clearTimeout(gapTimer); gapTimer = null; }
    if (activeEl) {
      activeEl.onended = null; activeEl.onerror = null;
      try { activeEl.pause(); } catch { /* ignore teardown race */ }
      activeEl = null;
    }
    params.onStateChange?.(false);
  };
  if (!params.modelAudioHref || !params.foilAudioHref) { params.onStateChange?.(false); return { stop }; }

  const playClip = (href: string, onDone: () => void) => {
    if (cancelled) return;
    const el = params.createAudio ? params.createAudio() : typeof Audio !== 'undefined' ? new Audio() : null;
    if (!el) { stop(); return; }
    configureContrastAudioCors(el, href);
    el.src = href; el.defaultPlaybackRate = params.playbackRate; el.playbackRate = params.playbackRate;
    activeEl = el;
    const finish = () => {
      if (cancelled) return;
      el.onended = null; el.onerror = null;
      if (activeEl === el) activeEl = null;
      onDone();
    };
    el.onended = finish; el.onerror = finish;
    void el.play().catch(finish);
  };

  params.onStateChange?.(true);
  playClip(params.modelAudioHref, () => {
    if (cancelled) return;
    gapTimer = setTimeout(() => {
      gapTimer = null;
      playClip(params.foilAudioHref, () => {
        if (cancelled) return;
        cancelled = true;
        params.onStateChange?.(false);
      });
    }, params.gapMs ?? LIBRARY_CONTRAST_PAIR_GAP_MS);
  });
  return { stop };
}

export function collectLibraryTopVisiblePreloadUrls(params: {
  readonly apiUrl: string;
  readonly visibleExercises: readonly {
    readonly modelAudio?: string | null; readonly minimalPairAudio?: string | null;
    readonly foilAudioUrl?: string | null; readonly southernModelAudio?: string | null;
    readonly audioUrlSouth?: string | null; readonly interactionMode?: string;
  }[];
  readonly revealPictureAnswers?: boolean;
  readonly maxCards?: number;
}): string[] {
  const limit = Math.max(1, Math.min(12, params.maxCards ?? LIBRARY_TOP_VISIBLE_PRELOAD_CARDS));
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const item of params.visibleExercises.slice(0, limit)) {
    if (item.interactionMode === 'PICTURE_NAMING' && !params.revealPictureAnswers) continue;
    for (const raw of [item.modelAudio, item.minimalPairAudio ?? item.foilAudioUrl, item.southernModelAudio ?? item.audioUrlSouth]) {
      if (!raw) continue;
      const resolved = resolveMediaHref(params.apiUrl, raw);
      if (resolved && !seen.has(resolved)) { seen.add(resolved); urls.push(resolved); }
    }
  }
  return urls;
}

export type LibraryKeyboardAction = 'FOCUS_SEARCH' | 'TOGGLE_DOCK_PLAY' | 'STOP_AUDIO';

export function resolveLibraryKeyboardAction(params: {
  readonly key: string; readonly code?: string; readonly ctrlKey?: boolean; readonly altKey?: boolean;
  readonly metaKey?: boolean; readonly repeat?: boolean; readonly defaultPrevented?: boolean; readonly target?: EventTarget | null;
}): LibraryKeyboardAction | null {
  if (params.ctrlKey || params.altKey || params.metaKey || params.repeat || params.defaultPrevented) return null;
  if (params.key === 'Escape') return 'STOP_AUDIO';
  const el = params.target as { tagName?: string; isContentEditable?: boolean; getAttribute?: (n: string) => string | null; closest?: (s: string) => unknown } | null;
  const tag = (el?.tagName ?? '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable || el?.getAttribute?.('contenteditable') === 'true' || Boolean(el?.closest?.('[contenteditable="true"], [contenteditable=""]'))) return null;
  if (params.key === '/') return 'FOCUS_SEARCH';
  if (params.key === ' ' || params.code === 'Space') {
    if (tag === 'BUTTON' || tag === 'A' || tag === 'SUMMARY' || Boolean(el?.closest?.('button, a, summary, [role="button"], [tabindex="0"]'))) return null;
    return 'TOGGLE_DOCK_PLAY';
  }
  return null;
}
