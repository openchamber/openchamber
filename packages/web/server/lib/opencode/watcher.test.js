import { afterEach, describe, expect, it, vi } from 'vitest';

import { createGlobalMessageStreamHub } from '../event-stream/global-hub.js';
import { createOpenCodeWatcherRuntime } from './watcher.js';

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

describe('createOpenCodeWatcherRuntime', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('waits for OpenCode readiness and forwards unwrapped global SSE payloads', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const payloads = [];
    const fetchCalls = [];

    const watcher = createOpenCodeWatcherRuntime({
      waitForOpenCodePort: async () => {
        await new Promise((resolve) => setTimeout(resolve, 1));
      },
      buildOpenCodeUrl: (path) => `http://127.0.0.1:4096${path}`,
      getOpenCodeAuthHeaders: () => ({ Authorization: 'Bearer test-token' }),
      onPayload(payload) {
        payloads.push(payload);
        watcher.stop();
      },
      fetchImpl: async (url, options) => {
        fetchCalls.push({ url, headers: options.headers });
        return createSseResponse({
          signal: options.signal,
          blocks: [
            'data: {"directory":"/tmp/project","payload":{"id":"evt-1","type":"session.renamed","location":{"directory":"/tmp/project"},"data":{"sessionID":"ses_1","title":"New"}}}\n\n',
          ],
        });
      },
    });

    await watcher.start();
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(fetchCalls).toEqual([
      {
        url: 'http://127.0.0.1:4096/api/event',
        headers: {
          Accept: 'text/event-stream',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
          Authorization: 'Bearer test-token',
        },
      },
    ]);
    // The watcher hands its consumers the server's own vocabulary, translated
    // from the v2 wire event.
    expect(payloads).toHaveLength(1);
    expect(payloads[0]).toMatchObject({
      type: 'session.updated',
      properties: { sessionID: 'ses_1', info: { id: 'ses_1', title: 'New' } },
    });
  });

  it('resumes watcher reconnects with Last-Event-ID after a stalled upstream stream', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const fetchLastEventIds = [];
    const payloads = [];
    let attempt = 0;

    const watcher = createOpenCodeWatcherRuntime({
      waitForOpenCodePort: async () => {},
      buildOpenCodeUrl: (path) => `http://127.0.0.1:4096${path}`,
      getOpenCodeAuthHeaders: () => ({}),
      onPayload(payload) {
        payloads.push(payload.type);
        if (payload.type === 'session.updated') {
          watcher.stop();
        }
      },
      fetchImpl: async (_url, options) => {
        fetchLastEventIds.push(options.headers['Last-Event-ID'] ?? null);
        attempt += 1;

        if (attempt === 1) {
          return createSseResponse({
            signal: options.signal,
            holdOpen: true,
            blocks: [
              'data: {"id":"evt-1","type":"server.connected","data":{}}\n\n',
            ],
          });
        }

        return createSseResponse({
          signal: options.signal,
          blocks: [
            'data: {"id":"evt-2","type":"session.renamed","location":{"directory":"/tmp/project"},"data":{"sessionID":"ses_1","title":"New"}}\n\n',
          ],
        });
      },
      upstreamStallTimeoutMs: 10,
      upstreamReconnectDelayMs: 0,
    });

    await watcher.start();
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(payloads).toEqual(['server.connected', 'session.updated']);
    expect(fetchLastEventIds.slice(0, 2)).toEqual([null, 'evt-1']);
  });

  it('subscribes to a shared global event hub instead of opening its own upstream stream', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const payloads = [];
    let hubFetchCalls = 0;
    let watcherFetchCalls = 0;

    const globalEventHub = createGlobalMessageStreamHub({
      buildOpenCodeUrl: (path) => `http://127.0.0.1:4096${path}`,
      getOpenCodeAuthHeaders: () => ({}),
      upstreamReconnectDelayMs: 0,
      fetchImpl: async (_url, options) => {
        hubFetchCalls += 1;
        return createSseResponse({
          signal: options.signal,
          holdOpen: true,
          blocks: [
            'data: {"payload":{"id":"evt-1","type":"session.renamed","location":{"directory":"/tmp/project"},"data":{"sessionID":"ses_1","title":"New"}}}\n\n',
          ],
        });
      },
    });

    const watcher = createOpenCodeWatcherRuntime({
      waitForOpenCodePort: async () => {},
      buildOpenCodeUrl: (path) => `http://127.0.0.1:4096${path}`,
      getOpenCodeAuthHeaders: () => ({}),
      globalEventHub,
      onPayload(payload) {
        payloads.push(payload);
        watcher.stop();
      },
      fetchImpl: async () => {
        watcherFetchCalls += 1;
        throw new Error('watcher fetch should not be called');
      },
    });

    await watcher.start();
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(hubFetchCalls).toBe(1);
    expect(watcherFetchCalls).toBe(0);
    expect(payloads).toHaveLength(1);
    expect(payloads[0]).toMatchObject({
      type: 'session.updated',
      properties: { sessionID: 'ses_1', info: { id: 'ses_1', title: 'New' } },
    });
  });

  it('hands an event of an isolated space on with the space\'s id, and the host\'s without one', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const received = [];

    const globalEventHub = createGlobalMessageStreamHub({
      buildOpenCodeUrl: (path) => `http://127.0.0.1:4096${path}`,
      getOpenCodeAuthHeaders: () => ({}),
      upstreamReconnectDelayMs: 0,
      fetchImpl: async (_url, options) => createSseResponse({
        signal: options.signal,
        holdOpen: true,
        blocks: [
          'data: {"payload":{"id":"evt-1","type":"session.renamed","location":{"directory":"/tmp/project"},"data":{"sessionID":"ses_host","title":"Host"}}}\n\n',
        ],
      }),
    });

    const watcher = createOpenCodeWatcherRuntime({
      waitForOpenCodePort: async () => {},
      buildOpenCodeUrl: (path) => `http://127.0.0.1:4096${path}`,
      getOpenCodeAuthHeaders: () => ({}),
      globalEventHub,
      onPayload(payload, context) {
        received.push({ sessionID: payload.properties?.sessionID, spaceId: context.spaceId });
      },
    });

    await watcher.start();
    await new Promise((resolve) => setTimeout(resolve, 10));
    globalEventHub.injectEvent({
      payload: { id: 'evt-2', type: 'session.renamed', location: { directory: '/spaces/abc/project' }, data: { sessionID: 'ses_space', title: 'Space' } },
      directory: '/spaces/abc/project',
      spaceId: 'abc',
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    watcher.stop();
    globalEventHub.stop();

    expect(received).toEqual([
      { sessionID: 'ses_host', spaceId: null },
      { sessionID: 'ses_space', spaceId: 'abc' },
    ]);
  });

  it('does not stop a shared global event hub when the watcher stops', async () => {
    const events = new Set();
    const statuses = new Set();
    let startCalls = 0;
    let stopCalls = 0;

    const globalEventHub = {
      start() {
        startCalls += 1;
      },
      stop() {
        stopCalls += 1;
      },
      isConnected: () => false,
      subscribeEvent(subscriber) {
        events.add(subscriber);
        return () => {
          events.delete(subscriber);
        };
      },
      subscribeStatus(subscriber) {
        statuses.add(subscriber);
        return () => {
          statuses.delete(subscriber);
        };
      },
    };

    const watcher = createOpenCodeWatcherRuntime({
      waitForOpenCodePort: async () => {},
      buildOpenCodeUrl: (path) => `http://127.0.0.1:4096${path}`,
      getOpenCodeAuthHeaders: () => ({}),
      globalEventHub,
      onPayload() {},
    });

    await watcher.start();
    watcher.stop();

    expect(startCalls).toBe(1);
    expect(stopCalls).toBe(0);
    expect(events.size).toBe(0);
    expect(statuses.size).toBe(0);
  });
  it('reports each connect of the shared hub, including one made before it subscribed', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const statuses = new Set();
    const globalEventHub = {
      start() {},
      stop() {},
      isConnected: () => true,
      subscribeEvent: () => () => {},
      subscribeStatus(subscriber) {
        statuses.add(subscriber);
        return () => statuses.delete(subscriber);
      },
    };
    const onConnect = vi.fn();
    const watcher = createOpenCodeWatcherRuntime({
      waitForOpenCodePort: async () => {},
      buildOpenCodeUrl: (path) => `http://127.0.0.1:4096${path}`,
      getOpenCodeAuthHeaders: () => ({}),
      globalEventHub,
      onPayload() {},
      onConnect,
    });

    await watcher.start();
    for (const subscriber of statuses) subscriber({ type: 'connect' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    watcher.stop();

    expect(onConnect).toHaveBeenCalledTimes(2);
  });
  it('reports stream loss and hands on raw payloads the translation drops', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const events = new Set();
    const statuses = new Set();
    const globalEventHub = {
      start() {},
      stop() {},
      isConnected: () => false,
      subscribeEvent(subscriber) {
        events.add(subscriber);
        return () => events.delete(subscriber);
      },
      subscribeStatus(subscriber) {
        statuses.add(subscriber);
        return () => statuses.delete(subscriber);
      },
    };
    const onDisconnect = vi.fn();
    const onWirePayload = vi.fn();
    const onPayload = vi.fn();
    const watcher = createOpenCodeWatcherRuntime({
      waitForOpenCodePort: async () => {},
      buildOpenCodeUrl: (path) => `http://127.0.0.1:4096${path}`,
      getOpenCodeAuthHeaders: () => ({}),
      globalEventHub,
      onPayload,
      onDisconnect,
      onWirePayload,
    });

    await watcher.start();
    const messageWrite = { id: 'evt-1', type: 'session.message.updated', data: { sessionID: 'ses_1' } };
    for (const subscriber of events) subscriber({ payload: { payload: messageWrite } });
    for (const subscriber of statuses) subscriber({ type: 'disconnect', reason: 'closed' });
    for (const subscriber of statuses) subscriber({ type: 'error', error: new Error('reset') });
    watcher.stop();

    expect(onWirePayload).toHaveBeenCalledWith(messageWrite, { spaceId: null, nodeId: null });
    expect(onPayload).not.toHaveBeenCalled();
    expect(onDisconnect).toHaveBeenCalledTimes(2);
  });

  it('does not subscribe or deliver events when stopped while waiting for readiness on a shared hub', async () => {
    const gate = Promise.withResolvers();
    const events = new Set();
    const statuses = new Set();
    let hubStartCalls = 0;
    const onPayload = vi.fn();
    const onWirePayload = vi.fn();
    const onConnect = vi.fn();

    const watcher = createOpenCodeWatcherRuntime({
      waitForOpenCodePort: () => gate.promise,
      buildOpenCodeUrl: () => {
        throw new Error('No network is needed');
      },
      getOpenCodeAuthHeaders: () => ({}),
      onPayload,
      onWirePayload,
      onConnect,
      globalEventHub: {
        start() {
          hubStartCalls += 1;
        },
        isConnected: () => true,
        subscribeEvent(listener) {
          events.add(listener);
          return () => events.delete(listener);
        },
        subscribeStatus(listener) {
          statuses.add(listener);
          return () => statuses.delete(listener);
        },
      },
    });

    const starting = watcher.start();
    watcher.stop();
    await starting;

    gate.resolve();
    await Promise.resolve();
    await Promise.resolve();

    for (const receive of events) receive({ payload: { type: 'fixture.event' } });

    expect(events.size).toBe(0);
    expect(statuses.size).toBe(0);
    expect(hubStartCalls).toBe(0);
    expect(onWirePayload).not.toHaveBeenCalled();
    expect(onPayload).not.toHaveBeenCalled();
    expect(onConnect).not.toHaveBeenCalled();
  });

  it('ignores a late readiness rejection after stop and skips opening a standalone SSE reader', async () => {
    const gate = Promise.withResolvers();
    const fetchImpl = vi.fn();
    const buildOpenCodeUrl = vi.fn(() => 'http://127.0.0.1:4096/api/event');
    const unhandled = [];
    const onUnhandled = (reason) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);

    try {
      const watcher = createOpenCodeWatcherRuntime({
        waitForOpenCodePort: () => gate.promise,
        buildOpenCodeUrl,
        getOpenCodeAuthHeaders: () => ({}),
        onPayload: vi.fn(),
        fetchImpl,
      });

      const starting = watcher.start();
      watcher.stop();
      await starting;

      gate.reject(new Error('Timed out waiting for OpenCode port'));
      await Promise.resolve();
      await Promise.resolve();

      expect(buildOpenCodeUrl).not.toHaveBeenCalled();
      expect(fetchImpl).not.toHaveBeenCalled();
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });

  it('suppresses late events, status callbacks, mid-payload delivery, and deferred onConnect after stop', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const capturedEvents = [];
    const capturedStatuses = [];
    const events = new Set();
    const statuses = new Set();
    const onPayload = vi.fn();
    const onConnect = vi.fn();
    const onDisconnect = vi.fn();
    let stopInWirePayload = false;

    const watcher = createOpenCodeWatcherRuntime({
      waitForOpenCodePort: async () => {},
      buildOpenCodeUrl: (path) => `http://127.0.0.1:4096${path}`,
      getOpenCodeAuthHeaders: () => ({}),
      onPayload,
      onConnect,
      onDisconnect,
      onWirePayload: () => {
        if (stopInWirePayload) {
          watcher.stop();
        }
      },
      globalEventHub: {
        start() {},
        isConnected: () => false,
        subscribeEvent(listener) {
          events.add(listener);
          capturedEvents.push(listener);
          return () => events.delete(listener);
        },
        subscribeStatus(listener) {
          statuses.add(listener);
          capturedStatuses.push(listener);
          return () => statuses.delete(listener);
        },
      },
    });

    await watcher.start();
    capturedStatuses[0]({ type: 'connect' });
    watcher.stop();
    await Promise.resolve();

    expect(onConnect).not.toHaveBeenCalled();

    const renamed = { id: 'evt-1', type: 'session.renamed', location: { directory: '/tmp/project' }, data: { sessionID: 'ses_1', title: 'After stop' } };
    for (const listener of capturedEvents) listener({ payload: { payload: renamed } });
    for (const listener of capturedStatuses) {
      listener({ type: 'connect' });
      listener({ type: 'disconnect', reason: 'closed' });
    }
    await Promise.resolve();

    expect(onPayload).not.toHaveBeenCalled();
    expect(onConnect).not.toHaveBeenCalled();
    expect(onDisconnect).not.toHaveBeenCalled();

    stopInWirePayload = true;
    await watcher.start();
    const latestEventListener = capturedEvents.at(-1);
    latestEventListener({ payload: { payload: renamed } });
    await Promise.resolve();

    expect(events.size).toBe(0);
    expect(statuses.size).toBe(0);
    expect(onPayload).not.toHaveBeenCalled();
    expect(onConnect).not.toHaveBeenCalled();
  });

  it('restarts cleanly after stop while an earlier readiness promise is still pending', async () => {
    const firstGate = Promise.withResolvers();
    const secondGate = Promise.withResolvers();
    let waitCalls = 0;
    const events = new Set();
    const statuses = new Set();
    let hubStartCalls = 0;
    const payloads = [];

    const watcher = createOpenCodeWatcherRuntime({
      waitForOpenCodePort: () => {
        waitCalls += 1;
        return waitCalls === 1 ? firstGate.promise : secondGate.promise;
      },
      buildOpenCodeUrl: (path) => `http://127.0.0.1:4096${path}`,
      getOpenCodeAuthHeaders: () => ({}),
      onPayload: (payload) => payloads.push(payload),
      globalEventHub: {
        start() {
          hubStartCalls += 1;
        },
        isConnected: () => false,
        subscribeEvent(listener) {
          events.add(listener);
          return () => events.delete(listener);
        },
        subscribeStatus(listener) {
          statuses.add(listener);
          return () => statuses.delete(listener);
        },
      },
    });

    const firstStart = watcher.start();
    watcher.stop();
    const secondStart = watcher.start();

    firstGate.resolve();
    await firstStart;
    await Promise.resolve();

    expect(events.size).toBe(0);
    expect(statuses.size).toBe(0);
    expect(hubStartCalls).toBe(0);

    secondGate.resolve();
    await secondStart;

    expect(events.size).toBe(1);
    expect(statuses.size).toBe(1);
    expect(hubStartCalls).toBe(1);

    const renamed = { id: 'evt-2', type: 'session.renamed', location: { directory: '/tmp/project' }, data: { sessionID: 'ses_2', title: 'Restarted' } };
    for (const listener of events) listener({ payload: { payload: renamed } });
    expect(payloads).toHaveLength(1);
    expect(payloads[0]).toMatchObject({
      type: 'session.updated',
      properties: { sessionID: 'ses_2', info: { id: 'ses_2', title: 'Restarted' } },
    });

    watcher.stop();
    expect(events.size).toBe(0);
    expect(statuses.size).toBe(0);
  });

  it('deduplicates concurrent start calls and recovers after a readiness failure', async () => {
    const firstGate = Promise.withResolvers();
    const secondGate = Promise.withResolvers();
    let waitCalls = 0;
    const events = new Set();
    const statuses = new Set();
    const unhandled = [];
    const onUnhandled = (reason) => unhandled.push(reason);
    process.on('unhandledRejection', onUnhandled);

    try {
      const watcher = createOpenCodeWatcherRuntime({
        waitForOpenCodePort: () => {
          waitCalls += 1;
          return waitCalls === 1 ? firstGate.promise : secondGate.promise;
        },
        buildOpenCodeUrl: (path) => `http://127.0.0.1:4096${path}`,
        getOpenCodeAuthHeaders: () => ({}),
        onPayload: () => {},
        globalEventHub: {
          start() {},
          isConnected: () => false,
          subscribeEvent(listener) {
            events.add(listener);
            return () => events.delete(listener);
          },
          subscribeStatus(listener) {
            statuses.add(listener);
            return () => statuses.delete(listener);
          },
        },
      });

      const p1 = watcher.start();
      const p2 = watcher.start();
      expect(p2).toBe(p1);
      expect(waitCalls).toBe(1);

      firstGate.reject(new Error('OpenCode not ready yet'));
      await expect(p1).rejects.toThrow('OpenCode not ready yet');
      await Promise.resolve();
      expect(unhandled).toEqual([]);
      expect(events.size).toBe(0);
      expect(statuses.size).toBe(0);

      const p3 = watcher.start();
      const p4 = watcher.start();
      expect(p4).toBe(p3);
      expect(waitCalls).toBe(2);

      secondGate.resolve();
      await Promise.all([p3, p4]);
      expect(events.size).toBe(1);
      expect(statuses.size).toBe(1);

      watcher.stop();
      expect(events.size).toBe(0);
      expect(statuses.size).toBe(0);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });
});
