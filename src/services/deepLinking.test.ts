import { handleDeepLink, inviteTokenOf, routeForLink } from './deepLinking';
import { stashClientInvite } from '../lib/businessClientInvite';

// `/sign/<token>` is this app's own e-signature; `/firm-sign/<token>` is a firm's request. A firm
// token must never reach the e-signature screen.

jest.mock('expo-linking', () => ({ addEventListener: jest.fn(), getInitialURL: jest.fn() }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));
jest.mock('../lib/config', () => ({ APP_SCHEME: 'docuintelli', BUSINESS_FEATURES_ENABLED: true }));
jest.mock('../lib/businessClientInvite', () => ({
  stashClientInvite: jest.fn().mockResolvedValue(undefined),
  processClientInvite: jest.fn().mockResolvedValue(undefined),
  stashShareInvite: jest.fn().mockResolvedValue(undefined),
  processShareInvite: jest.fn().mockResolvedValue('share-1'),
}));

beforeEach(() => jest.clearAllMocks());

describe('routeForLink — shares from other apps', () => {
  it('sends the iOS share extension link to the start screen, where the share bridge takes over', () => {
    expect(routeForLink('docuintelli://dataUrl=docuintelliShareKey#text')).toBe('/');
  });
});

describe('routeForLink — Explain links (A-4)', () => {
  it('gives each new-read link its own id, so it opens over a read already on screen', () => {
    const first = routeForLink('docuintelli://explain/new');
    const second = routeForLink('docuintelli://explain/new');
    expect(first).toMatch(/^\/explain\/new\?fresh=[a-z0-9]+$/);
    expect(second).not.toBe(first);
  });

  it('leaves a link to a shared item as it is', () => {
    expect(routeForLink('docuintelli://explain/new?share=abc')).toBe('/explain/new?share=abc');
  });

  it('leaves links to an existing read as they are', () => {
    expect(routeForLink('docuintelli://explain/read-1')).toBe('/explain/read-1');
  });
});

describe('routeForLink — website links', () => {
  it.each([
    ['https://docuintelli.com/sign/esign-token', '/esign/sign/esign-token'],
    ['https://docuintelli.com/#/sign/old-token', '/esign/sign/old-token'],
    ['https://docuintelli.com/firm-sign/tok-123', '/firm-sign/tok-123'],
    ['https://docuintelli.com/?sign=tok-legacy', '/firm-sign/tok-legacy'],
    ['https://docuintelli.com/emergency-invite?token=e1', '/emergency-invite?token=e1'],
    ['https://docuintelli.com/reset-password?token=r1', '/forgot-password'],
    ['https://docuintelli.com/vault', '/vault'],
    ['https://docuintelli.com/vault?cloud_connected=1', '/vault'],
    ['https://docuintelli.com/vault?tab=health', '/vault?tab=health'],
    ['https://docuintelli.com/vault?tab=signatures', '/vault'],
    ['https://docuintelli.com/dashboard', '/dashboard'],
    ['https://docuintelli.com/life-events', '/life-events'],
    ['https://docuintelli.com/financial-insights', '/financial-insights'],
    ['https://docuintelli.com/financial-insights?tab=stockpulse', '/stockpulse'],
    ['https://docuintelli.com/settings', '/settings'],
    ['https://docuintelli.com/settings?tab=billing', '/billing'],
    ['https://docuintelli.com/settings?tab=billing&billtab=subscription', '/billing'],
    ['https://docuintelli.com/settings?billtab=subscription', '/billing'],
    ['https://docuintelli.com/settings?tab=devices', '/settings/devices'],
    ['https://docuintelli.com/settings?tab=../x', '/settings'],
    ['https://docuintelli.com/invite/inv-1', '/'],
    ['https://www.docuintelli.com/sign/w1', '/esign/sign/w1'],
  ])('%s opens %s', (url, route) => {
    expect(routeForLink(url)).toBe(route);
  });

  it.each([
    'https://docuintelli.com/pricing',
    'https://docuintelli.com/hosted/invoice/x',
    'https://docuintelli.com/',
    'https://docuintelli.com/sign/',
    'https://docuintelli.com/firm-sign/',
    'https://evil.example/sign/x',
    'https://docuintelli.com/sign/..%2F..%2Fapi%2Fx',
    'https://docuintelli.com/firm-sign/a%2Fb',
    'https://docuintelli.com/#/sign/..%2Fx',
    'https://docuintelli.com/?sign=a/b',
  ])('%s opens home instead of an error screen', (url) => {
    expect(routeForLink(url)).toBe('/');
  });

  it('never sends a firm token to the e-signature screen', () => {
    expect(routeForLink('https://docuintelli.com/firm-sign/tok-123')).not.toContain('esign');
  });
});

describe('routeForLink — app links', () => {
  it.each([
    ['docuintelli://sign/t1', '/esign/sign/t1'],
    ['docuintelli://checkout/success', '/billing'],
    ['docuintelli://checkout/cancel', '/billing'],
    ['docuintelli://document/abc', '/document/abc'],
    ['docuintelli://document/abc?tab=info', '/document/abc?tab=info'],
  ])('%s opens %s', (url, route) => {
    expect(routeForLink(url)).toBe(route);
  });

  it('leaves other schemes and plain paths alone', () => {
    const dev = 'exp+docuintelli://expo-development-client/?url=http%3A%2F%2F10.0.2.2%3A8081';
    expect(routeForLink(dev)).toBe(dev);
    expect(routeForLink('/document/abc')).toBe('/document/abc');
  });
});

describe('client invites', () => {
  it('reads the token from /invite/<token> and the older ?invite=', () => {
    expect(inviteTokenOf('https://docuintelli.com/invite/inv-1')).toBe('inv-1');
    expect(inviteTokenOf('https://docuintelli.com/?invite=inv-2')).toBe('inv-2');
    expect(inviteTokenOf('https://docuintelli.com/vault')).toBeNull();
  });

  it('stashes the invite when a link arrives', () => {
    handleDeepLink('https://docuintelli.com/invite/inv-1');
    expect(stashClientInvite).toHaveBeenCalledWith('inv-1');
  });

  it('does nothing for other links', () => {
    handleDeepLink('https://docuintelli.com/sign/t');
    expect(stashClientInvite).not.toHaveBeenCalled();
  });
});

describe('handleDeepLink — a firm shared a folder or file (?share=)', () => {
  const push = () => (jest.requireMock('expo-router') as { router: { push: jest.Mock } }).router.push;
  const invite = () => jest.requireMock('../lib/businessClientInvite') as Record<string, jest.Mock>;

  it('stashes the token, accepts it, and opens the firm hub on that share', async () => {
    handleDeepLink('https://docuintelli.com/?share=tok-share');
    await new Promise((r) => setTimeout(r, 0));
    expect(invite().stashShareInvite).toHaveBeenCalledWith('tok-share');
    expect(push()).toHaveBeenCalledWith({ pathname: '/firm-hub', params: { share: 'share-1' } });
  });

  it('stays put when the share could not be accepted yet (e.g. not signed in)', async () => {
    invite().processShareInvite.mockResolvedValueOnce(null);
    handleDeepLink('https://docuintelli.com/?share=tok-share');
    await new Promise((r) => setTimeout(r, 0));
    expect(push()).not.toHaveBeenCalled();
  });

  it('ignores a malformed token', () => {
    handleDeepLink('https://docuintelli.com/?share=..%2Fx');
    expect(invite().stashShareInvite).not.toHaveBeenCalled();
  });
});
