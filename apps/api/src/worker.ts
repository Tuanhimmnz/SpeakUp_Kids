import 'dotenv/config';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'bullmq';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { MAX_AUDIO_BYTES, SpeechJob, SpeechResponse, type SpeechResponse as SpeechResponseSchema } from '@speakup/contracts';
import type { z } from 'zod';
import { ApiError } from './errors.js';
import { redactSensitiveLogText } from './log-scanner.js';
import { Platform, redisConnection } from './platform.js';
import { formatJobFailureEvent } from './telemetry.js';
import { speechTimeoutMs } from './lifecycle.js';
import { sniffAudioContainerAndExtension } from './voice-samples.js';

export const MAX_SPEECH_RESPONSE_BYTES = 512 * 1024;
const SAFE_CORRELATION_ID_RE = /^[A-Za-z0-9._:-]{1,128}$/;

export type WorkerStage = 'storage' | 'speech' | 'db';

export interface WorkerMemorySnapshot {
  readonly rssMb: number;
  readonly heapUsedMb: number;
  readonly heapTotalMb: number;
  readonly externalMb: number;
}

export interface WorkerJobTelemetryInput {
  readonly event: 'worker.job.completed' | 'worker.job.failed' | 'worker.job.invalid_audio';
  readonly correlationId?: unknown;
  readonly stage: WorkerStage;
  readonly durationMs: number;
  readonly effectiveTimeoutMs?: number;
  readonly remainingLeaseMs?: number;
  readonly audioBytes?: number;
  readonly timedOut?: boolean;
  readonly exhausted?: boolean;
  readonly errorCode?: string;
  readonly memory: WorkerMemorySnapshot;
}

export function sanitizeCorrelationIdForTelemetry(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || !SAFE_CORRELATION_ID_RE.test(trimmed)) return undefined;
  if (trimmed.includes('@')) return undefined;
  return trimmed;
}

function bytesToMegabytes(bytes: number): number {
  if (!Number.isFinite(bytes) || bytes <= 0) return 0;
  return Math.round((bytes / (1024 * 1024)) * 100) / 100;
}

export function captureWorkerMemorySnapshot(
  memoryUsageFn: () => NodeJS.MemoryUsage = () => process.memoryUsage(),
): WorkerMemorySnapshot {
  const usage = memoryUsageFn();
  return {
    rssMb: bytesToMegabytes(usage.rss),
    heapUsedMb: bytesToMegabytes(usage.heapUsed),
    heapTotalMb: bytesToMegabytes(usage.heapTotal),
    externalMb: bytesToMegabytes(usage.external),
  };
}

export function formatWorkerJobTelemetryEvent(input: WorkerJobTelemetryInput): string {
  const safeCorrelationId = sanitizeCorrelationIdForTelemetry(input.correlationId);
  const payload: Record<string, unknown> = {
    event: input.event,
    ...(safeCorrelationId ? { correlationId: safeCorrelationId } : {}),
    stage: input.stage,
    durationMs: Math.max(0, Math.round(input.durationMs)),
    ...(typeof input.effectiveTimeoutMs === 'number' && Number.isFinite(input.effectiveTimeoutMs)
      ? { effectiveTimeoutMs: Math.max(0, Math.round(input.effectiveTimeoutMs)) }
      : {}),
    ...(typeof input.remainingLeaseMs === 'number' && Number.isFinite(input.remainingLeaseMs)
      ? { remainingLeaseMs: Math.round(input.remainingLeaseMs) }
      : {}),
    ...(typeof input.audioBytes === 'number' && Number.isFinite(input.audioBytes)
      ? { audioBytes: Math.max(0, Math.trunc(input.audioBytes)) }
      : {}),
    ...(typeof input.timedOut === 'boolean' ? { timedOut: input.timedOut } : {}),
    ...(typeof input.exhausted === 'boolean' ? { exhausted: input.exhausted } : {}),
    ...(typeof input.errorCode === 'string' && input.errorCode ? { errorCode: input.errorCode } : {}),
    rssMb: input.memory.rssMb,
    heapUsedMb: input.memory.heapUsedMb,
    heapTotalMb: input.memory.heapTotalMb,
    externalMb: input.memory.externalMb,
  };
  return redactSensitiveLogText(JSON.stringify(payload));
}

export interface SpeechWorkerPlatformDeps {
  readonly bucket: string;
  readonly storage: {
    send: (
      cmd: GetObjectCommand,
      opts?: { abortSignal?: AbortSignal },
    ) => Promise<{
      ContentLength?: number;
      Body?: { transformToByteArray: () => Promise<Uint8Array> };
    }>;
  };
  readonly db: {
    practiceAttempt: {
      updateMany: (args: {
        where: Record<string, unknown>;
        data: Record<string, unknown>;
      }) => Promise<unknown>;
    };
  };
  claim: (payload: z.infer<typeof SpeechJob>) => Promise<{
    id: string;
    sessionId: string;
    leaseToken: string | null;
    leaseUntil: Date | null;
    objectKey: string | null;
    mimeType: string | null;
  } | null>;
  rejectInvalidAudio: (attemptId: string, leaseToken: string) => Promise<boolean>;
  finalize: (
    attemptId: string,
    leaseToken: string,
    speech: z.infer<typeof SpeechResponseSchema>,
  ) => Promise<boolean>;
  reconcileAttemptSession: (sessionId: string, childId: string) => Promise<unknown>;
}

export interface SpeechWorkerJobLike {
  readonly data: unknown;
  readonly attemptsMade: number;
  readonly opts: { readonly attempts?: number };
}

export function createSpeechWorkerProcessor(options: {
  readonly platform: SpeechWorkerPlatformDeps;
  readonly isStopping?: () => boolean;
  readonly onActiveSpeechAbortChange?: (controller: AbortController | null) => void;
  readonly fetchImpl?: typeof fetch;
  readonly now?: () => number;
  readonly memoryUsageFn?: () => NodeJS.MemoryUsage;
  readonly onTelemetry?: (serializedLine: string) => void;
  readonly speechUrl?: string;
  readonly speechTimeoutEnv?: string;
}) {
  const fetcher = options.fetchImpl ?? fetch;
  const nowFn = options.now ?? (() => Date.now());
  const isStopping = options.isStopping ?? (() => false);
  const emitTelemetry = options.onTelemetry ?? (() => undefined);

  return async (job: SpeechWorkerJobLike) => {
    if (isStopping()) {
      throw new Error('WORKER_STOPPING');
    }
    const parsedJob = SpeechJob.safeParse(job.data);
    if (!parsedJob.success) return { discarded: true };
    const payload = parsedJob.data;
    const startedAtMs = nowFn();

    let attempt: Awaited<ReturnType<SpeechWorkerPlatformDeps['claim']>>;
    try {
      attempt = await options.platform.claim(payload);
    } catch (claimErr) {
      if (claimErr instanceof ApiError && claimErr.code === 'LEASE_BUSY') {
        throw new Error('LEASE_BUSY');
      }
      throw claimErr;
    }
    if (!attempt || !attempt.leaseToken || !attempt.objectKey) return { discarded: true };

    let stage: WorkerStage = 'storage';
    let audioBytes: number | undefined;
    let remainingLeaseMs: number | undefined;
    let effectiveSpeechTimeoutMs: number | undefined;

    try {
      const stored = await options.platform.storage.send(
        new GetObjectCommand({ Bucket: options.platform.bucket, Key: attempt.objectKey }),
        { abortSignal: AbortSignal.timeout(10_000) },
      );
      if (!stored.Body) throw new Error('AUDIO_UNAVAILABLE');
      if (typeof stored.ContentLength === 'number' && stored.ContentLength > MAX_AUDIO_BYTES) {
        stage = 'db';
        const persisted = await options.platform.rejectInvalidAudio(attempt.id, attempt.leaseToken);
        emitTelemetry(
          formatWorkerJobTelemetryEvent({
            event: 'worker.job.invalid_audio',
            correlationId: payload.correlationId,
            stage,
            durationMs: nowFn() - startedAtMs,
            audioBytes: stored.ContentLength,
            memory: captureWorkerMemorySnapshot(options.memoryUsageFn),
          }),
        );
        return { persisted };
      }
      const bytes = await stored.Body.transformToByteArray();
      audioBytes = bytes.byteLength;
      if (!bytes.byteLength || bytes.byteLength > MAX_AUDIO_BYTES) {
        stage = 'db';
        const persisted = await options.platform.rejectInvalidAudio(attempt.id, attempt.leaseToken);
        emitTelemetry(
          formatWorkerJobTelemetryEvent({
            event: 'worker.job.invalid_audio',
            correlationId: payload.correlationId,
            stage,
            durationMs: nowFn() - startedAtMs,
            audioBytes,
            memory: captureWorkerMemorySnapshot(options.memoryUsageFn),
          }),
        );
        return { persisted };
      }
      if (isStopping()) {
        throw new Error('WORKER_STOPPING');
      }
      stage = 'speech';
      const configuredTimeoutMs = speechTimeoutMs(
        options.speechTimeoutEnv ?? process.env.SPEECH_TIMEOUT_MS,
      );
      remainingLeaseMs = attempt.leaseUntil
        ? attempt.leaseUntil.getTime() - nowFn() - 5_000
        : configuredTimeoutMs;
      if (remainingLeaseMs < 1_000) {
        const leaseTimeoutErr = new Error('MODEL_TIMEOUT');
        leaseTimeoutErr.name = 'TimeoutError';
        throw leaseTimeoutErr;
      }
      effectiveSpeechTimeoutMs = Math.min(configuredTimeoutMs, remainingLeaseMs);
      const detectedWorkerAudio = sniffAudioContainerAndExtension(
        Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
        attempt.mimeType ?? '',
      );
      const form = new FormData();
      form.append(
        'file',
        new Blob([new Uint8Array(bytes)], { type: detectedWorkerAudio.mimeType }),
        `recording${detectedWorkerAudio.extension}`,
      );
      const speechBaseUrl = (
        options.speechUrl ??
        process.env.SPEECH_URL ??
        'http://127.0.0.1:8001'
      ).replace(/\/+$/, '');
      const speechAbort = new AbortController();
      options.onActiveSpeechAbortChange?.(speechAbort);
      let response: Response;
      try {
        response = await fetcher(`${speechBaseUrl}/v1/transcriptions`, {
          method: 'POST',
          body: form,
          headers: { 'X-Correlation-ID': payload.correlationId },
          signal: AbortSignal.any([
            AbortSignal.timeout(effectiveSpeechTimeoutMs),
            speechAbort.signal,
          ]),
        });
      } finally {
        options.onActiveSpeechAbortChange?.(null);
      }
      if (response.status === 422) {
        stage = 'db';
        const persisted = await options.platform.rejectInvalidAudio(attempt.id, attempt.leaseToken);
        emitTelemetry(
          formatWorkerJobTelemetryEvent({
            event: 'worker.job.invalid_audio',
            correlationId: payload.correlationId,
            stage,
            durationMs: nowFn() - startedAtMs,
            effectiveTimeoutMs: effectiveSpeechTimeoutMs,
            remainingLeaseMs,
            audioBytes,
            memory: captureWorkerMemorySnapshot(options.memoryUsageFn),
          }),
        );
        return { persisted };
      }
      if (!response.ok) throw new Error('MODEL_UNAVAILABLE');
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
      const persisted = await options.platform.finalize(
        attempt.id,
        attempt.leaseToken,
        parsedSpeech.data,
      );
      emitTelemetry(
        formatWorkerJobTelemetryEvent({
          event: 'worker.job.completed',
          correlationId: payload.correlationId,
          stage,
          durationMs: nowFn() - startedAtMs,
          effectiveTimeoutMs: effectiveSpeechTimeoutMs,
          remainingLeaseMs,
          audioBytes,
          timedOut: false,
          memory: captureWorkerMemorySnapshot(options.memoryUsageFn),
        }),
      );
      return { persisted };
    } catch (error) {
      if (isStopping()) {
        await options.platform.db.practiceAttempt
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
      const now = new Date(nowFn());
      await options.platform.db.practiceAttempt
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
        await options.platform
          .reconcileAttemptSession(attempt.sessionId, payload.childId)
          .catch(() => undefined);
      }
      emitTelemetry(
        formatWorkerJobTelemetryEvent({
          event: 'worker.job.failed',
          correlationId: payload.correlationId,
          stage,
          durationMs: nowFn() - startedAtMs,
          effectiveTimeoutMs: effectiveSpeechTimeoutMs,
          remainingLeaseMs,
          audioBytes,
          timedOut: timeout,
          exhausted,
          errorCode,
          memory: captureWorkerMemorySnapshot(options.memoryUsageFn),
        }),
      );
      throw new Error(errorCode);
    }
  };
}

function isWorkerEntryPoint(): boolean {
  const argv1 = process.argv[1];
  if (!argv1) return false;
  try {
    const normalizePath = (p: string) =>
      process.platform === 'win32' ? resolve(p).toLowerCase() : resolve(p);
    return normalizePath(fileURLToPath(import.meta.url)) === normalizePath(argv1);
  } catch {
    return false;
  }
}

async function startSpeechWorker(): Promise<void> {
  const platform = new Platform();
  await platform.init();
  let stopping = false;
  let activeSpeechAbort: AbortController | null = null;

  const processor = createSpeechWorkerProcessor({
    platform,
    isStopping: () => stopping,
    onActiveSpeechAbortChange: ctrl => {
      activeSpeechAbort = ctrl;
    },
    onTelemetry: serialized => {
      if (serialized.includes('"worker.job.failed"')) {
        console.error(serialized);
      }
    },
  });

  const worker = new Worker('speech.evaluate.v1', processor, {
    connection: redisConnection(),
    concurrency: 1,
    lockDuration: 90_000,
  });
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
    process.stdin.on('data', command => {
      if (String(command).trim() === 'stop') void stop();
    });
  }
  process.once('SIGINT', () => {
    void stop();
  });
  process.once('SIGTERM', () => {
    void stop();
  });
}

if (isWorkerEntryPoint()) {
  await startSpeechWorker();
}
