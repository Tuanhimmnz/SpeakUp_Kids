'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { AdultAuthPanel } from '../components/adult-auth-panel';
import { PopIcon } from '../_ui/icons';
import { GuardianProfileCard } from './guardian-profile-card';
import { GuardianProgressSections } from './guardian-progress-sections';
import { GuardianReviewPrintSection } from './guardian-review-print-section';
import { GuardianTonightCard } from './guardian-tonight-card';
import {
  DEFAULT_GUARDIAN_API_URL,
  useGuardianOverviewState,
  type GuardianOverviewStateInput,
} from './use-guardian-overview-state';

export type GuardianOverviewViewProps = GuardianOverviewStateInput;

export function GuardianOverviewView(props: GuardianOverviewViewProps) {
  const [createConsentChecked, setCreateConsentChecked] = useState(false);
  const st = useGuardianOverviewState({
    ...props,
    apiBaseUrl: props.apiBaseUrl ?? DEFAULT_GUARDIAN_API_URL,
    createConsentChecked,
    setCreateConsentChecked,
  });

  const handlePrintA4 = () => {
    if (typeof document !== 'undefined') {
      const a4El = document.querySelector<HTMLDetailsElement>(
        '[data-testid="phu-huynh.a4-disclosure"]',
      );
      if (a4El) a4El.open = true;
    }
    if (typeof window !== 'undefined' && typeof window.print === 'function') {
      window.print();
    }
  };

  return (
    <>
      <a
        href="#speakup-main-content"
        className="ph-skip-link ph-no-print"
        data-testid="phu-huynh.skip-link"
      >
        Chuyển đến nội dung chính
      </a>
      <main
        id="speakup-main-content"
        tabIndex={-1}
        className="ph-shell"
        data-testid="phu-huynh.page"
      >
        <header className="ph-topbar ph-no-print">
          <div className="ph-brand">
            <PopIcon name="heart" size={22} />
            <div>
              <strong>SpeakUp Kids · Góc Phụ Huynh</strong>
              <span className="ph-subtitle">
                Đồng hành chuẩn phát âm – chính tả học đường &amp; tăng cường tiếng Việt
              </span>
            </div>
          </div>
          <nav className="ph-topbar-actions" aria-label="Điều hướng phụ huynh">
            <Link href="/" className="ph-btn ph-btn-secondary">
              <PopIcon name="home" size={16} />
              <span>Trang chủ</span>
            </Link>
            <Link href="/hoc" className="ph-btn ph-btn-secondary">
              <PopIcon name="map" size={16} />
              <span>Lộ trình con học</span>
            </Link>
            <Link href="/workspace" className="ph-btn ph-btn-secondary">
              <PopIcon name="sliders" size={16} />
              <span>Không gian Quản lý</span>
            </Link>
            {st.isStudioRole && (
              <Link href="/quan-tri/thu-mau" className="ph-btn ph-btn-secondary">
                <PopIcon name="mic" size={16} />
                <span>Phòng thu mẫu</span>
              </Link>
            )}
            {Boolean(st.activeChild || st.hasSeededData) && (
              <button
                type="button"
                className="ph-btn ph-btn-secondary"
                onClick={handlePrintA4}
                data-testid="phu-huynh.print-btn"
              >
                <PopIcon name="clipboard" size={16} />
                <span>In phiếu theo dõi tuần (A4)</span>
              </button>
            )}
            {st.user?.maskedEmail && (
              <span className="ph-badge ph-badge-steady" data-testid="phu-huynh.account-badge">
                {st.user.maskedEmail.includes('*') ? st.user.maskedEmail : st.user.maskedEmail.replace(/^(.)[^@]*(@.*)$/, '$1***$2')}
              </span>
            )}
            {Boolean(st.token) && (
              <button
                type="button"
                className="ph-btn ph-btn-secondary"
                onClick={st.handleLogout}
                data-testid="phu-huynh.logout-btn"
              >
                <PopIcon name="unlock" size={16} />
                <span>Đăng xuất</span>
              </button>
            )}
          </nav>
        </header>

        {!st.token && !st.hasSeededData ? (
          <section className="ph-card ph-auth-gate" data-testid="phu-huynh.auth-gate">
            <p className="ph-eyebrow">ĐĂNG NHẬP PHỤ HUYNH</p>
            <h1 className="ph-title">Đăng nhập để xem bảng tiến độ 4 mức của con</h1>
            <p className="ph-subtitle">
              Bố mẹ đăng nhập để chọn chế độ học, nghe lại lượt chưa rõ và in phiếu tuần khổ A4.
            </p>
            <AdultAuthPanel apiUrl={st.apiBaseUrl} onAuthenticated={st.handleAuthenticated} />
          </section>
        ) : (
          <>
            {st.notice && (
              <p className="ph-notice ph-no-print" role="status">
                {st.notice}
              </p>
            )}
            {st.error && (
              <div className="ph-error ph-no-print" role="alert">
                <span>{st.error} </span>
                {Boolean(st.token) && (
                  <button
                    type="button"
                    className="ph-btn ph-btn-secondary"
                    onClick={st.handleReload}
                    data-testid="phu-huynh.retry-btn"
                  >
                    Tải lại dữ liệu
                  </button>
                )}
              </div>
            )}
            {st.busy && !st.hasSeededData && st.childrenList.length === 0 ? (
              <section
                className="ph-card ph-no-print"
                role="status"
                aria-live="polite"
                data-testid="phu-huynh.loading-skeleton"
              >
                <p className="ph-eyebrow">ĐANG ĐỒNG BỘ DỮ LIỆU</p>
                <h1 className="ph-title">Đang tải hồ sơ và bảng tiến độ của con…</h1>
                <p className="ph-subtitle">
                  Bố mẹ chờ trong giây lát để hệ thống mở lịch luyện nói 7 ngày gần nhất.
                </p>
              </section>
            ) : (
              <>
                <GuardianProfileCard
                  activeChild={st.activeChild}
                  childrenList={st.childrenList}
                  draftLearnerProfile={st.draftLearnerProfile}
                  draftGoalMinutes={st.draftGoalMinutes}
                  showEthnicCardManual={st.showEthnicCardManual}
                  newNickname={st.newNickname}
                  newAgeBand={st.newAgeBand}
                  createConsentChecked={st.createConsentChecked}
                  busy={st.busy}
                  onSelectChild={st.handleSelectChild}
                  onChangeLearnerProfile={st.setDraftLearnerProfile}
                  onChangeGoalMinutes={st.setDraftGoalMinutes}
                  onToggleEthnicCardManual={() => st.setShowEthnicCardManual(prev => !prev)}
                  onSaveProfile={e => void st.handleSaveProfileSettings(e)}
                  onToggleActiveChildConsent={granted => void st.handleToggleActiveChildConsent(granted)}
                  onChangeNewNickname={st.setNewNickname}
                  onChangeNewAgeBand={st.setNewAgeBand}
                  onChangeCreateConsent={st.setCreateConsentChecked}
                  onCreateChild={e => void st.handleCreateChild(e)}
                />
                {Boolean(st.activeChild || st.hasSeededData) && (
                  <>
                    <GuardianTonightCard plan={st.tonightPlan} />
                    <GuardianProgressSections
                      todayMinutes={st.todayMinutes}
                      dailyGoalMinutes={st.dailyGoalMinutes}
                      goalMet={st.goalMet}
                      streakDays={st.streakDays}
                      streakFreezes={st.streakFreezes}
                      dueReviewCount={st.dueReviewCount}
                      sevenDayBars={st.sevenDayBars}
                      weeklyHabitSummary={st.weeklyHabitSummary}
                      showEthnicSplit={st.showEthnicSplit}
                      ethnicBreakdown={st.ethnicBreakdown}
                      phonemeRows={st.phonemeRows}
                      pinnedPairs={st.pinnedPairs}
                      pinBusyGroup={st.pinBusyGroup}
                      canPinPairs={Boolean(st.activeChild && st.token)}
                      onTogglePinPair={grp => void st.handleTogglePinPair(grp)}
                    />
                    <GuardianReviewPrintSection
                      activeChild={st.activeChild}
                      learnerProfile={st.draftLearnerProfile}
                      dailyGoalMinutes={st.dailyGoalMinutes}
                      todayMinutes={st.todayMinutes}
                      streakDays={st.streakDays}
                      streakFreezes={st.streakFreezes}
                      dueReviewCount={st.dueReviewCount}
                      sevenDayBars={st.sevenDayBars}
                      phonemeRows={st.phonemeRows}
                      ethnicBreakdown={st.ethnicBreakdown}
                      showEthnicSplit={st.showEthnicSplit}
                      tonightPlan={st.tonightPlan}
                      unclearItems={st.unclearItems}
                      attemptAudioUrls={st.attemptAudioUrls}
                      loadingAudioId={st.loadingAudioId}
                      confirmingAttemptId={st.confirmingAttemptId}
                      onLoadAttemptAudio={id => void st.handleLoadAttemptAudio(id)}
                      onConfirmAttempt={(id, rev, dec) => void st.handleConfirmAttempt(id, rev, dec)}
                      onPrintSheet={handlePrintA4}
                    />
                  </>
                )}
              </>
            )}
          </>
        )}
      </main>
    </>
  );
}
