import { afterEach, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createNodeRegistry } from '../host-shared/lib/nodes/registry.js';

import { createDesktopMachines } from './desktop-machines.mjs';
import { ElectronSshManager } from './ssh-manager.mjs';

const directories = [];
afterEach(() => {
  for (const directory of directories.splice(0)) fs.rmSync(directory, { recursive: true, force: true });
});

const relayKey = { kty: 'EC', crv: 'P-256', x: 'f83OJ3D2xF1Bg8vub9tLe1gHMzV76e8Tus9uPHvRVEU', y: 'x_FEzRu9m36HLN_tue659LNpXW6pCyStikYjKIWI5a0' };

const v290Settings = {
  desktopDefaultHostId: 'host-relay',
  desktopHosts: [
    { id: 'host-direct', label: 'Studio', url: 'https://studio.example/', apiUrl: 'https://studio.example/', clientToken: 'oc_client_studio', requestHeaders: { 'CF-Access-Client-Id': 'access' } },
    { id: 'host-relay', label: 'Home', url: 'relay://srv-home', clientToken: 'oc_client_home', relay: { relayUrl: 'wss://relay.example/ws', serverId: 'srv-home', hostEncPubJwk: relayKey } },
    { id: 'ssh-1', label: 'build', url: 'http://127.0.0.1:41234/', apiUrl: 'http://127.0.0.1:41234/', clientToken: 'oc_client_ssh' },
  ],
  desktopSshInstances: [{
    id: 'ssh-1',
    nickname: 'build',
    sshCommand: 'ssh -J jump build',
    auth: { sshPassword: { enabled: true, store: 'settings', value: 'hunter2' } },
    localForward: { bindHost: '127.0.0.1', preferredLocalPort: 41234 },
  }],
};

const profile = () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-desktop-machines-'));
  directories.push(directory);
  const settingsFilePath = path.join(directory, 'settings.json');
  fs.writeFileSync(settingsFilePath, JSON.stringify(v290Settings));
  const manager = new ElectronSshManager({ settingsFilePath, appVersion: '0.0.0-test', emit: () => undefined });
  const machines = createDesktopMachines({ settingsFilePath, sanitizeSshInstance: (instance) => manager.sanitizeInstance(instance) });
  return { settingsFilePath, machines, manager: new ElectronSshManager({ settingsFilePath, appVersion: '0.0.0-test', emit: () => undefined, store: machines.sshStore }) };
};

test('a v2.9.0 profile keeps its remote instances as machines, and settings.json stays the copy an older build reads', async () => {
  const { settingsFilePath, machines, manager } = profile();
  const before = fs.readFileSync(settingsFilePath, 'utf8');

  await machines.importFromSettings(JSON.parse(before));
  await machines.importFromSettings(JSON.parse(before));

  expect(machines.readHosts().map(({ nodeId: _nodeId, serverId: _serverId, ...host }) => host)).toEqual(v290Settings.desktopHosts);
  expect(machines.readHosts()[1].serverId).toBe('srv-home');
  expect(manager.readInstances().instances).toMatchObject([{ id: 'ssh-1', nickname: 'build', sshParsed: { destination: 'build', args: ['-J', 'jump'] }, auth: { sshPassword: { value: 'hunter2' } } }]);

  await machines.writeHosts(machines.readHosts().filter((host) => host.id !== 'host-direct'));
  await manager.updateHostRuntime('ssh-1', 'build', 'http://127.0.0.1:41999/', 'oc_client_ssh2');
  await machines.importFromSettings(JSON.parse(before));

  expect(machines.readHosts().map((host) => host.id)).toEqual(['host-relay', 'ssh-1']);
  expect(machines.readHosts()[1]).toMatchObject({ url: 'http://127.0.0.1:41999/', clientToken: 'oc_client_ssh2' });
  expect(fs.readFileSync(settingsFilePath, 'utf8')).toBe(before);
});

test('existing and newly paired computers appear before desktop sign-in and keep their hub identity afterwards', async () => {
  const { settingsFilePath, machines } = profile();
  const registry = createNodeRegistry({ directory: path.join(path.dirname(settingsFilePath), 'nodes') });
  const relay = v290Settings.desktopHosts[1];
  const { node } = await registry.add({ name: 'My machine', source: 'pairing', serverId: 'srv-home',
    routes: [{ kind: 'relay', ...relay.relay }], clientId: 'hub-client', token: 'oc_client_hub', last: null });
  const restarted = createDesktopMachines({ settingsFilePath });
  const expected = [{ id: node.id, serverId: node.serverId, name: node.name, addresses: [] }];
  expect(machines.readWindowChoices()).toEqual({ hosts: [], unpairedWindows: expected });
  expect(restarted.readWindowChoices().unpairedWindows).toEqual(expected);
  await machines.writeHosts([v290Settings.desktopHosts[0]]);
  const entry = { ...relay, nodeId: node.id, serverId: node.serverId };
  await expect(restarted.attachWindow({ ...entry, serverId: 'other' })).rejects.toThrow();
  await expect(restarted.attachWindow({ ...entry, relay: { ...relay.relay, serverId: 'other' } })).rejects.toThrow();
  await restarted.attachWindow(entry);
  await expect(machines.attachWindow({ ...entry, id: 'duplicate' })).rejects.toThrow();
  expect(machines.readWindowChoices().unpairedWindows).toEqual([]);
  expect(machines.readHosts()).toHaveLength(2);
  expect(machines.readHosts().find((host) => host.id === relay.id)).toMatchObject({ nodeId: node.id, label: node.name, clientToken: relay.clientToken });
  expect(await registry.tokenOf(node.id)).toBe('oc_client_hub');
  expect(await registry.list()).toMatchObject([{ id: node.id, name: node.name, clientId: node.clientId, agents: node.agents, source: node.source }]);
  await machines.writeHosts([]);
  expect(restarted.readWindowChoices().unpairedWindows).toEqual([]);
  await expect(restarted.attachWindow(entry)).rejects.toThrow();
});

test('an SSH machine follows the server that issued its token, whoever answers at the port afterwards', async () => {
  const { machines, manager } = profile();
  await machines.importFromSettings(v290Settings);
  await machines.writeHosts(machines.readHosts().map((host) => (host.id === 'ssh-1' ? { ...host, serverId: 'box' } : host)));

  await manager.updateHostRuntime('ssh-1', 'build', 'http://127.0.0.1:41999/', 'oc_client_new', 'box-again');

  expect(machines.readHosts().find((host) => host.id === 'ssh-1')).toMatchObject({ clientToken: 'oc_client_new', serverId: 'box-again' });

  await manager.updateHostRuntime('ssh-1', 'build', 'http://127.0.0.1:41999/', 'oc_client_newer', { toString: 1, valueOf: 1 });

  expect(machines.readHosts().find((host) => host.id === 'ssh-1')).toMatchObject({ clientToken: 'oc_client_newer', serverId: 'box-again' });
});

test('removing an SSH machine sends a window that started on it back to this computer', async () => {
  const { settingsFilePath, machines, manager } = profile();
  await machines.importFromSettings(v290Settings);
  fs.writeFileSync(settingsFilePath, JSON.stringify({ ...v290Settings, desktopDefaultHostId: 'ssh-1' }));

  await manager.setInstances({ instances: [] });

  expect(machines.readHosts().map((host) => host.id)).toEqual(['host-direct', 'host-relay']);
  expect(JSON.parse(fs.readFileSync(settingsFilePath, 'utf8')).desktopDefaultHostId).toBe('local');
});

test('asks the running hub to link imported windows after they are saved', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-desktop-machines-'));
  directories.push(directory);
  const settingsFilePath = path.join(directory, 'settings.json');
  const linkRequests = [];
  const machines = createDesktopMachines({
    settingsFilePath,
    sanitizeSshInstance: (instance) => instance,
    onWindowsChanged: () => linkRequests.push(machines.readHosts().map(({ id }) => id)),
  });

  await machines.importFromSettings({});
  expect(linkRequests).toEqual([]);
  await machines.importFromSettings({ desktopHosts: [v290Settings.desktopHosts[0]] });
  expect(linkRequests).toEqual([['host-direct']]);
});

test('removing a machine from the window list removes the whole machine, its hub half included', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-desktop-machines-'));
  directories.push(directory);
  const settingsFilePath = path.join(directory, 'settings.json');
  const removed = [];
  const machines = createDesktopMachines({ settingsFilePath, sanitizeSshInstance: (instance) => instance, onMachinesRemoved: (ids) => removed.push(...ids) });
  await machines.writeHosts(v290Settings.desktopHosts.slice(0, 2));
  const registry = createNodeRegistry({ directory: path.join(directory, 'nodes') });
  const studio = machines.readHosts()[0];
  await registry.add({ name: 'Studio', serverId: 'srv-studio', source: 'desktop', routes: [], clientId: 'hub', token: 'oc_client_hub', last: null }, { recordId: studio.nodeId });

  await machines.writeHosts(machines.readHosts().filter((host) => host.id !== 'host-relay'));
  expect(removed).toEqual([]);
  await machines.writeHosts([]);
  expect(removed).toEqual([studio.nodeId]);
});

test('the hub reuses only a ready SSH forward and never starts the SSH connection itself', () => {
  const manager = new ElectronSshManager({ settingsFilePath: path.join(os.tmpdir(), 'unused-settings.json'), appVersion: '0.0.0-test', emit: () => undefined, store: { readInstances: () => [{ id: 'ssh-1', sshCommand: 'ssh build' }] } });
  manager.connect = () => { throw new Error('the hub must not connect'); };
  expect(manager.readyForwardPort('ssh-1')).toBeNull();
  manager.setStatus('ssh-1', 'ready', null, 'http://127.0.0.1:41234', 41234);
  expect(manager.readyForwardPort('ssh-1')).toBe(41234);
});

test('asks the hub to link a machine once its SSH forward is ready, not when its address is saved', () => {
  const ready = [];
  const manager = new ElectronSshManager({ settingsFilePath: path.join(os.tmpdir(), 'unused-settings.json'), appVersion: '0.0.0-test', emit: () => undefined, store: { readInstances: () => [] }, onForwardReady: (id) => ready.push(id) });
  manager.setStatus('ssh-1', 'server_starting');
  expect(ready).toEqual([]);
  manager.setStatus('ssh-1', 'ready', null, 'http://127.0.0.1:41234', 41234);
  manager.setStatus('ssh-1', 'ready', null, 'http://127.0.0.1:41234', 41234);
  expect(ready).toEqual(['ssh-1']);
});


test('a changed SSH address leaves the other ways to the same machine and its hub access alone', async () => {
  const { settingsFilePath, machines, manager } = profile();
  const registry = createNodeRegistry({ directory: path.join(path.dirname(settingsFilePath), 'nodes') });
  const instance = (sshCommand) => ({ id: 'ssh-1', nickname: 'box', sshCommand, auth: { openchamberPassword: { enabled: true, store: 'settings', value: 'invented' } } });
  await machines.writeHosts([
    { id: 'direct', label: 'box', url: 'https://box.example/', serverId: 'srv-box', clientToken: 'token-direct' },
    { id: 'other', label: 'other', url: 'https://other.example/', serverId: 'srv-other', clientToken: 'token-other' },
  ]);
  await manager.setInstances({ instances: [instance('ssh box')] });
  await manager.updateHostRuntime('ssh-1', 'box', 'http://127.0.0.1:1', 'token-ssh', 'srv-box');
  const before = machines.readHosts();
  const nodeId = before.find((host) => host.id === 'direct').nodeId;
  expect(before.find((host) => host.id === 'ssh-1')).toMatchObject({ nodeId, serverId: 'srv-box', clientToken: 'token-ssh' });
  await registry.add({
    name: 'box', serverId: 'srv-box', source: 'desktop', routes: [{ kind: 'direct', url: 'https://box.example' }, { kind: 'forward', hostId: 'ssh-1' }],
    clientId: 'hub-client', token: 'oc_client_hub', last: null,
  }, { recordId: nodeId });

  await manager.setInstances({ instances: [{ ...instance('ssh box'), localForward: { preferredLocalPort: 45_555 }, nickname: 'renamed' }] });
  expect(machines.readHosts().find((host) => host.id === 'ssh-1')).toMatchObject({ serverId: 'srv-box', clientToken: 'token-ssh' });

  await manager.setInstances({ instances: [instance('ssh elsewhere')] });
  const after = machines.readHosts();
  expect(after.map((host) => host.id)).toEqual(['direct', 'ssh-1', 'other']);
  const moved = after.find((host) => host.id === 'ssh-1');
  expect([moved.serverId, moved.clientToken]).toEqual([undefined, undefined]);
  expect(after.find((host) => host.id === 'direct')).toMatchObject({ nodeId, serverId: 'srv-box', clientToken: 'token-direct' });
  expect(await registry.tokenOf(nodeId)).toBe('oc_client_hub');
  const [linked] = await registry.list();
  expect(linked.routes.map((route) => route.kind)).toEqual(['direct']);
  expect(manager.readInstances().instances[0].auth.openchamberPassword.value).toBe('invented');
});
