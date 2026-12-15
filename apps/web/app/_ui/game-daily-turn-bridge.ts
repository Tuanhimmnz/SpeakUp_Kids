'use client';

import {
  CompleteDailyTurnInput,
  CompleteDailyTurnResponse,
  normalizeVietnameseText,
  type CompleteDailyTurnResponseType,
  type GameFocusVerdictValue,
  type GameVoiceTurnOutcomeValue,
  type PronunciationVerdictType,
} from '@speakup/contracts';

export type GameDailyTurnSource = 'SPEECH_GAME' | 'NON_LA_JUMP';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createGameRunNonce(prefix = 'run'): string {
  const rand =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  const cleanPrefix = prefix.trim().replace(/[^a-zA-Z0-9_-]/g, '') || 'run';
  return `${cleanPrefix}_${rand}`;
}

export function mapGameOutcomeToDailyVerdict(
  outcome: GameVoiceTurnOutcomeValue,
  focusVerdict?: GameFocusVerdictValue | null,
): PronunciationVerdictType {
  if (focusVerdict === 'FOIL_HEARD') {
    return 'CONFUSED';
  }
  if (
    focusVerdict === 'TARGET_HEARD' ||
    outcome === 'BULLSEYE' ||
    outcome === 'CLOSE_HIT'
  ) {
    return 'CORRECT';
  }
  return 'UNCLEAR';
}

export interface SubmitGameDailyTurnParams {
  readonly apiUrl: string;
  readonly token?: string | null;
  readonly childId?: string | null;
  readonly consentActive?: boolean;
  readonly source: GameDailyTurnSource;
  readonly verdict: PronunciationVerdictType;
  readonly targetText: string;
  readonly exerciseId?: string | null;
  readonly entryId?: string | null;
  readonly phonemeGroup?: string | null;
  readonly confusedGroup?: string | null;
  readonly xpEarned?: number;
  readonly durationSeconds?: number;
  readonly idempotencyKey?: string;
  readonly fetchImpl?: typeof fetch;
}

export async function submitGameDailyTurn(
  params: SubmitGameDailyTurnParams,
): Promise<CompleteDailyTurnResponseType | null> {
  const token = (params.token ?? '').trim();
  const childId = (params.childId ?? '').trim();
  if (!token || !childId || params.consentActive === false) {
    return null;
  }

  const cleanText = normalizeVietnameseText(params.targetText ?? '').trim().slice(0, 160);
  const validExerciseId =
    params.exerciseId && UUID_RE.test(params.exerciseId.trim())
      ? params.exerciseId.trim()
      : undefined;

  if (!validExerciseId && !cleanText) {
    return null;
  }

  const defaultXp = params.verdict === 'CORRECT' ? 10 : 5;
  const rawXp = params.xpEarned ?? defaultXp;
  const clampedXp = Math.max(0, Math.min(200, Math.trunc(Number.isFinite(rawXp) ? rawXp : defaultXp)));
  const rawDur = params.durationSeconds ?? 10;
  const clampedDuration = Math.max(
    1,
    Math.min(120, Math.round(Number.isFinite(rawDur) ? rawDur : 10)),
  );
  const cleanIdem =
    (params.idempotencyKey ?? '').trim().slice(0, 120) ||
    createGameRunNonce(`game-${params.source.toLowerCase()}`);

  const candidatePayload = {
    ...(validExerciseId ? { exerciseId: validExerciseId } : {}),
    ...(params.entryId ? { entryId: params.entryId.trim().slice(0, 80) } : {}),
    ...(cleanText ? { word: cleanText, targetText: cleanText } : {}),
    ...(params.phonemeGroup ? { phonemeGroup: params.phonemeGroup.trim().slice(0, 40) } : {}),
    ...(params.confusedGroup ? { confusedGroup: params.confusedGroup.trim().slice(0, 40) } : {}),
    verdict: params.verdict,
    xpEarned: clampedXp,
    durationSeconds: clampedDuration,
    source: params.source,
    lessonCompleted: false,
    idempotencyKey: cleanIdem,
  };

  const validatedInput = CompleteDailyTurnInput.safeParse(candidatePayload);
  if (!validatedInput.success) {
    return null;
  }

  const cleanBase = (params.apiUrl || '/v1').trim().replace(/\/+$/, '') || '/v1';
  const fetcher = params.fetchImpl ?? fetch;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4500);

  try {
    const res = await fetcher(
      `${cleanBase}/children/${encodeURIComponent(childId)}/daily-turn`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(validatedInput.data),
        signal: ctrl.signal,
      },
    );
    clearTimeout(timer);
    if (!res.ok) return null;
    const parsed = CompleteDailyTurnResponse.safeParse(await res.json());
    return parsed.success ? parsed.data : null;
  } catch {
    clearTimeout(timer);
    return null;
  }
}
