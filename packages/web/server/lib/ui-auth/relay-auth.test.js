import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createRemoteClientAuthRuntime } from '../client-auth/remote-clients.js';
import { consumeRelayProof, relayProofHeaders } from '../relay/provenance.js';
import { createApiAuthGate } from '../server-frame/api-auth-gate.js';
import { createTunnelAuth } from '../tunnels/tunnel-auth.js';
import { createUiAuth } from './ui-auth.js';
import { createTerminalSocketUpgradeHandler } from '../terminal/socket-upgrade.js';
import { createUpgradeAuthorizer } from '../upstreams/sockets.js';
import { createLiveMembers } from '../openchamber-account/live-members.js';

const dirs = [];
afterEach(async () => {
  for (const dir of dirs.splice(0)) await fs.rm(dir, { recursive: true, force: true });
});

const createStand = async ({ accountAccessHolds, accountAccessPending } = {}) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-relay-auth-'));
  dirs.push(dir);
  const clients = createRemoteClientAuthRuntime({ fsPromises: fs, path, crypto, storePath: path.join(dir, 'remote-clients.json'), accountAccessHolds, accountAccessPending });
  const uiAuth = createUiAuth({ password: '', clientAuthController: clients });
  const app = express();
  app.use((req, _res, next) => {
    consumeRelayProof(req);
    next();
  });
  app.use('/api', createApiAuthGate({ tunnelAuthController: createTunnelAuth(), uiAuthController: uiAuth }));
  app.get('/api/config', (_req, res) => res.json({ ok: true }));
  app.get('/api/event', (_req, res) => res.json({ ok: true }));
  app.post('/auth/url-token', (req, res) => uiAuth.handleUrlAuthToken(req, res));
  app.get('/auth/session', (req, res) => uiAuth.handleSessionStatus(req, res));
  return { app, clients, uiAuth };
};

describe('relay requests on a server without a UI password', () => {
  it('tell a phone from the account to retry while the machine is still reading its key chain after a start, not that its session ended', async () => {
    const members = createLiveMembers();
    const { app, clients } = await createStand({
      accountAccessHolds: (accountId, deviceId) => members.holds(accountId, deviceId),
      accountAccessPending: (accountId) => members.pending(accountId),
    });
    const phone = await clients.createClient({ label: 'Phone', authMethod: 'account-grant', accountId: 'acc_1', accountDeviceId: 'dev_1', proofDeviceId: 'dev_1' });
    const ask = (route) => request(app).get(route).set({ ...relayProofHeaders(), Authorization: `Bearer ${phone.token}` });

    const loading = await ask('/auth/session');
    expect(loading.status).toBe(503);
    expect(loading.body).toEqual({ error: 'not_ready', code: 'account_access_loading', retryable: true });
    expect(loading.headers['retry-after']).toBe('2');
    expect((await ask('/api/config')).status).toBe(503);
    expect((await request(app).post('/auth/url-token').set({ ...relayProofHeaders(), Authorization: `Bearer ${phone.token}` })).status).toBe(503);
    members.noteStates([{ accountId: 'acc_1', keys: 'checking' }]);
    expect((await ask('/auth/session')).status).toBe(503);

    await members.observe({ members: async () => ({ head: { digest: 'h1' }, devices: [{ id: 'dev_1', revoked: false }] }) }, ['acc_1']);
    expect((await ask('/auth/session')).status).toBe(200);
  });

  it('refuse a phone from the account plainly once the first key check failed', async () => {
    const members = createLiveMembers();
    const { app, clients } = await createStand({
      accountAccessHolds: (accountId, deviceId) => members.holds(accountId, deviceId),
      accountAccessPending: (accountId) => members.pending(accountId),
    });
    const phone = await clients.createClient({ label: 'Phone', authMethod: 'account-grant', accountId: 'acc_1', accountDeviceId: 'dev_1', proofDeviceId: 'dev_1' });
    members.noteStates([{ accountId: 'acc_1', keys: 'rotating' }]);
    expect((await request(app).get('/auth/session').set({ ...relayProofHeaders(), Authorization: `Bearer ${phone.token}` })).status).toBe(401);
    members.noteStates([{ accountId: 'acc_1', keys: 'offline' }]);
    expect((await request(app).get('/auth/session').set({ ...relayProofHeaders(), Authorization: `Bearer ${phone.token}` })).status).toBe(401);
  });

  it('need a live client token while direct requests stay open', async () => {
    const { app, clients } = await createStand();
    const phone = await clients.createClient({ label: 'Phone' });
    const relay = (headers = {}) => request(app).get('/api/config').set({ ...relayProofHeaders(), ...headers });

    expect((await request(app).get('/api/config')).status).toBe(200);
    expect((await relay()).status).toBe(401);
    expect((await relay({ Cookie: 'oc_ui_session=anything' })).status).toBe(401);
    expect((await relay({ Authorization: `Bearer ${phone.token}` })).status).toBe(200);

    await clients.revokeClient(phone.client.id);
    expect((await relay({ Authorization: `Bearer ${phone.token}` })).status).toBe(401);
  });

  it('take a URL token only while the client that minted it may still connect', async () => {
    let leaseHolder = 'acc_1';
    const { app, clients } = await createStand({ accountAccessHolds: (accountId) => accountId === leaseHolder });
    const phone = await clients.createClient({ label: 'Phone' });
    const granted = await clients.createClient({ label: 'Granted', accountId: 'acc_1', accountDeviceId: 'dev_1' });
    const mint = async (token) => (await request(app).post('/auth/url-token').set({ ...relayProofHeaders(), Authorization: `Bearer ${token}` })).body.token;
    const use = (urlToken) => request(app).get(`/api/event?oc_url_token=${urlToken}`).set(relayProofHeaders());

    const phoneUrl = await mint(phone.token);
    const grantedUrl = await mint(granted.token);
    expect((await use(phoneUrl)).status).toBe(200);
    expect((await use(grantedUrl)).status).toBe(200);
    await clients.revokeClient(phone.client.id);
    expect((await use(phoneUrl)).status).toBe(401);
    leaseHolder = null;
    expect((await use(grantedUrl)).status).toBe(401);
  });

  it('refuse a URL token minted from a browser session when it comes through the relay', async () => {
    const { app } = await createStand();
    const minted = await request(app).post('/auth/url-token');
    expect(minted.status).toBe(200);
    expect((await request(app).get(`/api/event?oc_url_token=${minted.body.token}`).set(relayProofHeaders())).status).toBe(401);
  });

  it('give socket upgrades no session without a client token', async () => {
    const { uiAuth, clients } = await createStand();
    const phone = await clients.createClient({ label: 'Phone' });
    const upgrade = (headers) => {
      const req = { headers: { ...relayProofHeaders(), ...headers }, url: '/api/terminal/ws', method: 'GET' };
      consumeRelayProof(req);
      return req;
    };
    expect(await uiAuth.ensureSessionToken(upgrade({ cookie: 'oc_ui_session=anything' }), null)).toBeNull();
    expect(await uiAuth.resolveAuthContext(upgrade({}), null)).toBeNull();
    expect(await uiAuth.ensureSessionToken(upgrade({ authorization: `Bearer ${phone.token}` }), null)).toBe(`client:${phone.client.id}`);
  });

  it('refuse a terminal upgrade through the relay without a client token', async () => {
    const { uiAuth } = await createStand();
    const rejected = [];
    const handler = createTerminalSocketUpgradeHandler({
      getWebSocketServer: () => null,
      uiAuthController: uiAuth,
      isRequestOriginAllowed: async () => true,
      rejectWebSocketUpgrade: (_socket, code) => rejected.push(code),
    });
    const req = { headers: { ...relayProofHeaders(), origin: 'http://127.0.0.1:3000' }, url: '/api/terminal/ws', method: 'GET' };
    consumeRelayProof(req);
    handler(req, {}, Buffer.alloc(0));
    await vi.waitFor(() => expect(rejected).toEqual([401]));
  });

  it('refuse a forwarded upgrade (upstreams, spaces, machines) through the relay without a client token', async () => {
    const { uiAuth, clients } = await createStand();
    const phone = await clients.createClient({ label: 'Phone' });
    const authorize = createUpgradeAuthorizer({ uiAuthController: uiAuth, isRequestOriginAllowed: async () => true });
    const upgrade = (relay, headers = {}) => {
      const req = { headers: { ...(relay ? relayProofHeaders() : {}), ...headers }, url: '/api/event/ws', method: 'GET' };
      consumeRelayProof(req);
      return authorize(req, '/global/event');
    };
    expect(await upgrade(true)).toMatchObject({ status: 401 });
    expect(await upgrade(true, { authorization: 'Bearer invalid' })).toMatchObject({ status: 401 });
    expect(await upgrade(true, { authorization: `Bearer ${phone.token}` })).toBeNull();
    expect(await upgrade(false)).toBeNull();
  });
});
