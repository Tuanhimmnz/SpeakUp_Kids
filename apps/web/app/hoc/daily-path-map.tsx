'use client';

import React, { useMemo } from 'react';
import type {
  DailyMasteryLevelType,
  DailyPathResponseType,
  DailyPathUnitType,
} from '@speakup/contracts';
import { PopIcon } from '../_ui/icons';
import { MascotChichSvg } from '../_ui/mascot-chich-svg';
import { HocDailyQuests } from './hoc-daily-quests';
import { HocHabitHero } from './hoc-habit-hero';
import { MASTERY_LABELS_VI, formatPairGroupVi } from './hoc-preview-data';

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

function getEthnicPriorityRank(unit: DailyPathUnitType): number {
  const pg = unit.pairGroup.trim().toLocaleLowerCase('vi-VN');
  const titleLower = unit.title.toLocaleLowerCase('vi-VN');
  if (pg === 'tone' || pg === 'tones-6' || pg === 'hỏi/ngã' || titleLower.includes('thanh điệu')) {
    return 0;
  }
  if (
    pg.includes('final_coda') ||
    pg.includes('n/ng') ||
    pg.includes('t/c') ||
    pg.includes('m/p') ||
    titleLower.includes('âm cuối')
  ) {
    return 1;
  }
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
  const orderedUnits = useMemo(
    () => orderUnitsForLearnerProfile(dailyPath.units, dailyPath.learnerProfile),
    [dailyPath.learnerProfile, dailyPath.units],
  );

  return (
    <div className="hoc-map-shell" data-testid="hoc.map.root">
      <HocHabitHero
        dailyPath={dailyPath}
        childNickname={childNickname}
        onStartLesson={onStartLesson}
      />

      <HocDailyQuests dailyPath={dailyPath} onStartLesson={onStartLesson} />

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
                    className={
                      unit.unlocked ? 'hoc-btn hoc-btn-primary' : 'hoc-btn hoc-btn-secondary'
                    }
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
                <div
                  className="hoc-nodes-trail"
                  role="list"
                  aria-label={`Các bước của ${unit.title}`}
                >
                  {Array.from({ length: totalNodes }, (_, nodeIdx) => {
                    const isDone = nodeIdx < unit.lessonsCompleted;
                    const isCurrent = unit.unlocked && nodeIdx === unit.lessonsCompleted;
                    const offsetIdx =
                      nodeIdx - Math.floor(nodeIdx / NODE_OFFSETS.length) * NODE_OFFSETS.length;
                    const rowClass = NODE_OFFSETS[offsetIdx]!;
                    const nodeStateClass = isDone
                      ? 'hoc-path-node hoc-node-done'
                      : isCurrent
                        ? 'hoc-path-node hoc-node-current'
                        : 'hoc-path-node hoc-node-pending';

                    return (
                      <div
                        key={`${unit.unitId}-node-${nodeIdx}`}
                        className={rowClass}
                        role="listitem"
                      >
                        <button
                          type="button"
                          className={nodeStateClass}
                          disabled={!unit.unlocked}
                          aria-label={`${unit.title} — Bài ${nodeIdx + 1}: ${
                            isDone
                              ? 'Đã hoàn thành'
                              : isCurrent
                                ? 'Đang mở hôm nay'
                                : 'Sắp tới'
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
