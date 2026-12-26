import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { createNodeRegistry } from './registry.js';
import { absorbWindows, createDesktopWindows, readDesktopWindowsSync } from './windows.js';

const relayKey = () => {
  const { publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const { kty, crv, x, y } = publicKey.export({ format: 'jwk' });
  return { kty, crv, x, y };
};

const directHost = { id: 'host-direct', label: 'Studio', url: 'https://studio.example/', apiUrl: 'https://studio.example/', clientToken: 'oc_client_studio', requestHeaders: { 'CF-Access-Client-Id': 'access' } };
const relayHost = (key) => ({ id: 'host-relay', label: 'Phone server', url: 'relay://srv-relay', clientToken: 'oc_client_relay', relay: { relayUrl: 'wss://relay.example/ws', serverId: 'srv-relay', hostEncPubJwk: key } });
const sshHost = { id: 'ssh-1', label: 'build', url: 'http://127.0.0.1:41234/', apiUrl: 'http://127.0.0.1:41234/', clientToken: 'oc_client_ssh' };
const sshInstance = {
  id: 'ssh-1',
  nickname: 'build',
  sshCommand: 'ssh -J jump build',
  sshParsed: { destination: 'build', args: ['-J', 'jump'] },
  connectionTimeoutSec: 60,
  remoteOpenchamber: { mode: 'managed', keepRunning: true, installMethod: 'auto', bindHost: '127.0.0.1', uploadBundleOverSsh: false },
  localForward: { bindHost: '127.0.0.1', preferredLocalPort: 41234 },
  auth: { sshPassword: { enabled: true, store: 'settings', value: 'hunter2' } },
  portForwards: [],
};

const enrollment = (overrides = {}) => ({
  name: 'studio', serverId: 'srv-studio', source: 'desktop', routes: [{ kind: 'direct', url: 'https://studio.example' }],
  clientId: 'hub-client', token: 'oc_client_hub', last: null, ...overrides,
});

const setup = () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-windows-'));
  return { directory, windows: createDesktopWindows({ directory }), registry: createNodeRegistry({ directory }) };
};

describe('machines as the desktop list', () => {
  it('brings saved remote instances of v2.9.0 over once, with every field, and never twice', async () => {
    const { directory, windows, registry } = setup();
    const key = relayKey();
    const saved = { hosts: [directHost, relayHost(key), sshHost], sshInstances: [sshInstance] };
    await windows.importDesktopSettings(saved);
    await windows.importDesktopSettings(saved);

    const { hosts, sshInstances } = readDesktopWindowsSync(directory);
    expect(hosts.map(({ nodeId: _nodeId, ...host }) => host)).toEqual([directHost, { ...relayHost(key), serverId: 'srv-relay' }, sshHost]);
    expect(sshInstances).toEqual([sshInstance]);
    expect(await registry.machines()).toHaveLength(3);
    expect(await registry.list()).toEqual([]);
    expect(fs.readFileSync(path.join(directory, 'nodes.json'), 'utf8')).not.toContain('oc_client_');
    expect(fs.readFileSync(path.join(directory, 'nodes.json'), 'utf8')).not.toContain('hunter2');

    await windows.writeHosts([relayHost(key), sshHost]);
    await windows.importDesktopSettings(saved);
    expect(readDesktopWindowsSync(directory).hosts.map((host) => host.id)).toEqual(['host-relay', 'ssh-1']);
  });

  it('gives a saved window the hub half on the same row, and removing its last window keeps the routes and token until the machine is revoked', async () => {
    const { directory, windows, registry } = setup();
    await windows.writeHosts([directHost]);
    const [pending] = await registry.machines();
    const { node, updated } = await registry.add(enrollment(), { recordId: pending.id });
    expect(updated).toBe(false);
    expect(node).toMatchObject({ id: pending.id, name: 'Studio', serverId: 'srv-studio', windows: [{ hostId: 'host-direct' }] });
    expect(await registry.tokenOf(node.id)).toBe('oc_client_hub');
    expect(readDesktopWindowsSync(directory).hosts[0]).toMatchObject({ nodeId: node.id, serverId: 'srv-studio', clientToken: 'oc_client_studio' });

    expect(await windows.writeHosts([])).toEqual([node.id]);
    expect(await registry.list()).toEqual([]);
    const [pendingRemoval] = await registry.machines();
    expect(pendingRemoval).toMatchObject({ id: node.id, removal: 'pending', routes: [{ kind: 'direct', url: 'https://studio.example' }] });
    expect(pendingRemoval.windows).toBeUndefined();
    expect(await registry.tokenOf(node.id)).toBe('oc_client_hub');
    expect(readDesktopWindowsSync(directory).hosts).toEqual([]);
  });

  it('joins a window and a machine the hub already had into one row under the hub\'s id', async () => {
    const { directory, windows, registry } = setup();
    const { node: hubOnly } = await registry.add(enrollment({ routes: [{ kind: 'ssh', destination: 'studio', port: 3000 }] }));
    await windows.writeHosts([directHost]);
    const pending = (await registry.machines()).find((entry) => entry.windows);
    await registry.add(enrollment({ clientId: 'hub-client-2', token: 'oc_client_hub_2' }), { recordId: pending.id });

    const machines = await registry.machines();
    expect(machines).toHaveLength(1);
    expect(machines[0]).toMatchObject({ id: hubOnly.id, clientId: 'hub-client-2', windows: [{ hostId: 'host-direct' }] });
    expect(machines[0].routes.map((route) => route.kind)).toEqual(['direct', 'ssh']);
    expect(readDesktopWindowsSync(directory).hosts).toMatchObject([{ id: 'host-direct', nodeId: hubOnly.id, clientToken: 'oc_client_studio' }]);
  });

  it('removes a machine with both halves', async () => {
    const { directory, windows, registry } = setup();
    await windows.writeHosts([directHost]);
    const [pending] = await registry.machines();
    await registry.add(enrollment(), { recordId: pending.id });
    expect(await registry.remove(pending.id)).toBe(true);
    expect(await registry.machines()).toEqual([]);
    expect(readDesktopWindowsSync(directory).hosts).toEqual([]);
    expect(await registry.tokenOf(pending.id)).toBeNull();
  });

  it('keeps every way to the same server when linking joins them: a direct entry and an SSH entry stay with their tokens and SSH settings', async () => {
    const { directory, windows, registry } = setup();
    await windows.importDesktopSettings({ hosts: [directHost, sshHost], sshInstances: [sshInstance] });
    const [direct, ssh] = await registry.machines();
    await registry.add(enrollment(), { recordId: direct.id });
    await registry.add(enrollment({ routes: [{ kind: 'forward', hostId: 'ssh-1' }] }), { recordId: ssh.id });

    const machines = await registry.machines();
    expect(machines).toHaveLength(1);
    expect(machines[0].windows.map((window) => window.hostId)).toEqual(['host-direct', 'ssh-1']);
    const read = readDesktopWindowsSync(directory);
    expect(read.hosts).toMatchObject([{ id: 'host-direct', nodeId: direct.id, clientToken: 'oc_client_studio' }, { id: 'ssh-1', nodeId: direct.id, clientToken: 'oc_client_ssh' }]);
    expect(read.sshInstances).toEqual([sshInstance]);
  });

  it('removes only the address window of a machine that also has an SSH window, keeping the SSH credentials and hub half', async () => {
    const { directory, windows, registry } = setup();
    await windows.importDesktopSettings({ hosts: [directHost, sshHost], sshInstances: [sshInstance] });
    const [direct, ssh] = await registry.machines();
    await registry.add(enrollment(), { recordId: direct.id });
    await registry.add(enrollment({ routes: [{ kind: 'forward', hostId: 'ssh-1' }] }), { recordId: ssh.id });
    const [machine] = await registry.machines();
    expect(machine.windows.map((window) => window.hostId)).toEqual(['host-direct', 'ssh-1']);

    const keptHosts = readDesktopWindowsSync(directory).hosts.filter((host) => host.id !== 'host-direct');
    expect(await windows.writeHosts(keptHosts)).toEqual([]);

    const read = readDesktopWindowsSync(directory);
    expect(read.hosts.map((host) => host.id)).toEqual(['ssh-1']);
    expect(read.hosts[0]).toMatchObject({ nodeId: machine.id, serverId: 'srv-studio', clientToken: 'oc_client_ssh' });
    expect(read.sshInstances).toEqual([sshInstance]);
    expect(await registry.machines()).toHaveLength(1);
    const [remaining] = await registry.machines();
    expect(remaining).toMatchObject({ id: machine.id, serverId: 'srv-studio' });
    expect(remaining.removal).toBeUndefined();
    expect(remaining.windows.map((window) => window.hostId)).toEqual(['ssh-1']);
    expect(await registry.tokenOf(machine.id)).toBe('oc_client_hub');
  });

  it('keeps an SSH machine when the address list it is saved with does not know it yet', async () => {
    const { directory, windows } = setup();
    await windows.setSshInstances([sshInstance]);
    await windows.writeHosts([directHost]);
    expect(readDesktopWindowsSync(directory).sshInstances).toEqual([sshInstance]);
    expect(readDesktopWindowsSync(directory).hosts.map((host) => host.id).sort()).toEqual(['host-direct', 'ssh-1']);
  });

  it('imports a long address the old list accepted, and leaves out only an entry that cannot be saved', async () => {
    const { directory, windows } = setup();
    const long = { ...directHost, id: 'host-long', url: `https://long.example/${'a'.repeat(2_500)}`, apiUrl: undefined };
    await windows.importDesktopSettings({ hosts: [long, { ...directHost, id: '' }, relayHost(relayKey())], sshInstances: [] });
    expect(readDesktopWindowsSync(directory).hosts.map((host) => host.id)).toEqual(['host-long', 'host-relay']);
  });

  it('moves the hub to the edited address and headers of a linked machine', async () => {
    const { windows, registry } = setup();
    await windows.writeHosts([directHost]);
    const [pending] = await registry.machines();
    await registry.add(enrollment({ routes: [{ kind: 'direct', url: 'https://studio.example', headers: { 'CF-Access-Client-Id': 'access' } }] }), { recordId: pending.id });

    await windows.writeHosts([{ ...directHost, url: 'https://studio2.example/', apiUrl: 'https://studio2.example/', requestHeaders: { 'CF-Access-Client-Id': 'new' } }]);
    expect((await registry.list())[0].routes).toEqual([{ kind: 'direct', url: 'https://studio2.example', headers: { 'CF-Access-Client-Id': 'new' } }]);
  });

  it('moves a window that reaches a machine the hub holds into that machine, keeping its hub login', async () => {
    const { directory, windows, registry } = setup();
    const { node: held } = await registry.add(enrollment({ source: 'pairing' }));
    await windows.setSshInstances([sshInstance]);
    const alias = (await registry.machines()).find((entry) => entry.id !== held.id);
    await registry.mutate((state) => {
      absorbWindows(state, alias.id, held.id);
      return { state, result: undefined };
    });
    const machines = await registry.machines();
    expect(machines).toHaveLength(1);
    expect(machines[0]).toMatchObject({ id: held.id, clientId: 'hub-client', windows: [{ hostId: 'ssh-1' }] });
    expect(machines[0].routes).toContainEqual({ kind: 'forward', hostId: 'ssh-1' });
    expect(await registry.tokenOf(held.id)).toBe('oc_client_hub');
    expect(readDesktopWindowsSync(directory).sshInstances).toEqual([sshInstance]);
  });

  it('a window signed in again on a reinstalled server follows that server', async () => {
    const { directory, windows } = setup();
    const host = { ...directHost, serverId: 'old' };
    const saved = () => readDesktopWindowsSync(directory).hosts.map(({ id, serverId, clientToken }) => [id, serverId, clientToken]);
    await windows.writeHosts([host]);
    await windows.writeHosts([{ ...host, serverId: 'new' }]);
    expect(saved()).toEqual([['host-direct', 'old', 'oc_client_studio']]);
    await windows.writeHosts([{ ...host, serverId: 'new', clientToken: 'fresh' }]);
    expect(saved()).toEqual([['host-direct', 'new', 'fresh']]);

    await windows.setSshInstances([sshInstance]);
    await windows.writeHosts([{ ...sshHost, serverId: 'box' }]);
    await windows.updateSshHostRuntime('ssh-1', 'build', sshHost.url, 'second', 'box-again');
    expect(saved()).toContainEqual(['ssh-1', 'box-again', 'second']);
  });

  it('leaves the hub credential of the old server with the old record', async () => {
    const { directory, windows, registry } = setup();
    await windows.writeHosts([{ ...directHost, serverId: 'srv-studio' }]);
    const [{ nodeId }] = readDesktopWindowsSync(directory).hosts;
    await registry.add(enrollment({ routes: [{ kind: 'direct', url: 'https://studio.example', headers: directHost.requestHeaders }] }), { recordId: nodeId });
    await windows.writeHosts([{ ...directHost, serverId: 'new', clientToken: 'fresh' }]);
    const [host] = readDesktopWindowsSync(directory).hosts;
    expect(host).toMatchObject({ serverId: 'new', clientToken: 'fresh', requestHeaders: directHost.requestHeaders });
    expect(host.nodeId).not.toBe(nodeId);
    const machines = await registry.machines();
    expect(machines.map(({ id, serverId, clientId, routes }) => [id === nodeId, serverId, clientId, routes.length])).toEqual(expect.arrayContaining([[true, 'srv-studio', 'hub-client', 0], [false, 'new', '', 0]]));
  });
});
