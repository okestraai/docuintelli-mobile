import React, { useCallback, useEffect, useState } from 'react';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { Smartphone } from 'lucide-react-native';
import Card from '../ui/Card';
import Button from '../ui/Button';
import { askForNotifications, notificationPermission, type NotificationPermission } from '../../services/pushNotifications';
import { colors } from '../../theme/colors';
import { typography } from '../../theme/typography';
import { spacing, borderRadius } from '../../theme/spacing';

const STATUS: Record<Exclude<NotificationPermission, 'unsupported'>, { text: string; action?: string }> = {
  granted: { text: 'On. Reminders and alerts arrive on this phone.' },
  ask: { text: 'Off. Turn them on to get reminders and alerts on this phone.', action: 'Turn on' },
  blocked: { text: "Off in your phone's settings. Turn them on there to get reminders and alerts.", action: 'Open settings' },
};

/** Lets people turn on phone notifications themselves, since the app no longer asks at launch (G-A7). */
export default function PhoneNotificationsCard() {
  const [permission, setPermission] = useState<NotificationPermission | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(() => {
    notificationPermission().then(setPermission).catch(() => setPermission(null));
  }, []);

  // Checked again on return from the phone's settings.
  useEffect(() => {
    refresh();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  if (!permission || permission === 'unsupported') return null;
  const status = STATUS[permission];

  const turnOn = async () => {
    setBusy(true);
    try {
      await askForNotifications('settings');
    } finally {
      setBusy(false);
      refresh();
    }
  };

  return (
    <Card>
      <View style={styles.row}>
        <View style={styles.iconWrap}>
          <Smartphone size={18} color={colors.primary[600]} strokeWidth={1.8} />
        </View>
        <View style={styles.content}>
          <Text style={styles.title}>Phone notifications</Text>
          <Text style={styles.text} testID="phone-notifications-status">{status.text}</Text>
        </View>
      </View>
      {status.action && (
        <View style={styles.action}>
          <Button title={status.action} variant="outline" size="sm" onPress={turnOn} loading={busy} disabled={busy} />
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  iconWrap: { width: 36, height: 36, borderRadius: borderRadius.lg, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary[50] },
  content: { flex: 1 },
  title: { fontSize: typography.fontSize.base, fontWeight: typography.fontWeight.semibold, color: colors.slate[900], marginBottom: 2 },
  text: { fontSize: typography.fontSize.sm, color: colors.slate[500], lineHeight: typography.fontSize.sm * typography.lineHeight.normal },
  action: { marginTop: spacing.md, alignItems: 'flex-start' },
});
