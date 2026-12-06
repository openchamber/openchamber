import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createDispatchOutboxStore } from '../node-self/outbox.js';
import { createDelegations } from './delegations.js';
import { createOutboxReader } from './outbox-reader.js';
import { createResultDelivery } from './result-delivery.js';

const HUB = 'hub-server-id-0123456789';
const NODE = { id: 'a1b2c3d4e5f6', name: 'island' };
const directories = [];
const readers = [];

afterEach(async () => {
  for (const reader of readers.splice(0)) reader.close();
  await Promise.all(directories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
});

const makeDirectory = async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-outbox-reader-'));
  directories.push(directory);
  return directory;
};

const entry = (id, extra = {}) => ({
  id,
  hub: HUB,
  recipient: { kind: 'session', sessionId: 'ses_parent' },
  sessionId: 'ses_child',
  text: '<openchamber-session sessionID="ses_child" state="completed" status="done" title="Fix it">\nToolbar fixed\n</openchamber-session>',
  description: 'Fix it',
  metadata: { source: 'openchamber-session', sessionID: 'ses_child', state: 'completed', status: 'done', title: 'Fix it' },
  wake: true,
  at: new Date().toISOString(),
  acked: false,
  ...extra,
});

const createHubOpenCode = () => {
  const stored = new Map();
  const posts = [];
  const conflicts = new Set();
  const fetchImpl = vi.fn(async (url, init) => {
    if (init?.method !== 'POST') {
      const prior = stored.get(String(url).split('/').at(-1));
      return prior ? Response.json({ data: { type: 'synthetic', ...prior } }) : new Response(null, { status: 404 });
    }
    const body = JSON.parse(init.body);
    posts.push({ url: String(url), body });
    if (String(url).includes('/ses_gone/')) return new Response('{}', { status: 404 });
    if (conflicts.has(body.id)) return new Response('{}', { status: 409 });
    if (!stored.has(body.id)) stored.set(body.id, body);
    const { id, text, description, metadata, delivery } = stored.get(body.id);
    return Response.json({ data: { id, sessionID: 'ses_parent', time: { created: 1 }, type: 'synthetic', delivery, payload: { text, description, metadata } } });
  });
  return { stored, posts, fetchImpl, conflicts };
};

/** The machine's outbox behind its two routes, with an ack that can be lost on the way. */
const createMachine = async () => {
  const store = createDispatchOutboxStore({ dataDir: await makeDirectory() });
  const state = { dropAcks: false, loseAckResponse: false };
  const callJson = async (_nodeId, request) => {
    if (request.method === 'GET') return store.page(HUB, new URL(request.path, 'http://machine').searchParams.get('after'));
    if (state.dropAcks) throw new Error('the hub died before its ack reached the machine');
    const acknowledged = await store.ack(HUB, request.body.ids);
    if (state.loseAckResponse) throw new Error('the hub died after its ack reached the machine');
    return { acknowledged };
  };
  return { store, state, callJson };
};

const createReader = async ({ machine, openCode, archived = () => false, directory, want = () => {}, node = NODE }) => {
  directory ??= await makeDirectory();
  const delegations = createDelegations({ directory });
  const reader = createOutboxReader({
    host: { known: async () => [node], reachOf: () => 'online', want },
    delegations,
    callJson: machine.callJson,
    deliver: createResultDelivery({ buildOpenCodeUrl: (route) => `http://opencode.test${route}`, getOpenCodeAuthHeaders: () => ({}), isSessionArchived: archived, fetchImpl: openCode.fetchImpl, logger: {} }),
    logger: {},
  });
  readers.push(reader);
  return { reader, delegations, directory };
};

describe('collecting the results a machine holds for this hub', () => {
  it('delivers a result once into the parent with the machine named, and acknowledges it', async () => {
    const machine = await createMachine();
    await machine.store.write(entry('msg_0000000000000000000001'));
    const openCode = createHubOpenCode();
    const { reader } = await createReader({ machine, openCode });

    await reader.drain(NODE.id);

    expect([...openCode.stored.values()]).toHaveLength(1);
    const [message] = openCode.stored.values();
    expect(openCode.posts[0].url).toBe('http://opencode.test/api/session/ses_parent/synthetic');
    expect(message).toMatchObject({ id: 'msg_0000000000000000000001', delivery: 'steer', resume: true, metadata: { origin: { kind: 'node', id: NODE.id, name: 'island' } } });
    expect(message.text).toBe('<openchamber-session sessionID="ses_child" state="completed" status="done" title="Fix it" machine="island">\nToolbar fixed\n</openchamber-session>');
    expect(await machine.store.list(HUB)).toEqual([]);
  });

  it('delivers exactly once when the hub dies between the delivery and the acknowledgement', async () => {
    const machine = await createMachine();
    await machine.store.write(entry('msg_0000000000000000000001'));
    await machine.store.write(entry('msg_0000000000000000000002'));
    const openCode = createHubOpenCode();
    const first = await createReader({ machine, openCode });
    machine.state.dropAcks = true;
    await first.reader.drain(NODE.id);
    first.reader.close();
    expect(await machine.store.list(HUB)).toHaveLength(2);

    machine.state.dropAcks = false;
    const second = await createReader({ machine, openCode });
    await second.reader.drain(NODE.id);
    await second.reader.drain(NODE.id);

    expect([...openCode.stored.keys()]).toEqual(['msg_0000000000000000000001', 'msg_0000000000000000000002']);
    expect(openCode.posts.filter((post) => post.body.id === 'msg_0000000000000000000001')).toHaveLength(2);
    expect(await machine.store.list(HUB)).toEqual([]);
  });

  it('acknowledges a previously delivered result when the machine was renamed before retry', async () => {
    const machine = await createMachine();
    const id = 'msg_0000000000000000000001';
    await machine.store.write(entry(id));
    const openCode = createHubOpenCode();
    const first = await createReader({ machine, openCode });
    machine.state.dropAcks = true;
    await first.reader.drain(NODE.id);
    first.reader.close();
    machine.state.dropAcks = false;

    const second = await createReader({ machine, openCode, directory: first.directory, node: { ...NODE, name: 'renamed' } });
    await second.reader.drain(NODE.id);
    expect([...openCode.stored.keys()]).toEqual([id]);
    expect(openCode.stored.get(id).metadata.origin.name).toBe(NODE.name);
    expect(await machine.store.list(HUB)).toEqual([]);
  });

  it.each(['dropAcks', 'loseAckResponse'])('still demands the relay and finishes a final result after restart when %s', async (interruption) => {
    const machine = await createMachine();
    const id = 'msg_0000000000000000000001';
    await machine.store.write(entry(id, { final: true }));
    const openCode = createHubOpenCode();
    const first = await createReader({ machine, openCode });
    await first.delegations.add({ sessionId: 'ses_child', nodeId: NODE.id, parentSessionId: 'ses_parent', recipient: { kind: 'session', sessionId: 'ses_parent' } });
    machine.state[interruption] = true;
    await first.reader.drain(NODE.id);
    first.reader.close();

    machine.state[interruption] = false;
    const want = vi.fn();
    const second = await createReader({ machine, openCode, directory: first.directory, want });
    await second.reader.sweep();
    expect(want).toHaveBeenCalledWith(NODE.id);
    await vi.waitFor(async () => {
      expect(await machine.store.list(HUB)).toEqual([]);
      expect(second.delegations.find(NODE.id, 'ses_child')).toBeNull();
    });
    expect(openCode.posts.map(({ body }) => body.id)).toEqual([id]);
  });

  it.each(['conflict', 'different pending input'])('leaves a %s unacknowledged and still acknowledges each later page before fetching the next', async (collision) => {
    const machine = await createMachine();
    const conflicted = 'msg_0000000000000000000001';
    const delivered = 'msg_0000000000000000000002';
    const last = 'msg_0000000000000000000003';
    await machine.store.write(entry(conflicted));
    await machine.store.write(entry(delivered));
    await machine.store.write(entry(last));
    const call = machine.callJson;
    const requests = [];
    machine.callJson = async (node, request) => {
      requests.push(request);
      if (request.method === 'GET' && !request.path.includes('?')) return { entries: [entry(conflicted)], next: conflicted };
      if (request.method === 'GET' && request.path.endsWith(conflicted)) return { entries: [entry(delivered)], next: delivered };
      if (request.method === 'GET') return { entries: [entry(last)], next: null };
      return call(node, request);
    };
    const openCode = createHubOpenCode();
    if (collision === 'conflict') openCode.conflicts.add(conflicted);
    else openCode.stored.set(conflicted, { id: conflicted, text: 'Someone else used this ID' });
    const { reader } = await createReader({ machine, openCode });
    await reader.drain(NODE.id);
    expect(requests.map(({ method }) => method)).toEqual(['GET', 'GET', 'POST', 'GET', 'POST']);
    expect((await machine.store.list(HUB)).map(({ id }) => id)).toEqual([conflicted]);
    expect(openCode.stored.has(delivered)).toBe(true);
  });

  it('acknowledges a result whose parent is gone and closes that delegation, and does not wake an archived parent', async () => {
    const machine = await createMachine();
    await machine.store.write(entry('msg_0000000000000000000001', { recipient: { kind: 'session', sessionId: 'ses_gone' } }));
    await machine.store.write(entry('msg_0000000000000000000002', { sessionId: 'ses_other' }));
    const openCode = createHubOpenCode();
    const { reader, delegations } = await createReader({ machine, openCode, archived: () => true });
    await delegations.add({ sessionId: 'ses_child', nodeId: NODE.id, parentSessionId: 'ses_gone', recipient: { kind: 'session', sessionId: 'ses_gone' } });

    await reader.drain(NODE.id);

    expect(delegations.openFor(NODE.id)).toEqual([]);
    expect(openCode.stored.get('msg_0000000000000000000002')).toMatchObject({ resume: false });
    expect(await machine.store.list(HUB)).toEqual([]);
  });

  it('closes the delegation when the machine sends its last result', async () => {
    const machine = await createMachine();
    await machine.store.write(entry('msg_0000000000000000000001', { final: true, metadata: { source: 'openchamber-session', sessionID: 'ses_child', state: 'cancelled' } }));
    const { reader, delegations } = await createReader({ machine, openCode: createHubOpenCode() });
    await delegations.add({ sessionId: 'ses_child', nodeId: NODE.id, parentSessionId: 'ses_parent', recipient: { kind: 'session', sessionId: 'ses_parent' } });

    await reader.drain(NODE.id);

    expect(delegations.find(NODE.id, 'ses_child')).toBeNull();
  });
});

describe('the outbox on the machine', () => {
  it('keeps each result once by id, lists it only to its hub, and lets only that hub acknowledge it', async () => {
    const store = createDispatchOutboxStore({ dataDir: await makeDirectory() });
    await store.write(entry('msg_0000000000000000000001'));
    await store.write(entry('msg_0000000000000000000001', { text: 'a second write of the same id' }));

    expect((await store.list(HUB)).map((item) => item.text)).toEqual([entry('x').text]);
    expect(await store.list('another-hub-server-id-00')).toEqual([]);
    expect(await store.ack('another-hub-server-id-00', ['msg_0000000000000000000001'])).toBe(0);
    expect(await store.list(HUB)).toHaveLength(1);
    expect(await store.ack(HUB, ['msg_0000000000000000000001'])).toBe(1);
    expect(await store.list(HUB)).toEqual([]);
  });

  it('drops an acknowledged result after a day and an uncollected one only after 30 days', async () => {
    let now = Date.parse('2026-12-01T00:00:00Z');
    const store = createDispatchOutboxStore({ dataDir: await makeDirectory(), now: () => now, logger: {} });
    await store.write(entry('msg_0000000000000000000001', { at: new Date(now).toISOString() }));
    await store.write(entry('msg_0000000000000000000002', { at: new Date(now).toISOString() }));
    await store.ack(HUB, ['msg_0000000000000000000001']);
    now += 2 * 24 * 60 * 60_000;
    await store.write(entry('msg_0000000000000000000003', { at: new Date(now).toISOString() }));
    expect((await store.list(HUB)).map((item) => item.id)).toEqual(['msg_0000000000000000000002', 'msg_0000000000000000000003']);
    now += 31 * 24 * 60 * 60_000;
    await store.write(entry('msg_0000000000000000000004', { at: new Date(now).toISOString() }));
    expect((await store.list(HUB)).map((item) => item.id)).toEqual(['msg_0000000000000000000004']);
  });
});
