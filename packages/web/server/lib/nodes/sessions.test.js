import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

import { describe, expect, it } from 'vitest';

import { createClaimsStore } from './claims-store.js';
import { createNodeSessions, upstreamKeyOfNode } from './sessions.js';

const A = 'a1b2c3d4e5f6';
const B = '0f0f0f0f0f0f';
const node = (id, name) => ({ id, name, serverId: `srv-${id}`, source: 'ssh', routes: [], clientId: 'c', auto: true, satellite: [], addedAt: '', lastSeenAt: null, last: null });
const record = (id, directory) => ({ id, title: id, location: { directory, project: { id: 'x', directory } }, secret: 'dropped' });

const standIn = ({ lists, reach = {}, known = [node(A, 'island'), node(B, 'box')], blocked = false }) => {
  const requests = [];
  const host = {
    known: async () => known,
    liveOf: (nodeId) => ({
      reach: reach[nodeId] ?? 'online',
      route: 'ssh',
      status: { slots: { total: 2, busy: 1, free: 1 } },
      projects: [{ directory: '/home/me/repo', name: 'repo', identity: 'github.com/me/repo', defaultBranch: 'main', worktrees: [{ directory: '/home/me/repo-fix', branch: 'fix' }] }],
    }),
    request: async (nodeId, request) => {
      requests.push({ nodeId, path: request.path });
      return { status: 200, headers: { 'content-type': 'application/json' }, body: Readable.from([JSON.stringify({ data: lists[nodeId] ?? [] })]) };
    },
    want: () => undefined,
    isBlocked: () => blocked,
  };
  return { host, requests };
};

describe('createNodeSessions', () => {
  it('merges each machine\'s own list, keyed, with the nodes mark on the first page', async () => {
    const { host, requests } = standIn({ lists: { [A]: [record('s1', '/home/me/repo')] } });
    let now = 0;
    const sessions = createNodeSessions({ host, hubHolds: async () => false, readHubProjects: async () => [{ directory: '/Users/me/repo', identity: 'github.com/me/repo' }], logger: { warn: () => undefined }, now: () => now });
    const merged = await sessions.mergeSessionList({ data: [{ id: 'h1' }], cursor: null });
    expect(requests.map((entry) => entry.path)).toEqual(['/api/session?origin=own&limit=100', '/api/session?origin=own&limit=100']);
    expect(merged.data.map((entry) => entry.id)).toEqual(['h1', 's1']);
    expect(merged.data[1]).not.toHaveProperty('secret');
    expect(merged.data[1].location.directory).toBe(`/nodes/${A}/home/me/repo`);
    expect(merged.nodes[0]).toEqual({
      id: A,
      name: 'island',
      state: 'complete',
      conflicts: 0,
      reach: 'online',
      route: 'ssh',
      slots: { total: 2, busy: 1, free: 1 },
      projects: [{ directory: `/nodes/${A}/home/me/repo`, path: '/home/me/repo', name: 'repo', identity: 'github.com/me/repo', hubProjectDirectory: '/Users/me/repo', hubProjectDirectories: ['/Users/me/repo'], worktrees: [`/nodes/${A}/home/me/repo-fix`] }],
    });
    await sessions.mergeSessionList({ data: [] });
    expect(requests).toHaveLength(2);
    now += 2_000;
    await sessions.mergeSessionList({ data: [] });
    expect(requests).toHaveLength(4);
  });

  it('names every hub project of the same repository on the machine\'s checkout', async () => {
    const { host } = standIn({ lists: { [A]: [], [B]: [] }, known: [node(A, 'island')] });
    const sessions = createNodeSessions({ host, hubHolds: async () => false, readHubProjects: async () => [
      { directory: '/Users/me/repo', identity: 'github.com/me/repo' },
      { directory: '/Users/me/repo-copy', identity: 'github.com/me/repo' },
    ], logger: { warn: () => undefined } });
    const merged = await sessions.mergeSessionList({ data: [] });
    expect(merged.nodes[0].projects[0]).toMatchObject({ hubProjectDirectory: '/Users/me/repo', hubProjectDirectories: ['/Users/me/repo', '/Users/me/repo-copy'] });
  });

  it('lets the hub\'s own id win and the first machine hold an id, counting the other\'s conflict', async () => {
    const lists = { [A]: [record('shared', '/a'), record('h1', '/a')], [B]: [] };
    const { host } = standIn({ lists });
    let now = 0;
    const sessions = createNodeSessions({ host, hubHolds: async () => false, readHubProjects: async () => [], logger: { warn: () => undefined }, now: () => now });
    await sessions.mergeSessionList({ data: [{ id: 'h1' }] });
    lists[B] = [record('shared', '/b')];
    now += 2_000;
    const merged = await sessions.mergeSessionList({ data: [{ id: 'h1' }] });
    expect(merged.data.map((entry) => entry.id)).toEqual(['h1', 'shared']);
    expect(merged.nodes.map((entry) => entry.conflicts)).toEqual([0, 1]);
    expect(sessions.holderOf('shared')).toBe(A);
    expect(sessions.holderOf('h1')).toBeNull();

    lists[A] = [];
    now += 2_000;
    await sessions.mergeSessionList({ data: [] });
    expect(sessions.holderOf('shared')).toBe(B);
    sessions.forget(B);
    expect(sessions.holderOf('shared')).toBeNull();
  });

  describe('claims across a hub restart', () => {
    const SESSION = 'ses_db842eb58ffej4xtizSBo0L7UR';
    const claimsAt = (directory) => {
      const file = path.join(directory, 'claims.json');
      return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).claims : null;
    };
    const hub = (directory, { lists, reach = {}, known } = {}) => {
      const { host } = standIn({ lists, reach, known });
      const store = createClaimsStore({ directory, debounceMs: 0, logger: { warn: () => undefined } });
      const sessions = createNodeSessions({ host, hubHolds: async () => false, readHubProjects: async () => [], claimsStore: store, logger: { warn: () => undefined } });
      return { sessions, store };
    };

    it('keeps the machine that first listed an id as its holder after the hub restarts, even when the other machine is read first', async () => {
      const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-claims-'));
      const before = hub(directory, { lists: { [A]: [record(SESSION, '/a')], [B]: [] } });
      await before.sessions.mergeSessionList({ data: [] });
      expect(before.sessions.holderOf(SESSION)).toBe(A);
      await before.store.flush();
      expect(claimsAt(directory)).toEqual({ [SESSION]: A });

      const after = hub(directory, { lists: { [A]: [record(SESSION, '/a')], [B]: [record(SESSION, '/b')] }, reach: { [A]: 'unreachable' } });
      const merged = await after.sessions.mergeSessionList({ data: [] });
      expect(after.sessions.holderOf(SESSION)).toBe(A);
      expect(merged.data.map((entry) => entry.location.directory)).toEqual([]);
      expect(merged.nodes.find((entry) => entry.id === B).conflicts).toBe(1);
      expect(await after.sessions.confirmHolder(SESSION)).toBe(A);
    });

    it('drops the claims of a machine that is no longer registered, and of an id its holder\'s complete list no longer has', async () => {
      const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-claims-'));
      const first = hub(directory, { lists: { [A]: [record('ses_a', '/a')], [B]: [record('ses_b', '/b'), record('ses_gone', '/b')] } });
      await first.sessions.mergeSessionList({ data: [] });
      await first.store.flush();
      expect(claimsAt(directory)).toEqual({ ses_a: A, ses_b: B, ses_gone: B });

      const restarted = hub(directory, { lists: { [B]: [record('ses_b', '/b')] }, known: [node(B, 'box')] });
      await restarted.sessions.mergeSessionList({ data: [] });
      expect(restarted.sessions.holderOf('ses_a')).toBeNull();
      expect(restarted.sessions.holderOf('ses_gone')).toBeNull();
      await restarted.store.flush();
      expect(claimsAt(directory)).toEqual({ ses_b: B });
    });

    it('forgets the claims of a machine removed while the hub runs', async () => {
      const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-claims-'));
      const known = [node(A, 'island'), node(B, 'box')];
      const running = hub(directory, { lists: { [A]: [record('ses_a', '/a')], [B]: [] }, known });
      await running.sessions.mergeSessionList({ data: [] });
      known.splice(0, 1);
      await running.sessions.mergeSessionList({ data: [] });
      expect(running.sessions.holderOf('ses_a')).toBeNull();
      await running.store.flush();
      expect(claimsAt(directory)).toEqual({});
    });
  });

  it('keeps a machine that went away as stale, with its last list', async () => {
    const reach = {};
    const { host } = standIn({ lists: { [A]: [record('s1', '/a')] }, reach });
    let now = 0;
    const sessions = createNodeSessions({ host, hubHolds: async () => false, readHubProjects: async () => [], logger: { warn: () => undefined }, now: () => now });
    await sessions.mergeSessionList({ data: [] });
    reach[A] = 'unreachable';
    now += 5_000;
    const merged = await sessions.mergeSessionList({ data: [] });
    expect(merged.nodes[0]).toMatchObject({ state: 'stale', reach: 'unreachable' });
    expect(merged.data.map((entry) => entry.id)).toEqual(['s1']);
  });

  it('drops a record that names another machine\'s key or a space', async () => {
    const { host } = standIn({ lists: { [A]: [record('s1', `/nodes/${B}/x`), record('s2', '/spaces/a1b2c3d4e5f6/r'), record('s3', '/ok')] } });
    const sessions = createNodeSessions({ host, hubHolds: async () => false, readHubProjects: async () => [], logger: { warn: () => undefined } });
    const merged = await sessions.mergeSessionList({ data: [] });
    expect(merged.data.map((entry) => entry.id)).toEqual(['s3']);
  });

  it('marks an empty list of machines while the feature is on, and none while it is off', async () => {
    const quiet = { warn: () => undefined };
    const none = createNodeSessions({ host: standIn({ lists: {}, known: [] }).host, hubHolds: async () => false, readHubProjects: async () => { throw new Error('not read'); }, logger: quiet });
    expect(await none.mergeSessionList({ data: [{ id: 'h1' }] })).toEqual({ data: [{ id: 'h1' }], nodes: [] });
    const off = createNodeSessions({ host: standIn({ lists: {}, blocked: true }).host, hubHolds: async () => false, readHubProjects: async () => [], logger: quiet });
    expect(await off.mergeSessionList({ data: [{ id: 'h1' }] })).toEqual({ data: [{ id: 'h1' }] });
  });

  it('gives an id back to the hub once the hub answers for it, and drops the machine\'s copy', async () => {
    const { host } = standIn({ lists: { [A]: [record('older', '/a'), record('own', '/a')] } });
    const asked = [];
    const sessions = createNodeSessions({ host, hubHolds: async (id) => { asked.push(id); return id === 'older'; }, readHubProjects: async () => [], logger: { warn: () => undefined } });
    await sessions.mergeSessionList({ data: [] });
    expect(sessions.holderOf('older')).toBe(A);
    expect(await sessions.confirmHolder('older')).toBeNull();
    expect(sessions.holderOf('older')).toBeNull();
    expect(await sessions.confirmHolder('own')).toBe(A);
    expect(await sessions.confirmHolder('own')).toBe(A);
    expect(asked).toEqual(['older', 'own']);
    const merged = await sessions.mergeSessionList({ data: [] });
    expect(merged.data.map((entry) => entry.id)).toEqual(['own']);
  });

  it('keeps the machine as holder when the hub cannot be asked', async () => {
    const { host } = standIn({ lists: { [A]: [record('s1', '/a')] } });
    const sessions = createNodeSessions({ host, hubHolds: async () => null, readHubProjects: async () => [], logger: { warn: () => undefined } });
    await sessions.mergeSessionList({ data: [] });
    expect(await sessions.confirmHolder('s1')).toBe(A);
  });

  it('keeps the machine as holder when asking the hub throws at once or takes too long, and asks once for many requests', async () => {
    const quiet = { warn: () => undefined };
    const { host } = standIn({ lists: { [A]: [record('s1', '/a')] } });
    const throwing = createNodeSessions({ host, hubHolds: () => { throw new Error('no port'); }, readHubProjects: async () => [], logger: quiet });
    await throwing.mergeSessionList({ data: [] });
    expect(await throwing.confirmHolder('s1')).toBe(A);

    let asked = 0;
    const stalled = createNodeSessions({ host, hubHolds: () => { asked += 1; return new Promise(() => undefined); }, hubProbeMs: 20, readHubProjects: async () => [], logger: quiet });
    await stalled.mergeSessionList({ data: [] });
    const started = Date.now();
    expect(await Promise.all([stalled.confirmHolder('s1'), stalled.confirmHolder('s1'), stalled.confirmHolder('s1')])).toEqual([A, A, A]);
    expect(Date.now() - started).toBeLessThan(1_000);
    expect(asked).toBe(1);
  });

  it('answers with the owner after the wait: the hub when it learned the id meanwhile, and one lookup until the first settles', async () => {
    const quiet = { warn: () => undefined };
    const { host } = standIn({ lists: { [A]: [record('s1', '/a')] } });
    let asked = 0;
    let settle;
    const sessions = createNodeSessions({ host, hubHolds: () => { asked += 1; return new Promise((resolve) => { settle = resolve; }); }, hubProbeMs: 20, readHubProjects: async () => [], logger: quiet });
    await sessions.mergeSessionList({ data: [] });
    const waiting = sessions.confirmHolder('s1');
    sessions.index.observeHostRecords([{ id: 's1' }]);
    expect(await waiting).toBeNull();

    const other = createNodeSessions({ host, hubHolds: () => { asked += 1; return new Promise((resolve) => { settle = resolve; }); }, hubProbeMs: 20, readHubProjects: async () => [], logger: quiet });
    asked = 0;
    await other.mergeSessionList({ data: [] });
    expect(await other.confirmHolder('s1')).toBe(A);
    expect(await other.confirmHolder('s1')).toBe(A);
    expect(asked).toBe(1);
    settle(true);
    await new Promise((resolve) => { setImmediate(resolve); });
    expect(await other.confirmHolder('s1')).toBeNull();
  });

  it('drops a machine\'s event whose nested form names a hub session', async () => {
    const { host } = standIn({ lists: {} });
    const sessions = createNodeSessions({ host, hubHolds: async () => false, readHubProjects: async () => [], logger: { warn: () => undefined } });
    sessions.index.observeHostRecords([{ id: 'ses_hub' }]);
    const form = (sessionID) => ({ type: 'form.created', data: { form: { id: 'form_1', sessionID } } });
    expect(sessions.index.acceptEvent(upstreamKeyOfNode(A), form('ses_hub'))).toBe(false);
    expect(sessions.index.acceptEvent(upstreamKeyOfNode(A), form('ses_machine'))).toBe(true);
  });

  it('aborts a stalled read of the hub, then answers by the index for a while instead of waiting on it again', async () => {
    const { host } = standIn({ lists: { [A]: [record('s1', '/a')] } });
    let clock = 0;
    let asked = 0;
    const aborted = [];
    const hubHolds = (_id, signal) => {
      asked += 1;
      return new Promise((_resolve, reject) => { signal.addEventListener('abort', () => { aborted.push(true); reject(new Error('aborted')); }); });
    };
    const sessions = createNodeSessions({ host, hubHolds, hubLookupMs: 5, hubProbeMs: 60_000, readHubProjects: async () => [], logger: { warn: () => undefined }, now: () => clock });
    await sessions.mergeSessionList({ data: [] });
    expect(await sessions.confirmHolder('s1')).toBe(A);
    expect(aborted).toEqual([true]);
    expect(await sessions.confirmHolder('s1')).toBe(A);
    expect(asked).toBe(1);
    clock += 31_000;
    expect(await sessions.confirmHolder('s1')).toBe(A);
    expect(asked).toBe(2);
    sessions.forgetInconclusiveOwners();
    expect(await sessions.confirmHolder('s1')).toBe(A);
    expect(asked).toBe(3);
  });

  it('does not remember an inconclusive answer of a lookup started before the hub\'s OpenCode connected', async () => {
    const { host } = standIn({ lists: { [A]: [record('s1', '/a')] } });
    let asked = 0;
    let fail;
    const hubHolds = () => {
      asked += 1;
      return asked === 1 ? new Promise((_resolve, reject) => { fail = reject; }) : Promise.resolve(false);
    };
    const sessions = createNodeSessions({ host, hubHolds, hubProbeMs: 0, readHubProjects: async () => [], logger: { warn: () => undefined } });
    await sessions.mergeSessionList({ data: [] });
    expect(await sessions.confirmHolder('s1')).toBe(A);
    sessions.forgetInconclusiveOwners();
    fail(new Error('no port yet'));
    await new Promise((resolve) => { setImmediate(resolve); });
    expect(await sessions.confirmHolder('s1')).toBe(A);
    expect(asked).toBe(2);
  });
  it('finds the machine of a session id it never listed when the hub does not hold it, and leaves hub ids alone', async () => {
    const lists = { [A]: [], [B]: [] };
    const { host, requests } = standIn({ lists });
    let now = 0;
    const onHub = new Set(['hub-own']);
    const sessions = createNodeSessions({ host, hubHolds: async (id) => onHub.has(id), readHubProjects: async () => [], logger: { warn: () => undefined }, now: () => now });
    await sessions.mergeSessionList({ data: [] });
    lists[B] = [record('fresh', '/home/me/repo')];
    expect(sessions.holderOf('fresh')).toBeNull();
    expect(await sessions.findHolder('fresh')).toBe(B);
    expect(await sessions.findHolder('hub-own')).toBeNull();
    now += 2_000;
    const before = requests.length;
    expect(await sessions.findHolder('nowhere')).toBeNull();
    expect(await sessions.findHolder('nowhere')).toBeNull();
    expect(requests.length - before).toBe(2);
  });

  it('answers as soon as one machine lists the id, without waiting for a slow one', async () => {
    const lists = { [A]: [], [B]: [] };
    const { host } = standIn({ lists });
    const slow = host.request;
    host.request = async (nodeId, request) => (nodeId === A ? new Promise(() => undefined) : slow(nodeId, request));
    const sessions = createNodeSessions({ host, hubHolds: async () => false, readHubProjects: async () => [], logger: { warn: () => undefined }, findWaitMs: 60_000 });
    lists[B] = [record('quick', '/srv/app')];
    expect(await sessions.findHolder('quick')).toBe(B);
  });

  it('asks nothing when the hub has no machines', async () => {
    const { host, requests } = standIn({ lists: {}, known: [] });
    let asked = 0;
    const sessions = createNodeSessions({ host, hubHolds: async () => { asked += 1; return false; }, readHubProjects: async () => [], logger: { warn: () => undefined } });
    expect(await sessions.findHolder('anything')).toBeNull();
    expect(asked).toBe(0);
    expect(requests).toHaveLength(0);
  });
});
