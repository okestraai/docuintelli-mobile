import React from 'react';
import renderer, { act } from 'react-test-renderer';

const mockParams: { email: string; flow: 'signup' | 'reset' } = { email: 'ada@example.com', flow: 'reset' };
const mockReset = jest.fn();
jest.mock('expo-router', () => ({ router: { push: jest.fn(), replace: jest.fn() }, useLocalSearchParams: () => mockParams }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: { children: React.ReactNode }) => children }));
jest.mock('../utils/navigation', () => ({ goBack: jest.fn() }));
jest.mock('../store/authStore', () => ({ useAuthStore: (pick: (s: unknown) => unknown) => pick({ setSession: jest.fn(), initialize: jest.fn() }) }));
jest.mock('../lib/auth', () => ({
  auth: {}, verifySignupOTP: jest.fn(), sendSignupOTP: jest.fn(), verifyOTP: jest.fn(),
  resetPasswordWithOTP: (...a: unknown[]) => mockReset(...a),
}));

// eslint-disable-next-line import/first
import VerifyOtpScreen from '../../app/(auth)/verify-otp';

const allText = (tree: any) =>
  tree.root.findAll((n: any) => n.type === 'Text' || typeof n.props.children === 'string' || Array.isArray(n.props.children))
    .map((n: any) => [].concat(n.props.children).filter((c) => typeof c === 'string').join('')).join(' ');

async function render() {
  let tree!: any;
  await act(async () => { tree = renderer.create(<VerifyOtpScreen />); });
  return tree;
}

beforeEach(() => { jest.useFakeTimers(); mockReset.mockReset(); mockReset.mockResolvedValue(undefined); });
afterEach(() => { jest.useRealTimers(); });

describe('verify code screen wording', () => {
  it('a password reset does not claim the email has an account', async () => {
    mockParams.flow = 'reset';
    const text = allText(await render());
    expect(text).toContain('If an account exists for');
    expect(text).toContain("we've sent it a 6-digit code.");
    expect(text).not.toContain('We sent a 6-digit code to');
  });

  it('a resent reset code keeps the same if-an-account wording', async () => {
    mockParams.flow = 'reset';
    const tree = await render();
    await act(async () => { jest.advanceTimersByTime(61_000); });
    const resend = tree.root.find((n: any) => typeof n.props.onPress === 'function' && /Resend/i.test(allText({ root: n })));
    await act(async () => { await resend.props.onPress(); });
    expect(mockReset).toHaveBeenCalledWith('ada@example.com');
    expect(allText(tree)).toContain("If an account exists for ada@example.com, we've sent it a new code.");
  });

  it('signup still says the code was sent, since the account was just made', async () => {
    mockParams.flow = 'signup';
    const text = allText(await render());
    expect(text).toContain('We sent a 6-digit code to');
    expect(text).not.toContain('If an account exists');
  });
});
