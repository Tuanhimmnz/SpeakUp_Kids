'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import type { DailyPathResponseType, DailyPathTurnType } from '@speakup/contracts';
import { resolveApiBaseUrl } from '../_ui/api-url';
import { PopIcon } from '../_ui/icons';
import { MascotChichSvg } from '../_ui/mascot-chich-svg';
import { Sticker } from '../_ui/pop-primitives';
import { MistakeRepairMiniRound } from './mistake-repair-round';

export interface LessonCelebrationCardProps {
  readonly dailyPath: DailyPathResponseType;
  readonly totalTurns: number;
  readonly correctTurns: number;
  readonly earnedXp: number;
  readonly liveStreakDays: number;
  readonly missedTurns?: readonly DailyPathTurnType[];
  readonly initialRepairActive?: boolean;
  readonly initialRepairCompleted?: boolean;
  readonly apiUrl?: string;
  readonly authToken?: string;
  readonly childId?: string;
  readonly consentActive?: boolean;
  readonly fetchImpl?: typeof fetch;
  readonly onRepairEarnedXp?: (xpDelta: number) => void;
  readonly onExitToMap: () => void;
}

export function LessonCelebrationCard({
  dailyPath,
  totalTurns,
  correctTurns,
  earnedXp,
  liveStreakDays,
  missedTurns = [],
  initialRepairActive = false,
  initialRepairCompleted = false,
  apiUrl,
  authToken = '',
  childId = '',
  consentActive = true,
  fetchImpl,
  onRepairEarnedXp,
  onExitToMap,
}: LessonCelebrationCardProps) {
  const [repairActive, setRepairActive] = useState(initialRepairActive);
  const [repairCompleted, setRepairCompleted] = useState(initialRepairCompleted);
  const [localBonusXp, setLocalBonusXp] = useState(0);

  const resolvedApiUrl = apiUrl ?? resolveApiBaseUrl(process.env.NEXT_PUBLIC_API_URL);
  const safeTotal = Math.max(1, totalTurns);
  const starsEarned =
    correctTurns * 3 >= safeTotal * 2 ? 3 : correctTurns * 3 >= safeTotal ? 2 : 1;
  const uniqueMissed = missedTurns.slice(0, 2);
  const displayXp = Math.max(0, earnedXp) + localBonusXp;
  const earnedFirstTryMastery =
    uniqueMissed.length === 0 && (totalTurns === 0 || correctTurns >= totalTurns);

  const handleEarnRepairXp = (delta: number) => {
    if (onRepairEarnedXp) {
      onRepairEarnedXp(delta);
    } else {
      setLocalBonusXp(prev => prev + delta);
    }
  };

  return (
    <section className="hoc-celebration-card" data-testid="hoc.lesson.celebration">
      <MascotChichSvg state="happy" size={76} />
      <h2>Hoan hô bé đã hoàn thành bài học hôm nay!</h2>
      <div
        className="hoc-stars-row"
        data-testid="hoc.celebration.stars"
        aria-label={`Đạt ${starsEarned} trên 3 ngôi sao`}
      >
        {[1, 2, 3].map(starIdx => (
          <span
            key={starIdx}
            className={starIdx <= starsEarned ? 'hoc-star-orb hoc-star-lit' : 'hoc-star-orb'}
          >
            <PopIcon name="star" size={28} />
          </span>
        ))}
      </div>

      <div className="hoc-celebration-stats">
        <div className="hoc-stat-pill" data-testid="hoc.celebration.xp">
          <PopIcon name="sparkles" size={18} />
          <strong>+{displayXp} sao thưởng</strong>
        </div>
        <div className="hoc-stat-pill" data-testid="hoc.celebration.streak">
          <PopIcon name="sun" size={18} />
          <strong>Chuỗi ngày: {liveStreakDays} ngày liên tiếp</strong>
        </div>
      </div>

      {earnedFirstTryMastery ? (
        <div
          className="hoc-first-try-banner"
          data-testid="hoc.celebration.first-try-mastery"
        >
          <PopIcon name="award" size={20} />
          <strong>Tròn vành rõ chữ ngay lượt đầu · Bé đọc vững cả bài!</strong>
        </div>
      ) : uniqueMissed.length > 0 && !repairCompleted ? (
        repairActive ? (
          <MistakeRepairMiniRound
            dailyPath={dailyPath}
            missedTurns={uniqueMissed}
            apiUrl={resolvedApiUrl}
            authToken={authToken}
            childId={childId}
            consentActive={consentActive}
            fetchImpl={fetchImpl}
            onRepairEarnedXp={handleEarnRepairXp}
            onRepairCompleted={() => {
              setRepairActive(false);
              setRepairCompleted(true);
            }}
            onSkipRepair={() => {
              setRepairActive(false);
              setRepairCompleted(true);
            }}
          />
        ) : (
          <div
            className="hoc-repair-invite-card"
            data-testid="hoc.celebration.mistake-repair-card"
          >
            <div className="hoc-prompt-copy">
              <strong>Ôn lại từ chưa tròn ({uniqueMissed.length} từ ngắn)</strong>
              <span className="hoc-articulatory-tip">
                Cùng nghe mẫu chậm 0,8× và đọc lại nhẹ nhàng:{' '}
                {uniqueMissed.map(t => t.exercise.targetText).join(' · ')}
              </span>
            </div>
            <button
              type="button"
              className="hoc-btn hoc-btn-accent hoc-word-rain-cta"
              onClick={() => setRepairActive(true)}
              data-testid="hoc.celebration.start-repair-btn"
            >
              <PopIcon name="refresh" size={18} />
              <span>Ôn nhanh từ chưa tròn (+5 sao thưởng)</span>
            </button>
          </div>
        )
      ) : repairCompleted ? (
        <div className="hoc-first-try-banner" data-testid="hoc.celebration.repair-done">
          <PopIcon name="check" size={20} />
          <strong>Đã hoàn thành vòng ôn nhanh từ chưa tròn!</strong>
        </div>
      ) : null}

      <div className="hoc-sticker-reward" data-testid="hoc.celebration.sticker">
        <Sticker seedKey={dailyPath.todayLesson.unitId} tone="sun">
          Nhãn dán Chặng: {dailyPath.todayLesson.lessonTitle}
        </Sticker>
      </div>

      <div className="hoc-celebration-actions">
        <button
          type="button"
          className="hoc-btn hoc-btn-primary"
          onClick={onExitToMap}
          data-testid="hoc.celebration.back-to-map"
        >
          <PopIcon name="map" size={18} />
          <span>Về lộ trình ngày</span>
        </button>
        <Link
          href="/mua-chu"
          className="hoc-btn hoc-btn-secondary"
          data-testid="hoc.celebration.play-word-rain"
        >
          <PopIcon name="gamepad" size={18} />
          <span>Chơi Mưa chữ</span>
        </Link>
      </div>
    </section>
  );
}
