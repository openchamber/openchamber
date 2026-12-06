import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRemoteClientAuthRuntime } from './remote-clients.js';
import { createClientConnections, rememberRequestAccount, rememberRequestClient, trackRequestClientConnection } from './client-connections.js';
import { createClientRevoker } from './client-revoker.js';
import { createLiveMembers } from '../openchamber-account/live-members.js';
import { endRemovedMembers } from '../openchamber-account/server.js';

const setup = async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-client-revoker-test-'));
  const remoteClients = createRemoteClientAuthRuntime({
    fsPromises: fs,
    path,
    crypto,
    storePath: path.join(dir, 'remote-clients.json'),
  });
  const connections = createClientConnections();
  const removeClientPushDevices = vi.fn(async () => {});
  const reconcileRelay = vi.fn(async () => {});
  const revoker = createClientRevoker({
    remoteClients,
    removeClientPushDevices,
    reconcileRelay,
    closeClientConnections: connections.closeClient,
  });
  return { dir, remoteClients, connections, removeClientPushDevices, reconcileRelay, revoker };
};

describe('client revoker', () => {
  it('revokes the account devices the account no longer lists, and only those', async () => {
    const { dir, remoteClients, connections, removeClientPushDevices, reconcileRelay, revoker } = await setup();
    try {
      const kept = await remoteClients.createClient({ label: 'Phone', accountId: 'acc_1', accountDeviceId: 'dev_live' });
      const removed = await remoteClients.createClient({ label: 'Tablet', accountId: 'acc_1', accountDeviceId: 'dev_gone' });
      const otherAccount = await remoteClients.createClient({ label: 'Other', accountId: 'acc_2', accountDeviceId: 'dev_gone' });
      const paired = await remoteClients.createClient({ label: 'Paired' });

      const removedStream = { close: vi.fn() };
      const keptStream = { close: vi.fn() };
      const request = {};
      rememberRequestClient(request, `client:${removed.client.id}`);
      trackRequestClientConnection(request, removedStream.close, connections);
      connections.track(kept.client.id, keptStream.close);

      const revokedIds = await revoker.revokeAccountClients({ accountId: 'acc_1', liveDeviceIds: ['dev_live'] });

      expect(revokedIds).toEqual([removed.client.id]);
      expect(removedStream.close).toHaveBeenCalledTimes(1);
      expect(keptStream.close).not.toHaveBeenCalled();
      expect(removeClientPushDevices).toHaveBeenCalledWith([removed.client.id]);
      expect(reconcileRelay).toHaveBeenCalled();
      expect(await remoteClients.authenticateBearerToken(removed.token)).toBeNull();
      for (const { token } of [kept, otherAccount, paired]) {
        expect((await remoteClients.authenticateBearerToken(token))?.ok).toBe(true);
      }

      removeClientPushDevices.mockClear();
      expect(await revoker.revokeAccountClients({ accountId: 'acc_1', liveDeviceIds: ['dev_live'] })).toEqual([]);
      expect(removeClientPushDevices).not.toHaveBeenCalled();
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('revokes every device of a signed-out account and answers a revocation even when push cleanup fails', async () => {
    const { dir, remoteClients, removeClientPushDevices, revoker } = await setup();
    try {
      const phone = await remoteClients.createClient({ label: 'Phone', accountId: 'acc_1', accountDeviceId: 'dev_1' });
      const tablet = await remoteClients.createClient({ label: 'Tablet', accountId: 'acc_1', accountDeviceId: 'dev_2' });
      const paired = await remoteClients.createClient({ label: 'Paired' });
      removeClientPushDevices.mockRejectedValueOnce(new Error('disk full'));

      const revokedIds = await revoker.revokeAllAccountClients('acc_1');

      expect(revokedIds.sort()).toEqual([phone.client.id, tablet.client.id].sort());
      expect((await remoteClients.authenticateBearerToken(paired.token))?.ok).toBe(true);
      expect(await revoker.revokeAllAccountClients('')).toEqual([]);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('revokes account-grant clients minted before the device proof, and keeps proven and paired ones', async () => {
    const { dir, remoteClients, revoker } = await setup();
    try {
      const unproven = await remoteClients.createClient({ label: 'Old phone', authMethod: 'account-grant', accountId: 'acc_1', accountDeviceId: 'dev_1' });
      const proven = await remoteClients.createClient({ label: 'Phone', authMethod: 'account-grant', accountId: 'acc_1', accountDeviceId: 'dev_2', proofDeviceId: 'dev_2' });
      const paired = await remoteClients.createClient({ label: 'Paired', authMethod: 'pairing' });

      expect(await revoker.revokeUnprovenAccountClients()).toEqual([unproven.client.id]);
      expect(await remoteClients.authenticateBearerToken(unproven.token)).toBeNull();
      for (const { token } of [proven, paired]) expect((await remoteClients.authenticateBearerToken(token))?.ok).toBe(true);
      expect(await revoker.revokeUnprovenAccountClients()).toEqual([]);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('revokes the clients of devices removed from the machine key chain and closes their streams', async () => {
    const { dir, remoteClients, connections, revoker } = await setup();
    try {
      const kept = await remoteClients.createClient({ label: 'Phone', authMethod: 'account-grant', accountId: 'acc_1', accountDeviceId: 'dev_1', proofDeviceId: 'dev_1' });
      const removed = await remoteClients.createClient({ label: 'Tablet', authMethod: 'account-grant', accountId: 'acc_1', accountDeviceId: 'dev_2', proofDeviceId: 'dev_2' });
      const otherAccount = await remoteClients.createClient({ label: 'Other', authMethod: 'account-grant', accountId: 'acc_2', accountDeviceId: 'dev_2', proofDeviceId: 'dev_2' });
      const paired = await remoteClients.createClient({ label: 'Paired' });
      const removedStream = vi.fn();
      const browserStream = vi.fn();
      const keptBrowserStream = vi.fn();
      const request = {};
      rememberRequestClient(request, `client:${removed.client.id}`);
      trackRequestClientConnection(request, removedStream, connections);
      for (const [browserDeviceId, close] of [['browser_gone', browserStream], ['browser_live', keptBrowserStream]]) {
        const browserRequest = {};
        rememberRequestAccount(browserRequest, { accountId: 'acc_1', accessEpoch: 1, browserDeviceId });
        trackRequestClientConnection(browserRequest, close, connections);
      }
      const head = { digest: 'h1', devices: [{ id: 'dev_1', revoked: false }, { id: 'dev_2', revoked: false }, { id: 'browser_gone', revoked: false }, { id: 'browser_live', revoked: false }] };
      const keys = { members: async () => ({ head: { digest: head.digest }, devices: head.devices }) };
      const members = createLiveMembers();
      members.onChange(endRemovedMembers({ clientRevoker: revoker, connections }));
      await members.observe(keys, ['acc_1']);
      expect((await remoteClients.authenticateBearerToken(removed.token))?.ok).toBe(true);

      head.digest = 'h2';
      head.devices = head.devices.map((device) => ({ ...device, revoked: device.id === 'dev_2' || device.id === 'browser_gone' }));
      await members.observe(keys, ['acc_1']);

      await vi.waitFor(async () => expect(await remoteClients.authenticateBearerToken(removed.token)).toBeNull());
      expect(removedStream).toHaveBeenCalledTimes(1);
      expect(browserStream).toHaveBeenCalledTimes(1);
      expect(keptBrowserStream).not.toHaveBeenCalled();
      for (const { token } of [kept, otherAccount, paired]) expect((await remoteClients.authenticateBearerToken(token))?.ok).toBe(true);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe('client connections', () => {
  it('closes only the connections of the closed client, once, and forgets untracked ones', () => {
    const connections = createClientConnections();
    const first = vi.fn();
    const second = vi.fn();
    const finished = vi.fn();
    const other = vi.fn();
    connections.track('client-1', first);
    connections.track('client-1', second);
    const untrack = connections.track('client-1', finished);
    connections.track('client-2', other);
    untrack();

    expect(connections.closeClient('client-1')).toBe(2);
    expect(connections.closeClient('client-1')).toBe(0);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
    expect(finished).not.toHaveBeenCalled();
    expect(other).not.toHaveBeenCalled();
  });

  it('does not track a request authenticated by a browser session', () => {
    const connections = createClientConnections();
    const close = vi.fn();
    const request = {};
    rememberRequestClient(request, 'random-session-token');
    trackRequestClientConnection(request, close, connections);
    trackRequestClientConnection({}, close, connections);
    expect(connections.closeClient('random-session-token')).toBe(0);
    expect(close).not.toHaveBeenCalled();
  });
});
