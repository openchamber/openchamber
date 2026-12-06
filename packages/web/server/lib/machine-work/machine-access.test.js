import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';

import { registerAccountGrantRoutes } from '../client-auth/account-grant-routes.js';
import { createClientRevoker } from '../client-auth/client-revoker.js';
import { createRedeemRateLimiter } from '../client-auth/redeem-rate-limit.js';
import { createRemoteClientAuthRuntime } from '../client-auth/remote-clients.js';
import { createMachineAccess, MACHINE_ACCESS_ROUTE } from './machine-access.js';

const HUB = 'hubServerIdAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const GRANT = 'oc_grant_abcdefghijklmnop';
const roots = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await fs.rm(root, { recursive: true, force: true });
});

const verifyDevice = async (grant) => {
  const kind = grant === `${GRANT}-server` ? 'server' : grant === `${GRANT}-mobile` ? 'mobile' : 'desktop';
  return {
    status: 'ok',
    account: { id: 'account-1', email: 'me@example.com', name: 'Me' },
    device: { id: `${kind}-device`, name: kind, kind, platform: null },
    access: 'owner',
  };
};

const makeComputer = async ({ isServer, dataDir }) => {
  const dir = dataDir ?? await fs.mkdtemp(path.join(os.tmpdir(), 'oc-machine-access-'));
  if (!dataDir) roots.push(dir);
  const access = createMachineAccess({ dataDir: dir, isServer });
  const deviceKinds = new Map([['server-device', 'server'], ['desktop-device', 'desktop'], ['mobile-device', 'mobile']]);
  const clients = createRemoteClientAuthRuntime({
    fsPromises: fs, path, crypto, storePath: path.join(dir, 'clients.json'), accountHubsAllowed: access.allowsAccountHubs,
    readAccountDeviceKinds: async () => deviceKinds,
  });
  const revoker = createClientRevoker({ remoteClients: clients, closeClientConnections: () => 0 });
  access.onClosed(async () => { await revoker.revokeAccountMachineClients(clients.isAccountMachineClient); });
  const app = express();
  registerAccountGrantRoutes(app, {
    express,
    createClient: (input) => clients.createClient(input),
    verifyAccountGrant: verifyDevice,
    accountHubsAllowed: clients.accountHubsAllowed,
    rateLimiter: createRedeemRateLimiter(),
    requestIp: () => '127.0.0.1',
    readBody: (req) => req.body,
    requestOrigin: () => null,
    removeClientPushDevices: async () => undefined,
    reconcileRelay: async () => undefined,
    getServerLabel: () => 'computer',
  });
  access.registerRoutes(app, express, async (token, req) => (await clients.authenticateBearerToken(token, req))?.client ?? null);
  const redeem = (clientKind, deviceKind = 'desktop') => request(app).post('/api/client-auth/account-grant/redeem').send({ grant: `${GRANT}-${deviceKind}`, clientKind, hubServerId: clientKind === 'hub' ? HUB : undefined });
  const signedIn = async (token) => (await clients.authenticateBearerToken(token)) !== null;
  const legacy = (deviceId) => clients.createClient({ clientKind: 'desktop', authMethod: 'account-grant', accountId: 'account-1', accountDeviceId: deviceId, proofDeviceId: deviceId });
  return { dir, app, access, clients, redeem, signedIn, legacy, deviceKinds };
};

describe('letting the account\'s other machines use this computer', () => {
  it('on a desktop refuses a hub let in by the account and keeps phones, windows and paired hubs working', async () => {
    const computer = await makeComputer({ isServer: false });
    const pairedHub = await computer.clients.createClient({ clientKind: 'hub', dedupeKey: `hub:${HUB}x`, authMethod: 'pairing' });
    const earlierAccountHub = await computer.clients.createClient({ clientKind: 'hub', dedupeKey: 'hub:earlier', authMethod: 'account-grant', accountId: 'account-1' });

    const hub = await computer.redeem('hub');
    expect({ status: hub.status, code: hub.body.code }).toEqual({ status: 403, code: 'machine_access_off' });
    const server = await computer.redeem('desktop', 'server');
    expect({ status: server.status, code: server.body.code }).toEqual({ status: 403, code: 'machine_access_off' });
    const phone = await computer.redeem('mobile', 'mobile');
    expect(phone.status).toBe(200);
    const desktop = await computer.redeem('desktop');
    expect(desktop.status).toBe(200);

    expect(await computer.signedIn(phone.body.clientToken)).toBe(true);
    expect(await computer.signedIn(pairedHub.token)).toBe(true);
    expect(await computer.signedIn(earlierAccountHub.token)).toBe(false);
    expect((await request(computer.app).get(MACHINE_ACCESS_ROUTE)).body).toEqual({ allowAccountHubs: false });
  });

  it('on a server set up with openchamber host lets a hub of the account in by default', async () => {
    const computer = await makeComputer({ isServer: true });

    const hub = await computer.redeem('hub');

    expect(hub.status).toBe(200);
    expect(await computer.signedIn(hub.body.clientToken)).toBe(true);
  });

  it('turning it off revokes the account hubs already in, and only a person here can change it', async () => {
    const computer = await makeComputer({ isServer: true });
    const hub = (await computer.redeem('hub')).body.clientToken;
    const phone = (await computer.redeem('mobile', 'mobile')).body.clientToken;
    const desktop = (await computer.redeem('desktop')).body.clientToken;
    const serverWindow = await computer.redeem('mobile', 'server');
    expect(serverWindow.status).toBe(200);
    expect(await computer.signedIn(serverWindow.body.clientToken)).toBe(true);

    const byHub = await request(computer.app).put(MACHINE_ACCESS_ROUTE).set('authorization', `Bearer ${hub}`).send({ allowAccountHubs: false });
    expect({ status: byHub.status, code: byHub.body.code }).toEqual({ status: 403, code: 'hub_not_allowed' });

    const byServer = await request(computer.app).put(MACHINE_ACCESS_ROUTE).set('authorization', `Bearer ${serverWindow.body.clientToken}`).send({ allowAccountHubs: false });
    expect({ status: byServer.status, code: byServer.body.code }).toEqual({ status: 403, code: 'hub_not_allowed' });

    const byPerson = await request(computer.app).put(MACHINE_ACCESS_ROUTE).set('authorization', `Bearer ${desktop}`).send({ allowAccountHubs: false });
    expect(byPerson.body).toEqual({ allowAccountHubs: false });
    expect(await computer.signedIn(hub)).toBe(false);
    expect(await computer.signedIn(phone)).toBe(true);
    expect(await computer.signedIn(desktop)).toBe(true);
    expect(await computer.signedIn(serverWindow.body.clientToken)).toBe(false);
    expect((await computer.clients.listClients()).find((client) => client.id === serverWindow.body.client.id)?.revokedAt).toBeTruthy();
    expect((await computer.clients.listClients()).find((client) => client.clientKind === 'hub')?.revokedAt).not.toBeNull();

    const restarted = await makeComputer({ isServer: true, dataDir: computer.dir });
    expect(restarted.access.allowsAccountHubs()).toBe(false);
    expect((await restarted.redeem('hub')).status).toBe(403);
  });

  it('uses the account service kind for old window tokens and can remember a verified person device', async () => {
    const computer = await makeComputer({ isServer: false });
    const server = await computer.legacy('server-device');
    const phone = await computer.legacy('mobile-device');
    const unknown = await computer.legacy('unknown');
    expect(await computer.signedIn(server.token)).toBe(false);
    expect(await computer.signedIn(unknown.token)).toBe(false);
    expect(await computer.signedIn(phone.token)).toBe(true);
    computer.deviceKinds.clear();
    expect(await computer.signedIn(phone.token)).toBe(true);
  });

  it('treats unclassified old tokens as machine credentials and revokes unused old server tokens', async () => {
    const computer = await makeComputer({ isServer: true });
    const unusedServer = await computer.legacy('server-device');
    const desktop = await computer.legacy('desktop-device');
    const unknown = await computer.legacy('unknown');
    await request(computer.app).put(MACHINE_ACCESS_ROUTE).set('authorization', `Bearer ${unknown.token}`).send({ allowAccountHubs: false }).expect(403);
    await request(computer.app).put(MACHINE_ACCESS_ROUTE).set('authorization', `Bearer ${desktop.token}`).send({ allowAccountHubs: false }).expect(200);
    expect(await computer.signedIn(desktop.token)).toBe(true);
    expect(await computer.signedIn(unusedServer.token)).toBe(false);
    expect((await computer.clients.listClients()).find((client) => client.id === unusedServer.client.id)?.revokedAt).toBeTruthy();
  });
});
