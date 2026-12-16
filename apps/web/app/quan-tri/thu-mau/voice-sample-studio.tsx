'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import type { VoiceSampleExportManifestResponseType, VoiceSampleListResponseType } from '@speakup/contracts';
import { AdultAuthPanel } from '../../components/adult-auth-panel';
import { resolveApiBaseUrl } from '../../_ui/api-url';
import { PopIcon } from '../../_ui/icons';
import { clearAppSession, getAppSession, setAppSession, subscribeMemorySession, type SessionUser } from '../../_ui/session-store';
import { exportStudioManifestFromApi, isVoiceSampleStudioAuthorizedRole, loadAuthorizedStudioSamplesFromApi, resolveStudioPairReferenceAudio, useStudioReferenceAudioPlayer, validateStudioSpeakerSlug } from './studio-reference-audio';
import { VoiceSampleDatasetPanel, computeStudio100PairCoverage, resolveNextAutoAdvancePairId } from './voice-sample-dataset-panel';
import { VoiceSampleRecorderPanel } from './voice-sample-recorder-panel';
import { startStudioWav16kCapture, type ActiveStudioCaptureSession, type StudioRecordedWavClip } from './wav-16k-recorder';
import { analyzeStudioWav16kQuality, appendStudioSessionTake, buildStudioSessionTake, runStudioBatchOnnxAudit, uploadStudioRecordedSample, verifyStudioSampleWithOnnx, type StudioBatchOnnxAuditSummary, type StudioOnnxVerifySummary, type StudioSessionRecordedTake, type WavQualityPrecheckResult } from './wav-quality-precheck';
import { NORTHERN_WORD_PAIRS_100, formatStudioReadingKindVi, type StudioTopGroupKey } from './word-pairs-catalog';

export { isVoiceSampleStudioAuthorizedRole, loadAuthorizedStudioSamplesFromApi, resolveStudioPairReferenceAudio, validateStudioSpeakerSlug } from './studio-reference-audio';

const DEFAULT_API_URL = resolveApiBaseUrl(process.env.NEXT_PUBLIC_API_URL);
const isSameStudioUser = (a?: SessionUser | null, b?: SessionUser | null): boolean =>
  a === b || Boolean(a && b && a.userId === b.userId && a.role === b.role);

export interface VoiceSampleStudioProps {
  apiBaseUrl?: string; initialToken?: string; initialUser?: SessionUser | null;
  initialSampleList?: VoiceSampleListResponseType | null;
  initialExportManifest?: VoiceSampleExportManifestResponseType | null;
  initialRecordedClip?: StudioRecordedWavClip | null;
  initialQualityResult?: WavQualityPrecheckResult | null;
  initialAutoAdvance?: boolean; initialSpeakerFilter?: string;
  initialSessionTakes?: readonly StudioSessionRecordedTake[];
  initialBatchAudit?: StudioBatchOnnxAuditSummary | null;
  autoFetch?: boolean;
}

export function VoiceSampleStudio({
  apiBaseUrl = DEFAULT_API_URL, initialToken, initialUser,
  initialSampleList = null, initialExportManifest = null,
  initialRecordedClip = null, initialQualityResult = null,
  initialAutoAdvance = false, initialSpeakerFilter = 'ALL',
  initialSessionTakes, initialBatchAudit = null, autoFetch = true,
}: VoiceSampleStudioProps) {
  const sessionSnap = getAppSession();
  const [token, setToken] = useState<string>(() => initialToken ?? sessionSnap.token);
  const [user, setUser] = useState<SessionUser | null>(() => initialUser ?? sessionSnap.user ?? null);
  const [speakerId, setSpeakerId] = useState('nguoidoc_01');
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [groupFilter, setGroupFilter] = useState<'all' | StudioTopGroupKey>('all');
  const [unrecordedOnly, setUnrecordedOnly] = useState(false);
  const [autoAdvanceOnSave, setAutoAdvanceOnSave] = useState<boolean>(initialAutoAdvance);
  const [speakerTableFilter, setSpeakerTableFilter] = useState<string>(initialSpeakerFilter);
  const [selectedPairId, setSelectedPairId] = useState<string>(NORTHERN_WORD_PAIRS_100[0]!.id);
  const [readingKind, setReadingKind] = useState<string>('dung');
  const [isRecording, setIsRecording] = useState(false);
  const [recordedClip, setRecordedClip] = useState<StudioRecordedWavClip | null>(initialRecordedClip);
  const [recordedAudioUrl, setRecordedAudioUrl] = useState('');
  const [qualityResult, setQualityResult] = useState<WavQualityPrecheckResult | null>(initialQualityResult);
  const [onnxSummary, setOnnxSummary] = useState<StudioOnnxVerifySummary | null>(null);
  const [onnxBusy, setOnnxBusy] = useState(false);
  const [sessionTakes, setSessionTakes] = useState<StudioSessionRecordedTake[]>(() => [...(initialSessionTakes ?? [])]);
  const [batchAudit, setBatchAudit] = useState<StudioBatchOnnxAuditSummary | null>(initialBatchAudit);
  const [batchVerifyBusy, setBatchVerifyBusy] = useState(false);
  const [sampleList, setSampleList] = useState<VoiceSampleListResponseType | null>(initialSampleList);
  const [exportManifest, setExportManifest] = useState<VoiceSampleExportManifestResponseType | null>(initialExportManifest);
  const [saveBusy, setSaveBusy] = useState(false);
  const [refreshBusy, setRefreshBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const activeCaptureRef = useRef<ActiveStudioCaptureSession | null>(null);
  const previewUrlRef = useRef('');
  const autoFetchedTokenRef = useRef('');

  useEffect(() => {
    if (initialToken !== undefined) return;
    return subscribeMemorySession(() => {
      const snap = getAppSession();
      setToken(prev => (prev === snap.token ? prev : snap.token));
      setUser(prev => (isSameStudioUser(prev, snap.user) ? prev : snap.user));
    });
  }, [initialToken]);

  const revokePreviewUrl = useCallback(() => {
    if (previewUrlRef.current) { URL.revokeObjectURL(previewUrlRef.current); previewUrlRef.current = ''; }
    setRecordedAudioUrl('');
  }, []);

  useEffect(() => () => { activeCaptureRef.current?.cancel(); revokePreviewUrl(); }, [revokePreviewUrl]);

  const userId = user?.userId ?? null;
  const userRole = user?.role ?? null;
  const isAuthorizedRole = isVoiceSampleStudioAuthorizedRole(userRole);
  const resetExpiredStudioSession = useCallback((message: string) => {
    autoFetchedTokenRef.current = '';
    clearAppSession(); setToken(''); setUser(null); setSampleList(null); setError(message);
  }, []);
  const syncStudioUser = useCallback((authToken: string, nextUser: SessionUser | null) => {
    if (!nextUser) return;
    setUser(prev => (isSameStudioUser(prev, nextUser) ? prev : nextUser));
    const snap = getAppSession();
    if (snap.token !== authToken || !isSameStudioUser(snap.user, nextUser)) setAppSession(authToken, nextUser, true);
  }, []);

  const fetchStudioSamples = useCallback(async (authToken: string, knownRole?: string | null): Promise<VoiceSampleListResponseType | null> => {
    if (!authToken || (knownRole && !isVoiceSampleStudioAuthorizedRole(knownRole))) return null;
    setRefreshBusy(true); setError('');
    try {
      const res = await loadAuthorizedStudioSamplesFromApi({ apiBaseUrl, authToken, knownRole });
      if (res.kind === 'unauthorized') { resetExpiredStudioSession(res.message); return null; }
      if (res.kind === 'forbidden_role') { syncStudioUser(authToken, res.user); return null; }
      if (res.kind === 'error') { setError(res.message); return null; }
      if (res.kind === 'ok') {
        syncStudioUser(authToken, res.user);
        setSampleList(res.sampleList);
        return res.sampleList;
      }
      return null;
    } finally { setRefreshBusy(false); }
  }, [apiBaseUrl, resetExpiredStudioSession, syncStudioUser]);

  useEffect(() => {
    if (!token) { autoFetchedTokenRef.current = ''; return; }
    if (!autoFetch || initialSampleList) return;
    if (userRole && !isVoiceSampleStudioAuthorizedRole(userRole)) return;
    if (autoFetchedTokenRef.current === token) return;
    autoFetchedTokenRef.current = token;
    void fetchStudioSamples(token, userRole);
  }, [autoFetch, token, userId, userRole, initialSampleList, fetchStudioSamples]);

  const coverage = useMemo(() => computeStudio100PairCoverage(sampleList?.items, selectedPairId), [sampleList?.items, selectedPairId]);
  const groupPairs = useMemo(() => (groupFilter === 'all' ? NORTHERN_WORD_PAIRS_100 : NORTHERN_WORD_PAIRS_100.filter(p => p.group === groupFilter)), [groupFilter]);
  const unrecordedGroupPairs = useMemo(() => groupPairs.filter(p => !coverage.coveredPairIds.has(p.id)), [coverage.coveredPairIds, groupPairs]);
  const filteredPairs = useMemo(() => (unrecordedOnly ? unrecordedGroupPairs : groupPairs), [groupPairs, unrecordedGroupPairs, unrecordedOnly]);
  const selectedPair = useMemo(
    () => filteredPairs.find(p => p.id === selectedPairId) ?? filteredPairs[0] ?? groupPairs[0] ?? NORTHERN_WORD_PAIRS_100[0]!,
    [filteredPairs, groupPairs, selectedPairId],
  );
  const referenceAudio = useMemo(() => resolveStudioPairReferenceAudio(selectedPair), [selectedPair]);
  const { isPlayingReference, stopReferenceAudio, toggleReferenceAudio } = useStudioReferenceAudioPlayer(
    `${groupFilter}:${unrecordedOnly}:${selectedPair.id}:${readingKind}`,
  );
  const speakerValidation = useMemo(() => validateStudioSpeakerSlug(speakerId), [speakerId]);
  const canRecord = speakerValidation.valid && consentConfirmed;
  const activeBatchTakes = useMemo<readonly StudioSessionRecordedTake[]>(
    () => !recordedClip ? sessionTakes : [...sessionTakes, buildStudioSessionTake({
      sampleId: `draft:${selectedPair.id}:${readingKind}`, speakerId, pairId: selectedPair.id,
      targetWord: selectedPair.target, foilWord: selectedPair.foil,
      pairGroup: selectedPair.pairGroup, kind: readingKind, wavBlob: recordedClip.blob,
    })],
    [readingKind, recordedClip, selectedPair, sessionTakes, speakerId],
  );

  function clearRecordedDraft() {
    stopReferenceAudio(); revokePreviewUrl();
    setRecordedClip(null); setQualityResult(null); setOnnxSummary(null);
  }

  async function handleStartRecord() {
    if (!canRecord || isRecording || filteredPairs.length === 0) return;
    clearRecordedDraft(); setError(''); setNotice('');
    try {
      activeCaptureRef.current = await startStudioWav16kCapture();
      setIsRecording(true);
    } catch (err) { setError(err instanceof Error ? err.message : 'Không mở được micro.'); }
  }

  async function handleStopRecord() {
    const active = activeCaptureRef.current;
    if (!active) return;
    activeCaptureRef.current = null; setIsRecording(false);
    try {
      const clip = await active.stop();
      const qc = analyzeStudioWav16kQuality(await clip.blob.arrayBuffer());
      const url = URL.createObjectURL(clip.blob);
      previewUrlRef.current = url;
      setRecordedClip(clip); setQualityResult(qc); setOnnxSummary(null); setRecordedAudioUrl(url);
    } catch (err) { setError(err instanceof Error ? err.message : 'Không thể đóng gói WAV 16 kHz.'); }
  }

  async function handleVerifyOnnx() {
    if (!recordedClip || onnxBusy) return;
    setOnnxBusy(true); setError('');
    try {
      const expectedSpoken = readingKind === 'dung' ? selectedPair.target : selectedPair.foil;
      const contrastSpoken = readingKind === 'dung' ? selectedPair.foil : selectedPair.target;
      setOnnxSummary(await verifyStudioSampleWithOnnx({
        apiBaseUrl, authToken: token, wavBlob: recordedClip.blob,
        targetText: expectedSpoken, contrastText: contrastSpoken,
      }));
    } catch (err) { setError(err instanceof Error ? err.message : 'Chưa kiểm tra được khớp âm ONNX.'); }
    finally { setOnnxBusy(false); }
  }

  async function handleBatchVerifySession() {
    if (batchVerifyBusy || activeBatchTakes.length === 0) return;
    setBatchVerifyBusy(true); setError('');
    try {
      const res = await runStudioBatchOnnxAudit({ apiBaseUrl, authToken: token, takes: activeBatchTakes });
      setBatchAudit(res); setNotice(res.summaryVi);
    } catch (err) { setError(err instanceof Error ? err.message : 'Chưa hậu kiểm được phiên thu.'); }
    finally { setBatchVerifyBusy(false); }
  }

  async function handleSaveRecordedSample() {
    if (!token || !recordedClip || !canRecord || filteredPairs.length === 0 || saveBusy) return;
    setSaveBusy(true); setError(''); setNotice('');
    try {
      const savedPair = selectedPair;
      const savedBlob = recordedClip.blob;
      const uploaded = await uploadStudioRecordedSample({
        apiBaseUrl, authToken: token, speakerId, word: savedPair.target,
        pairGroup: savedPair.pairGroup, kind: readingKind, wavBlob: savedBlob,
      });
      setSessionTakes(prev => appendStudioSessionTake(prev, buildStudioSessionTake({
        sampleId: uploaded.id, speakerId: uploaded.speakerId, pairId: savedPair.id,
        targetWord: savedPair.target, foilWord: savedPair.foil,
        pairGroup: savedPair.pairGroup, kind: uploaded.kind, wavBlob: savedBlob,
      })));
      setBatchAudit(null);
      setNotice(`Đã lưu mẫu "${uploaded.word}" (${formatStudioReadingKindVi(uploaded.kind)} · ${uploaded.durationSeconds ?? 0}s) cho ${uploaded.speakerId}.`);
      clearRecordedDraft();
      const refreshed = await fetchStudioSamples(token);
      if (autoAdvanceOnSave) {
        const nextPairId = resolveNextAutoAdvancePairId({
          items: refreshed?.items ?? [uploaded, ...(sampleList?.items ?? [])],
          currentPairId: savedPair.id, groupFilter,
        });
        if (nextPairId) setSelectedPairId(nextPairId);
      }
    } catch (err) { setError(err instanceof Error ? err.message : 'Không lưu được mẫu thu.'); }
    finally { setSaveBusy(false); }
  }

  async function handleExportDatasetJson() {
    if (!token || exportBusy) return;
    setExportBusy(true); setError('');
    try {
      setExportManifest(await exportStudioManifestFromApi(apiBaseUrl, token));
      setNotice('Đã xuất bộ dữ liệu JSON (tỷ lệ 60/20/20 Train / Val / Test tách theo người đọc).');
    } catch (err) { setError(err instanceof Error ? err.message : 'Không thể xuất bộ dữ liệu lúc này.'); }
    finally { setExportBusy(false); }
  }

  return (
    <>
      <a href="#speakup-main-content" className="tm-skip-link" data-testid="thu-mau.skip-link">Chuyển đến nội dung chính</a>
      <main id="speakup-main-content" tabIndex={-1} className="tm-shell" data-testid="thu-mau.page">
        <header className="tm-topbar">
          <div className="tm-brand">
            <PopIcon name="mic" size={22} />
            <div>
              <strong>SpeakUp Kids · Phòng Thu Mẫu Giọng Bắc (16 kHz PCM WAV)</strong>
              <span className="tm-subtitle">100 cặp tối thiểu miền Bắc · Kiểm định tách biệt người đọc</span>
            </div>
          </div>
          <nav className="tm-topbar-actions" aria-label="Điều hướng phòng thu mẫu">
            <Link href="/workspace" className="tm-btn tm-btn-secondary"><PopIcon name="sliders" size={16} /><span>Không gian Quản trị</span></Link>
            <Link href="/phu-huynh" className="tm-btn tm-btn-secondary"><PopIcon name="users" size={16} /><span>Trang Phụ huynh</span></Link>
          </nav>
        </header>

        {!token || (user && !isAuthorizedRole) ? (
          <section className="tm-card tm-gate-card" data-testid="thu-mau.auth-prompt">
            {error && <p className="tm-error" role="alert" data-testid="thu-mau.error">{error}</p>}
            <p className="tm-eyebrow">YÊU CẦU QUYỀN QUẢN TRỊ HOẶC BIÊN TẬP</p>
            <h1 className="tm-title">Đăng nhập Quản trị viên hoặc Biên tập viên để mở Phòng thu mẫu</h1>
            <p className="tm-subtitle">{token && user && !isAuthorizedRole ? 'Tài khoản hiện tại chưa có quyền Quản trị hoặc Biên tập. Vui lòng đăng nhập bằng tài khoản có thẩm quyền.' : 'Đăng nhập trực tiếp bên dưới hoặc mở Không gian Quản trị để vào Phòng thu mẫu.'}</p>
            <Link href="/workspace" className="tm-btn tm-btn-secondary" data-testid="thu-mau.workspace-login-link"><PopIcon name="lock" size={16} /><span>Mở Không gian Quản trị</span></Link>
            <div className="tm-inline-auth" data-testid="thu-mau.inline-auth">
              <AdultAuthPanel apiUrl={apiBaseUrl} onAuthenticated={nextToken => { setError(''); setUser(null); autoFetchedTokenRef.current = nextToken; setToken(nextToken); void fetchStudioSamples(nextToken, null); }} />
            </div>
          </section>
        ) : (
          <>
            {notice && <p className="tm-notice" role="status">{notice}</p>}
            {error && <p className="tm-error" role="alert" data-testid="thu-mau.error">{error}</p>}
            <VoiceSampleRecorderPanel
              speakerId={speakerId} speakerReason={speakerValidation.reason} consentConfirmed={consentConfirmed} canRecord={canRecord}
              groupFilter={groupFilter} unrecordedOnly={unrecordedOnly} unrecordedInGroupCount={unrecordedGroupPairs.length} autoAdvanceOnSave={autoAdvanceOnSave}
              filteredPairs={filteredPairs} selectedPair={selectedPair} readingKind={readingKind}
              referenceAudio={referenceAudio} isPlayingReference={isPlayingReference} isRecording={isRecording} recordedClip={recordedClip}
              recordedAudioUrl={recordedAudioUrl} qualityResult={qualityResult} onnxSummary={onnxSummary} onnxBusy={onnxBusy} saveBusy={saveBusy}
              onChangeSpeakerId={setSpeakerId} onChangeConsent={setConsentConfirmed}
              onSelectGroupFilter={nextGroup => {
                clearRecordedDraft(); setGroupFilter(nextGroup);
                const pool = nextGroup === 'all' ? NORTHERN_WORD_PAIRS_100 : NORTHERN_WORD_PAIRS_100.filter(p => p.group === nextGroup);
                const nextFirst = (unrecordedOnly ? pool.filter(p => !coverage.coveredPairIds.has(p.id)) : pool)[0];
                if (nextFirst) setSelectedPairId(nextFirst.id);
              }}
              onToggleUnrecordedOnly={() => {
                clearRecordedDraft();
                setUnrecordedOnly(prev => {
                  const next = !prev; const nextPool = next ? unrecordedGroupPairs : groupPairs;
                  if (nextPool[0] && !nextPool.some(p => p.id === selectedPairId)) setSelectedPairId(nextPool[0].id);
                  return next;
                });
              }}
              onChangeAutoAdvance={setAutoAdvanceOnSave}
              onSelectPairId={nextPairId => { clearRecordedDraft(); setSelectedPairId(nextPairId); }}
              onSelectReadingKind={nextKind => { clearRecordedDraft(); setReadingKind(nextKind); }}
              onToggleReferenceAudio={() => toggleReferenceAudio(referenceAudio)}
              onStartRecord={() => void handleStartRecord()} onStopRecord={() => void handleStopRecord()}
              onVerifyOnnx={() => void handleVerifyOnnx()} onSaveSample={() => void handleSaveRecordedSample()}
            />
            <VoiceSampleDatasetPanel
              sampleList={sampleList} exportManifest={exportManifest} selectedPairId={selectedPair.id}
              speakerFilter={speakerTableFilter} sessionTakeCount={activeBatchTakes.length}
              batchVerifyBusy={batchVerifyBusy} batchAudit={batchAudit} exportBusy={exportBusy} refreshBusy={refreshBusy}
              onChangeSpeakerFilter={setSpeakerTableFilter} onBatchVerifyOnnx={() => void handleBatchVerifySession()}
              onRefreshList={() => void fetchStudioSamples(token, userRole)} onExportManifest={() => void handleExportDatasetJson()}
              onJumpToPair={nextId => { clearRecordedDraft(); setGroupFilter('all'); setSelectedPairId(nextId); }}
            />
          </>
        )}
      </main>
    </>
  );
}
