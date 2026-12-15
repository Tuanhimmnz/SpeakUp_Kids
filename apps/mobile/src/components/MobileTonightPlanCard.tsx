import React from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import {
  CANONICAL_MOBILE_TONIGHT_GROUPS,
  MOBILE_TONIGHT_GROUP_CHIP_LABELS,
  type CanonicalTonightPhonemeGroupKey,
  type MobileTonightPlan,
} from '../tonight-plan-mobile';
import { tokens } from '../theme/tokens';
import { MOBILE_AA_COLORS } from './ui-kit';

export interface MobileTonightPlanCardProps {
  readonly plan: MobileTonightPlan;
  readonly selectedGroupOverride?: CanonicalTonightPhonemeGroupKey | null;
  readonly onSelectGroup: (group: CanonicalTonightPhonemeGroupKey | null) => void;
  readonly onOpenDailyPath: () => void;
  readonly disabled?: boolean;
}

export function MobileTonightPlanCard({
  plan,
  selectedGroupOverride = null,
  onSelectGroup,
  onOpenDailyPath,
  disabled = false,
}: MobileTonightPlanCardProps) {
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
            fontSize: 11,
            letterSpacing: 1.1,
            fontWeight: '700',
            color: tokens.hsl(tokens.themes.adultLight.textMuted),
          }}
        >
          ĐỒNG HÀNH TẠI NHÀ · 5 PHÚT TỐI NAY
        </Text>
        <Text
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
            fontSize: 13,
            lineHeight: 20,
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
            paddingHorizontal: 10,
            borderRadius: tokens.radius.pill,
            backgroundColor: '#CCFBF1',
          }}
        >
          <Text style={{ fontWeight: '700', fontSize: 12, color: '#115E59' }}>{plan.labelVi}</Text>
        </View>
        <View
          style={{
            paddingVertical: 6,
            paddingHorizontal: 10,
            borderRadius: tokens.radius.pill,
            backgroundColor: tokens.hsl(tokens.themes.adultLight.surfaceRaised),
            borderWidth: 1,
            borderColor: tokens.hsl(tokens.themes.adultLight.border),
          }}
        >
          <Text
            style={{
              fontWeight: '700',
              fontSize: 12,
              color: tokens.hsl(tokens.themes.adultLight.text),
            }}
          >
            Cặp từ tối nay: {plan.sampleWords[0]} · {plan.sampleWords[1]}
          </Text>
        </View>
        <View
          style={{
            paddingVertical: 6,
            paddingHorizontal: 10,
            borderRadius: tokens.radius.pill,
            backgroundColor: '#E0F2FE',
          }}
        >
          <Text style={{ fontWeight: '700', fontSize: 12, color: '#0369A1' }}>
            {plan.totalMinutes} phút · 3 bước nhỏ
          </Text>
        </View>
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
                fontSize: 15,
                fontWeight: '700',
                color: tokens.hsl(tokens.themes.adultLight.text),
              }}
            >
              {step.title}
            </Text>
            <Text
              style={{
                fontFamily: tokens.typography.fonts.ui,
                fontSize: 14,
                lineHeight: 22,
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
