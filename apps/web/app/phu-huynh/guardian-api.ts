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
    fetch(`${apiBaseUrl}/children/${encodeURIComponent(targetChildId)}/daily-path`, {
      headers,
      cache: 'no-store',
    }).catch(() => null),
    fetch(`${apiBaseUrl}/children/${encodeURIComponent(targetChildId)}/report?timeZone=Asia/Ho_Chi_Minh`, {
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
  const meRes = await fetch(`${apiBaseUrl}/me`, { headers, cache: 'no-store' }).catch(() => null);
  let user: SessionUser | null = null;
  if (meRes?.ok) {
    const parsedMe = UserResponse.safeParse(await meRes.json().catch(() => null));
    if (parsedMe.success) user = parsedMe.data;
  }
  if (user?.role === 'ADMIN' || user?.role === 'CONTENT_EDITOR') {
    return { user, children: [] };
  }
  const kidsRes = await fetch(`${apiBaseUrl}/children`, { headers, cache: 'no-store' });
  if (!kidsRes.ok) {
    throw new Error('Không tải được danh sách hồ sơ của bé.');
  }
  const parsedKids = ChildResponse.array().safeParse(await kidsRes.json().catch(() => []));
  return { user, children: parsedKids.success ? parsedKids.data : [] };
}

export function togglePinnedPhonemePair(
  currentPairs: readonly string[],
  targetGroup: string,
): string[] {
  const cleanGroup = targetGroup.trim();
  const normalized = Array.from(
    new Set(currentPairs.map(item => item.trim()).filter(Boolean)),
  ).slice(0, 3);
  if (!cleanGroup) return normalized;
  if (normalized.includes(cleanGroup)) {
    if (normalized.length <= 1) {
      return [cleanGroup];
    }
    return normalized.filter(item => item !== cleanGroup);
  }
  if (normalized.length >= 3) {
    return [...normalized.slice(normalized.length - 2), cleanGroup];
  }
  return [...normalized, cleanGroup];
}

export async function saveGuardianChildSettings(params: {
  apiBaseUrl: string;
  authToken: string;
  childId: string;
  learnerProfile: LearnerProfileType;
  dailyGoalMinutes: number;
  focusPhonemePairs?: readonly string[];
  fetchImpl?: typeof fetch;
}): Promise<GuardianChildProfile | null> {
  const fetcher = params.fetchImpl ?? fetch;
  const cleanPairs = params.focusPhonemePairs
    ? Array.from(new Set(params.focusPhonemePairs.map(p => p.trim()).filter(Boolean))).slice(0, 3)
    : undefined;
  const res = await fetcher(`${params.apiBaseUrl}/children/${encodeURIComponent(params.childId)}/profile`, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${params.authToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      ...(cleanPairs && cleanPairs.length > 0 ? { focusPhonemePairs: cleanPairs } : {}),
      learnerProfile: params.learnerProfile,
      dailyGoalMinutes: params.dailyGoalMinutes,
    }),
  });
  if (!res.ok) throw new Error('Chưa lưu được cài đặt chế độ học.');
  const parsed = ChildResponse.safeParse(await res.json().catch(() => null));
  return parsed.success ? parsed.data : null;
}

export async function updateGuardianChildConsent(params: {
  apiBaseUrl: string;
  authToken: string;
  childId: string;
  granted: boolean;
  ageBand?: string;
  fetchImpl?: typeof fetch;
}): Promise<void> {
  const fetcher = params.fetchImpl ?? fetch;
  const headers = {
    Authorization: `Bearer ${params.authToken}`,
    'Content-Type': 'application/json',
  };
  const res = await fetcher(`${params.apiBaseUrl}/children/${encodeURIComponent(params.childId)}/consent`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      granted: params.granted,
      version: 'audio-practice-v1',
    }),
  });
  if (!res.ok) {
    throw new Error('Chưa cập nhật được trạng thái đồng thuận thu âm.');
  }
  if (params.granted && params.ageBand === '7-8') {
    const assentRes = await fetcher(
      `${params.apiBaseUrl}/children/${encodeURIComponent(params.childId)}/assent`,
      {
        method: 'PUT',
        headers,
        body: JSON.stringify({ assentGranted: true }),
      },
    );
    if (!assentRes.ok) {
      throw new Error('Chưa xác nhận được đồng thuận của bé 7-8 tuổi.');
    }
  }
}

export async function createGuardianChildWithConsent(params: {
  apiBaseUrl: string;
  authToken: string;
  nickname: string;
  ageBand: '4-6' | '7-8';
  learnerProfile: LearnerProfileType;
  dailyGoalMinutes: number;
  grantConsent?: boolean;
}): Promise<GuardianChildProfile> {
  if (params.grantConsent === false) {
    throw new Error('Vui lòng xác nhận đồng thuận thu âm trước khi tạo hồ sơ luyện nói cho bé.');
  }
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
  await fetch(`${params.apiBaseUrl}/children/${encodeURIComponent(created.id)}/consent`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ granted: true, version: 'audio-practice-v1' }),
  }).catch(() => null);
  if (params.ageBand === '7-8') {
    await fetch(`${params.apiBaseUrl}/children/${encodeURIComponent(created.id)}/assent`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ assentGranted: true }),
    }).catch(() => null);
  }
  return { ...created, consentActive: true };
}

export async function confirmUnclearAttempt(params: {
  apiBaseUrl: string;
  authToken: string;
  childId: string | null;
  attemptId: string;
  effectiveRevision: number;
  decision: 'TARGET_MATCHED' | 'NOT_MATCHED';
  fetchImpl?: typeof fetch;
}): Promise<void> {
  const fetcher = params.fetchImpl ?? fetch;
  const headers = {
    Authorization: `Bearer ${params.authToken}`,
    'Content-Type': 'application/json',
  };
  let nextRev = Math.max(1, (params.effectiveRevision ?? 0) + 1);
  const detailRes = await fetcher(`${params.apiBaseUrl}/attempts/${encodeURIComponent(params.attemptId)}/reviews`, {
    headers: { Authorization: `Bearer ${params.authToken}` },
    cache: 'no-store',
  }).catch(() => null);
  if (detailRes?.ok) {
    const detail = ReviewDetailResponse.safeParse(await detailRes.json().catch(() => null));
    if (detail.success) {
      nextRev = (detail.data.effectiveRevision ?? 0) + 1;
    }
  }
  const reasonText =
    params.decision === 'TARGET_MATCHED'
      ? 'Phụ huynh đã nghe lại bản thu tại nhà và xác nhận con đọc rõ từ mục tiêu.'
      : 'Phụ huynh đã nghe lại bản thu tại nhà và đưa từ này vào danh sách cần ôn lại.';
  const putRes = await fetcher(
    `${params.apiBaseUrl}/attempts/${encodeURIComponent(params.attemptId)}/reviews/${nextRev}`,
    {
      method: 'PUT',
      headers,
      body: JSON.stringify({ decision: params.decision, reason: reasonText }),
    },
  );
  if (!putRes.ok) {
    throw new Error('Chưa lưu được xác nhận lượt thu. Vui lòng thử lại.');
  }
}

export const submitParentAttemptConfirmation = confirmUnclearAttempt;
