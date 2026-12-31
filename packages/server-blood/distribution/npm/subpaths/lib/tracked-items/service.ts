import { binding } from '../../native.js';
import { controlErrorFields } from '../openchamber-control/error.js';
import { sourceControlProviderDescriptors } from '../source-control/provider-descriptors.js';
import { joinProjectPath } from '../source-control/project-path.js';
import { threadInstance, trackedItemKey } from './items.js';
import type {
  PublicTrackedItemState, ServerTrackedItemState, SourceControlReadInput, TrackedItem, TrackedItemRefresh,
  TrackedItemsReadResult, TrackedItemState, WorkItemsReadInput,
} from '../../../contracts/lib/tracked-items/contracts.js';
import type { createTrackedItemsService as Create } from '../../../contracts/lib/tracked-items/service.js';

type Entry = TrackedItemState & { checkedAt: number; requestedAt?: number };
type Batch = [string, Entry][];
type Changes = { changed: Set<string>; refreshed: Set<string> };
type Filter = { item?: TrackedItemRefresh; provider?: string; floor?: number };
type State = {
  entries: Map<string, Entry>;
  forced: Set<string>;
  backoff: Map<string, { failures: number; until: number }>;
  queueOwners: Set<string>;
  interests: Map<string, Map<string, TrackedItem>>;
  threadInstance: typeof threadInstance;
  joinProjectPath: typeof joinProjectPath;
};
const plan = binding<(state: State, keys: Set<string>, at: number) => {
  next: number | null; groups: Map<string, Batch>;
}>('tracked.plan');
const batchInput = binding<(state: State, batch: Batch) => SourceControlReadInput | WorkItemsReadInput>('tracked.batch');
const apply = binding<(state: State, batch: Batch, result: TrackedItemsReadResult, changes: Changes, at: number) => void>('tracked.answers');
const force = binding<(state: State, keys: Iterable<string>, filter: Filter) => void>('tracked.force');
const view = (key: string, { item, state, fetchedAt }: Entry) => ({ key, item, state, fetchedAt });
const retention = 12 * 60 * 60_000;
export const createTrackedItemsService: typeof Create = ({ readers, send, isConnectionOpen, persistence, log = console }) => {
  const state: State = {
    entries: new Map(), forced: new Set(), backoff: new Map(), queueOwners: new Set(), interests: new Map(), threadInstance, joinProjectPath,
  };
  const { entries, forced, backoff, interests, queueOwners } = state;
  const streams = new Map<string, { keys: Set<string>; visible: boolean }>();
  const listeners = new Set<(states: ServerTrackedItemState[]) => void>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let saving: ReturnType<typeof setTimeout> | undefined;
  let turn: ReturnType<typeof setTimeout> | undefined;
  let scheduled = Infinity;
  let running = false;
  let rerun = false;
  let disposed = false;
  const ready = (async () => {
    if (!persistence) return;
    try {
      const saved = await persistence.load();
      const cutoff = Date.now() - retention;
      for (const row of saved ?? []) {
        if (!row?.item || !(row.fetchedAt > cutoff)) continue;
        const key = trackedItemKey(row.item);
        if (!entries.has(key)) entries.set(key, { item: row.item, fetchedAt: row.fetchedAt, state: row.state ?? null, checkedAt: 0 });
      }
    } catch (error) { log.warn?.('[tracked-items] could not restore state', controlErrorFields(error)?.message ?? error); }
  })();
  function persist() {
    if (disposed || saving || !persistence) return;
    saving = setTimeout(() => {
      saving = undefined;
      const cutoff = Date.now() - retention;
      const snapshot: PublicTrackedItemState[] = [];
      for (const [key, row] of entries) if (row.fetchedAt > cutoff) snapshot.push(view(key, row));
      void persistence.save(snapshot).catch(error => log.warn?.('[tracked-items] could not persist state', error));
    }, 2000);
  }
  function watched(includeHidden = false) {
    const keys = new Set<string>();
    for (const stream of streams.values()) {
      if (includeHidden || stream.visible) for (const key of stream.keys) keys.add(key);
    }
    for (const items of interests.values()) for (const key of items.keys()) keys.add(key);
    return keys;
  }
  function retain(items: Map<string, TrackedItem>) {
    const known: PublicTrackedItemState[] = [];
    for (const [key, item] of items) {
      const existing = entries.get(key);
      if (!existing) entries.set(key, { item, state: null, fetchedAt: 0, checkedAt: 0 });
      else if (existing.fetchedAt > 0) known.push(view(key, existing));
    }
    if (entries.size > 500) {
      const active = watched(true);
      const idle = [...entries].filter(([key]) => !active.has(key)).sort(([, a], [, b]) => a.fetchedAt - b.fetchedAt);
      for (const [key] of idle) {
        if (entries.size <= 500) break;
        entries.delete(key);
      }
    }
    return known;
  }
  function publish({ changed, refreshed }: Changes) {
    if (changed.size) {
      for (const [id, stream] of streams) {
        const states: PublicTrackedItemState[] = [];
        for (const key of changed) {
          if (!stream.keys.has(key)) continue;
          const entry = entries.get(key);
          if (!entry) throw new Error('Tracked item entry is missing');
          states.push(view(key, entry));
        }
        if (states.length && !send(id, { type: 'openchamber:tracked-items.changed', properties: { states } })) streams.delete(id);
      }
      persist();
    }
    if (!listeners.size) return;
    for (const items of interests.values()) for (const key of items.keys()) if (refreshed.has(key)) changed.add(key);
    const states: ServerTrackedItemState[] = [];
    for (const key of changed) {
      const row = entries.get(key);
      if (row) states.push({ ...view(key, row), requestedAt: row.requestedAt ?? 0 });
    }
    if (!states.length) return;
    for (const listener of listeners) {
      try { listener(states); }
      catch (error) { log.warn?.('[tracked-items] a server listener failed', controlErrorFields(error)?.message ?? error); }
    }
  }
  async function fetchGroup(group: string, batch: Batch, changes: Changes) {
    const item = batch[0]?.[1].item;
    if (!item) throw new Error('Tracked item batch is empty');
    const limit = item.kind === 'work-item' ? 50 : sourceControlProviderDescriptors.get(item.provider)?.trackedItems.batchLimit ?? 50;
    for (let offset = 0; offset < batch.length; offset += limit) {
      const section = batch.slice(offset, offset + limit);
      const requested = Date.now();
      let result: TrackedItemsReadResult;
      try {
        const input = batchInput(state, section);
        result = 'identifiers' in input ? await readers.workItems(input) : await readers.sourceControl(input);
      } catch (error) {
        log.warn?.(`[tracked-items] ${group} read failed`, controlErrorFields(error)?.message ?? error);
        result = { status: 'unavailable' };
      }
      if (result?.status === 'ok') {
        backoff.delete(group);
        apply(state, section, result, changes, requested);
        continue;
      }
      for (const [key] of section) forced.delete(key);
      const prior = backoff.get(group)?.failures ?? 0;
      const offline = result?.status === 'disconnected';
      const delay = offline ? 120000 : Number.isFinite(result?.retryAfterMs) ? result.retryAfterMs : Math.min(30000 * 2 ** prior, 900000);
      backoff.set(group, { failures: offline ? 0 : prior + 1, until: Date.now() + (delay ?? 0) });
      return;
    }
  }
  async function tick() {
    for (const id of streams.keys()) if (!isConnectionOpen(id)) streams.delete(id);
    const { groups } = plan(state, watched(), Date.now());
    if (!groups.size) return;
    const changes: Changes = { changed: new Set(), refreshed: new Set() };
    await Promise.all([...groups].map(([group, batch]) => fetchGroup(group, batch, changes)));
    if (!disposed) publish(changes);
  }
  async function run() {
    timer = undefined;
    scheduled = Infinity;
    if (running) { rerun = true; return; }
    running = true;
    try {
      do { rerun = false; await tick(); } while (rerun && !disposed);
    } finally { running = false; schedule(); }
  }
  function schedule() {
    if (disposed) return;
    const { next } = plan(state, watched(), -1);
    if (next === null || next >= scheduled) return;
    clearTimeout(timer);
    scheduled = next;
    timer = setTimeout(run, Math.max(0, next - Date.now()));
  }
  return {
    ready: () => ready,
    setInterest(id, items, { visible = true } = {}) {
      if (!isConnectionOpen(id)) throw Object.assign(new Error('The event stream connection is not open'), { code: 'unknown-connection' });
      streams.set(id, { keys: new Set(items.keys()), visible });
      const known = retain(items);
      if (visible) schedule();
      return known;
    },
    setServerInterest(owner, items, { queueRemovals = false } = {}) {
      if (items.size && queueRemovals) queueOwners.add(owner);
      else queueOwners.delete(owner);
      if (!items.size) { interests.delete(owner); return; }
      interests.set(owner, new Map(items));
      retain(items);
      schedule();
    },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    setPresence(id, visible) {
      const stream = streams.get(id);
      if (!stream || stream.visible === visible) return;
      stream.visible = visible;
      if (!visible) return;
      force(state, stream.keys, { floor: Date.now() - 15000 });
      schedule();
    },
    refresh(items) {
      for (const item of items) {
        const key = trackedItemKey(item);
        if (entries.has(key)) forced.add(key);
      }
      schedule();
    },
    refreshItem(provider, item) { force(state, entries.keys(), { provider, item }); schedule(); },
    refreshProvider(provider) { force(state, watched(), { provider }); schedule(); },
    noteTurnFinished() {
      if (disposed || turn) return;
      turn = setTimeout(() => { turn = undefined; force(state, watched(), {}); schedule(); }, 3000);
    },
    dispose() {
      disposed = true;
      clearTimeout(timer);
      clearTimeout(turn);
      clearTimeout(saving);
    },
  };
};
