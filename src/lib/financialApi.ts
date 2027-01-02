/**
 * Financial Insights API helpers — ported from web (src/lib/financialApi.ts)
 * Reuses all existing backend endpoints at /api/financial/*
 */
import { auth } from './auth';
import { API_BASE } from './config';
import { getDeviceId } from './deviceId';

// ── Helpers ─────────────────────────────────────────────────────

async function backendHeaders(accessToken: string): Promise<Record<string, string>> {
  const deviceId = await getDeviceId();
  return {
    Authorization: `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
    'X-Device-ID': deviceId,
  };
}

async function getSession() {
  const { data: { session } } = await auth.getSession();
  if (!session) throw new Error('Not authenticated');
  return session;
}

// ── Types ───────────────────────────────────────────────────────

export interface AccountSummary {
  account_id: string;
  name: string;
  type: string;
  subtype: string;
  mask: string;
  current_balance: number;
  currency: string;
}

export interface CategoryBreakdown {
  category: string;
  category_key: string;
  total: number;
  percentage: number;
  transaction_count: number;
  monthly_average: number;
}

export interface RecurringBill {
  name: string;
  merchant: string | null;
  merchant_stem: string;
  amount: number;
  monthly_amount: number;
  frequency: string;
  category: string;
  last_date: string;
  next_expected: string;
  /** How many payments the rhythm was read from, counted by distinct date. */
  occurrences: number;
  user_tags: string[];
}

export interface IncomeStream {
  source: string;
  merchant_stem: string;
  average_amount: number;
  monthly_amount: number;
  frequency: string;
  is_salary: boolean;
  user_tags: string[];
  last_date: string;
}

export interface MonthlyAverage {
  month: string;
  income: number;
  expenses: number;
  net: number;
}

export interface ActionItem {
  priority: 'high' | 'medium' | 'low';
  title: string;
  description: string;
  potential_savings?: number;
}

export interface FinancialSummary {
  accounts: AccountSummary[];
  spending_by_category: CategoryBreakdown[];
  recurring_bills: RecurringBill[];
  income_streams: IncomeStream[];
  monthly_averages: MonthlyAverage[];
  insights: string[];
  account_analysis?: Record<string, string[]>;
  action_plan: ActionItem[];
  ai_recommendations?: string;
  total_balance: number;
  monthly_income: number;
  monthly_expenses: number;
  net_cash_flow: number;
  /** Months of history the monthly figures are averaged over. Older payloads omit it. */
  months_observed?: number;
  /** Every source of money in for one whole month. Older payloads omit it. */
  inflow_sources?: InflowSource[];
  /** Which month those amounts cover (YYYY-MM) — the most recent complete one. */
  inflow_period?: string;
}

/**
 * One source of money in. `total_received` is what arrived over the window, not a monthly
 * rate — only amounts add up, and summed across sources they equal what the trends chart
 * plots and what the Monthly Income card averages.
 *
 * A payer can appear more than once: its recurring rhythm, and whatever it sent that fell
 * outside that rhythm.
 */
export interface InflowSource {
  source: string;
  merchant_stem: string;
  total_received: number;
  occurrences: number;
  first_date: string;
  last_date: string;
  is_recurring: boolean;
  frequency?: string;
  average_amount?: number;
  /** Recurring only — when the next payment is due, from the genuinely latest one. */
  next_expected?: string;
  /** Recurring only — the rhythm was real but has stopped; the last payment's date. */
  ended_on?: string;
  kind_tag?: string;
  is_salary: boolean;
  user_tags: string[];
}

export type TransactionClassification = 'income' | 'expense' | 'transfer' | 'ignore';

export interface TransactionDetail {
  transaction_id: string;
  name: string;
  merchant_name: string | null;
  amount: number;
  date: string;
  category_detailed: string | null;
  user_tags: string[];
  classification?: TransactionClassification;
  heuristic_classification?: TransactionClassification;
}

export interface DetectedLoanPrompt {
  id: string;
  loan_type: string;
  display_name: string;
  merchant_name: string;
  estimated_monthly_payment: number;
  confidence: number;
  last_payment_date: string;
  frequency: string;
  prompt_text: string;
}

export interface PayoffScenario {
  extra_monthly: number;
  months_remaining: number;
  total_interest: number;
  months_saved: number;
  interest_saved: number;
}

export interface LoanAnalysis {
  extracted_data: {
    loan_amount: number | null;
    interest_rate: number | null;
    term_months: number | null;
    remaining_balance: number | null;
    monthly_payment: number | null;
    origination_date: string | null;
    maturity_date: string | null;
    lender_name: string | null;
  };
  analysis_text: string;
  payoff_timeline: {
    current_months_remaining: number;
    current_total_interest: number;
    scenarios: PayoffScenario[];
  } | null;
  refinancing_analysis: {
    potential_savings: number | null;
    break_even_months: number | null;
    recommendation: string;
  } | null;
}

// ── API Functions ───────────────────────────────────────────────

/** Create a Plaid Link token (always requests Hosted Link + DB-backed mapping) */
export async function createLinkToken(): Promise<{ link_token: string; hosted_link_url?: string }> {
  const session = await getSession();
  const headers = await backendHeaders(session.access_token);
  const res = await fetch(`${API_BASE}/api/financial/link-token`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ platform: 'mobile' }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to create link token' }));
    throw new Error(err.error || err.message);
  }

  const data = await res.json();
  return { link_token: data.link_token, hosted_link_url: data.hosted_link_url };
}

/** Exchange Plaid public token */
export async function exchangePublicToken(
  publicToken: string,
  institutionName: string,
): Promise<{
  item_id: string;
  accounts: any[];
}> {
  const session = await getSession();
  const headers = await backendHeaders(session.access_token);
  const res = await fetch(`${API_BASE}/api/financial/exchange-token`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ public_token: publicToken, institution_name: institutionName }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to connect bank' }));
    throw new Error(err.error || err.message);
  }

  return res.json();
}

/** Get individual transactions for a spending category */
/** A date range, as YYYY-MM-DD. */
export interface DateRange { start: string; end: string }

/**
 * Everything the three period-scoped sections report, for one window.
 *
 * One call rather than three: they are three readings of the same ledger, and separate calls
 * could each land on a different moment's data, leaving a category, a bill and an inflow
 * describing slightly different worlds under a single date range.
 */
export async function getPeriodAnalysis(range: DateRange): Promise<{
  spending: { categories: CategoryBreakdown[]; total: number; months_observed: number };
  bills: { bills: RecurringBill[]; total_monthly_equivalent: number };
  inflow: { sources: InflowSource[]; total_received: number };
  window_days: number;
}> {
  const session = await getSession();
  const headers = await backendHeaders(session.access_token);
  const res = await fetch(
    `${API_BASE}/api/financial/period?start=${range.start}&end=${range.end}`,
    { headers },
  );

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to load this period' }));
    throw new Error(err.error || err.message);
  }

  return res.json();
}

export async function getTransactionsByCategory(
  category: string,
  range?: DateRange,
): Promise<TransactionDetail[]> {
  const session = await getSession();
  const headers = await backendHeaders(session.access_token);
  const rangeQuery = range ? `&start=${range.start}&end=${range.end}` : '';
  const res = await fetch(
    `${API_BASE}/api/financial/transactions-by-category?category=${encodeURIComponent(category)}${rangeQuery}`,
    { headers },
  );

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to load transactions' }));
    throw new Error(err.error || err.message);
  }

  const data = await res.json();
  return data.transactions || [];
}

/** Get financial summary */
export async function getFinancialSummary(): Promise<FinancialSummary> {
  const session = await getSession();
  const headers = await backendHeaders(session.access_token);
  const res = await fetch(`${API_BASE}/api/financial/summary`, { headers });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to load summary' }));
    throw new Error(err.error || err.message);
  }

  return res.json();
}

/** Get connected accounts (pass fresh=true to bypass Redis cache during polling) */
export async function getConnectedAccounts(fresh?: boolean): Promise<any[]> {
  const session = await getSession();
  const headers = await backendHeaders(session.access_token);
  const url = `${API_BASE}/api/financial/accounts${fresh ? '?fresh=1' : ''}`;
  const res = await fetch(url, { headers });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to load accounts' }));
    throw new Error(err.error || err.message);
  }

  const data = await res.json();
  return data.accounts || [];
}

async function postForItem(itemId: string, action: string, body: object, failure: string) {
  const session = await getSession();
  const res = await fetch(`${API_BASE}/api/financial/items/${encodeURIComponent(itemId)}/${action}`, {
    method: 'POST',
    headers: await backendHeaders(session.access_token),
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || failure);
  return data;
}

/** Plaid's hosted page that repairs this bank connection. */
export async function createReconnectLink(itemId: string): Promise<string> {
  const { hosted_link_url } = await postForItem(itemId, 'reconnect-token', { platform: 'mobile' }, 'Failed to start reconnecting');
  if (!hosted_link_url) throw new Error("Reconnecting isn't available in the app right now. Please try again later.");
  return hosted_link_url;
}

/** The person left Plaid's page: the server checks with the bank and clears the warning, or this throws if it still needs attention. */
export async function confirmReconnected(itemId: string): Promise<void> {
  await postForItem(itemId, 'reconnected', {}, "We couldn't confirm the connection. Please try again.");
}

/** Sync transactions manually */
export async function syncTransactions(itemId: string): Promise<{ added: number }> {
  const session = await getSession();
  const headers = await backendHeaders(session.access_token);
  const res = await fetch(`${API_BASE}/api/financial/sync`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ item_id: itemId }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Sync failed' }));
    throw new Error(err.error || err.message);
  }

  return res.json();
}

/** Disconnect a bank account */
export async function disconnectBankAccount(itemId: string): Promise<void> {
  const session = await getSession();
  const headers = await backendHeaders(session.access_token);
  const res = await fetch(`${API_BASE}/api/financial/disconnect/${itemId}`, {
    method: 'DELETE',
    headers,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to disconnect' }));
    throw new Error(err.error || err.message);
  }
}

/** Get detected loan prompts */
export async function getDetectedLoans(): Promise<DetectedLoanPrompt[]> {
  const session = await getSession();
  const headers = await backendHeaders(session.access_token);
  const res = await fetch(`${API_BASE}/api/financial/detected-loans`, { headers });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to detect loans' }));
    throw new Error(err.error || err.message);
  }

  const data = await res.json();
  return data.detected_loans || [];
}

/** Dismiss a detected loan prompt */
export async function dismissDetectedLoan(loanId: string): Promise<void> {
  const session = await getSession();
  const headers = await backendHeaders(session.access_token);
  const res = await fetch(`${API_BASE}/api/financial/detected-loans/${loanId}/dismiss`, {
    method: 'POST',
    headers,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to dismiss' }));
    throw new Error(err.error || err.message);
  }
}

/** Link an uploaded document to a detected loan */
export async function linkDocumentToLoan(loanId: string, documentId: string): Promise<void> {
  const session = await getSession();
  const headers = await backendHeaders(session.access_token);
  const res = await fetch(`${API_BASE}/api/financial/detected-loans/${loanId}/link-document`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ document_id: documentId }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to link document' }));
    throw new Error(err.error || err.message);
  }
}

/** Get analyzed loans (ones with linked documents) */
export interface AnalyzedLoan {
  id: string;
  loan_type: string;
  display_name: string;
  merchant_name: string;
  estimated_monthly_payment: number;
  frequency: string;
  confidence: number;
  document_id: string;
}

export async function getAnalyzedLoans(): Promise<AnalyzedLoan[]> {
  const session = await getSession();
  const headers = await backendHeaders(session.access_token);
  const res = await fetch(`${API_BASE}/api/financial/analyzed-loans`, { headers });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to fetch analyzed loans' }));
    throw new Error(err.error || err.message);
  }

  const data = await res.json();
  return data.analyzed_loans || [];
}

/** Get loan analysis for a detected loan */
export async function getLoanAnalysis(detectedLoanId: string): Promise<LoanAnalysis | null> {
  const session = await getSession();
  const headers = await backendHeaders(session.access_token);
  const res = await fetch(`${API_BASE}/api/financial/loan-analysis/${detectedLoanId}`, { headers });

  if (res.status === 404) return null;

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to load analysis' }));
    throw new Error(err.error || err.message);
  }

  const data = await res.json();
  return data.analysis || null;
}

/** Commit account selection after Plaid Link + modal */
export async function commitAccountSelection(
  selectedAccountIds: string[],
): Promise<{ kept: number; removed: number }> {
  const session = await getSession();
  const headers = await backendHeaders(session.access_token);
  const res = await fetch(`${API_BASE}/api/financial/commit-account-selection`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ selected_account_ids: selectedAccountIds }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to save account selection' }));
    throw new Error(err.error || err.message);
  }

  return res.json();
}

/** Cancel a recently created Plaid connection (removes item + accounts) */
export async function cancelConnection(itemId: string): Promise<void> {
  const session = await getSession();
  const headers = await backendHeaders(session.access_token);
  const res = await fetch(`${API_BASE}/api/financial/cancel-connection`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ item_id: itemId }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to cancel connection' }));
    throw new Error(err.error || err.message);
  }
}

// ── Transaction & Income Tagging ────────────────────────────────

/** Get predefined tag options */
export async function getTagOptions(): Promise<{ transaction_tags: string[]; income_tags: string[]; bill_tags: string[] }> {
  const session = await getSession();
  const headers = await backendHeaders(session.access_token);
  const res = await fetch(`${API_BASE}/api/financial/tag-options`, { headers });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to load tag options' }));
    throw new Error(err.error || err.message);
  }

  return res.json();
}

/** Add a tag to a transaction */
export async function addTransactionTag(transactionId: string, tag: string): Promise<void> {
  const session = await getSession();
  const headers = await backendHeaders(session.access_token);
  const res = await fetch(
    `${API_BASE}/api/financial/transactions/${encodeURIComponent(transactionId)}/tags`,
    { method: 'POST', headers, body: JSON.stringify({ tag }) },
  );

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to add tag' }));
    throw new Error(err.error || err.message);
  }
}

/** Remove a tag from a transaction */
export async function removeTransactionTag(transactionId: string, tag: string): Promise<void> {
  const session = await getSession();
  const headers = await backendHeaders(session.access_token);
  const res = await fetch(
    `${API_BASE}/api/financial/transactions/${encodeURIComponent(transactionId)}/tags/${encodeURIComponent(tag)}`,
    { method: 'DELETE', headers },
  );

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to remove tag' }));
    throw new Error(err.error || err.message);
  }
}

/** Add/update a tag on an income stream */
export async function addIncomeStreamTag(
  merchantStem: string,
  tag: string,
  isSalaryOverride?: boolean,
): Promise<void> {
  const session = await getSession();
  const headers = await backendHeaders(session.access_token);
  const res = await fetch(`${API_BASE}/api/financial/income-streams/tags`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      merchant_stem: merchantStem,
      tag,
      ...(isSalaryOverride !== undefined && { is_salary_override: isSalaryOverride }),
    }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to set income tag' }));
    throw new Error(err.error || err.message);
  }
}

/** Remove a tag from an income stream */
export async function removeIncomeStreamTag(merchantStem: string, tag: string): Promise<void> {
  const session = await getSession();
  const headers = await backendHeaders(session.access_token);
  const res = await fetch(`${API_BASE}/api/financial/income-streams/tags`, {
    method: 'DELETE',
    headers,
    body: JSON.stringify({ merchant_stem: merchantStem, tag }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to remove income tag' }));
    throw new Error(err.error || err.message);
  }
}

// ── Transaction Classification ─────────────────────────────────

/** Set or update how a transaction is classified */
export async function setTransactionClassification(
  transactionId: string,
  classification: TransactionClassification,
): Promise<void> {
  const session = await getSession();
  const headers = await backendHeaders(session.access_token);
  const res = await fetch(
    `${API_BASE}/api/financial/transactions/${encodeURIComponent(transactionId)}/classification`,
    {
      method: 'PUT',
      headers,
      body: JSON.stringify({ classification }),
    },
  );

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to set classification' }));
    throw new Error(err.error || err.message);
  }
}

/** Remove a classification override (revert to auto) */
export async function removeTransactionClassification(transactionId: string): Promise<void> {
  const session = await getSession();
  const headers = await backendHeaders(session.access_token);
  const res = await fetch(
    `${API_BASE}/api/financial/transactions/${encodeURIComponent(transactionId)}/classification`,
    {
      method: 'DELETE',
      headers,
    },
  );

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to remove classification' }));
    throw new Error(err.error || err.message);
  }
}

// ── Income Stream / Recurring Bill Removal ─────────────────────

/**
 * Remove a wrongly-detected income stream by reclassifying its merchant's transactions.
 * 'transfer' = money movement (not income); 'ignore' = exclude from all analysis.
 * Trains the classifier for future syncs.
 */
export async function reclassifyIncomeStream(
  merchantStem: string,
  classification: 'transfer' | 'ignore',
): Promise<void> {
  const session = await getSession();
  const headers = await backendHeaders(session.access_token);
  const res = await fetch(`${API_BASE}/api/financial/income-streams/reclassify`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ merchant_stem: merchantStem, classification }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to remove income stream' }));
    throw new Error(err.error || err.message);
  }
}

/** Remove a wrongly-detected recurring bill from the list (spending totals unaffected) */
export async function dismissRecurringBill(merchantStem: string): Promise<void> {
  const session = await getSession();
  const headers = await backendHeaders(session.access_token);
  const res = await fetch(`${API_BASE}/api/financial/recurring-bills/dismiss`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ merchant_stem: merchantStem }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to remove recurring bill' }));
    throw new Error(err.error || err.message);
  }
}
