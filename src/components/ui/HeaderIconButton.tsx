import React from 'react';
import { StyleSheet, TouchableOpacity } from 'react-native';
import { colors } from '../../theme/colors';
import { borderRadius } from '../../theme/spacing';

type Props = {
  onPress: () => void;
  accessibilityLabel: string;
  testID?: string;
  children: React.ReactNode;
};

/** Square header button styled like the document page's Edit button. */
export default function HeaderIconButton({ onPress, accessibilityLabel, testID, children }: Props) {
  return (
    <TouchableOpacity
      onPress={onPress}
      style={styles.button}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      testID={testID}
    >
      {children}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: {
    width: 36,
    height: 36,
    borderRadius: borderRadius.lg,
    backgroundColor: colors.slate[50],
    alignItems: 'center',
    justifyContent: 'center',
  },
});
