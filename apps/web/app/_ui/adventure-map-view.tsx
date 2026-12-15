'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CURRICULUM_STAGES,
  CURRICULUM_STAGE_META,
  analyzeVietnameseSyllable,
  deriveCodaMinimalFoil,
  inferCurriculumStage,
  matchesPhonologicalPairGroup,
  type CurriculumStageType,
  type ExerciseSnapshot,
  type PhonologicalPairGroup,
} from '@speakup/contracts';
import { preloadAudioUrls } from './audio-preloader';
import { PopIcon, type PopIconName } from './icons';
import { MascotChichSvg } from './mascot-chich-svg';
import { resolveMediaHref } from './media-url';
import {
  ADVENTURE_ISLANDS,
  CONTENT_UNIT_SHORT_LABELS,
  getExerciseTopicMeta,
  type AdventureIslandId,
} from './vietnamese-voice-catalog';

const STAGE_COORDS: Record<CurriculumStageType, { cx: number; cy: number }> = {
  STAGE_1_ARTICULATION: { cx: 105, cy: 135 },
  STAGE_2_SYLLABLE_TONE: { cx: 285, cy: 72 },
  STAGE_3_WORD_POSITION: { cx: 460, cy: 142 },
  STAGE_4_PHRASE_CARRIER: { cx: 645, cy: 70 },
  STAGE_5_DIALOGUE_STORY: { cx: 815, cy: 132 },
};

const STAGE_POP_ICONS: Record<CurriculumStageType, PopIconName> = {
  STAGE_1_ARTICULATION: 'mic',
  STAGE_2_SYLLABLE_TONE: 'music',
  STAGE_3_WORD_POSITION: 'book',
  STAGE_4_PHRASE_CARRIER: 'chat',
  STAGE_5_DIALOGUE_STORY: 'sparkles',
};

const STAGE_ISLAND_IMAGES: Record<CurriculumStageType, string> = {
  STAGE_1_ARTICULATION: '/assets/4d/island-stage1-mouth-4d.png',
  STAGE_2_SYLLABLE_TONE: '/assets/4d/island-stage2-tones-4d.png',
  STAGE_3_WORD_POSITION: '/assets/4d/island-stage3-words-4d.png',
  STAGE_4_PHRASE_CARRIER: '/assets/4d/island-stage4-phrases-4d.png',
  STAGE_5_DIALOGUE_STORY: '/assets/4d/island-stage5-story-4d.png',
};

const STAGE_TONE_CLASS: Record<CurriculumStageType, string> = {
  STAGE_1_ARTICULATION: 'tone-mint',
  STAGE_2_SYLLABLE_TONE: 'tone-sun',
  STAGE_3_WORD_POSITION: 'tone-sky',
  STAGE_4_PHRASE_CARRIER: 'tone-coral',
  STAGE_5_DIALOGUE_STORY: 'tone-grape',
};

const ISLAND_POP_ICONS: Record<AdventureIslandId, PopIconName> = {
  nature: 'sun',
  animals: 'bird',
  home: 'home',
  feast: 'heart',
  social: 'users',
};

function isCurriculumStage(value: unknown): value is CurriculumStageType {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(CURRICULUM_STAGE_META, value);
}

function resolveExerciseStage(item: ExerciseSnapshot): CurriculumStageType {
  if (isCurriculumStage(item.curriculumStage)) {
    return item.curriculumStage;
  }
  return inferCurriculumStage({
    targetText: item.targetText,
    contentUnit: item.contentUnit,
    minimalPairText: item.minimalPairText,
    dialoguePrompt: item.dialoguePrompt,
    curriculumStage: item.curriculumStage,
  });
}

function safeStationTitle(item: ExerciseSnapshot, _index: number): string {
  if (item.interactionMode === 'PICTURE_NAMING') {
    return 'Đố tranh vui';
  }
  if (item.interactionMode === 'CHOICE_SPEAK') {
    return 'Chọn từ nói to';
  }
  return item.targetText || item.title;
}

const BESPOKE_ADVENTURE_IMAGE_PREFIXES = [
  '/illustrations/ln-v1/',
  '/illustrations/v37-diverse/',
  '/illustrations/v39-expanded/',
  '/illustrations/v40-mega/',
] as const;

export function hasAdventureBespokeIllustration(promptImage?: string | null): boolean {
  if (!promptImage) return false;
  return BESPOKE_ADVENTURE_IMAGE_PREFIXES.some(prefix => promptImage.startsWith(prefix));
}

function hasSyllableWithCodaGroup(
  rawText: string | null | undefined,
  codaGroup: 'n/ng' | 't/c' | 'm/p',
): boolean {
  if (!rawText) return false;
  const tokens = rawText
    .normalize('NFC')
    .toLocaleLowerCase('vi-VN')
    .replace(/[^\p{L}\p{M}\s]+/gu, ' ')
    .split(/\s+/u)
    .filter(Boolean);
  for (const tok of tokens) {
    const syl = analyzeVietnameseSyllable(tok);
    const rhyme = syl.rhyme || tok;
    const coda = /(ch|ng|nh|c|m|n|p|t)$/u.exec(rhyme)?.[1] ?? '';
    if (codaGroup === 'n/ng' && (coda === 'n' || coda === 'ng')) return true;
    if (codaGroup === 't/c' && (coda === 't' || coda === 'c')) return true;
    if (codaGroup === 'm/p' && (coda === 'm' || coda === 'p')) return true;
  }
  return false;
}

export function matchesAdventureFocusPair(
  item: Pick<ExerciseSnapshot, 'targetText' | 'minimalPairText' | 'phonologicalPair'>,
  rawPair: string,
): boolean {
  const pair = rawPair.trim().toLocaleLowerCase('vi-VN').replace(/^-/, '').replace(/\/-/g, '/');
  if (!pair) return false;
  const itemPair = (item.phonologicalPair ?? '')
    .trim()
    .toLocaleLowerCase('vi-VN')
    .replace(/^-/, '')
    .replace(/\/-/g, '/');
  if (itemPair && itemPair === pair) return true;

  if (pair === 'n/ng' || pair === 't/c' || pair === 'm/p') {
    if (deriveCodaMinimalFoil(item.targetText)?.codaPair === pair) return true;
    return (
      hasSyllableWithCodaGroup(item.targetText, pair) ||
      hasSyllableWithCodaGroup(item.minimalPairText, pair)
    );
  }
  return matchesPhonologicalPairGroup(item.targetText, pair as PhonologicalPairGroup);
}

export function scoreAdventureStationItem(
  ex: ExerciseSnapshot,
  focusList: readonly string[],
): number {
  let score = 0;
  for (const pair of focusList) {
    if (matchesAdventureFocusPair(ex, pair)) {
      score += 10;
      break;
    }
  }
  if (ex.minimalPairText) score += 5;
  if (hasAdventureBespokeIllustration(ex.promptImage)) score += 4;
  return score;
}

export function collectAdventureVisibleStationAudioUrls(
  apiUrl: string,
  visibleStations: readonly Pick<ExerciseSnapshot, 'modelAudio'>[],
): string[] {
  const seen = new Set<string>();
  for (const station of visibleStations.slice(0, 4)) {
    const resolved = resolveMediaHref(apiUrl, station.modelAudio);
    if (resolved) seen.add(resolved);
  }
  return Array.from(seen);
}

import { resolveApiBaseUrl } from './api-url';

export function AdventureMapView({
  exercises,
  selectedExerciseId,
  childCurrentStage,
  focusPhonemePairs,
  apiUrl = resolveApiBaseUrl(process.env.NEXT_PUBLIC_API_URL),
  playingSampleId,
  guardianUnlocked = false,
  onPreviewSample,
  onStartStation,
  onLaunchStageGame,
}: {
  exercises: ExerciseSnapshot[];
  selectedExerciseId: string;
  childCurrentStage?: CurriculumStageType | null;
  focusPhonemePairs?: readonly string[];
  apiUrl?: string;
  playingSampleId?: string | null;
  guardianUnlocked?: boolean;
  onPreviewSample?: (item: ExerciseSnapshot) => void;
  onStartStation: (exerciseId: string) => void;
  onLaunchStageGame?: (stage: CurriculumStageType) => void;
}) {
  void guardianUnlocked;
  const globalIndexById = useMemo(() => {
    const map = new Map<string, number>();
    exercises.forEach((item, index) => {
      map.set(item.id, index);
    });
    return map;
  }, [exercises]);

  const initialStage = useMemo<CurriculumStageType>(() => {
    if (childCurrentStage && isCurriculumStage(childCurrentStage)) return childCurrentStage;
    const active = exercises.find(item => item.id === selectedExerciseId);
    if (active) return resolveExerciseStage(active);
    return 'STAGE_1_ARTICULATION';
  }, [childCurrentStage, exercises, selectedExerciseId]);

  const [selectedStage, setSelectedStage] = useState<CurriculumStageType>(initialStage);
  const [topicIslandFilter, setTopicIslandFilter] = useState<'ALL' | AdventureIslandId>('ALL');
  const [stationPage, setStationPage] = useState(0);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (childCurrentStage && isCurriculumStage(childCurrentStage)) {
      setSelectedStage(childCurrentStage);
      setStationPage(0);
    }
  }, [childCurrentStage]);

  const selectStage = (nextStage: CurriculumStageType) => {
    setSelectedStage(nextStage);
    setStationPage(0);
  };

  const handleTabKeyDown = (idx: number, event: React.KeyboardEvent<HTMLButtonElement>) => {
    const total: number = CURRICULUM_STAGES.length;
    if (total === 0) return;
    let nextIdx: number | null = null;
    if (event.key === 'ArrowRight') {
      nextIdx = (idx + 1) % total;
    } else if (event.key === 'ArrowLeft') {
      nextIdx = (idx - 1 + total) % total;
    } else if (event.key === 'Home') {
      nextIdx = 0;
    } else if (event.key === 'End') {
      nextIdx = total - 1;
    }
    if (nextIdx !== null) {
      event.preventDefault();
      const nextStage = CURRICULUM_STAGES[nextIdx];
      if (nextStage) {
        selectStage(nextStage);
        tabRefs.current[nextIdx]?.focus();
      }
    }
  };

  const groupedByStage = useMemo(() => {
    const buckets: Record<CurriculumStageType, ExerciseSnapshot[]> = {
      STAGE_1_ARTICULATION: [],
      STAGE_2_SYLLABLE_TONE: [],
      STAGE_3_WORD_POSITION: [],
      STAGE_4_PHRASE_CARRIER: [],
      STAGE_5_DIALOGUE_STORY: [],
    };
    for (const item of exercises) {
      if (topicIslandFilter !== 'ALL') {
        const meta = getExerciseTopicMeta(item);
        if (meta.islandId !== topicIslandFilter) continue;
      }
      buckets[resolveExerciseStage(item)].push(item);
    }
    const focusList = (focusPhonemePairs ?? []).filter(Boolean);
    if (focusList.length > 0) {
      for (const stageKey of CURRICULUM_STAGES) {
        buckets[stageKey].sort(
          (a, b) => scoreAdventureStationItem(b, focusList) - scoreAdventureStationItem(a, focusList),
        );
      }
    }
    return buckets;
  }, [exercises, focusPhonemePairs, topicIslandFilter]);

  const activeStageMeta = CURRICULUM_STAGE_META[selectedStage];
  const activeStations = groupedByStage[selectedStage] ?? [];
  const STATIONS_PER_PAGE = 4;
  const totalStationPages = Math.max(1, Math.ceil(activeStations.length / STATIONS_PER_PAGE));
  const safeStationPage = Math.min(stationPage, totalStationPages - 1);
  const stationPageStart = safeStationPage * STATIONS_PER_PAGE;
  const visibleStations = useMemo(
    () => activeStations.slice(stationPageStart, stationPageStart + STATIONS_PER_PAGE),
    [activeStations, stationPageStart],
  );

  useEffect(() => {
    const urls = collectAdventureVisibleStationAudioUrls(apiUrl, visibleStations);
    if (urls.length > 0) {
      preloadAudioUrls(urls);
    }
  }, [apiUrl, visibleStations]);

  const currentStationVisible = visibleStations.some(item => item.id === selectedExerciseId);
  const activeCoord = STAGE_COORDS[selectedStage];
  const activeX = activeCoord.cx;
  const activeY = activeCoord.cy - 40;

  return (
    <section
      className="panel adventure-map-panel"
      aria-label="Bản đồ quần đảo lộ trình 5 chặng từ âm đơn đến kể chuyện"
      data-testid="child.adventure.map"
    >
      <div className="adventure-map-header">
        <div className="adventure-map-title-group">
          <MascotChichSvg state="hello" size={48} />
          <div>
            <p className="eyebrow">BẢN ĐỒ PHIÊU LƯU</p>
            <h2>Cùng Chim Chích khám phá 5 hòn đảo</h2>
            <p className="muted">Chọn một đảo rồi bấm Chơi ngay nhé!</p>
          </div>
        </div>
        {childCurrentStage && CURRICULUM_STAGE_META[childCurrentStage] && (
          <span className="badge badge-done">
            {`Đang mở · Bậc ${CURRICULUM_STAGE_META[childCurrentStage].levelNumber}`}
          </span>
        )}
      </div>

      <div className="adventure-trail-stage">
        <svg
          className="adventure-trail-svg"
          viewBox="0 0 920 200"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <path
            d="M105 135 C 185 135, 210 72, 285 72 C 365 72, 385 142, 460 142 C 540 142, 565 70, 645 70 C 725 70, 745 132, 815 132"
            stroke="hsl(196 65% 68%)"
            strokeWidth="6"
            strokeDasharray="12 12"
            strokeLinecap="round"
          />
          {CURRICULUM_STAGES.map(stageKey => {
            const coord = STAGE_COORDS[stageKey];
            const isSelected = stageKey === selectedStage;
            return (
              <g
                key={stageKey}
                className="adventure-svg-island-node"
                onClick={() => selectStage(stageKey)}
              >
                {isSelected && (
                  <circle
                    cx={coord.cx}
                    cy={coord.cy}
                    r="44"
                    className="adventure-beacon-ring"
                    fill="hsl(43 96% 62% / 0.28)"
                    stroke="hsl(43 92% 48%)"
                    strokeWidth="3"
                  />
                )}
                <ellipse
                  cx={coord.cx}
                  cy={coord.cy + 14}
                  rx="38"
                  ry="14"
                  fill="hsl(162 48% 76%)"
                />
                <circle
                  cx={coord.cx}
                  cy={coord.cy}
                  r={isSelected ? 28 : 22}
                  fill={isSelected ? 'hsl(178 68% 30%)' : 'hsl(196 76% 48%)'}
                  stroke="#ffffff"
                  strokeWidth="4"
                />
              </g>
            );
          })}
          <g
            className="adventure-chich-glider"
            style={{ transform: `translate(${activeX}px, ${activeY}px)` }}
          >
            <ellipse cx="0" cy="15" rx="12" ry="4" fill="hsl(196 50% 40% / 0.22)" />
            <path d="M-16 0 C-22 -6, -20 6, -12 7 Z" fill="hsl(178 68% 32%)" />
            <path d="M16 0 C22 -6, 20 6, 12 7 Z" fill="hsl(178 68% 32%)" />
            <circle cx="0" cy="0" r="13" fill="hsl(196 82% 46%)" stroke="#ffffff" strokeWidth="2.5" />
            <circle cx="0" cy="3" r="8" fill="hsl(43 96% 68%)" />
            <circle cx="-4" cy="-3" r="2" fill="hsl(222 36% 16%)" />
            <circle cx="4" cy="-3" r="2" fill="hsl(222 36% 16%)" />
            <path d="M-2.5 0 L2.5 0 L0 4 Z" fill="hsl(16 90% 56%)" />
            <circle cx="0" cy="-14" r="3" fill="hsl(43 96% 58%)" />
          </g>
        </svg>

        <div
          className="adventure-island-tabs adventure-islands-row"
          role="tablist"
          aria-label="Chọn chặng trên bản đồ 5 hòn đảo"
        >
          {CURRICULUM_STAGES.map((stageKey, idx) => {
            const stageMeta = CURRICULUM_STAGE_META[stageKey];
            const count = groupedByStage[stageKey]?.length ?? 0;
            const isSelected = stageKey === selectedStage;
            const currentStageIdx = childCurrentStage
              ? CURRICULUM_STAGES.indexOf(childCurrentStage)
              : 0;
            const isEarlierStage = currentStageIdx > idx;
            return (
              <button
                key={stageKey}
                ref={el => {
                  tabRefs.current[idx] = el;
                }}
                id={`adventure-tab-${stageKey}`}
                type="button"
                role="tab"
                aria-selected={isSelected}
                aria-controls={`adventure-tabpanel-${stageKey}`}
                tabIndex={isSelected ? 0 : -1}
                className={[
                  'adventure-island-btn',
                  isSelected ? 'active' : '',
                  isEarlierStage ? 'adventure-island-done' : '',
                  STAGE_TONE_CLASS[stageKey],
                ]
                  .filter(Boolean)
                  .join(' ')}
                onClick={() => selectStage(stageKey)}
                onKeyDown={event => handleTabKeyDown(idx, event)}
                data-testid={`child.adventure.stage.${idx + 1}`}
              >
                <div className="adventure-island-4d-row">
                  <img
                    src={STAGE_ISLAND_IMAGES[stageKey]}
                    alt=""
                    aria-hidden="true"
                    width={48}
                    height={48}
                    className="adventure-island-4d-img"
                  />
                  <span className="adventure-island-step">
                    {isEarlierStage ? `Đảo ${stageMeta.levelNumber} · Đã mở` : `Đảo ${stageMeta.levelNumber}`}
                  </span>
                  <span className="adventure-island-icon" aria-hidden="true">
                    <PopIcon name={isEarlierStage ? 'check' : STAGE_POP_ICONS[stageKey]} size={18} />
                  </span>
                </div>
                <strong className="adventure-island-name">{stageMeta.shortLabel}</strong>
                <small className="adventure-island-count">{count} chặng</small>
              </button>
            );
          })}
        </div>
      </div>

      <div
        className="adventure-topic-filter-bar"
        role="group"
        aria-label="Lọc thêm theo nhóm chủ đề quen thuộc"
      >
        <button
          type="button"
          className={
            topicIslandFilter === 'ALL'
              ? 'chip-btn child-world-pill tone-neutral active'
              : 'chip-btn child-world-pill tone-neutral'
          }
          aria-pressed={topicIslandFilter === 'ALL'}
          onClick={() => {
            setTopicIslandFilter('ALL');
            setStationPage(0);
          }}
          data-testid="child.adventure.island.all"
        >
          <PopIcon name="compass" size={14} />
          <span>Mọi chủ đề</span>
        </button>
        {ADVENTURE_ISLANDS.map(island => (
          <button
            key={island.id}
            type="button"
            className={`chip-btn child-world-pill ${island.toneClass}${
              topicIslandFilter === island.id ? ' active' : ''
            }`}
            aria-pressed={topicIslandFilter === island.id}
            onClick={() => {
              setTopicIslandFilter(island.id);
              setStationPage(0);
            }}
            data-testid={`child.adventure.island.${island.id}`}
          >
            <PopIcon name={ISLAND_POP_ICONS[island.id]} size={14} />
            <span>{island.title}</span>
          </button>
        ))}
      </div>

      <div
        id={`adventure-tabpanel-${selectedStage}`}
        role="tabpanel"
        aria-labelledby={`adventure-tab-${selectedStage}`}
        tabIndex={0}
        className="adventure-station-box"
      >
        <div className="adventure-station-head">
          <div>
            <h3>
              <PopIcon name={STAGE_POP_ICONS[selectedStage]} size={20} />{' '}
              <span>{activeStageMeta.title}</span>
            </h3>
            <p className="muted no-margin">
              Chọn một chặng bên dưới để cất lời cùng Chim Chích
            </p>
          </div>
          <div className="adventure-station-pagination">
            {onLaunchStageGame && (
              <button
                type="button"
                className="secondary btn-sm"
                onClick={() => onLaunchStageGame(selectedStage)}
                data-testid="child.adventure.launch-game"
              >
                <PopIcon name="gamepad" size={16} />
                <span>Trò chơi của đảo</span>
              </button>
            )}
            {totalStationPages > 1 && (
              <>
                <button
                  type="button"
                  className="secondary btn-sm"
                  disabled={safeStationPage === 0}
                  onClick={() => setStationPage(p => Math.max(0, p - 1))}
                  aria-label="Xem các chặng trước"
                >
                  <PopIcon name="arrow-left" size={16} />
                  <span>Trước</span>
                </button>
                <span className="muted">
                  {safeStationPage + 1}/{totalStationPages}
                </span>
                <button
                  type="button"
                  className="secondary btn-sm"
                  disabled={safeStationPage >= totalStationPages - 1}
                  onClick={() => setStationPage(p => Math.min(totalStationPages - 1, p + 1))}
                  aria-label="Xem các chặng tiếp theo"
                >
                  <span>Tiếp</span>
                  <PopIcon name="arrow-right" size={16} />
                </button>
              </>
            )}
          </div>
        </div>

        {activeStations.length === 0 ? (
          <p className="muted">
            Đảo này chưa có bài. Bé chọn đảo khác hoặc Mọi chủ đề nhé!
          </p>
        ) : (
          <div className="adventure-station-grid adventure-path-track" role="list">
            {visibleStations.map((item, localIdx) => {
              const idx = stationPageStart + localIdx;
              const isCurrent = item.id === selectedExerciseId;
              // Exactly one dominant CTA per page: the current lesson, or the first visible one.
              const isPrimary = isCurrent || (!currentStationVisible && localIdx === 0);
              const hideAnswer = item.interactionMode === 'PICTURE_NAMING';
              const topicMeta = getExerciseTopicMeta(item);
              const isPlaying = playingSampleId === item.id;
              const resolvedPromptImg = resolveMediaHref(apiUrl, item.promptImage);
              const globalIndex = globalIndexById.get(item.id) ?? idx;
              return (
                <div
                  key={item.id}
                  role="listitem"
                  className={
                    localIdx % 4 === 1
                      ? 'adventure-map-listitem path-pos-right'
                      : localIdx % 4 === 3
                        ? 'adventure-map-listitem path-pos-left'
                        : 'adventure-map-listitem path-pos-center'
                  }
                >
                  <article
                    className={
                      isPrimary ? 'adventure-station-card current' : 'adventure-station-card'
                    }
                    data-testid={`child.adventure.station.${item.id}`}
                  >
                    <div className="adventure-station-top">
                      <span className="adventure-station-num">
                        {isPrimary ? `Chặng ${idx + 1} · Đang chờ bé` : `Chặng ${idx + 1}`}
                      </span>
                    </div>

                    <div className="adventure-station-visual">
                      <div className="adventure-station-medallion">
                        {resolvedPromptImg ? (
                          <img
                            src={resolvedPromptImg}
                            alt=""
                            aria-hidden="true"
                            width={68}
                            height={68}
                          />
                        ) : (
                          <span className="adventure-station-emoji" aria-hidden="true">
                            <PopIcon name={ISLAND_POP_ICONS[topicMeta.islandId]} size={24} />
                          </span>
                        )}
                      </div>
                      <div className="adventure-station-copy">
                        <strong>{safeStationTitle(item, globalIndex)}</strong>
                        <small className="muted">
                          {`${topicMeta.label} · ${CONTENT_UNIT_SHORT_LABELS[item.contentUnit]}`}
                        </small>
                      </div>
                      {isPrimary && (
                        <span className="adventure-node-mascot" aria-hidden="true">
                          <MascotChichSvg state="happy" size={46} />
                        </span>
                      )}
                    </div>

                    <div className="adventure-station-actions">
                      {item.modelAudio && !hideAnswer && onPreviewSample && (
                        <button
                          type="button"
                          className="secondary adventure-sample-btn"
                          onClick={() => onPreviewSample(item)}
                          aria-label={isPlaying ? 'Đang phát mẫu' : `Nghe mẫu chặng ${idx + 1}`}
                          data-testid={`child.adventure.play.${item.id}`}
                        >
                          <PopIcon name={isPlaying ? 'stop' : 'volume'} size={18} />
                          <span>{isPlaying ? 'Đang phát…' : 'Nghe'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className={
                          isPrimary
                            ? 'pop-btn pop-btn-primary adventure-go-btn'
                            : 'secondary adventure-go-btn'
                        }
                        aria-current={isCurrent ? 'step' : undefined}
                        aria-label={isPrimary ? `Chơi ngay chặng ${idx + 1}` : `Chơi chặng ${idx + 1}`}
                        onClick={() => onStartStation(item.id)}
                        data-testid={`child.adventure.start.${item.id}`}
                      >
                        <PopIcon name={isPrimary ? 'rocket' : 'play'} size={isPrimary ? 20 : 16} />
                        <span>{isPrimary ? 'Chơi ngay' : 'Chơi'}</span>
                      </button>
                    </div>
                  </article>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
