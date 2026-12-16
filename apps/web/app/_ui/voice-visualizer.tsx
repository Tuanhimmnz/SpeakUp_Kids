'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PopIcon } from './icons';
import {
  acquireIosSafeMicStream,
  createUnlockedAudioContextInGesture,
  ensureAudioContextRunning,
  isAudioContextPausedOrInterrupted,
  primeAudioContextWithSilentTick,
  safeCloseAudioContext,
  stopMediaStreamTracks,
} from './ios-safe-audio';

interface ConnectedAudioElementNode {
  analyser: AnalyserNode;
}

const connectedMediaElements = new WeakMap<HTMLAudioElement, ConnectedAudioElementNode>();
const elementsWithPlayResumeListener = new WeakSet<HTMLAudioElement>();
let sharedMediaAudioCtx: AudioContext | null = null;
let activeVisualizerListeners = 0;

export function resolveCanvasCssColor(
  colorValue: string | undefined,
  targetEl?: Element | null,
  fallback = '#0F766E',
): string {
  const raw = (colorValue ?? '').trim();
  if (!raw) return fallback;
  if (!raw.startsWith('var(')) return raw;
  const match = raw.match(/^var\(\s*(--[A-Za-z0-9_-]+)(?:\s*,\s*([^)]+))?\s*\)$/);
  if (!match) return fallback;
  const varName = match[1]!;
  const varFallback = match[2]?.trim() || fallback;
  if (typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') {
    return varFallback;
  }
  const el = targetEl ?? document.documentElement;
  if (!el) return varFallback;
  const resolved = window.getComputedStyle(el).getPropertyValue(varName).trim();
  return resolved || varFallback;
}

function ensureElementPlayResumeListener(
  audioElement: HTMLAudioElement,
  ctx: AudioContext,
): void {
  if (elementsWithPlayResumeListener.has(audioElement)) return;
  elementsWithPlayResumeListener.add(audioElement);
  const onPlay = () => {
    if ((ctx.state as string) !== 'running') {
      void ctx.resume().catch(() => {});
    }
  };
  audioElement.addEventListener?.('play', onPlay);
}

export function resumeSharedMediaAudioContext(): void {
  try {
    const ctx = getOrCreateSharedMediaAudioContext();
    if (ctx) {
      if (isAudioContextPausedOrInterrupted(ctx)) {
        void ensureAudioContextRunning(ctx);
      }
      primeAudioContextWithSilentTick(ctx);
    }
  } catch {
    // Ignore AudioContext activation errors on restricted devices.
  }
}

function resolveAudioContextCtor(): typeof AudioContext | undefined {
  if (typeof window === 'undefined') return undefined;
  return (
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  );
}

function getOrCreateSharedMediaAudioContext(): AudioContext | null {
  if (sharedMediaAudioCtx && sharedMediaAudioCtx.state !== 'closed') {
    return sharedMediaAudioCtx;
  }
  const AudioContextCtor = resolveAudioContextCtor();
  if (!AudioContextCtor) return null;
  sharedMediaAudioCtx = new AudioContextCtor();
  return sharedMediaAudioCtx;
}

function buildRestBars(barCount: number, active: boolean): number[] {
  return Array.from({ length: barCount }, (_, idx) => {
    if (!active) return 0.18;
    const wave = Math.sin((idx / Math.max(1, barCount - 1)) * Math.PI);
    return Number((0.24 + wave * 0.34).toFixed(3));
  });
}

export function LiveAudioSpectrum({
  audioElement = null,
  mediaStream = null,
  active = false,
  barCount = 24,
  variant = 'child',
  label,
}: {
  audioElement?: HTMLAudioElement | null;
  mediaStream?: MediaStream | null;
  active?: boolean;
  barCount?: number;
  variant?: 'child' | 'studio' | 'compact';
  label?: string;
}) {
  const safeCount = Math.max(8, Math.min(32, barCount));
  const [reducedMotion, setReducedMotion] = useState(false);
  const barRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const restBars = useMemo(() => buildRestBars(safeCount, active), [safeCount, active]);

  const applyBarTransforms = useCallback((values: number[]) => {
    for (let i = 0; i < values.length; i += 1) {
      const el = barRefs.current[i];
      if (el) {
        el.style.transform = `scaleY(${values[i]})`;
      }
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mq.matches);
    const handler = (event: MediaQueryListEvent) => setReducedMotion(event.matches);
    mq.addEventListener?.('change', handler);
    return () => mq.removeEventListener?.('change', handler);
  }, []);

  useEffect(() => {
    if (!active || reducedMotion) {
      applyBarTransforms(buildRestBars(safeCount, active));
      return;
    }

    const AudioContextCtor = resolveAudioContextCtor();
    if (!AudioContextCtor) {
      applyBarTransforms(buildRestBars(safeCount, true));
      return;
    }

    let rafId = 0;
    let lastFrameMs = 0;
    let streamCtx: AudioContext | null = null;
    let analyser: AnalyserNode | null = null;
    let syntheticFallback = false;

    let usingSharedMediaCtx = false;

    if (mediaStream) {
      try {
        streamCtx = new AudioContextCtor();
        if (isAudioContextPausedOrInterrupted(streamCtx)) {
          void ensureAudioContextRunning(streamCtx);
        }
        const source = streamCtx.createMediaStreamSource(mediaStream);
        analyser = streamCtx.createAnalyser();
        analyser.fftSize = 128;
        analyser.smoothingTimeConstant = 0.76;
        source.connect(analyser);
      } catch {
        syntheticFallback = true;
      }
    } else if (audioElement) {
      try {
        const sharedCtx = getOrCreateSharedMediaAudioContext();
        if (!sharedCtx) {
          syntheticFallback = true;
        } else {
          ensureElementPlayResumeListener(audioElement, sharedCtx);
          let entry = connectedMediaElements.get(audioElement);
          if (!entry) {
            if ((sharedCtx.state as string) !== 'running') {
              void sharedCtx.resume().catch(() => undefined);
              // Do not hijack <audio> output via createMediaElementSource while AudioContext is
              // still suspended/interrupted (e.g. silentAutoplay before user gesture), or speakers
              // would be muted. Use smooth visual fallback until user gesture activates WebAudio.
              syntheticFallback = true;
            } else {
              if (audioElement.crossOrigin !== 'anonymous' && !audioElement.src) {
                audioElement.crossOrigin = 'anonymous';
              }
              const source = sharedCtx.createMediaElementSource(audioElement);
              const node = sharedCtx.createAnalyser();
              node.fftSize = 128;
              node.smoothingTimeConstant = 0.78;
              source.connect(node);
              node.connect(sharedCtx.destination);
              entry = { analyser: node };
              connectedMediaElements.set(audioElement, entry);
            }
          }
          if (entry) {
            activeVisualizerListeners += 1;
            usingSharedMediaCtx = true;
            if ((sharedCtx.state as string) !== 'running') {
              void sharedCtx.resume().catch(() => undefined);
            }
            analyser = entry.analyser;
          }
        }
      } catch {
        syntheticFallback = true;
      }
    } else {
      syntheticFallback = true;
    }

    const freqData = analyser ? new Uint8Array(analyser.frequencyBinCount) : null;

    const tick = (nowMs: number) => {
      if (nowMs - lastFrameMs >= 33) {
        lastFrameMs = nowMs;
        if (analyser && freqData && !syntheticFallback) {
          analyser.getByteFrequencyData(freqData);
          for (let i = 0; i < safeCount; i += 1) {
            const bin = Math.min(
              freqData.length - 1,
              Math.floor((i / safeCount) * Math.max(8, Math.floor(freqData.length * 0.72))),
            );
            const raw = (freqData[bin] ?? 0) / 255;
            const lvl = Number(Math.max(0.18, Math.min(1, 0.18 + raw * 0.82)).toFixed(3));
            if (barRefs.current[i]) {
              barRefs.current[i]!.style.transform = `scaleY(${lvl})`;
            }
          }
        } else {
          const phase = nowMs / 210;
          for (let i = 0; i < safeCount; i += 1) {
            const arch = Math.sin((i / Math.max(1, safeCount - 1)) * Math.PI);
            const ripple = (Math.sin(phase + i * 0.55) + 1) * 0.5;
            const lvl = Number((0.2 + arch * (0.25 + ripple * 0.52)).toFixed(3));
            if (barRefs.current[i]) {
              barRefs.current[i]!.style.transform = `scaleY(${lvl})`;
            }
          }
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      if (streamCtx) {
        const closing = streamCtx;
        streamCtx = null;
        void closing.close().catch(() => undefined);
      }
      if (usingSharedMediaCtx) {
        activeVisualizerListeners = Math.max(0, activeVisualizerListeners - 1);
        // Never suspend sharedMediaAudioCtx on visualizer unmount: once an <audio>
        // element is captured by createMediaElementSource, its audio output routes
        // through sharedMediaAudioCtx.destination for its entire lifetime.
      }
    };
  }, [active, applyBarTransforms, audioElement, mediaStream, reducedMotion, safeCount]);

  return (
    <div
      className={
        variant === 'studio'
          ? active
            ? 'live-spectrum live-spectrum-studio live-spectrum-active'
            : 'live-spectrum live-spectrum-studio live-spectrum-idle'
          : variant === 'compact'
            ? active
              ? 'live-spectrum live-spectrum-compact live-spectrum-active'
              : 'live-spectrum live-spectrum-compact live-spectrum-idle'
            : active
              ? 'live-spectrum live-spectrum-active'
              : 'live-spectrum live-spectrum-idle'
      }
      data-testid="voice.live-spectrum"
      data-active={active ? 'true' : 'false'}
      role="img"
      aria-label={label ?? (active ? 'Phổ sóng âm trực tiếp đang hoạt động' : 'Phổ sóng âm đang chờ')}
    >
      <div className="live-spectrum-bars" aria-hidden="true">
        {restBars.map((lv, idx) => (
          <span
            key={idx}
            ref={el => {
              barRefs.current[idx] = el;
            }}
            className="spectrum-bar"
            style={{ transform: `scaleY(${lv})` }}
          />
        ))}
      </div>
      {label && <span className="live-spectrum-label">{label}</span>}
    </div>
  );
}

export function InteractiveMicTester({
  compact = false,
}: {
  compact?: boolean;
}) {
  const [testing, setTesting] = useState(false);
  const [energyState, setEnergyState] = useState<'idle' | 'waiting' | 'good' | 'loud' | 'blocked'>(
    'idle',
  );
  const [liveStream, setLiveStream] = useState<MediaStream | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number>(0);
  const epochRef = useRef(0);
  const pendingStartRef = useRef(false);
  const mountedRef = useRef(true);

  const stopTester = useCallback((nextEnergy: 'idle' | 'blocked' = 'idle') => {
    epochRef.current += 1;
    pendingStartRef.current = false;
    if (rafRef.current && typeof window !== 'undefined') {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      const ctx = audioCtxRef.current;
      audioCtxRef.current = null;
      void ctx.close().catch(() => undefined);
    }
    if (mountedRef.current) {
      setLiveStream(null);
      setTesting(false);
      setEnergyState(nextEnergy);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const onVisibility = () => {
      if (document.hidden) stopTester('idle');
    };
    const onPageHide = () => stopTester('idle');
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      mountedRef.current = false;
      stopTester('idle');
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [stopTester]);

  async function startTester() {
    if (testing) {
      stopTester('idle');
      return;
    }
    if (pendingStartRef.current) return;
    stopTester('idle');
    pendingStartRef.current = true;
    const myEpoch = ++epochRef.current;

    const AudioContextCtor = resolveAudioContextCtor();
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      !AudioContextCtor
    ) {
      pendingStartRef.current = false;
      setEnergyState('blocked');
      return;
    }

    const gestureCtx = createUnlockedAudioContextInGesture();
    try {
      const stream = await acquireIosSafeMicStream(true);
      pendingStartRef.current = false;
      if (!mountedRef.current || epochRef.current !== myEpoch || document.hidden) {
        safeCloseAudioContext(gestureCtx);
        stopMediaStreamTracks(stream);
        return;
      }
      streamRef.current = stream;
      setLiveStream(stream);
      setTesting(true);
      setEnergyState('waiting');

      const ctx = gestureCtx ?? new AudioContextCtor();
      if (isAudioContextPausedOrInterrupted(ctx)) {
        await ensureAudioContextRunning(ctx);
      }
      if (!mountedRef.current || epochRef.current !== myEpoch || document.hidden) {
        stopMediaStreamTracks(stream);
        safeCloseAudioContext(ctx);
        return;
      }
      audioCtxRef.current = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const timeDomain = new Uint8Array(analyser.fftSize);
      let lastUpdate = 0;

      const sampleLoop = (nowMs: number) => {
        if (!mountedRef.current || epochRef.current !== myEpoch) return;
        if (nowMs - lastUpdate >= 90) {
          lastUpdate = nowMs;
          analyser.getByteTimeDomainData(timeDomain);
          let sumSq = 0;
          for (let i = 0; i < timeDomain.length; i += 1) {
            const centered = ((timeDomain[i] ?? 128) - 128) / 128;
            sumSq += centered * centered;
          }
          const rms = Math.sqrt(sumSq / timeDomain.length);
          if (rms > 0.34) setEnergyState('loud');
          else if (rms > 0.025) setEnergyState('good');
          else setEnergyState('waiting');
        }
        rafRef.current = window.requestAnimationFrame(sampleLoop);
      };
      rafRef.current = window.requestAnimationFrame(sampleLoop);
    } catch {
      if (mountedRef.current && epochRef.current === myEpoch) {
        stopTester('blocked');
      }
    }
  }

  const statusText = useMemo(() => {
    if (energyState === 'blocked') {
      return 'Trình duyệt chưa cấp quyền micro. Hãy mở biểu tượng ổ khóa trên thanh địa chỉ để cho phép micro.';
    }
    if (energyState === 'good') {
      return 'Âm lượng vừa vặn — sóng âm thu rõ giọng nói!';
    }
    if (energyState === 'loud') {
      return 'Âm lượng khá lớn — đặt thiết bị cách miệng khoảng một gang tay sẽ êm hơn.';
    }
    if (energyState === 'waiting') {
      return 'Đang mở sóng âm trực tiếp — hãy thử nói “mặt trời” hoặc “xin chào”…';
    }
    return 'Kiểm tra nhanh độ nhạy micro ngay trên trình duyệt trước khi vào bài luyện.';
  }, [energyState]);

  return (
    <div
      className={compact ? 'mic-tester-card mic-tester-compact' : 'mic-tester-card'}
      data-testid="voice.mic-tester"
    >
      <div className="mic-tester-head">
        <div>
          <span className="mic-tester-privacy-pill">
            <PopIcon name="lock" size={14} /> Kiểm tra ngay trên thiết bị · Không ghi lưu · Không tải lên
          </span>
        </div>
        <div className="mic-tester-actions">
          <button
            type="button"
            className={testing ? 'mic-tester-btn active' : 'secondary mic-tester-btn'}
            onClick={() => void startTester()}
            data-testid="voice.mic-tester.toggle"
          >
            <PopIcon name={testing ? 'stop' : 'mic'} size={18} />
            <span>{testing ? 'Dừng thử micro' : 'Thử Micro & Sóng Âm Ngay'}</span>
          </button>
        </div>
      </div>
      <div className="mic-tester-meter-row">
        <LiveAudioSpectrum
          mediaStream={liveStream}
          active={testing}
          barCount={24}
          variant="compact"
        />
        <p className="mic-tester-status" role="status" data-testid="voice.mic-tester.status">
          {statusText}
        </p>
      </div>
    </div>
  );
}

export function ChimChichVoiceHelper({
  promptText,
  buttonLabel = 'Chim Chích hướng dẫn nhịp đọc',
  compact = false,
}: {
  promptText: string;
  buttonLabel?: string;
  compact?: boolean;
}) {
  const [rate, setRate] = useState<0.8 | 1>(0.8);
  const [speaking, setSpeaking] = useState(false);
  const [helperNotice, setHelperNotice] = useState('');
  const timerRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const stopSpeechHelper = useCallback(() => {
    if (timerRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (audioCtxRef.current) {
      try {
        void audioCtxRef.current.close();
      } catch {
        // Ignore close error on already-closed AudioContext.
      }
      audioCtxRef.current = null;
    }
    setSpeaking(false);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;
    const onVisibility = () => {
      if (document.hidden) stopSpeechHelper();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', stopSpeechHelper);
    return () => {
      stopSpeechHelper();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', stopSpeechHelper);
    };
  }, [stopSpeechHelper]);

  useEffect(() => {
    stopSpeechHelper();
  }, [promptText, stopSpeechHelper]);

  function handleSpeak() {
    if (typeof window === 'undefined') return;
    if (speaking || audioCtxRef.current !== null || timerRef.current !== null) {
      stopSpeechHelper();
      setHelperNotice('');
      return;
    }

    const syllables = promptText.trim().split(/\s+/).filter(Boolean);
    const stepMs = rate === 0.8 ? 460 : 340;
    const totalMs = Math.min(4500, Math.max(900, syllables.length * stepMs));
    setHelperNotice(
      `Nhịp đọc chậm nội bộ (${rate}x · ${Math.max(1, syllables.length)} tiếng): "${promptText}". Bấm Nghe mẫu để nghe giọng người thật.`,
    );
    setSpeaking(true);

    try {
      stopSpeechHelper();
      setSpeaking(true);
      const AudioCtor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtor) {
        const ctx = new AudioCtor();
        audioCtxRef.current = ctx;
        if ((ctx.state as string) !== 'running') {
          void ctx.resume().catch(() => {});
        }
        const beatCount = Math.min(6, Math.max(1, syllables.length));
        for (let i = 0; i < beatCount; i += 1) {
          const t0 = ctx.currentTime + 0.03 + i * (stepMs / 1000);
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(i % 2 === 0 ? 523.25 : 659.25, t0);
          gain.gain.setValueAtTime(0.001, t0);
          gain.gain.exponentialRampToValueAtTime(0.14, t0 + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.16);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t0);
          osc.stop(t0 + 0.17);
        }
      }
    } catch {
      // Fall back silently to visual rhythm guidance when Web Audio is unavailable.
    }

    timerRef.current = window.setTimeout(() => {
      stopSpeechHelper();
    }, totalMs);
  }

  return (
    <div
      className={compact ? 'chim-chich-helper chim-chich-helper-compact' : 'chim-chich-helper'}
      data-testid="voice.chim-chich.helper"
    >
      <span className="chim-chich-helper-badge">
        Trợ lý Chim Chích hướng dẫn nhịp nói (nội bộ)
      </span>
      <div className="chim-chich-helper-controls">
        <button
          type="button"
          className="secondary chim-chich-speak-btn"
          onClick={handleSpeak}
          data-testid="voice.chim-chich.speak"
          title="Phát nhịp gõ nhẹ nội bộ trên thiết bị (không dùng giọng tổng hợp đám mây)"
        >
          <PopIcon name={speaking ? 'stop' : 'bird'} size={18} />
          <span>{speaking ? 'Dừng nhịp hướng dẫn' : buttonLabel}</span>
        </button>
        <button
          type="button"
          className={
            rate === 0.8 ? 'chim-chich-rate-pill chim-chich-rate-active' : 'chim-chich-rate-pill'
          }
          onClick={() => setRate(0.8)}
          aria-pressed={rate === 0.8}
          data-testid="voice.chim-chich.rate-slow"
        >
          0,8× Chậm rõ
        </button>
        <button
          type="button"
          className={
            rate === 1 ? 'chim-chich-rate-pill chim-chich-rate-active' : 'chim-chich-rate-pill'
          }
          onClick={() => setRate(1)}
          aria-pressed={rate === 1}
          data-testid="voice.chim-chich.rate-normal"
        >
          1,0× Tự nhiên
        </button>
      </div>
      {helperNotice && (
        <p className="chim-chich-helper-note" role="status">
          {helperNotice}
        </p>
      )}
    </div>
  );
}
