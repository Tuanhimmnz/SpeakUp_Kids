'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ExerciseSnapshot } from '@speakup/contracts';
import { preloadAudioUrls } from '../_ui/audio-preloader';
import { isLikelyMobileWebKitDevice } from '../_ui/ios-safe-audio';
import { configureCrossOriginSampleAudio } from '../_ui/kinetic-primitives';
import {
  DEFAULT_GUEST_SHOWCASE_DECK,
  selectDiverseShowcaseCards,
} from '../_ui/landing-showcase';
import { resolveMediaHref } from '../_ui/media-url';
import {
  createSamplePlaybackController,
  type SamplePlaybackController,
} from '../_ui/sample-playback-guard';
import { resumeSharedMediaAudioContext } from '../_ui/voice-visualizer';
import type { ChildExperienceTab, HomeChild } from './home-types';

export function useSampleAudioPlayer(params: {
  apiUrl: string;
  token: string;
  child: HomeChild | undefined;
  childId: string;
  exercises: ExerciseSnapshot[];
  exerciseId: string;
  exercise: ExerciseSnapshot | undefined;
  stage: string;
  busy: boolean;
  routineDoneOpen: boolean;
  childViewMode: ChildExperienceTab;
  playableHeroDeck: ExerciseSnapshot[];
  mountedRef: React.MutableRefObject<boolean>;
  onSelectExerciseId: (id: string) => void;
  onSessionNotice: (msg: string) => void;
}) {
  const {
    apiUrl,
    token,
    child,
    childId,
    exercises,
    exerciseId,
    exercise,
    stage,
    busy,
    routineDoneOpen,
    childViewMode,
    playableHeroDeck,
    mountedRef,
    onSelectExerciseId,
    onSessionNotice,
  } = params;

  const [playingModelAudio, setPlayingModelAudio] = useState(false);
  const [playingPreviewId, setPlayingPreviewId] = useState<string | null>(null);
  const [playbackRate, setPlaybackRate] = useState<0.8 | 1>(1);
  const [activeAudioEl, setActiveAudioEl] = useState<HTMLAudioElement | null>(null);
  const [speakerTailCooldown, setSpeakerTailCooldown] = useState(false);

  const modelAudioRef = useRef<HTMLAudioElement | null>(null);
  const samplePlaybackRef = useRef<SamplePlaybackController | null>(null);
  const lastAutoPlayedRoundRef = useRef('');
  const prevPracticeContextRef = useRef<{ childId: string; exerciseId: string }>({
    childId: '',
    exerciseId: '',
  });

  if (!samplePlaybackRef.current) {
    samplePlaybackRef.current = createSamplePlaybackController({
      speakerTailMs: 105,
      onStateChange: snap => {
        if (!mountedRef.current) return;
        setPlayingModelAudio(snap.isPlaying);
        setPlayingPreviewId(snap.playingItemKey);
        setSpeakerTailCooldown(snap.speakerTailCooldown);
        if (!snap.isPlaying) {
          setActiveAudioEl(null);
        }
      },
      onPlaybackError: message => {
        if (!mountedRef.current) return;
        onSessionNotice(message);
      },
    });
  }

  const stopModelAudio = useCallback(() => {
    samplePlaybackRef.current?.invalidate();
    setActiveAudioEl(null);
    setPlayingPreviewId(null);
    setPlayingModelAudio(false);
    setSpeakerTailCooldown(false);
  }, []);

  const releaseModelAudio = useCallback((silent = false) => {
    lastAutoPlayedRoundRef.current = '';
    samplePlaybackRef.current?.invalidate({ releaseElement: true, silent });
    modelAudioRef.current = null;
    setActiveAudioEl(null);
    setPlayingPreviewId(null);
    setPlayingModelAudio(false);
    setSpeakerTailCooldown(false);
  }, []);

  useEffect(() => {
    if (modelAudioRef.current) {
      try {
        modelAudioRef.current.playbackRate = playbackRate;
      } catch {
        // Ignore live playbackRate updates on unsupported media states.
      }
    }
  }, [playbackRate]);

  useEffect(() => {
    const prev = prevPracticeContextRef.current;
    prevPracticeContextRef.current = { childId, exerciseId };
    if (prev.childId !== childId) {
      stopModelAudio();
      return;
    }
    if (prev.exerciseId !== exerciseId) {
      const snap = samplePlaybackRef.current?.snapshot();
      const activeKey = snap?.playingItemKey ?? null;
      if ((activeKey !== null && activeKey !== exerciseId) || snap?.speakerTailCooldown) {
        stopModelAudio();
      }
    }
  }, [childId, exerciseId, stopModelAudio]);

  useEffect(() => {
    if (childViewMode === 'games' || childViewMode === 'stickers' || childViewMode === 'plan') {
      stopModelAudio();
    }
  }, [childViewMode, stopModelAudio]);

  const playModelPrompt = useCallback(
    (options?: { silentAutoplay?: boolean; targetExercise?: ExerciseSnapshot }) => {
      if (token && !options?.targetExercise && routineDoneOpen) return;
      const target = options?.targetExercise ?? exercise;
      if (!target?.modelAudio || busy || stage === 'RECORDING') return;
      const currentSnap = samplePlaybackRef.current?.snapshot();
      if (options?.targetExercise && currentSnap?.isPlaying && currentSnap.playingItemKey === target.id) {
        stopModelAudio();
        return;
      }
      if (
        options?.targetExercise &&
        options.targetExercise.id !== exerciseId &&
        exercises.some(item => item.id === options.targetExercise!.id)
      ) {
        onSelectExerciseId(options.targetExercise.id);
      }
      if (child?.id) {
        lastAutoPlayedRoundRef.current = `${child.id}:${target.id}`;
      }
      if (!options?.silentAutoplay) {
        resumeSharedMediaAudioContext();
        onSessionNotice('');
      }
      let audio = modelAudioRef.current;
      if (!audio) {
        audio = new Audio();
        modelAudioRef.current = audio;
      }
      setActiveAudioEl(audio);
      const resolvedAudioHref = resolveMediaHref(apiUrl, target.modelAudio);
      samplePlaybackRef.current?.startPlayback({
        itemKey: target.id,
        audio,
        src: resolvedAudioHref,
        playbackRate,
        silentAutoplay: options?.silentAutoplay,
        configureAudio: el => {
          configureCrossOriginSampleAudio(el, resolvedAudioHref);
        },
      });
    },
    [apiUrl, busy, child?.id, exercise, exerciseId, exercises, onSelectExerciseId, onSessionNotice, playbackRate, routineDoneOpen, stage, stopModelAudio, token],
  );

  useEffect(() => {
    if (!playingModelAudio) return;
    const stalledTimer = setTimeout(() => {
      const el = activeAudioEl ?? modelAudioRef.current;
      if (!el || el.ended || Boolean(el.error) || (el.paused && el.currentTime === 0)) {
        stopModelAudio();
      }
    }, 850);
    const maxPlaybackTimer = setTimeout(() => {
      stopModelAudio();
    }, 5500);
    return () => {
      clearTimeout(stalledTimer);
      clearTimeout(maxPlaybackTimer);
    };
  }, [activeAudioEl, playingModelAudio, stopModelAudio]);

  useEffect(() => {
    if (!speakerTailCooldown) return;
    const timer = setTimeout(() => {
      setSpeakerTailCooldown(false);
    }, 350);
    return () => clearTimeout(timer);
  }, [speakerTailCooldown]);

  useEffect(() => {
    if (isLikelyMobileWebKitDevice()) {
      return;
    }
    if (
      !token ||
      !child?.consentActive ||
      (child.ageBand === '7-8' && !child.assentGrantedAt) ||
      !exercise ||
      exercise.interactionMode !== 'LISTEN_REPEAT' ||
      !exercise.modelAudio ||
      stage !== 'IDLE' ||
      busy
    ) {
      return;
    }
    if (typeof navigator !== 'undefined' && 'userActivation' in navigator) {
      const activation = (navigator as Navigator & { userActivation?: { hasBeenActive?: boolean } })
        .userActivation;
      if (activation && activation.hasBeenActive === false) {
        return;
      }
    }
    const roundKey = `${child.id}:${exercise.id}`;
    if (lastAutoPlayedRoundRef.current === roundKey) return;
    lastAutoPlayedRoundRef.current = roundKey;
    playModelPrompt({ silentAutoplay: true });
  }, [busy, child?.ageBand, child?.assentGrantedAt, child?.consentActive, child?.id, exercise, playModelPrompt, stage, token]);

  useEffect(() => {
    if (token) return;
    const showcaseSource = exercises.length > 0 ? exercises : DEFAULT_GUEST_SHOWCASE_DECK;
    const showcaseCards = selectDiverseShowcaseCards(showcaseSource, 4);
    const urls: string[] = [];
    for (const card of playableHeroDeck) {
      if (card.modelAudio) urls.push(resolveMediaHref(apiUrl, card.modelAudio));
      if (card.southernModelAudio) urls.push(resolveMediaHref(apiUrl, card.southernModelAudio));
    }
    for (const card of showcaseCards) {
      if (card.modelAudio) urls.push(resolveMediaHref(apiUrl, card.modelAudio));
      if (card.southernModelAudio) urls.push(resolveMediaHref(apiUrl, card.southernModelAudio));
    }
    preloadAudioUrls(urls);
  }, [apiUrl, exercises, playableHeroDeck, token]);

  return {
    playingModelAudio,
    playingPreviewId,
    playbackRate,
    setPlaybackRate,
    activeAudioEl,
    speakerTailCooldown,
    samplePlaybackRef,
    stopModelAudio,
    releaseModelAudio,
    playModelPrompt,
  };
}
