import { canonicalizePublicAssetPath } from '@speakup/contracts';
import { resolveApiBaseUrl } from './api-url';

const DEFAULT_API_ORIGIN = (() => {
  const resolved = resolveApiBaseUrl(process.env.NEXT_PUBLIC_API_URL);
  const base = resolved.endsWith('/v1') ? resolved.slice(0, -3) : resolved;
  if (!base) return '';
  try {
    return new URL(base).origin;
  } catch {
    return 'http://localhost:4000';
  }
})();

function isHttpsBrowserContext(): boolean {
  return typeof window !== 'undefined' && window.location?.protocol === 'https:';
}

function isLocalhostHttpOrigin(origin: string): boolean {
  return /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
}

function rewriteKnownRelativeMediaPath(pathname: string, search = ''): string {
  if (!pathname.startsWith('/') || pathname.includes('..') || pathname.includes('/./')) {
    return '';
  }
  if (pathname.startsWith('/v1/')) {
    return `${pathname}${search}`;
  }
  if (pathname.startsWith('/audio/') || pathname.startsWith('/illustrations/')) {
    const canonical = canonicalizePublicAssetPath(pathname);
    return canonical ? `${canonical}${search}` : '';
  }
  return '';
}

/**
 * Chuẩn hóa đường dẫn tài nguyên minh họa & âm thanh mẫu nội bộ.
 * Chặn tuyệt đối các scheme nguy hiểm (javascript:, data:, vbscript:), protocol-relative (//),
 * nguồn ngoại lai (foreign origins), dot-segments (/./, /../), mixed-content http:// trên trang https:
 * và trả về đường dẫn sạch cho thẻ <img> / new Audio().
 */
export function resolveMediaHref(apiUrl: string, rawPath?: string | null): string {
  if (!rawPath) return '';
  const trimmed = rawPath.trim();
  if (!trimmed || trimmed.startsWith('//')) return '';

  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:') ||
    trimmed.includes('\\')
  ) {
    return '';
  }

  const httpsBrowser = isHttpsBrowserContext();

  if (lower.startsWith('http://') || lower.startsWith('https://')) {
    try {
      const url = new URL(trimmed);
      if (httpsBrowser && isLocalhostHttpOrigin(url.origin)) {
        return rewriteKnownRelativeMediaPath(url.pathname, url.search);
      }

      const cleanApi = (apiUrl || '').trim().replace(/\/+$/, '');
      const apiBase = cleanApi.endsWith('/v1') ? cleanApi.slice(0, -3) : cleanApi;
      let allowedApiOrigin = DEFAULT_API_ORIGIN;
      if (apiBase) {
        try {
          allowedApiOrigin = new URL(apiBase).origin;
        } catch {
          allowedApiOrigin = DEFAULT_API_ORIGIN;
        }
      }
      const allowedWindowOrigin =
        typeof window !== 'undefined' && window.location ? window.location.origin : '';
      if (
        url.origin !== allowedApiOrigin &&
        (!allowedWindowOrigin || url.origin !== allowedWindowOrigin)
      ) {
        return '';
      }
      if (httpsBrowser && url.protocol === 'http:') {
        return rewriteKnownRelativeMediaPath(url.pathname, url.search);
      }
      return trimmed;
    } catch {
      return '';
    }
  }

  if (lower.startsWith('blob:')) {
    return trimmed;
  }

  // API-served protected or versioned path
  if (trimmed.startsWith('/v1/')) {
    if (trimmed.includes('..') || trimmed.includes('/./')) {
      return '';
    }
    const cleanApi = (apiUrl || '').trim().replace(/\/+$/, '');
    const apiOrigin = cleanApi.endsWith('/v1') ? cleanApi.slice(0, -3) : cleanApi;
    if (!apiOrigin) {
      return trimmed;
    }
    if (httpsBrowser && (isLocalhostHttpOrigin(apiOrigin) || apiOrigin.toLowerCase().startsWith('http://'))) {
      return trimmed;
    }
    return `${apiOrigin}${trimmed}`;
  }

  const canonical = canonicalizePublicAssetPath(trimmed);
  if (canonical) {
    return canonical;
  }

  // Reject path traversal segments if canonicalizePublicAssetPath returned null
  if (trimmed.includes('..') || trimmed.includes('/./') || !trimmed.startsWith('/')) {
    return '';
  }
  return trimmed;
}
