import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { AlertTriangle } from 'lucide-react-native';
import { colors } from '../../theme/colors';
import { typography } from '../../theme/typography';
import { spacing, borderRadius } from '../../theme/spacing';

export interface BankConnection {
  item_id: string;
  institution_name?: string | null;
  status?: string | null;
  last_synced_at?: string | null;
}

interface Props {
  accounts: BankConnection[];
  /** The bank being reconnected right now, if any. */
  busyItemId: string | null;
  onReconnect: (itemId: string) => void;
}

const nameOf = (bank: BankConnection) => bank.institution_name || 'Your bank';

/** Says which banks stopped sending data, and repairs them. */
export default function BankConnectionBanner({ accounts, busyItemId, onReconnect }: Props) {
  const unhealthy = accounts.filter((a) => a.status && a.status !== 'healthy');
  if (unhealthy.length === 0) return null;

  return (
    <View style={styles.banner}>
      <AlertTriangle size={20} color={colors.warning[600]} strokeWidth={2} />
      <View style={styles.body}>
        <Text style={styles.title}>
          {unhealthy.length === 1
            ? `${nameOf(unhealthy[0])} needs reconnecting`
            : `${unhealthy.length} bank connections need reconnecting`}
        </Text>
        <Text style={styles.text}>
          {unhealthy.some((a) => a.status === 'pending_expiration')
            ? 'Access is about to expire. '
            : "We can't reach it right now. "}
          Until it&apos;s reconnected, new transactions stop arriving and the bills and income below will gradually drop off.
        </Text>
        {unhealthy.map((bank) => (
          <View key={bank.item_id} style={styles.row}>
            <View style={styles.rowText}>
              <Text style={styles.bank} numberOfLines={1}>{nameOf(bank)}</Text>
              {!!bank.last_synced_at && (
                <Text style={styles.updated}>Last updated {new Date(bank.last_synced_at).toLocaleDateString()}</Text>
              )}
            </View>
            <TouchableOpacity
              style={[styles.button, busyItemId !== null && styles.buttonBusy]}
              onPress={() => onReconnect(bank.item_id)}
              disabled={busyItemId !== null}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityLabel={`Reconnect ${nameOf(bank)}`}
            >
              <Text style={styles.buttonText}>{busyItemId === bank.item_id ? 'Reconnecting...' : 'Reconnect'}</Text>
            </TouchableOpacity>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    padding: spacing.md,
    backgroundColor: colors.warning[50],
    borderWidth: 1,
    borderColor: colors.warning[200],
    borderRadius: borderRadius.lg,
  },
  body: { flex: 1, gap: spacing.xs },
  title: { fontSize: typography.fontSize.base, fontWeight: typography.fontWeight.semibold, color: colors.warning[800] },
  text: { fontSize: typography.fontSize.sm, color: colors.warning[800] },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.sm },
  rowText: { flex: 1 },
  bank: { fontSize: typography.fontSize.sm, fontWeight: typography.fontWeight.medium, color: colors.warning[800] },
  updated: { fontSize: typography.fontSize.xs, color: colors.warning[700] },
  button: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    backgroundColor: colors.warning[700],
    borderRadius: borderRadius.md,
  },
  buttonBusy: { opacity: 0.5 },
  buttonText: { fontSize: typography.fontSize.sm, fontWeight: typography.fontWeight.semibold, color: colors.white },
});
