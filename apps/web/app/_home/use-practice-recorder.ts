'use client';

import { useCallback, useRef, useState } from 'react';
import type { ExerciseSnapshot } from '@speakup/contracts';
import { attachWebAudioLosslessWavTap, encodeFloat32ChunksToWavBlob, type WebAudioLosslessWavTap } from '../components/speech-games/voice-turn-recorder';
import type { SessionRecordedClip } from '../_ui/child-practice-view';
import { friendlyPracticeError } from '../_ui/error-messages';
import {
  acquireIosSafeMicStream, canBrowserCaptureMicrophoneAudio, createUnlockedAudioContextInGesture,
  ensureAudioContextRunning, pickIosSafeRecorderMimeType, requestAndStopMediaRecorder,
  resolveRecordedBlobMimeType, safeCloseAudioContext, startMediaRecorderWithTimeslice,
  stopMediaStreamTracks, tryDecodeMediaBlobTo16kWav,
} from '../_ui/ios-safe-audio';
import type { SamplePlaybackController } from '../_ui/sample-playback-guard';
import { resumeSharedMediaAudioContext } from '../_ui/voice-visualizer';
import { HOME_API_URL, callHomeApi, type HomeAttempt, type HomeChild, type HomeProgress } from './home-types';
import { pollAttemptToTerminal, reserveSessionAttempt, scoreDirectPracticeViaVoiceLab, type ReservedAttemptInfo } from './practice-attempt-api';

export function usePracticeRecorder(params: {
  token: string; tokenRef: React.MutableRefObject<string>; child: HomeChild | undefined; childId: string;
  selectedChildIdRef: React.MutableRefObject<string>; exercise: ExerciseSnapshot | undefined; exerciseId: string;
  consentBusy: boolean; accountBusy: boolean; routineDoneOpen: boolean;
  playingModelAudio: boolean; speakerTailCooldown: boolean;
  assentDeclinedByChild: Record<string, boolean>;
  samplePlaybackRef: React.MutableRefObject<SamplePlaybackController | null>;
  mountedRef: React.MutableRefObject<boolean>; stopModelAudio: () => void;
  refreshStickers: (targetChildId: string, credential?: string) => Promise<void>;
  onAssentAutoGranted: (targetChildId: string, grantedAt: string | null) => void;
  onError: (msg: string) => void;
}) {
  const {
    token, tokenRef, child, childId, selectedChildIdRef, exercise, exerciseId,
    consentBusy, accountBusy, routineDoneOpen, assentDeclinedByChild,
    mountedRef, stopModelAudio, refreshStickers, onAssentAutoGranted, onError,
  } = params;

  const [stage, setStage] = useState('IDLE');
  const [seconds, setSeconds] = useState(0);
  const [sessionNotice, setSessionNotice] = useState('');
  const [attempt, setAttempt] = useState<HomeAttempt | null>(null);
  const [progress, setProgress] = useState<HomeProgress | null>(null);
  const [activeRecordStream, setActiveRecordStream] = useState<MediaStream | null>(null);
  const [localRecordedAudioUrl, setLocalRecordedAudioUrl] = useState<string | null>(null);
  const [recentRecordings, setRecentRecordings] = useState<SessionRecordedClip[]>([]);

  const recordedBlobUrlsRef = useRef<string[]>([]);
  const recorder = useRef<MediaRecorder | null>(null);
  const pcmTapRef = useRef<WebAudioLosslessWavTap | null>(null);
  const webAudioFinalizeRef = useRef<(() => void) | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const currentAttempt = useRef<string | null>(null);
  const currentSession = useRef<{ id: string; childId: string; exerciseId: string } | null>(null);
  const reservationKey = useRef<{ sessionId: string; key: string } | null>(null);
  const recordingEpoch = useRef(0);
  const pendingMicrophone = useRef(false);
  const uploadBytes = useRef<Blob | null>(null);
  const practiceUploadAbortRef = useRef<AbortController | null>(null);
  const unfinishedPracticeRef = useRef<{ sessionId: string; attemptId: string | null; childId: string } | null>(null);

  const busy = consentBusy || accountBusy || !['IDLE', 'FEEDBACK', 'INTERRUPTED', 'ERROR'].includes(stage);

  const saveUnfinishedPracticeRef = useCallback(
    (entry: { sessionId: string; attemptId: string | null; childId: string } | null) => { unfinishedPracticeRef.current = entry; },
    [],
  );

  const cancelUnfinishedPracticeKeepalive = useCallback(
    (entry: { sessionId?: string | null; attemptId?: string | null } | null, credential = tokenRef.current) => {
      if (!entry || !credential || !entry.sessionId) return;
      void fetch(HOME_API_URL + '/sessions/' + entry.sessionId + '/cancellation', {
        method: 'PUT', keepalive: true, headers: { Authorization: 'Bearer ' + credential },
      }).catch(() => undefined);
    },
    [tokenRef],
  );

  const finishRecording = useCallback(() => {
    if (recorder.current?.state === 'recording') { requestAndStopMediaRecorder(recorder.current); return; }
    if (webAudioFinalizeRef.current) { const fn = webAudioFinalizeRef.current; webAudioFinalizeRef.current = null; fn(); }
  }, []);

  const stopRecording = useCallback(() => {
    stopModelAudio();
    const active = pendingMicrophone.current || recorder.current?.state === 'recording' || Boolean(webAudioFinalizeRef.current);
    recordingEpoch.current++;
    pendingMicrophone.current = false; webAudioFinalizeRef.current = null;
    practiceUploadAbortRef.current?.abort(); practiceUploadAbortRef.current = null;
    pcmTapRef.current?.dispose(); pcmTapRef.current = null;
    if (recorder.current?.state === 'recording') { try { recorder.current.stop(); } catch { /* ignore */ } }
    recorder.current = null;
    stopMediaStreamTracks(stream.current); stream.current = null;
    setActiveRecordStream(null);
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    return active;
  }, [stopModelAudio]);

  const clearRecordedAudioHistory = useCallback(() => {
    for (const u of recordedBlobUrlsRef.current) URL.revokeObjectURL(u);
    recordedBlobUrlsRef.current = [];
    setRecentRecordings([]); setLocalRecordedAudioUrl(null);
  }, []);

  const resetPractice = useCallback(() => {
    setSessionNotice('');
    practiceUploadAbortRef.current?.abort(); practiceUploadAbortRef.current = null;
    stopRecording(); saveUnfinishedPracticeRef(null);
    currentAttempt.current = null; currentSession.current = null;
    reservationKey.current = null; uploadBytes.current = null;
    setLocalRecordedAudioUrl(null); setAttempt(null); setProgress(null); setStage('IDLE');
  }, [saveUnfinishedPracticeRef, stopRecording]);

  const poll = (id: string) =>
    pollAttemptToTerminal({
      id, token, activeChildId: childId, mountedRef, currentAttemptRef: currentAttempt,
      selectedChildIdRef, uploadBytesRef: uploadBytes, saveUnfinishedPracticeRef, refreshStickers,
      onStage: setStage, onAttempt: setAttempt, onProgress: setProgress,
      onTerminalClipUpdate: (clipId, transcriptVal, decisionText, matched) => {
        setRecentRecordings(prev => prev.map(c => (c.id === clipId ? { ...c, transcript: transcriptVal, decisionLabel: decisionText, matched } : c)));
      },
      onError,
    });

  async function upload(id: string, bytes: Blob) {
    if (!mountedRef.current || currentAttempt.current !== id) return;
    practiceUploadAbortRef.current?.abort();
    const uploadController = new AbortController();
    practiceUploadAbortRef.current = uploadController;
    setStage('UPLOADING');
    try {
      await callHomeApi('/attempts/' + id + '/audio', 'PUT', bytes, { 'Content-Type': bytes.type || 'audio/webm' }, token, uploadController.signal);
    } finally {
      if (practiceUploadAbortRef.current === uploadController) practiceUploadAbortRef.current = null;
    }
    if (!mountedRef.current || currentAttempt.current !== id) return;
    saveUnfinishedPracticeRef(null);
    await poll(id);
  }

  async function record(recordOpts?: { readonly preOpenedStream?: MediaStream | Promise<MediaStream> | null; readonly targetExerciseOverride?: ExerciseSnapshot }) {
    setSessionNotice('');
    const targetEx = recordOpts?.targetExerciseOverride ?? exercise;
    if (routineDoneOpen || pendingMicrophone.current || stage === 'UPLOADING' || stage === 'WAITING' || !targetEx || busy) return;
    if (child && !child.consentActive) {
      onError('Hồ sơ bé chưa bật cho phép thu âm micro. Ba mẹ bấm bật cho phép micro cho bé để bắt đầu nhé.'); return;
    }
    if (child && child.ageBand === '7-8' && Boolean(childId && assentDeclinedByChild[childId])) {
      onError('Con đang chọn tạm nghỉ micro. Khi con sẵn sàng, hãy bấm "Con sẵn sàng!" để mở micro nhé.'); return;
    }
    if (!recordOpts?.preOpenedStream && !canBrowserCaptureMicrophoneAudio()) {
      setStage('ERROR'); onError('Thiết bị chưa hỗ trợ ghi âm. Vui lòng mở bằng Safari trên HTTPS hoặc localhost.'); return;
    }
    // Line 1 inside user tap gesture: invoke getUserMedia BEFORE stopModelAudio / AudioContext / setState!
    const pendingMicPromise: Promise<MediaStream> = recordOpts?.preOpenedStream
      ? Promise.resolve(recordOpts.preOpenedStream)
      : acquireIosSafeMicStream({ echoCancellation: true, noiseSuppression: true, autoGainControl: true });
    stopModelAudio(); resumeSharedMediaAudioContext();
    const gestureAudioCtx = createUnlockedAudioContextInGesture();
    const isDirectVoiceLabTrial = !child?.id;
    const activeChildId = child?.id ?? '';
    const activeExerciseId = targetEx.id || exerciseId;
    const activeChildAgeBand = child?.ageBand ?? '4-6';
    const activeChildAssentGrantedAt = child?.assentGrantedAt;
    const activeTargetLabel = targetEx.targetText ?? '';
    const activeContrastLabel = targetEx.minimalPairText ?? null;
    const activeAcceptedAnswers = targetEx.acceptedAnswers ?? null;
    const activeTitleLabel = targetEx.title ?? activeTargetLabel;
    const activeInteractionMode = targetEx.interactionMode;
    const epoch = ++recordingEpoch.current;
    const isCurrent = () => mountedRef.current && recordingEpoch.current === epoch;
    pendingMicrophone.current = true; webAudioFinalizeRef.current = null;
    uploadBytes.current = null; currentAttempt.current = null;
    onError(''); setAttempt(null); setSeconds(0); setStage('PERMISSION_REQUEST');
    try {
      const input = await pendingMicPromise;
      pendingMicrophone.current = false;
      if (!isCurrent()) { safeCloseAudioContext(gestureAudioCtx); stopMediaStreamTracks(input); return; }
      await ensureAudioContextRunning(gestureAudioCtx);
      if (!isCurrent()) { safeCloseAudioContext(gestureAudioCtx); stopMediaStreamTracks(input); return; }
      stream.current = input; setActiveRecordStream(input);
      const mimeType = pickIosSafeRecorderMimeType();
      let capture: MediaRecorder | null = null;
      if (typeof MediaRecorder !== 'undefined') {
        if (mimeType) {
          try { capture = new MediaRecorder(input, { mimeType, audioBitsPerSecond: 96000 }); }
          catch { try { capture = new MediaRecorder(input, { mimeType }); } catch { capture = null; } }
        }
        if (!capture) {
          try { capture = new MediaRecorder(input, { audioBitsPerSecond: 96000 }); }
          catch { try { capture = new MediaRecorder(input); } catch { capture = null; } }
        }
      }
      recorder.current = capture;
      pcmTapRef.current?.dispose();
      const pcmTap = attachWebAudioLosslessWavTap(input, { unlockedAudioContext: gestureAudioCtx, enableAnalyserFallback: !capture });
      pcmTapRef.current = pcmTap;
      if (!capture && !pcmTap) { safeCloseAudioContext(gestureAudioCtx); throw new Error('Codec ghi âm không được hỗ trợ trên trình duyệt này.'); }
      const chunks: Blob[] = [];
      let abortedReasonCode: string | null = null;
      let finalizedOnce = false;
      let reservationFailure: Error | null = null;
      let reservationPromise: Promise<ReservedAttemptInfo | null> = Promise.resolve(null);
      const cleanupAbortListeners: Array<() => void> = [];

      const stopActiveCaptureEngine = () => {
        if (capture) { if (capture.state === 'recording') requestAndStopMediaRecorder(capture); }
        else if (webAudioFinalizeRef.current) { const fn = webAudioFinalizeRef.current; webAudioFinalizeRef.current = null; fn(); }
      };
      for (const track of input.getAudioTracks()) {
        const onEnded = () => { if (!finalizedOnce) { abortedReasonCode = 'MIC_DISCONNECTED'; stopActiveCaptureEngine(); } };
        track.addEventListener('ended', onEnded);
        cleanupAbortListeners.push(() => track.removeEventListener('ended', onEnded));
      }
      const onOffline = () => { if (isCurrent() && !finalizedOnce) { abortedReasonCode = 'NETWORK_ERROR'; stopActiveCaptureEngine(); } };
      window.addEventListener('offline', onOffline);
      cleanupAbortListeners.push(() => window.removeEventListener('offline', onOffline));

      const handleCaptureStopped = async () => {
        if (finalizedOnce) return;
        finalizedOnce = true; webAudioFinalizeRef.current = null;
        cleanupAbortListeners.forEach(fn => fn());
        stopMediaStreamTracks(input);
        if (stream.current === input) stream.current = null;
        if (recorder.current === capture) recorder.current = null;
        if (mountedRef.current) setActiveRecordStream(null);
        if (!isCurrent()) { pcmTap?.dispose(); if (pcmTapRef.current === pcmTap) pcmTapRef.current = null; return; }
        if (timer.current) { clearInterval(timer.current); timer.current = null; }
        if (abortedReasonCode) {
          pendingMicrophone.current = false; pcmTap?.dispose(); if (pcmTapRef.current === pcmTap) pcmTapRef.current = null;
          chunks.length = 0; saveUnfinishedPracticeRef(null); uploadBytes.current = null; currentAttempt.current = null; reservationKey.current = null;
          setStage('ERROR'); onError(friendlyPracticeError(abortedReasonCode)); return;
        }
        pendingMicrophone.current = true; setStage('UPLOADING');
        if (pcmTapRef.current === pcmTap) pcmTapRef.current = null;
        const losslessWav = pcmTap?.stopAndEncodeWav({ allowQuietOrShort: !capture }) ?? null;
        let bytes: Blob;
        if (losslessWav && losslessWav.size > 44) bytes = losslessWav;
        else {
          const fallbackMime = resolveRecordedBlobMimeType(capture, chunks, mimeType);
          const rawBlob = new Blob(chunks, { type: fallbackMime });
          const decodedWav = await tryDecodeMediaBlobTo16kWav(rawBlob, encodeFloat32ChunksToWavBlob);
          bytes = decodedWav && decodedWav.size > 44 ? decodedWav : rawBlob;
        }
        const pushLocalClip = (clipId: string) => {
          if (bytes.size > 0 && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
            const clipUrl = URL.createObjectURL(bytes);
            setLocalRecordedAudioUrl(clipUrl);
            setRecentRecordings(prev => {
              const replaced = prev.filter(item => item.id === clipId);
              const kept = prev.filter(item => item.id !== clipId);
              const merged = [{ id: clipId, exerciseTitle: activeTitleLabel, targetText: activeTargetLabel, interactionMode: activeInteractionMode, audioUrl: clipUrl, recordedAt: new Date().toISOString(), transcript: null, decisionLabel: 'Đang nhận diện & chấm…', matched: false }, ...kept];
              for (const stale of [...replaced, ...merged.slice(8)]) if (stale.audioUrl && stale.audioUrl !== clipUrl) URL.revokeObjectURL(stale.audioUrl);
              const nextClips = merged.slice(0, 8);
              recordedBlobUrlsRef.current = nextClips.map(item => item.audioUrl);
              return nextClips;
            });
          }
        };
        if (isDirectVoiceLabTrial) {
          pendingMicrophone.current = false;
          const trialId = typeof crypto?.randomUUID === 'function' ? crypto.randomUUID() : '00000000-0000-4000-8000-000000000001';
          currentAttempt.current = trialId; pushLocalClip(trialId); setStage('WAITING');
          practiceUploadAbortRef.current?.abort();
          const trialCtrl = new AbortController(); practiceUploadAbortRef.current = trialCtrl;
          try {
            const scored = await scoreDirectPracticeViaVoiceLab({
              apiUrl: HOME_API_URL, token: tokenRef.current, targetText: activeTargetLabel,
              contrastText: activeContrastLabel, acceptedAnswers: activeAcceptedAnswers,
              audioBlob: bytes, attemptId: trialId, signal: trialCtrl.signal,
            });
            if (!isCurrent()) return;
            setRecentRecordings(prev => prev.map(c => (c.id === trialId ? { ...c, transcript: scored.transcript, decisionLabel: scored.decisionText, matched: scored.matched } : c)));
            setAttempt(scored.attempt); setStage('FEEDBACK');
          } catch (failure) {
            if (isCurrent()) { setStage('ERROR'); onError(friendlyPracticeError((failure as Error).message)); }
          } finally {
            if (practiceUploadAbortRef.current === trialCtrl) practiceUploadAbortRef.current = null;
          }
          return;
        }
        let reserved: ReservedAttemptInfo | null = null;
        try { reserved = await reservationPromise; } finally { if (isCurrent()) pendingMicrophone.current = false; }
        if (!isCurrent()) return;
        if (reservationFailure || !reserved) {
          chunks.length = 0; uploadBytes.current = null;
          if (reservationFailure?.message === 'SESSION_CLOSED') { currentSession.current = null; reservationKey.current = null; }
          setStage('ERROR');
          onError(reservationFailure?.message === 'SESSION_CLOSED' ? 'Phiên luyện đã hết hạn. Nhấn ghi âm để mở phiên mới.' : friendlyPracticeError(reservationFailure?.message ?? 'NETWORK_ERROR'));
          return;
        }
        reservationKey.current = null; uploadBytes.current = bytes; pushLocalClip(reserved.attemptId);
        try { await upload(reserved.attemptId, bytes); } catch (failure) {
          if (isCurrent() && currentAttempt.current === reserved.attemptId) { setStage('ERROR'); onError(friendlyPracticeError((failure as Error).message)); }
        }
      };
      if (capture) {
        capture.onerror = () => { abortedReasonCode = 'MIC_DISCONNECTED'; if (capture.state === 'recording') capture.stop(); };
        capture.ondataavailable = event => { if (!abortedReasonCode && event.data.size) chunks.push(event.data); };
        capture.onstop = () => { void handleCaptureStopped(); };
        startMediaRecorderWithTimeslice(capture, 200);
      } else { webAudioFinalizeRef.current = () => { void handleCaptureStopped(); }; }
      setStage('RECORDING'); let elapsed = 0;
      timer.current = setInterval(() => { elapsed++; setSeconds(elapsed); if (elapsed >= 14) stopActiveCaptureEngine(); }, 1000);
      if (!isDirectVoiceLabTrial) {
        reservationPromise = reserveSessionAttempt({
          token, activeChildId, activeExerciseId, activeChildAgeBand, activeChildAssentGrantedAt,
          isCurrent, isAborted: () => Boolean(abortedReasonCode),
          currentSessionRef: currentSession, reservationKeyRef: reservationKey, currentAttemptRef: currentAttempt,
          saveUnfinishedPracticeRef, onAssentAutoGranted,
        }).catch(err => {
          reservationFailure = err instanceof Error ? err : new Error(String(err));
          if (isCurrent()) stopActiveCaptureEngine();
          return null;
        });
      }
    } catch (failure) {
      safeCloseAudioContext(gestureAudioCtx);
      if (!isCurrent()) return;
      pendingMicrophone.current = false; webAudioFinalizeRef.current = null;
      if ((failure as Error).message === 'SESSION_CLOSED') { currentSession.current = null; reservationKey.current = null; }
      pcmTapRef.current?.dispose(); pcmTapRef.current = null;
      stopMediaStreamTracks(stream.current); stream.current = null;
      setActiveRecordStream(null); setStage('ERROR');
      onError((failure as Error).name === 'NotAllowedError' ? friendlyPracticeError('MIC_PERMISSION_DENIED') : (failure as Error).message === 'SESSION_CLOSED' ? 'Phiên luyện đã hết hạn. Nhấn ghi âm để mở phiên mới.' : friendlyPracticeError((failure as Error).message));
    }
  }
  async function recover() {
    if (busy || pendingMicrophone.current) return;
    const epoch = ++recordingEpoch.current;
    const isCurrent = () => mountedRef.current && recordingEpoch.current === epoch;
    try {
      onError(''); setStage('WAITING');
      let id = currentAttempt.current;
      if (!id && reservationKey.current) {
        const resv = await callHomeApi<{ attemptId: string }>('/attempts', 'POST', { sessionId: reservationKey.current.sessionId }, { 'Idempotency-Key': reservationKey.current.key }, token);
        if (!isCurrent()) return;
        currentAttempt.current = resv.attemptId; id = resv.attemptId;
      }
      if (!id) { setStage('IDLE'); return; }
      const result = await callHomeApi<HomeAttempt>('/attempts/' + id, 'GET', undefined, {}, token);
      if (!isCurrent()) return;
      if (['PENDING_UPLOAD', 'UPLOAD_FAILED'].includes(result.jobStatus)) {
        if (uploadBytes.current) await upload(id, uploadBytes.current);
        else { setStage('IDLE'); onError('Đã khôi phục lần luyện chưa có audio. Nhấn ghi âm để tiếp tục.'); }
      } else await poll(id);
    } catch (failure) {
      if (isCurrent()) { setStage('ERROR'); onError(friendlyPracticeError((failure as Error).message)); }
    }
  }
  async function closeSession(action: 'completion' | 'cancellation') {
    const session = currentSession.current;
    if (!session) return;
    const savedAttempt = currentAttempt.current; const savedBytes = uploadBytes.current;
    stopRecording(); saveUnfinishedPracticeRef(null);
    currentAttempt.current = null; uploadBytes.current = null; setStage('CLOSING'); onError('');
    try {
      await callHomeApi('/sessions/' + session.id + '/' + action, 'PUT', undefined, {}, token);
      if (currentSession.current?.id !== session.id) return;
      currentSession.current = null; reservationKey.current = null; setStage('IDLE');
      setSessionNotice(action === 'completion' ? 'Đã kết thúc phiên. Kết quả đã hoàn tất vẫn được giữ.' : 'Đã hủy phiên và chặn các lần đang chờ. Kết quả đã hoàn tất vẫn được giữ.');
      if (action === 'completion' && session.childId) void refreshStickers(session.childId);
    } catch (failure) {
      if (currentSession.current?.id === session.id) {
        currentAttempt.current = savedAttempt; if (action === 'completion') uploadBytes.current = savedBytes;
        setStage('ERROR'); onError(friendlyPracticeError((failure as Error).message));
      }
    }
  }
  return {
    stage, setStage, seconds, sessionNotice, setSessionNotice, attempt, progress, busy,
    activeRecordStream, localRecordedAudioUrl, recentRecordings, recorderRef: recorder,
    pendingMicrophoneRef: pendingMicrophone, currentSessionRef: currentSession,
    currentAttemptRef: currentAttempt, reservationKeyRef: reservationKey,
    unfinishedPracticeRef, uploadBytesRef: uploadBytes,
    saveUnfinishedPracticeRef, cancelUnfinishedPracticeKeepalive,
    finishRecording, stopRecording, clearRecordedAudioHistory, resetPractice, record, recover, closeSession,
  };
}
