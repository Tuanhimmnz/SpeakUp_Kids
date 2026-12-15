'use client';

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

export const LOCAL_MIRROR_PRIVACY_NOTE =
  'Gương khẩu hình tại máy — không lưu ảnh, không gửi hình đi đâu';

export const LOCAL_MIRROR_VIDEO_CONSTRAINTS: MediaStreamConstraints = {
  video: {
    width: { ideal: 320 },
    height: { ideal: 240 },
    facingMode: 'user',
  },
  audio: false,
};

export function stopMediaStreamTracks(stream: MediaStream | null | undefined): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // Ignore already stopped hardware track
    }
  }
}

export interface UseLocalMouthMirrorOptions {
  readonly resetKey?: string;
  readonly enabled?: boolean;
}

export interface LocalMouthMirrorController {
  readonly mirrorActive: boolean;
  readonly mirrorPending: boolean;
  readonly mirrorError: string;
  readonly privacyNote: string;
  readonly videoRef: RefObject<HTMLVideoElement | null>;
  readonly startMirror: () => Promise<boolean>;
  readonly stopMirror: () => void;
  readonly toggleMirror: () => Promise<void>;
}

export function useLocalMouthMirror(
  options: UseLocalMouthMirrorOptions = {},
): LocalMouthMirrorController {
  const { resetKey = '', enabled = true } = options;
  const [mirrorActive, setMirrorActive] = useState(false);
  const [mirrorPending, setMirrorPending] = useState(false);
  const [mirrorError, setMirrorError] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const cameraEpochRef = useRef(0);
  const cameraPendingRef = useRef(false);
  const isMountedRef = useRef(true);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const stopMirror = useCallback(() => {
    cameraEpochRef.current += 1;
    cameraPendingRef.current = false;
    stopMediaStreamTracks(streamRef.current);
    streamRef.current = null;
    if (videoRef.current) {
      try {
        videoRef.current.pause();
      } catch {
        // Ignore non-DOM mock video element
      }
      videoRef.current.srcObject = null;
    }
    if (isMountedRef.current) {
      setMirrorActive(false);
      setMirrorPending(false);
    }
  }, []);

  const startMirror = useCallback(async (): Promise<boolean> => {
    if (!enabledRef.current) {
      stopMirror();
      return false;
    }
    if (cameraPendingRef.current) {
      return false;
    }
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      if (isMountedRef.current) {
        setMirrorError(
          'Thiết bị chưa hỗ trợ mở gương camera trực tiếp. Bé xem hình hướng dẫn môi và lưỡi bên cạnh nhé.',
        );
      }
      return false;
    }

    stopMirror();
    const epoch = ++cameraEpochRef.current;
    cameraPendingRef.current = true;
    if (isMountedRef.current) {
      setMirrorError('');
      setMirrorPending(true);
    }

    try {
      const camStream = await navigator.mediaDevices.getUserMedia(LOCAL_MIRROR_VIDEO_CONSTRAINTS);
      cameraPendingRef.current = false;

      const pageHidden =
        typeof document !== 'undefined' &&
        (document.hidden || document.visibilityState === 'hidden');

      if (
        !isMountedRef.current ||
        !enabledRef.current ||
        cameraEpochRef.current !== epoch ||
        pageHidden
      ) {
        stopMediaStreamTracks(camStream);
        if (isMountedRef.current && cameraEpochRef.current === epoch) {
          setMirrorPending(false);
          setMirrorActive(false);
        }
        return false;
      }

      streamRef.current = camStream;
      setMirrorPending(false);
      setMirrorActive(true);
      if (videoRef.current) {
        videoRef.current.srcObject = camStream;
        void videoRef.current.play?.().catch(() => undefined);
      }
      return true;
    } catch {
      if (cameraEpochRef.current === epoch) {
        cameraPendingRef.current = false;
        if (isMountedRef.current) {
          setMirrorPending(false);
          setMirrorActive(false);
          setMirrorError(
            'Chưa mở được camera gương soi tại máy. Bé xem hình hướng dẫn môi và lưỡi bên cạnh nhé.',
          );
        }
      }
      return false;
    }
  }, [stopMirror]);

  const toggleMirror = useCallback(async () => {
    if (mirrorActive || cameraPendingRef.current) {
      stopMirror();
      if (isMountedRef.current) setMirrorError('');
      return;
    }
    await startMirror();
  }, [mirrorActive, startMirror, stopMirror]);

  useEffect(() => {
    if (mirrorActive && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      void videoRef.current.play?.().catch(() => undefined);
    }
  }, [mirrorActive]);

  const prevResetKeyRef = useRef(resetKey);
  useEffect(() => {
    if (prevResetKeyRef.current !== resetKey) {
      prevResetKeyRef.current = resetKey;
      stopMirror();
      setMirrorError('');
    }
  }, [resetKey, stopMirror]);

  useEffect(() => {
    if (!enabled) {
      stopMirror();
    }
  }, [enabled, stopMirror]);

  useEffect(() => {
    isMountedRef.current = true;
    const onVisibilityChange = () => {
      if (
        typeof document !== 'undefined' &&
        (document.hidden || document.visibilityState === 'hidden')
      ) {
        stopMirror();
      }
    };
    const onPageHide = () => {
      stopMirror();
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', onPageHide);
    }

    return () => {
      isMountedRef.current = false;
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      if (typeof window !== 'undefined') {
        window.removeEventListener('pagehide', onPageHide);
      }
      stopMirror();
    };
  }, [stopMirror]);

  return {
    mirrorActive,
    mirrorPending,
    mirrorError,
    privacyNote: LOCAL_MIRROR_PRIVACY_NOTE,
    videoRef,
    startMirror,
    stopMirror,
    toggleMirror,
  };
}
