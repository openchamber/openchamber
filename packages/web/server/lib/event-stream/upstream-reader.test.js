import { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  createUpstreamSseReader,
  DEFAULT_UPSTREAM_MAX_EVENT_BYTES,
} from './upstream-reader.js';

afterEach(() => vi.useRealTimers());

function createSseResponse({ blocks = [], signal, holdOpen = false }) {
  const encoder = new TextEncoder();
  let index = 0;

  return {
    ok: true,
    status: 200,
    body: {
      getReader() {
        return {
          async cancel() {},
          async read() {
            if (index < blocks.length) {
              return { value: encoder.encode(blocks[index++]), done: false };
            }

            if (!holdOpen) {
              return { value: undefined, done: true };
            }

            return new Promise((_resolve, reject) => {
              const onAbort = () => {
                signal.removeEventListener('abort', onAbort);
                const error = new Error('Aborted');
                error.name = 'AbortError';
                reject(error);
              };
              signal.addEventListener('abort', onAbort, { once: true });
            });
          },
        };
      },
    },
  };
}

function createTrackedSignal() {
  const listeners = new Set();
  return {
    signal: {
      aborted: false,
      addEventListener(type, listener) {
        if (type === 'abort') {
          listeners.add(listener);
        }
      },
      removeEventListener(type, listener) {
        if (type === 'abort') {
          listeners.delete(listener);
        }
      },
    },
    getListenerCount() {
      return listeners.size;
    },
  };
}

describe('createUpstreamSseReader', () => {
  it('emits parsed events and tracks the latest event id', async () => {
    const events = [];
    let reader;

    reader = createUpstreamSseReader({
      buildUrl: () => 'http://127.0.0.1:4096/api/event',
      reconnectDelayMs: 0,
      fetchImpl: async (_url, options) => createSseResponse({
        signal: options.signal,
        blocks: [
          'data: {"id":"evt-1","type":"session.renamed","location":{"directory":"/tmp/project"},"data":{"sessionID":"s1","title":"t"}}\r\n\r\n',
        ],
      }),
      onEvent(event) {
        events.push(event);
        reader.stop();
      },
    });

    await reader.start();

    expect(events).toHaveLength(1);
    expect(events[0].eventId).toBe('evt-1');
    expect(events[0].directory).toBe('/tmp/project');
    expect(events[0].payload).toEqual({
      id: 'evt-1',
      type: 'session.renamed',
      location: { directory: '/tmp/project' },
      data: { sessionID: 's1', title: 't' },
    });
    expect(reader.getLastEventId()).toBe('evt-1');
  });

  it('reconnects a stalled stream with Last-Event-ID', async () => {
    const fetchLastEventIds = [];
    const events = [];
    let attempt = 0;
    let reader;

    reader = createUpstreamSseReader({
      buildUrl: () => 'http://127.0.0.1:4096/api/event',
      stallTimeoutMs: 10,
      reconnectDelayMs: 0,
      fetchImpl: async (_url, options) => {
        fetchLastEventIds.push(options.headers['Last-Event-ID'] ?? null);
        attempt += 1;

        if (attempt === 1) {
          return createSseResponse({
            signal: options.signal,
            holdOpen: true,
            blocks: [
              'data: {"id":"evt-1","type":"server.connected","properties":{}}\n\n',
            ],
          });
        }

        return createSseResponse({
          signal: options.signal,
          blocks: [
            'data: {"id":"evt-2","type":"session.updated","properties":{}}\n\n',
          ],
        });
      },
      onEvent(event) {
        events.push(event.eventId);
        if (event.eventId === 'evt-2') {
          reader.stop();
        }
      },
    });

    await reader.start();

    expect(events).toEqual(['evt-1', 'evt-2']);
    expect(fetchLastEventIds.slice(0, 2)).toEqual([null, 'evt-1']);
    expect(reader.getLastEventId()).toBe('evt-2');
  });

  it('resolves the stall timeout for each upstream read window', async () => {
    vi.useFakeTimers();
    const events = [];
    let attempt = 0;
    let currentTimeout = 10;
    let reader;

    reader = createUpstreamSseReader({
      buildUrl: () => 'http://127.0.0.1:4096/api/event',
      stallTimeoutMs: () => currentTimeout,
      reconnectDelayMs: 0,
      fetchImpl: async (_url, options) => {
        attempt += 1;

        if (attempt === 1) {
          currentTimeout = 60;
          return createSseResponse({
            signal: options.signal,
            holdOpen: true,
            blocks: [
              'data: {"id":"evt-1","type":"server.connected","properties":{}}\n\n',
            ],
          });
        }

        return createSseResponse({
          signal: options.signal,
          blocks: [
            'data: {"id":"evt-2","type":"session.updated","properties":{}}\n\n',
          ],
        });
      },
      onEvent(event) {
        events.push(event.eventId);
        if (event.eventId === 'evt-2') {
          reader.stop();
        }
      },
    });

    try {
      const running = reader.start();
      await vi.advanceTimersByTimeAsync(59);
      expect(events).toEqual(['evt-1']);
      expect(attempt).toBe(1);
      await vi.advanceTimersByTimeAsync(2);
      expect(attempt).toBe(2);
      await running;
      expect(events).toEqual(['evt-1', 'evt-2']);
      expect(attempt).toBe(2);
    } finally {
      reader.stop();
      vi.useRealTimers();
    }
  });

  it('reports unavailable upstream responses and continues reconnecting until stopped', async () => {
    const errors = [];
    let attempt = 0;
    let unavailableBodyCanceled = false;
    let reader;

    reader = createUpstreamSseReader({
      buildUrl: () => 'http://127.0.0.1:4096/api/event',
      reconnectDelayMs: 0,
      fetchImpl: async (_url, options) => {
        attempt += 1;
        if (attempt === 1) {
          return {
            ok: false,
            status: 503,
            body: {
              cancel: async () => {
                unavailableBodyCanceled = true;
              },
            },
          };
        }

        return createSseResponse({
          signal: options.signal,
          blocks: [
            'data: {"id":"evt-1","type":"server.connected","properties":{}}\n\n',
          ],
        });
      },
      onError(error) {
        errors.push(error);
      },
      onEvent() {
        reader.stop();
      },
    });

    await reader.start();

    expect(errors).toEqual([
      expect.objectContaining({
        type: 'upstream_unavailable',
        status: 503,
      }),
    ]);
    expect(unavailableBodyCanceled).toBe(true);
    expect(attempt).toBe(2);
  });

  it('removes abort listeners after stop', async () => {
    const tracked = createTrackedSignal();
    let attempt = 0;
    let reader;

    reader = createUpstreamSseReader({
      buildUrl: () => 'http://127.0.0.1:4096/api/event',
      reconnectDelayMs: 1,
      signal: tracked.signal,
      fetchImpl: async (_url, options) => {
        attempt += 1;
        if (attempt === 1) {
          return {
            ok: false,
            status: 503,
            body: {
              cancel: async () => {},
            },
          };
        }

        return createSseResponse({
          signal: options.signal,
          blocks: [
            'data: {"id":"evt-1","type":"server.connected","properties":{}}\n\n',
          ],
        });
      },
      onEvent() {
        reader.stop();
      },
    });

    await reader.start();

    expect(attempt).toBe(2);
    expect(tracked.getListenerCount()).toBe(0);
  });

  it('backs off reconnect delay after consecutive upstream failures', async () => {
    vi.useFakeTimers();
    const errors = [];
    let attempt = 0;
    let reader;

    const setTimeoutImpl = vi.fn(globalThis.setTimeout);

    reader = createUpstreamSseReader({
      buildUrl: () => 'http://127.0.0.1:4096/api/event',
      reconnectDelayMs: 10,
      reconnectMaxDelayMs: 40,
      reconnectBackoffMultiplier: 2,
      setTimeoutImpl,
      fetchImpl: async (_url, options) => {
        attempt += 1;
        if (attempt <= 4) {
          return {
            ok: false,
            status: 503,
            body: {
              cancel: async () => {},
            },
          };
        }

        return createSseResponse({
          signal: options.signal,
          blocks: [
            'data: {"id":"evt-1","type":"server.connected","properties":{}}\n\n',
          ],
        });
      },
      onError(error) {
        errors.push(error);
      },
      onEvent() {
        reader.stop();
      },
    });

    const running = reader.start();
    for (const delay of [10, 20, 40, 40]) {
      await vi.advanceTimersByTimeAsync(delay);
    }
    await running;

    expect(errors).toHaveLength(4);
    expect(attempt).toBe(5);
    // Conventional backoff: failures 1..4 ask for base*multiplier^(n-1) capped at max,
    // so the schedule is 10, 20, 40, 40 (the last one already hit the cap).
    expect(setTimeoutImpl.mock.calls.map(([, delay]) => delay)).toEqual([10, 20, 40, 40]);
  });

  it('resets the consecutive failure counter after a successful connect', async () => {
    vi.useFakeTimers();
    const events = [];
    let attempt = 0;
    let reader;

    const setTimeoutImpl = vi.fn(globalThis.setTimeout);

    reader = createUpstreamSseReader({
      buildUrl: () => 'http://127.0.0.1:4096/api/event',
      reconnectDelayMs: 5,
      reconnectMaxDelayMs: 20,
      reconnectBackoffMultiplier: 2,
      setTimeoutImpl,
      fetchImpl: async (_url, options) => {
        attempt += 1;
        if (attempt === 1 || attempt === 2) {
          return {
            ok: false,
            status: 503,
            body: { cancel: async () => {} },
          };
        }
        if (attempt === 3) {
          return createSseResponse({
            signal: options.signal,
            blocks: [
              'data: {"id":"evt-1","type":"server.connected","properties":{}}\n\n',
            ],
          });
        }
        if (attempt === 4) {
          return {
            ok: false,
            status: 503,
            body: { cancel: async () => {} },
          };
        }
        return createSseResponse({
          signal: options.signal,
          blocks: [
            'data: {"id":"evt-2","type":"session.updated","properties":{}}\n\n',
          ],
        });
      },
      onError() {},
      onEvent(event) {
        events.push(event.eventId);
        if (event.eventId === 'evt-2') {
          reader.stop();
        }
      },
    });

    const running = reader.start();
    for (const delay of [5, 10, 5, 5]) {
      await vi.advanceTimersByTimeAsync(delay);
    }
    await running;

    expect(events).toEqual(['evt-1', 'evt-2']);
    expect(attempt).toBe(5);
    // Schedule: failures 1..2 escalate 5 -> 10; healthy connect (attempt 3)
    // resets the counter, so the next failure (attempt 4) waits the base
    // value again, not the escalated one. The trailing entry is the post-stop
    // cleanup waitForReconnectDelay that fires before the abort short-circuit.
    expect(setTimeoutImpl.mock.calls.slice(0, 3).map(([, delay]) => delay)).toEqual([5, 10, 5]);
  });

  it('keeps immediate reconnect when reconnectDelayMs is zero', async () => {
    vi.useFakeTimers();
    let attempt = 0;
    let reader;

    const setTimeoutImpl = vi.fn(globalThis.setTimeout);

    reader = createUpstreamSseReader({
      buildUrl: () => 'http://127.0.0.1:4096/api/event',
      reconnectDelayMs: 0,
      reconnectMaxDelayMs: 50,
      reconnectBackoffMultiplier: 10,
      setTimeoutImpl,
      fetchImpl: async (_url, options) => {
        attempt += 1;
        if (attempt <= 3) {
          return {
            ok: false,
            status: 503,
            body: { cancel: async () => {} },
          };
        }
        return createSseResponse({
          signal: options.signal,
          blocks: [
            'data: {"id":"evt-1","type":"server.connected","properties":{}}\n\n',
          ],
        });
      },
      onEvent() {
        reader.stop();
      },
    });

    const running = reader.start();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersToNextTimerAsync();
    await vi.advanceTimersToNextTimerAsync();
    await running;

    expect(attempt).toBe(4);
    // Zero base delay short-circuits the backoff schedule entirely, regardless
    // of the multiplier/cap. The reset on a healthy connect is also free in
    // this configuration.
    expect(setTimeoutImpl.mock.calls.map(([, delay]) => delay)).toEqual([0, 0, 0]);
  });

  it.each([
    { callback: 'onConnect', source: 'fetch', Stream: ReadableStream },
    { callback: 'onEvent', source: 'fetch', Stream: ReadableStream },
    { callback: 'onEvent', source: 'Node', Stream: NodeReadableStream },
  ])('cancels the $source response before reconnecting when $callback throws', async ({ callback, source, Stream }) => {
    vi.useFakeTimers();
    const steps = [];
    const errors = [];
    const cancellation = Promise.withResolvers();
    let cancellationStarted = false;
    const body = new Stream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"type":"fixture.first"}\n\n'));
      },
      async cancel() {
        cancellationStarted = true;
        await cancellation.promise;
        steps.push('cancelled first response');
      },
    });
    const firstResponse = source === 'fetch' ? new Response(body) : { ok: true, status: 200, body };
    const fail = () => { throw new Error('injected consumer failure'); };
    const reader = createUpstreamSseReader({
      buildUrl: () => 'http://127.0.0.1:4096/api/event',
      reconnectDelayMs: 0,
      stallTimeoutMs: 0,
      fetchImpl: vi.fn()
        .mockResolvedValueOnce(firstResponse)
        .mockImplementation(async () => {
          steps.push('reconnected');
          return new Response('data: {"type":"fixture.fresh"}\n\n');
        }),
      onConnect({ response }) {
        if (callback === 'onConnect' && response === firstResponse) fail();
      },
      onDisconnect({ reason }) {
        if (reason === 'closed') steps.push('disconnected');
      },
      onError(error) {
        errors.push(error);
      },
      onEvent({ payload }) {
        if (payload.type === 'fixture.first') fail();
        steps.push(payload.type);
        reader.stop();
      },
    });

    const running = reader.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(cancellationStarted).toBe(true);
    expect(steps).toEqual([]);
    cancellation.resolve();
    await vi.runAllTimersAsync();
    await running;

    expect(errors).toEqual([expect.objectContaining({ type: 'stream_error' })]);
    expect(steps).toEqual(['cancelled first response', 'disconnected', 'reconnected', 'fixture.fresh']);
  });

  it('fails an oversized unfinished event with stream_error, cancels the response, and reconnects with Last-Event-ID', async () => {
    vi.useFakeTimers();
    const steps = [];
    const errors = [];
    const fetchLastEventIds = [];
    let attempt = 0;
    let firstCanceled = false;

    const reader = createUpstreamSseReader({
      buildUrl: () => 'http://127.0.0.1:4096/api/event',
      maxEventBytes: 64,
      stallTimeoutMs: 50,
      reconnectDelayMs: 10,
      fetchImpl: async (_url, options) => {
        fetchLastEventIds.push(options.headers['Last-Event-ID'] ?? null);
        attempt += 1;

        if (attempt === 1) {
          const encoder = new TextEncoder();
          const chunks = [
            'data: {"id":"evt-1","type":"server.connected","data":{}}\n\n',
            'x'.repeat(30),
            'x'.repeat(30),
            'x'.repeat(10),
          ];
          let index = 0;
          return {
            ok: true,
            status: 200,
            body: {
              getReader() {
                return {
                  async cancel() {
                    firstCanceled = true;
                    steps.push('canceled');
                  },
                  async read() {
                    if (index < chunks.length) {
                      return { value: encoder.encode(chunks[index++]), done: false };
                    }
                    return { value: undefined, done: true };
                  },
                };
              },
            },
          };
        }

        steps.push('reconnected');
        return createSseResponse({
          signal: options.signal,
          blocks: [
            'data: {"id":"evt-2","type":"session.updated","data":{}}\n\n',
          ],
        });
      },
      onError(error) {
        errors.push(error);
      },
      onDisconnect({ reason }) {
        if (reason === 'closed') steps.push('disconnected');
      },
      onEvent(event) {
        steps.push(event.eventId);
        if (event.eventId === 'evt-2') {
          reader.stop();
        }
      },
    });

    const running = reader.start();
    await vi.advanceTimersByTimeAsync(10);
    await running;

    expect(firstCanceled).toBe(true);
    expect(errors).toEqual([
      expect.objectContaining({
        type: 'stream_error',
        error: expect.objectContaining({ code: 'ERR_SSE_EVENT_TOO_LARGE' }),
      }),
    ]);
    expect(fetchLastEventIds).toEqual([null, 'evt-1']);
    expect(steps).toEqual(['evt-1', 'canceled', 'disconnected', 'reconnected', 'evt-2']);
  });

  it('enforces maxEventBytes in UTF-8 bytes without rejecting coalesced valid events in one chunk', async () => {
    const encoder = new TextEncoder();
    const makeBlock = (id, text) => `data: ${JSON.stringify({ id, type: 'msg', text })}`;
    const exactBlock = makeBlock('exact', '界'.repeat(10));
    const exactBytes = encoder.encode(exactBlock).byteLength;
    const overBlock = makeBlock('over', '界'.repeat(11));
    expect(overBlock.length).toBeLessThan(exactBytes);
    expect(encoder.encode(overBlock).byteLength).toBeGreaterThan(exactBytes);

    const events = [];
    const errors = [];
    let attempt = 0;

    const reader = createUpstreamSseReader({
      buildUrl: () => 'http://127.0.0.1:4096/api/event',
      maxEventBytes: exactBytes,
      reconnectDelayMs: 0,
      fetchImpl: async (_url, options) => {
        attempt += 1;
        if (attempt === 1) {
          const coalesced = [
            `${makeBlock('c1', 'a')}\n\n`,
            `${makeBlock('c2', 'b')}\n\n`,
            `${makeBlock('c3', 'c')}\n\n`,
            `${exactBlock}\r\n\r\n`,
          ].join('');
          expect(encoder.encode(coalesced).byteLength).toBeGreaterThan(exactBytes);
          return createSseResponse({
            signal: options.signal,
            blocks: [coalesced, `${overBlock}\n\n`],
          });
        }

        return createSseResponse({
          signal: options.signal,
          blocks: ['data: {"id":"recovered","type":"msg"}\n\n'],
        });
      },
      onError(error) {
        errors.push(error);
      },
      onEvent(event) {
        events.push(event.eventId);
        if (event.eventId === 'recovered') {
          reader.stop();
        }
      },
    });

    await reader.start();

    expect(events).toEqual(['c1', 'c2', 'c3', 'exact', 'recovered']);
    expect(errors).toEqual([
      expect.objectContaining({
        type: 'stream_error',
        error: expect.objectContaining({ code: 'ERR_SSE_EVENT_TOO_LARGE' }),
      }),
    ]);
  });

  it('parses multi-chunk events split across delimiters and multi-byte UTF-8 boundaries', async () => {
    const encoder = new TextEncoder();
    const wire = [
      'data: {"id":"e1","type":"msg","text":"hello 界 🚀"}\r\n\r\n',
      ': bare\rkeep\r\n\r\r\ndata: {"id":"e2","type":"msg","text":"after-bare-cr"}\r\n\n',
      'data: {"id":"e3","type":"msg","text":"mixed"}\n\r\n',
      'data: {"id":"e4","type":"msg","text":"lf"}\n\n',
    ].join('');
    const raw = encoder.encode(wire);
    const singleByteChunks = Array.from(raw, (byte) => new Uint8Array([byte]));
    const events = [];
    const errors = [];

    const reader = createUpstreamSseReader({
      buildUrl: () => 'http://127.0.0.1:4096/api/event',
      maxEventBytes: 128,
      reconnectDelayMs: 0,
      fetchImpl: async () => {
        let index = 0;
        return {
          ok: true,
          status: 200,
          body: {
            getReader() {
              return {
                async cancel() {},
                async read() {
                  if (index < singleByteChunks.length) {
                    return { value: singleByteChunks[index++], done: false };
                  }
                  return { value: undefined, done: true };
                },
              };
            },
          },
        };
      },
      onError(error) {
        errors.push(error);
      },
      onEvent(event) {
        events.push({ id: event.eventId, text: event.payload.text });
        if (event.eventId === 'e4') {
          reader.stop();
        }
      },
    });

    await reader.start();

    expect(errors).toEqual([]);
    expect(events).toEqual([
      { id: 'e1', text: 'hello 界 🚀' },
      { id: 'e2', text: 'after-bare-cr' },
      { id: 'e3', text: 'mixed' },
      { id: 'e4', text: 'lf' },
    ]);
  });

  it('distinguishes truncated EOF events from clean empty, comment-only, and valid trailing closes with backoff', async () => {
    vi.useFakeTimers();
    const errors = [];
    const events = [];
    const setTimeoutImpl = vi.fn(globalThis.setTimeout);
    let attempt = 0;

    const reader = createUpstreamSseReader({
      buildUrl: () => 'http://127.0.0.1:4096/api/event',
      reconnectDelayMs: 10,
      reconnectMaxDelayMs: 40,
      reconnectBackoffMultiplier: 2,
      setTimeoutImpl,
      fetchImpl: async (_url, options) => {
        attempt += 1;
        if (attempt === 1) {
          return createSseResponse({ signal: options.signal, blocks: [] });
        }
        if (attempt === 2) {
          return createSseResponse({ signal: options.signal, blocks: [': keepalive\n'] });
        }
        if (attempt === 3) {
          return createSseResponse({ signal: options.signal, blocks: ['data: {"id":"trailing","type":"msg"}'] });
        }
        if (attempt === 4) {
          return createSseResponse({ signal: options.signal, blocks: ['data: {"id":"cut","type":"msg"'] });
        }
        if (attempt === 5) {
          return createSseResponse({ signal: options.signal, blocks: ['non-sse-garbage-without-delimiter'] });
        }
        return createSseResponse({
          signal: options.signal,
          blocks: ['data: {"id":"final","type":"msg"}\n\n'],
        });
      },
      onError(error) {
        errors.push(error);
      },
      onEvent(event) {
        events.push(event.eventId);
        if (event.eventId === 'final') {
          reader.stop();
        }
      },
    });

    const running = reader.start();
    for (const delay of [10, 10, 10, 10, 20]) {
      await vi.advanceTimersByTimeAsync(delay);
    }
    await running;

    expect(events).toEqual(['trailing', 'final']);
    expect(errors).toEqual([
      expect.objectContaining({
        type: 'stream_error',
        error: expect.objectContaining({ code: 'ERR_SSE_INCOMPLETE_EVENT' }),
      }),
      expect.objectContaining({
        type: 'stream_error',
        error: expect.objectContaining({ code: 'ERR_SSE_INCOMPLETE_EVENT' }),
      }),
    ]);
    expect(setTimeoutImpl.mock.calls.map(([, delay]) => delay)).toEqual([10, 10, 10, 10, 20]);
  });

  it.each(['false', '0', 'null', '""'])('treats the JSON value %s at EOF like the same event with a delimiter', async (json) => {
    const errors = [];
    const events = [];
    const blocks = [`data: ${json}\n\n`, `data: ${json}`, 'data: {"type":"final"}\n\n'];
    const reader = createUpstreamSseReader({
      buildUrl: () => 'http://127.0.0.1:4096/api/event',
      reconnectDelayMs: 0,
      fetchImpl: async (_url, { signal }) => createSseResponse({ signal, blocks: [blocks.shift()] }),
      onError: (error) => errors.push(error),
      onEvent({ payload }) {
        events.push(payload);
        reader.stop();
      },
    });

    await reader.start();

    expect(errors).toEqual([]);
    expect(events).toEqual([{ type: 'final' }]);
  });

  it.each([
    { policy: 'numeric', options: { reconnectDelayMs: 10, reconnectMaxDelayMs: 40 } },
    { policy: 'caller', options: { reconnectDelayMs: (failures) => Math.min(40, 10 * 2 ** Math.max(0, failures - 1)) } },
  ])('keeps the $policy backoff through framing errors after a greeting and resets it once the stream is healthy', async ({ options }) => {
    vi.useFakeTimers();
    const greeting = 'data: {"type":"server.connected"}\n\n';
    const healthy = 'data: {"type":"session.updated"}\n\n';
    const broken = 'data: {"type":"cut"';
    const streams = [
      [broken], [greeting, broken], [greeting, broken], [greeting, broken],
      [greeting, healthy, broken], [greeting, broken],
      [greeting, new Error('socket lost')], [greeting, new Error('socket lost')],
      ['data: {"type":"final"}\n\n'],
    ];
    const setTimeoutImpl = vi.fn(globalThis.setTimeout);
    const reader = createUpstreamSseReader({
      buildUrl: () => 'http://127.0.0.1:4096/api/event',
      ...options,
      setTimeoutImpl,
      fetchImpl: async () => {
        const blocks = streams.shift();
        return new Response(new ReadableStream({
          pull(controller) {
            const block = blocks.shift();
            if (block === undefined) controller.close();
            else if (block instanceof Error) controller.error(block);
            else controller.enqueue(new TextEncoder().encode(block));
          },
        }));
      },
      onEvent({ payload }) {
        if (payload.type === 'final') reader.stop();
      },
    });

    const running = reader.start();
    await vi.advanceTimersByTimeAsync(500);
    await running;

    expect(setTimeoutImpl.mock.calls.map(([, delay]) => delay)).toEqual([10, 20, 40, 40, 10, 20, 10, 10]);
  });

  it('applies the default 16 MiB cap when maxEventBytes is below 1', async () => {
    expect(DEFAULT_UPSTREAM_MAX_EVENT_BYTES).toBe(16 * 1024 * 1024);

    const oversized = new Uint8Array(DEFAULT_UPSTREAM_MAX_EVENT_BYTES + 1);
    oversized.fill(0x78);

    for (const invalidLimit of [0, 0.5]) {
      const errors = [];
      const events = [];
      let attempt = 0;

      const reader = createUpstreamSseReader({
        buildUrl: () => 'http://127.0.0.1:4096/api/event',
        maxEventBytes: invalidLimit,
        reconnectDelayMs: 0,
        fetchImpl: async (_url, options) => {
          attempt += 1;
          if (attempt === 1) {
            let sent = false;
            return {
              ok: true,
              status: 200,
              body: {
                getReader() {
                  return {
                    async cancel() {},
                    async read() {
                      if (!sent) {
                        sent = true;
                        return { value: oversized, done: false };
                      }
                      return { value: undefined, done: true };
                    },
                  };
                },
              },
            };
          }

          return createSseResponse({
            signal: options.signal,
            blocks: ['data: {"id":"ok","type":"msg"}\n\n'],
          });
        },
        onError(error) {
          errors.push(error);
        },
        onEvent(event) {
          events.push(event.eventId);
          reader.stop();
        },
      });

      await reader.start();

      expect(events).toEqual(['ok']);
      expect(errors).toEqual([
        expect.objectContaining({
          type: 'stream_error',
          error: expect.objectContaining({ code: 'ERR_SSE_EVENT_TOO_LARGE' }),
        }),
      ]);
    }
  });
});
