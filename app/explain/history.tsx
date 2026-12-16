import React, { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Platform, RefreshControl, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, router, useFocusEffect } from 'expo-router';
import { AlertTriangle, CheckCircle2, ChevronRight, Clock, Lock, Plus, Vault } from 'lucide-react-native';
import AppHeader from '../../src/components/ui/AppHeader';
import Button from '../../src/components/ui/Button';
import HeaderIconButton from '../../src/components/ui/HeaderIconButton';
import LoadingSpinner from '../../src/components/ui/LoadingSpinner';
import { colors } from '../../src/theme/colors';
import { typography } from '../../src/theme/typography';
import { spacing, borderRadius } from '../../src/theme/spacing';
import {
  ScreenReaderConfig, ScreenReadFailure, ScreenReadListItem, getScreenReaderConfig, listScreenReads,
} from '../../src/lib/screenReadsApi';

const PAGE = 20;

function StatusIcon({ item }: { item: ScreenReadListItem }) {
  if (item.status === 'blocked') return <Lock size={18} color={colors.warning[600]} />;
  if (item.status === 'failed') return <AlertTriangle size={18} color={colors.slate[400]} />;
  if (item.status === 'processing') return <Clock size={18} color={colors.primary[600]} />;
  if ((item.red_flag_count ?? 0) > 0) return <AlertTriangle size={18} color={colors.error[600]} />;
  return <CheckCircle2 size={18} color={colors.primary[600]} />;
}

export default function ExplainHistoryScreen() {
  const [config, setConfig] = useState<ScreenReaderConfig | null>(null);
  const [items, setItems] = useState<ScreenReadListItem[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadFirst = useCallback(async () => {
    try {
      const [cfg, page] = await Promise.all([getScreenReaderConfig(), listScreenReads(PAGE)]);
      setConfig(cfg);
      setItems(page.items);
      setCursor(page.nextCursor);
      setError(null);
    } catch (e) {
      setError(e instanceof ScreenReadFailure ? e.message : 'Something went wrong.');
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadFirst();
    }, [loadFirst]),
  );

  const loadMore = async () => {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const page = await listScreenReads(PAGE, cursor);
      setItems((prev) => [...(prev ?? []), ...page.items]);
      setCursor(page.nextCursor);
    } catch (e) {
      setError(e instanceof ScreenReadFailure ? e.message : 'Something went wrong.');
    } finally {
      setLoadingMore(false);
    }
  };

  const refresh = async () => {
    setRefreshing(true);
    await loadFirst();
    setRefreshing(false);
  };

  const header = (
    <Stack.Screen
      options={{
        title: config?.copy.history_title ?? 'Your reads',
        headerShown: true,
        ...(Platform.OS === 'ios' ? { header: AppHeader } : null),
        headerRight: () => (
          <HeaderIconButton onPress={() => router.push('/explain/new')} accessibilityLabel="New read">
            <Plus size={20} color={colors.primary[700]} />
          </HeaderIconButton>
        ),
      }}
    />
  );

  if (!items && !error) {
    return (
      <>
        {header}
        <LoadingSpinner fullScreen />
      </>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      {header}
      <FlatList
        data={items ?? []}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primary[500]} />}
        onEndReached={loadMore}
        onEndReachedThreshold={0.4}
        ListHeaderComponent={
          <View style={styles.headerBox}>
            {config?.copy.quota_text && <Text style={styles.quota}>{config.copy.quota_text}</Text>}
            {config?.copy.privacy_note && <Text style={styles.note}>{config.copy.privacy_note}</Text>}
            {error && <Text style={styles.error}>{error}</Text>}
          </View>
        }
        ListEmptyComponent={
          error ? null : (
            <View style={styles.empty}>
              <Text style={styles.emptyText}>{config?.copy.history_empty}</Text>
              <Button title={config?.copy.title ?? 'Explain something'} onPress={() => router.push('/explain/new')} />
            </View>
          )
        }
        ListFooterComponent={loadingMore ? <ActivityIndicator style={{ marginVertical: spacing.lg }} color={colors.primary[600]} /> : null}
        renderItem={({ item }) => (
          <TouchableOpacity style={styles.row} onPress={() => router.push(`/explain/${item.id}`)} testID="explain-history-row">
            <View style={styles.icon}>
              <StatusIcon item={item} />
            </View>
            <View style={styles.text}>
              <Text style={styles.title} numberOfLines={1}>{item.title ?? item.source_label}</Text>
              <Text style={styles.sub} numberOfLines={1}>
                {item.status_text}
                {item.title && item.source_label ? ` · ${item.source_label}` : ''}
              </Text>
              <View style={styles.metaRow}>
                <Text style={styles.date}>{new Date(item.created_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</Text>
                {item.keep_text && (
                  <View style={[styles.keep, item.saved_document_id ? styles.keepSaved : null]}>
                    {item.saved_document_id ? <Vault size={11} color={colors.primary[700]} /> : <Clock size={11} color={colors.slate[500]} />}
                    <Text style={[styles.keepText, item.saved_document_id ? styles.keepTextSaved : null]}>{item.keep_text}</Text>
                  </View>
                )}
              </View>
            </View>
            <ChevronRight size={18} color={colors.slate[300]} />
          </TouchableOpacity>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.slate[50] },
  list: { padding: spacing.lg, gap: spacing.sm, paddingBottom: spacing['3xl'] },
  headerBox: { marginBottom: spacing.sm, gap: spacing.xs },
  quota: { fontSize: typography.fontSize.sm, fontWeight: typography.fontWeight.semibold, color: colors.primary[700] },
  note: { fontSize: typography.fontSize.xs, color: colors.slate[500], lineHeight: 17 },
  error: { fontSize: typography.fontSize.sm, color: colors.error[700] },
  empty: { alignItems: 'center', gap: spacing.lg, paddingVertical: spacing['3xl'] },
  emptyText: { fontSize: typography.fontSize.base, color: colors.slate[600], textAlign: 'center' },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.white, borderRadius: borderRadius.xl,
    padding: spacing.md, borderWidth: 1, borderColor: colors.slate[100],
  },
  icon: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.slate[50], alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: 2 },
  title: { fontSize: typography.fontSize.base, fontWeight: typography.fontWeight.semibold, color: colors.slate[900] },
  sub: { fontSize: typography.fontSize.sm, color: colors.slate[600] },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: 2, flexWrap: 'wrap' },
  date: { fontSize: typography.fontSize.xs, color: colors.slate[400] },
  keep: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: colors.slate[100], borderRadius: borderRadius.full, paddingHorizontal: 6, paddingVertical: 2 },
  keepSaved: { backgroundColor: colors.primary[50] },
  keepText: { fontSize: 11, color: colors.slate[600] },
  keepTextSaved: { color: colors.primary[700] },
});
