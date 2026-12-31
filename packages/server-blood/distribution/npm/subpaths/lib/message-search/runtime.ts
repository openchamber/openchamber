import { rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { OpenCode } from '@opencode/client';
import { z } from 'zod';
import { binding } from '../../native.js';
import { hasProperties } from '../shared/object-guards.js';
import type * as API from '../../../contracts/lib/message-search/runtime.js';
import { createMessageSearchIndexer } from './indexer.js';
import type { IndexerClient } from './indexer.js';
import { loadSqliteOpener } from './sqlite.js';
import type { SqliteOpener } from './sqlite.js';
import { toMatchExpression, toSearchTerms } from './store.js';
import type { MessageSearchStore } from './store.js';
import { createIdleClosingStore, openMessageSearchWorkerStore } from './worker-store.js';

type Runtime = ReturnType<typeof API.createMessageSearchRuntime>;
type Found<Method extends 'search' | 'searchSessions'> = Extract<Awaited<ReturnType<Runtime[Method]>>, { status: 'ok' }>;
type Rows = ReturnType<MessageSearchStore['search']>;
type StopOptions = { skipMaintenance?: boolean };

const page = binding<{
  (rows: Rows, terms: string[], size: number, grouped: false): Omit<Found<'search'>, 'index'>;
  (rows: Rows, terms: string[], size: number, grouped: true): Omit<Found<'searchSessions'>, 'index' | 'totals'>;
}>('messageSearch.page');
const envelopeSchema = z.object({ directory: z.string().nullish() });
const ownSchema = z.object({ properties: z.object({ directory: z.string() }) });
const IDLE_CLOSE_MS = 600_000;
const clampLimit = (limit: number, max: number) => Math.min(Math.max(1, limit), max);
const tooShort = () => ({ status: 'query-too-short' as const, hits: [] });

export const createMessageSearchRuntime: typeof API.createMessageSearchRuntime = ({
  dataDir, buildOpenCodeUrl, getOpenCodeAuthHeaders, globalEventHub, getArchivedSessions = async () => null,
  listRootSessions, applyOwnedArchiveState = session => session, readSettings, logger = console,
}) => {
  const indexPath = join(dataDir, 'message-search.sqlite');
  const files = ['', '-wal', '-shm'].map(suffix => indexPath + suffix);
  const opener = loadSqliteOpener();
  let enabled = false;
  let failed = false;
  let engine: Awaited<ReturnType<typeof startEngine>> | null = null;
  let transition = Promise.resolve();

  function enqueue(work: () => Promise<void>) {
    const result = transition.then(work);
    transition = result.catch(error => { logger.warn?.('[message-search]', (hasProperties(error) ? error.message : undefined) ?? error); });
    return result;
  }
  function clientFor(directory: string, stopped: AbortSignal): IndexerClient {
    const headers = { ...getOpenCodeAuthHeaders() };
    if (directory) headers['x-opencode-directory'] = encodeURIComponent(directory);
    return OpenCode.make({
      baseUrl: buildOpenCodeUrl('/', '').replace(/\/$/, ''), headers,
      fetch: (input, init) => fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, stopped]) : stopped }),
    });
  }
  async function startEngine(open: SqliteOpener) {
    let abandon = async () => {};
    const store = await createIdleClosingStore(() => openMessageSearchWorkerStore(indexPath, open, {
      onUnexpectedExit(error) {
        logger.warn?.('[message-search] worker exited unexpectedly:', error.message);
        void enqueue(() => abandon());
      },
    }), { idleMs: IDLE_CLOSE_MS });
    const requests = new AbortController();
    const indexer = createMessageSearchIndexer({
      store, createClient: directory => clientFor(directory, requests.signal),
      getArchivedSessions, listRootSessions, applyOwnedArchiveState, logger,
    });
    const events = globalEventHub.subscribeEvent(event => {
      const envelope = envelopeSchema.safeParse(event);
      const directory = envelope.success && envelope.data.directory !== 'global' ? envelope.data.directory ?? '' : '';
      for (const payload of event?.translated?.() ?? []) {
        const own = ownSchema.safeParse(payload);
        indexer.processPayload(payload, directory || (own.success ? own.data.properties.directory : ''));
      }
      indexer.processArchiveEvent(event?.payload);
    });
    const status = globalEventHub.subscribeStatus(update => { if (update?.type === 'connect') indexer.onConnected(); });
    if (globalEventHub.isConnected?.()) indexer.onConnected();
    const started = {
      store, indexer,
      async stop(options?: StopOptions) {
        events?.();
        status?.();
        indexer.stop();
        requests.abort();
        await indexer.idle();
        await store.close(options);
      },
    };
    abandon = async () => {
      if (engine !== started) return;
      failed = true;
      await halt();
    };
    return started;
  }
  async function halt(options?: StopOptions) {
    const running = engine;
    engine = null;
    await running?.stop(options);
  }
  async function apply() {
    if (!enabled) return halt();
    if (engine || !opener) return;
    try {
      engine = await startEngine(opener);
      failed = false;
    } catch (error) {
      failed = true;
      logger.warn?.('[message-search] index unavailable:', (hasProperties(error) ? error.message : undefined) ?? error);
    }
  }
  async function read<Result>(work: (current: NonNullable<typeof engine>) => Promise<Result>) {
    const current = engine;
    if (!current) return null;
    try {
      const result = await work(current);
      if (engine !== current) return null;
      const index = await current.indexer.status();
      return engine === current ? { result, index } : null;
    } catch (error) {
      if (engine !== current) return null;
      throw error;
    }
  }
  if (opener) void enqueue(async () => {
    enabled = (await readSettings()).enabled === true;
    await apply();
  });

  return {
    supported: Boolean(opener),
    setEnabled: next => enqueue(async () => {
      enabled = next === true;
      await apply();
    }),
    deleteIndex: () => enqueue(async () => {
      await halt({ skipMaintenance: true });
      for (const file of files) await rm(file, { force: true });
      await apply();
    }),
    async search({ query, sessionId, directories, role, lifecycle = 'all', before, limit, order }) {
      if (!engine) return null;
      const match = toMatchExpression(query);
      if (!match) return tooShort();
      const size = clampLimit(limit, 200);
      const found = await read(({ store }) => store.search({ match, sessionId, directories, role, lifecycle, before, limit: size + 1, order }));
      return found && { ...page(found.result, toSearchTerms(query), size, false), index: found.index };
    },
    async searchSessions({ query, directories, role, lifecycle = 'all', before, limit, exclude = [] }) {
      if (!engine) return null;
      const match = toMatchExpression(query);
      if (!match) return tooShort();
      const size = clampLimit(limit, 100);
      const found = await read(({ store }) => store.searchSessions({
        match, directories, role, lifecycle, before, limit: size + 1, exclude, withTotals: !before,
      }));
      return found && { ...page(found.result.hits, toSearchTerms(query), size, true), totals: found.result.totals, index: found.index };
    },
    async status() {
      if (!opener) return { state: 'unsupported', sizeBytes: 0, index: null };
      await transition;
      const sizes = await Promise.all(files.map(file => stat(file).then(({ size }) => size, () => 0)));
      const sizeBytes = sizes.reduce((sum, size) => sum + size, 0);
      if (engine) return { state: 'on', sizeBytes, index: await engine.indexer.status() };
      return { state: enabled && failed ? 'failed' : 'off', sizeBytes, index: null };
    },
    stop: () => enqueue(async () => {
      enabled = false;
      await apply();
    }),
  };
};
