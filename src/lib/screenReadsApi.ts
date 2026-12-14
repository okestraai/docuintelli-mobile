import AsyncStorage from '@react-native-async-storage/async-storage';
import type { ServerOcrCopy } from './screenshotText';
import type { NotificationPromptCopy } from '../services/pushNotifications';
// "Explain this": the app's side of /api/v1/screen-reads. Messages, limits and copy all come from the API.
import { Platform } from 'react-native';
import { auth } from './auth';
import { API_BASE } from './config';
import { getDeviceId } from './deviceId';

export type ReadStatus = 'processing' | 'ready' | 'failed' | 'blocked';
export type Severity = 'high' | 'medium' | 'low';

export interface ScreenReadError {
  code: string;
  message: string;
  retryable: boolean;
  details?: { teaser?: { doc_kind: string | null; red_flag_count: number; message: string }; limit?: number | null; used?: number };
}

export interface RedFlag {
  category: string;
  category_label: string;
  severity: Severity;
  clause_quote: string;
  why_it_matters: string;
}

export interface ScreenRead {
  id: string;
  status: ReadStatus;
  error: ScreenReadError | null;
  disclaimer: string;
  created_at: string;
  expires_at: string | null;
  saved_document_id: string | null;
  source: { entry: string; platform: string; input: 'text' | 'url' | 'page' | 'images' | 'file'; url_domain?: string; label?: string };
  progress_steps?: string[];
  title?: string;
  doc_kind?: string | null;
  doc_kind_label?: string;
  completeness?: string | null;
  summary?: string;
  key_points?: string[];
  red_flags?: RedFlag[];
  obligations?: { what: string; when: string | null; amount: string | null }[];
  opt_outs?: string[];
  short_form?: boolean;
  reading_time_saved_sec?: number;
  banners?: { code: string; message: string }[];
  questions?: { question: string; answer: string; asked_at: string }[];
  keep_text?: string;
  added?: { input: 'text' | 'url' | 'page' | 'images' | 'file'; label: string }[];
  add_more?: { allowed: boolean; reason: string | null };
  add_error?: ScreenReadError | null;
}

export interface ScreenReadListItem {
  id: string;
  status: ReadStatus;
  title: string | null;
  doc_kind: string | null;
  red_flag_count: number | null;
  error_code: string | null;
  created_at: string;
  expires_at: string | null;
  saved_document_id: string | null;
  source_label?: string;
  status_text?: string;
  keep_text?: string;
}

export type InputMode = 'text' | 'link' | 'screenshots' | 'file';

/** Wording for Android screen capture; the notification part is also kept on the phone for the native side. */
export interface CaptureCopy {
  start_label: string;
  start_hint: string;
  shortcut_label?: string;
  explainer: { title: string; points: string[]; permission_note: string; start_label: string; cancel_label: string };
  add_tile_label: string;
  add_tile_hint: string;
  notifications_needed: string;
  open_settings_label?: string;
  notification: Record<string, string>;
  blocked: string;
  nothing: string;
  message_label: string;
  message_label_one: string;
}

export interface ScreenReaderConfig {
  enabled: boolean;
  /** Android live screen capture is on (needs Explain on too). */
  capture_enabled?: boolean;
  quota: { mode: 'allowance' | 'ai_questions'; limit: number | null; used: number; remaining: number | null };
  paywall_teaser: boolean;
  retention_hours: number;
  server_ocr_other_scripts: boolean;
  /** Body fields this server reads, such as screenshot_texts and page_text. */
  accepts?: string[];
  limits: { max_text_chars: number; max_raw_bytes: number; max_images: number; max_image_edge_px: number; short_text_chars: number; max_question_chars: number; max_request_bytes: number; max_additions?: number; max_file_bytes?: number };
  copy: { title: string; subtitle: string; privacy_note: string; disclaimer: string; quota_text: string | null; placeholder?: string; question_placeholder?: string; input_modes?: { id: InputMode; label: string; placeholder: string }[]; history_title?: string; add_more_label?: string; add_more_placeholder?: string; add_more_hint?: string; history_empty?: string; file_types_hint?: string; shared_note?: string; share_picker?: { title: string; images_label: string; image_label?: string }; share_queue?: { waiting: string; waiting_one: string; pending?: string; pending_one?: string; next_label: string; removed: string; removed_one: string }; unavailable?: string; share_tip?: { title: string; steps: string[]; dismiss_label: string }; share_shortcut_label?: string; notify_prompts?: { slow_read?: NotificationPromptCopy; reminder?: NotificationPromptCopy }; share_explainer?: { title: string; points: string[]; continue_label: string; cancel_label: string }; capture?: CaptureCopy; offline_waiting?: string; reminder?: ReminderCopy; pdf_password?: { title: string; hint: string; placeholder: string; submit_label: string }; server_ocr?: ServerOcrCopy };
}

/** The only text the app writes itself: what to say when the API can't be reached at all. */
/** Shown, until the API's own wording has loaded, while a send waits for the network (N-1). */
export const OFFLINE_WAITING = "You're offline. We'll read this as soon as you're connected.";
export const OFFLINE_MESSAGE = "You're offline or we couldn't reach DocuIntelli. Check your connection and try again.";

export class ScreenReadFailure extends Error {
  constructor(message: string, public code: string, public status: number, public retryAfterSec?: number, public details?: ScreenReadError['details'], public upgradeRequired = false) {
    super(message);
  }
}

const MAX_BUSY_RETRIES = 3;

/** Waits out a rate limit and tries again by itself (Q-3), telling the person how long. */
export async function retryWhenBusy<T>(run: () => Promise<T>, onWait: (message: string) => void, wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Promise<T> {
  for (let tries = 0; ; tries++) {
    try {
      return await run();
    } catch (e) {
      if (!(e instanceof ScreenReadFailure) || e.code !== 'SR_RATE_LIMITED' || tries >= MAX_BUSY_RETRIES) throw e;
      const sec = e.retryAfterSec ?? 20;
      onWait(`${e.message} (${sec}s)`);
      await wait(sec * 1000);
    }
  }
}

async function call<T>(path: string, init: RequestInit & { idempotencyKey?: string } = {}): Promise<{ data: T; meta: Record<string, unknown> }> {
  const { data: { session } } = await auth.getSession();
  if (!session) throw new ScreenReadFailure('Please sign in again.', 'SIGNED_OUT', 401);
  const headers: Record<string, string> = {
    Authorization: `Bearer ${session.access_token}`,
    'Content-Type': 'application/json',
    'X-Device-ID': await getDeviceId(),
  };
  if (init.idempotencyKey) headers['Idempotency-Key'] = init.idempotencyKey;
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api/v1/screen-reads${path}`, { ...init, headers });
  } catch {
    throw new ScreenReadFailure(OFFLINE_MESSAGE, 'OFFLINE', 0);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Screen-read errors use { error: { code, message } }; older middleware answers { code, message }.
    const err = body?.error && typeof body.error === 'object' ? body.error : body;
    const retryAfter = Number(res.headers.get('Retry-After')) || undefined;
    // Plan limits (documents, tokens, AI questions) say upgrade_required, so the chat can offer Upgrade.
    const upgrade = body?.upgrade_required === true || err?.code === 'SR_QUOTA_EXCEEDED';
    throw new ScreenReadFailure(err?.message || (typeof body?.error === 'string' ? body.error : OFFLINE_MESSAGE), err?.code || `HTTP_${res.status}`, res.status, retryAfter, err?.details, upgrade);
  }
  return { data: body.data as T, meta: body.meta ?? {} };
}

export function platformName(): 'ios' | 'android' | 'web' {
  return Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web';
}

/** A fresh key per submit, so a retry after a dropped connection never makes a second read. */
export function newIdempotencyKey(): string {
  return `app-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export interface NewReadInput {
  text?: string;
  url?: string;
  /** Base64 JPEG screenshots, already downscaled on the device. */
  images?: string[];
  /** Text read from each screenshot on the phone, sent instead of the images. */
  screenshot_texts?: string[];
  /** A web page's own text from the browser, read instead of fetching url. */
  page_text?: string;
  /** A shared document; the server works out its type from the bytes. */
  /** password is for a locked PDF only and is never stored. */
  file?: { name: string; data: string; password?: string };
  /** How the content arrived: pasted in the app, shared from another app, or selected text. */
  source?: { entry: 'paste' | 'share' | 'select' | 'capture'; app?: string };
  /** Set on a send that waited for the network (N-1), so the server pushes when it's ready. */
  notify_when_ready?: boolean;
}

export async function createScreenRead(input: NewReadInput, idempotencyKey = newIdempotencyKey()): Promise<{ id: string; status: ReadStatus; existing: boolean }> {
  const { data, meta } = await call<{ id: string; status: ReadStatus }>('', {
    method: 'POST',
    body: JSON.stringify({ ...input, source: { entry: input.source?.entry ?? 'paste', app: input.source?.app, platform: platformName() } }),
    idempotencyKey,
  });
  return { ...data, existing: meta.existing === true };
}

export async function getScreenRead(id: string): Promise<ScreenRead> {
  return (await call<ScreenRead>(`/${encodeURIComponent(id)}`)).data;
}

/** Adds the rest of the same document to a ready read; it is read again as one and still counts as one read. */
export async function addToScreenRead(id: string, input: NewReadInput, idempotencyKey = newIdempotencyKey()): Promise<{ id: string; status: ReadStatus; existing: boolean }> {
  const { data, meta } = await call<{ id: string; status: ReadStatus }>(`/${encodeURIComponent(id)}/additions`, { method: 'POST', body: JSON.stringify(input), idempotencyKey });
  return { ...data, existing: meta.existing === true };
}

export async function listScreenReads(limit = 5, cursor?: string): Promise<{ items: ScreenReadListItem[]; nextCursor: string | null }> {
  const query = `?limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
  const { data, meta } = await call<ScreenReadListItem[]>(query);
  return { items: data, nextCursor: typeof meta.next_cursor === 'string' ? meta.next_cursor : null };
}

const CONFIG_KEY = 'screen-reader-config';

/** The server's settings and wording; offline, the last copy kept on the phone, so a share can wait for the network (N-1). */
export async function getScreenReaderConfig(): Promise<ScreenReaderConfig> {
  try {
    const config = (await call<ScreenReaderConfig>('/config')).data;
    AsyncStorage.setItem(CONFIG_KEY, JSON.stringify(config)).catch(() => undefined);
    return config;
  } catch (e) {
    if (!(e instanceof ScreenReadFailure && e.code === 'OFFLINE')) throw e;
    const saved = await AsyncStorage.getItem(CONFIG_KEY).catch(() => null);
    if (!saved) throw e;
    return JSON.parse(saved) as ScreenReaderConfig;
  }
}

/** Forgets the kept settings, which include the account's quota, as on sign-out. */
export async function forgetScreenReaderConfig(): Promise<void> {
  await AsyncStorage.removeItem(CONFIG_KEY).catch(() => undefined);
}

export async function askScreenRead(id: string, question: string): Promise<{ question: string; answer: string; asked_at: string }> {
  return (await call<{ question: string; answer: string; asked_at: string }>(`/${encodeURIComponent(id)}/questions`, { method: 'POST', body: JSON.stringify({ question }) })).data;
}

export async function saveScreenRead(id: string): Promise<string> {
  return (await call<{ document_id: string }>(`/${encodeURIComponent(id)}/save`, { method: 'POST' })).data.document_id;
}

export interface ReminderCopy { label: string; date_label: string; hint: string; submit_label: string; done: string }

/** Sets a dated reminder on a ready read, saving it to the Vault if it isn't there yet. */
export async function remindBeforeRenewal(id: string, title: string, dueDate: string): Promise<{ obligation_id: string; document_id: string }> {
  return (await call<{ obligation_id: string; document_id: string }>(`/${encodeURIComponent(id)}/reminder`, {
    method: 'POST',
    body: JSON.stringify({ title, due_date: dueDate }),
  })).data;
}

export async function deleteScreenRead(id: string): Promise<void> {
  await call(`/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

/** Poll faster at first, then back off, so a long PDF doesn't hammer the API. */
export function pollDelayMs(attempt: number): number {
  return Math.min(1500 * 2 ** Math.floor(attempt / 4), 8000);
}

