import { afterEach, describe, expect, it, vi } from 'vitest';

import { createGlobalMessageStreamHub } from './global-hub.js';
import { DELTA_COALESCE_WINDOW_MS } from './delta-coalescer.js';

afterEach(() => vi.useRealTimers());

it('bounds a contiguous replay suffix by UTF-8 bytes and event count', async () => {
  // v2 carries the event id inside the payload; there are no `id:` SSE lines.
  const blocks = Array.from({ length: 8 }, (_, i) => `data: ${JSON.stringify({ id: `e${i}`, type: 'message', properties: { text: '界'.repeat(40) } })}\n\n`);
  const received = [];
  const hub = createGlobalMessageStreamHub({
    buildOpenCodeUrl: path => `http://127.0.0.1:4096${path}`,
    getOpenCodeAuthHeaders: () => ({}), replayLimit: 3, replayByteLimit: 600,
    upstreamReconnectDelayMs: 60_000,
    fetchImpl: async () => createSseResponse({ blocks }),
  });
  hub.subscribeEvent(event => received.push(event.eventId));
  try {
    await readUpstream(hub);
    expect(received).toHaveLength(8);
    expect(hub.replayAfter('e0')).toBeNull();
    expect(hub.replayAfter('e5')).toBeNull();
    const tail = hub.replayAfter('e6');
    expect(tail.map(entry => entry.eventId)).toEqual(['e7']);
    expect(Buffer.byteLength(tail[0].serializedFrame) * 2).toBeLessThanOrEqual(600);
    expect(Buffer.byteLength(tail[0].serializedFrame) * 3).toBeGreaterThan(600);
  } finally { hub.stop(); }
});

it('drops a turn start or end OpenCode already moved past, before replay and every subscriber', async () => {
  const execution = (type, seq, extra = {}) => `data: ${JSON.stringify({
    id: `evt_${type}_${seq}`, type, created: 1000 + seq,
    durable: { aggregateID: 'ses_1', seq, version: 1 },
    data: { sessionID: 'ses_1', ...extra },
  })}\n\n`;
  const failed = { error: { type: 'provider.no-route', message: 'Model unavailable' } };
  const received = [];
  const hub = createGlobalMessageStreamHub({
    buildOpenCodeUrl: path => `http://127.0.0.1:4096${path}`,
    getOpenCodeAuthHeaders: () => ({}),
    upstreamReconnectDelayMs: 60_000,
    fetchImpl: async () => createSseResponse({ blocks: [
      execution('session.execution.started', 1),
      execution('session.execution.failed', 2, failed),
      execution('session.execution.started', 3),
      execution('session.execution.failed', 2, failed),
      execution('session.deleted', 4),
      execution('session.execution.started', 1),
    ] }),
  });
  hub.subscribeEvent(event => received.push(`${event.payload.type} ${event.payload.durable.seq}`));
  try {
    await readUpstream(hub);
    expect(received).toEqual([
      'session.execution.started 1',
      'session.execution.failed 2',
      'session.execution.started 3',
      'session.deleted 4',
      'session.execution.started 1',
    ]);
    expect(hub.replayAfter('evt_session.execution.started_3').map(entry => entry.eventId)).toEqual([
      'evt_session.deleted_4',
      'evt_session.execution.started_1',
    ]);
  } finally { hub.stop(); }
});

it('lets a space event move only the count of the session it names', async () => {
  const block = (type, seq) => `data: ${JSON.stringify({ id: `evt_${seq}`, type, durable: { aggregateID: 'ses_host', seq, version: 1 }, data: { sessionID: 'ses_host' } })}\n\n`;
  const received = [];
  const hub = createGlobalMessageStreamHub({
    buildOpenCodeUrl: path => `http://127.0.0.1:4096${path}`,
    getOpenCodeAuthHeaders: () => ({}),
    upstreamReconnectDelayMs: 60_000,
    fetchImpl: async () => createSseResponse({ blocks: [block('session.execution.started', 1), block('session.execution.succeeded', 2)] }),
  });
  hub.subscribeEvent(event => received.push(event.payload.type), { spaces: true });
  try {
    hub.injectEvent({
      payload: { id: 'evt_space', type: 'session.step.started', durable: { aggregateID: 'ses_host', seq: 99, version: 1 }, data: { sessionID: 'ses_space' } },
      directory: '/space', spaceId: 'space_1',
    });
    hub.flushPending();
    await readUpstream(hub);
    expect(received).toEqual(['session.step.started', 'session.execution.started', 'session.execution.succeeded']);
  } finally { hub.stop(); }
});

function createSseResponse({ blocks = [] } = {}) {
  const encoder = new TextEncoder();
  let index = 0;

  return {
    ok: true,
    body: {
      getReader() {
        return {
          async cancel() {},
          async read() {
            if (index < blocks.length) {
              return { value: encoder.encode(blocks[index++]), done: false };
            }
            return { value: undefined, done: true };
          },
        };
      },
    },
  };
}

function readUpstream(hub) {
  const disconnected = new Promise(resolve => {
    const unsubscribe = hub.subscribeStatus(status => {
      if (status.type !== 'disconnect') return;
      unsubscribe();
      resolve();
    });
  });
  hub.start();
  return disconnected;
}

const deltaBlock = (id, text, ordinal = 1) => `id: ${id}\ndata: ${JSON.stringify({
  id, type: 'session.text.delta',
  data: { sessionID: 'ses_1', assistantMessageID: 'msg_1', ordinal, delta: text },
})}\n\n`;

const createDeltaHub = ({ blocks, deltaCoalesceWindowMs }) => createGlobalMessageStreamHub({
  buildOpenCodeUrl: (pathname) => `http://127.0.0.1:4096${pathname}`,
  getOpenCodeAuthHeaders: () => ({}),
  upstreamReconnectDelayMs: 60_000,
  deltaCoalesceWindowMs,
  fetchImpl: async () => createSseResponse({ blocks }),
});

// What a browser holds after applying frames in order: text per stream
// ordinal, and the text each stream had when a snapshot barrier passed.
const applyFrames = (frames) => {
  const text = {};
  const barriers = [];
  for (const frame of frames) {
    const payload = frame.payload;
    if (payload.type === 'session.text.delta') {
      text[payload.data.ordinal] = (text[payload.data.ordinal] ?? '') + payload.data.delta;
    } else {
      barriers.push({ id: payload.id, seen: { ...text } });
    }
  }
  return { text, barriers };
};

describe('delta coalescing in the global hub', () => {
  it('delivers the same text in far fewer frames', async () => {
    vi.useFakeTimers();
    const words = Array.from({ length: 120 }, (_, index) => `w${index} `);
    const hub = createDeltaHub({ blocks: words.map((word, index) => deltaBlock(`e${String(index).padStart(4, '0')}`, word)) });
    const received = [];
    hub.subscribeEvent((event) => received.push(event));
    try {
      await readUpstream(hub);
      await vi.advanceTimersByTimeAsync(DELTA_COALESCE_WINDOW_MS);
      expect(applyFrames(received).text[1]).toBe(words.join(''));
      expect(received.length).toBeLessThanOrEqual(3);
      expect(received.at(-1).eventId).toBe('e0119');
    } finally { hub.stop(); }
  });

  it('resumes from any cursor without losing or repeating text', async () => {
    vi.useFakeTimers();
    const blocks = [];
    let id = 0;
    const nextId = () => `e${String(id++).padStart(4, '0')}`;
    for (let index = 0; index < 40; index += 1) blocks.push(deltaBlock(nextId(), `a${index}.`, index % 3 === 0 ? 2 : 1));
    const snapshotId = nextId();
    blocks.push(`id: ${snapshotId}\ndata: ${JSON.stringify({ id: snapshotId, type: 'session.text.ended', data: { sessionID: 'ses_1', assistantMessageID: 'msg_1', ordinal: 1, text: '' } })}\n\n`);
    for (let index = 0; index < 40; index += 1) blocks.push(deltaBlock(nextId(), `b${index}.`));

    const hub = createDeltaHub({ blocks });
    const received = [];
    hub.subscribeEvent((event) => received.push(event));
    try {
      await readUpstream(hub);
      await vi.advanceTimersByTimeAsync(DELTA_COALESCE_WINDOW_MS);
      const expectedA = [...Array(40).keys()].filter((index) => index % 3 !== 0).map((index) => `a${index}.`).join('')
        + [...Array(40).keys()].map((index) => `b${index}.`).join('');
      expect(applyFrames(received).text[1]).toBe(expectedA);
      expect(received.length).toBeLessThan(blocks.length / 4);

      const complete = applyFrames(received);
      // The snapshot barrier saw exactly the text that arrived before it.
      expect(complete.barriers).toHaveLength(1);
      expect(complete.barriers[0].seen[1]).toBe([...Array(40).keys()].filter((index) => index % 3 !== 0).map((index) => `a${index}.`).join(''));

      // A socket that drops after any frame reconnects with that frame's id.
      for (let cut = 0; cut < received.length; cut += 1) {
        const tail = hub.replayAfter(received[cut].eventId);
        expect(tail).not.toBeNull();
        const replayed = tail.map((entry) => JSON.parse(entry.serializedFrame));
        expect(applyFrames([...received.slice(0, cut + 1), ...replayed])).toEqual(complete);
      }
    } finally { hub.stop(); }
  });

  // OpenCode sends no SSE ids at all. Before the hub numbered such events
  // itself the replay buffer stayed empty and every reconnect lost its gap.
  it('numbers id-less upstream events so a reconnect resumes from any cursor', async () => {
    vi.useFakeTimers();
    const idless = (type, data) => `data: ${JSON.stringify({ type, data })}\n\n`;
    const blocks = [];
    for (let index = 0; index < 30; index += 1) {
      blocks.push(idless('session.text.delta', { sessionID: 'ses_1', assistantMessageID: 'msg_1', ordinal: 1, delta: `a${index}.` }));
    }
    blocks.push(idless('session.text.ended', { sessionID: 'ses_1', assistantMessageID: 'msg_1', ordinal: 1, text: '' }));
    for (let index = 0; index < 30; index += 1) {
      blocks.push(idless('session.text.delta', { sessionID: 'ses_1', assistantMessageID: 'msg_1', ordinal: 1, delta: `b${index}.` }));
    }

    const hub = createDeltaHub({ blocks });
    const received = [];
    hub.subscribeEvent((event) => received.push(event));
    try {
      await readUpstream(hub);
      await vi.advanceTimersByTimeAsync(DELTA_COALESCE_WINDOW_MS);
      const expected = [...Array(30).keys()].map((index) => `a${index}.`).join('') + [...Array(30).keys()].map((index) => `b${index}.`).join('');
      expect(applyFrames(received).text[1]).toBe(expected);

      const ids = received.map((event) => event.eventId);
      expect(ids.every((eventId) => typeof eventId === 'string' && eventId.length > 0)).toBe(true);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids).toEqual([...ids].sort());

      const complete = applyFrames(received);
      for (let cut = 0; cut < received.length; cut += 1) {
        const tail = hub.replayAfter(received[cut].eventId);
        expect(tail).not.toBeNull();
        const replayed = tail.map((entry) => JSON.parse(entry.serializedFrame));
        expect(replayed.every((frame) => typeof frame.eventId === 'string')).toBe(true);
        expect(applyFrames([...received.slice(0, cut + 1), ...replayed])).toEqual(complete);
      }

      // A cursor minted by another server process must miss, never match by
      // sequence number: the bridge then reports replayReset and the client
      // repairs from HTTP instead of trusting a wrong tail.
      const foreign = ids[0].replace(/^oc-[^-]+-/, 'oc-00000000-');
      expect(foreign).not.toBe(ids[0]);
      expect(hub.replayAfter(foreign)).toBeNull();
    } finally { hub.stop(); }
  });

  it('keeps pending text for replay when the hub stops', async () => {
    const hub = createDeltaHub({
      deltaCoalesceWindowMs: 60_000,
      blocks: ['one ', 'two ', 'three'].map((text, index) => deltaBlock(`e${index}`, text)),
    });
    const received = [];
    hub.subscribeEvent((event) => received.push(event));
    // The window is a minute, so only the leading delta has been delivered.
    await readUpstream(hub);
    expect(received).toHaveLength(1);

    hub.stop();

    const tail = hub.replayAfter('e0').map((entry) => JSON.parse(entry.serializedFrame));
    expect(applyFrames(tail).text[1]).toBe('two three');
    expect(tail.at(-1).eventId).toBe('e2');
  });

  it('commits pending text on demand, so a client readied later starts after it', async () => {
    const hub = createDeltaHub({
      deltaCoalesceWindowMs: 60_000,
      blocks: ['one ', 'two ', 'three'].map((text, index) => deltaBlock(`e${index}`, text)),
    });
    const received = [];
    hub.subscribeEvent((event) => received.push(event));
    try {
      await readUpstream(hub);
      expect(received).toHaveLength(1);

      hub.flushPending();

      expect(applyFrames(received).text[1]).toBe('one two three');
      expect(hub.replayAfter('e2')).toEqual([]);
    } finally { hub.stop(); }
  });
});

describe('createGlobalMessageStreamHub', () => {
  it('ignores incidental synchronous subscriber return values', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const hub = createGlobalMessageStreamHub({
      buildOpenCodeUrl: path => `http://127.0.0.1:4096${path}`,
      getOpenCodeAuthHeaders: () => ({}),
      deltaCoalesceWindowMs: 0,
    });
    const received = [];
    hub.subscribeEvent(event => received.push(event.eventId));
    try {
      hub.injectEvent({ payload: { type: 'server.connected' }, directory: 'global', spaceId: null });
      expect(received).toHaveLength(1);
      expect(warnSpy).not.toHaveBeenCalled();
    } finally {
      hub.stop();
      warnSpy.mockRestore();
    }
  });

  it('continues fanout when an event subscriber throws', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const received = [];
    const hub = createGlobalMessageStreamHub({
      buildOpenCodeUrl: (pathname) => `http://127.0.0.1:4096${pathname}`,
      getOpenCodeAuthHeaders: () => ({}),
      upstreamReconnectDelayMs: 100,
      fetchImpl: async () => createSseResponse({
        blocks: [
          'data: {"id":"evt-1","type":"session.updated","properties":{}}\n\n',
        ],
      }),
    });

    hub.subscribeEvent(() => {
      throw new Error('subscriber failed');
    });
    hub.subscribeEvent((event) => {
      received.push(event.eventId);
    });

    try {
      await readUpstream(hub);
      expect(received).toEqual(['evt-1']);
      expect(warnSpy).toHaveBeenCalled();
    } finally {
      hub.stop();
      warnSpy.mockRestore();
    }
  });

  it('continues status fanout when a status subscriber throws', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const received = [];
    const hub = createGlobalMessageStreamHub({
      buildOpenCodeUrl: (pathname) => `http://127.0.0.1:4096${pathname}`,
      getOpenCodeAuthHeaders: () => ({}),
      upstreamReconnectDelayMs: 100,
      fetchImpl: async () => createSseResponse(),
    });

    hub.subscribeStatus(() => {
      throw new Error('status subscriber failed');
    });
    hub.subscribeStatus((status) => {
      received.push(status.type);
    });

    try {
      await readUpstream(hub);
      expect(received).toContain('connect');
      expect(warnSpy).toHaveBeenCalled();
    } finally {
      hub.stop();
      warnSpy.mockRestore();
    }
  });

  it('continues fanout when an async event subscriber rejects', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const received = [];
    const hub = createGlobalMessageStreamHub({
      buildOpenCodeUrl: (pathname) => `http://127.0.0.1:4096${pathname}`,
      getOpenCodeAuthHeaders: () => ({}),
      upstreamReconnectDelayMs: 100,
      fetchImpl: async () => createSseResponse({
        blocks: [
          'data: {"id":"evt-1","type":"session.updated","properties":{}}\n\n',
        ],
      }),
    });

    hub.subscribeEvent(async () => {
      throw new Error('async subscriber failed');
    });
    hub.subscribeEvent((event) => {
      received.push(event.eventId);
    });

    try {
      await readUpstream(hub);
      expect(received).toEqual(['evt-1']);
      expect(warnSpy).toHaveBeenCalled();
    } finally {
      hub.stop();
      warnSpy.mockRestore();
    }
  });
});

describe('events of isolated spaces in the global hub', () => {
  it('advances past a final remote frame too large to retain after signalling its gap', () => {
    const hub = createGlobalMessageStreamHub({ replayByteLimit: 300, buildOpenCodeUrl: () => '', getOpenCodeAuthHeaders: () => ({}) });
    const cursor = hub.cursor();
    hub.injectEvent({ payload: { type: 'message', text: 'x'.repeat(500) }, directory: '/repo', nodeId: 'a1b2c3d4e5f6' });
    const frames = hub.replayAfter(cursor, true).map(entry => JSON.parse(entry.serializedFrame));
    expect(frames.map(frame => frame.payload.type)).toEqual(['openchamber:node-stream', 'openchamber:replay-cursor']);
    expect(hub.replayAfter(frames[1].eventId, true)).toEqual([]);
  });
  it('keeps a host cursor through remote traffic and repairs only the machine whose frames expired', () => {
    const hub = createGlobalMessageStreamHub({ replayLimit: 2, buildOpenCodeUrl: () => '', getOpenCodeAuthHeaders: () => ({}) });
    const send = (n, nodeId) => hub.injectEvent({ payload: { type: 'message', n }, directory: '/repo', nodeId });
    send(0);
    const cursor = hub.cursor();
    send(1, 'a1b2c3d4e5f6');
    const remoteCursor = hub.cursor();
    send(2, 'a1b2c3d4e5f6');
    send(3, 'a1b2c3d4e5f6');
    send(4);
    expect(hub.replayAfter(cursor)).toBeNull();
    const tail = id => hub.replayAfter(id, true).map(entry => JSON.parse(entry.serializedFrame).payload);
    expect(tail(cursor)).toEqual([
      { type: 'openchamber:node-stream', properties: { nodeId: 'a1b2c3d4e5f6', state: 'gap', wasReady: true } },
      ...[2, 3, 4].map(n => ({ type: 'message', n })),
    ]);
    expect(tail(remoteCursor).map(event => event.n)).toEqual([2, 3, 4]);
  });
  const makeHub = () => createGlobalMessageStreamHub({
    buildOpenCodeUrl: path => `http://127.0.0.1:4096${path}`,
    getOpenCodeAuthHeaders: () => ({}),
    deltaCoalesceWindowMs: 0,
    fetchImpl: async () => createSseResponse({ blocks: [] }),
  });

  it('delivers an injected space event to subscribers that asked for spaces only, numbered and replayable like the host\'s', () => {
    const hub = makeHub();
    const plain = [];
    const withSpaces = [];
    hub.subscribeEvent(event => plain.push(event));
    hub.subscribeEvent(event => withSpaces.push(event), { spaces: true });
    hub.injectEvent({ payload: { type: 'session.execution.started', data: { sessionID: 's1' } }, directory: '/spaces/a1b2c3d4e5f6/repo', spaceId: 'a1b2c3d4e5f6' });
    expect(plain).toHaveLength(0);
    expect(withSpaces).toHaveLength(1);
    expect(withSpaces[0]).toMatchObject({ spaceId: 'a1b2c3d4e5f6', directory: '/spaces/a1b2c3d4e5f6/repo' });
    expect(withSpaces[0].eventId).toMatch(/^oc-/);
    expect(withSpaces[0].translated()).toEqual([expect.objectContaining({ type: 'session.status' })]);
    expect(JSON.parse(withSpaces[0].serialize())).toMatchObject({ type: 'event', directory: '/spaces/a1b2c3d4e5f6/repo', payload: { type: 'session.execution.started' } });
    hub.injectEvent({ payload: { type: 'session.execution.succeeded', data: { sessionID: 's1' } }, directory: '/spaces/a1b2c3d4e5f6/repo', spaceId: 'a1b2c3d4e5f6' });
    expect(hub.replayAfter(withSpaces[0].eventId).map(entry => entry.eventId)).toEqual([withSpaces[1].eventId]);
  });

  it('marks a host event with no space, so every subscriber sees it', () => {
    const hub = makeHub();
    const seen = [];
    hub.subscribeEvent(event => seen.push(event.spaceId));
    hub.subscribeEvent(event => seen.push(event.spaceId), { spaces: true });
    hub.injectEvent({ payload: { type: 'session.execution.started', data: { sessionID: 's1' } }, directory: '/home/me', spaceId: null });
    expect(seen).toEqual([null, null]);
  });
});
