import { canonicalizePublicAssetPath } from '@speakup/contracts';

const DEFAULT_API_ORIGIN = (() => {
  const raw = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/v1')
    .trim()
    .replace(/\/+$/, '');
  const base = raw.endsWith('/v1') ? raw.slice(0, -3) : raw;
  try {
    return new URL(base).origin;
  } catch {
    return 'http://localhost:4000';
  }
})();

/**
 * Chuẩn hóa đường dẫn tài nguyên minh họa & âm thanh mẫu nội bộ.
 * Chặn tuyệt đối các scheme nguy hiểm (javascript:, data:, vbscript:), protocol-relative (//),
 * nguồn ngoại lai (foreign origins), dot-segments (/./, /../)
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

  if (lower.startsWith('http://') || lower.startsWith('https://')) {
    try {
      const url = new URL(trimmed);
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
    const cleanApi = apiUrl.trim().replace(/\/+$/, '');
    const apiOrigin = cleanApi.endsWith('/v1') ? cleanApi.slice(0, -3) : cleanApi;
    return apiOrigin ? `${apiOrigin}${trimmed}` : trimmed;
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


