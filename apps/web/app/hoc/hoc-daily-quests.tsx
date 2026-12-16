'use client';

import React from 'react';
import Link from 'next/link';
import type { DailyPathResponseType } from '@speakup/contracts';
import { PopIcon } from '../_ui/icons';
import { formatPairGroupVi } from './hoc-preview-data';

export interface HocDailyQuestsProps {
  readonly dailyPath: DailyPathResponseType;
  readonly onStartLesson: (unitId?: string) => void;
}

export function HocDailyQuests({ dailyPath, onStartLesson }: HocDailyQuestsProps) {
  const reviewUnit =
    dailyPath.units.find(u => u.unlocked && u.masteryLevel === 'NEEDS_REVIEW') ??
    dailyPath.units.find(u => u.unlocked) ??
    null;
  const activeUnit =
    dailyPath.units.find(u => u.unitId === dailyPath.todayLesson.unitId) ??
    dailyPath.units[0] ??
    null;
  const focusLabel = formatPairGroupVi(
    activeUnit?.pairGroup ?? dailyPath.todayLesson.turns[0]?.exercise.phonologicalPair ?? 'l/n',
  );

  return (
    <section
      className="hoc-daily-quests"
      aria-label="3 Nhiệm vụ nhỏ hôm nay"
      data-testid="hoc.daily-quests"
    >
      <div className="hoc-quests-head">
        <strong className="hoc-quests-title">3 Nhiệm vụ nhỏ hôm nay</strong>
        <span className="hoc-unit-pair-pill" data-testid="hoc.quest.focus-badge">
          Trọng tâm: {focusLabel}
        </span>
      </div>

      <div className="hoc-quests-grid">
        <div className="hoc-quest-item" data-testid="hoc.quest.card.daily">
          <div className="hoc-quest-top">
            <span className="hoc-habit-icon hoc-habit-icon-teal" aria-hidden="true">
              <PopIcon name="mic" size={18} />
            </span>
            <div className="hoc-habit-copy">
              <strong>Cất lời hôm nay</strong>
              <small>
                {dailyPath.goalMet
                  ? 'Đã tròn lộ trình ngày'
                  : `${dailyPath.todayMinutes} / ${dailyPath.dailyGoalMinutes} phút`}
              </small>
            </div>
          </div>
          <button
            type="button"
            className="hoc-btn hoc-btn-secondary"
            onClick={() => onStartLesson(dailyPath.todayLesson.unitId)}
            data-testid="hoc.quest.daily-lesson"
          >
            <PopIcon name={dailyPath.goalMet ? 'check' : 'play'} size={16} />
            <span>{dailyPath.goalMet ? 'Luyện thêm' : 'Mở bài hôm nay'}</span>
          </button>
        </div>

        <div className="hoc-quest-item" data-testid="hoc.quest.card.review">
          <div className="hoc-quest-top">
            <span className="hoc-habit-icon hoc-habit-icon-sun" aria-hidden="true">
              <PopIcon name="layers" size={18} />
            </span>
            <div className="hoc-habit-copy">
              <strong>Giỏ thẻ nhớ lâu</strong>
              <small>
                {dailyPath.dueReviewCount > 0
                  ? `${dailyPath.dueReviewCount} thẻ hẹn ôn`
                  : 'Nhớ từ thật lâu'}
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
            <PopIcon name="refresh" size={16} />
            <span>Ôn lại từ quen</span>
          </button>
        </div>

        <div className="hoc-quest-item" data-testid="hoc.quest.card.word-rain">
          <div className="hoc-quest-top">
            <span className="hoc-habit-icon hoc-habit-icon-sun" aria-hidden="true">
              <PopIcon name="star" size={18} />
            </span>
            <div className="hoc-habit-copy">
              <strong>Trò chơi giọng nói</strong>
              <small>Mưa chữ &amp; Nón Lá Nhảy</small>
            </div>
          </div>
          <div className="hoc-quest-actions">
            <Link
              href="/mua-chu"
              className="hoc-btn hoc-btn-secondary"
              data-testid="hoc.quest.word-rain"
            >
              <PopIcon name="gamepad" size={16} />
              <span>Mưa chữ</span>
            </Link>
            <Link
              href="/non-la-jump"
              className="hoc-btn hoc-btn-secondary"
              data-testid="hoc.quest.nonla-jump"
            >
              <PopIcon name="rocket" size={16} />
              <span>Nón Lá Nhảy</span>
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
