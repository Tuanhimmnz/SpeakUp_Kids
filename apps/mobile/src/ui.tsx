import { Pressable, Text } from 'react-native';
import { styles } from './styles';

export function Button({
  title,
  onPress,
  secondary = false,
  disabled = false,
  selected,
  compact = false,
  testID,
}: {
  title: string;
  onPress(): void;
  secondary?: boolean;
  disabled?: boolean;
  selected?: boolean;
  compact?: boolean;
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
      onPress={onPress}
      style={[
        styles.button,
        compact && { minHeight: 44, paddingVertical: 8, paddingHorizontal: 12, flexGrow: 0 },
        secondary && styles.secondaryButton,
        disabled && styles.disabled,
      ]}
    >
      <Text style={[styles.buttonText, compact && { fontSize: 13 }, secondary && styles.secondaryText]}>
        {title}
      </Text>
    </Pressable>
  );
}
