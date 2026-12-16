'use client';

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { estimatePitchMpmFromTimeDomain } from '../components/speech-games/index';
import { PopIcon, type PopIconName } from './icons';
import {
  acquireIosSafeMicStream, attachIosInterruptionAutoResume, createUnlockedAudioContextInGesture,
  ensureAudioContextRunning, isAudioContextPausedOrInterrupted, safeCloseAudioContext, stopMediaStreamTracks,
} from './ios-safe-audio';
import {
  RollingSpeakerPitchNormalizer, VOICED_PITCH_MAX_HZ, VOICED_PITCH_MIN_HZ,
  isValidVoicedPitchHz, mapPitchHzToHillY, mapSemitonesToHillY, sampleToneHillCurveY,
} from './mouth-gym-pitch';
export {
  RollingSpeakerPitchNormalizer, VOICED_PITCH_MAX_HZ, VOICED_PITCH_MIN_HZ,
  isValidVoicedPitchHz, mapPitchHzToHillY, mapSemitonesToHillY, sampleToneHillCurveY,
};

export type MouthGymStepId = 'pinwheel' | 'nasal_bell' | 'tone_hill';
export type MouthGymRunMode = 'idle' | 'guided' | 'mic';
export const MOUTH_GYM_STEP_DURATION_MS = 10_000;
export const MOUTH_GYM_TOTAL_DURATION_MS = 30_000;
export interface MouthGymExerciseDef {
  readonly id: MouthGymStepId; readonly stepNumber: 1 | 2 | 3; readonly title: string;
  readonly phonemeBadge: string; readonly cue: string; readonly icon: PopIconName;
}
export const MOUTH_GYM_EXERCISES: readonly MouthGymExerciseDef[] = [
  { id: 'pinwheel', stepNumber: 1, title: 'Chong chóng tre', phonemeBadge: 'L / S / X', cue: 'Thổi luồng hơi miệng đều 3 giây làm quay chong chóng tre', icon: 'sun' },
  { id: 'nasal_bell', stepNumber: 2, title: 'Chuông mũi ngân êm', phonemeBadge: 'N / NG', cue: 'Đặt nhẹ ngón tay lên cánh mũi cảm nhận độ rung êm khi ngân nnn…', icon: 'music' },
  { id: 'tone_hill', stepNumber: 3, title: 'Đồi sóng sáu thanh', phonemeBadge: '6 Thanh điệu', cue: 'Ngân giọng lướt êm lên đồi nắng ấm rồi xuôi xuống suối hoa sen', icon: 'sparkles' },
] as const;
export interface MouthGymFrameInput {
  stepId: MouthGymStepId; mode: MouthGymRunMode; stepElapsedMs: number;
  micRms: number; micPitchHz: number | null; speakerMedianHz?: number | null;
  prevSpinDeg: number; prevSteadyHoldMs: number; dtMs: number; reducedMotion?: boolean;
}
export interface MouthGymFrameOutput {
  spinDeg: number; steadyHoldMs: number; activeRings: 0 | 1 | 2 | 3 | 4;
  hillProgress: number; gliderX: number; gliderY: number;
}
const CHILD_BADGES: Record<MouthGymStepId, string> = { pinwheel: 'Thổi hơi đều', nasal_bell: 'Rung cánh mũi', tone_hill: 'Lướt 6 thanh' };
const TONE_MARKS = [{ x: 54, label: 'Ngang' }, { x: 206, label: 'Sắc' }, { x: 282, label: 'Huyền' }, { x: 362, label: 'Hỏi' }, { x: 438, label: 'Ngã' }, { x: 506, label: 'Nặng' }] as const;
const IDLE_FRAME: MouthGymFrameOutput = { spinDeg: 0, steadyHoldMs: 0, activeRings: 0, hillProgress: 0, gliderX: 48, gliderY: 68 };

export function computeMouthGymFrameState(input: MouthGymFrameInput): MouthGymFrameOutput {
  const dt = Math.max(0, Math.min(100, input.dtMs));
  const clampedElapsed = Math.max(0, Math.min(MOUTH_GYM_STEP_DURATION_MS, input.stepElapsedMs));
  const hillProgress = clampedElapsed / MOUTH_GYM_STEP_DURATION_MS;
  const guideX = 48 + hillProgress * 464;
  const guideY = sampleToneHillCurveY(hillProgress);
  if (input.mode === 'idle') return { ...IDLE_FRAME, spinDeg: input.prevSpinDeg };
  if (input.mode === 'guided') {
    const activePhase = clampedElapsed >= 300 && clampedElapsed <= 9500;
    const guidedHold = Math.min(3000, Math.max(0, (clampedElapsed - 300) * 0.42));
    const nextSpin = (input.prevSpinDeg + ((input.reducedMotion ? 0 : activePhase ? 260 : 40) * dt) / 1000) % 360;
    const w = (clampedElapsed % 3200) / 3200;
    const guidedRings: 0 | 1 | 2 | 3 | 4 = !activePhase ? 1 : w < 0.22 ? 1 : w < 0.48 ? 2 : w < 0.74 ? 3 : 4;
    return { spinDeg: nextSpin, steadyHoldMs: Math.round(guidedHold), activeRings: guidedRings, hillProgress, gliderX: Math.round(guideX * 10) / 10, gliderY: Math.round(guideY * 10) / 10 };
  }
  const breathActive = input.micRms >= 0.011;
  const normRms = Math.min(1, Math.max(0, (input.micRms - 0.008) / 0.075));
  const nextHold = breathActive ? Math.min(3000, input.prevSteadyHoldMs + dt) : Math.max(0, input.prevSteadyHoldMs - dt * 0.45);
  const nextSpin = (input.prevSpinDeg + ((input.reducedMotion ? 0 : breathActive ? 110 + normRms * 340 : 12) * dt) / 1000) % 360;
  const voicedHum = input.micRms >= 0.012 && (input.micPitchHz === null || (input.micPitchHz >= VOICED_PITCH_MIN_HZ && input.micPitchHz <= VOICED_PITCH_MAX_HZ));
  const micRings: 0 | 1 | 2 | 3 | 4 = !voicedHum ? 0 : normRms < 0.22 ? 1 : normRms < 0.48 ? 2 : normRms < 0.74 ? 3 : 4;
  const liveY = breathActive ? mapPitchHzToHillY(input.micPitchHz, guideY, input.speakerMedianHz) : guideY;
  return { spinDeg: nextSpin, steadyHoldMs: Math.round(nextHold), activeRings: micRings, hillProgress, gliderX: Math.round(guideX * 10) / 10, gliderY: Math.round(liveY * 10) / 10 };
}

export interface MouthGymWarmupProps {
  compact?: boolean; active?: boolean; initialStep?: MouthGymStepId;
  hideTitle?: boolean; childFriendlyBadge?: boolean; onComplete?: () => void;
}

export function MouthGymWarmup({
  compact = false, active = true, initialStep = 'pinwheel', hideTitle = false, childFriendlyBadge = false, onComplete,
}: MouthGymWarmupProps) {
  const skyGradId = `mg-sky-bg-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [selectedStepId, setSelectedStepId] = useState<MouthGymStepId>(initialStep);
  const [runMode, setRunMode] = useState<MouthGymRunMode>('idle');
  const [completed, setCompleted] = useState(false);
  const [statusNotice, setStatusNotice] = useState('');
  const [remainingSec, setRemainingSec] = useState(10);
  const [frameView, setFrameView] = useState<MouthGymFrameOutput>(IDLE_FRAME);

  const mountedRef = useRef(true);
  const activePropRef = useRef(active);
  activePropRef.current = active;
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const rafRef = useRef<number | null>(null);
  const micEpochRef = useRef(0);
  const micStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const pcmBufferRef = useRef<Float32Array<ArrayBuffer> | null>(null);
  const byteFallbackRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const pitchNormalizerRef = useRef(new RollingSpeakerPitchNormalizer());
  const pinwheelRotorRef = useRef<SVGGElement | null>(null);
  const toneGliderRef = useRef<SVGGElement | null>(null);
  const animStateRef = useRef({
    stepIndex: Math.max(0, MOUTH_GYM_EXERCISES.findIndex(item => item.id === initialStep)),
    stepStartedAtMs: 0, lastFrameMs: 0, spinDeg: 0, steadyHoldMs: 0,
    lastPitchSampleMs: 0, cachedPitchHz: null as number | null, lastUiSyncMs: 0,
  });

  const stopHardwareAndLoop = useCallback((resetToIdle = true) => {
    micEpochRef.current += 1;
    if (rafRef.current !== null && typeof cancelAnimationFrame === 'function') { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
    analyserRef.current = null; pcmBufferRef.current = null; byteFallbackRef.current = null;
    pitchNormalizerRef.current.reset();
    if (micStreamRef.current) { micStreamRef.current.getTracks().forEach(t => t.stop()); micStreamRef.current = null; }
    if (audioCtxRef.current) { const ctx = audioCtxRef.current; audioCtxRef.current = null; void ctx.close().catch(() => undefined); }
    if (resetToIdle && mountedRef.current) { setRunMode('idle'); setRemainingSec(10); }
  }, []);

  const isReducedMotionPreferred = useCallback((): boolean => {
    if (typeof window === 'undefined') return false;
    const attr = typeof document !== 'undefined' && document.documentElement?.getAttribute('data-reduced-motion') === 'reduce';
    return Boolean(attr || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  }, []);

  const startAnimationLoop = useCallback((mode: 'guided' | 'mic', startStepIndex: number) => {
    if (rafRef.current !== null && typeof cancelAnimationFrame === 'function') { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
    pitchNormalizerRef.current.reset();
    const now0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    animStateRef.current = { stepIndex: startStepIndex, stepStartedAtMs: now0, lastFrameMs: now0, spinDeg: animStateRef.current.spinDeg, steadyHoldMs: 0, lastPitchSampleMs: 0, cachedPitchHz: null, lastUiSyncMs: 0 };
    setSelectedStepId((MOUTH_GYM_EXERCISES[startStepIndex] ?? MOUTH_GYM_EXERCISES[0]!).id);
    setRemainingSec(10); setCompleted(false);
    if (typeof requestAnimationFrame !== 'function') return;

    const tick = (nowMs: number) => {
      if (!mountedRef.current || !activePropRef.current) { stopHardwareAndLoop(true); return; }
      const st = animStateRef.current;
      const dtMs = Math.max(0, Math.min(80, nowMs - st.lastFrameMs));
      st.lastFrameMs = nowMs;
      let stepElapsedMs = nowMs - st.stepStartedAtMs;
      if (stepElapsedMs >= MOUTH_GYM_STEP_DURATION_MS) {
        if (st.stepIndex + 1 < MOUTH_GYM_EXERCISES.length) {
          st.stepIndex += 1; st.stepStartedAtMs = nowMs; st.steadyHoldMs = 0; stepElapsedMs = 0;
          setSelectedStepId(MOUTH_GYM_EXERCISES[st.stepIndex]!.id);
          setFrameView(prev => ({ ...IDLE_FRAME, spinDeg: prev.spinDeg }));
        } else {
          stopHardwareAndLoop(true);
          if (mountedRef.current) { setCompleted(true); setStatusNotice('Khởi động 30 giây hoàn tất! Môi lưỡi đã mềm mại, mình cùng vào bài nói nhé!'); }
          onCompleteRef.current?.();
          return;
        }
      }
      let micRms = 0;
      let micPitchHz: number | null = st.cachedPitchHz;
      const analyser = analyserRef.current;
      const audioCtx = audioCtxRef.current;
      if (mode === 'mic' && analyser && audioCtx) {
        if (isAudioContextPausedOrInterrupted(audioCtx)) void ensureAudioContextRunning(audioCtx);
        let floatBuf = pcmBufferRef.current;
        if (!floatBuf || floatBuf.length !== analyser.fftSize) { floatBuf = new Float32Array(analyser.fftSize); pcmBufferRef.current = floatBuf; }
        if (typeof analyser.getFloatTimeDomainData === 'function') {
          analyser.getFloatTimeDomainData(floatBuf);
        } else {
          let byteBuf = byteFallbackRef.current;
          if (!byteBuf || byteBuf.length !== analyser.fftSize) { byteBuf = new Uint8Array(analyser.fftSize); byteFallbackRef.current = byteBuf; }
          analyser.getByteTimeDomainData(byteBuf);
          for (let i = 0; i < byteBuf.length; i += 1) floatBuf[i] = ((byteBuf[i] ?? 128) - 128) / 128;
        }
        let sumSq = 0;
        for (let i = 0; i < floatBuf.length; i += 1) { const v = floatBuf[i] ?? 0; sumSq += v * v; }
        micRms = Math.sqrt(sumSq / floatBuf.length);
        if (nowMs - st.lastPitchSampleMs >= 48) {
          st.lastPitchSampleMs = nowMs;
          if (micRms >= 0.011) {
            const est = estimatePitchMpmFromTimeDomain(floatBuf, audioCtx.sampleRate || 48000);
            st.cachedPitchHz = est.pitchHz; micPitchHz = est.pitchHz;
            pitchNormalizerRef.current.pushSample(est.pitchHz);
          } else { st.cachedPitchHz = null; micPitchHz = null; }
        }
      }
      const def = MOUTH_GYM_EXERCISES[st.stepIndex] ?? MOUTH_GYM_EXERCISES[0]!;
      const frame = computeMouthGymFrameState({
        stepId: def.id, mode, stepElapsedMs, micRms, micPitchHz, speakerMedianHz: pitchNormalizerRef.current.getMedianHz(),
        prevSpinDeg: st.spinDeg, prevSteadyHoldMs: st.steadyHoldMs, dtMs, reducedMotion: isReducedMotionPreferred(),
      });
      st.spinDeg = frame.spinDeg; st.steadyHoldMs = frame.steadyHoldMs;
      pinwheelRotorRef.current?.setAttribute('transform', `translate(128 56) rotate(${frame.spinDeg.toFixed(1)})`);
      toneGliderRef.current?.setAttribute('transform', `translate(${frame.gliderX} ${frame.gliderY})`);
      if (nowMs - st.lastUiSyncMs >= 50) {
        st.lastUiSyncMs = nowMs;
        const nextRem = Math.max(1, Math.ceil((MOUTH_GYM_STEP_DURATION_MS - stepElapsedMs) / 1000));
        setRemainingSec(prev => (prev === nextRem ? prev : nextRem));
        setFrameView(prev => Math.floor(prev.steadyHoldMs / 100) === Math.floor(frame.steadyHoldMs / 100) && Math.round(prev.steadyHoldMs / 100) === Math.round(frame.steadyHoldMs / 100) && prev.activeRings === frame.activeRings ? prev : frame);
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [isReducedMotionPreferred, stopHardwareAndLoop]);

  const handleToggleGuided = useCallback(() => {
    if (runMode === 'guided') { stopHardwareAndLoop(true); setStatusNotice(''); return; }
    stopHardwareAndLoop(false);
    setStatusNotice('Đang chạy nhịp mẫu 30 giây — không cần bật micro.'); setRunMode('guided');
    startAnimationLoop('guided', completed ? 0 : Math.max(0, MOUTH_GYM_EXERCISES.findIndex(item => item.id === selectedStepId)));
  }, [completed, runMode, selectedStepId, startAnimationLoop, stopHardwareAndLoop]);

  const handleToggleMic = useCallback(async () => {
    if (runMode === 'mic') { stopHardwareAndLoop(true); setStatusNotice(''); return; }
    stopHardwareAndLoop(false); setCompleted(false);
    const gestureCtx = createUnlockedAudioContextInGesture();
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      safeCloseAudioContext(gestureCtx);
      setRunMode('idle'); setStatusNotice('Thiết bị chưa sẵn sàng mở micro — mời bấm Tập theo nhịp mẫu để khởi động ngay nhé.'); return;
    }
    const epoch = ++micEpochRef.current;
    try {
      const stream = await acquireIosSafeMicStream({ echoCancellation: true, noiseSuppression: false, autoGainControl: true });
      if (!mountedRef.current || !activePropRef.current || micEpochRef.current !== epoch || (typeof document !== 'undefined' && document.hidden)) { safeCloseAudioContext(gestureCtx); stopMediaStreamTracks(stream); return; }
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!gestureCtx && !Ctor) { stopMediaStreamTracks(stream); setStatusNotice('Trình duyệt chưa hỗ trợ phân tích âm thanh nội bộ — mời dùng Tập theo nhịp mẫu.'); return; }
      const ctx = gestureCtx ?? new Ctor!();
      if (isAudioContextPausedOrInterrupted(ctx)) await ensureAudioContextRunning(ctx);
      if (!mountedRef.current || !activePropRef.current || micEpochRef.current !== epoch) { stopMediaStreamTracks(stream); safeCloseAudioContext(ctx); return; }
      attachIosInterruptionAutoResume(ctx);
      const analyser = ctx.createAnalyser(); analyser.fftSize = 2048; ctx.createMediaStreamSource(stream).connect(analyser);
      micStreamRef.current = stream; audioCtxRef.current = ctx; analyserRef.current = analyser;
      stream.getAudioTracks()[0]?.addEventListener('ended', () => { stopHardwareAndLoop(true); if (mountedRef.current) setStatusNotice('Micro vừa ngắt kết nối — bạn có thể tiếp tục với Tập theo nhịp mẫu.'); }, { once: true });
      setRunMode('mic'); setStatusNotice('Micro trực tiếp trên máy (không ghi lưu âm thanh) — hãy thổi nhẹ hoặc ngân êm nhé!');
      startAnimationLoop('mic', Math.max(0, MOUTH_GYM_EXERCISES.findIndex(item => item.id === selectedStepId)));
    } catch {
      safeCloseAudioContext(gestureCtx);
      if (mountedRef.current && micEpochRef.current === epoch) { stopHardwareAndLoop(true); setStatusNotice('Chưa mở được quyền micro — mời bấm Tập theo nhịp mẫu để khởi động ngay không cần micro nhé.'); }
    }
  }, [runMode, selectedStepId, startAnimationLoop, stopHardwareAndLoop]);

  const handleSelectStepTab = useCallback((stepId: MouthGymStepId) => {
    const idx = Math.max(0, MOUTH_GYM_EXERCISES.findIndex(item => item.id === stepId));
    setSelectedStepId(stepId); setCompleted(false);
    if (runMode !== 'idle') {
      animStateRef.current.stepIndex = idx; animStateRef.current.stepStartedAtMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
      animStateRef.current.steadyHoldMs = 0; setRemainingSec(10);
    } else { setFrameView(prev => ({ ...IDLE_FRAME, spinDeg: prev.spinDeg })); }
  }, [runMode]);

  useEffect(() => { if (!active) stopHardwareAndLoop(true); }, [active, stopHardwareAndLoop]);
  useEffect(() => {
    mountedRef.current = true;
    const onVis = () => { if (typeof document !== 'undefined' && document.hidden) stopHardwareAndLoop(true); };
    const onHide = () => stopHardwareAndLoop(true);
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVis);
    if (typeof window !== 'undefined') window.addEventListener('pagehide', onHide);
    return () => {
      mountedRef.current = false; stopHardwareAndLoop(false);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVis);
      if (typeof window !== 'undefined') window.removeEventListener('pagehide', onHide);
    };
  }, [stopHardwareAndLoop]);

  const activeExercise = useMemo(() => MOUTH_GYM_EXERCISES.find(item => item.id === selectedStepId) ?? MOUTH_GYM_EXERCISES[0]!, [selectedStepId]);
  const holdDotsFilled = Math.min(3, Math.floor((frameView.steadyHoldMs + 150) / 1000));

  return (
    <div className={compact ? 'mouth-gym-card mouth-gym-compact' : 'mouth-gym-card'} data-testid="mouth-gym.root" data-active-step={activeExercise.id} data-run-mode={runMode} role="region" aria-label="Khởi động môi lưỡi 30 giây">
      <div className="mouth-gym-header">
        <div className="mouth-gym-title-row">
          <PopIcon name="sparkles" size={16} />
          {!hideTitle && <strong className="mouth-gym-title">Khởi động môi lưỡi 30 giây</strong>}
          <span className="badge badge-done">{childFriendlyBadge ? CHILD_BADGES[activeExercise.id] : activeExercise.phonemeBadge}</span>
        </div>
        <span className="mouth-gym-timer-pill" data-testid="mouth-gym.timer">
          <PopIcon name="clock" size={14} />
          <span>{completed ? 'Hoàn thành 30 giây!' : runMode === 'idle' ? '3 bài · 30 giây' : `Bài ${activeExercise.stepNumber}/3 · Còn ${remainingSec} giây`}</span>
        </span>
      </div>
      <div className="mouth-gym-tabs" role="tablist" aria-label="Chọn bài khởi động môi lưỡi">
        {MOUTH_GYM_EXERCISES.map(ex => (
          <button key={ex.id} type="button" role="tab" aria-selected={ex.id === activeExercise.id} className={ex.id === activeExercise.id ? 'mouth-gym-tab active' : 'mouth-gym-tab'} onClick={() => handleSelectStepTab(ex.id)} data-testid={`mouth-gym.tab.${ex.id}`}>
            <PopIcon name={ex.icon} size={15} /><span>{`${ex.stepNumber}. ${ex.title}`}</span>
          </button>
        ))}
      </div>
      <div className="mouth-gym-stage">
        <svg viewBox="0 0 560 112" className="mouth-gym-svg" role="img" aria-label={`Minh họa ${activeExercise.title} — ${activeExercise.cue}`} data-testid="mouth-gym.canvas">
          <defs><linearGradient id={skyGradId} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fef9c3" /><stop offset="0.52" stopColor="#ecfdf5" /><stop offset="1" stopColor="#e0f2fe" /></linearGradient></defs>
          <rect x="2" y="2" width="556" height="108" rx="16" fill={`url(#${skyGradId})`} stroke="#cbd5e1" strokeWidth="1.5" />
          {activeExercise.id === 'pinwheel' && (
            <g data-testid="mouth-gym.scene.pinwheel">
              <path d="M 24 44 Q 52 36, 78 46" fill="none" stroke="#0284c7" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="6 5" opacity={runMode === 'idle' ? 0.45 : 0.9} />
              <path d="M 18 60 Q 48 52, 76 60" fill="none" stroke="#0d9488" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="6 5" opacity={runMode === 'idle' ? 0.45 : 0.9} />
              <line x1="128" y1="56" x2="128" y2="104" stroke="#15803d" strokeWidth="5" strokeLinecap="round" />
              <g ref={pinwheelRotorRef} transform={`translate(128 56) rotate(${frameView.spinDeg.toFixed(1)})`}>
                <path d="M 0 0 C 8 -28, 34 -24, 30 -2 Z" fill="#f97316" stroke="#7c2d12" strokeWidth="1.4" />
                <path d="M 0 0 C 28 8, 24 34, 2 30 Z" fill="#0d9488" stroke="#134e4a" strokeWidth="1.4" />
                <path d="M 0 0 C -8 28, -34 24, -30 2 Z" fill="#eab308" stroke="#713f12" strokeWidth="1.4" />
                <path d="M 0 0 C -28 -8, -24 -34, -2 -30 Z" fill="#ec4899" stroke="#831843" strokeWidth="1.4" />
                <circle cx="0" cy="0" r="5.5" fill="#fef08a" stroke="#78350f" strokeWidth="1.8" />
              </g>
              <text x="200" y="36" fontSize="14.5" fontWeight="800" fill="#0f172a">Chong chóng tre · Thổi hơi miệng êm và đều</text>
              <text x="200" y="57" fontSize="14" fontWeight="700" fill="#334155">{`Nhịp giữ hơi: ${(frameView.steadyHoldMs / 1000).toFixed(1)} / 3.0 giây`}</text>
              {[0, 1, 2].map(i => {
                const lit = holdDotsFilled > i || completed;
                return (
                  <g key={i} transform={`translate(${210 + i * 92} 80)`}>
                    <rect x="-8" y="-14" width="82" height="26" rx="13" fill={lit ? '#ccfbf1' : '#ffffff'} stroke={lit ? '#0d9488' : '#94a3b8'} strokeWidth="1.6" />
                    <circle cx="5" cy="-1" r="5" fill={lit ? '#0d9488' : '#cbd5e1'} />
                    <text x="16" y="4" fontSize="13.5" fontWeight="800" fill="#0f172a">{`Giây ${i + 1}`}</text>
                  </g>
                );
              })}
            </g>
          )}
          {activeExercise.id === 'nasal_bell' && (
            <g data-testid="mouth-gym.scene.nasal_bell">
              {[1, 2, 3, 4].map(r => {
                const lit = frameView.activeRings >= r || completed;
                return <circle key={r} cx="128" cy="56" r={16 + r * 9} fill="none" stroke={lit ? '#d97706' : '#cbd5e1'} strokeWidth={lit ? '2.8' : '1.4'} opacity={lit ? 0.92 - r * 0.12 : 0.45} />;
              })}
              <path d="M 114 63 L 142 63 L 138 45 C 137 38, 119 38, 118 45 Z" fill="#facc15" stroke="#78350f" strokeWidth="1.8" />
              <circle cx="128" cy="66" r="4" fill="#ea580c" />
              <text x="194" y="36" fontSize="14.5" fontWeight="800" fill="#0f172a">Chuông mũi ngân êm · Ngân nhẹ âm nnn…</text>
              <text x="194" y="58" fontSize="14" fontWeight="700" fill="#334155">Đặt nhẹ ngón tay lên cánh mũi cảm nhận độ rung êm</text>
              <text x="194" y="84" fontSize="14.5" fontWeight="800" fill="#92400e">{`Vòng cộng hưởng sáng: ${completed ? 4 : frameView.activeRings} / 4 vòng vàng`}</text>
            </g>
          )}
          {activeExercise.id === 'tone_hill' && (
            <g data-testid="mouth-gym.scene.tone_hill">
              <circle cx="210" cy="18" r="9.5" fill="#fde047" stroke="#f59e0b" strokeWidth="1.4" />
              <path d="M 48 68 C 102.1 68, 156.3 28, 210.4 28 C 233.6 28, 256.8 58, 280 58 C 307.8 58, 335.7 80, 363.5 80 C 389.8 80, 416.1 40, 442.4 40 C 465.6 40, 488.8 84, 512 84" fill="none" stroke="#0d9488" strokeWidth="4" strokeLinecap="round" />
              <g data-testid="mouth-gym.nga-sparkle" transform="translate(400.6 61.8)"><circle cx="0" cy="0" r="6" fill="#fef08a" opacity="0.85" /><circle cx="0" cy="0" r="3.4" fill="#f59e0b" stroke="#78350f" strokeWidth="1.1" /></g>
              {TONE_MARKS.map(m => <text key={m.label} x={m.x} y={100} fontSize="13" fontWeight="800" fill="#0f766e" textAnchor="middle">{m.label}</text>)}
              <g ref={toneGliderRef} transform={`translate(${frameView.gliderX} ${frameView.gliderY})`}><circle cx="0" cy="0" r="11" fill="#fef08a" stroke="#0f766e" strokeWidth="2.2" /><path d="M -8 2 L 0 -7 L 8 2 Z" fill="#f59e0b" stroke="#78350f" strokeWidth="1.2" /></g>
            </g>
          )}
        </svg>
      </div>
      <div className="mouth-gym-cue-row">
        <p className="mouth-gym-cue-text" data-testid="mouth-gym.cue">{activeExercise.cue}</p>
        <div className="mouth-gym-controls">
          <button type="button" aria-pressed={runMode === 'guided'} onClick={handleToggleGuided} data-testid="mouth-gym.start-guided" className={runMode === 'guided' ? 'secondary mouth-gym-btn active' : runMode === 'idle' ? 'pop-btn pop-btn-primary mouth-gym-btn' : 'secondary mouth-gym-btn'}>
            <PopIcon name={runMode === 'guided' ? 'stop' : 'play'} size={15} /><span>{runMode === 'guided' ? 'Dừng nhịp mẫu' : 'Tập theo nhịp mẫu'}</span>
          </button>
          <button type="button" aria-pressed={runMode === 'mic'} onClick={() => void handleToggleMic()} data-testid="mouth-gym.start-mic" className={runMode === 'mic' ? 'secondary mouth-gym-btn active' : 'secondary mouth-gym-btn'}>
            <PopIcon name={runMode === 'mic' ? 'stop' : 'mic'} size={15} /><span>{runMode === 'mic' ? 'Dừng Micro' : 'Tập cùng Micro'}</span>
          </button>
        </div>
      </div>
      {statusNotice && <p className="mouth-gym-status-note" role="status" data-testid="mouth-gym.notice">{statusNotice}</p>}
    </div>
  );
}
