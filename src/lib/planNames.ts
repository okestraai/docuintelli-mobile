// The name people see for a plan: while payments are off, free is Starter and pro is Premium.
const OFF_NAMES: Record<string, string> = { free: 'Starter', pro: 'Premium', family: 'Premium with family', starter: 'Starter' };

export function planDisplayName(plan: string | null | undefined, paymentsAreOn: boolean): string {
  const id = plan || 'free';
  if (!paymentsAreOn) return OFF_NAMES[id] ?? id;
  return id.charAt(0).toUpperCase() + id.slice(1);
}

// True when buying in the store would charge someone a card is already paying for. The server knows best
// (late card payments are stored as 'expired' but Stripe is still charging); older servers fall back here.
export function billedByCard(subscription: { status?: string; stripe_subscription_id?: string | null; billed_by_card?: boolean } | null | undefined): boolean {
  if (!subscription) return false;
  if (typeof subscription.billed_by_card === 'boolean') return subscription.billed_by_card;
  return !!subscription.stripe_subscription_id && LIVE_STATUSES.includes(subscription.status ?? '');
}

const LIVE_STATUSES = ['active', 'trialing', 'canceling'];

// Someone with a live Stripe or app-store subscription keeps the billing screen, so they can manage or cancel it.
export function paysForPlan(subscription: { plan?: string; status?: string; stripe_subscription_id?: string | null; iap_source?: string | null } | null | undefined): boolean {
  if (!subscription || !LIVE_STATUSES.includes(subscription.status ?? '')) return false;
  return !!subscription.stripe_subscription_id || !!subscription.iap_source;
}
