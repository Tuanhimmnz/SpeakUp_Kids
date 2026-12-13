import {
  TERMINAL_ATTEMPT_STATES,
  callHomeApi,
  type HomeAttempt,
  type HomeProgress,
} from './home-types';

export interface ReservedAttemptInfo {
  attemptId: string;
  sessionId: string;
}

export async function reserveSessionAttempt(params: {
  token: string;
  activeChildId: string;
  activeExerciseId: string;
  activeChildAgeBand: '4-6' | '7-8';
  activeChildAssentGrantedAt?: string | null;
  isCurrent: () => boolean;
  isAborted: () => boolean;
  currentSessionRef: React.MutableRefObject<{ id: string; childId: string; exerciseId: string } | null>;
  reservationKeyRef: React.MutableRefObject<{ sessionId: string; key: string } | null>;
  currentAttemptRef: React.MutableRefObject<string | null>;
  saveUnfinishedPracticeRef: (entry: { sessionId: string; attemptId: string | null; childId: string } | null) => void;
  onAssentAutoGranted: (targetChildId: string, grantedAt: string | null) => void;
}): Promise<ReservedAttemptInfo | null> {
  const {
    token, activeChildId, activeExerciseId, activeChildAgeBand, activeChildAssentGrantedAt,
    isCurrent, isAborted, currentSessionRef, reservationKeyRef, currentAttemptRef,
    saveUnfinishedPracticeRef, onAssentAutoGranted,
  } = params;

  if (activeChildAgeBand === '7-8' && !activeChildAssentGrantedAt) {
    const assured = (await callHomeApi('/children/' + activeChildId + '/assent', 'PUT', { assentGranted: true }, {}, token).catch(() => null)) as { assentGrantedAt?: string | null } | null;
    if (!isCurrent() || isAborted()) return null;
    if (assured?.assentGrantedAt) onAssentAutoGranted(activeChildId, assured.assentGrantedAt ?? null);
  }

  const ensureSession = async (forceRecreate = false) => {
    let activeSession = forceRecreate ? null : currentSessionRef.current;
    if (!activeSession || activeSession.childId !== activeChildId || activeSession.exerciseId !== activeExerciseId) {
      const created = await callHomeApi<{ id: string }>('/sessions', 'POST', { childId: activeChildId, exerciseId: activeExerciseId }, {}, token);
      activeSession = { id: created.id, childId: activeChildId, exerciseId: activeExerciseId };
      if (isCurrent() && !isAborted()) currentSessionRef.current = activeSession;
    }
    return activeSession;
  };

  let session = await ensureSession(false);
  if (!isCurrent() || isAborted()) return null;
  saveUnfinishedPracticeRef({ sessionId: session.id, attemptId: null, childId: activeChildId });
  if (reservationKeyRef.current?.sessionId !== session.id) {
    reservationKeyRef.current = { sessionId: session.id, key: crypto.randomUUID() };
  }
  let reservation: { attemptId: string; jobStatus: string };
  try {
    reservation = await callHomeApi<{ attemptId: string; jobStatus: string }>(
      '/attempts', 'POST', { sessionId: session.id }, { 'Idempotency-Key': reservationKeyRef.current.key }, token,
    );
  } catch (err) {
    const code = (err as Error).message;
    if (code === 'SESSION_CLOSED' || code === 'NOT_FOUND') {
      if (!isCurrent() || isAborted()) return null;
      currentSessionRef.current = null;
      reservationKeyRef.current = null;
      session = await ensureSession(true);
      if (!isCurrent() || isAborted()) return null;
      saveUnfinishedPracticeRef({ sessionId: session.id, attemptId: null, childId: activeChildId });
      reservationKeyRef.current = { sessionId: session.id, key: crypto.randomUUID() };
      reservation = await callHomeApi<{ attemptId: string; jobStatus: string }>(
        '/attempts', 'POST', { sessionId: session.id }, { 'Idempotency-Key': reservationKeyRef.current.key }, token,
      );
    } else {
      throw err;
    }
  }
  if (!isCurrent() || isAborted()) return null;
  if (!['PENDING_UPLOAD', 'UPLOAD_FAILED'].includes(reservation.jobStatus)) {
    reservationKeyRef.current = null;
    throw new Error('Lần giữ chỗ đã kết thúc. Nhấn ghi âm để tạo lần luyện mới.');
  }
  currentAttemptRef.current = reservation.attemptId;
  saveUnfinishedPracticeRef({ sessionId: session.id, attemptId: reservation.attemptId, childId: activeChildId });
  return { attemptId: reservation.attemptId, sessionId: session.id };
}

export async function pollAttemptToTerminal(params: {
  id: string;
  token: string;
  activeChildId: string;
  mountedRef: React.MutableRefObject<boolean>;
  currentAttemptRef: React.MutableRefObject<string | null>;
  selectedChildIdRef: React.MutableRefObject<string>;
  uploadBytesRef: React.MutableRefObject<Blob | null>;
  saveUnfinishedPracticeRef: (entry: { sessionId: string; attemptId: string | null; childId: string } | null) => void;
  refreshStickers: (targetChildId: string, credential?: string) => Promise<void>;
  onStage: (stage: string) => void;
  onAttempt: (attempt: HomeAttempt) => void;
  onProgress: (prog: HomeProgress) => void;
  onTerminalClipUpdate: (id: string, transcriptVal: string | null, decisionText: string, matched: boolean) => void;
  onError: (msg: string) => void;
}): Promise<void> {
  const {
    id, token, activeChildId, mountedRef, currentAttemptRef, selectedChildIdRef,
    uploadBytesRef, saveUnfinishedPracticeRef, refreshStickers,
    onStage, onAttempt, onProgress, onTerminalClipUpdate, onError,
  } = params;
  if (!mountedRef.current || currentAttemptRef.current !== id) return;
  onStage('WAITING');
  await new Promise(resolve => setTimeout(resolve, 30));
  if (!mountedRef.current || currentAttemptRef.current !== id || selectedChildIdRef.current !== activeChildId) return;

  const deadline = Date.now() + 90_000;
  const pollDelays = [35, 55, 75, 95, 120, 150, 190, 240];
  let lastNonTerminalStatus: string | null = null;
  for (let iteration = 0; iteration < 75 && mountedRef.current && Date.now() < deadline; iteration++) {
    const result = await callHomeApi<HomeAttempt>('/attempts/' + id, 'GET', undefined, {}, token);
    if (currentAttemptRef.current !== id || selectedChildIdRef.current !== activeChildId) return;
    const isTerminal = TERMINAL_ATTEMPT_STATES.has(result.jobStatus);
    if (isTerminal || result.jobStatus !== lastNonTerminalStatus) {
      if (!isTerminal) lastNonTerminalStatus = result.jobStatus;
      onAttempt(result);
    }
    if (isTerminal) {
      onStage('FEEDBACK');
      const evalCode = result.evaluation?.feedbackCode ?? result.feedbackCode;
      const transcriptVal = result.speech?.transcript ?? null;
      const decisionText =
        evalCode === 'TARGET_MATCHED'
          ? 'Đạt mục tiêu — Khớp mẫu'
          : result.jobStatus === 'REJECTED' || !transcriptVal
            ? 'Chưa rõ giọng thu'
            : 'Chưa khớp mục tiêu — Cần nghe lại';
      onTerminalClipUpdate(id, transcriptVal, decisionText, evalCode === 'TARGET_MATCHED');
      uploadBytesRef.current = null;
      saveUnfinishedPracticeRef(null);
      if (activeChildId) {
        const [progressSettled] = await Promise.allSettled([
          callHomeApi<HomeProgress>('/children/' + activeChildId + '/progress', 'GET', undefined, {}, token),
          refreshStickers(activeChildId),
        ]);
        if (!mountedRef.current || currentAttemptRef.current !== id || selectedChildIdRef.current !== activeChildId) return;
        if (progressSettled.status === 'fulfilled' && progressSettled.value) onProgress(progressSettled.value);
      }
      return;
    }
    await new Promise(resolve => setTimeout(resolve, pollDelays[Math.min(iteration, pollDelays.length - 1)]!));
  }
  if (mountedRef.current && currentAttemptRef.current === id) {
    onStage('ERROR');
    onError('Chưa có kết quả. Có thể kiểm tra lại cùng lần luyện.');
  }
}
