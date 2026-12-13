'use client';

import React from 'react';
import type { LearnerProfileType } from '@speakup/contracts';
import { PopIcon } from '../_ui/icons';
import {
  DAILY_GOAL_MINUTE_OPTIONS,
  LEARNER_PROFILE_OPTIONS,
  type GuardianChildProfile,
} from './guardian-overview-helpers';

export interface GuardianProfileCardProps {
  activeChild: GuardianChildProfile | null;
  childrenList: GuardianChildProfile[];
  draftLearnerProfile: LearnerProfileType;
  draftGoalMinutes: number;
  showEthnicCardManual: boolean;
  newNickname: string;
  newAgeBand: '4-6' | '7-8';
  busy: boolean;
  onSelectChild: (nextId: string) => void;
  onChangeLearnerProfile: (next: LearnerProfileType) => void;
  onChangeGoalMinutes: (mins: number) => void;
  onToggleEthnicCardManual: () => void;
  onSaveProfile: (event: React.FormEvent) => void;
  onChangeNewNickname: (val: string) => void;
  onChangeNewAgeBand: (val: '4-6' | '7-8') => void;
  onCreateChild: (event: React.FormEvent) => void;
}

export function GuardianProfileCard({
  activeChild,
  childrenList,
  draftLearnerProfile,
  draftGoalMinutes,
  showEthnicCardManual,
  newNickname,
  newAgeBand,
  busy,
  onSelectChild,
  onChangeLearnerProfile,
  onChangeGoalMinutes,
  onToggleEthnicCardManual,
  onSaveProfile,
  onChangeNewNickname,
  onChangeNewAgeBand,
  onCreateChild,
}: GuardianProfileCardProps) {
  return (
    <section
      className="ph-card ph-no-print"
      aria-labelledby="ph-profile-heading"
      data-testid="phu-huynh.profile-card"
    >
      <div className="ph-section-head">
        <div>
          <p className="ph-eyebrow">HỒ SƠ BÉ &amp; CHẾ ĐỘ LUYỆN NÓI</p>
          <h1 id="ph-profile-heading" className="ph-title">
            {activeChild
              ? `Đồng hành cùng ${activeChild.nickname} (${activeChild.ageBand} tuổi)`
              : 'Thiết lập hồ sơ luyện nói cho bé'}
          </h1>
        </div>
        {draftLearnerProfile !== 'ETHNIC_MINORITY' && (
          <button
            type="button"
            className="ph-btn ph-btn-secondary"
            aria-pressed={showEthnicCardManual}
            onClick={onToggleEthnicCardManual}
            data-testid="phu-huynh.toggle-ethnic-split"
          >
            <PopIcon name="layers" size={16} />
            <span>
              {showEthnicCardManual
                ? 'Ẩn bảng tách Thanh điệu & Âm cuối'
                : 'Xem tách riêng Thanh điệu & Âm cuối'}
            </span>
          </button>
        )}
      </div>

      <form className="ph-profile-grid" onSubmit={onSaveProfile}>
        <label className="ph-field">
          <span>Chọn hồ sơ của con</span>
          <select
            className="ph-select"
            value={activeChild?.id ?? ''}
            onChange={e => onSelectChild(e.target.value)}
            data-testid="phu-huynh.child-select"
          >
            {childrenList.length === 0 ? (
              <option value="">Chưa có hồ sơ — tạo mới bên dưới</option>
            ) : (
              childrenList.map(child => (
                <option key={child.id} value={child.id}>
                  {child.nickname} ({child.ageBand} tuổi)
                </option>
              ))
            )}
          </select>
        </label>

        <label className="ph-field">
          <span>Chế độ học</span>
          <select
            className="ph-select"
            value={draftLearnerProfile}
            onChange={e => onChangeLearnerProfile(e.target.value as LearnerProfileType)}
            data-testid="phu-huynh.learner-profile-select"
          >
            {LEARNER_PROFILE_OPTIONS.map(opt => (
              <option key={opt.value} value={opt.value}>
                {opt.description}
              </option>
            ))}
          </select>
        </label>

        <div className="ph-field">
          <span>Mục tiêu mỗi ngày</span>
          <div className="ph-goal-pills" role="group" aria-label="Mục tiêu mỗi ngày">
            {DAILY_GOAL_MINUTE_OPTIONS.map(mins => (
              <button
                key={mins}
                type="button"
                className={
                  draftGoalMinutes === mins ? 'ph-goal-pill ph-goal-pill-active' : 'ph-goal-pill'
                }
                aria-pressed={draftGoalMinutes === mins}
                onClick={() => onChangeGoalMinutes(mins)}
                data-testid={`phu-huynh.goal-${mins}`}
              >
                {mins} phút
              </button>
            ))}
          </div>
        </div>

        <div className="ph-field">
          <span>Đồng bộ lộ trình hằng ngày</span>
          <button
            type="submit"
            className="ph-btn ph-btn-primary"
            disabled={busy || !activeChild}
            data-testid="phu-huynh.save-profile-btn"
          >
            <PopIcon name="check" size={16} />
            <span>{busy ? 'Đang lưu…' : 'Lưu chế độ & mục tiêu'}</span>
          </button>
        </div>
      </form>

      <details className="ph-create-drawer">
        <summary className="ph-create-summary">
          <PopIcon name="users" size={16} />
          <span>Thêm hồ sơ bé mới</span>
        </summary>
        <form className="ph-create-form" onSubmit={onCreateChild}>
          <input
            type="text"
            className="ph-input"
            placeholder="Tên gọi ở nhà (ví dụ: Bé Bông)"
            value={newNickname}
            maxLength={40}
            onChange={e => onChangeNewNickname(e.target.value)}
            aria-label="Tên gọi ở nhà của bé"
            data-testid="phu-huynh.create-child-nickname"
          />
          <select
            className="ph-select"
            value={newAgeBand}
            onChange={e => onChangeNewAgeBand(e.target.value as '4-6' | '7-8')}
            aria-label="Độ tuổi của bé"
            data-testid="phu-huynh.create-child-age"
          >
            <option value="4-6">4 - 6 tuổi (Mầm non)</option>
            <option value="7-8">7 - 8 tuổi (Tiểu học đầu cấp)</option>
          </select>
          <button
            type="submit"
            className="ph-btn ph-btn-secondary"
            disabled={busy || !newNickname.trim()}
            data-testid="phu-huynh.create-child-submit"
          >
            <PopIcon name="sparkles" size={16} />
            <span>Tạo hồ sơ bé</span>
          </button>
        </form>
      </details>
    </section>
  );
}
