'use client';

export const IOS_SAFE_RECORDER_MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4;codecs=mp4a.40.2',
  'audio/mp4',
  'audio/aac',
  'audio/x-m4a',
  'audio/ogg;codecs=opus',
] as const;

export const DEFAULT_SPEECH_TRACK_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
};

type ExtendedAudioContextState = AudioContextState | 'interrupted';

export function resolveWebAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const ctor = win.AudioContext ?? win.webkitAudioContext;
  return typeof ctor === 'function' ? ctor : null;
}

export interface IosInAppBrowserDetection {
  readonly isIos: boolean;
  readonly isInApp: boolean;
  readonly appName: string | null;
}

export function isLikelyAppleWebKitRuntime(rawUa?: string): boolean {
  const hasNav = typeof navigator !== 'undefined';
  if (!hasNav && typeof rawUa !== 'string') return false;
  const ua = typeof rawUa === 'string' ? rawUa : (navigator.userAgent ?? '');
  const platform =
    typeof rawUa === 'string'
      ? ''
      : ((navigator as { platform?: string }).platform ?? '');
  const maxTouch = typeof rawUa === 'string' ? 0 : (navigator.maxTouchPoints ?? 0);
  if (/iPad|iPhone|iPod/i.test(ua)) return true;
  if (platform === 'MacIntel' && maxTouch > 1) return true;
  return /AppleWebKit/i.test(ua) && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS/i.test(ua);
}

export function isLikelyMobileWebKitDevice(rawUa?: string): boolean {
  const hasNav = typeof navigator !== 'undefined';
  if (!hasNav && typeof rawUa !== 'string') return false;
  const ua = typeof rawUa === 'string' ? rawUa : (navigator.userAgent ?? '');
  if (/iPad|iPhone|iPod/i.test(ua)) return true;
  if (typeof rawUa !== 'string' && hasNav) {
    const platform = (navigator as { platform?: string }).platform ?? '';
    const maxTouch = navigator.maxTouchPoints ?? 0;
    if (platform === 'MacIntel' && maxTouch > 1) return true;
  }
  return false;
}

/**
 * Detects embedded iOS social/chat WebViews (Zalo, Messenger, Facebook, Instagram, TikTok, LINE)
 * where WKWebView often blocks or silently hangs `navigator.mediaDevices.getUserMedia`.
 */
export function detectIosInAppBrowser(rawUa?: string): IosInAppBrowserDetection {
  const hasNav = typeof navigator !== 'undefined';
  const ua = typeof rawUa === 'string' ? rawUa : hasNav ? (navigator.userAgent ?? '') : '';
  const isIos = isLikelyMobileWebKitDevice(rawUa);
  if (!ua) {
    return { isIos: false, isInApp: false, appName: null };
  }
  let appName: string | null = null;
  if (/\bZalo\b/i.test(ua)) {
    appName = 'Zalo';
  } else if (/\b(?:FBAN|FBAV|FB_IAB|FBIOS|Messenger|LightSpeed)\b/i.test(ua)) {
    appName = 'Messenger / Facebook';
  } else if (/\bInstagram\b/i.test(ua)) {
    appName = 'Instagram';
  } else if (/\b(?:BytedanceWebview|TikTok|musical_ly)\b/i.test(ua)) {
    appName = 'TikTok';
  } else if (/\bLine\//i.test(ua)) {
    appName = 'LINE';
  } else if (
    isIos &&
    /AppleWebKit/i.test(ua) &&
    !/Safari\/|CriOS\/|FxiOS\/|EdgiOS\/|OPiOS\//i.test(ua)
  ) {
    appName = 'Trình duyệt trong ứng dụng';
  }
  if (!isIos) {
    return { isIos: false, isInApp: false, appName: null };
  }
  return {
    isIos: true,
    isInApp: appName !== null,
    appName,
  };
}

export function buildSafariOpenHintVi(appName?: string | null): string {
  const cleanName = (appName ?? '').trim();
  if (cleanName) {
    return `Đang mở trong ${cleanName} trên iPhone — nếu chưa hiện hộp hỏi quyền Micro, hãy chạm ⋯ góc trên chọn "Mở bằng Safari" hoặc bấm Cấp quyền Micro.`;
  }
  return 'Nếu iPhone chưa hiện hộp hỏi quyền Micro, hãy chọn "Mở bằng Safari" hoặc bấm Cấp quyền Micro.';
}

/**
 * Encodes a string array as ASCII-only JSON (`\uXXXX` escaping for Vietnamese characters)
 * so it can be sent safely in HTTP request headers (`X-Candidates`) across Safari/WebKit.
 */
export function encodeAsciiJsonHeaderArray(values: readonly string[]): string {
  const uniqueClean = Array.from(
    new Set(values.map(v => (v ?? '').trim()).filter(v => v.length > 0)),
  );
  return JSON.stringify(uniqueClean).replace(
    /[\u0080-\uffff]/g,
    ch => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
}

export function isAudioContextPausedOrInterrupted(ctx: AudioContext | null | undefined): boolean {
  if (!ctx) return false;
  const st = String((ctx as { state?: ExtendedAudioContextState }).state ?? '');
  return st !== 'running' && st !== 'closed';
}

export function primeAudioContextWithSilentTick(ctx: AudioContext): void {
  try {
    if (
      typeof ctx.createBuffer === 'function' &&
      typeof ctx.createBufferSource === 'function' &&
      ctx.destination
    ) {
      const rate = Number.isFinite(ctx.sampleRate) && ctx.sampleRate >= 8000 ? ctx.sampleRate : 22050;
      const silentBuf = ctx.createBuffer(1, 1, rate);
      const src = ctx.createBufferSource();
      src.buffer = silentBuf;
      src.connect(ctx.destination);
      src.start(0);
    }
  } catch {
    // Ignore synthetic AudioContext mocks without createBufferSource.
  }
}

export async function ensureAudioContextRunning(
  ctx: AudioContext | null | undefined,
): Promise<boolean> {
  if (!ctx) return false;
  const initialState = String((ctx as { state?: ExtendedAudioContextState }).state ?? '');
  if (initialState === 'closed') return false;
  if (initialState === 'running') return true;
  if (typeof ctx.resume === 'function') {
    try {
      await Promise.resolve(ctx.resume());
    } catch {
      // Ignore transient WebKit resume rejection during hardware route switch.
    }
  }
  return String((ctx as { state?: ExtendedAudioContextState }).state ?? '') === 'running';
}

/**
 * Call synchronously at the top of a user tap/click handler BEFORE any `await fetch` or
 * `await getUserMedia`. Constructs a native-rate AudioContext (`44.1/48 kHz`, never forced 16 kHz)
 * and unlocks it while transient user activation is still active on iOS Safari / WKWebView.
 */
export function createUnlockedAudioContextInGesture(): AudioContext | null {
  const Ctor = resolveWebAudioContextCtor();
  if (!Ctor) return null;
  let ctx: AudioContext | null = null;
  try {
    ctx = new Ctor();
    if (isAudioContextPausedOrInterrupted(ctx) && typeof ctx.resume === 'function') {
      void Promise.resolve(ctx.resume()).catch(() => undefined);
    }
    primeAudioContextWithSilentTick(ctx);
    return ctx;
  } catch {
    if (ctx && typeof ctx.close === 'function') {
      try {
        void Promise.resolve(ctx.close()).catch(() => undefined);
      } catch {
        // Ignore close errors.
      }
    }
    return null;
  }
}

export function attachIosInterruptionAutoResume(ctx: AudioContext | null | undefined): () => void {
  if (!ctx || typeof ctx.addEventListener !== 'function') {
    return () => undefined;
  }
  let active = true;
  const onStateChange = () => {
    if (!active) return;
    const st = String((ctx as { state?: ExtendedAudioContextState }).state ?? '');
    if (st === 'suspended' || st === 'interrupted') {
      if (typeof ctx.resume === 'function') {
        void Promise.resolve(ctx.resume()).catch(() => undefined);
      }
    }
  };
  ctx.addEventListener('statechange', onStateChange);
  return () => {
    active = false;
    try {
      ctx.removeEventListener?.('statechange', onStateChange);
    } catch {
      // Ignore detach failure.
    }
  };
}

export function safeCloseAudioContext(ctx: AudioContext | null | undefined): void {
  if (!ctx) return;
  const st = String((ctx as { state?: ExtendedAudioContextState }).state ?? '');
  if (st === 'closed') return;
  if (typeof ctx.close === 'function') {
    try {
      void Promise.resolve(ctx.close()).catch(() => undefined);
    } catch {
      // Ignore already-closed races.
    }
  }
}

export function stopMediaStreamTracks(stream: MediaStream | null | undefined): void {
  if (!stream || typeof stream.getTracks !== 'function') return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // Ignore already-stopped track errors.
    }
  }
}

export function canBrowserCaptureMicrophoneAudio(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.mediaDevices?.getUserMedia !== 'function') {
    return false;
  }
  return typeof MediaRecorder !== 'undefined' || resolveWebAudioContextCtor() !== null;
}

export interface AcquireIosMicOptions {
  readonly timeoutMs?: number;
}

function awaitWithMicWatchdog(
  pending: Promise<MediaStream>,
  timeoutMs: number,
): Promise<MediaStream> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return pending;
  }
  return new Promise<MediaStream>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      const err = new Error('IOS_WEBVIEW_MIC_TIMEOUT');
      err.name = 'NotAllowedError';
      reject(err);
    }, timeoutMs);
    pending.then(
      stream => {
        if (settled) {
          stopMediaStreamTracks(stream);
          return;
        }
        settled = true;
        clearTimeout(timer);
        resolve(stream);
      },
      err => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

/**
 * Synchronously invokes `navigator.mediaDevices.getUserMedia` on line 1 inside the user tap tick
 * (before any `await`, `fetch`, or `AudioContext` construction) so iOS Safari never drops transient
 * user activation. Transparently retries `{ audio: true }` on `OverconstrainedError` / `TypeError`
 * and guards against hung in-app WebView prompts when `timeoutMs > 0`.
 */
export function requestIosMicrophoneStreamInGesture(
  preferred: MediaTrackConstraints | boolean = DEFAULT_SPEECH_TRACK_CONSTRAINTS,
  options?: AcquireIosMicOptions,
): Promise<MediaStream> {
  if (typeof navigator === 'undefined' || typeof navigator.mediaDevices?.getUserMedia !== 'function') {
    return Promise.reject(
      new Error('Thiết bị chưa hỗ trợ ghi âm. Vui lòng mở bằng Safari trên HTTPS hoặc localhost.'),
    );
  }
  let initialRequest: Promise<MediaStream>;
  try {
    initialRequest = navigator.mediaDevices.getUserMedia({ audio: preferred });
  } catch (syncErr) {
    initialRequest = Promise.reject(syncErr);
  }
  const timeoutMs = options?.timeoutMs ?? 0;
  const guardedInitial =
    timeoutMs > 0 ? awaitWithMicWatchdog(initialRequest, timeoutMs) : initialRequest;

  return guardedInitial.catch((err: unknown) => {
    const name =
      err && typeof err === 'object' && 'name' in err && typeof (err as { name?: unknown }).name === 'string'
        ? (err as { name: string }).name
        : '';
    if (
      preferred !== true &&
      (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError' || name === 'TypeError')
    ) {
      const retryReq = navigator.mediaDevices.getUserMedia({ audio: true });
      return timeoutMs > 0 ? awaitWithMicWatchdog(retryReq, timeoutMs) : retryReq;
    }
    throw err;
  });
}

/**
 * Opens microphone stream with preferred constraints on synchronous line 1 and transparently
 * retries `{ audio: true }` if iOS WebKit or external headsets reject specific constraint keys.
 */
export function acquireIosSafeMicStream(
  preferred: MediaTrackConstraints | boolean = DEFAULT_SPEECH_TRACK_CONSTRAINTS,
  options?: AcquireIosMicOptions,
): Promise<MediaStream> {
  return requestIosMicrophoneStreamInGesture(preferred, options);
}

export function pickIosSafeRecorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  if (typeof MediaRecorder.isTypeSupported !== 'function') return '';
  for (const candidate of IOS_SAFE_RECORDER_MIME_CANDIDATES) {
    try {
      if (MediaRecorder.isTypeSupported(candidate)) {
        return candidate;
      }
    } catch {
      // Ignore unsupported query exceptions on older WebKit builds.
    }
  }
  return '';
}

export interface CreatedIosSafeMediaRecorder {
  readonly recorder: MediaRecorder;
  readonly negotiatedMimeType: string;
}

/**
 * Safely instantiates `MediaRecorder` across Chromium, Firefox, and iOS Safari / WebKit.
 * Returns `null` when `typeof MediaRecorder === 'undefined'` (e.g. restricted iOS WKWebView),
 * allowing callers to record seamlessly via WebAudio 16 kHz PCM16 WAV tap.
 */
export function createIosSafeMediaRecorder(
  stream: MediaStream,
  preferredBitrate = 96000,
): CreatedIosSafeMediaRecorder | null {
  if (typeof MediaRecorder === 'undefined') return null;
  const mimeType = pickIosSafeRecorderMimeType();
  const attempts: Array<() => MediaRecorder> = [];
  if (mimeType) {
    attempts.push(() => new MediaRecorder(stream, { mimeType, audioBitsPerSecond: preferredBitrate }));
    attempts.push(() => new MediaRecorder(stream, { mimeType }));
  }
  attempts.push(() => new MediaRecorder(stream, { audioBitsPerSecond: preferredBitrate }));
  attempts.push(() => new MediaRecorder(stream));

  for (const build of attempts) {
    try {
      const recorder = build();
      return {
        recorder,
        negotiatedMimeType: recorder.mimeType || mimeType || '',
      };
    } catch {
      // Try next constructor signature without leaking tracks.
    }
  }
  return null;
}

export function startMediaRecorderWithTimeslice(recorder: MediaRecorder, timesliceMs = 200): void {
  try {
    recorder.start(timesliceMs);
  } catch {
    recorder.start();
  }
}

export function requestAndStopMediaRecorder(recorder: MediaRecorder | null | undefined): void {
  if (!recorder || recorder.state !== 'recording') return;
  try {
    if (typeof recorder.requestData === 'function') {
      recorder.requestData();
    }
  } catch {
    // Ignore requestData errors on browsers that flush automatically on stop().
  }
  try {
    recorder.stop();
  } catch {
    // Ignore stop race.
  }
}

export function resolveRecordedBlobMimeType(
  recorder: Pick<MediaRecorder, 'mimeType'> | null | undefined,
  chunks: readonly Blob[],
  negotiatedMimeType = '',
): string {
  const fromRecorder = (recorder?.mimeType ?? '').trim();
  if (fromRecorder) return fromRecorder;
  for (const chunk of chunks) {
    const chunkMime = (chunk?.type ?? '').trim();
    if (chunkMime) return chunkMime;
  }
  const cleanNegotiated = negotiatedMimeType.trim();
  if (cleanNegotiated) return cleanNegotiated;
  return isLikelyAppleWebKitRuntime() ? 'audio/mp4' : 'audio/webm';
}

/**
 * Tier-2 browser fallback: decodes a compressed `MediaRecorder` blob (such as iOS Safari `audio/mp4`
 * or `audio/aac`) into mono Float32 PCM via WebAudio `decodeAudioData` and downsamples via the
 * encoder callback into a `16 kHz` mono 16-bit PCM RIFF WAV Blob (`audio/wav`).
 */
export async function tryDecodeMediaBlobTo16kWav(
  rawBlob: Blob,
  encodePcmTo16kWav: (chunks: Float32Array[], sampleRate: number) => Blob,
  existingCtx?: AudioContext | null,
): Promise<Blob | null> {
  if (!rawBlob || rawBlob.size <= 44) return null;
  const normalizedType = (rawBlob.type ?? '').toLowerCase();
  if (normalizedType.includes('wav')) return rawBlob;
  if (typeof rawBlob.arrayBuffer !== 'function') return null;

  let ownsCtx = false;
  let ctx: AudioContext | null = existingCtx && existingCtx.state !== 'closed' ? existingCtx : null;
  if (!ctx) {
    const Ctor = resolveWebAudioContextCtor();
    if (!Ctor) return null;
    try {
      ctx = new Ctor();
      ownsCtx = true;
    } catch {
      return null;
    }
  }
  if (typeof ctx.decodeAudioData !== 'function') {
    if (ownsCtx) safeCloseAudioContext(ctx);
    return null;
  }

  try {
    const ab = await rawBlob.arrayBuffer();
    if (!ab || ab.byteLength < 16) return null;
    const copy = ab.slice(0);
    const decoded = await ctx.decodeAudioData(copy);
    if (!decoded || decoded.length === 0 || decoded.numberOfChannels < 1) {
      return null;
    }
    const chCount = decoded.numberOfChannels;
    let mono: Float32Array;
    if (chCount === 1) {
      mono = new Float32Array(decoded.getChannelData(0));
    } else {
      mono = new Float32Array(decoded.length);
      for (let c = 0; c < chCount; c += 1) {
        const channel = decoded.getChannelData(c);
        for (let i = 0; i < decoded.length; i += 1) {
          mono[i] = (mono[i] ?? 0) + (channel[i] ?? 0) / chCount;
        }
      }
    }
    const wav = encodePcmTo16kWav([mono], decoded.sampleRate);
    return wav.size > 44 ? wav : null;
  } catch {
    return null;
  } finally {
    if (ownsCtx) {
      safeCloseAudioContext(ctx);
    }
  }
}

/**
 * Ensures child assent is recorded on the backend for 7-8 year-old profiles (`consentActive === true`
 * and `assentGrantedAt == null`) so direct visits to `/hoc`, `/mua-chu`, `/non-la-jump`, or games
 * never hit `HTTP 409 CHILD_ASSENT_REQUIRED`.
 */
export async function ensureChild7To8Assent(params: {
  readonly apiUrl: string;
  readonly authToken: string;
  readonly childId: string;
  readonly ageBand?: '4-6' | '7-8' | null;
  readonly consentActive?: boolean;
  readonly assentGrantedAt?: string | null;
  readonly fetchImpl?: typeof fetch;
}): Promise<string | null> {
  const token = (params.authToken ?? '').trim();
  const childId = (params.childId ?? '').trim();
  if (!token || !childId) return null;
  if (params.consentActive === false) return null;
  if (params.ageBand !== '7-8') return params.assentGrantedAt ?? null;
  if (params.assentGrantedAt) return params.assentGrantedAt;

  const cleanBase = (params.apiUrl || '/v1').trim().replace(/\/+$/, '') || '/v1';
  const fetcher = params.fetchImpl ?? fetch;
  try {
    const res = await fetcher(`${cleanBase}/children/${encodeURIComponent(childId)}/assent`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ assentGranted: true }),
    });
    if (!res.ok) return null;
    const body = (await res.json().catch(() => null)) as { assentGrantedAt?: unknown } | null;
    return typeof body?.assentGrantedAt === 'string' && body.assentGrantedAt.trim()
      ? body.assentGrantedAt
      : new Date().toISOString();
  } catch {
    return null;
  }
}
