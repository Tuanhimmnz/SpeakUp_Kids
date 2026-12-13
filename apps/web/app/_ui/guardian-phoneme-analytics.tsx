'use client';

import React, { useMemo } from 'react';
import {
  deriveCodaMinimalFoil,
  matchesPhonologicalPairGroup,
  type GameSummaryResponseType,
  type PhonemeContrastGroup10Type,
  type PhonologicalPairGroup,
  type ProgressReportResponse,
} from '@speakup/contracts';
import type { z } from 'zod';
import { PopIcon } from './icons';

type ReportData = z.infer<typeof ProgressReportResponse>;

const PHONEME_GROUPS: ReadonlyArray<{
  key: PhonemeContrastGroup10Type;
  label: string;
  cue: string;
}> = [
  { key: 'l/n', label: 'Cặp L / N', cue: 'Ngân mũi N · Bật bên lưỡi L' },
  { key: 'tr/ch', label: 'Cặp TR / CH', cue: 'Cong lưỡi TR · Lưỡi phẳng CH' },
  { key: 's/x', label: 'Cặp S / X', cue: 'Xát cong S · Xát răng X' },
  { key: 'r/d/gi', label: 'Nhóm R / D / GI', cue: 'Rung đầu lưỡi R · Êm mặt lưỡi D' },
  { key: 'ng/ngh', label: 'Nhóm NG / NGH', cue: 'Gốc lưỡi chạm ngạc mềm' },
  { key: 'c/k/q', label: 'Nhóm C / K / Q', cue: 'Bật gốc lưỡi dứt khoát' },
  { key: 'hỏi/ngã', label: 'Thanh Hỏi / Ngã', cue: 'Võng mềm Hỏi · Nhịp ngắt Ngã' },
  { key: 'n/ng', label: 'Âm cuối -N / -NG', cue: 'Khép đầu lưỡi -N · Ngân gốc lưỡi -NG' },
  { key: 't/c', label: 'Âm cuối -T / -C', cue: 'Chạm lợi -T · Khép gốc lưỡi -C' },
  { key: 'm/p', label: 'Âm cuối -M / -P', cue: 'Khép môi ngân -M · Khép gọn -P' },
];

export function GuardianPhonemeAnalytics({
  childNickname,
  focusPhonemePairs,
  report,
  gameSummary,
}: {
  childNickname: string;
  focusPhonemePairs?: readonly string[];
  report: ReportData;
  gameSummary?: GameSummaryResponseType | null;
}) {
  const cleanName = childNickname.replace(/\s*\(Mẫu Demo\)\s*/giu, '').trim() || 'Bé';

  const dailyBars = useMemo(() => {
    const slice = report.daily.slice(-14);
    const maxObs = Math.max(
      4,
      ...slice.map(d => Math.max(d.observedAttempts, d.eligibleObservations)),
    );
    return slice.map(d => {
      const eligible = Math.max(0, d.eligibleObservations);
      const matched = Math.max(0, Math.min(eligible, d.matchedObservations));
      const pending = Math.max(0, eligible - matched);
      const shortDate = d.date.slice(8, 10) + '/' + d.date.slice(5, 7);
      return {
        date: d.date,
        shortDate,
        eligible,
        matched,
        pending,
        maxObs,
      };
    });
  }, [report.daily]);

  const phonemeRows = useMemo(() => {
    const focusSet = new Set(
      (focusPhonemePairs ?? []).map(p =>
        p.trim().toLowerCase().replace(/^-/, '').replace(/\/-/g, '/'),
      ),
    );
    const masteryByGroup = new Map(
      (report.phonemeGroupMastery ?? []).map(item => [item.group, item]),
    );
    return PHONEME_GROUPS.map(group => {
      const masteryHit = masteryByGroup.get(group.key);
      let matched = 0;
      let total = 0;
      if (masteryHit) {
        matched = masteryHit.matchedTurns;
        total = masteryHit.evaluatedTurns;
      } else {
        const isCoda = group.key === 'n/ng' || group.key === 't/c' || group.key === 'm/p';
        for (const target of report.targets) {
          const matchesGroup = isCoda
            ? deriveCodaMinimalFoil(target.title)?.codaPair === group.key
            : matchesPhonologicalPairGroup(target.title, group.key as PhonologicalPairGroup);
          if (matchesGroup) {
            matched += target.targetMatch.numerator;
            total += target.targetMatch.denominator;
          }
        }
      }
      if (group.key === 'l/n' && gameSummary?.lnSummary) {
        matched +=
          gameSummary.lnSummary.targetNCorrect + gameSummary.lnSummary.targetLCorrect;
        total +=
          gameSummary.lnSummary.targetNTotal + gameSummary.lnSummary.targetLTotal;
      }
      const fillPx = total > 0 ? Math.max(12, Math.round((matched / total) * 196)) : 0;
      return {
        ...group,
        isFocus: focusSet.has(group.key),
        matched,
        total,
        fillPx,
      };
    });
  }, [focusPhonemePairs, gameSummary?.lnSummary, report.phonemeGroupMastery, report.targets]);

  return (
    <section
      className="panel guardian-analytics-panel"
      aria-label={`Biểu đồ tiến trình âm vị và nhịp luyện của ${cleanName}`}
      data-testid="guardian.phoneme-analytics"
    >
      <div className="report-card-head">
        <div>
          <p className="eyebrow">NHỊP LUYỆN 14 NGÀY &amp; BẢN ĐỒ 10 NHÓM ÂM TIẾNG VIỆT</p>
          <h2>{`Biểu đồ nhịp luyện 14 ngày & 10 nhóm âm vị của ${cleanName}`}</h2>
        </div>
        <button
          type="button"
          className="secondary guardian-print-slp-btn"
          onClick={() => {
            if (typeof window !== 'undefined' && typeof window.print === 'function') {
              window.print();
            }
          }}
          data-testid="guardian.print-slp-sheet-btn"
        >
          <PopIcon name="clipboard" size={16} />
          <span>In phiếu tóm tắt cho Chuyên viên</span>
        </button>
      </div>

      <div className="guardian-analytics-split">
        <div className="guardian-chart-col">
          <strong className="guardian-chart-title">
            <PopIcon name="chart" size={16} />
            <span>Nhịp luyện 14 ngày (xanh: khớp rõ · vàng: cần tập thêm)</span>
          </strong>
          <svg
            viewBox="0 0 460 156"
            className="guardian-daily-svg"
            role="img"
            aria-label="Biểu đồ cột số lượt luyện hợp lệ và lượt khớp trong 14 ngày"
          >
            <line x1="20" y1="126" x2="448" y2="126" stroke="#cbd5e1" strokeWidth="1.5" />
            {dailyBars.map((bar, idx) => {
              const slotW = 424 / Math.max(1, dailyBars.length);
              const barW = Math.min(20, Math.max(10, slotW - 8));
              const x = 24 + idx * slotW + (slotW - barW) / 2;
              const scale = 96 / bar.maxObs;
              const matchedH = Math.round(bar.matched * scale);
              const pendingH = Math.round(bar.pending * scale);
              const totalH = matchedH + pendingH;
              return (
                <g key={bar.date}>
                  <rect
                    x={x}
                    y={28}
                    width={barW}
                    height={98}
                    rx="5"
                    fill="#f1f5f9"
                  />
                  {pendingH > 0 && (
                    <rect
                      x={x}
                      y={126 - totalH}
                      width={barW}
                      height={pendingH}
                      rx="4"
                      fill="#fbbf24"
                    />
                  )}
                  {matchedH > 0 && (
                    <rect
                      x={x}
                      y={126 - matchedH}
                      width={barW}
                      height={matchedH}
                      rx="4"
                      fill="#0d9488"
                    />
                  )}
                  {bar.eligible > 0 && (
                    <text
                      x={x + barW / 2}
                      y={Math.max(18, 121 - totalH)}
                      fontSize="9.5"
                      fontWeight="800"
                      fill="#0f172a"
                      textAnchor="middle"
                    >
                      {`${bar.matched}/${bar.eligible}`}
                    </text>
                  )}
                  {idx % 2 === 0 && (
                    <text
                      x={x + barW / 2}
                      y="144"
                      fontSize="9.5"
                      fontWeight="700"
                      fill="#64748b"
                      textAnchor="middle"
                    >
                      {bar.shortDate}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>

        <div className="guardian-chart-col">
          <strong className="guardian-chart-title">
            <PopIcon name="target" size={16} />
            <span>Bản đồ 10 nhóm âm vị tiếng Việt (phòng luyện + trò chơi L/N)</span>
          </strong>
          <svg
            viewBox="0 0 460 182"
            className="guardian-phoneme-svg"
            role="img"
            aria-label="Biểu đồ ngang tỷ số lượt khớp trên 10 nhóm âm vị tiếng Việt"
          >
            {phonemeRows.map((row, idx) => {
              const y = 6 + idx * 17.5;
              return (
                <g key={row.key}>
                  {row.isFocus && (
                    <circle cx="8" cy={y + 7} r="3.8" fill="#0d9488" />
                  )}
                  <text
                    x={row.isFocus ? '18' : '6'}
                    y={y + 11}
                    fontSize="10.5"
                    fontWeight={row.isFocus ? '900' : '700'}
                    fill={row.isFocus ? '#0f766e' : '#1e293b'}
                  >
                    {row.label}
                  </text>
                  <rect x="142" y={y + 2} width="196" height="10" rx="5" fill="#e2e8f0" />
                  {row.fillPx > 0 && (
                    <rect
                      x="142"
                      y={y + 2}
                      width={row.fillPx}
                      height="10"
                      rx="5"
                      fill={row.isFocus ? '#0d9488' : '#38bdf8'}
                    />
                  )}
                  <text
                    x="346"
                    y={y + 11}
                    fontSize="10"
                    fontWeight="800"
                    fill="#334155"
                  >
                    {row.total > 0 ? `${row.matched} / ${row.total} lượt` : 'Chưa tập'}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>
    </section>
  );
}
