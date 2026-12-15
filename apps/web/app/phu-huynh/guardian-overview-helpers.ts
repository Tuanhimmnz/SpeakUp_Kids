import {
  PHONEME_GROUP_MASTERY_META,
  computePhonemeMasteryTier,
  type ChildResponse,
  type DailyMasteryLevelType,
  type DailyPathResponseType,
  type EthnicMinorityBreakdownType,
  type LearnerProfileType,
  type PhonemeMasteryTierType,
  type ProgressReportResponse,
} from '@speakup/contracts';
import type { z } from 'zod';

export type GuardianChildProfile = z.infer<typeof ChildResponse>;
export type GuardianProgressReport = z.infer<typeof ProgressReportResponse>;

export type CanonicalGuardianMasteryKey = 'UNEXPLORED' | 'GROWING' | 'NEEDS_REVIEW' | 'STEADY';

export const GUARDIAN_MASTERY_LABELS: Readonly<Record<CanonicalGuardianMasteryKey, string>> = {
  UNEXPLORED: 'Chưa luyện',
  GROWING: 'Đang luyện',
  NEEDS_REVIEW: 'Cần ôn',
  STEADY: 'Đã vững',
};

export const GUARDIAN_MASTERY_LEGEND_ORDER: readonly CanonicalGuardianMasteryKey[] = [
  'UNEXPLORED',
  'GROWING',
  'NEEDS_REVIEW',
  'STEADY',
] as const;

export const LEARNER_PROFILE_OPTIONS: ReadonlyArray<{
  readonly value: LearnerProfileType;
  readonly shortLabel: string;
  readonly printLabel: string;
  readonly description: string;
}> = [
  {
    value: 'NORTH_STANDARD',
    shortLabel: 'Chế độ tiếng Việt phổ thông',
    printLabel: 'Chế độ nghe chuẩn 1,0×',
    description: 'Chế độ tiếng Việt phổ thông (ưu tiên nhóm âm L/N, S/X, TR/CH)',
  },
  {
    value: 'ETHNIC_MINORITY',
    shortLabel: 'Chế độ tăng cường tiếng Việt (nghe chậm 0,8×)',
    printLabel: 'Chế độ nghe chậm 0,8×',
    description:
      'Chế độ tăng cường tiếng Việt (nghe chậm 0,8× · ưu tiên Thanh điệu & Âm cuối)',
  },
] as const;

export const DAILY_GOAL_MINUTE_OPTIONS = [5, 10, 15] as const;

export const GUARDIAN_HOME_ETHICS_NOTE =
  'Bảng theo dõi giáo dục tại nhà giúp bố mẹ đồng hành cùng con, không chấm điểm phần trăm và không thay thế đánh giá chuyên môn.';

export function normalizeMasteryKey(
  raw: DailyMasteryLevelType | PhonemeMasteryTierType | string | null | undefined,
): CanonicalGuardianMasteryKey {
  if (raw === 'STEADY') return 'STEADY';
  if (raw === 'GROWING') return 'GROWING';
  if (raw === 'NEEDS_REVIEW' || raw === 'NEEDS_PRACTICE') return 'NEEDS_REVIEW';
  return 'UNEXPLORED';
}

export function formatGuardianMasteryLabel(
  raw: DailyMasteryLevelType | PhonemeMasteryTierType | string | null | undefined,
): string {
  return GUARDIAN_MASTERY_LABELS[normalizeMasteryKey(raw)];
}

export interface SevenDayPracticeBar {
  readonly date: string;
  readonly shortLabel: string;
  readonly minutes: number;
  readonly attempts: number;
}

function formatShortViDay(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  return `${match[3]}/${match[2]}`;
}

export function getTodayHoChiMinhIso(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(now);
}

export interface RecentDayProgressPoint {
  readonly date: string;
  readonly minutes: number;
  readonly xp?: number;
  readonly lessonsCompleted?: number;
  readonly goalMet?: boolean;
}

export function buildSevenDayPracticeBars(params: {
  reportDaily?: GuardianProgressReport['daily'] | undefined;
  recentDays?: readonly RecentDayProgressPoint[] | undefined;
  report?:
    | (Partial<GuardianProgressReport> & {
        dailyStreak?: { recentDays?: readonly RecentDayProgressPoint[] };
      })
    | null;
  anchorDayIso?: string;
  todayMinutes?: number;
}): SevenDayPracticeBar[] {
  const reportDailyRows = params.reportDaily ?? params.report?.daily ?? [];
  const streakRecentRows =
    params.recentDays ??
    params.report?.dailyStreakSummary?.recentDays ??
    params.report?.dailyStreak?.recentDays ??
    [];
  const anchorRaw =
    params.anchorDayIso && /^\d{4}-\d{2}-\d{2}$/.test(params.anchorDayIso)
      ? params.anchorDayIso
      : getTodayHoChiMinhIso();
  const [yStr, mStr, dStr] = anchorRaw.split('-');
  const anchorUtc = Date.UTC(Number(yStr), Number(mStr) - 1, Number(dStr));

  const byDate = new Map<string, { observedAttempts: number; matchedObservations: number }>();
  for (const row of reportDailyRows) {
    byDate.set(row.date, {
      observedAttempts: row.observedAttempts,
      matchedObservations: row.matchedObservations,
    });
  }

  const recentByDate = new Map<string, RecentDayProgressPoint>();
  for (const row of streakRecentRows) {
    const prev = recentByDate.get(row.date);
    if (!prev || row.minutes > prev.minutes) {
      recentByDate.set(row.date, row);
    }
  }

  const bars: SevenDayPracticeBar[] = [];
  for (let offset = -6; offset <= 0; offset += 1) {
    const dt = new Date(anchorUtc + offset * 86400000);
    const yyyy = String(dt.getUTCFullYear());
    const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(dt.getUTCDate()).padStart(2, '0');
    const iso = `${yyyy}-${mm}-${dd}`;
    const entry = byDate.get(iso);
    const dailyProgressRow = recentByDate.get(iso);
    const attempts = entry?.observedAttempts ?? dailyProgressRow?.lessonsCompleted ?? 0;
    const sessionEstimatedMinutes = attempts > 0 && entry ? Math.max(1, Math.round(attempts * 1.5)) : 0;
    const mergedMinutes = Math.max(dailyProgressRow?.minutes ?? 0, sessionEstimatedMinutes);
    const minutes =
      offset === 0 && typeof params.todayMinutes === 'number'
        ? Math.max(params.todayMinutes, mergedMinutes)
        : mergedMinutes;
    bars.push({
      date: iso,
      shortLabel: formatShortViDay(iso),
      minutes,
      attempts,
    });
  }
  return bars;
}

export interface PhonemeMasteryRowView {
  readonly group: string;
  readonly labelVi: string;
  readonly masteryKey: CanonicalGuardianMasteryKey;
  readonly masteryLabel: string;
  readonly evaluatedTurns: number;
  readonly matchedTurns: number;
  readonly homeTipVi: string;
  readonly trackedViaDailyPath: boolean;
  readonly turnNoteVi: string;
}

const MASTERY_RANK: Readonly<Record<CanonicalGuardianMasteryKey, number>> = {
  UNEXPLORED: 0,
  NEEDS_REVIEW: 1,
  GROWING: 2,
  STEADY: 3,
};

function resolveDailyUnitMasteryMap(
  dailyPath: DailyPathResponseType | null | undefined,
): Map<string, CanonicalGuardianMasteryKey> {
  const unitMap = new Map<string, CanonicalGuardianMasteryKey>();
  for (const unit of dailyPath?.units ?? []) {
    const key = normalizeMasteryKey(unit.masteryLevel);
    if (key === 'UNEXPLORED') continue;
    const tokens = unit.pairGroup
      .split(',')
      .map(part => part.trim().toLowerCase())
      .filter(Boolean);
    for (const pg of tokens) {
      const prev = unitMap.get(pg);
      if (!prev || MASTERY_RANK[key] > MASTERY_RANK[prev]) {
        unitMap.set(pg, key);
      }
    }
  }
  return unitMap;
}

function lookupDailyUnitMasteryForGroup(
  unitMap: ReadonlyMap<string, CanonicalGuardianMasteryKey>,
  group: string,
): CanonicalGuardianMasteryKey {
  const direct = unitMap.get(group);
  if (direct && direct !== 'UNEXPLORED') return direct;
  if (group === 'hỏi/ngã') {
    const toneLevel = unitMap.get('tone') ?? unitMap.get('tones-6');
    if (toneLevel && toneLevel !== 'UNEXPLORED') return toneLevel;
  }
  if (group === 'n/ng' || group === 't/c' || group === 'm/p') {
    const codaLevel = unitMap.get('final_coda');
    if (codaLevel && codaLevel !== 'UNEXPLORED') return codaLevel;
  }
  return 'UNEXPLORED';
}

export function buildPhonemeRows(
  report: GuardianProgressReport | null,
  dailyPath?: DailyPathResponseType | null,
): PhonemeMasteryRowView[] {
  const reportMap = new Map(
    (report?.phonemeGroupMastery ?? []).map(item => [item.group, item]),
  );
  const unitMap = resolveDailyUnitMasteryMap(dailyPath);

  return PHONEME_GROUP_MASTERY_META.map(meta => {
    const fromReport = reportMap.get(meta.group);
    if (fromReport) {
      const tier =
        fromReport.masteryTier ??
        computePhonemeMasteryTier(fromReport.evaluatedTurns, fromReport.matchedTurns);
      const reportKey = normalizeMasteryKey(tier);
      const unitUpgradeKey =
        reportKey === 'UNEXPLORED' && fromReport.evaluatedTurns === 0
          ? lookupDailyUnitMasteryForGroup(unitMap, meta.group)
          : 'UNEXPLORED';
      const trackedViaDailyPath = unitUpgradeKey !== 'UNEXPLORED';
      const effectiveKey = trackedViaDailyPath ? unitUpgradeKey : reportKey;
      const turnNoteVi =
        fromReport.evaluatedTurns > 0
          ? `${fromReport.matchedTurns} / ${fromReport.evaluatedTurns} lượt nghe rõ`
          : trackedViaDailyPath
            ? 'Đang theo dõi qua lộ trình hằng ngày'
            : 'Chưa có lượt luyện trong kỳ';
      return {
        group: meta.group,
        labelVi: fromReport.labelVi || meta.labelVi,
        masteryKey: effectiveKey,
        masteryLabel: GUARDIAN_MASTERY_LABELS[effectiveKey],
        evaluatedTurns: fromReport.evaluatedTurns,
        matchedTurns: fromReport.matchedTurns,
        homeTipVi: fromReport.homeTipVi || meta.homeTipVi,
        trackedViaDailyPath,
        turnNoteVi,
      };
    }

    const fallbackKey = lookupDailyUnitMasteryForGroup(unitMap, meta.group);
    const trackedViaDailyPath = fallbackKey !== 'UNEXPLORED';
    return {
      group: meta.group,
      labelVi: meta.labelVi,
      masteryKey: fallbackKey,
      masteryLabel: GUARDIAN_MASTERY_LABELS[fallbackKey],
      evaluatedTurns: 0,
      matchedTurns: 0,
      homeTipVi: meta.homeTipVi,
      trackedViaDailyPath,
      turnNoteVi: trackedViaDailyPath
        ? 'Đang theo dõi qua lộ trình hằng ngày'
        : 'Chưa có lượt luyện trong kỳ',
    };
  });
}

export function buildPhonemeMasteryRows(
  dailyPath: DailyPathResponseType | null,
  report: GuardianProgressReport | null,
): PhonemeMasteryRowView[] {
  return buildPhonemeRows(report, dailyPath);
}

export function deriveEthnicMinoritySplit(
  dailyPath: DailyPathResponseType | null,
  report: GuardianProgressReport | null,
): EthnicMinorityBreakdownType {
  const direct = dailyPath?.ethnicMinorityBreakdown ?? report?.ethnicMinorityBreakdown;
  if (direct) {
    return direct;
  }
  const rows = buildPhonemeMasteryRows(dailyPath, report);
  const toneRow = rows.find(r => r.group === 'hỏi/ngã');
  const codaRows = rows.filter(r => r.group === 'n/ng' || r.group === 't/c' || r.group === 'm/p');
  const codaEval = codaRows.reduce((sum, r) => sum + r.evaluatedTurns, 0);
  const codaMatched = codaRows.reduce((sum, r) => sum + r.matchedTurns, 0);
  const codaTier = normalizeMasteryKey(computePhonemeMasteryTier(codaEval, codaMatched));

  return {
    toneMastery: toneRow ? toneRow.masteryKey : 'UNEXPLORED',
    finalConsonantMastery: codaRows.some(r => r.masteryKey !== 'UNEXPLORED')
      ? (codaRows.find(r => r.masteryKey !== 'UNEXPLORED')?.masteryKey ?? codaTier)
      : codaTier,
    toneSteadyCount: toneRow && toneRow.masteryKey === 'STEADY' ? 1 : 0,
    finalConsonantSteadyCount: codaRows.filter(r => r.masteryKey === 'STEADY').length,
    toneEvaluatedCount: toneRow?.evaluatedTurns ?? 0,
    finalConsonantEvaluatedCount: codaEval,
  };
}

export type UnclearAttemptItem = GuardianProgressReport['history'][number];

export function extractUnclearReviewItems(
  report: GuardianProgressReport | null,
  resolvedIds: ReadonlySet<string> = new Set(),
): UnclearAttemptItem[] {
  if (!report) return [];
  return report.history.filter(item => {
    if (resolvedIds.has(item.attemptId)) return false;
    if (item.jobStatus !== 'COMPLETED') return false;
    const effective = item.effectiveDecision ?? item.automaticFeedback;
    return effective === 'NEEDS_REVIEW';
  });
}
