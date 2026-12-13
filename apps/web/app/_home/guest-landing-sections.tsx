'use client';

import React from 'react';
import Link from 'next/link';
import type { ExerciseSnapshot } from '@speakup/contracts';
import { AdultAuthPanel } from '../components/adult-auth-panel';
import { PopIcon } from '../_ui/icons';
import { LandingSegmentedShowcase } from '../_ui/landing-showcase';
import { MascotChichSvg } from '../_ui/mascot-chich-svg';
import { HandHighlight } from '../_ui/pop-primitives';
import {
  CONTENT_UNIT_SHORT_LABELS,
  getExerciseTopicMeta,
} from '../_ui/vietnamese-voice-catalog';
import { GUEST_QUICK_TRY_GROUPS } from './guest-quick-try-data';
import type { GuestQuickTryGroupId } from './home-types';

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
  readonly onGuestHeroStart: () => void;
  readonly onRevealLogin: () => void;
  readonly onAuthenticated: (accessToken: string) => void;
  readonly onChangeQuickTryGroup: (group: GuestQuickTryGroupId) => void;
  readonly onShuffleDeck: () => void;
  readonly onSelectExercise: (id: string) => void;
  readonly onPlayExercise: (item: ExerciseSnapshot) => void;
}

export function GuestLandingSections({
  apiUrl,
  exercises,
  exerciseId,
  exercise,
  playingModelAudio,
  playingPreviewId,
  playbackRate,
  homeQuickTryGroup,
  playableHeroDeck,
  activeQuickTryGroupMeta,
  onGuestHeroStart,
  onRevealLogin,
  onAuthenticated,
  onChangeQuickTryGroup,
  onShuffleDeck,
  onSelectExercise,
  onPlayExercise,
}: GuestLandingSectionsProps) {
  return (
    <>
      <section className="pop-hero-stage" data-testid="home.hero">
        <div className="pop-hero-copy home-hero-copy">
          <p className="eyebrow">Cho bé 4–8 tuổi cùng bố mẹ</p>
          <h1>
            Một lời <HandHighlight>nói</HandHighlight> rõ.
            <br />
            Cả thế giới bừng sáng.
          </h1>
          <p className="guest-hero-lead">
            Bé luyện nói tiếng Việt rõ ràng qua trò chơi, bố mẹ cùng nghe lại tiến bộ.
          </p>

          <div className="pop-hero-actions">
            <button
              type="button"
              className="pop-btn pop-btn-primary pop-btn-lg"
              data-hero-cta="primary"
              data-testid="home.hero.primary-cta"
              onClick={onGuestHeroStart}
            >
              <PopIcon name="sparkles" size={18} />
              <span>Bắt đầu cùng bé</span>
            </button>
            <button
              type="button"
              className="pop-btn pop-btn-ghost pop-btn-lg home-hero-login-btn"
              data-hero-cta="secondary"
              data-testid="home.hero.login-cta"
              onClick={onRevealLogin}
            >
              <PopIcon name="user" size={18} />
              <span>Đăng nhập</span>
            </button>
          </div>
          <p className="home-hero-trust">
            <PopIcon name="shield" size={16} />
            <span>Bố mẹ xác nhận đồng ý trước khi bé bắt đầu ghi âm.</span>
          </p>
        </div>

        <div className="home-hero-visual">
          <div className="hero-4d-showcase-card">
            <img
              src="/assets/4d/hero-archipelago-4d.png"
              alt="Quần đảo học nói của SpeakUp Kids: 5 chặng từ âm đơn đến kể chuyện"
              width={480}
              height={268}
              className="hero-4d-diorama-img"
            />
            <div className="hero-4d-caption-bar">
              <span className="badge badge-done">5 chặng</span>
              <span>Từ âm đơn đến kể chuyện</span>
            </div>
          </div>
          <span className="home-hero-mascot-inline" aria-hidden="true">
            <MascotChichSvg state={playingModelAudio ? 'listening' : 'hello'} size={64} />
          </span>
        </div>
      </section>

      <section
        className="home-benefits-row"
        aria-label="Bé và bố mẹ nhận được gì"
        data-testid="home.benefits"
      >
        <ul className="home-benefits-list">
          <li className="home-benefit-item">
            <span className="home-benefit-icon" aria-hidden="true">
              <PopIcon name="gamepad" size={22} />
            </span>
            <span className="home-benefit-copy">
              <strong>3 trò chơi điều khiển bằng giọng nói</strong>
              <small>Bé cất tiếng nói để chơi, không cần bấm nhiều nút.</small>
            </span>
          </li>
          <li className="home-benefit-item">
            <span className="home-benefit-icon" aria-hidden="true">
              <PopIcon name="volume" size={22} />
            </span>
            <span className="home-benefit-copy">
              <strong>
                {exercises.length > 0 ? exercises.length.toLocaleString('vi-VN') : '2.606'} bài luyện nói đã duyệt
              </strong>
              <small>
                10 nhóm đối âm &amp; đa giọng Bắc – Nam · 30 chủ đề gần gũi, nghe chậm rồi nói theo.
              </small>
            </span>
          </li>
          <li className="home-benefit-item">
            <span className="home-benefit-icon" aria-hidden="true">
              <PopIcon name="map" size={22} />
            </span>
            <span className="home-benefit-copy">
              <strong>5 chặng từ âm đơn đến kể chuyện</strong>
              <small>Bố mẹ nghe lại bản thu và thấy bé đã đi tới đâu.</small>
            </span>
          </li>
        </ul>
      </section>

      <section
        className="home-guest-hero-split"
        id="home-auth-section"
        data-testid="home.guest-layout"
        aria-labelledby="home-auth-heading"
      >
        <div className="home-auth-intro">
          <p className="eyebrow">Dành cho bố mẹ</p>
          <h2 id="home-auth-heading">Đăng nhập hoặc tạo tài khoản</h2>
          <p className="home-auth-intro-lead">
            Một tài khoản cho cả nhà: tạo hồ sơ cho bé, chọn bài luyện và nghe lại bản thu khi bố mẹ
            rảnh.
          </p>
          <ul className="home-auth-points">
            <li>
              <PopIcon name="lock" size={16} />
              <span>Tài khoản được bảo vệ bằng mã xác thực gửi qua email.</span>
            </li>
            <li>
              <PopIcon name="heart" size={16} />
              <span>Hồ sơ của bé dùng biệt danh ở nhà, không cần họ tên đầy đủ.</span>
            </li>
            <li>
              <PopIcon name="users" size={16} />
              <span>Giọng mẫu Bắc – Nam tự nhiên cùng 30 chủ đề gần gũi đời sống.</span>
            </li>
          </ul>
        </div>
        <div className="home-auth-panel-shell" data-testid="home.auth.panel">
          <AdultAuthPanel apiUrl={apiUrl} onAuthenticated={onAuthenticated} />
        </div>
      </section>

      <section
        className="guest-voice-deck-box"
        id="home-voice-strip"
        data-testid="home.guest.voice-deck"
      >
        <div className="guest-voice-deck-head">
          <strong>
            <PopIcon name="volume" size={18} />{' '}
            <span>Thử ngay 5 nhóm âm &amp; giọng mẫu</span>
          </strong>
          <div className="guest-voice-deck-controls">
            <div className="guest-voice-unit-row" role="group" aria-label="Chọn 5 nhóm âm đối lập nghe thử">
              {GUEST_QUICK_TRY_GROUPS.map(group => (
                <button
                  key={group.slug}
                  type="button"
                  className={homeQuickTryGroup === group.slug ? 'chip-btn active' : 'chip-btn'}
                  aria-pressed={homeQuickTryGroup === group.slug}
                  onClick={() => onChangeQuickTryGroup(group.slug)}
                  data-testid={`home.quicktry.group-${group.slug}`}
                >
                  {group.label}
                </button>
              ))}
            </div>
            <Link
              href="/hoc"
              className="secondary guest-voice-shuffle-btn"
              data-testid="home.voice-deck.open-daily-path"
            >
              <PopIcon name="map" size={15} />
              <span>Lộ trình ngày</span>
            </Link>
            <Link
              href="/mua-chu"
              className="secondary guest-voice-shuffle-btn"
              data-testid="home.voice-deck.play-word-rain"
            >
              <PopIcon name="gamepad" size={15} />
              <span>Mưa chữ</span>
            </Link>
            <Link
              href="/non-la-jump"
              className="secondary guest-voice-shuffle-btn"
              data-testid="home.voice-deck.play-nonla-jump"
            >
              <PopIcon name="rocket" size={15} />
              <span>Nón Lá · Nói &amp; Nhảy</span>
            </Link>
            <Link
              href={`/voice-lab?group=${encodeURIComponent(activeQuickTryGroupMeta.pairGroup)}`}
              className="secondary guest-voice-shuffle-btn"
              data-testid="home.voice-deck.try-ln-mic"
            >
              <PopIcon name="mic" size={15} />
              <span>{`Nói thử ${activeQuickTryGroupMeta.shortBadge}`}</span>
            </Link>
            <button
              type="button"
              className="secondary guest-voice-shuffle-btn"
              onClick={onShuffleDeck}
              data-testid="home.voice-deck.shuffle"
            >
              <PopIcon name="shuffle" size={15} />
              <span>Đổi mẫu</span>
            </button>
          </div>
        </div>

        {playableHeroDeck.length > 0 ? (
          <div className="guest-voice-deck-grid">
            {playableHeroDeck.map(item => {
              const isPlaying = playingPreviewId === item.id && playingModelAudio;
              const topicMeta = getExerciseTopicMeta(item);
              return (
                <button
                  key={item.id}
                  type="button"
                  className={isPlaying ? 'guest-voice-pill-card playing' : 'guest-voice-pill-card'}
                  onClick={() => onPlayExercise(item)}
                  data-testid={`home.hero.voice-card.${item.id}`}
                >
                  <span className="guest-voice-pill-icon" aria-hidden="true">
                    <PopIcon name={isPlaying ? 'stop' : 'volume'} size={18} />
                  </span>
                  <span className="guest-voice-pill-copy">
                    <strong>{item.targetText}</strong>
                    <small>
                      {item.minimalPairText
                        ? `Đối âm: “${item.minimalPairText}”`
                        : `${CONTENT_UNIT_SHORT_LABELS[item.contentUnit]} · ${topicMeta.label}`}
                    </small>
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="muted no-margin">Đang kết nối kho bài học tiếng Việt…</p>
        )}
      </section>

      <div className="guest-ai-loop-panel guest-catalog-preview">
        <LandingSegmentedShowcase
          exercises={exercises}
          exerciseId={exerciseId}
          exercise={exercise}
          playingModelAudio={playingModelAudio}
          playingPreviewId={playingPreviewId}
          playbackRate={playbackRate}
          apiUrl={apiUrl}
          onSelectExercise={onSelectExercise}
          onPlayExercise={onPlayExercise}
        />
      </div>
    </>
  );
}
