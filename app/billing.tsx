import StorageBar from '../src/components/StorageBar';
import { freePlanFeatures, isStorageBased, useFreePlan, useStorage } from '../src/lib/freePlan';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  RefreshControl,
  Platform,
  Modal,
  ActivityIndicator,
  TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Stack, router } from 'expo-router';
import {
  Shield,
  Zap,
  Crown,
  Users,
  AlertTriangle,
  CreditCard,
  FileText,
  MessageSquare,
  Upload,
  Receipt,
  ExternalLink,
  Info,
  X,
  Ticket,
  CheckCircle,
  XCircle,
} from 'lucide-react-native';
import InAppBrowser from '../src/components/ui/InAppBrowser';
import { useSubscription } from '../src/hooks/useSubscription';
import { useAppConfig, useAppConfigSettled, usePaymentsOn } from '../src/lib/appConfig';
import { paysForPlan } from '../src/lib/planNames';
import PlansScreen from '../src/components/subscription/PlansScreen';
import Card from '../src/components/ui/Card';
import Button from '../src/components/ui/Button';
import Badge from '../src/components/ui/Badge';
import LoadingSpinner from '../src/components/ui/LoadingSpinner';
import GradientIcon from '../src/components/ui/GradientIcon';
import PlanCard from '../src/components/subscription/PlanCard';
import UsageBar from '../src/components/subscription/UsageBar';
import ConfirmModal from '../src/components/subscription/ConfirmModal';
import {
  cancelSubscription,
  reactivateSubscription,
  upgradeSubscription,
  previewUpgrade,
  downgradeSubscription,
  createCheckoutSession,
  getCustomerPortalUrl,
  getBillingData,
  validateCoupon,
  redeemCoupon,
  type CouponInfo,
} from '../src/lib/subscriptionApi';
import { useToast } from '../src/contexts/ToastContext';
import { API_BASE } from '../src/lib/config';
import { fetchPlanPrices } from '../src/lib/api';
import {
  isNativeIAP,
  getOfferings,
  purchaseByPackageId,
  restorePurchases,
  getManageSubscriptionsUrl,
  type PackageId,
} from '../src/lib/iapService';
import { syncFromRevenueCat } from '../src/lib/subscriptionApi';
import { PLANS, yearlySavingLabel, PLAN_LIMITS, tokensText, devicesText, isUnlimitedTokens } from '../src/lib/planLimits';
import * as Linking from 'expo-linking';
import { colors } from '../src/theme/colors';
import { typography } from '../src/theme/typography';
import { spacing, borderRadius } from '../src/theme/spacing';
import ScrollView from '../src/components/ui/KeyboardScrollView';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

type TabId = 'subscription' | 'payment' | 'transactions' | 'usage';
type TransactionSubTab = 'invoices' | 'payments';

const TABS: { id: TabId; label: string }[] = isNativeIAP
  ? [
      { id: 'subscription', label: 'Subscription' },
      { id: 'usage', label: 'Usage' },
    ]
  : [
      { id: 'subscription', label: 'Subscription' },
      { id: 'payment', label: 'Payment' },
      { id: 'transactions', label: 'Transactions' },
      { id: 'usage', label: 'Usage' },
    ];

function formatPrice(amount: number): string {
  return amount % 1 === 0 ? `$${amount}` : `$${amount.toFixed(2)}`;
}

function buildPlans(
  starterPrice: string,
  proPrice: string,
  familyPrice: string,
  billingCycle: 'monthly' | 'yearly',
) {
  const isYearly = billingCycle === 'yearly';
  return [
    {
      id: 'free' as const,
      name: 'Free',
      price: '$0',
      period: '/month',
      features: [
        `${PLAN_LIMITS.free.documents} documents`,
        `${PLAN_LIMITS.free.monthlyUploads} uploads/month`,
        `${tokensText(PLAN_LIMITS.free.aiTokens)} AI tokens/month`,
        devicesText(PLAN_LIMITS.free.devices),
        'File upload only (no images)',
        'Standard LLM queue',
      ],
    },
    {
      id: 'starter' as const,
      name: 'Starter',
      price: starterPrice,
      period: isYearly ? '/year' : '/month',
      features: [
        `${PLAN_LIMITS.starter.documents} documents`,
        `${PLAN_LIMITS.starter.monthlyUploads} uploads/month`,
        `${tokensText(PLAN_LIMITS.starter.aiTokens)} AI tokens/month`,
        devicesText(PLAN_LIMITS.starter.devices),
        'File + URL ingestion',
        'OCR for images',
        'Auto tags',
        'E-Signatures (5/mo, 3 signers)',
        'Life Events (3 active)',
        'Weekly Audit',
        'Email notifications',
        ...(isYearly ? ['Save vs monthly'] : []),
      ],
    },
    {
      id: 'pro' as const,
      name: 'Pro',
      price: proPrice,
      period: isYearly ? '/year' : '/month',
      features: [
        `${PLAN_LIMITS.pro.documents} documents`,
        `${PLAN_LIMITS.pro.monthlyUploads} uploads/month`,
        `${tokensText(PLAN_LIMITS.pro.aiTokens)} AI tokens/month`,
        devicesText(PLAN_LIMITS.pro.devices),
        'Priority LLM queue',
        'E-Signatures (20/mo, 10 signers)',
        'Life Events (unlimited + AI)',
        'Emergency Access',
        'Financial Insights & StockPulse',
        'Document Health',
        'Global Search',
        'Action Agent (coming soon) & Cloud Import',
        'Priority support',
        ...(isYearly ? ['Save vs monthly'] : []),
      ],
    },
    {
      id: 'family' as const,
      name: 'Family',
      price: familyPrice,
      period: isYearly ? '/year' : '/month',
      features: [
        `${PLAN_LIMITS.family.documents} documents`,
        `${PLAN_LIMITS.family.monthlyUploads} uploads/month`,
        `${tokensText(PLAN_LIMITS.family.aiTokens)} AI tokens/month`,
        devicesText(PLAN_LIMITS.family.devices),
        'Everything in Pro',
        'E-Signatures (50/mo, 10 signers)',
        'Life Events (unlimited + AI)',
        'Emergency Access',
        'Financial Insights & StockPulse',
        'Action Agent (coming soon)',
        'Priority support',
        ...(isYearly ? ['Save vs monthly'] : []),
      ],
    },
  ];
}

const PLAN_RANK: Record<string, number> = { free: 0, starter: 1, pro: 2, family: 3 };

const PLAN_ICON: Record<string, React.ReactNode> = {
  free: <Shield size={24} color={colors.white} strokeWidth={2} />,
  starter: <Zap size={24} color={colors.white} strokeWidth={2} />,
  pro: <Crown size={24} color={colors.white} strokeWidth={2} />,
  family: <Users size={24} color={colors.white} strokeWidth={2} />,
};

const STATUS_BADGE_VARIANT: Record<string, 'success' | 'warning' | 'error' | 'info' | 'default'> = {
  active: 'success',
  canceling: 'warning',
  canceled: 'error',
  expired: 'error',
  trialing: 'info',
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatDate(dateString: string | null | undefined): string {
  if (!dateString) return '\u2014';
  return new Date(dateString).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function formatCurrency(amountInCents: number): string {
  return `$${(amountInCents / 100).toFixed(2)}`;
}

function capitalize(str: string): string {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

// ---------------------------------------------------------------------------
// Main screen
// ---------------------------------------------------------------------------

// While a super admin has payments off, people who don't pay see Plans; anyone who pays keeps billing.
export default function BillingScreen() {
  const { subscription, loading, error } = useSubscription();
  const paymentsAreOn = usePaymentsOn();
  const configSettled = useAppConfigSettled();
  if ((loading && !subscription) || !configSettled) {
    return (
      <>
        <Stack.Screen options={{ title: 'Billing', headerShown: true }} />
        <LoadingSpinner fullScreen branded />
      </>
    );
  }
  // A failed refresh keeps the last subscription, so only a subscription that never loaded falls back to billing.
  const unknown = !!error && !subscription;
  if (!paymentsAreOn && !unknown && !paysForPlan(subscription)) return <PlansScreen currentPlan={subscription?.plan} />;
  return <PaidBillingScreen />;
}

function PaidBillingScreen() {
  const { subscription, loading, documentCount, refreshSubscription } = useSubscription();
  // While payments are off, payers can manage, restore or cancel, but nothing new is sold.
  const paymentsAreOn = usePaymentsOn();
  const storageBased = isStorageBased(subscription);
  const { storage } = useStorage(storageBased, documentCount);
  const { showToast } = useToast();
  const scrollRef = useRef<React.ElementRef<typeof ScrollView>>(null);

  // Tab state
  const [activeTab, setActiveTab] = useState<TabId>('subscription');
  const [transactionSubTab, setTransactionSubTab] = useState<TransactionSubTab>('invoices');

  // Billing data (payment methods, invoices, transactions)
  const [billingData, setBillingData] = useState<{
    paymentMethods: any[];
    invoices: any[];
    transactions: any[];
  }>({ paymentMethods: [], invoices: [], transactions: [] });
  const [billingLoading, setBillingLoading] = useState(false);

  // Action loading states
  const [actionLoading, setActionLoading] = useState(false);

  // Coupon state
  const [couponCode, setCouponCode] = useState('');
  const [isValidatingCoupon, setIsValidatingCoupon] = useState(false);
  const [isRedeemingCoupon, setIsRedeemingCoupon] = useState(false);
  const [validatedCoupon, setValidatedCoupon] = useState<CouponInfo | null>(null);
  const [couponError, setCouponError] = useState('');

  // Confirm modal state
  const [confirmModal, setConfirmModal] = useState<{
    visible: boolean;
    title: string;
    message: string;
    confirmLabel: string;
    variant: 'primary' | 'danger';
    onConfirm: () => void;
  }>({
    visible: false,
    title: '',
    message: '',
    confirmLabel: 'Confirm',
    variant: 'primary',
    onConfirm: () => {},
  });

  // Billing cycle toggle + dynamic prices
  const [yearlySaving, setYearlySaving] = useState<string | null>(() => yearlySavingLabel(PLANS.map((plan) => plan.price)));
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('monthly');

  // A yearly subscriber opens on yearly prices, so the current plan card shows what they pay.
  const openedOnOwnCycle = useRef(false);
  useEffect(() => {
    if (!subscription || openedOnOwnCycle.current) return;
    openedOnOwnCycle.current = true;
    if (subscription.billing_cycle === 'yearly') setBillingCycle('yearly');
  }, [subscription]);
  const [priceLabels, setPriceLabels] = useState({
    starterMonthly: '$9', proMonthly: '$19', familyMonthly: '$34',
    starterYearly: '$86', proYearly: '$182', familyYearly: '$326',
  });
  const [basePlans, setPlans] = useState(() => buildPlans('$9', '$19', '$34', 'monthly'));
  const freePlan = useFreePlan();
  const liveConfig = useAppConfig();
  const plans = basePlans.map((plan) => (plan.id === 'free' ? { ...plan, features: freePlanFeatures(plan.features, freePlan) } : plan));

  useEffect(() => {
    if (!paymentsAreOn) return;
    if (isNativeIAP) {
      // Native: load localized price strings from RevenueCat (App Store / Play Store).
      // Use product.priceString so the displayed price matches the App Store/Play
      // sheet exactly (correct currency symbol + amount for the user's storefront).
      getOfferings().then((offerings) => {
        const pkgs = offerings.current?.availablePackages ?? [];
        const findPrice = (id: string) => pkgs.find((p) => p.identifier === id)?.product.priceString;
        const sm = findPrice('starter_monthly');
        const pm = findPrice('pro_monthly');
        const fm = findPrice('family_monthly');
        const sy = findPrice('starter_yearly');
        const py = findPrice('pro_yearly');
        const fy = findPrice('family_yearly');
        const amountOf = (id: string) => pkgs.find((p) => p.identifier === id)?.product.price;
        setYearlySaving(yearlySavingLabel([
          { monthly: amountOf('starter_monthly'), yearly: amountOf('starter_yearly') },
          { monthly: amountOf('pro_monthly'), yearly: amountOf('pro_yearly') },
          { monthly: amountOf('family_monthly'), yearly: amountOf('family_yearly') },
        ]));
        if (sm || pm || fm) {
          setPriceLabels((prev) => ({
            starterMonthly: sm ?? prev.starterMonthly,
            proMonthly: pm ?? prev.proMonthly,
            familyMonthly: fm ?? prev.familyMonthly,
            starterYearly: sy ?? prev.starterYearly,
            proYearly: py ?? prev.proYearly,
            familyYearly: fy ?? prev.familyYearly,
          }));
        }
      }).catch(() => {}); // Fall back to hardcoded defaults
    } else {
      // Web: load prices from Stripe API (USD). Always display the live value.
      fetchPlanPrices().then((p) => {
        setYearlySaving(yearlySavingLabel([p.starter, p.pro, p.family]));
        setPriceLabels({
          starterMonthly: formatPrice(p.starter.monthly),
          proMonthly: formatPrice(p.pro.monthly),
          familyMonthly: formatPrice(p.family?.monthly ?? 34),
          starterYearly: formatPrice(p.starter.yearly),
          proYearly: formatPrice(p.pro.yearly),
          familyYearly: formatPrice(p.family?.yearly ?? 326),
        });
      });
    }
  }, [paymentsAreOn]);

  useEffect(() => {
    const isYearly = billingCycle === 'yearly';
    const starter = isYearly ? priceLabels.starterYearly : priceLabels.starterMonthly;
    const pro = isYearly ? priceLabels.proYearly : priceLabels.proMonthly;
    const family = isYearly ? priceLabels.familyYearly : priceLabels.familyMonthly;
    setPlans(buildPlans(starter, pro, family, billingCycle));
  }, [billingCycle, priceLabels, liveConfig]);

  // Refreshing flag for pull-to-refresh
  const [refreshing, setRefreshing] = useState(false);

  // In-app browser state for external URLs (invoices, checkout, portal)
  const [browserUrl, setBrowserUrl] = useState<string | null>(null);
  const [browserTitle, setBrowserTitle] = useState('Invoice');

  // ------------------------------------------------------------------
  // Data loading
  // ------------------------------------------------------------------

  const loadBillingData = useCallback(async () => {
    setBillingLoading(true);
    try {
      const data = await getBillingData();
      setBillingData(data);
    } catch {
      // Tables may not exist yet -- degrade gracefully
      setBillingData({ paymentMethods: [], invoices: [], transactions: [] });
    } finally {
      setBillingLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBillingData();
  }, [loadBillingData]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([refreshSubscription(), loadBillingData()]);
    setRefreshing(false);
  }, [refreshSubscription, loadBillingData]);

  // Web popup overlay state (Stripe SPA pages can't be iframed on web)
  const [popupOverlay, setPopupOverlay] = useState<{ visible: boolean; title: string }>({
    visible: false,
    title: '',
  });
  const popupPollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => { if (popupPollRef.current) clearInterval(popupPollRef.current); };
  }, []);

  const closePopupOverlay = useCallback(async () => {
    if (popupPollRef.current) { clearInterval(popupPollRef.current); popupPollRef.current = null; }
    setPopupOverlay({ visible: false, title: '' });
    await refreshSubscription();
    await loadBillingData();
  }, [refreshSubscription, loadBillingData]);

  // ------------------------------------------------------------------
  // Actions
  // ------------------------------------------------------------------

  // Opens a Stripe SPA (portal/checkout) in a popup on web, or InAppBrowser on native.
  const openStripePopup = (url: string, title: string) => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      const w = 520, h = 700;
      const left = window.screenX + (window.outerWidth - w) / 2;
      const top = window.screenY + (window.outerHeight - h) / 2;
      const popup = window.open(
        url, 'stripe_popup',
        `width=${w},height=${h},left=${left},top=${top},toolbar=no,menubar=no,scrollbars=yes,resizable=yes`,
      );
      setPopupOverlay({ visible: true, title });
      if (popupPollRef.current) clearInterval(popupPollRef.current);
      popupPollRef.current = setInterval(() => {
        if (!popup || popup.closed) closePopupOverlay();
      }, 500);
    } else {
      setBrowserUrl(url);
      setBrowserTitle(title);
    }
  };

  // Opens an invoice — uses PDF URL which embeds natively in iframe/WebView.
  const openInvoice = (invoiceUrl: string, pdfUrl?: string) => {
    // Prefer PDF URL — renders natively in iframe (no X-Frame-Options issue)
    const url = pdfUrl || invoiceUrl;
    if (Platform.OS === 'web' && !pdfUrl) {
      // HTML invoice page can't be iframed on web — fallback to proxy
      setBrowserUrl(`${API_BASE}/api/stripe-proxy?url=${encodeURIComponent(invoiceUrl)}`);
    } else {
      setBrowserUrl(url);
    }
    setBrowserTitle('Invoice');
  };

  const handleCancelSubscription = () => {
    if (isNativeIAP) {
      const platform = Platform.OS === 'ios' ? 'Apple' : 'Google Play';
      setConfirmModal({
        visible: true,
        title: 'Cancel Subscription',
        message: `To cancel your subscription, you need to manage it through your ${platform} account settings. You'll be redirected there now.`,
        confirmLabel: `Open ${platform} Settings`,
        variant: 'primary',
        onConfirm: async () => {
          setConfirmModal((prev) => ({ ...prev, visible: false }));
          Linking.openURL(getManageSubscriptionsUrl());
        },
      });
      return;
    }
    setConfirmModal({
      visible: true,
      title: 'Cancel Subscription',
      message:
        'Your subscription will remain active until the end of the current billing period. After that, you will be downgraded to the Free plan.' + (freePlan.storageBased ? ' Your documents stay.' : '') + ' Are you sure?',
      confirmLabel: 'Cancel Subscription',
      variant: 'danger',
      onConfirm: async () => {
        setActionLoading(true);
        try {
          await cancelSubscription();
          await refreshSubscription();
          await loadBillingData();
          setConfirmModal((prev) => ({ ...prev, visible: false }));
          showToast('Subscription canceled', 'success');
        } catch (err: any) {
          showToast(err.message || 'Failed to cancel subscription', 'error');
        } finally {
          setActionLoading(false);
        }
      },
    });
  };

  const handleReactivate = async () => {
    if (isNativeIAP) {
      Linking.openURL(getManageSubscriptionsUrl());
      return;
    }
    setActionLoading(true);
    try {
      await reactivateSubscription();
      await refreshSubscription();
      await loadBillingData();
      showToast('Subscription reactivated', 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to reactivate subscription', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleCancelDowngrade = async () => {
    if (isNativeIAP) {
      Linking.openURL(getManageSubscriptionsUrl());
      return;
    }
    // Reactivating also clears a pending downgrade
    setActionLoading(true);
    try {
      await reactivateSubscription();
      await refreshSubscription();
      showToast('Downgrade canceled', 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to cancel downgrade', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleSelectPlan = async (planId: string) => {
    if (!subscription || !paymentsAreOn) return;
    const currentRank = PLAN_RANK[subscription.plan] ?? 0;
    const targetRank = PLAN_RANK[planId] ?? 0;

    if (planId === subscription.plan) return;

    // Buying in the store on top of a running card subscription would charge the person twice.
    if (isNativeIAP && subscription.stripe_subscription_id && ['active', 'canceling', 'trialing'].includes(subscription.status)) {
      showToast('Your plan is billed on the web. Change it there so you are not charged twice.', 'error');
      return;
    }

    // Free user selecting a paid plan
    if (subscription.plan === 'free') {
      setActionLoading(true);
      try {
        if (isNativeIAP) {
          // Native: use RevenueCat in-app purchase
          const packageId = `${planId}_${billingCycle}` as PackageId;
          await purchaseByPackageId(packageId);
          await syncFromRevenueCat().catch(() => {});
          await refreshSubscription();
          showToast(`Subscribed to ${capitalize(planId)}!`, 'success');
        } else {
          // Web: use Stripe checkout
          const checkoutUrl = await createCheckoutSession(planId as 'starter' | 'pro' | 'family', billingCycle);
          openStripePopup(checkoutUrl, 'Checkout');
        }
      } catch (err: any) {
        // RevenueCat throws "PURCHASE_CANCELLED" when user cancels — don't show error
        if (err?.userCancelled || err?.code === 'PURCHASE_CANCELLED') return;
        showToast(err.message || 'Failed to start checkout', 'error');
      } finally {
        setActionLoading(false);
      }
      return;
    }

    // Upgrade
    if (targetRank > currentRank) {
      setActionLoading(true);
      try {
        if (isNativeIAP) {
          // Native: purchase the higher-tier package via RevenueCat
          // Apple/Google handles proration automatically within the subscription group
          const packageId = `${planId}_${billingCycle}` as PackageId;
          await purchaseByPackageId(packageId);
          await syncFromRevenueCat().catch(() => {});
          await refreshSubscription();
          showToast(`Upgraded to ${capitalize(planId)}!`, 'success');
        } else {
          // Web: existing Stripe proration preview + upgrade flow
          const preview = await previewUpgrade(planId);
          const proratedText = preview.prorated_amount
            ? `You will be charged a prorated amount of ${formatCurrency(preview.prorated_amount)} (${preview.currency.toUpperCase()}) immediately.`
            : 'Your plan will be upgraded immediately.';

          setActionLoading(false);
          setConfirmModal({
            visible: true,
            title: `Upgrade to ${capitalize(planId)}`,
            message: `${proratedText}\n\nYour new plan features will be available right away.`,
            confirmLabel: 'Upgrade Now',
            variant: 'primary',
            onConfirm: async () => {
              setActionLoading(true);
              try {
                await upgradeSubscription(planId);
                await refreshSubscription();
                await loadBillingData();
                setConfirmModal((prev) => ({ ...prev, visible: false }));
                showToast(`Upgraded to ${capitalize(planId)}!`, 'success');
              } catch (err: any) {
                showToast(err.message || 'Failed to upgrade', 'error');
              } finally {
                setActionLoading(false);
              }
            },
          });
        }
      } catch (err: any) {
        if (err?.userCancelled || err?.code === 'PURCHASE_CANCELLED') return;
        setActionLoading(false);
        showToast(err.message || 'Failed to upgrade', 'error');
      } finally {
        if (isNativeIAP) setActionLoading(false);
      }
      return;
    }

    // Downgrade
    if (isNativeIAP) {
      // Free is not a purchasable product on the App Store / Play Store. To reach
      // Free, the user must cancel auto-renew in their store account; the plan then
      // lapses to Free at the end of the current billing period (picked up on next
      // syncFromRevenueCat). Apple/Google do not allow cancelling programmatically.
      if (planId === 'free') {
        setConfirmModal({
          visible: true,
          title: 'Cancel Subscription',
          message:
            `To move to the Free plan, cancel your subscription in your ` +
            `${Platform.OS === 'ios' ? 'Apple' : 'Google Play'} account. ` +
            `You'll keep your current features until the end of the billing period, ` +
            `then return to Free automatically.`,
          confirmLabel: 'Manage Subscription',
          variant: 'primary',
          onConfirm: () => {
            setConfirmModal((prev) => ({ ...prev, visible: false }));
            Linking.openURL(getManageSubscriptionsUrl());
          },
        });
        return;
      }
      setConfirmModal({
        visible: true,
        title: `Downgrade to ${capitalize(planId)}`,
        message:
          'Your downgrade will take effect at the end of your current billing period. You will retain access to your current plan features until then.',
        confirmLabel: 'Downgrade',
        variant: 'danger',
        onConfirm: async () => {
          setActionLoading(true);
          try {
            const packageId = `${planId}_${billingCycle}` as PackageId;
            await purchaseByPackageId(packageId);
            await syncFromRevenueCat().catch(() => {});
            await refreshSubscription();
            setConfirmModal((prev) => ({ ...prev, visible: false }));
            showToast(`Downgraded to ${capitalize(planId)}`, 'success');
          } catch (err: any) {
            if (err?.userCancelled || err?.code === 'PURCHASE_CANCELLED') return;
            showToast(err.message || 'Failed to downgrade', 'error');
          } finally {
            setActionLoading(false);
          }
        },
      });
      return;
    }
    setConfirmModal({
      visible: true,
      title: `Downgrade to ${capitalize(planId)}`,
      message:
        (planId === 'free' && freePlan.storageBased ? 'Your downgrade will take effect at the end of your current billing period. You will retain access to your current plan features until then. Your documents stay.' : 'Your downgrade will take effect at the end of your current billing period. You will retain access to your current plan features until then. Documents exceeding the new limit may need to be removed.'),
      confirmLabel: 'Downgrade',
      variant: 'danger',
      onConfirm: async () => {
        setActionLoading(true);
        try {
          await downgradeSubscription(planId);
          await refreshSubscription();
          await loadBillingData();
          setConfirmModal((prev) => ({ ...prev, visible: false }));
          showToast('Downgrade scheduled', 'success');
        } catch (err: any) {
          showToast(err.message || 'Failed to downgrade', 'error');
        } finally {
          setActionLoading(false);
        }
      },
    });
  };

  const handleOpenPortal = async () => {
    if (isNativeIAP) {
      // Native: open platform subscription management
      Linking.openURL(getManageSubscriptionsUrl());
      return;
    }
    setActionLoading(true);
    try {
      const portalUrl = await getCustomerPortalUrl();
      openStripePopup(portalUrl, 'Manage Billing');
    } catch (err: any) {
      showToast(err.message || 'Failed to open billing portal', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleRestorePurchases = async () => {
    if (!isNativeIAP) return;
    setActionLoading(true);
    try {
      await restorePurchases();
      await syncFromRevenueCat().catch(() => {});
      await refreshSubscription();
      showToast('Purchases restored', 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to restore purchases', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleOpenInvoiceUrl = (invoiceUrl: string, pdfUrl?: string) => {
    openInvoice(invoiceUrl, pdfUrl);
  };

  const handleBrowserRedirect = async () => {
    setBrowserUrl(null);
    // Refresh subscription & billing data after returning from Stripe
    await refreshSubscription();
    await loadBillingData();
  };

  // ------------------------------------------------------------------
  // Loading state
  // ------------------------------------------------------------------

  if (loading) {
    return (
      <>
        <Stack.Screen options={{ title: 'Billing', headerShown: true }} />
        <LoadingSpinner fullScreen branded />
      </>
    );
  }

  // ------------------------------------------------------------------
  // Derived values
  // ------------------------------------------------------------------

  const currentPlan = subscription?.plan ?? 'free';
  const defaultPaymentMethod = billingData.paymentMethods.find((pm: any) => pm.is_default) ??
    billingData.paymentMethods[0] ?? null;

  const isUnlimitedAI = isUnlimitedTokens(subscription?.tokens_limit);

  const docUsagePercent = subscription
    ? subscription.document_limit > 0
      ? (documentCount / subscription.document_limit) * 100
      : 0
    : 0;
  const aiUsagePercent =
    !isUnlimitedAI && subscription
      ? (subscription.tokens_limit ?? 50000) > 0
        ? ((subscription.tokens_used ?? 0) / (subscription.tokens_limit ?? 50000)) * 100
        : 0
      : 0;
  const uploadUsagePercent = subscription
    ? subscription.monthly_upload_limit > 0
      ? (subscription.monthly_uploads_used / subscription.monthly_upload_limit) * 100
      : 0
    : 0;

  const storageHigh = !!storage?.limitBytes && storage.usedBytes / storage.limitBytes >= 0.8;
  const anyUsageHigh = storageHigh || docUsagePercent >= 80 || (!isUnlimitedAI && aiUsagePercent >= 80) || uploadUsagePercent >= 80;

  // ------------------------------------------------------------------
  // Render helpers
  // ------------------------------------------------------------------

  const renderTabSelector = () => (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.tabRow}
    >
      {TABS.map((tab) => {
        const isActive = activeTab === tab.id;
        return (
          <TouchableOpacity
            key={tab.id}
            onPress={() => setActiveTab(tab.id)}
            activeOpacity={0.7}
            style={[styles.tabPill, isActive && styles.tabPillActive]}
          >
            <Text style={[styles.tabPillText, isActive && styles.tabPillTextActive]}>
              {tab.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );

  // ---- Coupon handlers ----
  const handleValidateCoupon = async () => {
    if (!couponCode.trim()) return;
    setCouponError('');
    setValidatedCoupon(null);
    setIsValidatingCoupon(true);
    try {
      const result = await validateCoupon(couponCode);
      if (result.valid && result.coupon) {
        setValidatedCoupon(result.coupon);
      } else {
        setCouponError(result.reason || 'Invalid coupon code');
      }
    } catch (err: any) {
      setCouponError(err.message || 'Failed to validate coupon');
    } finally {
      setIsValidatingCoupon(false);
    }
  };

  const handleRedeemCoupon = async () => {
    if (!validatedCoupon) return;
    setIsRedeemingCoupon(true);
    setCouponError('');
    try {
      const url = await redeemCoupon(validatedCoupon.code);
      openStripePopup(url, 'Checkout');
      // Reset coupon state after opening checkout
      setCouponCode('');
      setValidatedCoupon(null);
    } catch (err: any) {
      setCouponError(err.message || 'Failed to redeem coupon');
    } finally {
      setIsRedeemingCoupon(false);
    }
  };

  // ---- Tab 1: Subscription ----
  const renderSubscriptionTab = () => {
    if (!subscription) return null;

    return (
      <View style={styles.tabContent}>
        {/* Current Plan Card */}
        <Card style={styles.noPaddingCard}>
          {/* Gradient header */}
          <LinearGradient
            colors={[...colors.gradient.primary]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.currentPlanHeader}
          >
            <View style={styles.currentPlanIconWrap}>
              {PLAN_ICON[currentPlan] ?? PLAN_ICON.free}
            </View>
            <View style={styles.currentPlanInfo}>
              <Text style={styles.currentPlanName}>{capitalize(currentPlan)} Plan</Text>
              <Text style={styles.currentPlanPrice}>
                {priceLabels[`${currentPlan}${subscription.billing_cycle === 'yearly' ? 'Yearly' : 'Monthly'}` as keyof typeof priceLabels] ?? '$0'}
                <Text style={styles.currentPlanPeriod}>{subscription.billing_cycle === 'yearly' ? '/year' : '/month'}</Text>
              </Text>
            </View>
          </LinearGradient>

          {/* Status badge */}
          <View style={styles.statusRow}>
            <Badge
              label={capitalize(subscription.status)}
              variant={STATUS_BADGE_VARIANT[subscription.status] ?? 'default'}
            />
            {subscription.cancel_at_period_end && subscription.status === 'active' && (
              <Badge label="Canceling" variant="warning" />
            )}
          </View>

          {/* Info grid */}
          <View style={styles.infoGrid}>
            <View style={styles.infoCell}>
              <Text style={styles.infoCellLabel}>Renewal</Text>
              <Text style={styles.infoCellValue}>
                {formatDate(subscription.current_period_end)}
              </Text>
            </View>
            <View style={[styles.infoCell, styles.infoCellBorder]}>
              <Text style={styles.infoCellLabel}>Payment</Text>
              <Text style={styles.infoCellValue}>
                {subscription.plan === 'free'
                  ? 'None'
                  : isNativeIAP
                  ? (Platform.OS === 'ios' ? 'Apple' : 'Google Play')
                  : defaultPaymentMethod
                    ? `****${defaultPaymentMethod.last4 ?? '----'}`
                    : 'None'}
              </Text>
            </View>
            <View style={styles.infoCell}>
              <Text style={styles.infoCellLabel}>{isStorageBased(subscription) ? 'Storage' : 'Doc Limit'}</Text>
              <Text style={styles.infoCellValue}>{isStorageBased(subscription) ? (storage?.limitBytes ? `${Math.round(storage.limitBytes / 1048576)} MB` : `${freePlan.storageLimitMB} MB`) : subscription.document_limit >= 99999 ? 'Unlimited' : subscription.document_limit}</Text>
            </View>
          </View>
        </Card>

        {/* Coupon Code Section — free plan only, web only (Apple prohibits Stripe checkout on native) */}
        {currentPlan === 'free' && !isNativeIAP && (
          <Card style={styles.couponCard}>
            <View style={styles.couponHeader}>
              <View style={styles.couponIconWrap}>
                <Ticket size={20} color={colors.primary[600]} strokeWidth={2} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.couponTitle}>Have a coupon code?</Text>
                <Text style={styles.couponSubtext}>Redeem for free trial access to a paid plan</Text>
              </View>
            </View>

            <View style={styles.couponInputRow}>
              <TextInput
                value={couponCode}
                onChangeText={(text) => { setCouponCode(text.toUpperCase()); setValidatedCoupon(null); setCouponError(''); }}
                onSubmitEditing={handleValidateCoupon}
                placeholder="Enter coupon code"
                placeholderTextColor={colors.slate[400]}
                autoCapitalize="characters"
                autoCorrect={false}
                style={styles.couponInput}
                returnKeyType="go"
              />
              <Button
                title={isValidatingCoupon ? 'Checking...' : 'Apply'}
                onPress={handleValidateCoupon}
                variant="primary"
                size="sm"
                disabled={!couponCode.trim() || isValidatingCoupon}
                loading={isValidatingCoupon}
              />
            </View>

            {/* Validated coupon details */}
            {validatedCoupon && (
              <View style={styles.couponValidated}>
                <View style={styles.couponValidatedRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.couponValidatedTitle}>
                      {validatedCoupon.description || validatedCoupon.code}
                    </Text>
                    <Text style={styles.couponValidatedDetail}>
                      {validatedCoupon.trial_days} days free on the {capitalize(validatedCoupon.plan)} plan
                    </Text>
                    <Text style={styles.couponValidatedNote}>
                      You&apos;ll enter payment details. No charge until the trial ends.
                    </Text>
                  </View>
                  <CheckCircle size={24} color={colors.success[500]} strokeWidth={2} />
                </View>
                <Button
                  title={isRedeemingCoupon ? 'Opening checkout...' : 'Redeem & Start Free Trial'}
                  onPress={handleRedeemCoupon}
                  variant="primary"
                  size="md"
                  disabled={isRedeemingCoupon}
                  loading={isRedeemingCoupon}
                  fullWidth
                />
              </View>
            )}

            {/* Coupon error */}
            {couponError ? (
              <View style={styles.couponErrorRow}>
                <XCircle size={16} color={colors.error[600]} strokeWidth={2} />
                <Text style={styles.couponErrorText}>{couponError}</Text>
              </View>
            ) : null}
          </Card>
        )}

        {/* Status alerts */}
        {subscription.status === 'canceling' ||
        (subscription.status === 'active' && subscription.cancel_at_period_end) ? (
          <Card style={styles.alertCardWarning}>
            <View style={styles.alertRow}>
              <AlertTriangle size={20} color={colors.warning[600]} strokeWidth={2} />
              <View style={styles.alertTextCol}>
                <Text style={styles.alertTitle}>Subscription will cancel at period end</Text>
                <Text style={styles.alertSubtext}>
                  Access continues until {formatDate(subscription.current_period_end)}.
                </Text>
              </View>
            </View>
            <Button
              title="Reactivate Subscription"
              onPress={handleReactivate}
              variant="primary"
              size="sm"
              loading={actionLoading}
              fullWidth
            />
          </Card>
        ) : null}

        {subscription.pending_plan ? (
          <Card style={styles.alertCardWarning}>
            <View style={styles.alertRow}>
              <Info size={20} color={colors.warning[600]} strokeWidth={2} />
              <View style={styles.alertTextCol}>
                <Text style={styles.alertTitle}>Pending Downgrade</Text>
                <Text style={styles.alertSubtext}>
                  Your plan will change to {capitalize(subscription.pending_plan)} at the end of
                  the current billing period ({formatDate(subscription.current_period_end)}).
                </Text>
              </View>
            </View>
            <Button
              title="Cancel Downgrade"
              onPress={handleCancelDowngrade}
              variant="outline"
              size="sm"
              loading={actionLoading}
              fullWidth
            />
          </Card>
        ) : null}

        {subscription.status === 'canceled' ? (
          <Card style={styles.alertCardError}>
            <View style={styles.alertRow}>
              <AlertTriangle size={20} color={colors.error[600]} strokeWidth={2} />
              <View style={styles.alertTextCol}>
                <Text style={[styles.alertTitle, { color: colors.error[800] }]}>
                  Subscription Canceled
                </Text>
                <Text style={[styles.alertSubtext, { color: colors.error[600] }]}>
                  Your subscription has been canceled. Reactivate or choose a new plan below.
                </Text>
              </View>
            </View>
            <Button
              title="Reactivate Subscription"
              onPress={handleReactivate}
              variant="primary"
              size="sm"
              loading={actionLoading}
              fullWidth
            />
          </Card>
        ) : null}

        {/* Action buttons */}
        {subscription.status === 'active' && !subscription.cancel_at_period_end && currentPlan !== 'free' && (
          isNativeIAP ? (
            <View style={styles.actionRow}>
              <Button
                title="Manage Subscription"
                onPress={() => Linking.openURL(getManageSubscriptionsUrl())}
                variant="outline"
                size="md"
                disabled={actionLoading}
                style={styles.actionBtn}
                icon={<ExternalLink size={16} color={colors.slate[700]} strokeWidth={2} />}
              />
              <Button
                title="Cancel Subscription"
                onPress={handleCancelSubscription}
                variant="ghost"
                size="md"
                disabled={actionLoading}
                style={styles.actionBtn}
              />
            </View>
          ) : (
            <View style={styles.actionRow}>
              <Button
                title="Cancel Subscription"
                onPress={handleCancelSubscription}
                variant="outline"
                size="md"
                disabled={actionLoading}
                style={styles.actionBtn}
              />
              <Button
                title="Update Payment Method"
                onPress={handleOpenPortal}
                variant="ghost"
                size="md"
                disabled={actionLoading}
                style={styles.actionBtn}
              />
            </View>
          )
        )}

        {paymentsAreOn && (<>
        {/* Available Plans */}
        <Text style={styles.sectionHeading}>Available Plans</Text>

        {/* Billing Cycle Toggle */}
        <View style={styles.cycleToggleContainer}>
          <TouchableOpacity
            style={[styles.cycleToggle, billingCycle === 'monthly' && styles.cycleToggleActive]}
            onPress={() => setBillingCycle('monthly')}
            activeOpacity={0.7}
          >
            <Text style={[styles.cycleToggleText, billingCycle === 'monthly' && styles.cycleToggleTextActive]}>Monthly</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.cycleToggle, billingCycle === 'yearly' && styles.cycleToggleActive]}
            onPress={() => setBillingCycle('yearly')}
            activeOpacity={0.7}
          >
            <Text style={[styles.cycleToggleText, billingCycle === 'yearly' && styles.cycleToggleTextActive]}>Yearly</Text>
            {yearlySaving && (
              <View style={styles.saveBadge}>
                <Text style={styles.saveBadgeText}>{yearlySaving}</Text>
              </View>
            )}
          </TouchableOpacity>
        </View>
        {plans.map((plan) => {
          const isCurrent = plan.id === currentPlan;
          const isUpgrade = (PLAN_RANK[plan.id] ?? 0) > (PLAN_RANK[currentPlan] ?? 0);
          const disabled = actionLoading;

          return (
            <PlanCard
              key={plan.id}
              name={plan.name}
              price={plan.price}
              period={plan.period}
              features={plan.features}
              isCurrent={isCurrent}
              isUpgrade={isUpgrade}
              disabled={disabled}
              onSelect={() => handleSelectPlan(plan.id)}
            />
          );
        })}
        </>)}

        {/* Restore Purchases — Apple requires this */}
        {isNativeIAP && (
          <Button
            title="Restore Purchases"
            onPress={handleRestorePurchases}
            variant="ghost"
            size="md"
            loading={actionLoading}
            disabled={actionLoading}
          />
        )}

        {/* Subscription terms disclosure — Apple requires this on native */}
        {isNativeIAP && (
          <Text style={styles.subscriptionTerms}>
            {billingCycle === 'yearly'
              ? 'Subscription auto-renews yearly unless cancelled at least 24 hours before the renewal date.'
              : 'Subscription auto-renews monthly unless cancelled at least 24 hours before the renewal date.'
            }{' '}Payment will be charged to your {Platform.OS === 'ios' ? 'Apple ID' : 'Google Play'} account.
          </Text>
        )}

        {/* Functional Terms of Use (EULA) & Privacy Policy links — Apple requires
            these on the subscription screen (App Store Guideline 3.1.2(c)). */}
        <View style={styles.legalLinksRow}>
          <TouchableOpacity onPress={() => router.push({ pathname: '/legal', params: { page: 'terms' } })}>
            <Text style={styles.legalLink}>Terms of Use</Text>
          </TouchableOpacity>
          <Text style={styles.legalLinkSeparator}>•</Text>
          <TouchableOpacity onPress={() => router.push({ pathname: '/legal', params: { page: 'privacy' } })}>
            <Text style={styles.legalLink}>Privacy Policy</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  // ---- Tab 2: Payment ----
  const renderPaymentTab = () => {
    if (billingLoading) {
      return (
        <View style={styles.centeredEmpty}>
          <LoadingSpinner />
        </View>
      );
    }

    if (!defaultPaymentMethod) {
      return (
        <View style={styles.tabContent}>
          <Card>
            <View style={styles.emptyState}>
              <GradientIcon size={56} light>
                <CreditCard size={24} color={colors.primary[600]} strokeWidth={1.5} />
              </GradientIcon>
              <Text style={styles.emptyTitle}>No payment methods on file</Text>
              <Text style={styles.emptyText}>
                Add a payment method to subscribe to a paid plan.
              </Text>
              <Button
                title="Add Payment Method"
                onPress={handleOpenPortal}
                variant="primary"
                size="md"
                loading={actionLoading}
              />
            </View>
          </Card>
        </View>
      );
    }

    return (
      <View style={styles.tabContent}>
        <Card>
          <View style={styles.paymentCard}>
            <View style={styles.paymentIconWrap}>
              <CreditCard size={28} color={colors.primary[600]} strokeWidth={1.5} />
            </View>
            <View style={styles.paymentInfo}>
              <View style={styles.paymentTopRow}>
                <Text style={styles.paymentBrand}>
                  {capitalize(defaultPaymentMethod.brand ?? 'Card')}
                </Text>
                <Badge label="Default" variant="primary" />
              </View>
              <Text style={styles.paymentLast4}>
                **** **** **** {defaultPaymentMethod.last4 ?? '----'}
              </Text>
              <Text style={styles.paymentExpiry}>
                Expires {defaultPaymentMethod.exp_month ?? '--'}/
                {defaultPaymentMethod.exp_year ?? '----'}
              </Text>
            </View>
          </View>
        </Card>

        <Button
          title="Manage Payment Methods"
          onPress={handleOpenPortal}
          variant="outline"
          size="md"
          loading={actionLoading}
          fullWidth
          icon={<ExternalLink size={16} color={colors.slate[700]} strokeWidth={2} />}
        />
      </View>
    );
  };

  // ---- Tab 3: Transactions ----
  const renderTransactionsTab = () => {
    const invoices = billingData.invoices;
    const payments = billingData.transactions;

    const invoiceStatusVariant = (status: string): 'success' | 'warning' | 'default' => {
      if (status === 'paid') return 'success';
      if (status === 'open') return 'warning';
      return 'default';
    };

    const paymentStatusVariant = (status: string): 'success' | 'warning' | 'error' => {
      if (status === 'succeeded') return 'success';
      if (status === 'pending') return 'warning';
      return 'error';
    };

    return (
      <View style={styles.tabContent}>
        {/* Sub-toggle */}
        <View style={styles.subTabRow}>
          <TouchableOpacity
            onPress={() => setTransactionSubTab('invoices')}
            activeOpacity={0.7}
            style={[
              styles.subTabPill,
              transactionSubTab === 'invoices' && styles.subTabPillActive,
            ]}
          >
            <Text
              style={[
                styles.subTabText,
                transactionSubTab === 'invoices' && styles.subTabTextActive,
              ]}
            >
              Invoices
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setTransactionSubTab('payments')}
            activeOpacity={0.7}
            style={[
              styles.subTabPill,
              transactionSubTab === 'payments' && styles.subTabPillActive,
            ]}
          >
            <Text
              style={[
                styles.subTabText,
                transactionSubTab === 'payments' && styles.subTabTextActive,
              ]}
            >
              Payments
            </Text>
          </TouchableOpacity>
        </View>

        {billingLoading ? (
          <View style={styles.centeredEmpty}>
            <LoadingSpinner />
          </View>
        ) : transactionSubTab === 'invoices' ? (
          invoices.length === 0 ? (
            <Card>
              <View style={styles.emptyState}>
                <GradientIcon size={48} light>
                  <Receipt size={22} color={colors.primary[600]} strokeWidth={1.5} />
                </GradientIcon>
                <Text style={styles.emptyTitle}>No invoices yet</Text>
                <Text style={styles.emptyText}>
                  Invoices will appear here once you have an active paid subscription.
                </Text>
              </View>
            </Card>
          ) : (
            <Card style={styles.noPaddingCard}>
              {invoices.map((inv: any, index: number) => (
                <View
                  key={inv.id ?? index}
                  style={[
                    styles.txRow,
                    index < invoices.length - 1 && styles.txRowBorder,
                  ]}
                >
                  <View style={styles.txLeft}>
                    <Text style={styles.txDate}>{formatDate(inv.created_at ?? inv.date)}</Text>
                    <Text style={styles.txAmount}>
                      {inv.amount_due != null ? formatCurrency(inv.amount_due) : inv.total != null ? formatCurrency(inv.total) : '--'}
                    </Text>
                    {inv.number && (
                      <Text style={styles.txMeta}>{inv.number}</Text>
                    )}
                  </View>
                  <View style={styles.txRight}>
                    <Badge
                      label={capitalize(inv.status ?? 'draft')}
                      variant={invoiceStatusVariant(inv.status ?? 'draft')}
                    />
                    {inv.hosted_invoice_url && (
                      <TouchableOpacity
                        onPress={() => handleOpenInvoiceUrl(inv.hosted_invoice_url, inv.invoice_pdf)}
                        activeOpacity={0.7}
                        style={styles.viewBtn}
                      >
                        <Text style={styles.viewBtnText}>View</Text>
                        <Receipt size={12} color={colors.primary[600]} strokeWidth={2} />
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              ))}
            </Card>
          )
        ) : payments.length === 0 ? (
          <Card>
            <View style={styles.emptyState}>
              <GradientIcon size={48} light>
                <CreditCard size={22} color={colors.primary[600]} strokeWidth={1.5} />
              </GradientIcon>
              <Text style={styles.emptyTitle}>No payments yet</Text>
              <Text style={styles.emptyText}>
                Payment history will appear here once transactions are processed.
              </Text>
            </View>
          </Card>
        ) : (
          <Card style={styles.noPaddingCard}>
            {payments.map((tx: any, index: number) => (
              <View
                key={tx.id ?? index}
                style={[
                  styles.txRow,
                  index < payments.length - 1 && styles.txRowBorder,
                ]}
              >
                <View style={styles.txLeft}>
                  <Text style={styles.txDate}>{formatDate(tx.created_at ?? tx.date)}</Text>
                  <Text style={styles.txAmount}>
                    {tx.amount != null ? formatCurrency(tx.amount) : '--'}
                  </Text>
                  {tx.card_brand && tx.card_last4 && (
                    <Text style={styles.txMeta}>
                      {capitalize(tx.card_brand)} ****{tx.card_last4}
                    </Text>
                  )}
                </View>
                <View style={styles.txRight}>
                  <Badge
                    label={capitalize(tx.status ?? 'pending')}
                    variant={paymentStatusVariant(tx.status ?? 'pending')}
                  />
                </View>
              </View>
            ))}
          </Card>
        )}
      </View>
    );
  };

  // ---- Tab 4: Usage ----
  const renderUsageTab = () => {
    if (!subscription) return null;

    return (
      <View style={styles.tabContent}>
        {/* Document Storage */}
        {storageBased ? (
        <Card>
          <StorageBar refreshKey={documentCount} />
        </Card>
        ) : (
        <Card>
          <UsageBar
            label="Document Storage"
            icon={<FileText size={18} color={colors.primary[600]} strokeWidth={2} />}
            used={documentCount}
            limit={subscription.document_limit}
          />
        </Card>
        )}

        {/* Monthly Tokens */}
        <Card>
          <UsageBar
            label="Monthly Tokens"
            icon={<MessageSquare size={18} color={colors.primary[600]} strokeWidth={2} />}
            used={subscription.tokens_used ?? 0}
            limit={subscription.tokens_limit ?? 50000}
            isUnlimited={isUnlimitedAI}
            formatValue={tokensText}
          />
          {subscription.tokens_reset_date && (
            <Text style={styles.resetNote}>
              Resets {formatDate(subscription.tokens_reset_date)}
            </Text>
          )}
        </Card>

        {/* Monthly Uploads */}
        {!storageBased && (
        <Card>
          <UsageBar
            label="Monthly Uploads"
            icon={<Upload size={18} color={colors.primary[600]} strokeWidth={2} />}
            used={subscription.monthly_uploads_used}
            limit={subscription.monthly_upload_limit}
          />
          {subscription.monthly_upload_reset_date && (
            <Text style={styles.resetNote}>
              Resets {formatDate(subscription.monthly_upload_reset_date)}
            </Text>
          )}
        </Card>
        )}

        {/* Upgrade banner */}
        {anyUsageHigh && currentPlan !== 'pro' && currentPlan !== 'family' && (
          <LinearGradient
            colors={[...colors.gradient.primaryLight]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.upgradeBanner}
          >
            <View style={styles.upgradeBannerContent}>
              <View style={styles.upgradeBannerLeft}>
                <GradientIcon size={40}>
                  <Crown size={20} color={colors.white} strokeWidth={2} />
                </GradientIcon>
                <View style={styles.upgradeBannerText}>
                  <Text style={styles.upgradeBannerTitle}>Ready to Upgrade?</Text>
                  <Text style={styles.upgradeBannerSubtext}>
                    You&apos;re approaching your plan limits. Upgrade for more capacity.
                  </Text>
                </View>
              </View>
              <Button
                title="View Plans"
                onPress={() => {
                  setActiveTab('subscription');
                  scrollRef.current?.scrollTo({ y: 0, animated: true });
                }}
                variant="primary"
                size="sm"
              />
            </View>
          </LinearGradient>
        )}
      </View>
    );
  };

  // ------------------------------------------------------------------
  // Render
  // ------------------------------------------------------------------

  const renderActiveTab = () => {
    switch (activeTab) {
      case 'subscription':
        return renderSubscriptionTab();
      case 'payment':
        return renderPaymentTab();
      case 'transactions':
        return renderTransactionsTab();
      case 'usage':
        return renderUsageTab();
      default:
        return null;
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: 'Billing', headerShown: true }} />

      <SafeAreaView style={styles.safe} edges={['bottom']}>
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.scroll}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              tintColor={colors.primary[600]}
            />
          }
        >
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerRow}>
              <GradientIcon size={44}>
                <CreditCard size={22} color={colors.white} strokeWidth={2} />
              </GradientIcon>
              <View style={styles.headerTextCol}>
                <Text style={styles.pageTitle}>Billing & Plans</Text>
                <Text style={styles.pageSubtitle}>Manage your subscription and payments</Text>
              </View>
            </View>
          </View>

          {/* Tab selector */}
          {renderTabSelector()}

          {/* Active tab content */}
          {renderActiveTab()}
        </ScrollView>
      </SafeAreaView>

      {/* Confirm modal */}
      <ConfirmModal
        visible={confirmModal.visible}
        onClose={() => setConfirmModal((prev) => ({ ...prev, visible: false }))}
        onConfirm={confirmModal.onConfirm}
        title={confirmModal.title}
        message={confirmModal.message}
        confirmLabel={confirmModal.confirmLabel}
        confirmVariant={confirmModal.variant}
        loading={actionLoading}
      />

      {/* In-app browser for invoices (PDF) and native Stripe pages */}
      <InAppBrowser
        url={browserUrl}
        onClose={handleBrowserRedirect}
        title={browserTitle}
        isPdf={browserTitle === 'Invoice'}
        onRedirect={handleBrowserRedirect}
      />

      {/* Popup waiting overlay (web) — for Stripe portal/checkout */}
      <Modal
        visible={popupOverlay.visible}
        animationType="fade"
        transparent
        onRequestClose={closePopupOverlay}
      >
        <View style={styles.popupBackdrop}>
          <View style={styles.popupCard}>
            <TouchableOpacity onPress={closePopupOverlay} style={styles.popupClose} activeOpacity={0.7}>
              <X size={20} color={colors.slate[500]} strokeWidth={2} />
            </TouchableOpacity>
            <GradientIcon size={56}>
              <ExternalLink size={26} color={colors.white} strokeWidth={2} />
            </GradientIcon>
            <Text style={styles.popupTitle}>{popupOverlay.title}</Text>
            <Text style={styles.popupText}>
              Complete this action in the window that just opened.{'\n'}It will close automatically when done.
            </Text>
            <ActivityIndicator size="small" color={colors.primary[500]} style={{ marginVertical: spacing.sm }} />
            <Button title="I'm Done" onPress={closePopupOverlay} variant="primary" size="md" fullWidth />
          </View>
        </View>
      </Modal>
    </>
  );
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.slate[50] },
  scroll: { padding: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.xl, gap: 0 },

  // Header
  header: { marginBottom: spacing.lg },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  headerTextCol: { flex: 1 },
  pageTitle: {
    fontSize: typography.fontSize['2xl'],
    fontWeight: typography.fontWeight.bold,
    color: colors.slate[900],
  },
  pageSubtitle: {
    fontSize: typography.fontSize.sm,
    color: colors.slate[500],
    marginTop: 2,
  },

  // Tab selector
  tabRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingBottom: spacing.lg,
  },
  tabPill: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: borderRadius.full,
    backgroundColor: colors.slate[100],
  },
  tabPillActive: {
    backgroundColor: colors.primary[600],
  },
  tabPillText: {
    fontSize: typography.fontSize.sm,
    fontWeight: typography.fontWeight.semibold,
    color: colors.slate[600],
  },
  tabPillTextActive: {
    color: colors.white,
  },

  // Generic tab content wrapper
  tabContent: {
    gap: spacing.lg,
  },

  // Current plan card
  noPaddingCard: {
    padding: 0,
    overflow: 'hidden',
  },
  currentPlanHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.xl,
  },
  currentPlanIconWrap: {
    width: 48,
    height: 48,
    borderRadius: borderRadius.xl,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  currentPlanInfo: { flex: 1 },
  currentPlanName: {
    fontSize: typography.fontSize.xl,
    fontWeight: typography.fontWeight.bold,
    color: colors.white,
  },
  currentPlanPrice: {
    fontSize: typography.fontSize['2xl'],
    fontWeight: typography.fontWeight.bold,
    color: colors.white,
    marginTop: spacing.xs,
  },
  currentPlanPeriod: {
    fontSize: typography.fontSize.sm,
    fontWeight: typography.fontWeight.normal,
    color: 'rgba(255,255,255,0.8)',
  },

  // Status row
  statusRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },

  // Info grid (3 columns)
  infoGrid: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: colors.slate[100],
    marginTop: spacing.sm,
  },
  infoCell: {
    flex: 1,
    paddingVertical: spacing.md,
    alignItems: 'center',
    gap: spacing.xs,
  },
  infoCellBorder: {
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: colors.slate[100],
  },
  infoCellLabel: {
    fontSize: typography.fontSize.xs,
    fontWeight: typography.fontWeight.medium,
    color: colors.slate[500],
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  infoCellValue: {
    fontSize: typography.fontSize.base,
    fontWeight: typography.fontWeight.semibold,
    color: colors.slate[900],
  },

  // Status alert cards
  alertCardWarning: {
    backgroundColor: colors.warning[50],
    borderWidth: 1,
    borderColor: colors.warning[200],
    gap: spacing.md,
  },
  alertCardError: {
    backgroundColor: colors.error[50],
    borderWidth: 1,
    borderColor: colors.error[200],
    gap: spacing.md,
  },
  alertRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  alertTextCol: { flex: 1 },
  alertTitle: {
    fontSize: typography.fontSize.sm,
    fontWeight: typography.fontWeight.semibold,
    color: colors.warning[800],
  },
  alertSubtext: {
    fontSize: typography.fontSize.xs,
    color: colors.warning[700],
    marginTop: spacing.xs,
    lineHeight: 18,
  },

  // Action buttons row
  actionRow: {
    gap: spacing.sm,
  },
  actionBtn: {
    width: '100%',
  },

  // Section heading
  sectionHeading: {
    fontSize: typography.fontSize.lg,
    fontWeight: typography.fontWeight.bold,
    color: colors.slate[900],
    marginTop: spacing.sm,
  },

  // Billing cycle toggle
  cycleToggleContainer: {
    flexDirection: 'row',
    backgroundColor: colors.slate[100],
    borderRadius: borderRadius.lg,
    padding: 3,
    marginTop: spacing.md,
    marginBottom: spacing.sm,
  },
  cycleToggle: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: borderRadius.md,
    gap: 6,
  },
  cycleToggleActive: {
    backgroundColor: colors.white,
    shadowColor: colors.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.08,
    shadowRadius: 3,
    elevation: 2,
  },
  cycleToggleText: {
    fontSize: typography.fontSize.sm,
    fontWeight: typography.fontWeight.semibold,
    color: colors.slate[500],
  },
  cycleToggleTextActive: {
    color: colors.slate[900],
  },
  saveBadge: {
    backgroundColor: colors.primary[100],
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: borderRadius.full,
  },
  saveBadgeText: {
    fontSize: 10,
    fontWeight: typography.fontWeight.bold,
    color: colors.primary[700],
  },
  subscriptionTerms: {
    fontSize: typography.fontSize.xs,
    color: colors.slate[400],
    textAlign: 'center',
    lineHeight: 18,
    paddingHorizontal: spacing.md,
  },
  legalLinksRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  legalLink: {
    fontSize: typography.fontSize.xs,
    color: colors.primary[500],
    textDecorationLine: 'underline',
  },
  legalLinkSeparator: {
    fontSize: typography.fontSize.xs,
    color: colors.slate[400],
  },

  // Payment card
  paymentCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
  },
  paymentIconWrap: {
    width: 56,
    height: 56,
    borderRadius: borderRadius.xl,
    backgroundColor: colors.primary[50],
    alignItems: 'center',
    justifyContent: 'center',
  },
  paymentInfo: { flex: 1 },
  paymentTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.xs,
  },
  paymentBrand: {
    fontSize: typography.fontSize.base,
    fontWeight: typography.fontWeight.semibold,
    color: colors.slate[900],
  },
  paymentLast4: {
    fontSize: typography.fontSize.lg,
    fontWeight: typography.fontWeight.medium,
    color: colors.slate[700],
    letterSpacing: 2,
  },
  paymentExpiry: {
    fontSize: typography.fontSize.xs,
    color: colors.slate[500],
    marginTop: spacing.xs,
  },

  // Transaction sub-tabs
  subTabRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.xs,
  },
  subTabPill: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: borderRadius.full,
    backgroundColor: colors.slate[100],
  },
  subTabPillActive: {
    backgroundColor: colors.primary[600],
  },
  subTabText: {
    fontSize: typography.fontSize.sm,
    fontWeight: typography.fontWeight.semibold,
    color: colors.slate[600],
  },
  subTabTextActive: {
    color: colors.white,
  },

  // Transaction rows
  txRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  txRowBorder: {
    borderBottomWidth: 1,
    borderBottomColor: colors.slate[100],
  },
  txLeft: { flex: 1, gap: 2 },
  txRight: {
    alignItems: 'flex-end',
    gap: spacing.sm,
  },
  txDate: {
    fontSize: typography.fontSize.xs,
    color: colors.slate[500],
    fontWeight: typography.fontWeight.medium,
  },
  txAmount: {
    fontSize: typography.fontSize.base,
    fontWeight: typography.fontWeight.semibold,
    color: colors.slate[900],
  },
  txMeta: {
    fontSize: typography.fontSize.xs,
    color: colors.slate[400],
  },
  viewBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  viewBtnText: {
    fontSize: typography.fontSize.xs,
    fontWeight: typography.fontWeight.semibold,
    color: colors.primary[600],
  },

  // Coupon section
  couponCard: {
    gap: spacing.md,
  },
  couponHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  couponIconWrap: {
    width: 40,
    height: 40,
    borderRadius: borderRadius.lg,
    backgroundColor: colors.primary[50],
    alignItems: 'center',
    justifyContent: 'center',
  },
  couponTitle: {
    fontSize: typography.fontSize.sm,
    fontWeight: typography.fontWeight.semibold,
    color: colors.slate[900],
  },
  couponSubtext: {
    fontSize: typography.fontSize.xs,
    color: colors.slate[500],
    marginTop: 2,
  },
  couponInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  couponInput: {
    flex: 1,
    height: 42,
    borderWidth: 1,
    borderColor: colors.slate[200],
    borderRadius: borderRadius.lg,
    paddingHorizontal: spacing.md,
    fontSize: typography.fontSize.sm,
    fontWeight: typography.fontWeight.medium,
    color: colors.slate[900],
    letterSpacing: 1,
    textTransform: 'uppercase',
  } as any,
  couponValidated: {
    backgroundColor: colors.success[50],
    borderWidth: 1,
    borderColor: colors.success[200],
    borderRadius: borderRadius.xl,
    padding: spacing.lg,
    gap: spacing.md,
  },
  couponValidatedRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
  },
  couponValidatedTitle: {
    fontSize: typography.fontSize.sm,
    fontWeight: typography.fontWeight.semibold,
    color: colors.success[800],
  },
  couponValidatedDetail: {
    fontSize: typography.fontSize.xs,
    color: colors.success[700],
    marginTop: spacing.xs,
  },
  couponValidatedNote: {
    fontSize: typography.fontSize.xs,
    color: colors.success[600],
    marginTop: spacing.xs,
    lineHeight: 18,
  },
  couponErrorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.error[50],
    borderRadius: borderRadius.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  couponErrorText: {
    flex: 1,
    fontSize: typography.fontSize.xs,
    color: colors.error[700],
  },

  // Empty state
  emptyState: {
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.xl,
  },
  emptyTitle: {
    fontSize: typography.fontSize.base,
    fontWeight: typography.fontWeight.semibold,
    color: colors.slate[800],
  },
  emptyText: {
    fontSize: typography.fontSize.sm,
    color: colors.slate[500],
    textAlign: 'center',
    lineHeight: 22,
    paddingHorizontal: spacing.lg,
  },
  centeredEmpty: {
    paddingVertical: spacing['3xl'],
    alignItems: 'center',
  },

  // Usage tab extras
  resetNote: {
    fontSize: typography.fontSize.xs,
    color: colors.slate[400],
    marginTop: spacing.sm,
  },

  // Upgrade banner
  upgradeBanner: {
    borderRadius: borderRadius.xl,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.primary[200],
  },
  upgradeBannerContent: {
    gap: spacing.md,
  },
  upgradeBannerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  upgradeBannerText: { flex: 1 },
  upgradeBannerTitle: {
    fontSize: typography.fontSize.base,
    fontWeight: typography.fontWeight.bold,
    color: colors.primary[800],
  },
  upgradeBannerSubtext: {
    fontSize: typography.fontSize.xs,
    color: colors.primary[700],
    lineHeight: 18,
    marginTop: 2,
  },

  // Popup waiting overlay (web)
  popupBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
  },
  popupCard: {
    backgroundColor: colors.white,
    borderRadius: borderRadius.xl,
    padding: spacing['2xl'],
    alignItems: 'center',
    maxWidth: 380,
    width: '100%',
    gap: spacing.md,
  },
  popupClose: {
    position: 'absolute',
    top: spacing.md,
    right: spacing.md,
    width: 32,
    height: 32,
    borderRadius: borderRadius.full,
    backgroundColor: colors.slate[100],
    alignItems: 'center',
    justifyContent: 'center',
  },
  popupTitle: {
    fontSize: typography.fontSize.lg,
    fontWeight: typography.fontWeight.bold,
    color: colors.slate[900],
    textAlign: 'center',
  },
  popupText: {
    fontSize: typography.fontSize.sm,
    color: colors.slate[500],
    textAlign: 'center',
    lineHeight: 22,
  },
});
