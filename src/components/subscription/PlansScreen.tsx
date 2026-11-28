import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack } from 'expo-router';
import { Check, CheckSquare, Mail, Sparkles, Square } from 'lucide-react-native';
import KeyboardScrollView from '../ui/KeyboardScrollView';
import Button from '../ui/Button';
import Input from '../ui/Input';
import StorageBar from '../StorageBar';
import { useFreePlan } from '../../lib/freePlan';
import { useAuthStore } from '../../store/authStore';
import { colors } from '../../theme/colors';
import { spacing, borderRadius } from '../../theme/spacing';
import { typography } from '../../theme/typography';
import {
  PREMIUM_FEATURES,
  getMyUpgradeRequest,
  sendUpgradeRequest,
  UpgradeRequestFailure,
  type PremiumFeature,
  type UpgradeRequestSummary,
} from '../../lib/upgradeRequestsApi';

const MESSAGE_LIMIT = 2000;
const isOpen = (request: UpgradeRequestSummary | null) => request?.status === 'new' || request?.status === 'contacted';
const formatDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

// Shown instead of billing while payments are off: Starter is free, and Premium starts with a contact form.
export default function PlansScreen({ currentPlan }: { currentPlan?: string }) {
  const facts = useFreePlan();
  // Read straight from the store: useAuth subscribes to auth events on every mount.
  const user = useAuthStore((state) => state.user);
  const onPremium = currentPlan === 'pro' || currentPlan === 'family';
  const [request, setRequest] = useState<UpgradeRequestSummary | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    if (onPremium) return;
    let active = true;
    getMyUpgradeRequest().then((latest) => { if (active) setRequest(latest); }).catch(() => {});
    return () => { active = false; };
  }, [onPremium]);

  const esign = facts.esignPerMonth > 0
    ? `${facts.esignPerMonth} e-signature request${facts.esignPerMonth === 1 ? '' : 's'} a month`
    : 'E-signatures';
  // The Starter features are switched on by the storage-based plan setting, so they're only listed with it on.
  const starterFeatures = facts.storageBased ? [
    `${facts.storageLimitMB} MB of storage for your files`,
    `${facts.aiQuestions} AI questions a day`,
    esign,
    'Search and chat across all your documents',
    'Import from a web link, Google Drive and Dropbox',
    'Scans read automatically, and tags added for you',
    'Life events and emergency access',
    'Email reminders and the weekly audit',
  ] : [
    `${facts.aiQuestions} AI questions a day`,
    'Upload, store and chat with your documents',
    'Reminders before documents expire',
  ];

  return (
    <>
      <Stack.Screen options={{ title: 'Plans', headerShown: true }} />
      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <KeyboardScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={styles.intro}>DocuIntelli is free for now. Premium is not sold yet: tell us what you need and we will get back to you.</Text>

          <View style={styles.card} accessibilityLabel="Starter plan">
            <View style={styles.cardHeader}>
              <Sparkles size={20} color={colors.primary[600]} />
              <Text style={styles.cardTitle}>Starter</Text>
              {!onPremium && <Text style={[styles.badge, styles.starterBadge]}>Your plan</Text>}
            </View>
            <Text style={styles.price}>Free</Text>
            {starterFeatures.map((text) => <Feature key={text} text={text} color={colors.primary[600]} />)}
            {!onPremium && <View style={styles.meter}><StorageBar /></View>}
          </View>

          <View style={[styles.card, styles.premiumCard]} accessibilityLabel="Premium plan">
            <View style={styles.cardHeader}>
              <Text style={styles.cardTitle}>Premium</Text>
              {onPremium && <Text style={[styles.badge, styles.premiumBadge]}>Your plan</Text>}
            </View>
            <Text style={styles.muted}>Everything in Starter, plus:</Text>
            {PREMIUM_FEATURES.map((f) => <Feature key={f.id} text={f.label} color={colors.warning[600]} />)}
            {!onPremium && (
              sent ? <Text style={styles.notice} accessibilityRole="text">Thanks. We’ll get back to you by email.</Text>
                : isOpen(request) ? <Text style={styles.notice}>We have your request from {formatDate(request!.created_at)}. We’ll get back to you by email.</Text>
                  : !formOpen && <Button title="Contact us" onPress={() => setFormOpen(true)} icon={<Mail size={16} color={colors.white} />} fullWidth style={styles.contact} />
            )}
          </View>

          {formOpen && !sent && !isOpen(request) && (
            <RequestForm
              defaultEmail={user?.email ?? ''}
              defaultName={(user as { user_metadata?: { display_name?: string } } | null)?.user_metadata?.display_name ?? ''}
              onCancel={() => setFormOpen(false)}
              onSent={(next) => { setRequest(next); setSent(true); setFormOpen(false); }}
              onAlreadyOpen={(open) => { setRequest(open); setFormOpen(false); }}
            />
          )}
        </KeyboardScrollView>
      </SafeAreaView>
    </>
  );
}

function Feature({ text, color }: { text: string; color: string }) {
  return (
    <View style={styles.feature}>
      <Check size={16} color={color} />
      <Text style={styles.featureText}>{text}</Text>
    </View>
  );
}

export function RequestForm({ defaultEmail, defaultName, onCancel, onSent, onAlreadyOpen }: {
  defaultEmail: string;
  defaultName: string;
  onCancel: () => void;
  onSent: (request: UpgradeRequestSummary) => void;
  onAlreadyOpen: (request: UpgradeRequestSummary) => void;
}) {
  const [name, setName] = useState(defaultName);
  const [email, setEmail] = useState(defaultEmail);
  const [phone, setPhone] = useState('');
  const [features, setFeatures] = useState<PremiumFeature[]>([]);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = (id: PremiumFeature) => setFeatures((now) => (now.includes(id) ? now.filter((f) => f !== id) : [...now, id]));

  const submit = async () => {
    if (sending) return;
    setError(null);
    if (!name.trim() || !email.trim()) {
      setError('Enter your name and email.');
      return;
    }
    if (features.length === 0 && !message.trim()) {
      setError('Choose at least one feature or write a message.');
      return;
    }
    setSending(true);
    try {
      onSent(await sendUpgradeRequest({ name, email, phone, features, message }));
    } catch (err) {
      if (err instanceof UpgradeRequestFailure && err.code === 'REQUEST_ALREADY_OPEN' && err.request) {
        onAlreadyOpen(err.request);
        return;
      }
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setSending(false);
    }
  };

  return (
    <View style={styles.card} accessibilityLabel="Ask about Premium">
      <Text style={styles.cardTitle}>Ask about Premium</Text>
      <Input label="Name" value={name} onChangeText={setName} maxLength={100} autoComplete="name" />
      <Input label="Email" value={email} onChangeText={setEmail} maxLength={254} keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
      <Input label="Phone (optional, with country code)" value={phone} onChangeText={setPhone} maxLength={40} keyboardType="phone-pad" placeholder="+1 415 555 2671" />
      <Text style={styles.label}>What would you like?</Text>
      {PREMIUM_FEATURES.map((f) => {
        const checked = features.includes(f.id);
        return (
          <Pressable key={f.id} onPress={() => toggle(f.id)} accessibilityRole="checkbox" accessibilityState={{ checked }} accessibilityLabel={f.label} style={styles.check}>
            {checked ? <CheckSquare size={20} color={colors.primary[600]} /> : <Square size={20} color={colors.slate[400]} />}
            <Text style={styles.featureText}>{f.label}</Text>
          </Pressable>
        );
      })}
      <Input label="Message" value={message} onChangeText={(t) => setMessage(t.slice(0, MESSAGE_LIMIT))} multiline numberOfLines={4} style={styles.message} />
      <Text style={styles.counter}>{message.length} / {MESSAGE_LIMIT}</Text>
      {error && <Text style={styles.error} accessibilityRole="alert">{error}</Text>}
      <View style={styles.actions}>
        <Button title={sending ? 'Sending…' : 'Send'} onPress={submit} loading={sending} disabled={sending} style={styles.send} />
        <Button title="Cancel" onPress={onCancel} variant="ghost" />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.slate[50] },
  content: { padding: spacing.lg, gap: spacing.lg },
  intro: { fontSize: typography.fontSize.sm, color: colors.slate[600] },
  card: { backgroundColor: colors.white, borderRadius: borderRadius.xl, borderWidth: 1, borderColor: colors.slate[200], padding: spacing.lg, gap: spacing.sm },
  premiumCard: { borderColor: colors.warning[200], backgroundColor: colors.warning[50] },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  cardTitle: { fontSize: typography.fontSize.lg, fontWeight: typography.fontWeight.bold, color: colors.slate[900] },
  badge: { marginLeft: 'auto', fontSize: typography.fontSize.xs, fontWeight: typography.fontWeight.semibold, paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: 999, overflow: 'hidden' },
  starterBadge: { backgroundColor: colors.primary[100], color: colors.primary[800] },
  premiumBadge: { backgroundColor: colors.warning[100], color: colors.warning[800] },
  price: { fontSize: typography.fontSize['2xl'], fontWeight: typography.fontWeight.bold, color: colors.slate[900] },
  muted: { fontSize: typography.fontSize.sm, color: colors.slate[600] },
  feature: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' },
  featureText: { flex: 1, fontSize: typography.fontSize.sm, color: colors.slate[700] },
  meter: { marginTop: spacing.sm },
  contact: { marginTop: spacing.md },
  notice: { marginTop: spacing.md, padding: spacing.md, borderRadius: borderRadius.lg, backgroundColor: colors.primary[50], color: colors.primary[800], fontSize: typography.fontSize.sm },
  label: { marginTop: spacing.sm, fontSize: typography.fontSize.sm, fontWeight: typography.fontWeight.medium, color: colors.slate[700] },
  check: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xs },
  message: { minHeight: 96, textAlignVertical: 'top' },
  counter: { alignSelf: 'flex-end', fontSize: typography.fontSize.xs, color: colors.slate[500] },
  error: { color: colors.error[700], fontSize: typography.fontSize.sm },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  send: { flex: 1 },
});
