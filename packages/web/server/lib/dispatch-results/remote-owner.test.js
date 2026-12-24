import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createDispatchOutboxStore } from '../node-self/outbox.js';
import { translateWireEvent } from '../event-stream/translate-v2.js';
import { createSessionMetadataStore } from '../openchamber-sessions/session-metadata-store.js';
import { ARCHIVED_NOTICE } from './result-text.js';
import { createDispatchResultsRuntime } from './runtime.js';

const HUB = 'hub-server-id-0123456789';
const temporaryDirectories = [];
const runtimes = [];

afterEach(async () => {
  const stopping = runtimes.splice(0);
  for (const runtime of stopping) runtime.stop();
  await Promise.all(stopping.map((runtime) => runtime.flush()));
  await Promise.all(temporaryDirectories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
});

const makeDataDir = async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-remote-owner-'));
  temporaryDirectories.push(directory);
  return directory;
};

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const remoteChild = (extra = {}) => ({
  id: 'ses_child',
  title: 'Fix the toolbar',
  metadata: { openchamber: { kind: 'operator-child', remoteOwner: { hub: HUB, hubLabel: 'Laptop', sessionId: 'ses_hubparent' }, report: { state: 'done', summary: 'Fixed', at: 5 } } },
  permissions: [{ action: 'openchamber_report', resource: '*', effect: 'allow' }],
  ...extra,
});

const finishedTurn = [
  { type: 'user', id: 'msg_u10', text: 'go', time: { created: 10 } },
  { type: 'assistant', id: 'msg_a20', content: [{ type: 'text', text: 'Toolbar fixed' }], time: { created: 20, completed: 21 } },
  { type: 'idle', id: 'msg_i30', outcome: 'succeeded', time: { created: 30 } },
];

const createOpenCode = (session = remoteChild()) => {
  const state = { session, records: [...finishedTurn], synthetic: [], active: {} };
  const fetchImpl = vi.fn(async (url, init = {}) => {
    const { pathname } = new URL(url);
    if (pathname === '/api/experimental/job') return json({ data: [] });
    if (pathname === '/api/session/active') return json({ data: state.active });
    if (pathname.endsWith('/synthetic') && init.method === 'POST') {
      state.synthetic.push(JSON.parse(init.body));
      return json({ data: {} });
    }
    if (pathname === '/api/session/ses_child/message') return json({ data: [...state.records].reverse(), cursor: {} });
    if (pathname === '/api/session/ses_child' && init.method === 'PATCH') return new Response(null, { status: 204 });
    if (pathname === '/api/session/ses_child') return state.session ? json(state.session) : json({ error: 'not found' }, 404);
    return json({ error: `unexpected ${pathname}` }, 404);
  });
  return { state, fetchImpl };
};

const seed = async (dataDir, entry = {}) => {
  await fs.writeFile(path.join(dataDir, 'dispatch-results.json'), JSON.stringify({ version: 1, entries: [{
    id: 'dispatch-remote', parentSessionId: 'ses_hubparent', sessionId: 'ses_child', dispatchedAt: 1, afterIdleId: null, follow: true, statusNote: true,
    remoteOwner: { hub: HUB, hubLabel: 'Laptop' }, ...entry,
  }] }));
};

const startRuntime = ({ dataDir, openCode, outbox, ...options }) => {
  let eventListener;
  const runtime = createDispatchResultsRuntime({
    globalEventHub: { subscribeEvent: (listener) => { eventListener = listener; return () => {}; }, subscribeStatus: () => () => {} },
    buildOpenCodeUrl: (fetchPath) => `http://opencode.test${fetchPath}`,
    getOpenCodeAuthHeaders: () => ({}),
    dataDir,
    fetchImpl: openCode.fetchImpl,
    quietMs: 0,
    retryDelayMs: () => 5,
    settleRecheckMs: 5,
    outbox: () => outbox,
    machineLabel: () => 'Box',
    ...options,
  });
  runtimes.push(runtime);
  runtime.start();
  return Object.assign(runtime, { emit: (wire) => eventListener({ translated: () => translateWireEvent(wire) }) });
};

const storedEntry = async (dataDir) => JSON.parse(await fs.readFile(path.join(dataDir, 'dispatch-results.json'), 'utf8')).entries[0];

const dyingOutbox = (store, { afterWrite }) => ({
  write: async (entry) => {
    if (afterWrite) await store.write(entry);
    throw new Error(afterWrite ? 'killed after the outbox write' : 'killed before the outbox write');
  },
});

describe('a session another machine runs', () => {
  it('writes a final takeover result when the hub did not ask to follow the child', async () => {
    const dataDir = await makeDataDir();
    const outbox = createDispatchOutboxStore({ dataDir });
    const openCode = createOpenCode();
    const runtime = startRuntime({ dataDir, openCode, outbox });
    const metadata = createSessionMetadataStore({
      dataDir,
      openCode: {
        read: async () => openCode.state.session.metadata,
        write: async (_id, next) => { openCode.state.session.metadata = next; },
      },
      prepareTakeover: (...args) => runtime.prepareTakeover?.(...args),
    });
    expect(runtime.pending()).toEqual([]);
    await metadata.setSessionMetadata('ses_child', { openchamber: { kind: null, remoteOwner: null, report: null, workState: 'open' } });

    expect(await outbox.list(HUB)).toMatchObject([{
      sessionId: 'ses_child', recipient: { kind: 'session', sessionId: 'ses_hubparent' },
      final: true, wake: false, metadata: { state: 'cancelled' }, text: expect.stringContaining('Taken over on Box'),
    }]);
  });

  it('delivers a standalone remote result once and neither watches nor owns later turns', async () => {
    const dataDir = await makeDataDir();
    const outbox = createDispatchOutboxStore({ dataDir });
    const openCode = createOpenCode(remoteChild({ metadata: {} }));
    const runtime = startRuntime({ dataDir, openCode, outbox });
    await runtime.register({ parentSessionId: 'ses_hubparent', sessionId: 'ses_child', dispatchedAt: 1, afterIdleId: null, remoteOwner: { hub: HUB, hubLabel: 'Laptop' }, follow: false });
    await vi.waitFor(async () => expect(await outbox.list(HUB)).toMatchObject([{ final: true, metadata: { state: 'completed' } }]));
    expect(runtime.pending()).toEqual([]);
  });

  it('publishes a final takeover result even if nobody has reconciled the new follower yet', async () => {
    const dataDir = await makeDataDir();
    const outbox = createDispatchOutboxStore({ dataDir });
    const openCode = createOpenCode(remoteChild({ metadata: {} }));
    openCode.state.records = [];
    const runtime = startRuntime({ dataDir, openCode, outbox });
    await runtime.register({ parentSessionId: 'ses_hubparent', sessionId: 'ses_child', dispatchedAt: 1, afterIdleId: null, remoteOwner: { hub: HUB, hubLabel: 'Laptop' }, follow: true });
    await vi.waitFor(async () => expect(await outbox.list(HUB)).toMatchObject([{ final: true, metadata: { state: 'cancelled' } }]));
    expect((await outbox.list(HUB))[0].text).toContain('Taken over on Box');
  });

  it('marks a deleted remote child’s cancellation final', async () => {
    const dataDir = await makeDataDir();
    await seed(dataDir);
    const outbox = createDispatchOutboxStore({ dataDir });
    startRuntime({ dataDir, openCode: createOpenCode(null), outbox });
    await vi.waitFor(async () => expect(await outbox.list(HUB)).toMatchObject([{ final: true, metadata: { state: 'cancelled' } }]));
  });

  it('puts its result in the outbox for that hub and never posts it here', async () => {
    const dataDir = await makeDataDir();
    await seed(dataDir);
    const outbox = createDispatchOutboxStore({ dataDir });
    const openCode = createOpenCode();
    startRuntime({ dataDir, openCode, outbox });

    await vi.waitFor(async () => expect(await outbox.list(HUB)).toHaveLength(1));
    const [entry] = await outbox.list(HUB);
    expect(entry).toMatchObject({ hub: HUB, recipient: { kind: 'session', sessionId: 'ses_hubparent' }, sessionId: 'ses_child', wake: true, acked: false, metadata: { state: 'completed', status: 'done' } });
    expect(entry.text).toContain('Toolbar fixed');
    expect(openCode.state.synthetic.filter((body) => body.metadata?.source === 'openchamber-session')).toEqual([]);
    expect(await outbox.list('another-hub-server-id-00')).toEqual([]);
    await vi.waitFor(async () => expect(await storedEntry(dataDir)).toMatchObject({ afterIdleId: 'msg_i30' }));
  });

  it('writes nothing to the outbox for a compaction OpenCode ran on the idle child', async () => {
    const dataDir = await makeDataDir();
    await seed(dataDir);
    const outbox = createDispatchOutboxStore({ dataDir });
    const openCode = createOpenCode();
    const runtime = startRuntime({ dataDir, openCode, outbox, waitGraceMs: 0 });
    await vi.waitFor(async () => expect(await storedEntry(dataDir)).toMatchObject({ afterIdleId: 'msg_i30' }));
    expect(await outbox.list(HUB)).toHaveLength(1);

    openCode.state.records.push({ type: 'compaction', id: 'msg_c40', status: 'completed', reason: 'manual', time: { created: 40 } }, { type: 'idle', id: 'msg_i41', outcome: 'succeeded', time: { created: 41 } });
    const messageReads = () => openCode.fetchImpl.mock.calls.filter(([url]) => new URL(url).pathname === '/api/session/ses_child/message').length;
    // Ticks of one session never overlap, so a second read means the tick behind the first one is over.
    const finishTick = async () => {
      for (let round = 0; round < 2; round += 1) {
        const before = messageReads();
        runtime.processPayload({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'idle' } } });
        await vi.waitFor(() => expect(messageReads()).toBeGreaterThan(before));
      }
      await runtime.flush();
    };
    await finishTick();
    expect(await outbox.list(HUB)).toHaveLength(1);
    expect(openCode.state.synthetic).toEqual([]);

    openCode.state.session.metadata.openchamber.report = { state: 'done', summary: 'Fixed again', at: 50, afterIdleId: 'msg_i41' };
    openCode.state.records.push(
      { type: 'user', id: 'msg_u45', text: 'once more', time: { created: 45 } },
      { type: 'assistant', id: 'msg_a50', content: [{ type: 'text', text: 'Second answer' }], time: { created: 50, completed: 51 } },
      { type: 'idle', id: 'msg_i55', outcome: 'succeeded', time: { created: 55 } },
    );
    await finishTick();
    await vi.waitFor(async () => expect(await storedEntry(dataDir)).toMatchObject({ afterIdleId: 'msg_i55' }));
    await finishTick();
    const results = await outbox.list(HUB);
    expect(results).toHaveLength(2);
    expect(results.filter(({ text }) => text.includes('Second answer'))).toHaveLength(1);
    expect(openCode.state.synthetic).toEqual([]);
  });

  it.each([
    ['before', false],
    ['after', true],
  ])('writes the result once when the machine dies %s the outbox write', async (_when, afterWrite) => {
    const dataDir = await makeDataDir();
    await seed(dataDir);
    const store = createDispatchOutboxStore({ dataDir });
    const first = startRuntime({ dataDir, openCode: createOpenCode(), outbox: dyingOutbox(store, { afterWrite }) });
    await vi.waitFor(async () => expect((await storedEntry(dataDir)).messageId).toMatch(/^msg_/));
    const minted = (await storedEntry(dataDir)).messageId;
    first.stop();
    await first.flush();

    startRuntime({ dataDir, openCode: createOpenCode(), outbox: store });
    await vi.waitFor(async () => expect(await storedEntry(dataDir)).toMatchObject({ afterIdleId: 'msg_i30' }));
    const entries = await store.list(HUB);
    expect(entries.map((entry) => entry.id)).toEqual([minted]);
    expect((await storedEntry(dataDir)).outgoing).toBeUndefined();
  });

  it('tells the hub once that the user took it over on this machine, then stops following it', async () => {
    const dataDir = await makeDataDir();
    await seed(dataDir, { afterIdleId: 'msg_i30' });
    const outbox = createDispatchOutboxStore({ dataDir });
    const openCode = createOpenCode();
    const runtime = startRuntime({ dataDir, openCode, outbox });
    await runtime.load();

    await vi.waitFor(() => expect(openCode.fetchImpl.mock.calls.some(([url]) => new URL(url).pathname === '/api/session/ses_child/message')).toBe(true));
    await runtime.flush();
    expect(runtime.pending()).toHaveLength(1);
    expect(await outbox.list(HUB)).toEqual([]);
    openCode.state.session.metadata = { openchamber: { workState: 'open' } };
    runtime.emit({ type: 'session.metadata.updated', data: { sessionID: 'ses_child', metadata: openCode.state.session.metadata } });
    await vi.waitFor(() => expect(runtime.pending()).toEqual([]));
    const entries = await outbox.list(HUB);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ final: true, metadata: { state: 'cancelled' } });
    expect(entries[0].text).toContain('Taken over on Box');
    expect(entries[0].text).toContain('state="cancelled"');
  });

  it('stops following an archived one without telling the hub it was taken over', async () => {
    const dataDir = await makeDataDir();
    await seed(dataDir, { afterIdleId: 'msg_i30' });
    const outbox = createDispatchOutboxStore({ dataDir });
    const runtime = startRuntime({ dataDir, openCode: createOpenCode(remoteChild({ time: { archived: 50 } })), outbox });
    await runtime.load();

    await vi.waitFor(() => expect(runtime.pending()).toEqual([]));
    expect(await outbox.list(HUB)).toEqual([]);
  });

  it('sends the hub the answer of a turn that ran at archiving, without closing the delegation', async () => {
    const dataDir = await makeDataDir();
    await seed(dataDir, { afterIdleId: 'msg_i30' });
    const outbox = createDispatchOutboxStore({ dataDir });
    const openCode = createOpenCode(remoteChild({ time: { archived: 50 } }));
    openCode.state.active = { ses_child: { type: 'running' } };
    const runtime = startRuntime({ dataDir, openCode, outbox });
    await vi.waitFor(() => expect(openCode.fetchImpl.mock.calls.some(([url]) => new URL(url).pathname === '/api/session/ses_child')).toBe(true));
    await runtime.flush();
    expect(await outbox.list(HUB)).toEqual([]);

    openCode.state.active = {};
    openCode.state.records.push(
      { type: 'assistant', id: 'msg_a40', content: [{ type: 'text', text: 'Menu fixed' }], time: { created: 40, completed: 41 } },
      { type: 'idle', id: 'msg_i50', outcome: 'succeeded', time: { created: 50 } },
    );
    runtime.processPayload({ type: 'session.status', properties: { sessionID: 'ses_child', status: { type: 'idle' } } });
    await vi.waitFor(() => expect(runtime.pending()).toEqual([]));
    const entries = await outbox.list(HUB);
    expect(entries).toEqual([expect.objectContaining({ wake: true, text: expect.stringContaining('Menu fixed'), metadata: expect.objectContaining({ status: 'done' }) })]);
    expect(entries[0].text).toContain('Status: done');
    expect(entries[0].text).toContain(ARCHIVED_NOTICE);
    expect(entries[0].final).toBeUndefined();
  });

  it.each([
    ['while its turn runs', true],
    ['while its last turn has no end record', false],
  ])('tells the hub once that the user took over an archived child %s', async (_, running) => {
    const dataDir = await makeDataDir();
    await seed(dataDir, { afterIdleId: 'msg_i30' });
    const outbox = createDispatchOutboxStore({ dataDir });
    const openCode = createOpenCode(remoteChild({ time: { archived: 50 } }));
    if (running) openCode.state.active = { ses_child: { type: 'running' } };
    openCode.state.records.push({ type: 'user', id: 'msg_u40', text: 'go on', time: { created: 40 } });
    const runtime = startRuntime({ dataDir, openCode, outbox });
    await vi.waitFor(() => expect(openCode.fetchImpl.mock.calls.some(([url]) => new URL(url).pathname === '/api/session/ses_child')).toBe(true));
    await runtime.flush();
    expect(runtime.pending()).toHaveLength(1);
    expect(await outbox.list(HUB)).toEqual([]);

    openCode.state.session.metadata = { openchamber: { workState: 'open' } };
    runtime.emit({ type: 'session.metadata.updated', data: { sessionID: 'ses_child', metadata: openCode.state.session.metadata } });
    await vi.waitFor(() => expect(runtime.pending()).toEqual([]));
    const entries = await outbox.list(HUB);
    expect(entries).toEqual([expect.objectContaining({ final: true, text: expect.stringContaining('Taken over on Box'), metadata: expect.objectContaining({ state: 'cancelled' }) })]);
  });

  it('tells the hub when a child is archived in an open wait, without closing the delegation', async () => {
    const dataDir = await makeDataDir();
    await seed(dataDir, { afterIdleId: 'msg_i30', waiting: { since: 0, at: 0, minutes: 1, waitingFor: 'make', summary: 'Building', checkIns: 0 } });
    const outbox = createDispatchOutboxStore({ dataDir });
    const runtime = startRuntime({ dataDir, openCode: createOpenCode(remoteChild({ time: { archived: 50 } })), outbox });
    await runtime.load();

    await vi.waitFor(() => expect(runtime.pending()).toEqual([]));
    const entries = await outbox.list(HUB);
    expect(entries).toEqual([expect.objectContaining({ wake: true, text: expect.stringContaining(`It was waiting for: make.\n${ARCHIVED_NOTICE}`) })]);
    expect(entries[0].final).toBeUndefined();
  });

  it('keeps following when a local session with the hub parent\'s id is deleted', async () => {
    const dataDir = await makeDataDir();
    await seed(dataDir, { afterIdleId: 'msg_i30' });
    const runtime = startRuntime({ dataDir, openCode: createOpenCode(), outbox: createDispatchOutboxStore({ dataDir }) });
    await runtime.load();
    runtime.processPayload({ type: 'session.deleted', properties: { sessionID: 'ses_hubparent' } });
    await runtime.flush();
    expect(runtime.pending().map((entry) => entry.id)).toEqual(['dispatch-remote']);
  });
});
