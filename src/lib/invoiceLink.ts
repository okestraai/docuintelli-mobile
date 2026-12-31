/**
 * Where an invoice opens. Stripe's PDF embeds anywhere, so it opens in the in-app viewer.
 * Stripe's hosted invoice page refuses to be framed, so on web it opens in a new tab
 * (the old server proxy that re-served Stripe pages from our domain has been removed).
 */
export type InvoiceTarget = { kind: 'inApp' | 'external'; url: string };

export function invoiceTarget(platform: string, invoiceUrl: string, pdfUrl?: string): InvoiceTarget {
  if (pdfUrl) return { kind: 'inApp', url: pdfUrl };
  return { kind: platform === 'web' ? 'external' : 'inApp', url: invoiceUrl };
}
