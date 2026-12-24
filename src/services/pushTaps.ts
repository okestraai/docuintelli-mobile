// Opens the right screen when a phone alert is tapped, including the alert that started the app.
import type { NotificationResponse } from 'expo-notifications';
import { router, type Href } from 'expo-router';

type TapData = Record<string, unknown>;

const TYPE_ROUTES: Record<string, string> = {
  esign_received: '/esign/sign-auth',
  esign_completed: '/esign/sign-auth',
  esign_declined: '/esign/sign-auth',
  esign_reminder: '/esign/sign-auth',
  emergency_invite: '/emergency-invite',
  emergency_request: '/shared-with-me',
  emergency_granted: '/shared-with-me',
  emergency_denied: '/shared-with-me',
  billing_trial_ending: '/billing',
  billing_payment_failed: '/billing',
  billing_plan_changed: '/billing',
  stockpulse_conviction: '/stockpulse',
  stockpulse_score_alert: '/stockpulse',
  stockpulse_simulator_pnl: '/stockpulse',
  stockpulse_backtest_done: '/stockpulse',
  life_event_milestone: '/life-events',
  cloud_import_done: '/(tabs)/vault',
  security_new_device: '/settings/devices',
  security_password_changed: '/settings/security',
  shared_doc_access: '/shared-with-me',
  engagement_digest: '/audit',
};

/** The screen an alert opens, or null when it names none. */
export function hrefForTap(data: TapData | null | undefined): Href | null {
  const type = typeof data?.type === 'string' ? data.type : '';
  if (data?.documentId) return { pathname: '/document/[id]', params: { id: String(data.documentId) } } as Href;
  if (TYPE_ROUTES[type]) return TYPE_ROUTES[type] as Href;
  return typeof data?.route === 'string' && data.route ? (data.route as Href) : null;
}

export type TapGate = 'starting' | 'open' | 'signed-out';

let gate: TapGate = 'starting';
let held: Href | null = null;
let lastTapId: string | null = null;

function openHeld(): void {
  if (gate === 'starting') return;
  const href = held;
  held = null;
  if (href && gate === 'open') router.push(href);
}

/** The app says when its first screen is showing; a tap before that waits, so the start screen can't replace it. */
export function setTapGate(next: TapGate): void {
  gate = next;
  openHeld();
}

/** Act on a tapped alert once. The one that started the app can be reported twice. */
export function openTap(response: NotificationResponse | null | undefined): void {
  const request = response?.notification?.request;
  if (!request || request.identifier === lastTapId) return;
  lastTapId = request.identifier;
  held = hrefForTap(request.content.data as TapData | null) ?? held;
  openHeld();
}

export function resetTapsForTests(): void {
  gate = 'starting';
  held = null;
  lastTapId = null;
}
