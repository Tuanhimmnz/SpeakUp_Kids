'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { InteractionModeType } from '@speakup/contracts';
import { shouldHideTargetTextInChildMode } from '../components/ui-kit';
import { PopIcon } from './icons';
import { Sheet } from './pop-primitives';
import {
  SYLLABLE_TRAIN_BLEND_CLOSE_TAIL_MS, SYLLABLE_TRAIN_BLEND_PLAYBACK_RATE,
  SYLLABLE_TRAIN_MAX_STEP_MS, SYLLABLE_TRAIN_STEP_MS,
  computeTrainBlendStepMs, decomposeTargetIntoSyllableCars, formatChildFocusFeatureBadge,
  getToneContourSvgPath, playVietnameseToneWebAudioChime, resolveSyllableTrainKeyAction,
  type SyllableToneLabel, type SyllableTrainCar,
} from './syllable-train-helpers';

export * from './syllable-train-helpers';

export interface SyllableTrainMicroDrillProps {
  targetText: string; interactionMode?: InteractionModeType; phonologicalPair?: string | null;
  observedTranscript?: string | null; modelAudioUrl?: string | null; stage?: string;
  feedbackCode?: string | null; disabled?: boolean; defaultOpen?: boolean; onBeforeOpen?: () => void;
}

export function SyllableTrainMicroDrill({
  targetText, interactionMode = 'LISTEN_REPEAT', phonologicalPair = null, observedTranscript = null,
  modelAudioUrl = null, stage = 'IDLE', feedbackCode = null, disabled = false, defaultOpen = false, onBeforeOpen,
}: SyllableTrainMicroDrillProps) {
  const hideTarget = shouldHideTargetTextInChildMode(interactionMode);
  const cars = useMemo(
    () => (hideTarget ? [] : decomposeTargetIntoSyllableCars(targetText, phonologicalPair, observedTranscript)),
    [hideTarget, observedTranscript, phonologicalPair, targetText],
  );
  const firstFocusIndex = useMemo(() => {
    const idx = cars.findIndex(car => car.needsGentleFocus);
    return idx >= 0 ? idx : 0;
  }, [cars]);

  const [sheetOpen, setSheetOpen] = useState<boolean>(defaultOpen);
  const [selectedCarIndex, setSelectedCarIndex] = useState<number>(firstFocusIndex);
  const [blendingIndex, setBlendingIndex] = useState<number | null>(null);
  const [playingModelSpeed, setPlayingModelSpeed] = useState<'slow' | 'normal' | 'blend' | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const htmlAudioRef = useRef<HTMLAudioElement | null>(null);
  const timersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const mountedRef = useRef<boolean>(true);

  const clearPlaybackAndTimers = useCallback(() => {
    for (const timer of timersRef.current) clearTimeout(timer);
    timersRef.current = [];
    if (htmlAudioRef.current) {
      htmlAudioRef.current.onloadedmetadata = null;
      htmlAudioRef.current.onended = null;
      htmlAudioRef.current.onerror = null;
      htmlAudioRef.current.pause();
      htmlAudioRef.current = null;
    }
    if (mountedRef.current) {
      setBlendingIndex(null);
      setPlayingModelSpeed(null);
    }
  }, []);

  useEffect(() => { setSelectedCarIndex(firstFocusIndex); }, [firstFocusIndex, targetText]);

  useEffect(() => {
    if (stage === 'RECORDING') {
      clearPlaybackAndTimers();
      setSheetOpen(false);
    }
  }, [clearPlaybackAndTimers, stage]);

  useEffect(() => {
    mountedRef.current = true;
    const onVisibility = () => {
      if (typeof document !== 'undefined' && document.hidden) clearPlaybackAndTimers();
    };
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility);
    return () => {
      mountedRef.current = false;
      clearPlaybackAndTimers();
      if (audioCtxRef.current) {
        const ctx = audioCtxRef.current;
        audioCtxRef.current = null;
        void ctx.close().catch(() => undefined);
      }
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [clearPlaybackAndTimers]);

  const handleOpenSheet = useCallback(() => {
    if (disabled) return;
    onBeforeOpen?.();
    clearPlaybackAndTimers();
    setSelectedCarIndex(firstFocusIndex);
    setSheetOpen(true);
  }, [clearPlaybackAndTimers, disabled, firstFocusIndex, onBeforeOpen]);

  const handleCloseSheet = useCallback(() => {
    clearPlaybackAndTimers();
    setSheetOpen(false);
  }, [clearPlaybackAndTimers]);

  const handleSelectCar = useCallback((car: SyllableTrainCar) => {
    clearPlaybackAndTimers();
    setSelectedCarIndex(car.index);
    audioCtxRef.current = playVietnameseToneWebAudioChime(car.toneLabel, audioCtxRef.current);
  }, [clearPlaybackAndTimers]);

  const playModelAudioAtRate = useCallback((rate: number, mode: 'slow' | 'normal', fallbackTone: SyllableToneLabel) => {
    if (modelAudioUrl && typeof Audio !== 'undefined') {
      try {
        const clip = new Audio(modelAudioUrl);
        clip.defaultPlaybackRate = rate;
        clip.playbackRate = rate;
        htmlAudioRef.current = clip;
        setPlayingModelSpeed(mode);
        const settle = () => {
          if (htmlAudioRef.current === clip) htmlAudioRef.current = null;
          if (mountedRef.current) setPlayingModelSpeed(null);
        };
        clip.onended = settle;
        clip.onerror = settle;
        void clip.play().catch(() => {
          audioCtxRef.current = playVietnameseToneWebAudioChime(fallbackTone, audioCtxRef.current);
          settle();
        });
        return;
      } catch { /* Fall through to WebAudio chime */ }
    }
    audioCtxRef.current = playVietnameseToneWebAudioChime(fallbackTone, audioCtxRef.current);
  }, [modelAudioUrl]);

  const handleBlendWholeTrain = useCallback(() => {
    if (cars.length === 0) return;
    clearPlaybackAndTimers();
    setPlayingModelSpeed('blend');
    setBlendingIndex(cars[0]!.index);
    setSelectedCarIndex(cars[0]!.index);

    const runChimeFallback = () => {
      cars.forEach((car, idx) => {
        const tid = setTimeout(() => {
          if (!mountedRef.current) return;
          setBlendingIndex(car.index);
          setSelectedCarIndex(car.index);
          audioCtxRef.current = playVietnameseToneWebAudioChime(car.toneLabel, audioCtxRef.current);
        }, idx * SYLLABLE_TRAIN_STEP_MS);
        timersRef.current.push(tid);
      });
      const doneId = setTimeout(() => {
        if (!mountedRef.current) return;
        clearPlaybackAndTimers();
        setSheetOpen(false);
      }, cars.length * SYLLABLE_TRAIN_STEP_MS + SYLLABLE_TRAIN_BLEND_CLOSE_TAIL_MS);
      timersRef.current.push(doneId);
    };

    if (!modelAudioUrl || typeof Audio === 'undefined') {
      runChimeFallback();
      return;
    }

    try {
      const clip = new Audio(modelAudioUrl);
      clip.defaultPlaybackRate = SYLLABLE_TRAIN_BLEND_PLAYBACK_RATE;
      clip.playbackRate = SYLLABLE_TRAIN_BLEND_PLAYBACK_RATE;
      htmlAudioRef.current = clip;
      let closedScheduled = false;
      let carTimers: Array<ReturnType<typeof setTimeout>> = [];
      let safetyTimer: ReturnType<typeof setTimeout> | null = null;

      const scheduleCloseTail = (delayMs: number) => {
        if (closedScheduled) return;
        closedScheduled = true;
        if (safetyTimer !== null) clearTimeout(safetyTimer);
        const closeId = setTimeout(() => {
          if (!mountedRef.current) return;
          clearPlaybackAndTimers();
          setSheetOpen(false);
        }, delayMs);
        timersRef.current.push(closeId);
      };

      const scheduleCarsAndSafety = (durationSec: number | null) => {
        for (const t of carTimers) clearTimeout(t);
        carTimers = [];
        if (safetyTimer !== null) clearTimeout(safetyTimer);
        const stepMs = computeTrainBlendStepMs(durationSec, cars.length, SYLLABLE_TRAIN_BLEND_PLAYBACK_RATE);
        for (let idx = 1; idx < cars.length; idx += 1) {
          const car = cars[idx]!;
          const tid = setTimeout(() => {
            if (!mountedRef.current) return;
            setBlendingIndex(car.index);
            setSelectedCarIndex(car.index);
          }, idx * stepMs);
          carTimers.push(tid);
          timersRef.current.push(tid);
        }
        const estTotalMs =
          typeof durationSec === 'number' && Number.isFinite(durationSec) && durationSec > 0
            ? Math.ceil((durationSec / SYLLABLE_TRAIN_BLEND_PLAYBACK_RATE) * 1000) + SYLLABLE_TRAIN_BLEND_CLOSE_TAIL_MS + 1200
            : Math.max(4500, cars.length * SYLLABLE_TRAIN_MAX_STEP_MS + 1600);
        safetyTimer = setTimeout(() => scheduleCloseTail(0), Math.min(12000, estTotalMs));
        timersRef.current.push(safetyTimer);
      };

      scheduleCarsAndSafety(Number.isFinite(clip.duration) && clip.duration > 0 ? clip.duration : null);
      clip.onloadedmetadata = () => {
        if (mountedRef.current && htmlAudioRef.current === clip && Number.isFinite(clip.duration) && clip.duration > 0) {
          scheduleCarsAndSafety(clip.duration);
        }
      };
      clip.onended = () => {
        if (htmlAudioRef.current === clip) htmlAudioRef.current = null;
        scheduleCloseTail(SYLLABLE_TRAIN_BLEND_CLOSE_TAIL_MS);
      };
      const fallbackOnAudioError = () => {
        if (htmlAudioRef.current === clip) htmlAudioRef.current = null;
        clearPlaybackAndTimers();
        setPlayingModelSpeed('blend');
        runChimeFallback();
      };
      clip.onerror = fallbackOnAudioError;
      void clip.play().catch(fallbackOnAudioError);
    } catch {
      runChimeFallback();
    }
  }, [cars, clearPlaybackAndTimers, modelAudioUrl]);

  const safeSelectedCar = cars[selectedCarIndex] ?? cars[0];

  useEffect(() => {
    if (!sheetOpen || hideTarget || cars.length < 2 || typeof window === 'undefined') return;
    const onKeyDown = (ev: KeyboardEvent) => {
      const action = resolveSyllableTrainKeyAction({
        key: ev.key, ctrlKey: ev.ctrlKey, altKey: ev.altKey, metaKey: ev.metaKey,
        repeat: ev.repeat, defaultPrevented: ev.defaultPrevented, target: ev.target,
      });
      if (!action || !safeSelectedCar) return;
      ev.preventDefault();
      if (action === 'PREV_CAR') handleSelectCar(cars[(safeSelectedCar.index - 1 + cars.length) % cars.length]!);
      else if (action === 'NEXT_CAR') handleSelectCar(cars[(safeSelectedCar.index + 1) % cars.length]!);
      else if (action === 'PLAY_SLOW') { clearPlaybackAndTimers(); playModelAudioAtRate(0.78, 'slow', safeSelectedCar.toneLabel); }
      else if (action === 'PLAY_NORMAL') { clearPlaybackAndTimers(); playModelAudioAtRate(1.0, 'normal', safeSelectedCar.toneLabel); }
      else if (action === 'BLEND_ALL' && playingModelSpeed !== 'blend') handleBlendWholeTrain();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cars, clearPlaybackAndTimers, handleBlendWholeTrain, handleSelectCar, hideTarget, playModelAudioAtRate, playingModelSpeed, safeSelectedCar, sheetOpen]);

  if (hideTarget || cars.length < 2 || !safeSelectedCar) return null;

  const toneContour = getToneContourSvgPath(safeSelectedCar.toneLabel);
  const shouldPulseWarmGold = stage === 'FEEDBACK' && feedbackCode !== 'TARGET_MATCHED';
  const triggerLabel = cars.length <= 3 ? `Tách ${cars.length} tiếng` : `Đoàn tàu ${cars.length} tiếng`;

  return (
    <>
      <button type="button" className={shouldPulseWarmGold ? 'chip-btn syllable-train-open-pill syllable-train-open-pulse' : 'chip-btn syllable-train-open-pill'} disabled={disabled} onClick={handleOpenSheet} data-testid="child.practice.syllable-train-open">
        <PopIcon name="layers" size={15} />
        <span>{triggerLabel}</span>
      </button>
      <Sheet open={sheetOpen} onClose={handleCloseSheet} title="Đoàn Tàu Tách Tiếng" subtitle="Chạm từng toa để nghe giai điệu thanh & xem gợi ý miệng, rồi nghe mẫu ghép cả từ nhé" side="right" testId="syllable-train.sheet">
        <div className="syllable-train-sheet-body">
          <div className="syllable-train-track-scroll" role="group" aria-label="Đoàn tàu tách từng tiếng tiếng Việt">
            <div className="syllable-train-track-row">
              <div className="syllable-train-locomotive" aria-hidden="true">
                <svg viewBox="0 0 88 76" className="syllable-train-loco-svg">
                  <rect x="10" y="28" width="66" height="32" rx="10" fill="#0f766e" stroke="#134e4a" strokeWidth="2" />
                  <rect x="14" y="14" width="32" height="20" rx="6" fill="#14b8a6" stroke="#134e4a" strokeWidth="2" />
                  <rect x="20" y="18" width="20" height="11" rx="3" fill="#fef9c3" />
                  <rect x="56" y="14" width="11" height="15" rx="3" fill="#f59e0b" stroke="#78350f" strokeWidth="1.8" />
                  <circle cx="62" cy="8" r="4" fill="#fde68a" opacity="0.85" />
                  <circle cx="26" cy="62" r="9" fill="#334155" stroke="#fde047" strokeWidth="2.2" />
                  <circle cx="58" cy="62" r="9" fill="#334155" stroke="#fde047" strokeWidth="2.2" />
                  <line x1="76" y1="45" x2="87" y2="45" stroke="#78350f" strokeWidth="3.2" />
                </svg>
                <span className="syllable-train-loco-tag">Đầu tàu</span>
              </div>
              {cars.map(car => {
                const isSelected = car.index === safeSelectedCar.index;
                const lanternLit = isSelected || blendingIndex === car.index || car.needsGentleFocus;
                return (
                  <button key={`${car.index}-${car.syllable}`} type="button" aria-pressed={isSelected} data-testid={`syllable-train.car-${car.index}`} data-needs-focus={car.needsGentleFocus ? 'true' : 'false'} className={isSelected ? (car.needsGentleFocus ? 'syllable-train-car syllable-train-car-active syllable-train-car-focus' : 'syllable-train-car syllable-train-car-active') : (car.needsGentleFocus ? 'syllable-train-car syllable-train-car-focus' : 'syllable-train-car')} onClick={() => handleSelectCar(car)}>
                    <svg viewBox="0 0 84 26" className="syllable-train-lantern-svg" aria-hidden="true">
                      <line x1="0" y1="22" x2="84" y2="22" stroke="#94a3b8" strokeWidth="2" />
                      <circle cx="42" cy="11" r={lanternLit ? '8' : '5.5'} fill={lanternLit ? '#fde047' : '#e2e8f0'} stroke={lanternLit ? '#d97706' : '#94a3b8'} strokeWidth="1.8" />
                    </svg>
                    <span className="syllable-train-car-step">{`Toa ${car.index + 1}`}</span>
                    <strong className="syllable-train-car-word">{car.syllable}</strong>
                    <span className="syllable-train-car-tone">{`Thanh ${car.toneLabel}`}</span>
                    {car.needsGentleFocus && <span className="syllable-train-focus-pill">Chạm nghe kỹ</span>}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="syllable-train-inspector" data-testid="syllable-train.inspector" role="region" aria-label={`Chi tiết toa số ${safeSelectedCar.index + 1}`}>
            <div className="syllable-train-inspector-top">
              <div className="syllable-train-hero-word-box">
                <span className="syllable-train-hero-kicker">{`Toa ${safeSelectedCar.index + 1} / ${cars.length}`}</span>
                <strong className="syllable-train-hero-word" data-testid="syllable-train.active-syllable">{safeSelectedCar.syllable}</strong>
                <div className="syllable-train-badges">
                  <span className="badge badge-done">{`Thanh ${safeSelectedCar.toneLabel}`}</span>
                  {safeSelectedCar.focusFeature && <span className="badge badge-info">{formatChildFocusFeatureBadge(safeSelectedCar.syllable, safeSelectedCar.focusFeature)}</span>}
                </div>
              </div>
              <div className="syllable-train-contour-box">
                <span className="syllable-train-contour-label">Đường lượn thanh điệu</span>
                <svg viewBox="0 0 120 52" className="syllable-train-contour-svg" role="img" aria-label={`Đường lượn thanh ${safeSelectedCar.toneLabel}`} data-testid="syllable-train.tone-curve">
                  <rect x="2" y="2" width="116" height="48" rx="10" fill="#fffbeb" stroke="#fde68a" strokeWidth="1.5" />
                  <line x1="12" y1="26" x2="108" y2="26" stroke="#cbd5e1" strokeWidth="1" strokeDasharray="4 3" />
                  <path d={toneContour.pathD} fill="none" stroke="#0f766e" strokeWidth="3.5" strokeLinecap="round" />
                  {toneContour.midSparkle && <circle cx={toneContour.midSparkle.x} cy={toneContour.midSparkle.y} r="3.8" fill="#f59e0b" />}
                  <circle cx={toneContour.endX} cy={toneContour.endY} r="5" fill="#facc15" stroke="#0f766e" strokeWidth="2" />
                </svg>
              </div>
            </div>
            <p className="syllable-train-mouth-cue" data-testid="syllable-train.mouth-cue">
              <PopIcon name="sparkles" size={16} />
              <span>{safeSelectedCar.childMouthCue}</span>
            </p>
          </div>
          <div className="syllable-train-actions">
            <div className="syllable-train-audio-row">
              <button type="button" className={playingModelSpeed === 'slow' ? 'secondary syllable-train-speed-btn active' : 'secondary syllable-train-speed-btn'} onClick={() => { clearPlaybackAndTimers(); playModelAudioAtRate(0.78, 'slow', safeSelectedCar.toneLabel); }} data-testid="syllable-train.play-slow">
                <PopIcon name="turtle" size={16} />
                <span>Nghe chậm cả từ</span>
              </button>
              <button type="button" className={playingModelSpeed === 'normal' ? 'secondary syllable-train-speed-btn active' : 'secondary syllable-train-speed-btn'} onClick={() => { clearPlaybackAndTimers(); playModelAudioAtRate(1.0, 'normal', safeSelectedCar.toneLabel); }} data-testid="syllable-train.play-normal">
                <PopIcon name="volume-wave" size={16} />
                <span>Nghe chuẩn cả từ</span>
              </button>
            </div>
            <button type="button" className="pop-btn pop-btn-primary syllable-train-blend-btn" disabled={playingModelSpeed === 'blend'} onClick={handleBlendWholeTrain} data-testid="syllable-train.blend-all">
              <PopIcon name="play" size={18} />
              <span>{playingModelSpeed === 'blend' ? 'Đang ghép từng toa tàu…' : 'Ghép cả đoàn tàu'}</span>
            </button>
          </div>
        </div>
      </Sheet>
    </>
  );
}
