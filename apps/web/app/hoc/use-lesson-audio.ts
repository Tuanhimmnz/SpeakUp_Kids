'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
export { attachWebAudioLosslessWavTap } from '../components/speech-games/voice-turn-recorder';
import { buildSafariOpenHintVi, detectIosInAppBrowser } from '../_ui/ios-safe-audio';
import { startIosOneShotAudioCapture, type ActiveIosOneShotCapture } from '../_ui/ios-voice-capture';
import { configureCrossOriginSampleAudio } from '../_ui/kinetic-primitives';
import { resolveMediaHref } from '../_ui/media-url';
import { resumeSharedMediaAudioContext } from '../_ui/voice-visualizer';

export const SELF_COMPARE_GAP_MS = 320;
export const MIN_LESSON_RECORDING_BYTES = 45;
export const MIN_LESSON_RECORDING_MS = 150;

export function isUsableLessonRecording(payload: Pick<Blob, 'size'> | null | undefined, elapsedMs: number): boolean {
  return Boolean(payload && payload.size >= MIN_LESSON_RECORDING_BYTES && elapsedMs >= MIN_LESSON_RECORDING_MS);
}

export function replaceSelfVoiceObjectUrl(
  previousUrl: string, payload: Blob, urlApi: Pick<typeof URL, 'createObjectURL' | 'revokeObjectURL'> = URL,
): string {
  if (previousUrl) { try { urlApi.revokeObjectURL(previousUrl); } catch { /* ignore */ } }
  return urlApi.createObjectURL(payload);
}

export interface UseLessonAudioOptions {
  readonly apiUrl: string; readonly modelAudio: string | null | undefined;
  readonly playbackRate: 0.8 | 1; readonly needsConsent: boolean;
  readonly consentRequiredMsg: string; readonly scoringBusy: boolean;
  readonly turnResetKey: string; readonly initialSelfAudioUrl?: string;
  readonly onBeforeOpenMic?: () => void;
  readonly onRecordedBlob: (blob: Blob) => void;
  readonly onRetryAlert: (message: string) => void;
  readonly onStatusNotice: (message: string) => void;
}

export function useLessonAudio({
  apiUrl, modelAudio, playbackRate, needsConsent, consentRequiredMsg,
  scoringBusy, turnResetKey, initialSelfAudioUrl = '', onBeforeOpenMic,
  onRecordedBlob, onRetryAlert, onStatusNotice,
}: UseLessonAudioOptions) {
  const [playingModel, setPlayingModel] = useState(false);
  const [playingSelf, setPlayingSelf] = useState(false);
  const [comparingSlow, setComparingSlow] = useState(false);
  const [recording, setRecording] = useState(false);
  const [selfAudioUrl, setSelfAudioUrl] = useState(initialSelfAudioUrl);
  const modelAudioRef = useRef<HTMLAudioElement | null>(null);
  const selfAudioRef = useRef<HTMLAudioElement | null>(null);
  const compareTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const playbackWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const captureRef = useRef<ActiveIosOneShotCapture | null>(null);
  const selfUrlRef = useRef(initialSelfAudioUrl);
  const prevTurnKeyRef = useRef(turnResetKey);
  const mountedRef = useRef(true);
  const openingMicRef = useRef(false);
  const recordEpochRef = useRef(0);

  const clearWatchdog = useCallback(() => {
    if (playbackWatchdogRef.current !== null) { clearTimeout(playbackWatchdogRef.current); playbackWatchdogRef.current = null; }
  }, []);

  const revokeCurrentSelfUrl = useCallback(() => {
    if (selfUrlRef.current && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      try { URL.revokeObjectURL(selfUrlRef.current); } catch { /* ignore */ }
    }
    selfUrlRef.current = '';
  }, []);

  const abortActiveCapture = useCallback(() => {
    recordEpochRef.current += 1; openingMicRef.current = false;
    const active = captureRef.current; captureRef.current = null;
    active?.abort();
    if (mountedRef.current) setRecording(false);
  }, []);

  const stopPlayback = useCallback(() => {
    clearWatchdog();
    if (compareTimerRef.current !== null) { clearTimeout(compareTimerRef.current); compareTimerRef.current = null; }
    modelAudioRef.current?.pause(); selfAudioRef.current?.pause();
    if (mountedRef.current) { setPlayingModel(false); setPlayingSelf(false); setComparingSlow(false); }
  }, [clearWatchdog]);

  const armWatchdog = useCallback((ms = 6500) => {
    clearWatchdog();
    playbackWatchdogRef.current = setTimeout(() => { stopPlayback(); }, ms);
  }, [clearWatchdog, stopPlayback]);

  const clearSelfAudio = useCallback(() => { revokeCurrentSelfUrl(); if (mountedRef.current) setSelfAudioUrl(''); }, [revokeCurrentSelfUrl]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false; clearWatchdog();
      if (compareTimerRef.current !== null) clearTimeout(compareTimerRef.current);
      abortActiveCapture(); modelAudioRef.current?.pause(); selfAudioRef.current?.pause(); revokeCurrentSelfUrl();
    };
  }, [abortActiveCapture, clearWatchdog, revokeCurrentSelfUrl]);

  useEffect(() => {
    if (prevTurnKeyRef.current !== turnResetKey) { prevTurnKeyRef.current = turnResetKey; abortActiveCapture(); stopPlayback(); clearSelfAudio(); }
  }, [abortActiveCapture, clearSelfAudio, stopPlayback, turnResetKey]);

  const playNorthernModel = useCallback(() => {
    if (playingModel && !comparingSlow) { stopPlayback(); return; }
    const resolved = modelAudio && typeof Audio !== 'undefined' ? resolveMediaHref(apiUrl, modelAudio) : '';
    if (!resolved) return;
    resumeSharedMediaAudioContext(); stopPlayback();
    const el = modelAudioRef.current ?? (modelAudioRef.current = new Audio());
    configureCrossOriginSampleAudio(el, resolved);
    el.src = resolved; el.defaultPlaybackRate = playbackRate; el.playbackRate = playbackRate; setPlayingModel(true);
    armWatchdog(6500);
    const done = () => { clearWatchdog(); if (mountedRef.current) setPlayingModel(false); };
    el.onended = done; el.onerror = done; void el.play().catch(done);
  }, [apiUrl, armWatchdog, clearWatchdog, comparingSlow, modelAudio, playbackRate, playingModel, stopPlayback]);

  const playSelfVoice = useCallback((rate: 0.8 | 1 = 1) => {
    if (playingSelf && !comparingSlow) { stopPlayback(); return; }
    const targetUrl = selfUrlRef.current;
    if (!targetUrl || typeof Audio === 'undefined') return;
    resumeSharedMediaAudioContext(); stopPlayback();
    const el = selfAudioRef.current ?? (selfAudioRef.current = new Audio());
    el.src = targetUrl; el.defaultPlaybackRate = rate; el.playbackRate = rate; setPlayingSelf(true);
    armWatchdog(8500);
    const done = () => { clearWatchdog(); if (mountedRef.current) setPlayingSelf(false); };
    el.onended = done; el.onerror = done; void el.play().catch(done);
  }, [armWatchdog, clearWatchdog, comparingSlow, playingSelf, stopPlayback]);

  const playCompareSlow = useCallback(() => {
    if (comparingSlow) { stopPlayback(); return; }
    if (!selfUrlRef.current || typeof Audio === 'undefined') return;
    resumeSharedMediaAudioContext(); stopPlayback(); armWatchdog(14000);
    const launchChildSlow = () => {
      if (!mountedRef.current || !selfUrlRef.current) return;
      setPlayingModel(false);
      const childEl = selfAudioRef.current ?? (selfAudioRef.current = new Audio());
      childEl.src = selfUrlRef.current; childEl.defaultPlaybackRate = 0.8; childEl.playbackRate = 0.8; setPlayingSelf(true);
      const finish = () => { clearWatchdog(); if (mountedRef.current) { setPlayingSelf(false); setComparingSlow(false); } };
      childEl.onended = finish; childEl.onerror = finish; void childEl.play().catch(finish);
    };
    const resolvedModel = modelAudio ? resolveMediaHref(apiUrl, modelAudio) : '';
    setComparingSlow(true);
    if (!resolvedModel) { launchChildSlow(); return; }
    setPlayingModel(true);
    const modelEl = modelAudioRef.current ?? (modelAudioRef.current = new Audio());
    configureCrossOriginSampleAudio(modelEl, resolvedModel);
    modelEl.src = resolvedModel; modelEl.defaultPlaybackRate = 0.8; modelEl.playbackRate = 0.8;
    const afterModel = () => { if (mountedRef.current) { setPlayingModel(false); compareTimerRef.current = setTimeout(launchChildSlow, SELF_COMPARE_GAP_MS); } };
    modelEl.onended = afterModel; modelEl.onerror = afterModel; void modelEl.play().catch(afterModel);
  }, [apiUrl, armWatchdog, clearWatchdog, comparingSlow, modelAudio, stopPlayback]);

  const toggleRecording = useCallback(async (preOpenedStream?: MediaStream | Promise<MediaStream> | null) => {
    if (scoringBusy || openingMicRef.current) return;
    if (recording) { captureRef.current?.stop(); setRecording(false); return; }
    if (needsConsent) { onRetryAlert(consentRequiredMsg); return; }
    openingMicRef.current = true; const myEpoch = ++recordEpochRef.current;
    try {
      const capturePromise = startIosOneShotAudioCapture({
        preOpenedStream, maxDurationMs: 12000,
        isStillCurrent: () => mountedRef.current && recordEpochRef.current === myEpoch,
        onFinalized: ({ blob: payload, elapsedMs }) => {
          if (captureRef.current === session) captureRef.current = null;
          if (mountedRef.current) setRecording(false);
          if (!isUsableLessonRecording(payload, elapsedMs)) {
            onStatusNotice('Chưa nghe rõ tiếng bé, bé bấm thu rồi nói rõ từng tiếng nhé.'); return;
          }
          if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
            const nextUrl = replaceSelfVoiceObjectUrl(selfUrlRef.current, payload);
            selfUrlRef.current = nextUrl; if (mountedRef.current) setSelfAudioUrl(nextUrl);
          }
          onRecordedBlob(payload);
        },
      });
      onBeforeOpenMic?.(); onRetryAlert(''); stopPlayback();
      const session = await capturePromise;
      openingMicRef.current = false;
      if (!session) return;
      captureRef.current = session; setRecording(true);
    } catch {
      openingMicRef.current = false;
      const inApp = detectIosInAppBrowser();
      onStatusNotice(inApp.isInApp ? buildSafariOpenHintVi(inApp.appName) : 'Micro chưa mở quyền. Mình có thể bấm nút hoàn thành lượt không cần micro nhé.');
    }
  }, [consentRequiredMsg, needsConsent, onBeforeOpenMic, onRecordedBlob, onRetryAlert, onStatusNotice, recording, scoringBusy, stopPlayback]);

  return {
    playingModel, playingSelf, comparingSlow, recording,
    hasSelfAudio: Boolean(selfAudioUrl), selfAudioUrl,
    stopPlayback, clearSelfAudio, playNorthernModel, playSelfVoice, playCompareSlow, toggleRecording,
  };
}
