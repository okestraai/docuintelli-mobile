// Dashboard entry for "Explain this": the button, plus the person's recent reads so nothing is lost.
import React, { useCallback, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { AlertTriangle, ChevronRight, Clock, Inbox, Lock, ScanText } from 'lucide-react-native';
import GradientIcon from '../ui/GradientIcon';
import { colors } from '../../theme/colors';
import { typography } from '../../theme/typography';
import { spacing, borderRadius } from '../../theme/spacing';
import { ScreenReaderConfig, ScreenReadListItem, getScreenReaderConfig, listScreenReads } from '../../lib/screenReadsApi';
import { useShareQueue } from '../../lib/shareQueue';

export default function ExplainCard() {
  const [config, setConfig] = useState<ScreenReaderConfig | null>(null);
  const [recent, setRecent] = useState<ScreenReadListItem[]>([]);
  // Shares kept on the phone that haven't been read yet, e.g. after sign-in or while Explain was off (A-3, A-13).
  const waiting = useShareQueue((s) => s.items);

  useFocusEffect(
    useCallback(() => {
      let live = true;
      getScreenReaderConfig()
        .then((c) => {
          if (!live) return;
          setConfig(c);
          useShareQueue.getState().setRemovedCopy(c.copy.share_queue);
        })
        .catch(() => live && setConfig(null));
      listScreenReads(3)
        .then(({ items }) => live && setRecent(items))
        .catch(() => undefined);
      return () => {
        live = false;
      };
    }, []),
  );

  if (!config?.enabled) return null;

  return (
    <View style={styles.wrap}>
      <TouchableOpacity style={styles.card} activeOpacity={0.8} onPress={() => router.push('/explain/new')} testID="dashboard-explain">
        <GradientIcon size={44}>
          <ScanText size={22} color={colors.white} />
        </GradientIcon>
        <View style={styles.text}>
          <Text style={styles.title}>{config.copy.title}</Text>
          <Text style={styles.subtitle} numberOfLines={2}>{config.copy.subtitle}</Text>
        </View>
        <ChevronRight size={20} color={colors.slate[400]} />
      </TouchableOpacity>

      {waiting.length > 0 && config.copy.share_queue && (
        <TouchableOpacity
          style={styles.waiting}
          onPress={() => router.push({ pathname: '/explain/new', params: { share: waiting[0].id } })}
          testID="dashboard-explain-waiting"
        >
          <Inbox size={16} color={colors.primary[700]} />
          <Text style={styles.waitingText}>
            {waiting.length === 1
              ? config.copy.share_queue.pending_one ?? config.copy.share_queue.waiting_one
              : (config.copy.share_queue.pending ?? config.copy.share_queue.waiting).replace('{n}', String(waiting.length))}
          </Text>
          <Text style={styles.waitingAction}>{config.copy.share_queue.next_label}</Text>
        </TouchableOpacity>
      )}

      {recent.length > 0 && (
        <View style={styles.recent}>
          <View style={styles.recentHeader}>
            <Text style={styles.recentLabel}>Recent reads</Text>
            <TouchableOpacity onPress={() => router.push('/explain/history')} hitSlop={8} testID="dashboard-explain-history">
              <Text style={styles.seeAll}>See all</Text>
            </TouchableOpacity>
          </View>
          {recent.map((item) => (
            <TouchableOpacity key={item.id} style={styles.row} onPress={() => router.push(`/explain/${item.id}`)} testID="dashboard-recent-read">
              {item.status === 'blocked' ? (
                <Lock size={16} color={colors.warning[600]} />
              ) : item.status === 'failed' || (item.red_flag_count ?? 0) > 0 ? (
                <AlertTriangle size={16} color={item.status === 'failed' ? colors.slate[400] : colors.error[600]} />
              ) : (
                <Clock size={16} color={colors.slate[400]} />
              )}
              <View style={styles.text}>
                <Text style={styles.rowTitle} numberOfLines={1}>{item.title ?? item.source_label}</Text>
                <Text style={styles.rowSub}>{item.status_text}</Text>
              </View>
              <ChevronRight size={16} color={colors.slate[300]} />
            </TouchableOpacity>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: spacing.sm },
  card: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.white, borderRadius: borderRadius.xl,
    padding: spacing.lg, borderWidth: 1, borderColor: colors.primary[100],
    shadowColor: colors.black, shadowOpacity: 0.05, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 2,
  },
  text: { flex: 1 },
  title: { fontSize: typography.fontSize.base, fontWeight: typography.fontWeight.bold, color: colors.slate[900] },
  subtitle: { fontSize: typography.fontSize.sm, color: colors.slate[500], marginTop: 2, lineHeight: 19 },
  waiting: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md,
    borderRadius: borderRadius.xl, backgroundColor: colors.primary[50], borderWidth: 1, borderColor: colors.primary[100],
  },
  waitingText: { flex: 1, fontSize: typography.fontSize.sm, color: colors.slate[700] },
  waitingAction: { fontSize: typography.fontSize.sm, fontWeight: typography.fontWeight.semibold, color: colors.primary[700] },
  recent: { marginTop: spacing.md, backgroundColor: colors.white, borderRadius: borderRadius.xl, paddingVertical: spacing.xs, borderWidth: 1, borderColor: colors.slate[100] },
  recentHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: spacing.xs },
  recentLabel: { fontSize: typography.fontSize.xs, fontWeight: typography.fontWeight.semibold, color: colors.slate[500], textTransform: 'uppercase', letterSpacing: 0.5 },
  seeAll: { fontSize: typography.fontSize.sm, fontWeight: typography.fontWeight.semibold, color: colors.primary[700] },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm + 2 },
  rowTitle: { fontSize: typography.fontSize.sm, fontWeight: typography.fontWeight.semibold, color: colors.slate[800] },
  rowSub: { fontSize: typography.fontSize.xs, color: colors.slate[500], marginTop: 1 },
});
