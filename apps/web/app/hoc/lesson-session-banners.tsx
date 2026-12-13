'use client';

import React from 'react';
import Link from 'next/link';
import { PopIcon } from '../_ui/icons';

export function LessonSessionBanners({
  isGuestPreview,
  needsConsent,
  retryAlert,
}: {
  readonly isGuestPreview: boolean;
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
