'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  CANONICAL_PHONEME_GROUPS_10,
  CURRICULUM_STAGES,
  CURRICULUM_STAGE_META,
  DialectMode,
  LearnerProfile,
  PHONEME_GROUP_MASTERY_META,
  type AssignmentResponse,
  buildVietnamesePhonologicalCompanionHint,
  type ChildResponse,
  computePhonemeMasteryTier,
  type CurriculumStageType,
  deriveCodaMinimalFoil,
  type DialectModeType,
  type GameSummaryResponseType,
  type LearnerProfileType,
  matchesPhonologicalPairGroup,
  type PhonemeContrastGroup10Type,
  type PhonemeGroupMasteryItemType,
  type PhonemeMasteryTierType,
  type PhonologicalPairGroup,
  type ProgressReportResponse,
  type ReviewDetailResponse,
  selectCompanionDisplayTips,
  type UserResponse,
} from '@speakup/contracts';
import { PracticePlanPanel } from '../PracticePlanPanel';
import { ActivityHeatmap, WeeklySummaryBox } from '../components/ui-kit';
import { AdultGameSummaryPanel } from '../components/speech-games/summary';
import { decisionLabels } from './error-messages';
import { PopIcon } from './icons';
import { GuardianPhonemeAnalytics } from './guardian-phoneme-analytics';
import { getExerciseTopicMeta } from './vietnamese-voice-catalog';
import { buildSevenDayPracticeBars } from '../phu-huynh/guardian-overview-helpers';
import { LiveAudioSpectrum } from './voice-visualizer';

type User = (typeof UserResponse)['_output'];
type Child = (typeof ChildResponse)['_output'];
type Report = (typeof ProgressReportResponse)['_output'];
type Review = (typeof ReviewDetailResponse)['_output'];
type Assignment = (typeof AssignmentResponse)['_output'];

export type GuardianDashboardSection =
  | 'overview'
  | 'assigned'
  | 'report'
  | 'review'
  | 'plan'
  | 'games';

const displayRatio = (metric: { numerator: number; denominator: number }) =>
  metric.denominator ? metric.numerator + ' / ' + metric.denominator : 'Chưa có dữ liệu';

/* Parent-facing presentation helpers: plain Vietnamese dates, no IANA timezone ids or rule ids. */
const VIETNAM_TIME_ZONES = new Set(['Asia/Ho_Chi_Minh', 'Asia/Saigon']);

function formatParentDate(iso: string, dayOffset = 0): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!match) return iso;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + dayOffset));
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${date.getUTCFullYear()}`;
}

function describeParentWindow(window: { from: string; to: string; timeZone: string }): string {
  // `to` is exclusive in the API contract, so the last shown day is the day before it.
  const zoneNote = VIETNAM_TIME_ZONES.has(window.timeZone) ? '' : ` · theo giờ ${window.timeZone}`;
  return `Từ ${formatParentDate(window.from)} đến ${formatParentDate(window.to, -1)}${zoneNote}`;
}

export const GUARDIAN_WEEKLY_LN_ETHICS_FOOTER =
  'Công cụ đồng hành tại nhà giúp bé rèn chuẩn phát âm – chính tả học đường, tôn trọng thói quen phương ngữ vùng miền và không thay thế đánh giá chuyên môn. Gia đình có thể tham vấn thêm chuyên viên âm ngữ nếu bé gặp khó khăn giao tiếp kéo dài ở nhiều nhóm âm.';

export function computeEffectiveCompletedSessions(
  report: Pick<Report, 'metrics' | 'adherence'> | null | undefined,
): number {
  if (!report) return 0;
  const sessionComp =
    report.metrics.sessionCompletion?.numerator ??
    report.metrics.completedPracticedSessions.numerator;
  const practicedComp = report.metrics.completedPracticedSessions.numerator;
  const adherenceComp =
    report.adherence.reason === 'SCHEDULED_PLAN_SESSIONS'
      ? (report.adherence.numerator ?? 0)
      : 0;
  return Math.max(0, sessionComp, practicedComp, adherenceComp);
}

export function buildWeeklyLnTrend(lnSummary?: GameSummaryResponseType['lnSummary'] | null): {
  kind: 'up' | 'steady';
  label: string;
} {
  if (!lnSummary) {
    return { kind: 'steady', label: 'Đều nhịp cùng tuần trước' };
  }
  const hasExplicitCounts = lnSummary.targetNTotal + lnSummary.targetLTotal > 0;
  const curClear = hasExplicitCounts
    ? lnSummary.targetNCorrect + lnSummary.targetLCorrect
    : lnSummary.targetHeardCount;
  const curTotal = hasExplicitCounts
    ? lnSummary.targetNTotal + lnSummary.targetLTotal
    : lnSummary.targetHeardCount + lnSummary.foilHeardCount;
  const hasPrevExplicit =
    lnSummary.prevWindowTargetNTotal + lnSummary.prevWindowTargetLTotal > 0;
  const prevClear = hasPrevExplicit
    ? lnSummary.prevWindowTargetNCorrect + lnSummary.prevWindowTargetLCorrect
    : lnSummary.prevWindowTargetHeardCount;
  const prevTotal = lnSummary.prevWindowTargetNTotal + lnSummary.prevWindowTargetLTotal;

  if (curTotal === 0 && prevTotal === 0 && prevClear === 0) {
    return { kind: 'steady', label: 'Đều nhịp cùng tuần trước' };
  }
  if (curTotal > 0 && prevTotal > 0) {
    const lhs = curClear * prevTotal;
    const rhs = prevClear * curTotal;
    if (lhs > rhs || (lhs === rhs && curClear > prevClear)) {
      return {
        kind: 'up',
        label: `Tăng so với tuần trước (${prevClear} / ${prevTotal} → ${curClear} / ${curTotal})`,
      };
    }
    if (lhs === rhs) {
      return {
        kind: 'steady',
        label: `Đều nhịp cùng tuần trước (${prevClear} / ${prevTotal} → ${curClear} / ${curTotal})`,
      };
    }
    return {
      kind: 'steady',
      label: `Cùng bé giữ nhịp đều (${prevClear} / ${prevTotal} → ${curClear} / ${curTotal})`,
    };
  }
  if (curTotal > 0 && prevTotal === 0) {
    if (curClear > prevClear) {
      return {
        kind: 'up',
        label: `Tăng so với tuần trước (${prevClear} / 0 → ${curClear} / ${curTotal})`,
      };
    }
    return {
      kind: 'steady',
      label: `Đều nhịp cùng tuần trước (${curClear} / ${curTotal} lượt tuần này)`,
    };
  }
  return { kind: 'steady', label: 'Đều nhịp cùng tuần trước' };
}

export function selectWeeklyLnCoachingTip(
  lnSummary?: GameSummaryResponseType['lnSummary'] | null,
): string {
  const nToL = lnSummary?.directionNtoL ?? 0;
  const lToN = lnSummary?.directionLtoN ?? 0;
  if (nToL > lToN) {
    return 'Gợi ý tối nay: đặt nhẹ ngón tay lên cánh mũi bé khi ngân âm N (như «nửa», «nón») để cảm nhận độ rung nhẹ, giúp con gắn khẩu hình với mặt chữ N khi đọc – viết chính tả ở trường.';
  }
  if (lToN > 0) {
    return 'Gợi ý tối nay: cho bé hát nhịp la-la-la để đầu lưỡi chạm lợi trên rồi bật nhẹ ra miệng (như «lửa», «lá»), giúp con nhận rõ chữ L theo chuẩn phát âm – chính tả học đường.';
  }
  return 'Gợi ý tối nay: duy trì 5–10 phút nghe phân biệt cặp từ L / N theo nghĩa và gọi tên tranh cùng bé trên nền tôn trọng giọng nói tự nhiên của gia đình.';
}

export function buildParentWeeklySummary(input: {
  windowDays: number;
  scheduledSessions: number | null;
  completedSessions: number;
  adherenceCompletedSessions?: number | null;
  eligibleObservations: number;
  matchedObservations: number;
}): string {
  const effectiveCompletedSessions = Math.max(
    0,
    input.completedSessions,
    input.adherenceCompletedSessions ?? 0,
  );
  if (input.eligibleObservations === 0 && effectiveCompletedSessions === 0) {
    return 'Chưa có buổi luyện nào trong khoảng ngày này. Vài phút mỗi ngày cùng bé là đủ để bắt đầu.';
  }
  let sessionsPart: string;
  if (input.scheduledSessions === null || input.scheduledSessions <= 0) {
    sessionsPart = `bé đã hoàn thành ${effectiveCompletedSessions} buổi luyện`;
  } else if (
    typeof input.adherenceCompletedSessions === 'number' &&
    input.adherenceCompletedSessions >= 0 &&
    input.adherenceCompletedSessions < effectiveCompletedSessions
  ) {
    const freeSessions = effectiveCompletedSessions - input.adherenceCompletedSessions;
    sessionsPart =
      `bé đã hoàn thành ${effectiveCompletedSessions} buổi luyện ` +
      `(${input.adherenceCompletedSessions} buổi trong lịch ${input.scheduledSessions} buổi và ${freeSessions} buổi tự chọn)`;
  } else {
    sessionsPart = `bé đã hoàn thành ${effectiveCompletedSessions} trong ${input.scheduledSessions} buổi theo kế hoạch`;
  }
  return (
    `Trong ${input.windowDays} ngày qua, ${sessionsPart}. ` +
    `Có ${input.matchedObservations} trong ${input.eligibleObservations} bản thu nghe rõ khớp với từ mục tiêu. ` +
    'Đây là số đếm để bố mẹ theo dõi cùng bé, không phải điểm số.'
  );
}

const PARENT_CRITERIA_LABELS: Record<string, string> = {
  PRACTICE_CRITERIA_MET: 'Bé nói khớp đều (tham khảo)',
  CRITERIA_NOT_MET: 'Cùng bé luyện thêm',
  INSUFFICIENT_DATA: 'Chưa đủ lượt để nhận xét',
  NOT_EVALUATED_WINDOW: 'Chỉ xét 14 ngày gần nhất',
};

const parentCriteriaLabel = (code: string) => PARENT_CRITERIA_LABELS[code] ?? decisionLabels[code] ?? code;

const PARENT_DECISION_LABELS: Record<string, string> = {
  TARGET_MATCHED: 'Khớp từ mục tiêu',
  NOT_MATCHED: 'Chưa khớp từ mục tiêu',
  NEEDS_REVIEW: 'Cần bố mẹ nghe lại',
  INSUFFICIENT_DATA: 'Bản thu chưa đủ rõ',
};

const parentDecisionLabel = (code: string | null | undefined) =>
  code ? (PARENT_DECISION_LABELS[code] ?? decisionLabels[code] ?? code) : 'Chưa có kết quả';

const GUARDIAN_PAIR_OPTIONS = CANONICAL_PHONEME_GROUPS_10;

const PHONEME_TIER_LABELS: Readonly<Record<PhonemeMasteryTierType, string>> = {
  STEADY: 'Vững nhịp',
  GROWING: 'Đang vào guồng',
  NEEDS_PRACTICE: 'Cần đồng hành',
  UNEXPLORED: 'Chưa mở bài',
};

const PINNED_PHONEME_PAIR_LABELS: Readonly<Record<string, string>> = {
  'l/n': 'L / N',
  'tr/ch': 'TR / CH',
  's/x': 'S / X',
  'r/d/gi': 'R / D / GI',
  'ng/ngh': 'NG / NGH',
  'c/k/q': 'C / K / Q',
  'hỏi/ngã': 'Hỏi / Ngã',
  'n/ng': '-N / -NG',
  't/c': '-T / -C',
  'm/p': '-M / -P',
};

export function formatPinnedPhonemePairLabel(rawPair: string): string {
  const normalized = rawPair.trim().toLowerCase().replace(/^-/, '').replace(/\/-/g, '/');
  if (PINNED_PHONEME_PAIR_LABELS[normalized]) {
    return PINNED_PHONEME_PAIR_LABELS[normalized]!;
  }
  return rawPair
    .trim()
    .split('/')
    .map(part => part.trim().toUpperCase())
    .filter(Boolean)
    .join(' / ');
}

export const GUARDIAN_DIALECT_MODE_OPTIONS: ReadonlyArray<{
  readonly value: DialectModeType;
  readonly label: string;
}> = [
  { value: 'STANDARD_SCHOOL', label: 'Giọng: Chuẩn chính tả trường học' },
  { value: 'NORTH_HOME', label: 'Giọng: Đồng hành gia đình Miền Bắc' },
  { value: 'CENTRAL_HOME', label: 'Giọng: Đồng hành gia đình Miền Trung' },
  { value: 'SOUTH_HOME', label: 'Giọng: Đồng hành gia đình Miền Nam' },
] as const;

export interface GuardianDashboardProps {
  apiUrl: string;
  token: string;
  person: User;
  childrenList: Child[];
  childId: string;
  from: string;
  to: string;
  timeZone: string;
  busy: boolean;
  busyAction?:
    | 'load-report'
    | 'reload-profiles'
    | 'update-assignment'
    | 'delete-child'
    | 'open-review'
    | 'save-review'
    | null;
  report: Report | null;
  gameSummary?: GameSummaryResponseType | null;
  review: Review | null;
  audioBlobUrl: string;
  audioLoading: boolean;
  assignments: Assignment[];
  specialistId: string;
  decision: string;
  reason: string;
  activeSection?: GuardianDashboardSection;
  onSelectSection?: (section: GuardianDashboardSection) => void;
  onSectionChange?: (section: GuardianDashboardSection) => void;
  onSelectChild: (nextChildId: string) => void;
  onChangeFrom: (val: string) => void;
  onChangeTo: (val: string) => void;
  onChangeTimeZone: (val: string) => void;
  onRefreshReport: () => void;
  onReloadProfiles: () => void;
  onChangeSpecialistId: (val: string) => void;
  onUpdateAssignment: (active: boolean, targetId?: string) => void;
  onDeleteChild?: (targetChildId: string) => void;
  onUpdateChildProfile?: (
    targetChildId: string,
    patch: {
      currentStage?: CurriculumStageType;
      focusPhonemePairs?: string[];
      dialectMode?: DialectModeType;
      learnerProfile?: LearnerProfileType;
      dailyGoalMinutes?: number;
    },
  ) => Promise<boolean> | boolean | void;
  onOpenReview: (attemptId: string) => void;
  onPlayAttemptAudio: (attemptId: string) => void;
  onChangeDecision: (val: string) => void;
  onChangeReason: (val: string) => void;
  onSaveReview: () => void;
  onRequestAiWeeklySummary?: (payload: {
    scheduledSessions: number | null;
    completedSessions: number;
    eligibleObservations: number;
    matchedObservations: number;
    windowDays: number;
    timezone: string;
    ruleVersion: string;
  }) => Promise<{
    summary: string;
    modelId: string;
    validatorResult: string;
    usedFallback: boolean;
  }>;
}

export function GuardianDashboard({
  apiUrl,
  token,
  person,
  childrenList,
  childId,
  from,
  to,
  timeZone,
  busy,
  busyAction,
  report,
  gameSummary,
  review,
  audioBlobUrl,
  audioLoading,
  assignments,
  specialistId,
  decision,
  reason,
  activeSection = 'overview',
  onSelectSection,
  onSectionChange,
  onSelectChild,
  onChangeFrom,
  onChangeTo,
  onChangeTimeZone,
  onRefreshReport,
  onReloadProfiles,
  onChangeSpecialistId,
  onUpdateAssignment,
  onDeleteChild,
  onUpdateChildProfile,
  onOpenReview,
  onPlayAttemptAudio,
  onChangeDecision,
  onChangeReason,
  onSaveReview,
  onRequestAiWeeklySummary,
}: GuardianDashboardProps) {
  const handleSectionChange = onSelectSection ?? onSectionChange;
  const isStandaloneOverview = activeSection === 'overview' && !handleSectionChange;
  const activeChild = childrenList.find(c => c.id === childId);
  const isSupervisor = person?.role === 'SUPERVISOR';
  const reportBusy = busyAction !== undefined ? busyAction === 'load-report' || busyAction === 'reload-profiles' : busy;
  const assignmentBusy = busyAction !== undefined ? busyAction === 'update-assignment' : busy;
  const deleteChildBusy = busyAction !== undefined ? busyAction === 'delete-child' : busy;
  const reviewBusy = busyAction !== undefined ? busyAction === 'open-review' || busyAction === 'save-review' : busy;
  const [printAllMode, setPrintAllMode] = useState(false);
  const [historyPage, setHistoryPage] = useState(0);
  const [expandTargets, setExpandTargets] = useState(false);
  const [overviewSubtab, setOverviewSubtab] = useState<
    'all' | 'report' | 'plan-games' | 'journal-profile'
  >('all');
  const [expandOverviewReport, setExpandOverviewReport] = useState(false);
  const [expandOverviewHistory, setExpandOverviewHistory] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [confirmChildNickname, setConfirmChildNickname] = useState('');
  const [reviewAudioEl, setReviewAudioEl] = useState<HTMLAudioElement | null>(null);
  const [reviewAudioPlaying, setReviewAudioPlaying] = useState(false);
  const [reviewPlaybackRate, setReviewPlaybackRate] = useState<0.75 | 1 | 1.25>(1);
  const [aiWeeklySummary, setAiWeeklySummary] = useState<{
    summary: string;
    metaLabel: string;
    usedFallback: boolean;
  } | null>(null);
  const [aiWeeklyBusy, setAiWeeklyBusy] = useState(false);
  const [aiWeeklyError, setAiWeeklyError] = useState('');
  const aiWeeklyGenRef = useRef(0);
  const [draftStage, setDraftStage] = useState<CurriculumStageType>(() => {
    const rawStage = activeChild?.currentStage;
    return rawStage && (CURRICULUM_STAGES as readonly string[]).includes(rawStage)
      ? (rawStage as CurriculumStageType)
      : 'STAGE_1_ARTICULATION';
  });
  const [draftFocusPairs, setDraftFocusPairs] = useState<string[]>(() =>
    activeChild?.focusPhonemePairs && activeChild.focusPhonemePairs.length > 0
      ? [...activeChild.focusPhonemePairs]
      : ['l/n', 'tr/ch'],
  );
  const [draftDialectMode, setDraftDialectMode] = useState<DialectModeType>(() => {
    const parsed = DialectMode.safeParse(activeChild?.dialectMode);
    return parsed.success ? parsed.data : 'STANDARD_SCHOOL';
  });
  const [draftLearnerProfile, setDraftLearnerProfile] = useState<LearnerProfileType>(() => {
    const parsed = LearnerProfile.safeParse(activeChild?.learnerProfile);
    return parsed.success ? parsed.data : 'NORTH_STANDARD';
  });
  const [draftDailyGoalMinutes, setDraftDailyGoalMinutes] = useState<number>(
    () => activeChild?.dailyGoalMinutes ?? 5,
  );
  const [profileSaveBusy, setProfileSaveBusy] = useState(false);
  const [profileSaveNotice, setProfileSaveNotice] = useState('');
  const [matrixPinNotice, setMatrixPinNotice] = useState('');
  const dialectSaveGenRef = useRef(0);
  const pinSaveGenRef = useRef(0);
  const activeDialectLabel =
    GUARDIAN_DIALECT_MODE_OPTIONS.find(opt => opt.value === draftDialectMode)?.label ??
    'Chuẩn chính tả trường học';
  const [overviewGameSummary, setOverviewGameSummary] = useState<GameSummaryResponseType | null>(
    null,
  );

  useEffect(() => {
    const rawStage = activeChild?.currentStage;
    const validStage =
      rawStage && (CURRICULUM_STAGES as readonly string[]).includes(rawStage)
        ? (rawStage as CurriculumStageType)
        : 'STAGE_1_ARTICULATION';
    setDraftStage(validStage);
    setDraftFocusPairs(
      activeChild?.focusPhonemePairs && activeChild.focusPhonemePairs.length > 0
        ? [...activeChild.focusPhonemePairs]
        : ['l/n', 'tr/ch'],
    );
    const parsedDialect = DialectMode.safeParse(activeChild?.dialectMode);
    setDraftDialectMode(parsedDialect.success ? parsedDialect.data : 'STANDARD_SCHOOL');
    const parsedLearner = LearnerProfile.safeParse(activeChild?.learnerProfile);
    setDraftLearnerProfile(parsedLearner.success ? parsedLearner.data : 'NORTH_STANDARD');
    setDraftDailyGoalMinutes(activeChild?.dailyGoalMinutes ?? 5);
    setProfileSaveNotice('');
    setMatrixPinNotice('');
  }, [
    activeChild?.id,
    activeChild?.currentStage,
    activeChild?.focusPhonemePairs,
    activeChild?.dialectMode,
    activeChild?.learnerProfile,
    activeChild?.dailyGoalMinutes,
  ]);

  useEffect(() => {
    if (gameSummary !== undefined) return;
    setOverviewGameSummary(null);
    if (!token || !childId || !activeChild?.consentActive) return;
    let active = true;
    const controller = new AbortController();
    fetch(`${apiUrl}/children/${childId}/game-summary?days=7`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then(async res => {
        if (!res.ok) return null;
        return (await res.json()) as GameSummaryResponseType | null;
      })
      .then(data => {
        if (active && data) setOverviewGameSummary(data);
      })
      .catch(() => {
        // Non-blocking overview summary pill fetch
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [apiUrl, token, childId, activeChild?.consentActive]);

  async function handleQuickSaveChildStage(event: React.FormEvent) {
    event.preventDefault();
    if (!activeChild || profileSaveBusy) return;
    setProfileSaveBusy(true);
    setProfileSaveNotice('');
    try {
      const pairs = draftFocusPairs.length > 0 ? draftFocusPairs : ['l/n'];
      const dialectLabel =
        GUARDIAN_DIALECT_MODE_OPTIONS.find(opt => opt.value === draftDialectMode)?.label ??
        'Chuẩn chính tả trường học';
      const payload = {
        currentStage: draftStage,
        focusPhonemePairs: pairs,
        dialectMode: draftDialectMode,
        learnerProfile: draftLearnerProfile,
        dailyGoalMinutes: draftDailyGoalMinutes,
      };
      if (onUpdateChildProfile) {
        const ok = await onUpdateChildProfile(activeChild.id, payload);
        if (ok !== false) {
          setProfileSaveNotice(
            `Đã lưu ${CURRICULUM_STAGE_META[draftStage].shortLabel} · ${dialectLabel}.`,
          );
        }
      } else if (token) {
        const res = await fetch(`${apiUrl}/children/${activeChild.id}/profile`, {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
        });
        if (res.ok) {
          setProfileSaveNotice(
            `Đã lưu ${CURRICULUM_STAGE_META[draftStage].shortLabel} · ${dialectLabel}.`,
          );
          onReloadProfiles();
        }
      }
    } finally {
      setProfileSaveBusy(false);
    }
  }

  async function handleChangeDialectModeImmediate(nextDialect: DialectModeType) {
    setDraftDialectMode(nextDialect);
    if (!activeChild) return;
    const reqGen = ++dialectSaveGenRef.current;
    const dialectLabel =
      GUARDIAN_DIALECT_MODE_OPTIONS.find(opt => opt.value === nextDialect)?.label ??
      'Chuẩn chính tả trường học';
    setProfileSaveBusy(true);
    setProfileSaveNotice('');
    try {
      if (onUpdateChildProfile) {
        const ok = await onUpdateChildProfile(activeChild.id, { dialectMode: nextDialect });
        if (dialectSaveGenRef.current === reqGen && ok !== false) {
          setProfileSaveNotice(`Đã lưu phương ngữ: ${dialectLabel}.`);
        }
      } else if (apiUrl && token) {
        const res = await fetch(`${apiUrl}/children/${activeChild.id}/profile`, {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ dialectMode: nextDialect }),
        });
        if (dialectSaveGenRef.current === reqGen && res.ok) {
          setProfileSaveNotice(`Đã lưu phương ngữ: ${dialectLabel}.`);
          onReloadProfiles();
        }
      }
    } catch {
      // Keep optimistic draftDialectMode locally if offline
    } finally {
      if (dialectSaveGenRef.current === reqGen) {
        setProfileSaveBusy(false);
      }
    }
  }

  async function handleTogglePinPhonemePair(group: PhonemeContrastGroup10Type) {
    if (!activeChild) return;
    const normalizedCurrent = draftFocusPairs
      .map(p => p.trim().toLowerCase().replace(/^-/, '').replace(/\/-/g, '/'))
      .filter((p): p is PhonemeContrastGroup10Type =>
        (CANONICAL_PHONEME_GROUPS_10 as readonly string[]).includes(p),
      );
    const currentPairs: PhonemeContrastGroup10Type[] =
      normalizedCurrent.length > 0 ? normalizedCurrent : ['l/n'];
    const alreadyPinned = currentPairs.includes(group);
    let nextPairs: PhonemeContrastGroup10Type[];
    if (alreadyPinned) {
      if (currentPairs.length <= 1) {
        setMatrixPinNotice('Cần giữ tối thiểu 1 nhóm âm trọng tâm cho bộ thẻ hôm nay.');
        return;
      }
      nextPairs = currentPairs.filter(p => p !== group);
    } else if (currentPairs.length < 4) {
      nextPairs = [...currentPairs, group];
    } else {
      nextPairs = [...currentPairs.slice(currentPairs.length - 3), group];
    }

    setDraftFocusPairs(nextPairs);
    const reqGen = ++pinSaveGenRef.current;
    setProfileSaveBusy(true);
    setMatrixPinNotice('');
    try {
      if (onUpdateChildProfile) {
        const ok = await onUpdateChildProfile(activeChild.id, { focusPhonemePairs: nextPairs });
        if (pinSaveGenRef.current === reqGen && ok !== false) {
          setMatrixPinNotice(`Đang ghim hôm nay (${nextPairs.length}/4): ${nextPairs.join(', ')}.`);
        }
      } else if (apiUrl && token) {
        const res = await fetch(`${apiUrl}/children/${activeChild.id}/profile`, {
          method: 'PUT',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ focusPhonemePairs: nextPairs }),
        });
        if (pinSaveGenRef.current === reqGen && res.ok) {
          setMatrixPinNotice(`Đang ghim hôm nay (${nextPairs.length}/4): ${nextPairs.join(', ')}.`);
          onReloadProfiles();
        }
      }
    } catch {
      // Preserve optimistic draftFocusPairs locally if offline
    } finally {
      if (pinSaveGenRef.current === reqGen) {
        setProfileSaveBusy(false);
      }
    }
  }
  const reviewDetailRef = useRef<HTMLElement | null>(null);
  const prevReviewAttemptRef = useRef<string | null>(review?.attemptId ?? null);
  const confirmDeleteInputRef = useRef<HTMLInputElement | null>(null);
  const deleteTriggerRef = useRef<HTMLButtonElement | null>(null);

  const showAll = printAllMode;
  const showFullSections = showAll || isStandaloneOverview;
  const showGamesSection =
    (showFullSections && (overviewSubtab === 'all' || overviewSubtab === 'plan-games')) ||
    activeSection === 'games' ||
    activeSection === 'plan';
  const showPlanSection =
    (showFullSections && (overviewSubtab === 'all' || overviewSubtab === 'plan-games')) ||
    activeSection === 'plan';
  const showReportSection =
    (showFullSections && (overviewSubtab === 'all' || overviewSubtab === 'report')) ||
    activeSection === 'report';
  const showAssignedSection =
    (showFullSections && (overviewSubtab === 'all' || overviewSubtab === 'journal-profile')) ||
    activeSection === 'assigned';
  const showReviewSection =
    (showFullSections && (overviewSubtab === 'all' || overviewSubtab === 'journal-profile')) ||
    activeSection === 'review' ||
    activeSection === 'assigned';
  const canRenderReviewDetail =
    Boolean(review) && (activeSection === 'overview' || activeSection === 'review' || activeSection === 'assigned');

  useEffect(() => {
    setPrintAllMode(false);
    setHistoryPage(0);
    setExpandTargets(false);
    setOverviewSubtab('all');
    setExpandOverviewReport(false);
    setExpandOverviewHistory(false);
  }, [activeSection]);

  useEffect(() => {
    if (!canRenderReviewDetail && reviewAudioEl && !reviewAudioEl.paused) {
      reviewAudioEl.pause();
    }
  }, [canRenderReviewDetail, reviewAudioEl]);

  useEffect(() => {
    const nextId = review?.attemptId ?? null;
    if (nextId && nextId !== prevReviewAttemptRef.current && canRenderReviewDetail) {
      const behavior =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
          ? 'auto'
          : 'smooth';
      reviewDetailRef.current?.scrollIntoView({ behavior, block: 'nearest' });
    }
    prevReviewAttemptRef.current = nextId;
  }, [review?.attemptId, canRenderReviewDetail]);

  useEffect(() => {
    setConfirmDeleteOpen(false);
    setConfirmChildNickname('');
    setHistoryPage(0);
    setExpandTargets(false);
    setExpandOverviewReport(false);
    setExpandOverviewHistory(false);
  }, [childId]);

  useEffect(() => {
    if (confirmDeleteOpen) {
      confirmDeleteInputRef.current?.focus();
    }
  }, [confirmDeleteOpen]);

  useEffect(() => {
    return () => {
      aiWeeklyGenRef.current += 1;
    };
  }, []);

  useEffect(() => {
    aiWeeklyGenRef.current += 1;
    setAiWeeklySummary(null);
    setAiWeeklyBusy(false);
    setAiWeeklyError('');
  }, [
    childId,
    from,
    to,
    timeZone,
    report?.totals?.eligibleObservations,
    report?.totals?.matchedObservations,
    report?.metrics?.completedPracticedSessions?.numerator,
    report?.metrics?.sessionCompletion?.numerator,
    report?.adherence?.numerator,
  ]);

  const effectiveCompletedSessions = computeEffectiveCompletedSessions(report);

  async function handleRequestAiWeeklySummary() {
    if (!onRequestAiWeeklySummary || !report || aiWeeklyBusy) return;
    const reqGen = ++aiWeeklyGenRef.current;
    setAiWeeklyBusy(true);
    setAiWeeklyError('');
    try {
      const res = await onRequestAiWeeklySummary({
        scheduledSessions: report.adherence.denominator ?? null,
        completedSessions: effectiveCompletedSessions,
        eligibleObservations: report.totals.eligibleObservations,
        matchedObservations: report.totals.matchedObservations,
        windowDays: report.daily.length || 14,
        timezone: report.window.timeZone,
        ruleVersion: report.ruleVersion,
      });
      if (aiWeeklyGenRef.current !== reqGen) return;
      setAiWeeklySummary({
        summary: res.summary,
        metaLabel: res.validatorResult.startsWith('PASS')
          ? 'Bản gợi ý · đã qua bước kiểm tra nội dung'
          : 'Bản gợi ý · chưa qua bước kiểm tra nội dung',
        usedFallback: res.usedFallback,
      });
    } catch {
      if (aiWeeklyGenRef.current !== reqGen) return;
      setAiWeeklyError('Hệ thống tóm tắt đang bận. Bản tổng hợp bên trên vẫn dùng được.');
    } finally {
      if (aiWeeklyGenRef.current === reqGen) {
        setAiWeeklyBusy(false);
      }
    }
  }

  useEffect(() => {
    setReviewAudioPlaying(false);
  }, [audioBlobUrl, review?.attemptId]);

  useEffect(() => {
    if (reviewAudioEl) {
      reviewAudioEl.playbackRate = reviewPlaybackRate;
    }
  }, [reviewAudioEl, reviewPlaybackRate, audioBlobUrl]);

  const completedHistoryIds = useMemo(
    () => (report?.history ?? []).filter(item => item.jobStatus === 'COMPLETED').map(item => item.attemptId),
    [report],
  );

  const currentReviewIdx = review ? completedHistoryIds.indexOf(review.attemptId) : -1;
  const prevReviewAttemptId = currentReviewIdx > 0 ? completedHistoryIds[currentReviewIdx - 1] : null;
  const nextReviewAttemptId =
    currentReviewIdx >= 0 && currentReviewIdx < completedHistoryIds.length - 1
      ? completedHistoryIds[currentReviewIdx + 1]
      : null;

  const reviewCompanionHint = useMemo(() => {
    if (!review) return null;
    try {
      return buildVietnamesePhonologicalCompanionHint({
        targetText: review.snapshot.targetText,
        acceptedAnswers: review.snapshot.acceptedAnswers,
        observedTranscript: review.automaticEvaluation?.transcript ?? null,
        audience: 'ADULT_COMPANION_ONLY',
      });
    } catch {
      return null;
    }
  }, [review]);

  const toggleReviewAudioPlay = useCallback(() => {
    if (!reviewAudioEl || !audioBlobUrl) return;
    reviewAudioEl.playbackRate = reviewPlaybackRate;
    if (reviewAudioEl.paused) {
      void reviewAudioEl.play().catch(() => undefined);
    } else {
      reviewAudioEl.pause();
    }
  }, [reviewAudioEl, audioBlobUrl, reviewPlaybackRate]);

  useEffect(() => {
    if (!review || !canRenderReviewDetail) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        document.querySelector('[aria-modal="true"]')
      ) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.isContentEditable ||
          Boolean(
            target.closest(
              'input, textarea, select, button, a, summary, audio, [contenteditable="true"], [role="button"], [role="link"]',
            ),
          ))
      ) {
        return;
      }
      if (event.key === 'j' || event.key === 'J') {
        if (nextReviewAttemptId && !busy) {
          event.preventDefault();
          onOpenReview(nextReviewAttemptId);
        }
      } else if (event.key === 'k' || event.key === 'K') {
        if (prevReviewAttemptId && !busy) {
          event.preventDefault();
          onOpenReview(prevReviewAttemptId);
        }
      } else if (event.key === ' ' && audioBlobUrl && reviewAudioEl) {
        event.preventDefault();
        toggleReviewAudioPlay();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    review,
    canRenderReviewDetail,
    nextReviewAttemptId,
    prevReviewAttemptId,
    busy,
    onOpenReview,
    audioBlobUrl,
    reviewAudioEl,
    toggleReviewAudioPlay,
  ]);

  const topicGrouping = useMemo(() => {
    const targets = report?.targets ?? [];
    const enriched = targets.map(target => {
      const topicMeta = getExerciseTopicMeta({ title: target.title, targetText: target.title });
      const isSteady = target.practiceCriteria === 'PRACTICE_CRITERIA_MET';
      const needsMorePractice =
        target.practiceCriteria !== 'PRACTICE_CRITERIA_MET' && target.eligibleObservations > 0;
      return { target, topicMeta, isSteady, needsMorePractice };
    });

    const steadyTargets = enriched.filter(item => item.isSteady);
    const accompanyTargets = enriched.filter(item => item.needsMorePractice);

    const topicMap = new Map<
      string,
      { key: string; label: string; icon: string; matched: number; eligible: number; exercisesCount: number }
    >();
    for (const item of enriched) {
      const current = topicMap.get(item.topicMeta.key) ?? {
        key: item.topicMeta.key,
        label: item.topicMeta.label,
        icon: item.topicMeta.icon,
        matched: 0,
        eligible: 0,
        exercisesCount: 0,
      };
      current.matched += item.target.targetMatch.numerator;
      current.eligible += item.target.targetMatch.denominator;
      current.exercisesCount += 1;
      topicMap.set(item.topicMeta.key, current);
    }

    return {
      steadyTargets,
      accompanyTargets,
      topicBuckets: Array.from(topicMap.values()),
    };
  }, [report]);

  const HISTORY_PAGE_SIZE = isStandaloneOverview ? 5 : 3;
  const TARGETS_PREVIEW_LIMIT = isStandaloneOverview ? 5 : 3;
  const totalHistoryItems = report?.history.length ?? 0;
  const totalHistoryPages = Math.max(1, Math.ceil(totalHistoryItems / HISTORY_PAGE_SIZE));
  const safeHistoryPage = Math.min(historyPage, totalHistoryPages - 1);
  const pagedHistoryItems = useMemo(() => {
    if (!report) return [];
    if (showFullSections && expandOverviewHistory) return report.history;
    const start = safeHistoryPage * HISTORY_PAGE_SIZE;
    return report.history.slice(start, start + HISTORY_PAGE_SIZE);
  }, [report, showFullSections, expandOverviewHistory, safeHistoryPage]);

  const pagedGroupedByDate = useMemo(() => {
    const groups: Array<{ dateLabel: string; items: NonNullable<Report>['history'] }> = [];
    if (!report) return groups;
    const map = new Map<string, NonNullable<Report>['history']>();
    for (const item of pagedHistoryItems) {
      const dateKey = new Date(item.createdAt).toLocaleDateString('vi-VN', {
        timeZone: report.window.timeZone,
        weekday: 'short',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      });
      const existing = map.get(dateKey) ?? [];
      existing.push(item);
      map.set(dateKey, existing);
    }
    for (const [dateLabel, items] of map.entries()) {
      groups.push({ dateLabel, items });
    }
    return groups;
  }, [report, pagedHistoryItems]);

  const sessionCompletionMetric = report
    ? (report.metrics.sessionCompletion ?? report.metrics.completedPracticedSessions)
    : null;
  const hasPlanSchedule = report?.adherence.reason === 'SCHEDULED_PLAN_SESSIONS';
  const effectiveOpenedSessions = report
    ? Math.max(
        effectiveCompletedSessions,
        sessionCompletionMetric?.denominator ?? 0,
        report.totals.sessions,
      )
    : 0;

  const effectiveGameSummary = gameSummary !== undefined ? gameSummary : overviewGameSummary;
  const lnSummary = effectiveGameSummary?.lnSummary ?? null;
  const lnTargetNCorrect = lnSummary?.targetNCorrect ?? 0;
  const lnTargetNTotal = lnSummary?.targetNTotal ?? 0;
  const lnTargetLCorrect = lnSummary?.targetLCorrect ?? 0;
  const lnTargetLTotal = lnSummary?.targetLTotal ?? 0;
  const lnUnsureCount = lnSummary?.unsureCount ?? 0;
  const lnWeekTrend = buildWeeklyLnTrend(lnSummary);
  const weeklyLnCoachingTip = selectWeeklyLnCoachingTip(lnSummary);
  const isSpecialistViewer =
    person.role === 'SPECIALIST' || person.role === 'SUPERVISOR';
  const reportPracticeSeconds = report
    ? Math.max(Math.round(report.totals.validRecordingSeconds), effectiveCompletedSessions * 60)
    : 0;
  const totalWeeklySeconds = reportPracticeSeconds + (effectiveGameSummary?.totalDurationSec ?? 0);
  const recentSevenDayMinutes = report
    ? buildSevenDayPracticeBars({
        report,
        todayMinutes: report.dailyStreakSummary?.todayMinutes,
      }).reduce((sum, bar) => sum + bar.minutes, 0)
    : 0;
  const weeklyPracticeMinutes = Math.max(
    recentSevenDayMinutes,
    totalWeeklySeconds > 0 ? Math.max(1, Math.round(totalWeeklySeconds / 60)) : 0,
  );

  const canPinFocusPairs =
    Boolean(activeChild) &&
    !isSupervisor &&
    (person.role === 'PARENT' || person.role === 'CO_GUARDIAN');
  const [matrixExpanded, setMatrixExpanded] = useState<boolean>(false);

  const normalizedPinnedSet = useMemo(
    () =>
      new Set(
        draftFocusPairs.map(p => p.trim().toLowerCase().replace(/^-/, '').replace(/\/-/g, '/')),
      ),
    [draftFocusPairs],
  );

  const activePinnedPairs = useMemo(() => {
    const seen = new Set<string>();
    const list: Array<{ key: string; label: string }> = [];
    for (const raw of draftFocusPairs) {
      const key = raw.trim().toLowerCase().replace(/^-/, '').replace(/\/-/g, '/');
      if (!key || seen.has(key)) continue;
      seen.add(key);
      list.push({ key, label: formatPinnedPhonemePairLabel(raw) });
    }
    return list;
  }, [draftFocusPairs]);

  const handleUnifiedRefresh = () => {
    onReloadProfiles();
    if (childId && onRefreshReport !== onReloadProfiles) {
      onRefreshReport();
    }
  };

  const phonemeMastery10 = useMemo<PhonemeGroupMasteryItemType[]>(() => {
    if (report?.phonemeGroupMastery && report.phonemeGroupMastery.length === 10) {
      return report.phonemeGroupMastery;
    }
    const existingByGroup = new Map(
      (report?.phonemeGroupMastery ?? []).map(item => [item.group, item]),
    );
    return PHONEME_GROUP_MASTERY_META.map(meta => {
      const hit = existingByGroup.get(meta.group);
      if (hit) return hit;
      let evaluatedTurns = 0;
      let matchedTurns = 0;
      for (const target of report?.targets ?? []) {
        const isCoda =
          meta.group === 'n/ng' || meta.group === 't/c' || meta.group === 'm/p';
        const matchesGroup = isCoda
          ? deriveCodaMinimalFoil(target.title)?.codaPair === meta.group
          : matchesPhonologicalPairGroup(target.title, meta.group as PhonologicalPairGroup);
        if (matchesGroup) {
          evaluatedTurns += target.targetMatch.denominator;
          matchedTurns += target.targetMatch.numerator;
        }
      }
      if (meta.group === 'l/n' && lnSummary && evaluatedTurns === 0) {
        const lnTotal = lnSummary.targetNTotal + lnSummary.targetLTotal;
        const lnMatched = lnSummary.targetNCorrect + lnSummary.targetLCorrect;
        evaluatedTurns += lnTotal;
        matchedTurns += lnMatched;
      }
      const gentleRetryTurns = Math.max(0, evaluatedTurns - matchedTurns);
      return {
        group: meta.group,
        labelVi: meta.labelVi,
        evaluatedTurns,
        matchedTurns,
        gentleRetryTurns,
        masteryTier: computePhonemeMasteryTier(evaluatedTurns, matchedTurns),
        homeTipVi: meta.homeTipVi,
      };
    });
  }, [lnSummary, report?.phonemeGroupMastery, report?.targets]);

  const handleJumpToReview = () => {
    if (handleSectionChange) {
      handleSectionChange('review');
      return;
    }
    setPrintAllMode(true);
    setOverviewSubtab('journal-profile');
    if (typeof document !== 'undefined') {
      document
        .getElementById('guardian-review-section')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const reviewDetailPanel =
    canRenderReviewDetail && review ? (
      <section
        ref={reviewDetailRef}
        className="panel review-editor"
        aria-label="Chi tiết đánh giá lượt nói"
        data-testid="guardian.review-detail"
      >
        <div className="report-card-head">
          <div>
            <p className="eyebrow">NGHE LẠI BẢN THU</p>
            <h2>{review.snapshot.title}</h2>
          </div>
          {(prevReviewAttemptId || nextReviewAttemptId) && (
            <div className="actions" data-testid="guardian.review-nav">
              <button
                type="button"
                className="secondary"
                disabled={busy || !prevReviewAttemptId}
                onClick={() => prevReviewAttemptId && onOpenReview(prevReviewAttemptId)}
              >
                ← Lượt trước (K)
              </button>
              <button
                type="button"
                className="secondary"
                disabled={busy || !nextReviewAttemptId}
                onClick={() => nextReviewAttemptId && onOpenReview(nextReviewAttemptId)}
              >
                Lượt tiếp (J) →
              </button>
            </div>
          )}
        </div>
        <p>
          Mục tiêu: <strong>{review.snapshot.targetText}</strong>
        </p>
        <p>Máy nghe được: {review.automaticEvaluation?.transcript ?? 'Không có'}</p>
        <p>
          Máy nhận xét: {review.automaticEvaluation ? parentDecisionLabel(review.automaticEvaluation.feedbackCode) : 'Không có'} · Kết quả hiện tại:{' '}
          {review.effectiveDecision ? parentDecisionLabel(review.effectiveDecision) : 'Không có'}
        </p>

        {reviewCompanionHint && (
          <div className="companion-hint-card" data-testid="guardian.review.companion-hint">
            <div className="companion-hint-head">
              <strong>Gợi ý âm vị đồng hành</strong>
              {(reviewCompanionHint.consonantFocuses[0] || reviewCompanionHint.toneFocuses[0]) && (
                <span>
                  {reviewCompanionHint.consonantFocuses[0] && (
                    <span className="badge badge-info">
                      Âm đầu {reviewCompanionHint.consonantFocuses[0].pair}
                    </span>
                  )}
                  {reviewCompanionHint.toneFocuses[0] && (
                    <span className="badge badge-info">
                      {' '}Thanh {reviewCompanionHint.toneFocuses[0].tone}
                    </span>
                  )}
                </span>
              )}
            </div>
            <ul className="companion-hint-list">
              {selectCompanionDisplayTips(reviewCompanionHint, 4).map((tip, idx) => (
                <li key={idx}>{tip}</li>
              ))}
            </ul>
            <p className="companion-hint-note">
              {reviewCompanionHint.regionalDialectNotes[0]?.tip ?? reviewCompanionHint.disclaimer}
            </p>
          </div>
        )}

        <div className="review-audio-studio" data-testid="guardian.review-audio-studio">
          <div className="actions">
            <button
              type="button"
              className="secondary"
              disabled={busy || audioLoading}
              onClick={() => onPlayAttemptAudio(review.attemptId)}
            >
              {audioLoading ? 'Đang tải bản thu…' : 'Nghe lại bản thu'}
            </button>
            {audioBlobUrl && (
              <div className="review-speed-pills" role="group" aria-label="Tốc độ phát lại bản ghi">
                {([0.75, 1, 1.25] as const).map(rate => (
                  <button
                    key={rate}
                    type="button"
                    aria-pressed={reviewPlaybackRate === rate}
                    className={reviewPlaybackRate === rate ? 'review-speed-pill review-speed-pill-active' : 'review-speed-pill'}
                    onClick={() => setReviewPlaybackRate(rate)}
                    data-testid={`guardian.review.speed.${rate}`}
                  >
                    {rate === 0.75 ? '0,75× Chậm rõ' : rate === 1 ? '1,0× Tự nhiên' : '1,25× Nhanh'}
                  </button>
                ))}
              </div>
            )}
          </div>
          {audioBlobUrl && (
            <>
              <audio
                ref={setReviewAudioEl}
                controls
                src={audioBlobUrl}
                aria-label="Bản ghi âm lượt luyện"
                onPlay={() => setReviewAudioPlaying(true)}
                onPause={() => setReviewAudioPlaying(false)}
                onEnded={() => setReviewAudioPlaying(false)}
              />
              <LiveAudioSpectrum
                variant="studio"
                audioElement={reviewAudioEl}
                active={reviewAudioPlaying}
                barCount={24}
                label="Sóng âm thanh của bản thu"
              />
            </>
          )}
          <div className="review-shortcut-bar">
            <span className="review-shortcut-hint">
              {person.role === 'SPECIALIST' || person.role === 'SUPERVISOR' ? (
                <>
                  Phím tắt: <kbd>J</kbd> / <kbd>K</kbd> chuyển lượt · <kbd>Space</kbd> phát/tạm dừng · <kbd>Ctrl+Enter</kbd> lưu ghi nhận
                </>
              ) : (
                <>
                  Phím tắt khi nghe: <kbd>J</kbd> / <kbd>K</kbd> chuyển lượt · <kbd>Space</kbd> phát hoặc tạm dừng
                </>
              )}
            </span>
          </div>
        </div>

        {(review.audioAccesses?.length ?? 0) > 0 && (
          <p className="muted">
            Bản thu này đã được nghe {review.audioAccesses!.length} lần (gần nhất:{' '}
            {new Date(review.audioAccesses!.at(0)!.createdAt).toLocaleString('vi-VN')}).
          </p>
        )}
        <p className="muted">
          Bản thu chỉ phát được khi gia đình đang bật đồng ý ghi âm. Mỗi lần nghe đều được ghi lại, và không có đường dẫn công khai nào được tạo ra.
        </p>

        <div className="review-revisions-list">
          {review.reviews.map(item => (
            <article className="adult-history-row" key={item.id}>
              <div>
                <strong>
                  Lần ghi nhận {item.revision}: {parentDecisionLabel(item.decision)}
                </strong>
                <p>{item.reason}</p>
                <small>
                  {new Date(item.createdAt).toLocaleString('vi-VN')} · người lớn / chuyên viên đồng hành
                </small>
              </div>
            </article>
          ))}
        </div>

        {(person.role === 'SPECIALIST' || person.role === 'SUPERVISOR') && (
          <form
            className="specialist-review-form"
            data-testid="specialist.review-form"
            onSubmit={event => {
              event.preventDefault();
              onSaveReview();
            }}
          >
            <label>
              Quyết định mới
              <select value={decision} onChange={event => onChangeDecision(event.target.value)}>
                {['NEEDS_REVIEW', 'TARGET_MATCHED', 'NOT_MATCHED'].map(value => (
                  <option key={value} value={value}>
                    {decisionLabels[value]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span className="field-label-head">
                <span>Lý do (không nhập tên trẻ hoặc thông tin nhạy cảm)</span>
                <small className={reason.trim().length > 0 && reason.trim().length < 10 ? 'field-hint invalid' : 'field-hint'}>
                  {reason.trim().length}/500 ký tự (tối thiểu 10 · Ctrl+Enter để lưu)
                </small>
              </span>
              <textarea
                required
                minLength={10}
                maxLength={500}
                value={reason}
                onChange={event => onChangeReason(event.target.value)}
                onKeyDown={event => {
                  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && reason.trim().length >= 10 && !reviewBusy) {
                    event.preventDefault();
                    onSaveReview();
                  }
                }}
                placeholder="Ghi chú về âm thanh hoặc bối cảnh của lần ghi nhận này (tối thiểu 10 ký tự)…"
              />
            </label>
            <button type="submit" disabled={reviewBusy || reason.trim().length < 10}>
              {reviewBusy ? 'Đang lưu ghi nhận…' : `Lưu lần ghi nhận ${review.effectiveRevision + 1}`}
            </button>
            <p className="muted mt-10">
              Ghi nhận mới không xóa kết quả tự động hay các lần ghi nhận trước. Nếu người khác vừa cập nhật, hãy tải lại trước khi lưu.
            </p>
          </form>
        )}
      </section>
    ) : null;

  return (
    <div className="guardian-dashboard-stack" data-testid="guardian.dashboard">
      {/* Compact 1-Line Filter & Child Selector Bar */}
      <section className="panel adult-filters" id="guardian-assigned-section" data-testid="guardian.filters">
        <div className="adult-filters-header">
          <div className="actions no-margin">
            <h2>
              {activeChild
                ? `Hồ sơ của ${activeChild.nickname.replace(/\s*\(Mẫu Demo\)\s*/giu, '').trim()}`
                : 'Chọn hồ sơ của bé để xem báo cáo'}
            </h2>
            {isSupervisor && (
              <span className="badge badge-info" data-testid="guardian.supervisor-role-pill">
                Giám sát chuyên môn · Chỉ xem
              </span>
            )}
            {activeChild && (
              <span className={activeChild.consentActive ? 'consent-pill active' : 'consent-pill inactive'}>
                {activeChild.consentActive ? 'Đang bật đồng ý ghi âm' : 'Chưa bật đồng ý ghi âm'}
              </span>
            )}
            {activeChild && activeSection === 'overview' && activePinnedPairs.length > 0 && (
              <div
                className="guardian-pinned-pairs"
                aria-label="Cặp âm trọng tâm đang ghim"
                data-testid="guardian.overview.pinned-pairs"
              >
                <span className="guardian-pinned-label">
                  <PopIcon name="target" size={12} />
                  <span>Đang ghim:</span>
                </span>
                {activePinnedPairs.map(pair => (
                  <span
                    key={pair.key}
                    className="guardian-pinned-chip"
                    data-testid={`guardian.overview.pinned-chip.${pair.key}`}
                  >
                    {pair.label}
                  </span>
                ))}
              </div>
            )}
            {(person.role === 'PARENT' || person.role === 'CO_GUARDIAN') &&
              activeChild &&
              (activeSection === 'overview' || activeSection === 'assigned') && (
                <label className="guardian-dialect-inline-label">
                  <span className="sr-only">Giọng gia đình:</span>
                  <select
                    className="guardian-dialect-select"
                    aria-label="Giọng vùng miền gia đình"
                    value={draftDialectMode}
                    disabled={busy || profileSaveBusy}
                    onChange={event =>
                      void handleChangeDialectModeImmediate(event.target.value as DialectModeType)
                    }
                    data-testid="guardian.dialect-mode-select"
                  >
                    {GUARDIAN_DIALECT_MODE_OPTIONS.map(opt => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
          </div>
          <div className="actions no-margin">
            <select
              aria-label="Hồ sơ được phép xem"
              disabled={reportBusy}
              value={childId}
              onChange={event => onSelectChild(event.target.value)}
              data-testid="guardian.child-select"
            >
              <option value="">Chọn hồ sơ</option>
              {childrenList.map(child => (
                <option key={child.id} value={child.id}>
                  {child.nickname}
                  {child.consentActive ? '' : ' — chưa bật đồng ý ghi âm'}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="guardian-refresh-btn"
              disabled={reportBusy}
              onClick={handleUnifiedRefresh}
              data-testid="guardian.refresh-report-btn"
            >
              <PopIcon name="refresh" size={14} />
              <span>Tải báo cáo</span>
            </button>
            <Link
              href="/phu-huynh"
              className="secondary button-link"
              data-testid="guardian.open-phu-huynh-link"
            >
              <PopIcon name="chart" size={14} />
              <span>Bảng tiến độ 4 mức</span>
            </Link>
            <details
              className="adult-filters-drawer"
              onKeyDown={event => {
                if (event.key === 'Escape' && event.currentTarget.open) {
                  event.preventDefault();
                  event.stopPropagation();
                  event.currentTarget.open = false;
                  const summary = event.currentTarget.querySelector('summary');
                  if (summary instanceof HTMLElement) summary.focus();
                }
              }}
            >
              <summary>
                <PopIcon name="filter" size={14} />
                <span>Chọn khoảng ngày</span>
              </summary>
              <div className="adult-filters-grid mt-8">
                <label>
                  Từ ngày
                  <input disabled={reportBusy} type="date" value={from} onChange={event => onChangeFrom(event.target.value)} />
                </label>
                <label>
                  Đến trước ngày
                  <input disabled={reportBusy} type="date" value={to} onChange={event => onChangeTo(event.target.value)} />
                </label>
                <label>
                  Múi giờ
                  <select disabled={reportBusy} value={timeZone} onChange={event => onChangeTimeZone(event.target.value)}>
                    <option value="Asia/Ho_Chi_Minh">Việt Nam (GMT+7)</option>
                  </select>
                </label>
              </div>
              <p className="muted mt-8">
                Để trống cả hai ngày để xem 14 ngày gần nhất.
              </p>
            </details>
          </div>
        </div>
      </section>

      {busy && (
        <p role="status" className="panel status-banner">
          Đang đọc dữ liệu từ máy chủ…
        </p>
      )}

      {!busy && childrenList.length === 0 && (
        <section className="panel empty-workspace-state" data-testid="guardian.empty-children">
          <h3>Chưa có hồ sơ của bé trong không gian gia đình.</h3>
          <p className="muted">
            Gia đình có thể khởi tạo hồ sơ biệt danh và chọn Bậc ngôn ngữ khởi đầu cho bé ngay tại màn hình Trang chủ.
          </p>
          <div className="actions mt-12">
            <Link href="/" className="button-link">
              Về màn hình tạo hồ sơ &amp; luyện tập
            </Link>
            <Link href="/phu-huynh" className="secondary button-link">
              Tạo hồ sơ &amp; chọn chế độ học tại Trang Phụ huynh
            </Link>
          </div>
        </section>
      )}

      {activeSection !== 'overview' && handleSectionChange && (
        <div className="guardian-focus-banner" data-testid="guardian.focused-section-banner">
          <span>
            Đang xem phân khu chuyên biệt:{' '}
            <strong>
              {activeSection === 'report'
                ? 'Báo cáo tiến bộ & chủ đề'
                : activeSection === 'review'
                  ? 'Nhật ký & nghe lại bản ghi'
                  : activeSection === 'plan'
                    ? 'Kế hoạch & Trò chơi tuần này'
                    : activeSection === 'games'
                      ? 'Trò chơi bổ trợ'
                      : 'Hồ sơ & phân quyền đồng hành'}
            </strong>
          </span>
          <button
            type="button"
            className="secondary"
            onClick={() => handleSectionChange('overview')}
            data-testid="guardian.return-overview-btn"
          >
            Về trang tổng quan
          </button>
        </div>
      )}

      {activeChild && activeSection === 'overview' && (
        <section
          className="panel guardian-weekly-ln-card"
          aria-label={`Tuần này của ${activeChild.nickname}`}
          data-testid="guardian.weekly-ln-card"
        >
          <div className="guardian-ln-header">
            <div className="guardian-ln-title-group">
              <div className="guardian-ln-title-row">
                <h2 className="guardian-ln-title">{`Tuần này của ${activeChild.nickname.replace(/\s*\(Mẫu Demo\)\s*/giu, '').trim()}`}</h2>
                <span
                  className="guardian-ln-minutes-pill"
                  data-testid="guardian.weekly-ln-card.minutes"
                >
                  <PopIcon name="clock" size={14} />
                  <span>{`Thời gian tập tuần này: ${weeklyPracticeMinutes} phút`}</span>
                </span>
                <span
                  className={
                    lnWeekTrend.kind === 'up'
                      ? 'guardian-ln-trend guardian-ln-trend-up'
                      : 'guardian-ln-trend'
                  }
                  data-testid="guardian.weekly-ln-card.trend"
                >
                  <PopIcon name={lnWeekTrend.kind === 'up' ? 'sparkles' : 'check'} size={14} />
                  <span>{lnWeekTrend.label}</span>
                </span>
              </div>
            </div>
            <div className="actions no-margin">
              {handleSectionChange && (
                <button
                  type="button"
                  className="secondary guardian-ln-review-btn"
                  onClick={() => {
                    setMatrixExpanded(true);
                    handleSectionChange('report');
                  }}
                  data-testid="guardian.weekly-ln-card.analytics-btn"
                >
                  <PopIcon name="chart" size={16} />
                  <span>Xem ma trận 10 nhóm âm →</span>
                </button>
              )}
              <button
                type="button"
                className="secondary guardian-ln-review-btn"
                onClick={handleJumpToReview}
                data-testid="guardian.weekly-ln-card.review-btn"
              >
                <PopIcon name="headphones" size={16} />
                <span>Nhật ký &amp; Nghe lại</span>
              </button>
              <button
                type="button"
                className="secondary guardian-ln-review-btn guardian-print-slp-btn"
                onClick={() => {
                  if (typeof window !== 'undefined' && typeof window.print === 'function') {
                    window.print();
                  }
                }}
                data-testid="guardian.print-progress-btn"
              >
                <PopIcon name="clipboard" size={16} />
                <span>In / Lưu PDF Tóm tắt tuần</span>
              </button>
            </div>
          </div>

          <div className="guardian-ln-metrics-grid">
            <div className="guardian-ln-metric-box" data-testid="guardian.weekly-ln-card.n">
              <strong className="guardian-ln-metric-label">
                {lnTargetNTotal > 0
                  ? `Âm N nghe rõ: ${lnTargetNCorrect} / ${lnTargetNTotal} lượt`
                  : 'Âm N nghe rõ: Chưa có lượt L/N tuần này'}
              </strong>
              <small className="muted">
                {lnTargetNTotal > 0
                  ? 'Đầu lưỡi chạm lợi trên, rung nhẹ cánh mũi'
                  : 'Mở Bậc 1 hoặc góc trò chơi để bắt đầu'}
              </small>
            </div>

            <div className="guardian-ln-metric-box" data-testid="guardian.weekly-ln-card.l">
              <strong className="guardian-ln-metric-label">
                {lnTargetLTotal > 0
                  ? `Âm L nghe rõ: ${lnTargetLCorrect} / ${lnTargetLTotal} lượt`
                  : 'Âm L nghe rõ: Chưa có lượt L/N tuần này'}
              </strong>
              <small className="muted">
                {lnTargetLTotal > 0
                  ? 'Đầu lưỡi bật nhẹ khỏi lợi trên ra miệng'
                  : 'Mở Bậc 1 hoặc góc trò chơi để bắt đầu'}
              </small>
            </div>

            <div
              className="guardian-ln-metric-box guardian-ln-metric-unsure"
              data-testid="guardian.weekly-ln-card.unsure"
            >
              <strong className="guardian-ln-metric-label">
                {isSpecialistViewer
                  ? `Cần chuyên viên nghe thêm: ${lnUnsureCount} lượt`
                  : `Cần bố mẹ nghe thêm: ${lnUnsureCount} lượt`}
              </strong>
              <small className="muted">Từ trò chơi L/N · Lượt chưa chắc không tính vào kết quả của bé</small>
            </div>
          </div>

          <div className="guardian-ln-footer">
            <p className="guardian-ln-tip" data-testid="guardian.weekly-ln-card.tip">
              <PopIcon name="bird" size={15} />
              <span>{weeklyLnCoachingTip}</span>
            </p>
            <p className="guardian-ln-ethics" data-testid="guardian.weekly-ln-card.ethics">
              {isSpecialistViewer
                ? 'Số liệu quan sát buổi tập tại nhà hỗ trợ chuyên viên theo dõi nhịp tiến bộ và điều chỉnh kế hoạch luyện nói.'
                : GUARDIAN_WEEKLY_LN_ETHICS_FOOTER}
            </p>
          </div>
        </section>
      )}

      {activeSection === 'overview' && !showAll && (
        <section
          className="panel guardian-overview-summary"
          aria-label="Báo cáo tiến bộ"
          data-testid="guardian.overview.summary"
        >
          <div className="report-card-head">
            <div>
              <p className="eyebrow">
                {report ? describeParentWindow(report.window) : 'TỔNG QUAN ĐỒNG HÀNH'}
              </p>
              <h2>Quan sát, không phải điểm số</h2>
            </div>
            <div className="actions no-margin">
              <button
                type="button"
                className="secondary"
                onClick={() => setPrintAllMode(true)}
                data-testid="guardian.overview.toggle-all"
              >
                Xem tất cả trên một trang
              </button>
            </div>
          </div>

          {/* 1. Hàng 4 thẻ số đếm (tuyệt đối 0 ký tự %, phi lâm sàng, ngôn ngữ phụ huynh) */}
          <div
            className="adult-metrics"
            data-testid={!showFullSections ? 'guardian.count-cards' : undefined}
          >
            <div className="metric-count-card adult-metric-card tone-teal">
              <strong>{effectiveCompletedSessions}</strong>
              <span>Buổi luyện bé đã hoàn thành</span>
              <small>
                {report
                  ? `trong ${effectiveOpenedSessions} buổi đã mở`
                  : 'Chưa có buổi luyện'}
              </small>
            </div>
            <div className="metric-count-card adult-metric-card tone-amber">
              <strong>{report ? displayRatio(report.metrics.targetMatch) : '0 / 0'}</strong>
              <span>Lượt nói khớp từ mục tiêu</span>
              <small>tính trên các bản thu nghe rõ</small>
            </div>
            <div className="metric-count-card adult-metric-card tone-purple">
              <strong>{report ? report.totals.unresolvedReviews : 0}</strong>
              <span>
                {isSpecialistViewer ? 'Bản thu cần chuyên viên nghe lại' : 'Bản thu cần bố mẹ nghe lại'}
              </span>
              <small>từ phòng luyện · chưa tính vào số bên cạnh</small>
            </div>
            <div className="metric-count-card adult-metric-card tone-neutral">
              <strong>
                {report
                  ? hasPlanSchedule
                    ? `${effectiveCompletedSessions} / ${report.adherence.denominator ?? 0}`
                    : report.totals.sessions
                  : 0}
              </strong>
              <span>
                {hasPlanSchedule
                  ? report && report.window.days === 14
                    ? `Mục tiêu 2 tuần (${report.adherence.denominator ?? 0} buổi)`
                    : report
                      ? `Mục tiêu ${report.window.days} ngày (${report.adherence.denominator ?? 0} buổi)`
                      : 'Mục tiêu buổi luyện theo lịch'
                  : 'Buổi đã mở trong khoảng này'}
              </span>
              <small>
                {hasPlanSchedule
                  ? 'Gồm buổi theo lịch và buổi bé tự mở thêm'
                  : 'Chưa đặt lịch cố định hằng tuần'}
              </small>
            </div>
          </div>

          {/* 1b. Ngăn mở rộng nhanh Chặng luyện nói, Trò chơi bổ trợ & Lượt luyện gần nhất */}
          <details className="guardian-v31-strips-drawer" open={isStandaloneOverview}>
            <summary>
              <PopIcon name="sparkles" size={14} />
              <span>
                Chặng luyện nói ({CURRICULUM_STAGE_META[draftStage].shortLabel} · {activeDialectLabel}), trò chơi bổ trợ &amp; lượt gần nhất
              </span>
            </summary>
            <div className="guardian-v31-strips-body">
              {activeChild && (
                <div
                  className="guardian-stage-strip"
                  data-testid="guardian.stage-progression-strip"
                >
                  <div className="guardian-stage-pills" role="list" aria-label="Tiến trình 5 Bậc của bé">
                    {CURRICULUM_STAGES.map(stKey => {
                      const meta = CURRICULUM_STAGE_META[stKey];
                      const isCurrent = draftStage === stKey;
                      return (
                        <span
                          key={stKey}
                          role="listitem"
                          className={
                            isCurrent ? 'guardian-stage-pill active' : 'guardian-stage-pill'
                          }
                        >
                          <strong>Bậc {meta.levelNumber}</strong>
                          <small>{meta.shortLabel.replace(/^Bậc \d+\s*·\s*/, '')}</small>
                        </span>
                      );
                    })}
                  </div>

                  {(person.role === 'PARENT' || person.role === 'CO_GUARDIAN') && (
                    <form
                      className="guardian-stage-quick-form"
                      onSubmit={e => void handleQuickSaveChildStage(e)}
                    >
                      <select
                        aria-label="Chọn nhanh Bậc học hiện tại của bé"
                        value={draftStage}
                        disabled={busy || profileSaveBusy}
                        onChange={e => setDraftStage(e.target.value as CurriculumStageType)}
                        data-testid="guardian.quick-stage-select"
                      >
                        {CURRICULUM_STAGES.map(stKey => (
                          <option key={stKey} value={stKey}>
                            {CURRICULUM_STAGE_META[stKey].shortLabel}
                          </option>
                        ))}
                      </select>

                      <select
                        aria-label="Chọn chế độ học của bé"
                        value={draftLearnerProfile}
                        disabled={busy || profileSaveBusy}
                        onChange={e => setDraftLearnerProfile(e.target.value as LearnerProfileType)}
                        data-testid="guardian.learner-profile-select"
                      >
                        <option value="NORTH_STANDARD">
                          Chế độ: Chuẩn phát âm – chính tả học đường miền Bắc (L/N, S/X, TR/CH)
                        </option>
                        <option value="ETHNIC_MINORITY">
                          Chế độ: Tăng cường Tiếng Việt vùng đa ngữ (Thanh điệu &amp; Âm cuối)
                        </option>
                      </select>

                      <select
                        aria-label="Mục tiêu luyện nói mỗi ngày"
                        value={draftDailyGoalMinutes}
                        disabled={busy || profileSaveBusy}
                        onChange={e => setDraftDailyGoalMinutes(Number(e.target.value))}
                        data-testid="guardian.daily-goal-select"
                      >
                        <option value={5}>Mục tiêu: 5 phút mỗi ngày</option>
                        <option value={10}>Mục tiêu: 10 phút mỗi ngày</option>
                        <option value={15}>Mục tiêu: 15 phút mỗi ngày</option>
                      </select>

                      <details className="guardian-stage-pairs-drawer">
                        <summary>
                          <PopIcon name="sliders" size={14} />
                          <span>Cặp âm ({draftFocusPairs.join(', ')})</span>
                        </summary>
                        <div className="cms-chip-group mt-8">
                          {GUARDIAN_PAIR_OPTIONS.map(pair => {
                            const picked = draftFocusPairs.includes(pair);
                            return (
                              <button
                                key={pair}
                                type="button"
                                className={picked ? 'chip-btn active' : 'chip-btn'}
                                aria-pressed={picked}
                                onClick={() =>
                                  setDraftFocusPairs(prev =>
                                    prev.includes(pair)
                                      ? prev.length > 1
                                        ? prev.filter(p => p !== pair)
                                        : prev
                                      : [...prev, pair],
                                  )
                                }
                              >
                                {pair}
                              </button>
                            );
                          })}
                        </div>
                      </details>

                      <button
                        type="submit"
                        className="secondary"
                        disabled={busy || profileSaveBusy}
                        data-testid="guardian.save-stage-profile-btn"
                      >
                        <PopIcon name="check" size={14} />
                        <span>{profileSaveBusy ? 'Đang lưu…' : 'Lưu Bậc & Cặp âm'}</span>
                      </button>
                      {profileSaveNotice && <small className="muted">{profileSaveNotice}</small>}
                    </form>
                  )}
                </div>
              )}

              <div className="guardian-games-strip" data-testid="guardian.overview.games-strip">
                <div className="guardian-games-pills">
                  <span className="guardian-game-pill">
                    <PopIcon name="rocket" size={14} />
                    <strong>Phi Đội Nón Lá:</strong>
                    <span>
                      {effectiveGameSummary ? effectiveGameSummary.byGame.G1.sessions : 0} buổi ·{' '}
                      {effectiveGameSummary ? effectiveGameSummary.byGame.G1.starsEarned : 0} sao
                    </span>
                  </span>
                  <span className="guardian-game-pill">
                    <PopIcon name="music" size={14} />
                    <strong>Vườn Pha Lê:</strong>
                    <span>
                      {effectiveGameSummary ? effectiveGameSummary.byGame.G2.sessions : 0} buổi ·{' '}
                      {effectiveGameSummary ? effectiveGameSummary.byGame.G2.starsEarned : 0} sao
                    </span>
                  </span>
                  <span className="guardian-game-pill">
                    <PopIcon name="book" size={14} />
                    <strong>Truyện Kể:</strong>
                    <span>
                      {effectiveGameSummary?.byGame.G3?.sessions ?? 0} buổi ·{' '}
                      {effectiveGameSummary?.byGame.G3?.starsEarned ?? 0} sao
                    </span>
                  </span>
                </div>
                {handleSectionChange ? (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => handleSectionChange('games')}
                  >
                    <PopIcon name="gamepad" size={14} />
                    <span>Xem hoạt động trò chơi →</span>
                  </button>
                ) : (
                  <Link href="/#games-section" className="secondary button-link">
                    <PopIcon name="gamepad" size={14} />
                    <span>Mở góc trò chơi</span>
                  </Link>
                )}
              </div>

              {/* 2. Xem trước hoạt động gần nhất */}
              <div className="guardian-recent-preview" data-testid="guardian.recent-preview">
                <div className="guardian-recent-preview-head">
                  <div>
                    <p className="eyebrow">HOẠT ĐỘNG GẦN NHẤT</p>
                    <h3>
                      Xem trước lượt luyện gần nhất ({report?.history.length ?? 0} lượt trong khoảng này)
                    </h3>
                  </div>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => handleSectionChange?.('assigned')}
                    data-testid="guardian.overview.open-assigned"
                  >
                    Xem toàn bộ nhật ký →
                  </button>
                </div>
                {!report || report.history.length === 0 ? (
                  <p className="muted">Chưa có lượt luyện trong khoảng 14 ngày gần nhất.</p>
                ) : (
                  <div className="guardian-recent-preview-list">
                    {report.history.slice(0, 1).map(item => (
                      <div className="adult-history-row" key={item.attemptId}>
                        <div>
                          <strong>{item.exerciseTitle}</strong>
                          <p>
                            {new Date(item.createdAt).toLocaleString('vi-VN', {
                              timeZone: report.window.timeZone,
                            })}{' '}
                            ·{' '}
                            {parentDecisionLabel(item.effectiveDecision)}
                          </p>
                        </div>
                        <button
                          type="button"
                          className="secondary"
                          disabled={busy || item.jobStatus !== 'COMPLETED'}
                          onClick={() => onOpenReview(item.attemptId)}
                        >
                          Nghe lại bản thu
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </details>
        </section>
      )}

      {showAll && childrenList.length > 0 && (
        <div
          className="workspace-subtabs"
          role="tablist"
          aria-label="Chọn góc nhìn nhanh trong tổng quan hồ sơ"
          onKeyDown={event => {
            const subtabKeys = ['all', 'report', 'plan-games', 'journal-profile'] as const;
            const currentIndex = subtabKeys.indexOf(overviewSubtab);
            let nextIndex = -1;
            if (event.key === 'ArrowRight') {
              nextIndex = (currentIndex + 1) % subtabKeys.length;
            } else if (event.key === 'ArrowLeft') {
              nextIndex = (currentIndex - 1 + subtabKeys.length) % subtabKeys.length;
            } else if (event.key === 'Home') {
              nextIndex = 0;
            } else if (event.key === 'End') {
              nextIndex = subtabKeys.length - 1;
            }
            if (nextIndex >= 0) {
              event.preventDefault();
              setOverviewSubtab(subtabKeys[nextIndex]!);
              const tabs = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]');
              tabs[nextIndex]?.focus();
            }
          }}
        >
          {(
            [
              ['all', 'Tổng quan đầy đủ'],
              ['report', 'Báo cáo & Nhịp độ'],
              ['plan-games', 'Kế hoạch & Trò chơi'],
              ['journal-profile', 'Nhật ký & Hồ sơ'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              id={`guardian-subtab-${key}`}
              type="button"
              role="tab"
              aria-selected={overviewSubtab === key}
              aria-controls="guardian-overview-tabpanel"
              tabIndex={overviewSubtab === key ? 0 : -1}
              className={
                overviewSubtab === key ? 'workspace-subtab-btn active' : 'workspace-subtab-btn'
              }
              onClick={() => setOverviewSubtab(key)}
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            className="secondary"
            onClick={() => setPrintAllMode(false)}
            data-testid="guardian.overview.toggle-all"
          >
            Thu gọn
          </button>
        </div>
      )}

      <div
        id="guardian-overview-tabpanel"
        role={showAll && childrenList.length > 0 ? 'tabpanel' : undefined}
        aria-labelledby={
          showAll && childrenList.length > 0 ? `guardian-subtab-${overviewSubtab}` : undefined
        }
        className="guardian-dashboard-stack"
      >
        {showPlanSection && report && (
          <div id="guardian-plan-section">
            <PracticePlanPanel
              key={childId}
              token={token}
              childId={childId}
              focusPhonemePairs={draftFocusPairs}
              compact={!showAll}
            />
          </div>
        )}

        {/* Speech Games Summary (Count Cards only, zero %) */}
        {showGamesSection && childId && activeChild?.consentActive && (
          <AdultGameSummaryPanel key={childId} apiUrl={apiUrl} token={token} childId={childId} />
        )}

      {report && (
        <>
          {showReportSection && (
            <>
              <GuardianPhonemeAnalytics
                childNickname={activeChild?.nickname ?? 'Bé'}
                focusPhonemePairs={draftFocusPairs}
                dialectLabel={activeDialectLabel}
                stageLabel={CURRICULUM_STAGE_META[draftStage].shortLabel}
                report={report}
                gameSummary={gameSummary}
              />

              {/* Main Qualitative Progress Report Card */}
              <section className="panel adult-report" id="guardian-report-section" aria-label="Báo cáo tiến bộ" data-testid="guardian.report-card">
                <div className="report-card-head">
                  <div>
                    <p className="eyebrow">{describeParentWindow(report.window)}</p>
                    <h2>Quan sát, không phải điểm số</h2>
                  </div>
                </div>

                {/* 4 thẻ số đếm quan trọng nhất cho bố mẹ (không %, không thang điểm) */}
                <div className="adult-metrics" data-testid="guardian.count-cards">
                  <div className="metric-count-card adult-metric-card tone-teal">
                    <strong>{effectiveCompletedSessions}</strong>
                    <span>Buổi luyện bé đã hoàn thành</span>
                    <small>
                      {sessionCompletionMetric
                        ? `trong ${effectiveOpenedSessions} buổi đã mở`
                        : 'Chưa có buổi luyện'}
                    </small>
                  </div>
                  <div className="metric-count-card adult-metric-card tone-amber">
                    <strong>{displayRatio(report.metrics.targetMatch)}</strong>
                    <span>Lượt nói khớp từ mục tiêu</span>
                    <small>tính trên các bản thu nghe rõ</small>
                  </div>
                  <div className="metric-count-card adult-metric-card tone-purple">
                    <strong>{report.totals.unresolvedReviews}</strong>
                    <span>
                      {isSpecialistViewer
                        ? 'Bản thu cần chuyên viên nghe lại'
                        : 'Bản thu cần bố mẹ nghe lại'}
                    </span>
                    <small>chưa tính vào các số bên cạnh</small>
                  </div>
                  <div className="metric-count-card adult-metric-card tone-neutral">
                    <strong>{report.totals.technicalExcluded}</strong>
                    <span>Bản thu chưa rõ (ồn hoặc quá ngắn)</span>
                    <small>không dùng để nhận xét bé</small>
                  </div>
                </div>

                <div className="report-disclosures-row">
                {/* Ma trận 10 nhóm âm vị & Ghim trọng tâm 1 chạm (thu gọn 1 dòng mặc định để giữ trang gọn) */}
                <details
                  className="guardian-phoneme-matrix"
                  aria-label="Ma trận 10 nhóm âm tiếng Việt và ghim bài hôm nay"
                  open={showAll || matrixExpanded}
                  onToggle={event =>
                    setMatrixExpanded((event.currentTarget as HTMLDetailsElement).open)
                  }
                  data-testid="guardian.phoneme-matrix-10"
                >
                  <summary
                    className="guardian-matrix-summary"
                    data-testid="guardian.phoneme-matrix-summary"
                  >
                    <PopIcon name="target" size={14} />
                    <span>
                      {matrixPinNotice
                        ? `Ma trận 10 nhóm âm · ${matrixPinNotice}`
                        : `Mở Ma trận 10 nhóm âm & Ghim bài (${draftFocusPairs.length}) ▾`}
                    </span>
                  </summary>
                  <div className="guardian-matrix-grid" role="list">
                    {phonemeMastery10.map(item => {
                      const isPinned = normalizedPinnedSet.has(item.group);
                      return (
                        <article
                          key={item.group}
                          role="listitem"
                          className={
                            isPinned
                              ? 'guardian-matrix-tile guardian-matrix-tile-pinned'
                              : 'guardian-matrix-tile'
                          }
                        >
                          <div className="guardian-matrix-tile-head">
                            <strong className="guardian-matrix-group-badge">{item.labelVi}</strong>
                            <span
                              className={
                                item.masteryTier === 'STEADY'
                                  ? 'guardian-matrix-tier guardian-tier-steady'
                                  : item.masteryTier === 'GROWING'
                                    ? 'guardian-matrix-tier guardian-tier-growing'
                                    : item.masteryTier === 'NEEDS_PRACTICE'
                                      ? 'guardian-matrix-tier guardian-tier-practice'
                                      : 'guardian-matrix-tier guardian-tier-unexplored'
                              }
                            >
                              {PHONEME_TIER_LABELS[item.masteryTier]}
                            </span>
                          </div>
                          <span className="guardian-matrix-turns">
                            {item.evaluatedTurns > 0
                              ? `${item.matchedTurns}/${item.evaluatedTurns} lượt khớp`
                              : '0/0 lượt khớp'}
                          </span>
                          <small className="guardian-matrix-tip">{item.homeTipVi}</small>
                          <button
                            type="button"
                            className={
                              isPinned
                                ? 'guardian-matrix-pin-btn active'
                                : 'secondary guardian-matrix-pin-btn'
                            }
                            aria-pressed={isPinned}
                            disabled={!canPinFocusPairs || busy || profileSaveBusy}
                            onClick={() => void handleTogglePinPhonemePair(item.group)}
                            data-testid={`guardian.pin-pair-${item.group}`}
                          >
                            <PopIcon name={isPinned ? 'check' : 'target'} size={13} />
                            <span>{isPinned ? 'Đang ghim' : 'Ghim hôm nay'}</span>
                          </button>
                        </article>
                      );
                    })}
                  </div>
                </details>

                {/* Số liệu chi tiết & cách tính: thu gọn mặc định để bố mẹ không bị ngợp */}
                <details className="report-calc-details">
                  <summary>Chi tiết cách tính</summary>
                  <div className="report-summary-strip" data-testid="guardian.summary-strip">
                    <div>
                      <strong>{effectiveOpenedSessions}</strong>
                      <span>Buổi đã mở</span>
                    </div>
                    <div>
                      <strong>{`${effectiveCompletedSessions} / ${effectiveOpenedSessions}`}</strong>
                      <span>Buổi đã hoàn thành</span>
                    </div>
                    <div>
                      <strong>{report.totals.eligibleObservations}</strong>
                      <span>Bản thu nghe rõ</span>
                    </div>
                    <div>
                      <strong>{report.totals.matchedObservations}</strong>
                      <span>Lượt khớp từ mục tiêu</span>
                    </div>
                    <div>
                      <strong>{displayRatio(report.metrics.firstAttemptMatch)}</strong>
                      <span>Buổi khớp ngay từ lần nói đầu</span>
                    </div>
                    <div>
                      <strong>{displayRatio(report.metrics.retryRate)}</strong>
                      <span>Lần nói lại thêm / buổi</span>
                    </div>
                    <div>
                      <strong>{report.totals.validRecordingSeconds.toFixed(1)} giây</strong>
                      <span>Tổng thời gian bản thu nghe rõ</span>
                    </div>
                  </div>
                  <p className="muted">
                    Ứng dụng chỉ đếm các bản thu nghe rõ trong khoảng ngày đã chọn ({report.totals.observedAttempts} lượt thu âm
                    trong {report.totals.sessions} buổi).{' '}
                    {isSpecialistViewer ? 'Bản thu cần chuyên viên nghe lại' : 'Bản thu cần bố mẹ nghe lại'} và bản thu chưa rõ (ồn, quá ngắn hoặc tải
                    lên chưa xong) được để riêng, không tính vào các con số trên
                    {(report.totals.outageExcludedSessions ?? 0) > 0
                      ? `; ${report.totals.outageExcludedSessions} buổi chỉ gặp sự cố kỹ thuật cũng không được tính`
                      : ''}
                    . Mỗi buổi bé có thể nói lại nhiều lần, nên số lần nói lại có thể lớn hơn số buổi.{' '}
                    {hasPlanSchedule
                      ? `Bé đã hoàn thành ${effectiveCompletedSessions} buổi luyện (mục tiêu tuần: ${report.adherence.denominator ?? 0} buổi).`
                      : isSpecialistViewer
                        ? 'Chuyên viên có thể đặt số buổi mỗi tuần trong Kế hoạch luyện tập để theo dõi lịch.'
                        : 'Bố mẹ có thể đặt số buổi mỗi tuần trong Kế hoạch luyện tập để theo dõi lịch.'}
                  </p>
                  <p className="muted">
                    {isSpecialistViewer
                      ? 'Kết quả nhận dạng giọng nói tự động là dữ liệu quan sát hỗ trợ chuyên viên nghe đối chiếu bản thu thực tế.'
                      : 'Máy nhận dạng giọng nói được huấn luyện chủ yếu trên giọng người lớn và chưa được hiệu chỉnh cho giọng trẻ em, nên kết quả chỉ để tham khảo tại nhà, không thay thế đánh giá của chuyên gia.'}
                  </p>
                </details>
                </div>
              </section>

              <div className="guardian-report-two-col">
                {/* 14-Day Activity Heatmap & Deterministic Weekly Summary */}
                <section className="panel" aria-label="Nhịp độ và tóm tắt tuần" data-testid="guardian.heatmap-section">
                  <WeeklySummaryBox
                    summaryText={
                      aiWeeklySummary?.summary ??
                      buildParentWeeklySummary({
                        scheduledSessions: report.adherence.denominator ?? null,
                        completedSessions: effectiveCompletedSessions,
                        adherenceCompletedSessions: hasPlanSchedule
                          ? (report.adherence.numerator ?? 0)
                          : null,
                        eligibleObservations: report.totals.eligibleObservations,
                        matchedObservations: report.totals.matchedObservations,
                        windowDays: report.daily.length || 14,
                      })
                    }
                    ruleVersion="tổng hợp tự động từ số buổi luyện"
                    aiGenerated={Boolean(aiWeeklySummary && !aiWeeklySummary.usedFallback)}
                    onRequestAiSummary={
                      onRequestAiWeeklySummary ? () => void handleRequestAiWeeklySummary() : undefined
                    }
                    aiBusy={aiWeeklyBusy}
                    aiMetaLabel={aiWeeklySummary?.metaLabel}
                    aiError={aiWeeklyError}
                  />
                  <details className="report-calc-details">
                    <summary>Lưới lịch 14 ngày theo ô</summary>
                    <ActivityHeatmap daily={report.daily} />
                  </details>
                </section>

                {/* Qualitative Topic & Target Grouping (Steady vs Suggested Accompaniment, zero %) */}
                {report.targets.length > 0 && (
                  <section
                    className="panel guardian-topic-grouping"
                    aria-label="Phân nhóm chủ đề và từ mục tiêu"
                    data-testid="guardian.topic-grouping"
                  >
                    <div className="report-card-head">
                      <div>
                        <p className="eyebrow">THEO CHỦ ĐỀ</p>
                        <h2>Từ và chủ đề bé đã luyện</h2>
                      </div>
                    </div>

                    {topicGrouping.topicBuckets.length > 0 && (
                      <div className="guardian-topic-chips" data-testid="guardian.topic-buckets">
                        {(!expandOverviewReport
                          ? topicGrouping.topicBuckets.slice(0, 3)
                          : topicGrouping.topicBuckets
                        ).map(bucket => (
                          <span key={bucket.key} className="guardian-topic-chip">
                            <PopIcon name="compass" size={14} />
                            <strong>{bucket.label}</strong>
                            <small>
                              {bucket.matched} / {bucket.eligible} lượt khớp · {bucket.exercisesCount} bài
                            </small>
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="guardian-topic-columns">
                      <div
                        className="guardian-topic-col guardian-topic-card guardian-topic-col-steady"
                        data-testid="guardian.targets-steady"
                      >
                        <h3>
                          <PopIcon name="sparkles" size={18} />{' '}
                          <span>
                            Từ bé đã nói khớp đều ({topicGrouping.steadyTargets.length})
                          </span>
                        </h3>
                        {topicGrouping.steadyTargets.length === 0 ? (
                          <p className="muted">
                            Chưa đủ lượt luyện trong khoảng ngày này. Duy trì vài phút mỗi ngày cùng bé nhé.
                          </p>
                        ) : (
                          <div className="guardian-topic-list">
                            {(!expandOverviewReport
                              ? topicGrouping.steadyTargets.slice(0, 1)
                              : topicGrouping.steadyTargets
                            ).map(({ target, topicMeta }) => (
                              <div
                                className="guardian-topic-item guardian-topic-card"
                                key={'steady:' + target.exerciseId + ':' + target.version}
                              >
                                <div>
                                  <strong title={`Phiên bản bài ${target.version}`}>{target.title}</strong>
                                  <p className="muted">
                                    {topicMeta.label} · Khớp từ mục tiêu: {displayRatio(target.targetMatch)} lượt · {target.eligibleSessions} buổi
                                  </p>
                                </div>
                                <span className="criteria-badge">
                                  {parentCriteriaLabel(target.practiceCriteria)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div
                        className="guardian-topic-col guardian-topic-card guardian-topic-col-accompany"
                        data-testid="guardian.targets-accompany"
                      >
                        <h3>
                          <PopIcon name="heart" size={18} />{' '}
                          <span>
                            Từ nên cùng bé luyện thêm ({topicGrouping.accompanyTargets.length})
                          </span>
                        </h3>
                        {topicGrouping.accompanyTargets.length === 0 ? (
                          <p className="muted">
                            Các từ đã luyện trong khoảng này đều khớp đều. Bố mẹ có thể cùng bé khám phá chủ đề mới trong Kho giọng mẫu.
                          </p>
                        ) : (
                          <div className="guardian-topic-list">
                            {(!expandOverviewReport
                              ? topicGrouping.accompanyTargets.slice(0, 1)
                              : topicGrouping.accompanyTargets
                            ).map(({ target, topicMeta }) => (
                              <div
                                className="guardian-topic-item guardian-topic-card"
                                key={'accompany:' + target.exerciseId + ':' + target.version}
                              >
                                <div>
                                  <strong title={`Phiên bản bài ${target.version}`}>{target.title}</strong>
                                  <p className="muted">
                                    {topicMeta.label} · Khớp từ mục tiêu: {displayRatio(target.targetMatch)} lượt · {target.eligibleSessions} buổi
                                  </p>
                                </div>
                                <span className="criteria-badge">
                                  {parentCriteriaLabel(target.practiceCriteria)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                    {(topicGrouping.steadyTargets.length > 1 ||
                      topicGrouping.accompanyTargets.length > 1) && (
                      <div className="actions no-margin mt-10">
                        <button
                          type="button"
                          className="text-button"
                          aria-expanded={expandOverviewReport}
                          onClick={() => setExpandOverviewReport(prev => !prev)}
                        >
                          {expandOverviewReport
                            ? 'Thu gọn danh sách chủ đề'
                            : 'Hiện đầy đủ chủ đề tại đây'}
                        </button>
                      </div>
                    )}
                  </section>
                )}
              </div>
            </>
          )}

          {/* Daily Session Timeline, Review Split & Priority Targets (2-column side-by-side on review and assigned tabs) */}
          {(showReviewSection || showAssignedSection || showFullSections) && (
            <div
              className={
                activeSection === 'review'
                  ? 'guardian-review-split'
                  : 'guardian-assigned-two-col'
              }
            >
              {showReviewSection && (
                <section className="panel" id="guardian-review-section" data-testid="guardian.history-timeline">
                  <div className="report-card-head">
                    <div>
                      <p className="eyebrow">NHẬT KÝ LUYỆN TẬP</p>
                      <h2>Các lượt luyện theo ngày</h2>
                    </div>
                    {totalHistoryItems > HISTORY_PAGE_SIZE && (
                      <div className="actions no-margin">
                        <span className="muted">
                          Trang {safeHistoryPage + 1}/{totalHistoryPages} ({totalHistoryItems} lượt)
                        </span>
                        <button
                          type="button"
                          className="secondary"
                          disabled={safeHistoryPage <= 0}
                          onClick={() => setHistoryPage(p => Math.max(0, p - 1))}
                        >
                          ← Trước
                        </button>
                        <button
                          type="button"
                          className="secondary"
                          disabled={safeHistoryPage >= totalHistoryPages - 1}
                          onClick={() => setHistoryPage(p => Math.min(totalHistoryPages - 1, p + 1))}
                        >
                          Tiếp →
                        </button>
                      </div>
                    )}
                  </div>
                  {report.history.length === 0 ? (
                    <p className="muted">Chưa có lượt luyện trong khoảng này.</p>
                  ) : (
                    <div className="daily-timeline-list">
                      {pagedGroupedByDate.map(group => (
                        <div key={group.dateLabel} className="daily-timeline-group">
                          <h3 className="daily-timeline-date">{group.dateLabel}</h3>
                          {group.items.map(item => (
                            <div className="adult-history-row" key={item.attemptId}>
                              <div>
                                <strong>{item.exerciseTitle}</strong>
                                <p>
                                  {new Date(item.createdAt).toLocaleString('vi-VN', { timeZone: report.window.timeZone })} ·{' '}
                                  {parentDecisionLabel(item.effectiveDecision)}
                                </p>
                              </div>
                              <button
                                type="button"
                                className="secondary"
                                disabled={
                                  busy ||
                                  (item.jobStatus !== 'COMPLETED' && item.jobStatus !== 'REJECTED')
                                }
                                onClick={() => onOpenReview(item.attemptId)}
                              >
                                Nghe lại bản thu
                              </button>
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {activeSection === 'review' &&
                (reviewDetailPanel ?? (
                  <section className="panel guardian-review-placeholder">
                    <p className="eyebrow">NGHE LẠI BẢN THU</p>
                    <h3>Chọn một lượt luyện để nghe lại</h3>
                    <p className="muted">
                      Chọn một lượt đã xử lý xong ở cột bên trái để nghe lại bản thu của bé (có thể nghe chậm 0.75x hoặc nhanh 1.25x).
                      Bản thu chỉ phát được khi gia đình đang bật đồng ý ghi âm.
                    </p>
                  </section>
                ))}

              {(showAssignedSection || showFullSections) && report.targets.length > 0 && (
                <section className="panel" data-testid="guardian.targets-section">
                  <div className="report-card-head">
                    <div>
                      <p className="eyebrow">THEO TỪNG BÀI LUYỆN</p>
                      <h2>Bài bé đã luyện ({report.targets.length} bài)</h2>
                    </div>
                    {report.targets.length > TARGETS_PREVIEW_LIMIT && (
                      <button
                        type="button"
                        className="secondary"
                        aria-expanded={expandTargets}
                        onClick={() => setExpandTargets(prev => !prev)}
                      >
                        {expandTargets
                          ? `Thu gọn về ${TARGETS_PREVIEW_LIMIT} mục tiêu`
                          : `Xem thêm (${report.targets.length - TARGETS_PREVIEW_LIMIT} bài)`}
                      </button>
                    )}
                  </div>
                  <div className="targets-grid">
                    {(expandTargets ? report.targets : report.targets.slice(0, TARGETS_PREVIEW_LIMIT)).map(target => (
                      <div className="adult-history-row target-row" key={target.exerciseId + ':' + target.version}>
                        <div>
                          <strong title={`Phiên bản bài ${target.version}`}>{target.title}</strong>
                          <p>
                            {target.eligibleObservations} bản thu nghe rõ · {target.eligibleSessions} buổi
                          </p>
                        </div>
                        <span className="criteria-badge">{parentCriteriaLabel(target.practiceCriteria)}</span>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}
        </>
      )}

      {/* Data/Consent Privacy & Legacy Companion Assignment Drawer */}
      {showAssignedSection && (
        <details className="panel guardian-privacy-drawer" data-testid="guardian.privacy-drawer">
          <summary>
            Quản lý dữ liệu, quyền đồng ý hồ sơ &amp; kết nối đồng hành nâng cao
          </summary>
          <div className="guardian-dashboard-stack mt-12">
            {person.role === 'PARENT' && activeChild && onDeleteChild && (
              <section className="panel danger-zone-card" data-testid="guardian.child-danger-zone">
                <p className="eyebrow">QUẢN LÝ DỮ LIỆU HỒ SƠ BÉ</p>
                <h2>Xóa vĩnh viễn hồ sơ của {activeChild.nickname}</h2>
                <p className="muted">
                  Khi xóa, quyền ghi âm được thu hồi ngay, các bản thu đang tải lên dở sẽ bị chặn và toàn bộ bản thu của
                  hồ sơ sẽ được xóa vĩnh viễn. Không thể hoàn tác.
                </p>
                {!confirmDeleteOpen ? (
                  <div className="actions mt-10">
                    <button
                      ref={deleteTriggerRef}
                      type="button"
                      className="secondary danger-outline-btn"
                      disabled={deleteChildBusy}
                      onClick={() => setConfirmDeleteOpen(true)}
                      data-testid="guardian.delete-child-trigger"
                    >
                      Yêu cầu xóa vĩnh viễn hồ sơ này…
                    </button>
                  </div>
                ) : (
                  <form
                    className="danger-confirm-box mt-10"
                    onKeyDown={event => {
                      if (event.key === 'Escape' && !deleteChildBusy) {
                        event.preventDefault();
                        event.stopPropagation();
                        setConfirmDeleteOpen(false);
                        setConfirmChildNickname('');
                        deleteTriggerRef.current?.focus();
                      }
                    }}
                    onSubmit={event => {
                      event.preventDefault();
                      if (confirmChildNickname.trim() !== activeChild.nickname || deleteChildBusy) return;
                      onDeleteChild(activeChild.id);
                    }}
                  >
                    <label>
                      Nhập đúng biệt danh “{activeChild.nickname}” để xác nhận xóa vĩnh viễn
                      <input
                        ref={confirmDeleteInputRef}
                        value={confirmChildNickname}
                        onChange={event => setConfirmChildNickname(event.target.value)}
                        placeholder={activeChild.nickname}
                        disabled={deleteChildBusy}
                        data-testid="guardian.delete-child-confirm-input"
                      />
                    </label>
                    <div className="actions">
                      <button
                        type="submit"
                        className="danger-btn"
                        disabled={deleteChildBusy || confirmChildNickname.trim() !== activeChild.nickname}
                        data-testid="guardian.delete-child-btn"
                      >
                        {deleteChildBusy ? 'Đang xóa hồ sơ…' : 'Xác nhận xóa vĩnh viễn hồ sơ bé'}
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        disabled={deleteChildBusy}
                        onClick={() => {
                          setConfirmDeleteOpen(false);
                          setConfirmChildNickname('');
                        }}
                      >
                        Giữ lại hồ sơ
                      </button>
                    </div>
                  </form>
                )}
              </section>
            )}

            {person.role === 'CO_GUARDIAN' && (
              <section className="panel" data-testid="guardian.co-guardian-note">
                <p className="eyebrow">QUYỀN ĐỒNG GIÁM HỘ</p>
                <h2>Theo dõi báo cáo &amp; điều chỉnh kế hoạch luyện tập</h2>
                <p className="muted">
                  Tài khoản Đồng giám hộ có thể xem báo cáo tiến bộ, lịch sử phiên luyện và cập nhật kế
                  hoạch luyện tập. Các thao tác phân quyền nâng cao và xóa vĩnh viễn hồ sơ thuộc về
                  Phụ huynh chính.
                </p>
              </section>
            )}

            {isSupervisor && (
              <section className="panel" data-testid="guardian.supervisor-note">
                <p className="eyebrow">VAI TRÒ GIÁM SÁT CHUYÊN MÔN</p>
                <h2>Quyền giám sát hồ sơ chỉ đọc &amp; đồng hành đánh giá</h2>
                <p className="muted">
                  Tài khoản Giám sát viên được xem tiến độ quan sát, kiểm tra lịch sử bản ghi được cấp
                  phép và ghi nhận ý kiến đồng hành chuyên môn. Các quyền quản lý phân công hoặc xóa hồ
                  sơ thuộc về Phụ huynh chính.
                </p>
              </section>
            )}

            {person.role === 'PARENT' && (
              <details className="guardian-legacy-specialist-details">
                <summary>
                  <span>Mời chuyên viên hoặc người thân cùng đồng hành</span>
                </summary>
                <section className="panel mt-8" data-testid="guardian.specialist-assignment">
                  <p className="eyebrow">KẾT NỐI ĐỒNG HÀNH</p>
                  <h2>Cấp hoặc thu hồi quyền xem bản ghi theo tài khoản</h2>
                  <p className="muted">
                    Gỡ quyền có hiệu lực ngay cho lần đọc/ghi tiếp theo; rút đồng ý ghi âm sẽ tự động gỡ tất cả phân công.
                  </p>
                  <form
                    className="specialist-assign-form"
                    onSubmit={event => {
                      event.preventDefault();
                      onUpdateAssignment(true);
                    }}
                  >
                    <label>
                      <span className="field-label-head">
                        <span>Mã kết nối tài khoản đồng hành</span>
                      </span>
                      <input
                        value={specialistId}
                        onChange={event => onChangeSpecialistId(event.target.value)}
                        required
                        pattern="[0-9a-fA-F-]{36}"
                        autoComplete="off"
                        placeholder="Nhập mã kết nối 36 ký tự do chuyên viên cung cấp"
                      />
                    </label>
                    <button type="submit" disabled={assignmentBusy || !specialistId.trim()}>
                      {assignmentBusy ? 'Đang xử lý…' : 'Cấp quyền đồng hành'}
                    </button>
                  </form>

                  {assignments.filter(item => item.active).length === 0 ? (
                    <p className="muted mt-10">
                      Hiện chưa có tài khoản đồng hành bên ngoài nào trên hồ sơ này.
                    </p>
                  ) : (
                    <div className="specialist-list mt-12">
                      {assignments
                        .filter(item => item.active)
                        .map(item => (
                          <div className="adult-history-row" key={item.specialistId}>
                            <div>
                              <span className="status-chip active">Đang hoạt động</span>{' '}
                              <code className="account-code" data-tech-code="true">{item.specialistId}</code>
                            </div>
                            <button
                              type="button"
                              className="secondary"
                              disabled={assignmentBusy}
                              onClick={() => onUpdateAssignment(false, item.specialistId)}
                            >
                              Gỡ quyền
                            </button>
                          </div>
                        ))}
                    </div>
                  )}
                </section>
              </details>
            )}
          </div>
        </details>
      )}

      {/* Controlled Audio Playback & Specialist Review Drawer */}
      {activeSection !== 'review' && reviewDetailPanel}
      </div>

      {activeChild && (
        <section
          className="guardian-printable-weekly-card"
          aria-label={`Phiếu tóm tắt tuần A4 của ${activeChild.nickname}`}
          data-testid="guardian.printable-weekly-card"
        >
          <div className="guardian-print-card-head">
            <strong>
              {`Phiếu tóm tắt tuần 10 nhóm âm — ${activeChild.nickname.replace(/\s*\(Mẫu Demo\)\s*/giu, '').trim() || activeChild.nickname}`}
            </strong>
            <span data-testid="guardian.print-context-header">
              {report ? describeParentWindow(report.window) : '14 ngày gần nhất'} ·{' '}
              {`${effectiveCompletedSessions} buổi luyện · ${weeklyPracticeMinutes} phút`} ·{' '}
              {CURRICULUM_STAGE_META[draftStage].shortLabel} · Phương ngữ: {activeDialectLabel} ·
              Nhóm âm đang ghim:{' '}
              {draftFocusPairs
                .map(
                  pair =>
                    phonemeMastery10.find(item => item.group === pair)?.labelVi ?? pair,
                )
                .join(', ')}
            </span>
          </div>
          <div className="guardian-print-matrix-grid">
            {phonemeMastery10.map(item => (
              <div key={`print-${item.group}`} className="guardian-print-matrix-cell">
                <strong>{item.labelVi}</strong>
                <span>
                  {PHONEME_TIER_LABELS[item.masteryTier]} ·{' '}
                  {`${item.matchedTurns}/${item.evaluatedTurns} lượt khớp`}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
