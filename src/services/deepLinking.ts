import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import { APP_SCHEME, BUSINESS_FEATURES_ENABLED } from '../lib/config';
import { stashClientInvite, processClientInvite, stashShareInvite, processShareInvite } from '../lib/businessClientInvite';

let freshCount = 0;
const WEB_HOSTS = new Set(['docuintelli.com', 'www.docuintelli.com']);
// Settings tabs on the website that have their own screen in the app.
const SETTINGS_SCREENS = new Set(['profile', 'security', 'preferences', 'family', 'devices', 'support']);

// Signing tokens are hex or base64url; anything else (encoded slashes, dots) is refused.
const TOKEN = /^[A-Za-z0-9_-]{1,200}$/;
const firstSegment = (rest: string) => {
  const t = rest.split('/')[0];
  return TOKEN.test(t) ? t : '';
};

/**
 * The screen an incoming link opens. Expo Router calls this through app/+native-intent.tsx for
 * every link, so a website link never lands on "Unmatched Route".
 *
 * `/sign/<token>` is this app's own e-signature; `/firm-sign/<token>` is a firm's request, a
 * different system with a different token. They must never share a screen.
 */
export function routeForLink(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }

  const isWeb = parsed.protocol === 'https:' || parsed.protocol === 'http:';
  // The iOS share extension opens docuintelli://dataUrl=…; the share bridge takes it from the start screen.
  if (parsed.protocol === `${APP_SCHEME}:` && url.includes('dataUrl=')) return '/';
  if (isWeb && !WEB_HOSTS.has(parsed.hostname)) return '/';
  // Dev-client and other schemes are not ours to rewrite.
  if (!isWeb && parsed.protocol !== `${APP_SCHEME}:`) return url;

  // docuintelli://sign/x puts "sign" in the host; https puts it in the path.
  const path = isWeb
    ? parsed.pathname.replace(/^\/+/, '')
    : [parsed.hostname, parsed.pathname.replace(/^\/+/, '')].filter(Boolean).join('/');
  const q = parsed.searchParams;
  const token = q.get('token');

  // Old e-signature emails used the web's hash route.
  const hashSign = parsed.hash.match(/^#\/sign\/([^/?#]+)/)?.[1];
  if (hashSign) return TOKEN.test(hashSign) ? `/esign/sign/${hashSign}` : '/';

  if (path.startsWith('sign/')) {
    const t = firstSegment(path.slice('sign/'.length));
    return t ? `/esign/sign/${t}` : '/';
  }
  if (path.startsWith('firm-sign/')) {
    const t = firstSegment(path.slice('firm-sign/'.length));
    return t ? `/firm-sign/${t}` : '/';
  }
  // Older firm links: /?sign=<token>.
  const legacySign = q.get('sign');
  if (BUSINESS_FEATURES_ENABLED && legacySign) return TOKEN.test(legacySign) ? `/firm-sign/${legacySign}` : '/';

  if (path === 'checkout/success' || path === 'checkout/cancel') return '/billing';
  if (path === 'reset-password') return '/forgot-password';
  if (path === 'emergency-invite') {
    return token ? `/emergency-invite?token=${encodeURIComponent(token)}` : '/';
  }
  // Pages that notification emails link to.
  if (path === 'vault') return q.get('tab') === 'health' ? '/vault?tab=health' : '/vault';
  if (path === 'dashboard') return '/dashboard';
  if (path === 'life-events') return '/life-events';
  if (path === 'financial-insights') return q.get('tab') === 'stockpulse' ? '/stockpulse' : '/financial-insights';
  if (path === 'settings') {
    const tab = q.get('tab');
    if (tab === 'billing' || q.get('billtab')) return '/billing';
    return tab && SETTINGS_SCREENS.has(tab) ? `/settings/${tab}` : '/settings';
  }
  // Client invites are taken by handleDeepLink; the user just lands on home.
  if (path.startsWith('invite/')) return '/';

  // Any other website page has no screen here.
  if (isWeb) return '/';

  // Each Explain link opens its own read, on top of any read already open (A-4).
  if (path === 'explain/new' && !q.has('share')) {
    q.set('fresh', `${Date.now().toString(36)}${(freshCount++).toString(36)}`);
    return `/explain/new?${q.toString()}`;
  }

  // App-scheme links (docuintelli://document/abc) map to routes as they are.
  return `/${path}${parsed.search}`;
}

/** The invite token in a link, from /invite/<token> or the older ?invite=<token>. */
export function inviteTokenOf(url: string): string | null {
  try {
    const u = new URL(url);
    const fromPath = u.pathname.match(/^\/invite\/([^/?#]+)/)?.[1];
    return fromPath ? decodeURIComponent(fromPath) : u.searchParams.get('invite');
  } catch {
    return null;
  }
}

/** Side effects only; routing is in routeForLink. */
export function handleDeepLink(url: string) {
  if (!BUSINESS_FEATURES_ENABLED) return;
  const invite = inviteTokenOf(url);
  if (invite) {
    // Stash, then try at once in case the user is already signed in. Failures are swallowed.
    stashClientInvite(invite).then(() => processClientInvite()).catch(() => {});
  }
  // A firm shared a folder or file (?share=<token>): stash, accept if already signed in, and open it
  // in "From your firms". Not signed in yet → _layout accepts it after sign-in.
  const share = shareTokenOf(url);
  if (share) {
    stashShareInvite(share)
      .then(() => processShareInvite())
      .then((shareId) => {
        if (shareId) router.push({ pathname: '/firm-hub', params: { share: shareId } } as any);
      })
      .catch(() => {});
  }
}

/** The share token in a link (?share=<token>), if it looks like one. */
export function shareTokenOf(url: string): string | null {
  try {
    const t = new URL(url).searchParams.get('share');
    return t && TOKEN.test(t) ? t : null;
  } catch {
    return null;
  }
}

export function setupDeepLinkListener() {
  const subscription = Linking.addEventListener('url', ({ url }) => {
    handleDeepLink(url);
  });

  Linking.getInitialURL().then((url) => {
    if (url) handleDeepLink(url);
  });

  return () => {
    subscription.remove();
  };
}
