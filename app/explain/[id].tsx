import React, { useCallback, useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, router, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { AlertTriangle, CalendarClock, CheckCircle2, Info, LogOut, Send, Sparkles, Trash2, Vault } from 'lucide-react-native';
import Button from '../../src/components/ui/Button';
import Card from '../../src/components/ui/Card';
import GradientIcon from '../../src/components/ui/GradientIcon';
import LoadingSpinner from '../../src/components/ui/LoadingSpinner';
import ScrollView from '../../src/components/ui/KeyboardScrollView';
import ChatMarkdown from '../../src/components/chat/ChatMarkdown';
import { colors } from '../../src/theme/colors';
import { typography } from '../../src/theme/typography';
import { spacing, borderRadius } from '../../src/theme/spacing';
import {
  RedFlag,
  ScreenRead,
  ScreenReadFailure,
  askScreenRead,
  deleteScreenRead,
  getScreenRead,
  pollDelayMs,
  saveScreenRead,
} from '../../src/lib/screenReadsApi';

const SEVERITY_STYLE: Record<RedFlag['severity'], { bg: string; border: string; text: string }> = {
  high: { bg: colors.error[50], border: colors.error[300], text: colors.error[700] },
  medium: { bg: colors.warning[50], border: colors.warning[300], text: colors.warning[700] },
  low: { bg: colors.info[50], border: colors.info[200], text: colors.info[700] },
};

export default function ExplainResultScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [read, setRead] = useState<ScreenRead | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const attempt = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const next = await getScreenRead(id);
      setRead(next);
      setLoadError(null);
      if (next.status === 'processing') {
        timer.current = setTimeout(load, pollDelayMs(attempt.current++));
      }
    } catch (e) {
      setLoadError(e instanceof ScreenReadFailure ? e.message : 'Something went wrong.');
    }
  }, [id]);

  // Reloads on focus, so a read blocked by the quota opens by itself after an upgrade (Q-1).
  useFocusEffect(
    useCallback(() => {
      attempt.current = 0;
      load();
      return () => {
        if (timer.current) clearTimeout(timer.current);
      };
    }, [load]),
  );

  useEffect(() => {
    if (read?.status !== 'processing') return;
    const steps = read.progress_steps?.length ?? 1;
    const t = setInterval(() => setStep((s) => Math.min(s + 1, steps - 1)), 2500);
    return () => clearInterval(t);
  }, [read?.status, read?.progress_steps?.length]);

  const ask = async () => {
    if (!read || !question.trim() || asking) return;
    setAsking(true);
    setAskError(null);
    try {
      const entry = await askScreenRead(read.id, question.trim());
      setRead({ ...read, questions: [...(read.questions ?? []), entry] });
      setQuestion('');
    } catch (e) {
      setAskError(e instanceof ScreenReadFailure ? e.message : 'Something went wrong.');
    } finally {
      setAsking(false);
    }
  };

  const save = async () => {
    if (!read) return;
    setSaving(true);
    setActionError(null);
    try {
      const documentId = await saveScreenRead(read.id);
      setRead({ ...read, saved_document_id: documentId, expires_at: null });
    } catch (e) {
      setActionError(e instanceof ScreenReadFailure ? e.message : 'Something went wrong.');
    } finally {
      setSaving(false);
    }
  };

  const remove = () => {
    if (!read) return;
    Alert.alert('Delete this read?', 'It will be removed from DocuIntelli now.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteScreenRead(read.id);
            router.back();
          } catch (e) {
            setActionError(e instanceof ScreenReadFailure ? e.message : 'Something went wrong.');
          }
        },
      },
    ]);
  };

  const header = <Stack.Screen options={{ title: read?.title ?? 'Explain', headerShown: true }} />;

  if (loadError && !read) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        {header}
        <View style={styles.center}>
          <Text style={styles.centerText}>{loadError}</Text>
          <Button title="Try again" variant="outline" onPress={load} />
        </View>
      </SafeAreaView>
    );
  }

  if (!read) {
    return (
      <>
        {header}
        <LoadingSpinner fullScreen />
      </>
    );
  }

  if (read.status === 'processing') {
    const steps = read.progress_steps ?? ['Reading'];
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        {header}
        <View style={styles.center} testID="explain-processing">
          <GradientIcon size={64}>
            <Sparkles size={28} color={colors.white} />
          </GradientIcon>
          {steps.map((label, i) => (
            <View key={label} style={styles.stepRow}>
              {i < step ? <CheckCircle2 size={18} color={colors.primary[600]} /> : i === step ? <LoadingSpinner size="small" /> : <View style={styles.stepDot} />}
              <Text style={[styles.stepText, i === step && styles.stepTextActive]}>{label}…</Text>
            </View>
          ))}
          <Button title="Leave (keeps working)" variant="ghost" icon={<LogOut size={16} color={colors.slate[600]} />} onPress={() => router.back()} />
        </View>
      </SafeAreaView>
    );
  }

  if (read.status === 'failed' && read.error) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        {header}
        <View style={styles.center} testID="explain-failed">
          <GradientIcon size={56} light>
            <AlertTriangle size={24} color={colors.error[600]} />
          </GradientIcon>
          <Text style={styles.centerText}>{read.error.message}</Text>
          {read.error.retryable && <Button title="Try again" onPress={() => router.replace('/explain/new')} />}
          <Button title="Delete" variant="outline" icon={<Trash2 size={16} color={colors.slate[700]} />} onPress={remove} />
        </View>
      </SafeAreaView>
    );
  }

  if (read.status === 'blocked' && read.error) {
    const teaser = read.error.details?.teaser;
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        {header}
        <View style={styles.center} testID="explain-blocked">
          <GradientIcon size={64}>
            <Sparkles size={28} color={colors.white} />
          </GradientIcon>
          {teaser && <Text style={styles.teaser}>{teaser.message}</Text>}
          <Text style={styles.centerText}>{read.error.message}</Text>
          <Button title="Upgrade" onPress={() => router.push('/billing')} fullWidth />
          <Button title="Not now" variant="ghost" onPress={() => router.back()} />
        </View>
      </SafeAreaView>
    );
  }

  const minutesSaved = Math.round((read.reading_time_saved_sec ?? 0) / 60);
  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      {header}
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" testID="explain-ready">
        {(read.banners ?? []).map((b) => (
          <View key={b.code} style={styles.banner}>
            <Info size={16} color={colors.info[700]} />
            <Text style={styles.bannerText}>{b.message}</Text>
          </View>
        ))}

        <Text style={styles.kind}>{read.doc_kind_label ?? read.doc_kind}</Text>
        <Text style={styles.summary}>{read.summary}</Text>
        {minutesSaved > 0 && <Text style={styles.saved}>About {minutesSaved} min of reading saved</Text>}

        {(read.red_flags ?? []).length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Red flags</Text>
            {read.red_flags!.map((f, i) => {
              const s = SEVERITY_STYLE[f.severity];
              return (
                <View key={i} style={[styles.flag, { backgroundColor: s.bg, borderColor: s.border }]} testID="explain-red-flag">
                  <View style={styles.flagHeader}>
                    <AlertTriangle size={16} color={s.text} />
                    <Text style={[styles.flagTitle, { color: s.text }]}>{f.category_label}</Text>
                    <Text style={[styles.flagSeverity, { color: s.text }]}>{f.severity.toUpperCase()}</Text>
                  </View>
                  <Text style={styles.flagQuote}>“{f.clause_quote}”</Text>
                  <Text style={styles.flagWhy}>{f.why_it_matters}</Text>
                </View>
              );
            })}
          </View>
        )}

        {(read.key_points ?? []).length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>{"What you're agreeing to"}</Text>
            <Card>
              {read.key_points!.map((p, i) => (
                <Text key={i} style={styles.point}>• {p}</Text>
              ))}
            </Card>
          </View>
        )}

        {(read.obligations ?? []).length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Key dates and money</Text>
            <Card>
              {read.obligations!.map((o, i) => (
                <View key={i} style={styles.obligation}>
                  <CalendarClock size={16} color={colors.primary[700]} />
                  <Text style={styles.point}>
                    {o.what}
                    {o.when ? ` · ${o.when}` : ''}
                    {o.amount ? ` · ${o.amount}` : ''}
                  </Text>
                </View>
              ))}
            </Card>
          </View>
        )}

        {(read.opt_outs ?? []).length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>How to opt out or cancel</Text>
            <Card>
              {read.opt_outs!.map((o, i) => (
                <Text key={i} style={styles.point}>• {o}</Text>
              ))}
            </Card>
          </View>
        )}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Ask about it</Text>
          {(read.questions ?? []).map((q, i) => (
            <View key={i} style={styles.qa}>
              <Text style={styles.qText}>{q.question}</Text>
              <View style={styles.aBox}>
                <ChatMarkdown content={q.answer} />
              </View>
            </View>
          ))}
          <View style={styles.askRow}>
            <TextInput
              style={styles.askInput}
              value={question}
              onChangeText={setQuestion}
              placeholder="e.g. How do I cancel?"
              placeholderTextColor={colors.slate[400]}
              onSubmitEditing={ask}
              returnKeyType="send"
              maxLength={1000}
              testID="explain-question-input"
            />
            <TouchableOpacity style={[styles.askButton, (!question.trim() || asking) && { opacity: 0.5 }]} onPress={ask} disabled={!question.trim() || asking} accessibilityLabel="Ask">
              {asking ? <LoadingSpinner size="small" color={colors.white} /> : <Send size={18} color={colors.white} />}
            </TouchableOpacity>
          </View>
          {askError && <Text style={styles.error}>{askError}</Text>}
        </View>

        {actionError && <Text style={styles.error}>{actionError}</Text>}
        {read.saved_document_id ? (
          <Button title="Open in Vault" icon={<Vault size={18} color={colors.white} />} onPress={() => router.push(`/document/${read.saved_document_id}`)} fullWidth />
        ) : (
          <Button title="Save to Vault" icon={<Vault size={18} color={colors.white} />} onPress={save} loading={saving} fullWidth />
        )}
        <Button title="Delete" variant="outline" icon={<Trash2 size={16} color={colors.slate[700]} />} onPress={remove} fullWidth style={{ marginTop: spacing.sm }} />

        <Text style={styles.disclaimer}>{read.disclaimer}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.slate[50] },
  scroll: { padding: spacing.lg, paddingBottom: spacing['4xl'] },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing['2xl'], gap: spacing.lg },
  centerText: { fontSize: typography.fontSize.base, color: colors.slate[700], textAlign: 'center', lineHeight: 22 },
  teaser: { fontSize: typography.fontSize.xl, fontWeight: typography.fontWeight.bold, color: colors.slate[900], textAlign: 'center' },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, alignSelf: 'stretch', paddingHorizontal: spacing['2xl'] },
  stepDot: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: colors.slate[300] },
  stepText: { fontSize: typography.fontSize.base, color: colors.slate[500] },
  stepTextActive: { color: colors.slate[900], fontWeight: typography.fontWeight.semibold },
  banner: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start', backgroundColor: colors.info[50], borderColor: colors.info[200], borderWidth: 1, borderRadius: borderRadius.lg, padding: spacing.md, marginBottom: spacing.md },
  bannerText: { flex: 1, color: colors.info[800], fontSize: typography.fontSize.sm, lineHeight: 20 },
  kind: { fontSize: typography.fontSize.xs, fontWeight: typography.fontWeight.bold, color: colors.primary[700], textTransform: 'uppercase', letterSpacing: 0.6, marginBottom: spacing.xs },
  summary: { fontSize: typography.fontSize.lg, color: colors.slate[900], lineHeight: 26 },
  saved: { fontSize: typography.fontSize.sm, color: colors.slate[500], marginTop: spacing.sm },
  section: { marginTop: spacing['2xl'] },
  sectionTitle: { fontSize: typography.fontSize.base, fontWeight: typography.fontWeight.bold, color: colors.slate[900], marginBottom: spacing.sm },
  flag: { borderWidth: 1, borderRadius: borderRadius.lg, padding: spacing.md, marginBottom: spacing.sm },
  flagHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs + 2, marginBottom: spacing.xs },
  flagTitle: { flex: 1, fontWeight: typography.fontWeight.semibold, fontSize: typography.fontSize.sm },
  flagSeverity: { fontSize: 10, fontWeight: typography.fontWeight.bold, letterSpacing: 0.6 },
  flagQuote: { fontStyle: 'italic', color: colors.slate[800], fontSize: typography.fontSize.sm, lineHeight: 20, marginBottom: spacing.xs },
  flagWhy: { color: colors.slate[700], fontSize: typography.fontSize.sm, lineHeight: 20 },
  point: { flex: 1, color: colors.slate[800], fontSize: typography.fontSize.sm, lineHeight: 21, marginBottom: spacing.xs },
  obligation: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  qa: { marginBottom: spacing.md },
  qText: { alignSelf: 'flex-end', backgroundColor: colors.primary[600], color: colors.white, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: borderRadius.lg, overflow: 'hidden', marginBottom: spacing.xs, maxWidth: '85%' },
  aBox: { backgroundColor: colors.white, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.slate[200], paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
  askRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  askInput: { flex: 1, backgroundColor: colors.white, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.slate[200], paddingHorizontal: spacing.md, paddingVertical: spacing.md, fontSize: typography.fontSize.base, color: colors.slate[900] },
  askButton: { width: 46, height: 46, borderRadius: 23, backgroundColor: colors.primary[600], alignItems: 'center', justifyContent: 'center' },
  error: { color: colors.error[700], fontSize: typography.fontSize.sm, marginTop: spacing.sm, marginBottom: spacing.sm },
  disclaimer: { fontSize: typography.fontSize.xs, color: colors.slate[500], textAlign: 'center', marginTop: spacing.xl },
});
