import fs from 'node:fs/promises';
import path from 'node:path';

import type { ChannelMessage } from '@openchamber/account-core';
import express from 'express';
import { z } from 'zod';

import type { Application } from '../shared/http-contracts.js';
import { fetchWithOutboundProxy } from '../outbound-proxy.js';
import { createSyncChannel } from './channel.js';
import { nodeCompression } from './compression.js';
import type { ItemBody, KeyAccess, SyncAdapter, SyncPolicy, SyncTransport } from './contracts.js';
import { createKeyringKeyAccess, readDevSyncConfig } from './dev-keys.js';
import { createSyncEngine, SECRET_NAMESPACES, type SyncEngine } from './engine.js';
import { createSyncScheduler } from './scheduler.js';
import { createSyncStateStore, writeFileDurable } from './state-store.js';
import type { SyncStatusSnapshot } from './status.js';
import { createHttpSyncTransport } from './transport.js';

export const OFF_BY_DEFAULT = new Set(['ssh-keys']);

export type AccountSyncServerOptions = {
  dataDir: string;
  adapters: () => SyncAdapter[];
  isIdle: () => boolean;
  broadcast: (event: { type: string; properties: { status: SyncStatusSnapshot } }) => void;
  readPolicy: () => SyncPolicy;
  keys?: AccountKeysProvider;
  env?: NodeJS.ProcessEnv;
  logger?: Pick<Console, 'warn' | 'info'>;
};

export type AccountKeysProvider = {
  onKeys(listener: (accountId: string, keys: KeyAccess | null) => void): () => void;
  onChannel(listener: (accountId: string, message: ChannelMessage | { t: 'open' }) => void): () => void;
  syncCredential(): { accountId: string; apiUrl: string; token: string } | null;
};

const kindsSchema = z.record(z.string(), z.boolean());
type KindSwitches = z.infer<typeof kindsSchema>;
const choiceSchema = z.object({ choice: z.enum(['account', 'local']) });
const confirmSchema = z.object({ namespace: z.string(), token: z.string() });
const nowSchema = z.object({ namespace: z.string().optional() });

const unrefTimer = (callback: () => void, ms: number) => {
  const handle = setTimeout(callback, ms);
  handle.unref?.();
  return () => clearTimeout(handle);
};

export const SYNC_TEST_DIR_ENV = 'OPENCHAMBER_ACCOUNT_SYNC_TEST_DIR';

const testAdapters = async (env: NodeJS.ProcessEnv): Promise<SyncAdapter[]> => {
  const dir = (env[SYNC_TEST_DIR_ENV] ?? '').trim();
  if (!dir) return [];
  const support: { createFolderAdapter: (root: string, hooks: Record<string, never>, namespace: string) => SyncAdapter } =
    await import(new URL('./test-support/folder-adapter.js', import.meta.url).href);
  return [support.createFolderAdapter(dir, {}, 'sync-test')];
};

export const createAccountSyncServer = (options: AccountSyncServerOptions) => {
  const logger = options.logger ?? console;
  const kindsFile = path.join(options.dataDir, 'account-sync', 'kinds.json');
  let kinds: KindSwitches = {};
  let engine: SyncEngine | null = null;
  let adapters: SyncAdapter[] = [];
  let scheduler: ReturnType<typeof createSyncScheduler> | null = null;

  const kindEnabled = (namespace: string) => kinds[namespace] ?? !OFF_BY_DEFAULT.has(namespace);

  const loadKinds = async () => {
    try {
      kinds = kindsSchema.parse(JSON.parse(await fs.readFile(kindsFile, 'utf8')));
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) logger.warn(`[account-sync] kinds.json is not readable, using defaults: ${error instanceof Error ? error.message : error}`);
      kinds = {};
    }
  };

  type Running = { accountId: string | null; incarnation: string; stop: () => void; requestPull: (namespace?: string) => void };
  let running: Running | null = null;
  let stopKeys: (() => void) | null = null;

  const stopEngine = () => {
    running?.stop();
    running = null;
    engine = null;
    scheduler = null;
  };

  const retireOldState = async (keys: KeyAccess) => {
    const store = createSyncStateStore(options.dataDir, keys.keyspace);
    const existing = await store.readEngine().catch(() => null);
    if (existing && existing.incarnation !== keys.incarnation) {
      await fs.rename(store.root, `${store.root}.reset-${Date.now()}`).catch((error) => logger.warn(`[account-sync] could not move old sync state aside: ${error instanceof Error ? error.message : error}`));
    }
  };

  const startEngine = async (keys: KeyAccess, transport: SyncTransport, channelUrl: string | null, token: () => Promise<string>, accountId: string | null) => {
    stopEngine();
    await loadKinds();
    await retireOldState(keys);
    adapters = [...options.adapters(), ...await testAdapters(options.env ?? process.env)];
    const nextEngine = createSyncEngine({
      dataDir: options.dataDir,
      keys,
      transport,
      compression: nodeCompression,
      adapters,
      policy: options.readPolicy,
      kindEnabled,
      onStatus: (status) => options.broadcast({ type: 'openchamber:account-sync-changed', properties: { status } }),
    });
    engine = nextEngine;
    const nextScheduler = createSyncScheduler({ engine: nextEngine, adapters, isIdle: options.isIdle, schedule: unrefTimer });
    scheduler = nextScheduler;
    const stops = adapters.map((adapter) => adapter.watch((hint) => nextScheduler.markDirty(adapter.namespace, hint)));
    if (channelUrl) {
      const channel = createSyncChannel({
        url: channelUrl,
        token,
        onMessage: (message) => {
          if (message.t === 'sync') nextScheduler.requestPull(message.namespace);
        },
        onOpen: () => nextScheduler.requestPull(),
      });
      channel.start();
      stops.push(() => channel.stop());
    }
    nextScheduler.start();
    stops.push(() => nextScheduler.stop());
    running = { accountId, incarnation: keys.incarnation, stop: () => { for (const run of stops) run(); }, requestPull: (namespace) => nextScheduler.requestPull(namespace) };
    logger.info(`[account-sync] syncing ${adapters.map((adapter) => adapter.namespace).join(', ')}`);
  };

  const start = async () => {
    const config = readDevSyncConfig(options.env);
    if (config) {
      const transport = createHttpSyncTransport({ baseUrl: config.url, token: async () => config.token });
      await startEngine(createKeyringKeyAccess(config.deviceId, config.keyring), transport, `${config.url.replace(/^http/, 'ws')}/v1/account/channel`, async () => config.token, null);
      return;
    }
    const provider = options.keys;
    if (!provider) return;
    const offChannel = provider.onChannel((accountId, message) => {
      if (!running || running.accountId !== accountId) return;
      if (message.t === 'sync') running.requestPull(message.namespace);
      if (message.t === 'open') running.requestPull();
    });
    const offKeys = provider.onKeys((accountId, keys) => {
      const credential = provider.syncCredential();
      if (!credential || credential.accountId !== accountId) {
        if (running?.accountId === accountId) stopEngine();
        return;
      }
      if (!keys) {
        if (running?.accountId === accountId) stopEngine();
        return;
      }
      if (running?.accountId === accountId && running.incarnation === keys.incarnation) return;
      const transport = createHttpSyncTransport({ baseUrl: credential.apiUrl, token: async () => credential.token, fetchImpl: fetchWithOutboundProxy });
      void startEngine(keys, transport, null, async () => credential.token, accountId)
        .catch((error) => logger.warn(`[account-sync] not started: ${error instanceof Error ? error.message : error}`));
    });
    stopKeys = () => {
      offChannel();
      offKeys();
    };
  };

  const stop = () => {
    stopKeys?.();
    stopKeys = null;
    stopEngine();
  };

  const forgetKeyspace = async (keyspace: string) => {
    if (running && engine && running.accountId !== null && `acct:${running.accountId}` === keyspace) stopEngine();
    await fs.rm(createSyncStateStore(options.dataDir, keyspace).root, { recursive: true, force: true });
  };

  const jsonBody = express.json({ limit: '64kb' });
  const registerRoutes = (app: Application) => {
    app.get('/api/openchamber-account/sync/status', (_req, res) => {
      const policy = options.readPolicy();
      res.json({
        configured: engine !== null,
        policy,
        kinds: Object.fromEntries(adapters.map((adapter) => [adapter.namespace, {
          enabled: kindEnabled(adapter.namespace),
          secret: SECRET_NAMESPACES.has(adapter.namespace),
        }])),
        status: engine?.status() ?? null,
      });
    });
    app.put('/api/openchamber-account/sync/kinds', jsonBody, async (req, res) => {
      const parsed = kindsSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Expected { namespace: boolean }' });
      kinds = { ...kinds, ...parsed.data };
      await writeFileDurable(kindsFile, JSON.stringify(kinds));
      for (const [namespace, enabled] of Object.entries(parsed.data)) {
        if (enabled) scheduler?.requestPull(namespace);
      }
      return res.json({ kinds });
    });
    app.post('/api/openchamber-account/sync/first-sync', jsonBody, async (req, res) => {
      const parsed = choiceSchema.safeParse(req.body);
      if (!parsed.success || !engine) return res.status(400).json({ error: engine ? 'Expected { choice: "account" | "local" }' : 'Account sync is off' });
      await engine.chooseFirstSync(parsed.data.choice);
      scheduler?.requestPull();
      return res.json({ ok: true });
    });
    app.post('/api/openchamber-account/sync/confirm-deletes', jsonBody, async (req, res) => {
      const parsed = confirmSchema.safeParse(req.body);
      if (!parsed.success || !engine) return res.status(400).json({ error: engine ? 'Expected { namespace, token }' : 'Account sync is off' });
      await engine.confirmDeletes(parsed.data.namespace, parsed.data.token);
      scheduler?.markDirty(parsed.data.namespace, { origin: 'user' });
      return res.json({ ok: true });
    });
    app.get('/api/openchamber-account/sync/conflict', async (req, res) => {
      const namespace = String(req.query.namespace ?? '');
      const key = String(req.query.key ?? '');
      const conflict = engine ? await engine.readConflict(namespace, key) : null;
      if (!conflict) return res.status(404).json({ error: 'No conflict for this item' });
      const wire = (item: ItemBody | null) => item && { contentType: item.contentType, meta: item.meta, body: Buffer.from(item.body).toString('base64') };
      return res.json({ namespace, key, base: wire(conflict.base), local: wire(conflict.local), remote: wire(conflict.remote) });
    });
    app.post('/api/openchamber-account/sync/now', jsonBody, async (req, res) => {
      const parsed = nowSchema.safeParse(req.body ?? {});
      if (!parsed.success || !engine) return res.status(400).json({ error: 'Account sync is off' });
      if (parsed.data.namespace) await engine.syncNamespace(parsed.data.namespace);
      else await engine.syncAll();
      return res.json({ status: engine.status() });
    });
  };

  return { start, stop, registerRoutes, forgetKeyspace, status: () => engine?.status() ?? null };
};
