'use client';

import React, { useEffect, useRef } from 'react';
import type {
  GameActionEffect,
  GameFocusVerdictValue,
  GameVoiceTurnOutcomeValue,
} from '@speakup/contracts';

export interface SkyNonLaCanvasProps {
  displayTargetText: string;
  minimalPairText?: string | null;
  targetImageSrc?: string | null;
  minimalPairImageSrc?: string | null;
  targetInitialBadge?: 'N' | 'L' | null;
  hasMinimalPairGate?: boolean;
  normalizedEnergy: number;
  pitchHz: number | null;
  isSpeaking: boolean;
  paused: boolean;
  reducedMotion: boolean;
  effect: GameActionEffect;
  lastOutcome?: GameVoiceTurnOutcomeValue | null;
  focusVerdict?: GameFocusVerdictValue | null;
  celebrationSeq: number;
  foilDriftSeq?: number;
}

export interface VerdictTrajectoryFrame {
  desiredY: number;
  gliderLift: number;
  showBeam: boolean;
  allowCelebration: boolean;
}

/**
 * Pure trajectory helper for G1 Nón Lá ship:
 * Ship Y altitude NEVER depends on loudness (`normalizedEnergy`) or `pitchHz`, preventing screaming.
 * Instead, it hovers gently at center and glides to the upper target cloud on `TARGET_HEARD` / `BULLSEYE`
 * or drifts calmly toward the lower contrast cloud and back to center on `FOIL_HEARD` with zero beam/fireworks.
 */
export function computeShipVerdictTrajectory(params: {
  tick: number;
  paused: boolean;
  reducedMotion: boolean;
  isSpeaking: boolean;
  effect: GameActionEffect;
  lastOutcome?: GameVoiceTurnOutcomeValue | null;
  focusVerdict?: GameFocusVerdictValue | null;
  laserFrames: number;
  foilDriftFrames: number;
}): VerdictTrajectoryFrame {
  const {
    tick,
    paused,
    reducedMotion,
    isSpeaking,
    effect,
    lastOutcome = null,
    focusVerdict = null,
    laserFrames,
    foilDriftFrames,
  } = params;

  const isFoilOrUnsure = focusVerdict === 'FOIL_HEARD' || focusVerdict === 'UNSURE';
  const isTargetSuccess =
    !isFoilOrUnsure &&
    (focusVerdict === 'TARGET_HEARD' ||
      effect === 'ACTION_MAIN' ||
      lastOutcome === 'BULLSEYE' ||
      lastOutcome === 'CLOSE_HIT');

  const centerY = 162;
  const upperTargetY = 112;
  const lowerFoilY = 208;
  const calmHoverWave = reducedMotion || paused ? 0 : Math.sin(tick * 0.045) * 5.5;

  let desiredY = centerY + calmHoverWave;
  let gliderLift = isSpeaking ? 0.34 : 0.16;

  if (focusVerdict === 'FOIL_HEARD' || foilDriftFrames > 0) {
    // Gentle arc toward lower contrast cloud, then smooth return to center hover
    const progress = foilDriftFrames > 0 ? 1 - foilDriftFrames / 56 : 1;
    const envelope = reducedMotion ? 0.55 : Math.sin(Math.max(0, Math.min(1, progress)) * Math.PI);
    desiredY = centerY + (lowerFoilY - centerY) * envelope + calmHoverWave * 0.4;
    gliderLift = 0.14;
  } else if (isTargetSuccess || laserFrames > 0) {
    desiredY = upperTargetY + calmHoverWave * 0.5;
    gliderLift = 0.78;
  }

  const showBeam = !isFoilOrUnsure && (laserFrames > 0 || (reducedMotion && isTargetSuccess));
  const allowCelebration = !isFoilOrUnsure && isTargetSuccess;

  return {
    desiredY: Math.max(84, Math.min(220, desiredY)),
    gliderLift,
    showBeam,
    allowCelebration,
  };
}

interface FireworkParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  alpha: number;
  color: string;
  isStar: boolean;
}

interface FlyingScoreStar {
  x: number;
  y: number;
  startX: number;
  startY: number;
  progress: number;
  speed: number;
}

const FIREWORK_PALETTE = ['#fde047', '#34d399', '#38bdf8', '#fb7185', '#facc15', '#a7f3d0'];

function drawStarPolygon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  spikes: number,
  outerR: number,
  innerR: number
): void {
  let rot = (Math.PI / 2) * 3;
  const step = Math.PI / spikes;
  ctx.beginPath();
  ctx.moveTo(cx, cy - outerR);
  for (let i = 0; i < spikes; i++) {
    ctx.lineTo(cx + Math.cos(rot) * outerR, cy + Math.sin(rot) * outerR);
    rot += step;
    ctx.lineTo(cx + Math.cos(rot) * innerR, cy + Math.sin(rot) * innerR);
    rot += step;
  }
  ctx.closePath();
}

function drawRoundedPill(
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

export interface SkyCockpitMedallionParams {
  shipX: number;
  shipY: number;
  tilt: number;
  gliderLift: number;
  tick: number;
  paused: boolean;
  reducedMotion: boolean;
  activeMascot: CanvasImageSource | null;
  mascotReady: boolean;
}

export function renderSkyCockpitMedallion(
  ctx: CanvasRenderingContext2D,
  params: SkyCockpitMedallionParams
): void {
  const { shipX, shipY, tilt, gliderLift, tick, paused, reducedMotion, activeMascot, mascotReady } =
    params;

  ctx.save();
  ctx.translate(shipX, shipY);
  ctx.rotate(tilt);

  // 1. Dynamic stardust exhaust trail behind the saucer when gliderLift > 0.08
  if (gliderLift > 0.08) {
    const trailReach = 46 + gliderLift * 56;
    ctx.save();
    const trailGrad = ctx.createLinearGradient(-22, 18, -22 - trailReach, 22);
    trailGrad.addColorStop(0, 'rgba(56, 189, 248, 0.82)');
    trailGrad.addColorStop(0.45, 'rgba(253, 224, 71, 0.62)');
    trailGrad.addColorStop(1, 'rgba(253, 224, 71, 0)');
    ctx.fillStyle = trailGrad;
    ctx.beginPath();
    ctx.moveTo(-20, 12);
    ctx.quadraticCurveTo(-22 - trailReach * 0.55, 16, -22 - trailReach, 21);
    ctx.quadraticCurveTo(-22 - trailReach * 0.5, 29, -18, 28);
    ctx.closePath();
    ctx.fill();

    const dustCount = reducedMotion ? 3 : 6;
    for (let i = 0; i < dustCount; i++) {
      const phase =
        reducedMotion || paused
          ? (i + 1) / (dustCount + 1)
          : ((tick * 0.045 + i * 0.19) % 1);
      const dx = -28 - phase * (trailReach - 8);
      const dy = 19 + Math.sin(phase * Math.PI * 2 + i) * 4.5;
      const sparkAlpha = (1 - phase) * Math.min(1, 0.45 + gliderLift * 0.55);
      ctx.globalAlpha = Math.max(0.08, sparkAlpha);
      ctx.fillStyle = i % 2 === 0 ? '#fde047' : '#7dd3fc';
      if (i % 2 === 0) {
        drawStarPolygon(ctx, dx, dy, 4, 4.2 * (1 - phase * 0.35), 1.8 * (1 - phase * 0.35));
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(dx, dy, 2.6 * (1 - phase * 0.3), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // 2. Glowing golden-cyan saucer wing / jet cushion underneath
  ctx.save();
  const cushionGlow = ctx.createRadialGradient(0, 25, 6, 0, 25, 56);
  cushionGlow.addColorStop(0, 'rgba(56, 189, 248, 0.78)');
  cushionGlow.addColorStop(0.52, 'rgba(253, 224, 71, 0.44)');
  cushionGlow.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = cushionGlow;
  ctx.beginPath();
  ctx.ellipse(0, 25, 56, 18, 0, 0, Math.PI * 2);
  ctx.fill();

  const wingGrad = ctx.createLinearGradient(-44, 15, 44, 29);
  wingGrad.addColorStop(0, '#38bdf8');
  wingGrad.addColorStop(0.5, '#fde047');
  wingGrad.addColorStop(1, '#34d399');
  ctx.fillStyle = wingGrad;
  ctx.beginPath();
  ctx.ellipse(0, 22, 44, 12, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 2.2;
  ctx.strokeStyle = '#0f172a';
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(0, 20, 33, 6.5, 0, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.82)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.restore();

  // 3. Circular Sky Cockpit Medallion (radius 33, mascot zoomed 70x70 so zero square corners show)
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, -6, 33, 0, Math.PI * 2);
  ctx.fillStyle = '#fef3c7';
  ctx.fill();
  ctx.restore();

  if (activeMascot && mascotReady) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, -6, 33, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(activeMascot, -35, -41, 70, 70);
    ctx.restore();
  }

  // 4. Double-rimmed cockpit frame (#fde047 outer warm gold + rgba(255,255,255,0.85) inner highlight)
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, -6, 35, 0, Math.PI * 2);
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, -6, 33, 0, Math.PI * 2);
  ctx.lineWidth = 3.8;
  ctx.strokeStyle = '#fde047';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, -6, 30.2, 0, Math.PI * 2);
  ctx.lineWidth = 1.9;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, -6, 27.2, -Math.PI * 0.82, -Math.PI * 0.3);
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.stroke();
  ctx.restore();

  // 5. Vector Nón Lá conical Vietnamese bamboo hat crest perched atop the cockpit
  ctx.save();
  const hatGrad = ctx.createLinearGradient(-26, -48, 26, -28);
  hatGrad.addColorStop(0, '#fef08a');
  hatGrad.addColorStop(0.65, '#fde047');
  hatGrad.addColorStop(1, '#ca8a04');
  ctx.beginPath();
  ctx.moveTo(-26, -30);
  ctx.lineTo(0, -48);
  ctx.lineTo(26, -30);
  ctx.quadraticCurveTo(0, -24.5, -26, -30);
  ctx.closePath();
  ctx.fillStyle = hatGrad;
  ctx.fill();
  ctx.lineWidth = 2.2;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#ca8a04';
  ctx.stroke();

  // Conical bamboo ribs & woven rings
  ctx.strokeStyle = '#ca8a04';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, -48);
  ctx.lineTo(-13, -28.5);
  ctx.moveTo(0, -48);
  ctx.lineTo(0, -27.2);
  ctx.moveTo(0, -48);
  ctx.lineTo(13, -28.5);
  ctx.stroke();

  ctx.strokeStyle = '#fef08a';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(-15.5, -36.5);
  ctx.quadraticCurveTo(0, -33.5, 15.5, -36.5);
  ctx.moveTo(-8.5, -41.8);
  ctx.quadraticCurveTo(0, -39.8, 8.5, -41.8);
  ctx.stroke();
  ctx.restore();

  ctx.restore();
}

export function SkyNonLaCanvas({
  displayTargetText,
  minimalPairText,
  targetImageSrc = null,
  minimalPairImageSrc = null,
  targetInitialBadge = null,
  hasMinimalPairGate = false,
  normalizedEnergy,
  pitchHz,
  isSpeaking,
  paused,
  reducedMotion,
  effect,
  lastOutcome,
  focusVerdict = null,
  celebrationSeq,
  foilDriftSeq = 0,
}: SkyNonLaCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const propsRef = useRef({
    displayTargetText,
    minimalPairText,
    targetImageSrc,
    minimalPairImageSrc,
    targetInitialBadge,
    hasMinimalPairGate,
    normalizedEnergy,
    pitchHz,
    isSpeaking,
    paused,
    reducedMotion,
    effect,
    lastOutcome,
    focusVerdict,
  });
  propsRef.current = {
    displayTargetText,
    minimalPairText,
    targetImageSrc,
    minimalPairImageSrc,
    targetInitialBadge,
    hasMinimalPairGate,
    normalizedEnergy,
    pitchHz,
    isSpeaking,
    paused,
    reducedMotion,
    effect,
    lastOutcome,
    focusVerdict,
  };

  const bgImgRef = useRef<HTMLImageElement | null>(null);
  const chichIdleRef = useRef<HTMLImageElement | null>(null);
  const chichListenRef = useRef<HTMLImageElement | null>(null);
  const chichCelebrateRef = useRef<HTMLImageElement | null>(null);
  const targetCloudImgRef = useRef<HTMLImageElement | null>(null);
  const foilCloudImgRef = useRef<HTMLImageElement | null>(null);

  const laserFramesRef = useRef<number>(0);
  const foilDriftFramesRef = useRef<number>(0);
  const approachSecRef = useRef<number>(0);
  const liveTargetXRef = useRef<number>(780);
  const prevTargetKeyRef = useRef<string>(`${displayTargetText}::${minimalPairText ?? ''}`);
  const prevCelebrationSeqRef = useRef<number>(celebrationSeq);
  const prevFoilDriftSeqRef = useRef<number>(foilDriftSeq);
  const particlesRef = useRef<FireworkParticle[]>([]);
  const flyingStarsRef = useRef<FlyingScoreStar[]>([]);

  const targetKey = `${displayTargetText}::${minimalPairText ?? ''}`;
  if (prevTargetKeyRef.current !== targetKey) {
    prevTargetKeyRef.current = targetKey;
    approachSecRef.current = 0;
    liveTargetXRef.current = 780;
  }

  const [assetsLoadedSeq, setAssetsLoadedSeq] = React.useState(0);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof Image === 'undefined') return;
    let mounted = true;
    const loadImg = (src: string, ref: React.MutableRefObject<HTMLImageElement | null>) => {
      const img = new Image();
      img.decoding = 'async';
      img.src = src;
      img.onload = () => {
        ref.current = img;
        if (mounted) setAssetsLoadedSeq(s => s + 1);
      };
    };
    loadImg('/assets/4d/game-g1-sky-4d.png', bgImgRef);
    loadImg('/assets/4d/mascot-chich-idle-4d.png', chichIdleRef);
    loadImg('/assets/4d/mascot-chich-listen-4d.png', chichListenRef);
    loadImg('/assets/4d/mascot-chich-celebrate-4d.png', chichCelebrateRef);
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof Image === 'undefined') return;
    let mounted = true;
    if (!targetImageSrc) {
      targetCloudImgRef.current = null;
      return;
    }
    const img = new Image();
    img.decoding = 'async';
    img.src = targetImageSrc;
    img.onload = () => {
      if (!mounted) return;
      targetCloudImgRef.current = img;
      setAssetsLoadedSeq(s => s + 1);
    };
    return () => {
      mounted = false;
    };
  }, [targetImageSrc]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof Image === 'undefined') return;
    let mounted = true;
    if (!minimalPairImageSrc) {
      foilCloudImgRef.current = null;
      return;
    }
    const img = new Image();
    img.decoding = 'async';
    img.src = minimalPairImageSrc;
    img.onload = () => {
      if (!mounted) return;
      foilCloudImgRef.current = img;
      setAssetsLoadedSeq(s => s + 1);
    };
    return () => {
      mounted = false;
    };
  }, [minimalPairImageSrc]);

  useEffect(() => {
    if (foilDriftSeq !== prevFoilDriftSeqRef.current) {
      prevFoilDriftSeqRef.current = foilDriftSeq;
      if (foilDriftSeq > 0) {
        // Strictly zero beam, zero fireworks, zero stars on FOIL_HEARD
        laserFramesRef.current = 0;
        particlesRef.current = [];
        flyingStarsRef.current = [];
        foilDriftFramesRef.current = 56;
      }
    }
  }, [foilDriftSeq]);

  useEffect(() => {
    if (focusVerdict === 'FOIL_HEARD' || focusVerdict === 'UNSURE') {
      laserFramesRef.current = 0;
      particlesRef.current = [];
      flyingStarsRef.current = [];
      if (focusVerdict === 'FOIL_HEARD' && foilDriftFramesRef.current === 0) {
        foilDriftFramesRef.current = 56;
      }
    }
  }, [focusVerdict]);

  useEffect(() => {
    if (celebrationSeq !== prevCelebrationSeqRef.current) {
      prevCelebrationSeqRef.current = celebrationSeq;
      const verdictNow = propsRef.current.focusVerdict;
      if (celebrationSeq > 0 && verdictNow !== 'FOIL_HEARD' && verdictNow !== 'UNSURE') {
        foilDriftFramesRef.current = 0;
        laserFramesRef.current = 48;
        const burstX = liveTargetXRef.current || 690;
        const burstY = 116;
        const nextParticles: FireworkParticle[] = [];
        const count = reducedMotion ? 10 : 34;
        for (let i = 0; i < count; i++) {
          const angle = (Math.PI * 2 * i) / count + (i % 3) * 0.14;
          const speed = 2.2 + (i % 5) * 1.1;
          nextParticles.push({
            x: burstX,
            y: burstY,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed - 0.8,
            radius: i % 3 === 0 ? 7 : 4.5,
            alpha: 1,
            color: FIREWORK_PALETTE[i % FIREWORK_PALETTE.length] ?? '#fde047',
            isStar: i % 2 === 0,
          });
        }
        particlesRef.current = nextParticles;
        flyingStarsRef.current = [
          { x: burstX, y: burstY, startX: burstX, startY: burstY, progress: 0, speed: 0.032 },
          { x: burstX, y: burstY, startX: burstX + 18, startY: burstY + 14, progress: -0.15, speed: 0.029 },
        ];
      }
    }
  }, [celebrationSeq, reducedMotion]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof canvas.getContext !== 'function') return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId: number | null = null;
    let scrollX = 0;
    let shipY = 162;
    let tick = 0;
    let lastFrameMs: number | null = null;

    const renderFrame = (nowMs?: number) => {
      const p = propsRef.current;
      const w = canvas.width;
      const h = canvas.height;
      tick += 1;
      const now = nowMs ?? (typeof performance !== 'undefined' ? performance.now() : Date.now());
      const dtSec =
        lastFrameMs === null ? 0 : Math.min(0.05, Math.max(0, (now - lastFrameMs) / 1000));
      lastFrameMs = now;

      if (!p.paused && !p.reducedMotion) {
        scrollX = (scrollX + (p.isSpeaking ? 1.55 : 0.95)) % w;
        if (laserFramesRef.current === 0) {
          approachSecRef.current = Math.min(7.5, approachSecRef.current + dtSec);
        }
      }

      // 1. Sky Backdrop with Seamless Horizontal Parallax
      ctx.clearRect(0, 0, w, h);
      const bg = bgImgRef.current;
      if (bg && bg.complete && bg.naturalWidth > 0) {
        const drawX = -Math.floor(scrollX);
        ctx.drawImage(bg, drawX, 0, w, h);
        ctx.drawImage(bg, drawX + w, 0, w, h);
        const veil = ctx.createLinearGradient(0, 0, 0, h);
        veil.addColorStop(0, 'rgba(15, 23, 42, 0.14)');
        veil.addColorStop(1, 'rgba(15, 23, 42, 0.26)');
        ctx.fillStyle = veil;
        ctx.fillRect(0, 0, w, h);
      } else {
        const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
        skyGrad.addColorStop(0, '#bae6fd');
        skyGrad.addColorStop(0.58, '#e0f2fe');
        skyGrad.addColorStop(1, '#bbf7d0');
        ctx.fillStyle = skyGrad;
        ctx.fillRect(0, 0, w, h);
      }

      // Floating parallax cloud ribbons
      ctx.save();
      ctx.fillStyle = 'rgba(255, 253, 245, 0.34)';
      for (let i = 0; i < 4; i++) {
        const cx = w - ((scrollX * 1.35 + i * 250) % (w + 180)) - 60;
        const cy = 54 + (i % 2) * 44;
        drawRoundedPill(ctx, cx, cy, 118, 26, 13);
        ctx.fill();
      }
      ctx.restore();

      // 2. Calm Verdict-Driven Ship Trajectory (NEVER driven by loudness/screaming!)
      const traj = computeShipVerdictTrajectory({
        tick,
        paused: p.paused,
        reducedMotion: p.reducedMotion,
        isSpeaking: p.isSpeaking,
        effect: p.effect,
        lastOutcome: p.lastOutcome,
        focusVerdict: p.focusVerdict,
        laserFrames: laserFramesRef.current,
        foilDriftFrames: foilDriftFramesRef.current,
      });

      shipY = p.reducedMotion ? traj.desiredY : shipY + (traj.desiredY - shipY) * 0.11;
      const foilXOffset =
        !p.reducedMotion && foilDriftFramesRef.current > 0
          ? Math.sin((1 - foilDriftFramesRef.current / 56) * Math.PI) * 58
          : 0;
      const targetGlideX =
        !p.reducedMotion && laserFramesRef.current > 0
          ? Math.sin((1 - laserFramesRef.current / 48) * Math.PI) * 42
          : 0;
      const shipX = 236 + foilXOffset + targetGlideX;

      if (!p.paused && foilDriftFramesRef.current > 0) {
        foilDriftFramesRef.current -= 1;
      }

      // Calm listening voice aura behind ship (visualizes mic activity without lifting ship)
      if (p.isSpeaking && !p.paused) {
        for (let r = 0; r < 2; r++) {
          const ringOffset = (tick * 2.2 + r * 24) % 52;
          ctx.save();
          ctx.strokeStyle = `rgba(250, 204, 21, ${(1 - ringOffset / 52) * 0.58})`;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.ellipse(
            shipX - 44 - ringOffset * 0.55,
            shipY + 12,
            10 + ringOffset * 0.2,
            16 + ringOffset * 0.24,
            0,
            0,
            Math.PI * 2
          );
          ctx.stroke();
          ctx.restore();
        }
      }

      // 3. Two Destination Cloud Gates on Right Sky Lane with Smooth Gliding Approach (780 -> 510 over 7.5s)
      const showDualClouds = Boolean(p.minimalPairText) || Boolean(p.hasMinimalPairGate);
      const approachNorm = p.reducedMotion ? 0.3 : Math.min(1, approachSecRef.current / 7.5);
      const easedApproach = 1 - Math.pow(1 - approachNorm, 1.25);
      const targetX = Math.round(780 - (780 - 510) * easedApproach);
      liveTargetXRef.current = targetX;
      const targetY = showDualClouds ? 112 : 154;
      const hoverOffset = p.reducedMotion || p.paused ? 0 : Math.sin(tick * 0.045) * 4.5;
      const targetCenterY = targetY + hoverOffset;

      if (showDualClouds) {
        // Upper Golden Target Cloud Gate
        ctx.save();
        const upperY = targetY + hoverOffset;
        drawRoundedPill(ctx, targetX - 126, upperY - 33, 252, 66, 32);
        ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
        ctx.fill();
        ctx.lineWidth = 3.8;
        ctx.strokeStyle = '#facc15';
        ctx.stroke();

        const tImg = targetCloudImgRef.current;
        const hasTImg = Boolean(tImg && tImg.complete && tImg.naturalWidth > 0);
        if (hasTImg && tImg) {
          ctx.save();
          drawRoundedPill(ctx, targetX - 112, upperY - 26, 52, 52, 14);
          ctx.fillStyle = '#fffbeb';
          ctx.fill();
          ctx.clip();
          ctx.drawImage(tImg, targetX - 110, upperY - 24, 48, 48);
          ctx.restore();
        }

        const upperLabel =
          p.displayTargetText ||
          (p.targetInitialBadge ? `Cổng Âm ${p.targetInitialBadge}` : '');
        const starCx = hasTImg ? targetX - 44 : targetX - (upperLabel ? 78 : 0);
        drawStarPolygon(ctx, starCx, upperY - 1, 5, 12, 5.5);
        ctx.fillStyle = '#fde047';
        ctx.fill();

        if (upperLabel) {
          ctx.fillStyle = '#fef9c3';
          ctx.font = '900 20px Nunito, sans-serif';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(upperLabel, starCx + 18, upperY);
        }

        // Lower Soft Sky Contrast Cloud Gate (NO "Đối lập:" prefix!)
        const pairY = 208 - hoverOffset * 0.55;
        const foilActive = p.focusVerdict === 'FOIL_HEARD' || foilDriftFramesRef.current > 0;
        drawRoundedPill(ctx, targetX - 118, pairY - 29, 236, 58, 28);
        ctx.fillStyle = foilActive ? 'rgba(30, 58, 138, 0.86)' : 'rgba(30, 41, 59, 0.76)';
        ctx.fill();
        ctx.lineWidth = foilActive ? 3.2 : 2.4;
        ctx.strokeStyle = foilActive ? '#7dd3fc' : 'rgba(186, 230, 253, 0.84)';
        ctx.stroke();

        const fImg = foilCloudImgRef.current;
        const hasFImg = Boolean(fImg && fImg.complete && fImg.naturalWidth > 0);
        if (hasFImg && fImg) {
          ctx.save();
          drawRoundedPill(ctx, targetX - 106, pairY - 23, 46, 46, 12);
          ctx.fillStyle = '#f0f9ff';
          ctx.fill();
          ctx.clip();
          ctx.drawImage(fImg, targetX - 104, pairY - 21, 42, 42);
          ctx.restore();
        }

        const foilInitial =
          p.targetInitialBadge === 'N' ? 'L' : p.targetInitialBadge === 'L' ? 'N' : null;
        const lowerLabel =
          p.minimalPairText || (foilInitial ? `Mây Âm ${foilInitial}` : '');
        const dotCx = hasFImg ? targetX - 44 : targetX - (lowerLabel ? 70 : 0);
        ctx.beginPath();
        ctx.arc(dotCx, pairY - 1, 8.5, 0, Math.PI * 2);
        ctx.fillStyle = '#bae6fd';
        ctx.fill();

        if (lowerLabel) {
          ctx.fillStyle = '#e0f2fe';
          ctx.font = '800 18px Nunito, sans-serif';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(lowerLabel, dotCx + 16, pairY);
        }
        ctx.restore();
      } else {
        // Single Golden Star Target Gate
        const meteorY = targetY + hoverOffset;
        ctx.save();
        const glow = ctx.createRadialGradient(targetX, meteorY, 8, targetX, meteorY, 58);
        glow.addColorStop(0, 'rgba(253, 224, 71, 0.95)');
        glow.addColorStop(0.55, 'rgba(56, 189, 248, 0.55)');
        glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(targetX, meteorY, 58, 0, Math.PI * 2);
        ctx.fill();

        drawStarPolygon(ctx, targetX, meteorY, 6, 34, 19);
        ctx.fillStyle = '#fde047';
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#78350f';
        ctx.stroke();

        if (p.displayTargetText) {
          const textW = Math.max(132, Math.min(260, p.displayTargetText.length * 14 + 44));
          drawRoundedPill(ctx, targetX - textW / 2, meteorY + 38, textW, 38, 18);
          ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
          ctx.fill();
          ctx.lineWidth = 2.2;
          ctx.strokeStyle = '#fde047';
          ctx.stroke();
          ctx.fillStyle = '#ffffff';
          ctx.font = '900 18px Nunito, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(p.displayTargetText, targetX, meteorY + 57);
        }
        ctx.restore();
      }

      // 3b. Spinning Golden Magnetic Lock-On Reticle & Charging Voice Energy Beam while child is speaking
      const isFoilOrUnsureNow = p.focusVerdict === 'FOIL_HEARD' || p.focusVerdict === 'UNSURE';
      if (p.isSpeaking && !p.paused && !isFoilOrUnsureNow && !traj.showBeam) {
        const lockAnchorX = showDualClouds ? targetX - 118 : targetX;
        const lockAnchorY = targetCenterY;
        const spin = p.reducedMotion ? 0 : tick * 0.048;
        const chargeStrength = Math.max(0.28, Math.min(1, 0.35 + p.normalizedEnergy * 0.7));

        ctx.save();
        // Magnetic charging tether beam from saucer nose to target cloud
        const chargeGrad = ctx.createLinearGradient(
          shipX + 38,
          shipY - 6,
          lockAnchorX,
          lockAnchorY
        );
        chargeGrad.addColorStop(0, `rgba(56, 189, 248, ${(chargeStrength * 0.85).toFixed(2)})`);
        chargeGrad.addColorStop(0.55, `rgba(253, 224, 71, ${(chargeStrength * 0.78).toFixed(2)})`);
        chargeGrad.addColorStop(1, 'rgba(250, 204, 21, 0.92)');

        ctx.strokeStyle = chargeGrad;
        ctx.lineWidth = 4 + chargeStrength * 4;
        ctx.lineCap = 'round';
        ctx.setLineDash([12, 8]);
        ctx.lineDashOffset = p.reducedMotion ? 0 : -tick * 3.2;
        ctx.beginPath();
        ctx.moveTo(shipX + 40, shipY - 6);
        ctx.quadraticCurveTo(
          (shipX + 40 + lockAnchorX) * 0.5,
          (shipY - 6 + lockAnchorY) * 0.5 - 14,
          lockAnchorX,
          lockAnchorY
        );
        ctx.stroke();
        ctx.setLineDash([]);

        // Glowing charging energy core at saucer nose
        const noseR = 7 + chargeStrength * 5;
        const noseGlow = ctx.createRadialGradient(
          shipX + 42,
          shipY - 6,
          2,
          shipX + 42,
          shipY - 6,
          noseR * 2.1
        );
        noseGlow.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
        noseGlow.addColorStop(0.45, 'rgba(253, 224, 71, 0.78)');
        noseGlow.addColorStop(1, 'rgba(56, 189, 248, 0)');
        ctx.fillStyle = noseGlow;
        ctx.beginPath();
        ctx.arc(shipX + 42, shipY - 6, noseR * 2.1, 0, Math.PI * 2);
        ctx.fill();

        // Spinning Golden Magnetic Lock-On Reticle around target
        const reticleX = targetX;
        const reticleY = targetCenterY;
        const reticleR = showDualClouds ? 46 : 52;
        ctx.translate(reticleX, reticleY);
        ctx.rotate(spin);
        ctx.strokeStyle = 'rgba(253, 224, 71, 0.92)';
        ctx.lineWidth = 2.6;
        for (let q = 0; q < 4; q++) {
          const a0 = (q * Math.PI) / 2 + 0.18;
          const a1 = a0 + 0.85;
          ctx.beginPath();
          ctx.arc(0, 0, reticleR, a0, a1);
          ctx.stroke();

          const tx = Math.cos((a0 + a1) * 0.5) * (reticleR + 6);
          const ty = Math.sin((a0 + a1) * 0.5) * (reticleR + 6);
          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.lineTo(tx * 0.82, ty * 0.82);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 4. Golden Star Glide Beam ONLY on TARGET_HEARD / BULLSEYE / ACTION_MAIN (strictly zero on FOIL_HEARD!)
      if (traj.showBeam) {
        const beamAlpha = p.reducedMotion ? 0.9 : Math.min(1, laserFramesRef.current / 24);
        ctx.save();
        ctx.strokeStyle = `rgba(253, 224, 71, ${beamAlpha * 0.45})`;
        ctx.lineWidth = 18;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(shipX + 38, shipY - 6);
        ctx.lineTo(targetX, targetY + hoverOffset);
        ctx.stroke();

        ctx.strokeStyle = `rgba(255, 255, 255, ${beamAlpha})`;
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.moveTo(shipX + 38, shipY - 6);
        ctx.lineTo(targetX, targetY + hoverOffset);
        ctx.stroke();
        ctx.restore();
        if (!p.paused && laserFramesRef.current > 0) {
          laserFramesRef.current -= 1;
        }
      }

      // 5. Circular Sky Cockpit Medallion with Saucer Wing, Stardust Trail & Nón Lá Crest
      const activeMascot =
        traj.allowCelebration || laserFramesRef.current > 0
          ? chichCelebrateRef.current
          : p.isSpeaking
            ? chichListenRef.current
            : chichIdleRef.current;
      const mascotReady = Boolean(
        activeMascot && activeMascot.complete && activeMascot.naturalWidth > 0
      );
      const tilt = p.reducedMotion ? 0 : Math.max(-0.16, Math.min(0.14, (162 - shipY) * -0.0022));
      renderSkyCockpitMedallion(ctx, {
        shipX,
        shipY,
        tilt,
        gliderLift: traj.gliderLift,
        tick,
        paused: p.paused,
        reducedMotion: p.reducedMotion,
        activeMascot,
        mascotReady,
      });

      // 6. Sparkle Particles & Flying Score Stars (strictly cleared on FOIL_HEARD / UNSURE)
      if (particlesRef.current.length > 0 && p.focusVerdict !== 'FOIL_HEARD' && p.focusVerdict !== 'UNSURE') {
        const remaining: FireworkParticle[] = [];
        for (const pt of particlesRef.current) {
          ctx.save();
          ctx.globalAlpha = Math.max(0, pt.alpha);
          ctx.fillStyle = pt.color;
          if (pt.isStar) {
            drawStarPolygon(ctx, pt.x, pt.y, 5, pt.radius, pt.radius * 0.45);
            ctx.fill();
          } else {
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, pt.radius, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
          if (!p.paused) {
            pt.x += pt.vx;
            pt.y += pt.vy;
            pt.vy += 0.09;
            pt.alpha -= 0.022;
          }
          if (pt.alpha > 0.03) {
            remaining.push(pt);
          }
        }
        particlesRef.current = remaining;
      }

      if (flyingStarsRef.current.length > 0 && p.focusVerdict !== 'FOIL_HEARD' && p.focusVerdict !== 'UNSURE') {
        const nextFlying: FlyingScoreStar[] = [];
        for (const star of flyingStarsRef.current) {
          if (!p.paused) {
            star.progress += star.speed;
          }
          const t = Math.max(0, Math.min(1, star.progress));
          if (star.progress >= 0) {
            const arcY = -Math.sin(t * Math.PI) * 68;
            star.x = star.startX + (68 - star.startX) * t;
            star.y = star.startY + (26 - star.startY) * t + arcY;
            ctx.save();
            drawStarPolygon(ctx, star.x, star.y, 5, 14 * (1 - t * 0.25), 6 * (1 - t * 0.25));
            ctx.fillStyle = '#facc15';
            ctx.fill();
            ctx.lineWidth = 2;
            ctx.strokeStyle = '#ffffff';
            ctx.stroke();
            ctx.restore();
          }
          if (star.progress < 1) {
            nextFlying.push(star);
          }
        }
        flyingStarsRef.current = nextFlying;
      }
    };

    renderFrame();
    if (!reducedMotion && !paused && typeof requestAnimationFrame === 'function') {
      const loop = (now: number) => {
        renderFrame(now);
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
    displayTargetText,
    minimalPairText,
    targetImageSrc,
    minimalPairImageSrc,
    targetInitialBadge,
    hasMinimalPairGate,
    effect,
    lastOutcome,
    focusVerdict,
    celebrationSeq,
    foilDriftSeq,
    assetsLoadedSeq,
  ]);

  return (
    <canvas
      ref={canvasRef}
      width={960}
      height={316}
      data-testid="g1-sky-nonla-canvas"
      className="sg-4d-canvas sg-g1-sky-canvas"
      aria-hidden="true"
    />
  );
}
