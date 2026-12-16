'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import type { GameContentItemType, LearnerProfileType } from '@speakup/contracts';
import {
  createGameRunNonce,
  submitGameDailyTurn,
} from '../../_ui/game-daily-turn-bridge';
import { PopIcon } from '../../_ui/icons';
import {
  acquireIosSafeMicStream,
  attachIosInterruptionAutoResume,
  createUnlockedAudioContextInGesture,
  ensureAudioContextRunning,
  ensureChild7To8Assent,
  isAudioContextPausedOrInterrupted,
  safeCloseAudioContext,
  stopMediaStreamTracks,
} from '../../_ui/ios-safe-audio';
import { resolveMediaHref } from '../../_ui/media-url';
import { usePrefersReducedMotion } from '../../_ui/use-active-child-profile';
import { resumeSharedMediaAudioContext } from '../../_ui/voice-visualizer';
import {
  computeLiveSpokenMatch,
  createZeroCloudRollingWaveQueue,
  extractViInitialToken,
  normalizeViSpeech,
  type ZeroCloudRollingWaveQueue,
} from './live-speech-matcher';
import {
  LN_RUNNER_CURATED_PHRASES,
  RUNNER_FOCUS_GROUP_OPTIONS,
  deriveRunnerMinimalFoil,
  getRunnerCuratedDeck,
  itemMatchesRunnerFocusGroup,
  resolveRunnerFocusGroup,
  resolveValidatedRunnerThumbnail,
  type LnRunnerPhraseEntry,
  type RunnerDifficultyWave,
  type RunnerFocusGroup,
} from './runner-focus-lexicon';
import { encodeFloat32ChunksToWavBlob } from './voice-turn-recorder';

export {
  LN_RUNNER_CURATED_PHRASES,
  RUNNER_FOCUS_GROUP_OPTIONS,
  deriveRunnerMinimalFoil,
  getRunnerCuratedDeck,
  resolveRunnerFocusGroup,
  resolveValidatedRunnerThumbnail,
  type LnRunnerPhraseEntry,
  type RunnerDifficultyWave,
  type RunnerFocusGroup,
};
export type RunnerObstacleKind = 'pole' | 'wire';
export type RunnerObstacleVariant = 'coc_tre' | 'day_den_long' | 'ganh_hang_rong' | 'cong_lang';
export type RunnerPlayPolicy = 'practice_bounce' | 'endless_streak';
export type RunnerArcadePace = 'warm' | 'adventure';

export const RUNNER_PACE_MULTIPLIER: Readonly<Record<RunnerArcadePace, number>> = {
  warm: 0.82,
  adventure: 1.0,
};

export function resolveRunnerSamplePlaybackRate(
  learnerProfile?: LearnerProfileType | null,
): 0.8 | 1.0 {
  return learnerProfile === 'ETHNIC_MINORITY' ? 0.8 : 1.0;
}

export function canRunnerAccessMicrophone(params: {
  readonly authToken?: string | null;
  readonly childId?: string | null;
  readonly consentActive?: boolean;
  readonly guestAdultMicConfirmed?: boolean;
  readonly allowAdultTrial?: boolean;
}): boolean {
  if (params.consentActive === false) {
    return false;
  }
  const hasAuth = Boolean(params.authToken && params.authToken.trim().length > 0);
  if (hasAuth) {
    const hasChild = Boolean(params.childId && params.childId.trim().length > 0);
    if (!hasChild && params.allowAdultTrial === true) {
      return true;
    }
    return Boolean(hasChild && params.consentActive === true);
  }
  return params.guestAdultMicConfirmed === true;
}

export async function scoreRunnerSpeechChunk(params: {
  readonly apiUrl: string;
  readonly authToken?: string | null;
  readonly childId?: string | null;
  readonly consentActive?: boolean;
  readonly guestAdultMicConfirmed?: boolean;
  readonly allowAdultTrial?: boolean;
  readonly wavBlob: Blob;
  readonly isFinal: boolean;
  readonly requiredPhrase: string;
  readonly foilPhrase: string;
  readonly fetchImpl?: typeof fetch;
}): Promise<{
  readonly blocked: boolean;
  readonly authRequired?: boolean;
  readonly networkError?: boolean;
  readonly rawTranscript: string;
  readonly focusVerdict: 'TARGET_HEARD' | 'FOIL_HEARD' | null;
  readonly prefixSpokenCount?: number;
  readonly foilPrefixSpokenCount?: number;
}> {
  const token = (params.authToken ?? '').trim();
  const childId = (params.childId ?? '').trim();
  const fetcher = params.fetchImpl ?? fetch;
  const cleanBase = (params.apiUrl || '/v1').trim().replace(/\/+$/, '') || '/v1';

  if (token.length > 0 && (childId.length > 0 || params.allowAdultTrial !== true)) {
    if (!childId || params.consentActive !== true) {
      return { blocked: true, rawTranscript: '', focusVerdict: null };
    }
    if (!params.isFinal) {
      return { blocked: false, rawTranscript: '', focusVerdict: null };
    }
    const candidatesJson = encodeURIComponent(
      JSON.stringify([params.requiredPhrase, params.foilPhrase]),
    );
    const endpoint = `${cleanBase}/children/${encodeURIComponent(childId)}/pronunciation-quick?candidates=${candidatesJson}`;
    let data: {
      verdict?: string;
      matchedWord?: string | null;
      rawTranscript?: string;
      transcript?: string;
      focusVerdict?: string | null;
      prefixSpokenCount?: number;
      foilPrefixSpokenCount?: number;
    };
    try {
      const res = await fetcher(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': params.wavBlob.type || 'audio/wav',
        },
        body: params.wavBlob,
        signal: AbortSignal.timeout(3600),
      });
      if (res.status === 401 || res.status === 403) {
        return { blocked: false, authRequired: true, rawTranscript: '', focusVerdict: null };
      }
      if (!res.ok) {
        return { blocked: false, rawTranscript: '', focusVerdict: null };
      }
      data = (await res.json()) as typeof data;
    } catch {
      return { blocked: false, networkError: true, rawTranscript: '', focusVerdict: null };
    }
    const matchedNorm = normalizeViSpeech(data.matchedWord ?? '');
    const reqNorm = normalizeViSpeech(params.requiredPhrase);
    const foilNorm = normalizeViSpeech(params.foilPhrase);
    let focusVerdict: 'TARGET_HEARD' | 'FOIL_HEARD' | null = null;
    if (data.focusVerdict === 'TARGET_HEARD' || data.focusVerdict === 'FOIL_HEARD') {
      focusVerdict = data.focusVerdict;
    } else if (data.verdict === 'CORRECT' && (!matchedNorm || matchedNorm === reqNorm)) {
      focusVerdict = 'TARGET_HEARD';
    } else if (
      data.verdict === 'CONFUSED' ||
      data.verdict === 'FOIL_HEARD' ||
      (matchedNorm && matchedNorm === foilNorm)
    ) {
      focusVerdict = 'FOIL_HEARD';
    }
    return {
      blocked: false,
      rawTranscript: (data.rawTranscript ?? data.transcript ?? data.matchedWord ?? '').trim(),
      focusVerdict,
      prefixSpokenCount: data.prefixSpokenCount,
      foilPrefixSpokenCount: data.foilPrefixSpokenCount,
    };
  }

  if (
    params.consentActive === false ||
    (token.length === 0 && params.guestAdultMicConfirmed !== true)
  ) {
    return { blocked: true, rawTranscript: '', focusVerdict: null };
  }

  const voiceLabRoot = cleanBase.replace(/\/v1$/, '');
  const candidatesAscii = JSON.stringify([params.requiredPhrase, params.foilPhrase]).replace(
    /[\u0100-\uffff]/g,
    ch => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
  let data: {
    rawTranscript?: string;
    transcript?: string;
    focusVerdict?: string | null;
    prefixSpokenCount?: number;
    foilPrefixSpokenCount?: number;
  };
  try {
    const res = await fetcher(`${voiceLabRoot}/voice-lab/transcribe`, {
      method: 'POST',
      headers: {
        ...(token.length > 0 ? { Authorization: `Bearer ${token}` } : {}),
        'Content-Type': params.wavBlob.type || 'audio/wav',
        'X-Adult-Voice-Consent': 'confirmed',
        'X-Fast-Partial': params.isFinal ? '0' : '1',
        'X-Target-Text': encodeURIComponent(params.requiredPhrase),
        'X-Contrast-Text': encodeURIComponent(params.foilPhrase),
        'X-Candidates': candidatesAscii,
        'X-Prefer-Calibrated-Onnx': '1',
      },
      body: params.wavBlob,
      signal: AbortSignal.timeout(3400),
    });
    if (res.status === 401) {
      return { blocked: false, authRequired: true, rawTranscript: '', focusVerdict: null };
    }
    if (!res.ok) {
      return { blocked: false, rawTranscript: '', focusVerdict: null };
    }
    data = (await res.json()) as typeof data;
  } catch {
    return { blocked: false, networkError: true, rawTranscript: '', focusVerdict: null };
  }
  const fv =
    data.focusVerdict === 'TARGET_HEARD' || data.focusVerdict === 'FOIL_HEARD'
      ? data.focusVerdict
      : null;
  return {
    blocked: false,
    rawTranscript: (data.rawTranscript ?? data.transcript ?? '').trim(),
    focusVerdict: fv,
    prefixSpokenCount: data.prefixSpokenCount,
    foilPrefixSpokenCount: data.foilPrefixSpokenCount,
  };
}

export interface RunnerSessionTelemetry {
  readonly jumpsCleared: number;
  readonly bestStreak: number;
  readonly lnTargetHeardCount: number;
  readonly lnFoilHeardCount: number;
  readonly lnTargetNCorrect: number;
  readonly lnTargetNTotal: number;
  readonly lnTargetLCorrect: number;
  readonly lnTargetLTotal: number;
  readonly lnDirectionLtoN: number;
  readonly lnDirectionNtoL: number;
  readonly durationSec: number;
}

interface ActiveChallenge {
  readonly id: number;
  readonly kind: RunnerObstacleKind;
  readonly variant: RunnerObstacleVariant;
  readonly jumpPhrase: string;
  readonly duckPhrase: string;
  readonly requiredAction: 'jump' | 'duck';
  readonly requiredPhrase: string;
  readonly foilPhrase: string;
  readonly modelAudio?: string | null;
  readonly thumbSrc: string;
  readonly totalLeadSec: number;
  readonly exerciseId?: string;
}

const OBSTACLE_ROTATION: readonly RunnerObstacleVariant[] = [
  'coc_tre',
  'day_den_long',
  'ganh_hang_rong',
  'cong_lang',
];

const CANVAS_W = 720;
const CANVAS_H = 200;
const GROUND_Y = 152;
const HAT_SCREEN_X = 112;
const GRAVITY = 1650;
const JUMP_VELOCITY = -575;

function mixRgb(hexFrom: string, hexTo: string, t: number): string {
  const clamped = Math.max(0, Math.min(1, t));
  const c = [1, 3, 5].map(idx => {
    const a = parseInt(hexFrom.slice(idx, idx + 2), 16);
    const b = parseInt(hexTo.slice(idx, idx + 2), 16);
    return Math.round(a * (1 - clamped) + b * clamped);
  });
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
}

function nightFactorAt(elapsedMs: number): number {
  const phase = elapsedMs % 76000;
  if (phase < 32000) return 0;
  if (phase < 37000) return (phase - 32000) / 5000;
  if (phase < 62000) return 1;
  if (phase < 67000) return 1 - (phase - 62000) / 5000;
  return 0;
}

function resolveRunnerPhraseThumbnail(phrase: string, customImg?: string | null): string {
  return resolveValidatedRunnerThumbnail(phrase, customImg);
}

export function formatRunnerStreakBadge(streak: number): string {
  if (streak >= 5) return `Chuỗi gió vàng x${streak} · Thần Tốc`;
  return `Chuỗi gió vàng x${streak}`;
}

function formatObstaclePromptCue(variant: RunnerObstacleVariant): string {
  switch (variant) {
    case 'coc_tre':
      return 'Cọc tre xanh → Đọc thẻ trái để nhảy';
    case 'ganh_hang_rong':
      return 'Gánh hàng cốm → Đọc thẻ trái để nhảy';
    case 'day_den_long':
      return 'Đèn lồng Hội An → Đọc thẻ phải để cúi';
    case 'cong_lang':
      return 'Cổng làng hội → Đọc thẻ phải để cúi';
  }
}

function drawRoundedCanvasPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2);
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

function drawCanvasStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
): void {
  let rot = (Math.PI / 2) * 3;
  const step = Math.PI / 5;
  ctx.beginPath();
  ctx.moveTo(cx, cy - outerR);
  for (let i = 0; i < 5; i++) {
    ctx.lineTo(cx + Math.cos(rot) * outerR, cy + Math.sin(rot) * outerR);
    rot += step;
    ctx.lineTo(cx + Math.cos(rot) * innerR, cy + Math.sin(rot) * innerR);
    rot += step;
  }
  ctx.closePath();
}

export function drawRunnerGoldenWindStreakCanvas(
  ctx: CanvasRenderingContext2D,
  params: {
    streak: number;
    windTrail: ReadonlyArray<{ x: number; y: number }>;
    hatCenterX: number;
    hatBaseY: number;
    ducking: boolean;
    elapsedMs: number;
    reducedMotion: boolean;
  },
): void {
  if (params.streak < 2) return;
  const { streak, windTrail, hatCenterX, hatBaseY, ducking, elapsedMs, reducedMotion } = params;

  // 1. Golden Wind Ribbon behind Nón Lá hero when streak >= 2
  ctx.save();
  const maxWidth = streak >= 5 ? 12 : streak >= 3 ? 9.5 : 7.2;
  if (windTrail.length >= 3) {
    for (let i = 1; i < windTrail.length; i++) {
      const prevPt = windTrail[i - 1]!;
      const curPt = windTrail[i]!;
      const frac = i / windTrail.length;
      const wave = reducedMotion ? 0 : Math.sin(elapsedMs * 0.014 + i * 0.55) * 1.8;
      ctx.strokeStyle =
        frac > 0.45
          ? `rgba(250, 204, 21, ${(frac * 0.84).toFixed(2)})`
          : `rgba(16, 185, 129, ${(frac * 0.68).toFixed(2)})`;
      ctx.lineWidth = Math.max(1.6, frac * maxWidth);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(prevPt.x, prevPt.y + wave * 0.5);
      ctx.lineTo(curPt.x, curPt.y + wave);
      ctx.stroke();

      if (frac > 0.52) {
        ctx.strokeStyle = `rgba(254, 240, 138, ${(frac * 0.76).toFixed(2)})`;
        ctx.lineWidth = Math.max(1, frac * maxWidth * 0.42);
        ctx.beginPath();
        ctx.moveTo(prevPt.x, prevPt.y + wave * 0.5);
        ctx.lineTo(curPt.x, curPt.y + wave);
        ctx.stroke();
      }
    }
  } else {
    const ribbonY = hatBaseY - (ducking ? 7 : 15);
    const wave = reducedMotion ? 0 : Math.sin(elapsedMs * 0.012) * 3;
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.82)';
    ctx.lineWidth = maxWidth * 0.72;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(hatCenterX - 58, ribbonY + wave);
    ctx.quadraticCurveTo(hatCenterX - 30, ribbonY - wave, hatCenterX - 8, ribbonY);
    ctx.stroke();
  }
  ctx.restore();

  // 2. Combo Streak Badge on canvas top-left (inside 720x200 viewport, 0 extra DOM height)
  const badgeLabel = formatRunnerStreakBadge(streak);
  const badgeW = streak >= 5 ? 248 : 186;
  const badgeH = 30;
  const badgeX = 14;
  const badgeY = 10;

  ctx.save();
  drawRoundedCanvasPill(ctx, badgeX, badgeY, badgeW, badgeH, 15);
  ctx.fillStyle = 'rgba(120, 53, 15, 0.88)';
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = '#facc15';
  ctx.stroke();

  ctx.fillStyle = '#fde047';
  drawCanvasStar(ctx, badgeX + 16, badgeY + badgeH / 2, 6, 2.8);
  ctx.fill();

  ctx.fillStyle = '#fef9c3';
  ctx.font = '800 18px Nunito, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeLabel, badgeX + 28, badgeY + badgeH / 2 + 0.5);
  ctx.restore();
}

function drawVietnameseVillageObstacle(
  ctx: CanvasRenderingContext2D,
  variant: RunnerObstacleVariant,
  obstX: number,
  night: number,
  elapsedMs: number,
  reducedMotion: boolean,
): void {
  ctx.save();
  if (variant === 'coc_tre') {
    // 1. Lũy Cọc Tre Xanh 3 đốt tre + lá tre (Jump)
    const stakes = [
      { dx: 5, top: GROUND_Y - 31, w: 6 },
      { dx: 12, top: GROUND_Y - 41, w: 7 },
      { dx: 20, top: GROUND_Y - 33, w: 6 },
    ] as const;
    for (const st of stakes) {
      const grad = ctx.createLinearGradient(obstX + st.dx, st.top, obstX + st.dx + st.w, GROUND_Y + 2);
      grad.addColorStop(0, '#4ade80');
      grad.addColorStop(0.55, '#16a34a');
      grad.addColorStop(1, '#14532d');
      ctx.fillStyle = grad;
      ctx.fillRect(obstX + st.dx, st.top, st.w, GROUND_Y + 4 - st.top);
      ctx.strokeStyle = '#14532d';
      ctx.lineWidth = 1.1;
      ctx.strokeRect(obstX + st.dx, st.top, st.w, GROUND_Y + 4 - st.top);

      // 3 đốt tre (bamboo node rings)
      ctx.strokeStyle = '#fef08a';
      ctx.lineWidth = 1.4;
      for (let node = 1; node <= 3; node++) {
        const ny = st.top + ((GROUND_Y + 2 - st.top) * node) / 3.6;
        ctx.beginPath();
        ctx.moveTo(obstX + st.dx - 0.8, ny);
        ctx.lineTo(obstX + st.dx + st.w + 0.8, ny);
        ctx.stroke();
      }
    }
    // Rattan binding rope
    ctx.fillStyle = '#d97706';
    ctx.fillRect(obstX + 3, GROUND_Y - 21, 25, 4);
    // Bamboo leaves fluttering
    const leafSway = reducedMotion ? 0 : Math.sin(elapsedMs * 0.008) * 1.8;
    ctx.fillStyle = '#22c55e';
    ctx.beginPath();
    ctx.ellipse(obstX + 2 + leafSway, GROUND_Y - 29, 6.5, 2.4, -0.45, 0, Math.PI * 2);
    ctx.ellipse(obstX + 28 - leafSway, GROUND_Y - 34, 7, 2.5, 0.42, 0, Math.PI * 2);
    ctx.fill();
  } else if (variant === 'ganh_hang_rong') {
    // 3. Đòn Gánh Tre & 2 Thúng Cốm / Xoài Vàng (Jump)
    // Woven rattan baskets (2 thúng tre)
    const baskets = [
      { cx: obstX + 9, cy: GROUND_Y - 8, cargoColor: '#4ade80', accent: '#16a34a' },
      { cx: obstX + 26, cy: GROUND_Y - 8, cargoColor: '#fbbf24', accent: '#d97706' },
    ] as const;
    for (const bk of baskets) {
      // Rattan ropes up to shoulder pole
      ctx.strokeStyle = '#92400e';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(bk.cx - 7, bk.cy - 3);
      ctx.lineTo(bk.cx, GROUND_Y - 30);
      ctx.lineTo(bk.cx + 7, bk.cy - 3);
      ctx.stroke();

      // Cốm xanh / Xoài vàng mound inside basket
      ctx.fillStyle = bk.cargoColor;
      ctx.beginPath();
      ctx.arc(bk.cx - 2.5, bk.cy - 4, 4.2, 0, Math.PI * 2);
      ctx.arc(bk.cx + 2.5, bk.cy - 4.5, 4.4, 0, Math.PI * 2);
      ctx.arc(bk.cx, bk.cy - 7, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = bk.accent;
      ctx.lineWidth = 1;
      ctx.stroke();

      // Woven rattan basket bowl
      ctx.fillStyle = '#b45309';
      ctx.beginPath();
      ctx.arc(bk.cx, bk.cy - 2, 8.5, 0, Math.PI);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(bk.cx - 8.5, bk.cy - 2);
      ctx.lineTo(bk.cx + 8.5, bk.cy - 2);
      ctx.stroke();
    }
    // Center bamboo rest prop & curved Đòn gánh tre
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(obstX + 17.5, GROUND_Y + 3);
    ctx.lineTo(obstX + 17.5, GROUND_Y - 33);
    ctx.stroke();

    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 3.4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(obstX + 1, GROUND_Y - 27);
    ctx.quadraticCurveTo(obstX + 17.5, GROUND_Y - 39, obstX + 34, GROUND_Y - 27);
    ctx.stroke();
  } else if (variant === 'day_den_long') {
    // 2. Dây Đèn Lồng Hội An 3 đèn đỏ / vàng / ngọc đung đưa (Duck)
    ctx.fillStyle = '#78350f';
    ctx.fillRect(obstX - 16, GROUND_Y - 82, 4.5, 86);
    ctx.fillRect(obstX + 74, GROUND_Y - 82, 4.5, 86);

    ctx.strokeStyle = night > 0.35 ? '#fde047' : '#57534e';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(obstX - 14, GROUND_Y - 76);
    ctx.quadraticCurveTo(obstX + 31, GROUND_Y - 12, obstX + 76, GROUND_Y - 76);
    ctx.stroke();

    const lanterns = [
      { x: obstX + 8, y: GROUND_Y - 46, body: '#ef4444', rim: '#fde047', rx: 7.5, ry: 9.5, phase: 0 },
      { x: obstX + 31, y: GROUND_Y - 30, body: '#f59e0b', rim: '#fef08a', rx: 10, ry: 12.5, phase: 1.4 },
      { x: obstX + 54, y: GROUND_Y - 46, body: '#0d9488', rim: '#99f6e4', rx: 7.5, ry: 9.5, phase: 2.8 },
    ] as const;

    for (const lt of lanterns) {
      const sway = reducedMotion ? 0 : Math.sin(elapsedMs * 0.0055 + lt.phase) * 2.4;
      const lx = lt.x + sway;
      if (night > 0.2) {
        const glow = ctx.createRadialGradient(lx, lt.y, 3, lx, lt.y, lt.ry * 2.1);
        glow.addColorStop(0, 'rgba(253, 224, 71, 0.45)');
        glow.addColorStop(1, 'rgba(253, 224, 71, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(lx, lt.y, lt.ry * 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = lt.body;
      ctx.beginPath();
      ctx.ellipse(lx, lt.y, lt.rx, lt.ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = lt.rim;
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Golden caps & silk tassel
      ctx.fillStyle = '#fde047';
      ctx.fillRect(lx - 3.5, lt.y - lt.ry - 2, 7, 2.5);
      ctx.fillRect(lx - 3.5, lt.y + lt.ry - 0.5, 7, 2.5);
      ctx.strokeStyle = '#dc2626';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(lx, lt.y + lt.ry + 2);
      ctx.lineTo(lx + sway * 0.35, lt.y + lt.ry + 8);
      ctx.stroke();
    }
  } else {
    // 4. Vòm Cổng Làng Mái Ngói Đỏ & Dải Lụa Hội Làng (Duck)
    // Two terracotta brick pillars
    ctx.fillStyle = '#9a3412';
    ctx.fillRect(obstX - 6, GROUND_Y - 64, 9, 68);
    ctx.fillRect(obstX + 59, GROUND_Y - 64, 9, 68);
    ctx.fillStyle = '#fdba74';
    ctx.fillRect(obstX - 7, GROUND_Y - 66, 11, 3.5);
    ctx.fillRect(obstX + 58, GROUND_Y - 66, 11, 3.5);

    // Overhead wooden arch lintel
    ctx.fillStyle = '#78350f';
    ctx.fillRect(obstX - 6, GROUND_Y - 58, 74, 8);

    // Curved red terracotta tile roof with upturned temple eaves
    ctx.fillStyle = '#dc2626';
    ctx.beginPath();
    ctx.moveTo(obstX - 16, GROUND_Y - 58);
    ctx.quadraticCurveTo(obstX - 6, GROUND_Y - 76, obstX + 31, GROUND_Y - 82);
    ctx.quadraticCurveTo(obstX + 68, GROUND_Y - 76, obstX + 78, GROUND_Y - 58);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Festive Dải Lụa Hội Làng silk banner hanging low across the arch (requires ducking!)
    const ribbonWave = reducedMotion ? 0 : Math.sin(elapsedMs * 0.006) * 1.8;
    ctx.fillStyle = '#e11d48';
    ctx.beginPath();
    ctx.moveTo(obstX + 3, GROUND_Y - 50);
    ctx.quadraticCurveTo(obstX + 31, GROUND_Y - 22 + ribbonWave, obstX + 59, GROUND_Y - 50);
    ctx.quadraticCurveTo(obstX + 31, GROUND_Y - 34 + ribbonWave, obstX + 3, GROUND_Y - 50);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Golden medallion emblem at center of silk banner
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(obstX + 31, GROUND_Y - 31 + ribbonWave, 5.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function renderColoredLnPhrase(phrase: string, spokenCount: number) {
  const words = phrase.trim().split(/\s+/).filter(Boolean);
  return words.map((word, idx) => {
    const ini = extractViInitialToken(word);
    const isSpoken = idx < spokenCount;
    const isSingleLn = ini === 'l' || ini === 'n';
    const firstChar = word[0] ?? '';
    const rest = word.slice(1);
    return (
      <React.Fragment key={`${word}-${idx}`}>
        {idx > 0 ? ' ' : null}
        <span className={isSpoken ? 'nlr-word nlr-word-spoken' : 'nlr-word'}>
          {isSingleLn ? (
            <>
              <strong
                className={ini === 'l' ? 'nlr-ini nlr-ini-l' : 'nlr-ini nlr-ini-n'}
                data-initial={ini}
              >
                {firstChar}
              </strong>
              {rest}
            </>
          ) : (
            word
          )}
        </span>
      </React.Fragment>
    );
  });
}

export function NonLaRunnerArcade({
  apiUrl = '',
  authToken,
  childId,
  ageBand,
  consentActive,
  allowAdultTrial = false,
  assentGrantedAt,
  onEnsureChildAssent,
  initialGuestAdultMicConfirmed = false,
  learnerProfile,
  initialFocusGroup,
  pairFocus,
  focusPhonemePairs,
  fetchImpl,
  items = [],
  reducedMotion: reducedMotionProp = false,
  embeddedInChildHub = false,
  initialPace,
  initialStreak = 0,
  onSwitchToListeningL0,
  onFinishSession,
  onExit,
}: {
  apiUrl?: string;
  authToken?: string;
  childId?: string;
  ageBand?: '4-6' | '7-8' | string | null;
  consentActive?: boolean;
  allowAdultTrial?: boolean;
  assentGrantedAt?: string | null;
  onEnsureChildAssent?: () => Promise<string | null> | void;
  initialGuestAdultMicConfirmed?: boolean;
  learnerProfile?: LearnerProfileType;
  initialFocusGroup?: RunnerFocusGroup;
  pairFocus?: string | null;
  focusPhonemePairs?: readonly string[] | null;
  fetchImpl?: typeof fetch;
  items?: readonly GameContentItemType[];
  reducedMotion?: boolean;
  embeddedInChildHub?: boolean;
  initialPace?: RunnerArcadePace;
  initialStreak?: number;
  onSwitchToListeningL0?: () => void;
  onFinishSession?: (telemetry: RunnerSessionTelemetry) => void;
  onExit?: (telemetry: RunnerSessionTelemetry) => void;
}) {
  const resolvedDefaultPace: RunnerArcadePace =
    initialPace ?? (ageBand === '7-8' ? 'adventure' : 'warm');
  const systemReducedMotion = usePrefersReducedMotion();
  const reducedMotion = Boolean(reducedMotionProp || systemReducedMotion);
  const [guestAdultMicConfirmed, setGuestAdultMicConfirmed] = useState(
    Boolean(initialGuestAdultMicConfirmed),
  );
  const resolvedDefaultGroup = resolveRunnerFocusGroup({
    initialFocusGroup,
    pairFocus,
    focusPhonemePairs,
    learnerProfile,
  });
  const [focusGroup, setFocusGroup] = useState<RunnerFocusGroup>(resolvedDefaultGroup);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [runnerState, setRunnerState] = useState<'ready' | 'countdown' | 'running' | 'paused' | 'crashed'>('ready');
  const [countdownNum, setCountdownNum] = useState<number | null>(null);
  const [arcadePace, setArcadePace] = useState<RunnerArcadePace>(resolvedDefaultPace);
  const userChangedPaceRef = useRef(false);
  const [playPolicy, setPlayPolicy] = useState<RunnerPlayPolicy>(
    embeddedInChildHub ? 'practice_bounce' : 'practice_bounce',
  );
  const [waveFilter, setWaveFilter] = useState<'auto' | RunnerDifficultyWave>('auto');
  const [scoreClears, setScoreClears] = useState(0);
  const [bestClears, setBestClears] = useState(0);
  const [streakCount, setStreakCount] = useState(() => Math.max(0, Math.trunc(initialStreak)));
  const [aiDemoActive, setAiDemoActive] = useState(false);
  const [challenge, setChallenge] = useState<ActiveChallenge>(() => {
    const starter = getRunnerCuratedDeck(resolvedDefaultGroup)[0] ?? LN_RUNNER_CURATED_PHRASES[0]!;
    const foil = deriveRunnerMinimalFoil(starter.text, resolvedDefaultGroup, starter.contrastPhrase);
    const rawThumb = resolveRunnerPhraseThumbnail(starter.text, starter.promptImage);
    const resolvedThumb =
      apiUrl && rawThumb.startsWith('/')
        ? resolveMediaHref(apiUrl, rawThumb) || rawThumb
        : rawThumb;
    return {
      id: 1,
      kind: 'pole',
      variant: 'coc_tre',
      jumpPhrase: starter.text,
      duckPhrase: foil,
      requiredAction: 'jump',
      requiredPhrase: starter.text,
      foilPhrase: foil,
      modelAudio: starter.modelAudio ?? null,
      thumbSrc: resolvedThumb,
      totalLeadSec: 2.8,
      exerciseId: starter.exerciseId,
    };
  });
  const timingTrackRef = useRef<HTMLDivElement | null>(null);
  const timingFillRef = useRef<HTMLSpanElement | null>(null);
  const micDotRef = useRef<HTMLSpanElement | null>(null);
  const latestTimingRatioRef = useRef(1);
  const latestMicLevelRef = useRef(0);
  const [cueState, setCueState] = useState<'wait' | 'speak' | 'matched' | 'swapped' | 'bounced'>('wait');
  const [heardTranscript, setHeardTranscript] = useState('');
  const [jumpSpokenCount, setJumpSpokenCount] = useState(0);
  const [duckSpokenCount, setDuckSpokenCount] = useState(0);
  const [micReady, setMicReady] = useState(false);
  const [authRequiredNotice, setAuthRequiredNotice] = useState(false);
  const [statusNotice, setStatusNotice] = useState(
    'Bấm Bắt đầu Nói & Nhảy, chạm Nhảy / Cúi hoặc Xem Chích Chạy Mẫu để Nón Lá băng qua phố làng!',
  );

  const phrasePool = useMemo<LnRunnerPhraseEntry[]>(() => {
    const customEntries: LnRunnerPhraseEntry[] = [];
    const seen = new Set<string>();
    for (const item of items) {
      if (!itemMatchesRunnerFocusGroup(item.targetText, item.phonologicalPair, focusGroup)) {
        continue;
      }
      const key = normalizeViSpeech(item.targetText);
      if (seen.has(key)) continue;
      seen.add(key);
      const wc = key.split(' ').filter(Boolean).length;
      if (wc < 1 || wc > 5) continue;
      const lvl: RunnerDifficultyWave = wc <= 2 ? 'easy' : wc === 3 ? 'medium' : 'hard';
      customEntries.push({
        id: `deck-${item.exerciseId}`,
        level: lvl,
        text: item.targetText,
        contrastPhrase: item.minimalPairText ?? null,
        modelAudio: item.modelAudio,
        promptImage: item.promptImage,
        focusGroup,
        exerciseId: item.exerciseId,
      });
    }
    for (const cur of getRunnerCuratedDeck(focusGroup)) {
      const key = normalizeViSpeech(cur.text);
      if (!seen.has(key)) {
        seen.add(key);
        customEntries.push(cur);
      }
    }
    return customEntries;
  }, [focusGroup, items]);

  const physicsRef = useRef({
    state: 'ready' as 'ready' | 'countdown' | 'running' | 'paused' | 'crashed',
    worldX: 0,
    speed: 185 * RUNNER_PACE_MULTIPLIER[resolvedDefaultPace],
    targetSpeed: 185 * RUNNER_PACE_MULTIPLIER[resolvedDefaultPace],
    timeScale: 1,
    voicedHoldUntilMs: 0,
    asrInFlightCount: 0,
    graceShieldUsedMs: 0,
    bulletTimeActive: false,
    aiDemoMode: false,
    aiDemoSpeaking: false,
    aiDemoTriggeredForId: 0,
    hatY: 0,
    hatVy: 0,
    jumping: false,
    ducking: false,
    duckTimerMs: 0,
    bounceInvulnMs: 0,
    obstacleWorldX: 560,
    obstacleKind: 'pole' as RunnerObstacleKind,
    obstacleVariant: 'coc_tre' as RunnerObstacleVariant,
    obstacleCleared: false,
    actionLockedForChallengeId: 0,
    foilAttemptedForChallengeId: 0,
    retriesOnCurrent: 0,
    clears: 0,
    streak: Math.max(0, Math.trunc(initialStreak)),
    best: 0,
    elapsedMs: 0,
    countdownMs: 0,
    challengeId: 1,
    deckCursor: 0,
    startedAtWallMs: Date.now(),
    windTrail: [] as Array<{ x: number; y: number }>,
    particles: [] as Array<{
      x: number;
      y: number;
      vx: number;
      vy: number;
      life: number;
      color: string;
      isStar?: boolean;
    }>,
  });

  const telemetryRef = useRef({
    lnTargetHeardCount: 0,
    lnFoilHeardCount: 0,
    lnTargetNCorrect: 0,
    lnTargetNTotal: 0,
    lnTargetLCorrect: 0,
    lnTargetLTotal: 0,
    lnDirectionLtoN: 0,
    lnDirectionNtoL: 0,
  });

  const challengeRef = useRef<ActiveChallenge>(challenge);
  challengeRef.current = challenge;
  const playPolicyRef = useRef<RunnerPlayPolicy>(playPolicy);
  playPolicyRef.current = playPolicy;
  const waveFilterRef = useRef(waveFilter);
  waveFilterRef.current = waveFilter;
  const arcadePaceRef = useRef<RunnerArcadePace>(arcadePace);
  arcadePaceRef.current = arcadePace;
  const focusGroupRef = useRef<RunnerFocusGroup>(focusGroup);
  focusGroupRef.current = focusGroup;
  const childIdRef = useRef<string>(childId ?? '');
  childIdRef.current = childId ?? '';
  const consentActiveRef = useRef<boolean | undefined>(consentActive);
  consentActiveRef.current = consentActive;
  const allowAdultTrialRef = useRef<boolean>(allowAdultTrial);
  allowAdultTrialRef.current = allowAdultTrial;
  const guestAdultMicConfirmedRef = useRef<boolean>(guestAdultMicConfirmed);
  guestAdultMicConfirmedRef.current = guestAdultMicConfirmed;
  const learnerProfileRef = useRef<LearnerProfileType | undefined>(learnerProfile);
  learnerProfileRef.current = learnerProfile;
  const runNonceRef = useRef<string>(createGameRunNonce('run'));
  const creditedChallengeIdsRef = useRef<Set<number>>(new Set());

  const rollingQueueRef = useRef<ZeroCloudRollingWaveQueue | null>(null);
  const scriptProcRef = useRef<ScriptProcessorNode | null>(null);
  const zeroGainRef = useRef<GainNode | null>(null);
  const effectiveTokenRef = useRef<string>(authToken ?? '');
  effectiveTokenRef.current = authToken ?? '';
  const audioCtxRef = useRef<AudioContext | null>(null);
  const detachAutoResumeRef = useRef<(() => void) | null>(null);
  const localAssentGrantedRef = useRef<boolean>(
    ageBand !== '7-8' || assentGrantedAt === undefined || Boolean(assentGrantedAt),
  );
  useEffect(() => {
    localAssentGrantedRef.current =
      ageBand !== '7-8' || assentGrantedAt === undefined || Boolean(assentGrantedAt);
  }, [ageBand, assentGrantedAt, childId]);
  const micStreamRef = useRef<MediaStream | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const timeBufRef = useRef<Float32Array<ArrayBuffer> | null>(null);
  const sampleAudioRef = useRef<HTMLAudioElement | null>(null);
  const demoTimersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);
  const mountedRef = useRef<boolean>(true);
  const openingMicRef = useRef<boolean>(false);
  const micOpenEpochRef = useRef<number>(0);

  const clearAiDemoTimers = useCallback(() => {
    for (const timer of demoTimersRef.current) {
      clearTimeout(timer);
    }
    demoTimersRef.current = [];
    physicsRef.current.aiDemoSpeaking = false;
  }, []);

  const buildTelemetrySnapshot = useCallback((): RunnerSessionTelemetry => {
    const p = physicsRef.current;
    const t = telemetryRef.current;
    const durationSec = Math.max(1, Math.round((Date.now() - p.startedAtWallMs) / 1000));
    return {
      jumpsCleared: p.clears,
      bestStreak: Math.max(p.best, p.streak, p.clears),
      lnTargetHeardCount: t.lnTargetHeardCount,
      lnFoilHeardCount: t.lnFoilHeardCount,
      lnTargetNCorrect: t.lnTargetNCorrect,
      lnTargetNTotal: t.lnTargetNTotal,
      lnTargetLCorrect: t.lnTargetLCorrect,
      lnTargetLTotal: t.lnTargetLTotal,
      lnDirectionLtoN: t.lnDirectionLtoN,
      lnDirectionNtoL: t.lnDirectionNtoL,
      durationSec,
    };
  }, []);

  const spawnNextChallenge = useCallback(
    (isFirstRound = false) => {
      const p = physicsRef.current;
      const desiredLevel: RunnerDifficultyWave =
        waveFilterRef.current !== 'auto'
          ? waveFilterRef.current
          : p.clears < 4
            ? 'easy'
            : p.clears < 10
              ? 'medium'
              : 'hard';

      const levelCandidates = phrasePool.filter(x => x.level === desiredLevel);
      const pool = levelCandidates.length > 0 ? levelCandidates : phrasePool;
      const picked = pool[p.deckCursor % pool.length] ?? LN_RUNNER_CURATED_PHRASES[0]!;
      p.deckCursor += 1;

      const variantIndex = isFirstRound ? 0 : p.clears % OBSTACLE_ROTATION.length;
      const variant: RunnerObstacleVariant = OBSTACLE_ROTATION[variantIndex] ?? 'coc_tre';
      const isWire = variant === 'day_den_long' || variant === 'cong_lang';
      const kind: RunnerObstacleKind = isWire ? 'wire' : 'pole';

      const basePhrase = picked.text;
      const safeInverted = deriveRunnerMinimalFoil(
        basePhrase,
        focusGroupRef.current,
        picked.contrastPhrase,
      );

      const jumpPhrase = kind === 'pole' ? basePhrase : safeInverted;
      const duckPhrase = kind === 'pole' ? safeInverted : basePhrase;
      const requiredAction = kind === 'wire' ? 'duck' : 'jump';
      const requiredPhrase = requiredAction === 'jump' ? jumpPhrase : duckPhrase;
      const foilPhrase = requiredAction === 'jump' ? duckPhrase : jumpPhrase;

      const wordCount = requiredPhrase.trim().split(/\s+/).length;
      const paceMul = RUNNER_PACE_MULTIPLIER[arcadePaceRef.current];
      p.targetSpeed = Math.min(310, 185 + p.clears * 6.5) * paceMul;
      const responseSec = Math.max(2.05, 2.55 - p.clears * 0.022) + Math.max(0, wordCount - 2) * 0.36;
      const spawnDist = isFirstRound
        ? 560
        : Math.max(CANVAS_W - HAT_SCREEN_X + 52, responseSec * Math.max(p.speed, p.targetSpeed));

      p.obstacleWorldX = p.worldX + HAT_SCREEN_X + spawnDist;
      p.obstacleKind = kind;
      p.obstacleVariant = variant;
      p.obstacleCleared = false;
      p.retriesOnCurrent = 0;
      p.graceShieldUsedMs = 0;
      p.aiDemoSpeaking = false;
      p.ducking = false;
      p.duckTimerMs = 0;
      const nextId = p.challengeId + 1;
      p.challengeId = nextId;
      p.actionLockedForChallengeId = 0;
      p.foilAttemptedForChallengeId = 0;

      const rawThumb = resolveRunnerPhraseThumbnail(requiredPhrase, picked.promptImage);
      const resolvedThumb =
        apiUrl && rawThumb.startsWith('/')
          ? resolveMediaHref(apiUrl, rawThumb) || rawThumb
          : rawThumb;

      const nextChal: ActiveChallenge = {
        id: nextId,
        kind,
        variant,
        jumpPhrase,
        duckPhrase,
        requiredAction,
        requiredPhrase,
        foilPhrase,
        modelAudio: picked.modelAudio ?? null,
        thumbSrc: resolvedThumb,
        totalLeadSec: Math.max(1.4, spawnDist / Math.max(160, p.speed)),
        exerciseId: picked.exerciseId,
      };
      challengeRef.current = nextChal;
      setChallenge(nextChal);
      setJumpSpokenCount(0);
      setDuckSpokenCount(0);
      latestTimingRatioRef.current = 1;
      if (timingFillRef.current) {
        timingFillRef.current.style.transform = 'scaleX(1.000)';
      }
      timingTrackRef.current?.setAttribute('aria-valuenow', '100');
      setCueState(prev => (prev === 'wait' ? prev : 'wait'));
      rollingQueueRef.current?.markNewTurn();
    },
    [apiUrl, phrasePool],
  );

  const triggerPhysicalAction = useCallback(
    (
      action: 'jump' | 'duck',
      viaCorrectTarget: boolean,
      rawHeard?: string,
      viaLiveVoice = false,
    ) => {
      const p = physicsRef.current;
      const chal = challengeRef.current;
      if (p.state !== 'running') return;

      const firstIni = extractViInitialToken(chal.requiredPhrase.split(/\s+/)[0] ?? '');

      if (action === 'jump') {
        if (!p.jumping) {
          p.jumping = true;
          p.ducking = false;
          p.duckTimerMs = 0;
          p.hatVy = JUMP_VELOCITY;
        }
      } else {
        p.ducking = true;
        p.duckTimerMs = 1150;
        if (p.jumping && p.hatVy < 160) {
          p.hatVy = 260;
        }
      }

      const creditVoiceDailyTurn = (verdict: 'CORRECT' | 'CONFUSED') => {
        if (
          !viaLiveVoice ||
          p.aiDemoMode ||
          !effectiveTokenRef.current.trim() ||
          creditedChallengeIdsRef.current.has(chal.id) ||
          !canRunnerAccessMicrophone({
            authToken: effectiveTokenRef.current,
            childId: childIdRef.current,
            consentActive: consentActiveRef.current,
            guestAdultMicConfirmed: guestAdultMicConfirmedRef.current,
          })
        ) {
          return;
        }
        creditedChallengeIdsRef.current.add(chal.id);
        void submitGameDailyTurn({
          apiUrl,
          token: effectiveTokenRef.current,
          childId: childIdRef.current,
          consentActive: true,
          source: 'NON_LA_JUMP',
          verdict,
          targetText: chal.requiredPhrase,
          exerciseId: chal.exerciseId,
          phonemeGroup: focusGroupRef.current,
          ...(verdict === 'CONFUSED' ? { confusedGroup: focusGroupRef.current } : {}),
          xpEarned: verdict === 'CORRECT' ? 10 : 5,
          durationSeconds: 8,
          idempotencyKey: `nlj_${runNonceRef.current}_${chal.id}`,
          fetchImpl,
        });
      };

      if (viaCorrectTarget) {
        if (p.actionLockedForChallengeId === chal.id) return;
        p.actionLockedForChallengeId = chal.id;
        p.aiDemoSpeaking = false;
        p.voicedHoldUntilMs = 0;
        creditVoiceDailyTurn('CORRECT');

        if (!p.aiDemoMode) {
          telemetryRef.current.lnTargetHeardCount += 1;
          if (firstIni === 'n') {
            telemetryRef.current.lnTargetNCorrect += 1;
            telemetryRef.current.lnTargetNTotal += 1;
          } else if (firstIni === 'l') {
            telemetryRef.current.lnTargetLCorrect += 1;
            telemetryRef.current.lnTargetLTotal += 1;
          }
        }

        // Glide obstacle smoothly into vault range when spoken early
        const currentScreenObstX = p.obstacleWorldX - p.worldX;
        const maxVaultReach = HAT_SCREEN_X + p.speed * 0.56;
        if (currentScreenObstX > maxVaultReach) {
          p.obstacleWorldX = p.worldX + maxVaultReach;
        }

        const burstCount = reducedMotion ? 4 : p.streak >= 2 ? 14 : 10;
        for (let k = 0; k < burstCount; k++) {
          p.particles.push({
            x: HAT_SCREEN_X + 16,
            y: GROUND_Y + p.hatY - 14,
            vx: (Math.random() - 0.5) * 165,
            vy: -65 - Math.random() * 140,
            life: 1,
            color: k % 3 === 0 ? '#fde047' : k % 2 === 0 ? '#0d9488' : '#f59e0b',
            isStar: k % 2 === 0,
          });
        }

        const totalWords = chal.requiredPhrase.trim().split(/\s+/).length;
        if (chal.requiredAction === 'jump') {
          setJumpSpokenCount(totalWords);
        } else {
          setDuckSpokenCount(totalWords);
        }
        setCueState('matched');
        setStatusNotice(
          chal.requiredAction === 'jump'
            ? `Khớp nhịp "${chal.requiredPhrase}" — Nón Lá bật nhảy vượt qua ngay!`
            : `Khớp nhịp "${chal.requiredPhrase}" — Nón Lá cúi lướt mượt mà!`,
        );
      } else if (p.foilAttemptedForChallengeId !== chal.id) {
        p.foilAttemptedForChallengeId = chal.id;
        p.streak = 0;
        setStreakCount(0);
        creditVoiceDailyTurn('CONFUSED');
        if (!p.aiDemoMode) {
          telemetryRef.current.lnFoilHeardCount += 1;
          if (firstIni === 'n') {
            telemetryRef.current.lnTargetNTotal += 1;
            telemetryRef.current.lnDirectionNtoL += 1;
          } else if (firstIni === 'l') {
            telemetryRef.current.lnTargetLTotal += 1;
            telemetryRef.current.lnDirectionLtoN += 1;
          }
        }
        setCueState('swapped');
        setStatusNotice(
          `Hai tiếng này gần giống nhau nên Nón Lá vừa ${
            action === 'duck' ? 'cúi xuống' : 'nhảy lên'
          } — bé bấm Nghe gợi ý rồi đọc lại rõ từng tiếng nhé!`,
        );
      }
    },
    [apiUrl, fetchImpl, reducedMotion],
  );

  const evaluateIncomingSpeech = useCallback(
    (
      heardText: string,
      alternatives: readonly string[],
      isFinal: boolean,
      focusVerdict?: string | null,
      serverPrefixCount?: number,
      serverFoilPrefixCount?: number,
    ) => {
      if (heardText.trim()) {
        setHeardTranscript(heardText);
      }
      const p = physicsRef.current;
      const chal = challengeRef.current;
      if (!chal) return;

      const jumpMatch = computeLiveSpokenMatch({
        targetText: chal.jumpPhrase,
        heardText,
        alternatives,
        foilText: chal.duckPhrase,
      });
      const duckMatch = computeLiveSpokenMatch({
        targetText: chal.duckPhrase,
        heardText,
        alternatives,
        foilText: chal.jumpPhrase,
      });

      const safeReqPrefix =
        typeof serverPrefixCount === 'number' && Number.isFinite(serverPrefixCount)
          ? Math.max(0, Math.trunc(serverPrefixCount))
          : 0;
      const safeFoilPrefix =
        typeof serverFoilPrefixCount === 'number' && Number.isFinite(serverFoilPrefixCount)
          ? Math.max(0, Math.trunc(serverFoilPrefixCount))
          : 0;

      const nextJumpSpoken =
        chal.requiredAction === 'jump'
          ? Math.min(jumpMatch.totalWordCount, Math.max(jumpMatch.spokenWordCount, safeReqPrefix))
          : Math.min(jumpMatch.totalWordCount, Math.max(jumpMatch.spokenWordCount, safeFoilPrefix));
      const nextDuckSpoken =
        chal.requiredAction === 'duck'
          ? Math.min(duckMatch.totalWordCount, Math.max(duckMatch.spokenWordCount, safeReqPrefix))
          : Math.min(duckMatch.totalWordCount, Math.max(duckMatch.spokenWordCount, safeFoilPrefix));

      setJumpSpokenCount(prev => Math.max(prev, nextJumpSpoken));
      setDuckSpokenCount(prev => Math.max(prev, nextDuckSpoken));

      if (p.state !== 'running') return;
      if (p.actionLockedForChallengeId === chal.id) return;

      if (focusVerdict === 'TARGET_HEARD') {
        triggerPhysicalAction(chal.requiredAction, true, heardText || chal.requiredPhrase, true);
        rollingQueueRef.current?.markNewTurn();
        return;
      }

      if (chal.requiredAction === 'jump') {
        if (
          jumpMatch.action === 'TARGET_MATCH' ||
          (jumpMatch.totalWordCount > 0 && nextJumpSpoken >= jumpMatch.totalWordCount)
        ) {
          triggerPhysicalAction('jump', true, heardText || chal.requiredPhrase, true);
          rollingQueueRef.current?.markNewTurn();
          return;
        }
        if (
          (focusVerdict === 'FOIL_HEARD' && isFinal) ||
          ((jumpMatch.action === 'FOIL_SWAP' || duckMatch.action === 'TARGET_MATCH') && isFinal)
        ) {
          triggerPhysicalAction('duck', false, heardText, true);
          if (isFinal) rollingQueueRef.current?.markNewTurn();
        }
      } else {
        if (
          duckMatch.action === 'TARGET_MATCH' ||
          (duckMatch.totalWordCount > 0 && nextDuckSpoken >= duckMatch.totalWordCount)
        ) {
          triggerPhysicalAction('duck', true, heardText || chal.requiredPhrase, true);
          rollingQueueRef.current?.markNewTurn();
          return;
        }
        if (
          (focusVerdict === 'FOIL_HEARD' && isFinal) ||
          ((duckMatch.action === 'FOIL_SWAP' || jumpMatch.action === 'TARGET_MATCH') && isFinal)
        ) {
          triggerPhysicalAction('jump', false, heardText, true);
          if (isFinal) rollingQueueRef.current?.markNewTurn();
        }
      }
    },
    [triggerPhysicalAction],
  );

  const decodeRollingWavChunk = useCallback(
    async (wavBlob: Blob, isFinal: boolean): Promise<void> => {
      if (physicsRef.current.state !== 'running' || physicsRef.current.aiDemoMode) return;
      const chal = challengeRef.current;
      if (!chal || physicsRef.current.actionLockedForChallengeId === chal.id) return;
      if (
        !canRunnerAccessMicrophone({
          authToken: effectiveTokenRef.current,
          childId: childIdRef.current,
          consentActive: consentActiveRef.current,
          guestAdultMicConfirmed: guestAdultMicConfirmedRef.current,
          allowAdultTrial: allowAdultTrialRef.current,
        })
      ) {
        return;
      }
      const reqChallengeId = chal.id;

      physicsRef.current.asrInFlightCount += 1;
      try {
        const result = await scoreRunnerSpeechChunk({
          apiUrl,
          authToken: effectiveTokenRef.current,
          childId: childIdRef.current,
          consentActive: consentActiveRef.current,
          guestAdultMicConfirmed: guestAdultMicConfirmedRef.current,
          allowAdultTrial: allowAdultTrialRef.current,
          wavBlob,
          isFinal,
          requiredPhrase: chal.requiredPhrase,
          foilPhrase: chal.foilPhrase,
          fetchImpl,
        });

        if (result.blocked) return;
        if (result.authRequired) {
          setAuthRequiredNotice(true);
          setStatusNotice(
            'Vui lòng đăng nhập hồ sơ bé đã bật đồng thuận thu âm — bé vẫn có thể chạm Nhảy / Cúi hoặc Xem Chích Chạy Mẫu!',
          );
          return;
        }
        if (result.networkError) {
          if (isFinal && mountedRef.current) {
            setStatusNotice(
              'Kết nối nhận giọng đang chậm — bé vẫn có thể chạm Nhảy / Cúi hoặc đọc lại ở nhịp tới nhé!',
            );
          }
          return;
        }
        if (challengeRef.current.id !== reqChallengeId) return;
        const txt = result.rawTranscript;
        const hasPrefixHit =
          (typeof result.prefixSpokenCount === 'number' && result.prefixSpokenCount > 0) ||
          (typeof result.foilPrefixSpokenCount === 'number' && result.foilPrefixSpokenCount > 0);
        if (txt || hasPrefixHit || result.focusVerdict !== null) {
          evaluateIncomingSpeech(
            txt,
            [],
            isFinal,
            result.focusVerdict,
            result.prefixSpokenCount,
            result.foilPrefixSpokenCount,
          );
        }
      } finally {
        physicsRef.current.asrInFlightCount = Math.max(0, physicsRef.current.asrInFlightCount - 1);
      }
    },
    [apiUrl, evaluateIncomingSpeech, fetchImpl],
  );

  const stopMicAndStream = useCallback(() => {
    micOpenEpochRef.current += 1;
    openingMicRef.current = false;
    rollingQueueRef.current?.reset();
    if (scriptProcRef.current) {
      scriptProcRef.current.onaudioprocess = null;
      try {
        scriptProcRef.current.disconnect();
      } catch {
        // ignore
      }
      scriptProcRef.current = null;
    }
    if (zeroGainRef.current) {
      try {
        zeroGainRef.current.disconnect();
      } catch {
        // ignore
      }
      zeroGainRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach(t => t.stop());
      micStreamRef.current = null;
    }
    analyserRef.current = null;
    timeBufRef.current = null;
    detachAutoResumeRef.current?.();
    detachAutoResumeRef.current = null;
    if (audioCtxRef.current) {
      safeCloseAudioContext(audioCtxRef.current);
      audioCtxRef.current = null;
    }
    physicsRef.current.voicedHoldUntilMs = 0;
    physicsRef.current.asrInFlightCount = 0;
    setMicReady(false);
    latestMicLevelRef.current = 0;
    if (micDotRef.current) {
      micDotRef.current.style.transform = 'scale(1.00)';
    }
  }, []);

  const scheduleAiDemoForChallenge = useCallback(
    (chal: ActiveChallenge) => {
      clearAiDemoTimers();
      const p = physicsRef.current;
      p.aiDemoTriggeredForId = chal.id;
      p.aiDemoSpeaking = true;

      if (chal.modelAudio && typeof Audio !== 'undefined') {
        const resolved = apiUrl ? resolveMediaHref(apiUrl, chal.modelAudio) : chal.modelAudio;
        if (resolved) {
          sampleAudioRef.current?.pause();
          const aud = new Audio(resolved);
          const sampleRate = resolveRunnerSamplePlaybackRate(learnerProfileRef.current);
          aud.defaultPlaybackRate = sampleRate;
          aud.playbackRate = sampleRate;
          sampleAudioRef.current = aud;
          void aud.play().catch(() => {});
        }
      }

      const words = chal.requiredPhrase.trim().split(/\s+/).filter(Boolean);
      const totalWords = Math.max(1, words.length);
      const stepMs = reducedMotion ? 130 : 210;

      for (let wIdx = 1; wIdx <= totalWords; wIdx++) {
        const timer = setTimeout(() => {
          if (
            !physicsRef.current.aiDemoMode ||
            physicsRef.current.state !== 'running' ||
            challengeRef.current.id !== chal.id
          ) {
            return;
          }
          const prefixText = words.slice(0, wIdx).join(' ');
          setHeardTranscript(prefixText);
          if (chal.requiredAction === 'jump') {
            setJumpSpokenCount(wIdx);
          } else {
            setDuckSpokenCount(wIdx);
          }
          if (wIdx === totalWords) {
            physicsRef.current.aiDemoSpeaking = false;
            triggerPhysicalAction(chal.requiredAction, true, chal.requiredPhrase);
          }
        }, wIdx * stepMs);
        demoTimersRef.current.push(timer);
      }
    },
    [apiUrl, clearAiDemoTimers, reducedMotion, triggerPhysicalAction],
  );

  const startAiDemoRun = useCallback(() => {
    const p = physicsRef.current;
    clearAiDemoTimers();
    stopMicAndStream();

    p.aiDemoMode = true;
    p.aiDemoSpeaking = false;
    p.aiDemoTriggeredForId = 0;
    p.worldX = 0;
    const demoBaseSpeed = 185 * RUNNER_PACE_MULTIPLIER[arcadePaceRef.current];
    p.speed = demoBaseSpeed;
    p.targetSpeed = demoBaseSpeed;
    p.timeScale = 1;
    p.voicedHoldUntilMs = 0;
    p.asrInFlightCount = 0;
    p.graceShieldUsedMs = 0;
    p.hatY = 0;
    p.hatVy = 0;
    p.jumping = false;
    p.ducking = false;
    p.duckTimerMs = 0;
    p.bounceInvulnMs = 0;
    p.clears = 0;
    p.streak = 0;
    p.elapsedMs = 0;
    p.windTrail = [];
    p.particles = [];
    p.startedAtWallMs = Date.now();

    setAiDemoActive(true);
    setScoreClears(0);
    setStreakCount(0);
    setCountdownNum(null);
    setHeardTranscript('');
    spawnNextChallenge(true);

    p.state = 'running';
    setRunnerState('running');
    const shortFocusLabel =
      focusGroupRef.current === 'S_X'
        ? 'S / X'
        : focusGroupRef.current === 'TR_CH'
          ? 'TR / CH'
          : focusGroupRef.current === 'FINAL_CODA'
            ? 'âm cuối'
            : focusGroupRef.current === 'TONE'
              ? 'thanh điệu'
              : 'L / N';
    setStatusNotice(
      `Chim Chích đang chạy mẫu — tự hãm nhịp gió, sáng từng tiếng ${shortFocusLabel} và nhảy vượt chướng ngại!`,
    );
  }, [clearAiDemoTimers, spawnNextChallenge, stopMicAndStream]);

  const startTouchMicOffRun = useCallback(() => {
    const p = physicsRef.current;
    clearAiDemoTimers();
    stopMicAndStream();
    p.aiDemoMode = false;
    p.aiDemoSpeaking = false;
    setAiDemoActive(false);

    if (p.state === 'paused') {
      p.state = 'running';
      setRunnerState('running');
      setStatusNotice('Chế độ chạm màn hình (không bật micro) — chạm nút Nhảy hoặc Cúi theo thẻ sáng!');
      return;
    }

    p.worldX = 0;
    const baseSpeed = 185 * RUNNER_PACE_MULTIPLIER[arcadePaceRef.current];
    p.speed = baseSpeed;
    p.targetSpeed = baseSpeed;
    p.timeScale = 1;
    p.voicedHoldUntilMs = 0;
    p.asrInFlightCount = 0;
    p.graceShieldUsedMs = 0;
    p.hatY = 0;
    p.hatVy = 0;
    p.jumping = false;
    p.ducking = false;
    p.duckTimerMs = 0;
    p.bounceInvulnMs = 0;
    p.clears = 0;
    p.streak = 0;
    p.elapsedMs = 0;
    p.windTrail = [];
    p.particles = [];
    p.startedAtWallMs = Date.now();
    setScoreClears(0);
    setStreakCount(0);
    setCountdownNum(null);
    setHeardTranscript('');
    spawnNextChallenge(true);
    p.state = 'running';
    setRunnerState('running');
    setStatusNotice('Chế độ chạm màn hình (không bật micro) — chạm nút Nhảy hoặc Cúi theo thẻ sáng!');
  }, [clearAiDemoTimers, spawnNextChallenge, stopMicAndStream]);

  const openMicAndStartRun = useCallback(async () => {
    if (openingMicRef.current) return;
    const hasAuth = Boolean(effectiveTokenRef.current.trim());
    if (!hasAuth && consentActiveRef.current !== false && !guestAdultMicConfirmedRef.current) {
      guestAdultMicConfirmedRef.current = true;
    }
    const micPermitted = canRunnerAccessMicrophone({
      authToken: effectiveTokenRef.current,
      childId: childIdRef.current,
      consentActive: consentActiveRef.current,
      guestAdultMicConfirmed: guestAdultMicConfirmedRef.current,
      allowAdultTrial: allowAdultTrialRef.current,
    });
    if (!micPermitted) {
      startTouchMicOffRun();
      setStatusNotice(
        hasAuth
          ? 'Hồ sơ bé chưa bật đồng thuận thu âm micro — micro đang tắt, bé có thể chạm nút Nhảy / Cúi hoặc nhờ ba mẹ bật đồng thuận tại Góc Phụ huynh.'
          : 'Đang chạy ở chế độ chạm màn hình (micro tắt) — người lớn có thể bấm nút đồng ý dùng micro phía trên để bật giọng nói!',
      );
      return;
    }

    // Dòng đồng bộ số 1: gọi acquireIosSafeMicStream -> getUserMedia TRƯỚC mọi AudioContext, setState hay fetch!
    const needNewMicStream =
      typeof navigator !== 'undefined' &&
      typeof navigator.mediaDevices?.getUserMedia === 'function' &&
      !micStreamRef.current;
    const preOpenedMediaPromise = needNewMicStream
      ? acquireIosSafeMicStream({
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        })
      : null;

    if (!hasAuth && !guestAdultMicConfirmed) {
      setGuestAdultMicConfirmed(true);
    }

    const p = physicsRef.current;
    clearAiDemoTimers();
    sampleAudioRef.current?.pause();
    resumeSharedMediaAudioContext();
    p.aiDemoMode = false;
    p.aiDemoSpeaking = false;
    setAiDemoActive(false);

    if (hasAuth && childIdRef.current && ageBand === '7-8' && consentActiveRef.current && !localAssentGrantedRef.current) {
      setTimeout(() => {
        void ensureChild7To8Assent({
          apiUrl: apiUrl ?? '/v1',
          authToken: effectiveTokenRef.current,
          childId: childIdRef.current,
          ageBand: '7-8',
          consentActive: true,
          fetchImpl,
        }).then(granted => {
          if (granted) {
            localAssentGrantedRef.current = true;
            void onEnsureChildAssent?.();
          }
        });
      }, 0);
    }

    if (!rollingQueueRef.current) {
      rollingQueueRef.current = createZeroCloudRollingWaveQueue({
        rmsThreshold: 0.0085,
        partialIntervalMs: 230,
        minSpeechMsForPartial: 165,
        silenceHoldMs: 175,
        onDecodeJob: async job => {
          const wavBlob = encodeFloat32ChunksToWavBlob(job.chunks, job.sampleRate);
          if (wavBlob.size >= 512) {
            await decodeRollingWavChunk(wavBlob, job.isFinal);
          }
        },
      });
    }

    if (preOpenedMediaPromise) {
      openingMicRef.current = true;
      const myOpenEpoch = ++micOpenEpochRef.current;
      const gestureCtx = createUnlockedAudioContextInGesture();
      try {
        const media = await preOpenedMediaPromise;
        openingMicRef.current = false;
        if (!mountedRef.current || micOpenEpochRef.current !== myOpenEpoch) {
          safeCloseAudioContext(gestureCtx);
          stopMediaStreamTracks(media);
          return;
        }
        micStreamRef.current = media;
        const AudioCtx =
          window.AudioContext ??
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (gestureCtx || typeof AudioCtx === 'function') {
          const ctx = gestureCtx ?? new AudioCtx!();
          if (isAudioContextPausedOrInterrupted(ctx)) {
            await ensureAudioContextRunning(ctx);
          }
          if (!mountedRef.current || micOpenEpochRef.current !== myOpenEpoch) {
            stopMediaStreamTracks(media);
            if (micStreamRef.current === media) micStreamRef.current = null;
            safeCloseAudioContext(ctx);
            return;
          }
          detachAutoResumeRef.current?.();
          detachAutoResumeRef.current = attachIosInterruptionAutoResume(ctx);
          const src = ctx.createMediaStreamSource(media);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 512;
          src.connect(analyser);

          if (typeof ctx.createScriptProcessor === 'function' && typeof ctx.createGain === 'function') {
            const proc = ctx.createScriptProcessor(2048, 1, 1);
            const silent = ctx.createGain();
            silent.gain.value = 0;
            proc.onaudioprocess = ev => {
              if (physicsRef.current.state !== 'running' || physicsRef.current.aiDemoMode) return;
              const ch0 = ev.inputBuffer.getChannelData(0);
              const frameStat = rollingQueueRef.current?.acceptPcmFrame(ch0, ctx.sampleRate);
              if (frameStat?.voiced) {
                physicsRef.current.voicedHoldUntilMs = performance.now() + 300;
              }
            };
            src.connect(proc);
            proc.connect(silent);
            silent.connect(ctx.destination);
            scriptProcRef.current = proc;
            zeroGainRef.current = silent;
          }

          audioCtxRef.current = ctx;
          analyserRef.current = analyser;
          timeBufRef.current = new Float32Array(analyser.fftSize);
        }
        setMicReady(true);
      } catch {
        safeCloseAudioContext(gestureCtx);
        openingMicRef.current = false;
        if (!mountedRef.current) return;
        setStatusNotice(
          'Chưa mở được Micro — bé có thể bấm Xem Chích Chạy Mẫu hoặc phím Cách để xem nhịp vượt chướng ngại!',
        );
      }
    }

    rollingQueueRef.current?.markNewTurn();

    if (p.state === 'paused') {
      p.state = 'running';
      setRunnerState('running');
      setStatusNotice('Đang chạy trực tiếp — cất tiếng ngay khi thanh nhịp chuyển sang NÓI NGAY!');
      return;
    }

    runNonceRef.current = createGameRunNonce('run');
    creditedChallengeIdsRef.current.clear();
    p.challengeId = 0;
    p.worldX = 0;
    const liveBaseSpeed = 185 * RUNNER_PACE_MULTIPLIER[arcadePaceRef.current];
    p.speed = liveBaseSpeed;
    p.targetSpeed = liveBaseSpeed;
    p.timeScale = 1;
    p.voicedHoldUntilMs = 0;
    p.asrInFlightCount = 0;
    p.graceShieldUsedMs = 0;
    p.hatY = 0;
    p.hatVy = 0;
    p.jumping = false;
    p.ducking = false;
    p.duckTimerMs = 0;
    p.bounceInvulnMs = 0;
    p.clears = 0;
    p.streak = 0;
    p.elapsedMs = 0;
    p.windTrail = [];
    p.particles = [];
    p.startedAtWallMs = Date.now();
    setScoreClears(0);
    setStreakCount(0);
    setHeardTranscript('');
    spawnNextChallenge(true);

    p.countdownMs = reducedMotion ? 360 : 1500;
    p.state = 'countdown';
    setRunnerState('countdown');
    setCountdownNum(2);
    setStatusNotice('Sẵn sàng cất giọng rõ từng tiếng — Nón Lá tự hãm gió đón tiếng nói của bé!');
  }, [clearAiDemoTimers, decodeRollingWavChunk, reducedMotion, spawnNextChallenge, startTouchMicOffRun]);

  const pauseRun = useCallback(() => {
    const p = physicsRef.current;
    clearAiDemoTimers();
    if (p.state === 'running' || p.state === 'countdown') {
      p.state = 'paused';
      p.aiDemoMode = false;
      p.timeScale = 1;
      setAiDemoActive(false);
      setRunnerState('paused');
      setCountdownNum(null);
      sampleAudioRef.current?.pause();
      rollingQueueRef.current?.reset();
      setStatusNotice('Đã tạm dừng — bấm Tiếp tục chạy hoặc Xem Chích Chạy Mẫu khi sẵn sàng.');
    }
  }, [clearAiDemoTimers]);

  // 60 FPS Main Runner Physics, Voice Bullet-Time & 4-Obstacle Vietnamese Village Canvas Loop
  useEffect(() => {
    let rafId: number | null = null;
    let lastMs: number | null = null;
    let ariaThrottleMs = 0;

    const drawFrame = (ctx: CanvasRenderingContext2D) => {
      const p = physicsRef.current;
      const night = reducedMotion ? 0 : nightFactorAt(p.elapsedMs);
      const skyTop = mixRgb('#faf6ec', '#0f172a', night * 0.92);
      const skyBot = mixRgb('#eef5ee', '#1e293b', night * 0.92);

      const grad = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
      grad.addColorStop(0, skyTop);
      grad.addColorStop(1, skyBot);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

      // Sun / Crescent Moon & Stars
      if (night > 0.25) {
        ctx.save();
        ctx.globalAlpha = Math.min(1, night);
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(CANVAS_W - 88, 34, 13, 0, Math.PI * 2);
        ctx.fill();
        for (const [sx, sy] of [
          [64, 24],
          [168, 38],
          [286, 18],
          [412, 32],
          [532, 22],
        ] as const) {
          ctx.fillRect((sx - p.worldX * 0.03 + CANVAS_W * 20) % CANVAS_W, sy, 2.2, 2.2);
        }
        ctx.restore();
      } else {
        ctx.fillStyle = 'rgba(250, 204, 21, 0.35)';
        ctx.beginPath();
        ctx.arc(CANVAS_W - 92, 36, 18, 0, Math.PI * 2);
        ctx.fill();
      }

      // Parallax Vietnamese Shophouses & Village Roofs
      const houseScroll = p.worldX * 0.24;
      const housePalette = ['#e7dfd0', '#dce4db', '#ece0d1', '#d8e2dc'];
      const houseHeights = [54, 70, 48, 62];
      for (let blk = Math.floor(houseScroll / 112) - 1; blk * 112 - houseScroll < CANVAS_W + 112; blk++) {
        const hx = blk * 112 - houseScroll;
        const idx = ((blk % 4) + 4) % 4;
        const hh = houseHeights[idx]!;
        const base = GROUND_Y + 2;
        ctx.fillStyle = night > 0.5 ? mixRgb(housePalette[idx]!, '#263445', night * 0.78) : housePalette[idx]!;
        ctx.fillRect(hx + 8, base - hh, 88, hh);

        ctx.strokeStyle = night > 0.5 ? '#475569' : '#b8b2a2';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(hx + 3, base - hh);
        ctx.lineTo(hx + 52, base - hh - 10);
        ctx.lineTo(hx + 101, base - hh);
        ctx.stroke();

        ctx.fillStyle = night > 0.45 ? 'rgba(253, 224, 71, 0.62)' : '#c2cbc1';
        ctx.fillRect(hx + 22, base - hh + 14, 16, 18);
        ctx.fillRect(hx + 64, base - hh + 14, 16, 18);

        if (idx % 2 === 0) {
          ctx.fillStyle = '#d4a373';
          ctx.fillRect(hx + 10, base - 30, 84, 7);
          ctx.fillStyle = '#faedcd';
          for (let s = 0; s < 6; s++) {
            ctx.fillRect(hx + 13 + s * 14, base - 30, 7, 7);
          }
        }
      }

      // Background bamboo & village power lines
      const bgPoleShift = (p.worldX * 0.42) % 300;
      ctx.strokeStyle = night > 0.5 ? 'rgba(148, 163, 184, 0.35)' : 'rgba(120, 118, 104, 0.42)';
      ctx.lineWidth = 1.1;
      for (let px = -bgPoleShift - 20; px < CANVAS_W + 300; px += 300) {
        ctx.beginPath();
        ctx.moveTo(px, GROUND_Y + 2);
        ctx.lineTo(px, 28);
        ctx.moveTo(px - 12, 33);
        ctx.lineTo(px + 12, 33);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(px, 31);
        ctx.quadraticCurveTo(px + 150, 52, px + 300, 31);
        ctx.stroke();
      }

      // Ground sidewalk & dashed village road
      ctx.fillStyle = night > 0.5 ? '#334155' : '#dfd8c8';
      ctx.fillRect(0, GROUND_Y + 2, CANVAS_W, 11);
      ctx.fillStyle = night > 0.5 ? '#1e293b' : '#d6dad0';
      ctx.fillRect(0, GROUND_Y + 13, CANVAS_W, CANVAS_H - GROUND_Y - 13);

      const dashShift = p.worldX % 84;
      ctx.fillStyle = night > 0.5 ? '#64748b' : '#f8fafc';
      for (let dx = -dashShift; dx < CANVAS_W; dx += 84) {
        ctx.fillRect(dx, GROUND_Y + 29, 32, 3);
      }

      // Active Approaching Vietnamese Village Obstacle (4 Rotating Variants)
      const obstX = p.obstacleWorldX - p.worldX;
      if (obstX > -100 && obstX < CANVAS_W + 100) {
        drawVietnameseVillageObstacle(
          ctx,
          p.obstacleVariant,
          obstX,
          night,
          p.elapsedMs,
          reducedMotion,
        );
      }

      const hoverBob =
        !p.jumping && !p.ducking && p.state === 'running' && !reducedMotion
          ? Math.sin(p.elapsedMs * 0.014) * 2.2
          : 0;
      const hatCenterX = HAT_SCREEN_X + 24;
      const hatBaseY = GROUND_Y + p.hatY + hoverBob;

      // 60fps Golden Wind Ribbon & Combo Streak Badge on canvas when streak >= 2
      if (p.streak >= 2) {
        drawRunnerGoldenWindStreakCanvas(ctx, {
          streak: p.streak,
          windTrail: p.windTrail,
          hatCenterX,
          hatBaseY,
          ducking: p.ducking,
          elapsedMs: p.elapsedMs,
          reducedMotion,
        });
      }

      // Sparkle & Floating Leaf/Star Particles
      for (const pt of p.particles) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, pt.life);
        ctx.fillStyle = pt.color;
        if (pt.isStar) {
          drawCanvasStar(ctx, pt.x, pt.y, 4.4, 2);
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.ellipse(pt.x, pt.y, 3.8, 2.2, 0.35, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      // Anticipatory Voice Bullet-Time Cyan-Gold Wind-Focus Ring & Pill
      if (p.bulletTimeActive && p.state === 'running') {
        const ringY = hatBaseY - (p.ducking ? 8 : 15);
        const rotAngle = reducedMotion ? 0 : p.elapsedMs * 0.0045;
        ctx.save();
        const aura = ctx.createRadialGradient(hatCenterX, ringY, 8, hatCenterX, ringY, 46);
        aura.addColorStop(0, 'rgba(34, 211, 238, 0.24)');
        aura.addColorStop(0.65, 'rgba(250, 204, 21, 0.18)');
        aura.addColorStop(1, 'rgba(34, 211, 238, 0)');
        ctx.fillStyle = aura;
        ctx.beginPath();
        ctx.arc(hatCenterX, ringY, 46, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = '#06b6d4';
        ctx.lineWidth = 2.4;
        ctx.setLineDash([10, 6]);
        ctx.beginPath();
        ctx.arc(hatCenterX, ringY, 39, rotAngle, rotAngle + Math.PI * 1.65);
        ctx.stroke();

        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(hatCenterX, ringY, 34, -rotAngle, -rotAngle + Math.PI * 1.45);
        ctx.stroke();
        ctx.setLineDash([]);

        const pillW = 196;
        const pillH = 28;
        const pillX = Math.max(8, hatCenterX - pillW / 2 + 12);
        const pillY = Math.max(8, hatBaseY - 68);
        drawRoundedCanvasPill(ctx, pillX, pillY, pillW, pillH, 14);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = '#38bdf8';
        ctx.stroke();

        ctx.fillStyle = '#fef08a';
        ctx.font = '800 18px Nunito, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('ĐANG NGHE GIỌNG...', pillX + pillW / 2, pillY + pillH / 2 + 0.5);
        ctx.restore();
      }

      // Draw Running Nón Lá Hero
      const coneH = p.ducking ? 12 : 30;
      const coneHalfW = p.ducking ? 33 : 29;

      ctx.save();
      const shadowScale = Math.max(0.38, 1 + p.hatY / 150);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.14)';
      ctx.beginPath();
      ctx.ellipse(hatCenterX, GROUND_Y + 6, 24 * shadowScale, 3.5 * shadowScale, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.translate(hatCenterX, hatBaseY);
      if (p.jumping && !reducedMotion) {
        ctx.rotate(Math.max(-0.22, Math.min(0.22, p.hatVy * 0.00035)));
      }

      if (!p.ducking) {
        const stride = p.state === 'running' && !p.jumping ? Math.sin(p.elapsedMs * 0.024) * 6 : 0;
        ctx.fillStyle = '#d97706';
        ctx.beginPath();
        ctx.ellipse(-7 + stride, 3, 4.5, 2.6, 0, 0, Math.PI * 2);
        ctx.ellipse(7 - stride, 3, 4.5, 2.6, 0, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.lineWidth = 1.8;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = '#422006';
      ctx.fillStyle = '#c29b57';
      ctx.beginPath();
      ctx.ellipse(0, 0, coneHalfW, 4.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      const hatGrad = ctx.createLinearGradient(-coneHalfW, -coneH, coneHalfW, 2);
      hatGrad.addColorStop(0, '#fef3c7');
      hatGrad.addColorStop(0.6, p.bounceInvulnMs > 0 ? '#fed7aa' : '#e9c87b');
      hatGrad.addColorStop(1, '#c29b57');
      ctx.fillStyle = hatGrad;
      ctx.beginPath();
      ctx.moveTo(-coneHalfW, 0);
      ctx.lineTo(0, -coneH);
      ctx.lineTo(coneHalfW, 0);
      ctx.quadraticCurveTo(0, 5.5, -coneHalfW, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.lineWidth = 0.85;
      ctx.strokeStyle = 'rgba(120, 53, 15, 0.34)';
      for (const ribX of [-19, -9, 0, 9, 19]) {
        ctx.beginPath();
        ctx.moveTo(0, -coneH + 1);
        ctx.quadraticCurveTo(ribX * 0.38, -coneH * 0.44, ribX, 1.8);
        ctx.stroke();
      }

      ctx.fillStyle = '#292524';
      ctx.strokeStyle = '#292524';
      ctx.lineWidth = 1.5;
      if (p.ducking) {
        ctx.beginPath();
        ctx.moveTo(-8, -2);
        ctx.lineTo(-3, -2);
        ctx.moveTo(3, -2);
        ctx.lineTo(8, -2);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.arc(-6, -5, 1.8, 0, Math.PI * 2);
        ctx.arc(6, -5, 1.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(-3, -1.5);
        ctx.quadraticCurveTo(0, 1.8, 3.5, -1.5);
        ctx.stroke();
      }
      ctx.restore();
    };

    const step = (now: number) => {
      const dtMs = lastMs === null ? 0 : Math.min(48, Math.max(0, now - lastMs));
      lastMs = now;
      const dtSec = dtMs / 1000;
      const p = physicsRef.current;

      if (analyserRef.current && timeBufRef.current) {
        analyserRef.current.getFloatTimeDomainData(timeBufRef.current);
        let sq = 0;
        const buf = timeBufRef.current;
        for (let i = 0; i < buf.length; i++) {
          const v = buf[i] ?? 0;
          sq += v * v;
        }
        const rms = Math.sqrt(sq / buf.length);
        if (rms >= 0.0095 && p.state === 'running' && !p.aiDemoMode) {
          p.voicedHoldUntilMs = Math.max(p.voicedHoldUntilMs, now + 300);
        }
        const nextMicLevel = Math.min(1, rms * 11);
        latestMicLevelRef.current = nextMicLevel;
        if (micDotRef.current) {
          micDotRef.current.style.transform = `scale(${(1 + nextMicLevel * 0.45).toFixed(2)})`;
        }
      }

      if (p.state === 'countdown') {
        p.countdownMs = Math.max(0, p.countdownMs - dtMs);
        const nextCeil = p.countdownMs > 0 ? Math.ceil(p.countdownMs / 750) : 0;
        setCountdownNum(prev => (prev === nextCeil ? prev : nextCeil));
        if (p.countdownMs <= 0) {
          p.state = 'running';
          setRunnerState('running');
          setCountdownNum(null);
          setStatusNotice('Nón Lá đang chạy — cất tiếng ngay khi thanh nhịp mở NÓI NGAY!');
        }
      } else if (p.state === 'running') {
        p.elapsedMs += dtMs;
        p.speed += (p.targetSpeed - p.speed) * Math.min(1, dtSec * 3.5);

        const chal = challengeRef.current;
        const preObstScreenX = p.obstacleWorldX - p.worldX;
        const distToObst = preObstScreenX - (HAT_SCREEN_X + 20);
        const isUncleared = !p.obstacleCleared && p.actionLockedForChallengeId !== chal.id;

        // Live Auto-Play AI Demo trigger when obstacle enters timeToContact <= 1.65s
        if (
          p.aiDemoMode &&
          isUncleared &&
          p.aiDemoTriggeredForId !== chal.id &&
          distToObst / Math.max(140, p.speed) <= 1.65
        ) {
          scheduleAiDemoForChallenge(chal);
        }

        // Anticipatory Voice Bullet-Time (0.42x) + ASR In-Flight Grace Shield (0.08x up to 750ms)
        const voiceOrAsrActive =
          now < p.voicedHoldUntilMs || p.asrInFlightCount > 0 || p.aiDemoSpeaking;
        const inBulletWindow =
          isUncleared && distToObst > 14 && distToObst < 360 && voiceOrAsrActive;

        let desiredScale = 1;
        if (inBulletWindow) {
          if (distToObst <= 54 && p.asrInFlightCount > 0 && p.graceShieldUsedMs < 750) {
            desiredScale = 0.08;
            p.graceShieldUsedMs += dtMs;
          } else {
            desiredScale = 0.42;
          }
        }
        p.bulletTimeActive = inBulletWindow;
        p.timeScale += (desiredScale - p.timeScale) * Math.min(1, dtSec * 14);

        const scrollDx = p.speed * p.timeScale * dtSec;
        p.worldX += scrollDx;

        // Update 20-point Golden-Emerald Wind Trail
        for (const tp of p.windTrail) {
          tp.x -= scrollDx;
        }
        const trailHeadY = GROUND_Y + p.hatY - (p.ducking ? 6 : 14);
        p.windTrail.push({ x: HAT_SCREEN_X + 14, y: trailHeadY });
        if (p.windTrail.length > 20) {
          p.windTrail.shift();
        }
        if (p.streak >= 2 && !reducedMotion && Math.random() < dtSec * 11) {
          p.particles.push({
            x: HAT_SCREEN_X + 8,
            y: trailHeadY + (Math.random() - 0.5) * 14,
            vx: -70 - Math.random() * 55,
            vy: (Math.random() - 0.5) * 32,
            life: 0.85,
            color: p.streak >= 3 ? '#facc15' : '#10b981',
            isStar: p.streak >= 3 && Math.random() > 0.45,
          });
        }

        if (p.bounceInvulnMs > 0) {
          p.bounceInvulnMs = Math.max(0, p.bounceInvulnMs - dtMs);
        }

        if (p.duckTimerMs > 0) {
          p.duckTimerMs = Math.max(0, p.duckTimerMs - dtMs);
          if (p.duckTimerMs === 0) {
            p.ducking = false;
          }
        }

        if (p.jumping) {
          p.hatY += p.hatVy * dtSec;
          p.hatVy += GRAVITY * dtSec;
          if (p.hatY >= 0) {
            p.hatY = 0;
            p.hatVy = 0;
            p.jumping = false;
          }
        }

        for (let i = p.particles.length - 1; i >= 0; i--) {
          const pt = p.particles[i]!;
          pt.x += pt.vx * dtSec;
          pt.y += pt.vy * dtSec;
          pt.life -= dtSec * 1.85;
          if (pt.life <= 0) {
            p.particles.splice(i, 1);
          }
        }

        const obstScreenX = p.obstacleWorldX - p.worldX;
        const hatLeft = HAT_SCREEN_X + 6;
        const hatRight = HAT_SCREEN_X + 42;

        // Collision check across 4 Vietnamese village obstacles
        if (!p.obstacleCleared && p.bounceInvulnMs <= 0) {
          let collided = false;
          if (p.obstacleKind === 'pole') {
            const poleLeft = p.obstacleVariant === 'ganh_hang_rong' ? obstScreenX + 5 : obstScreenX + 8;
            const poleRight =
              p.obstacleVariant === 'ganh_hang_rong' ? obstScreenX + 28 : obstScreenX + 22;
            const clearHeight = p.obstacleVariant === 'ganh_hang_rong' ? -30 : -34;
            if (hatRight > poleLeft && hatLeft < poleRight && p.hatY > clearHeight) {
              collided = true;
            }
          } else {
            const archLeft = obstScreenX + 20;
            const archRight = obstScreenX + 42;
            if (hatRight > archLeft && hatLeft < archRight && !p.ducking) {
              collided = true;
            }
          }

          if (collided) {
            p.streak = 0;
            p.windTrail = [];
            setStreakCount(0);

            if (playPolicyRef.current === 'endless_streak' && !p.aiDemoMode) {
              p.state = 'crashed';
              p.timeScale = 1;
              p.bulletTimeActive = false;
              p.best = Math.max(p.best, p.clears);
              setBestClears(p.best);
              setRunnerState('crashed');
              setCueState('bounced');
              setStatusNotice(
                `Chạm chướng ngại ở mốc ${p.clears} nhịp — bấm Chạy lại ngay để lập kỷ lục mới với "${challengeRef.current.requiredPhrase}"!`,
              );
            } else {
              // Child-safe bounce & instant runway retry
              p.retriesOnCurrent += 1;
              p.bounceInvulnMs = 450;
              p.graceShieldUsedMs = 0;
              if (p.retriesOnCurrent >= 2) {
                p.clears += 1;
                p.best = Math.max(p.best, p.clears);
                setScoreClears(p.clears);
                setBestClears(p.best);
                const nextPairLabel =
                  focusGroupRef.current === 'S_X'
                    ? 'S / X'
                    : focusGroupRef.current === 'TR_CH'
                      ? 'TR / CH'
                      : focusGroupRef.current === 'FINAL_CODA'
                        ? 'âm cuối'
                        : focusGroupRef.current === 'TONE'
                          ? 'thanh điệu'
                          : 'L / N';
                setStatusNotice(
                  `Nỗ lực rất đáng khen! Mình lướt sang thử thách ${nextPairLabel} tiếp theo nhé!`,
                );
                spawnNextChallenge(false);
              } else {
                p.obstacleWorldX = p.worldX + HAT_SCREEN_X + Math.max(400, p.speed * 2.05);
                p.actionLockedForChallengeId = 0;
                p.foilAttemptedForChallengeId = 0;
                p.aiDemoTriggeredForId = 0;
                setCueState('bounced');
                setJumpSpokenCount(0);
                setDuckSpokenCount(0);
                rollingQueueRef.current?.markNewTurn();
                setStatusNotice(
                  `Nảy nhẹ trước chướng ngại — mình nói rõ "${challengeRef.current.requiredPhrase}" nhé!`,
                );
              }
            }
          }
        }

        // Obstacle cleared check -> auto-advance immediately with zero pause
        const obstWidth = p.obstacleKind === 'wire' ? 56 : 30;
        if (!p.obstacleCleared && obstScreenX + obstWidth < HAT_SCREEN_X - 4) {
          p.obstacleCleared = true;
          p.clears += 1;
          if (p.retriesOnCurrent === 0 && p.foilAttemptedForChallengeId !== chal.id) {
            p.streak += 1;
          } else {
            p.streak = 1;
          }
          p.best = Math.max(p.best, p.clears);
          setScoreClears(p.clears);
          setBestClears(p.best);
          setStreakCount(p.streak);
          spawnNextChallenge(false);
        }

        const dist = Math.max(0, obstScreenX - (HAT_SCREEN_X + 34));
        const timeToContact = dist / Math.max(140, p.speed);
        const ratio = Math.max(0, Math.min(1, timeToContact / Math.max(0.8, chal.totalLeadSec)));
        latestTimingRatioRef.current = ratio;
        if (timingFillRef.current) {
          timingFillRef.current.style.transform = `scaleX(${ratio.toFixed(3)})`;
        }
        if (now - ariaThrottleMs >= 250) {
          ariaThrottleMs = now;
          timingTrackRef.current?.setAttribute(
            'aria-valuenow',
            String(Math.round(ratio * 100)),
          );
        }

        let nextCue: 'wait' | 'speak' | 'matched' | 'swapped' | null = null;
        if (p.actionLockedForChallengeId === chal.id) {
          nextCue = 'matched';
        } else if (p.foilAttemptedForChallengeId === chal.id) {
          nextCue = 'swapped';
        } else if (timeToContact <= 2.35 && timeToContact > 0.03) {
          nextCue = 'speak';
        } else if (timeToContact > 2.35) {
          nextCue = 'wait';
        }
        if (nextCue !== null) {
          const resolvedCue = nextCue;
          setCueState(prev => (prev === resolvedCue ? prev : resolvedCue));
        }
      }

      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (ctx) {
        drawFrame(ctx);
      }
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, [reducedMotion, scheduleAiDemoForChallenge, spawnNextChallenge]);

  useEffect(() => {
    mountedRef.current = true;
    const onVis = () => {
      if (document.hidden) {
        pauseRun();
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      mountedRef.current = false;
      document.removeEventListener('visibilitychange', onVis);
      clearAiDemoTimers();
      rollingQueueRef.current?.destroy();
      rollingQueueRef.current = null;
      stopMicAndStream();
      sampleAudioRef.current?.pause();
    };
  }, [clearAiDemoTimers, pauseRun, stopMicAndStream]);

  useEffect(() => {
    if (userChangedPaceRef.current) return;
    const nextPace: RunnerArcadePace = initialPace ?? (ageBand === '7-8' ? 'adventure' : 'warm');
    arcadePaceRef.current = nextPace;
    setArcadePace(nextPace);
    const p = physicsRef.current;
    const nextTarget = Math.min(310, 185 + p.clears * 6.5) * RUNNER_PACE_MULTIPLIER[nextPace];
    p.targetSpeed = nextTarget;
    if (p.state === 'ready' || p.state === 'paused') {
      p.speed = nextTarget;
    }
  }, [ageBand, initialPace]);

  const handleTogglePace = useCallback(() => {
    userChangedPaceRef.current = true;
    const nextPace: RunnerArcadePace = arcadePaceRef.current === 'warm' ? 'adventure' : 'warm';
    arcadePaceRef.current = nextPace;
    setArcadePace(nextPace);
    const p = physicsRef.current;
    const nextTarget = Math.min(310, 185 + p.clears * 6.5) * RUNNER_PACE_MULTIPLIER[nextPace];
    p.targetSpeed = nextTarget;
    if (p.state === 'ready' || p.state === 'paused') {
      p.speed = nextTarget;
    }
    setStatusNotice(
      nextPace === 'warm'
        ? 'Đã bật Nhịp Ấm Áp (0,8×) — gió làng êm dịu cho bé 4–5 tuổi dễ đón tiếng!'
        : 'Đã bật Nhịp Phiêu Lưu (1,0×) — gió làng sôi động cho bé 6–8 tuổi lướt nhanh!',
    );
  }, []);

  useEffect(() => {
    if (
      !canRunnerAccessMicrophone({
        authToken,
        childId,
        consentActive,
        guestAdultMicConfirmed,
        allowAdultTrial,
      })
    ) {
      stopMicAndStream();
    }
  }, [allowAdultTrial, authToken, childId, consentActive, guestAdultMicConfirmed, stopMicAndStream]);

  const focusPairsKey = (focusPhonemePairs ?? []).join(',');
  useEffect(() => {
    const nextGroup = resolveRunnerFocusGroup({
      initialFocusGroup,
      pairFocus,
      focusPhonemePairs,
      learnerProfile,
    });
    setFocusGroup(nextGroup);
    focusGroupRef.current = nextGroup;
  }, [focusPairsKey, focusPhonemePairs, initialFocusGroup, learnerProfile, pairFocus]);

  const handleSelectFocusGroup = useCallback(
    (nextGroup: RunnerFocusGroup) => {
      focusGroupRef.current = nextGroup;
      setFocusGroup(nextGroup);
      physicsRef.current.deckCursor = 0;
      const starter = getRunnerCuratedDeck(nextGroup)[0] ?? LN_RUNNER_CURATED_PHRASES[0]!;
      const foil = deriveRunnerMinimalFoil(starter.text, nextGroup, starter.contrastPhrase);
      const rawThumb = resolveRunnerPhraseThumbnail(starter.text, starter.promptImage);
      const resolvedThumb =
        apiUrl && rawThumb.startsWith('/')
          ? resolveMediaHref(apiUrl, rawThumb) || rawThumb
          : rawThumb;
      const nextChal: ActiveChallenge = {
        id: physicsRef.current.challengeId + 1,
        kind: 'pole',
        variant: 'coc_tre',
        jumpPhrase: starter.text,
        duckPhrase: foil,
        requiredAction: 'jump',
        requiredPhrase: starter.text,
        foilPhrase: foil,
        modelAudio: starter.modelAudio ?? null,
        thumbSrc: resolvedThumb,
        totalLeadSec: 2.8,
        exerciseId: starter.exerciseId,
      };
      physicsRef.current.challengeId = nextChal.id;
      if (physicsRef.current.state === 'ready' || physicsRef.current.state === 'paused') {
        physicsRef.current.obstacleKind = 'pole';
        physicsRef.current.obstacleVariant = 'coc_tre';
        challengeRef.current = nextChal;
        setChallenge(nextChal);
        setJumpSpokenCount(0);
        setDuckSpokenCount(0);
      }
      const opt = RUNNER_FOCUS_GROUP_OPTIONS.find(o => o.id === nextGroup);
      if (opt) {
        setStatusNotice(`Đã chọn bộ từ ${opt.label} — ${opt.mouthTipVi}`);
      }
    },
    [apiUrl],
  );

  const handleTouchAction = useCallback(
    (action: 'jump' | 'duck') => {
      if (physicsRef.current.state !== 'running') {
        startTouchMicOffRun();
        setTimeout(() => {
          triggerPhysicalAction(action, challengeRef.current.requiredAction === action, undefined, false);
        }, 20);
        return;
      }
      triggerPhysicalAction(action, challengeRef.current.requiredAction === action, undefined, false);
    },
    [startTouchMicOffRun, triggerPhysicalAction],
  );

  const handlePlaySample = useCallback(() => {
    const rawHref = challenge.modelAudio;
    if (rawHref && typeof Audio !== 'undefined') {
      const resolved = apiUrl ? resolveMediaHref(apiUrl, rawHref) : rawHref;
      if (resolved) {
        sampleAudioRef.current?.pause();
        const aud = new Audio(resolved);
        const sampleRate = resolveRunnerSamplePlaybackRate(learnerProfileRef.current);
        aud.defaultPlaybackRate = sampleRate;
        aud.playbackRate = sampleRate;
        sampleAudioRef.current = aud;
        void aud.play().catch(() => {});
        return;
      }
    }
    const groupMeta = RUNNER_FOCUS_GROUP_OPTIONS.find(g => g.id === focusGroup);
    setStatusNotice(
      `Gợi ý khẩu hình "${challenge.requiredPhrase}": ${
        groupMeta?.mouthTipVi ??
        'chữ L bật nhẹ đầu lưỡi ra miệng, chữ N chạm lợi rung nhẹ cánh mũi.'
      }`,
    );
  }, [apiUrl, challenge.modelAudio, challenge.requiredPhrase, focusGroup]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onKey = (ev: KeyboardEvent) => {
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
      if (ev.code === 'KeyM') {
        ev.preventDefault();
        handlePlaySample();
        return;
      }
      if (ev.code === 'KeyP' || ev.code === 'Escape') {
        if (physicsRef.current.state === 'running' || physicsRef.current.state === 'countdown') {
          ev.preventDefault();
          pauseRun();
        }
        return;
      }
      if (physicsRef.current.state !== 'running') return;
      if (ev.code === 'Space' || ev.code === 'ArrowUp') {
        ev.preventDefault();
        const isReq = challengeRef.current.requiredAction === 'jump';
        triggerPhysicalAction('jump', isReq);
      } else if (ev.code === 'ArrowDown') {
        ev.preventDefault();
        const isReq = challengeRef.current.requiredAction === 'duck';
        triggerPhysicalAction('duck', isReq);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handlePlaySample, pauseRun, triggerPhysicalAction]);

  const focusUiCopy =
    focusGroup === 'S_X'
      ? {
          swappedBadge: 'ĐẢO NHỊP S / X',
          idleGuide: 'Gần tới chướng ngại gió tự chậm lại chờ bé nói rõ cặp S / X',
          countdownSub: 'Mở micro sẵn sàng đọc rõ cặp S / X',
          difficultyAria: 'Độ khó cụm từ S và X',
          canvasAria: 'Khung trò chơi Nón Lá Nói và Nhảy vượt chướng ngại vật cặp âm S và X',
        }
      : focusGroup === 'TR_CH'
        ? {
            swappedBadge: 'ĐẢO NHỊP TR / CH',
            idleGuide: 'Gần tới chướng ngại gió tự chậm lại chờ bé nói rõ cặp TR / CH',
            countdownSub: 'Mở micro sẵn sàng đọc rõ cặp TR / CH',
            difficultyAria: 'Độ khó cụm từ TR và CH',
            canvasAria: 'Khung trò chơi Nón Lá Nói và Nhảy vượt chướng ngại vật cặp âm TR và CH',
          }
        : focusGroup === 'FINAL_CODA'
          ? {
              swappedBadge: 'ĐẢO NHỊP ÂM CUỐI',
              idleGuide: 'Gần tới chướng ngại gió tự chậm lại chờ bé khép rõ âm cuối',
              countdownSub: 'Mở micro sẵn sàng khép gọn âm cuối',
              difficultyAria: 'Độ khó cụm từ luyện âm cuối',
              canvasAria: 'Khung trò chơi Nón Lá Nói và Nhảy vượt chướng ngại vật luyện âm cuối',
            }
          : focusGroup === 'TONE'
            ? {
                swappedBadge: 'ĐẢO NHỊP THANH ĐIỆU',
                idleGuide: 'Gần tới chướng ngại gió tự chậm lại chờ bé giữ rõ dấu thanh',
                countdownSub: 'Mở micro sẵn sàng đọc rõ dấu thanh',
                difficultyAria: 'Độ khó cụm từ luyện thanh điệu',
                canvasAria: 'Khung trò chơi Nón Lá Nói và Nhảy vượt chướng ngại vật luyện thanh điệu',
              }
            : {
                swappedBadge: 'ĐẢO NHỊP L / N',
                idleGuide: 'Gần tới chướng ngại gió tự chậm lại chờ bé nói (L xanh · N cam)',
                countdownSub: 'Mở micro sẵn sàng đọc rõ cặp L / N',
                difficultyAria: 'Độ khó cụm từ L và N',
                canvasAria: 'Khung trò chơi Nón Lá Nói và Nhảy vượt chướng ngại vật cặp âm L và N',
              };

  const cueBadgeLabel =
    cueState === 'speak'
      ? 'NÓI NGAY!'
      : cueState === 'matched'
        ? 'ĐÃ VƯỢT!'
        : cueState === 'swapped'
          ? focusUiCopy.swappedBadge
          : cueState === 'bounced'
            ? 'NẢY NHẸ · THỬ LẠI'
            : 'Đón nhịp...';

  const jumpCardClass =
    challenge.requiredAction === 'jump'
      ? 'nlr-command-box nlr-command-required'
      : 'nlr-command-box nlr-command-foil';
  const duckCardClass =
    challenge.requiredAction === 'duck'
      ? 'nlr-command-box nlr-command-required'
      : 'nlr-command-box nlr-command-foil';
  const aiDemoBtnClass = aiDemoActive
    ? 'secondary nlr-mini-btn nlr-ai-demo-btn nlr-ai-demo-active'
    : 'secondary nlr-mini-btn nlr-ai-demo-btn';
  const micDotClass =
    micReady || aiDemoActive ? 'nlr-mic-dot nlr-mic-live' : 'nlr-mic-dot';

  return (
    <section
      className="nlr-arcade-shell"
      data-testid="nonla-runner-arcade"
      data-state={runnerState}
      data-pace={arcadePace}
      data-required={challenge.requiredAction}
      data-cue={cueState}
      data-focus-group={focusGroup}
      data-reduced-motion={reducedMotion ? 'reduce' : 'no-preference'}
      aria-label="Nón Lá Nói và Nhảy vượt chướng ngại vật luyện phát âm tiếng Việt"
    >
      <div className="nlr-topbar">
        <div className="nlr-brand-group">
          <span className="nlr-eyebrow">
            <PopIcon name="rocket" size={14} />
            <span>
              {RUNNER_FOCUS_GROUP_OPTIONS.find(g => g.id === focusGroup)?.pairLabelVi ??
                'Nhịp làng L / N'}{' '}
              · Cất giọng vượt chướng ngại
            </span>
          </span>
          <h1 className="nlr-title">Nón Lá · Nói &amp; Nhảy Vượt Phố Làng</h1>
        </div>

        <div className="nlr-hud-pills">
          <button
            type="button"
            className={
              arcadePace === 'warm'
                ? 'nlr-pace-toggle nlr-pace-warm'
                : 'nlr-pace-toggle nlr-pace-adventure'
            }
            aria-pressed={arcadePace === 'warm'}
            data-pace={arcadePace}
            data-testid="nonla-arcade.pace-toggle"
            onClick={handleTogglePace}
          >
            <PopIcon name={arcadePace === 'warm' ? 'turtle' : 'rocket'} size={15} />
            <span>
              {arcadePace === 'warm' ? 'Nhịp Ấm Áp · 0,8×' : 'Nhịp Phiêu Lưu · 1,0×'}
            </span>
          </button>
          <span className="nlr-score-pill" data-testid="nonla-runner.score">
            <PopIcon name="star" size={16} />
            <span>{`Đã vượt: ${scoreClears} lượt`}</span>
          </span>
          {streakCount >= 2 ? (
            <span className="nlr-streak-pill" data-testid="nonla-runner.streak">
              <PopIcon name="sparkles" size={15} />
              <span>{formatRunnerStreakBadge(streakCount)}</span>
            </span>
          ) : null}
          {bestClears > 0 ? (
            <span className="nlr-best-pill">
              <span>{`Chuỗi cao nhất: ${bestClears} lượt`}</span>
            </span>
          ) : null}
          {onSwitchToListeningL0 ? (
            <button
              type="button"
              className="secondary nlr-mini-btn"
              onClick={() => {
                pauseRun();
                onSwitchToListeningL0();
              }}
              data-testid="nonla-runner.switch-l0"
            >
              <PopIcon name="headphones" size={15} />
              <span>Đôi tai Nón Lá</span>
            </button>
          ) : null}
          {onFinishSession ? (
            <button
              type="button"
              className="secondary nlr-mini-btn"
              onClick={() => {
                const snap = buildTelemetrySnapshot();
                clearAiDemoTimers();
                stopMicAndStream();
                onFinishSession(snap);
              }}
              data-testid="nonla-runner.finish-save"
            >
              <PopIcon name="check" size={15} />
              <span>Lưu buổi chơi</span>
            </button>
          ) : null}
          {onExit ? (
            <button
              type="button"
              className="secondary nlr-mini-btn"
              onClick={() => {
                const snap = buildTelemetrySnapshot();
                clearAiDemoTimers();
                stopMicAndStream();
                onExit(snap);
              }}
              data-testid="nonla-runner.exit"
            >
              <PopIcon name="close" size={15} />
              <span>Thoát</span>
            </button>
          ) : null}
        </div>
      </div>

      <div
        className="nlr-focus-bar"
        role="group"
        aria-label="Chọn nhóm âm luyện nhảy vượt cọc"
        data-testid="nonla-runner.focus-groups"
      >
        {RUNNER_FOCUS_GROUP_OPTIONS.map(opt => {
          const active = focusGroup === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              className={active ? 'nlr-chip active' : 'nlr-chip'}
              aria-pressed={active}
              onClick={() => handleSelectFocusGroup(opt.id)}
              data-testid={`nonla-runner.focus-${opt.id}`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {!(authToken && authToken.trim()) && consentActive !== false && !guestAdultMicConfirmed ? (
        <div
          className="nlr-consent-banner"
          role="status"
          data-testid="nonla-runner.guest-mic-consent"
        >
          <span>
            Chế độ khách đang dùng nút chạm Nhảy / Cúi (micro tắt). Người lớn xác nhận một lần trong
            phiên để mở micro thử giọng.
          </span>
          <button
            type="button"
            className="secondary nlr-mini-btn"
            data-testid="nonla-runner.guest-mic-consent-btn"
            onClick={() => {
              guestAdultMicConfirmedRef.current = true;
              setGuestAdultMicConfirmed(true);
              setStatusNotice(
                'Đã xác nhận người lớn đồng ý dùng micro trong phiên này — bấm Bắt đầu Nói & Nhảy để mở micro!',
              );
            }}
          >
            <PopIcon name="shield" size={16} />
            <span>Tôi là người lớn và đồng ý cho bé dùng micro</span>
          </button>
        </div>
      ) : null}

      {/* Collapsible Mode & Wave Controls (closed by default, saving 68px vertical height) */}
      <details className="nlr-settings-disclosure">
        <summary className="nlr-settings-summary">
          <PopIcon name="sliders" size={15} />
          <span>Tuỳ chỉnh độ khó &amp; chế độ (2–4 tiếng)</span>
        </summary>
        <div className="nlr-mode-bar">
          <div className="nlr-pill-group" role="group" aria-label="Chế độ va chạm">
            <button
              type="button"
              className={playPolicy === 'practice_bounce' ? 'nlr-chip active' : 'nlr-chip'}
              aria-pressed={playPolicy === 'practice_bounce'}
              onClick={() => setPlayPolicy('practice_bounce')}
            >
              Luyện êm (Nảy nhẹ)
            </button>
            <button
              type="button"
              className={playPolicy === 'endless_streak' ? 'nlr-chip active' : 'nlr-chip'}
              aria-pressed={playPolicy === 'endless_streak'}
              onClick={() => setPlayPolicy('endless_streak')}
            >
              Đua kỷ lục liên hoàn
            </button>
          </div>

          <div className="nlr-pill-group" role="group" aria-label={focusUiCopy.difficultyAria}>
            {(
              [
                ['auto', 'Tăng tốc tự động'],
                ['easy', '2 tiếng ngắn'],
                ['medium', '3 tiếng vừa'],
                ['hard', '4 tiếng liền mạch'],
              ] as const
            ).map(([val, lbl]) => (
              <button
                key={val}
                type="button"
                className={waveFilter === val ? 'nlr-chip active' : 'nlr-chip'}
                aria-pressed={waveFilter === val}
                onClick={() => setWaveFilter(val)}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>
      </details>

      {/* 60 FPS Side-Scrolling Street & Village Canvas */}
      <div className="nlr-canvas-stage">
        <canvas
          ref={canvasRef}
          width={CANVAS_W}
          height={CANVAS_H}
          className="nlr-runner-canvas"
          role="img"
          aria-label={focusUiCopy.canvasAria}
          data-testid="nonla-runner.canvas"
        />
        {countdownNum !== null ? (
          <div className="nlr-countdown-overlay" role="status">
            <strong>{countdownNum === 0 ? 'CHẠY!' : countdownNum}</strong>
            <span>{focusUiCopy.countdownSub}</span>
          </div>
        ) : null}
      </div>

      {/* Dual L/N Command Prompts: NHẢY QUA CỌC vs CÚI LƯỚT DÂY */}
      <div className="nlr-prompts-card">
        <div className="nlr-prompt-heading">
          <span className="nlr-required-pill" data-action={challenge.requiredAction}>
            <PopIcon
              name={challenge.requiredAction === 'jump' ? 'rocket' : 'compass'}
              size={15}
            />
            <span>{formatObstaclePromptCue(challenge.variant)}</span>
          </span>
          <span className="nlr-cue-badge" data-testid="nonla-runner.cue">
            {cueBadgeLabel}
          </span>
        </div>

        <div className="nlr-prompt-grid">
          <div className={jumpCardClass} data-testid="nonla-runner.jump-card">
            <div className="nlr-card-top-row">
              {challenge.requiredAction === 'jump' && challenge.thumbSrc ? (
                <img
                  src={challenge.thumbSrc}
                  alt=""
                  width={38}
                  height={38}
                  className="nlr-card-thumb"
                />
              ) : null}
              <span className="nlr-command-tag nlr-tag-jump">
                <PopIcon name="rocket" size={14} />
                <span>
                  {challenge.variant === 'ganh_hang_rong' ? 'NHẢY QUA GÁNH' : 'NHẢY QUA CỌC'}
                </span>
              </span>
            </div>
            <p className="nlr-phrase-text" data-testid="nonla-runner.jump-phrase">
              {renderColoredLnPhrase(challenge.jumpPhrase, jumpSpokenCount)}
            </p>
            <button
              type="button"
              className="nlr-touch-btn nlr-touch-jump"
              onClick={() => handleTouchAction('jump')}
              data-testid="nonla-runner.touch-jump"
            >
              <PopIcon name="arrow-up" size={16} />
              <span>Chạm Nhảy</span>
            </button>
          </div>

          <div className={duckCardClass} data-testid="nonla-runner.duck-card">
            <div className="nlr-card-top-row">
              {challenge.requiredAction === 'duck' && challenge.thumbSrc ? (
                <img
                  src={challenge.thumbSrc}
                  alt=""
                  width={38}
                  height={38}
                  className="nlr-card-thumb"
                />
              ) : null}
              <span className="nlr-command-tag nlr-tag-duck">
                <PopIcon name="compass" size={14} />
                <span>
                  {challenge.variant === 'cong_lang' ? 'CÚI QUA CỔNG' : 'CÚI LƯỚT DÂY'}
                </span>
              </span>
            </div>
            <p className="nlr-phrase-text" data-testid="nonla-runner.duck-phrase">
              {renderColoredLnPhrase(challenge.duckPhrase, duckSpokenCount)}
            </p>
            <button
              type="button"
              className="nlr-touch-btn nlr-touch-duck"
              onClick={() => handleTouchAction('duck')}
              data-testid="nonla-runner.touch-duck"
            >
              <PopIcon name="chevron-down" size={16} />
              <span>Chạm Cúi</span>
            </button>
          </div>
        </div>

        {/* Shrinking Time-To-Contact Progress Track */}
        <div
          ref={timingTrackRef}
          className="nlr-timing-track"
          role="progressbar"
          aria-label="Thời gian còn lại trước khi chạm chướng ngại"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(latestTimingRatioRef.current * 100)}
        >
          <span
            ref={timingFillRef}
            className="nlr-timing-fill"
            style={{ transform: `scaleX(${latestTimingRatioRef.current.toFixed(3)})` }}
          />
        </div>
      </div>

      {/* Live Speech Strip + Action Controls + Sample Run */}
      <div className="nlr-controls-dock">
        <div className="nlr-heard-box" data-testid="nonla-runner.heard">
          <span
            ref={micDotRef}
            className={micDotClass}
            style={{ transform: `scale(${(1 + latestMicLevelRef.current * 0.45).toFixed(2)})` }}
            aria-hidden="true"
          />
          <div className="nlr-heard-copy">
            <strong>
              {aiDemoActive
                ? `Chim Chích đang đọc mẫu nhịp “${challenge.requiredPhrase}”...`
                : heardTranscript
                  ? 'Chim Chích đang đón từng tiếng của bé — cố lên nào!'
                  : micReady
                    ? 'Micro đang lắng nghe từng tiếng của bé...'
                    : focusUiCopy.idleGuide}
            </strong>
            <small role="status" aria-live="polite">
              {statusNotice}
              {authRequiredNotice && !authToken ? (
                <>
                  {' '}
                  <Link
                    href="/phu-huynh"
                    className="secondary nlr-mini-btn"
                    data-testid="nonla-runner.login-link"
                  >
                    <span>Đăng nhập ngay</span>
                  </Link>
                </>
              ) : null}
            </small>
          </div>
        </div>

        <div className="nlr-action-buttons">
          {(runnerState === 'running' || runnerState === 'countdown') && !aiDemoActive ? (
            <button
              type="button"
              className="secondary nlr-primary-btn"
              onClick={pauseRun}
              data-testid="nonla-runner.pause-btn"
            >
              <PopIcon name="pause" size={18} />
              <span>Tạm dừng</span>
            </button>
          ) : (
            <button
              type="button"
              className="pop-btn-primary nlr-primary-btn"
              onClick={() => void openMicAndStartRun()}
              data-testid="nonla-runner.start-btn"
            >
              <PopIcon name="play" size={18} />
              <span>
                {runnerState === 'crashed'
                  ? 'Chạy lại ngay'
                  : runnerState === 'paused'
                    ? 'Tiếp tục chạy'
                    : 'Bắt đầu Nói & Nhảy'}
              </span>
            </button>
          )}

          <button
            type="button"
            className={aiDemoBtnClass}
            onClick={() => {
              if (aiDemoActive && runnerState === 'running') {
                pauseRun();
                return;
              }
              startAiDemoRun();
            }}
            data-testid="nonla-runner.ai-demo-btn"
          >
            <PopIcon name={aiDemoActive ? 'pause' : 'sparkles'} size={16} />
            <span>{aiDemoActive ? 'Dừng Chích Chạy Mẫu' : 'Xem Chích Chạy Mẫu'}</span>
          </button>

          <button
            type="button"
            className="secondary nlr-mini-btn"
            onClick={handlePlaySample}
            data-testid="nonla-runner.sample-btn"
          >
            <PopIcon name="volume" size={16} />
            <span>Nghe gợi ý</span>
          </button>
        </div>
      </div>
    </section>
  );
}
