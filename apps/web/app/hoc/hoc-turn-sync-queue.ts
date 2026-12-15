import {
  CompleteDailyTurnInput,
  CompleteDailyTurnResponse,
  PronunciationScoreResponse,
  type CompleteDailyTurnInputType,
  type CompleteDailyTurnResponseType,
  type DailyPathTurnType,
  type PronunciationScoreResponseType,
} from '@speakup/contracts';
import { resolveMediaHref } from '../_ui/media-url';

export const HOC_PENDING_TURN_MAX_ENTRIES = 32;
export const HOC_PENDING_TURN_TTL_MS = 2 * 3_600_000;

export interface HocPendingDailyTurnEntry {
  readonly dedupeKey: string;
  readonly childId: string;
  readonly endpointUrl: string;
  readonly payload: CompleteDailyTurnInputType;
  readonly enqueuedAtMs: number;
  readonly attempts: number;
}

export type HocTurnSyncResult =
  | { readonly status: 'SYNCED'; readonly response: CompleteDailyTurnResponseType | null; readonly pendingCount: number }
  | { readonly status: 'QUEUED'; readonly pendingCount: number }
  | { readonly status: 'DROPPED'; readonly httpStatus: number; readonly pendingCount: number };

export interface HocTurnFlushResult {
  readonly syncedCount: number;
  readonly remainingCount: number;
  readonly droppedCount: number;
  readonly lastResponse: CompleteDailyTurnResponseType | null;
}

export function collectLessonTurnPreloadUrls(
  apiUrl: string,
  turns: readonly DailyPathTurnType[],
  turnIdx: number,
): string[] {
  const cur = turns[turnIdx]?.exercise;
  const nxt = turns[turnIdx + 1]?.exercise;
  const seen = new Set<string>();
  const urls: string[] = [];
  for (const rawPath of [cur?.modelAudio, cur?.minimalPairAudio, nxt?.modelAudio, nxt?.minimalPairAudio]) {
    if (!rawPath) continue;
    const resolved = resolveMediaHref(apiUrl, rawPath);
    if (resolved && !seen.has(resolved)) {
      seen.add(resolved);
      urls.push(resolved);
    }
  }
  return urls;
}

export async function postLessonPronunciationScore(params: {
  readonly scoreUrl: string;
  readonly authToken: string;
  readonly audioBlob: Blob;
  readonly consentRequiredMsg: string;
  readonly fetchImpl?: typeof fetch;
}): Promise<
  | { readonly ok: true; readonly data: PronunciationScoreResponseType }
  | { readonly ok: false; readonly retryMessage: string }
> {
  const fetcher = params.fetchImpl ?? fetch;
  try {
    const res = await fetcher(params.scoreUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.authToken}`,
        'Content-Type': params.audioBlob.type || 'audio/wav',
      },
      body: params.audioBlob,
    });
    if (res.ok) {
      const parsed = PronunciationScoreResponse.safeParse(await res.json());
      if (parsed.success) return { ok: true, data: parsed.data };
    }
    return {
      ok: false,
      retryMessage:
        res.status === 403 || res.status === 409
          ? params.consentRequiredMsg
          : 'Chưa nhận rõ bản thu vừa rồi do kết nối bận. Bé nghỉ một nhịp rồi bấm thu lại nhé!',
    };
  } catch {
    return {
      ok: false,
      retryMessage: 'Chưa kết nối được máy chủ nghe giọng lúc này. Bé nghỉ một nhịp rồi bấm thu lại nhé!',
    };
  }
}

const isRetryableHttpStatus = (s: number): boolean => s >= 500 || s === 408 || s === 429;
const isConsentOrAuthRevokedStatus = (s: number): boolean => s === 401 || s === 403 || s === 409;

export class HocPendingDailyTurnQueue {
  private readonly entries: HocPendingDailyTurnEntry[] = [];
  private flushingChain: Promise<HocTurnFlushResult> | null = null;
  private fallbackKeySeq = 0;
  private readonly maxEntries: number;
  private readonly ttlMs: number;

  constructor(options?: { readonly maxEntries?: number; readonly ttlMs?: number }) {
    const reqMax = options?.maxEntries ?? HOC_PENDING_TURN_MAX_ENTRIES;
    this.maxEntries = Math.min(HOC_PENDING_TURN_MAX_ENTRIES, Math.max(1, Math.trunc(reqMax)));
    this.ttlMs = Math.max(1_000, Math.trunc(options?.ttlMs ?? HOC_PENDING_TURN_TTL_MS));
  }

  private purgeExpired(nowMs: number): void {
    for (let idx = this.entries.length - 1; idx >= 0; idx -= 1) {
      const entry = this.entries[idx];
      if (entry && nowMs - entry.enqueuedAtMs > this.ttlMs) this.entries.splice(idx, 1);
    }
  }

  size(childId?: string): number {
    const clean = typeof childId === 'string' ? childId.trim() : '';
    if (!clean) return this.entries.length;
    return this.entries.reduce((acc, item) => (item.childId === clean ? acc + 1 : acc), 0);
  }

  snapshot(childId?: string): readonly HocPendingDailyTurnEntry[] {
    const clean = typeof childId === 'string' ? childId.trim() : '';
    const list = clean ? this.entries.filter(item => item.childId === clean) : this.entries;
    return list.map(item => ({ ...item, payload: { ...item.payload } }));
  }

  clear(childId?: string): void {
    const clean = typeof childId === 'string' ? childId.trim() : '';
    if (!clean) {
      this.entries.length = 0;
      return;
    }
    for (let idx = this.entries.length - 1; idx >= 0; idx -= 1) {
      if (this.entries[idx]?.childId === clean) this.entries.splice(idx, 1);
    }
  }

  enqueue(params: {
    readonly childId: string;
    readonly endpointUrl: string;
    readonly payload: CompleteDailyTurnInputType;
    readonly nowMs?: number;
  }): HocPendingDailyTurnEntry {
    const nowMs = params.nowMs ?? Date.now();
    this.purgeExpired(nowMs);
    const cleanChildId = params.childId.trim();
    const validated = CompleteDailyTurnInput.parse(params.payload);
    const idempKey = validated.idempotencyKey?.trim() || `hoc_q_${nowMs.toString(36)}_${++this.fallbackKeySeq}`;
    const normalizedPayload: CompleteDailyTurnInputType = { ...validated, idempotencyKey: idempKey };
    const dedupeKey = `${cleanChildId}::${idempKey}`;

    const existingIdx = this.entries.findIndex(item => item.dedupeKey === dedupeKey);
    if (existingIdx >= 0) {
      const updated: HocPendingDailyTurnEntry = {
        ...this.entries[existingIdx]!,
        endpointUrl: params.endpointUrl,
        payload: normalizedPayload,
      };
      this.entries[existingIdx] = updated;
      return updated;
    }

    while (this.entries.length >= this.maxEntries) this.entries.shift();
    const created: HocPendingDailyTurnEntry = {
      dedupeKey, childId: cleanChildId, endpointUrl: params.endpointUrl,
      payload: normalizedPayload, enqueuedAtMs: nowMs, attempts: 1,
    };
    this.entries.push(created);
    return created;
  }

  async flush(params: {
    readonly childId: string;
    readonly authToken: string;
    readonly fetchImpl?: typeof fetch;
    readonly nowMs?: number;
    readonly onSynced?: (data: CompleteDailyTurnResponseType, entry: HocPendingDailyTurnEntry) => void;
  }): Promise<HocTurnFlushResult> {
    if (this.flushingChain) await this.flushingChain.catch(() => undefined);
    const task = this.runFlushInternal(params);
    this.flushingChain = task;
    try {
      return await task;
    } finally {
      if (this.flushingChain === task) this.flushingChain = null;
    }
  }

  private async runFlushInternal(params: {
    readonly childId: string;
    readonly authToken: string;
    readonly fetchImpl?: typeof fetch;
    readonly nowMs?: number;
    readonly onSynced?: (data: CompleteDailyTurnResponseType, entry: HocPendingDailyTurnEntry) => void;
  }): Promise<HocTurnFlushResult> {
    const cleanChildId = params.childId.trim();
    const cleanToken = params.authToken.trim();
    this.purgeExpired(params.nowMs ?? Date.now());
    if (!cleanChildId || !cleanToken || this.size(cleanChildId) === 0) {
      return { syncedCount: 0, remainingCount: this.size(cleanChildId), droppedCount: 0, lastResponse: null };
    }

    const fetcher = params.fetchImpl ?? fetch;
    let syncedCount = 0;
    let droppedCount = 0;
    let lastResponse: CompleteDailyTurnResponseType | null = null;

    for (const entry of this.entries.filter(item => item.childId === cleanChildId)) {
      const liveIdx = this.entries.findIndex(item => item.dedupeKey === entry.dedupeKey);
      if (liveIdx < 0) continue;
      try {
        const res = await fetcher(entry.endpointUrl, {
          method: 'POST',
          headers: { Authorization: `Bearer ${cleanToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify(entry.payload),
        });
        if (res.ok) {
          this.entries.splice(liveIdx, 1);
          syncedCount += 1;
          const parsed = CompleteDailyTurnResponse.safeParse(await res.json().catch(() => null));
          if (parsed.success) {
            lastResponse = parsed.data;
            params.onSynced?.(parsed.data, entry);
          }
          continue;
        }
        if (isConsentOrAuthRevokedStatus(res.status)) {
          droppedCount += this.size(cleanChildId);
          this.clear(cleanChildId);
          break;
        }
        if (!isRetryableHttpStatus(res.status)) {
          this.entries.splice(liveIdx, 1);
          droppedCount += 1;
          continue;
        }
        this.entries[liveIdx] = { ...entry, attempts: entry.attempts + 1 };
        break;
      } catch {
        const stillIdx = this.entries.findIndex(item => item.dedupeKey === entry.dedupeKey);
        if (stillIdx >= 0) this.entries[stillIdx] = { ...entry, attempts: entry.attempts + 1 };
        break;
      }
    }

    return { syncedCount, remainingCount: this.size(cleanChildId), droppedCount, lastResponse };
  }

  async submitOrEnqueue(params: {
    readonly childId: string;
    readonly authToken: string;
    readonly endpointUrl: string;
    readonly payload: CompleteDailyTurnInputType;
    readonly fetchImpl?: typeof fetch;
    readonly nowMs?: number;
    readonly onSynced?: (data: CompleteDailyTurnResponseType, entry?: HocPendingDailyTurnEntry) => void;
  }): Promise<HocTurnSyncResult> {
    const cleanChildId = params.childId.trim();
    const cleanToken = params.authToken.trim();
    if (!cleanChildId || !cleanToken) return { status: 'DROPPED', httpStatus: 401, pendingCount: 0 };

    if (this.size(cleanChildId) > 0) {
      await this.flush({
        childId: cleanChildId, authToken: cleanToken, fetchImpl: params.fetchImpl, nowMs: params.nowMs,
        onSynced: (data, entry) => params.onSynced?.(data, entry),
      });
      if (this.size(cleanChildId) > 0) {
        this.enqueue({ childId: cleanChildId, endpointUrl: params.endpointUrl, payload: params.payload, nowMs: params.nowMs });
        return { status: 'QUEUED', pendingCount: this.size(cleanChildId) };
      }
    }

    const validated = CompleteDailyTurnInput.parse(params.payload);
    const fetcher = params.fetchImpl ?? fetch;
    try {
      const res = await fetcher(params.endpointUrl, {
        method: 'POST',
        headers: { Authorization: `Bearer ${cleanToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(validated),
      });
      if (res.ok) {
        const parsed = CompleteDailyTurnResponse.safeParse(await res.json().catch(() => null));
        if (parsed.success) {
          params.onSynced?.(parsed.data);
          return { status: 'SYNCED', response: parsed.data, pendingCount: this.size(cleanChildId) };
        }
        return { status: 'SYNCED', response: null, pendingCount: this.size(cleanChildId) };
      }
      if (isConsentOrAuthRevokedStatus(res.status)) {
        this.clear(cleanChildId);
        return { status: 'DROPPED', httpStatus: res.status, pendingCount: 0 };
      }
      if (isRetryableHttpStatus(res.status)) {
        this.enqueue({ childId: cleanChildId, endpointUrl: params.endpointUrl, payload: validated, nowMs: params.nowMs });
        return { status: 'QUEUED', pendingCount: this.size(cleanChildId) };
      }
      return { status: 'DROPPED', httpStatus: res.status, pendingCount: this.size(cleanChildId) };
    } catch {
      this.enqueue({ childId: cleanChildId, endpointUrl: params.endpointUrl, payload: validated, nowMs: params.nowMs });
      return { status: 'QUEUED', pendingCount: this.size(cleanChildId) };
    }
  }
}

export const sharedHocPendingDailyTurnQueue = new HocPendingDailyTurnQueue();
