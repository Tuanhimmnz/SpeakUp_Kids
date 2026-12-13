'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { attachWebAudioLosslessWavTap, type WebAudioLosslessWavTap } from '../components/speech-games/voice-turn-recorder';
import { configureCrossOriginSampleAudio } from '../_ui/kinetic-primitives';
import { resolveMediaHref } from '../_ui/media-url';

export const SELF_COMPARE_GAP_MS = 320;

export function replaceSelfVoiceObjectUrl(
  previousUrl: string,
  payload: Blob,
  urlApi: Pick<typeof URL, 'createObjectURL' | 'revokeObjectURL'> = URL,
): string {
  if (previousUrl) {
    try { urlApi.revokeObjectURL(previousUrl); } catch { /* ignore already revoked */ }
  }
  return urlApi.createObjectURL(payload);
}

export interface UseLessonAudioOptions {
  readonly apiUrl: string;
  readonly modelAudio: string | null | undefined;
  readonly playbackRate: 0.8 | 1;
  readonly needsConsent: boolean;
  readonly consentRequiredMsg: string;
  readonly scoringBusy: boolean;
  readonly turnResetKey: string;
  readonly initialSelfAudioUrl?: string;
  readonly onRecordedBlob: (blob: Blob) => void;
  readonly onRetryAlert: (message: string) => void;
  readonly onStatusNotice: (message: string) => void;
}

export function useLessonAudio({
  apiUrl, modelAudio, playbackRate, needsConsent, consentRequiredMsg,
  scoringBusy, turnResetKey, initialSelfAudioUrl = '', onRecordedBlob, onRetryAlert, onStatusNotice,
}: UseLessonAudioOptions) {
  const [playingModel, setPlayingModel] = useState(false);
  const [playingSelf, setPlayingSelf] = useState(false);
  const [comparingSlow, setComparingSlow] = useState(false);
  const [recording, setRecording] = useState(false);
  const [selfAudioUrl, setSelfAudioUrl] = useState(initialSelfAudioUrl);

  const modelAudioRef = useRef<HTMLAudioElement | null>(null);
  const selfAudioRef = useRef<HTMLAudioElement | null>(null);
  const compareTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const pcmTapRef = useRef<WebAudioLosslessWavTap | null>(null);
  const selfUrlRef = useRef(initialSelfAudioUrl);
  const prevTurnKeyRef = useRef(turnResetKey);
  const mountedRef = useRef(true);

  const revokeCurrentSelfUrl = useCallback(() => {
    if (selfUrlRef.current && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      try { URL.revokeObjectURL(selfUrlRef.current); } catch { /* ignore preview URL */ }
    }
    selfUrlRef.current = '';
  }, []);

  const stopPlayback = useCallback(() => {
    if (compareTimerRef.current !== null) { clearTimeout(compareTimerRef.current); compareTimerRef.current = null; }
    modelAudioRef.current?.pause(); selfAudioRef.current?.pause();
    if (mountedRef.current) { setPlayingModel(false); setPlayingSelf(false); setComparingSlow(false); }
  }, []);

  const clearSelfAudio = useCallback(() => {
    revokeCurrentSelfUrl();
    if (mountedRef.current) setSelfAudioUrl('');
  }, [revokeCurrentSelfUrl]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (compareTimerRef.current !== null) clearTimeout(compareTimerRef.current);
      pcmTapRef.current?.dispose();
      if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
      streamRef.current?.getTracks().forEach(t => t.stop());
      modelAudioRef.current?.pause(); selfAudioRef.current?.pause();
      revokeCurrentSelfUrl();
    };
  }, [revokeCurrentSelfUrl]);

  useEffect(() => {
    if (prevTurnKeyRef.current !== turnResetKey) {
      prevTurnKeyRef.current = turnResetKey;
      stopPlayback();
      clearSelfAudio();
    }
  }, [clearSelfAudio, stopPlayback, turnResetKey]);

  const playNorthernModel = useCallback(() => {
    if (playingModel && !comparingSlow) { stopPlayback(); return; }
    if (!modelAudio || typeof Audio === 'undefined') return;
    const resolved = resolveMediaHref(apiUrl, modelAudio);
    if (!resolved) return;
    stopPlayback();
    const el = modelAudioRef.current ?? (modelAudioRef.current = new Audio());
    configureCrossOriginSampleAudio(el, resolved);
    el.src = resolved; el.defaultPlaybackRate = playbackRate; el.playbackRate = playbackRate;
    setPlayingModel(true);
    el.onended = () => mountedRef.current && setPlayingModel(false);
    el.onerror = () => mountedRef.current && setPlayingModel(false);
    void el.play().catch(() => mountedRef.current && setPlayingModel(false));
  }, [apiUrl, comparingSlow, modelAudio, playbackRate, playingModel, stopPlayback]);

  const playSelfVoice = useCallback((rate: 0.8 | 1 = 1) => {
    if (playingSelf && !comparingSlow) { stopPlayback(); return; }
    const targetUrl = selfUrlRef.current;
    if (!targetUrl || typeof Audio === 'undefined') return;
    stopPlayback();
    const el = selfAudioRef.current ?? (selfAudioRef.current = new Audio());
    el.src = targetUrl; el.defaultPlaybackRate = rate; el.playbackRate = rate;
    setPlayingSelf(true);
    el.onended = () => mountedRef.current && setPlayingSelf(false);
    el.onerror = () => mountedRef.current && setPlayingSelf(false);
    void el.play().catch(() => mountedRef.current && setPlayingSelf(false));
  }, [comparingSlow, playingSelf, stopPlayback]);

  const playCompareSlow = useCallback(() => {
    if (comparingSlow) { stopPlayback(); return; }
    if (!selfUrlRef.current || typeof Audio === 'undefined') return;
    stopPlayback();
    const launchChildSlow = () => {
      if (!mountedRef.current || !selfUrlRef.current) return;
      setPlayingModel(false);
      const childEl = selfAudioRef.current ?? (selfAudioRef.current = new Audio());
      childEl.src = selfUrlRef.current; childEl.defaultPlaybackRate = 0.8; childEl.playbackRate = 0.8;
      setPlayingSelf(true);
      const finish = () => mountedRef.current && (setPlayingSelf(false), setComparingSlow(false));
      childEl.onended = finish; childEl.onerror = finish;
      void childEl.play().catch(finish);
    };
    const resolvedModel = modelAudio ? resolveMediaHref(apiUrl, modelAudio) : '';
    setComparingSlow(true);
    if (!resolvedModel) { launchChildSlow(); return; }
    setPlayingModel(true);
    const modelEl = modelAudioRef.current ?? (modelAudioRef.current = new Audio());
    configureCrossOriginSampleAudio(modelEl, resolvedModel);
    modelEl.src = resolvedModel; modelEl.defaultPlaybackRate = 0.8; modelEl.playbackRate = 0.8;
    const afterModel = () => {
      if (!mountedRef.current) return;
      setPlayingModel(false);
      compareTimerRef.current = setTimeout(launchChildSlow, SELF_COMPARE_GAP_MS);
    };
    modelEl.onended = afterModel; modelEl.onerror = afterModel;
    void modelEl.play().catch(afterModel);
  }, [apiUrl, comparingSlow, modelAudio, stopPlayback]);

  const toggleRecording = useCallback(async () => {
    if (scoringBusy) return;
    if (recording) {
      if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
      setRecording(false); return;
    }
    if (needsConsent) { onRetryAlert(consentRequiredMsg); return; }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      onStatusNotice('Thiết bị chưa bật micro. Bé có thể dùng nút hoàn thành lượt bên dưới.'); return;
    }
    try {
      onRetryAlert(''); stopPlayback();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      streamRef.current = stream;
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find(t => MediaRecorder.isTypeSupported(t)) ?? '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 96000 }) : new MediaRecorder(stream);
      recorderRef.current = recorder;
      pcmTapRef.current?.dispose();
      const wavTap = attachWebAudioLosslessWavTap(stream);
      pcmTapRef.current = wavTap;
      const chunks: Blob[] = [];
      recorder.ondataavailable = ev => ev.data.size > 0 && chunks.push(ev.data);
      recorder.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        if (mountedRef.current) setRecording(false);
        const wavBlob = wavTap?.stopAndEncodeWav() ?? null;
        if (pcmTapRef.current === wavTap) pcmTapRef.current = null;
        const payload = wavBlob && wavBlob.size > 44 ? wavBlob : new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
          const nextUrl = replaceSelfVoiceObjectUrl(selfUrlRef.current, payload);
          selfUrlRef.current = nextUrl;
          if (mountedRef.current) setSelfAudioUrl(nextUrl);
        }
        onRecordedBlob(payload);
      };
      recorder.start(150); setRecording(true);
    } catch {
      onStatusNotice('Micro chưa mở quyền. Mình có thể bấm nút hoàn thành lượt không cần micro nhé.');
    }
  }, [consentRequiredMsg, needsConsent, onRecordedBlob, onRetryAlert, onStatusNotice, recording, scoringBusy, stopPlayback]);

  return {
    playingModel, playingSelf, comparingSlow, recording,
    hasSelfAudio: Boolean(selfAudioUrl), selfAudioUrl,
    stopPlayback, clearSelfAudio, playNorthernModel, playSelfVoice, playCompareSlow, toggleRecording,
  };
}
