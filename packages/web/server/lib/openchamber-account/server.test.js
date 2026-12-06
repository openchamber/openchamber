import { EventEmitter } from 'node:events';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { buildConnectProof, generateEcdhPair, generateEcdsaPair, checkRoutes, softwareDeviceKeys, toBase64Url } from '@openchamber/account-core';

import { createClientConnections, rememberRequestAccount, rememberRequestClient, trackRequestClientConnection } from '../client-auth/client-connections.js';
import { createClientRevoker } from '../client-auth/client-revoker.js';
import { createRemoteClientAuthRuntime } from '../client-auth/remote-clients.js';
import { createDesktopLocalClientToken, trustDesktopLocalClientToken } from '../client-auth/desktop-local-token.js';
import { registerOpenChamberAccountRoutes } from './routes.js';
import { createAccountChannels } from './channel.js';
import { accountGrantVerifier, accountPushFor, attachAccountWake, endAccountAccess, mayRequestConnectGrant, signedDirectRoute, signedRelayRoute } from './server.js';

const lease = { accountId: 'acc_1', accessEpoch: 3 };
const login = { isCurrent: (accountId, accessEpoch) => lease !== null && accountId === lease.accountId && accessEpoch >= lease.accessEpoch };

const newDevice = async () => softwareDeviceKeys(await generateEcdhPair(false), await generateEcdsaPair(false));

const accountKeys = async () => {
  const machine = await newDevice();
  const phone = await newDevice();
  const member = (id, keys, revoked = false) => ({ id, kind: 'desktop', encPub: toBase64Url(keys.encPublicKey), signPub: toBase64Url(keys.signPublicKey), revoked });
  const state = { enrolled: true, phoneRevoked: false, keyState: 'ready' };
  const membersOf = (deviceId) => ({
    deviceId, keyspace: 'acct:acc_1', incarnation: 'inc_1', head: { seq: 2, digest: 'd' },
    devices: [member('dev_1', machine), member('dev_2', phone, state.phoneRevoked)],
  });
  const keysFor = (deviceId, device) => ({
    members: vi.fn(async () => (state.enrolled ? membersOf(deviceId) : null)),
    sign: vi.fn(async (_accountId, message) => (state.enrolled ? device.sign(message) : null)),
    status: () => [{ accountId: 'acc_1', keys: state.keyState }],
  });
  return { state, machineKeys: keysFor('dev_1', machine), phoneKeys: keysFor('dev_2', phone), membersOf };
};

const grantApp = async ({ sessionAccount = null } = {}) => {
  const runtime = { connectGrant: vi.fn(async () => ({ status: 'ok', grant: 'oc_grant_x', expiresIn: 60 })) };
  const keys = await accountKeys();
  const app = express();
  app.use((req, _res, next) => {
    if (sessionAccount) rememberRequestAccount(req, sessionAccount);
    next();
  });
  registerOpenChamberAccountRoutes(app, runtime, keys.machineKeys, mayRequestConnectGrant(login));
  const ask = (headers = {}) => request(app).post('/api/openchamber-account/accounts/acc_1/connect-grant').set(headers).send({ instanceId: 'inst_2', machineDeviceId: 'dev_2' });
  return { runtime, ask, keys };
};

describe('connect grants', () => {
  it('are refused to callers without the desktop window token or a session of that account', async () => {
    const { runtime, ask } = await grantApp();
    const response = await ask({ Authorization: 'Bearer oc_client_paired_phone' });
    expect(response.status).toBe(403);
    expect(response.body.code).toBe('account_session_required');
    expect(runtime.connectGrant).not.toHaveBeenCalled();
  });

  it('are refused to a session of another account or an epoch the owner moved past', async () => {
    expect((await (await grantApp({ sessionAccount: { accountId: 'acc_2', accessEpoch: 3 } })).ask()).status).toBe(403);
    expect((await (await grantApp({ sessionAccount: { accountId: 'acc_1', accessEpoch: 2 } })).ask()).status).toBe(403);
  });

  it('are made for a current session of the account and for the desktop window', async () => {
    const granted = (await (await grantApp({ sessionAccount: { accountId: 'acc_1', accessEpoch: 3 } })).ask()).body;
    expect(granted).toMatchObject({ status: 'ok', grant: 'oc_grant_x', proof: { deviceId: 'dev_1' } });
    const token = createDesktopLocalClientToken();
    trustDesktopLocalClientToken(token);
    expect((await (await grantApp()).ask({ Authorization: `Bearer ${token}` })).body).toMatchObject({ status: 'ok' });
  });

  it('are not asked for while this device holds no account keys', async () => {
    const { runtime, ask, keys } = await grantApp({ sessionAccount: { accountId: 'acc_1', accessEpoch: 3 } });
    keys.state.enrolled = false;
    expect((await ask()).body).toEqual({ status: 'needs_enrolment' });
    keys.state.keyState = 'needs-setup';
    expect((await ask()).body).toEqual({ status: 'needs_setup' });
    expect(runtime.connectGrant).not.toHaveBeenCalled();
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
    owner: { client, token: 'oc_app_1', accountId: 'acc_1', deviceId: 'dev_1', instanceId: 'inst_1', pushDevicesVersion: 'v1' },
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
    const { machineKeys } = await accountKeys();
    expect(await accountGrantVerifier(() => account, machineKeys)('oc_grant_x', null)).toEqual({ status: 'not_signed_in' });
  });

  const phoneProof = async (keys, { grant = 'oc_grant_x', instanceId = 'inst_1' } = {}) => buildConnectProof({
    grant, instanceId, machineDeviceId: 'dev_1', members: keys.membersOf('dev_2'), sign: (message) => keys.phoneKeys.sign('acc_1', message), now: Date.now(),
  });

  it('refuses a grant without a lease and accepts one while the lease holds and the device proves itself', async () => {
    const keys = await accountKeys();
    const offline = ownerAccount({ withLease: false });
    expect(await accountGrantVerifier(() => offline.account, keys.machineKeys)('oc_grant_x', null)).toEqual({ status: 'not_signed_in' });
    expect(offline.client.verifyGrant).not.toHaveBeenCalled();
    const { account } = ownerAccount();
    expect(await accountGrantVerifier(() => account, keys.machineKeys)('oc_grant_x', await phoneProof(keys))).toMatchObject({ status: 'ok', access: 'owner' });
    expect(keys.machineKeys.members).toHaveBeenCalledWith('acc_1', true);
  });

  it('takes the device proof, not the account service, as the word on who may connect', async () => {
    const keys = await accountKeys();
    const { account } = ownerAccount();
    const verify = accountGrantVerifier(() => account, keys.machineKeys);
    const proof = await phoneProof(keys);

    expect(await verify('oc_grant_x', null)).toEqual({ status: 'refused', code: 'bad_proof' });
    expect(await verify('oc_grant_x', await phoneProof(keys, { instanceId: 'inst_other' }))).toEqual({ status: 'refused', code: 'bad_proof' });
    expect(await verify('oc_grant_x', { ...proof, deviceId: 'dev_1' })).toEqual({ status: 'refused', code: 'bad_proof' });
    expect(await verify('oc_grant_x', proof)).toMatchObject({ status: 'ok' });
    expect(await verify('oc_grant_x', proof)).toEqual({ status: 'refused', code: 'bad_proof' });
    keys.state.phoneRevoked = true;
    expect(await verify('oc_grant_x', await phoneProof(keys))).toEqual({ status: 'refused', code: 'device_not_member' });
    keys.state.enrolled = false;
    expect(await verify('oc_grant_x', proof)).toEqual({ status: 'refused', code: 'machine_not_enrolled' });
  });
});

describe('the relay route this machine offers', () => {
  const route = { relayUrl: 'wss://relay.example', serverId: 'srv_1', hostEncPubJwk: { kty: 'EC', crv: 'P-256', x: 'x', y: 'y' } };
  const owner = { accountId: 'acc_1', deviceId: 'dev_1', instanceId: 'inst_1' };

  it('is signed by this machine\'s account key so a member device can check it', async () => {
    const keys = await accountKeys();
    const signed = await signedRelayRoute(keys.machineKeys, owner, route);
    expect(signed).toMatchObject({ relayUrl: route.relayUrl, hostEncPubJwk: route.hostEncPubJwk, sig: expect.any(String) });
    const listed = [{ id: 'dev_1', instanceId: 'inst_1', routes: [{ kind: 'relay', relayUrl: route.relayUrl, serverId: 'srv_1', hostEncPubJwk: route.hostEncPubJwk, sig: signed.sig }] }];
    expect((await checkRoutes(keys.membersOf('dev_2'), listed))[0]).toMatchObject({ routeCheck: 'verified', routes: [expect.objectContaining({ kind: 'relay' })] });
  });

  it('signs its LAN address too, so a member device dials only the address this machine chose', async () => {
    const keys = await accountKeys();
    const lanSig = await signedDirectRoute(keys.machineKeys, owner, 'http://192.168.1.10:2606');
    expect(lanSig).toEqual(expect.any(String));
    const direct = { kind: 'direct', label: 'lan', url: 'http://192.168.1.10:2606', sig: lanSig };
    const [kept] = await checkRoutes(keys.membersOf('dev_2'), [{ id: 'dev_1', instanceId: 'inst_1', routes: [direct] }]);
    expect(kept).toMatchObject({ routeCheck: 'verified', routes: [direct] });
    const [moved] = await checkRoutes(keys.membersOf('dev_2'), [{ id: 'dev_1', instanceId: 'inst_1', routes: [{ ...direct, url: 'http://203.0.113.7:2606' }] }]);
    expect(moved).toMatchObject({ routeCheck: 'refused', routes: [] });
    expect(await signedDirectRoute(keys.machineKeys, { ...owner, instanceId: null }, direct.url)).toBeNull();
  });

  it('is not offered before the machine has account keys or an instance', async () => {
    const keys = await accountKeys();
    expect(await signedRelayRoute(keys.machineKeys, { ...owner, instanceId: null }, route)).toBeNull();
    keys.state.enrolled = false;
    expect(await signedRelayRoute(keys.machineKeys, owner, route)).toBeNull();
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
    const onHookEvent = vi.fn();
    const attached = attachAccountWake({ account, relayService, channels: createAccountChannels({ openSocket, logger: { warn: () => {} } }), onHookEvent });
    const notice = (value) => sockets.at(-1).emit('message', Buffer.from(JSON.stringify(value)), false);
    return { ...attached, account, relayService, sockets, notice, listeners, onHookEvent, signOut: () => { leased = null; } };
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

  it('collects webhook events on a hook notice for this machine without opening the relay', () => {
    const { wake, relayService, notice, onHookEvent, dispose } = setup();
    notice({ t: 'hook', instanceId: 'inst_other' });
    expect(onHookEvent).not.toHaveBeenCalled();
    notice({ t: 'hook', instanceId: 'inst_1' });
    expect(onHookEvent).toHaveBeenCalledTimes(1);
    expect(wake.active()).toBe(false);
    expect(relayService.reconcile).not.toHaveBeenCalled();
    dispose();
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
