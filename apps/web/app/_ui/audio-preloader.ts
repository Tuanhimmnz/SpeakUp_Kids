'use client';

import { configureCrossOriginSampleAudio } from './kinetic-primitives';

export const MAX_PRELOADED_AUDIO_ENTRIES = 18;

const preloadedAudioCache = new Map<string, HTMLAudioElement>();

/**
 * Predictively warms the browser HTTP & media decode cache for active and next-card
 * audio samples using a bounded LRU map, while remaining a strict no-op during SSR
 * and headless DOM unit tests.
 */
export function preloadAudioUrls(urls: ReadonlyArray<string | null | undefined>): void {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') {
    return;
  }
  const userAgent =
    typeof navigator !== 'undefined' && typeof navigator.userAgent === 'string'
      ? navigator.userAgent
      : '';
  if (
    userAgent.includes('jsdom') ||
    userAgent.includes('HappyDOM') ||
    userAgent.includes('Node.js')
  ) {
    return;
  }

  for (const rawUrl of urls) {
    const url = typeof rawUrl === 'string' ? rawUrl.trim() : '';
    if (!url) continue;

    const lower = url.toLowerCase();
    if (
      lower.startsWith('javascript:') ||
      lower.startsWith('data:') ||
      lower.startsWith('vbscript:') ||
      lower.startsWith('blob:')
    ) {
      continue;
    }

    const existing = preloadedAudioCache.get(url);
    if (existing) {
      preloadedAudioCache.delete(url);
      preloadedAudioCache.set(url, existing);
      continue;
    }

    try {
      const audio = new Audio();
      configureCrossOriginSampleAudio(audio, url);
      audio.preload = 'auto';
      audio.onerror = () => {
        preloadedAudioCache.delete(url);
      };
      audio.src = url;
      if (typeof audio.load === 'function') {
        audio.load();
      }
      preloadedAudioCache.set(url, audio);

      while (preloadedAudioCache.size > MAX_PRELOADED_AUDIO_ENTRIES) {
        const oldestKey = preloadedAudioCache.keys().next().value;
        if (oldestKey === undefined) break;
        const evicted = preloadedAudioCache.get(oldestKey);
        preloadedAudioCache.delete(oldestKey);
        if (evicted) {
          try {
            evicted.onerror = null;
            evicted.pause?.();
            evicted.removeAttribute?.('src');
            evicted.load?.();
          } catch {
            // Ignore teardown errors during LRU eviction.
          }
        }
      }
    } catch {
      // Ignore preload errors silently on restricted runtimes.
    }
  }
}
