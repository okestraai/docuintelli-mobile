import { invoiceTarget } from './invoiceLink';

describe('invoiceTarget', () => {
  it('opens the PDF in the in-app viewer on every platform', () => {
    expect(invoiceTarget('web', 'https://invoice.stripe.com/i/x', 'https://pay.stripe.com/x.pdf'))
      .toEqual({ kind: 'inApp', url: 'https://pay.stripe.com/x.pdf' });
    expect(invoiceTarget('ios', 'https://invoice.stripe.com/i/x', 'https://pay.stripe.com/x.pdf').kind).toBe('inApp');
  });

  it('opens the hosted invoice page in a new tab on web, never through a proxy', () => {
    const t = invoiceTarget('web', 'https://invoice.stripe.com/i/x');
    expect(t).toEqual({ kind: 'external', url: 'https://invoice.stripe.com/i/x' });
    expect(t.url).not.toContain('stripe-proxy');
  });

  it('keeps the hosted page in the in-app browser on native', () => {
    expect(invoiceTarget('android', 'https://invoice.stripe.com/i/x')).toEqual({ kind: 'inApp', url: 'https://invoice.stripe.com/i/x' });
  });
});
