import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import {
  createAudioPlayer,
  setAudioModeAsync,
  type AudioPlayer,
} from 'expo-audio';
import { API_BASE } from '../api';
import { resolveMobileAssetUrl } from '../practice';
import {
  CANONICAL_MOBILE_TONIGHT_GROUPS,
  MOBILE_TONIGHT_GROUP_CHIP_LABELS,
  MOBILE_TONIGHT_REFERENCE_PAIR_GAP_MS,
  resolveMobileTonightDefaultPlaybackRate,
  toggleMobileTonightPlaybackRate,
  type CanonicalTonightPhonemeGroupKey,
  type MobileTonightPlan,
  type MobileTonightPlaybackRate,
} from '../tonight-plan-mobile';
import { tokens } from '../theme/tokens';
import { MOBILE_AA_COLORS } from './ui-kit';

type TonightPlayMode = '0' | '1' | 'pair' | null;

export interface MobileTonightPlanCardProps {
  readonly plan: MobileTonightPlan;
  readonly selectedGroupOverride?: CanonicalTonightPhonemeGroupKey | null;
  readonly onSelectGroup: (group: CanonicalTonightPhonemeGroupKey | null) => void;
  readonly onOpenDailyPath: () => void;
  readonly disabled?: boolean;
  readonly apiBaseUrl?: string;
}

export function MobileTonightPlanCard({
  plan,
  selectedGroupOverride = null,
  onSelectGroup,
  onOpenDailyPath,
  disabled = false,
  apiBaseUrl,
}: MobileTonightPlanCardProps) {
  const [clipA, clipB] = plan.referenceAudioPair;
  const [playbackRate, setPlaybackRate] = useState<MobileTonightPlaybackRate>(() =>
    resolveMobileTonightDefaultPlaybackRate(plan.learnerProfile),
  );
  const [playingMode, setPlayingMode] = useState<TonightPlayMode>(null);

  const playerRef = useRef<AudioPlayer | null>(null);
  const statusSubRef = useRef<{ remove: () => void } | null>(null);
  const pairGapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clipFinishTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const playSeqRef = useRef<number>(0);
  const unmountedRef = useRef<boolean>(false);
  const playbackRateRef = useRef<MobileTonightPlaybackRate>(playbackRate);
  playbackRateRef.current = playbackRate;

  const disposeActivePlayer = useCallback(() => {
    if (clipFinishTimerRef.current !== null) {
      clearTimeout(clipFinishTimerRef.current);
      clipFinishTimerRef.current = null;
    }
    if (statusSubRef.current) {
      try {
        statusSubRef.current.remove();
      } catch {}
      statusSubRef.current = null;
    }
    if (playerRef.current) {
      try {
        playerRef.current.pause();
      } catch {}
      try {
        playerRef.current.remove();
      } catch {}
      playerRef.current = null;
    }
  }, []);

  const stopTonightAudio = useCallback(() => {
    playSeqRef.current += 1;
    if (pairGapTimerRef.current !== null) {
      clearTimeout(pairGapTimerRef.current);
      pairGapTimerRef.current = null;
    }
    disposeActivePlayer();
    if (!unmountedRef.current) {
      setPlayingMode(null);
    }
  }, [disposeActivePlayer]);

  useEffect(() => {
    setPlaybackRate(resolveMobileTonightDefaultPlaybackRate(plan.learnerProfile));
  }, [plan.learnerProfile]);

  useEffect(() => {
    stopTonightAudio();
  }, [plan.focusGroup, stopTonightAudio]);

  useEffect(() => {
    unmountedRef.current = false;
    const sub = AppState.addEventListener('change', nextState => {
      if (nextState !== 'active') {
        stopTonightAudio();
      }
    });
    return () => {
      unmountedRef.current = true;
      sub.remove();
      stopTonightAudio();
    };
  }, [stopTonightAudio]);

  const playSingleTonightClip = useCallback(
    async (audioPath: string, seq: number, onFinished: () => void) => {
      const resolvedUrl = resolveMobileAssetUrl(
        audioPath,
        apiBaseUrl ?? API_BASE,
        Platform.OS,
      );
      if (!resolvedUrl) {
        if (playSeqRef.current === seq && !unmountedRef.current) {
          setPlayingMode(null);
        }
        return;
      }
      disposeActivePlayer();
      try {
        await setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
          shouldPlayInBackground: false,
        });
        if (unmountedRef.current || playSeqRef.current !== seq) {
          return;
        }
        const player = createAudioPlayer({ uri: resolvedUrl }, { updateInterval: 120 });
        playerRef.current = player;
        try {
          player.setPlaybackRate(playbackRateRef.current, 'high');
        } catch {}

        let settled = false;
        const finishClip = (succeeded: boolean) => {
          if (settled) return;
          settled = true;
          disposeActivePlayer();
          if (unmountedRef.current || playSeqRef.current !== seq) {
            return;
          }
          if (succeeded) {
            onFinished();
          } else {
            setPlayingMode(null);
          }
        };

        try {
          statusSubRef.current = player.addListener('playbackStatusUpdate', status => {
            if (status.error) {
              finishClip(false);
            } else if (status.didJustFinish) {
              finishClip(true);
            }
          });
        } catch {}

        clipFinishTimerRef.current = setTimeout(() => {
          finishClip(true);
        }, 4200);

        player.play();
      } catch {
        disposeActivePlayer();
        if (playSeqRef.current === seq && !unmountedRef.current) {
          setPlayingMode(null);
        }
      }
    },
    [apiBaseUrl, disposeActivePlayer],
  );

  const handlePlaySingle = useCallback(
    (slot: '0' | '1') => {
      if (disabled) return;
      if (playingMode === slot) {
        stopTonightAudio();
        return;
      }
      stopTonightAudio();
      const seq = playSeqRef.current;
      const targetClip = slot === '0' ? clipA : clipB;
      setPlayingMode(slot);
      void playSingleTonightClip(targetClip.audioPath, seq, () => {
        if (playSeqRef.current === seq && !unmountedRef.current) {
          setPlayingMode(null);
        }
      });
    },
    [clipA, clipB, disabled, playSingleTonightClip, playingMode, stopTonightAudio],
  );

  const handlePlayPair = useCallback(() => {
    if (disabled) return;
    if (playingMode === 'pair') {
      stopTonightAudio();
      return;
    }
    stopTonightAudio();
    const seq = playSeqRef.current;
    setPlayingMode('pair');
    void playSingleTonightClip(clipA.audioPath, seq, () => {
      pairGapTimerRef.current = setTimeout(() => {
        pairGapTimerRef.current = null;
        if (unmountedRef.current || playSeqRef.current !== seq) {
          return;
        }
        void playSingleTonightClip(clipB.audioPath, seq, () => {
          if (playSeqRef.current === seq && !unmountedRef.current) {
            setPlayingMode(null);
          }
        });
      }, MOBILE_TONIGHT_REFERENCE_PAIR_GAP_MS);
    });
  }, [clipA.audioPath, clipB.audioPath, disabled, playSingleTonightClip, playingMode, stopTonightAudio]);

  const handleToggleSpeed = useCallback(() => {
    if (disabled) return;
    setPlaybackRate(prev => {
      const next = toggleMobileTonightPlaybackRate(prev);
      playbackRateRef.current = next;
      if (playerRef.current) {
        try {
          playerRef.current.setPlaybackRate(next, 'high');
        } catch {}
      }
      return next;
    });
  }, [disabled]);

  return (
    <View
      testID="mobile.adult.tonightCard"
      style={{
        padding: tokens.spacing[4],
        borderRadius: tokens.radius.xl,
        backgroundColor: tokens.hsl(tokens.themes.adultLight.surface),
        borderWidth: 1,
        borderColor: tokens.hsl(tokens.themes.adultLight.border),
        gap: tokens.spacing[3],
      }}
    >
      <View style={{ gap: 4 }}>
        <Text
          style={{
            fontFamily: tokens.typography.fonts.ui,
            fontSize: 14,
            letterSpacing: 0.8,
            fontWeight: '700',
            color: tokens.hsl(tokens.themes.adultLight.textMuted),
          }}
        >
          ĐỒNG HÀNH TẠI NHÀ · 5 PHÚT TỐI NAY
        </Text>
        <Text
          maxFontSizeMultiplier={2}
          style={{
            fontFamily: tokens.typography.fonts.reading,
            fontSize: 22,
            lineHeight: 30,
            fontWeight: '700',
            color: tokens.hsl(tokens.themes.adultLight.text),
          }}
        >
          Gợi ý 5 phút tối nay cùng con
        </Text>
        <Text
          testID="mobile.adult.tonightProfileMeta"
          style={{
            fontFamily: tokens.typography.fonts.ui,
            fontSize: 16,
            lineHeight: 24,
            color: tokens.hsl(tokens.themes.adultLight.textMuted),
          }}
        >
          {plan.ageBandLabelVi} · {plan.profileBadgeVi}
        </Text>
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <View
          style={{
            paddingVertical: 6,
            paddingHorizontal: 12,
            borderRadius: tokens.radius.pill,
            backgroundColor: '#CCFBF1',
          }}
        >
          <Text style={{ fontWeight: '700', fontSize: 14, color: '#115E59' }}>{plan.labelVi}</Text>
        </View>
        <View
          style={{
            paddingVertical: 6,
            paddingHorizontal: 12,
            borderRadius: tokens.radius.pill,
            backgroundColor: tokens.hsl(tokens.themes.adultLight.surfaceRaised),
            borderWidth: 1,
            borderColor: tokens.hsl(tokens.themes.adultLight.border),
          }}
        >
          <Text
            style={{
              fontWeight: '700',
              fontSize: 14,
              color: tokens.hsl(tokens.themes.adultLight.text),
            }}
          >
            Cặp từ tối nay: {plan.sampleWords[0]} · {plan.sampleWords[1]}
          </Text>
        </View>
        <View
          style={{
            paddingVertical: 6,
            paddingHorizontal: 12,
            borderRadius: tokens.radius.pill,
            backgroundColor: '#E0F2FE',
          }}
        >
          <Text style={{ fontWeight: '700', fontSize: 14, color: '#0369A1' }}>
            {plan.totalMinutes} phút · 3 bước nhỏ
          </Text>
        </View>
      </View>

      {Boolean(plan.dialectNoteVi) && (
        <View
          testID="mobile.adult.tonightDialectNote"
          style={{
            padding: 12,
            borderRadius: tokens.radius.md,
            backgroundColor: '#F0FDF4',
            borderWidth: 1,
            borderColor: '#BBF7D0',
          }}
        >
          <Text
            style={{
              fontFamily: tokens.typography.fonts.ui,
              fontSize: 16,
              lineHeight: 24,
              color: '#14532D',
            }}
          >
            {plan.dialectNoteVi}
          </Text>
        </View>
      )}

      <View
        testID="mobile.adult.tonightAudioBar"
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          gap: 8,
        }}
      >
        <Pressable
          testID="mobile.adult.tonightPlay.0"
          accessibilityRole="button"
          accessibilityLabel={`Nghe mẫu ${clipA.spokenLabelVi}`}
          accessibilityState={{ selected: playingMode === '0', disabled: Boolean(disabled) }}
          disabled={disabled}
          onPress={() => handlePlaySingle('0')}
          style={{
            minHeight: 48,
            paddingHorizontal: 14,
            paddingVertical: 10,
            borderRadius: tokens.radius.md,
            borderWidth: 1.5,
            borderColor:
              playingMode === '0'
                ? MOBILE_AA_COLORS.brandTealSolid
                : tokens.hsl(tokens.themes.adultLight.border),
            backgroundColor:
              playingMode === '0'
                ? MOBILE_AA_COLORS.brandTealSolid
                : tokens.hsl(tokens.themes.adultLight.surfaceRaised),
            justifyContent: 'center',
            alignItems: 'center',
            flexGrow: 1,
            opacity: disabled ? 0.5 : 1,
          }}
        >
          <Text
            style={{
              fontFamily: tokens.typography.fonts.ui,
              fontSize: 13,
              fontWeight: '700',
              color:
                playingMode === '0' ? '#FFFFFF' : tokens.hsl(tokens.themes.adultLight.text),
            }}
          >
            {playingMode === '0'
              ? `Đang phát: ${clipA.spokenLabelVi}`
              : `Nghe mẫu: ${clipA.spokenLabelVi}`}
          </Text>
        </Pressable>

        <Pressable
          testID="mobile.adult.tonightPlay.1"
          accessibilityRole="button"
          accessibilityLabel={`Nghe mẫu ${clipB.spokenLabelVi}`}
          accessibilityState={{ selected: playingMode === '1', disabled: Boolean(disabled) }}
          disabled={disabled}
          onPress={() => handlePlaySingle('1')}
          style={{
            minHeight: 48,
            paddingHorizontal: 14,
            paddingVertical: 10,
            borderRadius: tokens.radius.md,
            borderWidth: 1.5,
            borderColor:
              playingMode === '1'
                ? MOBILE_AA_COLORS.brandTealSolid
                : tokens.hsl(tokens.themes.adultLight.border),
            backgroundColor:
              playingMode === '1'
                ? MOBILE_AA_COLORS.brandTealSolid
                : tokens.hsl(tokens.themes.adultLight.surfaceRaised),
            justifyContent: 'center',
            alignItems: 'center',
            flexGrow: 1,
            opacity: disabled ? 0.5 : 1,
          }}
        >
          <Text
            style={{
              fontFamily: tokens.typography.fonts.ui,
              fontSize: 13,
              fontWeight: '700',
              color:
                playingMode === '1' ? '#FFFFFF' : tokens.hsl(tokens.themes.adultLight.text),
            }}
          >
            {playingMode === '1'
              ? `Đang phát: ${clipB.spokenLabelVi}`
              : `Nghe mẫu: ${clipB.spokenLabelVi}`}
          </Text>
        </Pressable>

        <Pressable
          testID="mobile.adult.tonightPlayPair"
          accessibilityRole="button"
          accessibilityLabel="Nghe đối chiếu cặp từ"
          accessibilityState={{ selected: playingMode === 'pair', disabled: Boolean(disabled) }}
          disabled={disabled}
          onPress={handlePlayPair}
          style={{
            minHeight: 48,
            paddingHorizontal: 14,
            paddingVertical: 10,
            borderRadius: tokens.radius.md,
            borderWidth: 1.5,
            borderColor:
              playingMode === 'pair'
                ? MOBILE_AA_COLORS.brandTealSolid
                : tokens.hsl(tokens.themes.adultLight.border),
            backgroundColor:
              playingMode === 'pair'
                ? MOBILE_AA_COLORS.brandTealSolid
                : tokens.hsl(tokens.themes.adultLight.surfaceRaised),
            justifyContent: 'center',
            alignItems: 'center',
            flexGrow: 1,
            opacity: disabled ? 0.5 : 1,
          }}
        >
          <Text
            style={{
              fontFamily: tokens.typography.fonts.ui,
              fontSize: 13,
              fontWeight: '700',
              color:
                playingMode === 'pair' ? '#FFFFFF' : tokens.hsl(tokens.themes.adultLight.text),
            }}
          >
            {playingMode === 'pair' ? 'Đang đối chiếu cặp từ' : 'Nghe đối chiếu cặp từ'}
          </Text>
        </Pressable>

        <Pressable
          testID="mobile.adult.tonightSpeedToggle"
          accessibilityRole="button"
          accessibilityLabel={playbackRate === 0.8 ? 'Tốc độ chậm 0,8×' : 'Tốc độ nhịp 1,0×'}
          accessibilityState={{ selected: playbackRate === 0.8, disabled: Boolean(disabled) }}
          disabled={disabled}
          onPress={handleToggleSpeed}
          style={{
            minHeight: 48,
            paddingHorizontal: 14,
            paddingVertical: 10,
            borderRadius: tokens.radius.md,
            borderWidth: 1.5,
            borderColor:
              playbackRate === 0.8
                ? MOBILE_AA_COLORS.brandTealSolid
                : tokens.hsl(tokens.themes.adultLight.border),
            backgroundColor:
              playbackRate === 0.8
                ? '#CCFBF1'
                : tokens.hsl(tokens.themes.adultLight.surfaceRaised),
            justifyContent: 'center',
            alignItems: 'center',
            opacity: disabled ? 0.5 : 1,
          }}
        >
          <Text
            style={{
              fontFamily: tokens.typography.fonts.ui,
              fontSize: 13,
              fontWeight: '700',
              color:
                playbackRate === 0.8
                  ? '#115E59'
                  : tokens.hsl(tokens.themes.adultLight.text),
            }}
          >
            {playbackRate === 0.8 ? 'Chậm 0,8×' : 'Nhịp 1,0×'}
          </Text>
        </Pressable>
      </View>

      <View style={{ gap: 6 }}>
        <Text
          style={{
            fontFamily: tokens.typography.fonts.ui,
            fontSize: 13,
            fontWeight: '700',
            color: tokens.hsl(tokens.themes.adultLight.text),
          }}
        >
          Xem nhanh kịch bản ngoại tuyến cho 10 nhóm đối âm:
        </Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          testID="mobile.adult.tonightGroupPicker"
        >
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {selectedGroupOverride !== null && (
              <Pressable
                testID="mobile.adult.tonightGroupReset"
                accessibilityRole="button"
                accessibilityLabel="Theo ưu tiên hồ sơ"
                onPress={() => onSelectGroup(null)}
                style={{
                  minHeight: 48,
                  paddingHorizontal: 14,
                  borderRadius: tokens.radius.md,
                  borderWidth: 1,
                  borderColor: tokens.hsl(tokens.themes.adultLight.border),
                  backgroundColor: tokens.hsl(tokens.themes.adultLight.surfaceRaised),
                  justifyContent: 'center',
                  alignItems: 'center',
                }}
              >
                <Text
                  style={{
                    fontFamily: tokens.typography.fonts.ui,
                    fontSize: 13,
                    fontWeight: '700',
                    color: tokens.hsl(tokens.themes.adultLight.text),
                  }}
                >
                  Theo hồ sơ
                </Text>
              </Pressable>
            )}
            {CANONICAL_MOBILE_TONIGHT_GROUPS.map(grp => {
              const isSelected = plan.focusGroup === grp;
              return (
                <Pressable
                  key={grp}
                  testID={`mobile.adult.tonightGroup.${grp}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Nhóm âm ${MOBILE_TONIGHT_GROUP_CHIP_LABELS[grp]}`}
                  accessibilityState={{ selected: isSelected }}
                  onPress={() => onSelectGroup(grp)}
                  style={{
                    minHeight: 48,
                    minWidth: 48,
                    paddingHorizontal: 14,
                    borderRadius: tokens.radius.md,
                    borderWidth: 1.5,
                    borderColor: isSelected
                      ? MOBILE_AA_COLORS.brandTealSolid
                      : tokens.hsl(tokens.themes.adultLight.border),
                    backgroundColor: isSelected
                      ? MOBILE_AA_COLORS.brandTealSolid
                      : tokens.hsl(tokens.themes.adultLight.surfaceRaised),
                    justifyContent: 'center',
                    alignItems: 'center',
                  }}
                >
                  <Text
                    style={{
                      fontFamily: tokens.typography.fonts.ui,
                      fontSize: 13,
                      fontWeight: '700',
                      color: isSelected ? '#FFFFFF' : tokens.hsl(tokens.themes.adultLight.text),
                    }}
                  >
                    {MOBILE_TONIGHT_GROUP_CHIP_LABELS[grp]}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </ScrollView>
      </View>

      <View style={{ gap: 10 }}>
        {plan.steps.map(step => (
          <View
            key={step.stepNumber}
            testID={`mobile.adult.tonightStep.${step.stepNumber}`}
            style={{
              padding: 14,
              borderRadius: tokens.radius.lg,
              backgroundColor: tokens.hsl(tokens.themes.adultLight.surfaceRaised),
              borderWidth: 1,
              borderColor: tokens.hsl(tokens.themes.adultLight.border),
              gap: 6,
            }}
          >
            <View
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <Text
                style={{
                  fontFamily: tokens.typography.fonts.ui,
                  fontSize: 12,
                  fontWeight: '800',
                  color: MOBILE_AA_COLORS.brandTealSolid,
                }}
              >
                Bước {step.stepNumber}
              </Text>
              <Text
                style={{
                  fontFamily: tokens.typography.fonts.ui,
                  fontSize: 12,
                  fontWeight: '700',
                  color: tokens.hsl(tokens.themes.adultLight.textMuted),
                }}
              >
                {step.minutes} phút
              </Text>
            </View>
            <Text
              style={{
                fontFamily: tokens.typography.fonts.ui,
                fontSize: 16,
                fontWeight: '700',
                color: tokens.hsl(tokens.themes.adultLight.text),
              }}
            >
              {step.title}
            </Text>
            <Text
              style={{
                fontFamily: tokens.typography.fonts.ui,
                fontSize: 16,
                lineHeight: 24,
                color: tokens.hsl(tokens.themes.adultLight.text),
              }}
            >
              {step.instruction}
            </Text>
          </View>
        ))}
      </View>

      <Pressable
        testID="mobile.adult.tonightOpenDailyPath"
        accessibilityRole="button"
        accessibilityState={{ disabled: Boolean(disabled) }}
        disabled={disabled}
        onPress={onOpenDailyPath}
        style={{
          minHeight: 50,
          paddingHorizontal: 16,
          paddingVertical: 12,
          borderRadius: tokens.radius.lg,
          backgroundColor: MOBILE_AA_COLORS.brandTealSolid,
          justifyContent: 'center',
          alignItems: 'center',
          opacity: disabled ? 0.5 : 1,
        }}
      >
        <Text
          style={{
            fontFamily: tokens.typography.fonts.ui,
            fontSize: 16,
            fontWeight: '800',
            color: '#FFFFFF',
          }}
        >
          Mở lộ trình 5 phút
        </Text>
      </Pressable>
    </View>
  );
}
