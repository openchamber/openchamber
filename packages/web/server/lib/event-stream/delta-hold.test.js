import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { commitStreamedText } from '../../../../ui/src/components/chat/lib/streamTextCommit.ts';
import { startAlignedInterval } from './aligned-interval.js';
import { createGlobalMessageStreamHub } from './global-hub.js';
import { createHeldSse } from './held-sse.js';
import { createMessageStreamWsRuntime } from './runtime.js';

const DOCUMENT = `Here is the plan.\n\n- first item with some words\n- second item\n\n\`\`\`ts\n${'const value = compute(1);\n'.repeat(12)}\`\`\`\n\nAnd the last paragraph goes on for a while without any break at all.`;

let sequence = 0;
const wire = (type, data) => ({ id: `evt_${String(sequence += 1).padStart(5, '0')}`, type, location: { directory: '/repo' }, data: { sessionID: 'ses_1', assistantMessageID: 'msg_1', ...data } });
const fragments = (text, size = 4) => text.match(new RegExp(`[\\s\\S]{1,${size}}`, 'g'));

class Socket extends EventEmitter {
  readyState = 1;
  bufferedAmount = 0;
  frames = [];
  send(frame) { this.frames.push({ at: Date.now(), ...JSON.parse(frame) }); }
  close() { this.readyState = 3; this.emit('close'); }
  events() { return this.frames.filter((frame) => frame.type === 'event' && !String(frame.payload.type).startsWith('openchamber:')); }
  text(type = 'session.text.delta') { return this.events().filter((frame) => frame.payload.type === type).map((frame) => frame.payload.data.delta).join(''); }
}

describe('held deltas on the events socket', () => {
  let hub;
  let runtime;
  beforeEach(async () => {
    vi.useFakeTimers();
    hub = createGlobalMessageStreamHub({
      buildOpenCodeUrl: (path) => `http://127.0.0.1:4096${path}`,
      getOpenCodeAuthHeaders: () => ({}),
      fetchImpl: async (_url, { signal }) => new Response(new ReadableStream({ start(controller) { signal.addEventListener('abort', () => controller.close(), { once: true }); } }), { headers: { 'content-type': 'text/event-stream' } }),
    });
    runtime = createMessageStreamWsRuntime({
      server: new EventEmitter(), globalEventHub: hub, wsClients: new Set(), uiAuthController: null,
      isRequestOriginAllowed: async () => true, rejectWebSocketUpgrade() {}, buildOpenCodeUrl: (path) => path,
      getOpenCodeAuthHeaders: () => ({}), processForwardedEventPayload() {},
    });
    hub.start();
    await vi.advanceTimersByTimeAsync(1);
  });
  afterEach(async () => {
    hub.stop();
    vi.useRealTimers();
    await runtime.close();
  });

  const open = async (query = '') => {
    const socket = new Socket();
    runtime.wsServer.emit('connection', socket, { url: `/api/global/event/ws?heartbeat=30000${query}` });
    await vi.advanceTimersByTimeAsync(1);
    return socket;
  };
  const stream = async (kind, text, key = { ordinal: 0 }) => {
    hub.injectEvent({ payload: wire(`session.${kind}.started`, key), directory: '/repo' });
    for (const delta of fragments(text)) {
      hub.injectEvent({ payload: wire(`session.${kind}.delta`, { ...key, delta }), directory: '/repo' });
      await vi.advanceTimersByTimeAsync(13);
    }
  };

  it('gives the same text in far fewer frames, and no visible block later than a plain socket', async () => {
    const plain = await open();
    const held = await open('&deltas=visible');
    await stream('text', DOCUMENT);
    hub.injectEvent({ payload: wire('session.text.ended', { ordinal: 0, text: DOCUMENT }), directory: '/repo' });

    expect(held.text()).toBe(plain.text());
    expect(held.text()).toBe(DOCUMENT);
    expect(held.events().length * 2.5).toBeLessThan(plain.events().length);

    const shownTimeline = (socket) => {
      const steps = [];
      let text = '';
      for (const frame of socket.events()) {
        if (frame.payload.type !== 'session.text.delta') continue;
        text += frame.payload.data.delta;
        const shown = commitStreamedText(text).length;
        if (shown > (steps.at(-1)?.shown ?? 0)) steps.push({ shown, at: frame.at });
      }
      return steps;
    };
    const plainSteps = shownTimeline(plain);
    expect(plainSteps.length).toBe(3);
    expect(shownTimeline(held)).toEqual(plainSteps);
    plain.close(); held.close();
  });

  it('names a held frame by its last fragment, so a dropped socket resumes without a hole', async () => {
    const held = await open('&deltas=visible');
    await stream('text', 'One long sentence that nobody can see yet because no block ended');
    const cursor = held.events().at(-1).eventId;
    const seen = held.text();
    held.close();
    const again = await open(`&deltas=visible&lastEventId=${cursor}`);
    expect(again.frames[0].replayed).toBe(true);
    expect(seen + again.text()).toBe('One long sentence that nobody can see yet because no block ended');
    again.close();
  });

  it('puts everything sent in one turn into one message, in order, for a client that reads lines', async () => {
    const plain = await open('&deltas=visible');
    const messages = [];
    const socket = new Socket();
    socket.send = (text) => messages.push(text);
    runtime.wsServer.emit('connection', socket, { url: '/api/global/event/ws?heartbeat=30000&deltas=visible&lines=1' });
    await vi.advanceTimersByTimeAsync(1);
    for (const sessionID of ['ses_a', 'ses_b', 'ses_c']) {
      hub.injectEvent({ payload: { ...wire('session.step.started', {}), data: { sessionID, text: 'a\nb' } }, directory: '/repo' });
    }
    await vi.advanceTimersByTimeAsync(1);
    expect(messages).toHaveLength(2);
    expect(messages.join('\n').split('\n').map((line) => JSON.parse(line))).toEqual(plain.frames.map(({ at: _at, ...frame }) => frame));
    plain.close(); socket.close();
  });

  it('never holds longer than a second', async () => {
    const held = await open('&deltas=visible');
    await stream('text', 'x'.repeat(1200));
    const times = held.events().map((frame) => frame.at);
    expect(times.slice(1).every((at, index) => at - times[index] <= 1100)).toBe(true);
    held.close();
  });

  it('flushes held text before any other event', async () => {
    const held = await open('&deltas=visible');
    await stream('text', 'never shown yet');
    hub.injectEvent({ payload: wire('session.execution.failed', {}), directory: '/repo' });
    expect(held.text()).toBe('never shown yet');
    expect(held.events().at(-1).payload.type).toBe('session.execution.failed');
    held.close();
  });

  it('keeps live reasoning flowing, and holds it only while the client says nobody reads it', async () => {
    const plain = await open();
    const live = await open('&deltas=visible');
    const held = await open('&deltas=visible&reasoning=held');
    await stream('reasoning', 'thinking about the problem '.repeat(10));
    expect(live.events().length).toBeGreaterThanOrEqual(plain.events().length - 1);
    expect(held.events().length * 5).toBeLessThan(plain.events().length);

    held.emit('message', Buffer.from('{"type":"reasoning","live":true}'));
    expect(held.text('session.reasoning.delta')).toBe(live.text('session.reasoning.delta'));
    held.emit('message', Buffer.from('not json'));
    plain.close(); live.close(); held.close();
  });

  it('leaves a client that did not ask exactly as it was', async () => {
    const plain = await open();
    await stream('text', 'a paragraph with no end in sight');
    expect(plain.events().length).toBeGreaterThan(3);
    plain.close();
  });
});

describe('held deltas on the SSE proxy', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('merges hidden fragments, keeps every other block byte for byte, across any chunk boundary', async () => {
    const other = 'event: x\ndata: {"type":"session.updated","data":{"title":"дім 🏠"}}\n\n';
    const events = [
      wire('session.text.started', { ordinal: 0 }),
      ...fragments(DOCUMENT).map((delta) => wire('session.text.delta', { ordinal: 0, delta })),
      wire('session.text.ended', { ordinal: 0, text: DOCUMENT }),
    ];
    const bytes = new TextEncoder().encode(`: hi\n\n${other}${events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('')}${other}`);
    const writes = [];
    const held = createHeldSse((text) => writes.push(text));
    for (let start = 0; start < bytes.length; start += 97) {
      held.push(bytes.slice(start, start + 97));
      await vi.advanceTimersByTimeAsync(5);
    }
    held.end();
    const output = writes.join('');
    expect(output.startsWith(`: hi\n\n${other}`)).toBe(true);
    expect(output.endsWith(other)).toBe(true);
    const deltas = output.split('\n\n').filter((block) => block.includes('session.text.delta')).map((block) => JSON.parse(block.slice(6)));
    expect(deltas.map((event) => event.data.delta).join('')).toBe(DOCUMENT);
    expect(deltas.length * 5).toBeLessThan(fragments(DOCUMENT).length);
  });
});

describe('aligned interval', () => {
  beforeEach(() => vi.useFakeTimers({ now: 1_000_000_007 }));
  afterEach(() => vi.useRealTimers());

  it('ticks intervals of different lengths together, whenever each started', async () => {
    const ticks = { short: [], long: [] };
    const stopShort = startAlignedInterval(() => ticks.short.push(Date.now()), 15_000);
    await vi.advanceTimersByTimeAsync(4_321);
    const stopLong = startAlignedInterval(() => ticks.long.push(Date.now()), 30_000);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(ticks.short.length).toBe(8);
    expect(ticks.long.length).toBe(4);
    expect(ticks.long.every((at) => ticks.short.includes(at))).toBe(true);
    expect(ticks.short.slice(1).every((at, index) => at - ticks.short[index] === 15_000)).toBe(true);
    stopShort(); stopLong();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(ticks.short.length).toBe(8);
  });
});
