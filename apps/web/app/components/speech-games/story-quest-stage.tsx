'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CURRICULUM_STAGE_META,
  canonicalizeVietnameseTextOrthography,
  inferCurriculumStage,
  normalizeVietnameseText,
  type GameTargetItem,
  type GameTurnPhase,
  type GameVoiceTurnResponseType,
} from '@speakup/contracts';
import { preloadAudioUrls } from '../../_ui/audio-preloader';
import { resolveMediaHref } from '../../_ui/media-url';
import { PopIcon } from '../../_ui/icons';
import { isKeyboardEditableOrInteractiveTarget } from './stage-shortcuts-and-hints';

export interface StoryBranchChoice {
  readonly id: string;
  readonly label: string;
  readonly targetText: string;
  readonly promptImage?: string | null;
  readonly modelAudio?: string | null;
  readonly outcomeText: string;
}

export interface StoryBranchAssetPreloadPlan {
  readonly audioUrls: readonly string[];
  readonly imageUrls: readonly string[];
}

export function collectStoryBranchAssetPreloadUrls(params: {
  readonly apiUrl: string;
  readonly currentTarget: Pick<
    GameTargetItem,
    | 'targetText'
    | 'modelAudio'
    | 'promptImage'
    | 'minimalPairText'
    | 'minimalPairAudio'
    | 'minimalPairImage'
    | 'southernModelAudio'
  >;
  readonly branches: readonly StoryBranchChoice[];
}): StoryBranchAssetPreloadPlan {
  const audioSet = new Set<string>();
  const imageSet = new Set<string>();

  const pushAudio = (rawPath: string | null | undefined) => {
    const resolved = resolveMediaHref(params.apiUrl, rawPath);
    if (resolved) audioSet.add(resolved);
  };
  const pushImage = (rawPath: string | null | undefined) => {
    const resolved = resolveMediaHref(params.apiUrl, rawPath);
    if (resolved) imageSet.add(resolved);
  };

  pushAudio(params.currentTarget.modelAudio);
  pushImage(params.currentTarget.promptImage);

  if (params.branches.length > 0) {
    const normPrimary = normalizeStoryMatchText(params.currentTarget.targetText);
    const normPair = normalizeStoryMatchText(params.currentTarget.minimalPairText);

    for (const branch of params.branches) {
      pushAudio(branch.modelAudio);
      pushImage(branch.promptImage);
      const normBranch = normalizeStoryMatchText(branch.targetText);
      if (normBranch && normBranch === normPrimary) {
        pushAudio(params.currentTarget.modelAudio);
        pushAudio(params.currentTarget.southernModelAudio);
      }
      if (normBranch && normPair && normBranch === normPair) {
        pushAudio(params.currentTarget.minimalPairAudio);
        pushImage(params.currentTarget.minimalPairImage);
      }
    }

    pushAudio(params.currentTarget.minimalPairAudio);
    pushAudio(params.currentTarget.southernModelAudio);
    pushImage(params.currentTarget.minimalPairImage);
  }

  return {
    audioUrls: Array.from(audioSet),
    imageUrls: Array.from(imageSet),
  };
}

export function normalizeStoryMatchText(raw: string | null | undefined): string {
  if (!raw) return '';
  const cleaned = normalizeVietnameseText(raw)
    .toLocaleLowerCase('vi-VN')
    .replace(/[^\p{L}\p{N}\p{M}\s]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
  return canonicalizeVietnameseTextOrthography(cleaned);
}

export function buildPeerDialogicExpansionPrompt(
  target: Pick<GameTargetItem, 'targetText' | 'topic' | 'dialoguePrompt'>,
  activeTargetText?: string | null,
): string | null {
  const prompt = target.dialoguePrompt?.trim() ?? '';
  if (!prompt) return null;
  const spokenLine = (activeTargetText || target.targetText).trim();
  const topicLabel = target.topic?.trim() || 'làng quê';
  return `Gợi ý mở rộng chuyện kể: Sau khi đọc câu “${spokenLine}”, con thử kể thêm cho Chim Chích nghe một điều vui quanh chủ đề ${topicLabel} nhé!`;
}

export function resolveEffectiveStoryBranches(
  target: GameTargetItem,
  stageId: string,
  shouldHideText: boolean,
): readonly StoryBranchChoice[] {
  if (shouldHideText) return [];
  if (target.storyBranches && target.storyBranches.length >= 2) {
    return target.storyBranches.slice(0, 3);
  }
  if (stageId === 'STAGE_5_DIALOGUE_STORY') {
    const altTarget =
      target.minimalPairText && target.minimalPairText.trim().length > 0
        ? target.minimalPairText.trim()
        : 'em nhỏ đội nón lá nhé';
    return [
      {
        id: 'branch-a',
        label: 'Nhánh A · Qua cầu sen',
        targetText: target.targetText,
        promptImage: target.promptImage ?? null,
        modelAudio: target.modelAudio,
        outcomeText:
          'Chim Chích nhảy qua cầu lá sen hồng, mở cổng làng đón ánh trăng vàng!',
      },
      {
        id: 'branch-b',
        label: 'Nhánh B · Ghé bến tre',
        targetText: altTarget,
        promptImage: target.minimalPairImage ?? target.promptImage ?? null,
        modelAudio: target.minimalPairAudio ?? target.modelAudio,
        outcomeText:
          'Chim Chích ghé bến tre xanh rì, thắp đèn đom đóm sáng rực dòng suối!',
      },
    ];
  }
  return [];
}

export function matchSpokenStoryBranch(
  branches: readonly StoryBranchChoice[],
  liveHeardText?: string | null,
  finalTranscript?: string | null,
): StoryBranchChoice | null {
  if (branches.length < 2) return null;
  const candidateTexts = [finalTranscript, liveHeardText]
    .map(t => normalizeStoryMatchText(t))
    .filter(Boolean);
  if (candidateTexts.length === 0) return null;

  for (const spoken of candidateTexts) {
    const spokenTokens = spoken.split(' ').filter(Boolean);
    let bestBranch: StoryBranchChoice | null = null;
    let bestScore = 0;
    let tie = false;

    for (const branch of branches) {
      const normTarget = normalizeStoryMatchText(branch.targetText);
      if (!normTarget) continue;
      if (spoken === normTarget || spoken.includes(normTarget)) {
        return branch;
      }
      const targetTokens = normTarget.split(' ').filter(Boolean);
      if (targetTokens.length === 0) continue;
      let hits = 0;
      for (const tok of targetTokens) {
        if (spokenTokens.includes(tok)) hits += 1;
      }
      const score = hits / targetTokens.length;
      if (hits >= 1 && score >= 0.5) {
        if (score > bestScore) {
          bestScore = score;
          bestBranch = branch;
          tie = false;
        } else if (score === bestScore) {
          tie = true;
        }
      }
    }

    if (bestBranch && !tie) {
      return bestBranch;
    }
  }
  return null;
}

export interface StoryQuestStageProps {
  apiUrl: string;
  currentTarget: GameTargetItem;
  phase: GameTurnPhase;
  hideChildTargetText: boolean;
  normalizedEnergy: number;
  isSpeaking: boolean;
  paused: boolean;
  reducedMotion: boolean;
  bannerMessage: string;
  voiceTurnResult: GameVoiceTurnResponseType | null;
  liveSpokenWordCount?: number;
  liveHeardText?: string;
  gateOpen?: boolean;
  celebrationSeq?: number;
  onReplayPrompt: () => void;
  onSelectStoryBranch?: (branchTargetText: string | null) => void;
}

interface LotusWaterRipple {
  x: number;
  y: number;
  rx: number;
  ry: number;
  alpha: number;
}

interface FireflyBurstMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  alpha: number;
  r: number;
}

function getSyllableStatusCopy(
  status: GameVoiceTurnResponseType['syllables'][number]['status']
): { badgeClass: string; hintLabel: string } {
  switch (status) {
    case 'EXACT':
      return { badgeClass: 'sg-karaoke-card sg-karaoke-exact', hintLabel: 'Sáng rõ' };
    case 'TONE_SHIFT':
      return { badgeClass: 'sg-karaoke-card sg-karaoke-near', hintLabel: 'Lưu ý dấu thanh' };
    case 'INITIAL_SHIFT':
      return { badgeClass: 'sg-karaoke-card sg-karaoke-near', hintLabel: 'Lưu ý âm đầu' };
    case 'RHYME_NEAR':
      return { badgeClass: 'sg-karaoke-card sg-karaoke-near', hintLabel: 'Gần khớp vần' };
    case 'MISSED':
      return { badgeClass: 'sg-karaoke-card sg-karaoke-invite', hintLabel: 'Đọc nối thêm nhé' };
  }
}

function drawGlowingLotusStone(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  isLit: boolean,
  label: string,
  bob: number
): void {
  const y = cy + bob;
  ctx.save();

  if (isLit) {
    const bloom = ctx.createRadialGradient(cx, y - 4, 4, cx, y - 4, 42);
    bloom.addColorStop(0, 'rgba(253, 224, 71, 0.72)');
    bloom.addColorStop(0.55, 'rgba(244, 114, 182, 0.42)');
    bloom.addColorStop(1, 'rgba(244, 114, 182, 0)');
    ctx.fillStyle = bloom;
    ctx.beginPath();
    ctx.arc(cx, y - 4, 42, 0, Math.PI * 2);
    ctx.fill();
  }

  // Shimmering water ring under lotus pad
  ctx.strokeStyle = isLit ? 'rgba(253, 224, 71, 0.65)' : 'rgba(125, 211, 252, 0.36)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.ellipse(cx, y + 6, 33, 9.5, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Emerald floating lotus leaf pad (Lá sen xanh)
  ctx.fillStyle = isLit ? '#16a34a' : '#15803d';
  ctx.beginPath();
  ctx.ellipse(cx, y + 3, 28, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#86efac';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Pink-Gold Lotus Petals (Đài Sen Phát Sáng)
  const petalSpread = [-17, -9, 0, 9, 17];
  for (let pIdx = 0; pIdx < petalSpread.length; pIdx++) {
    const px = petalSpread[pIdx]!;
    const petalH = pIdx === 2 ? 17 : pIdx === 1 || pIdx === 3 ? 14 : 11;
    ctx.fillStyle = isLit
      ? pIdx === 2
        ? '#fde047'
        : '#f472b6'
      : pIdx === 2
        ? '#fbcfe8'
        : '#ec4899';
    ctx.beginPath();
    ctx.moveTo(cx + px * 0.45 - 6, y + 2);
    ctx.quadraticCurveTo(cx + px, y - petalH, cx + px * 0.45 + 6, y + 2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = isLit ? '#fef9c3' : 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }

  // Golden lotus seed pod crown
  ctx.fillStyle = isLit ? '#facc15' : '#fde68a';
  ctx.beginPath();
  ctx.ellipse(cx, y + 1, 9, 3.2, 0, 0, Math.PI * 2);
  ctx.fill();

  if (label) {
    ctx.fillStyle = isLit ? '#fef08a' : '#e2e8f0';
    ctx.font = '800 18px Nunito, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(label, cx, y + 12);
  }
  ctx.restore();
}

function drawWoodenVillageStoryGate(
  ctx: CanvasRenderingContext2D,
  gateX: number,
  gateBaseY: number,
  openProgress: number
): void {
  ctx.save();
  const clampedOpen = Math.max(0, Math.min(1, openProgress));

  // Mossy village shore bank under Story Gate
  ctx.fillStyle = '#14532d';
  ctx.beginPath();
  ctx.ellipse(gateX, gateBaseY + 12, 74, 18, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#4ade80';
  ctx.lineWidth = 1.4;
  ctx.stroke();

  // Golden storybook light pouring out when GATE_OPEN swings open!
  if (clampedOpen > 0.04) {
    const beamGlow = ctx.createRadialGradient(
      gateX,
      gateBaseY - 34,
      6,
      gateX,
      gateBaseY - 34,
      92 * clampedOpen + 20
    );
    beamGlow.addColorStop(0, `rgba(254, 240, 138, ${(0.95 * clampedOpen).toFixed(2)})`);
    beamGlow.addColorStop(0.5, `rgba(250, 204, 21, ${(0.52 * clampedOpen).toFixed(2)})`);
    beamGlow.addColorStop(1, 'rgba(250, 204, 21, 0)');
    ctx.fillStyle = beamGlow;
    ctx.beginPath();
    ctx.arc(gateX, gateBaseY - 34, 92 * clampedOpen + 20, 0, Math.PI * 2);
    ctx.fill();

    // Warm sunbeam path onto the village stream
    ctx.fillStyle = `rgba(253, 224, 71, ${(0.28 * clampedOpen).toFixed(2)})`;
    ctx.beginPath();
    ctx.moveTo(gateX - 24, gateBaseY - 64);
    ctx.lineTo(gateX + 24, gateBaseY - 64);
    ctx.lineTo(gateX + 46, gateBaseY + 26);
    ctx.lineTo(gateX - 68, gateBaseY + 26);
    ctx.closePath();
    ctx.fill();
  }

  // Arch doorway interior backdrop
  ctx.fillStyle = clampedOpen > 0.2 ? '#fef08a' : '#1e293b';
  ctx.fillRect(gateX - 24, gateBaseY - 64, 48, 66);

  // Two swinging carved wooden doors (foreshorten smoothly as openProgress -> 1)
  const leafWidth = Math.max(4, 23 * (1 - clampedOpen * 0.82));
  ctx.fillStyle = '#92400e';
  ctx.strokeStyle = '#fde68a';
  ctx.lineWidth = 1.4;
  ctx.fillRect(gateX - 24, gateBaseY - 63, leafWidth, 65);
  ctx.strokeRect(gateX - 24, gateBaseY - 63, leafWidth, 65);
  ctx.fillRect(gateX + 24 - leafWidth, gateBaseY - 63, leafWidth, 65);
  ctx.strokeRect(gateX + 24 - leafWidth, gateBaseY - 63, leafWidth, 65);

  // Brass door ring knockers
  if (clampedOpen < 0.75) {
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(gateX - 24 + leafWidth * 0.72, gateBaseY - 30, 3.2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(gateX + 24 - leafWidth * 0.72, gateBaseY - 30, 3.2, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Carved ironwood gate pillars & horizontal beam
  ctx.fillStyle = '#78350f';
  ctx.fillRect(gateX - 33, gateBaseY - 72, 9, 76);
  ctx.fillRect(gateX + 24, gateBaseY - 72, 9, 76);
  ctx.fillRect(gateX - 36, gateBaseY - 72, 72, 9);

  // Curved traditional Vietnamese tiled village roof (Mái ngói cổ tích)
  ctx.fillStyle = '#dc2626';
  ctx.beginPath();
  ctx.moveTo(gateX - 48, gateBaseY - 70);
  ctx.quadraticCurveTo(gateX - 28, gateBaseY - 94, gateX, gateBaseY - 102);
  ctx.quadraticCurveTo(gateX + 28, gateBaseY - 94, gateX + 48, gateBaseY - 70);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Golden roof crest pearl
  ctx.fillStyle = '#facc15';
  ctx.beginPath();
  ctx.arc(gateX, gateBaseY - 105, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawHoppingChichWithNonLa(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  hopTilt: number,
  celebrating: boolean
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(hopTilt);

  // Soft golden aura around Chim Chích
  const glow = ctx.createRadialGradient(0, -14, 4, 0, -14, celebrating ? 32 : 24);
  glow.addColorStop(0, 'rgba(253, 224, 71, 0.65)');
  glow.addColorStop(1, 'rgba(253, 224, 71, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(0, -14, celebrating ? 32 : 24, 0, Math.PI * 2);
  ctx.fill();

  // Little orange bird feet
  ctx.strokeStyle = '#ea580c';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-5, -2);
  ctx.lineTo(-6, 3);
  ctx.moveTo(5, -2);
  ctx.lineTo(6, 3);
  ctx.stroke();

  // Round golden Chim Chích body
  const bodyGrad = ctx.createRadialGradient(-4, -18, 3, 0, -14, 16);
  bodyGrad.addColorStop(0, '#fef08a');
  bodyGrad.addColorStop(0.7, '#facc15');
  bodyGrad.addColorStop(1, '#eab308');
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.arc(0, -14, 14.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = 1.8;
  ctx.strokeStyle = '#78350f';
  ctx.stroke();

  // Cream belly & fluttering wing
  ctx.fillStyle = '#fffbeb';
  ctx.beginPath();
  ctx.ellipse(2, -11, 8.5, 7, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#f59e0b';
  ctx.beginPath();
  ctx.ellipse(-8, -13, 5.5, 8, celebrating ? -0.55 : -0.2, 0, Math.PI * 2);
  ctx.fill();

  // Sparkling eyes, rosy cheek & happy beak
  ctx.fillStyle = '#1e293b';
  ctx.beginPath();
  ctx.arc(4.5, -17, 2.1, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(5.1, -17.7, 0.75, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(244, 63, 94, 0.45)';
  ctx.beginPath();
  ctx.arc(2, -13.5, 2.4, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ea580c';
  ctx.beginPath();
  ctx.moveTo(12, -16.5);
  ctx.lineTo(18.5, -14.2);
  ctx.lineTo(12, -12);
  ctx.closePath();
  ctx.fill();

  // Conical Vietnamese Nón Lá hat perched on Chim Chích + pink silk chin ribbon
  ctx.strokeStyle = '#f43f5e';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-7, -23);
  ctx.quadraticCurveTo(1, -15, 8, -23);
  ctx.stroke();

  const hatGrad = ctx.createLinearGradient(-19, -39, 19, -23);
  hatGrad.addColorStop(0, '#fef9c3');
  hatGrad.addColorStop(0.65, '#fde047');
  hatGrad.addColorStop(1, '#ca8a04');
  ctx.fillStyle = hatGrad;
  ctx.beginPath();
  ctx.moveTo(-19, -24);
  ctx.lineTo(0, -39);
  ctx.lineTo(19, -24);
  ctx.quadraticCurveTo(0, -20, -19, -24);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 1.7;
  ctx.strokeStyle = '#78350f';
  ctx.stroke();

  ctx.strokeStyle = 'rgba(120, 53, 15, 0.45)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, -39);
  ctx.lineTo(-9, -23);
  ctx.moveTo(0, -39);
  ctx.lineTo(0, -22.2);
  ctx.moveTo(0, -39);
  ctx.lineTo(9, -23);
  ctx.stroke();

  ctx.restore();
}

export function StoryQuestStage({
  apiUrl,
  currentTarget,
  phase,
  hideChildTargetText,
  normalizedEnergy,
  isSpeaking,
  paused,
  reducedMotion,
  bannerMessage,
  voiceTurnResult,
  liveSpokenWordCount = 0,
  liveHeardText = '',
  gateOpen = false,
  celebrationSeq = 0,
  onReplayPrompt,
  onSelectStoryBranch,
}: StoryQuestStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bgImgRef = useRef<HTMLImageElement | null>(null);
  const prevCelebrationSeqRef = useRef(celebrationSeq);
  const onSelectStoryBranchRef = useRef(onSelectStoryBranch);
  onSelectStoryBranchRef.current = onSelectStoryBranch;
  const [celebrationGateHold, setCelebrationGateHold] = useState(false);
  const [selectedBranchId, setSelectedBranchId] = useState<string | null>(null);

  useEffect(() => {
    setSelectedBranchId(null);
    onSelectStoryBranchRef.current?.(null);
  }, [currentTarget.exerciseId]);

  useEffect(() => {
    if (celebrationSeq > prevCelebrationSeqRef.current) {
      prevCelebrationSeqRef.current = celebrationSeq;
      setCelebrationGateHold(true);
      const timer = setTimeout(() => {
        setCelebrationGateHold(false);
      }, 520);
      return () => clearTimeout(timer);
    }
    prevCelebrationSeqRef.current = celebrationSeq;
    return undefined;
  }, [celebrationSeq]);

  const stageId = useMemo(() => inferCurriculumStage(currentTarget), [currentTarget]);
  const stageMeta = CURRICULUM_STAGE_META[stageId];
  const shouldHideText = hideChildTargetText;

  const effectiveBranches = useMemo(
    () => resolveEffectiveStoryBranches(currentTarget, stageId, shouldHideText),
    [currentTarget, stageId, shouldHideText],
  );

  const selectedBranch = useMemo(
    () =>
      selectedBranchId
        ? (effectiveBranches.find(b => b.id === selectedBranchId) ?? null)
        : null,
    [effectiveBranches, selectedBranchId],
  );

  const activeTargetText = selectedBranch?.targetText ?? currentTarget.targetText;

  const effectiveVoiceTurnResult = useMemo(() => {
    if (!voiceTurnResult) return null;
    if (!selectedBranch) return voiceTurnResult;
    const resultTargetJoined = voiceTurnResult.syllables
      .map(s => s.targetSyllable)
      .join(' ')
      .trim();
    if (!resultTargetJoined) return voiceTurnResult;
    return normalizeStoryMatchText(resultTargetJoined) ===
      normalizeStoryMatchText(activeTargetText)
      ? voiceTurnResult
      : null;
  }, [activeTargetText, selectedBranch, voiceTurnResult]);

  const voiceMatchedBranch = useMemo(
    () =>
      matchSpokenStoryBranch(
        effectiveBranches,
        liveHeardText,
        effectiveVoiceTurnResult?.sanitizedTranscript ?? null,
      ),
    [effectiveBranches, effectiveVoiceTurnResult?.sanitizedTranscript, liveHeardText],
  );

  const rawSyllables = useMemo(
    () => activeTargetText.trim().split(/\s+/).filter(Boolean),
    [activeTargetText]
  );

  const isGateOpen =
    celebrationGateHold ||
    gateOpen ||
    effectiveVoiceTurnResult?.outcome === 'BULLSEYE' ||
    effectiveVoiceTurnResult?.outcome === 'CLOSE_HIT';

  const alignedMatchedCount = useMemo(() => {
    if (!effectiveVoiceTurnResult?.syllables?.length) return 0;
    let count = 0;
    for (const s of effectiveVoiceTurnResult.syllables) {
      if (s.status !== 'MISSED') count += 1;
    }
    return count;
  }, [effectiveVoiceTurnResult]);

  const effectiveSpokenSteps = isGateOpen
    ? rawSyllables.length
    : Math.min(rawSyllables.length, Math.max(0, liveSpokenWordCount, alignedMatchedCount));

  const targetCanvasKey = `${currentTarget.exerciseId}::${activeTargetText}`;

  const liveCanvasPropsRef = useRef({
    rawSyllables,
    shouldHideText,
    effectiveSpokenSteps,
    isGateOpen,
    isSpeaking,
    normalizedEnergy,
    paused,
    reducedMotion,
    exerciseId: targetCanvasKey,
  });
  liveCanvasPropsRef.current = {
    rawSyllables,
    shouldHideText,
    effectiveSpokenSteps,
    isGateOpen,
    isSpeaking,
    normalizedEnergy,
    paused,
    reducedMotion,
    exerciseId: targetCanvasKey,
  };

  const mascotSrc =
    isGateOpen
      ? '/assets/4d/mascot-chich-celebrate-4d.png'
      : phase === 'WAIT_SPEECH' || isSpeaking
        ? '/assets/4d/mascot-chich-listen-4d.png'
        : '/assets/4d/mascot-chich-idle-4d.png';

  const resolvedPromptImg = resolveMediaHref(
    apiUrl,
    selectedBranch?.promptImage ?? currentTarget.promptImage,
  );
  const storySceneStep = isGateOpen ? 3 : phase === 'WAIT_SPEECH' || isSpeaking ? 2 : 1;
  const activeBranch = useMemo(() => {
    if (effectiveBranches.length < 2) return null;
    if (voiceMatchedBranch) return voiceMatchedBranch;
    if (selectedBranch) return selectedBranch;
    if (isGateOpen) {
      return effectiveBranches[0] ?? null;
    }
    return null;
  }, [effectiveBranches, isGateOpen, selectedBranch, voiceMatchedBranch]);

  const dialogueQuestion =
    currentTarget.dialoguePrompt && currentTarget.dialoguePrompt.trim().length > 0
      ? currentTarget.dialoguePrompt.trim()
      : `Tình huống chủ đề ${currentTarget.topic}: Con hãy nói từng tiếng để Chim Chích nhảy qua đài sen mở cổng truyện nhé!`;

  const peerExpansionPrompt = useMemo(
    () => buildPeerDialogicExpansionPrompt(currentTarget, activeTargetText),
    [activeTargetText, currentTarget],
  );

  const selectBranchAtIndex = useCallback(
    (bIdx: number) => {
      const branch = effectiveBranches[bIdx];
      if (!branch) return;
      setSelectedBranchId(branch.id);
      onSelectStoryBranchRef.current?.(branch.targetText);
      if (
        bIdx === 0 &&
        normalizeStoryMatchText(branch.targetText) ===
          normalizeStoryMatchText(currentTarget.targetText)
      ) {
        onReplayPrompt();
      }
    },
    [currentTarget.targetText, effectiveBranches, onReplayPrompt],
  );

  useEffect(() => {
    if (typeof window === 'undefined' || effectiveBranches.length < 2 || paused || phase === 'PAUSED') {
      return;
    }
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.ctrlKey || ev.altKey || ev.metaKey || ev.repeat || ev.defaultPrevented) return;
      if (isKeyboardEditableOrInteractiveTarget(ev.target)) return;
      if (ev.key === '1' || ev.key === '2') {
        ev.preventDefault();
        selectBranchAtIndex(ev.key === '1' ? 0 : 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [effectiveBranches.length, paused, phase, selectBranchAtIndex]);

  const preloadedBranchImagesRef = useRef<Map<string, HTMLImageElement>>(new Map());

  useEffect(() => {
    if (paused || phase === 'PAUSED' || isSpeaking) return;
    const assets = collectStoryBranchAssetPreloadUrls({
      apiUrl,
      currentTarget,
      branches: effectiveBranches,
    });
    if (assets.audioUrls.length > 0) {
      preloadAudioUrls(assets.audioUrls);
    }
    if (typeof window !== 'undefined' && typeof Image !== 'undefined') {
      for (const imgUrl of assets.imageUrls) {
        if (preloadedBranchImagesRef.current.has(imgUrl)) continue;
        if (preloadedBranchImagesRef.current.size >= 32) {
          const oldest = preloadedBranchImagesRef.current.keys().next().value;
          if (oldest) preloadedBranchImagesRef.current.delete(oldest);
        }
        try {
          const img = new Image();
          img.decoding = 'async';
          img.src = imgUrl;
          preloadedBranchImagesRef.current.set(imgUrl, img);
        } catch {
          // Ignore image constructor failures in headless environments.
        }
      }
    }
  }, [apiUrl, currentTarget, effectiveBranches, isSpeaking, paused, phase]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof Image === 'undefined') return;
    const img = new Image();
    img.decoding = 'async';
    img.src = '/assets/4d/game-g3-story-stage-4d.png';
    img.onload = () => {
      bgImgRef.current = img;
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof canvas.getContext !== 'function') return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId: number | null = null;
    let tick = 0;
    let lastMs: number | null = null;

    const fireflies = Array.from({ length: 16 }, (_, i) => ({
      x: (i * 67 + 35) % 920,
      y: 26 + ((i * 37) % 108),
      r: 2.1 + (i % 3) * 1.2,
      phase: i * 0.7,
    }));

    const ripples: LotusWaterRipple[] = [];
    const burstFireflies: FireflyBurstMote[] = [];
    let trackedExerciseId = liveCanvasPropsRef.current.exerciseId;
    let currentAnchorIdx = 0;
    let hopFromPos = { x: 74, y: 176 };
    let hopToPos = { x: 74, y: 176 };
    let hopProgress = 1;
    let gateOpenAnim = liveCanvasPropsRef.current.isGateOpen ? 1 : 0;

    const computeAnchorPosition = (
      anchorIdx: number,
      stoneCount: number
    ): { x: number; y: number } => {
      const startShore = { x: 74, y: 176 };
      const gateThreshold = { x: 786, y: 166 };
      if (anchorIdx <= 0) return startShore;
      if (anchorIdx > stoneCount) return gateThreshold;
      const idx = anchorIdx - 1;
      const spanStart = 178;
      const spanEnd = 706;
      const u = stoneCount === 1 ? 0.5 : idx / (stoneCount - 1);
      const x = spanStart + (spanEnd - spanStart) * u;
      const arcY = 188 - Math.sin(((idx + 0.5) / stoneCount) * Math.PI) * 26;
      return { x, y: arcY };
    };

    const spawnLandingEffects = (lx: number, ly: number, reduced: boolean) => {
      ripples.push({ x: lx, y: ly + 5, rx: 16, ry: 5, alpha: 0.9 });
      const count = reduced ? 4 : 10;
      for (let k = 0; k < count; k++) {
        const ang = (Math.PI * 2 * k) / count;
        burstFireflies.push({
          x: lx,
          y: ly - 10,
          vx: Math.cos(ang) * (45 + (k % 3) * 22),
          vy: Math.sin(ang) * 32 - 36,
          alpha: 1,
          r: k % 2 === 0 ? 3.5 : 2.4,
        });
      }
    };

    const draw = (nowMs?: number) => {
      const p = liveCanvasPropsRef.current;
      const w = canvas.width;
      const h = canvas.height;
      tick += 1;
      const now = nowMs ?? (typeof performance !== 'undefined' ? performance.now() : Date.now());
      const dtSec = lastMs === null ? 0 : Math.min(0.05, Math.max(0, (now - lastMs) / 1000));
      lastMs = now;

      const stoneCount = Math.max(1, p.rawSyllables.length);
      if (trackedExerciseId !== p.exerciseId) {
        trackedExerciseId = p.exerciseId;
        currentAnchorIdx = 0;
        hopFromPos = computeAnchorPosition(0, stoneCount);
        hopToPos = hopFromPos;
        hopProgress = 1;
        gateOpenAnim = 0;
      }

      const desiredAnchorIdx = p.isGateOpen
        ? stoneCount + 1
        : Math.min(stoneCount, Math.max(0, p.effectiveSpokenSteps));

      if (desiredAnchorIdx !== currentAnchorIdx) {
        const curRenderPos =
          hopProgress < 1
            ? {
                x: hopFromPos.x + (hopToPos.x - hopFromPos.x) * hopProgress,
                y: hopFromPos.y + (hopToPos.y - hopFromPos.y) * hopProgress,
              }
            : computeAnchorPosition(currentAnchorIdx, stoneCount);
        currentAnchorIdx = desiredAnchorIdx;
        hopFromPos = curRenderPos;
        hopToPos = computeAnchorPosition(desiredAnchorIdx, stoneCount);
        hopProgress = p.reducedMotion ? 1 : 0;
        if (desiredAnchorIdx > 0) {
          spawnLandingEffects(hopToPos.x, hopToPos.y, p.reducedMotion);
        }
      }

      if (!p.paused && hopProgress < 1) {
        hopProgress = Math.min(1, hopProgress + dtSec * 3.8);
      }
      const targetGateOpen = p.isGateOpen ? 1 : 0;
      gateOpenAnim = p.reducedMotion
        ? targetGateOpen
        : gateOpenAnim + (targetGateOpen - gateOpenAnim) * Math.min(1, dtSec * 6.5 || 0.16);

      // 1. Twilight Village Sky & Backdrop
      ctx.clearRect(0, 0, w, h);
      const bg = bgImgRef.current;
      if (bg && bg.complete && bg.naturalWidth > 0) {
        ctx.drawImage(bg, 0, 0, w, h);
        const overlay = ctx.createLinearGradient(0, 0, 0, h);
        overlay.addColorStop(0, 'rgba(15, 23, 42, 0.28)');
        overlay.addColorStop(0.55, 'rgba(15, 23, 42, 0.42)');
        overlay.addColorStop(1, 'rgba(8, 47, 73, 0.78)');
        ctx.fillStyle = overlay;
        ctx.fillRect(0, 0, w, h);
      } else {
        const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
        skyGrad.addColorStop(0, '#1e1b4b');
        skyGrad.addColorStop(0.52, '#0f172a');
        skyGrad.addColorStop(1, '#0c4a6e');
        ctx.fillStyle = skyGrad;
        ctx.fillRect(0, 0, w, h);
      }

      // 2. Shimmering Village Stream across lower stage
      const streamGrad = ctx.createLinearGradient(0, 134, 0, h);
      streamGrad.addColorStop(0, 'rgba(14, 116, 144, 0.48)');
      streamGrad.addColorStop(0.5, 'rgba(3, 105, 161, 0.64)');
      streamGrad.addColorStop(1, 'rgba(15, 23, 42, 0.84)');
      ctx.fillStyle = streamGrad;
      ctx.fillRect(0, 134, w, h - 134);

      // Animated moonlight water wave highlights
      ctx.save();
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.24)';
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'round';
      for (let row = 0; row < 4; row++) {
        const wy = 148 + row * 22;
        const shift = p.reducedMotion || p.paused ? 0 : (tick * (0.7 + row * 0.25)) % 140;
        for (let wx = -shift; wx < w; wx += 140) {
          ctx.beginPath();
          ctx.moveTo(wx + 14, wy);
          ctx.quadraticCurveTo(wx + 42, wy - 3, wx + 72, wy);
          ctx.stroke();
        }
      }
      ctx.restore();

      // Left grassy shore launch pad
      ctx.save();
      ctx.fillStyle = '#14532d';
      ctx.beginPath();
      ctx.ellipse(68, 184, 62, 16, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#4ade80';
      ctx.lineWidth = 1.4;
      ctx.stroke();
      ctx.restore();

      // 3. Expanding Water Ripples
      for (let i = ripples.length - 1; i >= 0; i--) {
        const rp = ripples[i]!;
        ctx.save();
        ctx.strokeStyle = `rgba(253, 224, 71, ${Math.max(0, rp.alpha).toFixed(2)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(rp.x, rp.y, rp.rx, rp.ry, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
        if (!p.paused) {
          rp.rx += dtSec * 52;
          rp.ry += dtSec * 15;
          rp.alpha -= dtSec * 1.45;
        }
        if (rp.alpha <= 0.03) {
          ripples.splice(i, 1);
        }
      }

      // 4. Wooden Village Story Gate (Cổng Làng Cổ Tích) on right bank
      drawWoodenVillageStoryGate(ctx, 832, 174, gateOpenAnim);

      // 5. N Glowing Pink-Gold Lotus Stepping Stones (Đài Sen Phát Sáng)
      for (let idx = 0; idx < stoneCount; idx++) {
        const pos = computeAnchorPosition(idx + 1, stoneCount);
        const isLit = p.isGateOpen || idx < p.effectiveSpokenSteps;
        const bob =
          p.reducedMotion || p.paused ? 0 : Math.sin(tick * 0.055 + idx * 0.9) * 2.4;
        const stoneLabel = p.shouldHideText
          ? `${idx + 1}`
          : (p.rawSyllables[idx] ?? '');
        drawGlowingLotusStone(ctx, pos.x, pos.y, isLit, stoneLabel, bob);
      }

      // 6. Chim Chích wearing Nón Lá hopping stone-by-stone in a spring parabola
      const easedHop = 1 - Math.pow(1 - hopProgress, 2);
      const parabolaLift = hopProgress < 1 ? -Math.sin(hopProgress * Math.PI) * 44 : 0;
      const idleBob =
        hopProgress >= 1 && !p.reducedMotion && !p.paused ? Math.sin(tick * 0.07) * 2.2 : 0;
      const chichX = hopFromPos.x + (hopToPos.x - hopFromPos.x) * easedHop;
      const chichY =
        hopFromPos.y + (hopToPos.y - hopFromPos.y) * easedHop + parabolaLift + idleBob;
      const hopTilt =
        hopProgress < 1 && !p.reducedMotion ? Math.cos(hopProgress * Math.PI) * -0.18 : 0;

      drawHoppingChichWithNonLa(ctx, chichX, chichY - 2, hopTilt, p.isGateOpen);

      // 7. Ambient & Burst Fireflies
      for (const f of fireflies) {
        const driftX = p.reducedMotion || p.paused ? 0 : Math.sin(tick * 0.025 + f.phase) * 14;
        const driftY = p.reducedMotion || p.paused ? 0 : Math.cos(tick * 0.03 + f.phase) * 8;
        const glowRadius = f.r + (p.isSpeaking ? Math.min(3.2, p.normalizedEnergy * 3.2) : 0);
        ctx.save();
        ctx.fillStyle = 'rgba(253, 224, 71, 0.78)';
        ctx.beginPath();
        ctx.arc(f.x + driftX, f.y + driftY, glowRadius, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      for (let i = burstFireflies.length - 1; i >= 0; i--) {
        const bf = burstFireflies[i]!;
        ctx.save();
        ctx.globalAlpha = Math.max(0, bf.alpha);
        ctx.fillStyle = '#fef08a';
        ctx.beginPath();
        ctx.arc(bf.x, bf.y, bf.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        if (!p.paused) {
          bf.x += bf.vx * dtSec;
          bf.y += bf.vy * dtSec;
          bf.vy += 65 * dtSec;
          bf.alpha -= dtSec * 1.6;
        }
        if (bf.alpha <= 0.04) {
          burstFireflies.splice(i, 1);
        }
      }
    };

    draw();
    if (!reducedMotion && !paused && typeof requestAnimationFrame === 'function') {
      const loop = (now: number) => {
        draw(now);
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
    isSpeaking,
    normalizedEnergy,
    effectiveSpokenSteps,
    isGateOpen,
    targetCanvasKey,
    shouldHideText,
  ]);

  return (
    <div className="sg-g3-story-stage" data-testid="game-story-quest-stage">
      <div className="sg-g3-foreground">
        <div className="sg-g3-story-strip" aria-label="Ba cảnh truyện làng quê">
          <div
            className={
              storySceneStep >= 1
                ? 'sg-g3-scene-step sg-g3-scene-step-active'
                : 'sg-g3-scene-step'
            }
          >
            <PopIcon name="volume-wave" size={15} />
            <span>Cảnh 1 · Chim Chích hỏi</span>
          </div>
          <div
            className={
              storySceneStep >= 2
                ? 'sg-g3-scene-step sg-g3-scene-step-active'
                : 'sg-g3-scene-step'
            }
          >
            <PopIcon name="mic" size={15} />
            <span>Cảnh 2 · Nhảy đài sen</span>
          </div>
          <div
            className={
              storySceneStep >= 3
                ? 'sg-g3-scene-step sg-g3-scene-step-active'
                : 'sg-g3-scene-step'
            }
          >
            <PopIcon name="sparkles" size={15} />
            <span>Cảnh 3 · Mở cổng truyện</span>
          </div>
        </div>

        <div className="sg-g3-backdrop-wrap" aria-hidden="true">
          <canvas
            ref={canvasRef}
            width={920}
            height={240}
            data-testid="g3-story-canvas"
            className="sg-4d-canvas sg-g3-story-canvas"
          />
        </div>

        <div className="sg-g3-dialogue-row">
          <div className="sg-g3-chich-avatar-wrap">
            <img
              src={mascotSrc}
              alt="Chim Chích kể chuyện"
              width={88}
              height={88}
              className="sg-g3-chich-img"
            />
            <span className="sg-g3-stage-pill">
              <PopIcon name="book" size={13} />
              <span>{stageMeta.shortLabel}</span>
            </span>
          </div>

          <div className="sg-g3-speech-bubble" data-testid="g3-dialogue-bubble">
            <div className="sg-g3-bubble-eyebrow">
              <PopIcon name="chat" size={15} />
              <span>Trò chuyện cùng Chim Chích</span>
            </div>
            <p className="sg-g3-bubble-prompt">{dialogueQuestion}</p>
            <p className="sg-g3-bubble-sub">{bannerMessage}</p>
            {peerExpansionPrompt && !shouldHideText && (
              <p className="sg-g3-inline-tip" data-testid="g3-peer-expansion-prompt">
                {peerExpansionPrompt}
              </p>
            )}
          </div>
        </div>

        <div data-testid="game-target-card" className="sg-target-card sg-g3-karaoke-panel">
          <div className="sg-g3-target-head">
            <div className="sg-target-meta">
              <PopIcon name="sparkles" size={15} />
              <span>Đọc theo từng tiếng</span>
            </div>
            <button
              type="button"
              data-testid="game-replay-audio-btn"
              className="sg-replay-btn"
              onClick={onReplayPrompt}
              disabled={phase === 'PAUSED'}
            >
              <PopIcon name="volume-wave" size={18} />
              <span>Nghe lại mẫu</span>
            </button>
          </div>

          <div className="sg-target-main-row sg-g3-main-row">
            {resolvedPromptImg && (
              <img
                src={resolvedPromptImg}
                alt={shouldHideText ? '' : activeTargetText}
                width={64}
                height={64}
                className="sg-target-img"
              />
            )}

            <div className="sg-target-copy-col">
              <div
                className="sg-g3-karaoke-strip"
                data-testid={shouldHideText ? 'g3-karaoke-strip' : 'game-target-text'}
                role="list"
                aria-label="Đọc theo từng tiếng"
              >
                {rawSyllables.map((syllable, idx) => {
                  const aligned = effectiveVoiceTurnResult?.syllables[idx];
                  const copy = aligned ? getSyllableStatusCopy(aligned.status) : null;
                  const isLiveHit = !aligned && idx < liveSpokenWordCount;
                  const isExact = aligned?.status === 'EXACT' || isLiveHit || isGateOpen;
                  const isMissed = !isGateOpen && aligned?.status === 'MISSED';
                  return (
                    <div
                      key={`${idx}-${syllable}`}
                      role="listitem"
                      data-testid={`g3-syllable-${idx}`}
                      className={
                        isExact
                          ? 'sg-karaoke-card sg-karaoke-exact'
                          : !aligned
                            ? 'sg-karaoke-card'
                            : isMissed
                              ? 'sg-karaoke-card sg-karaoke-invite'
                              : 'sg-karaoke-card sg-karaoke-near'
                      }
                    >
                      <PopIcon name={isExact ? 'star' : 'sparkles'} size={15} />
                      <span className="sg-karaoke-word">
                        {shouldHideText ? `Nhịp ${idx + 1}` : syllable}
                      </span>
                      {(copy || isLiveHit || isGateOpen) && (
                        <small className="sg-karaoke-hint">
                          {copy ? copy.hintLabel : 'Đã bắt nhịp!'}
                        </small>
                      )}
                    </div>
                  );
                })}
              </div>
              {effectiveBranches.length >= 2 && (
                <div
                  className="sg-g3-branch-strip"
                  data-testid="g3-branch-strip"
                  role="group"
                  aria-label="Chọn nhánh kể chuyện làng quê"
                >
                  {effectiveBranches.map((branch, bIdx) => {
                    const isMatched = activeBranch?.id === branch.id;
                    const branchImg = resolveMediaHref(apiUrl, branch.promptImage ?? null);
                    return (
                      <button
                        key={branch.id}
                        type="button"
                        aria-pressed={isMatched}
                        data-testid={`g3-branch-option-${branch.id}`}
                        className={
                          isMatched
                            ? 'sg-g3-branch-card sg-g3-branch-card-active'
                            : 'sg-g3-branch-card'
                        }
                        onClick={() => selectBranchAtIndex(bIdx)}
                      >
                        {branchImg ? (
                          <img
                            src={branchImg}
                            alt=""
                            aria-hidden="true"
                            width={32}
                            height={32}
                            className="sg-g3-branch-thumb"
                          />
                        ) : (
                          <span className="sg-g3-branch-icon" aria-hidden="true">
                            <PopIcon name={bIdx === 0 ? 'compass' : 'sparkles'} size={15} />
                          </span>
                        )}
                        <span className="sg-g3-branch-copy">
                          <small className="sg-g3-branch-label">{branch.label}</small>
                          <strong className="sg-g3-branch-target">{`“${branch.targetText}”`}</strong>
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
              {activeBranch ? (
                <p className="sg-g3-branch-outcome" data-testid="g3-branch-outcome" role="status">
                  <PopIcon name="sparkles" size={14} />
                  <span>{activeBranch.outcomeText}</span>
                </p>
              ) : !shouldHideText && liveHeardText ? (
                <p className="sg-g3-inline-tip">
                  Chim Chích đang lắng nghe bé kể từng chữ để mở cổng làng...
                </p>
              ) : !shouldHideText && effectiveBranches.length >= 2 ? (
                <p className="sg-g3-inline-tip">
                  Bé chạm chọn 1 nhánh truyện bên dưới hoặc đọc câu trên để mở cổng làng nhé!
                </p>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
