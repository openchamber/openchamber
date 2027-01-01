// A machine's event and control streams against stand-in SSE answers and the real global hub.

import { shortenTimer } from '../../../test/short-deadlines.js';
import { PassThrough, Readable } from 'node:stream';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createGlobalMessageStreamHub } from '../event-stream/global-hub.js';
import { NODE_CONTROL_PATH, NODE_EVENT_PATH, createNodeEventSources } from './events.js';
import { createNodeSessions } from './sessions.js';

const NODE = 'a1b2c3d4e5f6';
const KEY = `/nodes/${NODE}/home/me/repo`;

const sse = () => {
  const body = new PassThrough();
  return { body, answer: { status: 200, headers: { 'content-type': 'text/event-stream' }, body } };
};
const send = (stream, payload) => stream.write(`data: ${JSON.stringify(payload)}\n\n`);

const waiter = () => {
  const pending = [];
  const seen = [];
  return {
    push(value) {
      seen.push(value);
      for (const entry of [...pending]) {
        if (!entry.match(value)) continue;
        pending.splice(pending.indexOf(entry), 1);
        entry.resolve(value);
      }
    },
    next(match) {
      const found = seen.find(match);
      if (found) return Promise.resolve(found);
      return new Promise((resolve) => { pending.push({ match, resolve }); });
    },
    seen,
  };
};

let close = () => undefined;
afterEach(() => { close(); vi.useRealTimers(); vi.restoreAllMocks(); });

const start = ({ route = 'ssh', pending = undefined, readStatus, now } = {}) => {
  const hub = createGlobalMessageStreamHub({
    buildOpenCodeUrl: (path) => `http://127.0.0.1:1${path}`,
    getOpenCodeAuthHeaders: () => ({}),
    deltaCoalesceWindowMs: 0,
    fetchImpl: async () => { throw new Error('the host upstream is not part of this test'); },
  });
  const streams = { event: null, control: null };
  const statuses = [];
  const control = { connected: [] };
  const reread = [];
  const host = {
    known: async () => [{ id: NODE, name: 'island', serverId: 'srv', source: 'ssh', routes: [], clientId: 'c', auto: true, satellite: [], addedAt: '', lastSeenAt: null, last: null }],
    liveOf: () => ({ reach: 'online', route, status: null, projects: null }),
    isWanted: () => false,
    request: async (_nodeId, request) => {
      if (request.path === NODE_EVENT_PATH) { const stream = sse(); streams.event = stream.body; return stream.answer; }
      if (request.path === NODE_CONTROL_PATH) { const stream = sse(); streams.control = stream.body; return stream.answer; }
      if (readStatus) return readStatus();
      return { status: 200, headers: { 'content-type': 'application/json' }, body: Readable.from([JSON.stringify({ sessions: { ses_busy: { status: 'busy' } }, pending })]) };
    },
    setControlConnected: (_nodeId, connected) => control.connected.push(connected),
    acceptStatus: (_nodeId, status) => { statuses.push(status); return true; },
    rereadProjects: (nodeId) => { reread.push(nodeId); },
    keepRelayProjectsFresh: () => undefined,
    onChange: (listener) => { host.changed = listener; return () => undefined; },
    isBlocked: () => false,
    want: () => undefined,
  };
  const sessions = createNodeSessions({ host, readHubProjects: async () => [], logger: { warn: () => undefined } });
  const injected = waiter();
  const ui = waiter();
  const local = [];
  const turnEnds = waiter();
  const seeded = waiter();
  hub.subscribeEvent((event) => injected.push(event), { remotes: true });
  hub.subscribeEvent((event) => local.push(event));
  const events = createNodeEventSources({ host, sessions, hub, broadcastUiEvent: (event) => ui.push(event), seedPending: (nodeId, requests, readStartedAt) => seeded.push({ nodeId, requests, readStartedAt }), onTurnEnd: (nodeId, turnEnd) => turnEnds.push({ nodeId, ...turnEnd }), logger: { warn: () => undefined }, now, stallTimeoutMs: 0, stateStallTimeoutMs: 0 });
  close = () => events.close();
  return { host, events, streams, injected, ui, local, statuses, control, turnEnds, sessions, seeded, reread };
};

describe('createNodeEventSources', () => {
  it('announces the list and connects streams when a relay-only machine becomes wanted', async () => {
    const { host, events, injected } = start({ route: 'relay' });
    await events.follow();
    expect(events.has(NODE)).toBe(false);
    host.isWanted = () => true;
    host.changed(NODE, true);
    await injected.next((event) => event.payload.properties?.state === 'list');
    await injected.next((event) => event.payload.properties?.state === 'connected');
    expect(events.has(NODE)).toBe(true);
  });
  it('follows a machine on a direct or SSH route, keys its events and marks them as the machine\'s', async () => {
    const { events, streams, injected, local, sessions } = start();
    await events.follow();
    const connected = await injected.next((event) => event.payload.type === 'openchamber:node-stream');
    expect(connected.payload.properties).toMatchObject({ nodeId: NODE, state: 'connected', wasReady: false });
    const seeded = await injected.next((event) => event.payload.type === 'session.status');
    expect(seeded.nodeId).toBe(NODE);

    send(streams.event, { type: 'session.updated', location: { directory: '/home/me/repo' }, data: { sessionID: 'ses_1', location: { directory: '/home/me/repo' } } });
    const updated = await injected.next((event) => event.payload.type === 'session.updated');
    expect(updated.nodeId).toBe(NODE);
    expect(updated.directory).toBe(KEY);
    expect(updated.payload.data.location.directory).toBe(KEY);
    sessions.index.acceptList(`node:${NODE}`, [{ id: 'ses_1', location: { directory: '/home/me/repo' }, title: 'Old' }], { complete: true });
    send(streams.event, { type: 'session.renamed', location: { directory: '/home/me/repo' }, data: { sessionID: 'ses_1', title: 'New' } });
    await injected.next((event) => event.payload.type === 'session.renamed');
    expect(sessions.index.snapshot()[0]).toMatchObject({ state: 'stale', records: [] });
    sessions.index.acceptList(`node:${NODE}`, [{ id: 'ses_1', location: { directory: '/home/me/repo' } }], { complete: true });
    send(streams.event, { type: 'session.execution.succeeded', location: { directory: '/home/me/repo' }, data: { sessionID: 'ses_1' } });
    await injected.next((event) => event.payload.type === 'session.execution.succeeded');
    expect(sessions.index.snapshot()[0]).toMatchObject({ state: 'stale', records: [] });
    expect(local).toEqual([]);
  });

  it('hands the hub what the machine still asks on connect, leaves out a hub session\'s, and has clients read again', async () => {
    const asked = (id, sessionID) => ({ permissions: [{ id, sessionID, action: 'bash' }], forms: [] });
    const { events, sessions, seeded, ui } = start({ pending: { ses_m: asked('per_1', 'ses_m'), ses_hub: asked('per_2', 'ses_hub') } });
    sessions.index.observeHostRecords([{ id: 'ses_hub' }]);
    const before = Date.now();
    await events.follow();
    const seed = await seeded.next(() => true);
    expect(seed.nodeId).toBe(NODE);
    expect(seed.requests).toEqual({ ses_m: asked('per_1', 'ses_m') });
    expect(seed.readStartedAt).toBeGreaterThanOrEqual(before);
    const ready = await ui.next((event) => event.type === 'openchamber:session-statuses-ready');
    expect(ready.properties.nodeId).toBe(NODE);
  });

  it('drops an event that names a space or another machine', async () => {
    const { events, streams, injected } = start();
    await events.follow();
    await injected.next((event) => event.payload.type === 'openchamber:node-stream');
    send(streams.event, { type: 'session.updated', location: { directory: '/nodes/0f0f0f0f0f0f/x' }, data: { sessionID: 'ses_x' } });
    send(streams.event, { type: 'session.updated', location: { directory: '/home/me/repo' }, data: { sessionID: 'ses_ok' } });
    await injected.next((event) => event.payload.data?.sessionID === 'ses_ok');
    expect(injected.seen.some((event) => event.payload.data?.sessionID === 'ses_x')).toBe(false);
  });

  it('retries a failed seed on a healthy stream and ignores a seed from the previous connection', async () => {
    vi.useFakeTimers();
    const old = new PassThrough();
    const answer = (status, body) => ({ status, headers: {}, body });
    const pending = (sessionID) => JSON.stringify({ pending: { [sessionID]: { forms: [{ id: 'q', sessionID }], permissions: [] } } });
    const readStatus = vi.fn()
      .mockReturnValueOnce(answer(503, Readable.from([])))
      .mockReturnValueOnce(answer(200, Readable.from([JSON.stringify({ pending: {}, complete: false })])))
      .mockReturnValueOnce(answer(200, old))
      .mockImplementation(() => answer(200, Readable.from([pending('current')])));
    const { events, streams, seeded } = start({ readStatus });
    await events.follow();
    await vi.advanceTimersByTimeAsync(0);
    const firstStream = streams.event;
    expect(readStatus).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(750);
    expect(readStatus).toHaveBeenCalledTimes(3);
    expect(streams.event).toBe(firstStream);

    firstStream.end();
    await vi.advanceTimersByTimeAsync(1_000);
    old.end(pending('stale'));
    await vi.advanceTimersByTimeAsync(0);
    expect(seeded.seen.map(({ requests }) => Object.keys(requests))).toEqual([['current']]);
  });

  it.each([
    { name: 'event', path: NODE_EVENT_PATH, greeting: 'server.connected' },
    { name: 'control', path: NODE_CONTROL_PATH, greeting: 'openchamber:event-stream-ready' },
  ])('backs off up to a minute while the $name stream breaks after its greeting, then starts over once it is healthy', async ({ name, path, greeting }) => {
    vi.useFakeTimers();
    const { host, events, streams } = start();
    const request = host.request;
    let opened = 0;
    host.request = async (nodeId, options) => {
      if (options.path === path) opened += 1;
      return request(nodeId, options);
    };
    const breakStream = (...types) => {
      for (const type of types) send(streams[name], { type });
      streams[name].end('data: {"type":"cut"');
    };
    const expectReconnectAfter = async (delay) => {
      const before = opened;
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(opened).toBe(before);
      await vi.advanceTimersByTimeAsync(1);
      expect(opened).toBe(before + 1);
    };

    await events.follow();
    await vi.advanceTimersByTimeAsync(0);
    for (const delay of [1_000, 2_000, 4_000, 8_000, 16_000, 32_000, 60_000, 60_000]) {
      breakStream(greeting);
      await expectReconnectAfter(delay);
    }
    breakStream(greeting, 'fixture.healthy');
    await expectReconnectAfter(1_000);
    breakStream(greeting);
    await expectReconnectAfter(2_000);
  });

  it('forwards only wait lists owned by the machine, including the last removal', async () => {
    const { events, streams, ui, sessions } = start();
    await events.follow();
    await ui.next((event) => event.type === 'openchamber:node-queue-stream');
    sessions.index.observeHostId('ses_local');
    const type = 'openchamber:extension-waits.updated';
    const wait = { waitId: 'wait_12345678', sessionID: 'ses_remote', directory: '/home/me/repo', source: 'timer', extension: 'OpenChamber', title: 'Timer', label: null, args: { minutes: 5 }, startedAt: 1, status: 'waiting' };
    const update = (revision, sessionID, waits) => send(streams.control, { type, properties: { revision, sessionID, waits } });
    update(1, 'ses_local', []);
    update(2, 'ses_remote', [{ ...wait, sessionID: 'ses_local' }]);
    update(3, 'ses_remote', [{ ...wait, directory: KEY }]);
    update(4, 'ses_remote', [wait]);
    update(5, 'ses_remote', []);
    send(streams.control, { type: 'openchamber:guests-changed', properties: {} });
    await ui.next((event) => event.type === 'openchamber:node-guests-changed');
    expect(ui.seen.filter((event) => event.type === type)).toEqual([]);
    expect(ui.seen.filter((event) => event.type === 'openchamber:node-extension-waits.updated').map((event) => event.properties)).toEqual([
      { nodeId: NODE, revision: 4, sessionID: 'ses_remote', waits: [{ ...wait, directory: KEY }] },
      { nodeId: NODE, revision: 5, sessionID: 'ses_remote', waits: [] },
    ]);
  });

  it('passes the accepted control events with keyed directories and takes the machine\'s status', async () => {
    shortenTimer(1_000, 20);
    const { events, streams, ui, statuses, control } = start();
    await events.follow();
    await ui.next((event) => event.type === 'openchamber:node-queue-stream');
    expect(control.connected).toEqual([true]);
    send(streams.control, { type: 'openchamber:message-queue.updated', properties: { revision: 3, session: { sessionId: 'ses_1', directory: '/home/me/repo', items: [], sendingId: null } } });
    const queue = await ui.next((event) => event.type === 'openchamber:message-queue.updated');
    expect(queue.properties).toEqual({ revision: 3, nodeId: NODE, session: { sessionId: 'ses_1', directory: KEY, items: [], sendingId: null } });
    send(streams.control, { type: 'openchamber:terminal-sessions-changed', properties: { nodeId: '0f0f0f0f0f0f', spaceId: 'f0f00f5875a1' } });
    await vi.waitFor(() => expect(ui.seen.filter((event) => event.type === 'openchamber:terminal-sessions-changed')).toEqual([
      { type: 'openchamber:terminal-sessions-changed', properties: { nodeId: NODE } },
      { type: 'openchamber:terminal-sessions-changed', properties: { nodeId: NODE } },
    ]), { timeout: 3_000 });
    send(streams.control, { type: 'openchamber:node.status', properties: { v: 1, slots: { total: 1, busy: 0, free: 1 } } });
    await vi.waitFor(() => expect(statuses).toHaveLength(1));
    expect(ui.seen.some((event) => event.type === 'openchamber:node-status')).toBe(false);
  });

  it('tells the window which machine changed its extensions, and never says the hub changed its own', async () => {
    const { events, streams, ui } = start();
    await events.follow();
    await ui.next((event) => event.type === 'openchamber:node-queue-stream');
    send(streams.control, { type: 'openchamber:guests-changed' });
    expect((await ui.next((event) => event.type === 'openchamber:node-guests-changed')).properties).toEqual({ nodeId: NODE });
    expect(ui.seen.some((event) => event.type === 'openchamber:guests-changed')).toBe(false);
  });

  it('tells the window which machine changed its sidebar marks, one notice for a burst and one after it', async () => {
    const { events, streams, ui } = start();
    await events.follow();
    await ui.next((event) => event.type === 'openchamber:node-queue-stream');
    for (let change = 0; change < 5; change += 1) {
      send(streams.control, { type: 'openchamber:guest-marks-changed', properties: { nodeId: 'ffffffffffff' } });
    }
    send(streams.control, { type: 'openchamber:guests-changed' });
    await ui.next((event) => event.type === 'openchamber:node-guests-changed');
    const notice = { type: 'openchamber:node-guest-marks-changed', properties: { nodeId: NODE } };
    const notices = () => ui.seen.filter((event) => event.type.endsWith('guest-marks-changed'));
    expect(notices()).toEqual([notice]);
    await vi.waitFor(() => expect(notices()).toEqual([notice, notice]), { timeout: 3_000 });
  });

  it('passes an extension\'s service event on as that machine\'s, never as one of the hub\'s own extensions', async () => {
    const { events, streams, ui } = start();
    await events.follow();
    await ui.next((event) => event.type === 'openchamber:node-queue-stream');
    send(streams.control, { type: 'openchamber:guest-service-event', properties: { guestId: 'tasks', topic: 'saved', data: { id: 7 }, nodeId: 'ffffffffffff' } });
    const event = await ui.next(({ type }) => type === 'openchamber:node-guest-service-event');
    expect(event.properties).toEqual({ nodeId: NODE, guestId: 'tasks', topic: 'saved', data: { id: 7 } });
    expect(ui.seen.some(({ type }) => type === 'openchamber:guest-service-event')).toBe(false);
  });

  it('keeps a sidebar settings change rereading projects beside a machine service event', async () => {
    const { events, streams, ui, reread } = start();
    await events.follow();
    await ui.next((event) => event.type === 'openchamber:node-queue-stream');
    send(streams.control, { type: 'openchamber:settings-changed', properties: { changedKeys: ['themeId'] } });
    send(streams.control, { type: 'openchamber:settings-changed', properties: { changedKeys: ['sidebarSections'] } });
    send(streams.control, { type: 'openchamber:guest-service-event', properties: { guestId: 'tasks', topic: 'saved', data: { id: 8 } } });
    const event = await ui.next(({ type }) => type === 'openchamber:node-guest-service-event');
    await vi.waitFor(() => expect(reread).toEqual([NODE]));
    expect(event.properties).toEqual({ nodeId: NODE, guestId: 'tasks', topic: 'saved', data: { id: 8 } });
  });

  it('forwards only own project knowledge changes with the authenticated machine ID', async () => {
    const { events, streams, ui } = start();
    await events.follow();
    await ui.next((event) => event.type === 'openchamber:node-queue-stream');
    const type = 'openchamber:project-context-changed';
    send(streams.control, { type, properties: { projectId: 'foreign-project', nodeId: 'ffffffffffff' } });
    send(streams.control, { type, properties: { projectId: 'own-project', ignored: 'not forwarded' } });
    const event = await ui.next((entry) => entry.type === type);
    expect(event.properties).toEqual({ nodeId: NODE, projectId: 'own-project' });
  });

  it('drops a service event that no extension could have sent, and counts it toward the rate', async () => {
    const { events, streams, ui } = start({ now: () => 1_000 });
    await events.follow();
    await ui.next((event) => event.type === 'openchamber:node-queue-stream');
    const emit = (properties) => send(streams.control, { type: 'openchamber:guest-service-event', properties: { guestId: 'tasks', topic: 't', data: null, ...properties } });
    const nested = (levels) => JSON.parse('['.repeat(levels) + ']'.repeat(levels));
    const bads = [{ guestId: 'node:ffffffffffff:tasks' }, { topic: '' }, { topic: 't'.repeat(65) }, { data: 'x'.repeat(64_001) }, { data: nested(65) }];
    for (const bad of bads) emit(bad);
    for (let index = 0; index < 200; index += 1) emit({ data: index });
    send(streams.control, { type: 'openchamber:guests-changed' });
    await ui.next((event) => event.type === 'openchamber:node-guests-changed');
    const data = ui.seen.filter(({ type }) => type === 'openchamber:node-guest-service-event').map(({ properties }) => properties.data);
    expect(data).toEqual(Array.from({ length: 120 - bads.length }, (_, index) => index));
  });

  it('takes a machine\'s turn end for a session it speaks for, and drops one for a hub session', async () => {
    const { events, streams, ui, turnEnds, sessions } = start();
    await events.follow();
    await ui.next((event) => event.type === 'openchamber:node-queue-stream');
    sessions.index.observeHostRecords([{ id: 'ses_hub' }]);
    const turnEnd = (sessionID) => ({ type: 'openchamber:node.turn-end', properties: { sessionID, messageID: 'msg_1', turnID: 'turn_1', kind: 'error', hub: 'hub-server-id', replyID: 'msg_reply', announcedAt: 1_000 } });
    send(streams.control, turnEnd('ses_hub'));
    send(streams.control, turnEnd('ses_machine'));
    const taken = await turnEnds.next(() => true);
    expect(taken).toEqual({ nodeId: NODE, sessionId: 'ses_machine', messageId: 'msg_1', turnId: 'turn_1', kind: 'error', hub: 'hub-server-id', replyId: 'msg_reply', announcedAt: 1_000 });
  });

  it.each(['overview', 'brief'])('relays a %s notice only for the claimed owner after a partial list and reconnect', async (view) => {
    shortenTimer(1_000, 20);
    const { events, streams, ui, sessions, injected } = start();
    await events.follow();
    await ui.next((event) => event.type === 'openchamber:node-queue-stream');
    sessions.index.observeHostRecords([{ id: 'ses_hub' }]);
    sessions.index.acceptList(`node:${NODE}`, [{ id: 'ses_lead', location: { directory: '/home/me/repo' } }], { complete: true });
    const other = '111111111111';
    sessions.index.acceptList(`node:${other}`, [{ id: 'ses_other', location: { directory: '/home/other/repo' } }], { complete: true });
    sessions.index.acceptList(`node:${NODE}`, [{ id: 'ses_newer', location: { directory: '/home/me/repo' } }], { complete: false });
    const firstControl = streams.control;
    firstControl.end();
    await vi.waitFor(() => {
      expect(streams.control).not.toBe(firstControl);
      expect(ui.seen.filter((event) => event.type === 'openchamber:node-queue-stream')).toHaveLength(2);
    }, { timeout: 2500 });
    const type = `openchamber:lead-${view}-changed`;
    const notice = (sessionId) => ({ type, properties: { sessionId, nodeId: other, brief: 'private' } });
    for (const id of ['ses_hub', 'ses_other', 'ses_unknown', '', 42, 'ses_lead']) send(streams.control, notice(id));
    send(streams.control, { type: 'openchamber:project-context-changed', properties: { projectId: 'sentinel' } });
    await ui.next((event) => event.properties.projectId === 'sentinel');
    expect(ui.seen.filter((event) => event.type.startsWith('openchamber:lead-'))).toEqual([{ type, properties: { sessionId: 'ses_lead' } }]);
    expect(injected.seen.some((event) => event.payload.type === type)).toBe(false);
    expect(sessions.index.claimedBy('ses_unknown')).toBeNull();
  });

  it('passes on a failed safety check only for a session the machine holds, with a bounded error', async () => {
    const { events, streams, ui, sessions, injected } = start();
    await events.follow();
    await ui.next((event) => event.type === 'openchamber:node-queue-stream');
    sessions.index.observeHostRecords([{ id: 'ses_hub' }]);
    sessions.index.acceptList(`node:${NODE}`, [{ id: 'ses_held', location: { directory: '/home/me/repo' } }], { complete: true });
    sessions.index.acceptList('node:111111111111', [{ id: 'ses_other', location: { directory: '/home/other/repo' } }], { complete: true });
    const type = 'openchamber:routing.safety-skipped';
    const skipped = (properties) => send(streams.control, { type, properties });
    for (const sessionId of ['ses_hub', 'ses_other', 'ses_unknown', '', 42]) skipped({ sessionId, directory: null, error: 'Jev responded 500' });
    for (const broken of [undefined, null, 42, { text: 'no' }]) skipped({ sessionId: 'ses_held', directory: null, error: broken });
    send(streams.control, { type });
    skipped({ sessionId: 'ses_held', directory: '/home/me/repo', error: 'Jev responded 500', nodeId: '111111111111' });
    skipped({ sessionId: 'ses_held', directory: null, error: 'x'.repeat(10_000) });
    send(streams.control, { type: 'openchamber:guests-changed' });
    await ui.next((event) => event.type === 'openchamber:node-guests-changed');
    expect(ui.seen.filter((event) => event.type === type)).toEqual([
      { type, properties: { sessionId: 'ses_held', error: 'Jev responded 500' } },
      { type, properties: { sessionId: 'ses_held', error: 'x'.repeat(300) } },
    ]);
    expect(injected.seen.some((event) => event.payload.type === type)).toBe(false);
    expect(sessions.index.claimedBy('ses_unknown')).toBeNull();
  });

  it('opens no streams for a relay-only machine nobody wants', async () => {
    const { events, streams } = start({ route: 'relay' });
    await events.follow();
    expect(events.has(NODE)).toBe(false);
    expect(streams.event).toBeNull();
  });
});
