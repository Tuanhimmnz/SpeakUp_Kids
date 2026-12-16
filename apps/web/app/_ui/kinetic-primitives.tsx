'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { resolveApiBaseUrl } from './api-url';
import { PopIcon, type PopIconName } from './icons';
import { MascotChichSvg, type ChichPoseInput } from './mascot-chich-svg';
import { resolveMediaHref } from './media-url';
import { Sticker, runWithViewTransition } from './pop-primitives';
import {
  SAMPLE_PLAYBACK_ERROR_MESSAGE,
  createSamplePlaybackController,
  type SamplePlaybackController,
} from './sample-playback-guard';
import { resumeSharedMediaAudioContext } from './voice-visualizer';
import type { TopicAccentTone } from './vietnamese-voice-catalog';

const DEFAULT_API_URL = resolveApiBaseUrl(process.env.NEXT_PUBLIC_API_URL);

export function usePrefersReducedMotion(): boolean {
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mediaQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReducedMotion(mediaQuery.matches);

    const handleChange = (event: MediaQueryListEvent) => {
      setReducedMotion(event.matches);
    };
    mediaQuery.addEventListener?.('change', handleChange);
    return () => {
      mediaQuery.removeEventListener?.('change', handleChange);
    };
  }, []);

  return reducedMotion;
}

export interface ScrollRevealSectionProps {
  children: React.ReactNode;
  id?: string;
  className?: string;
  ariaLabel?: string;
  testId?: string;
}

/**
 * Hiển thị nội dung mặc định ngay từ SSR để đảm bảo khả năng tiếp cận và kiểm thử tĩnh,
 * sau đó kích hoạt hiệu ứng cuộn mượt qua IntersectionObserver khi trình duyệt cho phép chuyển động.
 */
export function ScrollRevealSection({
  children,
  id,
  className,
  ariaLabel,
  testId,
}: ScrollRevealSectionProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [isRevealed, setIsRevealed] = useState(true);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mediaQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;

    if (mediaQuery?.matches || typeof IntersectionObserver === 'undefined') {
      setIsRevealed(true);
      return;
    }

    const node = containerRef.current;
    if (!node) return;

    const rect = node.getBoundingClientRect();
    const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 0;
    if (rect.top < viewportHeight * 0.92 && rect.bottom > 0) {
      setIsRevealed(true);
      return;
    }

    setIsRevealed(false);

    const observer = new IntersectionObserver(
      entries => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setIsRevealed(true);
            observer.disconnect();
            break;
          }
        }
      },
      { threshold: 0.12, rootMargin: '0px 0px -28px 0px' },
    );
    observer.observe(node);

    const handleMotionChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        setIsRevealed(true);
        observer.disconnect();
      }
    };
    mediaQuery?.addEventListener?.('change', handleMotionChange);

    return () => {
      observer.disconnect();
      mediaQuery?.removeEventListener?.('change', handleMotionChange);
    };
  }, []);

  const mergedClassName = [
    'kinetic-reveal',
    isRevealed ? 'kinetic-revealed' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      ref={containerRef}
      id={id}
      aria-label={ariaLabel}
      data-testid={testId}
      className={
        className
          ? mergedClassName
          : isRevealed
            ? 'kinetic-reveal kinetic-revealed'
            : 'kinetic-reveal'
      }
    >
      {children}
    </div>
  );
}

const SONIC_BAR_SPECS: ReadonlyArray<{
  x: number;
  y: number;
  height: number;
  fill: string;
}> = [
  { x: 26, y: 74, height: 32, fill: '#5eead4' },
  { x: 42, y: 58, height: 64, fill: '#2dd4bf' },
  { x: 58, y: 44, height: 92, fill: '#0d9488' },
  { x: 74, y: 62, height: 56, fill: '#38bdf8' },
  { x: 90, y: 50, height: 80, fill: '#fbbf24' },
  { x: 106, y: 68, height: 44, fill: '#fb7185' },
  { x: 246, y: 68, height: 44, fill: '#fb7185' },
  { x: 262, y: 50, height: 80, fill: '#fbbf24' },
  { x: 278, y: 62, height: 56, fill: '#38bdf8' },
  { x: 294, y: 44, height: 92, fill: '#0d9488' },
  { x: 310, y: 58, height: 64, fill: '#2dd4bf' },
  { x: 326, y: 74, height: 32, fill: '#5eead4' },
];

export function SonicWaveIllustration({
  state = 'hello',
  active = false,
  reducedMotion: reducedMotionProp,
}: {
  state?: ChichPoseInput;
  active?: boolean;
  reducedMotion?: boolean;
}) {
  const systemReducedMotion = usePrefersReducedMotion();
  const reducedMotion = reducedMotionProp ?? systemReducedMotion;
  const effectivePose: ChichPoseInput = active ? 'listening' : state;

  return (
    <div className="sonic-wave-shell">
      <svg
        className={reducedMotion ? 'sonic-wave-svg sonic-wave-reduced' : 'sonic-wave-svg'}
        viewBox="0 0 360 180"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <rect x="6" y="6" width="348" height="168" rx="28" fill="#f0fdfa" stroke="#99f6e4" strokeWidth="2" />
        <path
          d="M 18 134 C 78 118, 126 146, 180 132 C 234 118, 282 144, 342 128"
          stroke="#bae6fd"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <circle
          className="sonic-wave-ring"
          cx="180"
          cy="90"
          r="76"
          stroke="#99f6e4"
          strokeWidth="2"
          strokeDasharray="6 6"
        />
        <circle
          className="sonic-wave-ring"
          cx="180"
          cy="90"
          r="60"
          fill="#ccfbf1"
          fillOpacity="0.45"
          stroke="#2dd4bf"
          strokeWidth="2.2"
        />
        <circle
          className="sonic-wave-ring"
          cx="180"
          cy="90"
          r="46"
          fill="#ffffff"
          stroke="#0f766e"
          strokeWidth="2"
        />
        {SONIC_BAR_SPECS.map(bar => (
          <rect
            key={bar.x}
            className="sonic-wave-bar"
            x={bar.x}
            y={bar.y}
            width="8"
            height={bar.height}
            rx="4"
            fill={bar.fill}
          />
        ))}
        <circle cx="132" cy="34" r="5" fill="#fbbf24" />
        <circle cx="228" cy="30" r="4" fill="#fb7185" />
        <circle cx="236" cy="148" r="4.5" fill="#38bdf8" />
      </svg>
      <div className="sonic-wave-mascot-overlay">
        <MascotChichSvg state={effectivePose} size={78} reducedMotion={reducedMotion} />
      </div>
    </div>
  );
}

export type ToneExplorerItemId = 'ngang' | 'huyen' | 'sac' | 'hoi' | 'nga' | 'nang';

export interface VietnameseToneShowcaseItem {
  id: ToneExplorerItemId;
  toneLabel: string;
  contourSummary: string;
  word: string;
  meta: string;
  imagePath: string;
  audioPath: string;
  contourPath: string;
  startPoint: { cx: number; cy: number };
  endPoint: { cx: number; cy: number };
  strokeColor: string;
  toneClass: TopicAccentTone;
}

export const VIETNAMESE_TONE_SHOWCASE_ITEMS: readonly VietnameseToneShowcaseItem[] = [
  {
    id: 'ngang',
    toneLabel: 'Thanh ngang',
    contourSummary: 'Đường cao độ phẳng, giữ hơi đều và tự nhiên',
    word: 'hoa',
    meta: 'Âm đầu h- · Vần -oa · Không dấu',
    imagePath: '/illustrations/items/bong-hoa.svg',
    audioPath: '/audio/curated-vi/hoa.wav',
    contourPath: 'M 14 20 L 106 20',
    startPoint: { cx: 14, cy: 20 },
    endPoint: { cx: 106, cy: 20 },
    strokeColor: '#0f766e',
    toneClass: 'tone-teal',
  },
  {
    id: 'huyen',
    toneLabel: 'Thanh huyền',
    contourSummary: 'Đường cao độ hạ dần êm ái về âm vực trầm',
    word: 'mèo',
    meta: 'Âm đầu m- · Vần -eo · Dấu huyền',
    imagePath: '/illustrations/items/con-meo.svg',
    audioPath: '/audio/curated-vi/meo.wav',
    contourPath: 'M 14 16 C 46 20, 76 28, 106 34',
    startPoint: { cx: 14, cy: 16 },
    endPoint: { cx: 106, cy: 34 },
    strokeColor: '#0284c7',
    toneClass: 'tone-teal',
  },
  {
    id: 'sac',
    toneLabel: 'Thanh sắc',
    contourSummary: 'Đường cao độ vươn lên sáng rõ ở nửa cuối vần',
    word: 'cá',
    meta: 'Âm đầu c- · Vần -a · Dấu sắc',
    imagePath: '/illustrations/items/con-ca.svg',
    audioPath: '/audio/curated-vi/ca.wav',
    contourPath: 'M 14 30 C 48 28, 76 18, 106 9',
    startPoint: { cx: 14, cy: 30 },
    endPoint: { cx: 106, cy: 9 },
    strokeColor: '#d97706',
    toneClass: 'tone-amber',
  },
  {
    id: 'hoi',
    toneLabel: 'Thanh hỏi',
    contourSummary: 'Đường cao độ lượn xuống trầm rồi nâng nhẹ cuối âm',
    word: 'biển',
    meta: 'Âm đầu b- · Vần -iên · Dấu hỏi',
    imagePath: '/illustrations/items/bai-bien.svg',
    audioPath: '/audio/curated-vi/bien.wav',
    contourPath: 'M 14 18 C 40 35, 74 36, 106 19',
    startPoint: { cx: 14, cy: 18 },
    endPoint: { cx: 106, cy: 19 },
    strokeColor: '#7c3aed',
    toneClass: 'tone-purple',
  },
  {
    id: 'nga',
    toneLabel: 'Thanh ngã',
    contourSummary: 'Nhịp ngắt thanh hầu ở giữa rồi vút cao rõ nét',
    word: 'sữa',
    meta: 'Âm đầu s- · Vần -ưa · Dấu ngã',
    imagePath: '/illustrations/items/coc-sua.svg',
    audioPath: '/audio/curated-vi/sua.wav',
    contourPath: 'M 14 25 C 32 30, 46 28, 54 22 M 64 19 C 80 12, 94 10, 106 8',
    startPoint: { cx: 14, cy: 25 },
    endPoint: { cx: 106, cy: 8 },
    strokeColor: '#9333ea',
    toneClass: 'tone-purple',
  },
  {
    id: 'nang',
    toneLabel: 'Thanh nặng',
    contourSummary: 'Đường cao độ xuống thấp nhanh và khép gọn âm tiết',
    word: 'vịt',
    meta: 'Âm đầu v- · Vần -it · Dấu nặng',
    imagePath: '/illustrations/items/vit-con.svg',
    audioPath: '/audio/curated-vi/vit.wav',
    contourPath: 'M 14 22 C 42 29, 68 35, 94 37',
    startPoint: { cx: 14, cy: 22 },
    endPoint: { cx: 94, cy: 37 },
    strokeColor: '#ea580c',
    toneClass: 'tone-amber',
  },
] as const;

export function configureCrossOriginSampleAudio(
  targetAudio: unknown,
  mediaHref: string,
): void {
  const htmlPlayer = targetAudio as HTMLAudioElement;
  if (!htmlPlayer || typeof htmlPlayer.removeAttribute !== 'function') return;

  if (/^https?:\/\//i.test(mediaHref) && typeof window !== 'undefined') {
    try {
      const parsed = new URL(mediaHref, window.location.origin);
      if (parsed.origin !== window.location.origin) {
        htmlPlayer.crossOrigin = 'anonymous';
      } else {
        htmlPlayer.removeAttribute('crossorigin');
      }
    } catch {
      htmlPlayer.removeAttribute('crossorigin');
    }
  } else {
    htmlPlayer.removeAttribute('crossorigin');
  }
}

export function VietnameseToneExplorer({
  apiUrl = DEFAULT_API_URL,
  embedded = false,
}: {
  apiUrl?: string;
  embedded?: boolean;
}) {
  const [selectedToneId, setSelectedToneId] = useState<ToneExplorerItemId>('ngang');
  const [playingToneId, setPlayingToneId] = useState<string | null>(null);
  const [playbackRate, setPlaybackRate] = useState<0.8 | 1>(1);
  const [playbackNotice, setPlaybackNotice] = useState('');
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const mountedRef = useRef(true);
  const samplePlaybackRef = useRef<SamplePlaybackController | null>(null);

  if (!samplePlaybackRef.current) {
    samplePlaybackRef.current = createSamplePlaybackController({
      speakerTailMs: 0,
      errorMessage: SAMPLE_PLAYBACK_ERROR_MESSAGE,
      onStateChange: snap => {
        if (!mountedRef.current) return;
        setPlayingToneId(snap.isPlaying ? snap.playingItemKey : null);
      },
      onPlaybackError: message => {
        if (!mountedRef.current) return;
        setPlaybackNotice(message || SAMPLE_PLAYBACK_ERROR_MESSAGE);
      },
    });
  }

  useEffect(() => {
    mountedRef.current = true;
    const stopPlayback = () => {
      samplePlaybackRef.current?.invalidate();
      setPlayingToneId(null);
    };
    const handleVisibility = () => {
      if (document.hidden) stopPlayback();
    };
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', stopPlayback);

    return () => {
      mountedRef.current = false;
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', stopPlayback);
      samplePlaybackRef.current?.invalidate({ releaseElement: true, silent: true });
      audioRef.current = null;
    };
  }, []);

  function handleRateToggle(nextRate: 0.8 | 1) {
    setPlaybackRate(nextRate);
    if (audioRef.current) {
      try {
        audioRef.current.playbackRate = nextRate;
      } catch {
        // Ignore live playbackRate updates on unsupported media runtimes.
      }
    }
  }

  function handlePlayTone(toneItem: VietnameseToneShowcaseItem) {
    resumeSharedMediaAudioContext();
    setSelectedToneId(toneItem.id);
    const currentSnap = samplePlaybackRef.current?.snapshot();
    if (
      (playingToneId === toneItem.id || currentSnap?.playingItemKey === toneItem.id) &&
      currentSnap?.isPlaying
    ) {
      samplePlaybackRef.current?.invalidate();
      setPlayingToneId(null);
      return;
    }

    const mediaHref = resolveMediaHref(apiUrl, toneItem.audioPath);
    if (!mediaHref) {
      setPlaybackNotice(SAMPLE_PLAYBACK_ERROR_MESSAGE);
      return;
    }

    setPlaybackNotice('');
    let player = audioRef.current;
    if (!player) {
      player = new Audio();
      audioRef.current = player;
    }

    samplePlaybackRef.current?.startPlayback({
      itemKey: toneItem.id,
      audio: player,
      src: mediaHref,
      playbackRate,
      configureAudio: targetAudio => {
        configureCrossOriginSampleAudio(targetAudio, mediaHref);
      },
    });
  }

  return (
    <section
      className={embedded ? 'tone-explorer-section' : 'panel tone-explorer-section'}
      aria-label="Trạm khám phá 6 thanh điệu tiếng Việt"
      data-testid="about.tone-explorer"
    >
      <div className="tone-explorer-header">
        <div>
          <p className="about-chapter-kicker">NGỮ ÂM TIẾNG VIỆT &amp; GIỌNG ĐỌC NGƯỜI THẬT</p>
          <h2>Trạm Khám Phá 6 Thanh Điệu Tiếng Việt</h2>
          <p className="muted">
            Nghe giọng đọc người thật ở hai nhịp độ và quan sát đường cao độ trực quan của 6 thanh
            điệu tiếng Việt.
          </p>
        </div>
        <div className="actions" role="group" aria-label="Tốc độ nghe mẫu thanh điệu">
          <button
            type="button"
            className={playbackRate === 0.8 ? 'secondary active' : 'secondary'}
            aria-pressed={playbackRate === 0.8}
            onClick={() => handleRateToggle(0.8)}
            data-testid="about.tone-rate.slow"
          >
            <PopIcon name="clock" size={16} />
            <span>0,8× Chậm rõ</span>
          </button>
          <button
            type="button"
            className={playbackRate === 1 ? 'secondary active' : 'secondary'}
            aria-pressed={playbackRate === 1}
            onClick={() => handleRateToggle(1)}
            data-testid="about.tone-rate.normal"
          >
            <PopIcon name="play" size={16} />
            <span>1,0× Tự nhiên</span>
          </button>
        </div>
      </div>

      {playbackNotice && (
        <p role="status" className="muted" data-testid="about.tone-playback-notice">
          {playbackNotice}
        </p>
      )}

      <div className="tone-explorer-grid" role="list" aria-label="Danh sách 6 thanh điệu tiếng Việt">
        {VIETNAMESE_TONE_SHOWCASE_ITEMS.map(toneItem => {
          const isSelected = selectedToneId === toneItem.id;
          const isPlaying = playingToneId === toneItem.id;
          const isHighlighted = isSelected || isPlaying;
          const imageHref = resolveMediaHref(apiUrl, toneItem.imagePath);

          return (
            <article
              key={toneItem.id}
              role="listitem"
              className={isHighlighted ? 'tone-card tone-card-active' : 'tone-card'}
              data-testid={`about.tone-card.${toneItem.id}`}
            >
              <div className="tone-card-head">
                <span
                  className={
                    toneItem.toneClass === 'tone-teal'
                      ? 'badge tone-card-badge tone-teal'
                      : toneItem.toneClass === 'tone-amber'
                        ? 'badge tone-card-badge tone-amber'
                        : toneItem.toneClass === 'tone-purple'
                          ? 'badge tone-card-badge tone-purple'
                          : 'badge tone-card-badge tone-neutral'
                  }
                >
                  {toneItem.toneLabel}
                </span>
                <span className="badge badge-info">Giọng người thật</span>
              </div>

              <svg
                className="tone-card-contour-svg"
                viewBox="0 0 120 44"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
                aria-hidden="true"
              >
                <line
                  x1="10"
                  y1="10"
                  x2="110"
                  y2="10"
                  stroke="#cbd5e1"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
                <line
                  x1="10"
                  y1="22"
                  x2="110"
                  y2="22"
                  stroke="#cbd5e1"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
                <line
                  x1="10"
                  y1="34"
                  x2="110"
                  y2="34"
                  stroke="#cbd5e1"
                  strokeWidth="1"
                  strokeDasharray="3 3"
                />
                <path
                  d={toneItem.contourPath}
                  stroke={toneItem.strokeColor}
                  strokeWidth="3.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle
                  cx={toneItem.startPoint.cx}
                  cy={toneItem.startPoint.cy}
                  r="3.2"
                  fill="#ffffff"
                  stroke={toneItem.strokeColor}
                  strokeWidth="2"
                />
                <circle
                  cx={toneItem.endPoint.cx}
                  cy={toneItem.endPoint.cy}
                  r="4"
                  fill={toneItem.strokeColor}
                />
              </svg>

              <div className="tone-card-word-row">
                <div className={isPlaying ? 'tone-vinyl-disc tone-vinyl-spinning' : 'tone-vinyl-disc'}>
                  {imageHref && (
                    <img
                      src={imageHref}
                      alt={`Minh họa từ ${toneItem.word}`}
                      width={56}
                      height={56}
                    />
                  )}
                </div>
                <div>
                  <strong className="tone-card-word">{toneItem.word}</strong>
                  <div className="tone-card-meta">{toneItem.meta}</div>
                </div>
              </div>

              <p className="muted">{toneItem.contourSummary}</p>

              <button
                type="button"
                className={
                  isPlaying ? 'secondary tone-card-play-btn active' : 'secondary tone-card-play-btn'
                }
                aria-pressed={isPlaying}
                onFocus={() => setSelectedToneId(toneItem.id)}
                onClick={() => {
                  setSelectedToneId(toneItem.id);
                  handlePlayTone(toneItem);
                }}
                data-testid={`about.tone-play.${toneItem.id}`}
              >
                <PopIcon name={isPlaying ? 'stop' : 'volume-wave'} size={18} />
                <span>
                  {isPlaying
                    ? `Đang phát “${toneItem.word}” (${playbackRate === 0.8 ? '0,8×' : '1,0×'})`
                    : `Nghe mẫu “${toneItem.word}”`}
                </span>
              </button>
            </article>
          );
        })}
      </div>
    </section>
  );
}

export type PersonaRoleId = 'child' | 'guardian' | 'editor' | 'admin';

export interface PersonaShowcaseSpec {
  id: PersonaRoleId;
  tabLabel: string;
  tabIcon: PopIconName;
  roleBadge: string;
  headline: string;
  summary: string;
  highlights: readonly string[];
  mascotPose: ChichPoseInput;
  illustrationPath: string;
  illustrationAlt: string;
  primaryHref: string;
  primaryCta: string;
  primaryIcon: PopIconName;
  secondaryHref: string;
  secondaryCta: string;
  secondaryIcon: PopIconName;
}

export const PERSONA_SHOWCASE_ITEMS: readonly PersonaShowcaseSpec[] = [
  {
    id: 'child',
    tabLabel: 'Góc của Bé',
    tabIcon: 'star',
    roleBadge: 'Góc của Bé · 5 Đảo & 5 Trò Chơi Giọng Nói',
    headline: 'Nút thu âm lớn, 5 hòn đảo tươi sáng và lời khen ấm áp cho mọi lượt nói',
    summary:
      'Không gian riêng của bé tách biệt hoàn toàn với nhận xét người lớn, không đếm ngược thời gian và luôn ẩn chữ trên thẻ đố tranh.',
    highlights: [
      'Nút thu âm tròn lớn kèm vòng sóng âm trực quan, tự khóa khi loa đang phát mẫu.',
      'Bản đồ 5 hòn đảo cùng 5 trò chơi giọng nói: Phi Đội Nón Lá, Pha Lê 6 Thanh, Truyện Kể, Mưa Chữ và Nón Lá Vượt Đồng.',
      'Sổ 12 nhãn dán khích lệ nỗ lực và cổng phép tính giữ 3 giây trước khi sang khu người lớn.',
    ],
    mascotPose: 'happy',
    illustrationPath: '/assets/4d/island-stage1-mouth-4d.png',
    illustrationAlt: 'Minh họa đảo Bậc 1 và không gian luyện nói của bé',
    primaryHref: '/',
    primaryCta: 'Vào Góc của Bé',
    primaryIcon: 'mic',
    secondaryHref: '/library',
    secondaryCta: 'Xem kho 2.606 bài 5 chặng',
    secondaryIcon: 'book',
  },
  {
    id: 'guardian',
    tabLabel: 'Phụ huynh',
    tabIcon: 'home',
    roleBadge: 'Cha mẹ & Đồng giám hộ · Quyền riêng tư gia đình',
    headline: 'Làm chủ quyền thu âm, chọn trọng tâm luyện nói và theo dõi tiến độ của con',
    summary:
      'Bố mẹ tạo hồ sơ bằng biệt danh ở nhà, bật hoặc tắt thu âm bất cứ lúc nào và nhận gợi ý 5 phút đồng hành mỗi tối.',
    highlights: [
      'Rút lại đồng ý thu âm chỉ với một chạm; mọi bản thu đang chờ sẽ dừng ngay lập tức.',
      'Chọn nhóm âm ưu tiên, xem lịch sử luyện tập 7–31 ngày và nghe lại bản thu của con an toàn.',
      'Mã mời người đồng hành dùng một lần trong 24 giờ và có thể thu hồi bất cứ lúc nào.',
    ],
    mascotPose: 'hello',
    illustrationPath: '/illustrations/items/ba-me.svg',
    illustrationAlt: 'Minh họa gia đình đồng hành cùng bé mỗi ngày',
    primaryHref: '/workspace/guardian',
    primaryCta: 'Mở Cổng Phụ huynh',
    primaryIcon: 'users',
    secondaryHref: '/non-la-jump',
    secondaryCta: 'Chơi Nói & Nhảy L/N',
    secondaryIcon: 'play',
  },
  {
    id: 'editor',
    tabLabel: 'Biên tập Học liệu',
    tabIcon: 'layers',
    roleBadge: 'Biên tập Học liệu · Lộ trình 5 chặng',
    headline: 'Biên soạn từ vựng gần gũi, tranh minh họa rõ nét và giọng đọc mẫu hai miền',
    summary:
      'Đội ngũ học liệu chăm chút kho 2.606 bài luyện nói và 56 truyện kể tương tác mà không tiếp cận dữ liệu riêng tư của bất kỳ bé nào.',
    highlights: [
      'Chuẩn hóa dấu thanh, cặp đối âm tiếng Việt, gợi ý môi lưỡi và tranh đố không lộ chữ.',
      'Đối chiếu giọng đọc mẫu Bắc – Nam tự nhiên theo 5 chặng từ âm đơn đến kể chuyện.',
      'Mọi bài học mới đều qua bước duyệt nội dung kỹ lưỡng trước khi mở cho gia đình.',
    ],
    mascotPose: 'listening',
    illustrationPath: '/assets/4d/island-stage2-tones-4d.png',
    illustrationAlt: 'Minh họa biên tập học liệu 5 chặng và thanh điệu tiếng Việt',
    primaryHref: '/workspace/admin?tab=content',
    primaryCta: 'Mở kho biên tập 5 chặng',
    primaryIcon: 'sliders',
    secondaryHref: '/library',
    secondaryCta: 'Tra cứu Kho giọng mẫu',
    secondaryIcon: 'search',
  },
  {
    id: 'admin',
    tabLabel: 'Quản trị hệ thống',
    tabIcon: 'shield',
    roleBadge: 'Quản trị & Bảo vệ an toàn nền tảng',
    headline: 'Giữ môi trường học tập ổn định, minh bạch quyền truy cập và xóa dữ liệu đúng hạn',
    summary:
      'Đảm bảo quyền riêng tư của từng gia đình được tôn trọng xuyên suốt từ lúc tạo hồ sơ biệt danh đến khi xóa dữ liệu theo yêu cầu.',
    highlights: [
      'Mọi lượt mở nghe bản thu đều kiểm tra đúng quyền bố mẹ hoặc người đồng hành được gia đình ủy quyền.',
      'Duyệt xuất bản học liệu mới để nội dung đến với trẻ luôn trong sáng, gần gũi và an toàn.',
      'Tự động dọn sạch tệp âm thanh quá hạn lưu trữ hoặc ngay khi gia đình xóa hồ sơ.',
    ],
    mascotPose: 'thinking',
    illustrationPath: '/assets/4d/hero-archipelago-4d.png',
    illustrationAlt: 'Minh họa Bảng Quản trị hệ thống điều phối toàn diện',
    primaryHref: '/workspace/admin',
    primaryCta: 'Mở Quản trị hệ thống',
    primaryIcon: 'layers',
    secondaryHref: '/voice-lab',
    secondaryCta: 'Mở Phòng thử giọng L/N',
    secondaryIcon: 'mic',
  },
] as const;

export function InteractivePersonaShowcase({
  apiUrl = DEFAULT_API_URL,
  initialRole = 'child',
  embedded = false,
}: {
  apiUrl?: string;
  initialRole?: PersonaRoleId;
  embedded?: boolean;
}) {
  const [activeRole, setActiveRole] = useState<PersonaRoleId>(initialRole);
  const reducedMotion = usePrefersReducedMotion();

  const currentPersona =
    PERSONA_SHOWCASE_ITEMS.find(item => item.id === activeRole) ?? PERSONA_SHOWCASE_ITEMS[0]!;
  const illustrationHref = resolveMediaHref(apiUrl, currentPersona.illustrationPath);

  function selectPersonaRole(nextRole: PersonaRoleId) {
    runWithViewTransition(() => {
      setActiveRole(nextRole);
    });
  }

  function handlePersonaTabKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const total = PERSONA_SHOWCASE_ITEMS.length;
    if (total <= 0) return;
    const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]'));
    const targetTab =
      event.target instanceof HTMLElement ? event.target.closest<HTMLElement>('[role="tab"]') : null;
    const focusedIndex = targetTab ? tabs.indexOf(targetTab) : -1;
    const activeIndex = Math.max(
      0,
      PERSONA_SHOWCASE_ITEMS.findIndex(item => item.id === activeRole),
    );
    const baseIndex = focusedIndex >= 0 ? focusedIndex : activeIndex;

    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (baseIndex + 1) % total;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (baseIndex - 1 + total) % total;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = total - 1;
    }
    if (nextIndex === null) return;

    event.preventDefault();
    const nextItem = PERSONA_SHOWCASE_ITEMS[nextIndex];
    if (nextItem) {
      selectPersonaRole(nextItem.id);
    }
    tabs[nextIndex]?.focus();
  }

  return (
    <section
      className={embedded ? 'persona-tour-section' : 'panel persona-tour-section'}
      aria-label="Hành trình 4 vai trò đồng hành"
      data-testid="about.persona-showcase"
    >
      <div className="tone-explorer-header">
        <div>
          <p className="about-chapter-kicker">KHÔNG GIAN ĐỒNG HÀNH CHO GIA ĐÌNH</p>
          <h2>4 Không Gian Riêng Trên Cùng Một Chuẩn Tôn Trọng Trẻ</h2>
          <p className="muted">
            Giữ trọn niềm vui hồn nhiên của bé song song với công cụ đồng hành rõ ràng cho gia đình.
          </p>
        </div>
        <Sticker seedKey={`persona-${currentPersona.id}`} tone="mint" icon="sparkles">
          Đồng hành ấm áp
        </Sticker>
      </div>

      <div
        className="persona-tabs-bar"
        role="tablist"
        aria-label="Chọn vai trò để xem chi tiết"
        onKeyDown={handlePersonaTabKeyDown}
      >
        {PERSONA_SHOWCASE_ITEMS.map(persona => {
          const isSelected = persona.id === activeRole;
          return (
            <button
              key={persona.id}
              type="button"
              role="tab"
              id={`persona-tab-${persona.id}`}
              aria-selected={isSelected}
              aria-controls={`persona-panel-${persona.id}`}
              tabIndex={isSelected ? 0 : -1}
              className={isSelected ? 'persona-tab-btn active' : 'persona-tab-btn'}
              onClick={() => selectPersonaRole(persona.id)}
              data-testid={`about.role-tab.${persona.id}`}
            >
              <PopIcon name={persona.tabIcon} size={18} />
              <span>{persona.tabLabel}</span>
            </button>
          );
        })}
      </div>

      <article
        className="persona-stage-card"
        role="tabpanel"
        id={`persona-panel-${currentPersona.id}`}
        aria-labelledby={`persona-tab-${currentPersona.id}`}
        data-testid={`about.role-stage.${currentPersona.id}`}
      >
        <div className="persona-stage-grid">
          <div>
            <span className="badge badge-done">{currentPersona.roleBadge}</span>
            <h3>{currentPersona.headline}</h3>
            <p className="muted">{currentPersona.summary}</p>
            <ul className="persona-highlights-list">
              {currentPersona.highlights.map(point => (
                <li key={point}>{point}</li>
              ))}
            </ul>
            <div className="actions">
              <Link href={currentPersona.primaryHref} className="secondary button-link">
                <PopIcon name={currentPersona.primaryIcon} size={18} />
                <span>{currentPersona.primaryCta}</span>
              </Link>
              <Link href={currentPersona.secondaryHref} className="secondary nav-switch-link">
                <PopIcon name={currentPersona.secondaryIcon} size={18} />
                <span>{currentPersona.secondaryCta}</span>
              </Link>
            </div>
          </div>

          <div className="persona-visual-frame">
            <MascotChichSvg
              state={currentPersona.mascotPose}
              size={84}
              reducedMotion={reducedMotion}
            />
            {illustrationHref && (
              <img
                src={illustrationHref}
                alt={currentPersona.illustrationAlt}
                width={96}
                height={96}
              />
            )}
          </div>
        </div>
      </article>
    </section>
  );
}
