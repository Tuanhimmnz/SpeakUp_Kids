'use client';

import React, { useMemo, useState } from 'react';
import type { VoiceSampleExportManifestResponseType, VoiceSampleListResponseType } from '@speakup/contracts';
import { PopIcon } from '../../_ui/icons';
import type { StudioBatchOnnxAuditSummary } from './wav-quality-precheck';
import {
  NORTHERN_WORD_PAIRS_100, STUDIO_CATEGORY_6_META,
  formatStudioPairGroupVi, formatStudioReadingKindVi,
  type StudioCategory6Key, type StudioTopGroupKey, type StudioWordPairItem,
} from './word-pairs-catalog';

export interface StudioPairCoverageSummary {
  readonly coveredCount: number;
  readonly totalPairs: number;
  readonly coveredPairIds: ReadonlySet<string>;
  readonly byCategory6: ReadonlyArray<{
    readonly key: StudioCategory6Key;
    readonly label: string;
    readonly coveredCount: number;
    readonly expectedCount: number;
  }>;
  readonly nextUnrecordedPair: StudioWordPairItem | null;
}

export function computeStudio100PairCoverage(
  items: VoiceSampleListResponseType['items'] | undefined,
  currentPairId?: string,
): StudioPairCoverageSummary {
  const recordedExactKeys = new Set<string>();
  const recordedLabelKeys = new Set<string>();
  for (const item of items ?? []) {
    if (!item.hasAudio) continue;
    const cleanWord = item.word.normalize('NFC').trim().toLocaleLowerCase('vi-VN');
    if (!cleanWord) continue;
    recordedExactKeys.add(`${item.pairGroup.trim().toLowerCase()}::${cleanWord}`);
    recordedLabelKeys.add(`${formatStudioPairGroupVi(item.pairGroup)}::${cleanWord}`);
  }

  const rawTargetFreq = new Map<string, number>();
  for (const pair of NORTHERN_WORD_PAIRS_100) {
    const cleanTarget = pair.target.normalize('NFC').trim().toLocaleLowerCase('vi-VN');
    const labelKey = `${formatStudioPairGroupVi(pair.pairGroup)}::${cleanTarget}`;
    rawTargetFreq.set(labelKey, (rawTargetFreq.get(labelKey) ?? 0) + 1);
  }

  const coveredPairIds = new Set<string>();
  for (const pair of NORTHERN_WORD_PAIRS_100) {
    const cleanTarget = pair.target.normalize('NFC').trim().toLocaleLowerCase('vi-VN');
    const exactKey = `${pair.pairGroup.trim().toLowerCase()}::${cleanTarget}`;
    const labelKey = `${formatStudioPairGroupVi(pair.pairGroup)}::${cleanTarget}`;
    if (
      recordedExactKeys.has(exactKey) ||
      ((rawTargetFreq.get(labelKey) ?? 0) === 1 && recordedLabelKeys.has(labelKey))
    ) {
      coveredPairIds.add(pair.id);
    }
  }

  const byCategory6 = STUDIO_CATEGORY_6_META.map(cat => ({
    key: cat.key,
    label: cat.label,
    coveredCount: NORTHERN_WORD_PAIRS_100.filter(p => p.category6 === cat.key && coveredPairIds.has(p.id)).length,
    expectedCount: cat.expectedCount,
  }));

  const total = NORTHERN_WORD_PAIRS_100.length;
  const currentIdx = currentPairId ? NORTHERN_WORD_PAIRS_100.findIndex(p => p.id === currentPairId) : -1;
  const startOffset = currentIdx >= 0 ? currentIdx + 1 : 0;
  let nextUnrecordedPair: StudioWordPairItem | null = null;
  for (let step = 0; step < total; step += 1) {
    const rawIdx = startOffset + step;
    const idx = rawIdx >= total ? rawIdx - total : rawIdx;
    const candidate = NORTHERN_WORD_PAIRS_100[idx]!;
    if (!coveredPairIds.has(candidate.id)) {
      nextUnrecordedPair = candidate;
      break;
    }
  }

  return { coveredCount: coveredPairIds.size, totalPairs: total, coveredPairIds, byCategory6, nextUnrecordedPair };
}

export function resolveNextAutoAdvancePairId(params: {
  items: VoiceSampleListResponseType['items'] | undefined;
  currentPairId: string;
  groupFilter?: 'all' | StudioTopGroupKey;
}): string | null {
  const cov = computeStudio100PairCoverage(params.items, params.currentPairId);
  if (params.groupFilter && params.groupFilter !== 'all') {
    const groupPool = NORTHERN_WORD_PAIRS_100.filter(p => p.group === params.groupFilter);
    if (groupPool.length > 0) {
      const curIdx = groupPool.findIndex(p => p.id === params.currentPairId);
      const start = curIdx >= 0 ? curIdx + 1 : 0;
      for (let step = 0; step < groupPool.length; step += 1) {
        const rawIdx = start + step;
        const idx = rawIdx >= groupPool.length ? rawIdx - groupPool.length : rawIdx;
        const candidate = groupPool[idx]!;
        if (!cov.coveredPairIds.has(candidate.id)) return candidate.id;
      }
    }
  }
  return cov.nextUnrecordedPair?.id ?? null;
}

export function filterVoiceSampleItemsBySpeaker(
  items: VoiceSampleListResponseType['items'] | undefined,
  speakerFilter: string,
): VoiceSampleListResponseType['items'] {
  const all = items ?? [];
  return !speakerFilter || speakerFilter === 'ALL' ? all : all.filter(item => item.speakerId === speakerFilter);
}

export interface VoiceSampleDatasetPanelProps {
  sampleList: VoiceSampleListResponseType | null;
  exportManifest: VoiceSampleExportManifestResponseType | null;
  selectedPairId?: string;
  speakerFilter?: string;
  sessionTakeCount?: number;
  batchVerifyBusy?: boolean;
  batchAudit?: StudioBatchOnnxAuditSummary | null;
  exportBusy: boolean;
  refreshBusy: boolean;
  onChangeSpeakerFilter?: (speakerId: string) => void;
  onBatchVerifyOnnx?: () => void;
  onRefreshList: () => void;
  onExportManifest: () => void;
  onJumpToPair?: (pairId: string) => void;
}

export function VoiceSampleDatasetPanel({
  sampleList, exportManifest, selectedPairId,
  speakerFilter: controlledSpeakerFilter,
  sessionTakeCount = 0, batchVerifyBusy = false, batchAudit = null,
  exportBusy, refreshBusy,
  onChangeSpeakerFilter, onBatchVerifyOnnx, onRefreshList, onExportManifest, onJumpToPair,
}: VoiceSampleDatasetPanelProps) {
  const [internalSpeakerFilter, setInternalSpeakerFilter] = useState('ALL');
  const rawSpeakerFilter = controlledSpeakerFilter ?? internalSpeakerFilter;

  const totalCount = sampleList?.totalCount ?? 0;
  const uploadedCount = sampleList?.uploadedAudioCount ?? 0;
  const speakerCount = sampleList?.speakerCount ?? 0;
  const speakerEntries = useMemo(() => {
    const map = new Map<string, number>(Object.entries(sampleList?.bySpeaker ?? {}));
    for (const item of sampleList?.items ?? []) {
      if (!map.has(item.speakerId)) map.set(item.speakerId, 1);
    }
    return [...map.entries()];
  }, [sampleList?.bySpeaker, sampleList?.items]);
  const groupEntries = Object.entries(sampleList?.byPairGroup ?? {});
  const kindEntries = Object.entries(sampleList?.byKind ?? {});

  const effectiveSpeakerFilter =
    rawSpeakerFilter === 'ALL' || speakerEntries.some(([sp]) => sp === rawSpeakerFilter) ? rawSpeakerFilter : 'ALL';
  const recentItems = useMemo(
    () => filterVoiceSampleItemsBySpeaker(sampleList?.items, effectiveSpeakerFilter).slice(0, 15),
    [sampleList?.items, effectiveSpeakerFilter],
  );
  const coverage = useMemo(
    () => computeStudio100PairCoverage(sampleList?.items, selectedPairId),
    [sampleList?.items, selectedPairId],
  );

  const handleSelectSpeaker = (nextVal: string) => {
    setInternalSpeakerFilter(nextVal);
    onChangeSpeakerFilter?.(nextVal);
  };

  return (
    <section className="tm-card" aria-labelledby="tm-step3-heading" data-testid="thu-mau.step3-dataset">
      <div className="tm-section-head">
        <div>
          <p className="tm-eyebrow">BƯỚC 3 · THỐNG KÊ &amp; XUẤT BỘ DỮ LIỆU ĐÁNH GIÁ</p>
          <h2 id="tm-step3-heading" className="tm-title">
            Phân chia tỷ lệ 60/20/20 (Train / Val / Test) tách biệt theo người đọc
          </h2>
          <p className="tm-subtitle">
            Mỗi mã người đọc ẩn danh chỉ thuộc duy nhất 1 tập tách biệt người đọc để chống rò rỉ giọng nói khi kiểm định thuật toán.
          </p>
        </div>
        <div className="tm-topbar-actions">
          <button
            type="button" className="tm-btn tm-btn-secondary"
            disabled={batchVerifyBusy || sessionTakeCount === 0}
            title={sessionTakeCount === 0 ? 'Cần thu hoặc lưu ít nhất 1 mẫu trong phiên hiện tại để hậu kiểm' : undefined}
            onClick={onBatchVerifyOnnx} data-testid="thu-mau.batch-verify-btn"
          >
            <PopIcon name="sparkles" size={16} />
            <span>{batchVerifyBusy ? 'Đang hậu kiểm ONNX…' : `Hậu kiểm ONNX phiên (${sessionTakeCount})`}</span>
          </button>
          <button
            type="button" className="tm-btn tm-btn-secondary"
            disabled={refreshBusy} onClick={onRefreshList} data-testid="thu-mau.refresh-list-btn"
          >
            <PopIcon name="refresh" size={16} /><span>Làm mới thống kê</span>
          </button>
          <button
            type="button" className="tm-btn tm-btn-secondary"
            disabled={exportBusy}
            title={exportBusy ? 'Đang kết xuất tệp dữ liệu' : undefined}
            onClick={onExportManifest} data-testid="thu-mau.export-btn"
          >
            <PopIcon name="send" size={16} />
            <span>{exportBusy ? 'Đang kết xuất…' : 'Xuất bộ dữ liệu (JSON 60/20/20)'}</span>
          </button>
        </div>
      </div>

      {batchAudit && (
        <div className="tm-batch-banner" role="status" data-testid="thu-mau.batch-verify-summary">
          <div className="tm-section-head">
            <strong>{batchAudit.summaryVi}</strong>
            <span className={batchAudit.flaggedCount === 0 ? 'tm-badge tm-badge-ok' : 'tm-badge tm-badge-warn'}>
              {batchAudit.flaggedCount === 0 ? 'Phiên thu nhất quán' : `Cần rà soát ${batchAudit.flaggedCount} mẫu`}
            </span>
          </div>
          {batchAudit.flaggedCount > 0 && (
            <div className="tm-breakdown-row" data-testid="thu-mau.batch-flagged-items">
              {batchAudit.items.filter(it => !it.consistent).map(it => (
                <button
                  key={it.sampleId} type="button" className="tm-btn tm-btn-secondary"
                  onClick={() => onJumpToPair?.(it.pairId)} data-testid={`thu-mau.batch-revisit.${it.pairId}`}
                >
                  <PopIcon name="mic" size={16} />
                  <span>{it.speakerId} · «{it.word}» ({formatStudioReadingKindVi(it.kind)}): {it.detailVi}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="tm-coverage-bar">
        <div>
          <strong data-testid="thu-mau.coverage-100">{coverage.coveredCount} / {coverage.totalPairs} cặp từ đã thu</strong>
          <p className="tm-subtitle">Độ phủ 100 cặp tối thiểu miền Bắc có ít nhất 1 mẫu âm thanh WAV 16 kHz.</p>
        </div>
        <button
          type="button" className="tm-btn tm-btn-secondary" disabled={!coverage.nextUnrecordedPair}
          title={!coverage.nextUnrecordedPair ? 'Đã thu đủ toàn bộ 100 cặp từ tối thiểu' : undefined}
          onClick={() => coverage.nextUnrecordedPair && onJumpToPair?.(coverage.nextUnrecordedPair.id)}
          data-testid="thu-mau.next-unrecorded-btn"
        >
          <PopIcon name="arrow-right" size={16} /><span>Chuyển tới cặp chưa thu tiếp theo</span>
        </button>
      </div>

      <div className="tm-breakdown-row" data-testid="thu-mau.coverage-categories">
        {coverage.byCategory6.map(cat => (
          <span key={cat.key} className="tm-chip">{cat.label}: {cat.coveredCount}/{cat.expectedCount}</span>
        ))}
      </div>

      <div className="tm-stats-grid">
        <div className="tm-stat-card">
          <strong className="tm-stat-num">{uploadedCount}</strong>
          <span className="tm-stat-label">Mẫu WAV đã tải lên ({totalCount} bản ghi)</span>
        </div>
        <div className="tm-stat-card">
          <strong className="tm-stat-num">{speakerCount}</strong>
          <span className="tm-stat-label">Người đọc ẩn danh tham gia</span>
        </div>
        <div className="tm-stat-card">
          <strong className="tm-stat-num">{groupEntries.length}</strong>
          <span className="tm-stat-label">Nhóm âm đã có mẫu thu</span>
        </div>
      </div>

      {(speakerEntries.length > 0 || groupEntries.length > 0 || kindEntries.length > 0) && (
        <div className="tm-breakdown-row" data-testid="thu-mau.breakdown-chips">
          {speakerEntries.map(([sp, count]) => <span key={`sp-${sp}`} className="tm-chip">Người đọc {sp}: {count}</span>)}
          {groupEntries.map(([pg, count]) => <span key={`pg-${pg}`} className="tm-chip">Nhóm {formatStudioPairGroupVi(pg)}: {count}</span>)}
          {kindEntries.map(([kd, count]) => <span key={`kd-${kd}`} className="tm-chip">{formatStudioReadingKindVi(kd)}: {count}</span>)}
        </div>
      )}

      {exportManifest && (
        <div className="tm-split-banner" data-testid="thu-mau.export-split-summary">
          <div>
            <strong>Kết quả chia tập ({exportManifest.totalUploadedSamples} mẫu WAV · {exportManifest.totalSpeakers} người đọc):</strong>
            <span>
              {' '}Train: {exportManifest.countsBySplit.train} mẫu ({exportManifest.speakersBySplit.train.length} người đọc) · Val:{' '}
              {exportManifest.countsBySplit.val} mẫu ({exportManifest.speakersBySplit.val.length} người đọc) · Test:{' '}
              {exportManifest.countsBySplit.test} mẫu ({exportManifest.speakersBySplit.test.length} người đọc)
            </span>
          </div>
          <span className={exportManifest.speakerDisjointVerified ? 'tm-badge tm-badge-ok' : 'tm-badge tm-badge-warn'}>
            {exportManifest.speakerDisjointVerified ? 'Đã kiểm chứng không trùng người đọc' : 'Cần kiểm tra phân tập'}
          </span>
        </div>
      )}

      <div className="tm-form-grid">
        <label className="tm-field">
          <span>Lọc bảng mẫu thu theo mã người đọc</span>
          <select
            className="tm-select" value={effectiveSpeakerFilter}
            onChange={e => handleSelectSpeaker(e.target.value)} data-testid="thu-mau.speaker-filter"
          >
            <option value="ALL">Tất cả người đọc ({speakerEntries.length})</option>
            {speakerEntries.map(([sp, count]) => <option key={sp} value={sp}>{sp} ({count} mẫu)</option>)}
          </select>
        </label>
      </div>

      <div className="tm-table-wrap">
        <table className="tm-table" data-testid="thu-mau.samples-table">
          <thead>
            <tr><th>Mã người đọc</th><th>Từ mục tiêu</th><th>Nhóm âm</th><th>Kiểu đọc</th><th>Trạng thái WAV</th></tr>
          </thead>
          <tbody>
            {recentItems.length === 0 ? (
              <tr><td colSpan={5}>Chưa có mẫu thu nào trong phiên hiện tại.</td></tr>
            ) : (
              recentItems.map(item => (
                <tr key={item.id}>
                  <td><strong>{item.speakerId}</strong></td>
                  <td>{item.word}</td>
                  <td>{formatStudioPairGroupVi(item.pairGroup)}</td>
                  <td>{formatStudioReadingKindVi(item.kind)}</td>
                  <td>
                    <span className={item.hasAudio ? 'tm-badge tm-badge-ok' : 'tm-badge tm-badge-warn'}>
                      {item.hasAudio ? `WAV 16kHz · ${item.durationSeconds ?? 0}s` : 'Chờ tải âm thanh'}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
