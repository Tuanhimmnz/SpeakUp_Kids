'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ReviewQueueResponse, type ReviewQueueItemType } from '@speakup/contracts';
import { resolveApiBaseUrl } from '../_ui/api-url';
import { AppFooter, AppHeader } from '../_ui/app-shell';
import {
  getActiveChildId,
  getAppSession,
  setActiveChildId,
  subscribeMemorySession,
} from '../_ui/session-store';
import {
  WordRainCanvas,
  buildWordRainReviewEntries,
  type WordRainAgeBand,
} from '../components/word-rain';

const API_BASE = resolveApiBaseUrl(process.env.NEXT_PUBLIC_API_URL);

export type MuaChuLearnerProfile = 'NORTH_STANDARD' | 'ETHNIC_MINORITY';

export interface ActiveChildRecord {
  readonly id: string;
  readonly nickname: string;
  readonly ageBand: WordRainAgeBand;
  readonly consentActive: boolean;
  readonly learnerProfile: MuaChuLearnerProfile;
  readonly focusPhonemePairs?: readonly string[] | null;
}

type DueReviewSeed = Pick<
  ReviewQueueItemType,
  'exerciseId' | 'targetText' | 'minimalPairText' | 'phonologicalPair'
>;

function isEthnicPriorityGroup(rawPair: string): boolean {
  const clean = rawPair.trim().toLowerCase();
  return (
    clean.includes('tone') ||
    clean.includes('hỏi') ||
    clean.includes('ngã') ||
    clean.includes('thanh') ||
    clean.includes('coda') ||
    clean.includes('final') ||
    clean.includes('n/ng') ||
    clean.includes('t/c') ||
    clean.includes('m/p')
  );
}

export function extractWordRainFocusGroups(
  child: ActiveChildRecord | null,
): readonly string[] | null {
  if (!child) return null;
  const pinnedPairs = Array.isArray(child.focusPhonemePairs)
    ? child.focusPhonemePairs.filter(
        (p): p is string => typeof p === 'string' && p.trim().length > 0,
      )
    : [];

  if (child.learnerProfile === 'ETHNIC_MINORITY') {
    const ethnicPinned = pinnedPairs.filter(isEthnicPriorityGroup);
    const otherPinned = pinnedPairs.filter(p => !isEthnicPriorityGroup(p));
    if (ethnicPinned.length > 0) {
      return [...ethnicPinned, 'tone', 'final_coda', ...otherPinned];
    }
    return ['tone', 'final_coda', 'n/ng', 't/c', 'm/p', 'hỏi/ngã', ...otherPinned];
  }

  return pinnedPairs.length > 0 ? pinnedPairs : null;
}

function parseChildRecord(raw: unknown): ActiveChildRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  const id = typeof rec.id === 'string' ? rec.id.trim() : '';
  if (!id) return null;
  const nickname =
    typeof rec.nickname === 'string' && rec.nickname.trim().length > 0
      ? rec.nickname.trim()
      : 'Bé';
  const ageBand: WordRainAgeBand = rec.ageBand === '7-8' ? '7-8' : '4-6';
  const consentActive = rec.consentActive !== false;
  const learnerProfile: MuaChuLearnerProfile =
    rec.learnerProfile === 'ETHNIC_MINORITY' ? 'ETHNIC_MINORITY' : 'NORTH_STANDARD';
  const focusPhonemePairs = Array.isArray(rec.focusPhonemePairs)
    ? rec.focusPhonemePairs.filter((p): p is string => typeof p === 'string')
    : null;
  return { id, nickname, ageBand, consentActive, learnerProfile, focusPhonemePairs };
}

function parseDueReviewItems(payload: unknown): DueReviewSeed[] {
  const strictParsed = ReviewQueueResponse.safeParse(payload);
  if (strictParsed.success) {
    return strictParsed.data.dueItems;
  }
  if (!payload || typeof payload !== 'object') return [];
  const rawDue = (payload as Record<string, unknown>).dueItems;
  if (!Array.isArray(rawDue)) return [];
  return rawDue
    .map(item => {
      if (!item || typeof item !== 'object') return null;
      const rec = item as Record<string, unknown>;
      const exerciseId = typeof rec.exerciseId === 'string' ? rec.exerciseId.trim() : '';
      const targetText = typeof rec.targetText === 'string' ? rec.targetText.trim() : '';
      if (!exerciseId || !targetText) return null;
      return {
        exerciseId,
        targetText,
        minimalPairText: typeof rec.minimalPairText === 'string' ? rec.minimalPairText : null,
        phonologicalPair:
          typeof rec.phonologicalPair === 'string' ? rec.phonologicalPair : 'l/n',
      };
    })
    .filter((entry): entry is DueReviewSeed => entry !== null);
}

export async function fetchChildDueReviewItems(params: {
  readonly apiBaseUrl: string;
  readonly token: string;
  readonly childId: string;
  readonly signal?: AbortSignal;
  readonly fetchImpl?: typeof fetch;
}): Promise<DueReviewSeed[]> {
  const cleanChildId = params.childId.trim();
  const cleanToken = params.token.trim();
  if (!cleanChildId || !cleanToken) return [];
  const fetcher = params.fetchImpl ?? fetch;
  try {
    const res = await fetcher(
      `${params.apiBaseUrl}/children/${encodeURIComponent(cleanChildId)}/review-queue`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${cleanToken}` },
        signal: params.signal,
      },
    );
    if (!res.ok) return [];
    return parseDueReviewItems(await res.json());
  } catch {
    return [];
  }
}

export default function MuaChuPage() {
  const [session, setSession] = useState(() => getAppSession());
  const [childrenList, setChildrenList] = useState<readonly ActiveChildRecord[]>([]);
  const [selectedChildId, setSelectedChildId] = useState<string>(() => getActiveChildId());
  const [dueReviewItems, setDueReviewItems] = useState<readonly DueReviewSeed[]>([]);

  useEffect(() => {
    return subscribeMemorySession(() => {
      setSession(getAppSession());
      const nextStoredId = getActiveChildId();
      if (nextStoredId) {
        setSelectedChildId(nextStoredId);
      }
    });
  }, []);

  useEffect(() => {
    const token = session.token.trim();
    const role = session.user?.role;
    if (!token || role === 'ADMIN' || role === 'CONTENT_EDITOR') {
      setChildrenList([]);
      setDueReviewItems([]);
      return;
    }

    let alive = true;
    const ctrl = new AbortController();

    (async () => {
      try {
        const preferredId = getActiveChildId();
        const [childrenRes, preflightDue] = await Promise.all([
          fetch(`${API_BASE}/children`, {
            method: 'GET',
            headers: { Authorization: `Bearer ${token}` },
            signal: ctrl.signal,
          }),
          preferredId
            ? fetchChildDueReviewItems({
                apiBaseUrl: API_BASE,
                token,
                childId: preferredId,
                signal: ctrl.signal,
              })
            : Promise.resolve<DueReviewSeed[] | null>(null),
        ]);
        if (!childrenRes.ok || !alive) return;
        const payload = (await childrenRes.json()) as unknown;
        if (!Array.isArray(payload) || !alive) {
          setChildrenList([]);
          setDueReviewItems([]);
          return;
        }
        const parsed = payload
          .map(item => parseChildRecord(item))
          .filter((item): item is ActiveChildRecord => item !== null);
        if (parsed.length === 0) {
          setChildrenList([]);
          setDueReviewItems([]);
          return;
        }
        setChildrenList(parsed);
        const chosen =
          parsed.find(c => c.id === preferredId) ??
          parsed.find(c => c.consentActive) ??
          parsed[0]!;
        setSelectedChildId(chosen.id);
        setActiveChildId(chosen.id);

        const resolvedDue =
          preflightDue !== null && chosen.id === preferredId
            ? preflightDue
            : await fetchChildDueReviewItems({
                apiBaseUrl: API_BASE,
                token,
                childId: chosen.id,
                signal: ctrl.signal,
              });
        if (alive) {
          setDueReviewItems(resolvedDue);
        }
      } catch {
        if (alive) {
          setChildrenList([]);
          setDueReviewItems([]);
        }
      }
    })();

    return () => {
      alive = false;
      ctrl.abort();
    };
  }, [session.token, session.user?.role]);

  const activeChild =
    childrenList.find(c => c.id === selectedChildId) ?? childrenList[0] ?? null;
  const focusGroups = useMemo(() => extractWordRainFocusGroups(activeChild), [activeChild]);
  const dueReviewEntries = useMemo(
    () => buildWordRainReviewEntries(dueReviewItems, focusGroups),
    [dueReviewItems, focusGroups],
  );

  const handleSelectChild = (nextId: string) => {
    setSelectedChildId(nextId);
    setActiveChildId(nextId);
    const token = session.token.trim();
    const role = session.user?.role;
    if (token && role !== 'ADMIN' && role !== 'CONTENT_EDITOR') {
      void fetchChildDueReviewItems({
        apiBaseUrl: API_BASE,
        token,
        childId: nextId,
      }).then(items => setDueReviewItems(items));
    }
  };

  return (
    <main id="speakup-main-content" tabIndex={-1} className="wr-page-shell">
      <AppHeader
        surface="mua-chu"
        userRole={session.user?.role}
        userEmail={session.user?.maskedEmail}
      />
      <div className="wr-page-container">
        {childrenList.length > 1 && activeChild && (
          <div className="wr-child-switcher" data-testid="mua-chu.child-switcher">
            <label htmlFor="mua-chu-child-select" className="wr-group-label">
              Hồ sơ bé đang chơi:
            </label>
            <select
              id="mua-chu-child-select"
              className="wr-child-select"
              value={activeChild.id}
              onChange={e => handleSelectChild(e.target.value)}
              data-testid="mua-chu.child-select"
            >
              {childrenList.map(child => (
                <option key={child.id} value={child.id}>
                  {child.nickname} ({child.ageBand} tuổi
                  {child.learnerProfile === 'ETHNIC_MINORITY' ? ' · Tăng cường TV' : ''})
                </option>
              ))}
            </select>
          </div>
        )}

        {activeChild && !activeChild.consentActive && (
          <div
            className="wr-consent-banner"
            role="status"
            data-testid="mua-chu.consent-banner"
          >
            <span>
              Hồ sơ {activeChild.nickname} chưa bật đồng thuận thu âm micro. Ba mẹ vui lòng
              bật đồng thuận tại góc Phụ huynh trước khi gửi giọng đọc của bé.
            </span>
            <Link
              href="/phu-huynh"
              className="wr-btn wr-btn-amber-active"
              data-testid="mua-chu.consent-link"
            >
              <span>Mở góc Phụ huynh bật đồng thuận</span>
            </Link>
          </div>
        )}

        <WordRainCanvas
          apiUrl={API_BASE}
          authToken={session.token || undefined}
          childId={activeChild?.id}
          childNickname={activeChild?.nickname}
          ageBand={activeChild?.ageBand ?? '4-6'}
          learnerProfile={activeChild?.learnerProfile ?? 'NORTH_STANDARD'}
          consentActive={session.token ? Boolean(activeChild?.consentActive) : true}
          focusPhonemeGroups={focusGroups}
          dueReviewEntries={dueReviewEntries}
          allowAgeBandSwitch={!activeChild}
          showTopBackLinks
        />
      </div>
      <AppFooter variant="home" />
    </main>
  );
}
