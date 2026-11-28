import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import {
  Settings as SettingsIcon,
  User,
  Mail,
  CreditCard,
  LogOut,
  ChevronRight,
  Shield,
  Bell,
  HelpCircle,
  Activity,
  Smartphone,
  LifeBuoy,
  FileText,
  Users,
  Building2,
} from 'lucide-react-native';
import { useAuthStore } from '../../src/store/authStore';
import { getUserProfile } from '../../src/lib/auth';
import { getSharedStatus, listSharedVaultItems } from '../../src/lib/businessSharedApi';
import { BUSINESS_FEATURES_ENABLED } from '../../src/lib/config';
import { useSubscription } from '../../src/hooks/useSubscription';
import Card from '../../src/components/ui/Card';
import Badge from '../../src/components/ui/Badge';
import Button from '../../src/components/ui/Button';
import GradientIcon from '../../src/components/ui/GradientIcon';
import LoadingSpinner from '../../src/components/ui/LoadingSpinner';
import { colors } from '../../src/theme/colors';
import { typography } from '../../src/theme/typography';
import { spacing, borderRadius } from '../../src/theme/spacing';
import { usePaymentsOn } from '../../src/lib/appConfig';
import { planDisplayName } from '../../src/lib/planNames';

const MENU_ITEMS = [
  {
    icon: User,
    iconColor: colors.primary[600],
    iconBg: colors.primary[50],
    label: 'Edit Profile',
    subtitle: 'Name, email, bio',
    route: '/settings/profile' as const,
  },
  {
    icon: Shield,
    iconColor: colors.error[600],
    iconBg: colors.error[50],
    label: 'Security',
    subtitle: 'Password, biometrics, account',
    route: '/settings/security' as const,
  },
  {
    icon: Smartphone,
    iconColor: colors.primary[600],
    iconBg: colors.primary[50],
    label: 'Devices',
    subtitle: 'Manage connected devices',
    route: '/settings/devices' as const,
  },
  {
    icon: Bell,
    iconColor: colors.info[600],
    iconBg: colors.info[50],
    label: 'Notifications',
    subtitle: 'Email preferences',
    route: '/settings/preferences' as const,
  },
  {
    icon: CreditCard,
    iconColor: colors.warning[600],
    iconBg: colors.warning[50],
    label: 'Billing',
    subtitle: 'Subscription & payments',
    route: '/billing' as const,
  },
  {
    icon: Users,
    iconColor: colors.primary[600],
    iconBg: colors.primary[50],
    label: 'Family',
    subtitle: 'Members & shared plan',
    route: '/settings/family' as const,
  },
  {
    icon: LifeBuoy,
    iconColor: colors.info[600],
    iconBg: colors.info[50],
    label: 'Support',
    subtitle: 'Raise & track tickets',
    route: '/settings/support' as const,
  },
  {
    icon: HelpCircle,
    iconColor: colors.primary[600],
    iconBg: colors.teal[50],
    label: 'Help Center',
    subtitle: 'FAQs & support',
    route: '/help' as const,
  },
  {
    icon: Activity,
    iconColor: colors.slate[600],
    iconBg: colors.slate[100],
    label: 'System Status',
    subtitle: 'Service health',
    route: '/status' as const,
  },
];

// "From your firms" — shown only when the user is on a firm's client roster (like consumer web).
const FIRM_MENU_ITEM = {
  icon: Building2,
  iconColor: colors.primary[600],
  iconBg: colors.primary[50],
  label: 'From your firms',
  subtitle: 'Documents, requests & signatures',
  route: '/firm-hub' as const,
};

export default function SettingsScreen() {
  const { user, signOut } = useAuthStore();
  const { subscription, loading: subLoading } = useSubscription();
  const [displayName, setDisplayName] = useState<string | null>(null);
  const [isFirmClient, setIsFirmClient] = useState(false);

  useEffect(() => {
    getUserProfile().then((profile) => {
      if (profile?.display_name) setDisplayName(profile.display_name);
    }).catch(() => {});
  }, []);

  // Gate the "From your firms" entry on client-roster membership — hidden otherwise, matching web.
  useEffect(() => {
    if (!BUSINESS_FEATURES_ENABLED) return;
    // Shown to a firm's clients AND to anyone a firm shared a folder or file with (they may not be a client).
    Promise.all([
      getSharedStatus().then((st) => st.isClient).catch(() => false),
      listSharedVaultItems().then((p) => p.total > 0).catch(() => false),
    ]).then(([client, shared]) => setIsFirmClient(client || shared));
  }, []);

  const paymentsAreOn = usePaymentsOn();
  // While payments are off, the billing row leads to Plans, so it says so.
  const plansItems = paymentsAreOn ? MENU_ITEMS : MENU_ITEMS.map((item) => (item.route === '/billing' ? { ...item, label: 'Plan', subtitle: 'Starter and Premium' } : item));
  const menuItems = isFirmClient ? [FIRM_MENU_ITEM, ...plansItems] : plansItems;

  const handleSignOut = async () => {
    await signOut();
    router.replace('/(auth)/login');
  };

  const PLAN_NAMES: Record<string, string> = { free: 'Free', starter: 'Starter', pro: 'Pro', family: 'Family' };
  const PLAN_VARIANTS: Record<string, 'primary' | 'info' | 'default'> = { pro: 'primary', family: 'primary', starter: 'info', free: 'default' };
  const planName = paymentsAreOn ? PLAN_NAMES[subscription?.plan ?? 'free'] ?? 'Free' : planDisplayName(subscription?.plan, false);
  const planVariant = PLAN_VARIANTS[subscription?.plan ?? 'free'] ?? 'default';

  if (subLoading) return <LoadingSpinner fullScreen />;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {/* Header */}
        <View style={styles.header}>
          <GradientIcon size={44}>
            <SettingsIcon size={22} color={colors.white} strokeWidth={1.8} />
          </GradientIcon>
          <View>
            <Text style={styles.pageTitle}>Settings</Text>
            <Text style={styles.pageSubtitle}>Manage your account</Text>
          </View>
        </View>

        {/* Profile card */}
        <Card>
          <View style={styles.profileSection}>
            <LinearGradient
              colors={[...colors.gradient.primaryLight]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={styles.avatar}
            >
              <User size={28} color={colors.primary[600]} strokeWidth={1.5} />
            </LinearGradient>
            <View style={styles.profileInfo}>
              <Text style={styles.displayName}>
                {displayName || user?.display_name || user?.user_metadata?.display_name || user?.email?.split('@')[0] || 'DocuIntelli User'}
              </Text>
              <View style={styles.emailRow}>
                <Mail size={13} color={colors.slate[400]} strokeWidth={1.8} />
                <Text style={styles.email}>{user?.email ?? '—'}</Text>
              </View>
            </View>
            <Badge label={planName} variant={planVariant} />
          </View>
        </Card>

        {/* Menu items */}
        <Card padded={false}>
          {menuItems.map((item, index) => (
            <React.Fragment key={item.route}>
              {index > 0 && <View style={styles.divider} />}
              <TouchableOpacity
                style={styles.menuItem}
                // `/firm-hub` isn't in the stale generated route types yet (as with firm-sign in deepLinking.ts) — cast.
                onPress={() => router.push(item.route as any)}
                activeOpacity={0.6}
              >
                <View style={[styles.menuIconWrap, { backgroundColor: item.iconBg }]}>
                  <item.icon size={18} color={item.iconColor} strokeWidth={1.8} />
                </View>
                <View style={styles.menuContent}>
                  <Text style={styles.menuLabel}>{item.label}</Text>
                  <Text style={styles.menuSubtitle}>{item.subtitle}</Text>
                </View>
                <ChevronRight size={18} color={colors.slate[400]} strokeWidth={1.8} />
              </TouchableOpacity>
            </React.Fragment>
          ))}
        </Card>

        {/* Sign Out */}
        <Button
          title="Sign Out"
          onPress={handleSignOut}
          variant="outline"
          size="lg"
          icon={<LogOut size={18} color={colors.slate[600]} strokeWidth={1.8} />}
          fullWidth
        />

        {/* Legal */}
        <Card padded={false}>
          {[
            { label: 'Privacy Policy', page: 'privacy' },
            { label: 'Terms of Service', page: 'terms' },
            { label: 'Cookie Policy', page: 'cookies' },
            { label: 'FAQ', page: 'faq' },
          ].map((item, index) => (
            <React.Fragment key={item.page}>
              {index > 0 && <View style={styles.divider} />}
              <TouchableOpacity
                style={styles.menuItem}
                onPress={() => router.push({ pathname: '/legal', params: { page: item.page } })}
                activeOpacity={0.6}
              >
                <View style={[styles.menuIconWrap, { backgroundColor: colors.slate[100] }]}>
                  <FileText size={18} color={colors.slate[500]} strokeWidth={1.8} />
                </View>
                <View style={styles.menuContent}>
                  <Text style={styles.menuLabel}>{item.label}</Text>
                </View>
                <ChevronRight size={18} color={colors.slate[400]} strokeWidth={1.8} />
              </TouchableOpacity>
            </React.Fragment>
          ))}
        </Card>

        {/* App info */}
        <View style={styles.appInfo}>
          <Text style={styles.appVersion}>DocuIntelli AI v1.0.0 (Beta)</Text>
          <Text style={styles.appCopy}>Powered by Okestra AI Labs</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.slate[50] },
  scroll: { padding: spacing.lg, gap: spacing.lg, paddingBottom: spacing.xl },

  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  pageTitle: { fontSize: typography.fontSize['2xl'], fontWeight: typography.fontWeight.bold, color: colors.slate[900] },
  pageSubtitle: { fontSize: typography.fontSize.sm, color: colors.slate[500], marginTop: 2 },

  // Profile
  profileSection: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  avatar: {
    width: 56, height: 56, borderRadius: 28,
    alignItems: 'center', justifyContent: 'center',
  },
  profileInfo: { flex: 1 },
  displayName: { fontSize: typography.fontSize.base, fontWeight: typography.fontWeight.semibold, color: colors.slate[900] },
  emailRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  email: { fontSize: typography.fontSize.sm, color: colors.slate[500] },

  // Menu
  menuItem: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    paddingHorizontal: spacing.lg, paddingVertical: 14,
  },
  menuIconWrap: {
    width: 36, height: 36, borderRadius: borderRadius.lg,
    alignItems: 'center', justifyContent: 'center',
  },
  menuContent: { flex: 1 },
  menuLabel: { fontSize: typography.fontSize.base, fontWeight: typography.fontWeight.medium, color: colors.slate[900] },
  menuSubtitle: { fontSize: typography.fontSize.xs, color: colors.slate[500], marginTop: 1 },
  divider: { height: 1, backgroundColor: colors.slate[100], marginHorizontal: spacing.lg },

  // App info
  appInfo: { alignItems: 'center', paddingTop: spacing.md },
  appVersion: { fontSize: typography.fontSize.xs, color: colors.slate[400] },
  appCopy: { fontSize: typography.fontSize.xs, color: colors.slate[400], marginTop: 2 },
});
