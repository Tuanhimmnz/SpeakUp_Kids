'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import type {
  DailyMasteryLevelType,
  DailyPathResponseType,
  DailyPathUnitType,
} from '@speakup/contracts';
import { PopIcon } from '../_ui/icons';
import { MascotChichSvg } from '../_ui/mascot-chich-svg';
import {
  getEthnicRegionalNote,
  setEthnicRegionalNote,
  subscribeMemorySession,
  type EthnicRegionalNoteId,
} from '../_ui/session-store';
import { ETHNIC_L1_REGIONAL_PRESETS } from './ethnic-l1-regional-notes';
import { HocDailyQuests } from './hoc-daily-quests';
import { MASTERY_LABELS_VI } from './hoc-preview-data';

const MASTERY_BADGE_CLASSES: Readonly<Record<DailyMasteryLevelType, string>> = {
  UNEXPLORED: 'hoc-mastery-badge hoc-mastery-unexplored',
  GROWING: 'hoc-mastery-badge hoc-mastery-growing',
  NEEDS_REVIEW: 'hoc-mastery-badge hoc-mastery-review',
  STEADY: 'hoc-mastery-badge hoc-mastery-steady',
};

const NODE_OFFSETS = [
  'hoc-node-row hoc-node-center',
  'hoc-node-row hoc-node-left',
  'hoc-node-row hoc-node-center',
  'hoc-node-row hoc-node-right',
  'hoc-node-row hoc-node-center',
] as const;

const PAIR_GROUP_LABELS_VI: Readonly<Record<string, string>> = {
  tone: 'Thanh điệu', 'tones-6': '6 Thanh điệu', 'hỏi/ngã': 'Thanh hỏi / ngã', 'sắc/huyền': 'Thanh sắc / huyền',
  final_coda: 'Âm cuối', coda: 'Âm cuối', 'l/n': 'Cặp L / N', 's/x': 'Cặp S / X', 'tr/ch': 'Cặp TR / CH',
  'r/d/gi': 'Cặp R / D / GI', 'n/ng': 'Âm cuối -N / -NG', 't/c': 'Âm cuối -T / -C', 'm/p': 'Âm cuối -M / -P',
};

function formatPairGroupVi(pairGroup: string): string {
  const key = pairGroup.trim().toLocaleLowerCase('vi-VN');
  return PAIR_GROUP_LABELS_VI[key] ?? pairGroup.replace(/_/g, ' ').toLocaleUpperCase('vi-VN');
}

function getEthnicPriorityRank(unit: DailyPathUnitType): number {
  const pg = unit.pairGroup.trim().toLocaleLowerCase('vi-VN');
  const titleLower = unit.title.toLocaleLowerCase('vi-VN');
  if (pg === 'tone' || pg === 'tones-6' || pg === 'hỏi/ngã' || titleLower.includes('thanh điệu')) return 0;
  if (pg.includes('final_coda') || pg.includes('n/ng') || pg.includes('t/c') || pg.includes('m/p') || titleLower.includes('âm cuối')) return 1;
  return 2;
}

export function orderUnitsForLearnerProfile(
  units: readonly DailyPathUnitType[],
  learnerProfile: DailyPathResponseType['learnerProfile'],
): DailyPathUnitType[] {
  if (learnerProfile !== 'ETHNIC_MINORITY') {
    return [...units];
  }
  return [...units]
    .map((unit, idx) => ({ unit, idx, rank: getEthnicPriorityRank(unit) }))
    .sort((a, b) => a.rank - b.rank || a.idx - b.idx)
    .map(entry => entry.unit);
}

export interface DailyPathMapProps {
  readonly dailyPath: DailyPathResponseType;
  readonly childNickname?: string;
  readonly onStartLesson: (unitId?: string) => void;
}

export function DailyPathMap({
  dailyPath,
  childNickname,
  onStartLesson,
}: DailyPathMapProps) {
  const [regionalNote, setRegionalNote] = useState<EthnicRegionalNoteId>(() =>
    getEthnicRegionalNote(),
  );

  useEffect(() => {
    return subscribeMemorySession(() => {
      setRegionalNote(getEthnicRegionalNote());
    });
  }, []);

  const orderedUnits = useMemo(
    () => orderUnitsForLearnerProfile(dailyPath.units, dailyPath.learnerProfile),
    [dailyPath.learnerProfile, dailyPath.units],
  );

  const safeGoal = Math.max(1, dailyPath.dailyGoalMinutes);
  const clampedRatio = Math.min(1, Math.max(0, dailyPath.todayMinutes / safeGoal));
  const ringRadius = 24;
  const ringCircumference = Number((2 * Math.PI * ringRadius).toFixed(2));
  const ringOffset = Number((ringCircumference * (1 - clampedRatio)).toFixed(2));
  const isEthnic = dailyPath.learnerProfile === 'ETHNIC_MINORITY';

  return (
    <div className="hoc-map-shell" data-testid="hoc.map.root">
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
            <circle cx="30" cy="30" r={ringRadius} fill="none" stroke="var(--border)" strokeWidth="6" />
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

      <HocDailyQuests dailyPath={dailyPath} onStartLesson={onStartLesson} />

      <section
        className="hoc-mascot-guide"
        aria-label="Chim Chích dẫn đường bài học hôm nay"
        data-testid="hoc.mascot-guide"
      >
        <div className="hoc-mascot-intro">
          <MascotChichSvg state={dailyPath.goalMet ? 'happy' : 'hello'} size={68} />
          <div className="hoc-mascot-text">
            <div className="hoc-profile-tags">
              <span className="hoc-kicker-tag">
                {childNickname ? `Lộ trình của ${childNickname}` : 'Lộ trình luyện nói mỗi ngày'}
              </span>
              {isEthnic && (
                <span className="hoc-ethnic-priority-pill" data-testid="hoc.profile.ethnic-badge">
                  Tăng cường Tiếng Việt · Ưu tiên 6 Thanh điệu &amp; Âm cuối · Nghe chọn trước 0,8×
                </span>
              )}
            </div>
            <h2>{dailyPath.todayLesson.lessonTitle}</h2>
            <p>
              Bài hôm nay gồm {dailyPath.todayLesson.turns.length} lượt kết hợp bài mới, từ trong
              Giỏ thẻ nhớ lâu và nhóm âm trọng tâm.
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

      <section
        className="hoc-winding-map"
        aria-label="Bản đồ các chặng âm vị tiếng Việt"
        data-testid="hoc.winding-map"
      >
        {orderedUnits.map((unit, unitIndex) => {
          const isTodayUnit = unit.unitId === dailyPath.todayLesson.unitId;
          const totalNodes = Math.max(1, Math.min(7, unit.lessonsTotal));

          return (
            <article
              key={unit.unitId}
              className={
                isTodayUnit
                  ? 'hoc-unit-section hoc-unit-active'
                  : unit.unlocked
                    ? 'hoc-unit-section'
                    : 'hoc-unit-section hoc-unit-locked'
              }
              data-testid={`hoc.unit.${unit.unitId}`}
            >
              <header className="hoc-unit-banner">
                <div className="hoc-unit-title-group">
                  <div className="hoc-unit-meta-row">
                    <span className="hoc-unit-step-pill">Chặng {unitIndex + 1}</span>
                    <span className="hoc-unit-pair-pill">{formatPairGroupVi(unit.pairGroup)}</span>
                    <span
                      className={MASTERY_BADGE_CLASSES[unit.masteryLevel]}
                      data-testid={`hoc.unit.badge.${unit.unitId}`}
                    >
                      {MASTERY_LABELS_VI[unit.masteryLevel]}
                    </span>
                  </div>
                  <h3>{unit.title}</h3>
                  <p>{unit.subtitle}</p>
                </div>

                <div className="hoc-unit-action-col">
                  <span className="hoc-unit-count-text">
                    {unit.lessonsCompleted} / {unit.lessonsTotal} bài
                  </span>
                  <button
                    type="button"
                    className={unit.unlocked ? 'hoc-btn hoc-btn-primary' : 'hoc-btn hoc-btn-secondary'}
                    disabled={!unit.unlocked}
                    onClick={() => onStartLesson(unit.unitId)}
                    data-testid={`hoc.unit.start.${unit.unitId}`}
                  >
                    <PopIcon name={unit.unlocked ? 'sparkles' : 'lock'} size={18} />
                    <span>{unit.unlocked ? 'Vào luyện' : 'Chưa mở'}</span>
                  </button>
                </div>
              </header>

              {unit.unlocked && (
                <div className="hoc-nodes-trail" role="list" aria-label={`Các bước của ${unit.title}`}>
                  {Array.from({ length: totalNodes }, (_, nodeIdx) => {
                    const isDone = nodeIdx < unit.lessonsCompleted;
                    const isCurrent = unit.unlocked && nodeIdx === unit.lessonsCompleted;
                    const offsetIdx = nodeIdx - Math.floor(nodeIdx / NODE_OFFSETS.length) * NODE_OFFSETS.length;
                    const rowClass = NODE_OFFSETS[offsetIdx]!;
                    const nodeStateClass = isDone
                      ? 'hoc-path-node hoc-node-done'
                      : isCurrent
                        ? 'hoc-path-node hoc-node-current'
                        : 'hoc-path-node hoc-node-pending';

                    return (
                      <div key={`${unit.unitId}-node-${nodeIdx}`} className={rowClass} role="listitem">
                        <button
                          type="button"
                          className={nodeStateClass}
                          disabled={!unit.unlocked}
                          aria-label={`${unit.title} — Bài ${nodeIdx + 1}: ${
                            isDone ? 'Đã hoàn thành' : isCurrent ? 'Đang mở hôm nay' : 'Sắp tới'
                          }`}
                          onClick={() => onStartLesson(unit.unitId)}
                          data-testid={`hoc.node.${unit.unitId}.${nodeIdx + 1}`}
                        >
                          <PopIcon
                            name={isDone ? 'check' : isCurrent ? 'star' : 'play'}
                            size={22}
                          />
                          <span className="hoc-node-num">Bài {nodeIdx + 1}</span>
                        </button>
                        {isCurrent && isTodayUnit && (
                          <span className="hoc-node-mascot-spot" aria-hidden="true">
                            <MascotChichSvg state="listening" size={44} />
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </article>
          );
        })}
      </section>
    </div>
  );
}
