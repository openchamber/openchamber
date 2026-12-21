import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { registerHubExchangeRoute } from './hub-exchange-route.js';
import { createClientPairingRuntime } from './pairing.js';
import { createRemoteClientAuthRuntime } from './remote-clients.js';
import { isDeviceClientKind, isMachineClientKind } from './client-policy.js';
import { hubStandingOf, resolveClientCreation } from './hub-clients.js';

const HUB = 'hubServerIdAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

const makeServer = async ({ machinesOff = false, devicesOff = false } = {}) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-hub-clients-test-'));
  const refusesClientKind = (kind) => (machinesOff && isMachineClientKind(kind)) || (devicesOff && isDeviceClientKind(kind));
  const clients = createRemoteClientAuthRuntime({ fsPromises: fs, path, crypto, storePath: path.join(dir, 'clients.json'), refusesClientKind });
  const pairing = createClientPairingRuntime({ fsPromises: fs, path, crypto, storePath: path.join(dir, 'pairing.json'), remoteClientAuthRuntime: clients, refusesClientKind });
  return { dir, clients, pairing };
};

const redeem = (pairing, session, fields) => pairing.redeemPairingSession({ pairingId: session.pairing.id, secret: session.pairing.secret, ...fields });

describe('hub clients', () => {
  it('pairs a hub from a link made for another OpenChamber, and pairing the same hub again replaces its record', async () => {
    const { clients, pairing } = await makeServer();
    const first = await redeem(pairing, await pairing.createPairingSession({ allowedClientKinds: ['hub'], label: 'island' }), { clientKind: 'hub', hubServerId: HUB, clientLabel: 'laptop' });
    expect(first.client).toMatchObject({ clientKind: 'hub', label: 'laptop' });
    const second = await redeem(pairing, await pairing.createPairingSession({ allowedClientKinds: ['hub'], clientName: 'Work laptop' }), { clientKind: 'hub', hubServerId: HUB, clientLabel: 'laptop' });
    expect(second.replacedClientIds).toEqual([first.client.id]);
    expect(await clients.authenticateBearerToken(first.token)).toBeNull();
    expect((await clients.authenticateBearerToken(second.token))?.client).toMatchObject({ clientKind: 'hub', label: 'Work laptop' });
    expect((await clients.listClients()).filter((client) => client.clientKind === 'hub')).toHaveLength(1);
  });

  it('keeps a hub\'s agents off on every way that hub has in, across a new pairing, and never on another device', async () => {
    const { clients, pairing } = await makeServer();
    const pairHub = async () => redeem(pairing, await pairing.createPairingSession({ allowedClientKinds: ['hub'] }), { clientKind: 'hub', hubServerId: HUB });
    const account = await clients.createClient({ label: 'Laptop', clientKind: 'hub', dedupeKey: `hub:${HUB}`, authMethod: 'account-grant', accountId: 'account', proofDeviceId: 'device' });
    const link = await pairHub();
    const phone = await clients.createClient({ label: 'Phone', clientKind: 'mobile' });
    const agentsOff = async (token) => (await clients.authenticateBearerToken(token))?.client.agentsOff;
    let changes = 0;
    const unsubscribe = clients.subscribeAgentsOff(() => { changes += 1; });

    expect([await agentsOff(account.token), await agentsOff(link.token), await agentsOff(phone.token)]).toEqual([false, false, undefined]);
    expect(await clients.setAgentsOff(phone.client.id, true)).toBeNull();
    expect(await clients.hubsWithAgentsOff()).toEqual([]);

    expect(await clients.setAgentsOff(link.client.id, true)).toMatchObject({ id: link.client.id, agentsOff: true });
    expect([await agentsOff(account.token), await agentsOff(link.token), await agentsOff(phone.token)]).toEqual([true, true, undefined]);
    expect(await clients.hubsWithAgentsOff()).toEqual([HUB]);
    const again = await pairHub();
    expect(await agentsOff(again.token)).toBe(true);

    await clients.setAgentsOff(again.client.id, false);
    expect([await agentsOff(account.token), await agentsOff(again.token)]).toEqual([false, false]);
    expect(await clients.hubsWithAgentsOff()).toEqual([]);
    expect(changes).toBe(2);
    unsubscribe();
  });

  it('reads a hub credential as revoked once it is revoked, also when its agents were turned off first', async () => {
    const { clients, pairing } = await makeServer();
    const link = await redeem(pairing, await pairing.createPairingSession({ allowedClientKinds: ['hub'] }), { clientKind: 'hub', hubServerId: HUB });
    const phone = await clients.createClient({ label: 'Phone', clientKind: 'mobile' });
    const standing = async (token) => hubStandingOf(await clients.authenticateBearerToken(token));

    expect([await standing(link.token), await standing(phone.token)]).toEqual(['allowed', 'revoked']);
    await clients.setAgentsOff(link.client.id, true);
    expect(await standing(link.token)).toBe('agents_off');
    await clients.revokeClient(link.client.id);
    expect(await clients.hubsWithAgentsOff()).toEqual([]);
    expect(await standing(link.token)).toBe('revoked');
  });

  it('keeps the same computer’s account access when its pairing link is revoked', async () => {
    const { clients, pairing } = await makeServer();
    const account = await clients.createClient({ label: 'Laptop', clientKind: 'hub', dedupeKey: `hub:${HUB}`, authMethod: 'account-grant', accountId: 'account', proofDeviceId: 'device' });
    const link = await redeem(pairing, await pairing.createPairingSession({ allowedClientKinds: ['hub'], clientName: 'Laptop' }), { clientKind: 'hub', hubServerId: HUB });

    expect(await clients.listClients(true)).toEqual([
      expect.objectContaining({ id: account.client.id, usable: true }),
      expect.objectContaining({ id: link.client.id, usable: true }),
    ]);
    await clients.revokeClient(link.client.id, true);
    expect(await clients.authenticateBearerToken(link.token)).toBeNull();
    expect(await clients.authenticateBearerToken(account.token)).toMatchObject({ clientId: account.client.id });
    expect(await clients.listClients(true)).toEqual([
      expect.objectContaining({ id: account.client.id, usable: true }),
      expect.objectContaining({ id: link.client.id, usable: false }),
    ]);
  });

  it('refuses to exchange a saved window for a revoked paired hub until the hub pairs again', async () => {
    const { dir, clients, pairing } = await makeServer();
    const pairHub = async () => redeem(pairing, await pairing.createPairingSession({ allowedClientKinds: ['hub'] }), { clientKind: 'hub', hubServerId: HUB });
    try {
      const hub = await pairHub();
      const window = await redeem(pairing, await pairing.createPairingSession(), { clientKind: 'desktop' });
      await clients.revokeClient(hub.client.id, true);
      await clients.purgeRevokedClients();

      const restarted = createRemoteClientAuthRuntime({ fsPromises: fs, path, crypto, storePath: path.join(dir, 'clients.json') });
      const app = express();
      registerHubExchangeRoute(app, {
        express,
        remoteClientAuthRuntime: restarted,
        refusesClientKind: () => false,
        uiAuthController: { resolveAuthContext: async (req) => {
          const auth = await restarted.authenticateBearerToken(req.headers.authorization?.slice('Bearer '.length), req);
          return auth ? { type: 'client', clientId: auth.clientId, client: auth.client } : null;
        } },
      });
      const exchange = () => request(app).post('/api/client-auth/clients/hub-exchange')
        .set('authorization', `Bearer ${window.token}`).send({ hubServerId: HUB });
      expect(await restarted.authenticateBearerToken(hub.token)).toBeNull();
      expect(await restarted.authenticateBearerToken(window.token)).toMatchObject({ clientId: window.client.id });
      expect((await exchange().expect(403)).body.code).toBe('account_access_revoked');

      const pairedAgain = await pairHub();
      expect(await restarted.authenticateBearerToken(pairedAgain.token)).toMatchObject({ clientId: pairedAgain.client.id });
      expect((await exchange().expect(403)).body.code).toBe('hub_held_by_another_device');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('refuses a hub on a link made for a phone, and a kind it does not know instead of taking it for a phone', async () => {
    const { pairing } = await makeServer();
    const phoneLink = await pairing.createPairingSession();
    await expect(redeem(pairing, phoneLink, { clientKind: 'hub', hubServerId: HUB })).rejects.toThrow('Invalid or expired pairing session');
    await expect(redeem(pairing, phoneLink, { clientKind: 'tablet' })).rejects.toThrow('Invalid or expired pairing session');
    await expect(redeem(pairing, phoneLink, { clientKind: '' })).rejects.toThrow('Invalid or expired pairing session');
    expect((await redeem(pairing, phoneLink, {})).client.clientKind).toBe('mobile');
  });

  it('keeps a phone from taking over the hub record by naming its dedupe key', async () => {
    const { clients, pairing } = await makeServer();
    const hub = await redeem(pairing, await pairing.createPairingSession({ allowedClientKinds: ['hub'] }), { clientKind: 'hub', hubServerId: HUB });
    await expect(redeem(pairing, await pairing.createPairingSession(), { clientKind: 'mobile', dedupeKey: `hub:${HUB}` })).rejects.toThrow('Invalid or expired pairing session');
    expect(resolveClientCreation({ clientKind: 'desktop', dedupeKey: `hub:${HUB}` }, () => false)).toMatchObject({ ok: false, status: 400 });
    await expect(clients.createClient({ clientKind: 'mobile', dedupeKey: `hub:${HUB}` })).rejects.toThrow();
    await expect(clients.createClient({ clientKind: 'hub', dedupeKey: 'chosen' })).rejects.toThrow();
    expect((await clients.authenticateBearerToken(hub.token))?.client?.id).toBe(hub.client.id);
  });

  it('makes the dedupe key of a hub from its server id on client creation, and needs one', () => {
    expect(resolveClientCreation({ clientKind: 'hub', hubServerId: HUB, dedupeKey: 'chosen' }, () => false)).toEqual({ ok: true, clientKind: 'hub', dedupeKey: `hub:${HUB}` });
    expect(resolveClientCreation({ clientKind: 'hub' }, () => false)).toMatchObject({ ok: false, status: 400 });
    expect(resolveClientCreation({ clientKind: 'hub', hubServerId: HUB }, () => true)).toMatchObject({ ok: false, status: 403 });
  });

  it('refuses hubs and other computers’ desktop windows at pairing, sign-in and every request once the policy turns other machines off, and keeps phones', async () => {
    const open = await makeServer();
    const hub = await redeem(open.pairing, await open.pairing.createPairingSession({ allowedClientKinds: ['hub'] }), { clientKind: 'hub', hubServerId: HUB });
    const window = await redeem(open.pairing, await open.pairing.createPairingSession(), { clientKind: 'desktop' });
    const phone = await redeem(open.pairing, await open.pairing.createPairingSession(), { clientKind: 'mobile' });
    const sameStoreClosed = createRemoteClientAuthRuntime({ fsPromises: fs, path, crypto, storePath: path.join(open.dir, 'clients.json'), refusesClientKind: isMachineClientKind });
    expect(await sameStoreClosed.authenticateBearerToken(hub.token)).toBeNull();
    expect(await sameStoreClosed.authenticateBearerToken(window.token)).toBeNull();
    expect(await sameStoreClosed.authenticateBearerToken(phone.token)).toMatchObject({ clientId: phone.client.id });
    expect((await open.clients.authenticateBearerToken(hub.token))?.client?.id).toBe(hub.client.id);

    const closed = await makeServer({ machinesOff: true });
    await expect(closed.pairing.createPairingSession({ allowedClientKinds: ['hub'] })).rejects.toMatchObject({ statusCode: 403, code: 'enterprise_mode' });
    expect((await closed.pairing.createPairingSession()).pairing.allowedClientKinds).toEqual(['mobile']);
    await expect(redeem(closed.pairing, await closed.pairing.createPairingSession(), { clientKind: 'desktop' })).rejects.toThrow('Invalid or expired pairing session');
    await expect(closed.clients.createClient({ clientKind: 'desktop', dedupeKey: 'desktop:other', authMethod: 'password' })).rejects.toMatchObject({ statusCode: 403, code: 'enterprise_mode' });
    expect(resolveClientCreation({ clientKind: 'desktop' }, isMachineClientKind)).toMatchObject({ ok: false, status: 403, answer: { code: 'enterprise_mode' } });
    expect((await redeem(closed.pairing, await closed.pairing.createPairingSession(), { clientKind: 'mobile' })).client.clientKind).toBe('mobile');
    expect((await closed.clients.createClient({ clientKind: 'desktop-local', dedupeKey: 'desktop-local' })).client.clientKind).toBe('desktop-local');
  });

  it('refuses every phone and other computer, at pairing, sign-in and every request, while the policy leaves devices no way in', async () => {
    const open = await makeServer();
    const phone = await redeem(open.pairing, await open.pairing.createPairingSession(), { clientKind: 'mobile' });
    const hub = await redeem(open.pairing, await open.pairing.createPairingSession({ allowedClientKinds: ['hub'] }), { clientKind: 'hub', hubServerId: HUB });
    const sameStoreClosed = createRemoteClientAuthRuntime({ fsPromises: fs, path, crypto, storePath: path.join(open.dir, 'clients.json'), refusesClientKind: isDeviceClientKind });
    expect(await sameStoreClosed.authenticateBearerToken(phone.token)).toBeNull();
    expect(await sameStoreClosed.authenticateBearerToken(hub.token)).toMatchObject({ clientId: hub.client.id });

    const closed = await makeServer({ devicesOff: true });
    await expect(closed.pairing.createPairingSession()).rejects.toMatchObject({ statusCode: 403, code: 'enterprise_mode' });
    await expect(closed.clients.createClient({ clientKind: 'mobile', authMethod: 'password' })).rejects.toMatchObject({ statusCode: 403, code: 'enterprise_mode' });
    expect((await closed.clients.createClient({ label: 'OpenChamber Desktop SSH', authMethod: 'password' })).client.clientKind).toBeNull();
    expect((await closed.clients.createClient({ clientKind: 'desktop-local', dedupeKey: 'desktop-local' })).client.clientKind).toBe('desktop-local');
  });

  it('binds a hub exchanged by a device to that device: it ends with it and only it may replace it', async () => {
    const { clients } = await makeServer();
    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    const deviceA = await clients.createClient({ clientKind: 'desktop', dedupeKey: 'desktop:a', expiresAt });
    const deviceB = await clients.createClient({ clientKind: 'desktop', dedupeKey: 'desktop:b' });
    const hub = await clients.createClient({ clientKind: 'hub', dedupeKey: `hub:${HUB}`, issuedBy: deviceA.client.id, expiresAt: deviceA.client.expiresAt });
    expect(hub.client.expiresAt).toBe(deviceA.client.expiresAt);

    await expect(clients.createClient({ clientKind: 'hub', dedupeKey: `hub:${HUB}`, issuedBy: deviceB.client.id })).rejects.toMatchObject({ statusCode: 403 });
    expect((await clients.authenticateBearerToken(hub.token))?.client?.id).toBe(hub.client.id);
    const again = await clients.createClient({ clientKind: 'hub', dedupeKey: `hub:${HUB}`, issuedBy: deviceA.client.id, expiresAt });

    await clients.revokeClient(deviceA.client.id);
    expect(await clients.authenticateBearerToken(again.token)).toBeNull();
    expect((await clients.listClients()).find((client) => client.id === again.client.id)?.revokedAt).not.toBeNull();

    const admin = await clients.createClient({ clientKind: 'hub', dedupeKey: `hub:${HUB}` });
    expect((await clients.authenticateBearerToken(admin.token))?.client?.id).toBe(admin.client.id);
  });

  it('lets a desktop that paired again exchange for a new hub: its old hub ends with its old record', async () => {
    const { clients } = await makeServer();
    const first = await clients.createClient({ clientKind: 'desktop', dedupeKey: 'desktop:a' });
    const hub = await clients.createClient({ clientKind: 'hub', dedupeKey: `hub:${HUB}`, issuedBy: first.client.id });
    const repaired = await clients.createClient({ clientKind: 'desktop', dedupeKey: 'desktop:a' });
    expect(await clients.authenticateBearerToken(hub.token)).toBeNull();
    expect((await clients.listClients()).find((client) => client.id === hub.client.id)?.revokedAt).not.toBeNull();
    const relinked = await clients.createClient({ clientKind: 'hub', dedupeKey: `hub:${HUB}`, issuedBy: repaired.client.id });
    expect((await clients.authenticateBearerToken(relinked.token))?.client?.id).toBe(relinked.client.id);
  });
});

