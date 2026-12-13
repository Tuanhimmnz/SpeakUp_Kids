import { randomUUID } from 'node:crypto';
import {
  PronunciationVerdict,
  ReviewQueueItem,
  ReviewQueueResponse,
  detectPhonologicalPairGroup,
  type PronunciationVerdictType,
  type ReviewQueueItemType,
  type ReviewQueueResponseType,
} from '@speakup/contracts';

export type LeitnerBoxNumber = 1 | 2 | 3 | 4 | 5;

export const LEITNER_BOX_INTERVAL_DAYS: Readonly<Record<LeitnerBoxNumber, number>> = {
  1: 1,
  2: 2,
  3: 4,
  4: 7,
  5: 14,
};

const DAY_MS = 86_400_000;
const VN_UTC_OFFSET_MS = 7 * 3_600_000;

/**
 * Anchors `(currentVnDay + intervalDays)` to `00:00:00.000 Asia/Ho_Chi_Minh (+07:00)`
 * (i.e. `17:00:00.000Z` of the preceding UTC date).
 */
export function computeVnMidnightDueAt(now: Date, intervalDays: number): Date {
  const vnShiftedMs = now.getTime() + VN_UTC_OFFSET_MS;
  const vnDayIndex = Math.floor(vnShiftedMs / DAY_MS);
  const currentVnMidnightUtcMs = vnDayIndex * DAY_MS - VN_UTC_OFFSET_MS;
  return new Date(currentVnMidnightUtcMs + intervalDays * DAY_MS);
}

export function clampLeitnerBox(box: number | null | undefined): LeitnerBoxNumber {
  if (typeof box !== 'number' || !Number.isFinite(box)) return 1;
  const truncated = Math.trunc(box);
  if (truncated <= 1) return 1;
  if (truncated >= 5) return 5;
  return truncated as LeitnerBoxNumber;
}

export interface NextLeitnerState {
  readonly box: LeitnerBoxNumber;
  readonly dueAt: Date;
  readonly intervalDays: number;
  readonly lastVerdict: PronunciationVerdictType;
}

/**
 * 5-Box Leitner spaced-repetition transition:
 * - Box intervals: 1 -> 1d, 2 -> 2d, 3 -> 4d, 4 -> 7d, 5 -> 14d
 * - CORRECT: promotes `Math.min(5, currentBox + 1)`, `dueAt = now + interval(nextBox)`
 * - CONFUSED (or missed card in WordRain): resets to Box 1, `dueAt = now + 1 day`
 * - UNCLEAR: keeps `currentBox`, `dueAt = now + 1 day`
 */
export function computeNextLeitnerState(params: {
  currentBox: number | null | undefined;
  verdict: PronunciationVerdictType;
  now?: Date;
}): NextLeitnerState {
  const now = params.now ?? new Date();
  const verdict = PronunciationVerdict.parse(params.verdict);
  const currentBox = clampLeitnerBox(params.currentBox);

  if (verdict === 'CORRECT') {
    const nextBox = clampLeitnerBox(currentBox + 1);
    const intervalDays = LEITNER_BOX_INTERVAL_DAYS[nextBox];
    return {
      box: nextBox,
      dueAt: computeVnMidnightDueAt(now, intervalDays),
      intervalDays,
      lastVerdict: verdict,
    };
  }

  if (verdict === 'CONFUSED') {
    return {
      box: 1,
      dueAt: computeVnMidnightDueAt(now, 1),
      intervalDays: 1,
      lastVerdict: verdict,
    };
  }

  return {
    box: currentBox,
    dueAt: new Date(now.getTime() + DAY_MS),
    intervalDays: 1,
    lastVerdict: verdict,
  };
}

export interface ReviewItemRowLike {
  id: string;
  childId: string;
  exerciseId: string;
  box: number;
  dueAt: Date | string;
  lastVerdict: string | null;
  reviewCount: number;
  updatedAt: Date | string;
  exercise?: {
    id: string;
    targetText: string;
    minimalPairText?: string | null;
    phonologicalPair?: string | null;
  } | null;
}

export interface ReviewItemDbDelegate {
  findUnique?: (args: {
    where: { childId_exerciseId: { childId: string; exerciseId: string } };
  }) => Promise<ReviewItemRowLike | null>;
  findFirst?: (args: {
    where: { childId: string; exerciseId: string };
  }) => Promise<ReviewItemRowLike | null>;
  findMany?: (args: {
    where: { childId: string };
    include?: { exercise?: boolean | object };
    orderBy?: unknown;
    take?: number;
  }) => Promise<ReviewItemRowLike[]>;
  upsert?: (args: {
    where: { childId_exerciseId: { childId: string; exerciseId: string } };
    create: {
      id?: string;
      childId: string;
      exerciseId: string;
      box: number;
      dueAt: Date;
      lastVerdict: string;
      reviewCount: number;
      updatedAt: Date;
    };
    update: {
      box: number;
      dueAt: Date;
      lastVerdict: string;
      reviewCount: number;
      updatedAt: Date;
    };
  }) => Promise<ReviewItemRowLike>;
  create?: (args: {
    data: {
      id?: string;
      childId: string;
      exerciseId: string;
      box: number;
      dueAt: Date;
      lastVerdict: string;
      reviewCount: number;
      updatedAt: Date;
    };
  }) => Promise<ReviewItemRowLike>;
  update?: (args: {
    where: { id: string };
    data: {
      box: number;
      dueAt: Date;
      lastVerdict: string;
      reviewCount: number;
      updatedAt: Date;
    };
  }) => Promise<ReviewItemRowLike>;
  deleteMany?: (args: { where: { childId: string } }) => Promise<{ count: number }>;
}

export async function upsertChildReviewItem(
  tx: { reviewItem?: ReviewItemDbDelegate },
  params: {
    childId: string;
    exerciseId: string;
    verdict: PronunciationVerdictType;
    now?: Date;
  },
): Promise<{ box: LeitnerBoxNumber; dueAt: Date; reviewCount: number }> {
  const now = params.now ?? new Date();
  const delegate = tx.reviewItem;

  let existing: ReviewItemRowLike | null = null;
  if (delegate?.findUnique) {
    existing = await delegate.findUnique({
      where: {
        childId_exerciseId: {
          childId: params.childId,
          exerciseId: params.exerciseId,
        },
      },
    });
  } else if (delegate?.findFirst) {
    existing = await delegate.findFirst({
      where: { childId: params.childId, exerciseId: params.exerciseId },
    });
  } else if (delegate?.findMany) {
    const all = await delegate.findMany({ where: { childId: params.childId } });
    existing = all.find(r => r.exerciseId === params.exerciseId) ?? null;
  }

  const next = computeNextLeitnerState({
    currentBox: existing?.box ?? 1,
    verdict: params.verdict,
    now,
  });
  const nextCount = (existing?.reviewCount ?? 0) + 1;

  if (delegate?.upsert) {
    await delegate.upsert({
      where: {
        childId_exerciseId: {
          childId: params.childId,
          exerciseId: params.exerciseId,
        },
      },
      create: {
        childId: params.childId,
        exerciseId: params.exerciseId,
        box: next.box,
        dueAt: next.dueAt,
        lastVerdict: next.lastVerdict,
        reviewCount: 1,
        updatedAt: now,
      },
      update: {
        box: next.box,
        dueAt: next.dueAt,
        lastVerdict: next.lastVerdict,
        reviewCount: nextCount,
        updatedAt: now,
      },
    });
  } else if (existing && delegate?.update) {
    await delegate.update({
      where: { id: existing.id },
      data: {
        box: next.box,
        dueAt: next.dueAt,
        lastVerdict: next.lastVerdict,
        reviewCount: nextCount,
        updatedAt: now,
      },
    });
  } else if (!existing && delegate?.create) {
    await delegate.create({
      data: {
        id: randomUUID(),
        childId: params.childId,
        exerciseId: params.exerciseId,
        box: next.box,
        dueAt: next.dueAt,
        lastVerdict: next.lastVerdict,
        reviewCount: 1,
        updatedAt: now,
      },
    });
  }

  return {
    box: next.box,
    dueAt: next.dueAt,
    reviewCount: existing ? nextCount : 1,
  };
}

export function buildChildReviewQueue(params: {
  childId: string;
  rows: readonly ReviewItemRowLike[];
  exerciseMap?: ReadonlyMap<
    string,
    { targetText: string; minimalPairText?: string | null; phonologicalPair?: string | null }
  >;
  now?: Date;
}): ReviewQueueResponseType {
  const now = params.now ?? new Date();
  const nowMs = now.getTime();
  const boxCounts: Record<string, number> = {
    '1': 0,
    '2': 0,
    '3': 0,
    '4': 0,
    '5': 0,
  };

  const dueItems: ReviewQueueItemType[] = [];
  const upcomingItems: ReviewQueueItemType[] = [];

  for (const row of params.rows) {
    const box = clampLeitnerBox(row.box);
    boxCounts[String(box)] = (boxCounts[String(box)] ?? 0) + 1;

    const dueDate = row.dueAt instanceof Date ? row.dueAt : new Date(row.dueAt);
    const updatedDate = row.updatedAt instanceof Date ? row.updatedAt : new Date(row.updatedAt);
    const isDue = dueDate.getTime() <= nowMs;

    const exMeta = row.exercise ?? params.exerciseMap?.get(row.exerciseId) ?? null;
    const targetText = exMeta?.targetText ?? '';
    const pairGroup =
      exMeta?.phonologicalPair && exMeta.phonologicalPair !== 'other'
        ? exMeta.phonologicalPair
        : targetText
          ? detectPhonologicalPairGroup(targetText)
          : 'other';

    const parsedVerdict = PronunciationVerdict.safeParse(row.lastVerdict);
    const item = ReviewQueueItem.parse({
      id: row.id,
      exerciseId: row.exerciseId,
      targetText: targetText || 'Bài ôn tập',
      minimalPairText: exMeta?.minimalPairText ?? null,
      phonologicalPair: pairGroup,
      box,
      dueAt: dueDate.toISOString(),
      isDue,
      lastVerdict: parsedVerdict.success ? parsedVerdict.data : null,
      reviewCount: Math.max(0, Math.trunc(row.reviewCount ?? 0)),
      updatedAt: updatedDate.toISOString(),
    });

    if (isDue) {
      dueItems.push(item);
    } else {
      upcomingItems.push(item);
    }
  }

  dueItems.sort(
    (a, b) =>
      a.box - b.box ||
      Date.parse(a.dueAt) - Date.parse(b.dueAt) ||
      a.exerciseId.localeCompare(b.exerciseId),
  );
  upcomingItems.sort(
    (a, b) =>
      Date.parse(a.dueAt) - Date.parse(b.dueAt) ||
      a.box - b.box ||
      a.exerciseId.localeCompare(b.exerciseId),
  );

  return ReviewQueueResponse.parse({
    childId: params.childId,
    generatedAt: now.toISOString(),
    dueCount: dueItems.length,
    upcomingCount: upcomingItems.length,
    boxCounts,
    dueItems,
    upcomingItems,
  });
}
