'use client';

import React from 'react';
import Link from 'next/link';
import { PopIcon } from '../_ui/icons';
import type { HomeChild } from './home-types';

export function HomeHeaderRightActions({
  childrenList,
  childId,
  busy,
  useCompactPracticeChrome,
  isChildPracticeProtected,
  guardianPanelUnlocked,
  onSwitchChild,
  onOpenGuardianFromCompact,
  onToggleGuardianPanel,
  onLogout,
}: {
  readonly childrenList: HomeChild[];
  readonly childId: string;
  readonly busy: boolean;
  readonly useCompactPracticeChrome: boolean;
  readonly isChildPracticeProtected: boolean;
  readonly guardianPanelUnlocked: boolean;
  readonly onSwitchChild: (nextId: string) => void;
  readonly onOpenGuardianFromCompact: () => void;
  readonly onToggleGuardianPanel: () => void;
  readonly onLogout: () => void;
}) {
  const activeChild = childrenList.find(c => c.id === childId);
  const selectTitle = activeChild ? `${activeChild.nickname} · ${activeChild.ageBand}` : 'Hồ sơ';

  if (useCompactPracticeChrome) {
    return (
      <div className="header-compact-bar">
        {childrenList.length > 0 && (
          <label className="no-margin">
            <select
              aria-label="Hồ sơ"
              title={selectTitle}
              className="compact-select header-child-pill"
              value={childId}
              disabled={busy}
              onChange={event => {
                if (event.target.value) onSwitchChild(event.target.value);
              }}
            >
              {!childId && <option value="">Chọn hồ sơ</option>}
              {childrenList.map(item => (
                <option key={item.id} value={item.id}>
                  {item.nickname}
                </option>
              ))}
            </select>
          </label>
        )}
        <button
          type="button"
          className="secondary theme-toggle-btn"
          data-testid="home.parent-gate.open"
          onClick={onOpenGuardianFromCompact}
        >
          <PopIcon name="users" size={16} />
          <span>Phụ huynh</span>
        </button>
      </div>
    );
  }

  return (
    <div className="header-compact-bar">
      {childrenList.length > 0 && (
        <label className="no-margin">
          <select
            aria-label="Hồ sơ"
            title={selectTitle}
            className="compact-select header-child-pill"
            value={childId}
            disabled={busy}
            onChange={event => {
              if (event.target.value) onSwitchChild(event.target.value);
            }}
          >
            {!childId && <option value="">Chọn hồ sơ</option>}
            {childrenList.map(item => (
              <option key={item.id} value={item.id}>
                {item.nickname}
              </option>
            ))}
          </select>
        </label>
      )}
      {isChildPracticeProtected && (
        <button
          type="button"
          className="secondary theme-toggle-btn"
          data-testid={
            guardianPanelUnlocked ? 'child.close-guardian-panel' : 'home.parent-gate.open'
          }
          onClick={onToggleGuardianPanel}
        >
          <PopIcon name="users" size={16} />
          <span>{guardianPanelUnlocked ? 'Ẩn cài đặt hồ sơ' : 'Hồ sơ & Phụ huynh'}</span>
        </button>
      )}
      <button
        type="button"
        className="secondary app-logout-btn"
        aria-label="Đăng xuất và xóa bản thu tạm"
        data-testid="app.header.logout-btn"
        onClick={onLogout}
      >
        <PopIcon name="unlock" size={16} />
        <span className="app-logout-label">Đăng xuất</span>
      </button>
    </div>
  );
}

export function AdminHomeBanner({
  role,
  exerciseCount,
  onLogout,
}: {
  readonly role?: string;
  readonly exerciseCount: number;
  readonly onLogout: () => void;
}) {
  return (
    <section className="panel admin-home-banner" data-testid="home.admin-banner">
      <div>
        <p className="eyebrow">
          {role === 'CONTENT_EDITOR'
            ? 'BIÊN TẬP HỌC LIỆU · LỘ TRÌNH 5 CHẶNG TỪ ÂM ĐƠN ĐẾN KỂ CHUYỆN'
            : role === 'AUDITOR'
              ? 'KIỂM TRA VẬN HÀNH · NHẬT KÝ HỆ THỐNG'
              : 'BẢNG QUẢN TRỊ TỔNG HỢP · TOÀN DIỆN HỆ THỐNG'}
        </p>
        <h2>
          Bạn đang xem trước kho bài học (
          {exerciseCount > 0
            ? `${exerciseCount.toLocaleString('vi-VN')} bài`
            : '2.606 bài luyện nói đã duyệt'}
          )
        </h2>
        <p className="muted">
          {role === 'CONTENT_EDITOR'
            ? 'Tài khoản Biên tập Học liệu chuyên trách soạn thảo lộ trình 5 chặng từ âm đơn đến kể chuyện, gắn tranh minh họa và kiểm định giọng đọc mà không chạm vào hồ sơ riêng tư của trẻ.'
            : role === 'AUDITOR'
              ? 'Tài khoản Kiểm tra theo dõi tiến trình xử lý giọng nói, nhật ký xác thực và lịch sử hoạt động hệ thống.'
              : 'Bảng quản trị tổng hợp quản lý tài khoản, theo dõi hồ sơ các bé, duyệt xuất bản học liệu 5 chặng và giám sát vận hành.'}
        </p>
      </div>
      <div className="actions">
        <Link
          href={
            role === 'CONTENT_EDITOR'
              ? '/workspace/admin?tab=content'
              : role === 'AUDITOR'
                ? '/workspace/admin?tab=ops'
                : '/workspace/admin'
          }
          className="button-link"
          data-testid="home.admin-open-studio"
        >
          {role === 'CONTENT_EDITOR'
            ? 'Mở trình biên tập học liệu 5 chặng →'
            : 'Mở bảng quản trị hệ thống →'}
        </Link>
        <button type="button" className="secondary" onClick={onLogout}>
          Đăng xuất
        </button>
      </div>
    </section>
  );
}
