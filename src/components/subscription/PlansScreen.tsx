import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Stack } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Check, CheckSquare, Sparkles, Square } from 'lucide-react-native';
import KeyboardScrollView from '../ui/KeyboardScrollView';
import Button from '../ui/Button';
import Input from '../ui/Input';
import StorageBar from '../StorageBar';
import { useFreePlan } from '../../lib/freePlan';
import { DEFAULT_FAMILY_SEATS, useAppConfig } from '../../lib/appConfig';
import { PLAN_LIMITS } from '../../lib/planLimits';
import { useAuthStore } from '../../store/authStore';
import { colors } from '../../theme/colors';
import { spacing, borderRadius } from '../../theme/spacing';
import { typography } from '../../theme/typography';
import {
  PREMIUM_FEATURES,
  premiumCardLines,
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
  const seats = useAppConfig()?.familySeats ?? DEFAULT_FAMILY_SEATS;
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

          <View style={[styles.card, !onPremium && styles.cardCurrent]} accessibilityLabel="Starter plan">
            <View style={styles.headRow}>
              <LinearGradient colors={[...colors.gradient.primary]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.iconTile}>
                <Sparkles size={20} color={colors.white} />
              </LinearGradient>
              <View style={styles.headText}>
                <Text style={styles.planName}>Starter</Text>
                <Text style={styles.planTag}>Everything you need to keep your documents in order</Text>
              </View>
              {!onPremium && <View style={styles.pill}><Text style={styles.pillText}>Your plan</Text></View>}
            </View>
            <View style={styles.priceRow}>
              <Text style={styles.priceBig}>Free</Text>
              <Text style={styles.priceNote}>no card needed</Text>
            </View>
            <View style={styles.divider} />
            <View style={styles.featureList}>
              {starterFeatures.map((text) => <Feature key={text} text={text} tone="starter" />)}
            </View>
            {!onPremium && <View style={styles.meterPanel}><StorageBar /></View>}
          </View>

          <View style={[styles.card, styles.premiumCard]} accessibilityLabel="Premium plan">
            <LinearGradient colors={['#0f766e', '#065f46']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.premiumBand}>
              <View style={styles.headRow}>
                <View style={styles.headText}>
                  <Text style={styles.premiumName}>Premium</Text>
                  <Text style={styles.premiumTag}>For people who need more room and more help</Text>
                </View>
                <View style={styles.bandPill}><Text style={styles.bandPillText}>{onPremium ? 'Your plan' : 'Not sold yet'}</Text></View>
              </View>
            </LinearGradient>
            <View style={styles.premiumBody}>
              <Text style={styles.plusLine}>Everything in Starter, plus</Text>
              <View style={styles.featureList}>
                {premiumCardLines(seats, PLAN_LIMITS.pro.devices, PLAN_LIMITS.family.devices).map((line) => <Feature key={line} text={line} tone="premium" />)}
              </View>
              {!onPremium && (
                sent ? <Text style={styles.notice}>Thanks. We’ll get back to you by email.</Text>
                  : isOpen(request) ? <Text style={styles.notice}>We have your request from {formatDate(request!.created_at)}. We’ll get back to you by email.</Text>
                    : !formOpen && (
                      <View style={styles.cta}>
                        <Button title="Get Premium" onPress={() => setFormOpen(true)} icon={<Sparkles size={16} color={colors.white} />} fullWidth />
                        <Text style={styles.ctaNote}>No payment needed. We’ll reply by email.</Text>
                      </View>
                    )
              )}
            </View>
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

function Feature({ text, tone }: { text: string; tone: 'starter' | 'premium' }) {
  const premium = tone === 'premium';
  return (
    <View style={styles.feature}>
      <View style={[styles.tick, premium ? styles.tickPremium : styles.tickStarter]}>
        <Check size={12} color={premium ? colors.teal[700] : colors.primary[700]} strokeWidth={3} />
      </View>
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
  intro: { fontSize: typography.fontSize.sm, color: colors.slate[600], lineHeight: 20 },
  card: {
    backgroundColor: colors.white, borderRadius: borderRadius['2xl'], borderWidth: 1, borderColor: colors.slate[200], padding: spacing.xl, gap: spacing.md,
    shadowColor: colors.black, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.06, shadowRadius: 12, elevation: 2,
  },
  cardCurrent: { borderColor: colors.primary[300], borderWidth: 1.5 },
  premiumCard: { padding: 0, overflow: 'hidden', borderColor: colors.teal[200] },
  headRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
  headText: { flex: 1, gap: 2 },
  iconTile: { width: 40, height: 40, borderRadius: borderRadius.lg, alignItems: 'center', justifyContent: 'center' },
  planName: { fontSize: typography.fontSize.xl, fontWeight: typography.fontWeight.bold, color: colors.slate[900] },
  planTag: { fontSize: typography.fontSize.sm, color: colors.slate[500], lineHeight: 19 },
  pill: { backgroundColor: colors.primary[50], borderWidth: 1, borderColor: colors.primary[200], paddingHorizontal: spacing.sm, paddingVertical: 3, borderRadius: 999 },
  pillText: { fontSize: typography.fontSize.xs, fontWeight: typography.fontWeight.semibold, color: colors.primary[700] },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm },
  priceBig: { fontSize: typography.fontSize['3xl'], fontWeight: typography.fontWeight.bold, color: colors.slate[900] },
  priceNote: { fontSize: typography.fontSize.sm, color: colors.slate[500] },
  divider: { height: 1, backgroundColor: colors.slate[100] },
  featureList: { gap: spacing.sm + 2 },
  feature: { flexDirection: 'row', gap: spacing.sm + 2, alignItems: 'flex-start' },
  tick: { width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  tickStarter: { backgroundColor: colors.primary[100] },
  tickPremium: { backgroundColor: colors.teal[100] },
  featureText: { flex: 1, fontSize: typography.fontSize.sm + 1, color: colors.slate[700], lineHeight: 21 },
  meterPanel: { marginTop: spacing.xs, padding: spacing.md, borderRadius: borderRadius.lg, backgroundColor: colors.slate[50] },
  premiumBand: { padding: spacing.xl },
  premiumName: { fontSize: typography.fontSize.xl, fontWeight: typography.fontWeight.bold, color: colors.white },
  premiumTag: { fontSize: typography.fontSize.sm, color: 'rgba(255,255,255,0.85)', lineHeight: 19 },
  bandPill: { backgroundColor: 'rgba(255,255,255,0.18)', paddingHorizontal: spacing.sm, paddingVertical: 3, borderRadius: 999 },
  bandPillText: { fontSize: typography.fontSize.xs, fontWeight: typography.fontWeight.semibold, color: colors.white },
  premiumBody: { padding: spacing.xl, gap: spacing.md },
  plusLine: { fontSize: typography.fontSize.xs, fontWeight: typography.fontWeight.semibold, color: colors.slate[500], textTransform: 'uppercase', letterSpacing: 0.6 },
  cta: { marginTop: spacing.sm, gap: spacing.sm },
  ctaNote: { fontSize: typography.fontSize.xs, color: colors.slate[500], textAlign: 'center' },
  notice: { marginTop: spacing.sm, padding: spacing.md, borderRadius: borderRadius.lg, backgroundColor: colors.primary[50], color: colors.primary[800], fontSize: typography.fontSize.sm },
  cardTitle: { fontSize: typography.fontSize.lg, fontWeight: typography.fontWeight.bold, color: colors.slate[900] },
  label: { marginTop: spacing.sm, fontSize: typography.fontSize.sm, fontWeight: typography.fontWeight.medium, color: colors.slate[700] },
  check: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xs },
  message: { minHeight: 96, textAlignVertical: 'top' },
  counter: { alignSelf: 'flex-end', fontSize: typography.fontSize.xs, color: colors.slate[500] },
  error: { color: colors.error[700], fontSize: typography.fontSize.sm },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  send: { flex: 1 },
});
