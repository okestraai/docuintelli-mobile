import { billedByCard, paysForPlan, planDisplayName } from './planNames';
import { paymentsOn } from './appConfig';

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn() }));

describe('planDisplayName', () => {
  it('keeps the old names while payments are on', () => {
    expect(planDisplayName('free', true)).toBe('Free');
    expect(planDisplayName('pro', true)).toBe('Pro');
  });

  it('shows Starter and Premium while payments are off', () => {
    expect(planDisplayName('free', false)).toBe('Starter');
    expect(planDisplayName(undefined, false)).toBe('Starter');
    expect(planDisplayName('pro', false)).toBe('Premium');
    expect(planDisplayName('family', false)).toBe('Premium with family');
    expect(planDisplayName('starter', false)).toBe('Starter');
  });
});

describe('paysForPlan — who keeps the billing screen', () => {
  it('is anyone with a live Stripe or app-store subscription', () => {
    expect(paysForPlan({ plan: 'pro', status: 'active', stripe_subscription_id: 'sub_1' })).toBe(true);
    expect(paysForPlan({ plan: 'starter', status: 'canceling', iap_source: 'apple' })).toBe(true);
  });

  it('is not someone whose store or Stripe subscription has lapsed, so they get no purchase buttons', () => {
    expect(paysForPlan({ plan: 'free', status: 'expired', iap_source: 'apple' })).toBe(false);
    expect(paysForPlan({ plan: 'free', status: 'canceled', stripe_subscription_id: 'sub_1' })).toBe(false);
  });

  it('is not a Starter user or someone an admin moved to Premium', () => {
    expect(paysForPlan({ plan: 'free', stripe_subscription_id: null })).toBe(false);
    expect(paysForPlan({ plan: 'pro', stripe_subscription_id: null, iap_source: null })).toBe(false);
    expect(paysForPlan(null)).toBe(false);
  });
});

describe('paymentsOn', () => {
  it('is off only when the server says so, so an older server keeps the paid screens', () => {
    expect(paymentsOn({ paymentsEnabled: false } as any)).toBe(false);
    expect(paymentsOn({} as any)).toBe(true);
    expect(paymentsOn(null)).toBe(true);
  });
});

describe('billedByCard', () => {
  it('follows the server, which counts late card payments', () => {
    expect(billedByCard({ status: 'expired', stripe_subscription_id: 'sub_1', billed_by_card: true })).toBe(true);
    expect(billedByCard({ status: 'active', stripe_subscription_id: 'sub_1', billed_by_card: false })).toBe(false);
  });
  it('falls back to a live card subscription on an older server', () => {
    expect(billedByCard({ status: 'active', stripe_subscription_id: 'sub_1' })).toBe(true);
    expect(billedByCard({ status: 'canceled', stripe_subscription_id: 'sub_1' })).toBe(false);
    expect(billedByCard(null)).toBe(false);
  });
});
