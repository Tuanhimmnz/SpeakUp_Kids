'use client';

import React from 'react';
import Link from 'next/link';
import type { DailyPathResponseType } from '@speakup/contracts';
import { PopIcon } from '../_ui/icons';

export interface HocDailyQuestsProps {
  readonly dailyPath: DailyPathResponseType;
  readonly onStartLesson: (unitId?: string) => void;
}

export function HocDailyQuests({ dailyPath, onStartLesson }: HocDailyQuestsProps) {
  const reviewUnit =
    dailyPath.units.find(u => u.unlocked && u.masteryLevel === 'NEEDS_REVIEW') ??
    dailyPath.units.find(u => u.unlocked) ??
    null;

  return (
    <section
      className="hoc-daily-quests"
      aria-label="3 Nhiệm vụ nhỏ hôm nay"
      data-testid="hoc.daily-quests"
    >
      <div className="hoc-quests-head">
        <span className="hoc-kicker-tag">NHỊP THÓI QUEN MỖI NGÀY</span>
        <strong className="hoc-quests-title">3 Nhiệm vụ nhỏ hôm nay</strong>
      </div>

      <div className="hoc-quests-grid">
        <article className="hoc-quest-item" data-testid="hoc.quest.card.daily">
          <div className="hoc-quest-top">
            <span className="hoc-habit-icon hoc-habit-icon-teal" aria-hidden="true">
              <PopIcon name="mic" size={20} />
            </span>
            <div className="hoc-habit-copy">
              <strong>Cất lời hôm nay</strong>
              <small>
                {dailyPath.goalMet
                  ? 'Đã hoàn thành lộ trình ngày!'
                  : `${dailyPath.todayMinutes} / ${dailyPath.dailyGoalMinutes} phút lộ trình ngày`}
              </small>
            </div>
          </div>
          <button
            type="button"
            className="hoc-btn hoc-btn-primary"
            onClick={() => onStartLesson(dailyPath.todayLesson.unitId)}
            data-testid="hoc.quest.daily-lesson"
          >
            <PopIcon name={dailyPath.goalMet ? 'check' : 'play'} size={18} />
            <span>{dailyPath.goalMet ? 'Luyện thêm lượt mới' : 'Mở bài hôm nay'}</span>
          </button>
        </article>

        <article className="hoc-quest-item" data-testid="hoc.quest.card.review">
          <div className="hoc-quest-top">
            <span className="hoc-habit-icon hoc-habit-icon-sun" aria-hidden="true">
              <PopIcon name="layers" size={20} />
            </span>
            <div className="hoc-habit-copy">
              <strong>Giỏ thẻ nhớ lâu</strong>
              <small>
                {dailyPath.dueReviewCount > 0
                  ? `${dailyPath.dueReviewCount} thẻ đến hạn ôn nhẹ nhàng`
                  : 'Ôn lại từ quen để nhớ thật lâu'}
              </small>
            </div>
          </div>
          <button
            type="button"
            className="hoc-btn hoc-btn-secondary"
            onClick={() =>
              onStartLesson(reviewUnit?.unitId ?? dailyPath.todayLesson.unitId)
            }
            data-testid="hoc.quest.review-basket"
          >
            <PopIcon name="refresh" size={18} />
            <span>Ôn lại từ quen</span>
          </button>
        </article>

        <article className="hoc-quest-item" data-testid="hoc.quest.card.word-rain">
          <div className="hoc-quest-top">
            <span className="hoc-habit-icon hoc-habit-icon-sun" aria-hidden="true">
              <PopIcon name="star" size={20} />
            </span>
            <div className="hoc-habit-copy">
              <strong>Hứng sao Mưa chữ</strong>
              <small>Đọc to từ đang rơi và gom sao vàng 90 giây</small>
            </div>
          </div>
          <Link
            href="/mua-chu"
            className="hoc-btn hoc-btn-accent"
            data-testid="hoc.quest.word-rain"
          >
            <PopIcon name="gamepad" size={18} />
            <span>Mở Mưa chữ</span>
          </Link>
        </article>
      </div>
    </section>
  );
}
