'use client';

import React from 'react';
import Link from 'next/link';
import { PopIcon } from '../_ui/icons';
import { MascotChichSvg } from '../_ui/mascot-chich-svg';
import { formatFocusPairBadgeVi } from '../_ui/onboarding-wizard';
import {
  formatRoutineCountdown,
  type ChildExperienceTab,
  type HomeChild,
} from './home-types';

export function ChildToolbarAndRoutine({
  child,
  childViewMode,
  unlockedStickerCount,
  routineDurationMin,
  routineSecondsLeft,
  routineDoneOpen,
  parentToolsDetailsRef,
  onSelectChildViewMode,
  onToggleRoutineTimer,
  onSelectRoutineDuration,
  onRequestRoutineContinueGate,
}: {
  readonly child: HomeChild;
  readonly childViewMode: ChildExperienceTab;
  readonly unlockedStickerCount: number;
  readonly routineDurationMin: 5 | 10 | 15;
  readonly routineSecondsLeft: number | null;
  readonly routineDoneOpen: boolean;
  readonly parentToolsDetailsRef: React.RefObject<HTMLDetailsElement | null>;
  readonly onSelectChildViewMode: (mode: ChildExperienceTab) => void;
  readonly onToggleRoutineTimer: () => void;
  readonly onSelectRoutineDuration: (mins: 5 | 10 | 15) => void;
  readonly onRequestRoutineContinueGate: () => void;
}) {
  const closePopoverAndSetMode = (mode: ChildExperienceTab) => {
    onSelectChildViewMode(mode);
    if (parentToolsDetailsRef.current) {
      parentToolsDetailsRef.current.open = false;
    }
  };

  return (
    <>
      <div className="child-top-toolbar">
        <nav
          className="child-experience-dock child-bottom-tabbar"
          aria-label="Chọn góc hoạt động của bé"
          data-testid="child.experience.dock"
        >
          <button
            type="button"
            className={childViewMode === 'overview' ? 'child-dock-pill active' : 'child-dock-pill'}
            aria-pressed={childViewMode === 'overview'}
            onClick={() => onSelectChildViewMode('overview')}
            data-testid="child.dock.overview"
          >
            <PopIcon name="star" size={22} />
            <span>Hôm nay</span>
          </button>
          <Link
            href="/hoc"
            className="child-dock-pill"
            data-testid="child.dock.daily-path"
          >
            <PopIcon name="map" size={22} />
            <span>Lộ trình ngày</span>
          </Link>
          <button
            type="button"
            className={childViewMode === 'games' ? 'child-dock-pill active' : 'child-dock-pill'}
            aria-pressed={childViewMode === 'games'}
            onClick={() => onSelectChildViewMode('games')}
            data-testid="child.dock.games"
          >
            <PopIcon name="gamepad" size={22} />
            <span>Trò chơi</span>
          </button>
          <button
            type="button"
            className={childViewMode === 'adventure' ? 'child-dock-pill active' : 'child-dock-pill'}
            aria-pressed={childViewMode === 'adventure'}
            onClick={() => onSelectChildViewMode('adventure')}
            data-testid="child.dock.adventure"
          >
            <PopIcon name="compass" size={22} />
            <span>Bản đồ</span>
          </button>
          <button
            type="button"
            className={childViewMode === 'stickers' ? 'child-dock-pill active' : 'child-dock-pill'}
            aria-pressed={childViewMode === 'stickers'}
            aria-label={`Nhãn dán, đã mở ${unlockedStickerCount} trên 12`}
            onClick={() => onSelectChildViewMode('stickers')}
            data-testid="child.dock.stickers"
          >
            <PopIcon name="medal" size={22} />
            <span>Nhãn dán</span>
          </button>
        </nav>

        <div className="child-routine-bar">
          <span className="child-focus-pair-badge" data-testid="child.focus-pair.badge">
            <PopIcon name="target" size={15} />
            <span>{formatFocusPairBadgeVi(child.focusPhonemePairs)}</span>
          </span>

          <button
            type="button"
            className={
              routineSecondsLeft !== null && routineSecondsLeft > 0
                ? 'child-daily-routine-btn active'
                : 'child-daily-routine-btn'
            }
            data-testid="child.daily-routine.btn"
            onClick={onToggleRoutineTimer}
          >
            <PopIcon name="clock" size={16} />
            <span>
              {routineSecondsLeft !== null && routineSecondsLeft > 0
                ? `Bài hôm nay · ${formatRoutineCountdown(routineSecondsLeft)}`
                : `Bài hôm nay · ${routineDurationMin} phút`}
            </span>
          </button>

          <Link
            href="/mua-chu"
            className="child-daily-routine-btn"
            data-testid="child.dock.word-rain"
          >
            <PopIcon name="sparkles" size={16} />
            <span>Mưa chữ</span>
          </Link>

          <details ref={parentToolsDetailsRef} className="child-parent-tools-menu">
            <summary className="child-parent-tools-summary">
              <PopIcon name="sliders" size={16} />
              <span>Góc bố mẹ</span>
            </summary>
            <div className="child-parent-tools-popover">
              <div
                className="child-parent-tools-group"
                role="group"
                aria-label="Chế độ mở rộng cho bố mẹ"
              >
                <button
                  type="button"
                  className={
                    childViewMode === 'focus'
                      ? 'child-parent-tool-btn active'
                      : 'child-parent-tool-btn'
                  }
                  aria-pressed={childViewMode === 'focus'}
                  onClick={() => closePopoverAndSetMode('focus')}
                  data-testid="child.dock.focus"
                >
                  <PopIcon name="target" size={16} />
                  <span>Tập trung</span>
                </button>
                <button
                  type="button"
                  className={
                    childViewMode === 'plan'
                      ? 'child-parent-tool-btn active'
                      : 'child-parent-tool-btn'
                  }
                  aria-pressed={childViewMode === 'plan'}
                  onClick={() => closePopoverAndSetMode('plan')}
                  data-testid="child.dock.plan"
                >
                  <PopIcon name="clipboard" size={16} />
                  <span>Kế hoạch</span>
                </button>
                <button
                  type="button"
                  className={
                    childViewMode === 'catalog'
                      ? 'child-parent-tool-btn active'
                      : 'child-parent-tool-btn'
                  }
                  aria-pressed={childViewMode === 'catalog'}
                  onClick={() => closePopoverAndSetMode('catalog')}
                  data-testid="child.dock.catalog"
                >
                  <PopIcon name="book" size={16} />
                  <span>Kho mẫu</span>
                </button>
              </div>

              <div
                className="child-routine-duration-row"
                role="group"
                aria-label="Thời lượng bài hôm nay"
              >
                {([5, 10, 15] as const).map(mins => (
                  <button
                    key={mins}
                    type="button"
                    className={
                      routineDurationMin === mins
                        ? 'child-routine-duration-chip active'
                        : 'child-routine-duration-chip'
                    }
                    aria-pressed={routineDurationMin === mins}
                    onClick={() => onSelectRoutineDuration(mins)}
                    data-testid={`child.daily-routine.duration.${mins}`}
                  >
                    {mins} phút
                  </button>
                ))}
              </div>
            </div>
          </details>
        </div>
      </div>

      {routineDoneOpen && (
        <section
          className="panel child-daily-routine-done-banner"
          role="dialog"
          aria-modal="false"
          aria-label="Hoàn thành bài hôm nay"
          data-testid="child.daily-routine.done"
        >
          <div className="child-daily-routine-done-copy">
            <MascotChichSvg state="happy" size={56} />
            <div>
              <strong>Hôm nay xong rồi! Mai mình chơi tiếp cùng Chim Chích nhé!</strong>
              <p className="muted no-margin">
                Bé đã hoàn thành {routineDurationMin} phút luyện nói hôm nay. Bố mẹ mở khóa nếu muốn
                tiếp tục.
              </p>
            </div>
          </div>
          <button
            type="button"
            className="pop-btn pop-btn-primary"
            data-testid="child.daily-routine.unlock-continue"
            onClick={onRequestRoutineContinueGate}
          >
            <PopIcon name="lock" size={16} />
            <span>Bố mẹ mở khóa để chơi tiếp</span>
          </button>
        </section>
      )}
    </>
  );
}
