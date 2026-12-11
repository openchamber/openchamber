import { toDataUrl } from '@/lib/relay/inline-document';
import { fetchBypassingRuntimeBridge } from '@/lib/runtime-fetch';

type CachedProviderLogo = {
  dataUrl: string;
  fetchedAt: number;
};

const MAX_ENTRIES = 200;
const MAX_BYTES = 256 * 1024;
const MAX_TOTAL_CHARS = 8 * 1024 * 1024;
const REFRESH_AFTER_MS = 5 * 60 * 1000;

const entries = new Map<string, CachedProviderLogo>();
const inFlight = new Map<string, Promise<CachedProviderLogo | null>>();
const listeners = new Map<string, Set<() => void>>();

const notify = (url: string): void => {
  for (const listener of listeners.get(url) ?? []) listener();
};

const trim = (): void => {
  let totalChars = 0;
  for (const entry of entries.values()) totalChars += entry.dataUrl.length;
  while (entries.size > MAX_ENTRIES || totalChars > MAX_TOTAL_CHARS) {
    let oldestKey: string | null = null;
    let oldestAt = Number.POSITIVE_INFINITY;
    for (const [key, entry] of entries) {
      if (entry.fetchedAt < oldestAt) {
        oldestKey = key;
        oldestAt = entry.fetchedAt;
      }
    }
    if (oldestKey === null) return;
    const removed = entries.get(oldestKey);
    entries.delete(oldestKey);
    totalChars -= removed?.dataUrl.length ?? 0;
  }
};

export const getCachedProviderLogo = (url: string): CachedProviderLogo | null => entries.get(url) ?? null;

export const shouldRefreshProviderLogo = (entry: CachedProviderLogo | null, now = Date.now()): boolean =>
  !entry || now - entry.fetchedAt >= REFRESH_AFTER_MS;

export const subscribeProviderLogo = (url: string, listener: () => void): (() => void) => {
  let current = listeners.get(url);
  if (!current) {
    current = new Set();
    listeners.set(url, current);
  }
  current.add(listener);
  return () => {
    const set = listeners.get(url);
    if (!set) return;
    set.delete(listener);
    if (set.size === 0) listeners.delete(url);
  };
};

const fetchProviderLogo = async (url: string): Promise<CachedProviderLogo | null> => {
  try {
    const response = await fetchBypassingRuntimeBridge(url, {
      cache: 'no-cache',
      headers: { Accept: 'image/*' },
    });
    if (!response.ok) return null;
    const blob = await response.blob();
    if (!blob.type.startsWith('image/') || blob.size > MAX_BYTES) return null;
    const dataUrl = await toDataUrl(blob);
    const entry = { dataUrl, fetchedAt: Date.now() };
    entries.set(url, entry);
    trim();
    notify(url);
    return entry;
  } catch {
    return null;
  }
};

export const refreshProviderLogo = (url: string): Promise<CachedProviderLogo | null> => {
  const existing = inFlight.get(url);
  if (existing) return existing;
  const promise = fetchProviderLogo(url).finally(() => {
    if (inFlight.get(url) === promise) inFlight.delete(url);
  });
  inFlight.set(url, promise);
  return promise;
};

export const rememberProviderLogo = (url: string): void => {
  void refreshProviderLogo(url);
};

export const forgetCachedProviderLogo = (url: string): void => {
  if (!entries.delete(url)) return;
  notify(url);
};

export const resetProviderLogoCache = (): void => {
  entries.clear();
  inFlight.clear();
  for (const set of listeners.values()) {
    for (const listener of set) listener();
  }
  listeners.clear();
};