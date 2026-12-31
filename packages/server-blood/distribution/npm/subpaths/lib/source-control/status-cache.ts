import { binding } from '../../native.js';
import { isSourceControlFiniteNumber } from './input-guards.js';
import type { StatusCacheContext, StatusCacheOptions } from '../../../contracts/lib/source-control/status-cache.js';
export type { StatusCacheContext, StatusCacheOptions };

interface Scope {
  instance?: unknown;
  accountId?: unknown;
  repositoryId?: unknown;
  directory?: unknown;
  branch?: unknown;
}
const key = binding<(context: StatusCacheContext) => string>('git.statusKey');
const clear = binding<<V>(entries: Map<string, V>, scope: Scope) => void>('git.statusInvalidate');
export function createChangeRequestStatusCache<T extends { fetchedAt?: unknown }>({ ttlMs, maxEntries = 500, now = Date.now }: StatusCacheOptions) {
  const entries = new Map<string, Scope & { data: T & { fetchedAt: number }; fetchedAt: number }>();
  let epoch = 0;
  return Object.freeze({
    fresh(context: StatusCacheContext) {
      const entry = entries.get(key(context));
      return entry && now() - entry.fetchedAt < ttlMs ? entry.data : null;
    },
    last: (context: StatusCacheContext) => entries.get(key(context))?.data ?? null,
    begin: () => epoch,
    store(context: StatusCacheContext, data: T, started = epoch) {
      const fetchedAt = isSourceControlFiniteNumber(data.fetchedAt) ? data.fetchedAt : now();
      const stamped = { ...data, fetchedAt };
      if (epoch !== started) return stamped;
      const id = key(context);
      if (entries.size >= maxEntries && !entries.has(id)) {
        const oldest = entries.keys().next();
        if (!oldest.done) entries.delete(oldest.value);
      }
      const { instance, accountId, repositoryId, directory, branch } = context;
      entries.set(id, { data: stamped, fetchedAt, instance, accountId, repositoryId, directory, branch });
      return stamped;
    },
    invalidate(scope: Scope) { epoch++; clear(entries, scope); },
  });
}
