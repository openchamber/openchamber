import type { RealpathCacheOptions } from '../../contracts/lib/path-realpath-cache.js';

type Entry = { promise: Promise<string> } | { expires: number; value: string; error?: unknown };

export function createRealpathCache({
  realpath, successTtlMs = 600_000, failureTtlMs = 60_000, maxEntries = 256,
  fallbackOnError = false, now = () => Date.now(),
}: RealpathCacheOptions = {}) {
  const entries = new Map<string, Entry>();
  function store(key: string, entry: Entry) {
    if (!Number.isFinite(maxEntries) || maxEntries <= 0) return;
    entries.delete(key);
    entries.set(key, entry);
    while (entries.size > maxEntries) {
      const first = entries.keys().next();
      if (first.done) return;
      entries.delete(first.value);
    }
  }
  async function resolve(key: string) {
    if (typeof key !== 'string' || !key || typeof realpath !== 'function') return key;
    const saved = entries.get(key);
    const current = now();
    if (saved && 'promise' in saved) return saved.promise;
    entries.delete(key);
    if (saved && saved.expires > current) {
      entries.set(key, saved);
      if (saved.error && !fallbackOnError) throw saved.error;
      return saved.value;
    }
    const promise = Promise.resolve().then(() => realpath(key)).then(path => {
      const value = typeof path === 'string' && path ? path : key;
      store(key, { value, expires: now() + Math.max(0, successTtlMs) });
      return value;
    }).catch(error => {
      store(key, { value: key, expires: now() + Math.max(0, failureTtlMs), error });
      if (fallbackOnError) return key;
      throw error;
    });
    store(key, { promise });
    return promise;
  }
  return { resolve, clear: () => entries.clear(), size: () => entries.size };
}
