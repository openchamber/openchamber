import { z } from 'zod';
import { PERMISSION_MODES, type PermissionMode } from '../permission-auto-accept/modes.js';
import { leadMarkSchema } from '../session-lead/metadata.js';
import { isLeadSession } from '../session-lead/lead-policy.js';
import { sessionParentId, sessionWalkLink, type SessionWalkLink } from '../session-lineage.js';
import { asNonEmptyString, isRecord } from '../shared/guards.js';
import type { JsonValue } from '../shared/json-values.js';

export interface IndexedSession {
  model?: string | undefined;
  tokens?: number | undefined;
  cacheReadTokens?: number | undefined;
  cost?: number | undefined;
  poolId?: string | undefined;
  id: string;
  parentID: string | null;
  walkLink?: SessionWalkLink | undefined;
  kind: string | null;
  directory: string;
  title: string;
  created: number;
  updated: number;
  idle: number;
  archived: number | null;
  pinned: boolean;
  pin: { at: number; list: string | null } | null;
  inWork: boolean;
  hidden: boolean;
  leadDirectory: string | null;
  permissionMode: PermissionMode | null;
}

export type SessionIndexState = 'empty' | 'building' | 'ready' | 'stale';
export type SessionIndexChange = { before: IndexedSession | null; after: IndexedSession | null };

export type ArchiveOverlay = Record<string, number | null> | null;

interface ListPage {
  data: JsonValue[];
  next: string | null;
}

export interface SessionIndexDependencies {
  listPage: (cursor: string | null) => Promise<ListPage>;
  getSession: (sessionID: string) => Promise<JsonValue | null>;
  readArchiveOverlay: () => Promise<ArchiveOverlay>;
  onEntry?: (entry: IndexedSession, record: JsonValue) => void;
  onChange?: (change?: SessionIndexChange) => void;
  onStale?: () => void;
  refreshDelayMs?: number;
  refreshConcurrency?: number;
  maxPages?: number;
}

const time = z.number().catch(0);
const amount = z.number().nonnegative();
const sessionTokens = z.object({
  input: amount, output: amount, reasoning: amount, cache: z.object({ read: amount, write: amount }),
});
const totalTokens = (value: z.infer<typeof sessionTokens>) => value.input + value.output + value.reasoning + value.cache.read + value.cache.write;
export const sessionTokenCount = sessionTokens.transform(totalTokens);
const usage = z.object({ sessionID: z.string(), tokens: sessionTokens, cost: amount });

const modelSchema = z.object({ providerID: z.string(), id: z.string(), variant: z.string().nullish() })
  .transform(({ providerID, id, variant }) => `${providerID}/${id}${variant ? `#${variant}` : ''}`);

const recordSchema = z.object({
  model: modelSchema.optional().catch(undefined),
  tokens: sessionTokens.optional().catch(undefined),
  cost: amount.optional().catch(undefined),
  id: z.string().min(1),
  parentID: z.string().nullish().catch(null),
  title: z.string().catch(''),
  directory: z.string().optional().catch(undefined),
  location: z.object({ directory: z.string() }).partial().nullish().catch(null),
  time: z.object({ created: time, updated: time, idle: time, archived: time }).partial().nullish().catch(null),
  metadata: z.object({
    hidden: z.unknown().optional(),
    permissions: z.object({ mode: z.enum(PERMISSION_MODES) }).nullish().catch(null),
    openchamber: z.object({
      pinned: z.object({ at: z.number(), list: z.string().min(1).optional() }).nullish().catch(null),
      work: z.object({ state: z.string() }).nullish().catch(null),
      kind: z.string().nullish().catch(null),
      poolId: z.string().optional().catch(undefined),
      parentID: z.unknown().optional(),
      lead: leadMarkSchema.nullish().catch(null),
    }).nullish().catch(null),
  }).nullish().catch(null),
});

const listedFieldsDiffer = (left: IndexedSession, right: IndexedSession) => left.title !== right.title
  || left.leadDirectory !== right.leadDirectory
  || left.directory !== right.directory || left.archived !== right.archived || left.hidden !== right.hidden
  || left.parentID !== right.parentID || left.pin?.at !== right.pin?.at || left.pin?.list !== right.pin?.list;

export const activityTime = (entry: Pick<IndexedSession, 'idle' | 'updated' | 'created'>): number =>
  entry.idle || entry.updated || entry.created;

export const archivedWithOverlay = (sessionID: string, recordArchived: number | null, overlay: ArchiveOverlay) => {
  const overlaid = overlay && Object.hasOwn(overlay, sessionID) ? overlay[sessionID] : undefined;
  return overlaid === undefined ? recordArchived : overlaid;
};

export const toIndexedSession = (value: JsonValue, overlay: ArchiveOverlay): IndexedSession | null => {
  const parsed = recordSchema.safeParse(value);
  if (!parsed.success) return null;
  const record = parsed.data;
  const archived = archivedWithOverlay(record.id, record.time?.archived || null, overlay);
  const parentID = sessionParentId(record);
  const hidden = record.metadata?.hidden === true;
  const leadDirectory = !archived && !hidden && isLeadSession({ parentID, metadata: record.metadata })
    ? asNonEmptyString(record.location?.directory) ?? asNonEmptyString(record.directory) ?? ''
    : null;
  return {
    id: record.id,
    model: record.model,
    tokens: record.tokens && totalTokens(record.tokens),
    cacheReadTokens: record.tokens?.cache.read,
    cost: record.cost,
    poolId: record.metadata?.openchamber?.poolId,
    parentID,
    walkLink: sessionWalkLink(value, record.id),
    kind: record.metadata?.openchamber?.kind ?? null,
    directory: record.location?.directory ?? record.directory ?? '',
    title: record.title,
    created: record.time?.created ?? 0,
    updated: record.time?.updated ?? 0,
    idle: record.time?.idle ?? 0,
    archived,
    pinned: Boolean(record.metadata?.openchamber?.pinned),
    pin: record.metadata?.openchamber?.pinned ? { at: record.metadata.openchamber.pinned.at, list: record.metadata.openchamber.pinned.list ?? null } : null,
    inWork: record.metadata?.openchamber?.work?.state === 'open',
    hidden,
    leadDirectory,
    permissionMode: record.metadata?.permissions?.mode ?? null,
  };
};

const wireEventSchema = z.object({
  type: z.string().startsWith('session.'),
  data: z.object({
    sessionID: z.string().min(1).optional().catch(undefined),
    info: z.object({ id: z.string().min(1) }).optional().catch(undefined),
  }),
});

const STREAMING_EVENTS = new Set([
  'session.status', 'session.text.delta', 'session.reasoning.delta', 'session.tool.input.delta',
  'session.step.streamed', 'session.step.first-token', 'session.compaction.delta', 'session.tool.progress',
  'session.usage.updated',
]);

const INDEXED_FIELD_EVENTS = new Set([
  'session.created', 'session.forked', 'session.renamed', 'session.metadata.updated', 'session.moved',
  'session.agent.selected', 'session.model.selected',
  'session.archived', 'session.unarchived', 'session.idle', 'session.execution.succeeded',
  'session.execution.failed', 'session.execution.interrupted', 'session.revert.staged',
  'session.revert.cleared', 'session.revert.committed',
]);

const SETTLE_TIMEOUT_MS = 10_000;

const MAX_RECONCILE_ROUNDS = 5;

export function createSessionIndex({
  listPage,
  getSession,
  readArchiveOverlay,
  onEntry = () => {},
  onChange = () => {},
  onStale = () => {},
  refreshDelayMs = 250,
  refreshConcurrency = 6,
  maxPages = 10_000,
}: SessionIndexDependencies) {
  const entries = new Map<string, IndexedSession>();
  const usageListeners = new Set<(entry: IndexedSession) => void>();
  const children = new Map<string, Set<string>>();
  const unlink = (entry: IndexedSession | undefined) => {
    if (!entry?.parentID) return;
    const siblings = children.get(entry.parentID);
    siblings?.delete(entry.id);
    if (!siblings?.size) children.delete(entry.parentID);
  };
  const leads = new Map<string, IndexedSession>();
  const dirty = new Set<string>();
  let refreshing: ReadonlySet<string> = new Set();
  const deleted = new Set<string>();
  const lifecycle = new Map<string, number>();
  const readyWaiters = new Set<(ready: boolean) => void>();
  let state: SessionIndexState = 'empty';
  let generation = 0;
  let refreshTimer: ReturnType<typeof setTimeout> | null = null;
  let refreshRun: { generation: number; promise: Promise<void> } | null = null;

  const settleWaiters = (ready: boolean) => {
    for (const resolve of readyWaiters) resolve(ready);
    readyWaiters.clear();
  };

  const indexed = (record: JsonValue, archiveOverlay: ArchiveOverlay) => {
    const entry = toIndexedSession(record, archiveOverlay);
    if (!entry) throw new Error('Invalid session record');
    onEntry(entry, record);
    return entry;
  };

  const removeEntry = (target: Map<string, IndexedSession>, sessionID: string) => {
    const before = target.get(sessionID);
    target.delete(sessionID);
    if (target !== entries) return;
    unlink(before);
    leads.delete(sessionID);
    if (before && state === 'ready') onChange({ before, after: null });
  };

  const putEntry = (target: Map<string, IndexedSession>, entry: IndexedSession) => {
    const previous = target.get(entry.id);
    target.set(entry.id, entry);
    if (target !== entries) return;
    if (entry.parentID !== previous?.parentID) {
      unlink(previous);
      if (entry.parentID) {
        const siblings = children.get(entry.parentID) ?? new Set<string>();
        siblings.add(entry.id);
        children.set(entry.parentID, siblings);
      }
    }
    if (entry.leadDirectory === null) leads.delete(entry.id);
    else leads.set(entry.id, entry);
    if (state === 'ready' && (!previous || listedFieldsDiffer(previous, entry))) onChange({ before: previous ?? null, after: entry });
    if (previous && (previous.idle !== entry.idle || previous.created !== entry.created || previous.poolId !== entry.poolId
      || previous.tokens !== entry.tokens || previous.cacheReadTokens !== entry.cacheReadTokens || previous.cost !== entry.cost)) {
      for (const listener of usageListeners) listener(entry);
    }
  };

  const readInto = async (target: Map<string, IndexedSession>, walk: number, sessionID: string, archiveOverlay: ArchiveOverlay) => {
    const version = lifecycle.get(sessionID);
    const record = deleted.has(sessionID) ? null : await getSession(sessionID);
    if (walk !== generation || lifecycle.get(sessionID) !== version) return;
    const entry = record === null || deleted.has(sessionID) ? null : indexed(record, archiveOverlay);
    if (entry && entry.id !== sessionID) throw new Error('Session read returned a different id');
    if (entry) putEntry(target, entry);
    else removeEntry(target, sessionID);
  };

  const refreshInto = async (target: Map<string, IndexedSession>, walk: number, batch: string[]) => {
    let complete = true;
    let archiveOverlay;
    try {
      archiveOverlay = await readArchiveOverlay();
    } catch {
      return false;
    }
    const queue = [...batch];
    const worker = async () => {
      for (let sessionID = queue.shift(); sessionID !== undefined && walk === generation; sessionID = queue.shift()) {
        try {
          await readInto(target, walk, sessionID, archiveOverlay);
        } catch {
          complete = false;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(refreshConcurrency, batch.length) }, worker));
    return complete;
  };

  const flushDirty = async (walk: number) => {
    while (dirty.size > 0 && walk === generation) {
      const batch = [...dirty];
      const inFlight = new Set(batch);
      refreshing = inFlight;
      dirty.clear();
      const complete = await refreshInto(entries, walk, batch);
      if (refreshing === inFlight) refreshing = new Set();
      if (!complete && walk === generation && state === 'ready') {
        state = 'stale';
        onStale();
      }
    }
  };

  const startRefresh = () => {
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = null;
    if (refreshRun?.generation === generation) return refreshRun.promise;
    const run = { generation, promise: flushDirty(generation) };
    refreshRun = run;
    void run.promise.finally(() => { if (refreshRun === run) refreshRun = null; });
    return run.promise;
  };

  const scheduleRefresh = () => {
    if (state === 'building' || refreshTimer || refreshRun?.generation === generation) return;
    refreshTimer = setTimeout(() => { void startRefresh(); }, refreshDelayMs);
  };

  const walkList = async (walk: number, archiveOverlay: ArchiveOverlay) => {
    const next = new Map<string, IndexedSession>();
    const seenCursors = new Set<string>();
    let cursor: string | null = null;
    for (let page = 0; page < maxPages; page += 1) {
      const answer = await listPage(cursor);
      if (walk !== generation) return null;
      for (const record of answer.data) {
        const entry = indexed(record, archiveOverlay);
        next.set(entry.id, entry);
      }
      cursor = answer.next;
      if (!cursor) return next;
      if (seenCursors.has(cursor) || answer.data.length === 0) throw new Error('Session list pagination did not advance');
      seenCursors.add(cursor);
    }
    throw new Error('Session list pagination did not settle');
  };

  const whenReady = (): Promise<boolean> => {
    if (state === 'ready') return Promise.resolve(true);
    if (state === 'stale') return Promise.resolve(false);
    return new Promise((resolve) => { readyWaiters.add(resolve); });
  };

  const reconcileInto = async (next: Map<string, IndexedSession>, walk: number) => {
    for (let round = 0; dirty.size > 0; round += 1) {
      if (round === MAX_RECONCILE_ROUNDS) throw new Error('Sessions kept changing while the index was being built');
      const batch = [...dirty];
      dirty.clear();
      if (!(await refreshInto(next, walk, batch))) throw new Error('A session changed during the walk could not be read again');
      if (walk !== generation) return false;
    }
    return true;
  };

  const rebuild = async (): Promise<boolean> => {
    const walk = ++generation;
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = null;
    deleted.clear();
    state = 'building';
    try {
      const archiveOverlay = await readArchiveOverlay();
      const next = await walkList(walk, archiveOverlay);
      if (walk !== generation || !next) return false;
      if (!(await reconcileInto(next, walk)) || walk !== generation) return false;
      for (const sessionID of deleted) next.delete(sessionID);
      entries.clear();
      children.clear();
      leads.clear();
      for (const entry of next.values()) putEntry(entries, entry);
      state = 'ready';
      settleWaiters(true);
      onChange();
      if (dirty.size > 0) scheduleRefresh();
      return true;
    } catch (error) {
      if (walk !== generation) return false;
      state = 'stale';
      console.warn('[session-index] could not read the session list:', error instanceof Error ? error.message : error);
      settleWaiters(false);
      return false;
    }
  };

  return {
    rebuild,
    created(record: JsonValue) {
      const entry = toIndexedSession(record, null);
      if (!entry || entries.has(entry.id) || deleted.has(entry.id)) return;
      putEntry(entries, entry);
      if (state === 'building') dirty.add(entry.id);
    },
    onUsage(listener: (entry: IndexedSession) => void) {
      usageListeners.add(listener);
      return () => usageListeners.delete(listener);
    },
    observe(payload: JsonValue | undefined) {
      if (isRecord(payload) && payload.type === 'session.usage.updated') {
        const update = usage.safeParse(payload.data).data;
        const entry = update && entries.get(update.sessionID);
        if (entry && update) {
          const tokens = totalTokens(update.tokens);
          if (entry.tokens === tokens && entry.cacheReadTokens === update.tokens.cache.read && entry.cost === update.cost) return;
          entry.tokens = tokens;
          entry.cacheReadTokens = update.tokens.cache.read;
          entry.cost = update.cost;
          for (const listener of usageListeners) listener(entry);
        }
        return;
      }
      const parsed = wireEventSchema.safeParse(payload);
      if (!parsed.success || STREAMING_EVENTS.has(parsed.data.type)) return;
      if (state !== 'building' && parsed.data.type !== 'session.deleted' && !INDEXED_FIELD_EVENTS.has(parsed.data.type)) return;
      const sessionID = parsed.data.data.sessionID ?? parsed.data.data.info?.id;
      if (!sessionID) return;
      if (parsed.data.type === 'session.created' || parsed.data.type === 'session.deleted') {
        lifecycle.set(sessionID, (lifecycle.get(sessionID) ?? 0) + 1);
      }
      if (parsed.data.type === 'session.created') deleted.delete(sessionID);
      if (parsed.data.type === 'session.deleted') {
        deleted.add(sessionID);
        dirty.delete(sessionID);
        removeEntry(entries, sessionID);
        return;
      }
      dirty.add(sessionID);
      scheduleRefresh();
    },
    touch(sessionID: string) {
      dirty.add(sessionID);
      scheduleRefresh();
    },
    markStale() {
      generation += 1;
      if (refreshTimer) clearTimeout(refreshTimer);
      refreshTimer = null;
      if (state !== 'empty') state = 'stale';
      settleWaiters(false);
    },
    settle: () => (state === 'building' ? Promise.resolve() : startRefresh()),
    async whenSettled(): Promise<boolean> {
      if (!(await whenReady())) return false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const drained = await Promise.race([
        startRefresh().then(() => true),
        new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), SETTLE_TIMEOUT_MS); }),
      ]);
      clearTimeout(timer);
      return drained && state === 'ready';
    },
    state: () => state,
    whenReady,
    get: (sessionID: string) => entries.get(sessionID) ?? null,
    currentWalkLink: (sessionID: string): SessionWalkLink | undefined => (
      state !== 'ready' || dirty.has(sessionID) || refreshing.has(sessionID) ? undefined : entries.get(sessionID)?.walkLink
    ),
    entries: (): Iterable<IndexedSession> => entries.values(),
    *tree(root: string): Iterable<IndexedSession> {
      const visit = new Set([root]);
      for (const id of visit) {
        const session = entries.get(id);
        if (session) yield session;
        for (const child of children.get(id) ?? []) visit.add(child);
      }
    },
    leads: (): Iterable<IndexedSession> => leads.values(),
  };
}

export type SessionIndex = ReturnType<typeof createSessionIndex>;
