'use client';

import React, { useEffect, useState } from 'react';
import {
  DEFAULT_ARTICULATORY_CUES_BY_PAIR,
  buildLnParentDirectionalTip,
  type GameSummaryResponseType,
} from '@speakup/contracts';
import { PopIcon } from '../../_ui/icons';

declare global {
  interface Window {
    __SPEAKUP_GAME_ALLOW_CLOSE__?: boolean;
  }
}

const inMemoryAllowClose = new Map<string, boolean>();

export function readAllowClosePreference(childId?: string): boolean {
  const key = childId?.trim() || '__default__';
  if (inMemoryAllowClose.has(key)) {
    return inMemoryAllowClose.get(key)!;
  }
  if (typeof window !== 'undefined' && typeof window.__SPEAKUP_GAME_ALLOW_CLOSE__ === 'boolean') {
    return window.__SPEAKUP_GAME_ALLOW_CLOSE__;
  }
  return true;
}

export function writeAllowClosePreference(allowed: boolean, childId?: string): void;
export function writeAllowClosePreference(childId: string, allowed: boolean): void;
export function writeAllowClosePreference(
  first: boolean | string,
  second?: string | boolean
): void {
  const allowed = typeof first === 'boolean' ? first : Boolean(second);
  const rawChildId = typeof first === 'string' ? first : typeof second === 'string' ? second : '';
  const key = rawChildId.trim() || '__default__';
  inMemoryAllowClose.set(key, allowed);
  if (key === '__default__' && typeof window !== 'undefined') {
    window.__SPEAKUP_GAME_ALLOW_CLOSE__ = allowed;
  }
}

export interface LnSessionTelemetrySnapshot {
  lnLevel: string | null;
  lnTargetHeardCount: number;
  lnFoilHeardCount: number;
  lnUnsureCount: number;
  lnParentConfirmedCount: number;
  lnDirectionLtoN: number;
  lnDirectionNtoL: number;
  lnListeningCorrect: number;
  lnListeningTotal: number;
  lnTargetNCorrect: number;
  lnTargetNTotal: number;
  lnTargetLCorrect: number;
  lnTargetLTotal: number;
}

export function formatLnDirectionLabel(directionLtoN: number, directionNtoL: number): string {
  if (directionNtoL > 0 && directionLtoN > 0) {
    return `N sang L (${directionNtoL} lượt), L sang N (${directionLtoN} lượt)`;
  }
  if (directionNtoL > 0) {
    return `Chủ yếu N sang L (${directionNtoL} lượt)`;
  }
  if (directionLtoN > 0) {
    return `Chủ yếu L sang N (${directionLtoN} lượt)`;
  }
  return 'Chưa ghi nhận nhầm hướng';
}

export function selectLnParentTactileCoachingTip(
  directionLtoN: number,
  directionNtoL: number
): string {
  if (directionNtoL > directionLtoN) {
    return buildLnParentDirectionalTip('N_TO_L', 'n').tip;
  }
  if (directionLtoN > 0) {
    return buildLnParentDirectionalTip('L_TO_N', 'l').tip;
  }
  return (
    DEFAULT_ARTICULATORY_CUES_BY_PAIR['l/n']?.parentCoachTip ??
    buildLnParentDirectionalTip(null, 'n').tip
  );
}

export function AdultGameSummaryPanel({
  apiUrl,
  token,
  childId,
}: {
  apiUrl: string;
  token: string;
  childId: string;
}) {
  const [days, setDays] = useState<number>(7);
  const [summary, setSummary] = useState<GameSummaryResponseType | null>(null);
  const [allowClose, setAllowClose] = useState<boolean>(() => readAllowClosePreference(childId));
  const [loading, setLoading] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<boolean>(false);
  const [reloadSeq, setReloadSeq] = useState<number>(0);

  useEffect(() => {
    setAllowClose(readAllowClosePreference(childId));
  }, [childId]);

  useEffect(() => {
    setSummary(null);
    setLoadError(false);
    if (!token || !childId) {
      setLoading(false);
      return;
    }
    let active = true;
    const controller = new AbortController();
    setLoading(true);
    fetch(`${apiUrl}/children/${childId}/game-summary?days=${days}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then(async r => {
        if (!r.ok) throw new Error('SUMMARY_FETCH_FAILED');
        return (await r.json()) as GameSummaryResponseType | null;
      })
      .then((data: GameSummaryResponseType | null) => {
        if (active) setSummary(data);
      })
      .catch(err => {
        if (!active || (err instanceof Error && err.name === 'AbortError')) return;
        setSummary(null);
        setLoadError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [apiUrl, token, childId, days, reloadSeq]);

  const toggleAllowClose = () => {
    const next = !allowClose;
    setAllowClose(next);
    writeAllowClosePreference(next, childId);
  };

  const lnSummary = summary?.lnSummary;

  return (
    <section
      className="panel sg-summary-panel"
      data-testid="adult-game-summary-panel"
    >
      <div className="sg-summary-header">
        <div>
          <p className="eyebrow sg-summary-eyebrow">
            <PopIcon name="award" size={14} />
            <span>BÁO CÁO HOẠT ĐỘNG TRÒ CHƠI (KHÔNG PHẦN TRĂM)</span>
          </p>
          <h3 className="sg-summary-title">
            <PopIcon name="gamepad" size={20} />
            <span>Tóm tắt Góc Trò chơi Luyện nói ({days} ngày qua)</span>
          </h3>
        </div>
        <div>
          <label className="sg-summary-days-label">
            <PopIcon name="calendar" size={16} />
            <span>Cửa sổ ngày:</span>{' '}
            <select
              data-testid="game-summary-days-select"
              className="sg-summary-days-select"
              value={days}
              onChange={e => setDays(Number(e.target.value))}
            >
              <option value={7}>7 ngày</option>
              <option value={14}>14 ngày</option>
              <option value={31}>31 ngày</option>
            </select>
          </label>
        </div>
      </div>

      <div className="sg-close-setting-row">
        <div>
          <strong>Hiển thị nút &ldquo;Gần đạt&rdquo; ở chế độ Chơi cùng bố mẹ</strong>
          <div className="sg-close-setting-desc">
            Cho phép người lớn khích lệ khi bé phát âm gần giống từ mẫu trước khi nghe lại.
          </div>
        </div>
        <button
          type="button"
          data-testid="toggle-allow-close-option"
          aria-pressed={allowClose}
          className={allowClose ? 'sg-toggle-close-btn active' : 'sg-toggle-close-btn'}
          onClick={toggleAllowClose}
        >
          <PopIcon name={allowClose ? 'check' : 'sliders'} size={16} />
          <span>{allowClose ? 'Đang bật nút Gần đạt' : 'Đang ẩn nút Gần đạt'}</span>
        </button>
      </div>

      {loading && <p className="muted">Đang tải tóm tắt trò chơi…</p>}

      {!loading && loadError && (
        <div className="empty-state-box" role="alert">
          <strong>Không tải được tóm tắt trò chơi lúc này</strong>
          <p className="muted">
            Kết nối dịch vụ tạm thời gián đoạn. Vui lòng thử tải lại báo cáo hoạt động trò chơi.
          </p>
          <button
            type="button"
            className="secondary"
            onClick={() => setReloadSeq(prev => prev + 1)}
            data-testid="game-summary-retry-btn"
          >
            Thử tải lại
          </button>
        </div>
      )}

      {!loading && !loadError && !summary && (
        <div className="empty-state-box">
          <strong>Chưa đủ dữ liệu trò chơi trong {days} ngày qua</strong>
          <p className="muted">
            Khi bé hoàn thành phiên ở Góc Trò chơi Luyện nói (Phi Đội Nón Lá, Vườn Pha Lê Sáu Thanh hoặc Truyện Kể Làng Quê), số phiên, số thử thách đã gặp và ngôi sao khích lệ sẽ hiển thị tại đây.
          </p>
        </div>
      )}

      {summary && (
        <div>
          <div className="sg-summary-metrics-grid">
            <div className="sg-summary-metric-card">
              <div className="sg-summary-metric-head">
                <PopIcon name="gamepad" size={18} />
                <strong data-testid="summary-total-sessions">{summary.totalSessions}</strong>
              </div>
              <div className="sg-summary-metric-sub">
                Tổng số phiên chơi ({summary.completedSessions} phiên hoàn tất)
              </div>
            </div>
            <div className="sg-summary-metric-card">
              <div className="sg-summary-metric-head">
                <PopIcon name="sparkles" size={18} />
                <strong data-testid="summary-targets-completed">
                  {summary.totalTargetsCompleted}/{summary.totalTargetsSeen}
                </strong>
              </div>
              <div className="sg-summary-metric-sub">Từ/câu đã hoàn thành / đã gặp</div>
            </div>
            <div className="sg-summary-metric-card sg-summary-metric-stars">
              <div className="sg-summary-metric-head">
                <PopIcon name="star" size={18} />
                <strong data-testid="summary-stars-earned">{summary.totalStarsEarned}</strong>
              </div>
              <div className="sg-summary-metric-sub">Tổng ngôi sao thưởng nỗ lực</div>
            </div>
            <div className="sg-summary-metric-card">
              <div className="sg-summary-metric-head">
                <PopIcon name="clock" size={18} />
                <strong>{summary.totalDurationSec} giây</strong>
              </div>
              <div className="sg-summary-metric-sub">Tổng thời gian tương tác</div>
            </div>
          </div>

          {lnSummary && (
            <details className="sg-adult-diagnostics">
              <summary className="sg-adult-diagnostics-summary">
                <PopIcon name="clipboard" size={16} />
                <span>Phần tóm tắt cho bố mẹ · Cặp âm N / L (Phi Đội Nón Lá)</span>
              </summary>
              <div className="sg-ln-summary-card" data-testid="summary-ln-breakdown-card">
                <p className="sg-ln-summary-statline" data-testid="summary-ln-statline">
                  Âm N rõ: {lnSummary.targetNCorrect}/{lnSummary.targetNTotal} · Âm L rõ:{' '}
                  {lnSummary.targetLCorrect}/{lnSummary.targetLTotal} · Nhầm hướng:{' '}
                  {formatLnDirectionLabel(lnSummary.directionLtoN, lnSummary.directionNtoL)} · Chưa
                  chắc: {lnSummary.unsureCount}
                </p>
                {(lnSummary.listeningTotal > 0 || lnSummary.parentConfirmedCount > 0) && (
                  <p className="sg-ln-summary-statline">
                    Đôi tai Nón Lá (nghe phân biệt): {lnSummary.listeningCorrect}/
                    {lnSummary.listeningTotal} · Bố mẹ xác nhận cùng bé:{' '}
                    {lnSummary.parentConfirmedCount} lượt
                  </p>
                )}
                <p className="sg-ln-summary-tip">
                  {selectLnParentTactileCoachingTip(
                    lnSummary.directionLtoN,
                    lnSummary.directionNtoL
                  )}
                </p>
              </div>
            </details>
          )}

          <div className="sg-summary-breakdown-grid">
            <div className="sg-summary-breakdown-card">
              <strong className="sg-summary-breakdown-title">
                <PopIcon name="star" size={16} />
                <span>Theo 3 trò chơi luyện nói</span>
              </strong>
              <ul>
                <li>
                  <span>
                    Phi Đội Nón Lá (G1): {summary.byGame.G1.sessions} phiên ·{' '}
                    {summary.byGame.G1.targetsCompleted} thử thách · {summary.byGame.G1.starsEarned}{' '}
                    sao
                  </span>
                </li>
                <li>
                  <span>
                    Vườn Pha Lê Sáu Thanh (G2): {summary.byGame.G2.sessions} phiên ·{' '}
                    {summary.byGame.G2.targetsCompleted} thử thách · {summary.byGame.G2.starsEarned}{' '}
                    sao
                  </span>
                </li>
                <li>
                  <span>
                    Truyện Kể Làng Quê (G3): {summary.byGame.G3?.sessions ?? 0} phiên ·{' '}
                    {summary.byGame.G3?.targetsCompleted ?? 0} thử thách ·{' '}
                    {summary.byGame.G3?.starsEarned ?? 0} sao
                  </span>
                </li>
              </ul>
            </div>

            <div className="sg-summary-breakdown-card">
              <strong className="sg-summary-breakdown-title">
                <PopIcon name="users" size={16} />
                <span>Theo chế độ đồng hành</span>
              </strong>
              <ul>
                <li>
                  <span>
                    Máy nghe bé nói ({summary.byMode.VOICE_AI_LIVE?.sessions ?? 0} phiên): Trúng
                    đích {summary.byMode.VOICE_AI_LIVE?.aiExactCount ?? 0} · Gần trúng{' '}
                    {summary.byMode.VOICE_AI_LIVE?.aiCloseCount ?? 0} · Thử lại{' '}
                    {summary.byMode.VOICE_AI_LIVE?.aiRetryCount ?? 0}
                  </span>
                </li>
                <li>
                  <span>
                    Chơi cùng bố mẹ ({summary.byMode.ADULT_CONFIRM.sessions} phiên): Đạt{' '}
                    {summary.byMode.ADULT_CONFIRM.adultExactCount} · Gần đạt{' '}
                    {summary.byMode.ADULT_CONFIRM.adultCloseCount} · Nói lại{' '}
                    {summary.byMode.ADULT_CONFIRM.adultRetryCount}
                  </span>
                </li>
                <li>
                  <span>
                    Tập bật hơi vui ({summary.byMode.SOLO_EFFORT.sessions} phiên):{' '}
                    {summary.byMode.SOLO_EFFORT.soloVoiceTriggers} lượt phát hiện giọng nói
                  </span>
                </li>
              </ul>
            </div>
          </div>

          <p data-testid="game-summary-disclaimer" className="sg-summary-disclaimer">
            {summary.disclaimer}
          </p>
        </div>
      )}
    </section>
  );
}
