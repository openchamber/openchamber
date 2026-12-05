import { Readable } from 'node:stream';

import { describe, expect, it } from 'vitest';

import { createNodeSessions } from './sessions.js';

const A = 'a1b2c3d4e5f6';
const B = '0f0f0f0f0f0f';
const node = (id, name) => ({ id, name, serverId: `srv-${id}`, source: 'ssh', routes: [], clientId: 'c', auto: true, satellite: [], addedAt: '', lastSeenAt: null, last: null });
const record = (id, directory) => ({ id, title: id, location: { directory, project: { id: 'x', directory } }, secret: 'dropped' });

const standIn = ({ lists, reach = {} }) => {
  const requests = [];
  const host = {
    known: async () => [node(A, 'island'), node(B, 'box')],
    liveOf: (nodeId) => ({
      reach: reach[nodeId] ?? 'online',
      route: 'ssh',
      status: { slots: { total: 2, busy: 1, free: 1 } },
      projects: [{ directory: '/home/me/repo', name: 'repo', identity: 'github.com/me/repo', defaultBranch: 'main', worktrees: [] }],
    }),
    request: async (nodeId, request) => {
      requests.push({ nodeId, path: request.path });
      return { status: 200, headers: { 'content-type': 'application/json' }, body: Readable.from([JSON.stringify({ data: lists[nodeId] ?? [] })]) };
    },
    want: () => undefined,
    isBlocked: () => false,
  };
  return { host, requests };
};

describe('createNodeSessions', () => {
  it('merges each machine\'s own list, keyed, with the nodes mark on the first page', async () => {
    const { host, requests } = standIn({ lists: { [A]: [record('s1', '/home/me/repo')] } });
    let now = 0;
    const sessions = createNodeSessions({ host, readHubProjects: async () => [{ directory: '/Users/me/repo', identity: 'github.com/me/repo' }], logger: { warn: () => undefined }, now: () => now });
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
      projects: [{ directory: `/nodes/${A}/home/me/repo`, path: '/home/me/repo', name: 'repo', identity: 'github.com/me/repo', hubProjectDirectory: '/Users/me/repo' }],
    });
    await sessions.mergeSessionList({ data: [] });
    expect(requests).toHaveLength(2);
    now += 2_000;
    await sessions.mergeSessionList({ data: [] });
    expect(requests).toHaveLength(4);
  });

  it('lets the hub\'s own id win and the first machine hold an id, counting the other\'s conflict', async () => {
    const lists = { [A]: [record('shared', '/a'), record('h1', '/a')], [B]: [] };
    const { host } = standIn({ lists });
    let now = 0;
    const sessions = createNodeSessions({ host, readHubProjects: async () => [], logger: { warn: () => undefined }, now: () => now });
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
    expect(sessions.holderOf('shared')).toBe(A);
    sessions.forget(A);
    expect(sessions.holderOf('shared')).toBeNull();
  });

  it('keeps a machine that went away as stale, with its last list', async () => {
    const reach = {};
    const { host } = standIn({ lists: { [A]: [record('s1', '/a')] }, reach });
    let now = 0;
    const sessions = createNodeSessions({ host, readHubProjects: async () => [], logger: { warn: () => undefined }, now: () => now });
    await sessions.mergeSessionList({ data: [] });
    reach[A] = 'unreachable';
    now += 5_000;
    const merged = await sessions.mergeSessionList({ data: [] });
    expect(merged.nodes[0]).toMatchObject({ state: 'stale', reach: 'unreachable' });
    expect(merged.data.map((entry) => entry.id)).toEqual(['s1']);
  });

  it('drops a record that names another machine\'s key or a space', async () => {
    const { host } = standIn({ lists: { [A]: [record('s1', `/nodes/${B}/x`), record('s2', '/spaces/a1b2c3d4e5f6/r'), record('s3', '/ok')] } });
    const sessions = createNodeSessions({ host, readHubProjects: async () => [], logger: { warn: () => undefined } });
    const merged = await sessions.mergeSessionList({ data: [] });
    expect(merged.data.map((entry) => entry.id)).toEqual(['s3']);
  });
});
