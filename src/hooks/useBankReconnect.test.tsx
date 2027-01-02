// Repairing a bank connection: the real hook, banner and API client; only the network is faked.
import React from 'react';
import { Platform } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import BankConnectionBanner from '../components/financial/BankConnectionBanner';
import { useBankReconnect } from './useBankReconnect';

jest.mock('../lib/config', () => ({ API_BASE: 'https://api.test' }));
jest.mock('../lib/deviceId', () => ({ getDeviceId: jest.fn().mockResolvedValue('device-1') }));
jest.mock('../lib/auth', () => ({
  auth: { getSession: jest.fn().mockResolvedValue({ data: { session: { access_token: 'jwt' } } }) },
}));

const HOSTED = 'https://secure.plaid.com/hl/x';
const SICK = { item_id: 'item-1', institution_name: 'Sim Bank', status: 'error' };
const reply = (body: unknown, ok = true) => ({ ok, json: async () => body });

let flow: ReturnType<typeof useBankReconnect>;
let fetchMock: jest.Mock;
const onReconnected = jest.fn();
const onFailed = jest.fn();
function Screen() {
  flow = useBankReconnect({ onReconnected, onFailed });
  return <BankConnectionBanner accounts={[SICK, { item_id: 'item-2', institution_name: 'Fine Bank', status: 'healthy' }]} busyItemId={flow.busyItemId} onReconnect={flow.start} />;
}
async function render() {
  let tree!: any;
  await act(async () => { tree = renderer.create(<Screen />); });
  return tree;
}
const buttons = (tree: any) => tree.root.findAll((n: any) => n.props.accessibilityLabel?.startsWith('Reconnect ') && typeof n.props.onPress === 'function');
const tapReconnect = async (tree: any) => { await act(async () => { buttons(tree)[0].props.onPress(); }); };
const urls = () => fetchMock.mock.calls.map(([url]) => url);

beforeEach(() => {
  jest.clearAllMocks();
  fetchMock = jest.fn().mockResolvedValue(reply({ success: true, link_token: 't', hosted_link_url: HOSTED }));
  globalThis.fetch = fetchMock as any;
});
afterEach(() => jest.restoreAllMocks());

describe('reconnecting a bank', () => {
  it('offers it only for the bank that stopped working', async () => {
    const tree = await render();
    expect([...new Set(buttons(tree).map((b: any) => b.props.accessibilityLabel))]).toEqual(['Reconnect Sim Bank']);
  });

  it("shows nothing when every bank is fine", async () => {
    let tree!: any;
    await act(async () => { tree = renderer.create(<BankConnectionBanner accounts={[{ ...SICK, status: 'healthy' }]} busyItemId={null} onReconnect={jest.fn()} />); });
    expect(tree.toJSON()).toBeNull();
  });

  it("opens Plaid's page for that bank, then has the server check it once", async () => {
    const tree = await render();
    await tapReconnect(tree);
    expect(flow.browserUrl).toBe(HOSTED);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ platform: 'mobile' });
    expect(buttons(tree)[0].props.disabled).toBe(true);

    // The in-app browser reports a finish as a redirect and then as a close.
    await act(async () => { await Promise.all([flow.handleClosed(), flow.handleClosed()]); });
    expect(urls()).toEqual(['https://api.test/api/financial/items/item-1/reconnect-token', 'https://api.test/api/financial/items/item-1/reconnected']);
    expect(onReconnected).toHaveBeenCalledTimes(1);
    expect(flow.browserUrl).toBeNull();
    expect(flow.busyItemId).toBeNull();
  });

  it('closing early is not taken for a repair, and it can be tried again', async () => {
    const tree = await render();
    await tapReconnect(tree);
    fetchMock.mockResolvedValueOnce(reply({ error: 'Your bank still needs attention.' }, false));
    await act(async () => { await flow.handleClosed(); });
    expect(onReconnected).not.toHaveBeenCalled();
    expect(onFailed).toHaveBeenCalledWith('Your bank still needs attention.');
    await tapReconnect(tree);
    expect(flow.browserUrl).toBe(HOSTED);
  });

  it('says so when the page cannot be opened', async () => {
    fetchMock.mockResolvedValue(reply({ error: 'Bank linking is unavailable right now. Please try again later.' }, false));
    await tapReconnect(await render());
    expect(onFailed).toHaveBeenCalledWith('Bank linking is unavailable right now. Please try again later.');
    expect(flow.browserUrl).toBeNull();
    expect(flow.busyItemId).toBeNull();
  });

  it('uses a popup on web and checks when it closes', async () => {
    jest.useFakeTimers();
    const os = Platform.OS;
    const popup = { closed: false, close: jest.fn(), location: { href: '' } };
    (globalThis as any).window.open = jest.fn(() => popup);
    Platform.OS = 'web' as any;
    try {
      const tree = await render();
      await tapReconnect(tree);
      expect(popup.location.href).toBe(HOSTED);
      expect(flow.browserUrl).toBeNull();
      popup.closed = true;
      await act(async () => { await jest.advanceTimersByTimeAsync(600); });
      expect(onReconnected).toHaveBeenCalledTimes(1);
    } finally {
      Platform.OS = os;
      jest.useRealTimers();
    }
  });
});
