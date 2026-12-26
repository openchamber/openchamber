import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

import { generateEcdhPair, generateEcdsaPair, signDirectRoute, softwareDeviceKeys, toBase64Url } from '@openchamber/account-core';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { createAccountMachines } from './account-machines.js';

const KEYSPACE = 'acct:account-1';
const INCARNATION = 'inc_1';
const DEVICE_IDS = ['device-a', 'device-b', 'phone', 'browser', 'self'];

let machineKeys;
let members;
beforeAll(async () => {
  machineKeys = await softwareDeviceKeys(await generateEcdhPair(false), await generateEcdsaPair(false));
  members = {
    deviceId: 'this-device',
    keyspace: KEYSPACE,
    incarnation: INCARNATION,
    devices: DEVICE_IDS.map((id) => ({ id, kind: 'desktop', encPub: toBase64Url(machineKeys.encPublicKey), signPub: toBase64Url(machineKeys.signPublicKey), revoked: false })),
  };
});

const signedRoute = async (machine, url, signedUrl = url) => {
  const sig = await signDirectRoute((message) => machineKeys.sign(message), {
    keyspace: KEYSPACE, incarnation: INCARNATION, instanceId: machine.instanceId, machineDeviceId: machine.id, url: signedUrl,
  });
  return { kind: 'direct', url, sig };
};

const machine = async (overrides = {}, signedUrl) => {
  const base = {
    id: 'device-a',
    instanceId: 'instance-a',
    serverId: 'server-a',
    name: 'island',
    surface: 'desktop',
    online: true,
    current: false,
    ...overrides,
  };
  return { ...base, routes: [await signedRoute(base, 'https://island.example', signedUrl)] };
};

const accountNode = (overrides = {}) => ({ id: 'node-a', serverId: 'server-a', source: 'account', ...overrides });

const dirs = [];
afterEach(async () => {
  for (const dir of dirs.splice(0)) await fs.rm(dir, { recursive: true, force: true });
});

const freshDir = async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'account-machines-'));
  dirs.push(dir);
  return dir;
};

const setup = async ({ machines, nodes = [], reach = {}, dataDir, addNode, connectGrant, clock, autoConnect = true } = {}) => {
  const listed = machines ?? [await machine()];
  const state = { nodes, added: [], warnings: [], grants: 0, time: 1_000_000 };
  const hub = {
    dataDir: dataDir ?? await freshDir(),
    knownNodes: async () => state.nodes,
    liveOfNode: (id) => ({ reach: reach[id] ?? 'ok' }),
    addNode: async (request) => {
      state.added.push(request);
      if (addNode) return addNode(request, state);
      state.nodes = [...state.nodes, accountNode({ id: `node-${request.serverId}`, serverId: request.serverId })];
      return { id: `node-${request.serverId}` };
    },
  };
  const account = () => ({
    lease: () => ({ accountId: 'account-1' }),
    machines: async () => listed,
    connectGrant: connectGrant ?? (async () => {
      state.grants += 1;
      throw new Error('connectGrant should not be called');
    }),
    wake: async () => 'woken',
  });
  const keys = () => ({ members: async () => members, sign: (accountId, message) => machineKeys.sign(message), status: () => [] });
  const access = createAccountMachines({
    hub, account, keys, isBlocked: () => false, autoConnect,
    now: clock ? () => state.time : undefined,
    logger: { info: () => undefined, warn: (message) => state.warnings.push(message) },
  });
  return { state, access, dataDir: hub.dataDir };
};

const stateOf = (views, serverId) => views.find((view) => view.serverId === serverId)?.state;

describe('createAccountMachines', () => {
  it('goes on with a list of known machines that was cut short, and says so', async () => {
    const dataDir = await freshDir();
    await fs.writeFile(path.join(dataDir, 'account-machines.json'), '{"seen":["serv');
    const { state, access } = await setup({ dataDir });

    await access.connectNow('server-other');

    expect(state.added).toHaveLength(1);
    expect(state.warnings).toEqual([expect.stringContaining('unreadable')]);
    expect(JSON.parse(await fs.readFile(path.join(dataDir, 'account-machines.json'), 'utf8')).seen).toContain('server-a');
  });

  it('adds an online server machine missing from the registry once and reports it connected', async () => {
    const { state, access } = await setup();

    await access.connectNow('server-other');
    await access.connectNow('server-other');

    expect(state.added).toHaveLength(1);
    expect(state.added[0]).toMatchObject({
      method: 'external', source: 'account', serverId: 'server-a', label: 'island',
      routes: [{ kind: 'direct', url: 'https://island.example' }],
    });
    expect(state.added[0].routes[0]).not.toHaveProperty('sig');
    const views = await access.list();
    expect(views).toEqual([expect.objectContaining({ serverId: 'server-a', nodeId: 'node-server-a', state: 'connected' })]);
  });

  it('on a server adds no machine by itself and connects only the one a person asks for', async () => {
    const { state, access } = await setup({
      autoConnect: false,
      machines: [await machine(), await machine({ id: 'device-b', serverId: 'server-b', instanceId: 'instance-b', name: 'studio' })],
    });

    access.start();
    expect(stateOf(await access.list(), 'server-a')).toBe('not-connected');
    await access.connectNow('server-other');
    expect(state.added).toHaveLength(0);

    await access.connectNow('server-b');
    expect(state.added.map((added) => added.serverId)).toEqual(['server-b']);
    access.stop();
  });

  it('never adds phones, browsers or the current device', async () => {
    const { state, access } = await setup({
      machines: [
        await machine({ id: 'phone', serverId: 'server-phone', instanceId: 'instance-phone', surface: 'mobile' }),
        await machine({ id: 'browser', serverId: 'server-browser', instanceId: 'instance-browser', surface: 'browser' }),
        await machine({ id: 'self', serverId: 'server-self', instanceId: 'instance-self', current: true }),
      ],
    });

    const views = await access.connectNow('server-other');
    await access.connectNow('server-self');

    expect(state.added).toHaveLength(0);
    expect(views).toEqual([]);
  });

  it('reports a removed machine as removed, leaves it out of the sync and adds it again on request', async () => {
    const { state, access, dataDir } = await setup({ nodes: [accountNode()] });

    expect(stateOf(await access.list(), 'server-a')).toBe('connected');
    state.nodes = [];

    expect(stateOf(await access.list(), 'server-a')).toBe('removed');
    await access.connectNow('server-other');
    expect(state.added).toHaveLength(0);

    const again = await setup({ dataDir });
    expect(stateOf(await again.access.list(), 'server-a')).toBe('removed');
    await again.access.connectNow('server-other');
    expect(again.state.added).toHaveLength(0);

    await access.connectNow('server-a');
    expect(state.added).toHaveLength(1);
    expect(stateOf(await access.list(), 'server-a')).toBe('connected');
  });

  it('enrolls an account node the machine refused again and never touches a hand-added one', async () => {
    const refusedAccount = await setup({ nodes: [accountNode()], reach: { 'node-a': 'refused' } });
    await refusedAccount.access.connectNow('server-other');
    expect(refusedAccount.state.added).toHaveLength(1);
    expect(refusedAccount.state.added[0]).toMatchObject({ serverId: 'server-a', source: 'account' });

    const refusedSsh = await setup({ nodes: [accountNode({ source: 'ssh' })], reach: { 'node-a': 'refused' } });
    await refusedSsh.access.connectNow('server-other');
    await refusedSsh.access.connectNow('server-a');
    expect(refusedSsh.state.added).toHaveLength(0);
  });

  it('on a headless hub renews refused access on Retry under the original registration', async () => {
    const existing = accountNode({ name: 'My island', auto: false });
    const reach = { 'node-a': 'refused' };
    const grants = [];
    const redemptions = [];
    const { state, access } = await setup({
      nodes: [existing], reach, autoConnect: false,
      connectGrant: async (accountId, instanceId) => {
        grants.push({ accountId, instanceId });
        return { status: 'ok', grant: 'oc_grant_fresh', expiresIn: 60 };
      },
      addNode: async (request, current) => {
        const result = await request.obtain({
          request: async ({ path, body }) => {
            redemptions.push({ path, body: JSON.parse(body.toString()) });
            return { status: 200, headers: {}, body: Readable.from([JSON.stringify({ client: { id: 'renewed', clientKind: 'hub' }, clientToken: 'fixture' })]) };
          },
        }, request.routes[0], { serverId: 'hub-server', label: 'Hub' });
        expect(result.clientId).toBe('renewed');
        expect(current.nodes).toEqual([existing]);
        reach['node-a'] = 'online';
        return { node: { ...existing, reach: 'online' }, updated: true };
      },
    });

    expect(stateOf(await access.list(), 'server-a')).toBe('connected');
    expect(grants).toEqual([]);
    expect(await access.renew('node-a', 'server-a')).toMatchObject({ id: 'node-a', name: 'My island', auto: false, reach: 'online' });
    expect(grants).toEqual([{ accountId: 'account-1', instanceId: 'instance-a' }]);
    expect(redemptions).toEqual([{ path: '/api/client-auth/account-grant/redeem', body: expect.objectContaining({ grant: 'oc_grant_fresh', proof: expect.objectContaining({ deviceId: 'this-device' }) }) }]);
    expect(state.nodes).toEqual([existing]);
    expect(await access.renew('node-a', 'server-a')).toBeNull();
    expect(grants).toHaveLength(1);
  });

  it('stops with already_added when the machine was added by hand meanwhile and does not mark it failed', async () => {
    let raced = null;
    const { state, access } = await setup({
      addNode: async (request, current) => {
        current.nodes = [accountNode({ id: 'node-ssh', source: 'ssh' })];
        try {
          return await request.obtain({}, request.routes[0], { serverId: 'hub-server', label: 'hub' });
        } catch (error) {
          raced = error;
          throw error;
        }
      },
    });

    const views = await access.connectNow('server-other');

    expect(raced).toMatchObject({ code: 'already_added' });
    expect(state.grants).toBe(0);
    expect(state.warnings).toEqual([]);
    expect(stateOf(views, 'server-a')).toBe('connected');
  });

  it('reports a failed add, waits ten minutes before the sync retries it and retries at once on request', async () => {
    const { state, access } = await setup({
      clock: true,
      addNode: async () => { throw new Error('machine said no'); },
    });

    await access.connectNow('server-other');
    expect(state.added).toHaveLength(1);
    expect((await access.list())[0]).toMatchObject({ state: 'failed', error: 'machine said no' });

    state.time += 9 * 60_000;
    await access.connectNow('server-other');
    expect(state.added).toHaveLength(1);

    await access.connectNow('server-a');
    expect(state.added).toHaveLength(2);

    state.time += 10 * 60_000;
    await access.connectNow('server-other');
    expect(state.added).toHaveLength(3);
  });

  it('never adds a machine whose direct route carries a bad signature', async () => {
    const { state, access } = await setup({ machines: [await machine({}, 'https://evil.example')] });

    await access.connectNow('server-other');
    await access.connectNow('server-a');

    expect(state.added).toHaveLength(0);
  });
});
