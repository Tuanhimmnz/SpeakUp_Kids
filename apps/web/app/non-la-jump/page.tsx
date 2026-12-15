'use client';

import React from 'react';
import Link from 'next/link';
import { resolveApiBaseUrl } from '../_ui/api-url';
import { AppFooter, AppHeader } from '../_ui/app-shell';
import { PopIcon } from '../_ui/icons';
import {
  useActiveChildProfile,
  type ActiveChildProfile,
} from '../_ui/use-active-child-profile';
import { NonLaRunnerArcade } from '../components/speech-games/nonla-runner-arcade';

const API_BASE = resolveApiBaseUrl(process.env.NEXT_PUBLIC_API_URL);

export interface NonLaJumpScreenProps {
  readonly initialChildren?: readonly ActiveChildProfile[];
  readonly initialSelectedChildId?: string;
  readonly initialToken?: string;
  readonly autoFetch?: boolean;
}

export function NonLaJumpScreen({
  initialChildren,
  initialSelectedChildId,
  initialToken,
  autoFetch = true,
}: NonLaJumpScreenProps) {
  const { session, childrenList, activeChild, selectChild } = useActiveChildProfile({
    apiUrl: API_BASE,
    initialChildren,
    initialSelectedChildId,
    autoFetch,
  });

  const effectiveToken = (initialToken ?? session.token).trim();
  const hasAuthSession = effectiveToken.length > 0;
  const showConsentBanner =
    hasAuthSession && (!activeChild || activeChild.consentActive === false);

  return (
    <main id="speakup-main-content" tabIndex={-1} className="library-page-root">
      <AppHeader
        surface="home"
        userRole={session.user?.role}
        userEmail={session.user?.maskedEmail}
      />
      <div className="nlr-standalone-main">
        <div className="nlr-standalone-breadcrumb">
          <Link href="/" className="secondary nlr-mini-btn">
            <PopIcon name="arrow-left" size={16} />
            <span>Trang chủ</span>
          </Link>
          <Link href="/hoc" className="secondary nlr-mini-btn">
            <PopIcon name="map" size={16} />
            <span>Lộ trình ngày</span>
          </Link>
          <Link href="/voice-lab" className="secondary nlr-mini-btn">
            <PopIcon name="mic" size={16} />
            <span>Phòng thử giọng</span>
          </Link>

          {childrenList.length >= 1 && activeChild && (
            <label className="nlr-child-bar">
              <span>Hồ sơ bé:</span>
              <select
                className="nlr-child-select"
                value={activeChild.id}
                onChange={ev => selectChild(ev.target.value)}
                data-testid="non-la-jump.child-select"
              >
                {childrenList.map(child => (
                  <option key={child.id} value={child.id}>
                    {child.nickname} ({child.ageBand} tuổi
                    {child.learnerProfile === 'ETHNIC_MINORITY' ? ' · Tăng cường TV' : ''})
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {showConsentBanner && (
          <div
            className="nlr-consent-banner"
            role="status"
            data-testid="non-la-jump.consent-banner"
          >
            <span>
              {activeChild
                ? `Hồ sơ ${activeChild.nickname} chưa bật đồng thuận thu âm micro. Micro được giữ tắt hoàn toàn — ba mẹ mở Góc Phụ huynh bật đồng thuận trước khi thu giọng của bé, hoặc bé chơi bằng nút Chạm Nhảy / Chạm Cúi.`
                : 'Tài khoản chưa chọn hồ sơ bé bật đồng thuận thu âm micro. Micro được giữ tắt hoàn toàn — ba mẹ mở Góc Phụ huynh để tạo và bật đồng thuận hồ sơ bé nhé.'}
            </span>
            <Link
              href="/phu-huynh"
              className="secondary nlr-mini-btn"
              data-testid="non-la-jump.consent-link"
            >
              <PopIcon name="shield" size={16} />
              <span>Mở Góc Phụ huynh</span>
            </Link>
          </div>
        )}

        <NonLaRunnerArcade
          apiUrl={API_BASE}
          authToken={hasAuthSession ? effectiveToken : undefined}
          childId={activeChild?.id}
          ageBand={activeChild?.ageBand}
          consentActive={hasAuthSession ? Boolean(activeChild?.consentActive) : undefined}
          learnerProfile={activeChild?.learnerProfile}
          focusPhonemePairs={activeChild?.focusPhonemePairs}
        />
      </div>
      <AppFooter variant="home" />
    </main>
  );
}

export default function NonLaJumpPage() {
  return <NonLaJumpScreen />;
}
