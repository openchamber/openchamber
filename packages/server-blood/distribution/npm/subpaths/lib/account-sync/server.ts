import { createHash, hkdfSync } from 'node:crypto';
import { readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fromBase64Url } from '@openchamber/account-core';
import express from 'express';
import { z } from 'zod';
import { binding } from '../../native.js';
import { accountsEnabled } from '../openchamber-account/endpoint.js';
import { fetchWithOutboundProxy } from '../outbound-proxy.js';
import { PLAN_FILE_MAX_BYTES } from '../project-context/plan-file.js';
import { planDiff } from './adapters/plans.js';
import { createSyncChannel } from './channel.js';
import { nodeCompression } from './compression.js';
import { createKeyringKeyAccess, readDevSyncConfig } from './dev-keys.js';
import { createSyncEngine, SECRET_NAMESPACES } from './engine.js';
import { exportAccount, exportArchive } from './export.js';
import { createSyncScheduler } from './scheduler.js';
import { createSyncStateStore, writeFileDurable } from './state-store.js';
import { createHttpSyncTransport } from './transport.js';
import type { AccountSyncAdapter } from '../../../contracts/lib/account-sync/adapters/index.js';
import type { ItemBody, SyncTransport, SyncPolicy } from '../../../contracts/lib/account-sync/contracts.js';
import type { SyncStatusSnapshot } from '../../../contracts/lib/account-sync/status.js';
import type { EngineKeys, AccountKeysProvider, createAccountSyncServer as Create } from '../../../contracts/lib/account-sync/server.js';
export type * from '../../../contracts/lib/account-sync/server.js';

export const OFF_BY_DEFAULT = new Set(['ssh-keys']);
export const SYNC_TEST_DIR_ENV = 'OPENCHAMBER_ACCOUNT_SYNC_TEST_DIR';
type Scheduler = ReturnType<typeof createSyncScheduler>;
type Running = { accountId: string | null; keys: EngineKeys; incarnation: string; transport: SyncTransport; stop: () => void };
type Enabled = (name: string) => boolean;
const transition = binding<(running: Running | null, id: string, keys: EngineKeys | null, credential: ReturnType<AccountKeysProvider['syncCredential']>,
  starting: string | null) => 'start' | 'stop' | 'ignore'>('account.syncKeys');
const markIdle = binding<(adapters: AccountSyncAdapter[], enabled: Enabled, name: string | undefined, scheduler: Scheduler | null) => void>('account.syncIdle');
const kindsOf = binding<(adapters: AccountSyncAdapter[], policy: SyncPolicy, enabled: Enabled, secrets: Set<string>, status: SyncStatusSnapshot | null,
  add: typeof machineBound) => Record<string, { enabled: boolean; secret: boolean }>>('account.syncKinds');
function machineBound(adapter: AccountSyncAdapter, status: SyncStatusSnapshot) {
  const row = status.namespaces[adapter.namespace];
  if (!row || !adapter.machineBound) return;
  try {
    const entries = adapter.machineBound().map(key => ({ key, title: key, reason: 'machine-bound' as const }));
    status.namespaces[adapter.namespace] = { ...row, skipped: [...row.skipped, ...entries] };
  } catch { return; }
}
const json = express.json({ limit: '1mb' });
const kindsSchema = z.record(z.string(), z.boolean());
const confirm = z.object({ namespace: z.string(), token: z.string() });
const resolve = confirm.extend({ key: z.string() });
const retire = z.object({ namespace: z.string(), retired: z.boolean() });
const plan = z.object({ key: z.string(), token: z.string(), local: z.string(), text: z.string().max(PLAN_FILE_MAX_BYTES) });
const revision = (body: ItemBody) => createHash('sha256').update(Buffer.from(body.body).toString('utf8')).digest('base64url');
const wire = (item: ItemBody | null) => item && { contentType: item.contentType, meta: item.meta, body: Buffer.from(item.body).toString('base64') };
const blocked = { code: 'enterprise_mode', error: 'Account sync is disabled by policy' };
const off = 'Account sync is off';
const changed = 'This conflict is no longer the one shown';
const root = '/api/openchamber-account/sync';
function schedule(callback: () => void, delay: number) {
  const timer = setTimeout(callback, delay).unref();
  return () => clearTimeout(timer);
}
export const createAccountSyncServer: typeof Create = options => {
  const { dataDir, logger = console, env = process.env, readPolicy } = options;
  const file = (name: string) => join(dataDir, 'account-sync', `${name}.json`);
  let kinds: z.infer<typeof kindsSchema> = {};
  let engine: ReturnType<typeof createSyncEngine> | null = null;
  let scheduler: Scheduler | null = null;
  let adapters: AccountSyncAdapter[] = [];
  let running: Running | null = null;
  let starting: string | null = null;
  let sequence = 0;
  let unsubscribe: (() => void) | undefined;
  let stopping = Promise.resolve();
  const enabled = (name: string) => kinds[name] ?? !OFF_BY_DEFAULT.has(name);
  const idle = (name?: string) => markIdle(adapters, enabled, name, scheduler);
  const status = () => engine?.status() ?? null;
  const pull = (name?: string) => { scheduler?.requestPull(name); idle(name); };
  const save = async (patch: typeof kinds) => {
    kinds = { ...kinds, ...patch };
    await writeFileDurable(file('kinds'), JSON.stringify(kinds));
  };
  async function load<T>(name: string, schema: z.ZodType<T>, fallback: T, message: string) {
    try { return schema.parse(JSON.parse(await readFile(file(name), 'utf8'))); }
    catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
        logger.warn(`[account-sync] ${name}.json is not readable, ${message}: ${error instanceof Error ? error.message : error}`);
      }
      return fallback;
    }
  }
  function shutdown() {
    sequence++;
    starting = null;
    running?.stop();
    running = null;
    const previous = engine;
    const released = adapters;
    engine = scheduler = null;
    stopping = stopping.then(() => previous?.drain()).catch(error => {
      logger.warn(`[account-sync] the last round did not finish cleanly: ${error instanceof Error ? error.message : error}`);
    }).then(() => { for (const adapter of released) adapter.release?.(); });
    return stopping;
  }
  async function activate(keys: EngineKeys, transport: SyncTransport, accountId: string | null, channel?: { url: string; token: () => Promise<string> }) {
    const pending = shutdown();
    const rev = sequence;
    starting = accountId;
    await pending;
    kinds = await load('kinds', kindsSchema, {}, 'using defaults');
    const { deviceId, keyspace, incarnation } = keys;
    const store = createSyncStateStore(dataDir, keyspace);
    const old = await store.readEngine().catch(() => null);
    if (old && old.incarnation !== incarnation) {
      await rename(store.root, `${store.root}.reset-${Date.now()}`).catch(error =>
        logger.warn(`[account-sync] could not move old sync state aside: ${error instanceof Error ? error.message : error}`));
    }
    const dir = env[SYNC_TEST_DIR_ENV]?.trim();
    const extras: AccountSyncAdapter[] = [];
    if (dir) {
      const support: { createFolderAdapter(root: string, hooks: Record<string, never>, namespace: string): AccountSyncAdapter } =
        await import(new URL('./test-support/folder-adapter.js', import.meta.url).href);
      extras.push(support.createFolderAdapter(dir, {}, 'sync-test'));
    }
    if (sequence !== rev) return;
    const previousDeviceIds = await load('devices', z.array(z.string()), [], 'earlier device ids are unknown');
    if (!previousDeviceIds.includes(deviceId)) await writeFileDurable(file('devices'), JSON.stringify([...previousDeviceIds, deviceId]));
    if (sequence !== rev) return;
    const stagingKey = new Uint8Array(hkdfSync('sha256', keys.initialKey(), `${keyspace}\0${incarnation}\0${deviceId}`, 'openchamber-account-v1 config staging', 32));
    adapters = [...options.adapters({ deviceId, previousDeviceIds, keyspace, incarnation, stagingKey, canUseSecrets() {
      const policy = readPolicy();
      return policy.accountSync && policy.accountSyncSecrets && enabled('secrets');
    } }), ...extras];
    const next = createSyncEngine({ dataDir, keys, transport, compression: nodeCompression, adapters, policy: readPolicy, kindEnabled: enabled,
      onStatus: status => options.broadcast({ type: 'openchamber:account-sync-changed', properties: { status } }) });
    engine = next;
    const queue = createSyncScheduler({ engine: next, adapters, isIdle: options.isIdle, schedule });
    scheduler = queue;
    const stops = adapters.map(adapter => adapter.watch(hint => {
      if (next.status().namespaces[adapter.namespace]?.deferred.length) queue.requestPull(adapter.namespace);
      queue.markDirty(adapter.namespace, adapter.upload.mode === 'idle' ? hint : undefined);
    }));
    if (channel) {
      const socket = createSyncChannel({
        url: channel.url,
        async token() {
          if (!readPolicy().accountSync) throw new Error(blocked.error);
          return channel.token();
        },
        onMessage(message) { if (message.t === 'sync') queue.requestPull(message.namespace); },
        onOpen() { queue.requestPull(); idle(); },
      });
      socket.start();
      stops.push(() => socket.stop());
    }
    queue.start();
    idle();
    stops.push(() => queue.stop());
    running = { accountId, keys, incarnation, transport, stop() { for (const stop of stops) stop(); } };
    starting = null;
    logger.info(`[account-sync] syncing ${adapters.map(adapter => adapter.namespace).join(', ')}`);
  }
  async function start() {
    const config = readDevSyncConfig(env);
    if (config) {
      const key = config.keyring.keys['1'];
      if (!key) throw new Error('Account sync has no initial data key');
      const keys = { ...createKeyringKeyAccess(config.deviceId, config.keyring), initialKey: () => fromBase64Url(key) };
      const token = async () => config.token;
      return activate(keys, createHttpSyncTransport({ baseUrl: config.url, token }), null, { url: `${config.url.replace(/^http/, 'ws')}/v1/account/channel`, token });
    }
    const provider = options.keys;
    if (!provider || !accountsEnabled(env)) return;
    const channel = provider.onChannel((id, message) => {
      if (running?.accountId !== id) return;
      if (message.t === 'sync') scheduler?.requestPull(message.namespace);
      if (message.t === 'open') pull();
    });
    const keysOff = provider.onKeys((id, keys) => {
      const credential = provider.syncCredential();
      const action = transition(running, id, keys, credential, starting);
      if (action === 'stop') void shutdown();
      if (action !== 'start' || !credential || !keys) return;
      const transport = createHttpSyncTransport({ baseUrl: credential.apiUrl, token: async () => credential.token, fetchImpl: fetchWithOutboundProxy });
      void activate(keys, transport, id).catch(error => logger.warn(`[account-sync] not started: ${error instanceof Error ? error.message : error}`));
    });
    unsubscribe = () => { channel(); keysOff(); };
  }
  return {
    start, status, pull: name => engine?.syncNamespace(name, 'pull-only'),
    async stop() { unsubscribe?.(); unsubscribe = undefined; await shutdown(); },
    async forgetKeyspace(keyspace) {
      if (running?.keys.keyspace === keyspace || (starting && `acct:${starting}` === keyspace)) await shutdown();
      else await stopping;
      await rm(createSyncStateStore(dataDir, keyspace).root, { recursive: true, force: true });
    },
    registerRoutes(app) {
      if (!accountsEnabled(env) && !readDevSyncConfig(env)) return;
      app.post(`${root}/export`, json, async (req, res) => {
        res.set('Cache-Control', 'no-store');
        if (!running) return res.status(409).json({ code: 'sync_off', error: 'This machine does not hold the account key' });
        const request = z.object({ includeSecrets: z.boolean().default(false) }).safeParse(req.body ?? {});
        if (!request.success) return res.status(400).json({ code: 'bad_request', error: 'Expected { includeSecrets: boolean }' });
        const policy = readPolicy();
        if (!policy.accountSync) return res.status(403).json(blocked);
        try {
          const { keys, transport } = running;
          const { files, report } = await exportAccount({ keys, transport, compression: nodeCompression, includeSecrets: request.data.includeSecrets && policy.accountSyncSecrets });
          const name = `openchamber-export-${new Date(report.exportedAt).toISOString().slice(0, 10)}`;
          const archive = exportArchive(files, report, name);
          res.set('Content-Type', 'application/gzip');
          res.set('Content-Disposition', `attachment; filename="${name}.tar.gz"`);
          return res.end(Buffer.from(archive));
        } catch (error) {
          logger.warn(`[account-sync] export failed: ${error instanceof Error ? error.message : error}`);
          return res.status(502).json({ code: 'export_failed', error: 'The account data could not be read to the end; nothing was exported' });
        }
      });
      app.get('/api/openchamber-account/sign-ins', async (_req, res) => {
        res.set('Cache-Control', 'no-store');
        if (!readPolicy().accountSync) return res.status(403).json(blocked);
        if (!engine || !enabled('sign-ins')) return res.json({ logins: [] });
        try { return res.json({ logins: await adapters.find(row => row.namespace === 'sign-ins')?.missing?.() ?? [] }); }
        catch { return res.status(503).json({ error: 'Synced sign-ins are unavailable' }); }
      });
      app.get(`${root}/status`, (_req, res) => {
        const { accountSync, accountSyncSecrets } = readPolicy();
        const policy = { accountSync, accountSyncSecrets };
        const snapshot = status();
        res.json({ configured: engine !== null, policy, kinds: kindsOf(adapters, policy, enabled, SECRET_NAMESPACES, snapshot, machineBound), status: snapshot });
      });
      app.put(`${root}/kinds`, json, async (req, res) => {
        const patch = kindsSchema.safeParse(req.body);
        if (!patch.success) return res.status(400).json({ error: 'Expected { namespace: boolean }' });
        await save(patch.data);
        for (const [name, value] of Object.entries(patch.data)) if (value) pull(name);
        return res.json({ kinds });
      });
      app.post(`${root}/first-sync`, json, async (req, res) => {
        const data = z.object({ choice: z.enum(['account', 'local']) }).safeParse(req.body).data;
        if (!data || !engine) return res.status(400).json({ error: engine ? 'Expected { choice: "account" | "local" }' : off });
        await engine.chooseFirstSync(data.choice);
        pull();
        return res.json({ ok: true });
      });
      app.post(`${root}/resolve`, json, async (req, res) => {
        const data = resolve.safeParse(req.body).data;
        if (!data || !engine) return res.status(400).json({ error: engine ? 'Expected { namespace, key, token }' : off });
        if (!await engine.resolveConflict(data.namespace, data.key, data.token)) return res.status(409).json({ error: changed });
        scheduler?.markDirty(data.namespace, { origin: 'user' });
        return res.json({ ok: true });
      });
      app.post(`${root}/retire`, json, async (req, res) => {
        const data = retire.safeParse(req.body).data;
        const current = engine;
        if (!data || !current || !adapters.some(row => row.namespace === data.namespace)) return res.status(400).json({ error: current ? 'Expected { namespace, retired }' : off });
        const { namespace, retired } = data;
        const policy = readPolicy();
        if (!policy.accountSync || (SECRET_NAMESPACES.has(namespace) && !policy.accountSyncSecrets)) return res.status(403).json(blocked);
        if (!retired && kinds[namespace] === false) await save({ [namespace]: true });
        try { await current.setRetired(namespace, retired); }
        catch (error) {
          logger.warn(`[account-sync] could not change ${namespace} on the account: ${error instanceof Error ? error.message : error}`);
          return res.status(502).json({ code: 'retire_failed', error: 'The account could not be changed; try again' });
        }
        return res.json({ ok: true });
      });
      app.post(`${root}/confirm-deletes`, json, async (req, res) => {
        const data = confirm.safeParse(req.body).data;
        if (!data || !engine) return res.status(400).json({ error: engine ? 'Expected { namespace, token }' : off });
        await engine.confirmDeletes(data.namespace, data.token);
        scheduler?.markDirty(data.namespace, { origin: 'user' });
        return res.json({ ok: true });
      });
      app.get(`${root}/conflict`, async (req, res) => {
        const namespace = String(req.query.namespace ?? '');
        const key = String(req.query.key ?? '');
        const item = !SECRET_NAMESPACES.has(namespace) && await engine?.readConflict(namespace, key);
        if (!item) return res.status(404).json({ error: 'No conflict for this item' });
        return res.json({ namespace, key, token: item.token, base: wire(item.base), local: wire(item.local), remote: wire(item.remote) });
      });
      app.get(`${root}/plan-conflict`, async (req, res) => {
        const key = String(req.query.key ?? '');
        const item = readPolicy().accountSync && enabled('plans') ? await engine?.readConflict('plans', key) : null;
        const diff = item && planDiff(item);
        if (!item || !diff || diff.clean) return res.status(404).json({ error: 'No conflicting plan text for this item' });
        return res.json({ key, token: item.token ?? '', local: item.local ? revision(item.local) : '', chunks: diff.chunks });
      });
      app.post(`${root}/plan-resolve`, json, async (req, res) => {
        const data = plan.safeParse(req.body).data;
        const plans = adapters.find(row => row.namespace === 'plans');
        if (!data || !engine || !plans?.writeResolution) return res.status(400).json({ error: engine ? 'Expected { key, token, local, text }' : off });
        if (!readPolicy().accountSync) return res.status(403).json(blocked);
        const { key, token, local, text } = data;
        const result = await engine.resolveConflictWith('plans', key, token, async body => {
          if (!body || revision(body) !== local) return false;
          return plans.writeResolution?.(key, text, Buffer.from(body.body).toString('utf8')) ?? false;
        });
        if (result === 'gone') return res.status(409).json({ code: 'conflict_changed', error: changed });
        if (result === 'changed') return res.status(409).json({ code: 'plan_changed', error: 'The plan changed on this machine; open it again' });
        scheduler?.markDirty('plans', { origin: 'user' });
        return res.json({ ok: true });
      });
      app.post(`${root}/now`, json, async (req, res) => {
        const data = z.object({ namespace: z.string().optional() }).safeParse(req.body ?? {}).data;
        if (!data || !engine) return res.status(400).json({ error: off });
        if (data.namespace) await engine.syncNamespace(data.namespace);
        else await engine.syncAll();
        return res.json({ status: engine.status() });
      });
    },
  };
};
