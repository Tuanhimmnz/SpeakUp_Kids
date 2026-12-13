import {
  ChildResponse,
  DailyPathResponse,
  ProgressReportResponse,
  ReviewDetailResponse,
  UserResponse,
  type DailyPathResponseType,
  type LearnerProfileType,
} from '@speakup/contracts';
import type { SessionUser } from '../_ui/session-store';
import type { GuardianChildProfile, GuardianProgressReport } from './guardian-overview-helpers';

export async function fetchGuardianChildProgress(
  apiBaseUrl: string,
  authToken: string,
  targetChildId: string,
): Promise<{
  dailyPath: DailyPathResponseType | null;
  report: GuardianProgressReport | null;
}> {
  const headers = { Authorization: `Bearer ${authToken}` };
  const [pathRes, reportRes] = await Promise.all([
    fetch(`${apiBaseUrl}/children/${targetChildId}/daily-path`, {
      headers,
      cache: 'no-store',
    }).catch(() => null),
    fetch(`${apiBaseUrl}/children/${targetChildId}/report?timeZone=Asia/Ho_Chi_Minh`, {
      headers,
      cache: 'no-store',
    }).catch(() => null),
  ]);
  let dailyPath: DailyPathResponseType | null = null;
  let report: GuardianProgressReport | null = null;
  if (pathRes?.ok) {
    const parsed = DailyPathResponse.safeParse(await pathRes.json().catch(() => null));
    if (parsed.success) dailyPath = parsed.data;
  }
  if (reportRes?.ok) {
    const parsedReport = ProgressReportResponse.safeParse(await reportRes.json().catch(() => null));
    if (parsedReport.success) report = parsedReport.data;
  }
  return { dailyPath, report };
}

export async function fetchGuardianBootstrap(
  apiBaseUrl: string,
  authToken: string,
): Promise<{ user: SessionUser | null; children: GuardianChildProfile[] }> {
  const headers = { Authorization: `Bearer ${authToken}` };
  const [meRes, kidsRes] = await Promise.all([
    fetch(`${apiBaseUrl}/me`, { headers, cache: 'no-store' }).catch(() => null),
    fetch(`${apiBaseUrl}/children`, { headers, cache: 'no-store' }),
  ]);
  let user: SessionUser | null = null;
  if (meRes?.ok) {
    const parsedMe = UserResponse.safeParse(await meRes.json().catch(() => null));
    if (parsedMe.success) user = parsedMe.data;
  }
  if (!kidsRes.ok) {
    throw new Error('Không tải được danh sách hồ sơ của bé.');
  }
  const parsedKids = ChildResponse.array().safeParse(await kidsRes.json().catch(() => []));
  return { user, children: parsedKids.success ? parsedKids.data : [] };
}

export async function saveGuardianChildSettings(params: {
  apiBaseUrl: string;
  authToken: string;
  childId: string;
  learnerProfile: LearnerProfileType;
  dailyGoalMinutes: number;
}): Promise<GuardianChildProfile | null> {
  const res = await fetch(`${params.apiBaseUrl}/children/${params.childId}/profile`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${params.authToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      learnerProfile: params.learnerProfile,
      dailyGoalMinutes: params.dailyGoalMinutes,
    }),
  });
  if (!res.ok) throw new Error('Chưa lưu được cài đặt chế độ học.');
  const parsed = ChildResponse.safeParse(await res.json().catch(() => null));
  return parsed.success ? parsed.data : null;
}

export async function createGuardianChildWithConsent(params: {
  apiBaseUrl: string;
  authToken: string;
  nickname: string;
  ageBand: '4-6' | '7-8';
  learnerProfile: LearnerProfileType;
  dailyGoalMinutes: number;
}): Promise<GuardianChildProfile> {
  const headers = {
    Authorization: `Bearer ${params.authToken}`,
    'Content-Type': 'application/json',
  };
  const res = await fetch(`${params.apiBaseUrl}/children`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      nickname: params.nickname,
      ageBand: params.ageBand,
      learnerProfile: params.learnerProfile,
      dailyGoalMinutes: params.dailyGoalMinutes,
    }),
  });
  if (!res.ok) throw new Error('Chưa tạo được hồ sơ bé mới.');
  const created = ChildResponse.parse(await res.json());
  await fetch(`${params.apiBaseUrl}/children/${created.id}/consent`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ granted: true, version: 'audio-practice-v1' }),
  }).catch(() => null);
  if (params.ageBand === '7-8') {
    await fetch(`${params.apiBaseUrl}/children/${created.id}/assent`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ assentGranted: true }),
    }).catch(() => null);
  }
  return created;
}

export async function submitParentAttemptConfirmation(params: {
  apiBaseUrl: string;
  authToken: string;
  childId: string | null;
  attemptId: string;
  effectiveRevision: number;
  decision: 'TARGET_MATCHED' | 'NOT_MATCHED';
}): Promise<void> {
  const headers = {
    Authorization: `Bearer ${params.authToken}`,
    'Content-Type': 'application/json',
  };
  let nextRev = Math.max(1, (params.effectiveRevision ?? 0) + 1);
  let exerciseId: string | null = null;
  const detailRes = await fetch(`${params.apiBaseUrl}/attempts/${params.attemptId}/reviews`, {
    headers: { Authorization: `Bearer ${params.authToken}` },
    cache: 'no-store',
  }).catch(() => null);
  if (detailRes?.ok) {
    const detail = ReviewDetailResponse.safeParse(await detailRes.json().catch(() => null));
    if (detail.success) {
      nextRev = (detail.data.effectiveRevision ?? 0) + 1;
      exerciseId = detail.data.snapshot.id;
    }
  }
  const reasonText =
    params.decision === 'TARGET_MATCHED'
      ? 'Phụ huynh đã nghe lại bản thu tại nhà và xác nhận con đọc rõ từ mục tiêu.'
      : 'Phụ huynh đã nghe lại bản thu tại nhà và đưa từ này vào danh sách cần ôn lại.';
  const putRes = await fetch(
    `${params.apiBaseUrl}/attempts/${params.attemptId}/reviews/${nextRev}`,
    {
      method: 'PUT',
      headers,
      body: JSON.stringify({ decision: params.decision, reason: reasonText }),
    },
  );
  if (!putRes.ok && params.childId && exerciseId) {
    await fetch(`${params.apiBaseUrl}/children/${params.childId}/daily-turn`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        exerciseId,
        verdict: params.decision === 'TARGET_MATCHED' ? 'CORRECT' : 'CONFUSED',
        source: 'DAILY_LESSON',
      }),
    }).catch(() => null);
  }
}
