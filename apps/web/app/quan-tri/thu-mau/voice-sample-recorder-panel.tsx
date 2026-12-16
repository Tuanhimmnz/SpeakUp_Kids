'use client';

import React from 'react';
import { PopIcon } from '../../_ui/icons';
import type { StudioPairReferenceAudio } from './studio-reference-audio';
import type { StudioRecordedWavClip } from './wav-16k-recorder';
import type { StudioOnnxVerifySummary, WavQualityPrecheckResult } from './wav-quality-precheck';
import {
  NORTHERN_WORD_PAIRS_100,
  STUDIO_GROUP_FILTERS,
  STUDIO_READING_KINDS,
  formatStudioPairGroupVi,
  formatStudioReadingKindVi,
  type StudioTopGroupKey,
  type StudioWordPairItem,
} from './word-pairs-catalog';

export interface VoiceSampleRecorderPanelProps {
  speakerId: string;
  speakerReason: string;
  consentConfirmed: boolean;
  canRecord: boolean;
  groupFilter: 'all' | StudioTopGroupKey;
  unrecordedOnly?: boolean;
  unrecordedInGroupCount?: number;
  autoAdvanceOnSave?: boolean;
  filteredPairs: readonly StudioWordPairItem[];
  selectedPair: StudioWordPairItem;
  readingKind: string;
  referenceAudio?: StudioPairReferenceAudio | null;
  isPlayingReference?: boolean;
  isRecording: boolean;
  recordedClip: StudioRecordedWavClip | null;
  recordedAudioUrl: string;
  qualityResult?: WavQualityPrecheckResult | null;
  onnxSummary?: StudioOnnxVerifySummary | null;
  onnxBusy?: boolean;
  saveBusy: boolean;
  onChangeSpeakerId: (val: string) => void;
  onChangeConsent: (checked: boolean) => void;
  onSelectGroupFilter: (flt: 'all' | StudioTopGroupKey) => void;
  onToggleUnrecordedOnly?: () => void;
  onChangeAutoAdvance?: (enabled: boolean) => void;
  onSelectPairId: (pairId: string) => void;
  onSelectReadingKind: (kind: string) => void;
  onToggleReferenceAudio?: () => void;
  onStartRecord: () => void;
  onStopRecord: () => void;
  onVerifyOnnx?: () => void;
  onSaveSample: () => void;
}

export function VoiceSampleRecorderPanel({
  speakerId, speakerReason, consentConfirmed, canRecord,
  groupFilter, unrecordedOnly = false,
  unrecordedInGroupCount = NORTHERN_WORD_PAIRS_100.length,
  autoAdvanceOnSave = false,
  filteredPairs, selectedPair, readingKind,
  referenceAudio = null, isPlayingReference = false,
  isRecording, recordedClip, recordedAudioUrl,
  qualityResult = null, onnxSummary = null, onnxBusy = false, saveBusy,
  onChangeSpeakerId, onChangeConsent, onSelectGroupFilter,
  onToggleUnrecordedOnly, onChangeAutoAdvance, onSelectPairId, onSelectReadingKind,
  onToggleReferenceAudio, onStartRecord, onStopRecord, onVerifyOnnx, onSaveSample,
}: VoiceSampleRecorderPanelProps) {
  const hasMatchingPairs = filteredPairs.length > 0;
  const referenceButtonLabel = !referenceAudio
    ? 'Chưa có mẫu thu sẵn'
    : isPlayingReference
      ? 'Dừng nghe mẫu'
      : referenceAudio.isCarrierCompound
        ? `Nghe mẫu chuẩn Bắc («${referenceAudio.spokenText}»)`
        : 'Nghe mẫu chuẩn Bắc';

  return (
    <>
      <section className="tm-card" aria-labelledby="tm-step1-heading" data-testid="thu-mau.step1-consent">
        <div className="tm-section-head">
          <div>
            <p className="tm-eyebrow">BƯỚC 1 · ĐỒNG THUẬN THU MẪU &amp; ẨN DANH HÓA</p>
            <h1 id="tm-step1-heading" className="tm-title">Phiếu đồng ý &amp; Mã người đọc ẩn danh</h1>
          </div>
          <span className={canRecord ? 'tm-badge tm-badge-ok' : 'tm-badge tm-badge-warn'}>
            {canRecord ? 'Sẵn sàng ghi âm' : 'Cần mã ẩn danh & xác nhận đồng ý'}
          </span>
        </div>

        <div className="tm-form-grid">
          <label className="tm-field">
            <span>Mã người đọc ẩn danh (không nhập tên thật, email hay số điện thoại)</span>
            <input
              type="text"
              className="tm-input"
              placeholder="nguoidoc_01"
              value={speakerId}
              maxLength={32}
              onChange={e => onChangeSpeakerId(e.target.value)}
              data-testid="thu-mau.speaker-id-input"
            />
            <small className="tm-subtitle">{speakerReason}</small>
          </label>

          <label className="tm-consent-row">
            <input
              type="checkbox"
              className="tm-consent-checkbox"
              checked={consentConfirmed}
              onChange={e => onChangeConsent(e.target.checked)}
              data-testid="thu-mau.consent-checkbox"
            />
            <span>
              Người đọc (hoặc phụ huynh của trẻ) đã đọc quy trình và đồng ý ghi âm mẫu vào kho giọng đọc ẩn danh
            </span>
          </label>
        </div>
      </section>

      <section className="tm-card" aria-labelledby="tm-step2-heading" data-testid="thu-mau.step2-recorder">
        <div className="tm-section-head">
          <div>
            <p className="tm-eyebrow">BƯỚC 2 · THU ÂM CẶP TỐI THIỂU (16 KHZ MONO 16-BIT PCM WAV)</p>
            <h2 id="tm-step2-heading" className="tm-title">Chọn nhóm âm, cặp từ (1..100) và kiểu đọc mẫu</h2>
          </div>
          <span className="tm-badge tm-badge-ok">16000 Hz · Mono · RIFF WAV</span>
        </div>

        <div className="tm-filter-pills" role="group" aria-label="Lọc theo nhóm âm">
          {STUDIO_GROUP_FILTERS.map(flt => (
            <button
              key={flt.id}
              type="button"
              className={groupFilter === flt.id ? 'tm-filter-pill tm-filter-pill-active' : 'tm-filter-pill'}
              aria-pressed={groupFilter === flt.id}
              onClick={() => onSelectGroupFilter(flt.id)}
              data-testid={`thu-mau.group-filter.${flt.id}`}
            >
              {flt.label}
            </button>
          ))}
          <button
            type="button"
            className={unrecordedOnly ? 'tm-filter-pill tm-filter-pill-active' : 'tm-filter-pill'}
            aria-pressed={unrecordedOnly}
            onClick={onToggleUnrecordedOnly}
            data-testid="thu-mau.filter-unrecorded"
          >
            Chỉ hiện cặp chưa thu ({unrecordedInGroupCount})
          </button>
        </div>

        <div className="tm-form-grid">
          <label className="tm-field">
            <span>Cặp từ tối thiểu ({filteredPairs.length} cặp trong bộ lọc)</span>
            <select
              className="tm-select"
              disabled={!hasMatchingPairs}
              value={hasMatchingPairs ? selectedPair.id : ''}
              onChange={e => onSelectPairId(e.target.value)}
              data-testid="thu-mau.pair-select"
            >
              {hasMatchingPairs ? (
                filteredPairs.map(pair => (
                  <option key={pair.id} value={pair.id}>
                    #{String(pair.index).padStart(3, '0')} [{formatStudioPairGroupVi(pair.pairGroup)}] {pair.target} / {pair.foil}
                  </option>
                ))
              ) : (
                <option value="">Đã thu đủ toàn bộ cặp từ trong nhóm đang lọc</option>
              )}
            </select>
          </label>

          <label className="tm-field">
            <span>Kiểu đọc mẫu (nhãn kiểm định thuật toán)</span>
            <select
              className="tm-select"
              value={readingKind}
              onChange={e => onSelectReadingKind(e.target.value)}
              data-testid="thu-mau.kind-select"
            >
              {STUDIO_READING_KINDS.map(kind => (
                <option key={kind.value} value={kind.value}>
                  {kind.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="tm-prompt-box" data-testid="thu-mau.prompt-box">
          {hasMatchingPairs ? (
            <>
              <div className="tm-word-pair">
                <span className="tm-word-target">Từ đích: {selectedPair.target}</span>
                <span className="tm-word-foil">Đối lập tối thiểu: {selectedPair.foil}</span>
                <span className="tm-chip">Nhóm: {formatStudioPairGroupVi(selectedPair.pairGroup)}</span>
              </div>
              <p className="tm-hint">{selectedPair.articulatoryHint}</p>
              <small className="tm-subtitle">
                {readingKind === 'dung'
                  ? `Hướng dẫn: Đọc rõ tiếng chuẩn giọng Bắc "${selectedPair.target}".`
                  : `Hướng dẫn: Đọc mẫu biến thể "${selectedPair.foil}" cho mục tiêu "${selectedPair.target}" (${formatStudioReadingKindVi(readingKind)}).`}
              </small>
            </>
          ) : (
            <p className="tm-hint">
              Nhóm âm này đã có đủ mẫu âm thanh WAV 16 kHz. Tắt lọc Chỉ hiện cặp chưa thu hoặc chọn nhóm âm khác để tiếp tục ghi âm bổ sung.
            </p>
          )}
        </div>

        <label className="tm-consent-row">
          <input
            type="checkbox"
            className="tm-consent-checkbox"
            checked={autoAdvanceOnSave}
            onChange={e => onChangeAutoAdvance?.(e.target.checked)}
            data-testid="thu-mau.auto-advance-toggle"
          />
          <span>Tự chuyển sang cặp chưa thu kế tiếp sau khi lưu</span>
        </label>

        <div className="tm-recorder-bar">
          <button
            type="button"
            className={isPlayingReference ? 'tm-btn tm-btn-primary' : 'tm-btn tm-btn-secondary'}
            disabled={!hasMatchingPairs || !referenceAudio || isRecording}
            title={!referenceAudio ? 'Cặp từ này chưa gắn tệp giọng mẫu đối chiếu' : isRecording ? 'Đang thu âm, vui lòng dừng thu trước khi nghe mẫu' : undefined}
            aria-pressed={Boolean(referenceAudio && isPlayingReference)}
            onClick={onToggleReferenceAudio}
            data-testid="thu-mau.play-reference-btn"
          >
            <PopIcon name={isPlayingReference ? 'stop' : 'volume-wave'} size={16} />
            <span>{referenceButtonLabel}</span>
          </button>

          {!isRecording ? (
            <button
              type="button"
              className="tm-btn tm-btn-record"
              disabled={!canRecord || !hasMatchingPairs || saveBusy}
              title={!canRecord ? 'Vui lòng nhập mã ẩn danh hợp lệ và tích đồng ý ghi âm ở Bước 1 trước khi thu' : !hasMatchingPairs ? 'Chưa có cặp từ nào khớp bộ lọc hiện tại' : undefined}
              onClick={onStartRecord}
              data-testid="thu-mau.record-btn"
            >
              <PopIcon name="mic" size={16} />
              <span>Bắt đầu thu WAV 16 kHz</span>
            </button>
          ) : (
            <button
              type="button"
              className="tm-btn tm-btn-stop"
              onClick={onStopRecord}
              data-testid="thu-mau.stop-btn"
            >
              <PopIcon name="stop" size={16} />
              <span>Dừng &amp; đóng gói WAV</span>
            </button>
          )}

          {recordedAudioUrl && (
            <audio controls src={recordedAudioUrl} className="tm-audio-player" data-testid="thu-mau.preview-audio" />
          )}

          {recordedClip && (
            <span className="tm-wav-meta" data-testid="thu-mau.wav-meta">
              {recordedClip.header.sampleRate} Hz · {recordedClip.header.channels} kênh · {recordedClip.header.bitsPerSample}-bit · {recordedClip.header.durationSeconds}s
            </span>
          )}

          <button
            type="button"
            className={recordedClip ? 'tm-btn tm-btn-primary' : 'tm-btn tm-btn-secondary'}
            disabled={!canRecord || !hasMatchingPairs || !recordedClip || saveBusy}
            title={!canRecord ? 'Vui lòng tích đồng ý ghi âm ở Bước 1' : !recordedClip ? 'Hãy thu âm một mẫu trước khi bấm lưu' : undefined}
            onClick={onSaveSample}
            data-testid="thu-mau.save-sample-btn"
          >
            <PopIcon name="check" size={16} />
            <span>{saveBusy ? 'Đang tải lên…' : 'Lưu mẫu vào kho dữ liệu'}</span>
          </button>
        </div>
        {(!canRecord || !recordedClip) && !isRecording && (
          <p className="tm-hint" data-testid="thu-mau.disabled-reason">
            {!canRecord
              ? 'Cần nhập mã ẩn danh hợp lệ và tích xác nhận đồng ý ở Bước 1 để mở nút thu âm.'
              : 'Thu âm một lượt giọng đọc ở trên để mở khóa nút lưu mẫu vào kho dữ liệu.'}
          </p>
        )}

        {(qualityResult || recordedClip) && (
          <div className="tm-qc-row">
            {qualityResult && (
              <span
                className={qualityResult.ok ? 'tm-badge tm-badge-ok' : 'tm-badge tm-badge-warn'}
                data-testid="thu-mau.quality-badge"
              >
                {qualityResult.labelVi}
              </span>
            )}
            <button
              type="button"
              className="tm-btn tm-btn-secondary"
              disabled={!recordedClip || onnxBusy}
              onClick={onVerifyOnnx}
              data-testid="thu-mau.verify-onnx-btn"
            >
              <PopIcon name="sparkles" size={16} />
              <span>{onnxBusy ? 'Đang kiểm tra ONNX…' : 'Kiểm tra khớp âm ONNX'}</span>
            </button>
            {onnxSummary && (
              <span
                className={onnxSummary.matchedTarget ? 'tm-badge tm-badge-ok' : 'tm-badge tm-badge-warn'}
                data-testid="thu-mau.onnx-result"
              >
                {onnxSummary.summaryVi}
              </span>
            )}
          </div>
        )}
      </section>
    </>
  );
}
