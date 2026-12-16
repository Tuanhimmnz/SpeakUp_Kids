'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { resolveApiBaseUrl } from '../_ui/api-url';
import { AppFooter, AppHeader } from '../_ui/app-shell';
import { preloadAudioUrls } from '../_ui/audio-preloader';
import { PopIcon } from '../_ui/icons';
import { configureCrossOriginSampleAudio } from '../_ui/kinetic-primitives';
import { resolveMediaHref } from '../_ui/media-url';
import {
  useActiveChildProfile,
  type ActiveChildProfile,
} from '../_ui/use-active-child-profile';
import { resumeSharedMediaAudioContext } from '../_ui/voice-visualizer';
import {
  NonLaRunnerArcade,
  getRunnerCuratedDeck,
  resolveRunnerFocusGroup,
  type RunnerFocusGroup,
} from '../components/speech-games/nonla-runner-arcade';

const API_BASE = resolveApiBaseUrl(process.env.NEXT_PUBLIC_API_URL);

const VALID_RUNNER_FOCUS_GROUPS = new Set<RunnerFocusGroup>(['L_N', 'S_X', 'TR_CH', 'FINAL_CODA', 'TONE']);
const GAMEPLAY_OR_MIC_START_TESTIDS = new Set([
  'nonla-runner.start-btn', 'nonla-runner.guest-mic-consent-btn', 'nonla-runner.sample-btn',
  'nonla-runner.ai-demo-btn', 'nonla-runner.touch-jump', 'nonla-runner.touch-duck',
  'nonla-runner.sim-jump', 'nonla-runner.sim-duck', 'nonla-runner.switch-l0', 'nonla-runner.pause-btn',
]);

export interface NonLaJumpWarmupPreview {
  readonly focusGroup: RunnerFocusGroup;
  readonly phrase: string;
  readonly modelAudioUrl: string;
  readonly preloadUrls: readonly string[];
}

export function resolveNonLaJumpWarmupPreview(params: {
  readonly apiUrl: string;
  readonly focusGroup: RunnerFocusGroup;
}): NonLaJumpWarmupPreview {
  const deck = getRunnerCuratedDeck(params.focusGroup);
  const withAudio = deck.filter(entry => Boolean(entry.modelAudio));
  const primary = withAudio[0] ?? getRunnerCuratedDeck('L_N')[0]!;
  const seen = new Set<string>();
  const preloadUrls: string[] = [];
  for (const item of withAudio) {
    if (!item.modelAudio) continue;
    const resolved = resolveMediaHref(params.apiUrl, item.modelAudio);
    if (resolved && !seen.has(resolved)) {
      seen.add(resolved);
      preloadUrls.push(resolved);
      if (preloadUrls.length >= 6) break;
    }
  }
  const primaryHref = resolveMediaHref(params.apiUrl, primary.modelAudio);
  if (primaryHref && !seen.has(primaryHref)) {
    preloadUrls.unshift(primaryHref);
  }
  return {
    focusGroup: params.focusGroup,
    phrase: primary.text,
    modelAudioUrl: primaryHref,
    preloadUrls,
  };
}

export function classifyNonLaJumpCaptureInteraction(
  testId: string | null | undefined,
): {
  readonly stopWarmup: boolean;
  readonly nextFocusGroup: RunnerFocusGroup | null;
} {
  const clean = (testId ?? '').trim();
  if (!clean || clean === 'non-la-jump.warmup-preview-btn') {
    return { stopWarmup: false, nextFocusGroup: null };
  }
  if (clean.startsWith('nonla-runner.focus-')) {
    const rawGroup = clean.slice('nonla-runner.focus-'.length) as RunnerFocusGroup;
    if (VALID_RUNNER_FOCUS_GROUPS.has(rawGroup)) {
      return { stopWarmup: true, nextFocusGroup: rawGroup };
    }
  }
  if (GAMEPLAY_OR_MIC_START_TESTIDS.has(clean)) {
    return { stopWarmup: true, nextFocusGroup: null };
  }
  return { stopWarmup: false, nextFocusGroup: null };
}

export interface NonLaJumpScreenProps {
  readonly initialChildren?: readonly ActiveChildProfile[];
  readonly initialSelectedChildId?: string;
  readonly initialToken?: string;
  readonly autoFetch?: boolean;
}

export function NonLaJumpScreen({
  initialChildren,
  initialSelectedChildId,
  initialToken,
  autoFetch = true,
}: NonLaJumpScreenProps) {
  const { session, childrenList, activeChild, selectChild, grantActiveChildAssent } =
    useActiveChildProfile({
      apiUrl: API_BASE,
      initialChildren,
      initialSelectedChildId,
      autoFetch,
    });

  const [focusOverride, setFocusOverride] = useState<RunnerFocusGroup | null>(null);
  const [warmupPlaying, setWarmupPlaying] = useState(false);
  const warmupAudioRef = useRef<HTMLAudioElement | null>(null);
  const warmupWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  const stopWarmupPreview = useCallback(() => {
    if (warmupWatchdogRef.current !== null) { clearTimeout(warmupWatchdogRef.current); warmupWatchdogRef.current = null; }
    const el = warmupAudioRef.current;
    if (el) {
      el.onended = null; el.onerror = null;
      try { el.pause(); el.currentTime = 0; } catch { /* ignore */ }
    }
    if (mountedRef.current) setWarmupPlaying(false);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const onVisibility = () => {
      if (document.hidden) stopWarmupPreview();
    };
    const onPageHide = () => stopWarmupPreview();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      mountedRef.current = false;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      stopWarmupPreview();
      warmupAudioRef.current = null;
    };
  }, [stopWarmupPreview]);

  useEffect(() => {
    stopWarmupPreview();
    setFocusOverride(null);
  }, [activeChild?.id, stopWarmupPreview]);

  const effectiveFocusGroup = useMemo(
    () =>
      focusOverride ??
      resolveRunnerFocusGroup({
        focusPhonemePairs: activeChild?.focusPhonemePairs,
        learnerProfile: activeChild?.learnerProfile,
      }),
    [activeChild?.focusPhonemePairs, activeChild?.learnerProfile, focusOverride],
  );

  const warmupPreview = useMemo(
    () =>
      resolveNonLaJumpWarmupPreview({
        apiUrl: API_BASE,
        focusGroup: effectiveFocusGroup,
      }),
    [effectiveFocusGroup],
  );

  useEffect(() => {
    preloadAudioUrls(warmupPreview.preloadUrls);
  }, [warmupPreview.preloadUrls]);

  const handleToggleWarmupPreview = useCallback(() => {
    if (warmupPlaying) {
      stopWarmupPreview();
      return;
    }
    if (!warmupPreview.modelAudioUrl || typeof Audio === 'undefined') return;
    resumeSharedMediaAudioContext();
    stopWarmupPreview();
    const el = warmupAudioRef.current ?? (warmupAudioRef.current = new Audio());
    configureCrossOriginSampleAudio(el, warmupPreview.modelAudioUrl);
    el.src = warmupPreview.modelAudioUrl;
    el.defaultPlaybackRate = 0.8;
    el.playbackRate = 0.8;
    setWarmupPlaying(true);
    const finish = () => {
      if (warmupWatchdogRef.current !== null) {
        clearTimeout(warmupWatchdogRef.current);
        warmupWatchdogRef.current = null;
      }
      if (mountedRef.current) setWarmupPlaying(false);
    };
    warmupWatchdogRef.current = setTimeout(finish, 6500);
    el.onended = finish;
    el.onerror = finish;
    void el.play().catch(finish);
  }, [stopWarmupPreview, warmupPlaying, warmupPreview.modelAudioUrl]);

  const handleMainClickCapture = useCallback(
    (ev: React.MouseEvent<HTMLDivElement>) => {
      const target = ev.target as HTMLElement | null;
      const hit = target?.closest?.('[data-testid]');
      const classified = classifyNonLaJumpCaptureInteraction(
        hit?.getAttribute('data-testid'),
      );
      if (classified.stopWarmup) stopWarmupPreview();
      if (classified.nextFocusGroup) setFocusOverride(classified.nextFocusGroup);
    },
    [stopWarmupPreview],
  );

  const handleMainKeyDownCapture = useCallback(
    (ev: React.KeyboardEvent<HTMLDivElement>) => {
      if (!warmupPlaying) return;
      const target = ev.target as HTMLElement | null;
      if (target?.getAttribute?.('data-testid') === 'non-la-jump.warmup-preview-btn') return;
      if (ev.code === 'Space' || ev.code === 'ArrowUp' || ev.code === 'ArrowDown') {
        stopWarmupPreview();
      }
    },
    [stopWarmupPreview, warmupPlaying],
  );

  const effectiveToken = (initialToken ?? session.token).trim();
  const hasAuthSession = effectiveToken.length > 0;
  const showConsentBanner =
    hasAuthSession && (!activeChild || activeChild.consentActive === false);

  return (
    <main id="speakup-main-content" tabIndex={-1} className="library-page-root">
      <AppHeader
        surface="home"
        userRole={session.user?.role}
        userEmail={session.user?.maskedEmail}
      />
      <div
        className="nlr-standalone-main"
        onClickCapture={handleMainClickCapture}
        onKeyDownCapture={handleMainKeyDownCapture}
      >
        <div className="nlr-standalone-breadcrumb">
          <button
            type="button"
            className={warmupPlaying ? 'secondary nlr-mini-btn active' : 'secondary nlr-mini-btn'}
            aria-pressed={warmupPlaying}
            onClick={handleToggleWarmupPreview}
            data-testid="non-la-jump.warmup-preview-btn"
          >
            <PopIcon name={warmupPlaying ? 'stop' : 'volume-wave'} size={16} />
            <span>
              {warmupPlaying
                ? `Đang nghe 0,8×: ${warmupPreview.phrase}`
                : `Nghe khởi động 0,8×: ${warmupPreview.phrase}`}
            </span>
          </button>

          {childrenList.length >= 1 && activeChild && (
            <label className="nlr-child-bar">
              <span>Hồ sơ bé:</span>
              <select
                className="nlr-child-select"
                value={activeChild.id}
                onChange={ev => selectChild(ev.target.value)}
                data-testid="non-la-jump.child-select"
              >
                {childrenList.map(child => (
                  <option key={child.id} value={child.id}>
                    {child.nickname} ({child.ageBand} tuổi
                    {child.learnerProfile === 'ETHNIC_MINORITY' ? ' · Tăng cường Tiếng Việt' : ''})
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        {showConsentBanner && (
          <div
            className="nlr-consent-banner"
            role="status"
            data-testid="non-la-jump.consent-banner"
          >
            <span>
              {activeChild
                ? `Hồ sơ ${activeChild.nickname} chưa bật đồng thuận thu âm micro. Micro được giữ tắt hoàn toàn — ba mẹ mở Góc Phụ huynh bật đồng thuận trước khi thu giọng của bé, hoặc bé chơi bằng nút Chạm Nhảy / Chạm Cúi.`
                : 'Tài khoản chưa chọn hồ sơ bé riêng — bạn vẫn có thể bấm Bắt đầu Nói & Nhảy để mở micro chấm thử trực tiếp, hoặc mở Góc Phụ huynh tạo hồ sơ bé.'}
            </span>
            <Link
              href="/phu-huynh"
              className="secondary nlr-mini-btn"
              data-testid="non-la-jump.consent-link"
            >
              <PopIcon name="shield" size={16} />
              <span>Mở Góc Phụ huynh</span>
            </Link>
          </div>
        )}

        {hasAuthSession && activeChild && activeChild.consentActive && activeChild.ageBand === '7-8' && !activeChild.assentGrantedAt && (
          <div className="nlr-consent-banner" role="status" data-testid="non-la-jump.assent-banner">
            <span>{activeChild.nickname} (7–8 tuổi) bấm đồng ý chơi Nón Lá Nói &amp; Nhảy bằng giọng nói cùng Chim Chích nhé.</span>
            <button type="button" className="secondary nlr-mini-btn active" onClick={() => void grantActiveChildAssent()} data-testid="non-la-jump.grant-assent-btn">
              <PopIcon name="mic" size={16} /><span>Bé đồng ý dùng micro</span>
            </button>
          </div>
        )}

        <NonLaRunnerArcade
          apiUrl={API_BASE}
          authToken={hasAuthSession ? effectiveToken : undefined}
          childId={activeChild?.id}
          ageBand={activeChild?.ageBand}
          consentActive={activeChild ? Boolean(activeChild.consentActive) : undefined}
          allowAdultTrial={!activeChild}
          assentGrantedAt={activeChild ? activeChild.assentGrantedAt ?? null : undefined}
          onEnsureChildAssent={activeChild ? grantActiveChildAssent : undefined}
          learnerProfile={activeChild?.learnerProfile}
          focusPhonemePairs={activeChild?.focusPhonemePairs}
        />
      </div>
      <AppFooter variant="home" />
    </main>
  );
}

export default function NonLaJumpPage() {
  return <NonLaJumpScreen />;
}
