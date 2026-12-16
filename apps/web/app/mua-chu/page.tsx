'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ReviewQueueResponse, type ReviewQueueItemType } from '@speakup/contracts';
import { resolveApiBaseUrl } from '../_ui/api-url';
import { AppFooter, AppHeader } from '../_ui/app-shell';
import { useActiveChildProfile, type ActiveChildProfile } from '../_ui/use-active-child-profile';
import { WordRainCanvas, buildWordRainReviewEntries, type WordRainAgeBand } from '../components/word-rain';

const API_BASE = resolveApiBaseUrl(process.env.NEXT_PUBLIC_API_URL);
const NON_CHILD_ROLES = new Set(['ADMIN', 'CONTENT_EDITOR', 'AUDITOR']);

export type MuaChuLearnerProfile = 'NORTH_STANDARD' | 'ETHNIC_MINORITY';

export interface ActiveChildRecord {
  readonly id: string;
  readonly nickname: string;
  readonly ageBand: WordRainAgeBand;
  readonly consentActive: boolean;
  readonly assentGrantedAt?: string | null;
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
    clean.includes('tone') || clean.includes('hỏi') || clean.includes('ngã') ||
    clean.includes('thanh') || clean.includes('coda') || clean.includes('final') ||
    clean.includes('n/ng') || clean.includes('t/c') || clean.includes('m/p')
  );
}

export function extractWordRainFocusGroups(child: ActiveChildRecord | null): readonly string[] | null {
  if (!child) return null;
  const pinnedPairs = Array.isArray(child.focusPhonemePairs)
    ? child.focusPhonemePairs.filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
    : [];
  if (child.learnerProfile === 'ETHNIC_MINORITY') {
    const ethnicPinned = pinnedPairs.filter(isEthnicPriorityGroup);
    const otherPinned = pinnedPairs.filter(p => !isEthnicPriorityGroup(p));
    return ethnicPinned.length > 0
      ? [...ethnicPinned, 'tone', 'final_coda', ...otherPinned]
      : ['tone', 'final_coda', 'n/ng', 't/c', 'm/p', 'hỏi/ngã', ...otherPinned];
  }
  return pinnedPairs.length > 0 ? pinnedPairs : null;
}

function parseDueReviewItems(payload: unknown): DueReviewSeed[] {
  const strictParsed = ReviewQueueResponse.safeParse(payload);
  if (strictParsed.success) return strictParsed.data.dueItems;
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
        phonologicalPair: typeof rec.phonologicalPair === 'string' ? rec.phonologicalPair : 'l/n',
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
      { method: 'GET', headers: { Authorization: `Bearer ${cleanToken}` }, signal: params.signal },
    );
    return res.ok ? parseDueReviewItems(await res.json()) : [];
  } catch {
    return [];
  }
}

export interface MuaChuScreenProps {
  readonly initialChildren?: readonly ActiveChildProfile[];
  readonly initialSelectedChildId?: string;
  readonly autoFetch?: boolean;
  readonly fetchImpl?: typeof fetch;
}

export function MuaChuScreen({
  initialChildren,
  initialSelectedChildId,
  autoFetch = true,
  fetchImpl,
}: MuaChuScreenProps) {
  const { session, childrenList, activeChild, loadingChildren, isAuthenticated, selectChild, grantActiveChildAssent } =
    useActiveChildProfile({ apiUrl: API_BASE, initialChildren, initialSelectedChildId, autoFetch, fetchImpl });
  const [dueReviewItems, setDueReviewItems] = useState<readonly DueReviewSeed[]>([]);
  const isChildAccountUser =
    isAuthenticated && !NON_CHILD_ROLES.has(session.user?.role ?? '');
  const showNoChildPrompt = isChildAccountUser && !loadingChildren && !activeChild;

  useEffect(() => {
    if (!autoFetch) return;
    const token = session.token.trim();
    const role = session.user?.role ?? '';
    const targetChildId = activeChild?.id ?? '';
    if (!token || !targetChildId || NON_CHILD_ROLES.has(role)) {
      setDueReviewItems([]);
      return;
    }
    let alive = true;
    const ctrl = new AbortController();
    void fetchChildDueReviewItems({
      apiBaseUrl: API_BASE,
      token,
      childId: targetChildId,
      signal: ctrl.signal,
      fetchImpl,
    }).then(items => {
      if (alive) setDueReviewItems(items);
    });
    return () => { alive = false; ctrl.abort(); };
  }, [activeChild?.id, autoFetch, fetchImpl, session.token, session.user?.role]);

  const focusGroups = useMemo(() => extractWordRainFocusGroups(activeChild), [activeChild]);
  const dueReviewEntries = useMemo(() => buildWordRainReviewEntries(dueReviewItems, focusGroups), [dueReviewItems, focusGroups]);

  return (
    <main id="speakup-main-content" tabIndex={-1} className="wr-page-shell">
      <AppHeader surface="mua-chu" userRole={session.user?.role} userEmail={session.user?.maskedEmail} />
      <div className="wr-page-container">
        {childrenList.length > 1 && activeChild && (
          <div className="wr-child-switcher" data-testid="mua-chu.child-switcher">
            <label htmlFor="mua-chu-child-select" className="wr-group-label">Hồ sơ bé đang chơi:</label>
            <select
              id="mua-chu-child-select" className="wr-child-select" value={activeChild.id}
              onChange={e => selectChild(e.target.value)} data-testid="mua-chu.child-select"
            >
              {childrenList.map(child => (
                <option key={child.id} value={child.id}>
                  {child.nickname} ({child.ageBand} tuổi{child.learnerProfile === 'ETHNIC_MINORITY' ? ' · Tăng cường Tiếng Việt' : ''})
                </option>
              ))}
            </select>
          </div>
        )}

        {showNoChildPrompt && (
          <div className="wr-consent-banner" role="status" data-testid="mua-chu.no-child-banner">
            <span>
              Tài khoản chưa có hồ sơ bé. Ba mẹ mở góc Phụ huynh tạo hồ sơ bé để lưu tiến độ và nhận từ ôn tập phù hợp nhé.
            </span>
            <Link href="/phu-huynh" className="wr-btn" data-testid="mua-chu.create-child-link">
              <span>Tạo hồ sơ bé tại Góc Phụ huynh</span>
            </Link>
          </div>
        )}

        {activeChild && !activeChild.consentActive && (
          <div className="wr-consent-banner" role="status" data-testid="mua-chu.consent-banner">
            <span>
              Hồ sơ {activeChild.nickname} chưa bật đồng thuận thu âm micro. Ba mẹ vui lòng bật đồng thuận tại góc Phụ huynh trước khi gửi giọng đọc của bé.
            </span>
            <Link href="/phu-huynh" className="wr-btn" data-testid="mua-chu.consent-link">
              <span>Mở góc Phụ huynh bật đồng thuận</span>
            </Link>
          </div>
        )}

        {activeChild && activeChild.consentActive && activeChild.ageBand === '7-8' && !activeChild.assentGrantedAt && (
          <div className="wr-consent-banner" role="status" data-testid="mua-chu.assent-banner">
            <span>{activeChild.nickname} (7–8 tuổi) bấm đồng ý chơi Mưa chữ bằng giọng nói cùng Chim Chích nhé.</span>
            <button type="button" className="wr-btn wr-btn-active" onClick={() => void grantActiveChildAssent()} data-testid="mua-chu.grant-assent-btn">
              <span>Bé đồng ý dùng micro</span>
            </button>
          </div>
        )}

        <WordRainCanvas
          apiUrl={API_BASE} authToken={session.token || undefined} childId={activeChild?.id}
          childNickname={activeChild?.nickname} ageBand={activeChild?.ageBand ?? '4-6'}
          learnerProfile={activeChild?.learnerProfile ?? 'NORTH_STANDARD'}
          consentActive={session.token ? Boolean(activeChild?.consentActive) : true}
          assentGrantedAt={activeChild ? activeChild.assentGrantedAt ?? null : undefined}
          onEnsureChildAssent={activeChild ? grantActiveChildAssent : undefined}
          focusPhonemeGroups={focusGroups} dueReviewEntries={dueReviewEntries}
          allowAgeBandSwitch={!activeChild} showTopBackLinks
        />
      </div>
      <AppFooter variant="home" />
    </main>
  );
}

export default function MuaChuPage() {
  return <MuaChuScreen />;
}
