'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { PopIcon, type PopIconName } from './icons';
import {
  acquireIosSafeMicStream,
  createUnlockedAudioContextInGesture,
  ensureAudioContextRunning,
  safeCloseAudioContext,
  stopMediaStreamTracks,
} from './ios-safe-audio';

export interface OnboardingChild {
  id: string;
  nickname: string;
  ageBand: string;
  consentActive: boolean;
  dataEpoch: number;
  focusPhonemePairs?: string[];
  learnerProfile?: 'NORTH_STANDARD' | 'ETHNIC_MINORITY';
}

export const ONBOARDING_SOUND_GOALS: ReadonlyArray<{
  id: string;
  pairValue: string | null;
  label: string;
  icon: PopIconName;
  testId: string;
  isCodaGroup?: boolean;
}> = [
  {
    id: 'l-n',
    pairValue: 'l/n',
    label: 'L / N · Nón Lá',
    icon: 'sparkles',
    testId: 'onboarding.goal.l-n',
  },
  {
    id: 'tr-ch',
    pairValue: 'tr/ch',
    label: 'TR / CH',
    icon: 'sun',
    testId: 'onboarding.goal.tr-ch',
  },
  {
    id: 's-x',
    pairValue: 's/x',
    label: 'S / X',
    icon: 'star',
    testId: 'onboarding.goal.s-x',
  },
  {
    id: 'r-d-gi',
    pairValue: 'r/d/gi',
    label: 'R / D / GI',
    icon: 'bird',
    testId: 'onboarding.goal.r-d-gi',
  },
  {
    id: 'ng-ngh',
    pairValue: 'ng/ngh',
    label: 'NG / NGH',
    icon: 'layers',
    testId: 'onboarding.goal.ng-ngh',
  },
  {
    id: 'c-k-q',
    pairValue: 'c/k/q',
    label: 'C / K / Q',
    icon: 'book',
    testId: 'onboarding.goal.c-k-q',
  },
  {
    id: 'hoi-nga',
    pairValue: 'hỏi/ngã',
    label: 'Dấu hỏi / ngã',
    icon: 'music',
    testId: 'onboarding.goal.hoi-nga',
  },
  {
    id: 'n-ng',
    pairValue: 'n/ng',
    label: '-N / -NG',
    icon: 'volume-wave',
    testId: 'onboarding.goal.n-ng',
    isCodaGroup: true,
  },
  {
    id: 't-c',
    pairValue: 't/c',
    label: '-T / -C',
    icon: 'mic',
    testId: 'onboarding.goal.t-c',
    isCodaGroup: true,
  },
  {
    id: 'm-p',
    pairValue: 'm/p',
    label: '-M / -P',
    icon: 'heart',
    testId: 'onboarding.goal.m-p',
    isCodaGroup: true,
  },
  {
    id: 'unknown',
    pairValue: null,
    label: 'Chưa rõ',
    icon: 'compass',
    testId: 'onboarding.goal.unknown',
  },
];

export function formatFocusPairBadgeVi(pairs?: readonly string[] | null): string {
  if (!pairs || pairs.length === 0) return 'Âm tổng hợp';
  const labels = pairs.map(rawPair => {
    const pair = rawPair.trim().toLocaleLowerCase('vi-VN').replace(/^-/, '').replace(/\/-/g, '/');
    if (pair === 'l/n') return 'L / N · Nón Lá';
    if (pair === 'tr/ch') return 'TR / CH';
    if (pair === 's/x') return 'S / X';
    if (pair === 'r/d/gi') return 'R / D / GI';
    if (pair === 'ng/ngh') return 'NG / NGH';
    if (pair === 'c/k/q') return 'C / K / Q';
    if (pair === 'hỏi/ngã') return 'Dấu hỏi / ngã';
    if (pair === 'n/ng') return 'Âm cuối -N / -NG';
    if (pair === 't/c') return 'Âm cuối -T / -C';
    if (pair === 'm/p') return 'Âm cuối -M / -P';
    return rawPair.toUpperCase();
  });
  return labels.slice(0, 2).join(' · ');
}

export function OnboardingWizard({
  childrenList,
  childId,
  nickname,
  busy,
  consentBusy,
  unconfirmedRevocations,
  defaultLearnerProfile = 'NORTH_STANDARD',
  onSelectChild,
  onChangeNickname,
  onCreateChild,
  onUpdateChildFocusPairs,
  onConsent,
  onOpenParentGate,
  onLogout,
}: {
  childrenList: OnboardingChild[];
  childId: string;
  nickname: string;
  busy: boolean;
  consentBusy: boolean;
  unconfirmedRevocations: Set<string>;
  defaultLearnerProfile?: 'NORTH_STANDARD' | 'ETHNIC_MINORITY';
  onSelectChild: (id: string) => void;
  onChangeNickname: (val: string) => void;
  onCreateChild: (
    ageBand: '4-6' | '7-8',
    focusPhonemePairs?: string[],
    options?: {
      learnerProfile?: 'NORTH_STANDARD' | 'ETHNIC_MINORITY';
      dailyGoalMinutes?: 5 | 10 | 15;
    },
  ) => void;
  onUpdateChildFocusPairs?: (childId: string, focusPhonemePairs: string[]) => void;
  onConsent: (granted: boolean) => void;
  onOpenParentGate: () => void;
  onLogout: () => void;
}) {
  const [ageBand, setAgeBand] = useState<'4-6' | '7-8'>('4-6');
  const [learnerProfile, setLearnerProfile] = useState<'NORTH_STANDARD' | 'ETHNIC_MINORITY'>(
    defaultLearnerProfile,
  );
  const [dailyGoalMinutes, setDailyGoalMinutes] = useState<5 | 10 | 15>(10);
  const [selectedGoalPairs, setSelectedGoalPairs] = useState<string[]>(['l/n']);
  const [goalUnknown, setGoalUnknown] = useState<boolean>(false);
  const [micStatus, setMicStatus] = useState<'idle' | 'checking' | 'ready' | 'blocked'>('idle');
  const [consentChecked, setConsentChecked] = useState(false);
  const mountedRef = useRef(true);
  const micEpochRef = useRef(0);
  const activeStreamRef = useRef<MediaStream | null>(null);
  const activeAudioCtxRef = useRef<AudioContext | null>(null);
  const activeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const child = childrenList.find(item => item.id === childId);

  const currentStep = !child ? 1 : !child.consentActive ? 2 : 3;

  const cleanupMicResources = useCallback(() => {
    micEpochRef.current += 1;
    if (activeTimerRef.current) {
      clearTimeout(activeTimerRef.current);
      activeTimerRef.current = null;
    }
    if (activeStreamRef.current) {
      activeStreamRef.current.getTracks().forEach(t => t.stop());
      activeStreamRef.current = null;
    }
    if (activeAudioCtxRef.current) {
      const ctx = activeAudioCtxRef.current;
      activeAudioCtxRef.current = null;
      void ctx.close().catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const onVisibility = () => {
      if (document.hidden) {
        cleanupMicResources();
        if (mountedRef.current) {
          setMicStatus(prev => (prev === 'checking' ? 'idle' : prev));
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', cleanupMicResources);
    return () => {
      mountedRef.current = false;
      cleanupMicResources();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', cleanupMicResources);
    };
  }, [cleanupMicResources]);

  useEffect(() => {
    setConsentChecked(false);
    cleanupMicResources();
    setMicStatus('idle');
  }, [childId, child?.consentActive, cleanupMicResources]);

  function toggleCreateGoalPair(pairValue: string | null) {
    if (pairValue === null) {
      setGoalUnknown(true);
      setSelectedGoalPairs([]);
      return;
    }
    setGoalUnknown(false);
    setSelectedGoalPairs(prev => {
      if (prev.includes(pairValue)) {
        const next = prev.filter(item => item !== pairValue);
        if (next.length === 0) {
          setGoalUnknown(true);
        }
        return next;
      }
      return [...prev, pairValue];
    });
  }

  function toggleExistingChildGoalPair(pairValue: string | null) {
    if (!child || !onUpdateChildFocusPairs) return;
    const currentPairs = Array.isArray(child.focusPhonemePairs) ? child.focusPhonemePairs : [];
    if (pairValue === null) {
      onUpdateChildFocusPairs(child.id, []);
      return;
    }
    const nextPairs = currentPairs.includes(pairValue)
      ? currentPairs.filter(item => item !== pairValue)
      : [...currentPairs, pairValue];
    onUpdateChildFocusPairs(child.id, nextPairs);
  }

  async function testMicrophone() {
    if (micStatus === 'checking') return;
    cleanupMicResources();
    const epoch = ++micEpochRef.current;
    setMicStatus('checking');
    const gestureCtx = createUnlockedAudioContextInGesture();
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        safeCloseAudioContext(gestureCtx);
        if (mountedRef.current && micEpochRef.current === epoch) {
          setMicStatus('blocked');
        }
        return;
      }
      const stream = await acquireIosSafeMicStream(true);
      if (!mountedRef.current || micEpochRef.current !== epoch || document.hidden) {
        safeCloseAudioContext(gestureCtx);
        stopMediaStreamTracks(stream);
        return;
      }
      activeStreamRef.current = stream;

      const AudioContextCtor =
        typeof window !== 'undefined'
          ? (window.AudioContext ??
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
          : undefined;
      if (gestureCtx || AudioContextCtor) {
        const audioCtx = gestureCtx ?? new AudioContextCtor!();
        activeAudioCtxRef.current = audioCtx;
        await ensureAudioContextRunning(audioCtx);
        const source = audioCtx.createMediaStreamSource(stream);
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        await new Promise<void>(resolve => {
          activeTimerRef.current = setTimeout(() => {
            activeTimerRef.current = null;
            resolve();
          }, 250);
        });
      }

      const stillActive = mountedRef.current && micEpochRef.current === epoch;
      cleanupMicResources();
      if (stillActive) {
        setMicStatus('ready');
      }
    } catch {
      safeCloseAudioContext(gestureCtx);
      const stillActive = mountedRef.current && micEpochRef.current === epoch;
      cleanupMicResources();
      if (stillActive) {
        setMicStatus('blocked');
      }
    }
  }

  return (
    <aside className="panel onboarding-card" id="onboarding-section" data-testid="guardian.onboarding.wizard">
      <p className="eyebrow">NGƯỜI ĐỒNG HÀNH · 3 BƯỚC CHUẨN BỊ</p>
      <h2>Chọn hồ sơ luyện</h2>

      <ol className="wizard-steps" aria-label="Các bước bắt đầu">
        <li className={currentStep === 1 ? 'wizard-step active' : currentStep > 1 ? 'wizard-step done' : 'wizard-step'}>
          <span className="wizard-step-num">1</span>
          <div>
            <strong>Hồ sơ của bé</strong>
            <small>{child ? `${child.nickname} (${child.ageBand} tuổi)` : 'Tạo hoặc chọn biệt danh'}</small>
          </div>
        </li>
        <li className={currentStep === 2 ? 'wizard-step active' : currentStep > 2 ? 'wizard-step done' : 'wizard-step'}>
          <span className="wizard-step-num">2</span>
          <div>
            <strong>Đồng ý bảo vệ dữ liệu</strong>
            <small>{child?.consentActive ? 'Đã xác nhận đồng ý' : 'Người giám hộ xác nhận'}</small>
          </div>
        </li>
        <li className={currentStep === 3 ? 'wizard-step active' : 'wizard-step'}>
          <span className="wizard-step-num">3</span>
          <div>
            <strong>Sẵn sàng cùng bé</strong>
            <small>{micStatus === 'ready' ? 'Micro hoạt động tốt' : 'Kiểm tra micro & chọn bài'}</small>
          </div>
        </li>
      </ol>

      <div className="wizard-block">
        <label>
          Hồ sơ
          <select
            value={childId}
            disabled={busy}
            onChange={event => onSelectChild(event.target.value)}
          >
            <option value="">Chọn hồ sơ</option>
            {childrenList.map(item => (
              <option key={item.id} value={item.id}>
                {item.nickname} ({item.ageBand} tuổi)
              </option>
            ))}
          </select>
        </label>

        <form
          className="wizard-create-box"
          onSubmit={event => {
            event.preventDefault();
            if (!nickname.trim() || busy) return;
            const pairsToSend = goalUnknown ? [] : selectedGoalPairs;
            onCreateChild(ageBand, pairsToSend, { learnerProfile, dailyGoalMinutes });
          }}
        >
          <label>
            <span className="field-label-head">
              <span>Biệt danh mới</span>
              <small className="field-hint">{nickname.trim().length}/40 ký tự</small>
            </span>
            <input
              value={nickname}
              onChange={event => onChangeNickname(event.target.value)}
              maxLength={40}
              placeholder="Ví dụ: Bé Minh, Bé Na…"
            />
            <small className="field-hint">Khuyến nghị dùng biệt danh ở nhà thay vì họ tên đầy đủ.</small>
          </label>
          <label>
            Nhóm tuổi của bé
            <select
              value={ageBand}
              disabled={busy}
              onChange={event => setAgeBand(event.target.value as '4-6' | '7-8')}
            >
              <option value="4-6">4–6 tuổi · Mầm non (Từ &amp; cụm ngắn)</option>
              <option value="7-8">7–8 tuổi · Tiểu học (Từ &amp; câu ngắn)</option>
            </select>
          </label>

          <label>
            Chế độ lộ trình tiếng Việt
            <select
              value={learnerProfile}
              disabled={busy}
              onChange={event =>
                setLearnerProfile(event.target.value as 'NORTH_STANDARD' | 'ETHNIC_MINORITY')
              }
              data-testid="onboarding.learner-profile-select"
            >
              <option value="NORTH_STANDARD">Chuẩn Tiếng Việt miền Bắc</option>
              <option value="ETHNIC_MINORITY">Tăng cường Tiếng Việt vùng đa ngữ</option>
            </select>
          </label>

          <label>
            Mục tiêu luyện nói mỗi ngày
            <select
              value={dailyGoalMinutes}
              disabled={busy}
              onChange={event => setDailyGoalMinutes(Number(event.target.value) as 5 | 10 | 15)}
              data-testid="onboarding.daily-goal-select"
            >
              <option value={5}>5 phút mỗi ngày</option>
              <option value={10}>10 phút mỗi ngày</option>
              <option value={15}>15 phút mỗi ngày</option>
            </select>
          </label>

          <div
            className="onboarding-goal-picker"
            role="group"
            aria-label="Con hay gặp khó ở âm nào?"
            data-testid="onboarding.goal-picker"
          >
            <span className="field-label-head">
              <span>Con hay gặp khó ở âm nào?</span>
              <small className="field-hint">Có thể đổi bất cứ lúc nào</small>
            </span>
            {learnerProfile === 'ETHNIC_MINORITY' && (
              <small className="field-hint" data-testid="onboarding.coda-priority-note">
                Gợi ý lộ trình tăng cường: nên ưu tiên thêm âm cuối -N / -NG, -T / -C, -M / -P để bé khép tiếng rõ ràng.
              </small>
            )}
            <div className="onboarding-goal-grid">
              {ONBOARDING_SOUND_GOALS.map(goal => {
                const isSelected =
                  goal.pairValue === null
                    ? goalUnknown
                    : !goalUnknown && selectedGoalPairs.includes(goal.pairValue);
                const highlightCoda = Boolean(
                  learnerProfile === 'ETHNIC_MINORITY' && goal.isCodaGroup,
                );
                return (
                  <button
                    key={goal.id}
                    type="button"
                    className={isSelected ? 'onboarding-goal-chip active' : 'onboarding-goal-chip'}
                    aria-pressed={isSelected}
                    disabled={busy}
                    data-testid={goal.testId}
                    data-coda-recommended={highlightCoda ? 'true' : undefined}
                    onClick={() => toggleCreateGoalPair(goal.pairValue)}
                  >
                    <PopIcon name={goal.icon} size={16} />
                    <span>{goal.label}</span>
                    {highlightCoda && (
                      <span
                        className="badge badge-info"
                        data-testid={`onboarding.coda-recommend.${goal.id}`}
                      >
                        Nên ưu tiên
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="submit"
            className="secondary full-width"
            disabled={!nickname.trim() || busy}
            data-testid="onboarding.create-child-btn"
          >
            {busy ? 'Đang tạo hồ sơ…' : 'Tạo hồ sơ của bé'}
          </button>
        </form>

        {child && onUpdateChildFocusPairs && (
          <div
            className="onboarding-goal-picker onboarding-goal-existing"
            role="group"
            aria-label={`Con hay gặp khó ở âm nào? (${child.nickname})`}
            data-testid="onboarding.existing-goal-picker"
          >
            <span className="field-label-head">
              <strong>Âm luyện ưu tiên của {child.nickname}</strong>
              <small className="field-hint">{formatFocusPairBadgeVi(child.focusPhonemePairs)}</small>
            </span>
            <div className="onboarding-goal-grid">
              {ONBOARDING_SOUND_GOALS.map(goal => {
                const currentPairs = child.focusPhonemePairs ?? [];
                const isSelected =
                  goal.pairValue === null
                    ? currentPairs.length === 0
                    : currentPairs.includes(goal.pairValue);
                const highlightCoda = Boolean(
                  child.learnerProfile === 'ETHNIC_MINORITY' && goal.isCodaGroup,
                );
                return (
                  <button
                    key={`existing-${goal.id}`}
                    type="button"
                    className={isSelected ? 'onboarding-goal-chip active' : 'onboarding-goal-chip'}
                    aria-pressed={isSelected}
                    disabled={busy}
                    data-testid={`onboarding.child-goal.${goal.id}`}
                    data-coda-recommended={highlightCoda ? 'true' : undefined}
                    onClick={() => toggleExistingChildGoalPair(goal.pairValue)}
                  >
                    <PopIcon name={goal.icon} size={16} />
                    <span>{goal.label}</span>
                    {highlightCoda && <span className="badge badge-info">Nên ưu tiên</span>}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {child && (
        <div className="consent" data-testid="onboarding.consent-box">
          <div className="consent-header">
            <strong>Bảo vệ quyền riêng tư của {child.nickname}</strong>
            <span className={child.consentActive ? 'badge badge-done' : 'badge badge-tech'}>
              {child.consentActive ? 'Đã đồng ý' : 'Chưa bật quyền bản thu âm'}
            </span>
          </div>
          <ul className="consent-list">
            <li>
              Giọng nói của bé chỉ xử lý khép kín nội bộ để hỗ trợ luyện tập tại nhà, tuyệt đối không gửi cho dịch vụ quảng cáo hay bên thứ ba.
            </li>
            <li>
              Sự cố thu âm hoặc tạp âm môi trường được tách riêng, không bao giờ tính vào lượt luyện của bé.
            </li>
            <li>
              Bản ghi lưu tối đa 30 ngày; người giám hộ có quyền tải xuất dữ liệu, xóa hồ sơ hoặc thu hồi đồng ý bất kỳ lúc nào (mọi bản thu đang chờ sẽ dừng xử lý ngay lập tức).
            </li>
          </ul>
          {child.ageBand === '7-8' && (
            <p className="field-hint mt-10" data-testid="onboarding.child-assent-note">
              Với bé 7–8 tuổi: bố mẹ cùng hỏi ý kiến bé «Con có muốn luyện nói cùng Chích không?» trước khi bắt đầu thu âm.
            </p>
          )}
          {unconfirmedRevocations.has(child.id) ? (
            <button type="button" disabled={consentBusy} onClick={() => onConsent(false)}>
              Xác nhận lại thu hồi quyền
            </button>
          ) : !child.consentActive ? (
            <>
              <div className="studio-bulk-left mt-10">
                <label className="plan-choice">
                  <input
                    type="checkbox"
                    checked={consentChecked}
                    disabled={busy || consentBusy}
                    onChange={event => setConsentChecked(event.target.checked)}
                    data-testid="onboarding.consent-checkbox"
                  />
                  <span>
                    Tôi xác nhận là cha/mẹ hoặc người giám hộ hợp pháp và đồng ý cho phép thu âm luyện
                    nói theo các cam kết trên.
                  </span>
                </label>
              </div>
              <button
                type="button"
                className="full-width mt-10"
                disabled={busy || consentBusy || !consentChecked}
                onClick={() => onConsent(true)}
                data-testid="onboarding.grant-consent"
              >
                Tôi là người giám hộ và đồng ý
              </button>
            </>
          ) : (
            <div className="consent-active-actions">
              <button
                type="button"
                className="secondary"
                onClick={() => void testMicrophone()}
                data-testid="onboarding.mic-check-btn"
              >
                {micStatus === 'checking' ? (
                  <span>Đang kiểm tra micro…</span>
                ) : micStatus === 'ready' ? (
                  <>
                    <PopIcon name="check" size={16} />
                    <span>Micro đã sẵn sàng</span>
                  </>
                ) : (
                  <>
                    <PopIcon name="mic" size={16} />
                    <span>Kiểm tra micro</span>
                  </>
                )}
              </button>
              <button
                type="button"
                className="text-button"
                disabled={consentBusy}
                onClick={() => onConsent(false)}
              >
                Thu hồi quyền bản thu âm
              </button>
            </div>
          )}
          {micStatus === 'blocked' && (
            <p className="muted" role="status">
              Trình duyệt chưa mở quyền micro. Khi bấm ghi âm, trình duyệt sẽ hỏi lại quyền micro.
            </p>
          )}
        </div>
      )}

      <div className="wizard-footer-actions">
        <button type="button" className="text-button" onClick={onOpenParentGate}>
          Mở cổng xác nhận người lớn
        </button>
        <button type="button" className="text-button" onClick={onLogout}>
          Đăng xuất và xóa bản thu âm
        </button>
      </div>

      <small className="muted notice">
        Công cụ giáo dục đồng hành tại nhà · Tham chiếu Luật BVDLCN 91/2025/QH15, Nghị định
        356/2025/NĐ-CP và Luật Trẻ em 102/2016/QH13.
      </small>
    </aside>
  );
}
