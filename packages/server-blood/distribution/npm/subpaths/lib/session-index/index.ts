import { z } from 'zod';
import { binding } from '../../native.js';
import { leadMarkSchema } from '../../lead-mark.js';
import { PERMISSION_MODES } from '../permission-auto-accept/modes.js';
import { sessionParentId, sessionWalkLink } from '../session-lineage.js';
import { asNonEmptyString, isRecord } from '../shared/guards.js';
import type * as API from '../../../contracts/lib/session-index/index.js';
export type * from '../../../contracts/lib/session-index/index.js';

type Row = API.IndexedSession;
type Table = Map<string, Row>;
type State = {
  status: API.SessionIndexState; entries: Table; leads: Table; children: Map<string, Set<string>>;
  deleted: Set<string>; dirty: Set<string>; lifecycle: Map<string, number>;
  onChange: NonNullable<API.SessionIndexDependencies['onChange']>; usage: (row: Row) => void;
};
const amount = z.number().nonnegative();
const tokens = z.object({ input: amount, output: amount, reasoning: amount, cache: z.object({ read: amount, write: amount }) });
const total = binding<(counts: z.infer<typeof tokens>) => number>('core.indexTokens');
export const sessionTokenCount: typeof API.sessionTokenCount = tokens.transform(value => total(value));
const usage = z.object({ sessionID: z.string(), tokens, cost: amount });
const time = z.number().catch(0);
const key = z.string().min(1);
const model = z.object({ providerID: z.string(), id: z.string(), variant: z.string().nullish() })
  .transform(value => `${value.providerID}/${value.id}${value.variant ? `#${value.variant}` : ''}`);
const optional = z.string().optional().catch(undefined);
const nullable = z.string().nullish().catch(null);
const record = z.object({
  id: key, title: z.string().catch(''), parentID: nullable, directory: optional,
  model: model.optional().catch(undefined), tokens: tokens.optional().catch(undefined), cost: amount.optional().catch(undefined),
  location: z.object({ directory: z.string().optional() }).nullish().catch(null),
  time: z.object({ created: time, updated: time, idle: time, archived: time }).partial().nullish().catch(null),
  metadata: z.object({
    hidden: z.unknown().optional(),
    permissions: z.object({ mode: z.enum(PERMISSION_MODES) }).nullish().catch(null),
    openchamber: z.object({
      pinned: z.object({ at: z.number(), list: key.optional() }).nullish().catch(null),
      work: z.object({ state: z.string() }).nullish().catch(null),
      kind: nullable, poolId: optional, parentID: z.unknown().optional(), lead: leadMarkSchema.nullish().catch(null),
    }).nullish().catch(null),
  }).nullish().catch(null),
});
const wire = z.object({ type: z.string().startsWith('session.'), data: z.object({
  sessionID: key.optional().catch(undefined), info: z.object({ id: key }).optional().catch(undefined),
}) });
type Value = Parameters<typeof API.toIndexedSession>[0];
const project = binding<(parsed: z.infer<typeof record> | undefined, value: Value, overlay: API.ArchiveOverlay,
  parent: typeof sessionParentId, walk: typeof sessionWalkLink, trim: typeof asNonEmptyString) => Row | null>('core.indexSession');
export const activityTime = binding<typeof API.activityTime>('core.indexActivity');
export const archivedWithOverlay = binding<typeof API.archivedWithOverlay>('core.indexArchive');
export const toIndexedSession: typeof API.toIndexedSession = (value, overlay) =>
  project(record.safeParse(value).data, value, overlay, sessionParentId, sessionWalkLink, asNonEmptyString);
const observe = binding<(state: State, id: string, type: string, update?: z.infer<typeof usage>) => boolean>('core.indexEvent');
const put = binding<(state: State, target: Table, id: string, entry: Row | null) => void>('core.indexPut');

export const createSessionIndex: typeof API.createSessionIndex = ({
  listPage, getSession, readArchiveOverlay, onEntry, onChange = () => {}, onStale,
  refreshDelayMs = 250, refreshConcurrency = 6, maxPages = 10000,
}) => {
  const listeners = new Set<(entry: Row) => void>();
  const waiters = new Set<(ready: boolean) => void>();
  const state: State = {
    status: 'empty', entries: new Map(), leads: new Map(), children: new Map(), deleted: new Set(), dirty: new Set(),
    lifecycle: new Map(), onChange, usage(row) { for (const listener of listeners) listener(row); },
  };
  const { entries, dirty, deleted, lifecycle } = state;
  let generation = 0;
  let reading = new Set<string>();
  let timer: NodeJS.Timeout | undefined;
  let running: { epoch: number; promise: Promise<void> } | undefined;
  function resolve(ready: boolean) {
    for (const wake of waiters) wake(ready);
    waiters.clear();
  }
  function whenReady() {
    if (state.status === 'ready' || state.status === 'stale') return Promise.resolve(state.status === 'ready');
    return new Promise<boolean>(wake => waiters.add(wake));
  }
  function indexed(value: Value, overlay: API.ArchiveOverlay) {
    const row = toIndexedSession(value, overlay);
    if (!row) throw new Error('Invalid session record');
    onEntry?.(row, value);
    return row;
  }
  async function refresh(target: Table, epoch: number, batch: Set<string>) {
    let overlay: API.ArchiveOverlay;
    try { overlay = await readArchiveOverlay(); } catch { return false; }
    let complete = true;
    const queue = batch.values();
    async function worker() {
      for (const id of queue) {
        if (epoch !== generation) return;
        const version = lifecycle.get(id);
        try {
          const value = deleted.has(id) ? null : await getSession(id);
          if (epoch !== generation || lifecycle.get(id) !== version) continue;
          const row = value === null || deleted.has(id) ? null : indexed(value, overlay);
          if (row && row.id !== id) throw new Error('Session read returned a different id');
          put(state, target, id, row);
        } catch { complete = false; }
      }
    }
    await Promise.all(Array.from({ length: Math.min(refreshConcurrency, batch.size) }, worker));
    return complete;
  }
  async function drain(epoch: number) {
    while (dirty.size && epoch === generation) {
      const batch = new Set(dirty);
      dirty.clear();
      reading = batch;
      const complete = await refresh(entries, epoch, batch);
      if (reading === batch) reading = new Set();
      if (!complete && epoch === generation && state.status === 'ready') {
        state.status = 'stale';
        onStale?.();
      }
    }
  }
  function cancel() {
    clearTimeout(timer);
    timer = undefined;
  }
  function flush() {
    cancel();
    if (running?.epoch === generation) return running.promise;
    const run = { epoch: generation, promise: drain(generation) };
    running = run;
    void run.promise.finally(() => { if (running === run) running = undefined; });
    return run.promise;
  }
  function schedule() {
    if (state.status !== 'building' && !timer && running?.epoch !== generation) timer = setTimeout(() => void flush(), refreshDelayMs);
  }
  async function collect(epoch: number, overlay: API.ArchiveOverlay) {
    const next: Table = new Map();
    const seen = new Set<string>();
    let cursor: string | null = null;
    for (let page = 0; page < maxPages; page++) {
      const result = await listPage(cursor);
      if (generation !== epoch) return null;
      for (const value of result.data) {
        const row = indexed(value, overlay);
        next.set(row.id, row);
      }
      cursor = result.next;
      if (!cursor) return next;
      if (!result.data.length || seen.has(cursor)) throw new Error('Session list pagination did not advance');
      seen.add(cursor);
    }
    throw new Error('Session list pagination did not settle');
  }
  async function reconcile(next: Table, epoch: number) {
    for (let round = 0; dirty.size; round++) {
      if (round === 5) throw new Error('Sessions kept changing while the index was being built');
      const batch = new Set(dirty);
      dirty.clear();
      if (!await refresh(next, epoch, batch)) throw new Error('A session changed during the walk could not be read again');
      if (generation !== epoch) return false;
    }
    return true;
  }
  async function rebuild() {
    const epoch = ++generation;
    cancel();
    deleted.clear();
    state.status = 'building';
    try {
      const next = await collect(epoch, await readArchiveOverlay());
      if (!next || epoch !== generation || !await reconcile(next, epoch) || epoch !== generation) return false;
      for (const id of deleted) next.delete(id);
      entries.clear();
      state.children.clear();
      state.leads.clear();
      for (const row of next.values()) put(state, entries, row.id, row);
      state.status = 'ready';
      resolve(true);
      onChange();
      if (dirty.size) schedule();
      return true;
    } catch (error) {
      if (epoch !== generation) return false;
      state.status = 'stale';
      console.warn('[session-index] could not read the session list:', error instanceof Error ? error.message : error);
      resolve(false);
      return false;
    }
  }
  return {
    rebuild, whenReady,
    created(value) {
      const row = toIndexedSession(value, null);
      if (!row || entries.has(row.id) || deleted.has(row.id)) return;
      put(state, entries, row.id, row);
      if (state.status === 'building') dirty.add(row.id);
    },
    onUsage(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    observe(payload) {
      if (isRecord(payload) && payload.type === 'session.usage.updated') {
        const row = usage.safeParse(payload.data).data;
        if (row) observe(state, row.sessionID, payload.type, row);
        return;
      }
      const row = wire.safeParse(payload).data;
      const id = row?.data.sessionID ?? row?.data.info?.id;
      if (id && row && observe(state, id, row.type)) schedule();
    },
    touch(id) { dirty.add(id); schedule(); },
    markStale() {
      generation++;
      cancel();
      if (state.status !== 'empty') state.status = 'stale';
      resolve(false);
    },
    settle: () => state.status === 'building' ? Promise.resolve() : flush(),
    async whenSettled() {
      if (!await whenReady()) return false;
      let timeout: NodeJS.Timeout | undefined;
      const drained = await Promise.race([
        flush().then(() => true),
        new Promise<boolean>(wake => { timeout = setTimeout(() => wake(false), 10000); }),
      ]);
      clearTimeout(timeout);
      return drained && state.status === 'ready';
    },
    state: () => state.status,
    get: id => entries.get(id) ?? null,
    currentWalkLink: id => state.status !== 'ready' || dirty.has(id) || reading.has(id) ? undefined : entries.get(id)?.walkLink,
    entries: () => entries.values(),
    *tree(root) {
      const queue = new Set([root]);
      for (const id of queue) {
        const row = entries.get(id);
        if (row) yield row;
        for (const child of state.children.get(id) ?? []) queue.add(child);
      }
    },
    leads: () => state.leads.values(),
  };
};
