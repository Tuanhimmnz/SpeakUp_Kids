export const SAMPLE_PLAYBACK_ERROR_MESSAGE =
  'Chưa mở được giọng mẫu lúc này. Mình bấm nghe lại hoặc nhờ người lớn kiểm tra loa nhé.';

export interface SampleAudioElementLike {
  src: string;
  currentTime: number;
  playbackRate: number;
  defaultPlaybackRate?: number;
  preservesPitch?: boolean;
  mozPreservesPitch?: boolean;
  webkitPreservesPitch?: boolean;
  crossOrigin: string | null;
  onended: ((this: any, ev: any) => any) | null;
  onerror: ((this: any, ev: any, ...rest: any[]) => any) | null;
  onloadedmetadata: ((this: any, ev: any) => any) | null;
  pause(): void;
  play(): Promise<void>;
  removeAttribute?(qualifiedName: string): void;
}

export interface SamplePlaybackSnapshot {
  generation: number;
  isPlaying: boolean;
  playingItemKey: string | null;
  speakerTailCooldown: boolean;
}

export interface SamplePlaybackFailureResult {
  applied: boolean;
  message: string | null;
}

export interface SamplePlaybackControllerOptions {
  speakerTailMs?: number;
  errorMessage?: string;
  scheduleTimeout?: (cb: () => void, ms: number) => ReturnType<typeof setTimeout>;
  cancelTimeout?: (handle: ReturnType<typeof setTimeout>) => void;
  onStateChange?: (snapshot: SamplePlaybackSnapshot) => void;
  onPlaybackError?: (message: string, cause: unknown) => void;
}

export interface StartSamplePlaybackInput {
  itemKey: string;
  audio: SampleAudioElementLike;
  src: string;
  playbackRate?: number;
  silentAutoplay?: boolean;
  configureAudio?: (audio: SampleAudioElementLike, token: number) => void;
}

export interface SamplePlaybackController {
  snapshot(): SamplePlaybackSnapshot;
  isCurrent(token: number): boolean;
  begin(itemKey: string, audio?: SampleAudioElementLike | null): number;
  invalidate(options?: { releaseElement?: boolean; silent?: boolean }): number;
  handleEnded(token: number): boolean;
  handleFailure(
    token: number,
    cause?: unknown,
    options?: { silentAutoplay?: boolean },
  ): SamplePlaybackFailureResult;
  startPlayback(input: StartSamplePlaybackInput): number;
}

export type SamplePlaybackGuard = SamplePlaybackController;

export function detachSampleAudioListeners(audio: SampleAudioElementLike | null | undefined): void {
  if (!audio) return;
  audio.onloadedmetadata = null;
  audio.onended = null;
  audio.onerror = null;
}

function safePauseSampleAudio(audio: SampleAudioElementLike | null | undefined): void {
  if (!audio) return;
  try {
    audio.pause();
  } catch {
    // Ignore pause failures on detached or uninitialized media elements.
  }
}

export function applySampleAudioPlaybackRateAndPitch(
  audio: SampleAudioElementLike,
  requestedRate?: number,
): number {
  const rate =
    typeof requestedRate === 'number' && Number.isFinite(requestedRate) && requestedRate > 0
      ? requestedRate
      : 1;
  try {
    audio.defaultPlaybackRate = rate;
  } catch {
    // Ignore defaultPlaybackRate errors on synthetic or read-only media mocks.
  }
  try {
    audio.playbackRate = rate;
  } catch {
    // Ignore playbackRate errors on limited runtimes.
  }
  try {
    audio.preservesPitch = true;
    audio.mozPreservesPitch = true;
    audio.webkitPreservesPitch = true;
  } catch {
    // Ignore pitch-preservation property assignment errors on synthetic mocks.
  }
  return rate;
}

export function isPlaybackAbortError(cause: unknown): boolean {
  if (!cause || typeof cause !== 'object') return false;
  const name = 'name' in cause && typeof (cause as { name?: unknown }).name === 'string'
    ? (cause as { name: string }).name
    : '';
  return name === 'AbortError';
}

export function isAutoplayGestureBlockedError(cause: unknown): boolean {
  if (!cause || typeof cause !== 'object') return false;
  const name = 'name' in cause && typeof (cause as { name?: unknown }).name === 'string'
    ? (cause as { name: string }).name
    : '';
  return name === 'NotAllowedError';
}

export function createSamplePlaybackController(
  options: SamplePlaybackControllerOptions = {},
): SamplePlaybackController {
  const speakerTailMs = Math.max(0, options.speakerTailMs ?? 250);
  const errorMessage = options.errorMessage ?? SAMPLE_PLAYBACK_ERROR_MESSAGE;
  const scheduleTimeoutFn = options.scheduleTimeout ?? ((cb, ms) => setTimeout(cb, ms));
  const cancelTimeoutFn = options.cancelTimeout ?? (handle => clearTimeout(handle));

  let generation = 0;
  let isPlaying = false;
  let playingItemKey: string | null = null;
  let speakerTailCooldown = false;
  let activeAudio: SampleAudioElementLike | null = null;
  let speakerTailTimer: ReturnType<typeof setTimeout> | null = null;

  const clearSpeakerTailTimer = () => {
    if (speakerTailTimer !== null) {
      cancelTimeoutFn(speakerTailTimer);
      speakerTailTimer = null;
    }
  };

  const snapshot = (): SamplePlaybackSnapshot => ({
    generation,
    isPlaying,
    playingItemKey,
    speakerTailCooldown,
  });

  const emitState = () => {
    options.onStateChange?.(snapshot());
  };

  const isCurrent = (token: number): boolean => token > 0 && generation === token;

  const begin = (itemKey: string, nextAudio?: SampleAudioElementLike | null): number => {
    clearSpeakerTailTimer();
    generation += 1;
    const token = generation;

    if (activeAudio) {
      detachSampleAudioListeners(activeAudio);
      safePauseSampleAudio(activeAudio);
    }
    if (nextAudio && nextAudio !== activeAudio) {
      detachSampleAudioListeners(nextAudio);
      safePauseSampleAudio(nextAudio);
    }
    if (nextAudio !== undefined) {
      activeAudio = nextAudio;
    }

    isPlaying = true;
    playingItemKey = itemKey;
    speakerTailCooldown = false;
    emitState();
    return token;
  };

  const invalidate = (invalidateOptions?: { releaseElement?: boolean; silent?: boolean }): number => {
    clearSpeakerTailTimer();
    generation += 1;

    if (activeAudio) {
      detachSampleAudioListeners(activeAudio);
      safePauseSampleAudio(activeAudio);
      try {
        activeAudio.currentTime = 0;
      } catch {
        // Ignore seek errors when media metadata is unavailable.
      }
      if (invalidateOptions?.releaseElement) {
        try {
          if (typeof activeAudio.removeAttribute === 'function') {
            activeAudio.removeAttribute('src');
          } else {
            activeAudio.src = '';
          }
        } catch {
          // Ignore attribute cleanup errors on synthetic audio elements.
        }
        activeAudio = null;
      }
    }

    isPlaying = false;
    playingItemKey = null;
    speakerTailCooldown = false;
    if (!invalidateOptions?.silent) {
      emitState();
    }
    return generation;
  };

  const handleEnded = (token: number): boolean => {
    if (!isCurrent(token) || !isPlaying) {
      return false;
    }
    clearSpeakerTailTimer();
    detachSampleAudioListeners(activeAudio);

    isPlaying = false;
    playingItemKey = null;

    if (speakerTailMs > 0) {
      speakerTailCooldown = true;
      emitState();
      speakerTailTimer = scheduleTimeoutFn(() => {
        if (!isCurrent(token)) return;
        speakerTailTimer = null;
        speakerTailCooldown = false;
        emitState();
      }, speakerTailMs);
    } else {
      speakerTailCooldown = false;
      emitState();
    }
    return true;
  };

  const handleFailure = (
    token: number,
    cause?: unknown,
    failureOptions?: { silentAutoplay?: boolean },
  ): SamplePlaybackFailureResult => {
    if (!isCurrent(token)) {
      return { applied: false, message: null };
    }

    clearSpeakerTailTimer();
    // Advance generation so paired onerror + play().catch rejections on the same failed load cannot double-emit.
    generation += 1;

    if (activeAudio) {
      detachSampleAudioListeners(activeAudio);
      safePauseSampleAudio(activeAudio);
    }

    isPlaying = false;
    playingItemKey = null;
    speakerTailCooldown = false;
    emitState();

    const suppressNotice =
      isPlaybackAbortError(cause) ||
      (Boolean(failureOptions?.silentAutoplay) && isAutoplayGestureBlockedError(cause));
    const message = suppressNotice ? null : errorMessage;
    if (message) {
      options.onPlaybackError?.(message, cause);
    }
    return { applied: true, message };
  };

  const startPlayback = (input: StartSamplePlaybackInput): number => {
    const token = begin(input.itemKey, input.audio);
    const audio = input.audio;

    try {
      input.configureAudio?.(audio, token);
      const callerOnLoadedMetadata = audio.onloadedmetadata;
      audio.src = input.src;
      try {
        audio.currentTime = 0;
      } catch {
        // Ignore seek reset before metadata loads.
      }
      const resolvedRate = applySampleAudioPlaybackRateAndPitch(audio, input.playbackRate);
      audio.onloadedmetadata = function onSampleLoadedMetadata(this: unknown, ev: unknown) {
        if (!isCurrent(token)) return;
        applySampleAudioPlaybackRateAndPitch(audio, resolvedRate);
        if (typeof callerOnLoadedMetadata === 'function') {
          callerOnLoadedMetadata.call(this ?? audio, ev);
        }
      };
      audio.onended = () => {
        handleEnded(token);
      };
      audio.onerror = () => {
        handleFailure(token, new Error('SAMPLE_AUDIO_MEDIA_ERROR'), {
          silentAutoplay: input.silentAutoplay,
        });
      };

      const playPromise = audio.play();
      void playPromise.catch(err => {
        handleFailure(token, err, { silentAutoplay: input.silentAutoplay });
      });
    } catch (syncError) {
      handleFailure(token, syncError, { silentAutoplay: input.silentAutoplay });
    }

    return token;
  };

  return {
    snapshot,
    isCurrent,
    begin,
    invalidate,
    handleEnded,
    handleFailure,
    startPlayback,
  };
}

export const createSamplePlaybackGuard = createSamplePlaybackController;
