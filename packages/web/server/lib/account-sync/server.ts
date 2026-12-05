import { hkdfSync } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import express from 'express';
import { fromBase64Url } from '@openchamber/account-core';
import { z } from 'zod';

import type { Application } from '../shared/http-contracts.js';
import { planDiff } from './adapters/plans.js';
import { createSyncChannel } from './channel.js';
import { nodeCompression } from './compression.js';
import type { AccountSyncAdapter, AccountSyncAdapterDevice } from './adapters/index.js';
import type { ItemBody, SyncPolicy } from './contracts.js';
import { createKeyringKeyAccess, readDevSyncConfig } from './dev-keys.js';
import { createSyncEngine, SECRET_NAMESPACES, type SyncEngine } from './engine.js';
import { createSyncScheduler } from './scheduler.js';
import { writeFileDurable } from './state-store.js';
import type { SyncStatusSnapshot } from './status.js';
import { createHttpSyncTransport } from './transport.js';

export const OFF_BY_DEFAULT = new Set(['ssh-keys']);

export type AccountSyncServerOptions = {
  dataDir: string;
  adapters: (device: AccountSyncAdapterDevice) => AccountSyncAdapter[];
  isIdle: () => boolean;
  broadcast: (event: { type: string; properties: { status: SyncStatusSnapshot } }) => void;
  readPolicy: () => SyncPolicy;
  env?: NodeJS.ProcessEnv;
  logger?: Pick<Console, 'warn' | 'info'>;
};

const kindsSchema = z.record(z.string(), z.boolean());
type KindPreferences = z.infer<typeof kindsSchema>;
const choiceSchema = z.object({ choice: z.enum(['account', 'local']) });
const confirmSchema = z.object({ namespace: z.string(), token: z.string() });
const resolveSchema = z.object({ namespace: z.string(), key: z.string(), token: z.string() });
const nowSchema = z.object({ namespace: z.string().optional() });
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
  let stops: (() => void)[] = [];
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

  const start = async () => {
    const config = readDevSyncConfig(options.env);
    if (!config) return;
    await loadKinds();
    const rootKey = config.keyring.keys['1'];
    if (!rootKey) throw new Error('Account sync has no initial data key');
    const stagingKey = new Uint8Array(hkdfSync('sha256', fromBase64Url(rootKey),
      `${config.keyring.keyspace}\0${config.keyring.incarnation}\0${config.deviceId}`, 'openchamber-account-v1 config staging', 32));
    adapters = options.adapters({
      deviceId: config.deviceId, incarnation: config.keyring.incarnation, stagingKey,
      canUseSecrets: () => {
        const policy = options.readPolicy();
        return policy.accountSync && policy.accountSyncSecrets && kindEnabled('secrets');
      },
    });
    const transport = createHttpSyncTransport({ baseUrl: config.url, token: async () => config.token });
    engine = createSyncEngine({
      dataDir: options.dataDir,
      keys: createKeyringKeyAccess(config.deviceId, config.keyring),
      transport,
      compression: nodeCompression,
      adapters,
      policy: options.readPolicy,
      kindEnabled,
      onStatus: (status) => options.broadcast({ type: 'openchamber:account-sync-changed', properties: { status } }),
    });
    const running = engine;
    const nextScheduler = createSyncScheduler({ engine: running, adapters, isIdle: options.isIdle, schedule: unrefTimer });
    scheduler = nextScheduler;
    const channel = createSyncChannel({
      url: `${config.url.replace(/^http/, 'ws')}/v1/account/channel`,
      token: async () => {
        if (!options.readPolicy().accountSync) throw new Error('Account sync is disabled by policy');
        return config.token;
      },
      onMessage: (message) => {
        if (message.t === 'sync') nextScheduler.requestPull(message.namespace);
      },
      onOpen: () => {
        nextScheduler.requestPull();
        queueIdleUploads();
      },
    });
    stops = adapters.map((adapter) => adapter.watch((hint) => {
      if (running.status().namespaces[adapter.namespace]?.deferred.length) nextScheduler.requestPull(adapter.namespace);
      nextScheduler.markDirty(adapter.namespace, adapter.upload.mode === 'idle' ? hint : undefined);
    }));
    nextScheduler.start();
    queueIdleUploads();
    channel.start();
    stops.push(() => channel.stop(), () => nextScheduler.stop());
    logger.info(`[account-sync] syncing ${adapters.map((adapter) => adapter.namespace).join(', ')} with ${config.url}`);
  };

  const stop = async () => {
    for (const run of stops) run();
    stops = [];
    const running = engine;
    engine = null;
    scheduler = null;
    await running?.drain();
  };

  const registerRoutes = (app: Application) => {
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
      return res.json({ key, token: conflict?.token ?? '', chunks: diff.chunks });
    });
    app.post('/api/openchamber-account/sync/now', parseJson, async (req, res) => {
      const parsed = nowSchema.safeParse(req.body ?? {});
      if (!parsed.success || !engine) return res.status(400).json({ error: 'Account sync is off' });
      if (parsed.data.namespace) await engine.syncNamespace(parsed.data.namespace);
      else await engine.syncAll();
      return res.json({ status: engine.status() });
    });
  };

  return { start, stop, registerRoutes, pull: (namespace: string) => engine?.syncNamespace(namespace, 'pull-only'), status: () => engine?.status() ?? null };
};
