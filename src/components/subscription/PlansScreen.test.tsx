import React from 'react';
import renderer, { act } from 'react-test-renderer';
import PlansScreen from './PlansScreen';

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn(), removeItem: jest.fn() }));
jest.mock('../../lib/auth', () => ({ auth: { getSession: jest.fn() } }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null } }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: { children: React.ReactNode }) => children }));
jest.mock('../StorageBar', () => () => null);
jest.mock('../ui/KeyboardScrollView', () => jest.requireActual('react-native').ScrollView);
jest.mock('../../store/authStore', () => ({ useAuthStore: (pick: (s: unknown) => unknown) => pick({ user: { email: 'ada@example.com', user_metadata: { display_name: 'Ada' } } }) }));
const mockFacts = { storageBased: true, storageLimitMB: 10, aiQuestions: 100, esignPerMonth: 1, esignSigners: 1 };
jest.mock('../../lib/freePlan', () => ({ useFreePlan: () => mockFacts }));
const mockApi = { getMyUpgradeRequest: jest.fn(), sendUpgradeRequest: jest.fn() };
jest.mock('../../lib/upgradeRequestsApi', () => {
  const actual = jest.requireActual('../../lib/upgradeRequestsApi');
  return { ...actual, getMyUpgradeRequest: (...a: unknown[]) => mockApi.getMyUpgradeRequest(...a), sendUpgradeRequest: (...a: unknown[]) => mockApi.sendUpgradeRequest(...a) };
});

const allText = (tree: any) =>
  tree.root.findAll((n: any) => typeof n.props.children === 'string' || Array.isArray(n.props.children))
    .map((n: any) => [].concat(n.props.children).filter((c) => typeof c === 'string' || typeof c === 'number').join('')).join(' | ');

async function render(plan = 'free') {
  let tree!: any;
  await act(async () => { tree = renderer.create(<PlansScreen currentPlan={plan} />); });
  return tree;
}
const pressByTitle = async (tree: any, title: string) => {
  const button = tree.root.find((n: any) => n.props.title === title && typeof n.props.onPress === 'function');
  await act(async () => { button.props.onPress(); });
};

beforeEach(() => {
  mockFacts.storageBased = true;
  mockApi.getMyUpgradeRequest.mockReset();
  mockApi.getMyUpgradeRequest.mockResolvedValue(null);
  mockApi.sendUpgradeRequest.mockReset();
});

describe('PlansScreen', () => {
  it('lists Starter from the live settings with no price for Premium', async () => {
    const text = allText(await render());
    expect(text).toContain('100 AI questions a day');
    expect(text).toContain('1 e-signature request a month');
    expect(text).toContain('Bank links and financial insights');
    expect(text).toContain('Family sharing for up to 5 people');
    expect(text).toContain('Use it on up to 3 devices (5 with family)');
    expect(text).not.toMatch(/\$\d/);
  });

  it('lists only the base features while the storage-based plan is off', async () => {
    mockFacts.storageBased = false;
    const text = allText(await render());
    expect(text).toContain('100 AI questions a day');
    expect(text).not.toContain('Google Drive');
  });

  it('sends a request with the chosen features and thanks the person', async () => {
    mockApi.sendUpgradeRequest.mockResolvedValue({ id: 'r1', status: 'new', features: ['family'], created_at: '2026-11-28T10:00:00Z' });
    const tree = await render();
    await pressByTitle(tree, 'Get Premium');
    const family = tree.root.find((n: any) => n.props.accessibilityLabel === 'Family sharing' && typeof n.props.onPress === 'function');
    await act(async () => { family.props.onPress(); });
    await pressByTitle(tree, 'Send');
    expect(mockApi.sendUpgradeRequest).toHaveBeenCalledWith({ name: 'Ada', email: 'ada@example.com', phone: '', features: ['family'], message: '' });
    expect(allText(tree)).toContain('Thanks. We’ll get back to you by email.');
  });

  it('asks for a feature or a message before sending', async () => {
    const tree = await render();
    await pressByTitle(tree, 'Get Premium');
    await pressByTitle(tree, 'Send');
    expect(mockApi.sendUpgradeRequest).not.toHaveBeenCalled();
    expect(allText(tree)).toContain('Choose at least one feature or write a message.');
  });

  it('shows an open request instead of the button', async () => {
    mockApi.getMyUpgradeRequest.mockResolvedValue({ id: 'r1', status: 'contacted', features: [], created_at: '2026-11-20T10:00:00Z' });
    const tree = await render();
    expect(allText(tree)).toContain('We have your request from');
    expect(tree.root.findAll((n: any) => n.props.title === 'Get Premium')).toHaveLength(0);
  });

  it('marks Premium as the plan for someone already on it, with no form', async () => {
    const tree = await render('pro');
    expect(tree.root.findAll((n: any) => n.props.title === 'Get Premium')).toHaveLength(0);
    expect(mockApi.getMyUpgradeRequest).not.toHaveBeenCalled();
  });
});
