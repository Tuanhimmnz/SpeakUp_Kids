'use client';

import React from 'react';
import type { EthnicMinorityBreakdownType } from '@speakup/contracts';
import { PopIcon } from '../_ui/icons';
import {
  GUARDIAN_MASTERY_LABELS,
  GUARDIAN_MASTERY_LEGEND_ORDER,
  buildWeeklyHabitAndMemorySummary,
  formatGuardianMasteryLabel,
  normalizeMasteryKey,
  type CanonicalGuardianMasteryKey,
  type GuardianWeeklyHabitSummary,
  type PhonemeMasteryRowView,
  type SevenDayPracticeBar,
} from './guardian-overview-helpers';

export function masteryBadgeClass(key: CanonicalGuardianMasteryKey): string {
  if (key === 'STEADY') return 'ph-badge ph-badge-steady';
  if (key === 'GROWING') return 'ph-badge ph-badge-growing';
  if (key === 'NEEDS_REVIEW') return 'ph-badge ph-badge-review';
  return 'ph-badge ph-badge-unexplored';
}

export interface GuardianProgressSectionsProps {
  todayMinutes: number;
  dailyGoalMinutes: number;
  goalMet: boolean;
  streakDays: number;
  streakFreezes: number;
  dueReviewCount: number;
  sevenDayBars: SevenDayPracticeBar[];
  weeklyHabitSummary?: GuardianWeeklyHabitSummary;
  showEthnicSplit: boolean;
  ethnicBreakdown: EthnicMinorityBreakdownType;
  phonemeRows: PhonemeMasteryRowView[];
  pinnedPairs?: readonly string[];
  pinBusyGroup?: string | null;
  canPinPairs?: boolean;
  onTogglePinPair?: (group: string) => void;
}

export function GuardianProgressSections({
  todayMinutes, dailyGoalMinutes, goalMet,
  streakDays, streakFreezes, dueReviewCount,
  sevenDayBars, weeklyHabitSummary,
  showEthnicSplit, ethnicBreakdown, phonemeRows,
  pinnedPairs = [], pinBusyGroup = null, canPinPairs = true,
  onTogglePinPair,
}: GuardianProgressSectionsProps) {
  const ringCircumference = 301.6;
  const ringProgress = Math.min(1, todayMinutes / Math.max(1, dailyGoalMinutes));
  const ringDashOffset = Number((ringCircumference * (1 - ringProgress)).toFixed(2));
  const maxBarMinutes = Math.max(dailyGoalMinutes, ...sevenDayBars.map(b => b.minutes), 5);
  const toneMasteryKey = normalizeMasteryKey(ethnicBreakdown.toneMastery);
  const codaMasteryKey = normalizeMasteryKey(ethnicBreakdown.finalConsonantMastery);
  const habitSummary =
    weeklyHabitSummary ??
    buildWeeklyHabitAndMemorySummary({ sevenDayBars, phonemeRows, dueReviewCount, streakFreezes });

  return (
    <>
      <section
        className="ph-metrics-grid ph-no-print"
        aria-label="Tổng quan hằng ngày và biểu đồ 7 ngày"
        data-testid="phu-huynh.daily-overview"
      >
        <div className="ph-card ph-ring-card" data-testid="phu-huynh.goal-ring">
          <svg
            viewBox="0 0 120 120"
            width="112"
            height="112"
            className="ph-ring-svg"
            role="img"
            aria-label={`Mục tiêu hôm nay ${todayMinutes} trên ${dailyGoalMinutes} phút`}
          >
            <circle cx="60" cy="60" r="48" className="ph-ring-track" />
            <circle
              cx="60"
              cy="60"
              r="48"
              className="ph-ring-fill"
              strokeDasharray={ringCircumference}
              strokeDashoffset={ringDashOffset}
              transform="rotate(-90 60 60)"
            />
            <text x="60" y="57" textAnchor="middle" className="ph-stat-value">
              {todayMinutes}/{dailyGoalMinutes}
            </text>
            <text x="60" y="75" textAnchor="middle" className="ph-chart-label">
              phút
            </text>
          </svg>
          <div className="ph-ring-copy">
            <p className="ph-eyebrow">MỤC TIÊU HẰNG NGÀY</p>
            <strong>
              {todayMinutes} / {dailyGoalMinutes} phút hôm nay
            </strong>
            <span className="ph-subtitle">
              {goalMet
                ? 'Con đã hoàn thành mục tiêu luyện nói hôm nay.'
                : 'Duy trì đều đặn vài phút mỗi tối cùng con.'}
            </span>
          </div>
        </div>

        <div className="ph-stat-list">
          <div className="ph-card ph-stat-box" data-testid="phu-huynh.streak-card">
            <PopIcon name="award" size={20} />
            <strong className="ph-stat-value">{streakDays} ngày liên tiếp</strong>
            <span className="ph-stat-label">Lá chắn nghỉ hiện có: {streakFreezes}</span>
          </div>
          <div className="ph-card ph-stat-box" data-testid="phu-huynh.due-review-card">
            <PopIcon name="calendar" size={20} />
            <strong className="ph-stat-value">{dueReviewCount} thẻ cần ôn</strong>
            <span className="ph-stat-label">Ôn ngắt quãng nhẹ nhàng mỗi ngày</span>
          </div>
        </div>

        <div className="ph-card ph-chart-card" data-testid="phu-huynh.weekly-bar-chart">
          <p className="ph-eyebrow">BIỂU ĐỒ 7 NGÀY GẦN NHẤT (SỐ PHÚT LUYỆN)</p>
          <svg
            viewBox="0 0 420 156"
            width="420"
            height="156"
            className="ph-chart-svg"
            role="img"
            aria-label="Biểu đồ cột số phút luyện tập trong 7 ngày gần nhất"
          >
            {sevenDayBars.map((bar, idx) => {
              const x = 18 + idx * 57;
              const barHeight =
                bar.minutes > 0 ? Math.max(10, Math.round((bar.minutes / maxBarMinutes) * 92)) : 4;
              const y = 118 - barHeight;
              const isToday = idx === sevenDayBars.length - 1;
              return (
                <g key={bar.date}>
                  <text x={x + 18} y={y - 6} textAnchor="middle" className="ph-chart-label">
                    {bar.minutes}p
                  </text>
                  <rect
                    x={x}
                    y={y}
                    width="36"
                    height={barHeight}
                    rx="8"
                    className={isToday ? 'ph-chart-bar ph-chart-bar-today' : 'ph-chart-bar'}
                  />
                  <text x={x + 18} y="140" textAnchor="middle" className="ph-chart-label">
                    {bar.shortLabel}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </section>

      <section
        className="ph-card ph-no-print"
        aria-labelledby="ph-habit-heading"
        data-testid="phu-huynh.weekly-habit-summary"
      >
        <div className="ph-section-head">
          <div>
            <p className="ph-eyebrow">NHỊP THÓI QUEN BUỔI TỐI · KHÔNG CHẤM ĐIỂM PHẦN TRĂM</p>
            <h2 id="ph-habit-heading" className="ph-title">
              Nhịp đồng hành 7 ngày &amp; Giỏ thẻ nhớ lâu
            </h2>
          </div>
          <span className={masteryBadgeClass(habitSummary.rhythmTierKey)}>
            {habitSummary.rhythmLabelVi}
          </span>
        </div>
        <div className="ph-habit-grid">
          <article className="ph-habit-col">
            <div className="ph-phoneme-head">
              <strong>
                {habitSummary.activeDaysCount} / {habitSummary.totalWindowDays} ngày có luyện nói
              </strong>
              <span className="ph-phoneme-count">{habitSummary.weeklyMinutes} phút trong tuần</span>
            </div>
            <p className="ph-subtitle">{habitSummary.rhythmNoteVi}</p>
          </article>
          <article className="ph-habit-col">
            <div className="ph-phoneme-head">
              <strong>Giỏ thẻ nhớ lâu</strong>
              <span className="ph-phoneme-count">
                Đã vững {habitSummary.steadyGroupCount} nhóm · Đang luyện {habitSummary.growingGroupCount} nhóm
              </span>
            </div>
            <p className="ph-subtitle">{habitSummary.memoryBasketNoteVi}</p>
          </article>
        </div>
      </section>

      {showEthnicSplit && (
        <section
          className="ph-card ph-no-print"
          aria-labelledby="ph-ethnic-heading"
          data-testid="phu-huynh.ethnic-minority-split"
        >
          <div className="ph-section-head">
            <div>
              <p className="ph-eyebrow">TĂNG CƯỜNG TIẾNG VIỆT GIỌNG BẮC · TÁCH RIÊNG 2 TRỤC</p>
              <h2 id="ph-ethnic-heading" className="ph-title">
                Tiến độ Thanh điệu &amp; Tiến độ Âm cuối
              </h2>
            </div>
            <span className="ph-badge ph-badge-growing">Chế độ tăng cường tiếng Việt</span>
          </div>

          <div className="ph-ethnic-split-grid">
            <article className="ph-ethnic-col" data-testid="phu-huynh.tone-progress-card">
              <div className="ph-phoneme-head">
                <h3>Tiến độ Thanh điệu (6 thanh giọng Bắc)</h3>
                <span className={masteryBadgeClass(toneMasteryKey)}>
                  {formatGuardianMasteryLabel(toneMasteryKey)}
                </span>
              </div>
              <p className="ph-subtitle">
                Tập trung phân biệt đường nét cao độ 6 thanh chuẩn miền Bắc, đặc biệt cặp hỏi / ngã / nặng và sắc / huyền.
              </p>
              <div className="ph-tone-chips">
                {['Ngang', 'Huyền', 'Sắc', 'Hỏi', 'Ngã', 'Nặng'].map(toneName => (
                  <span key={toneName} className="ph-coda-chip">Thanh {toneName}</span>
                ))}
              </div>
              <span className="ph-phoneme-count">
                Đã vững {ethnicBreakdown.toneSteadyCount} mục từ thanh điệu
              </span>
            </article>

            <article className="ph-ethnic-col" data-testid="phu-huynh.final-consonant-progress-card">
              <div className="ph-phoneme-head">
                <h3>Tiến độ Âm cuối (-p, -t, -c, -ng, -nh)</h3>
                <span className={masteryBadgeClass(codaMasteryKey)}>
                  {formatGuardianMasteryLabel(codaMasteryKey)}
                </span>
              </div>
              <p className="ph-subtitle">
                Giữ trọn nhịp khép âm cuối từ, tránh lược bỏ âm tắc cuối (-p, -t, -c) hoặc lẫn âm mũi cuối (-n, -ng, -nh).
              </p>
              <div className="ph-tone-chips">
                {['-p', '-t', '-c', '-ng', '-nh'].map(coda => (
                  <span key={coda} className="ph-coda-chip">Âm cuối {coda}</span>
                ))}
              </div>
              <span className="ph-phoneme-count">
                Đã vững {ethnicBreakdown.finalConsonantSteadyCount} mục từ âm cuối
              </span>
            </article>
          </div>
        </section>
      )}

      <section
        className="ph-card ph-no-print"
        aria-labelledby="ph-phoneme-heading"
        data-testid="phu-huynh.phoneme-mastery-section"
      >
        <div className="ph-section-head">
          <div>
            <p className="ph-eyebrow">QUAN SÁT ĐỊNH TÍNH · KHÔNG CHẤM ĐIỂM PHẦN TRĂM</p>
            <h2 id="ph-phoneme-heading" className="ph-title">
              Tiến độ theo nhóm âm tiếng Việt (4 mức)
            </h2>
          </div>
          <div className="ph-legend-row" data-testid="phu-huynh.mastery-legend">
            {GUARDIAN_MASTERY_LEGEND_ORDER.map(levelKey => (
              <span key={levelKey} className={masteryBadgeClass(levelKey)}>
                {GUARDIAN_MASTERY_LABELS[levelKey]}
              </span>
            ))}
          </div>
        </div>

        <div className="ph-phoneme-grid">
          {phonemeRows.map(row => {
            const isPinned = pinnedPairs.includes(row.group);
            const isPinBusy = pinBusyGroup === row.group;
            return (
              <article
                key={row.group}
                className={isPinned ? 'ph-phoneme-card ph-phoneme-card-pinned' : 'ph-phoneme-card'}
                data-testid={`phu-huynh.phoneme-card.${row.group}`}
              >
                <div className="ph-phoneme-head">
                  <strong>{row.labelVi}</strong>
                  <span className={masteryBadgeClass(row.masteryKey)}>{row.masteryLabel}</span>
                </div>
                <span className="ph-phoneme-count">{row.turnNoteVi}</span>
                <p className="ph-phoneme-tip">{row.homeTipVi}</p>
                <div className="ph-phoneme-foot">
                  <button
                    type="button"
                    className={isPinned ? 'ph-btn ph-btn-pin-active' : 'ph-btn ph-btn-secondary'}
                    aria-pressed={isPinned}
                    disabled={!canPinPairs || isPinBusy}
                    onClick={() => onTogglePinPair?.(row.group)}
                    data-testid={`phu-huynh.pin-pair.${row.group}`}
                  >
                    <PopIcon name="target" size={16} />
                    <span>{isPinned ? 'Đang ghim' : 'Ghim trọng tâm'}</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </>
  );
}
