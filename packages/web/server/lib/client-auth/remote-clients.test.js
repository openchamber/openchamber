import { describe, expect, it } from 'bun:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRemoteClientAuthRuntime } from './remote-clients.js';
import { consumeRelayProof, relayProofHeaders } from '../relay/provenance.js';
import { createDesktopLocalClientToken, trustDesktopLocalClientToken } from './desktop-local-token.js';
import { createLiveMembers } from '../openchamber-account/live-members.js';

const issueDesktopLocalClientToken = () => {
  const token = createDesktopLocalClientToken();
  trustDesktopLocalClientToken(token);
  return token;
};

// What the server does with every request before any handler sees it.
const received = (headers) => {
  const req = { headers };
  consumeRelayProof(req);
  return req;
};

const createRuntime = async (options = {}) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-remote-clients-test-'));
  const runtime = createRemoteClientAuthRuntime({
    fsPromises: fs,
    path,
    crypto,
    storePath: path.join(dir, 'remote-clients.json'),
    ...options,
  });
  return { dir, runtime };
};

describe('remote client auth runtime', () => {
  it('creates, authenticates, lists, and revokes client tokens', async () => {
    const { dir, runtime } = await createRuntime();
    try {
      const created = await runtime.createClient({ label: 'Laptop' });
      expect(created.token.startsWith('oc_client_')).toBe(true);
      expect(created.client.label).toBe('Laptop');

      const listed = await runtime.listClients();
      expect(listed).toHaveLength(1);
      expect(listed[0].id).toBe(created.client.id);
      expect('tokenHash' in listed[0]).toBe(false);

      const authenticated = await runtime.authenticateBearerToken(created.token);
      expect(authenticated?.ok).toBe(true);
      expect(authenticated?.clientId).toBe(created.client.id);

      const afterUse = await runtime.listClients();
      expect(typeof afterUse[0].lastUsedAt).toBe('string');

      const revoked = await runtime.revokeClient(created.client.id);
      expect(revoked.revoked).toBe(true);
      expect(await runtime.authenticateBearerToken(created.token)).toBe(null);

      const purged = await runtime.purgeRevokedClients();
      expect(purged.purged).toBe(1);
      expect(await runtime.listClients()).toHaveLength(0);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('rejects expired client tokens', async () => {
    const { dir, runtime } = await createRuntime();
    try {
      const expired = await runtime.createClient({ label: 'Expired', expiresAt: '2000-01-01T00:00:00.000Z' });
      expect(expired.client.expiresAt).toBe('2000-01-01T00:00:00.000Z');
      expect(await runtime.authenticateBearerToken(expired.token)).toBe(null);

      const active = await runtime.createClient({ label: 'Active', expiresAt: '2999-01-01T00:00:00.000Z' });
      const authenticated = await runtime.authenticateBearerToken(active.token);
      expect(authenticated?.ok).toBe(true);
      expect(authenticated?.clientId).toBe(active.client.id);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('keeps one client per dedupe key', async () => {
    const { dir, runtime } = await createRuntime();
    try {
      const first = await runtime.createClient({ label: 'Desktop', clientKind: 'desktop-local', dedupeKey: 'desktop-local' });
      const second = await runtime.createClient({ label: 'Desktop', clientKind: 'desktop-local', dedupeKey: 'desktop-local' });

      expect(await runtime.authenticateBearerToken(first.token)).toBe(null);
      const authenticated = await runtime.authenticateBearerToken(second.token);
      expect(authenticated?.ok).toBe(true);

      const listed = await runtime.listClients();
      expect(listed).toHaveLength(1);
      expect(listed[0].id).toBe(second.client.id);
      expect(listed[0].clientKind).toBe('desktop-local');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('keeps the replaced record label on a dedupe re-mint without an explicit label', async () => {
    const { dir, runtime } = await createRuntime();
    try {
      await runtime.createClient({ label: 'Iryna iPhone', dedupeKey: 'mobile:device-1', fallbackLabel: 'OpenChamber Mobile' });
      const remint = await runtime.createClient({ dedupeKey: 'mobile:device-1', fallbackLabel: 'OpenChamber Mobile' });
      expect(remint.client.label).toBe('Iryna iPhone');

      const renamed = await runtime.createClient({ label: 'Work phone', dedupeKey: 'mobile:device-1', fallbackLabel: 'OpenChamber Mobile' });
      expect(renamed.client.label).toBe('Work phone');

      const fresh = await runtime.createClient({ dedupeKey: 'mobile:device-2', fallbackLabel: 'OpenChamber Mobile' });
      expect(fresh.client.label).toBe('OpenChamber Mobile');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('keeps the account identity of a device and reads older records without one', async () => {
    const { dir, runtime } = await createRuntime();
    try {
      const created = await runtime.createClient({ label: 'Phone', accountId: 'acc_1', accountDeviceId: 'dev_1' });
      expect(created.client).toMatchObject({ accountId: 'acc_1', accountDeviceId: 'dev_1' });
      const plain = await runtime.createClient({ label: 'Laptop' });
      expect(plain.client).toMatchObject({ accountId: null, accountDeviceId: null });

      const storePath = path.join(dir, 'remote-clients.json');
      const store = JSON.parse(await fs.readFile(storePath, 'utf8'));
      delete store.clients[1].accountId;
      delete store.clients[1].accountDeviceId;
      await fs.writeFile(storePath, JSON.stringify(store));

      const listed = await runtime.listClients();
      expect(listed.map(({ accountId, accountDeviceId }) => ({ accountId, accountDeviceId }))).toEqual([
        { accountId: 'acc_1', accountDeviceId: 'dev_1' },
        { accountId: null, accountDeviceId: null },
      ]);
      const authenticated = await runtime.authenticateBearerToken(created.token);
      expect(authenticated?.client).toMatchObject({ accountId: 'acc_1', accountDeviceId: 'dev_1' });
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('lets an account device in only while its account holds this server', async () => {
    let owner = 'acc_1';
    const { dir, runtime } = await createRuntime({ accountAccessHolds: (accountId) => accountId === owner });
    try {
      const phone = await runtime.createClient({ label: 'Phone', accountId: 'acc_1', accountDeviceId: 'dev_1' });
      const paired = await runtime.createClient({ label: 'Laptop' });
      expect((await runtime.authenticateBearerToken(phone.token))?.ok).toBe(true);
      owner = null;
      expect(await runtime.authenticateBearerToken(phone.token)).toBe(null);
      expect((await runtime.authenticateBearerToken(paired.token))?.ok).toBe(true);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('refuses a grant client whose proving device is no longer a member of the machine key chain', async () => {
    const members = createLiveMembers();
    const { dir, runtime } = await createRuntime({ accountAccessHolds: (accountId, deviceId) => members.holds(accountId, deviceId) });
    try {
      const phone = await runtime.createClient({ label: 'Phone', authMethod: 'account-grant', accountId: 'acc_1', accountDeviceId: 'dev_1', proofDeviceId: 'dev_1' });
      const paired = await runtime.createClient({ label: 'Laptop' });
      await members.observe({ members: async () => ({ head: { digest: 'h1' }, devices: [{ id: 'dev_1', revoked: false }] }) }, ['acc_1']);
      expect((await runtime.authenticateBearerToken(phone.token))?.ok).toBe(true);
      await members.observe({ members: async () => ({ head: { digest: 'h2' }, devices: [{ id: 'dev_1', revoked: true }] }) }, ['acc_1']);
      expect(await runtime.authenticateBearerToken(phone.token)).toBe(null);
      expect(await runtime.isClientUsable(phone.client.id)).toBe(false);
      expect((await runtime.authenticateBearerToken(paired.token))?.ok).toBe(true);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('refuses grant clients until the machine has read its key chain, as after a restart while offline', async () => {
    const members = createLiveMembers();
    const { dir, runtime } = await createRuntime({ accountAccessHolds: (accountId, deviceId) => members.holds(accountId, deviceId) });
    try {
      const phone = await runtime.createClient({ label: 'Phone', authMethod: 'account-grant', accountId: 'acc_1', accountDeviceId: 'dev_1', proofDeviceId: 'dev_1' });
      const paired = await runtime.createClient({ label: 'Laptop' });
      await members.observe({ members: async () => null }, ['acc_1']);
      expect(await runtime.authenticateBearerToken(phone.token)).toBe(null);
      expect((await runtime.authenticateBearerToken(paired.token))?.ok).toBe(true);
      await members.observe({ members: async () => ({ head: { digest: 'h1' }, devices: [{ id: 'dev_1', revoked: false }] }) }, ['acc_1']);
      expect((await runtime.authenticateBearerToken(phone.token))?.ok).toBe(true);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('refuses grant clients again when a newer head cannot be read, instead of trusting the old member list', async () => {
    const members = createLiveMembers();
    const { dir, runtime } = await createRuntime({ accountAccessHolds: (accountId, deviceId) => members.holds(accountId, deviceId) });
    try {
      const phone = await runtime.createClient({ label: 'Phone', authMethod: 'account-grant', accountId: 'acc_1', accountDeviceId: 'dev_1', proofDeviceId: 'dev_1' });
      await members.observe({ members: async () => ({ head: { digest: 'h1' }, devices: [{ id: 'dev_1', revoked: false }] }) }, ['acc_1']);
      expect((await runtime.authenticateBearerToken(phone.token))?.ok).toBe(true);
      await members.observe({ members: async () => null }, ['acc_1']);
      expect(await runtime.authenticateBearerToken(phone.token)).toBe(null);
      await members.observe({ members: async () => ({ head: { digest: 'h1' }, devices: [{ id: 'dev_1', revoked: false }] }) }, ['acc_1']);
      expect((await runtime.authenticateBearerToken(phone.token))?.ok).toBe(true);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('counts relay clients from an account grant as no standing relay demand', async () => {
    const { dir, runtime } = await createRuntime({ accountAccessHolds: () => true });
    try {
      const phone = await runtime.createClient({ label: 'Phone', authMethod: 'account-grant', accountId: 'acc_1', accountDeviceId: 'dev_1', usesRelay: true });
      await runtime.authenticateBearerToken(phone.token, received(relayProofHeaders()));
      expect(await runtime.hasActiveRelayClients()).toBe(false);
      await runtime.createClient({ label: 'Paired tablet', usesRelay: true });
      expect(await runtime.hasActiveRelayClients()).toBe(true);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('keeps the token store private on disk', async () => {
    const { dir, runtime } = await createRuntime();
    try {
      await runtime.createClient({ label: 'Laptop' });
      const stat = await fs.stat(path.join(dir, 'remote-clients.json'));
      expect(stat.mode & 0o777).toBe(0o600);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('self-heals usesRelay when a request arrives through the relay tunnel', async () => {
    const { dir, runtime } = await createRuntime();
    try {
      // Pairing-time snapshot said "no relay" (pre-pairing-v2 record, or a QR
      // without a relay candidate).
      const created = await runtime.createClient({ label: 'Phone' });
      expect(created.client.usesRelay).toBe(false);
      expect(await runtime.hasActiveRelayClients()).toBe(false);

      // A request the relay dispatcher stamped is the authoritative proof the
      // device uses the relay.
      const relayReq = received({ 'x-openchamber-relay-connection': 'conn-1', ...relayProofHeaders() });
      const authenticated = await runtime.authenticateBearerToken(created.token, relayReq);
      expect(authenticated?.ok).toBe(true);
      expect(authenticated?.client.usesRelay).toBe(true);
      expect(await runtime.hasActiveRelayClients()).toBe(true);

      // Sticky: a later direct request must not clear relay demand.
      await runtime.authenticateBearerToken(created.token, { headers: {} });
      const listed = await runtime.listClients();
      expect(listed[0].usesRelay).toBe(true);
      expect(listed[0].lastTransport).toBe('direct');
      expect(await runtime.hasActiveRelayClients()).toBe(true);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('keeps a direct-only device direct when it sends the relay headers itself', async () => {
    const { dir, runtime } = await createRuntime();
    try {
      const created = await runtime.createClient({ label: 'Phone', localOnly: true });
      // The LAN case and the same-host proxy case look the same to the server:
      // client-chosen headers, whichever address the connection comes from.
      const forgedRequests = [
        { headers: { 'x-openchamber-relay-connection': 'forged' } },
        { headers: { 'x-openchamber-relay-connection': 'forged', 'x-openchamber-relay-proof': 'guess' } },
        { headers: { 'x-openchamber-relay-connection': 'forged', 'x-openchamber-relay-proof': '' } },
      ];

      for (const forged of forgedRequests) {
        const authenticated = await runtime.authenticateBearerToken(created.token, received(forged.headers));
        expect(authenticated?.ok).toBe(true);
        expect(authenticated?.client.lastTransport).toBe('direct');
        expect(authenticated?.client.usesRelay).toBe(false);
      }
      const listed = await runtime.listClients();
      expect(listed[0].localOnly).toBe(true);
      expect(await runtime.hasActiveRelayClients()).toBe(false);

      const relayed = await runtime.authenticateBearerToken(created.token, received(relayProofHeaders()));
      expect(relayed?.client.lastTransport).toBe('relay');
      expect(relayed?.client.usesRelay).toBe(true);
      expect((await runtime.listClients())[0].localOnly).toBe(false);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('counts an observed relay transport as relay demand even without the pairing flag', async () => {
    const { dir, runtime } = await createRuntime();
    try {
      const created = await runtime.createClient({ label: 'Tablet' });
      // Simulate a store written by a build that tracked lastTransport but not
      // the healed usesRelay flag.
      const storePath = path.join(dir, 'remote-clients.json');
      const store = JSON.parse(await fs.readFile(storePath, 'utf8'));
      store.clients[0].lastTransport = 'relay';
      await fs.writeFile(storePath, JSON.stringify(store));
      expect(created.client.usesRelay).toBe(false);
      expect(await runtime.hasActiveRelayClients()).toBe(true);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('does not resurrect revoked clients after concurrent auth traffic', async () => {
    const { dir, runtime } = await createRuntime();
    try {
      const created = await runtime.createClient({ label: 'Laptop' });
      await Promise.all([
        ...Array.from({ length: 20 }, () => runtime.authenticateBearerToken(created.token)),
        runtime.revokeClient(created.client.id),
      ]);

      expect(await runtime.authenticateBearerToken(created.token)).toBe(null);
      const clients = await runtime.listClients();
      expect(clients).toHaveLength(1);
      expect(typeof clients[0].revokedAt).toBe('string');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe('the desktop window token', () => {
  const fromPeer = (remoteAddress, headers = {}) => {
    const req = { headers, socket: { remoteAddress } };
    consumeRelayProof(req);
    return req;
  };

  it('lets the desktop window in on loopback without a stored device', async () => {
    const { dir, runtime } = await createRuntime();
    try {
      const token = issueDesktopLocalClientToken();
      const result = await runtime.authenticateBearerToken(token, fromPeer('127.0.0.1'));
      expect(result).toMatchObject({ ok: true, clientId: 'desktop-local', client: { id: 'desktop-local', clientKind: 'desktop-local', revokedAt: null } });
      expect((await runtime.authenticateBearerToken(token, fromPeer('::ffff:127.0.0.1'))).ok).toBe(true);
      expect(await runtime.listClients()).toEqual([]);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('refuses the token from another machine, through the relay, after a newer one, or without a request', async () => {
    const { dir, runtime } = await createRuntime();
    try {
      const token = issueDesktopLocalClientToken();
      expect(await runtime.authenticateBearerToken(token, fromPeer('192.168.1.20'))).toBeNull();
      expect(await runtime.authenticateBearerToken(token, fromPeer('127.0.0.1', relayProofHeaders()))).toBeNull();
      expect(await runtime.authenticateBearerToken(token)).toBeNull();
      issueDesktopLocalClientToken();
      expect(await runtime.authenticateBearerToken(token, fromPeer('127.0.0.1'))).toBeNull();
      expect(() => trustDesktopLocalClientToken('oc_client_desktop_short')).toThrow();
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
