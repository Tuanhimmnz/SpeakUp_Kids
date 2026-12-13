'use client';

import React from 'react';
import { PopIcon } from '../../_ui/icons';
import type { StudioRecordedWavClip } from './wav-16k-recorder';
import type {
  StudioOnnxVerifySummary,
  WavQualityPrecheckResult,
} from './wav-quality-precheck';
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
  filteredPairs: readonly StudioWordPairItem[];
  selectedPair: StudioWordPairItem;
  readingKind: string;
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
  onSelectPairId: (pairId: string) => void;
  onSelectReadingKind: (kind: string) => void;
  onStartRecord: () => void;
  onStopRecord: () => void;
  onVerifyOnnx?: () => void;
  onSaveSample: () => void;
}

export function VoiceSampleRecorderPanel({
  speakerId,
  speakerReason,
  consentConfirmed,
  canRecord,
  groupFilter,
  filteredPairs,
  selectedPair,
  readingKind,
  isRecording,
  recordedClip,
  recordedAudioUrl,
  qualityResult = null,
  onnxSummary = null,
  onnxBusy = false,
  saveBusy,
  onChangeSpeakerId,
  onChangeConsent,
  onSelectGroupFilter,
  onSelectPairId,
  onSelectReadingKind,
  onStartRecord,
  onStopRecord,
  onVerifyOnnx,
  onSaveSample,
}: VoiceSampleRecorderPanelProps) {
  return (
    <>
      <section
        className="tm-card"
        aria-labelledby="tm-step1-heading"
        data-testid="thu-mau.step1-consent"
      >
        <div className="tm-section-head">
          <div>
            <p className="tm-eyebrow">BƯỚC 1 · ĐẠO ĐỨC NGHIÊN CỨU &amp; ẨN DANH HÓA</p>
            <h1 id="tm-step1-heading" className="tm-title">
              Phiếu đồng ý &amp; Mã người đọc ẩn danh
            </h1>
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
              Người đọc (hoặc phụ huynh của trẻ) đã đọc quy trình và đồng ý ghi âm mẫu phục vụ
              nghiên cứu học thuật
            </span>
          </label>
        </div>
      </section>

      <section
        className="tm-card"
        aria-labelledby="tm-step2-heading"
        data-testid="thu-mau.step2-recorder"
      >
        <div className="tm-section-head">
          <div>
            <p className="tm-eyebrow">BƯỚC 2 · THU ÂM CẶP TỐI THIỂU (16 KHZ MONO 16-BIT PCM WAV)</p>
            <h2 id="tm-step2-heading" className="tm-title">
              Chọn nhóm âm, cặp từ (1..100) và kiểu đọc mẫu
            </h2>
          </div>
          <span className="tm-badge tm-badge-ok">16000 Hz · Mono · RIFF WAV</span>
        </div>

        <div className="tm-filter-pills" role="group" aria-label="Lọc theo nhóm âm">
          {STUDIO_GROUP_FILTERS.map(flt => (
            <button
              key={flt.id}
              type="button"
              className={
                groupFilter === flt.id ? 'tm-filter-pill tm-filter-pill-active' : 'tm-filter-pill'
              }
              aria-pressed={groupFilter === flt.id}
              onClick={() => {
                onSelectGroupFilter(flt.id);
                const first =
                  flt.id === 'all'
                    ? NORTHERN_WORD_PAIRS_100[0]
                    : NORTHERN_WORD_PAIRS_100.find(p => p.group === flt.id);
                if (first) onSelectPairId(first.id);
              }}
              data-testid={`thu-mau.group-filter.${flt.id}`}
            >
              {flt.label}
            </button>
          ))}
        </div>

        <div className="tm-form-grid">
          <label className="tm-field">
            <span>Cặp từ tối thiểu ({filteredPairs.length} cặp trong bộ lọc)</span>
            <select
              className="tm-select"
              value={selectedPair.id}
              onChange={e => onSelectPairId(e.target.value)}
              data-testid="thu-mau.pair-select"
            >
              {filteredPairs.map(pair => (
                <option key={pair.id} value={pair.id}>
                  #{String(pair.index).padStart(3, '0')} [{formatStudioPairGroupVi(pair.pairGroup)}]{' '}
                  {pair.target} / {pair.foil}
                </option>
              ))}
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
        </div>

        <div className="tm-recorder-bar">
          {!isRecording ? (
            <button
              type="button"
              className="tm-btn tm-btn-record"
              disabled={!canRecord || saveBusy}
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
            <audio
              controls
              src={recordedAudioUrl}
              className="tm-audio-player"
              data-testid="thu-mau.preview-audio"
            />
          )}

          {recordedClip && (
            <span className="tm-wav-meta" data-testid="thu-mau.wav-meta">
              {recordedClip.header.sampleRate} Hz · {recordedClip.header.channels} kênh ·{' '}
              {recordedClip.header.bitsPerSample}-bit · {recordedClip.header.durationSeconds}s
            </span>
          )}

          <button
            type="button"
            className="tm-btn tm-btn-primary"
            disabled={!canRecord || !recordedClip || saveBusy}
            onClick={onSaveSample}
            data-testid="thu-mau.save-sample-btn"
          >
            <PopIcon name="check" size={16} />
            <span>{saveBusy ? 'Đang tải lên…' : 'Lưu mẫu vào kho dữ liệu'}</span>
          </button>
        </div>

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
                className={
                  onnxSummary.matchedTarget ? 'tm-badge tm-badge-ok' : 'tm-badge tm-badge-warn'
                }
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
