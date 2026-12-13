export const DEFAULT_API_BASE = 'http://127.0.0.1:4000/v1';

export interface ResolveApiBaseOptions {
  allowInsecureLan?: boolean;
}

export function resolveApiBase(value: string | undefined, options?: ResolveApiBaseOptions): string {
  if (value === undefined) return DEFAULT_API_BASE;
  let url: URL;
  try { url = new URL(value); }
  catch { throw new Error('INVALID_API_BASE'); }
  if (value !== value.trim() || url.username || url.password || url.search || url.hash || !/^\/v1\/?$/.test(url.pathname)) throw new Error('INVALID_API_BASE');
  const host = url.hostname;
  const octets = /^\d+\.\d+\.\d+\.\d+$/.test(host) ? host.split('.').map(Number) : [];
  const loopback = host === 'localhost' || host === '[::1]' || octets[0] === 127;
  const privateAddress = octets[0] === 10 || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) || (octets[0] === 192 && octets[1] === 168);
  const localName = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.local$/.test(host);
  if (!loopback && !privateAddress && !localName) throw new Error('LOCAL_API_REQUIRED');
  const allowInsecureLan = options?.allowInsecureLan ?? (process.env.EXPO_PUBLIC_ALLOW_INSECURE_LAN === '1' || process.env.EXPO_PUBLIC_ALLOW_INSECURE_LAN === 'true');
  const lanCleartextAllowed = allowInsecureLan && (privateAddress || localName) && url.protocol === 'http:';
  if (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:') && !lanCleartextAllowed) throw new Error('HTTPS_API_REQUIRED');
  return url.origin + '/v1';
}

export function normalizeMobileCatalogRequestPath(path: string, method = 'GET'): string {
  if (method.toUpperCase() !== 'GET') return path;
  const qIndex = path.indexOf('?');
  const pathname = qIndex >= 0 ? path.slice(0, qIndex) : path;
  if (pathname !== '/exercises') return path;
  const rawQuery = qIndex >= 0 ? path.slice(qIndex + 1) : '';
  if (!rawQuery.trim()) {
    return '/exercises?sort=featured';
  }
  const params = new URLSearchParams(rawQuery);
  if (!params.has('sort')) {
    params.set('sort', 'featured');
    return `${pathname}?${params.toString()}`;
  }
  return path;
}
