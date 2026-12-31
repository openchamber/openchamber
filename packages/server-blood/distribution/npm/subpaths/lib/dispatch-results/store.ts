import { rename, writeFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { binding } from '../../native.js';
import { withSourceControlFileLock } from '../source-control/file-lock.js';
import { mergeAsked } from './asked.js';
import type * as API from '../../../contracts/lib/dispatch-results/store.js';

type Options = Parameters<typeof API.createDispatchResultStore>[0];
type Store = ReturnType<typeof API.createDispatchResultStore>;
type Snapshot = Options['entries'];
type Entry = Parameters<Store['register']>[0];
type Sent = Parameters<Store['noteSent']>[0];
const mergeHandoff = binding<(entry: Entry, provider: Sent['provider']) => void>('dispatch.handoff');
type Change = { id: string; before: Entry | undefined; after: Entry | undefined };
type Activity = Awaited<ReturnType<Options['readRunning']>> | undefined;
const byCursor = (a: Entry, b: Entry) => {
  const left = a.afterIdleId ?? '';
  const right = b.afterIdleId ?? '';
  return left === right ? a.dispatchedAt - b.dispatchedAt : left < right ? -1 : 1;
};
export const hasSettled = binding<typeof API.hasSettled>('dispatch.settled');
const pair = binding<(rows: Entry[], target: Sent, follow: boolean) => Entry | undefined>('dispatch.pair');
const claim = binding<(rows: Entry[], next: Snapshot, entry: Entry, entries: Snapshot, activity: Activity,
  limit: number, busy: Options['busyHere'], equal: typeof isDeepStrictEqual, order: typeof byCursor) =>
  { follower: Entry; freed: Entry[] } | 'read-activity' | null>('dispatch.claim');
const commit = binding<(disk: Snapshot, next: Snapshot, changes: Change[], equal: typeof isDeepStrictEqual) =>
  Entry | undefined>('dispatch.commit');

export const createDispatchResultStore: typeof API.createDispatchResultStore = options => {
  const { entries, filePath, version, maxEntries, readRunning, busyHere, readFile } = options;
  const saved: Snapshot = new Map();
  const pending = new Map<string, Change>();
  let loading: Promise<void> | undefined;
  let tail = Promise.resolve();
  function remember(id: string, value: Entry | undefined, adopt = false) {
    if (value) saved.set(id, value);
    else saved.delete(id);
    if (!adopt) return;
    if (value) entries.set(id, structuredClone(value));
    else entries.delete(id);
  }
  function load() {
    loading ??= (async () => {
      try {
        for (const row of await readFile()) remember(row.id, row, true);
      } catch (error) {
        loading = undefined;
        throw error;
      }
    })();
    return loading;
  }
  function queue<T>(task: () => Promise<T>) {
    const operation = tail.then(task);
    tail = operation.then(() => undefined, error => console.warn('[dispatch-results] failed to persist pending results:', error));
    return operation;
  }
  async function transaction<T>(change: (disk: Snapshot, next: Snapshot) => T) {
    let completed: { value: T } | undefined;
    try {
      await withSourceControlFileLock(`${filePath}.lock`, async () => {
        const disk = new Map((await readFile()).map(row => [row.id, row]));
        const next = new Map(disk);
        const value = change(disk, next);
        if (!isDeepStrictEqual(disk, next)) {
          const temp = `${filePath}.${process.pid}.tmp`;
          await writeFile(temp, JSON.stringify({ version, entries: [...next.values()] }), { mode: 0o600 });
          await rename(temp, filePath);
        }
        completed = { value };
      });
    } catch (error) {
      if (!completed) throw error;
      console.warn('[dispatch-results] failed to release the snapshot lock:', error);
    }
    if (!completed) throw new Error('Dispatch results update did not run');
    return completed.value;
  }
  function persist(ids: string[]) {
    if (!ids.length) return Promise.resolve();
    const changes = [...new Set(ids)].map(id => {
      const previous = pending.get(id);
      const change = { id, before: previous ? previous.after : saved.get(id), after: structuredClone(entries.get(id)) };
      pending.set(id, change);
      return change;
    });
    return queue(async () => {
      let latest = saved;
      let owner: Entry | undefined;
      try {
        await transaction((disk, next) => {
          latest = disk;
          owner = commit(disk, next, changes, isDeepStrictEqual);
          if (owner) throw new Error('Another dispatch owns this follower');
        });
        for (const { id, after } of changes) remember(id, after);
      } catch (error) {
        for (const change of changes) {
          const { id, after } = change;
          remember(id, latest.get(id), pending.get(id) === change && isDeepStrictEqual(entries.get(id), after));
        }
        if (owner && !entries.has(owner.id)) remember(owner.id, owner, true);
        throw error;
      } finally {
        for (const change of changes) if (pending.get(change.id) === change) pending.delete(change.id);
      }
    });
  }
  async function markSent(original: Entry, sent: Sent) {
    const mark = (row: Entry) => {
      row.awaitingTurn = true;
      row.promptedAt = sent.dispatchedAt;
      mergeAsked(row, sent.asked);
      mergeHandoff(row, sent.provider);
      return persist([row.id]);
    };
    try {
      await mark(original).catch(error => {
        const current = entries.get(original.id);
        if (!current || current === original) throw error;
        return mark(current);
      });
    } catch (cause) {
      console.warn(`[dispatch-results] could not mark ${sent.sessionId} as owing ${sent.parentSessionId} an answer; it may give its place before that answer:`, cause instanceof Error ? cause.message : cause);
    }
  }
  const noteSent: Store['noteSent'] = async sent => {
    const find = () => pair([...entries.values()], sent, false);
    if (!find()) await queue(async () => {
      const row = pair(await readFile(), sent, false);
      if (row && !entries.has(row.id)) remember(row.id, row, true);
    });
    const row = find();
    if (row) await markSent(row, sent);
    return !!row;
  };
  const register: Store['register'] = async entry => {
    const folds = pair([...entries.values()], entry, true);
    const before = !folds && entries.size >= maxEntries ? await readRunning() : undefined;
    const registered = await queue(async () => {
      const tryClaim = (activity: Activity) => transaction((disk, next) =>
        claim([...disk.values()], next, entry, entries, activity, maxEntries, busyHere, isDeepStrictEqual, byCursor));
      let result = await tryClaim(before);
      if (result === 'read-activity') result = await tryClaim(await readRunning());
      if (!result || result === 'read-activity') return null;
      for (const stale of result.freed) {
        remember(stale.id, undefined, true);
        console.warn(`[dispatch-results] ${stale.sessionId} answered and is idle; it gave its place to ${entry.sessionId}, so its later turns no longer reach ${stale.parentSessionId}`);
      }
      const { follower } = result;
      if (!entries.has(follower.id)) remember(follower.id, follower, true);
      return { id: follower.id };
    });
    if (!registered) {
      console.warn(`[dispatch-results] ${maxEntries} sessions already report back; not registering ${entry.sessionId} for ${entry.parentSessionId}`);
      throw new Error(`too many saved result subscriptions (limit: ${maxEntries} across all parent sessions). OpenChamber could not find an idle session that had answered and could give up its place, or could not read which sessions were active`);
    }
    const row = entries.get(registered.id);
    if (row && row.id !== entry.id) await markSent(row, entry);
    return registered;
  };
  return { load, register, noteSent, persist, flush: () => tail };
};
