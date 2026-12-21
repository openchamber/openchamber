import { accountsEnabled } from '../openchamber-account/endpoint.js';
import { createHash, hkdfSync } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { fromBase64Url, type ChannelMessage } from '@openchamber/account-core';
import express from 'express';
import { z } from 'zod';

import { fetchWithOutboundProxy } from '../outbound-proxy.js';
import type { Application } from '../shared/http-contracts.js';
import { PLAN_FILE_MAX_BYTES } from '../project-context/plan-file.js';
import { planDiff } from './adapters/plans.js';
import { createSyncChannel } from './channel.js';
import { nodeCompression } from './compression.js';
import type { AccountSyncAdapter, AccountSyncAdapterDevice } from './adapters/index.js';
import type { ItemBody, KeyAccess, SyncPolicy, SyncTransport } from './contracts.js';
import { createKeyringKeyAccess, readDevSyncConfig } from './dev-keys.js';
import { createSyncEngine, SECRET_NAMESPACES, type SyncEngine } from './engine.js';
import { exportAccount, exportArchive } from './export.js';
import { createSyncScheduler } from './scheduler.js';
import { createSyncStateStore, writeFileDurable } from './state-store.js';
import type { SyncStatusSnapshot } from './status.js';
import { createHttpSyncTransport } from './transport.js';

export const OFF_BY_DEFAULT = new Set(['ssh-keys']);

export type AccountSyncServerOptions = {
  dataDir: string;
  adapters: (device: AccountSyncAdapterDevice) => AccountSyncAdapter[];
  isIdle: () => boolean;
  broadcast: (event: { type: string; properties: { status: SyncStatusSnapshot } }) => void;
  readPolicy: () => SyncPolicy;
  keys?: AccountKeysProvider;
  env?: NodeJS.ProcessEnv;
  logger?: Pick<Console, 'warn' | 'info'>;
};

export type EngineKeys = KeyAccess & { initialKey(): Uint8Array };

export type AccountKeysProvider = {
  onKeys(listener: (accountId: string, keys: EngineKeys | null) => void): () => void;
  onChannel(listener: (accountId: string, message: ChannelMessage | { t: 'open' }) => void): () => void;
  syncCredential(): { accountId: string; apiUrl: string; token: string } | null;
};

export const SYNC_TEST_DIR_ENV = 'OPENCHAMBER_ACCOUNT_SYNC_TEST_DIR';

const testAdapters = async (env: NodeJS.ProcessEnv): Promise<AccountSyncAdapter[]> => {
  const dir = (env[SYNC_TEST_DIR_ENV] ?? '').trim();
  if (!dir) return [];
  const support: { createFolderAdapter: (root: string, hooks: Record<string, never>, namespace: string) => AccountSyncAdapter } =
    await import(new URL('./test-support/folder-adapter.js', import.meta.url).href);
  return [support.createFolderAdapter(dir, {}, 'sync-test')];
};

const kindsSchema = z.record(z.string(), z.boolean());
type KindPreferences = z.infer<typeof kindsSchema>;
const choiceSchema = z.object({ choice: z.enum(['account', 'local']) });
const confirmSchema = z.object({ namespace: z.string(), token: z.string() });
const resolveSchema = z.object({ namespace: z.string(), key: z.string(), token: z.string() });
const retireSchema = z.object({ namespace: z.string(), retired: z.boolean() });
const planResolveSchema = z.object({ key: z.string(), token: z.string(), local: z.string(), text: z.string().max(PLAN_FILE_MAX_BYTES) });
const textRevision = (text: string) => createHash('sha256').update(text).digest('base64url');
const nowSchema = z.object({ namespace: z.string().optional() });
const exportSchema = z.object({ includeSecrets: z.boolean().default(false) });
const parseJson = express.json({ limit: '1mb' });

const unrefTimer = (callback: () => void, ms: number) => {
  const handle = setTimeout(callback, ms);
  handle.unref?.();
  return () => clearTimeout(handle);
};

export const createAccountSyncServer = (options: AccountSyncServerOptions) => {
  const logger = options.logger ?? console;
  const kindsFile = path.join(options.dataDir, 'account-sync', 'kinds.json');
  let kinds: KindPreferences = {};
  let engine: SyncEngine | null = null;
  let adapters: AccountSyncAdapter[] = [];
  let scheduler: ReturnType<typeof createSyncScheduler> | null = null;

  const kindEnabled = (namespace: string) => kinds[namespace] ?? !OFF_BY_DEFAULT.has(namespace);
  const queueIdleUploads = (namespace?: string) => {
    for (const adapter of adapters) {
      if (adapter.upload.mode === 'idle' && kindEnabled(adapter.namespace) && (!namespace || namespace === adapter.namespace)) {
        scheduler?.markDirty(adapter.namespace);
      }
    }
  };

  const loadKinds = async () => {
    try {
      kinds = kindsSchema.parse(JSON.parse(await fs.readFile(kindsFile, 'utf8')));
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) logger.warn(`[account-sync] kinds.json is not readable, using defaults: ${error instanceof Error ? error.message : error}`);
      kinds = {};
    }
  };

  const devicesFile = path.join(options.dataDir, 'account-sync', 'devices.json');
  const rememberDevice = async (deviceId: string) => {
    let known: string[] = [];
    try {
      known = z.array(z.string()).parse(JSON.parse(await fs.readFile(devicesFile, 'utf8')));
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) logger.warn(`[account-sync] devices.json is not readable, earlier device ids are unknown: ${error instanceof Error ? error.message : error}`);
    }
    if (!known.includes(deviceId)) await writeFileDurable(devicesFile, JSON.stringify([...known, deviceId]));
    return known;
  };

  type Running = { accountId: string | null; incarnation: string; keys: KeyAccess; transport: SyncTransport; stop: () => void; requestPull: (namespace?: string) => void };
  let running: Running | null = null;
  let startingAccount: string | null = null;
  let startRevision = 0;
  let stopKeys: (() => void) | null = null;

  let stopping: Promise<void> = Promise.resolve();
  const stopEngine = (): Promise<void> => {
    startRevision += 1;
    startingAccount = null;
    running?.stop();
    running = null;
    const stopped = engine;
    const released = adapters;
    engine = null;
    scheduler = null;
    stopping = stopping.then(() => stopped?.drain()).catch((error) => {
      logger.warn(`[account-sync] the last round did not finish cleanly: ${error instanceof Error ? error.message : error}`);
    }).then(() => { for (const adapter of released) adapter.release?.(); });
    return stopping;
  };

  const retireOldState = async (keys: KeyAccess) => {
    const store = createSyncStateStore(options.dataDir, keys.keyspace);
    const existing = await store.readEngine().catch(() => null);
    if (existing && existing.incarnation !== keys.incarnation) {
      await fs.rename(store.root, `${store.root}.reset-${Date.now()}`).catch((error) => logger.warn(`[account-sync] could not move old sync state aside: ${error instanceof Error ? error.message : error}`));
    }
  };

  const startEngine = async (keys: EngineKeys, transport: SyncTransport, channel: { url: string; token: () => Promise<string> } | null, accountId: string | null) => {
    const stopped = stopEngine();
    const revision = startRevision;
    startingAccount = accountId;
    await stopped;
    await loadKinds();
    await retireOldState(keys);
    const extras = await testAdapters(options.env ?? process.env);
    if (startRevision !== revision) return;
    const previousDeviceIds = await rememberDevice(keys.deviceId);
    if (startRevision !== revision) return;
    const stagingKey = new Uint8Array(hkdfSync('sha256', keys.initialKey(),
      `${keys.keyspace}\0${keys.incarnation}\0${keys.deviceId}`, 'openchamber-account-v1 config staging', 32));
    adapters = [...options.adapters({
      deviceId: keys.deviceId, previousDeviceIds, keyspace: keys.keyspace, incarnation: keys.incarnation, stagingKey,
      canUseSecrets: () => {
        const policy = options.readPolicy();
        return policy.accountSync && policy.accountSyncSecrets && kindEnabled('secrets');
      },
    }), ...extras];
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
    const stops = adapters.map((adapter) => adapter.watch((hint) => {
      if (nextEngine.status().namespaces[adapter.namespace]?.deferred.length) nextScheduler.requestPull(adapter.namespace);
      nextScheduler.markDirty(adapter.namespace, adapter.upload.mode === 'idle' ? hint : undefined);
    }));
    if (channel) {
      const socket = createSyncChannel({
        url: channel.url,
        token: async () => {
          if (!options.readPolicy().accountSync) throw new Error('Account sync is disabled by policy');
          return channel.token();
        },
        onMessage: (message) => {
          if (message.t === 'sync') nextScheduler.requestPull(message.namespace);
        },
        onOpen: () => {
          nextScheduler.requestPull();
          queueIdleUploads();
        },
      });
      socket.start();
      stops.push(() => socket.stop());
    }
    nextScheduler.start();
    queueIdleUploads();
    stops.push(() => nextScheduler.stop());
    running = { accountId, incarnation: keys.incarnation, keys, transport, stop: () => { for (const run of stops) run(); }, requestPull: (namespace) => nextScheduler.requestPull(namespace) };
    startingAccount = null;
    logger.info(`[account-sync] syncing ${adapters.map((adapter) => adapter.namespace).join(', ')}`);
  };

  const start = async () => {
    const config = readDevSyncConfig(options.env);
    if (config) {
      const rootKey = config.keyring.keys['1'];
      if (!rootKey) throw new Error('Account sync has no initial data key');
      const keys: EngineKeys = { ...createKeyringKeyAccess(config.deviceId, config.keyring), initialKey: () => fromBase64Url(rootKey) };
      const transport = createHttpSyncTransport({ baseUrl: config.url, token: async () => config.token });
      await startEngine(keys, transport, { url: `${config.url.replace(/^http/, 'ws')}/v1/account/channel`, token: async () => config.token }, null);
      return;
    }
    const provider = options.keys;
    if (!provider || !accountsEnabled(options.env ?? process.env)) return;
    const offChannel = provider.onChannel((accountId, message) => {
      if (!running || running.accountId !== accountId) return;
      if (message.t === 'sync') running.requestPull(message.namespace);
      if (message.t === 'open') {
        running.requestPull();
        queueIdleUploads();
      }
    });
    const offKeys = provider.onKeys((accountId, keys) => {
      const credential = provider.syncCredential();
      if (!credential || credential.accountId !== accountId || !keys) {
        if (running?.accountId === accountId || startingAccount === accountId) void stopEngine();
        return;
      }
      if (running?.accountId === accountId && running.incarnation === keys.incarnation && running.keys.deviceId === keys.deviceId) return;
      const transport = createHttpSyncTransport({ baseUrl: credential.apiUrl, token: async () => credential.token, fetchImpl: fetchWithOutboundProxy });
      void startEngine(keys, transport, null, accountId)
        .catch((error) => logger.warn(`[account-sync] not started: ${error instanceof Error ? error.message : error}`));
    });
    stopKeys = () => {
      offChannel();
      offKeys();
    };
  };

  const stop = async () => {
    stopKeys?.();
    stopKeys = null;
    await stopEngine();
  };

  const forgetKeyspace = async (keyspace: string) => {
    if (running?.keys.keyspace === keyspace || (startingAccount && `acct:${startingAccount}` === keyspace)) await stopEngine();
    else await stopping;
    await fs.rm(createSyncStateStore(options.dataDir, keyspace).root, { recursive: true, force: true });
  };

  const registerRoutes = (app: Application) => {
    if (!accountsEnabled(options.env ?? process.env) && !readDevSyncConfig(options.env)) return;
    app.post('/api/openchamber-account/sync/export', parseJson, async (req, res) => {
      res.set('Cache-Control', 'no-store');
      const current = running;
      if (!current) return res.status(409).json({ code: 'sync_off', error: 'This machine does not hold the account key' });
      const parsed = exportSchema.safeParse(req.body ?? {});
      if (!parsed.success) return res.status(400).json({ code: 'bad_request', error: 'Expected { includeSecrets: boolean }' });
      const policy = options.readPolicy();
      if (!policy.accountSync) return res.status(403).json({ code: 'enterprise_mode', error: 'Account sync is disabled by policy' });
      const includeSecrets = parsed.data.includeSecrets && policy.accountSyncSecrets;
      try {
        const { files, report } = await exportAccount({ keys: current.keys, transport: current.transport, compression: nodeCompression, includeSecrets });
        const stamp = new Date(report.exportedAt).toISOString().slice(0, 10);
        const archive = exportArchive(files, report, `openchamber-export-${stamp}`);
        res.set('Content-Type', 'application/gzip');
        res.set('Content-Disposition', `attachment; filename="openchamber-export-${stamp}.tar.gz"`);
        return res.end(Buffer.from(archive));
      } catch (error) {
        logger.warn(`[account-sync] export failed: ${error instanceof Error ? error.message : error}`);
        return res.status(502).json({ code: 'export_failed', error: 'The account data could not be read to the end; nothing was exported' });
      }
    });
    app.get('/api/openchamber-account/sign-ins', async (_req, res) => {
      res.set('Cache-Control', 'no-store');
      if (!options.readPolicy().accountSync) return res.status(403).json({ code: 'enterprise_mode', error: 'Account sync is disabled by policy' });
      if (!engine || !kindEnabled('sign-ins')) return res.json({ logins: [] });
      try {
        const logins = await adapters.find(({ namespace }) => namespace === 'sign-ins')?.missing?.();
        return res.json({ logins: logins ?? [] });
      } catch {
        return res.status(503).json({ error: 'Synced sign-ins are unavailable' });
      }
    });
    app.get('/api/openchamber-account/sync/status', (_req, res) => {
      const policy = options.readPolicy();
      const status = engine?.status() ?? null;
      for (const adapter of adapters) {
        const namespace = status?.namespaces[adapter.namespace];
        if (!status || !namespace || !adapter.machineBound || !kindEnabled(adapter.namespace) || !policy.accountSync
          || (!policy.accountSyncSecrets && SECRET_NAMESPACES.has(adapter.namespace))) continue;
        try {
          const skipped = adapter.machineBound().map((key) => ({ key, title: key, reason: 'machine-bound' as const }));
          status.namespaces[adapter.namespace] = { ...namespace, skipped: [...namespace.skipped, ...skipped] };
        } catch {
          continue;
        }
      }
      res.json({
        configured: engine !== null,
        policy: { accountSync: policy.accountSync, accountSyncSecrets: policy.accountSyncSecrets },
        kinds: Object.fromEntries(adapters.map((adapter) => [adapter.namespace, {
          enabled: kindEnabled(adapter.namespace),
          secret: SECRET_NAMESPACES.has(adapter.namespace),
        }])),
        status,
      });
    });
    app.put('/api/openchamber-account/sync/kinds', parseJson, async (req, res) => {
      const parsed = kindsSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Expected { namespace: boolean }' });
      kinds = { ...kinds, ...parsed.data };
      await writeFileDurable(kindsFile, JSON.stringify(kinds));
      for (const [namespace, enabled] of Object.entries(parsed.data)) {
        if (enabled) {
          scheduler?.requestPull(namespace);
          queueIdleUploads(namespace);
        }
      }
      return res.json({ kinds });
    });
    app.post('/api/openchamber-account/sync/first-sync', parseJson, async (req, res) => {
      const parsed = choiceSchema.safeParse(req.body);
      if (!parsed.success || !engine) return res.status(400).json({ error: engine ? 'Expected { choice: "account" | "local" }' : 'Account sync is off' });
      await engine.chooseFirstSync(parsed.data.choice);
      scheduler?.requestPull();
      queueIdleUploads();
      return res.json({ ok: true });
    });
    app.post('/api/openchamber-account/sync/resolve', parseJson, async (req, res) => {
      const parsed = resolveSchema.safeParse(req.body);
      if (!parsed.success || !engine) return res.status(400).json({ error: engine ? 'Expected { namespace, key, token }' : 'Account sync is off' });
      if (!await engine.resolveConflict(parsed.data.namespace, parsed.data.key, parsed.data.token)) return res.status(409).json({ error: 'This conflict is no longer the one shown' });
      scheduler?.markDirty(parsed.data.namespace, { origin: 'user' });
      return res.json({ ok: true });
    });
    app.post('/api/openchamber-account/sync/retire', parseJson, async (req, res) => {
      const parsed = retireSchema.safeParse(req.body);
      const current = engine;
      if (!parsed.success || !current || !adapters.some((adapter) => adapter.namespace === parsed.data.namespace)) {
        return res.status(400).json({ error: current ? 'Expected { namespace, retired }' : 'Account sync is off' });
      }
      const policy = options.readPolicy();
      if (!policy.accountSync || (SECRET_NAMESPACES.has(parsed.data.namespace) && !policy.accountSyncSecrets)) {
        return res.status(403).json({ code: 'enterprise_mode', error: 'Account sync is disabled by policy' });
      }
      if (!parsed.data.retired && kinds[parsed.data.namespace] === false) {
        kinds = { ...kinds, [parsed.data.namespace]: true };
        await writeFileDurable(kindsFile, JSON.stringify(kinds));
      }
      try {
        await current.setRetired(parsed.data.namespace, parsed.data.retired);
      } catch (error) {
        logger.warn(`[account-sync] could not change ${parsed.data.namespace} on the account: ${error instanceof Error ? error.message : error}`);
        return res.status(502).json({ code: 'retire_failed', error: 'The account could not be changed; try again' });
      }
      return res.json({ ok: true });
    });
    app.post('/api/openchamber-account/sync/confirm-deletes', parseJson, async (req, res) => {
      const parsed = confirmSchema.safeParse(req.body);
      if (!parsed.success || !engine) return res.status(400).json({ error: engine ? 'Expected { namespace, token }' : 'Account sync is off' });
      await engine.confirmDeletes(parsed.data.namespace, parsed.data.token);
      scheduler?.markDirty(parsed.data.namespace, { origin: 'user' });
      return res.json({ ok: true });
    });
    app.get('/api/openchamber-account/sync/conflict', async (req, res) => {
      const namespace = String(req.query.namespace ?? '');
      const key = String(req.query.key ?? '');
      const conflict = engine && !SECRET_NAMESPACES.has(namespace) ? await engine.readConflict(namespace, key) : null;
      if (!conflict) return res.status(404).json({ error: 'No conflict for this item' });
      const wire = (item: ItemBody | null) => item && { contentType: item.contentType, meta: item.meta, body: Buffer.from(item.body).toString('base64') };
      return res.json({ namespace, key, token: conflict.token, base: wire(conflict.base), local: wire(conflict.local), remote: wire(conflict.remote) });
    });
    app.get('/api/openchamber-account/sync/plan-conflict', async (req, res) => {
      const key = String(req.query.key ?? '');
      const conflict = options.readPolicy().accountSync && kindEnabled('plans') ? await engine?.readConflict('plans', key) : null;
      const diff = conflict ? planDiff(conflict) : null;
      if (!diff || diff.clean) return res.status(404).json({ error: 'No conflicting plan text for this item' });
      return res.json({ key, token: conflict?.token ?? '', local: conflict?.local ? textRevision(Buffer.from(conflict.local.body).toString('utf8')) : '', chunks: diff.chunks });
    });
    app.post('/api/openchamber-account/sync/plan-resolve', parseJson, async (req, res) => {
      const parsed = planResolveSchema.safeParse(req.body);
      const current = engine;
      const plans = adapters.find((adapter) => adapter.namespace === 'plans');
      if (!parsed.success || !current || !plans?.writeResolution) return res.status(400).json({ error: current ? 'Expected { key, token, local, text }' : 'Account sync is off' });
      if (!options.readPolicy().accountSync) return res.status(403).json({ code: 'enterprise_mode', error: 'Account sync is disabled by policy' });
      const { key, token, local, text } = parsed.data;
      const outcome = await current.resolveConflictWith('plans', key, token, async (shown) => {
        if (!shown || textRevision(Buffer.from(shown.body).toString('utf8')) !== local) return false;
        return plans.writeResolution?.(key, text, Buffer.from(shown.body).toString('utf8')) ?? false;
      });
      if (outcome === 'gone') return res.status(409).json({ code: 'conflict_changed', error: 'This conflict is no longer the one shown' });
      if (outcome === 'changed') return res.status(409).json({ code: 'plan_changed', error: 'The plan changed on this machine; open it again' });
      scheduler?.markDirty('plans', { origin: 'user' });
      return res.json({ ok: true });
    });
    app.post('/api/openchamber-account/sync/now', parseJson, async (req, res) => {
      const parsed = nowSchema.safeParse(req.body ?? {});
      if (!parsed.success || !engine) return res.status(400).json({ error: 'Account sync is off' });
      if (parsed.data.namespace) await engine.syncNamespace(parsed.data.namespace);
      else await engine.syncAll();
      return res.json({ status: engine.status() });
    });
  };

  return { start, stop, registerRoutes, forgetKeyspace, pull: (namespace: string) => engine?.syncNamespace(namespace, 'pull-only'), status: () => engine?.status() ?? null };
};
