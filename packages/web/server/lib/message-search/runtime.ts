import path from 'node:path';
import fsPromises from 'node:fs/promises';
import { OpenCode } from '@opencode/client';
import { z } from 'zod';

import { createMessageSearchIndexer } from './indexer.js';
import type { IndexerClient, IndexerOptions } from './indexer.js';
import { loadSqliteOpener } from './sqlite.js';
import type { SqliteOpener } from './sqlite.js';
import { buildSnippet, countMatches, toMatchExpression, toSearchTerms } from './store.js';
import { createIdleClosingStore, openMessageSearchWorkerStore } from './worker-store.js';

const STORE_IDLE_CLOSE_MS = 10 * 60_000;
import type { GlobalMessageStreamHub } from '../event-stream/global-hub.js';
import type { SearchOptions, SessionSearchOptions } from './contracts.js';

const INDEX_FILE = 'message-search.sqlite';
const INDEX_FILE_SUFFIXES = ['', '-wal', '-shm'];
const MAX_LIMIT = 200;

const envelopeSchema = z.object({ directory: z.string().nullish() });
const payloadDirectorySchema = z.object({ properties: z.object({ directory: z.string() }) });

interface MessageSearchRuntimeOptions extends Pick<IndexerOptions, 'getArchivedSessions' | 'listRootSessions' | 'applyOwnedArchiveState' | 'logger'> {
  dataDir: string;
  buildOpenCodeUrl: (path: string, prefixOverride: string) => string;
  getOpenCodeAuthHeaders: () => Record<string, string>;
  globalEventHub: Pick<GlobalMessageStreamHub, 'subscribeEvent' | 'subscribeStatus'> & Partial<Pick<GlobalMessageStreamHub, 'isConnected'>>;
  readSettings: () => Promise<{ enabled: boolean }>;
}

const hasMessage = (error: unknown): error is { message: unknown } =>
  error != null && 'message' in Object(error);

export const createMessageSearchRuntime = ({
  dataDir,
  buildOpenCodeUrl,
  getOpenCodeAuthHeaders,
  globalEventHub,
  getArchivedSessions = async () => null,
  listRootSessions,
  applyOwnedArchiveState = (session) => session,
  readSettings,
  logger = console,
}: MessageSearchRuntimeOptions) => {
  const indexPath = path.join(dataDir, INDEX_FILE);
  const open = loadSqliteOpener();
  let enabled = false;
  let engine: Awaited<ReturnType<typeof startEngine>> | null = null;
  let failed = false;
  let transition = Promise.resolve();
  const enqueue = (work: () => Promise<void>) => {
    const run = transition.then(work);
    transition = run.catch((error) => {
      logger.warn?.('[message-search]', (hasMessage(error) ? error.message : undefined) ?? error);
    });
    return run;
  };

  const createClient = (directory: string, stopped: AbortSignal): IndexerClient => {
    const headers = { ...getOpenCodeAuthHeaders() };
    if (directory) headers['x-opencode-directory'] = encodeURIComponent(directory);
    return OpenCode.make({
      baseUrl: buildOpenCodeUrl('/', '').replace(/\/$/, ''),
      headers,
      fetch: (input, init) => fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, stopped]) : stopped }),
    });
  };

  const startEngine = async (opener: SqliteOpener) => {
    let started: {
      store: Awaited<ReturnType<typeof createIdleClosingStore>>;
      indexer: ReturnType<typeof createMessageSearchIndexer>;
      stop: (options?: { skipMaintenance?: boolean }) => Promise<void>;
    } | null = null;
    const store = await createIdleClosingStore(() => openMessageSearchWorkerStore(indexPath, opener, {
      onUnexpectedExit: (error) => {
        logger.warn?.('[message-search] worker exited unexpectedly:', error.message);
        void enqueue(async () => {
          if (!started || engine !== started) return;
          engine = null;
          failed = true;
          await started.stop();
        });
      },
    }), { idleMs: STORE_IDLE_CLOSE_MS });
    const requests = new AbortController();
    const indexer = createMessageSearchIndexer({ store, createClient: (directory) => createClient(directory, requests.signal), getArchivedSessions, listRootSessions, applyOwnedArchiveState, logger });
    const unsubscribeEvents = globalEventHub.subscribeEvent((event) => {
      const envelope = envelopeSchema.safeParse(event);
      const directory = envelope.success && envelope.data.directory !== 'global' ? envelope.data.directory ?? '' : '';
      for (const payload of event?.translated?.() ?? []) {
        const own = payloadDirectorySchema.safeParse(payload);
        indexer.processPayload(payload, directory || (own.success ? own.data.properties.directory : ''));
      }
      indexer.processArchiveEvent(event?.payload);
    });
    const unsubscribeStatus = globalEventHub.subscribeStatus((status) => {
      if (status?.type === 'connect') indexer.onConnected();
    });
    if (globalEventHub.isConnected?.()) indexer.onConnected();
    started = {
      store,
      indexer,
      stop: async (options?: { skipMaintenance?: boolean }) => {
        unsubscribeEvents?.();
        unsubscribeStatus?.();
        indexer.stop();
        requests.abort();
        await indexer.idle();
        await store.close(options);
      },
    };
    return started;
  };

  const apply = async () => {
    if (enabled && !engine && open) {
      try {
        engine = await startEngine(open);
        failed = false;
      } catch (error) {
        failed = true;
        logger.warn?.('[message-search] index unavailable:', (hasMessage(error) ? error.message : undefined) ?? error);
      }
    } else if (!enabled && engine) {
      const running = engine;
      engine = null;
      await running.stop();
    }
  };

  const indexSize = async () => {
    let bytes = 0;
    for (const suffix of INDEX_FILE_SUFFIXES) {
      const stat = await fsPromises.stat(`${indexPath}${suffix}`).catch(() => null);
      if (stat) bytes += stat.size;
    }
    return bytes;
  };

  if (open) {
    void enqueue(async () => {
      const settings = await readSettings();
      enabled = settings.enabled === true;
      await apply();
    });
  }

  return {
    supported: Boolean(open),

    setEnabled: (next: boolean) => enqueue(async () => {
      enabled = next === true;
      await apply();
    }),

    deleteIndex: () => enqueue(async () => {
      if (engine) {
        const running = engine;
        engine = null;
        await running.stop({ skipMaintenance: true });
      }
      for (const suffix of INDEX_FILE_SUFFIXES) {
        await fsPromises.rm(`${indexPath}${suffix}`, { force: true });
      }
      await apply();
    }),

    search: async ({ query, sessionId, directories, role, lifecycle = 'all', before, limit, order }: SearchOptions) => {
      const current = engine;
      if (!current) return null;
      const match = toMatchExpression(query);
      if (!match) return { status: 'query-too-short' as const, hits: [] };
      const size = Math.min(Math.max(1, limit), MAX_LIMIT);
      let hits;
      let index;
      try {
        hits = await current.store.search({
          match,
          sessionId,
          directories,
          role,
          lifecycle,
          before,
          limit: size + 1,
          order,
        });
        if (engine !== current) return null;
        index = await current.indexer.status();
      } catch (error) {
        if (engine !== current) return null;
        throw error;
      }
      if (engine !== current) return null;
      const terms = toSearchTerms(query);
      const page = hits.slice(0, size);
      const last = page[page.length - 1];
      return {
        status: 'ok' as const,
        hits: page.map((hit) => ({
          id: hit.id,
          sessionId: hit.sessionId,
          role: hit.role,
          createdAt: hit.createdAt,
          sessionTitle: hit.sessionTitle,
          directory: hit.directory,
          archived: hit.archivedAt !== null,
          snippet: buildSnippet(hit.text, terms),
          matchCount: countMatches(hit.text, terms),
        })),
        next: hits.length > size && last ? { createdAt: last.createdAt, id: last.rowId } : null,
        index,
      };
    },

    searchSessions: async ({ query, directories, role, lifecycle = 'all', before, limit, exclude = [] }: SessionSearchOptions) => {
      const current = engine;
      if (!current) return null;
      const match = toMatchExpression(query);
      if (!match) return { status: 'query-too-short' as const, hits: [] };
      const size = Math.min(Math.max(1, limit), 100);
      let result;
      let index;
      try {
        result = await current.store.searchSessions({ match, directories, role, lifecycle, before, limit: size + 1, exclude, withTotals: !before });
        if (engine !== current) return null;
        index = await current.indexer.status();
      } catch (error) {
        if (engine !== current) return null;
        throw error;
      }
      if (engine !== current) return null;
      const terms = toSearchTerms(query);
      const page = result.hits.slice(0, size);
      const last = page.at(-1);
      return {
        status: 'ok' as const,
        hits: page.map((hit) => ({
          sessionId: hit.sessionId,
          sessionTitle: hit.sessionTitle,
          directory: hit.directory,
          archived: hit.archivedAt !== null,
          messageId: hit.messageId,
          role: hit.role,
          createdAt: hit.createdAt,
          snippet: buildSnippet(hit.text, terms),
          matchCount: hit.matchCount,
        })),
        next: result.hits.length > size && last ? { createdAt: last.createdAt, sessionId: last.sessionId } : null,
        totals: result.totals,
        index,
      };
    },

    status: async () => {
      if (!open) return { state: 'unsupported', sizeBytes: 0, index: null };
      await transition;
      const sizeBytes = await indexSize();
      if (engine) return { state: 'on', sizeBytes, index: await engine.indexer.status() };
      return { state: enabled && failed ? 'failed' : 'off', sizeBytes, index: null };
    },

    stop: () => enqueue(async () => {
      enabled = false;
      await apply();
    }),
  };
};
