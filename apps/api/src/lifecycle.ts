import { TERMINAL_STATES } from '@speakup/contracts';

type ChildFence = {
  consentActive: boolean;
  dataEpoch: number;
  deletedAt: Date | null;
  ageBand?: string;
  assentGrantedAt?: Date | string | null;
};
type AttemptFence = { dataEpoch: number; status: string; leaseToken: string | null; leaseUntil: Date | null };
type UploadFence = { dataEpoch: number; status: string; uploadToken: string | null; uploadLeaseUntil: Date | null; uploadDeadline: Date };

function hasRequiredAssent(child: ChildFence): boolean {
  return !(child.ageBand === '7-8' && !child.assentGrantedAt);
}

export function canConfirmUpload(child: ChildFence | null, attempt: UploadFence, token: string, now: Date): boolean {
  return Boolean(
    child &&
      !child.deletedAt &&
      child.consentActive &&
      hasRequiredAssent(child) &&
      child.dataEpoch === attempt.dataEpoch &&
      ['PENDING_UPLOAD', 'UPLOAD_FAILED'].includes(attempt.status) &&
      attempt.uploadToken === token &&
      attempt.uploadLeaseUntil &&
      attempt.uploadLeaseUntil > now &&
      attempt.uploadDeadline > now,
  );
}

export function canFinalizeResult(child: ChildFence | null, attempt: AttemptFence, leaseToken: string, now: Date): boolean {
  return Boolean(
    child &&
      !child.deletedAt &&
      child.consentActive &&
      hasRequiredAssent(child) &&
      child.dataEpoch === attempt.dataEpoch &&
      attempt.status === 'PROCESSING' &&
      attempt.leaseToken === leaseToken &&
      attempt.leaseUntil &&
      attempt.leaseUntil > now,
  );
}

type SpeechOutcomeInput = { transcript: string | null; quality: { code: string; speechDetected: boolean } };

/**
 * Decide whether a speech response may be evaluated. Only raw quality OK + independent speech
 * evidence + non-empty transcript is usable. Everything else is a technical/recording outcome that
 * must never count as the child being wrong. `ASR_NO_TRANSCRIPT` = speech was detected but the local
 * ASR produced no usable text (ASR limitation, not a child mismatch).
 */
export function classifySpeechOutcome(result: SpeechOutcomeInput): { usable: boolean; errorCode: string | null } {
  if (result.quality.code !== 'OK') return { usable: false, errorCode: result.quality.code };
  if (!result.quality.speechDetected) return { usable: false, errorCode: 'NO_SPEECH' };
  if (!result.transcript?.trim()) return { usable: false, errorCode: 'ASR_NO_TRANSCRIPT' };
  return { usable: true, errorCode: null };
}

export const CLAIM_LEASE_MS = 90_000;
const DEFAULT_SPEECH_TIMEOUT_MS = 60_000;
// Leave headroom inside the claim lease for audio download and the finalize transaction.
const MAX_SPEECH_TIMEOUT_MS = CLAIM_LEASE_MS - 15_000;

export function speechTimeoutMs(raw: string | undefined): number {
  const parsed = raw === undefined || raw.trim() === '' ? DEFAULT_SPEECH_TIMEOUT_MS : Number(raw);
  if (!Number.isFinite(parsed)) return DEFAULT_SPEECH_TIMEOUT_MS;
  return Math.min(MAX_SPEECH_TIMEOUT_MS, Math.max(1_000, Math.trunc(parsed)));
}

export function computeRetentionCutoff(now: Date, retentionMs: number): Date {
  return new Date(now.getTime() - retentionMs);
}

export function isAttemptExpiredByRetention(
  attempt: { status: string; createdAt: Date; completedAt: Date | null },
  cutoff: Date,
): boolean {
  const anchor = attempt.completedAt ?? attempt.createdAt;
  return TERMINAL_STATES.has(attempt.status) && anchor <= cutoff;
}

export interface DrainableServer {
  listening?: boolean;
  close: (callback?: (err?: Error) => void) => unknown;
  closeIdleConnections?: () => void;
  closeAllConnections?: () => void;
}

export const DEFAULT_SERVER_DRAIN_TIMEOUT_MS = 5_000;

export async function closeServer(
  server: DrainableServer | null | undefined,
  options?: { drainTimeoutMs?: number } | number,
): Promise<{ timedOut: boolean }> {
  if (!server) {
    return { timedOut: false };
  }
  if (server.listening === false) {
    server.closeIdleConnections?.();
    return { timedOut: false };
  }

  const rawTimeout =
    typeof options === 'number'
      ? options
      : (options?.drainTimeoutMs ?? DEFAULT_SERVER_DRAIN_TIMEOUT_MS);
  const drainTimeoutMs = Number.isFinite(rawTimeout)
    ? Math.max(10, Math.trunc(rawTimeout))
    : DEFAULT_SERVER_DRAIN_TIMEOUT_MS;

  server.closeIdleConnections?.();

  let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
  let timedOut = false;

  const closePromise = new Promise<void>((resolveClose, rejectClose) => {
    try {
      server.close(err => {
        if (err && (err as NodeJS.ErrnoException).code !== 'ERR_SERVER_NOT_RUNNING') {
          rejectClose(err);
          return;
        }
        resolveClose();
      });
    } catch (syncErr) {
      if ((syncErr as NodeJS.ErrnoException)?.code === 'ERR_SERVER_NOT_RUNNING') {
        resolveClose();
        return;
      }
      rejectClose(syncErr);
    }
  });

  const timeoutPromise = new Promise<void>(resolveTimeout => {
    timeoutHandle = setTimeout(() => {
      timedOut = true;
      server.closeIdleConnections?.();
      server.closeAllConnections?.();
      resolveTimeout();
    }, drainTimeoutMs);
    timeoutHandle.unref?.();
  });

  try {
    await Promise.race([closePromise, timeoutPromise]);
    return { timedOut };
  } finally {
    if (timeoutHandle !== null) {
      clearTimeout(timeoutHandle);
    }
  }
}
