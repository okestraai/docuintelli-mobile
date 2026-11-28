import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE } from './config';
import { applyPlanLimits, type LivePlanLimits } from './planLimits';

/** What the server says right now. The last answer is kept, so an offline phone still shows it. */
export interface AppConfig {
  plans: LivePlanLimits;
  maxUploadMB: number;
  familySeats: number;
  // A super-admin setting; an older server doesn't send it, which means payments are on.
  paymentsEnabled?: boolean;
}

export const DEFAULT_MAX_UPLOAD_MB = 50;
export const DEFAULT_FAMILY_SEATS = 5;

const STORAGE_KEY = 'docuintelli.appConfig';
// Short, so a super admin's change to the payments switch reaches the app within a minute.
const MAX_AGE_MS = 60 * 1000;
let loading: Promise<AppConfig | null> | null = null;
let loadedAt = 0;
let latest: AppConfig | null = null;

function isConfig(value: unknown): value is AppConfig {
  return !!value && typeof (value as AppConfig).maxUploadMB === 'number' && !!(value as AppConfig).plans;
}

function remember(config: AppConfig): AppConfig {
  latest = config;
  applyPlanLimits(config.plans);
  return config;
}

async function lastAnswer(): Promise<AppConfig | null> {
  if (latest) return latest;
  try {
    const saved = await AsyncStorage.getItem(STORAGE_KEY);
    const parsed = saved ? JSON.parse(saved) : null;
    return isConfig(parsed) ? remember(parsed) : null;
  } catch {
    return null;
  }
}

// True once the first answer, or the saved one after a failure, is in.
let settled = false;
const listeners = new Set<() => void>();

async function fetchConfig(): Promise<AppConfig | null> {
  let result: AppConfig | null = null;
  try {
    const res = await fetch(`${API_BASE}/api/config`);
    const config = res.ok ? await res.json() : null;
    if (isConfig(config)) {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(config)).catch(() => {});
      result = remember(config);
    }
  } catch {
    // Offline: the last answer below is the best there is.
  }
  if (!result) {
    loading = null;
    result = await lastAnswer();
  }
  settled = true;
  for (const listener of listeners) listener();
  return result;
}

function refresh(): Promise<AppConfig | null> {
  if (!loading || Date.now() - loadedAt > MAX_AGE_MS) {
    loadedAt = Date.now();
    loading = fetchConfig();
  }
  return loading;
}

// Coming back to the app asks again, so a changed setting reaches it.
AppState.addEventListener('change', (state) => {
  if (state === 'active') refresh();
});

export function useAppConfig(): AppConfig | null {
  const [config, setConfig] = useState(latest);
  useEffect(() => {
    const update = () => { if (latest) setConfig(latest); };
    listeners.add(update);
    refresh().then(update);
    return () => { listeners.delete(update); };
  }, []);
  return config;
}

/** False until the server, or the saved answer, has said whether payments are on. */
export function useAppConfigSettled(): boolean {
  const [done, setDone] = useState(settled);
  useEffect(() => {
    const update = () => setDone(settled);
    listeners.add(update);
    update();
    refresh();
    return () => { listeners.delete(update); };
  }, []);
  return done;
}

/** False only when the server says payments are off, so an older server keeps the paid screens. */
export function paymentsOn(config: AppConfig | null): boolean {
  return config?.paymentsEnabled !== false;
}

export function usePaymentsOn(): boolean {
  return paymentsOn(useAppConfig());
}

/** Puts the real largest-file size into text written with the default. */
export function withFileSize(text: string, maxUploadMB = DEFAULT_MAX_UPLOAD_MB): string {
  return text.replace(/\b50 ?MB\b(?! of storage)/g, (found) => (found.includes(' ') ? `${maxUploadMB} MB` : `${maxUploadMB}MB`));
}
