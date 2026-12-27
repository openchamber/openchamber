import fs from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { withSourceControlFileLock } from '../source-control/file-lock.js';
import type { SessionActivityProbe } from '../opencode/session-activity.js';
import { mergeAsked } from './asked.js';
import type { DispatchEntry } from './runtime.js';
import { UNENDED_WAIT_MS } from './result-text.js';
import { hasUnendedTurn, turnsAfter } from './turns.js';

interface StoreOptions {
  filePath: string;
  entries: Map<string, DispatchEntry>;
  readFile: () => Promise<DispatchEntry[]>;
  version: number;
  maxEntries: number;
  readRunning: SessionActivityProbe['fetchActiveSessionStatuses'];
  busyHere: (sessionId: string) => boolean;
}

type CanYield = (entry: DispatchEntry) => boolean;

const owesNothing = (entry: DispatchEntry) => Boolean(entry.follow)
  && !entry.awaitingTurn && !entry.messageId && !entry.targetIdleId && !entry.held && !entry.outgoing
  && !entry.watching && !entry.waiting && !entry.checkIn;

export const hasSettled = (entry: DispatchEntry) => owesNothing({
  ...entry, waiting: undefined, awaitingTurn: entry.handedIdle ? undefined : entry.awaitingTurn,
});

const PROMPT_GRACE_MS = 30_000;
const promptSchema = z.object({ type: z.literal('user') });

export const holdsPrompt = (inbox: unknown[] | null | undefined) => Boolean(inbox?.some((item) => promptSchema.safeParse(item).success));

export const mayBeIdleHandover = (entry: DispatchEntry) => Boolean(entry.awaitingTurn) && !entry.handedIdle && !entry.remoteOwner;

export const settleIdleHandovers = async (entries: readonly DispatchEntry[], records: unknown[], inbox: unknown[] | null, now: number, nothingRunsSince: Map<string, number>, persist: (ids: string[]) => Promise<void>) => {
  const settled: string[] = [];
  let left: number | undefined;
  for (const entry of entries) {
    const { id, dispatchedAt, promptedAt = 0 } = entry;
    if (!mayBeIdleHandover(entry) || !hasSettled({ ...entry, handedIdle: true })) continue;
    if (hasUnendedTurn(records, dispatchedAt) || turnsAfter(records, entry).length > 0) continue;
    let readyAt = Math.max(dispatchedAt, promptedAt) + PROMPT_GRACE_MS;
    if (!inbox || holdsPrompt(inbox)) readyAt = now + PROMPT_GRACE_MS;
    else if (hasUnendedTurn(records)) {
      const since = nothingRunsSince.get(id) ?? now;
      nothingRunsSince.set(id, since);
      readyAt = Math.max(readyAt, since + UNENDED_WAIT_MS);
    }
    if (readyAt > now) left = Math.min(left ?? Infinity, readyAt - now);
    else {
      entry.handedIdle = true;
      settled.push(id);
    }
  }
  await persist(settled);
  return left;
};

const awaitTurn = (entry: DispatchEntry, handedIdle: boolean | undefined) => {
  if (!handedIdle) delete entry.handedIdle;
  else if (!entry.awaitingTurn) entry.handedIdle = true;
  entry.awaitingTurn = true;
};

const longestIdleFirst = (left: DispatchEntry, right: DispatchEntry) => {
  const leftCursor = left.afterIdleId ?? '';
  const rightCursor = right.afterIdleId ?? '';
  if (leftCursor !== rightCursor) return leftCursor < rightCursor ? -1 : 1;
  return left.dispatchedAt - right.dispatchedAt;
};

interface Change {
  id: string;
  before: DispatchEntry | undefined;
  after: DispatchEntry | undefined;
}

type SentMessage = Pick<DispatchEntry, 'sessionId' | 'parentSessionId' | 'remoteOwner' | 'dispatchedAt' | 'asked' | 'handedIdle'>;

const samePair = (left: DispatchEntry, right: SentMessage) =>
  !left.lastMessage && left.sessionId === right.sessionId && left.parentSessionId === right.parentSessionId && left.remoteOwner?.hub === right.remoteOwner?.hub;

export function createDispatchResultStore({ filePath, entries, readFile, version, maxEntries, readRunning, busyHere }: StoreOptions) {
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

  const readCanYield = async (): Promise<CanYield | null> => {
    const running = await readRunning();
    if (!running) return null;
    return (entry) => owesNothing(entry) && !running[entry.sessionId] && !busyHere(entry.sessionId);
  };

  const markSent = async (local: DispatchEntry, sent: SentMessage) => {
    const mark = (entry: DispatchEntry) => {
      awaitTurn(entry, sent.handedIdle);
      if (!sent.handedIdle) entry.promptedAt = sent.dispatchedAt;
      mergeAsked(entry, sent.asked);
      return persist([entry.id]);
    };
    await mark(local).catch((cause: unknown) => {
      const adopted = entries.get(local.id);
      if (!adopted || adopted === local) throw cause;
      return mark(adopted);
    }).catch((cause: unknown) => {
      console.warn(`[dispatch-results] could not mark ${sent.sessionId} as owing ${sent.parentSessionId} an answer; it may give its place before that answer:`, cause instanceof Error ? cause.message : cause);
    });
  };

  const noteSent = async (sent: SentMessage) => {
    const findLocal = () => Array.from(entries.values()).find((candidate) => samePair(candidate, sent));
    if (!findLocal()) {
      await enqueue(async () => {
        const stored = (await readFile()).find((candidate) => samePair(candidate, sent));
        if (stored && !entries.has(stored.id)) adopt(stored.id, stored);
      });
    }
    const local = findLocal();
    if (local) await markSent(local, sent);
    return local !== undefined;
  };

  const register = async (entry: DispatchEntry) => {
    const takesPrompt = (candidate: DispatchEntry) => candidate.follow && samePair(candidate, entry);
    const foldsHere = Array.from(entries.values()).some(takesPrompt);
    const readBefore = !foldsHere && entries.size >= maxEntries ? await readCanYield() : undefined;
    const registered = await enqueue(async () => {
      const claim = (canYield: CanYield | null | undefined) => update((latest, next) => {
        const follower = Array.from(latest.values()).find(takesPrompt);
        if (follower) {
          if (entries.has(follower.id)) return { follower, freed: [] };
          const asked = { ...follower };
          awaitTurn(asked, entry.handedIdle);
          next.set(follower.id, asked);
          return { follower: asked, freed: [] };
        }
        const needed = latest.size - maxEntries + 1;
        if (needed <= 0) {
          next.set(entry.id, entry);
          return { follower: entry, freed: [] };
        }
        if (canYield === undefined) return 'read-activity' as const;
        const freed = Array.from(latest.values())
          .filter((candidate) => canYield?.(candidate) && isDeepStrictEqual(entries.get(candidate.id), candidate))
          .sort(longestIdleFirst)
          .slice(0, needed);
        if (freed.length < needed) return null;
        for (const stale of freed) next.delete(stale.id);
        next.set(entry.id, entry);
        return { follower: entry, freed };
      });
      let claimed = await claim(readBefore);
      if (claimed === 'read-activity') claimed = await claim(await readCanYield());
      if (claimed === 'read-activity' || !claimed) return null;
      const { follower, freed } = claimed;
      for (const stale of freed) {
        adopt(stale.id, undefined);
        console.warn(`[dispatch-results] ${stale.sessionId} answered and is idle; it gave its place to ${entry.sessionId}, so its later turns no longer reach ${stale.parentSessionId}`);
      }
      if (!entries.has(follower.id)) adopt(follower.id, follower);
      return { id: follower.id };
    });
    if (!registered) {
      console.warn(`[dispatch-results] ${maxEntries} sessions already report back; not registering ${entry.sessionId} for ${entry.parentSessionId}`);
      throw new Error(`too many saved result subscriptions (limit: ${maxEntries} across all parent sessions). OpenChamber could not find an idle session that had answered and could give up its place, or could not read which sessions were active`);
    }
    const local = entries.get(registered.id);
    if (local && local.id !== entry.id) {
      await markSent(local, entry);
    }
    return registered;
  };

  const persist = (ids: string[]) => {
    if (ids.length === 0) return Promise.resolve();
    const changes = [...new Set(ids)].map((id): Change => {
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

  return { load, register, noteSent, persist, flush: () => writePromise };
}
