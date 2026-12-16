'use client';

import React from 'react';
import Link from 'next/link';
import { PopIcon } from '../_ui/icons';
import { MascotChichSvg } from '../_ui/mascot-chich-svg';

export function LessonEmptyStateCard({
  ageBand,
  onExitToMap,
}: {
  readonly ageBand: '4-6' | '7-8';
  readonly onExitToMap: () => void;
}) {
  return (
    <section className="hoc-player-card" data-age-band={ageBand} data-testid="hoc.lesson.empty">
      <div className="hoc-mascot-intro">
        <MascotChichSvg state="hello" size={56} />
        <div className="hoc-mascot-text">
          <span className="hoc-kicker-tag">BÀI HỌC ĐANG CHUẨN BỊ</span>
          <h2>Chặng này chưa có lượt luyện nói nào sẵn sàng</h2>
          <p>Chim Chích mời bé quay về bản đồ lộ trình để chọn chặng luyện nói khác nhé.</p>
        </div>
      </div>
      <footer className="hoc-player-footer">
        <button
          type="button"
          className="hoc-btn hoc-btn-primary"
          onClick={onExitToMap}
          data-testid="hoc.lesson.empty-back-btn"
        >
          <PopIcon name="arrow-left" size={18} />
          <span>Về lộ trình ngày</span>
        </button>
      </footer>
    </section>
  );
}

export function LessonSessionBanners({
  isGuestPreview,
  needsChildProfile = false,
  needsConsent,
  retryAlert,
}: {
  readonly isGuestPreview: boolean;
  readonly needsChildProfile?: boolean;
  readonly needsConsent: boolean;
  readonly retryAlert: string;
}) {
  return (
    <>
      {isGuestPreview && (
        <div
          className="hoc-guest-preview-badge"
          role="status"
          data-testid="hoc.lesson.guest-preview-badge"
        >
          <PopIcon name="sparkles" size={18} />
          <span>
            Chế độ xem thử chưa đăng nhập — Đăng nhập để chấm giọng thật &amp; lưu tiến độ
          </span>
        </div>
      )}
      {needsChildProfile && (
        <div
          className="hoc-consent-prompt"
          role="status"
          data-testid="hoc.lesson.no-child-prompt"
        >
          <span>
            Tài khoản chưa có hồ sơ bé. Ba mẹ mở Góc Phụ huynh tạo hồ sơ bé để chấm giọng và lưu tiến độ nhé.
          </span>
          <Link
            href="/phu-huynh"
            className="hoc-btn hoc-btn-accent"
            data-testid="hoc.lesson.create-child-link"
          >
            <span>Tạo hồ sơ bé</span>
          </Link>
        </div>
      )}
      {needsConsent && (
        <div
          className="hoc-consent-prompt"
          role="status"
          data-testid="hoc.lesson.consent-prompt"
        >
          <span>
            Hồ sơ bé chưa bật đồng thuận thu âm micro. Ba mẹ mở Góc Phụ huynh để bật đồng thuận trước khi thu nhé.
          </span>
          <Link
            href="/phu-huynh"
            className="hoc-btn hoc-btn-accent"
            data-testid="hoc.lesson.open-consent-link"
          >
            <span>Bật đồng thuận thu âm</span>
          </Link>
        </div>
      )}
      {retryAlert && (
        <div
          className="hoc-retry-alert"
          role="alert"
          data-testid="hoc.lesson.score-error"
        >
          <PopIcon name="mic" size={18} />
          <span>{retryAlert}</span>
        </div>
      )}
    </>
  );
}
