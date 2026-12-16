'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { preloadAudioUrls } from '../../_ui/audio-preloader';
import { ensureChild7To8Assent } from '../../_ui/ios-safe-audio';
import { configureCrossOriginSampleAudio } from '../../_ui/kinetic-primitives';
import { resolveMediaHref } from '../../_ui/media-url';
import {
  getWordRainMuted,
  setWordRainMuted,
  subscribeMemorySession,
} from '../../_ui/session-store';
import { resumeSharedMediaAudioContext } from '../../_ui/voice-visualizer';
import {
  WORD_RAIN_DEFAULT_ROUND_MS,
  WORD_RAIN_DIFFICULTY_SPECS,
  WORD_RAIN_PHONEME_GROUPS,
  WORD_RAIN_STAGE_HEIGHT,
  WORD_RAIN_STAGE_WIDTH,
  applyWordRainPronunciationResult,
  beginWordRainListening,
  beginWordRainScoring,
  cancelWordRainListening,
  computeWordRainStarsEarned,
  createInitialWordRainState,
  drainPendingWordRainDailyTurns,
  evaluateSpokenTranscriptAgainstCards,
  inferPhonemeGroupFromProfile,
  resumeWordRainRound,
  setWordRainConfiguration,
  setWordRainPriorityEntries,
  setWordRainReducedMotion,
  setWordRainSlowMode,
  startWordRainBasketReviewRound,
  startWordRainRound,
  stepWordRainEngine,
  toggleWordRainPause,
  type WordRainAgeBand,
  type WordRainDifficultyLevel,
  type WordRainEngineEvent,
  type WordRainEngineState,
  type WordRainFallingCard,
  type WordRainHintBanner,
  type WordRainIllustrationKind,
  type WordRainLexiconEntry,
  type WordRainPhase,
  type WordRainPhonemeGroup,
  type WordRainReviewItem,
} from './word-rain-engine';
import {
  WORD_RAIN_WAVEFORM_BARS,
  WordRainVadStreamer,
  createSyntheticMono16kWavBlob,
  playWordRainHarmonicChime,
  playWordRainModelAudio,
  scoreWordRainUtteranceWav,
  stopActiveWordRainModelAudio,
  submitWordRainDailyTurn,
  type WordRainAudioLevelSnapshot,
} from './word-rain-audio';
import { WORD_RAIN_LEXICON } from './word-rain-words';

export interface WordRainWarmupPreview {
  readonly word: string;
  readonly modelAudioUrl: string;
  readonly preloadUrls: readonly string[];
}

export function resolveWordRainWarmupPreview(params: {
  readonly apiUrl: string;
  readonly phonemeGroup: WordRainPhonemeGroup;
  readonly dueReviewEntries?: readonly WordRainLexiconEntry[];
}): WordRainWarmupPreview {
  const dueHits = (params.dueReviewEntries ?? []).filter(
    entry => entry.phonemeGroup === params.phonemeGroup && Boolean(entry.modelAudioUrl),
  );
  const groupTier1 = WORD_RAIN_LEXICON.filter(
    entry =>
      entry.phonemeGroup === params.phonemeGroup &&
      entry.tier1Eligible &&
      Boolean(entry.modelAudioUrl),
  );
  const groupAll = WORD_RAIN_LEXICON.filter(
    entry => entry.phonemeGroup === params.phonemeGroup && Boolean(entry.modelAudioUrl),
  );
  const ordered = [...dueHits, ...groupTier1, ...groupAll];
  const primary = ordered[0] ?? WORD_RAIN_LEXICON[0]!;

  const seen = new Set<string>();
  const preloadUrls: string[] = [];
  for (const item of ordered) {
    const resolved = resolveMediaHref(params.apiUrl, item.modelAudioUrl);
    if (resolved && !seen.has(resolved)) {
      seen.add(resolved);
      preloadUrls.push(resolved);
      if (preloadUrls.length >= 6) break;
    }
  }
  const primaryHref = resolveMediaHref(params.apiUrl, primary.modelAudioUrl);
  if (primaryHref && !seen.has(primaryHref)) {
    preloadUrls.unshift(primaryHref);
  }

  return {
    word: primary.word,
    modelAudioUrl: primaryHref,
    preloadUrls,
  };
}

export interface WarmupPreviewAudioLike {
  src: string;
  playbackRate: number;
  defaultPlaybackRate: number;
  onended: ((this: GlobalEventHandlers, ev: Event) => unknown) | (() => void) | null;
  onerror: ((this: GlobalEventHandlers, ev: Event | string) => unknown) | (() => void) | null;
  play: () => Promise<void>;
  pause: () => void;
}

export interface WarmupPreviewHandle {
  stop: () => void;
}

export function launchWarmupSlowAudioPreview(params: {
  readonly audioHref: string;
  readonly createAudio?: () => WarmupPreviewAudioLike;
  readonly onStateChange?: (playing: boolean) => void;
}): WarmupPreviewHandle {
  let stopped = false;
  let activeEl: WarmupPreviewAudioLike | null = null;

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (activeEl) {
      activeEl.onended = null;
      activeEl.onerror = null;
      try {
        activeEl.pause();
      } catch {
        // Ignore teardown race on unsupported media runtimes
      }
      activeEl = null;
    }
    params.onStateChange?.(false);
  };

  if (!params.audioHref) {
    params.onStateChange?.(false);
    return { stop };
  }

  const el = params.createAudio
    ? params.createAudio()
    : typeof Audio !== 'undefined'
      ? new Audio()
      : null;
  if (!el) {
    params.onStateChange?.(false);
    return { stop };
  }

  configureCrossOriginSampleAudio(el, params.audioHref);
  el.src = params.audioHref;
  el.defaultPlaybackRate = 0.8;
  el.playbackRate = 0.8;
  activeEl = el;
  params.onStateChange?.(true);

  const finish = () => {
    if (stopped) return;
    stopped = true;
    el.onended = null;
    el.onerror = null;
    activeEl = null;
    params.onStateChange?.(false);
  };
  el.onended = finish;
  el.onerror = finish;
  void el.play().catch(finish);

  return { stop };
}

export interface WordRainCanvasProps {
  readonly apiUrl?: string;
  readonly authToken?: string;
  readonly childId?: string;
  readonly childNickname?: string;
  readonly ageBand?: WordRainAgeBand;
  readonly learnerProfile?: 'NORTH_STANDARD' | 'ETHNIC_MINORITY';
  readonly consentActive?: boolean;
  readonly assentGrantedAt?: string | null;
  readonly onEnsureChildAssent?: () => Promise<string | null> | void;
  readonly focusPhonemeGroups?: readonly string[] | null;
  readonly dueReviewEntries?: readonly WordRainLexiconEntry[];
  readonly initialMissedForReview?: readonly WordRainReviewItem[];
  readonly initialPhase?: 'Ready' | 'Summary';
  readonly allowAgeBandSwitch?: boolean;
  readonly showTopBackLinks?: boolean;
}

interface WordRainTappedPracticeCard {
  readonly instanceId: string;
  readonly word: string;
  readonly displayWord: string;
}

interface WordRainUiSnapshot {
  readonly phase: WordRainPhase;
  readonly ageBand: WordRainAgeBand;
  readonly level: WordRainDifficultyLevel;
  readonly phonemeGroup: WordRainPhonemeGroup;
  readonly slowMode: boolean;
  readonly xp: number;
  readonly correctCount: number;
  readonly confusedCount: number;
  readonly bestStreak: number;
  readonly masteredWords: readonly string[];
  readonly missedForReview: readonly WordRainReviewItem[];
  readonly activeHintBanner: WordRainHintBanner | null;
  readonly remainingMs: number;
  readonly micNotice: string | null;
  readonly micUnavailable: boolean;
  readonly tappedPracticeCard: WordRainTappedPracticeCard | null;
}

export function formatWordRainCountdown(remainingMs: number): string {
  const totalSec = Math.max(0, Math.ceil(remainingMs / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec - mins * 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function toUiSnapshot(
  state: WordRainEngineState,
  micNotice: string | null,
  micUnavailable: boolean,
  tappedPracticeCard: WordRainTappedPracticeCard | null,
): WordRainUiSnapshot {
  const stillActiveCard =
    tappedPracticeCard &&
    state.activeCards.some(c => c.instanceId === tappedPracticeCard.instanceId)
      ? tappedPracticeCard
      : null;
  return {
    phase: state.phase,
    ageBand: state.ageBand,
    level: state.level,
    phonemeGroup: state.phonemeGroup,
    slowMode: state.slowMode,
    xp: state.xp,
    correctCount: state.correctCount,
    confusedCount: state.confusedCount,
    bestStreak: state.bestStreak,
    masteredWords: state.masteredWords,
    missedForReview: state.missedForReview,
    activeHintBanner: state.activeHintBanner,
    remainingMs: state.remainingMs,
    micNotice,
    micUnavailable,
    tappedPracticeCard: stillActiveCard,
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawStarPolygon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
): void {
  let rot = Math.PI * 1.5;
  const step = Math.PI / 5;
  ctx.beginPath();
  ctx.moveTo(cx, cy - outerR);
  for (let i = 0; i < 5; i += 1) {
    ctx.lineTo(cx + Math.cos(rot) * outerR, cy + Math.sin(rot) * outerR);
    rot += step;
    ctx.lineTo(cx + Math.cos(rot) * innerR, cy + Math.sin(rot) * innerR);
    rot += step;
  }
  ctx.closePath();
}

export function drawWordRainCardIllustration(
  ctx: CanvasRenderingContext2D,
  kind: WordRainIllustrationKind,
  cx: number,
  cy: number,
  radius: number,
): void {
  ctx.save();
  // Soft circular illustration medallion
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = '#f0f9ff';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#bae6fd';
  ctx.stroke();

  switch (kind) {
    case 'non_la':
    case 'cai_mu': {
      ctx.beginPath();
      ctx.moveTo(cx, cy - radius * 0.55);
      ctx.lineTo(cx - radius * 0.72, cy + radius * 0.35);
      ctx.quadraticCurveTo(cx, cy + radius * 0.52, cx + radius * 0.72, cy + radius * 0.35);
      ctx.closePath();
      ctx.fillStyle = '#fcd34d';
      ctx.fill();
      ctx.strokeStyle = '#b45309';
      ctx.lineWidth = 2;
      ctx.stroke();
      break;
    }
    case 'chiec_la':
    case 'bong_lua':
    case 'cay_tre': {
      ctx.beginPath();
      ctx.moveTo(cx - radius * 0.55, cy + radius * 0.45);
      ctx.quadraticCurveTo(cx - radius * 0.45, cy - radius * 0.55, cx + radius * 0.55, cy - radius * 0.48);
      ctx.quadraticCurveTo(cx + radius * 0.45, cy + radius * 0.45, cx - radius * 0.55, cy + radius * 0.45);
      ctx.fillStyle = kind === 'bong_lua' ? '#facc15' : '#22c55e';
      ctx.fill();
      ctx.strokeStyle = kind === 'bong_lua' ? '#a16207' : '#15803d';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      break;
    }
    case 'con_ca': {
      ctx.beginPath();
      ctx.ellipse(cx - 3, cy, radius * 0.48, radius * 0.3, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#fb923c';
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(cx + radius * 0.35, cy);
      ctx.lineTo(cx + radius * 0.68, cy - radius * 0.26);
      ctx.lineTo(cx + radius * 0.68, cy + radius * 0.26);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(cx - radius * 0.24, cy - 3, 2.4, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'ngoi_sao':
    case 'mat_troi': {
      ctx.fillStyle = '#f59e0b';
      drawStarPolygon(ctx, cx, cy, radius * 0.62, radius * 0.3);
      ctx.fill();
      break;
    }
    case 'con_meo':
    case 'con_trau':
    case 'con_chim': {
      ctx.fillStyle = kind === 'con_chim' ? '#38bdf8' : '#fbbf24';
      ctx.beginPath();
      ctx.arc(cx, cy + 2, radius * 0.46, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.fillStyle = '#0f172a';
      ctx.beginPath();
      ctx.arc(cx - 5, cy, 2.2, 0, Math.PI * 2);
      ctx.arc(cx + 5, cy, 2.2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    default: {
      // Friendly blossom / bowl / book geometric icon
      ctx.fillStyle = '#f472b6';
      for (let k = 0; k < 5; k += 1) {
        const ang = (Math.PI * 2 * k) / 5;
        ctx.beginPath();
        ctx.arc(
          cx + Math.cos(ang) * radius * 0.32,
          cy + Math.sin(ang) * radius * 0.32,
          radius * 0.24,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(cx, cy, radius * 0.2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }
  ctx.restore();
}

function drawCanvasSpeakerBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, 11, 0, Math.PI * 2);
  ctx.fillStyle = '#e0f2fe';
  ctx.fill();
  ctx.strokeStyle = '#0284c7';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  ctx.fillStyle = '#0369a1';
  ctx.beginPath();
  ctx.moveTo(x - 5, y - 2.5);
  ctx.lineTo(x - 2, y - 2.5);
  ctx.lineTo(x + 1.8, y - 5.5);
  ctx.lineTo(x + 1.8, y + 5.5);
  ctx.lineTo(x - 2, y + 2.5);
  ctx.lineTo(x - 5, y + 2.5);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = '#0369a1';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(x + 2, y, 4.2, -0.65, 0.65);
  ctx.stroke();
  ctx.restore();
}

export function drawWordRainFallingCard(
  ctx: CanvasRenderingContext2D,
  card: WordRainFallingCard,
): void {
  const topY = card.y - card.height;
  const isConfused = card.confusedGlowRemainingMs > 0;

  ctx.save();
  if (isConfused) {
    ctx.shadowColor = 'rgba(245, 158, 11, 0.45)';
    ctx.shadowBlur = 16;
  } else {
    ctx.shadowColor = 'rgba(15, 23, 42, 0.12)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 4;
  }

  drawRoundedRect(ctx, card.x, topY, card.width, card.height, 18);
  ctx.fillStyle = isConfused ? '#fffbeb' : '#ffffff';
  ctx.fill();
  ctx.lineWidth = isConfused ? 3 : 2;
  ctx.strokeStyle = isConfused
    ? '#f59e0b'
    : card.isDueReview
      ? '#0f766e'
      : card.isMinimalPairWave
        ? '#0284c7'
        : '#94a3b8';
  ctx.stroke();
  ctx.restore();

  drawCanvasSpeakerBadge(ctx, card.x + card.width - 18, topY + 18);

  if (card.renderMode === 'picture-first') {
    // 4-6 ageBand: Picture-first card (large vector illustration + speaker badge + bold short label)
    drawWordRainCardIllustration(
      ctx,
      card.illustrationKind,
      card.x + card.width * 0.5,
      topY + 46,
      30,
    );

    ctx.save();
    ctx.fillStyle = '#0f172a';
    ctx.font = '800 23px Nunito, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(card.displayWord, card.x + card.width * 0.5, topY + card.height - 22);
    ctx.restore();
  } else {
    // 7-8 ageBand: Word/phrase card with subtle initial & tone highlight pills
    ctx.save();
    ctx.fillStyle = '#0f172a';
    ctx.font = '800 24px Nunito, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(card.displayWord, card.x + card.width * 0.5, topY + 38);

    const pillY = topY + card.height - 28;
    const initBadgeText = card.codaHighlight
      ? `${card.initialHighlight} · ${card.codaHighlight}`
      : `Âm ${card.initialHighlight}`;

    drawRoundedRect(ctx, card.x + 12, pillY, 68, 22, 10);
    ctx.fillStyle = '#ccfbf1';
    ctx.fill();
    ctx.fillStyle = '#0f766e';
    ctx.font = '800 18px Nunito, sans-serif';
    ctx.fillText(initBadgeText, card.x + 46, pillY + 11.5);

    drawRoundedRect(ctx, card.x + 86, pillY, card.width - 98, 22, 10);
    ctx.fillStyle = '#fef3c7';
    ctx.fill();
    ctx.fillStyle = '#92400e';
    ctx.font = '700 18px Nunito, sans-serif';
    ctx.fillText(card.toneLabel, card.x + 86 + (card.width - 98) * 0.5, pillY + 11.5);
    ctx.restore();
  }
}

function drawWovenBambooBasket(
  ctx: CanvasRenderingContext2D,
  stageWidth: number,
  groundY: number,
  stageHeight: number,
  pulseMs: number,
  reviewCount: number,
): void {
  const basketWidth = stageWidth - 96;
  const basketX = 48;
  const basketTop = groundY + 4;
  const basketHeight = Math.max(54, stageHeight - basketTop - 16);
  const pulseLift = pulseMs > 0 ? Math.sin((pulseMs / 680) * Math.PI) * 3 : 0;

  ctx.save();
  // Soft meadow ground strip
  ctx.fillStyle = '#bbf7d0';
  ctx.fillRect(0, groundY + 24, stageWidth, stageHeight - groundY - 24);

  // Woven bamboo body
  drawRoundedRect(
    ctx,
    basketX,
    basketTop - pulseLift,
    basketWidth,
    basketHeight,
    22,
  );
  const weaveGrad = ctx.createLinearGradient(0, basketTop, 0, basketTop + basketHeight);
  weaveGrad.addColorStop(0, '#f59e0b');
  weaveGrad.addColorStop(1, '#b45309');
  ctx.fillStyle = weaveGrad;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#78350f';
  ctx.stroke();

  // Cross-hatch rattan lines
  ctx.strokeStyle = 'rgba(254, 243, 199, 0.42)';
  ctx.lineWidth = 1.6;
  for (let gx = basketX + 24; gx < basketX + basketWidth - 16; gx += 28) {
    ctx.beginPath();
    ctx.moveTo(gx, basketTop + 10 - pulseLift);
    ctx.lineTo(gx - 10, basketTop + basketHeight - 8 - pulseLift);
    ctx.stroke();
  }

  // Thick bamboo rim
  drawRoundedRect(ctx, basketX - 8, basketTop - 6 - pulseLift, basketWidth + 16, 16, 8);
  ctx.fillStyle = '#fcd34d';
  ctx.fill();
  ctx.strokeStyle = '#92400e';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Gentle Vietnamese label on basket
  ctx.fillStyle = '#fffbeb';
  ctx.font = '800 18px Nunito, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const label =
    reviewCount > 0
      ? `Giỏ mây hẹn ôn lại (${reviewCount} từ)`
      : 'Giỏ mây đón chữ hẹn ôn lại';
  ctx.fillText(label, stageWidth * 0.5, basketTop + basketHeight * 0.58 - pulseLift);
  ctx.restore();
}

export function renderWordRainCanvasFrame(
  ctx: CanvasRenderingContext2D,
  state: WordRainEngineState,
  audioLevel: WordRainAudioLevelSnapshot,
): void {
  const w = state.stageWidth;
  const h = state.stageHeight;

  // 1. Morning Vietnamese sky backdrop
  const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
  skyGrad.addColorStop(0, '#e0f2fe');
  skyGrad.addColorStop(0.65, '#f0fdf4');
  skyGrad.addColorStop(1, '#dcfce7');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, h);

  // Soft distant clouds
  ctx.save();
  ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.beginPath();
  ctx.arc(118, 66, 26, 0, Math.PI * 2);
  ctx.arc(146, 62, 32, 0, Math.PI * 2);
  ctx.arc(176, 68, 24, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.arc(540, 82, 22, 0, Math.PI * 2);
  ctx.arc(568, 76, 28, 0, Math.PI * 2);
  ctx.arc(596, 84, 20, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // 2. Woven bamboo review basket at groundY
  drawWovenBambooBasket(
    ctx,
    w,
    state.groundY,
    h,
    state.reducedMotion ? 0 : state.basketCatchPulseMs,
    state.missedForReview.length,
  );

  // 3. Falling word/picture cards
  for (const card of state.activeCards) {
    drawWordRainFallingCard(ctx, card);
  }

  // 4. Golden star burst particles (gentle stationary glow when prefers-reduced-motion: reduce)
  for (const p of state.starParticles) {
    const alpha = Math.max(0, Math.min(1, p.lifeRemainingMs / p.totalLifeMs));
    ctx.save();
    if (state.reducedMotion) {
      ctx.globalAlpha = alpha * 0.48;
      ctx.fillStyle = p.colorHex;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.colorHex;
      drawStarPolygon(ctx, p.x, p.y, p.radius, p.radius * 0.45);
      ctx.fill();
    }
    ctx.restore();
  }

  // 5. Top-right circular 90s progress ring
  const ringCx = w - 40;
  const ringCy = 38;
  const ringR = 20;
  const ratio =
    state.roundDurationMs > 0
      ? Math.max(0, Math.min(1, state.remainingMs / state.roundDurationMs))
      : 0;
  ctx.save();
  ctx.beginPath();
  ctx.arc(ringCx, ringCy, ringR, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = '#e2e8f0';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(
    ringCx,
    ringCy,
    ringR,
    -Math.PI * 0.5,
    -Math.PI * 0.5 + Math.PI * 2 * ratio,
  );
  ctx.strokeStyle = state.slowMode ? '#d97706' : '#0284c7';
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();

  // 6. Live 24-bar mic waveform pill at top-left of stage
  ctx.save();
  drawRoundedRect(ctx, 16, 14, 198, 38, 19);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle =
    state.phase === 'Listening'
      ? '#10b981'
      : state.phase === 'Scoring'
        ? '#0284c7'
        : '#cbd5e1';
  ctx.stroke();

  const barBaseX = 28;
  const barCenterY = 33;
  for (let i = 0; i < WORD_RAIN_WAVEFORM_BARS; i += 1) {
    const amp = audioLevel.bars[i] ?? 0;
    const barH = Math.max(3, Math.min(22, 3 + amp * 20));
    ctx.fillStyle =
      state.phase === 'Listening' || audioLevel.isSpeaking ? '#10b981' : '#64748b';
    ctx.fillRect(barBaseX + i * 7.2, barCenterY - barH * 0.5, 4.2, barH);
  }
  ctx.restore();
}

function StarVectorIcon({ filled }: { readonly filled: boolean }) {
  return (
    <svg
      width="32"
      height="32"
      viewBox="0 0 24 24"
      fill={filled ? '#f59e0b' : 'none'}
      stroke={filled ? '#b45309' : '#94a3b8'}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
    </svg>
  );
}

function SpeakerVectorIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
    </svg>
  );
}

function MicVectorIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="9" y="2" width="6" height="11" rx="3" />
      <path d="M5 10a7 7 0 0 0 14 0" />
      <line x1="12" y1="17" x2="12" y2="21" />
      <line x1="8" y1="21" x2="16" y2="21" />
    </svg>
  );
}

function PausePlayVectorIcon({ paused }: { readonly paused: boolean }) {
  return paused ? (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <polygon points="6 4 20 12 6 20 6 4" />
    </svg>
  ) : (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <rect x="6" y="4" width="4" height="16" rx="1" />
      <rect x="14" y="4" width="4" height="16" rx="1" />
    </svg>
  );
}

function ArrowLeftVectorIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <line x1="19" y1="12" x2="5" y2="12" />
      <polyline points="12 19 5 12 12 5" />
    </svg>
  );
}

export function WordRainCanvas({
  apiUrl = '/v1',
  authToken = '',
  childId = '',
  childNickname,
  ageBand = '4-6',
  learnerProfile = 'NORTH_STANDARD',
  consentActive = true,
  assentGrantedAt,
  onEnsureChildAssent,
  focusPhonemeGroups = null,
  dueReviewEntries = [],
  initialMissedForReview = [],
  initialPhase = 'Ready',
  allowAgeBandSwitch = true,
  showTopBackLinks = true,
}: WordRainCanvasProps) {
  const [sfxMuted, setSfxMuted] = useState<boolean>(() => getWordRainMuted());
  const [warmupPlaying, setWarmupPlaying] = useState(false);
  const [guestAdultMicConfirmed, setGuestAdultMicConfirmed] = useState(false);
  const guestAdultMicConfirmedRef = useRef(false);
  guestAdultMicConfirmedRef.current = guestAdultMicConfirmed;
  const localAssentGrantedRef = useRef<boolean>(
    ageBand !== '7-8' || assentGrantedAt === undefined || Boolean(assentGrantedAt),
  );
  useEffect(() => {
    localAssentGrantedRef.current =
      ageBand !== '7-8' || assentGrantedAt === undefined || Boolean(assentGrantedAt);
  }, [ageBand, assentGrantedAt, childId]);
  const warmupHandleRef = useRef<WarmupPreviewHandle | null>(null);
  const stopWarmupPreview = useCallback(() => {
    warmupHandleRef.current?.stop();
    warmupHandleRef.current = null;
    setWarmupPlaying(false);
  }, []);
  const effectiveFocusGroups =
    focusPhonemeGroups && focusPhonemeGroups.length > 0
      ? focusPhonemeGroups
      : learnerProfile === 'ETHNIC_MINORITY'
        ? (['tone', 'final_coda'] as const)
        : null;
  const initialPhoneme = inferPhonemeGroupFromProfile(effectiveFocusGroups);

  const engineRef = useRef<WordRainEngineState>((() => {
    const base = createInitialWordRainState({
      ageBand,
      level: 1,
      phonemeGroup: initialPhoneme,
      priorityEntries: dueReviewEntries,
      roundDurationMs: WORD_RAIN_DEFAULT_ROUND_MS,
    });
    return initialPhase === 'Summary'
      ? {
          ...base,
          phase: 'Summary',
          remainingMs: 0,
          missedForReview: initialMissedForReview,
        }
      : base;
  })());

  const audioLevelRef = useRef<WordRainAudioLevelSnapshot>({
    rms: 0,
    normalizedEnergy: 0,
    isSpeaking: false,
    micReady: false,
    bars: new Float32Array(WORD_RAIN_WAVEFORM_BARS),
  });

  const micNoticeRef = useRef<string | null>(
    !authToken
      ? 'Chế độ khách xem thử: Vui lòng đăng nhập để chấm giọng trực tiếp qua micro, hoặc chạm thẻ nghe mẫu rồi bấm Bé đã đọc theo mẫu'
      : null,
  );
  const micUnavailableRef = useRef<boolean>(!authToken);
  const tappedCardRef = useRef<WordRainTappedPracticeCard | null>(null);
  const lastTurnCreditAtMsRef = useRef<number>(0);
  const dailyTurnQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const [ui, setUi] = useState<WordRainUiSnapshot>(() =>
    toUiSnapshot(engineRef.current, micNoticeRef.current, micUnavailableRef.current, null),
  );

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const timerTextRef = useRef<HTMLSpanElement | null>(null);
  const xpTextRef = useRef<HTMLSpanElement | null>(null);
  const vadRef = useRef<WordRainVadStreamer | null>(null);
  const propsRef = useRef({ apiUrl, authToken, childId, ageBand, consentActive, onEnsureChildAssent });
  propsRef.current = { apiUrl, authToken, childId, ageBand, consentActive, onEnsureChildAssent };

  const syncUiFromEngine = useCallback(() => {
    setUi(
      toUiSnapshot(
        engineRef.current,
        micNoticeRef.current,
        micUnavailableRef.current,
        tappedCardRef.current,
      ),
    );
  }, []);

  const handleEngineSideEffects = useCallback(
    (events: readonly WordRainEngineEvent[]) => {
      for (const ev of events) {
        if (ev.type === 'PLAY_CHIME') {
          playWordRainHarmonicChime();
        } else if (ev.type === 'REPLAY_MODEL_AUDIO') {
          void playWordRainModelAudio({
            apiUrl: propsRef.current.apiUrl,
            modelAudioUrl: ev.modelAudioUrl,
            slowMode: engineRef.current.slowMode,
            onMuteVadMs: ms => vadRef.current?.muteForMs(ms),
          });
        }
      }

      const drained = drainPendingWordRainDailyTurns(engineRef.current);
      if (drained.turns.length > 0) {
        engineRef.current = drained.nextState;
        if (!propsRef.current.consentActive || !propsRef.current.childId) {
          return;
        }
        const nowMs = Date.now();
        const elapsedSec =
          lastTurnCreditAtMsRef.current > 0
            ? Math.round((nowMs - lastTurnCreditAtMsRef.current) / 1000)
            : 12;
        lastTurnCreditAtMsRef.current = nowMs;
        const perTurnSec = Math.max(
          1,
          Math.min(120, Math.max(8, Math.round(elapsedSec / drained.turns.length))),
        );
        for (const turn of drained.turns) {
          const snap = propsRef.current;
          dailyTurnQueueRef.current = dailyTurnQueueRef.current
            .catch(() => undefined)
            .then(() =>
              submitWordRainDailyTurn({
                apiUrl: snap.apiUrl,
                token: snap.authToken,
                childId: snap.childId,
                durationSeconds: perTurnSec,
                turn,
              }),
            );
        }
      }
    },
    [],
  );

  const processCapturedWav = useCallback(
    async (wavBlob: Blob) => {
      stopWarmupPreview();
      if (propsRef.current.authToken && Boolean(propsRef.current.childId) && !propsRef.current.consentActive) {
        vadRef.current?.setScoringInFlight(false);
        vadRef.current?.setListeningEnabled(false);
        return;
      }
      if (
        propsRef.current.authToken &&
        propsRef.current.childId &&
        propsRef.current.consentActive &&
        propsRef.current.ageBand === '7-8' &&
        !localAssentGrantedRef.current
      ) {
        const synced = await ensureChild7To8Assent({
          apiUrl: propsRef.current.apiUrl,
          authToken: propsRef.current.authToken,
          childId: propsRef.current.childId,
          ageBand: '7-8',
          consentActive: true,
        });
        if (synced) {
          localAssentGrantedRef.current = true;
          void propsRef.current.onEnsureChildAssent?.();
        }
      }
      const preState = engineRef.current;
      if (
        preState.phase === 'Paused' ||
        preState.phase === 'Ready' ||
        preState.phase === 'Summary'
      ) {
        vadRef.current?.setScoringInFlight(false);
        return;
      }

      engineRef.current = beginWordRainScoring(preState);
      syncUiFromEngine();

      const cardsSnapshot = engineRef.current.activeCards;
      const verdictInput = await scoreWordRainUtteranceWav({
        apiUrl: propsRef.current.apiUrl,
        token: propsRef.current.authToken,
        childId: propsRef.current.childId,
        wavBlob,
        activeCards: cardsSnapshot,
      });

      vadRef.current?.setScoringInFlight(false);

      if (verdictInput.authRequired) {
        micUnavailableRef.current = true;
        micNoticeRef.current =
          'Vui lòng đăng nhập để chấm giọng trực tiếp qua micro — bé vẫn có thể chạm thẻ nghe mẫu và bấm Bé đã đọc theo mẫu';
        vadRef.current?.setListeningEnabled(false);
      }

      if (
        engineRef.current.phase === 'Paused' ||
        engineRef.current.phase === 'Ready' ||
        engineRef.current.phase === 'Summary'
      ) {
        syncUiFromEngine();
        return;
      }

      const nextState = applyWordRainPronunciationResult(
        engineRef.current,
        verdictInput,
      );
      const emitted = nextState.recentEvents;
      engineRef.current = nextState;
      handleEngineSideEffects(emitted);
      syncUiFromEngine();
    },
    [handleEngineSideEffects, syncUiFromEngine],
  );

  // Sync in-memory SFX mute preference & prefers-reduced-motion media query
  useEffect(() => {
    const unsub = subscribeMemorySession(() => {
      setSfxMuted(getWordRainMuted());
    });
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return unsub;
    }
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    engineRef.current = setWordRainReducedMotion(engineRef.current, Boolean(mql.matches));
    const onMotionChange = (ev: MediaQueryListEvent) => {
      engineRef.current = setWordRainReducedMotion(engineRef.current, Boolean(ev.matches));
    };
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', onMotionChange);
      return () => {
        unsub();
        mql.removeEventListener('change', onMotionChange);
      };
    }
    return unsub;
  }, []);

  useEffect(() => {
    engineRef.current = setWordRainPriorityEntries(engineRef.current, dueReviewEntries);
  }, [dueReviewEntries]);

  useEffect(() => {
    if (!authToken) {
      if (guestAdultMicConfirmed) {
        micUnavailableRef.current = false;
        micNoticeRef.current = null;
      } else {
        micUnavailableRef.current = true;
        micNoticeRef.current =
          'Chế độ khách xem thử: Người lớn có thể bấm đồng ý dùng micro thử nhanh phía trên, hoặc chạm thẻ nghe mẫu rồi bấm Bé đã đọc theo mẫu';
        vadRef.current?.setListeningEnabled(false);
      }
    } else if (Boolean(childId) && !consentActive) {
      micUnavailableRef.current = true;
      micNoticeRef.current =
        'Chưa bật đồng thuận thu âm — bé vẫn có thể chạm thẻ để nghe mẫu và đọc theo tại nhà';
      vadRef.current?.setListeningEnabled(false);
    } else {
      micUnavailableRef.current = false;
      micNoticeRef.current = null;
    }
    syncUiFromEngine();
  }, [authToken, childId, consentActive, guestAdultMicConfirmed, syncUiFromEngine]);

  // Sync external child profile changes (ageBand / focusPhonemeGroups / learnerProfile) cleanly
  useEffect(() => {
    const resolvedGroups =
      focusPhonemeGroups && focusPhonemeGroups.length > 0
        ? focusPhonemeGroups
        : learnerProfile === 'ETHNIC_MINORITY'
          ? (['tone', 'final_coda'] as const)
          : null;
    const inferred = inferPhonemeGroupFromProfile(resolvedGroups);
    engineRef.current = setWordRainConfiguration(engineRef.current, {
      ageBand,
      ...(resolvedGroups && resolvedGroups.length > 0
        ? { phonemeGroup: inferred }
        : {}),
    });
    syncUiFromEngine();
  }, [ageBand, focusPhonemeGroups, learnerProfile, syncUiFromEngine]);

  // Initialize VAD streamer and test / accessibility hook
  useEffect(() => {
    const streamer = new WordRainVadStreamer({
      onAudioLevel: snapshot => {
        audioLevelRef.current = snapshot;
      },
      onSpeechOnset: () => {
        stopWarmupPreview();
        if (engineRef.current.phase === 'Falling') {
          engineRef.current = beginWordRainListening(engineRef.current);
          syncUiFromEngine();
        }
      },
      onSpeechCancelled: () => {
        if (engineRef.current.phase === 'Listening') {
          engineRef.current = cancelWordRainListening(engineRef.current);
          syncUiFromEngine();
        }
      },
      onUtteranceWavReady: wavBlob => {
        void processCapturedWav(wavBlob);
      },
      onMicUnavailable: () => {
        micUnavailableRef.current = true;
        micNoticeRef.current =
          'Micro đang tạm nghỉ — bé hãy chạm thẻ để nghe mẫu rồi bấm Bé đã đọc theo mẫu nhé';
        syncUiFromEngine();
      },
    });
    vadRef.current = streamer;

    if (typeof window !== 'undefined') {
      const existing = window.__SPEAKUP_TEST_WORD_RAIN__ ?? {};
      window.__SPEAKUP_TEST_WORD_RAIN__ = {
        ...existing,
        getState: () => ({
          phase: engineRef.current.phase,
          remainingMs: engineRef.current.remainingMs,
          xp: engineRef.current.xp,
          cards: engineRef.current.activeCards.map(c => ({
            instanceId: c.instanceId,
            word: c.word,
            x: c.x,
            y: c.y,
          })),
        }),
        injectTranscript: (transcript: string) => {
          const listening = beginWordRainListening(engineRef.current);
          const scoring = beginWordRainScoring(listening);
          const evaluated = evaluateSpokenTranscriptAgainstCards(
            transcript,
            scoring.activeCards,
          );
          const applied = applyWordRainPronunciationResult(scoring, evaluated);
          const emitted = applied.recentEvents;
          engineRef.current = applied;
          handleEngineSideEffects(emitted);
          syncUiFromEngine();
        },
        injectWavBlob: async (wavBlob: Blob) => {
          engineRef.current = beginWordRainListening(engineRef.current);
          await processCapturedWav(wavBlob);
        },
      };
    }

    return () => {
      stopWarmupPreview();
      stopActiveWordRainModelAudio();
      streamer.dispose();
      vadRef.current = null;
    };
  }, [handleEngineSideEffects, processCapturedWav, stopWarmupPreview, syncUiFromEngine]);

  // 60fps requestAnimationFrame Canvas loop (0 Hz idle React state churn!)
  useEffect(() => {
    let rafId = 0;
    let lastNow = performance.now();
    let lastPaintedStateRef: WordRainEngineState | null = null;

    const paintCanvas = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr =
        typeof window !== 'undefined' && Number.isFinite(window.devicePixelRatio)
          ? Math.max(1, Math.min(2, window.devicePixelRatio))
          : 1;
      const targetW = Math.round(WORD_RAIN_STAGE_WIDTH * dpr);
      const targetH = Math.round(WORD_RAIN_STAGE_HEIGHT * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderWordRainCanvasFrame(ctx, engineRef.current, audioLevelRef.current);
      ctx.restore();
      lastPaintedStateRef = engineRef.current;
    };

    const frame = (now: number) => {
      const dtMs = Math.max(0, Math.min(120, now - lastNow));
      lastNow = now;

      const prev = engineRef.current;
      if (
        prev.phase === 'Falling' ||
        prev.phase === 'Listening' ||
        prev.phase === 'Scoring'
      ) {
        const next = stepWordRainEngine(prev, dtMs);
        const emitted = next.recentEvents;
        engineRef.current = next;

        if (timerTextRef.current) {
          timerTextRef.current.textContent = formatWordRainCountdown(next.remainingMs);
        }
        if (xpTextRef.current) {
          xpTextRef.current.textContent = `+${next.xp} sao`;
        }

        if (emitted.length > 0) {
          handleEngineSideEffects(emitted);
        }

        const discreteUiChanged =
          next.phase !== prev.phase ||
          next.xp !== prev.xp ||
          next.missedForReview.length !== prev.missedForReview.length ||
          Boolean(next.activeHintBanner) !== Boolean(prev.activeHintBanner);

        if (discreteUiChanged) {
          if (next.phase === 'Summary') {
            vadRef.current?.setListeningEnabled(false);
          }
          syncUiFromEngine();
        }
        paintCanvas();
      } else if (lastPaintedStateRef !== engineRef.current) {
        paintCanvas();
      }

      rafId = requestAnimationFrame(frame);
    };

    paintCanvas();
    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [handleEngineSideEffects, syncUiFromEngine]);

  const activateRoundStreaming = useCallback(() => {
    if (timerTextRef.current) {
      timerTextRef.current.textContent = formatWordRainCountdown(
        engineRef.current.remainingMs,
      );
    }
    if (xpTextRef.current) {
      xpTextRef.current.textContent = `+${engineRef.current.xp} sao`;
    }
    const hasTestMock =
      typeof window !== 'undefined' &&
      Boolean(window.__SPEAKUP_TEST_WORD_RAIN__?.mockPronunciationResult);
    if (!propsRef.current.authToken) {
      if (guestAdultMicConfirmedRef.current || hasTestMock) {
        micUnavailableRef.current = false;
        micNoticeRef.current = null;
        vadRef.current?.setListeningEnabled(true);
        void vadRef.current?.ensureOpen();
      } else {
        micUnavailableRef.current = true;
        micNoticeRef.current =
          'Chế độ khách xem thử: Người lớn có thể bấm đồng ý dùng micro thử nhanh phía trên, hoặc chạm thẻ nghe mẫu rồi bấm Bé đã đọc theo mẫu';
        vadRef.current?.setListeningEnabled(false);
      }
    } else if (Boolean(propsRef.current.childId) && !propsRef.current.consentActive) {
      micUnavailableRef.current = true;
      micNoticeRef.current =
        'Chưa bật đồng thuận thu âm — bé vẫn có thể chạm thẻ để nghe mẫu và đọc theo tại nhà';
      if (hasTestMock) {
        vadRef.current?.setListeningEnabled(true);
        void vadRef.current?.ensureOpen();
      } else {
        vadRef.current?.setListeningEnabled(false);
      }
    } else {
      if (propsRef.current.childId && propsRef.current.ageBand === '7-8' && !localAssentGrantedRef.current) {
        const snap = propsRef.current;
        setTimeout(() => {
          void ensureChild7To8Assent({
            apiUrl: snap.apiUrl,
            authToken: snap.authToken,
            childId: snap.childId,
            ageBand: '7-8',
            consentActive: true,
          }).then(granted => {
            if (granted) {
              localAssentGrantedRef.current = true;
              void snap.onEnsureChildAssent?.();
            }
          });
        }, 0);
      }
      vadRef.current?.setListeningEnabled(true);
      void vadRef.current?.ensureOpen();
    }
    syncUiFromEngine();
  }, [syncUiFromEngine]);

  const handleToggleGuestAdultMicConsent = useCallback(() => {
    const next = !guestAdultMicConfirmedRef.current;
    guestAdultMicConfirmedRef.current = next;
    if (next) {
      vadRef.current?.setListeningEnabled(true);
      void vadRef.current?.ensureOpen();
      vadRef.current?.unlockInUserGesture();
      micUnavailableRef.current = false;
      micNoticeRef.current = null;
    } else {
      micUnavailableRef.current = true;
      vadRef.current?.setListeningEnabled(false);
    }
    resumeSharedMediaAudioContext();
    setGuestAdultMicConfirmed(next);
    syncUiFromEngine();
  }, [syncUiFromEngine]);

  const handleStartOrRestart = useCallback(() => {
    const canOpenMic =
      !propsRef.current.authToken ||
      !propsRef.current.childId ||
      Boolean(propsRef.current.consentActive);
    if (!propsRef.current.authToken && !guestAdultMicConfirmedRef.current) {
      guestAdultMicConfirmedRef.current = true;
      setGuestAdultMicConfirmed(true);
    }
    if (canOpenMic) {
      vadRef.current?.setListeningEnabled(true);
      void vadRef.current?.ensureOpen();
      vadRef.current?.unlockInUserGesture();
    }
    resumeSharedMediaAudioContext();
    stopWarmupPreview();
    stopActiveWordRainModelAudio();
    micNoticeRef.current = null;
    micUnavailableRef.current = false;
    tappedCardRef.current = null;
    lastTurnCreditAtMsRef.current = Date.now();
    engineRef.current = startWordRainRound(engineRef.current);
    activateRoundStreaming();
  }, [activateRoundStreaming, stopWarmupPreview]);

  const handleReplayBasketOnly = useCallback(() => {
    const canOpenMic =
      !propsRef.current.authToken ||
      !propsRef.current.childId ||
      Boolean(propsRef.current.consentActive);
    if (!propsRef.current.authToken && !guestAdultMicConfirmedRef.current) {
      guestAdultMicConfirmedRef.current = true;
      setGuestAdultMicConfirmed(true);
    }
    if (canOpenMic) {
      vadRef.current?.setListeningEnabled(true);
      void vadRef.current?.ensureOpen();
      vadRef.current?.unlockInUserGesture();
    }
    resumeSharedMediaAudioContext();
    stopWarmupPreview();
    stopActiveWordRainModelAudio();
    micNoticeRef.current = null;
    micUnavailableRef.current = false;
    tappedCardRef.current = null;
    lastTurnCreditAtMsRef.current = Date.now();
    engineRef.current = startWordRainBasketReviewRound(engineRef.current);
    activateRoundStreaming();
  }, [activateRoundStreaming, stopWarmupPreview]);

  const handleToggleSfx = useCallback(() => {
    const nextMuted = !getWordRainMuted();
    setWordRainMuted(nextMuted);
    setSfxMuted(nextMuted);
  }, []);

  const handleTogglePause = useCallback(() => {
    const toggled = toggleWordRainPause(engineRef.current);
    engineRef.current = toggled;
    vadRef.current?.setListeningEnabled(toggled.phase === 'Falling');
    if (toggled.phase === 'Paused') {
      stopActiveWordRainModelAudio();
    }
    syncUiFromEngine();
  }, [syncUiFromEngine]);

  const handleResume = useCallback(() => {
    engineRef.current = resumeWordRainRound(engineRef.current);
    if (!micUnavailableRef.current) {
      vadRef.current?.setListeningEnabled(true);
    }
    syncUiFromEngine();
  }, [syncUiFromEngine]);

  const handleToggleSlowMode = useCallback(() => {
    const nextSlow = !engineRef.current.slowMode;
    engineRef.current = setWordRainSlowMode(engineRef.current, nextSlow);
    syncUiFromEngine();
  }, [syncUiFromEngine]);

  const handleSelectDifficulty = useCallback(
    (level: WordRainDifficultyLevel) => {
      engineRef.current = setWordRainConfiguration(engineRef.current, { level });
      syncUiFromEngine();
    },
    [syncUiFromEngine],
  );

  const handleSelectPhonemeGroup = useCallback(
    (phonemeGroup: WordRainPhonemeGroup) => {
      stopWarmupPreview();
      engineRef.current = setWordRainConfiguration(engineRef.current, {
        phonemeGroup,
      });
      syncUiFromEngine();
    },
    [stopWarmupPreview, syncUiFromEngine],
  );

  const handleSelectAgeBand = useCallback(
    (nextBand: WordRainAgeBand) => {
      engineRef.current = setWordRainConfiguration(engineRef.current, {
        ageBand: nextBand,
      });
      syncUiFromEngine();
    },
    [syncUiFromEngine],
  );

  const handlePlaySampleForActiveCard = useCallback(() => {
    const cards = [...engineRef.current.activeCards].sort((a, b) => b.y - a.y);
    const frontCard = cards[0];
    if (frontCard) {
      void playWordRainModelAudio({
        apiUrl: propsRef.current.apiUrl,
        modelAudioUrl: frontCard.modelAudioUrl,
        slowMode: engineRef.current.slowMode,
        onMuteVadMs: ms => vadRef.current?.muteForMs(ms),
      });
      if (micUnavailableRef.current) {
        tappedCardRef.current = {
          instanceId: frontCard.instanceId,
          word: frontCard.word,
          displayWord: frontCard.displayWord,
        };
        syncUiFromEngine();
      }
    }

    // If deterministic test mock is attached on window, also exercise round via injected 16kHz WAV
    if (
      typeof window !== 'undefined' &&
      window.__SPEAKUP_TEST_WORD_RAIN__?.mockPronunciationResult &&
      (engineRef.current.phase === 'Falling' ||
        engineRef.current.phase === 'Listening')
    ) {
      const syntheticWav = createSyntheticMono16kWavBlob(340, 220);
      void processCapturedWav(syntheticWav);
    }
  }, [processCapturedWav, syncUiFromEngine]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.ctrlKey || ev.altKey || ev.metaKey || ev.defaultPrevented) return;
      const target = (ev.target as HTMLElement | null) ?? (document.activeElement as HTMLElement | null);
      if (target) {
        const tag = target.tagName?.toUpperCase() ?? '';
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        if (
          target.isContentEditable ||
          target.getAttribute?.('contenteditable') === 'true' ||
          target.closest?.('[contenteditable="true"], [contenteditable=""]')
        ) {
          return;
        }
      }
      const curPhase = engineRef.current.phase;
      if (ev.code === 'KeyP') {
        if (curPhase !== 'Ready' && curPhase !== 'Summary') {
          ev.preventDefault();
          handleTogglePause();
        }
      } else if (ev.code === 'Escape') {
        if (curPhase === 'Falling' || curPhase === 'Listening' || curPhase === 'Scoring') {
          ev.preventDefault();
          handleTogglePause();
        }
      } else if (ev.code === 'KeyM') {
        ev.preventDefault();
        handlePlaySampleForActiveCard();
      } else if (ev.code === 'KeyS') {
        ev.preventDefault();
        handleToggleSlowMode();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handlePlaySampleForActiveCard, handleTogglePause, handleToggleSlowMode]);

  const handleConfirmSpokenWithoutMic = useCallback(() => {
    const active = engineRef.current.activeCards;
    const candidate =
      (tappedCardRef.current &&
        active.find(c => c.instanceId === tappedCardRef.current?.instanceId)) ??
      [...active].sort((a, b) => b.y - a.y)[0];
    if (!candidate) return;

    const listening = beginWordRainListening(engineRef.current);
    const scoring = beginWordRainScoring(listening);
    const nextState = applyWordRainPronunciationResult(scoring, {
      verdict: 'CORRECT',
      matchedWord: candidate.word,
      targetCardInstanceId: candidate.instanceId,
    });
    tappedCardRef.current = null;
    const emitted = nextState.recentEvents;
    engineRef.current = nextState;
    handleEngineSideEffects(emitted);
    syncUiFromEngine();
  }, [handleEngineSideEffects, syncUiFromEngine]);

  const handleCanvasClick = useCallback(
    (event: React.MouseEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const scaleX = WORD_RAIN_STAGE_WIDTH / rect.width;
      const scaleY = WORD_RAIN_STAGE_HEIGHT / rect.height;
      const clickX = (event.clientX - rect.left) * scaleX;
      const clickY = (event.clientY - rect.top) * scaleY;

      const hit = engineRef.current.activeCards.find(
        card =>
          clickX >= card.x &&
          clickX <= card.x + card.width &&
          clickY >= card.y - card.height &&
          clickY <= card.y,
      );
      if (hit) {
        void playWordRainModelAudio({
          apiUrl: propsRef.current.apiUrl,
          modelAudioUrl: hit.modelAudioUrl,
          slowMode: engineRef.current.slowMode,
          onMuteVadMs: ms => vadRef.current?.muteForMs(ms),
        });
        if (micUnavailableRef.current) {
          tappedCardRef.current = {
            instanceId: hit.instanceId,
            word: hit.word,
            displayWord: hit.displayWord,
          };
          syncUiFromEngine();
        }
      }
    },
    [syncUiFromEngine],
  );

  const orderedPhonemeGroups =
    learnerProfile === 'ETHNIC_MINORITY'
      ? [
          ...WORD_RAIN_PHONEME_GROUPS.filter(
            g => g.id === 'TONE' || g.id === 'FINAL_CONSONANT',
          ),
          ...WORD_RAIN_PHONEME_GROUPS.filter(
            g => g.id !== 'TONE' && g.id !== 'FINAL_CONSONANT',
          ),
        ]
      : WORD_RAIN_PHONEME_GROUPS;

  const starsEarned = computeWordRainStarsEarned(ui.correctCount, ui.xp);
  const isRoundActive =
    ui.phase === 'Falling' || ui.phase === 'Listening' || ui.phase === 'Scoring';

  const warmupPreview = useMemo(
    () =>
      resolveWordRainWarmupPreview({
        apiUrl,
        phonemeGroup: ui.phonemeGroup,
        dueReviewEntries,
      }),
    [apiUrl, dueReviewEntries, ui.phonemeGroup],
  );

  useEffect(() => {
    if (ui.phase === 'Listening' || ui.phase === 'Scoring') return;
    preloadAudioUrls(warmupPreview.preloadUrls);
  }, [ui.phase, warmupPreview.preloadUrls]);

  useEffect(() => {
    if (ui.phase !== 'Ready') {
      stopWarmupPreview();
    }
  }, [stopWarmupPreview, ui.phase]);

  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const onHide = () => {
      if (document.hidden) stopWarmupPreview();
    };
    const onPageHide = () => stopWarmupPreview();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [stopWarmupPreview]);

  const handleToggleWarmupPreview = useCallback(() => {
    if (warmupPlaying) {
      stopWarmupPreview();
      return;
    }
    if (engineRef.current.phase !== 'Ready' || !warmupPreview.modelAudioUrl) return;
    stopActiveWordRainModelAudio();
    stopWarmupPreview();
    if (typeof window !== 'undefined' && window.__SPEAKUP_TEST_WORD_RAIN__) {
      window.__SPEAKUP_TEST_WORD_RAIN__.lastPlayedAudioRate = 0.8;
      window.__SPEAKUP_TEST_WORD_RAIN__.lastPlayedAudioUrl = warmupPreview.modelAudioUrl;
    }
    warmupHandleRef.current = launchWarmupSlowAudioPreview({
      audioHref: warmupPreview.modelAudioUrl,
      onStateChange: setWarmupPlaying,
    });
  }, [stopWarmupPreview, warmupPlaying, warmupPreview.modelAudioUrl]);

  return (
    <section
      className="wr-root-card"
      aria-label="Trò chơi giọng nói Mưa chữ"
      data-testid="word-rain.root"
    >
      {showTopBackLinks && (
        <div className="wr-nav-row">
          <div className="wr-nav-links">
            <Link
              href="/hoc"
              className="wr-btn"
              data-testid="word-rain.back-hoc"
            >
              <ArrowLeftVectorIcon />
              <span>Về góc bé học</span>
            </Link>
            <Link
              href="/"
              className="wr-btn"
              data-testid="word-rain.back-home"
            >
              <span>Trang chủ</span>
            </Link>
          </div>
          {childNickname && (
            <div className="wr-child-pill" data-testid="word-rain.active-child">
              <span>
                {/^\s*bé(?:\s|$)/iu.test(childNickname)
                  ? childNickname.trim()
                  : `Bé ${childNickname.trim()}`}
              </span>
              <span>·</span>
              <span>Nhóm {ui.ageBand} tuổi</span>
            </div>
          )}
        </div>
      )}

      <header className="wr-hud-top">
        <div className="wr-title-block">
          <h1 className="wr-title-heading">Mưa chữ tiếng Việt</h1>
          <p className="wr-title-sub">
            Đọc to và rõ từ đang rơi để hóa thành sao vàng lấp lánh
          </p>
        </div>

        <div className="wr-status-cluster">
          <div
            className="wr-stat-pill wr-stat-pill-timer"
            aria-label="Thời gian còn lại"
            data-testid="word-rain.timer"
          >
            <span ref={timerTextRef}>{formatWordRainCountdown(ui.remainingMs)}</span>
          </div>

          <div
            className="wr-stat-pill wr-stat-pill-xp"
            aria-label="Sao thưởng tích lũy"
            data-testid="word-rain.xp"
          >
            <span ref={xpTextRef}>+{ui.xp} sao</span>
          </div>

          <button
            type="button"
            className={`wr-btn ${!sfxMuted ? 'wr-btn-active' : ''}`}
            aria-pressed={!sfxMuted}
            onClick={handleToggleSfx}
            data-testid="word-rain.sfx-toggle"
          >
            <SpeakerVectorIcon />
            <span>{sfxMuted ? 'Âm chuông: Tắt' : 'Âm chuông: Bật'}</span>
          </button>

          <button
            type="button"
            className={`wr-btn ${ui.slowMode ? 'wr-btn-amber-active' : 'wr-btn-amber'}`}
            aria-pressed={ui.slowMode}
            onClick={handleToggleSlowMode}
            data-testid="word-rain.slow-toggle"
          >
            <span>Chậm 0,8×</span>
          </button>

          <button
            type="button"
            className={`wr-btn ${ui.phase === 'Paused' ? 'wr-btn-active' : ''}`}
            aria-pressed={ui.phase === 'Paused'}
            disabled={ui.phase === 'Ready' || ui.phase === 'Summary'}
            onClick={handleTogglePause}
            data-testid="word-rain.pause-toggle"
          >
            <PausePlayVectorIcon paused={ui.phase === 'Paused'} />
            <span>{ui.phase === 'Paused' ? 'Tiếp tục' : 'Tạm dừng'}</span>
          </button>
        </div>
      </header>

      {!authToken && (
        <div
          className="wr-consent-banner"
          role="status"
          data-testid="word-rain.guest-login-banner"
        >
          <span>
            {guestAdultMicConfirmed
              ? 'Người lớn đã bật micro chơi thử Mưa chữ — bấm Bắt đầu để cất tiếng hoặc đăng nhập lưu tiến độ.'
              : 'Chế độ xem thử: Chạm thẻ để nghe mẫu Bắc Bộ hoặc đăng nhập để chấm giọng qua micro.'}
          </span>
          <button
            type="button"
            className={guestAdultMicConfirmed ? 'wr-btn wr-btn-active' : 'wr-btn'}
            aria-pressed={guestAdultMicConfirmed}
            onClick={handleToggleGuestAdultMicConsent}
            data-testid="word-rain.guest-mic-consent-btn"
          >
            <MicVectorIcon />
            <span>
              {guestAdultMicConfirmed
                ? 'Micro thử nhanh: Đang bật'
                : 'Người lớn đồng ý bật micro thử nhanh'}
            </span>
          </button>
          <Link
            href="/phu-huynh"
            className="wr-btn"
            data-testid="word-rain.guest-login-link"
          >
            <span>Đăng nhập chấm giọng trực tiếp</span>
          </Link>
        </div>
      )}

      <div className="wr-controls-grid" aria-label="Tùy chọn mức độ và nhóm âm">
        <div className="wr-control-row">
          <div className="wr-chip-group" role="group" aria-label="Chọn bậc tốc độ">
            <span className="wr-group-label">Mức độ:</span>
            {([1, 2, 3] as const).map(lvl => {
              const spec = WORD_RAIN_DIFFICULTY_SPECS[lvl];
              const active = ui.level === lvl;
              return (
                <button
                  key={lvl}
                  type="button"
                  className={`wr-btn ${active ? 'wr-btn-active' : ''}`}
                  aria-pressed={active}
                  onClick={() => handleSelectDifficulty(lvl)}
                  data-testid={`word-rain.level.${lvl}`}
                >
                  <span>
                    Bậc {lvl} · {spec.label}
                  </span>
                </button>
              );
            })}
          </div>

          {allowAgeBandSwitch && (
            <div className="wr-chip-group" role="group" aria-label="Chế độ hiển thị thẻ">
              <span className="wr-group-label">Thẻ:</span>
              <button
                type="button"
                className={`wr-btn ${ui.ageBand === '4-6' ? 'wr-btn-active' : ''}`}
                aria-pressed={ui.ageBand === '4-6'}
                onClick={() => handleSelectAgeBand('4-6')}
                data-testid="word-rain.age.4-6"
              >
                <span>4–6 tuổi · Tranh trước</span>
              </button>
              <button
                type="button"
                className={`wr-btn ${ui.ageBand === '7-8' ? 'wr-btn-active' : ''}`}
                aria-pressed={ui.ageBand === '7-8'}
                onClick={() => handleSelectAgeBand('7-8')}
                data-testid="word-rain.age.7-8"
              >
                <span>7–8 tuổi · Chữ và dấu</span>
              </button>
            </div>
          )}
        </div>

        <div className="wr-control-row">
          <div className="wr-chip-group" role="group" aria-label="Chọn nhóm âm trọng tâm">
            <span className="wr-group-label">Nhóm âm:</span>
            {orderedPhonemeGroups.map(group => {
              const active = ui.phonemeGroup === group.id;
              return (
                <button
                  key={group.id}
                  type="button"
                  className={`wr-btn ${active ? 'wr-btn-active' : ''}`}
                  aria-pressed={active}
                  onClick={() => handleSelectPhonemeGroup(group.id)}
                  data-testid={`word-rain.group.${group.id}`}
                >
                  <span>{group.label}</span>
                </button>
              );
            })}
          </div>
          <button
            type="button"
            className={`wr-btn ${warmupPlaying ? 'wr-btn-amber-active' : 'wr-btn-amber'}`}
            aria-pressed={warmupPlaying}
            disabled={isRoundActive}
            onClick={handleToggleWarmupPreview}
            data-testid="word-rain.warmup-preview-btn"
          >
            <SpeakerVectorIcon />
            <span>
              {warmupPlaying
                ? `Đang nghe mẫu 0,8×: ${warmupPreview.word}`
                : `Nghe khởi động 0,8×: ${warmupPreview.word}`}
            </span>
          </button>
        </div>
      </div>

      {ui.activeHintBanner && (
        <div
          className="wr-hint-banner"
          role="status"
          aria-live="polite"
          data-testid="word-rain.hint-banner"
        >
          <div className="wr-hint-text">
            <SpeakerVectorIcon />
            <span>{ui.activeHintBanner.hint}</span>
          </div>
          <button
            type="button"
            className="wr-btn wr-btn-amber"
            onClick={handlePlaySampleForActiveCard}
            data-testid="word-rain.hint-replay"
          >
            <SpeakerVectorIcon />
            <span>Nghe lại mẫu</span>
          </button>
        </div>
      )}

      {ui.phase !== 'Summary' ? (
        <div className="wr-stage-frame">
          <canvas
            ref={canvasRef}
            width={WORD_RAIN_STAGE_WIDTH}
            height={WORD_RAIN_STAGE_HEIGHT}
            className="wr-canvas"
            onClick={handleCanvasClick}
            aria-label="Khung bầu trời Mưa chữ — chạm vào thẻ để nghe giọng đọc mẫu miền Bắc"
            data-testid="word-rain.canvas"
          />

          {ui.phase === 'Ready' && (
            <div className="wr-overlay-card" data-testid="word-rain.ready-overlay">
              <h2 className="wr-overlay-title">Sẵn sàng đón cơn mưa chữ</h2>
              <p className="wr-overlay-body">
                Mỗi hiệp kéo dài 90 giây. Bé chỉ cần đọc to từ trên thẻ đang rơi,
                micro luôn lắng nghe tự động và giỏ mây bên dưới sẽ giữ lại những từ
                cần hẹn ôn tập.
              </p>
              <div className="wr-overlay-actions">
                <button
                  type="button"
                  className="wr-btn wr-btn-primary"
                  onClick={handleStartOrRestart}
                  data-testid="word-rain.start-btn"
                >
                  <MicVectorIcon />
                  <span>Bắt đầu hiệp 90 giây</span>
                </button>
              </div>
            </div>
          )}

          {ui.phase === 'Paused' && (
            <div className="wr-overlay-card" data-testid="word-rain.paused-overlay">
              <h2 className="wr-overlay-title">Đang tạm dừng nghỉ nhịp</h2>
              <p className="wr-overlay-body">
                Các thẻ chữ đang đứng yên trên bầu trời. Khi bé uống nước hoặc nghỉ
                ngơi xong, bấm Tiếp tục để chơi tiếp nhé.
              </p>
              <div className="wr-overlay-actions">
                <button
                  type="button"
                  className="wr-btn wr-btn-primary"
                  onClick={handleResume}
                  data-testid="word-rain.resume-btn"
                >
                  <PausePlayVectorIcon paused />
                  <span>Tiếp tục đón chữ</span>
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="wr-summary-panel" data-testid="word-rain.summary">
          <div className="wr-summary-header">
            <div className="wr-stars-row" aria-label={`Đạt ${starsEarned} ngôi sao khích lệ`}>
              {[1, 2, 3].map(idx => (
                <StarVectorIcon key={idx} filled={idx <= starsEarned} />
              ))}
            </div>
            <h2 className="wr-overlay-title">Hoan hô bé đã hoàn thành hiệp Mưa chữ</h2>
            <p className="wr-overlay-body">
              Giọng đọc của bé đã gom được thật nhiều ngôi sao sáng cho mục tiêu luyện
              nói hôm nay.
            </p>
          </div>

          <div className="wr-summary-metrics">
            <div className="wr-metric-box">
              <span className="wr-metric-label">Cộng vào mục tiêu hôm nay</span>
              <span className="wr-metric-value" data-testid="word-rain.summary.xp">
                +{ui.xp} sao
              </span>
            </div>
            <div className="wr-metric-box">
              <span className="wr-metric-label">Từ đọc tròn vành</span>
              <span className="wr-metric-value" data-testid="word-rain.summary.correct">
                {ui.correctCount} từ
              </span>
            </div>
            <div className="wr-metric-box">
              <span className="wr-metric-label">Chuỗi sao dài nhất</span>
              <span className="wr-metric-value">{ui.bestStreak} lượt</span>
            </div>
          </div>

          {ui.masteredWords.length > 0 && (
            <div>
              <p className="wr-group-label">Từ bé đã hóa thành sao vàng:</p>
              <div className="wr-word-chips">
                {ui.masteredWords.map(word => (
                  <span key={word} className="wr-mastered-tag">
                    {word}
                  </span>
                ))}
              </div>
            </div>
          )}

          {ui.missedForReview.length > 0 && (
            <div>
              <p className="wr-group-label">
                Giỏ mây hẹn ôn lại — chạm 1 lần để nghe giọng mẫu miền Bắc:
              </p>
              <div className="wr-word-chips">
                {ui.missedForReview.map(item => (
                  <button
                    key={item.entryId}
                    type="button"
                    className="wr-btn wr-btn-amber"
                    onClick={() => {
                      void playWordRainModelAudio({
                        apiUrl: propsRef.current.apiUrl,
                        modelAudioUrl: item.modelAudioUrl,
                        slowMode: engineRef.current.slowMode,
                      });
                    }}
                    data-testid={`word-rain.review-replay.${item.entryId}`}
                  >
                    <SpeakerVectorIcon />
                    <span>Nghe mẫu: {item.word}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="wr-overlay-actions">
            {ui.missedForReview.length > 0 && (
              <button
                type="button"
                className="wr-btn wr-btn-amber"
                onClick={handleReplayBasketOnly}
                data-testid="word-rain.replay-basket-only"
              >
                <span>Ôn ngay từ trong Giỏ mây</span>
              </button>
            )}
            <button
              type="button"
              className="wr-btn wr-btn-primary"
              onClick={handleStartOrRestart}
              data-testid="word-rain.play-again"
            >
              <span>Chơi hiệp mới</span>
            </button>
            <Link href="/hoc" className="wr-btn">
              <ArrowLeftVectorIcon />
              <span>Về góc bé học</span>
            </Link>
          </div>
        </div>
      )}

      {ui.micUnavailable && isRoundActive && (
        <div
          className="wr-touch-fallback-bar"
          role="region"
          aria-label="Luyện đọc theo mẫu không cần micro"
          data-testid="word-rain.touch-fallback"
        >
          <span>
            {ui.tappedPracticeCard
              ? `Đã nghe mẫu “${ui.tappedPracticeCard.displayWord}” — bé hãy đọc to theo rồi bấm xác nhận nhé`
              : 'Chạm vào thẻ đang rơi để nghe giọng mẫu rồi bấm Bé đã đọc theo mẫu nhé'}
          </span>
          <button
            type="button"
            className="wr-btn wr-btn-primary"
            onClick={handleConfirmSpokenWithoutMic}
            data-testid="word-rain.touch-confirm-spoken"
          >
            <span>Bé đã đọc theo mẫu</span>
          </button>
        </div>
      )}

      <footer className="wr-footer-bar">
        <div className="wr-mic-status" role="status" aria-live="polite">
          <MicVectorIcon />
          <span>
            {ui.micNotice
              ? ui.micNotice
              : ui.phase === 'Listening'
                ? 'Đang lắng nghe giọng của bé...'
                : ui.phase === 'Scoring'
                  ? 'Đang đối chiếu phát âm...'
                  : ui.phase === 'Paused'
                    ? 'Đang tạm dừng — thẻ chữ đứng yên'
                    : isRoundActive
                      ? 'Micro tự động mở — bé hãy đọc từ trên thẻ đang rơi'
                      : 'Chạm Bắt đầu để mở micro tự động'}
          </span>
        </div>

        <button
          type="button"
          className="wr-btn"
          onClick={handlePlaySampleForActiveCard}
          data-testid="word-rain.listen-sample-btn"
        >
          <SpeakerVectorIcon />
          <span>Chạm nghe mẫu</span>
        </button>
      </footer>
    </section>
  );
}
