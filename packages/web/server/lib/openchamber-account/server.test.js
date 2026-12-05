import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { createClientConnections, rememberRequestAccount, rememberRequestClient, trackRequestClientConnection } from '../client-auth/client-connections.js';
import { createClientRevoker } from '../client-auth/client-revoker.js';
import { createRemoteClientAuthRuntime } from '../client-auth/remote-clients.js';
import { createDesktopLocalClientToken, trustDesktopLocalClientToken } from '../client-auth/desktop-local-token.js';
import { registerOpenChamberAccountRoutes } from './routes.js';
import { createAccountChannels } from './channel.js';
import { accountGrantVerifier, accountPushFor, attachAccountWake, endAccountAccess, mayRequestConnectGrant } from './server.js';

const lease = { accountId: 'acc_1', accessEpoch: 3 };
const login = { isCurrent: (accountId, accessEpoch) => lease !== null && accountId === lease.accountId && accessEpoch >= lease.accessEpoch };

const grantApp = ({ sessionAccount = null } = {}) => {
  const runtime = { connectGrant: vi.fn(async () => ({ status: 'ok', grant: 'oc_grant_x', expiresIn: 60 })) };
  const app = express();
  app.use((req, _res, next) => {
    if (sessionAccount) rememberRequestAccount(req, sessionAccount);
    next();
  });
  registerOpenChamberAccountRoutes(app, runtime, mayRequestConnectGrant(login));
  const ask = (headers = {}) => request(app).post('/api/openchamber-account/accounts/acc_1/connect-grant').set(headers).send({ instanceId: 'inst_2' });
  return { runtime, ask };
};

describe('connect grants', () => {
  it('are refused to callers without the desktop window token or a session of that account', async () => {
    const { runtime, ask } = grantApp();
    const response = await ask({ Authorization: 'Bearer oc_client_paired_phone' });
    expect(response.status).toBe(403);
    expect(response.body.code).toBe('account_session_required');
    expect(runtime.connectGrant).not.toHaveBeenCalled();
  });

  it('are refused to a session of another account or an epoch the owner moved past', async () => {
    expect((await grantApp({ sessionAccount: { accountId: 'acc_2', accessEpoch: 3 } }).ask()).status).toBe(403);
    expect((await grantApp({ sessionAccount: { accountId: 'acc_1', accessEpoch: 2 } }).ask()).status).toBe(403);
  });

  it('are made for a current session of the account and for the desktop window', async () => {
    expect((await grantApp({ sessionAccount: { accountId: 'acc_1', accessEpoch: 3 } }).ask()).body).toMatchObject({ status: 'ok' });
    const token = createDesktopLocalClientToken();
    trustDesktopLocalClientToken(token);
    expect((await grantApp().ask({ Authorization: `Bearer ${token}` })).body).toMatchObject({ status: 'ok' });
  });
});

describe('the end of account access', () => {
  const stand = () => {
    const connections = createClientConnections();
    const clientRevoker = { revokeAccountClients: vi.fn(async () => []), revokeAllAccountClients: vi.fn(async () => []) };
    const open = (account) => {
      const req = { headers: {} };
      rememberRequestAccount(req, account);
      const stream = { closed: false };
      trackRequestClientConnection(req, () => { stream.closed = true; }, connections);
      return stream;
    };
    return { onAccess: endAccountAccess({ clientRevoker, connections }), clientRevoker, open };
  };

  it('closes every open session stream of an account that is gone', () => {
    const { onAccess, clientRevoker, open } = stand();
    const old = open({ accountId: 'acc_1', accessEpoch: 2 });
    const current = open({ accountId: 'acc_1', accessEpoch: 3 });
    const other = open({ accountId: 'acc_2', accessEpoch: 3 });
    onAccess({ type: 'gone', accountId: 'acc_1' });
    expect([old.closed, current.closed, other.closed]).toEqual([true, true, false]);
    expect(clientRevoker.revokeAllAccountClients).toHaveBeenCalledWith('acc_1');
  });

  it('closes the streams of a lapsed account and its grant clients without revoking anything', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-account-lapse-'));
    try {
      const connections = createClientConnections();
      const remoteClients = createRemoteClientAuthRuntime({ fsPromises: fs, path, crypto, storePath: path.join(dir, 'remote-clients.json') });
      const clientRevoker = createClientRevoker({ remoteClients, closeClientConnections: connections.closeClient });
      const granted = await remoteClients.createClient({ label: 'Phone', accountId: 'acc_1', accountDeviceId: 'dev_2' });
      const paired = await remoteClients.createClient({ label: 'Laptop' });
      const streamOf = (remember) => {
        const req = { headers: {} };
        remember(req);
        const stream = { closed: false };
        trackRequestClientConnection(req, () => { stream.closed = true; }, connections);
        return stream;
      };
      const session = streamOf((req) => rememberRequestAccount(req, { accountId: 'acc_1', accessEpoch: 3 }));
      const grantStream = streamOf((req) => rememberRequestClient(req, `client:${granted.client.id}`));
      const pairedStream = streamOf((req) => rememberRequestClient(req, `client:${paired.client.id}`));

      endAccountAccess({ clientRevoker, connections })({ type: 'lapsed', accountId: 'acc_1' });
      await vi.waitFor(() => expect(grantStream.closed).toBe(true));
      expect([session.closed, pairedStream.closed]).toEqual([true, false]);
      expect((await remoteClients.listClients()).every((client) => client.revokedAt === null)).toBe(true);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('closes only the session streams older than a raised epoch', () => {
    const { onAccess, open } = stand();
    const old = open({ accountId: 'acc_1', accessEpoch: 2 });
    const current = open({ accountId: 'acc_1', accessEpoch: 3 });
    onAccess({ type: 'reconcile', reconcile: { accountId: 'acc_1', liveDeviceIds: [], accessEpoch: 3 } });
    expect([old.closed, current.closed]).toEqual([true, false]);
  });
});

const ownerAccount = ({ withLease = true } = {}) => {
  const client = {
    pushDevices: vi.fn(async () => ({ status: 'ok', version: 'v1', devices: [] })),
    pushSend: vi.fn(async () => ({ status: 'ok', results: [] })),
    verifyGrant: vi.fn(async () => ({ status: 'ok', verification: { account: { id: 'acc_1', email: 'a@x', name: 'A' }, device: { id: 'dev_2', name: null, kind: 'mobile', platform: null }, access: 'owner' } })),
  };
  const state = {
    owner: { client, token: 'oc_app_1', accountId: 'acc_1', instanceId: 'inst_1', pushDevicesVersion: 'v1' },
    lease: withLease ? { accountId: 'acc_1', accessEpoch: 3 } : null,
  };
  const account = { ownerApi: () => state.owner, lease: () => state.lease };
  return { account, client, state };
};

describe('account push', () => {
  it('has no targets and sends nothing without a lease', async () => {
    const { account, client } = ownerAccount({ withLease: false });
    const push = accountPushFor(() => account);
    expect(await push.targets()).toBeNull();
    expect(await push.send([{ deviceId: 'dev_2' }])).toBeNull();
    expect(client.pushDevices).not.toHaveBeenCalled();
    expect(client.pushSend).not.toHaveBeenCalled();
  });
});

describe('grant verification', () => {
  it('refuses a grant when the owner signs out while the check is pending', async () => {
    const { account, client, state } = ownerAccount();
    client.verifyGrant.mockImplementationOnce(async () => {
      state.owner = null;
      state.lease = null;
      return { status: 'ok', verification: { account: { id: 'acc_1' }, device: { id: 'dev_2' }, access: 'owner' } };
    });
    expect(await accountGrantVerifier(() => account)('oc_grant_x')).toEqual({ status: 'not_signed_in' });
  });

  it('refuses a grant without a lease and accepts one while the lease holds', async () => {
    const offline = ownerAccount({ withLease: false });
    expect(await accountGrantVerifier(() => offline.account)('oc_grant_x')).toEqual({ status: 'not_signed_in' });
    expect(offline.client.verifyGrant).not.toHaveBeenCalled();
    const { account } = ownerAccount();
    expect(await accountGrantVerifier(() => account)('oc_grant_x')).toMatchObject({ status: 'ok', access: 'owner' });
  });
});

describe('account relay wake', () => {
  const setup = ({ instanceId = 'inst_1' } = {}) => {
    const listeners = [];
    let leased = { accountId: 'acc_1', instanceId };
    const account = {
      ownerApi: () => (leased ? { apiUrl: 'https://api.test', token: 'oc_app_t' } : null),
      lease: () => leased,
      onAccess: (listener) => {
        listeners.push(listener);
        return () => listeners.splice(listeners.indexOf(listener), 1);
      },
      endpointsChanged: vi.fn(),
    };
    const relayService = { getStatus: vi.fn(async () => ({ connectedClients: 0 })), reconcile: vi.fn(async () => {}) };
    const sockets = [];
    const openSocket = vi.fn(() => {
      const socket = Object.assign(new EventEmitter(), { send: vi.fn(), close: vi.fn(), terminate: vi.fn() });
      sockets.push(socket);
      return socket;
    });
    const attached = attachAccountWake({ account, relayService, channels: createAccountChannels({ openSocket, logger: { warn: () => {} } }) });
    const notice = (value) => sockets.at(-1).emit('message', Buffer.from(JSON.stringify(value)), false);
    return { ...attached, account, relayService, sockets, notice, listeners, signOut: () => { leased = null; } };
  };

  it('opens a wake window and reconciles the relay on a connect notice for this machine', () => {
    const { wake, relayService, account, notice } = setup();
    notice({ t: 'connect', instanceId: 'inst_other' });
    notice({ t: 'sync' });
    expect(wake.active()).toBe(false);
    notice({ t: 'connect', instanceId: 'inst_1' });
    expect(wake.active()).toBe(true);
    expect(relayService.reconcile).toHaveBeenCalledTimes(1);
    expect(account.endpointsChanged).toHaveBeenCalledTimes(1);
    wake.end();
  });

  it('stops waking the relay once disposed, even for a notice that arrives late', () => {
    const { wake, relayService, sockets, notice, listeners, dispose } = setup();
    notice({ t: 'connect', instanceId: 'inst_1' });
    dispose();
    expect(sockets[0].close).toHaveBeenCalled();
    expect(listeners).toHaveLength(0);
    expect(wake.active()).toBe(false);
    sockets[0].emit('message', Buffer.from(JSON.stringify({ t: 'connect', instanceId: 'inst_1' })), false);
    wake.open();
    wake.end();
    expect(relayService.reconcile).toHaveBeenCalledTimes(1);
  });

  it('closes the channel and the window when the owner is gone', () => {
    const { wake, sockets, notice, listeners, signOut } = setup();
    notice({ t: 'connect', instanceId: 'inst_1' });
    signOut();
    for (const listener of listeners) listener({ type: 'gone', accountId: 'acc_1' });
    expect(sockets[0].close).toHaveBeenCalled();
    expect(wake.active()).toBe(false);
  });
});
