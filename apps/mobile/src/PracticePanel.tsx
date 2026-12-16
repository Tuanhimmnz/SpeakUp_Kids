import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { AppState, Image, Platform, Pressable, Text, View } from 'react-native';
import {
  AudioModule,
  RecordingPresets,
  createAudioPlayer,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import * as Crypto from 'expo-crypto';
import { File, Paths } from 'expo-file-system';
import { isSafeRecordingUri } from './recording-uri';
import {
  AttemptResponse,
  ChildResponse,
  Exercise,
  TERMINAL_STATES,
  buildVietnamesePhonologicalCompanionHint,
  mapErrorCodeToVietnameseMessage,
  sanitizeObservedTranscriptForCompanion,
  selectCompanionDisplayTips,
  type MicPreflightAssessment,
} from '@speakup/contracts';
import type { z } from 'zod';
import { API_BASE, removeRecording } from './api';
import {
  MOBILE_PRACTICE_SLOW_RATE,
  bindDefaultExpoFileSystemCache,
  sharedMobileOfflineCatalogCache,
  wrapMobileSamplePlayerWithRate,
} from './offline-catalog-cache';
import {
  shouldHideMobileExerciseTargetText,
  shouldHideTargetTextInChildMode,
} from './components/ui-kit';
import { hasMobileMessage, message as mobileMessage, resolveMobileErrorMessageVi } from './messages';
import {
  MOBILE_DEFAULT_EXERCISE_SORT_MODE,
  MOBILE_DIALECT_MODE_LABELS,
  MOBILE_SAMPLE_PLAYBACK_ERROR_MESSAGE,
  MOBILE_SYLLABLE_STATUS_LABELS,
  Practice,
  buildMobileChildExerciseCatalogPath,
  buildMobileChoiceSpeakOptions,
  buildMobileExerciseCatalogPath,
  buildMobilePracticeAlignmentView,
  canStartPracticeRecording,
  computeMobileShowableAiScore,
  createMobileMicPreflightController,
  createMobileSamplePlaybackController,
  dbfsSamplesToMicPreflight,
  fetchMobileChildExerciseDeckWithOfflineCache,
  friendlyPracticePhaseLabel,
  generateClientUUID,
  isMobileRecordButtonDisabled,
  isRecoverableMobileAudioInterruption,
  normalizeMobileCatalogRequestPath,
  resolveMobileArticulatoryCue,
  resolveMobileAssetUrl,
  resolveMobileChildDialectBadge,
  resolveMobileExerciseStageMeta,
  resolveMobileMinimalPairContrast,
  resolveMobilePrimaryModelAudioUrl,
  resolveMobileRecordButtonLabel,
  resolvePracticeChildPrompt,
  resolvePracticeHeaderTitle,
  type Capture,
  type Gateway,
  type MobileMicPreflightController,
  type MobileMinimalPairContrastView,
  type MobileSamplePlaybackController,
  type PracticePhase,
} from './practice';
import { styles } from './styles';
import { tokens } from './theme/tokens';
import { Button } from './ui';

export {
  MOBILE_DEFAULT_EXERCISE_SORT_MODE,
  MOBILE_DIALECT_MODE_LABELS,
  MOBILE_SAMPLE_PLAYBACK_ERROR_MESSAGE,
  MOBILE_SYLLABLE_STATUS_LABELS,
  buildMobileChildExerciseCatalogPath,
  buildMobileChoiceSpeakOptions,
  buildMobileExerciseCatalogPath,
  buildMobilePracticeAlignmentView,
  canStartPracticeRecording,
  computeMobileShowableAiScore,
  createMobileMicPreflightController,
  createMobileSamplePlaybackController,
  dbfsSamplesToMicPreflight,
  fetchMobileChildExerciseDeckWithOfflineCache,
  friendlyPracticePhaseLabel,
  generateClientUUID,
  isMobileRecordButtonDisabled,
  isRecoverableMobileAudioInterruption,
  normalizeMobileCatalogRequestPath,
  resolveMobileArticulatoryCue,
  resolveMobileAssetUrl,
  resolveMobileChildDialectBadge,
  resolveMobileExerciseStageMeta,
  resolveMobileMinimalPairContrast,
  resolveMobilePrimaryModelAudioUrl,
  resolveMobileRecordButtonLabel,
  resolvePracticeChildPrompt,
  resolvePracticeHeaderTitle,
  type MobileMinimalPairContrastView,
  type PracticePhase,
};

type AttemptResult = z.infer<typeof AttemptResponse>;
type ExerciseItem = z.infer<typeof Exercise>;
type ChildItem = z.infer<typeof ChildResponse>;

const CAT_BUNDLED_ASSET = require('../assets/cat.png');

try {
  bindDefaultExpoFileSystemCache({
    File,
    cacheDirectory: Paths.cache,
  });
} catch {
  // Non-native test environments fall back automatically to in-memory storage
}

function safeDeleteLocalTempAudio(uri: string | null | undefined): void {
  if (!uri) return;
  try {
    removeRecording(uri);
    return;
  } catch {
    try {
      const tempFile = new File(uri);
      if (isSafeRecordingUri(Paths.cache.uri, tempFile.uri) && tempFile.exists) {
        tempFile.delete();
      }
    } catch {
      // Ignore cleanup race when temporary file was already removed
    }
  }
}

export interface PracticePanelSurfaceProps {
  exercise: ExerciseItem;
  childAgeBand?: string;
  childDialectMode?: string | null;
  consentActive?: boolean;
  assentDeclined?: boolean;
  supervisingAdultMode?: boolean;
  apiBaseUrl?: string;
  phase: PracticePhase;
  error: string;
  result: AttemptResult | null;
  adultGradeResult?: AttemptResult | null;
  parentGradeOpen?: boolean;
  parentGradeLoading?: boolean;
  parentGradeFetchFailed?: boolean;
  onToggleParentGrade?(): void;
  isPlayingModelAudio?: boolean;
  isSpeakerCooldown?: boolean;
  isPreflightActive?: boolean;
  preflightAssessment?: MicPreflightAssessment | null;
  selectedChoiceOption?: string | null;
  onSelectChoiceOption?(option: string): void;
  onPlayModelAudio?(): void;
  onPlaySlowModelAudio?(): void;
  onPlayContrastAudio?(): void;
  onPlaySouthernAudio?(): void;
  onRunMicPreflight?(): void;
  onRecoverInterruptedAudio?(): void;
  onStartOrStop(): void;
  onRetry(): void;
  onClose(action: 'completion' | 'cancellation'): void;
}

export function PracticePanelSurface({
  exercise,
  childAgeBand,
  childDialectMode = null,
  consentActive = true,
  assentDeclined = false,
  supervisingAdultMode = false,
  apiBaseUrl,
  phase,
  error,
  result,
  adultGradeResult = null,
  parentGradeOpen = false,
  parentGradeLoading = false,
  parentGradeFetchFailed = false,
  onToggleParentGrade,
  isPlayingModelAudio = false,
  isSpeakerCooldown = false,
  isPreflightActive = false,
  preflightAssessment = null,
  selectedChoiceOption = null,
  onSelectChoiceOption,
  onPlayModelAudio,
  onPlaySlowModelAudio,
  onPlayContrastAudio,
  onPlaySouthernAudio,
  onRunMicPreflight,
  onRecoverInterruptedAudio,
  onStartOrStop,
  onRetry,
  onClose,
}: PracticePanelSurfaceProps) {
  const imageKey = `${exercise.id}:${exercise.promptImage ?? ''}`;
  const [failedImageKey, setFailedImageKey] = useState<string | null>(null);
  const [articulatoryOpenKey, setArticulatoryOpenKey] = useState<string | null>(null);
  const imageLoadFailed = failedImageKey === imageKey;
  const articulatoryOpen = articulatoryOpenKey === exercise.id;

  const active = phase === 'PREPARING' || phase === 'UPLOADING' || phase === 'WAITING';
  const resolvedPromptUrl = resolveMobileAssetUrl(
    exercise.promptImage,
    apiBaseUrl ?? API_BASE,
    Platform.OS,
  );
  const isUnrenderedSvg =
    Boolean(resolvedPromptUrl?.toLowerCase().endsWith('.svg')) && Platform.OS !== 'web';
  const canRenderVisualPrompt =
    exercise.promptImage === '/cat.svg' ||
    Boolean(resolvedPromptUrl && !isUnrenderedSvg && !imageLoadFailed);
  const hideTarget = shouldHideMobileExerciseTargetText(
    exercise.interactionMode,
    childAgeBand,
    canRenderVisualPrompt,
  );
  const hideAnswerStrictly = shouldHideTargetTextInChildMode(exercise.interactionMode);
  const stageMeta = useMemo(() => resolveMobileExerciseStageMeta(exercise), [exercise]);
  const articulatoryCue = useMemo(() => resolveMobileArticulatoryCue(exercise), [exercise]);
  const contrastView = useMemo(
    () =>
      resolveMobileMinimalPairContrast(exercise, {
        dialectMode: childDialectMode,
        apiBaseUrl: apiBaseUrl ?? API_BASE,
        platformOs: Platform.OS,
      }),
    [apiBaseUrl, childDialectMode, exercise],
  );
  const hasPlayablePrimaryAudio = Boolean(
    resolveMobilePrimaryModelAudioUrl(exercise, {
      dialectMode: childDialectMode,
      apiBaseUrl: apiBaseUrl ?? API_BASE,
      platformOs: Platform.OS,
    }),
  );
  const imageAlt = hideAnswerStrictly
    ? 'Hình minh họa đố vui — Nhìn hình và gọi tên nhé!'
    : exercise.interactionMode === 'CHOICE_SPEAK'
      ? 'Hình minh họa gợi ý chọn từ'
      : exercise.title;

  const choiceOptions = useMemo(
    () => (exercise.interactionMode === 'CHOICE_SPEAK' ? buildMobileChoiceSpeakOptions(exercise) : []),
    [exercise],
  );

  const recordDisabled = isMobileRecordButtonDisabled({
    phase,
    consentActive,
    assentDeclined,
    isPlayingModelAudio,
    isSpeakerCooldown,
    isPreflightActive,
  });

  const recordButtonLabel = resolveMobileRecordButtonLabel(
    phase,
    isPlayingModelAudio,
    isSpeakerCooldown,
  );

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text style={styles.eyebrow}>
          {exercise.interactionMode === 'LISTEN_REPEAT'
            ? 'NGHE MẪU · NÓI LẠI'
            : exercise.interactionMode === 'CHOICE_SPEAK'
              ? 'CHỌN TỪ · NÓI CÙNG MÌNH'
              : 'NHÌN HÌNH · GỌI TÊN'}
        </Text>
        <Text testID="practice-stage-badge" style={styles.badge}>
          {stageMeta.shortLabel}
        </Text>
        <Text testID="practice-phase" style={styles.badge}>
          {friendlyPracticePhaseLabel(phase)}
        </Text>
      </View>

      <Text maxFontSizeMultiplier={tokens.typography.maxFontScale.child} style={styles.title}>
        {resolvePracticeHeaderTitle(exercise)}
      </Text>

      {!hideAnswerStrictly && Boolean(exercise.dialoguePrompt?.trim()) && (
        <View
          testID="practice-dialogue-bubble"
          style={{
            paddingVertical: 10,
            paddingHorizontal: 14,
            borderRadius: tokens.radius.lg,
            backgroundColor: '#F3E8FF',
            borderWidth: 1,
            borderColor: '#C084FC',
          }}
        >
          <Text style={[styles.label, { color: '#3B0764', fontWeight: '700' }]}>
            Chim Chích hỏi: “{exercise.dialoguePrompt?.trim()}”
          </Text>
        </View>
      )}

      {exercise.promptImage === '/cat.svg' ? (
        <Image
          source={CAT_BUNDLED_ASSET}
          accessibilityLabel={imageAlt}
          style={styles.cat}
          resizeMode="contain"
        />
      ) : exercise.promptImage ? (
        resolvedPromptUrl && !isUnrenderedSvg && !imageLoadFailed ? (
          <Image
            source={{ uri: resolvedPromptUrl }}
            accessibilityLabel={imageAlt}
            style={styles.cat}
            resizeMode="contain"
            onError={() => setFailedImageKey(imageKey)}
          />
        ) : (
          <View
            accessible
            accessibilityRole="image"
            accessibilityLabel={imageAlt}
            style={[
              styles.cat,
              {
                justifyContent: 'center',
                alignItems: 'center',
                padding: 16,
                gap: 6,
              },
            ]}
          >
            <Text style={styles.small}>Hình minh họa bài luyện</Text>
            <Text style={styles.label}>
              {exercise.interactionMode === 'PICTURE_NAMING'
                ? 'Hình đố vui — Nhìn hình và gọi tên nhé!'
                : 'Cùng lắng nghe và nói theo nhé!'}
            </Text>
          </View>
        )
      ) : null}

      {exercise.interactionMode === 'LISTEN_REPEAT' && !hideTarget && (
        <View
          style={{
            paddingVertical: 14,
            paddingHorizontal: 18,
            borderRadius: tokens.radius.lg,
            backgroundColor: tokens.hsl(tokens.themes.child.surfaceRaised),
            borderWidth: 1,
            borderColor: tokens.hsl(tokens.themes.child.border),
            alignItems: 'center',
          }}
        >
          <Text
            testID="practice-target-text"
            maxFontSizeMultiplier={tokens.typography.maxFontScale.child}
            style={{
              fontFamily: 'Literata',
              fontSize: 28,
              lineHeight: 36,
              color: tokens.hsl(tokens.themes.child.text),
              textAlign: 'center',
            }}
          >
            {exercise.targetText}
          </Text>
        </View>
      )}

      {exercise.interactionMode === 'CHOICE_SPEAK' &&
        choiceOptions.length > 0 &&
        !(childAgeBand === '4-6' && canRenderVisualPrompt && choiceOptions.length <= 1) && (
        <View testID="practice-choice-options" style={styles.row}>
          {choiceOptions.map((option, idx) => {
            const selected = selectedChoiceOption === option;
            return (
              <Pressable
                key={option}
                testID={`choice-pill-${idx}`}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`Gợi ý: ${option}`}
                onPress={() => onSelectChoiceOption?.(option)}
                style={{
                  minHeight: 52,
                  paddingHorizontal: 18,
                  borderRadius: tokens.radius.lg,
                  borderWidth: 2,
                  borderColor: selected
                    ? tokens.hsl(tokens.brand['brand-teal'])
                    : tokens.hsl(tokens.themes.child.border),
                  backgroundColor: selected
                    ? tokens.hsl(tokens.brand['brand-mint'], 0.2)
                    : tokens.hsl(tokens.themes.child.surfaceRaised),
                  justifyContent: 'center',
                  alignItems: 'center',
                  flexGrow: 1,
                }}
              >
                <Text
                  style={{
                    fontFamily: 'Nunito',
                    fontSize: 18,
                    fontWeight: '700',
                    color: tokens.hsl(tokens.themes.child.text),
                  }}
                >
                  {option}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}

      {hasPlayablePrimaryAudio &&
        exercise.interactionMode !== 'PICTURE_NAMING' &&
        (onPlayModelAudio || onPlaySlowModelAudio) && (
          <View style={styles.row}>
            {onPlayModelAudio && (
              <Button
                testID="play-model-audio-button"
                secondary
                disabled={
                  active || phase === 'RECORDING' || isPlayingModelAudio || isPreflightActive
                }
                title={isPlayingModelAudio ? 'Đang phát mẫu…' : 'Nghe mẫu'}
                onPress={onPlayModelAudio}
              />
            )}
            {onPlaySlowModelAudio && (
              <Button
                testID="play-slow-model-audio-button"
                secondary
                disabled={
                  active || phase === 'RECORDING' || isPlayingModelAudio || isPreflightActive
                }
                title={isPlayingModelAudio ? 'Đang phát chậm…' : 'Nghe chậm 0,8×'}
                onPress={onPlaySlowModelAudio}
              />
            )}
          </View>
        )}

      {!hideAnswerStrictly && contrastView && (
        <View
          testID="practice-minimal-pair-pill"
          style={{
            paddingVertical: 10,
            paddingHorizontal: 14,
            borderRadius: tokens.radius.lg,
            backgroundColor: '#E0F2FE',
            borderWidth: 1,
            borderColor: '#7DD3FC',
            gap: 8,
          }}
        >
          <Text style={[styles.label, { color: '#0369A1', fontWeight: '700', textAlign: 'center' }]}>
            {contrastView.contrastHeaderLabel}
          </Text>
          {contrastView.foilHintLabel && (
            <Text style={[styles.small, { color: '#0369A1', textAlign: 'center' }]}>
              {contrastView.foilHintLabel}
            </Text>
          )}
          {(Boolean(contrastView.minimalPairAudioUrl && onPlayContrastAudio) ||
            Boolean(contrastView.southernModelAudioUrl && onPlaySouthernAudio)) && (
            <View style={styles.row}>
              {Boolean(contrastView.minimalPairAudioUrl) && onPlayContrastAudio && (
                <Button
                  testID="play-contrast-audio-button"
                  secondary
                  compact
                  disabled={
                    active || phase === 'RECORDING' || isPlayingModelAudio || isPreflightActive
                  }
                  title={contrastView.playContrastAudioLabel}
                  onPress={onPlayContrastAudio}
                />
              )}
              {Boolean(contrastView.southernModelAudioUrl) && onPlaySouthernAudio && (
                <Button
                  testID="play-southern-audio-button"
                  secondary
                  compact
                  disabled={
                    active || phase === 'RECORDING' || isPlayingModelAudio || isPreflightActive
                  }
                  title={contrastView.playSouthernAudioLabel}
                  onPress={onPlaySouthernAudio}
                />
              )}
            </View>
          )}
        </View>
      )}

      {!hideAnswerStrictly && articulatoryCue && (
        <View
          testID="practice-articulatory-card"
          style={{
            padding: 12,
            borderRadius: tokens.radius.lg,
            backgroundColor: tokens.hsl(tokens.themes.child.surfaceRaised),
            borderWidth: 1,
            borderColor: tokens.hsl(tokens.themes.child.border),
            gap: 8,
          }}
        >
          <Button
            testID="practice-articulatory-toggle"
            secondary
            compact
            title={
              articulatoryOpen
                ? 'Thu gọn Khẩu hình 3 bước'
                : 'Khẩu hình 3 bước (Đầu lưỡi · Môi · Luồng hơi)'
            }
            onPress={() =>
              setArticulatoryOpenKey(prev => (prev === exercise.id ? null : exercise.id))
            }
          />
          {articulatoryOpen && (
            <View style={{ gap: 6 }}>
              <Text style={styles.label}>{articulatoryCue.title}</Text>
              <Text style={styles.small}>1. Đầu lưỡi: {articulatoryCue.tonguePlacement}</Text>
              <Text style={styles.small}>2. Môi: {articulatoryCue.lipShape}</Text>
              <Text style={styles.small}>3. Luồng hơi: {articulatoryCue.airflowGuide}</Text>
            </View>
          )}
        </View>
      )}

      <Text maxFontSizeMultiplier={tokens.typography.maxFontScale.child} style={styles.prompt}>
        {resolvePracticeChildPrompt(exercise, phase, result)}
      </Text>

      <Text style={[styles.body, { fontSize: 18, lineHeight: 26 }]}>
        Tối đa 14 giây. Micro chỉ mở khi bấm ghi âm. Im lặng hoặc trục trặc micro không tính vào lượt luyện của bé.
      </Text>

      {error !== '' && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error === 'AUDIO_PLAYBACK_FAILED'
            ? MOBILE_SAMPLE_PLAYBACK_ERROR_MESSAGE
            : hasMobileMessage(error)
              ? mobileMessage(error)
              : resolveMobileErrorMessageVi(error) || mapErrorCodeToVietnameseMessage(error)}
        </Text>
      )}

      {onRecoverInterruptedAudio &&
        isRecoverableMobileAudioInterruption({
          phase,
          error,
          consentActive,
          assentDeclined,
        }) && (
          <View
            testID="mobile.practice.interruptedRecoveryCard"
            style={{
              padding: 12,
              borderRadius: tokens.radius.lg,
              backgroundColor: '#CCFBF1',
              borderWidth: 1,
              borderColor: '#0F766E',
              gap: 8,
            }}
          >
            <Text style={[styles.small, { color: '#115E59', fontWeight: '700', fontSize: 16, lineHeight: 24 }]}>
              Cuộc gọi hoặc âm thanh hệ thống vừa làm micro tạm nghỉ. Thẻ bài của bé vẫn giữ nguyên!
            </Text>
            <Pressable
              testID="mobile.practice.recoverInterruptedAudioBtn"
              accessibilityRole="button"
              accessibilityLabel="Mở lại mic để bé nói tiếp"
              disabled={isPlayingModelAudio || isSpeakerCooldown || isPreflightActive}
              onPress={onRecoverInterruptedAudio}
              style={{
                minHeight: 48,
                paddingHorizontal: 16,
                paddingVertical: 12,
                borderRadius: tokens.radius.lg,
                backgroundColor: '#177875',
                justifyContent: 'center',
                alignItems: 'center',
                opacity:
                  isPlayingModelAudio || isSpeakerCooldown || isPreflightActive ? 0.55 : 1,
              }}
            >
              <Text
                style={{
                  fontFamily: 'Nunito',
                  fontSize: 18,
                  fontWeight: '800',
                  color: '#FFFFFF',
                }}
              >
                Mở lại mic để bé nói tiếp
              </Text>
            </Pressable>
          </View>
        )}

      {assentDeclined && phase !== 'CLOSED' && (
        <Text testID="mobile-assent-declined-notice" style={styles.notice}>
          Không sao cả! Khi nào con sẵn sàng thì bấm &quot;Con sẵn sàng!&quot; ở trên để mở micro nhé.
        </Text>
      )}

      {phase === 'CLOSED' ? (
        <Text style={styles.notice}>Phiên đã kết thúc. Chọn lại bài luyện để mở phiên mới.</Text>
      ) : (
        <Button
          testID="record-button"
          primaryChildCta
          disabled={recordDisabled}
          title={recordButtonLabel}
          onPress={onStartOrStop}
        />
      )}

      {phase === 'ERROR' && (
        <Button title="Thử lại cùng lần luyện" secondary onPress={onRetry} />
      )}

      {onRunMicPreflight && phase !== 'CLOSED' && (
        <View style={{ gap: 8 }}>
          <Button
            testID="mic-preflight-button"
            secondary
            compact
            disabled={
              active ||
              phase === 'RECORDING' ||
              isPreflightActive ||
              !consentActive ||
              assentDeclined ||
              isPlayingModelAudio ||
              isSpeakerCooldown
            }
            title={isPreflightActive ? 'Đang kiểm tra micro…' : 'Kiểm tra micro nhanh'}
            onPress={onRunMicPreflight}
          />
          {preflightAssessment && (
            <View
              testID="mic-preflight-status"
              style={{
                padding: 12,
                borderRadius: tokens.radius.md,
                backgroundColor: tokens.hsl(tokens.themes.child.surfaceRaised),
                borderWidth: 1,
                borderColor: tokens.hsl(tokens.themes.child.border),
                gap: 4,
              }}
            >
              <Text style={styles.label}>{preflightAssessment.label}</Text>
              <Text style={styles.small}>{preflightAssessment.hint}</Text>
            </View>
          )}
        </View>
      )}

      <View style={styles.row}>
        <Button
          title="Kết thúc phiên"
          secondary
          compact
          disabled={active || phase === 'RECORDING'}
          onPress={() => onClose('completion')}
        />
        <Button
          title="Hủy phiên"
          secondary
          compact
          disabled={active || phase === 'RECORDING'}
          onPress={() => onClose('cancellation')}
        />
      </View>

      {supervisingAdultMode &&
        consentActive &&
        phase === 'FEEDBACK' &&
        result !== null &&
        TERMINAL_STATES.has(result.jobStatus) && (
          <View style={{ gap: 8 }}>
            {onToggleParentGrade && (
              <Button
                testID="mobile-toggle-ai-grade"
                secondary
                title={
                  parentGradeOpen
                    ? 'Ẩn nhận xét chi tiết (để bé luyện tiếp)'
                    : 'Phụ huynh xem nhận xét chi tiết lượt nói'
                }
                onPress={onToggleParentGrade}
              />
            )}
            {parentGradeOpen &&
              (() => {
                const effectiveAttempt = adultGradeResult ?? result;
                const aiScore = computeMobileShowableAiScore(exercise, effectiveAttempt);
                const cleanObserved = sanitizeObservedTranscriptForCompanion(
                  effectiveAttempt.speech?.transcript,
                );
                const effectiveCode =
                  effectiveAttempt.evaluation?.feedbackCode ?? effectiveAttempt.feedbackCode;
                const isTechnicalOrCancelled =
                  effectiveAttempt.jobStatus === 'FAILED' ||
                  effectiveAttempt.jobStatus === 'TIMED_OUT' ||
                  effectiveAttempt.jobStatus === 'CANCELLED' ||
                  effectiveAttempt.jobStatus === 'EXPIRED' ||
                  effectiveAttempt.feedbackCode === 'TECHNICAL_ERROR' ||
                  effectiveAttempt.feedbackCode === 'CANCELLED';
                const hidePictureSecret =
                  exercise.interactionMode === 'PICTURE_NAMING' &&
                  effectiveAttempt.jobStatus !== 'COMPLETED';
                const coachingTips =
                  effectiveCode === 'TARGET_MATCHED' || isTechnicalOrCancelled || hidePictureSecret
                    ? []
                    : selectCompanionDisplayTips(
                        buildVietnamesePhonologicalCompanionHint({
                          targetText: exercise.targetText,
                          acceptedAnswers: exercise.acceptedAnswers,
                          observedTranscript: cleanObserved,
                          audience: 'ADULT_COMPANION_ONLY',
                        }),
                        2,
                      );
                const alignmentView = buildMobilePracticeAlignmentView({
                  exercise,
                  attempt: effectiveAttempt,
                  childAgeBand,
                });
                return (
                  <View testID="mobile-ai-grade-card" style={styles.details}>
                    <Text style={styles.eyebrow}>NHẬN XÉT ĐỒNG HÀNH DÀNH CHO PHỤ HUYNH</Text>
                    {parentGradeLoading ? (
                      <Text style={styles.body}>Đang tải kết quả đối sánh chi tiết…</Text>
                    ) : (
                      <>
                        <Text
                          testID="mobile-ai-score-value"
                          style={[styles.title, { fontSize: 22, lineHeight: 28 }]}
                        >
                          {aiScore.scoreLabel}
                        </Text>
                        <Text style={styles.body}>{aiScore.cheerMessage}</Text>
                        <Text style={styles.label}>
                          {effectiveCode === 'TARGET_MATCHED'
                            ? 'Đạt mục tiêu — Phát âm khớp mẫu!'
                            : isTechnicalOrCancelled
                              ? 'Tạm dừng kỹ thuật — Lượt này giữ nguyên, mời thu lại'
                              : effectiveAttempt.jobStatus === 'REJECTED'
                                ? 'Cần thu lại gần micro hơn'
                                : 'Chưa khớp mục tiêu — Cùng nghe mẫu và thử lại nhé'}
                        </Text>
                        <Text style={styles.small}>
                          Từ mục tiêu:{' '}
                          {hidePictureSecret
                            ? '(ẩn đến khi hoàn tất gọi tên hình)'
                            : exercise.targetText}{' '}
                          · Hệ thống nghe được:{' '}
                          {cleanObserved
                            ? `“${cleanObserved}”`
                            : parentGradeFetchFailed
                              ? '(chưa tải được bản ghi chữ — bấm đóng mở lại để thử lại)'
                              : '(chưa tách rõ âm tiết)'}
                        </Text>
                        {alignmentView && (
                          <View testID="mobile-syllable-alignment" style={{ gap: 6 }}>
                            <Text style={styles.label}>Đối sánh từng âm tiết:</Text>
                            <View style={styles.wrap}>
                              {alignmentView.chips.map(chip => (
                                <View
                                  key={`${chip.index}-${chip.targetSyllable}`}
                                  testID={`mobile-syllable-chip-${chip.index}`}
                                  accessibilityLabel={`${chip.targetSyllable}: ${chip.statusLabel}`}
                                  style={{
                                    paddingVertical: 6,
                                    paddingHorizontal: 10,
                                    borderRadius: tokens.radius.md,
                                    borderWidth: 1,
                                    borderColor:
                                      chip.status === 'EXACT'
                                        ? '#166534'
                                        : chip.status === 'MISSED'
                                          ? '#9A3412'
                                          : '#B45309',
                                    backgroundColor:
                                      chip.status === 'EXACT'
                                        ? '#DCFCE7'
                                        : chip.status === 'MISSED'
                                          ? '#FFEDD5'
                                          : '#FEF3C7',
                                  }}
                                >
                                  <Text style={[styles.small, { color: '#1E293B', fontWeight: '700' }]}>
                                    {chip.targetSyllable} · {chip.statusLabel}
                                    {chip.status !== 'EXACT' && chip.observedSyllable
                                      ? ` (“${chip.observedSyllable}”)`
                                      : ''}
                                  </Text>
                                </View>
                              ))}
                            </View>
                            <Text testID="mobile-ai-articulatory-tip" style={styles.small}>
                              Mẹo khẩu hình: {alignmentView.articulatoryTip}
                            </Text>
                          </View>
                        )}
                        {coachingTips.map(tip => (
                          <Text key={tip} style={styles.small}>
                            • {tip}
                          </Text>
                        ))}
                        <Text style={styles.small}>
                          Nhận dạng tự động hỗ trợ đồng hành tại nhà, chưa hiệu chuẩn trên giọng trẻ.
                        </Text>
                      </>
                    )}
                  </View>
                );
              })()}
          </View>
        )}
    </View>
  );
}

export function PracticePanel({
  api,
  child,
  exercise,
  assentDeclined = false,
  supervisingAdultMode = false,
  apiBaseUrl,
  onResult,
  onCancelReady,
}: {
  api: Gateway;
  child: ChildItem;
  exercise: ExerciseItem;
  assentDeclined?: boolean;
  supervisingAdultMode?: boolean;
  apiBaseUrl?: string;
  onResult(): void;
  onCancelReady(value: (() => Promise<void>) | null): void;
}) {
  const roundKey = `${child.id}:${exercise.id}`;
  const roundKeyRef = useRef<string>(roundKey);
  const practiceRef = useRef<Practice | null>(null);
  const mobilePlaybackRef = useRef<MobileSamplePlaybackController | null>(null);
  const samplePlaybackRateRef = useRef<number>(1.0);
  const micPreflightRef = useRef<MobileMicPreflightController | null>(null);
  const autoPlayedKeyRef = useRef<string>('');
  const unmountedRef = useRef<boolean>(false);

  const [isPlayingModelAudio, setIsPlayingModelAudio] = useState(false);
  const [isSpeakerCooldown, setIsSpeakerCooldown] = useState(false);
  const [isPreflightActive, setIsPreflightActive] = useState(false);
  const [preflightState, setPreflightState] = useState<{
    key: string;
    value: MicPreflightAssessment | null;
  }>({ key: roundKey, value: null });
  const [choiceState, setChoiceState] = useState<{ key: string; value: string | null }>({
    key: roundKey,
    value: null,
  });
  const [playbackErrorState, setPlaybackErrorState] = useState<{ key: string; value: string }>({
    key: roundKey,
    value: '',
  });

  const preflightAssessment = preflightState.key === roundKey ? preflightState.value : null;
  const selectedChoiceOption = choiceState.key === roundKey ? choiceState.value : null;
  const playbackError = playbackErrorState.key === roundKey ? playbackErrorState.value : '';

  useEffect(() => {
    roundKeyRef.current = roundKey;
  }, [roundKey]);

  const getMobilePlayback = useCallback((): MobileSamplePlaybackController => {
    if (!mobilePlaybackRef.current) {
      mobilePlaybackRef.current = createMobileSamplePlaybackController({
        speakerCooldownMs: 250,
        defaultFallbackMs: 5500,
        configureAudioMode: () =>
          setAudioModeAsync({
            allowsRecording: false,
            playsInSilentMode: true,
            shouldPlayInBackground: false,
          }),
        createPlayer: uri => {
          const rate = samplePlaybackRateRef.current;
          const rawPlayer = createAudioPlayer({ uri }, { updateInterval: 100 });
          try {
            rawPlayer.setPlaybackRate(rate, 'high');
          } catch {}
          return wrapMobileSamplePlayerWithRate(rawPlayer, rate);
        },
        onStateChange: snap => {
          if (unmountedRef.current) return;
          setIsPlayingModelAudio(snap.isPlayingModelAudio);
          setIsSpeakerCooldown(snap.isSpeakerCooldown);
        },
        onError: code => {
          if (unmountedRef.current) return;
          setPlaybackErrorState({ key: roundKeyRef.current, value: code });
        },
      });
    }
    return mobilePlaybackRef.current;
  }, []);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      mobilePlaybackRef.current?.stop({ silent: true });
      void micPreflightRef.current?.stop({ silent: true });
    };
  }, []);

  const recorder = useAudioRecorder(
    {
      ...RecordingPresets.HIGH_QUALITY,
      numberOfChannels: 1,
      sampleRate: 16000,
      bitRate: 64000,
      directory: 'cache',
    },
    status => {
      const currentPhase = practiceRef.current?.snapshot().phase;
      if (
        (status.hasError || status.isFinished) &&
        (currentPhase === 'RECORDING' || currentPhase === 'PREPARING')
      ) {
        safeDeleteLocalTempAudio(recorder.uri ?? status.url);
        void practiceRef.current?.interrupt('AUDIO_INTERRUPTED');
      }
    },
  );
  const nativeState = useAudioRecorderState(recorder, 200);

  const preflightRecorder = useAudioRecorder({
    ...RecordingPresets.HIGH_QUALITY,
    numberOfChannels: 1,
    sampleRate: 16000,
    bitRate: 64000,
    isMeteringEnabled: true,
    directory: 'cache',
  });
  const preflightRecorderRef = useRef(preflightRecorder);
  useEffect(() => {
    preflightRecorderRef.current = preflightRecorder;
  }, [preflightRecorder]);

  const getMicPreflight = useCallback((): MobileMicPreflightController => {
    if (!micPreflightRef.current) {
      micPreflightRef.current = createMobileMicPreflightController({
        durationMs: 1500,
        meterIntervalMs: 100,
        checkPermission: async () => {
          const perm = await AudioModule.getRecordingPermissionsAsync();
          return perm.granted || (await AudioModule.requestRecordingPermissionsAsync()).granted;
        },
        enableRecordingMode: () =>
          setAudioModeAsync({
            allowsRecording: true,
            playsInSilentMode: true,
            shouldPlayInBackground: false,
            interruptionMode: 'doNotMix',
          }),
        disableRecordingMode: async () => {
          const mainPhase = practiceRef.current?.snapshot().phase ?? 'IDLE';
          if (mainPhase === 'PREPARING' || mainPhase === 'RECORDING') return;
          await setAudioModeAsync({ allowsRecording: false });
        },
        prepareRecorder: () => preflightRecorderRef.current.prepareToRecordAsync(),
        startRecorder: () => preflightRecorderRef.current.record(),
        stopRecorderIfActive: async () => {
          const rec = preflightRecorderRef.current;
          const status = rec.getStatus();
          if (status.isRecording || status.canRecord) {
            await rec.stop();
          }
        },
        readMeteringDb: () => {
          const status = preflightRecorderRef.current.getStatus();
          return typeof status.metering === 'number' && Number.isFinite(status.metering)
            ? status.metering
            : null;
        },
        cleanupTempAudio: () => {
          const rec = preflightRecorderRef.current;
          const tempUri = rec.uri ?? rec.getStatus().url;
          safeDeleteLocalTempAudio(tempUri);
        },
        onStateChange: snap => {
          if (unmountedRef.current) return;
          setIsPreflightActive(snap.isActive);
        },
        onComplete: assessment => {
          if (unmountedRef.current) return;
          setPreflightState({ key: roundKeyRef.current, value: assessment });
        },
        onError: code => {
          if (unmountedRef.current) return;
          setPlaybackErrorState({ key: roundKeyRef.current, value: code });
        },
      });
    }
    return micPreflightRef.current;
  }, []);

  const stopModelPlayback = useCallback(() => {
    samplePlaybackRateRef.current = 1.0;
    mobilePlaybackRef.current?.stop();
    if (!unmountedRef.current) {
      setIsPlayingModelAudio(false);
      setIsSpeakerCooldown(false);
    }
  }, []);

  const stopMicPreflight = useCallback(async () => {
    await micPreflightRef.current?.stop();
    if (!unmountedRef.current) {
      setIsPreflightActive(false);
    }
  }, []);

  const playSampleAudioUri = useCallback(
    (
      resolvedUrl: string | null,
      itemSubKey: string,
      options?: { silentAutoplay?: boolean; playbackRate?: number },
    ) => {
      const currentPhase = practiceRef.current?.snapshot().phase ?? 'IDLE';
      if (['PREPARING', 'RECORDING', 'UPLOADING', 'WAITING'].includes(currentPhase)) return;
      if (!resolvedUrl) {
        stopModelPlayback();
        return;
      }
      if (child.id) {
        autoPlayedKeyRef.current = `${child.id}:${exercise.id}`;
      }
      samplePlaybackRateRef.current =
        options?.playbackRate === MOBILE_PRACTICE_SLOW_RATE ? MOBILE_PRACTICE_SLOW_RATE : 1.0;
      setPlaybackErrorState({ key: roundKey, value: '' });
      getMobilePlayback().play({
        uri: resolvedUrl,
        itemKey: `${exercise.id}:${itemSubKey}`,
        silentAutoplay: options?.silentAutoplay,
      });
    },
    [child.id, exercise.id, getMobilePlayback, roundKey, stopModelPlayback],
  );

  const playModelAudio = useCallback(
    (options?: { silentAutoplay?: boolean }) => {
      const primaryUrl = resolveMobilePrimaryModelAudioUrl(exercise, {
        dialectMode: child.dialectMode ?? null,
        apiBaseUrl: apiBaseUrl ?? API_BASE,
        platformOs: Platform.OS,
      });
      if (!primaryUrl) return;
      playSampleAudioUri(primaryUrl, 'primary', options);
    },
    [apiBaseUrl, child.dialectMode, exercise, playSampleAudioUri],
  );

  const playSlowModelAudio = useCallback(() => {
    const primaryUrl = resolveMobilePrimaryModelAudioUrl(exercise, {
      dialectMode: child.dialectMode ?? null,
      apiBaseUrl: apiBaseUrl ?? API_BASE,
      platformOs: Platform.OS,
    });
    if (!primaryUrl) return;
    playSampleAudioUri(primaryUrl, 'primary-slow', {
      playbackRate: MOBILE_PRACTICE_SLOW_RATE,
    });
  }, [apiBaseUrl, child.dialectMode, exercise, playSampleAudioUri]);

  const playContrastAudio = useCallback(() => {
    const contrastUrl = resolveMobileAssetUrl(
      exercise.minimalPairAudio,
      apiBaseUrl ?? API_BASE,
      Platform.OS,
    );
    if (!contrastUrl) return;
    playSampleAudioUri(contrastUrl, 'contrast');
  }, [apiBaseUrl, exercise.minimalPairAudio, playSampleAudioUri]);

  const playSouthernAudio = useCallback(() => {
    const southernUrl = resolveMobileAssetUrl(
      exercise.southernModelAudio,
      apiBaseUrl ?? API_BASE,
      Platform.OS,
    );
    if (!southernUrl) return;
    playSampleAudioUri(southernUrl, 'southern');
  }, [apiBaseUrl, exercise.southernModelAudio, playSampleAudioUri]);

  const runMicPreflight = useCallback(async () => {
    const currentPhase = practiceRef.current?.snapshot().phase ?? 'IDLE';
    const preflightBusy =
      isPreflightActive || Boolean(micPreflightRef.current?.snapshot().isActive);
    if (preflightBusy || ['PREPARING', 'RECORDING', 'UPLOADING', 'WAITING'].includes(currentPhase)) {
      return;
    }
    stopModelPlayback();
    setPlaybackErrorState({ key: roundKey, value: '' });
    setPreflightState({ key: roundKey, value: null });
    await getMicPreflight().start();
  }, [getMicPreflight, isPreflightActive, roundKey, stopModelPlayback]);

  const capture = useMemo<Capture>(
    () => ({
      permission: async () => {
        const permission = await AudioModule.getRecordingPermissionsAsync();
        return permission.granted || (await AudioModule.requestRecordingPermissionsAsync()).granted;
      },
      prepare: async () => {
        await setAudioModeAsync({
          allowsRecording: true,
          playsInSilentMode: true,
          shouldPlayInBackground: false,
          interruptionMode: 'doNotMix',
        });
        await recorder.prepareToRecordAsync();
      },
      record: () => recorder.record(),
      stop: async () => {
        await recorder.stop();
        if (!recorder.uri) throw new Error('RECORDING_DISCARDED');
        return recorder.uri;
      },
      remove: async uri => removeRecording(uri),
      discard: async () => {
        const statusBefore = recorder.getStatus();
        const pendingUri = recorder.uri ?? statusBefore.url ?? null;
        try {
          if (statusBefore.isRecording || statusBefore.canRecord) {
            await recorder.stop();
          }
        } catch {
          // OS call or audio focus interruption may have already halted native recorder
        }
        const afterUri = recorder.uri ?? recorder.getStatus().url ?? pendingUri;
        await setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
          shouldPlayInBackground: false,
        }).catch(() => undefined);
        if (afterUri) {
          safeDeleteLocalTempAudio(afterUri);
        }
        if (pendingUri && pendingUri !== afterUri) {
          safeDeleteLocalTempAudio(pendingUri);
        }
      },
    }),
    [recorder],
  );

  const practice = useMemo(
    () =>
      new Practice(api, capture, { childId: child.id, exerciseId: exercise.id }, () =>
        generateClientUUID(Crypto),
      ),
    [api, capture, child.id, exercise.id],
  );
  const state = useSyncExternalStore(practice.subscribe, practice.snapshot);

  const attemptGradeKey = `${roundKey}:${state.result?.attemptId ?? 'none'}`;
  const gradeAbortRef = useRef<AbortController | null>(null);
  const [parentGradeState, setParentGradeState] = useState<{
    key: string;
    open: boolean;
    loading: boolean;
    fetchFailed: boolean;
    adultResult: AttemptResult | null;
  }>({
    key: attemptGradeKey,
    open: false,
    loading: false,
    fetchFailed: false,
    adultResult: null,
  });

  const cancelGradeFetch = useCallback(() => {
    gradeAbortRef.current?.abort();
    gradeAbortRef.current = null;
  }, []);

  const resetParentGrade = useCallback(() => {
    cancelGradeFetch();
    setParentGradeState({
      key: '',
      open: false,
      loading: false,
      fetchFailed: false,
      adultResult: null,
    });
  }, [cancelGradeFetch]);

  const gateScopeKey = `${supervisingAdultMode ? '1' : '0'}:${child.consentActive ? '1' : '0'}`;
  const [trackedGateScope, setTrackedGateScope] = useState<string>(gateScopeKey);
  if (trackedGateScope !== gateScopeKey) {
    setTrackedGateScope(gateScopeKey);
    if (!supervisingAdultMode || !child.consentActive) {
      setParentGradeState({
        key: '',
        open: false,
        loading: false,
        fetchFailed: false,
        adultResult: null,
      });
    }
  }

  useEffect(() => {
    if (!supervisingAdultMode || !child.consentActive) {
      cancelGradeFetch();
    }
  }, [cancelGradeFetch, child.consentActive, supervisingAdultMode]);

  const canDisplayGradeControls =
    supervisingAdultMode &&
    child.consentActive &&
    state.phase === 'FEEDBACK' &&
    state.result !== null &&
    TERMINAL_STATES.has(state.result.jobStatus);

  const isParentGradeOpen =
    canDisplayGradeControls && parentGradeState.key === attemptGradeKey && parentGradeState.open;
  const isParentGradeLoading =
    canDisplayGradeControls && parentGradeState.key === attemptGradeKey && parentGradeState.loading;
  const isParentGradeFetchFailed =
    canDisplayGradeControls &&
    parentGradeState.key === attemptGradeKey &&
    parentGradeState.fetchFailed;
  const adultGradeResult =
    canDisplayGradeControls && parentGradeState.key === attemptGradeKey
      ? parentGradeState.adultResult
      : null;

  const handleToggleParentGrade = useCallback(() => {
    const curResult = state.result;
    if (
      !supervisingAdultMode ||
      !child.consentActive ||
      state.phase !== 'FEEDBACK' ||
      !curResult ||
      !TERMINAL_STATES.has(curResult.jobStatus)
    ) {
      return;
    }
    const targetKey = `${roundKey}:${curResult.attemptId}`;
    const currentlyOpen = parentGradeState.key === targetKey && parentGradeState.open;
    if (currentlyOpen) {
      cancelGradeFetch();
      setParentGradeState(prev =>
        prev.key === targetKey ? { ...prev, open: false, loading: false } : prev,
      );
      return;
    }
    const existingAdult =
      parentGradeState.key === targetKey ? parentGradeState.adultResult : null;
    const hasCompleteAdultData =
      existingAdult !== null &&
      (existingAdult.speech !== null || existingAdult.jobStatus !== 'COMPLETED');
    const inlineAlreadyComplete =
      curResult.speech !== null || curResult.jobStatus !== 'COMPLETED';
    if (hasCompleteAdultData || inlineAlreadyComplete) {
      setParentGradeState({
        key: targetKey,
        open: true,
        loading: false,
        fetchFailed: false,
        adultResult: existingAdult ?? curResult,
      });
      return;
    }
    cancelGradeFetch();
    const ctrl = new AbortController();
    gradeAbortRef.current = ctrl;
    setParentGradeState({
      key: targetKey,
      open: true,
      loading: true,
      fetchFailed: false,
      adultResult: null,
    });
    void api
      .request('/attempts/' + curResult.attemptId, 'GET', undefined, undefined, ctrl.signal)
      .then(raw => {
        if (unmountedRef.current || ctrl.signal.aborted) return;
        const parsed = AttemptResponse.safeParse(raw);
        const usablePayload =
          parsed.success && (parsed.data.speech !== null || parsed.data.jobStatus !== 'COMPLETED')
            ? parsed.data
            : null;
        setParentGradeState(prev =>
          prev.key === targetKey
            ? {
                ...prev,
                loading: false,
                fetchFailed: usablePayload === null,
                adultResult: usablePayload,
              }
            : prev,
        );
      })
      .catch(() => {
        if (unmountedRef.current || ctrl.signal.aborted) return;
        setParentGradeState(prev =>
          prev.key === targetKey
            ? { ...prev, loading: false, fetchFailed: true, adultResult: null }
            : prev,
        );
      });
  }, [
    api,
    cancelGradeFetch,
    child.consentActive,
    parentGradeState,
    roundKey,
    state.phase,
    state.result,
    supervisingAdultMode,
  ]);

  useEffect(() => {
    practiceRef.current = practice;
    onCancelReady(async () => {
      resetParentGrade();
      stopModelPlayback();
      await stopMicPreflight();
      await practice.interrupt();
    });
    const background = AppState.addEventListener('change', next => {
      if (next !== 'active') {
        resetParentGrade();
        stopModelPlayback();
        void stopMicPreflight();
        void practice.interrupt('APP_BACKGROUNDED');
      }
    });
    const blur = AppState.addEventListener('blur', () => {
      if (practice.snapshot().phase === 'RECORDING') {
        void practice.interrupt('AUDIO_FOCUS_LOST');
      }
    });
    return () => {
      onCancelReady(null);
      background.remove();
      blur.remove();
      cancelGradeFetch();
      stopModelPlayback();
      void stopMicPreflight();
      void practice.interrupt();
    };
  }, [
    cancelGradeFetch,
    onCancelReady,
    practice,
    resetParentGrade,
    stopMicPreflight,
    stopModelPlayback,
  ]);

  useEffect(() => {
    const hasPrimaryAudio = Boolean(exercise.modelAudio || exercise.southernModelAudio);
    if (
      !child.consentActive ||
      assentDeclined ||
      exercise.interactionMode !== 'LISTEN_REPEAT' ||
      !hasPrimaryAudio ||
      state.phase !== 'IDLE'
    ) {
      return;
    }
    const roundKey = `${child.id}:${exercise.id}`;
    if (autoPlayedKeyRef.current === roundKey) return;
    autoPlayedKeyRef.current = roundKey;
    playModelAudio({ silentAutoplay: true });
  }, [
    assentDeclined,
    child.consentActive,
    child.id,
    exercise.id,
    exercise.interactionMode,
    exercise.modelAudio,
    exercise.southernModelAudio,
    playModelAudio,
    state.phase,
  ]);

  useEffect(() => {
    if (nativeState.durationMillis >= 14000 && state.phase === 'RECORDING') {
      void practice.stop();
    }
  }, [nativeState.durationMillis, state.phase, practice]);

  useEffect(() => {
    if (!child.consentActive) return;
    void sharedMobileOfflineCatalogCache
      .saveChildExerciseDeck({ ageBand: child.ageBand }, [exercise], Date.now(), {
        mergeWithExisting: true,
      })
      .catch(() => undefined);
  }, [child.ageBand, child.consentActive, exercise]);

  const handleRecoverInterruptedAudio = useCallback(async () => {
    if (!child.consentActive || assentDeclined) return;
    const playbackSnap = mobilePlaybackRef.current?.snapshot();
    const preflightSnap = micPreflightRef.current?.snapshot();
    if (
      isPlayingModelAudio ||
      Boolean(playbackSnap?.isPlayingModelAudio) ||
      isSpeakerCooldown ||
      Boolean(playbackSnap?.isSpeakerCooldown) ||
      isPreflightActive ||
      Boolean(preflightSnap?.isActive)
    ) {
      return;
    }
    resetParentGrade();
    stopModelPlayback();
    await stopMicPreflight();
    safeDeleteLocalTempAudio(recorder.uri ?? recorder.getStatus().url);
    await setAudioModeAsync({
      allowsRecording: false,
      playsInSilentMode: true,
      shouldPlayInBackground: false,
    }).catch(() => undefined);
    setPlaybackErrorState({ key: roundKey, value: '' });
    await practice.recoverAfterAudioInterruption(true);
  }, [
    assentDeclined,
    child.consentActive,
    isPlayingModelAudio,
    isPreflightActive,
    isSpeakerCooldown,
    practice,
    recorder,
    resetParentGrade,
    roundKey,
    stopMicPreflight,
    stopModelPlayback,
  ]);

  useEffect(() => {
    if (state.phase === 'FEEDBACK') onResult();
  }, [state.phase, onResult]);

  return (
    <PracticePanelSurface
      exercise={exercise}
      childAgeBand={child.ageBand}
      childDialectMode={child.dialectMode ?? null}
      consentActive={child.consentActive}
      assentDeclined={assentDeclined}
      supervisingAdultMode={supervisingAdultMode}
      apiBaseUrl={apiBaseUrl}
      phase={state.phase}
      error={state.error || playbackError}
      result={state.result}
      adultGradeResult={adultGradeResult}
      parentGradeOpen={isParentGradeOpen}
      parentGradeLoading={isParentGradeLoading}
      parentGradeFetchFailed={isParentGradeFetchFailed}
      onToggleParentGrade={handleToggleParentGrade}
      isPlayingModelAudio={isPlayingModelAudio}
      isSpeakerCooldown={isSpeakerCooldown}
      isPreflightActive={isPreflightActive}
      preflightAssessment={preflightAssessment}
      selectedChoiceOption={selectedChoiceOption}
      onSelectChoiceOption={option => setChoiceState({ key: roundKey, value: option })}
      onPlayModelAudio={() => playModelAudio()}
      onPlaySlowModelAudio={playSlowModelAudio}
      onPlayContrastAudio={playContrastAudio}
      onPlaySouthernAudio={playSouthernAudio}
      onRunMicPreflight={() => void runMicPreflight()}
      onRecoverInterruptedAudio={() => void handleRecoverInterruptedAudio()}
      onStartOrStop={() => {
        if (state.phase === 'RECORDING') {
          void practice.stop();
          return;
        }
        const playbackSnap = mobilePlaybackRef.current?.snapshot();
        const preflightSnap = micPreflightRef.current?.snapshot();
        if (
          !canStartPracticeRecording({
            phase: state.phase,
            consentActive: child.consentActive,
            assentDeclined,
            isPlayingModelAudio: isPlayingModelAudio || Boolean(playbackSnap?.isPlayingModelAudio),
            isSpeakerCooldown: isSpeakerCooldown || Boolean(playbackSnap?.isSpeakerCooldown),
            isPreflightActive: isPreflightActive || Boolean(preflightSnap?.isActive),
          })
        ) {
          return;
        }
        resetParentGrade();
        stopModelPlayback();
        void practice.start();
      }}
      onRetry={() => {
        if (!child.consentActive || assentDeclined) return;
        resetParentGrade();
        stopModelPlayback();
        void stopMicPreflight();
        void practice.retry();
      }}
      onClose={action => {
        resetParentGrade();
        stopModelPlayback();
        void stopMicPreflight();
        void practice.close(action);
      }}
    />
  );
}
