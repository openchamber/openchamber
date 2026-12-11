// The host of the feature: what `server/index.js` builds when the switch is on.

import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Readable } from 'node:stream';

import { createSpacesHost, readOrCreateOwner, restartOpenCodeInside } from './host.js';
import { createSwitchController } from './routes.js';
import { hashProjectDirectory, ROLE_SPACE, spaceResourceName } from './labels.js';
import { createMemoryPlace } from './places/memory-place.js';

const folders = [];
const servers = [];
const hosts = [];
const temporary = () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-spaces-host-test-'));
  folders.push(folder);
  return folder;
};

afterEach(async () => {
  for (const host of hosts.splice(0)) host.close();
  for (const server of servers.splice(0)) await new Promise((resolve) => server.close(() => resolve()));
  for (const folder of folders.splice(0)) fs.rmSync(folder, { recursive: true, force: true });
});

describe('readOrCreateOwner', () => {
  it('makes a random owner once, readable by the user only, and keeps it', () => {
    const dataDir = temporary();
    const owner = readOrCreateOwner(dataDir);
    expect(owner).toMatch(/^[0-9a-f]{24}$/);
    expect(readOrCreateOwner(dataDir)).toBe(owner);
    const file = path.join(dataDir, 'spaces', 'owner');
    expect(fs.readFileSync(file, 'utf8')).toBe(`${owner}\n`);
    if (process.platform !== 'win32') expect(fs.statSync(file).mode & 0o777).toBe(0o600);
  });

  it('replaces a file that does not hold an owner', () => {
    const dataDir = temporary();
    fs.mkdirSync(path.join(dataDir, 'spaces'));
    fs.writeFileSync(path.join(dataDir, 'spaces', 'owner'), 'not an owner\n');
    expect(readOrCreateOwner(dataDir)).toMatch(/^[0-9a-f]{24}$/);
  });
});

describe.skipIf(process.platform === 'win32')('the SSH connection of the place on another machine', () => {
  it('opens with the first request, carries the docker commands, and ends when the host closes', async () => {
    const folder = fs.mkdtempSync('/tmp/oc-host-');
    folders.push(folder);
    const pidFile = path.join(folder, 'pid');
    fs.writeFileSync(path.join(folder, 'ssh'), `#!/bin/sh\necho $$ >> ${pidFile}\nexec cat\n`, { mode: 0o755 });
    vi.stubEnv('PATH', `${folder}:${process.env.PATH}`);
    try {
      const paths = [];
      const host = createSpacesHost({
        dataDir: folder,
        sshDockerHost: 'ssh://box',
        runCommand: async (file, args, options) => { if (args[0] === '--host') paths.push(options.env?.PATH); return { code: 0, stdout: '', stderr: '' }; },
        logger: { warn: () => {} },
      });
      hosts.push(host);
      expect(fs.existsSync(pidFile)).toBe(false);
      const place = host.places().find((candidate) => candidate.id === 'docker-ssh');
      await place.list();
      expect(paths.every((value) => value === undefined)).toBe(true);
      await vi.waitFor(async () => { await place.list(); expect(paths.at(-1)).toBeDefined(); }, { timeout: 8_000 });
      const [pid, ...more] = fs.readFileSync(pidFile, 'utf8').trim().split('\n').map(Number);
      expect(more).toEqual([]);
      expect(paths.length).toBeGreaterThan(0);
      for (const value of paths.filter(Boolean)) expect(value.startsWith(path.join(fs.realpathSync(folder), 'spaces', 'ssh'))).toBe(true);
      host.close();
      await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow(), { timeout: 4_000 });
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe('restartOpenCodeInside', () => {
  // The server inside, as the dispatcher hands back its answer: a status and a body to read.
  const answering = (statusCode, body) => {
    const asked = [];
    const requestInside = async (spaceId, request) => {
      asked.push({ spaceId, ...request });
      return Object.assign(Readable.from([Buffer.from(body)]), { statusCode });
    };
    return { asked, requestInside };
  };

  it('asks the server inside for the reload its own settings use, and resolves when it says it succeeded', async () => {
    const { asked, requestInside } = answering(200, JSON.stringify({ success: true, requiresReload: true }));
    await restartOpenCodeInside(requestInside, 'a1b2c3d4e5f6');
    expect(asked).toEqual([expect.objectContaining({ spaceId: 'a1b2c3d4e5f6', method: 'POST', path: '/api/config/reload' })]);
  });

  it.each([
    ['an error status', 500, JSON.stringify({ success: false, error: 'boom' })],
    ['a 200 that does not say it succeeded', 200, JSON.stringify({ success: 'yes' })],
    ['an OpenCode it does not manage, which it did not restart', 200, JSON.stringify({ success: true, requiresReload: false, requiresManualRestart: true })],
    ['a body that is not JSON', 200, 'restarted'],
    ['a body past the cap', 200, JSON.stringify({ success: true, padding: 'x'.repeat(70 * 1024) })],
  ])('reports %s as a failed restart, with no text from inside', async (_name, status, body) => {
    const { requestInside } = answering(status, body);
    const failure = await restartOpenCodeInside(requestInside, 'a1b2c3d4e5f6').catch((error) => error);
    expect(failure).toMatchObject({ code: 'opencode_restart_failed' });
    expect(failure.message).not.toContain('boom');
  });
});

describe('createSpacesHost', () => {
  it('starts no process of its own when it is made, and answers through the place it was given', async () => {
    let started = 0;
    let time = 1_000_000;
    const place = createMemoryPlace();
    const dataDir = temporary();
    const host = createSpacesHost({
      dataDir,
      place,
      now: () => time,
      runCommand: async () => { started += 1; throw new Error('no process here'); },
      openCommandStream: () => { started += 1; throw new Error('no process here'); },
      logger: { warn: () => {} },
    });
    hosts.push(host);
    const { id } = await host.manager.createSpace({ placeId: 'memory', projectDirectory: '/home/me/project', name: 'Host test' });

    const app = express();
    app.use(host.middleware);
    app.get('/api/host', (req, res) => res.json({ directory: req.query.directory ?? null }));
    const server = http.createServer(app);
    servers.push(server);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const url = (suffix) => `http://127.0.0.1:${server.address().port}${suffix}`;

    // The memory place has no token file to read, so the login step stops there: what this
    // shows is the wiring, from the prefix through the manager's list to the space's channel.
    const forwarded = await fetch(url(`/api/spaces/${id}/health`));
    expect(forwarded.status).toBe(502);
    expect(await forwarded.json()).toMatchObject({ code: 'space_setup_failed' });
    const unknown = await fetch(url('/api/spaces/0f0f0f0f0f0f/health'));
    expect(unknown.status).toBe(404);
    // A request that names the space's directory takes the same way, and never reaches the host route.
    const byDirectory = await fetch(url(`/api/host?directory=/spaces/${id}/repo`));
    expect(byDirectory.status).toBe(502);
    expect(await byDirectory.json()).toMatchObject({ code: 'space_setup_failed' });
    expect((await fetch(url('/api/host?directory=/home/me'))).status).toBe(200);

    // One listing answers both questions of a request: whether the space is known, and whether its place answers.
    createSpaceRecords({ dataDir }).write(id, { placeId: 'memory', network: { mode: 'allowlist', domains: [] } });
    const list = vi.spyOn(place, 'list');
    time += 60_000;
    await fetch(url(`/api/spaces/${id}/health`));
    expect(list).toHaveBeenCalledTimes(1);

    expect(host.skipsBodyParsing({ url: `/api/spaces/${id}/fs/raw`, headers: {} })).toBe(true);
    expect(host.skipsBodyParsing({ url: '/api/fs/raw', headers: { 'x-opencode-directory': `/spaces/${id}/repo` } })).toBe(true);
    expect(host.skipsBodyParsing({ url: '/api/fs/raw?directory=/home/me', headers: {} })).toBe(false);
    expect(host.refuseDirectory(`/spaces/${id}/repo`)).toMatch(/isolated space/);
    expect(host.refuseDirectory('/home/me/spaces')).toBeNull();
    expect(started).toBe(0);
    await place.remove(id);
  });

  it('carries the journey and its places, and takes no upgrade before the forwarder is made', async () => {
    const place = createMemoryPlace();
    const host = createSpacesHost({ dataDir: temporary(), place, listProjectDirectories: async () => ['/home/me/project'], logger: { warn: () => {} } });
    hosts.push(host);
    expect(host.places().map((entry) => entry.id)).toEqual(['memory']);
    expect(await host.journey.listSpaces()).toEqual([]);
    // With a machine named in the settings, the Docker over SSH place stands beside the first one, and no process starts for that either.
    const withRemote = createSpacesHost({ dataDir: temporary(), place, sshDockerHost: 'ssh://me@box', runCommand: async () => { throw new Error('no process here'); }, logger: { warn: () => {} } });
    hosts.push(withRemote);
    expect(withRemote.places().map((entry) => entry.id)).toEqual(['memory', 'docker-ssh']);
    // The slot in index.js calls this whether or not the forwarder exists yet.
    expect(() => host.upgradeHandler({ url: '/api/spaces/a1b2c3d4e5f6/api/event/ws', headers: {} }, { destroy: () => {} }, Buffer.alloc(0))).not.toThrow();
    // The middleware is the dispatcher's: a request outside the prefix passes through.
    let passed = false;
    host.middleware({ path: '/api/host', url: '/api/host', headers: {}, query: {}, method: 'GET' }, {}, () => { passed = true; });
    expect(passed).toBe(true);
  });
});

// A stand-in place whose spaces are Express apps with the host's real UI auth: the merged
// session list, the event connections and the socket forwarding, wired the way `index.js` wires them.
import net from 'node:net';
import { WebSocket, WebSocketServer } from 'ws';
import { createGlobalMessageStreamHub } from '../event-stream/global-hub.js';
import { SpaceError } from './errors.js';
import { IMAGE_CAT } from './layout.js';
import { createSpaceRecords } from './space-records.js';

const TOKEN = 'tok_' + 'a'.repeat(40);
const ID = 'a1b2c3d4e5f6';
const OTHER = '0f0f0f0f0f0f';
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const until = async (check, timeoutMs = 3_000) => {
  const deadline = Date.now() + timeoutMs;
  while (!check() && Date.now() < deadline) await sleep(10);
  return check();
};

/** Serves the host and returns how a browser's terminal listing of a space is answered: its status and error code. */
const serveTerminalLists = async (host) => {
  const app = express();
  app.use(host.middleware);
  const server = http.createServer(app);
  servers.push(server);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return async (spaceId) => {
    const directory = encodeURIComponent(`/spaces/${spaceId}/repo`);
    const answer = await fetch(`http://127.0.0.1:${server.address().port}/api/terminal/sessions?cwd=${directory}&directory=${directory}`);
    return [answer.status, (await answer.json().catch(() => ({}))).code];
  };
};

/** Follows the host's spaces into a hub, and collects the space ids of the terminal notices the browsers get. */
const followSpaces = async (host) => {
  const hub = createGlobalMessageStreamHub({ buildOpenCodeUrl: (p) => `http://127.0.0.1:1${p}`, getOpenCodeAuthHeaders: () => ({}), deltaCoalesceWindowMs: 0, fetchImpl: async () => { throw new Error('no host upstream here'); } });
  const notices = [];
  await host.startEvents(hub, { broadcastUiEvent: (event) => { if (event.type === 'openchamber:terminal-sessions-changed') notices.push(event.properties.spaceId); } });
  return notices;
};

/** One space's server: the sessions it lists, in pages of two, an event stream, and an echo socket. */
const startSpaceServer = async ({ sessions, status = {} }) => {
  const { createUiAuth } = await import('../ui-auth/ui-auth.js');
  const auth = createUiAuth({ password: TOKEN, readSettingsFromDiskMigrated: async () => ({}) });
  // `heldLists`, when set, holds every first-page list request until the test releases it with 'ok' or 'fail'.
  const state = { eventStreams: [], controlStreams: [], taskTitle: '', sessions, listRequests: 0, heldLists: null };
  const app = express();
  app.post('/auth/session', express.json(), auth.handleSessionCreate);
  app.use('/api', auth.requireAuth);
  app.get('/api/session', async (req, res) => {
    state.listRequests += 1;
    if (state.heldLists && !req.query.cursor) {
      const outcome = await new Promise((release) => state.heldLists.push(release));
      if (outcome === 'fail') return res.status(500).end();
    }
    const start = Number.parseInt(req.query.cursor ?? '0', 10);
    const page = state.sessions.slice(start, start + 2);
    res.json({ data: page, cursor: { next: start + 2 < state.sessions.length ? String(start + 2) : undefined } });
  });
  app.get('/api/sessions/status', (_req, res) => res.json({ sessions: status }));
  app.get('/api/openchamber/space-task-title', (_req, res) => res.json({ title: state.taskTitle, by: 'user' }));
  app.get('/api/terminal/sessions', (_req, res) => res.json([]));
  app.get('/api/openchamber/events', (req, res) => {
    res.setHeader('content-type', 'text/event-stream');
    res.flushHeaders();
    res.write(':ready\n\n');
    state.controlStreams.push(res);
    req.on('close', () => { state.controlStreams.splice(state.controlStreams.indexOf(res), 1); });
  });
  app.get('/api/event', (req, res) => {
    res.setHeader('content-type', 'text/event-stream');
    res.flushHeaders();
    res.write(':ready\n\n');
    state.eventStreams.push(res);
    req.on('close', () => { state.eventStreams.splice(state.eventStreams.indexOf(res), 1); });
  });
  const server = http.createServer(app);
  const wsServer = new WebSocketServer({ noServer: true });
  wsServer.on('connection', (socket) => { socket.on('message', (data) => socket.send(`echo:${data}`)); });
  server.on('upgrade', (req, socket, head) => {
    void auth.ensureSessionToken(req, null).then((token) => {
      if (!token || new URL(req.headers.origin ?? 'http://x').host !== req.headers.host) { socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n'); socket.destroy(); return; }
      wsServer.handleUpgrade(req, socket, head, (ws) => wsServer.emit('connection', ws, req));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  servers.push(server);
  return { port: server.address().port, state, wsServer, server };
};

const fakePlace = (spaces) => ({
  id: 'fake',
  check: async () => ({ available: true }),
  create: async () => {},
  list: async () => Array.from(spaces.entries(), ([id, space]) => ({ id, name: id, project: space.project ?? 'p', created: '', state: space.state ?? (space.running ? 'running' : 'exited'), orphans: [], damaged: false, missing: [] })),
  exec: async (_spaceId, argv) => (argv[0] === IMAGE_CAT ? { code: 0, stdout: `${TOKEN}\n`, stderr: '' } : { code: 127, stdout: '', stderr: 'not found' }),
  execArgv: async () => [],
  connect: async (spaceId) => {
    const space = spaces.get(spaceId);
    if (!space) throw new SpaceError('space_not_found', 'gone');
    if (!space.running) throw new SpaceError('space_not_running', `Space ${spaceId} is stopped`);
    return net.connect({ host: '127.0.0.1', port: space.port });
  },
  stop: async (spaceId) => { spaces.get(spaceId).running = false; },
  start: async (spaceId) => { spaces.get(spaceId).running = true; },
  remove: async (spaceId) => ({ removed: spaces.delete(spaceId) ? [{ kind: 'container', name: spaceResourceName(spaceId, ROLE_SPACE) }] : [], failed: [] }),
  verify: async () => [],
});

/** Wraps the place's list: after `hold(call)`, the `call`-th list from then on waits, once the place answered, until the test calls the release it adds to `held`. */
const holdLists = (place) => {
  const list = place.list;
  const held = [];
  let callsUntilHeld = 0;
  place.list = async () => {
    callsUntilHeld -= 1;
    const hold = callsUntilHeld === 0;
    const listed = await list();
    if (hold) await new Promise((resolve) => { held.push(resolve); });
    return listed;
  };
  return { held, hold: (call = 1) => { callsUntilHeld = call; } };
};

describe('createSpacesHost: sessions and events', () => {
  const logs = [];
  const logger = { warn: (line) => logs.push(line) };
  afterEach(() => { logs.length = 0; });

  it('owns task-title updates from an authenticated space stream and keeps user ownership on the host', async () => {
    const space = await startSpaceServer({ sessions: [] });
    space.state.taskTitle = 'Seed';
    const spaces = new Map([[ID, { port: space.port, running: true, project: hashProjectDirectory('/home/me/project') }]]);
    const dataDir = temporary();
    const records = createSpaceRecords({ dataDir });
    records.write(ID, { placeId: 'fake', name: 'Space', network: { mode: 'open' }, repository: '/home/me/project', spacePath: `/spaces/${ID}/project` });
    const host = createSpacesHost({ dataDir, place: fakePlace(spaces), logger, setTimer: () => null, clearTimer: () => {}, listProjectDirectories: async () => ['/home/me/project'] });
    hosts.push(host);
    const hub = createGlobalMessageStreamHub({ buildOpenCodeUrl: (p) => `http://127.0.0.1:1${p}`, getOpenCodeAuthHeaders: () => ({}), deltaCoalesceWindowMs: 0, fetchImpl: async () => { throw new Error('no host upstream'); } });
    const received = [];
    hub.subscribeEvent((event) => received.push(event), { spaces: true });
    await host.startEvents(hub, { broadcastUiEvent: () => {} });
    expect(await until(() => records.read(ID).record.taskTitle?.title === 'Seed')).toBe(true);
    const emit = (spaceId, title) => space.state.controlStreams[0].write(`data: ${JSON.stringify({ type: 'openchamber:space-task-title.updated', properties: { spaceId, title, by: 'user' } })}\n\n`);
    emit(OTHER, 'Spoofed space');
    emit(ID, `\u001b\u202e${'x'.repeat(130)}\nSecond line`);
    expect(await until(() => records.read(ID).record.taskTitle?.title === 'x'.repeat(120))).toBe(true);
    expect(records.read(ID).record.taskTitle.by).toBe('agent');
    expect(received.filter((event) => event.payload.type === 'openchamber:space-task-title.updated').map((event) => event.payload.properties.taskTitle.title)).toEqual(['Seed', 'x'.repeat(120)]);
    await host.journey.setTaskTitle(ID, 'User owns this');
    emit(ID, 'Agent replacement');
    space.state.controlStreams[0].end();
    expect((await host.mergeSessionList({ data: [], cursor: {} })).spaces[0].taskTitle).toEqual({ title: 'User owns this', by: 'user' });
    spaces.get(ID).running = false;
    expect((await host.journey.listSpaces())[0].taskTitle).toEqual({ title: 'User owns this', by: 'user' });
  });

  it('marks a space of a project in a subfolder of its repository with the folder code in made for it', async () => {
    const space = await startSpaceServer({ sessions: [] });
    const project = '/home/me/mono/packages/app';
    const spaces = new Map([[ID, { port: space.port, running: true, project: hashProjectDirectory(project) }], [OTHER, { port: space.port, running: true, project: hashProjectDirectory(project) }]]);
    const dataDir = temporary();
    const records = createSpaceRecords({ dataDir });
    records.write(ID, { placeId: 'fake', network: { mode: 'open' }, repository: project, spacePath: `/spaces/${ID}/mono`, projectPath: `/spaces/${ID}/mono/packages/app` });
    // A record from before code in's project path was kept names the repository's folder.
    records.write(OTHER, { placeId: 'fake', network: { mode: 'open' }, repository: project, spacePath: `/spaces/${OTHER}/mono` });
    const host = createSpacesHost({ dataDir, place: fakePlace(spaces), logger, setTimer: () => null, clearTimer: () => {}, listProjectDirectories: async () => [project] });
    hosts.push(host);
    expect((await host.mergeSessionList({ data: [], cursor: {} })).spaces).toEqual([
      expect.objectContaining({ id: ID, projectDirectory: project, directory: `/spaces/${ID}/mono/packages/app` }),
      expect.objectContaining({ id: OTHER, projectDirectory: project, directory: `/spaces/${OTHER}/mono` }),
    ]);
  });

  it('merges every reachable space\'s sessions after the host\'s, drops what a space may not claim, and keeps a stopped space\'s last list as stale', async () => {
    const first = await startSpaceServer({ sessions: [
      { id: 'a1', location: { directory: `/spaces/${ID}/repo` }, title: 'one', permissions: { x: 1 } },
      { id: 'a2', location: { directory: `/spaces/${ID}/repo/sub` }, title: 'two' },
      { id: 'a3', location: { directory: `/spaces/${ID}` }, title: 'three' },
      { id: 'host-1', location: { directory: `/spaces/${ID}/repo` }, title: 'a host session, claimed' },
      { id: 'a4', location: { directory: '/home/me/project' }, title: 'outside' },
    ] });
    // Two spaces that list the same id are read at the same time, so which one keeps it is not
    // fixed; that rule is proved in `space-sessions.test.js`, and here the two lists are apart.
    const second = await startSpaceServer({ sessions: [{ id: 'b1', location: { directory: `/spaces/${OTHER}/repo` } }] });
    // The first space was made for a registered project, the second for one this host no longer has.
    const spaces = new Map([[ID, { port: first.port, running: true, project: hashProjectDirectory('/home/me/project') }], [OTHER, { port: second.port, running: true }]]);
    const host = createSpacesHost({ dataDir: temporary(), place: fakePlace(spaces), logger, setTimer: () => null, clearTimer: () => {}, listProjectDirectories: async () => ['/home/me/project', '/home/me/other'] });
    hosts.push(host);
    const hostList = { data: [{ id: 'host-1', location: { directory: '/home/me' } }], cursor: {} };
    const first_mark = { id: ID, name: ID, taskTitle: null, state: 'complete', sessions: 3, projectDirectory: '/home/me/project', directory: `/spaces/${ID}/project` };
    const other_mark = (state, sessions) => ({ id: OTHER, name: OTHER, taskTitle: null, state, sessions, projectDirectory: null, directory: null });

    const merged = await host.mergeSessionList(hostList);
    expect(merged.data.map((item) => item.id)).toEqual(['host-1', 'a1', 'a2', 'a3', 'b1']);
    // Within two seconds a second merge serves the accepted lists without asking the spaces again.
    const pagesRead = first.state.listRequests;
    expect(pagesRead).toBe(3);
    expect((await host.mergeSessionList(hostList)).data.map((item) => item.id)).toEqual(['host-1', 'a1', 'a2', 'a3', 'b1']);
    expect(first.state.listRequests).toBe(pagesRead);
    await sleep(2_100);
    expect(merged.data[1]).not.toHaveProperty('permissions');
    expect(merged.spaces).toEqual([first_mark, other_mark('complete', 1)]);
    expect(logs.join('\n')).toContain('space_session_host_id');
    expect(logs.join('\n')).toContain('space_session_outside_root');
    expect(logs.join('\n')).not.toContain('a host session, claimed');

    // A stopped space takes the pooled streams with it: the stand-in drops its connections too.
    await host.manager.stopSpace({ placeId: 'fake', spaceId: OTHER });
    second.server.closeAllConnections();
    second.state.sessions.length = 0;
    const stale = await host.mergeSessionList(hostList);
    expect(stale.data.map((item) => item.id)).toEqual(['host-1', 'a1', 'a2', 'a3', 'b1']);
    expect(stale.spaces).toEqual([first_mark, other_mark('stale', 1)]);
    expect(logs.join('\n')).toContain(`the session list of space ${OTHER} did not come`);

    // A read that failed is not served for two seconds as the last good one would be. Two merges
    // overlap, as the sidebar's reload and an action's own read do: the first space answers the
    // earlier one, and the later one fails as a read during a restart does; the merge right after
    // asks the space again at once rather than serving the stale mark for the TTL.
    await host.manager.startSpace({ placeId: 'fake', spaceId: OTHER });
    await sleep(2_100);
    first.state.heldLists = [];
    const earlier = host.mergeSessionList(hostList);
    const later = host.mergeSessionList(hostList);
    await vi.waitFor(() => expect(first.state.heldLists.length).toBe(2));
    first.state.heldLists[0]('ok');
    await earlier;
    first.state.heldLists[1]('fail');
    first.state.heldLists = null;
    expect((await later).spaces[0].state).toBe('stale');
    const readsBefore = first.state.listRequests;
    expect((await host.mergeSessionList(hostList)).spaces[0].state).toBe('complete');
    expect(first.state.listRequests).toBeGreaterThan(readsBefore);

    // Back, and empty: an empty answer is an answer.
    await host.manager.startSpace({ placeId: 'fake', spaceId: OTHER });
    const empty = await host.mergeSessionList(hostList);
    expect(empty.spaces[1]).toEqual(other_mark('complete', 0));

    // A space that is gone is not listed; a host without spaces answers with the very same object.
    spaces.clear();
    await sleep(2_100);
    expect(await host.mergeSessionList(hostList)).toBe(hostList);
  }, 10_000);

  it('follows the spaces into the hub: their events arrive marked, the host\'s ids are learned from the hub, and sockets are forwarded', async () => {
    const space = await startSpaceServer({ sessions: [], status: { busy1: { status: 'busy' } } });
    const spaces = new Map([[ID, { port: space.port, running: true }]]);
    const host = createSpacesHost({ dataDir: temporary(), place: fakePlace(spaces), logger, setTimer: () => null, clearTimer: () => {} });
    hosts.push(host);
    const hub = createGlobalMessageStreamHub({ buildOpenCodeUrl: (p) => `http://127.0.0.1:1${p}`, getOpenCodeAuthHeaders: () => ({}), deltaCoalesceWindowMs: 0, fetchImpl: async () => { throw new Error('no host upstream here'); } });
    const received = [];
    hub.subscribeEvent((event) => received.push(event), { spaces: true });
    await host.startEvents(hub);
    expect(await until(() => space.state.eventStreams.length === 1)).toBe(true);
    expect(await until(() => received.some((event) => event.payload.type === 'session.status' && event.payload.data.sessionID === 'busy1'))).toBe(true);

    hub.injectEvent({ payload: { type: 'session.created', data: { sessionID: 'host-new' } }, directory: '/home/me', spaceId: null });
    space.state.eventStreams[0].write(`data: ${JSON.stringify({ id: 'e1', type: 'session.execution.started', data: { sessionID: 'host-new' } })}\n\n`);
    space.state.eventStreams[0].write(`data: ${JSON.stringify({ id: 'e2', type: 'session.execution.started', data: { sessionID: 'mine' }, location: { directory: `/spaces/${ID}/repo` } })}\n\n`);
    expect(await until(() => received.some((event) => event.payload.id === 'e2'))).toBe(true);
    expect(received.find((event) => event.payload.id === 'e2')).toMatchObject({ spaceId: ID, directory: `/spaces/${ID}/repo` });
    expect(received.some((event) => event.payload.id === 'e1')).toBe(false);
    expect(logs.join('\n')).toContain('space_event_host_session');

    const server = http.createServer((_req, res) => { res.statusCode = 404; res.end(); });
    servers.push(server);
    host.prepareUpgrades({ uiAuthController: { enabled: false }, isRequestOriginAllowed: async () => true });
    server.on('upgrade', host.upgradeHandler);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const socket = new WebSocket(`ws://127.0.0.1:${server.address().port}/api/spaces/${ID}/terminal/ws`, { headers: { origin: 'http://app.test' } });
    const echoed = await new Promise((resolve, reject) => {
      socket.on('open', () => socket.send('hi'));
      socket.on('message', (data) => resolve(data.toString('utf8')));
      socket.on('error', reject);
    });
    expect(echoed).toBe('echo:hi');
    socket.close();
    host.close();
    expect(await until(() => space.state.eventStreams.length === 0)).toBe(true);
    space.wsServer.close();
  });
});

describe('createSpacesHost: a place that cannot be asked', () => {
  it('keeps the recorded space in the list as unreachable, asks it nothing, keeps its last session list stale, and refuses requests to it at once', async () => {
    const logs = [];
    const logger = { warn: (line) => logs.push(line), info: (line) => logs.push(line) };
    const space = await startSpaceServer({ sessions: [{ id: 'a1', location: { directory: `/spaces/${ID}/repo` } }] });
    const spaces = new Map([[ID, { port: space.port, running: true, project: hashProjectDirectory('/home/me/project') }]]);
    const place = fakePlace(spaces);
    const asked = { connect: 0, exec: 0, list: 0 };
    const connect = place.connect;
    place.connect = (spaceId) => { asked.connect += 1; return connect(spaceId); };
    const exec = place.exec;
    place.exec = (...args) => { asked.exec += 1; return exec(...args); };
    const list = place.list;
    place.list = async () => { asked.list += 1; return list(); };
    const dataDir = temporary();
    const host = createSpacesHost({ dataDir, place, logger, setTimer: () => null, clearTimer: () => {}, listProjectDirectories: async () => ['/home/me/project'] });
    hosts.push(host);
    // The host wrote this record when it made the space: the place, the name, the time.
    fs.mkdirSync(path.join(dataDir, 'spaces', 'records'), { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'spaces', 'records', `${ID}.json`), JSON.stringify({ version: 1, placeId: 'fake', name: 'On the box', created: '2026-10-11T10:00:00.000Z', network: { mode: 'open', domains: [] }, repository: '/home/me/project', spacePath: `/spaces/${ID}/project` }));
    const hostList = { data: [], cursor: {} };
    const hub = createGlobalMessageStreamHub({ buildOpenCodeUrl: (p) => `http://127.0.0.1:1${p}`, getOpenCodeAuthHeaders: () => ({}), deltaCoalesceWindowMs: 0, fetchImpl: async () => { throw new Error('no host upstream here'); } });
    await host.startEvents(hub);
    expect(await until(() => space.state.eventStreams.length === 1)).toBe(true);

    // Reachable: the list comes from the place and the sessions from inside.
    expect((await host.mergeSessionList(hostList)).data.map((item) => item.id)).toEqual(['a1']);
    expect((await host.journey.listSpaces())[0]).toMatchObject({ id: ID, state: 'running' });
    const connectsWhileUp = asked.connect;
    expect(connectsWhileUp).toBeGreaterThan(0);

    // The machine goes away: the place cannot list.
    place.list = async () => { asked.list += 1; throw new SpaceError('place_unreachable', 'box did not answer'); };
    await sleep(2_100);
    expect((await host.journey.listSpaces())[0]).toMatchObject({ id: ID, name: 'On the box', state: 'unreachable', placeId: 'fake', projectDirectory: '/home/me/project' });
    const stale = await host.mergeSessionList(hostList);
    expect(stale.data.map((item) => item.id)).toEqual(['a1']);
    expect(stale.spaces).toEqual([{ id: ID, name: 'On the box', taskTitle: null, state: 'stale', sessions: 1, projectDirectory: '/home/me/project', directory: `/spaces/${ID}/project` }]);
    // The event connection is let go and not made again while the place is away.
    space.server.closeAllConnections();
    await host.startEvents(hub);
    await sleep(1_500);
    expect(space.state.eventStreams.length).toBe(0);
    // Nothing was asked of the space meanwhile: no connection for its sessions, its events or a request.
    const app = express();
    app.use(host.middleware);
    const server = http.createServer(app);
    servers.push(server);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const refused = await fetch(`http://127.0.0.1:${server.address().port}/api/spaces/${ID}/health`);
    expect(refused.status).toBe(503);
    expect(await refused.json()).toMatchObject({ code: 'place_unreachable' });
    expect(asked.connect).toBe(connectsWhileUp);
    expect(logs.filter((line) => line.includes('cannot be asked'))).toHaveLength(1);

    // A host that starts while the machine is away holds no token yet, and the token read is refused the same way, before the place is asked.
    const fresh = createSpacesHost({ dataDir, place, logger, setTimer: () => null, clearTimer: () => {}, listProjectDirectories: async () => ['/home/me/project'] });
    hosts.push(fresh);
    const freshApp = express();
    freshApp.use(fresh.middleware);
    const freshServer = http.createServer(freshApp);
    servers.push(freshServer);
    await new Promise((resolve) => freshServer.listen(0, '127.0.0.1', resolve));
    const execsBefore = asked.exec;
    const refusedFresh = await fetch(`http://127.0.0.1:${freshServer.address().port}/api/spaces/${ID}/health`);
    expect(refusedFresh.status).toBe(503);
    expect(await refusedFresh.json()).toMatchObject({ code: 'place_unreachable' });
    expect(asked.exec).toBe(execsBefore);
    expect(asked.connect).toBe(connectsWhileUp);
  }, 10_000);

  it('answers a space whose container a delete removed as gone while another place cannot be asked, also over two deletes, and keeps retryable one its place no longer lists, with or without its record, and one whose delete removed nothing', async () => {
    const space = await startSpaceServer({ sessions: [] });
    const UNRECORDED = '5d1b7c2e9a40';
    const SWITCHED = 'c0ffee0c0ffe';
    const PARTIAL = 'feedfacefeed';
    const spaces = new Map([ID, OTHER, UNRECORDED, SWITCHED, PARTIAL].map((spaceId) => [spaceId, { port: space.port, running: true }]));
    const place = fakePlace(spaces);
    let time = 1_000_000;
    const dataDir = temporary();
    const host = createSpacesHost({ dataDir, place, sshDockerHost: 'ssh://me@box', runCommand: async () => { throw new SpaceError('place_unreachable', 'box did not answer'); }, openCommandStream: () => { throw new SpaceError('place_unreachable', 'box did not answer'); }, now: () => time, logger: { warn: () => {}, info: () => {} } });
    hosts.push(host);
    // The host wrote these records when it made the spaces.
    for (const spaceId of [ID, OTHER, SWITCHED, PARTIAL]) createSpaceRecords({ dataDir }).write(spaceId, { placeId: 'fake', network: { mode: 'open', domains: [] } });
    const listTerminals = await serveTerminalLists(host);
    const reached = await listTerminals(ID);
    expect(reached).toEqual([200, undefined]);
    // The journey removes the first space; then the Docker CLI switches to a daemon that never held the others.
    expect(await host.journey.removeSpace(ID, { allowUnsaved: true })).toMatchObject({ removed: true });
    spaces.delete(OTHER);
    spaces.delete(UNRECORDED);
    time += 3_000;
    expect(await listTerminals(ID)).toEqual([404, 'space_removed']);
    expect(await listTerminals(OTHER)).toEqual([503, 'place_unreachable']);
    expect(await listTerminals(UNRECORDED)).toEqual([503, 'place_unreachable']);
    // A delete removes the space's container but not its busy volume, and the next delete removes the volume alone.
    place.remove = async (spaceId) => ({ removed: [{ kind: 'container', name: spaceResourceName(spaceId, ROLE_SPACE) }], failed: [{ kind: 'volume', name: 'home', message: 'volume is in use' }] });
    expect(await host.journey.removeSpace(PARTIAL, { allowUnsaved: true })).toMatchObject({ removed: false });
    place.remove = async (spaceId) => {
      spaces.delete(spaceId);
      return { removed: [{ kind: 'volume', name: 'home' }], failed: [] };
    };
    expect(await host.journey.removeSpace(PARTIAL, { allowUnsaved: true })).toMatchObject({ removed: true });
    time += 3_000;
    expect(await listTerminals(PARTIAL)).toEqual([404, 'space_removed']);
    // The Docker CLI switches to another daemon in the middle of a delete: the delete finds nothing there and removes nothing.
    place.remove = async (spaceId) => {
      spaces.delete(spaceId);
      return { removed: [], failed: [] };
    };
    expect(await host.journey.removeSpace(SWITCHED, { allowUnsaved: true })).toMatchObject({ removed: true });
    time += 3_000;
    expect(await listTerminals(SWITCHED)).toEqual([503, 'place_unreachable']);
    // A place that lists the removed space again outweighs the removal.
    spaces.set(ID, { port: space.port, running: true });
    time += 3_000;
    expect(await listTerminals(ID)).toEqual(reached);
  });

  // Deleting the record fails through a directory the host may not write to, which Windows and root do not refuse.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('tells the browsers to read a removed space again when its place goes away before the next follow pass and its record survived', async () => {
    const space = await startSpaceServer({ sessions: [] });
    const spaces = new Map([[ID, { port: space.port, running: true }]]);
    const place = fakePlace(spaces);
    let time = 1_000_000;
    const dataDir = temporary();
    const host = createSpacesHost({ dataDir, place, now: () => time, logger: { warn: () => {}, info: () => {} }, setTimer: () => null, clearTimer: () => {} });
    hosts.push(host);
    createSpaceRecords({ dataDir }).write(ID, { placeId: 'fake', network: { mode: 'open', domains: [] } });
    const listTerminals = await serveTerminalLists(host);
    const notices = await followSpaces(host);
    expect(await until(() => notices.includes(ID))).toBe(true);
    const before = notices.length;
    // The place removes the space and then stops answering, and the host cannot write its data directory: the record stays, so the space is remembered as unreachable, and the removal note is not kept on disk.
    const remove = place.remove;
    place.remove = async (spaceId) => {
      const result = await remove(spaceId);
      place.list = async () => { throw new SpaceError('place_unreachable', 'docker did not answer'); };
      for (const folder of ['spaces', path.join('spaces', 'records')]) fs.chmodSync(path.join(dataDir, folder), 0o500);
      return result;
    };
    try {
      expect(await host.journey.removeSpace(ID, { allowUnsaved: true })).toMatchObject({ removed: true });
      expect(await until(() => notices.length > before)).toBe(true);
      expect(notices.slice(before)).toEqual([ID]);
      expect(await host.journey.listSpaces()).toMatchObject([{ id: ID, state: 'unreachable' }]);
      time += 3_000;
      expect(await listTerminals(ID)).toEqual([404, 'space_removed']);
    } finally {
      for (const folder of ['spaces', path.join('spaces', 'records')]) fs.chmodSync(path.join(dataDir, folder), 0o700);
    }
  });

  it('tells the browsers to read a space again when its delete removed the container and left a busy volume, and answers it 404 until a place finds its container again', async () => {
    const space = await startSpaceServer({ sessions: [] });
    const spaces = new Map([[ID, { port: space.port, running: true }]]);
    const place = fakePlace(spaces);
    let time = 1_000_000;
    const host = createSpacesHost({ dataDir: temporary(), place, now: () => time, logger: { warn: () => {}, info: () => {} }, setTimer: () => null, clearTimer: () => {} });
    hosts.push(host);
    const listTerminals = await serveTerminalLists(host);
    const notices = await followSpaces(host);
    expect(await until(() => notices.includes(ID))).toBe(true);
    const reached = await listTerminals(ID);
    expect(reached).toEqual([200, undefined]);
    const before = notices.length;
    // Docker then holds only the busy volume and lists the space as missing.
    place.remove = async (spaceId) => {
      spaces.set(spaceId, { state: 'missing' });
      return { removed: [{ kind: 'container', name: spaceResourceName(spaceId, ROLE_SPACE) }], failed: [{ kind: 'volume', name: 'home', message: 'volume is in use' }] };
    };
    expect(await host.journey.removeSpace(ID, { allowUnsaved: true })).toMatchObject({ removed: false });
    expect(await until(() => notices.length > before)).toBe(true);
    expect(notices.slice(before)).toEqual([ID]);
    // The leftover stays on the Spaces page for a delete once the volume is free.
    expect(await host.journey.listSpaces()).toMatchObject([{ id: ID, state: 'missing' }]);
    time += 3_000;
    expect(await listTerminals(ID)).toEqual([404, 'space_removed']);
    // A place that lists the space's container again outweighs the note.
    spaces.set(ID, { port: space.port, running: true });
    time += 3_000;
    expect(await listTerminals(ID)).toEqual(reached);
  });

  it('answers a space it removed 404 even when its record survived and its place went away, and keeps one whose record was only forgotten retryable', async () => {
    const space = await startSpaceServer({ sessions: [] });
    const spaces = new Map([[ID, { port: space.port, running: true }]]);
    const place = fakePlace(spaces);
    let time = 1_000_000;
    const dataDir = temporary();
    const host = createSpacesHost({ dataDir, place, now: () => time, logger: { warn: () => {}, info: () => {} } });
    hosts.push(host);
    const records = createSpaceRecords({ dataDir });
    records.write(ID, { placeId: 'fake', network: { mode: 'open', domains: [] } });
    // A space made on an SSH machine the settings no longer name: deleting it forgets the record and nothing else.
    records.write(OTHER, { placeId: 'docker-ssh', network: { mode: 'open', domains: [] } });
    const listTerminals = await serveTerminalLists(host);
    expect(await host.journey.removeSpace(ID, { allowUnsaved: true })).toMatchObject({ removed: true });
    // Deleting its record failed, so the record is still there.
    records.write(ID, { placeId: 'fake', network: { mode: 'open', domains: [] } });
    expect(await host.journey.removeSpace(OTHER, { allowUnsaved: true })).toMatchObject({ removed: false });
    // This computer's Docker stops answering.
    place.list = async () => { throw new SpaceError('place_unreachable', 'docker did not answer'); };
    time += 3_000;
    expect(await listTerminals(ID)).toEqual([404, 'space_removed']);
    expect(await listTerminals(OTHER)).toEqual([503, 'place_unreachable']);
  });

  it('answers a space removed before the host was replaced as removed, also on a host built while the delete finished, and one a healthy place only stops listing as not found, which is no removal, before and after the replacement', async () => {
    const space = await startSpaceServer({ sessions: [] });
    const spaces = new Map([ID, OTHER].map((spaceId) => [spaceId, { port: space.port, running: true }]));
    const place = fakePlace(spaces);
    let time = 1_000_000;
    const dataDir = temporary();
    const hostOn = () => {
      const host = createSpacesHost({ dataDir, place, now: () => time, logger: { warn: () => {}, info: () => {} } });
      hosts.push(host);
      return host;
    };
    const first = hostOn();
    // Turning Isolated Spaces off and on builds the next host while a delete on the first may still finish.
    const next = hostOn();
    let listTerminals = await serveTerminalLists(first);
    expect(await listTerminals(OTHER)).toEqual([200, undefined]);
    expect(await first.journey.removeSpace(ID, { allowUnsaved: true })).toMatchObject({ removed: true });
    // The Docker CLI switches to another daemon that never held the other space; every place answers.
    spaces.delete(OTHER);
    time += 3_000;
    expect(await listTerminals(OTHER)).toEqual([404, 'space_not_found']);
    // The hub restarts, or the Machine field changes, before a browser that missed the removal reads again.
    first.close();
    for (const host of [next, hostOn()]) {
      listTerminals = await serveTerminalLists(host);
      expect(await listTerminals(ID)).toEqual([404, 'space_removed']);
      expect(await listTerminals(OTHER)).toEqual([404, 'space_not_found']);
    }
    spaces.set(OTHER, { port: space.port, running: true });
    time += 3_000;
    expect(await listTerminals(OTHER)).toEqual([200, undefined]);
  });

  it('answers the oldest of 201 removed spaces as removed on a host that replaced the one that removed them', async () => {
    const space = await startSpaceServer({ sessions: [] });
    const ids = Array.from({ length: 201 }, (_, index) => index.toString(16).padStart(12, '0'));
    const spaces = new Map(ids.map((spaceId) => [spaceId, { port: space.port, running: true }]));
    const place = fakePlace(spaces);
    const dataDir = temporary();
    const first = createSpacesHost({ dataDir, place, logger: { warn: () => {}, info: () => {} } });
    hosts.push(first);
    for (const spaceId of ids) await first.journey.removeSpace(spaceId, { allowUnsaved: true });
    first.close();
    const next = createSpacesHost({ dataDir, place, logger: { warn: () => {}, info: () => {} } });
    hosts.push(next);
    const listTerminals = await serveTerminalLists(next);
    expect(await listTerminals(ids[0])).toEqual([404, 'space_removed']);
  }, 30_000);

  // Writing the third space's marker fails through a directory the host may not write to, which Windows and root do not refuse.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('tells the browsers, when a Machine change replaces the host, of every space the old host removed, also one whose removal its follower had not seen yet or whose marker it could not write, and not of a space a list only missed', async () => {
    const THIRD = 'c0ffee0c0ffe';
    const space = await startSpaceServer({ sessions: [] });
    const spaces = new Map([ID, OTHER, THIRD].map((spaceId) => [spaceId, { port: space.port, running: true }]));
    const place = fakePlace(spaces);
    const lists = holdLists(place);
    let time = 1_000_000;
    const dataDir = temporary();
    const passes = [];
    const build = () => {
      const host = createSpacesHost({ dataDir, place, now: () => time, logger: { warn: () => {}, info: () => {} }, setTimer: (pass) => { passes.push(pass); return null; }, clearTimer: () => {} });
      hosts.push(host);
      return host;
    };
    let current = build();
    const notices = await followSpaces(current);
    const firstPasses = passes.splice(0);
    const controller = createSwitchController({ getHost: () => current, setHost: (next) => { current = next; }, buildHost: async () => build(), startHost: (made) => { void followSpaces(made); }, persist: async () => {} });
    const listTerminals = await serveTerminalLists({ middleware: (req, res, next) => current.middleware(req, res, next) });
    expect(await until(() => notices.length === 3)).toBe(true);
    // One space is removed, and the Docker CLI switches to a daemon that never held another; the follower tells the browsers of both.
    spaces.delete(OTHER);
    expect(await current.journey.removeSpace(ID, { allowUnsaved: true })).toMatchObject({ removed: true });
    expect(await until(() => notices.length === 5)).toBe(true);
    // The host's periodic passes read a list that still holds the third space and are still waiting for it when that space is removed and the Machine changes.
    time += 3_000;
    lists.hold();
    for (const pass of firstPasses) pass();
    expect(await until(() => lists.held.length === 1)).toBe(true);
    const markers = path.join(dataDir, 'spaces', 'removed');
    fs.chmodSync(markers, 0o500);
    try {
      expect(await current.journey.removeSpace(THIRD, { allowUnsaved: true })).toMatchObject({ removed: true });
      const before = notices.length;
      await controller.setMachine('nobody@box');
      expect(notices.slice(before).sort()).toEqual([ID, THIRD].sort());
    } finally {
      fs.chmodSync(markers, 0o700);
    }
    expect(fs.existsSync(path.join(markers, THIRD))).toBe(false);
    for (const release of lists.held) release();
    expect(await listTerminals(THIRD)).toEqual([404, 'space_removed']);
    expect(await listTerminals(ID)).toEqual([404, 'space_removed']);
    expect(await listTerminals(OTHER)).toEqual([404, 'space_not_found']);
  });

  it('follows no space once closed, also when a list it was reading for either lookup of a follow pass arrives after', async () => {
    for (const heldCall of [1, 2]) {
      const space = await startSpaceServer({ sessions: [] });
      const place = fakePlace(new Map([[ID, { port: space.port, running: true }]]));
      const lists = holdLists(place);
      let time = 1_000_000;
      let clock = () => time;
      const passes = [];
      const host = createSpacesHost({ dataDir: temporary(), place, now: () => clock(), logger: { warn: () => {}, info: () => {} }, setTimer: (pass) => { passes.push(pass); return null; }, clearTimer: () => {} });
      hosts.push(host);
      const notices = await followSpaces(host);
      expect(await until(() => space.state.eventStreams.length === 1 && notices.length === 1)).toBe(true);
      // Every clock read is past the list cache, so the pass lists for the space ids and again for the places that cannot be asked; one of the two lists is held.
      clock = () => (time += 3_000);
      lists.hold(heldCall);
      for (const pass of passes) pass();
      expect(await until(() => lists.held.length === 1)).toBe(true);
      clock = () => time;
      host.close();
      expect(await until(() => space.state.eventStreams.length === 0)).toBe(true);
      for (const release of lists.held) release();
      await sleep(500);
      expect(space.state.eventStreams).toHaveLength(0);
      expect(notices).toHaveLength(1);
    }
  });

  it('tells the browsers of a removal that lands while a list read before it is still on its way', async () => {
    const space = await startSpaceServer({ sessions: [] });
    const place = fakePlace(new Map([[ID, { port: space.port, running: true }]]));
    const lists = holdLists(place);
    let time = 1_000_000;
    const passes = [];
    const host = createSpacesHost({ dataDir: temporary(), place, now: () => time, logger: { warn: () => {}, info: () => {} }, setTimer: (pass) => { passes.push(pass); return null; }, clearTimer: () => {} });
    hosts.push(host);
    const notices = await followSpaces(host);
    expect(await until(() => notices.length === 1)).toBe(true);
    time += 3_000;
    lists.hold();
    for (const pass of passes) pass();
    expect(await until(() => lists.held.length === 1)).toBe(true);
    expect(await host.journey.removeSpace(ID, { allowUnsaved: true })).toMatchObject({ removed: true });
    for (const release of lists.held) release();
    expect(await until(() => notices.length === 2)).toBe(true);
    expect(notices).toEqual([ID, ID]);
  });

  it('drops a waiting notice when the host closes or the switch turns off', async () => {
    const space = await startSpaceServer({ sessions: [] });
    for (const end of ['stay open', 'close', 'switch off']) {
      const spaces = new Map([[ID, { port: space.port, running: true }]]);
      let current = createSpacesHost({ dataDir: temporary(), place: fakePlace(spaces), logger: { warn: () => {}, info: () => {} }, setTimer: () => null, clearTimer: () => {} });
      hosts.push(current);
      const notices = await followSpaces(current);
      expect(await until(() => notices.length === 1)).toBe(true);
      // Within a second of that notice, the notice of the removal waits for the end of the second.
      expect(await current.journey.removeSpace(ID, { allowUnsaved: true })).toMatchObject({ removed: true });
      await sleep(100);
      expect(notices).toHaveLength(1);
      if (end === 'close') current.close();
      if (end === 'switch off') await createSwitchController({ getHost: () => current, setHost: (next) => { current = next; }, buildHost: async () => null, startHost: () => {}, persist: async () => {} }).setSwitch(false);
      await sleep(1_200);
      expect(notices).toHaveLength(end === 'stay open' ? 2 : 1);
    }
  });
});
