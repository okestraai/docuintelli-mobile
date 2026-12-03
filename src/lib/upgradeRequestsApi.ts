// The person's side of Premium requests: send one from the Plans screen, and read the latest.
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { auth } from './auth';
import { API_BASE } from './config';
import { getDeviceId } from './deviceId';

export const PREMIUM_FEATURES = [
  { id: 'more_storage', label: 'More than 10 MB of storage' },
  { id: 'bank_links', label: 'Bank links and financial insights' },
  { id: 'paid_ai', label: 'Our most capable AI model' },
  { id: 'stockpulse', label: 'StockPulse' },
  { id: 'action_agent', label: 'Action Agent' },
  { id: 'family', label: 'Family sharing' },
  { id: 'priority_support', label: 'Priority support' },
] as const;

// The Premium card spells out family seats and devices; the request form keeps the shorter list.
export function premiumCardLines(familySeats: number, premiumDevices: number, familyDevices: number): string[] {
  return PREMIUM_FEATURES.flatMap((f) => {
    if (f.id === 'family') return [`Family sharing for up to ${familySeats} people`];
    if (f.id === 'priority_support') return [`Use it on up to ${premiumDevices} devices (${familyDevices} with family)`, f.label];
    return [f.label];
  });
}

export type PremiumFeature = (typeof PREMIUM_FEATURES)[number]['id'];

export interface UpgradeRequestSummary {
  id: string;
  status: 'new' | 'contacted' | 'approved' | 'declined';
  features: PremiumFeature[];
  created_at: string;
}

export interface UpgradeRequestInput {
  name: string;
  email: string;
  phone: string;
  features: PremiumFeature[];
  message: string;
}

export class UpgradeRequestFailure extends Error {
  constructor(message: string, public code?: string, public request?: UpgradeRequestSummary) {
    super(message);
  }
}

async function call(path: string, init: RequestInit = {}) {
  const { data: { session } } = await auth.getSession();
  if (!session) throw new UpgradeRequestFailure('Please sign in again.');
  const res = await fetch(`${API_BASE}/api/upgrade-requests${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json', 'X-Device-ID': await getDeviceId() },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new UpgradeRequestFailure(body.error || 'Something went wrong. Please try again.', body.code, body.request);
  return body;
}

export async function getMyUpgradeRequest(): Promise<UpgradeRequestSummary | null> {
  return (await call('/mine')).request ?? null;
}

export async function sendUpgradeRequest(input: UpgradeRequestInput): Promise<UpgradeRequestSummary> {
  const platform = Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web';
  const appVersion = Constants.expoConfig?.version ?? null;
  return (await call('', { method: 'POST', body: JSON.stringify({ ...input, platform, appVersion }) })).request;
}
