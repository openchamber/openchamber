import fs from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { withSourceControlFileLock } from '../source-control/file-lock.js';
import type { DispatchEntry } from './runtime.js';

interface StoreOptions {
  filePath: string;
  entries: Map<string, DispatchEntry>;
  readFile: () => Promise<DispatchEntry[]>;
  version: number;
  maxEntries: number;
}

interface Change {
  id: string;
  before: DispatchEntry | undefined;
  after: DispatchEntry | undefined;
}

const samePair = (left: DispatchEntry, right: DispatchEntry) =>
  left.sessionId === right.sessionId && left.parentSessionId === right.parentSessionId && left.remoteOwner?.hub === right.remoteOwner?.hub;

export function createDispatchResultStore({ filePath, entries, readFile, version, maxEntries }: StoreOptions) {
  const saved = new Map<string, DispatchEntry>();
  const planned = new Map<string, Change>();
  let loadPromise: Promise<void> | undefined;
  let writePromise = Promise.resolve();

  const load = () => {
    loadPromise ??= (async () => {
      try {
        for (const entry of await readFile()) {
          saved.set(entry.id, entry);
          entries.set(entry.id, structuredClone(entry));
        }
      } catch (error) {
        loadPromise = undefined;
        throw error;
      }
    })();
    return loadPromise;
  };

  const remember = (id: string, entry: DispatchEntry | undefined) => {
    if (entry) saved.set(id, entry);
    else saved.delete(id);
  };

  const adopt = (id: string, entry: DispatchEntry | undefined) => {
    remember(id, entry);
    if (entry) entries.set(id, structuredClone(entry));
    else entries.delete(id);
  };

  type Snapshot = Map<string, DispatchEntry>;
  const update = async <Result>(change: (latest: Snapshot, next: Snapshot) => Result) => {
    let completed: { result: Result } | undefined;
    try {
      await withSourceControlFileLock(`${filePath}.lock`, async () => {
        const latest = new Map((await readFile()).map((entry) => [entry.id, entry]));
        const next = new Map(latest);
        const result = change(latest, next);
        if (!isDeepStrictEqual(latest, next)) {
          const tmpPath = `${filePath}.${process.pid}.tmp`;
          await fs.writeFile(tmpPath, JSON.stringify({ version, entries: Array.from(next.values()) }), { encoding: 'utf8', mode: 0o600 });
          await fs.rename(tmpPath, filePath);
        }
        completed = { result };
      });
    } catch (error) {
      if (!completed) throw error;
      console.warn('[dispatch-results] failed to release the snapshot lock:', error);
    }
    if (!completed) throw new Error('Dispatch results update did not run');
    return completed.result;
  };

  const enqueue = <Result>(operation: () => Promise<Result>) => {
    const write = writePromise.then(operation);
    writePromise = write.then(() => undefined, (cause: unknown) => {
      console.warn('[dispatch-results] failed to persist pending results:', cause);
    });
    return write;
  };

  const register = (entry: DispatchEntry) => enqueue(async () => {
    const { follower, evicted } = await update((latest, next) => {
      const follower = Array.from(latest.values()).find((candidate) => candidate.follow && samePair(candidate, entry));
      if (follower) return { follower, evicted: [] };
      next.set(entry.id, entry);
      const evicted = Array.from(next.values())
        .sort((left, right) => Number(Boolean(left.follow)) - Number(Boolean(right.follow)) || left.dispatchedAt - right.dispatchedAt)
        .slice(0, Math.max(0, next.size - maxEntries));
      if (evicted.includes(entry)) throw new Error('too many sessions are reporting back already');
      for (const stale of evicted) next.delete(stale.id);
      return { follower: entry, evicted };
    });
    if (!entries.has(follower.id)) adopt(follower.id, follower);
    for (const stale of evicted) {
      if (isDeepStrictEqual(entries.get(stale.id), saved.get(stale.id))) adopt(stale.id, undefined);
      console.warn(`[dispatch-results] too many pending results; no longer waiting on ${stale.sessionId} for ${stale.parentSessionId}`);
    }
    return { id: follower.id };
  });

  const persist = (ids: string[]) => {
    if (ids.length === 0) return Promise.resolve();
    const changes = ids.map((id): Change => {
      const previous = planned.get(id);
      const change = {
        id,
        before: previous ? previous.after : saved.get(id),
        after: structuredClone(entries.get(id)),
      };
      planned.set(id, change);
      return change;
    });
    return enqueue(async () => {
      let latest: Snapshot | undefined;
      let currentFollower: DispatchEntry | undefined;
      try {
        await update((disk, next) => {
          latest = disk;
          for (const { id, before, after } of changes) {
            if (!isDeepStrictEqual(disk.get(id), before)) throw new Error('Dispatch result changed in another server');
            if (after) next.set(id, after);
            else next.delete(id);
          }
          for (const { id, before, after } of changes) {
            if (before?.follow || !after?.follow) continue;
            currentFollower = Array.from(disk.values())
              .filter((candidate) => next.has(candidate.id) && samePair(candidate, after))
              .sort((left, right) => Number(Boolean(right.follow)) - Number(Boolean(left.follow))
                || Number(Boolean(right.messageId)) - Number(Boolean(left.messageId))
                || left.dispatchedAt - right.dispatchedAt)[0];
            if (currentFollower && currentFollower.id !== id) throw new Error('Another dispatch owns this follower');
          }
        });
        for (const { id, after } of changes) remember(id, after);
      } catch (error) {
        for (const change of changes) {
          const { id, after } = change;
          const stored = latest ? latest.get(id) : saved.get(id);
          if (planned.get(id) === change && isDeepStrictEqual(entries.get(id), after)) adopt(id, stored);
          else remember(id, stored);
        }
        if (currentFollower && !entries.has(currentFollower.id)) adopt(currentFollower.id, currentFollower);
        throw error;
      } finally {
        for (const change of changes) if (planned.get(change.id) === change) planned.delete(change.id);
      }
    });
  };

  return { load, register, persist, flush: () => writePromise };
}
