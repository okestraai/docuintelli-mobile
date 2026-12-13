import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Image, ScrollView as RNScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack, router } from 'expo-router';
import { FileText, Link2, Images, X, ShieldCheck } from 'lucide-react-native';
import Button from '../../src/components/ui/Button';
import LoadingSpinner from '../../src/components/ui/LoadingSpinner';
import ScrollView from '../../src/components/ui/KeyboardScrollView';
import { colors } from '../../src/theme/colors';
import { typography } from '../../src/theme/typography';
import { spacing, borderRadius } from '../../src/theme/spacing';
import {
  ScreenReaderConfig,
  ScreenReadFailure,
  createScreenRead,
  getScreenReaderConfig,
  newIdempotencyKey,
} from '../../src/lib/screenReadsApi';
import { PickedScreenshot, pickScreenshots, screenshotsToBase64 } from '../../src/lib/screenshotPicker';

type Mode = 'text' | 'link' | 'screenshots';

const MODES: { id: Mode; label: string; icon: (active: boolean) => React.ReactNode }[] = [
  { id: 'text', label: 'Paste text', icon: (a) => <FileText size={16} color={a ? colors.white : colors.slate[600]} /> },
  { id: 'link', label: 'Paste a link', icon: (a) => <Link2 size={16} color={a ? colors.white : colors.slate[600]} /> },
  { id: 'screenshots', label: 'Screenshots', icon: (a) => <Images size={16} color={a ? colors.white : colors.slate[600]} /> },
];

export default function NewExplainScreen() {
  const [config, setConfig] = useState<ScreenReaderConfig | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('text');
  const [text, setText] = useState('');
  const [link, setLink] = useState('');
  const [shots, setShots] = useState<PickedScreenshot[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One key per attempt, kept across retries of the same input so the server never makes two reads.
  const attemptKey = useRef<string | null>(null);

  useEffect(() => {
    getScreenReaderConfig().then(setConfig).catch((e: ScreenReadFailure) => setConfigError(e.message));
  }, []);

  useEffect(() => {
    attemptKey.current = null;
    setError(null);
  }, [mode, text, link, shots]);

  const ready = mode === 'text' ? text.trim().length > 0 : mode === 'link' ? link.trim().length > 0 : shots.length > 0;

  const addScreenshots = async () => {
    if (!config) return;
    const room = config.limits.max_images - shots.length;
    if (room <= 0) return;
    const picked = await pickScreenshots(room);
    if (picked) setShots((prev) => [...prev, ...picked].slice(0, config.limits.max_images));
  };

  const submit = async () => {
    if (!config || !ready || submitting) return;
    setSubmitting(true);
    setError(null);
    attemptKey.current ??= newIdempotencyKey();
    try {
      let input: { text?: string; url?: string; images?: string[] };
      if (mode === 'text') input = { text };
      else if (mode === 'link') input = { url: link.trim() };
      else {
        const images = await screenshotsToBase64(shots, config.limits.max_image_edge_px);
        const bytes = images.reduce((sum, b) => sum + b.length, 0);
        if (bytes > config.limits.max_request_bytes) {
          setError(`These screenshots are too large to send together. Remove ${Math.max(1, Math.ceil(shots.length * (1 - config.limits.max_request_bytes / bytes)))} and try again.`);
          return;
        }
        input = { images };
      }
      const read = await createScreenRead(input, attemptKey.current);
      router.replace(`/explain/${read.id}`);
    } catch (e) {
      setError(e instanceof ScreenReadFailure ? e.message : 'Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!config && !configError) {
    return (
      <>
        <Stack.Screen options={{ title: 'Explain something', headerShown: true }} />
        <LoadingSpinner fullScreen />
      </>
    );
  }

  if (configError || !config?.enabled) {
    return (
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <Stack.Screen options={{ title: 'Explain something', headerShown: true }} />
        <View style={styles.center}>
          <Text style={styles.centerText}>{configError ?? "Explain isn't available right now."}</Text>
          <Button title="Go back" variant="outline" onPress={() => router.back()} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={['bottom']}>
      <Stack.Screen options={{ title: config.copy.title, headerShown: true }} />
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <Text style={styles.subtitle}>{config.copy.subtitle}</Text>

        <View style={styles.modes} accessibilityRole="tablist">
          {MODES.map((m) => {
            const active = m.id === mode;
            return (
              <TouchableOpacity
                key={m.id}
                style={[styles.modeChip, active && styles.modeChipActive]}
                onPress={() => setMode(m.id)}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                testID={`explain-mode-${m.id}`}
              >
                {m.icon(active)}
                <Text style={[styles.modeText, active && styles.modeTextActive]}>{m.label}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {mode === 'text' && (
          <TextInput
            style={styles.textArea}
            multiline
            value={text}
            onChangeText={setText}
            placeholder="Paste the terms, contract or policy here"
            placeholderTextColor={colors.slate[400]}
            textAlignVertical="top"
            maxLength={config.limits.max_text_chars}
            testID="explain-text-input"
          />
        )}

        {mode === 'link' && (
          <TextInput
            style={styles.input}
            value={link}
            onChangeText={setLink}
            placeholder="https://example.com/terms"
            placeholderTextColor={colors.slate[400]}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            testID="explain-link-input"
          />
        )}

        {mode === 'screenshots' && (
          <View>
            <RNScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.thumbs}>
              {shots.map((s, i) => (
                <View key={`${s.uri}-${i}`} style={styles.thumb}>
                  <Image source={{ uri: s.uri }} style={styles.thumbImage} />
                  <TouchableOpacity style={styles.thumbRemove} onPress={() => setShots((prev) => prev.filter((_, j) => j !== i))} accessibilityLabel={`Remove screenshot ${i + 1}`}>
                    <X size={12} color={colors.white} />
                  </TouchableOpacity>
                  <Text style={styles.thumbIndex}>{i + 1}</Text>
                </View>
              ))}
            </RNScrollView>
            <Button
              title={shots.length ? 'Add more screenshots' : 'Pick screenshots'}
              variant="outline"
              icon={<Images size={18} color={colors.primary[700]} />}
              onPress={addScreenshots}
              disabled={shots.length >= config.limits.max_images}
              fullWidth
            />
            <Text style={styles.hint}>{`Up to ${config.limits.max_images}. They're read in the order they were taken.`}</Text>
          </View>
        )}

        {error && <Text style={styles.error} testID="explain-error">{error}</Text>}

        <Button title="Explain" onPress={submit} loading={submitting} disabled={!ready} fullWidth size="lg" style={{ marginTop: spacing.lg }} />

        {config.copy.quota_text && <Text style={styles.quota} testID="explain-quota">{config.copy.quota_text}</Text>}

        <View style={styles.privacy}>
          <ShieldCheck size={16} color={colors.primary[700]} />
          <Text style={styles.privacyText}>{config.copy.privacy_note}</Text>
        </View>
        <Text style={styles.disclaimer}>{config.copy.disclaimer}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.slate[50] },
  scroll: { padding: spacing.lg, paddingBottom: spacing['4xl'] },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing['2xl'], gap: spacing.lg },
  centerText: { fontSize: typography.fontSize.base, color: colors.slate[700], textAlign: 'center' },
  subtitle: { fontSize: typography.fontSize.base, color: colors.slate[600], marginBottom: spacing.lg, lineHeight: 22 },
  modes: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.lg },
  modeChip: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: spacing.sm + 2, borderRadius: borderRadius.lg, backgroundColor: colors.white,
    borderWidth: 1, borderColor: colors.slate[200],
  },
  modeChipActive: { backgroundColor: colors.primary[600], borderColor: colors.primary[600] },
  modeText: { fontSize: typography.fontSize.xs, fontWeight: typography.fontWeight.semibold, color: colors.slate[700] },
  modeTextActive: { color: colors.white },
  textArea: {
    minHeight: 220, backgroundColor: colors.white, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.slate[200],
    padding: spacing.md, fontSize: typography.fontSize.base, color: colors.slate[900],
  },
  input: {
    backgroundColor: colors.white, borderRadius: borderRadius.lg, borderWidth: 1, borderColor: colors.slate[200],
    paddingHorizontal: spacing.md, paddingVertical: spacing.md, fontSize: typography.fontSize.base, color: colors.slate[900],
  },
  thumbs: { gap: spacing.sm, paddingBottom: spacing.md },
  thumb: { width: 72, height: 128, borderRadius: borderRadius.md, overflow: 'hidden', backgroundColor: colors.slate[200] },
  thumbImage: { width: '100%', height: '100%' },
  thumbRemove: { position: 'absolute', top: 4, right: 4, width: 20, height: 20, borderRadius: 10, backgroundColor: 'rgba(15,23,42,0.7)', alignItems: 'center', justifyContent: 'center' },
  thumbIndex: { position: 'absolute', bottom: 4, left: 6, color: colors.white, fontSize: typography.fontSize.xs, fontWeight: typography.fontWeight.bold },
  hint: { fontSize: typography.fontSize.xs, color: colors.slate[500], marginTop: spacing.sm },
  error: { color: colors.error[700], fontSize: typography.fontSize.sm, marginTop: spacing.md },
  quota: { textAlign: 'center', fontSize: typography.fontSize.sm, color: colors.slate[500], marginTop: spacing.md },
  privacy: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start', backgroundColor: colors.primary[50], padding: spacing.md, borderRadius: borderRadius.lg, marginTop: spacing.xl },
  privacyText: { flex: 1, fontSize: typography.fontSize.sm, color: colors.primary[800], lineHeight: 20 },
  disclaimer: { fontSize: typography.fontSize.xs, color: colors.slate[500], textAlign: 'center', marginTop: spacing.lg },
});
