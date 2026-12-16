import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Pressable,
  Text,
  TextInput,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { tokens } from '../theme/tokens';
import {
  MOBILE_OTP_RESEND_COOLDOWN_MS,
  MOBILE_OTP_RESEND_COOLDOWN_SEC,
  buildMobileParentGateHoldAccessibilityValue,
  computeMobileOtpResendRemainingSec,
  formatMobileOtpResendCooldownLabelVi,
  sanitizeMobileOtpPastedDigits,
  sortMobileStickerCatalogUnlockedFirst,
} from './speech-games-logic';
import {
  MASCOT_LABELS,
  PARENT_GATE_HOLD_MS,
  STICKER_CATALOG,
  computeUnlockedStickerIds,
  createMobileParentGateState,
  evaluateMobileParentGateHoldAndMath,
  evaluateMobileParentGateMath,
  evaluatePasswordStrength,
  getParentGateRemainingLockSec,
  isParentGateHoldComplete,
  shouldHideMobileExerciseTargetText,
  shouldHideTargetTextInChildMode,
  type MobileMascotState,
  type MobileStickerItem,
} from './ui-kit-logic';

// WCAG 2.2 AA high-contrast surface/ink pairs (preserving locked base tokens in theme/tokens.ts)
export const MOBILE_AA_COLORS = {
  brandTealSolid: '#177875', // >= 5.32:1 with #FFFFFF, >= 4.90:1 on #FAF7F2/#F5F7FA
  brandSkySolid: '#0369A1', // >= 5.93:1 with #FFFFFF, >= 5.47:1 on #FAF7F2
  stateTechInk: '#895106', // >= 5.65:1 on #FAF7F2/#FFFFFF
} as const;

export {
  MASCOT_LABELS,
  MOBILE_OTP_RESEND_COOLDOWN_MS,
  MOBILE_OTP_RESEND_COOLDOWN_SEC,
  PARENT_GATE_HOLD_MS,
  STICKER_CATALOG,
  buildMobileParentGateHoldAccessibilityValue,
  computeMobileOtpResendRemainingSec,
  computeUnlockedStickerIds,
  createMobileParentGateState,
  evaluateMobileParentGateHoldAndMath,
  evaluateMobileParentGateMath,
  evaluatePasswordStrength,
  formatMobileOtpResendCooldownLabelVi,
  getParentGateRemainingLockSec,
  isParentGateHoldComplete,
  sanitizeMobileOtpPastedDigits,
  shouldHideMobileExerciseTargetText,
  shouldHideTargetTextInChildMode,
  sortMobileStickerCatalogUnlockedFirst,
  type MobileMascotState,
  type MobileStickerItem,
};

export function MascotBanner({
  state = 'hello',
  customMessage,
  style,
}: {
  state?: MobileMascotState;
  customMessage?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const copy = customMessage ?? MASCOT_LABELS[state] ?? MASCOT_LABELS.hello;

  return (
    <View
      testID={`child.mascot.${state}`}
      accessible
      accessibilityLiveRegion="polite"
      accessibilityLabel={`Chim Chích: ${copy}`}
      style={[
        {
          padding: tokens.spacing[4],
          borderRadius: tokens.radius.xl,
          backgroundColor: tokens.hsl(tokens.themes.child.surface),
          borderWidth: 1,
          borderColor: tokens.hsl(tokens.themes.child.border),
        },
        style,
      ]}
    >
      <Text
        style={{
          fontFamily: tokens.typography.fonts.ui,
          fontSize: tokens.typography.child.label.fontSize,
          lineHeight: tokens.typography.child.label.lineHeight,
          color: MOBILE_AA_COLORS.brandSkySolid,
        }}
      >
        Chim Chích
      </Text>
      <Text
        style={{
          fontFamily: tokens.typography.fonts.ui,
          fontSize: tokens.typography.child.body.fontSize,
          lineHeight: tokens.typography.child.body.lineHeight,
          color: tokens.hsl(tokens.themes.child.text),
        }}
      >
        {copy}
      </Text>
    </View>
  );
}

export function StickerAlbumCard({
  completedSessions = 0,
  unlockedStickerIds = [],
}: {
  completedSessions?: number;
  unlockedStickerIds?: string[];
}) {
  const [expanded, setExpanded] = useState(false);
  const unlockedSet = new Set(computeUnlockedStickerIds(completedSessions, unlockedStickerIds));
  const orderedStickers = sortMobileStickerCatalogUnlockedFirst(STICKER_CATALOG, unlockedSet);
  const visibleStickers = expanded ? orderedStickers : orderedStickers.slice(0, 4);

  return (
    <View
      testID="child.album.card"
      accessibilityLabel={`Bộ sưu tập nhãn dán nỗ lực: đã mở ${unlockedSet.size} trên ${STICKER_CATALOG.length}`}
      style={{
        padding: tokens.spacing[4],
        borderRadius: tokens.radius.xl,
        backgroundColor: tokens.hsl(tokens.themes.child.surface),
        borderWidth: 1,
        borderColor: tokens.hsl(tokens.themes.child.border),
        gap: tokens.spacing[3],
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: tokens.spacing[2],
        }}
      >
        <Text
          maxFontSizeMultiplier={tokens.typography.maxFontScale.child}
          style={{
            fontFamily: tokens.typography.fonts.reading,
            fontSize: tokens.typography.child.heading.fontSize,
            lineHeight: tokens.typography.child.heading.lineHeight,
            color: tokens.hsl(tokens.themes.child.text),
          }}
        >
          Album nhãn dán ({unlockedSet.size}/{STICKER_CATALOG.length})
        </Text>
        <Pressable
          testID="child.album.toggleExpand"
          accessibilityRole="button"
          accessibilityLabel={expanded ? 'Thu gọn bộ sưu tập nhãn dán' : 'Xem đủ 12 nhãn dán'}
          onPress={() => setExpanded(prev => !prev)}
          style={{
            minHeight: 48,
            minWidth: 48,
            paddingHorizontal: tokens.spacing[3],
            paddingVertical: tokens.spacing[2],
            borderRadius: tokens.radius.md,
            borderWidth: 1,
            borderColor: tokens.hsl(tokens.themes.child.border),
            backgroundColor: tokens.hsl(tokens.themes.child.surfaceRaised),
            justifyContent: 'center',
            alignItems: 'center',
          }}
        >
          <Text
            style={{
              fontFamily: tokens.typography.fonts.ui,
              fontSize: 16,
              fontWeight: '700',
              color: MOBILE_AA_COLORS.brandTealSolid,
            }}
          >
            {expanded ? 'Thu gọn' : 'Xem tất cả'}
          </Text>
        </Pressable>
      </View>
      <Text
        style={{
          fontFamily: tokens.typography.fonts.ui,
          fontSize: 16,
          lineHeight: 24,
          color: tokens.hsl(tokens.themes.child.textMuted),
        }}
      >
        Mỗi phiên hoàn thành mở thêm một nhãn dán mới theo nỗ lực của bé.
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.spacing[2] }}>
        {visibleStickers.map(sticker => {
          const unlocked = unlockedSet.has(sticker.id);
          return (
            <View
              key={sticker.id}
              testID={`child.album.item.${sticker.id}`}
              accessible
              accessibilityLabel={`${sticker.title}: ${unlocked ? 'Đã có trong bộ sưu tập' : sticker.description}`}
              style={{
                minHeight: 48,
                flexGrow: 1,
                flexBasis: 148,
                justifyContent: 'center',
                padding: tokens.spacing[3],
                borderRadius: tokens.radius.lg,
                backgroundColor: unlocked
                  ? tokens.hsl(tokens.brand['brand-mint'], 0.14)
                  : tokens.hsl(tokens.themes.child.surfaceRaised),
                opacity: unlocked ? 1 : 0.65,
              }}
            >
              <Text
                style={{
                  fontFamily: tokens.typography.fonts.ui,
                  fontSize: 18,
                  lineHeight: 24,
                  fontWeight: '700',
                  color: tokens.hsl(tokens.themes.child.text),
                }}
              >
                {sticker.title}
              </Text>
              <Text
                style={{
                  fontFamily: tokens.typography.fonts.ui,
                  fontSize: 14,
                  lineHeight: 20,
                  color: tokens.hsl(tokens.themes.child.textMuted),
                }}
              >
                {unlocked ? 'Đã mở trong bộ sưu tập' : sticker.description}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

export function ParentGatePrompt({
  seed,
  onVerified,
  onCancel,
}: {
  seed?: number;
  onVerified: () => void;
  onCancel?: () => void;
}) {
  const [challenge, setChallenge] = useState(() => createMobileParentGateState(seed));
  const [answerText, setAnswerText] = useState('');
  const [feedbackMessage, setFeedbackMessage] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [holdElapsedMs, setHoldElapsedMs] = useState(0);
  const holdStartRef = useRef<number | null>(null);
  const holdTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const verifiedRef = useRef(false);
  const answerTextRef = useRef('');
  const challengeRef = useRef(challenge);

  useEffect(() => {
    answerTextRef.current = answerText;
    challengeRef.current = challenge;
  }, [answerText, challenge]);

  const remainingLockSec = getParentGateRemainingLockSec(challenge, nowMs);
  const isLocked = remainingLockSec > 0;

  const stopHold = useCallback(() => {
    if (holdTimerRef.current !== null) {
      clearInterval(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    holdStartRef.current = null;
    setHoldElapsedMs(0);
  }, []);

  useEffect(() => () => stopHold(), [stopHold]);

  useEffect(() => {
    if (!challenge.lockedUntilMs || challenge.lockedUntilMs <= Date.now()) return;
    const timer = setInterval(() => {
      const currentNow = Date.now();
      setNowMs(currentNow);
      if (challenge.lockedUntilMs && currentNow >= challenge.lockedUntilMs) {
        clearInterval(timer);
        setChallenge(createMobileParentGateState());
        setAnswerText('');
        setFeedbackMessage('');
      }
    }, 500);
    return () => clearInterval(timer);
  }, [challenge.lockedUntilMs]);

  const finishHoldEvaluation = useCallback(
    (elapsed: number) => {
      const currentNow = Date.now();
      setNowMs(currentNow);
      const outcome = evaluateMobileParentGateHoldAndMath(
        challengeRef.current,
        answerTextRef.current,
        elapsed,
        currentNow,
      );
      if (outcome.unlocked) {
        verifiedRef.current = true;
        stopHold();
        setChallenge(createMobileParentGateState());
        setAnswerText('');
        setFeedbackMessage('');
        onVerified();
        return;
      }
      stopHold();
      setChallenge(outcome.challenge);
      setFeedbackMessage(outcome.feedbackMessage);
      if (elapsed >= PARENT_GATE_HOLD_MS) {
        setAnswerText('');
      }
    },
    [onVerified, stopHold],
  );

  function beginHold() {
    const currentNow = Date.now();
    setNowMs(currentNow);
    if (getParentGateRemainingLockSec(challengeRef.current, currentNow) > 0) return;
    if (!answerTextRef.current.trim()) {
      stopHold();
      setFeedbackMessage(
        'Vui lòng nhập kết quả phép tính bằng số trước khi nhấn giữ nút 3 giây.',
      );
      return;
    }
    stopHold();
    setFeedbackMessage('');
    verifiedRef.current = false;
    const start = Date.now();
    holdStartRef.current = start;
    holdTimerRef.current = setInterval(() => {
      if (holdStartRef.current === null) return;
      const elapsed = Date.now() - holdStartRef.current;
      setHoldElapsedMs(Math.min(PARENT_GATE_HOLD_MS, elapsed));
      if (!verifiedRef.current && isParentGateHoldComplete(elapsed, false)) {
        finishHoldEvaluation(elapsed);
      }
    }, 50);
  }

  function endHold() {
    if (holdStartRef.current !== null && !verifiedRef.current) {
      const elapsed = Date.now() - holdStartRef.current;
      finishHoldEvaluation(elapsed);
      return;
    }
    stopHold();
  }

  return (
    <View
      testID="child.parent-gate.prompt"
      style={{
        padding: tokens.spacing[5],
        borderRadius: tokens.radius.lg,
        backgroundColor: tokens.hsl(tokens.themes.adultLight.surface),
        borderWidth: 1,
        borderColor: tokens.hsl(tokens.themes.adultLight.border),
        gap: tokens.spacing[3],
      }}
    >
      <Text
        style={{
          fontFamily: tokens.typography.fonts.reading,
          fontSize: tokens.typography.adult.title.fontSize,
          color: tokens.hsl(tokens.themes.adultLight.text),
        }}
      >
        Cổng xác nhận người lớn
      </Text>
      <Text
        style={{
          fontFamily: tokens.typography.fonts.ui,
          fontSize: tokens.typography.adult.body.fontSize,
          color: tokens.hsl(tokens.themes.adultLight.text),
        }}
      >
        Người lớn vui lòng giải phép tính chữ bên dưới và nhấn giữ nút xác nhận liên tục 3 giây:{' '}
        {challenge.wordPrompt}
      </Text>
      {isLocked ? (
        <Text
          accessibilityRole="alert"
          testID="child.parent-gate.locked"
          style={{
            fontFamily: tokens.typography.fonts.ui,
            fontSize: tokens.typography.adult.body.fontSize,
            color: MOBILE_AA_COLORS.stateTechInk,
          }}
        >
          Đã nhập chưa khớp 3 lần. Vui lòng đợi {remainingLockSec} giây trước khi thử lại.
        </Text>
      ) : (
        <>
          {feedbackMessage !== '' && (
            <Text
              accessibilityRole="alert"
              testID="child.parent-gate.feedback"
              style={{
                fontFamily: tokens.typography.fonts.ui,
                fontSize: tokens.typography.adult.caption.fontSize,
                color: tokens.hsl(tokens.themes.adultLight.textMuted),
              }}
            >
              {feedbackMessage}
            </Text>
          )}
          <TextInput
            testID="child.parent-gate.input"
            accessibilityLabel="Nhập kết quả phép tính dành cho người lớn"
            keyboardType="number-pad"
            value={answerText}
            onChangeText={(val: string) => {
              stopHold();
              setFeedbackMessage('');
              setAnswerText(val);
            }}
            style={{
              minHeight: tokens.touchTarget.adultAndroidMinDp,
              borderWidth: 1,
              borderColor: tokens.hsl(tokens.themes.adultLight.border),
              borderRadius: tokens.radius.sm,
              paddingHorizontal: tokens.spacing[3],
              color: tokens.hsl(tokens.themes.adultLight.text),
            }}
          />
          <Pressable
            testID="child.parent-gate.hold"
            accessibilityRole="button"
            accessibilityState={{ disabled: holdElapsedMs >= PARENT_GATE_HOLD_MS }}
            accessibilityLabel="Nhấn và giữ liên tục 3 giây để xác nhận người lớn"
            accessibilityValue={buildMobileParentGateHoldAccessibilityValue(
              holdElapsedMs,
              PARENT_GATE_HOLD_MS,
            )}
            onPressIn={beginHold}
            onPressOut={endHold}
            style={{
              minHeight: tokens.touchTarget.adultAndroidMinDp,
              borderRadius: tokens.radius.md,
              borderWidth: 1,
              borderColor: MOBILE_AA_COLORS.brandTealSolid,
              backgroundColor:
                holdElapsedMs > 0
                  ? tokens.hsl(tokens.brand['brand-teal'], 0.14)
                  : tokens.hsl(tokens.themes.adultLight.surfaceRaised),
              justifyContent: 'center',
              alignItems: 'center',
              paddingHorizontal: tokens.spacing[3],
            }}
          >
            <Text
              style={{
                color: tokens.hsl(tokens.themes.adultLight.text),
                fontFamily: tokens.typography.fonts.ui,
                fontWeight: '700',
              }}
            >
              {holdElapsedMs > 0
                ? `Đang giữ… ${(holdElapsedMs / 1000).toFixed(1)}/3.0 giây`
                : 'Nhấn và giữ 3 giây để xác nhận'}
            </Text>
          </Pressable>
        </>
      )}
      {onCancel && (
        <Pressable
          testID="child.parent-gate.cancel"
          accessibilityRole="button"
          accessibilityLabel="Đóng cổng người lớn"
          style={{
            minHeight: tokens.touchTarget.adultAndroidMinDp,
            justifyContent: 'center',
            paddingVertical: 10,
            paddingHorizontal: 8,
          }}
          onPress={() => {
            stopHold();
            onCancel();
          }}
        >
          <Text style={{ color: tokens.hsl(tokens.themes.adultLight.textMuted) }}>Quay lại</Text>
        </Pressable>
      )}
    </View>
  );
}

export function PasswordStrengthMeter({ password }: { password: string }) {
  const info = evaluatePasswordStrength(password);
  return (
    <View testID="auth.password-strength" style={{ gap: tokens.spacing[1] }}>
      <Text
        style={{
          fontFamily: tokens.typography.fonts.ui,
          fontSize: tokens.typography.adult.caption.fontSize,
          color: tokens.hsl(tokens.themes.adultLight.text),
        }}
      >
        Độ mạnh mật khẩu: {info.label}
      </Text>
      <Text
        style={{
          fontFamily: tokens.typography.fonts.ui,
          fontSize: tokens.typography.adult.caption.fontSize,
          color: tokens.hsl(tokens.themes.adultLight.textMuted),
        }}
      >
        {info.minLength12 ? '[Đạt]' : '[Chưa]'} Tối thiểu 12 ký tự ·{' '}
        {info.hasLetterAndNumber ? '[Đạt]' : '[Chưa]'} Chữ &amp; số ·{' '}
        {info.hasUpperOrSymbol ? '[Đạt]' : '[Chưa]'} Chữ hoa/ký tự đặc biệt
      </Text>
    </View>
  );
}

export function OtpCodeInput({
  value,
  onChange,
  onSubmit,
  onResend,
  onCancel,
  recipientMasked,
  disabled = false,
  initialCooldownSec = MOBILE_OTP_RESEND_COOLDOWN_SEC,
}: {
  value: string;
  onChange: (code: string) => void;
  onSubmit: (code: string) => void;
  onResend?: () => void;
  onCancel?: () => void;
  recipientMasked?: string;
  disabled?: boolean;
  initialCooldownSec?: number;
}) {
  const clean = sanitizeMobileOtpPastedDigits(value);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [cooldownUntilMs, setCooldownUntilMs] = useState(() =>
    initialCooldownSec > 0 ? Date.now() + Math.trunc(initialCooldownSec) * 1000 : 0,
  );

  useEffect(() => {
    if (cooldownUntilMs <= Date.now()) return;
    const timer = setInterval(() => {
      const tickNow = Date.now();
      setNowMs(tickNow);
      if (tickNow >= cooldownUntilMs) {
        clearInterval(timer);
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownUntilMs]);

  const remainingCooldownSec = computeMobileOtpResendRemainingSec(cooldownUntilMs, nowMs);
  const resendDisabled = Boolean(disabled) || remainingCooldownSec > 0;
  const resendLabel = formatMobileOtpResendCooldownLabelVi(remainingCooldownSec);

  return (
    <View testID="auth.otp.container" style={{ gap: tokens.spacing[3] }}>
      {recipientMasked && (
        <Text
          testID="auth.otp.recipient"
          style={{
            fontFamily: tokens.typography.fonts.ui,
            fontSize: tokens.typography.adult.body.fontSize,
            color: tokens.hsl(tokens.themes.adultLight.text),
          }}
        >
          Mã xác thực 6 chữ số đã được gửi tới {recipientMasked}
        </Text>
      )}
      <TextInput
        testID="auth.otp.input"
        accessibilityLabel="Nhập mã xác thực OTP 6 chữ số"
        keyboardType="number-pad"
        maxLength={18}
        editable={!disabled}
        value={clean}
        onChangeText={(next: string) => {
          const digits = sanitizeMobileOtpPastedDigits(next);
          onChange(digits);
          if (digits.length === 6) {
            onSubmit(digits);
          }
        }}
        style={{
          minHeight: tokens.touchTarget.adultAndroidMinDp,
          borderWidth: 1,
          borderColor: tokens.hsl(tokens.themes.adultLight.border),
          borderRadius: tokens.radius.md,
          paddingHorizontal: tokens.spacing[4],
          fontFamily: tokens.typography.fonts.mono,
          fontSize: tokens.typography.adult.title.fontSize,
          textAlign: 'center',
          letterSpacing: 8,
          color: tokens.hsl(tokens.themes.adultLight.text),
          backgroundColor: '#FFFFFF',
        }}
      />
      <Pressable
        testID="auth.otp.verify"
        accessibilityRole="button"
        accessibilityState={{ disabled: disabled || clean.length !== 6 }}
        accessibilityLabel="Xác nhận mã OTP"
        disabled={disabled || clean.length !== 6}
        onPress={() => onSubmit(clean)}
        style={{
          minHeight: tokens.touchTarget.adultAndroidMinDp,
          borderRadius: tokens.radius.md,
          backgroundColor: MOBILE_AA_COLORS.brandTealSolid,
          justifyContent: 'center',
          alignItems: 'center',
        }}
      >
        <Text style={{ color: '#FFFFFF', fontFamily: tokens.typography.fonts.ui }}>
          Xác nhận mã OTP
        </Text>
      </Pressable>
      {onResend && (
        <Pressable
          testID="auth.otp.resend"
          accessibilityRole="button"
          accessibilityLabel={resendLabel}
          accessibilityState={{ disabled: resendDisabled }}
          disabled={resendDisabled}
          onPress={() => {
            if (resendDisabled) return;
            const clickNow = Date.now();
            setNowMs(clickNow);
            setCooldownUntilMs(clickNow + MOBILE_OTP_RESEND_COOLDOWN_MS);
            onResend();
          }}
          style={{
            minHeight: tokens.touchTarget.adultAndroidMinDp,
            justifyContent: 'center',
            paddingVertical: 10,
            opacity: resendDisabled ? 0.55 : 1,
          }}
        >
          <Text
            testID="mobile.otp.resendCooldown"
            style={{
              color: resendDisabled
                ? tokens.hsl(tokens.themes.adultLight.textMuted)
                : MOBILE_AA_COLORS.brandTealSolid,
              fontFamily: tokens.typography.fonts.ui,
              fontWeight: '700',
            }}
          >
            {resendLabel}
          </Text>
        </Pressable>
      )}
      {onCancel && (
        <Pressable
          testID="auth.otp.cancel"
          accessibilityRole="button"
          accessibilityLabel="Đổi email hoặc quay lại"
          accessibilityState={{ disabled: Boolean(disabled) }}
          disabled={disabled}
          onPress={onCancel}
          style={{
            minHeight: tokens.touchTarget.adultAndroidMinDp,
            justifyContent: 'center',
            paddingVertical: 10,
          }}
        >
          <Text style={{ color: tokens.hsl(tokens.themes.adultLight.textMuted) }}>
            Đổi email / Quay lại
          </Text>
        </Pressable>
      )}
    </View>
  );
}
