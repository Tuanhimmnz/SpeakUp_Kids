import 'dotenv/config';
import { Worker } from 'bullmq';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { MAX_AUDIO_BYTES, SpeechJob, SpeechResponse } from '@speakup/contracts';
import { ApiError } from './errors.js';
import { redactSensitiveLogText } from './log-scanner.js';
import { Platform, redisConnection } from './platform.js';
import { formatJobFailureEvent } from './telemetry.js';
import { speechTimeoutMs } from './lifecycle.js';

const platform = new Platform();
await platform.init();
let stopping = false;
let activeSpeechAbort: AbortController | null = null;

const worker = new Worker('speech.evaluate.v1', async job => {
  if (stopping) {
    throw new Error('WORKER_STOPPING');
  }
  const parsedJob = SpeechJob.safeParse(job.data);
  if (!parsedJob.success) return { discarded: true };
  const payload = parsedJob.data;
  let attempt: Awaited<ReturnType<typeof platform.claim>>;
  try {
    attempt = await platform.claim(payload);
  } catch (claimErr) {
    if (claimErr instanceof ApiError && claimErr.code === 'LEASE_BUSY') {
      throw new Error('LEASE_BUSY');
    }
    throw claimErr;
  }
  if (!attempt || !attempt.leaseToken || !attempt.objectKey) return { discarded: true };
  let stage: 'storage' | 'speech' | 'db' = 'storage';
  try {
    const stored = await platform.storage.send(
      new GetObjectCommand({ Bucket: platform.bucket, Key: attempt.objectKey }),
      { abortSignal: AbortSignal.timeout(10_000) },
    );
    if (!stored.Body) throw new Error('AUDIO_UNAVAILABLE');
    if (typeof stored.ContentLength === 'number' && stored.ContentLength > MAX_AUDIO_BYTES) {
      stage = 'db';
      return { persisted: await platform.rejectInvalidAudio(attempt.id, attempt.leaseToken) };
    }
    const bytes = await stored.Body.transformToByteArray();
    if (!bytes.byteLength || bytes.byteLength > MAX_AUDIO_BYTES) {
      stage = 'db';
      return { persisted: await platform.rejectInvalidAudio(attempt.id, attempt.leaseToken) };
    }
    if (stopping) {
      throw new Error('WORKER_STOPPING');
    }
    stage = 'speech';
    const configuredTimeoutMs = speechTimeoutMs(process.env.SPEECH_TIMEOUT_MS);
    const remainingLeaseMs = attempt.leaseUntil
      ? attempt.leaseUntil.getTime() - Date.now() - 5_000
      : configuredTimeoutMs;
    if (remainingLeaseMs < 1_000) {
      const leaseTimeoutErr = new Error('MODEL_TIMEOUT');
      leaseTimeoutErr.name = 'TimeoutError';
      throw leaseTimeoutErr;
    }
    const effectiveSpeechTimeoutMs = Math.min(configuredTimeoutMs, remainingLeaseMs);
    const form = new FormData();
    form.append('file', new Blob([new Uint8Array(bytes)], { type: attempt.mimeType ?? 'audio/webm' }), 'recording');
    const speechBaseUrl = (process.env.SPEECH_URL ?? 'http://127.0.0.1:8001').replace(/\/+$/, '');
    const speechAbort = new AbortController();
    activeSpeechAbort = speechAbort;
    let response: Response;
    try {
      response = await fetch(`${speechBaseUrl}/v1/transcriptions`, {
        method: 'POST',
        body: form,
        headers: { 'X-Correlation-ID': payload.correlationId },
        signal: AbortSignal.any([AbortSignal.timeout(effectiveSpeechTimeoutMs), speechAbort.signal]),
      });
    } finally {
      if (activeSpeechAbort === speechAbort) {
        activeSpeechAbort = null;
      }
    }
    if (response.status === 422) {
      stage = 'db';
      return { persisted: await platform.rejectInvalidAudio(attempt.id, attempt.leaseToken) };
    }
    if (!response.ok) throw new Error('MODEL_UNAVAILABLE');
    const MAX_SPEECH_RESPONSE_BYTES = 512 * 1024;
    const declaredLength = response.headers.get('content-length');
    if (declaredLength !== null) {
      const contentLenNum = Number(declaredLength);
      if (Number.isFinite(contentLenNum) && contentLenNum > MAX_SPEECH_RESPONSE_BYTES) {
        await response.body?.cancel().catch(() => undefined);
        throw new Error('SPEECH_UNAVAILABLE');
      }
    }
    let rawSpeechText: string;
    if (response.body && typeof response.body.getReader === 'function') {
      const reader = response.body.getReader();
      const chunks: Buffer[] = [];
      let totalBytes = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            totalBytes += value.byteLength;
            if (totalBytes > MAX_SPEECH_RESPONSE_BYTES) {
              await reader.cancel().catch(() => undefined);
              throw new Error('SPEECH_UNAVAILABLE');
            }
            chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
          }
        }
      } finally {
        reader.releaseLock();
      }
      rawSpeechText = Buffer.concat(chunks, totalBytes).toString('utf8');
    } else {
      rawSpeechText = await response.text();
    }
    if (!rawSpeechText || Buffer.byteLength(rawSpeechText, 'utf8') > MAX_SPEECH_RESPONSE_BYTES) {
      throw new Error('SPEECH_UNAVAILABLE');
    }
    let rawSpeechJson: unknown;
    try {
      rawSpeechJson = JSON.parse(rawSpeechText);
    } catch {
      throw new Error('SPEECH_UNAVAILABLE');
    }
    const parsedSpeech = SpeechResponse.safeParse(rawSpeechJson);
    if (!parsedSpeech.success) throw new Error('SPEECH_UNAVAILABLE');
    stage = 'db';
    const persisted = await platform.finalize(attempt.id, attempt.leaseToken, parsedSpeech.data);
    return { persisted };
  } catch (error) {
    if (stopping) {
      await platform.db.practiceAttempt
        .updateMany({
          where: { id: attempt.id, leaseToken: attempt.leaseToken, status: 'PROCESSING' },
          data: {
            status: 'QUEUED',
            leaseToken: null,
            leaseUntil: null,
          },
        })
        .catch(() => undefined);
      throw new Error('WORKER_STOPPING');
    }
    const timeout = error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name);
    const errorCode =
      stage === 'storage'
        ? 'STORAGE_UNAVAILABLE'
        : stage === 'db'
          ? 'DB_UNAVAILABLE'
          : timeout
            ? 'MODEL_TIMEOUT'
            : 'SPEECH_UNAVAILABLE';
    const exhausted = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    const now = new Date();
    await platform.db.practiceAttempt
      .updateMany({
        where: { id: attempt.id, leaseToken: attempt.leaseToken, status: 'PROCESSING' },
        data: {
          status: exhausted ? (timeout && stage === 'speech' ? 'TIMED_OUT' : 'FAILED') : 'QUEUED',
          errorCode,
          leaseToken: null,
          leaseUntil: null,
          ...(exhausted ? { completedAt: now } : {}),
        },
      })
      .catch(() => undefined);
    if (exhausted) {
      await platform.reconcileAttemptSession(attempt.sessionId, payload.childId).catch(() => undefined);
    }
    throw new Error(errorCode);
  }
}, { connection: redisConnection(), concurrency: 1, lockDuration: 90_000 });
worker.on('error', () => console.error('WORKER_UNAVAILABLE'));
worker.on('failed', job => console.error(redactSensitiveLogText(formatJobFailureEvent(job?.data))));
console.log('Speech worker ready, concurrency 1');
const stop = async () => {
  if (stopping) return;
  stopping = true;
  activeSpeechAbort?.abort();
  try {
    await worker.close();
  } finally {
    await platform.close();
    process.stdin.pause();
  }
};
if (process.env.QA_CONTROL === '1' || process.argv.includes('--qa-control')) {
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', command => { if (String(command).trim() === 'stop') void stop(); });
}
process.once('SIGINT', () => { void stop(); });
process.once('SIGTERM', () => { void stop(); });
