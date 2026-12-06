import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const off = () => vi.stubEnv('OPENCHAMBER_ACCOUNT_API_URL', '');

const roots = [];
const tempDir = async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-accounts-off-'));
  roots.push(root);
  return root;
};

beforeEach(() => {
  vi.resetModules();
  off();
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.useRealTimers();
  for (const root of roots.splice(0)) await fs.rm(root, { recursive: true, force: true });
});

const ACCOUNT_PATHS = [
  ['get', '/api/openchamber-account/status'],
  ['post', '/api/openchamber-account/sign-in'],
  ['get', '/api/openchamber-account/keys'],
  ['get', '/api/openchamber-account/sync/status'],
  ['get', '/api/openchamber-account/accounts/acc_1/machines'],
  ['post', '/api/client-auth/account-grant/redeem'],
  ['get', '/auth/account/start'],
  ['get', '/auth/account/callback'],
  ['get', '/api/openchamber/nodes/account-machines'],
  ['get', '/api/openchamber/node/account-consent'],
  ['post', '/api/openchamber/node/account-consent/request'],
  ['get', '/api/openchamber/node/machine-access'],
  ['put', '/api/openchamber/node/machine-access'],
];

describe('with accounts off (no OPENCHAMBER_ACCOUNT_API_URL and not launched)', () => {
  it('starts no timer, opens no socket and sends no request from the account runtimes', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const timers = vi.spyOn(globalThis, 'setInterval');
    const timeouts = vi.spyOn(globalThis, 'setTimeout');
    const { startServerAccounts } = await import('../account-keys/server.js');
    const { createRelayKeyStore } = await import('../relay/key-store.js');
    const crypto = await import('node:crypto');
    const dataDir = await tempDir();
    const broadcast = vi.fn();
    const accounts = startServerAccounts({ dataDir, appVersion: '0.0.0', broadcast, forgetSyncState: async () => undefined, crypto, relayKeyStore: createRelayKeyStore({ fsPromises: fs, path, dataDir }) });
    await new Promise((resolve) => setImmediate(resolve));
    expect(timers).not.toHaveBeenCalled();
    expect(timeouts).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(broadcast).not.toHaveBeenCalled();
    expect(accounts.account.status()).toEqual({ available: false, reason: 'not_launched' });
    accounts.stop();
  });

  it('answers every account route 404 not_launched, so nothing falls through to OpenCode', async () => {
    const { attachServerAccount } = await import('./server.js');
    const { registerAccountLoginRoutes } = await import('../ui-auth/account-login.js');
    const { registerAccountGrantRoutes } = await import('../client-auth/account-grant-routes.js');
    const { machineWorkExtension } = await import('../machine-work/extension.js');
    const app = express();
    const relayService = { getStatus: async () => ({ state: 'off' }), reconcile: async () => undefined, subscribeState: () => () => undefined, getRouteCandidate: async () => null };
    registerAccountLoginRoutes(app, {});
    registerAccountGrantRoutes(app, {});
    attachServerAccount({ app, account: {}, keys: {}, members: {}, channels: {}, clientRevoker: {}, relayService, lanUrls: () => [], tunnelUrl: () => null, readSettings: async () => ({}), localPort: () => 0 });
    const hub = { dataDir: await tempDir(), readProjectPaths: async () => [], getServerId: async () => 'srv', readServerLabel: () => 'hub', requestNode: vi.fn(), isKnownNode: async () => false, knownNodes: async () => [], liveOfNode: () => ({ reach: 'online' }), readSessionStates: () => [], addNode: vi.fn() };
    const extension = machineWorkExtension({ accountKeys: () => null, validateDirectory: async () => null, exportSession: vi.fn(), writeMetadata: vi.fn(), registerProject: vi.fn(), accountRuntime: () => ({}), machineAccess: { registerRoutes: vi.fn() }, personDevice: true })(hub);
    extension.registerRoutes(app, express);
    app.use((_req, res) => res.status(299).json({ fellThrough: true }));
    for (const [method, route] of ACCOUNT_PATHS) {
      const answer = await request(app)[method](route).send({});
      expect({ route, status: answer.status, code: answer.body?.code }).toEqual({ route, status: 404, code: 'not_launched' });
    }
    const nodeAccount = await request(app).post('/api/openchamber/nodes/abcdefabcdef/account').send({});
    expect(nodeAccount.status).toBe(404);
  });

  it('keeps email recipients recognizable as account requests so they can be refused, while the tool describes links', async () => {
    const { parseShareRequest, SHARE_TOOL_PARAMETER } = await import('../share-pages/share-input.js');
    const parsed = parseShareRequest({ recipients: ['Ann <ann@example.com>'], ui: 'root = Stack([])' });
    expect(parsed.recipients).toEqual([{ label: 'Ann', email: 'ann@example.com' }]);
    expect(JSON.stringify(SHARE_TOOL_PARAMETER)).not.toMatch(/OpenChamber account/);
  });
});
