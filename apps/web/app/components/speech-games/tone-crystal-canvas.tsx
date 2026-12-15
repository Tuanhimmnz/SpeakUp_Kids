'use client';

import React, { useEffect, useMemo, useRef } from 'react';
import {
  analyzeVietnameseText,
  type GameActionEffect,
  type GameVoiceTurnOutcomeValue,
  type VietnameseTone,
} from '@speakup/contracts';
import { PopIcon } from '../../_ui/icons';

export interface ToneCrystalCanvasProps {
  targetText: string;
  hideTargetText: boolean;
  normalizedEnergy: number;
  pitchHz: number | null;
  isSpeaking: boolean;
  paused: boolean;
  reducedMotion: boolean;
  effect: GameActionEffect;
  lastOutcome?: GameVoiceTurnOutcomeValue | null;
  celebrationSeq: number;
}

const TONE_DISPLAY_META: Readonly<
  Record<VietnameseTone, { label: string; contourDesc: string; color: string }>
> = {
  ngang: {
    label: 'Thanh Ngang',
    contourDesc: 'Bay ngang cao vừa êm ái',
    color: '#38bdf8',
  },
  huyền: {
    label: 'Thanh Huyền',
    contourDesc: 'Lướt thoai thoải trầm dần',
    color: '#a78bfa',
  },
  sắc: {
    label: 'Thanh Sắc',
    contourDesc: 'Vút chéo lên cao sáng rõ',
    color: '#facc15',
  },
  hỏi: {
    label: 'Thanh Hỏi',
    contourDesc: 'Võng trầm nhẹ rồi nâng lên',
    color: '#34d399',
  },
  ngã: {
    label: 'Thanh Ngã',
    contourDesc: 'Nhịp ngắt giữa rồi vút cao',
    color: '#fb7185',
  },
  nặng: {
    label: 'Thanh Nặng',
    contourDesc: 'Hạ nhanh gọn về nốt trầm',
    color: '#fb923c',
  },
};

/**
 * Computes authentic Vietnamese F0 normalized height (0 = low ~110Hz, 1 = high ~340Hz)
 * for a single tone over progress u in [0, 1].
 */
export function evaluateSingleToneHeight(tone: VietnameseTone, uRaw: number): number {
  const u = Math.max(0, Math.min(1, uRaw));
  switch (tone) {
    case 'ngang':
      return 0.66 + Math.sin(u * Math.PI) * 0.02;
    case 'huyền':
      return 0.62 - 0.34 * u;
    case 'sắc':
      return 0.44 + 0.46 * Math.pow(u, 1.32);
    case 'hỏi': {
      const dip = 0.56 - 0.36 * Math.sin(Math.PI * Math.min(1, u * 1.12));
      const tailRise = u > 0.62 ? ((u - 0.62) / 0.38) * 0.24 : 0;
      return Math.max(0.16, Math.min(0.88, dip + tailRise));
    }
    case 'ngã': {
      if (u < 0.42) {
        return 0.54 - 0.13 * Math.sin((u / 0.42) * Math.PI);
      }
      const riseU = (u - 0.42) / 0.58;
      return 0.46 + 0.46 * Math.pow(riseU, 0.92);
    }
    case 'nặng':
      return Math.max(0.14, 0.50 - 0.36 * Math.min(1, u * 1.45));
  }
}

export const MIN_SEMITONE_OFFSET = -6;
export const MAX_SEMITONE_OFFSET = 7;
export const RAIL_NORM_MIN = 0.15;
export const RAIL_NORM_MAX = 0.92;

/**
 * Computes session-adaptive speaker median F0 across valid voiced frames (85..520 Hz).
 */
export function computeSpeakerMedianHz(voicedFramesHz: readonly number[]): number | null {
  const valid = voicedFramesHz.filter(f => Number.isFinite(f) && f >= 85 && f <= 520);
  if (valid.length === 0) return null;
  const sorted = [...valid].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  if (sorted.length % 2 === 1) {
    return sorted[mid]!;
  }
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * Speaker-adaptive semitone normalization:
 *   semitoneOffset = 12 * Math.log2(pitchHz / speakerMedianHz)
 * Maps [-6, +7] semitones smoothly onto the vertical crystal guide rail [0.15, 0.92]
 * so both a 360 Hz 5-year-old child and a 125 Hz parent align naturally on the 6 tones.
 */
export function mapPitchToSemitoneRailHeight(
  pitchHz: number,
  speakerMedianHz: number
): { semitoneOffset: number; heightNorm: number } {
  const finiteMedian = Number.isFinite(speakerMedianHz) ? speakerMedianHz : 220;
  const finitePitch = Number.isFinite(pitchHz) ? pitchHz : finiteMedian;
  const safePitch = Math.max(85, Math.min(520, finitePitch));
  const safeMedian = Math.max(85, Math.min(520, finiteMedian));
  const semitoneOffset = 12 * Math.log2(safePitch / safeMedian);
  const clampedSemitone = Math.max(
    MIN_SEMITONE_OFFSET,
    Math.min(MAX_SEMITONE_OFFSET, semitoneOffset)
  );
  const unit =
    (clampedSemitone - MIN_SEMITONE_OFFSET) / (MAX_SEMITONE_OFFSET - MIN_SEMITONE_OFFSET);
  const heightNorm = RAIL_NORM_MIN + unit * (RAIL_NORM_MAX - RAIL_NORM_MIN);
  return {
    semitoneOffset: Math.round(semitoneOffset * 100) / 100,
    heightNorm: Math.round(heightNorm * 1000) / 1000,
  };
}

/**
 * Evaluates multi-syllable tone rail contour across global progress t in [0, 1].
 */
export function sampleVietnameseToneContour(
  tones: readonly VietnameseTone[],
  tRaw: number
): number {
  const activeTones: readonly VietnameseTone[] = tones.length > 0 ? tones : ['ngang'];
  const t = Math.max(0, Math.min(1, tRaw));
  const count = activeTones.length;
  const scaled = Math.min(count - 1e-6, t * count);
  const segIndex = Math.max(0, Math.floor(scaled));
  const localU = scaled - segIndex;
  const tone = activeTones[segIndex] ?? 'ngang';
  return evaluateSingleToneHeight(tone, localU);
}

export interface TargetMelodyRibbonPoint {
  readonly u: number;
  readonly x: number;
  readonly y: number;
  readonly heightNorm: number;
}

export interface TargetMelodyRibbonSegment {
  readonly index: number;
  readonly tone: VietnameseTone;
  readonly toneLabel: string;
  readonly contourDesc: string;
  readonly color: string;
  readonly startX: number;
  readonly endX: number;
  readonly points: readonly TargetMelodyRibbonPoint[];
  readonly hasGlottalBreakMarker: boolean;
  readonly glottalBreakPoint: { readonly x: number; readonly y: number } | null;
  readonly hasLowGlottalDropAnchor: boolean;
  readonly lowGlottalDropPoint: { readonly x: number; readonly y: number } | null;
}

export function buildTargetMelodyGuideRibbon(params: {
  readonly tones: readonly VietnameseTone[];
  readonly railLeft: number;
  readonly railRight: number;
  readonly topY: number;
  readonly bottomY: number;
  readonly samplesPerSegment?: number;
}): readonly TargetMelodyRibbonSegment[] {
  const activeTones: readonly VietnameseTone[] =
    params.tones.length > 0 ? params.tones : ['ngang'];
  const count = activeTones.length;
  const railSpan = Math.max(1, params.railRight - params.railLeft);
  const segSpan = railSpan / count;
  const heightSpan = Math.max(1, params.bottomY - params.topY);
  const samples = Math.max(8, Math.min(64, Math.floor(params.samplesPerSegment ?? 24)));
  const toY = (normH: number): number =>
    params.bottomY - Math.max(0.08, Math.min(0.95, normH)) * heightSpan;

  return activeTones.map((tone, segIndex) => {
    const meta = TONE_DISPLAY_META[tone];
    const startX = params.railLeft + segIndex * segSpan;
    const endX = startX + segSpan;
    const points: TargetMelodyRibbonPoint[] = [];
    for (let step = 0; step <= samples; step += 1) {
      const localU = step / samples;
      const heightNorm = evaluateSingleToneHeight(tone, localU);
      points.push({
        u: localU,
        x: startX + localU * segSpan,
        y: toY(heightNorm),
        heightNorm,
      });
    }

    const hasGlottalBreakMarker = tone === 'ngã';
    const glottalBreakPoint = hasGlottalBreakMarker
      ? {
          x: startX + 0.42 * segSpan,
          y: toY(evaluateSingleToneHeight('ngã', 0.42)),
        }
      : null;

    const hasLowGlottalDropAnchor = tone === 'nặng';
    const lowGlottalDropPoint = hasLowGlottalDropAnchor
      ? {
          x: startX + 0.88 * segSpan,
          y: toY(evaluateSingleToneHeight('nặng', 0.88)),
        }
      : null;

    return {
      index: segIndex,
      tone,
      toneLabel: meta.label,
      contourDesc: meta.contourDesc,
      color: meta.color,
      startX,
      endX,
      points,
      hasGlottalBreakMarker,
      glottalBreakPoint,
      hasLowGlottalDropAnchor,
      lowGlottalDropPoint,
    };
  });
}

export function buildTargetMelodySvgPath(
  tones: readonly VietnameseTone[],
  width = 68,
  height = 18
): string {
  const padX = 3;
  const padY = 3;
  const innerW = Math.max(8, width - padX * 2);
  const innerH = Math.max(6, height - padY * 2);
  const steps = 20;
  const cmds: string[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const u = i / steps;
    const normH = sampleVietnameseToneContour(tones, u);
    const clamped = Math.max(0.12, Math.min(0.94, normH));
    const x = Math.round((padX + u * innerW) * 10) / 10;
    const y = Math.round((padY + (1 - (clamped - 0.12) / 0.82) * innerH) * 10) / 10;
    cmds.push(`${i === 0 ? 'M' : 'L'} ${x} ${y}`);
  }
  return cmds.join(' ');
}

export function renderTargetMelodyGuideRibbon(
  ctx: CanvasRenderingContext2D,
  segments: readonly TargetMelodyRibbonSegment[],
  options: { readonly reducedMotion: boolean; readonly paused: boolean; readonly tick: number }
): void {
  if (segments.length === 0) return;
  const staticMode = options.reducedMotion || options.paused;

  for (const seg of segments) {
    if (seg.points.length < 2) continue;
    const traceSegment = () => {
      ctx.beginPath();
      seg.points.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
    };

    // 1. Subtle translucent outer melody comfort ribbon
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.strokeStyle = seg.color;
    ctx.lineWidth = 18;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    traceSegment();
    ctx.stroke();
    ctx.restore();

    // 2. Soft inner luminous core rail
    ctx.save();
    ctx.globalAlpha = 0.26;
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.82)';
    ctx.lineWidth = 9.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    traceSegment();
    ctx.stroke();
    ctx.restore();

    // 3. Canonical Northern tone contour centerline (static when reducedMotion is active)
    ctx.save();
    ctx.strokeStyle = seg.color;
    ctx.lineWidth = 4.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (!staticMode) {
      ctx.setLineDash([10, 6]);
      ctx.lineDashOffset = -((options.tick * 0.45) % 16);
    } else {
      ctx.setLineDash([]);
    }
    traceSegment();
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineDashOffset = 0;
    ctx.restore();

    // 4. Directional pitch-flow chevron near upper-third of segment
    const arrowIdx = Math.min(seg.points.length - 2, Math.max(1, Math.floor(seg.points.length * 0.76)));
    const pPrev = seg.points[arrowIdx - 1];
    const pTip = seg.points[arrowIdx + 1];
    if (pPrev && pTip) {
      const angle = Math.atan2(pTip.y - pPrev.y, pTip.x - pPrev.x);
      ctx.save();
      ctx.translate(pTip.x, pTip.y);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(-6, -4.5);
      ctx.lineTo(1.5, 0);
      ctx.lineTo(-6, 4.5);
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.restore();
    }

    // 5. Canonical Northern tone landmarks (zero digits / zero text)
    if (seg.glottalBreakPoint) {
      const gx = seg.glottalBreakPoint.x;
      const gy = seg.glottalBreakPoint.y;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(gx, gy - 6.5);
      ctx.lineTo(gx + 6.5, gy);
      ctx.lineTo(gx, gy + 6.5);
      ctx.lineTo(gx - 6.5, gy);
      ctx.closePath();
      ctx.fillStyle = '#fff1f2';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = seg.color;
      ctx.stroke();
      ctx.restore();
    }

    if (seg.lowGlottalDropPoint) {
      const nx = seg.lowGlottalDropPoint.x;
      const ny = seg.lowGlottalDropPoint.y;
      ctx.save();
      ctx.beginPath();
      ctx.arc(nx, ny, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = seg.color;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#fff7ed';
      ctx.stroke();
      ctx.restore();
    }
  }
}

interface PitchTrailPoint {
  progress: number;
  heightNorm: number;
}

interface CrystalBurstSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  alpha: number;
  color: string;
}

function drawRoundedBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

export interface SyllableBoundaryGuideParams {
  guideStartX: number;
  guideWidth: number;
  pillTopY: number;
  lineTopY: number;
  lineBottomY: number;
  expectedSyllables: readonly string[];
  hideTargetText: boolean;
}

export function renderSyllableBoundaryGuides(
  ctx: CanvasRenderingContext2D,
  params: SyllableBoundaryGuideParams
): void {
  const {
    guideStartX,
    guideWidth,
    pillTopY,
    lineTopY,
    lineBottomY,
    expectedSyllables,
    hideTargetText,
  } = params;

  if (expectedSyllables.length < 2) return;
  const count = expectedSyllables.length;

  ctx.save();
  // Vertical dashed syllable-boundary guide line(s) (midpoint guideStartX + guideWidth * 0.5 for 2 syllables)
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.42)';
  ctx.lineWidth = 1.6;
  ctx.setLineDash([5, 5]);
  for (let k = 1; k < count; k++) {
    const boundaryX = guideStartX + guideWidth * (k / count);
    ctx.beginPath();
    ctx.moveTo(boundaryX, lineTopY);
    ctx.lineTo(boundaryX, lineBottomY);
    ctx.stroke();
  }
  ctx.setLineDash([]);

  // High-contrast syllable pill badges at the top of each segment
  ctx.font = '700 12.5px Nunito, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const ordinalSyllableWords = ['đầu', 'hai', 'ba', 'tư', 'năm', 'sáu'] as const;
  for (let idx = 0; idx < count; idx++) {
    const syl = expectedSyllables[idx] ?? '';
    const beatWord = ordinalSyllableWords[idx] ?? 'tiếp';
    const label = hideTargetText ? `Tiếng ${beatWord}` : syl;
    const centerX = guideStartX + guideWidth * ((idx + 0.5) / count);
    const pillW = Math.max(76, Math.min(148, label.length * 7.8 + 24));
    const pillH = 22;
    drawRoundedBadge(ctx, centerX - pillW / 2, pillTopY, pillW, pillH, 11);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.fill();
    ctx.lineWidth = 1.25;
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.45)';
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.fillText(label, centerX, pillTopY + pillH / 2 + 0.5);
  }
  ctx.restore();
}

export interface CrystalMedallionParams {
  headX: number;
  headY: number;
  isSpeaking: boolean;
  palette: { primary: string };
  activeMascot: CanvasImageSource | null;
  mascotReady: boolean;
}

export function renderCrystalMedallion(
  ctx: CanvasRenderingContext2D,
  params: CrystalMedallionParams
): void {
  const { headX, headY, isSpeaking, palette, activeMascot, mascotReady } = params;
  const medallionY = headY - 24;

  ctx.save();
  // Ribbon-head crystal anchor dot connecting to the floating medallion
  ctx.fillStyle = palette.primary;
  ctx.beginPath();
  ctx.arc(headX, headY, 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();

  // Outer bioluminescent palette.primary halo around medallion
  const haloRadius = isSpeaking ? 30 : 25;
  const haloGrad = ctx.createRadialGradient(headX, medallionY, 12, headX, medallionY, haloRadius);
  haloGrad.addColorStop(0, palette.primary);
  haloGrad.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.save();
  ctx.globalAlpha = isSpeaking ? 0.62 : 0.46;
  ctx.fillStyle = haloGrad;
  ctx.beginPath();
  ctx.arc(headX, medallionY, haloRadius, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  ctx.beginPath();
  ctx.arc(headX, medallionY, 21.2, 0, Math.PI * 2);
  ctx.lineWidth = 3;
  ctx.strokeStyle = palette.primary;
  ctx.stroke();

  // Medallion backdrop & circular clip (radius 19, 42x42 centered so zero studio square corners show)
  ctx.beginPath();
  ctx.arc(headX, medallionY, 19, 0, Math.PI * 2);
  ctx.fillStyle = '#0f172a';
  ctx.fill();

  if (activeMascot && mascotReady) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(headX, medallionY, 19, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(activeMascot, headX - 21, medallionY - 21, 42, 42);
    ctx.restore();
  } else {
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.arc(headX, medallionY, 11, 0, Math.PI * 2);
    ctx.fill();
  }

  // Crisp #ffffff inner ring
  ctx.beginPath();
  ctx.arc(headX, medallionY, 19, 0, Math.PI * 2);
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();

  ctx.restore();
}

function drawPitchAxisKidIcon(
  ctx: CanvasRenderingContext2D,
  kind: 'sun' | 'cloud' | 'ripple',
  cx: number,
  cy: number
): void {
  ctx.save();
  if (kind === 'sun') {
    // Warm Golden Sun (High Pitch)
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    for (let i = 0; i < 8; i++) {
      const ang = (Math.PI * 2 * i) / 8;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * 10.5, cy + Math.sin(ang) * 10.5);
      ctx.lineTo(cx + Math.cos(ang) * 14.5, cy + Math.sin(ang) * 14.5);
      ctx.stroke();
    }
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(cx, cy, 7.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#fef9c3';
    ctx.stroke();
  } else if (kind === 'cloud') {
    // Soft Sky Cloud (Mid Pitch)
    ctx.fillStyle = '#e0f2fe';
    ctx.beginPath();
    ctx.arc(cx - 6.5, cy + 2, 5.8, 0, Math.PI * 2);
    ctx.arc(cx, cy - 2, 7.4, 0, Math.PI * 2);
    ctx.arc(cx + 7, cy + 2, 5.5, 0, Math.PI * 2);
    ctx.fill();
    drawRoundedBadge(ctx, cx - 12, cy + 1, 24.5, 7, 3.5);
    ctx.fill();
  } else {
    // Calm Aqua Water Ripple & Dewdrop (Low Pitch)
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.88)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(cx, cy + 4, 13.5, 4.2, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(cx, cy + 4, 7.5, 2.2, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 9);
    ctx.quadraticCurveTo(cx + 5.5, cy - 2, cx, cy + 2.5);
    ctx.quadraticCurveTo(cx - 5.5, cy - 2, cx, cy - 9);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawStarDewOrb(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  energyRemainingRatio: number,
  lockedOnVoice: boolean,
  tick: number
): void {
  ctx.save();
  const haloR = lockedOnVoice ? 26 : 21;
  const glow = ctx.createRadialGradient(x, y, 3, x, y, haloR);
  glow.addColorStop(0, lockedOnVoice ? 'rgba(253, 224, 71, 0.92)' : 'rgba(125, 211, 252, 0.88)');
  glow.addColorStop(0.55, lockedOnVoice ? 'rgba(52, 211, 153, 0.48)' : 'rgba(56, 189, 248, 0.36)');
  glow.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, haloR, 0, Math.PI * 2);
  ctx.fill();

  // Gentle 6.5s Giọt Sương Sao energy ring (freezes decay when speaking)
  const clampedRatio = Math.max(0.12, Math.min(1, energyRemainingRatio));
  ctx.strokeStyle = lockedOnVoice ? '#fde047' : '#7dd3fc';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(
    x,
    y,
    14.5,
    -Math.PI / 2,
    -Math.PI / 2 + Math.PI * 2 * (lockedOnVoice ? 1 : clampedRatio)
  );
  ctx.stroke();

  if (lockedOnVoice) {
    const spin = tick * 0.06;
    ctx.strokeStyle = 'rgba(253, 224, 71, 0.85)';
    ctx.lineWidth = 1.8;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.arc(x, y, 19, spin, spin + Math.PI * 1.6);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Luminous Dewdrop & Inner Star Core
  ctx.fillStyle = lockedOnVoice ? '#fef08a' : '#bae6fd';
  ctx.beginPath();
  ctx.moveTo(x, y - 9.5);
  ctx.quadraticCurveTo(x + 7.5, y - 1, x, y + 8);
  ctx.quadraticCurveTo(x - 7.5, y - 1, x, y - 9.5);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();

  ctx.fillStyle = '#facc15';
  ctx.beginPath();
  ctx.arc(x, y + 0.5, 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawCrystalDiamond(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  collected: boolean,
  accentColor: string
): void {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx, cy - size * 1.25);
  ctx.lineTo(cx + size, cy);
  ctx.lineTo(cx, cy + size * 1.25);
  ctx.lineTo(cx - size, cy);
  ctx.closePath();
  ctx.fillStyle = collected ? '#fde047' : accentColor;
  ctx.fill();
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(cx - size * 0.45, cy - size * 0.25);
  ctx.lineTo(cx, cy - size * 0.8);
  ctx.lineTo(cx + size * 0.45, cy - size * 0.25);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
}

export function ToneCrystalCanvas({
  targetText,
  hideTargetText,
  normalizedEnergy,
  pitchHz,
  isSpeaking,
  paused,
  reducedMotion,
  effect,
  lastOutcome,
  celebrationSeq,
}: ToneCrystalCanvasProps) {
  const analysis = useMemo(() => analyzeVietnameseText(targetText), [targetText]);
  const detectedTones: readonly VietnameseTone[] =
    analysis.tones.length > 0 ? analysis.tones : ['ngang'];
  const expectedSyllables: readonly string[] = useMemo(
    () =>
      analysis.syllables.length > 0
        ? analysis.syllables.map(s => s.normalized)
        : targetText
            .trim()
            .split(/\s+/)
            .filter(Boolean),
    [analysis.syllables, targetText]
  );
  const primaryTone = detectedTones[0] ?? 'ngang';
  const primaryMeta = TONE_DISPLAY_META[primaryTone];
  const palette = useMemo(() => ({ primary: primaryMeta.color }), [primaryMeta.color]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bgImgRef = useRef<HTMLImageElement | null>(null);
  const chichIdleRef = useRef<HTMLImageElement | null>(null);
  const chichListenRef = useRef<HTMLImageElement | null>(null);
  const chichCelebrateRef = useRef<HTMLImageElement | null>(null);

  const trailRef = useRef<PitchTrailPoint[]>([]);
  const riderProgressRef = useRef<number>(0);
  const dewOrbCycleSecRef = useRef<number>(0);
  const sparksRef = useRef<CrystalBurstSpark[]>([]);
  const speakerVoicedHzRef = useRef<number[]>([]);
  const speakerMedianHzRef = useRef<number | null>(null);
  const prevTargetRef = useRef<string>(targetText);
  const prevCelebRef = useRef<number>(celebrationSeq);

  const liveRef = useRef({
    detectedTones,
    expectedSyllables,
    hideTargetText,
    primaryMeta,
    palette,
    normalizedEnergy,
    pitchHz,
    isSpeaking,
    paused,
    reducedMotion,
    effect,
    lastOutcome,
  });
  liveRef.current = {
    detectedTones,
    expectedSyllables,
    hideTargetText,
    primaryMeta,
    palette,
    normalizedEnergy,
    pitchHz,
    isSpeaking,
    paused,
    reducedMotion,
    effect,
    lastOutcome,
  };

  if (prevTargetRef.current !== targetText) {
    prevTargetRef.current = targetText;
    trailRef.current = [];
    riderProgressRef.current = 0;
    dewOrbCycleSecRef.current = 0;
  }

  const [assetsLoadedSeq, setAssetsLoadedSeq] = React.useState(0);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof Image === 'undefined') return;
    let mounted = true;
    const load = (src: string, ref: React.MutableRefObject<HTMLImageElement | null>) => {
      const img = new Image();
      img.decoding = 'async';
      img.src = src;
      img.onload = () => {
        ref.current = img;
        if (mounted) setAssetsLoadedSeq(s => s + 1);
      };
    };
    load('/assets/4d/game-g2-crystal-garden-4d.png', bgImgRef);
    load('/assets/4d/mascot-chich-idle-4d.png', chichIdleRef);
    load('/assets/4d/mascot-chich-listen-4d.png', chichListenRef);
    load('/assets/4d/mascot-chich-celebrate-4d.png', chichCelebrateRef);
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (celebrationSeq !== prevCelebRef.current) {
      prevCelebRef.current = celebrationSeq;
      if (celebrationSeq > 0) {
        riderProgressRef.current = 1;
        const burst: CrystalBurstSpark[] = [];
        const count = reducedMotion ? 8 : 28;
        for (let i = 0; i < count; i++) {
          const angle = (Math.PI * 2 * i) / count;
          burst.push({
            x: 160 + (i % 7) * 95,
            y: 120 + ((i * 19) % 70),
            vx: Math.cos(angle) * 2.6,
            vy: Math.sin(angle) * 2.6 - 0.6,
            alpha: 1,
            color: i % 2 === 0 ? '#fde047' : '#6ee7b7',
          });
        }
        sparksRef.current = burst;
      }
    }
  }, [celebrationSeq, reducedMotion]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof canvas.getContext !== 'function') return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId: number | null = null;
    let tick = 0;
    let lastFrameMs: number | null = null;

    const render = (nowMs?: number) => {
      const p = liveRef.current;
      const w = canvas.width;
      const h = canvas.height;
      tick += 1;
      const now = nowMs ?? (typeof performance !== 'undefined' ? performance.now() : Date.now());
      const dtSec =
        lastFrameMs === null ? 0 : Math.min(0.05, Math.max(0, (now - lastFrameMs) / 1000));
      lastFrameMs = now;

      ctx.clearRect(0, 0, w, h);
      const bg = bgImgRef.current;
      if (bg && bg.complete && bg.naturalWidth > 0) {
        ctx.drawImage(bg, 0, 0, w, h);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.34)';
        ctx.fillRect(0, 0, w, h);
      } else {
        const grad = ctx.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, '#1e1b4b');
        grad.addColorStop(0.5, '#155e75');
        grad.addColorStop(1, '#0f766e');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
      }

      const railLeft = 104;
      const railRight = w - 56;
      const railSpan = railRight - railLeft;
      const guideStartX = railLeft;
      const guideWidth = railSpan;
      const topY = 46;
      const bottomY = h - 38;
      const heightSpan = bottomY - topY;
      const toCanvasY = (normH: number) => bottomY - Math.max(0.08, Math.min(0.95, normH)) * heightSpan;

      // Kid-Friendly Vector Pitch Axis Icons (Sun / Cloud / Water Ripple — zero technical text!)
      ctx.save();
      const pitchAxisIcons: ReadonlyArray<{ norm: number; kind: 'sun' | 'cloud' | 'ripple' }> = [
        { norm: 0.88, kind: 'sun' },
        { norm: 0.56, kind: 'cloud' },
        { norm: 0.2, kind: 'ripple' },
      ];
      for (const lv of pitchAxisIcons) {
        const ly = toCanvasY(lv.norm);
        ctx.strokeStyle = 'rgba(226, 232, 240, 0.22)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 6]);
        ctx.beginPath();
        ctx.moveTo(railLeft - 12, ly);
        ctx.lineTo(railRight + 8, ly);
        ctx.stroke();
        ctx.setLineDash([]);
        drawPitchAxisKidIcon(ctx, lv.kind, 48, ly);
      }
      ctx.restore();

      // 0. Multi-syllable dashed boundary guide & pill badges when expectedSyllables.length >= 2
      renderSyllableBoundaryGuides(ctx, {
        guideStartX,
        guideWidth,
        pillTopY: 10,
        lineTopY: 36,
        lineBottomY: bottomY + 14,
        expectedSyllables: p.expectedSyllables,
        hideTargetText: p.hideTargetText,
      });

      // 1. Draw 6-Tone Canonical Target Melody Guide Ribbon (Dải giai điệu mẫu 6 thanh)
      const melodySegments = buildTargetMelodyGuideRibbon({
        tones: p.detectedTones,
        railLeft,
        railRight,
        topY,
        bottomY,
      });
      renderTargetMelodyGuideRibbon(ctx, melodySegments, {
        reducedMotion: p.reducedMotion,
        paused: p.paused,
        tick,
      });

      // Giọt Sương Sao 6.5s gentle energy cycle (0 loss/game-over; freezes decay & locks onto comet while speaking!)
      const dewCycleDurationSec = 6.5;
      if (!p.paused && !p.reducedMotion && !p.isSpeaking && p.effect === 'NONE') {
        dewOrbCycleSecRef.current = (dewOrbCycleSecRef.current + dtSec) % dewCycleDurationSec;
      }

      // 2. Update Real-Time Child Pitch Ribbon when Speaking (Speaker-Adaptive Semitone Normalization)
      if (!p.paused && p.isSpeaking) {
        riderProgressRef.current = Math.min(1, riderProgressRef.current + 0.022);
        const targetNorm = sampleVietnameseToneContour(p.detectedTones, riderProgressRef.current);
        let rawPitchNorm: number;
        if (p.pitchHz !== null && p.pitchHz >= 85 && p.pitchHz <= 520) {
          speakerVoicedHzRef.current.push(p.pitchHz);
          if (speakerVoicedHzRef.current.length > 180) {
            speakerVoicedHzRef.current.shift();
          }
          const rollingMedian =
            computeSpeakerMedianHz(speakerVoicedHzRef.current) ?? p.pitchHz;
          speakerMedianHzRef.current = rollingMedian;
          rawPitchNorm = mapPitchToSemitoneRailHeight(p.pitchHz, rollingMedian).heightNorm;
        } else {
          rawPitchNorm = targetNorm * 0.7 + p.normalizedEnergy * 0.3;
        }
        // Blend speaker-normalized semitone rail height with subtle contour comfort stabilization
        const blendedNorm = rawPitchNorm * 0.78 + targetNorm * 0.22;
        trailRef.current.push({
          progress: riderProgressRef.current,
          heightNorm: blendedNorm,
        });
        if (trailRef.current.length > 90) {
          trailRef.current.shift();
        }
      } else if (
        !p.paused &&
        !p.isSpeaking &&
        riderProgressRef.current > 0 &&
        riderProgressRef.current < 1 &&
        p.effect === 'NONE'
      ) {
        // Gentle decay when child pauses mid-rail before completion
        riderProgressRef.current = Math.max(0, riderProgressRef.current - 0.004);
      }

      const allCollected =
        p.effect === 'ACTION_MAIN' ||
        p.lastOutcome === 'BULLSEYE' ||
        p.lastOutcome === 'CLOSE_HIT';

      // 3. Draw 8 Faceted Crystal Gems Along the Tone Contour
      const crystalCount = 8;
      for (let i = 0; i < crystalCount; i++) {
        const ct = i / (crystalCount - 1);
        const cx = railLeft + ct * railSpan;
        const bob = p.reducedMotion || p.paused ? 0 : Math.sin(tick * 0.07 + i) * 3.5;
        const cy = toCanvasY(sampleVietnameseToneContour(p.detectedTones, ct)) + bob;
        const isCollected = allCollected || riderProgressRef.current >= ct - 0.03;
        const segIdx = Math.min(
          melodySegments.length - 1,
          Math.max(0, Math.floor(ct * melodySegments.length))
        );
        const gemColor = melodySegments[segIdx]?.color ?? p.primaryMeta.color;
        drawCrystalDiamond(ctx, cx, cy, isCollected ? 12 : 10, isCollected, gemColor);
      }

      // 4. Draw Live Child Voice Pitch Ribbon (Vệt Sáng Giọng Bé)
      if (trailRef.current.length > 1) {
        ctx.save();
        const ribbonGrad = ctx.createLinearGradient(railLeft, 0, railRight, 0);
        ribbonGrad.addColorStop(0, '#fde047');
        ribbonGrad.addColorStop(0.5, '#34d399');
        ribbonGrad.addColorStop(1, '#38bdf8');
        ctx.strokeStyle = ribbonGrad;
        ctx.lineWidth = 7;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        trailRef.current.forEach((pt, idx) => {
          const x = railLeft + pt.progress * railSpan;
          const y = toCanvasY(pt.heightNorm);
          if (idx === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        });
        ctx.stroke();
        ctx.restore();
      }

      // 5. Draw Circular Bioluminescent Crystal Medallion at the Ribbon Head (headX, headY - 24)
      const activeProg = allCollected ? 1 : riderProgressRef.current;
      const lastPoint = trailRef.current[trailRef.current.length - 1];
      const riderHeight =
        p.isSpeaking && lastPoint
          ? lastPoint.heightNorm
          : sampleVietnameseToneContour(p.detectedTones, activeProg);
      const headX = guideStartX + activeProg * guideWidth;
      const headY = toCanvasY(riderHeight);

      // Draw Glowing Giọt Sương Sao Energy Orb: locks magnetically onto child's live pitch comet when speaking
      if (!allCollected) {
        const dewEnergyRatio = 1 - dewOrbCycleSecRef.current / dewCycleDurationSec;
        if (p.isSpeaking) {
          drawStarDewOrb(ctx, headX, headY, dewEnergyRatio, true, tick);
        } else {
          const guideU = p.reducedMotion
            ? 0.36
            : dewOrbCycleSecRef.current / dewCycleDurationSec;
          const dewX = railLeft + guideU * railSpan;
          const dewY = toCanvasY(sampleVietnameseToneContour(p.detectedTones, guideU));
          drawStarDewOrb(ctx, dewX, dewY, dewEnergyRatio, false, tick);
        }
      }

      const activeMascot = allCollected
        ? chichCelebrateRef.current
        : p.isSpeaking
          ? chichListenRef.current
          : chichIdleRef.current ?? chichListenRef.current;
      const mascotReady = Boolean(
        activeMascot && activeMascot.complete && activeMascot.naturalWidth > 0
      );

      renderCrystalMedallion(ctx, {
        headX,
        headY,
        isSpeaking: p.isSpeaking,
        palette: p.palette,
        activeMascot,
        mascotReady,
      });

      // 6. Crystal Celebration Sparks
      if (sparksRef.current.length > 0) {
        const activeSparks: CrystalBurstSpark[] = [];
        for (const sp of sparksRef.current) {
          ctx.save();
          ctx.globalAlpha = Math.max(0, sp.alpha);
          ctx.fillStyle = sp.color;
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          if (!p.paused) {
            sp.x += sp.vx;
            sp.y += sp.vy;
            sp.alpha -= 0.025;
          }
          if (sp.alpha > 0.04) activeSparks.push(sp);
        }
        sparksRef.current = activeSparks;
      }
    };

    render();
    if (!reducedMotion && !paused && typeof requestAnimationFrame === 'function') {
      const loop = (now: number) => {
        render(now);
        rafId = requestAnimationFrame(loop);
      };
      rafId = requestAnimationFrame(loop);
    }

    return () => {
      if (rafId !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
      }
    };
  }, [
    paused,
    reducedMotion,
    targetText,
    hideTargetText,
    effect,
    lastOutcome,
    celebrationSeq,
    assetsLoadedSeq,
  ]);

  const activeToneKeys: readonly VietnameseTone[] = useMemo(
    () => Array.from(new Set(detectedTones)),
    [detectedTones]
  );
  const melodySvgPath = useMemo(
    () => buildTargetMelodySvgPath(detectedTones, 68, 18),
    [detectedTones]
  );

  return (
    <div className="sg-g2-crystal-stage" data-testid="g2-crystal-stage">
      <div className="sg-g2-tone-header">
        <span className="sg-g2-tone-badge">
          <PopIcon name="music" size={15} />
          <span>
            {detectedTones.map(t => TONE_DISPLAY_META[t].label).join(' + ')} ·{' '}
            {primaryMeta.contourDesc}
          </span>
        </span>
        <span
          className="sg-g2-pitch-pill"
          data-testid="g2-target-melody-ribbon"
          data-tones={detectedTones.join(',')}
          data-reduced-motion={reducedMotion ? 'reduce' : 'no-preference'}
        >
          <svg
            width="68"
            height="18"
            viewBox="0 0 68 18"
            fill="none"
            aria-hidden="true"
          >
            <path
              d={melodySvgPath}
              stroke={primaryMeta.color}
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span>Dải giai điệu mẫu</span>
        </span>
        <div className="sg-g2-tone-legend" aria-label="Thanh điệu mục tiêu của lượt chơi">
          {activeToneKeys.map(toneKey => (
            <span
              key={toneKey}
              className="sg-g2-legend-chip sg-g2-legend-chip-active"
            >
              {TONE_DISPLAY_META[toneKey].label}
            </span>
          ))}
        </div>
      </div>
      <canvas
        ref={canvasRef}
        width={880}
        height={224}
        data-testid="g2-tone-crystal-canvas"
        className="sg-4d-canvas sg-g2-crystal-canvas"
        aria-hidden="true"
      />
    </div>
  );
}
