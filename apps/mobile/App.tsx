import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  createAudioPlayer,
  setAudioModeAsync,
  type AudioPlayer,
} from 'expo-audio';
import { useFonts } from 'expo-font';
import {
  AdminOverviewResponse,
  AuthResponse,
  CANONICAL_PHONEME_GROUPS_10,
  CURRICULUM_STAGES,
  CURRICULUM_STAGE_META,
  ChildResponse,
  ConsentResponse,
  Exercise,
  GameSummaryResponse,
  OtpAuthResultResponse,
  OtpIssuedResponse,
  ProgressReportResponse,
  RecommendationResponse,
  StickerAlbumResponse,
  UserResponse,
  UserRole,
  VN_DATA_PROTECTION_COMPLIANCE,
  mapErrorCodeToVietnameseMessage,
  stepDeckExercise,
  type LearnerProfileType,
  type PhonemeContrastGroup10Type,
} from '@speakup/contracts';
import type { z } from 'zod';
import { API_BASE, clearRecordings, gateway } from './src/api';
import { MobileDailyPathPanel } from './src/components/MobileDailyPathPanel';
import { MobileTonightPlanCard } from './src/components/MobileTonightPlanCard';
import { MobileAdultGameSummary, MobileSpeechGamesPanel } from './src/components/speech-games-ui';
import {
  MOBILE_DAILY_GOAL_MINUTES_OPTIONS,
  MOBILE_LEARNER_PROFILE_LABELS,
  buildMobileChildProfileUpdatePayload,
  sharedMobilePendingTurnQueue,
  toggleMobileFocusPhonemePair,
} from './src/daily-path-mobile';
import { buildMobileTonightPlan } from './src/tonight-plan-mobile';
import {
  MOBILE_AA_COLORS,
  OtpCodeInput,
  ParentGatePrompt,
  PasswordStrengthMeter,
  StickerAlbumCard,
  shouldHideTargetTextInChildMode,
} from './src/components/ui-kit';
import {
  buildMobileAdultCompanionViewData,
  formatMobileFocusPairsLabelVi,
  resolveMobileBackgroundLockTransition,
  resolveMobileOpenAdultSettingsTransition,
} from './src/components/ui-kit-logic';
import { hasMobileMessage, message, resolveMobileErrorMessageVi } from './src/messages';
import {
  MOBILE_PHONOLOGICAL_PAIR_CHIPS,
  MOBILE_STAGE_CHIPS,
  applyMobileUnclearPlayerPlaybackRate,
  buildFilteredMobileDeck,
  buildMobileAttemptAudioStreamSource,
  buildMobileUnclearReviewPutPayload,
  extractMobileGuardianUnclearAttempts,
  isMobileAdminOrStudioRole,
  resolveMobileChildStageBadge,
  resolveMobileUnclearDefaultPlaybackRate,
  toggleMobileUnclearPlaybackRate,
  type ExerciseModeFilter,
  type ExercisePairFilter,
  type ExerciseStageFilter,
  type ExerciseUnitFilter,
  type MobileUnclearAttemptHistoryEntry,
  type MobileUnclearReviewPlaybackRate,
} from './src/practice';
import { PracticePanel } from './src/PracticePanel';
import { RequestScope } from './src/request-scope';
import { styles } from './src/styles';
import { Button } from './src/ui';

type ChildActivityTab = 'PRACTICE' | 'DAILY_PATH' | 'GAMES';

export default function App() {
  const [fontsLoaded] = useFonts({
    Nunito: require('./assets/fonts/nunito.ttf'),
    Literata: require('./assets/fonts/literata.ttf'),
  });
  const [ready, setReady] = useState(false);
  const [token, setToken] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [nickname, setNickname] = useState('');
  const [ageBand, setAgeBand] = useState<'4-6' | '7-8'>('4-6');
  const [children, setChildren] = useState<z.infer<typeof ChildResponse>[]>([]);
  const [childId, setChildId] = useState('');
  const [exercises, setExercises] = useState<z.infer<typeof Exercise>[]>([]);
  const [exerciseId, setExerciseId] = useState('');
  const [modeFilter, setModeFilter] = useState<ExerciseModeFilter>('ALL');
  const [unitFilter, setUnitFilter] = useState<ExerciseUnitFilter>('ALL');
  const [pairFilter, setPairFilter] = useState<ExercisePairFilter>('ALL');
  const [stageFilter, setStageFilter] = useState<ExerciseStageFilter>('ALL');
  const [deckSeed, setDeckSeed] = useState<number | null>(null);
  const [deckFiltersOpen, setDeckFiltersOpen] = useState(false);
  const [sessionRole, setSessionRole] = useState<z.infer<typeof UserRole> | null>(null);
  const [adminOverview, setAdminOverview] = useState<z.infer<typeof AdminOverviewResponse> | null>(
    null,
  );
  const [activityTab, setActivityTab] = useState<ChildActivityTab>('PRACTICE');
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [adultSectionUnlocked, setAdultSectionUnlocked] = useState(false);
  const [parentGateOpen, setParentGateOpen] = useState(false);
  const [companionHintOpen, setCompanionHintOpen] = useState(false);
  const [revealPictureCompanion, setRevealPictureCompanion] = useState(false);
  const [allowCloseOption, setAllowCloseOption] = useState(true);
  const [unlockedStickerIds, setUnlockedStickerIds] = useState<string[]>([]);
  const [gameSummary, setGameSummary] = useState<z.infer<typeof GameSummaryResponse> | null>(null);
  const [progress, setProgress] = useState<z.infer<typeof ProgressReportResponse> | null>(null);
  const [recommendations, setRecommendations] = useState<z.infer<
    typeof RecommendationResponse
  > | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [otpStep, setOtpStep] = useState<{
    purpose: 'REGISTER_VERIFY' | 'LOGIN_2FA';
    email: string;
    mfaPendingToken?: string;
    recipientMasked?: string;
  } | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [revocationPending, setRevocationPending] = useState<string | null>(null);
  const [assentDeclinedMap, setAssentDeclinedMap] = useState<Record<string, boolean>>({});
  const [practiceKey, setPracticeKey] = useState(0);
  const [editLearnerProfile, setEditLearnerProfile] =
    useState<LearnerProfileType>('NORTH_STANDARD');
  const [editDailyGoalMinutes, setEditDailyGoalMinutes] = useState<number>(5);
  const [editFocusPairs, setEditFocusPairs] = useState<string[]>(['l/n']);
  const [profileSavedNotice, setProfileSavedNotice] = useState<string>('');
  const [tonightGroupOverride, setTonightGroupOverride] =
    useState<PhonemeContrastGroup10Type | null>(null);
  const [unclearPlaybackRate, setUnclearPlaybackRate] =
    useState<MobileUnclearReviewPlaybackRate>(1.0);
  const [playingUnclearAttemptId, setPlayingUnclearAttemptId] = useState<string | null>(null);
  const [confirmingUnclearAttemptId, setConfirmingUnclearAttemptId] = useState<string | null>(
    null,
  );
  const [resolvedUnclearIds, setResolvedUnclearIds] = useState<string[]>([]);

  const scope = useRef(new RequestScope());
  const pendingWork = useRef(false);
  const reportRequest = useRef(0);
  const resumeRef = useRef<() => void>(() => undefined);
  const cancel = useRef<(() => Promise<void>) | null>(null);
  const unclearPlayerRef = useRef<AudioPlayer | null>(null);
  const unclearPlayerSubRef = useRef<{ remove: () => void } | null>(null);
  const unclearPlayerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unclearPlaySeqRef = useRef<number>(0);
  const unclearPlaybackRateRef = useRef<MobileUnclearReviewPlaybackRate>(1.0);
  unclearPlaybackRateRef.current = unclearPlaybackRate;

  const stopUnclearReviewAudio = useCallback(() => {
    unclearPlaySeqRef.current += 1;
    if (unclearPlayerTimerRef.current !== null) {
      clearTimeout(unclearPlayerTimerRef.current);
      unclearPlayerTimerRef.current = null;
    }
    if (unclearPlayerSubRef.current) {
      try {
        unclearPlayerSubRef.current.remove();
      } catch {}
      unclearPlayerSubRef.current = null;
    }
    if (unclearPlayerRef.current) {
      try {
        unclearPlayerRef.current.pause();
      } catch {}
      try {
        unclearPlayerRef.current.remove();
      } catch {}
      unclearPlayerRef.current = null;
    }
    setPlayingUnclearAttemptId(null);
  }, []);

  const api = useMemo(() => gateway(token), [token]);
  const child = children.find(entry => entry.id === childId);
  const childConsentActive = child?.consentActive;
  const childDataEpoch = child?.dataEpoch;

  useEffect(() => {
    if (!child) return;
    setEditLearnerProfile(
      child.learnerProfile === 'ETHNIC_MINORITY' ? 'ETHNIC_MINORITY' : 'NORTH_STANDARD',
    );
    setEditDailyGoalMinutes(child.dailyGoalMinutes ?? 5);
    setEditFocusPairs(
      child.focusPhonemePairs && child.focusPhonemePairs.length > 0
        ? child.focusPhonemePairs
        : ['l/n'],
    );
    setProfileSavedNotice('');
    setTonightGroupOverride(null);
    setResolvedUnclearIds([]);
    const nextUnclearRate = resolveMobileUnclearDefaultPlaybackRate(child.learnerProfile);
    unclearPlaybackRateRef.current = nextUnclearRate;
    setUnclearPlaybackRate(nextUnclearRate);
    stopUnclearReviewAudio();
  }, [
    child?.id,
    child?.learnerProfile,
    child?.dailyGoalMinutes,
    child?.focusPhonemePairs,
    stopUnclearReviewAudio,
  ]);

  const mobileTonightPlan = useMemo(
    () =>
      child
        ? buildMobileTonightPlan({
            ageBand: child.ageBand,
            learnerProfile: editLearnerProfile,
            pinnedPairs: editFocusPairs,
            phonemeGroupMastery: progress?.phonemeGroupMastery,
            focusGroupOverride: tonightGroupOverride,
            dialectMode: child.dialectMode ?? null,
          })
        : null,
    [
      child,
      editFocusPairs,
      editLearnerProfile,
      progress?.phonemeGroupMastery,
      tonightGroupOverride,
    ],
  );

  const filteredExercises = useMemo(
    () =>
      buildFilteredMobileDeck(
        exercises,
        modeFilter,
        unitFilter,
        deckSeed,
        pairFilter,
        stageFilter,
      ),
    [exercises, modeFilter, unitFilter, deckSeed, pairFilter, stageFilter],
  );
  const exercise =
    filteredExercises.find(entry => entry.id === exerciseId) ??
    filteredExercises[0] ??
    exercises.find(entry => entry.id === exerciseId);

  const adultCompanionData = useMemo(
    () =>
      exercise
        ? buildMobileAdultCompanionViewData({
            targetText: exercise.targetText,
            acceptedAnswers: exercise.acceptedAnswers,
            dialectMode: child?.dialectMode ?? null,
            learnerProfile: child?.learnerProfile ?? null,
            adultSectionUnlocked,
            childConsentActive: child?.consentActive,
          })
        : null,
    [
      adultSectionUnlocked,
      child?.consentActive,
      child?.dialectMode,
      child?.learnerProfile,
      exercise,
    ],
  );

  function resetDeckFilters(
    pool: readonly z.infer<typeof Exercise>[],
    resetSeed = true,
    keepCurrentId = false,
  ) {
    setModeFilter('ALL');
    setUnitFilter('ALL');
    setPairFilter('ALL');
    setStageFilter('ALL');
    setDeckFiltersOpen(false);
    const nextSeed = resetSeed ? null : deckSeed;
    if (resetSeed) setDeckSeed(null);
    const nextPool = buildFilteredMobileDeck(pool, 'ALL', 'ALL', nextSeed, 'ALL', 'ALL');
    if (!keepCurrentId && nextPool[0]) {
      setExerciseId(nextPool[0].id);
    }
    return nextPool;
  }

  const cancelReady = useCallback((value: (() => Promise<void>) | null) => {
    cancel.current = value;
  }, []);

  const refresh = useCallback(() => {
    const current = scope.current.capture();
    const request = ++reportRequest.current;
    setProgress(null);
    setRecommendations(null);
    if (!childId || !childConsentActive) return;

    void Promise.all([
      api.request('/children/' + childId + '/report'),
      api.request('/children/' + childId + '/recommendations'),
      api.request('/children/' + childId + '/stickers').catch(() => null),
      api.request('/children/' + childId + '/game-summary').catch(() => null),
    ])
      .then(([report, suggestions, rawStickers, rawGameSummary]) => {
        if (!current() || reportRequest.current !== request) return;
        const parsedReport = ProgressReportResponse.parse(report);
        const parsedSuggestions = RecommendationResponse.parse(suggestions);
        if (
          parsedReport.window.dataEpoch !== childDataEpoch ||
          parsedSuggestions.dataEpoch !== childDataEpoch
        ) {
          return;
        }
        setProgress(parsedReport);
        setRecommendations(parsedSuggestions);
        if (rawStickers) {
          const parsedAlbum = StickerAlbumResponse.safeParse(rawStickers);
          if (parsedAlbum.success && parsedAlbum.data.childId === childId) {
            setUnlockedStickerIds(parsedAlbum.data.unlocked.map(item => item.stickerId));
          }
        }
        if (rawGameSummary) {
          const parsedSummary = GameSummaryResponse.safeParse(rawGameSummary);
          if (parsedSummary.success) {
            setGameSummary(parsedSummary.data);
          }
        }
      })
      .catch(() => {
        if (current() && reportRequest.current === request) {
          setProgress(null);
          setRecommendations(null);
        }
      });
  }, [api, childId, childConsentActive, childDataEpoch]);

  const unclearReviewItems = useMemo(
    () =>
      extractMobileGuardianUnclearAttempts(
        progress?.history,
        new Set(resolvedUnclearIds),
      ),
    [progress?.history, resolvedUnclearIds],
  );

  const handleToggleUnclearSpeed = useCallback(() => {
    setUnclearPlaybackRate(prev => {
      const nextRate = toggleMobileUnclearPlaybackRate(prev);
      unclearPlaybackRateRef.current = nextRate;
      applyMobileUnclearPlayerPlaybackRate(unclearPlayerRef.current, nextRate);
      return nextRate;
    });
  }, []);

  const handlePlayUnclearAttempt = useCallback(
    async (entry: MobileUnclearAttemptHistoryEntry) => {
      if (playingUnclearAttemptId === entry.attemptId) {
        stopUnclearReviewAudio();
        return;
      }
      const source = buildMobileAttemptAudioStreamSource(
        entry.attemptId,
        token,
        API_BASE,
      );
      if (!source) {
        return;
      }
      stopUnclearReviewAudio();
      const seq = unclearPlaySeqRef.current;
      setPlayingUnclearAttemptId(entry.attemptId);
      try {
        await setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
          shouldPlayInBackground: false,
        });
      } catch {}
      if (unclearPlaySeqRef.current !== seq) {
        return;
      }
      try {
        const player = createAudioPlayer(source, { updateInterval: 150 });
        unclearPlayerRef.current = player;
        const rate = unclearPlaybackRateRef.current;
        applyMobileUnclearPlayerPlaybackRate(player, rate);
        try {
          player.setPlaybackRate(rate, 'high');
        } catch {}
        const sub = player.addListener('playbackStatusUpdate', status => {
          if (unclearPlaySeqRef.current !== seq) return;
          const err = (status as { error?: string | null }).error;
          if (status.didJustFinish || (typeof err === 'string' && err.length > 0)) {
            stopUnclearReviewAudio();
          }
        });
        unclearPlayerSubRef.current = sub;
        unclearPlayerTimerRef.current = setTimeout(() => {
          if (unclearPlaySeqRef.current === seq) {
            stopUnclearReviewAudio();
          }
        }, 8000);
        player.play();
      } catch {
        if (unclearPlaySeqRef.current === seq) {
          stopUnclearReviewAudio();
        }
      }
    },
    [playingUnclearAttemptId, stopUnclearReviewAudio, token],
  );

  const handleConfirmUnclearAttempt = useCallback(
    async (
      entry: MobileUnclearAttemptHistoryEntry,
      decision: 'TARGET_MATCHED' | 'NOT_MATCHED',
    ) => {
      if (confirmingUnclearAttemptId) return;
      const current = scope.current.capture();
      setConfirmingUnclearAttemptId(entry.attemptId);
      setError('');
      if (playingUnclearAttemptId === entry.attemptId) {
        stopUnclearReviewAudio();
      }
      try {
        const nextRev = Math.max(1, entry.effectiveRevision + 1);
        await api.request(
          '/attempts/' +
            encodeURIComponent(entry.attemptId) +
            '/reviews/' +
            String(nextRev),
          'PUT',
          buildMobileUnclearReviewPutPayload(decision),
        );
        if (!current()) return;
        setResolvedUnclearIds(prev =>
          prev.includes(entry.attemptId) ? prev : [...prev, entry.attemptId],
        );
        refresh();
      } catch (cause) {
        if (current()) {
          setError(cause instanceof Error ? cause.message : 'REVIEW_FAILED');
        }
      } finally {
        if (current()) {
          setConfirmingUnclearAttemptId(null);
        }
      }
    },
    [
      api,
      confirmingUnclearAttemptId,
      playingUnclearAttemptId,
      refresh,
      stopUnclearReviewAudio,
    ],
  );

  useEffect(() => {
    resumeRef.current = () => {
      if (!token) return;
      const current = scope.current.capture();
      if (isMobileAdminOrStudioRole(sessionRole)) {
        void api
          .request('/admin/overview')
          .then(value => {
            if (current()) {
              setAdminOverview(AdminOverviewResponse.parse(value));
            }
          })
          .catch(() => undefined);
        return;
      }
      if (childId && childConsentActive) {
        void sharedMobilePendingTurnQueue
          .flush({
            api,
            childId,
            dataEpoch: childDataEpoch,
            force: true,
          })
          .catch(() => undefined);
      }
      void api
        .request('/children')
        .then(value => {
          if (current()) {
            const profiles = ChildResponse.array().parse(value);
            setChildren(profiles);
            if (!profiles.some(profile => profile.id === childId)) setChildId('');
          }
        })
        .catch(cause => {
          const code = cause instanceof Error ? cause.message : '';
          if (current() && (code === 'UNAUTHORIZED' || code === 'FORBIDDEN')) {
            sharedMobilePendingTurnQueue.clearAll();
            setChildren([]);
            setChildId('');
          }
        });
    };
  }, [api, token, childId, childConsentActive, childDataEpoch, sessionRole]);

  const childConsentActiveRef = useRef<boolean | undefined>(childConsentActive);
  childConsentActiveRef.current = childConsentActive;

  useEffect(() => {
    scope.current.resume();
    const listener = AppState.addEventListener('change', state => {
      if (state !== 'active') {
        stopUnclearReviewAudio();
        scope.current.suspend();
        pendingWork.current = false;
        setPending(false);
        const lockedGate = resolveMobileBackgroundLockTransition({
          nextAppState: state,
          childConsentActive: childConsentActiveRef.current,
        });
        setAdultSectionUnlocked(lockedGate.adultSectionUnlocked);
        setParentGateOpen(lockedGate.parentGateOpen);
        if (childConsentActiveRef.current) {
          setAdultSectionUnlocked(false);
          setParentGateOpen(false);
        }
        setCompanionHintOpen(false);
        setRevealPictureCompanion(false);
        setTonightGroupOverride(null);
        setProgress(null);
        setRecommendations(null);
      } else {
        scope.current.resume();
        resumeRef.current();
      }
    });
    const currentScope = scope.current;
    return () => {
      stopUnclearReviewAudio();
      currentScope.suspend();
      listener.remove();
    };
  }, [stopUnclearReviewAudio]);

  useEffect(() => {
    let mounted = true;
    void Promise.resolve()
      .then(() => {
        clearRecordings();
      })
      .catch(() => {
        if (mounted) setError('LOCAL_CLEANUP_FAILED');
      })
      .finally(() => {
        if (mounted) setReady(true);
      });
    return () => {
      mounted = false;
    };
  }, []);

  async function perform(action: () => Promise<void>) {
    if (pendingWork.current) return;
    scope.current.invalidate();
    const current = scope.current.capture();
    if (!current()) return;
    pendingWork.current = true;
    setPending(true);
    setError('');
    try {
      await action();
    } catch (failure) {
      if (current()) setError(failure instanceof Error ? failure.message : 'TECHNICAL_ERROR');
    } finally {
      if (current()) {
        pendingWork.current = false;
        setPending(false);
      }
    }
  }

  async function completeAuthenticatedSession(
    accessToken: string,
    current: () => boolean,
  ): Promise<void> {
    const next = gateway(accessToken);
    const user = UserResponse.parse(await next.request('/me'));
    if (!current()) return;
    if (isMobileAdminOrStudioRole(user.role)) {
      const overview = AdminOverviewResponse.parse(await next.request('/admin/overview'));
      if (!current()) return;
      setSessionRole(user.role);
      setAdminOverview(overview);
      setChildren([]);
      setChildId('');
      setExercises([]);
      setExerciseId('');
      setOtpStep(null);
      setOtpCode('');
      setPassword('');
      setToken(accessToken);
      return;
    }
    if (user.role !== 'PARENT' && user.role !== 'CO_GUARDIAN') {
      throw new Error('SPECIALIST_USE_WEB');
    }
    const profiles = ChildResponse.array().parse(await next.request('/children'));
    if (!current()) return;
    const library = Exercise.array()
      .parse(await next.request('/exercises'))
      .filter(
        item =>
          (item.interactionMode === 'PICTURE_NAMING' && Boolean(item.promptImage)) ||
          (item.interactionMode === 'LISTEN_REPEAT' && Boolean(item.modelAudio)) ||
          (item.interactionMode === 'CHOICE_SPEAK' && Boolean(item.promptImage)),
      );
    if (!current()) return;
    setSessionRole(user.role);
    setAdminOverview(null);
    setChildren(profiles);
    setChildId(profiles[0]?.id ?? '');
    setExercises(library);
    resetDeckFilters(library, true);
    setCompanionHintOpen(false);
    setRevealPictureCompanion(false);
    setConsentConfirmed(false);
    setAdultSectionUnlocked(false);
    setAssentDeclinedMap({});
    setAllowCloseOption(true);
    setOtpStep(null);
    setOtpCode('');
    setPassword('');
    setToken(accessToken);
  }

  async function refreshAdminOverview() {
    const current = scope.current.capture();
    const overview = AdminOverviewResponse.parse(await api.request('/admin/overview'));
    if (!current()) return;
    setAdminOverview(overview);
  }

  async function authenticate(register: boolean) {
    const current = scope.current.capture();
    const normalizedEmail = email.trim();
    const unauthed = gateway('');
    try {
      const auth = AuthResponse.parse(
        await unauthed.request('/auth/' + (register ? 'register' : 'login'), 'POST', {
          email: normalizedEmail,
          password,
        }),
      );
      if (!current()) return;
      await completeAuthenticatedSession(auth.accessToken, current);
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      if (code !== 'OTP_REQUIRED' && code !== 'EMAIL_VERIFICATION_REQUIRED') {
        throw err;
      }
      if (register) {
        const issued = OtpIssuedResponse.parse(
          await unauthed.request('/auth/otp/register', 'POST', {
            email: normalizedEmail,
            password,
          }),
        );
        if (!current()) return;
        setOtpCode('');
        setOtpStep({
          purpose: 'REGISTER_VERIFY',
          email: normalizedEmail,
          recipientMasked: issued.recipientMasked,
        });
        return;
      }
      const otpLogin = OtpAuthResultResponse.parse(
        await unauthed.request('/auth/otp/login', 'POST', {
          email: normalizedEmail,
          password,
          deviceLabel: Platform.OS === 'ios' ? 'SpeakUp-iOS' : 'SpeakUp-Android',
        }),
      );
      if (!current()) return;
      if (otpLogin.status === 'AUTHENTICATED' && otpLogin.accessToken) {
        await completeAuthenticatedSession(otpLogin.accessToken, current);
        return;
      }
      if (otpLogin.status === 'MFA_REQUIRED' && otpLogin.mfaPendingToken) {
        setOtpCode('');
        setOtpStep({
          purpose: 'LOGIN_2FA',
          email: normalizedEmail,
          mfaPendingToken: otpLogin.mfaPendingToken,
          recipientMasked: otpLogin.recipientMasked,
        });
        return;
      }
      throw err;
    }
  }

  async function verifyMobileOtp(submittedCode: string) {
    if (!otpStep) return;
    const current = scope.current.capture();
    const unauthed = gateway('');
    const verified = OtpAuthResultResponse.parse(
      otpStep.purpose === 'REGISTER_VERIFY'
        ? await unauthed.request('/auth/otp/register/verify', 'POST', {
          email: otpStep.email,
          code: submittedCode,
          deviceLabel: Platform.OS === 'ios' ? 'SpeakUp-iOS' : 'SpeakUp-Android',
        })
        : await unauthed.request('/auth/otp/login/verify', 'POST', {
          mfaPendingToken: otpStep.mfaPendingToken,
          code: submittedCode,
          deviceLabel: Platform.OS === 'ios' ? 'SpeakUp-iOS' : 'SpeakUp-Android',
        }),
    );
    if (!current()) return;
    if (!verified.accessToken) {
      throw new Error('OTP_INVALID');
    }
    await completeAuthenticatedSession(verified.accessToken, current);
  }

  async function resendMobileOtp() {
    if (!otpStep) return;
    const current = scope.current.capture();
    const resent = OtpIssuedResponse.parse(
      await gateway('').request('/auth/otp/resend', 'POST', {
        email: otpStep.email,
        purpose: otpStep.purpose,
      }),
    );
    if (!current()) return;
    setOtpCode('');
    setOtpStep(prev =>
      prev
        ? {
          ...prev,
          recipientMasked: resent.recipientMasked ?? prev.recipientMasked,
        }
        : null,
    );
  }

  async function cancelMobileOtp() {
    if (!otpStep) return;
    const stepSnapshot = otpStep;
    setAssentDeclinedMap({});
    setAllowCloseOption(true);
    setOtpStep(null);
    setOtpCode('');
    try {
      await gateway('').request('/auth/otp/cancel', 'POST', {
        email: stepSnapshot.email,
        purpose: stepSnapshot.purpose,
        ...(stepSnapshot.mfaPendingToken
          ? { mfaPendingToken: stepSnapshot.mfaPendingToken }
          : {}),
      });
    } catch {
      // Best-effort cancellation on server
    }
  }

  async function select(nextId: string) {
    stopUnclearReviewAudio();
    const current = scope.current.capture();
    setProgress(null);
    setRecommendations(null);
    setUnlockedStickerIds([]);
    setGameSummary(null);
    setConsentConfirmed(false);
    setCompanionHintOpen(false);
    setRevealPictureCompanion(false);
    setTonightGroupOverride(null);
    resetDeckFilters(exercises, true, true);
    await cancel.current?.();
    if (!current()) return;
    setChildId(nextId);
    resetDeckFilters(exercises, true, false);
    setPracticeKey(value => value + 1);
  }

  async function consent(granted: boolean) {
    if (!child) return;
    stopUnclearReviewAudio();
    const current = scope.current.capture();
    if (!granted) {
      sharedMobilePendingTurnQueue.clearChild(child.id);
      setRevocationPending(child.id);
      setChildren(rows =>
        rows.map(row =>
          row.id === child.id ? { ...row, consentActive: false, assentGrantedAt: null } : row,
        ),
      );
      setAssentDeclinedMap(prev => ({ ...prev, [child.id]: false }));
      setProgress(null);
      setRecommendations(null);
      setUnlockedStickerIds([]);
      setGameSummary(null);
      setCompanionHintOpen(false);
      setRevealPictureCompanion(false);
    }
    await cancel.current?.();
    if (!current()) return;
    const result = ConsentResponse.parse(
      await api.request('/children/' + child.id + '/consent', 'PUT', {
        granted,
        version: 'audio-practice-v1',
      }),
    );
    if (!current()) return;
    setChildren(rows =>
      rows.map(row =>
        row.id === child.id
          ? { ...row, ...result, ...(granted ? {} : { assentGrantedAt: null }) }
          : row,
      ),
    );
    setRevocationPending(null);
    setConsentConfirmed(false);
    if (granted) {
      setAdultSectionUnlocked(false);
      setCompanionHintOpen(false);
      setRevealPictureCompanion(false);
    }
    setPracticeKey(value => value + 1);
  }

  async function logout() {
    stopUnclearReviewAudio();
    sharedMobilePendingTurnQueue.clearAll();
    const cleanup = cancel.current;
    cancel.current = null;
    setToken('');
    setSessionRole(null);
    setAdminOverview(null);
    setChildren([]);
    setChildId('');
    setExercises([]);
    setExerciseId('');
    setModeFilter('ALL');
    setUnitFilter('ALL');
    setPairFilter('ALL');
    setStageFilter('ALL');
    setDeckSeed(null);
    setActivityTab('PRACTICE');
    setProgress(null);
    setRecommendations(null);
    setUnlockedStickerIds([]);
    setGameSummary(null);
    setRevocationPending(null);
    setConsentConfirmed(false);
    setAdultSectionUnlocked(false);
    setParentGateOpen(false);
    setCompanionHintOpen(false);
    setRevealPictureCompanion(false);
    setTonightGroupOverride(null);
    setAssentDeclinedMap({});
    setAllowCloseOption(true);
    setOtpStep(null);
    setOtpCode('');
    setPassword('');
    setNickname('');
    try {
      await cleanup?.();
    } finally {
      clearRecordings();
    }
  }

  if (!fontsLoaded) {
    return (
      <SafeAreaView
        style={[
          styles.safe,
          { justifyContent: 'center', alignItems: 'center', padding: 24 },
        ]}
      >
        <Text style={styles.subtitle}>Đang mở góc luyện…</Text>
      </SafeAreaView>
    );
  }

  const showAdultControls = !child || !child.consentActive || adultSectionUnlocked;
  const childAssentBlocked = Boolean(
    child && child.ageBand === '7-8' && (!child.assentGrantedAt || assentDeclinedMap[child.id]),
  );

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={styles.page}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
      >
        <View
          style={styles.orb}
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        />
        <View style={styles.header}>
          <Text style={[styles.brand, { flexShrink: 1 }]}>
            SpeakUp<Text style={styles.brandAccent}> Kids</Text>
          </Text>
          <Text style={styles.badge}>Đồng hành gia đình</Text>
        </View>
        <Text maxFontSizeMultiplier={2} style={styles.hero}>
          {'Mỗi lời nói,\nmột bước nhỏ.'}
        </Text>
        <Text style={styles.subtitle}>Góc luyện nói cùng người đồng hành</Text>
        <Text style={styles.notice}>
          Công cụ hỗ trợ luyện nói giáo dục tại nhà cùng cha mẹ, không thay thế đánh giá y khoa
          hay can thiệp chuyên môn.
        </Text>

        {error !== '' && (
          <Text accessibilityRole="alert" style={styles.error}>
            {hasMobileMessage(error)
              ? message(error)
              : resolveMobileErrorMessageVi(error) || mapErrorCodeToVietnameseMessage(error)}
          </Text>
        )}

        {!token ? (
          <View style={styles.card}>
            <Text style={styles.title}>Người lớn mở góc luyện</Text>
            <Text style={styles.body}>
              Đăng nhập tài khoản phụ huynh hoặc người giám hộ để mở góc luyện nói và theo dõi tiến
              bộ của bé.
            </Text>
            {otpStep ? (
              <OtpCodeInput
                value={otpCode}
                onChange={setOtpCode}
                recipientMasked={otpStep.recipientMasked}
                disabled={pending || !ready}
                onSubmit={submittedCode => {
                  void perform(() => verifyMobileOtp(submittedCode));
                }}
                onResend={() => {
                  void perform(resendMobileOtp);
                }}
                onCancel={() => {
                  void perform(cancelMobileOtp);
                }}
              />
            ) : (
              <>
                <Text style={styles.label}>Hộp thư điện tử</Text>
                <TextInput
                  testID="email"
                  accessibilityLabel="Hộp thư điện tử"
                  autoCapitalize="none"
                  keyboardType="email-address"
                  value={email}
                  onChangeText={setEmail}
                  style={styles.input}
                />
                <Text style={styles.label}>Mật khẩu · từ 12 ký tự</Text>
                <TextInput
                  testID="password"
                  accessibilityLabel="Mật khẩu"
                  secureTextEntry
                  value={password}
                  onChangeText={setPassword}
                  style={styles.input}
                />
                {password.length > 0 && <PasswordStrengthMeter password={password} />}
                <Button
                  title="Đăng nhập"
                  disabled={pending || !ready}
                  onPress={() => {
                    void perform(() => authenticate(false));
                  }}
                />
                <Button
                  title="Tạo tài khoản mới"
                  secondary
                  disabled={pending || !ready}
                  onPress={() => {
                    void perform(() => authenticate(true));
                  }}
                />
              </>
            )}
            <Text style={styles.small}>
              Phiên đăng nhập và mật khẩu không lưu trên thiết bị. Khi mở lại ứng dụng, người lớn
              đăng nhập lại.
            </Text>
          </View>
        ) : isMobileAdminOrStudioRole(sessionRole) ? (
          <View testID="mobile-admin-overview-card" style={styles.card}>
            <Text style={styles.eyebrow}>
              {sessionRole === 'ADMIN'
                ? 'QUẢN TRỊ HỆ THỐNG · DI ĐỘNG'
                : 'BIÊN TẬP HỌC LIỆU 5 BẬC · DI ĐỘNG'}
            </Text>
            <Text style={styles.title}>
              {sessionRole === 'ADMIN'
                ? 'Tổng quan Quản trị Hệ thống & Học liệu'
                : 'Tổng quan Kho Học liệu 5 Bậc & Kiểm định'}
            </Text>
            {adminOverview ? (
              <View style={styles.details}>
                <Text style={styles.label}>Chỉ số vận hành tổng hợp</Text>
                <Text style={styles.body}>
                  Tài khoản: {adminOverview.accounts.totalUsers} (Gia đình:{' '}
                  {adminOverview.accounts.parentCount} · Biên tập:{' '}
                  {adminOverview.accounts.editorCount} · Quản trị:{' '}
                  {adminOverview.accounts.adminCount})
                </Text>
                <Text style={styles.body}>
                  Hồ sơ bé: {adminOverview.children.totalChildren} (Đang bật đồng ý:{' '}
                  {adminOverview.children.consentActiveCount} · 4–6 tuổi:{' '}
                  {adminOverview.children.age4to6Count} · 7–8 tuổi:{' '}
                  {adminOverview.children.age7to8Count})
                </Text>
                <Text style={styles.body}>
                  Kho học liệu: {adminOverview.curriculum.approvedExercises}/
                  {adminOverview.curriculum.totalExercises} bài đã duyệt (
                  {adminOverview.curriculum.draftOrPendingExercises} bài nháp / chờ duyệt)
                </Text>
                <Text style={styles.body}>
                  Hoạt động 7 ngày: {adminOverview.activity7d.practiceSessions} phiên luyện ·{' '}
                  {adminOverview.activity7d.matchedAttempts}/
                  {adminOverview.activity7d.practiceAttempts} lượt khớp mục tiêu ·{' '}
                  {adminOverview.activity7d.gameSessions} phiên trò chơi ·{' '}
                  {adminOverview.activity7d.totalStarsEarned} sao thưởng
                </Text>

                <Text style={styles.label}>Phân bổ Tháp Học liệu 5 Bậc</Text>
                {CURRICULUM_STAGES.map(stageId => (
                  <Text key={stageId} style={styles.small}>
                    • {CURRICULUM_STAGE_META[stageId].shortLabel}:{' '}
                    {adminOverview.curriculum.byStage[stageId] ?? 0} bài ·{' '}
                    {adminOverview.children.byStage[stageId] ?? 0} hồ sơ bé
                  </Text>
                ))}

                <Text style={styles.label}>Trạng thái Dịch vụ Nội bộ</Text>
                <Text style={styles.small}>
                  • Dịch vụ nhận diện giọng nói:{' '}
                  {adminOverview.services.speechReady ? 'Sẵn sàng' : 'Đang chờ'}
                </Text>
                <Text style={styles.small}>
                  • Dịch vụ gợi ý đồng hành:{' '}
                  {adminOverview.services.aiReady ? 'Sẵn sàng' : 'Đang chờ'}
                </Text>
              </View>
            ) : (
              <Text style={styles.body}>Đang tải dữ liệu tổng quan từ máy chủ…</Text>
            )}
            <Button
              testID="mobile-admin-overview-refresh"
              title="Làm mới số liệu tổng quan"
              secondary
              disabled={pending}
              onPress={() => {
                void perform(refreshAdminOverview);
              }}
            />
            <Button
              title="Đăng xuất và xóa bản ghi tạm"
              secondary
              disabled={pending}
              onPress={() => {
                void perform(logout);
              }}
            />
          </View>
        ) : (
          <>
            {child?.consentActive && !adultSectionUnlocked && !parentGateOpen && (
              <View style={styles.card}>
                <View style={styles.header}>
                  <View style={{ gap: 4, flexShrink: 1 }}>
                    <Text style={styles.label}>
                      Hồ sơ đang luyện: {child.nickname} ({child.ageBand} tuổi)
                    </Text>
                    {resolveMobileChildStageBadge(child.currentStage) && (
                      <Text testID="mobile-child-stage-badge" style={styles.badge}>
                        {resolveMobileChildStageBadge(child.currentStage)}
                      </Text>
                    )}
                    {child.focusPhonemePairs && child.focusPhonemePairs.length > 0 && (
                      <Text testID="mobile-child-focus-pairs" style={styles.small}>
                        Cặp âm trọng tâm: {formatMobileFocusPairsLabelVi(child.focusPhonemePairs)}
                      </Text>
                    )}
                  </View>
                  <Button
                    testID="open-adult-settings-button"
                    title="Cài đặt người lớn"
                    secondary
                    disabled={pending}
                    onPress={() => {
                      const gateTransition = resolveMobileOpenAdultSettingsTransition({
                        childConsentActive: child?.consentActive,
                      });
                      setAdultSectionUnlocked(gateTransition.adultSectionUnlocked);
                      setParentGateOpen(gateTransition.parentGateOpen);
                    }}
                  />
                </View>
              </View>
            )}

            {parentGateOpen && (
              <ParentGatePrompt
                onVerified={() => {
                  setParentGateOpen(false);
                  setAdultSectionUnlocked(true);
                  refresh();
                }}
                onCancel={() => setParentGateOpen(false)}
              />
            )}

            {showAdultControls && (
              <View style={styles.card}>
                <View style={styles.header}>
                  <View>
                    <Text style={styles.eyebrow}>NGƯỜI ĐỒNG HÀNH</Text>
                    <Text style={styles.title}>Hồ sơ luyện & quyền đồng ý</Text>
                  </View>
                  {child?.consentActive && (
                    <Button
                      testID="close-adult-settings-button"
                      title="Quay lại góc luyện của bé"
                      onPress={() => setAdultSectionUnlocked(false)}
                    />
                  )}
                </View>
                <View style={styles.wrap}>
                  {children.map(entry => (
                    <Button
                      key={entry.id}
                      title={entry.nickname}
                      secondary={entry.id !== childId}
                      disabled={pending}
                      onPress={() => {
                        void perform(() => select(entry.id));
                      }}
                    />
                  ))}
                </View>
                <TextInput
                  testID="nickname"
                  accessibilityLabel="Biệt danh của bé"
                  placeholder="Biệt danh của bé"
                  value={nickname}
                  onChangeText={setNickname}
                  maxLength={40}
                  style={styles.input}
                />
                <View style={styles.row}>
                  <Button
                    title="4–6 tuổi"
                    secondary={ageBand !== '4-6'}
                    onPress={() => setAgeBand('4-6')}
                  />
                  <Button
                    title="7–8 tuổi"
                    secondary={ageBand !== '7-8'}
                    onPress={() => setAgeBand('7-8')}
                  />
                </View>
                <Button
                  title="Thêm hồ sơ bé"
                  secondary
                  disabled={!nickname.trim() || pending}
                  onPress={() => {
                    void perform(async () => {
                      const current = scope.current.capture();
                      const created = ChildResponse.parse(
                        await api.request('/children', 'POST', {
                          nickname: nickname.trim(),
                          ageBand,
                        }),
                      );
                      if (!current()) return;
                      setChildren(rows => [...rows, created]);
                      setNickname('');
                      await select(created.id);
                    });
                  }}
                />
                {child && (
                  <View style={styles.details}>
                    <View style={styles.row}>
                      {resolveMobileChildStageBadge(child.currentStage) && (
                        <Text testID="mobile-child-stage-badge" style={styles.badge}>
                          {resolveMobileChildStageBadge(child.currentStage)}
                        </Text>
                      )}
                      {child.focusPhonemePairs && child.focusPhonemePairs.length > 0 && (
                        <Text testID="mobile-child-focus-pairs" style={styles.small}>
                          Cặp âm trọng tâm: {formatMobileFocusPairsLabelVi(child.focusPhonemePairs)}
                        </Text>
                      )}
                    </View>
                    <View testID="mobile-adult-profile-editor" style={{ gap: 10 }}>
                      <Text style={styles.label}>Chế độ lộ trình người học</Text>
                      <View style={styles.wrap}>
                        {(['NORTH_STANDARD', 'ETHNIC_MINORITY'] as const).map(profileKey => (
                          <Button
                            key={profileKey}
                            testID={`adult-profile-learner-${profileKey}`}
                            title={MOBILE_LEARNER_PROFILE_LABELS[profileKey]}
                            compact
                            selected={editLearnerProfile === profileKey}
                            secondary={editLearnerProfile !== profileKey}
                            disabled={pending}
                            onPress={() => setEditLearnerProfile(profileKey)}
                          />
                        ))}
                      </View>
                      <Text style={styles.label}>Mục tiêu phút luyện mỗi ngày</Text>
                      <View style={styles.wrap}>
                        {MOBILE_DAILY_GOAL_MINUTES_OPTIONS.map(opt => (
                          <Button
                            key={opt.minutes}
                            testID={`adult-profile-goal-${opt.minutes}`}
                            title={opt.labelVi}
                            compact
                            selected={editDailyGoalMinutes === opt.minutes}
                            secondary={editDailyGoalMinutes !== opt.minutes}
                            disabled={pending}
                            onPress={() => setEditDailyGoalMinutes(opt.minutes)}
                          />
                        ))}
                      </View>
                      <Text style={styles.label}>Nhóm âm trọng tâm ưu tiên (tối đa 4 nhóm)</Text>
                      <View style={styles.wrap}>
                        {CANONICAL_PHONEME_GROUPS_10.map(grp => {
                          const chipLabel =
                            MOBILE_PHONOLOGICAL_PAIR_CHIPS.find(c => c.id === grp)?.label ?? grp;
                          const isSelected = editFocusPairs.includes(grp);
                          return (
                            <Button
                              key={grp}
                              testID={`adult-profile-focus-${grp}`}
                              title={chipLabel}
                              compact
                              selected={isSelected}
                              secondary={!isSelected}
                              disabled={pending}
                              onPress={() =>
                                setEditFocusPairs(prev =>
                                  toggleMobileFocusPhonemePair(
                                    prev,
                                    grp as PhonemeContrastGroup10Type,
                                    4,
                                  ),
                                )
                              }
                            />
                          );
                        })}
                      </View>
                      <Button
                        testID="adult-profile-save-button"
                        title="Lưu lộ trình hồ sơ bé"
                        secondary
                        disabled={pending}
                        onPress={() => {
                          const targetChild = child;
                          void perform(async () => {
                            const current = scope.current.capture();
                            const payload = buildMobileChildProfileUpdatePayload({
                              learnerProfile: editLearnerProfile,
                              dailyGoalMinutes: editDailyGoalMinutes,
                              focusPhonemePairs: editFocusPairs,
                            });
                            const updated = ChildResponse.parse(
                              await api.request(
                                `/children/${targetChild.id}/profile`,
                                'PUT',
                                payload,
                              ),
                            );
                            if (!current()) return;
                            setChildren(rows =>
                              rows.map(row => (row.id === updated.id ? updated : row)),
                            );
                            setProfileSavedNotice('Đã lưu thiết lập lộ trình cho hồ sơ của bé.');
                            refresh();
                          });
                        }}
                      />
                      {profileSavedNotice !== '' && (
                        <Text testID="adult-profile-saved-notice" style={styles.small}>
                          {profileSavedNotice}
                        </Text>
                      )}
                    </View>
                    <Text style={styles.body}>
                      Dữ liệu giọng nói của bé là dữ liệu cá nhân nhạy cảm (Luật Bảo vệ dữ liệu cá nhân{' '}
                      91/2025/QH15 Điều 24, Nghị định 356/2025/NĐ-CP và Luật Trẻ em 102/2016/QH13): chỉ xử lý
                      nội bộ phục vụ luyện nói, không gửi lên đám mây bên thứ ba, lưu tối đa{' '}
                      {VN_DATA_PROTECTION_COMPLIANCE.rawAudioRetentionDays} ngày và thu hồi quyền sẽ chặn ngay
                      mọi tác vụ muộn.
                    </Text>
                    {!child.consentActive && revocationPending !== child.id && (
                      <Pressable
                        testID="guardian-consent-checkbox"
                        accessibilityRole="checkbox"
                        accessibilityLabel="Tôi xác nhận là cha mẹ hoặc người giám hộ hợp pháp và đồng ý cho phép thu âm luyện nói."
                        accessibilityState={{ checked: consentConfirmed }}
                        onPress={() => setConsentConfirmed(prev => !prev)}
                        style={{
                          minHeight: 48,
                          padding: 12,
                          borderRadius: 12,
                          borderWidth: 1,
                          borderColor: '#D7DDD0',
                          backgroundColor: consentConfirmed ? '#E8F0E5' : '#F7F8F1',
                          justifyContent: 'center',
                        }}
                      >
                        <Text style={styles.label}>
                          {consentConfirmed ? '[Đã chọn] ' : '[ ] '}Tôi xác nhận là cha/mẹ hoặc người giám hộ
                          hợp pháp và đồng ý cho phép thu âm luyện nói.
                        </Text>
                      </Pressable>
                    )}
                    <Button
                      title={
                        revocationPending === child.id
                          ? 'Xác nhận lại thu hồi quyền'
                          : child.consentActive
                            ? 'Thu hồi quyền thu âm'
                            : 'Tôi là người giám hộ và đồng ý'
                      }
                      secondary={child.consentActive}
                      disabled={
                        pending ||
                        (!child.consentActive &&
                          revocationPending !== child.id &&
                          !consentConfirmed)
                      }
                      onPress={() => {
                        void perform(() =>
                          consent(revocationPending !== child.id && !child.consentActive),
                        );
                      }}
                    />
                  </View>
                )}
              </View>
            )}

            {child?.consentActive && !adultSectionUnlocked && revocationPending !== child.id && (
              <>
                {child.ageBand === '7-8' && (
                  <View testID="mobile-child-assent-card" style={styles.card}>
                    <Text style={styles.label}>
                      {assentDeclinedMap[child.id]
                        ? 'Không sao cả! Khi nào con sẵn sàng thì bấm "Con sẵn sàng!" để bắt đầu nhé.'
                        : child.assentGrantedAt
                          ? 'Con đã sẵn sàng luyện nói cùng Chim Chích. Con có thể tạm nghỉ bất cứ lúc nào.'
                          : `${VN_DATA_PROTECTION_COMPLIANCE.childAssentPromptVi} (Theo Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15 Điều 24 & Luật Trẻ em 102/2016/QH13 Điều 54 cho bé từ 7 tuổi)`}
                    </Text>
                    <View style={styles.row}>
                      <Button
                        testID="mobile-child-assent-grant"
                        title="Con sẵn sàng!"
                        secondary={Boolean(assentDeclinedMap[child.id])}
                        disabled={pending}
                        onPress={() => {
                          const targetChildId = child.id;
                          void perform(async () => {
                            const current = scope.current.capture();
                            const res = (await api.request(
                              '/children/' + targetChildId + '/assent',
                              'PUT',
                              { assentGranted: true },
                            )) as { assentGrantedAt?: string | null } | null;
                            if (!current()) return;
                            const grantedAt = res?.assentGrantedAt ?? new Date().toISOString();
                            setAssentDeclinedMap(prev => ({ ...prev, [targetChildId]: false }));
                            setChildren(rows =>
                              rows.map(item =>
                                item.id === targetChildId
                                  ? { ...item, assentGrantedAt: grantedAt }
                                  : item,
                              ),
                            );
                          });
                        }}
                      />
                      <Button
                        testID="mobile-child-assent-decline"
                        title="Để lúc khác nhé"
                        secondary={!assentDeclinedMap[child.id]}
                        disabled={pending}
                        onPress={() => {
                          const targetChildId = child.id;
                          void perform(async () => {
                            const current = scope.current.capture();
                            await cancel.current?.();
                            await api.request('/children/' + targetChildId + '/assent', 'PUT', {
                              assentGranted: false,
                            });
                            if (!current()) return;
                            setAssentDeclinedMap(prev => ({ ...prev, [targetChildId]: true }));
                            setChildren(rows =>
                              rows.map(item =>
                                item.id === targetChildId
                                  ? { ...item, assentGrantedAt: null }
                                  : item,
                              ),
                            );
                          });
                        }}
                      />
                    </View>
                  </View>
                )}

                <View style={styles.row}>
                  <Button
                    testID="tab-practice"
                    title="Luyện nói"
                    secondary={activityTab !== 'PRACTICE'}
                    onPress={() => setActivityTab('PRACTICE')}
                  />
                  <Button
                    testID="tab-daily-path"
                    title="Lộ trình hôm nay"
                    secondary={activityTab !== 'DAILY_PATH'}
                    onPress={() => {
                      void perform(async () => {
                        const current = scope.current.capture();
                        await cancel.current?.();
                        if (!current()) return;
                        setActivityTab('DAILY_PATH');
                      });
                    }}
                  />
                  <Button
                    testID="tab-games"
                    title="Trò chơi giọng nói"
                    secondary={activityTab !== 'GAMES'}
                    onPress={() => {
                      void perform(async () => {
                        const current = scope.current.capture();
                        await cancel.current?.();
                        if (!current()) return;
                        setActivityTab('GAMES');
                      });
                    }}
                  />
                </View>

                {activityTab === 'PRACTICE' ? (
                  <>
                    {filteredExercises.length > 0 && exercise ? (
                      <>
                        {(() => {
                          const activeIdx = Math.max(
                            0,
                            filteredExercises.findIndex(item => item.id === exercise.id),
                          );
                          const windowStart = Math.floor(activeIdx / 6) * 6;
                          return (
                            <>
                              <View style={styles.header}>
                                <Text testID="mobile-deck-position" style={styles.label}>
                                  Bài {activeIdx + 1}/{filteredExercises.length}
                                </Text>
                                <View style={styles.row}>
                                  <Button
                                    testID="mobile-deck-prev"
                                    title="Bài trước"
                                    compact
                                    secondary
                                    disabled={pending || filteredExercises.length <= 1}
                                    onPress={() => {
                                      void perform(async () => {
                                        const prev = stepDeckExercise(
                                          filteredExercises,
                                          exercise.id,
                                          -1,
                                          true,
                                        );
                                        if (!prev || prev.id === exercise.id) return;
                                        const current = scope.current.capture();
                                        await cancel.current?.();
                                        if (!current()) return;
                                        setExerciseId(prev.id);
                                        setRevealPictureCompanion(false);
                                        setPracticeKey(value => value + 1);
                                      });
                                    }}
                                  />
                                  <Button
                                    testID="mobile-deck-next"
                                    title="Bài tiếp"
                                    compact
                                    secondary
                                    disabled={pending || filteredExercises.length <= 1}
                                    onPress={() => {
                                      void perform(async () => {
                                        const next = stepDeckExercise(
                                          filteredExercises,
                                          exercise.id,
                                          1,
                                          true,
                                        );
                                        if (!next || next.id === exercise.id) return;
                                        const current = scope.current.capture();
                                        await cancel.current?.();
                                        if (!current()) return;
                                        setExerciseId(next.id);
                                        setRevealPictureCompanion(false);
                                        setPracticeKey(value => value + 1);
                                      });
                                    }}
                                  />
                                  <Button
                                    testID="mobile-deck-filter-toggle"
                                    title={deckFiltersOpen ? 'Thu gọn bộ lọc' : 'Đổi bài & bộ lọc'}
                                    compact
                                    selected={deckFiltersOpen}
                                    secondary={!deckFiltersOpen}
                                    disabled={pending}
                                    onPress={() => setDeckFiltersOpen(prev => !prev)}
                                  />
                                </View>
                              </View>
                              {deckFiltersOpen && (
                                <View testID="mobile-deck-filter-drawer" style={styles.card}>
                                  <View style={styles.wrap}>
                                    {(
                                      [
                                        { id: 'ALL', label: 'Tất cả chế độ' },
                                        { id: 'PICTURE_NAMING', label: 'Nhìn hình' },
                                        { id: 'LISTEN_REPEAT', label: 'Nghe nhắc lại' },
                                        { id: 'CHOICE_SPEAK', label: 'Chọn từ' },
                                      ] as const
                                    ).map(chip => (
                                      <Button
                                        key={chip.id}
                                        testID={`mode-chip-${chip.id}`}
                                        title={chip.label}
                                        compact
                                        selected={modeFilter === chip.id}
                                        secondary={modeFilter !== chip.id}
                                        disabled={pending}
                                        onPress={() => {
                                          void perform(async () => {
                                            const current = scope.current.capture();
                                            await cancel.current?.();
                                            if (!current()) return;
                                            setModeFilter(chip.id);
                                            const nextPool = buildFilteredMobileDeck(
                                              exercises,
                                              chip.id,
                                              unitFilter,
                                              deckSeed,
                                              pairFilter,
                                              stageFilter,
                                            );
                                            if (
                                              nextPool.length > 0 &&
                                              !nextPool.some(entry => entry.id === exerciseId)
                                            ) {
                                              setExerciseId(nextPool[0]!.id);
                                            }
                                            setRevealPictureCompanion(false);
                                            setPracticeKey(value => value + 1);
                                          });
                                        }}
                                      />
                                    ))}
                                  </View>

                                  <View style={styles.wrap}>
                                    {(
                                      [
                                        { id: 'ALL', label: 'Mọi độ dài' },
                                        { id: 'WORD', label: 'Từ đơn' },
                                        { id: 'PHRASE', label: 'Cụm từ' },
                                        { id: 'SENTENCE', label: 'Câu ngắn' },
                                      ] as const
                                    ).map(chip => (
                                      <Button
                                        key={chip.id}
                                        testID={`unit-chip-${chip.id}`}
                                        title={chip.label}
                                        compact
                                        selected={unitFilter === chip.id}
                                        secondary={unitFilter !== chip.id}
                                        disabled={pending}
                                        onPress={() => {
                                          void perform(async () => {
                                            const current = scope.current.capture();
                                            await cancel.current?.();
                                            if (!current()) return;
                                            setUnitFilter(chip.id);
                                            const nextPool = buildFilteredMobileDeck(
                                              exercises,
                                              modeFilter,
                                              chip.id,
                                              deckSeed,
                                              pairFilter,
                                              stageFilter,
                                            );
                                            if (
                                              nextPool.length > 0 &&
                                              !nextPool.some(entry => entry.id === exerciseId)
                                            ) {
                                              setExerciseId(nextPool[0]!.id);
                                            }
                                            setRevealPictureCompanion(false);
                                            setPracticeKey(value => value + 1);
                                          });
                                        }}
                                      />
                                    ))}
                                  </View>

                                  <ScrollView
                                    horizontal
                                    showsHorizontalScrollIndicator={false}
                                    contentContainerStyle={styles.row}
                                  >
                                    {MOBILE_PHONOLOGICAL_PAIR_CHIPS.map(chip => (
                                      <Button
                                        key={chip.id}
                                        testID={`pair-chip-${chip.id}`}
                                        title={chip.label}
                                        compact
                                        selected={pairFilter === chip.id}
                                        secondary={pairFilter !== chip.id}
                                        disabled={pending}
                                        onPress={() => {
                                          void perform(async () => {
                                            const current = scope.current.capture();
                                            await cancel.current?.();
                                            if (!current()) return;
                                            setPairFilter(chip.id);
                                            const nextPool = buildFilteredMobileDeck(
                                              exercises,
                                              modeFilter,
                                              unitFilter,
                                              deckSeed,
                                              chip.id,
                                              stageFilter,
                                            );
                                            if (
                                              nextPool.length > 0 &&
                                              !nextPool.some(entry => entry.id === exerciseId)
                                            ) {
                                              setExerciseId(nextPool[0]!.id);
                                            }
                                            setRevealPictureCompanion(false);
                                            setPracticeKey(value => value + 1);
                                          });
                                        }}
                                      />
                                    ))}
                                  </ScrollView>

                                  <ScrollView
                                    horizontal
                                    showsHorizontalScrollIndicator={false}
                                    contentContainerStyle={styles.row}
                                  >
                                    {MOBILE_STAGE_CHIPS.map(chip => (
                                      <Button
                                        key={chip.id}
                                        testID={`stage-chip-${chip.id}`}
                                        title={chip.label}
                                        compact
                                        selected={stageFilter === chip.id}
                                        secondary={stageFilter !== chip.id}
                                        disabled={pending}
                                        onPress={() => {
                                          void perform(async () => {
                                            const current = scope.current.capture();
                                            await cancel.current?.();
                                            if (!current()) return;
                                            setStageFilter(chip.id);
                                            const nextPool = buildFilteredMobileDeck(
                                              exercises,
                                              modeFilter,
                                              unitFilter,
                                              deckSeed,
                                              pairFilter,
                                              chip.id,
                                            );
                                            if (
                                              nextPool.length > 0 &&
                                              !nextPool.some(entry => entry.id === exerciseId)
                                            ) {
                                              setExerciseId(nextPool[0]!.id);
                                            }
                                            setRevealPictureCompanion(false);
                                            setPracticeKey(value => value + 1);
                                          });
                                        }}
                                      />
                                    ))}
                                  </ScrollView>

                                  <View style={styles.wrap}>
                                    <Button
                                      testID="mobile-deck-shuffle"
                                      title="Xáo bộ học"
                                      compact
                                      secondary={deckSeed === null}
                                      disabled={pending || filteredExercises.length <= 1}
                                      onPress={() => {
                                        void perform(async () => {
                                          const current = scope.current.capture();
                                          await cancel.current?.();
                                          if (!current()) return;
                                          const nextSeed = (deckSeed ?? 20261117) + 1;
                                          setDeckSeed(nextSeed);
                                          const nextPool = buildFilteredMobileDeck(
                                            exercises,
                                            modeFilter,
                                            unitFilter,
                                            nextSeed,
                                            pairFilter,
                                            stageFilter,
                                          );
                                          if (nextPool[0]) {
                                            setExerciseId(nextPool[0].id);
                                          }
                                          setRevealPictureCompanion(false);
                                          setPracticeKey(value => value + 1);
                                        });
                                      }}
                                    />
                                    {deckSeed !== null && (
                                      <Button
                                        testID="mobile-deck-order"
                                        title="Thứ tự gốc"
                                        compact
                                        secondary
                                        disabled={pending}
                                        onPress={() => {
                                          void perform(async () => {
                                            const current = scope.current.capture();
                                            await cancel.current?.();
                                            if (!current()) return;
                                            setDeckSeed(null);
                                            const nextPool = buildFilteredMobileDeck(
                                              exercises,
                                              modeFilter,
                                              unitFilter,
                                              null,
                                              pairFilter,
                                              stageFilter,
                                            );
                                            if (nextPool[0]) {
                                              setExerciseId(nextPool[0].id);
                                            }
                                            setRevealPictureCompanion(false);
                                            setPracticeKey(value => value + 1);
                                          });
                                        }}
                                      />
                                    )}
                                  </View>

                                  <View style={styles.wrap}>
                                    {filteredExercises
                                      .slice(windowStart, windowStart + 6)
                                      .map((entry, idx) => {
                                        const label = shouldHideTargetTextInChildMode(
                                          entry.interactionMode,
                                        )
                                          ? `Hình đố vui #${windowStart + idx + 1}`
                                          : entry.interactionMode === 'CHOICE_SPEAK'
                                            ? `Chọn từ #${windowStart + idx + 1}`
                                            : entry.title;
                                        return (
                                          <Button
                                            key={entry.id}
                                            title={label}
                                            compact
                                            selected={entry.id === exercise.id}
                                            secondary={entry.id !== exercise.id}
                                            disabled={pending}
                                            onPress={() => {
                                              void perform(async () => {
                                                const current = scope.current.capture();
                                                await cancel.current?.();
                                                if (!current()) return;
                                                setExerciseId(entry.id);
                                                setDeckFiltersOpen(false);
                                                setRevealPictureCompanion(false);
                                                setPracticeKey(value => value + 1);
                                              });
                                            }}
                                          />
                                        );
                                      })}
                                  </View>
                                </View>
                              )}
                            </>
                          );
                        })()}
                        <PracticePanel
                          key={
                            child.id +
                            '-' +
                            child.dataEpoch +
                            '-' +
                            exercise.id +
                            '-' +
                            practiceKey
                          }
                          api={api}
                          child={child}
                          exercise={exercise}
                          assentDeclined={childAssentBlocked}
                          supervisingAdultMode={adultSectionUnlocked}
                          apiBaseUrl={API_BASE}
                          onResult={refresh}
                          onCancelReady={cancelReady}
                        />
                      </>
                    ) : (
                      <View style={styles.card}>
                        <Text style={styles.body}>
                          Chưa có bài luyện phù hợp ở chế độ, độ dài và cặp âm đã chọn.
                        </Text>
                        <Button
                          testID="mobile-reset-filters"
                          title="Đặt lại bộ lọc"
                          secondary
                          disabled={pending}
                          onPress={() => {
                            void perform(async () => {
                              const current = scope.current.capture();
                              await cancel.current?.();
                              if (!current()) return;
                              resetDeckFilters(exercises, true, false);
                              setRevealPictureCompanion(false);
                              setPracticeKey(value => value + 1);
                            });
                          }}
                        />
                      </View>
                    )}

                    <StickerAlbumCard
                      completedSessions={unlockedStickerIds.length}
                      unlockedStickerIds={unlockedStickerIds}
                    />
                  </>
                ) : activityTab === 'DAILY_PATH' ? (
                  childAssentBlocked ? (
                    <View style={styles.card} testID="mobile-daily-path-assent-declined">
                      <Text style={styles.body}>
                        Con bấm &quot;Con sẵn sàng!&quot; ở trên trước khi mở lộ trình hôm nay cùng
                        Chim Chích nhé.
                      </Text>
                    </View>
                  ) : (
                    <MobileDailyPathPanel
                      key={`${child.id}-${child.dataEpoch}-daily-path`}
                      api={api}
                      childId={child.id}
                      childDataEpoch={child.dataEpoch}
                      childNickname={child.nickname}
                      childAgeBand={child.ageBand}
                      apiBaseUrl={API_BASE}
                      onTurnRecorded={refresh}
                    />
                  )
                ) : childAssentBlocked ? (
                  <View style={styles.card} testID="mobile-games-assent-declined">
                    <Text style={styles.body}>
                      Con bấm &quot;Con sẵn sàng!&quot; ở trên trước khi mở trò chơi cùng Chim Chích
                      nhé.
                    </Text>
                  </View>
                ) : (
                  <MobileSpeechGamesPanel
                    key={`${child.id}-${child.dataEpoch}`}
                    api={api}
                    childId={child.id}
                    childDataEpoch={child.dataEpoch}
                    childNickname={child.nickname}
                    childAgeBand={child.ageBand}
                    apiBaseUrl={API_BASE}
                    allowCloseOption={allowCloseOption}
                    adultUnlocked={adultSectionUnlocked}
                    onSessionSaved={refresh}
                  />
                )}
              </>
            )}

            {adultSectionUnlocked && child?.consentActive && adultCompanionData && exercise && (
              <View style={styles.card} testID="mobile.adult.companion-hint">
                <View style={styles.header}>
                  <Text style={styles.title}>Gợi ý đồng hành âm vị</Text>
                  <Button
                    testID="mobile.adult.companion-toggle"
                    title={companionHintOpen ? 'Thu gọn gợi ý' : 'Mở gợi ý người lớn'}
                    compact
                    secondary
                    onPress={() => setCompanionHintOpen(prev => !prev)}
                  />
                </View>
                {companionHintOpen && (
                  <>
                    {shouldHideTargetTextInChildMode(exercise.interactionMode) &&
                      !revealPictureCompanion ? (
                      <View style={{ gap: 10 }}>
                        <Text style={styles.body}>
                          Bài đang ở chế độ hình đố vui. Bật xem khi bé không nhìn màn hình để tránh
                          lộ đáp án tranh.
                        </Text>
                        <Button
                          testID="mobile.adult.companion-reveal"
                          title="Hiện gợi ý bài Gọi tên tranh"
                          compact
                          secondary
                          onPress={() => setRevealPictureCompanion(true)}
                        />
                      </View>
                    ) : (
                      <View style={{ gap: 8 }}>
                        <View style={styles.row}>
                          {adultCompanionData.hint.consonantFocuses[0] && (
                            <Text style={styles.badge}>
                              Âm đầu {adultCompanionData.hint.consonantFocuses[0].pair}
                            </Text>
                          )}
                          {adultCompanionData.codaBadges.map((codaBadge, idx) => (
                            <Text
                              key={codaBadge}
                              testID={'mobile.adult.companion-coda-badge.' + idx}
                              style={styles.badge}
                            >
                              {codaBadge}
                            </Text>
                          ))}
                          {adultCompanionData.hint.toneFocuses[0] && (
                            <Text style={styles.badge}>
                              Thanh {adultCompanionData.hint.toneFocuses[0].tone}
                            </Text>
                          )}
                        </View>
                        {adultCompanionData.displayTips.map((tip, idx) => (
                          <Text key={idx} style={styles.body}>
                            • {tip}
                          </Text>
                        ))}
                        {adultCompanionData.hint.dialectGuidance && (
                          <Text testID="mobile.adult.companion-dialect-note" style={styles.small}>
                            Phương ngữ gia đình: {adultCompanionData.hint.dialectGuidance}
                          </Text>
                        )}
                        {adultCompanionData.hint.learnerProfileGuidance && (
                          <Text testID="mobile.adult.companion-learner-note" style={styles.small}>
                            Gợi ý lộ trình: {adultCompanionData.hint.learnerProfileGuidance}
                          </Text>
                        )}
                        <Text style={styles.small}>
                          {adultCompanionData.hint.regionalDialectNotes[0]?.tip ??
                            adultCompanionData.hint.disclaimer}
                        </Text>
                      </View>
                    )}
                  </>
                )}
              </View>
            )}

            {showAdultControls && child?.consentActive && (
              <>
                {mobileTonightPlan && (
                  <MobileTonightPlanCard
                    plan={mobileTonightPlan}
                    selectedGroupOverride={tonightGroupOverride}
                    onSelectGroup={setTonightGroupOverride}
                    disabled={pending}
                    onOpenDailyPath={() => {
                      void perform(async () => {
                        const current = scope.current.capture();
                        await cancel.current?.();
                        if (!current()) return;
                        setAdultSectionUnlocked(false);
                        setActivityTab('DAILY_PATH');
                      });
                    }}
                  />
                )}
                <View style={styles.card}>
                  <Text style={styles.title}>Nhật ký luyện (dành cho người lớn)</Text>
                  <Button title="Tải lại nhật ký" secondary onPress={refresh} />
                  {progress ? (
                    <>
                      <Text testID="report-window" style={styles.small}>
                        {progress.window.from} đến trước {progress.window.to} ·{' '}
                        {progress.window.timeZone}
                      </Text>
                      <Text testID="report-observations" style={styles.body}>
                        {progress.totals.observedAttempts} lượt ·{' '}
                        {progress.totals.eligibleObservations} quan sát hợp lệ
                      </Text>
                      <Text testID="report-ratio" style={styles.prompt}>
                        {progress.metrics.targetMatch.denominator
                          ? progress.metrics.targetMatch.numerator +
                          ' / ' +
                          progress.metrics.targetMatch.denominator +
                          ' khớp nội dung'
                          : 'Chưa có dữ liệu để tính tỷ lệ'}
                      </Text>
                      <Text style={styles.body}>
                        {progress.totals.unresolvedReviews} cần xem lại ·{' '}
                        {progress.totals.technicalExcluded} lỗi kỹ thuật / bản ghi bị loại. Các lượt
                        này không nằm trong mẫu số đánh giá trẻ.
                      </Text>
                      <View
                        testID="mobile.adult.unclearReviewSection"
                        style={{
                          marginTop: 8,
                          marginBottom: 8,
                          padding: 12,
                          borderRadius: 12,
                          borderWidth: 1,
                          borderColor: '#D6E4E3',
                          backgroundColor: '#FAF7F2',
                          gap: 8,
                        }}
                      >
                        <Text style={[styles.body, { fontWeight: '700' }]}>
                          Nghe lại các lượt máy chưa nghe rõ ({unclearReviewItems.length})
                        </Text>
                        <Pressable
                          testID="mobile.adult.unclearSpeedToggle"
                          accessibilityRole="button"
                          accessibilityLabel={
                            unclearPlaybackRate === 0.8
                              ? 'Đang bật nghe chậm 0,8× cho bản thu cần xem lại'
                              : 'Đang bật tốc độ 1,0× cho bản thu cần xem lại'
                          }
                          accessibilityState={{ selected: unclearPlaybackRate === 0.8 }}
                          onPress={handleToggleUnclearSpeed}
                          style={{
                            minHeight: 48,
                            paddingHorizontal: 14,
                            paddingVertical: 10,
                            borderRadius: 10,
                            borderWidth: 1,
                            borderColor: MOBILE_AA_COLORS.brandTealSolid,
                            backgroundColor:
                              unclearPlaybackRate === 0.8
                                ? MOBILE_AA_COLORS.brandTealSolid
                                : '#FFFFFF',
                            justifyContent: 'center',
                            alignItems: 'center',
                          }}
                        >
                          <Text
                            style={{
                              fontWeight: '700',
                              fontSize: 14,
                              color:
                                unclearPlaybackRate === 0.8
                                  ? '#FFFFFF'
                                  : MOBILE_AA_COLORS.brandTealSolid,
                            }}
                          >
                            {unclearPlaybackRate === 0.8
                              ? 'Tốc độ nghe lại: Chậm 0,8×'
                              : 'Tốc độ nghe lại: Nhịp 1,0×'}
                          </Text>
                        </Pressable>
                        {unclearReviewItems.length > 0 ? (
                          unclearReviewItems.slice(0, 6).map(entry => {
                            const isPlayingThis = playingUnclearAttemptId === entry.attemptId;
                            const isConfirmingThis = confirmingUnclearAttemptId === entry.attemptId;
                            const audioUnavailable = entry.hasAudio === false;
                            return (
                              <View
                                key={'unclear-' + entry.attemptId}
                                testID={'mobile.adult.unclearItem.' + entry.attemptId}
                                style={{
                                  padding: 10,
                                  borderRadius: 10,
                                  borderWidth: 1,
                                  borderColor: '#E2E8F0',
                                  backgroundColor: '#FFFFFF',
                                  gap: 8,
                                }}
                              >
                                <Text style={[styles.body, { fontWeight: '700' }]}>
                                  {entry.exerciseTitle}
                                  {entry.targetText ? ' · Từ mục tiêu: ' + entry.targetText : ''}
                                </Text>
                                <Pressable
                                  testID={'mobile.adult.unclearPlay.' + entry.attemptId}
                                  accessibilityRole="button"
                                  accessibilityLabel={
                                    isPlayingThis
                                      ? 'Dừng phát bản thu của bé'
                                      : 'Nghe lại bản thu của bé'
                                  }
                                  disabled={audioUnavailable || isConfirmingThis}
                                  onPress={() => {
                                    void handlePlayUnclearAttempt(entry);
                                  }}
                                  style={{
                                    minHeight: 48,
                                    paddingHorizontal: 12,
                                    paddingVertical: 10,
                                    borderRadius: 10,
                                    borderWidth: 1,
                                    borderColor: MOBILE_AA_COLORS.brandSkySolid,
                                    backgroundColor: isPlayingThis
                                      ? MOBILE_AA_COLORS.brandSkySolid
                                      : '#FFFFFF',
                                    justifyContent: 'center',
                                    alignItems: 'center',
                                    opacity: audioUnavailable || isConfirmingThis ? 0.55 : 1,
                                  }}
                                >
                                  <Text
                                    style={{
                                      fontWeight: '700',
                                      fontSize: 14,
                                      color: isPlayingThis
                                        ? '#FFFFFF'
                                        : MOBILE_AA_COLORS.brandSkySolid,
                                    }}
                                  >
                                    {audioUnavailable
                                      ? 'Bản thu không còn lưu âm thanh'
                                      : isPlayingThis
                                        ? 'Đang phát bản thu · Bấm để dừng'
                                        : unclearPlaybackRate === 0.8
                                          ? 'Nghe lại bản thu (chậm 0,8×)'
                                          : 'Nghe lại bản thu (1,0×)'}
                                  </Text>
                                </Pressable>
                                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                                  <Pressable
                                    testID={'mobile.adult.unclearConfirmClear.' + entry.attemptId}
                                    accessibilityRole="button"
                                    accessibilityLabel="Xác nhận con đã đọc rõ từ mục tiêu"
                                    disabled={Boolean(confirmingUnclearAttemptId)}
                                    onPress={() => {
                                      void handleConfirmUnclearAttempt(entry, 'TARGET_MATCHED');
                                    }}
                                    style={{
                                      flexGrow: 1,
                                      minHeight: 48,
                                      paddingHorizontal: 12,
                                      paddingVertical: 10,
                                      borderRadius: 10,
                                      backgroundColor: MOBILE_AA_COLORS.brandTealSolid,
                                      justifyContent: 'center',
                                      alignItems: 'center',
                                      opacity: confirmingUnclearAttemptId ? 0.6 : 1,
                                    }}
                                  >
                                    <Text
                                      style={{
                                        fontWeight: '700',
                                        fontSize: 14,
                                        color: '#FFFFFF',
                                      }}
                                    >
                                      Con đã đọc rõ
                                    </Text>
                                  </Pressable>
                                  <Pressable
                                    testID={'mobile.adult.unclearConfirmReview.' + entry.attemptId}
                                    accessibilityRole="button"
                                    accessibilityLabel="Đưa từ này vào danh sách ôn tập lại"
                                    disabled={Boolean(confirmingUnclearAttemptId)}
                                    onPress={() => {
                                      void handleConfirmUnclearAttempt(entry, 'NOT_MATCHED');
                                    }}
                                    style={{
                                      flexGrow: 1,
                                      minHeight: 48,
                                      paddingHorizontal: 12,
                                      paddingVertical: 10,
                                      borderRadius: 10,
                                      borderWidth: 1,
                                      borderColor: MOBILE_AA_COLORS.stateTechInk,
                                      backgroundColor: '#FFFFFF',
                                      justifyContent: 'center',
                                      alignItems: 'center',
                                      opacity: confirmingUnclearAttemptId ? 0.6 : 1,
                                    }}
                                  >
                                    <Text
                                      style={{
                                        fontWeight: '700',
                                        fontSize: 14,
                                        color: MOBILE_AA_COLORS.stateTechInk,
                                      }}
                                    >
                                      Đưa vào ôn tập lại
                                    </Text>
                                  </Pressable>
                                </View>
                              </View>
                            );
                          })
                        ) : (
                          <Text style={styles.small}>
                            Hiện không có lượt thu nào đang chờ phụ huynh nghe lại.
                          </Text>
                        )}
                      </View>
                      {progress.history.slice(0, 6).map(entry => (
                        <View key={entry.attemptId} style={styles.history}>
                          <Text style={styles.body}>
                            {new Date(entry.createdAt).toLocaleDateString('vi-VN')} ·{' '}
                            {entry.effectiveDecision === 'TARGET_MATCHED'
                              ? 'Khớp nội dung'
                              : entry.effectiveDecision === 'NOT_MATCHED'
                                ? 'Chưa khớp nội dung'
                                : entry.effectiveDecision === 'NEEDS_REVIEW'
                                  ? 'Cần xem lại'
                                  : 'Chưa có quan sát hợp lệ'}{' '}
                            · lần duyệt {entry.effectiveRevision}
                          </Text>
                        </View>
                      ))}
                      <Text style={styles.small}>
                        Tổng hợp 14 ngày gần nhất theo kết quả xem lại mới nhất, mỗi lượt tính một
                        lần. Đây là thống kê quan sát giáo dục tại nhà, không phải thang đo phát âm
                        hay kết luận chuyên môn; chưa hiệu chuẩn trên giọng trẻ.
                      </Text>
                    </>
                  ) : (
                    <Text style={styles.body}>
                      Chưa tải nhật ký. Người lớn có thể xem báo cáo chi tiết trên trang web dành
                      cho phụ huynh và chuyên viên.
                    </Text>
                  )}
                </View>

                <View style={styles.card}>
                  <Text style={styles.title}>Gợi ý bài luyện</Text>
                  <Button title="Tải gợi ý bài" secondary disabled={pending} onPress={refresh} />
                  {recommendations ? (
                    <>
                      <Text style={styles.small}>
                        14 ngày gần nhất · bản kế hoạch số {recommendations.planRevision} · chưa
                        hiệu chuẩn trên giọng trẻ
                      </Text>
                      {recommendations.items.map(item => (
                        <View key={item.exercise.id} style={styles.history}>
                          <Text style={styles.body}>
                            {item.rank}. {item.exercise.title}
                          </Text>
                          <Text style={styles.small}>{item.reason}</Text>
                          <Button
                            title={'Chọn bài: ' + item.exercise.title}
                            secondary
                            disabled={pending}
                            onPress={() => {
                              void perform(async () => {
                                const current = scope.current.capture();
                                await cancel.current?.();
                                if (!current()) return;
                                setExercises(items =>
                                  items.some(entry => entry.id === item.exercise.id)
                                    ? items.map(entry =>
                                      entry.id === item.exercise.id ? item.exercise : entry,
                                    )
                                    : [...items, item.exercise],
                                );
                                setModeFilter('ALL');
                                setUnitFilter('ALL');
                                setPairFilter('ALL');
                                setStageFilter('ALL');
                                setDeckSeed(null);
                                setDeckFiltersOpen(false);
                                setRevealPictureCompanion(false);
                                setAdultSectionUnlocked(false);
                                setActivityTab('PRACTICE');
                                setExerciseId(item.exercise.id);
                                setPracticeKey(value => value + 1);
                              });
                            }}
                          />
                        </View>
                      ))}
                      {recommendations.items.length === 0 && (
                        <Text style={styles.body}>
                          Chưa có bài đã duyệt phù hợp nhóm tuổi của hồ sơ này.
                        </Text>
                      )}
                    </>
                  ) : (
                    <Text style={styles.body}>
                      Tải gợi ý từ kết quả luyện thực tế; lỗi kỹ thuật không tính vào kết quả của
                      trẻ. Người lớn có thể chỉnh kế hoạch và ghim bài trên trang web đồng hành.
                    </Text>
                  )}
                </View>

                {gameSummary && (
                  <View style={styles.card}>
                    <MobileAdultGameSummary
                      summary={gameSummary}
                      allowCloseOption={allowCloseOption}
                      onToggleAllowClose={setAllowCloseOption}
                    />
                  </View>
                )}
              </>
            )}

            {showAdultControls && (
              <>
                <Button
                  title="Đăng xuất và xóa bản ghi tạm"
                  secondary
                  disabled={pending}
                  onPress={() => {
                    void perform(logout);
                  }}
                />
                {child && (
                  <Button
                    title="Xóa hồ sơ bé"
                    secondary
                    disabled={pending}
                    onPress={() =>
                      Alert.alert(
                        'Xóa hồ sơ?',
                        'Hồ sơ sẽ bị khóa và yêu cầu dọn toàn bộ bản thu âm.',
                        [
                          { text: 'Giữ lại', style: 'cancel' },
                          {
                            text: 'Xóa hồ sơ',
                            style: 'destructive',
                            onPress: () => {
                              void perform(async () => {
                                const current = scope.current.capture();
                                sharedMobilePendingTurnQueue.clearChild(child.id);
                                setProgress(null);
                                setRecommendations(null);
                                await cancel.current?.();
                                if (!current()) return;
                                await api.request('/children/' + child.id, 'DELETE');
                                sharedMobilePendingTurnQueue.clearChild(child.id);
                                if (!current()) return;
                                setChildren(rows => rows.filter(row => row.id !== child.id));
                                setChildId('');
                                setProgress(null);
                              });
                            },
                          },
                        ],
                      )
                    }
                  />
                )}
                <Text style={styles.small}>
                  Đăng xuất chỉ xóa dữ liệu tạm trên thiết bị, không thu hồi quyền đồng ý hoặc xóa
                  bản thu trên máy chủ.
                </Text>
              </>
            )}
          </>
        )}
        <Text style={styles.footer}>
          {'SpeakUp Kids\nLuyện nói tại nhà cùng người lớn đồng hành'}
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}
