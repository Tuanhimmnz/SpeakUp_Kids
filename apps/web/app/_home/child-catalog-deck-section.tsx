'use client';

import React from 'react';
import type { ExerciseSnapshot } from '@speakup/contracts';
import {
  childSafeExerciseLabel,
  cleanChildDisplayTitle,
} from '../_ui/child-practice-view';
import { PopIcon } from '../_ui/icons';
import { resolveMediaHref } from '../_ui/media-url';
import {
  type AdventureIslandId,
  formatSyllableConsistentUnitLabel,
  getExerciseTopicMeta,
} from '../_ui/vietnamese-voice-catalog';
import { CHILD_CATALOG_WORLDS } from './home-types';

const CATALOG_PER_PAGE = 8;

export function ChildCatalogDeckSection({
  apiUrl,
  exercises,
  exerciseId,
  catalogWorldFilter,
  catalogPageIdx,
  playingPreviewId,
  playingModelAudio,
  onChangeWorldFilter,
  onChangePageIdx,
  onSelectExerciseForPage,
  onPracticeExercise,
  onPlayPreview,
  onOpenAdultLibrary,
}: {
  readonly apiUrl: string;
  readonly exercises: ExerciseSnapshot[];
  readonly exerciseId: string;
  readonly catalogWorldFilter: 'all' | AdventureIslandId;
  readonly catalogPageIdx: number;
  readonly playingPreviewId: string | null;
  readonly playingModelAudio: boolean;
  readonly onChangeWorldFilter: (world: 'all' | AdventureIslandId) => void;
  readonly onChangePageIdx: (nextIdx: number) => void;
  readonly onSelectExerciseForPage: (nextExId: string) => void;
  readonly onPracticeExercise: (nextExId: string) => void;
  readonly onPlayPreview: (item: ExerciseSnapshot) => void;
  readonly onOpenAdultLibrary: () => void;
}) {
  const filteredCatalogItems =
    catalogWorldFilter === 'all'
      ? exercises
      : exercises.filter(item => getExerciseTopicMeta(item).islandId === catalogWorldFilter);
  const totalCatalogPages = Math.max(1, Math.ceil(filteredCatalogItems.length / CATALOG_PER_PAGE));
  const catalogPage = Math.min(catalogPageIdx, totalCatalogPages - 1);
  const pageStart = catalogPage * CATALOG_PER_PAGE;
  const pageItems = filteredCatalogItems.slice(pageStart, pageStart + CATALOG_PER_PAGE);

  return (
    <section
      className="panel child-catalog-deck-panel"
      aria-label="Kho giọng mẫu chọn nhanh"
      data-testid="child.catalog.view"
    >
      <div className="guest-catalog-header child-catalog-toolbar-head">
        <div>
          <p className="eyebrow">NGHE MẪU &amp; CHỌN BÀI THEO SỞ THÍCH</p>
          <h2>Kho bài nói theo thế giới ({filteredCatalogItems.length} bài)</h2>
        </div>

        <div
          className="child-catalog-world-pills"
          role="group"
          aria-label="Lọc bài theo 5 thế giới chủ đề"
        >
          {CHILD_CATALOG_WORLDS.map(world => {
            const isActive = catalogWorldFilter === world.id;
            return (
              <button
                key={world.id}
                type="button"
                className={`chip-btn child-world-pill ${world.toneClass}${isActive ? ' active' : ''}`}
                aria-pressed={isActive}
                onClick={() => onChangeWorldFilter(world.id)}
                data-testid={`child.catalog.world-${world.id}`}
              >
                <PopIcon name={world.icon} size={15} />
                <span>{world.label}</span>
              </button>
            );
          })}
        </div>

        <div className="child-catalog-pagination">
          {totalCatalogPages > 1 && (
            <>
              <button
                type="button"
                className="secondary btn-sm"
                disabled={catalogPage === 0}
                onClick={() => {
                  const nextPage = Math.max(0, catalogPage - 1);
                  onChangePageIdx(nextPage);
                  const prevFirst = filteredCatalogItems[nextPage * CATALOG_PER_PAGE];
                  if (prevFirst) onSelectExerciseForPage(prevFirst.id);
                }}
              >
                Trang trước
              </button>
              <span className="muted">
                Trang {catalogPage + 1}/{totalCatalogPages}
              </span>
              <button
                type="button"
                className="secondary btn-sm"
                disabled={catalogPage >= totalCatalogPages - 1}
                onClick={() => {
                  const nextPage = Math.min(totalCatalogPages - 1, catalogPage + 1);
                  onChangePageIdx(nextPage);
                  const nextFirst = filteredCatalogItems[nextPage * CATALOG_PER_PAGE];
                  if (nextFirst) onSelectExerciseForPage(nextFirst.id);
                }}
              >
                Trang tiếp
              </button>
            </>
          )}
          <button
            type="button"
            className="secondary model-audio-btn"
            onClick={onOpenAdultLibrary}
          >
            <PopIcon name="book" size={18} />
            <span>Thư viện người lớn</span>
          </button>
        </div>
      </div>

      {pageItems.length > 0 ? (
        <div
          className="library-card-grid mt-14"
          role="list"
          aria-label="Danh sách bài luyện nói theo thế giới"
        >
          {pageItems.map((item, localIdx) => {
            const idx = pageStart + localIdx;
            const selected = item.id === exerciseId;
            const hideAnswer = item.interactionMode === 'PICTURE_NAMING';
            const topicMeta = getExerciseTopicMeta(item);
            const unitLabel = formatSyllableConsistentUnitLabel(item.targetText, item.contentUnit);
            const isPlayingThis = playingPreviewId === item.id && playingModelAudio;
            const resolvedCatalogImg = resolveMediaHref(apiUrl, item.promptImage);
            const displayTitle = hideAnswer
              ? childSafeExerciseLabel(item, idx)
              : cleanChildDisplayTitle(item.title);
            return (
              <article
                key={item.id}
                role="listitem"
                className={
                  selected
                    ? 'library-voice-card lesson-picture-card selected'
                    : 'library-voice-card lesson-picture-card'
                }
              >
                <div className="library-card-top guest-card-meta-row">
                  <span className={`topic-chip-mini ${topicMeta.toneClass}`}>{topicMeta.label}</span>
                  <span className="library-unit-pill">{unitLabel}</span>
                </div>
                <div className="library-card-body">
                  <div className="library-card-thumb">
                    {resolvedCatalogImg ? (
                      <img src={resolvedCatalogImg} alt="" aria-hidden="true" width={64} height={64} />
                    ) : (
                      <span className="lesson-card-icon" aria-hidden="true">
                        <PopIcon name="sparkles" size={22} />
                      </span>
                    )}
                  </div>
                  <div className="library-card-copy">
                    <strong className="library-card-target">{displayTitle}</strong>
                    <small className="muted">
                      {hideAnswer
                        ? 'Đố tranh vui'
                        : item.interactionMode === 'CHOICE_SPEAK'
                          ? 'Chọn từ gợi ý'
                          : item.southernModelAudio
                            ? 'Song giọng Bắc–Nam'
                            : 'Nghe mẫu · Nói cùng mình'}
                    </small>
                  </div>
                </div>
                <div className="library-card-actions">
                  {item.modelAudio && !hideAnswer && (
                    <button
                      type="button"
                      className="secondary library-play-btn guest-card-play-btn"
                      onClick={() => onPlayPreview(item)}
                    >
                      <PopIcon name={isPlayingThis ? 'stop' : 'volume'} size={15} />
                      <span>{isPlayingThis ? 'Dừng' : 'Nghe'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="adventure-go-btn"
                    aria-pressed={selected}
                    onClick={() => onPracticeExercise(item.id)}
                  >
                    <PopIcon name="mic" size={15} />
                    <span>Tập bài này</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="empty-state-box mt-14" data-testid="child.catalog.empty">
          <strong>Chưa có bài luyện trong thế giới đang chọn</strong>
          <p className="muted">Mình cùng mở tất cả thế giới để chọn bài nói tiếp theo nhé.</p>
          {catalogWorldFilter !== 'all' && (
            <button
              type="button"
              className="secondary"
              onClick={() => onChangeWorldFilter('all')}
            >
              Xem tất cả thế giới
            </button>
          )}
        </div>
      )}
    </section>
  );
}
