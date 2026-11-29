import { z } from 'zod';
import type { GlobalMessageStreamHub } from '../event-stream/global-hub.js';
import type { IndexerSession } from '../message-search/indexer.js';
import type { Application } from '../shared/http-contracts.js';
import type { JsonValue } from '../shared/json-values.js';
import { createSessionIndex, type ArchiveOverlay } from './index.js';
import { registerSessionIndexRoutes } from './routes.js';

const jsonSchema: z.ZodType<JsonValue> = z.json();
const pageSchema = z.object({
  data: z.array(jsonSchema),
  cursor: z.object({ next: z.string().nullish() }).nullish(),
});
const wrappedSchema = z.object({ data: jsonSchema });
const READ_TIMEOUT_MS = 15_000;
const PAGE_SIZE = 500;

interface SessionIndexRuntimeOptions {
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
}: SessionIndexRuntimeOptions) => {
  const readJson = async (route: string): Promise<JsonValue | null> => {
    const response = await fetch(buildOpenCodeUrl(route, ''), { headers: getOpenCodeAuthHeaders(), signal: AbortSignal.timeout(READ_TIMEOUT_MS) });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(`${route} answered ${response.status}`);
    return jsonSchema.parse(await response.json());
  };

  const index = createSessionIndex({
    listPage: async (cursor) => {
      const page = pageSchema.parse(await readJson(cursor ? `/api/session?limit=${PAGE_SIZE}&cursor=${encodeURIComponent(cursor)}` : `/api/session?limit=${PAGE_SIZE}`));
      return { data: page.data, next: page.cursor?.next ?? null };
    },
    getSession: async (sessionID) => {
      const record = await readJson(`/api/session/${encodeURIComponent(sessionID)}`);
      const wrapped = wrappedSchema.safeParse(record);
      return wrapped.success ? wrapped.data.data : record;
    },
    readArchiveOverlay,
    onEntry: (entry) => {
      if (entry.hidden) hiddenSessions.add(entry.id);
    },
  });

  globalEventHub.subscribeStatus((status) => {
    if (status.type === 'disconnect' || status.type === 'error') index.markStale();
    else if (status.type === 'connect') void index.rebuild();
  });

  return {
    index,
    observeWirePayload: (payload: JsonValue | undefined) => index.observe(payload),
    noteArchiveChange: (sessionID: string) => index.touch(sessionID),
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
