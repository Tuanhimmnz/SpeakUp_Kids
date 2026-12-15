'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import type { DailyPathResponseType } from '@speakup/contracts';
import { PopIcon } from '../_ui/icons';
import { MascotChichSvg } from '../_ui/mascot-chich-svg';
import {
  getEthnicRegionalNote,
  setEthnicRegionalNote,
  subscribeMemorySession,
  type EthnicRegionalNoteId,
} from '../_ui/session-store';
import { ETHNIC_L1_REGIONAL_PRESETS } from './ethnic-l1-regional-notes';
import { MASTERY_LABELS_VI } from './hoc-preview-data';

export interface HocHabitHeroProps {
  readonly dailyPath: DailyPathResponseType;
  readonly childNickname?: string;
  readonly onStartLesson: (unitId?: string) => void;
}

export function HocHabitHero({
  dailyPath,
  childNickname,
  onStartLesson,
}: HocHabitHeroProps) {
  const [regionalNote, setRegionalNote] = useState<EthnicRegionalNoteId>(() =>
    getEthnicRegionalNote(),
  );

  useEffect(() => {
    return subscribeMemorySession(() => {
      setRegionalNote(getEthnicRegionalNote());
    });
  }, []);

  const safeGoal = Math.max(1, dailyPath.dailyGoalMinutes);
  const clampedRatio = Math.min(1, Math.max(0, dailyPath.todayMinutes / safeGoal));
  const ringRadius = 24;
  const ringCircumference = Number((2 * Math.PI * ringRadius).toFixed(2));
  const ringOffset = Number((ringCircumference * (1 - clampedRatio)).toFixed(2));
  const isEthnic = dailyPath.learnerProfile === 'ETHNIC_MINORITY';

  return (
    <div className="hoc-habit-hero">
      <section
        className="hoc-habit-bar"
        aria-label="Thói quen luyện nói hằng ngày"
        data-testid="hoc.habit-bar"
      >
        <div className="hoc-habit-metric" data-testid="hoc.habit.goal-ring">
          <svg
            viewBox="0 0 60 60"
            width="60"
            height="60"
            className="hoc-goal-ring-svg"
            role="img"
            aria-label={`Vòng mục tiêu ngày: ${dailyPath.todayMinutes} trên ${dailyPath.dailyGoalMinutes} phút`}
          >
            <circle
              cx="30"
              cy="30"
              r={ringRadius}
              fill="none"
              stroke="var(--border)"
              strokeWidth="6"
            />
            <circle
              cx="30"
              cy="30"
              r={ringRadius}
              fill="none"
              stroke={dailyPath.goalMet ? '#10b981' : '#0f766e'}
              strokeWidth="6"
              strokeLinecap="round"
              strokeDasharray={ringCircumference}
              strokeDashoffset={ringOffset}
              transform="rotate(-90 30 30)"
            />
          </svg>
          <div className="hoc-habit-copy">
            <span className="hoc-habit-label">Vòng mục tiêu ngày</span>
            <strong>
              {dailyPath.todayMinutes} / {dailyPath.dailyGoalMinutes} phút
            </strong>
            <small>
              {dailyPath.goalMet ? 'Đã tròn mục tiêu hôm nay!' : `${dailyPath.todayXp} XP hôm nay`}
            </small>
          </div>
        </div>

        <div className="hoc-habit-metric" data-testid="hoc.habit.streak">
          <span className="hoc-habit-icon hoc-habit-icon-sun" aria-hidden="true">
            <PopIcon name="sun" size={22} />
          </span>
          <div className="hoc-habit-copy">
            <span className="hoc-habit-label">Chuỗi ngày</span>
            <strong>{dailyPath.streakDays} ngày liên tiếp</strong>
            <small data-testid="hoc.habit.freeze-shield">
              Lá chắn nghỉ 1 ngày/tuần: còn {dailyPath.streakFreezes} lá chắn
              {dailyPath.freezeUsedRecently ? ' (đã bảo vệ tuần này)' : ''}
            </small>
          </div>
        </div>

        <div className="hoc-habit-metric" data-testid="hoc.habit.due-reviews">
          <span className="hoc-habit-icon hoc-habit-icon-teal" aria-hidden="true">
            <PopIcon name="layers" size={22} />
          </span>
          <div className="hoc-habit-copy">
            <span className="hoc-habit-label">Giỏ thẻ nhớ lâu</span>
            <strong>{dailyPath.dueReviewCount} thẻ đến hạn ôn</strong>
            <small>Ôn lại từ quen nhẹ nhàng mỗi ngày</small>
          </div>
        </div>

        <Link
          href="/mua-chu"
          className="hoc-btn hoc-btn-accent hoc-word-rain-cta"
          data-testid="hoc.habit.word-rain-link"
        >
          <PopIcon name="gamepad" size={20} />
          <span>Chơi Mưa chữ</span>
        </Link>
      </section>

      <section
        className="hoc-mascot-guide"
        aria-label="Chim Chích dẫn đường bài học hôm nay"
        data-testid="hoc.mascot-guide"
      >
        <div className="hoc-mascot-intro">
          <MascotChichSvg state={dailyPath.goalMet ? 'happy' : 'hello'} size={58} />
          <div className="hoc-mascot-text">
            <div className="hoc-profile-tags">
              <span className="hoc-kicker-tag">
                {childNickname ? `Cùng ${childNickname} mở bài hôm nay` : 'Bài luyện nói hôm nay'}
              </span>
              {isEthnic && (
                <span className="hoc-ethnic-priority-pill" data-testid="hoc.profile.ethnic-badge">
                  Tăng cường Tiếng Việt · Ưu tiên 6 Thanh điệu &amp; Âm cuối · Nghe chọn 0,8×
                </span>
              )}
            </div>
            <h2>{dailyPath.todayLesson.lessonTitle}</h2>
            <p>
              Chim Chích đã chuẩn bị {dailyPath.todayLesson.turns.length} lượt ngắn vui vẻ cho bé!
            </p>
            {isEthnic && (
              <div className="hoc-ethnic-summary-row">
                {dailyPath.ethnicMinorityBreakdown && (
                  <div className="hoc-ethnic-summary-row" data-testid="hoc.ethnic.domain-summary">
                    <span className="hoc-domain-pill">
                      6 Thanh điệu: {MASTERY_LABELS_VI[dailyPath.ethnicMinorityBreakdown.toneMastery]}
                    </span>
                    <span className="hoc-domain-pill">
                      Âm cuối: {MASTERY_LABELS_VI[dailyPath.ethnicMinorityBreakdown.finalConsonantMastery]}
                    </span>
                  </div>
                )}
                <label className="hoc-child-picker-label">
                  <span>Gợi ý vùng miền:</span>
                  <select
                    className="hoc-child-select"
                    value={regionalNote}
                    onChange={ev => {
                      const next = ev.target.value as EthnicRegionalNoteId;
                      setEthnicRegionalNote(next);
                      setRegionalNote(next);
                    }}
                    aria-label="Chọn nhóm gợi ý tiếng mẹ đẻ vùng cao"
                    data-testid="hoc.ethnic.l1-select"
                  >
                    {ETHNIC_L1_REGIONAL_PRESETS.map(preset => (
                      <option key={preset.id} value={preset.id}>
                        {preset.labelVi}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
          </div>
        </div>

        <button
          type="button"
          className="hoc-btn hoc-btn-primary hoc-start-hero-btn"
          onClick={() => onStartLesson(dailyPath.todayLesson.unitId)}
          data-testid="hoc.start-today-lesson"
        >
          <PopIcon name="play" size={20} />
          <span>Bắt đầu bài học hôm nay</span>
        </button>
      </section>
    </div>
  );
}
