// One-time card showing how to pin DocuIntelli in the iOS share menu, its steps appearing one after another (I-1).
import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Share } from 'lucide-react-native';
import { colors } from '../../theme/colors';
import { typography } from '../../theme/typography';
import { spacing, borderRadius } from '../../theme/spacing';

interface Props {
  tip: { title: string; steps: string[]; dismiss_label: string };
  onDismiss: () => void;
}

export default function ShareTip({ tip, onDismiss }: Props) {
  const shown = useRef(tip.steps.map(() => new Animated.Value(0))).current;

  useEffect(() => {
    const run = Animated.stagger(
      450,
      shown.map((v) => Animated.timing(v, { toValue: 1, duration: 350, useNativeDriver: true })),
    );
    run.start();
    return () => run.stop();
  }, [shown]);

  return (
    <View style={styles.card} testID="explain-share-tip">
      <View style={styles.header}>
        <Share size={16} color={colors.primary[700]} />
        <Text style={styles.title}>{tip.title}</Text>
      </View>
      {tip.steps.map((step, i) => (
        <Animated.View
          key={step}
          style={[styles.step, { opacity: shown[i], transform: [{ translateX: shown[i].interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }]}
        >
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{i + 1}</Text>
          </View>
          <Text style={styles.stepText}>{step}</Text>
        </Animated.View>
      ))}
      <TouchableOpacity onPress={onDismiss} style={styles.dismiss} accessibilityRole="button" testID="explain-share-tip-dismiss">
        <Text style={styles.dismissText}>{tip.dismiss_label}</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.primary[50], borderRadius: borderRadius.xl, padding: spacing.md, marginBottom: spacing.md,
    borderWidth: 1, borderColor: colors.primary[100], gap: spacing.sm,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  title: { fontSize: typography.fontSize.base, fontWeight: typography.fontWeight.semibold, color: colors.slate[900] },
  step: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  badge: { width: 22, height: 22, borderRadius: 11, backgroundColor: colors.primary[600], alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontSize: 12, fontWeight: typography.fontWeight.bold, color: colors.white },
  stepText: { flex: 1, fontSize: typography.fontSize.sm, color: colors.slate[700], lineHeight: 19 },
  dismiss: { alignSelf: 'flex-end', paddingVertical: spacing.xs, paddingHorizontal: spacing.sm },
  dismissText: { fontSize: typography.fontSize.sm, fontWeight: typography.fontWeight.semibold, color: colors.primary[700] },
});
