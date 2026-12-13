export const RECORDING_SUBDIRS = ['Audio', 'ExpoAudio'] as const;

export function recordingDirectoryNames(platform: 'ios' | 'android' | string = 'android'): string[] {
  return platform === 'ios' ? ['ExpoAudio', 'Audio'] : ['Audio'];
}

export function normalizeFileUriPath(rawUri: string): string | null {
  if (!rawUri || rawUri !== rawUri.trim()) return null;
  const candidate = rawUri.startsWith('/') ? 'file://' + rawUri : rawUri;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'file:' || parsed.username || parsed.password || parsed.search || parsed.hash) {
    return null;
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(parsed.pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\\') || decoded.includes('\0')) return null;
  const segments = decoded.split('/');
  if (segments.some(segment => segment === '..' || segment === '.')) return null;
  const collapsed = decoded.replace(/\/+/g, '/').replace(/^\/private\/(var|tmp)\//, '/$1/');
  return collapsed;
}

export function isSafeRecordingUri(cacheDirUri: string, targetUri: string): boolean {
  const base = normalizeFileUriPath(cacheDirUri);
  const target = normalizeFileUriPath(targetUri);
  if (!base || !target) return false;
  const basePrefix = base.endsWith('/') ? base : base + '/';
  for (const subdir of RECORDING_SUBDIRS) {
    const dirPrefix = basePrefix + subdir + '/';
    if (target.startsWith(dirPrefix)) {
      const rest = target.slice(dirPrefix.length);
      if (!rest || rest.includes('/')) return false;
      return /^recording-[A-Za-z0-9._-]+\.(m4a|caf|mp4|aac|wav)$/i.test(rest);
    }
  }
  return false;
}
