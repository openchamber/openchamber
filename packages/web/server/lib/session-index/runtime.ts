import { z } from 'zod';
import { OpenCode } from '@opencode/client';
import type { GlobalMessageStreamHub } from '../event-stream/global-hub.js';
import type { IndexerSession } from '../message-search/indexer.js';
import type { Application } from '../shared/http-contracts.js';
import type { JsonValue } from '../shared/json-values.js';
import { createSessionIndex, toIndexedSession, type ArchiveOverlay, type IndexedSession, type SessionIndexChange } from './index.js';
import { registerSessionIndexRoutes } from './routes.js';

const jsonSchema: z.ZodType<JsonValue> = z.json();
const pageSchema = z.object({
  data: z.array(jsonSchema),
  cursor: z.object({ next: z.string().min(1).nullish() }).nullish(),
  next: z.string().min(1).nullish(),
});
const wrappedSchema = z.object({ data: jsonSchema });
const READ_TIMEOUT_MS = 15_000;
const PAGE_SIZE = 500;
const FALLBACK_PAGE_SIZE = 200;
const REBUILD_RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 10_000, 30_000];

const newestFirst = (left: IndexedSession, right: IndexedSession) =>
  right.updated - left.updated || Buffer.compare(Buffer.from(right.id), Buffer.from(left.id));

interface SessionIndexRuntimeOptions {
  observeHidden?: (record: JsonValue) => void;
  buildOpenCodeUrl: (route: string, prefix: string) => string;
  getOpenCodeAuthHeaders: () => Record<string, string>;
  globalEventHub: Pick<GlobalMessageStreamHub, 'subscribeStatus'>;
  readArchiveOverlay: () => Promise<ArchiveOverlay>;
  hiddenSessions: { add: (sessionID: string) => void; has: (sessionID: string) => boolean };
}

export const createSessionIndexRuntime = ({
  buildOpenCodeUrl,
  getOpenCodeAuthHeaders,
  globalEventHub,
  readArchiveOverlay,
  hiddenSessions,
  observeHidden,
}: SessionIndexRuntimeOptions) => {
  const readJson = async (route: string): Promise<JsonValue | undefined> => {
    const response = await fetch(buildOpenCodeUrl(route, ''), { headers: getOpenCodeAuthHeaders(), signal: AbortSignal.timeout(READ_TIMEOUT_MS) });
    if (response.status === 404) return undefined;
    if (!response.ok) throw new Error(`${route} answered ${response.status}`);
    return jsonSchema.parse(await response.json());
  };

  const changeListeners = new Set<(change?: SessionIndexChange) => void>();
  const index = createSessionIndex({
    listPage: async (cursor) => {
      const page = pageSchema.parse(await readJson(cursor ? `/api/session?limit=${PAGE_SIZE}&cursor=${encodeURIComponent(cursor)}` : `/api/session?limit=${PAGE_SIZE}`));
      return { data: page.data, next: page.cursor ? page.cursor.next ?? null : page.next ?? null };
    },
    getSession: async (sessionID) => {
      const record = await readJson(`/api/session/${encodeURIComponent(sessionID)}`);
      if (record === undefined) return null;
      const wrapped = wrappedSchema.safeParse(record);
      const session = wrapped.success ? wrapped.data.data : record;
      if (session === null) throw new Error('Empty session record');
      return session;
    },
    readArchiveOverlay,
    onEntry: (entry, record) => {
      if (entry.hidden) hiddenSessions.add(entry.id);
      if (entry.hidden && entry.kind === 'lead-review') observeHidden?.(record);
    },
    onChange: (change) => {
      for (const listener of changeListeners) listener(change);
    },
    onStale: () => {
      scheduleRebuild(connection, 0);
    },
  });

  let connection = 0;
  let connected = false;
  let rebuildRetry: ReturnType<typeof setTimeout> | null = null;
  const clearRebuildRetry = () => {
    if (rebuildRetry !== null) clearTimeout(rebuildRetry);
    rebuildRetry = null;
  };
  const scheduleRebuild = (generation: number, attempt: number) => {
    if (!connected || connection !== generation || rebuildRetry !== null) return;
    const delay = REBUILD_RETRY_DELAYS_MS[Math.min(attempt, REBUILD_RETRY_DELAYS_MS.length - 1)];
    rebuildRetry = setTimeout(() => {
      rebuildRetry = null;
      void rebuild(generation, attempt + 1);
    }, delay);
    rebuildRetry.unref();
  };
  const markStale = () => {
    connected = false;
    connection += 1;
    clearRebuildRetry();
    index.markStale();
  };
  const rebuild = async (generation: number, attempt: number) => {
    if (await index.rebuild() || !connected || connection !== generation) return;
    scheduleRebuild(generation, attempt);
  };
  globalEventHub.subscribeStatus((status) => {
    if (status.type === 'disconnect' || status.type === 'error') markStale();
    else if (status.type === 'connect') {
      connected = true;
      clearRebuildRetry();
      void rebuild(++connection, 0);
    }
  });

  const listLeads = async (signal: AbortSignal) => {
    const leads: { id: string; directory: string }[] = [];
    const settled = index.state() !== 'empty' && await index.whenSettled();
    signal.throwIfAborted();
    if (settled) {
      for (const entry of Array.from(index.leads()).sort(newestFirst)) {
        if (entry.leadDirectory !== null && !hiddenSessions.has(entry.id)) {
          leads.push({ id: entry.id, directory: entry.leadDirectory });
        }
      }
      return leads;
    }

    const client = OpenCode.make({ baseUrl: buildOpenCodeUrl('/', '').replace(/\/$/, ''), headers: getOpenCodeAuthHeaders(), fetch });
    const overlay = await readArchiveOverlay();
    const seenCursors = new Set<string>();
    const seenIds = new Set<string>();
    let cursor: string | undefined;
    for (let pageNumber = 0; pageNumber < 10_000; pageNumber += 1) {
      signal.throwIfAborted();
      const page = pageSchema.parse(await client.session.list({ parentID: null, limit: FALLBACK_PAGE_SIZE, cursor }, {
        signal: AbortSignal.any([signal, AbortSignal.timeout(READ_TIMEOUT_MS)]),
      }));
      for (const record of page.data) {
        const entry = toIndexedSession(record, overlay);
        if (!entry) throw new Error('Invalid session record');
        if (entry.hidden || hiddenSessions.has(entry.id) || entry.parentID || seenIds.has(entry.id)) continue;
        seenIds.add(entry.id);
        if (entry.leadDirectory !== null) leads.push({ id: entry.id, directory: entry.leadDirectory });
      }
      const next = page.cursor ? page.cursor.next : page.next;
      if (!next) return leads;
      if (seenCursors.has(next) || page.data.length === 0) throw new Error('Session list pagination did not advance');
      seenCursors.add(next);
      cursor = next;
    }
    throw new Error('Session list pagination did not settle');
  };

  const noteArchiveChange = (sessionID: string) => index.touch(sessionID);
  return {
    index,
    subscribe: (listener: (change?: SessionIndexChange) => void) => {
      changeListeners.add(listener);
      return () => { changeListeners.delete(listener); };
    },
    listLeads,
    markStale,
    observeWirePayload: (payload: JsonValue | undefined) => index.observe(payload),
    noteArchiveChange,
    sessionHooks: (notifyArchive: (sessionID: string, archivedAt: number | null) => void) => ({
      indexCreated: index.created,
      onSessionArchived(sessionID: string, archivedAt: number | null) {
        noteArchiveChange(sessionID);
        notifyArchive(sessionID, archivedAt);
      },
    }),
    registerRoutes: (app: Application) => registerSessionIndexRoutes(app, index, (sessionID) => hiddenSessions.has(sessionID)),
    listRootSessions: async (): Promise<IndexerSession[] | null> => {
      if (!(await index.whenSettled())) return null;
      const roots: IndexerSession[] = [];
      for (const entry of index.entries()) {
        if (entry.parentID) continue;
        const archived = entry.archived ?? undefined;
        roots.push({ id: entry.id, title: entry.title, location: { directory: entry.directory }, time: { created: entry.created, updated: entry.updated, archived } });
      }
      return roots;
    },
    readInventory: async (): Promise<Map<string, string> | null> => {
      if (!(await index.whenSettled())) return null;
      const inventory = new Map<string, string>();
      for (const entry of index.entries()) if (entry.directory) inventory.set(entry.id, entry.directory);
      return inventory;
    },
  };
};
