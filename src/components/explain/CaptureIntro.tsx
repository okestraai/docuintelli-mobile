// Explains Android screen capture, gets notification permission, and starts a capture session.
import React, { useEffect, useState } from 'react';
import { Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, router } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { registerIfAllowed } from '../../services/pushNotifications';
import { ShieldCheck } from 'lucide-react-native';
import LoadingSpinner from '../ui/LoadingSpinner';
import { colors } from '../../theme/colors';
import { typography } from '../../theme/typography';
import { spacing, borderRadius } from '../../theme/spacing';
import { CaptureCopy, ScreenReaderConfig, getScreenReaderConfig } from '../../lib/screenReadsApi';
import {
  captureStatus, markCaptureExplainerSeen, requestAddCaptureTile, saveCaptureCopy, screenCaptureAvailable, startCapture,
} from '../../../modules/screen-capture';

/** The wording the native notification and tile need while the app is closed. */
export function nativeCaptureCopy(copy: CaptureCopy): Record<string, string> {
  return { ...copy.notification, shortcut_label: copy.shortcut_label ?? copy.start_label };
}

async function notificationsAllowed(): Promise<boolean> {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  const granted = (await Notifications.requestPermissionsAsync()).granted;
  // Capture asks for its own controls; once allowed, the phone is registered for push as well.
  if (granted) registerIfAllowed().catch(() => undefined);
  return granted;
}

const leave = () => (router.canGoBack() ? router.back() : router.replace('/'));

/** auto: opened from the tile over another app, so the screen underneath is captured straight away. */
export default function CaptureIntro({ auto }: { auto: boolean }) {
  const [config, setConfig] = useState<ScreenReaderConfig | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tileAdded, setTileAdded] = useState(false);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    getScreenReaderConfig()
      .then(setConfig)
      .catch(() => setError("Explain isn't available right now."));
  }, []);

  const copy = config?.copy.capture;
  const available = Boolean(screenCaptureAvailable && config?.enabled && config.capture_enabled && copy);

  const start = async () => {
    if (!copy || starting) return;
    setStarting(true);
    setNotice(null);
    try {
      if (!(await notificationsAllowed())) {
        setNotice(copy.notifications_needed);
        return;
      }
      saveCaptureCopy(nativeCaptureCopy(copy));
      markCaptureExplainerSeen();
      if (startCapture(auto)) leave();
    } finally {
      setStarting(false);
    }
  };

  const addTile = async () => {
    if (!copy) return;
    setTileAdded(await requestAddCaptureTile(copy.shortcut_label ?? copy.start_label));
  };

  const header = <Stack.Screen options={{ title: copy?.explainer.title ?? '', headerShown: true }} />;

  if (!config && !error) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        {header}
        <View style={styles.center}>
          <LoadingSpinner />
        </View>
      </SafeAreaView>
    );
  }

  if (!available || !copy) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        {header}
        <View style={styles.center}>
          <Text style={styles.centerText}>{error ?? config?.copy.unavailable ?? "Explain isn't available right now."}</Text>
        </View>
      </SafeAreaView>
    );
  }

  const canAddTile = captureStatus()?.canAddTile ?? false;
  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      {header}
      <ScrollView contentContainerStyle={styles.body}>
        {copy.explainer.points.map((point) => (
          <View key={point} style={styles.row}>
            <ShieldCheck size={16} color={colors.primary[700]} />
            <Text style={styles.point}>{point}</Text>
          </View>
        ))}
        <Text style={styles.note}>{copy.explainer.permission_note}</Text>

        {notice && (
          <View style={styles.notice}>
            <Text style={styles.noticeText} testID="capture-notice">{notice}</Text>
            <TouchableOpacity onPress={() => Linking.openSettings()} accessibilityRole="button" testID="capture-open-settings">
              <Text style={styles.link}>{copy.open_settings_label ?? 'Open settings'}</Text>
            </TouchableOpacity>
          </View>
        )}

        <TouchableOpacity style={[styles.button, styles.primary]} onPress={start} disabled={starting} accessibilityRole="button" testID="capture-start">
          <Text style={styles.primaryText}>{copy.explainer.start_label}</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.button} onPress={leave} accessibilityRole="button" testID="capture-cancel">
          <Text style={styles.secondaryText}>{copy.explainer.cancel_label}</Text>
        </TouchableOpacity>

        {canAddTile && !tileAdded && (
          <View style={styles.tile}>
            <TouchableOpacity onPress={addTile} accessibilityRole="button" testID="capture-add-tile">
              <Text style={styles.link}>{copy.add_tile_label}</Text>
            </TouchableOpacity>
            <Text style={styles.hint}>{copy.add_tile_hint}</Text>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.slate[50] },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  centerText: { fontSize: typography.fontSize.base, color: colors.slate[700], textAlign: 'center' },
  body: { padding: spacing.lg, gap: spacing.sm },
  row: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  point: { flex: 1, fontSize: typography.fontSize.base, color: colors.slate[700], lineHeight: 22 },
  note: { marginTop: spacing.sm, fontSize: typography.fontSize.sm, color: colors.slate[500], lineHeight: 19 },
  notice: { marginTop: spacing.sm, padding: spacing.md, borderRadius: borderRadius.lg, backgroundColor: colors.warning[50], gap: spacing.xs },
  noticeText: { fontSize: typography.fontSize.sm, color: colors.warning[700] },
  button: { marginTop: spacing.sm, paddingVertical: spacing.md, borderRadius: borderRadius.lg, alignItems: 'center', borderWidth: 1, borderColor: colors.slate[200], backgroundColor: colors.white },
  primary: { backgroundColor: colors.primary[600], borderColor: colors.primary[600] },
  primaryText: { fontSize: typography.fontSize.base, fontWeight: typography.fontWeight.semibold, color: colors.white },
  secondaryText: { fontSize: typography.fontSize.base, color: colors.slate[700] },
  tile: { marginTop: spacing.lg, gap: spacing.xs },
  link: { fontSize: typography.fontSize.sm, fontWeight: typography.fontWeight.semibold, color: colors.primary[700] },
  hint: { fontSize: typography.fontSize.sm, color: colors.slate[500] },
});
