import { z } from 'zod';
import { PERMISSION_MODES, type PermissionMode } from '../permission-auto-accept/modes.js';
import { leadMarkSchema } from '../session-lead/metadata.js';
import { sessionParentId } from '../session-lineage.js';
import { asNonEmptyString } from '../shared/guards.js';
import type { JsonValue } from '../shared/json-values.js';

export interface IndexedSession {
  id: string;
  parentID: string | null;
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
  onEntry?: (entry: IndexedSession) => void;
  onChange?: (change?: SessionIndexChange) => void;
  onStale?: () => void;
  refreshDelayMs?: number;
  refreshConcurrency?: number;
  maxPages?: number;
}

const time = z.number().catch(0);

const recordSchema = z.object({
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
      parentID: z.unknown().optional(),
      lead: leadMarkSchema.nullish().catch(null),
    }).nullish().catch(null),
  }).nullish().catch(null),
});

const listedFieldsDiffer = (left: IndexedSession, right: IndexedSession) => left.title !== right.title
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
  const leadDirectory = !parentID && !archived && !hidden && record.metadata?.openchamber?.lead
    ? asNonEmptyString(record.location?.directory) ?? asNonEmptyString(record.directory) ?? ''
    : null;
  return {
    id: record.id,
    parentID,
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
  const leads = new Map<string, IndexedSession>();
  const dirty = new Set<string>();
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
    onEntry(entry);
    return entry;
  };

  const removeEntry = (target: Map<string, IndexedSession>, sessionID: string) => {
    const before = target.get(sessionID);
    target.delete(sessionID);
    if (target !== entries) return;
    leads.delete(sessionID);
    if (before && state === 'ready') onChange({ before, after: null });
  };

  const putEntry = (target: Map<string, IndexedSession>, entry: IndexedSession) => {
    const previous = target.get(entry.id);
    target.set(entry.id, entry);
    if (target !== entries) return;
    if (state === 'ready' && (!previous || listedFieldsDiffer(previous, entry))) onChange({ before: previous ?? null, after: entry });
    if (entry.leadDirectory === null) leads.delete(entry.id);
    else leads.set(entry.id, entry);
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
      dirty.clear();
      const complete = await refreshInto(entries, walk, batch);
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
    observe(payload: JsonValue | undefined) {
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
    entries: (): Iterable<IndexedSession> => entries.values(),
    leads: (): Iterable<IndexedSession> => leads.values(),
  };
}

export type SessionIndex = ReturnType<typeof createSessionIndex>;
