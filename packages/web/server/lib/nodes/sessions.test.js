import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

import { describe, expect, it } from 'vitest';

import { createClaimsStore } from './claims-store.js';
import { finalWritesSettled, trackFinalWrite } from './final-writes.js';
import { createNodeSessions as startNodeSessions, upstreamKeyOfNode } from './sessions.js';

const until = async (done) => {
  const deadline = Date.now() + 5_000;
  while (!done() && Date.now() < deadline) await new Promise((resolve) => { setImmediate(resolve); });
  expect(done()).toBe(true);
};

const A = 'a1b2c3d4e5f6';
const B = '0f0f0f0f0f0f';
const node = (id, name) => ({ id, name, serverId: `srv-${id}`, source: 'ssh', routes: [], clientId: 'c', auto: true, satellite: [], addedAt: '', lastSeenAt: null, last: null });
const record = (id, directory) => ({ id, title: id, location: { directory, project: { id: 'x', directory } }, secret: 'dropped' });

const createNodeSessions = (options) => {
  const sessions = startNodeSessions(options);
  return { ...sessions, mergeSessionList: async (payload, limit) => {
    await sessions.mergeSessionList(payload, limit);
    await sessions.settleLists();
    return sessions.mergeSessionList(payload, limit);
  } };
};

const standIn = ({ lists, reach = {}, route = 'ssh', known = [node(A, 'island'), node(B, 'box')], blocked = false, holds = {}, paged = false, satellites = {} }) => {
  const requests = [];
  const host = {
    known: async () => known,
    liveOf: (nodeId) => ({
      reach: reach[nodeId] ?? 'online',
      route,
      status: { slots: { total: 2, busy: 1, free: 1 }, satellite: satellites[nodeId] },
      projects: [{ directory: '/home/me/repo', name: 'repo', identity: 'github.com/me/repo', defaultBranch: 'main', worktrees: [{ directory: '/home/me/repo-fix', branch: 'fix' }] }],
    }),
    request: async (nodeId, request) => {
      requests.push({ nodeId, path: request.path });
      const url = new URL(request.path, 'http://machine');
      const all = lists[nodeId] ?? [];
      const answer = (status, body) => ({ status, headers: { 'content-type': 'application/json' }, body: Readable.from([JSON.stringify(body)]) });
      if (url.pathname.startsWith('/api/session/')) {
        const sessionId = decodeURIComponent(url.pathname.slice('/api/session/'.length));
        const found = all.find((entry) => entry.id === sessionId) ?? (holds[nodeId] ?? []).find((id) => id === sessionId);
        return found ? answer(200, { id: sessionId }) : answer(404, { error: 'not found' });
      }
      if (!paged) return answer(200, { data: all });
      const limit = Number(url.searchParams.get('limit'));
      const start = Number(url.searchParams.get('cursor') ?? 0);
      const data = all.slice(start, start + limit);
      return answer(200, { data, cursor: { next: data.length > 0 ? String(start + data.length) : undefined } });
    },
    want: () => undefined,
    isBlocked: () => blocked,
  };
  return { host, requests };
};

describe('createNodeSessions', () => {
  it('answers concurrent global pages while a machine is stalled and publishes each machine independently', async () => {
    const { host } = standIn({ lists: { [A]: [record('slow', '/a')], [B]: [record('fast', '/b')] } });
    const request = host.request;
    const slow = Promise.withResolvers();
    const changes = [];
    let slowReads = 0;
    host.request = async (id, req) => {
      if (id === A) { slowReads++; await slow.promise; }
      return request(id, req);
    };
    const sessions = startNodeSessions({ host, hubHolds: async () => false, readHubProjects: async () => [], onListChange: (id) => changes.push(id) });
    const page = () => sessions.mergeSessionList({ data: [{ id: 'hub' }] });
    const heads = await Promise.all([page(), page(), page()]);
    expect(heads.every((head) => head.data[0].id === 'hub')).toBe(true);
    expect(slowReads).toBe(1);
    await until(() => changes.includes(B));
    expect((await page()).data.map(({ id }) => id)).toEqual(['hub', 'fast']);
    slow.resolve();
    await sessions.settleLists();
    expect(changes).toEqual([B, A]);
    expect((await page()).data.map(({ id }) => id)).toEqual(['hub', 'slow', 'fast']);
  });

  it('backs off after the list deadline without retrying for each reader', async () => {
    const { host } = standIn({ lists: {}, known: [node(A, 'slow')] });
    let reads = 0;
    let now = 0;
    host.request = (_id, { signal }) => {
      reads++;
      return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
    };
    const sessions = startNodeSessions({ host, readHubProjects: async () => [], hubHolds: async () => false, now: () => now, listTimeoutMs: 5, logger: {} });
    const read = () => sessions.mergeSessionList({ data: [] });
    await read();
    await sessions.settleLists();
    await read();
    expect(reads).toBe(1);
    now += 11_000;
    await read();
    await sessions.settleLists();
    expect(reads).toBe(2);
  });

  it('looks up an older id during background failure backoff', async () => {
    const many = Array.from({ length: 120 }, (_, i) => record(`s${i}`, '/a'));
    const { host, requests } = standIn({ lists: { [A]: many }, known: [node(A, 'a')], paged: true });
    const request = host.request;
    host.request = async () => { throw new Error('unavailable'); };
    const sessions = startNodeSessions({ host, readHubProjects: async () => [], hubHolds: async () => false, logger: {} });
    await sessions.mergeSessionList({ data: [] });
    await sessions.settleLists();
    host.request = request;
    expect(await sessions.findHolder('s119')).toBe(A);
    expect(requests).toHaveLength(2);
  });

  it('continues a pending first page for an older id under the same deadline', async () => {
    const many = Array.from({ length: 120 }, (_, i) => record(`s${i}`, '/a'));
    const { host } = standIn({ lists: { [A]: many }, known: [node(A, 'a')], paged: true });
    const request = host.request;
    const first = Promise.withResolvers();
    const signals = [];
    host.request = async (id, req) => {
      signals.push(req.signal);
      if (signals.length === 1) await first.promise;
      return request(id, req);
    };
    const sessions = startNodeSessions({ host, readHubProjects: async () => [], hubHolds: async () => false });
    await sessions.mergeSessionList({ data: [] });
    const owner = sessions.findHolder('s119');
    await new Promise((resolve) => setImmediate(resolve));
    sessions.invalidate(A, 's33');
    first.resolve();
    expect(await owner).toBe(A);
    expect(sessions.holderOf('s33')).toBeNull();
    expect(signals).toHaveLength(2);
    expect(signals[0]).toBe(signals[1]);
    const page = await sessions.mergeSessionList({ data: many.map((_r, i) => ({ id: `host${i}` })) }, 100, A);
    expect(page.data).toHaveLength(100);
    expect(page.nodes[0].state).toBe('partial');
    expect(page.data[0].id).toBe('s0');
    expect(page.cursor).toEqual({});
  });
  it('merges each machine\'s own list, keyed, with the nodes mark on the first page', async () => {
    const { host, requests } = standIn({ lists: { [A]: [record('s1', '/home/me/repo')] }, route: 'forward' });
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
      serverId: 'srv-a1b2c3d4e5f6',
      showInSidebar: true,
      state: 'complete',
      conflicts: 0,
      reach: 'online',
      route: 'ssh',
      slots: { total: 2, busy: 1, free: 1 },
      projects: [{ directory: `/nodes/${A}/home/me/repo`, path: '/home/me/repo', name: 'repo', identity: 'github.com/me/repo', hubProjectDirectory: '/Users/me/repo', hubProjectDirectories: ['/Users/me/repo'], worktrees: [`/nodes/${A}/home/me/repo-fix`], worktreeDetails: [{ branch: 'fix', directory: `/nodes/${A}/home/me/repo-fix` }] }],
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

  it('files a machine\'s folder under the hub project at the same path from the repository root, whatever order they were added in', async () => {
    const { host } = standIn({ lists: { [A]: [] }, known: [node(A, 'island')] });
    const root = { directory: '/Users/me/repo', identity: 'github.com/me/repo', prefix: '' };
    const docs = { directory: '/Users/me/repo/docs', identity: 'github.com/me/repo', prefix: 'docs' };
    const matchOf = async (hubProjects, machinePrefix) => {
      const liveOf = (id) => ({ ...host.liveOf(id), projects: host.liveOf(id).projects.map(({ prefix: _prefix, ...entry }) => ({ ...entry, ...(machinePrefix !== undefined && { prefix: machinePrefix }) })) });
      const sessions = createNodeSessions({ host: { ...host, liveOf }, hubHolds: async () => false, readHubProjects: async () => hubProjects, logger: { warn: () => undefined } });
      const { hubProjectDirectory, hubProjectDirectories } = (await sessions.mergeSessionList({ data: [] })).nodes[0].projects[0];
      return { hubProjectDirectory, hubProjectDirectories };
    };
    for (const order of [[docs, root], [root, docs]]) {
      expect(await matchOf(order, '')).toEqual({ hubProjectDirectory: '/Users/me/repo', hubProjectDirectories: ['/Users/me/repo'] });
      expect(await matchOf(order, 'docs')).toEqual({ hubProjectDirectory: '/Users/me/repo/docs', hubProjectDirectories: ['/Users/me/repo/docs'] });
    }
    expect(await matchOf([docs], '')).toEqual({ hubProjectDirectory: '/Users/me/repo/docs', hubProjectDirectories: ['/Users/me/repo/docs'] });
    expect((await matchOf([docs, root], undefined)).hubProjectDirectories).toEqual(['/Users/me/repo/docs', '/Users/me/repo']);
  });

  it("tells this computer's name and the machine's own sidebar, with the icons and colors set there", async () => {
    const { host } = standIn({ lists: {}, known: [node(A, 'island'), node(B, 'atoll')] });
    const sidebar = { sections: [{ kind: 'builtin', id: 'projects' }], hiddenSections: ['work'] };
    const liveOf = (id) => ({ ...host.liveOf(id), ...(id === A && { sidebar, projects: host.liveOf(id).projects.map((entry) => ({ ...entry, icon: 'rocket', color: '#ff0000' })) }) });
    const sessions = createNodeSessions({ host: { ...host, liveOf }, hubName: () => 'desk', hubHolds: async () => false, readHubProjects: async () => [], logger: { warn: () => undefined } });
    const [first, second] = (await sessions.mergeSessionList({ data: [] })).nodes;
    expect(first).toMatchObject({ hubName: 'desk', sidebar, projects: [{ icon: 'rocket', color: '#ff0000' }] });
    expect(second).not.toHaveProperty('sidebar');
  });

  it("keys the machine's chats roots in its mark, so its chats land in the hub window's Chats", async () => {
    const { host } = standIn({ lists: {}, known: [node(A, 'island'), node(B, 'atoll')] });
    const liveOf = (id) => ({ ...host.liveOf(id), ...(id === A && { chatsRoots: ['/home/me/.config/openchamber/chats', 'relative/chats'] }) });
    const sessions = createNodeSessions({ host: { ...host, liveOf }, hubHolds: async () => false, readHubProjects: async () => [], logger: { warn: () => undefined } });
    const [first, second] = (await sessions.mergeSessionList({ data: [] })).nodes;
    expect(first.chatsRoots).toEqual([`/nodes/${A}/home/me/.config/openchamber/chats`]);
    expect(second).not.toHaveProperty('chatsRoots');
  });

  it('tells the repositories of this computer for a machine whose projects are not read yet', async () => {
    const { host } = standIn({ lists: {}, known: [node(A, 'island')] });
    const sessions = createNodeSessions({ host: { ...host, liveOf: (id) => ({ ...host.liveOf(id), projects: null }) }, hubHolds: async () => false, readHubProjects: async () => [
      { directory: '/Users/me/repo', identity: 'github.com/me/repo' },
    ], logger: { warn: () => undefined } });
    const merged = await sessions.mergeSessionList({ data: [] });
    expect(merged.nodes[0]).toMatchObject({ projectsKnown: false, projects: [], hubProjects: { 'github.com/me/repo': ['/Users/me/repo'] } });
  });

  it('tells which repositories could not be read, on this computer and on the machine', async () => {
    const { host } = standIn({ lists: {}, known: [node(A, 'island')] });
    const marksWith = async (readHubProjects, project = {}) => {
      const liveOf = (id) => ({ ...host.liveOf(id), projects: host.liveOf(id).projects.map((entry) => ({ ...entry, ...project })) });
      const sessions = createNodeSessions({ host: { ...host, liveOf }, hubHolds: async () => false, readHubProjects, logger: { warn: () => undefined } });
      return (await sessions.mergeSessionList({ data: [] })).nodes[0];
    };
    const unread = { directory: '/Users/me/repo', identity: null, identityUnread: true };
    const copy = { directory: '/Users/me/repo-copy', identity: 'github.com/me/repo' };

    const read = await marksWith(async () => [copy]);
    expect(read).not.toHaveProperty('hubProjectsUnread');
    expect(read).not.toHaveProperty('hubProjects');
    expect(await marksWith(async () => [unread, copy])).toMatchObject({ hubProjectsUnread: ['/Users/me/repo'], projects: [{ hubProjectDirectories: ['/Users/me/repo-copy'] }] });
    expect(await marksWith(async () => { throw new Error('settings unreadable'); })).toMatchObject({ hubProjectsUnread: true });
    for (const unreadOnMachine of [{ identity: null, identityUnread: true }, { identity: null }]) {
      expect(await marksWith(async () => [copy], unreadOnMachine)).toMatchObject({
        hubProjects: { 'github.com/me/repo': ['/Users/me/repo-copy'] },
        projects: [{ identity: null, identityUnread: true, hubProjectDirectory: null }],
      });
    }
    expect((await marksWith(async () => [copy], { identity: null, identityUnread: false })).projects[0]).not.toHaveProperty('identityUnread');
  });

  it('marks only the checkout the machine keeps ready as starting sessions in a new worktree', async () => {
    const { host } = standIn({ lists: {}, satellites: { [A]: [{ directory: '/home/me/repo' }], [B]: [{ directory: '/home/me/other' }] } });
    const sessions = createNodeSessions({ host, hubHolds: async () => false, readHubProjects: async () => [], logger: { warn: () => undefined } });
    const merged = await sessions.mergeSessionList({ data: [] });
    expect(merged.nodes[0].projects[0]).toHaveProperty('startsInWorktree', true);
    expect(merged.nodes[1].projects[0]).not.toHaveProperty('startsInWorktree');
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
    await until(() => sessions.holderOf('shared') === null);
    now += 2_000;
    await sessions.mergeSessionList({ data: [] });
    expect(sessions.holderOf('shared')).toBe(B);
    sessions.forget(B);
    expect(sessions.holderOf('shared')).toBeNull();
  });

  describe('claims across a hub restart', () => {
    const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-claims-'));

    it('keeps a claim missing from a complete scan while its holder still answers for it, as when an update moved it between pages', async () => {
      const lists = { [A]: [], [B]: [record('ses_moved', '/b')] };
      const clock = { now: 0 };
      const again = hub(tmp(), { lists, holds: { [A]: ['ses_moved'] }, clock });
      again.sessions.index.restoreClaims([['ses_moved', upstreamKeyOfNode(A)]]);
      await again.sessions.mergeSessionList({ data: [] });
      await until(() => again.requests.some((entry) => entry.path === '/api/session/ses_moved'));
      clock.now += 2_000;
      const merged = await again.sessions.mergeSessionList({ data: [] });
      expect(again.sessions.holderOf('ses_moved')).toBe(A);
      expect(merged.nodes.find((entry) => entry.id === B).conflicts).toBe(1);
    });

    it('releases a claim on the holder\'s own session.deleted, writing that down before anyone sees the change', async () => {
      const directory = tmp();
      const running = hub(directory, { lists: { [A]: [record('ses_deleted', '/a')], [B]: [] } });
      await running.sessions.mergeSessionList({ data: [] });
      await running.store.flush();
      const holderWhenWritten = [];
      const saveNow = running.store.saveNow;
      running.store.saveNow = async (claims) => {
        holderWhenWritten.push(running.sessions.holderOf('ses_deleted'));
        await saveNow(claims);
      };
      expect(running.sessions.index.acceptEvent(upstreamKeyOfNode(B), { type: 'session.deleted', data: { sessionID: 'ses_deleted' } })).toBe(false);
      expect(running.sessions.holderOf('ses_deleted')).toBe(A);
      running.sessions.index.acceptEvent(upstreamKeyOfNode(A), { type: 'session.deleted', data: { sessionID: 'ses_deleted' } });
      await until(() => running.sessions.holderOf('ses_deleted') === null);
      expect(holderWhenWritten[0]).toBe(A);
      expect(claimsAt(directory)).toEqual({});
    });

    it('reads one recent page and leaves older sessions discoverable by id', async () => {
      const many = Array.from({ length: 250 }, (_, index) => record(`ses_${String(index).padStart(4, '0')}`, '/a'));
      const running = hub(tmp(), { lists: { [A]: many, [B]: [] }, paged: true });
      const merged = await running.sessions.mergeSessionList({ data: [] });
      expect(merged.nodes.find((entry) => entry.id === A).state).toBe('partial');
      expect(merged.data).toHaveLength(100);
      expect(running.requests.filter((entry) => entry.nodeId === A)).toHaveLength(1);
      const head = await running.sessions.mergeSessionList({ data: Array.from({ length: 10 }, (_, i) => ({ id: `host${i}` })) }, 20);
      expect(head.data).toHaveLength(20);
      expect(await running.sessions.findHolder('ses_0249')).toBe(A);
    });

    it('checks a claim beyond a capped scan with its holder: kept while it answers, released only on 404', async () => {
      const directory = tmp();
      const many = Array.from({ length: 1_050 }, (_, index) => record(`ses_${String(index).padStart(4, '0')}`, '/a'));
      const running = hub(directory, { lists: { [A]: many, [B]: [] }, paged: true });
      running.sessions.index.restoreClaims([['ses_1040', upstreamKeyOfNode(A)], ['ses_gone', upstreamKeyOfNode(A)]]);
      const merged = await running.sessions.mergeSessionList({ data: [] });
      expect(merged.nodes.find((entry) => entry.id === A).state).toBe('partial');
      await until(() => running.sessions.holderOf('ses_gone') === null);
      expect(running.sessions.holderOf('ses_1040')).toBe(A);
    });

    it('writes the last claims down before shutdown finishes, also when the debounce has not fired', async () => {
      const directory = tmp();
      const running = hub(directory, { lists: { [A]: [record('ses_new', '/a')], [B]: [] }, debounceMs: 60_000 });
      await running.sessions.mergeSessionList({ data: [] });
      expect(claimsAt(directory)).toBeNull();
      trackFinalWrite(running.sessions.flushClaims());
      await finalWritesSettled();
      expect(claimsAt(directory)).toEqual({ ses_new: A });
    });

    const SESSION = 'ses_db842eb58ffej4xtizSBo0L7UR';
    const claimsAt = (directory) => {
      const file = path.join(directory, 'claims.json');
      return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).claims : null;
    };
    const hub = (directory, { lists, reach = {}, known, holds = {}, paged = false, debounceMs = 0, clock = { now: 0 } } = {}) => {
      const { host, requests } = standIn({ lists, reach, known, holds, paged });
      const store = createClaimsStore({ directory, debounceMs, logger: { warn: () => undefined } });
      const sessions = createNodeSessions({ host, hubHolds: async () => false, readHubProjects: async () => [], claimsStore: store, logger: { warn: () => undefined }, now: () => clock.now });
      return { sessions, store, requests };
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
      await until(() => restarted.sessions.holderOf('ses_gone') === null);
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
