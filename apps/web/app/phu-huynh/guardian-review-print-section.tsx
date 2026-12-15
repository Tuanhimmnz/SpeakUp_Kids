'use client';

import React, { useEffect, useRef, useState } from 'react';
import type { EthnicMinorityBreakdownType, LearnerProfileType } from '@speakup/contracts';
import { PopIcon } from '../_ui/icons';
import {
  GUARDIAN_HOME_ETHICS_NOTE,
  LEARNER_PROFILE_OPTIONS,
  formatGuardianMasteryLabel,
  normalizeMasteryKey,
  type CanonicalGuardianMasteryKey,
  type GuardianChildProfile,
  type PhonemeMasteryRowView,
  type SevenDayPracticeBar,
  type UnclearAttemptItem,
} from './guardian-overview-helpers';
import type { GuardianTonightPlan } from './guardian-tonight-plan';

function renderBadgeClass(key: CanonicalGuardianMasteryKey): string {
  if (key === 'STEADY') return 'ph-badge ph-badge-steady';
  if (key === 'GROWING') return 'ph-badge ph-badge-growing';
  if (key === 'NEEDS_REVIEW') return 'ph-badge ph-badge-review';
  return 'ph-badge ph-badge-unexplored';
}

export function applyUnclearAudioPlaybackRate(
  audioEl: { playbackRate: number; defaultPlaybackRate?: number } | null | undefined,
  slow: boolean,
): number {
  const rate = slow ? 0.8 : 1.0;
  if (audioEl) {
    audioEl.defaultPlaybackRate = rate;
    audioEl.playbackRate = rate;
  }
  return rate;
}

function formatViDateTime(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso);
  if (!match) return iso;
  return `${match[3]}/${match[2]}/${match[1]} · ${match[4]}:${match[5]}`;
}

export interface GuardianReviewPrintSectionProps {
  activeChild: GuardianChildProfile | null;
  learnerProfile: LearnerProfileType;
  dailyGoalMinutes: number;
  todayMinutes: number;
  streakDays: number;
  streakFreezes: number;
  dueReviewCount: number;
  sevenDayBars: SevenDayPracticeBar[];
  phonemeRows: PhonemeMasteryRowView[];
  ethnicBreakdown: EthnicMinorityBreakdownType;
  showEthnicSplit: boolean;
  tonightPlan: GuardianTonightPlan;
  unclearItems: UnclearAttemptItem[];
  attemptAudioUrls: Record<string, string>;
  loadingAudioId: string | null;
  confirmingAttemptId: string | null;
  onLoadAttemptAudio: (attemptId: string) => void;
  onConfirmAttempt: (attemptId: string, effectiveRevision: number, decision: 'TARGET_MATCHED' | 'NOT_MATCHED') => void;
  onPrintSheet: () => void;
}

export function GuardianReviewPrintSection({
  activeChild, learnerProfile, dailyGoalMinutes, todayMinutes, streakDays, streakFreezes,
  dueReviewCount, sevenDayBars, phonemeRows, ethnicBreakdown, showEthnicSplit, tonightPlan,
  unclearItems, attemptAudioUrls, loadingAudioId, confirmingAttemptId,
  onLoadAttemptAudio, onConfirmAttempt, onPrintSheet,
}: GuardianReviewPrintSectionProps) {
  const [slowByAttempt, setSlowByAttempt] = useState<Record<string, boolean>>({});
  const audioElsRef = useRef<Record<string, HTMLAudioElement | null>>({});
  const a4DetailsRef = useRef<HTMLDetailsElement | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const openForPrint = () => {
      if (a4DetailsRef.current) a4DetailsRef.current.open = true;
    };
    window.addEventListener('beforeprint', openForPrint);
    return () => window.removeEventListener('beforeprint', openForPrint);
  }, []);

  const profileMeta =
    LEARNER_PROFILE_OPTIONS.find(opt => opt.value === learnerProfile) ?? LEARNER_PROFILE_OPTIONS[0]!;
  const totalWeekMinutes = sevenDayBars.reduce((acc, item) => acc + item.minutes, 0);
  const weekRangeText =
    sevenDayBars.length > 0
      ? `${sevenDayBars[0]!.shortLabel} - ${sevenDayBars[sevenDayBars.length - 1]!.shortLabel}`
      : '7 ngày gần nhất';
  const toneKey = normalizeMasteryKey(ethnicBreakdown.toneMastery);
  const codaKey = normalizeMasteryKey(ethnicBreakdown.finalConsonantMastery);

  const handleTriggerPrint = () => {
    if (a4DetailsRef.current) a4DetailsRef.current.open = true;
    onPrintSheet();
  };

  return (
    <>
      <section
        className="ph-card ph-no-print"
        aria-labelledby="ph-unclear-heading"
        data-testid="phu-huynh.unclear-queue"
      >
        <div className="ph-section-head">
          <div>
            <p className="ph-eyebrow">ĐỒNG HÀNH NGHE LẠI TẠI NHÀ</p>
            <h2 id="ph-unclear-heading" className="ph-title">
              Lượt chưa nghe rõ — Bố mẹ nghe lại &amp; xác nhận
            </h2>
            <p className="ph-subtitle">
              Khi con đọc nhỏ hoặc môi trường ồn, bố mẹ có thể nghe lại bản thu gốc và xác nhận 1
              chạm cho con.
            </p>
          </div>
          <span className="ph-badge ph-badge-review">{unclearItems.length} lượt chờ nghe</span>
        </div>

        {unclearItems.length === 0 ? (
          <p className="ph-notice" role="status" data-testid="phu-huynh.unclear-empty">
            Hiện không có lượt thu nào chờ bố mẹ nghe lại. Tất cả lượt gần đây của con đã rõ ràng.
          </p>
        ) : (
          <div className="ph-queue-list">
            {unclearItems.map(item => {
              const audioUrl = attemptAudioUrls[item.attemptId];
              const isAudioBusy = loadingAudioId === item.attemptId;
              const isConfirmBusy = confirmingAttemptId === item.attemptId;
              const isSlow = Boolean(slowByAttempt[item.attemptId]);
              return (
                <article
                  key={item.attemptId}
                  className="ph-queue-item"
                  data-testid={`phu-huynh.unclear-item.${item.attemptId}`}
                >
                  <div className="ph-queue-meta">
                    <strong>{item.exerciseTitle}</strong>
                    <span>{formatViDateTime(item.createdAt)}</span>
                  </div>

                  {audioUrl ? (
                    <div className="ph-queue-audio-row">
                      <audio
                        ref={el => {
                          audioElsRef.current[item.attemptId] = el;
                          applyUnclearAudioPlaybackRate(el, isSlow);
                        }}
                        controls
                        src={audioUrl}
                        preload="metadata"
                        className="ph-queue-audio"
                        onPlay={ev => applyUnclearAudioPlaybackRate(ev.currentTarget, isSlow)}
                        data-testid={`phu-huynh.unclear-audio.${item.attemptId}`}
                      />
                      <button
                        type="button"
                        className={
                          isSlow ? 'ph-btn ph-btn-pin-active' : 'ph-btn ph-btn-secondary'
                        }
                        aria-pressed={isSlow}
                        onClick={() => {
                          const nextSlow = !isSlow;
                          setSlowByAttempt(prev => ({ ...prev, [item.attemptId]: nextSlow }));
                          applyUnclearAudioPlaybackRate(audioElsRef.current[item.attemptId], nextSlow);
                        }}
                        data-testid={`phu-huynh.unclear-slow.${item.attemptId}`}
                      >
                        <PopIcon name="turtle" size={16} />
                        <span>{isSlow ? 'Tốc độ 1,0×' : 'Nghe chậm 0,8×'}</span>
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="ph-btn ph-btn-secondary"
                      disabled={isAudioBusy}
                      onClick={() => onLoadAttemptAudio(item.attemptId)}
                      data-testid={`phu-huynh.listen-btn.${item.attemptId}`}
                    >
                      <PopIcon name="headphones" size={16} />
                      <span>{isAudioBusy ? 'Đang tải âm thanh…' : 'Nghe lại bản thu'}</span>
                    </button>
                  )}

                  <div className="ph-queue-actions">
                    <button
                      type="button"
                      className="ph-btn ph-btn-confirm"
                      disabled={isConfirmBusy}
                      onClick={() =>
                        onConfirmAttempt(item.attemptId, item.effectiveRevision, 'TARGET_MATCHED')
                      }
                      data-testid={`phu-huynh.confirm-clear.${item.attemptId}`}
                    >
                      <PopIcon name="check" size={16} />
                      <span>Con đã đọc rõ</span>
                    </button>
                    <button
                      type="button"
                      className="ph-btn ph-btn-secondary"
                      disabled={isConfirmBusy}
                      onClick={() =>
                        onConfirmAttempt(item.attemptId, item.effectiveRevision, 'NOT_MATCHED')
                      }
                      data-testid={`phu-huynh.confirm-review.${item.attemptId}`}
                    >
                      <PopIcon name="refresh" size={16} />
                      <span>Đưa vào ôn tập lại</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <details
        ref={a4DetailsRef}
        className="ph-a4-disclosure"
        data-testid="phu-huynh.a4-disclosure"
      >
        <summary className="ph-a4-summary ph-no-print">
          <PopIcon name="clipboard" size={18} />
          <span>Xem bản in phiếu theo dõi tuần (A4)</span>
        </summary>

        <section
          className="ph-a4-sheet"
          aria-labelledby="ph-a4-heading"
          data-testid="phu-huynh.a4-print-sheet"
        >
          <header className="ph-a4-header">
            <div>
              <p className="ph-eyebrow">PHIẾU THEO DÕI TUẦN KHỔ A4 · KHÔNG CHỨA DỮ LIỆU ĐỊNH DANH</p>
              <h2 id="ph-a4-heading" className="ph-title">
                Phiếu đồng hành luyện nói · Bé ({activeChild?.ageBand ?? '4-6'} tuổi)
              </h2>
              <p className="ph-subtitle">
                {profileMeta.printLabel} · Khoảng ngày: {weekRangeText}
              </p>
            </div>
            <button
              type="button"
              className="ph-btn ph-btn-secondary ph-no-print"
              onClick={handleTriggerPrint}
              data-testid="phu-huynh.print-a4-sheet-btn"
            >
              <PopIcon name="clipboard" size={16} />
              <span>In phiếu theo dõi tuần (A4)</span>
            </button>
          </header>

          <div className="ph-a4-meta-grid">
            <div className="ph-stat-box">
              <strong className="ph-stat-value">{todayMinutes} / {dailyGoalMinutes} phút</strong>
              <span className="ph-stat-label">Mục tiêu hôm nay</span>
            </div>
            <div className="ph-stat-box">
              <strong className="ph-stat-value">{totalWeekMinutes} phút</strong>
              <span className="ph-stat-label">Tổng thời lượng 7 ngày</span>
            </div>
            <div className="ph-stat-box">
              <strong className="ph-stat-value">{streakDays} ngày · {streakFreezes} lá chắn</strong>
              <span className="ph-stat-label">Chuỗi ngày đều đặn</span>
            </div>
            <div className="ph-stat-box">
              <strong className="ph-stat-value">{dueReviewCount} thẻ</strong>
              <span className="ph-stat-label">Thẻ đến lịch cần ôn</span>
            </div>
          </div>

          <div className="ph-a4-tonight" data-testid="phu-huynh.a4-tonight-plan">
            <strong>
              Gợi ý 5 phút tối nay ({tonightPlan.labelVi} · {tonightPlan.sampleWords[0]} / {tonightPlan.sampleWords[1]})
            </strong>
            <ol className="ph-a4-tonight-list">
              {tonightPlan.steps.map(step => (
                <li key={`a4-step-${step.stepNumber}`}>
                  <strong>Bước {step.stepNumber} ({step.minutes} phút - {step.title}):</strong> {step.instruction}
                </li>
              ))}
            </ol>
          </div>

          {showEthnicSplit && (
            <div className="ph-ethnic-split-grid">
              <div className="ph-ethnic-col">
                <strong>Thanh điệu (6 thanh giọng Bắc)</strong>
                <span className={renderBadgeClass(toneKey)}>{formatGuardianMasteryLabel(toneKey)}</span>
              </div>
              <div className="ph-ethnic-col">
                <strong>Âm cuối (-p, -t, -c, -ng, -nh)</strong>
                <span className={renderBadgeClass(codaKey)}>{formatGuardianMasteryLabel(codaKey)}</span>
              </div>
            </div>
          )}

          <div className="ph-table-wrap">
            <table className="ph-a4-table">
              <thead>
                <tr>
                  <th>Nhóm âm tiếng Việt</th>
                  <th>Mức độ hiện tại</th>
                  <th>Lượt quan sát rõ</th>
                  <th>Gợi ý trò chuyện tại nhà</th>
                </tr>
              </thead>
              <tbody>
                {phonemeRows.map(row => (
                  <tr key={`a4-${row.group}`}>
                    <td>
                      <strong>{row.labelVi}</strong>
                    </td>
                    <td>
                      <span className={renderBadgeClass(row.masteryKey)}>{row.masteryLabel}</span>
                    </td>
                    <td>
                      {row.evaluatedTurns > 0
                        ? `${row.matchedTurns} / ${row.evaluatedTurns} lượt`
                        : row.trackedViaDailyPath
                          ? row.turnNoteVi
                          : 'Chưa mở bài'}
                    </td>
                    <td>{row.homeTipVi}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <footer className="ph-a4-footer">{GUARDIAN_HOME_ETHICS_NOTE}</footer>
        </section>
      </details>
    </>
  );
}
