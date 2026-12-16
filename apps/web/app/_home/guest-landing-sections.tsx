'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { ExerciseSnapshot } from '@speakup/contracts';
import { AdultAuthPanel } from '../components/adult-auth-panel';
import { preloadAudioUrls } from '../_ui/audio-preloader';
import { PopIcon } from '../_ui/icons';
import { configureCrossOriginSampleAudio } from '../_ui/kinetic-primitives';
import { LandingSegmentedShowcase } from '../_ui/landing-showcase';
import { MascotChichSvg } from '../_ui/mascot-chich-svg';
import { resolveMediaHref } from '../_ui/media-url';
import { HandHighlight } from '../_ui/pop-primitives';
import { createSamplePlaybackController, type SamplePlaybackController } from '../_ui/sample-playback-guard';
import { CONTENT_UNIT_SHORT_LABELS, getExerciseTopicMeta } from '../_ui/vietnamese-voice-catalog';
import { resumeSharedMediaAudioContext } from '../_ui/voice-visualizer';
import { GUEST_QUICK_TRY_GROUPS, collectGuestQuickTryPreloadAudioUrls } from './guest-quick-try-data';
import {
  formatGuestSlowToggleLabelVi, toggleGuestSamplePlaybackRate,
  type GuestQuickTryGroupId, type GuestSamplePlaybackRate,
} from './home-types';

export interface GuestLandingSectionsProps {
  readonly apiUrl: string;
  readonly exercises: ExerciseSnapshot[];
  readonly exerciseId: string;
  readonly exercise: ExerciseSnapshot | undefined;
  readonly playingModelAudio: boolean;
  readonly playingPreviewId: string | null;
  readonly playbackRate: 0.8 | 1;
  readonly homeQuickTryGroup: GuestQuickTryGroupId;
  readonly playableHeroDeck: ExerciseSnapshot[];
  readonly activeQuickTryGroupMeta: (typeof GUEST_QUICK_TRY_GROUPS)[number];
  readonly onChangePlaybackRate?: (rate: GuestSamplePlaybackRate) => void;
  readonly onGuestHeroStart: () => void;
  readonly onRevealLogin: () => void;
  readonly onAuthenticated: (accessToken: string) => void;
  readonly onChangeQuickTryGroup: (group: GuestQuickTryGroupId) => void;
  readonly onShuffleDeck: () => void;
  readonly onSelectExercise: (id: string) => void;
  readonly onPlayExercise: (item: ExerciseSnapshot) => void;
}

export function GuestLandingSections({
  apiUrl, exercises, exerciseId, exercise, playingModelAudio, playingPreviewId, playbackRate,
  homeQuickTryGroup, playableHeroDeck, activeQuickTryGroupMeta, onChangePlaybackRate,
  onGuestHeroStart, onRevealLogin, onAuthenticated, onChangeQuickTryGroup, onShuffleDeck,
  onSelectExercise, onPlayExercise,
}: GuestLandingSectionsProps) {
  const [guestRate, setGuestRate] = useState<GuestSamplePlaybackRate>(() => (playbackRate === 0.8 ? 0.8 : 1));
  const [localPlayingId, setLocalPlayingId] = useState<string | null>(null);
  const [guestMicNavNotice, setGuestMicNavNotice] = useState<string>('');
  const localAudioRef = useRef<HTMLAudioElement | null>(null);
  const localPlaybackRef = useRef<SamplePlaybackController | null>(null);
  const mountedRef = useRef(true);

  if (!localPlaybackRef.current) {
    localPlaybackRef.current = createSamplePlaybackController({
      speakerTailMs: 0,
      onStateChange: snap => { if (mountedRef.current) setLocalPlayingId(snap.isPlaying ? snap.playingItemKey : null); },
    });
  }

  useEffect(() => { setGuestRate(playbackRate === 0.8 ? 0.8 : 1); }, [playbackRate]);

  const effectiveRate: GuestSamplePlaybackRate = onChangePlaybackRate ? (playbackRate === 0.8 ? 0.8 : 1) : guestRate;

  useEffect(() => {
    if (localAudioRef.current) {
      try { localAudioRef.current.playbackRate = effectiveRate; } catch { /* ignore */ }
    }
  }, [effectiveRate]);

  useEffect(() => {
    const urls = collectGuestQuickTryPreloadAudioUrls(apiUrl, homeQuickTryGroup, playableHeroDeck);
    if (urls.length > 0) preloadAudioUrls(urls);
  }, [apiUrl, homeQuickTryGroup, playableHeroDeck]);

  const stopLocalPlayback = useCallback(() => {
    localPlaybackRef.current?.invalidate();
    setLocalPlayingId(null);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    const onVisibility = () => { if (typeof document !== 'undefined' && document.hidden) stopLocalPlayback(); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', stopLocalPlayback);
    return () => {
      mountedRef.current = false;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', stopLocalPlayback);
      localPlaybackRef.current?.invalidate({ releaseElement: true, silent: true });
      localAudioRef.current = null;
    };
  }, [stopLocalPlayback]);

  const handleChangeGuestRate = useCallback((nextRate: GuestSamplePlaybackRate) => {
    setGuestRate(nextRate);
    onChangePlaybackRate?.(nextRate);
  }, [onChangePlaybackRate]);

  const handleGuestPlayItem = useCallback((item: ExerciseSnapshot) => {
    onSelectExercise(item.id);
    if (!onChangePlaybackRate && effectiveRate === 0.8 && item.modelAudio) {
      resumeSharedMediaAudioContext();
      const snap = localPlaybackRef.current?.snapshot();
      if ((localPlayingId === item.id || snap?.playingItemKey === item.id) && snap?.isPlaying) {
        stopLocalPlayback();
        return;
      }
      const href = resolveMediaHref(apiUrl, item.modelAudio);
      if (!href || typeof Audio === 'undefined') return;
      if (!localAudioRef.current) localAudioRef.current = new Audio();
      localPlaybackRef.current?.startPlayback({
        itemKey: item.id, audio: localAudioRef.current, src: href, playbackRate: 0.8,
        configureAudio: targetAudio => configureCrossOriginSampleAudio(targetAudio, href),
      });
      return;
    }
    stopLocalPlayback();
    onPlayExercise(item);
  }, [apiUrl, effectiveRate, localPlayingId, onChangePlaybackRate, onPlayExercise, onSelectExercise, stopLocalPlayback]);

  const effectivePlayingId = localPlayingId ?? (playingModelAudio ? playingPreviewId : null);
  const effectiveIsPlaying = Boolean(localPlayingId || playingModelAudio);

  return (
    <>
      <section className="pop-hero-stage" data-testid="home.hero">
        <div className="pop-hero-copy home-hero-copy">
          <p className="eyebrow">Cho bé 4–8 tuổi cùng bố mẹ</p>
          <h1>Một lời <HandHighlight>nói</HandHighlight> rõ.<br />Cả thế giới bừng sáng.</h1>
          <p className="guest-hero-lead">Bé luyện nói tiếng Việt rõ ràng qua trò chơi, bố mẹ cùng nghe lại tiến bộ.</p>
          <div className="pop-hero-actions">
            <button type="button" className="pop-btn pop-btn-primary pop-btn-lg" data-hero-cta="primary" data-testid="home.hero.primary-cta" onClick={onGuestHeroStart}>
              <PopIcon name="sparkles" size={18} /><span>Bắt đầu cùng bé</span>
            </button>
            <button type="button" className="pop-btn pop-btn-ghost pop-btn-lg home-hero-login-btn" data-hero-cta="secondary" data-testid="home.hero.login-cta" onClick={onRevealLogin}>
              <PopIcon name="user" size={18} /><span>Đăng nhập</span>
            </button>
          </div>
          <p className="home-hero-trust"><PopIcon name="shield" size={16} /><span>Bố mẹ xác nhận đồng ý trước khi bé bắt đầu ghi âm.</span></p>
        </div>
        <div className="home-hero-visual">
          <div className="hero-4d-showcase-card">
            <img src="/assets/4d/hero-archipelago-4d.png" alt="Quần đảo học nói của SpeakUp Kids: 5 chặng từ âm đơn đến kể chuyện" width={480} height={268} className="hero-4d-diorama-img" />
            <div className="hero-4d-caption-bar"><span className="badge badge-done">5 chặng</span><span>Từ âm đơn đến kể chuyện</span></div>
          </div>
          <span className="home-hero-mascot-inline" aria-hidden="true">
            <MascotChichSvg state={effectiveIsPlaying ? 'listening' : 'hello'} size={64} />
          </span>
        </div>
      </section>

      <section className="home-benefits-row" aria-label="Bé và bố mẹ nhận được gì" data-testid="home.benefits">
        <ul className="home-benefits-list">
          <li className="home-benefit-item">
            <span className="home-benefit-icon" aria-hidden="true"><PopIcon name="gamepad" size={22} /></span>
            <span className="home-benefit-copy"><strong>5 trò chơi điều khiển bằng giọng nói</strong><small>Bé cất tiếng nói để chơi, không cần bấm nhiều nút.</small></span>
          </li>
          <li className="home-benefit-item">
            <span className="home-benefit-icon" aria-hidden="true"><PopIcon name="volume" size={22} /></span>
            <span className="home-benefit-copy">
              <strong>{exercises.length > 0 ? exercises.length.toLocaleString('vi-VN') : '2.606'} bài luyện nói đã duyệt</strong>
              <small>10 nhóm đối âm &amp; đa giọng Bắc – Nam · 30 chủ đề gần gũi, nghe chậm rồi nói theo.</small>
            </span>
          </li>
          <li className="home-benefit-item">
            <span className="home-benefit-icon" aria-hidden="true"><PopIcon name="map" size={22} /></span>
            <span className="home-benefit-copy"><strong>5 chặng từ âm đơn đến kể chuyện</strong><small>Bố mẹ nghe lại bản thu và thấy bé đã đi tới đâu.</small></span>
          </li>
        </ul>
      </section>

      <section className="home-guest-hero-split" id="home-auth-section" data-testid="home.guest-layout" aria-labelledby="home-auth-heading">
        <div className="home-auth-intro">
          <p className="eyebrow">Dành cho bố mẹ</p>
          <h2 id="home-auth-heading">Đăng nhập hoặc tạo tài khoản</h2>
          <p className="home-auth-intro-lead">Một tài khoản cho cả nhà: tạo hồ sơ cho bé, chọn bài luyện và nghe lại bản thu khi bố mẹ rảnh.</p>
          <ul className="home-auth-points">
            <li><PopIcon name="lock" size={16} /><span>Tài khoản được bảo vệ bằng mã xác thực gửi qua email.</span></li>
            <li><PopIcon name="heart" size={16} /><span>Hồ sơ của bé dùng biệt danh ở nhà, không cần họ tên đầy đủ.</span></li>
            <li><PopIcon name="users" size={16} /><span>Giọng mẫu Bắc – Nam tự nhiên cùng 30 chủ đề gần gũi đời sống.</span></li>
          </ul>
        </div>
        <div className="home-auth-panel-shell" data-testid="home.auth.panel">
          <AdultAuthPanel apiUrl={apiUrl} onAuthenticated={onAuthenticated} />
        </div>
      </section>

      <section className="guest-voice-deck-box" id="home-voice-strip" data-testid="home.guest.voice-deck">
        <div className="guest-voice-deck-head">
          <strong><PopIcon name="volume" size={18} /> <span>Thử ngay 5 nhóm âm &amp; giọng mẫu</span></strong>
          <div className="guest-voice-deck-controls">
            <div className="guest-voice-unit-row" role="group" aria-label="Chọn 5 nhóm âm đối lập nghe thử">
              {GUEST_QUICK_TRY_GROUPS.map(group => (
                <button
                  key={group.slug} type="button"
                  className={homeQuickTryGroup === group.slug ? 'chip-btn active' : 'chip-btn'}
                  aria-pressed={homeQuickTryGroup === group.slug}
                  onClick={() => { stopLocalPlayback(); onChangeQuickTryGroup(group.slug); }}
                  data-testid={`home.quicktry.group-${group.slug}`}
                >
                  {group.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className={effectiveRate === 0.8 ? 'chip-btn active' : 'chip-btn'}
              aria-pressed={effectiveRate === 0.8}
              onClick={() => handleChangeGuestRate(toggleGuestSamplePlaybackRate(effectiveRate))}
              data-testid="guest.quick-try.slow-toggle"
            >
              <PopIcon name="turtle" size={15} />
              <span>{formatGuestSlowToggleLabelVi(effectiveRate)}</span>
            </button>
            <Link
              href={`/voice-lab?group=${encodeURIComponent(activeQuickTryGroupMeta.pairGroup)}`}
              className="secondary guest-voice-shuffle-btn"
              onClick={() => {
                resumeSharedMediaAudioContext();
                stopLocalPlayback();
                setGuestMicNavNotice(`Đang mở Phòng thử giọng micro cho ${activeQuickTryGroupMeta.label}…`);
              }}
              data-testid="home.voice-deck.try-ln-mic"
            >
              <PopIcon name="mic" size={15} /><span>{`Nói thử ${activeQuickTryGroupMeta.shortBadge}`}</span>
            </Link>
            <button type="button" className="secondary guest-voice-shuffle-btn" onClick={() => { stopLocalPlayback(); onShuffleDeck(); }} data-testid="home.voice-deck.shuffle">
              <PopIcon name="shuffle" size={15} /><span>Đổi mẫu</span>
            </button>
          </div>
        </div>

        {guestMicNavNotice && (
          <p role="status" aria-live="polite" className="muted mt-10" data-testid="home.voice-deck.mic-status">
            {guestMicNavNotice}
          </p>
        )}

        {playableHeroDeck.length > 0 ? (
          <div className="guest-voice-deck-grid">
            {playableHeroDeck.map(item => {
              const isPlaying = effectivePlayingId === item.id && effectiveIsPlaying;
              const topicMeta = getExerciseTopicMeta(item);
              return (
                <button
                  key={item.id} type="button"
                  className={isPlaying ? 'guest-voice-pill-card playing' : 'guest-voice-pill-card'}
                  onClick={() => handleGuestPlayItem(item)}
                  data-testid={`home.hero.voice-card.${item.id}`}
                >
                  <span className="guest-voice-pill-icon" aria-hidden="true"><PopIcon name={isPlaying ? 'stop' : 'volume'} size={18} /></span>
                  <span className="guest-voice-pill-copy">
                    <strong>{item.targetText}</strong>
                    <small>{item.minimalPairText ? `Đối âm: “${item.minimalPairText}”` : `${CONTENT_UNIT_SHORT_LABELS[item.contentUnit]} · ${topicMeta.label}`}</small>
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="empty-state-box" role="status" data-testid="home.guest.deck-loading">
            <p className="muted no-margin">Đang kết nối kho bài học tiếng Việt…</p>
          </div>
        )}
      </section>

      <div className="guest-ai-loop-panel guest-catalog-preview">
        <LandingSegmentedShowcase
          initialTab="tones" exercises={exercises} exerciseId={exerciseId} exercise={exercise}
          playingModelAudio={effectiveIsPlaying} playingPreviewId={effectivePlayingId}
          playbackRate={effectiveRate} apiUrl={apiUrl}
          onChangePlaybackRate={handleChangeGuestRate}
          onSelectExercise={onSelectExercise} onPlayExercise={handleGuestPlayItem}
        />
      </div>
    </>
  );
}
