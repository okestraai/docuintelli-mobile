// Keeps shares on disk in arrival order for up to 24 hours, so none is lost to a restart, sign-in or switch-off (A-5, A-11, A-13, S-1).
import * as FileSystem from 'expo-file-system/legacy';
import { create } from 'zustand';
import type { PendingShare, SharedFile, SharedImage } from './shareIntake';

export const SHARE_TTL_MS = 24 * 60 * 60 * 1000;
export const MANIFEST_VERSION = 1;

export interface QueuedShare {
  id: string;
  receivedAt: number;
  /** Same content shared twice gets the same key, so it is read once (P-14). */
  key: string;
  share: PendingShare;
}

interface Manifest extends QueuedShare {
  version: number;
}

const hash = (s: string) => {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
};

const fileKey = (f: SharedFile) => `${f.name}:${f.size ?? '?'}`;
const imageKey = (img: SharedImage) => `${img.width}x${img.height}`;

/** A key for what was shared, ignoring where its copies sit on disk. */
export function shareKey(share: PendingShare): string {
  switch (share.kind) {
    case 'text':
      return `t:${hash(share.text)}`;
    case 'link':
      return `l:${hash(share.url)}`;
    case 'file':
      return `f:${hash(fileKey(share.file))}`;
    case 'images':
      return `i:${hash(share.images.map(imageKey).join(','))}`;
    case 'capture':
      return `s:${hash(share.pages.join('\f'))}:${share.blocked}`;
    default:
      return `c:${hash(share.options.map(shareKey).join('|'))}`;
  }
}

/** A stored share from any app version up to this one, or null for one that can't be read (A-11). */
export function parseManifest(json: string): QueuedShare | null {
  try {
    const m = JSON.parse(json) as Partial<Manifest>;
    if (typeof m.version !== 'number' || m.version > MANIFEST_VERSION) return null;
    if (typeof m.id !== 'string' || typeof m.receivedAt !== 'number' || !m.share || typeof m.share !== 'object') return null;
    return { id: m.id, receivedAt: m.receivedAt, key: m.key ?? shareKey(m.share), share: m.share };
  } catch {
    return null;
  }
}

export const isExpired = (item: QueuedShare, now = Date.now()) => now - item.receivedAt > SHARE_TTL_MS;

/** The share with every file and image pointed somewhere new. */
export function remapUris(share: PendingShare, map: (uri: string) => string): PendingShare {
  switch (share.kind) {
    case 'file':
      return { ...share, file: { ...share.file, uri: map(share.file.uri) } };
    case 'images':
      return { ...share, images: share.images.map((img) => ({ ...img, uri: map(img.uri) })) };
    case 'choice':
      return { ...share, options: share.options.map((o) => remapUris(o, map) as typeof o) };
    default:
      return share;
  }
}

const sharedUris = (share: PendingShare): string[] => {
  const out: string[] = [];
  remapUris(share, (uri) => (out.push(uri), uri));
  return out;
};

const root = () => `${FileSystem.documentDirectory}shares/`;
const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
const baseName = (uri: string) => decodeURIComponent(uri.split('/').pop() || 'file').replace(/[^\w.-]/g, '_');

/** Copies the shared files into the app's private folder and writes the manifest. */
async function persist(share: PendingShare): Promise<QueuedShare> {
  const id = newId();
  const dir = `${root()}${id}/`;
  await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  const copies = new Map<string, string>();
  let n = 0;
  for (const uri of sharedUris(share)) {
    if (copies.has(uri)) continue;
    const to = `${dir}${n++}-${baseName(uri)}`;
    await FileSystem.copyAsync({ from: uri, to });
    copies.set(uri, to);
  }
  const item: QueuedShare = { id, receivedAt: Date.now(), key: shareKey(share), share: remapUris(share, (uri) => copies.get(uri) ?? uri) };
  const manifest: Manifest = { version: MANIFEST_VERSION, ...item };
  await FileSystem.writeAsStringAsync(`${dir}manifest.json`, JSON.stringify(manifest));
  return item;
}

async function readAll(): Promise<QueuedShare[]> {
  const ids = await FileSystem.readDirectoryAsync(root()).catch(() => [] as string[]);
  const items: QueuedShare[] = [];
  for (const id of ids) {
    const json = await FileSystem.readAsStringAsync(`${root()}${id}/manifest.json`).catch(() => null);
    const item = json ? parseManifest(json) : null;
    if (item && !isExpired(item)) items.push(item);
    else await FileSystem.deleteAsync(`${root()}${id}`, { idempotent: true }).catch(() => undefined);
  }
  return items.sort((a, b) => a.receivedAt - b.receivedAt);
}

interface ShareQueue {
  items: QueuedShare[];
  loaded: boolean;
  /** The share an open Explain screen is reading, so new shares wait behind it. */
  activeId: string | null;
  /** The API's wording for sign-out, kept from the last config so sign-out needs no request. */
  removedCopy: { removed: string; removed_one: string } | null;
  setRemovedCopy: (copy: { removed: string; removed_one: string } | undefined) => void;
  load: () => Promise<void>;
  /** Queues a share and returns its entry; a repeat of a waiting share returns the one already queued. */
  add: (share: PendingShare) => Promise<QueuedShare>;
  get: (id: string) => QueuedShare | null;
  setActive: (id: string | null) => void;
  /** Forgets a share once its read has started on the server. */
  done: (id: string) => Promise<void>;
  /** Removes every waiting share, as on sign-out (S-3), and says how many there were. */
  clear: () => Promise<number>;
}

// Queue changes run one at a time, so two shares arriving together can't both miss the duplicate check.
let chain: Promise<unknown> = Promise.resolve();
function serial<T>(task: () => Promise<T>): Promise<T> {
  const run = chain.then(task, task);
  chain = run.catch(() => undefined);
  return run;
}

export const useShareQueue = create<ShareQueue>((set, get) => ({
  items: [],
  loaded: false,
  activeId: null,
  removedCopy: null,
  setRemovedCopy: (copy) => copy && set({ removedCopy: { removed: copy.removed, removed_one: copy.removed_one } }),
  load: () =>
    serial(async () => {
      set({ items: await readAll(), loaded: true });
    }),
  add: (share) =>
    serial(async () => {
      if (!get().loaded) set({ items: await readAll(), loaded: true });
      const key = shareKey(share);
      const existing = get().items.find((i) => i.key === key);
      if (existing) return existing;
      // If the copy fails the share is still read from where it came in, only not kept across restarts.
      const item = await persist(share).catch(() => ({ id: newId(), receivedAt: Date.now(), key, share }));
      set({ items: [...get().items, item] });
      return item;
    }),
  get: (id) => get().items.find((i) => i.id === id) ?? null,
  setActive: (activeId) => set({ activeId }),
  done: (id) =>
    serial(async () => {
      set({ items: get().items.filter((i) => i.id !== id) });
      await FileSystem.deleteAsync(`${root()}${id}`, { idempotent: true }).catch(() => undefined);
    }),
  clear: () =>
    serial(async () => {
      const count = (await readAll()).length || get().items.length;
      set({ items: [], activeId: null });
      await FileSystem.deleteAsync(root(), { idempotent: true }).catch(() => undefined);
      return count;
    }),
}));

/** What sign-out says after removing waiting shares (A-12); the fallback is for when no config was ever loaded. */
export function removedMessage(count: number, copy: { removed: string; removed_one: string } | null): string {
  if (count === 1) return copy?.removed_one ?? '1 pending shared document was removed.';
  return (copy?.removed ?? '{n} pending shared documents were removed.').replace('{n}', String(count));
}
