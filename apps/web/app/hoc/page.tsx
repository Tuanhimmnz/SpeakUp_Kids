'use client';

import React from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import type { DailyPathResponseType, LearnerProfileType } from '@speakup/contracts';
import { resolveApiBaseUrl } from '../_ui/api-url';
import { AppFooter, AppHeader } from '../_ui/app-shell';
import { PopIcon } from '../_ui/icons';
import { DailyPathMap } from './daily-path-map';
import { useHocDailyPath } from './use-hoc-daily-path';

const DailyLessonPlayer = dynamic(() =>
  import('./daily-lesson-player').then(m => m.DailyLessonPlayer),
);

const API_BASE = resolveApiBaseUrl(process.env.NEXT_PUBLIC_API_URL);

export interface HocPageViewProps {
  readonly initialProfile?: LearnerProfileType;
  readonly initialMode?: 'map' | 'lesson';
  readonly initialDailyPath?: DailyPathResponseType;
  readonly fetchImpl?: typeof fetch;
}

export function HocDailyPathScreen({
  initialProfile = 'NORTH_STANDARD',
  initialMode = 'map',
  initialDailyPath,
  fetchImpl,
}: HocPageViewProps) {
  const {
    session,
    childrenList,
    selectedChildId,
    activeChild,
    previewProfile,
    liveDailyPath,
    viewMode,
    queryFocus,
    loadingPath,
    pathError,
    isChildAccountUser,
    isAwaitingLivePath,
    hasNoChildProfile,
    effectivePath,
    handleStartLesson,
    handleSelectChild,
    handleRetryDailyPath,
    handleSwitchPreviewProfile,
    handleExitToMap,
    handleLessonFinished,
    handleGrantChildAssent,
  } = useHocDailyPath({
    apiBase: API_BASE,
    initialProfile,
    initialMode,
    initialDailyPath,
    fetchImpl,
  });

  return (
    <main
      id="speakup-main-content"
      tabIndex={-1}
      className="hoc-page-shell"
      data-testid="hoc.page.root"
    >
      <AppHeader
        surface="hoc"
        userRole={session.user?.role}
        userEmail={session.user?.maskedEmail}
      />

      <div className="hoc-page-container hoc-daily-path">
        <div className="hoc-top-strip">
          <div className="hoc-top-heading">
            <span className="hoc-kicker-tag">LỘ TRÌNH LUYỆN NÓI HẰNG NGÀY</span>
            <h1>Hành trình tiếng Việt rõ lời cùng Chim Chích</h1>
          </div>

          <div className="hoc-top-controls">
            {childrenList.length > 1 && (
              <label className="hoc-child-picker-label">
                <span>Hồ sơ bé:</span>
                <select
                  className="hoc-child-select"
                  value={selectedChildId}
                  onChange={ev => handleSelectChild(ev.target.value)}
                  data-testid="hoc.child.select"
                >
                  {childrenList.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.nickname}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {!isChildAccountUser && !liveDailyPath && (
              <div
                className="hoc-profile-switcher"
                role="group"
                aria-label="Chọn chế độ lộ trình học"
                data-testid="hoc.profile.switcher"
              >
                <button
                  type="button"
                  className={
                    previewProfile === 'NORTH_STANDARD'
                      ? 'hoc-profile-tab hoc-profile-tab-active'
                      : 'hoc-profile-tab'
                  }
                  aria-pressed={previewProfile === 'NORTH_STANDARD'}
                  onClick={() => handleSwitchPreviewProfile('NORTH_STANDARD')}
                  data-testid="hoc.profile.north"
                >
                  Phổ thông Bắc Bộ
                </button>
                <button
                  type="button"
                  className={
                    previewProfile === 'ETHNIC_MINORITY'
                      ? 'hoc-profile-tab hoc-profile-tab-active'
                      : 'hoc-profile-tab'
                  }
                  aria-pressed={previewProfile === 'ETHNIC_MINORITY'}
                  onClick={() => handleSwitchPreviewProfile('ETHNIC_MINORITY')}
                  data-testid="hoc.profile.ethnic"
                >
                  Tăng cường Tiếng Việt vùng đa ngữ
                </button>
              </div>
            )}

            {!session.token && (
              <Link
                href="/#home-auth-section"
                className="hoc-btn hoc-btn-secondary"
                data-testid="hoc.guest.login-link"
              >
                <PopIcon name="user" size={18} />
                <span>Đăng nhập lưu chuỗi ngày</span>
              </Link>
            )}
          </div>
        </div>

        {hasNoChildProfile && (
          <div className="hoc-consent-prompt" role="status" data-testid="hoc.no-child-banner">
            <span>
              Tài khoản chưa có hồ sơ bé. Ba mẹ mở Góc Phụ huynh tạo hồ sơ bé để Chim Chích mở lộ
              trình riêng và lưu chuỗi ngày nhé.
            </span>
            <Link
              href="/phu-huynh"
              className="hoc-btn hoc-btn-accent"
              data-testid="hoc.create-child-link"
            >
              <span>Tạo hồ sơ bé tại Góc Phụ huynh</span>
            </Link>
          </div>
        )}

        {pathError && (
          <div className="hoc-retry-alert" role="alert" data-testid="hoc.path-error-banner">
            <PopIcon name="sparkles" size={18} />
            <span>{pathError}</span>
            <button
              type="button"
              className="hoc-btn hoc-btn-primary"
              onClick={handleRetryDailyPath}
              data-testid="hoc.path-retry-btn"
            >
              <span>Tải lại lộ trình</span>
            </button>
          </div>
        )}

        {activeChild && !activeChild.consentActive && viewMode === 'map' && (
          <div className="hoc-consent-prompt" role="status" data-testid="hoc.map.consent-prompt">
            <span>
              Hồ sơ {activeChild.nickname} chưa bật đồng thuận thu âm micro. Ba mẹ mở Góc Phụ huynh
              để bật đồng thuận trước khi bé ghi âm bài học nhé.
            </span>
            <Link
              href="/phu-huynh"
              className="hoc-btn hoc-btn-accent"
              data-testid="hoc.map.open-consent-link"
            >
              <span>Mở Góc Phụ huynh</span>
            </Link>
          </div>
        )}

        {activeChild &&
          activeChild.consentActive &&
          activeChild.ageBand === '7-8' &&
          !activeChild.assentGrantedAt &&
          viewMode === 'map' && (
            <div className="hoc-consent-prompt" role="status" data-testid="hoc.assent-banner">
              <span>
                {activeChild.nickname} (7–8 tuổi) bấm xác nhận đồng ý luyện nói cùng Chim Chích để mở
                lộ trình và micro hôm nay nhé.
              </span>
              <button
                type="button"
                className="hoc-btn hoc-btn-accent"
                onClick={() => void handleGrantChildAssent()}
                data-testid="hoc.grant-assent-btn"
              >
                <span>Bé đồng ý luyện nói</span>
              </button>
            </div>
          )}

        {isAwaitingLivePath ? (
          <section
            className="hoc-mascot-guide"
            role="status"
            aria-live="polite"
            data-testid="hoc.loading-skeleton"
          >
            <p className="hoc-loading-note">
              {activeChild
                ? `Đang mở lộ trình hôm nay của ${activeChild.nickname}...`
                : 'Đang tải hồ sơ và lộ trình hôm nay cho bé...'}
            </p>
          </section>
        ) : isChildAccountUser &&
          !liveDailyPath &&
          (Boolean(pathError) || hasNoChildProfile) &&
          viewMode === 'map' ? null : viewMode === 'map' ? (
          <>
            {loadingPath && (
              <p className="hoc-loading-note" role="status">
                Đang tải lộ trình hôm nay cho bé...
              </p>
            )}
            <DailyPathMap
              dailyPath={effectivePath}
              childNickname={activeChild?.nickname}
              onStartLesson={handleStartLesson}
            />
          </>
        ) : (
          <DailyLessonPlayer
            key={`${effectivePath.todayLesson.unitId}:${queryFocus.exerciseId}:${queryFocus.target}`}
            dailyPath={effectivePath}
            apiUrl={API_BASE}
            authToken={session.token}
            childId={activeChild?.id ?? ''}
            ageBand={activeChild?.ageBand ?? '4-6'}
            consentActive={activeChild ? activeChild.consentActive : true}
            assentGrantedAt={activeChild ? activeChild.assentGrantedAt ?? null : undefined}
            onGrantChildAssent={activeChild ? handleGrantChildAssent : undefined}
            fetchImpl={fetchImpl}
            onExitToMap={handleExitToMap}
            onLessonFinished={handleLessonFinished}
          />
        )}
      </div>

      <AppFooter variant="home" />
    </main>
  );
}

export default function HocPage() {
  return <HocDailyPathScreen />;
}
