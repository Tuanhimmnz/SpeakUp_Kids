import { Pressable, Text } from 'react-native';
import { styles } from './styles';

export function Button({
  title,
  onPress,
  secondary = false,
  disabled = false,
  selected,
  compact = false,
  primaryChildCta = false,
  testID,
}: {
  title: string;
  onPress(): void;
  secondary?: boolean;
  disabled?: boolean;
  selected?: boolean;
  compact?: boolean;
  primaryChildCta?: boolean;
  testID?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{
        disabled: Boolean(disabled),
        ...(selected !== undefined ? { selected } : {}),
      }}
      testID={testID}
      disabled={disabled}
      hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
      onPress={onPress}
      style={[
        styles.button,
        compact && { minHeight: 48, minWidth: 48, paddingVertical: 10, paddingHorizontal: 12, flexGrow: 0 },
        primaryChildCta && { minHeight: 64, borderRadius: 20, paddingVertical: 16, paddingHorizontal: 20 },
        secondary && styles.secondaryButton,
        disabled && styles.disabled,
      ]}
    >
      <Text
        maxFontSizeMultiplier={2}
        style={[
          styles.buttonText,
          compact && { fontSize: 16, lineHeight: 22 },
          primaryChildCta && { fontSize: 20, lineHeight: 28 },
          secondary && styles.secondaryText,
        ]}
      >
        {title}
      </Text>
    </Pressable>
  );
}
