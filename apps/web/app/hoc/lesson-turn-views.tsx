'use client';

import React from 'react';
import Link from 'next/link';
import type {
  DailyPathResponseType,
  DailyPathTurnType,
  DailyTurnSourceBucketType,
} from '@speakup/contracts';
import { PopIcon } from '../_ui/icons';
import { MascotChichSvg } from '../_ui/mascot-chich-svg';
import { resolveMediaHref } from '../_ui/media-url';
import { Sticker } from '../_ui/pop-primitives';
import { sanitizeChildFeedbackText } from './hoc-preview-data';

const BUCKET_LABELS_VI: Readonly<Record<DailyTurnSourceBucketType, string>> = {
  NEW: 'Bài mới hôm nay',
  REVIEW: 'Ôn tập Leitner',
  CONFUSED_FOCUS: 'Nhóm âm trọng tâm',
};

export function LessonPlayerHeader({
  turns,
  turnIdx,
  sourceBucket,
  playbackRate,
  onChangeRate,
  onExitToMap,
}: {
  readonly turns: readonly DailyPathTurnType[];
  readonly turnIdx: number;
  readonly sourceBucket: DailyTurnSourceBucketType;
  readonly playbackRate: 0.8 | 1;
  readonly onChangeRate: (rate: 0.8 | 1) => void;
  readonly onExitToMap: () => void;
}) {
  return (
    <header className="hoc-player-header">
      <button type="button" className="hoc-btn hoc-btn-secondary" onClick={onExitToMap} data-testid="hoc.lesson.back-btn">
        <PopIcon name="arrow-left" size={18} />
        <span>Bản đồ</span>
      </button>
      <div className="hoc-turn-progress" aria-label={`Lượt ${turnIdx + 1} trên ${turns.length}`}>
        <span className="hoc-turn-count-label">
          Lượt {turnIdx + 1} / {turns.length} · {BUCKET_LABELS_VI[sourceBucket]}
        </span>
        <div className="hoc-turn-segments">
          {turns.map((t, idx) => (
            <span
              key={t.turnIndex}
              className={idx < turnIdx ? 'hoc-turn-seg hoc-turn-seg-done' : idx === turnIdx ? 'hoc-turn-seg hoc-turn-seg-active' : 'hoc-turn-seg'}
            />
          ))}
        </div>
      </div>
      <div className="hoc-speed-toggle" role="group" aria-label="Tốc độ giọng mẫu Bắc Bộ" data-testid="hoc.lesson.speed-toggle">
        <button type="button" className={playbackRate === 1 ? 'hoc-speed-btn hoc-speed-active' : 'hoc-speed-btn'} aria-pressed={playbackRate === 1} onClick={() => onChangeRate(1)} data-testid="hoc.speed.normal">
          1,0×
        </button>
        <button type="button" className={playbackRate === 0.8 ? 'hoc-speed-btn hoc-speed-active' : 'hoc-speed-btn'} aria-pressed={playbackRate === 0.8} onClick={() => onChangeRate(0.8)} data-testid="hoc.speed.slow">
          Chậm 0,8×
        </button>
      </div>
    </header>
  );
}

export function SpeakingTurnStage({
  turn,
  apiUrl,
  isEthnic,
  hideTargetText,
  playingModel,
  recording,
  scoringBusy,
  onPlayModel,
  onToggleRecord,
}: {
  readonly turn: DailyPathTurnType;
  readonly apiUrl: string;
  readonly isEthnic: boolean;
  readonly hideTargetText: boolean;
  readonly playingModel: boolean;
  readonly recording: boolean;
  readonly scoringBusy: boolean;
  readonly onPlayModel: () => void;
  readonly onToggleRecord: () => void;
}) {
  const resolvedPromptImg = resolveMediaHref(apiUrl, turn.exercise.promptImage);
  const modeKicker =
    turn.turnKind === 'PICTURE_NAMING'
      ? 'Nhìn tranh gọi tên'
      : turn.turnKind === 'READ_WORD'
        ? 'Đọc to rõ chữ'
        : 'Nghe và nhắc lại';

  return (
    <div className="hoc-turn-stage" data-testid={`hoc.turn.${turn.turnKind.toLowerCase()}`}>
      {isEthnic && (
        <div className="hoc-ethnic-step-banner" data-testid="hoc.speak.ethnic-step2">
          <PopIcon name="mic" size={18} />
          <strong>Bước 2: Đến lượt bé cất lời theo mẫu 0,8×</strong>
        </div>
      )}
      <div className="hoc-prompt-showcase">
        {resolvedPromptImg && (
          <img
            src={resolvedPromptImg}
            alt="Tranh gợi ý bài luyện nói"
            width={112}
            height={112}
            className="hoc-prompt-img"
          />
        )}
        <div className="hoc-prompt-copy">
          <span className="hoc-kicker-tag">{modeKicker}</span>
          <h3 className="hoc-target-heading">
            {hideTargetText
              ? 'Đây là gì nhỉ? Bé gọi tên tranh nhé!'
              : turn.exercise.targetText}
          </h3>
          <p className="hoc-articulatory-tip">
            {sanitizeChildFeedbackText(turn.exercise.articulatoryHint)}
          </p>
        </div>
      </div>
      <div className="hoc-speak-controls">
        {turn.exercise.modelAudio && (
          <button
            type="button"
            className="hoc-btn hoc-btn-secondary"
            onClick={onPlayModel}
            data-testid="hoc.speak.play-model"
          >
            <PopIcon name={playingModel ? 'stop' : 'volume'} size={20} />
            <span>{playingModel ? 'Đang phát mẫu' : 'Nghe mẫu Bắc Bộ'}</span>
          </button>
        )}
        <button
          type="button"
          className={
            recording ? 'hoc-btn hoc-btn-record hoc-recording' : 'hoc-btn hoc-btn-record'
          }
          disabled={scoringBusy}
          onClick={onToggleRecord}
          data-testid="hoc.speak.record-btn"
        >
          <PopIcon name={recording ? 'stop' : 'mic'} size={22} />
          <span>
            {scoringBusy
              ? 'Chim Chích đang lắng nghe...'
              : recording
                ? 'Dừng ghi âm'
                : 'Bấm để bé nói'}
          </span>
        </button>
      </div>
    </div>
  );
}

export interface ListenChoiceOption {
  readonly kind: 'target' | 'foil';
  readonly label: string;
  readonly image: string | null;
}

export function buildListenSelectChoices(turn: DailyPathTurnType): ListenChoiceOption[] {
  const targetCard: ListenChoiceOption = {
    kind: 'target',
    label: turn.exercise.targetText,
    image: turn.exercise.promptImage,
  };
  const foilCard: ListenChoiceOption = {
    kind: 'foil',
    label: turn.exercise.minimalPairText || 'từ đối âm',
    image: turn.exercise.minimalPairImage,
  };
  return (turn.turnIndex & 1) === 0 ? [targetCard, foilCard] : [foilCard, targetCard];
}

export function ListenSelectTurnStage({
  turn,
  apiUrl,
  isEthnic,
  playingModel,
  selectedChoice,
  turnDone,
  onPlayModel,
  onPickChoice,
}: {
  readonly turn: DailyPathTurnType;
  readonly apiUrl: string;
  readonly isEthnic: boolean;
  readonly playingModel: boolean;
  readonly selectedChoice: 'target' | 'foil' | null;
  readonly turnDone: boolean;
  readonly onPlayModel: () => void;
  readonly onPickChoice: (kind: 'target' | 'foil') => void;
}) {
  const choices = buildListenSelectChoices(turn);

  return (
    <div className="hoc-turn-stage" data-testid="hoc.turn.listen-select">
      {isEthnic && (
        <div className="hoc-ethnic-step-banner" data-testid="hoc.listen-select.ethnic-step1">
          <PopIcon name="headphones" size={18} />
          <strong>Bước 1: Nghe phân biệt mẫu Bắc Bộ</strong>
          <span>Nghe kỹ rồi chạm thẻ khớp với tiếng vừa phát trước khi tới lượt bé nói</span>
        </div>
      )}
      <h3>Bé nghe mẫu Bắc Bộ rồi chạm vào thẻ khớp âm nhé</h3>
      <button
        type="button"
        className="hoc-btn hoc-btn-primary"
        onClick={onPlayModel}
        data-testid="hoc.listen-select.play-btn"
      >
        <PopIcon name={playingModel ? 'stop' : 'volume-wave'} size={20} />
        <span>{playingModel ? 'Đang phát mẫu...' : 'Nghe mẫu Bắc Bộ'}</span>
      </button>

      <div className="hoc-choice-grid">
        {choices.map(opt => {
          const isPicked = selectedChoice === opt.kind;
          const optImg = resolveMediaHref(apiUrl, opt.image);
          const cardClass =
            isPicked && opt.kind === 'target'
              ? 'hoc-choice-card hoc-choice-ok'
              : isPicked && opt.kind === 'foil'
                ? 'hoc-choice-card hoc-choice-warm'
                : 'hoc-choice-card';
          return (
            <button
              key={opt.kind}
              type="button"
              className={cardClass}
              onClick={() => onPickChoice(opt.kind)}
              data-testid={`hoc.listen-select.option-${opt.kind}`}
            >
              {optImg && <img src={optImg} alt="" aria-hidden="true" width={72} height={72} />}
              <strong className="hoc-choice-word">{opt.label}</strong>
            </button>
          );
        })}
      </div>

      {selectedChoice === 'foil' && !turnDone && (
        <p className="hoc-gentle-coach" data-testid="hoc.listen-select.gentle-hint">
          Hai tiếng này gần giống nhau lắm! Bé nghe lại mẫu chậm 0,8× rồi chạm thẻ bên cạnh nhé.
        </p>
      )}
    </div>
  );
}

export function LessonCelebrationCard({
  dailyPath,
  totalTurns,
  correctTurns,
  earnedXp,
  liveStreakDays,
  onExitToMap,
}: {
  readonly dailyPath: DailyPathResponseType;
  readonly totalTurns: number;
  readonly correctTurns: number;
  readonly earnedXp: number;
  readonly liveStreakDays: number;
  readonly onExitToMap: () => void;
}) {
  const safeTotal = Math.max(1, totalTurns);
  const starsEarned =
    correctTurns * 3 >= safeTotal * 2 ? 3 : correctTurns * 3 >= safeTotal ? 2 : 1;

  return (
    <section className="hoc-celebration-card" data-testid="hoc.lesson.celebration">
      <MascotChichSvg state="happy" size={76} />
      <h2>Hoan hô bé đã hoàn thành bài học hôm nay!</h2>
      <div
        className="hoc-stars-row"
        data-testid="hoc.celebration.stars"
        aria-label={`Đạt ${starsEarned} trên 3 ngôi sao`}
      >
        {[1, 2, 3].map(starIdx => (
          <span
            key={starIdx}
            className={starIdx <= starsEarned ? 'hoc-star-orb hoc-star-lit' : 'hoc-star-orb'}
          >
            <PopIcon name="star" size={28} />
          </span>
        ))}
      </div>
      <div className="hoc-celebration-stats">
        <div className="hoc-stat-pill" data-testid="hoc.celebration.xp">
          <PopIcon name="sparkles" size={18} />
          <strong>+{Math.max(15, earnedXp)} XP</strong>
        </div>
        <div className="hoc-stat-pill" data-testid="hoc.celebration.streak">
          <PopIcon name="sun" size={18} />
          <strong>Chuỗi ngày: {liveStreakDays} ngày liên tiếp</strong>
        </div>
      </div>
      <div className="hoc-sticker-reward" data-testid="hoc.celebration.sticker">
        <Sticker seedKey={dailyPath.todayLesson.unitId} tone="sun">
          Nhãn dán Chặng: {dailyPath.todayLesson.lessonTitle}
        </Sticker>
      </div>
      <div className="hoc-celebration-actions">
        <button
          type="button"
          className="hoc-btn hoc-btn-primary"
          onClick={onExitToMap}
          data-testid="hoc.celebration.back-to-map"
        >
          <PopIcon name="map" size={18} />
          <span>Về lộ trình ngày</span>
        </button>
        <Link
          href="/mua-chu"
          className="hoc-btn hoc-btn-accent"
          data-testid="hoc.celebration.play-word-rain"
        >
          <PopIcon name="gamepad" size={18} />
          <span>Chơi Mưa chữ</span>
        </Link>
      </div>
    </section>
  );
}
